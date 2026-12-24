import type { Request, Response } from "express";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { getUserOrThrow } from "../../utils/getUserOrThrow";
import { sendResponse } from "../../utils/sendResponse";
import { NotificationService } from "./notification.service";

const getMyNotifications = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const { data, meta } = await NotificationService.getMyNotifications(
		user.userId,
		req.query,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "My notifications retrieved successfully",
		data,
		meta,
	});
});

const getUnreadCount = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const data = await NotificationService.getUnreadCount(user.userId);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Unread notification count retrieved successfully",
		data,
	});
});

const getAllNotifications = catchAsync(async (req: Request, res: Response) => {
	const { data, meta } = await NotificationService.getAllNotifications(
		req.query,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Notifications retrieved successfully",
		data,
		meta,
	});
});

const getNotificationById = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const notification = await NotificationService.getNotificationById(
		{ userId: user.userId, role: user.role },
		req.params.id as string,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Notification retrieved successfully",
		data: notification,
	});
});

const markAsRead = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const notification = await NotificationService.markAsRead(
		user.userId,
		req.params.id as string,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Notification marked as read successfully",
		data: notification,
	});
});

const markAllAsRead = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const data = await NotificationService.markAllAsRead(user.userId);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "All notifications marked as read successfully",
		data,
	});
});

const deleteNotification = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	await NotificationService.deleteNotification(
		user.userId,
		req.params.id as string,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Notification deleted successfully",
		data: null,
	});
});

export const NotificationController = {
	getMyNotifications,
	getUnreadCount,
	getAllNotifications,
	getNotificationById,
	markAsRead,
	markAllAsRead,
	deleteNotification,
};
