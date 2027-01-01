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
	clientMessageId: z.uuid({ error: "clientMessageId must be a valid id" }).optional(),
});

export const sendMessageSchema = z.object({
	body: z
		.string({ error: "Message body is required" })
		.trim()
		.min(1, "Message body is required")
		.max(5000, "Message can be at most 5000 characters"),
	// Client-generated idempotency key: if the ack is lost and the client
	// retries with the same id, the service returns the already-saved
	// message instead of creating a duplicate.
	clientMessageId: z.uuid({ error: "clientMessageId must be a valid id" }).optional(),
});

// Socket.IO payloads (see conversation.socket.ts / project.md for the
// full realtime protocol).
export const joinConversationSocketSchema = z.object({
	conversationId: z.uuid({ error: "A valid conversationId is required" }),
});

export const sendMessageSocketSchema = sendMessageSchema.extend({
	conversationId: z.uuid({ error: "A valid conversationId is required" }),
});
