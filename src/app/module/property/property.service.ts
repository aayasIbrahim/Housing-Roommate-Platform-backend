import httpStatus from "http-status";
import {
	AdminAuditType,
	FurnishingStatus,
	ListingStatus,
	NotificationType,
	PropertyType,
	RentalPeriod,
	Role,
} from "../../../generated/prisma/enums";
import type { Prisma } from "../../../generated/prisma/client";
import type { IQuery } from "../../interfaces";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import { buildPaginationMeta } from "../../utils/pagination";
import {
	deleteFromCloudinary,
	uploadToCloudinary,
} from "../ownerApplication/ownerApplication.utils";
import type {
	CreatePropertyPayload,
	Requester,
	ReviewPropertyPayload,
	UpdatePropertyImagePayload,
	UpdatePropertyPayload,
} from "./property.interface";
import { paginateProperties, propertyInclude } from "./property.utils";

// Owner nije edit korte parbe sudhu ei status gulo te —
// PENDING_REVIEW frozen, PUBLISHED age PAUSED korte hobe
const EDITABLE_STATUSES: ListingStatus[] = [
	ListingStatus.DRAFT,
	ListingStatus.REJECTED,
	ListingStatus.PAUSED,
];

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

const parseNumberFilter = (value: unknown, field: string) => {
	if (value === undefined) return undefined;
	const parsed = Number(value);
	if (Number.isNaN(parsed)) {
		throw new AppError(httpStatus.BAD_REQUEST, `${field} must be a number`);
	}
	return parsed;
};

/** Public/own/admin — sob list er common filter. AND array diye build
 * kori karon searchTerm ar availableFrom dutoi OR condition use kore. */
const buildPropertyWhere = (query: IQuery, base: Prisma.PropertyWhereInput) => {
	const conditions: Prisma.PropertyWhereInput[] = [base];

	if (query.searchTerm) {
		const term = String(query.searchTerm);
		conditions.push({
			OR: [
				{ title: { contains: term, mode: "insensitive" } },
				{ description: { contains: term, mode: "insensitive" } },
				{ addressLine: { contains: term, mode: "insensitive" } },
				{ city: { contains: term, mode: "insensitive" } },
			],
		});
	}

	if (query.city) {
		conditions.push({
			city: { equals: String(query.city), mode: "insensitive" },
		});
	}

	assertEnumFilter(
		query.propertyType,
		Object.values(PropertyType),
		"propertyType",
	);
	if (query.propertyType) {
		conditions.push({ propertyType: query.propertyType as PropertyType });
	}

	assertEnumFilter(
		query.furnishing,
		Object.values(FurnishingStatus),
		"furnishing",
	);
	if (query.furnishing) {
		conditions.push({ furnishing: query.furnishing as FurnishingStatus });
	}

	assertEnumFilter(
		query.rentalPeriod,
		Object.values(RentalPeriod),
		"rentalPeriod",
	);
	if (query.rentalPeriod) {
		conditions.push({ rentalPeriod: query.rentalPeriod as RentalPeriod });
	}

	if (query.currency) {
		conditions.push({
			currency: { equals: String(query.currency), mode: "insensitive" },
		});
	}

	const bedrooms = parseNumberFilter(query.bedrooms, "bedrooms");
	if (bedrooms !== undefined) {
		conditions.push({ bedrooms: { gte: Math.trunc(bedrooms) } });
	}

	const maxOccupants = parseNumberFilter(query.maxOccupants, "maxOccupants");
	if (maxOccupants !== undefined) {
		conditions.push({ maxOccupants: { gte: Math.trunc(maxOccupants) } });
	}

	const minRent = parseNumberFilter(query.minRent, "minRent");
	const maxRent = parseNumberFilter(query.maxRent, "maxRent");
	if (minRent !== undefined && maxRent !== undefined && minRent > maxRent) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"minRent cannot be greater than maxRent",
		);
	}
	if (minRent !== undefined) {
		conditions.push({ rentAmount: { gte: minRent } });
	}
	if (maxRent !== undefined) {
		conditions.push({ rentAmount: { lte: maxRent } });
	}

	if (query.availableFrom) {
		const date = new Date(String(query.availableFrom));
		if (Number.isNaN(date.getTime())) {
			throw new AppError(
				httpStatus.BAD_REQUEST,
				"availableFrom must be a valid date",
			);
		}
		// availableFrom null mane — jekono somoye available
		conditions.push({
			OR: [{ availableFrom: { lte: date } }, { availableFrom: null }],
		});
	}

	if (query.amenities) {
		const amenities = String(query.amenities)
			.split(",")
			.map((a) => a.trim())
			.filter(Boolean);
		if (amenities.length > 0) {
			conditions.push({ amenities: { hasEvery: amenities } });
		}
	}

	return { AND: conditions } satisfies Prisma.PropertyWhereInput;
};

