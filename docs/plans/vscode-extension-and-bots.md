# Plan: VS Code extension, Telegram bot, Discord bot

Status: **proposed** — drafted 2026-12-11. Nothing here is built yet.

This is a working plan, not handbook reasoning. When a phase ships, its lasting
reasoning moves into `docs/case-studies/vscode-extension.md` or
`docs/case-studies/bots.md` (rule 46), and this file is updated or deleted.

---

## 1. Decisions already made

| Question                                    | Decision                                                                                                                                                                      |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Which tools does the extension cover?       | All 73 catalogue tools appear. Each one runs where it can run honestly (tiers in §3).                                                                                         |
| How does the extension reach network tools? | GitHub sign-in through VS Code's built-in auth provider. Offline tools never ask anyone to sign in.                                                                           |
| Which VS Code hosts?                        | Desktop only: VS Code, Cursor, Windsurf, VSCodium. vscode.dev / github.dev are out of scope.                                                                                  |
| Which marketplaces?                         | VS Code Marketplace and Open VSX. The same VSIX goes to both from one CI job.                                                                                                 |
| Telemetry?                                  | None in v1.                                                                                                                                                                   |
| Extension UI?                               | Activity bar sidebar: Workbench webview (search, favourites, recent, tool panel) + Tools tree, in the native VS Code look. Plus palette, context menus and native diff. §6.0. |
| Bot reply visibility?                       | Discord: ephemeral by default, with a Share button. Telegram: normal replies (no ephemeral mode exists).                                                                      |

| Which tools do the bots offer? | **All of them** that a chat can carry: every MCP operation, secret and network tools included, with the mitigations in §7.4. Tools with no MCP adapter link to the site. |
| Network tools for claude.ai and other MCP clients? | **Google** sign-in over OAuth on a second endpoint, `/api/mcp/account`, with Supabase Auth's OAuth 2.1 server as the authorization server (§5A). The extension keeps GitHub (§6 Phase 2). |

### Still open (default assumed until answered)

1. **Publisher ID.** Default: `toolforge` if it is free on **both**
   marketplaces, otherwise `sharif-minhaz`. Check availability before
   reserving, because publisher IDs are effectively permanent.

---

## 1A. Pre-work: defects found while planning

Phase M's OAuth discovery, ChatGPT's connector check and Google's consent
screen all read **status codes** from this site, so these come first.

| #   | Defect                                                                                                                                                                                                                                                                                                                                                                   | Status                                                                                                                                                                                                                                                                                                                    |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `/.well-known/*` answered **200 HTML**, so ChatGPT's "Add custom MCP server" refused `/api/mcp` with "authentication settings rejected"                                                                                                                                                                                                                                  | **Fixed 2026-12-12** (not yet deployed): `/.well-known` in `UNLOCALIZED_ROUTES`, `app/.well-known/[...path]/route.ts` answers a JSON 404. Recorded in `docs/case-studies/mcp.md`. After deploying, re-add the connector in ChatGPT to confirm.                                                                            |
| 2   | **Every missing page answers 200** (soft 404). `[locale]/[...missing]` calls `notFound()` after the streamed shell has committed the status                                                                                                                                                                                                                              | **Fixed with option A**: confirmed on a local production build, 2026-12-12. `/nope`, `/tools/nope`, `/api/nope`, `/en/tools/uuid` → 404 with `noindex`; real pages 200 in both locales. Not yet deployed.                                                                                                                 |
| 3   | **`/api/<missing>` answers 500**, not 404: the root `app/not-found.tsx` path fails in production                                                                                                                                                                                                                                                                         | **Fixed by #2**: confirmed 404 on a local production build, 2026-12-12.                                                                                                                                                                                                                                                   |
| 4   | **A bare top-level segment that isn't a locale answered 500**: `/nope.png`, `/index.html`, `/.env`, `/wp-login.php`, `/_foo`, bare `/api`, `/s`, `/m`. Next matched them to `/[locale]` with the segment as the locale, and `enterLocale`'s `notFound()` failed in the top-level layout (digest `NEXT_HTTP_ERROR_FALLBACK;404`). Deeper paths were already a correct 404 | **Fixed**: confirmed on a local production build, 2026-12-12. All of the above → 404 in both locales; files, metadata routes, pages and `/api/mcp` unchanged. An `afterFiles` rewrite (`src/i18n/stray-segment.ts`), with tests guarding the locale exclusion and that no dynamic segment sits directly under `[locale]`. |
| 5   | **One `/api/mcp` call answered 503** "not configured". The log showed `getaddrinfo EAI_AGAIN` for the Supabase pooler: a temporary DNS failure on the local machine, not a cold start. The limiter correctly failed closed                                                                                                                                               | **Open, low priority.** The behaviour is right, but the message is wrong: a database that's configured but unreachable should get its own refusal name (`limiter_unavailable`, rule 28) instead of "not configured". Optionally retry once on a connection error, still failing closed.                                   |

### 1B. Soft-404 approaches (A chosen 2026-12-12)

Next's own docs say a streamed `notFound()` is sent with status 200, and that a
real 404 means deciding "does this exist?" **before the body starts**. The
proxy's rewrite can't carry a status (Next drops it on rewrites), so:

- **A. Let unknown paths go unmatched (recommended first try).** Delete
  `[locale]/[...missing]`. An unmatched URL is then answered by the router with
  404 **before** rendering, using `app/global-not-found.tsx` (behind the
  experimental `globalNotFound` flag; built for apps like this one whose root
  layout sits under a dynamic segment). That page renders its own `<html>`,
  imports `globals.css`, reads the locale cookie for en/bn text, and links
  home. Trade-off: no site header or navigation on the 404 page. This also
  replaces the root not-found behind defect #3.
- **B. Keep the full shell.** A proxy-side table of page routes (generated from
  `app/[locale]`, kept in sync by a test like the `UNLOCALIZED_ROUTES` one)
  decides existence first, and unknown paths are rewritten to a fully static
  page that throws `notFound()` at build time, relying on the prerender cache
  storing status 404. Uncertain on Vercel, so try it only if A's page looks too
  bare.

Done when `curl -o /dev/null -w '%{http_code}'` shows 404 for `/nope`,
`/tools/nope`, `/api/nope` and `/.well-known/nope` in both locales on the
deployment, and real pages still answer 200.

## 2. Principle: one registry, thin adapters

Every surface is an adapter over `MCP_TOOLS` (`src/modules/mcp/tools/index.ts`).
Tool logic stays in each module's `domain/`, and no surface re-implements a tool.
Commands, slash commands and menus are **generated** from the registry, and
tests fail when a generated artifact falls out of sync. That way a new tool
can't ship on the site and be silently missing from the extension or the bots,
which is rule 20's intent carried over to these surfaces.

Facts this plan rests on, as of this writing:

- The catalogue has **73 tools**. **45** of them have MCP adapters (57
  operations). **28** do not, each for a reason recorded in
  `src/modules/mcp/tools/index.ts`.
- **5 operations are `kind: "network"`**: `domain_inspector_inspect`,
  `subdomain_lookup_lookup`, `ip_globe_map`, `link_preview_inspect`,
  `zakat_calculator_prices`. Everything else is `offline`.
- Network tools are gated by a **single shared `MCP_ACCESS_TOKEN`**
  (`mcp/domain/access.ts`). That token **must never ship inside the
  extension**: anyone can unzip a VSIX, and the server would become an open
  relay (rule 10).
- The MCP limiter is keyed on IP address + tool
  (`mcp/repository/handle.ts`). The extension's network path and the bots need
  a different caller key.

---

## 3. Tool tiers in the extension

