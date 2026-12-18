# Plan: Handwriting Generator v2 — a page that can be trusted

Status: **in progress** — drafted 2026-12-18 from measurements on the code at
`fbbe9ef`, and extended the same day with a run over 396 public handwriting
pictures and 77 calls to the AI reader (section 3.7), and with a look at the
real page in a browser (section 3.8). Phases 0, 8c, a crude 5a and most of 0.5
are implemented and uncommitted; see **Progress** below for what was done, what
it measured, and what is next.

**Read sections 3.7 and 3.8 first.** The public run changed the order of work:
on real phone photos the tool loses most of the writing before the AI's mistakes
even matter, so Phase 0.5 now comes before everything else. The browser run
added two things to the front of the queue: the page freezes for up to ten
seconds while it reads, and it never tells the reader that a page failed.

## Progress (2026-12-18, uncommitted)

**Done, with tests:**

- **Phase 0 — harness.** `scripts/handwriting-eval.ts [folder] [--json] [--quick]`
  runs the synthetic cases and any folder of `<name>.png|jpg` + `.txt` (+ `.lang`)
  pairs, and prints pieces, kept, M8, poor, M7 and the worst M1 per damage model.
  The damage models and the comparison live in `tests/evaluation.ts`, with today's
  bars in `tests/evaluation.test.ts`.
- **0.5a — the crash.** Every `Math.min(...)`, `Math.max(...)` and `push(...)`
  over pixels in the two readers and the row finder now goes through
  `domain/extent.ts`. JavaScriptCore (Bun, Safari) overflows the stack near 100k
  arguments; V8 does not, which is why Chrome never showed it.
- **8c — the reading moves off the main thread.** `workers/reader-worker.ts`
  behind `components/use-read-engine.ts`; a failed worker falls back to the page
  and logs `handwriting.worker_failed`. A defect in reading is
  `reader_failed`, never blamed on the photo.
- **5a (crude) — say when a photo was read badly.** `domain/photo-yield.ts`:
  fewer than a third of the pieces kept is `poor`. The photo step says so, and
  the workbench has a **Letters from the photo** switch to fall back to the
  ready-made hand.
- **0.5b — rules.** `domain/rules.ts` rewritten: a rule is followed across the
  page, must sit on a lattice of even pitch, and only thin ink within its own
  thickness is erased. With a thin pen, writing lost to rule removal fell from
  22–34% to at most 1%; kept letters went from 23–37 of 47 to 44–47.
- **0.5d — tilt and sideways.** Tilt is searched to ±45° (`levelPage` shears
  below 8°, rotates above). `sidewaysRatio` says when rows run up the page
  (threshold 1.6); the photo step says so and offers **Turn**
  (`use-picture-intake.ts` gained `turn()`; `turnClockwise` in `tools/domain/pixels.ts`).
- **0.5e — Bangla rows.** Finding 5 of 3.7 was wrong in direction: rows were
  over-found (146 of 150 pages had more rows than lines — the bottoms of a
  line stack up like a headline). `findHeads` now keeps one row per band of
  ink, with the band pitch from the ink profile's autocorrelation and only
  writing-sized pieces counted. Rows equal transcript lines on **87 of 150**
  pages, up from 2 (target 85% not yet met). `lineCount` reports the two counts
  beside the photo when they differ by two or more.
