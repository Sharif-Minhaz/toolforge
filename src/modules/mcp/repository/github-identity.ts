import "server-only";

import { ANONYMOUS_CALLER, type CallerIdentity } from "../domain/caller";
import {
    GithubVerificationCache,
    sha256Hex,
    verifyGithubToken,
    type GithubRefusal,
} from "../domain/github-token";
import { spendMcpQuota } from "./rate-limit";

/**
 * The deployment's binding of `verifyGithubToken`: the real `fetch`, the real
 * clock and one cache for the life of the instance.
 *
 * **A token this instance has not seen costs an outbound call to GitHub, so it is
 * metered before it is made.** Without that, anybody could send tokens shaped
 * like GitHub's — each one distinct, so the cache never answers — and make this
 * server call GitHub as fast as they could send them. A first sight of a token
 * spends the calling address's budget (and the global `github_verify` bucket)
 * first; a token already verified is answered from memory and spends nothing
 * extra. If the meter cannot run, the answer is a refusal (`unconfigured`):
 * rule 10.
 */

const cache = new GithubVerificationCache();

export const GITHUB_VERIFY_BUCKET = "github_verify";

export type GithubAuthentication =
    | { readonly ok: true; readonly caller: Extract<CallerIdentity, { kind: "github" }> }
    | { readonly ok: false; readonly reason: GithubRefusal | "rate_limited" | "unconfigured" };

export async function authenticateGithub(
    token: string,
    address: string,
): Promise<GithubAuthentication> {
    const seen = cache.get(await sha256Hex(token), Date.now()) !== null;

    if (!seen) {
        const spend = await spendMcpQuota(address, GITHUB_VERIFY_BUCKET, ANONYMOUS_CALLER);

        if (spend === null) {
            return { ok: false, reason: "unconfigured" };
        }

        if (!spend.verdict.allowed) {
            return { ok: false, reason: "rate_limited" };
        }
    }

    const verified = await verifyGithubToken(token, {
        fetch: (url, init) => fetch(url, init),
        now: () => new Date(),
        cache,
        digest: sha256Hex,
    });

    return verified.ok
        ? { ok: true, caller: { kind: "github", githubId: verified.githubId } }
        : { ok: false, reason: verified.reason };
}
