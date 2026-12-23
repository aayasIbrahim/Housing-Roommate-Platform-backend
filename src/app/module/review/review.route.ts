import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth, optionalAuth } from "../../middleware/checkAuth";
import { validateRequest } from "../../middleware/validateReques";
import { ReviewController } from "./review.controller";
import {
	createReviewSchema,
	moderateReviewSchema,
	respondReviewSchema,
	updateReviewSchema,
} from "./review.validation";

const router = Router();

// Author er nijer review — /:id er age dite hobe
router.get("/my", auth(Role.SEEKER, Role.OWNER), ReviewController.getMyReviews);

// ADMIN sob review dekhbe (?status=PENDING&searchTerm=...&page=1)
router.get("/admin/all", auth(Role.ADMIN), ReviewController.getAllReviews);

// Property er rating summary — age dite hobe jate :propertyId er sathe match na hoy
router.get(
	"/property/:propertyId/summary",
	optionalAuth,
	ReviewController.getPropertyRatingSummary,
);

// Ekta property er published review gulo
router.get(
	"/property/:propertyId",
	optionalAuth,
	ReviewController.getPropertyReviews,
);

// Public feed — sudhu PUBLISHED (?propertyId=...&ratingMin=4)
router.get("/", optionalAuth, ReviewController.getPublicReviews);

// Seeker COMPLETED booking er jonno review dibe
router.post(
	"/",
	auth(Role.SEEKER, Role.OWNER),
	validateRequest(createReviewSchema),
	ReviewController.createReview,
);

// Detail — PUBLISHED hole sobar, unpublished hole author/owner/admin er
router.get("/:id", optionalAuth, ReviewController.getReviewById);

// Author nije edit/delete korbe (sudhu PENDING)
router.patch(
	"/:id",
	auth(Role.SEEKER, Role.OWNER),
	validateRequest(updateReviewSchema),
	ReviewController.updateReview,
);

router.delete(
	"/:id",
	auth(Role.SEEKER, Role.OWNER),
	ReviewController.deleteReview,
);

// Property owner published review te response dibe
router.patch(
	"/:id/respond",
	auth(Role.OWNER),
	validateRequest(respondReviewSchema),
	ReviewController.respondToReview,
);

// ADMIN moderation — PENDING theke PUBLISHED/HIDDEN
router.patch(
	"/:id/moderate",
	auth(Role.ADMIN),
	validateRequest(moderateReviewSchema),
	ReviewController.moderateReview,
);

export const ReviewRoutes = router;
