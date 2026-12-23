import httpStatus from "http-status";
import {
	AdminAuditType,
	BookingStatus,
	ListingStatus,
	NotificationType,
	ReviewStatus,
	Role,
} from "../../../generated/prisma/enums";
import type { Prisma } from "../../../generated/prisma/client";
import type { IQuery } from "../../interfaces";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import { buildPaginationMeta } from "../../utils/pagination";
import type {
	CreateReviewPayload,
	ModerateReviewPayload,
	Requester,
	RespondReviewPayload,
	UpdateReviewPayload,
} from "./review.interface";
import { paginateReviews, reviewInclude } from "./review.utils";

const UUID_REGEX =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const assertEnumFilter = (
	value: unknown,
	allowed: readonly string[],
	field: string,
) => {
	if (value !== undefined && !allowed.includes(value as string)) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`Invalid ${field} filter. Allowed: ${allowed.join(", ")}`,
		);
	}
};

const assertUuidFilter = (value: unknown, field: string) => {
	if (value !== undefined && !UUID_REGEX.test(String(value))) {
		throw new AppError(httpStatus.BAD_REQUEST, `${field} must be a valid id`);
	}
};

const assertUuid = (value: string, field: string) => {
	if (!UUID_REGEX.test(value)) {
		throw new AppError(httpStatus.BAD_REQUEST, `${field} must be a valid id`);
	}
};

const parseRatingFilter = (value: unknown, field: string) => {
	if (value === undefined) return undefined;
	const parsed = Number(value);
	if (!Number.isInteger(parsed) || parsed < 1 || parsed > 5) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`${field} must be a whole number between 1 and 5`,
		);
	}
	return parsed;
};

const getReviewWithInclude = async (id: string) =>
	prisma.review.findUniqueOrThrow({
		where: { id },
		include: reviewInclude,
	});

const getReviewOrThrow = async (id: string) => {
	const review = await prisma.review.findUnique({
		where: { id },
		select: {
			id: true,
			bookingId: true,
			propertyId: true,
			authorId: true,
			rating: true,
			status: true,
			property: {
				select: { id: true, title: true, ownerId: true },
			},
		},
	});

	if (!review) {
		throw new AppError(httpStatus.NOT_FOUND, "Review not found");
	}

	return review;
};

/** Seeker COMPLETED booking er jonno ekta review dibe — surute
 * PENDING, admin publish korle public hobe. */
const createReview = async (authorId: string, payload: CreateReviewPayload) => {
	const booking = await prisma.booking.findUnique({
		where: { id: payload.bookingId },
		select: {
			id: true,
			propertyId: true,
			seekerId: true,
			ownerId: true,
			status: true,
			property: { select: { title: true } },
		},
	});

	if (!booking) {
		throw new AppError(httpStatus.NOT_FOUND, "Booking not found");
	}

	if (booking.seekerId !== authorId) {
		throw new AppError(
			httpStatus.FORBIDDEN,
			"You can only review your own bookings",
		);
	}

	if (booking.status !== BookingStatus.COMPLETED) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`You can only review a completed booking. Current status: ${booking.status}`,
		);
	}

	// DB te bookingId unique — ek booking e ek review-i. Agei thakle clear 409 dao
	const existingReview = await prisma.review.findUnique({
		where: { bookingId: booking.id },
		select: { id: true },
	});

	if (existingReview) {
		throw new AppError(
			httpStatus.CONFLICT,
			"You have already reviewed this booking",
		);
	}

	return prisma.$transaction(async (tx) => {
		const review = await tx.review.create({
			data: {
				bookingId: booking.id,
				propertyId: booking.propertyId,
				authorId,
				rating: payload.rating,
				comment: payload.comment || undefined,
			},
			include: reviewInclude,
		});

		await tx.notification.create({
			data: {
				userId: booking.ownerId,
				type: NotificationType.REVIEW,
				title: "New review received",
				body: `Your property "${booking.property.title}" received a ${payload.rating}-star review. It will be visible once approved by an admin.`,
				data: {
					reviewId: review.id,
					bookingId: booking.id,
					propertyId: booking.propertyId,
					rating: payload.rating,
				},
			},
		});

		// Moderation queue er jonno admin dero janiye dao (property submit er moto)
		const admins = await tx.user.findMany({
			where: { role: Role.ADMIN },
			select: { id: true },
		});

		if (admins.length > 0) {
			await tx.notification.createMany({
				data: admins.map((admin) => ({
					userId: admin.id,
					type: NotificationType.REVIEW,
					title: "New review pending moderation",
					body: `A ${payload.rating}-star review for "${booking.property.title}" is waiting for moderation.`,
					data: {
						reviewId: review.id,
						bookingId: booking.id,
						propertyId: booking.propertyId,
						rating: payload.rating,
					},
				})),
			});
		}

		return review;
	});
};

