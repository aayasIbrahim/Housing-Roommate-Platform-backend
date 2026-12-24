import type { Request, Response } from "express";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { getUserOrThrow } from "../../utils/getUserOrThrow";
import { sendResponse } from "../../utils/sendResponse";
import { ReportService } from "./report.service";

const createReport = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const report = await ReportService.createReport(user.userId, req.body);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.CREATED,
		message: "Report submitted successfully",
		data: report,
	});
});

const getMyReports = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const { data, meta } = await ReportService.getMyReports(
		user.userId,
		req.query,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "My reports retrieved successfully",
		data,
		meta,
	});
});

const getAllReports = catchAsync(async (req: Request, res: Response) => {
	const { data, meta } = await ReportService.getAllReports(req.query);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Reports retrieved successfully",
		data,
		meta,
	});
});

const getReportById = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const report = await ReportService.getReportById(
		{ userId: user.userId, role: user.role },
		req.params.id as string,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Report retrieved successfully",
		data: report,
	});
});

const assignReport = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const report = await ReportService.assignReport(
		user.userId,
		req.params.id as string,
		req.body,
		req.ip,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Report assigned successfully",
		data: report,
	});
});

const updateReportStatus = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const report = await ReportService.updateReportStatus(
		user.userId,
		req.params.id as string,
		req.body,
		req.ip,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: `Report ${req.body.status.toLowerCase().replace("_", " ")} successfully`,
		data: report,
	});
});

const deleteReport = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	await ReportService.deleteReport(
		{ userId: user.userId, role: user.role },
		req.params.id as string,
		req.ip,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Report deleted successfully",
		data: null,
	});
});

export const ReportController = {
	createReport,
	getMyReports,
	getAllReports,
	getReportById,
	assignReport,
	updateReportStatus,
	deleteReport,
};
