import z from "zod";

export const createConversationSchema = z.object({
	propertyId: z.uuid({ error: "A valid propertyId is required" }),
	bookingId: z.uuid({ error: "bookingId must be a valid id" }).optional(),
	message: z
		.string()
		.trim()
		.min(1, "Message cannot be empty")
		.max(5000)
		.optional(),
});

export const sendMessageSchema = z.object({
	body: z
		.string({ error: "Message body is required" })
		.trim()
		.min(1, "Message body is required")
		.max(5000, "Message can be at most 5000 characters"),
});
