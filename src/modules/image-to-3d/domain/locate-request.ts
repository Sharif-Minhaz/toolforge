import type { ReadPiece } from "./bars";
import { MAX_PARTS } from "./constants";

const coordinate = { type: "integer", minimum: 0, maximum: 1000 } as const;
const point = { type: "array", items: coordinate, minItems: 2, maxItems: 2 } as const;

/**
 * The second question: where in the photo is each part the model just described?
 *
 * The description is a guess at centimetres, and the model guesses furniture
 * from memory: every armchair has its seat at 40 and its arms at 55. Drawing a
 * box round something is what vision models are trained on, and it does that
 * within a few pixels. `fitToPhoto` turns the boxes into proportions.
 *
 * Boxes for everything, and a line as well for whatever stands upright. A box
 * cannot tell a leg that leans left from one that leans right, or from a fat one.
 * Lines are asked for uprights only: it drew legs and lamp stems along the middle
 * of the wood, and ran an armrest from one side of the chair to the other. And
 * they are asked for first: with the box already written, the line it gave was
 * the middle of the box, straight up and down, whatever the leg did.
 *
 * Coordinates are `[ymin, xmin, ymax, xmax]` in thousandths of the picture,
 * which is the convention the model learned.
 */
export const LOCATE_JSON_SCHEMA = {
    name: "located_parts",
    strict: true,
    schema: {
        type: "object",
        additionalProperties: false,
        required: ["lines", "boxes"],
        properties: {
            lines: {
                type: "array",
                maxItems: MAX_PARTS,
                items: {
                    type: "object",
                    additionalProperties: false,
                    required: ["id", "bottom", "top"],
                    properties: { id: { type: "integer" }, bottom: point, top: point },
                },
            },
            boxes: {
                type: "array",
                maxItems: MAX_PARTS * 2,
                items: {
                    type: "object",
                    additionalProperties: false,
                    required: ["id", "box_2d"],
                    properties: {
                        id: { type: "integer" },
                        box_2d: {
                            type: "array",
                            items: coordinate,
                            minItems: 4,
                            maxItems: 4,
                        },
                    },
                },
            },
        },
    },
} as const;

export const LOCATE_SYSTEM_PROMPT =
    "You detect objects precisely. A point is [y, x] and a box is [ymin, xmin, ymax, xmax], normalised to 0-1000 from the top left corner of the image.";

/** A leg, a post, a stem: what a line is asked for. */
export function isUpright({ part, bar }: ReadPiece): boolean {
    return bar !== null && part.axis === "y";
}

/**
 * An upright a line can be drawn along. A cushion is upright too, but the line
 * the model drew along one leaned right on every run of a pillow that leans left.
 */
function isLineable(piece: ReadPiece): boolean {
    return isUpright(piece) && piece.bar !== null && piece.bar.width <= piece.bar.thickness * 2.5;
}

/** One line of the question, and the pieces an answer to it may belong to. */
export type LocateItem = {
    readonly pieces: readonly number[];
    readonly text: string;
    readonly upright: boolean;
};

function standsOnFloor(piece: ReadPiece): boolean {
    const { bar, part } = piece;

    return (
        bar !== null && isUpright(piece) && Math.min(bar.from[1], bar.to[1]) <= part.size[1] * 0.1
    );
}

/**
 * The parts as the question lists them.
 *
 * Everything standing on the floor is one line of it. Asked for the front legs
 * and the back legs, the model gave one leg twice, once under each name, and left
 * out the nearest leg of the chair. Asked for four legs on four spots it has
 * nothing to mix up, and which is which is settled by where they stand.
 */
