import { describe, expect, test } from "bun:test";

import { classifyWorkerFailure } from "../domain/vision-worker";
import { visionResponseSchema } from "../validation/vision-worker";

describe("classifyWorkerFailure", () => {
    test("names a spent day from the runtime's own words, whatever code came with it", () => {
        // Workers AI's exact sentence, as the watermark worker logged it.
        const detail =
            "AiError: 4006: you have used up your daily free allocation of 10,000 neurons";

        expect(classifyWorkerFailure(502, "MODEL_ERROR", detail)).toBe("allowance_spent");
        expect(classifyWorkerFailure(429, "QUOTA_EXHAUSTED", "")).toBe("allowance_spent");
    });

    test("names a retired model, which no retry can fix", () => {
        expect(
            classifyWorkerFailure(502, "MODEL_ERROR", "AiError 5028: model was deprecated"),
        ).toBe("model_retired");
    });

    test("reads the worker's code before the status", () => {
        expect(classifyWorkerFailure(401, "UNAUTHORIZED", "")).toBe("unauthorized");
        expect(classifyWorkerFailure(413, "IMAGE_TOO_LARGE", "")).toBe("too_large");
        expect(classifyWorkerFailure(400, "INVALID_INPUT", "")).toBe("invalid_request");
    });

    test("falls back on the status for a code it has never heard of", () => {
        expect(classifyWorkerFailure(403, "SOMETHING_NEW", "")).toBe("unauthorized");
        expect(classifyWorkerFailure(400, null, "")).toBe("invalid_request");
        expect(classifyWorkerFailure(503, null, "")).toBe("upstream_unavailable");
    });
});

describe("visionResponseSchema", () => {
    test("reads the content and the truncation flag out of a chat completion", () => {
        const parsed = visionResponseSchema.parse({
            model: "@cf/google/gemma-4-26b-a4b-it",
            result: {
                choices: [{ finish_reason: "stop", message: { content: "{}", reasoning: null } }],
                usage: { neurons: 30.9 },
            },
        });

        expect(parsed.result.choices[0].message.content).toBe("{}");
        expect(parsed.result.usage?.neurons).toBe(30.9);
    });

    test("refuses a completion with no choices, which still arrives as 200", () => {
        expect(visionResponseSchema.safeParse({ result: { choices: [] } }).success).toBe(false);
    });
});
