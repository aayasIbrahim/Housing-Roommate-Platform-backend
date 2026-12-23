import type { ReviewStatus } from "../../../generated/prisma/enums";

export type CreateReviewPayload = {
	bookingId: string;
	rating: number;
	comment?: string;
};

export type UpdateReviewPayload = {
	rating?: number;
	comment?: string;
};

export type RespondReviewPayload = {
	ownerResponse: string;
};

export type ModerateReviewPayload = {
	status: Extract<ReviewStatus, "PUBLISHED" | "HIDDEN">;
};

export type Requester = {
	userId: string;
	role: string;
};
