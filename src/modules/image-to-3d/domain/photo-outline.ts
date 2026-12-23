import type { PhotoPixels, Vector3 } from "../types";
import { placeBar, type ReadPiece } from "./bars";
import { projectPoint, type PhotoCamera } from "./camera";

/**
 * What the object's outline in the photo says about the edges of its parts.
 *
 * The fit puts parts in place; it does not change what shape they are. Two
 * things about their shape are plain to see in the outline and were wrong in the
 * description: whether a block's corners are sharp, and that a chair's back is
 * an arch and not a rectangle.
 */

export type OutlineMap = {
    readonly width: number;
    readonly height: number;
    /** For every pixel, the nearest one on the object: itself, when it is on it. */
    readonly nearest: Int32Array;
};

/**
 * Only the outer outline counts: a gap between a chair's slats is inside it.
 *
 * Two sweeps handing on the nearest object pixel found so far, which is within a
 * pixel of exact and does not care how far away the object is.
 */
export function mapOutline(
    object: Uint8Array,
    { width, height }: Pick<PhotoPixels, "width" | "height">,
): OutlineMap {
    const outside = new Uint8Array(width * height);
    const queue: number[] = [];
    const visit = (pixel: number) => {
        if (object[pixel] === 0 && outside[pixel] === 0) {
            outside[pixel] = 1;
            queue.push(pixel);
        }
    };

    for (let x = 0; x < width; x += 1) {
        visit(x);
        visit((height - 1) * width + x);
    }

    for (let y = 0; y < height; y += 1) {
        visit(y * width);
        visit(y * width + width - 1);
    }

    for (let next = 0; next < queue.length; next += 1) {
        const pixel = queue[next];
        const x = pixel % width;

        if (x > 0) visit(pixel - 1);
        if (x < width - 1) visit(pixel + 1);
        if (pixel >= width) visit(pixel - width);
        if (pixel < width * (height - 1)) visit(pixel + width);
    }

    const nearest = Int32Array.from(outside, (value, pixel) => (value === 1 ? -1 : pixel));
    // Half a million pixels, eight looks each: plain numbers, nothing allocated.
    const take = (at: number, x: number, y: number, beside: number) => {
        const offered = nearest[beside];

        if (offered === -1) {
            return;
        }

        const held = nearest[at];
        const across = (offered % width) - x;
        const down = Math.floor(offered / width) - y;

        if (held !== -1) {
            const heldAcross = (held % width) - x;
            const heldDown = Math.floor(held / width) - y;

            if (across * across + down * down >= heldAcross * heldAcross + heldDown * heldDown) {
                return;
            }
        }

        nearest[at] = offered;
    };
    const last = width - 1;

    for (let y = 0; y < height; y += 1) {
        const row = y * width;

        for (let x = 0; x < width; x += 1) {
            const at = row + x;

            if (nearest[at] === at) continue;
            if (x > 0) take(at, x, y, at - 1);
            if (y > 0) {
                if (x > 0) take(at, x, y, at - width - 1);
                take(at, x, y, at - width);
                if (x < last) take(at, x, y, at - width + 1);
            }
        }

        for (let x = last - 1; x >= 0; x -= 1) {
            if (nearest[row + x] !== row + x) take(row + x, x, y, row + x + 1);
        }
    }

    for (let y = height - 1; y >= 0; y -= 1) {
        const row = y * width;

        for (let x = last; x >= 0; x -= 1) {
            const at = row + x;

            if (nearest[at] === at) continue;
            if (x < last) take(at, x, y, at + 1);
            if (y < height - 1) {
                if (x < last) take(at, x, y, at + width + 1);
                take(at, x, y, at + width);
                if (x > 0) take(at, x, y, at + width - 1);
            }
        }

        for (let x = 1; x < width; x += 1) {
            if (nearest[row + x] !== row + x) take(row + x, x, y, row + x - 1);
        }
    }

    return { width, height, nearest };
}

/** The way back onto the object from a place in the photo, in pixels; nothing when on it. */
export function wayBack(
    { width, height, nearest }: OutlineMap,
    x: number,
    y: number,
): readonly [across: number, down: number] {
    const column = Math.min(width - 1, Math.max(0, Math.floor(x)));
    const row = Math.min(height - 1, Math.max(0, Math.floor(y)));
    const from = nearest[row * width + column];

    if (from === -1 || from === row * width + column) {
        return [0, 0];
    }

    return [(from % width) + 0.5 - x, Math.floor(from / width) + 0.5 - y];
}

/** A corner this near the outline, as a share of its block in the picture, is a sharp one. */
const SHARP_CORNER_SHARE = 0.035;

/** How far out from a corner the photo is asked whether the object has ended there. */
const PROBE_SHARE = 0.12;

/** Corners a block must show against the backdrop before they decide anything. */
const MIN_CORNERS = 4;

/**
 * Gives a block the sharp corners the photo shows.
 *
 * Told that a puzzle cube is one box, the model still answered with a rounded
 * one. A rounded corner stops short of where its sharp one would be, and the
 * outline says by how much.
 */