| Tier                                | Tools                                                                                                                                                                                                               | How they run in the extension                                                                                                                                    |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A — Offline**                     | Every `offline` MCP operation (~52)                                                                                                                                                                                 | Bundled and run **locally** in the extension host. Nothing leaves the machine. Secret tools (aes, rsa, jwt sign, password, secret) are fine here.                |
| **B — Network**                     | The 5 network operations above                                                                                                                                                                                      | Hosted `/api/mcp`, called with an MCP client and a GitHub bearer token (§6).                                                                                     |
| **C — Browser-only, local-capable** | image-compressor, image-converter, image-resizer, image-filters, color-extractor, image-splitter, image-combiner, image-redact, blur-placeholder, favicon-generator, protect-pdf, background-remover, image-to-text | **v1:** open the tool page in Simple Browser (or externally). **v2:** run locally on files from the Explorer right-click menu, if the Phase 0 wasm check passes. |
| **D — Link-out only**               | keyboard-tester, mouse-tester, screen-tester, refresh-rate-tester, webcam-tester, mic-tester, my-ip, speed-test, mock-server, json-server, graphql-server, shortener, text-to-speech, watermark-remover             | Open the page. These test the reader's own hardware, need a browser cookie, or spend an API budget, so the extension can't do better than the browser.           |
| **Excluded**                        | port-scanner                                                                                                                                                                                                        | Not offered. Same reasoning as its MCP exclusion.                                                                                                                |

Tier C note: **Protect PDF** is a good v2 candidate. It's withheld from MCP
because the document and password would leave the reader's machine. Run locally
in the extension, they don't, so the tool's promise holds.

A test asserts that every catalogue `ToolId` is classified exactly once: as an
MCP operation (A or B), or in the extension's tier C, D or excluded map.

---

## 4. Repository layout

```
package.json                     + "workspaces": ["packages/*"]
tsconfig.json                    + exclude "packages"
packages/vscode/
├── package.json                 manifest; contributes.* is GENERATED
├── package.nls.json             en titles (generated from src/messages/en.json)
├── package.nls.bn.json          bn titles (generated from src/messages/bn.json)
├── tsconfig.json                paths: "@/*" → "../../src/*"
├── esbuild.config.ts            node target, cjs, alias @/ → ../../src, external: vscode
├── src/
│   ├── extension.ts             activate(): register generated commands + tree
│   ├── registry.ts              offline subset of MCP_TOOLS + tier C/D/excluded map
│   ├── run-local.ts             tier A: tool.run(args) in-process
│   ├── run-remote.ts            tier B: MCP client → /api/mcp with GitHub bearer
│   ├── auth.ts                  GitHub session, PAT fallback in SecretStorage
│   ├── controls/                Zod → JSON Schema → control descriptors (shared)
│   ├── palette/                 descriptors → QuickPick/InputBox steps
│   ├── workbench/               WebviewView + WebviewPanel host, message protocol (Zod)
│   ├── output.ts                copy | insert | replace selection | new document | save dialog
│   ├── state.ts                 favourites + recent (globalState)
│   └── tree.ts                  Tools view: tools by category, tier as description
├── webview/                     Preact + @vscode-elements app (its own esbuild entry)
└── tests/                       bun test: form builder, output routing, manifest sync

scripts/build-vscode-manifest.ts generates contributes.commands/menus/views + nls files
src/modules/bots/
├── domain/                      arg parsing, allowlist, size routing, signature/secret checks
├── repository/                  Telegram/Discord API calls, limiter spend
├── validation/                  Zod for incoming updates/interactions
└── tests/
src/app/api/bots/telegram/route.ts
src/app/api/bots/discord/route.ts
scripts/register-telegram.ts     setWebhook + setMyCommands (the user runs it)
scripts/register-discord.ts      PUT application commands (the user runs it)
```

`domain/` stays framework-free (rule 3). Only `repository/` talks to Telegram,
Discord, GitHub or the limiter's database (rule 2).

---

## 5. Phase 0 — bundling spike (gate)

**Goal:** prove the offline registry bundles for a Node extension host before
anything else is built.

1. Write a throwaway entry that imports `MCP_TOOLS`, filters `kind === "offline"`,
   and exports it.
2. Bundle it with esbuild (`platform: "node"`, alias `@/`), with a metafile.
3. Report:
    - any import of `server-only`, Prisma, Supabase, `next/*`, or `node:dns`/`node:net`
      reached from an offline tool;
    - Web Crypto / `crypto.subtle` availability in the extension host's Node
      version (aes, rsa, jwt, hash depend on it);
    - `catalog.ts`'s dependency on `messages/en.json` and `NEXT_PUBLIC_SITE_URL`
      (expected fix: the extension builds its own catalogue view at build time);
    - bundle size, and the largest contributors (pdf-converter, sql-formatter,
      turndown, bson are the likely ones);
    - for tier C: whether the jsquash codecs and qpdf wasm load in the
      extension host.
4. Run each offline tool once through the bundle with its schema's defaults.

**Gate:** stop and review the report. Fixes to a domain module that pulls in a
server-only import happen in that module, as their own change.

---

## 5A. Phase M — sign-in for network tools over MCP (fixes a live defect)

### Status (2026-12-12)

**Code written, not yet deployed or exercised against a live client.** Done and
covered by `bun test`, `tsc`, `eslint` and `prettier`:

- `/api/mcp/account` and its resource metadata route; `jose` verification; the
  four named refusals; per-account metering; the two network-tool refusal
  messages now say where to sign in;
- the consent page (`/oauth/consent`, standalone shell), the account page
  (`/account`), `/terms`, the privacy update, the sign-in callback
  (`/api/auth/callback`), a "Signing in" section on `/mcp`, both catalogues;
- docs: `docs/case-studies/mcp.md`, README, `example.env`.

Still to do, in order: (1) owner steps in §11A, step 5 last; (2) deploy;
(3) the checks in the _Done when_ list; (4) a browser pass over the three new
pages (nothing here has been looked at in a browser: light and dark, phone
width, the Bangla text, keyboard focus, the Allow/Deny buttons' pending state).

Where the build departed from the design below, and why:

- **The open endpoint does not list the network tools** (added 2026-12-12, on
  review of the `/mcp` page). A tool the caller can see but not use sends a
  model round a loop of call, refusal and apology. `/api/mcp` lists the offline
  tools only, plus the network ones for a caller who presented the operator
  token; `/api/mcp/account` lists everything. The refusal path stays as a second
  lock, and the server `instructions` tell a model where the rest live. A client
  that cached the full list from before this change (ChatGPT does not refresh
  tool lists) must be removed and re-added.
- **`jose`, not `getClaims()`.** `getClaims` falls back to calling the auth
  server for symmetric algorithms and unknown keys, which lets an anonymous
  caller make us call Supabase and accepts legacy HS256. See the case study.
- **Per-account metering replaces the address counter**, rather than adding a
  third. The shared counter statement writes a fixed pair of rows.
- **`CallerIdentity` has two members for now** (`anonymous`, `account`). The
  operator token never was an identity (it names nobody), and `github`,
  `telegram` and `discord` arrive with the phases that need them.
- **Revocation is not instant.** A JWT is verified from its signature, so an
  already-issued token works until it expires (up to an hour). Revoking on
  `/account` stops renewal. The _Done when_ item below is reworded to match.
- **Deleting an account needs one new, optional variable,
  `SUPABASE_SECRET_KEY`** (§8, §11A step 6). Without it the page hides the
  button and says so.

**The `/mcp` guide page, reworked 2026-12-12.** Both addresses now sit side by
side as cards (name, badge, tool count, a styled address field with the path
highlighted, copy), the sign-in card marked _Recommended_. Each card has a
**Copy setup prompt** button: a prompt for a coding agent that adds the server,
probes it, leaves the Google sign-in to the reader and checks the tool count
(`domain/agent-prompt.ts`; readable before pasting via a disclosure). The
client recipes are tabbed per endpoint.

**Can ChatGPT be set up by a pasted prompt? No** (investigated 2026-12-12). A
connector is created only from the settings screens (Settings → Apps → Advanced
settings → Developer mode, then create); OpenAI documents no install link or
API. claude.ai is the same (Settings → Connectors → Add custom connector).
What an agent _can_ do is any client with a CLI or a config file: Claude Code
(`claude mcp add`), Codex (`codex mcp add --url`), Cursor (`mcp.json`), VS Code
(`code --add-mcp`). The prompt says this and tells a chat-app agent to hand the
address back. Not done, and unverified: Cursor's `cursor://…/mcp/install`
deeplink (its docs moved and could not be read) and VS Code's `vscode:mcp/install`
URL (absent from its current docs). Add them only after reading their pages.

### The defect

Confirmed on 2026-12-11 from the claude.ai ToolForge connector:

```
toolforge_zakat_calculator_prices → token_required
"…makes outbound requests and requires a bearer token in the Authorization header."
```

`token_required`, not `token_missing`, so production **has**
`MCP_ACCESS_TOKEN` set. The problem is that the client has no way to send it:

- A claude.ai custom connector authenticates with **OAuth**. Fixed request
  headers are a beta that only some organisations see.
- So through claude.ai (and most hosted clients), all 5 network operations
  always refuse. The shared token works only in clients that let you set a
  header, such as Claude Code, and only for whoever holds it. Giving it out
  would give out the relay the gate exists to prevent.

The gate is behaving correctly; the deployment just has no credential that a
normal client can obtain. The fix is MCP's own auth model, **OAuth 2.1**, with
a per-user identity.

### Design

**Two endpoints.** A client learns that it needs to sign in from a `401` when
it **connects**. If the anonymous connection succeeds, claude.ai never offers
sign-in later. One endpoint would therefore force everyone to sign in just to
encode Base64.

| Endpoint           | Auth                                                          | Tools                                                                              |
| ------------------ | ------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `/api/mcp`         | none; the shared operator token still works for network tools | **offline tools only** (network tools are not listed); an operator token adds them |
| `/api/mcp/account` | **OAuth required on every request**, including `initialize`   | all 57 operations; network tools metered per signed-in user                        |

The `token_required` refusal's summary changes to name the fix, so the model
can tell the reader: _"Network tools need sign-in: add
`<site>/api/mcp/account` as a connector and sign in."_ The tool descriptions'
"requires the MCP access token" wording changes to match.

**Authorization server: Supabase Auth's OAuth 2.1 server** (public beta, free
during the beta). Supabase is already in the stack for Auth, so this keeps to
rule 2: no hand-built token issuer. It provides dynamic client registration,
PKCE and discovery at `/.well-known/oauth-authorization-server/auth/v1`.

