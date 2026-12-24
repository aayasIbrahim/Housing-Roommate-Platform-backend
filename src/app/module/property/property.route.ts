import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { imageUpload } from "../../lib/multer";
import { auth, optionalAuth } from "../../middleware/checkAuth";
import { validateRequest } from "../../middleware/validateReques";
import { PropertyController } from "./property.controller";
import {
	addPropertyImagesSchema,
	reviewPropertySchema,
	updatePropertyImageSchema,
	updatePropertySchema,
} from "./property.validation";

const router = Router();

// OWNER's own listings — this must be defined before /:id routes
router.get("/my", auth(Role.OWNER), PropertyController.getMyProperties);

// ADMIN can view all listings (?status=PENDING_REVIEW&searchTerm=...&page=1)
router.get("/admin/all", auth(Role.ADMIN), PropertyController.getAllProperties);

// Public listings — only PUBLISHED properties (?city=Dhaka&minRent=100&maxRent=500&propertyType=APARTMENT)
router.get("/", optionalAuth, PropertyController.getPublicProperties);

// OWNER creates a new listing — multipart 'data' JSON string plus 'images' files, or plain JSON
router.post(
	"/", 
	auth(Role.OWNER),
	imageUpload.array("images", 10),
	PropertyController.createProperty,
);

// Details are public for PUBLISHED listings and restricted to the owner/admin otherwise
router.get("/:id", optionalAuth, PropertyController.getPropertyById);

// The owner can edit only DRAFT, REJECTED, or PAUSED listings
router.patch(
	"/:id",
	auth(Role.OWNER),
	validateRequest(updatePropertySchema),
	PropertyController.updateProperty,
);

// Only DRAFT listings are deleted; all others are archived
router.delete("/:id", auth(Role.OWNER), PropertyController.deleteProperty);

// Submit DRAFT/REJECTED listings to the review queue (at least one image is required)
router.post(
	"/:id/submit-for-review",
	auth(Role.OWNER),
	PropertyController.submitForReview,
);

// Temporarily hide a PUBLISHED listing or make it live again
router.post("/:id/pause", auth(Role.OWNER), PropertyController.pauseProperty);

router.post("/:id/resume", auth(Role.OWNER), PropertyController.resumeProperty);

// Permanently archive the listing (except for RENTED listings)
router.post(
	"/:id/archive",
	auth(Role.OWNER),
	PropertyController.archiveProperty,
);

// ADMIN approves or rejects — approved listings become PUBLISHED
router.patch(
	"/:id/review",
	auth(Role.ADMIN),
	validateRequest(reviewPropertySchema),
	PropertyController.reviewProperty,
);

// Upload, update, or delete images — multipart form fields: images, altText (optional)
router.post(
	"/:id/images",
	auth(Role.OWNER),
	imageUpload.array("images", 10),
	validateRequest(addPropertyImagesSchema),
	PropertyController.addPropertyImages,
);

router.patch(
	"/:id/images/:imageId",
	auth(Role.OWNER),
	validateRequest(updatePropertyImageSchema),
	PropertyController.updatePropertyImage,
);

router.delete(
	"/:id/images/:imageId",
	auth(Role.OWNER),
	PropertyController.removePropertyImage,
);

export const PropertyRoutes = router;