const listProperties = async (
	query: IQuery,
	base: Prisma.PropertyWhereInput,
) => {
	const { page, limit, skip, sortBy, sortOrder } = paginateProperties(query);
	const where = buildPropertyWhere(query, base);

	const [total, properties] = await Promise.all([
		prisma.property.count({ where }),
		prisma.property.findMany({
			where,
			include: propertyInclude,
			skip,
			take: limit,
			orderBy: { [sortBy]: sortOrder },
		}),
	]);

	return {
		data: properties,
		meta: buildPaginationMeta(page, limit, total),
	};
};

/** Owner er nijer property — na thakle 404, onno karor hole 403. */
const getOwnProperty = async (userId: string, id: string) => {
	const property = await prisma.property.findUnique({
		where: { id },
		select: { id: true, ownerId: true, status: true },
	});

	if (!property) {
		throw new AppError(httpStatus.NOT_FOUND, "Property not found");
	}

	if (property.ownerId !== userId) {
		throw new AppError(
			httpStatus.FORBIDDEN,
			"You can only manage your own properties",
		);
	}

	return property;
};

const getOwnEditableProperty = async (userId: string, id: string) => {
	const property = await getOwnProperty(userId, id);

	if (!EDITABLE_STATUSES.includes(property.status)) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`Property can only be edited in ${EDITABLE_STATUSES.join(", ")} status. Current status: ${property.status}`,
		);
	}

	return property;
};

/** Chobi gulo Cloudinary te upload kore DB te row banay. Ekta upload
 * fail hole baki successful upload gulo Cloudinary theke clean kore
 * dey (orphan file jate na pore). */
const uploadPropertyImages = async (
	propertyId: string,
	files: Express.Multer.File[],
	altText?: string,
) => {
	const uploadResults = await Promise.allSettled(
		files.map((file) =>
			uploadToCloudinary(file.buffer, `housing/properties/${propertyId}`),
		),
	);

	const uploadedFiles = uploadResults
		.filter((result) => result.status === "fulfilled")
		.map((result) => result.value);

	const failedUpload = uploadResults.find(
		(result): result is PromiseRejectedResult => result.status === "rejected",
	);

	if (failedUpload) {
		await Promise.allSettled(
			uploadedFiles.map((file) => deleteFromCloudinary(file.publicId)),
		);
		throw failedUpload.reason;
	}

	try {
		return await prisma.$transaction(async (tx) => {
			const existingImages = await tx.propertyImage.findMany({
				where: { propertyId },
				select: { isPrimary: true, sortOrder: true },
			});

			const firstSortOrder = existingImages.length
				? Math.max(...existingImages.map((i) => i.sortOrder)) + 1
				: 0;
			const hasPrimary = existingImages.some((i) => i.isPrimary);

			return tx.propertyImage.createManyAndReturn({
				data: uploadedFiles.map((file, index) => ({
					propertyId,
					url: file.url,
					publicId: file.publicId,
					altText: altText || undefined,
					isPrimary: !hasPrimary && index === 0,
					sortOrder: firstSortOrder + index,
				})),
			});
		});
	} catch (error) {
		await Promise.allSettled(
			uploadedFiles.map((file) => deleteFromCloudinary(file.publicId)),
		);
		throw error;
	}
};

