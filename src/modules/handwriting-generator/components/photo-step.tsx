"use client";

import { IconLoader2, IconRotateClockwise2, IconTextScan2, IconTrash } from "@tabler/icons-react";
import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useOnline } from "@/hooks/use-online";
import { cn } from "@/lib/utils";
import { describeError, logEvent } from "@/modules/observability/domain/logger";
import { useByteLabel } from "@/modules/tools/components/byte-size";
import { ImageDropzone } from "@/modules/tools/components/image-dropzone";
import { ImageSourceControls } from "@/modules/tools/components/image-source-controls";
import {
    InputLimitMeter,
    useInputLimit,
    useInputLimitStatus,
} from "@/modules/tools/components/input-limit-meter";
import { OnlineRequiredNote } from "@/modules/tools/components/online-required-note";
import { PixelCanvas } from "@/modules/tools/components/pixel-canvas";
import { SegmentedControl } from "@/modules/tools/components/segmented-control";
import { StatusStrip, type StatusTone } from "@/modules/tools/components/status-strip";
import { usePictureIntake } from "@/modules/tools/components/use-picture-intake";
import { useResultScroll } from "@/modules/tools/components/use-result-scroll";
import { StepLabel } from "@/modules/tools/components/workbench-step";
import { rescalePixels } from "@/modules/tools/domain/downscale";
import { readFetchedLanguages } from "@/modules/tools/domain/ocr-language-memory";
import {
    MAX_PICTURE_BYTES,
    MAX_PICTURE_PIXELS,
    PICTURE_ACCEPT_ATTRIBUTE,
    type PictureFailureReason,
} from "@/modules/tools/domain/single-picture";
import type { OcrProgress } from "@/modules/tools/types/ocr";
import { readWithAi } from "../actions/read-with-ai";
import {
    AI_IMAGE_FIELD,
    AI_LANGUAGE_FIELD,
    AI_READS_PER_ADDRESS,
    AI_TOKEN_FIELD,
    MAX_ENLARGE,
    MAX_PHOTOS,
    MAX_TRANSCRIPT_LENGTH,
    PRACTICE_SHEETS,
    WORK_EDGE,
} from "../domain/constants";
import { lineCount, photoYield } from "../domain/photo-yield";
import { readLetters, type AskAi, type LettersRead } from "../domain/read-letters";
import {
    WRITING_LANGUAGES,
    type CleanPage,
    type Letter,
    type ReadFailureReason,
    type WritingLanguage,
} from "../types";
import { AiReadButton } from "./ai-read-button";
import { LetterGrid } from "./letter-grid";
import { useReadEngine } from "./use-read-engine";

const SHEETS = ["english", "bangla"] as const;

const SHEET_TEXTS: readonly string[] = SHEETS.map((sheet) => PRACTICE_SHEETS[sheet]);

/** A photo whose letters have been found. */
export type ReadPhoto = {
    /** The opening it came from, so reading the same picture again replaces it. */
    readonly id: number;
    readonly name: string;
    readonly page: CleanPage;
    readonly letters: readonly Letter[];
    /** Whether its rows looked to run up and down rather than across. */
    readonly sideways: boolean;
    /** Whether much of its ink looked like something other than writing. */
    readonly notOnlyWriting: boolean;
    /** The words it was read with, typed or drafted. */
    readonly text: string;
};

type PhotoStepProps = {
    readonly photos: readonly ReadPhoto[];
    /** Takes a change, not a list: a photo can finish reading after a letter was corrected. */
    readonly onPhotos: (change: (photos: readonly ReadPhoto[]) => readonly ReadPhoto[]) => void;
    readonly initialLanguage: WritingLanguage;
    /** `null` where this deployment has no vision model, which leaves the button out. */
    readonly aiSiteKey: string | null;
};

/** Long enough for "Finding letters" to be painted, should there be no worker and the work block the tab. */
const PAINT_MS = 50;

/** Who is reading the photo now: the matcher and recogniser in this tab, or the model. */
type Reader = "tab" | "ai";

