import type { Request, Response } from "express";
import httpStatus from "http-status";
import { AppError } from "../../utils/AppError";
import { catchAsync } from "../../utils/catchAsync";
import { getUserOrThrow } from "../../utils/getUserOrThrow";
import { sendResponse } from "../../utils/sendResponse";
import { PaymentService } from "./payment.service";

const createPayment = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const result = await PaymentService.createPayment(user.userId, req.body);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.CREATED,
		message:
			"Payment checkout session created successfully. Complete the payment at the checkout URL",
		data: result,
	});
});

const getMyPayments = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const { data, meta } = await PaymentService.getMyPayments(
		user.userId,
		req.query,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "My payments retrieved successfully",
		data,
		meta,
	});
});

const getReceivedPayments = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const { data, meta } = await PaymentService.getReceivedPayments(
		user.userId,
		req.query,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Received payments retrieved successfully",
		data,
		meta,
	});
});

const getAllPayments = catchAsync(async (req: Request, res: Response) => {
	const { data, meta } = await PaymentService.getAllPayments(req.query);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Payments retrieved successfully",
		data,
		meta,
	});
});

const getPaymentById = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const payment = await PaymentService.getPaymentById(
		{ userId: user.userId, role: user.role },
		req.params.id as string,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Payment retrieved successfully",
		data: payment,
	});
});

/** The payee owner or an ADMIN refunds a successful payment. */
const createRefund = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const refund = await PaymentService.createRefund(
		{ userId: user.userId, role: user.role },
		req.params.id as string,
		req.body ?? {},
		req.ip,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.CREATED,
		message: "Refund initiated successfully",
		data: refund,
	});
});

/** ADMIN cancels an unpaid (PENDING/PROCESSING) payment. Audited. */
const adminCancelPayment = catchAsync(async (req: Request, res: Response) => {
	const user = getUserOrThrow(req);

	const payment = await PaymentService.adminCancelPayment(
		user.userId,
		req.params.id as string,
		req.ip,
	);

	sendResponse(res, {
		success: true,
		statusCode: httpStatus.OK,
		message: "Payment cancelled successfully",
		data: payment,
	});
});

/**
 * Stripe webhook entry point. Registered in app.ts with express.raw()
 * before express.json() so the raw body is available for signature
 * verification. Deliberately not catchAsync/sendResponse: Stripe only
 * cares about the status code (2xx = delivered, otherwise it retries).
 */
const handleStripeWebhook = async (req: Request, res: Response) => {
	try {
		const signature = req.headers["stripe-signature"];

		await PaymentService.processWebhookEvent(
			req.body as Buffer,
			typeof signature === "string" ? signature : undefined,
		);

		res.status(httpStatus.OK).json({ received: true });
	} catch (error) {
		console.error("Stripe webhook failed:", error);

		const statusCode =
			error instanceof AppError
				? error.statusCode
				: httpStatus.INTERNAL_SERVER_ERROR;
		const message =
			error instanceof AppError ? error.message : "Webhook processing failed";

		res.status(statusCode).json({ received: false, message });
	}
};

export const PaymentController = {
	createPayment,
	getMyPayments,
	getReceivedPayments,
	getAllPayments,
	getPaymentById,
	createRefund,
	adminCancelPayment,
	handleStripeWebhook,
};
