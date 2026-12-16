import type { PixelGrid } from "@/modules/tools/types/regions";
import type { Lens } from "../types";
import { planLens } from "./lens";

/** Steps between the middle and the corner that are worked out; the rest are read between them. */
const TABLE_SIZE = 2048;

/** Samples along one ray at most, where the bend squeezes many pixels into one. */
const MAX_TAPS = 8;

/** How far red and blue part at the corner with the fringe all the way up. */
const FRINGE_REACH = 0.02;

const SURROUND_COLOR = {
    black: [0, 0, 0, 255],
    white: [255, 255, 255, 255],
    transparent: [0, 0, 0, 0],
} as const;

export type RenderedPicture = {
    readonly data: Uint8ClampedArray<ArrayBuffer>;
    readonly width: number;
    readonly height: number;
};

/**
 * Draws the picture through the lens.
 *
 * Each result pixel asks where it came from, never the other way round, so no
 * pixel is left without a colour. Near the edge of a strong bend one result
 * pixel covers several source pixels along the ray, and reading just one makes
 * fine detail sparkle, so those are averaged.
 */
export function renderLens(pixels: PixelGrid, lens: Lens): RenderedPicture {
    const plan = planLens(pixels, lens);
    const { width, height, reach } = plan;
    const output = new Uint8ClampedArray(width * height * 4);
    const disc = lens.mode === "add" && lens.frame === "circle";
    const surround = SURROUND_COLOR[lens.surround];

    // `ratio[i]` is how far out to look, per pixel of distance from the middle.
    const ratio = new Float64Array(TABLE_SIZE + 2);
    const taps = new Uint8Array(TABLE_SIZE + 2);
    // One result pixel's reach along its ray, as a share of its distance.
    const spread = new Float64Array(TABLE_SIZE + 2);

    for (let index = 0; index < TABLE_SIZE + 2; index += 1) {
        // Off zero by half a step: the middle's ratio is a limit, not a division.
        const radius = Math.min(1, Math.max(0.5, index) / TABLE_SIZE);
        const near = Math.max(0, radius - 1 / TABLE_SIZE);
        const distance = plan.map(radius);
        const slope = (distance - plan.map(near)) / (radius - near);

        ratio[index] = distance / radius;
        taps[index] = Math.min(MAX_TAPS, Math.max(1, Math.ceil(slope - 0.01)));
        spread[index] = slope / (distance * reach);
    }

    const source = pixels.data;
    const lastX = pixels.width - 1;
    const lastY = pixels.height - 1;
    const sum = [0, 0, 0];
    const opacity = [0, 0, 0];

    /** Adds the colour at one point, read between four pixels and weighted by their opacity. */
    function add(x: number, y: number, first: number, last: number) {
        const cx = Math.min(lastX, Math.max(0, x));
        const cy = Math.min(lastY, Math.max(0, y));
        const x0 = Math.floor(cx);
        const y0 = Math.floor(cy);
        const fx = cx - x0;
        const fy = cy - y0;
        const a = (y0 * pixels.width + x0) * 4;
        const b = a + (x0 < lastX ? 4 : 0);
        const c = a + (y0 < lastY ? pixels.width * 4 : 0);
        const d = c + (b - a);
        const wa = (1 - fx) * (1 - fy) * source[a + 3];
        const wb = fx * (1 - fy) * source[b + 3];
        const wc = (1 - fx) * fy * source[c + 3];
        const wd = fx * fy * source[d + 3];

        for (let channel = first; channel <= last; channel += 1) {
            sum[channel] +=
                source[a + channel] * wa +
                source[b + channel] * wb +
                source[c + channel] * wc +
                source[d + channel] * wd;
            opacity[channel] += wa + wb + wc + wd;
        }
    }

    // A cheap lens's marks belong to bending; straightening is there to remove one.
    const styled = lens.mode === "add" ? 1 / 100 : 0;
    const fringe = lens.fringe * styled * FRINGE_REACH;
    const shade = lens.vignette * styled;

    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            const at = (y * width + x) * 4;
            const dx = x + 0.5 - plan.output.x;
            const dy = y + 0.5 - plan.output.y;
            const radius = Math.sqrt(dx * dx + dy * dy) / reach;
            // Half a pixel of ramp, so the disc has a smooth rim.
            const cover = disc ? Math.min(1, Math.max(0, (1 - radius) * reach + 0.5)) : 1;

            if (cover === 0) {
                output.set(surround, at);
                continue;
            }

            const inside = Math.min(1, radius);
            const place = inside * TABLE_SIZE;
            const step = Math.floor(place);
            const scale = ratio[step] + (ratio[step + 1] - ratio[step]) * (place - step);
            const count = taps[step + 1];

            sum.fill(0);
            opacity.fill(0);

            for (let tap = 0; tap < count; tap += 1) {
                // Spread across this pixel's own width along the ray.
                const shift = count === 1 ? 1 : 1 + ((tap + 0.5) / count - 0.5) * spread[step + 1];
                const reachX = dx * scale * shift;
                const reachY = dy * scale * shift;
                const sourceX = plan.source.x - 0.5;
                const sourceY = plan.source.y - 0.5;

                if (fringe === 0) {
                    add(sourceX + reachX, sourceY + reachY, 0, 2);
                    continue;
                }

                for (let channel = 0; channel < 3; channel += 1) {
                    const split = 1 + (channel - 1) * fringe * inside * inside;

                    add(sourceX + reachX * split, sourceY + reachY * split, channel, channel);
                }
            }

            const alpha = opacity[1] / count;
            const light = 1 - shade * inside * inside * inside;
            const rim = surround[3] * (1 - cover);
            const total = alpha * cover + rim;

            for (let channel = 0; channel < 3; channel += 1) {
                const color =
                    opacity[channel] === 0 ? 0 : (sum[channel] / opacity[channel]) * light;

                output[at + channel] =
                    total === 0 ? 0 : (color * alpha * cover + surround[channel] * rim) / total;
            }

            output[at + 3] = total;
        }
    }

    return { data: output, width, height };
}
