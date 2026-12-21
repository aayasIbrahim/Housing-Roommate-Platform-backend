import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/checkAuth";
import { upload } from "../../lib/multer";
import { validateRequest } from "../../middleware/validateReques";
import { OwnerApplicationController } from "./ownerApplication.controller";
import {
  addDocumentSchema,
  applyOwnerApplicationSchema,
  reviewOwnerApplicationSchema,
} from "./ownerApplication.validation";

const router = Router();

// SEEKER apply kore (verified email lagbe)
router.post(
  "/",
  auth(Role.SEEKER),
  validateRequest(applyOwnerApplicationSchema),
  OwnerApplicationController.apply,
);

// Nije-r applications — /:id er age dite hobe
router.get(
  "/my",
  auth(Role.SEEKER, Role.OWNER),
  OwnerApplicationController.getMyApplications,
);

// ADMIN sob application dekhbe (?status=PENDING&searchTerm=...&page=1)
router.get(
  "/",
  auth(Role.ADMIN),
  OwnerApplicationController.getAllApplications,
);

// Detail — ADMIN ba applicant nije
router.get("/:id", auth(), OwnerApplicationController.getApplicationById);

// ADMIN approve/reject — approve hole applicant role OWNER hoye jabe
router.patch(
  "/:id/review",
  auth(Role.ADMIN),
  validateRequest(reviewOwnerApplicationSchema),
  OwnerApplicationController.reviewApplication,
);

// Applicant nije withdraw korbe (sudhu PENDING)
router.delete(
  "/:id",
  auth(Role.SEEKER, Role.OWNER),
  OwnerApplicationController.withdrawApplication,
);

// Documents upload — multipart form field: files (pdf/doc/docx/jpg/png/webp), type (optional)
router.post(
  "/:id/documents",
  auth(Role.SEEKER, Role.OWNER),
  upload.array("files", 5),
  validateRequest(addDocumentSchema),
  OwnerApplicationController.addDocuments,
);

router.delete(
  "/:id/documents/:documentId",
  auth(Role.SEEKER, Role.OWNER),
  OwnerApplicationController.removeDocument,
);

export const OwnerApplicationRouter = router;
export const OwnerApplicationRoutes = router;
