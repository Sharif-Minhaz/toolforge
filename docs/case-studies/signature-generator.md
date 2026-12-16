# Signature Generator

`src/modules/signature-generator/` — a name in a handwriting face, or a drawn
one, saved as a trimmed transparent PNG or an SVG outline.

---

## The SVG is traced, not written as text

An SVG holding `<text font-family="Mr Dafoe">` is right only where that font is
installed, and everybody else sees Times. Reading glyph outlines from the font
file would need a font parser and the raw file, which `next/font` does not hand
over. So the name is drawn at `TRACE_SCALE` and its edge is followed
(`domain/trace.ts`). The test rasterises the path with librsvg through `sharp`
and compares it with the pixels that went in.

## Only the typeface itself is waited for

`next/font` adds a second face built from a local Arial, to stop the page from
jumping. `document.fonts.load` waits for every face in the family list and
rejects when one fails, so on a device without Arial, which is most Linux ones,
the first release drew no signature at all while the tiles beside it looked
right.

`adjustFontFallback: false` is the documented way to drop that face, and it does
nothing here: the production CSS still carried it. So `ownFace` takes the first
name off the list and only that one is loaded.

Canvas never waits for a font either. It draws at once in whatever is ready, so
`renderTyped` loads the face first, for the letters of this name: a face is split
into subsets and only the one asked for arrives.

## Sixty faces, downloaded as they are scrolled to

All sixty are drawn on the page, and fetching them together would cost over a
megabyte before anything was picked. Each tile is `content-visibility: auto`: a
browser does not lay out what is off screen, so it does not ask for that
typeface either. The tile needs its fixed height for this, or the list jumps as
it fills.

At one font size the letters differ by half, so each face carries a `tile` size
worked out from its own letter height. The signature itself is drawn at one size
and trimmed. Bangla has five, because few open-licence Bangla faces look written
by hand.

## The pen follows speed unless the pen knows pressure

A mouse and a finger both report a constant pressure of 0.5, which is not a
measurement. Only `pointerType === "pen"` is believed; everything else gets its
width from how fast it moved (`ribbon.ts`). Pointer events are unfolded with
`getCoalescedEvents`, or a fast stroke comes out as straight segments.
