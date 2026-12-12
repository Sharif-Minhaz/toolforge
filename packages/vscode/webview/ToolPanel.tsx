import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";

import type { OperationView, ToolView, WireResult } from "../src/core/messages";
import { DELIVER_ACTIONS, type DeliverAction } from "../src/core/messages";
import { initialValues, readForm, type FormValues } from "../src/core/form";
import { LIVE_DEBOUNCE_MS } from "../src/core/run-mode";
import type { Control } from "../src/core/controls";
import { send, subscribe } from "./bus";
import { CodeInput } from "./CodeInput";
import { ToolHeader } from "./ToolHeader";
import { Studio } from "./Studio";
import { Tokens } from "./Code";
import { text, type Language, type StringKey } from "./strings";

/** The most output painted at once; a longer one goes to an editor tab whole. */
const MAX_PAINTED = 100_000;

type Props = {
    tool: ToolView;
    language: Language;
    favourite: boolean;
    icon: string | undefined;
    onBack: () => void;
    /** True in a tab whose page may run a model. */
    models: boolean;
};

const NO_VALUES: FormValues = {};

type Shown = { readonly requestId: number; readonly result: WireResult };

function allInitial(tool: ToolView): Record<string, FormValues> {
    return Object.fromEntries(
        tool.operations.map((operation) => [operation.name, initialValues(operation.controls)]),
    );
}

const ACTION_LABEL: Record<DeliverAction, StringKey> = {
    copy: "copy",
    insert: "insert",
    replace: "replace",
    newDocument: "newDocument",
    save: "save",
};

