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
