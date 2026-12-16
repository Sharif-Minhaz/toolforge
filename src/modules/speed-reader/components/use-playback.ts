"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";

import { frameOfWord } from "../domain/frames";
import { frameDuration, warmedDuration } from "../domain/timing";
import type { Frame } from "../types";

/**
 * How much of a late timer the next frame may make up. A busy main thread runs
 * a few milliseconds behind on every frame, which at 1000 WPM is a visibly
 * slower reader; a longer gap is a tab that was asleep, and racing to catch up
 * from that would skip words.
 */
const MAX_CATCH_UP_MS = 60;

export type FinishedRun = { readonly words: number; readonly milliseconds: number };

type PlaybackInput = {
    readonly frames: readonly Frame[];
    readonly timeline: Float64Array;
    readonly word: number;
    readonly wpm: number;
    readonly warmUpMs: number;
    readonly onMove: (word: number) => void;
    readonly onPause: (word: number) => void;
    readonly onFinish: (run: FinishedRun) => void;
};

/** The clock: turns frames at the pace the timeline sets, and nothing else. */
export function usePlayback({
    frames,
    timeline,
    word,
    wpm,
    warmUpMs,
    onMove,
    onPause,
    onFinish,
}: PlaybackInput) {
    const [playing, setPlaying] = useState(false);
    /** Time really spent playing since the run began; the warm-up climbs along it. */
    const [elapsed, setElapsed] = useState(0);
    const dueAt = useRef(0);
    const wordsShown = useRef(0);

    const position = frameOfWord(frames, word);
    // `at`, so the type admits there is no frame: the box is empty on load.
    const frame = frames.at(position);

    const turn = useEffectEvent((spent: number) => {
        // Never true here, but not redundant: React Compiler compares what a
        // closure reads during render, so an unguarded `frame.end` runs on load.
        if (frame === undefined) {
            return;
        }

        wordsShown.current += frame.end - frame.start;

        const next = frames[position + 1];

        if (next === undefined) {
            setPlaying(false);
            onFinish({ words: wordsShown.current, milliseconds: elapsed + spent });
            wordsShown.current = 0;
            setElapsed(0);

            return;
        }

        setElapsed(elapsed + spent);
        onMove(next.start);
    });

    useEffect(() => {
        if (!playing || frame === undefined) {
            return;
        }

        const now = performance.now();
        const late = dueAt.current === 0 ? 0 : Math.max(0, now - dueAt.current);
        const wait = Math.max(
            0,
            warmedDuration(frameDuration(timeline, frame, wpm), elapsed, warmUpMs) -
                Math.min(late, MAX_CATCH_UP_MS),
        );
        const timer = window.setTimeout(() => turn(performance.now() - now), wait);

        dueAt.current = now + wait;

        return () => window.clearTimeout(timer);
    }, [playing, frame, timeline, wpm, warmUpMs, elapsed]);

    const pause = useEffectEvent(() => {
        if (playing) {
            setPlaying(false);
            onPause(word);
        }
    });

    // Words shown to a hidden tab are words missed. Leaving the page hides it
    // without unmounting, so the cleanup stops the reader too.
    useEffect(() => {
        const onHidden = () => {
            if (document.visibilityState === "hidden") {
                pause();
            }
        };

        document.addEventListener("visibilitychange", onHidden);

        return () => {
            document.removeEventListener("visibilitychange", onHidden);
            setPlaying(false);
        };
    }, []);

    // A phone nobody touches for a minute turns its screen off mid-sentence.
    useEffect(() => {
        if (!playing || !("wakeLock" in navigator)) {
            return;
        }

        const request = navigator.wakeLock.request("screen").catch(() => null);

        return () => {
            void request.then((lock) => lock?.release());
        };
    }, [playing]);

    return {
        playing,
        elapsed,
        play() {
            dueAt.current = 0;
            setPlaying(true);
        },
        pause() {
            setPlaying(false);
            onPause(word);
        },
        /** A different text: the run so far no longer means anything. */
        reset() {
            setPlaying(false);
            setElapsed(0);
            wordsShown.current = 0;
        },
    };
}
