import type { ObjectKind, ObjectPart, PartAxis, PhotoView, Vector3 } from "../types";

/**
 * A piece described by its two ends, turned into the box, axis and tilt the
 * builder takes.
 *
 * Legs, armrests, rails, lamp arms and backrests are what the model got wrong
 * most: asked for a size, an axis and an angle, it ran a chair's armrests across
 * the sitter's lap and leaned the frame one way and its cushion the other. Asked
 * where a piece *starts and ends*, it only has to read two places off the photo,
 * and a piece that joins two others says so by naming the same places. The
 * rotation is arithmetic, so it is done here.
 */
export type Bar = {
    /** Centimetres: the middle of each end face. */
    readonly from: Vector3;
    readonly to: Vector3;
    /** Centimetres across, measured level with the ground. */
    readonly width: number;
    /** Centimetres across the other way. */
    readonly thickness: number;
};

type BarPlacement = Pick<ObjectPart, "axis" | "size" | "position" | "tilt">;

/** Shorter than this and the two ends are one place, which points nowhere. */
const MIN_BAR_CM = 0.05;

const AXES: readonly PartAxis[] = ["x", "y", "z"];

/**
 * Degrees about x, y and z that turn a unit axis onto a direction by the
 * shortest way — which is what keeps a leaning leg's faces square to the room
 * instead of rolling them.
 */
function tiltOnto(axis: number, direction: Vector3): Vector3 {
    // Toward the far end of the axis the shortest way is undefined, so a bar
    // pointing down is first turned over about another axis and then leaned.
    const sign = direction[axis] < 0 ? -1 : 1;
    const target = direction.map((value) => value * sign);
    const cosine = target[axis];
    const [next, last] = [(axis + 1) % 3, (axis + 2) % 3];
    const rows = [
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
    ];

    // The shortest rotation taking e_axis to target, written column by column:
    // the axis lands on the target and the other two lean with it.
    const share = 1 / (1 + cosine);

    rows[axis][axis] = cosine;
    rows[next][axis] = target[next];
    rows[last][axis] = target[last];
    rows[axis][next] = -target[next];
    rows[next][next] = 1 - target[next] * target[next] * share;
    rows[last][next] = -target[next] * target[last] * share;
    rows[axis][last] = -target[last];
    rows[next][last] = -target[next] * target[last] * share;
    rows[last][last] = 1 - target[last] * target[last] * share;

    // Turned over: half a turn about `next` or `last` reverses the axis and one
    // other column. Always leaving x or the axis alone keeps the angles below
    // away from the one place where they stop being unique.
    if (sign < 0) {
        const other = axis === 0 ? 1 : axis === 1 ? 2 : 1;

        for (const row of rows) {
            row[axis] = -row[axis];
            row[other] = -row[other];
        }
    }

    const degrees = (radians: number) => (radians * 180) / Math.PI + 0;

    return [
        degrees(Math.atan2(rows[2][1], rows[2][2])),
        degrees(Math.asin(Math.max(-1, Math.min(1, -rows[2][0])))),
        degrees(Math.atan2(rows[1][0], rows[0][0])),
    ];
}

/** `null` when both ends are the same place. */
export function placeBar({ from, to, width, thickness }: Bar): BarPlacement | null {
    const span = to.map((value, index) => value - from[index]);
    const length = Math.hypot(...span);

    if (length < MIN_BAR_CM) {
        return null;
    }

    const direction: Vector3 = [span[0] / length, span[1] / length, span[2] / length];
    const reaches = direction.map(Math.abs);
    // Upright wins a tie: a 45° leg is still a leg.
    const main =
        reaches[1] >= Math.max(reaches[0], reaches[2]) - 1e-9
            ? 1
            : reaches[0] >= reaches[2]
              ? 0
              : 2;
    const sizes: readonly Vector3[] = [
        [length, thickness, width],
        [width, length, thickness],
        [width, thickness, length],
    ];

    return {
        axis: AXES[main],
        size: sizes[main],
        position: [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2],
        tilt: tiltOnto(main, direction),
    };
}

