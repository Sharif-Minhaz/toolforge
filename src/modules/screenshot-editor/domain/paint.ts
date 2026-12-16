import { context2d, createCanvas, releaseCanvas } from "@/modules/tools/domain/canvas";
import { isHexColor, isLightColor } from "@/modules/tools/domain/readable-ink";
import type { Rect } from "@/modules/tools/types/regions";
import type { EditorDocument, Mark, SceneStyle } from "../types";
import { GRADIENTS, gradientLine, isGradient } from "./backdrops";
import { DEFAULT_MARK_COLOR } from "./constants";
import {
    arrowShape,
    isArea,
    labelBox,
    labelFontSize,
    stepNumber,
    stepRadius,
    strokeWidth,
    type MeasureText,
    type Size,
} from "./marks";
import { planScene, type ScenePlan } from "./scene";

/**
 * Canvas glue. What goes where is decided in `marks.ts` and `scene.ts`; this
 * file only paints it, once for the screen and once for the file.
 *
 * Every colour here is paint on the reader's picture and not a themed surface.
 */

const labelFont = (size: number, family: string) => `600 ${size}px ${family}`;

/** A ruler that shares one small canvas between calls. */
export function createMeasure(family: string): MeasureText {
    const canvas = createCanvas({ width: 1, height: 1 });
    const ctx = canvas === null ? null : context2d(canvas);

    return (text, size) => {
        if (ctx === null) {
            return text.length * size * 0.6;
        }

        ctx.font = labelFont(size, family);

        return ctx.measureText(text).width;
    };
}

function inkOf(mark: Mark): string {
    return isHexColor(mark.color) ? mark.color : DEFAULT_MARK_COLOR;
}

function paintMark(
    ctx: CanvasRenderingContext2D,
    mark: Mark,
    marks: readonly Mark[],
    picture: Size,
    family: string,
    measure: MeasureText,
) {
    const ink = inkOf(mark);
    const stroke = strokeWidth(mark.size, picture);

    ctx.strokeStyle = ink;
    ctx.fillStyle = ink;
    ctx.lineWidth = stroke;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    switch (mark.kind) {
        case "arrow": {
            const { neck, head } = arrowShape(mark.from, mark.to, stroke);

            ctx.beginPath();
            ctx.moveTo(mark.from.x, mark.from.y);
            ctx.lineTo(neck.x, neck.y);
            ctx.stroke();
            ctx.beginPath();
            head.forEach((point) => ctx.lineTo(point.x, point.y));
            ctx.closePath();
            ctx.fill();
            break;
        }
        case "pen": {
            const [first, ...rest] = mark.points;

            ctx.beginPath();
            ctx.moveTo(first.x, first.y);

            // Through the midpoints, so the joins are curves and not corners.
            rest.forEach((point, index) => {
                const next = rest[index + 1];

                if (next === undefined) {
                    ctx.lineTo(point.x, point.y);
                } else {
                    ctx.quadraticCurveTo(
                        point.x,
                        point.y,
                        (point.x + next.x) / 2,
                        (point.y + next.y) / 2,
                    );
                }
            });
            ctx.stroke();
            break;
        }
        case "box":
            ctx.beginPath();
            ctx.roundRect(mark.x, mark.y, mark.width, mark.height, stroke);
            ctx.stroke();
            break;
        case "highlight":
            ctx.save();
            // Laid over rather than multiplied: multiplied ink vanishes on a dark screenshot.
            ctx.globalAlpha = 0.35;
            ctx.fillRect(mark.x, mark.y, mark.width, mark.height);
            ctx.restore();
            break;
        case "text": {
            const box = labelBox(mark, picture, measure);
            const font = labelFontSize(mark.size, picture);

            ctx.beginPath();
            ctx.roundRect(box.x, box.y, box.width, box.height, font * 0.35);
            ctx.fill();
            ctx.fillStyle = isLightColor(ink) ? "#111827" : "#ffffff";
            ctx.font = labelFont(font, family);
            ctx.textAlign = "left";
            ctx.textBaseline = "middle";
            ctx.fillText(mark.text, box.x + font / 2, box.y + box.height / 2 + font * 0.04);
            break;
        }
        case "step": {
            const radius = stepRadius(mark.size, picture);

            ctx.beginPath();
            ctx.arc(mark.x, mark.y, radius, 0, Math.PI * 2);
            ctx.fill();
            ctx.lineWidth = radius * 0.14;
            ctx.strokeStyle = isLightColor(ink) ? "#111827" : "#ffffff";
            ctx.stroke();
            ctx.fillStyle = ctx.strokeStyle;
            ctx.font = labelFont(radius * 1.15, family);
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(String(stepNumber(marks, mark.id)), mark.x, mark.y + radius * 0.06);
            break;
        }
    }
}

