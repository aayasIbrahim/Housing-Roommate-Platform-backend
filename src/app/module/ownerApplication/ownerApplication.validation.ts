import z from "zod";

export const applyOwnerApplicationSchema = z.object({
	businessName: z.string().trim().max(150).optional(),
	message: z.string().trim().max(2000).optional(),
});

export const reviewOwnerApplicationSchema = z
	.object({
		status: z.enum(["APPROVED", "REJECTED"], {
			error: "Status must be APPROVED or REJECTED",
		}),
		rejectionReason: z.string().trim().max(2000).optional(),
	})
	.refine(
		(data) => data.status !== "REJECTED" || Boolean(data.rejectionReason),
		{
			message: "Rejection reason is required when rejecting an application",
			path: ["rejectionReason"],
		},
	);

export const addDocumentSchema = z.object({
	type: z
		.enum([
			"GOVERNMENT_ID",
			"PROOF_OF_OWNERSHIP",
			"AUTHORIZATION_LETTER",
			"OTHER",
		])
		.default("OTHER"),
});