**Flow as the reader sees it in claude.ai:**

1. Settings → Connectors → Add custom connector → `https://<site>/api/mcp/account`.
2. claude.ai gets `401` with
   `WWW-Authenticate: Bearer resource_metadata="https://<site>/.well-known/oauth-protected-resource/api/mcp/account"`.
3. It reads that metadata (RFC 9728), finds the Supabase authorization server,
   registers itself (DCR), and opens the sign-in window.
4. Supabase redirects to **our consent page**, `/oauth/consent`:
    - **Continue with Google** (a Supabase provider) if not already signed in;
    - then "Allow Claude to use ToolForge's network tools? [Allow] [Deny]".
5. claude.ai receives a token and calls `/api/mcp/account` with
   `Authorization: Bearer <JWT>`. Network tools work.

**Server side:**

- `src/app/.well-known/oauth-protected-resource/api/mcp/account/route.ts`:
  static resource metadata. Read `node_modules/next/dist/docs/` on dot-folder
  routes before writing it (AGENTS.md).
- `src/app/api/mcp/account/route.ts`: same plumbing as `/api/mcp`; the
  difference lives in `handle.ts`.
- `mcp/repository/oauth-identity.ts` and `mcp/domain/oauth-token.ts`: verify the
  JWT with `jose` against the project's JWKS (so the project needs
  **asymmetric signing keys**: already true), ES256/RS256 only, plus issuer,
  expiry, and that the token was issued to an OAuth client (a `client_id`
  claim), not a site session token.
- `mcp/domain/access.ts`: one `CallerIdentity` union shared by every surface:

    ```ts
    type CallerIdentity =
        | { kind: "anonymous" }
        | { kind: "operator" } //            shared MCP_ACCESS_TOKEN
        | { kind: "account"; userId: string } // Google via OAuth (claude.ai etc.)
        | { kind: "github"; githubId: number } // VS Code extension (§6 Phase 2)
        | { kind: "telegram"; userId: number }
        | { kind: "discord"; userId: string; createdAt: Date };
    ```

    `decideMcpAccess(kind, identity)` replaces the token comparison. Network
    tools need anything except `anonymous`, and the identity picks the limiter
    key.

- **Named refusals** (rule 28): `oauth_required` (no token → 401 +
  `WWW-Authenticate`), `oauth_invalid` (bad signature or wrong issuer → 401),
  `oauth_expired` (→ 401, so the client refreshes), plus the existing quota
  refusals.
- **Fails closed** (rule 10): if JWKS can't be fetched, the call is refused
  rather than treated as anonymous.
- **Rate limit per account:** `acct:<userId>` (60/min), plus a per-address
  ceiling across all accounts on it (180/min), plus the per-tool bucket. The
  address counter exists because signup is open and an account is cheap.
- MCP accounts sign in with **Google**, and the extension with **GitHub**
  (§6 Phase 2). The two identities are unrelated, so each has its own quota.
  That's acceptable because both are metered and fail closed.

**Site side:**

- `/[locale]/oauth/consent`: the site's first sign-in page. It needs en + bn,
  `loading.tsx`, `ToolPageHeader`-style chrome, and per-request content in a
  `<Suspense>` section (partial prerendering rules; `enterLocale` first). It
  shows the client's name and what is granted, with Allow and Deny.
- The `/mcp` page gains a "Network tools" section: which URL to add, and what
  signing in grants.

**Supabase dashboard (the owner does this):**

1. Authentication → OAuth Server → enable; turn on **dynamic client
   registration**; set the authorization path to `/oauth/consent`.
