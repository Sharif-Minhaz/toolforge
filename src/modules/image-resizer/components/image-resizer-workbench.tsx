"use client";

import {
    IconArrowBackUp,
    IconCheck,
    IconCrop,
    IconDownload,
    IconFileZip,
    IconFlipHorizontal,
    IconFlipVertical,
    IconFocusCentered,
    IconInfoCircle,
    IconLink,
    IconLoader2,
    IconMaximize,
    IconMinus,
    IconPlus,
    IconRefresh,
    IconRotate,
    IconRotateClockwise,
    IconTrash,
    IconUnlink,
    IconX,
} from "@tabler/icons-react";
import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils";
import { describeError, logEvent } from "@/modules/observability/domain/logger";
import { useByteLabel } from "@/modules/tools/components/byte-size";
import { ImageDropzone } from "@/modules/tools/components/image-dropzone";
import { ImageQueueHeader } from "@/modules/tools/components/image-queue";
import { ImageSourceControls } from "@/modules/tools/components/image-source-controls";
import { OptionSelect, OptionSwitch } from "@/modules/tools/components/option-controls";
import { StatusStrip, type StatusTone } from "@/modules/tools/components/status-strip";
import { ToolNotes } from "@/modules/tools/components/tool-notes";
import { OptionsDisclosure, StepLabel } from "@/modules/tools/components/workbench-step";
import { buildZipArchive } from "@/modules/tools/domain/archive";
import { uniqueFilenames } from "@/modules/tools/domain/filenames";
import { saveBlob } from "@/modules/tools/domain/file-saver";
import { decodeToPixels } from "@/modules/tools/domain/image-codec";
import {
    knownPixelSize,
    readImagePixelSize,
    type ImagePixelSize,
} from "@/modules/tools/domain/image-element";
import { isOpaque } from "@/modules/tools/domain/pixels";
import { checkImageFile } from "@/modules/tools/domain/image-file";
import type { PixelSize } from "@/modules/tools/types";

import {
    cropRatio,
    formatRatio,
    parseAspectText,
    ratioForPreset,
    reduceRatio,
} from "../domain/aspect";
import {
    DPI_PRESETS,
    IMAGE_ACCEPT_ATTRIBUTE,
    IMAGE_FILE_LIMITS,
    MAX_FILES,
    MAX_IMAGE_BYTES,
    MAX_OUTPUT_PIXELS,
    MAX_PERCENTAGE,
    MAX_PIXELS,
    MAX_QUALITY,
    MAX_ZOOM,
    MIN_PERCENTAGE,
    MIN_QUALITY,
    MIN_ZOOM,
    DEFAULT_ZOOM,
    ZOOM_STEP,
} from "../domain/constants";
import { applyRatio, batchCrop, centeredCrop, fullCrop, isFullCrop } from "../domain/crop";
import { densityApplies } from "../domain/density";
import { applyEdit, hasHandCrop, replayEdits } from "../domain/edits";
import { buildArchiveFilename, buildOutputFilename } from "../domain/filenames";
import {
    backgroundApplies,
    clampDpi,
    clampPercentage,
    clampQuality,
    clampZoom,
    qualityApplies,
    resolveFormat,
    supportsAlpha,
} from "../domain/options";
import { MAX_ANGLE, MIN_ANGLE, normalizeAngle, rotatedSize } from "../domain/orient";
import { copiesPixels, planRender } from "../domain/plan";
import { findPreset, presetDpi } from "../domain/presets";
import { pixelsToPreviewBlob, renderImage } from "../domain/render";
import { fromPixels, isPhysicalUnit, roundForUnit, toPixels } from "../domain/units";
import {
    ASPECT_PRESETS,
    BACKGROUND_KINDS,
    FIT_MODES,
    LENGTH_UNITS,
    OUTPUT_FORMATS,
    RESIZE_MODES,
    type AspectPreset,
    type BackgroundKind,
    type CropRect,
    type FitMode,
    type FlipAxis,
    type LengthUnit,
    type OutputFormat,
    type PictureEdit,
    type ResizedImage,
    type ResizeFailureReason,
    type ResizeMode,
    type ResizeOptions,
    type ResizeResult,
    type RgbaImage,
} from "../types";
import { BatchRow } from "./batch-row";
import { CropCanvas } from "./crop-canvas";
import { OutputPreview } from "./output-preview";
import { PresetPicker } from "./preset-picker";

/** What the frame and the row draw a picture from. No pixels: an `<img>` is enough. */
type Look = {
    readonly previewUrl: string;
    readonly size: PixelSize;
    /**
     * Scanned once per decode rather than per render: it decides whether the
     * background colour is doing anything, and one translucent pixel in forty
     * megapixels is the difference between a right answer and a wrong one.
     * `null` until the picture has been decoded.
     */
    readonly hasAlpha: boolean | null;
};

/** One applied crop, turn or mirror, and what the picture looked like after it. */
type EditStep = Look & { readonly edit: PictureEdit };

/**
 * One picked file and the hand edits made to it.
 *
 * Only the file, the edits and a compressed preview of each are kept. The
 * pixels are decoded when something needs them, because twenty decoded phone
 * photographs do not fit in a tab.
 */
type BatchItem = {
    readonly id: string;
    readonly file: File;
    /** The file as picked; an edited picture is drawn from its last step. */
    readonly previewUrl: string;
    /** Measured once after the pick; `null` until then, or if it would not decode. */
    readonly dimensions: ImagePixelSize | null;
    readonly hasAlpha: boolean | null;
    /** Applied edits, oldest first. Undo drops the last. */
    readonly steps: readonly EditStep[];
    readonly working: boolean;
    /** Why the last render of this picture failed, cleared when it is tried again. */
    readonly reason: ResizeFailureReason | null;
};

/**
 * The one picture whose pixels are in hand, so a second edit or an export does
 * not decode it again. Good only for the exact `steps` it was made from.
 */
type OpenPixels = {
    readonly id: string;
    readonly steps: readonly EditStep[];
    readonly pixels: RgbaImage;
};

type PixelsResult =
    | { readonly ok: true; readonly pixels: RgbaImage }
    | { readonly ok: false; readonly reason: ResizeFailureReason };

const MODE_LABEL_KEY = {
    dimensions: "modeDimensions",
    percentage: "modePercentage",
    preset: "modePreset",
} as const satisfies Record<ResizeMode, string>;

const UNIT_LABEL_KEY = {
    px: "unitPx",
    in: "unitIn",
    cm: "unitCm",
    mm: "unitMm",
} as const satisfies Record<LengthUnit, string>;

const FIT_LABEL_KEY = {
    contain: "fitContain",
    cover: "fitCover",
    stretch: "fitStretch",
} as const satisfies Record<FitMode, string>;

const FIT_HINT_KEY = {
    contain: "fitHintContain",
    cover: "fitHintCover",
    stretch: "fitHintStretch",
} as const satisfies Record<FitMode, string>;

const BACKGROUND_LABEL_KEY = {
    transparent: "backgroundTransparent",
    color: "backgroundColor",
} as const satisfies Record<BackgroundKind, string>;

const DPI_VALUES = DPI_PRESETS.map(String);

/**
 * A square, icon-only press — the rotate-and-flip row, and the two either side
 * of the zoom slider.
 *
 * Icon-only so five of them fit on a phone under the picture, and so a slider in
 * a 20 rem column keeps room to drag. That puts the whole meaning in the label,
 * which is therefore given twice: as `aria-label` for anyone not looking at it,
 * and as `title` for a pointer hovering a glyph it cannot read. Neither is
 * optional here.
 */
function IconPress({
    label,
    disabled,
    onClick,
    children,
    className,
}: {
    label: string;
    disabled: boolean;
    onClick: () => void;
    children: ReactNode;
    className?: string;
}) {
    return (
        <Button
            variant="outline"
            aria-label={label}
            title={label}
            disabled={disabled}
            onClick={onClick}
            className={cn("size-8 shrink-0 p-0", className)}
        >
            {children}
        </Button>
    );
}

type ImageResizerWorkbenchProps = {
    /** Parsed from the search params on the server, so a shared link opens ready. */
    readonly initialOptions: ResizeOptions;
    /** Whether this deployment can fetch a picture by its address at all. */
    readonly urlImportEnabled: boolean;
};

