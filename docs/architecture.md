# Architecture

How the repository is laid out, what each layer may import, and when a piece of
code earns the right to be shared.

Related: [`server-and-data.md`](server-and-data.md) for the request path,
[`coding-standards.md`](coding-standards.md) for what goes inside a file.

---

## Folder structure

Feature-first. This is the real layout — mirror it.

```
src/
  app/                        routes only: page, layout, loading, not-found
    [locale]/                 every page; the proxy rewrites onto it — see
                              patterns/partial-prerendering.md
      layout.tsx              the real root layout: <html lang>, providers, shell
      tools/<tool>/page.tsx
      tools/<tool>/loading.tsx
    api/ m/ j/ g/ q/ s/       route handlers: no locale, never rewritten
  components/
    brand/                    logo mark and wordmark
    layout/                   app shell, sidebar, drawer, theme, locale
    motion/                   Reveal / FadeIn wrappers
    ui/                       shadcn vendor code — never edit
  hooks/                      cross-feature client hooks
  i18n/                       locale config, cookie read, request config
  messages/                   en.json, bn.json
  modules/
    <feature>/
      actions/                "use server" entry points
      components/             feature UI
      domain/                 pure logic — no React, no next-intl, no I/O
      presenters/             server-only: domain data + translations → view data
      repository/             the only place Prisma or Supabase may be imported
      tests/                  bun tests
      types/                  shared types and literal unions
      validation/             Zod schemas
```

### Layer rules

- **`domain/` must stay framework-free.** If a file needs `getTranslations`, it
  is a presenter, not domain.
- **`domain/` stores icons and accents as string keys.** The UI resolves them
  (`tool-icon.tsx`, `tool-accent.ts`). Never put a React component in a domain
  module.
- **Only `repository/` may import Prisma or Supabase.** See
  [`server-and-data.md`](server-and-data.md).
