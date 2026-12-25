# Image to 3D Model — A Model That Describes, a Tab That Builds

`src/modules/image-to-3d/`. Read before touching the prompt, the schema, the
parser, the primitive builder, any of the four writers, or the worker.

The tool was rebuilt in November 2026. The first version turned a picture into
a heightfield — brightness or an estimated depth map became height, and an
outline was inflated into a pillow — and readers called it the most broken
tool on the site, correctly: no amount of relief makes a photo of a mug into a
mug. The idea that replaced it came from
[img2threejs](https://github.com/img2threejs/img2threejs), which has a coding
agent look at a photo and _write_ the object as procedural three.js. That
project is an agent workflow, not a library, so nothing of it is imported;
what is borrowed is the split. A vision model reads the picture and answers a
**description** — named primitives with sizes, positions and colours — and the
reader's tab builds the mesh from it.

In December 2026 it gained a second way, **Better shape**, for what parts cannot say: a
model that sculpts the whole object, on a borrowed graphics card and only when pressed. It
starts at lesson twenty-seven.

---

## The pipeline

```
browser: decode → 768 px JPEG over white → cutOut (which pixels are the object) → Turnstile token
action:  file check → challenge → quota (fails closed) → worker, twice on one quota slot
worker:  bearer key → bounds → gemma-4-26b-a4b-it, thinking off, strict JSON schema
  1. describe: view + kind + parts    → readObjectPieces
  2. locate: a box and a line a part  → parsePhotoMarks   (skipped when nothing will use it)
browser: prepareModel, once an answer, picks one of four ways to build
           moulded      a grown body, from its outline
           straight on  parts cut along their outlines, when the photo shows one side only
           fitted       parts moved to where a photo of a corner shows them
           described    parts as they were described, one flat colour each
         finishModel(smoothness) → mesh + picture + the photo's own viewpoint
         → preview, parts list → scaleMesh → writer

Better shape, offered under a finished model:
browser: sculptSubject   the cut-out without its shadow and pinholes, on grey, 512 px
         askForVolume    a PNG to our app on Hugging Face, waking it if it was asleep
Space:   TripoSR → where it is solid, at two finenesses, and its colours, gzipped
worker:  sculpt          bytes → three grids → surface
browser: finishSculpture camera from the outline → stand it up → photo on it → scale
         → the same preview and the same writers
```

Nothing after the two answers leaves the tab, so height, smoothness and format never cost
a second call. The prompt and the schema live in `domain/describe-request.ts`,
not in the worker. They change with the parser that reads the answer, in a
commit rather than in a dashboard.

## One — Gemma 4 thinks by default, and thinking is billed

The first full-schema run took 115 seconds, spent all 6,000 tokens and 170
neurons, and answered with an empty `content`. The tokens had gone to
`reasoning_content`, which Workers AI bills and the schema never constrains. The
switch is `chat_template_kwargs: { enable_thinking: false }`. It is not a
top-level parameter, and only the model's `sync-input.json` documents it. With
thinking off, the same photo answered in 18 seconds for 31 neurons.

The worker pins it off, so no caller can turn it back on. If the model is ever
replaced, check the new one's input schema for a reasoning default before
anything else.

## Two — ask which way a part points, never for a rotation

Asked for Euler angles, the model sized a fire hydrant's side nozzles as upright
cylinders and never turned them. Asked for a **world-aligned box** (`size`) and
the **axis the part runs along** (`axis: x | y | z`), it got the nozzles right
first time. A box is something it can read straight off a photograph; a
rotation is arithmetic it does not do. `tilt` stayed in the prompt for parts that
lean, and that was a mistake too: see lesson ten.

The same reasoning sets every other definition. A lathe profile is stretched to
fill its box in whatever unit the model wrote it in, so the model cannot get
the units wrong. A torus's cross extents are its outer width and height, and
the axis extent is the tube's depth, because those are the measurements a
handle visibly has.

## Three — scaling a unit torus makes doughnuts

The first torus was a unit torus stretched to fit its box, and every mug handle
came out fat. Stretching a round tube by a tall, narrow box makes the tube tall
and narrow with it. `torus` in `primitives.ts` now builds in real units. The ring's
_path_ is an ellipse filling the cross extents, and the tube is round across
it, capped at a third of the narrower extent so the hole stays open.

## Four — an example in the prompt is an instruction

To get hollow cups, the prompt once showed a lathe profile going up the outside
and back down the inside. On the next run the model traced the **whole
silhouette** of every lathe — up one side, across the axis, down the other —
which revolves into the same solid twice, inside itself. A teapot came back
with every turned part doubled.

The paragraph is gone. The prompt now says _one side only, heights increasing_,
and the **parser** enforces it as well, because a prompt is a request and not a
contract. `endAtAxis` cuts a profile at its first return to radius zero, which
turns every traced-back outline the model ever sent into the solid it meant. The
test uses the exact lid the model sent.

What replaced the example is lesson seven: the cavity is not the model's to draw.

## Five — the model describes both sides _and_ marks one mirrored

Told to describe only the +x part of a pair and set `mirror`, the model often
lists the left and the right **and** sets `mirror` on one of them. Copying that
one lands a third nozzle on top of the second. `placeParts` drops a mirrored
copy that would land within 30% of its size of an existing part of the same
shape, and it drops any copy on the centre line, which would only double its
own triangles.

## Six — a reader renames what it cannot tell apart

The GLB gives each part its own node and material, so it opens in Blender as
named, coloured pieces. The reference test caught the first version writing
two nodes called `foot`. three renamed the second to `foot_1`, and Blender
would have made it `foot.001`. `filePartNames` makes names unique before they
are written. The mirrored copy says `mirrored` in English, like the rest of the
model's names, and any name still repeated is numbered. The page shows its own
localised label instead and writes nothing in English to the screen.

## Seven — a cup is one word and some arithmetic

Readers' first complaint about the rebuilt tool was that every mug was a full
cylinder. The model had tried three ways to say "open", and each built wrong:
a cream "mug interior" disc sitting on a solid body, a solid "mug rim" cylinder
laid across the mouth like a lid, and — once told what "hollow" means — a
profile that still ended at radius zero across the top, because the prompt
also said _end at radius 0 if the top is closed_ and it applied that to
everything.

So the cavity became a flag. `hollow: true` on a cylinder or lathe makes
`hollowShell` build the outside, a rim, the outline offset inward by a wall of a
tenth of the radius, and a floor — one closed solid, open at the top, with the
inside flagged so the assembler can give it `inner_color` as a group of its own
(a blue cup with a cream glaze). The model sets the flag reliably; all three
mugs in the next run did. And `tidyVessels` reads the model's older habits as
intent rather than refusing them: an "interior" part inside a container makes
the container hollow and lends it its colour; a trailing radius-zero point on a
hollow lathe is shed; a thin solid "rim" over the mouth becomes a rolled ring —
an enamel mug's dark lip — and a thick one is dropped as the lid it would be.
Matched by name, because the name is the only place the model says what a part
is _for_.

## Eight — a handle is half a ring, set into the wall

A whole ring centred on the body's edge pokes its inner half into a hollow cup,
and floats wherever the model's estimate of the radius put it. `attachRing`
finds the biggest upright body level with the ring, moves the ring's centre to
just inside that body's surface — taking the surface where the body is
narrowest across the handle's span, so a cup tapering to its foot does not
leave the lower end standing proud — and builds only the outer half, its cut
ends capped and buried in the wall. A ring whose hole faces the body (axis
pointing at it, a coin glued to the side) is turned a quarter first. The tube
is round and a little under a third of the ring's narrower extent; the first
version honoured the model's depth and made every handle a thick band.

---

## Nine — the axes belong to the object, not to the camera

A reader sent a photo of an armchair, taken from a corner as most product photos
are, and got back armrests lying across the sitter's lap and a cushion turned
sideways. The prompt had caused it. It said _the side the photo shows faces +z_,
which has no answer when the photo shows two sides, so each part picked its own.
And it kept `z` "only for parts that point straight at the viewer" and gave `x` to
"an arm held out", which is an instruction to lay an armrest across the chair.

The prompt now defines the front by use — the side you sit down from, a truck's
nose — and tells the model to walk round to it. The schema opens with a `layout`
string that nothing reads back. With thinking off, it is the only place the model
can settle which side is the front before it commits to a number, and it costs
about 80 tokens.

## Ten — ask where a piece starts and ends

Even with a frame, a size, an axis and a tilt are three chances to be wrong. The
same chair came back with its frame leaning back and its cushion leaning forward.
So anything that runs from one place to another, or leans, is a **bar**: `from`,
`to`, a width and a thickness. An armrest cannot run the wrong way when its two
ends are named, and `placeBar` does the rotation. Bars become boxes, cylinders and
rounded boxes in the parser, so nothing after it knows they exist.

`tilt` is gone from the vision schema. The parser still reads it, because MCP
callers send it.

The schema's part kinds are an `anyOf`, which strict mode honours. Splitting
blocks from round parts was for cost: every required field is written for every
part, and a box carrying an empty profile, a hollow flag and a second colour took
a chair from 76 neurons to 50 when they were dropped.

## Eleven — the joints are in the numbers

The model places pieces well and joins them badly, and the prompt did not fix it
in four attempts. The other numbers always said what was meant, so code does it:

- **`joinBars`.** An armrest floats over a front leg that stops at the seat: the
  leg grows. An armrest stops 10 cm short of the backrest: it runs on. A rung
  reaches for a leg whose `mirror` was forgotten: the leg is mirrored. Cushions do
  not count as something to hold on to, and neither does the same bar written
  twice with both marked mirrored. An end with nothing near it is left alone.
- **`narrowRails`.** A chair's front rail came back 52 long and 56 _wide_, a shelf
  jutting out of the seat. A real slab lies over the middle of the object; one
  hanging out on a single side is a rail with its length written twice.
- **`spreadWheels`.** Told to describe the +x wheel, the model wrote `mirror: true`
  and `x = 0` on all six live runs of a truck: one wheel, under the middle.
- **`pointOutward`.** A teapot's spout sat beside the body with its axis along the
  body's side, on four runs of six. It is turned to point out, as rings already were.

Each repair needs the numbers to contradict themselves in one particular way. None
of them guesses at a part that was not described.

## Twelve — a duplicate check that eats legs

`placeParts` drops a mirrored copy that lands on a part the model already listed.
It compared only shape and distance, and allowed 30% of the _longest_ side. For a
60 cm stool leg that is 18 cm, which reached the rung next to it, and the stool
was built with two legs missing. It took a control object with a known answer to
notice, because a missing leg looks like the model's mistake. The check now
compares size as well, and distance axis by axis.

---

## Thirteen — "every edge used once" says nothing about holes

Carried over from the first version, because it still holds and it is still
cheap to break.

A closed manifold uses every edge once in each direction. So does an _open_
sheet: its border edges are used once, in one direction, and never answered.
`unmatchedEdges` in `tests/geometry.ts` is the reverse lookup, and the
primitive tests make three separate claims for every shape on every axis at
every smoothness:

- **once each direction**, which rules out two triangles facing opposite ways
  across one edge;
- **answered from the other side**, which rules out a border;
- **positive signed volume**, which is the only check that catches a part wound
  entirely inside out. A mirrored copy is exactly that until its winding is
  reversed.

Key edges on **position, never on index**. A cylinder's wall and its caps are
separate patches, so they get crisp normals, and they share positions but not
indices. An index-keyed count calls every rim a hole. `+ 0` after `toFixed`
collapses negative zero, or a seam at `sin(±π)` reads as two places.

## Fourteen — the reference reader changes your data

Every writer is read back through three.js's loaders, because these bytes are
opened by Blender, by slicers and by other people's renderers:

- `ColorManagement.enabled = false` at module scope, or three converts colours
  on the way in and no comparison means anything. `PLYLoader` then hands back
  the raw bytes.
- GLB colours are written **linear** (`srgbToLinear`), as glTF's
  `baseColorFactor` requires. The preview converts its vertex colours the same
  way, which is what makes the preview and the file agree. MTL's `Kd` stays
  sRGB, because importers convert it themselves.

## Fifteen — the parts were right and the model still looked like nothing

A reader's complaint about the version above: the result does not look like the
thing in the photo. Every part was there, named and joined. But the model
guesses centimetres from memory, so every armchair had the same proportions, and
one flat colour a part says "brown" about a grained chair and nothing about a
puzzle cube. Both were fixed with the photo, which is evidence the model's answer
is not:

- **`photo-fit.ts` moves the parts to where the photo shows them.** Vision models
  draw boxes within a few pixels and guess sizes badly, so the second question
  asks for boxes. The camera (six numbers, no roll) and every part's ends are then
  solved together by least squares, with the description as a weak prior.
- **`photo-skin.ts` paints the photo on.** With the camera solved, every point has a
  place in the picture. What the camera did not see borrows from the mirror
  image, then from the other side, then takes the part's typical colour.
- **`mould.ts` rounds a body out of its outline** for what has no parts: a brain, a
  person. `kind` in the first answer decides.

Two things were tried in the prompt and did not work, and should not be tried again
without a different model: asking for a lean in degrees, and asking for the point
where a cube's three visible faces meet. The second came back a tenth of the
picture away, and made the fit worse than having no mark.

## Sixteen — ask for four legs, not for the front legs

Asked where the "front legs" and then the "back legs" were, the model marked one
leg under both names and left out the nearest leg of the chair. The same with a
back's three slats: all three boxes came under the first. `locateItems` asks one
question for everything that stands on the floor ("4 in all, each on a different
spot"), one for the rungs of a ladder and one for a front-and-back pair. Which is
which is settled by the fit. Lines are asked for **before** boxes: with the box
already written, the line was the middle of the box, upright, whatever the leg did.

## Seventeen — what the fit must not be allowed to do

Left alone, least squares takes the cheapest way out, and it is never the one meant:

- **Legs came off.** Parts that met are held together, and the test for it is made
  _where they meet_. Comparing whole bounding boxes, a leg leaning in under the
  seat with its foot counted as touching while its top stood nine centimetres
  behind.
- **The camera walked round the mug** to make a handle look shorter. A handle's
  middle is held on the body's surface, where the builder will put it.
- **Seats went flat.** Closer and less far down leaves a chair's feet where they
  were and turns its seat edge-on. The distance has a real prior now.
- **Slats fell onto each other**, and a rail called "front" ran along the side. Order
  is held, and `turnRails` tries the other reading.

## Eighteen — the outline is the best evidence there is

`cutOut` floods the backdrop in from the edge of the picture. It costs nothing, and
its outline, measured in 32 directions, settles more than all the boxes:

- **A cube's near corner.** With 16 directions and a ragged mask it landed a
  twenty-fifth of the picture off, and the yellow top was painted down over the red
  side. With 32 and a clean mask it lands within a pixel or two. Both halves
  matter: `shave` takes grains of the backdrop off the mask, and sparing even the
  three-pixel ones put the corner back where it was.
- **Sharp or rounded.** Told a puzzle cube is one box, the model still answered
  `rounded_box`. `sharpenBlocks` looks at how near the block's corners come to the
  outline. A rounded block's radius is also held to a tenth of its long half:
  a third of its short half, which suits a cushion, makes a cube a pebble.
- **An arch.** A chair's arched back is a rectangle in the answer. `widenBacks` takes it
  out to the outline and `trimPanels` cuts it back to the curve, in the panel's own
  plane and by the same amount front and back, so it stays flat and closed.

`bleedObject` paints the backdrop over with the nearest object colour first. Parts
never land to the pixel, and what sticks out would wear a stripe of studio white.

## Nineteen — the bugs of a painted model are silent

- glTF's `v` runs down from the top and OBJ's runs up from the bottom. Getting one
  wrong opens everywhere, upside down. `textured.test.ts` reads the colour under the
  top of the model out of both.
- Splitting long edges must be decided **per edge**, or two triangles disagree about
  the edge they share and the solid opens.
- A cube seen from a corner looks the same from every quarter turn. A test that asks
  a fit which side is the front needs an object that has one.

---

## Twenty — a photo from straight on has no corner to solve

A reader sent a drawing of a tank from its side and a photo of a cricket bat from its
front, and neither came back recognisable. `fitToPhoto` looks for a camera that stands at
a corner and looks down a little. Shown the tank it found one, 18° off the nose, and
stretched the tank until it agreed.

The first answer now says how the photo was taken, and a `square` one is not solved at
all. Where a part is in the picture is where it is, and its outline there is its shape.
The description is asked only for what a flat picture leaves out: how deep each part is
and how far forward it stands.

| File                       | Settles                                                         |
| -------------------------- | --------------------------------------------------------------- |
| `square-side.ts`           | which side the photo shows, and where in it each part is        |
| `square-shapes.ts`         | what the pixels say: circles, rods, profiles, whose pixel it is |
| `square-part.ts`           | the shape of one part: block, disc, ball, rod, handle or turned |
| `square-depth.ts`          | how far forward each part stands                                |
| `trace.ts`, `cut-solid.ts` | an outline from pixels, and a closed solid from an outline      |
| `square-view.ts`           | runs them in order                                              |

The model calls a teapot seen from a little above its side a `corner`. So a fitted model is
checked against the cut-out (`agreement`). The ones that came out right cover 97% of it and
up, the teapot 91%. Under 94% the straight-on way is tried instead, and kept if the parts
would then be about where they were marked.

## Twenty-one — one pixel drawn out over thirty

The sides of that bat wore the grain of its edge as stripes. A face turned 88° from the
camera still counted as seen, so one column of pixels was drawn out over the whole side.
Straight on, whatever is that flat is an edge, and is not painted from the photo
(`MIN_FACING_SQUARE`). It gets a small soft tile of the colours round the part's own rim
(`softTile`): round the corner from a car's roof is more roof, and not the window under it.

A far side is the near one mirrored for a car and not for a clock, which has no second dial
behind it. `isTwoSided` is that difference.

## Twenty-two — "in a row" needs a word for it

With nowhere to say five, the model wrote a tank's road wheels as one pair under the middle
of the hull, having just said "in a row" in its own `layout`. A **row** is a part kind like
a bar: the parser writes the pieces out and nothing after it knows. How many there are is
settled by the boxes.

It still describes the same wheels twice, as "wheels" and as a "wheel row", and runs the
row across the tank instead of along it. So no two wheels share a box while there are boxes
to spare (`pairUp`), a wheel's neighbour is not what it stands on, the wheels along one side
are put in line, and `onceEach` leaves one part in each place.

## Twenty-three — whose pixel is it

One box went round a whole steam engine and was called the body. Cut along the outline
inside it, the funnel is as deep as the boiler. `shareOut` gives every pixel one owner, and
each rule in it has a picture behind it:

- What no box took in, such as a tank's tracks, goes to the block it touches.
- A handle's box reaches into its jug, and taking the handle out left a slot. It is healed.
- A scrap of the cabin's box lay beyond a helicopter's tail. Healing the gap between the
  two made the tail as wide as the cabin, so crumbs go first (`withoutCrumbs`).
- A rotor's mast came out as a ridge from one side of the cabin to the other (`mastsOn`).
- The line a drawing stands on is ground (`groundUnder`).

## Twenty-four — clean the cut-out before measuring from it

- **A hard shadow is no backdrop.** It became a slab under a clock and made one of its legs
  three times as thick as the other. `withoutShadow` runs before anything is measured.
- **A pale patch of a dial is not a hole.** It was taken for backdrop, and the backdrop is
  painted over, so the clock lost its 4. `filledIn` is for colours only.
- **A second view of the same violin** beside the first is not part of it. The boxes say
  which one was described (`ownObject`).
- **What is found round a wheel is not all wheel.** The ground and the track pulled a
  fitted circle an eighth of its radius down. `onOneCircle` takes the circle most of the
  points are on, and lets the rest go.

## Twenty-five — believe the layout before the sizes

Sizes are what the model mixes up. It wrote a helicopter's windows as wide as the photo
shows them and its tail straight behind it, and only one of those can be seen from the
front. `readSide` scores every side on both, and where things are outweighs how wide they
are said to be. Depth is held to what is true of anything in a photo: it can be seen, so it
is not buried, and it is joined to the rest (`standForward`, `closeUp`).

## Twenty-six — ask for the whole before the parts

A rifle photographed from its side came back as thick as a plank. The model knows how
thick a rifle is: asked for the whole of it, it said 5 cm. Part by part, in the same
answer, it gave the receiver 8 and the stock 9. So the answer states `size_cm` before its
parts, and `thinTo` keeps the parts within that depth. `height_cm` is still read, for
callers over MCP.

The depth is read against the object's length in the photo, not taken in centimetres, and
is swapped with the length when the model gave them the other way round than its parts lie.
Wheels go on the outside of the body afterwards, so a car is a little wider than was said.

## Twenty-seven — some shapes are not a list of parts

A battle tank came back as streaked boxes and a ribbed water tank as a smear. No prompt
mends that: the answer has nowhere to say it. [TripoSR](https://github.com/VAST-AI-Research/TripoSR)
(MIT) looks at one photo and answers how solid every point in a cube is.

It was offered for photos from a corner only at first, because a rifle cut along its outline
is better than a guess at its depth. Then a chair photographed from the front was checked on
the page: a good front, slabs from every other side, and no button. Most product photos are
taken from the front, so it is offered under every model, and the reader can switch back.

## Twenty-eight — nobody wants a 500 MB button

The first version ran the model in the reader's browser: 514 MB to fetch, 2.7 GB of memory,
and two minutes on a laptop without a graphics card. It worked, and it was thrown away
before it shipped, because nobody waits for that. It now runs on Hugging Face's ZeroGPU,
which lends a free account a graphics card for as long as a call takes. That is 0.3 seconds
a photo, and phones can use it.

The app is in [`spaces/image-to-3d/`](../../spaces/image-to-3d/README.md) and has to be
uploaded to its Space by hand after a change. Three rules of the house:

- **The account has to be more than 30 days old**, or the free hardware is not offered.
- **Runs are counted against whoever asks.** So the reader's browser asks, and not this
  site's server: every reader has their own few a day, and the account's own allowance is
  not touched. Signed out, a connection got six runs in a day before it was refused. The
  number is not documented, and people behind one address share it.
- **It sleeps after two days without a visitor.** Being asked wakes it. A sleeping app
  answers a browser with something that looks like a dead connection, so `askForVolume`
  asks Hugging Face what stage it is at before it calls it unreachable.

TripoSR's own demo Space is broken because `torchmcubes` no longer compiles. Ours never
imports it: the app sends back a grid, and the surface is found here.

## Twenty-nine — a refusal that arrives as `null`

Gradio answers a failed call with `event: error` and `data: null`. "You have used up today's
runs" and "that is not a picture" were the same nothing. The app now catches both and
answers with a word for each. The quota error is not a `gr.Error`: it is a class of
Hugging Face's own with its reason in `detail["title"]`, and the first attempt at this
missed it.

## Thirty — a grid of colours has rings in it

The grid is sent as bytes: under half a megabyte once zipped, and within 0.11 of a cell of the
exact surface. Its colours were the trouble. TripoSR's change quickly with depth, so blending
the eight corners round a point gave a different answer wherever the surface passed between
two layers, and every curved back had rings like a map's. `colorsAt` blends a few layers and
counts mostly the corners inside the object. With the outside counted in full, the rings
went and a red teapot turned pink.

## Thirty-one — the model's colours are not the photo's

TripoSR's own colours are a blur. The photo is laid on every face it shows, and the blur is
used behind. Three things had to be right for that:

- **Where the camera stood.** The model assumes 1.9 away and a view of 40 degrees, and the
  photo was taken from wherever it was. `fitSculptCamera` moves a camera until the shape's
  outline lies on the object's. From one starting distance the search stopped on a poor
  answer, so it lays the two boxes on each other from seven, and goes on from the best.
- **Which way is up.** A photo looking down gives a model that leans back. `uprightTilt`
  turns it until the box round it is smallest.
- **How light the back is.** The tank's unseen side was a paler grey than its front.
  `matchColours` moves the unseen colours to the lightness the photo has.

## Thirty-two — the sculptor sculpts what it is given

`cutOut` is made for fitting parts, and two of its habits became solid objects here. The
white letters on a black water tank are the colour of the backdrop, so they were holes
(`withoutPinholes`). The soft shadow under the army tank came out as a flat plate
(`withoutFloorShade`).

The shadow rule went wrong in both directions first. Narrow, it took the pale half of the
shadow and left the dark half. Wide, it took the head off a hammer and the foot off a lamp,
which are as grey as a shadow. A shadow **fades**: the lightest of the tank's was 0.27 of
the backdrop's light above the darkest, and the hammer and the lamp were one grey all
over. When in doubt it leaves the shadow, because a sliver of floor costs less than a part.

`cutOut` had a fault of its own, which the first real photos sent to the Space showed. It let
a backdrop get as much lighter as it may get darker, so the white seat of a chair on grey was
more grey, and a white robot lost its face. Shadows are deep and light is not: `LIGHT_DRIFT`.

## The unit, which is not a bug

STL, OBJ and PLY are unitless and every program assumes millimetres. glTF's
unit is the metre, so the same 100 mm mug is `100` in three files and `0.1` in
the GLB. The specification wins, and the line under the format picker says
which unit is being written.

---

## What it costs

Measured live on 2026-12-24, thinking off, both questions, up to eight calls at once:

| Subject              | Parts | Seconds       | Neurons       |
| -------------------- | ----- | ------------- | ------------- |
| puzzle cube photo    | 4     | 9–12 + 4–19   | 35–36 + 8–29  |
| drawn mug            | 2     | 10 + 2        | 33 + 6        |
| drawn desk lamp      | 5     | 15 + 5        | 42 + 10       |
| drawn truck          | 7     | 19 + 6        | 47 + 11       |
| group of five things | 5     | 20–22 + 6     | 46–53 + 11    |
| plastic chair photo  | 5–6   | 23–26 + 7–12  | 52–54 + 12–20 |
| drawn bar stool      | 5     | 26 + 4        | 58 + 13       |
| slatted chair photo  | 7–8   | 27–31 + 6–10  | 54–59 + 14–18 |
| armchair photo       | 8     | 23–33 + 9–12  | 52–65 + 21    |
| brain, standing man  | 3–6   | 11–22, no 2nd | 34–49         |
| cricket bat photo    | 2     | 16 + 2–3      | 33–35 + 6–7   |
| drawn tank, side on  | 9     | 30–39 + 9–10  | 51 + 15       |

In the tab, on a four-core laptop: the cut-out takes 0.1–0.4 s, `prepareModel` about
a second, and each change of smoothness 0.1–1.3 s.

Better shape costs no neurons and none of this site's time:

| Step                           | Time                               |
| ------------------------------ | ---------------------------------- |
| the graphics card, for a photo | 0.3 s, and 1.6–2.8 s after a rest  |
| there and back                 | 2–3 s, and up to 17 s after a rest |
| all three surfaces, in the tab | 1.4–2 s on a two-core i3           |
| each change of smoothness      | 0.7–0.8 s                          |

The free plan is 10,000 neurons a day **per Cloudflare account**, and it is
shared with every worker on that account. The Watermark Remover's FLUX call
alone costs about 1,500. The counters in `constants.ts` — eight a day per
visitor, sixty for the site — are set so this tool spends about half of the day at
its worst case, not all of it. The action logs the neurons a truncated answer
burned, because a model that rambles to the token ceiling is the one case that
costs ten times over.

## What it cannot do

- **One pass, no review.** img2threejs works because a frontier agent renders
  its model and looks at it eight times. Here a 26B model answers once. A refine
  pass — render, send the render back with the spec, ask for corrections — would
  double the cost and is the obvious next step if the budget allows.
- **The far side is a guess.** One photo shows one side. The rest is the near side
  mirrored, or a flat colour, and the join between the two can show as a jagged
  edge.
- **From a corner, curves become straight.** An arm that sweeps down into a leg is a bar
  and a bar. Better shape keeps the curve.
- **From a corner, holes are painted on.** A woven back is a solid panel with a picture of
  holes. Better shape opens the large ones, such as those between a chair's slats.
- **Better shape is soft.** Edges are rounded, small things melt together, and the far side
  is a guess in blurred colour. Where the photo ends and that colour begins, the join shows
  on anything shiny.
- **Better shape has a few runs a day**, and one connection shares them. It also needs a
  cut-out, and a connection.
- **Better shape cannot be reached over MCP**, from the extension or from a bot. Its runs are
  counted against whoever asks, and asked from this server they would all be ours.

## Evaluating a prompt change

The front view of a blockout hides most of what is wrong with it. Before
changing the prompt, run it against several photos and render the resulting
spec from the front, the side, three-quarters and the top. A forty-line
software rasteriser over `buildObjectMesh` is enough, and it needs no browser.
Every lesson above was found that way, not by reading JSON. Draw it from the
photo's own viewpoint first, next to the photo, and then from behind: the skin makes the
first look right whatever the shape is.

Use objects whose right answer you know. Write a few as an `ObjectSpec`, render
them from a corner, send the render, and score the answer by silhouette overlap
from several sides. It turns "looks better" into a number and tells the model's
mistakes from the builder's (lesson twelve). The number is harsh on thin parts, so
look at the picture too. Save the raw answers: a change to the parser can then be
replayed over all of them without spending a neuron.

Run each photo more than once. Two runs of one chair on one prompt differed by
more than most prompt changes did. A saved answer is one of those runs: the tank's replayed
well through every change, and then two fresh ones described its wheels twice and stood
them at different depths. Ask again before calling it done.

## The worker

The Handwriting Generator asks it questions too, through the same
`tools/repository/vision-worker.ts`, so a change to the contract or the model is a
change to both tools. Both spend the same daily allowance.

Its source lives in the Cloudflare dashboard. It is reproduced here because the
repository depends on its contract: `{ system, prompt, image, schema,
max_tokens }` in, `{ model, result }` or `{ error: { code, detail } }` out.

```js
const MODEL = "@cf/google/gemma-4-26b-a4b-it";
const MAX_IMAGE_CHARS = 2_000_000; // base64 data URI, ~1.5 MB
const MAX_TEXT_CHARS = 20_000;
const MAX_TOKENS = 6000;

const json = (body, status = 200) =>
    new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
    });
const fail = (code, status, detail = "") => json({ error: { code, detail } }, status);

function sameKey(given, expected) {
    const a = new TextEncoder().encode(given);
    const b = new TextEncoder().encode(expected);
    return a.length === b.length && crypto.subtle.timingSafeEqual(a, b);
}

export default {
    async fetch(request, env) {
        if (request.method !== "POST") return fail("METHOD_NOT_ALLOWED", 405);

        const auth = request.headers.get("authorization") ?? "";
        const key = auth.startsWith("Bearer ") ? auth.slice(7) : "";
        if (!env.API_KEY || !sameKey(key, env.API_KEY)) return fail("UNAUTHORIZED", 401);

        let body;
        try {
            body = await request.json();
        } catch {
            return fail("INVALID_INPUT", 400, "body is not JSON");
        }

        const { system, prompt, image, schema } = body ?? {};
        if (
            typeof system !== "string" ||
            typeof prompt !== "string" ||
            system.length + prompt.length > MAX_TEXT_CHARS
        )
            return fail("INVALID_INPUT", 400, "system and prompt must be strings within the limit");
        if (typeof image !== "string" || !/^data:image\/(png|jpeg|webp);base64,/.test(image))
            return fail("INVALID_INPUT", 400, "image must be a png/jpeg/webp data URI");
        if (image.length > MAX_IMAGE_CHARS) return fail("IMAGE_TOO_LARGE", 413);

        const input = {
            messages: [
                { role: "system", content: system },
                {
                    role: "user",
                    content: [
                        { type: "text", text: prompt },
                        { type: "image_url", image_url: { url: image } },
                    ],
                },
            ],
            max_completion_tokens: Math.min(Number(body.max_tokens) || 4096, MAX_TOKENS),
            temperature: 0.2,
            // See lesson one.
            chat_template_kwargs: { enable_thinking: false },
        };
        if (schema && typeof schema === "object")
            input.response_format = { type: "json_schema", json_schema: schema };

        try {
            const result = await env.AI.run(MODEL, input);
            return json({ model: MODEL, result });
        } catch (error) {
            const detail = String(error?.message ?? error).slice(0, 500);
            const code = /4006|daily free allocation/i.test(detail)
                ? "QUOTA_EXHAUSTED"
                : /5028|deprecated/i.test(detail)
                  ? "MODEL_RETIRED"
                  : "MODEL_ERROR";
            return fail(code, code === "QUOTA_EXHAUSTED" ? 429 : 502, detail);
        }
    },
};
```

Bindings: Workers AI as `AI`, and a secret `API_KEY` equal to this deployment's
`IMAGE_TO_3D_API_KEY`. The worker has no per-address limit of its own: it would
only ever see this server's address (see the Watermark Remover's case study),
so the per-visitor counter lives in the action.

## What the first version left behind

`tools/domain/segmentation.ts`, `tools/domain/cutout-memory.ts` and
`tools/components/image-dropzone.tsx` were lifted out of this module when the
Background Remover needed them, and they stay. The direct `onnxruntime-web`
dependency and its type shim existed only for the depth model and were
removed; the Background Remover's library brings its own copy. Readers who used
the depth model still had it in a Cache API bucket, so `public/sw.js` deletes
`toolforge-depth-model` on activation (`RETIRED_CACHES`).
