import bcrypt from "bcrypt";
import httpStatus from "http-status";
import config from "../../config";
import { googleClient } from "../../lib/gogleAuth";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import { jwtUtils } from "../../utils/jwt";

import type {
  AuthResult,
  ChangePasswordPayload,
  ForgotPasswordPayload,
  GoogleLoginPayload,
  LoginPayload,
  RegisterPayload,
  ResetPasswordPayload,
  SafeUser,
  VerifyEmailPayload,
} from "./auth.interface";
import { userSafeSelect } from "./auth.interface";
import {
  assertOtpMatches,
 
  clearOtp,
 
  issueOtp,
 
  sendResetSuccessEmail,
 
  toAuthResult,
} from "./auth.utils";
import {
  AuthProvider,
  Role,
  UserStatus,
} from "../../../generated/prisma/enums";

const SALT_ROUNDS = Number(config.bcrypt_salt_rounds) || 10;

const normalizeEmail = (email: string) => email.trim().toLowerCase();

/**
 * Only create a SEEKER account. The role is not taken from the client —
 * to become an OWNER, the user must apply later using a verified seeker account.
 */
const register = async (payload: RegisterPayload): Promise<SafeUser> => {
  const email = normalizeEmail(payload.email);

  const existingUser = await prisma.user.findUnique({ where: { email } });

  if (existingUser?.emailVerified) {
    throw new AppError(
      httpStatus.CONFLICT,
      "This email is already registered. Please login.",
    );
  }

  if (existingUser?.status === UserStatus.DELETED) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "This account has been deleted. Please contact support.",
    );
  }

  if (existingUser?.status === UserStatus.BLOCKED) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "Your account has been blocked. Please contact support.",
    );
  }

  const hashedPassword = await bcrypt.hash(payload.password, SALT_ROUNDS);

  const user = existingUser
    ? await prisma.user.update({
        where: { id: existingUser.id },
        data: {
          firstName: payload.firstName,
          middleName: payload.middleName,
          lastName: payload.lastName,
          phone: payload.phone,
          password: hashedPassword,
          authProvider: AuthProvider.CREDENTIAL,
        },
        select: userSafeSelect,
      })
    : await prisma.user.create({
        data: {
          email,
          password: hashedPassword,
          firstName: payload.firstName,
          middleName: payload.middleName,
          lastName: payload.lastName,
          phone: payload.phone,
          role: Role.SEEKER,
          authProvider: AuthProvider.CREDENTIAL,
          emailVerified: false,
          profile: { create: {} },
        },
        select: userSafeSelect,
      });

  await issueOtp("verify-email", user);

  return user;
};

const verifyEmail = async (
  payload: VerifyEmailPayload,
): Promise<AuthResult> => {
  const email = normalizeEmail(payload.email);

  const user = await prisma.user.findUnique({
    where: { email },
    select: userSafeSelect,
  });

  if (!user) {
    throw new AppError(httpStatus.NOT_FOUND, "User not found with this email");
  }

  if (user.emailVerified) {
    throw new AppError(httpStatus.BAD_REQUEST, "Email is already verified");
  }

  if (user.status === UserStatus.BLOCKED) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "Your account has been blocked. Please contact support.",
    );
  }
  if (user.status === UserStatus.DELETED) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "This account has been deleted. Please contact support.",
    );
  }

  await assertOtpMatches("verify-email", email, payload.otp);

  const verifiedUser = await prisma.user.update({
    where: { id: user.id },
    data: {
      emailVerified: true,
      emailVerifiedAt: new Date(),
    },
    select: userSafeSelect,
  });

  await clearOtp("verify-email", email);

  return toAuthResult(verifiedUser);
};

