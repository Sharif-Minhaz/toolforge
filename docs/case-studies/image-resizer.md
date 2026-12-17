# The Resizer, and Getting a Picture Into a Tool

`src/modules/image-resizer/`, plus the shared intake in `tools/` that six tools
now use: `domain/pasted-image.ts`, `domain/remote-image.ts`,
`components/image-source-controls.tsx`, `repository/remote-image.ts`.

---

## A claim about pixels that nobody can check is not a feature

"Crop without losing quality" is the request. It is also the one thing about
this tool that is either true or not, and the difference is invisible in a
screenshot — which is exactly why it had to be provable in `bun test` rather
than demonstrated in a preview.

So the crop is **not** `drawImage` with a source rectangle. It is
`cropPixels` in `domain/compose.ts`, a row-wise `TypedArray.set`:

```ts
const from = ((y + row) * source.width + x) * 4;
data.set(source.data.subarray(from, from + rowBytes), row * rowBytes);
```

Byte _n_ of the output is byte _n_ of the input, offset. A test asserts that
directly — pixel by pixel against the source — which is a thing a canvas call
cannot promise, because a driver is free to resample a scaled blit however it
likes.

The same reasoning put the whole geometry in `domain/plan.ts` before any pixel
moves. `planRender` answers every question the renderer could ask — how big the
file is, where the picture sits on it, whether anything is being scaled at all —
from three inputs and nothing else, so `bun test` can assert that a 45 × 55 mm
passport photo at 600 DPI is 1063 × 1299 and that a landscape photograph inside
it is letterboxed rather than cropped, with no `ImageData` anywhere.

**`resamples: false` is the promise, made checkable.** The renderer skips the
resampler entirely when it holds, the panel says "pixels copied — nothing was
resampled", and `copiesPixels` is what both read. The copy in the article then
separates the two losses people conflate: the crop costs nothing, and the
_encoder_ still costs whatever the format costs.

## Unpremultiplied source-over is not `src·a + dst·(1−a)`

That form is correct only over an opaque destination. Over a transparent canvas
it drags every translucent pixel toward zero — a 50% grey lands as a 50%
_black_ — and the mistake is invisible until somebody opens the PNG on a light
background. The general form divides by the resulting alpha:

```
outA = sa + da·(1−sa)
out  = (src·sa + dst·da·(1−sa)) / outA
```

Written the wrong way first, caught by the one test that composited onto no
matte. Over a matte both forms agree, which is why the other five tests passed.

## The passport photograph is a print, not an image

A 45 × 55 mm photograph at 300 DPI is 531 × 650 pixels, and pixels are all a
file normally carries. Every program that prints it then guesses, and most guess
72 — which puts that photograph on paper at 188 × 229 mm. Right pixels, wrong
print, discovered at the counter.

Two consequences, and both are structural rather than cosmetic:

- **Document sizes are stored in millimetres**, with the resolution the issuing
  authority prints at (`PresetSize`, `kind: "physical"`). Storing them as pixels
  bakes in one DPI and hands somebody printing at 600 a photograph half the size
  their form allows. A Facebook cover is genuinely 820 × 312 pixels and is
  stored that way; the two kinds are a union, not a convention.
- **The resolution is written into the file.** `domain/density.ts` inserts a
  `pHYs` chunk into a PNG and sets the JFIF density on a JPEG. WebP and AVIF have
  nowhere to put one, so the switch goes dead for those two rather than
  pretending.

