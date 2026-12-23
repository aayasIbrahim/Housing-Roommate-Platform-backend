import type {
	FurnishingStatus,
	ListingStatus,
	PropertyType,
	RentalPeriod,
} from "../../../generated/prisma/enums";

export type CreatePropertyPayload = {
	title: string;
	description: string;
	propertyType: PropertyType;
	furnishing?: FurnishingStatus;
	addressLine: string;
	city: string;
	region?: string;
	postalCode?: string;
	countryCode: string;
	latitude?: number;
	longitude?: number;
	bedrooms: number;
	bathrooms: number;
	maxOccupants: number;
	rentAmount: number;
	currency: string;
	rentalPeriod: RentalPeriod;
	securityDeposit?: number;
	minimumStay?: number;
	availableFrom?: Date;
	houseRules?: string;
	amenities: string[];
};

export type UpdatePropertyPayload = Partial<CreatePropertyPayload>;

export type ReviewPropertyPayload = {
	status: Extract<ListingStatus, "PUBLISHED" | "REJECTED">;
	rejectionReason?: string;
};

export type UpdatePropertyImagePayload = {
	altText?: string;
	isPrimary?: boolean;
	sortOrder?: number;
};

export type Requester = {
	userId: string;
	role: string;
};
