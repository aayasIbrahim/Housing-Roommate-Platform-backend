import type { Request, Response } from "express";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { getUserOrThrow } from "../../utils/getUserOrThrow";
import { sendResponse } from "../../utils/sendResponse";
import { UserService } from "./user.service";

const updateMyInfo = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const updated = await UserService.updateMyInfo(user.userId, req.body);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Profile information updated successfully",
		data: updated,
	});
});

/** Multipart form field: image (JPEG/PNG/WEBP). */
const uploadAvatar = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const updated = await UserService.uploadAvatar(user.userId, req.file);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Profile image uploaded successfully",
		data: updated,
	});
});

const removeAvatar = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const updated = await UserService.removeAvatar(user.userId);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Profile image removed successfully",
		data: updated,
	});
});

const getAllUsers = catchAsync(async (req: Request, res: Response) => {
	const { data, meta } = await UserService.getAllUsers(req.query);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Users retrieved successfully",
		data,
		meta,
	});
});

const getUserById = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const found = await UserService.getUserById(
		{ userId: user.userId, role: user.role },
		req.params.id as string,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "User retrieved successfully",
		data: found,
	});
});

const changeUserRole = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const updated = await UserService.changeUserRole(
		user.userId,
		req.params.id as string,
		req.body,
		req.ip,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: `User role changed to ${req.body.role.toLowerCase()} successfully`,
		data: updated,
	});
});

const changeUserStatus = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const updated = await UserService.changeUserStatus(
		user.userId,
		req.params.id as string,
		req.body,
		req.ip,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: `User account ${req.body.status === "BLOCKED" ? "blocked" : "unblocked"} successfully`,
		data: updated,
	});
});

export const UserController = {
	updateMyInfo,
	uploadAvatar,
	removeAvatar,
	getAllUsers,
	getUserById,
	changeUserRole,
	changeUserStatus,
};
