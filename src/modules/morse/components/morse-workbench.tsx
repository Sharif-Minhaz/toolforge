"use client";

import {
    IconArrowsExchange,
    IconClipboardCheck,
    IconDownload,
    IconSparkles,
    IconX,
} from "@tabler/icons-react";
import { useFormatter, useTranslations } from "next-intl";
import { useId, useState } from "react";
import { toast } from "sonner";

import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { cn } from "@/lib/utils";
import { describeError, logEvent } from "@/modules/observability/domain/logger";
import { InputLimitMeter, useInputLimit } from "@/modules/tools/components/input-limit-meter";
import { SegmentedControl } from "@/modules/tools/components/segmented-control";
import { StatusStrip, type StatusTone } from "@/modules/tools/components/status-strip";
import { RESULT_TRAY, StepLabel } from "@/modules/tools/components/workbench-step";
import { copyText, type CopyResult } from "@/modules/tools/domain/clipboard";
import { saveFile } from "@/modules/tools/domain/file-saver";
import { describeText } from "@/modules/tools/domain/text-stats";
import { MAX_MORSE_INPUT_LENGTH, MORSE_SAMPLE } from "../domain/constants";
import { convertMorse } from "../domain/convert";
import { createMorseExportFile } from "../domain/export";
import {
    MORSE_DIRECTIONS,
    type MorseDirection,
    type MorsePlaybackSettings,
    type MorseResult,
} from "../types";
import { MorsePlayer } from "./morse-player";

type MorseWorkbenchProps = {
    initialText: string;
    initialDirection: MorseDirection;
    initialPlayback: MorsePlaybackSettings;
};

