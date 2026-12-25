import type { Mesh, PhotoPixels, SculptCamera, SculptedNet, Vector3 } from "../types";
import { depthInside } from "./cut-out";
import { drawNet, intoFrame } from "./sculpt-camera";
import type { SculptFrame } from "./sculpt-frame";

/**
 * The skin of a sculpted model: the photo itself wherever the camera saw it, and the
 * model's own colours everywhere else.
 *
 * TripoSR gives a colour for every point, and they are a blur of the photo. Its shape is
 * what it is good at, so its colours are only used for the sides no photo shows.
 */

/** The framed photo's square in the picture, and the picture's width, in pixels. */
const TILE = 1024;
const PICTURE_WIDTH = 2048;

/** A face the photo does not cover gets a square of this many pixels a side. */
const CELL = 5;

/** What hides what is worked out on a square of this many pixels a side. */
const VIEW_SIDE = 512;

/** This much further off than what is in front of it, a vertex is hidden. */
const HIDDEN = 0.035;

/** A face turned further from the camera than this has the photo smeared along it. */
const MIN_FACING = 0.2;
const FULL_FACING = 0.45;

/** The photo is trusted from this many pixels inside the outline. */
const RIM = 2;

/** Passes of evening out the normals: the surface has dents the object has not. */
const SMOOTHING = 3;

export type SculptSkin = {
    /** The photo with its backdrop painted over. */
    readonly surface: PhotoPixels;
    readonly object: Uint8Array;
    readonly frame: SculptFrame;
    readonly camera: SculptCamera;
};

type Skinned = { readonly mesh: Mesh; readonly picture: PhotoPixels };

export function skinSculpture(net: SculptedNet, skin: SculptSkin, name: string): Skinned {
    const { positions, quads } = net;
    const count = positions.length / 3;
    const normals = normalsOf(net);
    const places = new Float32Array(count * 2);

    for (let vertex = 0; vertex < count; vertex += 1) {
        const [x, y] = intoFrame(skin.camera, ...pointAt(positions, vertex));

        places.set([x, y], vertex * 2);
    }

    const shares = photoShares(net, normals, places, skin);
    const photoAt = photoReader(skin);
    const colors = matchColours(net.colors, shares, places, photoAt);
    const isPhoto = (face: number) =>
        [0, 1, 2, 3].every((corner) => shares[quads[face * 4 + corner]] === 1);
    const faces = Array.from({ length: quads.length / 4 }, (_, face) => face);
    const [worn, imagined] = [faces.filter(isPhoto), faces.filter((face) => !isPhoto(face))];
    const cells = layCells(imagined.length);
    const picture: PhotoPixels = {
        width: PICTURE_WIDTH,
        height: cells.height,
        data: new Uint8ClampedArray(PICTURE_WIDTH * cells.height * 4).fill(255),
    };

    for (let pixel = 0; pixel < TILE * TILE; pixel += 1) {
        const [x, y] = [pixel % TILE, Math.floor(pixel / TILE)];

        picture.data.set(photoAt((x + 0.5) / TILE, (y + 0.5) / TILE), (y * PICTURE_WIDTH + x) * 4);
    }

    // Vertices under the photo are shared, and those of every other face its own.
    const shared = new Int32Array(count).fill(-1);
    const sources: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const addFace = (corners: readonly number[]) => {
        const [a, b, c, d] = corners;

        indices.push(a, b, c, a, c, d);
    };

    for (const face of worn) {
        addFace(
            [0, 1, 2, 3].map((corner) => {
                const vertex = quads[face * 4 + corner];

                if (shared[vertex] < 0) {
                    shared[vertex] = sources.length;
                    sources.push(vertex);
                    uvs.push(
                        (places[vertex * 2] * TILE) / PICTURE_WIDTH,
                        (places[vertex * 2 + 1] * TILE) / cells.height,
                    );
                }

                return shared[vertex];
            }),
        );
    }

    imagined.forEach((face, index) => {
        const [left, top] = cells.at(index);
        const corners = [0, 1, 2, 3].map((corner) => quads[face * 4 + corner]);

        paintCell(picture, left, top, corners, { colors, shares, places, photoAt });
        addFace(
            corners.map((vertex, corner) => {
                const [x, y] = CELL_CORNERS[corner];

                sources.push(vertex);
                uvs.push(
                    (left + 0.5 + x * (CELL - 1)) / PICTURE_WIDTH,
                    (top + 0.5 + y * (CELL - 1)) / cells.height,
                );

                return sources.length - 1;
            }),
        );
    });

    const painted = new Uint8Array(sources.length * 3);

    sources.forEach((vertex, index) => {
        const own = pointAt(colors, vertex);
        const seen = photoAt(places[vertex * 2], places[vertex * 2 + 1]);

        painted.set(
            own.map((value, channel) => mix(value, seen[channel], shares[vertex])),
            index * 3,
        );
    });

    const mesh = {
        positions: Float32Array.from(sources.flatMap((vertex) => pointAt(positions, vertex))),
        normals: Float32Array.from(sources.flatMap((vertex) => pointAt(normals, vertex))),
        colors: painted,
        indices: Uint32Array.from(indices),
        uvs: Float32Array.from(uvs),
    };

    return {
        mesh: {
            ...mesh,
            groups: [
                {
                    name,
                    shape: "sculpted",
                    mirrored: false,
                    interior: false,
                    color: middleColour(painted),
                    firstVertex: 0,
                    vertexCount: sources.length,
                    firstIndex: 0,
                    indexCount: indices.length,
                },
            ],
        },
        picture,
    };
}

