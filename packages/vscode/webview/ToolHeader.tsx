import type { ToolView } from "../src/core/messages";
import { send } from "./bus";
import { Glyph } from "./Glyph";
import type { StringKey } from "./strings";

/** Back, favourite, open in an editor tab; then the tool's icon, name and description. */
export function ToolHeader({
    tool,
    icon,
    favourite,
    label,
    onBack,
}: {
    tool: ToolView;
    icon: string | undefined;
    favourite: boolean;
    label: (key: StringKey) => string;
    onBack: () => void;
}) {
    return (
        <>
            <div class="tool-bar">
                <button type="button" class="link" onClick={onBack}>
                    ← {label("back")}
                </button>
                <span class="grow" />
                <button
                    type="button"
                    class="icon"
                    aria-pressed={favourite}
                    title={favourite ? label("removeFavourite") : label("addFavourite")}
                    aria-label={favourite ? label("removeFavourite") : label("addFavourite")}
                    onClick={() => send({ type: "favourite", toolId: tool.id, on: !favourite })}
                >
                    {favourite ? "★" : "☆"}
                </button>
                <button
                    type="button"
                    class="icon"
                    title={label("openInEditor")}
                    aria-label={label("openInEditor")}
                    onClick={() => send({ type: "openInEditor", toolId: tool.id })}
                >
                    ⧉
                </button>
            </div>

            <h1>
                <Glyph svg={icon} size={20} /> {tool.name}
            </h1>
            <p class="muted">{tool.description}</p>
        </>
    );
}
