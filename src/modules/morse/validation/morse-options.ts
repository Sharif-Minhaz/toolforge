import { z } from "zod";

import {
    MAX_MORSE_INPUT_LENGTH,
    MAX_SHARED_TEXT_LENGTH,
    MORSE_FREQUENCY_RANGE,
    MORSE_VOLUME_RANGE,
    MORSE_WPM_RANGE,
} from "../domain/constants";
import { MORSE_DIRECTIONS } from "../types";

export const morseDirectionSchema = z.enum(MORSE_DIRECTIONS);

export const morseInputSchema = z.string().max(MAX_MORSE_INPUT_LENGTH);

export const morseWpmSchema = z.number().int().min(MORSE_WPM_RANGE.min).max(MORSE_WPM_RANGE.max);

export const morseFrequencySchema = z
    .number()
    .int()
    .min(MORSE_FREQUENCY_RANGE.min)
    .max(MORSE_FREQUENCY_RANGE.max);

export const morseVolumeSchema = z
    .number()
    .int()
    .min(MORSE_VOLUME_RANGE.min)
    .max(MORSE_VOLUME_RANGE.max);

/** A whole number from a query string, inside a range, or nothing. */
function searchNumber(schema: z.ZodNumber) {
    return z.coerce.number().pipe(schema).optional().catch(undefined);
}

/**
 * Search-param shape for `/tools/morse?to=text&text=…&wpm=25&fwpm=15&hz=700`.
 * Each field catches on its own, so one malformed value degrades to the default
 * instead of throwing the whole page away. A Farnsworth speed above the
 * character speed is brought down by `resolvePlaybackSettings`.
 */
export const morseSearchParamsSchema = z.object({
    text: z.string().max(MAX_SHARED_TEXT_LENGTH).optional().catch(undefined),
    to: z
        .enum(["morse", "text"])
        .transform((to) => (to === "morse" ? "to-morse" : "to-text"))
        .optional()
        .catch(undefined),
    wpm: searchNumber(morseWpmSchema),
    fwpm: searchNumber(morseWpmSchema),
    hz: searchNumber(morseFrequencySchema),
});
