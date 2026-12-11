import { LOCALES } from "./config";

/**
 * Keeps a bare top-level segment that is not a locale out of `app/[locale]`.
 *
 * The proxy localizes every page path, so `[locale]` normally only ever sees
 * `en` or `bn`. It deliberately leaves some single-segment paths alone — a
 * file name (`/nope.png`, `/wp-login.php`, `/.env`), a framework path
 * (`/_foo`), the bare prefix of a route handler (`/api`, `/s`) — and image
 * paths never reach it at all. When such a path is not a real file or route,
 * Next matches it to the overview page at `/[locale]` with the file name as the
 * locale. `enterLocale` then calls `notFound()` inside the top-level layout,
 * where no boundary can catch it, and the reader gets a 500.
 *
 * An `afterFiles` rewrite runs after public files, metadata routes and every
 * static route have had their chance, and before dynamic routes are matched —
 * exactly the gap. It sends the stray segment to a path no route can match, so
 * the router answers it from `app/global-not-found.tsx` with a real 404.
 */

/** A path-to-regexp segment pattern: one segment that is not a locale. */
export const STRAY_SEGMENT_PATTERN = `(?!(?:${LOCALES.join("|")})$)[^/]+`;

/**
 * Matched by nothing. `_` is a private-folder prefix in the App Router, so no
 * static route can be named after it, and no dynamic segment sits directly
 * under `[locale]` — `routing.test.ts` holds that line.
 */
export const UNMATCHABLE_PATH = "/_/404";

export const STRAY_SEGMENT_REWRITE = {
    source: `/:segment(${STRAY_SEGMENT_PATTERN})`,
    destination: UNMATCHABLE_PATH,
} as const;