/** Sob list er common filter — public/my/admin tin jaygatei use hoy.
 * Public list e status filter ignore kora hoy (sudhu PUBLISHED base diye). */
const buildReviewWhere = (
	query: IQuery,
	base: Prisma.ReviewWhereInput,
	allowStatusFilter: boolean,
) => {
	const conditions: Prisma.ReviewWhereInput[] = [base];

	if (allowStatusFilter) {
		assertEnumFilter(query.status, Object.values(ReviewStatus), "status");
		if (query.status) {
			conditions.push({ status: query.status as ReviewStatus });
		}
	}

	if (query.searchTerm) {
		const term = String(query.searchTerm);
		conditions.push({
			OR: [
				{ comment: { contains: term, mode: "insensitive" } },
				{ property: { title: { contains: term, mode: "insensitive" } } },
				{ property: { city: { contains: term, mode: "insensitive" } } },
				{ author: { email: { contains: term, mode: "insensitive" } } },
				{ author: { firstName: { contains: term, mode: "insensitive" } } },
				{ author: { lastName: { contains: term, mode: "insensitive" } } },
			],
		});
	}

	assertUuidFilter(query.propertyId, "propertyId");
	if (query.propertyId) {
		conditions.push({ propertyId: String(query.propertyId) });
	}

	assertUuidFilter(query.bookingId, "bookingId");
	if (query.bookingId) {
		conditions.push({ bookingId: String(query.bookingId) });
	}

	assertUuidFilter(query.authorId, "authorId");
	if (query.authorId) {
		conditions.push({ authorId: String(query.authorId) });
	}

	const ratingMin = parseRatingFilter(query.ratingMin, "ratingMin");
	const ratingMax = parseRatingFilter(query.ratingMax, "ratingMax");
	if (
		ratingMin !== undefined &&
		ratingMax !== undefined &&
		ratingMin > ratingMax
	) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"ratingMin cannot be greater than ratingMax",
		);
	}
	if (ratingMin !== undefined) {
		conditions.push({ rating: { gte: ratingMin } });
	}
	if (ratingMax !== undefined) {
		conditions.push({ rating: { lte: ratingMax } });
	}

	return { AND: conditions } satisfies Prisma.ReviewWhereInput;
};

const listReviews = async (
	query: IQuery,
	base: Prisma.ReviewWhereInput,
	allowStatusFilter: boolean,
) => {
	const { page, limit, skip, sortBy, sortOrder } = paginateReviews(query);
	const where = buildReviewWhere(query, base, allowStatusFilter);

	const [total, reviews] = await Promise.all([
		prisma.review.count({ where }),
		prisma.review.findMany({
			where,
			include: reviewInclude,
			skip,
			take: limit,
			orderBy: { [sortBy]: sortOrder },
		}),
	]);

	return {
		data: reviews,
		meta: buildPaginationMeta(page, limit, total),
	};
};

/** Public feed — sudhu PUBLISHED review (optional ?propertyId= filter). */
const getPublicReviews = async (query: IQuery) =>
	listReviews(query, { status: ReviewStatus.PUBLISHED }, false);

