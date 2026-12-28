import httpStatus from "http-status";
import { AppError } from "./AppError";

const startsWith = (buffer: Buffer, bytes: number[], offset = 0): boolean =>
	bytes.every((byte, index) => buffer[offset + index] === byte);

/** Sniffs the real file signature instead of trusting the client mimetype. */
export const isSupportedImageBuffer = (buffer: Buffer): boolean => {
	if (!buffer || buffer.length < 12) return false;

	// JPEG: FF D8 FF
	const isJpeg = startsWith(buffer, [0xff, 0xd8, 0xff]);

	// PNG: 89 50 4E 47 0D 0A 1A 0A
	const isPng = startsWith(buffer, [
		0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
	]);

	// WEBP: RIFF .... WEBP
	const isWebp =
		buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
		buffer.subarray(8, 12).toString("ascii") === "WEBP";

	return isJpeg || isPng || isWebp;
};

const isSupportedDocumentBuffer = (buffer: Buffer): boolean => {
	if (!buffer || buffer.length < 4) return false;

	// PDF: %PDF
	const isPdf = buffer.subarray(0, 4).toString("ascii") === "%PDF";

	// Legacy DOC (OLE compound file): D0 CF 11 E0 A1 B1 1A E1
	const isDoc = startsWith(buffer, [
		0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1,
	]);

	// DOCX (ZIP container): PK\x03\x04
	const isDocx = startsWith(buffer, [0x50, 0x4b, 0x03, 0x04]);

	return isPdf || isDoc || isDocx;
};

/**
 * Sniffs the real content type of a stored owner-application document
 * (PDF/DOC/DOCX), used when streaming it back for preview/download.
 * Returns null for anything else.
 */
export const sniffOwnerDocumentContentType = (
	buffer: Buffer,
): { contentType: string; extension: string } | null => {
	if (buffer.subarray(0, 4).toString("ascii") === "%PDF") {
		return { contentType: "application/pdf", extension: "pdf" };
	}
	if (
		buffer.length >= 12 &&
		buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
		buffer.subarray(8, 12).toString("ascii") === "WEBP"
	) {
		return { contentType: "image/webp", extension: "webp" };
	}
	if (startsWith(buffer, [0xff, 0xd8, 0xff])) {
		return { contentType: "image/jpeg", extension: "jpg" };
	}
	if (
		startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
	) {
		return { contentType: "image/png", extension: "png" };
	}
	if (startsWith(buffer, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
		return {
			contentType: "application/msword",
			extension: "doc",
		};
	}
	if (startsWith(buffer, [0x50, 0x4b, 0x03, 0x04])) {
		return {
			contentType:
				"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
			extension: "docx",
		};
	}
	return null;
};

/** Validates that an uploaded image matches its declared/real image format. */
export const assertImageFile = (file: Express.Multer.File): void => {
	const isAllowedMime = ["image/jpeg", "image/png", "image/webp"].includes(
		file.mimetype,
	);

	if (!isAllowedMime || !isSupportedImageBuffer(file.buffer)) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"Please upload a valid image file (JPEG, PNG, or WEBP).",
		);
	}
};

/** Validates that an uploaded owner-application document is a real PDF/DOC/DOCX. */
export const assertDocumentFile = (file: Express.Multer.File): void => {
	const isAllowedMime = [
		"application/pdf",
		"application/msword",
		"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
	].includes(file.mimetype);

	if (!isAllowedMime || !isSupportedDocumentBuffer(file.buffer)) {
		throw new AppError(
			httpStatus.BAD_REQUEST,
			"Please upload a valid document file (PDF, DOC, or DOCX).",
		);
	}
};
