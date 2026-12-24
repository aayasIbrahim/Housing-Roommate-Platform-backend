import type { Gender, PropertyType } from "../../../generated/prisma/enums";

export type UpsertProfilePayload = {
	bio?: string | null;
	gender?: Gender | null;
	occupation?: string | null;
	university?: string | null;
	hasPets?: boolean | null;
	isSmoker?: boolean | null;
	preferredPropertyType?: PropertyType | null;
	preferredCity?: string | null;
	budgetMin?: number | null;
	budgetMax?: number | null;
	moveInDate?: Date | null;
	languages?: string[];
};

export type Requester = {
	userId: string;
	role: string;
};