/**
 * Wider than this many of its thicknesses, a bar with no length was given it as a width. A
 * back cushion is four times as wide as it is thick and a rotor blade forty-seven.
 */
const BLADE = 12;

/**
 * A helicopter's rotor came with both its ends on the mast, 140 cm wide and 3 thick. It is
 * as long as it is wide, and lies the way a width is measured.
 */
export function alongWidth(bar: Bar): Bar {
    const { from, to, width, thickness } = bar;
    const hasLength = Math.hypot(...to.map((value, axis) => value - from[axis])) >= MIN_BAR_CM;

    if (hasLength || width < thickness * BLADE) {
        return bar;
    }

    const [x, y, z] = from;

    return { from: [x - width / 2, y, z], to: [x + width / 2, y, z], width: thickness, thickness };
}

/** A part as it was read: its box, and its two ends when it was given as a bar. */
export type ReadPiece = {
    readonly part: ObjectPart;
    readonly bar: Bar | null;
};

/** The name a part shares with the others like it: "road wheel" for "road wheel 2". */
export function sharedName(name: string): string {
    return name.replace(/ \d+$/, "");
}

/** The plurals of parts that dropping the "s" would misspell. */
const ODD_PLURALS: Record<string, string> = {
    feet: "foot",
    teeth: "tooth",
    shelves: "shelf",
    leaves: "leaf",
};

/** One of several, by the name they share: the second of the "road wheels" is "road wheel 2". */
export function numbered(name: string, index: number): string {
    const last = name.split(" ").at(-1) ?? "";
    const odd = ODD_PLURALS[last.toLowerCase()];

    if (odd !== undefined) {
        return `${name.slice(0, -last.length)}${odd} ${index}`;
    }

    const one = /(ch|sh|ss|x)es$/i.test(name)
        ? name.slice(0, -2)
        : /[^s]s$/i.test(name)
          ? name.slice(0, -1)
          : name;

    return `${one} ${index}`;
}

/** How far an end may run on to meet something, as a share of the bar's length. */
const RUN_ON_SHARE = 0.35;

/** How much an upright may grow to hold up an end above it, as a share of its length. */
const GROW_SHARE = 0.6;

const RUN_ON_STEPS = 70;

/** Any more upright than this and a bar is a leg or a post; any less than half is a rail. */
const UPRIGHT = 0.9;
const LEVEL = 0.5;

/** Level enough to meet a post at a square corner. */
const SQUARE = 0.15;

type LiveBar = { bar: Bar; mirror: boolean };

function reflect([x, y, z]: Vector3): Vector3 {
    return [-x, y, z];
}

function along(bar: Bar): { direction: Vector3; length: number } {
    const span = bar.to.map((value, index) => value - bar.from[index]);
    const length = Math.max(Math.hypot(...span), MIN_BAR_CM);

    return { direction: [span[0] / length, span[1] / length, span[2] / length], length };
}

function shifted(point: Vector3, direction: Vector3, distance: number): Vector3 {
    return [
        point[0] + direction[0] * distance,
        point[1] + direction[1] * distance,
        point[2] + direction[2] * distance,
    ];
}

/** Whether a point is inside a bar, or within `slack` of it. */
function insideBar(point: Vector3, bar: Bar, slack: number): boolean {
    const placed = placeBar(bar);

    if (placed === null) {
        return false;
    }

    const { direction, length } = along(bar);
    const offset = point.map((value, index) => value - bar.from[index]);
    const travelled = offset.reduce((sum, value, index) => sum + value * direction[index], 0);

    if (travelled < -slack || travelled > length + slack) {
        return false;
    }

    return AXES.every(
        (axis, index) =>
            axis === placed.axis ||
            Math.abs(offset[index] - direction[index] * travelled) <=
                placed.size[index] / 2 + slack,
    );
}

