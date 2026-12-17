import { z } from "zod";

import { PAGE_FORMATS, PAPERS } from "../types";

/**
 * `/tools/handwriting-generator?paper=grid&format=letter`. Each field catches on
 * its own, so one malformed value degrades to its default.
 */
export const handwritingSearchParamsSchema = z.object({
    paper: z.enum(PAPERS).optional().catch(undefined),
    format: z.enum(PAGE_FORMATS).optional().catch(undefined),
});
