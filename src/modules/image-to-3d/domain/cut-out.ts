import type { PhotoPixels } from "../types";

/**
 * Which pixels of a photo are the object: 1 for the object, 0 for what is behind it.
 *
 * No model and no download. Product photos and cut-outs stand on a plain
 * backdrop, so the backdrop is whatever can be reached from the picture's edge
 * without crossing a jump in colour. A photo this cannot separate — a street, a
 * full frame — answers `null`, and everything that uses a cut-out has something
 * to do without one.
 */

/** Largest step between neighbours that is still the same backdrop, 0–255. */
const STEP = 9;

/**
 * How far a backdrop may drift from its colours at the edge. A shadow makes it
 * darker and leaves its hue alone, so brightness gets room and hue gets little:
 * with room for both, white ran into the pale pink on top of a brain.
 *
 * Lighter it gets less room. Light falling on a backdrop fades across it, but nothing makes
 * it white in the middle, and the white seat of a chair on grey was taken for more grey.
 */
const SHADE_DRIFT = 100;
const LIGHT_DRIFT = 40;
const HUE_DRIFT = 9;

/** Edge pixels this alike are one backdrop colour. */
const SAME_COLOUR = 30;

/** A colour holding less of the edge than this is the object leaving the frame. */
const MIN_EDGE_SHARE = 0.06;

/** One colour holding this much of the edge is a plain backdrop. */
const PLAIN_SHARE = 0.85;

/** Backdrop seen through the object, between a chair's legs: how alike and how large. */
const HOLE_COLOUR = 12;
const HOLE_SHARE = 0.0008;

/**
 * The same for a backdrop with a colour of its own. A small patch of plain white may be
 * a highlight or a label; a small patch of just that blue is sky between two wheels.
 */
const TINTED_HOLE_COLOUR = 7;
const TINTED_HOLE_SHARE = 0.0002;
const MIN_TINT = 14;

/** How deep the mixed pixels along an outline go, as a share of the picture. */
const FRINGE_SHARE = 0.005;

/** A thin bit on the outline smaller than this, in fringes squared, is fuzz. */
const FUZZ_AREA = 14;

/** Loose specks smaller than this share of the object are not part of it. */
const SPECK_SHARE = 0.03;

/** An object filling less or more than this was not separated from anything. */
const MIN_OBJECT_SHARE = 0.02;
const MAX_OBJECT_SHARE = 0.9;

type Colour = readonly [number, number, number];

function apart(data: PhotoPixels["data"], pixel: number, [r, g, b]: Colour): number {
    const at = pixel * 4;

    return Math.max(Math.abs(data[at] - r), Math.abs(data[at + 1] - g), Math.abs(data[at + 2] - b));
}

/** Whether a pixel is one backdrop colour under more or less light. */
function isShaded(data: PhotoPixels["data"], pixel: number, colour: Colour): boolean {
    const own = colourAt(data, pixel);
    const level = (own[0] + own[1] + own[2]) / 3;
    const backdrop = (colour[0] + colour[1] + colour[2]) / 3;
    // Darker light also flattens colour, so the backdrop's is scaled with it.
    const dimmed = Math.min(1.2, level / Math.max(1, backdrop));

    return (
        backdrop - level <= SHADE_DRIFT &&
        level - backdrop <= LIGHT_DRIFT &&
        own.every(
            (channel, index) =>
                Math.abs(channel - level - (colour[index] - backdrop) * dimmed) <= HUE_DRIFT,
        )
    );
}

function colourAt(data: PhotoPixels["data"], pixel: number): Colour {
    return [data[pixel * 4], data[pixel * 4 + 1], data[pixel * 4 + 2]];
}

