import type { SculptCamera } from "../types";
import type { QuadNet } from "./surface-net";

/**
 * Where the photo of a sculpted model was taken from, which decides where on it the photo
 * is painted, and how far it leans because of that.
 */

/** The outlines are compared on a square of this many pixels a side. */
export const FIT_SIDE = 128;

/** The camera TripoSR assumes, 1.9 away with a view of 40 degrees. The real one was not. */
const ASSUMED: SculptCamera = {
    distance: 1.9,
    zoom: 1 / Math.tan((20 * Math.PI) / 180),
    right: 0,
    up: 0,
};
const PER_DISTANCE = ASSUMED.zoom / ASSUMED.distance;

/** Tried from each of these, because from one alone the search can stop on a poor one. */
const DISTANCES = [1.3, 1.5, 1.7, 1.9, 2.3, 3, 4.5] as const;

/** Times the two outlines' boxes are laid on each other. */
const ALIGNMENTS = 3;

const FIRST_STEPS = [0.12, 0.08, 0.02, 0.02] as const;
const ROUNDS = 5;
const MAX_STRIDES = 4;
const MIN_DISTANCE = 1.2;

/** Photos are taken from level, or from above, up to this many degrees. */
const MAX_TILT = 50;

/** Every so many degrees round, a box is tried for how tightly it fits. */
const TURN_STEP = 5;

/** A tighter box than it had standing as it is, by this much, is worth tilting it for. */
const MIN_GAIN = 0.03;

/** Where a point is in the frame, as shares of its side from the top left, and how far off. */
export function intoFrame(
    { distance, zoom, right, up }: SculptCamera,
    x: number,
    y: number,
    z: number,
): readonly [number, number, number] {
    const away = distance - z;

    return [0.5 + (((x + right) / away) * zoom) / 2, 0.5 - (((y + up) / away) * zoom) / 2, away];
}

/** How much of the two outlines, the model's and the photo's, is common to both. */
export function overlap(net: QuadNet, seen: Uint8Array, camera: SculptCamera): number {
    const covered = new Uint8Array(FIT_SIDE * FIT_SIDE);

    drawNet(net, camera, FIT_SIDE, (place) => {
        covered[place] = 1;
    });

    let [both, either] = [0, 0];

    covered.forEach((bit, place) => {
        both += bit & seen[place];
        either += bit | seen[place];
    });

    return either === 0 ? 0 : both / either;
}

/** Calls `paint` for every pixel of every face, and how far off the face is there. */
export function drawNet(
    { positions, quads }: QuadNet,
    camera: SculptCamera,
    side: number,
    paint: (place: number, away: number) => void,
): void {
    const count = positions.length / 3;
    const flat = new Float32Array(positions.length);

    for (let vertex = 0; vertex < count; vertex += 1) {
        const [x, y, away] = intoFrame(
            camera,
            positions[vertex * 3],
            positions[vertex * 3 + 1],
            positions[vertex * 3 + 2],
        );

        flat.set([x * side - 0.5, y * side - 0.5, away], vertex * 3);
    }

    for (let half = 0; half < quads.length / 2; half += 1) {
        const face = Math.floor(half / 2) * 4;
        const [a, b, c] = [
            quads[face] * 3,
            quads[face + 1 + (half % 2)] * 3,
            quads[face + 2 + (half % 2)] * 3,
        ];
        const [ax, ay, bx, by, cx, cy] = [
            flat[a],
            flat[a + 1],
            flat[b],
            flat[b + 1],
            flat[c],
            flat[c + 1],
        ];
        const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);

        if (Math.abs(area) < 1e-9) {
            continue;
        }

        const lastX = Math.min(side - 1, Math.max(ax, bx, cx));
        const lastY = Math.min(side - 1, Math.max(ay, by, cy));

        for (let y = Math.max(0, Math.ceil(Math.min(ay, by, cy))); y <= lastY; y += 1) {
            for (let x = Math.max(0, Math.ceil(Math.min(ax, bx, cx))); x <= lastX; x += 1) {
                const first = ((bx - x) * (cy - y) - (by - y) * (cx - x)) / area;
                const second = ((cx - x) * (ay - y) - (cy - y) * (ax - x)) / area;
                const third = 1 - first - second;

                if (first >= 0 && second >= 0 && third >= 0) {
                    paint(
                        y * side + x,
                        first * flat[a + 2] + second * flat[b + 2] + third * flat[c + 2],
                    );
                }
            }
        }
    }
}

/**
 * The camera whose view of the model has the outline of the photo.
 *
 * The model is right about the shape and wrong about how far away it stood: a water tank
 * seen by the camera it assumes covered 87% of its own photo, and 96% from nearer.
 */
