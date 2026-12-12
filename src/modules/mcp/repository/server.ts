import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";

import { logEvent } from "@/modules/observability/domain/logger";
import type { JsonValue } from "@/modules/tools/types/json-document";

import { absoluteUrl } from "@/modules/seo/domain/site";

import { decideMcpAccess } from "../domain/access";
import { ANONYMOUS_CALLER, type CallerIdentity } from "../domain/caller";
import { MCP_ACCOUNT_ENDPOINT_PATH, MCP_TOKEN_ENV } from "../domain/constants";
import { buildMcpIdentity } from "../domain/identity";
import type { McpTool, McpToolOutcome } from "../types";
import { MCP_TOOLS } from "../tools";

/**
 * The registry, handed to the SDK.
 *
 * Everything above this file is ours and framework-free; everything below it is
 * the protocol's. The seam is deliberate and it is what keeps the whole tool
 * set testable without a transport — `MCP_TOOLS` can be called directly, and
 * this file is the only place that knows what a content block is.
 *
 * A fresh server per request, which is what stateless Streamable HTTP means:
 * no session to keep, nothing held between calls, and therefore nothing for a
 * serverless instance to lose when it is recycled. Registering twenty-eight
 * tools is building twenty-eight closures over schemas that already exist, so
 * the cost is not worth a cache that would have to be invalidated.
 *
 * **No `server-only` marker here, unlike its neighbours in this directory, and
 * that is deliberate rather than an oversight.** This file opens no connection,
 * reads no secret store and holds no database client; the one environment read
 * is a non-public variable, which a client bundle would see as `undefined`
 * rather than leak. What it does do is decide the exact bytes another program
 * receives — and `tests/protocol.test.ts` checks those bytes by driving it with
 * the SDK's own client, which it could not import if this module refused to
 * load outside a server runtime. The marker stays on `handle.ts` and
 * `rate-limit.ts`, which genuinely do touch the request and the database.
 */

/**
 * Our outcome, as the protocol says it.
 *
 * **The text block carries the whole answer, not a summary of it**, and that
 * sentence is the fix for the one bug that made every tool here look broken.
 *
 * The first version put only `summary` in `content` and the real payload in
 * `structuredContent`, on the assumption that a client reads both. Clients do
 * not agree about that. Claude Code surfaced `structuredContent` and everything
 * worked; the claude.ai connector surfaced `content` alone, so a model asked to
 * encode a string received the literal text `Encoded 20 bytes` and nothing else
 * — and, having been handed no output, went away and did the work itself. Every
 * tool appeared to answer, and every answer was useless.
 *
 * The specification is explicit about this and we were not following it: a tool
 * returning structured content SHOULD also return the serialized JSON in a text
 * block. So both fields now carry the same object. A client that reads either
 * one gets the complete result, and a client that reads both sees no
 * disagreement.
 *
 * `structuredContent` is kept rather than dropped even though no tool here
 * declares an `outputSchema` — it costs one field, and it is what the clients
 * that do prefer it will read.
 *
 * A refusal sets `isError`, so a client renders it as a failed call rather than
 * as an answer that happens to contain the word "refused".
 */
function toCallToolResult(outcome: McpToolOutcome): CallToolResult {
    const data = outcome.ok ? outcome.data : (outcome.data ?? { reason: outcome.reason });
    const payload = { summary: outcome.summary, ...asRecord(data) };

    return {
        // Compact rather than indented. A model parses either, and the domain
        // report is large enough that the whitespace would be a real cost.
        content: [{ type: "text", text: JSON.stringify(payload) }],
        structuredContent: payload,
        ...(outcome.ok ? {} : { isError: true }),
    };
}

/** `structuredContent` must be an object; a bare array or string is wrapped. */
function asRecord(data: JsonValue): Record<string, JsonValue> {
    return typeof data === "object" && data !== null && !Array.isArray(data)
        ? data
        : { value: data };
}

/**
 * The token gate, applied per tool rather than per request.
 *
 * Per request would mean either locking the whole endpoint behind a secret —
 * which would cost every offline tool its reason for being open — or leaving
 * the networked one open. Per tool is the only arrangement where "encode this
 * base64" needs nothing and "inspect this domain" needs the token.
 *
 * Read from the environment on every call rather than captured at module load,
 * so a deployment that sets the variable does not need a restart to mean it.
 */
