import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/checkAuth";
import { validateRequest } from "../../middleware/validateReques";
import { UserProfileController } from "./userProfile.controller";
import { upsertProfileSchema } from "./userProfile.validation";

const router = Router();

// Own profile — /me routes must be defined before /:userId.
// (An empty profile row is auto-created at registration.)
router.get("/me", auth(), UserProfileController.getMyProfile);

router.put(
	"/me",
	auth(),
	validateRequest(upsertProfileSchema),
	UserProfileController.upsertMyProfile,
);

router.delete("/me", auth(), UserProfileController.deleteMyProfile);

// ADMIN can browse/search all profiles (?preferredCity=Dhaka&hasPets=true)
router.get(
	"/admin/all",
	auth(Role.ADMIN),
	UserProfileController.getAllProfiles,
);

// Any logged-in user's profile (e.g. seeker viewing an owner's profile)
router.get("/:userId", auth(), UserProfileController.getProfileByUser);

// ADMIN removal (e.g. policy-violating bio) — audited
router.delete(
	"/:userId",
	auth(Role.ADMIN),
	UserProfileController.deleteProfileByUser,
);

export const UserProfileRoutes = router;
