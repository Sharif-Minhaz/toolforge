# Fisheye Filter

`src/modules/fisheye-filter/` — bending a photo as a fisheye lens does, and
straightening one that a wide lens has bent.

---

## A lens rule, not a bulge

The common filter moves pixels by an invented power curve. It looks bent, and it
cannot straighten a real photo because no lens follows it. `lens.ts` uses the
four rules real lenses follow. A straight photo puts a ray at `tan θ`; a fisheye
puts it at `θ`, `2 sin(θ/2)`, `2 tan(θ/2)` or `sin θ`. Adding undoes the first and
applies the second, and removing is the same formula inverted, so a test can ask
that one cancels the other.

## Checked against ffmpeg

Our own inverse would hide a mistake made in both directions. ffmpeg's `v360`
filter is an unrelated implementation, so its output was compared once by hand on
an 800 × 600 test card, with strength 60% (96° corner to corner):

```bash
ffmpeg -i in.png -vf "v360=input=flat:output=fisheye:id_fov=96:d_fov=96:interp=linear:w=800:h=600" out.png
```

The mean difference was 0.54 of 255 for equidistant and stereographic (`sg`) and
0.45 for orthographic (`og`). At 50% or 70% it was 15 to 21, so the comparison
does tell a wrong angle from a right one.

## Neither direction may leave an empty edge

Adding always looks inward, so every result pixel lands on the picture.
Straightening looks outward and leaves curved gaps along the sides. `fillZoom`
enlarges just enough to hide them, decided by the nearest side. The test walks
the border with the middle in several places, the corner included.

## Near the rim one sample is not enough

At a strong bend one result pixel covers up to eight source pixels along its ray
and less than one across it. Reading one makes fine detail sparkle, so samples
are averaged along the ray only. Colours are weighted by opacity, or a
transparent picture drags its hidden colour into the edge.
