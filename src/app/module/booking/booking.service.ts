import httpStatus from "http-status";
import {
	AdminAuditType,
	BookingStatus,
	ListingStatus,
	NotificationType,
	RentalPeriod,
	Role,
} from "../../../generated/prisma/enums";
import type { Prisma } from "../../../generated/prisma/client";
import type { IQuery } from "../../interfaces";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import { acquireTxLocks } from "../../utils/dbLock";
import { buildPaginationMeta } from "../../utils/pagination";
import {
	assertEnumFilter,
	assertUuidFilter,
	parseDateFilter,
} from "../../utils/queryFilters";
import type {
	CancelBookingPayload,
	CreateBookingPayload,
	Requester,
	RespondBookingPayload,
} from "./booking.interface";
import { bookingInclude, paginateBookings } from "./booking.utils";

type BookingParty = {
	id: string;
	propertyId: string;
	seekerId: string;
	ownerId: string;
	status: BookingStatus;
	moveInDate: Date;
	moveOutDate: Date | null;
};

const getBookingOrThrow = async (id: string) => {
	const booking = await prisma.booking.findUnique({
		where: { id },
		select: {
			id: true,
			propertyId: true,
			seekerId: true,
			ownerId: true,
			status: true,
			moveInDate: true,
			moveOutDate: true,
		},
	});

	if (!booking) {
		throw new AppError(httpStatus.NOT_FOUND, "Booking not found");
	}

	return booking;
};

const getBookingWithInclude = async (id: string) =>
	prisma.booking.findUniqueOrThrow({
		where: { id },
		include: bookingInclude,
	});

/** Marks a PENDING booking as EXPIRED after the move-in date passes and
 * notifies both the seeker and owner. updateMany provides a race guard
 * so only PENDING bookings are changed; already responded or canceled requests are skipped. */
const expireBooking = async (booking: BookingParty) => {
	return prisma.$transaction(async (tx) => {
		const result = await tx.booking.updateMany({
			where: { id: booking.id, status: BookingStatus.PENDING },
			data: { status: BookingStatus.EXPIRED },
		});

		if (result.count === 0) return false;

		await tx.notification.createMany({
			data: [
				{
					userId: booking.seekerId,
					type: NotificationType.BOOKING,
					title: "Booking request expired",
					body: "Your booking request expired because the move-in date has passed without a response from the owner.",
					data: {
						bookingId: booking.id,
						propertyId: booking.propertyId,
						status: BookingStatus.EXPIRED,
					},
				},
				{
					userId: booking.ownerId,
					type: NotificationType.BOOKING,
					title: "Booking request expired",
					body: "A booking request for your property expired because the move-in date has passed.",
					data: {
						bookingId: booking.id,
						propertyId: booking.propertyId,
						status: BookingStatus.EXPIRED,
					},
				},
			],
		});

		return true;
	});
};

/** Called by the cron job to expire every overdue PENDING booking. */
const expirePendingBookings = async () => {
	const overdue = await prisma.booking.findMany({
		where: {
			status: BookingStatus.PENDING,
			moveInDate: { lt: new Date() },
		},
		select: {
			id: true,
			propertyId: true,
			seekerId: true,
			ownerId: true,
			status: true,
			moveInDate: true,
			moveOutDate: true,
		},
	});

	let expiredCount = 0;
	for (const booking of overdue) {
		if (await expireBooking(booking)) expiredCount++;
	}

	return expiredCount;
};

/** Before a respond/cancel action, expires an overdue PENDING booking and returns an error. */
const assertNotExpired = async (booking: BookingParty) => {
	if (
		booking.status === BookingStatus.PENDING &&
		booking.moveInDate < new Date()
	) {
		await expireBooking(booking);
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"This booking request has expired because the move-in date has passed",
		);
	}
};

/** A seeker submits a new booking request, initially PENDING. Rent, deposit,
 * and currency are snapshotted from the property rather than accepted from the client. */
