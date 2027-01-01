import { createAdapter } from "@socket.io/redis-adapter";
import type { Server as HttpServer } from "node:http";
import { Server as SocketServer, type Socket } from "socket.io";
import config from "../config";
import {
	authenticateAccessToken,
	type RequestUser,
} from "../middleware/checkAuth";
import { prisma } from "./prisma";
import { redisClient } from "./redis";
import { corsOrigin } from "../utils/origins";

declare module "socket.io" {
	interface SocketData {
		user?: RequestUser;
		// Conversation rooms this socket has joined (participant-checked).
		conversationIds?: Set<string>;
		// Conversations where this socket is currently broadcasting typing.
		typingConversationIds?: Set<string>;
		lastTypingBroadcastAt?: Map<string, number>;
		joinWindowStart?: number;
		joinCount?: number;
	}
}

let io: SocketServer | undefined;
let adapterSubClient: typeof redisClient | undefined;

const isProduction = () => config.node_env === "production";

export const conversationRoom = (conversationId: string) =>
	`conversation:${conversationId}`;

export const userRoom = (userId: string) => `user:${userId}`;

export const getSocketServer = (): SocketServer | undefined => io;

/** Reads the access token from a Cookie header (browser socket clients). */
const tokenFromCookieHeader = (
	cookieHeader: string | undefined,
): string | undefined => {
	if (!cookieHeader) return undefined;
	for (const part of cookieHeader.split(";")) {
		const [name, ...rest] = part.trim().split("=");
		if (name === "accessToken" && rest.length) {
			const value = rest.join("=");
			try {
				return decodeURIComponent(value);
			} catch {
				return value;
			}
		}
	}
	return undefined;
};

/**
 * Socket handshake authentication. Token sources, in order:
 * 1. `io(url, { auth: { token } })` — mobile / non-browser clients
 * 2. `Authorization: Bearer <token>` header
 * 3. `accessToken` cookie — browser clients with credentials
 * Verification reuses authenticateAccessToken, so deleted/blocked accounts
 * and tokens revoked by a password change are rejected exactly like REST.
 * Failures surface as a generic "Unauthorized" so account state is not leaked.
 */
const socketAuthMiddleware = async (
	socket: Socket,
	next: (err?: Error) => void,
) => {
	try {
		const authToken =
			typeof socket.handshake.auth?.token === "string"
				? socket.handshake.auth.token.trim()
				: undefined;
		const bearerToken = socket.handshake.headers.authorization?.startsWith(
			"Bearer ",
		)
			? socket.handshake.headers.authorization.slice(7).trim()
			: undefined;
		const cookieToken = tokenFromCookieHeader(socket.handshake.headers.cookie);

		const token = authToken || bearerToken || cookieToken;
		if (!token) {
			next(new Error("Unauthorized"));
			return;
		}

		socket.data.user = await authenticateAccessToken(token);
		socket.data.conversationIds = new Set();
		socket.data.typingConversationIds = new Set();
		socket.data.lastTypingBroadcastAt = new Map();
		next();
	} catch {
		next(new Error("Unauthorized"));
	}
};

/**
 * Creates the Socket.IO server on the shared HTTP server (same port as REST).
 * Returns null when Socket.IO is disabled via config (kill-switch).
 *
 * When Redis is connected, the Redis adapter is attached so events broadcast
 * across multiple server instances. Without it the server runs in
 * single-instance mode: fine for one replica, but clients connected to
 * different replicas would not see each other's events — production with
 * more than one replica must have Redis available (it is required in
 * production by the bootstrap already).
 */
