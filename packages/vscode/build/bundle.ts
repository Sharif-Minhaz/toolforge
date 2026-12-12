import { build, type BuildResult, type Plugin } from "esbuild";
import { copyFileSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * How the extension is bundled, shared by the build and by the test that
 * inspects the result.
 *
 * Two things are replaced on the way in, both found by the Phase 0 spike:
 *
 * - **The five server-only repositories** the network adapters import lazily.
 *   esbuild follows a dynamic import, so without this the bundle reaches Prisma,
 *   `pg`, `server-only` and 92 files of `next` — 16.7 MB, none of which the
 *   extension may run. The stubs throw, and nothing in the extension calls them:
 *   network tools go to the server instead.
 * - **The catalogue adapter**, which bundles the whole English catalogue to name
 *   tools the extension already names in its own tree.
 *
 * `SITE_URL` is fixed at build time: left alone it falls back to
 * `http://localhost:3000` outside production, and every address a tool printed
 * would point at the author's machine.
 */

const REPOSITORY_STUBS: Readonly<Record<string, readonly string[]>> = {
    "@/modules/domain-inspector/repository/inspect": ["runInspection"],
    "@/modules/ip-globe/repository/route": ["runRoute"],
    "@/modules/link-preview/repository/inspect": ["runPreviewInspection"],
    "@/modules/subdomain-lookup/repository/lookup": ["runSubdomainLookup"],
    "@/modules/zakat/repository/prices": ["getPriceSnapshot"],
};

const PRODUCTION_ORIGIN = "https://toolforge.minhaz.bond";

function stubServerRepositories(): Plugin {
    return {
        name: "stub-server-repositories",
        setup(builder) {
            builder.onResolve({ filter: /^@\/modules\/.*\/repository\// }, (args) =>
                REPOSITORY_STUBS[args.path] === undefined
                    ? undefined
                    : { path: args.path, namespace: "server-stub" },
            );
            builder.onLoad({ filter: /.*/, namespace: "server-stub" }, (args) => ({
                loader: "js",
                contents: (REPOSITORY_STUBS[args.path] ?? [])
                    .map(
                        (name) =>
                            `export const ${name} = () => { throw new Error("${name} runs on the server"); };`,
                    )
                    .join("\n"),
            }));
        },
    };
}

/**
 * The PDF engine finds its `.wasm` with `new URL("../../../../node_modules/…", import.meta.url)`,
 * which is right for the site's bundler and nonsense in a CommonJS file inside a
 * VSIX, where `import.meta` is empty. The engine is read as source and the two
 * places are rewritten: the URL base becomes this file's own location and the path
 * becomes `./qpdf.wasm`, which `copyExtensionAssets` puts beside it.
 *
 * It throws if the text it expects is not there, so a reworked engine fails the
 * build instead of shipping a Protect PDF that cannot find its engine.
 */
const ENGINE_WASM_PATH = '"../../../../node_modules/@neslinesli93/qpdf-wasm/dist/qpdf.wasm"';

function patchPdfEngine(): Plugin {
    return {
        name: "patch-pdf-engine",
        setup(builder) {
            builder.onLoad({ filter: /protect-pdf[\\/]domain[\\/]engine\.ts$/ }, (args) => {
                const source = readFileSync(args.path, "utf8");

                if (!source.includes(ENGINE_WASM_PATH) || !source.includes("import.meta.url")) {
                    throw new Error(
                        "protect-pdf/domain/engine.ts no longer matches what the bundle patches",
                    );
                }

                return {
                    loader: "ts",
                    contents: source
                        .replace(ENGINE_WASM_PATH, '"./qpdf.wasm"')
                        .replaceAll("import.meta.url", "__extensionUrl"),
                };
            });
        },
    };
}

/** Files that must sit beside `extension.js` for it to run. */
export function copyExtensionAssets(packageRoot: string): void {
    const repoRoot = join(packageRoot, "..", "..");

    mkdirSync(join(packageRoot, "dist"), { recursive: true });
    copyFileSync(
        join(repoRoot, "node_modules", "@neslinesli93", "qpdf-wasm", "dist", "qpdf.wasm"),
        join(packageRoot, "dist", "qpdf.wasm"),
    );

    // The PDF converter's font packs (Bengali, monospace) and their licences. The
    // site serves these from `public/fonts`; the extension has no such folder, so
    // they travel beside the bundle and `activate` points the converter at them.
    const fonts = join(repoRoot, "public", "fonts");
    const target = join(packageRoot, "dist", "fonts");

    mkdirSync(target, { recursive: true });

    for (const name of readdirSync(fonts)) {
        copyFileSync(join(fonts, name), join(target, name));
    }
}

export type BundleOptions = {
    readonly packageRoot: string;
    readonly outfile?: string;
    readonly minify?: boolean;
    readonly write?: boolean;
};

export function bundleExtension(options: BundleOptions): Promise<BuildResult> {
    const repoRoot = join(options.packageRoot, "..", "..");

    return build({
        entryPoints: [join(options.packageRoot, "src", "extension.ts")],
        outfile: options.outfile ?? join(options.packageRoot, "dist", "extension.js"),
        bundle: true,
        platform: "node",
        format: "cjs",
        target: "node20",
        metafile: true,
        minify: options.minify ?? false,
        write: options.write ?? true,
        logLevel: "error",
        alias: { "@": join(repoRoot, "src") },
        external: ["vscode"],
        banner: {
            js: 'const __extensionUrl = require("node:url").pathToFileURL(__filename).href;',
        },
        define: {
            "process.env.VERCEL_ENV": '"production"',
            "process.env.NEXT_PUBLIC_SITE_URL": JSON.stringify(PRODUCTION_ORIGIN),
        },
        plugins: [
            stubServerRepositories(),
            stubCatalogueAdapter(packageRootStub(options.packageRoot)),
            patchPdfEngine(),
        ],
    });
}

function packageRootStub(packageRoot: string): string {
    return join(packageRoot, "src", "stubs", "catalog.ts");
}

function stubCatalogueAdapter(stubPath: string): Plugin {
    return {
        name: "stub-catalogue-adapter",
        setup(builder) {
            builder.onResolve({ filter: /^\.\/catalog$/ }, (args) =>
                args.importer.endsWith(join("mcp", "tools", "index.ts"))
                    ? { path: stubPath }
                    : undefined,
            );
        },
    };
}

/**
 * The Workbench page: one script and one stylesheet, for the browser inside a
 * webview. It carries the Preact app, the site's tokenizers and the message
 * schemas, and nothing that runs a tool.
 */
export function bundleWebview(options: BundleOptions): Promise<BuildResult> {
    const repoRoot = join(options.packageRoot, "..", "..");

    return build({
        entryPoints: { webview: join(options.packageRoot, "webview", "main.tsx") },
        outdir:
            options.outfile === undefined
                ? join(options.packageRoot, "dist")
                : join(options.outfile, ".."),
        bundle: true,
        platform: "browser",
        format: "iife",
        target: "es2022",
        jsx: "automatic",
        jsxImportSource: "preact",
        metafile: true,
        minify: options.minify ?? false,
        write: options.write ?? true,
        logLevel: "error",
        alias: { "@": join(repoRoot, "src") },
    });
}
