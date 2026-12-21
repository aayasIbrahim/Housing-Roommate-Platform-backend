import httpStatus from "http-status";
import type { OwnerDocumentType } from "../../../generated/prisma/enums";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import { buildPaginationMeta, getPagination } from "../../utils/pagination";
import type { IQuery } from "../../interfaces";
import type {
  ApplyOwnerPayload,
  Requester,
  ReviewOwnerApplicationPayload,
} from "./ownerApplication.interface";
import {
  deleteFromCloudinary,
  uploadToCloudinary,
} from "./ownerApplication.utils";

const applicationInclude = {
  applicant: {
    select: {
      id: true,
      email: true,
      firstName: true,
      lastName: true,
      phone: true,
      imageUrl: true,
      role: true,
      emailVerified: true,
    },
  },
  reviewedBy: {
    select: { id: true, email: true, firstName: true, lastName: true },
  },
  documents: {
    orderBy: { createdAt: "asc" as const },
  },
};

const VALID_STATUSES = [
  "PENDING",
  "APPROVED",
  "REJECTED",
  "WITHDRAWN",
] as const;

const paginate = (query: IQuery) =>
  getPagination({
    query,
    allowedSortFields: ["createdAt", "updatedAt"],
    defaultSortBy: "createdAt",
    defaultLimit: 10,
    maxLimit: 100,
  });

/** SEEKER account theke owner hobar jonno apply. */
const apply = async (userId: string, payload: ApplyOwnerPayload) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      role: true,
      emailVerified: true,
      emailVerifiedAt: true,
    },
  });

  if (!user) {
    throw new AppError(httpStatus.NOT_FOUND, "User not found");
  }

  if (user.role === "ADMIN") {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "Admin cannot apply to become an owner",
    );
  }

  if (user.role === "OWNER") {
    throw new AppError(httpStatus.BAD_REQUEST, "You are already an owner");
  }

  if (!user.emailVerified) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "Please verify your email first before applying",
    );
  }

  // Ek somoye ekta PENDING application-i thakte parbe (DB te partial
  // unique nai, tai service e check)
  const existingApplication = await prisma.ownerApplication.findFirst({
    where: { applicantId: userId, status: { in: ["PENDING", "APPROVED"] } },
    select: { id: true, status: true },
  });

  if (existingApplication?.status === "PENDING") {
    throw new AppError(
      httpStatus.CONFLICT,
      "You already have a pending owner application",
    );
  }

  if (existingApplication) {
    throw new AppError(
      httpStatus.CONFLICT,
      "You already have an approved owner application",
    );
  }

  const application = await prisma.ownerApplication.create({
    data: {
      applicantId: userId,
      businessName: payload.businessName || undefined,
      message: payload.message || undefined,
      emailVerified: user.emailVerified,
      verifiedAt: user.emailVerifiedAt ?? new Date(),
    },
    include: applicationInclude,
  });

  // Admin der notify koro
  const admins = await prisma.user.findMany({
    where: { role: "ADMIN" },
    select: { id: true },
  });

  if (admins.length > 0) {
    await prisma.notification.createMany({
      data: admins.map((admin) => ({
        userId: admin.id,
        type: "OWNER_APPLICATION" as const,
        title: "New owner application",
        body: "A seeker has applied to become an owner. Please review it.",
        data: { applicationId: application.id },
      })),
    });
  }

  return application;
};

const getMyApplications = async (userId: string, query: IQuery) => {
  const { page, limit, skip, sortBy, sortOrder } = paginate(query);

  const [total, applications] = await Promise.all([
    prisma.ownerApplication.count({ where: { applicantId: userId } }),
    prisma.ownerApplication.findMany({
      where: { applicantId: userId },
      include: applicationInclude,
      skip,
      take: limit,
      orderBy: { [sortBy]: sortOrder },
    }),
  ]);

  return {
    data: applications,
    meta: buildPaginationMeta(page, limit, total),
  };
};

const getApplicationById = async (requester: Requester, id: string) => {
  const application = await prisma.ownerApplication.findUnique({
    where: { id },
    include: applicationInclude,
  });

  if (!application) {
    throw new AppError(httpStatus.NOT_FOUND, "Owner application not found");
  }

  if (
    requester.role !== "ADMIN" &&
    application.applicantId !== requester.userId
  ) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "You don't have permission to access this application",
    );
  }

  return application;
};

const getAllApplications = async (query: IQuery) => {
  const { page, limit, skip, sortBy, sortOrder } = paginate(query);

  const where: Record<string, unknown> = {};

  if (query.status) {
    if (!(VALID_STATUSES as readonly string[]).includes(query.status)) {
      throw new AppError(
        httpStatus.BAD_REQUEST,
        `Invalid status filter. Allowed: ${VALID_STATUSES.join(", ")}`,
      );
    }
    where.status = query.status;
  }

  if (query.searchTerm) {
    where.applicant = {
      OR: [
        { email: { contains: query.searchTerm, mode: "insensitive" as const } },
        {
          firstName: {
            contains: query.searchTerm,
            mode: "insensitive" as const,
          },
        },
      ],
    };
  }

  const [total, applications] = await Promise.all([
    prisma.ownerApplication.count({ where }),
    prisma.ownerApplication.findMany({
      where,
      include: applicationInclude,
      skip,
      take: limit,
      orderBy: { [sortBy]: sortOrder },
    }),
  ]);

  return {
    data: applications,
    meta: buildPaginationMeta(page, limit, total),
  };
};

