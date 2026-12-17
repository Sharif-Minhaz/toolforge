# ToolForge Engineering Handbook

This directory is the long-form half of the project's engineering documentation.
[`CLAUDE.md`](../CLAUDE.md) at the repository root is the short half: the
operating manual you read **before** starting work. Everything here is what you
read **while** working on a particular thing.

## The contract between the two

`CLAUDE.md` states rules. This directory explains them.

A rule appears in `CLAUDE.md` in its shortest correct form — one or two lines,
enough to follow it and enough to notice when you are about to break it. The
reasoning, the failure it was written after, the code that implements it, and
the edge cases live here, under one heading, in one file.

That split is deliberate and it is the thing to preserve when you add to either
side:

- **A rule with no reasoning goes in `CLAUDE.md`.** Reasoning follows it here.
- **Reasoning is never copied.** If a document needs a rule stated somewhere
  else, it links to it. One concept, one home.
- **A case study is never summarised into a doctrine file.** Doctrine files
  carry a sentence and a link; the story stays whole where it happened.

## Documentation map

```
CLAUDE.md                       operating manual — read first, always
AGENTS.md                       Next.js version warning — read before writing route code
README.md                       what the project is, how to run it, what tools exist
CONTRIBUTING.md                 the contributor working agreement

docs/
├── README.md                   this file — index and map
│
├── architecture.md             layers, module layout, the shared `tools/` seam,
│                               when to lift an abstraction
├── engineering-principles.md   the cross-cutting doctrines: honesty in copy,
│                               earning a warning, matching mechanism to cost,
│                               when to depend and when to implement
├── coding-standards.md         TypeScript, formatting, components, styling,
│                               loading states, errors, logging, accessibility,
│                               performance
├── server-and-data.md          server components → actions → route handlers,
│                               domain/repository layering, Prisma, Supabase,
│                               validation
├── internationalization.md     next-intl, the catalogue, numbers and magnitude,
│                               Bangla typography
├── design-system.md            tokens, accents, syntax colours, motion,
│                               interaction rules
├── testing.md                  unit-test conventions and the cross-verification
│                               doctrine — "verify against something that is not you"
├── hydration-and-platform-pitfalls.md
│                               platform APIs that read the host and break
│                               hydration
├── security.md                 how gates fail, abuse surfaces, secrets, the
│                               guard stack
│
├── tool-notes.md               what each tool does in detail, moved out of the
│                               README; look a tool up, add new notes elsewhere
│
├── workflow/
│   ├── adding-a-tool.md        the nine-step order for shipping a new tool
│   ├── verification.md         what to run, what needs permission, the `tsc`
│   │                           filtering trap, the PR checklist, local env
│   └── documentation.md        documentation is part of the change
│
├── patterns/                   reusable shapes — "copy this whenever X"
│   ├── article-openings.md     a tool article's first section: two paragraphs,
│   │                           one worked example, code words in the catalogue
│   ├── input-limits.md         every free-text box's ceiling and countdown
│   ├── partial-prerendering.md static shells, the locale rewrite, request-time sections
│   ├── browser-persistence.md  remembering something in the reader's browser
│   ├── derived-state-editors.md  two editors over one value (URL Parser)
│   ├── format-conversion.md    N readers and N writers, never N² translators
│   ├── syntax-highlighting.md  painting behind a textarea; tokenizer invariants
│   ├── tree-editors.md         editing a recursive union without typing syntax
│   ├── input-suggestions.md    suggesting what somebody could type
│   ├── growth-ceilings.md      a ceiling somebody can come back from
│   ├── outbound-requests.md    reaching a host the reader named, and a worker
│   │                           we own
│   └── maps.md                 putting something on a map
│
├── case-studies/               what one subsystem cost, and what it taught
│   ├── aes.md
│   ├── age-calculator.md
│   ├── background-remover.md
│   ├── bijoy-unicode.md
│   ├── blurhash.md
│   ├── bson.md
│   ├── curl.md
│   ├── diff.md
│   ├── domain-inspector.md
│   ├── graphql-server.md
│   ├── handwriting-generator.md
│   ├── hex-editor.md
│   ├── html-markdown.md
│   ├── image-codecs.md
│   ├── image-resizer.md
│   ├── image-to-text.md
│   ├── json-server.md
│   ├── mic-tester.md
│   ├── mock-server.md
│   ├── keyboard-tester.md
│   ├── mouse-tester.md
│   ├── my-ip.md
│   ├── land-measurement.md
│   ├── link-preview.md
│   ├── number-to-words.md
│   ├── photo-exif.md
│   ├── pdf-converter.md
│   ├── protect-pdf.md
│   ├── port-scanner.md
│   ├── qr.md
│   ├── refresh-rate-tester.md
│   ├── rsa.md
│   ├── rsa-encrypt.md
│   ├── screen-tester.md
│   ├── short-links.md
│   ├── sql-formatter.md
│   ├── speed-test.md
│   ├── subdomain-lookup.md
│   ├── watermark-remover.md
│   └── webcam-tester.md
│
└── mock-server-studio.md       the full system design for the Mock Server Studio
```

