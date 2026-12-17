import type { SeededRandom } from "@/modules/tools/domain/seeded-random";

/**
 * What a mock endpoint draws on top of the shared seeded source.
 *
 * The brief asked for deterministic execution while listing `Random`, `UUID`
 * and `Random Name` as nodes; those two cannot both hold. What is achievable —
 * and what is actually worth having — is **reproducibility**: a request may
 * carry a seed, and the same graph over the same request with the same seed
 * produces byte-identical output. That is what makes a mock usable as a test
 * fixture rather than only as a demo.
 *
 * **Not for anything that has to be unguessable.** Workspace secrets and
 * recovery keys are drawn from `crypto.getRandomValues` in `credentials.ts`;
 * this generates fake customer names.
 */

const HEX = "0123456789abcdef";

/**
 * A version 4 UUID from the seeded source.
 *
 * `crypto.randomUUID` would be better randomness and worse behaviour: it cannot
 * be seeded, so an endpoint returning an id would break the reproducibility
 * invariant for every caller who relied on it. The version and variant nibbles
 * are set exactly as RFC 9562 requires, so what comes out is a real v4 that any
 * parser accepts — it is simply drawn from a source that repeats on demand.
 */
export function seededUuid(random: SeededRandom): string {
    let out = "";

    for (let index = 0; index < 36; index += 1) {
        if (index === 8 || index === 13 || index === 18 || index === 23) {
            out += "-";
            continue;
        }

        if (index === 14) {
            out += "4";
            continue;
        }

        const nibble = Math.floor(random() * 16);

        // The variant nibble is 8, 9, a or b — the top two bits fixed to `10`.
        out += index === 19 ? HEX[(nibble & 0x3) | 0x8] : HEX[nibble];
    }

    return out;
}

/**
 * The seed a request runs under.
 *
 * Explicit when the caller asked for one, so a test can pin a fixture; derived
 * from the endpoint and the path otherwise, so two different routes do not
 * return the same "random" name while a single route stays stable enough to be
 * recognisable between calls.
 */
export function resolveSeed(
    explicit: string | undefined,
    endpointId: string,
    path: string,
): string {
    const trimmed = explicit?.trim();

    return trimmed !== undefined && trimmed !== "" ? trimmed : `${endpointId}:${path}`;
}
