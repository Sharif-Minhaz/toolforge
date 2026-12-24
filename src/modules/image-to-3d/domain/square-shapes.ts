import { depthInside, regions } from "./cut-out";
import { thin, type Point } from "./trace";

/**
 * What the cut-out photo says about the shape of each part, when it shows one side
 * of the object and no other.
 *
 * Seen square on, a part's outline is its shape. A box round a tank's hull is a
 * brick; the pixels in that box are a sloped nose, a flat deck and the curve of the
 * tracks. Everything here works in the photo's own pixels and knows nothing of depth.
 */

export type Rect = {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
};

/** The object cut from its photo: 1 where it is, 0 behind it. */
export type Cutting = {
    readonly width: number;
    readonly height: number;
    readonly object: Uint8Array;
};

/** Whether a place in the picture is on a part. */
export type Stamp = (x: number, y: number) => boolean;

export function sizeOf({ left, top, right, bottom }: Rect): readonly [number, number] {
    return [right - left, bottom - top];
}

export function centreOf({ left, top, right, bottom }: Rect): Point {
    return [(left + right) / 2, (top + bottom) / 2];
}

export function areaOf(rect: Rect): number {
    const [width, height] = sizeOf(rect);

    return Math.max(0, width) * Math.max(0, height);
}

export function isOn({ width, height, object }: Cutting, x: number, y: number): boolean {
    const [column, row] = [Math.floor(x), Math.floor(y)];

    return (
        column >= 0 &&
        row >= 0 &&
        column < width &&
        row < height &&
        object[row * width + column] === 1
    );
}

export function rectStamp({ left, top, right, bottom }: Rect): Stamp {
    return (x, y) => x >= left && x < right && y >= top && y < bottom;
}

export function ovalStamp(rect: Rect): Stamp {
    const [x0, y0] = centreOf(rect);
    const [width, height] = sizeOf(rect);

    return (x, y) => ((x - x0) / (width / 2)) ** 2 + ((y - y0) / (height / 2)) ** 2 <= 1;
}

/** A band of one thickness between two places. */
export function bandStamp(from: Point, to: Point, thickness: number): Stamp {
    const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
    const length = Math.hypot(dx, dy) || 1;

    return (x, y) => {
        const [px, py] = [x - from[0], y - from[1]];
        const along = (px * dx + py * dy) / length;

        return (
            along >= 0 && along <= length && Math.abs(px * dy - py * dx) / length <= thickness / 2
        );
    };
}

const GRID = 24;

/** The share of one part's picture that `test` holds for. */
export function shareOf(rect: Rect, stamp: Stamp, test: Stamp): number {
    const [width, height] = sizeOf(rect);
    let [all, passing] = [0, 0];

    for (let row = 0; row < GRID; row += 1) {
        for (let column = 0; column < GRID; column += 1) {
            const x = rect.left + ((column + 0.5) / GRID) * width;
            const y = rect.top + ((row + 0.5) / GRID) * height;

            if (stamp(x, y)) {
                all += 1;
                passing += test(x, y) ? 1 : 0;
            }
        }
    }

    return all === 0 ? 0 : passing / all;
}

/** How far outside a part its surroundings are looked at, as a share of the photo. */
const RIM_SHARE = 0.005;

/**
 * How much of a part's edge has more of the object on the other side: 1 for a window
 * in a car's door, near nothing for the funnel on top of an engine.
 */
export function heldShare(cutting: Cutting, rect: Rect, stamp: Stamp): number {
    const reach = Math.max(2, Math.max(cutting.width, cutting.height) * RIM_SHARE);
    let [all, held] = [0, 0];

    for (let y = rect.top - reach; y < rect.bottom + reach; y += 1.5) {
        for (let x = rect.left - reach; x < rect.right + reach; x += 1.5) {
            const beside =
                !stamp(x, y) &&
                (stamp(x - reach, y) ||
                    stamp(x + reach, y) ||
                    stamp(x, y - reach) ||
                    stamp(x, y + reach));

            if (beside) {
                all += 1;
                held += isOn(cutting, x, y) ? 1 : 0;
            }
        }
    }

    return all === 0 ? 0 : held / all;
}

/** Directions a circle's edge is looked for in, and how many must find it. */
const SPOKES = 72;
const MIN_SPOKES = 15;

/** How far off its box a circle's edge may be, as a share of its radius. */
const RIM_SLACK = 0.25;

/** How near a circle runs to a point that is on it, as a share of its radius and in pixels. */
const ON_CIRCLE = 0.03;
const MIN_ON_CIRCLE = 1;

/** Points a circle is tried through, three at a time: few enough for every three. */
const TRIED_POINTS = 24;

/** With all but this few of the points on it, there is no better circle to look for. */
const NEARLY_ALL = 0.9;

type Circle = { readonly x: number; readonly y: number; readonly radius: number };

