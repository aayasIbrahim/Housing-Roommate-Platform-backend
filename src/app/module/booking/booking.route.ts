import { Router } from "express";
import { Role } from "../../../generated/prisma/enums";
import { auth } from "../../middleware/checkAuth";
import { validateRequest } from "../../middleware/validateReques";
import { BookingController } from "./booking.controller";
import {
	cancelBookingSchema,
	createBookingSchema,
	respondBookingSchema,
} from "./booking.validation";

const router = Router();

// A seeker submits a booking request. Owners can also book other people's
// properties; booking their own property is blocked in the service.
router.post(
	"/",
	auth(Role.SEEKER, Role.OWNER),
	validateRequest(createBookingSchema),
	BookingController.createBooking,
);

// The seeker's own bookings — this must be defined before /:id routes
router.get(
	"/my",
	auth(Role.SEEKER, Role.OWNER),
	BookingController.getMyBookings,
);

// Booking requests received by the owner
router.get(
	"/incoming",
	auth(Role.OWNER),
	BookingController.getIncomingBookings,
);

// ADMIN can view all bookings (?status=PENDING&searchTerm=...&page=1)
router.get("/admin/all", auth(Role.ADMIN), BookingController.getAllBookings);

// Details for the seeker, owner (booking parties), or ADMIN
router.get("/:id", auth(), BookingController.getBookingById);

// The owner approves or rejects; approval changes the property to RENTED
router.patch(
	"/:id/respond",
	auth(Role.OWNER),
	validateRequest(respondBookingSchema),
	BookingController.respondToBooking,
);

// The seeker or owner cancels (only PENDING/APPROVED bookings);
// ADMIN can cancel any booking (audited)
router.post(
	"/:id/cancel",
	auth(Role.SEEKER, Role.OWNER, Role.ADMIN),
	validateRequest(cancelBookingSchema),
	BookingController.cancelBooking,
);

// The owner marks the booking complete after the stay ends
router.post(
	"/:id/complete",
	auth(Role.OWNER),
	BookingController.completeBooking,
);

export const BookingRoutes = router;
