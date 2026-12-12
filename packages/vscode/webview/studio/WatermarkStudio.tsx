import { useRef, useState } from "preact/hooks";

import {
    applyGeminiMark,
    scanGeminiCorners,
} from "@/modules/watermark-remover/domain/gemini-image";
import { MAX_VIDEO_BYTES } from "@/modules/watermark-remover/domain/video-constants";
import { checkVideoFile } from "@/modules/watermark-remover/domain/video-file";
import { cleanVideo, probeVideo } from "@/modules/watermark-remover/domain/video-pipeline";
import { planCornerBox } from "@/modules/watermark-remover/domain/watermark-box";
import { hasVideoCodecs } from "@/modules/watermark-remover/domain/webcodecs";
import {
    BOX_CORNERS,
    type BoxCorner,
    type VideoCleanProgress,
    type VideoFailureReason,
} from "@/modules/watermark-remover/types";
import { toFilenameStem } from "@/modules/tools/domain/filenames";

import { send } from "../bus";
import { humanise } from "../../src/core/controls";
import { MAX_FILE_BASE64 } from "../../src/core/messages";
import { text, type Language, type StringKey } from "../strings";
import { base64Of, kb, pngOfPixels, pixelsOf, type Picture } from "./media";
import { describe, PicturePicker } from "./PicturePicker";

/** The longest side the page will paint: a frame is read back whole to find the mark. */
const MAX_SIDE = 16_384;

/** What the host will accept in one message, as a size of the finished file. */
const MAX_SAVE_BYTES = Math.floor((MAX_FILE_BASE64 * 3) / 4) - 1024;

type Mode = "image" | "video";

type ImageDone = { blob: Blob; url: string; corner: BoxCorner; coverage: number };
type VideoDone = { blob: Blob; seconds: number; audioKept: boolean };