## Where to look, by what you are doing

| You are…                                         | Read                                                                                                                     |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| Starting any task                                | [`CLAUDE.md`](../CLAUDE.md)                                                                                              |
| Adding a new tool                                | [`workflow/adding-a-tool.md`](workflow/adding-a-tool.md)                                                                 |
| Deciding where code belongs                      | [`architecture.md`](architecture.md)                                                                                     |
| Writing anything that touches Prisma or Supabase | [`server-and-data.md`](server-and-data.md)                                                                               |
| Writing a client component                       | [`hydration-and-platform-pitfalls.md`](hydration-and-platform-pitfalls.md), [`coding-standards.md`](coding-standards.md) |
| Adding user-facing text                          | [`internationalization.md`](internationalization.md)                                                                     |
| Laying out a tool's workbench                    | [`patterns/workbench-layout.md`](patterns/workbench-layout.md)                                                           |
| Writing a tool article's opening section         | [`patterns/article-openings.md`](patterns/article-openings.md)                                                           |
| Styling or animating                             | [`design-system.md`](design-system.md)                                                                                   |
| Writing tests                                    | [`testing.md`](testing.md)                                                                                               |
| Emitting a format somebody else will read        | [`testing.md`](testing.md), [`patterns/format-conversion.md`](patterns/format-conversion.md)                             |
| Making the server call something                 | [`patterns/outbound-requests.md`](patterns/outbound-requests.md), [`security.md`](security.md)                           |
| Adding a free-text field                         | [`patterns/input-limits.md`](patterns/input-limits.md)                                                                   |
| Adding or changing a page, layout, or the proxy  | [`patterns/partial-prerendering.md`](patterns/partial-prerendering.md)                                                   |
| A tool that needs the network, a CDN, a model    | [`patterns/offline.md`](patterns/offline.md)                                                                             |
| Finishing up                                     | [`workflow/verification.md`](workflow/verification.md), [`workflow/documentation.md`](workflow/documentation.md)         |

## Where to look, by subsystem

If you are about to change one of these, read its document first. Each one
records a defect that was expensive to find and is easy to reintroduce.

