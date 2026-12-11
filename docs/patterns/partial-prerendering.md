# Partial prerendering

`next.config.ts` turns on `cacheComponents`. Every page under `src/app/[locale]`
prerenders a static shell, once per language, at build time. Only what reads
the request streams in at request time, behind its own `<Suspense>`. A tool
page's heading, article and related tools arrive as static HTML. The workbench,
which depends on the URL, follows in the same response.

## How a request reaches a prerendered page

The locale still comes from the `toolforge.locale` cookie, and URLs still have
no language in them (`/tools/uuid`). `src/proxy.ts` reads the cookie and
rewrites the request internally to `/<locale>/tools/uuid`. The browser keeps
the canonical URL. `localizePath` in `src/i18n/routing.ts` decides which paths
are pages. Route handlers (`/api`, `/m`, `/j`, `/g`, `/q`, `/s`), files and
`/_next` are never rewritten. `routing.test.ts` fails when a new top-level
folder under `src/app` is not listed in `UNLOCALIZED_ROUTES`.

A typed `/en/tools/uuid` becomes `/en/en/tools/uuid` and 404s. That is
deliberate: one canonical URL per page.

`src/app/layout.tsx` only passes `children` through. The real root layout
(`<html lang>`, fonts, providers) is `src/app/[locale]/layout.tsx`.

## Rules

1. **Call `enterLocale(params)` first in every layout, page and
   `generateMetadata` under `app/[locale]`.** They render independently. One
   that skips the call makes next-intl read the request headers, which fails
   the build.
2. **Nothing per-request in the shell.** `searchParams`, `cookies()`,
   `headers()`, the clock, `Math.random` and `crypto` belong in a
   `<Tool>WorkbenchSection` rendered inside
   `<Suspense fallback={<<Tool>WorkbenchSkeleton />}>`. The danger is real: a
   password, secret or key generated in the shell is baked into the HTML and
   served to every visitor. Copy `src/app/[locale]/tools/uuid/page.tsx`.
3. **The fallback is the same skeleton `loading.tsx` uses.** It lives in
   `modules/<tool>/components/<tool>-workbench-skeleton.tsx`, so the two cannot
   drift.
4. **Only the consent banner and analytics script read cookies in the
   chrome.** `AnalyticsGate` renders inside `<Suspense>`. The sidebar's rail
   state no longer comes from the server. `SIDEBAR_BOOT_SCRIPT` sets
   `<html data-sidebar>` before first paint, `globals.css` sizes the rail from
   it, and `ShellFrame` reads it through `useSyncExternalStore`. The content
   column never shifts. Only the rail's contents switch at hydration.
5. **The clock comes after request data.** Inside a section, `await
searchParams` (or `cookies()`, `headers()`) before `new Date()`. Next
   refuses the clock in a prerender until something request-time has been
   read.
6. **`usePathname` counts as request data on a route with unknown params.**
   The shell reads it, so `[locale]/layout.tsx` wraps `<AppShell>` in
   `<Suspense>`. Static routes still prerender the whole shell. Routes like
   `mock/[workspaceId]` render it at request time.

## What Server Actions see

An action runs outside `enterLocale`, so `src/i18n/request.ts` falls back to the
cookie. The language in its error messages matches the page.

## Pages keep their state between navigations

With Cache Components, Next.js hides a page you navigate away from with React's
`<Activity>` instead of unmounting it. Coming back restores `useState`, form
input and open popovers as they were. A tool that relied on unmounting to reset
itself must reset explicitly. See
`node_modules/next/dist/docs/01-app/02-guides/preserving-ui-state.md`.

## CDN caching

A fully static page is served with a shared `Cache-Control`. The proxy picks the
language from a cookie, so a CDN in front of the app must either run after the
rewrite (as Vercel's does) or vary on the cookie. Otherwise one reader's
language is cached for everybody. Tool pages carry a request-time section, so
they are not shared-cached anyway.

## Status codes are decided before streaming

A streamed response has already sent its status line when the first byte of the
shell goes out, so a `notFound()` thrown inside a streamed page is delivered
with **200**, and only a `noindex` tag inside the HTML says otherwise
(`node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/loading.md`,
"Status Codes"). The proxy can't fix that either: Next drops a status set on a
rewrite.

So:

- **Never add a catch-all page** (`[locale]/[...missing]`) to style the 404.
  This site had one, and every mistyped URL answered 200. Unmatched URLs go
  unmatched, and the router answers them from `app/global-not-found.tsx` with a
  real 404 before anything renders (`experimental.globalNotFound`). That page
  has no shell and no locale, so it shows both catalogues.
- **A bare top-level segment that isn't a locale never reaches `[locale]`.**
  The proxy leaves file names (`/nope.png`, `/.env`) and bare route prefixes
  (`/api`) unlocalized, and Next would otherwise match them to `/[locale]` with
  the file name as the locale. `enterLocale`'s `notFound()` then fails in the
  top-level layout as a 500. An `afterFiles` rewrite in `next.config.ts`
  (`src/i18n/stray-segment.ts`) sends them to an unmatchable path first. It
  relies on there being no dynamic segment directly under `[locale]`, and
  `routing.test.ts` enforces that.
- **A path a program reads by status is a Route Handler**, never a page:
  `/.well-known/*` is `app/.well-known/[...path]/route.ts`. See
  [the MCP case study](../case-studies/mcp.md) for what a 200 there broke.
- `notFound()` inside a dynamic page (an unknown workspace id, say) is still a
  streamed 200 with `noindex`. Those pages are private and not indexed, so this
  is accepted. Don't copy the pattern to a page a crawler or a client reads.
