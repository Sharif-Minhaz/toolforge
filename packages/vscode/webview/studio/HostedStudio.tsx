import { useEffect, useRef, useState } from "preact/hooks";

import { MAX_UPLOAD_BYTES } from "@/modules/tools/domain/document-limits";

import type { HostMessage, WebviewMessage } from "../../src/core/messages";
import { HOSTED_SERVICES, type HostedService } from "../../src/core/hosted-services";
import { send, subscribe } from "../bus";
import { CodeInput } from "../CodeInput";
import { text, type Language } from "../strings";

type Outcome = Extract<HostMessage, { type: "hostedResult" }>["outcome"];
type Servers = Extract<Outcome, { ok: true }>["servers"];
type Action = Extract<WebviewMessage, { type: "hosted" }>["action"];

type State =
    | { readonly status: "idle" }
    | { readonly status: "waiting" }
    | { readonly status: "done"; readonly outcome: Outcome };

function serviceOf(toolId: string): HostedService | null {
    return HOSTED_SERVICES.find((service) => service === toolId) ?? null;
}

/**
 * JSON Server and GraphQL Server, from the editor: create a hosted fixture from a document,
 * see the ones this install holds, copy or open an address, delete one. The host owns the
 * secrets that prove ownership; this page never sees one, and sends nothing until a
 * button is pressed.
 */
