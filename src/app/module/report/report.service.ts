import httpStatus from "http-status";
import {
	AdminAuditType,
	NotificationType,
	ReportStatus,
	Role,
} from "../../../generated/prisma/enums";
import type { Prisma } from "../../../generated/prisma/client";
import type { IQuery } from "../../interfaces";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import { buildPaginationMeta } from "../../utils/pagination";
import type {
	AssignReportPayload,
	CreateReportPayload,
	Requester,
	UpdateReportStatusPayload,
} from "./report.interface";
import { paginateReports, reportInclude } from "./report.utils";

const UUID_REGEX =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const assertUuid = (value: string, field: string) => {
	if (!UUID_REGEX.test(value)) {
		throw new AppError(httpStatus.BAD_REQUEST, `${field} must be a valid id`);
	}
};

const assertEnumFilter = (
	value: unknown,
	allowed: readonly string[],
	field: string,
) => {
	if (value !== undefined && !allowed.includes(value as string)) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`Invalid ${field} filter. Allowed: ${allowed.join(", ")}`,
		);
	}
};

const assertUuidFilter = (value: unknown, field: string) => {
	if (value !== undefined && !UUID_REGEX.test(String(value))) {
		throw new AppError(httpStatus.BAD_REQUEST, `${field} must be a valid id`);
	}
};

const isClosed = (status: ReportStatus) =>
	status === ReportStatus.RESOLVED || status === ReportStatus.DISMISSED;

/** System notifications about reports use the SYSTEM type — the
 * NotificationType enum has no REPORT value. */
const notifyAdminsOfNewReport = async (
	tx: Prisma.TransactionClient,
	report: { id: string; reason: string },
	targetLabel: string,
) => {
	const admins = await tx.user.findMany({
		where: { role: Role.ADMIN },
		select: { id: true },
	});

	if (admins.length === 0) return;

	await tx.notification.createMany({
		data: admins.map((admin) => ({
			userId: admin.id,
			type: NotificationType.SYSTEM,
			title: "New report submitted",
			body: `A new report (${report.reason}) was submitted about ${targetLabel}.`,
			data: { reportId: report.id, reason: report.reason },
		})),
	});
};

const createReport = async (
	reporterId: string,
	payload: CreateReportPayload,
) => {
	if (payload.reportedUserId === reporterId) {
		throw new AppError(httpStatus.BAD_REQUEST, "You cannot report yourself");
	}

	let targetLabel = "a user";

	if (payload.reportedUserId) {
		const reportedUser = await prisma.user.findUnique({
			where: { id: payload.reportedUserId },
			select: { id: true, firstName: true, lastName: true },
		});

		if (!reportedUser) {
			throw new AppError(httpStatus.NOT_FOUND, "Reported user not found");
		}

		targetLabel = `${reportedUser.firstName}${reportedUser.lastName ? ` ${reportedUser.lastName}` : ""}`;
	}

	if (payload.propertyId) {
		const property = await prisma.property.findUnique({
			where: { id: payload.propertyId },
			select: { id: true, title: true },
		});

		if (!property) {
			throw new AppError(httpStatus.NOT_FOUND, "Property not found");
		}

		targetLabel = `"${property.title}"`;
	}

	if (payload.bookingId) {
		const booking = await prisma.booking.findUnique({
			where: { id: payload.bookingId },
			select: { id: true, seekerId: true, ownerId: true },
		});

		if (!booking) {
			throw new AppError(httpStatus.NOT_FOUND, "Booking not found");
		}

		const reporter = await prisma.user.findUnique({
			where: { id: reporterId },
			select: { role: true },
		});

		const isParty =
			booking.seekerId === reporterId || booking.ownerId === reporterId;

		if (!isParty && reporter?.role !== Role.ADMIN) {
			throw new AppError(
				httpStatus.FORBIDDEN,
				"You can only report a booking you are part of",
			);
		}
	}

	// Same reporter + same target + same reason while still open = duplicate.
	const duplicate = await prisma.report.findFirst({
		where: {
			reporterId,
			reason: payload.reason,
			status: {
				in: [ReportStatus.OPEN, ReportStatus.UNDER_REVIEW],
			},
			reportedUserId: payload.reportedUserId ?? null,
			propertyId: payload.propertyId ?? null,
			bookingId: payload.bookingId ?? null,
		},
		select: { id: true },
	});

	if (duplicate) {
		throw new AppError(
			httpStatus.CONFLICT,
			"You already have an open report for this with the same reason",
		);
	}

	return prisma.$transaction(async (tx) => {
		const report = await tx.report.create({
			data: {
				reporterId,
				reportedUserId: payload.reportedUserId || undefined,
				propertyId: payload.propertyId || undefined,
				bookingId: payload.bookingId || undefined,
				reason: payload.reason,
				details: payload.details || undefined,
			},
			include: reportInclude,
		});

		await notifyAdminsOfNewReport(tx, report, targetLabel);

		return report;
	});
};

