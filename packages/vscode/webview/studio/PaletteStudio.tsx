import { useEffect, useState } from "preact/hooks";

import { buildHistogram } from "@/modules/color-extractor/domain/histogram";
import { extractPalette, clampCount } from "@/modules/color-extractor/domain/palette";
import { formatColor, formatCss, readableOn, toHex } from "@/modules/color-extractor/domain/format";
import { MAX_COUNT, MIN_COUNT } from "@/modules/color-extractor/domain/constants";
import {
    PALETTE_FORMATS,
    type ExtractedColor,
    type PaletteFormat,
} from "@/modules/color-extractor/types";

import { send } from "../bus";
import { text, type Language } from "../strings";
import { useDebounced } from "./hooks";
import { pixelsOf, type Picture } from "./media";
import { describe, PicturePicker } from "./PicturePicker";

/** The histogram is built from a downscaled copy: the palette is the same, the wait is not. */
const SAMPLE_SIDE = 400;

export function PaletteStudio({ language }: { language: Language }) {
    const label = (key: Parameters<typeof text>[1]): string => text(language, key);
    const [picture, setPicture] = useState<Picture | null>(null);
    const [pixels, setPixels] = useState<ImageData | null>(null);
    const [count, setCount] = useState(6);
    const [format, setFormat] = useState<PaletteFormat>("hex");
    const [failed, setFailed] = useState(false);
    const settledCount = useDebounced(count);
    const [colors, setColors] = useState<readonly ExtractedColor[]>([]);

    useEffect(() => {
        if (picture === null) {
            return;
        }

        let live = true;

        pixelsOf(picture, SAMPLE_SIDE).then(
            (next) => live && setPixels(next),
            () => live && setFailed(true),
        );

        return () => {
            live = false;
        };
    }, [picture]);

    useEffect(() => {
        if (pixels === null) {
            return;
        }

        const histogram = buildHistogram(pixels.data, pixels.width, pixels.height);

        setColors(extractPalette(histogram, clampCount(settledCount)));
    }, [pixels, settledCount]);

    return (
        <div class="studio">
            <p class="muted">{label("offlineNote")}</p>
            <PicturePicker
                language={language}
                multiple={false}
                summary={picture === null ? null : describe(picture)}
                onPictures={(next) => {
                    setFailed(false);
                    setColors([]);
                    setPixels(null);
                    setPicture(next[0] ?? null);
                }}
            />

            <div class="control">
                <label for="palette-count">
                    {label("colours")}: {count}
                </label>
                <input
                    id="palette-count"
                    class="range"
                    type="range"
                    min={MIN_COUNT}
                    max={MAX_COUNT}
                    value={count}
                    onInput={(event) => setCount(Number(event.currentTarget.value))}
                />
            </div>
            <div class="control">
                <label for="palette-format">{label("format")}</label>
                <select
                    id="palette-format"
                    class="field"
                    value={format}
                    onChange={(event) => setFormat(event.currentTarget.value as PaletteFormat)}
                >
                    {PALETTE_FORMATS.map((option) => (
                        <option key={option} value={option}>
                            {option.toUpperCase()}
                        </option>
                    ))}
                </select>
            </div>

            <div class="result" aria-live="polite">
                <h2>{label("converted")}</h2>
                {failed ? (
                    <div class="refusal" role="alert">
                        {label("refusal_decode_failed")}
                    </div>
                ) : null}
                <ul class="swatches">
                    {colors.map((color) => {
                        const written = formatColor(color, format);
                        const ink = readableOn(color) === "light" ? "swatch-dark" : "swatch-light";

                        return (
                            <li key={toHex(color)}>
                                <button
                                    type="button"
                                    class={`swatch ${ink}`}
                                    ref={(element) => {
                                        // Painted through the style object: the policy blocks a style attribute.
                                        if (element !== null) {
                                            element.style.backgroundColor = toHex(color);
                                        }
                                    }}
                                    title={label("copy")}
                                    onClick={() => send({ type: "copyText", text: written })}
                                >
                                    <span>{written}</span>
                                    <span>{Math.round(color.share * 100)}%</span>
                                </button>
                            </li>
                        );
                    })}
                </ul>
                {colors.length > 0 ? (
                    <div class="actions">
                        <button
                            type="button"
                            class="primary"
                            onClick={() =>
                                send({ type: "copyText", text: formatCss(colors, format) })
                            }
                        >
                            {label("copyCss")}
                        </button>
                    </div>
                ) : null}
            </div>
        </div>
    );
}
