# Screenshot Editor

`src/modules/screenshot-editor/` — marks, a crop and a frame around a screenshot.

---

## One painter for the screen and the file

`paintScene` draws the preview and the download from the same plan, at two
scales. `planScene` decides every position without a canvas, which is what the
tests read. A second renderer for the preview is how a download ends up with its
shadow in another place.

## Everything is kept in the picture's own pixels

Marks, the crop and the pointer are all in the original picture's pixels, and
`toScene` and `toPicture` are the only way across. So a crop, a frame, a padding
change or a 2× export moves no mark, and a crop can be taken back. While cropping,
the stage shows the whole picture without its frame, or what was cut away could
not be reached again.

Sizes are a share of the picture's longest side. A four-pixel arrow is bold on a
cropped button and a hair on a 4K screen.

## Ink is picked before areas

`markAt` asks marks with ink first. A spotlight or a blur is usually large and
often drawn last, and by plain stacking order it would cover every arrow on it.
A line is picked by its distance and not by its box, because a long diagonal's
box is half the picture.

## Two spotlights are one hole

Dimming is its own layer with the spotlights erased from it. Cutting holes in
one path fails where two overlap: whichever fill rule is used, the overlap goes
dark again.

## A label keeps its focus on a phone

A touch fires its mouse events after its pointer events. Placing a label focuses
its text field on `pointerup`, and the `mousedown` that follows would move focus
to the stage and close the keyboard. The stage prevents that default and takes
focus by hand on `pointerdown`.

## Blur here is for looks

It is the same code as Blur & Redact, and the same limit applies: blurred text can
sometimes be worked out. The panel says so beside the control and points at the
black box.
