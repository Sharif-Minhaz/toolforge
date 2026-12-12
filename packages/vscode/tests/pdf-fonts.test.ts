import { describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * The PDF converter reads its Bengali and monospace packs from a directory, and
 * inside the editor that directory is not the working one. A document that needs
 * a pack is the test: Latin text uses the font pdfmake already holds, so only
 * Bengali or a code block can tell whether the packs were found.
 *
 * Each case runs in a process of its own (see `support/pdf-font-probe.ts`): the
 * engine keeps a loaded font for the life of the process, so loading one here
 * would change what the converter's own tests see.
 */

const FONTS = join(import.meta.dir, "..", "..", "..", "public", "fonts");
const PROBE = join(import.meta.dir, "support", "pdf-font-probe.ts");

/** One conversion from a working directory that is not the repository. */
async function probe(kind: "bengali" | "code" | "english", directory?: string): Promise<string> {
    const process_ = Bun.spawn([process.execPath, PROBE, kind, ...(directory ? [directory] : [])], {
        cwd: mkdtempSync(join(tmpdir(), "toolforge-cwd-")),
        stdout: "pipe",
        stderr: "pipe",
    });

    return (await new Response(process_.stdout).text()).trim();
}

describe("the PDF font directory", () => {
    test("from a working directory that is not the repository, the default cannot find a pack", async () => {
        expect(await probe("bengali")).toBe("refused");
    });

    test("with the directory set, the same call from the same place makes a PDF", async () => {
        expect(await probe("bengali", FONTS)).toBe("ok");
    });

    test("code needs the monospace pack, and finds it the same way", async () => {
        expect(await probe("code", FONTS)).toBe("ok");
    });

    test("an English document needs no pack at all, wherever it runs", async () => {
        expect(await probe("english")).toBe("ok");
    });

    test("the build puts every font beside the bundle", async () => {
        const { copyExtensionAssets } = await import("../build/bundle");
        const { existsSync } = await import("node:fs");

        copyExtensionAssets(join(import.meta.dir, ".."));

        for (const name of ["NotoSansBengali-Regular.ttf", "RobotoMono-Regular.ttf"]) {
            expect(existsSync(join(import.meta.dir, "..", "dist", "fonts", name))).toBe(true);
        }
    });
});
