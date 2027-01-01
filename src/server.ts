import { createServer, type Server } from "http";
import app from "./app";
import config from "./app/config";
import { closeSocketServer, initSocketServer } from "./app/lib/socket";
import { registerConversationSocket } from "./app/module/conversation/conversation.socket";
import {
  deleteUnverifiedOwnerApplications,
  expirePendingBookings,
} from "./app/lib/cron";
import { prisma } from "./app/lib/prisma";
import { redisClient } from "./app/lib/redis";

let server: Server | undefined;

const connectDB = async (): Promise<void> => {
  try {
    await prisma.$connect();
    console.log("Database connected successfully");
  } catch (error) {
    console.error("Failed to connect to the database:", error);
    throw error;
  }
};

const connectRedis = async (): Promise<void> => {
  // OTP verify/forgot flows require Redis, so in production a missing or
  // unreachable Redis is fatal instead of silently breaking those routes.
  // In development we only warn so local work can continue without it.
  const isProduction = config.node_env === "production";

  if (!config.redis_host) {
    const message =
      "REDIS_HOST is not set in .env (see .env.example); OTP flows will fail";
    if (isProduction) throw new Error(message);
    console.warn(`Redis skipped: ${message}`);
    return;
  }

  try {
    if (!redisClient.isOpen) {
      await redisClient.connect();
    }
    console.log("Redis connected successfully");
  } catch (error) {
    if (isProduction) {
      throw new Error(
        `Redis connection failed in production: ${(error as Error).message}`,
      );
    }
    console.warn("Redis connection failed, continuing without Redis:", error);
  }
};

const gracefulShutdown = async (signal: string): Promise<void> => {
  console.log(`${signal} received. Shutting down gracefully...`);

  if (!server) {
    process.exit(0);
  }

  // Disconnect realtime clients first so they reconnect cleanly to another
  // replica instead of hanging on a half-closed HTTP server. Closing the
  // Socket.IO server also closes the underlying HTTP server, so the
  // server.close callback below may report ERR_SERVER_NOT_RUNNING — its
  // cleanup body still runs.
  await closeSocketServer().catch(() => undefined);

  server.close(async () => {
    try {
      await prisma.$disconnect();
    } catch {
      // Ignore disconnect errors during shutdown.
    }

    if (redisClient.isOpen) {
      await redisClient.quit().catch(() => undefined);
    }

    console.log("Server closed. Goodbye!");
    process.exit(0);
  });

  // Force exit if connections hang during shutdown.
  setTimeout(() => process.exit(1), 10_000).unref();
};

const bootstrap = async (): Promise<void> => {
  await connectDB();
  await connectRedis();

  await deleteUnverifiedOwnerApplications();
  await expirePendingBookings();

  const port = Number(config.port) || 5000;

  // REST and Socket.IO share one HTTP server (same port, /socket.io path).
  const httpServer = createServer(app);
  const io = await initSocketServer(httpServer);
  if (io) {
    registerConversationSocket(io);
  }

  server = httpServer.listen(port, () => {
    console.log(`Server is running on port ${port}`);
  });
};

bootstrap().catch((error) => {
  console.error("Failed to start the server:", error);
  process.exit(1);
});

process.on("SIGTERM", () => void gracefulShutdown("SIGTERM"));
process.on("SIGINT", () => void gracefulShutdown("SIGINT"));

process.on("unhandledRejection", (error) => {
  console.error("Unhandled Rejection:", error);
  void gracefulShutdown("UNHANDLED_REJECTION");
});

process.on("uncaughtException", (error) => {
  console.error("Uncaught Exception:", error);
  void gracefulShutdown("UNCAUGHT_EXCEPTION");
});