2. Authentication → Providers → **Google**: needs an OAuth client in Google
   Cloud Console (type _Web application_; authorised redirect URI =
   Supabase's callback, `https://<project>.supabase.co/auth/v1/callback`).
   Configure the OAuth consent screen with app name, logo, support email,
   privacy policy URL (`/privacy` exists) and the scopes `openid`, `email`,
   `profile`. These are non-sensitive, so Google's app review isn't needed.
   Brand verification is only required for the logo to show on the consent
   screen.
3. JWT signing keys → switch to **asymmetric** (RS256/ES256), so tokens can be
   verified against the JWKS.

The full click-by-click version, checked against Supabase's docs on
2026-12-12, is in §11A.

**Known limits, checked 2026-12-11:**

- Supabase's DCR rejects custom redirect schemes (`cursor://`, supabase/auth
  #2285), so Cursor's built-in OAuth may not complete. Cursor and Claude Code
  users can use the header method below until that's fixed.
- There are reports of claude.ai connectors breaking after an access token
  expires. Test refresh explicitly: leave a connector idle past the 1-hour
  access-token expiry, then call a network tool again (§11A).
- Supabase's OAuth server is beta, so its behaviour may change. Pin the
  verification to documented claims only.

**Workaround until Phase M ships** (only for the owner and trusted people):

```bash
claude mcp add --transport http toolforge https://<site>/api/mcp \
  --header "Authorization: Bearer <MCP_ACCESS_TOKEN>"
```

In claude.ai, this only works if the organisation has the _Request headers_
beta in the Add custom connector dialog.

**Details that are easy to miss:**

- **CORS:** `/api/mcp/account` must add `www-authenticate` to
  `access-control-expose-headers`. Browser-based clients (claude.ai,
  ChatGPT) can't read the 401's sign-in hint otherwise, and would see a bare
  failure instead of offering sign-in.
- **Discovery URLs depend on correct status codes.** The resource metadata
  route is a Route Handler under `app/.well-known/` (it overrides the
  catch-all from §1A). Any other `.well-known` path must stay a real 404.
- **Only OAuth-issued tokens are accepted.** A Supabase _session_ token from the
  site (if one ever exists) must not unlock `/api/mcp/account`. Check the
  `client_id` claim that the OAuth server adds.
- **Accounts page:** `/[locale]/account` lists the apps connected through
  OAuth, with **Revoke** (Supabase's OAuth server exposes grants) and
  **Delete my account**. Google's consent-screen policy and basic data hygiene
  both expect users to be able to remove what they granted.
- **Privacy policy** (`/privacy`, both locales) now says the site stores a
  Google account's email and name for MCP sign-in, what it's used for (the
  per-user limit), and how to delete it. Google's consent screen links to it.
- **Terms page:** `/[locale]/terms`. Optional for Google's consent screen, but
  required later for Discord bot verification (§7.3) and useful on the
  marketplace listing. It's short, and both locales ship together.
- **Sign-in is the site's first cookie-bearing session.** The consent page is
  the only place one is created. Tool pages stay cookie-free and fully
  prerendered (partial prerendering rules).

**Done when:**

- `toolforge_zakat_calculator_prices` succeeds after signing in, from **both**
  a claude.ai connector and a ChatGPT custom MCP server pointed at
  `/api/mcp/account`;
- token refresh is proven: idle both connectors past the 1-hour expiry and
  watch the next network call still succeed;
- `/api/mcp` behaves exactly as before for anonymous and operator callers;
- every refusal above is covered by a domain test with a real signature and
  an injected key (`tests/oauth-token.test.ts`), including the `WWW-Authenticate`
  challenge that carries the metadata URL. `handle.ts` is server-only and not
  importable under `bun test`, so the 401 and its header are checked live with
  `curl -i -X POST <site>/api/mcp/account` (expect `401` and a
  `www-authenticate: Bearer resource_metadata="…"` header);
- revoking the app on `/account` stops it renewing: once the access token it
  holds expires (up to an hour), the next MCP call answers 401 and the client
  cannot refresh;
- `docs/case-studies/mcp.md` records why there are two endpoints.

## 6. Phase 1–4 — the extension

### 6.0 Extension UI

The layout follows the familiar sidebar-toolbox pattern that extensions like
DevTool+ use: an activity bar icon, a search box, recent tools, a tool panel,
and a category tree. On top of that, it plugs into VS Code's own editors
wherever a native feature does the job better than a panel.

```
┌─ Activity bar ─┐┌─ TOOLFORGE ─────────────────────────────── ··· ┐
│                ││ ▾ WORKBENCH                    ⌂  ↻  ⓘ  ⧉     │
│   [TF icon] ◀──┤│ ┌──────────────────────────────────────── 🔍 ┐ │
│                ││ │ Search 73 tools…                           │ │
│                ││ └────────────────────────────────────────────┘ │
│                ││  Home view                                     │
│                ││   ★ Favourites   Base64 · JWT · Hash           │
│                ││   ⟲ Recent       UUID · Cron · SQL formatter   │
│                ││ ─────────────────────────────────────────────  │
│                ││  Tool view (after picking Base64)              │
│                ││   Base64 Encoder / Decoder         ⧉ editor    │
│                ││   (•) Encode  ( ) Decode    ☐ URL-safe         │
│                ││   ┌ Input ─────────────── [Use selection] ┐    │
│                ││   │ hello world                            │   │
│                ││   └──────────────────────── 11 / 1 000 000 ┘   │
│                ││   ┌ Output ───────────────────────────────┐    │
│                ││   │ aGVsbG8gd29ybGQ=                       │   │
│                ││   └────────────────────────────────────────┘   │
│                ││   [Copy] [Insert] [Replace selection] [Save…]  │
│                ││                                                │
│                ││ ▾ TOOLS                                    🔍  │
│                ││   ▾ Encode & decode                            │
│                ││       Base64            local                  │
│                ││       JWT               local                  │
│                ││   ▾ Network                                    │
│                ││       Domain inspector  sign-in                │
│                ││   ▾ Images                                     │
│                ││       Image compressor  opens site ↗           │
└────────────────┘└────────────────────────────────────────────────┘
```

**Views** (one `viewsContainers.activitybar` entry, two views):

1. **Workbench**, a `WebviewView`:
    - **Search:** filters the in-memory catalogue on every keystroke, with no
      debounce (decision tree 42: a filter over data in memory is never
      debounced).
    - **Home:** favourites and recent tools, stored in `globalState`, on this
      machine only.
    - **Tool view:** options generated from the tool's Zod schema (enum →
      segmented control or select, boolean → checkbox, number → stepper, string
      → text field), an input box with the length meter (rule 9; never
      `maxLength` on a content box), and an output box.
    - **Live tools** re-run 300 ms after the last keystroke. Tools that generate
      or cost something (uuid, password, network tools) run only on a button
      press.
    - **Errors** follow rule 29: a complaint about the input goes under the
      input, and a refusal of the operation goes where the output would have
      been.
    - **Output actions:** Copy · Insert at cursor · Replace selection · Open in
      editor · Save… (binary results only get Save).
    - **Title bar buttons:** Home · Clear · About · **Open in editor area**
      (moves the same UI into a full-width `WebviewPanel` for wide tools like
      hex-editor, regex, curl and docker-compose).
2. **Tools**, a `TreeView` by catalogue category:
    - Each item shows its tier as a description: `local`, `sign-in` or
      `opens site ↗`.
    - Context menu: Run · Add to favourites · Open on website.

**Native integrations instead of panels** (a better fit than any webview):

| Tool                                           | Integration                                                                                       |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| diff                                           | `vscode.diff` on two selections, two files, or clipboard vs. selection: VS Code's own diff editor |
| json, sql-formatter, html-markdown, text-case… | Editor context menu → "ToolForge: …" acts on the selection in place                               |
| Every text tool                                | Command palette: `ToolForge: Base64 encode selection`, and so on                                  |
| qr, morse audio, image-to-3d, pdf              | Result written to a file via the save dialog, then opened                                         |

**Later (v1.x), optional and off by default:** a hover provider that
explains what's under the cursor: a Unix timestamp → date, a JWT → claims, a
cron string → next runs, a colour → other notations. All of it uses offline
tools only.

**Webview technology:**

- **Not** the site's React islands. They depend on Next, next-intl, Server
  Actions and Base UI, and bundling them would bring the app with them.
- Instead, a small Preact + `@vscode-elements/elements` app. These are Lit web
  components that look like VS Code's own controls; Microsoft's
  `webview-ui-toolkit` was deprecated in January 2025, so don't use it.
- Colours come **only** from `--vscode-*` theme variables. The panel follows
  the user's theme (light, dark, high contrast) and looks native rather than
  like the website. The ToolForge brand appears in the icon only.
- Code inputs and outputs are syntax-highlighted on both sides (standing
  rule). Use the highlighter behind `tools/components/code-editor.tsx` if
  Phase 0 shows it bundles; otherwise Shiki with theme-variable colours.
- Strict CSP: `default-src 'none'`, scripts with a nonce, `localResourceRoots`
  limited to `dist/`, no remote loads.
- **Tools never run in the webview.** It sends `{ type: "run", tool, args }`
  to the extension host, which runs the tool (tier A) or calls the server
  (tier B) and posts the outcome back. Messages are Zod-validated in both
  directions (rule 8). There's one execution path, shared with the palette
  commands.
- Accessibility: every control is labelled and keyboard-reachable, focus moves
  to the output after a press-started run, and nothing is conveyed by colour
  alone.

### Phase 1: offline tools (tier A)

- Bun workspace, `packages/vscode`, esbuild bundle, `engines.vscode` set
  conservatively (forks lag upstream; target what current Cursor/Windsurf
  ship). Commands from `contributes` activate the extension implicitly, so
  there's no `*` activation.
- `scripts/build-vscode-manifest.ts` writes `contributes.commands`,
  `contributes.menus` (editor context menu for tools whose primary input is
  text) and `contributes.views` from the registry, plus the nls files from
  `en.json` / `bn.json`. A test regenerates the manifest in memory and diffs it
  against the committed one.
- **Workbench and Tools views** as described in §6.0. Both are built from one
  schema-to-controls mapper (`z.toJSONSchema(tool.inputSchema)` → control
  descriptors), which also drives the palette flow below. A test asserts that
  every MCP schema maps to controls or is in the override map.
- **Palette flow** (no panel): QuickPick for enums and booleans, InputBox for
  strings and numbers, with defaults pre-filled. The tool's primary text field
  defaults to the current selection, or the whole document if nothing is
  selected.
- **Override map** for the few schemas that don't fit generated controls (qr's
  nested wifi/contact objects, zakat's line items, image-to-3d's parts list).
  These get a hand-written panel section in the Workbench, and in the palette
  they open a JSON input document.
- **Output routing.** Text → replace selection, open a new untitled document
  with a language mode set (JSON, SQL, Markdown…), or copy, controlled by
  `toolforge.output` (`ask` | `replace` | `newDocument` | `clipboard`). Binary
  results (QR PNG, morse WAV, PDF, GLB/OBJ/STL/PLY, EXIF-stripped image) go
  through a save dialog. Refusals show the domain's own `reason` and `summary`
  (rule 28) in an error notification, never an engine message.
