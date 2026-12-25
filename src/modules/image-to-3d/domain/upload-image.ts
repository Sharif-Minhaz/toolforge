import { createCanvas, context2d, releaseCanvas } from "@/modules/tools/domain/canvas";
import { decodeToDrawable } from "@/modules/tools/domain/image-codec";

import type { PhotoPixels } from "../types";
import { PICTURE_JPEG_QUALITY, UPLOAD_JPEG_QUALITY } from "./constants";
import { uploadSize } from "./generation";

export type PreparedUpload = {
    readonly blob: Blob;
    /**
     * What was sent, still decoded. The model's marks are places in this very
     * picture, and it is also what the finished model wears.
     */
    readonly photo: PhotoPixels;
};

function toJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
    return new Promise((resolve) => {
        canvas.toBlob((blob) => resolve(blob), "image/jpeg", quality);
    });
}

/**
 * The picture as it is sent: at most `UPLOAD_EDGE` on its longest side, over
 * white, as a JPEG.
 *
 * The smallest thing that answers the question — see the Watermark Remover's
 * case study. The model reads a few hundred pixels whatever it is sent, so a
 * twelve-megapixel photograph costs upload time and a refusal at the size
 * limit and buys nothing. White rather than black behind transparency, because
 * a cut-out PNG with a black backdrop reads to the model as a dark object.
 *
 * Browser glue around `uploadSize`, which is the part worth testing.
 */
export async function prepareUpload(file: Blob): Promise<PreparedUpload | null> {
    const source = await decodeToDrawable(file);

    if (source === null) {
        return null;
    }

    let canvas: HTMLCanvasElement | null = null;

    try {
        const width = "naturalWidth" in source ? source.naturalWidth : source.width;
        const height = "naturalHeight" in source ? source.naturalHeight : source.height;

        if (width <= 0 || height <= 0) {
            return null;
        }

        canvas = createCanvas(uploadSize(width, height));

        const context = canvas === null ? null : context2d(canvas);

        if (canvas === null || context === null) {
            return null;
        }

        // A canvas paint colour under the reader's own picture, not a themed
        // surface — the one place a raw colour literal is correct.
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(source, 0, 0, canvas.width, canvas.height);

        const { width: across, height: down } = canvas;
        const photo: PhotoPixels = {
            width: across,
            height: down,
            data: context.getImageData(0, 0, across, down).data,
        };
        const blob = await toJpeg(canvas, UPLOAD_JPEG_QUALITY);

        return blob === null ? null : { blob, photo };
    } finally {
        if ("close" in source) {
            source.close();
        }

        releaseCanvas(canvas);
    }
}

/** A canvas with these pixels on it. Whoever asks for it hands its memory back. */
function canvasOf(picture: PhotoPixels): HTMLCanvasElement | null {
    const canvas = createCanvas(picture);
    const context = canvas === null ? null : context2d(canvas);

    if (context === null) {
        return null;
    }

    const pixels = context.createImageData(picture.width, picture.height);

    pixels.data.set(picture.data);
    context.putImageData(pixels, 0, 0);

    return canvas;
}

/** The model's picture as the bytes a file carries, or `null` if this browser cannot write it. */
export async function encodePicture(picture: PhotoPixels): Promise<Uint8Array | null> {
    const canvas = canvasOf(picture);

    if (canvas === null) {
        return null;
    }

    try {
        const blob = await toJpeg(canvas, PICTURE_JPEG_QUALITY);

        return blob === null ? null : new Uint8Array(await blob.arrayBuffer());
    } finally {
        releaseCanvas(canvas);
    }
}

/**
 * The square the sculptor is sent, as a PNG in base64.
 *
 * Not a JPEG: the grey round the object has to be exactly that grey, and a JPEG leaves
 * ripples in it along the outline, which are sculpted.
 */
export function encodeSquare(picture: PhotoPixels): string | null {
    const canvas = canvasOf(picture);

    try {
        return canvas?.toDataURL("image/png").split(",")[1] ?? null;
    } finally {
        releaseCanvas(canvas);
    }
}
