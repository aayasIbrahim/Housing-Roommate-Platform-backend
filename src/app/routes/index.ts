import { Router } from "express";

// Module routers will live in src/app/modules/<module>/<module>.route.ts
// (e.g. auth.route.ts, property.route.ts). Uncomment/add them here as each
// module is built — path prefix is defined in this file only.
//
// import { AuthRouter } from "../modules/auth/auth.route";
// import { UserRouter } from "../modules/user/user.route";
// import { OwnerApplicationRouter } from "../modules/ownerApplication/ownerApplication.route";
// import { PropertyRouter } from "../modules/property/property.route";
// import { FavoriteRouter } from "../modules/favorite/favorite.route";
// import { BookingRouter } from "../modules/booking/booking.route";
// import { PaymentRouter } from "../modules/payment/payment.route";
// import { ReviewRouter } from "../modules/review/review.route";
// import { ConversationRouter } from "../modules/conversation/conversation.route";
// import { ReportRouter } from "../modules/report/report.route";
// import { NotificationRouter } from "../modules/notification/notification.route";
// import { AdminRouter } from "../modules/admin/admin.route";

const router = Router();

const moduleRoutes: { path: string; route: Router }[] = [
	// { path: "/auth", route: AuthRouter },
	// { path: "/users", route: UserRouter },
	// { path: "/owner-applications", route: OwnerApplicationRouter },
	// { path: "/properties", route: PropertyRouter },
	// { path: "/favorites", route: FavoriteRouter },
	// { path: "/bookings", route: BookingRouter },
	// { path: "/payments", route: PaymentRouter },
	// { path: "/reviews", route: ReviewRouter },
	// { path: "/conversations", route: ConversationRouter },
	// { path: "/reports", route: ReportRouter },
	// { path: "/notifications", route: NotificationRouter },
	// { path: "/admin", route: AdminRouter },
];

for (const route of moduleRoutes) {
	router.use(route.path, route.route);
}

// NOTE (payments): the Stripe webhook MUST be registered with
// express.raw({ type: "application/json" }) BEFORE express.json() runs
// (see src/app.ts). Add that one route in the payment module, not here.

router.get("/", (_req, res) => {
	res.status(200).json({
		success: true,
		statusCode: 200,
		message: "Housing & Roommate Platform API v1",
		data: {
			modules: moduleRoutes.map((route) => route.path),
		},
	});
});

export const Routes = router;