- Tiers C/D appear in the tree as `opens site ↗`. Excluded tools don't appear.
- Editor context menu entries for text tools, and the native `vscode.diff`
  integration.
- **Localization.** Command titles and UI strings come from the site catalogue
  via `vscode.l10n`. Note: VS Code has no official Bengali display language, so
  the `bn` bundle only appears in setups that provide one. It ships anyway, both
  catalogues key-for-key (rule 7).
- **Settings:** `toolforge.output`, `toolforge.serverUrl` (default: production;
  overridable for self-hosting and local development).

**Done when:** every tier A operation runs from both the Workbench and the
palette with defaults, and returns the same result the MCP endpoint returns for
the same arguments. A parity test runs each tool through both paths. The
Workbench has been checked by eye in a light, a dark and a high-contrast theme;
this needs a VS Code launch, which needs permission each time (rule 13).

### Phase 2: network tools via GitHub sign-in (tier B)

Extension side:

- `vscode.authentication.getSession("github", ["read:user"], { createIfNone: true })`
  on the first network call only.
- **Fallback for forks without the GitHub provider** (some VSCodium builds):
  the user pastes a fine-grained GitHub PAT with no scopes. It's stored in
  `SecretStorage`, never in settings. The server verifies it the same way.
- `run-remote.ts` uses the MCP SDK client (`StreamableHTTPClientTransport`)
  against `toolforge.serverUrl` + `/api/mcp`, with `Authorization: Bearer <token>`.

Server side (in `src/modules/mcp/`):

- `decideMcpAccess` gains a second credential kind. Order:
    1. bearer equals `MCP_ACCESS_TOKEN` → existing behaviour, unchanged;
    2. otherwise treat it as a GitHub token → `repository/github-identity.ts`
       calls `GET https://api.github.com/user` (a fixed host, so rule 11's
       user-typed-host path does not apply) and returns the numeric user ID and
       `created_at`;
    3. anything else → existing `token_invalid`.
- Cache the verification in memory, keyed by SHA-256 of the token, with a
  ~5-minute TTL. Never store the token itself.
- **Fails closed** (rule 10, decision tree 43). New named refusals, each its
  own state (rule 28):
    - `github_unverified`: GitHub says the token is invalid;
    - `github_unreachable`: GitHub timed out or returned 5xx;
    - `github_account_too_new`: optional, refuses accounts younger than N days,
      to make throwaway-account farming cost something.
- **Rate limit per GitHub user** (`gh:<id>`) in addition to the existing
  per-address and per-tool buckets. A refusal from any bucket refuses the call.
- `logEvent` for each refusal kind. Never log the token.

**Done when:** all 5 network operations work from the extension when signed
in; each refusal above is covered by a domain test with an injected fetch; and
the existing MCP access tests are still green.

### Phase 3: tier C and D

- v1: "Open in ToolForge" uses `simpleBrowser.show` where it exists, falling
  back to `vscode.env.openExternal`. URLs come from the catalogue, not
  hand-written.
- v2 (only if Phase 0's wasm check passed): Explorer context menu on image and
  PDF files ("ToolForge: Compress image", "Resize", "Convert", "Protect PDF").
  The domain functions run on the file's bytes and the result goes to a save
  dialog beside the original. One tool first (image-compressor), then the rest.
  Each is its own small change.

### Phase 4: publishing

- One CI job, triggered by a `vscode-v*` tag:
  `vsce package --no-dependencies` → `vsce publish --packagePath <vsix>` →
  `ovsx publish <vsix>`. The same file goes to both marketplaces.
- Before tagging: `bun test`, `tsc`, eslint, prettier, and the manifest sync
  test.
- `README.md` for the marketplace listing (what runs locally vs. what needs
  sign-in, stated plainly), `CHANGELOG.md`, icon from `public/icon-512.png`.

---

## 7. Phase 5–6 — the bots

### 7.1 Shared design

- Route Handlers, which rule 22 allows: the caller is a third-party platform,
  not our UI.
- Bots call `MCP_TOOLS` **in-process** with no token. The caller's identity is
  the user ID the platform has verified.
- Limiter key `tg:<id>` / `dc:<id>`, plus the existing per-tool ceiling. No
  database or a thrown transaction means the call is refused (rule 10).
- **Argument parsing** (`bots/domain/parse-args.ts`): the first positional text
  is the tool's primary field, `--flag value` maps to schema fields, and the
  result is validated by the tool's own strict schema. Unknown flags are refused
  by name, as `defineMcpTool` already does.
- **Size routing** (`bots/domain/deliver.ts`): text over the platform limit
  (Telegram 4096, Discord 2000) goes out as a file attachment, **never
  truncated**. PNG goes out as a photo, WAV as audio, other binary as a
  document.
- **Language:** chrome strings (help, refusals) come from `en.json`/`bn.json`.
  Telegram's `language_code` and Discord's `locale` starting with `bn` select
  Bangla.
- **Storage** (Prisma, behind `bots/repository/`; rule 2), one migration:
    - `BotUpdate`: processed Telegram `update_id`s, kept 24 hours, so a retried
      webhook doesn't run a tool twice;
    - `BotScheduledDeletion`: chat, message, due time, for the Telegram
      auto-delete of secret results (§7.4);
    - `BotUserSetting`: per-user auto-delete delay and language override.
- **Scheduling without a server that waits.** A serverless function can't
  sleep 10 minutes. Deletions are swept **opportunistically**: every incoming
  webhook first deletes whatever is due, with a short budget. A **cron backstop**
  (`/api/bots/sweep`, Vercel Cron, guarded by `CRON_SECRET`) catches quiet
  periods. Vercel's Hobby plan runs crons at most **daily**, so on Hobby a
  secret can outlive its delay until the next message or the daily sweep.
  Telegram only allows deleting messages younger than 48 hours, so daily is
  still inside the window. The `/settings` text states the delay as "about".
- **Function time:** Discord follow-ups run in `after()`, which still counts
  against the function's `maxDuration`. The slowest network tool
  (subdomain-lookup) must fit, so set `maxDuration` on the Discord route and
  check it against the Vercel plan.
- **Observability:** `logEvent` for each command run (tool, platform, outcome
  reason; never the input or output), each refusal, and each sweep. This is
  how the daily ceilings get tuned.

### 7.2 Telegram (Phase 5)

- `src/app/api/bots/telegram/route.ts`, grammY in webhook mode.
- First check: the `X-Telegram-Bot-Api-Secret-Token` header against
  `TELEGRAM_WEBHOOK_SECRET`, timing-safe, before parsing the body.
- De-duplicate retries by `update_id`.
- Direct commands: `/base64 hello`, `/hash --algorithm sha256 abc`, `/help`,
  `/tools`.
- **Reply mode:** reply to any message with `/jwt` (or any text tool) and the
  replied-to text is the input. This also works in groups with privacy mode on,
  because the bot only needs to see commands.
- **Guided mode:** `/start` and `/tools` show an inline keyboard of categories
  → tools → a `ForceReply` prompt ("Send the text to encode"). The tool and its
  options travel in `callback_data` (≤ 64 bytes) and in the prompt message the
  reader replies to, so **no conversation state is stored**.
- **Result buttons:** a `copy_text` button (Bot API 7.11+, ≤ 256 characters),
  the opposite direction where it exists (_Decode instead_), and _Open on
  ToolForge_ (a link to the tool page).
- **Inline mode:** `@bot <tool> <text>` in any chat returns the result as an
  inline article. An inline result is posted into a chat the bot may not be in,
  so it can't be auto-deleted. Plain tools answer inline; **secret** tools
  answer with one result, _Get it privately_, which opens the bot's private
  chat with the tool preselected. **Network** tools give the same _Get it
  privately_ result, because an inline query needs an answer within seconds
  and a lookup may not finish in time. Every tool stays reachable; only the
  delivery changes.
- `scripts/register-telegram.ts` calls `setWebhook` (with `secret_token`) and
  `setMyCommands` (Telegram allows at most 100). The user runs it; it's never
  run automatically.

### 7.3 Discord (Phase 6)

- `src/app/api/bots/discord/route.ts`, HTTP Interactions (no gateway, so it
  works on serverless).
- First check: Ed25519 verification of `X-Signature-Ed25519` +
  `X-Signature-Timestamp` over the **raw** body against `DISCORD_PUBLIC_KEY`,
  before any parsing. Bad signature → 401. `PING` (type 1) → `PONG`.
- Commands are generated from the registry, with **one top-level command per
  catalogue category** and one subcommand per tool: `/encode base64`,
  `/format json`. This keeps within Discord's limits (100 global commands, 25
  subcommands each). Enum fields become option `choices`; string fields carry
  the schema's ceiling as `max_length`.
