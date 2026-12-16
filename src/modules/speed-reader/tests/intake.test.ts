import { describe, expect, test } from "bun:test";
import { join } from "node:path";

import en from "@/messages/en.json";
import { MAX_FILE_BYTES } from "@/modules/speed-reader/domain/constants";
import {
    fingerprint,
    MAX_PLACES,
    PLACES_KEY,
    readPlace,
    readSettings,
    SETTINGS_KEY,
    writePlace,
    writeSettings,
    type ReaderStorage,
} from "@/modules/speed-reader/domain/memory";
import { checkTextFile, openTextFile } from "@/modules/speed-reader/domain/open-file";
import { markdownToText } from "@/modules/speed-reader/domain/plain-text";
import { readerSearchParamsSchema } from "@/modules/speed-reader/validation/reader-options";
import {
    namespacesInSlice,
    namespacesUsedByClientComponents,
} from "@/modules/tools/tests/client-message-slice";

describe("markdownToText", () => {
    test("keeps the prose and drops the markup", () => {
        expect(
            markdownToText(
                "# Title\n\nSome **bold** and [a link](https://x.test) &amp; `code`.\n\n- one\n- two\n  - three\n\n> quoted\n\n```js\nskip()\n```\n\n---\n\n![a cat](cat.png)\n\n<div>raw</div>",
            ),
        ).toBe("Title\n\nSome bold and a link & code.\n\none\n\ntwo\n\nthree\n\nquoted\n\na cat");
    });

    test("reads a table row by row and skips front matter", () => {
        expect(markdownToText("---\ntitle: x\n---\n| a | b |\n|---|---|\n| 1 | 2 |")).toBe(
            "a, b\n\n1, 2",
        );
    });
});

describe("opening a file", () => {
    test("refuses by name and size, each with its own reason", () => {
        expect(checkTextFile({ name: "a.txt", size: 0 })).toBe("empty_file");
        expect(checkTextFile({ name: "a.pdf", size: 10 })).toBe("unsupported_type");
        expect(checkTextFile({ name: "a.md", size: MAX_FILE_BYTES + 1 })).toBe("too_large");
        expect(checkTextFile({ name: "NOTES.TXT", size: 10 })).toBeNull();
    });

    test("strips markup only from Markdown", async () => {
        const bytes = new TextEncoder().encode("# Hi **there**");

        expect(await openTextFile("a.md", bytes)).toEqual({ ok: true, text: "Hi there" });
        expect(await openTextFile("a.txt", bytes)).toEqual({ ok: true, text: "# Hi **there**" });
    });

    test("a file with nothing to read says so", async () => {
        const bytes = new TextEncoder().encode("```\ncode\n```");

        expect(await openTextFile("a.md", bytes)).toEqual({ ok: false, reason: "no_words" });
    });
});

function fakeStorage(initial: Record<string, string> = {}) {
    const data = new Map(Object.entries(initial));
    const storage: ReaderStorage = {
        getItem: (key) => data.get(key) ?? null,
        setItem: (key, value) => void data.set(key, value),
    };

    return { storage, data };
}

describe("what the browser remembers", () => {
    test("a place comes back for the same text and no other", () => {
        const { storage, data } = fakeStorage();

        writePlace("my private letter", 7, storage);

        expect(readPlace("my private letter", storage)).toBe(7);
        expect(readPlace("my private letter.", storage)).toBe(0);
        // The words themselves are never written.
        expect(data.get(PLACES_KEY)).not.toContain("private");
    });

    test("finishing forgets the place, and the list stays short", () => {
        const { storage, data } = fakeStorage();

        for (let index = 0; index < MAX_PLACES + 5; index += 1) {
            writePlace(`text ${index}`, 3, storage);
        }

        expect(JSON.parse(data.get(PLACES_KEY) ?? "[]")).toHaveLength(MAX_PLACES);
        expect(readPlace("text 0", storage)).toBe(0);

        writePlace("text 24", 0, storage);
        expect(readPlace("text 24", storage)).toBe(0);
    });

    test("settings survive, and a damaged field falls back alone", () => {
        const { storage } = fakeStorage();

        writeSettings(
            { wpm: 450, words: "2", size: "large", warmUp: "20", smartPauses: false },
            storage,
        );
        expect(readSettings(storage)).toEqual({
            wpm: 450,
            words: "2",
            size: "large",
            warmUp: "20",
            smartPauses: false,
        });

        const damaged = fakeStorage({ [SETTINGS_KEY]: '{"wpm":"fast","words":"2"}' });

        expect(readSettings(damaged.storage)).toMatchObject({ wpm: 300, words: "2" });
    });

    test("broken or missing storage is the same as nothing kept", () => {
        const throwing: ReaderStorage = {
            getItem: () => {
                throw new Error("blocked");
            },
            setItem: () => {
                throw new Error("full");
            },
        };

        expect(readSettings(throwing)).toBeNull();
        expect(readPlace("x", throwing)).toBe(0);
        expect(() => writePlace("x", 1, throwing)).not.toThrow();
        expect(readSettings(fakeStorage({ [SETTINGS_KEY]: "[1" }).storage)).toBeNull();
        expect(readPlace("x", fakeStorage({ [PLACES_KEY]: '{"a":1}' }).storage)).toBe(0);
    });

    test("the fingerprint tells near-identical texts apart", () => {
        expect(fingerprint("ab")).not.toBe(fingerprint("ba"));
    });
});

describe("search params", () => {
    test("each field degrades on its own", () => {
        expect(readerSearchParamsSchema.parse({ wpm: "400", words: "2" })).toEqual({
            wpm: 400,
            words: "2",
        });
        expect(readerSearchParamsSchema.parse({ wpm: "9999", words: "2" })).toEqual({
            wpm: undefined,
            words: "2",
        });
    });
});

describe("the client message slice", () => {
    const used = namespacesUsedByClientComponents(
        join(import.meta.dir, "..", "components"),
        "speedReader",
    );

    test("carries every namespace a client component asks for", () => {
        expect(used.length).toBeGreaterThan(1);
        expect(used.filter((name) => !namespacesInSlice("speedReader").includes(name))).toEqual([]);
        expect(
            namespacesInSlice("speedReader").filter(
                (name) => !Object.keys(en.speedReader).includes(name),
            ),
        ).toEqual([]);
    });
});
