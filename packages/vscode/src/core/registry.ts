import type { z } from "zod";

import { classifySurfaces } from "@/modules/mcp/domain/surfaces";
import { MCP_TOOLS } from "@/modules/mcp/tools";
import type { McpTool, McpToolOutcome } from "@/modules/mcp/types";
import { TOOL_IDS } from "@/modules/tools/types";

/**
 * What the extension offers, read from the registry the site and the bots read.
 *
 * Nothing here is a list of tools. Adding, renaming or removing one is done in
 * `src/modules/mcp/tools/` (and, for a tool MCP leaves out, in
 * `mcp/domain/surfaces.ts`); the commands, the manifest and the tree follow, and
 * a test fails when they do not.
 */

export type ExtensionOperation = {
    /** `toolforge_base64_convert` — the registry's name, also the command's stem. */
    readonly name: string;
    readonly toolId: McpTool["toolId"];
    readonly title: string;
    readonly description: string;
    readonly kind: McpTool["kind"];
    readonly schema: z.ZodObject<z.ZodRawShape>;
    readonly run: (args: unknown) => Promise<McpToolOutcome>;
};

/**
 * `toolforge_catalog_list` lists the toolbox for a model. The extension has its
 * own tree of the same catalogue, so offering it as a command would be a second
 * way to read the same list, and it is the one adapter that bundles the whole
 * English catalogue to do it.
 */
const NOT_OFFERED = new Set<string>(["catalog"]);

function toOperation(tool: McpTool): ExtensionOperation {
    return {
        name: tool.name,
        toolId: tool.toolId,
        title: tool.title,
        description: tool.description,
        kind: tool.kind,
        schema: tool.inputSchema,
        run: tool.run,
    };
}

export const EXTENSION_OPERATIONS: readonly ExtensionOperation[] = MCP_TOOLS.filter(
    (tool) => !NOT_OFFERED.has(tool.toolId),
).map(toOperation);

/** Tier A: runs on this machine, with no network. */
export const LOCAL_OPERATIONS = EXTENSION_OPERATIONS.filter(
    (operation) => operation.kind === "offline",
);

/** Tier B: needs ToolForge's server and a signed-in caller. */
export const NETWORK_OPERATIONS = EXTENSION_OPERATIONS.filter(
    (operation) => operation.kind === "network",
);

export const SURFACE_CLASSIFICATION = classifySurfaces(MCP_TOOLS, TOOL_IDS);

export function findOperation(name: string): ExtensionOperation | undefined {
    return EXTENSION_OPERATIONS.find((operation) => operation.name === name);
}