/**
 * The most points that are on one circle, of about the size and place expected.
 *
 * What is found round a wheel is not all wheel. The ground under a tank's and the track
 * beside it pulled the circle an eighth of its radius down, when each point had its say.
 */
function onOneCircle(points: readonly Point[], { x, y, radius }: Circle): readonly Point[] {
    const step = Math.max(1, Math.ceil(points.length / TRIED_POINTS));
    const tried = points.filter((_, index) => index % step === 0);
    const slack = Math.max(MIN_ON_CIRCLE, radius * ON_CIRCLE);
    let best: readonly Point[] = [];

    for (let first = 0; first < tried.length; first += 1) {
        for (let second = first + 1; second < tried.length; second += 1) {
            for (let third = second + 1; third < tried.length; third += 1) {
                const circle = circleThrough([tried[first], tried[second], tried[third]]);

                if (
                    circle === null ||
                    Math.abs(circle.radius - radius) > radius * RIM_SLACK ||
                    Math.hypot(circle.x - x, circle.y - y) > radius * RIM_SLACK
                ) {
                    continue;
                }

                const on = points.filter(
                    ([px, py]) =>
                        Math.abs(Math.hypot(px - circle.x, py - circle.y) - circle.radius) <= slack,
                );

                if (on.length > points.length * NEARLY_ALL) {
                    return on;
                }

                best = on.length > best.length ? on : best;
            }
        }
    }

    return best;
}

/**
 * Puts a circle on the edge the photo shows of it.
 *
 * A box is good to about a hundredth of the photo, and for a wheel that is a crescent of
 * tyre left over for the body behind it to be made of. Whatever arc of its edge is
 * against the backdrop says exactly where it is; with too little of one the box stands.
 */
export function fitCircle(cutting: Cutting, rect: Rect): Rect {
    let [x, y] = centreOf(rect);
    let radius = (sizeOf(rect)[0] + sizeOf(rect)[1]) / 4;

    for (let pass = 0; pass < 3; pass += 1) {
        const edge = Array.from({ length: SPOKES }, (_, spoke): Point | null => {
            const angle = (spoke / SPOKES) * Math.PI * 2;
            const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
            let away = radius * (1 - RIM_SLACK);

            if (!isOn(cutting, x + dx * away, y + dy * away)) {
                return null;
            }

            while (away < radius * (1 + RIM_SLACK) && isOn(cutting, x + dx * away, y + dy * away)) {
                away += 0.5;
            }

            return away < radius * (1 + RIM_SLACK) ? [x + dx * away, y + dy * away] : null;
        }).filter((point) => point !== null);
        const own = onOneCircle(edge, { x, y, radius });

        if (own.length < MIN_SPOKES) {
            return rect;
        }

        const found = circleThrough(own);

        if (
            found === null ||
            Math.hypot(found.x - x, found.y - y) > radius * RIM_SLACK ||
            Math.abs(found.radius - radius) > radius * RIM_SLACK
        ) {
            return rect;
        }

        ({ x, y, radius } = found);
    }

    return { left: x - radius, top: y - radius, right: x + radius, bottom: y + radius };
}

/** The circle nearest to a set of points: the least-squares solution of x² + y² + ax + by + c = 0. */
function circleThrough(points: readonly Point[]): Circle | null {
    const mean = (axis: 0 | 1) =>
        points.reduce((sum, point) => sum + point[axis], 0) / points.length;
    const [x0, y0] = [mean(0), mean(1)];
    let [xx, xy, yy, xz, yz, zz] = [0, 0, 0, 0, 0, 0];

    for (const [px, py] of points) {
        const [x, y] = [px - x0, py - y0];
        const square = x * x + y * y;

        xx += x * x;
        xy += x * y;
        yy += y * y;
        xz += x * square;
        yz += y * square;
        zz += square;
    }

    const area = xx * yy - xy * xy;

    if (area < 1e-6) {
        return null;
    }

    const [x, y] = [(xz * yy - yz * xy) / area / 2, (yz * xx - xz * xy) / area / 2];

    return { x: x + x0, y: y + y0, radius: Math.sqrt(x * x + y * y + zz / points.length) };
}

/** How thick a region is where it is thickest, in pixels. */
export function thickest(bits: Uint8Array, width: number): number {
    return 2 * depthInside(bits, width).reduce((most, depth) => Math.max(most, depth), 0);
}

/**
 * How thick a bent rod is along most of it. A shadow caught between a handle and its jug is
 * as wide as the gap it lies in, and the handle is not.
 */
export function thickness(bits: Uint8Array, width: number): number {
    const depth = depthInside(bits, width);
    const ridge = [...depth.keys()].filter(
        (at) =>
            depth[at] > 0 &&
            [1, width, width + 1, width - 1].every(
                (step) => !(depth[at - step] > depth[at]) && !(depth[at + step] > depth[at]),
            ),
    );

    return 2 * middleOf(ridge.map((at) => depth[at]));
}

