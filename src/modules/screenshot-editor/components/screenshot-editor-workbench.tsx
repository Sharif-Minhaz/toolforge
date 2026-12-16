"use client";

import {
    IconArrowBackUp,
    IconArrowForwardUp,
    IconArrowUpRight,
    IconBlur,
    IconBulb,
    IconCopy,
    IconCrop,
    IconDownload,
    IconGridDots,
    IconHighlight,
    IconLetterT,
    IconLoader2,
    IconNumber1,
    IconPencil,
    IconPlus,
    IconPointer,
    IconSquare,
    IconTrash,
    type IconProps,
} from "@tabler/icons-react";
import { useFormatter, useTranslations } from "next-intl";
import { useDeferredValue, useId, useMemo, useRef, useState, type ComponentType } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { describeError, logEvent } from "@/modules/observability/domain/logger";
import { useByteLabel } from "@/modules/tools/components/byte-size";
import { ImageDropzone } from "@/modules/tools/components/image-dropzone";
import { ImageSourceControls } from "@/modules/tools/components/image-source-controls";
import { OptionSelect } from "@/modules/tools/components/option-controls";
import { OptionSlider } from "@/modules/tools/components/option-slider";
import { SegmentedControl } from "@/modules/tools/components/segmented-control";
import { StatusStrip, type StatusTone } from "@/modules/tools/components/status-strip";
import { ToolbarIconButton } from "@/modules/tools/components/toolbar-icon-button";
import { usePictureIntake } from "@/modules/tools/components/use-picture-intake";
import { useResultScroll } from "@/modules/tools/components/use-result-scroll";
import { OptionsDisclosure, StepLabel } from "@/modules/tools/components/workbench-step";
import { createCanvas, releaseCanvas, toPngBlob } from "@/modules/tools/domain/canvas";
import { copyPng } from "@/modules/tools/domain/clipboard";
import { applyRegions } from "@/modules/tools/domain/cover-regions";
import { saveBlob } from "@/modules/tools/domain/file-saver";
import { encodePixels, RASTER_FORMAT_MIME_TYPES } from "@/modules/tools/domain/image-codec";
import { flattenOntoMatte } from "@/modules/tools/domain/pixels";
import {
    MAX_PICTURE_BYTES,
    MAX_PICTURE_PIXELS,
    PICTURE_ACCEPT_ATTRIBUTE,
} from "@/modules/tools/domain/single-picture";
import type { PixelGrid } from "@/modules/tools/types/regions";
import {
    DEFAULT_MARK_COLOR,
    DEFAULT_SCENE,
    MAX_MARKS,
    MAX_QUALITY,
    MIN_QUALITY,
} from "../domain/constants";
import { buildOutputFilename } from "../domain/filenames";
import {
    coverRegions,
    markInMiddle,
    removeMark,
    replaceMark,
    stepNumber,
    type MeasureText,
} from "../domain/marks";
import { createMeasure, paintScene, visibleRect } from "../domain/paint";
import { planScene, safeScale } from "../domain/scene";
import {
    EDITOR_TOOLS,
    SCREENSHOT_FORMATS,
    SCREENSHOT_SCALES,
    type EditorTool,
    type Mark,
    type MarkKind,
    type MarkSize,
    type SceneStyle,
    type ScreenshotFormat,
    type ScreenshotOutput,
    type ScreenshotScale,
} from "../types";
import { BackdropPanel } from "./backdrop-panel";
import { EditorStage } from "./editor-stage";
import { MarkPanel } from "./mark-panel";
import { useEditorHistory } from "./use-editor-history";

const TOOL_ICONS: Record<EditorTool, ComponentType<IconProps>> = {
    select: IconPointer,
    arrow: IconArrowUpRight,
    box: IconSquare,
    highlight: IconHighlight,
    text: IconLetterT,
    step: IconNumber1,
    pen: IconPencil,
    blur: IconBlur,
    pixelate: IconGridDots,
    spotlight: IconBulb,
    crop: IconCrop,
};

/** The face labels are written in, and the ruler that goes with it. */
type Lettering = { readonly family: string; readonly measure: MeasureText };

/** The picture with every blur and mosaic in place. */
function cover(pixels: ImageData, marks: readonly Mark[], picture: PixelGrid): ImageData {
    const regions = coverRegions(marks, picture);

    return regions.length === 0
        ? pixels
        : new ImageData(
              applyRegions(pixels, regions, pixels.width / picture.width),
              pixels.width,
              pixels.height,
          );
}