const getReportOrThrow = async (id: string) => {
	const report = await prisma.report.findUnique({
		where: { id },
		select: {
			id: true,
			reporterId: true,
			reportedUserId: true,
			propertyId: true,
			bookingId: true,
			assigneeId: true,
			reason: true,
			status: true,
		},
	});

	if (!report) {
		throw new AppError(httpStatus.NOT_FOUND, "Report not found");
	}

	return report;
};

const getReportWithInclude = async (id: string) =>
	prisma.report.findUniqueOrThrow({
		where: { id },
		include: reportInclude,
	});

/** Common filters for the my / admin report lists. */
const buildReportWhere = (query: IQuery, base: Prisma.ReportWhereInput) => {
	const conditions: Prisma.ReportWhereInput[] = [base];

	assertEnumFilter(query.status, Object.values(ReportStatus), "status");
	if (query.status) {
		conditions.push({ status: query.status as ReportStatus });
	}

	assertUuidFilter(query.propertyId, "propertyId");
	if (query.propertyId) {
		conditions.push({ propertyId: String(query.propertyId) });
	}

	assertUuidFilter(query.bookingId, "bookingId");
	if (query.bookingId) {
		conditions.push({ bookingId: String(query.bookingId) });
	}

	if (query.searchTerm) {
		const term = String(query.searchTerm);
		conditions.push({
			OR: [
				{ reason: { contains: term, mode: "insensitive" } },
				{ details: { contains: term, mode: "insensitive" } },
				{ resolution: { contains: term, mode: "insensitive" } },
				{
					property: { title: { contains: term, mode: "insensitive" } },
				},
			],
		});
	}

	return { AND: conditions } satisfies Prisma.ReportWhereInput;
};

const listReports = async (query: IQuery, base: Prisma.ReportWhereInput) => {
	const { page, limit, skip, sortBy, sortOrder } = paginateReports(query);
	const where = buildReportWhere(query, base);

	const [total, reports] = await Promise.all([
		prisma.report.count({ where }),
		prisma.report.findMany({
			where,
			include: reportInclude,
			skip,
			take: limit,
			orderBy: { [sortBy]: sortOrder },
		}),
	]);

	return {
		data: reports,
		meta: buildPaginationMeta(page, limit, total),
	};
};

/** Reports filed by the logged-in user. */
const getMyReports = async (reporterId: string, query: IQuery) =>
	listReports(query, { reporterId });

/** ADMIN moderation queue — optionally filtered by reporter/reported/assignee. */
const getAllReports = async (query: IQuery) => {
	assertUuidFilter(query.reporterId, "reporterId");
	assertUuidFilter(query.reportedUserId, "reportedUserId");
	assertUuidFilter(query.assigneeId, "assigneeId");

	return listReports(query, {
		...(query.reporterId ? { reporterId: String(query.reporterId) } : {}),
		...(query.reportedUserId
			? { reportedUserId: String(query.reportedUserId) }
			: {}),
		...(query.assigneeId ? { assigneeId: String(query.assigneeId) } : {}),
	});
};

const getReportById = async (requester: Requester, id: string) => {
	assertUuid(id, "id");

	const report = await prisma.report.findUnique({
		where: { id },
		include: reportInclude,
	});

	if (!report) {
		throw new AppError(httpStatus.NOT_FOUND, "Report not found");
	}

	const isParty =
		report.reporterId === requester.userId ||
		report.reportedUserId === requester.userId ||
		report.assigneeId === requester.userId;

	if (!isParty && requester.role !== Role.ADMIN) {
		throw new AppError(
			httpStatus.FORBIDDEN,
			"You don't have permission to access this report",
		);
	}

	return report;
};

/** ADMIN assigns the report to an (admin) assignee. Assigning an OPEN
 * report moves it to UNDER_REVIEW; reassigning keeps the status. */
