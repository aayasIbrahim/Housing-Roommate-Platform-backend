import type { BookingStatus } from "../../../generated/prisma/enums";

export type CreateBookingPayload = {
	propertyId: string;
	moveInDate: Date;
	moveOutDate?: Date;
	occupants: number;
	message?: string;
};

export type RespondBookingPayload = {
	status: Extract<BookingStatus, "APPROVED" | "REJECTED">;
};

export type CancelBookingPayload = {
	cancellationReason?: string;
};

export type Requester = {
	userId: string;
	role: string;
};
