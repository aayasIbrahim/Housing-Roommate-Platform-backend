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
export const registerOtpFailure = async (
  scope: string,
  identifier: string,
) => {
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

export const resetOtpAttempts = async (
  scope: string,
  identifier: string,
) => {
  await redisClient.del(attemptKey(scope, identifier));
};