type ScreenshotEditorWorkbenchProps = {
    initialOutput: ScreenshotOutput;
    /** Whether this deployment can fetch a picture by its address at all. */
    urlImportEnabled: boolean;
};

export function ScreenshotEditorWorkbench({
    initialOutput,
    urlImportEnabled,
}: ScreenshotEditorWorkbenchProps) {
    const t = useTranslations("screenshotEditor.workbench");
    const tTools = useTranslations("screenshotEditor.tools");
    const tMarks = useTranslations("screenshotEditor.marks");
    const tFormats = useTranslations("screenshotEditor.formats");
    const tErrors = useTranslations("screenshotEditor.errors");
    const tToast = useTranslations("screenshotEditor.toast");
    const format = useFormatter();
    const byteLabel = useByteLabel();

    const inputId = useId();
    const statusId = useId();
    const marksHeadingId = useId();
    const scaleLabelId = useId();

    const { picture, loading, problem, open } = usePictureIntake();
    const history = useEditorHistory();
    const { document } = history;

    const [lettering, setLettering] = useState<Lettering | null>(null);
    const [tool, setTool] = useState<EditorTool>("arrow");
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [focusLabelOf, setFocusLabelOf] = useState<string | null>(null);
    const [look, setLook] = useState<{ color: string; size: MarkSize }>({
        color: DEFAULT_MARK_COLOR,
        size: "medium",
    });
    const [scene, setScene] = useState<SceneStyle>(DEFAULT_SCENE);
    const [output, setOutput] = useState(initialOutput);
    const [working, setWorking] = useState<"save" | "copy" | null>(null);
    const [exportFailed, setExportFailed] = useState(false);
    const [savedName, setSavedName] = useState<string | null>(null);

    const nextId = useRef(0);
    const { ref: frameRef, scrollToResult } = useResultScroll<HTMLDivElement>();

    const busy = loading || working !== null;
    const selected = document.marks.find((mark) => mark.id === selectedId) ?? null;
    const kind: MarkKind =
        selected?.kind ?? (tool === "select" || tool === "crop" ? "arrow" : tool);

    // A blur is the one slow mark. Deferring it lets its outline follow the
    // pointer while the pixels under it catch up.
    const deferredMarks = useDeferredValue(document.marks);
    const base = useMemo(
        () => (picture === null ? null : cover(picture.preview, deferredMarks, picture.pixels)),
        [picture, deferredMarks],
    );

    async function handleFiles(files: readonly File[]) {
        setSavedName(null);
        setExportFailed(false);

        if (working === null && (await open(files))) {
            // Marks drawn on the last picture mean nothing on this one.
            history.reset();
            setSelectedId(null);

            const { fontFamily } = getComputedStyle(window.document.body);

            setLettering({ family: fontFamily, measure: createMeasure(fontFamily) });
            scrollToResult();
        }
    }

    function change(edit: Parameters<typeof history.change>[0]) {
        history.change(edit);
        setSavedName(null);
    }

    function addMark(mark: Mark) {
        if (document.marks.length >= MAX_MARKS) {
            return;
        }

        const added = { ...mark, id: `mark-${(nextId.current += 1)}` };

        change((current) => ({ ...current, marks: [...current.marks, added] }));
        setSelectedId(added.id);

        // The next click should finish this label, not start another.
        if (added.kind === "text") {
            setFocusLabelOf(added.id);
            setTool("select");
        }
    }

    function patchLook(patch: Partial<typeof look>) {
        setLook((current) => ({ ...current, ...patch }));

        if (selected !== null) {
            change((current) => replaceMark(current, { ...selected, ...patch }));
        }
    }

    function removeById(id: string) {
        change((current) => removeMark(current, id));
        setSelectedId((current) => (current === id ? null : current));
    }

    function patchScene(patch: Partial<SceneStyle>) {
        setScene((current) => ({ ...current, ...patch }));
        setSavedName(null);
    }

    function patchOutput(patch: Partial<ScreenshotOutput>) {
        setOutput((current) => ({ ...current, ...patch }));
        setSavedName(null);
    }

    /** The finished scene at full size. Throws, so saving and copying share one failure path. */
    function drawFull(): HTMLCanvasElement {
        if (picture === null || lettering === null) {
            throw new Error("there is no picture to draw");
        }

        const canvas = createCanvas({ width: 1, height: 1 });
        const plan = planScene(visibleRect(document, picture.pixels), scene);
        const painted =
            canvas !== null &&
            paintScene(canvas, {
                base: cover(picture.pixels, document.marks, picture.pixels),
                picture: picture.pixels,
                document,
                style: scene,
                ...lettering,
                scale: safeScale(plan, Number(output.scale)),
            });

        if (canvas === null || !painted) {
            throw new Error("the browser gave no canvas");
        }

        return canvas;
    }

    async function handleSave() {
        if (picture === null || busy) {
            return;
        }

        history.settle();
        setWorking("save");
        setExportFailed(false);

        try {
            // Lets the progress message paint before a long synchronous pass.
            await new Promise((resolve) => requestAnimationFrame(resolve));

            const canvas = drawFull();
            const pixels = canvas.getContext("2d")?.getImageData(0, 0, canvas.width, canvas.height);

            releaseCanvas(canvas);

            if (pixels === undefined) {
                throw new Error("the canvas could not be read");
            }

            const image =
                output.format === "jpeg"
                    ? new ImageData(flattenOntoMatte(pixels), pixels.width, pixels.height)
                    : pixels;
            const bytes = await encodePixels(image, output.format, output.quality);
            const filename = buildOutputFilename(picture.name, output.format);

            saveBlob({
                filename,
                blob: new Blob([bytes], { type: RASTER_FORMAT_MIME_TYPES[output.format] }),
            });
            setSavedName(filename);
            toast.success(tToast("saved", { filename }));
        } catch (caught) {
            logEvent("error", "screenshot_editor.export_failed", { error: describeError(caught) });
            setExportFailed(true);
            toast.error(tToast("failed"));
        } finally {
            setWorking(null);
        }
    }

    async function drawPng(): Promise<Blob> {
        const canvas = drawFull();
        const blob = await toPngBlob(canvas);

        releaseCanvas(canvas);

        if (blob === null) {
            throw new Error("the canvas gave no PNG");
        }

        return blob;
    }

    async function handleCopy() {
        if (picture === null || busy) {
            return;
        }

        history.settle();
        setWorking("copy");

        const copied = await copyPng(drawPng());

        setWorking(null);

        if (copied.ok) {
            toast.success(tToast("copied"));
        } else {
            toast.error(tToast(copied.reason === "unsupported" ? "copyUnsupported" : "copyDenied"));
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

        if (working !== null) {
            return { tone: "pending", message: t("statusExporting") };
        }

        if (savedName !== null) {
            return { tone: "success", message: t("statusSaved", { filename: savedName }) };
        }

        if (picture === null) {
            return { tone: "idle", message: t("statusIdle") };
        }

        if (document.marks.length >= MAX_MARKS) {
            return { tone: "warning", message: t("statusFull", { max: MAX_MARKS }) };
        }

        return { tone: "idle", message: t(`hints.${tool}`) };
    })();

    const off = picture === null || busy;
    const lossy = output.format !== "png";

    return (
        <div className="bg-card ring-border/70 flex flex-col gap-4 rounded-xl p-3 ring-1 ring-inset sm:gap-5 sm:p-6">
            <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_22rem]">
                {/* Stays put while the controls scroll past, so each one is tried against it. */}
                <div className="flex min-w-0 flex-col gap-3 lg:sticky lg:top-6">
                    <StepLabel step={1} htmlFor={inputId}>
                        {t("pictureLabel")}
                    </StepLabel>

                    {picture === null || base === null || lettering === null ? (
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
                                role="toolbar"
                                aria-label={t("toolsLabel")}
                                className="bg-muted/40 ring-border/60 flex flex-wrap items-center gap-0.5 rounded-xl p-1 ring-1 ring-inset"
                            >
                                {EDITOR_TOOLS.map((value) => (
                                    <ToolbarIconButton
                                        key={value}
                                        label={tTools(value)}
                                        Icon={TOOL_ICONS[value]}
                                        pressed={tool === value}
                                        disabled={busy}
                                        onClick={() => {
                                            setTool(value);

                                            if (value !== "select") {
                                                setSelectedId(null);
                                            }
                                        }}
                                    />
                                ))}
                                <span
                                    aria-hidden="true"
                                    className="bg-border mx-1 h-5 w-px shrink-0"
                                />
                                <ToolbarIconButton
                                    label={t("undo")}
                                    shortcut="Ctrl+Z"
                                    Icon={IconArrowBackUp}
                                    disabled={busy || history.undo === null}
                                    onClick={() => history.undo?.()}
                                />
                                <ToolbarIconButton
                                    label={t("redo")}
                                    shortcut="Ctrl+Y"
                                    Icon={IconArrowForwardUp}
                                    disabled={busy || history.redo === null}
                                    onClick={() => history.redo?.()}
                                />
                            </div>

                            <EditorStage
                                picture={picture}
                                base={base}
                                document={document}
                                style={scene}
                                tool={tool}
                                family={lettering.family}
                                measure={lettering.measure}
                                selectedId={selectedId}
                                look={look}
                                defaultLabel={t("defaultLabel")}
                                label={t("stageLabel")}
                                previewLabel={t("previewAlt", {
                                    name: picture.name,
                                    count: document.marks.length,
                                })}
                                describedById={statusId}
                                disabled={busy}
                                onSelect={setSelectedId}
                                onDraw={addMark}
                                onPreview={history.preview}
                                onSettle={history.settle}
                                onCancel={history.cancel}
                                onCrop={(crop) => change((current) => ({ ...current, crop }))}
                                onRemove={removeById}
                                onUndo={history.undo}
                                onRedo={history.redo}
                            />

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
                    <StatusStrip id={statusId} tone={status.tone} message={status.message} />
                </div>

                <div className="flex min-w-0 flex-col gap-4">
                    <StepLabel step={2}>{t("markLabel")}</StepLabel>

                    {tool === "crop" ? (
                        <div className="bg-muted/30 ring-border/70 flex flex-col items-start gap-3 rounded-xl p-3 ring-1 ring-inset">
                            <p className="text-muted-foreground text-[0.8125rem] leading-normal">
                                {t("cropHint")}
                            </p>
                            <div className="flex flex-wrap gap-2">
                                <Button
                                    type="button"
                                    size="sm"
                                    disabled={off}
                                    onClick={() => setTool("select")}
                                >
                                    {t("cropDone")}
                                </Button>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={off || document.crop === null}
                                    onClick={() =>
                                        change((current) => ({ ...current, crop: null }))
                                    }
                                >
                                    {t("cropReset")}
                                </Button>
                            </div>
                        </div>
                    ) : (
                        <MarkPanel
                            kind={kind}
                            selected={selected}
                            color={selected?.color ?? look.color}
                            size={selected?.size ?? look.size}
                            focusLabelOf={focusLabelOf}
                            disabled={off}
                            onColor={(color) => patchLook({ color })}
                            onColorDraft={(color) => {
                                setLook((current) => ({ ...current, color }));

                                if (selected !== null) {
                                    history.preview(replaceMark(document, { ...selected, color }));
                                }
                            }}
                            onSize={(size) => patchLook({ size })}
                            onText={(text) => {
                                if (selected?.kind === "text") {
                                    history.preview(replaceMark(document, { ...selected, text }));
                                }
                            }}
                            onSettle={history.settle}
                            onRemove={() => {
                                if (selected !== null) {
                                    removeById(selected.id);
                                }
                            }}
                        />
                    )}

                    <div className="flex min-w-0 flex-col gap-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <h3 id={marksHeadingId} className="text-[0.875rem] font-medium">
                                {t("marksHeading", { count: document.marks.length })}
                            </h3>
                            <div className="flex items-center gap-1.5">
                                {document.marks.length > 0 && (
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        disabled={busy}
                                        onClick={() => {
                                            change((current) => ({ ...current, marks: [] }));
                                            setSelectedId(null);
                                        }}
                                    >
                                        {t("clearMarks")}
                                    </Button>
                                )}
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={off || tool === "crop"}
                                    onClick={() => {
                                        const mark =
                                            picture === null
                                                ? null
                                                : markInMiddle(
                                                      kind,
                                                      { id: "new", ...look },
                                                      picture.pixels,
                                                      visibleRect(document, picture.pixels),
                                                      t("defaultLabel"),
                                                  );

                                        if (mark !== null) {
                                            addMark(mark);
                                        }
                                    }}
                                >
                                    <IconPlus
                                        className="size-3.5"
                                        stroke={1.8}
                                        aria-hidden="true"
                                    />
                                    {t("addMark")}
                                </Button>
                            </div>
                        </div>
                        {document.marks.length === 0 ? (
                            <p className="text-muted-foreground text-[0.75rem] leading-normal">
                                {t("noMarks")}
                            </p>
                        ) : (
                            <ul
                                aria-labelledby={marksHeadingId}
                                className="flex max-h-60 flex-col gap-1.5 overflow-y-auto p-0.5"
                            >
                                {document.marks.map((mark, index) => {
                                    const name = t("markRow", {
                                        index: format.number(index + 1),
                                        kind: tMarks(`kinds.${mark.kind}`),
                                    });
                                    const detail =
                                        mark.kind === "text"
                                            ? mark.text
                                            : mark.kind === "step"
                                              ? String(stepNumber(document.marks, mark.id))
                                              : "";

                                    return (
                                        <li key={mark.id} className="flex items-center gap-1.5">
                                            <button
                                                type="button"
                                                aria-pressed={mark.id === selectedId}
                                                disabled={busy}
                                                onClick={() => {
                                                    setTool("select");
                                                    setSelectedId(mark.id);
                                                }}
                                                className={cn(
                                                    "ring-border/70 hover:bg-muted/50 focus-visible:ring-ring min-w-0 flex-1 truncate rounded-lg px-3 py-2 text-left text-[0.8125rem] ring-1 transition-colors duration-150 ring-inset focus-visible:ring-2 focus-visible:outline-none",
                                                    mark.id === selectedId &&
                                                        "bg-primary/10 ring-primary ring-2",
                                                )}
                                            >
                                                {name}
                                                {detail !== "" && (
                                                    <span className="text-muted-foreground">
                                                        {" · "}
                                                        {detail}
                                                    </span>
                                                )}
                                            </button>
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                size="icon"
                                                disabled={busy}
                                                aria-label={t("markRemove", { name })}
                                                onClick={() => removeById(mark.id)}
                                                className="text-muted-foreground hover:text-destructive shrink-0"
                                            >
                                                <IconTrash
                                                    className="size-4"
                                                    stroke={1.8}
                                                    aria-hidden="true"
                                                />
                                            </Button>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </div>

                    <StepLabel step={3}>{t("sceneLabel")}</StepLabel>
                    <BackdropPanel style={scene} disabled={off} onChange={patchScene} />

                    <OptionSelect<ScreenshotFormat>
                        label={t("formatLabel")}
                        hint={tFormats(`${output.format}Hint`)}
                        value={output.format}
                        values={SCREENSHOT_FORMATS}
                        disabled={busy}
                        items={Object.fromEntries(
                            SCREENSHOT_FORMATS.map((value) => [value, tFormats(value)]),
                        )}
                        onChange={(next) => patchOutput({ format: next })}
                    />

                    <OptionsDisclosure>
                        <div className="flex min-w-0 flex-col gap-4">
                            <div className="flex min-w-0 flex-col gap-1.5">
                                <Label id={scaleLabelId} className="text-muted-foreground text-xs">
                                    {t("scaleLabel")}
                                </Label>
                                <SegmentedControl<ScreenshotScale>
                                    size="sm"
                                    labelId={scaleLabelId}
                                    layoutId="screenshot-scale"
                                    value={output.scale}
                                    onChange={(next) => patchOutput({ scale: next })}
                                    options={SCREENSHOT_SCALES.map((value) => ({
                                        value,
                                        label: `${value}×`,
                                    }))}
                                />
                                <p className="text-muted-foreground text-[0.6875rem] leading-[1.4]">
                                    {t("scaleHint")}
                                </p>
                            </div>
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

                    <div className="grid grid-cols-2 gap-2">
                        <Button
                            type="button"
                            disabled={off}
                            onClick={() => void handleSave()}
                            className="h-10"
                        >
                            {working === "save" ? (
                                <IconLoader2 className="size-4 animate-spin" aria-hidden="true" />
                            ) : (
                                <IconDownload className="size-4" stroke={1.8} aria-hidden="true" />
                            )}
                            {t("download")}
                        </Button>
                        <Button
                            type="button"
                            variant="outline"
                            disabled={off}
                            onClick={() => void handleCopy()}
                            className="h-10"
                        >
                            {working === "copy" ? (
                                <IconLoader2 className="size-4 animate-spin" aria-hidden="true" />
                            ) : (
                                <IconCopy className="size-4" stroke={1.8} aria-hidden="true" />
                            )}
                            {t("copy")}
                        </Button>
                    </div>
                </div>
            </div>
        </div>
    );
}
