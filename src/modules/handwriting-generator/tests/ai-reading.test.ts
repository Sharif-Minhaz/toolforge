import { describe, expect, test } from "bun:test";

import { TRANSCRIPT_JSON_SCHEMA, transcriptOf } from "../domain/ai-request";
import { cleanPhoto } from "../domain/clean";
import { MAX_TRANSCRIPT_LENGTH, RECOGNISER_LETTER_HEIGHT } from "../domain/constants";
import { recogniserScale, writtenArea } from "../domain/page-picture";
import { aiReadRequestSchema, parseTranscript } from "../validation/ai-reading";
import { takePhoto } from "./fixtures";

describe("parseTranscript", () => {
    test("puts one line under another", () => {
        expect(parseTranscript('{"lines":["Based on a ","  seventh  century",""]}')).toEqual({
            ok: true,
            text: "Based on a\nseventh century",
        });
    });

    test("tells a picture with no writing from an answer it cannot use", () => {
        expect(parseTranscript('{"lines":[]}')).toEqual({ ok: false, reason: "no_words" });
        expect(parseTranscript('{"lines":["  "]}')).toEqual({ ok: false, reason: "no_words" });

        for (const answer of ["", "Based on a", '{"text":"on"}', '{"lines":[1]}']) {
            expect(parseTranscript(answer)).toEqual({ ok: false, reason: "unreadable_response" });
        }
    });

    test("asks for exactly what it reads", () => {
        expect(TRANSCRIPT_JSON_SCHEMA.schema.required).toEqual(["lines"]);
    });
});

describe("aiReadRequestSchema", () => {
    const image = new File(["x"], "writing.jpg", { type: "image/jpeg" });

    test("needs a language the prompt has words for", () => {
        expect(aiReadRequestSchema.safeParse({ token: "t", image, language: "ben" }).success).toBe(
            true,
        );
        expect(aiReadRequestSchema.safeParse({ token: "t", image, language: "fra" }).success).toBe(
            false,
        );
    });
});

describe("transcriptOf", () => {
    test("keeps the joiners Bangla is spelled with, and no other control", () => {
        expect(transcriptOf(["র‍্যাব\u0007 দল"])).toBe("র‍্যাব দল");
    });

    test("stops at a whole line when the box is full", () => {
        const line = "a".repeat(MAX_TRANSCRIPT_LENGTH - 10);

        expect(transcriptOf([line, "far too long for what is left", "x"])).toBe(line);
    });
});

describe("the picture a recogniser gets", () => {
    const cleaned = cleanPhoto(takePhoto("noon lion\npool"));

    if (!cleaned.ok) {
        throw new Error(cleaned.reason);
    }

    const { page } = cleaned;

    test("is the writing, with a little paper around it", () => {
        const area = writtenArea(page);

        for (const { rect } of page.patches) {
            expect(rect.x).toBeGreaterThanOrEqual(area.x);
            expect(rect.x + rect.width).toBeLessThanOrEqual(area.x + area.width);
            expect(rect.y + rect.height).toBeLessThanOrEqual(area.y + area.height);
        }

        expect(area.width).toBeLessThan(page.width * 0.6);
    });

    test("is shrunk to the letter size it reads best, and never enlarged", () => {
        // An "x" here is 34 pixels and a pen stroke taller.
        expect(recogniserScale(page) * 39).toBeGreaterThan(RECOGNISER_LETTER_HEIGHT * 0.85);
        expect(recogniserScale(page) * 39).toBeLessThan(RECOGNISER_LETTER_HEIGHT * 1.15);
        expect(recogniserScale({ ...page, patches: [] })).toBe(1);
    });
});
