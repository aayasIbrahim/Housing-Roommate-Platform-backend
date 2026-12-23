import type { Request, Response } from "express";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { getUserOrThrow } from "../../utils/getUserOrThrow";
import { sendResponse } from "../../utils/sendResponse";
import { ReviewService } from "./review.service";

const createReview = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const review = await ReviewService.createReview(user.userId, req.body);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.CREATED,
		message:
			"Review submitted successfully. It will be visible after moderation",
		data: review,
	});
});

const getPublicReviews = catchAsync(async (req: Request, res: Response) => {
	const { data, meta } = await ReviewService.getPublicReviews(req.query);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Reviews retrieved successfully",
		data,
		meta,
	});
});

const getMyReviews = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const { data, meta } = await ReviewService.getMyReviews(
		user.userId,
		req.query,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "My reviews retrieved successfully",
		data,
		meta,
	});
});

const getAllReviews = catchAsync(async (req: Request, res: Response) => {
	const { data, meta } = await ReviewService.getAllReviews(req.query);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Reviews retrieved successfully",
		data,
		meta,
	});
});

const getPropertyReviews = catchAsync(async (req: Request, res: Response) => {
	const { data, meta } = await ReviewService.getPropertyReviews(
		req.params.propertyId as string,
		req.query,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Property reviews retrieved successfully",
		data,
		meta,
	});
});

const getPropertyRatingSummary = catchAsync(
	async (req: Request, res: Response) => {
		const summary = await ReviewService.getPropertyRatingSummary(
			req.user ? { userId: req.user.userId, role: req.user.role } : null,
			req.params.propertyId as string,
		);

		sendResponse(res, {
			success: true,
			statusCode: httpStatus.OK,
			message: "Rating summary retrieved successfully",
			data: summary,
		});
	},
);

const getReviewById = catchAsync(async (req: Request, res: Response) => {
	const review = await ReviewService.getReviewById(
		req.user ? { userId: req.user.userId, role: req.user.role } : null,
		req.params.id as string,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Review retrieved successfully",
		data: review,
	});
});

const updateReview = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const review = await ReviewService.updateReview(
		user.userId,
		req.params.id as string,
		req.body,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Review updated successfully",
		data: review,
	});
});

const deleteReview = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	await ReviewService.deleteReview(user.userId, req.params.id as string);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Review deleted successfully",
		data: null,
	});
});

const respondToReview = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const review = await ReviewService.respondToReview(
		user.userId,
		req.params.id as string,
		req.body,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Response saved successfully",
		data: review,
	});
});

const moderateReview = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const review = await ReviewService.moderateReview(
		user.userId,
		req.params.id as string,
		req.body,
		req.ip,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: `Review ${req.body.status.toLowerCase()} successfully`,
		data: review,
	});
});

export const ReviewController = {
	createReview,
	getPublicReviews,
	getMyReviews,
	getAllReviews,
	getPropertyReviews,
	getPropertyRatingSummary,
	getReviewById,
	updateReview,
	deleteReview,
	respondToReview,
	moderateReview,
};
