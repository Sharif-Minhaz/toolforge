import { useEffect, useMemo, useRef, useState } from "preact/hooks";

import { DEFAULT_KEY_FAULT_WINDOW_MS } from "@/modules/keyboard-tester/domain/constants";
import { keyLabel } from "@/modules/keyboard-tester/domain/labels";
import { buildLayout } from "@/modules/keyboard-tester/domain/layouts";
import {
    applyKeyInput,
    createKeySession,
    heldCodes,
} from "@/modules/keyboard-tester/domain/session";
import type { KeySession } from "@/modules/keyboard-tester/types";

import { text, type Language } from "../strings";

const SETTINGS = { faultWindowMs: DEFAULT_KEY_FAULT_WINDOW_MS };

type Last = {
    readonly key: string;
    readonly code: string;
    readonly location: number;
    readonly repeat: boolean;
};

export function KeyboardTester({ language }: { language: Language }) {
    const label = (key: Parameters<typeof text>[1]): string => text(language, key);
    const layout = useMemo(() => buildLayout("full", "ansi"), []);
    const [session, setSession] = useState<KeySession>(createKeySession);
    const [last, setLast] = useState<Last | null>(null);
    const paneRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const down = (event: KeyboardEvent): void => {
            // Keep Tab, the arrows and the space bar for the test rather than for the page.
            event.preventDefault();
            setSession((current) =>
                applyKeyInput(
                    current,
                    {
                        type: "down",
                        code: event.code,
                        time: performance.now(),
                        repeat: event.repeat,
                    },
                    SETTINGS,
                ),
            );
            setLast({
                key: event.key,
                code: event.code,
                location: event.location,
                repeat: event.repeat,
            });
        };
        const up = (event: KeyboardEvent): void => {
            event.preventDefault();
            setSession((current) =>
                applyKeyInput(
                    current,
                    { type: "up", code: event.code, time: performance.now() },
                    SETTINGS,
                ),
            );
        };
        // A key still down when focus leaves never sends its release.
        const blur = (): void =>
            setSession((current) =>
                applyKeyInput(current, { type: "releaseAll", time: performance.now() }, SETTINGS),
            );

        window.addEventListener("keydown", down);
        window.addEventListener("keyup", up);
        window.addEventListener("blur", blur);

        return () => {
            window.removeEventListener("keydown", down);
            window.removeEventListener("keyup", up);
            window.removeEventListener("blur", blur);
        };
    }, []);

    const held = heldCodes(session);
    const stateOf = (code: string): string =>
        held.has(code) ? "kb-held" : (session.keys[code]?.presses ?? 0) > 0 ? "kb-done" : "";
    const tested = layout.codes.filter((code) => (session.keys[code]?.presses ?? 0) > 0).length;

    return (
        <div class="studio">
            <p class="muted">{label("kbNote")}</p>
            <div class="kb-pane" ref={paneRef} tabIndex={0}>
                <div
                    class="kb"
                    ref={(element) => {
                        // Positions are in key units; the board scales with the view through container units.
                        element?.style.setProperty("--w", String(layout.width));
                        element?.style.setProperty("--h", String(layout.height));
                    }}
                >
                    {layout.keys.map((key, index) =>
                        key.code === null ? null : (
                            <div
                                key={`${key.code}-${index}`}
                                class={["kb-key", stateOf(key.code)].filter(Boolean).join(" ")}
                                ref={(element) => {
                                    if (element !== null) {
                                        element.style.left = `${(key.x / layout.width) * 100}%`;
                                        element.style.top = `${(key.y / layout.height) * 100}%`;
                                        element.style.width = `${(key.w / layout.width) * 100}%`;
                                        element.style.height = `${(key.h / layout.height) * 100}%`;
                                    }
                                }}
                            >
                                <span>{keyLabel(key.code, "windows").main}</span>
                            </div>
                        ),
                    )}
                </div>
            </div>

            <div class="studio-row">
                <div class="stat">
                    <span class="muted">{label("kbTested")}</span>
                    <strong>
                        {tested} / {layout.codes.length}
                    </strong>
                </div>
                <div class="stat">
                    <span class="muted">{label("kbHeld")}</span>
                    <strong>{held.size}</strong>
                </div>
                <div class="stat">
                    <span class="muted">{label("kbChatter")}</span>
                    <strong class={session.chatter.length > 0 ? "problem" : ""}>
                        {session.chatter.length}
                    </strong>
                </div>
            </div>

            <div class="result" aria-live="polite">
                <h2>{label("kbLast")}</h2>
                {last === null ? (
                    <p class="muted">{label("kbHint")}</p>
                ) : (
                    <p>
                        <code>{last.key === " " ? "Space" : last.key}</code> ·{" "}
                        <code>{last.code}</code> · {label("kbLocation")} {last.location}
                        {last.repeat ? ` · ${label("kbRepeat")}` : ""}
                    </p>
                )}
                {session.repeat !== null ? (
                    <p class="muted">
                        {label("kbRepeatRate")}: {session.repeat.perSecond.toFixed(1)} / s ·{" "}
                        {Math.round(session.repeat.delayMs)} ms
                    </p>
                ) : null}
                <div class="actions">
                    <button
                        type="button"
                        class="secondary"
                        onClick={() => {
                            setSession(createKeySession());
                            setLast(null);
                        }}
                    >
                        {label("reset")}
                    </button>
                </div>
            </div>
        </div>
    );
}
