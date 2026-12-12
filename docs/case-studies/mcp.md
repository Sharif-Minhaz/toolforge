# The MCP server

`src/modules/mcp/` · `/api/mcp` · the guide at `/mcp`

The Model Context Protocol endpoint is the first thing on this site whose caller
is not a person and not our own UI. Everything below is what that turned out to
change.

---

## What it is, in this repository's terms

An MCP client — Claude Code, Claude Desktop, a claude.ai connector, a ChatGPT
connector, Cursor — connects, asks what tools exist, and from then on the model
may call them with arguments it chose. So the endpoint is a Route Handler
(rule 22: the caller is somebody else's program), and the tools it publishes are
adapters over the existing `domain/` layer.

That last part is the whole design. **No MCP tool contains logic.** Every one of
them parses its arguments, calls the same function the tool page calls, and maps
the result. An answer over MCP and an answer on the page cannot disagree,
because there is only one implementation of each.

```
src/modules/mcp/
  domain/        protocol-free: naming, gates, limits, outcome shapes
  tools/         one adapter per exposed operation, plus the index that lists them
  repository/    the SDK wiring, the rate limiter, the request handler
  components/    the guide page's panels
  tests/         invariants, gates, and a protocol test driven by the SDK's own client
```

---

## Decisions worth keeping

### Depend on the SDK, not on our own JSON-RPC

Decision tree 44: somebody else reads the output, so depend on the reference
implementation. `@modelcontextprotocol/sdk` owns the envelope, the handshake,
capability negotiation and the Zod-to-JSON-Schema conversion the client actually
consumes. What we own is the part above it — which tools exist and what they do.

`WebStandardStreamableHTTPServerTransport` takes a `Request` and returns a
`Response`, so it drops straight into a Route Handler with no Node-stream shim.

### Stateless, because serverless

`sessionIdGenerator: undefined`. A session held in one instance's memory is gone
when that instance recycles, and a client holding its id would get a 404
mid-conversation. The cost is that server-initiated notifications are
impossible, which costs nothing: no tool here is asynchronous to its caller.

A fresh `McpServer` per request follows from that, and so does the `finally` that
closes it.

### Buffer the response before closing the server

`server.close()` cancels the transport's stream. Handing that stream back as the
response body truncates it — under load, when the close wins the race. The
handler does `await response.text()` first. `enableJsonResponse` means that is
one small object.

### Two gates, in opposite directions

| Gate         | Applies to                   | Fails                  |
| ------------ | ---------------------------- | ---------------------- |
| Rate limit   | every call                   | closed                 |
| Bearer token | `kind: "network"` tools only | closed, in both senses |

The rate limit fails closed for the reason `docs/security.md` gives: an
unmetered public execution path is a scriptable way to spend a deployment's
budget, and this one will run Argon2 and generate 4096-bit RSA keys on request.
No `DATABASE_URL`, no `MCP_IP_SALT`, no endpoint.

The token gate is **per tool, not per request**. Per request would mean either
locking the whole endpoint behind a secret — costing every offline tool the
reason it is open — or leaving the networked one exposed. Per tool is the only
arrangement where "encode this base64" needs nothing and "inspect this domain"
needs the token.

It also refuses when _no token is configured_, not just when the wrong one is
sent. A gate that opens because an environment variable is blank is not a gate.

### Two endpoints, because a client decides to sign in when it connects

The shared `MCP_ACCESS_TOKEN` cannot be used by an ordinary client. A claude.ai
connector authenticates with OAuth, and fixed request headers are a beta only
some organisations see, so the five network tools answered `token_required` to
everyone who was not running Claude Code with a header. The gate behaved
correctly; the deployment simply had no credential a normal client could get.

The fix is MCP's own auth model, and it forced a second endpoint:

| Endpoint           | Auth                                               | Network tools                                |
| ------------------ | -------------------------------------------------- | -------------------------------------------- |
| `/api/mcp`         | none; the operator token still works               | **not listed** (an operator token adds them) |
| `/api/mcp/account` | OAuth on **every** request, the handshake included | metered per signed-in account                |

The open endpoint does not even list the network tools. A tool a caller can see
but not use sends a model round a loop of call, refusal and apology, so they
appear only where they work (`offersNetworkTools` in `repository/server.ts`),
and the server `instructions` tell a model where to find the rest. The per-tool
refusal stays as the second lock.

A client learns it must sign in from a `401` **at connection time**. If the
anonymous connect succeeds, claude.ai never offers sign-in later. One endpoint
would therefore have forced every reader to sign in just to encode Base64, which
is the thing the open endpoint exists to avoid. The open endpoint also carries
**no** `/.well-known/oauth-protected-resource` document, on purpose: a client
that finds one treats the server as OAuth-only and refuses to connect without
it. Only `/api/mcp/account` has metadata, and every other `.well-known` path
stays a real 404.

The authorization server is Supabase Auth's OAuth 2.1 server (Google as the
identity provider). We hold no tokens, no clients and no passwords; the site's
part is the consent page and the verification.