/** A round part seen from the side: its middle line and its half width all along it. */
export type Turned = {
    /** The two ends of the middle line: the lower first, or the left. */
    readonly from: Point;
    readonly to: Point;
    /** `[half width, distance from the first end]`, in pixels. */
    readonly profile: readonly Point[];
    readonly radius: number;
    /** What it covers in the picture, and the box round that. */
    readonly stamp: Stamp;
    readonly rect: Rect;
};

/** How far past its box a part's own edge is looked for, as a share of the part and of the photo. */
const SNAP_SHARE = 0.6;
const SNAP_PHOTO_SHARE = 0.012;

/** Leaning less than this, a part was drawn upright by an unsteady hand. */
const MIN_LEAN = 0.035;

/** How far past its box a part's end is looked for, and how far it runs into what it meets. */
const END_SHARE = 0.02;

/** The middle line may wander by this share of the half width before the part is bent. */
const MAX_WANDER = 0.22;

/** The straight line nearest to a run of points, as its value and slope. */
function lineThrough(points: readonly Point[]): { at: (t: number) => number; slope: number } {
    const mean = (axis: 0 | 1) =>
        points.reduce((sum, point) => sum + point[axis], 0) / points.length;
    const [t0, c0] = [mean(0), mean(1)];
    const spreadOut = points.reduce((sum, [t]) => sum + (t - t0) ** 2, 0);
    const slope =
        spreadOut === 0
            ? 0
            : points.reduce((sum, [t, c]) => sum + (t - t0) * (c - c0), 0) / spreadOut;

    return { at: (t) => c0 + (t - t0) * slope, slope };
}

export function middleOf(values: readonly number[]): number {
    return values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
}

/**
 * Reads a turned part's profile off its picture, a row of pixels at a time.
 *
 * The box says roughly where it is; the object's own edge, just inside or just
 * outside that box, says exactly. Where one side has no edge the other speaks for
 * both, and where neither has — a barrel running into its turret — the rows beside it
 * do. `null` when the part is not round about a straight line after all.
 */
