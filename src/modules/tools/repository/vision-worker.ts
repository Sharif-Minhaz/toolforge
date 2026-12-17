import "server-only";

import { describeError, logEvent } from "@/modules/observability/domain/logger";

import { bytesToDataUri } from "../domain/base64";
import { resolveHttpEndpoint } from "../domain/endpoint";
import { classifyWorkerFailure } from "../domain/vision-worker";
import type { VisionAnswer } from "../types/vision";
import { visionResponseSchema } from "../validation/vision-worker";

export type VisionQuestion = {
    /** The asking tool's catalogue id, for the log. */
    readonly tool: string;
    readonly system: string;
    readonly prompt: string;
    /** Sent as `response_format: json_schema`, so the answer is JSON of this shape. */
    readonly schema: object;
    readonly maxTokens: number;
    readonly timeoutMs: number;
};

/**
 * Unprefixed on purpose: a `NEXT_PUBLIC_` name would inline the URL into the
 * browser bundle. Named after the first tool to use the worker, which is still
 * what deployments have set.
 */
function readConfiguredEndpoint(): string | null {
    const configured = process.env.IMAGE_TO_3D_API;

    return configured ? resolveHttpEndpoint(configured) : null;
}

/**
 * Whether this deployment has a vision worker and a key for it. Resolved on the
 * server and passed to the island as a prop, because the browser cannot know.
 */
export function isVisionWorkerConfigured(): boolean {
    return readConfiguredEndpoint() !== null && Boolean(process.env.IMAGE_TO_3D_API_KEY);
}

/** The worker's `{ error: { code, detail } }`, read without trusting any of it. */
function readError(payload: unknown): { code: string | null; detail: string } {
    if (typeof payload !== "object" || payload === null) {
        return { code: null, detail: "" };
    }

    const error = (payload as { error?: unknown }).error;

    if (typeof error !== "object" || error === null) {
        return { code: null, detail: "" };
    }

    const { code, detail } = error as { code?: unknown; detail?: unknown };

    return {
        code: typeof code === "string" ? code : null,
        // Capped and flattened: it goes into a log line, never onto the page.
        detail: typeof detail === "string" ? detail.replace(/\s+/g, " ").slice(0, 500) : "",
    };
}

/**
 * Asks the vision worker one question about one picture.
 *
 * The only place the worker URL and its bearer key are read, so the key never
 * leaves the server. The prompt and the schema travel with every request — the
 * worker holds neither — which is what lets them change in a commit rather than
 * in a dashboard, and lets a second tool use a worker that is already deployed.
 *
 * It meters nothing. A caller solves a challenge and spends a counter first.
 */
export async function askVisionWorker(
    bytes: Uint8Array,
    mimeType: string,
    { tool, system, prompt, schema, maxTokens, timeoutMs }: VisionQuestion,
): Promise<VisionAnswer> {
    const endpoint = readConfiguredEndpoint();
    const apiKey = process.env.IMAGE_TO_3D_API_KEY;

    if (!endpoint || !apiKey) {
        logEvent("error", "vision_worker.not_configured", {
            tool,
            endpoint: Boolean(endpoint),
            apiKey: Boolean(apiKey),
        });

        return { ok: false, reason: "not_configured" };
    }

    let payload: unknown;

    try {
        const response = await fetch(endpoint, {
            method: "POST",
            headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
            body: JSON.stringify({
                system,
                prompt,
                image: bytesToDataUri(bytes, mimeType),
                schema,
                max_tokens: maxTokens,
            }),
            cache: "no-store",
            signal: AbortSignal.timeout(timeoutMs),
        });

        // Read once, whatever the status: the worker names its failures in the
        // body, and a spent day and an outage are both a 5xx without it.
        payload = await response.json().catch(() => null);

        if (!response.ok) {
            const { code, detail } = readError(payload);
            const reason = classifyWorkerFailure(response.status, code, detail);

            logEvent("warn", "vision_worker.rejected", {
                tool,
                status: response.status,
                code: code ?? "",
                reason,
                detail,
            });

            return { ok: false, reason };
        }
    } catch (caught) {
        logEvent("error", "vision_worker.request_failed", { tool, error: describeError(caught) });

        return { ok: false, reason: "upstream_unavailable" };
    }

    const parsed = visionResponseSchema.safeParse(payload);

    if (!parsed.success) {
        logEvent("error", "vision_worker.unreadable_response", { tool });

        return { ok: false, reason: "unreadable_response" };
    }

    const [choice] = parsed.data.result.choices;

    // A truncated answer is unreadable JSON; saying so by name keeps it out of
    // the parser's generic refusal in the logs. The neurons it burned are
    // logged with it, because a model that rambles to the ceiling is the one
    // case that costs the allowance ten times over.
    if (choice.finish_reason === "length") {
        logEvent("warn", "vision_worker.answer_truncated", {
            tool,
            neurons: parsed.data.result.usage?.neurons ?? -1,
        });

        return { ok: false, reason: "unreadable_response" };
    }

    return { ok: true, content: choice.message.content ?? "" };
}