function pointAt(values: Float32Array | Uint8Array, index: number): [number, number, number] {
    return [values[index * 3], values[index * 3 + 1], values[index * 3 + 2]];
}

function mix(from: number, to: number, share: number): number {
    return from + (to - from) * share;
}

/** Unit normals, evened out along the surface. */
function normalsOf({ positions, quads }: SculptedNet): Float32Array {
    let normals = new Float32Array(positions.length);

    for (let face = 0; face < quads.length; face += 4) {
        const [a, b, c, d] = [0, 1, 2, 3].map((corner) => pointAt(positions, quads[face + corner]));
        const [across, along] = [c.map((v, axis) => v - a[axis]), d.map((v, axis) => v - b[axis])];
        const normal = [0, 1, 2].map((axis) => {
            const [next, last] = [(axis + 1) % 3, (axis + 2) % 3];

            return across[next] * along[last] - across[last] * along[next];
        });

        for (let corner = 0; corner < 4; corner += 1) {
            for (let axis = 0; axis < 3; axis += 1) {
                normals[quads[face + corner] * 3 + axis] += normal[axis];
            }
        }
    }

    for (let pass = 0; pass < SMOOTHING; pass += 1) {
        const evened = Float32Array.from(normals);

        for (let face = 0; face < quads.length; face += 4) {
            for (let corner = 0; corner < 4; corner += 1) {
                const [here, next] = [quads[face + corner], quads[face + ((corner + 1) % 4)]];

                for (let axis = 0; axis < 3; axis += 1) {
                    evened[here * 3 + axis] += normals[next * 3 + axis] / 2;
                }
            }
        }

        normals = evened;
    }

    for (let index = 0; index < normals.length; index += 3) {
        const length = Math.hypot(normals[index], normals[index + 1], normals[index + 2]) || 1;

        for (let axis = 0; axis < 3; axis += 1) {
            normals[index + axis] /= length;
        }
    }

    return normals;
}