/** A cushion, or a seat pad: nothing that could hold a bar's end up. */
function isSoft(part: ObjectPart): boolean {
    return part.shape === "cushion" || (part.shape === "rounded_box" && SOFT_NAME.test(part.name));
}

const SOFT_NAME = /\b(cushion|pillow|pad|mattress|upholstery|seat)\b/i;

/**
 * Whether a point is inside a part that could hold a bar's end up. Cushions do
 * not count: an armrest that stops in the side of a back cushion still has to
 * reach the post behind it.
 */
function insideSolid(point: Vector3, part: ObjectPart, slack: number): boolean {
    return (
        !isSoft(part) &&
        point.every(
            (value, index) =>
                Math.abs(value - part.position[index]) <= part.size[index] / 2 + slack,
        )
    );
}

/** At least this share of its length, and a bar's width may be its length written twice. */
const REPEATED_LENGTH_SHARE = 0.85;

/** How lopsided a wide bar has to hang over the object to be a rail misread as a shelf. */
const LOPSIDED_SHARE = 0.25;

/**
 * Narrows a rail whose width is its own length.
 *
 * Live, a chair's front rail came back 52 long, 56 wide and 6 thick: a shelf
 * jutting half a metre out of the seat. A slab really can be as wide as it is
 * long, but then it lies over the middle of the object. One that hangs out on a
 * single side is a rail along that side, and is made as wide as it is thick.
 */
export function narrowRails(pieces: readonly ReadPiece[]): ReadPiece[] {
    const reach = (axis: 0 | 2) => {
        const places = pieces.flatMap(({ part, bar }) => {
            const ends =
                bar === null
                    ? [
                          part.position[axis] - part.size[axis] / 2,
                          part.position[axis] + part.size[axis] / 2,
                      ]
                    : [bar.from[axis], bar.to[axis]];

            return axis === 0 && part.mirror ? [...ends, ...ends.map((end) => -end)] : ends;
        });

        return { low: Math.min(...places), high: Math.max(...places) };
    };
    const extents = { 0: reach(0), 2: reach(2) };

    return pieces.map((piece) => {
        const { bar, part } = piece;

        if (
            bar === null ||
            bar.width <= bar.thickness * 2 ||
            bar.width < along(bar).length * REPEATED_LENGTH_SHARE
        ) {
            return piece;
        }

        // Width is measured level with the ground, across the way the bar runs.
        const across = part.axis === "x" ? 2 : 0;
        const { low, high } = extents[across];
        const over = Math.max(0, part.position[across] + bar.width / 2 - high);
        const under = Math.max(0, low - (part.position[across] - bar.width / 2));

        if (Math.abs(over - under) <= bar.width * LOPSIDED_SHARE) {
            return piece;
        }

        const narrowed = { ...bar, width: bar.thickness };

        return { bar: narrowed, part: { ...part, ...placeBar(narrowed) } };
    });
}

const FRONT_NAMES = /\b(front|cab|windshield|windscreen|headlights?|grille|bonnet|nose|snout)\b/i;
const BACK_NAMES = /\b(back|backrest|rear|tail|taillights?)\b/i;

/**
 * Turns an object described back to front.
 *
 * The front is +z in everything after this, and one run in a few puts a truck's
 * nose at −z while calling it the front all the same. The names settle it.
 */
