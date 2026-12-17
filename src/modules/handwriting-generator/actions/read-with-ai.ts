"use server";

import { headers } from "next/headers";
import { after } from "next/server";

import { logEvent } from "@/modules/observability/domain/logger";
import { checkImageFile } from "@/modules/tools/domain/image-file";
import { resolveRemoteIp, verifyTurnstileToken } from "@/modules/tools/repository/turnstile";
import { askVisionWorker } from "@/modules/tools/repository/vision-worker";

import { AI_SYSTEM_PROMPT, aiUserPrompt, TRANSCRIPT_JSON_SCHEMA } from "../domain/ai-request";
import {
    AI_IMAGE_FIELD,
    AI_LANGUAGE_FIELD,
    AI_MAX_TOKENS,
    AI_PICTURE_TYPES,
    AI_TIMEOUT_MS,
    AI_TOKEN_FIELD,
    MAX_AI_PICTURE_BYTES,
} from "../domain/constants";
import { spendAiReadQuota, sweepAiReadQuotaRows } from "../repository/ai-quota";
import type { AiReadResult } from "../types";
import { aiReadRequestSchema, parseTranscript } from "../validation/ai-reading";

/**
 * Reads the words in a picture of handwriting with the vision model.
 *
 * The order is the one every model-backed tool here uses, each step placed by
 * what it costs: the file before the challenge, the challenge before the quota,
 * the quota before the model. Only words come back; finding the letters stays in
 * the reader's tab.
 */
export async function readWithAi(formData: FormData): Promise<AiReadResult> {
    const parsed = aiReadRequestSchema.safeParse({
        token: formData.get(AI_TOKEN_FIELD),
        image: formData.get(AI_IMAGE_FIELD),
        language: formData.get(AI_LANGUAGE_FIELD),
    });

    if (!parsed.success) {
        return {
            ok: false,
            reason: formData.get(AI_TOKEN_FIELD) ? "invalid_request" : "challenge_missing",
        };
    }

    const { image, language, token } = parsed.data;
    const checked = checkImageFile(
        { type: image.type, size: image.size },
        { allowedTypes: AI_PICTURE_TYPES, maxBytes: MAX_AI_PICTURE_BYTES },
    );

    if (!checked.ok) {
        // The tab made this picture itself, so any other kind did not come from it.
        return { ok: false, reason: "invalid_request" };
    }

    // An unreadable address still meters: everything behind one opaque proxy
    // shares a bucket, which is worse for them and no gap at all.
    const address = resolveRemoteIp(await headers()) ?? "unknown";
    const challenge = await verifyTurnstileToken(token, address);

    if (!challenge.ok) {
        return {
            ok: false,
            reason:
                challenge.reason === "challenge_failed" || challenge.reason === "not_configured"
                    ? challenge.reason
                    : "challenge_unavailable",
        };
    }

    const spent = await spendAiReadQuota(address);

    if (spent === null) {
        return { ok: false, reason: "quota_unavailable" };
    }

    if (spent.windowOpened) {
        // Off the response path, and only when a fresh window opened.
        after(() => sweepAiReadQuotaRows());
    }

    if (!spent.verdict.allowed) {
        return {
            ok: false,
            reason: spent.verdict.bucket === "deployment" ? "site_limited" : "rate_limited",
        };
    }

    const answer = await askVisionWorker(new Uint8Array(await image.arrayBuffer()), checked.type, {
        tool: "handwriting-generator",
        system: AI_SYSTEM_PROMPT,
        prompt: aiUserPrompt(language),
        schema: TRANSCRIPT_JSON_SCHEMA,
        maxTokens: AI_MAX_TOKENS,
        timeoutMs: AI_TIMEOUT_MS,
    });

    if (answer.ok) {
        const read = parseTranscript(answer.content);

        if (!read.ok) {
            logEvent("warn", "handwriting.ai_answer_refused", {
                reason: read.reason,
                language,
                imageBytes: image.size,
                answerLength: answer.content.length,
            });
        }

        return read;
    }

    // The size was checked above, so this is the worker's fault and not the photo's.
    return { ok: false, reason: answer.reason === "too_large" ? "invalid_request" : answer.reason };
}
