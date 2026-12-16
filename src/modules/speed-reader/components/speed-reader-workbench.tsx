"use client";

import { IconBook, IconFolderOpen, IconX } from "@tabler/icons-react";
import { useFormatter, useTranslations } from "next-intl";
import { useId, useMemo, useRef, useState, type MouseEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { describeError, logEvent } from "@/modules/observability/domain/logger";
import { useByteLabel } from "@/modules/tools/components/byte-size";
import {
    InputLimitMeter,
    useInputLimit,
    useInputLimitStatus,
} from "@/modules/tools/components/input-limit-meter";
import { OptionSelect, OptionSwitch } from "@/modules/tools/components/option-controls";
import { OptionSlider } from "@/modules/tools/components/option-slider";
import { SegmentedControl } from "@/modules/tools/components/segmented-control";
import { StatusStrip, type StatusTone } from "@/modules/tools/components/status-strip";
import { useFullscreenEnabled } from "@/modules/tools/components/use-fullscreen-enabled";
import { useResultScroll } from "@/modules/tools/components/use-result-scroll";
import { OptionsDisclosure, StepLabel } from "@/modules/tools/components/workbench-step";
import {
    FILE_ACCEPT_ATTRIBUTE,
    MAX_FILE_BYTES,
    MAX_TEXT_LENGTH,
    MAX_WPM,
    MIN_WPM,
    WPM_STEP,
} from "../domain/constants";
import { buildFrames, frameOfWord } from "../domain/frames";
import { readPlace, writePlace } from "../domain/memory";
import { checkTextFile, openTextFile } from "../domain/open-file";
import { buildTimeline, clampWpm, remainingTime } from "../domain/timing";
import { readWords, wordAtOffset } from "../domain/words";
import {
    READER_SIZES,
    WARM_UPS,
    WORDS_AT_A_TIME,
    type ReaderFileFailureReason,
    type ReaderSettings,
    type ReaderSize,
    type WarmUp,
    type WordsAtATime,
} from "../types";
import { ReaderStage } from "./reader-stage";
import { useKeptSettings } from "./use-kept-settings";
import { usePlayback, type FinishedRun } from "./use-playback";

type SpeedReaderWorkbenchProps = {
    /** Only what the link named, parsed on the server. */
    fromLink: Partial<ReaderSettings>;
};

export function SpeedReaderWorkbench({ fromLink }: SpeedReaderWorkbenchProps) {
    const t = useTranslations("speedReader.workbench");
    const tErrors = useTranslations("speedReader.errors");
    const format = useFormatter();
    const byteLabel = useByteLabel();

    const inputId = useId();
    const statusId = useId();
    const wordsLabelId = useId();
    const fileRef = useRef<HTMLInputElement>(null);

    const [text, setText] = useState("");
    const [settings, patch] = useKeptSettings(fromLink);
    /** Where the reader is, and in which text: a place in another text means nothing. */
    const [place, setPlace] = useState({ text: "", word: 0 });
    const [finished, setFinished] = useState<FinishedRun | null>(null);
    const [fileProblem, setFileProblem] = useState<ReaderFileFailureReason | null>(null);

    const { ref: stageRef, scrollToResult } = useResultScroll<HTMLDivElement>();
    const fullscreenEnabled = useFullscreenEnabled();

    // Not capped: a cut-off chapter reads as a whole one until its last line.
    const limit = useInputLimit(text.length, MAX_TEXT_LENGTH);
    const limitStatus = useInputLimitStatus(limit);

    const settledText = useDebouncedValue(text);
    const readable = settledText.length <= MAX_TEXT_LENGTH ? settledText : "";
    const words = useMemo(() => readWords(readable), [readable]);
    const stepSize = Number(settings.words);
    const frames = useMemo(() => buildFrames(words, stepSize), [words, stepSize]);
    const timeline = useMemo(
        () => buildTimeline(words, settings.smartPauses),
        [words, settings.smartPauses],
    );
    // Empty on the server and at hydration, so storage is never read there.
    const keptWord = useMemo(() => (readable === "" ? 0 : readPlace(readable)), [readable]);
    const resumed = place.text !== readable;
    const word = Math.min(resumed ? keptWord : place.word, Math.max(0, words.length - 1));
    const warmUpMs = Number(settings.warmUp) * 1000;

    const playback = usePlayback({
        frames,
        timeline,
        word,
        wpm: settings.wpm,
        warmUpMs,
        onMove: (next) => setPlace({ text: readable, word: next }),
        onPause: (at) => writePlace(readable, at),
        onFinish: (run) => {
            setFinished(run);
            setPlace({ text: readable, word: 0 });
            writePlace(readable, 0);
        },
    });

    const disabled = words.length === 0 || text !== settledText;

    function replaceText(next: string) {
        playback.reset();
        setText(next);
        setFinished(null);
        setFileProblem(null);
    }

    function moveTo(next: number) {
        setPlace({ text: readable, word: next });
        setFinished(null);

        if (!playback.playing) {
            writePlace(readable, next);
        }
    }

    function toggle() {
        if (disabled) {
            return;
        }

        if (playback.playing) {
            playback.pause();

            return;
        }

        setFinished(null);
        playback.play();
        // Focused so Space and the arrows work at once; the scroll is separate
        // because it knows when the stage is already in view.
        stageRef.current?.focus({ preventScroll: true });
        scrollToResult();
    }

    async function openFile(file: File | undefined) {
        if (file === undefined) {
            return;
        }

        const refused = checkTextFile(file);

        if (refused !== null) {
            setFileProblem(refused);

            return;
        }

        try {
            const opened = await openTextFile(file.name, new Uint8Array(await file.arrayBuffer()));

            if (opened.ok) {
                replaceText(opened.text);
            } else {
                setFileProblem(opened.reason);
            }
        } catch (caught) {
            logEvent("error", "speed_reader.open_failed", { error: describeError(caught) });
            toast.error(tErrors("unreadable"));
        }
    }

    function handleDoubleClick(event: MouseEvent<HTMLTextAreaElement>) {
        if (!disabled) {
            moveTo(wordAtOffset(words, event.currentTarget.selectionStart));
        }
    }

    function toggleFullscreen() {
        if (document.fullscreenElement !== null) {
            void document.exitFullscreen();

            return;
        }

        stageRef.current?.requestFullscreen({ navigationUI: "hide" }).catch(() => {
            toast.error(tErrors("fullscreenRefused"));
        });
    }

    const status: { tone: StatusTone; message: string } = (() => {
        if (limitStatus !== null) {
            return limitStatus;
        }

        if (fileProblem !== null) {
            return {
                tone: "error",
                message:
                    fileProblem === "too_large"
                        ? tErrors("too_large", { limit: byteLabel(MAX_FILE_BYTES) })
                        : tErrors(fileProblem),
            };
        }

        if (words.length === 0) {
            return { tone: "idle", message: t("statusEmpty") };
        }

        if (finished !== null) {
            return {
                tone: "success",
                message: t("statusFinished", {
                    words: finished.words,
                    wpm: Math.round((finished.words * 60_000) / finished.milliseconds),
                }),
            };
        }

        if (resumed && word > 0) {
            return { tone: "idle", message: t("statusResumed", { word: word + 1 }) };
        }

        return {
            tone: "idle",
            message: t("statusReady", {
                words: words.length,
                minutes: Math.max(1, Math.round(words.length / settings.wpm)),
                wpm: settings.wpm,
            }),
        };
    })();

    return (
        <Card className="[--card-spacing:--spacing(3)] sm:[--card-spacing:--spacing(6)]">
            <CardContent className="flex flex-col gap-4 sm:gap-6">
                <div className="flex flex-col gap-4">
                    <div className="grid gap-4 sm:grid-cols-2">
                        <OptionSlider
                            label={t("speedLabel")}
                            value={settings.wpm}
                            min={MIN_WPM}
                            max={MAX_WPM}
                            step={WPM_STEP}
                            display={t("speedValue", { wpm: settings.wpm })}
                            hint={t("speedHint")}
                            onChange={(wpm) => patch({ wpm })}
                        />
                        <div className="flex min-w-0 flex-col gap-1.5">
                            <Label id={wordsLabelId} className="text-muted-foreground text-xs">
                                {t("wordsLabel")}
                            </Label>
                            <SegmentedControl<WordsAtATime>
                                size="sm"
                                labelId={wordsLabelId}
                                layoutId="speed-reader-words"
                                value={settings.words}
                                onChange={(next) => patch({ words: next })}
                                options={WORDS_AT_A_TIME.map((value) => ({
                                    value,
                                    label: format.number(Number(value)),
                                }))}
                            />
                        </div>
                    </div>

                    <OptionsDisclosure>
                        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                            <OptionSelect<ReaderSize>
                                label={t("sizeLabel")}
                                value={settings.size}
                                values={READER_SIZES}
                                items={Object.fromEntries(
                                    READER_SIZES.map((value) => [value, t(`sizes.${value}`)]),
                                )}
                                onChange={(size) => patch({ size })}
                            />
                            <OptionSelect<WarmUp>
                                label={t("warmUpLabel")}
                                hint={t("warmUpHint")}
                                value={settings.warmUp}
                                values={WARM_UPS}
                                items={Object.fromEntries(
                                    WARM_UPS.map((value) => [
                                        value,
                                        t("warmUpValue", { seconds: Number(value) }),
                                    ]),
                                )}
                                onChange={(warmUp) => patch({ warmUp })}
                            />
                            <OptionSwitch
                                label={t("pausesLabel")}
                                hint={t("pausesHint")}
                                checked={settings.smartPauses}
                                onCheckedChange={(smartPauses) => patch({ smartPauses })}
                            />
                        </div>
                    </OptionsDisclosure>
                </div>

                <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                    <div className="flex min-w-0 flex-col gap-3">
                        <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
                            <StepLabel step={1} htmlFor={inputId}>
                                {t("textLabel")}
                            </StepLabel>
                            <div className="flex items-center gap-1.5 max-sm:flex-wrap">
                                <InputLimitMeter reading={limit} className="max-sm:w-full" />
                                <input
                                    ref={fileRef}
                                    type="file"
                                    accept={FILE_ACCEPT_ATTRIBUTE}
                                    tabIndex={-1}
                                    aria-hidden="true"
                                    className="hidden"
                                    onChange={(event) => {
                                        void openFile(event.target.files?.[0]);
                                        // Cleared so picking the same file twice still fires.
                                        event.target.value = "";
                                    }}
                                />
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={() => fileRef.current?.click()}
                                >
                                    <IconFolderOpen
                                        className="size-3.5"
                                        stroke={1.8}
                                        aria-hidden="true"
                                    />
                                    {t("openFile")}
                                </Button>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-sm"
                                    disabled={text === ""}
                                    aria-label={t("clear")}
                                    onClick={() => replaceText("")}
                                >
                                    <IconX className="size-4" stroke={1.9} aria-hidden="true" />
                                </Button>
                            </div>
                        </div>
                        <Textarea
                            id={inputId}
                            value={text}
                            onChange={(event) => replaceText(event.target.value)}
                            onDoubleClick={handleDoubleClick}
                            onDragOver={(event) => event.preventDefault()}
                            onDrop={(event) => {
                                const file = event.dataTransfer.files[0];

                                // Dragged text keeps the browser's own drop.
                                if (file !== undefined) {
                                    event.preventDefault();
                                    void openFile(file);
                                }
                            }}
                            placeholder={t("placeholder")}
                            spellCheck={false}
                            autoComplete="off"
                            aria-describedby={statusId}
                            className="bg-card/70 max-h-96 min-h-40 resize-y rounded-xl text-[0.9375rem] leading-6 lg:min-h-80"
                        />
                        <StatusStrip id={statusId} tone={status.tone} message={status.message} />
                        {text === "" ? (
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="self-start"
                                onClick={() => replaceText(t("sample"))}
                            >
                                <IconBook className="size-3.5" stroke={1.8} aria-hidden="true" />
                                {t("trySample")}
                            </Button>
                        ) : (
                            <p className="text-muted-foreground text-[0.6875rem] leading-[1.4]">
                                {t("textHint")}
                            </p>
                        )}
                    </div>

                    <div className="flex min-w-0 flex-col gap-3">
                        <div className="flex min-h-7 items-center">
                            <StepLabel step={2}>{t("readerLabel")}</StepLabel>
                        </div>
                        <ReaderStage
                            ref={stageRef}
                            words={words}
                            frame={frames[frameOfWord(frames, word)]}
                            word={word}
                            stepSize={stepSize}
                            wpm={settings.wpm}
                            size={settings.size}
                            remaining={remainingTime(
                                timeline,
                                word,
                                settings.wpm,
                                playback.elapsed,
                                warmUpMs,
                            )}
                            playing={playback.playing}
                            disabled={disabled}
                            fullscreenEnabled={fullscreenEnabled}
                            onToggle={toggle}
                            onMove={moveTo}
                            onWpm={(wpm) => patch({ wpm: clampWpm(wpm) })}
                            onFullscreen={toggleFullscreen}
                        />
                        {finished !== null && settings.wpm < MAX_WPM && (
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="self-center"
                                onClick={() => {
                                    patch({ wpm: clampWpm(settings.wpm + WPM_STEP) });
                                    toggle();
                                }}
                            >
                                {t("againFaster", { wpm: clampWpm(settings.wpm + WPM_STEP) })}
                            </Button>
                        )}
                    </div>
                </div>
            </CardContent>
        </Card>
    );
}
