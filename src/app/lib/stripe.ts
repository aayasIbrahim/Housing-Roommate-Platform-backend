import Stripe from "stripe";
import config from "../config";

let stripeClient: Stripe | undefined;

/**
 * Lazily creates the Stripe client. Constructing Stripe at import time
 * throws when STRIPE_SECRET_KEY is missing, which would stop the whole
 * API from booting just because payments are not configured — so the
 * client is only created when a payment route actually needs it.
 */
export const getStripe = (): Stripe => {
	if (!config.stripe_secret_key) {
		throw new Error("Stripe is not configured: STRIPE_SECRET_KEY is missing");
	}

	stripeClient ??= new Stripe(config.stripe_secret_key);

	return stripeClient;
};