/** Author er nijer review gulo (sob status). */
const getMyReviews = async (authorId: string, query: IQuery) =>
	listReviews(query, { authorId }, true);

/** ADMIN er jonno sob review — moderation queue shoho. */
const getAllReviews = async (query: IQuery) => listReviews(query, {}, true);

/** Ekta property er PUBLISHED review gulo. */
const getPropertyReviews = async (propertyId: string, query: IQuery) => {
	assertUuid(propertyId, "propertyId");

	const property = await prisma.property.findUnique({
		where: { id: propertyId },
		select: { id: true },
	});

	if (!property) {
		throw new AppError(httpStatus.NOT_FOUND, "Property not found");
	}

	return listReviews(
		query,
		{
			propertyId,
			status: ReviewStatus.PUBLISHED,
		},
		false,
	);
};

/** Property er rating summary — sudhu PUBLISHED review er upor hisab. */
const getPropertyRatingSummary = async (
	requester: Requester | null,
	propertyId: string,
) => {
	assertUuid(propertyId, "propertyId");

	const property = await prisma.property.findUnique({
		where: { id: propertyId },
		select: { id: true, status: true, ownerId: true },
	});

	if (!property) {
		throw new AppError(httpStatus.NOT_FOUND, "Property not found");
	}

	// Unpublished property er summary owner/admin chara dekha jabe na (property detail er moto)
	const isOwner = requester?.userId === property.ownerId;
	const isAdmin = requester?.role === Role.ADMIN;
	if (property.status !== ListingStatus.PUBLISHED && !isOwner && !isAdmin) {
		throw new AppError(httpStatus.NOT_FOUND, "Property not found");
	}

	const where: Prisma.ReviewWhereInput = {
		propertyId,
		status: ReviewStatus.PUBLISHED,
	};

	const [aggregate, groups] = await Promise.all([
		prisma.review.aggregate({
			where,
			_avg: { rating: true },
			_count: { rating: true },
		}),
		prisma.review.groupBy({
			by: ["rating"],
			where,
			_count: { rating: true },
		}),
	]);

	const distribution: Record<string, number> = {
		"1": 0,
		"2": 0,
		"3": 0,
		"4": 0,
		"5": 0,
	};
	for (const group of groups) {
		distribution[String(group.rating)] = group._count.rating;
	}

	const totalReviews = aggregate._count.rating;
	const averageRating = aggregate._avg.rating
		? Math.round(aggregate._avg.rating * 10) / 10
		: null;

	return {
		propertyId,
		totalReviews,
		averageRating,
		distribution,
	};
};

const getReviewById = async (requester: Requester | null, id: string) => {
	const review = await prisma.review.findUnique({
		where: { id },
		include: reviewInclude,
	});

	if (!review) {
		throw new AppError(httpStatus.NOT_FOUND, "Review not found");
	}

	if (review.status !== ReviewStatus.PUBLISHED) {
		const isAuthor = requester?.userId === review.authorId;
		const isPropertyOwner = requester?.userId === review.property.ownerId;
		const isAdmin = requester?.role === Role.ADMIN;

		// Unpublished review author/owner/admin chara karor dekha jabe na —
		// 403 na diye 404, jate existence leak na hoy (property detail er moto)
		if (!isAuthor && !isPropertyOwner && !isAdmin) {
			throw new AppError(httpStatus.NOT_FOUND, "Review not found");
		}
	}

	return review;
};

/** Author nije edit korbe — sudhu PENDING review (publish hole frozen). */
const updateReview = async (
	authorId: string,
	id: string,
	payload: UpdateReviewPayload,
) => {
	const review = await getReviewOrThrow(id);

	if (review.authorId !== authorId) {
		throw new AppError(
			httpStatus.FORBIDDEN,
			"You can only edit your own reviews",
		);
	}

	if (review.status !== ReviewStatus.PENDING) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`Only a pending review can be edited. Current status: ${review.status}`,
		);
	}

	await prisma.review.update({
		where: { id },
		data: {
			rating: payload.rating,
			// Khali comment pathale clear kore dao (null), undefined hole untouched thakbe
			comment:
				payload.comment === undefined ? undefined : payload.comment || null,
		},
	});

	return getReviewWithInclude(id);
};

