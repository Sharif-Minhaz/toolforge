import { describe, expect, test } from "bun:test";

import {
    describeRedirect,
    describeScopes,
    displayClientName,
    isSafeRedirectUrl,
    parseNotice,
    parseAuthorizationId,
    safeNextPath,
    withNotice,
} from "@/modules/account/domain/consent";

describe("parseAuthorizationId", () => {
    test("accepts the shapes an auth server issues", () => {
        for (const id of [
            "abc123",
            "a-b_c",
            "0f8fad5b-d9cb-469f-a165-70867728950e",
            "A".repeat(128),
        ]) {
            expect(parseAuthorizationId(id)).toBe(id);
        }
    });

    // The id is placed into a request path by the auth client, so each of these
    // is a way to point that request somewhere else.
    test("refuses anything that could change the request path or query", () => {
        for (const id of [
            "",
            "../admin",
            "a/b",
            "a?b=1",
            "a#b",
            "a b",
            "a%2fb",
            "a.b",
            "A".repeat(129),
        ]) {
            expect(parseAuthorizationId(id)).toBeNull();
        }
    });

    test("refuses non-strings", () => {
        for (const value of [undefined, null, 5, ["a"], {}]) {
            expect(parseAuthorizationId(value)).toBeNull();
        }
    });
});

describe("safeNextPath", () => {
    test("allows the account page", () => {
        expect(safeNextPath("/account")).toBe("/account");
    });

    test("allows the consent page and keeps only a valid authorization id", () => {
        expect(safeNextPath("/oauth/consent?authorization_id=abc-123")).toBe(
            "/oauth/consent?authorization_id=abc-123",
        );
        expect(safeNextPath("/oauth/consent?authorization_id=abc&evil=1")).toBe(
            "/oauth/consent?authorization_id=abc",
        );
    });

    test("refuses the consent page without a usable id", () => {
        expect(safeNextPath("/oauth/consent")).toBeNull();
        expect(safeNextPath("/oauth/consent?authorization_id=../x")).toBeNull();
    });

    test("refuses every way of leaving the site", () => {
        for (const value of [
            "https://evil.example/account",
            "//evil.example/account",
            "/\\evil.example/account",
            "javascript:alert(1)",
            "http:evil.example",
            "///evil.example",
        ]) {
            expect(safeNextPath(value)).toBeNull();
        }
    });

    test("refuses paths that are on the site but not on the list", () => {
        for (const value of [
            "/",
            "/tools/uuid",
            "/account/extra",
            "/api/auth/callback",
            "/Account",
        ]) {
            expect(safeNextPath(value)).toBeNull();
        }
    });

    test("refuses empty, oversized and non-string input", () => {
        expect(safeNextPath("")).toBeNull();
        expect(safeNextPath(`/account?${"a=1&".repeat(200)}`)).toBeNull();
        expect(safeNextPath(undefined)).toBeNull();
        expect(safeNextPath(42)).toBeNull();
    });
});

describe("describeScopes", () => {
    test("separates scopes the page has wording for from the rest", () => {
        expect(describeScopes("openid email custom:thing")).toEqual([
            { scope: "openid" },
            { scope: "email" },
            { raw: "custom:thing" },
        ]);
    });

    test("drops blanks and repeats", () => {
        expect(describeScopes("  email   email  ")).toEqual([{ scope: "email" }]);
        expect(describeScopes("")).toEqual([]);
    });

    test("refuses a scope long enough to push the card around", () => {
        expect(describeScopes("a".repeat(65))).toEqual([]);
    });
});

describe("displayClientName", () => {
    test("passes an ordinary name through", () => {
        expect(displayClientName("Claude", "An app")).toBe("Claude");
    });

    test("falls back when nothing printable is left", () => {
        expect(displayClientName("", "An app")).toBe("An app");
        expect(displayClientName("\u0000​‮", "An app")).toBe("An app");
    });

    test("strips bidirectional overrides, which can reorder what the card says", () => {
        expect(displayClientName("Good‮evil", "An app")).toBe("Goodevil");
    });

    test("collapses whitespace and caps the length", () => {
        expect(displayClientName("a \n\t b", "x")).toBe("a b");
        expect(displayClientName("n".repeat(200), "x")).toHaveLength(81);
    });
});

describe("describeRedirect", () => {
    test("shows the host, which is the part a client cannot fake", () => {
        expect(describeRedirect("https://claude.ai/api/mcp/auth_callback")).toBe("claude.ai");
        expect(describeRedirect("http://localhost:6274/oauth/callback")).toBe("localhost:6274");
    });

    test("shows a custom scheme whole, since there is no host", () => {
        expect(describeRedirect("cursor://anysphere.cursor-mcp/oauth/callback")).toBe(
            "anysphere.cursor-mcp",
        );
        expect(describeRedirect("vscode:/auth")).toBe("vscode://");
    });

    test("returns nothing for something that is not an address", () => {
        expect(describeRedirect("not a url")).toBe("");
    });
});

describe("withNotice", () => {
    test("adds a notice to a bare path or to an existing query", () => {
        expect(withNotice("/account", "sign_in_failed")).toBe("/account?notice=sign_in_failed");
        expect(withNotice("/oauth/consent?authorization_id=a", "decision_failed")).toBe(
            "/oauth/consent?authorization_id=a&notice=decision_failed",
        );
    });
});

describe("parseNotice", () => {
    test("accepts a named notice and nothing else", () => {
        expect(parseNotice("sign_in_failed")).toBe("sign_in_failed");
        expect(parseNotice("<script>")).toBeNull();
        expect(parseNotice(undefined)).toBeNull();
    });
});

describe("isSafeRedirectUrl", () => {
    test("allows web, loopback and custom-scheme redirects", () => {
        for (const url of [
            "https://claude.ai/cb?code=1&state=2",
            "http://127.0.0.1:33418/cb?code=1",
            "cursor://anysphere.cursor-mcp/oauth/callback?code=1",
        ]) {
            expect(isSafeRedirectUrl(url)).toBe(true);
        }
    });

    test("refuses schemes that run code or read local files", () => {
        for (const url of [
            "javascript:alert(1)",
            "data:text/html,x",
            "file:///etc/passwd",
            "vbscript:x",
            "not a url",
        ]) {
            expect(isSafeRedirectUrl(url)).toBe(false);
        }
    });
});
