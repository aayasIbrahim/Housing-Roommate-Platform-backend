import httpStatus from "http-status";
import { AppError } from "./AppError";

/**
 * Shared query-filter validation/parsing helpers for every module service.
 * List builders call these on `req.query` values (all strings at runtime)
 * so all modules reject bad enum/uuid/date/number filters identically.
 */

export const UUID_REGEX =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (value: string) => UUID_REGEX.test(value);

/** Throws 400 unless `value` is a uuid (for required path/query ids). */
export const assertUuid = (value: string, field: string) => {
	if (!UUID_REGEX.test(value)) {
		throw new AppError(httpStatus.BAD_REQUEST, `${field} must be a valid id`);
	}
};

/** Same as assertUuid, but skips `undefined` (optional query filters). */
export const assertUuidFilter = (value: unknown, field: string) => {
	if (value !== undefined && !UUID_REGEX.test(String(value))) {
		throw new AppError(httpStatus.BAD_REQUEST, `${field} must be a valid id`);
	}
};

/** Throws 400 unless the optional filter is one of `allowed` (usually an enum). */
export const assertEnumFilter = (
	value: unknown,
	allowed: readonly string[],
	field: string,
) => {
	if (value !== undefined && !allowed.includes(value as string)) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`Invalid ${field} filter. Allowed: ${allowed.join(", ")}`,
		);
	}
};

export const parseDateFilter = (value: unknown, field: string) => {
	if (value === undefined) return undefined;
	const date = new Date(String(value));
	if (Number.isNaN(date.getTime())) {
		throw new AppError(httpStatus.BAD_REQUEST, `${field} must be a valid date`);
	}
	return date;
};

export const parseBooleanFilter = (value: unknown, field: string) => {
	if (value === undefined) return undefined;
	if (value === "true") return true;
	if (value === "false") return false;
	throw new AppError(
		httpStatus.BAD_REQUEST,
		`Invalid ${field} filter. Allowed: true, false`,
	);
};

export const parseNumberFilter = (value: unknown, field: string) => {
	if (value === undefined) return undefined;
	const parsed = Number(value);
	if (Number.isNaN(parsed)) {
		throw new AppError(httpStatus.BAD_REQUEST, `${field} must be a number`);
	}
	return parsed;
};

/** Non-negative finite number (amount/min/max money filters). */
export const parseAmountFilter = (value: unknown, field: string) => {
	if (value === undefined) return undefined;
	const parsed = Number(value);
	if (!Number.isFinite(parsed) || parsed < 0) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`${field} must be a non-negative number`,
		);
	}
	return parsed;
};

/** Whole number, optionally bounded (e.g. rating 1-5). */
export const parseIntFilter = (
	value: unknown,
	field: string,
	bounds: { min?: number; max?: number } = {},
) => {
	if (value === undefined) return undefined;
	const parsed = Number(value);
	const { min, max } = bounds;
	if (
		!Number.isInteger(parsed) ||
		(min !== undefined && parsed < min) ||
		(max !== undefined && parsed > max)
	) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			min !== undefined && max !== undefined
				? `${field} must be a whole number between ${min} and ${max}`
				: `${field} must be a whole number`,
		);
	}
	return parsed;
};