- **No `console.*` in feature code.** Use `logEvent` from
  `src/modules/observability/domain/logger.ts` — see
  [`coding-standards.md`](coding-standards.md#logging).
- **Do not add to `lib/`.** It holds `cn` and the Prisma/Supabase clients only.
- **Every free-text field carries a ceiling and shows it.** Pick `cap` or `warn`
  by what a silent cut would destroy — see
  [`patterns/input-limits.md`](patterns/input-limits.md).

### Categories are a literal union

`TOOL_CATEGORIES` is a literal union, and the sidebar groups its list under one
collapsible row per category, its tools hung off a connector line beneath it.
**Recent** and **Studio** are groups in the same tree. One group is open at a
time: the one holding the current page, or Recent on a page no group holds. A
search drops the tree for flat ranked lists. A new
category needs the union widened, `categories.<id>.name` / `.description` in
both locales, **and** an icon in `tools/components/category-icon.ts`, or the
rail renders a row with no words or no glyph in it.

Categories are named for what a visitor wants done ("Images & PDF", "Device
Tests"), not for the operation a developer would call it ("Encoding",
"Formatting") — a visitor who does not know the jargon cannot guess which
heading hides their tool. Developer-only utilities share one "Developer" group.

A tool's breadcrumb is read from its catalog category by `ToolPageHeader`, so
moving a tool between categories is a one-line catalog edit.

The **Recent** group lists the last tools this browser
visited (`toolforge.recent-tools` in `localStorage`, ids only, via
`preferences/domain/recent-tools.ts`); `ShellFrame` records a visit on every
route change, and each row's × drops it until the next visit. In the search box, Enter opens the first result and the arrow
keys walk the rail's links.

---

## The shared layer: `src/modules/tools/`

`tools` is the catalog module and also the home of everything more than one tool
needs. Its current contents:

| Concern                                 | Files                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Catalog, search, clipboard, file saving | `domain/tool-catalog.ts`, `domain/clipboard.ts`, `components/related-tools.tsx`, `components/tool-icon.tsx`, `domain/tool-accent.ts`                                                                                                                                                                                                                                                                                                                                                                                                                |
| Tool page header                        | `components/tool-page-header.tsx` (breadcrumb, title, subtitle, badges, and the "Improve" menu — every page under `/tools` renders it), `components/tool-page-header-skeleton.tsx` for `loading.tsx`, `components/tool-source-menu.tsx` + `domain/tool-source.ts` (the "Report a problem" issue link and the "Edit on GitHub" module link; a module not named after its id goes in `MODULE_DIRECTORY_OVERRIDES`) |
| Time zones and calendars                | `domain/zone.ts`, `domain/time-zones.ts`, `domain/time-zone-list.ts`, `domain/calendar.ts`, `domain/local-datetime.ts`, `components/zone-picker.tsx`, `components/date-time-picker.tsx`                                                                                                                                                                                                                                                                                                                                                             |
| Randomness                              | `domain/random.ts` (injectable source)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Images                                  | `domain/image-codec.ts`, `domain/pixels.ts`, `domain/archive.ts`, `domain/base64.ts`, `domain/hex.ts`, `domain/filenames.ts`; the ICO container and the favicon pack (members, manifest with optional colours and maskable pair, `<head>` snippet) are `domain/ico.ts` + `domain/favicon.ts`; a swatch-plus-hex colour input is `components/color-field.tsx`; creating, PNG-encoding (`toPngBlob`) and releasing a canvas is `domain/canvas.ts`; painting `ImageData` into a canvas is `components/pixel-canvas.tsx`, a smaller copy of a picture for a preview or thumbnail grid is `domain/downscale.ts`, and the box blur the Image Filters' Blur and Blur & Redact both stand on is `domain/box-blur.ts`; intake is `components/image-dropzone.tsx` (a `compact` row once a batch has files) + `components/image-source-controls.tsx`; a batch queue's heading and per-source facts (`W × H px · size · type`) are `components/image-queue.tsx` over `domain/image-element.ts` and `domain/image-file.ts`; the standing notes under a workbench (the rights an edit needs, what a run strips) are titled callouts in `components/tool-notes.tsx` |
| Code display                            | `domain/highlight.ts` (shell, JavaScript, JSON, GraphQL, TOON, hex, LaTeX, HTML), `components/code-editor.tsx` (optional line numbers), `components/code-block.tsx`; read-only JSON with folding, line numbers, search and full screen is `domain/json-outline.ts` + `domain/line-search.ts` + `components/json-viewer.tsx`; dense icon toolbars use `components/toolbar-icon-button.tsx`                                                                                                                                                                                                                      |
| Shell commands                          | `domain/shell-tokenize.ts` (bash, cmd and PowerShell; commands split at line breaks; each word keeps how it was quoted), `domain/shell-quote.ts` (one argument quoted per dialect) |
| Maths rendering                         | `domain/math.ts` — KaTeX to HTML-plus-MathML for the eye and the screen reader, or to a bare `<math>` element for a document, both with typed failures and `trust` off                                                                                                                                                                                                                                                                                                                                                                              |
| JSON reading and writing                | `domain/json-parser.ts`, `domain/json-serialize.ts` over `types/json-tree.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Network                                 | `domain/ip.ts`, `domain/host-syntax.ts`, `repository/address-guard.ts` (classify, and resolve-then-guard over DoH), `domain/public-url.ts` + `repository/remote-image.ts` (a guarded picture fetch with an optional byte ceiling and user agent), `domain/html-entities.ts` (decoding a stranger's markup), `components/scan-radar.tsx`                                                                                                                                                                                                                                                                                                                                                                                                     |
| Asking a resolver or a registry         | `domain/dns.ts` (DoH answers, Cymru's pipe fields), `domain/rdap.ts` (the jCard reader), `domain/reverse-names.ts`, `domain/network-constants.ts`, `domain/countries.ts` (centroids, flags and localised names), `repository/doh.ts`, `repository/rdap.ts`, `repository/host-address.ts` (`describeAddress`, and `describeRouting` for the DNS half without RDAP), `validation/network.ts`, `types/network.ts`, `components/use-country-name.ts`                                                                                                                                                                                              |
| Account-free identity and metering      | `domain/browser-secret.ts`, `domain/recovery-key.ts`, `domain/secret-cookie.ts`, `domain/server-key.ts`, `domain/rate-window.ts`, `repository/rate-counter.ts`                                                                                                                                                                                                                                                                                                                                                                                      |
| The hosted document                     | `domain/json-document.ts`, `domain/record-id.ts`, `domain/document-limits.ts`, `domain/document-usage.ts`, `domain/document-format.ts`, `domain/server-name.ts`, `types/json-document.ts`, `components/json-document-editor.tsx`, `components/document-usage-bar.tsx`, `components/server-base-url.tsx`                                                                                                                                                                                                                                             |
| Public services on subdomains           | `domain/service-hosts.ts` — which host a service answers on, the proxy's rewrite onto its path route, and the address a page shows. Path routes are permanent; subdomains are additive.                                                                                                                                                                                                                                                                                                                                                             |
| Input ceilings                          | `domain/input-limit.ts`, `components/input-limit-meter.tsx`, `domain/payload-size.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Numbers too big to punctuate            | `domain/magnitude.ts`, `components/use-readable-number.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Bangla digits, read and written         | `domain/bangla-digits.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Bringing a result into view             | `components/use-result-scroll.ts` — `useResultScroll` after a press (its in-view rule is `domain/result-visibility.ts`); `useFitIntoView` to frame a whole interactive surface (an arena, a typing stage) when a mode opens or a timed run starts                                                                                                                                                                                                                                                                                                                                                                       |
| Mode switches                           | `components/segmented-control.tsx` (a radio group as one pill with a sliding indicator), `components/mode-switch-skeleton.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Personal bests                          | `domain/personal-best.ts` + `components/use-personal-best.ts` — a best per drill and settings, kept in this browser                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Device class                            | `domain/device.ts` (`isPhone`, `hiddenOnPhone`) + `hooks/use-is-phone.ts`; a catalogue entry with `desktopOnly` is left out of the sidebar on a phone                                                                                                                                                                                                                                                                                                                                                                                                               |
| Full screen                             | `components/use-fullscreen-enabled.ts` — whether the page may go full screen (`false` on iPhone Safari and in a denied iframe; `true` on the server, so a desktop never flashes the notice). Used by the screen tester and the Morse lamp                                                                                                                                                                                                                                                                                                                           |
| Cameras and microphones                 | `domain/media-failure.ts` (the named `getUserMedia` refusals, secure context first), `domain/media-devices.ts` (the device list without the pre-permission placeholder, an `exact` pick), `components/use-media-stream.ts` (start, stop, superseded requests and `ended`, released on every path), `components/media-device-picker.tsx`, `components/media-failure-notice.tsx` — all keyed by `"video" \| "audio"`, over the `mediaDevices` message namespace; each measured fact is a `components/reading-tile.tsx` `<dt>`/`<dd>` pair. Used by the webcam and microphone testers; see [`case-studies/webcam-tester.md`](case-studies/webcam-tester.md) |
| Cipher payloads and RSA keys            | `domain/payload-codec.ts` (UTF-8 / hex / base64, both directions), `domain/pem.ts` (RFC 7468 blocks), `domain/rsa-der.ts` (PKCS#1 ↔ SPKI / PKCS#8, both ways)                                                                                                                                                                                                                                                                                                                                                                                       |
| Reading documents                       | `domain/file-signature.ts` (extension, ZIP, OLE2 and PDF signatures), `domain/xml-package.ts` (a ZIP of XML parts: unzip, parse, walk), `tests/office-fixtures.ts` (Open XML packages built byte by byte)                                                                                                                                                                                                                                                                                                                                           |

### Modules that carry design notes

The authoritative list of modules is the `src/modules/` directory. These are the
ones whose design is documented, and what each one is:

| Module                                                    | What it is                                                                                                                                     | Document                                                                                                       |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `tools`                                                   | The shared layer above, plus the catalog                                                                                                       | this file                                                                                                      |
| `short-links`                                             | Every re-pointable link on the site                                                                                                            | [`case-studies/short-links.md`](case-studies/short-links.md)                                                   |
| `image-compressor`                                        | A batch queue and a smallest-of-four search                                                                                                    | [`case-studies/image-codecs.md`](case-studies/image-codecs.md)                                                 |
| `image-converter`                                         | A named target per batch, plus the ICO container and the favicon pack                                                                          | [`case-studies/image-codecs.md`](case-studies/image-codecs.md)                                                 |
| `blur-placeholder`                                        | The BlurHash codec and the `blurDataURL` it writes                                                                                             | [`case-studies/blurhash.md`](case-studies/blurhash.md)                                                         |
| `curl`                                                    | The request model and the four writers around it; the shell tokenizer it started is in `tools/`                                                 | [`case-studies/curl.md`](case-studies/curl.md)                                                                 |
| `docker-compose`                                          | One container spec between `docker run` and compose, with `$` translated by how it was quoted                                                  | [`case-studies/docker-compose.md`](case-studies/docker-compose.md)                                             |
| `domain-inspector`                                        | The address guard, the DoH transport and the signature table                                                                                   | [`case-studies/domain-inspector.md`](case-studies/domain-inspector.md)                                         |
| `bson`                                                    | Three readers and three writers over one plain value                                                                                           | [`case-studies/bson.md`](case-studies/bson.md)                                                                 |
| `port-scanner`                                            | A TCP connect scan behind a quota that fails closed                                                                                            | [`case-studies/port-scanner.md`](case-studies/port-scanner.md)                                                 |
| `ip-globe`                                                | One parser for three traceroute dialects, over country-centroid geolocation from the registry                                                  | [`case-studies/ip-globe.md`](case-studies/ip-globe.md)                                                         |
| `mock-server`                                             | A node canvas over a stored graph                                                                                                              | [`case-studies/mock-server.md`](case-studies/mock-server.md), [`mock-server-studio.md`](mock-server-studio.md) |
| `json-server`                                             | A hosted `json-server`: one pure engine cross-checked against the real package, behind a two-tier size ceiling                                 | [`case-studies/json-server.md`](case-studies/json-server.md)                                                   |
| `graphql-server`                                          | The same document served as GraphQL: a schema derived from the data on every request, executed by `graphql-js` behind a three-part query guard | [`case-studies/graphql-server.md`](case-studies/graphql-server.md)                                             |
| `url-parser`                                              | Two editors over one value                                                                                                                     | [`patterns/derived-state-editors.md`](patterns/derived-state-editors.md)                                       |
| `diff`                                                    | A unified patch nothing else has to reject                                                                                                     | [`case-studies/diff.md`](case-studies/diff.md)                                                                 |
| `qr`                                                      | A hand-written QR encoder                                                                                                                      | [`case-studies/qr.md`](case-studies/qr.md)                                                                     |
| `watermark-remover`                                       | Two tabs, two promises: a metered worker, and a WebCodecs pipeline                                                                             | [`case-studies/watermark-remover.md`](case-studies/watermark-remover.md)                                       |
| `text-to-speech`                                          | A streamed relay to an undocumented speech service, and eight document readers that never upload                                               | [`case-studies/text-to-speech.md`](case-studies/text-to-speech.md)                                             |
| `uuid`, `overview`, `preferences`, `seo`, `observability` | Platform modules with no special design notes                                                                                                  | —                                                                                                              |

---

## When to lift something into the shared layer

```
Before adding an abstraction:

1. Search src/modules/tools/ and the other modules for it.
   → Found it?               Use it.
2. Does exactly one feature need it?
   → Yes.                    Keep it local. Do not generalise yet.
3. Does a second feature now need it?
   → Yes.                    Lift it to tools/ — whole, in the same change.
4. Would lifting it need three or more injected parameters to work?
   → Yes.                    Leave the duplication. The abstraction costs more.
```

Rule 3 is the one that matters, and it is worded as "the moment a second tool
needs it" for a reason: the seam is almost never obvious in advance, and waiting
for a third caller means the second one has already grown its own copy with its
own opinions.

Rule 4 is the brake. There is a worked example of both, below.

### Worked example one: the three image tools

Everything the image tools share — decoding, the four tuned encoder profiles,
Lanczos3 resizing, alpha flattening, the ZIP writer, filename cleaning, and the
bytes-to-base64 loop a `data:` URI needs — lives in `tools/domain/`. What stays
in each module is the part that differs: the compressor searches for the
smallest result, the converter writes the target you named, the placeholder
generator throws away everything but the low frequencies.

`tools/domain/base64.ts` shows where the seam goes. The Base64 tool still owns
everything about _reading_ what a person pasted — the alphabets it names, the
whitespace it tolerates, the positions it reports. What moved is the encoder
alone, because a data URI needs the same sextets and none of the options.

### Worked example two: the three studios, which moved twice

The Mock Server, JSON Server and GraphQL Server studios are the second worked
example, and the seam is instructive because almost none of it was obvious in
advance, and because it moved **twice**.

**The JSON Server Studio's arrival** lifted everything about _owning something
without an account_ — the browser secret, the printable recovery key, the cookie
that holds a capped list of them, the public server key with its reserved-name
list, and the fixed-window throughput counter every public path meters on.

**The GraphQL Server Studio's arrival** lifted the layer underneath that: the
_document_. `tools/domain/json-document.ts`, `record-id.ts`,
`document-limits.ts`, `document-usage.ts`, `document-format.ts` and
`server-name.ts`, with `tools/types/json-document.ts` as their vocabulary — plus
the three components every studio renders them through
(`json-document-editor.tsx`, `document-usage-bar.tsx`, `server-base-url.tsx`)
and the `hostedServer` message namespace they read. That lift is what makes the
strongest promise either studio makes true: **one `db.json` behaves identically
in both.** Same ids, same coercion, same collection rules, same ceilings, same
sort order. Two copies of `readDocument` would have made that a coincidence
maintained by hand.

What stayed in each module is the part that differs, and only that: the mock
studio's graph, the REST studio's route table and query string, the GraphQL
studio's schema derivation. The JSON Formatter's reader and writer moved on the
same principle a release earlier than they were needed here, and for the same
reason the Base64 encoder did — the _reading_ of what a person pasted is shared,
the tool's own options are not.

### What deliberately did not move

Two things stayed duplicated, and the line between them is the useful part.

Each studio's launcher and workbench are near-identical React and are still two
files each: unifying them would mean injecting two Server Actions, two result
types, a message namespace, a card and a route — six parameters to save a
layout, which is where an abstraction costs more than the duplication it
removes.

And each keeps its own cookie name and its own `usageFull` sentence, because a
visitor at capacity in one studio must not be refused in the other, and "writes
are refused" without naming _which_ operations stopped is a sentence with no
action in it.
