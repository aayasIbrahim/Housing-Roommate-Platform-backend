const DURATION_PATTERN = /^(\d+)\s*([smhd])$/;

/**
 * Parses a short duration string such as "15m", "1d" or "7d" into seconds.
 * Falls back to `fallback` when the value is missing or malformed.
 */
export const parseDurationSeconds = (
  value: string | undefined,
  fallback: number,
) => {
  const match = DURATION_PATTERN.exec((value ?? "").trim().toLowerCase());

  if (!match) return fallback;

  const amount = Number(match[1]);
  const unit = match[2];
  const multiplier =
    unit === "s" ? 1 : unit === "m" ? 60 : unit === "h" ? 3600 : 86400;

  return amount * multiplier;
};
