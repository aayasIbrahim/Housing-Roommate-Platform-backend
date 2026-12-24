import type { IQuery } from "../../interfaces";
import { getPagination } from "../../utils/pagination";

export const profileInclude = {
	user: {
		select: {
			id: true,
			email: true,
			firstName: true,
			lastName: true,
			phone: true,
			imageUrl: true,
			role: true,
			status: true,
		},
	},
};

export const paginateProfiles = (query: IQuery) =>
	getPagination({
		query,
		allowedSortFields: [
			"createdAt",
			"updatedAt",
			"moveInDate",
			"budgetMin",
			"budgetMax",
		],
		defaultSortBy: "createdAt",
		defaultLimit: 10,
		maxLimit: 100,
	});