- **0.5c, half — `not_only_writing`.** `strayInkShare` (ink in pieces off the
  picture's edge or taller than 25 pen widths) above 0.25 warns the reader. On
  40 public English pages the 9 it flags all kept at most 22% of their letters;
  no page that kept 37% or more scores above 0.10.
- **0.5f, English only — consensus gate.** `consensusOf` in `domain/prints.ts`
  judges a letter against the other copies of it in the same photo, never more
  strictly than the fixed bar. English kept letters on 40 public pages: 16.3% →
  19.3%; of 88 added on one page, about 5 were wrong (mostly crossed-out
  blobs). **Not used for Bangla:** there it removed more right parts than wrong
  (26% → 23% on 20 pages), and with a 0.03 margin only about 60% of what it
  added was right.

- **Specks under letters' names.** Seen in the browser on a sideways page with
  binder rings: specks of 4–21 px were kept as w, o, r and written at letter size
  as dark blocks. `domain/speck.ts` now refuses any letter smaller than 3.5 pen
  widths, except punctuation and marks; on three good public pages it refused
  nothing.

- **Lone letters of a poor read.** After the specks, the same page still wrote
  a wrong i, s and t, each found once or twice. `trustedInPoorRead` in
  `domain/photo-yield.ts`: in a photo that is `poor`, a letter is written with
  only when at least 3 copies of it were kept. That page now writes nothing from
  the photo; two good public pages keep all their letters (291 and 40).

**Baseline M8 before this work** (public pages, quick harness): English median
0.14 (140 of 152 `poor`), Bangla median 0.12 (105 of 150 `poor`).

**What actually loses English letters** (gate probe, 25 public pages): 47% of
the letters are in words the alignment never measured (`MIN_FOUND` or a word
split over two lines) — the gate is not the main loss. That is 3c's
line-by-line alignment and the crop step, which are the next things to do.

**Next:** section 5, three steps.

**Not checked in a browser:** the Turn button, the sideways, line-count,
not-only-writing and poor-photo warnings, the Letters from the photo switch,
the worker in a real browser, light and dark, Bangla, narrow widths.

This is a working plan, not handbook reasoning. When a phase ships, its lasting
reasoning moves into
[`docs/case-studies/handwriting-generator.md`](../case-studies/handwriting-generator.md)
(rule 46), and this file is updated or deleted.

The plan is written so that someone with no memory of the earlier work can
carry it out. Read sections 1 to 4 before touching code; they say what is wrong,
with numbers, and what "done" means. Sections 5 onward are the work, one phase
per change.

---

## 1. What was asked for

> "with the ai it's not able to properly construct the hand written copy, there
> is always issues. i want it to 100% practical and solid and correct, manage
> the joined, in bengali also manage the proper connection, when a letter is
> missing and need to generate the text know user about it too."

Four demands, then:

1. A page built from words the AI read must not come out wrong.
2. Joined (cursive) writing must look joined in the output.
3. Bangla must connect properly: one headline per word, marks in their places.
4. When a letter is not in the photo and has to come from somewhere else, the
   reader is told clearly.

### What "100%" can honestly mean

No reader of a photograph is right every time, and no cutter of joined ink is
either. A plan that promises "never wrong" by tuning thresholds would be
promising something it cannot measure. This plan promises something that can be
tested instead:

- **A letter is written from the photo only when it has been verified.** A
  letter that is merely probable is held back and shown for review.
- **Everything not verified comes from a font matched to the hand, and is
  disclosed** — in a list, with counts, and as a tint in the preview.
- **There is a path with no guessing at all**: a printed sheet with a box per
  letter (Phase 7), where the label of every sample is known for certain.

Under that definition a wrong letter can still be cut, but it cannot reach the
page silently. That is the property the phases below build and measure.

---

## 2. How the tool works today

```
photo → rescale (WORK_EDGE 2000, MAX_ENLARGE 4) → cleanPhoto
      → words: typed  |  Tesseract in the tab  |  "Read with AI" (server action)
      → matcher: readLatin (latin-read.ts)  or  readBangla (bangla-read.ts)
      → relabelPage → samplesOf → mergeSamples (several photos)
      → layoutDocument / createWriter → inkPage → layOnPaper → PNG / PDF
```

Everything lives in `src/modules/handwriting-generator/`. The files that matter
for this plan:

| File                                                                          | Lines    | What it does                                                                                          |
| ----------------------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------- |
| `domain/latin-read.ts`                                                        | 704      | English: aligns ink pieces to the transcript, cuts joined words, gates each letter (`DOUBTFUL 1.05`). |
| `domain/align.ts`                                                             | 401      | `traceTranscript`: the alignment the English cutter starts from.                                      |
| `domain/bangla-read.ts`                                                       | 1036     | Bangla: rows from headlines, parts matched to prints, gate (`DOUBTFUL 1`, `fitsWidth`, `looksAlike`). |
| `domain/headline.ts`                                                          | 201      | `findHeads`: headline rows and `body`, the height everything in Bangla is scaled by.                  |
| `domain/bangla-parts.ts`                                                      | 169      | `partsOf`, `spellWith`, `isSign`: how a Bangla cluster is cut into written pieces.                    |
| `domain/samples.ts`                                                           | 163      | `liftLetter`: one letter of the photo becomes a `GlyphSample`, scaled to `SAMPLE_X_HEIGHT 32`.        |
| `domain/font-hand.ts`                                                         | 177      | Letters the photo lacks, drawn from a handwriting font and thickened to the pen.                      |
| `domain/letters.ts`                                                           | 81       | `lettersToBorrow`, `spellerFor`, grid edits (relabel, join, split).                                   |
| `domain/writer.ts`                                                            | 212      | Places samples into words and lines; redraws the Bangla headline as one stroke.                       |
| `domain/ai-request.ts`, `actions/read-with-ai.ts`, `validation/ai-reading.ts` | —        | The AI reader: prompt, schema (`lines: string[]`), Turnstile, quota, shared vision worker.            |
| `components/use-written-pages.ts`                                             | 120      | Builds the pages; returns `borrowed`, `missing`, `cut`, `fontFailed`.                                 |
| `components/handwriting-workbench.tsx`                                        | 603      | The island. Status strips for borrowed and missing letters are around lines 486–530.                  |
| `components/photo-step.tsx`, `components/letter-grid.tsx`                     | 521, 149 | Photo intake, the transcript box, the two read buttons; the grid of found letters.                    |

Several photos are already supported (`mergeSamples` over `settledPhotos` in the
workbench). The tool has no MCP adapter by design — it needs pixels — and is
listed in `src/modules/mcp/domain/surfaces.ts`.

---

## 3. What was measured

Sections 3.1 to 3.6 come from an offline harness that runs the real domain code
on two photographs with correct transcripts: an English bookhand (375×454
source, 406 letters) and a real Bangla note (335×597 source, 174 pieces).
Section 3.7 comes from the same harness run over public collections, with the
AI reader called for real. The harness is described in the appendix because the
scratch copy will not survive.

**Not measured:** nothing was looked at in a browser, and the recogniser that
runs in the tab (Tesseract) was not part of the public run.

### 3.1 The gate lets wrong letters through when the words are wrong

The transcript was damaged on purpose — a share of its letters replaced at
random, three seeds — and the letters the matcher kept were compared with the
ones it keeps from the correct transcript.

| Letters wrong in the text | Bangla: kept | Bangla: kept under a wrong name | English: kept | English: kept under a wrong name |
| ------------------------- | ------------ | ------------------------------- | ------------- | -------------------------------- |
| 0%                        | 120          | —                               | 392           | —                                |
| 5%                        | 122          | 4.7 (3.9%)                      | 364           | 4.0 (1.1%)                       |
| 10%                       | 111          | 5.3 (4.8%)                      | 334           | 6.7 (2.0%)                       |
| 20%                       | 115          | 15.7 (13.7%)                    | 273           | 13.3 (4.9%)                      |
| 30%                       | 111          | 21.7 (19.5%)                    | 241           | 26.0 (10.8%)                     |

The Bangla gate keeps about the same number of letters whatever the transcript
says. Each wrongly named letter is then reused every time that letter is
written. With a reader that gets one letter in five wrong on handwriting, one
sample in seven on the page is a different letter from the one asked for. **This
is the "always issues" the request describes**, and it is the main finding.

For scale: Tesseract measured about 0.5% wrong letters on clear print, about 5%
on the bookhand and more than 50% on joined cursive. The AI reader, measured in
3.7, gets a median of 17% of the letters wrong on English pages and 38% on
Bangla pages.

### 3.2 Bangla letters from the photo are stored too small and float

`findHeads().body` is the median length of the hung uprights (the stroke of া).
In the real photo that is 47 px, but a plain consonant (ক ত ম ব ন ল স প দ) is
34 px tall and ends 16 px above the line the code calls the baseline. So:

- photo letters are scaled as if they were 47 px tall, and come out at 0.72 of
  the intended size, hanging above the line;
- font letters are drawn at the intended size and sit on the line, so they look
  1.3 times bigger than the handwriting beside them.

Confirmed by experiment: moving each letter's guide to the measured values
(`baseline − 16`, `xHeight = 34 / BANGLA_BODY`) makes the page one size with
every letter on its line.

### 3.3 Borrowed letters look printed

|                     | From the photo | From the font |
| ------------------- | -------------- | ------------- |
| Tone of the ink     | 180–200        | about 230     |
| Solid pixels        | 50–60%         | 80–87%        |
| Pen width (samples) | 4.65           | 5.77          |

`font-hand.ts` says it itself: "A font can be thickened and not thinned." When
the font is heavier than the pen, nothing brings it down. Stretching the levels
of the photo samples in the same experiment made them solid and closed most of
the gap in tone.

### 3.4 A whole cluster is borrowed for one missing mark

`spellWith` writes a cluster in parts only when the photo owns every sign in
it. One missing sign and the whole cluster comes from the font, in most cases
although the consonant is in the photo: `বাং`, `খুঁ`, `বঁ`, `ব্য`, `ন্য`, `ভ্র`, `ফ্র`,
`ন্ট`, `ম্ব` all came whole from the font in the two test texts. Half a word is
hand, half is print.

Below-marks and above-marks (ু ূ ৃ ঁ, reph, ্য, ্র) are not in `SIDES` at all, so
`কু` is one label that is only reusable when exactly `কু` is written again.

### 3.5 The headline is drawn twice

Samples keep the bit of headline that was cut out with them, and the writer
then draws one stroke over every run of `hasHeadline` units at
`baseline − BANGLA_BODY · size`. Because of 3.2 the two are at different
heights, so a word shows two lines, or a line with steps in it.

### 3.6 Smaller defects

- Stray specks in 2 of 120 Bangla samples (ink of a neighbour above or below).
- The danda and punctuation sit too close to the word before them.
- English: digits and punctuation from the font look typeset beside the hand; a
  few `i` come out without a dot; **the joined look is not reproduced at all** —
  letters cut from joined words are set apart with a gap.
- Reading runs on the main thread: about 1.8 s for the English page and 1 s for
  the Bangla page on the development machine, longer on a phone.
- The Bangla photo is 335 px wide and is enlarged 3.35 times before anything
  reads it. Nothing tells the reader that a closer photo would do better.
- The notice for borrowed letters is one low-key strip (`statusBorrowed`, tone
  `idle`) under the page, capped at 24 entries (`MAX_LISTED`), with no counts,
  nothing in the preview, and nothing the reader can do about it.

### 3.7 What 396 public pictures showed

Three public collections with their own transcripts were run through the real
domain code, and the AI reader was called on a spread of them. The appendix
says how to repeat it.

| Set          | Source (Hugging Face dataset)                            | Pictures | What they are                                     |
| ------------ | -------------------------------------------------------- | -------- | ------------------------------------------------- |
| English      | `radhakrishnadeshpande/gnhk-pagelevel` (GNHK, CC BY 4.0) | 152      | Phone photos of notes: ruled paper, clutter, tilt |
| Bangla pages | `radhakrishnadeshpande/BN_HTR` (BN-HTRd)                 | 150      | Scanned full pages on plain paper, 150 writers    |
| Bangla lines | `ashrafulsohan/bengali-handwritten-text` (CC BY-NC 4.0)  | 94       | One to six lines each, close up                   |

**The headline number.** With the _correct_ text typed in, the matcher keeps:

| Set          | Letters kept ÷ letters on the page (median) | Pages under 20% | Pages over 60% |
| ------------ | ------------------------------------------- | --------------- | -------------- |
| English      | 14%                                         | 104 of 152      | 1              |
| Bangla pages | 12%                                         | 101 of 150      | 19             |
| Bangla lines | 38%                                         | 14 of 94        | 25             |

A hand read from a typical English photo owns 18 distinct letters, and 71% of
the distinct letters of a pangram have to be borrowed. The two photographs the
tool was tuned on (392 of 406 kept) are not what people upload.

**Why, in the order the pipeline meets it:**

1. **A crash.** `Math.min(...levels)` in `latin-read.ts` (`measureWord`,
   line 143) throws `RangeError: Maximum call stack size exceeded` when one
   piece of ink is very large — a shadow, a finger, the edge of a book. It happened on one of 168 photos, while that photo was the wrong way up. The module spreads an array into
   `Math.min`/`Math.max` in 23 places (`bangla-read.ts` 7, `latin-read.ts` 6,
   others 10); every one that can receive pixels is the same defect.
2. **Ruled paper.** `removeRules` (`domain/rules.ts`) calls any ink up to
   `max(4, length / 300)` pixels thick "thin", and a pen stroke at working size
   is 3–7 pixels. A stroke that touches a printed line through any ink then
   inherits the line's score and is erased with it. On a neat hand on red-ruled
   paper the bottoms of `o e a u` went, and the written page was unreadable.
   45 of 152 English pages lose more than 15% of their ink to this step, 17
   lose more than 40%, and those 17 keep 4% of their letters.
3. **Everything that is not the page.** Carpet, a hand holding the notebook,
   the dark border of a scan and printed headings all become ink. 57 of 152
   English pages have more than 2% of their ink in pieces far larger than a
   word. There is no way to crop.
4. **Which way is up.** `findTilt` corrects up to 8°. 10 of 168 photos had lines
   slanted 20–70° and were unusable; a sideways or upside-down photo gives
   almost nothing and no message. (Many pictures in the English set are stored
   sideways with stale orientation data, so the figures above were taken after
   turning each page the right way; the tool itself honours EXIF, which covers
   most phone uploads but not all.)
5. **Bangla rows are found from headlines only.** `findHeads` needs a
   continuous headline. Writers who break it letter by letter — about two in
   three in this collection — lose most of their rows: on one page 4 of 19 rows
   were found. The transcript is then poured over the rows that were found, so
   the first row is named with the words of the first two lines, and nothing
   passes the gate. This is why Bangla coverage is split in two: 101 pages
   under 20%, 37 pages over 40%, almost nothing between.
6. **The English gate is tuned to one neat hand.** On the 38 English pages
   whose transcript runs plainly top to bottom, the dataset's word boxes show
   where each letter really is. The matcher gives a name to 94% of the letters,
   and three in four of the ones it then throws away were in the right place:

    |                                 | Share of all letters on the page |
    | ------------------------------- | -------------------------------- |
    | Kept, and in the right place    | 19%                              |
    | In the right place, thrown away | 49%                              |
    | Kept, in the wrong place        | 2% (9% of what is kept)          |

    So the gate is too strict and too loose at once. It rejects on absolute
    thresholds (`DOUBTFUL`, `ODD_WIDTH`, `looksAlike` against a print) that a
    real hand rarely meets, and still passes one wrong letter in eleven. 10 of
    those 38 pages are mostly misaligned even with the right text.

7. **Notes are not always one column.** On 91 of 129 English pages the
   transcript's line order is not simply top to bottom (tables, side notes, two
   columns). There only 54% of the kept letters are on the right word.
