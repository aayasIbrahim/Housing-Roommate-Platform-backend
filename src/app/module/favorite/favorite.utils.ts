import type { IQuery } from "../../interfaces";
import { getPagination } from "../../utils/pagination";

export const favoriteInclude = {
	user: {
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
			region: true,
			propertyType: true,
			furnishing: true,
			status: true,
			rentAmount: true,
			currency: true,
			rentalPeriod: true,
			bedrooms: true,
			bathrooms: true,
			maxOccupants: true,
			availableFrom: true,
			ownerId: true,
			owner: {
				select: {
					id: true,
					firstName: true,
					lastName: true,
					imageUrl: true,
				},
			},
			images: {
				orderBy: [
					{ isPrimary: "desc" as const },
					{ sortOrder: "asc" as const },
				],
				take: 1,
			},
			_count: {
				select: { favorites: true, reviews: true },
			},
		},
	},
};

export const paginateFavorites = (query: IQuery) =>
	getPagination({
		query,
		allowedSortFields: ["createdAt"],
		defaultSortBy: "createdAt",
		defaultLimit: 10,
		maxLimit: 100,
	});
