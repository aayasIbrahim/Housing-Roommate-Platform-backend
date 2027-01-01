import httpStatus from "http-status";
import type { Server, Socket } from "socket.io";
import {
	conversationRoom,
	emitMessagesRead,
	emitNewMessage,
	userRoom,
} from "../../lib/socket";
import config from "../../config";
import type { RequestUser } from "../../middleware/checkAuth";
import { AppError } from "../../utils/AppError";
import { ConversationService } from "./conversation.service";
import {
	joinConversationSocketSchema,
	sendMessageSocketSchema,
} from "./conversation.validation";

/**
 * Socket.IO realtime protocol for conversations. Full client contract is
 * documented in project.md. Summary:
 *
 * Client -> server (all with optional ack callback):
 *   conversation:join  { conversationId }
 *   conversation:leave { conversationId }
 *   message:send       { conversationId, body, clientMessageId? }
 *   message:read       { conversationId }
 *   typing:start       { conversationId }   (fire-and-forget)
 *   typing:stop        { conversationId }   (fire-and-forget)
 *
 * Server -> client:
 *   message:new      { conversationId, message }
 *   message:read     { conversationId, readerId, readAt, updatedCount }
 *   message:deleted  { conversationId, messageId, senderId }
 *   typing:start     { conversationId, userId }
 *   typing:stop      { conversationId, userId }
 *   presence:sync    { conversationId, onlineUserIds }  (to joiner only)
 *   presence:update  { conversationId, userId, online }
 *
 * Persistence and authorization always go through ConversationService —
 * the socket layer is only a transport, never a second business-logic path.
 */

type SocketAckPayload =
	{ ok: true; data?: unknown } | { ok: false; error: string };
type SocketAck = (payload: SocketAckPayload) => void;

const ackOk = (ack: SocketAck | undefined, data?: unknown) =>
	ack?.({ ok: true, data });

const ackFail = (ack: SocketAck | undefined, error: unknown) => {
	// AppError messages are already client-safe (same ones REST returns).
	// Zod errors expose field messages only, never internal details.
	if (error instanceof AppError) {
		ack?.({ ok: false, error: error.message });
		return;
	}
	if (error instanceof Error && error.name === "ZodError") {
		const issues = (error as { issues?: { message: string }[] }).issues;
		ack?.({
			ok: false,
			error: issues?.[0]?.message ?? "Invalid payload",
		});
		return;
	}
	console.error("Socket handler error:", error);
	ack?.({ ok: false, error: "Something went wrong. Please try again." });
};

const JOIN_RATE_LIMIT_MAX = 30;
const JOIN_RATE_WINDOW_MS = 60_000;
const TYPING_BROADCAST_INTERVAL_MS = 2_000;

const isJoinRateLimited = (socket: Socket): boolean => {
	const now = Date.now();
	if (
		socket.data.joinWindowStart === undefined ||
		now - socket.data.joinWindowStart > JOIN_RATE_WINDOW_MS
	) {
		socket.data.joinWindowStart = now;
		socket.data.joinCount = 0;
	}
	socket.data.joinCount = (socket.data.joinCount ?? 0) + 1;
	return socket.data.joinCount > JOIN_RATE_LIMIT_MAX;
};

