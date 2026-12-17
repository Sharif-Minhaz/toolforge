import { describe, expect, test } from "bun:test";

import { ocrSearchParamsSchema } from "../validation/ocr-options";

describe("ocrSearchParamsSchema", () => {
    test("reads a known language", () => {
        expect(ocrSearchParamsSchema.parse({ lang: "jpn" })).toEqual({ lang: "jpn" });
    });

    test("an unknown or repeated language degrades to the default", () => {
        expect(ocrSearchParamsSchema.parse({ lang: "klingon" })).toEqual({ lang: undefined });
        expect(ocrSearchParamsSchema.parse({ lang: ["eng", "ben"] })).toEqual({ lang: undefined });
        expect(ocrSearchParamsSchema.parse({})).toEqual({ lang: undefined });
    });
});