const resendOtp = async (payload: { email: string }): Promise<void> => {
  const email = normalizeEmail(payload.email);

  const user = await prisma.user.findUnique({
    where: { email },
    select: { firstName: true, email: true, emailVerified: true, status: true },
  });

  if (!user) {
    throw new AppError(httpStatus.NOT_FOUND, "User not found with this email");
  }

  if (user.emailVerified) {
    throw new AppError(httpStatus.BAD_REQUEST, "Email is already verified");
  }

  if (user.status === UserStatus.BLOCKED) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "Your account has been blocked. Please contact support.",
    );
  }
  if (user.status === UserStatus.DELETED) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "This account has been deleted. Please contact support.",
    );
  }

  await issueOtp("verify-email", user);
};

const login = async (payload: LoginPayload): Promise<AuthResult> => {
  const email = normalizeEmail(payload.email);

  const user = await prisma.user.findUnique({
    where: { email },
    select: { ...userSafeSelect, password: true },
  });

  // generic message
  const invalid = () =>
    new AppError(httpStatus.UNAUTHORIZED, "Invalid email or password");

  if (!user || user.status === UserStatus.DELETED) {
    throw invalid();
  }

  if (user.status === UserStatus.BLOCKED) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "Your account has been blocked. Please contact support.",
    );
  }

  if (!user.password) {
    throw new AppError(
      httpStatus.UNAUTHORIZED,
      "This account uses Google login. Please continue with Google.",
    );
  }

  const isPasswordMatched = await bcrypt.compare(
    payload.password,
    user.password,
  );

  if (!isPasswordMatched) {
    throw invalid();
  }

  if (!user.emailVerified) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "Please verify your email first.",
    );
  }

  const updatedUser = await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
    select: userSafeSelect,
  });

  return toAuthResult(updatedUser);
};

const googleLogin = async (
  payload: GoogleLoginPayload,
): Promise<AuthResult> => {
  if (!config.google_client_id) {
    throw new AppError(
      httpStatus.SERVICE_UNAVAILABLE,
      "Google login is not configured. Set GOOGLE_CLIENT_ID in .env.",
    );
  }

  const ticket = await googleClient.verifyIdToken({
    idToken: payload.idToken,
    audience: config.google_client_id,
  });

  const googlePayload = ticket.getPayload();

  if (!googlePayload?.email || !googlePayload.email_verified) {
    throw new AppError(httpStatus.UNAUTHORIZED, "Invalid Google token");
  }

  const email = normalizeEmail(googlePayload.email);
  const googleId = googlePayload.sub;

  const existingUser = await prisma.user.findUnique({
    where: { email },
    select: userSafeSelect,
  });

  if (existingUser?.status === "DELETED") {
    throw new AppError(
      httpStatus.UNAUTHORIZED,
      "This account no longer exists. Please contact support.",
    );
  }

  if (existingUser?.status === "BLOCKED") {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "Your account has been blocked. Please contact support.",
    );
  }

  // Google sign-in creates SEEKER accounts only; users cannot become OWNER/ADMIN through Google.
  const user = existingUser
    ? await prisma.user.update({
        where: { id: existingUser.id },
        data: {
          googleId,
          emailVerified: true,
          emailVerifiedAt: existingUser.emailVerifiedAt ?? new Date(),
          imageUrl: existingUser.imageUrl ?? googlePayload.picture,
          lastLoginAt: new Date(),
        },
        select: userSafeSelect,
      })
    : await prisma.user.create({
        data: {
          email,
          googleId,
          firstName: googlePayload.given_name ?? "User",
          lastName: googlePayload.family_name,
          imageUrl: googlePayload.picture,
          role: Role.SEEKER,
          authProvider: AuthProvider.GOOGLE,
          emailVerified: true,
          emailVerifiedAt: new Date(),
          profile: { create: {} },
        },
        select: userSafeSelect,
      });

  return toAuthResult(user);
};

