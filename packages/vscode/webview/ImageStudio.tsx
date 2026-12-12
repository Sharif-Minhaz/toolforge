import { useEffect, useMemo, useRef, useState } from "preact/hooks";

import {
    MAX_INPUT_BYTES,
    OUTPUT_FORMATS,
    planImage,
    savingPercent,
    type FormatChoice,
    type ImagePlan,
} from "../src/core/image-plan";
import type { StudioKind } from "../src/core/studios";
import { send } from "./bus";
import { base64Of, encodePicture, kb } from "./studio/media";
import { text, type Language, type StringKey } from "./strings";

/**
 * The minimal image tools, drawn on a canvas in this page. Nothing is uploaded:
 * the picture is read, redrawn and re-encoded here, and only the finished file
 * goes to the extension, to be saved where the reader chooses.
 */

type Loaded = {
    readonly file: File;
    readonly url: string;
    readonly width: number;
    readonly height: number;
};

type Made = {
    readonly blob: Blob;
    readonly url: string;
    readonly filename: string;
    readonly width: number;
    readonly height: number;
};

type Failure = "decode_failed" | "encode_failed";

function readSize(value: string): number | null {
    const trimmed = value.trim();

    if (trimmed === "") {
        return null;
    }

    const number = Number(trimmed);

    // A non-number is kept as 0 so the plan refuses it by name rather than ignoring it.
    return Number.isFinite(number) ? number : 0;
}

function decode(file: File): Promise<Loaded> {
    const url = URL.createObjectURL(file);

    return new Promise((resolve, reject) => {
        const image = new Image();

        image.onload = () =>
            resolve({ file, url, width: image.naturalWidth, height: image.naturalHeight });
        image.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error("decode"));
        };
        image.src = url;
    });
}