Three decisions inside it that were not obvious:

- **`jose`, not `supabase.auth.getClaims()`.** `getClaims` quietly falls back to
  asking the auth server to vouch for a token (`getUser`) for a symmetric
  algorithm, a missing `kid` or an unknown `kid`. Each is a way for an
  unauthenticated caller to make this endpoint call Supabase for them, and for a
  legacy HS256 token to be accepted at all. `verifyOAuthToken` accepts ES256 and
  RS256 only, against the project's remote key set, whose refetch is rate
  limited by a cooldown. It never makes a second request to find out.
- **A token must carry `client_id`.** The authorization server adds it to a token
  issued to an OAuth client and not to an ordinary session. Without this check,
  a session minted by anyone who signed up by email on the same project would
  unlock the endpoint. It is the one check that is about authorization rather
  than authenticity.
- **Revocation is not instant.** The JWT is verified from its signature, so a
  token already issued stays good until it expires, up to an hour. Disconnecting
  an app on `/account` stops it renewing. Checking the session on every call
  would make it instant at the price of a round trip to Supabase per request;
  the `/account` page says "up to an hour" rather than promising more.

Refusals keep their own names: `oauth_required` (no token → `401` +
`WWW-Authenticate` pointing at the resource metadata), `oauth_invalid` and
`oauth_expired` (both `401` with `error="invalid_token"`, which is what tells a
client to refresh instead of giving up), and `oauth_unavailable` (the key set
cannot be fetched → `503`, because telling a client its token is bad would send
it round the sign-in forever). The gate fails closed: no project URL or no keys
is a refusal, never an anonymous pass.

A signed-in caller is metered by `acct:<userId>` (60/min) **and** by the address
it came from (180/min, its own `accountAddress` bucket), plus the per-tool
ceiling. The account counter means a household behind one address no longer
shares one budget. The address counter is the one an account cannot change:
signup is open, so with the account counter alone a script minting accounts
gets a fresh sixty from each. 180 is three times the account ceiling so a small
office is not refused, and it is a separate bucket so signed-in traffic never
spends an anonymous visitor's allowance. The shared statement takes two or
three counters for this (`rate-counter.ts`); each length is a fixed `VALUES`
list, because a dynamic one cannot be exercised without Postgres.

What the limits still do not do: the tool ceiling (600/min across everyone) can
be spent by one abuser. It bounds the load, not the fairness.

### The Turnstile substitution

On the page, the Domain Inspector is protected by a Turnstile challenge — a
human proof spent before anything leaves the server. An MCP client cannot solve
one. So the challenge is **replaced rather than dropped**: the bearer token is
the proof instead. Same question, same answer, different evidence.

That is the pattern for any future networked tool here. Do not expose one
without deciding what stands in for the challenge.

### Naming is built, never written

`toolforge_<tool>_<verb>`, from `buildMcpToolName`. A client shows every
connected server's tools in one list and the model picks by name alone, so
`hash` and `diff` would collide with half the servers in existence. The
catalogue id comes second so an alphabetical list groups a tool's operations
together.

`tests/registry.test.ts` enforces the shape. A hyphen in a name type-checks and
is rejected by clients.