export function ToolPanel({ tool, language, favourite, icon, onBack, models }: Props) {
    const label = (key: StringKey): string => text(language, key);
    const [operationIndex, setOperationIndex] = useState(0);
    const [valuesByOperation, setValuesByOperation] = useState(() => allInitial(tool));
    const [shown, setShown] = useState<Shown | null>(null);
    const [running, setRunning] = useState(false);
    const [selectionNote, setSelectionNote] = useState(false);
    const counterRef = useRef(0);
    const latestRunRef = useRef(-1);
    const latestSelectionRef = useRef(-1);
    const startedByPressRef = useRef(false);
    const resultRef = useRef<HTMLDivElement>(null);

    const operation: OperationView | undefined = tool.operations[operationIndex];
    const values = useMemo(
        () =>
            operation === undefined ? NO_VALUES : (valuesByOperation[operation.name] ?? NO_VALUES),
        [operation, valuesByOperation],
    );

    const setValue = (key: string, value: string | boolean): void => {
        if (operation === undefined) {
            return;
        }

        setValuesByOperation((current) => ({
            ...current,
            [operation.name]: { ...current[operation.name], [key]: value },
        }));
    };

    const execute = useCallback(
        (pressed: boolean): void => {
            if (operation === undefined) {
                return;
            }

            const reading = readForm(operation.controls, values);

            if (!reading.ok) {
                setShown(null);
                setRunning(false);

                return;
            }

            counterRef.current += 1;
            latestRunRef.current = counterRef.current;
            startedByPressRef.current = pressed;
            setRunning(true);
            send({
                type: "run",
                requestId: counterRef.current,
                operation: operation.name,
                args: reading.args,
            });
        },
        [operation, values],
    );

    // Live tools answer 300 ms after the last keystroke; the rest wait for a press.
    useEffect(() => {
        if (operation === undefined || operation.mode !== "live") {
            return undefined;
        }

        const timer = setTimeout(() => execute(false), LIVE_DEBOUNCE_MS);

        return () => clearTimeout(timer);
    }, [operation, execute]);

    useEffect(
        () =>
            subscribe((message) => {
                if (message.type === "outcome" && message.requestId === latestRunRef.current) {
                    setShown({ requestId: message.requestId, result: message.result });
                    setRunning(false);

                    if (startedByPressRef.current) {
                        // Bring a result the reader asked for into view, and tell a screen reader.
                        requestAnimationFrame(() => {
                            resultRef.current?.scrollIntoView({ block: "nearest" });
                            resultRef.current?.focus({ preventScroll: true });
                        });
                    }
                } else if (
                    message.type === "selection" &&
                    message.requestId === latestSelectionRef.current
                ) {
                    if (message.text === null) {
                        setSelectionNote(true);
                    } else if (operation?.primaryKey !== null && operation !== undefined) {
                        setSelectionNote(false);
                        setValuesByOperation((current) => ({
                            ...current,
                            [operation.name]: {
                                ...current[operation.name],
                                [operation.primaryKey ?? ""]: message.text ?? "",
                            },
                        }));
                    }
                } else if (
                    message.type === "command" &&
                    message.name === "clear" &&
                    operation !== undefined
                ) {
                    setValuesByOperation((current) => ({
                        ...current,
                        [operation.name]: initialValues(operation.controls),
                    }));
                    setShown(null);
                }
            }),
        [operation],
    );

    if (tool.studio !== null) {
        return (
            <div class="tool">
                <ToolHeader
                    tool={tool}
                    icon={icon}
                    favourite={favourite}
                    label={label}
                    onBack={onBack}
                />
                <Studio kind={tool.studio} language={language} toolId={tool.id} models={models} />
            </div>
        );
    }

    if (operation === undefined) {
        return null;
    }

    const reading = readForm(operation.controls, values);
    const problems = reading.ok ? {} : reading.problems;
    const primary = operation.controls.find((control) => control.key === operation.primaryKey);
    const main = operation.controls.filter(
        (control) => control.required || control.key === operation.primaryKey,
    );
    const optional = operation.controls.filter((control) => !main.includes(control));

    const switchOperation = (index: number): void => {
        setOperationIndex(index);
        setShown(null);
        setRunning(false);
    };

    const renderControl = (control: Control) => (
        <ControlField
            key={control.key}
            control={control}
            id={`${operation.name}-${control.key}`}
            value={values[control.key]}
            problem={problems[control.key]}
            code={control.key === operation.primaryKey ? operation.inputLanguage : "plain"}
            label={label}
            onChange={(value) => setValue(control.key, value)}
        />
    );

    return (
        <div class="tool">
            <ToolHeader
                tool={tool}
                icon={icon}
                favourite={favourite}
                label={label}
                onBack={onBack}
            />
            {tool.tier === "signIn" ? <p class="notice">{label("signInBody")}</p> : null}

            {tool.operations.length > 1 ? (
                <div class="tabs" role="tablist">
                    {tool.operations.map((candidate, index) => (
                        <button
                            key={candidate.name}
                            type="button"
                            role="tab"
                            aria-selected={index === operationIndex}
                            class="tab"
                            onClick={() => switchOperation(index)}
                        >
                            {candidate.title}
                        </button>
                    ))}
                </div>
            ) : null}

            {primary !== undefined ? (
                <div class="selection">
                    <button
                        type="button"
                        class="secondary"
                        onClick={() => {
                            counterRef.current += 1;
                            latestSelectionRef.current = counterRef.current;
                            send({ type: "useSelection", requestId: counterRef.current });
                        }}
                    >
                        {label("useSelection")}
                    </button>
                    {selectionNote ? <span class="problem">{label("noSelection")}</span> : null}
                </div>
            ) : null}

            {main.map(renderControl)}

            {optional.length > 0 ? (
                <details class="options">
                    <summary>{label("options")}</summary>
                    {optional.map(renderControl)}
                </details>
            ) : null}

            {operation.mode === "press" ? (
                <button
                    type="button"
                    class="primary"
                    disabled={!reading.ok || running}
                    onClick={() => execute(true)}
                >
                    {running ? label("running") : label("run")}
                </button>
            ) : null}

            <div class="result" ref={resultRef} tabIndex={-1} aria-live="polite">
                <h2>{label("output")}</h2>
                <ResultView
                    shown={shown}
                    language={operation.outputLanguage}
                    placeholder={label(operation.mode === "press" ? "pressRun" : "fillIn")}
                    label={label}
                />
            </div>
        </div>
    );
}