const createBooking = async (
	seekerId: string,
	payload: CreateBookingPayload,
) => {
	const property = await prisma.property.findUnique({
		where: { id: payload.propertyId },
		select: {
			id: true,
			ownerId: true,
			title: true,
			status: true,
			maxOccupants: true,
			minimumStay: true,
			rentalPeriod: true,
			availableFrom: true,
			rentAmount: true,
			securityDeposit: true,
			currency: true,
		},
	});

	if (!property) {
		throw new AppError(httpStatus.NOT_FOUND, "Property not found");
	}

	if (property.status !== ListingStatus.PUBLISHED) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"Only a published property can be booked",
		);
	}

	if (property.ownerId === seekerId) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"You cannot book your own property",
		);
	}

	if (payload.occupants > property.maxOccupants) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`This property allows a maximum of ${property.maxOccupants} occupant(s)`,
		);
	}

	if (property.availableFrom && payload.moveInDate < property.availableFrom) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`This property is available from ${property.availableFrom.toISOString()}`,
		);
	}

	// Interpret minimumStay using the rentalPeriod unit; for MONTHLY, 30 days equals one month.
	if (property.minimumStay && payload.moveOutDate) {
		const days = Math.ceil(
			(payload.moveOutDate.getTime() - payload.moveInDate.getTime()) /
				(24 * 60 * 60 * 1000),
		);
		const stayUnits =
			property.rentalPeriod === RentalPeriod.DAILY
				? days
				: property.rentalPeriod === RentalPeriod.WEEKLY
					? Math.ceil(days / 7)
					: Math.ceil(days / 30);

		if (stayUnits < property.minimumStay) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				`Minimum stay for this property is ${property.minimumStay} ${property.rentalPeriod} period(s)`,
			);
		}
	}

	return prisma.$transaction(async (tx) => {
		// Serialize creates per property+seeker so concurrent requests
		// cannot both pass the duplicate/overlap checks below.
		await acquireTxLocks(tx, [
			`booking-property:${property.id}`,
			`booking-seeker:${seekerId}`,
		]);

		const activeBooking = await tx.booking.findFirst({
			where: {
				propertyId: property.id,
				seekerId,
				status: {
					in: [BookingStatus.PENDING, BookingStatus.APPROVED],
				},
			},
			select: { id: true, status: true },
		});

		if (activeBooking) {
			throw new AppError(
				httpStatus.CONFLICT,
				`You already have a ${activeBooking.status.toLowerCase()} booking for this property`,
			);
		}

		// Reject overlap with another approved booking for the seeker.
		// A null moveOutDate means open-ended and must also be treated as overlapping.
		const newEnd =
			payload.moveOutDate?.getTime() ?? Number.POSITIVE_INFINITY;
		const approvedBookings = await tx.booking.findMany({
			where: { seekerId, status: BookingStatus.APPROVED },
			select: { moveInDate: true, moveOutDate: true },
		});
		const hasApprovedOverlap = approvedBookings.some((existing) => {
			const existingEnd =
				existing.moveOutDate?.getTime() ?? Number.POSITIVE_INFINITY;
			return (
				payload.moveInDate.getTime() < existingEnd &&
				existing.moveInDate.getTime() < newEnd
			);
		});

		if (hasApprovedOverlap) {
			throw new AppError(
				httpStatus.CONFLICT,
				"You already have an approved booking overlapping these dates",
			);
		}

		const booking = await tx.booking.create({
			data: {
				propertyId: property.id,
				seekerId,
				ownerId: property.ownerId,
				moveInDate: payload.moveInDate,
				moveOutDate: payload.moveOutDate,
				occupants: payload.occupants,
				message: payload.message || undefined,
				rentAmount: property.rentAmount,
				securityDeposit: property.securityDeposit,
				currency: property.currency,
			},
			include: bookingInclude,
		});

		await tx.notification.create({
			data: {
				userId: property.ownerId,
				type: NotificationType.BOOKING,
				title: "New booking request",
				body: `You received a booking request for "${property.title}". Move-in: ${payload.moveInDate.toISOString().slice(0, 10)}.`,
				data: {
					bookingId: booking.id,
					propertyId: property.id,
					status: BookingStatus.PENDING,
				},
			},
		});

		return booking;
	});
};

/** Common filters for the my, incoming, and admin booking lists. */
const buildBookingWhere = (query: IQuery, base: Prisma.BookingWhereInput) => {
	const conditions: Prisma.BookingWhereInput[] = [base];

	assertEnumFilter(query.status, Object.values(BookingStatus), "status");
	if (query.status) {
		conditions.push({ status: query.status as BookingStatus });
	}

	if (query.searchTerm) {
		const term = String(query.searchTerm);
		conditions.push({
			OR: [
				{ property: { title: { contains: term, mode: "insensitive" } } },
				{ property: { city: { contains: term, mode: "insensitive" } } },
				{ seeker: { email: { contains: term, mode: "insensitive" } } },
				{ seeker: { firstName: { contains: term, mode: "insensitive" } } },
				{ owner: { email: { contains: term, mode: "insensitive" } } },
				{ owner: { firstName: { contains: term, mode: "insensitive" } } },
			],
		});
	}

	assertUuidFilter(query.propertyId, "propertyId");
	if (query.propertyId) {
		conditions.push({ propertyId: String(query.propertyId) });
	}

	const moveInFrom = parseDateFilter(query.moveInFrom, "moveInFrom");
	if (moveInFrom) {
		conditions.push({ moveInDate: { gte: moveInFrom } });
	}

	const moveInTo = parseDateFilter(query.moveInTo, "moveInTo");
	if (moveInTo) {
		conditions.push({ moveInDate: { lte: moveInTo } });
	}

	if (moveInFrom && moveInTo && moveInFrom > moveInTo) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"moveInFrom cannot be greater than moveInTo",
		);
	}

	return { AND: conditions } satisfies Prisma.BookingWhereInput;
};

