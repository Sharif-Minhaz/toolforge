import { describe, expect, test } from "bun:test";
import { join } from "node:path";

import en from "@/messages/en.json";
import {
    namespacesInSlice,
    namespacesUsedByClientComponents,
} from "@/modules/tools/tests/client-message-slice";
import { gradientLine } from "../domain/backdrops";
import { DEFAULT_SCENE } from "../domain/constants";
import {
    arrowShape,
    boundsOf,
    coverRegions,
    markAt,
    markFromDrag,
    markInMiddle,
    moveMark,
    pullMark,
    removeMark,
    stepNumber,
    stepRadius,
    strokeWidth,
    thinPath,
    type MeasureText,
} from "../domain/marks";
import { planScene, safeScale, toPicture, toScene } from "../domain/scene";
import {
    ASPECTS,
    BACKDROPS,
    MARK_KINDS,
    WINDOW_FRAMES,
    type Mark,
    type SceneStyle,
} from "../types";
import { screenshotSearchParamsSchema } from "../validation/screenshot-options";

const picture = { width: 1600, height: 1000 };
const measure: MeasureText = (text, size) => text.length * size * 0.5;
const look = { id: "a", color: "#ef4444", size: "medium" } as const;
const scene = (patch: Partial<SceneStyle>): SceneStyle => ({ ...DEFAULT_SCENE, ...patch });

function make(kind: Mark["kind"], ...path: [number, number][]): Mark {
    const mark = markFromDrag(
        kind,
        path.map(([x, y]) => ({ x, y })),
        look,
        picture,
        "Label",
    );

    if (mark === null) {
        throw new Error(`nothing drawn for ${kind}`);
    }

    return mark;
}

describe("drawing a mark", () => {
    test("a drag draws an area whichever way it goes", () => {
        expect(make("box", [300, 200], [100, 50])).toMatchObject({
            x: 100,
            y: 50,
            width: 200,
            height: 150,
        });
    });

    test("a click that wobbled draws nothing, but places a label or a number", () => {
        const wobble = [
            { x: 50, y: 50 },
            { x: 51, y: 51 },
        ];

        for (const kind of MARK_KINDS) {
            const drawn = markFromDrag(kind, wobble, look, picture, "Label");
            const placed = kind === "text" || kind === "step" || kind === "pen";

            // A dot of the pen is a full stop someone meant to make.
            expect(drawn !== null).toBe(placed);
        }
    });

    test("every kind can be added without a pointer, inside what a crop shows", () => {
        const visible = { x: 400, y: 300, width: 300, height: 200 };

        for (const kind of MARK_KINDS) {
            const mark = markInMiddle(kind, look, picture, visible, "Label");

            expect(mark).not.toBeNull();

            const box = boundsOf(mark as Mark, picture, () => 0);

            expect(box.x).toBeGreaterThanOrEqual(visible.x);
            expect(box.y).toBeGreaterThanOrEqual(visible.y);
            expect(box.x + box.width).toBeLessThanOrEqual(visible.x + visible.width + 60);
        }
    });

    test("a pen line drops hand shake and keeps its ends", () => {
        const path = Array.from({ length: 101 }, (_, index) => ({ x: index, y: 0 }));
        const thin = thinPath(path, 10);

        expect(thin).toHaveLength(11);
        expect([thin[0], thin.at(-1)]).toEqual([path[0], path[100]]);
    });
});

