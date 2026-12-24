import type {
    Mesh,
    MeshDetail,
    MeshGroup,
    MeshStats,
    ObjectPart,
    ObjectSpec,
    PartAxis,
    PartShape,
    Vector3,
} from "../types";
import { cutSolid } from "./cut-solid";
import { computeNormals } from "./normals";
import {
    buildPrimitive,
    normaliseProfile,
    radiusAt,
    torusTube,
    type HalfExtents,
    type Patch,
} from "./primitives";

/**
 * The model's description, built into one mesh at the object's real size.
 *
 * Millimetres out, centimetres in: the model judges sizes in the unit people
 * use for objects on a desk, and every writer here speaks millimetres. The
 * result stands on y = 0 and is centred on x = z = 0 whatever the model said,
 * because a model that put the base at y = 3 or the middle at x = 12 still
 * meant an object standing on the ground in front of the camera.
 *
 * Parts are **not** unioned. They overlap, as blocked-out props do, and every
 * one of them is closed on its own — which is what a slicer, a game engine and
 * Blender all accept. A boolean union would be a geometry kernel, and the
 * article says plainly what overlapping shells mean for a print.
 */

export const CENTIMETRES_TO_MILLIMETRES = 10;

/**
 * A mirrored part on the centre line would land on itself and double every
 * triangle. Closer to x = 0 than this share of its own width counts as "on the
 * line", and the copy is dropped.
 */
const CENTRE_LINE_SHARE = 0.25;

/**
 * The model sometimes describes both sides of a pair *and* marks one mirrored.
 * A copy that lands within this share of its own extent, on every axis, of a
 * part of the same shape and about the same size is that duplicate, and is
 * dropped. The slack is for thin parts, whose own width is less than the
 * model's error in placing them.
 */
const DUPLICATE_SHARE = 0.3;
const DUPLICATE_SLACK = 0.1;

type PlacedPart = {
    readonly part: ObjectPart;
    readonly mirrored: boolean;
    /** A ring attached to a body: the half to build, as an angle in its own frame. */
    readonly half: number | null;
};

/** A part as the assembler will build it: possibly moved, and possibly halved. */
type AttachedPart = {
    readonly part: ObjectPart;
    readonly half: number | null;
};

/**
 * The part's own frame has its long axis on +y. These turn it onto the axis
 * the model named — proper rotations, so the winding survives — and say which
 * world extent becomes which local half-extent.
 */
function localExtents(size: Vector3, axis: PartAxis): HalfExtents {
    const [x, y, z] = size;

    switch (axis) {
        case "y":
            return { hx: x / 2, hy: y / 2, hz: z / 2 };
        case "x":
            // Local y → world x, local x → world −y.
            return { hx: y / 2, hy: x / 2, hz: z / 2 };
        case "z":
            // Local y → world z, local z → world −y.
            return { hx: x / 2, hy: z / 2, hz: y / 2 };
    }
}

function orient(x: number, y: number, z: number, axis: PartAxis): [number, number, number] {
    switch (axis) {
        case "y":
            return [x, y, z];
        case "x":
            return [y, -x, z];
        case "z":
            return [x, -z, y];
    }
}

/** `orient` undone: a world direction in the part's own frame. */
function toLocal(x: number, y: number, z: number, axis: PartAxis): [number, number, number] {
    switch (axis) {
        case "y":
            return [x, y, z];
        case "x":
            return [-y, x, z];
        case "z":
            return [x, z, -y];
    }
}

/** Degrees about x, then y, then z — the order the prompt promises. */
export function tiltMatrix(tilt: Vector3): number[] {
    const [ax, ay, az] = tilt.map((degrees) => (degrees * Math.PI) / 180);
    const [cx, sx, cy, sy, cz, sz] = [
        Math.cos(ax),
        Math.sin(ax),
        Math.cos(ay),
        Math.sin(ay),
        Math.cos(az),
        Math.sin(az),
    ];

    // Rz · Ry · Rx, row-major.
    return [
        cz * cy,
        cz * sy * sx - sz * cx,
        cz * sy * cx + sz * sx,
        sz * cy,
        sz * sy * sx + cz * cx,
        sz * sy * cx - cz * sx,
        -sy,
        cy * sx,
        cy * cx,
    ];
}

/** How close to the body's surface a ring sits: half its tube, buried in the wall. */
const RING_BURY_SHARE = 0.5;

