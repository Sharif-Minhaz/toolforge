import { z } from "zod";

import { MAX_QUALITY, MAX_STRENGTH, MIN_QUALITY, MIN_STRENGTH } from "../domain/constants";
import { FILTER_IDS, FILTER_OUTPUT_FORMATS } from "../types";

export const filterIdSchema = z.enum(FILTER_IDS);
export const filterFormatSchema = z.enum(FILTER_OUTPUT_FORMATS);
export const strengthSchema = z.number().int().min(MIN_STRENGTH).max(MAX_STRENGTH);
export const hexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/);
export const qualitySchema = z.number().int().min(MIN_QUALITY).max(MAX_QUALITY);

/**
 * `/tools/image-filters?filter=duotone&strength=70&shadow=%231b1464`. The range here is
 * the widest any look uses; the page narrows it to the chosen look.
 * Each field catches on its
 * own, so one malformed value degrades to its default instead of a 500.
 */
export const filterSearchParamsSchema = z.object({
    filter: filterIdSchema.optional().catch(undefined),
    strength: z.coerce.number().pipe(strengthSchema).optional().catch(undefined),
    shadow: hexColorSchema.optional().catch(undefined),
    highlight: hexColorSchema.optional().catch(undefined),
    tint: hexColorSchema.optional().catch(undefined),
    format: filterFormatSchema.optional().catch(undefined),
    quality: z.coerce.number().pipe(qualitySchema).optional().catch(undefined),
});