8. **The Bangla size error goes both ways.** On the owner's photo the body was
   assumed too large (0.72, section 3.2). Here it is assumed too small: the
   measured body is 1.16 times the assumed one at the median, and 100 of 122
   pages are off by more than 10%. The first guess cannot be trusted in either
   direction.
9. **Time.** A Bangla page takes 3.4 s at the median and 6.8 s at the 90th
   percentile, 9.5 s at worst, on the main thread of a laptop.

**The AI reader**, on 75 pictures (2 more were trial calls):

|                                             | English pages | Bangla pages | Bangla lines |
| ------------------------------------------- | ------------- | ------------ | ------------ |
| Asked                                       | 30            | 30           | 15           |
| No usable answer                            | 2             | 4            | 0            |
| Letters wrong, median (letters only)        | 17%           | 38%          | 20%          |
| Letters wrong, best quarter / worst quarter | 4% / 28%      | 25% / 45%    | 12% / 26%    |
| Words wrong, median                         | 39%           | 64%          | 45%          |
| Same number of lines as the transcript      | 14 of 28      | 22 of 26     | —            |
| Seconds, median / 90th percentile           | 4 / 34        | 7.5 / 77     | 1.3 / 3      |

- Its mistakes are **whole words replaced by other real words** (`বাতি নিভিয়ে`
  read as `কাটি নিড়িয়ে`, `গর্বে ওঠে` as `গায়ে তরে`), plus dropped words at the
  end of a line. Letter-by-letter noise is the wrong model for it.
