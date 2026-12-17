import { describe, expect, test } from "bun:test";

import { handwritingSearchParamsSchema } from "../validation/handwriting-options";

describe("handwritingSearchParamsSchema", () => {
    test("reads known values", () => {
        expect(handwritingSearchParamsSchema.parse({ paper: "grid", format: "letter" })).toEqual({
            paper: "grid",
            format: "letter",
        });
    });

    test("each field degrades on its own", () => {
        expect(handwritingSearchParamsSchema.parse({ paper: "papyrus", format: "a4" })).toEqual({
            paper: undefined,
            format: "a4",
        });
        expect(handwritingSearchParamsSchema.parse({ paper: ["plain", "grid"] })).toEqual({});
    });
});