---

## Traps this hit

**The text block has to carry the whole answer.** This one shipped, and it made
every tool useless in one client while looking perfect in another.

`CallToolResult` has two places an answer can go: `content`, a list of blocks,
and `structuredContent`, an object. The first version put `summary` in the text
block and the real payload in `structuredContent` only. Clients do not agree
about which to read. Claude Code surfaced `structuredContent`, so every test and
every manual check passed. The claude.ai connector surfaced `content` alone — so
a model asked to encode a string was handed the literal text `Encoded 20 bytes`,
concluded the tool had returned nothing usable, and did the work itself by hand.
Every call succeeded; every result was worthless.

The specification says a tool returning structured content SHOULD also return
the serialized JSON in a text block, and that SHOULD is not decorative. Both
fields now carry the same object.

The test that was supposed to catch this is the reason it shipped:

```ts
expect(block?.text).toBe("hello-world"); // asserted the bug, and passed
```

It asserted what the code did rather than what a client needs. Its replacement
parses the text block and requires it to equal `structuredContent` — a
requirement no implementation detail can satisfy accidentally.

**A near-miss argument name must be refused, not dropped.** Zod's default
object strips a key it does not recognise. Asking the secret generator for
`bytes: 64` when the field is `byteLength` therefore produced a 32-byte secret
and reported success — half the entropy that was asked for, with nothing
anywhere saying so. A model guessing a plausible field name is exactly the
caller this endpoint has, so `defineMcpTool` rebuilds every authored shape with
`z.strictObject`. The call is refused with the offending key named, and the
published JSON Schema carries `additionalProperties: false` so a client can see
the constraint before it calls.

Rebuilt centrally rather than authored strict, so no adapter can forget it.

**`server-only` in the import graph makes the registry untestable.** The Domain
Inspector's `runInspection` is marked `server-only`, and importing it statically
put that marker in the graph of `tools/index.ts` — which the tests load outside
a server runtime. Fixed by importing it _at the point of use_ inside the
handler, which keeps one array in `tools/index.ts` and keeps that array
testable.

`repository/server.ts` carries no `server-only` marker either, and that is
deliberate — `tests/protocol.test.ts` drives it with the SDK's own client, which
it could not do if the module refused to load. It holds no database client and
no secret store; the marker stays on `handle.ts` and `rate-limit.ts`, which do.

**A tool that draws randomness has to return what it drew.** The AES adapter
mints a salt and an IV when encrypting, exactly as the page does. On the page
the reader can see those fields; an MCP caller cannot. Without returning them,
an encryption over MCP would be unreadable by anything — including this tool a
second later — and it would look like it had worked.

**A structured result can flood a context window.** The Diff adapter returns a
unified patch rather than the row array the page renders, because two
thousand-line documents produce two thousand rows of which ninety per cent are
unchanged. `git apply` already solved this format.

**Optional Zod fields arrive as `undefined`.** Every argument a tool does not
require must carry a `.default()`, or the handler receives `undefined` where it
expects a value — a crash rather than a refusal. `tests/registry.test.ts`
asserts this across the whole registry.

**`t.rich` message keys must stay literal unions.** The tool table narrows with
`tool.toolId === "catalog"` rather than by looking the id up, because the
narrowing is what keeps `tools.<id>.name` checkable at compile time.

**One tool's schema can take down the whole server in one client.** ChatGPT
signed in, then said "We couldn't confirm the connection" and exposed no tool at
all. The only precise message was in the response behind _Refresh tools_:
`Invalid MCP tool schema for tool 'toolforge_image_to_3d_build'`. `z.tuple`
publishes `items` as an array of schemas; Claude accepts that and ChatGPT does
not. Write a fixed-length array as `z.array(item).length(n)`.
`tests/protocol.test.ts` refuses positional `items` across the registry.

