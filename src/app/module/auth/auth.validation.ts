import z from "zod";

const email = z
	.string({ error: "Email is required" })
	.trim()
	.toLowerCase()
	.email("Please provide a valid email address");


const password = z
	.string({ error: "Password is required" })
	.min(8, "Password must be at least 8 characters")
	.max(72, "Password must be at most 72 characters");

const otp = z
	.string({ error: "OTP is required" })
	.trim()
	.regex(/^\d{6}$/, "OTP must be a 6 digit number");


export const registerSchema = z.object({
	firstName: z
		.string({ error: "First name is required" })
		.trim()
		.min(1, "First name is required")
		.max(100),
	middleName: z.string().trim().max(100).optional(),
	lastName: z.string().trim().max(100).optional(),
	email,
	password,
	phone: z.string().trim().max(32).optional(),
});

export const loginSchema = z.object({
	email,
	password: z.string({ error: "Password is required" }).min(1),
});

export const verifyEmailSchema = z.object({
	email,
	otp,
});

export const resendOtpSchema = z.object({
	email,
});

export const forgotPasswordSchema = z.object({
	email,
});

export const resetPasswordSchema = z.object({
	email,
	otp,
	newPassword: password,
});

export const changePasswordSchema = z.object({
	currentPassword: z.string({ error: "Current password is required" }).min(1),
	newPassword: password,
});

export const googleLoginSchema = z.object({
	idToken: z.string({ error: "Google ID token is required" }).min(1),
});
