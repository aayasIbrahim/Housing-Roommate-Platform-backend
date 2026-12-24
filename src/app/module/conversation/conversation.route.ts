import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/checkAuth";
import { validateRequest } from "../../middleware/validateReques";
import { ConversationController } from "./conversation.controller";
import {
	createConversationSchema,
	sendMessageSchema,
} from "./conversation.validation";

const router = Router();

// Seeker property owner er sathe conversation khulbe (existing thakle setai
// return hobe) — optional first message + booking link shoho
router.post(
	"/",
	auth(Role.SEEKER, Role.OWNER),
	validateRequest(createConversationSchema),
	ConversationController.createConversation,
);

// Unread badge count — /:id er age dite hobe
router.get("/my/unread-count", auth(), ConversationController.getUnreadCount);

// Nijer inbox (?as=SEEKER|OWNER&unread=true&page=1)
router.get("/my", auth(), ConversationController.getMyConversations);

// ADMIN sob conversation dekhbe (?seekerId=...&propertyId=...)
router.get(
	"/admin/all",
	auth(Role.ADMIN),
	ConversationController.getAllConversations,
);

// Conversation details — participant ba ADMIN
router.get("/:id", auth(), ConversationController.getConversationById);

// Message pathano — sudhu conversation er participant (seeker/owner)
router.post(
	"/:id/messages",
	auth(Role.SEEKER, Role.OWNER),
	validateRequest(sendMessageSchema),
	ConversationController.sendMessage,
);

// Message history (chronological, paginated)
router.get("/:id/messages", auth(), ConversationController.getMessages);

// Onno party er sob unread message read mark (idempotent)
router.patch("/:id/read", auth(), ConversationController.markAsRead);

// Sender nije message delete korbe
router.delete(
	"/:id/messages/:messageId",
	auth(Role.SEEKER, Role.OWNER),
	ConversationController.deleteMessage,
);

export const ConversationRoutes = router;
