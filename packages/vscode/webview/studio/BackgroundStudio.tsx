import { useEffect, useMemo, useRef, useState } from "preact/hooks";

import {
    COMPOSITE_EXTENSIONS,
    defaultCompositeFormat,
} from "@/modules/background-remover/domain/filenames";
import { compositeSize, composeResult } from "@/modules/background-remover/domain/canvas";
import {
    DEFAULT_BACKGROUND_COLOR,
    DEFAULT_BLUR_STRENGTH,
    MAX_BLUR_STRENGTH,
    MIN_BLUR_STRENGTH,
} from "@/modules/background-remover/domain/constants";
import type { BackgroundChoice, CompositeFormat } from "@/modules/background-remover/types";
import {
    computeAlphaMask,
    CUTOUT_MODELS,
    firstRunBytes,
    resolveProgressPhase,
    RUNTIME_WASM_BYTES,
    toSegmentationInput,
} from "@/modules/tools/domain/segmentation";
import { toFilenameStem } from "@/modules/tools/domain/filenames";
import type { CutoutQuality, SegmentationProgress } from "@/modules/tools/types/segmentation";
import { CUTOUT_QUALITIES } from "@/modules/tools/types/segmentation";

import { send } from "../bus";
import { humanise } from "../../src/core/controls";
import { text, type Language } from "../strings";
import { useDebounced } from "./hooks";
import { base64Of, kb, type Picture } from "./media";
import { describe, PicturePicker } from "./PicturePicker";

type Kind = BackgroundChoice["kind"];
const KINDS: readonly Kind[] = ["transparent", "color", "blur"];
const FORMATS: readonly CompositeFormat[] = ["png", "webp", "jpeg"];

function decode(picture: Picture): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const image = new Image();

        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error("decode"));
        image.src = picture.url;
    });
}

/**
 * Cuts the subject out of a picture with the site's own model, in this page. The
 * model is fetched once from its publisher the first time (the size is shown
 * before), then the picture never leaves the machine. Runs only in the model tab.
 */
