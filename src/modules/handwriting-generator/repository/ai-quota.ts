import "server-only";

import {
    spendRateCounters,
    sweepRateCounterRows,
    type RateLimitOutcome,
} from "@/modules/tools/repository/rate-counter";

import {
    AI_READ_WINDOW_MS,
    AI_READS_PER_ADDRESS,
    AI_READS_PER_DEPLOYMENT,
} from "../domain/constants";

export type AiReadBucket = "address" | "deployment";

/**
 * Keeps "read this picture" from being a free vision model for scripts. It
 * shares Image to 3D's salt with its worker, and counts under its own name.
 *
 * **Fails closed.** Without a database or a salt it returns `null`, which the
 * action treats as a refusal: the allowance is shared with every other tool on
 * the same Cloudflare account.
 */
export function isAiReadQuotaConfigured(): boolean {
    return (
        (process.env.DATABASE_URL ?? "").trim().length > 0 &&
        (process.env.IMAGE_TO_3D_IP_SALT ?? "").trim().length > 0
    );
}

export async function spendAiReadQuota(
    address: string,
    now = new Date(),
): Promise<RateLimitOutcome<AiReadBucket> | null> {
    if (!isAiReadQuotaConfigured()) {
        return null;
    }

    return spendRateCounters<AiReadBucket>({
        salt: process.env.IMAGE_TO_3D_IP_SALT ?? "",
        namespace: "handwriting-generator:read",
        counters: [
            { bucket: "address", value: address, limit: AI_READS_PER_ADDRESS },
            // One fixed value, so every caller lands on the same row.
            { bucket: "deployment", value: "all", limit: AI_READS_PER_DEPLOYMENT },
        ],
        fallback: { bucket: "address", limit: AI_READS_PER_ADDRESS },
        windowMs: AI_READ_WINDOW_MS,
        now,
    });
}

export { sweepRateCounterRows as sweepAiReadQuotaRows };
