import { describe, expect, test } from "bun:test";

import { buildAgentPrompt } from "@/modules/mcp/domain/agent-prompt";

/**
 * The prompt is text a stranger's agent will act on, so what it says is part of
 * the product's safety and not just its copy. These pin the things that must
 * stay true however the wording is edited.
 */

const OPEN = buildAgentPrompt({
    mode: "offline",
    url: "https://example.com/api/mcp",
    toolCount: 40,
});
const ACCOUNT = buildAgentPrompt({
    mode: "account",
    url: "https://example.com/api/mcp/account",
    toolCount: 45,
});

describe("buildAgentPrompt", () => {
    test("puts the exact address into every client's command", () => {
        for (const prompt of [OPEN, ACCOUNT]) {
            const url = prompt.includes("/account")
                ? "https://example.com/api/mcp/account"
                : "https://example.com/api/mcp";

            expect(prompt).toContain(`claude mcp add --transport http toolforge ${url}`);
            expect(prompt).toContain(`codex mcp add toolforge --url ${url}`);
            expect(prompt).toContain(`"url": "${url}"`);
            expect(prompt).toContain(`"type":"http","url":"${url}"`);
        }
    });

    test("never points the open prompt at the sign-in endpoint, or the reverse", () => {
        expect(OPEN).not.toContain("/api/mcp/account");
        expect(ACCOUNT.match(/https:\/\/example\.com\/api\/mcp(?!\/account)/g)).toBeNull();
    });

    test("tells an agent that is a chat app to hand the job back", () => {
        expect(OPEN).toContain("you cannot add a connector yourself");
        expect(OPEN).toContain("ChatGPT");
    });

    test("leaves the Google sign-in to the reader, and only on the endpoint that needs it", () => {
        expect(ACCOUNT).toContain("You cannot do that step");
        expect(ACCOUNT).toContain("/mcp");
        expect(ACCOUNT).toContain("codex mcp login toolforge");
        expect(OPEN).not.toContain("sign in with Google once");
    });

    test("limits what the agent may change and forbids storing a secret", () => {
        for (const prompt of [OPEN, ACCOUNT]) {
            expect(prompt).toContain("Change nothing except adding this one server");
            expect(prompt).toContain("Store no token or secret");
        }
    });

    test("states the tool count to check the connection against, in sequence", () => {
        expect(OPEN).toContain("I expect\n   40.");
        expect(ACCOUNT).toContain("I expect\n   45.");
        expect(OPEN).toMatch(/\n3\. Call toolforge_catalog_list/);
        expect(ACCOUNT).toMatch(/\n4\. Call toolforge_catalog_list/);
    });

    test("checks each endpoint for the answer it actually gives", () => {
        // The sign-in endpoint answers 401 before anybody has signed in, so the
        // probe there must expect that — and show the headers to see it.
        expect(ACCOUNT).toContain("curl -sS -i");
        expect(ACCOUNT).toContain("HTTP 401");
        expect(OPEN).not.toContain("curl -sS -i");
        expect(OPEN).toContain("serverInfo name");
    });

    test("contains no placeholder token", () => {
        expect(OPEN).not.toContain("YOUR_TOKEN");
        expect(ACCOUNT).not.toContain("YOUR_TOKEN");
    });
});
