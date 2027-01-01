export type CreateConversationPayload = {
	propertyId: string;
	bookingId?: string;
	// Optional first message — thakle conversation kholar sathe-i pathano hobe
	message?: string;
	// Idempotency key for the optional first message (client-generated UUID).
	clientMessageId?: string;
};

export type SendMessagePayload = {
	body: string;
	// Idempotency key so a retry after a lost response does not duplicate
	// the message (client-generated UUID).
	clientMessageId?: string;
};

export type Requester = {
	userId: string;
	role: string;
};
