import { describe, expect, test } from "bun:test";

import { parseChannels, versionToBumpTo, withChangelogEntry, withVersion } from "./release";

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

describe("bun run release — which version", () => {
    const has = (...versions: string[]) => new Set(versions);

    test("a version every marketplace already has moves to the next patch", () => {
        expect(versionToBumpTo("0.1.9", [has("0.1.9"), has("0.1.8", "0.1.9")])).toBe("0.1.10");
    });

    test("a version one marketplace is missing is kept, so a half-failed run can finish", () => {
        expect(versionToBumpTo("0.1.3", [has("0.1.3"), has("0.1.2")])).toBeNull();
        expect(versionToBumpTo("0.1.3", [has(), has()])).toBeNull();
    });

    test("a run for the bots alone never moves it", () => {
        expect(versionToBumpTo("0.1.3", [])).toBeNull();
    });

    test("a number either marketplace has used is passed over", () => {
        expect(versionToBumpTo("0.1.2", [has("0.1.2", "0.1.3"), has("0.1.2", "0.1.4")])).toBe(
            "0.1.5",
        );
    });

    test("a version it cannot count from is refused", () => {
        expect(() => versionToBumpTo("0.1.2-beta", [has("0.1.2-beta")])).toThrow();
    });

    test("the real manifest changes in its version and nowhere else", async () => {
        const text = await Bun.file("packages/vscode/package.json").text();
        const before = JSON.parse(text);
        const after = JSON.parse(withVersion(text, before.version, "9.9.9"));

        expect(after).toEqual({ ...before, version: "9.9.9" });
        expect(() => withVersion(text, "8.8.8", "9.9.9")).toThrow();
    });
});

describe("bun run release — the changelog", () => {
    const OLD = "# Changelog\n\n## 0.1.2\n\n- Old.\n";

    test("waiting notes are filed under the version", () => {
        expect(
            withChangelogEntry(
                "# Changelog\n\n## Unreleased\n\n- New.\n\n## 0.1.2\n\n- Old.\n",
                "0.1.3",
            ),
        ).toBe("# Changelog\n\n## 0.1.3\n\n- New.\n\n## 0.1.2\n\n- Old.\n");
    });

    test("without any, a plain entry goes on top", () => {
        expect(withChangelogEntry(OLD, "0.1.3")).toBe(
            "# Changelog\n\n## 0.1.3\n\n- Fixes and improvements.\n\n## 0.1.2\n\n- Old.\n",
        );
    });

    test("notes already written for it are left alone", () => {
        expect(withChangelogEntry(OLD, "0.1.2")).toBe(OLD);
    });
});