/** OWNER notun listing banabe — surute DRAFT hisebe. */
const createProperty = async (
	userId: string,
	payload: CreatePropertyPayload,
	files: Express.Multer.File[] = [],
) => {
	const property = await prisma.property.create({
		data: {
			ownerId: userId,
			title: payload.title,
			description: payload.description,
			propertyType: payload.propertyType,
			furnishing: payload.furnishing,
			addressLine: payload.addressLine,
			city: payload.city,
			region: payload.region,
			postalCode: payload.postalCode,
			countryCode: payload.countryCode,
			latitude: payload.latitude,
			longitude: payload.longitude,
			bedrooms: payload.bedrooms,
			bathrooms: payload.bathrooms,
			maxOccupants: payload.maxOccupants,
			rentAmount: payload.rentAmount,
			currency: payload.currency,
			rentalPeriod: payload.rentalPeriod,
			securityDeposit: payload.securityDeposit,
			minimumStay: payload.minimumStay,
			availableFrom: payload.availableFrom,
			houseRules: payload.houseRules,
			amenities: payload.amenities,
		},
		include: propertyInclude,
	});

	if (files.length > 0) {
		try {
			await uploadPropertyImages(property.id, files);
		} catch (error) {
			// Chobi upload fail hole just-created DRAFT ta discard koro,
			// na hole adhoora listing pore thakbe.
			await prisma.property.delete({ where: { id: property.id } });
			throw error;
		}

		return getPropertyById({ userId, role: Role.OWNER }, property.id);
	}

	return property;
};

/** Public listing — sudhu PUBLISHED gulo sobar jonno. */
const getPublicProperties = async (query: IQuery) =>
	listProperties(query, { status: ListingStatus.PUBLISHED });

/** Owner er nijer sob listing (sob status). */
const getMyProperties = async (userId: string, query: IQuery) => {
	assertEnumFilter(query.status, Object.values(ListingStatus), "status");
	return listProperties(query, {
		ownerId: userId,
		...(query.status ? { status: query.status as ListingStatus } : {}),
	});
};

/** ADMIN er jonno sob listing — review queue (?status=PENDING_REVIEW) shoho. */
const getAllProperties = async (query: IQuery) => {
	assertEnumFilter(query.status, Object.values(ListingStatus), "status");
	return listProperties(query, {
		...(query.status ? { status: query.status as ListingStatus } : {}),
	});
};

const getPropertyById = async (requester: Requester | null, id: string) => {
	const property = await prisma.property.findUnique({
		where: { id },
		include: propertyInclude,
	});

	if (!property) {
		throw new AppError(httpStatus.NOT_FOUND, "Property not found");
	}

	const isOwner = requester?.userId === property.ownerId;
	const isAdmin = requester?.role === Role.ADMIN;

	// Unpublished listing owner/admin chara karor dekha jabe na —
	// 403 na diye 404, jate existence leak na hoy.
	if (property.status !== ListingStatus.PUBLISHED && !isOwner && !isAdmin) {
		throw new AppError(httpStatus.NOT_FOUND, "Property not found");
	}

	// Public view count barbe — owner/admin er preview te na
	if (property.status === ListingStatus.PUBLISHED && !isOwner && !isAdmin) {
		return prisma.property.update({
			where: { id },
			data: { viewsCount: { increment: 1 } },
			include: propertyInclude,
		});
	}

	return property;
};

const updateProperty = async (
	userId: string,
	id: string,
	payload: UpdatePropertyPayload,
) => {
	await getOwnEditableProperty(userId, id);

	return prisma.property.update({
		where: { id },
		data: {
			title: payload.title,
			description: payload.description,
			propertyType: payload.propertyType,
			furnishing: payload.furnishing,
			addressLine: payload.addressLine,
			city: payload.city,
			region: payload.region,
			postalCode: payload.postalCode,
			countryCode: payload.countryCode,
			latitude: payload.latitude,
			longitude: payload.longitude,
			bedrooms: payload.bedrooms,
			bathrooms: payload.bathrooms,
			maxOccupants: payload.maxOccupants,
			rentAmount: payload.rentAmount,
			currency: payload.currency,
			rentalPeriod: payload.rentalPeriod,
			securityDeposit: payload.securityDeposit,
			minimumStay: payload.minimumStay,
			availableFrom: payload.availableFrom,
			houseRules: payload.houseRules,
			amenities: payload.amenities,
		},
		include: propertyInclude,
	});
};

