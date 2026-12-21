import httpStatus from "http-status";
import { redisClient } from "../lib/redis";
import { AppError } from "./AppError";

const MAX_OTP_ATTEMPTS = 5;
const ATTEMPT_WINDOW_SECONDS = 15 * 60;

const attemptKey = (scope: string, identifier: string) =>
  `otp-attempts:${scope}:${identifier}`;

/**
 * Throws when the identifier has already exhausted its OTP attempts.
 * Call this before comparing an OTP.
 */
export const assertOtpAttemptsAllowed = async (
  scope: string,
  identifier: string,
) => {
  const attempts = Number(
    (await redisClient.get(attemptKey(scope, identifier))) ?? 0,
  );

  if (attempts >= MAX_OTP_ATTEMPTS) {
    throw new AppError(
      httpStatus.TOO_MANY_REQUESTS,
      "Too many invalid OTP attempts. Please request a new OTP later.",
    );
  }
};

/**
 * Records a failed OTP attempt. The counter expires with the OTP window.
 */
export const registerOtpFailure = async (scope: string, identifier: string) => {
  const key = attemptKey(scope, identifier);
  const attempts = await redisClient.incr(key);

  if (attempts === 1) {
    await redisClient.expire(key, ATTEMPT_WINDOW_SECONDS);
  }

  if (attempts >= MAX_OTP_ATTEMPTS) {
    throw new AppError(
      httpStatus.TOO_MANY_REQUESTS,
      "Too many invalid OTP attempts. Please request a new OTP later.",
    );
  }
};

export const resetOtpAttempts = async (scope: string, identifier: string) => {
  await redisClient.del(attemptKey(scope, identifier));
};

//   scope: "verify-email" | "forgot-password",
//   user: { firstName: string; email: string },
// ): Promise<void> => {
//   await assertResendAllowed(scope, user.email);

//   const otp = generateOtp();

//   await storeOtp(scope, user.email, otp);
//   await resetOtpAttempts(scope, user.email);
//   await markOtpResent(scope, user.email);

//   if (scope === "verify-email") {
// 	await sendVerificationEmail(user, otp);
//   } else {
// 	await sendForgotPasswordEmail(user, otp);
//   }
// };

// export const assertOtpMatches = async (
//   scope: "verify-email" | "forgot-password",
//   email: string,
//   otp: string,
// ): Promise<void> => {
//   await assertOtpAttemptsAllowed(scope, email);

//   const storedOtp = await getStoredOtp(scope, email);

//   if (!storedOtp) {
// 	throw new AppError(
// 	  httpStatus.BAD_REQUEST,
// 	  "OTP expired or not requested. Please request a new OTP.",
// 	);
//   }

//   if (storedOtp !== otp) {
// 	await registerOtpFailure(scope, email); // limit hoile ekhanei 429 dibe
// 	throw new AppError(httpStatus.UNAUTHORIZED, "Invalid OTP");
//   }
// };

// export const clearOtp = async (
//   scope: "verify-email" | "forgot-password",
//   email: string,
// ): Promise<void> => {
//   await deleteOtp(scope, email);
//   await resetOtpAttempts(scope, email);
// };
