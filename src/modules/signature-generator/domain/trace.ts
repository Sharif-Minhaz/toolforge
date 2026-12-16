/**
 * Turns a drawn signature into the outline of its ink, for the SVG.
 *
 * The outline is traced from pixels rather than read out of the font. A font's
 * own outlines would need its file, a parser, and a shaping engine to join
 * Bangla letters correctly; the canvas has already done all three, and a drawn
 * signature has no font at all. One path in means one kind of SVG out, and it
 * opens the same in every program because it needs no font installed.
 */

type Point = readonly [x: number, y: number];

/** Half-covered pixels are where a smoothed edge really runs. */
const EDGE = 127.5;

/*
 * Cell sides, and for each pattern of inside corners the sides a line enters
 * and leaves by. The ink is always on the left of the line, so the pieces of
 * neighbouring cells join head to tail. Corners: 1 top left, 2 top right,
 * 4 bottom right, 8 bottom left.
 */
const TOP = 0;
const RIGHT = 1;
const BOTTOM = 2;
const LEFT = 3;

const LINES: readonly (readonly (readonly [number, number])[])[] = [
    [],
    [[LEFT, TOP]],
    [[TOP, RIGHT]],
    [[LEFT, RIGHT]],
    [[RIGHT, BOTTOM]],
    [], // Two opposite corners: settled by the middle of the cell, below.
    [[TOP, BOTTOM]],
    [[LEFT, BOTTOM]],
    [[BOTTOM, LEFT]],
    [[BOTTOM, TOP]],
    [], // As above.
    [[BOTTOM, RIGHT]],
    [[RIGHT, LEFT]],
    [[RIGHT, TOP]],
    [[TOP, LEFT]],
    [],
];

const OPPOSITE: Record<
    5 | 10,
    Record<"apart" | "joined", readonly (readonly [number, number])[]>
> = {
    5: {
        apart: [
            [LEFT, TOP],
            [RIGHT, BOTTOM],
        ],
        joined: [
            [RIGHT, TOP],
            [LEFT, BOTTOM],
        ],
    },
    10: {
        apart: [
            [TOP, RIGHT],
            [BOTTOM, LEFT],
        ],
        joined: [
            [TOP, LEFT],
            [BOTTOM, RIGHT],
        ],
    },
};

/** The closed lines around every patch of ink. Holes run the other way round. */
export function traceContours(alpha: Uint8ClampedArray, width: number, height: number): Point[][] {
    // One empty pixel all round, so ink touching the edge still closes.
    const columns = width + 2;
    const rows = height + 2;
    const at = (x: number, y: number) =>
        x < 1 || y < 1 || x > width || y > height ? 0 : alpha[(y - 1) * width + x - 1];

    // Every crossing sits on one grid line: across from a point, or down from it.
    const down = columns * rows;
    const next = new Int32Array(down * 2).fill(-1);

    for (let y = 0; y < rows - 1; y += 1) {
        for (let x = 0; x < columns - 1; x += 1) {
            const corners = [at(x, y), at(x + 1, y), at(x + 1, y + 1), at(x, y + 1)];
            const pattern = corners.reduce(
                (bits, value, corner) => (value > EDGE ? bits | (1 << corner) : bits),
                0,
            );

            if (pattern === 0 || pattern === 15) {
                continue;
            }

            const cell = y * columns + x;
            const sides = [cell, down + cell + 1, cell + columns, down + cell];
            const lines =
                pattern === 5 || pattern === 10
                    ? OPPOSITE[pattern][
                          corners.reduce((sum, value) => sum + value, 0) / 4 > EDGE
                              ? "joined"
                              : "apart"
                      ]
                    : LINES[pattern];

            for (const [from, to] of lines) {
                next[sides[from]] = sides[to];
            }
        }
    }

    const locate = (crossing: number): Point => {
        const vertical = crossing >= down;
        const cell = vertical ? crossing - down : crossing;
        const x = cell % columns;
        const y = (cell - x) / columns;
        const a = at(x, y);
        const b = vertical ? at(x, y + 1) : at(x + 1, y);
        const along = (EDGE - a) / (b - a);

        // Back from the padded grid, and from pixel centres to pixel corners.
        return [x - 0.5 + (vertical ? 0 : along), y - 0.5 + (vertical ? along : 0)];
    };

    const contours: Point[][] = [];

    for (let start = 0; start < next.length; start += 1) {
        if (next[start] === -1) {
            continue;
        }

        const contour: Point[] = [];
        let crossing = start;

        while (next[crossing] !== -1) {
            const following = next[crossing];

            contour.push(locate(crossing));
            next[crossing] = -1;
            crossing = following;
        }

        contours.push(contour);
    }

    return contours;
}

