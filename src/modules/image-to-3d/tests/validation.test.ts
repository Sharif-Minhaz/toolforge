import { describe, expect, test } from "bun:test";

import {
    heightSchema,
    modelSearchParamsSchema,
} from "@/modules/image-to-3d/validation/model-options";

describe("modelSearchParamsSchema", () => {
    test("reads the two settings a link may carry", () => {
        expect(modelSearchParamsSchema.parse({ detail: "high", format: "stl" })).toEqual({
            detail: "high",
            format: "stl",
        });
    });

    test("drops one impossible value without throwing the rest away", () => {
        expect(modelSearchParamsSchema.parse({ detail: "ultra", format: "obj" })).toEqual({
            detail: undefined,
            format: "obj",
        });
    });

    test("ignores a repeated parameter rather than failing the page", () => {
        expect(modelSearchParamsSchema.parse({ format: ["glb", "stl"] }).format).toBeUndefined();
    });
});

describe("heightSchema", () => {
    test("accepts whole millimetres inside the range and nothing else", () => {
        expect(heightSchema.safeParse(120).success).toBe(true);
        expect(heightSchema.safeParse(120.5).success).toBe(false);
        expect(heightSchema.safeParse(5).success).toBe(false);
        expect(heightSchema.safeParse(5_000).success).toBe(false);
    });
});
