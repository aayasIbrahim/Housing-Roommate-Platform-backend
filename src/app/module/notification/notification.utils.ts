import type { IQuery } from "../../interfaces";
import { getPagination } from "../../utils/pagination";

export const notificationInclude = {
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
};

export const paginateNotifications = (query: IQuery) =>
	getPagination({
		query,
		allowedSortFields: ["createdAt", "readAt"],
		defaultSortBy: "createdAt",
		defaultLimit: 10,
		maxLimit: 100,
	});