/** How much of each vertex's colour is the photo's: 1 where it was seen plainly, 0 where not. */
function photoShares(
    net: SculptedNet,
    normals: Float32Array,
    places: Float32Array,
    { object, surface, frame, camera }: SculptSkin,
): Float32Array {
    const nearest = new Float32Array(VIEW_SIDE * VIEW_SIDE).fill(Infinity);

    drawNet(net, camera, VIEW_SIDE, (place, away) => {
        nearest[place] = Math.min(nearest[place], away);
    });

    const inside = depthInside(object, surface.width);

    return Float32Array.from({ length: net.positions.length / 3 }, (_, vertex) => {
        const [x, y, z] = pointAt(net.positions, vertex);
        const [acrossFrame, downFrame] = [places[vertex * 2], places[vertex * 2 + 1]];
        const column = Math.floor(frame.left + acrossFrame * frame.side);
        const row = Math.floor(frame.top + downFrame * frame.side);

        if (column < 0 || row < 0 || column >= surface.width || row >= surface.height) {
            return 0;
        }

        const toCamera = [-camera.right - x, -camera.up - y, camera.distance - z];
        const away = toCamera[2];
        const facing =
            pointAt(normals, vertex).reduce((sum, value, axis) => sum + value * toCamera[axis], 0) /
            Math.hypot(...toCamera);
        const depth = inside[row * surface.width + column];

        if (away > frontAt(nearest, acrossFrame, downFrame) + HIDDEN) {
            return 0;
        }

        return (
            clampShare((facing - MIN_FACING) / (FULL_FACING - MIN_FACING)) * clampShare(depth / RIM)
        );
    });
}

/** The nearest thing within a pixel of a place in the frame. */
function frontAt(nearest: Float32Array, across: number, down: number): number {
    const [column, row] = [Math.floor(across * VIEW_SIDE), Math.floor(down * VIEW_SIDE)];
    let front = Infinity;

    for (let y = Math.max(0, row - 1); y <= Math.min(VIEW_SIDE - 1, row + 1); y += 1) {
        for (let x = Math.max(0, column - 1); x <= Math.min(VIEW_SIDE - 1, column + 1); x += 1) {
            front = Math.min(front, nearest[y * VIEW_SIDE + x]);
        }
    }

    return front;
}

function clampShare(value: number): number {
    return Math.min(1, Math.max(0, value));
}

type PhotoAt = (across: number, down: number) => Vector3;

/** The photo's colour at a place in the frame, between pixels. */
function photoReader({ surface: { width, height, data }, frame }: SculptSkin): PhotoAt {
    return (across, down) => {
        const x = Math.min(width - 1, Math.max(0, frame.left + across * frame.side - 0.5));
        const y = Math.min(height - 1, Math.max(0, frame.top + down * frame.side - 0.5));
        const [left, top] = [Math.floor(x), Math.floor(y)];
        const [right, bottom] = [Math.min(width - 1, left + 1), Math.min(height - 1, top + 1)];
        const channel = (index: number) => {
            const at = (column: number, row: number) => data[(row * width + column) * 4 + index];

            return mix(
                mix(at(left, top), at(right, top), x - left),
                mix(at(left, bottom), at(right, bottom), x - left),
                y - top,
            );
        };

        return [channel(0), channel(1), channel(2)];
    };
}

/** Compared at these shares of the way from the darkest to the lightest. */
const MARKS = [0.05, 0.25, 0.5, 0.75, 0.95] as const;

/**
 * The colours of what was not seen, brought to the lightness of what was.
 *
 * The model fills in the far side paler or darker than the near one: the back of a black
 * tank was grey. A thing is usually as light behind as in front, so the unseen colours
 * are spread over the same range as the photo's, keeping their order and their hue.
 */
