"use client";

import {
    IconAlertTriangle,
    IconArrowBackUp,
    IconArrowForwardUp,
    IconBlur,
    IconDownload,
    IconGridDots,
    IconLoader2,
    IconPlus,
    IconPointer,
    IconSquareFilled,
    IconTrash,
    type IconProps,
} from "@tabler/icons-react";
import { useFormatter, useTranslations } from "next-intl";
import { useId, useMemo, useRef, useState, type ComponentType, type PointerEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { cn } from "@/lib/utils";
import { describeError, logEvent } from "@/modules/observability/domain/logger";
import { useByteLabel } from "@/modules/tools/components/byte-size";
import { ColorField } from "@/modules/tools/components/color-field";
import { ImageDropzone } from "@/modules/tools/components/image-dropzone";
import { ImageSourceControls } from "@/modules/tools/components/image-source-controls";
import { OptionSelect } from "@/modules/tools/components/option-controls";
import { PixelCanvas } from "@/modules/tools/components/pixel-canvas";
import { SegmentedControl } from "@/modules/tools/components/segmented-control";
import { StatusStrip, type StatusTone } from "@/modules/tools/components/status-strip";
import { ToolNotes } from "@/modules/tools/components/tool-notes";
import { useResultScroll } from "@/modules/tools/components/use-result-scroll";
import { OptionsDisclosure, StepLabel } from "@/modules/tools/components/workbench-step";
import { applyRegions } from "@/modules/tools/domain/cover-regions";
import { downscalePixels } from "@/modules/tools/domain/downscale";
import { saveBlob } from "@/modules/tools/domain/file-saver";
import {
    canRedo,
    canUndo,
    commit,
    redo,
    startHistory,
    undo,
    type History,
} from "@/modules/tools/domain/history";
import {
    decodeToPixels,
    encodePixels,
    RASTER_FORMAT_MIME_TYPES,
} from "@/modules/tools/domain/image-codec";
import { checkImageFile } from "@/modules/tools/domain/image-file";
import { flattenOntoMatte } from "@/modules/tools/domain/pixels";
import { previewFrameMaxWidth } from "@/modules/tools/domain/preview-frame";
import {
    defaultRect,
    growRect,
    moveRect,
    rectFromDrag,
    regionAt,
    resizeRect,
} from "@/modules/tools/domain/rect";
import {
    HANDLES,
    type Handle,
    type Rect,
    type RedactKind,
    type Region,
} from "@/modules/tools/types/regions";
import {
    IMAGE_ACCEPT_ATTRIBUTE,
    IMAGE_FILE_LIMITS,
    KIND_STRENGTH,
    MAX_IMAGE_BYTES,
    MAX_PIXELS,
    MAX_QUALITY,
    MAX_REGIONS,
    MIN_QUALITY,
    PREVIEW_EDGE,
} from "../domain/constants";
import { buildOutputFilename } from "../domain/filenames";
import { clampQuality, qualityApplies } from "../domain/options";
import {
    canAddRegion,
    clampStrength,
    newRegion,
    removeRegion,
    replaceRegion,
    sameRegions,
} from "../domain/regions";
import {
    REDACT_FORMATS,
    REDACT_TOOLS,
    type RedactFailureReason,
    type RedactFormat,
    type RedactOptions,
    type RedactTool,
} from "../types";

type Loaded = {
    readonly name: string;
    readonly pixels: ImageData;
    readonly preview: ImageData;
};

type Point = { readonly x: number; readonly y: number };

/** What the pointer is doing between pressing and letting go. */
type Gesture =
    | { readonly type: "draw"; readonly kind: RedactKind; readonly origin: Point }
    | { readonly type: "move"; readonly origin: Point; readonly base: Region }
    | { readonly type: "resize"; readonly handle: Handle; readonly base: Region };

const TOOL_ICONS: Record<RedactTool, ComponentType<IconProps>> = {
    select: IconPointer,
    blur: IconBlur,
    pixelate: IconGridDots,
    box: IconSquareFilled,
};

const HANDLE_POSITION: Record<Handle, string> = {
    nw: "left-0 top-0",
    ne: "left-full top-0",
    sw: "left-0 top-full",
    se: "left-full top-full",
};

type ImageRedactWorkbenchProps = {
    /** Parsed from the search params on the server, so a shared link opens ready. */
    initialOptions: RedactOptions;
    /** Whether this deployment can fetch a picture by its address at all. */
    urlImportEnabled: boolean;
};

/** Lets a progress message paint before a long synchronous pass starts. */
function nextFrame(): Promise<void> {
    return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

export function ImageRedactWorkbench({
    initialOptions,
    urlImportEnabled,
}: ImageRedactWorkbenchProps) {
    const t = useTranslations("imageRedact.workbench");
    const tTools = useTranslations("imageRedact.tools");
    const tKinds = useTranslations("imageRedact.kinds");
    const tFormats = useTranslations("imageRedact.formats");
    const tErrors = useTranslations("imageRedact.errors");
    const tToast = useTranslations("imageRedact.toast");
    const format = useFormatter();
    const byteLabel = useByteLabel();

    const inputId = useId();
    const hintId = useId();
    const toolsLabelId = useId();
    const strengthId = useId();
    const qualityId = useId();
    const areasHeadingId = useId();

    const [source, setSource] = useState<Loaded | null>(null);
    const [history, setHistory] = useState<History<readonly Region[]>>(() => startHistory([]));
    // Set while a drag or a slider is mid-gesture; the history only learns of it on release.
    const [live, setLive] = useState<readonly Region[] | null>(null);
    const [draft, setDraft] = useState<{ kind: RedactKind; rect: Rect } | null>(null);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [tool, setTool] = useState<RedactTool>("blur");
    const [options, setOptions] = useState<RedactOptions>(initialOptions);
    const [loading, setLoading] = useState(false);
    const [exporting, setExporting] = useState(false);
    const [problem, setProblem] = useState<RedactFailureReason | null>(null);
    const [capped, setCapped] = useState(false);
    const [savedName, setSavedName] = useState<string | null>(null);

    const nextId = useRef(0);
    const stageRef = useRef<HTMLDivElement>(null);
    const gesture = useRef<Gesture | null>(null);
    const liveRef = useRef<readonly Region[] | null>(null);
    const { ref: frameRef, scrollToResult } = useResultScroll<HTMLDivElement>();

    const busy = loading || exporting;
    const regions = live ?? history.present;
    const selected = regions.find((region) => region.id === selectedId) ?? null;

    function setLiveRegions(next: readonly Region[] | null) {
        liveRef.current = next;
        setLive(next);
    }

    /**
     * Every change to the history goes through here. Whatever a gesture had in
     * flight is recorded first, so no step is lost between a drag and the next
     * action — an undo pressed straight after a colour edit undoes the edit.
     */
    function updateHistory(
        change: (current: History<readonly Region[]>) => History<readonly Region[]>,
    ) {
        const pending = liveRef.current;

        setLiveRegions(null);
        setHistory((current) =>
            change(
                pending !== null && !sameRegions(pending, current.present)
                    ? commit(current, pending)
                    : current,
            ),
        );
        setSavedName(null);
    }

    function describeProblem(reason: RedactFailureReason): string {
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

            // A different picture, so areas drawn on the last one no longer mean anything.
            setLiveRegions(null);
            setHistory(startHistory([]));
            setSelectedId(null);
            setSource({ name: file.name, pixels, preview: downscalePixels(pixels, PREVIEW_EDGE) });
            scrollToResult();
        } catch (caught) {
            logEvent("error", "image_redact.decode_threw", { error: describeError(caught) });
            setProblem("undecodable");
        } finally {
            setLoading(false);
        }
    }

    function addRegion(kind: RedactKind, rect: Rect) {
        if (!canAddRegion(regions.length)) {
            setCapped(true);

            return;
        }

        setCapped(false);

        const created = newRegion(`area-${(nextId.current += 1)}`, kind, rect);

        updateHistory((current) => commit(current, [...current.present, created]));
        setSelectedId(created.id);
    }

    function toPicture(event: PointerEvent): Point | null {
        const stage = stageRef.current;

        if (stage === null || source === null) {
            return null;
        }

        const rect = stage.getBoundingClientRect();

        return {
            x: ((event.clientX - rect.left) / rect.width) * source.pixels.width,
            y: ((event.clientY - rect.top) / rect.height) * source.pixels.height,
        };
    }

    function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
        const point = toPicture(event);

        if (point === null || busy || event.button !== 0) {
            return;
        }

        // Anything mid-edit from the side panel is recorded before a new gesture starts.
        updateHistory((current) => current);

        const hit = regionAt(regions, point);

        if (tool === "select") {
            setSelectedId(hit?.id ?? null);

            if (hit === null) {
                return;
            }

            gesture.current = { type: "move", origin: point, base: hit };
        } else {
            gesture.current = { type: "draw", kind: tool, origin: point };
        }

        event.currentTarget.setPointerCapture(event.pointerId);
    }

    function handleHandleDown(event: PointerEvent<HTMLElement>, handle: Handle) {
        if (selected === null || busy || event.button !== 0 || stageRef.current === null) {
            return;
        }

        // The handle is inside the stage; the stage must not also start a draw.
        event.stopPropagation();
        updateHistory((current) => current);
        gesture.current = { type: "resize", handle, base: selected };
        stageRef.current.setPointerCapture(event.pointerId);
    }

    function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
        const active = gesture.current;
        const point = toPicture(event);

        if (active === null || point === null || source === null) {
            return;
        }

        const bounds = source.pixels;

        if (active.type === "draw") {
            const rect = rectFromDrag(active.origin, point, bounds, 1);

            setDraft(rect === null ? null : { kind: active.kind, rect });

            return;
        }

        const rect =
            active.type === "move"
                ? moveRect(
                      active.base,
                      point.x - active.origin.x,
                      point.y - active.origin.y,
                      bounds,
                  )
                : resizeRect(active.base, active.handle, point, bounds);

        setLiveRegions(replaceRegion(history.present, { ...active.base, ...rect }));
    }

    function handlePointerUp(event: PointerEvent<HTMLDivElement>) {
        const active = gesture.current;
        const point = toPicture(event);

        gesture.current = null;

        if (stageRef.current?.hasPointerCapture(event.pointerId)) {
            stageRef.current.releasePointerCapture(event.pointerId);
        }

        if (active === null) {
            return;
        }

        if (active.type === "draw") {
            setDraft(null);

            const rect =
                point !== null && source !== null
                    ? rectFromDrag(active.origin, point, source.pixels)
                    : null;

            if (rect !== null) {
                addRegion(active.kind, rect);
            }

            return;
        }

        updateHistory((current) => current);
    }

    function handlePointerCancel() {
        gesture.current = null;
        setDraft(null);
        setLiveRegions(null);
    }

    function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
        const modifier = event.ctrlKey || event.metaKey;

        if (modifier && event.key.toLowerCase() === "z") {
            event.preventDefault();
            updateHistory(event.shiftKey ? redo : undo);

            return;
        }

        if (modifier && event.key.toLowerCase() === "y") {
            event.preventDefault();
            updateHistory(redo);

            return;
        }

        if (selected === null || source === null || busy) {
            return;
        }

        if (event.key === "Delete" || event.key === "Backspace") {
            event.preventDefault();
            updateHistory((current) => commit(current, removeRegion(current.present, selected.id)));
            setSelectedId(null);

            return;
        }

        const step = event.shiftKey ? 10 : 1;
        const direction: Record<string, Point> = {
            ArrowLeft: { x: -step, y: 0 },
            ArrowRight: { x: step, y: 0 },
            ArrowUp: { x: 0, y: -step },
            ArrowDown: { x: 0, y: step },
        };
        const delta = direction[event.key];

        if (delta === undefined) {
            return;
        }

        event.preventDefault();

        const rect = event.altKey
            ? growRect(selected, delta.x, delta.y, source.pixels)
            : moveRect(selected, delta.x, delta.y, source.pixels);

        updateHistory((current) =>
            commit(current, replaceRegion(current.present, { ...selected, ...rect })),
        );
    }

    function patchSelected(patch: Partial<Region>) {
        if (selected === null) {
            return;
        }

        setLiveRegions(replaceRegion(regions, { ...selected, ...patch }));
    }

    function handleRemoveSelected() {
        if (selected === null) {
            return;
        }

        handleRemove(selected.id);
    }

    /** One area out, from its own row or from the selection panel; one undo step either way. */
    function handleRemove(id: string) {
        updateHistory((current) => commit(current, removeRegion(current.present, id)));

        if (id === selectedId) {
            setSelectedId(null);
        }
    }

    /*
     * What the picture is painted from. Painting every area is tens of
     * milliseconds — a blur most of it — and a drag or a slider asks for it on
     * every pointer move, so mid-gesture the paint trails by the usual debounce
     * while the outline and handles above follow the pointer at once. Anything
     * discrete — an area added, removed, undone, or a gesture released — has no
     * live state and paints straight away.
     *
     * The debounced frame carries the history it was layered over, so a frame
     * left over from the previous gesture is never painted onto a history that
     * has moved on since.
     */
    const liveFrame = useMemo(
        () => (live === null ? null : { base: history.present, regions: live }),
        [live, history.present],
    );
    const settledFrame = useDebouncedValue(liveFrame);
    const painted =
        live === null
            ? history.present
            : settledFrame !== null && settledFrame.base === history.present
              ? settledFrame.regions
              : history.present;
    const painting = painted !== regions;

    // The picture on screen is the reduced copy with every area applied at the
    // same proportions; the download repeats it on the full-size pixels.
    const displayed = useMemo(() => {
        if (source === null) {
            return null;
        }

        const scale = source.preview.width / source.pixels.width;

        return new ImageData(
            applyRegions(source.preview, painted, scale),
            source.preview.width,
            source.preview.height,
        );
    }, [source, painted]);

    async function handleExport() {
        if (source === null || busy) {
            return;
        }

        updateHistory((current) => current);
        setExporting(true);
        setProblem(null);

        try {
            await nextFrame();

            const applied = applyRegions(source.pixels, regions);
            // JPEG has no alpha: anything see-through goes onto white rather
            // than onto whatever the encoder finds under it.
            const flat = options.format === "jpeg" ? flattenOntoMatte({ data: applied }) : applied;
            const bytes = await encodePixels(
                new ImageData(flat, source.pixels.width, source.pixels.height),
                options.format,
                options.quality,
            );
            const filename = buildOutputFilename(source.name, options.format);

            saveBlob({
                filename,
                blob: new Blob([bytes], { type: RASTER_FORMAT_MIME_TYPES[options.format] }),
            });
            setSavedName(filename);
            toast.success(tToast("saved", { filename }));
        } catch (caught) {
            logEvent("error", "image_redact.export_threw", { error: describeError(caught) });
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

        if (capped) {
            return { tone: "warning", message: t("capReached", { max: MAX_REGIONS }) };
        }

        if (savedName !== null) {
            return { tone: "success", message: t("statusSaved", { filename: savedName }) };
        }

        if (source === null) {
            return { tone: "idle", message: t("statusIdle") };
        }

        return { tone: "idle", message: t("statusReady", { count: regions.length }) };
    })();

    const lossyFormat = qualityApplies(options.format);
    const kindToAdd: RedactKind = tool === "select" ? "blur" : tool;

    return (
        <div className="bg-card ring-border/70 flex flex-col gap-4 rounded-xl p-3 ring-1 ring-inset sm:gap-5 sm:p-6">
            <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_22rem]">
                <div className="flex min-w-0 flex-col gap-3">
                    <StepLabel step={1} htmlFor={inputId}>
                        {t("pictureLabel")}
                    </StepLabel>

                    {source === null || displayed === null ? (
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
                            <div className="flex min-w-0 flex-col gap-1.5">
                                <span id={toolsLabelId} className="sr-only">
                                    {t("toolsLabel")}
                                </span>
                                <SegmentedControl<RedactTool>
                                    size="sm"
                                    labelId={toolsLabelId}
                                    layoutId="image-redact-tool"
                                    value={tool}
                                    onChange={setTool}
                                    options={REDACT_TOOLS.map((value) => ({
                                        value,
                                        label: tTools(value),
                                        Icon: TOOL_ICONS[value],
                                    }))}
                                />
                            </div>

                            <div
                                style={{ maxWidth: previewFrameMaxWidth(source.preview) }}
                                className="mx-auto w-full"
                            >
                                {/* The editing surface. Pointer-driven drawing is a convenience:
                                    the Areas panel and the arrow keys reach everything it can. */}
                                <div
                                    ref={stageRef}
                                    role="group"
                                    tabIndex={0}
                                    aria-label={t("stageLabel")}
                                    onPointerDown={handlePointerDown}
                                    onPointerMove={handlePointerMove}
                                    onPointerUp={handlePointerUp}
                                    onPointerCancel={handlePointerCancel}
                                    onKeyDown={handleKeyDown}
                                    className={cn(
                                        "ring-border/70 bg-checkerboard focus-visible:ring-ring relative w-full touch-none overflow-hidden rounded-lg ring-1 outline-none select-none ring-inset focus-visible:ring-2",
                                        tool === "select" ? "cursor-default" : "cursor-crosshair",
                                        exporting && "opacity-60",
                                    )}
                                >
                                    <PixelCanvas
                                        pixels={displayed}
                                        label={t("previewAlt", {
                                            name: source.name,
                                            count: regions.length,
                                        })}
                                    />

                                    <div
                                        aria-hidden="true"
                                        className="pointer-events-none absolute inset-0"
                                    >
                                        {regions.map((region, index) => {
                                            const isSelected = region.id === selectedId;
                                            // While the paint trails a gesture, the area
                                            // in hand gets a cheap stand-in drawn by the
                                            // browser, so it never sits empty.
                                            const standIn = painting && isSelected;

                                            return (
                                                <div
                                                    key={region.id}
                                                    style={{
                                                        left: `${(region.x / source.pixels.width) * 100}%`,
                                                        top: `${(region.y / source.pixels.height) * 100}%`,
                                                        width: `${(region.width / source.pixels.width) * 100}%`,
                                                        height: `${(region.height / source.pixels.height) * 100}%`,
                                                        backgroundColor:
                                                            standIn && region.kind === "box"
                                                                ? region.color
                                                                : undefined,
                                                    }}
                                                    className={cn(
                                                        "absolute",
                                                        isSelected
                                                            ? "border-primary border border-dashed"
                                                            : "ring-primary/50 ring-1",
                                                        standIn &&
                                                            region.kind !== "box" &&
                                                            "backdrop-blur-md",
                                                    )}
                                                >
                                                    <span className="bg-primary text-primary-foreground absolute top-0 left-0 grid min-w-4 place-items-center px-1 font-mono text-[0.5625rem] leading-4 font-semibold">
                                                        {format.number(index + 1)}
                                                    </span>
                                                </div>
                                            );
                                        })}

                                        {draft !== null && (
                                            <div
                                                style={{
                                                    left: `${(draft.rect.x / source.pixels.width) * 100}%`,
                                                    top: `${(draft.rect.y / source.pixels.height) * 100}%`,
                                                    width: `${(draft.rect.width / source.pixels.width) * 100}%`,
                                                    height: `${(draft.rect.height / source.pixels.height) * 100}%`,
                                                }}
                                                className="border-primary bg-primary/10 absolute border border-dashed"
                                            />
                                        )}

                                        {selected !== null && (
                                            <div
                                                style={{
                                                    left: `${(selected.x / source.pixels.width) * 100}%`,
                                                    top: `${(selected.y / source.pixels.height) * 100}%`,
                                                    width: `${(selected.width / source.pixels.width) * 100}%`,
                                                    height: `${(selected.height / source.pixels.height) * 100}%`,
                                                }}
                                                className="absolute"
                                            >
                                                {HANDLES.map((handle) => (
                                                    <span
                                                        key={handle}
                                                        onPointerDown={(event) =>
                                                            handleHandleDown(event, handle)
                                                        }
                                                        className={cn(
                                                            "border-primary bg-card pointer-events-auto absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-[3px] border-2",
                                                            HANDLE_POSITION[handle],
                                                            handle === "nw" || handle === "se"
                                                                ? "cursor-nwse-resize"
                                                                : "cursor-nesw-resize",
                                                        )}
                                                    />
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                </div>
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

                    <ToolNotes
                        notes={[
                            {
                                key: "safety",
                                icon: IconAlertTriangle,
                                title: t("safetyTitle"),
                                body: t("safetyNote"),
                            },
                        ]}
                    />
                </div>

                <div className="flex min-w-0 flex-col gap-4">
                    <StepLabel step={2}>{t("areasLabel")}</StepLabel>

                    <div className="flex items-center gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            disabled={source === null || busy}
                            onClick={() => {
                                if (source !== null) {
                                    addRegion(kindToAdd, defaultRect(source.pixels));
                                }
                            }}
                            className="h-8 px-3 text-[0.8125rem]"
                        >
                            <IconPlus className="size-4" stroke={1.8} aria-hidden="true" />
                            {t("addArea")}
                        </Button>
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            disabled={busy || !canUndo(history)}
                            aria-label={t("undo")}
                            onClick={() => updateHistory(undo)}
                            className="size-8"
                        >
                            <IconArrowBackUp className="size-4" stroke={1.8} aria-hidden="true" />
                        </Button>
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            disabled={busy || !canRedo(history)}
                            aria-label={t("redo")}
                            onClick={() => updateHistory(redo)}
                            className="size-8"
                        >
                            <IconArrowForwardUp
                                className="size-4"
                                stroke={1.8}
                                aria-hidden="true"
                            />
                        </Button>
                    </div>
                    <p className="text-muted-foreground -mt-2 text-[0.6875rem] leading-[1.4]">
                        {t("addAreaHint")}
                    </p>

                    <div className="bg-muted/30 ring-border/70 flex min-w-0 flex-col gap-3 rounded-xl p-3 ring-1 ring-inset">
                        {selected === null ? (
                            <p className="text-muted-foreground text-[0.8125rem] leading-normal">
                                {t("noneSelected")}
                            </p>
                        ) : (
                            <>
                                <p className="text-sm font-medium">
                                    {t("selectedLabel", { kind: tKinds(selected.kind) })}
                                </p>

                                {selected.kind === "box" ? (
                                    <div onBlur={() => updateHistory((current) => current)}>
                                        <ColorField
                                            label={t("boxColor")}
                                            value={selected.color}
                                            swatch={
                                                /^#[0-9a-f]{6}$/i.test(selected.color)
                                                    ? selected.color
                                                    : "#111111"
                                            }
                                            disabled={busy}
                                            onChange={(color) => patchSelected({ color })}
                                        />
                                    </div>
                                ) : (
                                    <div className="flex min-w-0 flex-col gap-1.5">
                                        <div className="flex items-baseline justify-between gap-3">
                                            <span
                                                id={strengthId}
                                                className="text-muted-foreground text-xs leading-[1.3]"
                                            >
                                                {selected.kind === "blur"
                                                    ? t("blurStrength")
                                                    : t("blockSize")}
                                            </span>
                                            <span className="font-mono text-sm tabular-nums">
                                                {selected.strength}px
                                            </span>
                                        </div>
                                        <Slider
                                            aria-labelledby={strengthId}
                                            value={selected.strength}
                                            min={KIND_STRENGTH[selected.kind].min}
                                            max={KIND_STRENGTH[selected.kind].max}
                                            disabled={busy}
                                            onValueChange={(next) =>
                                                patchSelected({
                                                    strength: clampStrength(
                                                        selected.kind,
                                                        Array.isArray(next)
                                                            ? (next[0] ?? selected.strength)
                                                            : next,
                                                    ),
                                                })
                                            }
                                            // One drag is one undo step, not a hundred.
                                            onValueCommitted={() =>
                                                updateHistory((current) => current)
                                            }
                                        />
                                    </div>
                                )}

                                <Button
                                    type="button"
                                    variant="outline"
                                    disabled={busy}
                                    onClick={handleRemoveSelected}
                                    className="text-destructive h-8 px-3 text-[0.8125rem]"
                                >
                                    <IconTrash className="size-4" stroke={1.8} aria-hidden="true" />
                                    {t("remove")}
                                </Button>
                            </>
                        )}
                    </div>

                    <div className="flex min-w-0 flex-col gap-2">
                        <div className="flex items-center justify-between gap-3">
                            <h3 id={areasHeadingId} className="text-[0.875rem] font-medium">
                                {t("areasHeading", { count: regions.length })}
                            </h3>
                            {regions.length > 0 && (
                                <Button
                                    type="button"
                                    variant="ghost"
                                    disabled={busy}
                                    onClick={() => {
                                        updateHistory((current) => commit(current, []));
                                        setSelectedId(null);
                                    }}
                                    className="h-7 px-2 text-[0.8125rem]"
                                >
                                    {t("clearAreas")}
                                </Button>
                            )}
                        </div>

                        {regions.length === 0 ? (
                            <p className="text-muted-foreground text-[0.75rem]">{t("noAreas")}</p>
                        ) : (
                            <ul aria-labelledby={areasHeadingId} className="flex flex-col gap-1.5">
                                {regions.map((region, index) => (
                                    <li key={region.id} className="flex items-center gap-1.5">
                                        <button
                                            type="button"
                                            aria-pressed={region.id === selectedId}
                                            aria-label={t("areaSelect", {
                                                index: index + 1,
                                                kind: tKinds(region.kind),
                                            })}
                                            onClick={() => setSelectedId(region.id)}
                                            className={cn(
                                                "ring-border/70 hover:bg-muted/50 focus-visible:ring-ring min-w-0 flex-1 rounded-lg px-3 py-2 text-left text-[0.8125rem] ring-1 transition-colors duration-150 ring-inset focus-visible:ring-2 focus-visible:outline-none",
                                                region.id === selectedId &&
                                                    "bg-primary/10 ring-primary ring-2",
                                            )}
                                        >
                                            {t("areaRow", {
                                                index: format.number(index + 1),
                                                kind: tKinds(region.kind),
                                            })}
                                        </button>
                                        {/* Beside the row, not inside it: a button
                                            cannot hold another button, and the
                                            delete must not select on its way out. */}
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="icon"
                                            disabled={busy}
                                            onClick={() => handleRemove(region.id)}
                                            aria-label={t("areaRemove", {
                                                index: index + 1,
                                                kind: tKinds(region.kind),
                                            })}
                                            title={t("areaRemove", {
                                                index: index + 1,
                                                kind: tKinds(region.kind),
                                            })}
                                            className="text-muted-foreground hover:text-destructive size-9 shrink-0"
                                        >
                                            <IconTrash
                                                className="size-4"
                                                stroke={1.8}
                                                aria-hidden="true"
                                            />
                                        </Button>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </div>

                    <OptionSelect<RedactFormat>
                        label={t("formatLabel")}
                        hint={tFormats(`${options.format}Hint`)}
                        value={options.format}
                        values={REDACT_FORMATS}
                        disabled={busy}
                        items={Object.fromEntries(
                            REDACT_FORMATS.map((value) => [value, tFormats(value)]),
                        )}
                        onChange={(next) => {
                            setOptions((current) => ({ ...current, format: next }));
                            setSavedName(null);
                        }}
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
                                        setOptions((current) => ({
                                            ...current,
                                            quality: clampQuality(
                                                Array.isArray(next)
                                                    ? (next[0] ?? current.quality)
                                                    : next,
                                            ),
                                        }))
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
