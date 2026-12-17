import type { WritingLanguage } from "../types";
import { MAX_TRANSCRIPT_LENGTH } from "./constants";

/**
 * What the vision model is asked, and the shape it must answer in. It lives here
 * and not in the worker, so it is reviewed and tested with the parser that reads
 * the answer. Not localised: this is a request to a machine.
 *
 * Every instruction serves one use. The answer is laid over the ink letter by
 * letter, so a spelling mistake put right, or a word added to make sense of a
 * sentence, gives a letter the wrong name.
 */
export const TRANSCRIPT_JSON_SCHEMA = {
    name: "transcript",
    strict: true,
    schema: {
        type: "object",
        additionalProperties: false,
        required: ["lines"],
        properties: { lines: { type: "array", minItems: 1, items: { type: "string" } } },
    },
} as const;

export const AI_SYSTEM_PROMPT = `You transcribe handwriting. The picture shows handwritten text, in English, in Bangla, or in both. Copy down exactly what the pen wrote.

- One entry in "lines" for every line of writing, from top to bottom, words from left to right.
- Copy every letter, digit and punctuation mark as it is written. Keep spelling mistakes, capital letters and missing punctuation as they are. Never correct, complete, translate, explain or add anything.
- Write Bangla in Bangla script, with its vowel signs and joined letters, and Bangla digits as Bangla digits.
- Do not break a word that fits on its line, and do not join two lines into one.
- Every line counts, however hard it is to read. For a word you are unsure of, give your best reading of its letters; what the sentence is about may help you choose between letters that look alike.
- Leave out drawings, ruled lines, stains and printed headings of the paper.

The picture has already been checked: there is writing in it. Never answer with an empty list. Somebody will correct your reading, so a rough one is useful and none is not.`;

/** The reader says which language it is, which tells a ত from a "v" before the first word. */
const AI_USER_PROMPTS: Record<WritingLanguage, string> = {
    eng: "Transcribe the handwriting in this picture, line by line. It is mostly English.",
    ben: "Transcribe the handwriting in this picture, line by line. It is mostly Bangla (Bengali), written by hand in Bangla script.",
};

export function aiUserPrompt(language: WritingLanguage): string {
    return AI_USER_PROMPTS[language];
}

/**
 * Puts the model's lines into the transcript box. `null` when there are none.
 * Whole lines are dropped past the box's limit: half a line would name the wrong ink.
 */
export function transcriptOf(lines: readonly string[]): string | null {
    const kept: string[] = [];
    let length = 0;

    for (const raw of lines) {
        const line = raw
            .normalize("NFC")
            // A joiner inside a Bangla word is part of its spelling; other controls are noise.
            .replace(/(?![‌‍])[\p{Cc}\p{Cf}]/gu, " ")
            .replace(/\s+/gu, " ")
            .trim();

        if (line === "") {
            continue;
        }

        length += line.length + 1;

        if (length > MAX_TRANSCRIPT_LENGTH) {
            break;
        }

        kept.push(line);
    }

    return kept.length === 0 ? null : kept.join("\n");
}
