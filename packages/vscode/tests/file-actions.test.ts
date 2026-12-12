import { createHash } from "node:crypto";

import { beforeEach, describe, expect, test } from "bun:test";

import { runFileAction, suggestionsFor, type FilePorts } from "../src/file-actions";
import type { ResizeChoice } from "../src/core/files";
import type { JobInput, JobOutcome } from "../src/picture-jobs";

/**
 * The Explorer menu's behaviour against an in-memory folder: a result lands
 * beside the original under a free name, the original is untouched, and a
 * refusal writes nothing. The picture page is a stand-in that answers as the
 * real one does.
 */

const files = new Map<string, Uint8Array>();
const said: string[] = [];
const revealed: string[] = [];
let resize: ResizeChoice | undefined;
let password: string | undefined;
let closed = 0;
let answer: (input: JobInput) => JobOutcome = () => ({ ok: false, reason: "cancelled" });
let pressReveal = false;

const encode = (text: string): Uint8Array => new TextEncoder().encode(text);
const decode = (bytes: Uint8Array | undefined): string => new TextDecoder().decode(bytes);
const folderOf = (path: string): string => path.slice(0, path.lastIndexOf("/"));

const ports: FilePorts<string> = {
    nameOf: (file) => file.slice(file.lastIndexOf("/") + 1),
    sibling: (file, name) => `${folderOf(file)}/${name}`,
    size: async (file) => files.get(file)?.length ?? 0,
    read: async (file) => files.get(file) ?? new Uint8Array(),
    write: async (file, bytes) => void files.set(file, bytes),
    namesBeside: async (file) =>
        new Set(
            [...files.keys()]
                .filter((path) => folderOf(path) === folderOf(file))
                .map((path) => path.slice(folderOf(path).length + 1)),
        ),
    askResize: async () => resize,
    askPassword: async () => password,
    progress: async (_title, task) => task(() => undefined),
    say: async (text) => {
        said.push(text);

        return pressReveal;
    },
    reveal: async (file) => void revealed.push(file),
    pictures: () => ({
        jobs: { run: async (input) => answer(input) },
        close: () => {
            closed += 1;
        },
    }),
    title: (action) => action.en,
};

const run = (id: Parameters<typeof runFileAction<string>>[1], ...paths: string[]) =>
    runFileAction(ports, id, paths);

beforeEach(() => {
    files.clear();
    said.length = 0;
    revealed.length = 0;
    resize = undefined;
    password = undefined;
    closed = 0;
    pressReveal = false;
    answer = () => ({ ok: false, reason: "cancelled" });
});

