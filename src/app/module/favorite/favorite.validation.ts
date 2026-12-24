import z from "zod";

export const createFavoriteSchema = z.object({
	propertyId: z.uuid({ error: "A valid propertyId is required" }),
});
