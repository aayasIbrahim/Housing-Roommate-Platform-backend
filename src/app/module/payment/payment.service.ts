import httpStatus from "http-status";
import type Stripe from "stripe";
import {
	AdminAuditType,
	BookingStatus,
	NotificationType,
	PaymentPurpose,
	PaymentStatus,
	RefundStatus,
	Role,
} from "../../../generated/prisma/enums";
import type { Prisma } from "../../../generated/prisma/client";
import config from "../../config";
import type { IQuery } from "../../interfaces";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import { acquireTxLocks } from "../../utils/dbLock";
import { buildPaginationMeta } from "../../utils/pagination";
import {
	assertEnumFilter,
	assertUuidFilter,
	isUuid,
	parseAmountFilter,
	parseDateFilter,
} from "../../utils/queryFilters";
import type {
	CreatePaymentPayload,
	CreateRefundPayload,
	Requester,
} from "./payment.interface";
import {
	appendQueryParams,
	centsToAmount,
	entityId,
	getStripeClient,
	paginatePayments,
	paymentInclude,
	purposeLabel,
	toCents,
} from "./payment.utils";

const paymentCoreSelect = {
	id: true,
	bookingId: true,
	payerId: true,
	ownerId: true,
	purpose: true,
	status: true,
	amount: true,
	currency: true,
	stripePaymentIntentId: true,
	stripeCheckoutSessionId: true,
	booking: {
		select: {
			property: { select: { title: true } },
		},
	},
} satisfies Prisma.PaymentSelect;

type PaymentCore = Prisma.PaymentGetPayload<{
	select: typeof paymentCoreSelect;
}>;

const PAID_STATUSES: readonly PaymentStatus[] = [
	PaymentStatus.SUCCEEDED,
	PaymentStatus.PARTIALLY_REFUNDED,
	PaymentStatus.REFUNDED,
];

const getPaymentOrThrow = async (id: string) => {
	const payment = await prisma.payment.findUnique({
		where: { id },
		select: paymentCoreSelect,
	});

	if (!payment) {
		throw new AppError(httpStatus.NOT_FOUND, "Payment not found");
	}

	return payment;
};

const getPaymentWithInclude = async (id: string) =>
	prisma.payment.findUniqueOrThrow({
		where: { id },
		include: paymentInclude,
	});

const formatAmount = (payment: {
	amount: { toString(): string };
	currency: string;
}) => `${payment.currency} ${(toCents(payment.amount) / 100).toFixed(2)}`;

const paymentNotificationData = (payment: PaymentCore) => ({
	paymentId: payment.id,
	bookingId: payment.bookingId,
	purpose: payment.purpose,
	status: payment.status,
	amount: centsToAmount(toCents(payment.amount)),
	currency: payment.currency,
});

const assertStripeConfigured = () => {
	if (
		!config.stripe_secret_key ||
		!config.stripe_success_url ||
		!config.stripe_cancel_url
	) {
		throw new AppError(
			httpStatus.SERVICE_UNAVAILABLE,
			"Payments are not configured. Please contact support.",
		);
	}
};

/** Fetches the hosted checkout URL for an existing session (idempotent replay). */
const fetchCheckoutSessionUrl = async (
	sessionId: string | null,
): Promise<string | null> => {
	if (!sessionId) return null;

	try {
		const session =
			await getStripeClient().checkout.sessions.retrieve(sessionId);
		return session.url ?? null;
	} catch {
		return null;
	}
};

const requirePayloadAmount = (payload: CreatePaymentPayload) => {
	if (payload.amount === undefined) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"amount is required for this payment",
		);
	}
	return payload.amount;
};

/** A seeker pays for their APPROVED/COMPLETED booking. Owner, amount and
 * currency come from the booking snapshot, not from the client. */
