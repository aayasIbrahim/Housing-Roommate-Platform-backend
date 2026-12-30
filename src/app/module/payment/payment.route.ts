import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/checkAuth";
import { validateRequest } from "../../middleware/validateReques";
import { PaymentController } from "./payment.controller";
import { createPaymentSchema, createRefundSchema } from "./payment.validation";

const router = Router();

// NOTE: POST /webhook is intentionally NOT registered here. It needs the
// raw request body for Stripe signature verification, so app.ts mounts
// it with express.raw() before express.json(). See app.ts.

// Seeker pays for their approved booking (or a standalone platform fee).
// Returns the payment + Stripe hosted checkout URL.
router.post(
	"/checkout",
	auth(Role.SEEKER, Role.OWNER),
	validateRequest(createPaymentSchema),
	PaymentController.createPayment,
);

// Payments made by the logged-in user — defined before /:id
router.get(
	"/my",
	auth(Role.SEEKER, Role.OWNER),
	PaymentController.getMyPayments,
);

// Payments received by the logged-in owner
router.get(
	"/received",
	auth(Role.OWNER),
	PaymentController.getReceivedPayments,
);

// ADMIN can view all payments (?status=SUCCEEDED&purpose=RENT&payerId=...&page=1)
router.get("/admin/all", auth(Role.ADMIN), PaymentController.getAllPayments);

// Details for the payer, payee owner, or ADMIN
router.get("/:id", auth(), PaymentController.getPaymentById);

// The payee owner or ADMIN refunds (full or partial)
router.post(
	"/:id/refund",
	auth(Role.ADMIN, Role.OWNER),
	validateRequest(createRefundSchema),
	PaymentController.createRefund,
);

// ADMIN cancels an unpaid checkout (PENDING/PROCESSING only; audited)
router.post(
	"/:id/admin-cancel",
	auth(Role.ADMIN),
	PaymentController.adminCancelPayment,
);

export const PaymentRoutes = router;
