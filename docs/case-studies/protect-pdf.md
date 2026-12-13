# Protect PDF

`src/modules/protect-pdf/`. A PDF in, a password-protected PDF out — AES-256 or
AES-128, optional restrictions on what readers can do, and the finished file
re-opened with the reader's password before it is handed over.

Everything below was found by writing a file and trying to open it, usually with
three programs that are not ours. The headline: **the library writes files that
nothing can open, without a word of warning**, and the tool is mostly the set of
guards that stops it handing one over.

---

## Depend on QPDF, and read what it does

Decision tree 44: who reads the output? Somebody else — Acrobat, Preview, pdf.js,
Poppler, a court clerk's laptop. A wrong row is not one wrong row; it is a file
that will not open on a machine nobody can see. So the encryption handlers are
not written here.

| Candidate                       | Verdict                                                                                                              |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `@neslinesli93/qpdf-wasm`       | **Used.** QPDF 12.2 — the reference implementation — compiled to WebAssembly. ISC, no dependencies, no `new Worker`. |
| `mupdf`                         | AGPL-3.0. Not something a site that serves its own bundle can take on.                                               |
| `pdf-lib` and its encrypt forks | `pdf-lib` cannot encrypt; the forks are unmaintained since 2023 and the lightest one writes RC4, not AES.            |
| `@pdfsmaller/pdf-encrypt-lite`  | RC4 128-bit. The request was AES.                                                                                    |

It has no `new Worker`, which matters: the AVIF and OxiPNG packages each construct
one, and a worker constructor makes Turbopack open a nested compilation that
deadlocks `next build` (see [`image-codecs.md`](image-codecs.md)). QPDF's glue
does not.

## Its standard output is not where you would look

The glue ignores the usual `print` and `printErr` options and binds `console.log`
and `console.error` outright. The only way to read what QPDF said is to start the
module with `noFSInit` and call `FS.init(stdin, stdout, stderr)` with callbacks of
our own, each receiving one byte at a time. `engine.ts` does that, and decodes the
bytes as UTF-8 at the end.

In a Node host the module sets `process.exitCode` to QPDF's status before
throwing, so a refused password made whatever test runner or server hosted it
exit non-zero. CI saw this as `bun test` exiting 2 with every test passing.
Passing a `quit` option does not help, because this build ignores it. `engine.ts`
saves the host's code before `callMain` and puts it back afterwards. It restores
`0`, not `undefined`, because Bun ignores an assignment of `undefined`.

## One instance, shared, runs queued — and a fault that is real

The first design gave every run a fresh module, on the reasoning that no document
or password should outlive its run. It does not hold up. Under Bun, instantiating
the module over and over fails — `RuntimeError: Out of bounds memory access` — after
somewhere between twenty and forty instances, at a different count each time.

That was invisible at first, because the wrapper turned _any_ exception into "exit
status 2", which reads as a refused password. **A crashed engine was being reported
as a wrong password.** Only an `ExitStatus` is a result now; everything else is
rethrown.

Then the measurement that decides whether to worry. The same workload — encrypt a
tiny PDF with AES-256, re-open it with its own password, 150 times in a fresh
process, one shared instance — in each JavaScript engine:

| Engine                      | Processes | Cycles | Trapped | Unopenable |
| --------------------------- | --------: | -----: | ------: | ---------: |
| Node 22 (V8)                |         8 |  1,200 |       0 |          0 |
| Bun 1.1.38 (JavaScriptCore) |         8 |  1,200 |  1 proc |          — |

So it is JavaScriptCore, not QPDF and not the files: V8 never faulted once. Safari
runs JavaScriptCore, so the tool defends against it regardless of which browser
the author uses.

The defence is three layers, each of which exists because the one before cannot
catch everything:

1. **One shared instance** instead of a fresh one per run — 150 back-to-back runs
   without a fault, and less memory (about 110 MB against 165).
2. **`withFreshStart`** — a trap throws the instance away and runs the operation
   again, up to three times. Safe because every operation is deterministic and
   leaves its input untouched.
3. **Verification** — see below. This caught a _silent_ fault in testing: one file
   in eighty that QPDF wrote without complaint and that did not open.

After three failures the tool says `engine_failed`. It does not pretend.

## The file is opened again before it is handed over

QPDF will write a file that no password opens, and report success. A tool that
handed that over would have destroyed somebody's document and congratulated them.
So `protectPdf` re-opens its own output with the password it was written under —
and, when permissions are restricted, with the owner password too, since that is
the only thing that can change them — and a file that fails is written again from
a clean instance. Only after three failures is it refused as `verification_failed`.

The three limits below are all cases where verification would catch the problem
_after_ the fact. They are also checked _before_ it, so the reader hears "that
password is too long" rather than "something went wrong".

## The password rules, each one found by trying

Each limit was found by writing the file and opening it with QPDF, Poppler and
Ghostscript. None is in QPDF's documentation as an error; QPDF writes all of them.

- **AES-256 takes at most 127 bytes of UTF-8.** A 128-byte password produces a file
  that opens with _no_ version of it — not the whole thing, not the first 127. A
  document locked for good by a typed sentence. It is bytes, not characters: 42
  Bangla letters (126 bytes) work, 43 (129) do not, and an emoji is four.
- **AES-128 uses the first 32 bytes and ignores the rest.** A 33-character password
  opens with its first 32. Not an error, but a reader who thinks the tail counts is
  wrong, so a longer one is refused.