export const registerConversationSocket = (io: Server) => {
	// Per-user message-send timestamps for rate limiting. In-memory per
	// instance (same trade-off as the Express rate limiter): with the Redis
	// adapter, events still broadcast across replicas, but the effective
	// limit is per-replica. Each entry is pruned on the next send attempt.
	const messageSendTimestamps = new Map<string, number[]>();
	const MESSAGE_RATE_WINDOW_MS = 60_000;

	const isMessageRateLimited = (userId: string): boolean => {
		const now = Date.now();
		const recent = (messageSendTimestamps.get(userId) ?? []).filter(
			(ts) => now - ts < MESSAGE_RATE_WINDOW_MS,
		);
		recent.push(now);
		messageSendTimestamps.set(userId, recent);
		return recent.length > config.socket_message_rate_limit_max;
	};

	/** Broadcasts typing:stop if this socket was marked as typing. */
	const stopTyping = (socket: Socket, conversationId: string) => {
		if (socket.data.typingConversationIds?.delete(conversationId)) {
			socket.to(conversationRoom(conversationId)).emit("typing:stop", {
				conversationId,
				userId: socket.data.user?.userId,
			});
		}
	};

	io.on("connection", (socket) => {
		const user = socket.data.user as RequestUser | undefined;
		if (!user) {
			// Auth middleware normally guarantees this; defensive disconnect
			// covers recovered sessions without a user payload.
			socket.disconnect(true);
			return;
		}

		socket.data.conversationIds ??= new Set();
		socket.data.typingConversationIds ??= new Set();
		socket.data.lastTypingBroadcastAt ??= new Map();
		const joinedRooms = socket.data.conversationIds;

		// Every connected device also joins the user's own room so
		// conversation events reach devices that are not viewing the chat.
		void socket.join(userRoom(user.userId));

		socket.on(
			"conversation:join",
			async (payload: unknown, ack?: SocketAck) => {
				try {
					const { conversationId } =
						joinConversationSocketSchema.parse(payload);

					if (isJoinRateLimited(socket)) {
						throw new AppError(
							httpStatus.TOO_MANY_REQUESTS,
							"Too many join attempts. Please try again later.",
						);
					}

					// Reuses the REST read path: 404 if missing, 403 if the
					// user is neither seeker nor owner (admins keep REST-only
					// oversight and cannot join chat rooms).
					const conversation = (await ConversationService.getConversationById(
						{ userId: user.userId, role: user.role },
						conversationId,
					)) as unknown as {
						seeker: { id: string };
						owner: { id: string };
					};
					const participantIds = [
						conversation.seeker.id,
						conversation.owner.id,
					];
					if (!participantIds.includes(user.userId)) {
						throw new AppError(
							httpStatus.FORBIDDEN,
							"You don't have permission to access this conversation",
						);
					}

					const room = conversationRoom(conversationId);
					await socket.join(room);
					joinedRooms.add(conversationId);

					const peers = await io.in(room).fetchSockets();
					const onlineUserIds = [
						...new Set(
							peers
								.map((peer) => peer.data.user?.userId)
								.filter((id): id is string => Boolean(id)),
						),
					];
					socket.emit("presence:sync", { conversationId, onlineUserIds });
					socket.to(room).emit("presence:update", {
						conversationId,
						userId: user.userId,
						online: true,
					});

					ackOk(ack, { conversationId });
				} catch (error) {
					ackFail(ack, error);
				}
			},
		);

		socket.on(
			"conversation:leave",
			async (payload: unknown, ack?: SocketAck) => {
				try {
					const { conversationId } =
						joinConversationSocketSchema.parse(payload);
					const room = conversationRoom(conversationId);

					stopTyping(socket, conversationId);
					await socket.leave(room);
					joinedRooms.delete(conversationId);

					const peers = await io.in(room).fetchSockets();
					const stillOnline = peers.some(
						(peer) => peer.data.user?.userId === user.userId,
					);
					if (!stillOnline) {
						socket.to(room).emit("presence:update", {
							conversationId,
							userId: user.userId,
							online: false,
						});
					}

					ackOk(ack, { conversationId });
				} catch (error) {
					ackFail(ack, error);
				}
			},
		);

		socket.on("message:send", async (payload: unknown, ack?: SocketAck) => {
			try {
				const parsed = sendMessageSocketSchema.parse(payload);

				if (isMessageRateLimited(user.userId)) {
					throw new AppError(
						httpStatus.TOO_MANY_REQUESTS,
						"Too many messages. Please slow down and try again shortly.",
					);
				}

				// Same service path as REST: participant check, transaction,
				// notification creation and clientMessageId dedupe included.
				const message = await ConversationService.sendMessage(
					{ userId: user.userId, role: user.role },
					parsed.conversationId,
					{
						body: parsed.body,
						clientMessageId: parsed.clientMessageId,
					},
				);

				await emitNewMessage(parsed.conversationId, message);
				stopTyping(socket, parsed.conversationId);
				ackOk(ack, message);
			} catch (error) {
				ackFail(ack, error);
			}
		});

		socket.on("message:read", async (payload: unknown, ack?: SocketAck) => {
			try {
				const { conversationId } = joinConversationSocketSchema.parse(payload);
				const result = await ConversationService.markAsRead(
					{ userId: user.userId, role: user.role },
					conversationId,
				);

				if (result.updatedCount > 0) {
					await emitMessagesRead(
						conversationId,
						user.userId,
						new Date().toISOString(),
						result.updatedCount,
					);
				}

				ackOk(ack, result);
			} catch (error) {
				ackFail(ack, error);
			}
		});

		// Fire-and-forget typing signals: only forwarded for rooms this
		// socket actually joined (participant-checked) and throttled so a
		// client cannot flood the room with typing events.
		const handleTyping = (starting: boolean) => (payload: unknown) => {
			try {
				const { conversationId } = joinConversationSocketSchema.parse(payload);
				if (!joinedRooms.has(conversationId)) return;

				if (!starting) {
					stopTyping(socket, conversationId);
					return;
				}

				const now = Date.now();
				const last =
					socket.data.lastTypingBroadcastAt?.get(conversationId) ?? 0;
				if (now - last < TYPING_BROADCAST_INTERVAL_MS) return;
				socket.data.lastTypingBroadcastAt?.set(conversationId, now);
				socket.data.typingConversationIds?.add(conversationId);
				socket.to(conversationRoom(conversationId)).emit("typing:start", {
					conversationId,
					userId: user.userId,
				});
			} catch {
				// Malformed typing payloads are simply ignored.
			}
		};

		socket.on("typing:start", handleTyping(true));
		socket.on("typing:stop", handleTyping(false));

		socket.on("disconnect", () => {
			for (const conversationId of joinedRooms) {
				stopTyping(socket, conversationId);
				const room = conversationRoom(conversationId);
				void io
					.in(room)
					.fetchSockets()
					.then((peers) => {
						const stillOnline = peers.some(
							(peer) => peer.data.user?.userId === user.userId,
						);
						if (!stillOnline) {
							socket.to(room).emit("presence:update", {
								conversationId,
								userId: user.userId,
								online: false,
							});
						}
					})
					.catch(() => undefined);
			}
		});
	});
};
