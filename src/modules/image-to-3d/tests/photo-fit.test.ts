import { describe, expect, test } from "bun:test";

import { placeBar, type Bar, type ReadPiece } from "@/modules/image-to-3d/domain/bars";
import { projectPoint, type PhotoCamera } from "@/modules/image-to-3d/domain/camera";
import { OUTLINE_DIRECTIONS, outlineDirection } from "@/modules/image-to-3d/domain/cut-out";
import {
    fitToPhoto,
    NO_MARKS,
    type PhotoBox,
    type PhotoMarks,
} from "@/modules/image-to-3d/domain/photo-fit";
import type { ObjectPart, Vector3 } from "@/modules/image-to-3d/types";

import { part } from "./specs";

/**
 * A chair whose true size is known, photographed by a camera whose place is
 * known, then described wrongly the way the model does. The fit is right when it
 * gets the true proportions back from where the parts were in the picture.
 */

const CAMERA: PhotoCamera = {
    yaw: 0.5,
    pitch: 0.25,
    nearness: 0.004,
    scale: 8,
    x: 500,
    y: 500,
    pivot: 45,
};

function post(name: string, bar: Bar, mirror = false): ReadPiece {
    const placed = placeBar(bar);

    if (placed === null) {
        throw new Error("placed nothing");
    }

    return { bar, part: part({ ...placed, name, mirror }) };
}

function slab(name: string, size: Vector3, position: Vector3): ReadPiece {
    return { bar: null, part: part({ name, size, position }) };
}

type Shape = {
    readonly width: number;
    readonly depth: number;
    readonly seat: number;
    readonly top: number;
};

function chair({ width, depth, seat, top }: Shape): ReadPiece[] {
    const [x, z] = [width / 2 - 2, depth / 2 - 2];
    const wood = { width: 4, thickness: 4 };

    return [
        slab("seat", [width, 4, depth], [0, seat, 0]),
        post("front legs", { from: [x, 0, z], to: [x, seat - 2, z], ...wood }, true),
        post("back legs", { from: [x, 0, -z], to: [x, seat - 2, -z], ...wood }, true),
        slab("backrest", [width, top - seat - 2, 4], [0, (top + seat + 2) / 2, -z]),
    ];
}

function corners({ size, position }: ObjectPart, side: 1 | -1): Vector3[] {
    return [-1, 1].flatMap((x) =>
        [-1, 1].flatMap((y) =>
            [-1, 1].map((z): Vector3 => [
                side * (position[0] + (x * size[0]) / 2),
                position[1] + (y * size[1]) / 2,
                position[2] + (z * size[2]) / 2,
            ]),
        ),
    );
}

function sides({ part: { mirror } }: ReadPiece): readonly (1 | -1)[] {
    return mirror ? [1, -1] : [1];
}

/** What a model that sees perfectly would mark. */
function photograph(pieces: readonly ReadPiece[]): PhotoMarks {
    const boxes = pieces.flatMap((piece, index) =>
        sides(piece).map((side): PhotoBox => {
            const seen = corners(piece.part, side).map((corner) => projectPoint(CAMERA, corner));
            const [across, down] = [0, 1].map((axis) => seen.map((point) => point[axis]));

            return {
                pieces: [index],
                left: Math.min(...across),
                right: Math.max(...across),
                top: Math.min(...down),
                bottom: Math.max(...down),
            };
        }),
    );
    const lines = pieces.flatMap(({ bar, part: { mirror } }, index) =>
        bar === null
            ? []
            : (mirror ? [1, -1] : [1]).map((side) => {
                  const [bottom, top] = [bar.from, bar.to].map(([x, y, z]) =>
                      projectPoint(CAMERA, [side * x, y, z]),
                  );

                  return {
                      pieces: [index],
                      bottom: [bottom[0], bottom[1]] as const,
                      top: [top[0], top[1]] as const,
                  };
              }),
    );

    return { boxes, lines };
}

function outlineOf(pieces: readonly ReadPiece[]): number[] {
    const seen = pieces.flatMap((piece) =>
        sides(piece).flatMap((side) =>
            corners(piece.part, side).map((corner) => projectPoint(CAMERA, corner)),
        ),
    );

    return Array.from({ length: OUTLINE_DIRECTIONS }, (_, index) => {
        const [x, y] = outlineDirection(index);

        return Math.max(...seen.map(([across, down]) => across * x + down * y));
    });
}

function proportions(pieces: readonly ReadPiece[]) {
    const [seat, , , back] = pieces.map((piece) => piece.part);
    const height = back.position[1] + back.size[1] / 2;

    return {
        width: seat.size[0] / height,
        depth: seat.size[2] / height,
        seat: seat.position[1] / height,
    };
}

