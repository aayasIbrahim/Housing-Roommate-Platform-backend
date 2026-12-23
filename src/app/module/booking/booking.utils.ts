import type { IQuery } from "../../interfaces";
import { getPagination } from "../../utils/pagination";

const bookingUserSelect = {
	id: true,
	email: true,
	firstName: true,
	lastName: true,
	phone: true,
	imageUrl: true,
	role: true,
} as const;

export const bookingInclude = {
	seeker: { select: bookingUserSelect },
	owner: { select: bookingUserSelect },
	property: {
		select: {
			id: true,
			title: true,
			propertyType: true,
			furnishing: true,
			status: true,
			addressLine: true,
			city: true,
			region: true,
			countryCode: true,
			bedrooms: true,
			bathrooms: true,
			maxOccupants: true,
			rentAmount: true,
			currency: true,
			rentalPeriod: true,
			availableFrom: true,
			images: {
				orderBy: [
					{ isPrimary: "desc" as const },
					{ sortOrder: "asc" as const },
				],
				take: 5,
			},
		},
	},
	review: {
		select: {
			id: true,
			rating: true,
			comment: true,
			status: true,
			createdAt: true,
		},
	},
	_count: {
		select: { payments: true },
	},
};

export const paginateBookings = (query: IQuery) =>
	getPagination({
		query,
		allowedSortFields: [
			"createdAt",
			"updatedAt",
			"moveInDate",
			"moveOutDate",
			"respondedAt",
			"rentAmount",
		],
		defaultSortBy: "createdAt",
		defaultLimit: 10,
		maxLimit: 100,
	});
