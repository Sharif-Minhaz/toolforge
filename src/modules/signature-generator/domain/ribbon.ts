import type { Flourish, InkBox, PenPoint, RibbonPoint } from "../types";

/** Pointer speed, on the pad's grid per millisecond, at which the line is at its thinnest. */
const FAST = 3;

/** How much of each new width is taken up at once; the rest comes from the last one. */
const EASE = 0.35;

/** Pieces each curve between two pointer positions is drawn in. */
const CURVE_STEPS = 6;

function targetWidth(from: PenPoint, to: PenPoint, pen: number): number {
    if (to.pressure !== null) {
        return pen * (0.35 + 1.3 * to.pressure);
    }

    const distance = Math.hypot(to.x - from.x, to.y - from.y);
    const speed = distance / Math.max(1, to.time - from.time);

    // Ink: a slow pen leaves more of it.
    return pen * (1.3 - 0.95 * Math.min(1, speed / FAST));
}

/**
 * A pen stroke as a line of changing thickness.
 *
 * Curves run through the midpoints between pointer positions, with the
 * positions themselves as the control points, which is what removes the corners
 * a sixty-times-a-second pointer leaves.
 */
export function strokeToRibbon(points: readonly PenPoint[], pen: number): RibbonPoint[] {
    const first = points[0];

    if (first === undefined) {
        return [];
    }

    let width = first.pressure === null ? pen : targetWidth(first, first, pen);
    const ribbon: RibbonPoint[] = [{ x: first.x, y: first.y, width }];

    for (let index = 1; index < points.length; index += 1) {
        const control = points[index - 1];
        const point = points[index];
        const start = ribbon[ribbon.length - 1];
        const end = { x: (control.x + point.x) / 2, y: (control.y + point.y) / 2 };
        const next = width + (targetWidth(control, point, pen) - width) * EASE;

        for (let step = 1; step <= CURVE_STEPS; step += 1) {
            const t = step / CURVE_STEPS;
            const u = 1 - t;

            ribbon.push({
                x: u * u * start.x + 2 * u * t * control.x + t * t * end.x,
                y: u * u * start.y + 2 * u * t * control.y + t * t * end.y,
                width: width + (next - width) * t,
            });
        }

        width = next;
    }

    const last = points[points.length - 1];

    if (points.length > 1) {
        ribbon.push({ x: last.x, y: last.y, width: width * 0.6 });
    }

    return ribbon;
}

type Point = readonly [x: number, y: number];

/** Cubic curves, each starting where the last ended, as a share of the letters' width and size. */
type FlourishShape = { readonly start: Point; readonly curves: readonly (readonly Point[])[] };

const SHAPES: Record<Exclude<Flourish, "none">, FlourishShape> = {
    // x runs 0–1 across the name; y is in letter sizes below the baseline.
    underline: {
        start: [-0.02, 0.3],
        curves: [
            [
                [0.3, 0.24],
                [0.7, 0.2],
                [1.06, 0.16],
            ],
        ],
    },
    swoosh: {
        start: [1.02, 0.02],
        curves: [
            [
                [1.16, 0.2],
                [0.7, 0.3],
                [0.1, 0.36],
            ],
            [
                [-0.12, 0.38],
                [0.1, 0.26],
                [0.62, 0.3],
            ],
        ],
    },
    loop: {
        start: [-0.04, 0.34],
        curves: [
            [
                [0.4, 0.2],
                [0.95, 0.14],
                [0.98, 0.28],
            ],
            [
                [1, 0.4],
                [0.82, 0.4],
                [0.84, 0.28],
            ],
            [
                [0.86, 0.18],
                [1.02, 0.2],
                [1.14, 0.14],
            ],
        ],
    },
};

const FLOURISH_STEPS = 40;

/** The line under a typed name, thin at both ends like a pen landing and lifting. */
export function flourishRibbon(flourish: Flourish, box: InkBox, size: number): RibbonPoint[] {
    if (flourish === "none") {
        return [];
    }

    const { start, curves } = SHAPES[flourish];
    const place = ([x, y]: Point): Point => [
        box.left + (box.right - box.left) * x,
        box.baseline + size * y,
    ];
    const ribbon: RibbonPoint[] = [];
    const total = curves.length * FLOURISH_STEPS;
    let from = place(start);

    curves.forEach((curve, index) => {
        const [c1, c2, to] = curve.map(place);

        for (let step = index === 0 ? 0 : 1; step <= FLOURISH_STEPS; step += 1) {
            const t = step / FLOURISH_STEPS;
            const u = 1 - t;
            const along = (index * FLOURISH_STEPS + step) / total;
            const mix = (axis: 0 | 1) =>
                u * u * u * from[axis] +
                3 * u * u * t * c1[axis] +
                3 * u * t * t * c2[axis] +
                t * t * t * to[axis];

            ribbon.push({
                x: mix(0),
                y: mix(1),
                width: size * (0.008 + 0.026 * Math.sin(Math.PI * along)),
            });
        }

        from = to;
    });

    return ribbon;
}