/** DRAFT/REJECTED theke admin review er jonno pathano. Kompokkhe
 * ekta chobi lagbe — chobi chara listing review te jabe na. */
const submitForReview = async (userId: string, id: string) => {
	const property = await getOwnProperty(userId, id);

	if (
		property.status !== ListingStatus.DRAFT &&
		property.status !== ListingStatus.REJECTED
	) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`Only a draft or rejected property can be submitted for review. Current status: ${property.status}`,
		);
	}

	const imageCount = await prisma.propertyImage.count({
		where: { propertyId: id },
	});

	if (imageCount === 0) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"Add at least one photo before submitting for review",
		);
	}

	const updated = await prisma.$transaction(async (tx) => {
		const updatedProperty = await tx.property.update({
			where: { id },
			data: {
				status: ListingStatus.PENDING_REVIEW,
				rejectionReason: null,
				reviewedById: null,
				reviewedAt: null,
			},
			include: propertyInclude,
		});

		const admins = await tx.user.findMany({
			where: { role: Role.ADMIN },
			select: { id: true },
		});

		if (admins.length > 0) {
			await tx.notification.createMany({
				data: admins.map((admin) => ({
					userId: admin.id,
					type: NotificationType.LISTING,
					title: "New property pending review",
					body: "A property listing has been submitted for review. Please review it.",
					data: { propertyId: id },
				})),
			});
		}

		return updatedProperty;
	});

	return updated;
};

/** PUBLISHED theke PAUSED — samoyik bhabe listing lukano. */
const pauseProperty = async (userId: string, id: string) => {
	const property = await getOwnProperty(userId, id);

	if (property.status !== ListingStatus.PUBLISHED) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`Only a published property can be paused. Current status: ${property.status}`,
		);
	}

	return prisma.property.update({
		where: { id },
		data: { status: ListingStatus.PAUSED },
		include: propertyInclude,
	});
};

/** PAUSED theke abar PUBLISHED — admin review charai (pause owner nije korechilo). */
const resumeProperty = async (userId: string, id: string) => {
	const property = await getOwnProperty(userId, id);

	if (property.status !== ListingStatus.PAUSED) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`Only a paused property can be resumed. Current status: ${property.status}`,
		);
	}

	return prisma.property.update({
		where: { id },
		data: { status: ListingStatus.PUBLISHED },
		include: propertyInclude,
	});
};

/** Permanently off — RENTED chara jekono status theke archive kora jabe. */
const archiveProperty = async (userId: string, id: string) => {
	const property = await getOwnProperty(userId, id);

	if (property.status === ListingStatus.ARCHIVED) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"This property is already archived",
		);
	}

	if (property.status === ListingStatus.RENTED) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"A rented property cannot be archived. Complete or cancel the booking first",
		);
	}

	return prisma.property.update({
		where: { id },
		data: { status: ListingStatus.ARCHIVED },
		include: propertyInclude,
	});
};

/** Hard delete — sudhu DRAFT (booking/favorite ekhono hote pareni). */
const deleteProperty = async (userId: string, id: string) => {
	const property = await getOwnProperty(userId, id);

	if (property.status !== ListingStatus.DRAFT) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`Only a draft property can be deleted. Use archive for ${property.status} properties`,
		);
	}

	const images = await prisma.propertyImage.findMany({
		where: { propertyId: id },
		select: { publicId: true },
	});

	await Promise.allSettled(
		images.map((image) => deleteFromCloudinary(image.publicId)),
	);

	// PropertyImage gulo onDelete: Cascade diye delete hobe.
	await prisma.property.delete({ where: { id } });
};

