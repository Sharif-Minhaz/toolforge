# Tool Notes

What each tool does in detail, and why some of them work the way they do. Look a tool up here;
there is no need to read it through.

**Where newer knowledge goes:** a tool with a file in [`case-studies/`](case-studies/) is
documented there, and that file wins if the two disagree. Do not extend a note here: start a case
study and move the note into it. The short list of tools is in the
[README](../README.md#tools).

## Developer

### UUID Generator

`/tools/uuid`

v1, v4 and v7 identifiers in bulk, with every export format

### Base64 Encoder / Decoder

`/tools/base64`

Text and files, standard or URL-safe, data URIs, per-line mode, 19 character sets

### URL Encoder / Decoder

`/tools/url`

Percent-encoding across component, path and query profiles, with double-encoding detection

### URL Parser

`/tools/url-parser`

Splits a link into protocol, credentials, host, port, path, query, fragment and origin, and edits its query parameters in place

### cURL ↔ Fetch Converter

`/tools/curl`

Turns a cURL command into working `fetch`, axios or `node:https` and back again — headers, query, cookies, credentials, every body form, redirects, timeouts and TLS flags — reading bash, Windows cmd and PowerShell, and naming every flag that could not carry across

The **cURL ↔ Fetch Converter** is browser-only and needs no environment variable. It never rewrites
one syntax into the other: a command is read into a plain description of the request
(`src/modules/curl/types`), and that description is written back out as `fetch`, axios or
`node:https`. Both directions meet at the same model, so neither can develop its own opinion about
what `-L` means, and the Request tab shows the very object the output was written from.

Both boxes are syntax-highlighted, the input included — a `<pre>` of coloured
tokens painted behind a transparent textarea, so it stays a real textarea with real
undo, IME and screen-reader behaviour. The highlighter
(`src/modules/tools/domain/highlight.ts`, shared with the BSON converter) is its own
tokenizer rather than the one that reads the command, because the parser discards quotes
and resolves escapes while the highlighter has to hand back every character it was given;
that is the invariant its tests hold every language to. Code sits on its own `--syntax-*` palette rather than the brand hues,
which are tuned for chips and fall below 4.5:1 as 13px text on a light card.

Two things make it more than a regular-expression swap. The first is that "Copy as cURL" is three
different languages — a JSON body arrives with its quotes escaped one way from bash, another from
cmd, and another from PowerShell — so the dialect is detected before anything is tokenised, and the
POSIX quoting it writes is verified against `/bin/sh`, `bash` and the tool's own reader rather than
against itself. The second is that curl is a superset of all three targets: a converter that
silently drops `--insecure`, `--max-redirs` or `--cert` hands back a snippet that looks right and
behaves differently the first time it meets a self-signed certificate, so everything with no
equivalent is listed under the output instead.

### Docker Run ↔ Compose

`/tools/docker-compose`

Turns one or several `docker run` commands into a `compose.yaml` and a compose file back into commands — ports, volumes and `--mount`, environment, networks, healthchecks, limits, ulimits and logging — reading bash, cmd and PowerShell, translating `$` for compose's interpolation by how it was quoted, and naming every flag or key with no equivalent on the other side

### BSON / TOON Converter

`/tools/bson`

Converts between BSON, JSON and TOON in any of the six directions, through one shared value rather than six translators. Canonical Extended JSON returns the exact bytes MongoDB stored — ObjectId, Decimal128, int64, dates and binary included — and the tool proves it per document rather than claiming it; TOON's tabular form collapses a uniform array for an LLM prompt. Reads BSON as hex, base64 or an opened `.bson` file

The **BSON / TOON Converter** is browser-only and is the one place this repository takes a
format on trust rather than reimplementing it. Both codecs are the formats' own reference
implementations — MongoDB's `bson` and `@toon-format/toon`, each zero-dependency — because a
hand-rolled Decimal128 or a re-reading of the TOON specification would produce output that only this
site can read, which is the opposite of what a converter is for. What the repository does own is the
thing worth owning: the six conversions all pass through one plain value
(`src/modules/bson/domain/convert.ts`), so BSON → TOON cannot develop its own opinion about what a
date is, and the fidelity claim is tested rather than asserted — a document carrying every BSON type
is read as canonical Extended JSON, written back, and compared byte for byte, once for the whole
document and once per type so a failure names which one. Relaxed Extended JSON cannot make that
promise, so instead of a standing warning the tool runs the same round trip on _your_ document and
says only when it actually cost something.

### JSON Formatter

`/tools/json`

Beautify, minify, validate and sort keys — large payloads run in a worker; the output searches as you type and opens full screen

### Markdown Preview

`/tools/markdown`

GFM live preview with Mermaid diagrams and KaTeX maths

### HTML to Markdown

`/tools/html-markdown`

HTML to Markdown and back, with GFM tables and control over how the Markdown is written

### SQL Formatter

`/tools/sql-formatter`

Reformats SQL in 20 dialects through [`sql-formatter`](https://github.com/sql-formatter-org/sql-formatter) — keyword case, indentation and blank lines between statements — and locates a parse failure by line and column. Bounded at 64 KiB and 32 nested brackets, because the parser's cost grows with the square of nesting

### Color Converter

`/tools/color`

HEX, RGB, HSL, HSV, CMYK and OKLCH, WCAG contrast, 50–950 scales, Tailwind and CSS palettes

### Timestamp Converter

`/tools/timestamp`

Unix epochs, ISO 8601, RFC 2822, UUIDs and ObjectIds, read in your zone and any you pin

### Cron Parser

`/tools/cron`

Explains a crontab or Quartz line column by column and lists its next runs in any zone

### Hex Editor

`/tools/hex-editor`

Open a file and read or edit it byte by byte — sixteen bytes to a row with hex beside ASCII, a virtualised grid that holds files past half a gigabyte without putting a row it is not showing in the DOM, nibble-by-nibble editing with undo, a data inspector that reads nineteen types at the caret with a byte-order selector, a find bar above the grid that searches by text or by hex and steps through the matches it highlights, Go To offset, a data inspector that closes when the grid needs the width, and a full-screen mode — saving back over the original file where the browser allows it and downloading an edited copy where it does not

### Mock Server Studio

`/mock`

Build mock REST APIs on a node canvas and call them from a real URL. Responses are composed in a tree editor — fixed values, request fields, 51 fake-data providers, UUIDs, timestamps, templates and weighted choices — never by hand-writing JSON. Auth, condition, switch, delay, weighted-branch, variable and log nodes make an endpoint answer differently per request; a seed makes it answer identically twice. Imports **OpenAPI or a Postman collection** — the format is read off the document rather than chosen, a specification's response comes from its schema and a collection's from whatever response was saved beside the request — and exports either way: a **JSON bundle** carrying every route and its whole graph — no ids, no timestamps, so two exports of unchanged work are byte-identical and the file is worth committing — or **OpenAPI 3.1** for other tools, which cannot carry generated data and so exports one example per field. Workspaces need no account — a secret in an HttpOnly cookie proves ownership and a printable recovery key moves one to another browser. Routes support `:name` parameters and a trailing `*`, are ranked by specificity so `/users/me` beats `/users/:id`, and answer **405 with an `Allow` header** where the path exists under another method. Request bodies are read as JSON, form-encoded or multipart — an uploaded file becomes `{ filename, contentType, size }` so a flow can branch on its type or size, and the file itself is never stored. **`QUERY` is supported** (RFC 10008: safe, idempotent, and carrying a body), served from the proxy because Next.js route handlers cannot export it. A server can be paused, which answers **503** on every route under it — "this exists and is not answering", not "your address is wrong" — without deleting an endpoint, a log or a variable. Endpoints answer at `/m/<key>/…` — **private by default**, so only calls carrying the server's access token in `X-ToolForge-Key` are answered and the header is stripped before a flow sees it — keep working after you close the tab, and are rate-limited to 120 requests a minute per calling address and 1200 per server — a refusal is a `429` carrying `Retry-After` and `X-RateLimit-*`, and every answer carries the remaining budget so a runaway caller is visible before it is blocked

### JSON Server

`/json`

A hosted `json-server`. Paste or upload a `db.json` and every route is derived from it — `GET/POST` on a collection, `GET/PUT/PATCH/DELETE` on a record, `GET/PUT/PATCH` on a singular object — with the query language intact: `field:operator=value` conditions (`eq ne lt lte gt gte in contains startsWith endsWith`, dotted paths, and v0.17's `field_gt` spelling), `_sort` on several keys, `_page`/`_per_page` with the paginated envelope, `_embed` in both directions, `_where` for nested `or` groups, and `_dependent` on delete. Verified against the real `json-server` package rather than against itself: 74 request/response pairs compared engine to engine, which is what caught the `localeCompare` sort order, the `_per_page=0` clamp, embedding running before filtering, and foreign keys being nulled on delete. Ids are strings and generated when absent, exactly as v1 does. A document may be **900 KB** on upload and grows to a **1 MB** ceiling, at which `POST`, `PUT` and `PATCH` answer 507 while `GET` and `DELETE` keep working — so a full server is always recoverable by deleting records, and the usage bar warns from 80% rather than locking without notice. Writes take a row lock, so two concurrent `POST`s cannot lose one. A path that exists under another method answers **405 with an `Allow` header**, not 404. Servers need no account — a secret in an HttpOnly cookie proves ownership and a printable recovery key brings one back in any browser — and answer at `/j/<key>/…` — **private by default**, so only calls carrying the server's access token in `X-ToolForge-Key` are answered (rotatable from the studio, stored as a digest; servers made before the change stayed open) — rate-limited to 120 requests a minute per calling address and 1200 per server

### GraphQL Server

`/graphql`

A hosted GraphQL API derived from a `db.json`. Every collection becomes a type with a list field, a by-id field, a counted page envelope and four mutations; every lone object becomes a type you can read and replace; every foreign key becomes a relation published in **both** directions, so `Post.comments` and `Comment.post` both exist and cost one round trip. Filters are typed input objects rather than a convention — `views: { gt: 100 }`, `title: { contains: "draft" }`, with `AND`/`OR`/`NOT` nesting — so an IDE completes them and `graphql-codegen` types them. Field types are inferred from **every** record, not a sample: a whole number inside GraphQL's 32-bit `Int` is `Int`, anything larger is `Float`, and a key that is a string in one record and a number in another is the `JSON` scalar rather than the wider of the two. Execution is `graphql-js`, the reference implementation, so Apollo, urql, GraphiQL and `apollo client:download-schema` all work; introspection stays on and the studio offers `schema.graphql` and the introspection JSON as downloads. Because GraphQL moves a request's cost from the route table to the caller's query — and the derived relations are cyclic by construction — three bounds run **before any resolver**: query depth, an estimated node count multiplied down the tree from each field's page size, and a root-field count that catches alias amplification. Both numbers come back on every response as `x-graphql-cost` and `x-graphql-depth`. Mutations are refused over `GET`, which the GraphQL-over-HTTP specification reserves for safe requests. The document's ceilings, ids, sort order and collection rules are **identical** to the JSON Server Studio's, so one `db.json` can be pasted into both and behaves the same. Servers need no account — a secret in an HttpOnly cookie proves ownership and a printable recovery key brings one back in any browser — and answer at `/g/<key>` — **private by default** behind an access token in `X-ToolForge-Key`, with the studio's own Run button admitted by its cookie — rate-limited to 60 requests a minute per calling address and 600 per server

## Passwords & Security

### JWT Encoder / Decoder

`/tools/jwt`

Inspect claims, verify a signature, or sign a fresh token (HMAC, RSA, ECDSA)

### Hash Generator / Verifier

`/tools/hash`

SHA family, MD5, bcrypt and Argon2, plus constant-time comparison

### AES Encryption / Decryption

`/tools/aes`

AES-128/192/256 in CBC, GCM or CTR through the browser's own Web Crypto, over typed text or an opened file, with GCM's authentication tag selectable at any of the seven widths the specification lists. Derives the key from a passphrase with PBKDF2-HMAC-SHA256, or takes raw key bytes as hex or base64, and shows the salt, the IV and the iteration count that produced the result, so the same bytes can be reproduced in any language. Decrypted output can be saved as bytes, which closes the loop for a file. Cross-verified against the NIST SP 800-38A and GCM specification vectors

### RSA Key Generator

`/tools/rsa`

Generates an RSA key pair with the browser's own Web Crypto, at 1024, 2048, 3072 or 4096 bits, for RSASSA-PKCS1-v1_5, RSA-PSS or RSA-OAEP with SHA-256, SHA-384 or SHA-512. Writes it into a PKCS#8 or PKCS#1 container, rendered as PEM, base64 DER or JWK — and the two format pickers rewrite the same key rather than minting a second one. Public exponent is yours to set. Both halves download together as a ZIP, the SPKI SHA-256 fingerprint is on screen for checking against OpenSSL, and the PKCS#1 unwrapper is cross-verified byte for byte against node:crypto. The private key never leaves the tab

### RSA Encrypt / Decrypt

`/tools/rsa-encrypt`

Encrypts a short payload against an RSA public key and decrypts it with the private half, through the browser's own Web Crypto. Takes the key as PEM under any of its four RSA headers, as base64 DER, or as a JWK — PKCS#1 blocks included, which Web Crypto cannot import until they are wrapped back into a container it reads. OAEP with SHA-256, SHA-384 or SHA-512, and the message size RSA will actually accept is computed from the key and shown before it is hit rather than only in the refusal. Cross-verified in both directions against node:crypto

### Password Generator

`/tools/password`

Random passwords, wordlist passphrases and PINs, with exact entropy and a crack-time estimate against an attacker you pick

### Secret Key Generator

`/tools/secret`

Draws 8–512 bytes from the Web Crypto API and spells them as base64url, base64, hex or RFC 4648 base32, padded or not, bare or as a `.env` or `export` line. Entropy is exact rather than estimated — eight bits a byte — and the byte count is the only control that redraws, so switching encoding respells the same key instead of minting a new one. Names the algorithms that key size is the specified length for, and prints the equivalent `openssl rand` pipeline for the current settings, including the newline strip that most copies of that command omit above 48 bytes. All four encoders are cross-verified against GNU coreutils and Node's `Buffer`

## Calculators

### Chmod Calculator

`/tools/chmod`

One Unix file mode in three synced views — a read/write/execute grid for owner, group and others with setuid, setgid and sticky, an octal field (`755`, `0755`, `4755`) and an `ls -l` field (`rwxr-xr-x`, `drwxr-sr-x.`, `s`/`S`, `t`/`T`) — copied as octal, symbolic, the `u=rwx,g=rx,o=rx` assignment or a `chmod` command. Presets for 644, 755, 600, 700, 775 and 777, with a caution whenever others can write. Absolute modes only: relative expressions (`u+x`) and umask are left out. All 4,096 modes are cross-verified against GNU `chmod` and `stat`

### Number to Words

`/tools/number-to-words`

Spells a number out in English and Bangla at once — `1250500.75` is `twelve lakh fifty thousand five hundred point seven five` and `বারো লক্ষ পঞ্চাশ হাজার পাঁচ শত দশমিক সাত পাঁচ`. As an amount it writes the way a cheque does, in taka, rupees, dollars, euros or pounds, with the minor unit and `only` / `মাত্র`, and refuses a third decimal rather than rounding it. English counts in millions through duotrigintillion (exactly 10¹⁰⁰ is `one googol`) or on the South Asian ladder; Bangla always climbs হাজার, লক্ষ, কোটি, আরব, খরব, নীল, পদ্ম, শঙ্খ and nests শঙ্খ beyond that. Reads Western or Bangla digits with grouping commas, up to 102 digits, with BigInt throughout. The Bangla table was checked against `to-words`

### Land Measurement

`/tools/land-measurement`

Converts an area between every Bangladeshi and international unit at once — বিঘা, কাঠা, ছটাক, কানি, গণ্ডা, কড়া, ক্রান্তি, তিল, শতাংশ, অযুতাংশ, বর্গহাত, acre, hectare, km², m², sq ft and sq yd — on the government standard (কাঠা 720 sq ft, গণ্ডা 864 sq ft) or a district বিঘা or কানি from Banglapedia's tables, with the size every figure assumes printed beside it. The plot is drawn to scale beside the largest everyday thing it is at least as big as — a single bed, a parking space, a badminton or tennis court, a futsal court — or laid out on 105 × 68 m football pitches once it is the size of one.

### Age & Bangla Date

`/tools/age-calculator`

An age on a job circular's cut-off date in completed years, months and days, checked against a minimum and maximum age with the edge date of birth named for each — a maximum of 30 passes up to and including the 30th birthday — plus an optional relaxation date (the 2020 COVID-19 notices' 25 March 2020) on which the maximum alone may be met. Every date is named in Bangladesh's Bangla calendar (বঙ্গাব্দ) under the revision in force on it — Bangla Academy's 2019 rule from 1426 BS, the 1987 rule before — and in the tabular Hijri calendar with a ±2-day moon-sighting adjustment; a second mode converts any day between the three. The days lived are also re-read as published adult daily averages — heartbeats, blood pumped, breaths, oxygen used, CO₂ breathed out, hairs shed (a range, as its source gives it), and one hair's and one fingernail's growth — each rate sourced in `domain/body-stats.ts`. "Today" is Dhaka's date, read once on the server. Month-end and leap-day births follow `java.time.Period`, checked against Java's own output; the Hijri arithmetic is checked against ICU's `islamic-civil` for every day from 1950 to 2060

### Zakat Calculator

`/tools/zakat-calculator`

Today's nisab leads the page in large type — the silver nisab, at the market price of pure silver, with the gold nisab beside it. Zakat on cash, bank and mobile wallets, gold and silver pieces (weighed in grams or vori · ana · rati, at 22/21/18 karat or traditional সনাতনী, worn or kept), DPS, FDR, Sanchayapatra and bonds, the voluntary part of a provident fund, shares, crypto, business stock, partnership shares, amanah and refundable deposits, less the debts the chosen rule deducts — including unpaid mahr and zakat left unpaid from earlier years. The fields and defaults follow As-Sunnah Foundation's calculator (advised by IFA Consultancy). Every opinion that changes the figure is a named control — nisab weights (87.48 / 612.36 g or 85 / 595 g), the Hanafi one-metal-alone weight test (7.5 or 52.5 vori) or the silver or gold nisab, full-weight or pure-content karat, worn jewellery zakatable or exempt, lunar 2.5% or solar 2.5 × 365 / 354 % or 2.6%, three debt rules, a minor's wealth — preset to the Hanafi or majority view, and the same holdings are shown under the other views beside the answer. Prices are live spot from gold-api.com (falling back to currency-api's daily fix), exchange rates from Frankfurter, and BAJUS's 22/21/18 karat and traditional prices read off its notice page — pieces at sale value (less a jeweller's deduction, 17% by default) or retail, the nisab always at market, its silver at the Bangladesh price of 99.9% silver read off silverkinen.com — or the reader's own; each is cached per deployment and dated on the page. Every step is exact fractions in `bigint`, rounded once, up, to the smallest coin. Interest is taken out and reported to give away, an advance already paid comes off, zakat is also given in grams of pure gold, and the Hijri anniversary yields the next five due dates as an `.ics` with a reminder a week before each. Downloads a plain-text report

