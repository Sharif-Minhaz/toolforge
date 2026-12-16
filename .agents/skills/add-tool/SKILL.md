---
name: add-tool
description: >
  Any work on a ToolForge tool — building a new one, changing an existing one's controls, or
  refactoring one — covering the domain layer, tests, client island, route, article, both
  locales, catalog and overview wiring, the MCP adapter, and the VS Code extension and the
  Discord and Telegram bots, reusing the patterns the UUID and Base64 tools already set.
  Triggers on "add a new tool", "add <x> to the platform", "build the <x> tool",
  "new toolforge tool", "add this facility to <tool>", and equally on "refactor the <x>
  tool", "clean up the <x> module", "rework/restructure <x>", "extract this into a shared
  component", "move <x> out of <tool>", "rename/remove the <x> tool", "add <x> to the
  extension / the bots", or /add-tool.
---

# Adding a tool to ToolForge

`AGENTS.md` and `CLAUDE.md` still apply in full. This skill is the build order and the
traps, not a replacement for them.

The UUID and Base64 tools are the reference implementations. **Read the closest one before
writing anything** — Base64 for input→output converters, UUID for generators, and
`html-markdown` or `bson` for the workbench layout. Copy their structure; do not invent a
second way to do the same thing.

---

## Three ways in

| The request | Start at |
| --- | --- |
| A tool that does not exist yet | *Step 0* below, then run the whole build order |
| A control added, removed, or changed on an existing tool | *When a tool's controls change later* |
| Restructuring, extracting, renaming, or tidying existing tool code | *Refactoring an existing tool* |

The last two still go through *Step 8c — the extension and both bots* and end at *Step 10 —
verify, then hand off*. Every path finishes with the same checks.

---

## Non-negotiables

1. **No new UI or folder patterns.** Every layout, token, and directory already exists.
   If something seems to need a new pattern, you have misread the existing one.
2. **Reuse the shared components** listed under *What already exists*. Never re-create
   `ToolPageHeader`, `ArticleSection`, `ArticleSkeleton`, `FaqAccordion`, `IconCopyButton`, or a
   copy/download flow.
3. **`domain/` stays framework-free.** No React, no `next-intl`, no I/O. A file that needs
   `getTranslations` is a presenter.
4. **Both locales, every key.** `en.json` and `bn.json` change in the same edit.
5. **Light and dark via semantic tokens only.** No raw colours, ever.
6. **Every server-runnable tool is exposed over MCP**, in the same change. See *Step 8b*.
7. **Every tool addition, change, rename or removal is reflected in the VS Code extension, the Discord bot and the Telegram bot**, in the same change (CLAUDE.md rule 20a). You edit those surfaces yourself; green sync tests alone do not prove they are right. See *Step 8c*.
8. **Never commit, branch, or push.** Note that `git mv` stages — say so in the handoff.
9. **Never start a dev server, build, or browser without asking that time.**

---

## Step 0 — plan first, but only when it earns it

Plan and get sign-off **before writing files** when the tool has several interacting
options, a non-obvious domain model, or a format with real edge cases (encodings, time
zones, floating point). Propose the domain API, the exact control set, and how the options
constrain each other. One message, then wait.

Go straight to building for a simple tool: one input, one output, a couple of switches.

---

## Step 1 — register it

- Add the id to `TOOL_IDS` in `src/modules/tools/types/index.ts`.
- Add the entry to `src/modules/tools/domain/tool-catalog.ts`. `href` **must** be
  `/tools/<id>` — a test enforces it. Set `status: "planned"` until it ships, then flip to
  `"available"` in the same change that lands the page.
- Fill in `keywords`: lowercase, deduplicated, untranslated. These are the terms a person types
  who does not know your name for the thing — the abbreviation (`b64`), the spec (`rfc 9562`), the
  API they know it by (`btoa`). They drive both the in-app search and the page keyword tag, and
  tests enforce the lowercase and no-duplicates rules.
- Pick an `accent` from the five brand hues and an `icon` from `ToolIconName`. If no icon
  fits, add the key to **both** the union in `types/index.ts` and the map in
  `tool-icon.tsx`.
- `runsOn` is a claim the front page counts: `"browser"` only if nothing the reader enters
  leaves the tab, `"hybrid"` for a local tool with an online feature, `"server"` otherwise. Anything
  but `"browser"` also goes in the `networked` list in `tools/tests/catalog.test.ts`.
