import { handleLinkRequest } from "@/modules/extension-api/repository/handle-links";

/**
 * The VS Code extension's URL shortener. See `extension-api/repository/handle-links.ts` for the
 * gates and why this is a Route Handler.
 */
export async function POST(request: Request): Promise<Response> {
    return handleLinkRequest(request);
}