Both writers are byte surgery on an encoded file, which is precisely the case for
[verifying against something that is not you](../testing.md#verifying-against-something-that-is-not-you).
`identify -units PixelsPerInch`, `file(1)` and Pillow all read 300 and 600 back
out of both formats. Pillow reports a PNG as `299.9994` because `pHYs` counts
whole pixels per _metre_ — that is the format, not a defect, and it is the kind
of thing an independent reader tells you and a self-written assertion does not.

Neither writer assumes an offset. `pHYs` is inserted by walking the chunk list to
the first `IDAT`, because a decoder may ignore one it meets afterwards; the JFIF
patch walks the segment list and stops at `SOS`, because after that `FF E0` is
entropy-coded data rather than a marker. Both hand the file back untouched when
they do not recognise it — a writer that corrupts a file it misread is a far
worse bug than one that quietly does nothing.

## Clamp the shape, not the axes

The fiddliest thing in the tool is a ratio-locked corner drag that runs into the
edge of the picture. The obvious implementation clamps each axis to the bounds
independently. It satisfies the boundary and **quietly abandons the ratio**, at
the exact moment the reader was relying on it.

`buildRect` in `domain/crop.ts` is the fix and it is one shape: express the drag
as an anchor per axis (`start`, `end` or `center`), compute the room each anchor
has, then scale both sides by a **single** factor — up first so neither side is
under the minimum, down second so neither leaves the picture. Every handle,
every ratio, both directions, one function. The test that would have caught the
axis-wise version asserts `width === height` after dragging a square crop off
the bottom-right corner.

Two smaller rules fell out of building it:

- **Take the pointer's position, not a delta.** Deltas accumulate drift, and a
  pointer moved out of the window and back leaves the box somewhere the cursor
  is not.
- **Everything is in the source image's pixel space.** The preview is whatever
  width the viewport allows; a crop reasoned about in screen pixels means
  something else after a sidebar collapse. `crop-canvas.tsx` converts once, at
  the edge, and positions the box in percentages so it needs no measurement to
  stay put.

## One frame, two modes, and no result panel

The first version rendered the export into a panel below the workbench and left
the original in the frame above it. Two pictures, and the reader has to decide
which one they are looking at — then discovers that a second crop still applies
to the first.

It is one frame now, and it is in one of two modes:

- **Preview** (the default). The frame shows the _composed output_ — the size,
  the padding, the background — redrawn as the controls move.
- **Crop**, which is opt-in. The frame shows the picture itself with a box over
  it, because a box dragged over a letterboxed thumbnail would be selecting a
  region of the preview rather than of the photograph.

Crop being opt-in was a correction. Handles and a scrim over a photograph nobody
has decided to cut yet read as a demand rather than an offer, and they cover the
thing being previewed. The tool opens on a press and closes again on apply or
cancel; cancelling puts the box back to the whole frame so the preview goes on
meaning "the picture as it is".

**Opening it also puts the size settings on hold**, and the reason is the same
one that made the crop tool opt-in. Out of the tool, every control on the right
is answered by the picture in front of the reader. Inside it, the frame is the
source with a box on it, and those same controls would be changing a result
nothing on screen is showing — a slider whose effect is invisible until two
presses later is worse than a slider that is plainly not available yet.

Two details keep that from being merely annoying. The **shape lock and its
custom field stay live**: they sit in the right-hand column but they are crop
controls, and locking them would mean cancelling the crop to choose a ratio and
starting the drag again. And the panel is **not dimmed as a block** — greying a
control that still works is a worse lie than not greying one that does not, so
each locked control carries its own disabled state and a note above them says
what will bring the rest back.

**Applying is an in-place edit**: the frame becomes the cropped picture, the box
resets, and the next crop is taken from that. Which is only safe to offer
because the step reverses. A rectangle means nothing against a frame that has
since changed shape, so undo never reapplies one to the current picture: it drops
the last edit from the picture's list, and the pixels come from replaying what is
left over the original file — see [below](#a-batch-shares-settings-hand-edits-stay-with-their-picture).

## A quarter turn is a permutation; 37° is a resample

Rotate and flip arrived as one request and are two different operations, and the
tool is built around admitting that rather than smoothing it over.

A quarter turn and a mirror are **permutations**. Every pixel of the result is a
pixel of the source at a different index — `domain/orient.ts` writes both as an
inverse mapping over the destination — so the same test that proves `cropPixels`
copies bytes proves these do: the sorted multiset of the output equals the
sorted multiset of the input, and four turns is the original file byte for byte.
That is the tool's headline promise extended, not a second promise beside it.

A free angle cannot be. A pixel grid turned 37° does not land on a pixel grid,
so every output pixel is a weighted average of four inputs, and the canvas has
to grow to `|w·cos| + |h·sin|` on each axis to hold the corners the turn pushes
outside it. Three consequences, each of which had to be decided rather than
inherited:

- **The angle field dispatches on exactness.** `quarterTurnsFor` answers first,
  so typing `180` takes the permutation path. A reader who asks for a right
  angle in the box meant for arbitrary ones should not get a bilinear
  approximation of one because they used the wrong control.
- **The sampler is premultiplied.** Averaging unpremultiplied RGBA pulls the
  colour of a transparent pixel into its neighbours — the same class of mistake
  as the source-over form above, in the other direction. Invisible over an
  opaque photograph, a dark fringe the first time somebody turns a logo. The
  test that catches it puts an opaque red beside a transparent green and asserts
  no green survives at any alpha.
- **The new corners are transparent, not painted.** The matte belongs to the
  export, where `renderImage` already flattens it for a format with no alpha.
  Baking one in here would put white corners inside a PNG that never asked for
  them, and would apply the background twice for a JPEG.

And one arithmetic trap worth the line it takes to record. `Math.sin(Math.PI)`
is 1.2 × 10⁻¹⁶ rather than zero, and `rotatedSize` rounds **up** so no corner is
clipped — so a half turn came back one pixel wider and one taller, which is a
transparent hairline down two edges of the picture every time the button was
pressed. Answering the quarter turns before any trigonometry runs is the fix,
and the test that found it asserts the boring thing: 180° changes no dimension.

The presses themselves are the crop's own machinery. `commitEdit` is what
apply-crop, rotate and flip all call — the frame becomes the new picture, the
box resets to all of it, and the edit joins the picture's undo list — because "applying is an in-place edit" was already the right answer here and a
second mechanism beside it would have been two undo stacks. They are hidden
while the crop tool is open for the reason that made the tool opt-in: moving the
picture out from under a box somebody is still placing leaves the selection
somewhere nobody chose.

## A `background-image` is painted over a `background-color`

The matte was correct in the file and invisible in the frame for as long as the
tool has existed, and the reason is one line of CSS.

`OutputPreview` set the chosen colour as an inline `backgroundColor` and then
carried the chequerboard **unconditionally** as a Tailwind arbitrary background,
on the reasoning that the matte would cover it. A browser does the opposite:
`background-image` paints above `background-color`, and the chequerboard is an
opaque `repeating-conic-gradient`, so it hid every colour anybody picked. Nobody
noticed while every source was opaque and filled its box — there was nothing to
see through. Free rotation put transparent corners in the frame, and the bug
became the first thing a reader saw.

`composePixels` had been compositing onto the matte correctly the whole time, so
the exported file was right and only the preview lied. That is the worse half:
the frame is what anybody checks, and a preview that disagrees with the file is
worth less than no preview.

The fix is `plan.matte === null && "bg-checkerboard"` — the shared utility, gated
the way `compare-slider` and the background remover already gate theirs. Which is
the real lesson: two other components had solved this and the third invented a
worse way. **Transparency is only ever shown by the absence of a ground, never
by a ground you intend to cover.**

## Zoom multiplies the fit mode; it does not become one

"Zoom the photo to match the frame, and cut what overflows" is a fourth fit mode
if you build it as one, and then `contain`, `cover`, `stretch` and `zoom` have to
answer what happens when two of them are chosen at once.

It is one number instead. `drawBox` computes the box `fit` asked for and then
scales it about the centre by `zoom / 100`, so `contain` at 100% still fits
inside and `stretch` at 100% still fills corner to corner — nothing about the
existing three changed. Past 100% the draw box is wider than the canvas and `x`
goes negative, which needed no new code anywhere: `composePixels` already clamps
its loop to the canvas and `previewLayout` already emits a negative `left` inside
an `overflow-hidden` box, both because `cover` could already overflow.

One thing did need new code. `isOutputTooLarge` guarded the **canvas**, which
under zoom is no longer the biggest thing a render allocates — the draw box is
what the resampler is asked to produce before any of it is thrown away, and a
survivable 6000 × 6000 file at 400% asks Lanczos for 24000 × 12000 first.
`isPlanTooLarge` asks the same question of both boxes, and the test asserts
exactly the gap: `isOutputTooLarge(plan.canvas)` is `false` for a plan
`isPlanTooLarge` refuses.

## Derive from a reference, never from the last result

Reported from use: pick 1:1 and the square is right; switch to 4:3 and the box
comes back smaller; keep switching and it shrinks away to nothing.

`applyRatio` **inscribed** the new shape inside the current box. The reasoning
was sound for one switch — going from a free drag to 1:1 should not quietly take
in more of the picture than was selected a moment ago — and catastrophic for the
second, because inscribing is one-way. Each switch was derived from the shape
the previous switch produced, so 1:1 then 4:3 then 1:1 fits a box inside a box
inside a box and ratchets down monotonically.

Two changes, and both were needed:

1. **Preserve area, not containment.** `w = √(area · ratio)`,
   `h = √(area / ratio)` is the only box of that shape covering as much of the
   picture as the last one did. Oversize scales both sides by one factor and then
   **slides** back inside rather than shrinking against the edge — a box near the
   left margin should move right to fit, not get smaller. From a full-frame
   selection it lands exactly on the largest box of the new shape, which is what
   somebody who has not dragged anything yet expects.

2. **Derive every switch from an anchor.** Area alone still leaks whenever a
   shape meets the edge and cannot keep it: 1:1 → 16:9 → 1:1 settled 800 → 750
   and stayed there. Converging beats ratcheting, but it is still visible. So the
   island holds `cropAnchor` — the box the reader last placed _by hand_ — and
   every ratio is computed from that. The two 1:1 boxes are computed from the
   same rectangle, so they _are_ the same rectangle.

The anchor follows a drag, Select all, Centre, an applied crop and an undo —
every gesture that is the reader saying where the box goes. It deliberately does
not follow a ratio switch, which is the whole point.

The general shape is worth keeping: **a control that transforms its own previous
output accumulates its own rounding and its own clamping.** Give it a stable
reference and recompute, rather than composing the transform with itself.

The old test asserted the inscribing behaviour, so it had to change — that is a
behaviour change rather than a refactor, and the replacement asserts the
round-trip property directly rather than a particular rectangle.

## The live preview is layout, not pixels

The preview has to answer "what will I get" while the reader is still moving the
controls. Doing that with pixels means decoding, scaling and compositing on every
keystroke — hundreds of megabytes of work for a picture nobody downloads.

`domain/preview-geometry.ts` does it with three nested boxes and no pixel work
at all:

```
canvas   aspect-ratio: canvas.width / canvas.height, background = matte
  draw   the scaled crop, positioned as a % of the canvas — may overflow it
         under `cover`, which the canvas clips
    img  the whole picture, blown up so that the *crop* fills the draw box
```

The third box is the one that is not obvious: rather than producing a cropped
image, the `<img>` is scaled to `source / crop` and pulled left and up by
`crop.x / crop.width` — so the draw box shows the crop with no second image and
no canvas.

Every number comes from the same `RenderPlan` the exporter reads. That is the
point: the preview cannot drift from the file, because it is a second _reading_
of one geometry rather than a second copy of it.

A compact copy of it lived under the crop box for one revision, so that settings
changes were visible while cropping too. It came straight back out: the frame is
already the preview everywhere except inside the crop tool, and a second small
picture of the same thing is a thing to look at rather than a thing to read.

What it deliberately cannot show is what the encoder does to the pixels. The
copy says so, and the format picker and quality slider are what that sentence
points at.

Two things fall out of it:

- **The preview blob is the browser's PNG writer, not OxiPNG.** It runs on every
  crop and is thrown away by the next one; nothing is downloaded from it and
  nothing is measured from it. Spending a second of OxiPNG on bytes that exist
  to fill an `<img>` would make the edit feel broken to save nobody anything.
  The file and its edits stay the source of truth, so four crops cost four
  canvas writes and the export still runs once, at the quality asked for.
- **The report became a prediction.** With no result panel there is nothing to
  say what happened, so the line under the buttons says what the next press will
  do — the output size, the format, and whether anything will be resampled.
  Better anyway: "the pixels will be copied" is worth reading _before_ the press
  it describes.

`Export` is one press, not two. What is in the frame is what is being exported,
and a preview of a picture the reader is already looking at is a step rather
than information.

The buttons sit **under the picture**, inside the crop column, rather than in a
row under the grid. The settings column is roughly twice as tall, so a shared
row at the bottom left the two most-used presses marooned below a column of
empty space, far from the thing they act on. The crop column is also
`lg:sticky` with `self-start` — and `self-start` is the load-bearing half: a
grid item stretches to the row's height by default, which leaves `position:
sticky` nothing to slide against.

## Cap the preview's width, never its height

A phone screenshot is about 9:19.5 and a scrolling capture is far worse. At
`width: 100%` in a workbench column, one of those renders two or three viewports
tall and pushes every control off the bottom — the reader's next action is
invisible from where they are standing. It turned up on the resizer and the
Watermark Remover at the same time, which is how it ended up in `tools/`.

The obvious fix is wrong for **every preview on this site**. `max-height` plus
`object-contain` letterboxes the image inside a container that is now wider than
it — and all four of these previews have something laid over the picture: a crop
box, a paint canvas, a compare slider, an aspect-ratio frame. Those are
positioned against the _container_, so the overlay drifts off the picture and
every pointer coordinate is measured against the wrong box.

`previewFrameMaxWidth` in `tools/domain/preview-frame.ts` caps the **width**
instead, at `aspect × min(520px, 65svh)`. A frame that wide is exactly that tall,
the container still hugs the picture on all four sides, and percentages and
pointer maths keep meaning what they meant. A wide picture gets a ceiling wider
than its column, which is the same as no ceiling.

It returns a CSS `calc(…)` string rather than a number on purpose: `svh` cannot
be resolved here and should not be. Reading the viewport during render is the
hydration bug in
[`../hydration-and-platform-pitfalls.md`](../hydration-and-platform-pitfalls.md);
handing the whole expression to the browser means the server and the client emit
the same style attribute. `svh` rather than `vh` so a mobile browser collapsing
its address bar cannot resize the frame mid-drag.

## Getting a picture in: three doors, one of which is not private

The request that came with the tool was "Ctrl+V should work, and so should a
public link — on the other image tools too". Six tools, so the intake is shared
(`tools/components/image-source-controls.tsx`), and each of the three doors has
a different problem.

**Paste is two clipboards, not one.** A paste _event_ carries
`DataTransferItem`s and needs no permission, because the gesture is the consent.
`navigator.clipboard.read()` carries `ClipboardItem`s and prompts. Both are
offered: the event handles Ctrl+V, and the button handles a reader whose focus
is on a button, or who is on a touch device with no Ctrl+V at all. The listener
is bound to the **window**, because a paste event fires at whatever has focus and
on a fresh page that is the body — and it claims the event only when the
clipboard actually holds a decodable file, so pasting a URL into the field below
it still works normally.

Copying an image out of a web page puts several representations on the clipboard
at once, so the file is rarely first; and Windows offers a PNG and a BMP
together, so the pick is ordered by `DECODABLE_IMAGE_TYPES` rather than by the
clipboard's own order.

**The URL importer cannot be client-side, and that is the whole cost.** A
cross-origin image drawn into a canvas taints it, so `getImageData` throws unless
the host sent `Access-Control-Allow-Origin` — which almost none do. The bytes
therefore come through this server, which makes the feature a server-side request
forgery surface before it is a convenience, and it follows every rule in
[`../patterns/outbound-requests.md`](../patterns/outbound-requests.md): resolve
first and connect to the address that was checked, re-guard every redirect hop,
cap the body while it streams, forward nothing in either direction.

Three details specific to fetching a picture rather than a page:

- **Refuse on the header, not after the download.** A `content-type` outside the
  decodable allowlist ends the response before a byte of body is spent — and an
  HTML error page served with a 200 is the single most common thing behind a
  "broken" image link.
- **A `content-length` is a claim, not a promise.** It is checked when present
  because it is free, and the real ceiling is enforced on the stream.
- **The extension comes from the bytes, never from the path.** A CDN that
  re-encodes on the fly serves `photo.jpg` as `image/png`, and saving those bytes
  as `.jpg` hands the reader a file their own system opens with the wrong
  decoder.

**Three tools changed their runtime label.** The Image Compressor, Image
Converter and Blur Placeholder Generator were `runsOn: "browser"` and are now
`"hybrid"`, and the front page's "sends nothing anywhere" count dropped by
three. That is the honest bookkeeping: the field is on the page whether or not
anybody uses it. The counter is asserted by name in
`tools/tests/catalog.test.ts`, so a fourth tool growing a network path cannot
slip past it.

**The limiter fails closed and the control disappears with it.** No database or
no `IMAGE_IMPORT_IP_SALT` means no URL field at all, on any of the six — not a
field that errors when pressed. Everything else about every one of those tools
keeps working, because nothing else about them ever touches the network.

## A batch shares settings; hand edits stay with their picture

"I may want to resize multiple images at once" arrived after everything above.
The batch is the compressor's shape — `ImageDropzone multiple`,
`ImageQueueHeader`, a row per file, `buildZipArchive` — laid over the editor
rather than replacing it. Every pick _adds_, up to `MAX_FILES`, and Start over is
what replaces.

**The first version hid crop, turn, flip and undo once a second picture was
loaded**, on the reasoning that a box placed on one picture means nothing on
nineteen others. True, and the wrong conclusion: it was reported as "the crop
button disappears when I add an image". The buttons now act on the picture in
the frame and on no other, and the row list is how the reader says which that is.
A new pick goes straight into the frame (the first of them, if several), because
leaving the old picture there reads as the upload having done nothing.

**Edits are a list, not pixels.** Twenty decoded 12-megapixel photographs are
close to a gigabyte before a single undo step. So each `BatchItem` holds its
`File`, its `steps` (the edit, plus a compressed preview of the result), and
nothing decoded. `domain/edits.ts` replays the list over the file, and because
every edit is a pure function of the pixels before it, the replay is the same
bytes; a test asserts that. One picture's pixels are cached in a ref, valid only
for the exact `steps` array they were made from. Undo drops the last step and
shows the preview before it at once; the replay waits until pixels are needed.

**Two shapes meet in a batch, and the hand-placed one wins.** The shape lock cuts
every picture to the largest centred box (`batchCrop`), and the same picker
shapes the box inside the crop tool. Left alone, that has two failures: a 1:1
chosen for one picture's crop would cut all the others square, and a 16:9 chosen
for the set would cut a careful hand crop a second time. So closing the tool puts
the picker back to what it said when the tool opened (`shapeBeforeTool`), and
`hasHandCrop` leaves a hand-cropped picture out of the shared cut. Turning a
picture does not exempt it. To crop a set by hand to one shape, choose the shape
first: the tool then opens on it every time.

Row downloads and removals wait while the crop tool is open, because a download
would leave out the box still being placed. Choosing another row closes the tool
the way Cancel does.

**A linked side is left blank in a batch, not filled in.** Out of a batch the
chain derives the other side from the crop's shape. In one it would derive it
from whichever picture is in the frame and force every other picture into that
box — padding every portrait in a set of landscapes. Leaving it blank is what
"keep the shape" means per picture.

**A control stays live while it applies to any member.** Under `original` a
JPEG stays a JPEG and a PNG stays a PNG, so the quality slider is live if any
picture will be lossy, not only the one in the frame. Background and fit stay
live throughout, because a picture nobody has edited is not decoded until the
press and its transparency is therefore unknown — and an unknown fails open toward a working
control.

**Nothing is decoded until an edit or a download is pressed, and then one at a
time.** Rows hold the `File` and a measured size; the frame previews the selected row
by layout alone (`previewLayout` never needed pixels). A row's download renders
it under whatever the panel says at that moment, so there is no cached result
to go stale. Download all reads each finished blob into bytes as soon as it
exists and lets the blob go, so the tab holds one copy of every output rather
than two — which is still why `MAX_FILES` is 20 rather than the compressor's
40: a resize can make a file far larger than its source, and every output is
held until the ZIP is written.

## Related

- [`image-codecs.md`](image-codecs.md) — the encoder layer this tool drives, and
  why the codecs are WebAssembly rather than `canvas.toBlob`.
- [`../patterns/outbound-requests.md`](../patterns/outbound-requests.md)
- [`../testing.md`](../testing.md#verifying-against-something-that-is-not-you)
