import { useEffect, useRef, useState } from "preact/hooks";

import {
    ALL_ALLOWED,
    MAX_PDF_BYTES,
    PASSWORD_LIMITS,
    RESTRICTABLE,
} from "@/modules/protect-pdf/domain/constants";
import {
    PROTECT_ALGORITHMS,
    type PermissionKey,
    type ProtectAlgorithm,
} from "@/modules/protect-pdf/types";

import { send, subscribe } from "../bus";
import type { WireResult } from "../../src/core/messages";
import { text, type Language, type StringKey } from "../strings";
import { base64Of, kb } from "./media";

/**
 * Protect PDF. The document and the passwords go to the extension host, which
 * runs QPDF and checks the finished file by opening it again before it is
 * offered. The page only collects the choices and shows what came back.
 */

/** AES-256 is limited in bytes, AES-128 in characters, because that is what each cipher keys. */
function passwordSize(password: string, algorithm: ProtectAlgorithm): number {
    return algorithm === "aes256" ? new TextEncoder().encode(password).length : password.length;
}

export function PdfStudio({ language }: { language: Language }) {
    const label = (key: StringKey): string => text(language, key);
    const [file, setFile] = useState<File | null>(null);
    const [password, setPassword] = useState("");
    const [current, setCurrent] = useState("");
    const [algorithm, setAlgorithm] = useState<ProtectAlgorithm>("aes256");
    const [restrict, setRestrict] = useState(false);
    const [permissions, setPermissions] = useState<Record<PermissionKey, boolean>>({
        ...ALL_ALLOWED,
    });
    const [owner, setOwner] = useState("");
    const [shown, setShown] = useState(false);
    const [working, setWorking] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const [result, setResult] = useState<{ requestId: number; value: WireResult } | null>(null);
    const counterRef = useRef(0);
    const latestRef = useRef(-1);
    const resultRef = useRef<HTMLDivElement>(null);

    useEffect(
        () =>
            subscribe((message) => {
                if (message.type === "outcome" && message.requestId === latestRef.current) {
                    setResult({ requestId: message.requestId, value: message.result });
                    setWorking(false);
                    requestAnimationFrame(() => {
                        resultRef.current?.scrollIntoView({ block: "nearest" });
                        resultRef.current?.focus({ preventScroll: true });
                    });
                }
            }),
        [],
    );

    const limit = PASSWORD_LIMITS[algorithm];
    const size = passwordSize(password, algorithm);
    const ready = file !== null && password !== "" && size <= limit && !working;

    const choose = (next: File | undefined): void => {
        setResult(null);

        if (next === undefined) {
            return;
        }

        if (next.size === 0) {
            setProblem(label("refusal_empty_file"));
        } else if (next.size > MAX_PDF_BYTES) {
            setProblem(label("refusal_too_large"));
        } else if (next.type !== "application/pdf" && !next.name.toLowerCase().endsWith(".pdf")) {
            setProblem(label("pdfNotPdf"));
        } else {
            setProblem(null);
            setFile(next);

            return;
        }

        setFile(null);
    };

    const run = (): void => {
        if (file === null) {
            return;
        }

        setWorking(true);
        setResult(null);

        void base64Of(file).then((pdfBase64) => {
            counterRef.current += 1;
            latestRef.current = counterRef.current;
            send({
                type: "protectPdf",
                requestId: counterRef.current,
                filename: file.name,
                pdfBase64,
                currentPassword: current === "" ? null : current,
                password,
                algorithm,
                restrict,
                ownerPassword: restrict && owner !== "" ? owner : null,
                permissions,
            });
        });
    };

    return (
        <div class="studio">
            <p class="muted">{label("pdfNote")}</p>

            <div
                class="drop"
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                    event.preventDefault();
                    choose(event.dataTransfer?.files[0]);
                }}
            >
                <label class="secondary file-button">
                    {label("pdfChoose")}
                    <input
                        type="file"
                        accept="application/pdf,.pdf"
                        hidden
                        onChange={(event) => choose(event.currentTarget.files?.[0])}
                    />
                </label>{" "}
                <span class="muted">{label("dropHere")}</span>
                {file !== null ? (
                    <p class="muted">
                        {file.name} · {kb(file.size)}
                    </p>
                ) : null}
                {problem !== null ? (
                    <p class="problem" role="alert">
                        {problem}
                    </p>
                ) : null}
            </div>

            <div class="control">
                <label for="pdf-algorithm">{label("pdfCipher")}</label>
                <select
                    id="pdf-algorithm"
                    class="field"
                    value={algorithm}
                    onChange={(event) =>
                        setAlgorithm(event.currentTarget.value as ProtectAlgorithm)
                    }
                >
                    {PROTECT_ALGORITHMS.map((option) => (
                        <option key={option} value={option}>
                            {option === "aes256" ? "AES-256" : "AES-128"}
                        </option>
                    ))}
                </select>
            </div>

            <div class="control">
                <label for="pdf-password">
                    {label("pdfPassword")}
                    <span class="req"> · {label("required")}</span>
                </label>
                {shown ? (
                    <input
                        id="pdf-password"
                        class="field"
                        type="text"
                        autocomplete="off"
                        spellcheck={false}
                        value={password}
                        onInput={(event) => setPassword(event.currentTarget.value)}
                    />
                ) : (
                    <input
                        id="pdf-password"
                        class="field"
                        type="password"
                        autocomplete="new-password"
                        value={password}
                        onInput={(event) => setPassword(event.currentTarget.value)}
                    />
                )}
                <div class="meta">
                    <span class={size > limit ? "problem" : "muted"}>
                        {size} / {limit} {algorithm === "aes256" ? "bytes" : label("characters")}
                    </span>
                    <label class="check">
                        <input
                            type="checkbox"
                            checked={shown}
                            onChange={(event) => setShown(event.currentTarget.checked)}
                        />
                        {label("pdfShow")}
                    </label>
                </div>
            </div>

            <div class="control">
                <label for="pdf-current">{label("pdfCurrent")}</label>
                <input
                    id="pdf-current"
                    class="field"
                    type="password"
                    autocomplete="off"
                    value={current}
                    onInput={(event) => setCurrent(event.currentTarget.value)}
                />
            </div>

            <label class="check">
                <input
                    type="checkbox"
                    checked={restrict}
                    onChange={(event) => setRestrict(event.currentTarget.checked)}
                />
                {label("pdfRestrict")}
            </label>

            {restrict ? (
                <div class="control">
                    <p class="hint">{label("pdfRestrictHelp")}</p>
                    {RESTRICTABLE.map((key) => (
                        <label class="check" key={key}>
                            <input
                                type="checkbox"
                                checked={permissions[key]}
                                onChange={(event) => {
                                    const allowed = event.currentTarget.checked;

                                    setPermissions((previous) => ({ ...previous, [key]: allowed }));
                                }}
                            />
                            {label(`perm_${key}` as StringKey)}
                        </label>
                    ))}
                    <label for="pdf-owner">{label("pdfOwner")}</label>
                    <input
                        id="pdf-owner"
                        class="field"
                        type="password"
                        autocomplete="off"
                        value={owner}
                        onInput={(event) => setOwner(event.currentTarget.value)}
                    />
                </div>
            ) : null}

            <button type="button" class="primary" disabled={!ready} onClick={run}>
                {working ? label("running") : label("pdfRun")}
            </button>

            <div class="result" ref={resultRef} tabIndex={-1} aria-live="polite">
                <h2>{label("converted")}</h2>
                {result === null ? <p class="muted">{label("pressRun")}</p> : null}
                {result?.value.kind === "refusal" ? (
                    <div class="refusal" role="alert">
                        <strong>{label("refused")}</strong> <code>{result.value.reason}</code>
                        <p>{result.value.summary}</p>
                    </div>
                ) : null}
                {result?.value.kind === "file" ? (
                    <>
                        <p>
                            <strong>{result.value.filename}</strong> · {kb(result.value.size)}
                        </p>
                        <p class="muted">{result.value.summary}</p>
                        {result.value.note !== undefined ? (
                            <p class="notice">{result.value.note}</p>
                        ) : null}
                        <div class="actions">
                            <button
                                type="button"
                                class="primary"
                                onClick={() =>
                                    send({
                                        type: "deliver",
                                        requestId: result.requestId,
                                        action: "save",
                                    })
                                }
                            >
                                {label("save")}
                            </button>
                        </div>
                    </>
                ) : null}
            </div>
        </div>
    );
}
