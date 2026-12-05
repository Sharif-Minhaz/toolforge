import { z } from "zod";

import { MAX_COUNT, MIN_COUNT } from "../domain/constants";
import { PALETTE_FORMATS } from "../types";

export const paletteFormatSchema = z.enum(PALETTE_FORMATS);
export const countSchema = z.number().int().min(MIN_COUNT).max(MAX_COUNT);

/**
 * `/tools/color-extractor?count=6&format=hsl`. Each field catches on its own, so
 * one malformed value degrades to its default instead of a 500.
 */
export const extractorSearchParamsSchema = z.object({
    count: z.coerce.number().pipe(countSchema).optional().catch(undefined),
    format: paletteFormatSchema.optional().catch(undefined),
});