/**
 * How far a body reaches from its own axis toward a horizontal direction, at a
 * height — the surface a side handle has to meet. `null` when the height is
 * outside the body, or the body is tilted and its axis is no longer upright.
 */
function bodyReach(body: ObjectPart, height: number, ux: number, uz: number): number | null {
    const [hx, hy, hz] = body.size.map((value) => value / 2);
    const local = height - body.position[1];

    if (body.axis !== "y" || body.tilt.some((degrees) => degrees !== 0) || Math.abs(local) > hy) {
        return null;
    }

    const along = (local + hy) / (2 * hy);
    const ellipse = 1 / Math.hypot(ux / hx, uz / hz);

    switch (body.shape) {
        case "box":
        case "rounded_box":
        case "cushion":
            return Math.min(
                Math.abs(ux) > 1e-9 ? hx / Math.abs(ux) : Infinity,
                Math.abs(uz) > 1e-9 ? hz / Math.abs(uz) : Infinity,
            );
        case "cylinder":
            return ellipse * (1 + (body.taper - 1) * along);
        case "cone":
            return ellipse * (1 - along);
        case "lathe":
            return ellipse * radiusAt(normaliseProfile(body.profile, hy), local);
        case "sphere":
            return ellipse * Math.sqrt(Math.max(0, 1 - (local / hy) ** 2));
        case "capsule":
        case "torus":
            return ellipse;
    }
}

/** The biggest upright solid a ring's centre is level with: what it is a handle *of*. */
function findBody(ring: ObjectPart, parts: readonly ObjectPart[]): ObjectPart | null {
    let best: ObjectPart | null = null;
    let bestVolume = 0;

    for (const candidate of parts) {
        if (candidate === ring || candidate.shape === "torus" || candidate.axis !== "y") {
            continue;
        }

        const reach = candidate.size[1] / 2;
        const volume = candidate.size[0] * candidate.size[1] * candidate.size[2];

        if (Math.abs(ring.position[1] - candidate.position[1]) <= reach && volume > bestVolume) {
            best = candidate;
            bestVolume = volume;
        }
    }

    return best;
}

/**
 * A ring's box once its hole faces across the direction to the body.
 *
 * Usually the box turns with the axis. But the model gets the box right more
 * often than the axis: a mug handle came back 6 out, 8 tall and 2 deep — a
 * handle's own box — with the axis named wrongly, and turning that made a
 * handle 6 deep that barely left the wall. So a box that is already thinner
 * across than outward is kept as it is.
 */
function turnedSize([sx, sy, sz]: Vector3, axis: PartAxis, sideways: "x" | "z"): Vector3 {
    if (axis === "y") {
        return sideways === "x" ? [sx, sz, sy] : [sy, sx, sz];
    }

    const alreadyTurned = sideways === "x" ? sx > sz : sz > sx;

    return alreadyTurned ? [sx, sy, sz] : [sz, sy, sx];
}

/**
 * Turns a ring beside a body into a handle on it.
 *
 * The model describes a mug handle as a whole ring and centres it roughly on
 * the body's edge. Built as given, the inner half pokes into a hollow cup and
 * the ring floats wherever the model's estimate of the radius put it. So a ring
 * level with a body and off its axis is moved until its centre sits just inside
 * the body's surface at that height, and only the half facing away is built —
 * a C whose two cut ends are buried in the wall.
 *
 * And a ring whose hole faces the body — axis pointing at it, which reads as a
 * coin glued to the side — is turned a quarter so its hole faces sideways, as
 * every handle's does. The model did exactly that on a live run.
 */