const createPayment = async (
	payerId: string,
	payload: CreatePaymentPayload,
) => {
	assertStripeConfigured();

	const replayExisting = async (existing: {
		id: string;
		status: PaymentStatus;
		stripeCheckoutSessionId: string | null;
	}) => ({
		payment: await getPaymentWithInclude(existing.id),
		checkoutUrl:
			existing.status === PaymentStatus.PENDING ||
			existing.status === PaymentStatus.PROCESSING
				? await fetchCheckoutSessionUrl(existing.stripeCheckoutSessionId)
				: null,
		sessionId: existing.stripeCheckoutSessionId,
	});

	// Idempotency-Key replay: return the payment created by the first call
	// instead of creating a second charge for the same intent.
	if (payload.idempotencyKey) {
		const existing = await prisma.payment.findUnique({
			where: { idempotencyKey: payload.idempotencyKey },
			select: {
				id: true,
				payerId: true,
				status: true,
				stripeCheckoutSessionId: true,
			},
		});

		if (existing) {
			if (existing.payerId !== payerId) {
				throw new AppError(
					httpStatus.CONFLICT,
					"This idempotencyKey has already been used for another payment",
				);
			}

			return replayExisting(existing);
		}
	}

	let bookingId: string | null = null;
	let ownerId: string;
	let amount: number;
	let currency: string;
	let productName: string;

	if (payload.bookingId) {
		const booking = await prisma.booking.findUnique({
			where: { id: payload.bookingId },
			select: {
				id: true,
				seekerId: true,
				ownerId: true,
				status: true,
				rentAmount: true,
				securityDeposit: true,
				currency: true,
				property: { select: { title: true } },
			},
		});

		if (!booking) {
			throw new AppError(httpStatus.NOT_FOUND, "Booking not found");
		}

		if (booking.seekerId !== payerId) {
			throw new AppError(
				httpStatus.FORBIDDEN,
				"You can only pay for your own bookings",
			);
		}

		if (
			booking.status !== BookingStatus.APPROVED &&
			booking.status !== BookingStatus.COMPLETED
		) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				`Payment can only be made for an approved booking. Current status: ${booking.status}`,
			);
		}

		bookingId = booking.id;
		ownerId = booking.ownerId;
		currency = booking.currency;

		if (payload.purpose === PaymentPurpose.SECURITY_DEPOSIT) {
			if (!booking.securityDeposit || toCents(booking.securityDeposit) <= 0) {
				throw new AppError(
					httpStatus.BAD_REQUEST,
					"This booking has no security deposit to pay",
				);
			}
			amount = Number(booking.securityDeposit.toString());
		} else if (payload.purpose === PaymentPurpose.PLATFORM_FEE) {
			// Server-side fee: PLATFORM_FEE_PERCENT of the booking rent.
			// The client must never dictate this amount.
			const rentCents = toCents(booking.rentAmount);
			amount = centsToAmount(
				Math.round((rentCents * config.platform_fee_percent) / 100),
			);
			if (amount <= 0) {
				throw new AppError(
					httpStatus.BAD_REQUEST,
					"Platform fee is not configured for this booking (PLATFORM_FEE_PERCENT must be greater than 0)",
				);
			}
		} else {
			// BOOKING / RENT — one payment covers one rental period amount.
			amount = Number(booking.rentAmount.toString());
		}

		productName = `${booking.property.title} — ${purposeLabel[payload.purpose]}`;

		// One successful payment per booking+purpose (rent is recurring,
		// so a paid rent does not block the next period's payment).
		const succeeded = await prisma.payment.findFirst({
			where: {
				bookingId: booking.id,
				purpose: payload.purpose,
				status: PaymentStatus.SUCCEEDED,
			},
			select: { id: true },
		});

		if (succeeded && payload.purpose !== PaymentPurpose.RENT) {
			throw new AppError(
				httpStatus.CONFLICT,
				`This booking has already been paid for (${purposeLabel[payload.purpose]})`,
			);
		}

		// Double-click / retry while a checkout is still open: hand back
		// the in-flight payment instead of opening a second session.
		const pending = await prisma.payment.findFirst({
			where: {
				bookingId: booking.id,
				purpose: payload.purpose,
				payerId,
				status: {
					in: [PaymentStatus.PENDING, PaymentStatus.PROCESSING],
				},
			},
			orderBy: { createdAt: "desc" },
			select: {
				id: true,
				status: true,
				stripeCheckoutSessionId: true,
			},
		});

		if (pending) {
			return replayExisting(pending);
		}
	} else {
		// Standalone PLATFORM_FEE — validation guarantees ownerId, amount
		// and currency are present.
		if (!payload.ownerId) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"ownerId is required for this payment",
			);
		}

		if (payload.ownerId === payerId) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"You cannot make a payment to yourself",
			);
		}

		const owner = await prisma.user.findUnique({
			where: { id: payload.ownerId },
			select: { id: true },
		});

		if (!owner) {
			throw new AppError(httpStatus.NOT_FOUND, "Payment recipient not found");
		}

		ownerId = payload.ownerId;
		amount = requirePayloadAmount(payload);
		currency = payload.currency ?? "";
		if (!currency) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"currency is required for this payment",
			);
		}
		productName = purposeLabel[payload.purpose];
	}

	currency = currency.toUpperCase();
	const amountCents = toCents(amount);
	if (amountCents <= 0) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"Payment amount must be greater than 0",
		);
	}

	// Platform cut recorded on every payment (admin revenue). A dedicated
	// PLATFORM_FEE payment is 100% fee; rent/booking payments carry the
	// configured percent cut; security deposits and standalone flows
	// record the full amount only for PLATFORM_FEE.
	const platformFeeCents =
		payload.purpose === PaymentPurpose.PLATFORM_FEE
			? amountCents
			: bookingId &&
					(payload.purpose === PaymentPurpose.RENT ||
						payload.purpose === PaymentPurpose.BOOKING)
				? Math.round((amountCents * config.platform_fee_percent) / 100)
				: 0;

	let payment: { id: string };
	try {
		payment = await prisma.payment.create({
			data: {
				bookingId,
				payerId,
				ownerId,
				purpose: payload.purpose,
				status: PaymentStatus.PENDING,
				amount,
				platformFee: centsToAmount(platformFeeCents),
				currency,
				idempotencyKey: payload.idempotencyKey || undefined,
				metadata: {
					purpose: payload.purpose,
					platformFeePercent: config.platform_fee_percent,
					...(bookingId ? { bookingId } : {}),
				},
			},
			select: { id: true },
		});
	} catch (error) {
		// Concurrent retry with the same idempotencyKey hit the unique
		// constraint — return the winner's payment.
		if (
			payload.idempotencyKey &&
			(error as { code?: string }).code === "P2002"
		) {
			const existing = await prisma.payment.findUnique({
				where: { idempotencyKey: payload.idempotencyKey },
				select: {
					id: true,
					payerId: true,
					status: true,
					stripeCheckoutSessionId: true,
				},
			});

			if (existing && existing.payerId === payerId) {
				return replayExisting(existing);
			}
		}
		throw error;
	}

	const payer = await prisma.user.findUnique({
		where: { id: payerId },
		select: { email: true },
	});

	const stripe = getStripeClient();
	const stripeMetadata = {
		paymentId: payment.id,
		purpose: payload.purpose,
		...(bookingId ? { bookingId } : {}),
	};

	let session: Stripe.Checkout.Session;
	try {
		session = await stripe.checkout.sessions.create(
			{
				mode: "payment",
				client_reference_id: payment.id,
				...(payer?.email ? { customer_email: payer.email } : {}),
				success_url: appendQueryParams(config.stripe_success_url, {
					session_id: "{CHECKOUT_SESSION_ID}",
					payment_id: payment.id,
				}),
				cancel_url: appendQueryParams(config.stripe_cancel_url, {
					payment_id: payment.id,
				}),
				line_items: [
					{
						quantity: 1,
						price_data: {
							currency: currency.toLowerCase(),
							unit_amount: amountCents,
							product_data: { name: productName },
						},
					},
				],
				metadata: stripeMetadata,
				payment_intent_data: { metadata: stripeMetadata },
			},
			// Stable per-payment key: a retried create reuses the same session.
			{ idempotencyKey: `payment:${payment.id}` },
		);
	} catch (error) {
		const failureMessage =
			error instanceof Error
				? error.message
				: "Stripe checkout creation failed";
		const failureCode = (error as { code?: string }).code ?? "stripe_error";

		await prisma.payment
			.update({
				where: { id: payment.id },
				data: {
					status: PaymentStatus.FAILED,
					failureCode,
					failureMessage,
				},
			})
			.catch(() => undefined);

		throw new AppError(
			httpStatus.BAD_GATEWAY,
			"Failed to initiate payment with Stripe. Please try again.",
		);
	}

	await prisma.payment.update({
		where: { id: payment.id },
		data: { stripeCheckoutSessionId: session.id },
	});

	return {
		payment: await getPaymentWithInclude(payment.id),
		checkoutUrl: session.url,
		sessionId: session.id,
	};
};