/** Dims everything but the spotlights. A layer of its own, so two that overlap are one hole. */
function paintSpotlights(ctx: CanvasRenderingContext2D, marks: readonly Mark[], picture: Size) {
    const spots = marks.filter(isArea).filter((mark) => mark.kind === "spotlight");

    if (spots.length === 0) {
        return;
    }

    const layer = createCanvas({ width: ctx.canvas.width, height: ctx.canvas.height });
    const dim = layer === null ? null : context2d(layer);

    if (layer === null || dim === null) {
        return;
    }

    dim.setTransform(ctx.getTransform());
    dim.fillStyle = "rgba(0, 0, 0, 0.6)";
    dim.fillRect(0, 0, picture.width, picture.height);
    dim.globalCompositeOperation = "destination-out";

    for (const spot of spots) {
        dim.beginPath();
        dim.roundRect(
            spot.x,
            spot.y,
            spot.width,
            spot.height,
            Math.min(strokeWidth(spot.size, picture) * 3, spot.width / 2, spot.height / 2),
        );
        dim.fillStyle = "#000000";
        dim.fill();
    }

    ctx.drawImage(layer, 0, 0, picture.width, picture.height);
    releaseCanvas(layer);
}

function paintBackdrop(ctx: CanvasRenderingContext2D, plan: ScenePlan, style: SceneStyle) {
    if (isGradient(style.backdrop)) {
        const { angle, stops } = GRADIENTS[style.backdrop];
        const line = gradientLine(angle, plan);
        const gradient = ctx.createLinearGradient(line.x0, line.y0, line.x1, line.y1);

        stops.forEach((color, index) => gradient.addColorStop(index / (stops.length - 1), color));
        ctx.fillStyle = gradient;
    } else if (style.backdrop === "custom" && isHexColor(style.backdropColor)) {
        ctx.fillStyle = style.backdropColor;
    } else {
        return;
    }

    ctx.fillRect(0, 0, plan.width, plan.height);
}

const FRAME_PAINT = {
    light: { bar: "#eceef2", field: "#ffffff", text: "#475569", rim: "#0f172a" },
    dark: { bar: "#1f2430", field: "#12151d", text: "#94a3b8", rim: "#0f172a" },
} as const;

