import httpStatus from "http-status";
import {
  AdminAuditType,
  NotificationType,
  OwnerApplicationStatus,
  Role,
  type OwnerDocumentType,
} from "../../../generated/prisma/enums";
import { prisma } from "../../lib/prisma";
import { AppError } from "../../utils/AppError";
import { acquireTxLocks } from "../../utils/dbLock";
import {
  assertDocumentFile,
  sniffOwnerDocumentContentType,
} from "../../utils/fileValidation";
import { buildPaginationMeta, } from "../../utils/pagination";
import { assertEnumFilter } from "../../utils/queryFilters";
import { sendOwnerWelcomeEmail } from "../auth/auth.utils";
import type { IQuery } from "../../interfaces";
import type {
  ApplyOwnerPayload,
  Requester,
  ReviewOwnerApplicationPayload,
} from "./ownerApplication.interface";
import {
  applicationInclude,
  deleteFromCloudinary,
  paginate,
  uploadToCloudinary,

} from "./ownerApplication.utils";


/** Allows a SEEKER account to apply to become an OWNER. */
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

  if (user.role === Role.ADMIN) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "Admin cannot apply to become an owner",
    );
  }

  if (user.role === Role.OWNER) {
    throw new AppError(httpStatus.BAD_REQUEST, "You are already an owner");
  }

  if (!user.emailVerified) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "Please verify your email first before applying",
    );
  }

  // Only one PENDING application should exist at a time. The database has no
  // partial unique constraint, so we serialize applies per user with an
  // advisory lock inside a transaction to prevent concurrent duplicates.
  return prisma.$transaction(async (tx) => {
    await acquireTxLocks(tx, [`owner-application:${userId}`]);

    const existingApplication = await tx.ownerApplication.findFirst({
      where: {
        applicantId: userId,
        status: {
          in: [OwnerApplicationStatus.PENDING, OwnerApplicationStatus.APPROVED],
        },
      },
      select: { id: true, status: true },
    });

    if (existingApplication?.status === OwnerApplicationStatus.PENDING) {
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

    const application = await tx.ownerApplication.create({
      data: {
        applicantId: userId,
        businessName: payload.businessName || undefined,
        message: payload.message || undefined,
        emailVerified: user.emailVerified,
        verifiedAt: user.emailVerifiedAt ?? new Date(),
      },
      include: applicationInclude,
    });

    // Notify administrators
    const admins = await tx.user.findMany({
      where: { role: Role.ADMIN },
      select: { id: true },
    });

    if (admins.length > 0) {
      await tx.notification.createMany({
        data: admins.map((admin) => ({
          userId: admin.id,
          type: NotificationType.OWNER_APPLICATION,
          title: "New owner application",
          body: "A seeker has applied to become an owner. Please review it.",
          data: { applicationId: application.id },
        })),
      });
    }

    return application;
  });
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
    requester.role !== Role.ADMIN &&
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

  assertEnumFilter(query.status, Object.values(OwnerApplicationStatus), "status");

  if (query.status) {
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

/** Admin review — approval changes the applicant's role to OWNER. */
const reviewApplication = async (
  adminId: string,
  id: string,
  payload: ReviewOwnerApplicationPayload,
  ipAddress?: string,
) => {
  const application = await prisma.ownerApplication.findUnique({
    where: { id },
    select: {
      id: true,
      status: true,
      applicantId: true,
      applicant: {
        select: { email: true, firstName: true, status: true },
      },
    },
  });

  if (!application) {
    throw new AppError(httpStatus.NOT_FOUND, "Owner application not found");
  }

  if (application.status !== OwnerApplicationStatus.PENDING) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      `This application has already been reviewed (status: ${application.status})`,
    );
  }

  if (payload.status === OwnerApplicationStatus.REJECTED && !payload.rejectionReason) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Rejection reason is required when rejecting an application",
    );
  }

  const isApproved = payload.status === OwnerApplicationStatus.APPROVED;

  if (isApproved && application.applicant.status !== "ACTIVE") {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Only an active account can be approved as an owner",
    );
  }

  await prisma.$transaction(async (tx) => {
    // Conditional update guards against two admins reviewing concurrently.
    const result = await tx.ownerApplication.updateMany({
      where: { id, status: OwnerApplicationStatus.PENDING },
      data: {
        status: payload.status,
        reviewedById: adminId,
        reviewedAt: new Date(),
        rejectionReason: isApproved ? null : payload.rejectionReason,
      },
    });

    if (result.count === 0) {
      throw new AppError(
        httpStatus.BAD_REQUEST,
        "This application has already been reviewed",
      );
    }

    if (isApproved) {
      await tx.user.update({
        where: { id: application.applicantId },
        data: { role: Role.OWNER },
      });
    }

    await tx.notification.create({
      data: {
        userId: application.applicantId,
        type: NotificationType.OWNER_APPLICATION,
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
        targetType: AdminAuditType.OWNER_APPLICATION,
        targetId: id,
        details: {
          applicantId: application.applicantId,
          rejectionReason: payload.rejectionReason ?? null,
        },
        ipAddress,
      },
    });
  });

  if (isApproved && application.applicant) {
    // Welcome email is best-effort: the approval is already committed, so
    // a mail failure must not fail the request — just log it.
    try {
      await sendOwnerWelcomeEmail({
        firstName: application.applicant.firstName,
        email: application.applicant.email,
      });
    } catch (error) {
      console.error("Failed to send owner welcome email:", error);
    }
  }

  return getApplicationById({ userId: adminId, role: Role.ADMIN }, id);
};