export function fitSculptCamera(net: QuadNet, seen: Uint8Array): SculptCamera {
    const wanted = boxOfBits(seen);

    if (wanted === null) {
        return ASSUMED;
    }

    const starts = [
        ASSUMED,
        ...DISTANCES.map((distance) =>
            alignBoxes(net, wanted, { ...ASSUMED, distance, zoom: distance * PER_DISTANCE }),
        ),
    ];
    let [best, most] = [ASSUMED, -1];

    for (const start of starts) {
        const score = overlap(net, seen, start);

        if (score > most) {
            [best, most] = [start, score];
        }
    }

    for (let round = 0; round < ROUNDS; round += 1) {
        for (let trial = 0; trial < 8; trial += 1) {
            const step = FIRST_STEPS[trial >> 1] * 0.6 ** round * (trial % 2 === 0 ? 1 : -1);

            for (let stride = 0; stride < MAX_STRIDES; stride += 1) {
                const next = movedBy(best, trial >> 1, step);
                const score = next.distance < MIN_DISTANCE ? 0 : overlap(net, seen, next);

                if (score <= most) {
                    break;
                }

                [best, most] = [next, score];
            }
        }
    }

    return best;
}

/** Left, top, right and bottom, as shares of the frame. */
type Box = readonly [number, number, number, number];

function boxOfBits(seen: Uint8Array): Box | null {
    let [left, top, right, bottom] = [Infinity, Infinity, 0, 0];

    seen.forEach((bit, place) => {
        if (bit === 1) {
            left = Math.min(left, place % FIT_SIDE);
            right = Math.max(right, (place % FIT_SIDE) + 1);
            top = Math.min(top, Math.floor(place / FIT_SIDE));
            bottom = Math.max(bottom, Math.floor(place / FIT_SIDE) + 1);
        }
    });

    return right === 0
        ? null
        : [left / FIT_SIDE, top / FIT_SIDE, right / FIT_SIDE, bottom / FIT_SIDE];
}

/** The same camera, moved and zoomed until the model fills the box the object does. */
function alignBoxes({ positions }: QuadNet, wanted: Box, start: SculptCamera): SculptCamera {
    let camera = start;

    for (let pass = 0; pass < ALIGNMENTS; pass += 1) {
        let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];

        for (let index = 0; index < positions.length; index += 3) {
            const [x, y] = intoFrame(
                camera,
                positions[index],
                positions[index + 1],
                positions[index + 2],
            );

            left = Math.min(left, x);
            right = Math.max(right, x);
            top = Math.min(top, y);
            bottom = Math.max(bottom, y);
        }

        const grown =
            Math.max(wanted[2] - wanted[0], wanted[3] - wanted[1]) /
            Math.max(right - left, bottom - top);
        const zoom = camera.zoom * grown;
        const perShare = (2 * camera.distance) / zoom;
        // Off its place once it has been made as large as it should be.
        const over = 0.5 + ((left + right) / 2 - 0.5) * grown;
        const down = 0.5 + ((top + bottom) / 2 - 0.5) * grown;

        camera = {
            ...camera,
            zoom,
            right: camera.right + ((wanted[0] + wanted[2]) / 2 - over) * perShare,
            up: camera.up - ((wanted[1] + wanted[3]) / 2 - down) * perShare,
        };
    }

    return camera;
}

function movedBy(camera: SculptCamera, which: number, step: number): SculptCamera {
    const { distance, zoom, right, up } = camera;

    switch (which) {
        case 0:
            // Nearer and just as large: only the perspective is another.
            return { ...camera, distance: distance + step, zoom: zoom * (1 + step / distance) };
        case 1:
            return { ...camera, zoom: zoom + step };
        case 2:
            return { ...camera, right: right + step };
        default:
            return { ...camera, up: up + step };
    }
}

/**
 * How far the photo looks down on the object, in radians.
 *
 * The model stands an object the way the photo shows it, so a tank seen from above leans
 * back. Things are made square to the floor, so it is upright where the box round it is
 * smallest.
 */
export function uprightTilt({ positions }: QuadNet): number {
    const volumes = Array.from({ length: MAX_TILT + 1 }, (_, degrees) =>
        boxVolume(positions, (degrees * Math.PI) / 180),
    );
    const least = Math.min(...volumes);

    return least > volumes[0] * (1 - MIN_GAIN) ? 0 : (volumes.indexOf(least) * Math.PI) / 180;
}

/** Every this many vertices is plenty to know how far something reaches. */
const EVERY = 3;

function boxVolume(positions: Float32Array, tilt: number): number {
    const [cos, sin] = [Math.cos(tilt), Math.sin(tilt)];
    const floor: number[] = [];
    let [bottom, top] = [Infinity, -Infinity];

    for (let index = 0; index < positions.length; index += 3 * EVERY) {
        const [x, y, z] = [positions[index], positions[index + 1], positions[index + 2]];
        const height = y * cos + z * sin;

        bottom = Math.min(bottom, height);
        top = Math.max(top, height);
        floor.push(x, z * cos - y * sin);
    }

    let least = Infinity;

    for (let turn = 0; turn < 90; turn += TURN_STEP) {
        const [across, along] = [
            Math.cos((turn * Math.PI) / 180),
            Math.sin((turn * Math.PI) / 180),
        ];
        let [left, right, near, far] = [Infinity, -Infinity, Infinity, -Infinity];

        for (let index = 0; index < floor.length; index += 2) {
            const x = floor[index] * across + floor[index + 1] * along;
            const z = floor[index + 1] * across - floor[index] * along;

            left = Math.min(left, x);
            right = Math.max(right, x);
            near = Math.min(near, z);
            far = Math.max(far, z);
        }

        least = Math.min(least, (right - left) * (far - near));
    }

    return least * (top - bottom);
}