**A discovery path that answers 200 breaks a client that never asked for
auth.** ChatGPT's "Add custom MCP server" dialog started refusing the endpoint
with "authentication settings rejected", even with _No authentication_
selected. That dialog probes `/.well-known/oauth-protected-resource` regardless
of the choice. The proxy localized that path into `[locale]/[...missing]`,
whose `notFound()` arrives after the streamed shell has already committed a 200,
so the client got a 200 HTML page, read it as malformed OAuth metadata, and
refused. `/api/mcp` itself was healthy the whole time, which is why it took a
probe of the neighbouring paths to see it. Fixed by listing `/.well-known` in
`UNLOCALIZED_ROUTES` and answering it from `app/.well-known/[...path]`, a Route
Handler that sets its 404 before any body. The rule that generalises: **any path
a program reads must have its status decided before streaming starts**, which
means a Route Handler, never a page.

---

## What is not exposed, and why

Not gaps. Each one is a fact about the tool.

- **Image tools** (compressor, converter, resizer, blur placeholder) — they
  decode pixels in a canvas and re-encode through browser-targeted WebAssembly
  codecs. No canvas in a request handler, and a server-side reimplementation
  would be a second encoder to keep in step with the first. The favicon
  generator joins them from the drawing side: it sets text on a canvas in the
  reader's fonts and system emoji.
- **The studios and the shortener** — each mints a public address and stores
  what is posted to it, with ownership proved by a browser cookie. An MCP client
  has no cookie jar, so creating one here would mint something nobody could
  reclaim.
- **The AI tools** — they spend a third-party API budget per call. A decision
  about money, belonging to whoever pays. Where such a tool has a half that
  does not spend it, that half is exposed: the Equation converter's text half,
  and the Image to 3D Model's build half (`toolforge_image_to_3d_build`), which
  takes the description of an object the calling model writes itself — the
  page pays a vision model only to get that description.
- **The port scanner** — its function is to touch somebody else's host on ports
  they did not offer. Behind a model that can be talked into things, a token is
  not the protection it looks like.
- **The mouse and keyboard testers** — they measure a physical device in a
  browser. There is no mouse or keyboard on the other end of an MCP call, and an
  adapter over a list of timestamps would be a tool nobody had a reason to call.
- **The refresh rate tester** — it times the frames a screen paces in a browser
  tab, and an MCP call has no screen behind it.
- **The dead pixel and screen tester** — its only output is colour on the
  reader's own panel, and an MCP call has no panel to paint.
- **The webcam tester** — it opens the reader's own camera through
  `getUserMedia`, and an MCP call has no camera to open.
- **The microphone tester** — it listens to the reader's own microphone, and an
  MCP call has no microphone to listen to.
- **What Is My IP** — its answer is the address the request came from, and over
  MCP that is the assistant's host, not the person asking. An adapter would
  report somebody else's address as theirs; `/api/ip` serves a terminal instead.
  (The VS Code extension asks `/api/ip` itself, from the editor, which is the right
  address for the person at the keyboard.)

`toolforge_catalog_list` returns the web address of every one of them, so an
assistant asked to compress a photograph sends the reader to the page rather
than reporting that ToolForge cannot.

---

## A second door: GitHub, for the VS Code extension

The open endpoint also accepts a GitHub token as its bearer. `mcp/domain/github-token.ts`
decides (pure, injected `fetch` and clock); `mcp/repository/github-identity.ts` binds it,
and `handle.ts` runs it after the body is parsed and before the call is metered, so what is
metered is the person. A GitHub caller is `{ kind: "github", githubId }` and counts as
signed in for the network tools. The reasoning, and what makes it hold, is in
[`../security.md`](../security.md#metering-a-signed-in-editor).

---

## The promise this breaks, and where that is said

Every tool page does its work in the tab. MCP does not: arguments travel to the
server, and the networked tool reaches out from here. The `password_generate`
and `jwt_sign` descriptions say so where it matters most: to the model relaying
the result, which is in a position to warn the person who asked.

---

## Adding a tool to it

See `docs/workflow/adding-a-tool.md`, step 8b. The short version: if the new
tool's domain layer runs on the server, it gets an adapter in
`src/modules/mcp/tools/`, an entry in `MCP_TOOLS`, and nothing else — the guide
page's table, the tool count and the tests all read the registry.
