import type { CleanPage } from "../types";
import { isMostlyBangla } from "./align";
import { readBangla } from "./bangla-read";
import { readLatin } from "./latin-read";
import type { LettersFound } from "./relabel-page";
import { splitUnits } from "./units";

/**
 * Names the letters of a photo whose words are known.
 *
 * Its own file because the reader's worker runs it, and must not bring the
 * recogniser and the canvas code of `read-letters.ts` along with it.
 */
export function matchLetters(page: CleanPage, transcript: string): LettersFound {
    if (isMostlyBangla(splitUnits(transcript))) {
        return readBangla(page, transcript);
    }

    return readLatin(page, transcript);
}
