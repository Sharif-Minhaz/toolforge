import { describe, expect, test } from "bun:test";

import { placeBar, type Bar, type ReadPiece } from "@/modules/image-to-3d/domain/bars";
import { locateItems, locatePrompt } from "@/modules/image-to-3d/domain/locate-request";
import { NO_MARKS } from "@/modules/image-to-3d/domain/photo-fit";
import { parsePhotoMarks } from "@/modules/image-to-3d/validation/photo-marks";

import { part } from "./specs";

function post(name: string, bar: Pick<Bar, "from" | "to">, mirror = false): ReadPiece {
    const source = { ...bar, width: 4, thickness: 4 };
    const placed = placeBar(source);

    if (placed === null) {
        throw new Error("placed nothing");
    }

    return { bar: source, part: part({ ...placed, name, mirror }) };
}

const SEAT: ReadPiece = {
    bar: null,
    part: part({ name: "seat", size: [44, 4, 44], position: [0, 45, 0] }),
};
const FRONT_LEGS = post("front legs", { from: [20, 0, 20], to: [20, 43, 20] }, true);
const BACK_LEGS = post("back legs", { from: [20, 0, -20], to: [20, 90, -20] }, true);
const slat = (name: string, height: number) =>
    post(name, { from: [-18, height, -20], to: [18, height, -20] });

const CHAIR = [
    SEAT,
    FRONT_LEGS,
    BACK_LEGS,
    slat("top slat", 85),
    slat("middle slat", 72),
    slat("bottom slat", 60),
];

describe("locateItems", () => {
    const items = locateItems(CHAIR);

    test("asks for everything standing on the floor in one line, counted", () => {
        expect(items[0].pieces).toEqual([1, 2]);
        expect(items[0].text).toContain("4 in all");
        expect(items[0].upright).toBe(true);
    });

    test("asks for the rungs of a ladder in one line", () => {
        const ladder = items.find(({ pieces }) => pieces.includes(3));

        expect(ladder?.pieces).toEqual([3, 4, 5]);
        expect(ladder?.text).toContain("3 rails");
        expect(ladder?.upright).toBe(false);
    });

    test("asks for the front and the back rail as a pair", () => {
        const stool = [
            SEAT,
            FRONT_LEGS,
            post("front rail", { from: [-18, 15, 20], to: [18, 15, 20] }),
            post("back rail", { from: [-18, 15, -20], to: [18, 15, -20] }),
        ];

        expect(locateItems(stool).some(({ pieces }) => pieces.join() === "2,3")).toBe(true);
    });

    test("asks for every wheel in one line, counted along its side", () => {
        const wheel = (name: string, z: number): ReadPiece => ({
            bar: null,
            part: part({
                name,
                shape: "cylinder",
                axis: "x",
                size: [8, 15, 15],
                position: [20, 7.5, z],
                mirror: true,
            }),
        });
        const wheels = [40, 0, -40].map((z, index) => wheel(`road wheel ${index + 1}`, z));
        const found = locateItems([SEAT, ...wheels]).find(({ pieces }) => pieces.includes(1));

        expect(found?.pieces).toEqual([1, 2, 3]);
        expect(found?.text).toContain("every road wheel that can be seen: 3 along each side");
        expect(found?.upright).toBe(false);
    });

    test("lists every piece exactly once", () => {
        expect(items.flatMap(({ pieces }) => pieces).toSorted()).toEqual([0, 1, 2, 3, 4, 5]);
    });

    test("asks for lines only along the uprights", () => {
        const upright = items.findIndex(({ upright }) => upright) + 1;

        expect(locatePrompt("chair", items)).toContain(`only for ${upright}.`);
        expect(locatePrompt("cube", locateItems([SEAT]))).toContain("leave this empty");
    });
});

describe("parsePhotoMarks", () => {
    const items = locateItems(CHAIR);
    const read = (answer: unknown, picture = { width: 1000, height: 1000 }) =>
        parsePhotoMarks(JSON.stringify(answer), items, picture);
    const legs = { id: 1, box_2d: [500, 100, 900, 150] };

    test("reads y before x, in thousandths of the longer side", () => {
        const { boxes, lines } = read(
            { boxes: [legs], lines: [{ id: 1, bottom: [900, 120], top: [500, 140] }] },
            { width: 500, height: 1000 },
        );

        expect(boxes).toEqual([{ pieces: [1, 2], left: 50, top: 500, right: 75, bottom: 900 }]);
        expect(lines).toEqual([{ pieces: [1, 2], bottom: [60, 900], top: [70, 500] }]);
    });

    test("drops a bad mark and keeps the good ones", () => {
        const { boxes, lines } = read({
            boxes: [
                legs,
                { id: 99, box_2d: [0, 0, 10, 10] },
                { id: 1, box_2d: [900, 100, 500, 150] },
                { id: 1, box_2d: [1, 2, 3] },
                "box",
            ],
            // A line about a part no line was asked for.
            lines: [{ id: 2, bottom: [900, 120], top: [500, 140] }],
        });

        expect(boxes).toHaveLength(1);
        expect(lines).toEqual([]);
    });

    test("counts a piece marked twice once", () => {
        expect(
            read({ boxes: [legs, { id: 1, box_2d: [502, 101, 899, 151] }], lines: [] }).boxes,
        ).toHaveLength(1);
        expect(
            read({ boxes: [legs, { id: 1, box_2d: [500, 700, 900, 750] }], lines: [] }).boxes,
        ).toHaveLength(2);
    });

    test("never fails: an answer that is not one marks nothing", () => {
        for (const content of ["", "{", "null", "[]", '"no"']) {
            expect(parsePhotoMarks(content, items, { width: 10, height: 10 })).toEqual(NO_MARKS);
        }
    });
});
