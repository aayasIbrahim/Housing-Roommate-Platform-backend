import httpStatus from "http-status";
import {
	AdminAuditType,
	NotificationType,
	Role,
	UserStatus,
} from "../../../generated/prisma/enums";
import type { Prisma } from "../../../generated/prisma/client";
import type { IQuery } from "../../interfaces";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import { buildPaginationMeta } from "../../utils/pagination";
import { userSafeSelect } from "../auth/auth.interface";
import {
	deleteFromCloudinary,
	uploadToCloudinary,
} from "../ownerApplication/ownerApplication.utils";
import type {
	ChangeRolePayload,
	ChangeStatusPayload,
	Requester,
	UpdateMePayload,
} from "./user.interface";
import { paginateUsers, userWithProfileSelect } from "./user.utils";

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

const userCoreSelect = {
	id: true,
	role: true,
	status: true,
	imageUrl: true,
	imagePublicId: true,
} satisfies Prisma.UserSelect;

const getUserCoreOrThrow = async (id: string) => {
	const user = await prisma.user.findUnique({
		where: { id },
		select: userCoreSelect,
	});

	if (!user) {
		throw new AppError(httpStatus.NOT_FOUND, "User not found");
	}

	return user;
};

const getUserWithProfile = async (id: string) =>
	prisma.user.findUniqueOrThrow({
		where: { id },
		select: userWithProfileSelect,
	});

/** The user updates their own account fields: name parts and phone. */
const updateMyInfo = async (userId: string, payload: UpdateMePayload) => {
	const nullIfEmpty = (value: string | null | undefined) =>
		value === "" ? null : value;

	const data: {
		firstName?: string;
		middleName?: string | null;
		lastName?: string | null;
		phone?: string | null;
	} = {};
	if (payload.firstName !== undefined) data.firstName = payload.firstName;
	if (payload.middleName !== undefined)
		data.middleName = nullIfEmpty(payload.middleName);
	if (payload.lastName !== undefined)
		data.lastName = nullIfEmpty(payload.lastName);
	if (payload.phone !== undefined) data.phone = nullIfEmpty(payload.phone);

	await prisma.user.update({ where: { id: userId }, data });

	return getUserWithProfile(userId);
};

/** Uploads a new avatar to Cloudinary, replaces the old one, and removes
 * the previous Cloudinary asset so replaced files do not pile up. */
const uploadAvatar = async (
	userId: string,
	file: Express.Multer.File | undefined,
) => {
	if (!file) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"Image file is required. Send it with the form field name 'image'.",
		);
	}

	if (!file.mimetype.startsWith("image/")) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"Please upload an image file (JPEG, PNG, or WEBP).",
		);
	}

	const user = await getUserCoreOrThrow(userId);

	const uploaded = await uploadToCloudinary(
		file.buffer,
		`housing/users/${userId}`,
	);

	try {
		await prisma.user.update({
			where: { id: userId },
			data: { imageUrl: uploaded.url, imagePublicId: uploaded.publicId },
		});
	} catch (error) {
		await deleteFromCloudinary(uploaded.publicId);
		throw error;
	}

	if (user.imagePublicId && user.imagePublicId !== uploaded.publicId) {
		await deleteFromCloudinary(user.imagePublicId);
	}

	return getUserWithProfile(userId);
};

/** Removes the avatar (idempotent — no image is a no-op success). */
const removeAvatar = async (userId: string) => {
	const user = await getUserCoreOrThrow(userId);

	if (!user.imageUrl && !user.imagePublicId) {
		return getUserWithProfile(userId);
	}

	await prisma.user.update({
		where: { id: userId },
		data: { imageUrl: null, imagePublicId: null },
	});

	await deleteFromCloudinary(user.imagePublicId);

	return getUserWithProfile(userId);
};

