import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { imageUpload } from "../../lib/multer";
import { auth } from "../../middleware/checkAuth";
import { validateRequest } from "../../middleware/validateReques";
import { UserController } from "./user.controller";
import {
	changeRoleSchema,
	changeStatusSchema,
	updateMeSchema,
} from "./user.validation";

const router = Router();

// Account fields (name, phone, avatar) live on the User row, so they are
// managed here — profile-only fields (bio, preferences) stay in /profiles.

// ADMIN can browse/search all accounts (?role=OWNER&status=ACTIVE&searchTerm=...)
router.get("/admin/all", auth(Role.ADMIN), UserController.getAllUsers);

// Own account info: first/middle/last name, phone
router.patch(
	"/me",
	auth(),
	validateRequest(updateMeSchema),
	UserController.updateMyInfo,
);

// Upload avatar — multipart form field: image (JPEG/PNG/WEBP)
router.post(
	"/me/profile-image",
	auth(),
	imageUpload.single("image"),
	UserController.uploadAvatar,
);

router.delete("/me/profile-image", auth(), UserController.removeAvatar);

// A user (self) or ADMIN can view an account
router.get("/:id", auth(), UserController.getUserById);

// ADMIN changes a user's role (audited; target user is notified)
router.patch(
	"/:id/role",
	auth(Role.ADMIN),
	validateRequest(changeRoleSchema),
	UserController.changeUserRole,
);

// ADMIN blocks/unblocks an account (audited; target user is notified)
router.patch(
	"/:id/status",
	auth(Role.ADMIN),
	validateRequest(changeStatusSchema),
	UserController.changeUserStatus,
);

export const UserRoutes = router;
