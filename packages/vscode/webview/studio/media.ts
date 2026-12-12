import type { ImagePlan } from "../../src/core/image-plan";

/** Reading, drawing and encoding pictures in the page. No tool logic: that is in the site's domain code. */

export type Picture = {
    readonly file: File;
    readonly url: string;
    readonly width: number;
    readonly height: number;
};

export function loadPicture(file: File): Promise<Picture> {
    const url = URL.createObjectURL(file);

    return new Promise((resolve, reject) => {
        const image = new Image();

        image.onload = () =>
            resolve({ file, url, width: image.naturalWidth, height: image.naturalHeight });
        image.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error("decode"));
        };
        image.src = url;
    });
}

function imageOf(picture: Picture): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const image = new Image();

        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error("decode"));
        image.src = picture.url;
    });
}

export function newCanvas(
    width: number,
    height: number,
): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } {
    const canvas = document.createElement("canvas");

    canvas.width = width;
    canvas.height = height;

    const context = canvas.getContext("2d", { willReadFrequently: true });

    if (context === null) {
        throw new Error("encode");
    }

    return { canvas, context };
}

/** The picture's pixels, scaled down so neither side passes `maxSide` (never scaled up). */
export async function pixelsOf(picture: Picture, maxSide: number): Promise<ImageData> {
    const image = await imageOf(picture);
    const scale = Math.min(1, maxSide / Math.max(picture.width, picture.height));
    const width = Math.max(1, Math.round(picture.width * scale));
    const height = Math.max(1, Math.round(picture.height * scale));
    const { context } = newCanvas(width, height);

    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, width, height);

    return context.getImageData(0, 0, width, height);
}

export function blobOf(canvas: HTMLCanvasElement, mime: string, quality?: number): Promise<Blob> {
    return new Promise((resolve, reject) => {
        canvas.toBlob(
            (blob) =>
                blob === null || blob.type !== mime ? reject(new Error("encode")) : resolve(blob),
            mime,
            quality,
        );
    });
}

export function pngOfPixels(
    width: number,
    height: number,
    data: Uint8ClampedArray<ArrayBuffer>,
): Promise<Blob> {
    const { canvas, context } = newCanvas(width, height);

    context.putImageData(new ImageData(data, width, height), 0, 0);

    return blobOf(canvas, "image/png");
}

export function base64Of(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();

        reader.onload = () => {
            const result = typeof reader.result === "string" ? reader.result : "";

            resolve(result.slice(result.indexOf(",") + 1));
        };
        reader.onerror = () => reject(new Error("read"));
        reader.readAsDataURL(blob);
    });
}

export function bytesOf(blob: Blob): Promise<Uint8Array> {
    return blob.arrayBuffer().then((buffer) => new Uint8Array(buffer));
}

export function kb(bytes: number): string {
    return bytes < 1024 * 1024
        ? `${(bytes / 1024).toFixed(1)} KB`
        : `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/** Draws the picture at the plan's size and writes it in the plan's format. */
export function encodePicture(url: string, plan: Extract<ImagePlan, { ok: true }>): Promise<Blob> {
    const { canvas, context } = newCanvas(plan.width, plan.height);

    if (plan.fillWhite) {
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, plan.width, plan.height);
    }

    context.imageSmoothingQuality = "high";

    return new Promise((resolve, reject) => {
        const image = new Image();

        image.onload = () => {
            context.drawImage(image, 0, 0, plan.width, plan.height);
            // A browser that cannot write the format hands back PNG; `blobOf` refuses that
            // rather than save a file whose name and bytes disagree.
            blobOf(canvas, plan.mime, plan.quality ?? undefined).then(resolve, reject);
        };
        image.onerror = () => reject(new Error("decode"));
        image.src = url;
    });
}