/** The colours the picture's edge is made of, commonest first, with their shares. */
function edgeColours({ data, width, height }: PhotoPixels): { colour: Colour; share: number }[] {
    const edge: number[] = [];

    for (let x = 0; x < width; x += 1) {
        edge.push(x, (height - 1) * width + x);
    }

    for (let y = 0; y < height; y += 1) {
        edge.push(y * width, y * width + width - 1);
    }

    const groups: { sum: [number, number, number]; count: number }[] = [];

    for (const pixel of edge) {
        const colour = colourAt(data, pixel);
        const group = groups.find(
            ({ sum, count }) =>
                apart(data, pixel, [sum[0] / count, sum[1] / count, sum[2] / count]) < SAME_COLOUR,
        );

        if (group === undefined) {
            groups.push({ sum: [...colour], count: 1 });
        } else {
            colour.forEach((channel, index) => {
                group.sum[index] += channel;
            });
            group.count += 1;
        }
    }

    return groups
        .map(({ sum, count }) => ({
            colour: [sum[0] / count, sum[1] / count, sum[2] / count] as const,
            share: count / edge.length,
        }))
        .filter(({ share }) => share >= MIN_EDGE_SHARE)
        .toSorted((a, b) => b.share - a.share);
}

/** Every region of pixels passing `belongs`, as lists of pixels. */
export function regions(
    width: number,
    height: number,
    belongs: (pixel: number) => boolean,
): number[][] {
    const seen = new Uint8Array(width * height);
    const found: number[][] = [];
    let region: number[] = [];
    // Above the picture and below it there is nothing to have been seen or not.
    const take = (pixel: number) => {
        if (seen[pixel] === 0 && belongs(pixel)) {
            seen[pixel] = 1;
            region.push(pixel);
        }
    };

    for (let start = 0; start < seen.length; start += 1) {
        if (seen[start] === 1 || !belongs(start)) {
            continue;
        }

        seen[start] = 1;
        region = [start];

        for (let next = 0; next < region.length; next += 1) {
            const pixel = region[next];
            const x = pixel % width;

            if (x > 0) {
                take(pixel - 1);
            }

            if (x < width - 1) {
                take(pixel + 1);
            }

            take(pixel - width);
            take(pixel + width);
        }

        found.push(region);
    }

    return found;
}

function neighbours(pixel: number, width: number, height: number): number[] {
    const x = pixel % width;

    return [
        ...(x > 0 ? [pixel - 1] : []),
        ...(x < width - 1 ? [pixel + 1] : []),
        ...(pixel >= width ? [pixel - width] : []),
        ...(pixel < width * (height - 1) ? [pixel + width] : []),
    ];
}

/** `value` grown outward by a pixel, `steps` times over. */
function spread(from: Uint8Array, width: number, value: number, steps: number): Uint8Array {
    let current = from;

    for (let step = 0; step < steps; step += 1) {
        const before = current;

        current = Uint8Array.from(before);

        for (let pixel = 0; pixel < before.length; pixel += 1) {
            const x = pixel % width;

            if (
                (x > 0 && before[pixel - 1] === value) ||
                (x < width - 1 && before[pixel + 1] === value) ||
                before[pixel - width] === value ||
                before[pixel + width] === value
            ) {
                current[pixel] = value;
            }
        }
    }

    return current;
}

/** How far in from its outline every pixel of a region is, counted by pixels and diagonals. */
export function depthInside(bits: Uint8Array, width: number): Float32Array {
    const depth = Float32Array.from(bits, (bit) => (bit === 1 ? Infinity : 0));
    const take = (at: number, from: number, step: number) => {
        const offered = (from < 0 || from >= depth.length ? 0 : depth[from]) + step;

        if (offered < depth[at]) {
            depth[at] = offered;
        }
    };

    for (let at = 0; at < depth.length; at += 1) {
        if (bits[at] === 1) {
            take(at, at - 1, 1);
            take(at, at - width, 1);
            take(at, at - width - 1, Math.SQRT2);
            take(at, at - width + 1, Math.SQRT2);
        }
    }

    for (let at = depth.length - 1; at >= 0; at -= 1) {
        if (bits[at] === 1) {
            take(at, at + 1, 1);
            take(at, at + width, 1);
            take(at, at + width + 1, Math.SQRT2);
            take(at, at + width - 1, Math.SQRT2);
        }
    }

    return depth;
}

/**
 * Takes the fuzz off an outline: grains of a paper backdrop that touch the object.
 *
 * Whatever is too thin to survive being worn down and grown back is either fuzz or
 * a thin part, and a thin part is long. The tip of a square corner goes with the
 * fuzz, which is a few pixels of the mask and nothing of the model: a block's
 * corners are its own. Sparing the tips spared enough fuzz to turn a cube.
 */
