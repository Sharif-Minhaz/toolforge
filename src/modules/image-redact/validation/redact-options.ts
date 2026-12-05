import { z } from "zod";

import { MAX_QUALITY, MIN_QUALITY } from "../domain/constants";
import { REDACT_FORMATS } from "../types";

/**
 * `/tools/image-redact?format=jpeg&quality=85`. Each field catches on its own, so
 * one malformed value degrades to its default instead of a 500. Areas are never
 * carried in a link: they describe a particular picture, which a link cannot hold.
 */
export const redactSearchParamsSchema = z.object({
    format: z.enum(REDACT_FORMATS).optional().catch(undefined),
    quality: z.coerce
        .number()
        .pipe(z.number().int().min(MIN_QUALITY).max(MAX_QUALITY))
        .optional()
        .catch(undefined),
});