export function PhotoStep({ photos, onPhotos, initialLanguage, aiSiteKey }: PhotoStepProps) {
    const t = useTranslations("handwritingGenerator.photo");
    const tErrors = useTranslations("handwritingGenerator.errors");
    const format = useFormatter();
    const byteLabel = useByteLabel();

    const inputId = useId();
    const transcriptId = useId();
    const transcriptHintId = useId();
    const languageLabelId = useId();
    const statusId = useId();

    const { picture, loading, problem, open, close, turn } = usePictureIntake();
    const online = useOnline();
    const { ref: lettersRef, scrollToResult } = useResultScroll<HTMLDivElement>();
    const engine = useReadEngine();

    const [openedId, setOpenedId] = useState(0);
    const [shownId, setShownId] = useState<number | null>(null);
    const [transcript, setTranscript] = useState("");
    const [language, setLanguage] = useState<WritingLanguage>(initialLanguage);
    const [reader, setReader] = useState<Reader | null>(null);
    const [progress, setProgress] = useState<OcrProgress | null>(null);
    const [failure, setFailure] = useState<ReadFailureReason | null>(null);
    /** Whether the words in the box are the recogniser's and not yet confirmed. */
    const [drafted, setDrafted] = useState(false);

    const runRef = useRef<AbortController | null>(null);

    useEffect(() => () => runRef.current?.abort(), []);

    const limit = useInputLimit(transcript.length, MAX_TRANSCRIPT_LENGTH);
    const overLimit = useInputLimitStatus(limit);

    const reading = reader !== null;
    const needsModel = transcript.trim() === "";
    // Storage is read only once offline, which `useOnline` never reports while
    // hydrating, so the server and the first client pass agree.
    const modelMissing = needsModel && !online && !readFetchedLanguages().includes(language);
    const full = photos.length >= MAX_PHOTOS && !photos.some((photo) => photo.id === openedId);
    const shown = photos.find((photo) => photo.id === shownId) ?? photos.at(-1);
    /** The photo open above, once it has been read. */
    const opened = photos.find((photo) => photo.id === openedId);

    async function handleFiles(files: readonly File[]) {
        if (reading) {
            return;
        }

        if (await open(files)) {
            setOpenedId((current) => current + 1);
            setFailure(null);
            setDrafted(false);

            // A practice sheet stays: the next photo is probably of the same one.
            if (!SHEET_TEXTS.includes(transcript)) {
                setTranscript("");
            }
        }
    }

    /** Takes a photo away with the letters found in it, and its picture if that is the one open. */
    function handleRemove(id: number) {
        onPhotos((current) => current.filter((photo) => photo.id !== id));

        if (id !== openedId) {
            return;
        }

        runRef.current?.abort();
        close();
        setReader(null);
        setProgress(null);
        setFailure(null);
        setDrafted(false);

        if (!SHEET_TEXTS.includes(transcript)) {
            setTranscript("");
        }

        // The button that was pressed is gone, so the keyboard goes back to the start.
        document.getElementById(inputId)?.focus();
    }

    /** Turns the open photo a quarter. What was read from it the old way round is let go. */
    function handleTurn() {
        runRef.current?.abort();
        turn();
        setReader(null);
        setProgress(null);
        setFailure(null);
        onPhotos((current) => current.filter((photo) => photo.id !== openedId));
    }

    async function handleRead(askAi?: AskAi) {
        if (picture === null) {
            return;
        }

        const run = new AbortController();

        runRef.current?.abort();
        runRef.current = run;
        setReader(askAi === undefined ? "tab" : "ai");
        setProgress(null);
        setFailure(null);
        setDrafted(false);
        await new Promise((resolve) => setTimeout(resolve, PAINT_MS));

        const result = await readLetters(rescalePixels(picture.pixels, WORK_EDGE, MAX_ENLARGE), {
            transcript,
            language,
            askAi,
            engine,
            signal: run.signal,
            onProgress: (next) => {
                if (!run.signal.aborted) {
                    setProgress(next);
                }
            },
        }).catch((caught: unknown): LettersRead => {
            // Everything that can go wrong with a photo comes back as a reason.
            // Reaching here is a defect in the reader, and says so.
            logEvent("error", "handwriting.reader_crashed", { error: describeError(caught) });

            return { ok: false, reason: "reader_failed" };
        });

        if (run.signal.aborted) {
            return;
        }

        setReader(null);

        if (!result.ok) {
            logEvent("warn", "handwriting.read_failed", {
                reason: result.reason,
                detail: result.detail ?? null,
            });
            setFailure(result.reason);

            return;
        }

        if (result.draft !== null) {
            setTranscript(result.draft);
            setDrafted(true);
        }

        const photo = {
            id: openedId,
            name: picture.name,
            page: result.page,
            letters: result.letters,
            sideways: result.sideways,
            notOnlyWriting: result.notOnlyWriting,
            text: result.draft ?? transcript,
        };

        onPhotos((current) =>
            current.some(({ id }) => id === openedId)
                ? current.map((item) => (item.id === openedId ? photo : item))
                : [...current, photo],
        );
        setShownId(openedId);
        scrollToResult();
    }

    async function handleAiRead(token: string) {
        await handleRead((writing) => {
            const form = new FormData();

            form.set(AI_TOKEN_FIELD, token);
            form.set(AI_LANGUAGE_FIELD, language);
            form.set(AI_IMAGE_FIELD, new File([writing], "writing.jpg", { type: writing.type }));

            return readWithAi(form);
        });
    }

    function describeProblem(reason: PictureFailureReason | ReadFailureReason): string {
        switch (reason) {
            case "too_large":
                return tErrors("too_large", { limit: byteLabel(MAX_PICTURE_BYTES) });
            case "too_many_pixels":
                return tErrors("too_many_pixels", { megapixels: MAX_PICTURE_PIXELS / 1_000_000 });
            case "unreadable":
                // Only the recogniser in this tab gives up like this, and there may be a better one.
                return tErrors(aiSiteKey !== null && online ? "unreadableTryAi" : "unreadable");
            case "rate_limited":
                return tErrors("rate_limited", { limit: AI_READS_PER_ADDRESS });
            default:
                return tErrors(reason);
        }
    }

    const status: { tone: StatusTone; message: string } = (() => {
        if (loading) {
            return { tone: "pending", message: t("statusOpening") };
        }

        if (reading) {
            return {
                tone: "pending",
                message:
                    reader === "ai"
                        ? t("statusAi")
                        : progress === null
                          ? t("statusFinding")
                          : t(progress.phase === "loading" ? "statusLoading" : "statusReading", {
                                percent: format.number(progress.ratio, {
                                    style: "percent",
                                    maximumFractionDigits: 0,
                                }),
                            }),
            };
        }

        const reason = problem ?? failure;

        if (reason !== null) {
            return { tone: "error", message: describeProblem(reason) };
        }

        if (overLimit !== null) {
            return overLimit;
        }

        if (drafted) {
            return { tone: "warning", message: t("statusDraft") };
        }

        if (full) {
            return { tone: "warning", message: t("statusMany", { limit: MAX_PHOTOS }) };
        }

        if (picture !== null && opened?.sideways === true) {
            return { tone: "warning", message: t("statusSideways") };
        }

        if (picture !== null && opened?.notOnlyWriting === true) {
            return { tone: "warning", message: t("statusNotOnlyWriting") };
        }

        const counted = opened === undefined ? null : lineCount(opened.letters, opened.text);

        if (picture !== null && counted?.differ === true) {
            return {
                tone: "warning",
                message: t("statusLineCount", { rows: counted.rows, lines: counted.lines }),
            };
        }

        if (picture !== null && opened !== undefined) {
            const { found, kept, poor } = photoYield(opened.letters);

            return poor
                ? { tone: "warning", message: t("statusPoor", { found, kept }) }
                : { tone: "success", message: t("statusFound", { found, kept }) };
        }

        return { tone: "idle", message: t(picture === null ? "statusPick" : "statusReady") };
    })();

    return (
        <div className="flex min-w-0 flex-col gap-3">
            <StepLabel step={1} htmlFor={inputId}>
                {t("label")}
            </StepLabel>

            <div
                className={cn(
                    "grid min-w-0 items-start gap-3",
                    picture !== null && "sm:grid-cols-[minmax(0,10rem)_minmax(0,1fr)]",
                )}
            >
                {picture !== null && (
                    <div className="flex min-w-0 flex-col items-start gap-2">
                        <PixelCanvas
                            pixels={picture.preview}
                            label={t("photoAlt", { name: picture.name })}
                            className="ring-border max-h-44 rounded-lg object-contain ring-1"
                        />
                        <div className="flex flex-wrap gap-2">
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={loading || reading}
                                aria-describedby={statusId}
                                onClick={handleTurn}
                            >
                                <IconRotateClockwise2
                                    className="size-3.5"
                                    stroke={1.8}
                                    aria-hidden="true"
                                />
                                {t("rotate")}
                            </Button>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={loading}
                                onClick={() => handleRemove(openedId)}
                            >
                                <IconTrash className="size-3.5" stroke={1.8} aria-hidden="true" />
                                {t("remove")}
                            </Button>
                        </div>
                    </div>
                )}
                <div className="flex min-w-0 flex-col gap-2">
                    <ImageDropzone
                        inputId={inputId}
                        title={t(picture === null ? "dropTitle" : "dropAnother")}
                        hint={t("dropHint", { limit: byteLabel(MAX_PICTURE_BYTES) })}
                        accept={PICTURE_ACCEPT_ATTRIBUTE}
                        compact={picture !== null}
                        disabled={reading || loading}
                        describedById={statusId}
                        onFiles={(files) => void handleFiles(files)}
                    />
                    <ImageSourceControls
                        onFiles={(files) => void handleFiles(files)}
                        disabled={reading || loading}
                        urlImportEnabled={false}
                    />
                </div>
            </div>

            <div className="flex min-w-0 flex-col gap-2">
                <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
                    <Label htmlFor={transcriptId} className="text-[0.8125rem]">
                        {t("transcriptLabel")}
                    </Label>
                    <InputLimitMeter reading={limit} />
                </div>
                <Textarea
                    id={transcriptId}
                    value={transcript}
                    disabled={reading}
                    spellCheck={false}
                    placeholder={t("transcriptPlaceholder")}
                    aria-describedby={transcriptHintId}
                    aria-invalid={overLimit !== null || undefined}
                    onChange={(event) => setTranscript(event.target.value)}
                    className="max-h-56 min-h-20 leading-normal"
                />
                <p
                    id={transcriptHintId}
                    className="text-muted-foreground text-[0.6875rem] leading-[1.4]"
                >
                    {t("transcriptHint")}
                </p>

                {(transcript === "" || SHEET_TEXTS.includes(transcript)) && (
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="text-muted-foreground text-xs leading-[1.4]">
                            {t("sheetLabel")}
                        </span>
                        {SHEETS.map((sheet) => (
                            <Button
                                key={sheet}
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={reading}
                                aria-pressed={transcript === PRACTICE_SHEETS[sheet]}
                                onClick={() => setTranscript(PRACTICE_SHEETS[sheet])}
                            >
                                {t(`sheets.${sheet}`)}
                            </Button>
                        ))}
                    </div>
                )}
            </div>

            <div className="flex min-w-0 flex-wrap items-end gap-3">
                {needsModel && (
                    <div className="flex w-full flex-col gap-1.5 sm:w-56">
                        <span
                            id={languageLabelId}
                            className="text-muted-foreground text-xs leading-[1.3]"
                        >
                            {t("languageLabel")}
                        </span>
                        <SegmentedControl<WritingLanguage>
                            size="sm"
                            labelId={languageLabelId}
                            layoutId="handwriting-language"
                            value={language}
                            onChange={setLanguage}
                            options={WRITING_LANGUAGES.map((value) => ({
                                value,
                                label: t(`languages.${value}`),
                            }))}
                        />
                    </div>
                )}
                <Button
                    type="button"
                    variant="outline"
                    disabled={
                        picture === null ||
                        loading ||
                        reading ||
                        full ||
                        modelMissing ||
                        overLimit !== null
                    }
                    onClick={() => void handleRead()}
                    className="h-9 px-3.5"
                >
                    {reader === "tab" ? (
                        <IconLoader2 className="size-4 animate-spin" aria-hidden="true" />
                    ) : (
                        <IconTextScan2 className="size-4" stroke={1.8} aria-hidden="true" />
                    )}
                    {t("find")}
                </Button>
            </div>

            {aiSiteKey !== null && picture !== null && needsModel && online && (
                <AiReadButton
                    siteKey={aiSiteKey}
                    busy={reader === "ai"}
                    disabled={loading || reading || full}
                    onRead={handleAiRead}
                />
            )}

            {modelMissing && <OnlineRequiredNote kind="model" />}
            <StatusStrip id={statusId} tone={status.tone} message={status.message} />

            {shown !== undefined && (
                <div
                    ref={lettersRef}
                    className="ring-border/70 flex min-w-0 scroll-mt-24 flex-col gap-3 rounded-xl p-3 ring-1 ring-inset"
                >
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                        {photos.length > 1 ? (
                            <div
                                role="group"
                                aria-label={t("photosLabel")}
                                className="flex min-w-0 flex-1 flex-wrap gap-1.5"
                            >
                                {photos.map((photo, index) => (
                                    <Button
                                        key={photo.id}
                                        type="button"
                                        size="sm"
                                        variant={photo === shown ? "secondary" : "ghost"}
                                        aria-pressed={photo === shown}
                                        title={photo.name}
                                        onClick={() => setShownId(photo.id)}
                                    >
                                        {t("photoTab", { position: index + 1 })}
                                    </Button>
                                ))}
                            </div>
                        ) : (
                            <span className="min-w-0 flex-1 truncate text-[0.8125rem] font-medium">
                                {shown.name}
                            </span>
                        )}
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={reading}
                            onClick={() => handleRemove(shown.id)}
                        >
                            <IconTrash className="size-3.5" stroke={1.8} aria-hidden="true" />
                            {t("remove")}
                        </Button>
                    </div>
                    <LetterGrid
                        // The touched letter and the filter belong to one photo.
                        key={shown.id}
                        page={shown.page}
                        letters={shown.letters}
                        onChange={(letters) =>
                            onPhotos((current) =>
                                current.map((photo) =>
                                    photo.id === shown.id ? { ...photo, letters } : photo,
                                ),
                            )
                        }
                    />
                </div>
            )}
        </div>
    );
}
