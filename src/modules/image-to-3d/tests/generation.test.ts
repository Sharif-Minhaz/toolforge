import { describe, expect, test } from "bun:test";

import { MAX_UPLOAD_BYTES, UPLOAD_EDGE } from "@/modules/image-to-3d/domain/constants";
import { checkUploadImage, uploadSize } from "@/modules/image-to-3d/domain/generation";

describe("checkUploadImage", () => {
    test("takes the three types the worker reads, up to the ceiling", () => {
        for (const type of ["image/jpeg", "image/png", "image/webp"]) {
            expect(checkUploadImage({ type, size: 1000 }).ok).toBe(true);
        }

        expect(checkUploadImage({ type: "image/jpeg", size: MAX_UPLOAD_BYTES + 1 })).toEqual({
            ok: false,
            reason: "too_large",
        });
        expect(checkUploadImage({ type: "image/gif", size: 1000 })).toEqual({
            ok: false,
            reason: "unsupported_type",
        });
        expect(checkUploadImage({ type: "", size: 0 })).toEqual({
            ok: false,
            reason: "empty_file",
        });
    });
});

describe("uploadSize", () => {
    test("brings the longest edge down to the upload edge and keeps the shape", () => {
        expect(uploadSize(4000, 3000)).toEqual({ width: UPLOAD_EDGE, height: 576 });
        expect(uploadSize(1000, 3000)).toEqual({ width: 256, height: UPLOAD_EDGE });
    });

    test("never enlarges a small picture, and never makes a zero-pixel edge", () => {
        expect(uploadSize(300, 200)).toEqual({ width: 300, height: 200 });
        expect(uploadSize(10_000, 1)).toEqual({ width: UPLOAD_EDGE, height: 1 });
    });
});
