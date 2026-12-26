import type { NextFunction, Request, Response } from "express";
import httpStatus from "http-status";
import { Prisma } from "../../generated/prisma/client";
import config from "../config";
import { AppError } from "../utils/AppError";

export const globalErrorHandler = async (
 err: any,
	_req: Request,
	res: Response,
	_next: NextFunction,
) => {
	let statusCode: number = httpStatus.INTERNAL_SERVER_ERROR;
	let errorMessage = err.message || "Internal Server Error";
	const errorName = err.name || "Internal Server Error";
	// Application errors and known Prisma errors carry messages that are safe to
	// show to clients. Unknown errors are still masked in production.
	let exposeMessage = config.node_env === "development";

	if (err instanceof Prisma.PrismaClientValidationError) {
		statusCode = httpStatus.BAD_REQUEST;
		errorMessage = "You have provided incorrect field type or missing fields";
		exposeMessage = true;
	} else if (err instanceof Prisma.PrismaClientKnownRequestError) {
		if (err.code === "P2002") {
			(statusCode = httpStatus.BAD_REQUEST),
				(errorMessage = "Duplicate Key Error");
			exposeMessage = true;
		} else if (err.code === "P2003") {
			(statusCode = httpStatus.BAD_REQUEST),
				(errorMessage = "Foreign key constraint failed");
			exposeMessage = true;
		} else if (err.code === "P2025") {
			(statusCode = httpStatus.BAD_REQUEST),
				(errorMessage =
					"An operation failed because it depends on one or more records that were required but not found.");
			exposeMessage = true;
		}
	} else if (err instanceof Prisma.PrismaClientInitializationError) {
		if (err.errorCode === "P1000") {
			statusCode = httpStatus.UNAUTHORIZED;
			errorMessage =
				"Authentication failed against database server. Please Check Your Credentials";
			exposeMessage = true;
		} else if (err.errorCode === "P1001") {
			statusCode = httpStatus.BAD_REQUEST;
			errorMessage = "Can't reach database server";
			exposeMessage = true;
		}
	} else if (err instanceof Prisma.PrismaClientUnknownRequestError) {
		statusCode = httpStatus.INTERNAL_SERVER_ERROR;
		errorMessage = "Error occurred during query execution";
		exposeMessage = true;
	} else if (err?.name === "MulterError") {
		statusCode = httpStatus.BAD_REQUEST;
		errorMessage =
			err.code === "LIMIT_FILE_SIZE"
				? `File is too large. Maximum allowed size is ${config.upload_max_file_size_mb}MB.`
				: err.code === "LIMIT_FILE_COUNT"
					? `Too many files. Maximum allowed is ${config.upload_max_files}.`
					: err.message;
		exposeMessage = true;
	} else if( err instanceof AppError){
		errorMessage = err.message
		statusCode = err.statusCode
		exposeMessage = true;
	} else if (err instanceof Error) {
		errorMessage = err.message;
	}

	// Only log server errors; expected 4xx client errors would flood logs.
	if (statusCode >= 500) {
		console.error("Error from Global Error Handler", err);
	}

	res.status(statusCode).json({
		success: false,
		statusCode: statusCode || httpStatus.INTERNAL_SERVER_ERROR,
		name: exposeMessage ? errorName : "Internal Server Error",
		message: exposeMessage ? errorMessage : "Internal Server Error",
		error: config.node_env === "development" ? err : undefined,
		stack: config.node_env === "development" ? err.stack : undefined,
	});
};