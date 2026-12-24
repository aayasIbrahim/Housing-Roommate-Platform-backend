import type { ReportStatus } from "../../../generated/prisma/enums";

export type CreateReportPayload = {
	reason: string;
	details?: string;
	reportedUserId?: string;
	propertyId?: string;
	bookingId?: string;
};

export type AssignReportPayload = {
	assigneeId: string;
};

export type UpdateReportStatusPayload = {
	status: Extract<ReportStatus, "UNDER_REVIEW" | "RESOLVED" | "DISMISSED">;
	resolution?: string;
};

export type Requester = {
	userId: string;
	role: string;
};
