import z from "zod";
import { Gender, PropertyType } from "../../../generated/prisma/enums";

// Every field is optional and nullable: omitted fields stay untouched on
// update, an explicit null clears the stored value.
export const upsertProfileSchema = z
	.object({
		bio: z.string().trim().max(2000).nullable().optional(),
		gender: z.enum(Gender).nullable().optional(),
		occupation: z.string().trim().max(120).nullable().optional(),
		university: z.string().trim().max(180).nullable().optional(),
		hasPets: z.boolean().nullable().optional(),
		isSmoker: z.boolean().nullable().optional(),
		preferredPropertyType: z.enum(PropertyType).nullable().optional(),
		preferredCity: z.string().trim().max(100).nullable().optional(),
		budgetMin: z
			.number()
			.nonnegative("Budget minimum cannot be negative")
			.max(9999999999.99, "Budget minimum is too large")
			.nullable()
			.optional(),
		budgetMax: z
			.number()
			.nonnegative("Budget maximum cannot be negative")
			.max(9999999999.99, "Budget maximum is too large")
			.nullable()
			.optional(),
		moveInDate: z.coerce.date().nullable().optional(),
		languages: z
			.array(z.string().trim().min(1).max(50))
			.max(20, "At most 20 languages can be listed")
			.optional(),
	})
	.refine((data) => Object.keys(data).length > 0, {
		message: "Provide at least one field to update",
	});
