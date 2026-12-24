/**
 * Turns a patch of pixels into the polygons round it.
 *
 * Marching squares over the pixel centres, on the patch blurred by a pixel, so a
 * slanted edge comes out as a line and not as stairs. Every loop is closed and no
 * two touch, which is what lets a solid be cut along them.
 */

export type Point = readonly [number, number];

/** One separate area: its edge, then the edges of the holes in it. */
export type Face = readonly (readonly Point[])[];

export type Region = {
    readonly width: number;
    readonly height: number;
    /** 1 inside, 0 outside, a byte a pixel. */
    readonly inside: Uint8Array;
};

/** Loops round less than this many pixels are noise. */
const MIN_LOOP_AREA = 12;

/** Twice over, so a corner is asked about by its neighbours' neighbours too. */
const BLUR_PASSES = 2;

/** Where the region ends, with room round it for the blur to run out in. */
function frameOf({ width, height, inside }: Region) {
    const frame = { left: width, top: height, right: -1, bottom: -1 };

    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            if (inside[y * width + x] === 1) {
                frame.left = Math.min(frame.left, x);
                frame.right = Math.max(frame.right, x);
                frame.top = Math.min(frame.top, y);
                frame.bottom = Math.max(frame.bottom, y);
            }
        }
    }

    const margin = BLUR_PASSES + 1;

    return {
        left: frame.left - margin,
        top: frame.top - margin,
        columns: frame.right - frame.left + 1 + margin * 2,
        rows: frame.bottom - frame.top + 1 + margin * 2,
    };
}

/** Each value the weighted mean of itself and its two neighbours, across and then down. */
function blur(values: Float32Array, columns: number, rows: number): Float32Array {
    const across = new Float32Array(values.length);
    const down = new Float32Array(values.length);

    for (let at = 0; at < values.length; at += 1) {
        const x = at % columns;

        across[at] =
            (values[at] * 2 +
                (x > 0 ? values[at - 1] : 0) +
                (x < columns - 1 ? values[at + 1] : 0)) /
            4;
    }

    for (let at = 0; at < values.length; at += 1) {
        down[at] =
            (across[at] * 2 +
                (at >= columns ? across[at - columns] : 0) +
                (at < columns * (rows - 1) ? across[at + columns] : 0)) /
            4;
    }

    return down;
}

export function signedArea(loop: readonly Point[]): number {
    return (
        loop.reduce((sum, [x, y], index) => {
            const [nextX, nextY] = loop[(index + 1) % loop.length];

            return sum + x * nextY - nextX * y;
        }, 0) / 2
    );
}

function isInside([x, y]: Point, loop: readonly Point[]): boolean {
    let inside = false;

    loop.forEach(([ax, ay], index) => {
        const [bx, by] = loop[(index + 1) % loop.length];

        if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) {
            inside = !inside;
        }
    });

    return inside;
}

/** Every loop round the region, in pixels: with y down, outer edges run clockwise. */
function loopsOf(region: Region): Point[][] {
    const { left, top, columns, rows } = frameOf(region);

    if (columns <= 0 || rows <= 0) {
        return [];
    }

    let field: Float32Array = new Float32Array(columns * rows);

    for (let row = 0; row < rows; row += 1) {
        for (let column = 0; column < columns; column += 1) {
            const [x, y] = [left + column, top + row];

            if (x >= 0 && y >= 0 && x < region.width && y < region.height) {
                field[row * columns + column] = region.inside[y * region.width + x];
            }
        }
    }

    for (let pass = 0; pass < BLUR_PASSES; pass += 1) {
        field = blur(field, columns, rows);
    }

    /**
     * Where the outline goes from each place it crosses the grid, keyed by the
     * crossing: twice the point left of or above it, plus one for a vertical step.
     */
    const next = new Map<number, number>();
    const isIn = (at: number) => field[at] >= 0.5;

    for (let row = 0; row < rows - 1; row += 1) {
        for (let column = 0; column < columns - 1; column += 1) {
            const at = row * columns + column;
            const corners = [at, at + 1, at + columns + 1, at + columns];
            const crossings = [at * 2, (at + 1) * 2 + 1, (at + columns) * 2, at * 2 + 1];
            const inside = corners.map(isIn);
            const leaves = [0, 1, 2, 3].filter((side) => inside[side] && !inside[(side + 1) % 4]);
            const enters = [0, 1, 2, 3].filter((side) => !inside[side] && inside[(side + 1) % 4]);

            // Two corners across from each other: joined when the middle is inside.
            const joined =
                leaves.length === 2 &&
                corners.reduce((sum, corner) => sum + field[corner], 0) / 4 >= 0.5;

            for (const side of leaves) {
                const enter =
                    leaves.length === 1
                        ? enters[0]
                        : enters.find((other) => other === (side + (joined ? 1 : 3)) % 4);

                if (enter !== undefined) {
                    next.set(crossings[side], crossings[enter]);
                }
            }
        }
    }

    const place = (crossing: number): Point => {
        const at = Math.floor(crossing / 2);
        const beside = crossing % 2 === 0 ? at + 1 : at + columns;
        const share = (0.5 - field[at]) / (field[beside] - field[at]);
        const [column, row] = [at % columns, Math.floor(at / columns)];

        // A pixel's centre is half a pixel in from its corner.
        return crossing % 2 === 0
            ? [left + column + share + 0.5, top + row + 0.5]
            : [left + column + 0.5, top + row + share + 0.5];
    };
    const loops: Point[][] = [];

    for (const start of next.keys()) {
        const loop: Point[] = [];
        let crossing: number | undefined = start;

        while (crossing !== undefined && next.has(crossing)) {
            const following: number | undefined = next.get(crossing);

            loop.push(place(crossing));
            next.delete(crossing);
            crossing = following;
        }

        if (loop.length >= 3) {
            loops.push(loop);
        }
    }

    return loops;
}

