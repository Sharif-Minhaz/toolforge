import { describe, expect, test } from "bun:test";

import { buildFrames } from "@/modules/speed-reader/domain/frames";
import {
    buildTimeline,
    clampWpm,
    frameDuration,
    remainingTime,
    toClock,
    warmedDuration,
} from "@/modules/speed-reader/domain/timing";
import { readWords } from "@/modules/speed-reader/domain/words";

const TEXT =
    "Reading is quick, when the eyes rest. In 2019 a considerable experiment measured it!\n\nMost people managed about 240 words.";

describe("buildTimeline", () => {
    const words = readWords(TEXT);

    test("pauses never change the average speed", () => {
        for (const smart of [true, false]) {
            const timeline = buildTimeline(words, smart);

            expect(timeline.at(-1)).toBeCloseTo(words.length, 9);
        }
    });

    test("a sentence end holds longer than a comma, and a comma longer than a plain word", () => {
        const timeline = buildTimeline(words, true);
        const held = (text: string) => {
            const index = words.findIndex((word) => word.text === text);

            return timeline[index + 1] - timeline[index];
        };

        expect(held("rest.")).toBeGreaterThan(held("quick,"));
        expect(held("quick,")).toBeGreaterThan(held("the"));
        expect(held("considerable")).toBeGreaterThan(held("the"));
        // Paid for: a plain word is shorter than an even share.
        expect(held("the")).toBeLessThan(1);
    });

    test("without pauses every word is even", () => {
        const timeline = buildTimeline(words, false);

        expect(frameDuration(timeline, { start: 2, end: 3 }, 300)).toBeCloseTo(200, 9);
    });

    test("nothing to read takes no time", () => {
        expect([...buildTimeline([], true)]).toEqual([0]);
    });
});

describe("the whole text", () => {
    const words = readWords(TEXT.repeat(20));
    const timeline = buildTimeline(words, true);

    test.each([1, 2, 3])("takes the same time %i at once", (size) => {
        const total = buildFrames(words, size).reduce(
            (sum, frame) => sum + frameDuration(timeline, frame, 300),
            0,
        );

        expect(total).toBeCloseTo((words.length * 60_000) / 300, 6);
    });

    test("played frame by frame through a warm-up, ends when the clock said it would", () => {
        const warmUp = 20_000;
        const promised = remainingTime(timeline, 0, 300, 0, warmUp);
        let elapsed = 0;

        for (const frame of buildFrames(words, 1)) {
            elapsed += warmedDuration(frameDuration(timeline, frame, 300), elapsed, warmUp);
        }

        expect(elapsed).toBeCloseTo(promised, 3);
        // Climbing from 60% costs a fifth of the warm-up.
        expect(promised - (words.length * 60_000) / 300).toBeCloseTo(warmUp * 0.2, 3);
    });
});

describe("warmedDuration", () => {
    test("starts at 60% speed and is gone once warm", () => {
        expect(warmedDuration(1, 0, 60_000)).toBeCloseTo(1 / 0.6, 3);
        expect(warmedDuration(200, 60_000, 60_000)).toBe(200);
        expect(warmedDuration(200, 0, 0)).toBe(200);
    });
});

describe("clampWpm and toClock", () => {
    test("holds to the dial's steps and ends", () => {
        expect([40, 312, 313, 5000].map(clampWpm)).toEqual([100, 300, 325, 1000]);
    });

    test("rounds up, so a running clock never reads zero", () => {
        expect(toClock(1)).toEqual({ minutes: 0, seconds: 1 });
        expect(toClock(61_000)).toEqual({ minutes: 1, seconds: 1 });
        expect(toClock(-5)).toEqual({ minutes: 0, seconds: 0 });
    });
});
