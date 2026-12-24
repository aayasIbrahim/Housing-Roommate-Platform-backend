import type { PaymentPurpose } from "../../../generated/prisma/enums";

export type CreatePaymentPayload = {
	purpose: PaymentPurpose;
	bookingId?: string;
	// Only used for a standalone PLATFORM_FEE payment (no booking). For
	// booking payments the owner, amount and currency are derived from
	// the booking snapshot, never accepted from the client.
	ownerId?: string;
	amount?: number;
	currency?: string;
	idempotencyKey?: string;
};

export type CreateRefundPayload = {
	amount?: number;
	reason?: string;
};

export type Requester = {
	userId: string;
	role: string;
};