describe("picking and changing a mark", () => {
    test("a diagonal arrow is picked by its line and not by its box", () => {
        const arrow = make("arrow", [100, 100], [900, 900]);

        expect(markAt([arrow], { x: 500, y: 505 }, picture, measure, 8)).toBe(arrow);
        expect(markAt([arrow], { x: 200, y: 800 }, picture, measure, 8)).toBeNull();
    });

    test("an arrow under a later spotlight can still be picked", () => {
        const arrow = make("arrow", [200, 200], [400, 200]);
        const spotlight = { ...make("spotlight", [0, 0], [1000, 800]), id: "b" };

        expect(markAt([arrow, spotlight], { x: 300, y: 200 }, picture, measure, 8)).toBe(arrow);
        expect(markAt([arrow, spotlight], { x: 300, y: 600 }, picture, measure, 8)).toBe(spotlight);
    });

    test("a mark stops at the edge and keeps its shape", () => {
        for (const mark of [
            make("arrow", [100, 100], [300, 200]),
            make("box", [100, 100], [300, 200]),
            make("pen", [100, 100], [200, 160], [300, 200]),
            make("step", [100, 100]),
        ]) {
            const before = boundsOf(mark, picture, measure);
            const after = boundsOf(moveMark(mark, 9999, -9999, picture), picture, measure);

            expect(after.width).toBeCloseTo(before.width, 6);
            expect(after.height).toBeCloseTo(before.height, 6);
            expect(after.x).toBeGreaterThan(before.x);
            expect(after.x + after.width).toBeLessThanOrEqual(1600 + stepRadius("medium", picture));
        }
    });

    test("an arrow is pulled by either end, an area by its corners", () => {
        const arrow = make("arrow", [100, 100], [300, 200]);

        expect(pullMark(arrow, "from", { x: -50, y: 40 }, picture)).toMatchObject({
            from: { x: 0, y: 40 },
            to: { x: 300, y: 200 },
        });
        expect(pullMark(arrow, "se", { x: 5, y: 5 }, picture)).toBe(arrow);
        expect(
            pullMark(make("blur", [100, 100], [300, 200]), "se", { x: 500, y: 400 }, picture),
        ).toMatchObject({ x: 100, y: 100, width: 400, height: 300 });
    });

    test("removing a step renumbers the ones after it", () => {
        const steps = ["a", "b", "c"].map((id) => ({ ...make("step", [10, 10]), id }));
        const marks = [make("box", [0, 0], [50, 50]), ...steps];

        expect(stepNumber(marks, "c")).toBe(3);
        expect(stepNumber(removeMark({ marks, crop: null }, "b").marks, "c")).toBe(2);
    });

    test("lines keep their weight from a button to a 4K screen", () => {
        const share = (width: number) => strokeWidth("medium", { width, height: 100 }) / width;

        expect(share(3840)).toBeCloseTo(share(1280), 9);
        expect(strokeWidth("medium", { width: 200, height: 100 })).toBe(2);
    });

    test("only blur and pixelate reach the pixel code, on whole pixels", () => {
        const regions = coverRegions(
            [make("box", [0, 0], [50, 50]), make("blur", [10.4, 10.4], [99.6, 80.2])],
            picture,
        );

        expect(regions.map((region) => region.kind)).toEqual(["blur"]);
        expect(
            [regions[0].x, regions[0].y, regions[0].width, regions[0].strength].every(
                Number.isInteger,
            ),
        ).toBe(true);
    });

    test("an arrowhead ends at the tip and shrinks on a short arrow", () => {
        const long = arrowShape({ x: 0, y: 0 }, { x: 100, y: 0 }, 5);
        const short = arrowShape({ x: 0, y: 0 }, { x: 10, y: 0 }, 5);

        expect(long.head[0]).toEqual({ x: 100, y: 0 });
        expect(long.head[1].x).toBeCloseTo(77.5, 9);
        expect(long.head[1].y).toBeCloseTo(-long.head[2].y, 9);
        expect(short.head[1].x).toBeGreaterThan(0);
        expect(short.neck.x).toBeLessThan(10);
    });
});