function matchColours(
    colors: Uint8Array,
    shares: Float32Array,
    places: Float32Array,
    photoAt: PhotoAt,
): Uint8Array {
    const lightness = (color: readonly number[]) =>
        color[0] * 0.299 + color[1] * 0.587 + color[2] * 0.114;
    const [seen, unseen]: [number[], number[]] = [[], []];

    shares.forEach((share, vertex) => {
        if (share === 1) {
            seen.push(lightness(photoAt(places[vertex * 2], places[vertex * 2 + 1])));
        } else if (share === 0) {
            unseen.push(lightness(pointAt(colors, vertex)));
        }
    });

    if (seen.length === 0 || unseen.length === 0) {
        return colors;
    }

    const [to, from] = [seen, unseen].map((values) => {
        const sorted = values.toSorted((a, b) => a - b);

        return MARKS.map((mark) => sorted[Math.floor((sorted.length - 1) * mark)]);
    });
    const matched = new Uint8Array(colors.length);

    for (let vertex = 0; vertex < colors.length / 3; vertex += 1) {
        const color = pointAt(colors, vertex);
        const now = lightness(color);
        const wanted = between(now, from, to);
        const gain = wanted / Math.max(1, now);

        matched.set(
            color.map((value) => Math.min(255, value * gain)),
            vertex * 3,
        );
    }

    return matched;
}

/** `value` carried from one scale to another along the marks they share. */
function between(value: number, from: readonly number[], to: readonly number[]): number {
    const above = from.findIndex((mark) => mark >= value);

    if (above === 0) {
        return to[0] * (value / Math.max(1, from[0]));
    }

    if (above < 0) {
        return to[to.length - 1] + value - from[from.length - 1];
    }

    const [low, high] = [from[above - 1], from[above]];

    return mix(to[above - 1], to[above], (value - low) / Math.max(1e-6, high - low));
}

/** Where a cell's four vertices are in it, going round. */
const CELL_CORNERS = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
] as const;

/** Rows of cells: beside the photo as far as it goes down, and then right across. */
function layCells(count: number): {
    readonly height: number;
    readonly at: (index: number) => readonly [left: number, top: number];
} {
    const beside = Math.floor((PICTURE_WIDTH - TILE) / CELL);
    const besideCount = beside * Math.floor(TILE / CELL);
    const across = Math.floor(PICTURE_WIDTH / CELL);

    return {
        height: TILE + Math.ceil(Math.max(0, count - besideCount) / across) * CELL,
        at: (index) =>
            index < besideCount
                ? [TILE + (index % beside) * CELL, Math.floor(index / beside) * CELL]
                : [
                      ((index - besideCount) % across) * CELL,
                      TILE + Math.floor((index - besideCount) / across) * CELL,
                  ],
    };
}

/** One face's square: its corners' colours run together, and the photo as far as it reaches. */
function paintCell(
    { width, data }: PhotoPixels,
    left: number,
    top: number,
    corners: readonly number[],
    paint: {
        readonly colors: Uint8Array;
        readonly shares: Float32Array;
        readonly places: Float32Array;
        readonly photoAt: PhotoAt;
    },
): void {
    const { colors, shares, places, photoAt } = paint;
    const isSeen = corners.some((vertex) => shares[vertex] > 0);

    for (let pixel = 0; pixel < CELL * CELL; pixel += 1) {
        const [x, y] = [(pixel % CELL) / (CELL - 1), Math.floor(pixel / CELL) / (CELL - 1)];
        const weights = [(1 - x) * (1 - y), x * (1 - y), x * y, (1 - x) * y];
        const blend = (valueOf: (vertex: number) => number) =>
            weights.reduce((sum, weight, corner) => sum + weight * valueOf(corners[corner]), 0);
        const own = [0, 1, 2].map((channel) => blend((vertex) => colors[vertex * 3 + channel]));
        const share = isSeen ? blend((vertex) => shares[vertex]) : 0;
        const seen =
            share > 0
                ? photoAt(
                      blend((vertex) => places[vertex * 2]),
                      blend((vertex) => places[vertex * 2 + 1]),
                  )
                : own;

        data.set(
            own.map((value, channel) => mix(value, seen[channel], share)),
            ((top + Math.floor(pixel / CELL)) * width + left + (pixel % CELL)) * 4,
        );
    }
}

function middleColour(colors: Uint8Array): Vector3 {
    const middle = (channel: number) =>
        colors.filter((_, index) => index % 3 === channel).toSorted()[
            Math.floor(colors.length / 6)
        ];

    return [middle(0), middle(1), middle(2)];
}
