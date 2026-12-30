import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/checkAuth";
import { AdminController } from "./admin.controller";

const router = Router();

// NOTE: audit logs er kono POST/create endpoint nai on purpose — egulo
// system/internal vabe onno module gulo likhe (user/property/booking/
// payment/review/report/owner-application er admin action gulote).

// Dashboard overview — aggregate counts, revenue, trends (?days=30)
router.get(
	"/dashboard/overview",
	auth(Role.ADMIN),
	AdminController.getDashboardOverview,
);

// Audit log list (?targetType=Property&actorId=...&createdFrom=...)
router.get("/audit-logs", auth(Role.ADMIN), AdminController.getAuditLogs);

// Audit log details
router.get(
	"/audit-logs/:id",
	auth(Role.ADMIN),
	AdminController.getAuditLogById,
);

export const AdminRoutes = router;
