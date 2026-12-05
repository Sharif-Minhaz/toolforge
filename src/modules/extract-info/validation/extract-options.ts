import { z } from "zod";

import { MAX_EXTRACT_INPUT_LENGTH, MAX_SHARED_TEXT_LENGTH } from "../domain/constants";

export const extractInputSchema = z.string().max(MAX_EXTRACT_INPUT_LENGTH);

/**
 * `/tools/extract-info?international=0&text=…`. Each field catches on its own, so
 * one malformed value degrades to the default instead of throwing the page away.
 */
export const extractSearchParamsSchema = z.object({
    text: z.string().max(MAX_SHARED_TEXT_LENGTH).optional().catch(undefined),
    international: z
        .enum(["0", "1"])
        .transform((value) => value === "1")
        .optional()
        .catch(undefined),
});