/** The applicant can withdraw their own PENDING application. */
const  withdrawApplication = async (userId: string, id: string) => {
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

  if (application.status !== OwnerApplicationStatus.PENDING) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Only a pending application can be withdrawn",
    );
  }

  return prisma.ownerApplication.update({
    where: { id },
    data: { status: OwnerApplicationStatus.WITHDRAWN },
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

  if (application.status !== OwnerApplicationStatus.PENDING) {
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

  // Validate real file signatures before uploading to Cloudinary.
  for (const file of files) {
    assertDocumentFile(file);
  }

  // If one file upload fails, clean up all successfully uploaded files;
  // otherwise, orphaned files would remain in Cloudinary because database
  // rows have not been created yet.
  const uploadResults = await Promise.allSettled(
    files.map((file) =>
      uploadToCloudinary(
        file.buffer,
        `housing/owner-applications/${applicationId}`,
        // Raw delivery: "auto" stores PDFs as images, and Cloudinary blocks
        // public PDF delivery on such assets (401). Raw files stay fetchable
        // by our authenticated preview endpoint. See getDocumentFile.
        { resourceType: "raw" },
      ),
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

  // Create database rows inside one transaction: if one fails, all rows
  // roll back and the uploaded Cloudinary files are cleaned up.
  try {
    return await prisma.$transaction(async (tx) =>
      Promise.all(
        uploadedFiles.map((file) =>
          tx.ownerApplicationDocument.create({
            data: {
              applicationId,
              uploadedById: userId,
              type,
              fileUrl: file.url,
              filePublicId: file.publicId,
            },
          }),
        ),
      ),
    );
  } catch (error) {
    await Promise.allSettled(
      uploadedFiles.map((file) => deleteFromCloudinary(file.publicId)),
    );
    throw error;
  }
};

/**
 * Discards a just-created application when document upload fails during apply.
 * It cleans up Cloudinary files, database rows (via cascade), and admin
 * notifications so the user can submit a fresh application.
 * This best-effort operation silently returns if the application or owner is missing.
 */
const discardApplication = async (userId: string, applicationId: string) => {
  const application = await prisma.ownerApplication.findUnique({
    where: { id: applicationId },
    select: {
      applicantId: true,
      documents: { select: { filePublicId: true } },
    },
  });

  if (!application || application.applicantId !== userId) {
    return;
  }

  await Promise.allSettled(
    application.documents.map((document) =>
      deleteFromCloudinary(document.filePublicId),
    ),
  );

  await prisma.$transaction(async (tx) => {
    await tx.notification.deleteMany({
      where: {
        type:NotificationType.OWNER_APPLICATION,
        data: { path: ["applicationId"], equals: applicationId },
      },
    });
    // Document rows are deleted through the cascade onDelete relation.
    await tx.ownerApplication.delete({ where: { id: applicationId } });
  });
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

  if (document.application.status !== OwnerApplicationStatus.PENDING) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Documents can only be changed on a pending application",
    );
  }

  await deleteFromCloudinary(document.filePublicId);

  await prisma.ownerApplicationDocument.delete({ where: { id: documentId } });
};

/**
 * Fetches a stored document's bytes for preview/download streaming.
 * Access: ADMIN or the applicant. Cloudinary public URLs cannot be used
 * for previews (PDF delivery is ACL-blocked, raw files download instead),
 * so the browser only ever talks to this authenticated endpoint.
 */
const getDocumentFile = async (
  requester: Requester,
  applicationId: string,
  documentId: string,
) => {
  const document = await prisma.ownerApplicationDocument.findUnique({
    where: { id: documentId },
    include: {
      application: { select: { applicantId: true } },
    },
  });

  if (!document || document.applicationId !== applicationId) {
    throw new AppError(httpStatus.NOT_FOUND, "Document not found");
  }

  if (
    requester.role !== Role.ADMIN &&
    document.application.applicantId !== requester.userId
  ) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "You don't have permission to access this document",
    );
  }

  let upstream: Response;
  try {
    upstream = await fetch(document.fileUrl);
  } catch {
    throw new AppError(
      httpStatus.BAD_GATEWAY,
      "Could not fetch the stored document. Please try again later.",
    );
  }
  if (!upstream.ok) {
    // Legacy documents uploaded as Cloudinary images are ACL-blocked (401)
    // when the original PDF is requested directly.
    throw new AppError(
      httpStatus.BAD_GATEWAY,
      "This document cannot be streamed from storage right now.",
    );
  }

  const buffer = Buffer.from(await upstream.arrayBuffer());
  const sniffed = sniffOwnerDocumentContentType(buffer);
  const baseName =
    document.filePublicId?.split("/").pop()?.replace(/\.[^.]+$/, "") ||
    "document";

  return {
    buffer,
    contentType: sniffed?.contentType ?? "application/octet-stream",
    fileName: sniffed ? `${baseName}.${sniffed.extension}` : baseName,
  };
};

export const OwnerApplicationService = {
  apply,
  discardApplication,
  getMyApplications,
  getApplicationById,
  getAllApplications,
  reviewApplication,
  withdrawApplication,
  addDocuments,
  removeDocument,
  getDocumentFile,
};
