import dotenv from "dotenv";
import path from "path";

dotenv.config({ path: path.join(process.cwd(), ".env") });

const parseTrustProxy = (): boolean | number => {
	const raw = process.env.TRUST_PROXY;
	if (raw === undefined || raw === "") {
		return process.env.NODE_ENV === "production" ? 1 : false;
	}
	if (raw === "true") return true;
	if (raw === "false") return false;
	const hops = Number.parseInt(raw, 10);
	return Number.isFinite(hops) && hops >= 0 ? hops : false;
};

const parseSocketEnabled = (): boolean => {
	const raw = process.env.SOCKET_IO_ENABLED;
	if (raw === undefined || raw === "") return true;
	return raw.trim().toLowerCase() !== "false";
};

const parsePlatformFeePercent = (): number => {
	const raw = process.env.PLATFORM_FEE_PERCENT;
	if (raw === undefined || raw === "") return 5;
	const value = Number.parseFloat(raw);
	return Number.isFinite(value) && value >= 0 && value <= 100 ? value : 5;
};

export default {
	node_env: process.env.NODE_ENV,
	port: process.env.PORT || "5000",
	trust_proxy: parseTrustProxy(),
	// Socket.IO realtime transport. Can be disabled as a kill-switch; the
	// REST conversation endpoints keep working either way.
	socket_enabled: parseSocketEnabled(),
	// Max socket-sent messages per user per minute (server-side enforced).
	socket_message_rate_limit_max:
		Number.parseInt(process.env.SOCKET_MESSAGE_RATE_LIMIT_MAX ?? "", 10) || 60,
	platform_fee_percent: parsePlatformFeePercent(),
	rate_limit_window_ms:
		Number.parseInt(process.env.RATE_LIMIT_WINDOW_MS ?? "", 10) ||
		15 * 60 * 1000,
	rate_limit_max: Number.parseInt(process.env.RATE_LIMIT_MAX ?? "", 10) || 300,
	auth_rate_limit_max:
		Number.parseInt(process.env.AUTH_RATE_LIMIT_MAX ?? "", 10) || 20,
	upload_max_file_size_mb:
		Number.parseInt(process.env.UPLOAD_MAX_FILE_SIZE_MB ?? "", 10) || 5,
	// Default is 20: one owner application can upload four document types,
	// with up to five files per type. Individual upload.array/upload.single
	// routes apply their own maxCount limits.
	upload_max_files:
		Number.parseInt(process.env.UPLOAD_MAX_FILES ?? "", 10) || 20,
	database_url: process.env.DATABASE_URL,
	bak_url: process.env.BACKEND_URL,
	frontend_url: process.env.FRONTEND_URL,
	bcrypt_salt_rounds: process.env.BCRYPT_SALT_ROUNDS,
	jwt_access_secret: process.env.JWT_ACCESS_SECRET!,
	jwt_refresh_secret: process.env.JWT_REFRESH_SECRET!,
	jwt_access_expires_in: process.env.JWT_ACCESS_EXPIRES_IN!,
	jwt_refresh_expires_in: process.env.JWT_REFRESH_EXPIRES_IN!,
	google_client_id: process.env.GOOGLE_CLIENT_ID!,
	
	tester_admin_first_name: process.env.TESTER_ADMIN_FIRST_NAME!,
	tester_admin_last_name: process.env.TESTER_ADMIN_LAST_NAME!,
	tester_admin_email: process.env.TESTER_ADMIN_EMAIL!,
	tester_admin_password: process.env.TESTER_ADMIN_PASSWORD!,
	tester_owner_first_name: process.env.TESTER_OWNER_FIRST_NAME!,
	tester_owner_last_name: process.env.TESTER_OWNER_LAST_NAME!,
	tester_owner_email: process.env.TESTER_OWNER_EMAIL!,
	tester_owner_password: process.env.TESTER_OWNER_PASSWORD!,
	tester_owner_phone: process.env.TESTER_OWNER_PHONE,
	tester_seeker_first_name: process.env.TESTER_SEEKER_FIRST_NAME!,
	tester_seeker_last_name: process.env.TESTER_SEEKER_LAST_NAME!,
	tester_seeker_email: process.env.TESTER_SEEKER_EMAIL!,
	tester_seeker_password: process.env.TESTER_SEEKER_PASSWORD!,
	tester_seeker_phone: process.env.TESTER_SEEKER_PHONE,
	redis_user: process.env.REDIS_USER!,
	redis_password: process.env.REDIS_PASSWORD!,
	redis_host: process.env.REDIS_HOST!,
	redis_port: process.env.REDIS_PORT!,
	smtp_user: process.env.SMTP_USER!,
	smtp_password: process.env.SMTP_PASSWORD!,
	email_sender: process.env.EMAIL_SENDER!,
	cloudinary_cloud_name: process.env.CLOUDINARY_CLOUD_NAME!,
	cloudinary_api_key: process.env.CLOUDINARY_API_KEY!,
	cloudinary_api_secret: process.env.CLOUDINARY_API_SECRET!,
	stripe_secret_key: process.env.STRIPE_SECRET_KEY!,
	stripe_webhook_secret: process.env.STRIPE_WEBHOOK_SECRET!,
	stripe_success_url: process.env.STRIPE_SUCCESS_URL!,
	stripe_cancel_url: process.env.STRIPE_CANCEL_URL!,
};
