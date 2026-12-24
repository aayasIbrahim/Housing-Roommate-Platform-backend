import z from "zod";
import { ReportStatus } from "../../../generated/prisma/enums";

export const createReportSchema = z
	.object({
		reason: z
			.string({ error: "Reason is required" })
			.trim()
			.min(1, "Reason is required")
			.max(100),
		details: z.string().trim().max(2000).optional(),
		reportedUserId: z
			.uuid({ error: "A valid reportedUserId is required" })
			.optional(),
		propertyId: z.uuid({ error: "A valid propertyId is required" }).optional(),
		bookingId: z.uuid({ error: "A valid bookingId is required" }).optional(),
	})
	.refine((data) => data.reportedUserId || data.propertyId || data.bookingId, {
		message:
			"Provide at least one of reportedUserId, propertyId, bookingId to report",
	});

export const assignReportSchema = z.object({
	assigneeId: z.uuid({ error: "A valid assigneeId is required" }),
});

export const updateReportStatusSchema = z
	.object({
		status: z.enum(
			[
				ReportStatus.UNDER_REVIEW,
				ReportStatus.RESOLVED,
				ReportStatus.DISMISSED,
			],
			{
				error: "Status must be UNDER_REVIEW, RESOLVED, or DISMISSED",
			},
		),
		resolution: z.string().trim().max(2000).optional(),
	})
	.superRefine((data, ctx) => {
		if (data.status === ReportStatus.RESOLVED && !data.resolution?.trim()) {
			ctx.addIssue({
				code: "custom",
				message: "Resolution is required when resolving a report",
				path: ["resolution"],
			});
		}
	});