const TRUTH = chair({ width: 42, depth: 46, seat: 44, top: 98 });
const DESCRIBED = chair({ width: 60, depth: 40, seat: 40, top: 80 });

function expectClose(found: readonly ReadPiece[] | undefined, within: number) {
    const [ours, theirs] = [proportions(found ?? []), proportions(TRUTH)];

    expect(Math.abs(ours.width / theirs.width - 1)).toBeLessThan(within);
    expect(Math.abs(ours.depth / theirs.depth - 1)).toBeLessThan(within);
    expect(Math.abs(ours.seat / theirs.seat - 1)).toBeLessThan(within);
}

describe("projectPoint", () => {
    test("puts the pivot where the camera says, up as up and right as right", () => {
        expect(projectPoint(CAMERA, [0, 45, 0])).toEqual([500, 500, 0]);

        const front = { ...CAMERA, yaw: 0, pitch: 0 };

        expect(projectPoint(front, [10, 45, 0])[0]).toBeCloseTo(580, 6);
        expect(projectPoint(front, [0, 55, 0])[1]).toBeCloseTo(420, 6);
    });

    test("draws what is nearer larger", () => {
        const front = { ...CAMERA, yaw: 0, pitch: 0 };

        expect(projectPoint(front, [10, 45, 20])[0]).toBeGreaterThan(
            projectPoint(front, [10, 45, -20])[0],
        );
    });
});

describe("fitToPhoto", () => {
    test("gets a chair's own proportions back out of where its parts are", () => {
        const fit = fitToPhoto(DESCRIBED, photograph(TRUTH));

        expect(proportions(DESCRIBED).width / proportions(TRUTH).width).toBeGreaterThan(1.6);
        expectClose(fit?.pieces, 0.1);
        expect(fit?.error).toBeLessThan(10);
    });

    test("finds where the camera stood", () => {
        const fit = fitToPhoto(DESCRIBED, photograph(TRUTH));

        expect(Math.abs((fit?.camera.yaw ?? 9) - CAMERA.yaw)).toBeLessThan(0.12);
        expect(Math.abs((fit?.camera.pitch ?? 9) - CAMERA.pitch)).toBeLessThan(0.12);
    });

    test("does as well with the outline beside the marks", () => {
        const marks = { ...photograph(TRUTH), outline: outlineOf(TRUTH) };

        expectClose(fitToPhoto(DESCRIBED, marks)?.pieces, 0.1);
    });

    test("never detaches a leg from the seat it held up", () => {
        const fit = fitToPhoto(DESCRIBED, photograph(TRUTH));
        const [seat, front, back] = (fit?.pieces ?? []).map((piece) => piece.part);
        const under = seat.position[1] - seat.size[1] / 2;

        for (const leg of [front, back]) {
            expect(Math.abs(leg.position[1] + leg.size[1] / 2 - under)).toBeLessThan(1);
        }
    });

    test("keeps a leaning leg's top at the seat, not just its foot under it", () => {
        // The lines put the back legs' tops well behind the seat they hold up.
        const seen = photograph(TRUTH);
        const marks = {
            ...seen,
            lines: seen.lines.map((line) =>
                line.pieces[0] === 2
                    ? { ...line, top: [line.top[0] - 60, line.top[1] - 25] as const }
                    : line,
            ),
        };
        const [seat, , back] = fitToPhoto(DESCRIBED, marks)?.pieces ?? [];
        const rear = seat.part.position[2] - seat.part.size[2] / 2;
        const top = Math.min(back.bar?.from[2] ?? -99, back.bar?.to[2] ?? -99);

        expect(rear - top).toBeLessThan(4);
    });

    test("leaves the description alone when the photo says nothing", () => {
        expect(fitToPhoto(DESCRIBED, NO_MARKS)).toBeNull();
    });

    test("refuses marks that belong to some other object", () => {
        const scattered = photograph(TRUTH).boxes.map((box, index) => ({
            ...box,
            left: (index * 370) % 900,
            right: ((index * 370) % 900) + 40,
            top: (index * 530) % 900,
            bottom: ((index * 530) % 900) + 40,
        }));

        expect(fitToPhoto(DESCRIBED, { boxes: scattered, lines: [] })).toBeNull();
    });

    test("drops a plate lying on a block's face, which the photo already shows", () => {
        const block = slab("cube", [6, 6, 6], [0, 3, 0]);
        const plate = slab("front face", [5.8, 5.8, 0.2], [0, 3, 3]);
        const fit = fitToPhoto([block, plate], {
            ...NO_MARKS,
            outline: outlineOf([slab("cube", [60, 60, 60], [0, 45, 0])]),
        });

        expect(fit?.pieces.map((piece) => piece.part.name)).toEqual(["cube"]);
    });
});
