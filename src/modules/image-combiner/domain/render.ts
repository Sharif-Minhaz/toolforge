import { context2d, createCanvas, releaseCanvas } from "@/modules/tools/domain/canvas";
import { decodeToPixels, encodePixels, resizePixels } from "@/modules/tools/domain/image-codec";
import { flattenOntoMatte } from "@/modules/tools/domain/pixels";
import { DEFAULT_BACKGROUND, FLATTEN_MATTE, MAX_PIXELS } from "./constants";
import { fitText, textColorOn } from "./text";
import type { CombineOptions, LayoutPlan } from "../types";

export type RenderOutcome =
    | { readonly ok: true; readonly bytes: ArrayBuffer }
    | {
          readonly ok: false;
          readonly reason: "undecodable" | "too_many_pixels" | "output_too_large" | "encode_failed";
          /** Which picture, in the reader's list, when the fault was one of them. */
          readonly index?: number;
      };

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/** A background the canvas will take; a half-typed hex falls back rather than painting black. */
export function usableBackground(value: string): string {
    return HEX_COLOR.test(value.trim()) ? value.trim() : DEFAULT_BACKGROUND;
}

/**
 * Draws the plan onto a canvas and encodes it.
 *
 * Sequential on purpose: each picture is decoded, scaled, drawn and dropped
 * before the next is touched, so memory holds the canvas plus one picture rather
 * than all twenty-four. Scaling is Lanczos3 through the same resampler the other
 * image tools use, and only runs when a picture's size actually changes —
 * otherwise its pixels are drawn untouched.
 *
 * Captions use the reader's own system font, as the Favicon Generator does: a
 * font bundled for one sheet would be a download to label a few file names.
 */
export async function renderCombined(
    files: readonly File[],
    names: readonly string[],
    plan: LayoutPlan,
    options: CombineOptions,
    onProgress?: (done: number, total: number) => void,
): Promise<RenderOutcome> {
    const canvas = createCanvas(plan.canvas);
    const context = canvas === null ? null : context2d(canvas);

    if (canvas === null || context === null) {
        return { ok: false, reason: "output_too_large" };
    }

    try {
        const background = usableBackground(options.background);

        if (!options.transparent) {
            context.fillStyle = background;
            context.fillRect(0, 0, plan.canvas.width, plan.canvas.height);
        }

        for (const [position, placement] of plan.placements.entries()) {
            const pixels = await decodeToPixels(files[placement.index]);

            if (pixels === null) {
                return { ok: false, reason: "undecodable", index: placement.index };
            }

            if (pixels.width * pixels.height > MAX_PIXELS) {
                return { ok: false, reason: "too_many_pixels", index: placement.index };
            }

            const resized =
                pixels.width === placement.width && pixels.height === placement.height
                    ? pixels
                    : await resizePixels(pixels, placement);
            const piece = createCanvas(placement);
            const pieceContext = piece === null ? null : piece.getContext("2d");

            if (piece === null || pieceContext === null) {
                return { ok: false, reason: "output_too_large" };
            }

            // putImageData replaces pixels outright; drawing the piece from its own
            // canvas is what composites a translucent picture over the background.
            pieceContext.putImageData(resized, 0, 0);
            context.drawImage(piece, placement.x, placement.y);
            releaseCanvas(piece);
            onProgress?.(position + 1, plan.placements.length);
        }

        const ink = textColorOn(options.transparent ? "#ffffff" : background);

        context.fillStyle = ink;
        context.textBaseline = "middle";

        if (plan.title !== null && options.title.trim().length > 0) {
            context.font = `600 ${plan.titleFontSize}px system-ui, sans-serif`;
            context.textAlign = "center";
            context.fillText(
                fitText(
                    options.title.trim(),
                    plan.title.width - plan.titleFontSize * 2,
                    (text) => context.measureText(text).width,
                ),
                plan.title.x + plan.title.width / 2,
                plan.title.y + plan.title.height / 2,
            );
        }

        context.font = `${plan.captionFontSize}px system-ui, sans-serif`;
        context.textAlign = "center";

        for (const caption of plan.captions) {
            context.fillText(
                fitText(
                    names[caption.index] ?? "",
                    caption.width - 4,
                    (text) => context.measureText(text).width,
                ),
                caption.x + caption.width / 2,
                caption.y + caption.height / 2,
            );
        }

        const finished = context.getImageData(0, 0, plan.canvas.width, plan.canvas.height);
        // JPEG has no alpha: anything still see-through goes onto white rather
        // than onto whatever the encoder finds under it.
        const encodable =
            options.format === "jpeg"
                ? new ImageData(
                      flattenOntoMatte(finished, FLATTEN_MATTE),
                      finished.width,
                      finished.height,
                  )
                : finished;

        return {
            ok: true,
            bytes: await encodePixels(encodable, options.format, options.quality),
        };
    } catch {
        return { ok: false, reason: "encode_failed" };
    } finally {
        releaseCanvas(canvas);
    }
}
