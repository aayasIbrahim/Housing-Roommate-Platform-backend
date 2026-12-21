import type { Prisma } from "../../../generated/prisma/client";

export type RegisterPayload = {
	firstName: string;
	middleName?: string;
	lastName?: string;
	email: string;
	password: string;
	phone?: string;
};

export type LoginPayload = {
	email: string;
	password: string;
};

export type VerifyEmailPayload = {
	email: string;
	otp: string;
};

export type ResendOtpPayload = {
	email: string;
};

export type ForgotPasswordPayload = {
	email: string;
};

export type ResetPasswordPayload = {
	email: string;
	otp: string;
	newPassword: string;
};

export type ChangePasswordPayload = {
	currentPassword: string;
	newPassword: string;
};

export type GoogleLoginPayload = {
	idToken: string;
};

export type AuthTokens = {
	accessToken: string;
	refreshToken: string;
};


export const userSafeSelect = {
	id: true,
	email: true,
	firstName: true,
	middleName: true,
	lastName: true,
	phone: true,
	imageUrl: true,
	role: true,
	status: true,
	emailVerified: true,
	emailVerifiedAt: true,
	authProvider: true,
	needPasswordChange: true,
	createdAt: true,
	updatedAt: true,
} satisfies Prisma.UserSelect;

export type SafeUser = Prisma.UserGetPayload<{
	select: typeof userSafeSelect;
}>;

export type AuthResult = {
	user: SafeUser;
	tokens: AuthTokens;
};
