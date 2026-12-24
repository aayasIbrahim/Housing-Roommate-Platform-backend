import z from "zod";
import { Role, UserStatus } from "../../../generated/prisma/enums";

// Account fields live on the User row (not UserProfile): name + phone.
export const updateMeSchema = z
	.object({
		firstName: z
			.string()
			.trim()
			.min(1, "First name is required")
			.max(100)
			.optional(),
		middleName: z.string().trim().max(100).nullable().optional(),
		lastName: z
			.string()
			.trim()
			.min(1, "Last name cannot be empty")
			.max(100)
			.nullable()
			.optional(),
		phone: z.string().trim().max(32).nullable().optional(),
	})
	.refine((data) => Object.keys(data).length > 0, {
		message: "Provide at least one field to update",
	});

export const changeRoleSchema = z.object({
	role: z.enum(Role, { error: "A valid role is required" }),
});

// DELETED is a soft-delete state managed outside this API — an admin can
// only activate or block an account here.
export const changeStatusSchema = z.object({
	status: z.enum([UserStatus.ACTIVE, UserStatus.BLOCKED], {
		error: "Status must be ACTIVE or BLOCKED",
	}),
});