- The 4 Bangla failures were all `answer_truncated`: the model ran to
  `AI_MAX_TOKENS` for 47–84 s, cost 114 neurons each, and returned nothing
  usable. Dense pages at 1536 px leave letters about 23 px tall.
- The 2 English failures were `upstream_unavailable`, one of them the full
  90 s timeout.
- 3 of 28 English answers contained LaTeX (`$\rightarrow$`) for a drawn arrow.
- Close-up lines read almost twice as well as whole pages (20% against 38%),
  which is the case for sending line strips.

**What the matcher does with the AI's words**, on 11 Bangla pages it reads well
with the correct text: 3,099 letters kept, of which 67.7% are the same letter in
the same place as with the correct text, **16.7% carry a wrong name**, and
15.7% are cut differently. On the English pages 6.2% carry a wrong name and 45%
are cut differently. A page written from such a hand has plainly wrong letters;
one was rendered and looked at, and words came out as other words.

Even the page written from the _correct_ text of a well-read Bangla hand had
misshapen and wrong letters, so the comparison above understates the errors:
its reference is the matcher's own output, not the truth.

### 3.8 What the tool did in a browser

The same day, seven of the public pictures were put through the real page in
Chrome, on a production build the owner was running locally (desktop, dark
theme, 1536 px wide). This is the only part of the plan that saw the canvas,
the real fonts, the in-tab recogniser and the interface. Seven pictures is a
look, not a measurement; the counts below agree with the harness wherever both
ran the same picture.

