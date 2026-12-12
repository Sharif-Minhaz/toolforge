import { useEffect, useState } from "preact/hooks";

import { clampAxis, planGrid } from "@/modules/image-splitter/domain/grid";
import { extractTile } from "@/modules/image-splitter/domain/tile";
import { MAX_AXIS } from "@/modules/image-splitter/domain/constants";
import { toFilenameStem } from "@/modules/tools/domain/filenames";

import { send } from "../bus";
import { MAX_PIXELS } from "../../src/core/image-plan";
import { text, type Language } from "../strings";
import { useDebounced } from "./hooks";
import { base64Of, pixelsOf, pngOfPixels, type Picture } from "./media";
import { describe, PicturePicker } from "./PicturePicker";

type Tile = { readonly filename: string; readonly blob: Blob; readonly url: string };

export function SplitStudio({ language }: { language: Language }) {
    const label = (key: Parameters<typeof text>[1]): string => text(language, key);
    const [picture, setPicture] = useState<Picture | null>(null);
    const [columns, setColumns] = useState(2);
    const [rows, setRows] = useState(2);
    const [tiles, setTiles] = useState<readonly Tile[]>([]);
    const [failed, setFailed] = useState<string | null>(null);
    const [working, setWorking] = useState(false);
    const settledColumns = useDebounced(columns);
    const settledRows = useDebounced(rows);

    useEffect(() => {
        if (picture === null) {
            return;
        }

        if (picture.width * picture.height > MAX_PIXELS) {
            setFailed("too_many_pixels");

            return;
        }

        let live = true;

        setWorking(true);
        setFailed(null);

        void (async () => {
            try {
                // The picture at its own size: cutting is a byte copy, so no pixel is changed.
                const pixels = await pixelsOf(picture, Math.max(picture.width, picture.height));
                const stem = toFilenameStem(picture.file.name);
                const grid = planGrid(pixels, settledColumns, settledRows);
                const made: Tile[] = [];

                for (const tile of grid) {
                    const piece = extractTile(pixels, tile);
                    const blob = await pngOfPixels(
                        piece.width,
                        piece.height,
                        new Uint8ClampedArray(piece.data),
                    );

                    made.push({
                        filename: `${stem}-r${tile.row}c${tile.column}.png`,
                        blob,
                        url: URL.createObjectURL(blob),
                    });
                }

                if (live) {
                    setTiles((previous) => {
                        previous.forEach((old) => URL.revokeObjectURL(old.url));

                        return made;
                    });
                    setWorking(false);
                }
            } catch {
                if (live) {
                    setFailed("decode_failed");
                    setWorking(false);
                }
            }
        })();

        return () => {
            live = false;
        };
    }, [picture, settledColumns, settledRows]);

    return (
        <div class="studio">
            <p class="muted">{label("offlineNote")}</p>
            <PicturePicker
                language={language}
                multiple={false}
                summary={picture === null ? null : describe(picture)}
                onPictures={(next) => {
                    setTiles([]);
                    setPicture(next[0] ?? null);
                }}
            />

            <div class="studio-row">
                <div class="control">
                    <label for="split-columns">
                        {label("columns")}: {columns}
                    </label>
                    <input
                        id="split-columns"
                        class="range"
                        type="range"
                        min={1}
                        max={MAX_AXIS}
                        value={columns}
                        onInput={(event) =>
                            setColumns(clampAxis(Number(event.currentTarget.value)))
                        }
                    />
                </div>
                <div class="control">
                    <label for="split-rows">
                        {label("rows")}: {rows}
                    </label>
                    <input
                        id="split-rows"
                        class="range"
                        type="range"
                        min={1}
                        max={MAX_AXIS}
                        value={rows}
                        onInput={(event) => setRows(clampAxis(Number(event.currentTarget.value)))}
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
                {working ? <p class="muted">{label("working")}</p> : null}
                <div
                    class="tiles"
                    ref={(element) =>
                        element?.style.setProperty("--columns", String(settledColumns))
                    }
                >
                    {tiles.map((tile) => (
                        <img key={tile.filename} class="tile" src={tile.url} alt={tile.filename} />
                    ))}
                </div>
                {tiles.length > 0 ? (
                    <div class="actions">
                        <button
                            type="button"
                            class="primary"
                            disabled={working}
                            onClick={() => {
                                void Promise.all(
                                    tiles.map(async (tile) => ({
                                        filename: tile.filename,
                                        base64: await base64Of(tile.blob),
                                    })),
                                ).then((files) => send({ type: "saveFiles", files }));
                            }}
                        >
                            {label("saveAll")} ({tiles.length})
                        </button>
                    </div>
                ) : null}
            </div>
        </div>
    );
}
