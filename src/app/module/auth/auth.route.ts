import { Router } from "express";
import { auth } from "../../middleware/checkAuth";
import { authRateLimiter } from "../../middleware/rateLimiter";
import { validateRequest } from "../../middleware/validateReques";
import { AuthController } from "./auth.controller";
import {
	changePasswordSchema,
	forgotPasswordSchema,
	googleLoginSchema,
	loginSchema,
	registerSchema,
	resendOtpSchema,
	resetPasswordSchema,
	verifyEmailSchema,
} from "./auth.validation";

const router = Router();

// Registration is available only to SEEKER accounts. Users who want to become
// an OWNER must apply through /owner-applications with a verified account.
router.post(
	"/register",
	authRateLimiter,
	validateRequest(registerSchema),
	AuthController.register,
);

router.post(
	"/verify-email",
	authRateLimiter,
	validateRequest(verifyEmailSchema),
	AuthController.verifyEmail,
);

router.post(
	"/resend-otp",
	authRateLimiter,
	validateRequest(resendOtpSchema),
	AuthController.resendOtp,
);

router.post(
	"/login",
	authRateLimiter,
	validateRequest(loginSchema),
	AuthController.login,
);

router.post(
	"/google",
	authRateLimiter,
	validateRequest(googleLoginSchema),
	AuthController.googleLogin,
);

router.post("/refresh-token", authRateLimiter, AuthController.refreshToken);

router.post("/logout", AuthController.logout);

router.post(
	"/forgot-password",
	authRateLimiter,
	validateRequest(forgotPasswordSchema),
	AuthController.forgotPassword,
);

router.post(
	"/reset-password",
	authRateLimiter,
	validateRequest(resetPasswordSchema),
	AuthController.resetPassword,
);

router.post(
	"/change-password",
	auth(),
	validateRequest(changePasswordSchema),
	AuthController.changePassword,
);

router.get("/me", auth(), AuthController.getMe);



export const AuthRoutes = router;
