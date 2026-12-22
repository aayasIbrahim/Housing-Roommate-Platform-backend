import type { NextFunction, Request, Response } from "express";
import type { JwtPayload } from "jsonwebtoken";
import type { Role } from "../../generated/prisma/enums";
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

// auth(Role.ADMIN, Role.USER, Role.Author)
// auth() => ...requiredRoles => [Role.ADMIN, Role.USER, Role.AUTHOR]
export const auth = (...requiredRoles: Role[]) => {
  return catchAsync(async (req: Request, res: Response, next: NextFunction) => {
    const bearerToken = req.headers.authorization?.startsWith("Bearer ")
      ? req.headers.authorization.slice(7).trim()
      : undefined;

    // An explicit Authorization header wins over the cookie so that the CSRF
    // exemption for header-based clients stays consistent with the token used.
    const token = bearerToken || req.cookies.accessToken;

    if (!token) {
      throw new AppError(
        httpStatus.UNAUTHORIZED,
        "You are not logged in. Please log in to access this resource.",
      );
    }

    const verifiedToken = jwtUtils.verifyToken(token, config.jwt_access_secret);

    if (!verifiedToken.success) {
      throw new AppError(httpStatus.UNAUTHORIZED, verifiedToken.error);
    }

    const { email, userId } = verifiedToken.data as JwtPayload;

    // Role DB theke neya hoy — token er purono role claim stale hote pare
    // (jemon owner application approve hole role OWNER hoye jay).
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

    if (user.status === "DELETED") {
      throw new AppError(
        httpStatus.UNAUTHORIZED,
        "This account no longer exists. Please log in again.",
      );
    }

    if (user.status === "BLOCKED") {
      throw new AppError(
        httpStatus.FORBIDDEN,
        "Your account has been blocked. Please contact support.",
      );
    }

    if (requiredRoles.length && !requiredRoles.includes(user.role)) {
      throw new AppError(
        httpStatus.FORBIDDEN,
        "Forbidden. You don't have permission to access this resource.",
      );
    }

    req.user = {
      email: user.email,
      userId: user.id,
      role: user.role,
    };

    next();
  });
};

// Public endpoint er jonno (jemon published property listing/dekhte):
// login thakle req.user bosbe, na thakle ba token invalid holeo
// anonymous hisebe next() hobe — error throw korbe na.
export const optionalAuth = catchAsync(async (req: Request, res: Response, next: NextFunction) => {
  const bearerToken = req.headers.authorization?.startsWith("Bearer ")
    ? req.headers.authorization.slice(7).trim()
    : undefined;

  const token = bearerToken || req.cookies.accessToken;

  if (!token) {
    return next();
  }

  const verifiedToken = jwtUtils.verifyToken(token, config.jwt_access_secret);

  if (!verifiedToken.success) {
    return next();
  }

  const { email, userId } = verifiedToken.data as JwtPayload;

  const user = await prisma.user.findUnique({
    where: { id: userId, email },
  });

  if (user?.status !== "ACTIVE") {
    return next();
  }

  req.user = {
    email: user.email,
    userId: user.id,
    role: user.role,
  };

  next();
});
