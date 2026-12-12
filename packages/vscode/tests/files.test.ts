import { describe, expect, test } from "bun:test";

import { buildManifest } from "../build/manifest";
import {
    actionsFor,
    extensionsOf,
    FILE_ACTIONS,
    findFileAction,
    kindOfName,
    menuExtensions,
    outputName,
    resizeWidth,
    suggest,
    uniqueName,
} from "../src/core/files";
import type { HostMessage } from "../src/core/messages";
import { PictureJobs } from "../src/picture-jobs";

const ids = (name: string): string[] => actionsFor(name).map((action) => action.id);

describe("what the Explorer menu offers", () => {
    test("a file's kind comes from its extension, in any case", () => {
        expect(kindOfName("Photo.PNG")).toBe("image");
        expect(kindOfName("report.pdf")).toBe("pdf");
        expect(kindOfName("data.json")).toBe("json");
        expect(kindOfName("archive.zip")).toBeNull();
        expect(kindOfName(".gitignore")).toBeNull();
    });

    test("a picture is offered picture tools and not the format it already is", () => {
        expect(ids("a.png")).toContain("image.compress");
        expect(ids("a.png")).toContain("image.toWebp");
        expect(ids("a.png")).not.toContain("image.toPng");
        expect(ids("a.jpg")).not.toContain("image.toJpeg");
        expect(ids("a.jpeg")).not.toContain("image.toJpeg");
        expect(ids("a.webp")).not.toContain("image.toWebp");
    });

    test("the metadata strip is only offered where the byte-level rewrite works", () => {
        expect(ids("a.jpg")).toContain("image.stripMetadata");
        expect(ids("a.gif")).not.toContain("image.stripMetadata");
        expect(ids("a.avif")).not.toContain("image.stripMetadata");
    });

    test("text kinds get the text tools, pictures and PDFs do not", () => {
        expect(ids("a.txt")).toContain("text.sortLines");
        expect(ids("a.txt")).toContain("text.base64Encode");
        expect(ids("a.json")).toContain("json.beautify");
        expect(ids("a.json")).not.toContain("text.sortLines");
        expect(ids("a.sql")).toContain("sql.format");
        expect(ids("a.md")).toContain("markdown.toHtml");
        expect(ids("a.html")).toContain("html.toMarkdown");
        expect(ids("a.png")).not.toContain("text.base64Encode");
        expect(ids("a.pdf")).toEqual(["pdf.protect", "file.checksum"]);
    });

    test("every file the menu appears on has a checksum and a suggestion", () => {
        for (const extension of menuExtensions()) {
            expect(ids(`file.${extension}`)).toContain("file.checksum");
        }
    });

    test("every action shows on at least one extension", () => {
        for (const action of FILE_ACTIONS) {
            expect(extensionsOf(action).length, action.id).toBeGreaterThan(0);
        }
    });
});

describe("the name of a result", () => {
    test("is new, beside the original, and never the original's", () => {
        expect(outputName("photo.png", "-compressed", "png", new Set(["photo.png"]))).toBe(
            "photo-compressed.png",
        );
        expect(outputName("photo.png", "", "png", new Set(["photo.png"]))).toBe("photo-2.png");
        expect(outputName("photo.png", "", "png", new Set())).toBe("photo-copy.png");
    });

    test("a taken name gets a number before the extension", () => {
        const taken = new Set(["a-compressed.png", "a-compressed-2.png"]);

        expect(outputName("a.png", "-compressed", "png", taken)).toBe("a-compressed-3.png");
        expect(uniqueName("a.png.sha256", new Set(["a.png.sha256"]))).toBe("a.png-2.sha256");
    });

    test("keeps spaces and letters of the original as they are", () => {
        expect(outputName("Holiday Photo.JPG", "-compressed", "jpg", new Set())).toBe(
            "Holiday Photo-compressed.jpg",
        );
    });
});

describe("suggestions put the likely action first and hide nothing", () => {
    test("a large PNG is told to compress or become WebP", () => {
        const result = suggest({ name: "shot.png", size: 3_000_000, sample: null, hasGps: null });

        expect(result[0]?.action.id).toBe("image.compress");
        expect(result.map((entry) => entry.action.id)).toContain("image.toWebp");
        expect(result.length).toBe(actionsFor("shot.png").length);
    });

    test("a photo with a position puts the removal first, with its reason", () => {
        const result = suggest({ name: "me.jpg", size: 2_000_000, sample: null, hasGps: true });

        expect(result[0]?.action.id).toBe("image.stripMetadata");
        expect(result[0]?.reason).toContain("GPS");
    });

    test("a small picture is not pushed to compress", () => {
        const result = suggest({ name: "icon.png", size: 4_000, sample: null, hasGps: false });

        expect(result.every((entry) => entry.reason === null)).toBe(true);
    });

    test("one-line JSON is offered formatting; indented JSON minifying", () => {
        expect(
            suggest({ name: "a.json", size: 20, sample: '{"a":1}', hasGps: null })[0]?.action.id,
        ).toBe("json.beautify");
        expect(
            suggest({ name: "a.json", size: 20, sample: '{\n  "a": 1\n}', hasGps: null })[0]?.action
                .id,
        ).toBe("json.minify");
    });

    test("text that looks like Base64 is offered decoding", () => {
        const sample = "aGVsbG8gd29ybGQgdGhpcyBpcyBhIHRlc3Q=\n";

        expect(
            suggest({ name: "blob.txt", size: sample.length, sample, hasGps: null })[0]?.action.id,
        ).toBe("text.base64Decode");
    });

    test("a long list is offered sorting", () => {
        const sample = Array.from({ length: 12 }, (_, index) => `line ${12 - index}`).join("\n");

        expect(
            suggest({ name: "list.txt", size: sample.length, sample, hasGps: null })[0]?.action.id,
        ).toBe("text.sortLines");
    });
});

