import httpStatus from "http-status";
import { NotificationType, Role } from "../../../generated/prisma/enums";
import type { Prisma } from "../../../generated/prisma/client";
import type { IQuery } from "../../interfaces";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import { buildPaginationMeta } from "../../utils/pagination";
import type { Requester } from "./notification.interface";
import {
	notificationInclude,
	paginateNotifications,
} from "./notification.utils";

const UUID_REGEX =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

const parseDateFilter = (value: unknown, field: string) => {
	if (value === undefined) return undefined;
	const date = new Date(String(value));
	if (Number.isNaN(date.getTime())) {
		throw new AppError(httpStatus.BAD_REQUEST, `${field} must be a valid date`);
	}
	return date;
};

const getNotificationOrThrow = async (id: string) => {
	const notification = await prisma.notification.findUnique({
		where: { id },
		select: { id: true, userId: true, readAt: true },
	});

	if (!notification) {
		throw new AppError(httpStatus.NOT_FOUND, "Notification not found");
	}

	return notification;
};

const getNotificationWithInclude = async (id: string) =>
	prisma.notification.findUniqueOrThrow({
		where: { id },
		include: notificationInclude,
	});

/** Common filters for the my / admin notification lists. */
const buildNotificationWhere = (
	query: IQuery,
	base: Prisma.NotificationWhereInput,
) => {
	const conditions: Prisma.NotificationWhereInput[] = [base];

	assertEnumFilter(query.type, Object.values(NotificationType), "type");
	if (query.type) {
		conditions.push({ type: query.type as NotificationType });
	}

	if (query.isRead !== undefined) {
		if (query.isRead === "true") {
			conditions.push({ readAt: { not: null } });
		} else if (query.isRead === "false") {
			conditions.push({ readAt: null });
		} else {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"Invalid isRead filter. Allowed: true, false",
			);
		}
	}

	if (query.searchTerm) {
		const term = String(query.searchTerm);
		conditions.push({
			OR: [
				{ title: { contains: term, mode: "insensitive" } },
				{ body: { contains: term, mode: "insensitive" } },
			],
		});
	}

	// Notifications carry ids of their source entity in the data payload
	// (bookingId/propertyId/paymentId/... set by the creating module).
	for (const field of ["bookingId", "propertyId"]) {
		assertUuidFilter(query[field], field);
		if (query[field]) {
			conditions.push({
				data: { path: [field], equals: String(query[field]) },
			});
		}
	}

	const createdFrom = parseDateFilter(query.createdFrom, "createdFrom");
	if (createdFrom) {
		conditions.push({ createdAt: { gte: createdFrom } });
	}

	const createdTo = parseDateFilter(query.createdTo, "createdTo");
	if (createdTo) {
		conditions.push({ createdAt: { lte: createdTo } });
	}

	if (createdFrom && createdTo && createdFrom > createdTo) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"createdFrom cannot be greater than createdTo",
		);
	}

	return { AND: conditions } satisfies Prisma.NotificationWhereInput;
};

const listNotifications = async (
	query: IQuery,
	base: Prisma.NotificationWhereInput,
) => {
	const { page, limit, skip, sortBy, sortOrder } = paginateNotifications(query);
	const where = buildNotificationWhere(query, base);

	const [total, notifications] = await Promise.all([
		prisma.notification.count({ where }),
		prisma.notification.findMany({
			where,
			include: notificationInclude,
			skip,
			take: limit,
			orderBy: { [sortBy]: sortOrder },
		}),
	]);

	return {
		data: notifications,
		meta: buildPaginationMeta(page, limit, total),
	};
};

/** The logged-in user's own notifications (any role). */
const getMyNotifications = async (userId: string, query: IQuery) =>
	listNotifications(query, { userId });

/** Brings the unread count for the notification bell/badge. */
const getUnreadCount = async (userId: string) => {
	const unreadCount = await prisma.notification.count({
		where: { userId, readAt: null },
	});

	return { unreadCount };
};

/** ADMIN can view every user's notifications (?userId=...&type=BOOKING). */
const getAllNotifications = async (query: IQuery) => {
	assertUuidFilter(query.userId, "userId");

	return listNotifications(query, {
		...(query.userId ? { userId: String(query.userId) } : {}),
	});
};

const getNotificationById = async (requester: Requester, id: string) => {
	const notification = await prisma.notification.findUnique({
		where: { id },
		include: notificationInclude,
	});

	if (!notification) {
		throw new AppError(httpStatus.NOT_FOUND, "Notification not found");
	}

	if (
		notification.userId !== requester.userId &&
		requester.role !== Role.ADMIN
	) {
		throw new AppError(
			httpStatus.FORBIDDEN,
			"You don't have permission to access this notification",
		);
	}

	return notification;
};

/** Marks one notification read. Idempotent — already-read stays untouched. */
const markAsRead = async (userId: string, id: string) => {
	const notification = await getNotificationOrThrow(id);

	if (notification.userId !== userId) {
		throw new AppError(
			httpStatus.FORBIDDEN,
			"You can only mark your own notifications as read",
		);
	}

	// updateMany with readAt:null as the guard so concurrent calls
	// cannot overwrite each other's readAt timestamp.
	await prisma.notification.updateMany({
		where: { id, readAt: null },
		data: { readAt: new Date() },
	});

	return getNotificationWithInclude(id);
};

/** Marks every unread notification of the user as read. */
const markAllAsRead = async (userId: string) => {
	const result = await prisma.notification.updateMany({
		where: { userId, readAt: null },
		data: { readAt: new Date() },
	});

	return { updatedCount: result.count };
};

/** The owner dismisses (hard-deletes) their own notification. */
const deleteNotification = async (userId: string, id: string) => {
	const notification = await getNotificationOrThrow(id);

	if (notification.userId !== userId) {
		throw new AppError(
			httpStatus.FORBIDDEN,
			"You can only delete your own notifications",
		);
	}

	await prisma.notification.delete({ where: { id } });
};

export const NotificationService = {
	getMyNotifications,
	getUnreadCount,
	getAllNotifications,
	getNotificationById,
	markAsRead,
	markAllAsRead,
	deleteNotification,
};
