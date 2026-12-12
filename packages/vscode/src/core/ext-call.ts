import type { z } from "zod";

import { DEFAULT_REMOTE_TIMEOUT_MS, type RemoteFailure } from "./remote";

/**
 * One POST to a `/api/ext/*` route, with a clock and a cancel, and the answer read against a schema.
 *
 * Never throws. The three ways it can fail before there is an answer — no connection, too slow, an
 * answer that is not what the schema says — are each their own state (rule 28), and the caller's
 * own refusals travel inside the answer.
 */

export type ExtCallDeps = {
    readonly baseUrl: () => string;
    readonly fetch: (url: string, init: RequestInit) => Promise<Response>;
    readonly timeoutMs?: number;
};

export async function postExt<S extends z.ZodType>(
    deps: ExtCallDeps,
    path: string,
    token: string,
    body: Record<string, unknown>,
    schema: S,
    signal?: AbortSignal,
): Promise<{ readonly status: number; readonly answer: z.infer<S> } | RemoteFailure> {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
    }, deps.timeoutMs ?? DEFAULT_REMOTE_TIMEOUT_MS);
    const onCancel = (): void => controller.abort();

    signal?.addEventListener("abort", onCancel, { once: true });

    try {
        let response: Response;

        try {
            response = await deps.fetch(`${deps.baseUrl().replace(/\/+$/, "")}${path}`, {
                method: "POST",
                headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
                body: JSON.stringify(body),
                signal: controller.signal,
            });
        } catch {
            // The caller cancelling is not a timeout, and neither is a missing connection.
            return timedOut ? "timeout" : "no_connection";
        }

        let raw: unknown;

        try {
            raw = await response.json();
        } catch {
            return response.status >= 500 ? "server_error" : "bad_response";
        }

        const parsed = schema.safeParse(raw);

        return parsed.success ? { status: response.status, answer: parsed.data } : "bad_response";
    } finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onCancel);
    }
}