export function measureTurned(cutting: Cutting, rect: Rect, upright: boolean): Turned | null {
    const [first, last] = upright ? [rect.top, rect.bottom] : [rect.left, rect.right];
    const [low, high] = upright ? [rect.left, rect.right] : [rect.top, rect.bottom];
    const [middle, half] = [(low + high) / 2, (high - low) / 2];
    const longer = Math.max(cutting.width, cutting.height);
    const limit = half + Math.max(2, Math.min(half * SNAP_SHARE, longer * SNAP_PHOTO_SHARE));
    const on = (t: number, c: number) => (upright ? isOn(cutting, c, t) : isOn(cutting, t, c));
    const count = Math.floor(last - first);
    const rowAt = (t: number) => {
        const seed = Array.from({ length: Math.ceil(half) * 2 }, (__, away) =>
            away % 2 === 0 ? middle + away / 2 : middle - (away + 1) / 2,
        ).find((c) => on(t, c));

        if (seed === undefined) {
            return null;
        }

        let [from, to] = [seed, seed];

        while (from > middle - limit && on(t, from - 1)) from -= 1;
        while (to < middle + limit && on(t, to + 1)) to += 1;

        // No edge there: something is joined on, or the part runs into it.
        return {
            t,
            from: from <= middle - limit ? null : from - 0.5,
            to: to >= middle + limit ? null : to + 0.5,
        };
    };
    const rows = Array.from({ length: Math.max(0, count) }, (_, step) =>
        rowAt(first + step + 0.5),
    ).filter((row) => row !== null);

    if (count < 4 || rows.length < count * 0.6) {
        return null;
    }

    const free = rows.flatMap(({ t, from, to }) =>
        from === null || to === null ? [] : [{ t, at: (from + to) / 2, half: (to - from) / 2 }],
    );
    const line =
        free.length < rows.length * 0.3
            ? { at: () => middle, slope: 0 }
            : lineThrough(free.map(({ t, at }) => [t, at]));
    const leans = Math.abs(line.slope) >= MIN_LEAN;
    const level = free.length === 0 ? middle : middleOf(free.map(({ at }) => at));
    const centre = leans ? line.at : () => level;
    const squeeze = Math.cos(Math.atan(leans ? line.slope : 0));
    // A mug is as wide behind its handle as it is on the side without one.
    const measured = rows.map(({ t, from, to }) =>
        from !== null && to !== null
            ? (to - from) / 2
            : from !== null
              ? centre(t) - from
              : to !== null
                ? to - centre(t)
                : null,
    );
    const known = measured.flatMap((value, index) => (value === null ? [] : [index]));
    const halves = measured.map((value, index) => {
        const before = known.findLast((other) => other <= index);
        const after = known.find((other) => other >= index);
        const [low, high] = [before ?? after, after ?? before];

        if (value !== null || low === undefined || high === undefined) {
            return (value ?? half) * squeeze;
        }

        const share = high === low ? 0 : (index - low) / (high - low);

        return ((measured[low] ?? half) * (1 - share) + (measured[high] ?? half) * share) * squeeze;
    });
    const typical = middleOf(halves);
    const wander = Math.sqrt(
        free.reduce((sum, { t, at }) => sum + (at - centre(t)) ** 2, 0) / Math.max(1, free.length),
    );

    if (wander > typical * MAX_WANDER + 1) {
        return null;
    }

    // One pixel of a rivet or a stray hair is not the part's width there.
    const smooth = halves.map((_, index) =>
        middleOf(halves.slice(Math.max(0, index - 2), index + 3)),
    );
    // From its own last row on to where it ends, the box being a little off either way: a
    // knob narrows to its tip. Where it meets something it runs on into it, or the two are
    // only just touching.
    const beyond = (end: number, way: number, last: number) => {
        const more: { t: number; half: number }[] = [];
        let [at, before] = [end, last];

        for (let step = 0; step < longer * END_SHARE; step += 1) {
            const t = at + way * 0.5;
            const row = on(t, centre(t)) ? rowAt(t) : null;

            if (row === null) {
                return { at, more };
            }

            if (row.from === null || row.to === null) {
                break;
            }

            const own = ((row.to - row.from) / 2) * squeeze;

            if (Math.abs(own - before) > Math.max(2, before * 0.35)) {
                break;
            }

            more.push({ t, half: own });
            [at, before] = [at + way, own];
        }

        return {
            at: on(at + way * 3, centre(at + way * 3))
                ? at + way * Math.min(typical, longer * END_SHARE)
                : at,
            more,
        };
    };
    const [head, tail] = [
        beyond(rows[0].t - 0.5, -1, smooth[0]),
        beyond(rows[rows.length - 1].t + 0.5, 1, smooth[smooth.length - 1]),
    ];
    const ends = [head.at, tail.at];
    const all = [
        ...head.more.toReversed(),
        ...rows.map(({ t }, index) => ({ t, half: smooth[index] })),
        ...tail.more,
    ];
    const place = (t: number): Point => (upright ? [centre(t), t] : [t, centre(t)]);
    const [from, to] = upright
        ? [place(ends[1]), place(ends[0])]
        : [place(ends[0]), place(ends[1])];
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const placed = all.map(({ t, half: own }): Point => {
        const share = (t - ends[0]) / (ends[1] - ends[0]);

        return [(upright ? 1 - share : share) * length, own];
    });
    const ordered = upright ? placed.toReversed() : placed;
    const profile = thin(
        [[0, ordered[0][1]], ...ordered, [length, ordered[ordered.length - 1][1]]],
        0.7,
    );

    const radius = Math.max(...profile.map(([, across]) => across));

    return {
        from,
        to,
        profile: profile.map(([t, across]): Point => [across, t]),
        radius,
        rect: {
            left: Math.min(from[0], to[0]) - (upright ? radius : 0),
            right: Math.max(from[0], to[0]) + (upright ? radius : 0),
            top: Math.min(from[1], to[1]) - (upright ? 0 : radius),
            bottom: Math.max(from[1], to[1]) + (upright ? 0 : radius),
        },
        stamp: (x, y) => {
            const [t, c] = upright ? [y, x] : [x, y];
            const row = Math.min(all.length - 1, Math.max(0, Math.round(t - all[0].t)));

            return (
                t >= ends[0] && t <= ends[1] && Math.abs(c - centre(t)) * squeeze <= all[row].half
            );
        },
    };
}

/** How thick a straight piece is, measured across it wherever nothing else is beside it. */
export function measureThickness(
    cutting: Cutting,
    from: Point,
    to: Point,
    expected: number,
): number {
    const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
    const length = Math.hypot(dx, dy) || 1;
    const [nx, ny] = [-dy / length, dx / length];
    const limit = expected * 1.6 + 2;
    const found = Array.from({ length: 21 }, (_, step) => {
        const share = 0.15 + (step / 20) * 0.7;
        const [x, y] = [from[0] + dx * share, from[1] + dy * share];
        const reach = (way: number) => {
            let away = 0;

            while (away < limit && isOn(cutting, x + nx * way * away, y + ny * way * away)) {
                away += 0.5;
            }

            return away;
        };
        const [left, right] = [reach(-1), reach(1)];

        return left === 0 || right === 0 || left >= limit || right >= limit ? null : left + right;
    }).filter((thickness) => thickness !== null);

    return found.length < 5 ? expected : middleOf(found);
}

/** Something of the object is under this much of a line, or no rod runs along it. */
const MIN_ALONG = 0.8;

