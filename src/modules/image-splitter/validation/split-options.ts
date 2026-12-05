import { z } from "zod";

import { MAX_AXIS, MAX_QUALITY, MIN_AXIS, MIN_QUALITY } from "../domain/constants";
import { SPLIT_FORMATS } from "../types";

export const axisSchema = z.number().int().min(MIN_AXIS).max(MAX_AXIS);
export const splitFormatSchema = z.enum(SPLIT_FORMATS);
export const qualitySchema = z.number().int().min(MIN_QUALITY).max(MAX_QUALITY);

/**
 * `/tools/image-splitter?columns=3&rows=3&format=jpeg`. Each field catches on its
 * own, so one malformed value degrades to its default instead of a 500.
 */
export const splitSearchParamsSchema = z.object({
    columns: z.coerce.number().pipe(axisSchema).optional().catch(undefined),
    rows: z.coerce.number().pipe(axisSchema).optional().catch(undefined),
    format: splitFormatSchema.optional().catch(undefined),
    quality: z.coerce.number().pipe(qualitySchema).optional().catch(undefined),
});
