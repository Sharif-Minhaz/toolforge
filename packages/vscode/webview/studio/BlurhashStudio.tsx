import { useEffect, useRef, useState } from "preact/hooks";

import {
    averageColorHex,
    decodeBlurhash,
    encodeBlurhash,
} from "@/modules/blur-placeholder/domain/blurhash";

import { send } from "../bus";
import { text, type Language } from "../strings";
import { useDebounced } from "./hooks";
import { pixelsOf, type Picture } from "./media";
import { describe, PicturePicker } from "./PicturePicker";

/** The hash does not depend on size, so a small copy gives the same string far faster. */
const ENCODE_SIDE = 64;

export function BlurhashStudio({ language }: { language: Language }) {
    const label = (key: Parameters<typeof text>[1]): string => text(language, key);
    const [picture, setPicture] = useState<Picture | null>(null);
    const [pixels, setPixels] = useState<ImageData | null>(null);
    const [across, setAcross] = useState(4);
    const [down, setDown] = useState(3);
    const [failed, setFailed] = useState(false);
    const settledAcross = useDebounced(across);
    const settledDown = useDebounced(down);
    const previewRef = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        if (picture === null) {
            return;
        }

        let live = true;

        pixelsOf(picture, ENCODE_SIDE).then(
            (next) => live && setPixels(next),
            () => live && setFailed(true),
        );

        return () => {
            live = false;
        };
    }, [picture]);

    const encoded = pixels === null ? null : encodeBlurhash(pixels, settledAcross, settledDown);
    const hash = encoded !== null && encoded.ok ? encoded.hash : null;

    useEffect(() => {
        const canvas = previewRef.current;

        if (hash === null || canvas === null) {
            return;
        }

        const decoded = decodeBlurhash(hash, 32, 32);

        if (decoded.ok) {
            canvas.width = 32;
            canvas.height = 32;
            canvas.getContext("2d")?.putImageData(new ImageData(decoded.pixels, 32, 32), 0, 0);
        }
    }, [hash]);

    return (
        <div class="studio">
            <p class="muted">{label("offlineNote")}</p>
            <PicturePicker
                language={language}
                multiple={false}
                summary={picture === null ? null : describe(picture)}
                onPictures={(next) => {
                    setFailed(false);
                    setPixels(null);
                    setPicture(next[0] ?? null);
                }}
            />
            <div class="studio-row">
                <div class="control">
                    <label for="hash-across">
                        {label("columns")}: {across}
                    </label>
                    <input
                        id="hash-across"
                        class="range"
                        type="range"
                        min={1}
                        max={9}
                        value={across}
                        onInput={(event) => setAcross(Number(event.currentTarget.value))}
                    />
                </div>
                <div class="control">
                    <label for="hash-down">
                        {label("rows")}: {down}
                    </label>
                    <input
                        id="hash-down"
                        class="range"
                        type="range"
                        min={1}
                        max={9}
                        value={down}
                        onInput={(event) => setDown(Number(event.currentTarget.value))}
                    />
                </div>
            </div>

            <div class="result" aria-live="polite">
                <h2>{label("converted")}</h2>
                {failed ? (
                    <div class="refusal" role="alert">
                        {label("refusal_decode_failed")}
                    </div>
                ) : null}
                {hash !== null ? (
                    <>
                        <div class="part">
                            <div class="part-head">
                                <h3>BlurHash</h3>
                                <button
                                    type="button"
                                    class="secondary small"
                                    onClick={() => send({ type: "copyText", text: hash })}
                                >
                                    {label("copy")}
                                </button>
                            </div>
                            <pre class="code output">{hash}</pre>
                        </div>
                        <canvas class="blurhash-preview" ref={previewRef} />
                        <p class="muted">{averageColorHex(hash) ?? ""}</p>
                    </>
                ) : null}
            </div>
        </div>
    );
}