const assignReport = async (
	adminId: string,
	id: string,
	payload: AssignReportPayload,
	ipAddress?: string,
) => {
	const report = await getReportOrThrow(id);

	if (isClosed(report.status)) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`This report is already ${report.status.toLowerCase()} and cannot be assigned`,
		);
	}

	const assignee = await prisma.user.findUnique({
		where: { id: payload.assigneeId },
		select: { id: true, role: true },
	});

	if (!assignee) {
		throw new AppError(httpStatus.NOT_FOUND, "Assignee user not found");
	}

	if (assignee.role !== Role.ADMIN) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"Assignee must be an admin account",
		);
	}

	const movesToReview = report.status === ReportStatus.OPEN;

	await prisma.$transaction(async (tx) => {
		await tx.report.update({
			where: { id },
			data: {
				assigneeId: payload.assigneeId,
				status: movesToReview ? ReportStatus.UNDER_REVIEW : report.status,
			},
		});

		await tx.adminAuditLog.create({
			data: {
				actorId: adminId,
				action: "REPORT_ASSIGNED",
				targetType: AdminAuditType.REPORT,
				targetId: id,
				details: {
					reporterId: report.reporterId,
					reportedUserId: report.reportedUserId,
					previousAssigneeId: report.assigneeId,
					assigneeId: payload.assigneeId,
				},
				ipAddress,
			},
		});

		await tx.notification.create({
			data: {
				userId: payload.assigneeId,
				type: NotificationType.SYSTEM,
				title: "Report assigned to you",
				body: `A report (${report.reason}) was assigned to you for review.`,
				data: { reportId: id, reason: report.reason },
			},
		});
	});

	return getReportWithInclude(id);
};

/** ADMIN moves a report to UNDER_REVIEW, RESOLVED, or DISMISSED. */
const updateReportStatus = async (
	adminId: string,
	id: string,
	payload: UpdateReportStatusPayload,
	ipAddress?: string,
) => {
	const report = await getReportOrThrow(id);

	if (isClosed(report.status)) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`This report has already been ${report.status === ReportStatus.RESOLVED ? "resolved" : "dismissed"}`,
		);
	}

	const isTerminal = isClosed(payload.status as ReportStatus);
	const resolution = payload.resolution?.trim() || null;

	await prisma.$transaction(async (tx) => {
		await tx.report.update({
			where: { id },
			data: {
				status: payload.status,
				...(isTerminal ? { resolution, resolvedAt: new Date() } : {}),
			},
		});

		await tx.adminAuditLog.create({
			data: {
				actorId: adminId,
				action: `REPORT_${payload.status}`,
				targetType: AdminAuditType.REPORT,
				targetId: id,
				details: {
					reporterId: report.reporterId,
					reportedUserId: report.reportedUserId,
					assigneeId: report.assigneeId,
					previousStatus: report.status,
					status: payload.status,
					resolution,
				},
				ipAddress,
			},
		});

		const statusLabel =
			payload.status === ReportStatus.RESOLVED
				? "resolved"
				: payload.status === ReportStatus.DISMISSED
					? "dismissed"
					: "under review";

		await tx.notification.create({
			data: {
				userId: report.reporterId,
				type: NotificationType.SYSTEM,
				title: `Your report was ${statusLabel}`,
				body:
					payload.status === ReportStatus.UNDER_REVIEW
						? `Your report (${report.reason}) is now under review by our team.`
						: `Your report (${report.reason}) was ${statusLabel}.${resolution ? ` Outcome: ${resolution}` : ""}`,
				data: {
					reportId: id,
					reason: report.reason,
					status: payload.status,
					resolution,
				},
			},
		});
	});

	return getReportWithInclude(id);
};

/** The reporter withdraws their still-open report; ADMIN can remove any
 * report (e.g. spam). Admin removals are audited. */
const deleteReport = async (
	requester: Requester,
	id: string,
	ipAddress?: string,
) => {
	const report = await getReportOrThrow(id);
	const isAdmin = requester.role === Role.ADMIN;
	const isReporter = report.reporterId === requester.userId;

	if (!isAdmin && !isReporter) {
		throw new AppError(
			httpStatus.FORBIDDEN,
			"You can only delete your own reports",
		);
	}

	if (!isAdmin && isClosed(report.status)) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"A closed report cannot be withdrawn. Contact an admin if you think this is a mistake",
		);
	}

	await prisma.$transaction(async (tx) => {
		await tx.report.delete({ where: { id } });

		if (isAdmin) {
			await tx.adminAuditLog.create({
				data: {
					actorId: requester.userId,
					action: "REPORT_DELETED",
					targetType: AdminAuditType.REPORT,
					targetId: id,
					details: {
						reporterId: report.reporterId,
						reportedUserId: report.reportedUserId,
						reason: report.reason,
						status: report.status,
					},
					ipAddress,
				},
			});
		}
	});
};

export const ReportService = {
	createReport,
	getMyReports,
	getAllReports,
	getReportById,
	assignReport,
	updateReportStatus,
	deleteReport,
};
