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

export const upload = multer({
  storage,
  limits: {
    fileSize: config.upload_max_file_size_mb * 1024 * 1024,
    files: config.upload_max_files,
  },
  fileFilter: (_req, file, callback) => {
    if (allowedMimeTypes.has(file.mimetype)) {
      callback(null, true);
      return;
    }

    callback(
      new AppError(
        400,
        `Unsupported file type "${file.mimetype}". Allowed types: PDF, DOC, DOCX, JPEG, PNG, WEBP.`,
      ),
    );
  },
});