export function faceFront(pieces: readonly ReadPiece[]): ReadPiece[] {
    const meanDepth = (names: RegExp) => {
        const depths = pieces.flatMap(({ part }) =>
            names.test(part.name) ? [part.position[2]] : [],
        );

        return depths.length === 0
            ? null
            : depths.reduce((sum, depth) => sum + depth, 0) / depths.length;
    };
    const [front, back] = [meanDepth(FRONT_NAMES), meanDepth(BACK_NAMES)];
    const length = Math.max(
        ...pieces.map(({ part }) => Math.abs(part.position[2]) + part.size[2] / 2),
    );
    // A narrowing part says which of its ends is which, and turning it would lie.
    const isPointed = pieces.some(
        ({ part }) =>
            part.axis === "z" &&
            (part.shape === "cone" || part.shape === "lathe" || part.taper !== 1),
    );

    if (front === null || back === null || isPointed || back - front < length * 0.3) {
        return [...pieces];
    }

    return pieces.map(({ part, bar }) => {
        // A pair is written once, on the +x side, and stays there.
        const turn = ([x, y, z]: Vector3): Vector3 => [part.mirror ? x : -x, y, -z];

        return {
            bar: bar === null ? null : { ...bar, from: turn(bar.from), to: turn(bar.to) },
            part: { ...part, position: turn(part.position) },
        };
    });
}

/**
 * Turns a backrest's top rail the way it runs.
 *
 * Asked for a pair, the model wrote an armchair's top rail as two rails running
 * forward over the armrests from the tops of the back posts. Nothing holds the
 * front end of such a rail, so it is the one rail that joins the two posts.
 */
export function crossTopRails(pieces: readonly ReadPiece[]): ReadPiece[] {
    return pieces.map((piece) => {
        const { bar, part } = piece;

        if (
            bar === null ||
            !part.mirror ||
            part.axis !== "z" ||
            !/\b(top|crest|back|backrest|head) ?rail\b/i.test(part.name)
        ) {
            return piece;
        }

        const end = [bar.from, bar.to].find((point) =>
            pieces.some(
                (other) =>
                    other.bar !== null &&
                    other.part.axis === "y" &&
                    [other.bar.from, other.bar.to].some(
                        (top) => apart(top, point) <= along(bar).length * 0.25,
                    ),
            ),
        );

        if (end === undefined) {
            return piece;
        }

        const crossed: Bar = {
            ...bar,
            from: [-Math.abs(end[0]), end[1], end[2]],
            to: [Math.abs(end[0]), end[1], end[2]],
        };

        return { bar: crossed, part: { ...part, ...placeBar(crossed), mirror: false } };
    });
}

/** A whole answer, read and bounded, with its bars still bars. */
export type ObjectPieces = {
    readonly name: string;
    readonly kind: ObjectKind;
    /** How the model says the photo was taken; `null` when it did not say. */
    readonly view: PhotoView | null;
    readonly heightCm: number;
    /** The whole of it along x, y and z as the model put it, apart from any part's size. */
    readonly sizeCm: Vector3 | null;
    readonly pieces: readonly ReadPiece[];
};

