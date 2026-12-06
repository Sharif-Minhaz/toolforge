import type { MetadataRoute } from "next";
import { getLocale, getTranslations } from "next-intl/server";

import { SITE_NAME } from "@/modules/seo/domain/site";

/**
 * Jump-list entries: right-click the installed app's icon (Windows, ChromeOS)
 * or long-press it (Android). Literal so each `tools.<id>` key is checked
 * against the catalogue; Android shows only the first four, so order matters.
 */
const SHORTCUT_TOOLS = ["json", "base64", "uuid", "jwt", "image-compressor", "qr"] as const;

/**
 * Reads the locale cookie like the rest of the app, so an installed shortcut
 * carries the language the visitor chose rather than the build-time default.
 *
 * `description` and `screenshots` are what turn Chrome's bare install prompt
 * into the richer dialog with a "From the app" blurb and a carousel. Chrome
 * wants one aspect ratio per `form_factor`: `wide` on desktop, `narrow` on
 * phones. The images are real captures of the site, dark theme.
 */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
    const [tApp, tMeta, tShots, tTools, locale] = await Promise.all([
        getTranslations("app"),
        getTranslations("overview.meta"),
        getTranslations("pwa.screenshots"),
        getTranslations("tools"),
        getLocale(),
    ]);

    return {
        id: "/",
        name: `${SITE_NAME} — ${tApp("tagline")}`,
        short_name: SITE_NAME,
        description: tMeta("description"),
        lang: locale,
        // Both shipped languages, English and Bangla, run left to right.
        dir: "ltr",
        start_url: "/",
        scope: "/",
        display: "standalone",
        // A desktop toolbox first: locking portrait would pin a Windows tablet
        // or 2-in-1 sideways for no reason.
        orientation: "any",
        // A link into the app reuses the open window instead of stacking a new one.
        launch_handler: { client_mode: "navigate-existing" },
        // The web app is the product; a store listing never replaces it.
        prefer_related_applications: false,
        // Matches the dark theme surface, which is what an installed shell opens on.
        background_color: "#0c0d10",
        theme_color: "#0c0d10",
        categories: ["developer", "productivity", "utilities"],
        shortcuts: SHORTCUT_TOOLS.map((id) => ({
            name: tTools(`${id}.name`),
            description: tTools(`${id}.description`),
            url: `/tools/${id}`,
            icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }],
        })),
        icons: [
            { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
            { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
        ],
        screenshots: [
            {
                src: "/screenshots/home-wide.png",
                sizes: "1280x720",
                type: "image/png",
                form_factor: "wide",
                label: tShots("home"),
            },
            {
                src: "/screenshots/tool-wide.png",
                sizes: "1280x720",
                type: "image/png",
                form_factor: "wide",
                label: tShots("tool"),
            },
            {
                src: "/screenshots/home-narrow.png",
                sizes: "540x960",
                type: "image/png",
                form_factor: "narrow",
                label: tShots("home"),
            },
            {
                src: "/screenshots/tool-narrow.png",
                sizes: "540x960",
                type: "image/png",
                form_factor: "narrow",
                label: tShots("tool"),
            },
        ],
    };
}