/** How much more of the other diagonal must be on the object than of the one described. */
const OTHER_WAY = 0.15;

/** A box this much wider than the rod in it has the rod going from corner to corner. */
const SLANTS = 1.5;

/**
 * Where a straight rod runs in its box: along it, or from corner to corner, and then
 * whichever way the photo has it. `described` points from the first end to the second.
 */
export function rodIn(
    cutting: Cutting | null,
    rect: Rect,
    thick: number,
    [dx, dy]: Point,
): readonly [from: Point, to: Point] | null {
    const [width, height] = sizeOf(rect);
    const [x, y] = centreOf(rect);
    const [right, down] = [Math.sign(dx) || 1, Math.sign(dy) || 1];
    const across = (halfX: number, halfY: number) =>
        [
            [x - halfX, y - halfY],
            [x + halfX, y + halfY],
        ] as const;

    if (Math.min(width, height) <= thick * SLANTS) {
        return width > height ? across((width / 2) * right, 0) : across(0, (height / 2) * down);
    }

    // From corner to corner, less half its own thickness at each.
    const length = Math.hypot(width, height);
    const halfX = (width - (thick * height) / length) / 2;
    const halfY = (height - (thick * width) / length) / 2;
    const [described, other] = [right, -right].map((way) => across(halfX * way, halfY * down));

    if (cutting === null) {
        return described;
    }

    const along = ([from, to]: readonly [Point, Point]) =>
        Array.from({ length: 41 }, (_, step) => step / 40).filter((share) =>
            isOn(cutting, from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share),
        ).length / 41;
    const best = along(other) > along(described) + OTHER_WAY ? other : described;

    return along(best) < MIN_ALONG ? null : best;
}

export type Claim = {
    readonly rect: Rect;
    readonly stamp: Stamp;
    /** A block, whose outline is whatever of the object it is left with. */
    readonly isBlock: boolean;
    /** Ends where a larger part begins, as a handle does at its jug. */
    readonly isHandle: boolean;
    /** Has a block behind it, as a tank's wheels have its tracks. */
    readonly isBacked: boolean;
    /** How far back it starts and how far forward it ends. */
    readonly back: number;
    readonly front: number;
};

/** Held by the rest of the object along less of its edge than this, a part stands out from it. */
const STANDS_OUT = 0.5;

/** A part is inside another when this much of its picture is. */
export const MIN_INSIDE = 0.88;

/** Pixels neither here nor there, as a share of the photo: gaps between boxes, a hairline. */
const HAIR_SHARE = 0.003;

/** The same where no box was drawn: the ground under a tank is a line a little thicker. */
const LINE_SHARE = 0.005;

/** The line a drawing stands on is no thicker than this, and this near the foot of the object. */
const GROUND_SHARE = 0.015;

/** How wide a spur off a block may be before it is certainly the block's. */
const SPUR_SHARE = 0.012;

/** A stray area smaller than this, as a share of the object, is not a part nobody named. */
const MIN_LOOSE_SHARE = 0.015;

/** Nor is one of a block's own areas, as a share of the block. */
const MIN_AREA_SHARE = 0.04;

/** `value` carried `reach` pixels out along the rows, and then down the columns. */
function carried(bits: Uint8Array, width: number, value: 0 | 1, reach: number): Uint8Array {
    const frame = frameOf(bits, width);

    if (frame === null) {
        return bits;
    }

    // Further from the region than this, nothing changes.
    const left = Math.max(0, frame.left - reach);
    const top = Math.max(0, frame.top - reach);
    const across = Math.min(width, frame.right + reach) - left;
    const down = Math.min(bits.length / width, frame.bottom + reach) - top;
    const sweep = (from: Uint8Array, lines: number, length: number, line: number, step: number) => {
        const target = Uint8Array.from(from);
        const run = (start: number, way: number) => {
            let more = 0;

            for (let count = 0, at = start; count < length; count += 1, at += way) {
                if (from[at] === value) {
                    more = reach;
                } else if (more > 0) {
                    target[at] = value;
                    more -= 1;
                }
            }
        };

        for (let index = 0; index < lines; index += 1) {
            const start = top * width + left + index * line;

            run(start, step);
            run(start + (length - 1) * step, -step);
        }

        return target;
    };

    return sweep(sweep(bits, down, across, width, 1), across, down, 1, width);
}

/**
 * The region with everything thinner than `reach` twice over taken off it. Worn down and
 * grown back by a square, since what is worn is mostly boxes, which keep their corners.
 */
function opened(bits: Uint8Array, width: number, reach: number): Uint8Array {
    return carried(carried(bits, width, 0, reach), width, 1, reach);
}

/** A slot this shallow in the top of a block, as a share of the photo, is an unsteady box. */
const SLOT_SHARE = 0.015;

