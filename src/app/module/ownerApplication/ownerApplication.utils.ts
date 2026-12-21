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
 * Buffer Cloudinary te upload kore. Cloudinary env na thakle dev te
 * placeholder URL return kore (OTP email er moto fallback), production
 * e 503 error dey.
 */
export const uploadToCloudinary = async (
  buffer: Buffer,
  folder: string,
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
      { folder, resource_type: "auto" },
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
    await cloudinary.uploader.destroy(publicId, { resource_type: "auto" });
  } catch (error) {
    // DB row delete atkano jabe na — Cloudinary fail holeo row jabe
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