- **Multi-line input** (JSON, SQL, YAML, diff): running the command with no
  text opens a Modal with a paragraph field, because slash command options are
  single-line.
- **Message commands** (right-click a message → Apps), at most 5 per app:
  _Decode Base64_, _Decode JWT_, _Format JSON_, _Explain cron_, _Convert
  timestamp_. These act on the message's text, the chat equivalent of
  "selection" in the editor.
- **Replies are ephemeral by default**, so only the caller sees them. A decoded
  JWT's claims shouldn't land in a public channel by accident. A
  **Share to channel** button reposts the result publicly.
- Anything that may exceed Discord's 3-second window gets a deferred response
  (type 5), and the result is sent by PATCHing the original message. The
  follow-up runs in `after()`; read `node_modules/next/dist/docs/` for its
  Next 16 semantics before using it (AGENTS.md).
- `scripts/register-discord.ts` PUTs the generated commands. The user runs it.

### 7.4 What the bots offer

**Every MCP operation is offered** (decided 2026-12-11). Tools with no MCP
adapter (image tools, hardware testers, studios) answer with an _Open on
ToolForge_ link, so `/tools` still lists the whole catalogue.

`bots/domain/handling.ts` classifies every operation as `plain`, `secret` or
`network`. A test fails if any operation in `MCP_TOOLS` is unclassified, so a
new tool can't reach chat without someone deciding how it's handled.

**Files as input.** Operations that take bytes (photo-exif, hex-editor,
pdf-converter, bson) accept an attached document. Telegram strips EXIF from
anything sent as a _photo_, so the bot asks for "send as file" when photo-exif
receives a compressed photo, rather than reporting "no metadata".

#### `secret` operations: offered, with damage control

`aes_crypt`, `rsa_encrypt_crypt`, `rsa_generate`, `password_generate`,
`secret_generate`, `jwt_sign`, `jwt_verify`. Telegram chats are not end-to-end
encrypted, and chat history keeps everything, so:

- **Telegram groups:** the result goes to the caller's private chat, never the
  group. If they haven't started the bot yet, the group reply is a
  `t.me/<bot>?start=<tool>` button and no secret is produced.
- **Telegram private chats:**
    - generated secrets are wrapped in a spoiler (`tg-spoiler`) and carry a
      🗑 _Delete_ button;
    - the bot deletes the message after a set time (default 10 minutes,
      changeable per user with `/settings`);
    - where the **input** was a key (aes, jwt sign/verify, rsa crypt), the bot
      deletes the user's own message after reading it. The Bot API allows this
      for incoming messages in private chats.
- **Discord:** always ephemeral. _Share to channel_ is not offered for these.
- No disclosure notes or banners (standing rule). The damage control above is
  mechanical.

#### `network` operations: offered, metered harder

domain-inspector, subdomain-lookup, ip-globe, link-preview inspect, zakat
prices. A bot reachable by any free account is a path to outbound requests, so
the limits are tighter than for offline tools, and every one fails closed
(rule 10):

- per platform user (`tg:<id>` / `dc:<id>`), a lower ceiling than offline
  tools;
- per tool across all bot callers (the existing per-tool bucket);
- **a deployment-wide daily ceiling for bot network calls**, so a farm of
  accounts meets a hard stop;
- **Discord:** account age is read from the user ID (a snowflake encodes its
  creation time). Accounts younger than 7 days get the named refusal
  `account_too_new` for network tools only;
- **Telegram** exposes no account age, so its per-user ceiling is the lower of
  the two;
- the SSRF guards (resolve first, connect to the checked address, guard every
  redirect; rule 11) come with the adapters unchanged.

### 7.5 What using the bots looks like

**Telegram: direct command**

```
you  /base64 hello world
bot  aGVsbG8gd29ybGQ=
     [ Copy ]  [ Decode instead ]  [ Open on ToolForge ↗ ]
```

**Telegram: options as flags**

```
you  /uuid --version 7 --count 3
bot  0193b6c2-6a1e-7c3f-9d2a-4f1e8b7a5c10
     0193b6c2-6a1e-7d40-8e11-2a9c7f3b6d21
     0193b6c2-6a1e-7e52-a3f0-9b6d1c4e8f32
     [ Open on ToolForge ↗ ]
```

**Telegram: reply to a message** (in a dev group, someone pasted a token)

```
alice  eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiI0MiIsImV4cCI6MTc2NTQ0MDAwMH0.…
you    ↳ /jwt
bot    Header   { "alg": "HS256" }
       Payload  { "sub": "42", "exp": 1765440000 }
       exp      2025-12-11 08:00 UTC: expired 365 days ago
       Signature not verified (no key given)
```

**Telegram: guided, with no syntax to remember**

```
you  /tools
bot  Pick a category
     [ Encode & decode ] [ Format ] [ Generate ] [ Text ] [ Time ]
you  ▸ Format
bot  [ JSON ] [ SQL ] [ HTML → Markdown ] [ Docker Compose ] …
you  ▸ SQL
bot  Send the SQL to format.  Dialect: [ PostgreSQL ✓ ] [ MySQL ] [ SQLite ]
you  ↳ select id,name from users where active=1 order by name
bot  SELECT
       id,
       name
     FROM
       users
     WHERE
       active = 1
     ORDER BY
       name
```

**Telegram: inline, in any chat (including ones without the bot)**

```
you type  @toolforge_bot slug Hello World, Again!
popup     hello-world-again         ← tap to send it into the chat
```

**Telegram: long output**

```
you  /json --indent 2   (a 30 KB minified document attached as a reply)
bot  📎 formatted.json   "Formatted · 30.1 KB → 41.7 KB"
```

**Discord: slash command with choices**

````
/encode base64  text: hello world   mode: [encode ▾]   url_safe: [False ▾]
→ (only you can see this)
  ```aGVsbG8gd29ybGQ=```
  [ Share to channel ]  [ Open on ToolForge ↗ ]
````

**Discord: message command** (right-click any message → Apps → _Explain cron_)

```
message   deploy runs on 0 3 * * 1-5
→ (only you can see this)
  At 03:00, Monday through Friday
  Next: Fri 12 Dec 03:00 UTC · Mon 15 Dec 03:00 UTC · Tue 16 Dec 03:00 UTC
```

**Discord: multi-line input**

````
/format json          (no text given)
→ modal  ┌ Paste JSON ───────────────────────┐
         │ {"a":1,"b":[1,2,3]}                │
         └──────────────────── [ Submit ] ────┘
→ (only you can see this)  ```json … ```
````

**Refusals use the domain's own words** (rule 28), never a generic "error":

```
you  /hash --algorithm sha3 abc
bot  Unknown algorithm "sha3". Use one of: md5, sha1, sha256, sha384, sha512.
```

**A secret tool used in a group answers in private:**

```
group  you  /password --length 24
       bot  Sent to you privately. 🔒
DM     bot  ‖██████████████████████‖   (spoiler: tap to reveal)
            Deletes itself in 10 min · [ 🗑 Delete now ]
```

**A tool that needs a browser links to it:**

```
you  /image-compressor
bot  Image compression runs in your browser, not in chat.
     [ Open Image Compressor ↗ ]
```

The values above are illustrative. The real output wording comes from each
tool's `summary` and `data`, and the chrome strings from the catalogues.

---

## 8. Environment variables

Added to `example.env` and the environment table in the same change (rule 18):

| Variable                  | Used by                             |
| ------------------------- | ----------------------------------- |
| `TELEGRAM_BOT_TOKEN`      | Telegram route, register script     |
| `TELEGRAM_WEBHOOK_SECRET` | Telegram route, register script     |
| `DISCORD_APP_ID`          | Discord route, register script      |
| `DISCORD_PUBLIC_KEY`      | Discord route                       |
| `DISCORD_BOT_TOKEN`       | Discord follow-ups, register script |
| `CRON_SECRET`             | `/api/bots/sweep` (Vercel Cron)     |

