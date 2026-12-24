import { describe, expect, test } from "bun:test";

import type { ObjectPieces } from "@/modules/image-to-3d/domain/bars";
import { projectPoint, type PhotoCamera } from "@/modules/image-to-3d/domain/camera";
import { cutOut } from "@/modules/image-to-3d/domain/cut-out";
import { NO_MARKS } from "@/modules/image-to-3d/domain/photo-fit";
import {
    finishModel,
    isStraightOn,
    prepareModel,
    type FinishedModel,
} from "@/modules/image-to-3d/domain/photo-model";
import { MESH_DETAILS, type Mesh, type Vector3 } from "@/modules/image-to-3d/types";
import { readObjectPieces } from "@/modules/image-to-3d/validation/object-spec";

import { signedVolume, unmatchedEdges } from "./geometry";
import { BLUE, paint, RED, WHITE, YELLOW } from "./pictures";

const SIZE = 320;
const CAMERA: PhotoCamera = {
    yaw: 0.6,
    pitch: 0.45,
    nearness: 0.02,
    scale: 70,
    x: 500,
    y: 500,
    pivot: 3,
};

/**
 * A block 9 × 6 × 4 cm: red in front, blue on its right, yellow on top. Uneven,
 * because a cube looks the same from every quarter turn and has no front to find.
 */
const FACES: readonly { colour: Vector3; corners: readonly Vector3[] }[] = [
    {
        colour: RED,
        corners: [
            [-4.5, 0, 2],
            [4.5, 0, 2],
            [4.5, 6, 2],
            [-4.5, 6, 2],
        ],
    },
    {
        colour: BLUE,
        corners: [
            [4.5, 0, 2],
            [4.5, 0, -2],
            [4.5, 6, -2],
            [4.5, 6, 2],
        ],
    },
    {
        colour: YELLOW,
        corners: [
            [-4.5, 6, 2],
            [4.5, 6, 2],
            [4.5, 6, -2],
            [-4.5, 6, -2],
        ],
    },
];

function isInside(x: number, y: number, outline: readonly (readonly number[])[]): boolean {
    const turns = outline.map(([ax, ay], index) => {
        const [bx, by] = outline[(index + 1) % outline.length];

        return (bx - ax) * (y - ay) - (by - ay) * (x - ax);
    });

    return turns.every((turn) => turn <= 0) || turns.every((turn) => turn >= 0);
}

const DRAWN = FACES.map(({ colour, corners }) => ({
    colour,
    outline: corners.map((corner) =>
        projectPoint(CAMERA, corner).map((value) => (value / 1000) * SIZE),
    ),
}));
const BLOCK_PHOTO = paint(
    SIZE,
    SIZE,
    (x, y) => DRAWN.find(({ outline }) => isInside(x + 0.5, y + 0.5, outline))?.colour ?? WHITE,
);

function described(answer: object): ObjectPieces {
    const read = readObjectPieces(JSON.stringify({ name: "thing", height_cm: 6, ...answer }));

    if (!read.ok) {
        throw new Error("the answer was not read");
    }

    return read.object;
}

const BLOCK_PART = {
    name: "block",
    shape: "box",
    size: [9, 6, 4],
    position: [0, 3, 0],
    color: "#808080",
};
const BLOCK = described({ kind: "built", parts: [BLOCK_PART] });

function make(object: ObjectPieces, outline = cutOut(BLOCK_PHOTO)): FinishedModel {
    const made = finishModel(
        prepareModel({ object, marks: NO_MARKS, photo: BLOCK_PHOTO, outline }),
        "medium",
    );

    if (made === null) {
        throw new Error("nothing was made");
    }

    return made;
}