/** Common filters for the my / received / admin payment lists. */
const buildPaymentWhere = (query: IQuery, base: Prisma.PaymentWhereInput) => {
	const conditions: Prisma.PaymentWhereInput[] = [base];

	assertEnumFilter(query.status, Object.values(PaymentStatus), "status");
	if (query.status) {
		conditions.push({ status: query.status as PaymentStatus });
	}

	assertEnumFilter(query.purpose, Object.values(PaymentPurpose), "purpose");
	if (query.purpose) {
		conditions.push({ purpose: query.purpose as PaymentPurpose });
	}

	assertUuidFilter(query.bookingId, "bookingId");
	if (query.bookingId) {
		conditions.push({ bookingId: String(query.bookingId) });
	}

	if (query.currency) {
		const currency = String(query.currency).toUpperCase();
		if (!/^[A-Z]{3}$/.test(currency)) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"currency filter must be a 3-letter code",
			);
		}
		conditions.push({ currency });
	}

	const amountMin = parseAmountFilter(query.amountMin, "amountMin");
	const amountMax = parseAmountFilter(query.amountMax, "amountMax");
	if (
		amountMin !== undefined &&
		amountMax !== undefined &&
		amountMin > amountMax
	) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"amountMin cannot be greater than amountMax",
		);
	}
	if (amountMin !== undefined) {
		conditions.push({ amount: { gte: amountMin } });
	}
	if (amountMax !== undefined) {
		conditions.push({ amount: { lte: amountMax } });
	}

	const createdFrom = parseDateFilter(query.createdFrom, "createdFrom");
	if (createdFrom) {
		conditions.push({ createdAt: { gte: createdFrom } });
	}

	const createdTo = parseDateFilter(query.createdTo, "createdTo");
	if (createdTo) {
		conditions.push({ createdAt: { lte: createdTo } });
	}

	if (createdFrom && createdTo && createdFrom > createdTo) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"createdFrom cannot be greater than createdTo",
		);
	}

	if (query.searchTerm) {
		const term = String(query.searchTerm);
		conditions.push({
			OR: [
				{ payer: { email: { contains: term, mode: "insensitive" } } },
				{ payer: { firstName: { contains: term, mode: "insensitive" } } },
				{ payer: { lastName: { contains: term, mode: "insensitive" } } },
				{ owner: { email: { contains: term, mode: "insensitive" } } },
				{ owner: { firstName: { contains: term, mode: "insensitive" } } },
				{ owner: { lastName: { contains: term, mode: "insensitive" } } },
				{
					booking: {
						property: { title: { contains: term, mode: "insensitive" } },
					},
				},
				{
					booking: {
						property: { city: { contains: term, mode: "insensitive" } },
					},
				},
				{ stripePaymentIntentId: { contains: term } },
				{ stripeCheckoutSessionId: { contains: term } },
			],
		});
	}

	return { AND: conditions } satisfies Prisma.PaymentWhereInput;
};

const listPayments = async (query: IQuery, base: Prisma.PaymentWhereInput) => {
	const { page, limit, skip, sortBy, sortOrder } = paginatePayments(query);
	const where = buildPaymentWhere(query, base);

	const [total, payments] = await Promise.all([
		prisma.payment.count({ where }),
		prisma.payment.findMany({
			where,
			include: paymentInclude,
			skip,
			take: limit,
			orderBy: { [sortBy]: sortOrder },
		}),
	]);

	return {
		data: payments,
		meta: buildPaginationMeta(page, limit, total),
	};
};

