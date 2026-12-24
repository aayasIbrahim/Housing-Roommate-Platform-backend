import type { IQuery } from "../../interfaces";
import { getPagination } from "../../utils/pagination";

export const auditActorSelect = {
	id: true,
	email: true,
	firstName: true,
	lastName: true,
	imageUrl: true,
	role: true,
	status: true,
};

export const auditLogInclude = {
	actor: { select: auditActorSelect },
};

export const paginateAuditLogs = (query: IQuery) =>
	getPagination({
		query,
		allowedSortFields: ["createdAt"],
		defaultSortBy: "createdAt",
		defaultLimit: 20,
		maxLimit: 100,
	});

// Dashboard "recent" cards er jonno halka select — password er moto
// sensitive field kokhono include kora hobe na.
export const recentUserSelect = {
	id: true,
	email: true,
	firstName: true,
	lastName: true,
	imageUrl: true,
	role: true,
	status: true,
	createdAt: true,
};

export const recentPropertySelect = {
	id: true,
	title: true,
	city: true,
	status: true,
	rentAmount: true,
	currency: true,
	createdAt: true,
	owner: {
		select: { id: true, firstName: true, lastName: true, imageUrl: true },
	},
	images: {
		orderBy: [{ isPrimary: "desc" as const }, { sortOrder: "asc" as const }],
		take: 1,
	},
};

export const recentBookingSelect = {
	id: true,
	status: true,
	moveInDate: true,
	moveOutDate: true,
	rentAmount: true,
	currency: true,
	createdAt: true,
	property: { select: { id: true, title: true, city: true } },
	seeker: {
		select: { id: true, firstName: true, lastName: true, imageUrl: true },
	},
	owner: {
		select: { id: true, firstName: true, lastName: true, imageUrl: true },
	},
};

export const recentPaymentSelect = {
	id: true,
	purpose: true,
	status: true,
	amount: true,
	currency: true,
	createdAt: true,
	paidAt: true,
	payer: {
		select: { id: true, firstName: true, lastName: true, imageUrl: true },
	},
	owner: {
		select: { id: true, firstName: true, lastName: true, imageUrl: true },
	},
};