function shave(object: Uint8Array, width: number, height: number): void {
    const reach = Math.ceil(Math.max(width, height) * FRINGE_SHARE);
    const solid = spread(spread(object, width, 0, reach), width, 1, reach);
    const thin = regions(width, height, (pixel) => object[pixel] === 1 && solid[pixel] === 0);
    const piece = new Int32Array(object.length).fill(-1);

    regions(width, height, (pixel) => solid[pixel] === 1).forEach((region, index) => {
        region.forEach((pixel) => {
            piece[pixel] = index;
        });
    });

    for (const region of thin) {
        if (region.length >= reach * reach * FUZZ_AREA) {
            continue;
        }

        // The sides of a drawn ring are short where they are thin, and are not fuzz: what
        // reaches from one piece to another holds them together.
        const held = new Set(
            region
                .flatMap((pixel) => neighbours(pixel, width, height).map((beside) => piece[beside]))
                .filter((index) => index !== -1),
        );

        if (held.size < 2) {
            region.forEach((pixel) => {
                object[pixel] = 0;
            });
        }
    }
}

export function cutOut(photo: PhotoPixels): Uint8Array | null {
    const { data, width, height } = photo;
    const total = width * height;
    const colours = edgeColours(photo);

    if (total === 0 || colours.length === 0) {
        return null;
    }

    const nearBackdrop = (pixel: number, limit: number) =>
        colours.some(({ colour }) => apart(data, pixel, colour) <= limit);
    const object = new Uint8Array(total).fill(1);
    const queue: number[] = [];
    const reach = (pixel: number) => {
        object[pixel] = 0;
        queue.push(pixel);
    };

    for (let pixel = 0; pixel < total; pixel += 1) {
        const x = pixel % width;
        const onEdge = x === 0 || x === width - 1 || pixel < width || pixel >= total - width;

        if (onEdge && nearBackdrop(pixel, SAME_COLOUR)) {
            reach(pixel);
        }
    }

    for (let next = 0; next < queue.length; next += 1) {
        const from = colourAt(data, queue[next]);

        for (const pixel of neighbours(queue[next], width, height)) {
            if (
                object[pixel] === 1 &&
                apart(data, pixel, from) <= STEP &&
                colours.some(({ colour }) => isShaded(data, pixel, colour))
            ) {
                reach(pixel);
            }
        }
    }

    if (colours[0].share >= PLAIN_SHARE) {
        const [{ colour }] = colours;
        const isTinted = Math.max(...colour) - Math.min(...colour) >= MIN_TINT;
        const kinds = [
            [HOLE_COLOUR, HOLE_SHARE],
            ...(isTinted ? [[TINTED_HOLE_COLOUR, TINTED_HOLE_SHARE]] : []),
        ];

        for (const [alike, share] of kinds) {
            const holes = regions(
                width,
                height,
                (pixel) => object[pixel] === 1 && apart(data, pixel, colour) <= alike,
            );

            for (const hole of holes) {
                if (hole.length >= total * share) {
                    hole.forEach((pixel) => {
                        object[pixel] = 0;
                    });
                }
            }
        }
    }

    shave(object, width, height);

    const pieces = regions(width, height, (pixel) => object[pixel] === 1);
    const largest = pieces.reduce((most, piece) => Math.max(most, piece.length), 0);
    let area = 0;

    for (const piece of pieces) {
        if (piece.length < largest * SPECK_SHARE) {
            piece.forEach((pixel) => {
                object[pixel] = 0;
            });
        } else {
            area += piece.length;
        }
    }

    return area < total * MIN_OBJECT_SHARE || area > total * MAX_OBJECT_SHARE ? null : object;
}

/** Directions round the picture an outline is measured in. */
export const OUTLINE_DIRECTIONS = 32;

export function outlineDirection(index: number): readonly [number, number] {
    const angle = (index / OUTLINE_DIRECTIONS) * Math.PI * 2;

    return [Math.cos(angle), Math.sin(angle)];
}

/**
 * How far the object reaches in each direction, in thousandths of the picture's
 * longer side: the picture units `PhotoCamera` works in.
 *
 * A box round a cube is the same whichever way the cube is turned. Its corners
 * are not, and these numbers have the corners in them. With half as many
 * the one corner that faces the camera, which no outline shows, came out a fortieth
 * of the picture from its place.
 */
