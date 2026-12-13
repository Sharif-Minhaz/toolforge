import { describe, expect, test } from "bun:test";

import { checkedServerUrl, DEFAULT_SERVER_URL } from "../src/core/server-url";

describe("the server address the extension sends credentials to", () => {
    test("keeps an HTTPS address, and plain HTTP only to this machine", () => {
        expect(checkedServerUrl("https://staging.example.com")).toBe("https://staging.example.com");
        expect(checkedServerUrl("http://localhost:3000")).toBe("http://localhost:3000");
        expect(checkedServerUrl("http://127.0.0.1:3000/")).toBe("http://127.0.0.1:3000/");
    });

    test("falls back to the real server for anything else", () => {
        for (const raw of [
            undefined,
            "",
            "not a url",
            "http://attacker.example",
            "https://user:pass@attacker.example",
            "file:///etc/passwd",
            "javascript:alert(1)",
        ]) {
            expect(checkedServerUrl(raw), String(raw)).toBe(DEFAULT_SERVER_URL);
        }
    });
});
