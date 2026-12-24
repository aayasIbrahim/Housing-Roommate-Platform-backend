import httpStatus from "http-status";
import {
	ListingStatus,
	PropertyType,
	Role,
} from "../../../generated/prisma/enums";
import type { Prisma } from "../../../generated/prisma/client";
import type { IQuery } from "../../interfaces";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import { buildPaginationMeta } from "../../utils/pagination";
import {
	assertEnumFilter,
	assertUuid,
	assertUuidFilter,
} from "../../utils/queryFilters";
import type { CreateFavoritePayload, Requester } from "./favorite.interface";
import { favoriteInclude, paginateFavorites } from "./favorite.utils";

const getFavoriteOrThrow = async (id: string) => {
	const favorite = await prisma.favorite.findUnique({
		where: { id },
		select: { id: true, userId: true, propertyId: true },
	});

	if (!favorite) {
		throw new AppError(httpStatus.NOT_FOUND, "Favorite not found");
	}

	return favorite;
};

/** User ekta published property nijer favorites e add korbe. */
const addFavorite = async (userId: string, payload: CreateFavoritePayload) => {
	const property = await prisma.property.findUnique({
		where: { id: payload.propertyId },
		select: { id: true, ownerId: true, title: true, status: true },
	});

	if (!property) {
		throw new AppError(httpStatus.NOT_FOUND, "Property not found");
	}

	if (property.ownerId === userId) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"You cannot favorite your own property",
		);
	}

	if (property.status !== ListingStatus.PUBLISHED) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"Only a published property can be added to favorites",
		);
	}

	// DB te userId+propertyId unique — agei thakle clear 409 dao
	const existingFavorite = await prisma.favorite.findUnique({
		where: {
			userId_propertyId: { userId, propertyId: property.id },
		},
		select: { id: true },
	});

	if (existingFavorite) {
		throw new AppError(
			httpStatus.CONFLICT,
			"This property is already in your favorites",
		);
	}

	return prisma.favorite.create({
		data: { userId, propertyId: property.id },
		include: favoriteInclude,
	});
};

/** Sob list er common filter — my/admin dut jagatei use hoy. */
const buildFavoriteWhere = (query: IQuery, base: Prisma.FavoriteWhereInput) => {
	const conditions: Prisma.FavoriteWhereInput[] = [base];

	if (query.searchTerm) {
		const term = String(query.searchTerm);
		conditions.push({
			property: {
				OR: [
					{ title: { contains: term, mode: "insensitive" } },
					{ city: { contains: term, mode: "insensitive" } },
					{ addressLine: { contains: term, mode: "insensitive" } },
				],
			},
		});
	}

	assertUuidFilter(query.propertyId, "propertyId");
	if (query.propertyId) {
		conditions.push({ propertyId: String(query.propertyId) });
	}

	// Admin list e userId filter; my list e base er userId er sathe AND
	// hoye jabe bole onno user er favorite leak hobe na (empty result asbe)
	assertUuidFilter(query.userId, "userId");
	if (query.userId) {
		conditions.push({ userId: String(query.userId) });
	}

	assertEnumFilter(
		query.propertyType,
		Object.values(PropertyType),
		"propertyType",
	);
	if (query.propertyType) {
		conditions.push({
			property: { propertyType: query.propertyType as PropertyType },
		});
	}

	assertEnumFilter(query.status, Object.values(ListingStatus), "status");
	if (query.status) {
		conditions.push({
			property: { status: query.status as ListingStatus },
		});
	}

	if (query.city) {
		conditions.push({
			property: { city: { contains: String(query.city), mode: "insensitive" } },
		});
	}

	return { AND: conditions } satisfies Prisma.FavoriteWhereInput;
};

const listFavorites = async (
	query: IQuery,
	base: Prisma.FavoriteWhereInput,
) => {
	const { page, limit, skip, sortBy, sortOrder } = paginateFavorites(query);
	const where = buildFavoriteWhere(query, base);

	const [total, favorites] = await Promise.all([
		prisma.favorite.count({ where }),
		prisma.favorite.findMany({
			where,
			include: favoriteInclude,
			skip,
			take: limit,
			orderBy: { [sortBy]: sortOrder },
		}),
	]);

	return {
		data: favorites,
		meta: buildPaginationMeta(page, limit, total),
	};
};

/** Logged-in user er nijer favorite gulo. */
const getMyFavorites = async (userId: string, query: IQuery) =>
	listFavorites(query, { userId });

/** ADMIN sob user er favorite dekhbe (?userId=...&propertyType=APARTMENT). */
const getAllFavorites = async (query: IQuery) => listFavorites(query, {});

/** Heart icon er jonno — ei property ta favorite kina. */
const checkFavorite = async (userId: string, propertyId: string) => {
	assertUuid(propertyId, "propertyId");

	const property = await prisma.property.findUnique({
		where: { id: propertyId },
		select: { id: true },
	});

	if (!property) {
		throw new AppError(httpStatus.NOT_FOUND, "Property not found");
	}

	const favorite = await prisma.favorite.findUnique({
		where: { userId_propertyId: { userId, propertyId } },
		select: { id: true, createdAt: true },
	});

	return {
		propertyId,
		isFavorite: Boolean(favorite),
		favoriteId: favorite?.id ?? null,
		favoritedAt: favorite?.createdAt ?? null,
	};
};

const getFavoriteById = async (requester: Requester, id: string) => {
	const favorite = await prisma.favorite.findUnique({
		where: { id },
		include: favoriteInclude,
	});

	if (!favorite) {
		throw new AppError(httpStatus.NOT_FOUND, "Favorite not found");
	}

	if (favorite.userId !== requester.userId && requester.role !== Role.ADMIN) {
		throw new AppError(
			httpStatus.FORBIDDEN,
			"You don't have permission to access this favorite",
		);
	}

	return favorite;
};

/** Owner nije favorite remove korbe (favorite id diye). */
const removeFavorite = async (userId: string, id: string) => {
	const favorite = await getFavoriteOrThrow(id);

	if (favorite.userId !== userId) {
		throw new AppError(
			httpStatus.FORBIDDEN,
			"You can only remove your own favorites",
		);
	}

	await prisma.favorite.delete({ where: { id } });
};

/** Heart toggle er jonno — propertyId diye nijer favorite remove korbe. */
const removeFavoriteByProperty = async (userId: string, propertyId: string) => {
	assertUuid(propertyId, "propertyId");

	const favorite = await prisma.favorite.findUnique({
		where: { userId_propertyId: { userId, propertyId } },
		select: { id: true },
	});

	if (!favorite) {
		throw new AppError(httpStatus.NOT_FOUND, "Favorite not found");
	}

	await prisma.favorite.delete({ where: { id: favorite.id } });
};

export const FavoriteService = {
	addFavorite,
	getMyFavorites,
	getAllFavorites,
	checkFavorite,
	getFavoriteById,
	removeFavorite,
	removeFavoriteByProperty,
};
