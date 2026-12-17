import type { Frame, Word } from "../types";
import { splitClusters } from "@/modules/tools/domain/clusters";
import { MAX_WPM, MIN_WPM, WARM_UP_START, WPM_STEP } from "./constants";
import { endsSentence } from "./words";

export function clampWpm(value: number): number {
    const stepped = Math.round(value / WPM_STEP) * WPM_STEP;

    return Math.min(MAX_WPM, Math.max(MIN_WPM, stepped));
}

/** Letters past this many each hold a word on screen a little longer. */
const EASY_LETTERS = 7;

/** How long a word is held against a plain one, before the average is put right. */
function rawWeight(word: Word): number {
    const letters = splitClusters(word.text).length;
    let weight = 1 + Math.max(0, letters - EASY_LETTERS) * 0.06;

    if (/\p{N}/u.test(word.text)) {
        weight += 0.3;
    }

    if (word.endsParagraph) {
        weight += 1.4;
    } else if (endsSentence(word.text)) {
        weight += 1;
    } else if (/[,;:،؛—–][”"’')\]]*$/u.test(word.text)) {
        weight += 0.4;
    }

    return weight;
}

/**
 * When each word starts, counted in words: entry `i` is how many words' worth
 * of time has passed before word `i`, and the last entry is the total.
 *
 * The pauses are paid for by the plain words around them. The weights are
 * scaled to average exactly one, so a text at 300 WPM takes the time 300 WPM
 * says it does, pauses and all. Adding pauses on top is the usual way, and it
 * makes the number on the dial untrue.
 */
export function buildTimeline(words: readonly Word[], smartPauses: boolean): Float64Array {
    const timeline = new Float64Array(words.length + 1);
    const weights = smartPauses ? words.map(rawWeight) : words.map(() => 1);
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    const scale = total === 0 ? 1 : words.length / total;

    for (let index = 0; index < words.length; index += 1) {
        timeline[index + 1] = timeline[index] + weights[index] * scale;
    }

    return timeline;
}

/** A frame's length at full speed, in milliseconds. */
export function frameDuration(timeline: Float64Array, frame: Frame, wpm: number): number {
    return ((timeline[frame.end] - timeline[frame.start]) * 60_000) / wpm;
}

/**
 * How long `amount` milliseconds of full-speed reading really takes, starting
 * `elapsed` milliseconds in, when the first `warmUp` milliseconds climb in a
 * straight line from `WARM_UP_START` to full speed.
 *
 * Solved rather than stepped, so one frame, the rest of the text, and the time
 * left on screen all come from the same formula and add up.
 */
export function warmedDuration(amount: number, elapsed: number, warmUp: number): number {
    if (warmUp <= 0 || elapsed >= warmUp) {
        return amount;
    }

    const climb = (1 - WARM_UP_START) / (2 * warmUp);
    const done = (time: number) => WARM_UP_START * time + climb * time * time;
    const target = done(elapsed) + amount;
    const whole = done(warmUp);

    if (target >= whole) {
        return warmUp - elapsed + (target - whole);
    }

    const root = Math.sqrt(WARM_UP_START * WARM_UP_START + 4 * climb * target);

    return (root - WARM_UP_START) / (2 * climb) - elapsed;
}

/** Milliseconds left from a word to the end. */
export function remainingTime(
    timeline: Float64Array,
    word: number,
    wpm: number,
    elapsed: number,
    warmUp: number,
): number {
    const left = timeline[timeline.length - 1] - timeline[Math.min(word, timeline.length - 1)];

    return warmedDuration((left * 60_000) / wpm, elapsed, warmUp);
}

/** Minutes and seconds, rounded up so a running clock never says 0:00 with words left. */
export function toClock(milliseconds: number): {
    readonly minutes: number;
    readonly seconds: number;
} {
    const total = Math.max(0, Math.ceil(milliseconds / 1000));

    return { minutes: Math.floor(total / 60), seconds: total % 60 };
}
