import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The host's own strings and their Bangla bundle must agree, both ways.
 *
 * `vscode.l10n.t(english)` falls back to the English it was given when no bundle
 * has the key, so a missing translation is not a crash — it is a Bangla reader
 * quietly seeing English, which nothing else would catch. And a bundle entry
 * whose English was reworded stops matching without a sound.
 */

const root = join(import.meta.dir, "..");
const bundle = JSON.parse(
    readFileSync(join(root, "l10n", "bundle.l10n.bn.json"), "utf8"),
) as Record<string, string>;

/** Every `t("…")` literal in the host sources, which is where the keys come from. */
function usedKeys(): readonly string[] {
    const keys = new Set<string>();

    for (const name of readdirSync(join(root, "src")).filter((file) => file.endsWith(".ts"))) {
        if (name === "l10n.ts") {
            continue;
        }

        const source = readFileSync(join(root, "src", name), "utf8");

        for (const match of source.matchAll(/\bt\(\s*"((?:[^"\\]|\\.)*)"/g)) {
            keys.add(JSON.parse(`"${match[1]}"`) as string);
        }
    }

    return [...keys];
}

const placeholders = (text: string) =>
    [...text.matchAll(/\{\d+\}/g)].map((match) => match[0]).sort();

describe("the host's Bangla bundle", () => {
    test("every string the host shows has a translation", () => {
        const missing = usedKeys().filter((key) => bundle[key] === undefined);

        expect(missing).toEqual([]);
    });

    test("no entry is left over from wording that has changed", () => {
        const used = new Set(usedKeys());

        expect(Object.keys(bundle).filter((key) => !used.has(key))).toEqual([]);
    });

    test("a translation keeps exactly the placeholders its English has", () => {
        for (const [english, bangla] of Object.entries(bundle)) {
            expect(placeholders(bangla)).toEqual(placeholders(english));
        }
    });

    test("the manifest points at the folder", () => {
        const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
            l10n?: string;
        };

        expect(manifest.l10n).toBe("./l10n");
    });
});
