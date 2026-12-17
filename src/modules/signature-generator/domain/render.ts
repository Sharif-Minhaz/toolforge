import { context2d, createCanvas, releaseCanvas } from "@/modules/tools/domain/canvas";
import { ownFace } from "@/modules/tools/domain/font-face";
import type { RibbonPoint, SignatureStyle } from "../types";
import { MARGIN, MAX_CANVAS_EDGE, PAD, TYPE_SIZE } from "./constants";
import { inkBounds } from "./ink";
import { flourishRibbon } from "./ribbon";

/** Browser glue: everything that decides a shape is in the files this calls. */

export function drawRibbon(
    ctx: CanvasRenderingContext2D,
    ribbon: readonly RibbonPoint[],
    ink: string,
): void {
    ctx.strokeStyle = ink;
    ctx.fillStyle = ink;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    if (ribbon.length === 1) {
        ctx.beginPath();
        ctx.arc(ribbon[0].x, ribbon[0].y, ribbon[0].width / 2, 0, Math.PI * 2);
        ctx.fill();

        return;
    }

    for (let index = 1; index < ribbon.length; index += 1) {
        const from = ribbon[index - 1];
        const to = ribbon[index];

        ctx.lineWidth = (from.width + to.width) / 2;
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(to.x, to.y);
        ctx.stroke();
    }
}

/** Cuts a canvas down to its ink plus a margin. `null` when there is no ink. */
function trim(canvas: HTMLCanvasElement, margin: number): HTMLCanvasElement | null {
    const ctx = context2d(canvas);
    const bounds =
        ctx === null ? null : inkBounds(ctx.getImageData(0, 0, canvas.width, canvas.height));

    if (bounds === null) {
        return null;
    }

    const pad = Math.round(margin);
    const out = createCanvas({ width: bounds.width + pad * 2, height: bounds.height + pad * 2 });

    if (out !== null) {
        context2d(out)?.drawImage(canvas, pad - bounds.x, pad - bounds.y);
    }

    return out;
}

/**
 * A typed name, drawn and trimmed.
 *
 * Waits for the face first. Canvas does not: it draws at once in whatever is
 * ready, and the reader downloads their name in the system font.
 */
export async function renderTyped(
    name: string,
    style: SignatureStyle,
    family: string,
    ink: string,
    scale: number,
): Promise<HTMLCanvasElement | null> {
    const text = name.trim();

    if (text === "") {
        return null;
    }

    await document.fonts.load(`${TYPE_SIZE}px ${ownFace(family)}`, text);

    const ruler = createCanvas({ width: 1, height: 1 });
    const measure = ruler === null ? null : context2d(ruler);

    if (measure === null) {
        return null;
    }

    measure.font = `${TYPE_SIZE}px ${family}`;

    const metrics = measure.measureText(text);
    const reach = metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight;

    releaseCanvas(ruler);

    // Room for a slant, a swash and a flourish on every side; the trim takes back the rest.
    const room = TYPE_SIZE * 1.5;
    const size = Math.min(scale, MAX_CANVAS_EDGE / (reach * 1.3 + room * 2));
    const canvas = createCanvas({
        width: Math.ceil((reach * 1.3 + room * 2) * size),
        height: Math.ceil(TYPE_SIZE * 4 * size),
    });
    const ctx = canvas === null ? null : context2d(canvas);

    if (canvas === null || ctx === null) {
        return null;
    }

    const baseline = TYPE_SIZE * 2;
    const left = room + reach * 0.15;

    ctx.scale(size, size);
    ctx.save();
    ctx.translate(left + metrics.actualBoundingBoxLeft, baseline);
    ctx.transform(1, 0, -Math.tan((style.slant * Math.PI) / 180), 1, 0, 0);
    ctx.font = `${TYPE_SIZE}px ${family}`;
    ctx.fillStyle = ink;
    ctx.fillText(text, 0, 0);

    if (style.boldness > 0) {
        ctx.strokeStyle = ink;
        ctx.lineJoin = "round";
        ctx.lineWidth = (style.boldness / 10) * TYPE_SIZE * 0.05;
        ctx.strokeText(text, 0, 0);
    }

    ctx.restore();
    drawRibbon(
        ctx,
        flourishRibbon(style.flourish, { left, right: left + reach, baseline }, TYPE_SIZE),
        ink,
    );

    const out = trim(canvas, TYPE_SIZE * MARGIN * size);

    releaseCanvas(canvas);

    return out;
}

/** A drawn signature, from its strokes, at any size. */
export function renderDrawn(
    ribbons: readonly (readonly RibbonPoint[])[],
    ink: string,
    scale: number,
): HTMLCanvasElement | null {
    const canvas = createCanvas({ width: PAD.width * scale, height: PAD.height * scale });
    const ctx = canvas === null ? null : context2d(canvas);

    if (canvas === null || ctx === null) {
        return null;
    }

    ctx.scale(scale, scale);

    for (const ribbon of ribbons) {
        drawRibbon(ctx, ribbon, ink);
    }

    const out = trim(canvas, TYPE_SIZE * MARGIN * scale);

    releaseCanvas(canvas);

    return out;
}