/** Payments made by the seeker (payer side). */
const getMyPayments = async (payerId: string, query: IQuery) =>
	listPayments(query, { payerId });

/** Payments received for the owner's properties/listings (payee side). */
const getReceivedPayments = async (ownerId: string, query: IQuery) =>
	listPayments(query, { ownerId });

/** ADMIN sees every payment, optionally filtered by payer/owner. */
const getAllPayments = async (query: IQuery) => {
	assertUuidFilter(query.payerId, "payerId");
	assertUuidFilter(query.ownerId, "ownerId");

	return listPayments(query, {
		...(query.payerId ? { payerId: String(query.payerId) } : {}),
		...(query.ownerId ? { ownerId: String(query.ownerId) } : {}),
	});
};

const getPaymentById = async (requester: Requester, id: string) => {
	const payment = await prisma.payment.findUnique({
		where: { id },
		include: paymentInclude,
	});

	if (!payment) {
		throw new AppError(httpStatus.NOT_FOUND, "Payment not found");
	}

	const isParty =
		payment.payerId === requester.userId ||
		payment.ownerId === requester.userId;

	if (!isParty && requester.role !== Role.ADMIN) {
		throw new AppError(
			httpStatus.FORBIDDEN,
			"You don't have permission to access this payment",
		);
	}

	return payment;
};

const mapStripeRefundStatus = (
	status: Stripe.Refund["status"],
): RefundStatus => {
	if (status === "succeeded") return RefundStatus.SUCCEEDED;
	if (status === "failed" || status === "canceled") {
		return RefundStatus.FAILED;
	}
	return RefundStatus.PENDING;
};

/** Recomputes a payment's refund status from its succeeded refunds. */
const syncPaymentRefundStatus = async (
	tx: Prisma.TransactionClient,
	paymentId: string,
) => {
	const payment = await tx.payment.findUniqueOrThrow({
		where: { id: paymentId },
		select: paymentCoreSelect,
	});

	const refunds = await tx.refund.findMany({
		where: { paymentId, status: RefundStatus.SUCCEEDED },
		select: { amount: true },
	});
	const refundedCents = refunds.reduce(
		(sum, refund) => sum + toCents(refund.amount),
		0,
	);

	if (refundedCents === 0) {
		return { changed: false, payment };
	}

	const nextStatus =
		refundedCents >= toCents(payment.amount)
			? PaymentStatus.REFUNDED
			: PaymentStatus.PARTIALLY_REFUNDED;

	if (nextStatus === payment.status) {
		return { changed: false, payment };
	}

	const updated = await tx.payment.update({
		where: { id: paymentId },
		data: { status: nextStatus },
		select: paymentCoreSelect,
	});

	return { changed: true, payment: updated };
};

