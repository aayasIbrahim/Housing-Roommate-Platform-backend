import z from "zod";
import { BookingStatus } from "../../../generated/prisma/enums";

const startOfToday = () => {
	const date = new Date();
	date.setHours(0, 0, 0, 0);
	return date;
};

export const createBookingSchema = z
	.object({
		propertyId: z.uuid({ error: "A valid propertyId is required" }),
		moveInDate: z.coerce
			.date({ error: "Move-in date is required" })
			.refine((date) => date >= startOfToday(), {
				message: "Move-in date cannot be in the past",
			}),
		moveOutDate: z.coerce.date().optional(),
		occupants: z.number().int().min(1).max(100).default(1),
		message: z.string().trim().max(2000).optional(),
	})
	.refine((data) => !data.moveOutDate || data.moveOutDate > data.moveInDate, {
		message: "Move-out date must be after move-in date",
		path: ["moveOutDate"],
	});

export const respondBookingSchema = z.object({
	status: z.enum([BookingStatus.APPROVED, BookingStatus.REJECTED], {
		error: "Status must be APPROVED or REJECTED",
	}),
});

export const cancelBookingSchema = z.object({
	cancellationReason: z.string().trim().max(2000).optional(),
});
