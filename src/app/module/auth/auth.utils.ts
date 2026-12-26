import { randomInt } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Response } from "express";
import ejs from "ejs";
import httpStatus from "http-status";
import config from "../../config";

import { redisClient } from "../../lib/redis";
import { AppError } from "../../utils/AppError";
import { parseDurationSeconds } from "../../utils/duration";
import { jwtUtils } from "../../utils/jwt";
import type { AuthResult, AuthTokens, SafeUser } from "./auth.interface";
import {
  assertOtpAttemptsAllowed,
  registerOtpFailure,
  resetOtpAttempts,
} from "../../utils/otp";
import { transporter } from "../../lib/nodemailer";

const templatesDir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "templates",
);

export const OTP_TTL_SECONDS = 10 * 60; // 10 minutes
const RESEND_COOLDOWN_SECONDS = 60;

export type OtpScope = "verify-email" | "forgot-password";

const otpKey = (scope: OtpScope, identifier: string) =>
  `otp:${scope}:${identifier}`;
const resendKey = (scope: OtpScope, identifier: string) =>
  `otp-resend:${scope}:${identifier}`;

export const generateOtp = (): string =>
  randomInt(0, 1_000_000).toString().padStart(6, "0");

export const storeOtp = async (
  scope: OtpScope,
  identifier: string,
  otp: string,
): Promise<void> => {
  await redisClient.set(otpKey(scope, identifier), otp, {
    EX: OTP_TTL_SECONDS,
  });
};

export const getStoredOtp = async (
  scope: OtpScope,
  identifier: string,
): Promise<string | null> => redisClient.get(otpKey(scope, identifier));

export const deleteOtp = async (
  scope: OtpScope,
  identifier: string,
): Promise<void> => {
  await redisClient.del(otpKey(scope, identifier));
};

/** Block resend for 60s so OTP endpoints can't be spammed. */
export const assertResendAllowed = async (
  scope: OtpScope,
  identifier: string,
): Promise<void> => {
  const exists = await redisClient.exists(resendKey(scope, identifier));

  if (exists) {
    throw new AppError(
      httpStatus.TOO_MANY_REQUESTS,
      "Please wait 1 minute before requesting another OTP.",
    );
  }
};

export const markOtpResent = async (
  scope: OtpScope,
  identifier: string,
): Promise<void> => {
  await redisClient.set(resendKey(scope, identifier), "1", {
    EX: RESEND_COOLDOWN_SECONDS,
  });
};

const renderTemplate = async (
  template: string,
  data: Record<string, unknown>,
): Promise<string> => {
  return ejs.renderFile(path.join(templatesDir, template), data);
};

const sendTemplateEmail = async (
  to: string,
  subject: string,
  template: string,
  data: Record<string, unknown>,
  fallbackLog: string,
): Promise<void> => {
  try {
    const html = await renderTemplate(template, data);

    await transporter.sendMail({
      from: config.email_sender || config.smtp_user,
      to,
      subject,
      html,
    });
  } catch (error) {
    // In development, print the OTP to the console when SMTP is unavailable.
    // Email failures are not allowed to block registration or verification.
    if (config.node_env !== "production") {
      console.log(fallbackLog);
      return;
    }

    console.error("Failed to send email:", error);
    throw new AppError(
      httpStatus.BAD_GATEWAY,
      "Failed to send email. Please try again later.",
    );
  }
};

export const sendVerificationEmail = async (
  user: { firstName: string; email: string },
  otp: string,
): Promise<void> =>
  sendTemplateEmail(
    user.email,
    "Verify your email — Housing & Roommate Platform",
    "registration-user-otp.ejs",
    {
      name: user.firstName,
      email: user.email,
      otp,
      expirationMinutes: OTP_TTL_SECONDS / 60,
    },
    `[DEV ONLY] Verification OTP for ${user.email}: ${otp} (valid ${OTP_TTL_SECONDS / 60} minutes)`,
  );

export const sendForgotPasswordEmail = async (
  user: { firstName: string; email: string },
  otp: string,
): Promise<void> =>
  sendTemplateEmail(
    user.email,
    "Reset your password — Housing & Roommate Platform",
    "forgot-password.ejs",
    {
      name: user.firstName,
      otp,
      expirationMinutes: OTP_TTL_SECONDS / 60,
    },
    `[DEV ONLY] Forgot-password OTP for ${user.email}: ${otp} (valid ${OTP_TTL_SECONDS / 60} minutes)`,
  );