| Module                                   | Document                                                                                                                           |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `aes`                                    | [`case-studies/aes.md`](case-studies/aes.md)                                                                                       |
| `age-calculator`                         | [`case-studies/age-calculator.md`](case-studies/age-calculator.md)                                                                 |
| `background-remover`                     | [`case-studies/background-remover.md`](case-studies/background-remover.md)                                                         |
| `bijoy-unicode`                          | [`case-studies/bijoy-unicode.md`](case-studies/bijoy-unicode.md)                                                                   |
| `blur-placeholder`                       | [`case-studies/blurhash.md`](case-studies/blurhash.md)                                                                             |
| `bson`                                   | [`case-studies/bson.md`](case-studies/bson.md)                                                                                     |
| `curl`                                   | [`case-studies/curl.md`](case-studies/curl.md)                                                                                     |
| `diff`                                   | [`case-studies/diff.md`](case-studies/diff.md)                                                                                     |
| `domain-inspector`                       | [`case-studies/domain-inspector.md`](case-studies/domain-inspector.md), [`patterns/maps.md`](patterns/maps.md)                     |
| `fisheye-filter`                         | [`case-studies/fisheye-filter.md`](case-studies/fisheye-filter.md)                                                                 |
| `graphql-server`                         | [`case-studies/graphql-server.md`](case-studies/graphql-server.md)                                                                 |
| `handwriting-generator`                  | [`case-studies/handwriting-generator.md`](case-studies/handwriting-generator.md)                                                   |
| `hex-editor`                             | [`case-studies/hex-editor.md`](case-studies/hex-editor.md)                                                                         |
| `html-markdown`                          | [`case-studies/html-markdown.md`](case-studies/html-markdown.md), [`patterns/format-conversion.md`](patterns/format-conversion.md) |
| `image-compressor`, `image-converter`    | [`case-studies/image-codecs.md`](case-studies/image-codecs.md)                                                                     |
| `image-resizer`, any image tool's intake | [`case-studies/image-resizer.md`](case-studies/image-resizer.md)                                                                   |
| `image-to-text`                          | [`case-studies/image-to-text.md`](case-studies/image-to-text.md)                                                                   |
| `image-to-3d`                            | [`case-studies/image-to-3d.md`](case-studies/image-to-3d.md)                                                                       |
| `ip-globe`                               | [`case-studies/ip-globe.md`](case-studies/ip-globe.md)                                                                             |
| `json-server`                            | [`case-studies/json-server.md`](case-studies/json-server.md), [`patterns/growth-ceilings.md`](patterns/growth-ceilings.md)         |
| `mcp`, or any tool's MCP adapter         | [`case-studies/mcp.md`](case-studies/mcp.md)                                                                                       |
| `mic-tester`                             | [`case-studies/mic-tester.md`](case-studies/mic-tester.md)                                                                         |
| `mock-server`                            | [`case-studies/mock-server.md`](case-studies/mock-server.md), [`mock-server-studio.md`](mock-server-studio.md)                     |
| `keyboard-tester`                        | [`case-studies/keyboard-tester.md`](case-studies/keyboard-tester.md)                                                               |
| `mouse-tester`                           | [`case-studies/mouse-tester.md`](case-studies/mouse-tester.md)                                                                     |
| `my-ip`                                  | [`case-studies/my-ip.md`](case-studies/my-ip.md)                                                                                   |
| `land-measurement`                       | [`case-studies/land-measurement.md`](case-studies/land-measurement.md)                                                             |
| `link-preview`                           | [`case-studies/link-preview.md`](case-studies/link-preview.md)                                                                     |
| `number-to-words`                        | [`case-studies/number-to-words.md`](case-studies/number-to-words.md)                                                               |
| `photo-exif`                             | [`case-studies/photo-exif.md`](case-studies/photo-exif.md)                                                                         |
| `pdf-converter`                          | [`case-studies/pdf-converter.md`](case-studies/pdf-converter.md), [`patterns/format-conversion.md`](patterns/format-conversion.md) |
| `protect-pdf`                            | [`case-studies/protect-pdf.md`](case-studies/protect-pdf.md)                                                                       |
| `port-scanner`                           | [`case-studies/port-scanner.md`](case-studies/port-scanner.md)                                                                     |
| `qr`                                     | [`case-studies/qr.md`](case-studies/qr.md)                                                                                         |
| `refresh-rate-tester`                    | [`case-studies/refresh-rate-tester.md`](case-studies/refresh-rate-tester.md)                                                       |
| `rsa`                                    | [`case-studies/rsa.md`](case-studies/rsa.md)                                                                                       |
| `rsa-encrypt`                            | [`case-studies/rsa-encrypt.md`](case-studies/rsa-encrypt.md)                                                                       |
| `screen-tester`                          | [`case-studies/screen-tester.md`](case-studies/screen-tester.md)                                                                   |
| `screenshot-editor`                      | [`case-studies/screenshot-editor.md`](case-studies/screenshot-editor.md)                                                           |
| `short-links`, `shortener`               | [`case-studies/short-links.md`](case-studies/short-links.md)                                                                       |
| `signature-generator`                    | [`case-studies/signature-generator.md`](case-studies/signature-generator.md)                                                       |
| `sort`                                   | [`case-studies/sort.md`](case-studies/sort.md)                                                                                     |
| `speed-reader`                           | [`case-studies/speed-reader.md`](case-studies/speed-reader.md)                                                                     |
| `speed-test`                             | [`case-studies/speed-test.md`](case-studies/speed-test.md)                                                                         |
| `sql-formatter`                          | [`case-studies/sql-formatter.md`](case-studies/sql-formatter.md)                                                                   |
| `subdomain-lookup`                       | [`case-studies/subdomain-lookup.md`](case-studies/subdomain-lookup.md)                                                             |
| `text-to-speech`                         | [`case-studies/text-to-speech.md`](case-studies/text-to-speech.md)                                                                 |
| `url-parser`                             | [`patterns/derived-state-editors.md`](patterns/derived-state-editors.md)                                                           |
| `watermark-remover`, `ai-*`              | [`case-studies/watermark-remover.md`](case-studies/watermark-remover.md)                                                           |
| `webcam-tester`                          | [`case-studies/webcam-tester.md`](case-studies/webcam-tester.md)                                                                   |
| `zakat-calculator`                       | [`case-studies/zakat.md`](case-studies/zakat.md)                                                                                   |
| `timestamp`                              | [`hydration-and-platform-pitfalls.md`](hydration-and-platform-pitfalls.md)                                                         |

## Where new knowledge goes

When a change teaches something, it lands in exactly one of these:

1. **A rule the next author must not break** → a line in `CLAUDE.md`, plus its
   reasoning in the matching document here.
2. **A shape the next tool should copy** → `docs/patterns/`.
3. **A defect specific to one subsystem** → `docs/case-studies/`, in that
   subsystem's file.
4. **Nothing generalisable** → a comment at the line, and nothing here.

If you cannot decide between 2 and 3, ask whether a second tool would read it.
If yes, it is a pattern. If it only makes sense with that module's vocabulary in
your head, it is a case study.

Documentation ships with the code that caused it — see
[`workflow/documentation.md`](workflow/documentation.md).