export function MorseWorkbench({
    initialText,
    initialDirection,
    initialPlayback,
}: MorseWorkbenchProps) {
    const t = useTranslations("morse.workbench");
    const tToast = useTranslations("morse.toast");
    const tErrors = useTranslations("morse.errors");
    const formatter = useFormatter();

    const inputId = useId();
    const outputId = useId();
    const statusId = useId();
    const directionLabelId = useId();

    const [text, setText] = useState(initialText);
    const [direction, setDirection] = useState<MorseDirection>(initialDirection);

    // Not capped: a message is pasted whole, and a trimmed one silently loses its
    // end. `convertMorse` refuses past the ceiling instead.
    const inputLimit = useInputLimit(text.length, MAX_MORSE_INPUT_LENGTH);

    // Only the typed value settles; the direction switch applies at once.
    const settledText = useDebouncedValue(text);
    const pending = settledText !== text;

    // Pure and deterministic, so the server-rendered pass already carries the
    // result and hydration has nothing to reconcile.
    const result = convertMorse(settledText, direction);
    const converted = result.ok ? result.text : "";
    const inputStats = describeText(settledText);

    // What the sounder plays: the code itself, whichever box it is in.
    const playable = !result.ok ? "" : direction === "to-morse" ? result.text : settledText;

    const status = describeStatus(result);

    function describeStatus(current: MorseResult): { tone: StatusTone; message: string } {
        if (!current.ok) {
            return {
                tone: "error",
                message: tErrors("tooLong", { max: formatter.number(MAX_MORSE_INPUT_LENGTH) }),
            };
        }

        if (settledText.trim().length === 0) {
            return { tone: "idle", message: t("statusEmpty") };
        }

        if (current.notice === "not_morse") {
            return { tone: "warning", message: t("notices.notMorse") };
        }

        if (current.notice === "looks_like_morse") {
            return { tone: "warning", message: t("notices.looksLikeMorse") };
        }

        if (current.skippedCount > 0) {
            return {
                tone: "warning",
                message: t(direction === "to-morse" ? "skipped.encode" : "skipped.decode", {
                    count: current.skippedCount,
                    list: current.skipped.join(" "),
                }),
            };
        }

        return {
            tone: "success",
            message: t(`statusReady.${direction}`, {
                characters: formatter.number(current.stats.characters),
            }),
        };
    }

    // Swapping hands the result back as the input, so the reader can check a
    // translation by running it the other way. Done from the settled result, so
    // it never takes a half-typed input's stale output.
    function handleSwap() {
        setText(converted);
        setDirection((current) => (current === "to-morse" ? "to-text" : "to-morse"));
    }

    function handleSample() {
        setText(direction === "to-morse" ? MORSE_SAMPLE.text : MORSE_SAMPLE.morse);
    }

    function reportCopyFailure(failure: Extract<CopyResult, { ok: false }>) {
        const message =
            failure.reason === "empty"
                ? tToast("copyFailedEmpty")
                : failure.reason === "unsupported"
                  ? tToast("copyFailedUnsupported")
                  : tToast("copyFailedDenied");

        toast.error(message);
    }

    async function handleCopy() {
        const copied = await copyText(converted);

        if (!copied.ok) {
            reportCopyFailure(copied);

            return;
        }

        toast.success(tToast("copied"));
    }

    function handleDownload() {
        const exported = createMorseExportFile({
            content: converted,
            direction,
            generatedAt: new Date(),
        });

        try {
            saveFile(exported);
            toast.success(tToast("downloaded", { filename: exported.filename }));
        } catch (caught) {
            logEvent("error", "morse.download_failed", { error: describeError(caught) });
            toast.error(tToast("downloadFailed"));
        }
    }

    // Morse is dots and dashes; set in the mono face so the columns of a long
    // message line up and `.` and `-` are not squeezed together.
    const inputMono = direction === "to-text";
    const outputMono = direction === "to-morse";

    return (
        <Card className="[--card-spacing:--spacing(3)] sm:[--card-spacing:--spacing(6)]">
            <CardContent className="flex flex-col gap-4 sm:gap-6">
                <div className="flex flex-col gap-2">
                    <Label id={directionLabelId} className="text-muted-foreground text-xs">
                        {t("directionLabel")}
                    </Label>
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                        <div className="min-w-0 flex-1">
                            <SegmentedControl<MorseDirection>
                                labelId={directionLabelId}
                                layoutId="morse-direction-indicator"
                                value={direction}
                                onChange={setDirection}
                                options={MORSE_DIRECTIONS.map((value) => ({
                                    value,
                                    label: t(`directions.${value}`),
                                }))}
                            />
                        </div>
                        <Button
                            variant="outline"
                            onClick={handleSwap}
                            // A tooltip, not an aria-label: the accessible name
                            // has to contain the word the button shows.
                            title={t("swapLabel")}
                            className="h-10 shrink-0 self-start sm:self-auto"
                        >
                            <IconArrowsExchange
                                className="size-4"
                                stroke={1.8}
                                aria-hidden="true"
                            />
                            {t("swap")}
                        </Button>
                    </div>
                    <p className="text-muted-foreground max-w-[68ch] text-[0.6875rem] leading-[1.4]">
                        {t(`directionHints.${direction}`)}
                    </p>
                </div>

                {/* Step 1 beside step 2 on a wide screen; stacked on a narrow one. */}
                <div className="grid gap-4 lg:grid-cols-2">
                    <div className="flex min-w-0 flex-col gap-3">
                        <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
                            <StepLabel step={1} htmlFor={inputId}>
                                {t(`inputLabels.${direction}`)}
                            </StepLabel>
                            <div className="flex items-center gap-1.5 max-sm:flex-wrap">
                                <InputLimitMeter reading={inputLimit} className="max-sm:w-full" />
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={handleSample}
                                    title={t("sampleLabel")}
                                    className="text-muted-foreground hover:text-foreground"
                                >
                                    <IconSparkles
                                        className="size-3.5"
                                        stroke={1.8}
                                        aria-hidden="true"
                                    />
                                    {t("sample")}
                                </Button>
                                <button
                                    type="button"
                                    onClick={() => setText("")}
                                    disabled={text.length === 0}
                                    aria-label={t("clear")}
                                    className={cn(
                                        buttonVariants({ variant: "ghost", size: "icon-sm" }),
                                        "text-muted-foreground hover:text-foreground",
                                    )}
                                >
                                    <IconX className="size-4" stroke={1.9} aria-hidden="true" />
                                </button>
                            </div>
                        </div>
                        <Textarea
                            id={inputId}
                            value={text}
                            onChange={(event) => setText(event.target.value)}
                            placeholder={t(`placeholders.${direction}`)}
                            spellCheck={false}
                            autoComplete="off"
                            className={cn(
                                "bg-card/70 max-h-96 min-h-40 resize-y rounded-xl text-[0.9375rem] leading-7",
                                inputMono && "font-mono",
                            )}
                        />
                        <p
                            className={cn(
                                "text-muted-foreground font-mono text-[0.6875rem] tabular-nums",
                                "transition-opacity duration-200",
                                pending && "opacity-55",
                            )}
                        >
                            {t("stats", {
                                characters: formatter.number(inputStats.characters),
                                words: formatter.number(inputStats.words),
                                lines: formatter.number(inputStats.lines),
                            })}
                        </p>
                    </div>

                    <div className={RESULT_TRAY}>
                        <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
                            <StepLabel step={2} htmlFor={outputId}>
                                {t(`outputLabels.${direction}`)}
                            </StepLabel>

                            <div className="flex items-center gap-1.5 max-sm:flex-wrap">
                                <Button
                                    size="sm"
                                    onClick={handleCopy}
                                    disabled={converted.length === 0}
                                >
                                    <IconClipboardCheck
                                        className="size-3.5"
                                        stroke={1.8}
                                        aria-hidden="true"
                                    />
                                    {t("copy")}
                                </Button>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={handleDownload}
                                    disabled={converted.length === 0}
                                >
                                    <IconDownload
                                        className="size-3.5"
                                        stroke={1.8}
                                        aria-hidden="true"
                                    />
                                    {t("download")}
                                </Button>
                            </div>
                        </div>

                        <Textarea
                            id={outputId}
                            readOnly
                            value={converted}
                            placeholder={t("outputPlaceholder")}
                            spellCheck={false}
                            aria-describedby={statusId}
                            // Dimmed rather than emptied while the debounce
                            // settles, so the panel never flashes.
                            className={cn(
                                "bg-card max-h-96 min-h-40 resize-y rounded-lg text-[0.9375rem] leading-7",
                                "transition-opacity duration-200",
                                outputMono && "font-mono",
                                pending && "opacity-55",
                            )}
                        />

                        <StatusStrip
                            id={statusId}
                            tone={status.tone}
                            message={status.message}
                            className={cn(
                                "transition-opacity duration-200",
                                pending && "opacity-55",
                            )}
                        />
                    </div>
                </div>

                <MorsePlayer
                    morse={playable}
                    shareText={text}
                    direction={direction}
                    initialPlayback={initialPlayback}
                    pending={pending}
                />
            </CardContent>
        </Card>
    );
}
