import { describe, expect, test } from "bun:test";
import { join } from "node:path";

import { bundleExtension, bundleWebview } from "../build/bundle";

// What the Phase 0 spike found, kept as a test: the extension must never reach
// the server side of the app, because anyone can unzip a VSIX.
const FORBIDDEN: readonly RegExp[] = [
    /node_modules\/server-only\//,
    /node_modules\/@prisma\//,
    /node_modules\/@supabase\//,
    /node_modules\/next\//,
    /node_modules\/react(-dom)?\//,
    /node_modules\/pg\//,
    /src\/lib\/prisma/,
    /src\/lib\/supabase/,
    /src\/generated\/prisma/,
    /\/repository\//,
    /src\/messages\/en\.json/,
];

describe("the extension bundle", () => {
    test("reaches nothing on the server side of the app", async () => {
        const result = await bundleExtension({
            packageRoot: join(import.meta.dir, ".."),
            write: false,
            outfile: join(import.meta.dir, "..", "dist", "extension.js"),
        });

        const inputs = Object.keys(result.metafile?.inputs ?? {}).filter(
            (input) => !input.startsWith("server-stub:"),
        );

        for (const pattern of FORBIDDEN) {
            expect(
                inputs.filter((input) => pattern.test(input)),
                String(pattern),
            ).toEqual([]);
        }
    }, 60_000);

    test("never imports the node network modules", async () => {
        const result = await bundleExtension({
            packageRoot: join(import.meta.dir, ".."),
            write: false,
            outfile: join(import.meta.dir, "..", "dist", "extension.js"),
        });

        const externals = new Set<string>();

        for (const input of Object.values(result.metafile?.inputs ?? {})) {
            for (const entry of input.imports) {
                if (entry.external === true) {
                    externals.add(entry.path.replace(/^node:/, ""));
                }
            }
        }

        for (const forbidden of ["dns", "dns/promises", "net", "tls", "http", "https", "http2"]) {
            expect(externals.has(forbidden), forbidden).toBe(false);
        }
    }, 60_000);

    test("the webview page carries no server code and no node module", async () => {
        const result = await bundleWebview({
            packageRoot: join(import.meta.dir, ".."),
            write: false,
            outfile: join(import.meta.dir, "..", "dist", "webview.js"),
        });

        const inputs = Object.keys(result.metafile?.inputs ?? {});

        for (const pattern of FORBIDDEN) {
            expect(
                inputs.filter((input) => pattern.test(input)),
                String(pattern),
            ).toEqual([]);
        }

        // Tools run in the extension host. The page may carry the site's pure pixel code for
        // the image studios, and nothing that renders, acts or reaches a repository.
        expect(
            inputs.filter((input) =>
                /src\/modules\/[^/]+\/(components|actions|repository|app)\//.test(input),
            ),
        ).toEqual([]);
        expect(inputs.filter((input) => /src\/modules\/mcp\//.test(input))).toEqual([]);

        // `<runtime>` is a dynamic `import(url)` the page resolves itself: the model runtime
        // imports the script it fetched, which only the model tab's policy allows. A real module
        // left external (a node built-in, a package) would have a path of its own.
        for (const input of Object.values(result.metafile?.inputs ?? {})) {
            expect(
                input.imports.filter(
                    (entry) => entry.external === true && entry.path !== "<runtime>",
                ),
            ).toEqual([]);
        }
    }, 60_000);
});
