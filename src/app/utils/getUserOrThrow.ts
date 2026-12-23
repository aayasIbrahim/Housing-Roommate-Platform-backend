import type { Request } from "express";
import httpStatus from "http-status";
import type { RequestUser } from "../middleware/checkAuth";
import { AppError } from "./AppError";

/**
 * auth() middleware er por req.user thaka must — na thakle 401 throw kore.
 * Prottek module er controller theke import kore use koro:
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