/** Owner (payee) or ADMIN refunds a succeeded payment, fully or partially. */
const createRefund = async (
	requester: Requester,
	paymentId: string,
	payload: CreateRefundPayload,
	ipAddress?: string,
) => {
	const payment = await getPaymentOrThrow(paymentId);

	const isAdmin = requester.role === Role.ADMIN;
	const isOwner = payment.ownerId === requester.userId;

	if (!isAdmin && !isOwner) {
		throw new AppError(
			httpStatus.FORBIDDEN,
			"Only the payment owner or an admin can refund this payment",
		);
	}

	if (
		payment.status !== PaymentStatus.SUCCEEDED &&
		payment.status !== PaymentStatus.PARTIALLY_REFUNDED
	) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`Only a successful payment can be refunded. Current status: ${payment.status}`,
		);
	}

	if (!payment.stripePaymentIntentId) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"This payment has no Stripe PaymentIntent to refund",
		);
	}

	assertStripeConfigured();

	// Reserve inside a per-payment lock so two concurrent refunds cannot
	// both read the same refundable balance and overrun the total.
	// The PENDING row is committed before calling Stripe, so a second
	// request sees it as reserved even while the first is in flight.
	const { refund, amountCents } = await prisma.$transaction(async (tx) => {
		await acquireTxLocks(tx, [`refund-payment:${payment.id}`]);

		const fresh = await tx.payment.findUniqueOrThrow({
			where: { id: payment.id },
			select: paymentCoreSelect,
		});
		if (
			fresh.status !== PaymentStatus.SUCCEEDED &&
			fresh.status !== PaymentStatus.PARTIALLY_REFUNDED
		) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				`Only a successful payment can be refunded. Current status: ${fresh.status}`,
			);
		}

		const reservedRefunds = await tx.refund.findMany({
			where: {
				paymentId: payment.id,
				status: { in: [RefundStatus.PENDING, RefundStatus.SUCCEEDED] },
			},
			select: { amount: true },
		});
		const reservedCents = reservedRefunds.reduce(
			(sum, r) => sum + toCents(r.amount),
			0,
		);
		const refundableCents = toCents(fresh.amount) - reservedCents;
		const cents =
			payload.amount === undefined ? refundableCents : toCents(payload.amount);

		if (cents <= 0 || cents > refundableCents) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				`Refund amount must be greater than 0 and no more than the refundable ${formatAmount({ amount: centsToAmount(refundableCents), currency: fresh.currency })}`,
			);
		}

		const created = await tx.refund.create({
			data: {
				paymentId: payment.id,
				status: RefundStatus.PENDING,
				amount: centsToAmount(cents),
				reason: payload.reason || undefined,
			},
			select: { id: true },
		});

		return { refund: created, amountCents: cents };
	});

	let stripeRefund: Stripe.Refund;
	try {
		stripeRefund = await getStripeClient().refunds.create(
			{
				payment_intent: payment.stripePaymentIntentId,
				amount: amountCents,
				metadata: {
					paymentId: payment.id,
					refundId: refund.id,
					...(payment.bookingId ? { bookingId: payment.bookingId } : {}),
					...(payload.reason ? { reason: payload.reason } : {}),
				},
			},
			{ idempotencyKey: `refund:${refund.id}` },
		);
	} catch (error) {
		const failureReason =
			error instanceof Error ? error.message : "Stripe refund failed";

		await prisma.refund
			.update({
				where: { id: refund.id },
				data: { status: RefundStatus.FAILED, failureReason },
			})
			.catch(() => undefined);

		throw new AppError(
			httpStatus.BAD_GATEWAY,
			"Failed to initiate refund with Stripe. Please try again.",
		);
	}

	const refundStatus = mapStripeRefundStatus(stripeRefund.status);
	const isProcessed = refundStatus === RefundStatus.SUCCEEDED;
	const refundAmountLabel = formatAmount({
		amount: centsToAmount(amountCents),
		currency: payment.currency,
	});

	await prisma.$transaction(async (tx) => {
		await tx.refund.update({
			where: { id: refund.id },
			data: {
				stripeRefundId: stripeRefund.id,
				status: refundStatus,
				processedAt: isProcessed ? new Date() : undefined,
				failureReason:
					refundStatus === RefundStatus.FAILED
						? (stripeRefund.failure_reason ?? "Refund failed")
						: undefined,
			},
		});

		const { payment: updatedPayment } = await syncPaymentRefundStatus(
			tx,
			payment.id,
		);

		const parties = [
			{
				userId: payment.payerId,
				title: isProcessed ? "Refund processed" : "Refund initiated",
				body: `A refund of ${refundAmountLabel} for your ${purposeLabel[payment.purpose].toLowerCase()}${payment.booking?.property ? ` (${payment.booking.property.title})` : ""} has been ${isProcessed ? "processed" : "initiated"}.`,
			},
			{
				userId: payment.ownerId,
				title: isProcessed ? "Refund processed" : "Refund initiated",
				body: `A refund of ${refundAmountLabel} was ${isProcessed ? "processed" : "initiated"} for a payment you received.`,
			},
		];

		await tx.notification.createMany({
			data: parties
				.filter(
					(party, index, all) =>
						index === all.findIndex((p) => p.userId === party.userId),
				)
				.map((party) => ({
					userId: party.userId,
					type: NotificationType.REFUND,
					title: party.title,
					body: party.body,
					data: {
						...paymentNotificationData(updatedPayment),
						refundId: refund.id,
						refundAmount: centsToAmount(amountCents),
					},
				})),
		});

		if (isAdmin) {
			await tx.adminAuditLog.create({
				data: {
					actorId: requester.userId,
					action: "REFUND_CREATED",
					targetType: AdminAuditType.REFUND,
					targetId: refund.id,
					details: {
						paymentId: payment.id,
						payerId: payment.payerId,
						ownerId: payment.ownerId,
						bookingId: payment.bookingId,
						amount: centsToAmount(amountCents),
						currency: payment.currency,
						reason: payload.reason ?? null,
						stripeRefundId: stripeRefund.id,
					},
					ipAddress,
				},
			});
		}
	});

	return prisma.refund.findUniqueOrThrow({
		where: { id: refund.id },
		include: {
			payment: {
				select: {
					id: true,
					status: true,
					amount: true,
					currency: true,
					purpose: true,
					payerId: true,
					ownerId: true,
					bookingId: true,
				},
			},
		},
	});
};

/** ADMIN cancels a checkout that has not been paid yet (PENDING/PROCESSING).
 * Paid payments are handled via refund instead — Stripe stays the source of
 * truth for succeeded/failed payments. Audited; the payer is notified. */
const adminCancelPayment = async (
	adminId: string,
	paymentId: string,
	ipAddress?: string,
) => {
	const payment = await getPaymentOrThrow(paymentId);

	if (
		payment.status !== PaymentStatus.PENDING &&
		payment.status !== PaymentStatus.PROCESSING
	) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`Only a pending or processing payment can be cancelled by admin. Current status: ${payment.status}`,
		);
	}

	await prisma.$transaction(async (tx) => {
		await acquireTxLocks(tx, [`payment-webhook:${payment.id}`]);

		const result = await tx.payment.updateMany({
			where: {
				id: payment.id,
				status: {
					in: [PaymentStatus.PENDING, PaymentStatus.PROCESSING],
				},
			},
			data: { status: PaymentStatus.CANCELLED },
		});
		if (result.count === 0) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"This payment can no longer be cancelled",
			);
		}

		await tx.adminAuditLog.create({
			data: {
				actorId: adminId,
				action: "PAYMENT_CANCELLED",
				targetType: AdminAuditType.PAYMENT,
				targetId: payment.id,
				details: {
					payerId: payment.payerId,
					ownerId: payment.ownerId,
					bookingId: payment.bookingId,
					purpose: payment.purpose,
					previousStatus: payment.status,
					amount: centsToAmount(toCents(payment.amount)),
					currency: payment.currency,
					stripeCheckoutSessionId: payment.stripeCheckoutSessionId ?? null,
				},
				ipAddress,
			},
		});

		await tx.notification.create({
			data: {
				userId: payment.payerId,
				type: NotificationType.PAYMENT,
				title: "Payment cancelled by admin",
				body: `Your payment of ${formatAmount(payment)} for ${purposeLabel[payment.purpose].toLowerCase()} was cancelled by an admin. Please contact support if this was a mistake.`,
				data: {
					...paymentNotificationData(payment),
					status: PaymentStatus.CANCELLED,
				},
			},
		});
	});

	return getPaymentWithInclude(payment.id);
};