/** What a pixel was cut out of a block for: another block, or something let into it. */
const CUT_BY_BLOCK = 1;
const CUT_BY_SOLID = 2;

/**
 * Gives back what was cut out of the side of a region: any run of `cut` pixels down the
 * picture with the region at both ends of it. A handle's box reaches a little way into its
 * jug, and taking the handle out of the jug would leave a slot there.
 *
 * Across the picture, a boiler closes round the foot of its funnel. A turret stands on its
 * hull, and the hull does not come up round it by more than the boxes may be out.
 */
function healed(kept: Uint8Array, cut: Uint8Array, width: number, shallow: number): Uint8Array {
    /** The runs of `cut` pixels between two of the region's own, as `fill` is told of them. */
    const between = (
        from: Uint8Array,
        lines: number,
        length: number,
        line: number,
        step: number,
        fill: (start: number, end: number, step: number) => void,
    ) => {
        for (let index = 0; index < lines; index += 1) {
            let start = -1;

            for (let count = 0, at = index * line; count < length; count += 1, at += step) {
                if (from[at] === 1) {
                    if (start !== -1) {
                        fill(start, at, step);
                    }

                    start = -1;
                } else if (cut[at] === 0) {
                    start = -1;
                } else if (start === -1 && count > 0 && from[at - step] === 1) {
                    start = at;
                }
            }
        }
    };
    const height = kept.length / width;
    const whole = Uint8Array.from(kept);
    const slots = new Uint8Array(kept.length);

    between(kept, width, height, 1, width, (start, end, step) => {
        for (let at = start; at < end; at += step) {
            whole[at] = 1;
        }
    });
    between(whole, height, width, width, 1, (start, end) => slots.fill(1, start, end));

    for (let x = 0; x < width; x += 1) {
        for (let at = x, start = -1; at < slots.length + width; at += width) {
            if (at < slots.length && slots[at] === 1) {
                start = start === -1 ? at : start;
            } else if (start !== -1) {
                const isShallow = (at - start) / width <= shallow;

                for (let slot = start; slot < at; slot += width) {
                    if (isShallow || cut[slot] === CUT_BY_SOLID) {
                        whole[slot] = 1;
                    }
                }

                start = -1;
            }
        }
    }

    return whole;
}

/** Cut off from the rest of its block and this much smaller, a piece is what lay beyond the cut. */
const CRUMB_SHARE = 0.1;

/**
 * A block without the crumbs a smaller part cut off it. The box round a helicopter's body
 * went on past the end of its tail, and with the tail taken out a scrap was left there: enough
 * for the slot between the two to be healed, and the tail to be as wide as the cabin.
 */
function withoutCrumbs(bits: Uint8Array, { width, height }: Cutting): Uint8Array {
    const areas = regions(width, height, (pixel) => bits[pixel] === 1);
    const largest = areas.reduce((most, area) => Math.max(most, area.length), 0);
    const kept = Uint8Array.from(bits);

    areas
        .filter((area) => area.length < largest * CRUMB_SHARE)
        .forEach((area) => {
            area.forEach((pixel) => {
                kept[pixel] = 0;
            });
        });

    return kept;
}

/** The bulk of a region, without the spurs off it that may as well be its neighbour's. */
function bulkOf(bits: Uint8Array, { width, height }: Cutting, reach: number): Uint8Array {
    const bulk = opened(bits, width, reach);

    // A frame is all spurs, and is itself.
    for (const area of regions(width, height, (pixel) => bits[pixel] === 1)) {
        if (!area.some((pixel) => bulk[pixel] === 1)) {
            area.forEach((pixel) => {
                bulk[pixel] = 1;
            });
        }
    }

    return bulk;
}

/**
 * The line a drawing stands on, which is ground and not object. Between a tank's wheels it
 * is a strip along the very bottom with nothing on it, and what is level with that strip
 * under the wheels is more of the same.
 */
function groundUnder({ width, height, object }: Cutting): Uint8Array {
    const ground = new Uint8Array(object.length);
    const reach = Math.max(2, Math.round(Math.max(width, height) * GROUND_SHARE));
    const bottom = Math.floor(object.lastIndexOf(1) / width);
    const tops: number[] = [];

    for (let x = 0; x < width && bottom >= 0; x += 1) {
        let low = bottom;

        while (low > bottom - reach && object[low * width + x] === 0) {
            low -= 1;
        }

        let high = low;

        while (high >= 0 && object[high * width + x] === 1) {
            high -= 1;
        }

        if (low > high && low - high <= reach) {
            tops.push(high + 1);
        }
    }

    if (tops.length > 0) {
        ground.fill(1, middleOf(tops) * width);
    }

    return ground;
}

