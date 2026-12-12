import { useEffect, useState } from "preact/hooks";

import { send } from "../bus";
import {
    COMBINE_DIRECTIONS,
    planCombine,
    type CombineDirection,
} from "../../src/core/combine-plan";
import { text, type Language } from "../strings";
import { useDebounced } from "./hooks";
import { base64Of, blobOf, newCanvas, type Picture } from "./media";
import { PicturePicker } from "./PicturePicker";

function drawable(picture: Picture): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const image = new Image();

        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error("decode"));
        image.src = picture.url;
    });
}

export function CombineStudio({ language }: { language: Language }) {
    const label = (key: Parameters<typeof text>[1]): string => text(language, key);
    const [pictures, setPictures] = useState<readonly Picture[]>([]);
    const [direction, setDirection] = useState<CombineDirection>("horizontal");
    const [columns, setColumns] = useState(2);
    const [gap, setGap] = useState("0");
    const [background, setBackground] = useState("#ffffff");
    const [made, setMade] = useState<{ blob: Blob; url: string } | null>(null);
    const [failed, setFailed] = useState<string | null>(null);
    const settledGap = useDebounced(gap);

    useEffect(() => {
        if (pictures.length === 0) {
            return;
        }

        let live = true;
        const parsedGap = Number(settledGap.trim() === "" ? "0" : settledGap);
        const plan = planCombine(pictures, { direction, columns, gap: parsedGap });

        if (!plan.ok) {
            setFailed(plan.refusal);

            return;
        }

        void (async () => {
            try {
                const { canvas, context } = newCanvas(plan.width, plan.height);

                context.fillStyle = background;
                context.fillRect(0, 0, plan.width, plan.height);
                context.imageSmoothingQuality = "high";

                for (const [index, picture] of pictures.entries()) {
                    const place = plan.placements[index];

                    if (place !== undefined) {
                        context.drawImage(
                            await drawable(picture),
                            place.x,
                            place.y,
                            place.width,
                            place.height,
                        );
                    }
                }

                const blob = await blobOf(canvas, "image/png");

                if (live) {
                    setFailed(null);
                    setMade((previous) => {
                        if (previous !== null) {
                            URL.revokeObjectURL(previous.url);
                        }

                        return { blob, url: URL.createObjectURL(blob) };
                    });
                }
            } catch {
                if (live) {
                    setFailed("decode_failed");
                }
            }
        })();

        return () => {
            live = false;
        };
    }, [pictures, direction, columns, settledGap, background]);

    return (
        <div class="studio">
            <p class="muted">{label("offlineNote")}</p>
            <PicturePicker
                language={language}
                multiple
                summary={pictures.length === 0 ? null : `${pictures.length} ${label("images")}`}
                onPictures={(next) => setPictures(next)}
            />

            <div class="control">
                <label for="combine-direction">{label("direction")}</label>
                <select
                    id="combine-direction"
                    class="field"
                    value={direction}
                    onChange={(event) =>
                        setDirection(event.currentTarget.value as CombineDirection)
                    }
                >
                    {COMBINE_DIRECTIONS.map((option) => (
                        <option key={option} value={option}>
                            {label(option)}
                        </option>
                    ))}
                </select>
            </div>
            {direction === "grid" ? (
                <div class="control">
                    <label for="combine-columns">
                        {label("columns")}: {columns}
                    </label>
                    <input
                        id="combine-columns"
                        class="range"
                        type="range"
                        min={1}
                        max={8}
                        value={columns}
                        onInput={(event) => setColumns(Number(event.currentTarget.value))}
                    />
                </div>
            ) : null}
            <div class="studio-row">
                <div class="control">
                    <label for="combine-gap">{label("gap")}</label>
                    <input
                        id="combine-gap"
                        class="field"
                        type="text"
                        inputMode="numeric"
                        value={gap}
                        onInput={(event) => setGap(event.currentTarget.value)}
                    />
                </div>
                <div class="control">
                    <label for="combine-background">{label("background")}</label>
                    <input
                        id="combine-background"
                        class="field colour"
                        type="color"
                        value={background}
                        onInput={(event) => setBackground(event.currentTarget.value)}
                    />
                </div>
            </div>

            <div class="result" aria-live="polite">
                <h2>{label("converted")}</h2>
                {failed !== null ? (
                    <div class="refusal" role="alert">
                        {label(`refusal_${failed}` as Parameters<typeof text>[1])}
                    </div>
                ) : null}
                {made !== null && failed === null ? (
                    <>
                        <img class="preview" src={made.url} alt="" />
                        <div class="actions">
                            <button
                                type="button"
                                class="primary"
                                onClick={() => {
                                    void base64Of(made.blob).then((base64) =>
                                        send({
                                            type: "saveFile",
                                            filename: "combined.png",
                                            base64,
                                        }),
                                    );
                                }}
                            >
                                {label("saveImage")}
                            </button>
                        </div>
                    </>
                ) : null}
            </div>
        </div>
    );
}
