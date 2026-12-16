"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useId, useMemo, useState, type MouseEvent } from "react";
import { toast } from "sonner";

import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils";
import { describeError, logEvent } from "@/modules/observability/domain/logger";
import { useByteLabel } from "@/modules/tools/components/byte-size";
import { CodeBlock } from "@/modules/tools/components/code-block";
import { CopyIconSwap, IconCopyButton } from "@/modules/tools/components/copy-button";
import { ImageDropzone } from "@/modules/tools/components/image-dropzone";
import { PixelCanvas } from "@/modules/tools/components/pixel-canvas";
import { ImageSourceControls } from "@/modules/tools/components/image-source-controls";
import { SegmentedControl } from "@/modules/tools/components/segmented-control";
import { StatusStrip, type StatusTone } from "@/modules/tools/components/status-strip";
import { useCopyFeedback } from "@/modules/tools/components/use-copy-feedback";
import { useResultScroll } from "@/modules/tools/components/use-result-scroll";
import { RESULT_TRAY, StepLabel } from "@/modules/tools/components/workbench-step";
import { copyText } from "@/modules/tools/domain/clipboard";
import { downscalePixels } from "@/modules/tools/domain/downscale";
import { decodeToPixels } from "@/modules/tools/domain/image-codec";
import { checkImageFile } from "@/modules/tools/domain/image-file";
import { previewFrameMaxWidth } from "@/modules/tools/domain/preview-frame";
import {
    IMAGE_ACCEPT_ATTRIBUTE,
    IMAGE_FILE_LIMITS,
    MAX_COUNT,
    MAX_IMAGE_BYTES,
    MAX_PIXELS,
    MIN_COUNT,
} from "../domain/constants";
import { formatColor, formatCss, readableOn, sharesAsPercent, toHex } from "../domain/format";
import { buildHistogram } from "../domain/histogram";
import { clampCount, extractPalette } from "../domain/palette";
import { colorAt } from "../domain/sample";
import {
    PALETTE_FORMATS,
    type ColorHistogram,
    type ExtractedColor,
    type ExtractorFailureReason,
    type ExtractorOptions,
    type PaletteFormat,
} from "../types";

/** The longest edge the on-screen copy is drawn at; sampling reads the full-size pixels. */
const PREVIEW_EDGE = 960;

type Loaded = {
    readonly name: string;
    readonly pixels: ImageData;
    readonly preview: ImageData;
    readonly histogram: ColorHistogram;
};

type ColorExtractorWorkbenchProps = {
    /** Parsed from the search params on the server, so a shared link opens ready. */
    initialOptions: ExtractorOptions;
    /** Whether this deployment can fetch a picture by its address at all. */
    urlImportEnabled: boolean;
};