function attachRing(ring: ObjectPart, parts: readonly ObjectPart[]): AttachedPart {
    const body = findBody(ring, parts);

    if (ring.shape !== "torus" || body === null) {
        return { part: ring, half: null };
    }

    const dx = ring.position[0] - body.position[0];
    const dz = ring.position[2] - body.position[2];
    const distance = Math.hypot(dx, dz);

    // Through the middle of the body rather than beside it: not a side handle.
    if (distance < (0.3 * Math.min(body.size[0], body.size[2])) / 2) {
        return { part: ring, half: null };
    }

    const ux = dx / distance;
    const uz = dz / distance;
    const sideways = Math.abs(ux) >= Math.abs(uz) ? "x" : "z";
    // The hole must face across the direction to the body, not along it.
    let part = ring;

    if (ring.axis === sideways || ring.axis === "y") {
        const [sx, sy, sz] = ring.size;
        const axis: PartAxis = sideways === "x" ? "z" : "x";

        part = {
            ...ring,
            axis,
            size: turnedSize([sx, sy, sz], ring.axis, sideways),
            tilt: [0, 0, 0],
        };
    }

    const extents = localExtents(part.size, part.axis);
    const tube = torusTube(extents);
    // The half ring's two cut ends sit above and below its centre, where a
    // tapering body may be narrower than at the middle. The surface is taken
    // where the body is narrowest across that span, so neither end is left
    // standing proud of it — a live run on a cup that narrows toward its foot
    // did exactly that.
    const endReach = (part.size[1] / 2 - tube) * 0.95;
    const reaches = [-endReach, 0, endReach].map((dy) =>
        bodyReach(body, part.position[1] + dy, ux, uz),
    );

    if (reaches.some((reach) => reach === null)) {
        return { part: ring, half: null };
    }

    const reach = Math.min(...reaches.map((value) => value ?? 0));
    const offset = reach - tube * RING_BURY_SHARE;
    const [lx, , lz] = toLocal(ux, 0, uz, part.axis);

    return {
        part: {
            ...part,
            position: [
                body.position[0] + ux * offset,
                part.position[1],
                body.position[2] + uz * offset,
            ],
        },
        half: Math.atan2(lx, lz),
    };
}

/**
 * Compared axis by axis and by size, not by distance alone. Measured against its
 * longest side, a stool's leg reached far enough to call the rung beside it a
 * copy, and the stool was built with two legs missing.
 */
function isDuplicateOfExisting(copy: ObjectPart, parts: readonly ObjectPart[]): boolean {
    const [x, y, z] = copy.position;
    const slack = Math.max(...copy.size) * DUPLICATE_SLACK;

    return parts.some((other) => {
        if (other === copy || other.shape !== copy.shape) {
            return false;
        }

        const offsets = [other.position[0] + x, other.position[1] - y, other.position[2] - z];

        return copy.size.every((extent, axis) => {
            const ratio = other.size[axis] / extent;

            return (
                Math.abs(offsets[axis]) <= Math.max(extent * DUPLICATE_SHARE, slack) &&
                ratio >= 0.5 &&
                ratio <= 2
            );
        });
    });
}

function onCentreLine(part: ObjectPart): boolean {
    return Math.abs(part.position[0]) < part.size[0] * CENTRE_LINE_SHARE;
}

/**
 * Moves a pair of wheels off the centre line and out to the sides.
 *
 * Asked for the +x wheel of a truck, the model wrote `mirror: true` and x = 0 on all
 * six live runs: one wheel, hidden under the middle. A wheel whose axle runs
 * left to right and which is one of a pair has only one place to be — the side
 * of the body above it — so it is put there. Anything else marked mirrored on the
 * centre line is a single part marked wrongly, and stays where it is.
 */
export function spreadWheels(part: ObjectPart, parts: readonly ObjectPart[]): ObjectPart {
    const isWheel =
        (part.shape === "cylinder" || part.shape === "torus") &&
        part.axis === "x" &&
        part.size[0] < Math.min(part.size[1], part.size[2]);

    if (!isWheel || !part.mirror || !onCentreLine(part)) {
        return part;
    }

    const [, y, z] = part.position;
    const reaches = parts
        .filter(
            (other) =>
                !other.mirror &&
                other.size[0] > part.size[0] * 2 &&
                Math.abs(other.position[2] - z) <= other.size[2] / 2 &&
                Math.abs(other.position[1] - y) <= (other.size[1] + part.size[1]) / 2,
        )
        .map((other) => Math.abs(other.position[0]) + other.size[0] / 2);

    return reaches.length === 0 ? part : { ...part, position: [Math.max(...reaches), y, z] };
}

/** A round body this many times a tube's volume is what the tube sticks out of. */
const SPOUT_BODY_RATIO = 8;

/**
 * Turns a tube lying along a round body's side until it points out of it.
 *
 * A teapot's spout came back beside the body on x with its axis along z, on four
 * runs of six — a pipe glued on sideways. It is the mistake `attachRing`
 * corrects for handles, in a shape with no ring. Only a tube longer than it is
 * thick, against a much larger round body: a wheel is a disc, and a cart is a box.
 */