const refreshToken = async (refreshToken: string): Promise<AuthResult> => {
  const verified = jwtUtils.verifyToken(refreshToken, config.jwt_refresh_secret);

  if (!verified.success) {
    throw new AppError(httpStatus.UNAUTHORIZED, verified.error);
  }

  const { userId, email, iat } = verified.data as {
    userId: string;
    email: string;
    iat?: number;
  };

  // The role is loaded from the database because a stale role claim may remain in an existing token.
  const user = await prisma.user.findUnique({
    where: { id: userId, email },
    select: { ...userSafeSelect, passwordChangedAt: true },
  });

  if (!user || user.status === UserStatus.DELETED) {
    throw new AppError(
      httpStatus.UNAUTHORIZED,
      "User not found. Please login again.",
    );
  }

  if (user.status === UserStatus.BLOCKED) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "Your account has been blocked. Please contact support.",
    );
  }

  // Refresh tokens issued before the last password change are revoked.
  if (
    jwtUtils.isIssuedBeforePasswordChange(
      { iat },
      user.passwordChangedAt,
    )
  ) {
    throw new AppError(
      httpStatus.UNAUTHORIZED,
      "Your session has expired. Please log in again.",
    );
  }

  const { passwordChangedAt: _revokedAt, ...safeUser } = user;
  return toAuthResult(safeUser);
};

const forgotPassword = async (
  payload: ForgotPasswordPayload,
): Promise<void> => {
  const email = normalizeEmail(payload.email);

  const user = await prisma.user.findUnique({
    where: { email },
    select: {
      firstName: true,
      email: true,
      emailVerified: true,
      password: true,
      status: true,
    },
  });

  // Prevent account enumeration; the controller always returns a generic success response.
  // Send the OTP only to verified users with credential-based accounts.
  if (
    !user ||
    !user.emailVerified ||
    !user.password ||
    user.status !== UserStatus.ACTIVE
  ) {
    return;
  }

  await issueOtp("forgot-password", user);
};

const resetPassword = async (payload: ResetPasswordPayload): Promise<void> => {
  const email = normalizeEmail(payload.email);

  const user = await prisma.user.findUnique({
    where: { email },
    select: {
      id: true,
      firstName: true,
      email: true,
      password: true,
      status: true,
    },
  });

  if (!user?.password || user.status !== UserStatus.ACTIVE) {
    throw new AppError(httpStatus.NOT_FOUND, "User not found with this email");
  }

  await assertOtpMatches("forgot-password", email, payload.otp);

  const hashedPassword = await bcrypt.hash(payload.newPassword, SALT_ROUNDS);

  await prisma.user.update({
    where: { id: user.id },
    data: {
      password: hashedPassword,
      needPasswordChange: false,
      // Revokes all access/refresh tokens issued before this moment.
      passwordChangedAt: new Date(),
    },
  });

  await clearOtp("forgot-password", email);
  await sendResetSuccessEmail(user);
};

const changePassword = async (
  userId: string,
  payload: ChangePasswordPayload,
): Promise<void> => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { password: true },
  });

  if (!user?.password) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "This account does not have a password. Please continue with Google.",
    );
  }

  const isCurrentMatched = await bcrypt.compare(
    payload.currentPassword,
    user.password,
  );

  if (!isCurrentMatched) {
    throw new AppError(
      httpStatus.UNAUTHORIZED,
      "Current password is incorrect",
    );
  }

  const isSamePassword = await bcrypt.compare(
    payload.newPassword,
    user.password,
  );

  if (isSamePassword) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "New password must be different from the current password",
    );
  }

  const hashedPassword = await bcrypt.hash(payload.newPassword, SALT_ROUNDS);

  await prisma.user.update({
    where: { id: userId },
    data: {
      password: hashedPassword,
      needPasswordChange: false,
      // Revokes all sessions/tokens issued before this moment.
      passwordChangedAt: new Date(),
    },
  });
};

const getMe = async (userId: string): Promise<SafeUser> => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { ...userSafeSelect, profile: true },
  });

  if (!user) {
    throw new AppError(httpStatus.NOT_FOUND, "User not found");
  }

  return user;
};

export const AuthService = {
  register,
  verifyEmail,
  resendOtp,
  login,
  googleLogin,
  refreshToken,
  forgotPassword,
  resetPassword,
  changePassword,
  getMe,
};
