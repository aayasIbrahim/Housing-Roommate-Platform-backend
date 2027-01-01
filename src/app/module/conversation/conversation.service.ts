import httpStatus from "http-status";
import {
	ListingStatus,
	NotificationType,
	Role,
} from "../../../generated/prisma/enums";
import type { Prisma } from "../../../generated/prisma/client";
import type { IQuery } from "../../interfaces";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import { buildPaginationMeta } from "../../utils/pagination";
import { assertEnumFilter, assertUuidFilter } from "../../utils/queryFilters";
import type {
	CreateConversationPayload,
	Requester,
	SendMessagePayload,
} from "./conversation.interface";
import {
	getConversationInclude,
	messageInclude,
	paginateConversations,
	paginateMessages,
} from "./conversation.utils";

/** DB response er `messages` (take 1) ke `lastMessage` ar _count ke
 * `unreadCount` hisebe sajiye dao — frontend er jonno clean shape. */
const toConversationResponse = <
	T extends { messages: unknown[]; _count: { messages: number } },
>(
	conversation: T,
) => {
	const { messages, _count, ...rest } = conversation;
	return {
		...rest,
		lastMessage: messages[0] ?? null,
		unreadCount: _count.messages,
	};
};

const getConversationOrThrow = async (id: string) => {
	const conversation = await prisma.conversation.findUnique({
		where: { id },
		select: {
			id: true,
			propertyId: true,
			seekerId: true,
			ownerId: true,
			bookingId: true,
			property: { select: { title: true } },
			seeker: { select: { firstName: true, lastName: true } },
			owner: { select: { firstName: true, lastName: true } },
		},
	});

	if (!conversation) {
		throw new AppError(httpStatus.NOT_FOUND, "Conversation not found");
	}

	return conversation;
};

const getConversationWithResponse = async (id: string, userId?: string) => {
	const conversation = await prisma.conversation.findUniqueOrThrow({
		where: { id },
		include: getConversationInclude(userId),
	});

	return toConversationResponse(conversation);
};

/** Party na hole 403. Admin read oversight chaile allowAdmin=true dao,
 * kintu message pathano/mark-read e admin participant hote parbe na. */
const assertParticipant = (
	conversation: { seekerId: string; ownerId: string },
	requester: Requester,
	allowAdmin: boolean,
) => {
	const isParticipant =
		conversation.seekerId === requester.userId ||
		conversation.ownerId === requester.userId;
	const isAdmin = allowAdmin && requester.role === Role.ADMIN;

	if (!isParticipant && !isAdmin) {
		throw new AppError(
			httpStatus.FORBIDDEN,
			"You don't have permission to access this conversation",
		);
	}
};

const fullName = (user: { firstName: string; lastName: string | null }) =>
	user.lastName ? `${user.firstName} ${user.lastName}` : user.firstName;

/** Transaction er vitore message create + conversation touch + recipient ke
 * MESSAGE notification — sendMessage ar first-message dut jagatei use hoy. */
const createMessageWithNotification = async (
	tx: Prisma.TransactionClient,
	args: {
		conversationId: string;
		senderId: string;
		recipientId: string;
		propertyId: string;
		propertyTitle: string;
		senderName: string;
		body: string;
		clientMessageId?: string;
	},
) => {
	// Idempotent retry: a client that never received the ack (connection
	// dropped mid-send) resends with the same clientMessageId and gets the
	// already-saved message back instead of a duplicate + duplicate
	// notification. The unique constraint on clientMessageId is the final
	// guard against concurrent retries.
	if (args.clientMessageId) {
		const existing = await tx.message.findUnique({
			where: { clientMessageId: args.clientMessageId },
			include: messageInclude,
		});
		if (existing) return existing;
	}

	const message = await tx.message.create({
		data: {
			conversationId: args.conversationId,
			senderId: args.senderId,
			body: args.body,
			clientMessageId: args.clientMessageId,
		},
		include: messageInclude,
	});

	await tx.conversation.update({
		where: { id: args.conversationId },
		data: { updatedAt: new Date() },
	});

	const preview =
		args.body.length > 80 ? `${args.body.slice(0, 80)}...` : args.body;

	await tx.notification.create({
		data: {
			userId: args.recipientId,
			type: NotificationType.MESSAGE,
			title: "New message received",
			body: `${args.senderName} sent you a message about "${args.propertyTitle}": "${preview}"`,
			data: {
				conversationId: args.conversationId,
				propertyId: args.propertyId,
				messageId: message.id,
				senderId: args.senderId,
			},
		},
	});

	return message;
};

