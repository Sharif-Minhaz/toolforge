"use client";

import {
    IconArrowBackUp,
    IconCopy,
    IconDownload,
    IconLoader2,
    IconPencil,
    IconTrash,
    IconTypography,
    IconVector,
} from "@tabler/icons-react";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { cn } from "@/lib/utils";
import { describeError, logEvent } from "@/modules/observability/domain/logger";
import { ColorField } from "@/modules/tools/components/color-field";
import { InputLimitMeter, useInputLimit } from "@/modules/tools/components/input-limit-meter";
import { OptionSelect } from "@/modules/tools/components/option-controls";
import { OptionSlider } from "@/modules/tools/components/option-slider";
import { SegmentedControl } from "@/modules/tools/components/segmented-control";
import { StatusStrip, type StatusTone } from "@/modules/tools/components/status-strip";
import { useResultScroll } from "@/modules/tools/components/use-result-scroll";
import {
    OptionsDisclosure,
    RESULT_TRAY,
    StepLabel,
} from "@/modules/tools/components/workbench-step";
import { releaseCanvas, toPngBlob } from "@/modules/tools/domain/canvas";
import { copyPng } from "@/modules/tools/domain/clipboard";
import { saveBlob } from "@/modules/tools/domain/file-saver";
import { isHexColor, isLightColor } from "@/modules/tools/domain/readable-ink";
import {
    DEFAULT_INK,
    DEFAULT_PEN,
    DEFAULT_STYLE,
    INKS,
    MAX_BOLDNESS,
    MAX_NAME_LENGTH,
    MAX_PEN,
    MAX_SLANT,
    MAX_STROKES,
    MIN_PEN,
    MIN_SLANT,
    TRACE_SCALE,
} from "../domain/constants";
import { buildSignatureFilename, buildSvg } from "../domain/export";
import { alphaOf } from "../domain/ink";
import { renderDrawn, renderTyped } from "../domain/render";
import { fontsFor, scriptOf, usableFont } from "../domain/script";
import { traceToPath } from "../domain/trace";
import {
    EXPORT_SCALES,
    FLOURISHES,
    SIGNATURE_MODES,
    type ExportScale,
    type Flourish,
    type RibbonPoint,
    type SignatureFont,
    type SignatureMode,
    type SignatureStyle,
} from "../types";
import { SIGNATURE_FACES } from "./signature-fonts";
import { SignaturePad } from "./signature-pad";
import { TypedPreview } from "./typed-preview";

/** In the order of `INKS`. */
const INK_NAMES = ["black", "blue", "white"] as const;

const MODE_ICONS = { type: IconTypography, draw: IconPencil } as const;

type SignatureGeneratorWorkbenchProps = {
    initialMode: SignatureMode;
    initialName: string;
    initialFont: SignatureFont;
};

