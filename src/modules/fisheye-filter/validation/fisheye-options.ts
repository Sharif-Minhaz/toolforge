import { z } from "zod";

import { MAX_QUALITY, MAX_STRENGTH, MIN_QUALITY } from "../domain/constants";
import { FISHEYE_FORMATS, LENS_MODES } from "../types";

const wholeBetween = (min: number, max: number) =>
    z.coerce.number().pipe(z.number().int().min(min).max(max)).optional().catch(undefined);

/**
 * `/tools/fisheye-filter?mode=remove&strength=40`. Each field catches on its
 * own, so one malformed value degrades to its default instead of a 500.
 */
export const fisheyeSearchParamsSchema = z.object({
    mode: z.enum(LENS_MODES).optional().catch(undefined),
    strength: wholeBetween(0, MAX_STRENGTH),
    format: z.enum(FISHEYE_FORMATS).optional().catch(undefined),
    quality: wholeBetween(MIN_QUALITY, MAX_QUALITY),
});
