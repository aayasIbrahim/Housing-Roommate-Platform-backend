import type { Role, UserStatus } from "../../../generated/prisma/enums";

export type UpdateMePayload = {
	firstName?: string;
	middleName?: string | null;
	lastName?: string | null;
	phone?: string | null;
};

export type ChangeRolePayload = {
	role: Role;
};

export type ChangeStatusPayload = {
	status: Extract<UserStatus, "ACTIVE" | "BLOCKED">;
};

export type Requester = {
	userId: string;
	role: string;
};