export function outlineReach(object: Uint8Array, width: number, height: number): number[] {
    const unit = 1000 / Math.max(width, height);
    const reach = Array.from({ length: OUTLINE_DIRECTIONS }, () => -Infinity);
    const directions = reach.map((_, index) => outlineDirection(index));

    for (let y = 0; y < height; y += 1) {
        const row = object.subarray(y * width, (y + 1) * width);
        const [first, last] = [row.indexOf(1), row.lastIndexOf(1)];

        if (first === -1) {
            continue;
        }

        directions.forEach(([across, down], index) => {
            const x = across > 0 ? last + 1 : first;

            reach[index] = Math.max(
                reach[index],
                (x * across + (down > 0 ? y + 1 : y) * down) * unit,
            );
        });
    }

    return reach;
}

/** A pixel of a thin part this much of the way from the backdrop to the part's colour is the part's. */
const MIN_COVER = 0.7;

/**
 * The photo with its backdrop painted over by the nearest object colour.
 *
 * A model part never lands on its picture to the pixel. Whatever sticks out past
 * the outline would otherwise wear a stripe of studio white.
 */
export function bleedObject(photo: PhotoPixels, object: Uint8Array): PhotoPixels {
    const { width, height } = photo;
    const data = new Uint8ClampedArray(photo.data);
    const nearest = new Int32Array(width * height).fill(-1);
    const queue: number[] = [];
    const fringe = Math.ceil(Math.max(width, height) * FRINGE_SHARE);
    // In from the outline, whose own pixels are half backdrop. A thin rail is all
    // outline and would vanish, so where the core does not grow back over it, those of
    // its pixels stay that are least mixed: along an aerial, most of them are sky.
    const core = spread(object, width, 0, fringe);
    const covered = spread(core, width, 1, fringe * 2 + 1);
    /** Whether a pixel is as unlike the backdrop beside it as anything of the object there is. */
    const isClean = (pixel: number) => {
        const [x, y] = [pixel % width, Math.floor(pixel / width)];
        const behind: [number, number, number] = [0, 0, 0];
        const around: number[] = [];
        let count = 0;

        for (let row = Math.max(0, y - fringe); row <= Math.min(height - 1, y + fringe); row += 1) {
            for (
                let column = Math.max(0, x - fringe);
                column <= Math.min(width - 1, x + fringe);
                column += 1
            ) {
                const at = row * width + column;

                if (object[at] === 1) {
                    around.push(at);
                } else {
                    colourAt(photo.data, at).forEach((channel, index) => {
                        behind[index] += channel;
                    });
                    count += 1;
                }
            }
        }

        if (count === 0) {
            return true;
        }

        const [r, g, b] = behind.map((sum) => sum / count);
        const most = around.reduce((far, at) => Math.max(far, apart(photo.data, at, [r, g, b])), 0);

        return apart(photo.data, pixel, [r, g, b]) >= most * MIN_COVER;
    };
    const sound = object.map((value, pixel) =>
        value === 1 && (core[pixel] === 1 || (covered[pixel] === 0 && isClean(pixel))) ? 1 : 0,
    );

    for (let pixel = 0; pixel < nearest.length; pixel += 1) {
        if (sound[pixel] === 1) {
            nearest[pixel] = pixel;
            queue.push(pixel);
        }
    }

    for (let next = 0; next < queue.length; next += 1) {
        for (const pixel of neighbours(queue[next], width, height)) {
            if (nearest[pixel] === -1) {
                nearest[pixel] = nearest[queue[next]];
                queue.push(pixel);
            }
        }
    }

    for (let pixel = 0; pixel < nearest.length; pixel += 1) {
        const from = nearest[pixel];

        if (from !== -1 && from !== pixel) {
            data.set(photo.data.subarray(from * 4, from * 4 + 4), pixel * 4);
        }
    }

    return { width, height, data };
}

/** The widest line drawn round an object, as a share of the picture. */
const MAX_STROKE_SHARE = 0.02;

/** Colours this alike are the same ink. */
const SAME_INK = 45;

