import multer from "multer";
import config from "../config";
import { AppError } from "../utils/AppError";

const storage = multer.memoryStorage();

const allowedMimeTypes = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const imageMimeTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

const createUpload = (mimeTypes: Set<string>, allowedLabel: string) =>
  multer({
    storage,
    limits: {
      fileSize: config.upload_max_file_size_mb * 1024 * 1024,
      files: config.upload_max_files,
    },
    fileFilter: (_req, file, callback) => {
      if (mimeTypes.has(file.mimetype)) {
        callback(null, true);
        return;
      }

      callback(
        new AppError(
          400,
          `Unsupported file type "${file.mimetype}". Allowed types: ${allowedLabel}.`,
        ),
      );
    },
  });

export const upload = createUpload(
  allowedMimeTypes,
  "PDF, DOC, DOCX, JPEG, PNG, WEBP",
);

// Image-only uploader for avatars and property photos (no PDF/DOC).
export const imageUpload = createUpload(imageMimeTypes, "JPEG, PNG, WEBP");
