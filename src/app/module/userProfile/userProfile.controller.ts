import type { Request, Response } from "express";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { getUserOrThrow } from "../../utils/getUserOrThrow";
import { sendResponse } from "../../utils/sendResponse";
import { UserProfileService } from "./userProfile.service";

const getMyProfile = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const profile = await UserProfileService.getMyProfile(user.userId);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "My profile retrieved successfully",
		data: profile,
	});
});

/** Creates the profile on first save, merges fields afterwards. */
const upsertMyProfile = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const profile = await UserProfileService.upsertMyProfile(
		user.userId,
		req.body,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Profile saved successfully",
		data: profile,
	});
});

const deleteMyProfile = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	await UserProfileService.deleteMyProfile(user.userId);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Profile deleted successfully",
		data: null,
	});
});

const getAllProfiles = catchAsync(async (req: Request, res: Response) => {
	const { data, meta } = await UserProfileService.getAllProfiles(req.query);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Profiles retrieved successfully",
		data,
		meta,
	});
});

const getProfileByUser = catchAsync(async (req: Request, res: Response) => {
	getUserOrThrow(req);

	const profile = await UserProfileService.getProfileByUser(
		req.params.userId as string,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Profile retrieved successfully",
		data: profile,
	});
});

const deleteProfileByUser = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	await UserProfileService.deleteProfileByUserId(
		user.userId,
		req.params.userId as string,
		req.ip,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Profile deleted successfully",
		data: null,
	});
});

export const UserProfileController = {
	getMyProfile,
	upsertMyProfile,
	deleteMyProfile,
	getAllProfiles,
	getProfileByUser,
	deleteProfileByUser,
};
