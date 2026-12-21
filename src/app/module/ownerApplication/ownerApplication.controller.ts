import type { Request, Response } from "express";
import httpStatus from "http-status";
import { AppError } from "../../utils/AppError";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { OwnerApplicationService } from "./ownerApplication.service";

const getUserOrThrow = (req: Request) => {
	if (!req.user?.userId) {
		throw new AppError(
			httpStatus.UNAUTHORIZED,
			"You are not logged in. Please log in to access this resource.",
		);
	}
	return req.user;
};

const apply = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const application = await OwnerApplicationService.apply(
		user.userId,
		req.body,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.CREATED,
		message:
			"Owner application submitted successfully. An admin will review it.",
		data: application,
	});
});

const getMyApplications = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const { data, meta } = await OwnerApplicationService.getMyApplications(
		user.userId,
		req.query,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "My owner applications retrieved successfully",
		data,
		meta,
	});
});

const getAllApplications = catchAsync(async (req: Request, res: Response) => {
	const { data, meta } = await OwnerApplicationService.getAllApplications(
		req.query,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Owner applications retrieved successfully",
		data,
		meta,
	});
});

const getApplicationById = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const application = await OwnerApplicationService.getApplicationById(
		{ userId: user.userId, role: user.role },
		req.params.id as string,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Owner application retrieved successfully",
		data: application,
	});
});

const reviewApplication = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const application = await OwnerApplicationService.reviewApplication(
		user.userId,
		req.params.id as string,
		req.body,
		req.ip,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: `Owner application ${req.body.status.toLowerCase()} successfully`,
		data: application,
	});
});

const withdrawApplication = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const application = await OwnerApplicationService.withdrawApplication(
		user.userId,
		req.params.id as string,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Owner application withdrawn successfully",
		data: application,
	});
});

const addDocuments = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const files = req.files as Express.Multer.File[] | undefined;

	const documents = await OwnerApplicationService.addDocuments(
		user.userId,
		req.params.id as string,
		files ?? [],
		req.body.type,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.CREATED,
		message: "Documents uploaded successfully",
		data: documents,
	});
});

const removeDocument = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	await OwnerApplicationService.removeDocument(
		user.userId,
		req.params.id as string,
		req.params.documentId as string,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Document deleted successfully",
		data: null,
	});
});

export const OwnerApplicationController = {
	apply,
	getMyApplications,
	getAllApplications,
	getApplicationById,
	reviewApplication,
	withdrawApplication,
	addDocuments,
	removeDocument,
};
