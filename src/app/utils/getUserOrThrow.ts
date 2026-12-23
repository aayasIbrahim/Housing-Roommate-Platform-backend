import type { Request } from "express";
import httpStatus from "http-status";
import type { RequestUser } from "../middleware/checkAuth";
import { AppError } from "./AppError";

/**
 * Requires req.user to be set by the auth() middleware; throws 401 when missing.
 * Import and use this helper from every module controller:
 *   const user = getUserOrThrow(req); // user.userId, user.role, user.email
 */
export const getUserOrThrow = (req: Request): RequestUser => {
	if (!req.user?.userId) {
		throw new AppError(
			httpStatus.UNAUTHORIZED,
			"You are not logged in. Please log in to access this resource.",
		);
	}
	return req.user;
};
