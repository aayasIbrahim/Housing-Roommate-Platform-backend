import cron from "node-cron";
import { BookingService } from "../module/booking/booking.service";
import { prisma } from "./prisma";

/**
 * In-process overlap guard: a slow run is never started twice.
 * (Multi-instance deployments should also add a DB/Redis distributed lock,
 * but both jobs below are idempotent — deleteMany is naturally safe and
 * booking expiry only transitions PENDING rows once.)
 */
const createGuard = () => {
	let running = false;
	return async (job: () => Promise<void>): Promise<void> => {
		if (running) {
			console.log("Cron: previous run still in progress, skipping.");
			return;
		}
		running = true;
		try {
			await job();
		} finally {
			running = false;
		}
	};
};

export const deleteUnverifiedOwnerApplications = async () => {
	const guard = createGuard();

	cron.schedule("*/10 * * * *", async () => {
		await guard(async () => {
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
	});

	console.log("Unverified owner application cleanup cron scheduled.");
};

/** Marks PENDING bookings as EXPIRED after their move-in date passes
 * and sends notifications to the seeker and owner. Runs every hour. */
export const expirePendingBookings = async () => {
	const guard = createGuard();

	cron.schedule("0 * * * *", async () => {
		await guard(async () => {
			try {
				const expiredCount = await BookingService.expirePendingBookings();

				if (expiredCount > 0) {
					console.log(`Cron: Expired ${expiredCount} pending booking(s).`);
				}
			} catch (error) {
				console.log("Cron: Failed to expire pending bookings.", error);
			}
		});
	});

	console.log("Pending booking expiry cron scheduled.");
};