Phase M adds one **optional** variable, `SUPABASE_SECRET_KEY`, used only by
`deleteAccount` so `/account` can delete a person's own account; without it the
button is hidden. Verification itself uses the existing
`NEXT_PUBLIC_SUPABASE_URL` (issuer and JWKS). The extension needs no
server-side variables: GitHub verification uses the caller's token. CI needs
`VSCE_PAT` and `OVSX_PAT` as GitHub Actions secrets.

---

## 9. Testing and verification

Domain tests (`bun test`), with the network, the clock and randomness injected
(rule 26):

- form builder: every MCP schema converts to steps or is in the override map;
- manifest sync; tier classification covers every `ToolId`;
- local/remote parity for tier A;
- GitHub identity decision: each refusal, cache hit, cache expiry;
- bot arg parser, handling-classification completeness, size routing;
- Telegram secret check; Discord signature check;
- Discord account age from a snowflake (known IDs with known dates);
- the deletion sweep: due vs. not due, the 48-hour cutoff, the time budget;
- MCP OAuth: 401 + `WWW-Authenticate`, each refusal, `client_id` required,
  JWKS unreachable → refused;
- status codes (§1A): a test over `localizePath` and the route table, plus the
  `curl` sweep on the deployment.

Cross-verification against something that is not us (rule 27):

- Discord: verify signatures from a keypair made with an independent Ed25519
  implementation, then save the endpoint URL in the Developer Portal. Discord
  sends a real signed `PING` and a deliberately bad one, and refuses the URL
  unless both are handled.
- Telegram: a real `setWebhook` against a deployed preview.
- Extension: `@vscode/test-electron` integration tests launch VS Code. Per rule
  13 they need explicit permission for each run, so they aren't part of the
  four standing checks.

---

## 10. Documentation shipped with each phase

- `docs/case-studies/vscode-extension.md` and `docs/case-studies/bots.md`,
  with rows in the CLAUDE.md "read first" table.
- README: an "Integrations" section with marketplace links and bot invite links.
- `/mcp` page, or a new `/integrations` page in `en` and `bn`.
- `src/modules/mcp/tools/index.ts` header comment: the OAuth path (MCP) and
  the GitHub path (extension).
- `docs/security.md`: the OAuth gate, the GitHub gate, the bot handling
  classes and the daily ceilings under abuse surfaces.
- `docs/case-studies/mcp.md`: two endpoints and why (§5A).
- `/privacy` and the new `/terms`, in `en` and `bn`.
- `example.env` and the environment table: every variable in §8.

---

## 11. What the owner sets up (not automatable)

1. **VS Code Marketplace:** Microsoft account → Azure DevOps organisation →
   PAT with _Marketplace → Manage_ scope → create the publisher.
2. **Open VSX:** Eclipse account with GitHub linked → sign the Publisher
   Agreement → access token → `ovsx create-namespace <publisher>`.
3. **Telegram:** bot token from @BotFather; turn on inline mode (`/setinline`).
4. **Discord:** application in the Developer Portal → app ID, public key, bot
   token; install link with the `applications.commands` scope.
5. A **public HTTPS deployment** for both webhooks.
6. **Supabase (for Phase M):** enable the OAuth server with dynamic
   registration and authorization path `/oauth/consent`; enable the **Google**
   provider (needs a Google Cloud OAuth client and consent screen); switch to
   asymmetric JWT signing keys.
7. `VSCE_PAT` and `OVSX_PAT` as GitHub Actions secrets.
8. **Names to reserve early:** the Telegram bot username (`@…_bot`) and the
   Discord application name. Both are first come, first served.
9. **Vercel plan check:** cron frequency (Hobby allows daily only; §7.1) and
   `maxDuration` for the Discord route.
10. **Discord verification** at 100 servers: identity verification plus links to
    the privacy policy and terms (§5A).

---

## 11A. Phase M owner setup, step by step (Supabase + Google)

Checked against Supabase's docs on 2026-12-12. Do the steps in this order.
Step 1 is already done. Steps 2–4 change nothing users can see, so they're safe to do before any
Phase M code ships. Step 5 is the one switch to hold back.