/* ------------------------------------------------------------------ */
/* Stripe webhook                                                      */
/* ------------------------------------------------------------------ */

const findPaymentForCheckoutSession = async (
	session: Stripe.Checkout.Session,
): Promise<PaymentCore | null> => {
	const bySession = await prisma.payment.findUnique({
		where: { stripeCheckoutSessionId: session.id },
		select: paymentCoreSelect,
	});
	if (bySession) return bySession;

	const paymentId = session.metadata?.paymentId ?? session.client_reference_id;
	if (paymentId && isUuid(paymentId)) {
		return prisma.payment.findUnique({
			where: { id: paymentId },
			select: paymentCoreSelect,
		});
	}

	return null;
};

const findPaymentForPaymentIntent = async (
	paymentIntentId: string,
	metadataPaymentId?: string | null,
): Promise<PaymentCore | null> => {
	const byPaymentIntent = await prisma.payment.findUnique({
		where: { stripePaymentIntentId: paymentIntentId },
		select: paymentCoreSelect,
	});
	if (byPaymentIntent) return byPaymentIntent;

	if (metadataPaymentId && isUuid(metadataPaymentId)) {
		return prisma.payment.findUnique({
			where: { id: metadataPaymentId },
			select: paymentCoreSelect,
		});
	}

	return null;
};

const notifyParties = async (
	tx: Prisma.TransactionClient,
	payment: PaymentCore,
	events: { userId: string; title: string; body: string }[],
	type: NotificationType,
) => {
	const unique = events.filter(
		(event, index, all) =>
			all.findIndex((e) => e.userId === event.userId) === index,
	);

	if (unique.length === 0) return;

	await tx.notification.createMany({
		data: unique.map((event) => ({
			userId: event.userId,
			type,
			title: event.title,
			body: event.body,
			data: paymentNotificationData(payment),
		})),
	});
};

const markPaymentSucceeded = async (
	payment: PaymentCore,
	stripePaymentIntentId?: string,
) => {
	if (PAID_STATUSES.includes(payment.status)) {
		// Already recorded — just backfill the PaymentIntent id if missing.
		if (stripePaymentIntentId && !payment.stripePaymentIntentId) {
			await prisma.payment.update({
				where: { id: payment.id },
				data: { stripePaymentIntentId },
			});
		}
		return;
	}

	const amountLabel = formatAmount(payment);
	const propertyTitle = payment.booking?.property.title;

	await prisma.$transaction(async (tx) => {
		await acquireTxLocks(tx, [`payment-webhook:${payment.id}`]);

		// Atomic transition: only the first concurrent delivery wins; the
		// loser sees count 0 and must not notify again.
		const result = await tx.payment.updateMany({
			where: {
				id: payment.id,
				status: { notIn: [...PAID_STATUSES] },
			},
			data: {
				status: PaymentStatus.SUCCEEDED,
				paidAt: new Date(),
				stripePaymentIntentId:
					stripePaymentIntentId ?? payment.stripePaymentIntentId ?? undefined,
				failureCode: null,
				failureMessage: null,
			},
		});
		if (result.count === 0) return;

		const updated = await tx.payment.findUniqueOrThrow({
			where: { id: payment.id },
			select: paymentCoreSelect,
		});

		await notifyParties(
			tx,
			updated,
			[
				{
					userId: payment.payerId,
					title: "Payment successful",
					body: `Your payment of ${amountLabel} for ${purposeLabel[payment.purpose].toLowerCase()}${propertyTitle ? ` (${propertyTitle})` : ""} was successful.`,
				},
				{
					userId: payment.ownerId,
					title: "Payment received",
					body: `You received a payment of ${amountLabel} for ${purposeLabel[payment.purpose].toLowerCase()}${propertyTitle ? ` (${propertyTitle})` : ""}.`,
				},
			],
			NotificationType.PAYMENT,
		);
	});
};

const markPaymentProcessing = async (payment: PaymentCore) => {
	if (
		PAID_STATUSES.includes(payment.status) ||
		payment.status === PaymentStatus.PROCESSING
	) {
		return;
	}

	await prisma.payment.update({
		where: { id: payment.id },
		data: { status: PaymentStatus.PROCESSING },
	});
};

