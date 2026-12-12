import { useState } from "preact/hooks";

import { DEFAULT_CUSTOM_COLOUR } from "@/modules/screen-tester/domain/patterns";

import { send } from "../bus";
import { text, type Language } from "../strings";

/**
 * The page itself only chooses a colour and starts: the cover needs the whole
 * screen, which a sidebar cannot give, so it opens in an editor tab that the
 * host takes full screen (see `Workbench.openCover`).
 */
export function ScreenTester({ language, toolId }: { language: Language; toolId: string }) {
    const label = (key: Parameters<typeof text>[1]): string => text(language, key);
    const [custom, setCustom] = useState(DEFAULT_CUSTOM_COLOUR);

    return (
        <div class="studio">
            <p class="muted">{label("scNote")}</p>
            <div class="control">
                <label for="screen-custom">{label("scCustom")}</label>
                <input
                    id="screen-custom"
                    class="field colour"
                    type="color"
                    value={custom}
                    onInput={(event) => setCustom(event.currentTarget.value)}
                />
            </div>
            <div class="actions">
                <button
                    type="button"
                    class="primary"
                    onClick={() => send({ type: "openCover", custom })}
                >
                    {label("scStart")}
                </button>
                <button
                    type="button"
                    class="secondary"
                    onClick={() => send({ type: "openInEditor", toolId })}
                >
                    {label("openInEditor")}
                </button>
            </div>
            <p class="muted">{label("scFull")}</p>
        </div>
    );
}
