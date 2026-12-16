import { bytesToDataUri } from "@/modules/tools/domain/base64";
import { isQuarterTurned, readJpegOrientation } from "@/modules/tools/domain/exif-orientation";
import { fileExtensionOf } from "@/modules/tools/domain/file-signature";
import { detectImageFormat, type ImageFormat } from "@/modules/tools/domain/image-format";
import { readImageSize } from "@/modules/tools/domain/image-size";
import type { PixelSize } from "@/modules/tools/types";

import type { PdfConversionResult } from "../types";
import { MAX_PDF_PICTURE_PIXELS } from "./constants";
import { padPaletteAlpha } from "./png-alpha";

/**
 * A picked picture, turned into a page with one picture on it.
 *
 * PDF stores JPEG and PNG and nothing else. Those two go in byte for byte — no
 * second compression, no canvas — which is also why they are the two that work
 * on the server. Everything else has to be redrawn first, and that is injected:
 * the browser has a decoder for it, the MCP endpoint and the bots do not.
 */

export type PictureFormat = ImageFormat | "svg";

/** The two PDF can hold, which is what a redraw has to come back as. */
export type RedrawnPicture = {
    readonly bytes: Uint8Array;
    readonly format: "png" | "jpeg";
};

/** `null` when this browser cannot open the picture. */
export type PictureRedraw = (
    bytes: Uint8Array,
    format: PictureFormat,
) => Promise<RedrawnPicture | null>;

const MEDIA_TYPES = { png: "image/png", jpeg: "image/jpeg" } as const;

/** The bytes win over the name, except for SVG, which is text and has no signature. */
function pictureFormatOf(filename: string, bytes: Uint8Array): PictureFormat | null {
    const detected = detectImageFormat(bytes);

    if (detected !== null) {
        return detected;
    }

    return fileExtensionOf(filename) === "svg" ? "svg" : null;
}

/** The size as a person sees it: a phone stores an upright photo on its side. */
function drawnSize(picture: RedrawnPicture): PixelSize | null {
    const stored = readImageSize(picture.bytes);

    if (stored === null || picture.format !== "jpeg") {
        return stored;
    }

    return isQuarterTurned(readJpegOrientation(picture.bytes))
        ? { width: stored.height, height: stored.width }
        : stored;
}

export async function readPicture(
    filename: string,
    bytes: Uint8Array,
    redraw: PictureRedraw | null,
): Promise<PdfConversionResult> {
    const format = pictureFormatOf(filename, bytes);

    if (format === null) {
        return { ok: false, reason: "malformed_source" };
    }

    // Asked before anything is unpacked, which is the only time it helps.
    const stored = format === "jpeg" ? null : readImageSize(bytes);

    if (stored !== null && stored.width * stored.height > MAX_PDF_PICTURE_PIXELS) {
        return { ok: false, reason: "too_many_pixels" };
    }

    const picture =
        format === "png" || format === "jpeg"
            ? { bytes, format }
            : redraw === null
              ? null
              : await redraw(bytes, format);

    if (picture === null) {
        return { ok: false, reason: "unsupported_picture" };
    }

    const size = drawnSize(picture);

    if (size === null) {
        return { ok: false, reason: "malformed_source" };
    }

    return {
        ok: true,
        format: "image",
        document: {
            layout: "picture",
            title: null,
            image: {
                dataUri: bytesToDataUri(
                    padPaletteAlpha(picture.bytes),
                    MEDIA_TYPES[picture.format],
                ),
                widthPx: size.width,
                heightPx: size.height,
                alt: null,
            },
            size,
        },
        notes: {
            droppedImageTypes: [],
            truncated: [],
            unsupportedScripts: [],
            strippedMdx: [],
        },
    };
}