## Images & PDF

### Document to PDF

`/tools/pdf-converter`

Turns Word (.docx), PowerPoint (.pptx), Excel (.xlsx), plain text (.txt), HTML, Markdown and MDX into a PDF with real, selectable text rather than a picture of the page, and puts a picture (PNG, JPEG, WebP, AVIF, GIF, BMP, SVG) on a page of its own, with PNG and JPEG stored unchanged. A deck keeps its own page size and every shape its position; a workbook keeps its merges, dates and percentages; a Word document keeps its headings, lists, tables and pictures. Page size, orientation, margins, body size, page numbers, link addresses, speaker notes and header repetition are all controls, and the ones a given format cannot use are disabled with a reason rather than hidden. Ships fonts for Latin, Greek, Cyrillic and Bengali, chosen per run of characters rather than per paragraph, and names any script it has no font for above the button. Plain text is read literally — no Markdown parsing, line breaks kept. Everything runs in the tab

### Protect PDF

`/tools/protect-pdf`

Password-protects a PDF with AES-256 or AES-128, by QPDF compiled to WebAssembly, in the tab — neither the file nor the password is sent anywhere. Opens an already-protected file with its current password (user or owner) and replaces the protection; optionally restricts printing, copying, editing, annotating, form-filling and page assembly behind an owner password that is chosen for you and shown once if left blank. Passwords are carried to QPDF as JSON, so `-dash` and `@at` survive, and refused where the format would make a file nothing can open: over 127 bytes for AES-256, over 32 characters or any non-ASCII character for AES-128. Every file is re-opened with its password before it is saved, written again if it does not open, and never handed over if it still does not. Not exposed over MCP, because that would carry the document and the password through a model

