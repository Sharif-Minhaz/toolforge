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
 */
const SHADE_DRIFT = 100;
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
        Math.abs(level - backdrop) <= SHADE_DRIFT &&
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
function regions(width: number, height: number, belongs: (pixel: number) => boolean): number[][] {
    const seen = new Uint8Array(width * height);
    const found: number[][] = [];

    for (let start = 0; start < seen.length; start += 1) {
        if (seen[start] === 1 || !belongs(start)) {
            continue;
        }

        const region = [start];

        seen[start] = 1;

        for (let next = 0; next < region.length; next += 1) {
            for (const pixel of neighbours(region[next], width, height)) {
                if (seen[pixel] === 0 && belongs(pixel)) {
                    seen[pixel] = 1;
                    region.push(pixel);
                }
            }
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

    for (const region of thin) {
        if (region.length < reach * reach * FUZZ_AREA) {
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
        const holes = regions(
            width,
            height,
            (pixel) => object[pixel] === 1 && apart(data, pixel, colours[0].colour) <= HOLE_COLOUR,
        );

        for (const hole of holes) {
            if (hole.length >= total * HOLE_SHARE) {
                hole.forEach((pixel) => {
                    object[pixel] = 0;
                });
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
    // outline and would vanish, so what the core does not grow back over stays.
    const core = spread(object, width, 0, fringe);
    const covered = spread(core, width, 1, fringe * 2 + 1);
    const sound = object.map((value, pixel) =>
        value === 1 && (core[pixel] === 1 || covered[pixel] === 0) ? 1 : 0,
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
