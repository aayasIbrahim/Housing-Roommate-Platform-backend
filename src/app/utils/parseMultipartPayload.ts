import type { Request } from "express";
import httpStatus from "http-status";
import { AppError } from "./AppError";

/**
 * File upload shoho (multipart) request e body-r field gulo string hoye
 * jay, tai asol payload JSON string hisebe 'data' field e pathate hoy —
 * eta seta parse kore object return kore. Plain JSON request hole
 * req.body-i return kore, jate controller duita bhabey pathano
 * request ekvabe handle korte pare.
 *
 * label error message e bosbe, jemon "Property data must be ..." ba
 * "Application data must be ...".
 */
export const parseMultipartPayload = (
	req: Request,
	label = "Request",
): unknown => {
	if (!req.is("multipart/form-data")) {
		return req.body;
	}

	if (typeof req.body?.data !== "string") {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`${label} data must be provided as a JSON string in the 'data' field.`,
		);
	}

	try {
		return JSON.parse(req.body.data);
	} catch {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`${label} data must be a valid JSON string in the 'data' field.`,
		);
	}
};