const markPaymentFailed = async (
	payment: PaymentCore,
	failureCode: string,
	failureMessage: string,
) => {
	if (PAID_STATUSES.includes(payment.status)) return;

	const wasFailed = payment.status === PaymentStatus.FAILED;

	await prisma.$transaction(async (tx) => {
		await acquireTxLocks(tx, [`payment-webhook:${payment.id}`]);

		const fresh = await tx.payment.findUniqueOrThrow({
			where: { id: payment.id },
			select: { status: true },
		});
		if (PAID_STATUSES.includes(fresh.status)) return;
		const alreadyFailed = fresh.status === PaymentStatus.FAILED;

		const result = await tx.payment.updateMany({
			where: {
				id: payment.id,
				status: { notIn: [...PAID_STATUSES] },
			},
			data: {
				status: PaymentStatus.FAILED,
				failureCode,
				failureMessage,
			},
		});
		if (result.count === 0 || alreadyFailed || wasFailed) return;

		const updated = await tx.payment.findUniqueOrThrow({
			where: { id: payment.id },
			select: paymentCoreSelect,
		});

		await notifyParties(
			tx,
			updated,
			[
				{
					userId: payment.payerId,
					title: "Payment failed",
					body: `Your payment of ${formatAmount(payment)} for ${purposeLabel[payment.purpose].toLowerCase()} failed. Please try again.${failureMessage ? ` Reason: ${failureMessage}` : ""}`,
				},
			],
			NotificationType.PAYMENT,
		);
	});
};

const markPaymentCancelled = async (payment: PaymentCore) => {
	if (
		PAID_STATUSES.includes(payment.status) ||
		payment.status === PaymentStatus.CANCELLED
	) {
		return;
	}

	await prisma.payment.update({
		where: { id: payment.id },
		data: { status: PaymentStatus.CANCELLED },
	});
};

/** charge.refunded carries the cumulative refunded total for the charge. */
const handleChargeRefunded = async (charge: Stripe.Charge) => {
	const paymentIntentId = entityId(charge.payment_intent);
	if (!paymentIntentId || charge.amount_refunded <= 0) return;

	const payment = await findPaymentForPaymentIntent(
		paymentIntentId,
		charge.metadata?.paymentId,
	);
	if (!payment) return;

	const nextStatus =
		charge.amount_refunded >= toCents(payment.amount)
			? PaymentStatus.REFUNDED
			: PaymentStatus.PARTIALLY_REFUNDED;

	await prisma.$transaction(async (tx) => {
		// Keep any dashboard/API refund rows for this charge in sync.
		for (const stripeRefund of charge.refunds?.data ?? []) {
			const refundStatus = mapStripeRefundStatus(stripeRefund.status);
			await tx.refund.updateMany({
				where: { stripeRefundId: stripeRefund.id },
				data: {
					status: refundStatus,
					processedAt:
						refundStatus === RefundStatus.SUCCEEDED ? new Date() : undefined,
				},
			});
		}

		if (nextStatus === payment.status) return;

		const updated = await tx.payment.update({
			where: { id: payment.id },
			data: { status: nextStatus },
			select: paymentCoreSelect,
		});

		const isFull = nextStatus === PaymentStatus.REFUNDED;
		await notifyParties(
			tx,
			updated,
			[
				{
					userId: payment.payerId,
					title: isFull ? "Payment refunded" : "Partial refund processed",
					body: isFull
						? `Your payment of ${formatAmount(payment)} has been fully refunded.`
						: `A partial refund was processed for your payment of ${formatAmount(payment)}.`,
				},
				{
					userId: payment.ownerId,
					title: isFull ? "Payment refunded" : "Partial refund processed",
					body: isFull
						? `A payment you received (${formatAmount(payment)}) has been fully refunded.`
						: `A partial refund was processed for a payment you received (${formatAmount(payment)}).`,
				},
			],
			NotificationType.REFUND,
		);
	});
};

/** refund.* events update our Refund row, then the payment status follows. */
const handleRefundEvent = async (stripeRefund: Stripe.Refund) => {
	const refund = await prisma.refund.findUnique({
		where: { stripeRefundId: stripeRefund.id },
		select: { id: true, paymentId: true, status: true },
	});
	if (!refund) return;

	const refundStatus = mapStripeRefundStatus(stripeRefund.status);

	await prisma.$transaction(async (tx) => {
		await tx.refund.update({
			where: { id: refund.id },
			data: {
				status: refundStatus,
				processedAt:
					refundStatus === RefundStatus.SUCCEEDED ? new Date() : undefined,
				failureReason:
					refundStatus === RefundStatus.FAILED
						? (stripeRefund.failure_reason ?? "Refund failed")
						: undefined,
			},
		});

		const { changed, payment } = await syncPaymentRefundStatus(
			tx,
			refund.paymentId,
		);

		if (changed && refundStatus === RefundStatus.SUCCEEDED) {
			const isFull = payment.status === PaymentStatus.REFUNDED;
			await notifyParties(
				tx,
				payment,
				[
					{
						userId: payment.payerId,
						title: isFull ? "Payment refunded" : "Partial refund processed",
						body: isFull
							? `Your payment of ${formatAmount(payment)} has been fully refunded.`
							: `A partial refund was processed for your payment of ${formatAmount(payment)}.`,
					},
					{
						userId: payment.ownerId,
						title: isFull ? "Payment refunded" : "Partial refund processed",
						body: isFull
							? `A payment you received (${formatAmount(payment)}) has been fully refunded.`
							: `A partial refund was processed for a payment you received (${formatAmount(payment)}).`,
					},
				],
				NotificationType.REFUND,
			);
		}
	});
};

