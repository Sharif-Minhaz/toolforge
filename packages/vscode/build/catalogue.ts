import bn from "@/messages/bn.json";
import en from "@/messages/en.json";
import { classifySurfaces } from "@/modules/mcp/domain/surfaces";
import { MCP_TOOLS } from "@/modules/mcp/tools";
import { getTools } from "@/modules/tools/domain/tool-catalog";
import { TOOL_ICONS } from "@/modules/tools/components/tool-icons";
import { TOOL_CATEGORIES } from "@/modules/tools/types";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import type { CatalogueData, CatalogueTool } from "../src/core/catalogue";
import { isStudioKind, needsInternet, needsSignIn, STUDIOS } from "../src/core/studios";

/**
 * The site's catalogue, cut down to what the extension shows and written to
 * `src/generated/catalogue.json`.
 *
 * Generated rather than imported because importing `tool-catalog.ts` and the
 * message files would put the whole site catalogue into the bundle; this keeps
 * names, descriptions and categories for both languages and nothing else. A test
 * regenerates it in memory and compares, so a tool added, renamed or reworded on
 * the site fails the extension's tests until this is rewritten (CLAUDE.md rule
 * 20a).
 */

type Messages = {
    readonly categories: Readonly<Record<string, { readonly name: string }>>;
    readonly tools: Readonly<
        Record<string, { readonly name?: string; readonly description?: string }>
    >;
};

const messages: Readonly<Record<"en" | "bn", Messages>> = {
    en: en as unknown as Messages,
    bn: bn as unknown as Messages,
};

/** The inside of the site's icon as drawn at its own stroke weight, without the invisible bounding box. */
function iconMarkup(name: keyof typeof TOOL_ICONS): string {
    const svg = renderToStaticMarkup(createElement(TOOL_ICONS[name], { stroke: 1.75 }));
    const inner = svg.slice(svg.indexOf(">") + 1, svg.lastIndexOf("</svg>"));

    return inner.replace(/<path stroke="none" d="M0 0h24v24H0z" fill="none"\/>/, "");
}

export function buildCatalogue(): CatalogueData {
    const { entries } = classifySurfaces(
        MCP_TOOLS,
        getTools().map((tool) => tool.id),
    );
    const byId = new Map(entries.map((entry) => [entry.toolId, entry]));

    const tools: CatalogueTool[] = [];

    for (const tool of getTools()) {
        const entry = byId.get(tool.id);

        if (entry === undefined || entry.tier === "excluded") {
            continue;
        }

        const studio = STUDIOS[tool.id] ?? null;
        const tier =
            studio !== null
                ? isStudioKind(studio) && needsSignIn(studio)
                    ? "signIn"
                    : isStudioKind(studio) && needsInternet(studio)
                      ? "online"
                      : "local"
                : entry.tier === "mcp"
                  ? entry.offlineOperations.length > 0
                      ? "local"
                      : "signIn"
                  : "opensSite";

        tools.push({
            id: tool.id,
            href: tool.href,
            category: tool.category,
            tier,
            icon: tool.icon,
            studio,
            name: {
                en: messages.en.tools[tool.id]?.name ?? tool.id,
                bn: messages.bn.tools[tool.id]?.name ?? tool.id,
            },
            description: {
                en: messages.en.tools[tool.id]?.description ?? "",
                bn: messages.bn.tools[tool.id]?.description ?? "",
            },
            operations: [...entry.offlineOperations, ...entry.networkOperations],
        });
    }

    const icons: Record<string, string> = {};

    for (const tool of tools) {
        icons[tool.icon] = iconMarkup(tool.icon as keyof typeof TOOL_ICONS);
    }

    return {
        icons,
        categories: TOOL_CATEGORIES.map((id) => ({
            id,
            name: {
                en: messages.en.categories[id]?.name ?? id,
                bn: messages.bn.categories[id]?.name ?? id,
            },
        })),
        tools,
    };
}

/**
 * One SVG file per icon per theme kind, for the Tools tree, which cannot take a
 * `currentColor` icon the way the page can: VS Code wants a file for light and a
 * file for dark. Keyed by file name.
 */
export const TREE_ICON_COLOURS = { light: "#424242", dark: "#C5C5C5" } as const;

export function buildTreeIcons(catalogue: CatalogueData): Readonly<Record<string, string>> {
    const files: Record<string, string> = {};

    for (const [name, inner] of Object.entries(catalogue.icons)) {
        for (const [kind, colour] of Object.entries(TREE_ICON_COLOURS)) {
            files[`${name}.${kind}.svg`] =
                `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="${colour}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>\n`;
        }
    }

    return files;
}
