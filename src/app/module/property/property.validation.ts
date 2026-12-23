import z from "zod";
import {
	FurnishingStatus,
	ListingStatus,
	PropertyType,
	RentalPeriod,
} from "../../../generated/prisma/enums";

const uppercaseCode = (length: number, label: string) =>
	z
		.string({ error: `${label} is required` })
		.trim()
		.length(length, `${label} must be ${length} characters`)
		.transform((value) => value.toUpperCase());

export const createPropertySchema = z.object({
	title: z
		.string({ error: "Title is required" })
		.trim()
		.min(1, "Title is required")
		.max(180),
	description: z
		.string({ error: "Description is required" })
		.trim()
		.min(1, "Description is required")
		.max(5000),
	propertyType: z.enum(Object.values(PropertyType), {
		error: `Property type must be one of: ${Object.values(PropertyType).join(", ")}`,
	}),
	furnishing: z.enum(Object.values(FurnishingStatus)).optional(),
	addressLine: z
		.string({ error: "Address line is required" })
		.trim()
		.min(1, "Address line is required")
		.max(255),
	city: z
		.string({ error: "City is required" })
		.trim()
		.min(1, "City is required")
		.max(100),
	region: z.string().trim().max(100).optional(),
	postalCode: z.string().trim().max(32).optional(),
	countryCode: uppercaseCode(2, "Country code").refine(
		(value) => /^[A-Z]{2}$/.test(value),
		"Country code must be a 2-letter code (e.g. BD, US)",
	),
	latitude: z.number().min(-90).max(90).optional(),
	longitude: z.number().min(-180).max(180).optional(),
	bedrooms: z.number().int().min(0).max(50).default(1),
	// Decimal(3,1): supports one decimal place
	bathrooms: z.number().min(0).max(99.9).default(1),
	maxOccupants: z.number().int().min(1).max(100).default(1),
	rentAmount: z
		.number({ error: "Rent amount is required" })
		.positive("Rent amount must be greater than 0")
		.max(9999999999.99),
	currency: uppercaseCode(3, "Currency")
		.default("USD")
		.refine(
			(value) => /^[A-Z]{3}$/.test(value),
			"Currency must be a 3-letter code (e.g. USD, BDT)",
		),
	rentalPeriod: z.enum(Object.values(RentalPeriod)).default("MONTHLY"),
	securityDeposit: z.number().min(0).max(9999999999.99).optional(),
	minimumStay: z.number().int().min(1).max(3650).optional(),
	availableFrom: z.coerce.date().optional(),
	houseRules: z.string().trim().max(2000).optional(),
	amenities: z.array(z.string().trim().min(1).max(50)).max(50).default([]),
});

// Every field is optional, but an empty body is not allowed
export const updatePropertySchema = createPropertySchema
	.partial()
	.refine((data) => Object.keys(data).length > 0, {
		message: "Provide at least one field to update",
	});

export const reviewPropertySchema = z
	.object({
		status: z.enum([ListingStatus.PUBLISHED, ListingStatus.REJECTED], {
			error: "Status must be PUBLISHED or REJECTED",
		}),
		rejectionReason: z.string().trim().max(2000).optional(),
	})
	.refine(
		(data) =>
			data.status !== ListingStatus.REJECTED || Boolean(data.rejectionReason),
		{
			message: "Rejection reason is required when rejecting a property",
			path: ["rejectionReason"],
		},
	);

export const addPropertyImagesSchema = z.object({
	altText: z.string().trim().max(255).optional(),
});

export const updatePropertyImageSchema = z
	.object({
		altText: z.string().trim().max(255).optional(),
		isPrimary: z.boolean().optional(),
		sortOrder: z.number().int().min(0).optional(),
	})
	.refine((data) => Object.keys(data).length > 0, {
		message: "Provide at least one field to update",
	});
