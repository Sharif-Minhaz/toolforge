import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { buildCatalogue, buildTreeIcons } from "../packages/vscode/build/catalogue";
import { buildManifest } from "../packages/vscode/build/manifest";

/**
 * Writes the generated parts of `packages/vscode/package.json`, the two
 * `package.nls*.json` files and `src/generated/catalogue.json`. Run with `bun run manifest` inside the package.
 *
 * The committed files are what the marketplaces read, and a test fails when they
 * are not what this would write, so run it whenever a tool is added, renamed or
 * removed (CLAUDE.md rule 20a).
 */

const root = join(import.meta.dir, "..", "packages", "vscode");
const manifestPath = join(root, "package.json");

const manifest = buildManifest();
const current = JSON.parse(readFileSync(manifestPath, "utf8")) as Record<string, unknown>;

writeFileSync(
    manifestPath,
    `${JSON.stringify({ ...current, contributes: manifest.contributes }, null, 4)}\n`,
);
writeFileSync(join(root, "package.nls.json"), `${JSON.stringify(manifest.nls.en, null, 4)}\n`);
writeFileSync(join(root, "package.nls.bn.json"), `${JSON.stringify(manifest.nls.bn, null, 4)}\n`);

const catalogue = buildCatalogue();

mkdirSync(join(root, "src", "generated"), { recursive: true });
writeFileSync(
    join(root, "src", "generated", "catalogue.json"),
    `${JSON.stringify(catalogue, null, 4)}\n`,
);

for (const [name, files] of Object.entries(buildTreeIcons(catalogue))) {
    mkdirSync(join(root, "media", "tool-icons"), { recursive: true });
    writeFileSync(join(root, "media", "tool-icons", name), files);
}

process.stdout.write(`wrote ${manifest.contributes.commands.length} commands\n`);