describe("planScene", () => {
    test("no background and no frame is the picture itself", () => {
        expect(planScene(picture, scene({ radius: 100, shadow: 100, aspect: "1:1" }))).toEqual({
            ...picture,
            card: { x: 0, y: 0, ...picture },
            picture: { x: 0, y: 0, ...picture },
            radius: 0,
            bar: 0,
            shadow: 0,
        });
    });

    test("the picture is whole and centred in every combination", () => {
        for (const backdrop of BACKDROPS) {
            for (const frame of WINDOW_FRAMES) {
                for (const aspect of ASPECTS) {
                    const plan = planScene(picture, scene({ backdrop, frame, aspect }));
                    const right = plan.width - plan.card.x - plan.card.width;
                    const below = plan.height - plan.card.y - plan.card.height;

                    expect(Math.abs(plan.card.x - right)).toBeLessThanOrEqual(1);
                    expect(Math.abs(plan.card.y - below)).toBeLessThanOrEqual(1);
                    expect(plan.card.x).toBeGreaterThanOrEqual(0);
                    expect(plan.card.y).toBeGreaterThanOrEqual(0);
                    expect([plan.picture.width, plan.picture.height]).toEqual([1600, 1000]);
                    expect(plan.picture.y + plan.picture.height).toBeLessThanOrEqual(
                        plan.card.y + plan.card.height,
                    );
                }
            }
        }
    });

    test("a fixed shape is reached to the pixel, from a wide or a tall picture", () => {
        for (const size of [picture, { width: 400, height: 1800 }]) {
            for (const [aspect, ratio] of [
                ["16:9", 16 / 9],
                ["1:1", 1],
                ["4:5", 0.8],
            ] as const) {
                const plan = planScene(size, scene({ backdrop: "ocean", aspect }));

                expect(Math.abs(plan.width - plan.height * ratio)).toBeLessThanOrEqual(1);
            }
        }
    });

    test("a point goes to the scene and back, crop and frame included", () => {
        const visible = { x: 200, y: 100, width: 600, height: 400 };
        const plan = planScene(visible, scene({ backdrop: "violet", frame: "browser" }));
        const there = toScene(plan, visible, { x: 200, y: 100 });

        expect(there).toEqual({ x: plan.picture.x, y: plan.picture.y });
        expect(toPicture(plan, visible, there)).toEqual({ x: 200, y: 100 });
    });

    test("a size no browser can draw is brought down to one it can", () => {
        expect(safeScale(picture, 2)).toBe(2);
        expect(safeScale({ width: 12_000, height: 900 }, 2) * 12_000).toBe(16_000);
        expect((safeScale({ width: 8000, height: 5000 }, 2) * 8000) / 8000).toBeCloseTo(1.414, 3);
    });
});

describe("gradientLine", () => {
    test("follows the CSS rule for an angle", () => {
        expect(gradientLine(90, { width: 200, height: 100 })).toEqual({
            x0: 0,
            y0: expect.closeTo(50, 9),
            x1: 200,
            y1: expect.closeTo(50, 9),
        });
        // On a square, 135° runs corner to corner.
        const line = gradientLine(135, { width: 100, height: 100 });

        expect(line.x0).toBeCloseTo(0, 9);
        expect(line.y0).toBeCloseTo(0, 9);
        expect(line.x1).toBeCloseTo(100, 9);
        expect(line.y1).toBeCloseTo(100, 9);
    });
});

describe("links and messages", () => {
    test("a format it cannot write falls back", () => {
        expect(screenshotSearchParamsSchema.parse({ format: "avif" }).format).toBeUndefined();
        expect(screenshotSearchParamsSchema.parse({ format: "webp" }).format).toBe("webp");
    });

    test("the client slice carries every namespace a client component asks for", () => {
        const used = namespacesUsedByClientComponents(
            join(import.meta.dir, "..", "components"),
            "screenshotEditor",
        );
        const shipped = namespacesInSlice("screenshotEditor");

        expect(used.length).toBeGreaterThan(1);
        expect(used.filter((name) => !shipped.includes(name))).toEqual([]);
        expect(shipped.filter((name) => !Object.keys(en.screenshotEditor).includes(name))).toEqual(
            [],
        );
    });
});