function ControlField({
    control,
    id,
    value,
    problem,
    code,
    label,
    onChange,
}: {
    control: Control;
    id: string;
    value: string | boolean | undefined;
    problem: string | undefined;
    code: string;
    label: (key: StringKey) => string;
    onChange: (value: string | boolean) => void;
}) {
    const typed = typeof value === "string" ? value : "";

    return (
        <div class="control">
            {control.kind === "boolean" ? (
                <label class="check">
                    <input
                        type="checkbox"
                        checked={value === true}
                        onChange={(event) => onChange(event.currentTarget.checked)}
                    />
                    {control.label}
                </label>
            ) : (
                <label for={id}>
                    {control.label}
                    {control.required ? <span class="req"> · {label("required")}</span> : null}
                </label>
            )}
            {control.description !== "" ? <div class="hint">{control.description}</div> : null}

            {control.kind === "text" && control.multiline ? (
                <CodeInput id={id} value={typed} language={code} rows={3} onInput={onChange} />
            ) : null}
            {control.kind === "text" && !control.multiline ? (
                <input
                    id={id}
                    class="field"
                    type="text"
                    value={typed}
                    spellcheck={false}
                    onInput={(event) => onChange(event.currentTarget.value)}
                />
            ) : null}
            {control.kind === "number" ? (
                <input
                    id={id}
                    class="field"
                    type="text"
                    inputMode="decimal"
                    value={typed}
                    onInput={(event) => onChange(event.currentTarget.value)}
                />
            ) : null}
            {control.kind === "choice" ? (
                <select
                    id={id}
                    class="field"
                    value={typed}
                    onChange={(event) => onChange(event.currentTarget.value)}
                >
                    {control.required ? null : <option value="" />}
                    {control.options.map((option) => (
                        <option key={option} value={option}>
                            {option}
                        </option>
                    ))}
                </select>
            ) : null}
            {control.kind === "json" ? (
                <CodeInput id={id} value={typed} language="json" rows={3} onInput={onChange} />
            ) : null}

            <div class="meta">
                {control.kind === "text" && control.maxLength !== null ? (
                    <span class={typed.length > control.maxLength ? "problem" : "muted"}>
                        {typed.length} / {control.maxLength} {label("characters")}
                    </span>
                ) : null}
                {problem !== undefined &&
                !(control.kind === "text" && control.maxLength !== null) ? (
                    <span class="problem">{problem}</span>
                ) : null}
                {problem !== undefined && control.kind === "text" && control.maxLength !== null ? (
                    <span class="problem">
                        {label("overLimit")} {control.maxLength}
                    </span>
                ) : null}
            </div>
        </div>
    );
}

function ResultView({
    shown,
    language,
    placeholder,
    label,
}: {
    shown: Shown | null;
    language: string;
    placeholder: string;
    label: (key: StringKey) => string;
}) {
    if (shown === null) {
        return <p class="muted">{placeholder}</p>;
    }

    const { result, requestId } = shown;

    if (result.kind === "refusal") {
        return (
            <div class="refusal" role="alert">
                <strong>{label("refused")}</strong> <code>{result.reason}</code>
                <p>{result.summary}</p>
            </div>
        );
    }

    const actions: readonly DeliverAction[] =
        result.kind === "file" ? ["save"] : DELIVER_ACTIONS.filter((action) => action !== "save");
    const painted = result.kind === "text" ? result.text.slice(0, MAX_PAINTED) : "";
    const hasParts = result.kind === "text" && result.parts.length > 0;

    return (
        <>
            {result.kind === "file" ? (
                <p>
                    <strong>{label("file")}</strong> {result.filename} · {result.size} B
                </p>
            ) : hasParts ? (
                result.parts.map((part, index) => (
                    <div class="part" key={part.label}>
                        <div class="part-head">
                            <h3>{part.label}</h3>
                            <button
                                type="button"
                                class="secondary small"
                                onClick={() =>
                                    send({
                                        type: "deliver",
                                        requestId,
                                        action: "copy",
                                        part: index,
                                    })
                                }
                            >
                                {label("copy")}
                            </button>
                            <button
                                type="button"
                                class="secondary small"
                                onClick={() =>
                                    send({
                                        type: "deliver",
                                        requestId,
                                        action: "insert",
                                        part: index,
                                    })
                                }
                            >
                                {label("insert")}
                            </button>
                        </div>
                        <pre class="code output">
                            <Tokens value={part.text.slice(0, MAX_PAINTED)} language="plain" />
                        </pre>
                    </div>
                ))
            ) : (
                <pre class="code output">
                    <Tokens value={painted} language={language} />
                </pre>
            )}
            {result.kind === "text" && result.text.length > MAX_PAINTED ? (
                <p class="muted">{label("truncated")}</p>
            ) : null}
            {hasParts ? null : <p class="muted">{result.summary}</p>}
            <div class="actions">
                {actions.map((action) => (
                    <button
                        key={action}
                        type="button"
                        class={action === "copy" || action === "save" ? "primary" : "secondary"}
                        onClick={() => send({ type: "deliver", requestId, action })}
                    >
                        {label(action === "copy" && hasParts ? "copyAll" : ACTION_LABEL[action])}
                    </button>
                ))}
            </div>
        </>
    );
}
