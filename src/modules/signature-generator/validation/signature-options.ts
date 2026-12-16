import { z } from "zod";

import { MAX_NAME_LENGTH } from "../domain/constants";
import { SIGNATURE_FONTS, SIGNATURE_MODES } from "../types";

/**
 * `/tools/signature-generator?name=Olivia&font=caveat` or `?mode=draw`. Each
 * field catches on its own, so one malformed value degrades to its default.
 */
export const signatureSearchParamsSchema = z.object({
    mode: z.enum(SIGNATURE_MODES).optional().catch(undefined),
    name: z.string().trim().max(MAX_NAME_LENGTH).optional().catch(undefined),
    font: z.enum(SIGNATURE_FONTS).optional().catch(undefined),
});
