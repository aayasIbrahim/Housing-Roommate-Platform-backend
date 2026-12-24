import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/checkAuth";
import { validateRequest } from "../../middleware/validateReques";
import { ReportController } from "./report.controller";
import {
	assignReportSchema,
	createReportSchema,
	updateReportStatusSchema,
} from "./report.validation";

const router = Router();

// Any logged-in user files a report against a user, a property, and/or a
// booking (at least one target). Admins are notified.
router.post(
	"/",
	auth(),
	validateRequest(createReportSchema),
	ReportController.createReport,
);

// Reports filed by the logged-in user — defined before /:id
router.get("/my", auth(), ReportController.getMyReports);

// ADMIN moderation queue (?status=OPEN&assigneeId=...&page=1)
router.get("/admin/all", auth(Role.ADMIN), ReportController.getAllReports);

// Detail for the reporter, the reported user, the assignee, or ADMIN
router.get("/:id", auth(), ReportController.getReportById);

// ADMIN assigns the report to an admin assignee (OPEN → UNDER_REVIEW)
router.patch(
	"/:id/assign",
	auth(Role.ADMIN),
	validateRequest(assignReportSchema),
	ReportController.assignReport,
);

// ADMIN moves UNDER_REVIEW / RESOLVED / DISMISSED (resolution required to resolve)
router.patch(
	"/:id/status",
	auth(Role.ADMIN),
	validateRequest(updateReportStatusSchema),
	ReportController.updateReportStatus,
);

// Reporter withdraws a still-open report; ADMIN can delete any report
router.delete("/:id", auth(), ReportController.deleteReport);

export const ReportRoutes = router;
