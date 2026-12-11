import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";

import { localizePath, resolveLocale, UNLOCALIZED_ROUTES } from "./routing";
import { STRAY_SEGMENT_PATTERN, UNMATCHABLE_PATH } from "./stray-segment";

describe("localizePath", () => {
    test("prefixes pages with the locale", () => {
        expect(localizePath("/", "en")).toBe("/en");
        expect(localizePath("/tools/uuid", "bn")).toBe("/bn/tools/uuid");
        expect(localizePath("/mock/abc/servers/def", "en")).toBe("/en/mock/abc/servers/def");
    });

    test("leaves route handlers alone, but not paths that merely share a prefix", () => {
        expect(localizePath("/api/mcp", "en")).toBeNull();
        expect(localizePath("/m/key/users", "en")).toBeNull();
        expect(localizePath("/s/alias", "en")).toBeNull();
        expect(localizePath("/s", "en")).toBeNull();
        expect(localizePath("/settings", "en")).toBe("/en/settings");
    });

    test("leaves well-known discovery paths alone, so they can answer a real 404", () => {
        expect(localizePath("/.well-known/oauth-protected-resource", "en")).toBeNull();
        expect(localizePath("/.well-known/oauth-protected-resource/api/mcp", "bn")).toBeNull();
        expect(localizePath("/.well-known/oauth-authorization-server", "en")).toBeNull();
        expect(localizePath("/.well-known", "en")).toBeNull();
    });

    test("leaves files and framework paths alone", () => {
        expect(localizePath("/robots.txt", "en")).toBeNull();
        expect(localizePath("/manifest.webmanifest", "en")).toBeNull();
        expect(localizePath("/fonts/noto.ttf", "en")).toBeNull();
        expect(localizePath("/_next/data/x", "en")).toBeNull();
    });

    test("a path already carrying a locale is prefixed again, so it 404s instead of duplicating", () => {
        expect(localizePath("/en/tools/uuid", "en")).toBe("/en/en/tools/uuid");
    });
});

describe("resolveLocale", () => {
    test("falls back to the default for a missing or unknown cookie", () => {
        expect(resolveLocale(undefined)).toBe("en");
        expect(resolveLocale("fr")).toBe("en");
        expect(resolveLocale("bn")).toBe("bn");
    });
});

describe("the stray-segment rewrite", () => {
    // path-to-regexp anchors a custom segment pattern the same way.
    const stray = new RegExp(`^/${STRAY_SEGMENT_PATTERN}$`);

    test("catches a bare segment that is not a locale", () => {
        for (const path of ["/nope.png", "/wp-login.php", "/.env", "/_foo", "/api", "/s"]) {
            expect(stray.test(path)).toBe(true);
        }
    });

    test("never catches a locale, the overview's internal path", () => {
        expect(stray.test("/en")).toBe(false);
        expect(stray.test("/bn")).toBe(false);
    });

    test("leaves deeper paths to the routes and the proxy", () => {
        expect(stray.test("/en/tools/uuid")).toBe(false);
        expect(stray.test("/a/b.webp")).toBe(false);
    });

    test("a name that only starts like a locale is still stray", () => {
        expect(stray.test("/english")).toBe(true);
        expect(stray.test("/bnx")).toBe(true);
    });
});

test("no dynamic segment sits directly under [locale], so the rewrite's target stays unmatched", () => {
    const localeDir = join(import.meta.dir, "..", "app", "[locale]");
    const children = readdirSync(localeDir, { withFileTypes: true }).filter((entry) =>
        entry.isDirectory(),
    );
    // A route group adds no segment, so its children count as direct children.
    const segments = children.flatMap((entry) =>
        entry.name.startsWith("(")
            ? readdirSync(join(localeDir, entry.name), { withFileTypes: true })
                  .filter((child) => child.isDirectory())
                  .map((child) => child.name)
            : [entry.name],
    );

    expect(segments.filter((name) => name.startsWith("["))).toEqual([]);
    expect(UNMATCHABLE_PATH.split("/")[1]).toBe("_");
});

test("every top-level route folder outside [locale] is listed as unlocalized", () => {
    const appDir = join(import.meta.dir, "..", "app");
    const folders = readdirSync(appDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && entry.name !== "[locale]")
        .map((entry) => `/${entry.name}`);

    expect(folders.filter((folder) => !UNLOCALIZED_ROUTES.includes(folder))).toEqual([]);
});