const dispatchStripeEvent = async (event: Stripe.Event) => {
	switch (event.type) {
		case "checkout.session.completed": {
			const session = event.data.object as Stripe.Checkout.Session;
			const payment = await findPaymentForCheckoutSession(session);

			if (!payment) {
				console.warn(
					`Stripe webhook: no payment found for checkout session ${session.id}`,
				);
				return;
			}

			if (session.payment_status === "paid") {
				await markPaymentSucceeded(payment, entityId(session.payment_intent));
			} else if (session.status === "complete") {
				// Async payment method (e.g. bank transfer) still pending.
				await markPaymentProcessing(payment);
			}
			return;
		}

		case "checkout.session.expired": {
			const session = event.data.object as Stripe.Checkout.Session;
			const payment = await findPaymentForCheckoutSession(session);
			if (payment) await markPaymentCancelled(payment);
			return;
		}

		case "payment_intent.succeeded": {
			const paymentIntent = event.data.object as Stripe.PaymentIntent;
			const payment = await findPaymentForPaymentIntent(
				paymentIntent.id,
				paymentIntent.metadata?.paymentId,
			);
			if (payment) {
				await markPaymentSucceeded(payment, paymentIntent.id);
			}
			return;
		}

		case "payment_intent.payment_failed": {
			const paymentIntent = event.data.object as Stripe.PaymentIntent;
			const payment = await findPaymentForPaymentIntent(
				paymentIntent.id,
				paymentIntent.metadata?.paymentId,
			);
			if (payment) {
				const stripeError = paymentIntent.last_payment_error;
				await markPaymentFailed(
					payment,
					stripeError?.code ?? stripeError?.type ?? "payment_failed",
					stripeError?.message ?? "Payment failed",
				);
			}
			return;
		}

		case "payment_intent.canceled": {
			const paymentIntent = event.data.object as Stripe.PaymentIntent;
			const payment = await findPaymentForPaymentIntent(
				paymentIntent.id,
				paymentIntent.metadata?.paymentId,
			);
			if (payment) await markPaymentCancelled(payment);
			return;
		}

		case "charge.refunded": {
			await handleChargeRefunded(event.data.object as Stripe.Charge);
			return;
		}

		case "refund.created":
		case "refund.updated":
		case "charge.refund.updated": {
			await handleRefundEvent(event.data.object as Stripe.Refund);
			return;
		}

		default:
			// Recorded as processed, no state change needed.
			return;
	}
};

/**
 * Verifies and processes a Stripe webhook delivery. Every event id is
 * recorded in StripeWebhookEvent first, so Stripe retries (or duplicate
 * deliveries) can never apply the same transition twice.
 */
const processWebhookEvent = async (
	rawBody: Buffer,
	signature: string | undefined,
) => {
	if (!config.stripe_webhook_secret) {
		throw new AppError(
			httpStatus.INTERNAL_SERVER_ERROR,
			"Stripe webhook is not configured",
		);
	}

	if (!signature) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"Missing stripe-signature header",
		);
	}

	const stripe = getStripeClient();

	let event: Stripe.Event;
	try {
		event = stripe.webhooks.constructEvent(
			rawBody,
			signature,
			config.stripe_webhook_secret,
		);
	} catch {
		throw new AppError(httpStatus.BAD_REQUEST, "Invalid webhook signature");
	}

	const payload = event as unknown as Prisma.InputJsonValue;

	let record = await prisma.stripeWebhookEvent.findUnique({
		where: { id: event.id },
		select: { id: true, processedAt: true },
	});

	if (record?.processedAt) {
		return { duplicate: true, eventType: event.type };
	}

	if (!record) {
		try {
			record = await prisma.stripeWebhookEvent.create({
				data: { id: event.id, eventType: event.type, payload, attempts: 1 },
				select: { id: true, processedAt: true },
			});
		} catch (error) {
			if ((error as { code?: string }).code !== "P2002") throw error;
			record = await prisma.stripeWebhookEvent.findUniqueOrThrow({
				where: { id: event.id },
				select: { id: true, processedAt: true },
			});
			if (record.processedAt) {
				return { duplicate: true, eventType: event.type };
			}
			await prisma.stripeWebhookEvent.update({
				where: { id: event.id },
				data: { attempts: { increment: 1 }, eventType: event.type, payload },
			});
		}
	} else {
		await prisma.stripeWebhookEvent.update({
			where: { id: event.id },
			data: { attempts: { increment: 1 }, eventType: event.type, payload },
		});
	}

	try {
		await dispatchStripeEvent(event);
	} catch (error) {
		const message =
			error instanceof Error ? error.message : "Webhook processing failed";

		await prisma.stripeWebhookEvent
			.update({
				where: { id: event.id },
				data: { processingError: message },
			})
			.catch(() => undefined);

		// Non-2xx makes Stripe retry the delivery later.
		throw new AppError(
			httpStatus.INTERNAL_SERVER_ERROR,
			"Webhook processing failed",
		);
	}

	await prisma.stripeWebhookEvent.update({
		where: { id: event.id },
		data: { processedAt: new Date(), processingError: null },
	});

	return { duplicate: false, eventType: event.type };
};

export const PaymentService = {
	createPayment,
	getMyPayments,
	getReceivedPayments,
	getAllPayments,
	getPaymentById,
	createRefund,
	adminCancelPayment,
	processWebhookEvent,
};
