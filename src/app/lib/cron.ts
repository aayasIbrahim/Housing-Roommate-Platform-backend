import cron from "node-cron";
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
