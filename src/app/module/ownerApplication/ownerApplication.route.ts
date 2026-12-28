import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/checkAuth";
import { upload } from "../../lib/multer";
import { validateRequest } from "../../middleware/validateReques";
import { OwnerApplicationController } from "./ownerApplication.controller";
import {
  addDocumentSchema,
  ownerDocumentTypes,
  reviewOwnerApplicationSchema,
} from "./ownerApplication.validation";

const router = Router();

// SEEKER submits an application (a verified email is required)
router.post(
  "/apply",
  auth(Role.SEEKER),
  upload.fields(ownerDocumentTypes.map((name) => ({ name, maxCount: 5 }))),
  OwnerApplicationController.apply,
);

// The applicant's applications — this must be defined before /:id routes
router.get(
  "/my",
  auth(Role.SEEKER, Role.OWNER),
  OwnerApplicationController.getMyApplications,
);

// ADMIN can view all applications (?status=PENDING&searchTerm=...&page=1)
router.get(
  "/",
  auth(Role.ADMIN),
  OwnerApplicationController.getAllApplications,
);

// Details are available to ADMIN or the applicant
router.get("/:id", auth(), OwnerApplicationController.getApplicationById);

// ADMIN approves or rejects — approval changes the applicant's role to OWNER
router.patch(
  "/:id/review",
  auth(Role.ADMIN),
  validateRequest(reviewOwnerApplicationSchema),
  OwnerApplicationController.reviewApplication,
);

// The applicant withdraws the application (only PENDING applications)
router.delete(
  "/:id",
  auth(Role.SEEKER, Role.OWNER),
  OwnerApplicationController.withdrawApplication,
);

// Upload documents — multipart form fields: files (pdf/doc/docx/jpg/png/webp), type (optional)
router.post(
  "/:id/documents",
  auth(Role.SEEKER, Role.OWNER),
  upload.array("files", 5),
  validateRequest(addDocumentSchema),
  OwnerApplicationController.addDocuments,
);

// Stream a document for in-browser preview (?download=1 to force download).
// ADMIN or the applicant; files are served by this API, never hot-linked.
router.get(
  "/:id/documents/:documentId/file",
  auth(),
  OwnerApplicationController.previewDocument,
);

router.delete(
  "/:id/documents/:documentId",
  auth(Role.SEEKER, Role.OWNER),
  OwnerApplicationController.removeDocument,
);


export const OwnerApplicationRoutes = router;