- **AES-128 is plain ASCII only.** `café` is written without a warning and then
  QPDF itself, Poppler and Ghostscript all fail to open the file. QPDF _does_ warn
  for Bangla ("looks like a Unicode password… most readers will not be able to open
  this") and writes it anyway.
- **An owner password equal to the open password makes restrictions do nothing**:
  opening with it grants owner rights. So restricting requires a different owner
  password, and if the reader leaves it blank one is generated (`crypto.getRandomValues`,
  rejection-sampled, look-alike characters removed) and **shown once** after the
  file is saved, because nothing else can recover it. An empty owner password with
  a non-empty open password is refused by QPDF itself as insecure.
- **Accessibility cannot be restricted.** `--accessibility=n` is "ignored for modern
  encryption formats", for AES-128 too. The row is shown, on, and disabled with the
  reason, rather than offering a switch that does nothing.

`checkPassword` holds all of this; `PASSWORD_LIMITS` is asserted against the
measured numbers.

## A password cannot go on a command line

The first version passed passwords as `qpdf --encrypt USER OWNER 256 --`. A password
beginning `-` is read as an option (`-dash`, `--help`: "unrecognized argument…
encryption options must be terminated with `--`"), and one beginning `@` as the
name of an arguments file (`open at: No such file or directory`).

QPDF's own job description — a JSON file (`--job-json-file`) — carries every
password as a string value and nothing else. Spaces, quotes, backslashes, `=`, `%`,
commas, Bangla, emoji, and all of the above round-trip. The job file is written into
the engine's virtual file system and unlinked when the run ends; the passwords never
become part of a process argument list.

## What the permissions actually map to

Found by denying each right alone and reading `--show-encryption`, not from the
manual:

| Switch             | QPDF option      | Report line that changes                       |
| ------------------ | ---------------- | ---------------------------------------------- |
| Print              | `print: none`    | print low resolution **and** high resolution   |
| Print full quality | `print: low`     | print high resolution                          |
| Copy               | `extract: n`     | extract for any purpose                        |
| Edit               | `modifyOther: n` | modify other (+ the derived "modify anything") |
| Annotate           | `annotate: n`    | modify annotations                             |
| Forms              | `form: n`        | modify forms                                   |
| Assemble           | `assemble: n`    | modify document assembly                       |

"Modify anything" is derived — it goes off when any of the three modify bits does —
and is deliberately not read. `print` has three states, so it is the _pair_ of print
switches that decides it, and high-quality printing without printing is not a state a
reader can be in.

Restrictions are **advisory**. A viewer that chooses to ignore them can. The open
password is what keeps the content private; the page and the FAQ both say so.

## QPDF's words are the interface, so the tests pin them

`--requires-password` and `--is-encrypted` do not behave as documented here — both
returned 2 for an encrypted file — so the tool classifies files by `--show-encryption`
instead: `File is not encrypted`; an `R = …` report; or a refusal. The refusals are
told apart by their text (`invalid password`, `can't find PDF header`), because exit
status 2 covers a wrong password, a file that is not a PDF and a file too damaged to
read alike. `classifyFailure` and `parseEncryptionReport` are tested against output
captured from the pinned QPDF, so an upgrade that rewords a message fails loudly
instead of reclassifying every wrong password as a damaged file.

## The cross-checks that were not us

`pdfinfo`, `pdftotext` (Poppler 24.02) and Ghostscript 10.02 are independent
implementations. The tests that use them skip where they are not installed, and say
so; here they ran.

- Poppler opens AES-256 and AES-128 files, refuses the wrong password, and reports the
  restrictions we wrote (`print:no copy:no change:no addNotes:yes`). It reports
  AES-256 as `AES-256` and AES-128 as plain `AES` — it numbers only the one.
- **Poppler's command-line tools cannot carry a password over 32 bytes**, and that has
  nothing to do with PDF: a 33-character ASCII password fails there too, while
  Ghostscript opens 127. That cost an afternoon as "Poppler rejects Bangla passwords",
  which it does not — 15 bytes of Bangla opens, 39 bytes of Bangla does not. The
  Poppler tests stay inside 32 bytes and Ghostscript covers the longest allowed
  passwords (127 ASCII, 42 Bangla letters, 31 emoji).
- Ghostscript, given a wrong password, asks for another on its standard input and
  waits forever. The helper closes stdin and sets a timeout.

## What is not verified

- **A production build.** The engine runs under `bun test`, where `new URL(…,
import.meta.url)` is a `file:` URL the Node branch of the glue reads from disk. In a
  browser the same expression is an asset URL Turbopack emits into `.next/static`
  (which the service worker's build manifest then precaches). Whether Turbopack
  follows that relative path into `node_modules`, and whether the `fs`/`path` alias in
  `next.config.ts` is enough for the glue's guarded `require`s, is read from the Next
  docs and not yet seen working. It needs one `next build` and one look in a browser.
- **Safari.** The fault above is JavaScriptCore's, and Safari is the browser most
  likely to meet it. The retry and verification are the defence; nobody has watched
  them work there.
- **Very large files.** `MAX_PDF_BYTES` is 50 MB because the file is held in memory
  three times; the engine's own ceiling was not probed.

## Deliberately not here

- **Removing a password.** This adds protection or replaces it (given the current
  password). Removing it is a different tool.
- **Permissions without an open password** — an empty user password with an owner
  password. A legitimate PDF, but a form that makes "password" optional makes
  "I forgot to type one" a successful export.
- **MCP.** The tool's promise is that neither the document nor the password leaves the
  tab; an adapter would carry both through a model and onto this deployment. The
  reason is recorded in `mcp/tools/index.ts`.

## Related

- [`../testing.md`](../testing.md#verifying-against-something-that-is-not-you)
- [`text-to-speech.md`](text-to-speech.md) — the document reader this tool's neighbour
  (Extract Information) shares.
- [`image-codecs.md`](image-codecs.md) — the other WebAssembly engine, and the build
  deadlock this one avoids.
