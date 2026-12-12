import { buildProbeCommand } from "./clients";
import { MCP_SERVER_NAME } from "./constants";

/**
 * The text a reader pastes into a coding agent to have it connect ToolForge.
 *
 * Plain data in English, for the reason `clients.ts` gives: it contains commands
 * and file paths, and a translator handed one will eventually translate a word
 * of it. The surrounding page is localized; this is not.
 *
 * **What a prompt can and cannot do, checked against each client's own docs
 * (2026-12-12).** An agent can set up a client that has a command line or a
 * config file — Claude Code (`claude mcp add`), Codex (`codex mcp add`), Cursor
 * (`mcp.json`), VS Code (`code --add-mcp`). It cannot set up a chat app:
 * ChatGPT and claude.ai add a connector only through their settings screens,
 * and neither publishes a link or an API that pre-fills one. So the prompt says
 * so plainly and tells the agent to hand the reader the address instead of
 * pretending. And the sign-in step is always the reader's: OAuth ends in a
 * browser window an agent cannot click through.
 *
 * Two things the prompt is careful about, because it is text a stranger's
 * agent will obey: it contains no secret, and it names exactly what the agent
 * may change, so pasting it cannot be a way to get an agent to do something
 * wider than "add one server".
 */

export type AgentPromptMode = "offline" | "account";

export type AgentPromptInput = {
    readonly mode: AgentPromptMode;
    /** The absolute endpoint address, with no trailing slash. */
    readonly url: string;
    /** How many tools the agent should see afterwards, to check the connection. */
    readonly toolCount: number;
};

const CLIENT_STEPS = (url: string): string => `- Claude Code:
    claude mcp add --transport http ${MCP_SERVER_NAME} ${url}
- Codex (CLI or IDE extension):
    codex mcp add ${MCP_SERVER_NAME} --url ${url}
- Cursor: in ~/.cursor/mcp.json (or .cursor/mcp.json in this project), under "mcpServers", add
    "${MCP_SERVER_NAME}": { "url": "${url}" }
- VS Code:
    code --add-mcp '{"name":"${MCP_SERVER_NAME}","type":"http","url":"${url}"}'
- Anything else with remote MCP support: add a server named "${MCP_SERVER_NAME}" with transport
  Streamable HTTP (not SSE) and the URL above.`;

const SIGN_IN_STEP = `3. This server needs the user to sign in with Google once. You cannot do that step: it opens a
   browser window. Tell me to finish it, and wait. In Claude Code that is running /mcp and choosing
   ${MCP_SERVER_NAME}; in Codex it is \`codex mcp login ${MCP_SERVER_NAME}\`; Cursor and VS Code
   prompt for it when the server first starts. Do not ask me for a password, and do not try to sign in
   for me.`;

export function buildAgentPrompt({ mode, url, toolCount }: AgentPromptInput): string {
    const signedIn = mode === "account";
    // `-i` shows the status line and headers, which is what the sign-in endpoint
    // answers with before anybody has signed in.
    const probe = signedIn
        ? buildProbeCommand(url).replace("curl -sS", "curl -sS -i")
        : buildProbeCommand(url);

    return `Connect the ToolForge MCP server to this environment.

Server name: ${MCP_SERVER_NAME}
URL: ${url}
Transport: Streamable HTTP (not SSE)
Sign-in: ${signedIn ? "required: Google OAuth, completed by me in a browser" : "none"}

Change nothing except adding this one server. Store no token or secret in any file.

1. Work out which client you are running in, then add the server the way that client expects:

${CLIENT_STEPS(url)}

   If you are a chat app such as ChatGPT or claude.ai, you cannot add a connector yourself: both
   only do it from their settings screens. Stop and tell me to add the URL above there
   (claude.ai: Settings > Connectors > Add custom connector; ChatGPT: Settings > Apps > Advanced
   settings > Developer mode, then create the connector), then stop.

2. Check the server answers. If you can run a shell command, run this. ${
        signedIn
            ? `Before I have signed in, the right answer is HTTP 401 with a www-authenticate header that
   names a resource_metadata address; that proves the endpoint is up and asks for sign-in.`
            : `The reply should be JSON whose serverInfo name is "${MCP_SERVER_NAME}".`
    }

${probe
    .split("\n")
    .map((line) => `   ${line}`)
    .join("\n")}

${signedIn ? `${SIGN_IN_STEP}\n\n4` : "3"}. Call toolforge_catalog_list and tell me how many ToolForge tools you can now see. I expect
   ${toolCount}. If you see fewer, say which step failed instead of guessing.
`;
}
