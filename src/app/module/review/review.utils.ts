import type { IQuery } from "../../interfaces";
import { getPagination } from "../../utils/pagination";

export const reviewInclude = {
	author: {
		select: {
			id: true,
			email: true,
			firstName: true,
			lastName: true,
			imageUrl: true,
			role: true,
		},
	},
	property: {
		select: {
			id: true,
			title: true,
			city: true,
			propertyType: true,
			status: true,
			ownerId: true,
			images: {
				orderBy: [
					{ isPrimary: "desc" as const },
					{ sortOrder: "asc" as const },
				],
				take: 1,
			},
		},
	},
	booking: {
		select: {
			id: true,
			status: true,
			moveInDate: true,
			moveOutDate: true,
		},
	},
};

export const paginateReviews = (query: IQuery) =>
	getPagination({
		query,
		allowedSortFields: ["createdAt", "updatedAt", "rating"],
		defaultSortBy: "createdAt",
		defaultLimit: 10,
		maxLimit: 100,
	});