export function pointOutward(part: ObjectPart, parts: readonly ObjectPart[]): ObjectPart {
    const isTube = part.shape === "cylinder" || part.shape === "cone" || part.shape === "capsule";

    if (!isTube || part.axis === "y" || part.tilt.some((degrees) => degrees !== 0)) {
        return part;
    }

    const [sx, sy, sz] = part.size;
    const [length, across] = part.axis === "x" ? [sx, sz] : [sz, sx];
    const body = findBody(part, parts);

    if (
        body === null ||
        length <= Math.max(across, sy) ||
        !["cylinder", "lathe", "sphere"].includes(body.shape) ||
        body.size[0] * body.size[1] * body.size[2] < sx * sy * sz * SPOUT_BODY_RATIO
    ) {
        return part;
    }

    const dx = Math.abs(part.position[0] - body.position[0]);
    const dz = Math.abs(part.position[2] - body.position[2]);
    const [beside, lengthways, reach] =
        part.axis === "x" ? [dz, dx, body.size[2] / 2] : [dx, dz, body.size[0] / 2];

    // Out at the side, and level with the body's middle the way it now runs.
    return beside >= reach * 0.6 && lengthways <= beside * 0.6
        ? { ...part, axis: part.axis === "x" ? "z" : "x", size: [sz, sy, sx] }
        : part;
}

/**
 * Every part — rings attached to the body they belong to, spouts pointed out of
 * it, wheels put at the sides — plus a mirrored copy of each one that asked for
 * it and needs it. Parts that were measured in the photo are where they belong, and
 * get only the copies.
 */
export function placeParts(source: readonly ObjectPart[], measured = false): PlacedPart[] {
    if (measured) {
        return source.flatMap((part) =>
            [false, ...(part.mirror ? [true] : [])].map((mirrored) => ({
                part,
                mirrored,
                half: null,
            })),
        );
    }

    const parts = source.map((part) => pointOutward(spreadWheels(part, source), source));
    const attached = parts.map((part) => attachRing(part, parts));
    const moved = attached.map((entry) => entry.part);
    const placed: PlacedPart[] = [];

    for (const { part, half } of attached) {
        placed.push({ part, mirrored: false, half });

        if (part.mirror && !onCentreLine(part) && !isDuplicateOfExisting(part, moved)) {
            placed.push({ part, mirrored: true, half });
        }
    }

    return placed;
}

type BuiltPart = {
    readonly name: string;
    readonly shape: PartShape | "cut";
    readonly mirrored: boolean;
    readonly interior: boolean;
    readonly color: Vector3;
    readonly patches: Patch[];
};