/** ADMIN review — approve hole PUBLISHED, reject hole REJECTED. */
const reviewProperty = async (
	adminId: string,
	id: string,
	payload: ReviewPropertyPayload,
	ipAddress?: string,
) => {
	const property = await prisma.property.findUnique({
		where: { id },
		select: { id: true, status: true, ownerId: true, title: true },
	});

	if (!property) {
		throw new AppError(httpStatus.NOT_FOUND, "Property not found");
	}

	if (property.status !== ListingStatus.PENDING_REVIEW) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			`This property is not pending review (status: ${property.status})`,
		);
	}

	if (payload.status === ListingStatus.REJECTED && !payload.rejectionReason) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"Rejection reason is required when rejecting a property",
		);
	}

	const isPublished = payload.status === ListingStatus.PUBLISHED;

	await prisma.$transaction(async (tx) => {
		await tx.property.update({
			where: { id },
			data: {
				status: payload.status,
				reviewedById: adminId,
				reviewedAt: new Date(),
				publishedAt: isPublished ? new Date() : undefined,
				rejectionReason: isPublished ? null : payload.rejectionReason,
			},
		});

		await tx.notification.create({
			data: {
				userId: property.ownerId,
				type: NotificationType.LISTING,
				title: isPublished
					? "Your property listing is live"
					: "Your property listing was rejected",
				body: isPublished
					? `"${property.title}" is now published and visible to seekers.`
					: `"${property.title}" was rejected. Reason: ${payload.rejectionReason}`,
				data: { propertyId: id, status: payload.status },
			},
		});

		await tx.adminAuditLog.create({
			data: {
				actorId: adminId,
				action: isPublished ? "PROPERTY_PUBLISHED" : "PROPERTY_REJECTED",
				targetType: AdminAuditType.PROPERTY,
				targetId: id,
				details: {
					ownerId: property.ownerId,
					rejectionReason: payload.rejectionReason ?? null,
				},
				ipAddress,
			},
		});
	});

	return getPropertyById({ userId: adminId, role: Role.ADMIN }, id);
};

const addPropertyImages = async (
	userId: string,
	propertyId: string,
	files: Express.Multer.File[],
	altText?: string,
) => {
	if (!files?.length) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"No files uploaded. Send images with the form field name 'images'.",
		);
	}

	await getOwnEditableProperty(userId, propertyId);

	return uploadPropertyImages(propertyId, files, altText);
};

const updatePropertyImage = async (
	userId: string,
	propertyId: string,
	imageId: string,
	payload: UpdatePropertyImagePayload,
) => {
	await getOwnEditableProperty(userId, propertyId);

	const image = await prisma.propertyImage.findUnique({
		where: { id: imageId },
		select: { id: true, propertyId: true },
	});

	if (!image || image.propertyId !== propertyId) {
		throw new AppError(httpStatus.NOT_FOUND, "Property image not found");
	}

	return prisma.$transaction(async (tx) => {
		if (payload.isPrimary) {
			await tx.propertyImage.updateMany({
				where: { propertyId, id: { not: imageId } },
				data: { isPrimary: false },
			});
		}

		return tx.propertyImage.update({
			where: { id: imageId },
			data: {
				altText: payload.altText,
				isPrimary: payload.isPrimary,
				sortOrder: payload.sortOrder,
			},
		});
	});
};

const removePropertyImage = async (
	userId: string,
	propertyId: string,
	imageId: string,
) => {
	await getOwnEditableProperty(userId, propertyId);

	const image = await prisma.propertyImage.findUnique({
		where: { id: imageId },
		include: { property: { select: { id: true } } },
	});

	if (!image || image.propertyId !== propertyId) {
		throw new AppError(httpStatus.NOT_FOUND, "Property image not found");
	}

	await deleteFromCloudinary(image.publicId);

	await prisma.$transaction(async (tx) => {
		await tx.propertyImage.delete({ where: { id: imageId } });

		// Primary chobi delete hole porer chobi take primary baniye dao
		if (image.isPrimary) {
			const nextImage = await tx.propertyImage.findFirst({
				where: { propertyId },
				orderBy: { sortOrder: "asc" },
				select: { id: true },
			});

			if (nextImage) {
				await tx.propertyImage.update({
					where: { id: nextImage.id },
					data: { isPrimary: true },
				});
			}
		}
	});
};

export const PropertyService = {
	createProperty,
	getPublicProperties,
	getMyProperties,
	getAllProperties,
	getPropertyById,
	updateProperty,
	submitForReview,
	pauseProperty,
	resumeProperty,
	archiveProperty,
	deleteProperty,
	reviewProperty,
	addPropertyImages,
	updatePropertyImage,
	removePropertyImage,
};
