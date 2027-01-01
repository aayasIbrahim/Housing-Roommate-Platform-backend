import type { CorsOptions } from "cors";
import config from "../config";

/**
 * Single source of truth for browser origins allowed to call the API
 * (used by both CORS and the CSRF origin check).
 */
export const getAllowedOrigins = (): string[] => {
	const origins = new Set<string>();

	for (const url of [config.frontend_url, config.bak_url]) {
		if (!url) continue;

		try {
			origins.add(new URL(url).origin);
		} catch {
			// Ignore malformed config values.
		}
	}

	return [...origins];
};

/**
 * Shared CORS origin callback for Express and Socket.IO so both transports
 * enforce exactly the same browser-origin allowlist. Non-browser clients
 * (no Origin header) are allowed, matching the REST behaviour.
 */
export const corsOrigin: NonNullable<CorsOptions["origin"]> = (
	origin,
	callback,
) => {
	if (!origin || getAllowedOrigins().includes(origin)) {
		callback(null, true);
		return;
	}
	callback(new Error("Not allowed by CORS"));
};
