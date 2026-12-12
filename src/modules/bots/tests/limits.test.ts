import { describe, expect, test } from "bun:test";

import { callerRateKey } from "@/modules/mcp/domain/caller";

import {
    BOT_NETWORK_PER_PERSON_PER_MINUTE,
    BOT_OFFLINE_PER_PERSON_PER_MINUTE,
    dayCounters,
    discordAccountAge,
    minuteCounters,
    snowflakeCreatedAt,
} from "../domain/limits";
import { DEFAULT_DELETE_SECONDS, planSweep, TELEGRAM_DELETE_WINDOW_MS } from "../domain/sweep";

describe("caller keys", () => {
    test("the two platforms can never share a bucket, even with the same number", () => {
        expect(callerRateKey({ kind: "telegram", telegramId: 42 })).toBe("tg:42");
        expect(callerRateKey({ kind: "discord", discordId: "42" })).toBe("dc:42");
        expect(callerRateKey({ kind: "github", githubId: 42 })).toBe("gh:42");
    });
});

describe("counters", () => {
    test("a network tool is held to a lower per-person ceiling than an offline one", () => {
        const offline = minuteCounters("telegram", "tg:1", "toolforge_base64_convert", "plain");
        const network = minuteCounters("telegram", "tg:1", "toolforge_ip_globe_map", "network");

        expect(offline[0].limit).toBe(BOT_OFFLINE_PER_PERSON_PER_MINUTE);
        expect(network[0].limit).toBe(BOT_NETWORK_PER_PERSON_PER_MINUTE.telegram);
        expect(network[0].limit).toBeLessThan(offline[0].limit);
        expect(network[1].limit).toBeLessThan(offline[1].limit);
    });

    test("Telegram, which has no account age, is held lower than Discord", () => {
        expect(BOT_NETWORK_PER_PERSON_PER_MINUTE.telegram).toBeLessThan(
            BOT_NETWORK_PER_PERSON_PER_MINUTE.discord,
        );
    });

    test("the daily counters name the person and the whole deployment", () => {
        const [person, deployment] = dayCounters("dc:7");

        expect(person).toMatchObject({ bucket: "personDay", value: "dc:7" });
        expect(deployment).toMatchObject({ bucket: "deploymentDay", value: "all" });
        expect(deployment.limit).toBeGreaterThan(person.limit);
    });

    test("every counter in one call names a different bucket", () => {
        const buckets = minuteCounters("discord", "dc:1", "t", "plain").map((c) => c.bucket);

        expect(new Set(buckets).size).toBe(buckets.length);
    });
});

describe("Discord account age", () => {
    // 175928847299117063 is the example id in Discord's own documentation:
    // 2016-04-30 11:18:25.796 UTC.
    test("a snowflake decodes to the time Discord documents for it", () => {
        expect(snowflakeCreatedAt("175928847299117063")?.toISOString()).toBe(
            "2016-04-30T11:18:25.796Z",
        );
    });

    test("an old account passes", () => {
        expect(discordAccountAge("175928847299117063", new Date("2026-12-12"))).toEqual({
            old: true,
        });
    });

    test("a day-old account is refused with the days it still has to wait", () => {
        const now = new Date("2026-12-12T12:00:00Z");
        const created = BigInt(now.getTime() - 24 * 3600 * 1000 - 1_420_070_400_000) << 22n;

        expect(discordAccountAge(String(created), now)).toEqual({ old: false, daysLeft: 6 });
    });

    test("something that is not a snowflake is not waved through", () => {
        expect(discordAccountAge("not-an-id", new Date())).toBeNull();
        expect(snowflakeCreatedAt("123")).toBeNull();
    });
});

describe("planSweep", () => {
    const now = new Date("2026-12-12T12:00:00Z");
    const at = (minutesAgo: number) => new Date(now.getTime() - minutesAgo * 60_000);
    const row = (id: string, dueMinutesAgo: number, sentMinutesAgo: number) => ({
        id,
        dueAt: at(dueMinutesAgo),
        createdAt: at(sentMinutesAgo),
    });

    test("only what is due is attempted, oldest first", () => {
        const plan = planSweep([row("b", 1, 11), row("a", 5, 15), row("later", -5, 5)], now);

        expect(plan.attempt.map((entry) => entry.id)).toEqual(["a", "b"]);
        expect(plan.waiting).toBe(1);
    });

    test("a message past Telegram's 48-hour window is dropped, not attempted", () => {
        const old = row("old", 0, TELEGRAM_DELETE_WINDOW_MS / 60_000 + 1);
        const plan = planSweep([old, row("fresh", 1, 11)], now);

        expect(plan.expired.map((entry) => entry.id)).toEqual(["old"]);
        expect(plan.attempt.map((entry) => entry.id)).toEqual(["fresh"]);
    });

    test("exactly 48 hours old is already too old", () => {
        const plan = planSweep([row("edge", 0, TELEGRAM_DELETE_WINDOW_MS / 60_000)], now);

        expect(plan.expired).toHaveLength(1);
    });

    test("a short time budget caps how many are attempted at once", () => {
        const rows = Array.from({ length: 10 }, (_, index) => row(`r${index}`, index + 1, 100));

        expect(planSweep(rows, now, 3).attempt).toHaveLength(3);
    });

    test("the default delay is ten minutes", () => {
        expect(DEFAULT_DELETE_SECONDS).toBe(600);
    });
});
