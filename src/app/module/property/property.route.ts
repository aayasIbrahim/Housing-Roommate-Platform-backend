import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { upload } from "../../lib/multer";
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

// OWNER er nijer listing — /:id er age dite hobe
router.get("/my", auth(Role.OWNER), PropertyController.getMyProperties);

// ADMIN sob listing dekhbe (?status=PENDING_REVIEW&searchTerm=...&page=1)
router.get("/admin/all", auth(Role.ADMIN), PropertyController.getAllProperties);

// Public listing — sudhu PUBLISHED (?city=Dhaka&minRent=100&maxRent=500&propertyType=APARTMENT)
router.get("/", optionalAuth, PropertyController.getPublicProperties);

// OWNER notun listing banabe — multipart e 'data' JSON string + 'images' files, ba plain JSON
router.post(
	"/", 
	auth(Role.OWNER),
	upload.array("images", 10),
	PropertyController.createProperty,
);

// Detail — PUBLISHED hole sobar, unpublished hole owner/admin er
router.get("/:id", optionalAuth, PropertyController.getPropertyById);

// Owner nije edit korbe (sudhu DRAFT/REJECTED/PAUSED)
router.patch(
	"/:id",
	auth(Role.OWNER),
	validateRequest(updatePropertySchema),
	PropertyController.updateProperty,
);

// Sudhu DRAFT delete hobe, baki gulo archive
router.delete("/:id", auth(Role.OWNER), PropertyController.deleteProperty);

// DRAFT/REJECTED theke review queue te (kompokkhe 1 chobi lagbe)
router.post(
	"/:id/submit-for-review",
	auth(Role.OWNER),
	PropertyController.submitForReview,
);

// PUBLISHED theke samoyik lukano / abar live kora
router.post("/:id/pause", auth(Role.OWNER), PropertyController.pauseProperty);

router.post("/:id/resume", auth(Role.OWNER), PropertyController.resumeProperty);

// Permanently off (RENTED chara)
router.post(
	"/:id/archive",
	auth(Role.OWNER),
	PropertyController.archiveProperty,
);

// ADMIN approve/reject — approve hole listing PUBLISHED hoye jabe
router.patch(
	"/:id/review",
	auth(Role.ADMIN),
	validateRequest(reviewPropertySchema),
	PropertyController.reviewProperty,
);

// Chobi upload/update/delete — multipart form field: images, altText (optional)
router.post(
	"/:id/images",
	auth(Role.OWNER),
	upload.array("images", 10),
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
