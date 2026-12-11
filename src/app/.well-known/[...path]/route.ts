/**
 * Every `/.well-known/*` path this site does not serve, answered with a real
 * 404.
 *
 * Discovery documents are read by programs, and programs read the status code.
 * Before this file existed the proxy localized these paths into
 * `[locale]/[...missing]`, whose `notFound()` lands after the streamed shell has
 * already committed a 200 — so ChatGPT, probing
 * `/.well-known/oauth-protected-resource` while adding the MCP connector with
 * "No authentication", received a 200 HTML page, took it for malformed OAuth
 * metadata, and refused the connector. A Route Handler sets its status before
 * any body is written, so this answer cannot turn soft.
 *
 * JSON rather than HTML because the caller is a client, never a reader. A more
 * specific route beside this one — the OAuth resource metadata the MCP sign-in
 * will add — takes precedence over this catch-all without touching it.
 */

const NOT_FOUND_HEADERS: ReadonlyArray<readonly [string, string]> = [
    ["content-type", "application/json"],
    ["cache-control", "public, max-age=300"],
    ["x-content-type-options", "nosniff"],
    ["x-robots-tag", "noindex, nofollow"],
    // Browser-based MCP clients probe this cross-origin; a CORS failure would
    // read as a network error rather than as the absence it is.
    ["access-control-allow-origin", "*"],
];

function notFoundHeaders(): Headers {
    const headers = new Headers();

    for (const [name, value] of NOT_FOUND_HEADERS) {
        headers.set(name, value);
    }

    return headers;
}

export function GET(): Response {
    return new Response(JSON.stringify({ error: "not_found" }), {
        status: 404,
        headers: notFoundHeaders(),
    });
}

export function HEAD(): Response {
    return new Response(null, { status: 404, headers: notFoundHeaders() });
}
