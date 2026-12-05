import { z } from "zod";

import {
    MAX_CELL,
    MAX_COLUMNS,
    MAX_GAP,
    MAX_QUALITY,
    MAX_SPACING,
    MIN_CELL,
    MIN_COLUMNS,
    MIN_GAP,
    MIN_QUALITY,
    MIN_SPACING,
} from "../domain/constants";
import { ALIGNMENTS, COMBINE_FORMATS, COMBINE_MODES } from "../types";

const int = (min: number, max: number) =>
    z.coerce.number().pipe(z.number().int().min(min).max(max));

/**
 * `/tools/image-combiner?mode=contact-sheet&columns=3&cell=300`. Each field
 * catches on its own, so one malformed value degrades to its default instead of
 * a 500. Titles and picture lists are never carried in a link.
 */
export const combineSearchParamsSchema = z.object({
    mode: z.enum(COMBINE_MODES).optional().catch(undefined),
    align: z.enum(ALIGNMENTS).optional().catch(undefined),
    gap: int(MIN_GAP, MAX_GAP).optional().catch(undefined),
    cell: int(MIN_CELL, MAX_CELL).optional().catch(undefined),
    spacing: int(MIN_SPACING, MAX_SPACING).optional().catch(undefined),
    columns: int(MIN_COLUMNS, MAX_COLUMNS).optional().catch(undefined),
    format: z.enum(COMBINE_FORMATS).optional().catch(undefined),
    quality: int(MIN_QUALITY, MAX_QUALITY).optional().catch(undefined),
});
