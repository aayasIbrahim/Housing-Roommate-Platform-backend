import type { NextFunction, Request, Response } from "express";
import type { JwtPayload } from "jsonwebtoken";
import { UserStatus, type Role } from "../../generated/prisma/enums";
import config from "../config";
import { prisma } from "../lib/prisma";
import { catchAsync } from "../utils/catchAsync";
import { jwtUtils } from "../utils/jwt";
import httpStatus from "http-status";
import { AppError } from "../utils/AppError";

export interface RequestUser {
  email: string;
  userId: string;
  role: Role;
}
declare global {
  namespace Express {
    interface Request {
      user?: RequestUser;
    }
  }
}

const extractAccessToken = (req: Request): string | undefined => {
  const bearerToken = req.headers.authorization?.startsWith("Bearer ")
    ? req.headers.authorization.slice(7).trim()
    : undefined;

  // An explicit Authorization header wins over the cookie so that the CSRF
  // exemption for header-based clients stays consistent with the token used.
  return bearerToken || req.cookies.accessToken;
};

/**
 * Verifies an access token and loads the current user from the database.
 * Shared by the REST auth middleware and the Socket.IO handshake middleware
 * so both transports enforce identical rules (deleted/blocked accounts and
 * password-change token revocation included). Throws AppError on failure;
 * callers decide how to surface it (HTTP status vs. socket error).
 */
export const authenticateAccessToken = async (
  token: string,
): Promise<RequestUser> => {
  const verifiedToken = jwtUtils.verifyToken(token, config.jwt_access_secret);

  if (!verifiedToken.success) {
    throw new AppError(httpStatus.UNAUTHORIZED, verifiedToken.error);
  }

  const { email, userId } = verifiedToken.data as JwtPayload;

  // The role is loaded from the database because a role in an existing
  // token may be stale (for example, after an owner application is approved).
  const user = await prisma.user.findUnique({
    where: {
      id: userId,
      email,
    },
  });

  if (!user) {
    throw new AppError(
      httpStatus.UNAUTHORIZED,
      "User not found. Please log in again.",
    );
  }

  if (user.status === UserStatus.DELETED) {
    throw new AppError(
      httpStatus.UNAUTHORIZED,
      "This account no longer exists. Please log in again.",
    );
  }

  if (user.status === UserStatus.BLOCKED) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "Your account has been blocked. Please contact support.",
    );
  }

  // Password change/reset revokes tokens issued before it.
  if (
    jwtUtils.isIssuedBeforePasswordChange(
      verifiedToken.data as JwtPayload,
      user.passwordChangedAt,
    )
  ) {
    throw new AppError(
      httpStatus.UNAUTHORIZED,
      "Your session has expired. Please log in again.",
    );
  }

  return {
    email: user.email,
    userId: user.id,
    role: user.role,
  };
};

// auth(Role.ADMIN, Role.USER, Role.Author)
// auth() => ...requiredRoles => [Role.ADMIN, Role.USER, Role.AUTHOR]
export const auth = (...requiredRoles: Role[]) => {
  return catchAsync(async (req: Request, res: Response, next: NextFunction) => {
    const token = extractAccessToken(req);

    if (!token) {
      throw new AppError(
        httpStatus.UNAUTHORIZED,
        "You are not logged in. Please log in to access this resource.",
      );
    }

    const user = await authenticateAccessToken(token);

    if (requiredRoles.length && !requiredRoles.includes(user.role)) {
      throw new AppError(
        httpStatus.FORBIDDEN,
        "Forbidden. You don't have permission to access this resource.",
      );
    }

    req.user = user;

    next();
  });
};

// Use this for public endpoints (for example, viewing published properties):
// req.user is set when logged in, but missing or invalid tokens are handled
// anonymously by calling next() without throwing an error.
export const optionalAuth = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
  const token = extractAccessToken(req);

  if (!token) {
    return next();
  }

  try {
    req.user = await authenticateAccessToken(token);
  } catch {
    // Invalid/expired token, deleted or blocked account: treat the request
    // as anonymous instead of rejecting it.
    return next();
  }

  next();
});
