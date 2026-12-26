import jwt, { type JwtPayload, type SignOptions } from "jsonwebtoken";

const createToken = (
	payload: JwtPayload,
	secret: string,
	expiresIn: SignOptions,
) => {
	const token = jwt.sign(payload, secret, {
		expiresIn,
	} as SignOptions);

	return token;
};

type VerifyTokenResult =
	| { success: true; data: string | JwtPayload }
	| { success: false; error: string };

const verifyToken = (token: string, secret: string): VerifyTokenResult => {
	try {
		const verifiedToken = jwt.verify(token, secret);
		return {
			success: true,
			data: verifiedToken,
		};
	} catch {
		// Never leak raw JWT library messages (e.g. "jwt malformed") to clients.
		return {
			success: false,
			error: "Invalid or expired token. Please log in again.",
		};
	}
};

/** True when the token was issued before the user's last password change,
 * meaning it must be treated as revoked (password reset/change revokes
 * all previously issued access + refresh tokens). */
const isIssuedBeforePasswordChange = (
	payload: JwtPayload,
	passwordChangedAt: Date | null | undefined,
): boolean => {
	if (!passwordChangedAt) return false;
	const iat = typeof payload.iat === "number" ? payload.iat : undefined;
	if (!iat) return false;
	return iat < Math.floor(passwordChangedAt.getTime() / 1000);
};

export const jwtUtils = {
	createToken,
	verifyToken,
	isIssuedBeforePasswordChange,
};