| Picture                           | Words from     | Pieces kept | Longest freeze | What came out                                                            |
| --------------------------------- | -------------- | ----------- | -------------- | ------------------------------------------------------------------------ |
| English note, plain paper         | Find letters   | —           | 0.6 s          | Refused: "this handwriting is too hard for it"                           |
| English note, plain paper         | Read with AI   | 24 of 107   | 0.5 s          | Words nearly perfect in about 10 s; written page has wrong letters       |
| English page, neat, red rules     | typed, correct | 111 of 461  | 2.9 s          | Page mangled ("lmwm fox jmps mv the lazy dvy")                           |
| The same page turned on its side  | typed, correct | 17 of 75    | 0.7 s          | 17 meaningless pieces accepted, no word about the photo being sideways   |
| The photo that crashed the reader | typed, correct | 142 of 935  | 1.2 s          | No crash in Chrome; smudges labelled as letters                          |
| Bangla line, close up             | Find letters   | —           | 0.2 s          | Refused, same message                                                    |
| Bangla line, close up             | Read with AI   | 31 of 37    | 0.3 s          | Three words read wrong, pieces kept anyway, page written                 |
| Bangla page with a headline       | typed, correct | 484 of 625  | **10.3 s**     | Mostly readable; several wrong or broken letters                         |
| Bangla page without a headline    | typed, correct | 62 of 624   | 2.5 s          | Nonsense, presented as the reader's handwriting                          |
| No photo at all                   | —              | —           | —              | Clean, legible page in the ready-made hand: the best output the tool has |

What that adds to sections 3.1 to 3.7:

1. **The tool never says that a page failed.** The Bangla page without a
   headline kept 62 of 624 pieces and wrote `আমার সোনার বাংলা` as shapes that
   cannot be read. The only message on screen was the list of letters taken from
   the font, which by naming twenty clusters implies that everything else is the
   reader's own and fine. The sideways page, the ruled page and the smudge page
   were the same: a number in a tab label ("Not used (793)") and nothing else.
   The reader sees a bad page and no reason. This is the complaint the plan
   started from, and it is worse than the harness numbers suggested, because the
   page without any photo is good. A written page was looked at for five of the
   pictures; on three of them the photo made it worse than the ready-made hand
   would have, and on the Bangla page with a headline it was readable but not
   clean.
