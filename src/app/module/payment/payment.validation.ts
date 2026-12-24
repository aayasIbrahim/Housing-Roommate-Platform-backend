import z from "zod";
import { PaymentPurpose } from "../../../generated/prisma/enums";

export const createPaymentSchema = z
	.object({
		purpose: z.enum(PaymentPurpose, {
			error: "A valid payment purpose is required",
		}),
		bookingId: z.uuid({ error: "A valid bookingId is required" }).optional(),
		ownerId: z.uuid({ error: "A valid ownerId is required" }).optional(),
		amount: z
			.number({ error: "Amount must be a number" })
			.positive("Amount must be greater than 0")
			.max(9999999999.99, "Amount is too large")
			.optional(),
		currency: z
			.string()
			.trim()
			.regex(/^[A-Za-z]{3}$/, "Currency must be a 3-letter code")
			.transform((value) => value.toUpperCase())
			.optional(),
		idempotencyKey: z.string().trim().min(1).max(255).optional(),
	})
	.superRefine((data, ctx) => {
		if (data.purpose !== PaymentPurpose.PLATFORM_FEE && !data.bookingId) {
			ctx.addIssue({
				code: "custom",
				message: "bookingId is required for this payment purpose",
				path: ["bookingId"],
			});
		}

		// A standalone platform fee is not tied to a booking, so the client
		// has to say who gets paid, how much, and in which currency.
		if (data.purpose === PaymentPurpose.PLATFORM_FEE && !data.bookingId) {
			if (!data.ownerId) {
				ctx.addIssue({
					code: "custom",
					message: "ownerId is required for a standalone platform fee payment",
					path: ["ownerId"],
				});
			}
			if (data.amount === undefined) {
				ctx.addIssue({
					code: "custom",
					message: "amount is required for a standalone platform fee payment",
					path: ["amount"],
				});
			}
			if (!data.currency) {
				ctx.addIssue({
					code: "custom",
					message: "currency is required for a standalone platform fee payment",
					path: ["currency"],
				});
			}
		}
	});

export const createRefundSchema = z.object({
	amount: z
		.number({ error: "Amount must be a number" })
		.positive("Amount must be greater than 0")
		.max(9999999999.99, "Amount is too large")
		.optional(),
	reason: z.string().trim().max(2000).optional(),
});
