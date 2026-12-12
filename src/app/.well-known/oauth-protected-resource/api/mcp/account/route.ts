import { MCP_ACCOUNT_ENDPOINT_PATH } from "@/modules/mcp/domain/constants";
import { oauthIssuer } from "@/modules/mcp/repository/oauth-identity";
import { absoluteUrl } from "@/modules/seo/domain/site";

/**
 * OAuth protected-resource metadata (RFC 9728) for `/api/mcp/account`.
 *
 * This is the document a client follows after it is refused with a `401`: it
 * names the authorization server, and from there the client registers itself,
 * sends the reader to sign in, and comes back with a token. It is a Route
 * Handler, not a page, because the reader is a program and reads the status
 * and the `content-type` — the same reason the rest of `/.well-known` is one.
 *
 * **Only the account endpoint is described.** The open endpoint, `/api/mcp`,
 * deliberately has no metadata: a client that finds some treats the server as
 * one that needs OAuth and refuses to connect without it, which would take away
 * the anonymous access the endpoint exists for. `/.well-known/oauth-protected-resource`
 * and its path-inserted form for `/api/mcp` therefore stay the real 404 that
 * the catch-all beside this folder answers.
 *
 * With no project URL configured there is no server to name, so this is a 404
 * too, and the client is left to say the connector does not support sign-in
 * rather than being sent to an address that does not exist.
 */

const HEADERS: ReadonlyArray<readonly [string, string]> = [
    ["content-type", "application/json"],
    ["cache-control", "public, max-age=300"],
    ["x-content-type-options", "nosniff"],
    ["access-control-allow-origin", "*"],
    ["access-control-allow-methods", "GET, HEAD, OPTIONS"],
    ["access-control-max-age", "86400"],
];

function headers(): Headers {
    const out = new Headers();

    for (const [name, value] of HEADERS) {
        out.set(name, value);
    }

    return out;
}

export function GET(): Response {
    const issuer = oauthIssuer();

    if (issuer === null) {
        return new Response(JSON.stringify({ error: "not_found" }), {
            status: 404,
            headers: headers(),
        });
    }

    return new Response(
        JSON.stringify({
            resource: absoluteUrl(MCP_ACCOUNT_ENDPOINT_PATH),
            authorization_servers: [issuer],
            bearer_methods_supported: ["header"],
            resource_name: "ToolForge MCP (signed in)",
        }),
        { status: 200, headers: headers() },
    );
}

export function HEAD(): Response {
    return new Response(null, { status: oauthIssuer() === null ? 404 : 200, headers: headers() });
}

export function OPTIONS(): Response {
    return new Response(null, { status: 204, headers: headers() });
}