- `beta` and `desktopOnly` are optional; their comments in `types/index.ts` say when.
- `addedOn` is the real ship date, so "recent tools" stays honest.

## Step 2 — copy for both locales

`tools.<id>.name` and `tools.<id>.description` in `en.json` **and** `bn.json`.

Name the tool for everything it does. A converter is `"X Encoder / Decoder"`, not
`"X Encoder"` — the sidebar label is the only name most users ever see. It must fit the sidebar
on **one line** in both locales (about the width of "QR Code Generator / Reader"): shorten the
name, never truncate or wrap it. A longer form belongs in the page title.

## Step 3 — domain layer, with tests, before any UI

```
src/modules/<tool>/
  domain/       pure logic, typed errors, explicit limit constants
  types/        literal unions (drives type-checked message keys)
  validation/   Zod schemas
  tests/        bun tests
```

- **Typed failures, never thrown errors** for anything the user can cause. A discriminated
  union — `{ ok: false; reason: ...; position?: number }` — that the UI maps to a localised
  message. Reserve `throw` for programmer error.
- One orchestrator function the page and the island both call (see `base64/domain/convert.ts`).
  Pure and deterministic, so the server-rendered pass already holds the result.
- Explicit constants for every limit, and a `MAX_*` ceiling on anything unbounded.

Get `bun test` green here. Do not start the UI first.

## Step 4 — Zod schemas

`validation/` covers options, search params, and any server action payload. Search params
use `.catch(undefined)` **per field**, so one malformed value degrades to a default instead
of a 500. Coerce impossible combinations server-side too — a link naming an option the
current mode cannot use should open on a default, not an error.

## Step 5 — the page

Server component. Mirror `src/app/[locale]/tools/base64/page.tsx`:

- `generateMetadata` returns **`buildPageMetadata`** from
  `@/modules/seo/domain/metadata` — never a hand-written object. It supplies the canonical URL, the
  Open Graph card, the Twitter card, and the keyword list in one place. Pass the translated
  `<tool>.meta` strings, the active `locale` from `getLocale()`, and
  `getToolById("<id>")?.keywords`.
- `JsonLd` takes **`buildToolJsonLd`** from `@/modules/seo/domain/structured-data`, which emits
  `SoftwareApplication`, `FAQPage`, and `BreadcrumbList` as one graph. Hand-building the graph
  drifts; the helper does not.