2. **The page freezes while it reads.** One uninterrupted task of 10.3 s on the
   Bangla page with a headline, 2.9 s and 2.5 s on the other dense pages, on a
   desktop machine. No progress is drawn during it because nothing can be. A
   phone was not tried and is unlikely to be faster. Phase 8c was last in the
   order; it should not be.
3. **Find letters with an empty box refused both pictures it was given**, one
   English and one Bangla, with the same message. Two pictures cannot say how
   often it works, but on ordinary handwriting the in-tab recogniser is not a
   path a reader can rely on, and the hint under the box ("Left empty, the tool
   reads the photo first") promises more than it did here.
4. **The crash of 3.7 did not happen in Chrome.** The same photo and text ran
   to the end with no error. The spread calls that overflowed the stack under
   Bun are within V8's limit at this size. Bun runs on JavaScriptCore, which is
   also Safari's engine, so the crash is most likely to appear on iPhones and
   iPads. That was not tried. Phase 0.5a stands.
5. **Wrong AI words become kept letters with one amber line of warning.** On the
   Bangla line the AI read `রানু` as `বাবু`, `বেনু` as `বেণু` and `করলো` as
   `করল`. The tool kept 31 of 37 pieces from that reading and wrote the page
   at once. The amber notice asks the reader to fix the words and press Find
   letters again, but nothing holds the page back until they do (Phase 3).
6. **Letters cut from the photo are worse than the font letters beside them.**
   On the English pages the hand's own letters came out as fragments (an `f` as
   two dashes, an `r` as a dot, an `a` that reads as `K`) while the borrowed
   ones were legible and larger. On the Bangla page with a headline the words
   were mostly right, with stray tall strokes above the headline, `চিরদিন`
   missing its second vowel sign, and `ফিরে` drawn with a floating piece of
   headline where the `ফ` should be.
7. **The list of borrowed letters is easy to miss and sometimes cut short.** It
   is one small grey line under the page; with many borrowed clusters it ends in
   an ellipsis, so the reader cannot see the rest. It named `নু` as borrowed for
   `মানুষ` on a page whose hand has both `ন` and `ু` (section 3.4, seen live),
   and it named `বঁ`, a cluster the reader never typed (the text has `বাঁ`).
8. **The line under Find letters never changes.** After every successful read it
   still said "Press Find letters to read the photo."
9. **In the review grid, right letters are marked as not used.** On the neat
   ruled page, clean and correctly labelled letters stood with an amber edge
   next to pieces of the printed rules that were kept as letters.

No script error and no unhandled rejection was recorded in any run. The light
theme was looked at once, at the top of the page, and looked right.

What follows from it, by phase:

| Finding | Where it is dealt with                                                                           |
| ------- | ------------------------------------------------------------------------------------------------ |
| 1       | Phase 5 (coverage report), 8d (photo warnings), 0.5d and 0.5e (the causes). 5a moves up: see §6. |
| 2       | Phase 8c, moved up: see §6.                                                                      |
| 3       | Phase 0: add the in-tab recogniser to the harness as a third source of words, and measure it.    |
| 4       | Phase 0.5a, plus one run on Safari before it is called done.                                     |
| 5       | Phase 3.                                                                                         |
| 6       | Phases 0.5b, 1 and 2.                                                                            |
| 7       | Phases 2a and 5b.                                                                                |
| 8, 9    | Phase 6; finding 9 is the gate of 0.5f seen from the interface.                                  |

---

## 4. Rules for whoever implements this

`CLAUDE.md` and `AGENTS.md` apply in full; these are the ones this work will
press on.

- **One phase, one change.** Each phase ends with the four checks green and is
  handed over uncommitted. Never commit, branch, push or open a PR (rule 14).
- **No refactor and behaviour change in the same pass.** Phase 8a moves code
  without changing a test's expectation; if a test has to change, stop.
- **Domain first, with tests, before UI** (rule 26). `domain/` stays
  framework-free (rule 3).
- **Never `any`, never a disabled rule** (rule 5). No `console.*` (rule 17).
- **Both catalogues together** (rule 7), message keys from literal unions, and
  every refusal keeps its own name (rule 28).
- **No headless browser, dev server or build without asking that time**
  (rule 13). Say plainly what was not looked at in a browser (rule 19).
- **Surfaces** (rule 20a): the tool stays outside MCP. When its description or
  FAQ changes, run `bun scripts/build-vscode-manifest.ts` and add a line under
  `## Unreleased` in `packages/vscode/CHANGELOG.md`. Never bump the version,
  never run the register or release scripts.
- **Docs ship with the code** (rule 18): the case study, the FAQ answers in
  `en.json` and `bn.json`, and `example.env` if a variable is added. Leave
  `README.md` alone unless the tool's name changes.
- **No privacy or disclosure banner.** AI stays on the free tier.
- **No new dependency without asking.** `sharp` is in `node_modules` only
  because Next brings it; see Phase 0.