/** This much of an object's edge is in one ink when there is a line drawn round it. */
const MIN_STROKE_SHARE = 0.7;

/**
 * The colour of the line drawn round an object, or `null` when nobody drew one.
 *
 * Clip art and stickers have it, in one colour all the way round and a few pixels wide.
 * It is ink and not part of the object: a grey tank outlined in purple has a grey roof.
 */
export function strokeColour(photo: PhotoPixels, object: Uint8Array): Colour | null {
    const { data, width, height } = photo;
    const longer = Math.max(width, height);
    const depth = depthInside(object, width);
    // Clear of the pixels that are half backdrop.
    const start = Math.max(1, Math.round(longer * FRINGE_SHARE * 0.6));
    const rings = Array.from({ length: Math.ceil(longer * MAX_STROKE_SHARE) }, (): number[] => []);

    depth.forEach((value, pixel) => {
        const ring = Math.round(value) - start;

        if (value > 0 && ring >= 0 && ring < rings.length) {
            rings[ring].push(pixel);
        }
    });

    const [outer] = rings;

    if (outer.length === 0) {
        return null;
    }

    const middle = (channel: number) =>
        outer.map((pixel) => data[pixel * 4 + channel]).toSorted((a, b) => a - b)[
            Math.floor(outer.length / 2)
        ];
    const ink: Colour = [middle(0), middle(1), middle(2)];
    const shares = rings.map(
        (ring) =>
            ring.filter((pixel) => apart(data, pixel, ink) <= SAME_INK).length /
            Math.max(1, ring.length),
    );

    // One colour further in as well is the colour of the object.
    return shares[0] >= MIN_STROKE_SHARE && shares.some((share) => share < shares[0] / 2)
        ? ink
        : null;
}

type Box = {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
};

function isInBox(pixel: number, width: number, { left, top, right, bottom }: Box): boolean {
    const [x, y] = [pixel % width, Math.floor(pixel / width)];

    return x >= left && x < right && y >= top && y < bottom;
}

/** The box round a set of pixels. */
function boxRound(pixels: readonly number[], width: number): Box {
    let [left, top, right, bottom] = [Infinity, Infinity, 0, 0];

    for (const pixel of pixels) {
        const [x, y] = [pixel % width, Math.floor(pixel / width)];

        left = Math.min(left, x);
        right = Math.max(right, x + 1);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y + 1);
    }

    return { left, top, right, bottom };
}

/** This much the size of the object and in nobody's box, a separate thing is not part of it. */
const OTHER_SHARE = 0.2;

/**
 * The object without whatever else is in the photo: the same violin again from its side.
 *
 * Told apart by the boxes, which are all on the one that was described. Something small and
 * apart is left, being more likely a piece nobody marked.
 */
export function ownObject(
    object: Uint8Array,
    { width, height }: Pick<PhotoPixels, "width" | "height">,
    boxes: readonly Box[],
): Uint8Array {
    const areas = regions(width, height, (pixel) => object[pixel] === 1).map((area) => ({
        area,
        isMarked:
            area.filter((pixel) => boxes.some((box) => isInBox(pixel, width, box))).length >=
            area.length / 2,
    }));
    const largest = Math.max(
        0,
        ...areas.filter(({ isMarked }) => isMarked).map(({ area }) => area.length),
    );
    const others = areas.filter(
        ({ area, isMarked }) => !isMarked && area.length > largest * OTHER_SHARE,
    );

    if (largest === 0 || others.length === 0) {
        return object;
    }

    const own = Uint8Array.from(object);

    others.forEach(({ area }) => area.forEach((pixel) => (own[pixel] = 0)));

    return own;
}

/** No darker than this against the backdrop, and no further off its colour, is shadow on it. */
const MIN_SHADE = 0.55;
const MAX_TINT = 26;

/** Shadow runs on while it is no further than this from the colour most of it has. */
const SAME_SHADOW = 60;

/** How far round an area the backdrop is looked at, as a share of the photo. */
const AROUND_SHARE = 0.03;

/** This near the foot of the object, as a share of the photo, an area is on the floor. */
const FLOOR_SHARE = 0.02;

/** Lower than this, as a share of the photo, an area is a foot its box stopped short of. */
const MIN_SHADOW_SHARE = 0.015;