describe("a result is written beside the original, which is never changed", () => {
    test("formatting JSON makes a new file and leaves the first as it was", async () => {
        files.set("/ws/data.json", encode('{"a":1,"b":[1,2]}'));

        await run("json.beautify", "/ws/data.json");

        expect(decode(files.get("/ws/data.json"))).toBe('{"a":1,"b":[1,2]}');
        expect(decode(files.get("/ws/data-formatted.json"))).toContain('"a": 1');
        expect(said.at(-1)).toContain("data-formatted.json");
    });

    test("running it again makes a second file rather than replacing the first", async () => {
        files.set("/ws/data.json", encode('{"a":1}'));

        await run("json.beautify", "/ws/data.json");
        await run("json.beautify", "/ws/data.json");

        expect(files.has("/ws/data-formatted.json")).toBe(true);
        expect(files.has("/ws/data-formatted-2.json")).toBe(true);
    });

    test("a refusal names the file and the reason, and writes nothing", async () => {
        files.set("/ws/bad.json", encode("{ not json"));

        await run("json.beautify", "/ws/bad.json");

        expect([...files.keys()]).toEqual(["/ws/bad.json"]);
        expect(said.at(-1)).toContain("bad.json");
        expect(said.at(-1)).toContain("nothing was saved");
    });

    test("a text file becomes a PDF with the same stem", async () => {
        files.set("/ws/notes.txt", encode("hello"));

        await run("text.toPdf", "/ws/notes.txt");

        expect(decode(files.get("/ws/notes.pdf")?.subarray(0, 5))).toBe("%PDF-");
    });

    test("Markdown becomes HTML and HTML becomes Markdown", async () => {
        files.set("/ws/a.md", encode("# Title"));
        files.set("/ws/b.html", encode("<h1>Title</h1>"));

        await run("markdown.toHtml", "/ws/a.md");
        await run("html.toMarkdown", "/ws/b.html");

        expect(decode(files.get("/ws/a.html"))).toContain("<h1");
        expect(decode(files.get("/ws/b.md"))).toContain("Title");
    });

    test("lines are sorted into a file named for it, with the same extension", async () => {
        files.set("/ws/list.txt", encode("b\na\nc"));

        await run("text.sortLines", "/ws/list.txt");

        expect(decode(files.get("/ws/list-sorted.txt"))).toBe("a\nb\nc");
    });

    test("Base64 encodes to a .txt and decodes back to the original's extension", async () => {
        files.set("/ws/a.json", encode('{"x":1}'));

        await run("text.base64Encode", "/ws/a.json");
        const encoded = decode(files.get("/ws/a-base64.txt"));

        expect(encoded).toBe(Buffer.from('{"x":1}').toString("base64"));

        files.set("/ws/e.txt", encode(encoded));
        await run("text.base64Decode", "/ws/e.txt");

        expect(decode(files.get("/ws/e-decoded.txt"))).toBe('{"x":1}');
    });

    test("a checksum is in the format sha256sum reads, beside the whole file name", async () => {
        const bytes = new Uint8Array([1, 2, 3, 4]);

        files.set("/ws/a.bin.png", bytes);

        await run("file.checksum", "/ws/a.bin.png");

        expect(decode(files.get("/ws/a.bin.png.sha256"))).toBe(
            `${createHash("sha256").update(bytes).digest("hex")}  a.bin.png\n`,
        );
    });

    test("an action that does not apply to the file says so and does nothing", async () => {
        files.set("/ws/a.txt", encode("x"));

        await run("image.compress", "/ws/a.txt");

        expect([...files.keys()]).toEqual(["/ws/a.txt"]);
        expect(said.at(-1)).toContain("does not apply");
    });

    test("the Reveal button reveals the first file made", async () => {
        files.set("/ws/data.json", encode("{}"));
        pressReveal = true;

        await run("json.minify", "/ws/data.json");

        expect(revealed).toEqual(["/ws/data-min.json"]);
    });

    test("a file too large to read is skipped by name", async () => {
        files.set("/ws/big.txt", new Uint8Array(1));
        const size = ports.size;

        ports.size satisfies typeof size;

        const huge: FilePorts<string> = { ...ports, size: async () => 30 * 1024 * 1024 };

        await runFileAction(huge, "text.sortLines", ["/ws/big.txt"]);

        expect([...files.keys()]).toEqual(["/ws/big.txt"]);
        expect(said.at(-1)).toContain("it is too large");
    });
});

