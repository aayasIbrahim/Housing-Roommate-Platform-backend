import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type Application } from "express";
import httpStatus from "http-status";
import config from "./app/config";
import { prisma } from "./app/lib/prisma";
import { csrfProtection } from "./app/middleware/csrfProtection";
import { globalErrorHandler } from "./app/middleware/globalErrorHandler";
import { notFound } from "./app/middleware/notFound";
import { apiRateLimiter } from "./app/middleware/rateLimiter";

import { getAllowedOrigins } from "./app/utils/origins";
import { sendResponse } from "./app/utils/sendResponse";
import { AdminRoutes } from "./app/module/admin/admin.route";
import { AuthRoutes } from "./app/module/auth/auth.route";
import { BookingRoutes } from "./app/module/booking/booking.route";
import { ConversationRoutes } from "./app/module/conversation/conversation.route";
import { FavoriteRoutes } from "./app/module/favorite/favorite.route";
import { NotificationRoutes } from "./app/module/notification/notification.route";
import { OwnerApplicationRoutes } from "./app/module/ownerApplication/ownerApplication.route";
import { PaymentController } from "./app/module/payment/payment.controller";
import { PaymentRoutes } from "./app/module/payment/payment.route";
import { PropertyRoutes } from "./app/module/property/property.route";
import { ReportRoutes } from "./app/module/report/report.route";
import { ReviewRoutes } from "./app/module/review/review.route";
import { UserProfileRoutes } from "./app/module/userProfile/userProfile.route";
import { UserRoutes } from "./app/module/user/user.route";

const app: Application = express();

// Behind a reverse proxy (Nginx/Render/Railway), trust the forwarded headers
// so req.ip and req.protocol reflect the real client.
app.set("trust proxy", config.trust_proxy ?? false);

const allowedOrigins = getAllowedOrigins();
app.use(
  cors({
    origin: (origin, callback) => {
      // Allow non-browser clients (no Origin header) and listed origins.
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error("Not allowed by CORS"));
    },
    credentials: true,
  }),
);
app.use(cookieParser());
app.use(apiRateLimiter);
app.use(csrfProtection);

// Stripe webhook: signature verification needs the raw body bytes, so
// this route is registered with express.raw() BEFORE express.json().
app.post(
  "/api/v1/payments/webhook",
  express.raw({ type: "application/json", limit: "1mb" }),
  PaymentController.handleStripeWebhook,
);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.get("/", (_req, res) => {
  sendResponse(res, {
    success: true,
    statusCode: httpStatus.OK,
    message: "Housing & Roommate Platform API is running",
    data: null,
  });
});

app.get("/health", async (_req, res) => {
  let database: "connected" | "disconnected" = "disconnected";

  try {
    await prisma.$queryRaw`SELECT 1`;
    database = "connected";
  } catch {
    // DB down — health endpoint still responds so monitors can see it.
  }

  sendResponse(res, {
    success: true,
    statusCode: httpStatus.OK,
    message: "Server is healthy",
    data: {
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
      environment: config.node_env,
      database,
    },
  });
});

app.use("/api/v1/auth", AuthRoutes);
app.use("/api/v1/owner-applications", OwnerApplicationRoutes);
app.use("/api/v1/properties", PropertyRoutes);
app.use("/api/v1/bookings", BookingRoutes);
app.use("/api/v1/reviews", ReviewRoutes);
app.use("/api/v1/payments", PaymentRoutes);
app.use("/api/v1/notifications", NotificationRoutes);
app.use("/api/v1/profiles", UserProfileRoutes);
app.use("/api/v1/users", UserRoutes);
app.use("/api/v1/reports", ReportRoutes);
app.use("/api/v1/favorites", FavoriteRoutes);
app.use("/api/v1/conversations", ConversationRoutes);
app.use("/api/v1/admin", AdminRoutes);

app.use(notFound);
app.use(globalErrorHandler);

export default app;
