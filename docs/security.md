# Security

The baseline, then the doctrines that were learned building the tools which
actually reach the network.

---

## Baseline

- Validate all input. Never trust the client. Zod at every boundary — see
  [`server-and-data.md`](server-and-data.md#validation).
- Escape user content.
- Never expose secrets. Never commit credentials.
- Use secure cookies.
- Apply CSRF protection where appropriate.
- Follow OWASP best practices.

---

## Decide which way a gate fails

Every other degradation on this site falls **toward doing the work**: no
Turnstile key and a tool renders disabled, no database and the shortener says so.

A limiter inverts that. No `DATABASE_URL`, no salt, an unreachable database, a
thrown transaction — every one of them **refuses**.

```
What happens if this gate is bypassed?
├─ A reader loses a convenience        → fail open. Degrade toward working.
└─ The service becomes something we
   would not have shipped
   (unmetered scanning, unbounded
   writes, an open relay)              → fail closed. Refuse.
```

**A limiter that can fail open is not a limiter.** See
[`case-studies/port-scanner.md`](case-studies/port-scanner.md), where `spendQuota`
is the worked example.

---

## Rate limiting and quotas

The rules, all learned in `port-scanner` and reused by every studio through
`tools/domain/rate-window.ts` and `tools/repository/rate-counter.ts`:

- **In Postgres, not in memory.** On serverless a per-process counter resets on
  every cold start and each instance counts separately. Shipping one under the
  name "rate limit" is worse than shipping none, because it stops anyone looking
  again.
- **Read and write in one transaction.** Two visitors behind one address arrive
  together; a read-then-write lets both see nine and both write ten.
- **Spend the allowance even when the operation fails.** A refused request that
  costs nothing is a free retry loop, and retrying is what an abuser does.
- **Store a salted hash of the address, never the address.** The row answers "is
  this the same caller" and nothing else. Unsalted, a table of SHA-256 digests of
  IPv4 addresses is reversible by brute force in seconds — there are only four
  billion. The salt is a secret for that reason, and rotating it resetting every
  window is the correct failure.
- **A fixed window, not a sliding one.** Sliding needs every timestamp kept, and
  a per-scan history of who scanned when is a log this site has no business
  holding. The cost — a caller can spend the tail of one window and the head of
  the next — is written down in `domain/quota.ts` rather than discovered.

**The calling address is a header the caller cannot write.** Every per-address
counter keys on `resolveRemoteIp`, which reads only `X-Forwarded-For`; Vercel
overwrites that header with the real peer. `CF-Connecting-IP` is not read: the
deployment is not behind Cloudflare, so that header arrives exactly as the caller
typed it, and trusting it let one client present a fresh address per request and
walk past every per-address limit on the site. Put a proxy in front and this
function changes in the same deploy.

**An upstream per-IP limit is not a per-visitor limit here.** A worker sees this
server's address, not the reader's, so its per-IP rule becomes a per-deployment
rule. Never describe it as if it were per visitor — see
[`case-studies/watermark-remover.md`](case-studies/watermark-remover.md).

---

## Ordering the gates

Order by what each one costs. The full ladder is in
[`engineering-principles.md`](engineering-principles.md#ordering-gates-by-cost).
Two consequences worth restating here:

- **Turnstile comes before the quota**, or a script burns a stranger's allowance
  by replaying their address without solving anything.
- **The quota comes before the network**, because it is the only gate that limits
  _volume_.

---

## Reaching a host somebody typed

Any tool that connects to an address a stranger chose is an SSRF surface before
it is a feature. The full doctrine — resolve first then connect to the address
you checked, guard every redirect hop, and the range list that is longer than the
three everybody remembers — is in
[`patterns/outbound-requests.md`](patterns/outbound-requests.md).

**Build the guard before the feature.** The Mock Server's outbound node was built
**last on purpose**: when a feature turns user configuration into an outbound
request, ship everything else first and let the guard stack be the gate on the
feature rather than a follow-up ticket.

**Close the surface by construction, not by a flag.** A capability that is absent
cannot be forgotten; a boolean can.

---

## Serving content a stranger authored

- **A public response body needs an allowlist, not a warning.** Default-deny the
  content type — JSON, plain text, XML, CSV — and collapse anything outside it to
  `text/plain`. An endpoint that can answer `text/html` can serve a sign-in page
  under this site's name.
- **Pair it with `nosniff` and `Content-Security-Policy: sandbox`**, and apply
  author-supplied headers _before_ the security set is re-applied, or one `set`
  overwrites the protection.
- **Decode a path segment once, and only after splitting.** Decoding first turns
  a `%2F` into a separator and splits one segment into two, which is how a
  traversal gets through a router that reads as correct.

See [`case-studies/mock-server.md`](case-studies/mock-server.md).

---

## User-creatable redirects

A user-creatable redirect is an abuse surface before it is a feature. Four things
are load-bearing together, and without all four the service is a phishing host
that happens to shorten URLs:

1. Creation sits behind Turnstile.
2. Destinations are `http:`/`https:` only.
3. Aliases that read like a lure (`login`, `verify`, `secure`, …) are reserved.
4. A short link may not point at another short link on this host — on either
   prefix.

Header-level rules for the redirect itself are in
[`case-studies/short-links.md`](case-studies/short-links.md).

---

## Bounding a public query language

A REST fixture's cost lives in the server's route table. A GraphQL endpoint moves
it to the caller's query, and derived relations are cyclic by construction — so
depth, breadth and root-field count each need their own bound, plus a separate
bound on the _analysis_ itself. See
[`case-studies/graphql-server.md`](case-studies/graphql-server.md).

---

## Regular expressions in shared tables

**No `g` flag on any pattern held in a module-level table.** A `RegExp` with
`lastIndex` is mutable state shared by every request the server handles. See
[`case-studies/domain-inspector.md`](case-studies/domain-inspector.md).

**A pattern somebody else wrote runs under a kill timer.** A budget checked
_between_ matches cannot stop one catastrophic match (`(a+)+$` on forty
characters runs for hours), and on the server that one call freezes the event
loop for every request on the instance. The page runs its matcher in a Worker it
can terminate; everything else — the regex MCP tool (and so the bots and the
editor), and a Mock Server `matches` condition, whose pattern is the owner's and
whose text is any stranger's — goes through `tools/repository/run-bounded.ts`, a
`node:vm` timeout that V8 honours inside backtracking. The regex tool answers
`timed_out`, as the page does; a mock condition reads as no match.

---

## Randomness

A seeded generator is for reproducibility (`sfc32` behind an avalanche hash of a
string seed). Anything that must be **unguessable** — a token, a recovery key, a
password — comes from `crypto.getRandomValues`, never from a seeded source and
never from `Math.random`.

---

## Storing a credential in the reader's browser

If a tool keeps something that grants access — an edit URL, a recovery key — say
so in the UI, cap the list, and give it a button that empties it. Do it quietly
and the tool is a credential store that never admitted to being one. See
[`patterns/browser-persistence.md`](patterns/browser-persistence.md).

## Gating a hosted server's public address

The Mock, JSON and GraphQL studios each answer strangers' programs at a public
address — `/m/<key>`, `/j/<key>`, `/g/<key>`. The studio cookie cannot protect
that address: the callers are Postman, `curl` and front ends on other origins,
none of which carry it. So the address gets its own credential, an **access
token** sent as `X-ToolForge-Key`. The shared logic is
`src/modules/tools/domain/access-token.ts`.

**Never reuse the recovery key or the cookie secret for this.** Both grant edit
rights over the server itself. The access token is meant to be pasted into
`.env` files and sometimes front ends, so it grants only what the public address
already answers, and Rotate takes it back.

What makes it hold:

- **The check sits inside `handle*Request`, not in the route file.** Every way
  in — the route's seven method exports, and `proxy.ts` serving `QUERY` for the
  mock studio — has to pass through the handler to reach a row. A new entry
  point that skips the handler skips the gate.
- **Order: shape → rate limit → row lookup → token → pause → data.** The token
  check comes before the pause check and before route matching, so a caller
  without it learns neither whether the server is on nor which paths it has.
  The rate limit comes first, so guessing tokens is metered (they carry about
  165 random bits anyway).
- **Fails closed.** The database default is `PRIVATE`, so a creation path that
  forgets the column produces a locked server rather than an open one. A
  `PRIVATE` row with no digest refuses every token. The migration that added the
  column kept existing servers `OPEN`, so no running integration broke.
- **Stored as a digest** (`hashCredential`), compared with `timingSafeEqual`,
  shown once at issue. The studio never holds the token after that.
- **Two refusals, two names**: `token_required` (no header) and
  `token_invalid` (wrong, malformed, rotated away, or never issued). Both 401.
- **A preflight passes without it.** Browsers never attach custom headers to an
  `OPTIONS` preflight; refusing it would make a private server uncallable from
  any browser. A refused preflight is answered from the static CORS set, with no
  route information.
- **Not a header the mock author's graph can see.** The mock handler strips
  `X-ToolForge-Key` before building the request the graph reads, so a graph
  that echoes headers cannot bounce the token into a response body or the
  request log. It is a separate header from `Authorization` because mock
  endpoints model `Authorization` themselves.

**The one place a second credential is accepted:** the GraphQL endpoint takes
the owner's studio cookie when no token header is sent. The studio's Run button
deliberately calls the real public endpoint (see
`graphql-server/validation/index.ts`), and the studio only holds a digest. This
is safe because the cookie is `SameSite=Lax` — no other site's `fetch` sends
it — and a top-level `GET` that does carry it cannot run a mutation and cannot
be read by the page that caused it. Do not copy this to a handler whose `GET`
has side effects.

**What it cannot do:** a token shipped inside a public front end can be read by
anyone who opens that front end. The panel says so; the remedy is a backend that
holds the token, or Rotate.

## Metering a signed-in editor

The VS Code extension signs in with GitHub, and the server accepts that token on two
doors: the MCP endpoint and `POST /api/ext/hosted`. What makes it hold:

- **The token is checked against GitHub before anything is read or written**, on a
  fixed host (`api.github.com`), so rule 11's user-typed-host path does not apply.
  The answer is cached by SHA-256 of the token — 5 minutes for a good one, 60
  seconds for a refused one, never for "GitHub did not answer" — and the token
  itself is never stored or logged.
- **A token this instance has not seen is metered first.** Sending tokens shaped
  like GitHub's, each different so no cache answers, would otherwise make this
  server call GitHub as fast as they could be sent. The first sight spends the
  calling address's budget (and the global `github_verify` bucket). A limiter that
  cannot run refuses (rule 10).
- **The account is the identity, never a field in the body.** A caller is metered
  as `gh:<id>` from GitHub's own answer. An account younger than three days is
  refused, so throwaway accounts cost something.
- **Ownership is not the account.** A hosted server is owned by a secret, as on the
  site; the editor keeps the secrets in `SecretStorage`. The account is what the
  creation allowance is keyed on, standing in for the CAPTCHA the site asks of an
  anonymous visitor. Signing in as someone else does not reach another person's
  servers, and losing the secrets loses the servers unless the recovery key was kept.
- **The per-install cap is a courtesy, the allowances are the bound.** A client can send
  fewer secrets than it holds and slip past the five-server cap; what stops a flood is
  the hourly creation allowance, which is spent before the write and kept when the write
  fails, and above it a daily one (`ext:hosted:create-day`): 20 servers per account per
  service, and 2,000 per service across every account. Both refuse as `quota_exhausted`.

Every refusal keeps its own name and its own HTTP status (`HOSTED_STATUS`), so a program
can branch without reading prose.

Two more doors use the same gate (`extension-api/repository/gate.ts`): `POST /api/ext/hosted` (JSON,
GraphQL and Mock servers) and `POST /api/ext/links` (the shortener).

- **A short link's creation allowance** is an hourly counter pair under the namespace
  `ext:links:create`, in the shared `service_quota` table: 10 per GitHub account and 30 per calling
  address, so a person minting accounts from one network meets the second. It is spent _before_ the
  PBKDF2 password hash, which is slow on purpose, so the slow work is the thing that is bounded. It
  needs the database and `MCP_IP_SALT`; without either it refuses (rule 10).
- **A hosted server is private until the creator says otherwise.** The database default is
  `PRIVATE`; the extension's create chooses Open or Private, and a private server's key is shown
  once. If writing that choice fails, the server is deleted rather than left private with no way in.
- **Every request is metered, not only creations.** A list or a re-point costs the caller nothing
  and is up to twenty lookups here, so each authenticated request spends from `ext:request`: 120 a
  minute per account and 360 per address, far above what a person in the editor sends. Refused as
  `rate_limited` (429), which the extension already handles; without the meter, `unconfigured`.
- **Re-pointing is not creating.** It spends nothing, and it can change only the destination — never
  the address, the password or the schedule — and the new destination is checked as strictly as the
  first (no scheme but http and https, nothing that points back at this site).

**The editor sends credentials only to a server it trusts.** Every extension request carries the
GitHub token, and lists carry the hosted-server secrets and short-link edit tokens. So
`toolforge.serverUrl` is application-scoped (a repository's `.vscode/settings.json` cannot set it),
and `packages/vscode/src/core/server-url.ts` accepts only HTTPS, or plain HTTP to this machine,
falling back to the real server otherwise. A list answer without `keep` drops nothing from
`SecretStorage`: losing a secret loses the server for good.

A **remote tab** (the background model's, the speed test's) runs a script fetched from a third
party's host, so the host answers it only for what that tool needs (`REMOTE_PAGE_MESSAGES` in
`core/studios.ts`): never the sign-in, the stored keys, the clipboard or the network tools. Any
other tool picked from that tab's Home opens in an ordinary tab, and the sidebar's "open tool" is
never sent to one.

**The consent and account pages cannot be framed** (`X-Frame-Options: DENY`,
`frame-ancestors 'none'`, set in `next.config.ts`). Each holds a one-click Approve or Delete, and a
page another site can frame invisibly is a page whose buttons that site can make a visitor press.

## The chat bots

`src/modules/bots/` · full reasoning in [`docs/case-studies/bots.md`](case-studies/bots.md).

Telegram and Discord are the first callers that reach the registry through a
platform that vouches for the person, and they are open to anyone with a free
account. Four things about that are easy to get wrong:

- **Authenticate the platform before parsing.** Telegram's webhook secret is
  compared timing-safe first and an unset secret refuses everything; Discord's
  Ed25519 signature is checked over the raw bytes with a five-minute window. The
  route for a bot whose variables are not set answers 503.
- **A chat is a log.** Every operation is classed `plain`, `secret` or `network`
  (a test fails for an unclassified one). A secret is never sent to a group, is
  a spoiler, and is deleted; on Discord it is ephemeral and cannot be shared.
- **The limits are shaped by what a free account cannot change**: the tool, and a
  deployment-wide daily ceiling of 3,000 bot network calls, beside the
  per-person ones. Discord account age comes from the snowflake and under seven
  days is `account_too_new` for network tools; Telegram has no such signal, so
  its network ceiling is lower. Everything fails closed — no database or no
  `MCP_IP_SALT` is `limiter_unavailable`.
- **Nothing a person types becomes a URL.** Both clients use fixed hosts, and a
  Discord attachment is fetched only from Discord's two CDN hosts over https with
  redirects off, even though the URL arrives in a signed request.

The two things that do not fail closed are on purpose: a person's `/settings`
fall back to the defaults when unreadable, and a scheduled deletion that cannot
be written means a secret stays until the person presses Delete. Those hold a
preference and a courtesy, not a budget.
