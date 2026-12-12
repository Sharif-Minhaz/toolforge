import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { buildManifest } from "../build/manifest";

const root = join(import.meta.dir, "..");
const read = (file: string): unknown => JSON.parse(readFileSync(join(root, file), "utf8"));

// A hand-edited manifest, or a tool added without regenerating it, fails here.
// Fix it with `bun run manifest` inside packages/vscode (CLAUDE.md rule 20a).
describe("the committed manifest is what the registry generates", () => {
    const generated = buildManifest();

    test("package.json contributes", () => {
        const committed = read("package.json") as { contributes: unknown };

        expect(committed.contributes).toEqual(generated.contributes);
    });

    test("package.nls.json", () => {
        expect(read("package.nls.json")).toEqual(generated.nls.en);
    });

    test("package.nls.bn.json", () => {
        expect(read("package.nls.bn.json")).toEqual(generated.nls.bn);
    });

    test("both catalogues carry the same keys", () => {
        expect(Object.keys(generated.nls.bn).sort()).toEqual(Object.keys(generated.nls.en).sort());
    });

    test("every command title resolves to a string", () => {
        for (const command of generated.contributes.commands) {
            const key = command.title.replace(/^%|%$/g, "");

            expect(generated.nls.en[key]).toBeString();
            expect(generated.nls.bn[key]).toBeString();
        }
    });
});
