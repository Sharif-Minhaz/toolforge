import { send } from "../bus";
import { text, type Language } from "../strings";

/**
 * A tool that must reach a remote host — a model's files, Cloudflare's speed host — does
 * not run in the Workbench: no page here is allowed to, but a tab opened for it is.
 * So this offers that tab.
 */
export function ModelLauncher({
    language,
    toolId,
    note,
}: {
    language: Language;
    toolId: string;
    note: "modelNote" | "speedTabNote";
}) {
    return (
        <div class="studio">
            <p class="muted">{text(language, note)}</p>
            <div class="actions">
                <button
                    type="button"
                    class="primary"
                    onClick={() => send({ type: "openRemoteTab", toolId })}
                >
                    {text(language, "modelOpen")}
                </button>
            </div>
        </div>
    );
}
