import type { NextFunction, Request, Response } from "express";
import httpStatus from "http-status";
import config from "../config";
import { AppError } from "../utils/AppError";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

const getAllowedOrigins = () => {
  const origins = new Set<string>();

  for (const url of [config.frontend_url, config.bak_url]) {
    if (!url) continue;

    try {
      origins.add(new URL(url).origin);
    } catch {
      // Ignore malformed config values.
    }
  }

  return origins;
};

/**
 * Origin-based CSRF protection for cookie-authenticated requests.
 *
 * Bearer-token requests are exempt because browsers do not attach cookies to
 * them, and the Stripe webhook is already protected by its signature. Browser
 * requests using auth cookies must come from a trusted origin.
 */
export const csrfProtection = (
  req: Request,
  _res: Response,
  next: NextFunction,
) => {
  if (SAFE_METHODS.has(req.method)) return next();

  const usesCookieAuth =
    Boolean(req.cookies?.accessToken || req.cookies?.refreshToken) &&
    !req.headers.authorization;

  if (!usesCookieAuth) return next();

  const originHeader = req.get("origin") ?? req.get("referer");

  if (!originHeader) {
    if (!req.get("sec-fetch-site")) return next();

    return next(
      new AppError(
        httpStatus.FORBIDDEN,
        "Request blocked: missing origin for a cookie-authenticated request.",
      ),
    );
  }

  let origin: string;
  try {
    origin = new URL(originHeader).origin;
  } catch {
    return next(
      new AppError(httpStatus.FORBIDDEN, "Request blocked: invalid origin."),
    );
  }

  const requestOrigin = `${req.protocol}://${req.get("host")}`;
  const isSameOrigin = origin === requestOrigin;
  const isAllowedOrigin = getAllowedOrigins().has(origin);

  if (!isSameOrigin && !isAllowedOrigin) {
    return next(
      new AppError(
        httpStatus.FORBIDDEN,
        "Request blocked: untrusted origin for a cookie-authenticated request.",
      ),
    );
  }

  next();
};