### Image Compressor

`/tools/image-compressor`

Batch-compresses images with MozJPEG, libwebp, libaom and OxiPNG, converts between JPEG, WebP, AVIF and PNG or picks whichever comes out smallest, caps the longest edge with a Lanczos3 downscale, and packs the results into one ZIP

The **Image Compressor**, the **Image Converter**, the **Image Resizer & Cropper**, the **Image Filters**, the **Color Extractor**, the **Image Splitter**, the **Image Combiner** and **Blur & Redact** do all of their
work in the tab, with one exception each — the shared "paste a picture's address" field, which is the
only thing on any of them that reaches the network. They
share one codec layer (`src/modules/tools/domain/image-codec.ts`) whose four encoders — MozJPEG,
libwebp, libaom and OxiPNG — are WebAssembly modules from the [jSquash](https://github.com/jamsinclair/jSquash)
packaging of the Squoosh codecs, loaded on demand and run in the tab, so a picture and its EXIF
location never reach a server. None of them needs an environment variable or a database row for
anything a reader picks, drops or pastes; `IMAGE_IMPORT_IP_SALT` and `DATABASE_URL` are read only by
the URL importer, and with either blank that one field is hidden rather than left unmetered.

They answer different questions, which is why they are three tools. The resizer's job is the shape
and the size of one picture rather than the weight of a batch: its crop is a row-by-row copy of the
rectangle you dragged, so asking for the crop's own size and saving as PNG returns those pixels
unchanged, and its `pHYs` and JFIF density writers (`src/modules/image-resizer/domain/density.ts`)
are verified against `file(1)`, ImageMagick and Pillow rather than against themselves. The compressor's job is a smaller
file, so it will choose a format for you or encode to all four and keep the shortest result. The
converter's job is a format you named — plus the two icon containers the compressor does not write:
a `favicon.ico` whose square sizes you pick, and the full favicon pack. Its ICO writer
(`src/modules/tools/domain/ico.ts`) is pure and unit-tested, and its output is verified
against `file(1)`, ImageMagick and Pillow rather than against itself.

### Image Converter

`/tools/image-converter`

Converts a batch to PNG, JPG, WebP or AVIF with the same four encoders, traces a picture into a flat-fill SVG, reads an SVG in and draws it at whatever size the target asks for, or builds a `favicon.ico` at the sizes you pick — or a whole favicon pack with every PNG size, a `site.webmanifest` and the `<link>` tags to install it

### Favicon Generator

`/tools/favicon-generator`

Draws a favicon pack from a letter, initials, Bangla or an emoji — font, bold, colours or a transparent background, square, rounded or circle plate, and optional maskable icons — at every size on its own, with a `site.webmanifest` carrying the icon's colours and the `<link>` tags to install it

The **Favicon Generator** writes the same pack (`src/modules/tools/domain/favicon.ts`) from text
instead of a picture — a letter, initials, Bangla or an emoji, drawn on a canvas in the tab at every
size on its own. It needs no environment variable, and its manifest is checked against the
SchemaStore web-manifest schema as well as by its own tests.

### Image Resizer & Cropper

`/tools/image-resizer`

Drag a crop box at any locked ratio and export it at a size named in pixels, as a percentage, or in inches, centimetres or millimetres at a print resolution — with passport presets including Bangladesh's 45 × 55 mm, print and social sizes, a crop that copies pixels rather than resampling them, quarter turns and mirrors that do the same alongside free rotation to any angle, and the resolution written into the PNG or JPEG so a print comes out the size it was asked for — and a batch mode that applies the same settings to up to 20 pictures at once, lets each be cropped, turned and mirrored on its own, and downloads them as one ZIP

### Image Filters

`/tools/image-filters`

Twenty-six looks on a picture of your own — grayscale, sepia, invert, duotone and colorize (with colours you choose), black & white threshold, posterize, solarize, emboss, edge detection, pencil sketch, halftone dots, pixelate, blur, sharpen, vignette, film grain, gamma, brightness, contrast, hue shift, warm / cool, and film-style recipes (vintage, noir, faded, cinematic). Most take a strength from 0 to 100 that is a plain blend with the original; the adjustments that go both ways run from −100 to 100; and in every case 0 returns the source byte for byte. Grayscale, sepia and hue shift use the W3C Filter Effects matrices, blur, sharpen and pixelate scale with the picture so a preview matches its export, grain is seeded so a preview and its download agree, and the download filters every pixel at the original size and writes PNG, JPEG or WebP. Not exposed over MCP: it needs a browser canvas

### Color Extractor

`/tools/color-extractor`

Pulls a palette out of a picture of your own by median cut over a 5-bit colour histogram — two to sixteen colors, each the true average of the pixels it stands for, with its share of the picture as whole percentages that always add up to 100, written as HEX, RGB or HSL, plus a ready-to-paste CSS `:root` block of numbered custom properties. Transparent pixels never count, a picture with fewer distinct colors than asked for gives fewer swatches, a small vivid accent survives next to a large dark background, and clicking the picture samples the exact pixel under the pointer. Not exposed over MCP: it needs a browser canvas

### Image Splitter

`/tools/image-splitter`

Cuts a picture into a grid of up to 10 × 10 equal tiles — presets for the grids people ask for by name (3 × 1 carousel, 2 × 2, 3 × 3, 1 × 2, 4 × 4) or any rows and columns — with the cuts and a number for each tile drawn over the preview. Each tile is a row-by-row copy of the original's own pixels, so cutting resamples nothing and putting the tiles back together gives the picture byte for byte; tile sizes differ by at most one pixel and together cover every pixel once. Written as PNG, JPEG or WebP (`photo-r2c3.png`, row 2 column 3) and downloaded as one ZIP, or as a single file for a single tile. Not exposed over MCP: it needs a browser canvas

### Image Combiner

`/tools/image-combiner`

Joins up to 24 pictures into one — side by side, stacked, or as a contact sheet of equal cells with each picture fitted inside its own, its file name underneath and an optional title above. Side by side and stacked can match every picture to the tallest height (or widest width) or keep each at its own size, align the shorter ones to either end or the middle, and set the gap; the sheet takes columns, cell size and spacing. Where everything goes is a pure plan computed from the pictures' sizes alone, which both the live preview and the download are drawn from, so they cannot disagree; pictures are decoded and drawn one at a time, scaled by Lanczos only when their size changes. Reorder by dragging or with arrows, choose a transparent or coloured background, and write PNG, JPEG or WebP. Not exposed over MCP: it needs a browser canvas

### Blur & Redact

`/tools/image-redact`

Hides parts of a picture with areas you draw — blur, pixelate or a solid black box — then moves and resizes them by dragging a corner, by the arrow keys (Alt resizes), or from a numbered list, with undo and redo over up to 100 steps and one drag or slider pull counting as one step. A blur is computed from the area's own pixels only, so it never pulls in what is around it; a mosaic's blocks are anchored to the area's corner; a black box is fully opaque and replaces the pixels outright. Pixels outside every area are copied through byte for byte, the on-screen copy is a reduced preview while the download applies every area to the full-size original, and a note says plainly that blur and pixelate can be partly undone. Written as PNG, JPEG or WebP. Not exposed over MCP: it needs a browser canvas

### Photo EXIF

`/tools/photo-exif`

Reads every EXIF, GPS, XMP, IPTC and ICC tag in a JPEG, PNG, WebP, HEIC, AVIF or TIFF and lists what in it identifies someone — the location (with a map link that sends nothing until clicked), names, body and lens serial numbers, an embedded thumbnail, the time, the device. Then strips JPEG, PNG and WebP by rewriting the container around the image rather than re-encoding it: the compressed picture is copied byte for byte, so not one pixel changes. Keeps the colour profile and a one-tag orientation block unless told otherwise, and reads the clean copy back to prove nothing identifying is left.

### Image Blur Placeholder Generator

`/tools/blur-placeholder`

Turns a picture into a BlurHash string and a base64 `blurDataURL`, with snippets for `next/image`, react-blurhash and plain CSS — or paints a hash you already have back into a preview

The **Image Blur Placeholder Generator** is the third browser-only image tool and needs no
environment variable either. Its BlurHash codec (`src/modules/blur-placeholder/domain/blurhash.ts`)
is written here rather than pulled in as a runtime dependency, and for the same reason as the ICO
writer: what it emits is read by other people's software — react-blurhash in a browser, the Swift,
Kotlin and Python ports on a phone — so it is checked against the reference `blurhash` package
across every one of the 81 detail settings, character for character and byte for byte. That package
is a devDependency and ships nowhere. The PNG behind the `blurDataURL` is written by the same
OxiPNG build the other two image tools use, because a data URI is inlined into your HTML on every
request and its length is the product.

Two things about it are deliberately not what the reference tooling does, both because the output
was looked at rather than assumed. The detail grid is **fitted to the picture's proportions** instead
of defaulting to a flat 4 × 3 — a 16:9 photograph given a 4 × 3 grid spends a third of its
coefficients on vertical detail that is not there — and the on-page preview is **painted at display
size from the hash**, not stretched from the 32-pixel PNG, because bilinear interpolation between 32
samples hides most of what raising the detail bought you.

## Text

### Regex Tester

`/tools/regex`

Match, explain and substitute, with catastrophic-backtracking protection

### Random Text Generator

`/tools/lorem`

Twelve public-domain sources by word, character, sentence or paragraph

### Slug Generator

`/tools/slug`

URL-safe slugs with a dash, underscore, dot, tilde or hand-typed separator, accent folding, stop-word and number filters, a length ceiling and a bulk one-per-line mode

### Text Case Converter

`/tools/text-case`

Rewrites text in fourteen cases — Sentence, lower, UPPER, Capitalized, Title, aLtErNaTiNg and InVeRsE keep it as prose; camelCase, PascalCase, snake_case, kebab-case, CONSTANT_CASE, dot.case and path/case rebuild it as an identifier. Converts a pasted list a line at a time, can leave acronyms standing, and takes an existing name apart on its camel humps before rebuilding it

### Text Sorter

`/tools/sort`

Sorts pasted lines ascending, descending, reversed or shuffled, comparing alphabetically, naturally (`item2` before `item10`), by raw code point or by length. Writes the result back as plain rows, a bulleted list (hyphen, asterisk, round bullet, task box) or a numbered one (`1.`, `1)`, `01.`, `a.`, `i.`) starting at any ordinal. Trims, drops blanks, removes duplicates and strips the markers a list already carries — and its smart line detection folds hard-wrapped text back into whole items, so a paragraph pasted from a PDF becomes one bullet rather than nine

### Bijoy ↔ Unicode Converter

`/tools/bijoy-unicode`

Converts Bangla typed in Bijoy — SutonnyMJ and the other `*MJ` fonts, where `Avgvi †mvbvi evsjv` is stored as Latin letters — to Unicode, and Unicode back to Bijoy codes for print and design software that only draws Bijoy. Reads every conjunct glyph, decides the codes that double as punctuation (`’` is ্থ after a half-form and a quote elsewhere, `©` a reph after a letter) from their neighbours, moves pre-base vowel signs and the reph into spoken order, and writes NFC. Folds Latin-1-mangled and Symbol-font text back first. Warns when the input is already in the encoding it is going to. Own implementation: no reference converter is maintained, so the table was assembled from two independent ones and every disagreement decided in a comment

### Morse Code Translator

`/tools/morse`

Translates text to International Morse (ITU-R M.1677-1) and back, in either direction with a swap that feeds the result back as input. Letters are separated by a space and words by `/`; accents fold to their base letter, and a character Morse has no code for is skipped _and named_ rather than guessed at, with a word left empty by that closing up instead of leaving a gap. Decoding reads the dots and dashes a word processor makes (`· • – — _`), ends a word at `/`, `|` or three spaces, and shows a group that matches nothing as a replacement mark with the groups listed. Covers letters, digits,`. , ? ' / ( ) : = + - " @`and the unofficial`! & ; _ $`. A player sounds the code through Web Audio, flashes a full-screen-capable lamp and buzzes an Android phone in step — all three read the audio clock, so Pause stops mid-letter and Resume picks up there — with Repeat, a character speed of 5–60 WPM on the PARIS standard, ARRL Farnsworth spacing, tone and volume. Save audio writes the same schedule as a 16-bit mono WAV (up to ten minutes); Send to a friend uses the phone's share sheet or copies a link carrying the message, speed and tone. Exposed over MCP, translation and WAV both

### Extract Information

`/tools/extract-info`

Pulls email addresses, mobile numbers and plain numbers out of pasted text or a document (PDF, Word `.doc`/`.docx`, OpenDocument, Excel, plain text — read in the tab by the shared document reader), in three passes that each take what they recognise out of the text before the next, so a phone number is one thing, not four. Bangladeshi mobiles (013–019) are found in every spelling — local, `+880`, `880`, `+88 01…`, with spaces, dots or hyphens, in Bangla digits — and filed as `+8801712345678`; other countries' numbers need an explicit `+`. Numbers read South Asian grouping (`1,24,500.75`) and skip identifiers, versions and dotted dates. Results are de-duplicated with counts, the first spelling kept as written, copied per kind or downloaded as CSV or text — a CSV in which no cell can begin with `=` or `@`. Exposed over MCP

### Equation to LaTeX Converter

`/tools/equation`

Reads plain-text maths — implied powers, slashes meant as fractions, sqrt, Greek names, ASCII relations and sigma notation — into clean LaTeX, or transcribes the equations in a screenshot through a recognition model. Renders live with KaTeX so it can be checked, keeps the source editable, converts a pasted list a line at a time, and copies as LaTeX, Markdown, Markdown block or MathML. Every guess and every transcription is flagged beside the result

The **Equation to LaTeX Converter** is the one tool that is half of each, and the split is a
control the reader turns rather than a detail. Typing an equation is pure browser code and reads no
variable at all; switching the input to Image sends that picture to a recognition worker, behind the
same Turnstile challenge as the AI tools. Leave `MATH_KATEX_API_KEY` blank and only the Image tab
goes dark — the rest of the tool does not notice.

### Diff Checker

`/tools/diff`

Compares two texts line by line with word or character highlighting inside a changed line, split or unified, ignoring case or whitespace on request, folding away what did not move, and exporting a unified patch

## Internet & Network

### QR Code Generator / Reader

`/tools/qr`

Seven payload types (link, Wi-Fi, vCard, SMS, email, phone, text) with colours, dot and eye styles and a logo; reads codes back from the camera or an image; optional dynamic codes that can be re-pointed after printing, remembered in your browser

The QR tool is browser-only too, with one opt-in exception. Generating and reading codes never
leaves the tab; choosing to make a code **dynamic** stores its destination in Postgres so a printed
code can be re-pointed later, and that is the only path on the page that sends anything anywhere.

### URL Shortener

`/tools/shortener`

Short links whose destination can be changed later, with an optional custom name, password gate and start/expiry window; every link you make is kept in your own browser

The **URL Shortener** is the one tool that cannot be browser-only — a short link has to be resolvable
by somebody else's browser. It shares its whole storage layer with dynamic QR codes
(`src/modules/short-links/`, one `short_links` table, one redirect contract), and the only per-link
record kept is a visit count and the time of the most recent visit.

Both tools remember what you have made in `localStorage`, under a key of their own
(`toolforge.shortener.history`, `toolforge.qr.history`), and that list never leaves your machine.
Each row keeps its **edit link** — otherwise a one-time credential nobody saved would make
"change the destination later" a promise the tool could not keep. That does mean the list is a
credential store: it is capped at twenty entries, it says so on the page, and it has a button that
empties it. Clear it on a shared machine.

### Port Scanner

`/tools/port-scanner`

A TCP connect scan of a public host or of your own address, reporting open, closed and **filtered** as three separate answers rather than folding a timeout into "closed". Nmap's most-scanned ports plus web, mail, database and remote-access presets, or your own list and ranges. Rate limited per visitor, capped at 128 ports a scan, and refuses every private, loopback, link-local, CGNAT, metadata and reserved range

The **Port Scanner** is the other tool that cannot run in the browser, and the one with the sharpest
edges. A page cannot open a raw TCP socket, so the scan runs here — which means the host being
scanned sees _this site's_ address in its logs and not the visitor's. That single fact is what makes
a hosted port scanner an attribution-laundering service by default, and every limit around it exists
to stop that:

- **A per-visitor quota in Postgres**, not in memory. On serverless a per-process counter resets on
  every cold start and each instance counts separately, so it slows a casual abuser and stops
  nothing. The row keys on a salted SHA-256 of the caller's address (`PORT_SCAN_IP_SALT`), so it
  records how often somebody scanned and never who. **The limiter fails closed**: no database, no
  salt, no scan — every other degradation on this site falls toward doing the work, and this one
  deliberately does not.
- **A ceiling of 128 ports, 16 sockets at a time.** All of them at once looks like a SYN flood from
  the far end, which is precisely how a server's address gets blocked by the networks it most needs
  to reach.
- **The same address guard the Domain Inspector uses**, lifted to `src/modules/tools/` when this
  tool needed it. That guard's own comment names _this feature_ as the abuse it was written
  against, which makes the scanner the one place in the repository where it is load-bearing rather
  than precautionary. Nothing is written to a socket and nothing is read back: no SYN scan, no
  banner grab, no version probe. The service column is a static table of what each port is
  registered for, so a web server on port 22 is labelled SSH and the label is wrong — the honest
  cost of not fingerprinting.

It also reports **three** states where most hosted checkers report two. Open means the handshake
completed; closed means the host sent a reset, which took a reachable machine to send; filtered
means nothing came back at all. Folding a timeout into "closed" is the common shortcut and it is a
false statement about the network — and one of the tools screenshotted while this was being
specified does exactly that, labelling a row `CLOSED` with a `timeout` badge beside it.

### DNS & Domain Inspector

`/tools/domain-inspector`

One lookup returns a propagation check across nine public resolvers on a world map, plus seven panels: the name split against the Public Suffix List, DNS records with TTLs plus SPF, DMARC and MTA-STS, RDAP registration and expiry, the ASN and registry record behind every address, the TLS certificate, the redirect chain and security headers, and the technologies the site runs — each with the licence it ships under

The **DNS & Domain Inspector** is the one tool that could never be browser-only, and it needs no
variable of its own beyond the Turnstile pair. A page cannot make a DNS query, cannot speak RDAP,
and cannot open a raw TLS connection to read a certificate, so all of that happens on the server:
DNS over HTTPS to whichever public resolver the reader picks, RDAP over the IANA bootstrap
redirector, Team Cymru's origin zones for ASNs, one TLS handshake on port 443, and one `GET` for the
home page identified as `ToolForgeBot`. Nothing is stored; the report lives only in the tab. The
technologies panel is this repository's own signature table
(`src/modules/domain-inspector/domain/fingerprints.ts`) rather than a Wappalyzer package — the
upstream one now says in its own description that it is unmaintained — and every entry carries an
SPDX identifier or the literal `Proprietary`, because "what is this built on" and "may I build on
it" are the same question asked twice.

The **propagation** card asks nine independent public resolvers — Cloudflare, Google, AdGuard,
DNS.SB, Quad101, Seby DNS, AliDNS, DNSPod and 360 — for the same record at the same moment, and says
whether they agree. Two things it is careful not to claim. Every query leaves this one server, so it
compares nine _operators_ from one vantage point, not nine vantage points; an anycast service answers
from whichever of its nodes is nearest this server, and the map pin marks where the operator runs the
service rather than where the query landed. And resolvers disagreeing is not proof of a stale cache —
GeoDNS steering returns different addresses by region on purpose, which from a single vantage point
looks identical. Both are stated in the tool, not only here. The map itself is Leaflet over CARTO's
light and dark basemaps, so viewing a report makes the reader's browser fetch tiles from
`basemaps.cartocdn.com` — with `NEXT_PUBLIC_BASEMAPS_API_KEY` on the request when the deployment has
one, and CARTO's "API KEY REQUIRED" watermark across the tiles when it does not; every pin's contents also appear as text in the list beside it, so nothing
is reachable only by hovering.

> **An endpoint that fetches a stranger's hostname is an SSRF surface first and a feature second.**
> Names are resolved before anything is connected to, and the connection is made to the address that
> was checked rather than by re-resolving the name, so a record that changes in between cannot slip
> past the check. Private, loopback, link-local, carrier-grade-NAT, documentation and reserved ranges
> are refused outright — including the IPv4 address hidden inside an IPv4-mapped, NAT64 or 6to4 IPv6
> literal — and the check runs on every redirect hop rather than only the first. Response bodies are
> capped at 512 KB and never echoed back. `src/modules/tools/domain/ip.ts` holds the
> classification and is unit-tested against both families;
> `src/modules/tools/repository/address-guard.ts` is the only gate that opens, and every tool that
> reaches a host somebody typed goes through it.

### Subdomain Lookup

`/tools/subdomain-lookup`

Every subdomain a public certificate transparency index holds for a domain, with the date each name was first seen. Passive — it reads an index and never contacts the domain, opens a port or issues a DNS query. A subdomain or URL is widened to its registrable domain and the result says so. Live filter, tree/alphabetical/date/depth ordering, and the whole list as plain text, CSV or JSON. Long answers are paged at 100 rows rather than truncated, and a domain past the record cap says how many the index actually held

The **Subdomain Lookup** is the third tool that cannot run in the browser, and the one whose limits
are shaped by somebody else's bill rather than by our own. There is no DNS query that asks a domain
for its subdomains — zone transfers answered that once and every nameserver worth running refuses
them now — so every subdomain finder reads an index of names published elsewhere, overwhelmingly
certificate transparency logs. This one reads [crt.name](https://crt.name/), which is free,
unauthenticated, and allows a thousand calls per IP per day.

That last clause is the whole design:

- **The address the index meters is ours**, shared by every visitor, so its per-IP allowance is a
  per-deployment allowance here. The tool therefore carries **two** counters, both in `service_quota`
  under the `subdomain:lookup` namespace: 20 lookups an hour per visitor, and 40 an hour for the
  whole site — 960 a day against an allowance of 1,000. It **fails closed** (`SUBDOMAIN_LOOKUP_IP_SALT`),
  because an unmetered box here is a scriptable way to spend a shared budget and take the tool away
  from everybody until midnight.
- **The answer can be enormous**, so it is capped twice: 4 MB while the body streams, and 20,000
  records after it is parsed. When the second bites, the report says how many the index actually
  held rather than quietly showing a prefix. The table pages at 100 rows while the filter, the
  ordering, the counts and every download work over the whole result. The very largest domains are
  refused by the index itself — ask it about `google.com` and it answers `413`.
- **It is passive.** One request to the index and nothing to the domain: no DNS query, no socket,
  nothing in the domain's own logs. That is why it needs no Turnstile where the Port Scanner does —
  the data is already public and the risk is throughput, not attribution.

An eTLD+1 is the only thing the index can be asked about, so `api.staging.example.co.uk` is widened
to `example.co.uk` and the result says it was, rather than silently answering a different question.

### Link Preview Checker

`/tools/link-preview`

How a URL will look when it is shared on Facebook, X, LinkedIn, WhatsApp, Slack, Discord, Telegram and Google search, as eight cards side by side — which title, description and picture each platform picks and from which tag, and whether it draws the large or small card. The `og:image` and `twitter:image` are fetched and measured from their header bytes, then checked against every published size, weight, ratio and format rule; text is checked against each limit in the unit the platform counts (Discord counts UTF-8 bytes). Findings name missing, duplicated or relative tags, `og:url` disagreeing with the canonical and a head past WhatsApp's 300 KB, each marked official or community-reported, with a ready-to-paste head block. A Paste HTML mode checks markup in the tab without fetching anything

The **Link Preview Checker** fetches a stranger's page and its picture from this server, the
way the platforms' own crawlers do, and is built to the same rules as the image importer: resolve
first and connect to the address that was checked, guard every redirect hop, cap the body while it
streams (1 MB, and the read stops at `</head>`). It carries two counters in `service_quota` under
`link:preview` — 30 checks per visitor and 60 per target host every ten minutes — and **fails
closed** (`LINK_PREVIEW_IP_SALT`). It sends an honest user agent rather than impersonating
`facebookexternalhit`, and the reader's browser never contacts the inspected site: the picture
comes back as a data URL. Its Paste HTML mode needs none of this and works with the salt blank.
Every platform threshold it applies carries a source link and is marked official or
community-reported; see [`docs/case-studies/link-preview.md`](case-studies/link-preview.md).

### IP & Route Globe

`/tools/ip-globe`

Where a network route goes, drawn on a WebGL globe and listed hop by hop. Takes a list of hosts or pasted `traceroute`, `tracert` or `mtr --report` output — it cannot run a trace itself, and says so. Each hop is placed by the country its address block was allocated to, read from RDAP and Team Cymru, with the ASN, prefix, network operator and reverse name beside it. Coordinates are country centroids from the allocation record, never a geo-IP guess at a city, and the tool states that above the globe. Passive: no packet reaches the hosts on the map. Hops that share a country share a dot by default; the table always lists every one, and the whole route downloads as CSV or JSON

### What Is My IP

`/tools/my-ip`

Your public IP address as this server sees it, with its family, plus the headers your browser sends (user agent, languages, compression, referrer, client hints, Do Not Track, Global Privacy Control). A network panel streams in beside it with the reverse DNS name, ASN, operator, announced prefix, registry and allocation country — DNS only (PTR and Team Cymru through DoH), no RDAP, since it runs on every view and can only ever look up the reader's own address. `curl /api/ip` returns the address alone and `?format=json` the address and headers; neither does a lookup. Not exposed over MCP: there the request comes from the assistant's host, not the person

### Internet Speed Test

`/tools/speed-test`

Download, upload, latency and jitter measured against Cloudflare's nearest edge (speed.cloudflare.com) through `@cloudflare/speedtest`, with both of its result-logging URLs set to `null` so nothing is reported back. On top of the numbers: latency under load graded A+ to F (bufferbloat), a verdict for 4K, HD, video calls, gaming and live uploads naming the measurement that held each back, how long a 5 GB download and a 1 GB upload take, the share of the plan you pay for that you actually get, and every run kept in `localStorage` with a median-by-hour chart that shows whether the line slows in the evening. The disclosure that test traffic goes to Cloudflare sits above the Start button.

## AI

### Background Remover

`/tools/background-remover`

Cuts the subject out of a photograph with an open segmentation model running in the tab, then puts back nothing, a colour, the picture's own background blurred, a free Pexels photograph or one of your own — five pictures open at once, each with its own cut-out and its own before-and-after slider

The **Background Remover** is the fifth image tool and the only one that runs a neural network. It
cuts the subject out with `ISNet`, an open salient-object segmentation model, through
[`@imgly/background-removal`](https://www.npmjs.com/package/@imgly/background-removal) compiled to
WebAssembly — **in the reader's tab, with no API key, no account and no per-image cost**. Where a
WebGPU adapter exists the model runs on the graphics card and falls back to the processor where it
does not, without asking. It takes the _alpha mask_ rather than a finished cut-out and applies it to
the full-resolution original through one `destination-in` composite, so the subject keeps every pixel
it arrived with while only its edge is computed at model resolution.

Two things about it reach the network and neither carries the picture. Each is disclosed beside the
control it belongs to rather than in the article: the model's weights are fetched from IMG.LY's CDN
on first use — 42 MB, 84 MB or 168 MB depending on the quality chosen, then cached by the browser —
and that size is the quality picker's own hint, because that is the control which decides it. The
Photo tab's stock-background search asks [Pexels](https://www.pexels.com) through this server, and
that only what you type is sent is the search field's hint, in the tab where a search can be typed.
The search needs `PEXELS_API_KEY` plus `IMAGE_IMPORT_IP_SALT` and `DATABASE_URL` for its counter.

That search is biased toward places rather than people, which is a bias and not a filter: the Pexels
API cannot exclude photographs of people, so fourteen topic chips search several place words at once
(`forest trees woodland path`, not `forest`) and anything whose description names a person is dropped
before the grid is drawn. A picture with no description is kept, since nothing is known about it, so
the occasional person still gets through — the search hint says "toward places rather than people" rather than promising otherwise. With any of
those blank the search row renders disabled and says so; the blur, the colour swatches and a
background of your own are untouched and never touch the network at all.

### Image to 3D Model

`/tools/image-to-3d`

Turns a photo of one object into a 3D model that wears the photo. A vision model on Workers AI (`gemma-4-26b-a4b-it`, behind a Turnstile check and a daily counter) describes the object as named primitives and then marks where each one is in the picture; the tab solves for the camera and moves the parts to fit, or cuts them along their outlines when the photo shows one side straight on, then paints the photo on and downloads GLB (one named node per part, the photo inside, metres per the glTF specification), OBJ + MTL + JPEG zipped, STL or PLY. People, animals and food are moulded from their outline instead. Height, smoothness and format never cost a second call. The build half is also an MCP tool.

The **Image to 3D Model** reads a photo the way a person blocking out a game prop would. A
vision model — `@cf/google/gemma-4-26b-a4b-it` on Cloudflare Workers AI, reached through a
thin worker that only checks a key and pins the model — is asked for the object as primitives:
boxes, rounded boxes, cylinders, cones, spheres, capsules, rings and lathed profiles, each with a
world-aligned size in centimetres, a centre, the axis it points along, a colour and a name. Legs,
armrests, rails and anything that leans are asked for by their two ends instead, and several of
one thing in a line as a row. The
prompt and the strict JSON schema live in `src/modules/image-to-3d/domain/describe-request.ts`, not
in the worker, so they are versioned and tested with the parser that reads the answer. The browser
sends a 768 px JPEG behind a Turnstile challenge; two daily counters in `service_quota` under
`image-to-3d:generate` (eight per visitor, sixty for the site) keep one visitor — or everybody at
once — from spending the free Workers AI allowance the site's other AI tools share. It **fails
closed** (`IMAGE_TO_3D_API`, `IMAGE_TO_3D_API_KEY`, `IMAGE_TO_3D_IP_SALT`).

Only the description and the marks cross back. The mesh is built in the tab from them and the photo, so
height, smoothness and format are free to change. The object is cut out of a plain backdrop by a flood
fill, the camera and the parts are solved together against the marks and the outline (a photo from
straight on needs no solving, and its parts are cut along their outlines), and the photo is
projected on. A photo that cannot be cut out, or that nothing fits, still gets its parts as described,
one flat colour each. Every primitive is a closed solid facing outward — checked rather than
claimed, by counting every directed edge by _position_ and demanding each is answered from the other
side, plus the signed volume, for every shape on every axis at every smoothness. Three things the
model is bad at are done in code instead: an open vessel is one part with `hollow: true`, built as a
wall and floor with its own inside colour, a ring beside a body becomes a half-ring handle set
into its wall, and a leg or a rail that stops just short of what it holds is joined to it. Parts overlap rather than being unioned, which slicers accept as they are. The result is close
from where the photo was taken and a guess from behind, and the article says so.

Its four writers are its own (`src/modules/image-to-3d/domain/{glb,obj,ply,stl}.ts`) and every one
of them is read back by three.js's `GLTFLoader`, `OBJLoader` + `MTLLoader`, `PLYLoader` and
`STLLoader` in the tests, for the same reason the ICO and BlurHash writers are checked against
`file(1)` and the reference package: these bytes are opened by Blender, by a slicer and by somebody
else's renderer, and a wrong chunk length or an index not rebased to its own node still produces a
file that looks exactly like the format it claims to be. The GLB gives each part its own node and
material, so it opens in Blender as named, coloured pieces.

The one thing that surprises everybody is the unit. STL, OBJ and PLY are unitless by specification
and every tool that opens them assumes millimetres, so that is what is written. glTF is not unitless
— its unit is the metre and there is no field to say otherwise — so the same 100 mm mug is `100` in
three of the files and `0.1` in the GLB. Both are correct, the page says which under the format
picker rather than only in the article, and diverging to make the GLB "look right" would be wrong by
a factor of a thousand everywhere the unit is actually respected.

### Watermark Remover

`/tools/watermark-remover`

Three tabs. **Image:** brush over a watermark, logo or line of text and have that square repainted by FLUX.2 [klein] on Workers AI, composited back at the original size. **Gemini image:** drop in a generated still and its sparkle is subtracted by inverting the blend that applied it — no model, no upload. **Video:** drop in a Gemini, Veo or Qwen clip and the sparkle or wordmark in its corner is found and taken out frame by frame, entirely in the browser

Every tool except the three AI tools, Text to Speech, the Domain Inspector, the Port Scanner, the Subdomain
Lookup, the Internet Speed Test and the three server studios — Mock, JSON and GraphQL — runs entirely in the browser. The AI
tools call a Cloudflare
Workers AI endpoint behind a Turnstile challenge, which is why they have environment variables of
their own. The Watermark Remover splits the work: cropping the marked square, building the mask, and
compositing the repaint back onto the full-resolution original all happen in the browser, so only
that square is ever uploaded.

Its other two tabs are not AI tools at all. A clip is
demuxed, decoded, repainted and muxed by the browser's own [WebCodecs](https://developer.mozilla.org/en-US/docs/Web/API/WebCodecs_API)
through [mediabunny](https://mediabunny.dev), and never leaves the device. The watermark is found by
averaging the corner across the clip — footage that moves washes out of an average, a fixed mark does
not — and the pixels it covered are rebuilt from their own surroundings by harmonic inpainting.
A mark made of several shapes, a logo and a name, is found as a row of equally bright plateaus
instead, and its grey and opacity are fitted across the frames before it is un-blended.

The **Gemini image** tab is the same idea with one sample instead of a thousand. A generator does not
paint over its output, it blends into it — `o = (1 − a)·b + a·W` — so the picture underneath is
recoverable as `b = (o − a·W) / (1 − a)` rather than merely guessable. The one unknown, `a`, is
measured by fitting a smooth surface across the corner from the ring of untouched pixels around the
mark; what stands above that surface is the mark, and how far above it stands is its opacity. The
result is a PNG at the original size, and every pixel outside the repainted rectangle is the one that
was handed over.

Choosing a file is the whole interaction: the run starts on the pick and all four corners are
searched before one is chosen, because which corner a generator signs in is a fact about the
generator's version rather than about the file. The box, the corner and the whole-box switch are
there for the run that got it wrong, and each of them re-runs immediately.

No model, no worker, no environment variable for either: leaving `WATERMARK_REMOVER_API_KEY` blank
darkens the Image tab and the other two do not notice.

### Text to Speech

`/tools/text-to-speech`

Type, paste or extract up to 10,000 characters and hear them in any of 322 neural voices across 75 languages and 142 regional variants, Bangla included — with `[pause 2s]` markers, rate, volume and pitch, an optional one-press **Translate** into the voice's language, and an MP3 to download. The **File to Speech** tab reads `.txt`, `.pdf`, `.doc`, `.docx`, `.odt`, `.xlsx`, `.xls` and `.ods` in the browser; only the text you generate from is sent, through this server, to Microsoft's Read Aloud service. Nothing is stored

The **Text to Speech** tool speaks with the neural voices behind Microsoft Edge's Read Aloud, reached
through [`msedge-tts`](https://www.npmjs.com/package/msedge-tts) from a streaming route handler at
`POST /api/text-to-speech`. That service is not an API Microsoft offers to other sites: it is
undocumented, its access token is deliberately obscured, and it changed shape five times in two
years, most recently on 2026-10-13. When it changes, the tool refuses with `upstream_refused` until
the client library catches up, and says so rather than failing quietly. The case study,
[`docs/case-studies/text-to-speech.md`](case-studies/text-to-speech.md), records what was
measured against the live service and the traps it holds.

Three things about it follow from the service rather than from choice:

- **It cannot run in the browser.** A page cannot set the extension `Origin` the service checks, so
  the text goes through this server. Neither the text nor the
  audio is stored or logged — the MP3 is assembled from the stream in the reader's tab.
- **Pauses are spliced, not requested.** The service accepts only the SSML Edge itself sends and
  ends the turn with no audio on a `<break>`, so `[pause 2s]` markers split the text, each piece is
  spoken separately, and the server writes MPEG-2 Layer III silent frames between them. The output
  format is constant-bitrate with no header frame, so the pieces join byte for byte.
- **Every reader shares one address.** The service sees this deployment as one caller, so the route
  carries a Turnstile challenge and two counters in `service_quota` under `speech:generate`: 30
  generations an hour per visitor and 1,200 for the whole site. It **fails closed**
  (`TEXT_TO_SPEECH_IP_SALT`).

**Translate** is browser-only too, and on purpose. It calls Google Translate's free `gtx` endpoint
from the reader's own browser, so each reader spends their own address's allowance; through this
server, every reader would share one datacenter address, and one block would end translation for
everybody. Pause markers are cut out before anything is sent, because Google translates
`[pause 2s]` into words. Nothing is translated until the button is pressed.

The File to Speech tab is browser-only. PDFs go through [unpdf](https://github.com/unjs/unpdf)'s
build of PDF.js, spreadsheets through [SheetJS](https://sheetjs.com) — installed from SheetJS's own
CDN, because the npm registry's `xlsx` stopped at 0.18.5 with two published advisories — `.docx`
through Mammoth, `.odt` through the shared XML-package reader, and the Word 97–2003 `.doc` through a
compound-file and piece-table reader written here and cross-checked byte for byte against SheetJS's
and against LibreOffice's own text export.

### Image to Text (OCR)

`/tools/image-to-text`

Reads printed text out of a photo, scan or screenshot in English, Spanish, Hindi, Bangla, Arabic, Chinese (Simplified or Traditional) or Japanese — English is read alongside each — and lands it in a box you can edit before you copy. Up to 20 pictures at once, shown large and read one after another, each one's text in its own box beside it or, with **Combined**, all of it in one box under a heading per picture. Tesseract runs as WebAssembly in a worker in the tab; the engine and language data (7–9 MB) come from jsDelivr on first use and are cached, and the picture is never uploaded

## Device Tests

### Mouse Tester

`/tools/mouse-tester`

Click, hold and scroll inside a capture area that cancels Back, Forward, the context menu, middle-click autoscroll and page scrolling. Counts all five buttons, the wheel and a tilt wheel, then diagnoses three separate faults — **chatter** (one press arriving as two), **drops** (a held button letting go for a few milliseconds, which is what breaks a drag) and **wheel jump-back** (one notch the wrong way mid-scroll) — with a hold test, peak clicks per second, and a polling rate read from coalesced pointer events, so a 1000 Hz mouse reads as 1000 Hz on a 60 Hz screen, with its jitter. A button remapped to a keystroke shows up as its key. Taps are not counted, and a phone with no mouse is told so above the controls. The verdicts and every fault, timed, download as a plain-text report for a warranty claim. An **aim trainer** beside it puts up one villain at a time — original drawings of a ghost, zombie, bandit, robot, alien, bat and pumpkin, over a forest, lake, graveyard or village drawn in theme tokens — and reports hits, accuracy, time to hit, Fitts's-law throughput in bits per second and a grouping plot of where the hits land — scrolled into view when the run ends — with a personal best per target size kept in the browser

### Keyboard Tester

`/tools/keyboard-tester`

Draws a full-size, tenkeyless, 75%, 65% or 60% board, ANSI or ISO, with Windows or Mac caps, and lights each key as it works. Keys are matched by physical position (`KeyboardEvent.code`), so it works in any layout without switching to English, and Chrome and Edge relabel the caps from the reader's own layout and name it (QWERTZ, AZERTY, another script). Flags **chatter** — one press arriving as two — per key, reads the most keys held at once as 6KRO or NKRO, lists gaming chords so a key the matrix blocks is the one left dark, measures the system's auto-repeat, and can capture Ctrl+W, Esc and the Windows key in full screen with Keyboard Lock. Downloads a plain-text report. A **typing speed test** beside it runs 15 s to 2 min in English or Bangla, optionally mixing in capitals, camelCase, symbols and numbers (each script's own punctuation and digits), judges each word on space so phonetic keyboards (Avro) are scored on the finished word, and reports net and raw WPM, accuracy, consistency and speed over the run, with a personal best kept in the browser

### Refresh Rate Tester

`/tools/refresh-rate-tester`

Times the browser's own `requestAnimationFrame` frames to read the refresh rate of the screen the window is on, with the nearest common rate (60, 75, 90, 120, 144, 165, 240, 360 Hz…) beside the measured figure, the median frame time, jitter and **dropped frames** over the last five seconds. The rate is refreshes counted over the time they took rather than 1000 ÷ the median, so a clock rounded to the millisecond still reads a 144 Hz screen as 144, not 142.9, and a dropped frame counts as a drop instead of dragging the reading down. Warm-up frames are discarded and the count restarts whenever the tab is hidden. A moving-block motion test at four speeds, paused until pressed, shows the step per refresh. Not exposed over MCP

### Dead Pixel & Screen Tester

`/tools/screen-tester`

Fills the screen, through the Fullscreen API, with black, white, red, green, blue, grey, a colour you pick, a black-to-white gradient for banding and a one-pixel checkerboard drawn on device pixels. Arrow keys or Space step through, Esc exits, a click or tap advances; the cursor and the key guide fade while you look. Where full screen is missing (iPhone Safari) or refused, it fills the window and says so. No flashing "stuck-pixel fixer", which would be a seizure risk. Runs entirely in the browser.

### Webcam Tester

`/tools/webcam-tester`

Opens the camera with `getUserMedia` and reports what it really sends — resolution, frame rate and aspect ratio from `getSettings()`, and the width, height, frame-rate and zoom ranges from `getCapabilities()` where the browser offers them. Pick between cameras (named once access is allowed), ask for a size from VGA to 4K or the largest the camera has and see whether it delivered, mirror the preview, and save a PNG snapshot. Insecure page, no capture support, blocked access, no camera, camera busy, unavailable pick and an unplugged camera each get their own explanation. Nothing leaves the device

### Microphone Tester

`/tools/mic-tester`

Opens the microphone with `getUserMedia` and shows what reaches the browser: RMS and held peak in dBFS from an `AnalyserNode` (cross-verified against FFmpeg's `astats`), a word for the level — silent, quiet, good, clipping — so it never rests on colour, and a live log-frequency spectrum. Pick between microphones, switch echo cancellation, noise suppression and automatic gain (the track is reopened, and the report says when the browser ignored a switch), read the sample rate and channels from `getSettings()`, and record a clip of up to 30 seconds with `MediaRecorder` to play back in the tab. The same named failures as the webcam tester. Nothing leaves the device
