import "server-only";

import { isMcpQuotaConfigured } from "@/modules/mcp/repository/rate-limit";
import { SITE_URL } from "@/modules/seo/domain/site";
import { hashLinkPassword } from "@/modules/short-links/domain/password";
import { linkBases } from "@/modules/short-links/domain/target";
import { isShortLinkStorageConfigured } from "@/modules/short-links/repository/config";
import {
    createShortLink,
    findShortLinkByEditToken,
    updateShortLink,
} from "@/modules/short-links/repository/links";
import { spendRateCounters } from "@/modules/tools/repository/rate-counter";

import type { LinkPorts } from "../domain/links";

/**
 * The shortener's repository behind `LinkPorts`, and the hourly creation allowance.
 *
 * The allowance is two counters under their own namespace, so it can never land on a row the MCP
 * limiter or a studio is using even though all share `service_quota`: one per GitHub account, one
 * per calling address. The address one is what a person making many accounts from one network meets.
 * Without a database and the salt the allowance cannot run, and **an allowance that cannot run
 * refuses** (rule 10): an unmetered redirect minter is a phishing service.
 */

const HOUR_MS = 60 * 60 * 1_000;
export const LINK_ALLOWANCE_PER_ACCOUNT = 10;
export const LINK_ALLOWANCE_PER_ADDRESS = 30;
const NAMESPACE = "ext:links:create";

export function linkPortsFor(githubId: number, address: string, host: string | null): LinkPorts {
    return {
        storageReady: () => isShortLinkStorageConfigured() && isMcpQuotaConfigured(),
        spendAllowance: async () => {
            const outcome = await spendRateCounters<"account" | "address">({
                salt: process.env.MCP_IP_SALT ?? "",
                namespace: NAMESPACE,
                counters: [
                    {
                        bucket: "account",
                        value: `gh:${githubId}`,
                        limit: LINK_ALLOWANCE_PER_ACCOUNT,
                    },
                    { bucket: "address", value: address, limit: LINK_ALLOWANCE_PER_ADDRESS },
                ],
                fallback: { bucket: "account", limit: LINK_ALLOWANCE_PER_ACCOUNT },
                windowMs: HOUR_MS,
            });

            return outcome !== null && outcome.verdict.allowed;
        },
        hashPassword: async (password) => {
            const hashed = await hashLinkPassword(password);

            return hashed.ok
                ? { ok: true, value: hashed.hash }
                : { ok: false, reason: hashed.reason };
        },
        create: createShortLink,
        find: findShortLinkByEditToken,
        update: updateShortLink,
        siteOrigin: SITE_URL,
        redirectBase: linkBases("shortener", SITE_URL, host).redirect,
        now: () => Date.now(),
    };
}
