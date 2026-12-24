import type { Prisma } from "../../../generated/prisma/client";
import type { IQuery } from "../../interfaces";
import { getPagination } from "../../utils/pagination";
import { userSafeSelect } from "../auth/auth.interface";

/** Safe user fields (never password/tokens) plus the profile row. */
export const userWithProfileSelect = {
	...userSafeSelect,
	profile: true,
} satisfies Prisma.UserSelect;

export const paginateUsers = (query: IQuery) =>
	getPagination({
		query,
		allowedSortFields: ["createdAt", "lastLoginAt", "firstName"],
		defaultSortBy: "createdAt",
		defaultLimit: 10,
		maxLimit: 100,
	});