const listBookings = async (query: IQuery, base: Prisma.BookingWhereInput) => {
	const { page, limit, skip, sortBy, sortOrder } = paginateBookings(query);
	const where = buildBookingWhere(query, base);

	const [total, bookings] = await Promise.all([
		prisma.booking.count({ where }),
		prisma.booking.findMany({
			where,
			include: bookingInclude,
			skip,
			take: limit,
			orderBy: { [sortBy]: sortOrder },
		}),
	]);

	return {
		data: bookings,
		meta: buildPaginationMeta(page, limit, total),
	};
};

/** Returns the seeker's own bookings. */
const getMyBookings = async (userId: string, query: IQuery) =>
	listBookings(query, { seekerId: userId });

/** Returns bookings received for the owner's properties. */
const getIncomingBookings = async (userId: string, query: IQuery) =>
	listBookings(query, { ownerId: userId });

/** Returns all bookings for ADMIN. */
const getAllBookings = async (query: IQuery) => {
	assertUuidFilter(query.seekerId, "seekerId");
	assertUuidFilter(query.ownerId, "ownerId");

	return listBookings(query, {
		...(query.seekerId ? { seekerId: String(query.seekerId) } : {}),
		...(query.ownerId ? { ownerId: String(query.ownerId) } : {}),
	});
};

const getBookingById = async (requester: Requester, id: string) => {
	const booking = await prisma.booking.findUnique({
		where: { id },
		include: bookingInclude,
	});

	if (!booking) {
		throw new AppError(httpStatus.NOT_FOUND, "Booking not found");
	}

	const isParty =
		booking.seekerId === requester.userId ||
		booking.ownerId === requester.userId;

	if (!isParty && requester.role !== Role.ADMIN) {
		throw new AppError(
			httpStatus.FORBIDDEN,
			"You don't have permission to access this booking",
		);
	}

	// Lazily expire an overdue PENDING booking and return a fresh copy,
	// without waiting for the cron job.
	if (
		booking.status === BookingStatus.PENDING &&
		booking.moveInDate < new Date()
	) {
		await expireBooking(booking);
		return getBookingWithInclude(id);
	}

	return booking;
};

/** The owner responds to a request. Approval marks the property RENTED and
 * automatically rejects the property's remaining PENDING requests. */