function apart(a: Vector3, b: Vector3): number {
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/** An armrest dropping more than this share of its length is not one to rest an arm on. */
const ARMREST_SLOPE = 0.12;

/**
 * Levels an armrest that runs down into the seat.
 *
 * On a one-piece plastic chair the arm sweeps down into the leg, and the model
 * wrote the sweep as a bar from the armrest's front to the back of the seat. Its
 * higher end is the one at armrest height.
 */
export function levelArmrests(pieces: readonly ReadPiece[]): ReadPiece[] {
    return pieces.map((piece) => {
        const { bar, part } = piece;

        if (bar === null || part.axis === "y" || !/\barm ?rests?\b/i.test(part.name)) {
            return piece;
        }

        if (Math.abs(bar.from[1] - bar.to[1]) <= along(bar).length * ARMREST_SLOPE) {
            return piece;
        }

        const height = Math.max(bar.from[1], bar.to[1]);
        const levelled: Bar = {
            ...bar,
            from: [bar.from[0], height, bar.from[2]],
            to: [bar.to[0], height, bar.to[2]],
        };

        return { bar: levelled, part: { ...part, ...placeBar(levelled) } };
    });
}

/**
 * Joins up bars whose ends were left hanging.
 *
 * The model places each piece well and the joints badly. On live runs of one
 * armchair the armrests stopped ten centimetres short of the backrest, and their
 * front ends floated over front legs that stopped at the seat; a stool's rung
 * reached out for a leg whose `mirror` had been forgotten. In each case the other
 * numbers already say what was meant, so only those three are repaired:
 *
 * - a rung held by a bar at one end, whose other end is where that bar's mirror
 *   image would be: the pair was meant, and the bar is mirrored;
 * - a level end directly above an upright that stops short: the upright grows;
 * - an end that would meet something by running on a little: it runs on.
 *
 * An end with nothing near it, such as the tip of a spout or an aerial, stays
 * where it is. Nothing is ever shortened, moved sideways or invented.
 */
export function joinBars(pieces: readonly ReadPiece[]): ObjectPart[] {
    const live = pieces.map(({ part, bar }): LiveBar | null =>
        bar === null ? null : { bar, mirror: part.mirror },
    );

    // A bar that holds both ends is not holding this one up: it is the same bar
    // written twice, once for each side with both marked mirrored.
    const heldByBar = (end: Vector3, far: Vector3, bar: Bar, slack: number) =>
        insideBar(end, bar, slack) && !insideBar(far, bar, slack);

    const isHeld = (end: Vector3, far: Vector3, self: number, slack: number) =>
        pieces.some(({ part }, index) => {
            const other = live[index];

            if (index === self) {
                return false;
            }

            if (other === null) {
                return (
                    insideSolid(end, part, slack) ||
                    (part.mirror && insideSolid(reflect(end), part, slack))
                );
            }

            return (
                !isSoft(part) &&
                (heldByBar(end, far, other.bar, slack) ||
                    (other.mirror && heldByBar(reflect(end), reflect(far), other.bar, slack)))
            );
        });

    const twinHolds = (end: Vector3, far: Vector3, self: number, slack: number) => {
        const twin = live.find(
            (other, index) =>
                other !== null &&
                index !== self &&
                !other.mirror &&
                insideBar(far, other.bar, slack) &&
                insideBar(reflect(end), other.bar, slack),
        );

        if (!twin) {
            return false;
        }

        twin.mirror = true;

        return true;
    };

    const growUpright = (end: Vector3, self: number, reach: number) => {
        for (const [index, other] of live.entries()) {
            if (other === null || index === self || isSoft(pieces[index].part)) {
                continue;
            }

            const { direction, length } = along(other.bar);

            if (Math.abs(direction[1]) < UPRIGHT) {
                continue;
            }

            const topIsTo = direction[1] > 0;
            const top = topIsTo ? other.bar.to : other.bar.from;
            const gap = end[1] - top[1];

            if (gap <= 0 || gap > length * GROW_SHARE) {
                continue;
            }

            // Along its own line, so a leg that leans goes on leaning.
            const grown = shifted(top, direction, gap / direction[1]);
            const slack = (reach + Math.max(other.bar.width, other.bar.thickness)) * 0.75;
            const meets = [end, ...(other.mirror ? [reflect(end)] : [])].some(
                (point) =>
                    Math.abs(point[0] - grown[0]) <= slack &&
                    Math.abs(point[2] - grown[2]) <= slack,
            );

            if (meets) {
                other.bar = { ...other.bar, [topIsTo ? "to" : "from"]: grown };

                return true;
            }
        }

        return false;
    };

    for (const [self, piece] of live.entries()) {
        // A pillow leans on things; it is not joined to them.
        if (piece === null || isSoft(pieces[self].part)) {
            continue;
        }

        for (const side of ["from", "to"] as const) {
            const { direction, length } = along(piece.bar);
            const slack = Math.min(piece.bar.width, piece.bar.thickness) / 2;
            const end = piece.bar[side];
            const far = piece.bar[side === "from" ? "to" : "from"];

            if (
                end[1] <= slack ||
                isHeld(end, far, self, slack) ||
                twinHolds(end, far, self, slack)
            ) {
                continue;
            }

            const across = Math.max(piece.bar.width, piece.bar.thickness);

            if (Math.abs(direction[1]) < LEVEL && growUpright(end, self, across)) {
                continue;
            }

            const outward = side === "to" ? 1 : -1;

            for (let step = 1; step <= RUN_ON_STEPS; step += 1) {
                const distance = (step / RUN_ON_STEPS) * length * RUN_ON_SHARE;

                if (isHeld(shifted(end, direction, outward * distance), far, self, slack)) {
                    // `isHeld` answers a slack short of the surface; twice that
                    // puts the end inside, so the joint overlaps instead of
                    // leaving two faces flush.
                    piece.bar = {
                        ...piece.bar,
                        [side]: shifted(end, direction, outward * (distance + slack * 2)),
                    };
                    break;
                }
            }
        }
    }

    squareCorners(live);

    return pieces.map(({ part }, index) => {
        const joined = live[index];
        const placed = joined === null ? null : placeBar(joined.bar);

        return joined === null || placed === null
            ? part
            : { ...part, ...placed, mirror: joined.mirror };
    });
}

/**
 * Fills the corner where a level bar's end meets the top of an upright.
 *
 * Both are given by the middle of their ends, so meeting at one point leaves a
 * step: half the post stands in front of the armrest and half the armrest lies
 * above the post. Each is run on to the other's far face.
 */
function squareCorners(live: readonly (LiveBar | null)[]): void {
    for (const level of live) {
        if (level === null || Math.abs(along(level.bar).direction[1]) >= SQUARE) {
            continue;
        }

        for (const side of ["from", "to"] as const) {
            const end = level.bar[side];
            const { direction } = along(level.bar);
            const outward = side === "to" ? 1 : -1;

            for (const upright of live) {
                if (upright === null || Math.abs(along(upright.bar).direction[1]) < UPRIGHT) {
                    continue;
                }

                const topSide = along(upright.bar).direction[1] > 0 ? "to" : "from";
                const top = upright.bar[topSide];
                const depth = Math.max(upright.bar.width, upright.bar.thickness);
                const near =
                    Math.abs(top[0] - end[0]) <= depth &&
                    Math.abs(top[2] - end[2]) <= depth &&
                    Math.abs(top[1] - end[1]) <= level.bar.thickness;

                if (!near || depth > along(upright.bar).length / 3) {
                    continue;
                }

                const reach = [0, 2].reduce(
                    (sum, axis) => sum + (top[axis] - end[axis]) * direction[axis] * outward,
                    0,
                );
                const across =
                    Math.abs(direction[0]) > Math.abs(direction[2]) ? "width" : "thickness";

                level.bar = {
                    ...level.bar,
                    [side]: shifted(
                        end,
                        direction,
                        outward * Math.max(0, reach + upright.bar[across] / 2),
                    ),
                };
                upright.bar = {
                    ...upright.bar,
                    [topSide]: [top[0], end[1] + level.bar.thickness / 2, top[2]],
                };
                break;
            }
        }
    }
}

/**
 * How far back the top of a seat's back lies from its bottom, against its
 * height: about ten degrees, which is what a chair's back has. The model calls it
 * upright and cannot see the lean when asked, so it starts from the usual one.
 */
const RECLINE_SHARE = 0.17;

/** How thin a standing block is, against its height, to be a panel that may lean. */
const PANEL_SHARE = 0.4;

/**
 * Gives a standing panel its two ends.
 *
 * The model describes a back cushion as a block, and a block cannot lean. As a
 * bar it is the same solid, and the photo can say which way its top goes.
 */
export function standPanels(pieces: readonly ReadPiece[]): ReadPiece[] {
    return pieces.map((piece) => {
        const { part, bar } = piece;
        const [width, height, depth] = part.size;
        const isBlock = part.shape === "box" || part.shape === "rounded_box";

        if (
            bar !== null ||
            !isBlock ||
            part.taper !== 1 ||
            depth > height * PANEL_SHARE ||
            width < depth * 2 ||
            part.tilt.some((degrees) => degrees !== 0) ||
            // Standing on something, not a sign or a windscreen fixed to a face.
            !/\b(back|backrest|cushion|pillow|headboard|screen|panel)\b/i.test(part.name)
        ) {
            return piece;
        }

        const [x, y, z] = part.position;
        const recline = /\b(back|backrest|cushion|pillow)\b/i.test(part.name)
            ? height * RECLINE_SHARE
            : 0;
        const standing: Bar = {
            from: [x, y - height / 2, z + recline / 2],
            to: [x, y + height / 2, z - recline / 2],
            width,
            thickness: depth,
        };

        return {
            bar: standing,
            part: {
                ...part,
                ...placeBar(standing),
                shape: /\b(cushion|pillow)\b/i.test(part.name) ? "cushion" : part.shape,
            },
        };
    });
}

/** How far apart two halves of a pair may be described and still be one pair. */
const PAIR_SLACK_SHARE = 0.12;

function bounds({ part, bar }: ReadPiece): Vector3[] {
    return bar === null
        ? [
              [
                  part.position[0] - part.size[0] / 2,
                  part.position[1] - part.size[1] / 2,
                  part.position[2] - part.size[2] / 2,
              ],
              [
                  part.position[0] + part.size[0] / 2,
                  part.position[1] + part.size[1] / 2,
                  part.position[2] + part.size[2] / 2,
              ],
          ]
        : [bar.from, bar.to];
}

/**
 * Writes each left/right pair once, on the +x side, whether the model gave one
 * half and `mirror`, or both halves, or both halves each marked mirrored.
 *
 * The photo fit needs it: a pair is one set of unknowns seen twice, and seeing a
 * thing twice from one photo is what gives its depth.
 */
export function mergePairs(pieces: readonly ReadPiece[]): ReadPiece[] {
    const merged: ReadPiece[] = [];

    for (const piece of pieces) {
        const ends = bounds(piece);
        const reach = Math.max(...piece.part.size) * PAIR_SLACK_SHARE + 0.5;
        const matches = (other: ReadPiece, flip: 1 | -1) => {
            if (other.part.shape !== piece.part.shape) {
                return false;
            }

            const targets = bounds(other).map(([x, y, z]): Vector3 => [x * flip, y, z]);
            const near = (a: Vector3, b: Vector3) =>
                a.every((value, axis) => Math.abs(value - b[axis]) <= reach);

            // A reflected box swaps its low and high x corners; a bar may have
            // been written from the other end.
            return (
                (near(ends[0], targets[0]) && near(ends[1], targets[1])) ||
                (near(ends[0], targets[1]) && near(ends[1], targets[0])) ||
                (piece.bar === null &&
                    other.bar === null &&
                    near(piece.part.position, [
                        other.part.position[0] * flip,
                        other.part.position[1],
                        other.part.position[2],
                    ]) &&
                    piece.part.size.every(
                        (value, axis) => Math.abs(value - other.part.size[axis]) <= reach,
                    ))
            );
        };
        const centred = Math.abs(piece.part.position[0]) <= piece.part.size[0] * 0.25;
        const twin = centred ? -1 : merged.findIndex((other) => matches(other, -1));
        const same = merged.findIndex((other) => other.part.mirror && matches(other, 1));

        if (twin !== -1) {
            merged[twin] = { ...merged[twin], part: { ...merged[twin].part, mirror: true } };
        } else if (same === -1) {
            merged.push(piece);
        }
    }

    return merged.map((piece) =>
        piece.part.mirror && piece.part.position[0] < 0 ? toRight(piece) : piece,
    );
}

function toRight({ part, bar }: ReadPiece): ReadPiece {
    const flipped = bar === null ? null : { ...bar, from: reflect(bar.from), to: reflect(bar.to) };
    const placed = flipped === null ? null : placeBar(flipped);

    return {
        bar: flipped,
        part: { ...part, position: reflect(part.position), ...(placed ?? {}) },
    };
}
