"use client";

import { IconDownload, IconEye, IconLoader2 } from "@tabler/icons-react";
import { useTranslations } from "next-intl";
import { useId, useMemo, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils";
import { describeError, logEvent } from "@/modules/observability/domain/logger";
import { useByteLabel } from "@/modules/tools/components/byte-size";
import { ImageDropzone } from "@/modules/tools/components/image-dropzone";
import { PixelCanvas } from "@/modules/tools/components/pixel-canvas";
import { ImageSourceControls } from "@/modules/tools/components/image-source-controls";
import { ColorField } from "@/modules/tools/components/color-field";
import { OptionSelect } from "@/modules/tools/components/option-controls";
import { StatusStrip, type StatusTone } from "@/modules/tools/components/status-strip";
import { useResultScroll } from "@/modules/tools/components/use-result-scroll";
import { OptionsDisclosure, StepLabel } from "@/modules/tools/components/workbench-step";
import { downscalePixels } from "@/modules/tools/domain/downscale";
import { saveBlob } from "@/modules/tools/domain/file-saver";
import {
    decodeToPixels,
    encodePixels,
    RASTER_FORMAT_MIME_TYPES,
} from "@/modules/tools/domain/image-codec";
import { checkImageFile } from "@/modules/tools/domain/image-file";
import { flattenOntoMatte, isOpaque } from "@/modules/tools/domain/pixels";
import { MAX_PREVIEW_HEIGHT_PX, previewFrameMaxWidth } from "@/modules/tools/domain/preview-frame";
import {
    IMAGE_ACCEPT_ATTRIBUTE,
    IMAGE_FILE_LIMITS,
    MAX_IMAGE_BYTES,
    MAX_PIXELS,
    MAX_QUALITY,
    MIN_QUALITY,
    PREVIEW_EDGE,
    THUMBNAIL_EDGE,
} from "../domain/constants";
import { buildOutputFilename } from "../domain/filenames";
import { applyFilter } from "../domain/filters";
import { resolveColors } from "../domain/colors";
import {
    clampStrength,
    COLOR_INPUTS,
    defaultStrength,
    isBipolar,
    LOOKS,
    strengthApplies,
} from "../domain/looks";
import { clampQuality, qualityApplies } from "../domain/options";
import {
    FILTER_IDS,
    FILTER_OUTPUT_FORMATS,
    type FilterFailureReason,
    type FilterId,
    type FilterOptions,
    type FilterOutputFormat,
} from "../types";

/**
 * The sticky column holds the preview, the dropzone and the paste and address
 * controls; at half the viewport the picture leaves room for all of them.
 */
const STICKY_PREVIEW_HEIGHT_SVH = 50;

/** The picture the reader chose, decoded once and kept at three sizes. */
type Loaded = {
    readonly name: string;
    readonly pixels: ImageData;
    readonly preview: ImageData;
    readonly thumbnail: ImageData;
    readonly transparent: boolean;
};

type ImageFiltersWorkbenchProps = {
    /** Parsed from the search params on the server, so a shared link opens ready. */
    initialOptions: FilterOptions;
    /** Whether this deployment can fetch a picture by its address at all. */
    urlImportEnabled: boolean;
};

/** The six hex digits of a colour the render is actually using. */
function resolvedHex(color: readonly [number, number, number]): string {
    return color.map((channel) => channel.toString(16).padStart(2, "0")).join("");
}

function toImageData(data: Uint8ClampedArray<ArrayBuffer>, size: ImageData): ImageData {
    return new ImageData(data, size.width, size.height);
}

/** Lets the "Preparing…" state paint before a long synchronous pass starts. */
function nextFrame(): Promise<void> {
    return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

export function ImageFiltersWorkbench({
    initialOptions,
    urlImportEnabled,
}: ImageFiltersWorkbenchProps) {
    const t = useTranslations("imageFilters.workbench");
    const tFilters = useTranslations("imageFilters.filters");
    const tFormats = useTranslations("imageFilters.formats");
    const tErrors = useTranslations("imageFilters.errors");
    const tToast = useTranslations("imageFilters.toast");
    const byteLabel = useByteLabel();

    const inputId = useId();
    const hintId = useId();
    const strengthId = useId();
    const qualityId = useId();
    const looksId = useId();

    const [source, setSource] = useState<Loaded | null>(null);
    const [options, setOptions] = useState<FilterOptions>(initialOptions);
    const [showOriginal, setShowOriginal] = useState(false);
    const [loading, setLoading] = useState(false);
    const [exporting, setExporting] = useState(false);
    const [problem, setProblem] = useState<FilterFailureReason | null>(null);
    const [savedName, setSavedName] = useState<string | null>(null);

    const { ref: frameRef, scrollToResult } = useResultScroll<HTMLDivElement>();

    const { shadowColor, highlightColor, tintColor } = options;
    const colors = useMemo(
        () => resolveColors({ shadowColor, highlightColor, tintColor }),
        [shadowColor, highlightColor, tintColor],
    );

    const busy = loading || exporting;

    function patchOptions(patch: Partial<FilterOptions>) {
        setOptions((current) => ({ ...current, ...patch }));
        setSavedName(null);
    }

    function describeProblem(reason: FilterFailureReason): string {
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

            const preview = downscalePixels(pixels, PREVIEW_EDGE);

            setSource({
                name: file.name,
                pixels,
                preview,
                thumbnail: downscalePixels(preview, THUMBNAIL_EDGE),
                transparent: !isOpaque(preview),
            });
            setShowOriginal(false);
            scrollToResult();
        } catch (caught) {
            logEvent("error", "image_filters.decode_threw", { error: describeError(caught) });
            setProblem("undecodable");
        } finally {
            setLoading(false);
        }
    }

    // Every tile is the look at the strength picking it would start from, so the
    // grid answers "what would this do" independently of where the slider sits.
    const thumbnails = useMemo(
        () =>
            source === null
                ? null
                : FILTER_IDS.map((id) => ({
                      id,
                      pixels: toImageData(
                          applyFilter(source.thumbnail, id, defaultStrength(id), colors),
                          source.thumbnail,
                      ),
                  })),
        [source, colors],
    );

    const shown = useMemo(() => {
        if (source === null) {
            return null;
        }

        if (showOriginal || options.filter === "none") {
            return source.preview;
        }

        return toImageData(
            applyFilter(source.preview, options.filter, options.strength, colors),
            source.preview,
        );
    }, [source, showOriginal, options.filter, options.strength, colors]);

    async function handleExport() {
        if (source === null || busy) {
            return;
        }

        setExporting(true);
        setProblem(null);

        try {
            await nextFrame();

            const filtered = applyFilter(source.pixels, options.filter, options.strength, colors);
            // JPEG has no alpha: anything see-through goes onto white rather
            // than onto whatever the encoder finds under it.
            const flat =
                options.format === "jpeg" ? flattenOntoMatte({ data: filtered }) : filtered;
            const bytes = await encodePixels(
                toImageData(flat, source.pixels),
                options.format,
                options.quality,
            );
            const filename = buildOutputFilename(source.name, options.filter, options.format);

            saveBlob({
                filename,
                blob: new Blob([bytes], { type: RASTER_FORMAT_MIME_TYPES[options.format] }),
            });
            setSavedName(filename);
            toast.success(tToast("saved", { filename }));
        } catch (caught) {
            logEvent("error", "image_filters.export_threw", { error: describeError(caught) });
            setProblem("encode_failed");
            toast.error(tToast("failed"));
        } finally {
            setExporting(false);
        }
    }

    const status: { tone: StatusTone; message: string } = (() => {
        if (problem !== null) {
            return { tone: "error", message: describeProblem(problem) };
        }

        if (loading) {
            return { tone: "pending", message: t("statusLoading") };
        }

        if (exporting) {
            return { tone: "pending", message: t("statusExporting") };
        }

        if (savedName !== null) {
            return { tone: "success", message: t("statusSaved", { filename: savedName }) };
        }

        if (source === null) {
            return { tone: "idle", message: t("statusIdle") };
        }

        return { tone: "idle", message: t("statusReady") };
    })();

    const lossyFormat = qualityApplies(options.format);
    const strengthLive = strengthApplies(options.filter);
    const look = LOOKS[options.filter];
    const colorInputs: readonly ("shadow" | "highlight" | "tint")[] =
        options.filter === "duotone" || options.filter === "colorize"
            ? COLOR_INPUTS[options.filter]
            : [];
    const strengthHint = !strengthLive
        ? t("strengthHintNone")
        : look.kind === "blend"
          ? t("strengthHint")
          : isBipolar(options.filter)
            ? t("strengthHintBipolar")
            : t("strengthHintAmount");

    return (
        <div className="bg-card ring-border/70 flex flex-col gap-4 rounded-xl p-3 ring-1 ring-inset sm:gap-5 sm:p-6">
            <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_22rem]">
                {/*
                 * The picture stays put while the column of looks scrolls past
                 * it, so every tile can be tried against the preview it changes.
                 * `items-start` on the grid is what lets it stick — a stretched
                 * grid item is as tall as its row and has nowhere to slide —
                 * and the preview is held to half the viewport's height so the
                 * whole column, controls included, fits on a laptop screen.
                 */}
                <div className="flex min-w-0 flex-col gap-3 lg:sticky lg:top-6">
                    <StepLabel step={1} htmlFor={inputId}>
                        {t("pictureLabel")}
                    </StepLabel>

                    {source === null || shown === null ? (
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
                                style={{
                                    maxWidth: previewFrameMaxWidth(
                                        source.preview,
                                        MAX_PREVIEW_HEIGHT_PX,
                                        STICKY_PREVIEW_HEIGHT_SVH,
                                    ),
                                }}
                                className={cn(
                                    "ring-border/70 mx-auto w-full overflow-hidden rounded-lg ring-1 ring-inset",
                                    source.transparent && "bg-checkerboard",
                                    exporting && "opacity-60",
                                )}
                            >
                                <PixelCanvas
                                    pixels={shown}
                                    label={t("previewAlt", { name: source.name })}
                                />
                            </div>

                            <div className="flex flex-wrap items-center justify-center gap-2">
                                <Button
                                    type="button"
                                    variant="outline"
                                    aria-pressed={showOriginal}
                                    disabled={options.filter === "none"}
                                    onPointerDown={() => setShowOriginal(true)}
                                    onPointerUp={() => setShowOriginal(false)}
                                    onPointerLeave={() => setShowOriginal(false)}
                                    onKeyDown={(event) => {
                                        if (event.key === " " || event.key === "Enter") {
                                            setShowOriginal(true);
                                        }
                                    }}
                                    onKeyUp={() => setShowOriginal(false)}
                                    onBlur={() => setShowOriginal(false)}
                                    className="h-9 px-3.5"
                                >
                                    <IconEye className="size-4" stroke={1.8} aria-hidden="true" />
                                    {t("showOriginal")}
                                </Button>
                            </div>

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
                    <StepLabel step={2} id={looksId}>
                        {t("lookLabel")}
                    </StepLabel>

                    <div role="group" aria-labelledby={looksId} className="grid grid-cols-3 gap-2">
                        {FILTER_IDS.map((id: FilterId) => {
                            const tile = thumbnails?.find((entry) => entry.id === id);
                            const selected = options.filter === id;

                            return (
                                <button
                                    key={id}
                                    type="button"
                                    aria-pressed={selected}
                                    disabled={source === null || busy}
                                    onClick={() =>
                                        patchOptions({ filter: id, strength: defaultStrength(id) })
                                    }
                                    className={cn(
                                        "ring-border/70 hover:bg-muted/50 focus-visible:ring-ring flex min-w-0 flex-col gap-1 rounded-lg p-1.5 text-left ring-1 transition-colors duration-150 ring-inset focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60",
                                        selected && "ring-primary bg-primary/5 ring-2",
                                    )}
                                >
                                    <span className="bg-muted/60 relative block aspect-[4/3] w-full overflow-hidden rounded-md">
                                        {tile !== undefined && (
                                            <PixelCanvas
                                                pixels={tile.pixels}
                                                label=""
                                                className="h-full w-full object-cover"
                                            />
                                        )}
                                    </span>
                                    <span className="truncate text-[0.75rem] leading-tight font-medium">
                                        {tFilters(id)}
                                    </span>
                                </button>
                            );
                        })}
                    </div>

                    <div className="flex min-w-0 flex-col gap-1.5">
                        <span
                            id={strengthId}
                            className="text-muted-foreground text-xs leading-[1.3]"
                        >
                            {look.kind === "blend" ? t("strengthLabel") : t("amountLabel")}
                        </span>
                        <div className="flex min-w-0 items-center gap-3">
                            <Slider
                                aria-labelledby={strengthId}
                                value={options.strength}
                                min={look.min}
                                max={look.max}
                                disabled={busy || !strengthLive}
                                onValueChange={(next) =>
                                    patchOptions({
                                        strength: clampStrength(
                                            Array.isArray(next) ? (next[0] ?? 0) : next,
                                            options.filter,
                                        ),
                                    })
                                }
                                className="min-w-0 flex-1"
                            />
                            <span className="w-12 shrink-0 text-right font-mono text-sm tabular-nums">
                                {options.strength > 0 && look.min < 0 ? "+" : ""}
                                {options.strength}%
                            </span>
                        </div>
                        <p className="text-muted-foreground text-[0.6875rem] leading-[1.4]">
                            {strengthHint}
                        </p>
                    </div>

                    {colorInputs.map((input) => (
                        <ColorField
                            key={input}
                            label={t(`${input}ColorLabel`)}
                            value={options[`${input}Color`]}
                            swatch={`#${resolvedHex(colors[input])}`}
                            disabled={busy}
                            onChange={(next) => patchOptions({ [`${input}Color`]: next })}
                        />
                    ))}

                    <OptionSelect<FilterOutputFormat>
                        label={t("formatLabel")}
                        hint={tFormats(`${options.format}Hint`)}
                        value={options.format}
                        values={FILTER_OUTPUT_FORMATS}
                        disabled={busy}
                        items={Object.fromEntries(
                            FILTER_OUTPUT_FORMATS.map((value) => [value, tFormats(value)]),
                        )}
                        onChange={(next) => patchOptions({ format: next })}
                    />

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
                        onClick={() => void handleExport()}
                        className="h-10 w-full"
                    >
                        {exporting ? (
                            <IconLoader2 className="size-4 animate-spin" aria-hidden="true" />
                        ) : (
                            <IconDownload className="size-4" stroke={1.8} aria-hidden="true" />
                        )}
                        {exporting ? t("exporting") : t("download")}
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