export function HostedStudio({ language, toolId }: { language: Language; toolId: string }) {
    const label = (key: Parameters<typeof text>[1]): string => text(language, key);
    const service = serviceOf(toolId);
    const [state, setState] = useState<State>({ status: "idle" });
    const [servers, setServers] = useState<Servers | null>(null);
    const [recovery, setRecovery] = useState<string | null>(null);
    const [token, setToken] = useState<string | null>(null);
    const [access, setAccess] = useState<"OPEN" | "PRIVATE">("PRIVATE");
    const [name, setName] = useState("");
    const [key, setKey] = useState("");
    const [document, setDocument] = useState("");
    const [confirming, setConfirming] = useState<string | null>(null);
    const pendingRef = useRef<number | null>(null);
    const counterRef = useRef(0);
    const resultRef = useRef<HTMLDivElement>(null);

    useEffect(
        () =>
            subscribe((message) => {
                if (message.type !== "hostedResult" || message.requestId !== pendingRef.current) {
                    return;
                }

                pendingRef.current = null;
                setState({ status: "done", outcome: message.outcome });

                if (message.outcome.ok) {
                    setServers(message.outcome.servers);
                    setRecovery(message.outcome.recoveryKey);
                    setToken(message.outcome.accessToken);
                    setConfirming(null);

                    if (
                        message.outcome.recoveryKey !== null ||
                        message.outcome.accessToken !== null
                    ) {
                        setName("");
                        setKey("");
                        setDocument("");
                    }
                }

                window.setTimeout(
                    () => resultRef.current?.scrollIntoView({ block: "nearest" }),
                    50,
                );
            }),
        [],
    );

    if (service === null) {
        return null;
    }

    const bytes = new TextEncoder().encode(document).length;
    // A content box is never capped: the meter says how full it is and the button waits (rule 9).
    const tooBig = bytes > MAX_UPLOAD_BYTES;
    const waiting = state.status === "waiting";

    const ask = (action: Action): void => {
        counterRef.current += 1;
        pendingRef.current = counterRef.current;
        setState({ status: "waiting" });
        setRecovery(null);
        setToken(null);
        send({ type: "hosted", requestId: counterRef.current, service, action });
    };

    return (
        <div class="studio">
            <p class="muted">{label("hostNote")}</p>

            <div class="actions">
                <button
                    type="button"
                    class="secondary"
                    disabled={waiting}
                    onClick={() => ask({ kind: "list" })}
                >
                    {servers === null ? label("hostLoad") : label("hostRefresh")}
                </button>
            </div>

            {servers === null ? null : (
                <>
                    <h2>{label("hostMine")}</h2>
                    {servers.length === 0 ? (
                        <p class="muted">{label("hostNone")}</p>
                    ) : (
                        <ul class="list">
                            {servers.map((server) => (
                                <li key={server.id} class="part">
                                    <div class="part-head">
                                        <strong>{server.name}</strong>
                                        <span class="muted">
                                            {service === "mock-server"
                                                ? `${server.shapeCount} ${label("hostEndpoints")}`
                                                : `${server.shapeCount} · ${server.recordCount}`}
                                            {` · ${server.access === "OPEN" ? label("hostOpenAccess") : label("hostPrivate")}`}
                                            {server.isPaused ? ` · ${label("hostPaused")}` : ""}
                                        </span>
                                    </div>
                                    <code>{server.url}</code>
                                    <div class="actions">
                                        <button
                                            type="button"
                                            class="secondary"
                                            onClick={() =>
                                                send({ type: "copyText", text: server.url })
                                            }
                                        >
                                            {label("hostCopy")}
                                        </button>
                                        <button
                                            type="button"
                                            class="secondary"
                                            onClick={() =>
                                                send({ type: "openUrl", url: server.url })
                                            }
                                        >
                                            {label("hostOpen")}
                                        </button>
                                        {server.access === "PRIVATE" ? (
                                            <button
                                                type="button"
                                                class="secondary"
                                                disabled={waiting}
                                                onClick={() =>
                                                    ask({ kind: "rotate", serverId: server.id })
                                                }
                                            >
                                                {label("hostNewToken")}
                                            </button>
                                        ) : null}
                                        {confirming === server.id ? (
                                            <button
                                                type="button"
                                                class="primary"
                                                disabled={waiting}
                                                onClick={() =>
                                                    ask({ kind: "remove", serverId: server.id })
                                                }
                                            >
                                                {label("hostConfirm")}
                                            </button>
                                        ) : (
                                            <button
                                                type="button"
                                                class="secondary"
                                                onClick={() => setConfirming(server.id)}
                                            >
                                                {label("hostDelete")}
                                            </button>
                                        )}
                                    </div>
                                </li>
                            ))}
                        </ul>
                    )}
                </>
            )}

            <h2>{label("hostNew")}</h2>
            <div class="control">
                <label for="host-name">{label("hostName")}</label>
                <input
                    id="host-name"
                    class="field"
                    value={name}
                    maxLength={60}
                    onInput={(event) => setName(event.currentTarget.value)}
                />
            </div>
            <div class="control">
                <label for="host-key">
                    {label("hostKey")} <span class="req">{label("hostOptional")}</span>
                </label>
                <input
                    id="host-key"
                    class="field"
                    value={key}
                    maxLength={32}
                    spellcheck={false}
                    onInput={(event) => setKey(event.currentTarget.value)}
                />
            </div>
            <div class="control">
                <label for="host-doc">
                    {service === "mock-server" ? label("hostSpec") : label("hostDocument")}{" "}
                    <span class="req">{label("hostOptional")}</span>
                </label>
                <CodeInput
                    id="host-doc"
                    value={document}
                    language={service === "mock-server" ? "plain" : "json"}
                    rows={8}
                    onInput={setDocument}
                />
                <div class="meta">
                    <span>
                        {Math.ceil(bytes / 1024)} / {Math.floor(MAX_UPLOAD_BYTES / 1024)} KB
                    </span>
                    {tooBig ? <span class="problem">{label("hostTooBig")}</span> : null}
                </div>
            </div>
            <div class="control">
                <label for="host-access">{label("hostAccess")}</label>
                <select
                    id="host-access"
                    value={access}
                    onChange={(event) =>
                        setAccess(event.currentTarget.value === "OPEN" ? "OPEN" : "PRIVATE")
                    }
                >
                    <option value="PRIVATE">{label("hostPrivateOption")}</option>
                    <option value="OPEN">{label("hostOpenOption")}</option>
                </select>
            </div>
            <div class="actions">
                <button
                    type="button"
                    class="primary"
                    disabled={waiting || tooBig || name.trim().length === 0}
                    onClick={() => ask({ kind: "create", name, key, document, access })}
                >
                    {waiting ? label("hostWorking") : label("hostCreate")}
                </button>
            </div>

            <div class="result" ref={resultRef} aria-live="polite">
                {token === null ? null : (
                    <div class="notice">
                        <p>{label("hostToken")}</p>
                        <p>
                            <code>{token}</code>
                        </p>
                        <button
                            type="button"
                            class="secondary"
                            onClick={() => send({ type: "copyText", text: token })}
                        >
                            {label("hostCopyToken")}
                        </button>
                    </div>
                )}
                {recovery === null ? null : (
                    <div class="notice">
                        <p>{label("hostRecovery")}</p>
                        <p>
                            <code>{recovery}</code>
                        </p>
                        <button
                            type="button"
                            class="secondary"
                            onClick={() => send({ type: "copyText", text: recovery })}
                        >
                            {label("hostCopyRecovery")}
                        </button>
                    </div>
                )}
                {state.status === "done" && !state.outcome.ok ? (
                    <p class="refusal">
                        <strong>{label("refused")}</strong> <code>{state.outcome.reason}</code>
                        {state.outcome.line === undefined
                            ? null
                            : ` (${state.outcome.line}:${state.outcome.column ?? 1})`}
                        <br />
                        {state.outcome.summary}
                    </p>
                ) : null}
            </div>
        </div>
    );
}
