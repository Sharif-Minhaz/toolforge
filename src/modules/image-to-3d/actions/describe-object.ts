"use server";

import { headers } from "next/headers";
import { after } from "next/server";

import { resolveRemoteIp, verifyTurnstileToken } from "@/modules/tools/repository/turnstile";
import { askVisionWorker } from "@/modules/tools/repository/vision-worker";

import {
    GENERATION_TIMEOUT_MS,
    HEIGHT_FORM_FIELD,
    IMAGE_FORM_FIELD,
    LOCATE_TIMEOUT_MS,
    MAX_COMPLETION_TOKENS,
    MAX_LOCATE_TOKENS,
    OUTLINED_FORM_FIELD,
    TOKEN_FORM_FIELD,
    WIDTH_FORM_FIELD,
} from "../domain/constants";
import { OBJECT_JSON_SCHEMA, SYSTEM_PROMPT, USER_PROMPT } from "../domain/describe-request";
import { checkUploadImage, type GenerationResult } from "../domain/generation";
import {
    LOCATE_JSON_SCHEMA,
    LOCATE_SYSTEM_PROMPT,
    locateItems,
    locatePrompt,
} from "../domain/locate-request";
import { NO_MARKS } from "../domain/photo-fit";
import { spendGenerationQuota, sweepGenerationQuotaRows } from "../repository/quota";
import { describeRequestSchema } from "../validation/model-options";
import { readObjectPieces } from "../validation/object-spec";
import { parsePhotoMarks } from "../validation/photo-marks";

/**
 * Describes the object in one picture as primitives the browser can build.
 *
 * The order is the one every model-backed tool here uses, and each step is
 * placed by what it costs: the file is checked before the challenge, the
 * challenge before the quota, and the quota before the model. An upload that
 * could never be read must not cost a Turnstile verification, and no request
 * reaches the worker — whose allowance is shared and finite — without a solved
 * challenge and a counted slot behind it.
 *
 * Two questions about the same picture, on one counted slot. The first asks what
 * the object is made of, the second where each of those parts is in the photo,
 * which is what lets the browser put them there. Only the first can fail the
 * request: without the second the model keeps its described proportions.
 *
 * The answers come back and the mesh is built in the reader's tab, so a change of
 * height or detail never costs another model call.
 */
export async function describeObject(formData: FormData): Promise<GenerationResult> {
    const parsed = describeRequestSchema.safeParse({
        token: formData.get(TOKEN_FORM_FIELD),
        image: formData.get(IMAGE_FORM_FIELD),
        width: formData.get(WIDTH_FORM_FIELD),
        height: formData.get(HEIGHT_FORM_FIELD),
        outlined: formData.get(OUTLINED_FORM_FIELD),
    });

    if (!parsed.success) {
        return {
            ok: false,
            reason: formData.get(TOKEN_FORM_FIELD) ? "missing_image" : "challenge_missing",
        };
    }

    const { image, token, width, height, outlined } = parsed.data;

    // Re-checked here rather than trusted from the island: the browser gate is
    // one devtools edit away, and this is the point where a request would
    // otherwise reach the model.
    const checked = checkUploadImage({ type: image.type, size: image.size });

    if (!checked.ok) {
        return { ok: false, reason: checked.reason };
    }

    // An unreadable address still meters: everything behind one opaque proxy
    // shares a bucket, which is worse for them and no gap at all.
    const address = resolveRemoteIp(await headers()) ?? "unknown";
    const challenge = await verifyTurnstileToken(token, address);

    if (!challenge.ok) {
        return {
            ok: false,
            reason:
                challenge.reason === "challenge_failed"
                    ? "challenge_failed"
                    : challenge.reason === "not_configured"
                      ? "not_configured"
                      : "challenge_unavailable",
        };
    }

    // `null` is a limiter that could not run — no database, no salt, a thrown
    // statement. It refuses, rather than falling open onto an allowance that
    // other tools share.
    const spent = await spendGenerationQuota(address);

    if (spent === null) {
        return { ok: false, reason: "quota_unavailable" };
    }

    if (spent.windowOpened) {
        // Off the response path, and only when a fresh window opened.
        after(() => sweepGenerationQuotaRows());
    }

    if (!spent.verdict.allowed) {
        return {
            ok: false,
            reason: spent.verdict.bucket === "deployment" ? "site_limited" : "rate_limited",
        };
    }

    const picture = new Uint8Array(await image.arrayBuffer());
    const described = await askVisionWorker(picture, checked.type, {
        tool: "image-to-3d",
        system: SYSTEM_PROMPT,
        prompt: USER_PROMPT,
        schema: OBJECT_JSON_SCHEMA,
        maxTokens: MAX_COMPLETION_TOKENS,
        timeoutMs: GENERATION_TIMEOUT_MS,
    });

    if (!described.ok) {
        return { ok: false, reason: described.reason };
    }

    const read = readObjectPieces(described.content);

    if (!read.ok) {
        return { ok: false, reason: read.reason };
    }

    const { object } = read;

    // Moulded from its outline, so where its parts are would never be read.
    if (object.kind !== "built" && outlined !== null) {
        return { ok: true, object, marks: NO_MARKS };
    }

    const items = locateItems(object.pieces);
    const located = await askVisionWorker(picture, checked.type, {
        tool: "image-to-3d",
        system: LOCATE_SYSTEM_PROMPT,
        prompt: locatePrompt(object.name, items),
        schema: LOCATE_JSON_SCHEMA,
        maxTokens: MAX_LOCATE_TOKENS,
        timeoutMs: LOCATE_TIMEOUT_MS,
    });

    // A refusal here is already logged by the client, and costs the reader the
    // fit rather than the model.
    return {
        ok: true,
        object,
        marks: located.ok ? parsePhotoMarks(located.content, items, { width, height }) : NO_MARKS,
    };
}
