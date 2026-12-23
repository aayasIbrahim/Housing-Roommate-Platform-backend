import type { IQuery } from "../../interfaces";
import { getPagination } from "../../utils/pagination";

export const propertyInclude = {
	owner: {
		select: {
			id: true,
			email: true,
			firstName: true,
			lastName: true,
			phone: true,
			imageUrl: true,
			role: true,
		},
	},
	reviewedBy: {
		select: { id: true, email: true, firstName: true, lastName: true },
	},
	images: {
		orderBy: [{ isPrimary: "desc" as const }, { sortOrder: "asc" as const }],
	},
	_count: {
		select: { favorites: true, bookings: true, reviews: true },
	},
};

export const paginateProperties = (query: IQuery) =>
	getPagination({
		query,
		allowedSortFields: [
			"createdAt",
			"updatedAt",
			"publishedAt",
			"rentAmount",
			"availableFrom",
			"viewsCount",
		],
		defaultSortBy: "createdAt",
		defaultLimit: 10,
		maxLimit: 100,
	});