/** The three dots, and a browser's address. */
function paintBar(
    ctx: CanvasRenderingContext2D,
    plan: ScenePlan,
    style: SceneStyle,
    family: string,
) {
    const { card, bar } = plan;
    const paint = FRAME_PAINT[style.darkFrame ? "dark" : "light"];
    const middle = card.y + bar / 2;
    const dot = bar * (style.frame === "browser" ? 0.13 : 0.17);

    ["#ff5f57", "#febc2e", "#28c840"].forEach((color, index) => {
        ctx.beginPath();
        ctx.arc(card.x + bar * 0.5 + index * dot * 3.2, middle, dot, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
    });

    if (style.frame !== "browser") {
        return;
    }

    const height = bar * 0.62;
    const left = card.x + bar * 0.5 + dot * 10;
    const width = card.x + card.width - bar * 0.4 - left;

    if (width <= height) {
        return;
    }

    ctx.beginPath();
    ctx.roundRect(left, middle - height / 2, width, height, height / 2);
    ctx.fillStyle = paint.field;
    ctx.fill();

    if (style.address.trim() !== "") {
        ctx.save();
        ctx.clip();
        ctx.fillStyle = paint.text;
        ctx.font = `500 ${height * 0.52}px ${family}`;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(style.address.trim(), left + height * 0.55, middle + height * 0.03);
        ctx.restore();
    }
}

export type SceneInput = {
    /** The picture, blurs already applied. May be a reduced copy of it. */
    readonly base: ImageData;
    /** The size the marks' positions are in. */
    readonly picture: Size;
    readonly document: EditorDocument;
    readonly style: SceneStyle;
    readonly family: string;
    readonly measure: MeasureText;
    /** Output pixels for one of the picture's. */
    readonly scale: number;
};

/** The part of the picture a crop leaves. */
export function visibleRect(document: EditorDocument, picture: Size): Rect {
    return document.crop ?? { x: 0, y: 0, width: picture.width, height: picture.height };
}

/** Paints the whole scene onto `target`, sizing it to fit. `false` when the browser refuses a canvas. */
export function paintScene(target: HTMLCanvasElement, input: SceneInput): boolean {
    const { base, picture, document, style, family, measure, scale } = input;
    const visible = visibleRect(document, picture);
    const plan = planScene(visible, style);
    const source = createCanvas(base);
    const marked = createCanvas({
        width: Math.round(visible.width * scale),
        height: Math.round(visible.height * scale),
    });
    const sourceCtx = source === null ? null : context2d(source);
    const markedCtx = marked === null ? null : context2d(marked);

    target.width = Math.max(1, Math.round(plan.width * scale));
    target.height = Math.max(1, Math.round(plan.height * scale));

    const ctx = context2d(target);

    if (
        source === null ||
        marked === null ||
        sourceCtx === null ||
        markedCtx === null ||
        ctx === null
    ) {
        releaseCanvas(source);
        releaseCanvas(marked);

        return false;
    }

    sourceCtx.putImageData(base, 0, 0);
    markedCtx.setTransform(scale, 0, 0, scale, -visible.x * scale, -visible.y * scale);
    markedCtx.drawImage(source, 0, 0, picture.width, picture.height);
    releaseCanvas(source);
    paintSpotlights(markedCtx, document.marks, picture);

    for (const mark of document.marks) {
        paintMark(markedCtx, mark, document.marks, picture, family, measure);
    }

    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    paintBackdrop(ctx, plan, style);

    const { card } = plan;
    const card2d = new Path2D();

    card2d.roundRect(card.x, card.y, card.width, card.height, plan.radius);

    if (plan.shadow > 0) {
        ctx.save();
        // Canvas shadows ignore the transform, so the scale is put in by hand.
        ctx.shadowColor = "rgba(15, 23, 42, 0.45)";
        ctx.shadowBlur = plan.shadow * scale;
        ctx.shadowOffsetY = (plan.shadow / 3) * scale;
        ctx.fillStyle = "#0f172a";
        ctx.fill(card2d);
        ctx.restore();

        // The shape that cast the shadow must not show through a transparent picture.
        ctx.save();
        ctx.clip(card2d);
        ctx.clearRect(card.x, card.y, card.width, card.height);
        paintBackdrop(ctx, plan, style);
        ctx.restore();
    }

    ctx.save();
    ctx.clip(card2d);

    if (style.frame !== "none") {
        const paint = FRAME_PAINT[style.darkFrame ? "dark" : "light"];

        ctx.fillStyle = style.frame === "phone" ? paint.rim : paint.bar;
        ctx.fillRect(card.x, card.y, card.width, card.height);
    }

    if (plan.bar > 0) {
        paintBar(ctx, plan, style, family);
    }

    if (style.frame === "phone") {
        const rim = plan.picture.x - card.x;

        ctx.beginPath();
        ctx.roundRect(
            plan.picture.x,
            plan.picture.y,
            plan.picture.width,
            plan.picture.height,
            Math.max(0, plan.radius - rim),
        );
        ctx.clip();
    }

    ctx.drawImage(marked, plan.picture.x, plan.picture.y, plan.picture.width, plan.picture.height);
    ctx.restore();
    releaseCanvas(marked);

    return true;
}
