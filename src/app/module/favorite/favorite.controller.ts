import type { Request, Response } from "express";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { getUserOrThrow } from "../../utils/getUserOrThrow";
import { sendResponse } from "../../utils/sendResponse";
import { FavoriteService } from "./favorite.service";

const addFavorite = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const favorite = await FavoriteService.addFavorite(user.userId, req.body);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.CREATED,
		message: "Property added to favorites successfully",
		data: favorite,
	});
});

const getMyFavorites = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const { data, meta } = await FavoriteService.getMyFavorites(
		user.userId,
		req.query,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "My favorites retrieved successfully",
		data,
		meta,
	});
});

const getAllFavorites = catchAsync(async (req: Request, res: Response) => {
	const { data, meta } = await FavoriteService.getAllFavorites(req.query);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Favorites retrieved successfully",
		data,
		meta,
	});
});

const checkFavorite = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const data = await FavoriteService.checkFavorite(
		user.userId,
		req.params.propertyId as string,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Favorite status retrieved successfully",
		data,
	});
});

const getFavoriteById = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const favorite = await FavoriteService.getFavoriteById(
		{ userId: user.userId, role: user.role },
		req.params.id as string,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Favorite retrieved successfully",
		data: favorite,
	});
});

const removeFavorite = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	await FavoriteService.removeFavorite(user.userId, req.params.id as string);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Favorite removed successfully",
		data: null,
	});
});

const removeFavoriteByProperty = catchAsync(
	async (req: Request, res: Response) => {
		const user = getUserOrThrow(req);

		await FavoriteService.removeFavoriteByProperty(
			user.userId,
			req.params.propertyId as string,
		);

		sendResponse(res, {
			success: true,
			statusCode: httpStatus.OK,
			message: "Favorite removed successfully",
			data: null,
		});
	},
);

export const FavoriteController = {
	addFavorite,
	getMyFavorites,
	getAllFavorites,
	checkFavorite,
	getFavoriteById,
	removeFavorite,
	removeFavoriteByProperty,
};
