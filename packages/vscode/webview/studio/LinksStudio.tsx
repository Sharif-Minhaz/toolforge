import { useEffect, useRef, useState } from "preact/hooks";

import type { HostMessage, WebviewMessage } from "../../src/core/messages";
import { send, subscribe } from "../bus";
import { text, type Language } from "../strings";

type Outcome = Extract<HostMessage, { type: "linksResult" }>["outcome"];
type Links = Extract<Outcome, { ok: true }>["links"];
type Action = Extract<WebviewMessage, { type: "links" }>["action"];

type State =
    | { readonly status: "idle" }
    | { readonly status: "waiting" }
    | { readonly status: "done"; readonly outcome: Outcome };

/**
 * The URL shortener, from the editor: make a short link, see the ones this install made, and
 * re-point one. The host owns the edit tokens that prove a link is yours; this page never sees
 * one, and sends nothing until a button is pressed.
 */
export function LinksStudio({ language }: { language: Language }) {
    const label = (key: Parameters<typeof text>[1]): string => text(language, key);
    const [state, setState] = useState<State>({ status: "idle" });
    const [links, setLinks] = useState<Links | null>(null);
    const [target, setTarget] = useState("");
    const [alias, setAlias] = useState("");
    const [password, setPassword] = useState("");
    const [expires, setExpires] = useState("");
    const [editing, setEditing] = useState<{ slug: string; target: string } | null>(null);
    const pendingRef = useRef<number | null>(null);
    const counterRef = useRef(0);
    const resultRef = useRef<HTMLDivElement>(null);

    useEffect(
        () =>
            subscribe((message) => {
                if (message.type !== "linksResult" || message.requestId !== pendingRef.current) {
                    return;
                }

                pendingRef.current = null;
                setState({ status: "done", outcome: message.outcome });

                if (message.outcome.ok) {
                    setLinks(message.outcome.links);
                    setEditing(null);

                    if (message.outcome.created !== null) {
                        setTarget("");
                        setAlias("");
                        setPassword("");
                        setExpires("");
                    }
                }

                window.setTimeout(
                    () => resultRef.current?.scrollIntoView({ block: "nearest" }),
                    50,
                );
            }),
        [],
    );

    const waiting = state.status === "waiting";

    const ask = (action: Action): void => {
        counterRef.current += 1;
        pendingRef.current = counterRef.current;
        setState({ status: "waiting" });
        send({ type: "links", requestId: counterRef.current, action });
    };

    // The reader's own date and zone become one instant here, so the server never guesses a zone.
    const expiresAt = expires === "" ? null : new Date(expires);
    const expiryValid = expiresAt === null || !Number.isNaN(expiresAt.getTime());

    return (
        <div class="studio">
            <p class="muted">{label("linkNote")}</p>

            <div class="actions">
                <button
                    type="button"
                    class="secondary"
                    disabled={waiting}
                    onClick={() => ask({ kind: "list" })}
                >
                    {links === null ? label("linkLoad") : label("hostRefresh")}
                </button>
            </div>

            {links === null ? null : (
                <>
                    <h2>{label("linkMine")}</h2>
                    {links.length === 0 ? (
                        <p class="muted">{label("linkNone")}</p>
                    ) : (
                        <ul class="list">
                            {links.map((link) => (
                                <li key={link.slug} class="part">
                                    <div class="part-head">
                                        <strong>{link.shortUrl}</strong>
                                        <span class="muted">
                                            {link.scans} {label("linkScans")}
                                            {link.hasPassword ? ` · ${label("linkLocked")}` : ""}
                                        </span>
                                    </div>
                                    {editing?.slug === link.slug ? (
                                        <div class="control">
                                            <label for={`link-${link.slug}`}>
                                                {label("linkTarget")}
                                            </label>
                                            <input
                                                id={`link-${link.slug}`}
                                                class="field"
                                                value={editing.target}
                                                onInput={(event) =>
                                                    setEditing({
                                                        slug: link.slug,
                                                        target: event.currentTarget.value,
                                                    })
                                                }
                                            />
                                        </div>
                                    ) : (
                                        <code>{link.target}</code>
                                    )}
                                    <div class="actions">
                                        <button
                                            type="button"
                                            class="secondary"
                                            onClick={() =>
                                                send({ type: "copyText", text: link.shortUrl })
                                            }
                                        >
                                            {label("hostCopy")}
                                        </button>
                                        <button
                                            type="button"
                                            class="secondary"
                                            onClick={() =>
                                                send({ type: "openUrl", url: link.shortUrl })
                                            }
                                        >
                                            {label("hostOpen")}
                                        </button>
                                        {editing?.slug === link.slug ? (
                                            <button
                                                type="button"
                                                class="primary"
                                                disabled={waiting || editing.target.trim() === ""}
                                                onClick={() =>
                                                    ask({
                                                        kind: "update",
                                                        slug: link.slug,
                                                        target: editing.target,
                                                    })
                                                }
                                            >
                                                {label("linkSave")}
                                            </button>
                                        ) : (
                                            <button
                                                type="button"
                                                class="secondary"
                                                onClick={() =>
                                                    setEditing({
                                                        slug: link.slug,
                                                        target: link.target,
                                                    })
                                                }
                                            >
                                                {label("linkRepoint")}
                                            </button>
                                        )}
                                    </div>
                                </li>
                            ))}
                        </ul>
                    )}
                </>
            )}

            <h2>{label("linkNew")}</h2>
            <div class="control">
                <label for="link-target">{label("linkTarget")}</label>
                <input
                    id="link-target"
                    class="field"
                    value={target}
                    placeholder="https://"
                    spellcheck={false}
                    onInput={(event) => setTarget(event.currentTarget.value)}
                />
                <div class="meta">
                    <span>{target.length} / 2000</span>
                    {target.length > 2000 ? (
                        <span class="problem">{label("linkTooLong")}</span>
                    ) : null}
                </div>
            </div>
            <div class="control">
                <label for="link-alias">
                    {label("linkAlias")} <span class="req">{label("hostOptional")}</span>
                </label>
                <input
                    id="link-alias"
                    class="field"
                    value={alias}
                    maxLength={40}
                    spellcheck={false}
                    onInput={(event) => setAlias(event.currentTarget.value)}
                />
            </div>
            <div class="control">
                <label for="link-password">
                    {label("linkPassword")} <span class="req">{label("hostOptional")}</span>
                </label>
                <input
                    id="link-password"
                    class="field"
                    type="password"
                    value={password}
                    maxLength={128}
                    autocomplete="off"
                    onInput={(event) => setPassword(event.currentTarget.value)}
                />
            </div>
            <div class="control">
                <label for="link-expires">
                    {label("linkExpires")} <span class="req">{label("hostOptional")}</span>
                </label>
                <input
                    id="link-expires"
                    class="field"
                    type="datetime-local"
                    value={expires}
                    onInput={(event) => setExpires(event.currentTarget.value)}
                />
            </div>
            <div class="actions">
                <button
                    type="button"
                    class="primary"
                    disabled={
                        waiting || target.trim() === "" || target.length > 2000 || !expiryValid
                    }
                    onClick={() =>
                        ask({
                            kind: "create",
                            target,
                            alias: alias.trim() === "" ? null : alias,
                            password: password === "" ? null : password,
                            expiresAt: expiresAt === null ? null : expiresAt.toISOString(),
                        })
                    }
                >
                    {waiting ? label("hostWorking") : label("linkCreate")}
                </button>
            </div>

            <div class="result" ref={resultRef} aria-live="polite">
                {state.status === "done" && state.outcome.ok && state.outcome.created !== null ? (
                    <div class="notice">
                        <p>{label("linkMade")}</p>
                        <p>
                            <code>{state.outcome.created.shortUrl}</code>
                        </p>
                        <button
                            type="button"
                            class="secondary"
                            onClick={() => {
                                if (state.outcome.ok && state.outcome.created !== null) {
                                    send({
                                        type: "copyText",
                                        text: state.outcome.created.shortUrl,
                                    });
                                }
                            }}
                        >
                            {label("hostCopy")}
                        </button>
                    </div>
                ) : null}
                {state.status === "done" && !state.outcome.ok ? (
                    <p class="refusal">
                        <strong>{label("refused")}</strong> <code>{state.outcome.reason}</code>
                        <br />
                        {state.outcome.summary}
                    </p>
                ) : null}
            </div>
        </div>
    );
}
