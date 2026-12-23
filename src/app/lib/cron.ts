import cron from "node-cron";
import { BookingService } from "../module/booking/booking.service";
import { prisma } from "./prisma";

export const deleteUnverifiedOwnerApplications = async () => {
	cron.schedule("*/10 * * * *", async () => {
		try {
			const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);

			const deletedApplications = await prisma.ownerApplication.deleteMany({
				where: {
					emailVerified: false,
					status: "PENDING",
					createdAt: {
						lt: oneHourAgo,
					},
				},
			});

			if (deletedApplications.count > 0) {
				console.log(
					`Cron: Deleted ${deletedApplications.count} unverified owner applications older than 1 hour.`,
				);
			}
		} catch (error) {
			console.log(
				"Cron: Failed to delete unverified owner applications.",
				error,
			);
		}
	});

	console.log("Unverified owner application cleanup cron scheduled.");
};

/** Marks PENDING bookings as EXPIRED after their move-in date passes
 * and sends notifications to the seeker and owner. Runs every hour. */
export const expirePendingBookings = async () => {
	cron.schedule("0 * * * *", async () => {
		try {
			const expiredCount = await BookingService.expirePendingBookings();

			if (expiredCount > 0) {
				console.log(`Cron: Expired ${expiredCount} pending booking(s).`);
			}
		} catch (error) {
			console.log("Cron: Failed to expire pending bookings.", error);
		}
	});

	console.log("Pending booking expiry cron scheduled.");
};
