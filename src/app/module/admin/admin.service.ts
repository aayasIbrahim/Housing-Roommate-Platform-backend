import httpStatus from "http-status";
import {
	AdminAuditType,
	BookingStatus,
	ListingStatus,
	OwnerApplicationStatus,
	PaymentStatus,
	RefundStatus,
	ReportStatus,
	ReviewStatus,
	Role,
	UserStatus,
} from "../../../generated/prisma/enums";
import type { Prisma } from "../../../generated/prisma/client";
import type { IQuery } from "../../interfaces";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import { buildPaginationMeta } from "../../utils/pagination";
import {
	assertEnumFilter,
	assertUuidFilter,
	parseDateFilter,
	parseIntFilter,
} from "../../utils/queryFilters";
import {
	auditLogInclude,
	paginateAuditLogs,
	recentBookingSelect,
	recentPaymentSelect,
	recentPropertySelect,
	recentUserSelect,
} from "./admin.utils";

/** groupBy rows theke sob enum key soho 0-default count map banay. */
const buildCountMap = <
	K extends string,
	R extends { _count: { _all: number } },
>(
	rows: readonly R[],
	keys: readonly K[],
	getKey: (row: R) => K,
) => {
	const counts = Object.fromEntries(keys.map((key) => [key, 0])) as Record<
		K,
		number
	>;
	for (const row of rows) {
		counts[getKey(row)] = row._count._all;
	}
	return counts;
};

const sumCounts = (counts: Record<string, number>) =>
	Object.values(counts).reduce((sum, count) => sum + count, 0);

/** Prisma Decimal sum ke dashboard chart er jonno number e convert kore. */
const toAmount = (value: { toString(): string } | null | undefined) =>
	value ? Number(value.toString()) : 0;

const roundMoney = (value: number) => Math.round(value * 100) / 100;

const dayKey = (date: Date) => date.toISOString().slice(0, 10);

/**
 * ADMIN dashboard er overview — sob aggregate ek response e: entity
 * counts (status/role onujayi), money totals, last-30-days numbers,
 * needs-attention queue, daily trend series, ar recent activity lists.
 * Trend window ?days= diye change kora jay (default 30, max 90).
 */
