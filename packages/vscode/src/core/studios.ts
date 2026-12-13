/**
 * Tools the Workbench does itself, in the webview, with no network: the page is
 * Chromium, so it has the canvas, the file picker and the key, pointer and frame
 * events the site's own image and hardware tools use. Each is a deliberately minimal version of the site's tool, not a port —
 * though the pixel work is the site's own domain code, so a filter or a palette
 * comes out the same here as there.
 *
 * The value is which pipeline the page runs; the id is the catalogue's. A tool
 * listed here is `local` in the catalogue and is still `browser` in the shared
 * classification the two bots read — they cannot decode pixels.
 */

export const STUDIO_KINDS = [
    "compress",
    "convert",
    "resize",
    "filters",
    "palette",
    "split",
    "combine",
    "blurhash",
    "favicon",
    "redact",
    "protect",
    "keyboard",
    "mouse",
    "screen",
    "refresh",
    "background",
    "watermark",
    "myip",
    "speed",
    "hosted",
    "links",
] as const;

export type StudioKind = (typeof STUDIO_KINDS)[number];

export const STUDIOS: Readonly<Record<string, StudioKind>> = {
    "image-compressor": "compress",
    "image-converter": "convert",
    "image-resizer": "resize",
    "image-filters": "filters",
    "color-extractor": "palette",
    "image-splitter": "split",
    "image-combiner": "combine",
    "blur-placeholder": "blurhash",
    "favicon-generator": "favicon",
    "image-redact": "redact",
    "protect-pdf": "protect",
    "keyboard-tester": "keyboard",
    "mouse-tester": "mouse",
    "screen-tester": "screen",
    "refresh-rate-tester": "refresh",
    "background-remover": "background",
    "watermark-remover": "watermark",
    "my-ip": "myip",
    "speed-test": "speed",
    "json-server": "hosted",
    "graphql-server": "hosted",
    "mock-server": "hosted",
    shortener: "links",
};

/**
 * The studios that need a signed-in GitHub account: they create things on ToolForge's
 * server. Marked `signIn` in the catalogue and kept in the tree with the marker.
 */
export const SIGN_IN_STUDIOS: readonly StudioKind[] = ["hosted", "links"];

export function needsSignIn(kind: StudioKind): boolean {
    return SIGN_IN_STUDIOS.includes(kind);
}

export function isStudioKind(value: string | null): value is StudioKind {
    return STUDIO_KINDS.some((kind) => kind === value);
}

/**
 * What a page may reach beyond the extension's own files. Only a tab opened for one of these
 * is given it; the Workbench itself keeps the strict policy (`buildContentSecurityPolicy`).
 *
 * - `models` — fetch a model's files from IMG.LY's host and run WebAssembly.
 * - `speed` — measure against Cloudflare's speed-test host.
 */
export type RemoteAccess = "models" | "speed";

export const REMOTE_STUDIOS: Readonly<Partial<Record<StudioKind, RemoteAccess>>> = {
    background: "models",
    speed: "speed",
};

export function remoteAccessOf(kind: StudioKind): RemoteAccess | null {
    return REMOTE_STUDIOS[kind] ?? null;
}

/**
 * What a remote tab's page may ask of the host. Such a tab runs a script fetched from a third
 * party's host (the background model's runtime), so it gets exactly what the shell and those two
 * studios send — open, favourite, go to the site or a new tab, save through a dialog — and never
 * the sign-in, the stored keys, the clipboard or the network tools. Any other tool opened from
 * that tab's Home goes to an ordinary tab instead (`webview/App.tsx`), so nothing is lost.
 */
export const REMOTE_PAGE_MESSAGES = [
    "ready",
    "opened",
    "openSite",
    "openInEditor",
    "favourite",
    "saveFile",
] as const;

export function remotePageMayAsk(type: string): boolean {
    return (REMOTE_PAGE_MESSAGES as readonly string[]).includes(type);
}

/** Whether a tool runs in a remote tab, and so may stay in one. */
export function runsInRemoteTab(kind: StudioKind | null): boolean {
    return kind !== null && remoteAccessOf(kind) !== null;
}

/**
 * Studios that need the internet but not a sign-in: the page or the host reaches a
 * public endpoint. The catalogue marks them `online`, so they stay in the tree
 * with the marker and never disappear offline.
 */
export const ONLINE_STUDIOS: readonly StudioKind[] = ["myip", "speed"];

export function needsInternet(kind: StudioKind): boolean {
    return ONLINE_STUDIOS.includes(kind);
}
