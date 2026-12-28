import type { Request, Response } from "express";
import httpStatus from "http-status";
import { AppError } from "../../utils/AppError";
import { catchAsync } from "../../utils/catchAsync";
import { getUserOrThrow } from "../../utils/getUserOrThrow";
import { parseMultipartPayload } from "../../utils/parseMultipartPayload";
import { sendResponse } from "../../utils/sendResponse";
import { OwnerApplicationService } from "./ownerApplication.service";
import {
	applyOwnerApplicationSchema,
	ownerDocumentTypes,
} from "./ownerApplication.validation";

const apply = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);
	const files = (req.files ?? {}) as {
		[fieldname: string]: Express.Multer.File[];
	};
	const payload = parseMultipartPayload(req, "Application");

	const validationResult = applyOwnerApplicationSchema.safeParse(payload);
	if (!validationResult.success) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			validationResult.error.issues[0].message,
		);
	}

	const application = await OwnerApplicationService.apply(
		user.userId,
		validationResult.data,
	);
	const documentsToUpload = ownerDocumentTypes.map((type) => ({
		type,
		files: files[type] ?? [],
	}));
	const hasDocuments = documentsToUpload.some(({ files }) => files.length > 0);

	if (hasDocuments) {
		try {
			await Promise.all(
				documentsToUpload.map(({ type, files }) => {
					return files.length
						? OwnerApplicationService.addDocuments(
								user.userId,
								application.id,
								files,
								type,
							)
						: Promise.resolve([]);
				}),
			);
		} catch (error) {
			// Discard the just-created application if document upload fails;
			// otherwise, a PENDING application remains and retrying would
			// return an "already have a pending application" error.
			await OwnerApplicationService.discardApplication(
				user.userId,
				application.id,
			).catch((cleanupError) => {
				console.error(
					"Failed to discard owner application after document upload failure:",
					cleanupError,
				);
			});
			throw error;
		}
	}

	const result = hasDocuments
		? await OwnerApplicationService.getApplicationById(
				{ userId: user.userId, role: user.role },
				application.id,
			)
		: application;

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.CREATED,
		message:
			"Owner application submitted successfully. An admin will review it.",
		data: result,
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

const previewDocument = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const { buffer, contentType, fileName } =
		await OwnerApplicationService.getDocumentFile(
			{ userId: user.userId, role: user.role },
			req.params.id as string,
			req.params.documentId as string,
		);

	const disposition =
		req.query.download === "1" ? "attachment" : "inline";
	res.setHeader("Content-Type", contentType);
	res.setHeader(
		"Content-Disposition",
		`${disposition}; filename="${fileName}"`,
	);
	res.setHeader("Content-Length", buffer.length);
	res.setHeader("Cache-Control", "private, max-age=0");
	res.setHeader("X-Content-Type-Options", "nosniff");
	res.status(httpStatus.OK).send(buffer);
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
	previewDocument,
};
