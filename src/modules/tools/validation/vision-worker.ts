import { z } from "zod";

/**
 * What the worker sends back on success: Workers AI's chat completion, wrapped.
 *
 * Only the fields the caller reads, and each optional, because a model that
 * returns an empty choice list still answers 200. `content` is a string the
 * parser reads as JSON; `finish_reason: "length"` is how a truncated answer
 * announces itself before the parser finds out the hard way.
 */
export const visionResponseSchema = z.object({
    result: z.object({
        choices: z
            .array(
                z.object({
                    finish_reason: z.string().nullish(),
                    message: z.object({ content: z.string().nullish() }),
                }),
            )
            .min(1),
        usage: z.object({ neurons: z.number().optional() }).optional(),
    }),
});