export function sharpenBlocks(
    pieces: readonly ReadPiece[],
    camera: PhotoCamera,
    outline: OutlineMap,
): ReadPiece[] {
    const unit = Math.max(outline.width, outline.height) / 1000;

    return pieces.map((piece) => {
        const { part, bar } = piece;

        if (bar !== null || part.shape !== "rounded_box" || part.taper !== 1) {
            return piece;
        }

        const place = (point: Vector3) =>
            projectPoint(camera, point)
                .slice(0, 2)
                .map((value) => value * unit);
        const middle = place(part.position);
        const corners = [-1, 1].flatMap((x) =>
            [-1, 1].flatMap((y) =>
                [-1, 1].map((z) =>
                    place([
                        part.position[0] + (x * part.size[0]) / 2,
                        part.position[1] + (y * part.size[1]) / 2,
                        part.position[2] + (z * part.size[2]) / 2,
                    ]),
                ),
            ),
        );
        const spans = [0, 1].map((axis) => {
            const values = corners.map((corner) => corner[axis]);

            return Math.max(...values) - Math.min(...values);
        });
        const across = Math.min(...spans);
        const misses = corners.flatMap(([x, y]) => {
            const away = Math.hypot(x - middle[0], y - middle[1]) || 1;
            const beyond = wayBack(
                outline,
                x + ((x - middle[0]) / away) * across * PROBE_SHARE,
                y + ((y - middle[1]) / away) * across * PROBE_SHARE,
            );

            // Still on the object past the corner: another part, or this one's own face.
            return Math.hypot(...beyond) === 0 ? [] : [Math.hypot(...wayBack(outline, x, y))];
        });
        const typical = misses.toSorted((a, b) => a - b)[Math.floor(misses.length / 2)];

        return misses.length >= MIN_CORNERS && typical <= across * SHARP_CORNER_SHARE
            ? { ...piece, part: { ...part, shape: "box" } }
            : piece;
    });
}

/** How much taller than the marks a back may be made, as a share of its height. */
const MAX_RAISE = 0.25;

/** Where up a standing panel its width is measured, clear of the arms at its foot. */
const WIDTH_LEVELS = [0.55, 0.65, 0.75, 0.85];

/**
 * Makes a standing back as wide and as tall as the photo shows it.
 *
 * Asked for the back of a plastic chair, the model drew its box round the woven
 * part in the middle and left the arch round it out. Above the arms there is
 * nothing in the picture but the back, so the outline there is its width. Only a
 * back with no posts of its own: those have the outline to themselves.
 */
export function widenBacks(
    pieces: readonly ReadPiece[],
    camera: PhotoCamera,
    outline: OutlineMap,
): ReadPiece[] {
    const unit = Math.max(outline.width, outline.height) / 1000;
    const topOf = ({ part, bar }: ReadPiece) =>
        bar === null
            ? part.position[1] + part.size[1] / 2
            : Math.max(bar.from[1], bar.to[1]) + (part.axis === "y" ? 0 : bar.thickness / 2);

    // An arch that sweeps forward into the arms looks wider than the chair is.
    const widest =
        2 * Math.max(...pieces.map(({ part }) => Math.abs(part.position[0]) + part.size[0] / 2));

    return pieces.map((piece) => {
        const { part, bar } = piece;

        if (
            bar === null ||
            part.axis !== "y" ||
            part.mirror ||
            part.shape === "cushion" ||
            bar.width < bar.thickness * 2.5
        ) {
            return piece;
        }

        const [low, high] = bar.from[1] < bar.to[1] ? [bar.from, bar.to] : [bar.to, bar.from];
        const clear = low[1] + (high[1] - low[1]) * (WIDTH_LEVELS[0] - 0.05);

        if (pieces.some((other) => other !== piece && topOf(other) > clear)) {
            return piece;
        }

        const isOn = (share: number, across: number) => {
            const [x, y, z] = low.map((value, axis) => value + (high[axis] - value) * share);
            const [right, down] = projectPoint(camera, [x + across, y, z]);
            const back = wayBack(outline, right * unit, down * unit);

            return back[0] === 0 && back[1] === 0;
        };
        const step = bar.width / 50;
        const reach = (share: number, side: 1 | -1) => {
            let across = 0;

            while (across < widest / 2 && isOn(share, side * (across + step))) {
                across += step;
            }

            return across;
        };
        // The narrower side: a chair seen from a corner has its arm behind the other.
        const width = Math.min(
            widest,
            Math.max(
                ...WIDTH_LEVELS.map((share) => 2 * Math.min(reach(share, 1), reach(share, -1))),
            ),
        );

        let raise = 0;

        while (raise < MAX_RAISE && isOn(1 + raise + 0.01, 0)) {
            raise += 0.01;
        }

        if (width <= bar.width) {
            return piece;
        }

        const lift = (point: Vector3): Vector3 =>
            point === high
                ? [
                      high[0] + (high[0] - low[0]) * raise,
                      high[1] + (high[1] - low[1]) * raise,
                      high[2] + (high[2] - low[2]) * raise,
                  ]
                : point;
        const widened = { ...bar, from: lift(bar.from), to: lift(bar.to), width };

        return { bar: widened, part: { ...part, ...placeBar(widened) } };
    });
}
