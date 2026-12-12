import { toFilenameStem } from "@/modules/tools/domain/filenames";

import type { StudioKind } from "./studios";

/**
 * What the image studio will do to a picture, worked out before a pixel is drawn.
 *
 * Pure, so the arithmetic and the refusals are tested without a canvas. The page
 * does the drawing; this decides the size, the format and the file name, and
 * refuses what it should not attempt.
 *
 * A deliberately minimal version of the site's image tools: a quality slider, a
 * format, a size. The site's crop, orientation, density and batch handling are
 * not here.
 */

export const OUTPUT_FORMATS = ["png", "jpeg", "webp"] as const;

export type OutputFormat = (typeof OUTPUT_FORMATS)[number];

export type FormatChoice = OutputFormat | "same";

export const MAX_INPUT_BYTES = 50 * 1024 * 1024;

/** 64 megapixels: more than any camera hands out, less than a canvas can be made to hold. */
export const MAX_PIXELS = 64_000_000;

export const MAX_SIDE = 16_384;

export type ImageSource = {
    readonly name: string;
    readonly type: string;
    readonly size: number;
    readonly width: number;
    readonly height: number;
};

export type ImageOptions = {
    readonly format: FormatChoice;
    /** 1–100. Ignored for PNG, which has no quality. */
    readonly quality: number;
    /** Only the resizer reads these. Blank means "not set". */
    readonly width: number | null;
    readonly height: number | null;
    readonly keepAspect: boolean;
};

export type ImageRefusal =
    "not_an_image" | "empty_file" | "too_large" | "too_many_pixels" | "bad_size";

export type ImagePlan =
    | {
          readonly ok: true;
          readonly width: number;
          readonly height: number;
          readonly format: OutputFormat;
          readonly mime: `image/${OutputFormat}`;
          readonly extension: "png" | "jpg" | "webp";
          /** 0–1 for the canvas encoder; null where the format ignores it. */
          readonly quality: number | null;
          /** JPEG has no alpha, so the page fills white first or transparency turns black. */
          readonly fillWhite: boolean;
          readonly filename: string;
      }
    | { readonly ok: false; readonly refusal: ImageRefusal };

const MIME_OF: Record<OutputFormat, `image/${OutputFormat}`> = {
    png: "image/png",
    jpeg: "image/jpeg",
    webp: "image/webp",
};

const EXTENSION_OF: Record<OutputFormat, "png" | "jpg" | "webp"> = {
    png: "png",
    jpeg: "jpg",
    webp: "webp",
};

export function normaliseType(raw: string): string {
    const type = raw.trim().toLowerCase();

    return type === "image/jpg" || type === "image/pjpeg" ? "image/jpeg" : type;
}

/** `same` keeps a format the canvas can write, and falls back to PNG — lossless — for the rest. */
export function resolveFormat(choice: FormatChoice, sourceType: string): OutputFormat {
    if (choice !== "same") {
        return choice;
    }

    switch (normaliseType(sourceType)) {
        case "image/jpeg":
            return "jpeg";
        case "image/webp":
            return "webp";
        default:
            return "png";
    }
}

/** The size the picture will be drawn at, which only the resizer changes. */
export function targetSize(
    kind: StudioKind,
    source: Pick<ImageSource, "width" | "height">,
    options: Pick<ImageOptions, "width" | "height" | "keepAspect">,
): { readonly width: number; readonly height: number } | null {
    if (kind !== "resize") {
        return { width: source.width, height: source.height };
    }

    const { width, height, keepAspect } = options;

    if (width === null && height === null) {
        return { width: source.width, height: source.height };
    }

    const valid = (value: number | null) =>
        value === null || (Number.isInteger(value) && value >= 1);

    if (!valid(width) || !valid(height)) {
        return null;
    }

    if (width !== null && height !== null) {
        if (!keepAspect) {
            return { width, height };
        }

        // Fit inside the box without distortion.
        const scale = Math.min(width / source.width, height / source.height);

        return {
            width: Math.max(1, Math.round(source.width * scale)),
            height: Math.max(1, Math.round(source.height * scale)),
        };
    }

    if (width !== null) {
        return {
            width,
            height: keepAspect
                ? Math.max(1, Math.round((source.height * width) / source.width))
                : source.height,
        };
    }

    return {
        width: keepAspect
            ? Math.max(1, Math.round((source.width * (height ?? 1)) / source.height))
            : source.width,
        height: height ?? source.height,
    };
}

export function planImage(kind: StudioKind, source: ImageSource, options: ImageOptions): ImagePlan {
    if (source.size === 0) {
        return { ok: false, refusal: "empty_file" };
    }

    if (!normaliseType(source.type).startsWith("image/")) {
        return { ok: false, refusal: "not_an_image" };
    }

    if (source.size > MAX_INPUT_BYTES) {
        return { ok: false, refusal: "too_large" };
    }

    const size = targetSize(kind, source, options);

    if (size === null || size.width > MAX_SIDE || size.height > MAX_SIDE) {
        return { ok: false, refusal: "bad_size" };
    }

    if (size.width * size.height > MAX_PIXELS) {
        return { ok: false, refusal: "too_many_pixels" };
    }

    const format = resolveFormat(
        kind === "convert" && options.format === "same" ? "png" : options.format,
        source.type,
    );
    const stem = toFilenameStem(source.name);
    const suffix =
        kind === "compress"
            ? "-compressed"
            : kind === "resize"
              ? `-${size.width}x${size.height}`
              : "";

    return {
        ok: true,
        width: size.width,
        height: size.height,
        format,
        mime: MIME_OF[format],
        extension: EXTENSION_OF[format],
        quality: format === "png" ? null : Math.min(1, Math.max(0.01, options.quality / 100)),
        fillWhite: format === "jpeg",
        filename: `${stem}${suffix}.${EXTENSION_OF[format]}`,
    };
}

/** How much smaller the result is, as a whole percentage; negative when it grew. */
export function savingPercent(before: number, after: number): number {
    return before === 0 ? 0 : Math.round(((before - after) / before) * 100);
}