const getDashboardOverview = async (query: IQuery) => {
	const days = parseIntFilter(query.days, "days", { min: 1, max: 90 }) ?? 30;

	const todayStart = new Date();
	todayStart.setUTCHours(0, 0, 0, 0);

	const trendStart = new Date(todayStart);
	trendStart.setUTCDate(trendStart.getUTCDate() - (days - 1));

	const thirtyDaysStart = new Date(todayStart);
	thirtyDaysStart.setUTCDate(thirtyDaysStart.getUTCDate() - 29);

	const [
		userRoleRows,
		userStatusRows,
		applicationRows,
		propertyRows,
		bookingRows,
		paymentRows,
		refundRows,
		reviewRows,
		reportRows,
		paymentAgg,
		refundAgg,
		newUsersToday,
		newUsers30,
		newProperties30,
		newBookings30,
		conversationTotal,
		messageTotal,
		unreadMessages,
		favoriteTotal,
		notificationTotal,
		unreadNotifications,
		trendUsers,
		trendBookings,
		trendPayments,
		recentAuditLogs,
		recentUsers,
		recentProperties,
		recentBookings,
		recentPayments,
	] = await Promise.all([
		prisma.user.groupBy({ by: ["role"], _count: { _all: true } }),
		prisma.user.groupBy({ by: ["status"], _count: { _all: true } }),
		prisma.ownerApplication.groupBy({
			by: ["status"],
			_count: { _all: true },
		}),
		prisma.property.groupBy({ by: ["status"], _count: { _all: true } }),
		prisma.booking.groupBy({ by: ["status"], _count: { _all: true } }),
		prisma.payment.groupBy({ by: ["status"], _count: { _all: true } }),
		prisma.refund.groupBy({ by: ["status"], _count: { _all: true } }),
		prisma.review.groupBy({ by: ["status"], _count: { _all: true } }),
		prisma.report.groupBy({ by: ["status"], _count: { _all: true } }),
		prisma.payment.aggregate({
			where: { status: PaymentStatus.SUCCEEDED },
			_sum: { amount: true, platformFee: true },
		}),
		prisma.refund.aggregate({
			where: { status: RefundStatus.SUCCEEDED },
			_sum: { amount: true },
		}),
		prisma.user.count({ where: { createdAt: { gte: todayStart } } }),
		prisma.user.count({ where: { createdAt: { gte: thirtyDaysStart } } }),
		prisma.property.count({
			where: { createdAt: { gte: thirtyDaysStart } },
		}),
		prisma.booking.count({ where: { createdAt: { gte: thirtyDaysStart } } }),
		prisma.conversation.count(),
		prisma.message.count(),
		prisma.message.count({ where: { readAt: null } }),
		prisma.favorite.count(),
		prisma.notification.count(),
		prisma.notification.count({ where: { readAt: null } }),
		prisma.user.findMany({
			where: { createdAt: { gte: trendStart } },
			select: { createdAt: true },
		}),
		prisma.booking.findMany({
			where: { createdAt: { gte: trendStart } },
			select: { createdAt: true },
		}),
		prisma.payment.findMany({
			where: {
				status: PaymentStatus.SUCCEEDED,
				createdAt: { gte: trendStart },
			},
			select: { createdAt: true, amount: true },
		}),
		prisma.adminAuditLog.findMany({
			include: auditLogInclude,
			orderBy: { createdAt: "desc" },
			take: 10,
		}),
		prisma.user.findMany({
			select: recentUserSelect,
			orderBy: { createdAt: "desc" },
			take: 5,
		}),
		prisma.property.findMany({
			select: recentPropertySelect,
			orderBy: { createdAt: "desc" },
			take: 5,
		}),
		prisma.booking.findMany({
			select: recentBookingSelect,
			orderBy: { createdAt: "desc" },
			take: 5,
		}),
		prisma.payment.findMany({
			select: recentPaymentSelect,
			orderBy: { createdAt: "desc" },
			take: 5,
		}),
	]);

	const usersByRole = buildCountMap(
		userRoleRows,
		Object.values(Role),
		(row) => row.role,
	);
	const usersByStatus = buildCountMap(
		userStatusRows,
		Object.values(UserStatus),
		(row) => row.status,
	);
	const applicationsByStatus = buildCountMap(
		applicationRows,
		Object.values(OwnerApplicationStatus),
		(row) => row.status,
	);
	const propertiesByStatus = buildCountMap(
		propertyRows,
		Object.values(ListingStatus),
		(row) => row.status,
	);
	const bookingsByStatus = buildCountMap(
		bookingRows,
		Object.values(BookingStatus),
		(row) => row.status,
	);
	const paymentsByStatus = buildCountMap(
		paymentRows,
		Object.values(PaymentStatus),
		(row) => row.status,
	);
	const refundsByStatus = buildCountMap(
		refundRows,
		Object.values(RefundStatus),
		(row) => row.status,
	);
	const reviewsByStatus = buildCountMap(
		reviewRows,
		Object.values(ReviewStatus),
		(row) => row.status,
	);
	const reportsByStatus = buildCountMap(
		reportRows,
		Object.values(ReportStatus),
		(row) => row.status,
	);

	// Daily trend — window er prottek diner jonno bucket (UTC date key).
	const labels = Array.from({ length: days }, (_, index) => {
		const date = new Date(trendStart);
		date.setUTCDate(date.getUTCDate() + index);
		return dayKey(date);
	});
	const indexByDay = new Map(labels.map((label, index) => [label, index]));
	const newUsers = labels.map(() => 0);
	const newBookings = labels.map(() => 0);
	const revenue = labels.map(() => 0);

	for (const { createdAt } of trendUsers) {
		const index = indexByDay.get(dayKey(createdAt));
		if (index !== undefined) newUsers[index] += 1;
	}
	for (const { createdAt } of trendBookings) {
		const index = indexByDay.get(dayKey(createdAt));
		if (index !== undefined) newBookings[index] += 1;
	}
	for (const payment of trendPayments) {
		const index = indexByDay.get(dayKey(payment.createdAt));
		if (index !== undefined)
			revenue[index] += Number(payment.amount.toString());
	}

	return {
		generatedAt: new Date(),
		needsAttention: {
			pendingOwnerApplications:
				applicationsByStatus[OwnerApplicationStatus.PENDING],
			pendingPropertyReviews: propertiesByStatus[ListingStatus.PENDING_REVIEW],
			pendingReviews: reviewsByStatus[ReviewStatus.PENDING],
			openReports:
				reportsByStatus[ReportStatus.OPEN] +
				reportsByStatus[ReportStatus.UNDER_REVIEW],
			pendingBookings: bookingsByStatus[BookingStatus.PENDING],
			pendingRefunds: refundsByStatus[RefundStatus.PENDING],
		},
		users: {
			total: sumCounts(usersByRole),
			byRole: usersByRole,
			byStatus: usersByStatus,
			newToday: newUsersToday,
			newLast30Days: newUsers30,
		},
		ownerApplications: {
			total: sumCounts(applicationsByStatus),
			byStatus: applicationsByStatus,
		},
		properties: {
			total: sumCounts(propertiesByStatus),
			byStatus: propertiesByStatus,
			newLast30Days: newProperties30,
		},
		bookings: {
			total: sumCounts(bookingsByStatus),
			byStatus: bookingsByStatus,
			newLast30Days: newBookings30,
		},
		payments: {
			total: sumCounts(paymentsByStatus),
			byStatus: paymentsByStatus,
			// Revenue ar platform fee sudhu SUCCEEDED payment theke.
			revenue: roundMoney(toAmount(paymentAgg._sum.amount)),
			platformFees: roundMoney(toAmount(paymentAgg._sum.platformFee)),
			refunds: {
				total: sumCounts(refundsByStatus),
				byStatus: refundsByStatus,
				refundedAmount: roundMoney(toAmount(refundAgg._sum.amount)),
			},
		},
		reviews: {
			total: sumCounts(reviewsByStatus),
			byStatus: reviewsByStatus,
		},
		reports: {
			total: sumCounts(reportsByStatus),
			byStatus: reportsByStatus,
		},
		messaging: {
			conversations: conversationTotal,
			messages: messageTotal,
			unreadMessages,
		},
		favorites: { total: favoriteTotal },
		notifications: { total: notificationTotal, unread: unreadNotifications },
		trends: {
			days,
			labels,
			newUsers,
			newBookings,
			revenue: revenue.map(roundMoney),
		},
		recent: {
			auditLogs: recentAuditLogs,
			users: recentUsers,
			properties: recentProperties,
			bookings: recentBookings,
			payments: recentPayments,
		},
	};
};

