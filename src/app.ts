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

import { sendResponse } from "./app/utils/sendResponse";
import { AuthRoutes } from "./app/module/auth/auth.route";
import { BookingRoutes } from "./app/module/booking/booking.route";
import { OwnerApplicationRoutes } from "./app/module/ownerApplication/ownerApplication.route";
import { PropertyRoutes } from "./app/module/property/property.route";
import { ReviewRoutes } from "./app/module/review/review.route";

const app: Application = express();

app.use(
  cors({
    origin: config.frontend_url,
    credentials: true,
  }),
);
app.use(cookieParser());
app.use(apiRateLimiter);
app.use(csrfProtection);

// NOTE (payments): register the Stripe webhook route with
// express.raw({ type: "application/json" }) BEFORE express.json() below,
// e.g. app.post("/api/v1/payments/webhook", express.raw(...), handler).
// Stripe signature verification needs the raw body bytes.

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

app.use(notFound);
app.use(globalErrorHandler);

export default app;
