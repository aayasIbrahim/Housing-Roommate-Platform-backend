import httpStatus from "http-status";
import {
	AdminAuditType,
	Gender,
	PropertyType,
} from "../../../generated/prisma/enums";
import type { Prisma } from "../../../generated/prisma/client";
import type { IQuery } from "../../interfaces";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import { buildPaginationMeta } from "../../utils/pagination";
import type { UpsertProfilePayload } from "./userProfile.interface";
import { paginateProfiles, profileInclude } from "./userProfile.utils";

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

const parseBooleanFilter = (value: unknown, field: string) => {
	if (value === undefined) return undefined;
	if (value === "true") return true;
	if (value === "false") return false;
	throw new AppError(
		httpStatus.BAD_REQUEST,
		`Invalid ${field} filter. Allowed: true, false`,
	);
};

const getProfileByUserId = async (userId: string) =>
	prisma.userProfile.findUnique({
		where: { userId },
		include: profileInclude,
	});

const getMyProfile = async (userId: string) => {
	const profile = await getProfileByUserId(userId);

	if (!profile) {
		throw new AppError(httpStatus.NOT_FOUND, "Profile not found");
	}

	return profile;
};

/** Looks up any user's profile — the profile fields are the public-facing
 * part of an account (bio, occupation, preferences), so any logged-in
 * user (e.g. a seeker viewing an owner's profile) may see them. */
const getProfileByUser = async (userId: string) => {
	assertUuid(userId, "userId");

	const profile = await getProfileByUserId(userId);

	if (!profile) {
		throw new AppError(httpStatus.NOT_FOUND, "Profile not found");
	}

	return profile;
};

type ProfileWriteData = {
	bio?: string | null;
	gender?: Gender | null;
	occupation?: string | null;
	university?: string | null;
	hasPets?: boolean | null;
	isSmoker?: boolean | null;
	preferredPropertyType?: PropertyType | null;
	preferredCity?: string | null;
	budgetMin?: number | null;
	budgetMax?: number | null;
	moveInDate?: Date | null;
	languages?: string[];
};

/** Creates the profile on first save, otherwise merges the provided
 * fields. Omitted fields stay untouched; explicit null (or an empty
 * string for text fields) clears a value. */
const upsertMyProfile = async (
	userId: string,
	payload: UpsertProfilePayload,
) => {
	const existing = await prisma.userProfile.findUnique({
		where: { userId },
		select: { budgetMin: true, budgetMax: true },
	});

	const effectiveMin =
		payload.budgetMin !== undefined
			? payload.budgetMin
			: existing?.budgetMin
				? Number(existing.budgetMin.toString())
				: null;
	const effectiveMax =
		payload.budgetMax !== undefined
			? payload.budgetMax
			: existing?.budgetMax
				? Number(existing.budgetMax.toString())
				: null;

	if (
		effectiveMin !== null &&
		effectiveMax !== null &&
		effectiveMin > effectiveMax
	) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"budgetMin cannot be greater than budgetMax",
		);
	}

	const nullIfEmpty = (value: string | null | undefined) =>
		value === "" ? null : value;

	const data: ProfileWriteData = {};
	if (payload.bio !== undefined) data.bio = nullIfEmpty(payload.bio);
	if (payload.gender !== undefined) data.gender = payload.gender;
	if (payload.occupation !== undefined)
		data.occupation = nullIfEmpty(payload.occupation);
	if (payload.university !== undefined)
		data.university = nullIfEmpty(payload.university);
	if (payload.hasPets !== undefined) data.hasPets = payload.hasPets;
	if (payload.isSmoker !== undefined) data.isSmoker = payload.isSmoker;
	if (payload.preferredPropertyType !== undefined)
		data.preferredPropertyType = payload.preferredPropertyType;
	if (payload.preferredCity !== undefined)
		data.preferredCity = nullIfEmpty(payload.preferredCity);
	if (payload.budgetMin !== undefined) data.budgetMin = payload.budgetMin;
	if (payload.budgetMax !== undefined) data.budgetMax = payload.budgetMax;
	if (payload.moveInDate !== undefined) data.moveInDate = payload.moveInDate;
	if (payload.languages !== undefined) data.languages = payload.languages;

	return prisma.userProfile.upsert({
		where: { userId },
		create: { userId, ...data },
		update: data,
		include: profileInclude,
	});
};

