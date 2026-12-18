import { afterAll, describe, expect, test } from "bun:test";

import { LOCAL_ENGINE, readLetters } from "../domain/read-letters";
import type { ReaderRequest, ReaderResponse } from "../workers/reader-worker";
import { takePhoto } from "./fixtures";

const worker = new Worker(new URL("../workers/reader-worker.ts", import.meta.url).href);

afterAll(() => worker.terminate());

function ask(request: ReaderRequest): Promise<ReaderResponse> {
    return new Promise((resolve) => {
        const listen = (event: MessageEvent<ReaderResponse>) => {
            if (event.data.key === request.key) {
                worker.removeEventListener("message", listen);
                resolve(event.data);
            }
        };

        worker.addEventListener("message", listen);
        worker.postMessage(request);
    });
}

describe("the reader's worker", () => {
    const text = "noon lion bob\npin oil";
    const pixels = takePhoto(text);

    test("reads as this thread does, across the message boundary", async () => {
        const cleaned = await ask({ key: 1, kind: "clean", pixels });

        if (cleaned.kind !== "clean" || !cleaned.result.ok) {
            throw new Error(`clean: ${JSON.stringify(cleaned.kind)}`);
        }

        const matched = await ask({
            key: 2,
            kind: "match",
            page: cleaned.result.page,
            transcript: text,
        });
        const here = await readLetters(pixels, {
            transcript: text,
            language: "eng",
            engine: LOCAL_ENGINE,
        });

        if (matched.kind !== "match" || !here.ok) {
            throw new Error("match");
        }

        expect(matched.result.letters.map(({ label, use, rect }) => [label, use, rect])).toEqual(
            here.letters.map(({ label, use, rect }) => [label, use, rect]),
        );
        expect(matched.result.page.labels).toBeInstanceOf(Int32Array);
    });

    test("a refusal comes back as a refusal", async () => {
        const blank = await ask({ key: 3, kind: "clean", pixels: takePhoto("") });

        expect(blank).toEqual({ key: 3, kind: "clean", result: { ok: false, reason: "no_ink" } });
    });

    test("a defect comes back named, and the worker keeps going", async () => {
        // Larger than any array can be, so the first allocation throws.
        const broken = { width: 200_000, height: 200_000, data: new Uint8ClampedArray(4) };
        const answer = await ask({ key: 4, kind: "clean", pixels: broken });

        expect(answer).toMatchObject({
            key: 4,
            kind: "failed",
            error: expect.stringContaining("RangeError"),
        });

        const after = await ask({ key: 5, kind: "clean", pixels: takePhoto("") });

        expect(after.kind).toBe("clean");
    });
});
