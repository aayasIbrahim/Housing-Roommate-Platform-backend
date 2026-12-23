import z from "zod";
import { ReviewStatus } from "../../../generated/prisma/enums";

export const createReviewSchema = z.object({
	bookingId: z.uuid({ error: "A valid bookingId is required" }),
	rating: z
		.number({ error: "Rating is required" })
		.int("Rating must be a whole number")
		.min(1, "Rating must be at least 1")
		.max(5, "Rating must be at most 5"),
	comment: z.string().trim().max(2000).optional(),
});

// Sob field optional, kintu khali body allow na
export const updateReviewSchema = z
	.object({
		rating: z
			.number()
			.int("Rating must be a whole number")
			.min(1, "Rating must be at least 1")
			.max(5, "Rating must be at most 5")
			.optional(),
		comment: z.string().trim().max(2000).optional(),
	})
	.refine((data) => Object.keys(data).length > 0, {
		message: "Provide at least one field to update",
	});

export const respondReviewSchema = z.object({
	ownerResponse: z
		.string({ error: "Owner response is required" })
		.trim()
		.min(1, "Owner response is required")
		.max(2000),
});

export const moderateReviewSchema = z.object({
	status: z.enum([ReviewStatus.PUBLISHED, ReviewStatus.HIDDEN], {
		error: "Status must be PUBLISHED or HIDDEN",
	}),
});
