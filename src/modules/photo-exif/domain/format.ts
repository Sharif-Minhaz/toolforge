import { detectImageFormat } from "@/modules/tools/domain/image-format";
import { STRIPPABLE_FORMATS, type PhotoFormat, type StrippableFormat } from "../types";

/**
 * The container, from its first bytes. A GIF or a BMP is recognised and still
 * answers `null`: neither has an EXIF block for this tool to read.
 */
export function detectPhotoFormat(bytes: Uint8Array): PhotoFormat | null {
    const format = detectImageFormat(bytes);

    return format === "gif" || format === "bmp" ? null : format;
}

export function isStrippable(format: PhotoFormat): format is StrippableFormat {
    return (STRIPPABLE_FORMATS as readonly string[]).includes(format);
}

export const FORMAT_MIME_TYPES: Readonly<Record<PhotoFormat, string>> = {
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    heic: "image/heic",
    avif: "image/avif",
    tiff: "image/tiff",
};

/** Proper names, the same in either language. */
export const FORMAT_LABELS: Readonly<Record<PhotoFormat, string>> = {
    jpeg: "JPEG",
    png: "PNG",
    webp: "WebP",
    heic: "HEIC",
    avif: "AVIF",
    tiff: "TIFF",
};
