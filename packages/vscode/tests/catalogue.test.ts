import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { BROWSER_ONLY_TOOL_IDS, LINK_OUT_TOOL_IDS } from "@/modules/mcp/domain/surfaces";

import { buildCatalogue, buildTreeIcons } from "../build/catalogue";
import { searchTools } from "../src/core/catalogue";
import { findOperation } from "../src/core/registry";
import { STUDIOS } from "../src/core/studios";

const committed = JSON.parse(
    readFileSync(join(import.meta.dir, "..", "src", "generated", "catalogue.json"), "utf8"),
) as ReturnType<typeof buildCatalogue>;

// A tool added, renamed, reworded or removed on the site fails here until
// `bun run manifest` is run inside packages/vscode (CLAUDE.md rule 20a).
describe("the committed catalogue is what the site generates", () => {
    const generated = buildCatalogue();

    test("matches", () => {
        expect(committed).toEqual(generated);
    });

    test("every tool has both languages", () => {
        for (const tool of generated.tools) {
            expect(tool.name.en, tool.id).not.toBe("");
            expect(tool.name.bn, tool.id).not.toBe("");
        }
    });

    test("every operation it names exists in the registry", () => {
        for (const tool of generated.tools) {
            for (const name of tool.operations) {
                expect(findOperation(name), `${tool.id} → ${name}`).toBeDefined();
            }
        }
    });

    test("every tool sits in a known category", () => {
        const known = new Set(generated.categories.map((category) => category.id));

        for (const tool of generated.tools) {
            expect(known.has(tool.category), tool.id).toBe(true);
        }
    });

    test("a local tool has a local operation, a link-out tool has none", () => {
        for (const tool of generated.tools) {
            const kinds = tool.operations.map((name) => findOperation(name)?.kind);

            if (tool.tier === "local") {
                // Either a tool that runs in the host, or one the Workbench does itself.
                expect(tool.studio !== null || kinds.includes("offline"), tool.id).toBe(true);
            }

            if (tool.studio !== null) {
                expect(tool.operations, tool.id).toEqual([]);
            }

            if (tool.tier === "opensSite") {
                expect(tool.operations, tool.id).toEqual([]);
            }
        }
    });

    test("search matches either language and the id", () => {
        expect(searchTools(generated.tools, "base64").length).toBeGreaterThan(0);
        expect(searchTools(generated.tools, "   ")).toEqual(generated.tools);
        expect(searchTools(generated.tools, "zzzz-no-such-tool")).toEqual([]);
    });

    test("every studio is a real tool the bots still treat as browser-only or a link out", () => {
        for (const id of Object.keys(STUDIOS)) {
            expect(generated.tools.find((tool) => tool.id === id)?.studio, id).toBe(STUDIOS[id]);
            const botsSend = [...BROWSER_ONLY_TOOL_IDS, ...LINK_OUT_TOOL_IDS] as readonly string[];
            expect(botsSend.includes(id), id).toBe(true);
        }
    });

    test("every tool has an icon drawn, and a file for the tree in both themes", () => {
        const files = buildTreeIcons(generated);

        for (const tool of generated.tools) {
            expect(generated.icons[tool.icon], tool.id).toContain("<");
            expect(files[`${tool.icon}.light.svg`], tool.id).toBeString();
            expect(files[`${tool.icon}.dark.svg`], tool.id).toBeString();
        }
    });

    test("the committed tree icons are what the catalogue generates", () => {
        const dir = join(import.meta.dir, "..", "media", "tool-icons");

        for (const [name, content] of Object.entries(buildTreeIcons(generated))) {
            expect(readFileSync(join(dir, name), "utf8"), name).toBe(content);
        }
    });

    test("an icon is the site's own, drawn with the editor's colour on the page", () => {
        for (const markup of Object.values(generated.icons)) {
            expect(markup).not.toContain("<svg");
            expect(markup).not.toContain("M0 0h24v24H0z");
        }
    });
});
