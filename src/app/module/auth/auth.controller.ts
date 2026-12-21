import type { Request, Response } from "express";
import httpStatus from "http-status";
import { AppError } from "../../utils/AppError";
import { catchAsync } from "../../utils/catchAsync";
import { sendResponse } from "../../utils/sendResponse";
import { AuthService } from "./auth.service";
import { clearAuthCookies, setAuthCookies } from "./auth.utils";

const register = catchAsync(async (req: Request, res: Response) => {
	const user = await AuthService.register(req.body);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.CREATED,
		message:
			"Registration successful. Please verify your email with the OTP we sent.",
		data: user,
	});
});

const verifyEmail = catchAsync(async (req: Request, res: Response) => {
	const result = await AuthService.verifyEmail(req.body);

	setAuthCookies(res, result.tokens);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Email verified successfully. You are now logged in.",
		data: result,
	});
});

const resendOtp = catchAsync(async (req: Request, res: Response) => {
	await AuthService.resendOtp(req.body);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "A new OTP has been sent to your email.",
		data: null,
	});
});

const login = catchAsync(async (req: Request, res: Response) => {
	const result = await AuthService.login(req.body);

	setAuthCookies(res, result.tokens);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Logged in successfully",
		data: result,
	});
});

const googleLogin = catchAsync(async (req: Request, res: Response) => {
	const result = await AuthService.googleLogin(req.body);

	setAuthCookies(res, result.tokens);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Logged in successfully with Google",
		data: result,
	});
});

const refreshToken = catchAsync(async (req: Request, res: Response) => {
	const token = req.cookies?.refreshToken || req.body?.refreshToken;

	if (!token) {
		throw new AppError(
			httpStatus.UNAUTHORIZED,
			"Refresh token is missing. Please login again.",
		);
	}

	const result = await AuthService.refreshToken(token);

	setAuthCookies(res, result.tokens);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Access token refreshed successfully",
		data: result,
	});
});

const forgotPassword = catchAsync(async (req: Request, res: Response) => {
	await AuthService.forgotPassword(req.body);

	// Enumeration atkate sob khetrei eki generic message
	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "If an account exists with this email, an OTP has been sent.",
		data: null,
	});
});

const resetPassword = catchAsync(async (req: Request, res: Response) => {
	await AuthService.resetPassword(req.body);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Password reset successful. Please login with your new password.",
		data: null,
	});
});

const changePassword = catchAsync(async (req: Request, res: Response) => {
	if (!req.user?.userId) {
		throw new AppError(
			httpStatus.UNAUTHORIZED,
			"You are not logged in. Please log in to access this resource.",
		);
	}

	await AuthService.changePassword(req.user.userId, req.body);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Password changed successfully",
		data: null,
	});
});

const logout = catchAsync(async (_req: Request, res: Response) => {
	clearAuthCookies(res);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Logged out successfully",
		data: null,
	});
});

const getMe = catchAsync(async (req: Request, res: Response) => {
	if (!req.user?.userId) {
		throw new AppError(
			httpStatus.UNAUTHORIZED,
			"You are not logged in. Please log in to access this resource.",
		);
	}

	const user = await AuthService.getMe(req.user.userId);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "User profile retrieved successfully",
		data: user,
	});
});

export const AuthController = {
	register,
	verifyEmail,
	resendOtp,
	login,
	googleLogin,
	refreshToken,
	forgotPassword,
	resetPassword,
	changePassword,
	logout,
	getMe,
};
