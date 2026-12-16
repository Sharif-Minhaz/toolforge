"use client";

import {
    IconCurrentLocation,
    IconDownload,
    IconEye,
    IconFishBone,
    IconLoader2,
    IconRulerMeasure,
} from "@tabler/icons-react";
import { useFormatter, useTranslations } from "next-intl";
import { useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { cn } from "@/lib/utils";
import { describeError, logEvent } from "@/modules/observability/domain/logger";
import { useByteLabel } from "@/modules/tools/components/byte-size";
import { ImageDropzone } from "@/modules/tools/components/image-dropzone";
import { ImageSourceControls } from "@/modules/tools/components/image-source-controls";
import { OptionSelect } from "@/modules/tools/components/option-controls";
import { OptionSlider } from "@/modules/tools/components/option-slider";
import { PixelCanvas } from "@/modules/tools/components/pixel-canvas";
import { SegmentedControl } from "@/modules/tools/components/segmented-control";
import { StatusStrip, type StatusTone } from "@/modules/tools/components/status-strip";
import { usePictureIntake } from "@/modules/tools/components/use-picture-intake";
import { useResultScroll } from "@/modules/tools/components/use-result-scroll";
import { OptionsDisclosure, StepLabel } from "@/modules/tools/components/workbench-step";
import { downscalePixels } from "@/modules/tools/domain/downscale";
import { saveBlob } from "@/modules/tools/domain/file-saver";
import { encodePixels, RASTER_FORMAT_MIME_TYPES } from "@/modules/tools/domain/image-codec";
import { flattenOntoMatte } from "@/modules/tools/domain/pixels";
import { MAX_PREVIEW_HEIGHT_PX, previewFrameMaxWidth } from "@/modules/tools/domain/preview-frame";
import {
    MAX_PICTURE_BYTES,
    MAX_PICTURE_PIXELS,
    PICTURE_ACCEPT_ATTRIBUTE,
} from "@/modules/tools/domain/single-picture";
import {
    DRAFT_EDGE,
    MAX_QUALITY,
    MAX_STRENGTH,
    MAX_ZOOM,
    MIN_QUALITY,
    MIN_ZOOM,
    NUDGE,
    THUMBNAIL_EDGE,
} from "../domain/constants";
import { buildOutputFilename } from "../domain/filenames";
import { applyLook, lookOf } from "../domain/looks";
import { renderLens, type RenderedPicture } from "../domain/render";
import {
    FISHEYE_FORMATS,
    FRAMES,
    LENS_MODES,
    LOOK_IDS,
    PROJECTIONS,
    SURROUNDS,
    type FisheyeFormat,
    type FisheyeOutput,
    type Frame,
    type Lens,
    type LensMode,
    type Projection,
    type Surround,
} from "../types";

const MODE_ICONS = { add: IconFishBone, remove: IconRulerMeasure } as const;

/** Leaves room for the intake controls below it, in a column that stays put. */
const STICKY_PREVIEW_HEIGHT_SVH = 50;

function toImageData({ data, width, height }: RenderedPicture): ImageData {
    return new ImageData(data, width, height);
}

type FisheyeWorkbenchProps = {
    initialLens: Lens;
    initialOutput: FisheyeOutput;
    /** Whether this deployment can fetch a picture by its address at all. */
    urlImportEnabled: boolean;
};

export function FisheyeWorkbench({
    initialLens,
    initialOutput,
    urlImportEnabled,
}: FisheyeWorkbenchProps) {
    const t = useTranslations("fisheye.workbench");
    const tChoices = useTranslations("fisheye.choices");
    const tFormats = useTranslations("fisheye.formats");
    const tErrors = useTranslations("fisheye.errors");
    const tToast = useTranslations("fisheye.toast");
    const format = useFormatter();
    const byteLabel = useByteLabel();

    const inputId = useId();
    const statusId = useId();
    const modeLabelId = useId();
    const looksLabelId = useId();

    const { picture, loading, problem, open } = usePictureIntake();
    const [lens, setLens] = useState(initialLens);
    const [output, setOutput] = useState(initialOutput);
    const [showOriginal, setShowOriginal] = useState(false);
    const [exporting, setExporting] = useState(false);
    const [exportFailed, setExportFailed] = useState(false);
    const [savedName, setSavedName] = useState<string | null>(null);

    const stageRef = useRef<HTMLDivElement>(null);
    /** Where the last pointer position was, while the disc is being panned. */
    const panFrom = useRef<{ x: number; y: number } | null>(null);
    const { ref: frameRef, scrollToResult } = useResultScroll<HTMLDivElement>();

    const busy = loading || exporting;
    const disc = lens.mode === "add" && lens.frame === "circle";
    const look = lookOf(lens);

    function patch(next: Partial<Lens>) {
        setLens((current) => ({ ...current, ...next }));
        setSavedName(null);
    }

    function patchOutput(next: Partial<FisheyeOutput>) {
        setOutput((current) => ({ ...current, ...next }));
        setSavedName(null);
    }

    async function handleFiles(files: readonly File[]) {
        setSavedName(null);
        setExportFailed(false);

        if (!exporting && (await open(files))) {
            patch({ x: 0.5, y: 0.5 });
            setShowOriginal(false);
            scrollToResult();
        }
    }

    const sizes = useMemo(
        () =>
            picture === null
                ? null
                : {
                      draft: downscalePixels(picture.preview, DRAFT_EDGE),
                      thumbnail: downscalePixels(picture.preview, THUMBNAIL_EDGE),
                  },
        [picture],
    );

    const thumbnails = useMemo(
        () =>
            sizes === null
                ? null
                : LOOK_IDS.map((id) =>
                      toImageData(
                          renderLens(
                              sizes.thumbnail,
                              applyLook({ ...initialLens, x: 0.5, y: 0.5 }, id),
                          ),
                      ),
                  ),
        [sizes, initialLens],
    );

    // A drag asks for a repaint on every move, so it is drawn small and the
    // sharp one follows once the pointer rests.
    const settledLens = useDebouncedValue(lens);
    const shown = useMemo(() => {
        if (picture === null || sizes === null) {
            return null;
        }

        if (showOriginal) {
            return picture.preview;
        }

        return toImageData(renderLens(lens === settledLens ? picture.preview : sizes.draft, lens));
    }, [picture, sizes, showOriginal, lens, settledLens]);

    /** The disc stops at the picture's edge, so its middle stops half a disc earlier. */
    function placeMiddle(x: number, y: number) {
        if (picture === null) {
            return;
        }

        const { width, height } = picture.pixels;
        const inset = (length: number) => (disc ? Math.min(width, height) / length / 2 : 0);
        const clamp = (value: number, margin: number) =>
            Math.min(1 - margin, Math.max(margin, value));

        patch({ x: clamp(x, inset(width)), y: clamp(y, inset(height)) });
    }

    function moveTo(event: PointerEvent<HTMLDivElement>) {
        const box = stageRef.current?.getBoundingClientRect();

        if (box === undefined || picture === null) {
            return;
        }

        const x = (event.clientX - box.left) / box.width;
        const y = (event.clientY - box.top) / box.height;

        if (!disc) {
            placeMiddle(x, y);

            return;
        }

        // The disc has no middle to drag: the picture moves behind it instead.
        const from = panFrom.current ?? { x, y };
        const { width, height } = picture.pixels;
        const side = Math.min(width, height);

        panFrom.current = { x, y };
        placeMiddle(
            lens.x - ((x - from.x) * side) / width,
            lens.y - ((y - from.y) * side) / height,
        );
    }

    function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
        if (event.button === 0 && !busy) {
            event.currentTarget.setPointerCapture(event.pointerId);
            panFrom.current = null;
            moveTo(event);
        }
    }

    function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
        const move: Record<string, readonly [number, number]> = {
            ArrowLeft: [-NUDGE, 0],
            ArrowRight: [NUDGE, 0],
            ArrowUp: [0, -NUDGE],
            ArrowDown: [0, NUDGE],
        };
        const step = move[event.key];

        if (step !== undefined && !busy) {
            event.preventDefault();
            placeMiddle(lens.x + step[0], lens.y + step[1]);
        }
    }

    async function handleExport() {
        if (picture === null || busy) {
            return;
        }

        setExporting(true);
        setExportFailed(false);

        try {
            // Lets the progress message paint before a long synchronous pass.
            await new Promise((resolve) => requestAnimationFrame(resolve));

            const rendered = renderLens(picture.pixels, lens);
            const image =
                output.format === "jpeg"
                    ? { ...rendered, data: flattenOntoMatte(rendered) }
                    : rendered;
            const bytes = await encodePixels(toImageData(image), output.format, output.quality);
            const filename = buildOutputFilename(picture.name, lens.mode, output.format);

            saveBlob({
                filename,
                blob: new Blob([bytes], { type: RASTER_FORMAT_MIME_TYPES[output.format] }),
            });
            setSavedName(filename);
            toast.success(tToast("saved", { filename }));
        } catch (caught) {
            logEvent("error", "fisheye.export_threw", { error: describeError(caught) });
            setExportFailed(true);
            toast.error(tToast("failed"));
        } finally {
            setExporting(false);
        }
    }

    const status: { tone: StatusTone; message: string } = (() => {
        if (problem !== null) {
            return {
                tone: "error",
                message:
                    problem === "too_large"
                        ? tErrors("too_large", { limit: byteLabel(MAX_PICTURE_BYTES) })
                        : problem === "too_many_pixels"
                          ? tErrors("too_many_pixels", { count: MAX_PICTURE_PIXELS / 1_000_000 })
                          : tErrors(problem),
            };
        }

        if (exportFailed) {
            return { tone: "error", message: tErrors("encode_failed") };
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

        if (picture === null) {
            return { tone: "idle", message: t("statusIdle") };
        }

        return { tone: "idle", message: disc ? t("statusDisc") : t("statusReady") };
    })();

    const lossy = output.format !== "png";
    const off = picture === null || busy;
    const percent = (value: number) => format.number(value / 100, { style: "percent" });
    const choices = <T extends string>(values: readonly T[], label: (value: T) => string) =>
        Object.fromEntries(values.map((value) => [value, label(value)]));

    return (
        <div className="bg-card ring-border/70 flex flex-col gap-4 rounded-xl p-3 ring-1 ring-inset sm:gap-5 sm:p-6">
            <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_22rem]">
                {/* Stays put while the controls scroll past, as in the image filters. */}
                <div className="flex min-w-0 flex-col gap-3 lg:sticky lg:top-6">
                    <StepLabel step={1} htmlFor={inputId}>
                        {t("pictureLabel")}
                    </StepLabel>

                    {picture === null || shown === null ? (
                        <ImageDropzone
                            inputId={inputId}
                            title={loading ? t("statusLoading") : t("dropTitle")}
                            hint={t("dropHint", { limit: byteLabel(MAX_PICTURE_BYTES) })}
                            accept={PICTURE_ACCEPT_ATTRIBUTE}
                            disabled={busy}
                            describedById={statusId}
                            onFiles={(files) => void handleFiles(files)}
                            className="min-h-36 sm:min-h-64"
                        />
                    ) : (
                        <div ref={frameRef} className="flex min-w-0 scroll-mt-24 flex-col gap-3">
                            <div
                                style={{
                                    maxWidth: previewFrameMaxWidth(
                                        shown,
                                        MAX_PREVIEW_HEIGHT_PX,
                                        STICKY_PREVIEW_HEIGHT_SVH,
                                    ),
                                }}
                                className="mx-auto w-full"
                            >
                                <div
                                    ref={stageRef}
                                    role="group"
                                    tabIndex={0}
                                    aria-label={t("stageLabel")}
                                    aria-describedby={statusId}
                                    onPointerDown={handlePointerDown}
                                    onPointerMove={(event) => {
                                        if (
                                            event.currentTarget.hasPointerCapture(event.pointerId)
                                        ) {
                                            moveTo(event);
                                        }
                                    }}
                                    onKeyDown={handleKeyDown}
                                    className={cn(
                                        "ring-border/70 bg-checkerboard focus-visible:ring-ring relative w-full touch-none overflow-hidden rounded-lg ring-1 outline-none select-none ring-inset focus-visible:ring-2",
                                        disc ? "cursor-move" : "cursor-crosshair",
                                        exporting && "opacity-60",
                                    )}
                                >
                                    <PixelCanvas
                                        pixels={shown}
                                        label={t("previewAlt", { name: picture.name })}
                                    />
                                    {!disc && !showOriginal && (
                                        <span
                                            aria-hidden="true"
                                            style={{
                                                left: `${lens.x * 100}%`,
                                                top: `${lens.y * 100}%`,
                                            }}
                                            className="border-primary bg-card/60 pointer-events-none absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2"
                                        />
                                    )}
                                </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-center gap-2">
                                <Button
                                    type="button"
                                    variant="outline"
                                    aria-pressed={showOriginal}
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
                                <Button
                                    type="button"
                                    variant="outline"
                                    disabled={busy || (lens.x === 0.5 && lens.y === 0.5)}
                                    onClick={() => patch({ x: 0.5, y: 0.5 })}
                                    className="h-9 px-3.5"
                                >
                                    <IconCurrentLocation
                                        className="size-4"
                                        stroke={1.8}
                                        aria-hidden="true"
                                    />
                                    {t("center")}
                                </Button>
                            </div>

                            <ImageDropzone
                                inputId={inputId}
                                title={t("chooseAnother")}
                                hint={t("dropHint", { limit: byteLabel(MAX_PICTURE_BYTES) })}
                                accept={PICTURE_ACCEPT_ATTRIBUTE}
                                disabled={busy}
                                compact
                                describedById={statusId}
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
                    <StepLabel step={2}>{t("lensLabel")}</StepLabel>

                    <div className="flex min-w-0 flex-col gap-1.5">
                        <Label id={modeLabelId} className="sr-only">
                            {t("modeLabel")}
                        </Label>
                        <SegmentedControl<LensMode>
                            size="sm"
                            labelId={modeLabelId}
                            layoutId="fisheye-mode"
                            value={lens.mode}
                            onChange={(mode) => patch({ mode })}
                            options={LENS_MODES.map((value) => ({
                                value,
                                label: tChoices(`mode.${value}`),
                                Icon: MODE_ICONS[value],
                            }))}
                        />
                    </div>

                    {lens.mode === "add" && (
                        <div className="flex min-w-0 flex-col gap-2">
                            <span
                                id={looksLabelId}
                                className="text-muted-foreground text-xs leading-[1.3]"
                            >
                                {t("looksLabel")}
                            </span>
                            <div
                                role="group"
                                aria-labelledby={looksLabelId}
                                className="grid grid-cols-3 gap-2"
                            >
                                {LOOK_IDS.map((id, index) => {
                                    const tile = thumbnails?.[index];

                                    return (
                                        <button
                                            key={id}
                                            type="button"
                                            aria-pressed={look === id}
                                            disabled={off}
                                            onClick={() => patch(applyLook(lens, id))}
                                            className={cn(
                                                "ring-border/70 hover:bg-muted/50 focus-visible:ring-ring flex min-w-0 flex-col gap-1 rounded-lg p-1.5 text-left ring-1 transition-colors duration-150 ring-inset focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60",
                                                look === id && "bg-primary/5 ring-primary ring-2",
                                            )}
                                        >
                                            <span className="bg-muted/60 relative block aspect-[4/3] w-full overflow-hidden rounded-md">
                                                {tile !== undefined && (
                                                    <PixelCanvas
                                                        pixels={tile}
                                                        label=""
                                                        className="h-full w-full object-cover"
                                                    />
                                                )}
                                            </span>
                                            <span className="text-[0.75rem] leading-tight font-medium">
                                                {tChoices(`look.${id}`)}
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    <OptionSlider
                        label={t("strengthLabel")}
                        hint={lens.mode === "add" ? t("strengthHintAdd") : t("strengthHintRemove")}
                        value={lens.strength}
                        min={0}
                        max={MAX_STRENGTH}
                        display={percent(lens.strength)}
                        disabled={busy}
                        onChange={(strength) => patch({ strength })}
                    />
                    <OptionSlider
                        label={t("zoomLabel")}
                        value={lens.zoom}
                        min={MIN_ZOOM}
                        max={MAX_ZOOM}
                        display={percent(lens.zoom)}
                        disabled={busy}
                        onChange={(zoom) => patch({ zoom })}
                    />

                    <OptionSelect<FisheyeFormat>
                        label={t("formatLabel")}
                        hint={tFormats(`${output.format}Hint`)}
                        value={output.format}
                        values={FISHEYE_FORMATS}
                        disabled={busy}
                        items={choices(FISHEYE_FORMATS, (value) => tFormats(value))}
                        onChange={(next) => patchOutput({ format: next })}
                    />

                    <OptionsDisclosure>
                        <div className="flex min-w-0 flex-col gap-4">
                            <OptionSelect<Projection>
                                label={t("projectionLabel")}
                                hint={t("projectionHint")}
                                value={lens.projection}
                                values={PROJECTIONS}
                                disabled={busy}
                                items={choices(PROJECTIONS, (value) =>
                                    tChoices(`projection.${value}`),
                                )}
                                onChange={(projection) => patch({ projection })}
                            />
                            {lens.mode === "add" && (
                                <OptionSelect<Frame>
                                    label={t("frameLabel")}
                                    value={lens.frame}
                                    values={FRAMES}
                                    disabled={busy}
                                    items={choices(FRAMES, (value) => tChoices(`frame.${value}`))}
                                    onChange={(frame) => patch({ frame })}
                                />
                            )}
                            {disc && (
                                <OptionSelect<Surround>
                                    label={t("surroundLabel")}
                                    value={lens.surround}
                                    values={SURROUNDS}
                                    disabled={busy}
                                    hint={
                                        lens.surround === "transparent" && output.format === "jpeg"
                                            ? t("surroundHintJpeg")
                                            : undefined
                                    }
                                    items={choices(SURROUNDS, (value) =>
                                        tChoices(`surround.${value}`),
                                    )}
                                    onChange={(surround) => patch({ surround })}
                                />
                            )}
                            {lens.mode === "add" && (
                                <>
                                    <OptionSlider
                                        label={t("vignetteLabel")}
                                        value={lens.vignette}
                                        min={0}
                                        max={100}
                                        display={percent(lens.vignette)}
                                        disabled={busy}
                                        onChange={(vignette) => patch({ vignette })}
                                    />
                                    <OptionSlider
                                        label={t("fringeLabel")}
                                        value={lens.fringe}
                                        min={0}
                                        max={100}
                                        display={percent(lens.fringe)}
                                        disabled={busy}
                                        onChange={(fringe) => patch({ fringe })}
                                    />
                                </>
                            )}
                            <OptionSlider
                                label={t("qualityLabel")}
                                hint={lossy ? t("qualityHint") : t("qualityHintLossless")}
                                value={output.quality}
                                min={MIN_QUALITY}
                                max={MAX_QUALITY}
                                disabled={busy || !lossy}
                                onChange={(quality) => patchOutput({ quality })}
                            />
                        </div>
                    </OptionsDisclosure>

                    <Button
                        type="button"
                        disabled={off}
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

            <StatusStrip id={statusId} tone={status.tone} message={status.message} />
        </div>
    );
}
