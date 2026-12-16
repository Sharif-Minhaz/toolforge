"use client";

import {
    IconArrowDown,
    IconArrowUp,
    IconDownload,
    IconGripVertical,
    IconLoader2,
    IconTrash,
} from "@tabler/icons-react";
import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils";
import { describeError, logEvent } from "@/modules/observability/domain/logger";
import { useByteLabel } from "@/modules/tools/components/byte-size";
import { ColorField } from "@/modules/tools/components/color-field";
import { ImageDropzone } from "@/modules/tools/components/image-dropzone";
import { ImageSourceControls } from "@/modules/tools/components/image-source-controls";
import { OptionSelect, OptionSwitch } from "@/modules/tools/components/option-controls";
import { SegmentedControl } from "@/modules/tools/components/segmented-control";
import { StatusStrip, type StatusTone } from "@/modules/tools/components/status-strip";
import { useResultScroll } from "@/modules/tools/components/use-result-scroll";
import { OptionsDisclosure, StepLabel } from "@/modules/tools/components/workbench-step";
import { saveBlob } from "@/modules/tools/domain/file-saver";
import { RASTER_FORMAT_MIME_TYPES } from "@/modules/tools/domain/image-codec";
import { readImagePixelSize, knownPixelSize } from "@/modules/tools/domain/image-element";
import { checkImageFile } from "@/modules/tools/domain/image-file";
import { previewFrameMaxWidth } from "@/modules/tools/domain/preview-frame";
import type { PixelSize } from "@/modules/tools/types";
import {
    DEFAULT_BACKGROUND,
    DEFAULT_SHEET_BACKGROUND,
    IMAGE_ACCEPT_ATTRIBUTE,
    IMAGE_FILE_LIMITS,
    MAX_CELL,
    MAX_COLUMNS,
    MAX_FILES,
    MAX_GAP,
    MAX_IMAGE_BYTES,
    MAX_QUALITY,
    MAX_SPACING,
    MAX_TITLE_LENGTH,
    MIN_CELL,
    MIN_COLUMNS,
    MIN_GAP,
    MIN_QUALITY,
    MIN_SPACING,
} from "../domain/constants";
import { buildOutputFilename } from "../domain/filenames";
import { moveItem, planIntake, removeAt } from "../domain/list";
import { clampQuality, isLinear, qualityApplies, transparencySurvives } from "../domain/options";
import { clampTo, planCombine } from "../domain/plan";
import { renderCombined, usableBackground } from "../domain/render";
import { textColorOn } from "../domain/text";
import {
    ALIGNMENTS,
    COMBINE_FORMATS,
    COMBINE_MODES,
    type Alignment,
    type CombineFailureReason,
    type CombineFormat,
    type CombineMode,
    type CombineOptions,
} from "../types";

type Item = {
    readonly id: string;
    readonly file: File;
    readonly url: string;
    /** `undefined` while measuring, `null` when the browser could not read it. */
    readonly size: PixelSize | null | undefined;
};

type ImageCombinerWorkbenchProps = {
    /** Parsed from the search params on the server, so a shared link opens ready. */
    initialOptions: CombineOptions;
    /** Whether this deployment can fetch a picture by its address at all. */
    urlImportEnabled: boolean;
};

/** The alignment labels differ by direction; mapped by literal keys so message keys stay checked. */
const ALIGN_LABELS = {
    horizontal: { start: "alignTop", center: "alignCenter", end: "alignBottom" },
    vertical: { start: "alignLeft", center: "alignCenter", end: "alignRight" },
} as const;

const COLUMN_VALUES = Array.from({ length: MAX_COLUMNS - MIN_COLUMNS + 1 }, (_, index) =>
    String(MIN_COLUMNS + index),
);

function SliderRow({
    id,
    label,
    value,
    min,
    max,
    disabled,
    onChange,
}: {
    id: string;
    label: string;
    value: number;
    min: number;
    max: number;
    disabled: boolean;
    onChange: (value: number) => void;
}) {
    return (
        <div className="flex min-w-0 flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-3">
                <span id={id} className="text-muted-foreground text-xs leading-[1.3]">
                    {label}
                </span>
                <span className="font-mono text-sm tabular-nums">{value}px</span>
            </div>
            <Slider
                aria-labelledby={id}
                value={value}
                min={min}
                max={max}
                disabled={disabled}
                onValueChange={(next) => onChange(Array.isArray(next) ? (next[0] ?? value) : next)}
            />
        </div>
    );
}