/**
 * Gives every pixel of the object to a part.
 *
 * A block starts with what is inside its box, and gives up whatever smaller part has a
 * better right to it. The model drew one box round the whole of an engine and called it
 * the body, and the funnel standing out of the top is not the body, nor is a rail that
 * sticks out of both sides of it. Everything else is painted on: a window is part of its
 * door as well as a window, and taking it out would leave a hole.
 *
 * Then what no box took in — a tank's tracks, round and between its wheels — goes to the
 * block it touches.
 */
export function shareOut(
    cutting: Cutting,
    claims: readonly Claim[],
    /** Sticking out by less than this is lying flush. */
    flush: number,
): { readonly blocks: (Uint8Array | null)[]; readonly loose: Uint8Array[] } {
    const { width, height, object } = cutting;
    const longer = Math.max(width, height);
    const hair = Math.max(1, Math.round(longer * HAIR_SHARE));
    const line = Math.max(1, Math.round(longer * LINE_SHARE));
    const standsOut = claims.map(({ rect, stamp }) => heldShare(cutting, rect, stamp) < STANDS_OUT);
    const total = object.reduce((sum, bit) => sum + bit, 0);
    const each = (rect: Rect, visit: (pixel: number, x: number, y: number) => void) => {
        for (
            let y = Math.max(0, Math.floor(rect.top));
            y < Math.min(height, Math.ceil(rect.bottom));
            y += 1
        ) {
            for (
                let x = Math.max(0, Math.floor(rect.left));
                x < Math.min(width, Math.ceil(rect.right));
                x += 1
            ) {
                visit(y * width + x, x + 0.5, y + 0.5);
            }
        }
    };

    const own = claims.map((claim, index) => {
        const { rect, stamp, isBlock, isHandle, back, front } = claim;

        if (!isBlock) {
            return null;
        }

        const whole = new Uint8Array(object.length);

        each(rect, (pixel, x, y) => {
            whole[pixel] = object[pixel] === 1 && stamp(x, y) ? 1 : 0;
        });

        const left = Uint8Array.from(whole);
        const cut = new Uint8Array(object.length);

        claims.forEach((other, at) => {
            const isSmaller = areaOf(other.rect) < areaOf(rect);
            const isItsOwn =
                isSmaller &&
                !other.isBacked &&
                (standsOut[at] || (other.back < back - flush && other.front > front + flush));
            const isJug = isHandle && !isSmaller && shareOf(rect, stamp, other.stamp) < MIN_INSIDE;

            if (at !== index && (isItsOwn || isJug)) {
                const by = other.isBlock ? CUT_BY_BLOCK : CUT_BY_SOLID;

                each(other.rect, (pixel, x, y) => {
                    if (whole[pixel] === 1 && other.stamp(x, y)) {
                        left[pixel] = 0;
                        cut[pixel] = Math.max(cut[pixel], by);
                    }
                });
            }
        });

        return isHandle
            ? left
            : healed(withoutCrumbs(left, cutting), cut, width, longer * SLOT_SHARE);
    });

    // What is left over, handed on from pixel to pixel to the nearest block.
    const taken = groundUnder(cutting);
    const owner = new Int16Array(object.length).fill(-1);
    const queue: number[] = [];
    const bulks = own.map((bits, index) => {
        const thinnest = Math.min(...sizeOf(claims[index].rect));

        return bits === null
            ? null
            : bulkOf(
                  bits,
                  cutting,
                  Math.max(1, Math.round(Math.min(longer * SPUR_SHARE, thinnest / 4))),
              );
    });
    const isBulk = (pixel: number) => bulks.some((bulk) => bulk?.[pixel] === 1);

    claims.forEach(({ rect, stamp, isBacked }, index) => {
        const bulk = bulks[index];

        if (bulk !== null) {
            each(rect, (pixel) => {
                if (bulk[pixel] === 1) {
                    taken[pixel] = 1;
                    owner[pixel] = index;
                }
            });
        } else if (!isBacked) {
            // With a margin, or a sliver along a handle is left for the grip below it.
            const grown = {
                left: rect.left - line,
                top: rect.top - line,
                right: rect.right + line,
                bottom: rect.bottom + line,
            };

            each(grown, (pixel, x, y) => {
                if (
                    taken[pixel] === 0 &&
                    (stamp(x, y) ||
                        stamp(x - line, y) ||
                        stamp(x + line, y) ||
                        stamp(x, y - line) ||
                        stamp(x, y + line))
                ) {
                    taken[pixel] = 1;
                }
            });
        }
    });

    for (let pixel = 0; pixel < owner.length; pixel += 1) {
        if (owner[pixel] !== -1) {
            queue.push(pixel);
        }
    }

    for (let next = 0; next < queue.length; next += 1) {
        const pixel = queue[next];
        const x = pixel % width;

        for (const beside of [
            x > 0 ? pixel - 1 : -1,
            x < width - 1 ? pixel + 1 : -1,
            pixel - width,
            pixel + width < object.length ? pixel + width : -1,
        ]) {
            if (beside >= 0 && object[beside] === 1 && taken[beside] === 0) {
                taken[beside] = 1;
                owner[beside] = owner[pixel];
                queue.push(beside);
            }
        }
    }

    const blocks = own.map((bits, index) => {
        if (bits === null) {
            return null;
        }

        // A spur nobody else was nearer to is its own after all, and so is what is painted on.
        const grown = bits.map((value, pixel) =>
            owner[pixel] === index || (value === 1 && (owner[pixel] === -1 || isBulk(pixel)))
                ? 1
                : 0,
        );
        const sound = opened(grown, width, line);
        const kept = grown.map((value, pixel) =>
            value === 1 && (bits[pixel] === 1 || sound[pixel] === 1) ? 1 : 0,
        );
        const areas = regions(width, height, (pixel) => kept[pixel] === 1);
        const all = areas.reduce((sum, area) => sum + area.length, 0);

        areas
            .filter((area) => area.length < all * MIN_AREA_SHARE)
            .forEach((area) => {
                area.forEach((pixel) => {
                    kept[pixel] = 0;
                });
            });

        return kept;
    });
    // The shallower of two that meet runs a little way into the deeper, which hides it.
    const joined = blocks.map((bits, index) => {
        if (bits === null) {
            return null;
        }

        const { back, front } = claims[index];
        const deeper = claims.flatMap((other, at) => {
            const beside = blocks[at];

            return at !== index && beside !== null && other.back <= back && other.front >= front
                ? [beside]
                : [];
        });
        const reach = deeper.length === 0 ? bits : carried(bits, width, 1, hair);

        return bits.map((value, pixel) =>
            value === 1 || (reach[pixel] === 1 && deeper.some((other) => other[pixel] === 1))
                ? 1
                : 0,
        );
    });
    const spare = opened(
        object.map((value, pixel) => (value === 1 && taken[pixel] === 0 ? 1 : 0)),
        width,
        line,
    );
    const loose = regions(width, height, (pixel) => spare[pixel] === 1)
        .filter((area) => area.length >= total * MIN_LOOSE_SHARE)
        .map((area) => {
            const bits = new Uint8Array(object.length);

            area.forEach((pixel) => {
                bits[pixel] = 1;
            });

            return bits;
        });

    return { blocks: joined, loose };
}

