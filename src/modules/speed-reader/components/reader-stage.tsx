"use client";

import {
    IconArrowsMaximize,
    IconChevronLeft,
    IconChevronRight,
    IconChevronsLeft,
    IconChevronsRight,
    IconMinus,
    IconPlayerPauseFilled,
    IconPlayerPlayFilled,
    IconPlayerSkipBack,
    IconPlus,
} from "@tabler/icons-react";
import { useFormatter, useTranslations } from "next-intl";
import { useId, type KeyboardEvent, type Ref } from "react";

import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils";
import { ToolbarIconButton } from "@/modules/tools/components/toolbar-icon-button";
import { CONTEXT_WORDS, MAX_WPM, MIN_WPM, SIZE_REM, WPM_STEP } from "../domain/constants";
import { fitFontSize, splitAtFocus } from "../domain/frames";
import { toClock } from "../domain/timing";
import { nextSentence, previousSentence, sentenceWindow } from "../domain/words";
import type { Frame, ReaderSize, Word } from "../types";

const SHORTCUTS = [
    ["play", ["Space"]],
    ["word", ["←", "→"]],
    ["sentence", ["Shift", "←", "→"]],
    ["speed", ["↑", "↓"]],
    ["fullScreen", ["F"]],
    ["restart", ["R"]],
] as const;

type ReaderStageProps = {
    ref?: Ref<HTMLDivElement>;
    words: readonly Word[];
    frame: Frame | undefined;
    word: number;
    /** The words on screen at once, so a step back covers what a step forward did. */
    stepSize: number;
    wpm: number;
    size: ReaderSize;
    remaining: number;
    playing: boolean;
    disabled: boolean;
    fullscreenEnabled: boolean;
    onToggle: () => void;
    onMove: (word: number) => void;
    onWpm: (wpm: number) => void;
    onFullscreen: () => void;
};