/** Admin review — approve hole applicant er role OWNER hoye jabe. */
const reviewApplication = async (
  adminId: string,
  id: string,
  payload: ReviewOwnerApplicationPayload,
  ipAddress?: string,
) => {
  const application = await prisma.ownerApplication.findUnique({
    where: { id },
    select: { id: true, status: true, applicantId: true },
  });

  if (!application) {
    throw new AppError(httpStatus.NOT_FOUND, "Owner application not found");
  }

  if (application.status !== "PENDING") {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      `This application has already been reviewed (status: ${application.status})`,
    );
  }

  if (payload.status === "REJECTED" && !payload.rejectionReason) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Rejection reason is required when rejecting an application",
    );
  }

  const isApproved = payload.status === "APPROVED";

  await prisma.$transaction(async (tx) => {
    await tx.ownerApplication.update({
      where: { id },
      data: {
        status: payload.status,
        reviewedById: adminId,
        reviewedAt: new Date(),
        rejectionReason: isApproved ? null : payload.rejectionReason,
      },
    });

    if (isApproved) {
      await tx.user.update({
        where: { id: application.applicantId },
        data: { role: "OWNER" },
      });
    }

    await tx.notification.create({
      data: {
        userId: application.applicantId,
        type: "OWNER_APPLICATION",
        title: isApproved
          ? "Your owner application was approved"
          : "Your owner application was rejected",
        body: isApproved
          ? "Congratulations! You are now an owner. You can start listing properties."
          : `Your owner application was rejected. Reason: ${payload.rejectionReason}`,
        data: { applicationId: id, status: payload.status },
      },
    });

    await tx.adminAuditLog.create({
      data: {
        actorId: adminId,
        action: isApproved
          ? "OWNER_APPLICATION_APPROVED"
          : "OWNER_APPLICATION_REJECTED",
        targetType: "OwnerApplication",
        targetId: id,
        details: {
          applicantId: application.applicantId,
          rejectionReason: payload.rejectionReason ?? null,
        },
        ipAddress,
      },
    });
  });

  return getApplicationById({ userId: adminId, role: "ADMIN" }, id);
};

/** Applicant nije PENDING application withdraw korte parbe. */
const withdrawApplication = async (userId: string, id: string) => {
  const application = await prisma.ownerApplication.findUnique({
    where: { id },
    select: { applicantId: true, status: true },
  });

  if (!application) {
    throw new AppError(httpStatus.NOT_FOUND, "Owner application not found");
  }

  if (application.applicantId !== userId) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "You can only withdraw your own application",
    );
  }

  if (application.status !== "PENDING") {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Only a pending application can be withdrawn",
    );
  }

  return prisma.ownerApplication.update({
    where: { id },
    data: { status: "WITHDRAWN" },
    include: applicationInclude,
  });
};

const getOwnPendingApplication = async (userId: string, id: string) => {
  const application = await prisma.ownerApplication.findUnique({
    where: { id },
    select: { applicantId: true, status: true },
  });

  if (!application) {
    throw new AppError(httpStatus.NOT_FOUND, "Owner application not found");
  }

  if (application.applicantId !== userId) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "You can only manage documents of your own application",
    );
  }

  if (application.status !== "PENDING") {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Documents can only be changed on a pending application",
    );
  }

  return application;
};

const addDocuments = async (
  userId: string,
  applicationId: string,
  files: Express.Multer.File[],
  type: OwnerDocumentType,
) => {
  if (!files?.length) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "No files uploaded. Send files with the form field name 'files'.",
    );
  }

  await getOwnPendingApplication(userId, applicationId);

  const uploadedFiles = await Promise.all(
    files.map((file) =>
      uploadToCloudinary(
        file.buffer,
        `housing/owner-applications/${applicationId}`,
      ),
    ),
  );

  const documents = await Promise.all(
    uploadedFiles.map((file) =>
      prisma.ownerApplicationDocument.create({
        data: {
          applicationId,
          uploadedById: userId,
          type,
          fileUrl: file.url,
          filePublicId: file.publicId,
        },
      }),
    ),
  );

  return documents;
};

const removeDocument = async (
  userId: string,
  applicationId: string,
  documentId: string,
) => {
  const document = await prisma.ownerApplicationDocument.findUnique({
    where: { id: documentId },
    include: {
      application: { select: { applicantId: true, status: true } },
    },
  });

  if (!document || document.applicationId !== applicationId) {
    throw new AppError(httpStatus.NOT_FOUND, "Document not found");
  }

  if (document.application.applicantId !== userId) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "You can only delete documents of your own application",
    );
  }

  if (document.application.status !== "PENDING") {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Documents can only be changed on a pending application",
    );
  }

  await deleteFromCloudinary(document.filePublicId);

  await prisma.ownerApplicationDocument.delete({ where: { id: documentId } });
};

export const OwnerApplicationService = {
  apply,
  getMyApplications,
  getApplicationById,
  getAllApplications,
  reviewApplication,
  withdrawApplication,
  addDocuments,
  removeDocument,
};
