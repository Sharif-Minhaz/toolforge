import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

import { STRAY_SEGMENT_REWRITE } from "./src/i18n/stray-segment";

// Locale is resolved from a cookie rather than a URL segment, so tool routes
// stay canonical (`/tools/uuid`, not `/en/tools/uuid`).
const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
    reactCompiler: true,
    // Partial prerendering: every page under `app/[locale]` prerenders a static
    // shell per language, and only what reads the request — a tool's URL
    // options, a session cookie — streams in behind its own `<Suspense>`.
    cacheComponents: true,
    // Text to Speech's client opens a WebSocket through `ws`, whose optional
    // native add-ons (`bufferutil`, `utf-8-validate`) are resolved with a
    // runtime `require` a bundler cannot follow. Left external, Node loads the
    // package from `node_modules` as its authors expect.
    // `pdfmake` is CommonJS that hands out one ready-made instance. Bundled for
    // the server, what `import()` returned on the deployment was not that
    // instance, and every conversion over MCP and the bots failed. Left external,
    // Node loads it the way it does under `bun test`.
    serverExternalPackages: ["msedge-tts", "pdfmake"],
    // The browser checks the worker for updates on navigation; a cached copy
    // would keep an installed app on an old build's chunk list.
    // A bare segment that is not a locale would otherwise reach `[locale]` and
    // fail there with a 500; see `src/i18n/stray-segment.ts`. `afterFiles`
    // because real files and static routes must be served first.
    async rewrites() {
        return { beforeFiles: [], afterFiles: [STRAY_SEGMENT_REWRITE], fallback: [] };
    },
    async headers() {
        const noCache = ["/sw.js", "/sw-manifest.js"].map((source) => ({
            source,
            headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }],
        }));
        // The consent and account pages hold one-click buttons that grant an app access or delete
        // the account. Framed invisibly by another site, a visitor can be tricked into pressing
        // them (clickjacking), so no other site may frame them. Nothing of ours frames them either.
        const noFraming = [
            "/account",
            "/oauth/:path*",
            "/:locale/account",
            "/:locale/oauth/:path*",
        ].map((source) => ({
            source,
            headers: [
                { key: "X-Frame-Options", value: "DENY" },
                { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
            ],
        }));

        return [...noCache, ...noFraming];
    },
    turbopack: {
        // The Protect PDF engine is QPDF compiled to WebAssembly, and its glue is
        // one file for the page, a worker and Node. Its Node branch `require`s
        // `fs` and `path`, which a browser build cannot resolve; in the browser
        // they map to an empty module and that branch stays unreached.
        resolveAlias: {
            fs: { browser: "./src/modules/tools/domain/browser-empty-module.ts" },
            path: { browser: "./src/modules/tools/domain/browser-empty-module.ts" },
        },
    },
    experimental: {
        // Unmatched URLs are answered by `app/global-not-found.tsx` with a real
        // 404 status, decided before anything renders. The alternative — a
        // catch-all page calling `notFound()` — is streamed, and a streamed
        // `notFound()` is sent with a 200 because the status has already gone.
        globalNotFound: true,
        serverActions: {
            // The Watermark Remover forwards the original file to its worker,
            // which accepts up to 10 MB. The default 1 MB would reject most
            // phone photographs before the action ever ran; the extra megabyte
            // covers the multipart boundaries and part headers on top of the
            // payload. Every other action in the app sends a small object.
            bodySizeLimit: "11mb",
        },
    },
};

export default withNextIntl(nextConfig);