- Paper and ink colours on the canvas are the one allowed raw-colour exception
  and each needs its comment (rule 24).

Checks, every phase:

```bash
export PATH="$HOME/.nvm/versions/node/v22.17.0/bin:$HOME/.bun/bin:$PATH"
bun test
NODE_OPTIONS=--max-old-space-size=4096 bunx tsc --noEmit      # never filter the output
bunx eslint .
bunx prettier --check "src/**/*.{ts,tsx,css,json}"
bunx tsc -p packages/vscode --noEmit
```

plus the locale parity script in `.claude/skills/add-tool/SKILL.md`. Known
failures that predate this work: 4 tests and 2 errors in `packages/vscode`
(esbuild / PDF font directory) and `runBounded`.

---

## 5. Remaining work — about 30 minutes

Every phase that was listed here before has been cut to what serves the four
demands of section 1 most directly and fits in one short session. Where sections 3 and 4 name a "Phase", they mean the longer plan this replaced;
only the steps below are planned. Each step ends
with its tests green; the checks run once, at the end.

### Step 1 — Match each line of text to its own row (demand 1)

When the rows found equal the non-empty lines of the text, align each line
with its row alone, in both readers, so one misread word cannot slide every
letter after it. Otherwise align the whole page as today.

**Done when:** a test shows a wrong word in one line leaves the next line's
letters right, and English kept letters on the 40-page sample rise above 19.3%.

**Outcome (2026-12-18):** built (`pathByLines` in `domain/align.ts`) and guarded
by a test, but **not met**. On 15 public English pages the kept share was the
same with and without it (921 of 4275, 21.5%): the English row finder never
found exactly as many rows as the text had lines, so it never engaged. The
synthetic test passes with the old whole-page path too, so it guards, it does
not prove. What would make it count: English rows found from the ink profile,
as 0.5e did for Bangla. Not done for the Bangla reader.

### Step 2 — Say plainly which letters are not from the photo (demand 4)

In `components/handwriting-workbench.tsx`: the borrowed and missing letters are
listed above the page rather than under it, with how many of the page's letters
came from the photo, and the cap of 24 (`MAX_LISTED`) is removed.

**Done when:** both catalogues match key for key and the counts come from
`layout` alone.

**Outcome (2026-12-18):** done. Borrowed and missing letters are listed above
the page in the warning tone, uncapped, with "N of the M letters your text
uses" (`lettersNeeded` in `domain/letters.ts`). Not seen in a browser.

### Step 3 — Checks and one measurement

`bun test`, `tsc`, `eslint .`, `prettier --check`, the extension's `tsc`, locale
parity; then the harness on 10 public pages per language against the baseline
in **Progress**.

### Left out of the 30 minutes

Said plainly, so it is not mistaken for done: joined writing in the output
(demand 2) and one headline per Bangla word (demand 3) stay as they are today.
So do the crop step, the review screen, the boxed practice sheet, practice
lines and the split of the big readers. The `not_only_writing` and sideways
warnings already tell the reader to retake a photo that needs a crop.

---

## 6. Not checked while writing this plan

- The browser was used for seven pictures only (3.8), in Chrome on a desktop,
  English interface, dark theme. Everything else about how a page looks comes
  from renders made by the harness, which draws font glyphs with librsvg rather
  than a canvas and falls back to a single font face.
- Not looked at in a browser: a phone or any narrow width (the window could not
  be made narrower from the test session), Safari and Firefox, the Bangla
  interface, the light theme beyond one glance, the PDF and PNG files
  themselves (the buttons are there; nothing was downloaded), tables and charts
  on the written page, the review grid's edit, join and split actions, keyboard
  use, and what the page does when the AI reader fails or its allowance is
  spent.
- The recogniser that runs in the tab (Tesseract) was tried on two pictures and
  refused both. It was not part of the public run, so there is no number for
  how often it works.
- The stack overflow of 3.7 was not reproduced in a browser. Chrome ran the
  same input without error; Safari, where it is most likely, was not tried.
- The public transcripts are not perfect. The English set writes placeholders
  for sums and scribbles, orders some pages by column, and stores many pictures
  sideways; pages were turned the right way by trying both turns and keeping the
  one the matcher read best, which flatters the tool slightly. The Bangla page
  set types digits in ASCII (converted for the run). The Bangla line set gives
  several written lines as one line of text, so its line counts mean nothing.
- "Wrong name" in 3.1 and in the AI comparison of 3.7 is measured against the
  matcher's own output on the correct text, which is not the truth. Only the
  word-box check on English pages is independent of the matcher, and it can
  tell that a letter is on the wrong word, not that it was cut badly.
- The Bangla pages are scans of full pages on plain paper. Short notes on
  ruled paper, which is what the owner's own photo is, are not in that set.
- The owner's newest Bangla photo was available only as a thumbnail and was
  not used. No private photo was sent to the AI worker.
- Reading times are from the development machine, not from a phone.

---

## Appendix — repeating the public run

