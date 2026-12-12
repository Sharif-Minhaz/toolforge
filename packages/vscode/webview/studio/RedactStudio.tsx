import { useEffect, useRef, useState } from "preact/hooks";

import { toFilenameStem } from "@/modules/tools/domain/filenames";
import { applyRegions } from "@/modules/image-redact/domain/apply";
import { MAX_REGIONS } from "@/modules/image-redact/domain/constants";
import { rectFromDrag } from "@/modules/image-redact/domain/geometry";
import { canAddRegion, newRegion, removeRegion } from "@/modules/image-redact/domain/regions";
import {
    REDACT_KINDS,
    type Rect,
    type RedactKind,
    type Region,
} from "@/modules/image-redact/types";

import { send } from "../bus";
import { text, type Language } from "../strings";
import { base64Of, pixelsOf, pngOfPixels, type Picture } from "./media";
import { describe, PicturePicker } from "./PicturePicker";

/** What is drawn on screen while covering areas; the saved file uses the full picture. */
const PREVIEW_SIDE = 900;

type Point = { readonly x: number; readonly y: number };

export function RedactStudio({ language }: { language: Language }) {
    const label = (key: Parameters<typeof text>[1]): string => text(language, key);
    const [picture, setPicture] = useState<Picture | null>(null);
    const [preview, setPreview] = useState<ImageData | null>(null);
    const [regions, setRegions] = useState<readonly Region[]>([]);
    const [kind, setKind] = useState<RedactKind>("blur");
    const [drag, setDrag] = useState<{ from: Point; to: Point } | null>(null);
    const [failed, setFailed] = useState(false);
    const [saving, setSaving] = useState(false);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const counterRef = useRef(0);

    useEffect(() => {
        if (picture === null) {
            return;
        }

        let live = true;

        pixelsOf(picture, PREVIEW_SIDE).then(
            (next) => live && setPreview(next),
            () => live && setFailed(true),
        );

        return () => {
            live = false;
        };
    }, [picture]);

    // Regions are in the picture's own pixels; the preview is smaller, so they are scaled to it.
    const scale = preview === null || picture === null ? 1 : preview.width / picture.width;

    useEffect(() => {
        const canvas = canvasRef.current;

        if (canvas === null || preview === null) {
            return;
        }

        canvas.width = preview.width;
        canvas.height = preview.height;

        const context = canvas.getContext("2d");

        if (context === null) {
            return;
        }

        context.putImageData(
            new ImageData(applyRegions(preview, regions, scale), preview.width, preview.height),
            0,
            0,
        );
        context.lineWidth = 2;
        context.strokeStyle = "#ff3b30"; // a canvas paint over a photograph, outside the theme
        context.setLineDash([6, 4]);

        for (const region of regions) {
            context.strokeRect(
                region.x * scale,
                region.y * scale,
                region.width * scale,
                region.height * scale,
            );
        }

        if (drag !== null) {
            context.strokeRect(
                Math.min(drag.from.x, drag.to.x) * scale,
                Math.min(drag.from.y, drag.to.y) * scale,
                Math.abs(drag.to.x - drag.from.x) * scale,
                Math.abs(drag.to.y - drag.from.y) * scale,
            );
        }
    }, [preview, regions, drag, scale]);

    const pointOf = (event: PointerEvent): Point | null => {
        const canvas = canvasRef.current;

        if (canvas === null || picture === null) {
            return null;
        }

        const box = canvas.getBoundingClientRect();

        return {
            x: ((event.clientX - box.left) / box.width) * picture.width,
            y: ((event.clientY - box.top) / box.height) * picture.height,
        };
    };

    const finish = (): void => {
        if (drag === null || picture === null) {
            setDrag(null);

            return;
        }

        const rect: Rect | null = rectFromDrag(drag.from, drag.to, picture);

        if (rect !== null && canAddRegion(regions.length)) {
            counterRef.current += 1;
            setRegions((current) => [...current, newRegion(`r${counterRef.current}`, kind, rect)]);
        }

        setDrag(null);
    };

    return (
        <div class="studio">
            <p class="muted">{label("offlineNote")}</p>
            <PicturePicker
                language={language}
                multiple={false}
                summary={picture === null ? null : describe(picture)}
                onPictures={(next) => {
                    setFailed(false);
                    setRegions([]);
                    setPreview(null);
                    setPicture(next[0] ?? null);
                }}
            />

            <div class="control">
                <label for="redact-kind">{label("coverWith")}</label>
                <select
                    id="redact-kind"
                    class="field"
                    value={kind}
                    onChange={(event) => setKind(event.currentTarget.value as RedactKind)}
                >
                    {REDACT_KINDS.map((option) => (
                        <option key={option} value={option}>
                            {label(`redact_${option}` as Parameters<typeof text>[1])}
                        </option>
                    ))}
                </select>
            </div>
            <p class="muted">
                {label("redactHelp")} ({regions.length} / {MAX_REGIONS})
            </p>

            <div class="result" aria-live="polite">
                <h2>{label("converted")}</h2>
                {failed ? (
                    <div class="refusal" role="alert">
                        {label("refusal_decode_failed")}
                    </div>
                ) : null}
                {preview !== null ? (
                    <canvas
                        class="preview redact-canvas"
                        ref={canvasRef}
                        onPointerDown={(event) => {
                            const point = pointOf(event);

                            if (point !== null) {
                                event.currentTarget.setPointerCapture(event.pointerId);
                                setDrag({ from: point, to: point });
                            }
                        }}
                        onPointerMove={(event) => {
                            const point = pointOf(event);

                            if (point !== null && drag !== null) {
                                setDrag({ from: drag.from, to: point });
                            }
                        }}
                        onPointerUp={finish}
                        onPointerCancel={() => setDrag(null)}
                    />
                ) : null}
                {regions.length > 0 && picture !== null ? (
                    <div class="actions">
                        <button
                            type="button"
                            class="secondary"
                            onClick={() =>
                                setRegions((current) =>
                                    current.length === 0
                                        ? current
                                        : removeRegion(
                                              current,
                                              current[current.length - 1]?.id ?? "",
                                          ),
                                )
                            }
                        >
                            {label("undo")}
                        </button>
                        <button type="button" class="secondary" onClick={() => setRegions([])}>
                            {label("clearAll")}
                        </button>
                        <button
                            type="button"
                            class="primary"
                            disabled={saving}
                            onClick={() => {
                                setSaving(true);
                                void (async () => {
                                    try {
                                        // The full picture, not the preview: what is saved is what was hidden at full size.
                                        const full = await pixelsOf(
                                            picture,
                                            Math.max(picture.width, picture.height),
                                        );
                                        const output = applyRegions(full, regions);
                                        const blob = await pngOfPixels(
                                            full.width,
                                            full.height,
                                            output,
                                        );

                                        send({
                                            type: "saveFile",
                                            filename: `${toFilenameStem(picture.file.name)}-redacted.png`,
                                            base64: await base64Of(blob),
                                        });
                                    } catch {
                                        setFailed(true);
                                    } finally {
                                        setSaving(false);
                                    }
                                })();
                            }}
                        >
                            {label("saveImage")}
                        </button>
                    </div>
                ) : null}
            </div>
        </div>
    );
}