/** A shadow on the floor is this much wider than it is high. */
const LYING = 1.5;

/** Whether one colour is another with less light on it. */
function isShade(colour: Colour, lit: Colour): boolean {
    const along = colour.reduce((sum, value, channel) => sum + value * lit[channel], 0);
    const shade =
        along /
        Math.max(
            1,
            lit.reduce((sum, value) => sum + value * value, 0),
        );
    const tint = Math.hypot(...colour.map((value, channel) => value - shade * lit[channel]));

    return shade >= MIN_SHADE && shade <= 1 && tint <= MAX_TINT;
}

/** The colour in the middle of a set of pixels', or `null` for none. */
function typicalColour(data: PhotoPixels["data"], pixels: readonly number[]): Colour | null {
    const middle = (channel: number) =>
        pixels.map((pixel) => data[pixel * 4 + channel]).toSorted((a, b) => a - b)[
            Math.floor(pixels.length / 2)
        ];

    return pixels.length === 0 ? null : [middle(0), middle(1), middle(2)];
}

/**
 * The object without the shadow it stands in.
 *
 * A hard one is no backdrop to `cutOut`, which leaves it on whatever casts it: a slab under
 * a clock, and one of its legs three times as thick as the other. It lies at the foot of the
 * object and in nobody's box, and it is the backdrop's colour with less light on it.
 */
export function withoutShadow(
    object: Uint8Array,
    { width, height, data }: PhotoPixels,
    boxes: readonly Box[],
): Uint8Array {
    if (boxes.length === 0) {
        return object;
    }

    const longer = Math.max(width, height);
    const foot = Math.floor(object.lastIndexOf(1) / width);
    const cleared = Uint8Array.from(object);
    const unmarked = regions(
        width,
        height,
        (pixel) => object[pixel] === 1 && !boxes.some((box) => isInBox(pixel, width, box)),
    );

    for (const area of unmarked) {
        const { left, top, right, bottom } = boxRound(area, width);
        const tall = bottom - top;

        if (
            bottom < foot - longer * FLOOR_SHARE ||
            tall < longer * MIN_SHADOW_SHARE ||
            right - left < tall * LYING
        ) {
            continue;
        }

        const reach = Math.round(longer * AROUND_SHARE);
        const behind: number[] = [];

        for (let y = Math.max(0, top - reach); y < Math.min(height, bottom + reach); y += 1) {
            for (let x = Math.max(0, left - reach); x < Math.min(width, right + reach); x += 1) {
                if (object[y * width + x] === 0) {
                    behind.push(y * width + x);
                }
            }
        }

        const [own, lit] = [typicalColour(data, area), typicalColour(data, behind)];

        if (own === null || lit === null || !isShade(own, lit)) {
            continue;
        }

        const queue = [...area];

        area.forEach((pixel) => {
            cleared[pixel] = 0;
        });

        // On into the box of a leg that leans over it, as far as it fades and no higher than
        // it is deep: the pale side of a mug may be no other colour than the mug's shadow.
        for (let next = 0; next < queue.length; next += 1) {
            const from = colourAt(data, queue[next]);

            for (const pixel of neighbours(queue[next], width, height)) {
                if (
                    cleared[pixel] === 1 &&
                    pixel >= (top - tall) * width &&
                    apart(data, pixel, from) <= STEP &&
                    apart(data, pixel, own) <= SAME_SHADOW &&
                    isShade(colourAt(data, pixel), lit)
                ) {
                    cleared[pixel] = 0;
                    queue.push(pixel);
                }
            }
        }
    }

    return cleared;
}

/** How much of the backdrop's light is left where a shadow ends, and where it is deepest. */
const FADED_SHADE = 0.5;
const DARKEST_SHADE = 0.25;

/**
 * A soft shadow is at least this much lighter in one place than in another.
 *
 * The foot of a lamp can be as grey as a shadow and lie on the floor like one, and is the
 * same grey all over. A photographed shadow measured 0.27, a drawn lamp and hammer 0.
 */
const MIN_FADE = 0.1;

/** And with this little of another hue in it: a shadow on white measured 3, steel 11. */
const SHADE_TINT = 7;

