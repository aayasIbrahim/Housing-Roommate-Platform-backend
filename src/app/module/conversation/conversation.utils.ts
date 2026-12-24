import type { IQuery } from "../../interfaces";
import { getPagination } from "../../utils/pagination";

const userSelect = {
	id: true,
	email: true,
	firstName: true,
	lastName: true,
	imageUrl: true,
	role: true,
} as const;

/**
 * Conversation detail/list er include. `userId` dile unreadCount sudhu
 * onno party er unread message gonbe; na dile (admin list) sob unread.
 * Response e service `messages` (take 1) ke `lastMessage` hisebe map kore.
 */
export const getConversationInclude = (userId?: string) => ({
	seeker: { select: userSelect },
	owner: { select: userSelect },
	property: {
		select: {
			id: true,
			title: true,
			city: true,
			propertyType: true,
			status: true,
			rentAmount: true,
			currency: true,
			ownerId: true,
			images: {
				orderBy: [
					{ isPrimary: "desc" as const },
					{ sortOrder: "asc" as const },
				],
				take: 1,
			},
		},
	},
	booking: {
		select: {
			id: true,
			status: true,
			moveInDate: true,
			moveOutDate: true,
			rentAmount: true,
			currency: true,
		},
	},
	messages: {
		orderBy: { createdAt: "desc" as const },
		take: 1,
		include: { sender: { select: userSelect } },
	},
	_count: {
		select: {
			messages: {
				where: userId
					? { readAt: null, senderId: { not: userId } }
					: { readAt: null },
			},
		},
	},
});

export const messageInclude = {
	sender: { select: userSelect },
};

export const paginateConversations = (query: IQuery) =>
	getPagination({
		query,
		allowedSortFields: ["createdAt", "updatedAt"],
		defaultSortBy: "updatedAt",
		defaultLimit: 10,
		maxLimit: 100,
	});

export const paginateMessages = (query: IQuery) =>
	getPagination({
		query,
		allowedSortFields: ["createdAt"],
		defaultSortBy: "createdAt",
		// Chat thread chronological order e asbe (purano -> notun)
		defaultSortOrder: "asc",
		defaultLimit: 20,
		maxLimit: 100,
	});