- **Getting the pictures.** `https://datasets-server.huggingface.co/rows?dataset=<id>&config=default&split=train&offset=<n>&length=10`
  returns rows with a signed image URL and the text. Ask for ten rows at a
  time; a hundred exceeds the server's scan limit for the large sets. Every
  third row of GNHK, every fifth of BN-HTRd and every fourth of the line set
  gives the counts in 3.7. Resize to a 2000 px longest edge on the way in, which
  is the tool's own first step.
- **Orientation (English set only).** Neither the stored EXIF flag nor the
  direction of the word boxes is reliable. Find the angle at which the ink falls
  into the sharpest rows, using only letter-sized pieces away from the edge;
  for the two turns that make the rows level, run the matcher with the correct
  text and keep the turn with more letters kept. Pages whose rows are 20–70°
  off are left out and counted.
- **Truth text.** Drop `%math%`-style placeholders; for the Bangla page set,
  turn ASCII digits into Bangla digits and close the space before punctuation.
- **The AI picture.** `writtenArea(page)`, ink as black on white, longest edge
  `AI_PICTURE_EDGE`, JPEG at `AI_PICTURE_QUALITY` — the same picture
  `pictureForAi` makes in the tab — sent through `askVisionWorker` with the
  prompt and schema of `domain/ai-request.ts`. Run with
  `bun --conditions=react-server` from the repository root, so `server-only`
  resolves and `.env.local` is read.
- **Error rate.** Edit distance over the text with whitespace collapsed; the
  "letters only" figure also drops digits, punctuation and case, which removes
  most of the datasets' own conventions.
- **Word-box check (English).** Map each word polygon into the page as read
  (try the four turns, keep the one with the most letters inside boxes). A
  letter is in the right place when its label occurs in the word under it,
  within 1.5 letters or a quarter of the word of where it sits in the box.
- **Ruled-line figure.** Clean each photo twice, with and without
  `removeRules`, and compare the ink.

## Appendix — the scratch harness

Kept here because the scratch directory does not survive a restart. It imports
the domain files directly, runs with `FONTCONFIG_FILE=<fonts.conf> bun <file>`
from the repository root, and uses `sharp` only to decode a file and to save a
PNG.

**Loading a photo the way the tab does:**

```ts
// Longest edge 2000, enlarged at most four times, then the real cleanPhoto.
async function load(path: string) {
    const meta = await sharp(path).metadata();
    const scale = Math.min(MAX_ENLARGE, WORK_EDGE / Math.max(meta.width!, meta.height!));
    const { data, info } = await sharp(path)
        .resize({ width: Math.round(meta.width! * scale), kernel: "cubic" })
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
    const cleaned = cleanPhoto({
        width: info.width,
        height: info.height,
        data: new Uint8ClampedArray(data),
    });
    if (!cleaned.ok) throw new Error(cleaned.reason);
    return cleaned.page;
}
```

**Writing a page:** `parseDocument(text)` → `strokeWidthOf` over the samples →
`lettersToBorrow(unitsOf(blocks), owned)` → font glyphs (SVG text through
librsvg into `trimCoverage`, sized so the probe letter `x` or `ক` reaches
`SAMPLE_X_HEIGHT` or `SAMPLE_X_HEIGHT · BANGLA_BODY`, thickened to the pen) →
`layoutDocument({ blocks, options, glyphs, spell: spellerFor(own), stroke, seed })`
→ `inkPage` → `layOnPaper` → PNG.

**The damaged-transcript measurement (3.1):**

```ts
function damage(text: string, rate: number, alphabet: string, seed: number): string {
    let state = seed;
    const random = () => (state = (state * 16807) % 2147483647) / 2147483647;
    return [...text]
        .map((c) =>
            /\p{L}/u.test(c) && random() < rate ? alphabet[(random() * alphabet.length) | 0] : c,
        )
        .join("");
}

// truth: every letter read with the correct transcript, as centre + width + label.
// For each damaged run (rates 0.05, 0.1, 0.2, 0.3; seeds 3, 11, 29), every kept
// letter is matched to the nearest truth letter by centre. Further away than
// max(8 px, 0.4 × width) counts as "another cut"; otherwise the label is right
// or wrong. Alphabets used: "কতনমরলসবহদপ" and "aeonrticsulmd".
```

**The body measurement (3.2):**

```ts
const plain = letters.filter((l) => l.use && /^[কতমবনলসপদ]$/u.test(l.label));
const float = median(plain.map((l) => l.guide.baseline - (l.rect.y + l.rect.height))); // 16
const top = median(plain.map((l) => l.guide.baseline - l.rect.y)); // 50
const body = top - float; // 34, where the guide assumed xHeight × 1.4 = 47
```

**The experiment that confirmed 3.2 and 3.3** replaced every guide with
`{ baseline: guide.baseline − float, xHeight: body / 1.4 }` before `samplesOf`,
then mapped each sample's coverage through `clamp((v − 70) × 2.2)`.
