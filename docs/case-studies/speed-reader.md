# Speed Reader

`src/modules/speed-reader/` — showing a text one word at a time at a chosen pace.
TXT and Markdown only; a document format has to be read through
`tools/domain/open-document.ts` if one is ever added.

---

## The number on the dial is the speed

Holding long words and sentence ends is what makes the reader bearable. The usual
way is to add time on top, and then 300 words a minute is slower than it says.
`buildTimeline` scales every weight so they average exactly one: a pause is paid
for by the plain words around it, and a 1,500-word text at 300 takes five minutes
with pauses on or off. A test holds it.

## Letters are split by fixed rules, not `Intl.Segmenter`

The focus letter is coloured apart from the word, so a word has to be cut
between letters. Engines disagree about a Bengali conjunct — newer ones keep
ক্ষ whole, older ones cut it — so the server and the browser could colour
different letters. `tools/domain/clusters.ts` is the whole rule. A script whose letters join,
such as Arabic, gets no coloured letter: colouring one breaks the join.

## A late timer catches up a little, and only a little

`setTimeout` runs a few milliseconds behind on a busy page, and at 1,000 words a
minute that is a visibly slower reader. `use-playback.ts` takes the lateness
off the next word, up to 60 ms. Past that the tab was asleep, and catching up
would flash words nobody could read.

## The place is kept by fingerprint

Local storage holds a hash of each text and the word it was left at, never the
text. On a shared computer that says a text was read and not what it said.

## The page that died on load with an empty box

The first release answered 200 and then crashed in every browser with `Cannot
read properties of undefined (reading 'end')`. The playback timer reads
`frame.end`, and React Compiler moved that read into render, where an empty box
has no frame. The unit tests cover the domain and could not see it. The guard in
`use-playback.ts` looks redundant and is not. →
[`docs/hydration-and-platform-pitfalls.md`](../hydration-and-platform-pitfalls.md#react-compiler-runs-a-closures-reads-during-render)
