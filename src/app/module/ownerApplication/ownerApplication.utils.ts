import httpStatus from "http-status";
import config from "../../config";
import { cloudinary } from "../../lib/cloudinary";
import { AppError } from "../../utils/AppError";
import { IQuery } from "../../interfaces";
import { getPagination } from "../../utils/pagination";

const isCloudinaryConfigured = (): boolean =>
  Boolean(
    config.cloudinary_cloud_name &&
    config.cloudinary_api_key &&
    config.cloudinary_api_secret,
  );

export type UploadedFile = {
  url: string;
  publicId: string | null;
};

/**
 * Uploads a buffer to Cloudinary. If Cloudinary environment variables are missing,
 * development mode returns a placeholder URL (similar to the OTP email fallback),
 * while production mode returns a 503 error.
 */
export const uploadToCloudinary = async (
  buffer: Buffer,
  folder: string,
  options?: { resourceType?: "auto" | "raw" | "image" },
): Promise<UploadedFile> => {
  if (!isCloudinaryConfigured()) {
    if (config.node_env !== "production") {
      console.log(
        `[DEV ONLY] Cloudinary skip (env missing) — returning placeholder URL for folder: ${folder}`,
      );
      return {
        url: "https://placehold.co/800x600?text=owner-document",
        publicId: null,
      };
    }

    throw new AppError(
      httpStatus.SERVICE_UNAVAILABLE,
      "File upload is not configured. Set CLOUDINARY_* env vars.",
    );
  }

  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      { folder, resource_type: options?.resourceType ?? "auto" },
      (error: any, result: any) => {
        if (error || !result) {
          reject(
            new AppError(
              httpStatus.BAD_GATEWAY,
              "Failed to upload file. Please try again later.",
            ),
          );
          return;
        }

        resolve({
          url: result.secure_url as string,
          publicId: result.public_id as string,
        });
      },
    );

    uploadStream.end(buffer);
  });
};

export const deleteFromCloudinary = async (
  publicId: string | null,
): Promise<void> => {
  if (!publicId || !isCloudinaryConfigured()) {
    return;
  }

  try {
    // Owner documents are stored as "raw"; avatars/property photos as
    // images. Try each type until Cloudinary confirms deletion.
    for (const resourceType of ["raw", "image", "video"] as const) {
      const result = await cloudinary.uploader.destroy(publicId, {
        resource_type: resourceType,
      });
      if (result?.result === "ok") break;
    }
  } catch (error) {
    // Do not block database row deletion; continue even if Cloudinary deletion fails.
    console.error("Failed to delete file from Cloudinary:", error);
  }
};
export const applicationInclude = {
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



export const paginate = (query: IQuery) =>
  getPagination({
    query,
    allowedSortFields: ["createdAt", "updatedAt"],
    defaultSortBy: "createdAt",
    defaultLimit: 10,
    maxLimit: 100,
  });