/** Seeker property owner er sathe conversation khulbe. Ek property+seeker+
 * owner combo te ekta-i conversation (DB unique) — age thakle setai return
 * hobe, ar message thakle seta pathiye deya hobe (idempotent create). */
const createConversation = async (
	userId: string,
	payload: CreateConversationPayload,
) => {
	const property = await prisma.property.findUnique({
		where: { id: payload.propertyId },
		select: { id: true, ownerId: true, title: true, status: true },
	});

	if (!property) {
		throw new AppError(httpStatus.NOT_FOUND, "Property not found");
	}

	if (property.ownerId === userId) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"You cannot start a conversation about your own property",
		);
	}

	if (property.status !== ListingStatus.PUBLISHED) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"You can only message about a published property",
		);
	}

	if (payload.bookingId) {
		const booking = await prisma.booking.findUnique({
			where: { id: payload.bookingId },
			select: { id: true, propertyId: true, seekerId: true },
		});

		if (!booking) {
			throw new AppError(httpStatus.NOT_FOUND, "Booking not found");
		}

		if (booking.seekerId !== userId) {
			throw new AppError(
				httpStatus.FORBIDDEN,
				"You can only link your own booking to a conversation",
			);
		}

		if (booking.propertyId !== property.id) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"Booking does not belong to this property",
			);
		}
	}

	const sender = await prisma.user.findUniqueOrThrow({
		where: { id: userId },
		select: { firstName: true, lastName: true },
	});

	const existing = await prisma.conversation.findUnique({
		where: {
			propertyId_seekerId_ownerId: {
				propertyId: property.id,
				seekerId: userId,
				ownerId: property.ownerId,
			},
		},
		select: { id: true, bookingId: true },
	});

	if (existing) {
		if (payload.message || (payload.bookingId && !existing.bookingId)) {
			await prisma.$transaction(async (tx) => {
				if (payload.bookingId && !existing.bookingId) {
					await tx.conversation.update({
						where: { id: existing.id },
						data: { bookingId: payload.bookingId },
					});
				}

				if (payload.message) {
					await createMessageWithNotification(tx, {
						conversationId: existing.id,
						senderId: userId,
						recipientId: property.ownerId,
						propertyId: property.id,
						propertyTitle: property.title,
						senderName: fullName(sender),
						body: payload.message,
						clientMessageId: payload.clientMessageId,
					});
				}
			});
		}

		return getConversationWithResponse(existing.id, userId);
	}

	const conversation = await prisma.$transaction(async (tx) => {
		const created = await tx.conversation.create({
			data: {
				propertyId: property.id,
				seekerId: userId,
				ownerId: property.ownerId,
				bookingId: payload.bookingId,
			},
			select: { id: true },
		});

		if (payload.message) {
			await createMessageWithNotification(tx, {
				conversationId: created.id,
				senderId: userId,
				recipientId: property.ownerId,
				propertyId: property.id,
				propertyTitle: property.title,
				senderName: fullName(sender),
				body: payload.message,
				clientMessageId: payload.clientMessageId,
			});
		}

		return created;
	});

	return getConversationWithResponse(conversation.id, userId);
};

