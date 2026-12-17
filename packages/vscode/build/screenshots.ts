import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

/**
 * `bun run screenshots` — the listing's pictures, from captures to what the README shows.
 *
 * Drop full-size PNG captures in `screenshots-src/`, named as below, and this writes each as a
 * WebP no wider than 1280 px to `docs/screenshots/`. Neither folder ships in the VSIX
 * (`.vscodeignore`); the README's relative links are rewritten to the repository's `main` at
 * packaging time, so the pictures load from GitHub on both marketplaces once they are pushed.
 * Needs ImageMagick (`magick` or `convert`) on this machine; it is a one-off, not a CI step.
 */

export const SCREENSHOTS = [
    { name: "workbench", shows: "The Workbench in the sidebar: favourites, recent, categories" },
    { name: "search", shows: "The Workbench search filtering the tools" },
    {
        name: "tool-panel",
        shows: "A tool in the editor area: input from the selection, result, actions",
    },
    {
        name: "file-menu",
        shows: "A picture right-clicked in the Explorer, with the ToolForge submenu open",
    },
    { name: "jwt", shows: "JWT decode with header and payload" },
    { name: "image-studio", shows: "An image tool with a picture loaded and its result" },
] as const;

const root = join(import.meta.dir, "..");
const source = join(root, "screenshots-src");
const target = join(root, "docs", "screenshots");
const MAX_WIDTH = 1280;
const QUALITY = 82;

function imageMagick(): string {
    for (const binary of ["magick", "convert"]) {
        if (Bun.spawnSync(["which", binary]).exitCode === 0) {
            return binary;
        }
    }

    throw new Error("ImageMagick is not installed (looked for `magick` and `convert`).");
}

if (import.meta.main) {
    const missing = SCREENSHOTS.filter(({ name }) => !existsSync(join(source, `${name}.png`)));

    if (missing.length > 0) {
        process.stderr.write(
            `Missing in ${source}:\n${missing.map(({ name, shows }) => `  ${name}.png — ${shows}`).join("\n")}\n`,
        );
        process.exit(1);
    }

    const tool = imageMagick();

    mkdirSync(target, { recursive: true });

    for (const { name } of SCREENSHOTS) {
        const out = join(target, `${name}.webp`);
        const result = Bun.spawnSync([
            tool,
            join(source, `${name}.png`),
            "-resize",
            `${MAX_WIDTH}x>`,
            "-strip",
            "-quality",
            String(QUALITY),
            out,
        ]);

        if (result.exitCode !== 0) {
            throw new Error(`${name}: ${result.stderr.toString().trim()}`);
        }

        process.stdout.write(`${out}: ${Bun.file(out).size} bytes\n`);
    }
}
