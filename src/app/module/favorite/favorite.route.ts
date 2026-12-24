import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/checkAuth";
import { validateRequest } from "../../middleware/validateReques";
import { FavoriteController } from "./favorite.controller";
import { createFavoriteSchema } from "./favorite.validation";

const router = Router();

// Seeker/owner published property favorite korbe
router.post(
	"/",
	auth(Role.SEEKER, Role.OWNER),
	validateRequest(createFavoriteSchema),
	FavoriteController.addFavorite,
);

// Nijer favorite list — /:id er age dite hobe
router.get(
	"/my",
	auth(Role.SEEKER, Role.OWNER),
	FavoriteController.getMyFavorites,
);

// Heart icon er jonno check — /:id er age dite hobe
router.get(
	"/my/check/:propertyId",
	auth(Role.SEEKER, Role.OWNER),
	FavoriteController.checkFavorite,
);

// ADMIN sob favorite dekhbe (?userId=...&propertyType=APARTMENT&page=1)
router.get("/admin/all", auth(Role.ADMIN), FavoriteController.getAllFavorites);

// Details — favorite owner ba ADMIN
router.get("/:id", auth(), FavoriteController.getFavoriteById);

// Favorite id diye remove (owner nije)
router.delete(
	"/:id",
	auth(Role.SEEKER, Role.OWNER),
	FavoriteController.removeFavorite,
);

// Heart toggle — propertyId diye nijer favorite remove
router.delete(
	"/property/:propertyId",
	auth(Role.SEEKER, Role.OWNER),
	FavoriteController.removeFavoriteByProperty,
);

export const FavoriteRoutes = router;
