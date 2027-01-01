import type { Request, Response } from "express";
import httpStatus from "http-status";
import {
	emitMessageDeleted,
	emitMessagesRead,
	emitNewMessage,
} from "../../lib/socket";
import { catchAsync } from "../../utils/catchAsync";
import { getUserOrThrow } from "../../utils/getUserOrThrow";
import { sendResponse } from "../../utils/sendResponse";
import { ConversationService } from "./conversation.service";

const createConversation = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const conversation = await ConversationService.createConversation(
		user.userId,
		req.body,
	);

	// If this call sent the optional first message, push it to the owner's
	// realtime sessions (no-op when Socket.IO is disabled). Fire-and-forget:
	// persistence already succeeded, delivery failure must not fail the REST
	// response. emitNewMessage never throws.
	const conv = conversation as unknown as {
		id: string;
		seekerId?: string;
		ownerId?: string;
		lastMessage?: { senderId: string } | null;
	};
	if (conv.lastMessage && conv.lastMessage.senderId === user.userId) {
		void emitNewMessage(conv.id, conv.lastMessage, {
			seekerId: conv.seekerId,
			ownerId: conv.ownerId,
		});
	}

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.CREATED,
		message: "Conversation retrieved successfully",
		data: conversation,
	});
});

const getMyConversations = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const { data, meta } = await ConversationService.getMyConversations(
		user.userId,
		req.query,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "My conversations retrieved successfully",
		data,
		meta,
	});
});

const getAllConversations = catchAsync(async (req: Request, res: Response) => {
	const { data, meta } = await ConversationService.getAllConversations(
		req.query,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Conversations retrieved successfully",
		data,
		meta,
	});
});

const getUnreadCount = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const data = await ConversationService.getUnreadCount(user.userId);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Unread message count retrieved successfully",
		data,
	});
});

const getConversationById = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const conversation = await ConversationService.getConversationById(
		{ userId: user.userId, role: user.role },
		req.params.id as string,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Conversation retrieved successfully",
		data: conversation,
	});
});

const sendMessage = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const message = await ConversationService.sendMessage(
		{ userId: user.userId, role: user.role },
		req.params.id as string,
		req.body,
	);

	// Realtime delivery to the other participant (and sender's other
	// devices). Best-effort — the message is already persisted.
	void emitNewMessage(message.conversationId, message);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.CREATED,
		message: "Message sent successfully",
		data: message,
	});
});

const getMessages = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const { data, meta } = await ConversationService.getMessages(
		{ userId: user.userId, role: user.role },
		req.params.id as string,
		req.query,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Messages retrieved successfully",
		data,
		meta,
	});
});

const markAsRead = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const data = await ConversationService.markAsRead(
		{ userId: user.userId, role: user.role },
		req.params.id as string,
	);

	if (data.updatedCount > 0) {
		void emitMessagesRead(
			data.conversationId,
			user.userId,
			new Date().toISOString(),
			data.updatedCount,
		);
	}

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Messages marked as read successfully",
		data,
	});
});

const deleteMessage = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	await ConversationService.deleteMessage(
		{ userId: user.userId, role: user.role },
		req.params.id as string,
		req.params.messageId as string,
	);

	void emitMessageDeleted(
		req.params.id as string,
		req.params.messageId as string,
		user.userId,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Message deleted successfully",
		data: null,
	});
});

export const ConversationController = {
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
