import type { ToolId } from "@/modules/tools/types";

import type { McpTool } from "../types";

/**
 * How each catalogue tool reaches the surfaces that sit beside the site: the
 * VS Code extension, the Discord bot and the Telegram bot.
 *
 * All three are adapters over `MCP_TOOLS`, so a tool that has an MCP adapter
 * reaches them through its registry entry and needs nothing written here. What
 * is written here is the other half — the tools MCP leaves out — because
 * "absent from the registry" is not an answer a surface can act on. It needs to
 * know whether to open the page, or to say nothing at all.
 *
 * **Every catalogue tool is classified exactly once**, and a test fails when one
 * is not. That test is how CLAUDE.md rule 20a is enforced: adding, renaming or
 * removing a tool without telling the surfaces breaks the build, instead of
 * leaving a surface to describe a smaller or older ToolForge.
 *
 * The reasons each tool is outside MCP are in `tools/index.ts`; they are not
 * restated here.
 */

/**
 * Tier C. Works on pixels, a PDF or the screen itself in the reader's browser.
 * The surfaces open the page. The extension may run some locally later.
 */
export const BROWSER_ONLY_TOOL_IDS = [
    "image-compressor",
    "image-converter",
    "image-resizer",
    "image-filters",
    "color-extractor",
    "image-splitter",
    "image-combiner",
    "image-redact",
    "fisheye-filter",
    "screenshot-editor",
    "signature-generator",
    "handwriting-generator",
    "blur-placeholder",
    "favicon-generator",
    "protect-pdf",
    "background-remover",
    "image-to-text",
    "speed-reader",
] as const satisfies readonly ToolId[];

/**
 * Tier D. Tests the reader's own hardware, needs a browser cookie, or spends an
 * API budget — so nothing a surface does can beat opening the page.
 */
export const LINK_OUT_TOOL_IDS = [
    "keyboard-tester",
    "mouse-tester",
    "screen-tester",
    "refresh-rate-tester",
    "webcam-tester",
    "mic-tester",
    "my-ip",
    "speed-test",
    "mock-server",
    "json-server",
    "graphql-server",
    "shortener",
    "text-to-speech",
    "watermark-remover",
] as const satisfies readonly ToolId[];

/** Not offered anywhere, for the reason its MCP exclusion gives. */
export const EXCLUDED_TOOL_IDS = ["port-scanner"] as const satisfies readonly ToolId[];

export type SurfaceTier = "mcp" | "browser" | "linkOut" | "excluded";

export type SurfaceEntry = {
    readonly toolId: ToolId;
    readonly tier: SurfaceTier;
    /** MCP operations that run on this machine, in registry order. */
    readonly offlineOperations: readonly string[];
    /** MCP operations that need the server, in registry order. */
    readonly networkOperations: readonly string[];
};

export type SurfaceClassification = {
    readonly entries: readonly SurfaceEntry[];
    /** Everything wrong, reported together; empty when the catalogue is fully classified. */
    readonly problems: readonly string[];
};

/**
 * Classifies every id in `toolIds` against the registry and the three lists.
 *
 * Returns problems rather than throwing, because the caller is a test and a
 * build step: a missing tool is a defect to report with all its siblings.
 */
export function classifySurfaces(
    tools: readonly McpTool[],
    toolIds: readonly ToolId[],
): SurfaceClassification {
    const problems: string[] = [];
    const known = new Set<string>(toolIds);

    const lists: readonly (readonly [Exclude<SurfaceTier, "mcp">, readonly string[]])[] = [
        ["browser", BROWSER_ONLY_TOOL_IDS],
        ["linkOut", LINK_OUT_TOOL_IDS],
        ["excluded", EXCLUDED_TOOL_IDS],
    ];

    const outside = new Map<string, Exclude<SurfaceTier, "mcp">>();

    for (const [tier, ids] of lists) {
        for (const id of ids) {
            if (!known.has(id)) {
                problems.push(`${id} is listed as ${tier} but is not a catalogue tool`);
            }

            const already = outside.get(id);

            if (already !== undefined) {
                problems.push(`${id} is listed twice: ${already} and ${tier}`);
            }

            outside.set(id, tier);
        }
    }

    const entries: SurfaceEntry[] = [];

    for (const toolId of toolIds) {
        const operations = tools.filter((tool) => tool.toolId === toolId);
        const tier = outside.get(toolId);

        if (operations.length > 0 && tier !== undefined) {
            problems.push(`${toolId} has MCP operations and is also listed as ${tier}`);
        }

        if (operations.length === 0 && tier === undefined) {
            problems.push(
                `${toolId} is not classified: give it an MCP adapter, or list it as browser, link-out or excluded`,
            );
        }

        entries.push({
            toolId,
            tier: operations.length > 0 ? "mcp" : (tier ?? "excluded"),
            offlineOperations: operations
                .filter((tool) => tool.kind === "offline")
                .map((tool) => tool.name),
            networkOperations: operations
                .filter((tool) => tool.kind === "network")
                .map((tool) => tool.name),
        });
    }

    return { entries, problems };
}