/** ADMIN can browse/search all user accounts (support & moderation). */
const getAllUsers = async (query: IQuery) => {
	const { page, limit, skip, sortBy, sortOrder } = paginateUsers(query);
	const conditions: Prisma.UserWhereInput[] = [];

	assertEnumFilter(query.role, Object.values(Role), "role");
	if (query.role) {
		conditions.push({ role: query.role as Role });
	}

	assertEnumFilter(query.status, Object.values(UserStatus), "status");
	if (query.status) {
		conditions.push({ status: query.status as UserStatus });
	}

	if (query.searchTerm) {
		const term = String(query.searchTerm);
		conditions.push({
			OR: [
				{ email: { contains: term, mode: "insensitive" } },
				{ firstName: { contains: term, mode: "insensitive" } },
				{ middleName: { contains: term, mode: "insensitive" } },
				{ lastName: { contains: term, mode: "insensitive" } },
				{ phone: { contains: term, mode: "insensitive" } },
			],
		});
	}

	const where: Prisma.UserWhereInput = { AND: conditions };

	const [total, users] = await Promise.all([
		prisma.user.count({ where }),
		prisma.user.findMany({
			where,
			select: userSafeSelect,
			skip,
			take: limit,
			orderBy: { [sortBy]: sortOrder },
		}),
	]);

	return {
		data: users,
		meta: buildPaginationMeta(page, limit, total),
	};
};

const getUserById = async (requester: Requester, id: string) => {
	assertUuid(id, "userId");

	const user = await prisma.user.findUnique({
		where: { id },
		select: userWithProfileSelect,
	});

	if (!user) {
		throw new AppError(httpStatus.NOT_FOUND, "User not found");
	}

	if (user.id !== requester.userId && requester.role !== Role.ADMIN) {
		throw new AppError(
			httpStatus.FORBIDDEN,
			"You don't have permission to access this user",
		);
	}

	return user;
};

/** ADMIN changes a user's role. Granting OWNER here is an admin decision
 * that bypasses the owner-application flow. Audited + the user is notified. */
const changeUserRole = async (
	adminId: string,
	targetId: string,
	payload: ChangeRolePayload,
	ipAddress?: string,
) => {
	assertUuid(targetId, "userId");

	if (targetId === adminId) {
		throw new AppError(httpStatus.FORBIDDEN, "You cannot change your own role");
	}

	const target = await getUserCoreOrThrow(targetId);

	if (target.role === payload.role) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`User already has the ${payload.role} role`,
		);
	}

	await prisma.$transaction(async (tx) => {
		await tx.user.update({
			where: { id: targetId },
			data: { role: payload.role },
		});

		await tx.adminAuditLog.create({
			data: {
				actorId: adminId,
				action: "USER_ROLE_CHANGED",
				targetType: AdminAuditType.USER,
				targetId,
				details: { previousRole: target.role, newRole: payload.role },
				ipAddress,
			},
		});

		await tx.notification.create({
			data: {
				userId: targetId,
				type: NotificationType.SYSTEM,
				title: "Your account role was changed",
				body: `An admin changed your role to ${payload.role.toLowerCase()}.`,
				data: { previousRole: target.role, role: payload.role },
			},
		});
	});

	return getUserWithProfile(targetId);
};

/** ADMIN blocks or unblocks an account (ACTIVE ↔ BLOCKED). Audited. */
const changeUserStatus = async (
	adminId: string,
	targetId: string,
	payload: ChangeStatusPayload,
	ipAddress?: string,
) => {
	assertUuid(targetId, "userId");

	if (targetId === adminId) {
		throw new AppError(
			httpStatus.FORBIDDEN,
			"You cannot change your own account status",
		);
	}

	const target = await getUserCoreOrThrow(targetId);

	if (target.status === payload.status) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`User account is already ${payload.status.toLowerCase()}`,
		);
	}

	const isBlocked = payload.status === UserStatus.BLOCKED;

	await prisma.$transaction(async (tx) => {
		await tx.user.update({
			where: { id: targetId },
			data: { status: payload.status },
		});

		await tx.adminAuditLog.create({
			data: {
				actorId: adminId,
				action: isBlocked ? "USER_BLOCKED" : "USER_UNBLOCKED",
				targetType: AdminAuditType.USER,
				targetId,
				details: { previousStatus: target.status, newStatus: payload.status },
				ipAddress,
			},
		});

		await tx.notification.create({
			data: {
				userId: targetId,
				type: NotificationType.SYSTEM,
				title: isBlocked
					? "Your account was blocked"
					: "Your account was unblocked",
				body: isBlocked
					? "An admin blocked your account. Please contact support."
					: "An admin unblocked your account. You can log in again.",
				data: { previousStatus: target.status, status: payload.status },
			},
		});
	});

	return getUserWithProfile(targetId);
};

export const UserService = {
	updateMyInfo,
	uploadAvatar,
	removeAvatar,
	getAllUsers,
	getUserById,
	changeUserRole,
	changeUserStatus,
};