export function ImageStudio({ kind, language }: { kind: StudioKind; language: Language }) {
    const label = (key: StringKey): string => text(language, key);
    const [loaded, setLoaded] = useState<Loaded | null>(null);
    const [made, setMade] = useState<Made | null>(null);
    const [failure, setFailure] = useState<string | null>(null);
    const [working, setWorking] = useState(false);
    const [format, setFormat] = useState<FormatChoice>(kind === "convert" ? "webp" : "same");
    const [quality, setQuality] = useState(kind === "compress" ? 70 : 85);
    const [width, setWidth] = useState("");
    const [height, setHeight] = useState("");
    const [keepAspect, setKeepAspect] = useState(true);
    const generationRef = useRef(0);
    const resultRef = useRef<HTMLDivElement>(null);

    const choose = (file: File | undefined): void => {
        if (file === undefined) {
            return;
        }

        setFailure(null);
        setMade(null);

        const early = planImage(
            kind,
            { name: file.name, type: file.type, size: file.size, width: 1, height: 1 },
            {
                format: "same",
                quality: 80,
                width: null,
                height: null,
                keepAspect: true,
            },
        );

        if (!early.ok && early.refusal !== "bad_size") {
            setLoaded(null);
            setFailure(early.refusal);

            return;
        }

        decode(file).then(
            (next) => {
                setLoaded((previous) => {
                    if (previous !== null) {
                        URL.revokeObjectURL(previous.url);
                    }

                    return next;
                });
                setWidth(kind === "resize" ? String(next.width) : "");
                setHeight("");
            },
            () => {
                setLoaded(null);
                setFailure("decode_failed" satisfies Failure);
            },
        );
    };

    const plan: ImagePlan | null = useMemo(
        () =>
            loaded === null
                ? null
                : planImage(
                      kind,
                      {
                          name: loaded.file.name,
                          type: loaded.file.type,
                          size: loaded.file.size,
                          width: loaded.width,
                          height: loaded.height,
                      },
                      {
                          format,
                          quality,
                          width: readSize(width),
                          height: readSize(height),
                          keepAspect,
                      },
                  ),
        [kind, loaded, format, quality, width, height, keepAspect],
    );

    // Redraw 300 ms after the last change: the slider and the size boxes are typed into.
    useEffect(() => {
        if (loaded === null || plan === null || !plan.ok) {
            return undefined;
        }

        const mine = generationRef.current + 1;

        generationRef.current = mine;
        setWorking(true);

        const timer = setTimeout(() => {
            encodePicture(loaded.url, plan).then(
                (blob) => {
                    if (generationRef.current !== mine) {
                        return;
                    }

                    setFailure(null);
                    setWorking(false);
                    setMade((previous) => {
                        if (previous !== null) {
                            URL.revokeObjectURL(previous.url);
                        }

                        return {
                            blob,
                            url: URL.createObjectURL(blob),
                            filename: plan.filename,
                            width: plan.width,
                            height: plan.height,
                        };
                    });
                },
                (error: unknown) => {
                    if (generationRef.current === mine) {
                        setWorking(false);
                        setMade(null);
                        setFailure(
                            error instanceof Error && error.message === "decode"
                                ? "decode_failed"
                                : "encode_failed",
                        );
                    }
                },
            );
        }, 300);

        return () => clearTimeout(timer);
    }, [loaded, plan]);

    const refusal = failure ?? (plan !== null && !plan.ok ? plan.refusal : null);
    const saving =
        made !== null && loaded !== null ? savingPercent(loaded.file.size, made.blob.size) : 0;

    return (
        <div class="studio">
            <p class="muted">{label("offlineNote")}</p>

            <div
                class="drop"
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                    event.preventDefault();
                    choose(event.dataTransfer?.files[0]);
                }}
            >
                <label class="secondary file-button">
                    {label("chooseFile")}
                    <input
                        type="file"
                        accept="image/*"
                        hidden
                        onChange={(event) => choose(event.currentTarget.files?.[0])}
                    />
                </label>{" "}
                <span class="muted">{label("dropHere")}</span>
                {loaded !== null ? (
                    <p class="muted">
                        {loaded.file.name} · {loaded.width} × {loaded.height} ·{" "}
                        {kb(loaded.file.size)}
                    </p>
                ) : null}
            </div>

            {kind === "resize" ? (
                <div class="studio-row">
                    <div class="control">
                        <label for="studio-width">{label("width")}</label>
                        <input
                            id="studio-width"
                            class="field"
                            type="text"
                            inputMode="numeric"
                            value={width}
                            onInput={(event) => setWidth(event.currentTarget.value)}
                        />
                    </div>
                    <div class="control">
                        <label for="studio-height">{label("height")}</label>
                        <input
                            id="studio-height"
                            class="field"
                            type="text"
                            inputMode="numeric"
                            value={height}
                            onInput={(event) => setHeight(event.currentTarget.value)}
                        />
                    </div>
                </div>
            ) : null}
            {kind === "resize" ? (
                <label class="check">
                    <input
                        type="checkbox"
                        checked={keepAspect}
                        onChange={(event) => setKeepAspect(event.currentTarget.checked)}
                    />
                    {label("keepAspect")}
                </label>
            ) : null}

            <div class="control">
                <label for="studio-format">{label("format")}</label>
                <select
                    id="studio-format"
                    class="field"
                    value={format}
                    onChange={(event) => setFormat(event.currentTarget.value as FormatChoice)}
                >
                    {kind === "convert" ? null : (
                        <option value="same">{label("sameFormat")}</option>
                    )}
                    {OUTPUT_FORMATS.map((option) => (
                        <option key={option} value={option}>
                            {option.toUpperCase()}
                        </option>
                    ))}
                </select>
            </div>

            <div class="control">
                <label for="studio-quality">
                    {label("quality")}: {quality}
                </label>
                <input
                    id="studio-quality"
                    class="range"
                    type="range"
                    min="1"
                    max="100"
                    value={quality}
                    disabled={plan !== null && plan.ok && plan.quality === null}
                    onInput={(event) => setQuality(Number(event.currentTarget.value))}
                />
            </div>

            <div class="result" ref={resultRef} tabIndex={-1} aria-live="polite">
                <h2>{label("converted")}</h2>
                {refusal !== null ? (
                    <div class="refusal" role="alert">
                        {label(`refusal_${refusal}` as StringKey)}
                    </div>
                ) : null}
                {working ? <p class="muted">{label("working")}</p> : null}
                {made !== null && refusal === null ? (
                    <>
                        <img class="preview" src={made.url} alt={made.filename} />
                        <p>
                            <strong>{made.filename}</strong> · {made.width} × {made.height} ·{" "}
                            {kb(made.blob.size)}
                            {loaded !== null ? (
                                <span class={saving < 0 ? "problem" : "muted"}>
                                    {" "}
                                    ·{" "}
                                    {saving < 0
                                        ? `${-saving}% ${label("larger")}`
                                        : `${saving}% ${label("smaller")}`}
                                </span>
                            ) : null}
                        </p>
                        <div class="actions">
                            <button
                                type="button"
                                class="primary"
                                disabled={working}
                                onClick={() => {
                                    void base64Of(made.blob).then((base64) =>
                                        send({ type: "saveFile", filename: made.filename, base64 }),
                                    );
                                }}
                            >
                                {label("saveImage")}
                            </button>
                        </div>
                    </>
                ) : null}
            </div>
            <p class="muted">{MAX_INPUT_BYTES / (1024 * 1024)} MB</p>
        </div>
    );
}
