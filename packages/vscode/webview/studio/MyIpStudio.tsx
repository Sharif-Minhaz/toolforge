import { useEffect, useRef, useState } from "preact/hooks";

import type { HostMessage } from "../../src/core/messages";
import { send, subscribe } from "../bus";
import { text, type Language } from "../strings";

type Answer = Extract<HostMessage, { type: "ipResult" }>["answer"];

type State =
    | { readonly status: "idle" }
    | { readonly status: "waiting" }
    | { readonly status: "done"; readonly answer: Answer };

/**
 * What Is My IP: the address ToolForge's server sees this editor as, with what it could
 * read about it. It asks only when the button is pressed — nothing goes out when the
 * tool is merely opened — and a failure names its cause beside the button.
 */
export function MyIpStudio({ language }: { language: Language }) {
    const label = (key: Parameters<typeof text>[1]): string => text(language, key);
    const [state, setState] = useState<State>({ status: "idle" });
    const pendingRef = useRef<number | null>(null);
    const counterRef = useRef(0);

    useEffect(
        () =>
            subscribe((message) => {
                if (message.type === "ipResult" && message.requestId === pendingRef.current) {
                    pendingRef.current = null;
                    setState({ status: "done", answer: message.answer });
                }
            }),
        [],
    );

    const lookup = (): void => {
        counterRef.current += 1;
        pendingRef.current = counterRef.current;
        setState({ status: "waiting" });
        send({ type: "lookupIp", requestId: counterRef.current });
    };

    const address =
        state.status === "done" && state.answer.ok
            ? state.answer.rows.find((row) => row.field === "ip")?.value
            : undefined;

    return (
        <div class="studio">
            <p class="muted">{label("ipNote")}</p>
            <div class="actions">
                <button
                    type="button"
                    class="primary"
                    disabled={state.status === "waiting"}
                    onClick={lookup}
                >
                    {state.status === "waiting" ? label("ipLooking") : label("ipLookup")}
                </button>
                {address === undefined ? null : (
                    <button
                        type="button"
                        class="secondary"
                        onClick={() => send({ type: "copyText", text: address })}
                    >
                        {label("ipCopy")}
                    </button>
                )}
            </div>

            <div class="result" aria-live="polite">
                {state.status === "done" && !state.answer.ok ? (
                    <p class="refusal">
                        <strong>{label("refused")}</strong> <code>{state.answer.reason}</code>
                        <br />
                        {state.answer.summary}
                    </p>
                ) : null}
                {state.status === "done" && state.answer.ok ? (
                    <table class="kv">
                        <tbody>
                            {state.answer.rows.map((row) => (
                                <tr key={row.field}>
                                    <th scope="row">{row.field}</th>
                                    <td>{row.value}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                ) : null}
            </div>
        </div>
    );
}