- `await enterLocale(params)` first, in the page and in `generateMetadata`.
- **The header is `ToolPageHeader`, never hand-written markup.** It draws the breadcrumb, title,
  subtitle, badges and the GitHub "Improve" menu (Report a problem → a prefilled issue; Edit on
  GitHub → the tool's module). Pass strings from `<tool>.hero`, an array of `{ label, Icon }`
  badges, and the catalogue id. The breadcrumb's category comes from the catalog entry — there is
  no `eyebrow` prop or `hero.eyebrow` key. The subtitle is at most 150 characters in either
  locale (tested), and phones hide the badges, so nothing essential lives only there:

  ```tsx
  <ToolPageHeader
      toolId="<id>"
      title={t("title")}
      subtitle={t("subtitle")}
      badges={badges}
  />
  ```

  `toolId` must equal the route directory — `tools/tests/tool-page-header.test.ts` fails a page
  that copies the markup or names another id. The "Edit on GitHub" link opens
  `src/modules/<id>`; if the module directory has another name, add it to
  `MODULE_DIRECTORY_OVERRIDES` in `@/modules/tools/domain/tool-source`, or
  `tool-source.test.ts` fails on the dead link.
- Parse search params, compute initial state, pass it to the island **as props** — inside a
  `<Tool>WorkbenchSection` wrapped in `<Suspense fallback={<<Tool>WorkbenchSkeleton />}>`, never in
  the prerendered shell. Copy `src/app/[locale]/tools/uuid/page.tsx`; see
  `docs/patterns/partial-prerendering.md`.
- `loading.tsx` with skeletons matching the real layout block for block, opening with
  `<ToolPageHeaderSkeleton />` (`titleClassName` / `badgeClassName` / `badgeCount` to match the
  real title and badges). The same test fails a `loading.tsx` without it.
- End the page with `<RelatedTools toolId="<id>" />`, and `loading.tsx` with its three cards.

Next **shallow-merges** metadata: a page that declares `openGraph` replaces the layout's entirely,
image included. That is the whole reason `buildPageMetadata` exists — a page that skips it silently
ships without a social card.

## Step 6 — one small client island

One `"use client"` component holds state; everything else stays a server component.

- **Lay it out as `docs/patterns/workbench-layout.md` says**: no card header, `StepLabel` 1 on
  the input and 2 on the result, one filled button, rare settings in `OptionsDisclosure`. Write
  spacing phone first, down to 320 px (`docs/design-system.md`, *Small screens*).
- **Code is highlighted on both sides**: `CodeEditor` for input, `CodeBlock` for output.
- **Every free-text field gets a ceiling and `InputLimitMeter`**, and a content box is never cut
  with `maxLength`. See `docs/patterns/input-limits.md`.
- **A press that produces a result scrolls it into view** with `useResultScroll`. Live results
  do not scroll.
- **No privacy or disclosure banner**, on any tool. If it needs explaining, use the FAQ.
- A tool that loads from a CDN or `public/` at runtime, or has one online feature, has offline
  work to do: `docs/patterns/offline.md`, *Adding a tool*.
- Derive the result **during render** from a pure domain function. Do not generate in a
  `useState` initialiser — server and client would disagree and hydration breaks.
- **Debounce typed input at 300 ms** with `useDebouncedValue`. Discrete actions — presets,
  steppers, toggles, buttons — stay instant. Dim the stale result rather than clearing it.
- Hold interacting options in **one options object** with a single `patch` updater, not six
  `useState` calls.
- When one option makes another meaningless, **disable it with an explanatory hint**. Never
  emit output that cannot work.

## Step 7 — the article, written after the tool

Two `ArticleSection`s and nothing else: the opening (`docs/patterns/article-openings.md`)
and the FAQ through `FaqAccordion`. No table of contents, no options table, no further
sections — readers found the long articles too verbose. Prose runs full width. The
route's `loading.tsx` renders `ArticleSkeleton` where the article goes.

**Every control is documented where it sits.** A label and, where needed, a one-line hint
beside the control; a caveat a reader would ask about becomes an FAQ answer.

## Step 8 — wire the overview

- Flip the catalog entry to `status: "available"`. The featured, popular, recent, and
  category grids are catalog-driven and pick it up automatically.
- Extend the client message slice in `src/app/[locale]/layout.tsx` with the namespaces the island
  needs. A missing namespace only fails at runtime, so check it deliberately.
- **Quick Actions** (`src/modules/overview/components/quick-actions.tsx`) are capped at six, and
  full. The new tool takes a place only if its `popularity` beats the lowest one listed; then swap
  them, with `overview.quickActions.<key>.{title,description}` in both locales, pointing at its
  most common task. Otherwise leave the list alone.
- Nothing to do for `sitemap.ts` or `robots.ts`: the sitemap reads `getAvailableTools()`, so
  flipping the status is what publishes the route. Confirm it appears rather than assuming it —
  a tool left at `"planned"` is silently absent from the sitemap.

## Step 8b — expose it over MCP

`CLAUDE.md` rule 20. A tool whose domain layer runs on the server is callable by an assistant,
and leaving it out means the MCP endpoint quietly describes a smaller ToolForge than the site
does.

**Decide first, in one question:** does the work need a canvas, a web worker, a browser cookie,
or somebody else's API budget?

```
No  → it gets an adapter. Always.
Yes → it does not, and the reason goes in the comment block at the top of
      src/modules/mcp/tools/index.ts, beside the four already there.
```

An adapter is one file in `src/modules/mcp/tools/<tool>.ts` and one line in `MCP_TOOLS`:

```ts
export const slugCreateTool = defineMcpTool({
    toolId: "slug",              // catalogue id — half the tool's name
    verb: "create",              // the other half; name is built, never written
    title: "Slugify text",
    description: "…",            // written for a model choosing between thirty tools
    kind: "offline",             // "network" only if the call leaves this process
    inputSchema: z.object({ … }),
    run: (input) => { … },
});
```

Five rules, each of which has already gone wrong once:

1. **Call the domain function. Never reimplement.** The adapter parses, calls, and maps. If
   it contains an `if` about the *problem* rather than about the *result*, it is in the wrong
   layer.
2. **Reuse the tool's own validation schemas** — `slugSeparatorSchema`, not a fresh `z.enum`.
   Add `.default()` from the module's `DEFAULT_*` constant to every optional argument. A field
   that is neither required nor defaulted arrives as `undefined` in the handler, and
   `tests/registry.test.ts` fails on it.
3. **Every failure keeps the domain's own reason string.** `refuseWithReason(tool, reason, …)`.
   Never invent a second vocabulary for the same refusals.
4. **`kind: "network"` for anything that makes an outbound request or writes a row**, which
   puts it behind `MCP_ACCESS_TOKEN` and refuses it when no token is configured. If the page
   protects it with a Turnstile challenge, the token is what replaces that proof — decide
   deliberately, do not simply drop the challenge.
5. **Return anything the caller cannot see but will need again.** The AES adapter returns the
   salt and IV it drew, because an MCP caller has no field to read them off and a ciphertext
   without them is unreadable by anything, including this tool a second later.

Then: nothing else. The `/mcp` guide page's table, the tool count and the registry tests all read
`MCP_TOOLS`. Run `bun test src/modules/mcp` and the protocol test will drive your new tool through
the SDK's own client.

Read [`docs/case-studies/mcp.md`](../../../docs/case-studies/mcp.md) before the first one.

## Step 8c — the extension and both bots

Mandatory (CLAUDE.md rule 20a), and part of this change. The VS Code extension
(`packages/vscode/`) and the bots (`src/modules/bots/`) are built from `MCP_TOOLS` and
`src/modules/mcp/domain/surfaces.ts`, so a tool *appears* in them almost for free. How it
*behaves* there is in hand-written tables, and several of those fall back silently.

**Read [`references/surfaces.md`](references/surfaces.md) now** and work through the section for
your case. It lists every table, when it applies, and whether a test catches a missing entry.

| The change | What the surfaces need |
| --- | --- |
| New tool **with** an MCP adapter | Bots: handling class, default verb, file input. Extension: sample, output, run mode, languages. Regenerate. |
| New tool **without** one | One entry in `surfaces.ts`, which all three read. Regenerate. |
| Option, output field, limit or accepted file type changed | Recheck every table entry for that operation, and any special case in the bot handlers. |
| Name, description, icon or category changed | Regenerate. |
| Renamed or removed | Rename or remove every entry. Grep for the old id and the old operation name. |
| Internal refactor, nothing visible changed | No table edits. Still run the extension's type check: it imports `src/modules/`. |

Then regenerate the extension's committed files, from the repository root:

```bash
bun scripts/build-vscode-manifest.ts
```

Never hand-edit what it writes: `contributes` in `packages/vscode/package.json`,
`package.nls.json`, `package.nls.bn.json`, `src/generated/catalogue.json` and
`media/tool-icons/`.

If a surface truly does not apply, or cannot be updated, name it and say why in the handoff.

## Step 9 — update the documentation

A tool is not shipped until the docs stop describing the repository as it was before it.
Documentation drift is a defect in *this* change, never a follow-up.

- **`README.md` Tools table** — the tool's short name in its category's row, `\*` if it needs a
  server. Nothing longer: no description, route, count or design note. How it works goes in its
  case study.
- **`example.env` and the README environment table** — together, never one without the other.
  `example.env` says what each is for and what degrades when it is blank; the README only names
  the feature that needs it.
- **`docs/architecture.md`** — a new kind of directory under `src/`, or a config setting whose
  reason is not obvious.
- **README Scripts table** — any new `package.json` script.
- **`packages/vscode/CHANGELOG.md`** — a line under `## Unreleased` (add the heading at the top
  if it is missing) for anything an extension user would notice. The release script files it
  under the next version. Never bump the version yourself.
- **`packages/vscode/README.md`** and **`docs/case-studies/bots.md`** — when the change makes a
  sentence in either untrue.
- **`CONTRIBUTING.md`** — only when the tool changes how contributors work: a new shared
  component worth reusing, a new directory in the module layout, a new verification step.
- **`docs/`** — a shape a second tool would copy goes in `docs/patterns/`, a defect that cost
  something in `docs/case-studies/<module>.md`, each with its row in `docs/README.md` (and, for a
  case study, in `CLAUDE.md`'s table).
- **`CLAUDE.md`** rules — only when the tool adds or changes a rule: one line, reasoning in `docs/`.

Re-read the sections you touched and ask whether they are still true.

## Step 10 — verify, then hand off

Always, and always all four:

```bash
bun test
bunx tsc --noEmit
bunx eslint .
bunx prettier --check "src/**/*.{ts,tsx,css,json}"
```

The root `tsc` excludes `packages/`, and that `prettier` glob does not reach it. CI checks the
extension separately, so run its two as well, whenever the tool is on a surface or the
extension imports a file you touched:

```bash
bunx tsc -p packages/vscode --noEmit
bunx prettier --check "packages/vscode/**/*.{ts,tsx,css}"
```

Then check locale parity — a missing Bangla key is a runtime failure, not a type error:

```bash
node -e "
const en=require('./src/messages/en.json'), bn=require('./src/messages/bn.json');
const keys=(o,p='')=>Object.entries(o).flatMap(([k,v])=>typeof v==='object'&&v!==null?keys(v,p+k+'.'):[p+k]);
const a=keys(en), b=keys(bn);
console.log('missing in bn:', a.filter(k=>!b.includes(k)).join(', ')||'none');
console.log('extra in bn:', b.filter(k=>!a.includes(k)).join(', ')||'none');
"
```

If `bun test` cannot reach part of the behaviour because Bun lacks a Web API the browser
has, **verify that part on Node separately** and say which route you used — see
`references/pitfalls.md`.

Hand off with a plain statement that the UI is unverified visually, plus what to look at:
light and dark, English and Bangla, 320 px, 390 px and 1440 px, sidebar expanded and collapsed,
and `document.documentElement.scrollWidth === window.innerWidth` at 320 px and 390 px.

Report the surfaces in the same handoff, one line each for the **VS Code extension**, the
**Discord bot** and the **Telegram bot**: what changed there, or why nothing had to, and which
test proves it. Then say what is left for the user, because none of it is yours to run:

- the chat command lists are live only after the deploy *and* a re-registration
  (`bun run release telegram discord`), needed when a command, its description or its options
  changed;
- the extension reaches its users only with a release (`bun run release marketplace openvsx`);
- neither the extension nor a bot was tried in a real editor or chat, unless it was.

---

## When a tool's controls change later

This is the step that gets skipped. Adding, removing, or renaming a control means all of:

1. The **hints** beside the controls, and any **FAQ answer** that names a control or a default.
2. `<tool>.meta.description` and `hero.subtitle` — both describe the feature set and quietly
   go stale.
3. `<tool>-workbench-skeleton.tsx`, shared by `loading.tsx` and the page's `<Suspense>` — it
   must still match the real layout.
4. Both locales for every string above.
5. Tests for the new behaviour, and the shared-domain tests if a signature moved.
6. The **MCP adapter** in `src/modules/mcp/tools/`, if the tool has one — a control added to the
   page and not to the adapter is a tool that behaves differently depending on who asks.
7. The **extension and both bots** — *Step 8c*. A changed option, output field, limit or
   accepted file type can leave a hand-written table there describing the old tool.

Treat "the copy underneath still describes the old tool" as a bug in the change, not a
follow-up.

---

## Refactoring an existing tool

Same rules, different failure mode: a refactor that type-checks can still have left the
codebase half-migrated.

**Do not refactor and add behaviour in the same pass.** Land the move, get it green, then
build on top. A diff that does both is unreviewable and hides regressions.

**Establish the baseline first.** Run `bun test` before touching anything. If a test has to
change during a refactor, that is a behaviour change — stop and say so, rather than editing
the assertion to match the new output.

**Lifting shared code out of a tool module** — the most common refactor here:

1. `git mv` the file to `src/modules/tools/components/` or `domain/`, so history follows it.
   Note in the handoff that `git mv` stages the rename.
2. Update the original tool's imports **in the same change**. Never leave a tool importing
   from another tool's module.
3. Generalise the name if the old one was tool-specific. `DownloadFile` moved from
   `uuid/types` to `tools/types` because it was never about UUIDs.
4. Re-export from the old location only if something outside the repo depends on it —
   inside this repo, update the callers instead.

**Renaming a domain concept ripples further than it looks.** Renaming one failure reason
touched the types, the codec, the orchestrator, three test files, both message catalogues,
and the switch in the island. Do the whole rename in one pass and grep afterwards — a
partial rename still type-checks whenever the old union member is left in place.

**Widening a shared type** breaks every test that constructs it. Fix the test factory
function, not each call site; if the tests do not have one, that is the refactor to do first.

**Message keys are not type-checked on the way out.** Removing or renaming a key means
removing it from `en.json`, `bn.json`, and the client slice in `src/app/[locale]/layout.tsx`. An
orphaned key rots silently; a missing one fails at runtime.

**The extension imports site code directly**, mostly `domain/` and `types/` files, and the root
`tsc` does not look there. Before moving or renaming a file, grep `packages/vscode` for its
path and update those imports too. A domain file the extension bundles must not start importing
`repository/`, Prisma, Supabase, Next or React; `packages/vscode/tests/bundle.test.ts` fails if
it does.

**Renaming or removing a tool, or an MCP verb, changes its name on every surface.** Follow
*Renamed or removed* in `references/surfaces.md`.

**After any refactor, grep for what the compiler cannot see:** stale message keys, stale
`data-*` or `layoutId` strings, old tool ids and `toolforge_*` operation names, and imports that
resolve but now cross a module boundary they should not.

---

## What already exists — use it

| Need | Import |
| --- | --- |
| Page header (breadcrumb, title, badges, GitHub "Improve" menu) | `@/modules/tools/components/tool-page-header` |
| Page header loading skeleton | `@/modules/tools/components/tool-page-header-skeleton` |
| Issue and source links for a tool | `@/modules/tools/domain/tool-source` |
| Article section, prose widths | `@/modules/tools/components/article-section` |
| Article loading skeleton | `@/modules/tools/components/article-skeleton` |
| Workbench steps, result tray, folded options | `@/modules/tools/components/workbench-step` — see `docs/patterns/workbench-layout.md` |
| FAQ | `@/modules/tools/components/faq-accordion` |
| Related tools at the foot of the page | `@/modules/tools/components/related-tools` |
| Highlighted code, editable and read-only | `@/modules/tools/components/code-editor`, `code-block` |
| Field ceiling and countdown; verdict under a control | `@/modules/tools/components/input-limit-meter`, `status-strip` |
| Copy button, copy/check swap | `@/modules/tools/components/copy-button` |
| Accent vars, icon tile | `@/modules/tools/components/tool-accent` |
| Catalog icon | `@/modules/tools/components/tool-icon` |
| Clipboard, typed result | `@/modules/tools/domain/clipboard` |
| File download | `@/modules/tools/domain/file-saver` |
| `DownloadFile` and catalog types | `@/modules/tools/types` |
| 300 ms debounce | `@/hooks/use-debounced-value` |
| Scroll a pressed-for result into view | `@/modules/tools/components/use-result-scroll` |
| Hydration-gated UI | `@/hooks/use-is-hydrated` |
| Entrance motion | `@/components/motion/reveal` |
| Page metadata (canonical, OG, Twitter, keywords) | `@/modules/seo/domain/metadata` |
| Tool JSON-LD graph | `@/modules/seo/domain/structured-data` |
| Structured data `<script>` | `@/modules/seo/components/json-ld` |
| Canonical URLs, OG image, site constants | `@/modules/seo/domain/site` |
| Structured logging | `@/modules/observability/domain/logger` |
| MCP tool definition | `@/modules/mcp/domain/define-tool` |
| How a tool outside MCP reaches the extension and bots | `@/modules/mcp/domain/surfaces` |

This is the everyday half. List `src/modules/tools/components/` and `domain/` before writing a
helper: image intake, time zones, quotas, document reading and more are already there.

Shared UI belongs in `modules/tools/`, never inside another tool's module. If a second tool
needs something the first one owns, lift it — and update the first tool's imports in the
same change.

Need a shadcn primitive that is not in `src/components/ui`? `bunx --bun shadcn@latest add
<component>`. Never hand-write one, never edit one.

---

## Traps

Read `references/pitfalls.md` before the domain layer and again before the island. Every
entry in it is a bug that actually shipped into a review.