/** Common filters for the ADMIN profile list. */
const buildProfileWhere = (query: IQuery) => {
	const conditions: Prisma.UserProfileWhereInput[] = [];

	assertEnumFilter(query.gender, Object.values(Gender), "gender");
	if (query.gender) {
		conditions.push({ gender: query.gender as Gender });
	}

	assertEnumFilter(
		query.preferredPropertyType,
		Object.values(PropertyType),
		"preferredPropertyType",
	);
	if (query.preferredPropertyType) {
		conditions.push({
			preferredPropertyType: query.preferredPropertyType as PropertyType,
		});
	}

	const hasPets = parseBooleanFilter(query.hasPets, "hasPets");
	if (hasPets !== undefined) {
		conditions.push({ hasPets });
	}

	const isSmoker = parseBooleanFilter(query.isSmoker, "isSmoker");
	if (isSmoker !== undefined) {
		conditions.push({ isSmoker });
	}

	if (query.preferredCity) {
		conditions.push({
			preferredCity: {
				equals: String(query.preferredCity),
				mode: "insensitive",
			},
		});
	}

	if (query.searchTerm) {
		const term = String(query.searchTerm);
		conditions.push({
			OR: [
				{ bio: { contains: term, mode: "insensitive" } },
				{ occupation: { contains: term, mode: "insensitive" } },
				{ university: { contains: term, mode: "insensitive" } },
				{ preferredCity: { contains: term, mode: "insensitive" } },
				{ user: { email: { contains: term, mode: "insensitive" } } },
				{ user: { firstName: { contains: term, mode: "insensitive" } } },
				{ user: { lastName: { contains: term, mode: "insensitive" } } },
			],
		});
	}

	return { AND: conditions } satisfies Prisma.UserProfileWhereInput;
};

/** ADMIN can browse/search all profiles (support & moderation). */
const getAllProfiles = async (query: IQuery) => {
	const { page, limit, skip, sortBy, sortOrder } = paginateProfiles(query);
	const where = buildProfileWhere(query);

	const [total, profiles] = await Promise.all([
		prisma.userProfile.count({ where }),
		prisma.userProfile.findMany({
			where,
			include: profileInclude,
			skip,
			take: limit,
			orderBy: { [sortBy]: sortOrder },
		}),
	]);

	return {
		data: profiles,
		meta: buildPaginationMeta(page, limit, total),
	};
};

/** The user deletes their own profile row (account itself stays). */
const deleteMyProfile = async (userId: string) => {
	const profile = await prisma.userProfile.findUnique({
		where: { userId },
		select: { id: true },
	});

	if (!profile) {
		throw new AppError(httpStatus.NOT_FOUND, "Profile not found");
	}

	await prisma.userProfile.delete({ where: { userId } });
};

/** ADMIN removes a user's profile (e.g. policy-violating bio). */
const deleteProfileByUserId = async (
	adminId: string,
	userId: string,
	ipAddress?: string,
) => {
	assertUuid(userId, "userId");

	const profile = await prisma.userProfile.findUnique({
		where: { userId },
		select: { id: true },
	});

	if (!profile) {
		throw new AppError(httpStatus.NOT_FOUND, "Profile not found");
	}

	await prisma.$transaction(async (tx) => {
		await tx.userProfile.delete({ where: { userId } });

		await tx.adminAuditLog.create({
			data: {
				actorId: adminId,
				action: "USER_PROFILE_DELETED",
				targetType: AdminAuditType.USER_PROFILE,
				targetId: userId,
				details: { userId, profileId: profile.id },
				ipAddress,
			},
		});
	});
};

export const UserProfileService = {
	getMyProfile,
	getProfileByUser,
	upsertMyProfile,
	getAllProfiles,
	deleteMyProfile,
	deleteProfileByUserId,
};