function ImageMode({ language }: { language: Language }) {
    const label = (key: StringKey): string => text(language, key);
    const [picture, setPicture] = useState<Picture | null>(null);
    const [working, setWorking] = useState(false);
    const [failure, setFailure] = useState<StringKey | null>(null);
    const [done, setDone] = useState<ImageDone | null>(null);
    const resultRef = useRef<HTMLDivElement>(null);

    const run = async (): Promise<void> => {
        if (picture === null) {
            return;
        }

        setWorking(true);
        setFailure(null);
        setDone(null);

        try {
            const pixels = await pixelsOf(picture, MAX_SIDE);
            const size = { width: pixels.width, height: pixels.height };

            // Let the button's state reach the screen before the arithmetic holds the thread.
            await new Promise((resolve) => window.setTimeout(resolve, 0));

            const found = scanGeminiCorners(pixels.data, size);
            const report = found === null ? null : applyGeminiMark(pixels.data, size, found);

            if (found === null || report === null) {
                setFailure("wmNotFound");

                return;
            }

            // PNG, not the format it came in: a second lossy pass would touch the whole picture to
            // change one corner of it.
            const blob = await pngOfPixels(size.width, size.height, pixels.data);

            setDone({
                blob,
                url: URL.createObjectURL(blob),
                corner: found.corner,
                coverage: report.coverage,
            });
            window.setTimeout(() => resultRef.current?.scrollIntoView({ block: "nearest" }), 50);
        } catch {
            setFailure("wmFailed");
        } finally {
            setWorking(false);
        }
    };

    return (
        <div class="studio">
            <p class="muted">{label("wmImageNote")}</p>
            <PicturePicker
                language={language}
                multiple={false}
                summary={picture === null ? null : describe(picture)}
                onPictures={(next) => {
                    setDone(null);
                    setFailure(null);
                    setPicture(next[0] ?? null);
                }}
            />
            <div class="actions">
                <button
                    type="button"
                    class="primary"
                    disabled={picture === null || working}
                    onClick={() => void run()}
                >
                    {working ? label("working") : label("wmRun")}
                </button>
            </div>
            {failure !== null ? (
                <div class="refusal" role="alert">
                    {label(failure)}
                </div>
            ) : null}
            {done !== null && picture !== null ? (
                <div class="result" ref={resultRef} aria-live="polite">
                    <h2>{label("converted")}</h2>
                    <p class="muted">
                        {humanise(done.corner)} · {kb(done.blob.size)}
                    </p>
                    <img class="preview" src={done.url} alt={label("wmResultAlt")} />
                    <div class="actions">
                        <button
                            type="button"
                            class="primary"
                            onClick={() => {
                                void base64Of(done.blob).then((base64) =>
                                    send({
                                        type: "saveFile",
                                        filename: `${toFilenameStem(picture.file.name)}-clean.png`,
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
    );
}

const VIDEO_FAILURE_KEYS: Partial<Record<VideoFailureReason, StringKey>> = {
    unsupported_type: "wmVideoType",
    too_large: "wmVideoLarge",
    too_long: "wmVideoLong",
    unsupported_browser: "wmNoCodecs",
    undecodable: "wmNoCodecs",
    no_encoder: "wmNoCodecs",
    mark_not_found: "wmNotFound",
    empty_file: "wmVideoType",
};

function VideoMode({ language }: { language: Language }) {
    const label = (key: StringKey): string => text(language, key);
    const [file, setFile] = useState<File | null>(null);
    const [corner, setCorner] = useState<BoxCorner>("bottom-right");
    const [progress, setProgress] = useState<VideoCleanProgress | null>(null);
    const [failure, setFailure] = useState<StringKey | null>(null);
    const [done, setDone] = useState<VideoDone | null>(null);
    const abortRef = useRef<AbortController | null>(null);
    const resultRef = useRef<HTMLDivElement>(null);

    const choose = (next: File | undefined): void => {
        setDone(null);
        setFailure(null);

        if (next === undefined) {
            setFile(null);

            return;
        }

        const checked = checkVideoFile(next);

        if (!checked.ok) {
            setFile(null);
            setFailure(checked.reason === "too_large" ? "wmVideoLarge" : "wmVideoType");

            return;
        }

        setFile(next);
    };

    const run = async (): Promise<void> => {
        if (file === null) {
            return;
        }

        if (!hasVideoCodecs()) {
            setFailure("wmNoCodecs");

            return;
        }

        const controller = new AbortController();

        abortRef.current = controller;
        setFailure(null);
        setDone(null);
        setProgress({ stage: "reading", ratio: 0 });

        try {
            const probe = await probeVideo(file);

            if (!probe.ok) {
                setFailure(VIDEO_FAILURE_KEYS[probe.reason] ?? "wmFailed");

                return;
            }

            const box = planCornerBox(
                { width: probe.facts.width, height: probe.facts.height },
                corner,
            );
            const result = await cleanVideo({
                file,
                box,
                fillWholeBox: false,
                signal: controller.signal,
                onProgress: setProgress,
            });

            if (controller.signal.aborted) {
                return;
            }

            if (!result.ok) {
                setFailure(VIDEO_FAILURE_KEYS[result.reason] ?? "wmFailed");

                return;
            }

            setDone({
                blob: result.video.blob,
                seconds: result.video.durationSeconds,
                audioKept: result.video.audioKept,
            });
            window.setTimeout(() => resultRef.current?.scrollIntoView({ block: "nearest" }), 50);
        } catch {
            setFailure("wmFailed");
        } finally {
            setProgress(null);
            abortRef.current = null;
        }
    };

    return (
        <div class="studio">
            <p class="muted">{label("wmVideoNote")}</p>
            <div class="control">
                <label for="wm-video">{label("wmVideoFile")}</label>
                <input
                    id="wm-video"
                    class="field"
                    type="file"
                    accept="video/mp4,video/quicktime,video/webm,video/x-matroska,.mp4,.m4v,.mov,.webm,.mkv"
                    onChange={(event) => choose(event.currentTarget.files?.[0])}
                />
                {file !== null ? (
                    <p class="muted">
                        {file.name} · {kb(file.size)} · {kb(MAX_VIDEO_BYTES)} max
                    </p>
                ) : null}
            </div>
            <div class="control">
                <label for="wm-corner">{label("wmCorner")}</label>
                <select
                    id="wm-corner"
                    class="field"
                    value={corner}
                    onChange={(event) => setCorner(event.currentTarget.value as BoxCorner)}
                >
                    {BOX_CORNERS.map((id) => (
                        <option key={id} value={id}>
                            {humanise(id)}
                        </option>
                    ))}
                </select>
            </div>
            <div class="actions">
                <button
                    type="button"
                    class="primary"
                    disabled={file === null || progress !== null}
                    onClick={() => void run()}
                >
                    {label("wmRun")}
                </button>
                {progress !== null ? (
                    <button
                        type="button"
                        class="secondary"
                        onClick={() => abortRef.current?.abort()}
                    >
                        {label("cancel")}
                    </button>
                ) : null}
            </div>
            {progress !== null ? (
                <div class="result" aria-live="polite">
                    <p>
                        {humanise(progress.stage)} {Math.round(progress.ratio * 100)}%
                    </p>
                    <progress max={1} value={progress.ratio} />
                </div>
            ) : null}
            {failure !== null ? (
                <div class="refusal" role="alert">
                    {label(failure)}
                </div>
            ) : null}
            {done !== null && file !== null ? (
                <div class="result" ref={resultRef} aria-live="polite">
                    <h2>{label("converted")}</h2>
                    <p class="muted">
                        {kb(done.blob.size)} · {done.seconds.toFixed(1)} s
                        {done.audioKept ? "" : ` · ${label("wmNoAudio")}`}
                    </p>
                    {done.blob.size > MAX_SAVE_BYTES ? (
                        <div class="refusal" role="alert">
                            {label("wmTooBigToSave")}
                        </div>
                    ) : (
                        <div class="actions">
                            <button
                                type="button"
                                class="primary"
                                onClick={() => {
                                    void base64Of(done.blob).then((base64) =>
                                        send({
                                            type: "saveFile",
                                            filename: `${toFilenameStem(file.name)}-clean.mp4`,
                                            base64,
                                        }),
                                    );
                                }}
                            >
                                {label("wmSaveVideo")}
                            </button>
                        </div>
                    )}
                </div>
            ) : null}
        </div>
    );
}

export function WatermarkStudio({ language }: { language: Language }) {
    const label = (key: StringKey): string => text(language, key);
    const [mode, setMode] = useState<Mode>("image");

    return (
        <div class="studio">
            <p class="muted">{label("wmNote")}</p>
            <div class="tabs" role="tablist">
                {(["image", "video"] as const).map((id) => (
                    <button
                        key={id}
                        type="button"
                        role="tab"
                        aria-selected={mode === id}
                        class={mode === id ? "tab tab-on" : "tab"}
                        onClick={() => setMode(id)}
                    >
                        {label(id === "image" ? "wmTabImage" : "wmTabVideo")}
                    </button>
                ))}
            </div>
            {mode === "image" ? (
                <ImageMode language={language} />
            ) : (
                <VideoMode language={language} />
            )}
        </div>
    );
}
