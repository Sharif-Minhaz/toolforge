import { handleHostedRequest } from "@/modules/extension-api/repository/handle";

/**
 * The VS Code extension's hosted JSON and GraphQL servers. See
 * `extension-api/repository/handle.ts` for the gates and why this is a Route Handler.
 */
export async function POST(request: Request): Promise<Response> {
    return handleHostedRequest(request);
}