describe("pictures go through the page, one at a time", () => {
    test("a compressed picture is saved beside the original, with its spaces kept", async () => {
        files.set("/ws/Holiday Photo.png", new Uint8Array(1000).fill(7));
        answer = () => ({
            ok: true,
            bytes: new Uint8Array([9, 9]),
            mime: "image/png",
            width: 5,
            height: 5,
        });

        await run("image.compress", "/ws/Holiday Photo.png");

        expect(files.get("/ws/Holiday Photo-compressed.png")).toEqual(new Uint8Array([9, 9]));
        expect(files.get("/ws/Holiday Photo.png")?.length).toBe(1000);
        expect(closed).toBe(1);
    });

    test("a conversion keeps the name and changes the extension", async () => {
        files.set("/ws/a.png", new Uint8Array(10));
        answer = () => ({
            ok: true,
            bytes: new Uint8Array([1]),
            mime: "image/webp",
            width: 1,
            height: 1,
        });

        await run("image.toWebp", "/ws/a.png");

        expect(files.has("/ws/a.webp")).toBe(true);
    });

    test("a compression that would not be smaller is reported, not written", async () => {
        files.set("/ws/a.jpg", new Uint8Array(10));
        answer = () => ({ ok: false, reason: "not_smaller" });

        await run("image.compress", "/ws/a.jpg");

        expect([...files.keys()]).toEqual(["/ws/a.jpg"]);
        expect(said.at(-1)).toContain("would not be smaller");
        expect(closed).toBe(1);
    });

    test("a batch sends each picture in turn, saves the good ones and names the skipped", async () => {
        files.set("/ws/a.png", new Uint8Array(10));
        files.set("/ws/b.png", new Uint8Array(10));
        const seen: string[] = [];

        answer = (input) => {
            seen.push(`${input.index + 1}/${input.count} ${input.name}`);

            return input.name === "a.png"
                ? { ok: true, bytes: new Uint8Array([1]), mime: "image/png", width: 2, height: 2 }
                : { ok: false, reason: "decode_failed" };
        };

        await run("image.compress", "/ws/a.png", "/ws/b.png");

        expect(seen).toEqual(["1/2 a.png", "2/2 b.png"]);
        expect(files.has("/ws/a-compressed.png")).toBe(true);
        expect(files.has("/ws/b-compressed.png")).toBe(false);
        expect(said.at(-1)).toContain("b.png (it could not be read as a picture)");
    });

    test("a resize the reader backs out of does nothing, and opens no page", async () => {
        files.set("/ws/a.png", new Uint8Array(10));

        await run("image.resize", "/ws/a.png");

        expect(closed).toBe(0);
        expect([...files.keys()]).toEqual(["/ws/a.png"]);
    });

    test("a resize puts its width in the file name", async () => {
        files.set("/ws/a.png", new Uint8Array(10));
        resize = { kind: "width", pixels: 800 };
        answer = () => ({
            ok: true,
            bytes: new Uint8Array([1]),
            mime: "image/png",
            width: 800,
            height: 600,
        });

        await run("image.resize", "/ws/a.png");

        expect(files.has("/ws/a-800w.png")).toBe(true);
    });

    test("a picture too large for the page is refused before it is sent", async () => {
        files.set("/ws/huge.png", new Uint8Array(1));
        answer = () => {
            throw new Error("must not be sent");
        };

        await runFileAction({ ...ports, size: async () => 50 * 1024 * 1024 }, "image.compress", [
            "/ws/huge.png",
        ]);

        expect(said.at(-1)).toContain("too large");
    });

    test("a page that is closed mid-batch is reported as that, not as a failure of the file", async () => {
        files.set("/ws/a.png", new Uint8Array(10));
        answer = () => ({ ok: false, reason: "cancelled" });

        await run("image.compress", "/ws/a.png");

        expect(said.at(-1)).toContain("the ToolForge tab was closed");
    });
});

describe("removing location and camera data", () => {
    test("a file with no photo in it is refused by name and writes nothing", async () => {
        files.set("/ws/a.jpg", encode("not a jpeg"));

        await run("image.stripMetadata", "/ws/a.jpg");

        expect([...files.keys()]).toEqual(["/ws/a.jpg"]);
        expect(said.at(-1)).toContain("nothing was saved");
    });
});

describe("a PDF is protected with a typed password", () => {
    test("nothing is made when the password prompt is dismissed", async () => {
        files.set("/ws/a.pdf", encode("%PDF-1.4"));

        await run("pdf.protect", "/ws/a.pdf");

        expect([...files.keys()]).toEqual(["/ws/a.pdf"]);
    });

    test("a file that is not a PDF is refused in words, not in an engine's message", async () => {
        files.set("/ws/a.pdf", encode("this is not a pdf"));
        password = "correct horse";

        await run("pdf.protect", "/ws/a.pdf");

        expect(said.at(-1)).toContain("That file is not a PDF.");
    });
});

describe("suggestions are built from what the file is", () => {
    test("a text file's sample comes from its start, and a small picture gets no push", async () => {
        files.set(
            "/ws/list.txt",
            encode(Array.from({ length: 12 }, (_, n) => `row ${n}`).join("\n")),
        );
        files.set("/ws/icon.png", new Uint8Array(100));

        expect((await suggestionsFor(ports, "/ws/list.txt"))[0]?.action.id).toBe("text.sortLines");
        expect(
            (await suggestionsFor(ports, "/ws/icon.png")).every((entry) => entry.reason === null),
        ).toBe(true);
    });
});