export const sendResetSuccessEmail = async (user: {
  firstName: string;
  email: string;
}): Promise<void> =>
  sendTemplateEmail(
    user.email,
    "Password reset successful — Housing & Roommate Platform",
    "reset-password-success.ejs",
    { name: user.firstName },
    `[DEV ONLY] Reset-success email for ${user.email} (SMTP not configured)`,
  );

/** Sent when an admin approves an owner application (role -> OWNER). */
export const sendOwnerWelcomeEmail = async (user: {
  firstName: string;
  email: string;
}): Promise<void> =>
  sendTemplateEmail(
    user.email,
    "Welcome aboard, Owner! — Housing & Roommate Platform",
    "owner-welcome-email.ejs",
    { name: user.firstName, dashboardUrl: config.frontend_url },
    `[DEV ONLY] Owner welcome email for ${user.email} (SMTP not configured)`,
  );

export const createAuthTokens = (
  user: Pick<SafeUser, "id" | "email" | "role">,
): AuthTokens => {
  const payload = {
    userId: user.id,
    email: user.email,
    role: user.role,
  };

  return {
    accessToken: jwtUtils.createToken(
      payload,
      config.jwt_access_secret,
      config.jwt_access_expires_in as never,
    ),
    refreshToken: jwtUtils.createToken(
      payload,
      config.jwt_refresh_secret,
      config.jwt_refresh_expires_in as never,
    ),
  };
};

const cookieOptions = (maxAge: number) => ({
  httpOnly: true,
  secure: config.node_env === "production",
  sameSite: (config.node_env === "production" ? "none" : "lax") as
    | "none"
    | "lax",
  path: "/",
  maxAge,
});

export const setAuthCookies = (res: Response, tokens: AuthTokens): void => {
  res.cookie(
    "accessToken",
    tokens.accessToken,
    cookieOptions(
      parseDurationSeconds(config.jwt_access_expires_in, 24 * 3600) * 1000,
    ),
  );
  res.cookie(
    "refreshToken",
    tokens.refreshToken,
    cookieOptions(
      parseDurationSeconds(config.jwt_refresh_expires_in, 7 * 24 * 3600) * 1000,
    ),
  );
};

export const clearAuthCookies = (res: Response): void => {
  res.clearCookie("accessToken", cookieOptions(0));
  res.clearCookie("refreshToken", cookieOptions(0));
};
export const toAuthResult = (user: SafeUser): AuthResult => ({
  user,
  tokens: createAuthTokens(user),
});

export const issueOtp = async (
  scope: "verify-email" | "forgot-password",
  user: { firstName: string; email: string },
): Promise<void> => {
  await assertResendAllowed(scope, user.email);

  const otp = generateOtp();

  await storeOtp(scope, user.email, otp);
  await resetOtpAttempts(scope, user.email);
  await markOtpResent(scope, user.email);

  try {
    if (scope === "verify-email") {
      await sendVerificationEmail(user, otp);
    } else {
      await sendForgotPasswordEmail(user, otp);
    }
  } catch (error) {
    // Send failed (e.g. SMTP down): clear the cooldown + stored OTP so the
    // user is not locked out for 60s because of a delivery failure.
    await redisClient.del(resendKey(scope, user.email)).catch(() => undefined);
    await deleteOtp(scope, user.email).catch(() => undefined);
    throw error;
  }
};

export const assertOtpMatches = async (
  scope: "verify-email" | "forgot-password",
  email: string,
  otp: string,
): Promise<void> => {
  await assertOtpAttemptsAllowed(scope, email);

  const storedOtp = await getStoredOtp(scope, email);

  if (!storedOtp) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "OTP expired or not requested. Please request a new OTP.",
    );
  }

  if (storedOtp !== otp) {
    await registerOtpFailure(scope, email); // This returns 429 when the failure limit is reached.
    throw new AppError(httpStatus.UNAUTHORIZED, "Invalid OTP");
  }
};

export const clearOtp = async (
  scope: "verify-email" | "forgot-password",
  email: string,
): Promise<void> => {
  await deleteOtp(scope, email);
  await resetOtpAttempts(scope, email);
};
