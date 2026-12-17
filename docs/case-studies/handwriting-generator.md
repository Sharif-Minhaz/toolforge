# Handwriting Generator

`src/modules/handwriting-generator/` — letters cut out of a photo of handwriting,
and pages written with them.

```
photo → enlarge → clean → words: typed, Tesseract, or the vision model
words + ink → segment → align → latin-read        → samples   (English)
            → headline → bangla-read              → samples   (Bangla)
text  → document → writer / chart → layout → raster → paper → PNG, PDF
```

Everything but `font-hand.ts`, `pages.ts`, `page-picture.ts`, `read-letters.ts` and `export-pdf.ts`
is plain arithmetic on arrays, so it is tested without a canvas.

---

## Asking what the photo says beats reading it

Recognising handwriting is hard; matching known words to shapes is not. With a
transcript, `align.ts` finds the cheapest way to pair the pieces of ink with the
letters, and no model is downloaded. Only an empty transcript has to be read.

**A recogniser's guess is never written with.** The first version named the ink of
a real Bangla page `a`, `S`, `7` and `G`, because English is loaded beside Bangla and
claims every stroke Bangla cannot place. Tesseract's own confidence on that page was
23 of 100. Below `MIN_CONFIDENCE` the photo is refused as `unreadable` and the words
are asked for. Above it, what was read goes into the transcript box to be corrected,
and for Bangla every word holding a Latin letter or digit is dropped first.

It runs twice. The first pass does not know how tall this hand's small letters
are, so capitals and small letters of one shape (`C`/`c`, `O`/`o`) are guesses;
the second measures them from the first. Where the pen never lifts, a piece of ink is
a word and as tall as its tallest letter, so the first pass tries a smaller "x" too
and keeps whichever fits better.

## Two readers for an empty box, and one cutter

**Tesseract has a ceiling.** Measured over five handwriting fonts and one real
bookhand: one wrong character in 200 for clear separate letters, one in 20 for the
bookhand, and more than half for joined cursive. Shrinking letters to
`RECOGNISER_LETTER_HEIGHT` and reading the page as one block took the mean of the
readable hands from 4.2% to 3.7% and got joined cursive from nothing at all to 58%
wrong. No setting does better, so tuning it further is wasted work.

**Read with AI** sends the writing to the vision worker Image to 3D already uses
(`tools/repository/vision-worker.ts`). That worker holds no prompt, so nothing new
had to be deployed. What is sent is the cleaned page cropped to its ink
(`page-picture.ts`), not the photo. It is a press of its own and never a fallback:
the photo leaves the device only when the reader asks. Turnstile, a counter per
visitor and one for the site stand before it, and it is left out of the page where any
of them is missing.

**The model must not be offered a way out.** Its prompt used to say what to answer
when there is no handwriting, and the same refusal was shown for that as for Tesseract
giving up, so a failed Bangla page could not be told apart from the screen. The tab has
already found ink by then, so the prompt now says so, names the language, and asks for a
rough reading over none. `no_words` and `unreadable` are separate, and the second one
points at Read with AI.

**Both give words, not letters.** Tesseract's letter boxes used to name the ink
directly, and cut joined writing as badly as it reads it. Now either reader's words go
through the same matcher as typed ones. It forgives a misread word: with one character
in ten wrong on the bookhand, 316 letters were kept under the right name and 7 under a
wrong one. The words still go into the box to be corrected.

## A letter is not a patch of ink

- **Dots.** The dot of an `i` belongs to the nearest stroke below it, not to the
  first one that overlaps.
- **Stray marks.** The curl of ঈ is far enough away to look like a line of its
  own. `gatherStrays` gives it back.
- **Joined letters.** `align.ts` cuts a piece wider than its line's letters where the
  ink is thinnest. That finds the word; `latin-read.ts` then places the cuts again.

## Where joined English letters part is learned from the page

Cutting at the thinnest ink goes through the middle of an `m`, a `u` and an `a`, whose
own joints are as thin as the link to the next letter. On a real bookhand every name
was right and the page written with it still read "elelgance wias".

`latin-read.ts` learns what each letter looks like here, first from the ones that stand
alone, then from every round of cuts, and chooses all the cuts of a word together by
width, outline, likeness and the ink they cross. Four lessons from that page:

- **A wrong answer can agree with itself.** Every `un` was cut as one stem and three,
  so the page taught that a `u` is one stem. Letters about as wide as an `n` may only
  be 1.3 times off their usual width (`ODD_WIDTH`); an `l` with a long foot may be more.