/** Audit log list er filter — sob optional, AND condition hisebe jay. */
const buildAuditLogWhere = (query: IQuery) => {
	const conditions: Prisma.AdminAuditLogWhereInput[] = [];

	assertEnumFilter(
		query.targetType,
		Object.values(AdminAuditType),
		"targetType",
	);
	if (query.targetType) {
		conditions.push({ targetType: query.targetType as AdminAuditType });
	}

	assertUuidFilter(query.actorId, "actorId");
	if (query.actorId) {
		conditions.push({ actorId: String(query.actorId) });
	}

	// targetId VarChar(255) — sob somoy uuid na-o hote pare, tai exact match
	if (query.targetId) {
		conditions.push({ targetId: String(query.targetId) });
	}

	if (query.action) {
		conditions.push({
			action: { contains: String(query.action), mode: "insensitive" },
		});
	}

	if (query.ipAddress) {
		conditions.push({ ipAddress: String(query.ipAddress) });
	}

	if (query.searchTerm) {
		const term = String(query.searchTerm);
		conditions.push({
			OR: [
				{ action: { contains: term, mode: "insensitive" } },
				{ actor: { email: { contains: term, mode: "insensitive" } } },
				{ actor: { firstName: { contains: term, mode: "insensitive" } } },
				{ actor: { lastName: { contains: term, mode: "insensitive" } } },
			],
		});
	}

	const createdFrom = parseDateFilter(query.createdFrom, "createdFrom");
	const createdTo = parseDateFilter(query.createdTo, "createdTo");
	if (createdFrom && createdTo && createdFrom > createdTo) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"createdFrom cannot be greater than createdTo",
		);
	}
	if (createdFrom || createdTo) {
		conditions.push({
			createdAt: {
				...(createdFrom ? { gte: createdFrom } : {}),
				...(createdTo ? { lte: createdTo } : {}),
			},
		});
	}

	return conditions.length > 0
		? ({ AND: conditions } satisfies Prisma.AdminAuditLogWhereInput)
		: ({} satisfies Prisma.AdminAuditLogWhereInput);
};

/**
 * ADMIN sob audit log dekhbe — egulo system/internal vabe onno module
 * gulo theke likha hoy, tai ekhane sudhu read endpoint (no create).
 */
const getAuditLogs = async (query: IQuery) => {
	const { page, limit, skip, sortBy, sortOrder } = paginateAuditLogs(query);
	const where = buildAuditLogWhere(query);

	const [total, auditLogs] = await Promise.all([
		prisma.adminAuditLog.count({ where }),
		prisma.adminAuditLog.findMany({
			where,
			include: auditLogInclude,
			skip,
			take: limit,
			orderBy: { [sortBy]: sortOrder },
		}),
	]);

	return {
		data: auditLogs,
		meta: buildPaginationMeta(page, limit, total),
	};
};

const getAuditLogById = async (id: string) => {
	const auditLog = await prisma.adminAuditLog.findUnique({
		where: { id },
		include: auditLogInclude,
	});

	if (!auditLog) {
		throw new AppError(httpStatus.NOT_FOUND, "Audit log not found");
	}

	return auditLog;
};

export const AdminService = {
	getDashboardOverview,
	getAuditLogs,
	getAuditLogById,
};
