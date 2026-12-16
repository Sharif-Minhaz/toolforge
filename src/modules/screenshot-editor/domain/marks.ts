import { moveRect, rectFromDrag, resizeRect } from "@/modules/tools/domain/rect";
import type { Handle, Rect, Region } from "@/modules/tools/types/regions";
import {
    AREA_KINDS,
    type AreaMark,
    type EditorDocument,
    type Mark,
    type MarkKind,
    type MarkSize,
    type Point,
} from "../types";
import { PEN_SPACING, SIZE_FACTOR } from "./constants";

export type Size = { readonly width: number; readonly height: number };

/** How wide a text is at a font size. Injected: only a canvas knows. */
export type MeasureText = (text: string, fontSize: number) => number;

export function isArea(mark: Mark): mark is AreaMark {
    return (AREA_KINDS as readonly string[]).includes(mark.kind);
}

/**
 * A line's thickness on this picture. A share of its longest side: four pixels
 * is a bold line on a cropped button and a hair on a 4K screen.
 */
export function strokeWidth(size: MarkSize, picture: Size): number {
    const longest = Math.max(picture.width, picture.height);

    return Math.max(2, longest / 320) * SIZE_FACTOR[size];
}

export function labelFontSize(size: MarkSize, picture: Size): number {
    return strokeWidth(size, picture) * 5.5;
}

export function stepRadius(size: MarkSize, picture: Size): number {
    return strokeWidth(size, picture) * 4.5;
}

/** The box a label is drawn in. */
export function labelBox(
    mark: Extract<Mark, { kind: "text" }>,
    picture: Size,
    measure: MeasureText,
): Rect {
    const font = labelFontSize(mark.size, picture);

    return {
        x: mark.x,
        y: mark.y,
        width: measure(mark.text === "" ? " " : mark.text, font) + font,
        height: font * 1.7,
    };
}

/** The rectangle around everything a mark paints, near enough to click and to outline. */
export function boundsOf(mark: Mark, picture: Size, measure: MeasureText): Rect {
    if (isArea(mark)) {
        return { x: mark.x, y: mark.y, width: mark.width, height: mark.height };
    }

    if (mark.kind === "text") {
        return labelBox(mark, picture, measure);
    }

    if (mark.kind === "step") {
        const radius = stepRadius(mark.size, picture);

        return { x: mark.x - radius, y: mark.y - radius, width: radius * 2, height: radius * 2 };
    }

    const points = mark.kind === "arrow" ? [mark.from, mark.to] : mark.points;
    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);
    const x = Math.min(...xs);
    const y = Math.min(...ys);

    return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

function distanceToSegment(point: Point, a: Point, b: Point): number {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = dx * dx + dy * dy;
    const along =
        length === 0
            ? 0
            : Math.min(1, Math.max(0, ((point.x - a.x) * dx + (point.y - a.y) * dy) / length));

    return Math.hypot(point.x - (a.x + along * dx), point.y - (a.y + along * dy));
}

function touches(
    mark: Mark,
    point: Point,
    picture: Size,
    measure: MeasureText,
    slack: number,
): boolean {
    if (mark.kind === "arrow" || mark.kind === "pen") {
        const points = mark.kind === "arrow" ? [mark.from, mark.to] : mark.points;

        // The line, not its box: a long diagonal's box covers half the picture.
        return points.some(
            (from, index) =>
                distanceToSegment(point, from, points[index + 1] ?? from) <=
                slack + strokeWidth(mark.size, picture) / 2,
        );
    }

    const box = boundsOf(mark, picture, measure);

    return (
        point.x >= box.x - slack &&
        point.x <= box.x + box.width + slack &&
        point.y >= box.y - slack &&
        point.y <= box.y + box.height + slack
    );
}

/**
 * The topmost mark at a point. Marks with ink are asked first: a spotlight or a
 * blur covers a wide area, and an arrow lying on one must stay reachable.
 */
export function markAt(
    marks: readonly Mark[],
    point: Point,
    picture: Size,
    measure: MeasureText,
    slack: number,
): Mark | null {
    const under = (mark: Mark) =>
        mark.kind === "blur" || mark.kind === "pixelate" || mark.kind === "spotlight";
    const order = [...marks.filter(under), ...marks.filter((mark) => !under(mark))];

    return order.findLast((mark) => touches(mark, point, picture, measure, slack)) ?? null;
}

/** Moves a mark, stopping when one of its points reaches the picture's edge. */
export function moveMark(mark: Mark, dx: number, dy: number, picture: Size): Mark {
    if (isArea(mark)) {
        return { ...mark, ...moveRect(mark, dx, dy, picture) };
    }

    const points =
        mark.kind === "arrow" ? [mark.from, mark.to] : mark.kind === "pen" ? mark.points : [mark];
    const clamp = (delta: number, values: readonly number[], limit: number) =>
        Math.min(limit - Math.max(...values), Math.max(-Math.min(...values), delta));
    const x = clamp(
        dx,
        points.map((point) => point.x),
        picture.width,
    );
    const y = clamp(
        dy,
        points.map((point) => point.y),
        picture.height,
    );
    const shift = (point: Point): Point => ({ x: point.x + x, y: point.y + y });

    switch (mark.kind) {
        case "arrow":
            return { ...mark, from: shift(mark.from), to: shift(mark.to) };
        case "pen":
            return { ...mark, points: mark.points.map(shift) };
        default:
            return { ...mark, ...shift(mark) };
    }
}

