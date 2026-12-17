import type { SeededRandom } from "@/modules/tools/domain/seeded-random";
import type { Point, Stroke } from "../types";

/** Distance between the points a drawn line is bent at, in page units. */
const STEP = 14;

/** A number in `[-1, 1)`. */
export function wander(random: SeededRandom): number {
    return random() * 2 - 1;
}

/** A slow, smooth drift along a line: two waves that never line up the same way twice. */
export function drift(random: SeededRandom, reach: number): (distance: number) => number {
    const first = { phase: random() * Math.PI * 2, length: 180 + random() * 160 };
    const second = { phase: random() * Math.PI * 2, length: 55 + random() * 50 };

    return (distance) =>
        reach *
        (0.7 * Math.sin((distance / first.length) * Math.PI * 2 + first.phase) +
            0.3 * Math.sin((distance / second.length) * Math.PI * 2 + second.phase));
}

type PenLine = { readonly width: number; readonly wobble: number; readonly strength?: number };

/** A line drawn without a ruler: it bends a little and misses its ends by a hair. */
export function drawLine(
    random: SeededRandom,
    from: Point,
    to: Point,
    { width, wobble, strength = 1 }: PenLine,
): Stroke {
    const length = Math.hypot(to.x - from.x, to.y - from.y);

    if (length === 0) {
        return { points: [from, from], width, strength };
    }

    const along = { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
    const away = drift(random, wobble);
    // Held to zero at both ends, or the corners of a table would not meet.
    const hold = (distance: number) => Math.min(1, distance / 30, (length - distance) / 30);
    const miss = Math.min(3, wobble) * 0.8;
    const steps = Math.max(1, Math.ceil(length / STEP));
    const points = Array.from({ length: steps + 1 }, (_, index) => {
        const distance = (length * index) / steps;
        const off = away(distance) * hold(distance) + wander(random) * wobble * 0.08;

        return {
            x: from.x + along.x * distance - along.y * off,
            y: from.y + along.y * distance + along.x * off,
        };
    });

    points[0] = {
        x: points[0].x - along.x * miss * random(),
        y: points[0].y - along.y * miss * random(),
    };
    points[steps] = {
        x: points[steps].x + along.x * miss * random(),
        y: points[steps].y + along.y * miss * random(),
    };

    return { points, width, strength };
}

/** The corners of an arc, as a hand draws one: the radius breathes as it goes round. */
export function arcPoints(
    centre: Point,
    radius: (angle: number) => number,
    from: number,
    to: number,
): Point[] {
    const steps = Math.max(2, Math.ceil((Math.abs(to - from) * radius(from)) / (STEP * 0.6)));

    return Array.from({ length: steps + 1 }, (_, index) => {
        const angle = from + ((to - from) * index) / steps;
        const reach = radius(angle);

        return { x: centre.x + Math.cos(angle) * reach, y: centre.y + Math.sin(angle) * reach };
    });
}

/**
 * Fills a shape with parallel pen strokes. Each is where one slanted ruler line
 * crosses the outline, in pairs, so a shape with a hole keeps its hole.
 */
export function hatch(
    random: SeededRandom,
    outline: readonly Point[],
    { angle, spacing, width }: { angle: number; spacing: number; width: number },
): Stroke[] {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const turned = outline.map(({ x, y }) => ({ x: x * cos + y * sin, y: y * cos - x * sin }));
    const top = Math.min(...turned.map((point) => point.y));
    const bottom = Math.max(...turned.map((point) => point.y));
    const strokes: Stroke[] = [];

    for (let y = top + spacing * 0.6; y < bottom; y += spacing * (1 + wander(random) * 0.15)) {
        const crossings = turned
            .flatMap((point, index) => {
                const next = turned[(index + 1) % turned.length];

                return point.y <= y === next.y <= y
                    ? []
                    : [point.x + ((y - point.y) / (next.y - point.y)) * (next.x - point.x)];
            })
            .toSorted((a, b) => a - b);

        for (let index = 0; index + 1 < crossings.length; index += 2) {
            const from = crossings[index] + random() * 2;
            const to = crossings[index + 1] - random() * 2;

            if (to - from < 3) {
                continue;
            }

            const back = (x: number): Point => ({ x: x * cos - y * sin, y: x * sin + y * cos });

            strokes.push(
                drawLine(random, back(from), back(to), { width, wobble: 0.7, strength: 0.8 }),
            );
        }
    }

    return strokes;
}
