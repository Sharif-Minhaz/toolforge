import { z } from "zod";

import { defineMcpTool } from "@/modules/mcp/domain/define-tool";
import { refuse } from "@/modules/mcp/domain/result";

/**
 * Stands in for `mcp/tools/catalog.ts` inside the extension bundle only.
 *
 * The real adapter bundles the whole English catalogue to list the toolbox for a
 * model. The extension lists the toolbox itself, in its own tree, and does not
 * offer this operation as a command, so all it needs is something with the same
 * name for the registry to collect.
 */
export const catalogListTool = defineMcpTool({
    toolId: "catalog",
    verb: "list",
    title: "List ToolForge tools",
    description: "Not available in the extension; the Tools view lists every tool.",
    kind: "offline",
    inputSchema: z.object({}),
    run: () => refuse("not_in_extension", "The Tools view lists every tool."),
});