/** Where a mark can be pulled from: an area's corners, or an arrow's two ends. */
export type Grip = Handle | "from" | "to";

export function pullMark(mark: Mark, grip: Grip, point: Point, picture: Size): Mark {
    const inside = {
        x: Math.min(picture.width, Math.max(0, point.x)),
        y: Math.min(picture.height, Math.max(0, point.y)),
    };

    if (mark.kind === "arrow") {
        return grip === "from" || grip === "to" ? { ...mark, [grip]: inside } : mark;
    }

    return isArea(mark) && grip !== "from" && grip !== "to"
        ? { ...mark, ...resizeRect(mark, grip, inside, picture) }
        : mark;
}

type MarkLook = { readonly id: string; readonly color: string; readonly size: MarkSize };

/**
 * The mark a drag draws, or `null` for a stray click. A label and a number are
 * placed by the click itself.
 */
export function markFromDrag(
    kind: MarkKind,
    path: readonly Point[],
    look: MarkLook,
    picture: Size,
    label: string,
): Mark | null {
    const from = path[0];
    const to = path[path.length - 1];
    const stroke = strokeWidth(look.size, picture);

    switch (kind) {
        case "text":
            return { ...look, kind, ...from, text: label };
        case "step":
            return { ...look, kind, ...from };
        case "arrow":
            return Math.hypot(to.x - from.x, to.y - from.y) < stroke * 2
                ? null
                : { ...look, kind, from, to };
        case "pen": {
            const points = thinPath(path, stroke * PEN_SPACING);

            return points.length < 2 ? null : { ...look, kind, points };
        }
        default: {
            const rect = rectFromDrag(from, to, picture);

            return rect === null ? null : { ...look, kind, ...rect };
        }
    }
}

/** A mark in the middle of the visible part, for adding one without a pointer. */
export function markInMiddle(
    kind: MarkKind,
    look: MarkLook,
    picture: Size,
    visible: Rect,
    label: string,
): Mark | null {
    const at = (x: number, y: number): Point => ({
        x: visible.x + visible.width * x,
        y: visible.y + visible.height * y,
    });

    return markFromDrag(
        kind,
        kind === "pen"
            ? [at(0.35, 0.5), at(0.5, 0.48), at(0.65, 0.5)]
            : kind === "step" || kind === "text"
              ? [at(0.5, 0.5)]
              : [at(0.35, 0.35), at(0.65, 0.65)],
        look,
        picture,
        label,
    );
}

/** Drops the points a steady hand would not have made. The ends always stay. */
export function thinPath(path: readonly Point[], spacing: number): Point[] {
    const kept: Point[] = [];

    path.forEach((point, index) => {
        const last = kept.at(-1);

        if (
            last === undefined ||
            index === path.length - 1 ||
            Math.hypot(point.x - last.x, point.y - last.y) >= spacing
        ) {
            kept.push(point);
        }
    });

    return kept;
}

/** A step's number: its place among the steps, so removing one renumbers the rest. */
export function stepNumber(marks: readonly Mark[], id: string): number {
    return marks.filter((mark) => mark.kind === "step").findIndex((mark) => mark.id === id) + 1;
}

export function replaceMark(document: EditorDocument, next: Mark): EditorDocument {
    return {
        ...document,
        marks: document.marks.map((mark) => (mark.id === next.id ? next : mark)),
    };
}

export function removeMark(document: EditorDocument, id: string): EditorDocument {
    return { ...document, marks: document.marks.filter((mark) => mark.id !== id) };
}

/** The marks that change the pixels under them, as the shared redaction code wants them. */
export function coverRegions(marks: readonly Mark[], picture: Size): Region[] {
    return marks.filter(isArea).flatMap((mark) => {
        if (mark.kind !== "blur" && mark.kind !== "pixelate") {
            return [];
        }

        const strength = strokeWidth(mark.size, picture) * 4;

        return [
            {
                id: mark.id,
                kind: mark.kind,
                strength: Math.round(strength),
                color: mark.color,
                x: Math.round(mark.x),
                y: Math.round(mark.y),
                width: Math.round(mark.width),
                height: Math.round(mark.height),
            },
        ];
    });
}

type ArrowShape = {
    /** Where the line stops: inside the head, so its square end never shows past the tip. */
    readonly neck: Point;
    readonly head: readonly [Point, Point, Point];
};

/** The head of an arrow, never longer than most of the arrow itself. */
export function arrowShape(from: Point, to: Point, stroke: number): ArrowShape {
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    const head = Math.min(stroke * 4.5, length * 0.7);
    const ux = length === 0 ? 1 : (to.x - from.x) / length;
    const uy = length === 0 ? 0 : (to.y - from.y) / length;
    const back = { x: to.x - ux * head, y: to.y - uy * head };
    const wing = head * 0.55;

    return {
        neck: { x: to.x - ux * head * 0.8, y: to.y - uy * head * 0.8 },
        head: [
            to,
            { x: back.x - uy * wing, y: back.y + ux * wing },
            { x: back.x + uy * wing, y: back.y - ux * wing },
        ],
    };
}