function sameColor(a: Vector3, b: Vector3): boolean {
    return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

/** A part along its outline in the photo, or `null` for one that has none or cannot be cut. */
function buildCut({ outline, size, taper }: ObjectPart, detail: MeshDetail): Patch[] | null {
    if (outline === undefined) {
        return null;
    }

    // As deep as the part is along the one axis the photo looks down.
    const facing = [0, 1, 2].find(
        (axis) => Math.abs(outline.across[axis]) + Math.abs(outline.up[axis]) < 0.5,
    );

    return cutSolid(outline, size[facing ?? 2], taper, detail);
}

/**
 * One part, in world centimetres, mirrored if it is the copy — and split in
 * two when it is a vessel whose inside is a different colour from its outside,
 * so each half carries one colour into the file.
 */
function buildPart({ part, mirrored, half }: PlacedPart, detail: MeshDetail): BuiltPart[] {
    const cut = buildCut(part, detail);
    const patches =
        cut ??
        buildPrimitive({
            shape: part.shape,
            extents: localExtents(part.size, part.axis),
            taper: part.taper,
            profile: part.profile,
            hollow: part.hollow,
            half,
            detail,
        });
    const axis = cut === null ? part.axis : "y";
    const matrix = tiltMatrix(part.tilt);
    const [px, py, pz] = part.position;

    const placed = patches.map((patch) => {
        const positions: number[] = [];

        for (let offset = 0; offset < patch.positions.length; offset += 3) {
            const [x, y, z] = orient(
                patch.positions[offset],
                patch.positions[offset + 1],
                patch.positions[offset + 2],
                axis,
            );
            const tx = matrix[0] * x + matrix[1] * y + matrix[2] * z + px;
            const ty = matrix[3] * x + matrix[4] * y + matrix[5] * z + py;
            const tz = matrix[6] * x + matrix[7] * y + matrix[8] * z + pz;

            positions.push(mirrored ? -tx : tx, ty, tz);
        }

        // A reflection turns every triangle inside out; reversing each one's
        // corner order turns it back.
        const indices = mirrored
            ? patch.indices.map((_, index, all) => all[index - (index % 3) + [0, 2, 1][index % 3]])
            : patch.indices;

        return { positions, indices, inner: patch.inner };
    });

    const base = {
        name: part.name,
        shape: cut === null ? part.shape : ("cut" as const),
        mirrored,
    };
    const inside = placed.filter((patch) => patch.inner === true);

    if (inside.length === 0 || sameColor(part.color, part.innerColor)) {
        return [{ ...base, interior: false, color: part.color, patches: placed }];
    }

    return [
        {
            ...base,
            interior: false,
            color: part.color,
            patches: placed.filter((patch) => patch.inner !== true),
        },
        { ...base, interior: true, color: part.innerColor, patches: inside },
    ];
}

export type BuiltObject = {
    readonly mesh: Mesh;
    readonly stats: MeshStats;
    /** Centimetres added to the parts' own coordinates to ground and centre them. */
    readonly shift: Vector3;
};

/**
 * Builds the whole object, grounded and centred, at the real size the parts
 * describe.
 *
 * Returns `null` only when nothing at all could be built — every part
 * degenerate — which `parseObjectSpec` already makes all but impossible.
 */
export function buildObjectMesh(spec: ObjectSpec, detail: MeshDetail): BuiltObject | null {
    const built = placeParts(spec.parts, spec.measured)
        .flatMap((placed) => buildPart(placed, detail))
        .filter((part) => part.patches.some((patch) => patch.indices.length > 0));

    if (built.length === 0) {
        return null;
    }

    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    let vertexCount = 0;
    let indexCount = 0;

    for (const part of built) {
        for (const patch of part.patches) {
            vertexCount += patch.positions.length / 3;
            indexCount += patch.indices.length;

            for (let offset = 0; offset < patch.positions.length; offset += 3) {
                for (let axis = 0; axis < 3; axis += 1) {
                    min[axis] = Math.min(min[axis], patch.positions[offset + axis]);
                    max[axis] = Math.max(max[axis], patch.positions[offset + axis]);
                }
            }
        }
    }

    // Grounded on the lowest point and centred across the footprint.
    const shift: Vector3 = [-(min[0] + max[0]) / 2, -min[1], -(min[2] + max[2]) / 2];
    const positions = new Float32Array(vertexCount * 3);
    const normals = new Float32Array(vertexCount * 3);
    const colors = new Uint8Array(vertexCount * 3);
    const indices = new Uint32Array(indexCount);
    const groups: MeshGroup[] = [];
    let vertexCursor = 0;
    let indexCursor = 0;

    for (const part of built) {
        const firstVertex = vertexCursor;
        const firstIndex = indexCursor;

        for (const patch of part.patches) {
            const local = new Float32Array(patch.positions.length);

            for (let offset = 0; offset < patch.positions.length; offset += 1) {
                local[offset] =
                    (patch.positions[offset] + shift[offset % 3]) * CENTIMETRES_TO_MILLIMETRES;
            }

            const patchNormals = computeNormals(local, Uint32Array.from(patch.indices));

            positions.set(local, vertexCursor * 3);
            normals.set(patchNormals, vertexCursor * 3);

            for (let vertex = 0; vertex < local.length / 3; vertex += 1) {
                colors.set(part.color, (vertexCursor + vertex) * 3);
            }

            for (const index of patch.indices) {
                indices[indexCursor] = index + vertexCursor;
                indexCursor += 1;
            }

            vertexCursor += local.length / 3;
        }

        groups.push({
            name: part.name,
            shape: part.shape,
            mirrored: part.mirrored,
            interior: part.interior,
            color: part.color,
            firstVertex,
            vertexCount: vertexCursor - firstVertex,
            firstIndex,
            indexCount: indexCursor - firstIndex,
        });
    }

    return {
        mesh: { positions, normals, colors, indices, groups },
        stats: { vertices: vertexCount, triangles: indexCount / 3, parts: groups.length },
        shift,
    };
}

/** Top of the model in millimetres — the height it was built at. */
export function meshHeight(mesh: Mesh): number {
    let top = 0;

    for (let offset = 1; offset < mesh.positions.length; offset += 3) {
        top = Math.max(top, mesh.positions[offset]);
    }

    return top;
}

/**
 * The same mesh at another height. Uniform, so the proportions the model
 * judged survive and the normals are still right as they are.
 */
export function scaleMesh(mesh: Mesh, height: number): Mesh {
    const current = meshHeight(mesh);

    if (current <= 0) {
        return mesh;
    }

    const factor = height / current;

    return { ...mesh, positions: mesh.positions.map((value) => value * factor) };
}
