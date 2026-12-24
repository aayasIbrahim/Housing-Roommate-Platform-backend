export type CreateConversationPayload = {
	propertyId: string;
	bookingId?: string;
	// Optional first message — thakle conversation kholar sathe-i pathano hobe
	message?: string;
};

export type SendMessagePayload = {
	body: string;
};

export type Requester = {
	userId: string;
	role: string;
};
