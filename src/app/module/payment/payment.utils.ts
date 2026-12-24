import httpStatus from "http-status";
import type Stripe from "stripe";
import type { PaymentPurpose } from "../../../generated/prisma/enums";
import config from "../../config";
import { getStripe } from "../../lib/stripe";
import type { IQuery } from "../../interfaces";
import { AppError } from "../../utils/AppError";
import { getPagination } from "../../utils/pagination";

const paymentUserSelect = {
	id: true,
	email: true,
	firstName: true,
	lastName: true,
	imageUrl: true,
	role: true,
} as const;

export const paymentInclude = {
	payer: { select: paymentUserSelect },
	owner: { select: paymentUserSelect },
	booking: {
		select: {
			id: true,
			status: true,
			moveInDate: true,
			moveOutDate: true,
			rentAmount: true,
			securityDeposit: true,
			currency: true,
			property: {
				select: {
					id: true,
					title: true,
					city: true,
					status: true,
					images: {
						orderBy: [
							{ isPrimary: "desc" as const },
							{ sortOrder: "asc" as const },
						],
						take: 1,
					},
				},
			},
		},
	},
	refunds: {
		orderBy: { createdAt: "desc" as const },
	},
};

export const paginatePayments = (query: IQuery) =>
	getPagination({
		query,
		allowedSortFields: ["createdAt", "updatedAt", "amount", "paidAt"],
		defaultSortBy: "createdAt",
		defaultLimit: 10,
		maxLimit: 100,
	});

export const purposeLabel: Record<PaymentPurpose, string> = {
	BOOKING: "Booking payment",
	RENT: "Rent payment",
	SECURITY_DEPOSIT: "Security deposit",
	PLATFORM_FEE: "Platform fee",
};

/** Converts a Decimal/number amount to integer cents for Stripe. */
export const toCents = (value: number | { toString(): string }): number =>
	Math.round(Number(value.toString()) * 100);

export const centsToAmount = (cents: number): number => cents / 100;

/**
 * Returns the Stripe client, or a 503 when payments are not configured,
 * so a missing STRIPE_SECRET_KEY fails only payment routes — the rest
 * of the API keeps working.
 */
export const getStripeClient = (): Stripe => {
	if (!config.stripe_secret_key) {
		throw new AppError(
			httpStatus.SERVICE_UNAVAILABLE,
			"Payments are not configured. Please contact support.",
		);
	}

	try {
		return getStripe();
	} catch {
		throw new AppError(
			httpStatus.SERVICE_UNAVAILABLE,
			"Payments are not configured. Please contact support.",
		);
	}
};

/** Appends query params to a configured URL that may already have a query string. */
export const appendQueryParams = (
	url: string,
	params: Record<string, string>,
): string => {
	const separator = url.includes("?") ? "&" : "?";
	const query = Object.entries(params)
		.map(([key, value]) => `${key}=${value}`)
		.join("&");

	return `${url}${separator}${query}`;
};

/** Stripe ids arrive as either a plain id string or an expanded object. */
export const entityId = (
	value: string | { id: string } | null | undefined,
): string | undefined => {
	if (!value) return undefined;
	return typeof value === "string" ? value : value.id;
};