const respondToBooking = async (
	ownerId: string,
	id: string,
	payload: RespondBookingPayload,
) => {
	const booking = await getBookingOrThrow(id);

	if (booking.ownerId !== ownerId) {
		throw new AppError(
			httpStatus.FORBIDDEN,
			"You can only respond to bookings for your own properties",
		);
	}

	await assertNotExpired(booking);

	if (booking.status !== BookingStatus.PENDING) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`Only a pending booking can be responded to. Current status: ${booking.status}`,
		);
	}

	const isApproved = payload.status === BookingStatus.APPROVED;

	await prisma.$transaction(async (tx) => {
		// Only one approval can win per property; serialize concurrent responds.
		await acquireTxLocks(tx, [
			`booking-property:${booking.propertyId}`,
			`booking-seeker:${booking.seekerId}`,
		]);

		if (isApproved) {
			const property = await tx.property.findUnique({
				where: { id: booking.propertyId },
				select: { id: true, status: true, title: true },
			});

			if (!property) {
				throw new AppError(httpStatus.NOT_FOUND, "Property not found");
			}

			if (property.status !== ListingStatus.PUBLISHED) {
				throw new AppError(
					httpStatus.BAD_REQUEST,
					`This property is no longer available for booking (status: ${property.status})`,
				);
			}

			// Re-check seeker overlap at approval time (it may have changed
			// since the request was created).
			const newEnd =
				booking.moveOutDate?.getTime() ?? Number.POSITIVE_INFINITY;
			const otherApproved = await tx.booking.findMany({
				where: {
					seekerId: booking.seekerId,
					id: { not: id },
					status: BookingStatus.APPROVED,
				},
				select: { moveInDate: true, moveOutDate: true },
			});
			const hasOverlap = otherApproved.some((existing) => {
				const existingEnd =
					existing.moveOutDate?.getTime() ?? Number.POSITIVE_INFINITY;
				return (
					booking.moveInDate.getTime() < existingEnd &&
					existing.moveInDate.getTime() < newEnd
				);
			});
			if (hasOverlap) {
				throw new AppError(
					httpStatus.CONFLICT,
					"This seeker already has an approved booking overlapping these dates",
				);
			}

			// Conditional updates: if a concurrent respond already handled
			// this booking/property, count is 0 and we abort.
			const bookingResult = await tx.booking.updateMany({
				where: { id, status: BookingStatus.PENDING },
				data: {
					status: BookingStatus.APPROVED,
					respondedAt: new Date(),
				},
			});
			if (bookingResult.count === 0) {
				throw new AppError(
					httpStatus.BAD_REQUEST,
					"This booking has already been responded to",
				);
			}

			const propertyResult = await tx.property.updateMany({
				where: {
					id: booking.propertyId,
					status: ListingStatus.PUBLISHED,
				},
				data: { status: ListingStatus.RENTED },
			});
			if (propertyResult.count === 0) {
				throw new AppError(
					httpStatus.BAD_REQUEST,
					"This property is no longer available for booking",
				);
			}

			// Once a booking is approved, the property is unavailable.
			// Reject remaining PENDING requests and notify each seeker.
			const otherPending = await tx.booking.findMany({
				where: {
					propertyId: booking.propertyId,
					id: { not: id },
					status: BookingStatus.PENDING,
				},
				select: { id: true, seekerId: true },
			});

			if (otherPending.length > 0) {
				await tx.booking.updateMany({
					where: { id: { in: otherPending.map((b) => b.id) } },
					data: {
						status: BookingStatus.REJECTED,
						respondedAt: new Date(),
					},
				});

				await tx.notification.createMany({
					data: otherPending.map((other) => ({
						userId: other.seekerId,
						type: NotificationType.BOOKING,
						title: "Booking request rejected",
						body: `"${property.title}" was booked by another seeker, so your request was rejected.`,
						data: {
							bookingId: other.id,
							propertyId: booking.propertyId,
							status: BookingStatus.REJECTED,
						},
					})),
				});
			}
		} else {
			const bookingResult = await tx.booking.updateMany({
				where: { id, status: BookingStatus.PENDING },
				data: {
					status: BookingStatus.REJECTED,
					respondedAt: new Date(),
				},
			});
			if (bookingResult.count === 0) {
				throw new AppError(
					httpStatus.BAD_REQUEST,
					"This booking has already been responded to",
				);
			}
		}

		await tx.notification.create({
			data: {
				userId: booking.seekerId,
				type: NotificationType.BOOKING,
				title: isApproved
					? "Your booking request was approved"
					: "Your booking request was rejected",
				body: isApproved
					? "Congratulations! Your booking has been approved. The property is now reserved for you."
					: "Your booking request was rejected by the property owner.",
				data: {
					bookingId: id,
					propertyId: booking.propertyId,
					status: payload.status,
				},
			},
		});
	});

	return getBookingWithInclude(id);
};

/** The seeker or owner can cancel a PENDING/APPROVED booking.
 * Canceling an APPROVED booking makes the property PUBLISHED again.
 * ADMIN can cancel any booking (audited; both parties are notified). */
