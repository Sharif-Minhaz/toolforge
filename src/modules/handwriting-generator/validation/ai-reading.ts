import { z } from "zod";

import { MAX_TURNSTILE_TOKEN_LENGTH } from "@/modules/tools/domain/turnstile";

import { transcriptOf } from "../domain/ai-request";
import { WRITING_LANGUAGES } from "../types";

/** Payload of the `readWithAi` action. The file's type and size are checked by name after this. */
export const aiReadRequestSchema = z.object({
    token: z.string().min(1).max(MAX_TURNSTILE_TOKEN_LENGTH),
    image: z.instanceof(File),
    language: z.enum(WRITING_LANGUAGES),
});

const answerSchema = z.object({ lines: z.array(z.string()) });

export type ParsedTranscript =
    | { readonly ok: true; readonly text: string }
    | { readonly ok: false; readonly reason: "no_words" | "unreadable_response" };

/** Reads the model's answer. An empty list is an answer too, and not a broken one. */
export function parseTranscript(content: string): ParsedTranscript {
    let json: unknown;

    try {
        json = JSON.parse(content);
    } catch {
        return { ok: false, reason: "unreadable_response" };
    }

    const parsed = answerSchema.safeParse(json);

    if (!parsed.success) {
        return { ok: false, reason: "unreadable_response" };
    }

    const text = transcriptOf(parsed.data.lines);

    return text === null ? { ok: false, reason: "no_words" } : { ok: true, text };
}