/** Sob list er common filter — my/admin dut jagatei use hoy. */
const buildConversationWhere = (
	query: IQuery,
	base: Prisma.ConversationWhereInput,
) => {
	const conditions: Prisma.ConversationWhereInput[] = [base];

	if (query.searchTerm) {
		const term = String(query.searchTerm);
		conditions.push({
			OR: [
				{ property: { title: { contains: term, mode: "insensitive" } } },
				{ property: { city: { contains: term, mode: "insensitive" } } },
				{ seeker: { firstName: { contains: term, mode: "insensitive" } } },
				{ seeker: { lastName: { contains: term, mode: "insensitive" } } },
				{ seeker: { email: { contains: term, mode: "insensitive" } } },
				{ owner: { firstName: { contains: term, mode: "insensitive" } } },
				{ owner: { lastName: { contains: term, mode: "insensitive" } } },
				{ owner: { email: { contains: term, mode: "insensitive" } } },
				{
					messages: { some: { body: { contains: term, mode: "insensitive" } } },
				},
			],
		});
	}

	for (const field of [
		"propertyId",
		"bookingId",
		"seekerId",
		"ownerId",
	] as const) {
		assertUuidFilter(query[field], field);
		if (query[field]) {
			conditions.push({ [field]: String(query[field]) });
		}
	}

	return { AND: conditions } satisfies Prisma.ConversationWhereInput;
};

const listConversations = async (
	query: IQuery,
	base: Prisma.ConversationWhereInput,
	requesterId?: string,
) => {
	const { page, limit, skip, sortBy, sortOrder } = paginateConversations(query);
	const where = buildConversationWhere(query, base);

	const [total, conversations] = await Promise.all([
		prisma.conversation.count({ where }),
		prisma.conversation.findMany({
			where,
			include: getConversationInclude(requesterId),
			skip,
			take: limit,
			orderBy: { [sortBy]: sortOrder },
		}),
	]);

	return {
		data: conversations.map((conversation) =>
			toConversationResponse(conversation),
		),
		meta: buildPaginationMeta(page, limit, total),
	};
};

/** Logged-in user er conversation gulo — seeker hisebe, owner hisebe,
 * ba dutai (?as=SEEKER ba ?as=OWNER, ?unread=true). */
const getMyConversations = async (userId: string, query: IQuery) => {
	assertEnumFilter(query.as, ["SEEKER", "OWNER"], "as");

	const participantWhere: Prisma.ConversationWhereInput =
		query.as === "SEEKER"
			? { seekerId: userId }
			: query.as === "OWNER"
				? { ownerId: userId }
				: { OR: [{ seekerId: userId }, { ownerId: userId }] };

	const conditions: Prisma.ConversationWhereInput[] = [participantWhere];

	if (query.unread !== undefined) {
		if (query.unread === "true") {
			conditions.push({
				messages: { some: { readAt: null, senderId: { not: userId } } },
			});
		} else if (query.unread === "false") {
			conditions.push({
				messages: { none: { readAt: null, senderId: { not: userId } } },
			});
		} else {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"Invalid unread filter. Allowed: true, false",
			);
		}
	}

	return listConversations(
		query,
		{ AND: conditions } satisfies Prisma.ConversationWhereInput,
		userId,
	);
};

/** ADMIN sob conversation dekhbe (?seekerId=...&propertyId=...). */
const getAllConversations = async (query: IQuery) =>
	listConversations(query, {});

/** Inbox badge er jonno total unread message count. */
const getUnreadCount = async (userId: string) => {
	const unreadCount = await prisma.message.count({
		where: {
			readAt: null,
			senderId: { not: userId },
			conversation: {
				OR: [{ seekerId: userId }, { ownerId: userId }],
			},
		},
	});

	return { unreadCount };
};

const getConversationById = async (requester: Requester, id: string) => {
	const conversation = await prisma.conversation.findUnique({
		where: { id },
		include: getConversationInclude(requester.userId),
	});

	if (!conversation) {
		throw new AppError(httpStatus.NOT_FOUND, "Conversation not found");
	}

	assertParticipant(conversation, requester, true);

	return toConversationResponse(conversation);
};

