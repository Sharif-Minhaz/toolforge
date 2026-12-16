import { z } from "zod";

import { MAX_WPM, MIN_WPM } from "../domain/constants";
import { WORDS_AT_A_TIME } from "../types";

/**
 * `/tools/speed-reader?wpm=400&words=2`. Each field catches on its own, so one
 * malformed value degrades to its default instead of a 500. The text itself is
 * never carried in a link: it belongs to the reader, and links are logged.
 */
export const readerSearchParamsSchema = z.object({
    wpm: z.coerce
        .number()
        .pipe(z.number().int().min(MIN_WPM).max(MAX_WPM))
        .optional()
        .catch(undefined),
    words: z.enum(WORDS_AT_A_TIME).optional().catch(undefined),
});
