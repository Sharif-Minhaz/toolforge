/**
 * The catalogue as the extension carries it: names, descriptions, categories and
 * where each tool runs, for both languages.
 *
 * The data is generated from the site (`build/catalogue.ts`) and committed, so
 * nothing here imports the site's catalogue or its message files.
 */

export type Localised = { readonly en: string; readonly bn: string };

/**
 * - `local` — runs in this process, offline.
 * - `online` — needs the internet but no sign-in (the address the server sees, a speed test).
 * - `signIn` — runs on ToolForge's server and needs a signed-in caller.
 * - `opensSite` — the browser does the work; the extension opens the page.
 */
export type Tier = "local" | "online" | "signIn" | "opensSite";

export type CatalogueTool = {
    readonly id: string;
    readonly href: string;
    readonly category: string;
    readonly tier: Tier;
    /** A key into `CatalogueData.icons`: the site's own icon for this tool. */
    readonly icon: string;
    /** Set when the Workbench itself does the work, in the webview, offline. */
    readonly studio: string | null;
    readonly name: Localised;
    readonly description: Localised;
    /** MCP operation names for this tool, local ones first. */
    readonly operations: readonly string[];
};

export type CatalogueData = {
    readonly categories: readonly { readonly id: string; readonly name: Localised }[];
    readonly tools: readonly CatalogueTool[];
    /**
     * The site's Tabler icons, by the catalogue's icon key, as the inside of a
     * 24 × 24 `<svg>` drawn with `currentColor`. Rendered at build time from the
     * same components the site uses, so the two cannot drift apart.
     */
    readonly icons: Readonly<Record<string, string>>;
};

export type Language = keyof Localised;

export function pick(value: Localised, language: Language): string {
    return value[language] === "" ? value.en : value[language];
}

/** Which tools match a search, matching names in both languages and the id. */
export function searchTools(
    tools: readonly CatalogueTool[],
    query: string,
): readonly CatalogueTool[] {
    const needle = query.trim().toLowerCase();

    if (needle === "") {
        return tools;
    }

    return tools.filter(
        (tool) =>
            tool.id.includes(needle) ||
            tool.name.en.toLowerCase().includes(needle) ||
            tool.name.bn.toLowerCase().includes(needle) ||
            tool.description.en.toLowerCase().includes(needle),
    );
}