export function SignatureGeneratorWorkbench({
    initialMode,
    initialName,
    initialFont,
}: SignatureGeneratorWorkbenchProps) {
    const t = useTranslations("signatureGenerator.workbench");
    const tFlourishes = useTranslations("signatureGenerator.flourishes");
    const tToast = useTranslations("signatureGenerator.toast");

    const nameId = useId();
    const modeLabelId = useId();
    const facesLabelId = useId();
    const inkLabelId = useId();
    const scaleLabelId = useId();
    const statusId = useId();

    const [mode, setMode] = useState<SignatureMode>(initialMode);
    const [name, setName] = useState(initialName);
    const [style, setStyle] = useState<SignatureStyle>({ ...DEFAULT_STYLE, font: initialFont });
    const [strokes, setStrokes] = useState<readonly (readonly RibbonPoint[])[]>([]);
    const [pen, setPen] = useState(DEFAULT_PEN);
    const [inkText, setInkText] = useState<string>(DEFAULT_INK);
    const [scale, setScale] = useState<ExportScale>("2");
    const [previewFailed, setPreviewFailed] = useState(false);
    const [working, setWorking] = useState<"png" | "svg" | "copy" | null>(null);

    const { ref: resultRef, scrollToResult } = useResultScroll<HTMLDivElement>();

    const limit = useInputLimit(name.length, MAX_NAME_LENGTH);
    const settledName = useDebouncedValue(name).trim();
    const script = scriptOf(settledName);
    const font = usableFont(style.font, script);
    const face = SIGNATURE_FACES[font];
    // A half-typed hex keeps the last ink rather than turning the name black.
    const ink = isHexColor(inkText) ? inkText : DEFAULT_INK;
    const ready = mode === "type" ? settledName !== "" : strokes.length > 0;
    /*
     * Paper, not a themed surface: the ink is the reader's own colour, and
     * near-black ink on this site's dark card would be invisible.
     */
    const paper = isLightColor(ink) ? "bg-neutral-900" : "bg-white";

    function patchStyle(next: Partial<SignatureStyle>) {
        setStyle((current) => ({ ...current, ...next }));
    }

    /** The finished signature at a size. Throws, so each caller has one failure path. */
    async function draw(size: number): Promise<HTMLCanvasElement> {
        const canvas =
            mode === "type"
                ? await renderTyped(settledName, { ...style, font }, face.family, ink, size)
                : renderDrawn(strokes, ink, size);

        if (canvas === null) {
            throw new Error("the signature drew nothing");
        }

        return canvas;
    }

    async function drawPng(): Promise<Blob> {
        const canvas = await draw(Number(scale));
        const blob = await toPngBlob(canvas);

        releaseCanvas(canvas);

        if (blob === null) {
            throw new Error("the canvas gave no PNG");
        }

        return blob;
    }

    async function drawSvg(): Promise<Blob> {
        const canvas = await draw(TRACE_SCALE);
        const pixels = canvas.getContext("2d")?.getImageData(0, 0, canvas.width, canvas.height);

        releaseCanvas(canvas);

        if (pixels === undefined) {
            throw new Error("the canvas could not be read");
        }

        const svg = buildSvg({
            path: traceToPath(alphaOf(pixels.data), pixels.width, pixels.height),
            traced: pixels,
            scale: TRACE_SCALE,
            ink,
        });

        return new Blob([svg], { type: "image/svg+xml" });
    }

    async function handleSave(kind: "png" | "svg") {
        setWorking(kind);

        try {
            const filename = buildSignatureFilename(mode === "type" ? settledName : "", kind);

            saveBlob({ filename, blob: await (kind === "png" ? drawPng() : drawSvg()) });
            toast.success(tToast("saved", { filename }));
        } catch (caught) {
            logEvent("error", "signature.export_failed", { kind, error: describeError(caught) });
            toast.error(tToast("failed"));
        } finally {
            setWorking(null);
        }
    }

    async function handleCopy() {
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
        if (mode === "draw") {
            return strokes.length >= MAX_STROKES
                ? { tone: "warning", message: t("statusFull") }
                : { tone: "idle", message: ready ? t("statusReady") : t("statusDraw") };
        }

        if (!ready) {
            return { tone: "idle", message: t("statusType") };
        }

        if (previewFailed) {
            return { tone: "error", message: t("statusFontFailed") };
        }

        return script === "other"
            ? { tone: "warning", message: t("statusOtherScript") }
            : { tone: "idle", message: t("statusReady") };
    })();

    const actions = [
        { kind: "png", label: t("downloadPng"), Icon: IconDownload, run: () => handleSave("png") },
        { kind: "svg", label: t("downloadSvg"), Icon: IconVector, run: () => handleSave("svg") },
        { kind: "copy", label: t("copy"), Icon: IconCopy, run: handleCopy },
    ] as const;

    return (
        // `overflow-visible` overrides the vendor Card's `overflow-hidden`, which
        // would stop the signature staying in view beside the long list.
        <Card className="overflow-visible [--card-spacing:--spacing(3)] sm:[--card-spacing:--spacing(6)]">
            <CardContent className="flex flex-col gap-4 sm:gap-6">
                <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
                    <div className="w-full sm:max-w-xs">
                        <span id={modeLabelId} className="sr-only">
                            {t("modeLabel")}
                        </span>
                        <SegmentedControl<SignatureMode>
                            labelId={modeLabelId}
                            layoutId="signature-mode"
                            value={mode}
                            onChange={setMode}
                            options={SIGNATURE_MODES.map((value) => ({
                                value,
                                label: t(`modes.${value}`),
                                Icon: MODE_ICONS[value],
                            }))}
                        />
                    </div>

                    <div className="flex flex-wrap items-end gap-3">
                        <div className="flex flex-col gap-1.5">
                            <span
                                id={inkLabelId}
                                className="text-muted-foreground text-xs leading-[1.3]"
                            >
                                {t("inkLabel")}
                            </span>
                            <div
                                role="group"
                                aria-labelledby={inkLabelId}
                                className="flex h-9 items-center gap-2"
                            >
                                {INKS.map((color, index) => (
                                    <button
                                        key={color}
                                        type="button"
                                        aria-pressed={ink === color}
                                        aria-label={t(`inks.${INK_NAMES[index]}`)}
                                        title={t(`inks.${INK_NAMES[index]}`)}
                                        style={{ backgroundColor: color }}
                                        onClick={() => setInkText(color)}
                                        className={cn(
                                            "ring-border size-7 rounded-full ring-1",
                                            ink === color &&
                                                "outline-primary outline-2 outline-offset-2",
                                        )}
                                    />
                                ))}
                            </div>
                        </div>
                        <div className="w-40">
                            <ColorField
                                label={t("inkCustom")}
                                value={inkText}
                                swatch={ink}
                                onChange={setInkText}
                            />
                        </div>
                    </div>
                </div>

                <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                    <div className="flex min-w-0 flex-col gap-4">
                        {mode === "type" ? (
                            <>
                                <div className="flex min-w-0 flex-col gap-2">
                                    <div className="flex min-h-7 items-center justify-between gap-2">
                                        <StepLabel step={1} htmlFor={nameId}>
                                            {t("nameLabel")}
                                        </StepLabel>
                                        <InputLimitMeter reading={limit} />
                                    </div>
                                    <Input
                                        id={nameId}
                                        value={name}
                                        maxLength={MAX_NAME_LENGTH}
                                        placeholder={t("namePlaceholder")}
                                        autoComplete="name"
                                        spellCheck={false}
                                        aria-describedby={statusId}
                                        onChange={(event) => setName(event.target.value)}
                                        className="h-10"
                                    />
                                </div>

                                <OptionsDisclosure>
                                    <div className="grid gap-4 sm:grid-cols-2">
                                        <OptionSelect<Flourish>
                                            label={t("flourishLabel")}
                                            value={style.flourish}
                                            values={FLOURISHES}
                                            items={Object.fromEntries(
                                                FLOURISHES.map((value) => [
                                                    value,
                                                    tFlourishes(value),
                                                ]),
                                            )}
                                            onChange={(flourish) => patchStyle({ flourish })}
                                        />
                                        <OptionSlider
                                            label={t("slantLabel")}
                                            value={style.slant}
                                            min={MIN_SLANT}
                                            max={MAX_SLANT}
                                            display={`${style.slant}°`}
                                            onChange={(slant) => patchStyle({ slant })}
                                        />
                                        <OptionSlider
                                            label={t("boldnessLabel")}
                                            value={style.boldness}
                                            min={0}
                                            max={MAX_BOLDNESS}
                                            onChange={(boldness) => patchStyle({ boldness })}
                                        />
                                    </div>
                                </OptionsDisclosure>

                                <div className="flex min-w-0 flex-col gap-2">
                                    <span
                                        id={facesLabelId}
                                        className="text-muted-foreground text-xs leading-[1.3]"
                                    >
                                        {t("facesLabel")}
                                    </span>
                                    <div
                                        role="group"
                                        aria-labelledby={facesLabelId}
                                        // Stacked, the whole list would push the signature
                                        // far below the face that was just picked.
                                        className="grid grid-cols-2 gap-2 max-lg:max-h-96 max-lg:overflow-y-auto sm:grid-cols-3"
                                    >
                                        {fontsFor(script).map((id) => (
                                            <button
                                                key={id}
                                                type="button"
                                                aria-pressed={id === font}
                                                onClick={() => {
                                                    patchStyle({ font: id });

                                                    if (ready) {
                                                        scrollToResult();
                                                    }
                                                }}
                                                // A tile off screen is not laid out, so its
                                                // typeface is not downloaded until it is near.
                                                className={cn(
                                                    "ring-border/70 hover:bg-muted/50 focus-visible:ring-ring flex h-21 min-w-0 flex-col gap-1 rounded-lg py-2 text-left ring-1 transition-colors duration-150 [content-visibility:auto] ring-inset focus-visible:ring-2 focus-visible:outline-none",
                                                    id === font &&
                                                        "bg-primary/5 ring-primary ring-2",
                                                )}
                                            >
                                                <span
                                                    style={{
                                                        fontFamily: SIGNATURE_FACES[id].family,
                                                        fontSize: `${SIGNATURE_FACES[id].tile}rem`,
                                                    }}
                                                    className="h-12 overflow-hidden px-3 leading-12 whitespace-nowrap"
                                                >
                                                    {settledName === ""
                                                        ? t("sampleName")
                                                        : settledName}
                                                </span>
                                                <span className="text-muted-foreground truncate px-3 text-[0.6875rem] leading-[1.4]">
                                                    {SIGNATURE_FACES[id].name}
                                                </span>
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </>
                        ) : (
                            <>
                                <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
                                    <StepLabel step={1}>{t("padLabel")}</StepLabel>
                                    <div className="flex items-center gap-1.5">
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            disabled={strokes.length === 0}
                                            onClick={() =>
                                                setStrokes((current) => current.slice(0, -1))
                                            }
                                        >
                                            <IconArrowBackUp
                                                className="size-3.5"
                                                stroke={1.8}
                                                aria-hidden="true"
                                            />
                                            {t("undo")}
                                        </Button>
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="sm"
                                            disabled={strokes.length === 0}
                                            onClick={() => setStrokes([])}
                                        >
                                            <IconTrash
                                                className="size-3.5"
                                                stroke={1.8}
                                                aria-hidden="true"
                                            />
                                            {t("clear")}
                                        </Button>
                                    </div>
                                </div>
                                <SignaturePad
                                    strokes={strokes}
                                    ink={ink}
                                    pen={pen}
                                    label={t("padAlt", { count: strokes.length })}
                                    describedById={statusId}
                                    className={paper}
                                    onStroke={(ribbon) =>
                                        setStrokes((current) =>
                                            current.length >= MAX_STROKES
                                                ? current
                                                : [...current, ribbon],
                                        )
                                    }
                                />
                                <OptionSlider
                                    label={t("penLabel")}
                                    hint={t("penHint")}
                                    value={pen}
                                    min={MIN_PEN}
                                    max={MAX_PEN}
                                    onChange={setPen}
                                />
                            </>
                        )}
                    </div>

                    <div
                        ref={resultRef}
                        className={cn(RESULT_TRAY, "scroll-mt-24 lg:sticky lg:top-6")}
                    >
                        <div className="flex min-h-7 items-center">
                            <StepLabel step={2}>{t("resultLabel")}</StepLabel>
                        </div>

                        {mode === "type" && (
                            <div
                                className={cn(
                                    "ring-border grid min-h-48 place-items-center overflow-hidden rounded-lg p-4 ring-1 ring-inset",
                                    paper,
                                )}
                            >
                                {settledName === "" ? (
                                    // On paper, so not a themed grey.
                                    <span className="text-center text-sm leading-normal text-neutral-500">
                                        {t("resultEmpty")}
                                    </span>
                                ) : (
                                    <TypedPreview
                                        name={settledName}
                                        style={style}
                                        family={face.family}
                                        ink={ink}
                                        label={t("resultAlt", { name: settledName })}
                                        onFailed={setPreviewFailed}
                                    />
                                )}
                            </div>
                        )}

                        <div className="flex min-w-0 flex-col gap-1.5">
                            <Label id={scaleLabelId} className="text-muted-foreground text-xs">
                                {t("scaleLabel")}
                            </Label>
                            <SegmentedControl<ExportScale>
                                size="sm"
                                labelId={scaleLabelId}
                                layoutId="signature-scale"
                                value={scale}
                                onChange={setScale}
                                options={EXPORT_SCALES.map((value) => ({
                                    value,
                                    label: `${value}×`,
                                }))}
                            />
                        </div>

                        <div className="flex flex-wrap gap-2">
                            {actions.map(({ kind, label, Icon, run }, index) => (
                                <Button
                                    key={kind}
                                    type="button"
                                    variant={index === 0 ? "default" : "outline"}
                                    disabled={!ready || working !== null}
                                    onClick={() => void run()}
                                    className="h-9 px-3.5"
                                >
                                    {working === kind ? (
                                        <IconLoader2
                                            className="size-4 animate-spin"
                                            aria-hidden="true"
                                        />
                                    ) : (
                                        <Icon className="size-4" stroke={1.8} aria-hidden="true" />
                                    )}
                                    {label}
                                </Button>
                            ))}
                        </div>

                        <StatusStrip id={statusId} tone={status.tone} message={status.message} />
                        <p className="text-muted-foreground text-[0.6875rem] leading-[1.4]">
                            {t("resultHint")}
                        </p>
                    </div>
                </div>
            </CardContent>
        </Card>
    );
}