**Before you start:** have two browser tabs open. One is the Supabase
dashboard for the production project. The other is
[Google Cloud Console](https://console.cloud.google.com). Write down the
project ref, the `xxxx` in `https://xxxx.supabase.co`.

### Step 1: Supabase, asymmetric signing keys (already done)

Checked on the production project on 2026-12-12: Project Settings → **JWT
Keys** → _JWT Signing Keys_ shows the **Current** key as **ECC (P-256)**,
created 5 months ago, and the old **HS256 (Shared Secret)** key under
"Previously used". So tokens are already signed with ES256 and can be verified
against the JWKS. **Nothing to do here.**

- Leave the HS256 key under "Previously used". Don't revoke it: revoking it
  also disables the legacy `anon`/`service_role` keys, and nothing gains from
  that.
- Check, if you want proof: `https://xxxx.supabase.co/auth/v1/.well-known/jwks.json`
  lists a key with `"alg":"ES256"`.
- Don't click **Create Standby Key**. There's no reason to rotate.

### Step 2: Supabase, URL Configuration

Authentication → **URL Configuration**:

- **Site URL:** `https://toolforge.minhaz.bond`, with no trailing slash and no
  locale. The OAuth server builds the consent URL as Site URL + authorization
  path, so this must be the production origin.
- **Redirect URLs:** add
    - `https://toolforge.minhaz.bond/**` (where the consent page's Google
      sign-in returns to);
    - `http://localhost:3000/**` (local testing only).

### Step 3: Google Cloud, OAuth client and consent screen

Google's new UI puts this under **Google Auth Platform**. Create a project
first ("ToolForge") if you don't want to reuse one.

1. **Branding**
    - App name: `ToolForge`
    - User support email: your support address
    - App logo: optional. A logo triggers brand verification (a few business
      days), and the logo stays hidden until that passes. Sign-in still works
      meanwhile.
    - App home page: `https://toolforge.minhaz.bond`
    - Privacy policy: `https://toolforge.minhaz.bond/privacy`
    - Terms of service: `https://toolforge.minhaz.bond/terms`. Leave this empty
      until that page exists (Phase M builds it).
    - Authorised domains: `minhaz.bond`. Also add `supabase.co` if Google
      rejects the redirect URI in step 3 below.
    - Developer contact email: your address.
2. **Audience**
    - User type: **External**.
    - Publishing status: click **Publish app** to move from _Testing_ to _In
      production_. In Testing, only listed test users can sign in. With the
      basic scopes only, publishing doesn't need Google's review.
3. **Clients** → **Create client**
    - Application type: **Web application**. Name: `ToolForge Supabase`.
    - Authorised JavaScript origins: `https://toolforge.minhaz.bond`. Add
      `http://localhost:3000` only while you test locally, and remove it after.
    - Authorised redirect URIs: `https://xxxx.supabase.co/auth/v1/callback`.
      This is Supabase's callback, **not** our site. Copy the exact value from
      Supabase → Authentication → Providers → Google, which shows it as the
      "Callback URL".
    - Create, then copy the **Client ID** and **Client secret**. The secret is
      shown in full only once.
4. **Data Access** → Add or remove scopes: tick `openid`,
   `.../auth/userinfo.email` and `.../auth/userinfo.profile`. Nothing else:
   any other scope can trigger a review.

One cosmetic thing to know: Google's screen will say _"to continue to
xxxx.supabase.co"_, because the callback lives on Supabase's domain. Only a
Supabase custom domain (a paid add-on) changes that. Ignore it for now.

### Step 4: Supabase, Google provider

Authentication → **Providers** → **Google**:

- Enable **Sign in with Google**.
- Client ID: paste from step 3. Client Secret: paste from step 3.
- Leave **Skip nonce check** off; it's for native apps.
- Save.

Check: nothing on the site uses it yet, so there's nothing to click. Phase M's
consent page is the first caller.

### Step 5: Supabase, OAuth 2.1 server (hold until the consent page is deployed)

Authentication → **OAuth Server**:

- Enable the OAuth 2.1 server.
- **Authorization path:** `/oauth/consent`. With step 2's Site URL, this gives
  `https://toolforge.minhaz.bond/oauth/consent`. Our proxy localizes it to
  `/[locale]/oauth/consent`.
- **Dynamic client registration:** on. claude.ai and ChatGPT register
  themselves; without this you'd have to pre-create a client for each.
- Save.
- Check: `https://xxxx.supabase.co/.well-known/oauth-authorization-server/auth/v1`
  returns JSON with `registration_endpoint`, `authorization_endpoint` and
  `issuer`. Put that `issuer` value into the verification code. Don't guess
  it.

Why hold it: as soon as this is on, a client that finds the server would send
people to `/oauth/consent`, which is a 404 until Phase M ships. Turning it on
early does no damage, but enabling it in the same deploy is cleaner.

**Nothing to set by hand under Authentication → OAuth Apps.** Dynamic
registration fills that list. Look there later to see which clients have
registered.

### Step 6: Supabase, a secret key for account deletion (optional)

Only needed for the **Delete my account** button on `/account`.

1. Project Settings → **API Keys** → **Secret keys** → create one (name it
   `toolforge-account-delete`). Copy the `sb_secret_…` value; it is shown once.
2. Set it as `SUPABASE_SECRET_KEY` on the production deployment (and in
   `.env.local` to try it locally). Never prefix it with `NEXT_PUBLIC_`.
3. Check: sign in at `/account`, and the Delete section shows a checkbox and a
   button instead of "deletion is not available on this deployment".

Skipping this costs nothing but the button: sign-in, the consent page, revoking
and the MCP endpoint don't use it.

### Smoke test result, 2026-12-12 (production project, from the command line)

| Check                                                                      | Result                                                                                               |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `/auth/v1/.well-known/jwks.json`                                           | **Pass.** One key, `ES256` / `P-256`, `kid 12c24fc1…`. Matches the Current key on the JWT Keys page. |
| `/auth/v1/settings`: Google provider                                       | **Pass.** `google: true`. (`email: true` too, see below.)                                            |
| `/auth/v1/authorize?provider=google`                                       | **Pass.** 302 to `accounts.google.com`, `redirect_uri` is Supabase's own `/auth/v1/callback`.        |
| `/auth/v1/.well-known/openid-configuration`                                | **Pass.** 200.                                                                                       |
| `/.well-known/oauth-authorization-server/auth/v1` (OAuth server discovery) | **Not enabled yet.** 404 `feature_disabled`, "OAuth server is disabled".                             |
| `/auth/v1/oauth/authorize`, `/oauth/token`, `/oauth/clients/register`      | **Not enabled yet.** 404, same cause.                                                                |
| Google accepts the client ID and redirect URI (no `redirect_uri_mismatch`) | **Not checked.** The test machine couldn't reach `accounts.google.com`. Do it by hand, below.        |
| Site URL and Redirect URLs allow-list                                      | **Not checkable** without a management token. Verified by hand, below.                               |

Still to do by hand (two minutes, in a browser):

1. Open
   `https://vgxseqltxadjodrnbkpo.supabase.co/auth/v1/authorize?provider=google&redirect_to=https://toolforge.minhaz.bond/en/oauth/consent`.
   Google's account chooser should appear, not an _Error 400_. After choosing
   an account you land on `/en/oauth/consent` (a 404 page until Phase M ships;
   that's fine, the address bar is what matters). The URL should then carry
   `#access_token=…` or `?code=…`, which proves the Redirect URLs entry works.
    - `redirect_uri_mismatch` → the Google client's redirect URI isn't exactly
      the Supabase callback.
    - "Access blocked / app not verified / only test users" → Audience is still
      in _Testing_; click **Publish app**.
    - You land on the home page instead of `/en/oauth/consent` → the
      `https://toolforge.minhaz.bond/**` Redirect URLs entry is missing.
2. Step 5 stays off until the consent page is deployed. When you do turn it on,
   re-run the two OAuth-server rows above; both must return 200, and the
   discovery document's `issuer` goes into the verification code.

**Worth knowing:** email sign-in is also enabled on this project
(`email: true`, signup open). Today nothing in the site creates sessions, so it
does nothing. It does mean anyone can mint a Supabase session token for the
project. That is exactly why Phase M accepts only tokens that carry a
`client_id` (§5A). Don't weaken that check. If email sign-in isn't wanted at
all, turn it off under Authentication → Providers → Email.

### What the code uses from this (for Phase M)

- The consent page gets `?authorization_id=…` and calls
  `supabase.auth.oauth.getAuthorizationDetails(id)`. If that result already
  has `redirect_url`, the user consented before, so redirect straight there.
  Otherwise it shows `client.name` and `scope`, then calls
  `approveAuthorization(id)` or `denyAuthorization(id)` and redirects to the
  returned `redirect_url`.
- Not signed in → `signInWithOAuth({ provider: "google", options: { redirectTo } })`,
  keeping `authorization_id` in `redirectTo`, which is why step 2 needs the
  `/**` redirect entry.
- OAuth access tokens carry `client_id`; site session tokens don't. That's the
  check from §5A. There's no `aud` by default; don't require one.
- Asymmetric keys are also **required** if a client asks for the `openid`
  scope: ID-token signing fails on HS256. That's a second reason for step 1.
- No setting for token lifetime appeared in the docs. Check the refresh test
  in §5A's "Done when" by waiting out the default 1-hour expiry, not by
  shortening it.

### No new environment variables

The Google client secret lives only in Supabase. The site needs only
`NEXT_PUBLIC_SUPABASE_URL`, which it already has.

---

## 12. Risks

| Risk                                                       | Mitigation                                                                       |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------- |
| A domain module transitively imports something server-only | Phase 0 finds it; fix it in the module, not with a shim in the extension         |
| Bundle too large (pdf, sql, bson, turndown)                | Phase 0 measures; lazy `import()` per tool inside the bundle if needed           |
| GitHub provider missing in a fork                          | PAT fallback in `SecretStorage`, verified by the same server path                |
| GitHub API rate limit on verification (5000/h per token)   | 5-minute cache keyed by token hash; verification only on network calls           |
| Throwaway GitHub accounts used to farm network calls       | per-user + per-tool ceilings; optional account-age refusal                       |
| Discord 3-second window on cold starts                     | defer by default for any tool not known to be instant                            |
| Registry grows past Discord/Telegram command limits        | generated grouping by category; the sync test fails before a limit is hit        |
| Supabase OAuth server is beta                              | verify only documented claims; operator token stays as a fallback                |
| claude.ai connector stops working after the token expires  | explicit refresh test in staging before announcing                               |
| Bot account farms spending network calls                   | per-user, per-tool and deployment-wide daily ceilings; Discord age check         |
| Secrets left in Telegram history                           | DM-only in groups, spoiler, auto-delete, deletion of key-bearing input           |
| Auto-delete late on Vercel Hobby (daily cron only)         | opportunistic sweep on every webhook; delay stated as "about"; Pro if it matters |
| A program-read path regresses to a streamed 200            | Route Handlers for every such path; the deployment `curl` sweep in §1B           |
| Google login stores personal data for the first time       | privacy policy update, `/account` with revoke and delete, minimal scopes         |

---

## 13. Order of work

1. **Deploy the `.well-known` fix** (§1A #1, already written) and re-add the
   ChatGPT connector to confirm.
2. **Status-code pre-work** (§1A #2, #3) with a production build → deploy →
   `curl` sweep.
3. **Phase M: MCP OAuth (§5A)**, including `/account`, `/privacy` and `/terms`.
   _Code written 2026-12-12; awaiting owner setup, deploy and live checks._ It fixes the network-tool defect and introduces the `CallerIdentity` that
   every later phase uses. It doesn't depend on Phase 0, so the two can proceed
   in parallel.
4. Phase 0 spike → **review gate**
5. Phase 1 extension, offline
6. Phase 2 GitHub-gated network tools in the extension (adds the `github`
   identity)
7. Phase 3 link-out tiers (v1); local tier C stays a later decision
8. Phase 4 publishing CI → first release to both marketplaces
9. Phase 5 Telegram (with the bot storage migration and the sweep)
10. Phase 6 Discord

Each phase is its own change, with its tests, docs and both catalogues. Nothing
gets committed or pushed unless that action is asked for (rule 14).