/** Author nije delete korbe — sudhu PENDING review. Published review
 * sorano jabe na, admin chaile HIDDEN korte parbe. */
const deleteReview = async (authorId: string, id: string) => {
	const review = await getReviewOrThrow(id);

	if (review.authorId !== authorId) {
		throw new AppError(
			httpStatus.FORBIDDEN,
			"You can only delete your own reviews",
		);
	}

	if (review.status !== ReviewStatus.PENDING) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`Only a pending review can be deleted. Current status: ${review.status}`,
		);
	}

	await prisma.review.delete({ where: { id } });
};

/** Property owner published review te public response dibe. */
const respondToReview = async (
	ownerId: string,
	id: string,
	payload: RespondReviewPayload,
) => {
	const review = await getReviewOrThrow(id);

	if (review.property.ownerId !== ownerId) {
		throw new AppError(
			httpStatus.FORBIDDEN,
			"You can only respond to reviews of your own properties",
		);
	}

	if (review.status !== ReviewStatus.PUBLISHED) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"You can only respond to a published review",
		);
	}

	await prisma.$transaction(async (tx) => {
		await tx.review.update({
			where: { id },
			data: {
				ownerResponse: payload.ownerResponse,
				ownerRespondedAt: new Date(),
			},
		});

		await tx.notification.create({
			data: {
				userId: review.authorId,
				type: NotificationType.REVIEW,
				title: "Property owner responded to your review",
				body: `The owner of "${review.property.title}" responded to your review.`,
				data: {
					reviewId: id,
					bookingId: review.bookingId,
					propertyId: review.propertyId,
				},
			},
		});
	});

	return getReviewWithInclude(id);
};

/** ADMIN moderation — PENDING review PUBLISHED ba HIDDEN hobe. */
const moderateReview = async (
	adminId: string,
	id: string,
	payload: ModerateReviewPayload,
	ipAddress?: string,
) => {
	const review = await getReviewOrThrow(id);

	if (review.status !== ReviewStatus.PENDING) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`This review has already been moderated (status: ${review.status})`,
		);
	}

	const isPublished = payload.status === ReviewStatus.PUBLISHED;

	await prisma.$transaction(async (tx) => {
		await tx.review.update({
			where: { id },
			data: { status: payload.status },
		});

		await tx.notification.create({
			data: {
				userId: review.authorId,
				type: NotificationType.REVIEW,
				title: isPublished
					? "Your review is now published"
					: "Your review was hidden",
				body: isPublished
					? `Your ${review.rating}-star review for "${review.property.title}" is now visible to everyone.`
					: `Your review for "${review.property.title}" was hidden by an admin moderation.`,
				data: {
					reviewId: id,
					bookingId: review.bookingId,
					propertyId: review.propertyId,
					status: payload.status,
				},
			},
		});

		await tx.adminAuditLog.create({
			data: {
				actorId: adminId,
				action: isPublished ? "REVIEW_PUBLISHED" : "REVIEW_HIDDEN",
				targetType: AdminAuditType.REVIEW,
				targetId: id,
				details: {
					authorId: review.authorId,
					propertyId: review.propertyId,
					bookingId: review.bookingId,
					rating: review.rating,
				},
				ipAddress,
			},
		});
	});

	return getReviewWithInclude(id);
};

export const ReviewService = {
	createReview,
	getPublicReviews,
	getMyReviews,
	getAllReviews,
	getPropertyReviews,
	getPropertyRatingSummary,
	getReviewById,
	updateReview,
	deleteReview,
	respondToReview,
	moderateReview,
};
