"use client";

import {
    IconChevronLeft,
    IconChevronRight,
    IconDownload,
    IconLoader2,
    IconPhoto,
    IconRefresh,
} from "@tabler/icons-react";
import { useTranslations } from "next-intl";
import { useId, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { cn } from "@/lib/utils";
import { describeError, logEvent } from "@/modules/observability/domain/logger";
import {
    InputLimitMeter,
    useInputLimit,
    useInputLimitStatus,
} from "@/modules/tools/components/input-limit-meter";
import { OptionSelect, OptionSwitch } from "@/modules/tools/components/option-controls";
import { OptionSlider } from "@/modules/tools/components/option-slider";
import { SegmentedControl } from "@/modules/tools/components/segmented-control";
import { StatusStrip } from "@/modules/tools/components/status-strip";
import { useResultScroll } from "@/modules/tools/components/use-result-scroll";
import {
    OptionsDisclosure,
    RESULT_TRAY,
    StepLabel,
} from "@/modules/tools/components/workbench-step";
import { releaseCanvas, toPngBlob } from "@/modules/tools/domain/canvas";
import { saveBlob } from "@/modules/tools/domain/file-saver";
import {
    DEFAULT_OPTIONS,
    EXPORT_SCALE,
    HAND_NAMES,
    INK_COLORS,
    MAX_LETTER_SIZE,
    MAX_PAGES,
    MAX_TEXT_LENGTH,
    MIN_LETTER_SIZE,
} from "../domain/constants";
import { insertBlock, parseDocument } from "../domain/document";
import { buildScanPdf } from "../domain/export-pdf";
import { drawPage } from "../domain/pages";
import { photoYield } from "../domain/photo-yield";
import { mergeSamples, samplesOf } from "../domain/samples";
import { languageOf, TEMPLATES, templateText, type Template } from "../domain/templates";
import {
    BANGLA_HANDS,
    INK_CHOICES,
    LATIN_HANDS,
    PAGE_FORMATS,
    PAPERS,
    type BanglaHand,
    type InkChoice,
    type LatinHand,
    type PageFormat,
    type Paper,
    type WritingLanguage,
    type WritingOptions,
} from "../types";
import { PagePreview } from "./page-preview";
import { PhotoStep, type ReadPhoto } from "./photo-step";
import { useWrittenPages } from "./use-written-pages";

/** Problems shown at once; fixing the first often fixes the rest. */
const MAX_PROBLEMS = 3;

type HandwritingWorkbenchProps = {
    initialPaper: Paper;
    initialFormat: PageFormat;
    /** From the locale: the language a photo is most likely in. */
    initialLanguage: WritingLanguage;
    /** `null` where this deployment has no vision model to read photos with. */
    aiSiteKey: string | null;
};

export function HandwritingWorkbench({
    initialPaper,
    initialFormat,
    initialLanguage,
    aiSiteKey,
}: HandwritingWorkbenchProps) {
    const t = useTranslations("handwritingGenerator.workbench");
    const tProblems = useTranslations("handwritingGenerator.problems");
    const tToast = useTranslations("handwritingGenerator.toast");

    const textId = useId();
    const textHintId = useId();
    const insertLabelId = useId();
    const paperLabelId = useId();
    const formatLabelId = useId();

    const textRef = useRef<HTMLTextAreaElement>(null);
    const { ref: resultRef, scrollToResult } = useResultScroll<HTMLDivElement>();

    const [photos, setPhotos] = useState<readonly ReadPhoto[]>([]);
    const [text, setText] = useState("");
    const [options, setOptions] = useState<WritingOptions>({
        ...DEFAULT_OPTIONS,
        paper: initialPaper,
        format: initialFormat,
    });
    const [rewrites, setRewrites] = useState(0);
    const [pageIndex, setPageIndex] = useState(0);
    const [working, setWorking] = useState<"pdf" | "png" | null>(null);
    const [exported, setExported] = useState(0);
    /** Off writes in the ready-made hand though photos are read, for a photo that reads badly. */
    const [ownLetters, setOwnLetters] = useState(true);

    const limit = useInputLimit(text.length, MAX_TEXT_LENGTH);
    const overLimit = useInputLimitStatus(limit);

    // What is dragged or typed waits; a click on paper or ink does not. Drawing a
    // page takes a few tenths of a second, so one per slider step would stutter.
    const settledText = useDebouncedValue(text);
    const settledPhotos = useDebouncedValue(photos);
    const letterSize = useDebouncedValue(options.letterSize);
    const variation = useDebouncedValue(options.variation);
    const scanStrength = useDebouncedValue(options.scanStrength);
    const { format, paper, ink, latinHand, banglaHand, scan } = options;

    const parsed = useMemo(
        () => parseDocument(settledText.length > MAX_TEXT_LENGTH ? "" : settledText),
        [settledText],
    );
    const samples = useMemo(
        () =>
            mergeSamples(
                ownLetters
                    ? settledPhotos.map(({ page, letters }) => samplesOf(page, letters))
                    : [],
            ),
        [settledPhotos, ownLetters],
    );
    /** Photos so poorly read that the ready-made hand writes a better page. */
    const poorPhotos = useMemo(
        () => settledPhotos.filter(({ letters }) => photoYield(letters).poor).length,
        [settledPhotos],
    );
    const settledOptions = useMemo<WritingOptions>(
        () => ({
            format,
            paper,
            ink,
            latinHand,
            banglaHand,
            scan,
            letterSize,
            variation,
            scanStrength,
        }),
        [format, paper, ink, latinHand, banglaHand, scan, letterSize, variation, scanStrength],
    );

    const { written, failed } = useWrittenPages({
        blocks: parsed.blocks,
        options: settledOptions,
        samples,
        seed: `page-${rewrites}`,
    });

    const photoInk = photos[0]?.page.ink;
    // Blue until there is a photo to take the ink from.
    const inkChoice: InkChoice = ink === "photo" && photoInk === undefined ? "blue" : ink;
    const colour = inkChoice === "photo" ? (photoInk ?? INK_COLORS.blue) : INK_COLORS[inkChoice];

    const empty = parsed.blocks.length === 0;
    const pageCount = written?.pages.length ?? 0;
    const shownPage = Math.min(pageIndex, Math.max(0, pageCount - 1));
    const blocked =
        empty ||
        failed ||
        written === null ||
        working !== null ||
        text !== settledText ||
        overLimit !== null ||
        parsed.problems.length > 0;

    function patch(next: Partial<WritingOptions>) {
        setOptions((current) => ({ ...current, ...next }));
    }

    /** A ready-made block in the language being written. */
    function readyMade(template: Template | "example"): string {
        const photoLetters = photos.flatMap(({ letters }) => letters.map(({ label }) => label));

        return templateText(template, languageOf(text, photoLetters, initialLanguage));
    }

    function handleInsert(template: Template) {
        const box = textRef.current;
        const next = insertBlock(text, box?.selectionEnd ?? text.length, readyMade(template));

        setText(next.text);

        // After React has written the new value, or the caret jumps to the end.
        window.requestAnimationFrame(() => {
            box?.focus();
            box?.setSelectionRange(next.caret, next.caret);
        });
    }

    /** One page at download size. Throws, so the callers share one failure path. */
    function render(index: number): HTMLCanvasElement {
        const page = written?.pages[index];
        const canvas =
            written === null || page === undefined
                ? null
                : drawPage({
                      page,
                      geometry: written.geometry,
                      options: written.options,
                      colour,
                      scale: EXPORT_SCALE,
                      seed: `${written.seed}-${index}`,
                  });

        if (canvas === null) {
            throw new Error("the page could not be drawn");
        }

        return canvas;
    }

    async function drawPdf(): Promise<Blob> {
        const pictures: string[] = [];

        for (let index = 0; index < pageCount; index += 1) {
            setExported(index + 1);
            // Lets the count be painted: each page blocks the tab while it draws.
            await new Promise((resolve) => setTimeout(resolve, 20));

            const canvas = render(index);

            pictures.push(canvas.toDataURL("image/jpeg", 0.9));
            releaseCanvas(canvas);
        }

        return new Blob([await buildScanPdf(pictures, written?.options.format ?? format)], {
            type: "application/pdf",
        });
    }

    async function drawPng(): Promise<Blob> {
        const canvas = render(shownPage);
        const blob = await toPngBlob(canvas);

        releaseCanvas(canvas);

        if (blob === null) {
            throw new Error("the canvas gave no PNG");
        }

        return blob;
    }

    async function handleSave(kind: "pdf" | "png") {
        setWorking(kind);
        setExported(0);

        try {
            const filename =
                kind === "pdf" ? "handwriting.pdf" : `handwriting-page-${shownPage + 1}.png`;

            saveBlob({ filename, blob: await (kind === "pdf" ? drawPdf() : drawPng()) });
            toast.success(tToast("saved", { filename }));
        } catch (caught) {
            logEvent("error", "handwriting.export_failed", { kind, error: describeError(caught) });
            toast.error(tToast("failed"));
        } finally {
            setWorking(null);
        }
    }

    // Every letter the text uses came from the font: the photos gave the page nothing.
    const nothingFromPhotos =
        written !== null && written.needed > 0 && written.borrowed.length >= written.needed;
    const listed = (units: readonly string[]) => units.join(" ");

    return (
        // `overflow-visible` overrides the vendor Card's `overflow-hidden`, which
        // would stop the page staying in view beside the long column of controls.
        <Card className="overflow-visible [--card-spacing:--spacing(3)] sm:[--card-spacing:--spacing(6)]">
            <CardContent className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                <div className="flex min-w-0 flex-col gap-6">
                    <PhotoStep
                        photos={photos}
                        onPhotos={setPhotos}
                        initialLanguage={initialLanguage}
                        aiSiteKey={aiSiteKey}
                    />

                    <div className="flex min-w-0 flex-col gap-2">
                        <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
                            <StepLabel step={2} htmlFor={textId}>
                                {t("textLabel")}
                            </StepLabel>
                            <div className="flex items-center gap-2">
                                <InputLimitMeter reading={limit} />
                                {text === "" && (
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        onClick={() => {
                                            setText(readyMade("example"));
                                            scrollToResult();
                                        }}
                                    >
                                        {t("example")}
                                    </Button>
                                )}
                            </div>
                        </div>
                        <Textarea
                            id={textId}
                            ref={textRef}
                            value={text}
                            placeholder={t("textPlaceholder")}
                            aria-describedby={textHintId}
                            aria-invalid={
                                overLimit !== null || parsed.problems.length > 0 || undefined
                            }
                            onChange={(event) => setText(event.target.value)}
                            className="max-h-128 min-h-44 leading-normal"
                        />

                        {overLimit !== null && <StatusStrip {...overLimit} />}
                        {parsed.problems.slice(0, MAX_PROBLEMS).map(({ reason, line }) => (
                            <StatusStrip
                                key={`${reason}-${line}`}
                                tone="error"
                                message={t("problemAt", { line, problem: tProblems(reason) })}
                            />
                        ))}

                        <div
                            role="group"
                            aria-labelledby={insertLabelId}
                            className="flex flex-wrap items-center gap-1.5"
                        >
                            <span
                                id={insertLabelId}
                                className="text-muted-foreground mr-1 text-xs leading-[1.4]"
                            >
                                {t("insertLabel")}
                            </span>
                            {TEMPLATES.map((template) => (
                                <Button
                                    key={template}
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => handleInsert(template)}
                                >
                                    {t(`inserts.${template}`)}
                                </Button>
                            ))}
                        </div>
                        <p
                            id={textHintId}
                            className="text-muted-foreground text-[0.6875rem] leading-[1.4]"
                        >
                            {t("textHint")}
                        </p>
                    </div>
                </div>

                <div ref={resultRef} className={cn(RESULT_TRAY, "scroll-mt-24 lg:sticky lg:top-6")}>
                    <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
                        <StepLabel step={3}>{t("resultLabel")}</StepLabel>
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={empty}
                            onClick={() => {
                                setRewrites((current) => current + 1);
                                scrollToResult();
                            }}
                        >
                            <IconRefresh className="size-3.5" stroke={1.8} aria-hidden="true" />
                            {t("rewrite")}
                        </Button>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                        <div className="flex min-w-0 flex-col gap-1.5">
                            <span
                                id={paperLabelId}
                                className="text-muted-foreground text-xs leading-[1.3]"
                            >
                                {t("paperLabel")}
                            </span>
                            <SegmentedControl<Paper>
                                size="sm"
                                labelId={paperLabelId}
                                layoutId="handwriting-paper"
                                value={paper}
                                onChange={(next) => patch({ paper: next })}
                                options={PAPERS.map((value) => ({
                                    value,
                                    label: t(`papers.${value}`),
                                }))}
                            />
                        </div>
                        <OptionSelect<InkChoice>
                            label={t("inkLabel")}
                            value={inkChoice}
                            values={INK_CHOICES}
                            items={Object.fromEntries(
                                INK_CHOICES.map((value) => [value, t(`inks.${value}`)]),
                            )}
                            disabledValues={photoInk === undefined ? ["photo"] : []}
                            onChange={(next) => patch({ ink: next })}
                        />
                    </div>

                    {photos.length > 0 && ownLetters && poorPhotos > 0 && (
                        <StatusStrip
                            tone="warning"
                            // When none of the photos' letters made it onto the page, the page
                            // is the ready-made hand, and saying it looks worse would be untrue.
                            message={t(
                                nothingFromPhotos ? "statusPoorPhotoUnused" : "statusPoorPhoto",
                                {
                                    count: poorPhotos,
                                    total: settledPhotos.length,
                                },
                            )}
                        />
                    )}
                    {photos.length > 0 && (
                        <OptionSwitch
                            label={t("ownLettersLabel")}
                            hint={t(ownLetters ? "ownLettersHint" : "ownLettersOffHint")}
                            checked={ownLetters}
                            onCheckedChange={setOwnLetters}
                        />
                    )}

                    {!empty && written !== null && (
                        <>
                            {written.missing.length > 0 && !written.fontFailed && (
                                <StatusStrip
                                    tone="warning"
                                    message={t("statusMissing", {
                                        letters: listed(written.missing),
                                    })}
                                />
                            )}
                            {photos.length > 0 && ownLetters && written.borrowed.length > 0 && (
                                <StatusStrip
                                    tone="warning"
                                    message={
                                        nothingFromPhotos
                                            ? t("statusBorrowedAll")
                                            : t("statusBorrowed", {
                                                  count: written.borrowed.length,
                                                  total: written.needed,
                                                  letters: listed(written.borrowed),
                                              })
                                    }
                                />
                            )}
                        </>
                    )}

                    {empty || written === null ? (
                        <div className="ring-border text-muted-foreground bg-card grid min-h-64 place-items-center rounded-lg p-6 text-center text-sm leading-normal ring-1 ring-inset">
                            {t(empty ? "resultEmpty" : failed ? "resultFailed" : "resultWriting")}
                        </div>
                    ) : (
                        <PagePreview
                            written={written}
                            index={shownPage}
                            colour={colour}
                            label={t("pageAlt", { page: shownPage + 1 })}
                        />
                    )}

                    {!empty && pageCount > 1 && (
                        <div className="flex items-center justify-center gap-2">
                            <Button
                                type="button"
                                variant="outline"
                                size="icon-sm"
                                aria-label={t("previousPage")}
                                disabled={shownPage === 0}
                                onClick={() => setPageIndex(shownPage - 1)}
                            >
                                <IconChevronLeft className="size-4" aria-hidden="true" />
                            </Button>
                            <span
                                role="status"
                                className="text-muted-foreground text-xs leading-[1.4] tabular-nums"
                            >
                                {t("pageOf", { page: shownPage + 1, total: pageCount })}
                            </span>
                            <Button
                                type="button"
                                variant="outline"
                                size="icon-sm"
                                aria-label={t("nextPage")}
                                disabled={shownPage >= pageCount - 1}
                                onClick={() => setPageIndex(shownPage + 1)}
                            >
                                <IconChevronRight className="size-4" aria-hidden="true" />
                            </Button>
                        </div>
                    )}

                    <div className="flex flex-wrap gap-2">
                        <Button
                            type="button"
                            disabled={blocked}
                            onClick={() => void handleSave("pdf")}
                            className="h-9 px-3.5"
                        >
                            {working === "pdf" ? (
                                <IconLoader2 className="size-4 animate-spin" aria-hidden="true" />
                            ) : (
                                <IconDownload className="size-4" stroke={1.8} aria-hidden="true" />
                            )}
                            {t("downloadPdf")}
                        </Button>
                        <Button
                            type="button"
                            variant="outline"
                            disabled={blocked}
                            onClick={() => void handleSave("png")}
                            className="h-9 px-3.5"
                        >
                            {working === "png" ? (
                                <IconLoader2 className="size-4 animate-spin" aria-hidden="true" />
                            ) : (
                                <IconPhoto className="size-4" stroke={1.8} aria-hidden="true" />
                            )}
                            {t(pageCount > 1 ? "downloadPage" : "downloadPng")}
                        </Button>
                    </div>

                    {working === "pdf" && exported > 0 && (
                        <StatusStrip
                            tone="pending"
                            message={t("statusExporting", { page: exported, total: pageCount })}
                        />
                    )}
                    {!empty && written !== null && (
                        <>
                            {written.fontFailed && (
                                <StatusStrip tone="error" message={t("statusFontFailed")} />
                            )}
                            {photos.length === 0 ? (
                                <StatusStrip tone="idle" message={t("statusNoPhoto")} />
                            ) : !ownLetters ? (
                                <StatusStrip tone="idle" message={t("statusOwnLettersOff")} />
                            ) : null}
                            {written.cut && (
                                <StatusStrip
                                    tone="warning"
                                    message={t("statusCut", { limit: MAX_PAGES })}
                                />
                            )}
                        </>
                    )}

                    <OptionSwitch
                        label={t("scanLabel")}
                        hint={t("scanHint")}
                        checked={scan}
                        onCheckedChange={(next) => patch({ scan: next })}
                    />
                    {scan && (
                        <OptionSlider
                            label={t("strengthLabel")}
                            value={options.scanStrength}
                            min={0}
                            max={100}
                            display={t("percent", { value: options.scanStrength })}
                            onChange={(next) => patch({ scanStrength: next })}
                        />
                    )}

                    <OptionsDisclosure>
                        <div className="grid gap-4 sm:grid-cols-2">
                            <OptionSlider
                                label={t("sizeLabel")}
                                value={options.letterSize}
                                min={MIN_LETTER_SIZE}
                                max={MAX_LETTER_SIZE}
                                onChange={(next) => patch({ letterSize: next })}
                            />
                            <OptionSlider
                                label={t("variationLabel")}
                                hint={t("variationHint")}
                                value={options.variation}
                                min={0}
                                max={100}
                                display={t("percent", { value: options.variation })}
                                onChange={(next) => patch({ variation: next })}
                            />
                            <OptionSelect<LatinHand>
                                label={t("latinHandLabel")}
                                hint={t("handHint")}
                                value={latinHand}
                                values={LATIN_HANDS}
                                items={HAND_NAMES}
                                onChange={(next) => patch({ latinHand: next })}
                            />
                            <OptionSelect<BanglaHand>
                                label={t("banglaHandLabel")}
                                value={banglaHand}
                                values={BANGLA_HANDS}
                                items={HAND_NAMES}
                                onChange={(next) => patch({ banglaHand: next })}
                            />
                            <div className="flex min-w-0 flex-col gap-1.5">
                                <span
                                    id={formatLabelId}
                                    className="text-muted-foreground text-xs leading-[1.3]"
                                >
                                    {t("formatLabel")}
                                </span>
                                <SegmentedControl<PageFormat>
                                    size="sm"
                                    labelId={formatLabelId}
                                    layoutId="handwriting-format"
                                    value={format}
                                    onChange={(next) => patch({ format: next })}
                                    options={PAGE_FORMATS.map((value) => ({
                                        value,
                                        label: t(`formats.${value}`),
                                    }))}
                                />
                            </div>
                        </div>
                    </OptionsDisclosure>
                </div>
            </CardContent>
        </Card>
    );
}