export function ImageCombinerWorkbench({
    initialOptions,
    urlImportEnabled,
}: ImageCombinerWorkbenchProps) {
    const t = useTranslations("imageCombiner.workbench");
    const tModes = useTranslations("imageCombiner.modes");
    const tFormats = useTranslations("imageCombiner.formats");
    const tErrors = useTranslations("imageCombiner.errors");
    const tToast = useTranslations("imageCombiner.toast");
    const format = useFormatter();
    const byteLabel = useByteLabel();

    const inputId = useId();
    const hintId = useId();
    const modeLabelId = useId();
    const alignLabelId = useId();
    const formatLabelId = useId();
    const gapId = useId();
    const cellId = useId();
    const spacingId = useId();
    const qualityId = useId();
    const titleId = useId();
    const orderHeadingId = useId();

    const [items, setItems] = useState<readonly Item[]>([]);
    const [options, setOptions] = useState<CombineOptions>(initialOptions);
    const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
    const [problem, setProblem] = useState<CombineFailureReason | null>(null);
    const [savedName, setSavedName] = useState<string | null>(null);
    const [dragOver, setDragOver] = useState<number | null>(null);

    // Ids from a counter, so nothing here is a per-render source of entropy.
    const nextId = useRef(0);
    const dragFrom = useRef<number | null>(null);
    // Held outside state so the cleanup sees every URL ever handed out.
    const urls = useRef(new Set<string>());
    const { ref: frameRef, scrollToResult } = useResultScroll<HTMLDivElement>();

    useEffect(() => {
        const held = urls.current;

        return () => {
            for (const url of held) {
                URL.revokeObjectURL(url);
            }
        };
    }, []);

    const working = progress !== null;
    const linear = isLinear(options.mode);
    const horizontal = options.mode === "side-by-side";

    function patchOptions(patch: Partial<CombineOptions>) {
        setOptions((current) => ({ ...current, ...patch }));
        setSavedName(null);
    }

    function chooseMode(mode: CombineMode) {
        // Each arrangement has its own natural ground — a contact sheet is a warm
        // off-white — but a colour the reader chose themselves is left alone.
        const wasDefault =
            options.background === DEFAULT_BACKGROUND ||
            options.background === DEFAULT_SHEET_BACKGROUND;

        patchOptions({
            mode,
            background: wasDefault
                ? mode === "contact-sheet"
                    ? DEFAULT_SHEET_BACKGROUND
                    : DEFAULT_BACKGROUND
                : options.background,
        });
    }

    function describeProblem(reason: CombineFailureReason): string {
        switch (reason) {
            case "too_large":
                return tErrors("too_large", { limit: byteLabel(MAX_IMAGE_BYTES) });
            case "too_many_files":
                return tErrors("too_many_files", { count: MAX_FILES });
            case "too_many_pixels":
                return tErrors("too_many_pixels", { count: 40 });
            default:
                return tErrors(reason);
        }
    }

    function handleFiles(files: readonly File[]) {
        if (working || files.length === 0) {
            return;
        }

        setProblem(null);
        setSavedName(null);

        const intake = planIntake(items.length, files.length);
        const added: Item[] = [];
        let rejected = intake.skipped;
        let firstReason: CombineFailureReason | null = intake.skipped > 0 ? "too_many_files" : null;

        for (const file of files.slice(0, intake.accepted)) {
            const checked = checkImageFile(file, IMAGE_FILE_LIMITS);

            if (!checked.ok) {
                rejected += 1;
                firstReason ??= checked.reason;
                continue;
            }

            const url = URL.createObjectURL(file);

            urls.current.add(url);
            added.push({ id: `item-${(nextId.current += 1)}`, file, url, size: undefined });
        }

        if (added.length > 0) {
            setItems((current) => [...current, ...added]);
            scrollToResult();

            for (const item of added) {
                void readImagePixelSize(item.url).then((measured) => {
                    const size = knownPixelSize(measured);

                    setItems((current) =>
                        current.map((entry) => (entry.id === item.id ? { ...entry, size } : entry)),
                    );
                });
            }
        }

        if (rejected > 0) {
            setProblem(firstReason);
            toast.error(tToast("skipped", { count: rejected }));
        }
    }

    function dropItem(index: number) {
        const gone = items[index];

        if (gone !== undefined) {
            URL.revokeObjectURL(gone.url);
            urls.current.delete(gone.url);
        }

        setItems((current) => removeAt(current, index));
        setSavedName(null);
    }

    function clearAll() {
        for (const url of urls.current) {
            URL.revokeObjectURL(url);
        }

        urls.current.clear();
        setItems([]);
        setProblem(null);
        setSavedName(null);
    }

    // Only pictures the browser has measured take part; an unreadable one keeps
    // its row, with its reason, but is left out of the layout.
    const ready = useMemo(
        () => items.filter((item): item is Item & { size: PixelSize } => item.size != null),
        [items],
    );
    const planResult = useMemo(
        () =>
            planCombine(
                ready.map((item) => item.size),
                options,
            ),
        [ready, options],
    );
    const plan = planResult.ok ? planResult.plan : null;

    async function handleDownload() {
        if (plan === null || working) {
            return;
        }

        setProblem(null);
        setSavedName(null);
        setProgress({ done: 0, total: plan.placements.length });

        try {
            const outcome = await renderCombined(
                ready.map((item) => item.file),
                ready.map((item) => item.file.name),
                plan,
                options,
                (done, total) => setProgress({ done, total }),
            );

            if (!outcome.ok) {
                setProblem(outcome.reason);
                toast.error(tToast("failed"));

                return;
            }

            const filename = buildOutputFilename(options.mode, options.format);

            saveBlob({
                filename,
                blob: new Blob([outcome.bytes], { type: RASTER_FORMAT_MIME_TYPES[options.format] }),
            });
            setSavedName(filename);
            toast.success(tToast("saved", { filename }));
        } catch (caught) {
            logEvent("error", "image_combiner.render_threw", { error: describeError(caught) });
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

        if (!planResult.ok && planResult.reason === "output_too_large") {
            return { tone: "error", message: tErrors("output_too_large") };
        }

        if (progress !== null) {
            return { tone: "pending", message: t("statusRendering", progress) };
        }

        if (savedName !== null) {
            return { tone: "success", message: t("statusSaved", { filename: savedName }) };
        }

        if (items.length === 0) {
            return { tone: "idle", message: t("statusIdle") };
        }

        return { tone: "idle", message: t("statusReady", { count: ready.length }) };
    })();

    const lossyFormat = qualityApplies(options.format);
    const background = usableBackground(options.background);
    const ink = textColorOn(options.transparent ? DEFAULT_BACKGROUND : background);
    const canDownload = plan !== null && !working;

    return (
        <div className="bg-card ring-border/70 flex flex-col gap-4 rounded-xl p-3 ring-1 ring-inset sm:gap-5 sm:p-6">
            <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_22rem]">
                <div className="flex min-w-0 flex-col gap-3">
                    <StepLabel step={1} htmlFor={inputId}>
                        {t("picturesLabel")}
                    </StepLabel>

                    <ImageDropzone
                        inputId={inputId}
                        title={items.length === 0 ? t("dropTitle") : t("dropMoreTitle")}
                        hint={t("dropHint", {
                            limit: byteLabel(MAX_IMAGE_BYTES),
                            count: MAX_FILES,
                        })}
                        accept={IMAGE_ACCEPT_ATTRIBUTE}
                        multiple
                        compact={items.length > 0}
                        disabled={working}
                        describedById={hintId}
                        onFiles={handleFiles}
                        className={items.length === 0 ? "min-h-36 sm:min-h-64" : undefined}
                    />

                    <ImageSourceControls
                        onFiles={handleFiles}
                        disabled={working}
                        urlImportEnabled={urlImportEnabled}
                    />

                    {plan !== null && (
                        <div ref={frameRef} className="flex min-w-0 scroll-mt-24 flex-col gap-2">
                            {/* The preview is layout, not pixels: every rectangle is a
                                percentage of the finished canvas, read from the same plan the
                                download draws. `cqw` sizes the captions against the frame. */}
                            <div
                                role="img"
                                aria-label={t("previewAlt", {
                                    width: plan.canvas.width,
                                    height: plan.canvas.height,
                                })}
                                style={{
                                    maxWidth: previewFrameMaxWidth(plan.canvas),
                                    aspectRatio: `${plan.canvas.width} / ${plan.canvas.height}`,
                                    backgroundColor: options.transparent ? undefined : background,
                                    color: ink,
                                }}
                                className={cn(
                                    "ring-border/70 [container-type:inline-size] relative mx-auto w-full overflow-hidden rounded-lg ring-1 ring-inset",
                                    options.transparent && "bg-checkerboard",
                                    working && "opacity-60",
                                )}
                            >
                                {plan.title !== null && (
                                    <span
                                        style={{
                                            left: 0,
                                            top: 0,
                                            width: "100%",
                                            height: `${(plan.title.height / plan.canvas.height) * 100}%`,
                                            fontSize: `${(plan.titleFontSize / plan.canvas.width) * 100}cqw`,
                                        }}
                                        className="absolute flex items-center justify-center px-[2%] font-semibold"
                                    >
                                        <span className="truncate">{options.title.trim()}</span>
                                    </span>
                                )}

                                {plan.placements.map((placement) => (
                                    // eslint-disable-next-line @next/next/no-img-element -- an object URL of the reader's own file
                                    <img
                                        key={ready[placement.index].id}
                                        src={ready[placement.index].url}
                                        alt=""
                                        draggable={false}
                                        style={{
                                            left: `${(placement.x / plan.canvas.width) * 100}%`,
                                            top: `${(placement.y / plan.canvas.height) * 100}%`,
                                            width: `${(placement.width / plan.canvas.width) * 100}%`,
                                            height: `${(placement.height / plan.canvas.height) * 100}%`,
                                        }}
                                        className="absolute"
                                    />
                                ))}

                                {plan.captions.map((caption) => (
                                    <span
                                        key={ready[caption.index].id}
                                        style={{
                                            left: `${(caption.x / plan.canvas.width) * 100}%`,
                                            top: `${(caption.y / plan.canvas.height) * 100}%`,
                                            width: `${(caption.width / plan.canvas.width) * 100}%`,
                                            height: `${(caption.height / plan.canvas.height) * 100}%`,
                                            fontSize: `${(plan.captionFontSize / plan.canvas.width) * 100}cqw`,
                                        }}
                                        className="absolute flex items-center justify-center"
                                    >
                                        <span className="truncate px-[0.4em]">
                                            {ready[caption.index].file.name}
                                        </span>
                                    </span>
                                ))}
                            </div>

                            <p className="text-muted-foreground text-center text-[0.75rem]">
                                {t("outputSize", {
                                    width: format.number(plan.canvas.width),
                                    height: format.number(plan.canvas.height),
                                })}
                            </p>
                        </div>
                    )}
                </div>

                <div className="flex min-w-0 flex-col gap-4">
                    <StepLabel step={2}>{t("layoutLabel")}</StepLabel>

                    <div className="flex min-w-0 flex-col gap-1.5">
                        <span id={modeLabelId} className="sr-only">
                            {t("modeLabel")}
                        </span>
                        <SegmentedControl<CombineMode>
                            size="sm"
                            labelId={modeLabelId}
                            layoutId="image-combiner-mode"
                            value={options.mode}
                            onChange={chooseMode}
                            options={COMBINE_MODES.map((value) => ({
                                value,
                                label: tModes(value),
                            }))}
                        />
                    </div>

                    {linear ? (
                        <>
                            <OptionSwitch
                                label={horizontal ? t("matchHeights") : t("matchWidths")}
                                hint={horizontal ? t("matchHintHeights") : t("matchHintWidths")}
                                checked={options.matchSize}
                                disabled={working}
                                onCheckedChange={(matchSize) => patchOptions({ matchSize })}
                            />

                            <div className="flex min-w-0 flex-col gap-1.5">
                                <span
                                    id={alignLabelId}
                                    className="text-muted-foreground text-xs leading-[1.3]"
                                >
                                    {t("alignLabel")}
                                </span>
                                <SegmentedControl<Alignment>
                                    size="sm"
                                    labelId={alignLabelId}
                                    layoutId="image-combiner-align"
                                    value={options.align}
                                    onChange={(align) => patchOptions({ align })}
                                    options={ALIGNMENTS.map((value) => ({
                                        value,
                                        label: t(
                                            ALIGN_LABELS[horizontal ? "horizontal" : "vertical"][
                                                value
                                            ],
                                        ),
                                    }))}
                                />
                            </div>

                            <SliderRow
                                id={gapId}
                                label={t("gapLabel")}
                                value={options.gap}
                                min={MIN_GAP}
                                max={MAX_GAP}
                                disabled={working}
                                onChange={(gap) =>
                                    patchOptions({ gap: clampTo(gap, MIN_GAP, MAX_GAP) })
                                }
                            />
                        </>
                    ) : (
                        <>
                            <OptionSelect<string>
                                label={t("columnsLabel")}
                                value={String(options.columns)}
                                values={COLUMN_VALUES}
                                disabled={working}
                                items={Object.fromEntries(
                                    COLUMN_VALUES.map((value) => [
                                        value,
                                        format.number(Number(value)),
                                    ]),
                                )}
                                onChange={(next) => patchOptions({ columns: Number(next) })}
                            />

                            <SliderRow
                                id={cellId}
                                label={t("cellLabel")}
                                value={options.cellSize}
                                min={MIN_CELL}
                                max={MAX_CELL}
                                disabled={working}
                                onChange={(cellSize) =>
                                    patchOptions({
                                        cellSize: clampTo(cellSize, MIN_CELL, MAX_CELL),
                                    })
                                }
                            />

                            <SliderRow
                                id={spacingId}
                                label={t("spacingLabel")}
                                value={options.spacing}
                                min={MIN_SPACING}
                                max={MAX_SPACING}
                                disabled={working}
                                onChange={(spacing) =>
                                    patchOptions({
                                        spacing: clampTo(spacing, MIN_SPACING, MAX_SPACING),
                                    })
                                }
                            />

                            <OptionSwitch
                                label={t("showNames")}
                                hint={t("showNamesHint")}
                                checked={options.showNames}
                                disabled={working}
                                onCheckedChange={(showNames) => patchOptions({ showNames })}
                            />

                            <div className="flex min-w-0 flex-col gap-1.5">
                                <Label htmlFor={titleId} className="text-muted-foreground text-xs">
                                    <span className="leading-[1.3]">{t("titleLabel")}</span>
                                </Label>
                                <Input
                                    id={titleId}
                                    value={options.title}
                                    // A short identity field: a label across the top of a sheet,
                                    // so one character over is refused rather than metered.
                                    maxLength={MAX_TITLE_LENGTH}
                                    placeholder={t("titlePlaceholder")}
                                    disabled={working}
                                    onChange={(event) =>
                                        patchOptions({ title: event.target.value })
                                    }
                                />
                            </div>
                        </>
                    )}

                    <OptionSwitch
                        label={t("transparentLabel")}
                        hint={
                            options.transparent && !transparencySurvives(options.format)
                                ? t("transparentLost")
                                : t("transparentHint")
                        }
                        checked={options.transparent}
                        disabled={working}
                        onCheckedChange={(transparent) => patchOptions({ transparent })}
                    />

                    <ColorField
                        label={t("backgroundLabel")}
                        value={options.background}
                        swatch={background}
                        disabled={working || options.transparent}
                        onChange={(next) => patchOptions({ background: next })}
                    />

                    <div className="flex min-w-0 flex-col gap-1.5">
                        <span
                            id={formatLabelId}
                            className="text-muted-foreground text-xs leading-[1.3]"
                        >
                            {t("formatLabel")}
                        </span>
                        <SegmentedControl<CombineFormat>
                            size="sm"
                            labelId={formatLabelId}
                            layoutId="image-combiner-format"
                            value={options.format}
                            onChange={(next) => patchOptions({ format: next })}
                            options={COMBINE_FORMATS.map((value) => ({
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
                                    disabled={working || !lossyFormat}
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

                    {items.length > 0 && (
                        <div className="flex min-w-0 flex-col gap-2">
                            <div className="flex items-center justify-between gap-3">
                                <h3 id={orderHeadingId} className="text-[0.875rem] font-medium">
                                    {t("orderLabel", { count: items.length })}
                                </h3>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    disabled={working}
                                    onClick={clearAll}
                                    className="h-7 px-2 text-[0.8125rem]"
                                >
                                    {t("clear")}
                                </Button>
                            </div>
                            <p className="text-muted-foreground text-[0.6875rem] leading-[1.4]">
                                {t("orderHint")}
                            </p>

                            <ol aria-labelledby={orderHeadingId} className="flex flex-col gap-1.5">
                                {items.map((item, index) => (
                                    <li
                                        key={item.id}
                                        draggable={!working}
                                        onDragStart={() => {
                                            dragFrom.current = index;
                                        }}
                                        onDragOver={(event) => {
                                            event.preventDefault();
                                            setDragOver(index);
                                        }}
                                        onDragLeave={() => setDragOver(null)}
                                        onDrop={(event) => {
                                            event.preventDefault();

                                            if (dragFrom.current !== null) {
                                                setItems((current) =>
                                                    moveItem(current, dragFrom.current ?? 0, index),
                                                );
                                                setSavedName(null);
                                            }

                                            dragFrom.current = null;
                                            setDragOver(null);
                                        }}
                                        onDragEnd={() => {
                                            dragFrom.current = null;
                                            setDragOver(null);
                                        }}
                                        className={cn(
                                            "ring-border/70 bg-muted/20 flex min-w-0 items-center gap-2 rounded-lg p-1.5 ring-1 ring-inset",
                                            dragOver === index && "ring-primary ring-2",
                                        )}
                                    >
                                        <span
                                            aria-hidden="true"
                                            title={t("dragHandle", { name: item.file.name })}
                                            className="text-muted-foreground cursor-grab"
                                        >
                                            <IconGripVertical className="size-4" stroke={1.6} />
                                        </span>
                                        <span className="text-muted-foreground w-4 text-center font-mono text-xs tabular-nums">
                                            {format.number(index + 1)}
                                        </span>
                                        {/* eslint-disable-next-line @next/next/no-img-element -- an object URL of the reader's own file */}
                                        <img
                                            src={item.url}
                                            alt=""
                                            draggable={false}
                                            className="bg-checkerboard size-9 shrink-0 rounded object-cover"
                                        />
                                        <span className="flex min-w-0 flex-1 flex-col">
                                            <span className="truncate text-[0.8125rem]">
                                                {item.file.name}
                                            </span>
                                            <span
                                                className={cn(
                                                    "text-[0.6875rem]",
                                                    item.size === null
                                                        ? "text-destructive"
                                                        : "text-muted-foreground",
                                                )}
                                            >
                                                {item.size === undefined
                                                    ? t("rowMeasuring")
                                                    : item.size === null
                                                      ? tErrors("undecodable")
                                                      : t("rowSize", {
                                                            width: format.number(item.size.width),
                                                            height: format.number(item.size.height),
                                                        })}
                                            </span>
                                        </span>
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon"
                                            disabled={working || index === 0}
                                            aria-label={t("moveUp", { name: item.file.name })}
                                            onClick={() =>
                                                setItems((current) =>
                                                    moveItem(current, index, index - 1),
                                                )
                                            }
                                            className="size-7"
                                        >
                                            <IconArrowUp
                                                className="size-4"
                                                stroke={1.8}
                                                aria-hidden="true"
                                            />
                                        </Button>
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon"
                                            disabled={working || index === items.length - 1}
                                            aria-label={t("moveDown", { name: item.file.name })}
                                            onClick={() =>
                                                setItems((current) =>
                                                    moveItem(current, index, index + 1),
                                                )
                                            }
                                            className="size-7"
                                        >
                                            <IconArrowDown
                                                className="size-4"
                                                stroke={1.8}
                                                aria-hidden="true"
                                            />
                                        </Button>
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon"
                                            disabled={working}
                                            aria-label={t("remove", { name: item.file.name })}
                                            onClick={() => dropItem(index)}
                                            className="size-7"
                                        >
                                            <IconTrash
                                                className="size-4"
                                                stroke={1.8}
                                                aria-hidden="true"
                                            />
                                        </Button>
                                    </li>
                                ))}
                            </ol>
                        </div>
                    )}

                    <Button
                        type="button"
                        disabled={!canDownload}
                        onClick={() => void handleDownload()}
                        className="h-10 w-full"
                    >
                        {working ? (
                            <IconLoader2 className="size-4 animate-spin" aria-hidden="true" />
                        ) : (
                            <IconDownload className="size-4" stroke={1.8} aria-hidden="true" />
                        )}
                        {working && progress !== null ? t("working", progress) : t("download")}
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