export function ImageResizerWorkbench({
    initialOptions,
    urlImportEnabled,
}: ImageResizerWorkbenchProps) {
    const t = useTranslations("imageResizer.workbench");
    const tFormats = useTranslations("imageResizer.formats");
    const tErrors = useTranslations("imageResizer.errors");
    const tToast = useTranslations("imageResizer.toast");
    const format = useFormatter();
    const byteLabel = useByteLabel();

    const inputId = useId();
    const hintId = useId();
    const widthId = useId();
    const heightId = useId();
    const percentId = useId();
    const qualityId = useId();
    const colorId = useId();
    const zoomId = useId();
    const ratioTextId = useId();
    const transformId = useId();
    const angleId = useId();
    const angleHintId = useId();
    const queueHeadingId = useId();

    /** The box on the picture in the frame; `null` is the whole of it. */
    const [crop, setCrop] = useState<CropRect | null>(null);
    /**
     * The box the reader last chose *by hand*, and the reference every ratio is
     * derived from.
     *
     * Without it, switching the shape picker derives each shape from the shape
     * the previous switch produced: 1:1 then 4:3 then 1:1 fits a box inside a
     * box inside a box, and the selection ratchets away to nothing. Deriving
     * from here instead means the round trip is exact — the two 1:1 boxes are
     * computed from the same rectangle, so they *are* the same rectangle.
     *
     * It follows a drag, a Select all, a Centre, an applied crop and an undo,
     * because every one of those is the reader saying where the box goes. It
     * deliberately does not follow a ratio switch, which is the whole point.
     * `null` is the whole picture, as it is for `crop`.
     */
    const [cropAnchor, setCropAnchor] = useState<CropRect | null>(null);
    const [aspect, setAspect] = useState<AspectPreset>("free");
    const [customRatio, setCustomRatio] = useState("");
    /**
     * The free-angle field, kept as text so a half-typed `-` or an empty box is
     * a state the reader can be in rather than a zero that appeared under them.
     */
    const [angleText, setAngleText] = useState("");
    const [options, setOptions] = useState<ResizeOptions>(initialOptions);
    const [working, setWorking] = useState(false);
    const [reason, setReason] = useState<ResizeFailureReason | null>(null);
    /**
     * The crop tool is opt-in.
     *
     * A picture arrives as a picture: the frame shows what the settings would
     * produce, and nothing is asking to be dragged. Handles and a scrim over a
     * photograph nobody has decided to cut yet read as a demand rather than an
     * offer — and they cover the thing being previewed.
     */
    const [cropping, setCropping] = useState(false);
    /**
     * Every picked file. Two or more make a batch, which shares every setting;
     * crops, turns and mirrors stay with the picture they were made on.
     */
    const [items, setItems] = useState<readonly BatchItem[]>([]);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [progress, setProgress] = useState({ done: 0, total: 0 });

    // Ids come from a counter rather than `crypto.randomUUID`, so nothing in
    // this component is a per-render source of entropy.
    const nextId = useRef(0);

    /** A cache, never read while rendering. See `OpenPixels`. */
    const openPixels = useRef<OpenPixels | null>(null);

    /**
     * The shape picker as it stood when the crop tool opened. Inside the tool it
     * shapes this one box; outside, in a batch, it cuts every picture — so what
     * was picked for one crop is put back before it can reach the others.
     */
    const shapeBeforeTool = useRef<{ aspect: AspectPreset; customRatio: string } | null>(null);

    // Held outside state because the cleanup must see every URL ever handed
    // out, including ones created after the last render this effect closed over.
    const objectUrls = useRef(new Set<string>());

    useEffect(() => {
        const urls = objectUrls.current;

        return () => {
            for (const url of urls) {
                URL.revokeObjectURL(url);
            }

            urls.clear();
        };
    }, []);

    const batch = items.length > 1;
    /** The picture in the frame, which every hand edit is made to. */
    const selected = items.find((item) => item.id === selectedId) ?? items[0];
    const frame = selected === undefined ? null : lookOf(selected);
    const sourceType = selected?.file.type ?? "";
    const outputFormat = resolveFormat(sourceType, options.format);
    const customShape = parseAspectText(customRatio);
    const handCrop = crop ?? fullCrop(frame?.size ?? { width: 1, height: 1 });
    // Out of the crop tool a batch has no box on screen, only the shared shape.
    const frameCrop =
        batch && !cropping && selected !== undefined && frame !== null
            ? sharedCrop(selected, frame.size)
            : handCrop;
    // Derived during render from pure functions, so the numbers under the
    // controls are never a frame behind the controls themselves.
    const plan = frame === null ? null : planRender(frameCrop, options);
    const output = plan?.canvas ?? { width: 0, height: 0 };
    const ratio = ratioForPreset(aspect, frame?.size ?? { width: 1, height: 1 }, customShape);
    const customInvalid = aspect === "custom" && customRatio.trim() !== "" && ratio === null;
    /**
     * Under `original` one batch can write several formats — a JPEG stays a
     * JPEG and a PNG stays a PNG — so a control stays live while it applies to
     * any picture in the batch, not only to the one in the frame.
     */
    const formats = batch
        ? items.map((item) => resolveFormat(item.file.type, options.format))
        : [outputFormat];
    const densityAvailable = formats.some(densityApplies);
    const qualityLive = formats.some(qualityApplies);
    // A batch is not decoded before a press needs it, so neither its
    // transparency nor every picture's shape is known — and an unknown leaves
    // the control live rather than dead.
    const backgroundLive =
        batch || backgroundApplies(options.fit, outputFormat, frame?.hasAlpha ?? true);
    const fitMatters =
        batch ||
        (plan !== null &&
            (plan.clips ||
                plan.draw.width !== plan.canvas.width ||
                plan.draw.height !== plan.canvas.height));
    const totalBytes = items.reduce((total, item) => total + item.file.size, 0);

    // Cropping to the whole frame would replace the picture with itself, so
    // the button says so by going dead rather than by doing nothing.
    const cropChangesSomething = frame !== null && !isFullCrop(handCrop, frame.size);

    /**
     * What the free-angle field currently means, in four separate states rather
     * than one boolean, because they call for four different sentences.
     *
     * An empty box is not an error — nothing has been asked for yet. A number
     * past a full turn is. `360` is neither: it parses, it is in range, and it
     * would hand back the picture unchanged, so the button goes dead the same
     * way it does for a crop of the whole frame.
     */
    const typedAngle = angleText.trim() === "" ? null : Number(angleText);
    const angleInRange =
        typedAngle !== null &&
        Number.isFinite(typedAngle) &&
        typedAngle >= MIN_ANGLE &&
        typedAngle <= MAX_ANGLE;
    const angleInvalid = typedAngle !== null && !angleInRange;
    const angleTurns = angleInRange && normalizeAngle(typedAngle) !== 0;
    /**
     * A free angle grows the canvas to fit the corners, so a 40 MP picture at
     * 45° asks for 57 MP — past the ceiling the decoder itself enforces.
     * Checked before the press rather than after, because "after" is the tab
     * the reader was working in.
     */
    const angleOutput = angleTurns && frame !== null ? rotatedSize(frame.size, typedAngle) : null;
    const angleTooLarge =
        angleOutput !== null && angleOutput.width * angleOutput.height > MAX_PIXELS;
    /**
     * The settings panel is closed while the crop tool is open.
     *
     * Not tidiness: out of the tool the frame *is* the output, so every control
     * on the right is answered by the picture in front of the reader. Inside it
     * the frame is the source with a box on it, and the same controls would be
     * changing a result nothing on screen is showing — a slider whose effect is
     * invisible until two presses later is worse than a slider that is plainly
     * not available yet.
     *
     * Disabled per control rather than by hiding the panel: the reader can still
     * read what is set, and the note above it says how to get back.
     */
    const settingsLocked = working || cropping;

    /** A box the reader placed: it becomes the crop *and* the new reference. */
    function placeCrop(next: CropRect | null) {
        setCrop(next);
        setCropAnchor(next);
    }

    /**
     * Closes the tool, applied or not. The box goes back to the whole frame, so
     * the preview goes on meaning "the picture as it is", and the shape picker
     * goes back to what it said before — see `shapeBeforeTool`.
     */
    function closeCropTool() {
        setCropping(false);
        placeCrop(null);

        const shape = shapeBeforeTool.current;

        if (shape !== null) {
            setAspect(shape.aspect);
            setCustomRatio(shape.customRatio);
            shapeBeforeTool.current = null;
        }
    }

    /**
     * The cut a picture takes from a batch's shape lock: none at all once
     * somebody has cropped it by hand, because that box is the more specific
     * answer and a second cut would quietly undo it.
     */
    function sharedCrop(item: BatchItem, size: PixelSize): CropRect {
        return hasHandCrop(item.steps.map((step) => step.edit))
            ? fullCrop(size)
            : batchCrop(size, aspect, customShape);
    }

    function patch(next: Partial<ResizeOptions>) {
        setOptions((current) => ({ ...current, ...next }));
    }

    /**
     * Steps the zoom, from the value in state rather than from the last press.
     *
     * Snapped onto the step grid first, so a 137% left behind by a drag walks to
     * 140 and 135 rather than to 142 and 132 — a stepper that inherits an
     * off-grid remainder never lands on a round number again. Snapped *towards*
     * the press, so neither button ever moves more than one step.
     */
    function nudgeZoom(by: number) {
        const grid =
            by > 0
                ? Math.floor(options.zoom / ZOOM_STEP) * ZOOM_STEP
                : Math.ceil(options.zoom / ZOOM_STEP) * ZOOM_STEP;

        patch({ zoom: clampZoom(grid + by) });
    }

    function describeFailure(value: ResizeFailureReason): string {
        switch (value) {
            case "empty_file":
                return tErrors("empty_file");
            case "unsupported_type":
                return tErrors("unsupported_type");
            case "too_large":
                return tErrors("too_large", { limit: byteLabel(MAX_IMAGE_BYTES) });
            case "too_many_files":
                return tErrors("too_many_files", { count: format.number(MAX_FILES) });
            case "too_many_pixels":
                return tErrors("too_many_pixels", {
                    count: format.number(Math.round(MAX_PIXELS / 1_000_000)),
                });
            case "undecodable":
                return tErrors("undecodable");
            case "empty_crop":
                return tErrors("empty_crop");
            case "output_too_large":
                return tErrors("output_too_large", {
                    count: format.number(Math.round(MAX_OUTPUT_PIXELS / 1_000_000)),
                });
            case "encode_failed":
                return tErrors("encode_failed");
        }
    }

    function describeStatus(): { tone: StatusTone; message: string } {
        if (working && progress.total > 0) {
            return {
                tone: "pending",
                message: t("statusBatchWorking", {
                    done: format.number(progress.done + 1),
                    total: format.number(progress.total),
                }),
            };
        }

        if (working) {
            return { tone: "pending", message: t("statusWorking") };
        }

        if (reason !== null) {
            return { tone: "error", message: describeFailure(reason) };
        }

        if (batch) {
            const failed = items.filter((item) => item.reason !== null).length;

            return failed > 0
                ? { tone: "warning", message: t("statusBatchFailed", { count: failed }) }
                : { tone: "idle", message: t("statusBatchReady", { count: items.length }) };
        }

        if (selected === undefined || frame === null) {
            return { tone: "idle", message: t("statusIdle") };
        }

        if (selected.steps.length > 0 && !cropChangesSomething) {
            return {
                tone: "success",
                message: t("statusCropped", {
                    width: format.number(frame.size.width),
                    height: format.number(frame.size.height),
                }),
            };
        }

        return {
            tone: "idle",
            message: t("statusReady", {
                width: format.number(handCrop.width),
                height: format.number(handCrop.height),
            }),
        };
    }

    function releaseUrl(url: string) {
        URL.revokeObjectURL(url);
        objectUrls.current.delete(url);
    }

    /** Lets go of everything held for a picture that is leaving the list. */
    function releaseItem(item: BatchItem) {
        releaseUrl(item.previewUrl);

        for (const step of item.steps) {
            releaseUrl(step.previewUrl);
        }

        if (openPixels.current?.id === item.id) {
            openPixels.current = null;
        }
    }

    /** A row for a picked file, with its own thumbnail URL. */
    function createItem(file: File): BatchItem {
        const previewUrl = URL.createObjectURL(file);

        objectUrls.current.add(previewUrl);

        return {
            id: `item-${(nextId.current += 1)}`,
            file,
            previewUrl,
            dimensions: null,
            hasAlpha: null,
            steps: [],
            working: false,
            reason: null,
        };
    }

    /**
     * Every pick adds to what is loaded, up to `MAX_FILES`.
     *
     * A second picture turns the page into a batch — one set of settings for
     * all of them, and the crop and turn buttons still there for whichever one
     * is in the frame. Start over is what replaces rather than adds.
     */
    function handlePick(picked: readonly File[]) {
        if (working) {
            return;
        }

        const room = Math.max(0, MAX_FILES - items.length);
        const accepted = picked.slice(0, room);

        if (picked.length > accepted.length) {
            toast.error(describeFailure("too_many_files"));
        }

        const added: BatchItem[] = [];
        const refused: ResizeFailureReason[] = [];

        for (const file of accepted) {
            const checked = checkImageFile(file, IMAGE_FILE_LIMITS);

            if (checked.ok) {
                added.push(createItem(file));
            } else {
                refused.push(checked.reason);
            }
        }

        const [onlyRefusal] = refused;

        // A lone file keeps its own sentence, as it always did; a batch is counted.
        if (accepted.length === 1 && onlyRefusal !== undefined) {
            setReason(onlyRefusal);
            toast.error(describeFailure(onlyRefusal));
        } else if (refused.length > 0) {
            toast.error(tToast("rejected", { count: refused.length }));
        }

        const [first] = added;

        if (first === undefined) {
            return;
        }

        setItems([...items, ...added]);
        // What was just picked is what the reader wants to see. Several at once
        // open on the first of them.
        setSelectedId(first.id);
        measure(added);

        if (items.length === 0 && added.length === 1) {
            placeCrop(null);
            void decodeItem(first);

            return;
        }

        // The list moves under the frame as rows join it, so a crop in
        // progress closes the way Cancel does.
        if (cropping) {
            closeCropTool();
        }

        setReason(null);
    }

    /**
     * Reads each new picture's pixel size once, after it is already listed, so
     * the row appears the moment the file is picked and its size follows. A
     * row removed in the meantime is simply not found.
     */
    function measure(added: readonly BatchItem[]) {
        for (const item of added) {
            void readImagePixelSize(item.previewUrl).then((size) => {
                const dimensions = knownPixelSize(size);

                // A decode may have answered first, and it knows better than a
                // measurement that failed.
                if (dimensions !== null) {
                    setItems((current) => replaceItem(current, item.id, { dimensions }));
                }
            });
        }
    }

    /** A picture that will not open is refused outright, as a single pick always was. */
    function refuseItem(item: BatchItem, why: ResizeFailureReason) {
        releaseItem(item);
        setItems((current) => current.filter((candidate) => candidate.id !== item.id));
        setReason(why);
        toast.error(describeFailure(why));
    }

    /**
     * A picture's pixels with its edits applied: the copy in hand if it is still
     * the right one, otherwise the file decoded again and the edits replayed.
     */
    async function pixelsOf(item: BatchItem): Promise<PixelsResult> {
        const open = openPixels.current;

        if (open?.id === item.id && open.steps === item.steps) {
            return { ok: true, pixels: open.pixels };
        }

        const decoded = await decodeToPixels(item.file);

        if (decoded === null) {
            return { ok: false, reason: "undecodable" };
        }

        if (decoded.width * decoded.height > MAX_PIXELS) {
            return { ok: false, reason: "too_many_pixels" };
        }

        return {
            ok: true,
            pixels: replayEdits(
                decoded,
                item.steps.map((step) => step.edit),
            ),
        };
    }

    /**
     * Decodes a picture that is alone on the page — the first one picked, or the
     * one left when a batch is cut back — so a file that will not open is
     * refused now rather than at the export.
     */
    async function decodeItem(item: BatchItem) {
        setWorking(true);
        setReason(null);

        try {
            const opened = await pixelsOf(item);

            if (!opened.ok) {
                refuseItem(item, opened.reason);

                return;
            }

            const { pixels } = opened;

            openPixels.current = { id: item.id, steps: item.steps, pixels };
            setItems((current) =>
                replaceItem(current, item.id, {
                    dimensions: { width: pixels.width, height: pixels.height },
                    hasAlpha: !isOpaque(pixels),
                }),
            );
        } catch (caught) {
            logEvent("error", "image_resizer.decode_threw", { error: describeError(caught) });
            refuseItem(item, "undecodable");
        } finally {
            setWorking(false);
        }
    }

    function handleRemove(id: string) {
        const target = items.find((item) => item.id === id);

        if (target === undefined || working) {
            return;
        }

        const rest = items.filter((item) => item.id !== id);

        releaseItem(target);
        setItems(rest);

        const [only] = rest;

        if (rest.length !== 1 || only === undefined) {
            return;
        }

        // Back to one picture: the box it had from the shared shape becomes its
        // own, so the frame does not change because a neighbour left.
        const look = lookOf(only);

        placeCrop(look === null ? null : sharedCrop(only, look.size));

        if (look === null || look.hasAlpha === null) {
            void decodeItem(only);
        }
    }

    /** Puts a row in the frame. A crop in progress belongs to the picture leaving it. */
    function handleSelect(id: string) {
        if (id === selected?.id) {
            return;
        }

        if (cropping) {
            closeCropTool();
        }

        setSelectedId(id);
    }

    function selectAspect(next: AspectPreset) {
        setAspect(next);

        if (frame === null) {
            return;
        }

        const nextRatio = ratioForPreset(next, frame.size, parseAspectText(customRatio));

        // From the anchor, never from `crop` — see `cropAnchor`.
        setCrop(applyRatio(cropAnchor ?? fullCrop(frame.size), nextRatio, frame.size));
    }

    function selectCustomRatio(text: string) {
        setCustomRatio(text);

        const parsed = parseAspectText(text);

        if (frame !== null && parsed !== null && aspect === "custom") {
            setCrop(
                applyRatio(
                    cropAnchor ?? fullCrop(frame.size),
                    parsed.width / parsed.height,
                    frame.size,
                ),
            );
        }
    }

    /**
     * Typing one side fills in the other while the lock is on.
     *
     * Deliberately **not** debounced: the field the reader is not typing in is
     * controlled by this derivation, and a debounce there reverts keystrokes
     * 300 ms after they land. The arithmetic is two divisions — there is
     * nothing here worth waiting for. See `CLAUDE.md` decision 42.
     */
    function setDimension(side: "width" | "height", raw: string) {
        const parsed = raw.trim() === "" ? null : Number(raw);
        const value = parsed === null || !Number.isFinite(parsed) ? null : parsed;

        // In a batch the linked side is left blank rather than filled in from
        // the picture in the frame: blank is what lets every picture keep its
        // own shape, where a number would force all of them into this one's.
        if (batch && options.lockAspect) {
            patch(
                side === "width" ? { width: value, height: null } : { height: value, width: null },
            );

            return;
        }

        if (!options.lockAspect || value === null || frame === null) {
            patch({ [side]: value });

            return;
        }

        const shape = cropRatio(frameCrop);
        const pixels = toPixels(value, options.unit, options.dpi);
        const otherPixels = side === "width" ? pixels / shape : pixels * shape;
        const other = roundForUnit(
            fromPixels(otherPixels, options.unit, options.dpi),
            options.unit,
        );

        patch(side === "width" ? { width: value, height: other } : { height: value, width: other });
    }

    function selectUnit(next: LengthUnit) {
        // The numbers already typed are re-expressed in the new unit rather
        // than reinterpreted: switching from millimetres to inches must not
        // turn a 45 mm photograph into a 45 inch one.
        if (options.width === null && options.height === null) {
            patch({ unit: next });

            return;
        }

        const convert = (value: number | null) =>
            value === null
                ? null
                : roundForUnit(
                      fromPixels(toPixels(value, options.unit, options.dpi), next, options.dpi),
                      next,
                  );

        patch({ unit: next, width: convert(options.width), height: convert(options.height) });
    }

    function selectPreset(presetId: string) {
        const preset = findPreset(presetId);
        const dpi = preset === null ? null : presetDpi(preset.size);

        patch({
            presetId,
            // A document preset carries the resolution it is defined at, and
            // a reader who picks "Bangladesh passport" means 300 DPI unless
            // they then say otherwise.
            ...(dpi === null ? {} : { dpi }),
            ...(preset?.fit === undefined ? {} : { fit: preset.fit }),
        });
    }

    /**
     * Applies one hand edit to the picture in the frame, reversibly.
     *
     * Cropping, turning and mirroring are one operation from here. Each changes
     * the picture **in place** rather than producing a copy beside it: the frame
     * shows what the reader now has, the box resets to all of it, and the next
     * edit is taken from this one. Which is only safe to offer because the step
     * reverses — the edit joins the picture's own list, and undo drops it.
     *
     * Nothing is encoded for the file here. The preview is a throwaway PNG from
     * the browser's own writer, and the file plus its edits stay the source of
     * truth, so four edits cost four canvas writes rather than four trips
     * through OxiPNG — and the export still runs once, at the quality asked for.
     */
    async function commitEdit(
        edit: PictureEdit,
        event: string,
        describe: (size: PixelSize) => string,
    ) {
        if (selected === undefined || working) {
            return;
        }

        const item = selected;

        setWorking(true);
        setReason(null);

        // Let go of the last picture's pixels before decoding this one's.
        if (openPixels.current?.id !== item.id) {
            openPixels.current = null;
        }

        try {
            const opened = await pixelsOf(item);

            if (!opened.ok) {
                setReason(opened.reason);

                return;
            }

            const pixels = applyEdit(opened.pixels, edit);
            const blob = await pixelsToPreviewBlob(pixels);

            if (blob === null) {
                setReason("encode_failed");

                return;
            }

            const previewUrl = URL.createObjectURL(blob);

            objectUrls.current.add(previewUrl);

            const size = { width: pixels.width, height: pixels.height };
            const steps = [...item.steps, { edit, previewUrl, size, hasAlpha: !isOpaque(pixels) }];

            openPixels.current = { id: item.id, steps, pixels };
            setItems((current) => replaceItem(current, item.id, { steps, reason: null }));
            // The crop tool closes on apply: the frame is now the cropped
            // picture, and leaving a box over it would invite a second cut
            // nobody asked for while hiding the result of the first.
            closeCropTool();
            toast.success(describe(size));
        } catch (caught) {
            logEvent("error", event, { error: describeError(caught) });
            setReason("encode_failed");
        } finally {
            setWorking(false);
        }
    }

    async function handleApplyCrop() {
        if (!cropChangesSomething) {
            return;
        }

        await commitEdit({ kind: "crop", rect: handCrop }, "image_resizer.crop_threw", (size) =>
            tToast("cropped", {
                width: format.number(size.width),
                height: format.number(size.height),
            }),
        );
    }

    /**
     * Names the new size because a quarter turn swaps the sides, and a portrait
     * that has just become a landscape is worth reading rather than inferring
     * from the frame.
     */
    function describeRotated(size: PixelSize): string {
        return tToast("rotated", {
            width: format.number(size.width),
            height: format.number(size.height),
        });
    }

    /** A quarter turn, which like a mirror moves bytes without touching them. */
    async function handleQuarterTurn(turns: number) {
        await commitEdit({ kind: "turn", turns }, "image_resizer.rotate_threw", describeRotated);
    }

    async function handleFlip(axis: FlipAxis) {
        await commitEdit({ kind: "flip", axis }, "image_resizer.flip_threw", () =>
            tToast(axis === "horizontal" ? "flippedHorizontal" : "flippedVertical"),
        );
    }

    /**
     * The free angle, which is the one transform here that is not exact.
     *
     * Refused rather than attempted when the rotated box would pass the
     * decoder's own ceiling: the canvas grows to fit the corners, so an angle
     * near 45° asks for around 1.4 times the pixels it started with.
     */
    async function handleFreeRotate() {
        if (typedAngle === null || !angleTurns) {
            return;
        }

        if (angleTooLarge) {
            setReason("too_many_pixels");
            toast.error(describeFailure("too_many_pixels"));

            return;
        }

        await commitEdit(
            { kind: "rotate", degrees: typedAngle },
            "image_resizer.rotate_threw",
            describeRotated,
        );
    }

    // The latest closure over the crop and the picture, so the listener below
    // can be attached once per crop session rather than on every drag frame.
    const applyLatest = useRef(handleApplyCrop);

    useEffect(() => {
        applyLatest.current = handleApplyCrop;
    });

    /**
     * Enter applies the crop from anywhere on the page while the tool is open.
     *
     * Scoped twice, and both scopes matter. It is only bound **while cropping**,
     * so Enter means nothing on a page that is only previewing. And it stands
     * down for anything editable or pressable — the ratio field, the dimension
     * inputs, a focused button — where Enter already means submit-this, pick-
     * this, or press-this. `defaultPrevented` covers the crop box itself, which
     * handles its own Enter before this ever sees it.
     */
    useEffect(() => {
        if (!cropping) {
            return;
        }

        function handleKeyDown(event: KeyboardEvent) {
            if (event.key !== "Enter" || event.defaultPrevented) {
                return;
            }

            const target = event.target;

            if (
                target instanceof HTMLElement &&
                (target.isContentEditable ||
                    ["INPUT", "TEXTAREA", "SELECT", "BUTTON", "A"].includes(target.tagName))
            ) {
                return;
            }

            event.preventDefault();
            void applyLatest.current();
        }

        window.addEventListener("keydown", handleKeyDown);

        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [cropping]);

    function startCropping() {
        if (frame === null || working) {
            return;
        }

        shapeBeforeTool.current = { aspect, customRatio };
        setCropping(true);
        // Opens on the whole frame under a free crop, or on the largest box of
        // the locked shape — so the first drag adjusts something real rather
        // than starting from a rectangle nobody chose.
        placeCrop(centeredCrop(frame.size, ratio));
    }

    /**
     * One step back for the picture in the frame. Its earlier preview is still
     * held, so this is instant; the pixels are replayed when next needed.
     */
    function handleUndo() {
        const undone = selected?.steps.at(-1);

        if (selected === undefined || undone === undefined || working) {
            return;
        }

        releaseUrl(undone.previewUrl);
        openPixels.current = null;
        setItems(
            replaceItem(items, selected.id, { steps: selected.steps.slice(0, -1), reason: null }),
        );
        placeCrop(null);
        setReason(null);
    }

    /**
     * Encodes the file and hands it to the browser, in one press.
     *
     * No result panel between the two. What is in the frame is what is being
     * exported — the resize is a scale of exactly those pixels, and the line
     * under the button already says the size it will come out at and whether
     * anything will be resampled. A preview of a picture the reader is looking
     * at is a step, not information.
     */
    async function handleExport() {
        if (selected === undefined || working) {
            return;
        }

        const { file } = selected;

        setWorking(true);
        setReason(null);

        try {
            const opened = await pixelsOf(selected);

            if (!opened.ok) {
                setReason(opened.reason);

                return;
            }

            const rendered = await renderImage(opened.pixels, file.type, handCrop, options);

            if (!rendered.ok) {
                setReason(rendered.reason);

                return;
            }

            const filename = buildOutputFilename(
                file.name,
                rendered.image.format,
                rendered.image.size,
            );

            saveBlob({ filename, blob: rendered.image.blob });
            toast.success(tToast("downloaded", { filename }));
        } catch (caught) {
            logEvent("error", "image_resizer.render_threw", { error: describeError(caught) });
            setReason("encode_failed");
        } finally {
            setWorking(false);
        }
    }

    /**
     * One picture of a batch, decoded, edited, rendered and let go again — so a
     * batch never holds more than the open picture and the one being written.
     */
    async function renderItem(item: BatchItem): Promise<ResizeResult> {
        const opened = await pixelsOf(item);

        if (!opened.ok) {
            return opened;
        }

        const { pixels } = opened;
        const size = { width: pixels.width, height: pixels.height };

        return renderImage(pixels, item.file.type, sharedCrop(item, size), options);
    }

    /**
     * Renders one row, marking it while it runs and recording why if it fails.
     * Caught per row rather than per run: one picture the decoder chokes on
     * should not abandon the nineteen behind it.
     */
    async function renderRow(item: BatchItem): Promise<ResizedImage | null> {
        setItems((current) => replaceItem(current, item.id, { working: true, reason: null }));

        const outcome = await renderItem(item).catch((caught: unknown) => {
            logEvent("error", "image_resizer.batch_render_threw", {
                error: describeError(caught),
            });

            return { ok: false, reason: "encode_failed" } as const;
        });

        if (!outcome.ok) {
            logEvent("warn", "image_resizer.batch_render_failed", { reason: outcome.reason });
        }

        setItems((current) =>
            replaceItem(current, item.id, {
                working: false,
                reason: outcome.ok ? null : outcome.reason,
            }),
        );

        return outcome.ok ? outcome.image : null;
    }

    /** One row's own download, under whatever the panel says right now. */
    async function handleDownloadOne(item: BatchItem) {
        if (working) {
            return;
        }

        setWorking(true);
        setReason(null);

        try {
            // `null` is a failure the row itself already shows.
            const image = await renderRow(item);

            if (image === null) {
                return;
            }

            const filename = buildOutputFilename(item.file.name, image.format, image.size);

            saveBlob({ filename, blob: image.blob });
            toast.success(tToast("downloaded", { filename }));
        } catch (caught) {
            logEvent("error", "image_resizer.download_failed", { error: describeError(caught) });
            toast.error(tToast("downloadFailed"));
        } finally {
            setWorking(false);
        }
    }

    /**
     * Every picture, one after another, into one ZIP.
     *
     * Each result is read into bytes as soon as it exists and its blob let go,
     * so the tab holds one copy of every finished file rather than two. A
     * picture that fails is left out of the archive and says why in its row.
     */
    async function handleDownloadAll() {
        if (working) {
            return;
        }

        setWorking(true);
        setReason(null);

        try {
            const finished: { name: string; bytes: Uint8Array<ArrayBuffer> }[] = [];

            for (const [index, item] of items.entries()) {
                setProgress({ done: index, total: items.length });

                const image = await renderRow(item);

                if (image !== null) {
                    finished.push({
                        name: buildOutputFilename(item.file.name, image.format, image.size),
                        bytes: new Uint8Array(await image.blob.arrayBuffer()),
                    });
                }
            }

            if (finished.length === 0) {
                return;
            }

            const names = uniqueFilenames(finished.map((entry) => entry.name));
            const stamp = new Date();
            const filename = buildArchiveFilename(stamp);
            const archive = buildZipArchive(
                finished.map((entry, index) => ({ name: names[index], bytes: entry.bytes })),
                stamp,
            );

            saveBlob({ filename, blob: new Blob([archive], { type: "application/zip" }) });
            toast.success(tToast("downloaded", { filename }));
        } catch (caught) {
            logEvent("error", "image_resizer.archive_failed", { error: describeError(caught) });
            toast.error(tToast("archiveFailed"));
        } finally {
            setWorking(false);
            setProgress({ done: 0, total: 0 });
        }
    }

    function handleReset() {
        for (const item of items) {
            releaseItem(item);
        }

        setItems([]);
        setSelectedId(null);
        closeCropTool();
        setReason(null);
    }

    const status = describeStatus();

    return (
        // `overflow-visible` overrides the vendor Card's own `overflow-hidden`,
        // and it is the whole reason the sticky column works: an ancestor whose
        // overflow is not `visible` becomes the sticky element's scroll
        // container, and a card that never scrolls gives `position: sticky`
        // nothing to slide against.
        <Card className="overflow-visible [--card-spacing:--spacing(3)] sm:[--card-spacing:--spacing(6)]">
            <CardContent className="flex min-w-0 flex-col gap-4 sm:gap-5">
                <div className="flex min-w-0 flex-col gap-2">
                    <StepLabel step={1} htmlFor={inputId}>
                        {items.length > 0 ? t("dropMoreTitle") : t("dropTitle")}
                    </StepLabel>
                    <ImageDropzone
                        inputId={inputId}
                        describedById={hintId}
                        multiple
                        compact={items.length > 0}
                        accept={IMAGE_ACCEPT_ATTRIBUTE}
                        disabled={working}
                        title={null}
                        hint={t("dropHint", {
                            limit: byteLabel(MAX_IMAGE_BYTES),
                            count: format.number(MAX_FILES),
                        })}
                        onFiles={handlePick}
                    />

                    <ImageSourceControls
                        onFiles={handlePick}
                        disabled={working}
                        urlImportEnabled={urlImportEnabled}
                    />

                    <StatusStrip id={hintId} tone={status.tone} message={status.message} />
                </div>

                {batch && (
                    <section
                        aria-labelledby={queueHeadingId}
                        className="flex min-w-0 flex-col gap-2.5"
                    >
                        <ImageQueueHeader
                            id={queueHeadingId}
                            count={items.length}
                            totalBytes={totalBytes}
                        />

                        {/*
                         * Capped and scrolled: the frame and the settings are
                         * what this page is for, and twenty rows above them
                         * would push both below the fold.
                         */}
                        <ul className="flex max-h-80 min-w-0 flex-col gap-2 overflow-y-auto">
                            {items.map((item) => {
                                const look = lookOf(item);

                                return (
                                    <BatchRow
                                        key={item.id}
                                        name={item.file.name}
                                        bytes={item.file.size}
                                        type={item.file.type}
                                        dimensions={look?.size ?? null}
                                        previewUrl={look?.previewUrl ?? item.previewUrl}
                                        selected={item.id === selected?.id}
                                        working={item.working}
                                        failure={
                                            item.reason === null
                                                ? null
                                                : describeFailure(item.reason)
                                        }
                                        // A row's download would leave out a
                                        // box still being placed.
                                        busy={working || cropping}
                                        onSelect={() => handleSelect(item.id)}
                                        onDownload={() => void handleDownloadOne(item)}
                                        onRemove={() => handleRemove(item.id)}
                                    />
                                );
                            })}
                        </ul>
                    </section>
                )}

                {(frame !== null || batch) && (
                    <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
                        {/*
                         * Sticky, and `self-start` is what makes that work: a
                         * grid item stretches to the row's height by default,
                         * which leaves nothing for `position: sticky` to slide
                         * against. The settings column is much the taller of the
                         * two, so without this the picture scrolls away from the
                         * controls that change it.
                         */}
                        <div className="flex min-w-0 flex-col gap-3 self-start lg:sticky lg:top-6">
                            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                                <span className="text-[0.8125rem] leading-[1.3] font-medium">
                                    {cropping ? t("cropTitle") : t("previewTitle")}
                                </span>
                                <span className="text-muted-foreground font-mono text-[0.75rem] tabular-nums">
                                    {cropping
                                        ? t("cropReadout", {
                                              width: format.number(handCrop.width),
                                              height: format.number(handCrop.height),
                                              x: format.number(handCrop.x),
                                              y: format.number(handCrop.y),
                                          })
                                        : t("outputReadout", {
                                              width: format.number(output.width),
                                              height: format.number(output.height),
                                          })}
                                </span>
                            </div>
                            {cropping && frame !== null ? (
                                <CropCanvas
                                    previewUrl={frame.previewUrl}
                                    alt={t("previewAlt")}
                                    source={frame.size}
                                    crop={handCrop}
                                    ratio={ratio}
                                    disabled={working}
                                    onChange={placeCrop}
                                    onCommit={() => void handleApplyCrop()}
                                />
                            ) : (
                                plan !== null &&
                                frame !== null && (
                                    <OutputPreview
                                        previewUrl={frame.previewUrl}
                                        alt={t("resultAlt")}
                                        source={frame.size}
                                        plan={plan}
                                    />
                                )
                            )}

                            {cropping && frame !== null && (
                                <>
                                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                                        <Button
                                            variant="outline"
                                            disabled={working}
                                            onClick={() => placeCrop(fullCrop(frame.size))}
                                            className="h-8 px-3 text-[0.8125rem]"
                                        >
                                            <IconMaximize
                                                className="size-4"
                                                stroke={1.8}
                                                aria-hidden="true"
                                            />
                                            {t("cropReset")}
                                        </Button>

                                        <Button
                                            variant="outline"
                                            disabled={working}
                                            onClick={() =>
                                                placeCrop(centeredCrop(frame.size, ratio))
                                            }
                                            className="h-8 px-3 text-[0.8125rem]"
                                        >
                                            <IconFocusCentered
                                                className="size-4"
                                                stroke={1.8}
                                                aria-hidden="true"
                                            />
                                            {t("cropCentre")}
                                        </Button>

                                        <span className="text-muted-foreground ml-auto text-[0.75rem] tabular-nums">
                                            {t("cropRatioReadout", {
                                                ratio: formatRatio(
                                                    reduceRatio(handCrop.width, handCrop.height),
                                                ),
                                            })}
                                        </span>
                                    </div>
                                </>
                            )}

                            {/*
                             * Beside the picture rather than in the settings
                             * column, and hidden while cropping. A turn is an
                             * edit to the picture in the frame, like a crop and
                             * unlike a setting — and doing it under an open crop
                             * box would move the box out from under the reader's
                             * pointer mid-drag. In a batch it edits the picture
                             * in the frame and no other.
                             */}
                            {!cropping && frame !== null && (
                                <div className="flex min-w-0 flex-col gap-1.5">
                                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                                        <span
                                            id={transformId}
                                            className="text-muted-foreground mr-0.5 text-xs leading-[1.3]"
                                        >
                                            {t("transformLabel")}
                                        </span>

                                        <div
                                            role="group"
                                            aria-labelledby={transformId}
                                            className="flex shrink-0 items-center gap-1.5"
                                        >
                                            <IconPress
                                                label={t("rotateLeft")}
                                                disabled={working}
                                                onClick={() => void handleQuarterTurn(3)}
                                            >
                                                <IconRotate
                                                    className="size-4"
                                                    stroke={1.8}
                                                    aria-hidden="true"
                                                />
                                            </IconPress>

                                            <IconPress
                                                label={t("rotateRight")}
                                                disabled={working}
                                                onClick={() => void handleQuarterTurn(1)}
                                            >
                                                <IconRotateClockwise
                                                    className="size-4"
                                                    stroke={1.8}
                                                    aria-hidden="true"
                                                />
                                            </IconPress>

                                            {/*
                                             * Spelt out rather than drawn. Two
                                             * curved arrows are already the two
                                             * buttons beside it, and a third
                                             * that means "both ways at once" is
                                             * a glyph nobody reads correctly.
                                             */}
                                            <Button
                                                variant="outline"
                                                aria-label={t("rotateHalf")}
                                                title={t("rotateHalf")}
                                                disabled={working}
                                                onClick={() => void handleQuarterTurn(2)}
                                                className="h-8 shrink-0 px-2 font-mono text-[0.6875rem] tabular-nums"
                                            >
                                                {t("rotateHalfShort")}
                                            </Button>

                                            <span
                                                aria-hidden="true"
                                                className="bg-border/70 mx-0.5 h-5 w-px shrink-0"
                                            />

                                            <IconPress
                                                label={t("flipHorizontal")}
                                                disabled={working}
                                                onClick={() => void handleFlip("horizontal")}
                                            >
                                                <IconFlipHorizontal
                                                    className="size-4"
                                                    stroke={1.8}
                                                    aria-hidden="true"
                                                />
                                            </IconPress>

                                            <IconPress
                                                label={t("flipVertical")}
                                                disabled={working}
                                                onClick={() => void handleFlip("vertical")}
                                            >
                                                <IconFlipVertical
                                                    className="size-4"
                                                    stroke={1.8}
                                                    aria-hidden="true"
                                                />
                                            </IconPress>
                                        </div>

                                        <div className="flex min-w-0 items-center gap-1.5 sm:ml-auto">
                                            <Label htmlFor={angleId} className="sr-only">
                                                {t("angleLabel")}
                                            </Label>
                                            <Input
                                                id={angleId}
                                                type="number"
                                                inputMode="numeric"
                                                min={MIN_ANGLE}
                                                max={MAX_ANGLE}
                                                value={angleText}
                                                placeholder={t("anglePlaceholder")}
                                                disabled={working}
                                                aria-invalid={angleInvalid ? true : undefined}
                                                // The line below, which is where
                                                // the refusal is rendered — not
                                                // the group heading, which
                                                // describes the row rather than
                                                // this field.
                                                aria-describedby={angleHintId}
                                                onChange={(event) =>
                                                    setAngleText(event.target.value)
                                                }
                                                className="h-8 w-20 min-w-0 font-mono text-[0.8125rem] tabular-nums"
                                            />
                                            {/*
                                             * A press rather than a live
                                             * derivation: a free angle is a full
                                             * resample of every pixel, and doing
                                             * one per keystroke would run four
                                             * of them on the way to `45`.
                                             */}
                                            <Button
                                                variant="outline"
                                                disabled={working || !angleTurns || angleTooLarge}
                                                onClick={() => void handleFreeRotate()}
                                                className="h-8 shrink-0 px-2.5 text-[0.8125rem]"
                                            >
                                                <IconRefresh
                                                    className="size-4"
                                                    stroke={1.8}
                                                    aria-hidden="true"
                                                />
                                                {t("angleApply")}
                                            </Button>
                                        </div>
                                    </div>

                                    <p
                                        id={angleHintId}
                                        className={cn(
                                            "text-[0.6875rem] leading-[1.4]",
                                            angleInvalid || angleTooLarge
                                                ? "text-destructive"
                                                : "text-muted-foreground",
                                        )}
                                    >
                                        {angleInvalid
                                            ? t("angleInvalid", {
                                                  min: format.number(MIN_ANGLE),
                                                  max: format.number(MAX_ANGLE),
                                              })
                                            : angleTooLarge
                                              ? t("angleTooLarge", {
                                                    count: format.number(
                                                        Math.round(MAX_PIXELS / 1_000_000),
                                                    ),
                                                })
                                              : angleOutput !== null
                                                ? t("angleHint", {
                                                      width: format.number(angleOutput.width),
                                                      height: format.number(angleOutput.height),
                                                  })
                                                : t("transformHint")}
                                    </p>
                                </div>
                            )}

                            {/*
                             * Directly under the picture rather than under the
                             * whole grid. The settings column is twice as tall,
                             * so a shared row at the bottom left the buttons
                             * marooned below a column of empty space — and the
                             * two presses a reader makes most are the two that
                             * were furthest from what they were looking at.
                             */}
                            <div className="flex min-w-0 flex-wrap items-center gap-2">
                                {cropping ? (
                                    <>
                                        <Button
                                            onClick={() => void handleApplyCrop()}
                                            disabled={working || !cropChangesSomething}
                                            className="h-9 px-3.5"
                                        >
                                            {working ? (
                                                <IconLoader2
                                                    className="size-4 animate-spin"
                                                    aria-hidden="true"
                                                />
                                            ) : (
                                                <IconCheck
                                                    className="size-4"
                                                    stroke={1.9}
                                                    aria-hidden="true"
                                                />
                                            )}
                                            {t("applyCrop")}
                                        </Button>

                                        <Button
                                            variant="outline"
                                            onClick={closeCropTool}
                                            disabled={working}
                                            className="h-9 px-3.5"
                                        >
                                            <IconX
                                                className="size-4"
                                                stroke={1.8}
                                                aria-hidden="true"
                                            />
                                            {t("cropCancel")}
                                        </Button>
                                    </>
                                ) : (
                                    <>
                                        <Button
                                            variant="outline"
                                            onClick={startCropping}
                                            disabled={working || frame === null}
                                            className="h-9 px-3.5"
                                        >
                                            <IconCrop
                                                className="size-4"
                                                stroke={1.9}
                                                aria-hidden="true"
                                            />
                                            {t("cropStart")}
                                        </Button>

                                        <Button
                                            variant="outline"
                                            onClick={handleUndo}
                                            disabled={
                                                working || (selected?.steps.length ?? 0) === 0
                                            }
                                            className="h-9 px-3.5"
                                        >
                                            <IconArrowBackUp
                                                className="size-4"
                                                stroke={1.8}
                                                aria-hidden="true"
                                            />
                                            {t("undo")}
                                        </Button>

                                        {/* The one filled press: it is what
                                            writes the result. */}
                                        {batch ? (
                                            <Button
                                                onClick={() => void handleDownloadAll()}
                                                disabled={working}
                                                className="h-9 px-3.5"
                                            >
                                                {working ? (
                                                    <IconLoader2
                                                        className="size-4 animate-spin"
                                                        aria-hidden="true"
                                                    />
                                                ) : (
                                                    <IconFileZip
                                                        className="size-4"
                                                        stroke={1.8}
                                                        aria-hidden="true"
                                                    />
                                                )}
                                                {working && progress.total > 0
                                                    ? t("downloadingAll", {
                                                          done: format.number(progress.done + 1),
                                                          total: format.number(progress.total),
                                                      })
                                                    : t("downloadAll")}
                                            </Button>
                                        ) : (
                                            <Button
                                                onClick={() => void handleExport()}
                                                disabled={working}
                                                className="h-9 px-3.5"
                                            >
                                                {working ? (
                                                    <IconLoader2
                                                        className="size-4 animate-spin"
                                                        aria-hidden="true"
                                                    />
                                                ) : (
                                                    <IconDownload
                                                        className="size-4"
                                                        stroke={1.8}
                                                        aria-hidden="true"
                                                    />
                                                )}
                                                {working ? t("exporting") : t("export")}
                                            </Button>
                                        )}

                                        <Button
                                            variant="ghost"
                                            onClick={handleReset}
                                            disabled={working}
                                            className="h-9 px-3"
                                        >
                                            <IconTrash
                                                className="size-4"
                                                stroke={1.8}
                                                aria-hidden="true"
                                            />
                                            {t("reset")}
                                        </Button>
                                    </>
                                )}
                            </div>

                            {/*
                             * Predictive rather than retrospective. There is no
                             * result panel to report what happened, so the line
                             * that used to sit under one says what the next
                             * press will do instead.
                             */}
                            {plan !== null && (
                                <p className="text-muted-foreground max-w-[68ch] text-[0.6875rem] leading-normal">
                                    {t(batch ? "batchSummary" : "exportSummary", {
                                        width: format.number(output.width),
                                        height: format.number(output.height),
                                        format: tFormats(outputFormat),
                                    })}{" "}
                                    {copiesPixels(plan) ? t("outputCopied") : t("outputResampled")}
                                </p>
                            )}

                            {/*
                             * In a batch, which presses reach every picture and
                             * which reach only the one in the frame.
                             */}
                            <p className="text-muted-foreground max-w-[68ch] text-[0.6875rem] leading-normal">
                                {cropping
                                    ? t("cropHint")
                                    : batch
                                      ? t("batchHint")
                                      : t("previewHint")}
                            </p>
                        </div>

                        <div className="flex min-w-0 flex-col gap-4">
                            {/*
                             * Says why, beside the controls it is talking about.
                             * A panel that has quietly gone dead is a bug report;
                             * one that says what will bring it back is a step.
                             */}
                            {cropping && (
                                <p
                                    role="status"
                                    className="bg-card/60 ring-border/70 text-muted-foreground rounded-xl px-3 py-2 text-[0.75rem] leading-[1.4] ring-1 ring-inset"
                                >
                                    {t("settingsLockedHint")}
                                </p>
                            )}

                            {/*
                             * The shape lock and its custom field stay live
                             * while cropping — they sit in this column but they
                             * are crop controls, and locking them would mean
                             * cancelling the crop to choose a ratio and starting
                             * the drag again.
                             */}
                            <OptionSelect<AspectPreset>
                                label={t("ratioLabel")}
                                hint={batch && !cropping ? t("ratioHintBatch") : t("ratioHint")}
                                value={aspect}
                                values={ASPECT_PRESETS}
                                disabled={working}
                                items={Object.fromEntries(
                                    ASPECT_PRESETS.map((value) => [
                                        value,
                                        value === "free"
                                            ? t("ratioFree")
                                            : value === "original"
                                              ? t("ratioOriginal")
                                              : value === "custom"
                                                ? t("ratioCustom")
                                                : value,
                                    ]),
                                )}
                                onChange={selectAspect}
                            />

                            {aspect === "custom" && (
                                <div className="flex min-w-0 flex-col gap-1.5">
                                    <Label
                                        htmlFor={ratioTextId}
                                        className="text-muted-foreground text-xs"
                                    >
                                        <span className="leading-[1.3]">
                                            {t("customRatioLabel")}
                                        </span>
                                    </Label>
                                    <Input
                                        id={ratioTextId}
                                        value={customRatio}
                                        // A short identity field: refusing the
                                        // keystroke past a ratio's length costs
                                        // nothing. See input-limits.md.
                                        maxLength={16}
                                        placeholder={t("customRatioPlaceholder")}
                                        disabled={working}
                                        aria-invalid={customInvalid ? true : undefined}
                                        onChange={(event) => selectCustomRatio(event.target.value)}
                                        className="h-9 font-mono text-[0.8125rem]"
                                    />
                                    <p
                                        className={cn(
                                            "text-[0.6875rem] leading-[1.4]",
                                            customInvalid
                                                ? "text-destructive"
                                                : "text-muted-foreground",
                                        )}
                                    >
                                        {customInvalid
                                            ? t("customRatioInvalid")
                                            : t("customRatioHint")}
                                    </p>
                                </div>
                            )}

                            <div className="flex min-w-0 flex-col gap-1.5">
                                <span className="text-muted-foreground text-xs leading-[1.3]">
                                    {t("modeLabel")}
                                </span>
                                <div
                                    role="group"
                                    aria-label={t("modeLabel")}
                                    className="bg-muted/50 ring-border/70 flex min-w-0 gap-1 rounded-lg p-1 ring-1 ring-inset"
                                >
                                    {RESIZE_MODES.map((value) => (
                                        <button
                                            key={value}
                                            type="button"
                                            disabled={settingsLocked}
                                            aria-pressed={options.mode === value}
                                            onClick={() => patch({ mode: value })}
                                            className={cn(
                                                "focus-visible:ring-ring min-w-0 flex-1 truncate rounded-md px-2 py-1.5 text-[0.75rem] leading-[1.3] transition-colors focus-visible:ring-2 focus-visible:outline-none",
                                                options.mode === value
                                                    ? "bg-card text-foreground shadow-sm"
                                                    : "text-muted-foreground hover:text-foreground",
                                            )}
                                        >
                                            {t(MODE_LABEL_KEY[value])}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {options.mode === "dimensions" && (
                                <>
                                    <div className="flex min-w-0 items-end gap-2">
                                        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                                            <Label
                                                htmlFor={widthId}
                                                className="text-muted-foreground text-xs"
                                            >
                                                <span className="leading-[1.3]">
                                                    {t("widthLabel")}
                                                </span>
                                            </Label>
                                            <Input
                                                id={widthId}
                                                type="number"
                                                inputMode="decimal"
                                                min={0}
                                                value={options.width ?? ""}
                                                placeholder={t("widthPlaceholder")}
                                                disabled={settingsLocked}
                                                onChange={(event) =>
                                                    setDimension("width", event.target.value)
                                                }
                                                className="h-9 min-w-0 font-mono text-[0.8125rem] tabular-nums"
                                            />
                                        </div>

                                        {/*
                                         * Between the two fields rather than a
                                         * switch below them, because what it
                                         * locks is the pair: an unbroken chain
                                         * beside a number is the one place a
                                         * reader looks to ask why the other
                                         * number moved on its own.
                                         */}
                                        <button
                                            type="button"
                                            aria-pressed={options.lockAspect}
                                            aria-label={
                                                options.lockAspect
                                                    ? t("lockAspectOn")
                                                    : t("lockAspectOff")
                                            }
                                            title={
                                                options.lockAspect
                                                    ? t("lockAspectOn")
                                                    : t("lockAspectOff")
                                            }
                                            disabled={settingsLocked}
                                            onClick={() =>
                                                patch({ lockAspect: !options.lockAspect })
                                            }
                                            className={cn(
                                                "focus-visible:ring-ring mb-0.5 grid size-8 shrink-0 place-items-center rounded-lg ring-1 transition-colors duration-200 ring-inset focus-visible:ring-2 focus-visible:outline-none disabled:opacity-55",
                                                options.lockAspect
                                                    ? "text-primary bg-[color-mix(in_oklch,var(--primary)_12%,transparent)] ring-[color-mix(in_oklch,var(--primary)_35%,transparent)]"
                                                    : "text-muted-foreground ring-border/70 hover:text-foreground",
                                            )}
                                        >
                                            {options.lockAspect ? (
                                                <IconLink
                                                    className="size-4"
                                                    stroke={1.9}
                                                    aria-hidden="true"
                                                />
                                            ) : (
                                                <IconUnlink
                                                    className="size-4"
                                                    stroke={1.9}
                                                    aria-hidden="true"
                                                />
                                            )}
                                        </button>

                                        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                                            <Label
                                                htmlFor={heightId}
                                                className="text-muted-foreground text-xs"
                                            >
                                                <span className="leading-[1.3]">
                                                    {t("heightLabel")}
                                                </span>
                                            </Label>
                                            <Input
                                                id={heightId}
                                                type="number"
                                                inputMode="decimal"
                                                min={0}
                                                value={options.height ?? ""}
                                                placeholder={t("heightPlaceholder")}
                                                disabled={settingsLocked}
                                                onChange={(event) =>
                                                    setDimension("height", event.target.value)
                                                }
                                                className="h-9 min-w-0 font-mono text-[0.8125rem] tabular-nums"
                                            />
                                        </div>
                                    </div>

                                    <p className="text-muted-foreground -mt-2 text-[0.6875rem] leading-[1.4]">
                                        {!options.lockAspect
                                            ? t("lockAspectHintOff")
                                            : batch
                                              ? t("lockAspectHintBatch")
                                              : t("lockAspectHintOn")}
                                    </p>

                                    <OptionSelect<LengthUnit>
                                        label={t("unitLabel")}
                                        hint={t("dimensionsHint")}
                                        value={options.unit}
                                        values={LENGTH_UNITS}
                                        disabled={settingsLocked}
                                        items={Object.fromEntries(
                                            LENGTH_UNITS.map((value) => [
                                                value,
                                                t(UNIT_LABEL_KEY[value]),
                                            ]),
                                        )}
                                        onChange={selectUnit}
                                    />
                                </>
                            )}

                            {options.mode === "percentage" && (
                                <div className="flex min-w-0 flex-col gap-1.5">
                                    <span
                                        id={percentId}
                                        className="text-muted-foreground text-xs leading-[1.3]"
                                    >
                                        {t("percentageLabel")}
                                    </span>
                                    <div className="flex min-w-0 items-center gap-3">
                                        <Slider
                                            aria-labelledby={percentId}
                                            value={options.percentage}
                                            min={MIN_PERCENTAGE}
                                            max={MAX_PERCENTAGE}
                                            disabled={settingsLocked}
                                            onValueChange={(next) =>
                                                patch({
                                                    percentage: clampPercentage(
                                                        Array.isArray(next)
                                                            ? (next[0] ?? options.percentage)
                                                            : next,
                                                    ),
                                                })
                                            }
                                            className="min-w-0 flex-1"
                                        />
                                        <span className="w-11 shrink-0 text-right font-mono text-sm tabular-nums">
                                            {options.percentage}%
                                        </span>
                                    </div>
                                    <p className="text-muted-foreground text-[0.6875rem] leading-[1.4]">
                                        {t("percentageHint", {
                                            value: format.number(options.percentage),
                                            width: format.number(output.width),
                                            height: format.number(output.height),
                                        })}
                                    </p>
                                </div>
                            )}

                            {options.mode === "preset" && (
                                <PresetPicker
                                    presetId={options.presetId}
                                    dpi={options.dpi}
                                    disabled={settingsLocked}
                                    onChange={selectPreset}
                                />
                            )}

                            {(isPhysicalUnit(options.unit) ||
                                options.mode === "preset" ||
                                options.embedDensity) && (
                                <OptionSelect<string>
                                    label={t("dpiLabel")}
                                    hint={
                                        isPhysicalUnit(options.unit) || options.mode === "preset"
                                            ? t("dpiHint", {
                                                  width: format.number(
                                                      toPixels(45, "mm", options.dpi),
                                                  ),
                                                  height: format.number(
                                                      toPixels(55, "mm", options.dpi),
                                                  ),
                                              })
                                            : t("dpiHintScreen")
                                    }
                                    value={String(options.dpi)}
                                    values={
                                        DPI_VALUES.includes(String(options.dpi))
                                            ? DPI_VALUES
                                            : [...DPI_VALUES, String(options.dpi)]
                                    }
                                    disabled={settingsLocked}
                                    items={Object.fromEntries(
                                        [...DPI_VALUES, String(options.dpi)].map((value) => [
                                            value,
                                            `${value} ${t("dpiUnit")}`,
                                        ]),
                                    )}
                                    onChange={(next) => patch({ dpi: clampDpi(Number(next)) })}
                                />
                            )}

                            <OptionSelect<OutputFormat>
                                label={t("formatLabel")}
                                hint={tFormats(`${options.format}Hint`)}
                                value={options.format}
                                values={OUTPUT_FORMATS}
                                disabled={settingsLocked}
                                items={Object.fromEntries(
                                    OUTPUT_FORMATS.map((value) => [value, tFormats(value)]),
                                )}
                                onChange={(next) => patch({ format: next })}
                            />

                            {/* The finer questions — how the shapes meet, the fill,
                                the encoder — wait behind a fold: the defaults give a
                                sound first result. */}
                            <OptionsDisclosure>
                                <div className="flex min-w-0 flex-col gap-4">
                                    <OptionSelect<FitMode>
                                        label={t("fitLabel")}
                                        hint={
                                            fitMatters
                                                ? t(FIT_HINT_KEY[options.fit])
                                                : t("fitHintExact")
                                        }
                                        value={options.fit}
                                        values={FIT_MODES}
                                        disabled={settingsLocked || !fitMatters}
                                        items={Object.fromEntries(
                                            FIT_MODES.map((value) => [
                                                value,
                                                t(FIT_LABEL_KEY[value]),
                                            ]),
                                        )}
                                        onChange={(next) => patch({ fit: next })}
                                    />

                                    {/*
                                     * Under the fit picker, because it is the same
                                     * question one step finer: `fit` decides how the
                                     * picture meets the frame, and this decides how far
                                     * past that it is pushed. Above 100% the overflow is
                                     * cut, which is the whole point — a freely rotated
                                     * photograph has transparent corners, and zooming
                                     * until they leave the frame is how they go away.
                                     */}
                                    <div className="flex min-w-0 flex-col gap-1.5">
                                        <div className="flex min-w-0 items-center justify-between gap-2">
                                            <span
                                                id={zoomId}
                                                className="text-muted-foreground text-xs leading-[1.3]"
                                            >
                                                {t("zoomLabel")}
                                            </span>
                                            {options.zoom !== DEFAULT_ZOOM && (
                                                <button
                                                    type="button"
                                                    disabled={settingsLocked}
                                                    onClick={() => patch({ zoom: DEFAULT_ZOOM })}
                                                    className="text-muted-foreground hover:text-foreground focus-visible:ring-ring rounded-md text-[0.6875rem] underline underline-offset-2 transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:opacity-55"
                                                >
                                                    {t("zoomReset")}
                                                </button>
                                            )}
                                        </div>
                                        <div className="flex min-w-0 items-center gap-2">
                                            {/*
                                             * A press either side of the drag, because
                                             * the last five percent of a zoom is the
                                             * part that matters and a 20 rem slider is
                                             * about three pixels per step. Bounded by
                                             * the same clamp the slider is, so neither
                                             * button can walk past an end.
                                             */}
                                            <IconPress
                                                label={t("zoomOut", {
                                                    step: format.number(ZOOM_STEP),
                                                })}
                                                disabled={
                                                    settingsLocked || options.zoom <= MIN_ZOOM
                                                }
                                                onClick={() => nudgeZoom(-ZOOM_STEP)}
                                                className="size-7"
                                            >
                                                <IconMinus
                                                    className="size-4"
                                                    stroke={2}
                                                    aria-hidden="true"
                                                />
                                            </IconPress>

                                            <Slider
                                                aria-labelledby={zoomId}
                                                value={options.zoom}
                                                min={MIN_ZOOM}
                                                max={MAX_ZOOM}
                                                disabled={settingsLocked}
                                                onValueChange={(next) =>
                                                    patch({
                                                        zoom: clampZoom(
                                                            Array.isArray(next)
                                                                ? (next[0] ?? options.zoom)
                                                                : next,
                                                        ),
                                                    })
                                                }
                                                className="min-w-0 flex-1"
                                            />

                                            <IconPress
                                                label={t("zoomIn", {
                                                    step: format.number(ZOOM_STEP),
                                                })}
                                                disabled={
                                                    settingsLocked || options.zoom >= MAX_ZOOM
                                                }
                                                onClick={() => nudgeZoom(ZOOM_STEP)}
                                                className="size-7"
                                            >
                                                <IconPlus
                                                    className="size-4"
                                                    stroke={2}
                                                    aria-hidden="true"
                                                />
                                            </IconPress>

                                            <span className="w-11 shrink-0 text-right font-mono text-sm tabular-nums">
                                                {options.zoom}%
                                            </span>
                                        </div>
                                        <p className="text-muted-foreground text-[0.6875rem] leading-[1.4]">
                                            {plan !== null && plan.clips
                                                ? t("zoomHintClips", {
                                                      value: format.number(options.zoom),
                                                  })
                                                : options.zoom === DEFAULT_ZOOM
                                                  ? t("zoomHintExact")
                                                  : t("zoomHintPads", {
                                                        value: format.number(options.zoom),
                                                    })}
                                        </p>
                                    </div>

                                    <div className="flex min-w-0 flex-col gap-1.5">
                                        <OptionSelect<BackgroundKind>
                                            label={t("backgroundLabel")}
                                            hint={
                                                !backgroundLive
                                                    ? t("backgroundDisabledHint")
                                                    : supportsAlpha(outputFormat)
                                                      ? t("backgroundHint")
                                                      : t("backgroundJpegHint")
                                            }
                                            value={options.background}
                                            values={BACKGROUND_KINDS}
                                            disabled={settingsLocked || !backgroundLive}
                                            items={Object.fromEntries(
                                                BACKGROUND_KINDS.map((value) => [
                                                    value,
                                                    t(BACKGROUND_LABEL_KEY[value]),
                                                ]),
                                            )}
                                            onChange={(next) => patch({ background: next })}
                                        />

                                        {options.background === "color" && (
                                            <div className="flex min-w-0 items-center gap-2">
                                                <Label
                                                    htmlFor={colorId}
                                                    className="text-muted-foreground text-xs"
                                                >
                                                    <span className="leading-[1.3]">
                                                        {t("backgroundColorLabel")}
                                                    </span>
                                                </Label>
                                                <input
                                                    id={colorId}
                                                    type="color"
                                                    value={options.backgroundColor}
                                                    disabled={settingsLocked || !backgroundLive}
                                                    onChange={(event) =>
                                                        patch({
                                                            backgroundColor: event.target.value,
                                                        })
                                                    }
                                                    className="border-border/80 size-8 shrink-0 cursor-pointer rounded-md border bg-transparent"
                                                />
                                                <span className="text-muted-foreground font-mono text-[0.75rem] uppercase">
                                                    {options.backgroundColor}
                                                </span>
                                            </div>
                                        )}
                                    </div>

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
                                                disabled={settingsLocked || !qualityLive}
                                                onValueChange={(next) =>
                                                    patch({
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
                                            {qualityLive
                                                ? t("qualityHint", {
                                                      value: format.number(options.quality),
                                                  })
                                                : t("qualityHintLossless")}
                                        </p>
                                    </div>

                                    <OptionSwitch
                                        label={t("densityLabel")}
                                        hint={
                                            densityAvailable
                                                ? t("densityHint", {
                                                      dpi: format.number(options.dpi),
                                                  })
                                                : t("densityUnavailable")
                                        }
                                        checked={options.embedDensity && densityAvailable}
                                        disabled={settingsLocked || !densityAvailable}
                                        onCheckedChange={(next) => patch({ embedDensity: next })}
                                    />
                                </div>
                            </OptionsDisclosure>
                        </div>
                    </div>
                )}

                <ToolNotes
                    notes={[
                        {
                            key: "metadata",
                            icon: IconInfoCircle,
                            title: t("metadataTitle"),
                            body: t("metadataNote"),
                        },
                    ]}
                />
            </CardContent>
        </Card>
    );
}

/** A picture as it now is, or `null` while nobody knows its size yet. */
function lookOf(item: BatchItem): Look | null {
    const last = item.steps.at(-1);

    if (last !== undefined) {
        return last;
    }

    return item.dimensions === null
        ? null
        : { previewUrl: item.previewUrl, size: item.dimensions, hasAlpha: item.hasAlpha };
}

function replaceItem(
    items: readonly BatchItem[],
    id: string,
    patch: Partial<BatchItem>,
): readonly BatchItem[] {
    return items.map((item) => (item.id === id ? { ...item, ...patch } : item));
}