export function ColorExtractorWorkbench({
    initialOptions,
    urlImportEnabled,
}: ColorExtractorWorkbenchProps) {
    const t = useTranslations("colorExtractor.workbench");
    const tFormats = useTranslations("colorExtractor.formats");
    const tErrors = useTranslations("colorExtractor.errors");
    const tToast = useTranslations("colorExtractor.toast");
    const format = useFormatter();
    const byteLabel = useByteLabel();

    const inputId = useId();
    const hintId = useId();
    const countId = useId();
    const formatLabelId = useId();
    const paletteHeadingId = useId();

    const [source, setSource] = useState<Loaded | null>(null);
    const [options, setOptions] = useState<ExtractorOptions>(initialOptions);
    const [loading, setLoading] = useState(false);
    const [problem, setProblem] = useState<ExtractorFailureReason | null>(null);
    const [sampled, setSampled] = useState<ExtractedColor | null>(null);
    const [copied, markCopied] = useCopyFeedback<string>();

    const { ref: frameRef, scrollToResult } = useResultScroll<HTMLDivElement>();

    function patchOptions(patch: Partial<ExtractorOptions>) {
        setOptions((current) => ({ ...current, ...patch }));
    }

    function describeProblem(reason: ExtractorFailureReason): string {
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

        if (file === undefined || loading) {
            return;
        }

        setProblem(null);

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

            const histogram = buildHistogram(pixels.data, pixels.width, pixels.height);

            if (histogram.total === 0) {
                setProblem("no_opaque_pixels");

                return;
            }

            setSource({
                name: file.name,
                pixels,
                preview: downscalePixels(pixels, PREVIEW_EDGE),
                histogram,
            });
            setSampled(null);
            scrollToResult();
        } catch (caught) {
            logEvent("error", "color_extractor.decode_threw", { error: describeError(caught) });
            setProblem("undecodable");
        } finally {
            setLoading(false);
        }
    }

    // Cheap — arithmetic over at most 32,768 bins — so the slider answers on
    // every step. Deliberately not debounced, and the derivation is the reason:
    // a lagging swatch row would read as a broken control.
    const palette = useMemo(
        () => (source === null ? [] : extractPalette(source.histogram, options.count)),
        [source, options.count],
    );
    const percents = useMemo(() => sharesAsPercent(palette), [palette]);
    const css = useMemo(() => formatCss(palette, options.format), [palette, options.format]);

    async function copyValue(text: string, key: string, message: string) {
        const result = await copyText(text);

        if (!result.ok) {
            toast.error(tToast("copyFailed"));

            return;
        }

        markCopied(key);
        toast.success(message);
    }

    function handleSample(event: MouseEvent<HTMLDivElement>) {
        if (source === null) {
            return;
        }

        const rect = event.currentTarget.getBoundingClientRect();
        const picked = colorAt(
            source.pixels.data,
            source.pixels.width,
            source.pixels.height,
            (event.clientX - rect.left) / rect.width,
            (event.clientY - rect.top) / rect.height,
        );

        if (picked === null) {
            toast.error(t("transparentPixel"));

            return;
        }

        const text = formatColor(picked, options.format);

        setSampled({ ...picked, share: 0 });
        void copyValue(text, "sampled", tToast("copied", { value: text }));
    }

    const status: { tone: StatusTone; message: string } = (() => {
        if (problem !== null) {
            return { tone: "error", message: describeProblem(problem) };
        }

        if (loading) {
            return { tone: "pending", message: t("statusLoading") };
        }

        if (source === null) {
            return { tone: "idle", message: t("statusIdle") };
        }

        if (palette.length < options.count) {
            return {
                tone: "warning",
                message: t("statusFewer", { found: palette.length, asked: options.count }),
            };
        }

        return { tone: "success", message: t("statusReady", { count: palette.length }) };
    })();

    return (
        <div className="bg-card ring-border/70 flex flex-col gap-4 rounded-xl p-3 ring-1 ring-inset sm:gap-5 sm:p-6">
            <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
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
                            disabled={loading}
                            describedById={hintId}
                            onFiles={(files) => void handleFiles(files)}
                            className="min-h-36 sm:min-h-64"
                        />
                    ) : (
                        <div ref={frameRef} className="flex min-w-0 scroll-mt-24 flex-col gap-3">
                            {/* Sampling is a pointer convenience: every colour it can reach
                                is also a keyboard-operable swatch beside the picture. */}
                            <div
                                onClick={handleSample}
                                style={{ maxWidth: previewFrameMaxWidth(source.preview) }}
                                className="ring-border/70 bg-checkerboard mx-auto w-full cursor-crosshair overflow-hidden rounded-lg ring-1 ring-inset"
                            >
                                <PixelCanvas
                                    pixels={source.preview}
                                    label={t("previewAlt", { name: source.name })}
                                />
                            </div>

                            <p className="text-muted-foreground text-[0.75rem] leading-normal">
                                {t("sampleHint")}
                            </p>

                            {sampled !== null && (
                                <div className="bg-muted/40 ring-border/70 flex min-w-0 items-center gap-3 rounded-lg p-2 ring-1 ring-inset">
                                    {/* The reader's own pixel colour: a raw value, not a theme token. */}
                                    <span
                                        aria-hidden="true"
                                        style={{ backgroundColor: toHex(sampled) }}
                                        className="ring-border size-8 shrink-0 rounded-md ring-1"
                                    />
                                    <span className="text-muted-foreground text-xs">
                                        {t("sampled")}
                                    </span>
                                    <span className="min-w-0 flex-1 truncate font-mono text-sm">
                                        {formatColor(sampled, options.format)}
                                    </span>
                                    <IconCopyButton
                                        copied={copied === "sampled"}
                                        aria-label={t("swatchCopy", {
                                            value: formatColor(sampled, options.format),
                                            percent: 0,
                                        })}
                                        onClick={() => {
                                            const text = formatColor(sampled, options.format);

                                            void copyValue(
                                                text,
                                                "sampled",
                                                tToast("copied", { value: text }),
                                            );
                                        }}
                                    />
                                </div>
                            )}

                            <ImageDropzone
                                inputId={inputId}
                                title={t("chooseAnother")}
                                hint={t("dropHint", { limit: byteLabel(MAX_IMAGE_BYTES) })}
                                accept={IMAGE_ACCEPT_ATTRIBUTE}
                                disabled={loading}
                                compact
                                describedById={hintId}
                                onFiles={(files) => void handleFiles(files)}
                            />
                        </div>
                    )}

                    <ImageSourceControls
                        onFiles={(files) => void handleFiles(files)}
                        disabled={loading}
                        urlImportEnabled={urlImportEnabled}
                    />
                </div>

                <div className="flex min-w-0 flex-col gap-4">
                    <StepLabel step={2} id={paletteHeadingId}>
                        {t("paletteLabel")}
                    </StepLabel>

                    <div className="grid min-w-0 items-end gap-4 sm:grid-cols-[minmax(0,1fr)_auto]">
                        <div className="flex min-w-0 flex-col gap-1.5">
                            <div className="flex items-baseline justify-between gap-3">
                                <span
                                    id={countId}
                                    className="text-muted-foreground text-xs leading-[1.3]"
                                >
                                    {t("countLabel")}
                                </span>
                                <span className="font-mono text-sm tabular-nums">
                                    {format.number(options.count)}
                                </span>
                            </div>
                            <Slider
                                aria-labelledby={countId}
                                value={options.count}
                                min={MIN_COUNT}
                                max={MAX_COUNT}
                                disabled={source === null}
                                onValueChange={(next) =>
                                    patchOptions({
                                        count: clampCount(
                                            Array.isArray(next) ? (next[0] ?? options.count) : next,
                                        ),
                                    })
                                }
                            />
                        </div>

                        <div className="flex min-w-0 flex-col gap-1.5">
                            <span
                                id={formatLabelId}
                                className="text-muted-foreground text-xs leading-[1.3]"
                            >
                                {t("formatLabel")}
                            </span>
                            <SegmentedControl<PaletteFormat>
                                size="sm"
                                labelId={formatLabelId}
                                layoutId="color-extractor-format"
                                value={options.format}
                                onChange={(next) => patchOptions({ format: next })}
                                options={PALETTE_FORMATS.map((value) => ({
                                    value,
                                    label: tFormats(value),
                                }))}
                            />
                        </div>
                    </div>

                    {palette.length > 0 && (
                        <>
                            <div
                                role="img"
                                aria-label={t("stripLabel")}
                                className="ring-border/70 flex h-14 min-w-0 overflow-hidden rounded-lg ring-1 ring-inset"
                            >
                                {palette.map((color, index) => (
                                    <span
                                        key={toHex(color)}
                                        style={{
                                            flexGrow: color.share,
                                            flexBasis: 0,
                                            backgroundColor: toHex(color),
                                        }}
                                        title={`${formatColor(color, options.format)} · ${percents[index]}%`}
                                    />
                                ))}
                            </div>

                            <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-4">
                                {palette.map((color, index) => {
                                    const value = formatColor(color, options.format);
                                    const key = `swatch-${index}`;

                                    return (
                                        <li key={toHex(color)} className="min-w-0">
                                            <button
                                                type="button"
                                                aria-label={t("swatchCopy", {
                                                    value,
                                                    percent: percents[index],
                                                })}
                                                onClick={() =>
                                                    void copyValue(
                                                        value,
                                                        key,
                                                        tToast("copied", { value }),
                                                    )
                                                }
                                                className="ring-border/70 hover:ring-primary/60 focus-visible:ring-ring flex w-full min-w-0 flex-col overflow-hidden rounded-xl text-left ring-1 transition-shadow duration-150 ring-inset focus-visible:ring-2 focus-visible:outline-none"
                                            >
                                                {/* Painted with the picture's own colour, so the label
                                                    colour is chosen by luma rather than by theme. */}
                                                <span
                                                    style={{ backgroundColor: toHex(color) }}
                                                    className={cn(
                                                        "flex h-16 items-end justify-between px-2.5 py-1.5 font-mono text-[0.6875rem] font-semibold",
                                                        readableOn(color) === "dark"
                                                            ? "text-black/80"
                                                            : "text-white",
                                                    )}
                                                >
                                                    {t("swatchShare", {
                                                        percent: format.number(percents[index]),
                                                    })}
                                                    <CopyIconSwap copied={copied === key} />
                                                </span>
                                                <span className="bg-muted/40 truncate px-2.5 py-2 font-mono text-[0.75rem]">
                                                    {value}
                                                </span>
                                            </button>
                                        </li>
                                    );
                                })}
                            </ul>

                            <div className={RESULT_TRAY}>
                                <div className="flex items-center justify-between gap-3">
                                    <span className="text-muted-foreground text-xs font-medium">
                                        {t("cssLabel")}
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            void copyValue(css, "css", tToast("copiedCss"))
                                        }
                                        className="text-muted-foreground hover:text-foreground focus-visible:ring-ring inline-flex items-center gap-2 rounded-md text-sm font-medium transition-colors duration-150 focus-visible:ring-2 focus-visible:outline-none"
                                    >
                                        <CopyIconSwap copied={copied === "css"} />
                                        {copied === "css" ? t("copiedCss") : t("copyCss")}
                                    </button>
                                </div>
                                <CodeBlock code={css} language="css" className="bg-card" />
                            </div>
                        </>
                    )}
                </div>
            </div>

            <StatusStrip id={hintId} tone={status.tone} message={status.message} />

            <p className="text-muted-foreground text-[0.6875rem] leading-[1.4]">
                {t("previewNote")}
            </p>
        </div>
    );
}