- **A tail belongs to the letter it grows from.** Each word is split at the height of
  an "x" and at the line, and what sticks out goes to its root, however far it reaches
  over its neighbours. A cut-off tip goes back to the letter it still touches.
- **A dot can be missing.** In a hand that writes its dots, an `i` without one lost it
  to a neighbour and is not written with.
- **Each word has its own line.** Writing climbs and sinks, and letters taken with the
  line's average hop when they are written with.

## Bangla is read from the top down, and its signs are letters of their own

The first version treated লি as one shape and cut it like a joined Latin word. On a
real page that failed three ways, and `bangla-read.ts` answers each:

- **লি is ল and ি.** Kept whole, a page needs every letter with every sign before it
  can write anything. `partsOf` splits them, in the order they stand on paper (ো is
  ে, the letter, া). What hangs under a letter or fuses with it (ু, ্র, ক্ষ) stays. So
  does আ: many hands write it with one upright, and an অ cut from it looks like a ত.
  When writing, a word is spelled in parts if the photo has the **signs**; a font can
  lend a bare ল but not a bare ি.
- **Rows come from the headline, not from the gaps.** A tail (ছু) runs into the row
  below and an arch (ি) into the row above, so two rows are often one patch of ink.
  `headline.ts` finds the rows, and a stroke that touches two is cut between them.
  Rows with no headline, such as digits, are picked up from what is left.
- **Words before letters.** Letters are only matched inside a word, so one mistake
  does not shift every name after it.

A ি arches over its neighbour, so no rectangle separates them: `readBangla` returns
the page with its ink relabelled, one label per letter.

**The page teaches the reader.** Four passes measure how wide this hand writes each
letter and what its copies look like (`prints`), and a letter that does not match its
own copies is left out. Two traps found on the way: a rule that drops a letter costs
one copy, a rule that keeps a wrong one is written many times, so doubt means out;
and a word with several bad letters has slid along, so none of its names is safe.

## A small photo is enlarged before anything is measured

The same page came through a chat app at 335 × 597 pixels, its pen two pixels wide.
`rescalePixels` enlarges it, at most four times. Nothing is gained in detail, but
strokes get a middle and edges that can be followed.

The opposite case is a photo cropped to one line, where every word is taller than
30% of the picture. Limits on "page-sized" ink and on ruled lines therefore look at
the other side of the photo too.

## A chart speaks the language of the page

The Add buttons took their text from the message catalogue, so a Bangla letter
written on the English site got an English chart. `templates.ts` holds both and
`languageOf` picks: the text first, then the photo, then the site. The axis is in
Bangla digits as soon as a title or a name is in Bangla.

## Ink the transcript does not mention has to stay unnamed

Squeezing skipped words into the letters around them put a whole word under one
label, and it was then written wherever that letter appeared. So the matcher can
skip a word of ink or a word of text at a low cost, and `MIN_JOINED_WIDTH` refuses
letters packed thinner than anyone writes.

## No two letters alike, and the same page twice

Each copy takes a different sample from the photo, never the one just used, then
bends, tilts, stretches and presses it a little. All of it comes from one seeded
generator, so the preview and the download are the same page, and Write again is
only a new seed.

## A width must be measured with the gaps it will be written with

Wrapping once assumed an even space while writing used a random one, and the last
letter of a full line crossed the margin. The gap is now part of `Word`, and
`lineWidth` is the only sum. A table cell is measured and then composed again, so
`shrinkColumns` keeps a letter's room to spare.

## What the accuracy was measured on

Photos made from open handwriting fonts, with uneven light, ruled lines, tilt and
noise added. With a transcript: Patrick Hand 131 of 133 letters, Reenie Beanie 133
of 133, Kalam 133 of 133, the Bangla practice sheet all 108 pieces by eye. Joined
cursive (Homemade Apple) is cut well by eye, though the matcher can lose a word.

A real English bookhand, half joined, 375 × 454 pixels: all 406 letters named, 392 kept,
and a page written with them reads cleanly. The vision model's readings have **not been
measured yet**; the numbers for it above are for the matcher behind it.

One real Bangla page: nine lines of joined Bangla, 335 × 597 pixels. By eye nearly every one
of its 174 pieces gets the right name and 120 are kept to write with. The pages written
with them can be read, with a wrong piece here and there, most often a হ for a ে. A
font repeats exactly and a person does not, so **judge a change on a real page**: every
rule above passed on fonts before it failed there. `tests/fixtures.ts` draws its own
letters, and guards the rules rather than the accuracy.
