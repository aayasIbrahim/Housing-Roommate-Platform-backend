import type { Request, Response } from "express";
import httpStatus from "http-status";
import { AppError } from "../../utils/AppError";
import { catchAsync } from "../../utils/catchAsync";
import { getUserOrThrow } from "../../utils/getUserOrThrow";
import { parseMultipartPayload } from "../../utils/parseMultipartPayload";
import { sendResponse } from "../../utils/sendResponse";
import { PropertyService } from "./property.service";
import { createPropertySchema } from "./property.validation";

const createProperty = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const validationResult = createPropertySchema.safeParse(
		parseMultipartPayload(req, "Property"),
	);
	if (!validationResult.success) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			validationResult.error.issues[0].message,
		);
	}

	const files = (req.files as Express.Multer.File[] | undefined) ?? [];

	const property = await PropertyService.createProperty(
		user.userId,
		validationResult.data,
		files,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.CREATED,
		message: "Property created successfully as a draft",
		data: property,
	});
});

const getPublicProperties = catchAsync(async (req: Request, res: Response) => {
	const { data, meta } = await PropertyService.getPublicProperties(req.query);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Properties retrieved successfully",
		data,
		meta,
	});
});

const getMyProperties = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const { data, meta } = await PropertyService.getMyProperties(
		user.userId,
		req.query,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "My properties retrieved successfully",
		data,
		meta,
	});
});

const getAllProperties = catchAsync(async (req: Request, res: Response) => {
	const { data, meta } = await PropertyService.getAllProperties(req.query);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Properties retrieved successfully",
		data,
		meta,
	});
});

const getPropertyById = catchAsync(async (req: Request, res: Response) => {
	const property = await PropertyService.getPropertyById(
		req.user ? { userId: req.user.userId, role: req.user.role } : null,
		req.params.id as string,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Property retrieved successfully",
		data: property,
	});
});

const updateProperty = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const property = await PropertyService.updateProperty(
		user.userId,
		req.params.id as string,
		req.body,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Property updated successfully",
		data: property,
	});
});

const submitForReview = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const property = await PropertyService.submitForReview(
		user.userId,
		req.params.id as string,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Property submitted for review successfully",
		data: property,
	});
});

const pauseProperty = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const property = await PropertyService.pauseProperty(
		user.userId,
		req.params.id as string,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Property paused successfully",
		data: property,
	});
});

const resumeProperty = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const property = await PropertyService.resumeProperty(
		user.userId,
		req.params.id as string,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Property resumed successfully",
		data: property,
	});
});

const archiveProperty = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const property = await PropertyService.archiveProperty(
		user.userId,
		req.params.id as string,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Property archived successfully",
		data: property,
	});
});

const deleteProperty = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	await PropertyService.deleteProperty(user.userId, req.params.id as string);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Property deleted successfully",
		data: null,
	});
});

const reviewProperty = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const property = await PropertyService.reviewProperty(
		user.userId,
		req.params.id as string,
		req.body,
		req.ip,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: `Property ${req.body.status.toLowerCase()} successfully`,
		data: property,
	});
});

const addPropertyImages = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const files = req.files as Express.Multer.File[] | undefined;

	const images = await PropertyService.addPropertyImages(
		user.userId,
		req.params.id as string,
		files ?? [],
		req.body.altText,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.CREATED,
		message: "Images uploaded successfully",
		data: images,
	});
});

const updatePropertyImage = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const image = await PropertyService.updatePropertyImage(
		user.userId,
		req.params.id as string,
		req.params.imageId as string,
		req.body,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Image updated successfully",
		data: image,
	});
});

const removePropertyImage = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	await PropertyService.removePropertyImage(
		user.userId,
		req.params.id as string,
		req.params.imageId as string,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Image deleted successfully",
		data: null,
	});
});

export const PropertyController = {
	createProperty,
	getPublicProperties,
	getMyProperties,
	getAllProperties,
	getPropertyById,
	updateProperty,
	submitForReview,
	pauseProperty,
	resumeProperty,
	archiveProperty,
	deleteProperty,
	reviewProperty,
	addPropertyImages,
	updatePropertyImage,
	removePropertyImage,
};
