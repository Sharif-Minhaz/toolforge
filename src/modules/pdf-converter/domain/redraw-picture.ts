import { context2d, createCanvas, releaseCanvas } from "@/modules/tools/domain/canvas";
import { decodeToDrawable } from "@/modules/tools/domain/image-codec";
import type { PixelSize } from "@/modules/tools/types";

import type { PictureFormat, RedrawnPicture } from "./read-picture";

/**
 * The browser's half of `read-picture.ts`: a picture PDF cannot store, opened by
 * the browser and drawn again as one it can.
 */

/** Safari refuses a canvas past 16 777 216 pixels, and draws nothing rather than erroring. */
const MAX_CANVAS_PIXELS = 16_000_000;

/** An SVG has no pixels of its own. This long an edge prints sharply on A4. */
const VECTOR_EDGE = 2_400;

const JPEG_QUALITY = 0.92;

const MEDIA_TYPES: Readonly<Record<PictureFormat, string>> = {
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
    tiff: "image/tiff",
    avif: "image/avif",
    heic: "image/heic",
    gif: "image/gif",
    bmp: "image/bmp",
    svg: "image/svg+xml",
};

/**
 * Photographs come back as JPEG: as PNG, a phone photo would be a thirty-megabyte
 * PDF. The rest are drawings and screenshots, which JPEG would smear.
 */
const PHOTOGRAPHIC: ReadonlySet<PictureFormat> = new Set(["webp", "avif", "heic", "tiff"]);

export function redrawnSize(natural: PixelSize, vector: boolean): PixelSize | null {
    if (natural.width <= 0 || natural.height <= 0) {
        return null;
    }

    const wanted = vector ? VECTOR_EDGE / Math.max(natural.width, natural.height) : 1;
    const allowed = Math.sqrt(MAX_CANVAS_PIXELS / (natural.width * natural.height));
    const scale = Math.min(wanted, allowed);

    return {
        width: Math.max(1, Math.floor(natural.width * scale)),
        height: Math.max(1, Math.floor(natural.height * scale)),
    };
}

export async function redrawPicture(
    bytes: Uint8Array,
    format: PictureFormat,
): Promise<RedrawnPicture | null> {
    const source = await decodeToDrawable(
        new Blob([new Uint8Array(bytes)], { type: MEDIA_TYPES[format] }),
    );

    if (source === null) {
        return null;
    }

    let canvas: HTMLCanvasElement | null = null;

    try {
        const size = redrawnSize(
            "naturalWidth" in source
                ? { width: source.naturalWidth, height: source.naturalHeight }
                : { width: source.width, height: source.height },
            format === "svg",
        );

        canvas = size === null ? null : createCanvas(size);

        const context = canvas === null ? null : context2d(canvas);

        if (canvas === null || context === null) {
            return null;
        }

        const output = PHOTOGRAPHIC.has(format) ? "jpeg" : "png";

        if (output === "jpeg") {
            // A raw colour on purpose: JPEG has no transparency, and this is the
            // white of the paper the picture is about to be put on.
            context.fillStyle = "#ffffff";
            context.fillRect(0, 0, canvas.width, canvas.height);
        }

        context.drawImage(source, 0, 0, canvas.width, canvas.height);

        const blob = await toBlob(canvas, MEDIA_TYPES[output]);

        return blob === null
            ? null
            : { bytes: new Uint8Array(await blob.arrayBuffer()), format: output };
    } finally {
        if ("close" in source) {
            source.close();
        }

        releaseCanvas(canvas);
    }
}

function toBlob(canvas: HTMLCanvasElement, type: string): Promise<Blob | null> {
    return new Promise((resolve) => {
        canvas.toBlob((blob) => resolve(blob), type, JPEG_QUALITY);
    });
}
