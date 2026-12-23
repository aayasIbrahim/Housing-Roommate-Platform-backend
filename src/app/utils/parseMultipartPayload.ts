import type { Request } from "express";
import httpStatus from "http-status";
import { AppError } from "./AppError";

/**
 * In multipart requests, body fields are usually strings, so the actual
 * payload must be sent as a JSON string in the 'data' field. This helper
 * parses that value into an object. For plain JSON requests, it returns
 * req.body so controllers can handle both formats consistently.
 *
 * The label is used in error messages, for example
 * "Property data must be ..." or "Application data must be ...".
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
