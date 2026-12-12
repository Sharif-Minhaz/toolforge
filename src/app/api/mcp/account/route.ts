import { handleMcpRequest } from "@/modules/mcp/repository/handle";

/**
 * The MCP endpoint that requires sign-in on every request.
 *
 * Plumbing, like its sibling at `/api/mcp`: the `"account"` argument is the only
 * difference, and `handleMcpRequest` carries all of the reasoning. It is a
 * separate route rather than a mode of the first because a client learns it
 * must sign in from a `401` when it *connects* — see
 * `docs/case-studies/mcp.md`.
 */

export async function POST(request: Request): Promise<Response> {
    return handleMcpRequest(request, "account");
}

export async function GET(request: Request): Promise<Response> {
    return handleMcpRequest(request, "account");
}

export async function DELETE(request: Request): Promise<Response> {
    return handleMcpRequest(request, "account");
}

export async function OPTIONS(request: Request): Promise<Response> {
    return handleMcpRequest(request, "account");
}
