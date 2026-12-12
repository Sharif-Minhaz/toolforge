import bn from "@/messages/bn.json";
import en from "@/messages/en.json";
import { MCP_TOOLS } from "@/modules/mcp/tools";
import { getTools } from "@/modules/tools/domain/tool-catalog";
import type { ToolCategory, ToolId } from "@/modules/tools/types";

import type { BotLanguage } from "./chrome";
import { buildLinkOuts } from "./link-outs";
import { buildOperations, categoriesOf } from "./operations";

/**
 * The registry as both bots use it: built once from `MCP_TOOLS` and the site's
 * catalogue, so a tool added there reaches every chat with no list to edit
 * here (CLAUDE.md rule 20a).
 */

const categories = new Map<ToolId, ToolCategory>(
    getTools().map((tool) => [tool.id, tool.category]),
);

export const BOT_OPERATIONS = buildOperations(
    MCP_TOOLS,
    (toolId) => categories.get(toolId) ?? null,
);

export const BOT_LINK_OUTS = buildLinkOuts(MCP_TOOLS);

type Named = Readonly<Record<string, unknown>>;

function nameIn(table: Named, key: string): string | null {
    const entry = table[key];

    if (typeof entry !== "object" || entry === null || !("name" in entry)) {
        return null;
    }

    return typeof entry.name === "string" ? entry.name : null;
}

const TOOL_NAMES: Readonly<Record<BotLanguage, Named>> = {
    en: en.tools,
    bn: bn.tools,
};

const CATEGORY_NAMES: Readonly<Record<BotLanguage, Named>> = {
    en: en.categories,
    bn: bn.categories,
};

/** A tool's display name in the person's language, falling back to English. */
export function toolName(language: BotLanguage, toolId: ToolId): string {
    return nameIn(TOOL_NAMES[language], toolId) ?? nameIn(TOOL_NAMES.en, toolId) ?? toolId;
}

export function categoryName(language: BotLanguage, category: ToolCategory): string {
    return (
        nameIn(CATEGORY_NAMES[language], category) ??
        nameIn(CATEGORY_NAMES.en, category) ??
        category
    );
}

/** Every category a person can open: those with a runnable tool, and those with only a page. */
export function allCategories(): readonly ToolCategory[] {
    return [
        ...new Set([
            ...categoriesOf(BOT_OPERATIONS),
            ...BOT_LINK_OUTS.map((linkOut) => linkOut.category),
        ]),
    ];
}

/** The page of a tool on the site, or `null` for an id the catalogue does not know. */
export function hrefOf(toolId: ToolId): string | null {
    return getTools().find((tool) => tool.id === toolId)?.href ?? null;
}