export const initSocketServer = async (
	httpServer: HttpServer,
): Promise<SocketServer | null> => {
	if (io) return io;

	if (!config.socket_enabled) {
		console.warn("Socket.IO disabled via SOCKET_IO_ENABLED=false");
		return null;
	}

	io = new SocketServer(httpServer, {
		cors: { origin: corsOrigin, credentials: true },
		transports: ["websocket", "polling"],
		allowUpgrades: true,
		pingInterval: 25_000,
		pingTimeout: 20_000,
		// Longest legitimate payload is a 5000-char message; 64 KiB leaves
		// generous headroom while rejecting oversized frames early.
		maxHttpBufferSize: 64 * 1024,
	});

	io.use(socketAuthMiddleware);

	if (redisClient.isOpen) {
		try {
			const subClient = redisClient.duplicate();
			subClient.on("error", (error) => {
				console.error("Socket.IO Redis subscriber error:", error);
			});
			await subClient.connect();
			// The adapter's types target the node-redis v4 client; the v6
			// client used here is API-compatible at runtime.
			io.adapter(
				createAdapter(
					redisClient as unknown as Parameters<typeof createAdapter>[0],
					subClient as unknown as Parameters<typeof createAdapter>[1],
				),
			);
			adapterSubClient = subClient;
		} catch (error) {
			console.error(
				"Socket.IO Redis adapter failed, falling back to single-instance mode:",
				error,
			);
			if (isProduction()) {
				console.error(
					"WARNING: multiple server replicas without the Redis adapter will not share realtime events.",
				);
			}
		}
	} else {
		console.warn(
			"Redis is not connected; Socket.IO running in single-instance mode. " +
				"Scale-out beyond one replica requires the Redis adapter.",
		);
	}

	return io;
};

/** Gracefully disconnects all sockets and closes the Socket.IO server. */
export const closeSocketServer = async (): Promise<void> => {
	if (!io) return;
	const server = io;
	io = undefined;

	try {
		server.disconnectSockets(true);
	} catch {
		// Already closed — nothing to clean up.
	}

	// server.close() also closes the underlying HTTP server.
	await new Promise<void>((resolve) => {
		server.close(() => resolve());
	});

	if (adapterSubClient) {
		await adapterSubClient.quit().catch(() => undefined);
		adapterSubClient = undefined;
	}
};

type ParticipantIds = { seekerId?: string; ownerId?: string };

/** Resolves conversation participants (explicit ids win, else one PK lookup). */
const resolveParticipants = async (
	conversationId: string,
	participantIds?: ParticipantIds,
): Promise<ParticipantIds> => {
	if (participantIds?.seekerId && participantIds?.ownerId) {
		return participantIds;
	}
	const conversation = await prisma.conversation.findUnique({
		where: { id: conversationId },
		select: { seekerId: true, ownerId: true },
	});
	return conversation ?? {};
};

/**
 * Broadcasts a conversation event to everyone who should see it:
 * - sockets currently viewing the conversation (conversation room), and
 * - both participants' other devices/sessions (user rooms, excluding the
 *   conversation room so nobody receives the same event twice).
 * Realtime delivery is best-effort: persistence already happened in the
 * service layer, and a missed emit is healed by the client's next REST fetch.
 */
const broadcastToConversation = async (
	conversationId: string,
	event: string,
	payload: Record<string, unknown>,
	participantIds?: ParticipantIds,
): Promise<void> => {
	if (!io) return;
	const room = conversationRoom(conversationId);
	io.to(room).emit(event, payload);

	const participants = await resolveParticipants(
		conversationId,
		participantIds,
	);
	for (const userId of [participants.seekerId, participants.ownerId]) {
		if (userId) {
			io.to(userRoom(userId)).except(room).emit(event, payload);
		}
	}
};

export const emitNewMessage = async (
	conversationId: string,
	message: unknown,
	participantIds?: ParticipantIds,
): Promise<void> => {
	try {
		await broadcastToConversation(
			conversationId,
			"message:new",
			{ conversationId, message },
			participantIds,
		);
	} catch (error) {
		console.error("Failed to emit message:new:", error);
	}
};

export const emitMessagesRead = async (
	conversationId: string,
	readerId: string,
	readAt: string,
	updatedCount: number,
): Promise<void> => {
	try {
		await broadcastToConversation(conversationId, "message:read", {
			conversationId,
			readerId,
			readAt,
			updatedCount,
		});
	} catch (error) {
		console.error("Failed to emit message:read:", error);
	}
};

export const emitMessageDeleted = async (
	conversationId: string,
	messageId: string,
	senderId: string,
): Promise<void> => {
	try {
		await broadcastToConversation(conversationId, "message:deleted", {
			conversationId,
			messageId,
			senderId,
		});
	} catch (error) {
		console.error("Failed to emit message:deleted:", error);
	}
};
