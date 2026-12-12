import { useEffect, useRef, useState } from "preact/hooks";

import { applyFilter } from "@/modules/image-filters/domain/filters";
import { defaultStrength, LOOKS, strengthApplies } from "@/modules/image-filters/domain/looks";
import { FILTER_IDS, type FilterId } from "@/modules/image-filters/types";
import { toFilenameStem } from "@/modules/tools/domain/filenames";

import { send } from "../bus";
import { humanise } from "../../src/core/controls";
import { text, type Language } from "../strings";
import { useDebounced } from "./hooks";
import { base64Of, pixelsOf, pngOfPixels, type Picture } from "./media";
import { describe, PicturePicker } from "./PicturePicker";

/** Saved at up to this many pixels on the long side: the look is computed per pixel in this page. */
const MAX_SIDE = 2400;

export function FiltersStudio({ language }: { language: Language }) {
    const label = (key: Parameters<typeof text>[1]): string => text(language, key);
    const [picture, setPicture] = useState<Picture | null>(null);
    const [filter, setFilter] = useState<FilterId>("grayscale");
    const [strength, setStrength] = useState(defaultStrength("grayscale"));
    const [failed, setFailed] = useState(false);
    const [working, setWorking] = useState(false);
    const [pixels, setPixels] = useState<ImageData | null>(null);
    const [result, setResult] = useState<Blob | null>(null);
    const previewRef = useRef<HTMLCanvasElement>(null);
    const settledFilter = useDebounced(filter);
    const settledStrength = useDebounced(strength);

    useEffect(() => {
        if (picture === null) {
            return;
        }

        let live = true;

        pixelsOf(picture, MAX_SIDE).then(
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

        let live = true;
        const output = applyFilter(pixels, settledFilter, settledStrength);
        const canvas = previewRef.current;

        if (canvas !== null) {
            canvas.width = pixels.width;
            canvas.height = pixels.height;
            canvas
                .getContext("2d")
                ?.putImageData(new ImageData(output, pixels.width, pixels.height), 0, 0);
        }

        setWorking(true);
        pngOfPixels(pixels.width, pixels.height, output).then(
            (blob) => {
                if (live) {
                    setResult(blob);
                    setWorking(false);
                }
            },
            () => {
                if (live) {
                    setFailed(true);
                    setWorking(false);
                }
            },
        );

        return () => {
            live = false;
        };
    }, [pixels, settledFilter, settledStrength]);

    const spec = LOOKS[filter];

    return (
        <div class="studio">
            <p class="muted">{label("offlineNote")}</p>
            <PicturePicker
                language={language}
                multiple={false}
                summary={picture === null ? null : describe(picture)}
                onPictures={(next) => {
                    setFailed(false);
                    setResult(null);
                    setPixels(null);
                    setPicture(next[0] ?? null);
                }}
            />

            <div class="control">
                <label for="filter-look">{label("filter")}</label>
                <select
                    id="filter-look"
                    class="field"
                    value={filter}
                    onChange={(event) => {
                        const next = event.currentTarget.value as FilterId;

                        setFilter(next);
                        setStrength(defaultStrength(next));
                    }}
                >
                    {FILTER_IDS.map((id) => (
                        <option key={id} value={id}>
                            {humanise(id)}
                        </option>
                    ))}
                </select>
            </div>

            {strengthApplies(filter) ? (
                <div class="control">
                    <label for="filter-strength">
                        {label("strength")}: {strength}
                    </label>
                    <input
                        id="filter-strength"
                        class="range"
                        type="range"
                        min={spec.min}
                        max={spec.max}
                        value={strength}
                        onInput={(event) => setStrength(Number(event.currentTarget.value))}
                    />
                </div>
            ) : null}

            <div class="result" aria-live="polite">
                <h2>{label("converted")}</h2>
                {failed ? (
                    <div class="refusal" role="alert">
                        {label("refusal_decode_failed")}
                    </div>
                ) : null}
                {pixels !== null ? <canvas class="preview" ref={previewRef} /> : null}
                {working ? <p class="muted">{label("working")}</p> : null}
                {result !== null && picture !== null ? (
                    <div class="actions">
                        <button
                            type="button"
                            class="primary"
                            disabled={working}
                            onClick={() => {
                                void base64Of(result).then((base64) =>
                                    send({
                                        type: "saveFile",
                                        filename: `${toFilenameStem(picture.file.name)}-${filter}.png`,
                                        base64,
                                    }),
                                );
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