/** The word, the sentence it sits in, and the controls that move through the text. */
export function ReaderStage({
    ref,
    words,
    frame,
    word,
    stepSize,
    wpm,
    size,
    remaining,
    playing,
    disabled,
    fullscreenEnabled,
    onToggle,
    onMove,
    onWpm,
    onFullscreen,
}: ReaderStageProps) {
    const t = useTranslations("speedReader.reader");
    const format = useFormatter();
    const progressId = useId();

    const shown = frame === undefined ? [] : words.slice(frame.start, frame.end);
    const split = splitAtFocus(shown.map((entry) => entry.text));
    const context = sentenceWindow(words, word, CONTEXT_WORDS);
    const clock = toClock(remaining);

    const move = (next: number) => onMove(Math.min(words.length - 1, Math.max(0, next)));
    const back = () => move(word - stepSize);
    const forward = () => move(frame?.end ?? word + 1);

    function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
        // The progress slider has arrow keys of its own.
        if (
            disabled ||
            event.ctrlKey ||
            event.metaKey ||
            event.altKey ||
            event.target instanceof HTMLInputElement
        ) {
            return;
        }

        const actions: Record<string, () => void> = {
            k: onToggle,
            ArrowLeft: event.shiftKey ? () => move(previousSentence(words, word)) : back,
            ArrowRight: event.shiftKey ? () => move(nextSentence(words, word)) : forward,
            ArrowUp: () => onWpm(wpm + WPM_STEP),
            ArrowDown: () => onWpm(wpm - WPM_STEP),
            f: onFullscreen,
            r: () => move(0),
            Home: () => move(0),
        };

        // Space on a focused button already presses that button.
        if (event.key === " " && !(event.target instanceof HTMLButtonElement)) {
            event.preventDefault();
            onToggle();

            return;
        }

        const action = actions[event.key.length === 1 ? event.key.toLowerCase() : event.key];

        if (action !== undefined) {
            event.preventDefault();
            action();
        }
    }

    return (
        <div
            ref={ref}
            role="group"
            tabIndex={0}
            aria-label={t("stageLabel")}
            onKeyDown={handleKeyDown}
            className={cn(
                "bg-card ring-border focus-visible:ring-ring flex min-w-0 scroll-mt-24 flex-col gap-3 rounded-xl p-3 ring-1 outline-none ring-inset focus-visible:ring-2 sm:p-4",
                "[&:fullscreen]:justify-center [&:fullscreen]:rounded-none [&:fullscreen]:p-6 sm:[&:fullscreen]:p-12",
            )}
        >
            {/* Not a live region: hundreds of words a minute would bury a screen
                reader. The whole text is in the box beside it. */}
            <button
                type="button"
                tabIndex={-1}
                disabled={disabled}
                onClick={onToggle}
                aria-label={playing ? t("pause") : t("play")}
                className="@container flex min-h-44 w-full cursor-pointer flex-col justify-center overflow-hidden disabled:cursor-default sm:min-h-56"
            >
                {frame === undefined ? (
                    <span className="text-muted-foreground px-4 text-center text-sm leading-normal">
                        {t("empty")}
                    </span>
                ) : (
                    <span
                        aria-hidden="true"
                        style={{
                            fontSize: fitFontSize(split, SIZE_REM[size]),
                            gridTemplateColumns:
                                split.focus === ""
                                    ? "minmax(0,1fr)"
                                    : "minmax(0,38fr) auto minmax(0,62fr)",
                        }}
                        // `whitespace-pre` keeps the space between two words that
                        // fall in different columns.
                        className="grid w-full leading-[1.6] font-medium whitespace-pre"
                    >
                        {split.focus === "" ? (
                            <bdi className="text-center">{split.before}</bdi>
                        ) : (
                            <>
                                <span className="text-right">{split.before}</span>
                                <span className="text-primary before:bg-border after:bg-border relative before:absolute before:-top-3 before:left-1/2 before:h-3 before:w-px after:absolute after:-bottom-3 after:left-1/2 after:h-3 after:w-px">
                                    {split.focus}
                                </span>
                                <span className="text-left">{split.after}</span>
                            </>
                        )}
                    </span>
                )}
            </button>

            {/* A fixed two lines, so the controls never jump as sentences change length. */}
            <p className="text-muted-foreground h-[3.2em] overflow-hidden text-center text-sm leading-[1.6] text-balance">
                {words.slice(context.start, context.end).map((entry, index) => {
                    const at = context.start + index;
                    const current = frame !== undefined && at >= frame.start && at < frame.end;

                    return (
                        <span key={at}>
                            <button
                                type="button"
                                tabIndex={-1}
                                onClick={() => move(at)}
                                className={cn(
                                    "cursor-pointer rounded px-0.5",
                                    current && "bg-primary/10 text-foreground font-medium",
                                )}
                            >
                                {entry.text}
                            </button>{" "}
                        </span>
                    );
                })}
            </p>

            <div className="flex min-w-0 flex-col gap-2">
                <span id={progressId} className="sr-only">
                    {t("progressLabel")}
                </span>
                <Slider
                    aria-labelledby={progressId}
                    value={[word]}
                    min={0}
                    max={Math.max(1, words.length - 1)}
                    disabled={disabled}
                    onValueChange={(next) => move(Array.isArray(next) ? (next[0] ?? 0) : next)}
                />
                <div className="text-muted-foreground flex flex-wrap justify-between gap-x-3 text-xs tabular-nums">
                    <span>
                        {t("position", {
                            word: words.length === 0 ? 0 : word + 1,
                            total: words.length,
                        })}
                    </span>
                    <span>
                        {t("timeLeft", {
                            minutes: format.number(clock.minutes),
                            seconds: format.number(clock.seconds, { minimumIntegerDigits: 2 }),
                        })}
                    </span>
                </div>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 sm:justify-between">
                <div className="flex items-center gap-0.5">
                    <ToolbarIconButton
                        label={t("restart")}
                        shortcut="R"
                        Icon={IconPlayerSkipBack}
                        disabled={disabled}
                        onClick={() => move(0)}
                    />
                    <ToolbarIconButton
                        label={t("previousSentence")}
                        shortcut="Shift ←"
                        Icon={IconChevronsLeft}
                        disabled={disabled}
                        onClick={() => move(previousSentence(words, word))}
                    />
                    <ToolbarIconButton
                        label={t("previousWord")}
                        shortcut="←"
                        Icon={IconChevronLeft}
                        disabled={disabled}
                        onClick={back}
                    />
                    <Button
                        type="button"
                        disabled={disabled}
                        onClick={onToggle}
                        className="mx-1 h-10 min-w-24 px-4"
                    >
                        {playing ? (
                            <IconPlayerPauseFilled className="size-4" aria-hidden="true" />
                        ) : (
                            <IconPlayerPlayFilled className="size-4" aria-hidden="true" />
                        )}
                        {playing ? t("pause") : t("play")}
                    </Button>
                    <ToolbarIconButton
                        label={t("nextWord")}
                        shortcut="→"
                        Icon={IconChevronRight}
                        disabled={disabled}
                        onClick={forward}
                    />
                    <ToolbarIconButton
                        label={t("nextSentence")}
                        shortcut="Shift →"
                        Icon={IconChevronsRight}
                        disabled={disabled}
                        onClick={() => move(nextSentence(words, word))}
                    />
                </div>

                <div className="flex items-center gap-0.5">
                    <ToolbarIconButton
                        label={t("slower")}
                        shortcut="↓"
                        Icon={IconMinus}
                        disabled={wpm <= MIN_WPM}
                        onClick={() => onWpm(wpm - WPM_STEP)}
                    />
                    <span className="min-w-20 text-center text-sm font-medium tabular-nums">
                        {t("wpm", { wpm })}
                    </span>
                    <ToolbarIconButton
                        label={t("faster")}
                        shortcut="↑"
                        Icon={IconPlus}
                        disabled={wpm >= MAX_WPM}
                        onClick={() => onWpm(wpm + WPM_STEP)}
                    />
                    {fullscreenEnabled && (
                        <ToolbarIconButton
                            label={t("fullScreen")}
                            shortcut="F"
                            Icon={IconArrowsMaximize}
                            disabled={disabled}
                            onClick={onFullscreen}
                        />
                    )}
                </div>
            </div>

            <ul className="text-muted-foreground hidden flex-wrap justify-center gap-x-4 gap-y-1.5 border-t pt-3 text-xs sm:flex">
                {SHORTCUTS.map(([name, keys]) => (
                    <li key={name} className="flex items-center gap-1">
                        {keys.map((key) => (
                            <kbd
                                key={key}
                                className="bg-muted border-border rounded border px-1.5 font-mono text-[0.6875rem] leading-5"
                            >
                                {key}
                            </kbd>
                        ))}
                        <span className="ml-0.5">{t(`shortcuts.${name}`)}</span>
                    </li>
                ))}
            </ul>
        </div>
    );
}
