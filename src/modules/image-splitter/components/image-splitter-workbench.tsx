"use client";

import { IconDownload, IconLoader2 } from "@tabler/icons-react";
import { useFormatter, useTranslations } from "next-intl";
import { useId, useMemo, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils";
import { describeError, logEvent } from "@/modules/observability/domain/logger";
import { useByteLabel } from "@/modules/tools/components/byte-size";
import { ImageDropzone } from "@/modules/tools/components/image-dropzone";
import { ImageSourceControls } from "@/modules/tools/components/image-source-controls";
import { PixelCanvas } from "@/modules/tools/components/pixel-canvas";
import { SegmentedControl } from "@/modules/tools/components/segmented-control";
import { StatusStrip, type StatusTone } from "@/modules/tools/components/status-strip";
import { useResultScroll } from "@/modules/tools/components/use-result-scroll";
import { OptionsDisclosure, StepLabel } from "@/modules/tools/components/workbench-step";
import { buildZipArchive } from "@/modules/tools/domain/archive";
import { downscalePixels } from "@/modules/tools/domain/downscale";
import { saveBlob } from "@/modules/tools/domain/file-saver";
import {
    decodeToPixels,
    encodePixels,
    RASTER_FORMAT_MIME_TYPES,
} from "@/modules/tools/domain/image-codec";
import { checkImageFile } from "@/modules/tools/domain/image-file";
import { flattenOntoMatte } from "@/modules/tools/domain/pixels";
import { previewFrameMaxWidth } from "@/modules/tools/domain/preview-frame";
import {
    GRID_PRESETS,
    IMAGE_ACCEPT_ATTRIBUTE,
    IMAGE_FILE_LIMITS,
    MAX_AXIS,
    MAX_IMAGE_BYTES,
    MAX_PIXELS,
    MAX_QUALITY,
    MIN_AXIS,
    MIN_QUALITY,
    PREVIEW_EDGE,
} from "../domain/constants";
import { buildArchiveFilename, buildTileFilename } from "../domain/filenames";
import { boundaries, clampAxis, clampToSize, matchPreset, planGrid } from "../domain/grid";
import { clampQuality, qualityApplies } from "../domain/options";
import { extractTile } from "../domain/tile";
import {
    SPLIT_FORMATS,
    type SplitFailureReason,
    type SplitFormat,
    type SplitOptions,
} from "../types";

type Loaded = {
    readonly name: string;
    readonly pixels: ImageData;
    readonly preview: ImageData;
};

type ImageSplitterWorkbenchProps = {
    /** Parsed from the search params on the server, so a shared link opens ready. */
    initialOptions: SplitOptions;
    /** Whether this deployment can fetch a picture by its address at all. */
    urlImportEnabled: boolean;
};

/** Lets a progress message paint between two tiles of a long cut. */
function nextFrame(): Promise<void> {
    return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

/** What a typed row or column count means: a whole number in range, or nothing yet. */
function readAxis(raw: string): number | null {
    if (!/^\d{1,2}$/.test(raw.trim())) {
        return null;
    }

    const value = Number(raw);

    return value >= MIN_AXIS && value <= MAX_AXIS ? value : null;
}

export function ImageSplitterWorkbench({
    initialOptions,
    urlImportEnabled,
}: ImageSplitterWorkbenchProps) {
    const t = useTranslations("imageSplitter.workbench");
    const tFormats = useTranslations("imageSplitter.formats");
    const tErrors = useTranslations("imageSplitter.errors");
    const tToast = useTranslations("imageSplitter.toast");
    const format = useFormatter();
    const byteLabel = useByteLabel();

    const inputId = useId();
    const hintId = useId();
    const columnsId = useId();
    const rowsId = useId();
    const qualityId = useId();
    const formatLabelId = useId();
    const gridHeadingId = useId();

    const [source, setSource] = useState<Loaded | null>(null);
    const [options, setOptions] = useState<SplitOptions>(initialOptions);
    // Raw text, so a half-typed count is never rewritten under the caret; the
    // committed number is in `options` and the text snaps back to it on blur.
    const [rawColumns, setRawColumns] = useState(String(initialOptions.columns));
    const [rawRows, setRawRows] = useState(String(initialOptions.rows));
    const [loading, setLoading] = useState(false);
    const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
    const [problem, setProblem] = useState<SplitFailureReason | null>(null);
    const [savedName, setSavedName] = useState<string | null>(null);

    const { ref: frameRef, scrollToResult } = useResultScroll<HTMLDivElement>();

    const working = progress !== null;
    const busy = loading || working;

    function patchOptions(patch: Partial<SplitOptions>) {
        setOptions((current) => ({ ...current, ...patch }));
        setSavedName(null);
    }

    function chooseGrid(columns: number, rows: number) {
        setRawColumns(String(columns));
        setRawRows(String(rows));
        patchOptions({ columns, rows });
    }

    function describeProblem(reason: SplitFailureReason): string {
        switch (reason) {
            case "too_large":
                return tErrors("too_large", { limit: byteLabel(MAX_IMAGE_BYTES) });
            case "too_many_pixels":
                return tErrors("too_many_pixels", { count: MAX_PIXELS / 1_000_000 });
            default:
                return tErrors(reason);
        }
    }

    async function handleFiles(files: readonly File[]) {
        const file = files[0];

        if (file === undefined || busy) {
            return;
        }

        setProblem(null);
        setSavedName(null);

        const checked = checkImageFile(file, IMAGE_FILE_LIMITS);

        if (!checked.ok) {
            setProblem(checked.reason);

            return;
        }

        setLoading(true);

        try {
            const pixels = await decodeToPixels(file);

            if (pixels === null) {
                setProblem("undecodable");

                return;
            }

            if (pixels.width * pixels.height > MAX_PIXELS) {
                setProblem("too_many_pixels");

                return;
            }

            setSource({ name: file.name, pixels, preview: downscalePixels(pixels, PREVIEW_EDGE) });
            scrollToResult();
        } catch (caught) {
            logEvent("error", "image_splitter.decode_threw", { error: describeError(caught) });
            setProblem("undecodable");
        } finally {
            setLoading(false);
        }
    }

    // The plan is over the *full-size* picture, because that is what gets cut;
    // the overlay below only reads its boundaries as fractions.
    const tiles = useMemo(
        () => (source === null ? [] : planGrid(source.pixels, options.columns, options.rows)),
        [source, options.columns, options.rows],
    );

    async function handleDownload() {
        if (source === null || busy || tiles.length === 0) {
            return;
        }

        setProblem(null);
        setSavedName(null);
        setProgress({ done: 0, total: tiles.length });

        try {
            const entries: { name: string; bytes: Uint8Array }[] = [];

            for (const [position, tile] of tiles.entries()) {
                await nextFrame();

                const piece = extractTile(source.pixels, tile);
                // JPEG has no alpha: anything see-through goes onto white rather
                // than onto whatever the encoder finds under it.
                const data =
                    options.format === "jpeg"
                        ? flattenOntoMatte({ data: piece.data })
                        : piece.data.slice();
                const bytes = await encodePixels(
                    new ImageData(
                        data as Uint8ClampedArray<ArrayBuffer>,
                        piece.width,
                        piece.height,
                    ),
                    options.format,
                    options.quality,
                );

                entries.push({
                    name: buildTileFilename(source.name, tile, options.format),
                    bytes: new Uint8Array(bytes),
                });
                setProgress({ done: position + 1, total: tiles.length });
            }

            if (entries.length === 1) {
                const [only] = entries;

                saveBlob({
                    filename: only.name,
                    blob: new Blob([only.bytes as BlobPart], {
                        type: RASTER_FORMAT_MIME_TYPES[options.format],
                    }),
                });
                setSavedName(only.name);
                toast.success(tToast("saved", { filename: only.name }));

                return;
            }

            const filename = buildArchiveFilename(new Date());

            saveBlob({
                filename,
                blob: new Blob([buildZipArchive(entries, new Date()) as BlobPart], {
                    type: "application/zip",
                }),
            });
            setSavedName(filename);
            toast.success(tToast("saved", { filename }));
        } catch (caught) {
            logEvent("error", "image_splitter.split_threw", { error: describeError(caught) });
            setProblem("encode_failed");
            toast.error(tToast("failed"));
        } finally {
            setProgress(null);
        }
    }

    const status: { tone: StatusTone; message: string } = (() => {
        if (problem !== null) {
            return { tone: "error", message: describeProblem(problem) };
        }

        if (loading) {
            return { tone: "pending", message: t("statusLoading") };
        }

        if (progress !== null) {
            return { tone: "pending", message: t("statusWorking", progress) };
        }

        if (savedName !== null) {
            return { tone: "success", message: t("statusSaved", { filename: savedName }) };
        }

        if (source === null) {
            return { tone: "idle", message: t("statusIdle") };
        }

        return { tone: "idle", message: t("statusReady", { count: tiles.length }) };
    })();

    const activePreset = matchPreset(options.columns, options.rows);
    const lossyFormat = qualityApplies(options.format);
    const first = tiles[0];

    // Cut positions as percentages of the picture, so the overlay needs no
    // measurement and stays put when the sidebar collapses.
    const across =
        source === null
            ? []
            : boundaries(source.pixels.width, clampToSize(options.columns, source.pixels.width));
    const down =
        source === null
            ? []
            : boundaries(source.pixels.height, clampToSize(options.rows, source.pixels.height));

    return (
        <div className="bg-card ring-border/70 flex flex-col gap-4 rounded-xl p-3 ring-1 ring-inset sm:gap-5 sm:p-6">
            <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_22rem]">
                <div className="flex min-w-0 flex-col gap-3">
                    <StepLabel step={1} htmlFor={inputId}>
                        {t("pictureLabel")}
                    </StepLabel>

                    {source === null ? (
                        <ImageDropzone
                            inputId={inputId}
                            title={loading ? t("statusLoading") : t("dropTitle")}
                            hint={t("dropHint", { limit: byteLabel(MAX_IMAGE_BYTES) })}
                            accept={IMAGE_ACCEPT_ATTRIBUTE}
                            disabled={busy}
                            describedById={hintId}
                            onFiles={(files) => void handleFiles(files)}
                            className="min-h-36 sm:min-h-64"
                        />
                    ) : (
                        <div ref={frameRef} className="flex min-w-0 scroll-mt-24 flex-col gap-3">
                            <div
                                style={{ maxWidth: previewFrameMaxWidth(source.preview) }}
                                className="ring-border/70 bg-checkerboard relative mx-auto w-full overflow-hidden rounded-lg ring-1 ring-inset"
                            >
                                <PixelCanvas
                                    pixels={source.preview}
                                    label={t("previewAlt", { name: source.name })}
                                />

                                {/* The cuts, drawn over the picture. Lines and badges use the
                                    theme's primary so they read on both a dark and a light photo. */}
                                <div
                                    aria-hidden="true"
                                    className="pointer-events-none absolute inset-0"
                                >
                                    {across.slice(1, -1).map((cut) => (
                                        <span
                                            key={`x${cut}`}
                                            style={{
                                                left: `${(cut / source.pixels.width) * 100}%`,
                                            }}
                                            className="bg-primary absolute inset-y-0 w-px"
                                        />
                                    ))}
                                    {down.slice(1, -1).map((cut) => (
                                        <span
                                            key={`y${cut}`}
                                            style={{
                                                top: `${(cut / source.pixels.height) * 100}%`,
                                            }}
                                            className="bg-primary absolute inset-x-0 h-px"
                                        />
                                    ))}
                                    {tiles.map((tile) => (
                                        <span
                                            key={tile.index}
                                            style={{
                                                left: `${(tile.x / source.pixels.width) * 100}%`,
                                                top: `${(tile.y / source.pixels.height) * 100}%`,
                                            }}
                                            className="bg-primary text-primary-foreground absolute m-1 grid min-w-5 place-items-center rounded px-1 font-mono text-[0.625rem] leading-5 font-semibold"
                                        >
                                            {format.number(tile.index)}
                                        </span>
                                    ))}
                                    <span className="border-primary absolute inset-0 border border-dashed" />
                                </div>
                            </div>

                            {first !== undefined && (
                                <p className="text-muted-foreground text-center text-[0.75rem]">
                                    {t("tileSize", {
                                        width: format.number(first.width),
                                        height: format.number(first.height),
                                    })}
                                </p>
                            )}

                            <ImageDropzone
                                inputId={inputId}
                                title={t("chooseAnother")}
                                hint={t("dropHint", { limit: byteLabel(MAX_IMAGE_BYTES) })}
                                accept={IMAGE_ACCEPT_ATTRIBUTE}
                                disabled={busy}
                                compact
                                describedById={hintId}
                                onFiles={(files) => void handleFiles(files)}
                            />
                        </div>
                    )}

                    <ImageSourceControls
                        onFiles={(files) => void handleFiles(files)}
                        disabled={busy}
                        urlImportEnabled={urlImportEnabled}
                    />
                </div>

                <div className="flex min-w-0 flex-col gap-4">
                    <StepLabel step={2} id={gridHeadingId}>
                        {t("gridLabel")}
                    </StepLabel>

                    <div
                        role="group"
                        aria-label={t("presetsLabel")}
                        className="flex flex-wrap gap-2"
                    >
                        {GRID_PRESETS.map((preset, index) => (
                            <Button
                                key={`${preset.columns}x${preset.rows}`}
                                type="button"
                                variant={activePreset === index ? "default" : "outline"}
                                aria-pressed={activePreset === index}
                                disabled={busy}
                                onClick={() => chooseGrid(preset.columns, preset.rows)}
                                className="h-8 px-3 font-mono text-[0.8125rem]"
                            >
                                {t("preset", { columns: preset.columns, rows: preset.rows })}
                            </Button>
                        ))}
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                        {(
                            [
                                {
                                    id: columnsId,
                                    label: t("columnsLabel"),
                                    raw: rawColumns,
                                    key: "columns",
                                },
                                { id: rowsId, label: t("rowsLabel"), raw: rawRows, key: "rows" },
                            ] as const
                        ).map(({ id, label, raw, key }) => (
                            <div key={key} className="flex min-w-0 flex-col gap-1.5">
                                <Label htmlFor={id} className="text-muted-foreground text-xs">
                                    <span className="leading-[1.3]">{label}</span>
                                </Label>
                                <Input
                                    id={id}
                                    type="text"
                                    inputMode="numeric"
                                    // A two-digit ceiling on an identity field: 10 is the
                                    // largest count the tool offers.
                                    maxLength={2}
                                    value={raw}
                                    disabled={busy}
                                    aria-describedby={hintId}
                                    aria-invalid={readAxis(raw) === null ? true : undefined}
                                    onChange={(event) => {
                                        const next = event.target.value;
                                        const value = readAxis(next);

                                        if (key === "columns") {
                                            setRawColumns(next);
                                        } else {
                                            setRawRows(next);
                                        }

                                        if (value !== null) {
                                            patchOptions({ [key]: clampAxis(value) });
                                        }
                                    }}
                                    onBlur={() => {
                                        // Back to what is actually applied, so a stray "0" or a
                                        // cleared field does not look like a setting.
                                        if (key === "columns") {
                                            setRawColumns(String(options.columns));
                                        } else {
                                            setRawRows(String(options.rows));
                                        }
                                    }}
                                    className="font-mono"
                                />
                            </div>
                        ))}
                    </div>
                    <p className="text-muted-foreground -mt-2 text-[0.6875rem] leading-[1.4]">
                        {t("axisHint", { max: MAX_AXIS })}
                    </p>

                    <div className="flex min-w-0 flex-col gap-1.5">
                        <span
                            id={formatLabelId}
                            className="text-muted-foreground text-xs leading-[1.3]"
                        >
                            {t("formatLabel")}
                        </span>
                        <SegmentedControl<SplitFormat>
                            size="sm"
                            labelId={formatLabelId}
                            layoutId="image-splitter-format"
                            value={options.format}
                            onChange={(next) => patchOptions({ format: next })}
                            options={SPLIT_FORMATS.map((value) => ({
                                value,
                                label: tFormats(value),
                            }))}
                        />
                    </div>

                    <OptionsDisclosure defaultOpen={lossyFormat}>
                        <div className="flex min-w-0 flex-col gap-1.5">
                            <span
                                id={qualityId}
                                className="text-muted-foreground text-xs leading-[1.3]"
                            >
                                {t("qualityLabel")}
                            </span>
                            <div className="flex min-w-0 items-center gap-3">
                                <Slider
                                    aria-labelledby={qualityId}
                                    value={options.quality}
                                    min={MIN_QUALITY}
                                    max={MAX_QUALITY}
                                    disabled={busy || !lossyFormat}
                                    onValueChange={(next) =>
                                        patchOptions({
                                            quality: clampQuality(
                                                Array.isArray(next)
                                                    ? (next[0] ?? options.quality)
                                                    : next,
                                            ),
                                        })
                                    }
                                    className="min-w-0 flex-1"
                                />
                                <span className="w-8 shrink-0 text-right font-mono text-sm tabular-nums">
                                    {options.quality}
                                </span>
                            </div>
                            <p className="text-muted-foreground text-[0.6875rem] leading-[1.4]">
                                {lossyFormat ? t("qualityHint") : t("qualityHintLossless")}
                            </p>
                        </div>
                    </OptionsDisclosure>

                    <Button
                        type="button"
                        disabled={source === null || busy}
                        onClick={() => void handleDownload()}
                        className={cn("h-10 w-full")}
                    >
                        {working ? (
                            <IconLoader2 className="size-4 animate-spin" aria-hidden="true" />
                        ) : (
                            <IconDownload className="size-4" stroke={1.8} aria-hidden="true" />
                        )}
                        {working && progress !== null
                            ? t("working", progress)
                            : t("download", { count: Math.max(1, tiles.length) })}
                    </Button>
                </div>
            </div>

            <StatusStrip id={hintId} tone={status.tone} message={status.message} />

            <p className="text-muted-foreground text-[0.6875rem] leading-[1.4]">
                {t("previewNote")}
            </p>
        </div>
    );
}
