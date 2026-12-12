import { describe, expect, test } from "bun:test";

import { BOT_OPERATIONS } from "../domain/catalogue";
import { resolveCommand } from "../domain/operations";
import { BOT_DAILY_NAMESPACE, BOT_RATE_NAMESPACE } from "../domain/limits";
import { callerFor, runOperation, type RunPorts, type SpendResult } from "../domain/run";

const NOW = new Date("2026-12-12T12:00:00Z");
const OLD_DISCORD = "175928847299117063";

function operation(command: string) {
    const found = resolveCommand(BOT_OPERATIONS, command);

    if (found === null) {
        throw new Error(command);
    }

    return found;
}

function ports(answer: (namespace: string) => SpendResult) {
    const spent: string[] = [];
    const value: RunPorts = {
        now: () => NOW,
        spend: async (namespace) => {
            spent.push(namespace);

            return answer(namespace);
        },
    };

    return { value, spent };
}

const ALLOW: SpendResult = { allowed: true, retryAfterSeconds: 1 };

describe("runOperation", () => {
    test("a Telegram call is metered once and then runs the tool", async () => {
        const { value, spent } = ports(() => ALLOW);
        const result = await runOperation(value, {
            platform: "telegram",
            personId: "42",
            operation: operation("base64"),
            args: { text: "hi" },
        });

        expect(spent).toEqual([BOT_RATE_NAMESPACE]);
        expect(result).toMatchObject({ kind: "outcome", outcome: { ok: true } });
    });

    test("a limiter that cannot answer refuses the call and never runs the tool", async () => {
        const { value } = ports(() => null);
        const result = await runOperation(value, {
            platform: "telegram",
            personId: "42",
            operation: operation("base64"),
            args: { text: "hi" },
        });

        expect(result).toEqual({ kind: "refused", reason: "limiter_unavailable" });
    });

    test("over the ceiling is refused with the time to wait", async () => {
        const { value } = ports(() => ({ allowed: false, retryAfterSeconds: 17 }));
        const result = await runOperation(value, {
            platform: "telegram",
            personId: "42",
            operation: operation("base64"),
            args: { text: "hi" },
        });

        expect(result).toEqual({ kind: "refused", reason: "rate_limited", retryAfterSeconds: 17 });
    });

    test("a network tool also spends the daily counters, and a thrown daily limiter fails closed", async () => {
        const { value, spent } = ports((namespace) =>
            namespace === BOT_DAILY_NAMESPACE ? null : ALLOW,
        );
        const result = await runOperation(value, {
            platform: "telegram",
            personId: "42",
            operation: operation("ip_globe"),
            args: { address: "1.1.1.1" },
        });

        expect(spent).toEqual([BOT_RATE_NAMESPACE, BOT_DAILY_NAMESPACE]);
        expect(result).toEqual({ kind: "refused", reason: "limiter_unavailable" });
    });

    test("the daily ceiling is its own named refusal", async () => {
        const { value } = ports((namespace) =>
            namespace === BOT_DAILY_NAMESPACE ? { allowed: false, retryAfterSeconds: 9 } : ALLOW,
        );
        const result = await runOperation(value, {
            platform: "discord",
            personId: OLD_DISCORD,
            operation: operation("domain_inspector"),
            args: { domain: "example.com" },
        });

        expect(result).toEqual({ kind: "refused", reason: "daily_limit" });
    });

    test("a brand-new Discord account is refused for network tools before any counter is spent", async () => {
        const created = BigInt(NOW.getTime() - 3600_000 - 1_420_070_400_000) << 22n;
        const { value, spent } = ports(() => ALLOW);
        const result = await runOperation(value, {
            platform: "discord",
            personId: String(created),
            operation: operation("domain_inspector"),
            args: { domain: "example.com" },
        });

        expect(result).toMatchObject({ kind: "refused", reason: "account_too_new", daysLeft: 7 });
        expect(spent).toEqual([]);
    });

    test("a brand-new Discord account may still use offline tools", async () => {
        const created = BigInt(NOW.getTime() - 3600_000 - 1_420_070_400_000) << 22n;
        const { value } = ports(() => ALLOW);
        const result = await runOperation(value, {
            platform: "discord",
            personId: String(created),
            operation: operation("base64"),
            args: { text: "hi" },
        });

        expect(result.kind).toBe("outcome");
    });

    test("an id that is not a person's is refused", async () => {
        const { value, spent } = ports(() => ALLOW);

        expect(
            await runOperation(value, {
                platform: "telegram",
                personId: "abc",
                operation: operation("base64"),
                args: {},
            }),
        ).toEqual({ kind: "refused", reason: "access_denied" });
        expect(spent).toEqual([]);
        expect(callerFor("discord", "12")).toBeNull();
        expect(callerFor("telegram", "-5")).toBeNull();
    });
});
