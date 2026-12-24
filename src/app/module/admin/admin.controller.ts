import type { Request, Response } from "express";
import httpStatus from "http-status";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { AdminService } from "./admin.service";

const getDashboardOverview = catchAsync(async (req: Request, res: Response) => {
	const data = await AdminService.getDashboardOverview(req.query);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Dashboard overview retrieved successfully",
		data,
	});
});

const getAuditLogs = catchAsync(async (req: Request, res: Response) => {
	const { data, meta } = await AdminService.getAuditLogs(req.query);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Audit logs retrieved successfully",
		data,
		meta,
	});
});

const getAuditLogById = catchAsync(async (req: Request, res: Response) => {
	const auditLog = await AdminService.getAuditLogById(req.params.id as string);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Audit log retrieved successfully",
		data: auditLog,
	});
});

export const AdminController = {
	getDashboardOverview,
	getAuditLogs,
	getAuditLogById,
};