/** The largest step from one pixel of a soft shadow to the next. */
const SHADE_STEP = 14;

/** Smaller than this share of the object, a grey patch under it is some of its edge. */
const MIN_SHADE_SHARE = 0.003;

/**
 * The object without the soft shadow lying under it, for when no box says where it ends.
 *
 * `withoutShadow` leaves what is in a part's box, and the box round a tank's tracks has the
 * shadow between them in it. This one is found from below: grey, joined to the floor, fading
 * by small steps, and wider than it is high. The lying is what tells it from the pale side of a cup.
 */
export function withoutFloorShade(
    object: Uint8Array,
    { width, height, data }: PhotoPixels,
): Uint8Array {
    const behind = Array.from(object.keys()).filter(
        (pixel) => object[pixel] === 0 && pixel % 7 === 0,
    );
    const lit = typicalColour(data, behind);

    if (lit === null) {
        return object;
    }

    const brightness = lit.reduce((sum, value) => sum + value * value, 0);
    const shadeOf = (pixel: number) =>
        colourAt(data, pixel).reduce((sum, value, channel) => sum + value * lit[channel], 0) /
        Math.max(1, brightness);
    const isGrey = (pixel: number, darkest: number) => {
        const colour = colourAt(data, pixel);
        const shade = shadeOf(pixel);

        return (
            shade > darkest &&
            shade < 1.02 &&
            Math.hypot(...colour.map((value, channel) => value - shade * lit[channel])) < SHADE_TINT
        );
    };
    const shaded = new Uint8Array(object.length);
    const queue: number[] = [];

    for (let pixel = 0; pixel < object.length - width; pixel += 1) {
        if (object[pixel] === 1 && object[pixel + width] === 0 && isGrey(pixel, FADED_SHADE)) {
            shaded[pixel] = 1;
            queue.push(pixel);
        }
    }

    for (let next = 0; next < queue.length; next += 1) {
        const from = colourAt(data, queue[next]);

        for (const pixel of neighbours(queue[next], width, height)) {
            const step = Math.hypot(
                ...colourAt(data, pixel).map((value, channel) => value - from[channel]),
            );

            if (
                object[pixel] === 1 &&
                shaded[pixel] === 0 &&
                step <= SHADE_STEP &&
                isGrey(pixel, DARKEST_SHADE)
            ) {
                shaded[pixel] = 1;
                queue.push(pixel);
            }
        }
    }

    const size = object.reduce((sum, bit) => sum + bit, 0);
    const cleared = Uint8Array.from(object);

    for (const area of regions(width, height, (pixel) => shaded[pixel] === 1)) {
        const { left, top, right, bottom } = boxRound(area, width);
        const shades = area.map(shadeOf).sort((one, other) => one - other);
        const fade =
            shades[Math.floor((shades.length - 1) * 0.9)] -
            shades[Math.floor((shades.length - 1) * 0.1)];

        if (
            area.length > size * MIN_SHADE_SHARE &&
            right - left >= (bottom - top) * LYING &&
            fade >= MIN_FADE
        ) {
            area.forEach((pixel) => {
                cleared[pixel] = 0;
            });
        }
    }

    return cleared;
}

/** Holes up to this share of the object are print on it and not a way through it. */
const PRINT_SHARE = 0.01;

/**
 * The object with its small holes filled in.
 *
 * White lettering on a black tank is the colour of the white behind it, and `cutOut` takes
 * it for the backdrop showing through. That is right between two spokes, which
 * is why it does; a sculpted model has no holes that small to begin with.
 */
export function withoutPinholes(
    object: Uint8Array,
    { width, height }: Pick<PhotoPixels, "width" | "height">,
): Uint8Array {
    const size = object.reduce((sum, bit) => sum + bit, 0);
    const filled = Uint8Array.from(object);

    for (const area of regions(width, height, (pixel) => object[pixel] === 0)) {
        const { left, top, right, bottom } = boxRound(area, width);
        const isEnclosed = left > 0 && top > 0 && right < width && bottom < height;

        if (isEnclosed && area.length <= size * PRINT_SHARE) {
            area.forEach((pixel) => {
                filled[pixel] = 1;
            });
        }
    }

    return filled;
}
