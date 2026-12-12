import { useState } from "preact/hooks";

import type { ToolView } from "../src/core/messages";
import { Glyph } from "./Glyph";
import type { Language, StringKey } from "./strings";

type Props = {
    tools: readonly ToolView[];
    categories: readonly { id: string; name: string }[];
    icons: Readonly<Record<string, string>>;
    favourites: readonly string[];
    recent: readonly string[];
    language: Language;
    onOpen: (toolId: string) => void;
    label: (key: StringKey) => string;
};

function matches(tool: ToolView, needle: string): boolean {
    return (
        tool.id.includes(needle) ||
        tool.name.toLowerCase().includes(needle) ||
        tool.description.toLowerCase().includes(needle)
    );
}

function tierLabel(tool: ToolView, label: Props["label"]): string {
    switch (tool.tier) {
        case "local":
            return label("local");
        case "online":
            return label("online");
        case "signIn":
            return label("signIn");
        case "opensSite":
            return label("opensSite");
    }
}

function ToolRow({
    tool,
    icons,
    onOpen,
    label,
}: {
    tool: ToolView;
    icons: Props["icons"];
    onOpen: Props["onOpen"];
    label: Props["label"];
}) {
    return (
        <li>
            <button type="button" class="row" onClick={() => onOpen(tool.id)}>
                <Glyph svg={icons[tool.icon]} />
                <span class="row-name">{tool.name}</span>
                <span class={`row-tier tier-${tool.tier}`}>{tierLabel(tool, label)}</span>
            </button>
        </li>
    );
}

function Section({
    title,
    tools,
    icons,
    onOpen,
    label,
}: { title: string; tools: readonly ToolView[] } & Pick<Props, "icons" | "onOpen" | "label">) {
    if (tools.length === 0) {
        return null;
    }

    return (
        <section class="section">
            <h2>{title}</h2>
            <ul class="list">
                {tools.map((tool) => (
                    <ToolRow
                        key={tool.id}
                        tool={tool}
                        icons={icons}
                        onOpen={onOpen}
                        label={label}
                    />
                ))}
            </ul>
        </section>
    );
}

export function Home({ tools, categories, icons, favourites, recent, onOpen, label }: Props) {
    // No debounce: this filters a list already in memory, and a lagging list reads as broken.
    const [query, setQuery] = useState("");
    const needle = query.trim().toLowerCase();
    const byId = new Map(tools.map((tool) => [tool.id, tool]));
    const pinned = favourites.flatMap((id) => byId.get(id) ?? []);
    const lately = recent.flatMap((id) => byId.get(id) ?? []);

    return (
        <div class="home">
            <div class="search">
                <input
                    type="search"
                    class="field"
                    value={query}
                    placeholder={label("search")}
                    aria-label={label("search")}
                    onInput={(event) => setQuery(event.currentTarget.value)}
                />
            </div>
            {needle === "" ? (
                <>
                    <Section
                        title={label("favourites")}
                        tools={pinned}
                        icons={icons}
                        onOpen={onOpen}
                        label={label}
                    />
                    <Section
                        title={label("recent")}
                        tools={lately}
                        icons={icons}
                        onOpen={onOpen}
                        label={label}
                    />
                    {categories.map((category) => (
                        <Section
                            key={category.id}
                            title={category.name}
                            tools={tools.filter((tool) => tool.category === category.id)}
                            icons={icons}
                            onOpen={onOpen}
                            label={label}
                        />
                    ))}
                </>
            ) : (
                <SearchResults
                    tools={tools.filter((tool) => matches(tool, needle))}
                    icons={icons}
                    onOpen={onOpen}
                    label={label}
                />
            )}
        </div>
    );
}

function SearchResults({
    tools,
    icons,
    onOpen,
    label,
}: { tools: readonly ToolView[] } & Pick<Props, "icons" | "onOpen" | "label">) {
    if (tools.length === 0) {
        return <p class="muted pad">{label("noResults")}</p>;
    }

    return (
        <ul class="list">
            {tools.map((tool) => (
                <ToolRow key={tool.id} tool={tool} icons={icons} onOpen={onOpen} label={label} />
            ))}
        </ul>
    );
}
