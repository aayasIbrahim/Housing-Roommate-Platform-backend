import type { IQuery } from "../../interfaces";
import { getPagination } from "../../utils/pagination";

// The reporter's identity is kept minimal on purpose: a report can be
// about harassment or fraud, so the reporter is not exposed by email/phone.
const reporterSelect = {
	id: true,
	firstName: true,
	lastName: true,
	imageUrl: true,
	role: true,
} as const;

const partyUserSelect = {
	id: true,
	email: true,
	firstName: true,
	lastName: true,
	phone: true,
	imageUrl: true,
	role: true,
	status: true,
} as const;

export const reportInclude = {
	reporter: { select: reporterSelect },
	reportedUser: { select: partyUserSelect },
	assignee: { select: partyUserSelect },
	property: {
		select: {
			id: true,
			title: true,
			city: true,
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
			seekerId: true,
			ownerId: true,
			property: { select: { id: true, title: true } },
		},
	},
};

export const paginateReports = (query: IQuery) =>
	getPagination({
		query,
		allowedSortFields: ["createdAt", "updatedAt", "resolvedAt"],
		defaultSortBy: "createdAt",
		defaultLimit: 10,
		maxLimit: 100,
	});
