import type { FocusSplit, Frame, Word } from "../types";
import { splitClusters } from "@/modules/tools/domain/clusters";
import { FOCUS_POSITION } from "./constants";

/** Groups of up to `size` words. A frame never runs past the end of a sentence. */
export function buildFrames(words: readonly Word[], size: number): Frame[] {
    const frames: Frame[] = [];
    let start = 0;

    while (start < words.length) {
        let end = start + 1;

        while (
            end < words.length &&
            end - start < size &&
            words[end].sentence === words[start].sentence
        ) {
            end += 1;
        }

        frames.push({ start, end });
        start = end;
    }

    return frames;
}

/** Which frame holds a word. The place is kept as a word, so changing the size never loses it. */
export function frameOfWord(frames: readonly Frame[], word: number): number {
    let low = 0;
    let high = frames.length - 1;

    while (low < high) {
        const middle = (low + high) >> 1;

        if (frames[middle].end <= word) {
            low = middle + 1;
        } else {
            high = middle;
        }
    }

    return Math.max(0, low);
}

/**
 * Scripts whose letters change shape against their neighbours. A coloured
 * letter in its own element would be drawn in its isolated form, so these are
 * shown whole.
 */
const JOINING_SCRIPT =
    /[\p{Script=Arabic}\p{Script=Syriac}\p{Script=Mongolian}\p{Script=Nko}\p{Script=Thaana}]/u;

/**
 * Which letter of a word the eye takes it in from: a little left of the middle.
 * The steps are the ones RSVP readers have settled on.
 */
export function focusLetter(length: number): number {
    if (length <= 1) {
        return 0;
    }

    if (length <= 5) {
        return 1;
    }

    if (length <= 9) {
        return 2;
    }

    return length <= 13 ? 3 : 4;
}

const IS_LETTER = /[\p{L}\p{N}]/u;

export function splitAtFocus(texts: readonly string[]): FocusSplit {
    const whole = texts.join(" ");

    if (texts.length === 0 || JOINING_SCRIPT.test(whole)) {
        return { before: whole, focus: "", after: "" };
    }

    const middle = Math.floor((texts.length - 1) / 2);
    const clusters = splitClusters(texts[middle]);
    const first = clusters.findIndex((cluster) => IS_LETTER.test(cluster));
    const last = clusters.findLastIndex((cluster) => IS_LETTER.test(cluster));
    // Quotes and brackets are not part of the word the eye is measuring.
    const at = first === -1 ? 0 : first + focusLetter(last - first + 1);
    const lead = texts.slice(0, middle).map((text) => `${text} `);
    const tail = texts.slice(middle + 1).map((text) => ` ${text}`);

    return {
        before: lead.join("") + clusters.slice(0, at).join(""),
        focus: clusters[at] ?? "",
        after: clusters.slice(at + 1).join("") + tail.join(""),
    };
}

/** How wide a letter is, against the font size. Generous, so a wide word still fits. */
const LETTER_WIDTH = 0.66;

/**
 * The font size that keeps a frame on the stage: the chosen size, or less when
 * the longer side of the word would not fit. `cqw` is a share of the stage's
 * own width, so the browser settles it and nothing is measured here.
 */
export function fitFontSize(split: FocusSplit, rem: number): string {
    const before = splitClusters(split.before).length;
    const after = splitClusters(split.after).length;
    const widest =
        split.focus === ""
            ? before
            : Math.max((before + 0.5) / FOCUS_POSITION, (after + 0.5) / (1 - FOCUS_POSITION));
    const share = 100 / (Math.max(1, widest) * LETTER_WIDTH);

    return `min(${rem}rem, ${share.toFixed(2)}cqw)`;
}
