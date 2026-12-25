import { z } from "zod";

/** What the sculptor says to being asked: a ticket to wait with. */
export const sculptTicketSchema = z.object({ event_id: z.string().regex(/^[\w-]{1,100}$/) });

/** And in the end: a volume, or why there is none. */
export const sculptAnswerSchema = z.tuple([
    z.union([
        z.object({ volume: z.string().min(1) }),
        z.object({ refusal: z.enum(["bad_picture", "quota", "no_gpu", "no_answer"]) }),
    ]),
]);

/** How the app itself is, of which only the stage matters. */
export const spaceStatusSchema = z.object({ stage: z.string() });
