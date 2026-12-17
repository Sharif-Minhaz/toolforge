import type { Word } from "../types";
import { splitClusters } from "@/modules/tools/domain/clusters";
import { MAX_WORD_CLUSTERS } from "./constants";

/** Closing quotes and brackets may follow the stop that ends a sentence. */
const SENTENCE_END = /[.!?…।॥؟。！？]["'”’»)\]]*$/u;

const ONLY_FULL_STOP = /[^.!?…।॥؟。！？]\.["'”’»)\]]*$/u;

/** Words whose full stop ends the abbreviation, not the sentence. */
const ABBREVIATIONS = new Set([
    "mr.",
    "mrs.",
    "ms.",
    "dr.",
    "prof.",
    "st.",
    "vs.",
    "e.g.",
    "i.e.",
    "no.",
    "fig.",
    "approx.",
    "ডা.",
    "মো.",
    "মোঃ",
    "ড.",
]);

/** `J.` in `J. Smith`: one capital and a stop. */
const INITIAL = /^["'“‘(]*\p{Lu}\.$/u;

export function endsSentence(word: string): boolean {
    if (!SENTENCE_END.test(word)) {
        return false;
    }

    if (!ONLY_FULL_STOP.test(word)) {
        return true;
    }

    return !ABBREVIATIONS.has(word.toLowerCase().replace(/^["'“‘(]+/u, "")) && !INITIAL.test(word);
}

/** Cuts an unbroken run into pieces short enough to show, keeping each piece's offsets. */
function pieces(text: string, start: number): { text: string; start: number; end: number }[] {
    // Cheap test first: a cluster is at least one code unit.
    if (text.length <= MAX_WORD_CLUSTERS) {
        return [{ text, start, end: start + text.length }];
    }

    const clusters = splitClusters(text);
    const out: { text: string; start: number; end: number }[] = [];
    let offset = start;

    for (let index = 0; index < clusters.length; index += MAX_WORD_CLUSTERS) {
        const piece = clusters.slice(index, index + MAX_WORD_CLUSTERS).join("");

        out.push({ text: piece, start: offset, end: offset + piece.length });
        offset += piece.length;
    }

    return out;
}

/** The text as the words it will be read in, each knowing where it came from. */
export function readWords(text: string): Word[] {
    const found = [...text.matchAll(/\S+/gu)];
    const words: Word[] = [];
    let sentence = 0;

    found.forEach((match, index) => {
        const end = match.index + match[0].length;
        const next = found[index + 1];
        const gap = next === undefined ? "" : text.slice(end, next.index);
        const endsParagraph =
            next === undefined || /(?:\r\n|\r|\n)[^\S\r\n]*(?:\r\n|\r|\n)/u.test(gap);
        const cut = pieces(match[0], match.index);

        cut.forEach((piece, position) => {
            words.push({
                ...piece,
                sentence,
                endsParagraph: endsParagraph && position === cut.length - 1,
            });
        });

        if (endsParagraph || endsSentence(match[0])) {
            sentence += 1;
        }
    });

    return words;
}

/** The word at, or next after, a caret position; the last word when nothing follows. */
export function wordAtOffset(words: readonly Word[], offset: number): number {
    let low = 0;
    let high = words.length - 1;

    while (low < high) {
        const middle = (low + high) >> 1;

        if (words[middle].end <= offset) {
            low = middle + 1;
        } else {
            high = middle;
        }
    }

    return Math.max(0, low);
}

/** The words of the current sentence, held to a window when the sentence runs on. */
export function sentenceWindow(
    words: readonly Word[],
    index: number,
    reach: number,
): { readonly start: number; readonly end: number } {
    const current = words[index];

    if (current === undefined) {
        return { start: 0, end: 0 };
    }

    let start = index;
    let end = index + 1;

    while (start > 0 && index - start < reach && words[start - 1].sentence === current.sentence) {
        start -= 1;
    }

    while (end < words.length && end - index <= reach && words[end].sentence === current.sentence) {
        end += 1;
    }

    return { start, end };
}

function sentenceStart(words: readonly Word[], index: number): number {
    let start = index;

    while (start > 0 && words[start - 1].sentence === words[index].sentence) {
        start -= 1;
    }

    return start;
}

/** Back to the start of this sentence, or of the one before when already there. */
export function previousSentence(words: readonly Word[], index: number): number {
    if (words.length === 0) {
        return 0;
    }

    const start = sentenceStart(words, index);

    return start < index || start === 0 ? start : sentenceStart(words, start - 1);
}

/** The first word of the next sentence; stays put in the last one. */
export function nextSentence(words: readonly Word[], index: number): number {
    for (let next = index + 1; next < words.length; next += 1) {
        if (words[next].sentence !== words[index].sentence) {
            return next;
        }
    }

    return index;
}