function checkAccess(
    tool: McpTool,
    token: string | null,
    caller: CallerIdentity,
): McpToolOutcome | null {
    const decision = decideMcpAccess(tool.kind, caller, token, process.env[MCP_TOKEN_ENV] ?? "");

    if (decision.allowed) {
        return null;
    }

    // Every refusal names the way out. A model that reads only "requires a
    // token" tells the reader to go and find one, and there is nothing for an
    // ordinary reader to find; a model that is told to add the account endpoint
    // can say exactly what to click.
    const signIn = `Sign in instead: add ${absoluteUrl(MCP_ACCOUNT_ENDPOINT_PATH)} as the connector and sign in with Google.`;

    return {
        ok: false,
        reason: decision.reason,
        summary:
            decision.reason === "token_missing"
                ? `${tool.name} makes outbound requests and needs a signed-in caller. ${signIn}`
                : `${tool.name} makes outbound requests and needs a signed-in caller or the operator's bearer token. ${signIn}`,
        data: {
            reason: decision.reason,
            tool: tool.name,
            signIn: absoluteUrl(MCP_ACCOUNT_ENDPOINT_PATH),
        },
    };
}

/**
 * Whether this caller is offered the networked tools at all.
 *
 * **Not offering them is the better refusal.** A tool the caller can see but not
 * use sends a model into a loop — it lists, calls, is refused, and explains the
 * refusal to somebody who cannot act on it. An anonymous connection to the open
 * endpoint therefore lists only the offline tools, and the networked ones appear
 * exactly where they work: on the sign-in endpoint, or on the open one for a
 * caller who presented the operator's token. The per-tool check below stays as
 * the second lock, because the first is only about what is advertised.
 *
 * The decision is made once per request, when the server is built, which is the
 * only moment a stateless server can make it: there is no later `tools/list` to
 * answer differently.
 */
function offersNetworkTools(token: string | null, caller: CallerIdentity): boolean {
    return decideMcpAccess("network", caller, token, process.env[MCP_TOKEN_ENV] ?? "").allowed;
}

export function buildMcpServer(
    bearerToken: string | null,
    caller: CallerIdentity = ANONYMOUS_CALLER,
): McpServer {
    const networkOffered = offersNetworkTools(bearerToken, caller);

    const server = new McpServer(buildMcpIdentity(), {
        capabilities: { tools: {} },
        instructions: `ToolForge exposes developer utilities that run on the server: encoding, hashing, encryption, JWTs, formatting and text comparison. Call toolforge_catalog_list to see every tool the site offers, including the image tools that only run in a browser tab and are therefore not callable here.${
            networkOffered
                ? ""
                : ` The tools that look up domains, subdomains, IP addresses, link previews and gold prices make outbound requests and are not offered on this connection. They are on ${absoluteUrl(MCP_ACCOUNT_ENDPOINT_PATH)}, which asks the user to sign in once with Google.`
        }`,
    });

    for (const tool of MCP_TOOLS) {
        if (tool.kind === "network" && !networkOffered) {
            continue;
        }

        server.registerTool(
            tool.name,
            {
                title: tool.title,
                description: tool.description,
                // The schema object rather than its shape: the SDK builds a
                // permissive object from a bare shape, and what has to reach
                // the client is the strict one `defineMcpTool` produced, so the
                // published JSON Schema carries `additionalProperties: false`.
                inputSchema: tool.inputSchema,
                annotations: {
                    title: tool.title,
                    readOnlyHint: tool.readOnly,
                    // Nothing here can delete or overwrite anything: the tools
                    // either compute or read. Saying so lets a client skip a
                    // confirmation prompt it would otherwise be right to show.
                    destructiveHint: false,
                    openWorldHint: tool.kind === "network",
                },
            },
            async (rawArguments: unknown): Promise<CallToolResult> => {
                const refusal = checkAccess(tool, bearerToken, caller);

                if (refusal !== null) {
                    return toCallToolResult(refusal);
                }

                const outcome = await tool.run(rawArguments);

                // `defineMcpTool` turns a thrown error into this reason and
                // cannot log it — `domain/` has nowhere to write. Here it can.
                if (!outcome.ok && outcome.reason === "internal_error") {
                    logEvent("error", "mcp.tool_failed", { tool: tool.name });
                }

                return toCallToolResult(outcome);
            },
        );
    }

    return server;
}