export function BackgroundStudio({ language }: { language: Language }) {
    const label = (key: Parameters<typeof text>[1]): string => text(language, key);
    const [picture, setPicture] = useState<Picture | null>(null);
    const [source, setSource] = useState<HTMLImageElement | null>(null);
    const [quality, setQuality] = useState<CutoutQuality>("fast");
    const [mask, setMask] = useState<ImageBitmap | null>(null);
    const [progress, setProgress] = useState<SegmentationProgress | null>(null);
    const [failure, setFailure] = useState<
        "model_unavailable" | "removal_failed" | "decode" | null
    >(null);
    const [kind, setKind] = useState<Kind>("transparent");
    const [colour, setColour] = useState(DEFAULT_BACKGROUND_COLOR);
    const [blur, setBlur] = useState(DEFAULT_BLUR_STRENGTH);
    const [format, setFormat] = useState<CompositeFormat>("png");
    const [result, setResult] = useState<{ blob: Blob; url: string } | null>(null);
    const startedRef = useRef(0);
    const resultRef = useRef<HTMLDivElement>(null);
    const settledColour = useDebounced(colour);
    const settledBlur = useDebounced(blur);

    const background = useMemo<BackgroundChoice>(
        () =>
            kind === "color"
                ? { kind: "color", color: settledColour }
                : kind === "blur"
                  ? { kind: "blur", strength: settledBlur }
                  : { kind: "transparent" },
        [kind, settledColour, settledBlur],
    );

    useEffect(() => {
        if (picture === null) {
            return;
        }

        let live = true;

        decode(picture).then(
            (image) => live && setSource(image),
            () => live && setFailure("decode"),
        );

        return () => {
            live = false;
        };
    }, [picture]);

    // Redrawn whenever the choice changes; the model is not run again.
    useEffect(() => {
        if (source === null || mask === null) {
            return;
        }

        let live = true;

        void composeResult({
            source,
            size: compositeSize({ width: source.naturalWidth, height: source.naturalHeight }),
            mask,
            background,
            backgroundImage: null,
            format,
        }).then((blob) => {
            if (!live) {
                return;
            }

            if (blob === null) {
                setFailure("removal_failed");

                return;
            }

            setResult((previous) => {
                if (previous !== null) {
                    URL.revokeObjectURL(previous.url);
                }

                return { blob, url: URL.createObjectURL(blob) };
            });
        });

        return () => {
            live = false;
        };
    }, [source, mask, background, format]);

    const run = async (): Promise<void> => {
        if (source === null) {
            return;
        }

        setFailure(null);
        setMask(null);
        setResult(null);
        startedRef.current = performance.now();
        setProgress({ phase: "compute", ratio: 0 });

        const input = await toSegmentationInput(source);

        if (input === null) {
            setProgress(null);
            setFailure("removal_failed");

            return;
        }

        const outcome = await computeAlphaMask(input, quality, (reported) =>
            setProgress({
                ...reported,
                phase: resolveProgressPhase(reported.phase, performance.now() - startedRef.current),
            }),
        );

        setProgress(null);

        if (!outcome.ok) {
            setFailure(outcome.reason);

            return;
        }

        setMask(await createImageBitmap(outcome.mask));
        // A result produced by a press is brought into view.
        window.setTimeout(() => resultRef.current?.scrollIntoView({ block: "nearest" }), 50);
    };

    const size = firstRunBytes(quality, RUNTIME_WASM_BYTES.cpu);

    return (
        <div class="studio">
            <p class="muted">{label("bgNote")}</p>
            <PicturePicker
                language={language}
                multiple={false}
                summary={picture === null ? null : describe(picture)}
                onPictures={(next) => {
                    setFailure(null);
                    setMask(null);
                    setResult(null);
                    setSource(null);
                    setPicture(next[0] ?? null);
                }}
            />

            <div class="control">
                <label for="bg-quality">{label("bgQuality")}</label>
                <select
                    id="bg-quality"
                    class="field"
                    value={quality}
                    onChange={(event) => setQuality(event.currentTarget.value as CutoutQuality)}
                >
                    {CUTOUT_QUALITIES.map((id) => (
                        <option key={id} value={id}>
                            {humanise(id)} · {kb(CUTOUT_MODELS[id].bytes)}
                        </option>
                    ))}
                </select>
                <p class="muted">
                    {label("bgDownload")} {kb(size)}
                </p>
            </div>

            <div class="actions">
                <button
                    type="button"
                    class="primary"
                    disabled={source === null || progress !== null}
                    onClick={() => void run()}
                >
                    {label("bgRun")}
                </button>
            </div>

            {progress !== null ? (
                <div class="result" aria-live="polite">
                    <p>
                        {progress.phase === "download"
                            ? label("bgDownloading")
                            : label("bgCutting")}{" "}
                        {Math.round(progress.ratio * 100)}%
                    </p>
                    <progress max={1} value={progress.ratio} />
                </div>
            ) : null}

            {failure !== null ? (
                <div class="refusal" role="alert">
                    {failure === "model_unavailable"
                        ? label("bgModelUnavailable")
                        : failure === "decode"
                          ? label("refusal_decode_failed")
                          : label("bgFailed")}
                </div>
            ) : null}

            {mask !== null ? (
                <div class="result" ref={resultRef} aria-live="polite">
                    <h2>{label("converted")}</h2>
                    <div class="control">
                        <label for="bg-kind">{label("bgBackground")}</label>
                        <select
                            id="bg-kind"
                            class="field"
                            value={kind}
                            onChange={(event) => {
                                const next = event.currentTarget.value as Kind;

                                setKind(next);
                                setFormat(
                                    defaultCompositeFormat(
                                        next === "color"
                                            ? { kind: "color", color: colour }
                                            : next === "blur"
                                              ? { kind: "blur", strength: blur }
                                              : { kind: "transparent" },
                                    ),
                                );
                            }}
                        >
                            {KINDS.map((id) => (
                                <option key={id} value={id}>
                                    {humanise(id === "color" ? "colour" : id)}
                                </option>
                            ))}
                        </select>
                    </div>
                    {kind === "color" ? (
                        <div class="control">
                            <label for="bg-colour">{label("bgColour")}</label>
                            <input
                                id="bg-colour"
                                class="field colour"
                                type="color"
                                value={colour}
                                onInput={(event) => setColour(event.currentTarget.value)}
                            />
                        </div>
                    ) : null}
                    {kind === "blur" ? (
                        <div class="control">
                            <label for="bg-blur">
                                {label("strength")}: {blur}
                            </label>
                            <input
                                id="bg-blur"
                                class="range"
                                type="range"
                                min={MIN_BLUR_STRENGTH}
                                max={MAX_BLUR_STRENGTH}
                                value={blur}
                                onInput={(event) => setBlur(Number(event.currentTarget.value))}
                            />
                        </div>
                    ) : null}
                    <div class="control">
                        <label for="bg-format">{label("format")}</label>
                        <select
                            id="bg-format"
                            class="field"
                            value={format}
                            onChange={(event) =>
                                setFormat(event.currentTarget.value as CompositeFormat)
                            }
                        >
                            {FORMATS.map((id) => (
                                <option
                                    key={id}
                                    value={id}
                                    disabled={kind === "transparent" && id === "jpeg"}
                                >
                                    {id.toUpperCase()}
                                </option>
                            ))}
                        </select>
                    </div>
                    {result !== null && picture !== null ? (
                        <div>
                            <div class="checker">
                                <img class="preview" src={result.url} alt={label("bgResultAlt")} />
                            </div>
                            <p class="muted">{kb(result.blob.size)}</p>
                            <div class="actions">
                                <button
                                    type="button"
                                    class="primary"
                                    onClick={() => {
                                        void base64Of(result.blob).then((base64) =>
                                            send({
                                                type: "saveFile",
                                                filename: `${toFilenameStem(picture.file.name)}-cutout.${COMPOSITE_EXTENSIONS[format]}`,
                                                base64,
                                            }),
                                        );
                                    }}
                                >
                                    {label("saveImage")}
                                </button>
                            </div>
                        </div>
                    ) : null}
                </div>
            ) : null}
        </div>
    );
}