/** The points of an open run that a straight line within `slack` cannot stand in for. */
export function thin(run: readonly Point[], slack: number): Point[] {
    const keep = new Uint8Array(run.length);
    const waiting: [number, number][] = [[0, run.length - 1]];

    keep[0] = 1;
    keep[run.length - 1] = 1;

    while (waiting.length > 0) {
        const [first, last] = waiting.pop() ?? [0, 0];
        const [[ax, ay], [bx, by]] = [run[first], run[last]];
        const length = Math.hypot(bx - ax, by - ay);
        let furthest = -1;
        let most = slack;

        for (let index = first + 1; index < last; index += 1) {
            const [x, y] = run[index];
            const away =
                length < 1e-9
                    ? Math.hypot(x - ax, y - ay)
                    : Math.abs((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / length;

            if (away > most) {
                most = away;
                furthest = index;
            }
        }

        if (furthest !== -1) {
            keep[furthest] = 1;
            waiting.push([first, furthest], [furthest, last]);
        }
    }

    return run.filter((_, index) => keep[index] === 1);
}

/** The point of the loop furthest from one of its own, which is a corner if anything is. */
function furthestFrom([fromX, fromY]: Point, loop: readonly Point[]): number {
    let [furthest, most] = [0, -1];

    loop.forEach(([x, y], index) => {
        const away = Math.hypot(x - fromX, y - fromY);

        if (away > most) {
            [furthest, most] = [index, away];
        }
    });

    return furthest;
}

/** The loop with as few points as stay within `slack` of it. */
export function simplify(loop: readonly Point[], slack: number): Point[] {
    const start = furthestFrom(loop[0], loop);
    const turned = [...loop.slice(start), ...loop.slice(0, start)];
    const middle = furthestFrom(turned[0], turned);

    return middle === 0
        ? [...loop]
        : [
              ...thin(turned.slice(0, middle + 1), slack).slice(0, -1),
              ...thin([...turned.slice(middle), turned[0]], slack).slice(0, -1),
          ];
}

/** Every separate area of a region with the holes in it, in pixels. */
export function traceRegion(region: Region, slack: number): Face[] {
    const loops = loopsOf(region)
        .map((loop) => ({ loop, area: signedArea(loop) }))
        .filter(({ area }) => Math.abs(area) >= MIN_LOOP_AREA);
    const outers = loops.filter(({ area }) => area > 0);
    const holes = loops.filter(({ area }) => area < 0);

    return outers.flatMap(({ loop, area }): Face[] => {
        const own = holes.filter(
            (hole) =>
                -hole.area < area &&
                isInside(hole.loop[0], loop) &&
                // The nearest one out: an island in a hole has edges of its own.
                !outers.some(
                    (other) =>
                        other.loop !== loop &&
                        other.area < area &&
                        isInside(hole.loop[0], other.loop),
                ),
        );
        const rings = [loop, ...own.map((hole) => hole.loop)]
            .map((ring) => simplify(ring, slack))
            .filter((ring) => ring.length >= 3);

        return rings.length === 0 ? [] : [rings];
    });
}