export function locateItems(pieces: readonly ReadPiece[]): LocateItem[] {
    const standing = pieces.flatMap((piece, index) => (standsOnFloor(piece) ? [index] : []));
    const count = standing.reduce((sum, index) => sum + (pieces[index].part.mirror ? 2 : 1), 0);
    const nameOf = (index: number) => pieces[index].part.name;
    const listed = new Set<number>();
    const items: LocateItem[] = [];

    if (standing.length > 1) {
        standing.forEach((index) => listed.add(index));
        items.push({
            pieces: standing,
            text: `every piece that stands on the floor (${standing.map(nameOf).join(", ")}): ${count} in all, each standing on a different spot, the nearest one included`,
            upright: true,
        });
    }

    for (const [index, piece] of pieces.entries()) {
        if (listed.has(index)) {
            continue;
        }

        const alike = pieces.flatMap((other, at) =>
            !listed.has(at) && isSamePiece(piece, other) ? [at] : [],
        );

        if (alike.length > 1) {
            const names = [...new Set(alike.map((at) => nameOf(at).replace(/ \d+$/, "")))];

            alike.forEach((at) => listed.add(at));
            items.push({
                pieces: alike,
                text: `every ${names.join(" and every ")} that can be seen: ${alike.length} along each side it is on, a box for each one, from one end of the line to the other`,
                upright: false,
            });
            continue;
        }

        const twins = pieces.flatMap((other, at) =>
            !listed.has(at) && isSameRail(piece, other, 1) ? [at] : [],
        );
        const ladder = pieces.flatMap((other, at) =>
            !listed.has(at) &&
            isSameRail(piece, other, 2) &&
            // A rail with a twin across the object is one of those two instead.
            pieces.filter((far) => isSameRail(other, far, 1)).length === 1
                ? [at]
                : [],
        );

        if (twins.length > 1) {
            twins.forEach((at) => listed.add(at));
            items.push({
                pieces: twins,
                text: `every rail between the legs (${twins.map(nameOf).join(", ")}): ${twins.length} in all, a box for each, each in a different place`,
                upright: false,
            });
        } else if (ladder.length > 1) {
            ladder.forEach((at) => listed.add(at));
            items.push({
                pieces: ladder,
                text: `every one of the ${ladder.length} rails one above the other (${ladder.map(nameOf).join(", ")}): a box for each, at ${ladder.length} different heights`,
                upright: false,
            });
        } else {
            items.push({
                pieces: [index],
                text: `${piece.part.name}${piece.part.mirror ? " (one on the left, one on the right: a box for each)" : ""}`,
                upright: isLineable(piece),
            });
        }
    }

    return items;
}

/**
 * One more of the same thing: the wheels of a row, or the front and the back pair.
 *
 * Asked where a tank's "road wheels" were, the model marked the first and the last
 * of five. It is the legs' trouble once more, and it has the legs' answer.
 */
function isSamePiece(a: ReadPiece, b: ReadPiece): boolean {
    return (
        a.bar === null &&
        b.bar === null &&
        a.part.shape === b.part.shape &&
        a.part.axis === b.part.axis &&
        a.part.mirror === b.part.mirror &&
        a.part.size.every(
            (extent, axis) => Math.abs(extent - b.part.size[axis]) <= extent * SAME_SIZE_SHARE,
        )
    );
}

/** Sizes this near each other are one size, written twice. */
const SAME_SIZE_SHARE = 0.02;

/**
 * The same crosswise rail again: at the same height nearer or further (`axis` 1),
 * or in the same upright plane higher or lower (`axis` 2).
 *
 * The slats of a chair's back are the legs' trouble again. Asked for "backrest
 * slats", "slat middle" and "slat bottom" in turn, the model put all three boxes
 * under the first.
 */
function isSameRail(a: ReadPiece, b: ReadPiece, axis: 1 | 2): boolean {
    const slack = a.part.size[0] * 0.15;

    return (
        [a, b].every(({ part, bar }) => bar !== null && part.axis === "x" && !part.mirror) &&
        Math.abs(a.part.size[0] - b.part.size[0]) <= slack &&
        Math.abs(a.part.position[0] - b.part.position[0]) <= slack &&
        Math.abs(a.part.position[axis] - b.part.position[axis]) <= slack
    );
}

export function locatePrompt(name: string, items: readonly LocateItem[]): string {
    const list = items.map(({ text }, index) => `${index + 1}. ${text}`).join("\n");
    const uprights = items.flatMap(({ upright }, index) => (upright ? [index + 1] : [])).join(", ");

    return `The photo shows one object: ${name}. Detect each of its parts:
${list}

"lines": ${
        uprights === ""
            ? "leave this empty."
            : `only for ${uprights}. For each copy you can see: "bottom" is the point in the middle of its lower end, "top" the point in the middle of its upper end. Follow the piece itself: most legs, posts and cushions lean, so the two points are seldom straight above each other.`
    }
"boxes": for every part, a tight box round the whole of it.
"id" is the number in the list. Several copies of a part are several entries with the same id. Never mark the same piece twice, and leave out a part that cannot be seen.`;
}
