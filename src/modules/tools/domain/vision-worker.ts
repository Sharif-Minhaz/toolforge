import type { VisionFailureReason } from "../types/vision";

/**
 * Workers AI's codes for an account that has spent its day's neurons, as the
 * runtime prints them, and the sentence they come with. Matched on the detail
 * as well as on the worker's own code, so a worker deployed before it learned
 * to name the refusal still gets the right message.
 */
const ALLOWANCE_SPENT = /\b(?:4006|3036)\b|daily free allocation/i;

/** Workers AI's code for a model it has retired, and the word it uses. */
const MODEL_RETIRED = /\b5028\b|deprecated/i;

/**
 * The worker's own codes, mapped to reasons this side already has names for.
 * Read before the status, which cannot tell a spent day from an outage — both
 * have arrived as a 5xx.
 */
const WORKER_CODES: Record<string, VisionFailureReason> = {
    UNAUTHORIZED: "unauthorized",
    INVALID_INPUT: "invalid_request",
    IMAGE_TOO_LARGE: "too_large",
    QUOTA_EXHAUSTED: "allowance_spent",
    MODEL_RETIRED: "model_retired",
    MODEL_ERROR: "upstream_unavailable",
    METHOD_NOT_ALLOWED: "invalid_request",
};

export function classifyWorkerFailure(
    status: number,
    code: string | null,
    detail: string,
): VisionFailureReason {
    // The detail outranks a generic code: "MODEL_ERROR" with a 4006 in its
    // text is a spent day, and "try again shortly" is the wrong advice for one.
    if (ALLOWANCE_SPENT.test(detail)) {
        return "allowance_spent";
    }

    if (MODEL_RETIRED.test(detail)) {
        return "model_retired";
    }

    const named = code === null ? undefined : WORKER_CODES[code];

    if (named !== undefined) {
        return named;
    }

    if (status === 401 || status === 403) {
        return "unauthorized";
    }

    if (status === 413) {
        return "too_large";
    }

    return status >= 400 && status < 500 ? "invalid_request" : "upstream_unavailable";
}
