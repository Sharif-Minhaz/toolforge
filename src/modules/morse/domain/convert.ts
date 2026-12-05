import { describeText } from "@/modules/tools/domain/text-stats";
import type { MorseDirection, MorseNotice, MorseResult } from "../types";
import { MAX_MORSE_INPUT_LENGTH } from "./constants";
import { decodeMorse, looksLikeMorse } from "./decode";
import { encodeMorse } from "./encode";

/**
 * The one entry point the page, the island and the MCP adapter all call. Pure
 * and deterministic, so the server-rendered pass already holds the result.
 */
export function convertMorse(text: string, direction: MorseDirection): MorseResult {
    if (text.length > MAX_MORSE_INPUT_LENGTH) {
        return { ok: false, reason: "too_long" };
    }

    const {
        text: converted,
        skipped,
        skippedCount,
    } = direction === "to-morse" ? encodeMorse(text) : decodeMorse(text);

    return {
        ok: true,
        text: converted,
        stats: describeText(converted),
        notice: noticeFor(text, direction),
        skipped,
        skippedCount,
    };
}

/**
 * The likeliest mistake in each direction, caught from the input alone. Dots
 * and dashes are valid text, so a box full of them going *to* Morse is almost
 * certainly already Morse; and going the other way, any letter at all means the
 * input is plain text.
 */
function noticeFor(text: string, direction: MorseDirection): MorseNotice | null {
    if (text.trim().length === 0) {
        return null;
    }

    const morse = looksLikeMorse(text);

    if (direction === "to-text" && !morse) {
        return "not_morse";
    }

    if (direction === "to-morse" && morse) {
        return "looks_like_morse";
    }

    return null;
}