/** Participant message pathabe — onno party MESSAGE notification pabe. */
const sendMessage = async (
	requester: Requester,
	conversationId: string,
	payload: SendMessagePayload,
) => {
	const conversation = await getConversationOrThrow(conversationId);

	assertParticipant(conversation, requester, false);

	const isSeeker = conversation.seekerId === requester.userId;
	const recipientId = isSeeker ? conversation.ownerId : conversation.seekerId;
	const senderName = fullName(
		isSeeker ? conversation.seeker : conversation.owner,
	);

	return prisma.$transaction(async (tx) =>
		createMessageWithNotification(tx, {
			conversationId: conversation.id,
			senderId: requester.userId,
			recipientId,
			propertyId: conversation.propertyId,
			propertyTitle: conversation.property.title,
			senderName,
			body: payload.body,
			clientMessageId: payload.clientMessageId,
		}),
	);
};

/** Ekta conversation er message history (chronological, paginated). */
const getMessages = async (
	requester: Requester,
	conversationId: string,
	query: IQuery,
) => {
	const conversation = await getConversationOrThrow(conversationId);

	assertParticipant(conversation, requester, true);

	const { page, limit, skip, sortBy, sortOrder } = paginateMessages(query);

	const conditions: Prisma.MessageWhereInput[] = [{ conversationId }];

	if (query.searchTerm) {
		conditions.push({
			body: { contains: String(query.searchTerm), mode: "insensitive" },
		});
	}

	assertUuidFilter(query.senderId, "senderId");
	if (query.senderId) {
		conditions.push({ senderId: String(query.senderId) });
	}

	if (query.isRead !== undefined) {
		if (query.isRead === "true") {
			conditions.push({ readAt: { not: null } });
		} else if (query.isRead === "false") {
			conditions.push({ readAt: null });
		} else {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"Invalid isRead filter. Allowed: true, false",
			);
		}
	}

	const where: Prisma.MessageWhereInput = { AND: conditions };

	const [total, messages] = await Promise.all([
		prisma.message.count({ where }),
		prisma.message.findMany({
			where,
			include: messageInclude,
			skip,
			take: limit,
			orderBy: { [sortBy]: sortOrder },
		}),
	]);

	return {
		data: messages,
		meta: buildPaginationMeta(page, limit, total),
	};
};

/** Onno party er sob unread message read mark korbe (idempotent). */
const markAsRead = async (requester: Requester, conversationId: string) => {
	const conversation = await getConversationOrThrow(conversationId);

	assertParticipant(conversation, requester, false);

	const result = await prisma.message.updateMany({
		where: {
			conversationId,
			readAt: null,
			senderId: { not: requester.userId },
		},
		data: { readAt: new Date() },
	});

	return { conversationId, updatedCount: result.count };
};

/** Sender nije message delete korbe (hard delete, cascade hoy na). */
const deleteMessage = async (
	requester: Requester,
	conversationId: string,
	messageId: string,
) => {
	await getConversationOrThrow(conversationId);

	const message = await prisma.message.findUnique({
		where: { id: messageId },
		select: { id: true, conversationId: true, senderId: true },
	});

	if (!message || message.conversationId !== conversationId) {
		throw new AppError(httpStatus.NOT_FOUND, "Message not found");
	}

	if (message.senderId !== requester.userId) {
		throw new AppError(
			httpStatus.FORBIDDEN,
			"You can only delete your own messages",
		);
	}

	await prisma.message.delete({ where: { id: message.id } });
};

export const ConversationService = {
	createConversation,
	getMyConversations,
	getAllConversations,
	getUnreadCount,
	getConversationById,
	sendMessage,
	getMessages,
	markAsRead,
	deleteMessage,
};
