import { describe, expect, test } from "bun:test";

import { parseChannels } from "./release";

describe("bun run release — which channels", () => {
    test("nothing, `all` or `--all` means every channel", () => {
        for (const args of [[], ["all"], ["--all"]]) {
            expect(parseChannels(args)).toEqual({ ok: true, input: "all" });
        }
    });

    test("names, spaced or comma-separated, become one list without repeats", () => {
        expect(parseChannels(["marketplace", "openvsx,Discord", "discord"])).toEqual({
            ok: true,
            input: "marketplace,openvsx,discord",
        });
    });

    test("an unknown name is refused rather than ignored", () => {
        expect(parseChannels(["marketplace", "playstore"])).toEqual({
            ok: false,
            unknown: ["playstore"],
        });
    });
});