function distanceToLine(point: Point, from: Point, to: Point): number {
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const length = Math.hypot(dx, dy);

    return length === 0
        ? Math.hypot(point[0] - from[0], point[1] - from[1])
        : Math.abs(dy * (point[0] - from[0]) - dx * (point[1] - from[1])) / length;
}

/** Drops the points a straight line would pass within `tolerance` of. */
export function simplify(points: readonly Point[], tolerance: number): Point[] {
    if (points.length < 4) {
        return [...points];
    }

    // A closed line has no ends to hold still, so it is cut at its two far points.
    let far = 0;

    points.forEach((point, index) => {
        const reach = (candidate: Point) =>
            Math.hypot(candidate[0] - points[0][0], candidate[1] - points[0][1]);

        if (reach(point) > reach(points[far])) {
            far = index;
        }
    });

    const kept = new Uint8Array(points.length + 1);
    const pending: (readonly [number, number])[] = [
        [0, far],
        [far, points.length],
    ];
    const pointAt = (index: number) => points[index % points.length];

    kept[0] = 1;
    kept[far] = 1;

    for (let span = pending.pop(); span !== undefined; span = pending.pop()) {
        const [from, to] = span;
        let worst = tolerance;
        let split = -1;

        for (let index = from + 1; index < to; index += 1) {
            const distance = distanceToLine(pointAt(index), pointAt(from), pointAt(to));

            if (distance > worst) {
                worst = distance;
                split = index;
            }
        }

        if (split !== -1) {
            kept[split] = 1;
            pending.push([from, split], [split, to]);
        }
    }

    return points.filter((_, index) => kept[index] === 1);
}

/** Turning more than this at a point is a corner of the letter, and stays one. */
const CORNER = Math.cos((50 * Math.PI) / 180);

function direction(from: Point, to: Point): Point {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;

    return [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
}

const number = (value: number) => String(Math.round(value * 10) / 10);

/** A closed line as SVG curves that pass through every point. */
function contourPath(points: readonly Point[]): string {
    const count = points.length;
    const at = (index: number) => points[(index + count) % count];
    const pair = (point: Point) => `${number(point[0])} ${number(point[1])}`;
    const tangent = (index: number): Point | null => {
        const into = direction(at(index - 1), at(index));
        const out = direction(at(index), at(index + 1));

        return into[0] * out[0] + into[1] * out[1] < CORNER
            ? null
            : direction(at(index - 1), at(index + 1));
    };

    let path = `M${pair(points[0])}`;

    for (let index = 0; index < count; index += 1) {
        const from = at(index);
        const to = at(index + 1);
        const reach = Math.hypot(to[0] - from[0], to[1] - from[1]) / 3;
        const straight = direction(from, to);
        const leaving = tangent(index) ?? straight;
        const arriving = tangent(index + 1) ?? straight;

        path += `C${pair([from[0] + leaving[0] * reach, from[1] + leaving[1] * reach])} ${pair([
            to[0] - arriving[0] * reach,
            to[1] - arriving[1] * reach,
        ])} ${pair(to)}`;
    }

    return `${path}Z`;
}

/** Patches smaller than this, in pixels, are dust from the edges rather than ink. */
const MIN_AREA = 2;

function area(points: readonly Point[]): number {
    return Math.abs(
        points.reduce((sum, [x, y], index) => {
            const [nextX, nextY] = points[(index + 1) % points.length];

            return sum + x * nextY - nextX * y;
        }, 0) / 2,
    );
}

/** The ink as one SVG path, in the pixels it was traced from. */
export function traceToPath(
    alpha: Uint8ClampedArray,
    width: number,
    height: number,
    tolerance = 0.3,
): string {
    return traceContours(alpha, width, height)
        .filter((contour) => area(contour) >= MIN_AREA)
        .map((contour) => simplify(contour, tolerance))
        .filter((contour) => contour.length > 2)
        .map(contourPath)
        .join("");
}
