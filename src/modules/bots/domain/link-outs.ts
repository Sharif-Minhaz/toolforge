import { classifySurfaces } from "@/modules/mcp/domain/surfaces";
import type { McpTool } from "@/modules/mcp/types";
import { getTools } from "@/modules/tools/domain/tool-catalog";
import type { ToolCategory, ToolId } from "@/modules/tools/types";

/**
 * The tools a chat cannot run, which still answer.
 *
 * Image tools, the hardware testers and the studios need pixels, a device or a
 * browser cookie. Rather than leaving them out, `/image_compressor` replies with
 * a button to the page, so `/tools` lists the whole catalogue and a person who
 * asks for something ToolForge does is never told it does not exist.
 */

export type LinkOut = {
    readonly toolId: ToolId;
    /** The typed command: `image_compressor`. */
    readonly command: string;
    readonly href: string;
    readonly category: ToolCategory;
};

export function buildLinkOuts(tools: readonly McpTool[]): readonly LinkOut[] {
    const catalogue = getTools();
    const { entries } = classifySurfaces(
        tools,
        catalogue.map((tool) => tool.id),
    );
    const outside = entries.filter((entry) => entry.tier === "browser" || entry.tier === "linkOut");

    return outside.flatMap((entry) => {
        const tool = catalogue.find((candidate) => candidate.id === entry.toolId);

        return tool === undefined
            ? []
            : [
                  {
                      toolId: tool.id,
                      command: tool.id.replaceAll("-", "_"),
                      href: tool.href,
                      category: tool.category,
                  },
              ];
    });
}