/** No wider than this, as a share of the photo and of its block's depth, a mast is narrow. */
const MAST_SHARE = 0.045;
const MAST_DEPTH_SHARE = 0.25;

/** Smaller than this across, as a share of the photo, it is a bump. */
const MIN_MAST_SHARE = 0.008;

/**
 * What stands up out of a block and is nobody's: a rotor's mast on a cabin, an aerial on a
 * turret. As deep as the block it would be a ridge from one side of it to the other.
 *
 * Upright only. What sticks out to the side is a bumper or a track guard, and those do go
 * all the way across.
 */
export function mastsOn(bits: Uint8Array, { width, height }: Cutting, deep: number): Uint8Array[] {
    const longer = Math.max(width, height);
    const reach = Math.floor(Math.min(longer * MAST_SHARE, deep * MAST_DEPTH_SHARE) / 2);
    const least = longer * MIN_MAST_SHARE;

    if (reach < least / 2) {
        return [];
    }

    const body = opened(bits, width, reach);
    const isBody = (pixel: number) => body[pixel] === 1;

    return regions(width, height, (pixel) => bits[pixel] === 1 && body[pixel] === 0).flatMap(
        (area) => {
            const mast = new Uint8Array(bits.length);

            area.forEach((pixel) => {
                mast[pixel] = 1;
            });

            const rect = frameOf(mast, width);

            if (rect === null) {
                return [];
            }

            const [wide, tall] = sizeOf(rect);
            const under = area.filter((pixel) => isBody(pixel + width)).length;
            const beside = area.filter(
                (pixel) =>
                    (pixel % width > 0 && isBody(pixel - 1)) ||
                    (pixel % width < width - 1 && isBody(pixel + 1)),
            ).length;

            return wide >= least &&
                tall >= Math.max(least, wide * 0.8) &&
                under >= wide * 0.6 &&
                beside <= tall * 0.25
                ? [mast]
                : [];
        },
    );
}

/** The box round a region, or `null` when there is nothing of it. */
export function frameOf(bits: Uint8Array, width: number): Rect | null {
    let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];

    for (let pixel = 0; pixel < bits.length; pixel += 1) {
        if (bits[pixel] === 1) {
            const [x, y] = [pixel % width, Math.floor(pixel / width)];

            left = Math.min(left, x);
            right = Math.max(right, x + 1);
            top = Math.min(top, y);
            bottom = Math.max(bottom, y + 1);
        }
    }

    return right < left ? null : { left, top, right, bottom };
}