const cancelBooking = async (
	requester: Requester,
	id: string,
	payload: CancelBookingPayload,
	ipAddress?: string,
) => {
	const { userId } = requester;
	const isAdmin = requester.role === Role.ADMIN;

	const booking = await getBookingOrThrow(id);

	const isSeeker = booking.seekerId === userId;
	const isOwner = booking.ownerId === userId;

	if (!isAdmin && !isSeeker && !isOwner) {
		throw new AppError(
			httpStatus.FORBIDDEN,
			"You can only cancel your own bookings",
		);
	}

	// An admin override can still cancel an overdue PENDING booking instead
	// of being blocked by the lazy-expiry error.
	if (!isAdmin) {
		await assertNotExpired(booking);
	}

	if (
		booking.status !== BookingStatus.PENDING &&
		booking.status !== BookingStatus.APPROVED
	) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`Only a pending or approved booking can be cancelled. Current status: ${booking.status}`,
		);
	}

	const wasApproved = booking.status === BookingStatus.APPROVED;

	if (wasApproved && booking.moveInDate <= new Date()) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"This booking has already started and cannot be cancelled. The owner can mark it as completed instead",
		);
	}

	await prisma.$transaction(async (tx) => {
		await acquireTxLocks(tx, [`booking-property:${booking.propertyId}`]);

		const cancelResult = await tx.booking.updateMany({
			where: {
				id,
				status: {
					in: [BookingStatus.PENDING, BookingStatus.APPROVED],
				},
			},
			data: {
				status: BookingStatus.CANCELLED,
				cancelledAt: new Date(),
				cancellationReason: payload.cancellationReason || undefined,
			},
		});
		if (cancelResult.count === 0) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"This booking can no longer be cancelled",
			);
		}

		if (wasApproved) {
			const otherApproved = await tx.booking.count({
				where: {
					propertyId: booking.propertyId,
					status: BookingStatus.APPROVED,
				},
			});

			if (otherApproved === 0) {
				await tx.property.updateMany({
					where: {
						id: booking.propertyId,
						status: ListingStatus.RENTED,
					},
					data: { status: ListingStatus.PUBLISHED },
				});
			}
		}

		if (isAdmin) {
			await tx.adminAuditLog.create({
				data: {
					actorId: userId,
					action: "BOOKING_CANCELLED",
					targetType: AdminAuditType.BOOKING,
					targetId: id,
					details: {
						propertyId: booking.propertyId,
						seekerId: booking.seekerId,
						ownerId: booking.ownerId,
						previousStatus: booking.status,
						cancellationReason: payload.cancellationReason ?? null,
					},
					ipAddress,
				},
			});

			// Neither party cancelled it, so both are notified.
			await tx.notification.createMany({
				data: [booking.seekerId, booking.ownerId].map((partyId) => ({
					userId: partyId,
					type: NotificationType.BOOKING,
					title: "Booking cancelled by admin",
					body: payload.cancellationReason
						? `Your booking was cancelled by an admin. Reason: ${payload.cancellationReason}`
						: "Your booking was cancelled by an admin.",
					data: {
						bookingId: id,
						propertyId: booking.propertyId,
						status: BookingStatus.CANCELLED,
					},
				})),
			});
		} else {
			await tx.notification.create({
				data: {
					userId: isSeeker ? booking.ownerId : booking.seekerId,
					type: NotificationType.BOOKING,
					title: "Booking cancelled",
					body: payload.cancellationReason
						? `A booking was cancelled. Reason: ${payload.cancellationReason}`
						: "A booking was cancelled.",
					data: {
						bookingId: id,
						propertyId: booking.propertyId,
						status: BookingStatus.CANCELLED,
					},
				},
			});
		}
	});

	return getBookingWithInclude(id);
};

/** The owner marks a stay as COMPLETED after it ends. The property
 * becomes PUBLISHED and available to other seekers again. */
const completeBooking = async (ownerId: string, id: string) => {
	const booking = await getBookingOrThrow(id);

	if (booking.ownerId !== ownerId) {
		throw new AppError(
			httpStatus.FORBIDDEN,
			"You can only complete bookings for your own properties",
		);
	}

	if (booking.status !== BookingStatus.APPROVED) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`Only an approved booking can be completed. Current status: ${booking.status}`,
		);
	}

	// A stay cannot be completed before it has started; otherwise the
	// property would be re-published while the booking is still in future.
	if (booking.moveInDate > new Date()) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"This booking has not started yet and cannot be completed",
		);
	}

	await prisma.$transaction(async (tx) => {
		await acquireTxLocks(tx, [`booking-property:${booking.propertyId}`]);

		const completeResult = await tx.booking.updateMany({
			where: { id, status: BookingStatus.APPROVED },
			data: {
				status: BookingStatus.COMPLETED,
				completedAt: new Date(),
			},
		});
		if (completeResult.count === 0) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"This booking has already been completed or cancelled",
			);
		}

		await tx.property.updateMany({
			where: { id: booking.propertyId, status: ListingStatus.RENTED },
			data: { status: ListingStatus.PUBLISHED },
		});

		await tx.notification.create({
			data: {
				userId: booking.seekerId,
				type: NotificationType.BOOKING,
				title: "Booking completed",
				body: "Your booking has been marked as completed by the property owner. You can now leave a review.",
				data: {
					bookingId: id,
					propertyId: booking.propertyId,
					status: BookingStatus.COMPLETED,
				},
			},
		});
	});

	return getBookingWithInclude(id);
};

export const BookingService = {
	createBooking,
	getMyBookings,
	getIncomingBookings,
	getAllBookings,
	getBookingById,
	respondToBooking,
	cancelBooking,
	completeBooking,
	expirePendingBookings,
};
