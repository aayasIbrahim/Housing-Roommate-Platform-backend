import type { Request, Response } from "express";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { getUserOrThrow } from "../../utils/getUserOrThrow";
import { sendResponse } from "../../utils/sendResponse";
import { BookingService } from "./booking.service";

const createBooking = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const booking = await BookingService.createBooking(user.userId, req.body);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.CREATED,
		message: "Booking request created successfully",
		data: booking,
	});
});

const getMyBookings = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const { data, meta } = await BookingService.getMyBookings(
		user.userId,
		req.query,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "My bookings retrieved successfully",
		data,
		meta,
	});
});

const getIncomingBookings = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const { data, meta } = await BookingService.getIncomingBookings(
		user.userId,
		req.query,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Incoming bookings retrieved successfully",
		data,
		meta,
	});
});

const getAllBookings = catchAsync(async (req: Request, res: Response) => {
	const { data, meta } = await BookingService.getAllBookings(req.query);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Bookings retrieved successfully",
		data,
		meta,
	});
});

const getBookingById = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const booking = await BookingService.getBookingById(
		{ userId: user.userId, role: user.role },
		req.params.id as string,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Booking retrieved successfully",
		data: booking,
	});
});

const respondToBooking = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const booking = await BookingService.respondToBooking(
		user.userId,
		req.params.id as string,
		req.body,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: `Booking ${req.body.status.toLowerCase()} successfully`,
		data: booking,
	});
});

const cancelBooking = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const booking = await BookingService.cancelBooking(
		{ userId: user.userId, role: user.role },
		req.params.id as string,
		req.body ?? {},
		req.ip,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Booking cancelled successfully",
		data: booking,
	});
});

const completeBooking = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const booking = await BookingService.completeBooking(
		user.userId,
		req.params.id as string,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Booking completed successfully",
		data: booking,
	});
});

export const BookingController = {
	createBooking,
	getMyBookings,
	getIncomingBookings,
	getAllBookings,
	getBookingById,
	respondToBooking,
	cancelBooking,
	completeBooking,
};