/** The average colour of the vertices in the middle of one side of the block. */
function colourOf(mesh: Mesh, axis: number, sign: 1 | -1): number[] {
    const all = Array.from({ length: mesh.positions.length / 3 }, (_, vertex) => vertex);
    const spans = [0, 1, 2].map((along) => {
        const values = all.map((vertex) => mesh.positions[vertex * 3 + along]);

        return [Math.min(...values), Math.max(...values)];
    });
    const share = (vertex: number, along: number) =>
        (mesh.positions[vertex * 3 + along] - spans[along][0]) /
        (spans[along][1] - spans[along][0]);
    const chosen = all.filter((vertex) =>
        [0, 1, 2].every((along) =>
            along === axis
                ? Math.abs(share(vertex, along) - (sign === 1 ? 1 : 0)) < 0.01
                : Math.abs(share(vertex, along) - 0.5) < 0.35,
        ),
    );

    return [0, 1, 2].map(
        (channel) =>
            chosen.reduce((sum, vertex) => sum + mesh.colors[vertex * 3 + channel], 0) /
            chosen.length,
    );
}

function expectColour(found: readonly number[], wanted: Vector3) {
    found.forEach((value, channel) => {
        expect(Math.abs(value - wanted[channel])).toBeLessThan(25);
    });
}

describe("a built object with its photo on", () => {
    const model = make(BLOCK);

    test("shows each side the camera saw in that side's own colour", () => {
        expectColour(colourOf(model.mesh, 2, 1), RED);
        expectColour(colourOf(model.mesh, 0, 1), BLUE);
        expectColour(colourOf(model.mesh, 1, 1), YELLOW);
    });

    test("fills the sides it did not see from the ones it did, never with backdrop", () => {
        for (const colour of [colourOf(model.mesh, 0, -1), colourOf(model.mesh, 2, -1)]) {
            expect(Math.min(...colour)).toBeLessThan(120);
        }
    });

    test("opens from where the photo was taken", () => {
        expect(Math.abs((model.view?.yaw ?? 9) - CAMERA.yaw)).toBeLessThan(0.15);
    });

    test("stays one closed solid whatever the smoothness, inside its picture", () => {
        const prepared = prepareModel({
            object: BLOCK,
            marks: NO_MARKS,
            photo: BLOCK_PHOTO,
            outline: cutOut(BLOCK_PHOTO),
        });

        for (const detail of MESH_DETAILS) {
            const made = finishModel(prepared, detail);
            const uvs = made?.mesh.uvs ?? new Float32Array();

            expect(made === null ? ["nothing"] : unmatchedEdges(made.mesh)).toEqual([]);
            expect(made === null ? 0 : signedVolume(made.mesh)).toBeGreaterThan(0);
            expect(uvs.length).toBe(((made?.mesh.positions.length ?? 0) / 3) * 2);
            expect(uvs.every((value) => value >= 0 && value <= 1)).toBe(true);
        }
    });
});

describe("the other two ways", () => {
    test("moulds a grown thing from its outline, as one solid", () => {
        const { mesh, picture } = make(described({ kind: "natural", parts: [BLOCK_PART] }));

        expect(mesh.groups.map(({ shape }) => shape)).toEqual(["moulded"]);
        expect(picture).not.toBeNull();
        expect(unmatchedEdges(mesh)).toEqual([]);
    });

    test("builds the parts as described when the object cannot be cut out", () => {
        for (const kind of ["built", "natural", "figure"]) {
            const { mesh, picture, view } = make(described({ kind, parts: [BLOCK_PART] }), null);

            expect(mesh.groups.map(({ shape }) => shape)).toEqual(["box"]);
            expect(picture).toBeNull();
            expect(view).toBeNull();
        }
    });

    test("are not said to be of a photo from straight on, and nor is a corner's", () => {
        const cut = cutOut(BLOCK_PHOTO);

        for (const [kind, outline] of [
            ["built", cut],
            ["natural", cut],
            ["built", null],
        ] as const) {
            const object = described({ kind, parts: [BLOCK_PART] });
            const prepared = prepareModel({
                object,
                marks: NO_MARKS,
                photo: BLOCK_PHOTO,
                outline,
            });

            expect(isStraightOn(prepared)).toBe(false);
        }
    });

    test("takes an answer that names no kind, or an unknown one, as built", () => {
        expect(described({ parts: [BLOCK_PART] }).kind).toBe("built");
        expect(described({ kind: "vegetable", parts: [BLOCK_PART] }).kind).toBe("built");
    });
});