describe("resizing never enlarges", () => {
    test("a width or a share, and null when it would not shrink", () => {
        expect(resizeWidth({ kind: "width", pixels: 800 }, 2000)).toBe(800);
        expect(resizeWidth({ kind: "percent", percent: 50 }, 2001)).toBe(1001);
        expect(resizeWidth({ kind: "width", pixels: 1920 }, 1280)).toBeNull();
        expect(resizeWidth({ kind: "width", pixels: 1280 }, 1280)).toBeNull();
    });
});

describe("the menu in the manifest", () => {
    const manifest = buildManifest();
    const menus = manifest.contributes.menus as Record<
        string,
        { command?: string; submenu?: string; when: string }[]
    >;

    test("a ToolForge submenu hangs off the Explorer, for files only", () => {
        const entry = menus["explorer/context"]?.[0];

        expect(entry?.submenu).toBe("toolforge.fileMenu");
        expect(entry?.when).toContain("!explorerResourceIsFolder");
        expect(manifest.contributes.submenus.map((submenu) => submenu.id)).toContain(
            "toolforge.fileMenu",
        );
    });

    test("every action is a command, in the submenu, titled in both languages, and out of the palette", () => {
        const submenu = menus["toolforge.fileMenu"] ?? [];
        const palette = menus.commandPalette ?? [];

        for (const action of FILE_ACTIONS) {
            const command = `toolforge.file.${action.id}`;

            expect(manifest.contributes.commands.map((entry) => entry.command)).toContain(command);
            expect(submenu.map((entry) => entry.command)).toContain(command);
            expect(manifest.nls.en[`toolforge.file.${action.id}.title`]).toBe(action.en);
            expect(manifest.nls.bn[`toolforge.file.${action.id}.title`]).toBe(action.bn);
            expect(palette.find((entry) => entry.command === command)?.when).toBe("false");
        }
    });

    test("an action's `when` clause matches exactly the extensions the host accepts", () => {
        const submenu = menus["toolforge.fileMenu"] ?? [];

        for (const action of FILE_ACTIONS) {
            const entry = submenu.find(
                (candidate) => candidate.command === `toolforge.file.${action.id}`,
            );
            const pattern = /\^\\\.\(([^)]*)\)\$/.exec(entry?.when ?? "")?.[1];

            expect(pattern?.split("|").sort(), action.id).toEqual([...extensionsOf(action)].sort());
        }
    });

    test("every action has a bilingual title and a findable id", () => {
        for (const action of FILE_ACTIONS) {
            expect(findFileAction(action.id)).toBe(action);
            expect(action.en.length).toBeGreaterThan(0);
            expect(action.bn.length).toBeGreaterThan(0);
        }
    });
});

describe("picture jobs", () => {
    const work = { kind: "compress" } as const;
    const input = (name: string) => ({
        name,
        mime: "image/png",
        base64: "AAAA",
        work,
        index: 0,
        count: 1,
    });

    test("nothing is sent until the page says it is listening, then each answer finds its caller", async () => {
        const sent: HostMessage[] = [];
        const jobs = new PictureJobs((message) => sent.push(message));
        const first = jobs.run(input("a.png"));

        expect(sent).toHaveLength(0);

        jobs.receive({ type: "jobReady" });
        expect(sent).toHaveLength(1);

        const message = sent[0];

        if (message?.type !== "job") {
            throw new Error("expected a job");
        }

        jobs.receive({
            type: "jobDone",
            id: message.id,
            base64: "AQID",
            mime: "image/webp",
            width: 4,
            height: 3,
        });

        const outcome = await first;

        expect(outcome).toEqual({
            ok: true,
            bytes: new Uint8Array([1, 2, 3]),
            mime: "image/webp",
            width: 4,
            height: 3,
        });
    });

    test("a refusal keeps its own name", async () => {
        const sent: HostMessage[] = [];
        const jobs = new PictureJobs((message) => sent.push(message));

        jobs.receive({ type: "jobReady" });

        const pending = jobs.run(input("a.png"));
        const message = sent[0];

        if (message?.type !== "job") {
            throw new Error("expected a job");
        }

        jobs.receive({ type: "jobFailed", id: message.id, reason: "not_smaller" });
        expect(await pending).toEqual({ ok: false, reason: "not_smaller" });
    });

    test("a page that goes away answers everything waiting, and later requests too", async () => {
        const jobs = new PictureJobs(() => undefined);
        const waiting = jobs.run(input("a.png"));

        jobs.cancel();

        expect(await waiting).toEqual({ ok: false, reason: "cancelled" });
        expect(await jobs.run(input("b.png"))).toEqual({ ok: false, reason: "cancelled" });
    });

    test("an answer for a request nobody is waiting on is ignored", () => {
        const jobs = new PictureJobs(() => undefined);

        expect(() => jobs.receive({ type: "jobFailed", id: 99, reason: "x" })).not.toThrow();
    });
});
