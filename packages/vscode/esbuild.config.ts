import { bundleExtension, bundleWebview, copyExtensionAssets } from "./build/bundle";

const minify = process.argv.includes("--minify");

const [extension, webview] = await Promise.all([
    bundleExtension({ packageRoot: import.meta.dir, minify }),
    bundleWebview({ packageRoot: import.meta.dir, minify }),
]);

copyExtensionAssets(import.meta.dir);

for (const [name, result] of [
    ["extension", extension],
    ["webview", webview],
] as const) {
    const bytes = Object.values(result.metafile?.outputs ?? {}).reduce(
        (sum, output) => sum + output.bytes,
        0,
    );

    process.stdout.write(`${name}: ${bytes} bytes${minify ? " (minified)" : ""}\n`);
}
