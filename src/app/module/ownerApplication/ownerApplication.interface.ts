import type { OwnerDocumentType } from "../../../generated/prisma/enums";

export type ApplyOwnerPayload = {
	businessName?: string;
	message?: string;
};

export type ReviewOwnerApplicationPayload = {
	status: "APPROVED" | "REJECTED";
	rejectionReason?: string;
};

export type AddDocumentPayload = {
	type?: OwnerDocumentType;
};

export type Requester = {
	userId: string;
	role: string;
};
