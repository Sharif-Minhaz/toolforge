/**
 * The page a webview loads. Pure, so the content security policy can be tested:
 * it is the one thing standing between a compromised dependency and the user's
 * editor.
 *
 * Nothing remote, no inline script, no inline style. The script carries a
 * per-load nonce and the stylesheet comes from the extension's own `dist/`.
 */

import type { RemoteAccess } from "./studios";

export type WebviewHtmlInput = {
    readonly cspSource: string;
    readonly nonce: string;
    readonly scriptUri: string;
    readonly styleUri: string;
    readonly language: "en" | "bn";
    readonly title: string;
    /**
     * Only for a tab opened for a tool that must reach a remote host: a model's files
     * from IMG.LY's host (and run WebAssembly), or Cloudflare's speed-test host.
     * Every other page keeps the strict policy below.
     */
    readonly remote?: RemoteAccess | null;
};

/** Where the background-removal model's weights and runtime are published. */
export const MODEL_HOST = "https://staticimgly.com";

/** Cloudflare's measurement endpoint: the speed test downloads from and uploads to it. */
export const SPEED_HOST = "https://speed.cloudflare.com";

export function buildContentSecurityPolicy(
    input: Pick<WebviewHtmlInput, "cspSource" | "nonce" | "remote">,
): string {
    const models = input.remote === "models";
    const speed = input.remote === "speed";

    return [
        "default-src 'none'",
        `style-src ${input.cspSource}`,
        // The runtime arrives as WebAssembly and as a module built from a blob the page
        // fetched itself, so a model tab needs both; no other page does.
        `script-src 'nonce-${input.nonce}'${models ? " 'wasm-unsafe-eval' blob:" : ""}`,
        ...(models ? [`connect-src ${MODEL_HOST} blob: data:`, "worker-src blob:"] : []),
        ...(speed ? [`connect-src ${SPEED_HOST}`] : []),
        `font-src ${input.cspSource}`,
        // blob: is the picture the reader chose, held in the page; nothing remote.
        `img-src ${input.cspSource} data: blob:`,
    ].join("; ");
}

export function buildWebviewHtml(input: WebviewHtmlInput): string {
    const csp = buildContentSecurityPolicy(input);

    return `<!DOCTYPE html>
<html lang="${input.language}">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${input.styleUri}">
<title>${escapeHtml(input.title)}</title>
</head>
<body>
<div id="app"></div>
<script nonce="${input.nonce}" src="${input.scriptUri}"></script>
</body>
</html>`;
}

function escapeHtml(text: string): string {
    return text
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;");
}

const NONCE_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

/** 32 characters from the platform's CSPRNG, never `Math.random`. */
export function makeNonce(
    random: (bytes: Uint8Array) => Uint8Array = (bytes) => crypto.getRandomValues(bytes),
): string {
    const bytes = random(new Uint8Array(32));

    return Array.from(bytes, (byte) => NONCE_ALPHABET[byte % NONCE_ALPHABET.length]).join("");
}
