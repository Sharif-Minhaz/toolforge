---
title: Image To 3D Volume
emoji: 🧊
colorFrom: gray
colorTo: blue
sdk: gradio
sdk_version: 5.49.1
python_version: 3.10.13
app_file: app.py
pinned: false
license: mit
short_description: One photo in, a solid shape with colours out
preload_from_hub:
  - stabilityai/TripoSR config.yaml,model.ckpt 5b521936b01fbe1890f6f9baed0254ab6351c04a
---

# Image to 3D volume

Runs [TripoSR](https://github.com/VAST-AI-Research/TripoSR) (MIT, by Tripo AI and Stability
AI) on one photo and answers with a grid that says where the object is solid and what
colour it is. Finding the surface in the grid is left to the caller, so a call holds the
GPU for as short a time as possible.

## The call

`POST /gradio_api/call/sculpt` with `{"data": ["<base64 PNG or JPEG>"]}`, then read
`/gradio_api/call/sculpt/<event_id>`.

The picture is a 512 pixel square: the object alone on mid grey (128, 128, 128), centred,
with its longer side across 0.85 of the square. Nothing is stored.

The answer is `{"volume": "<base64>", "seconds": 1.2}`, or `{"refusal": "<reason>"}`:

| Reason        | Meaning                                                       |
| ------------- | ------------------------------------------------------------- |
| `bad_picture` | not a PNG or JPEG of 512 by 512 pixels, or over 1.5 MB        |
| `quota`       | the caller has used up their free runs for the day            |
| `no_gpu`      | no GPU was free                                               |
| `no_answer`   | the model could not make anything of the picture              |

The volume is gzip, and holds three
blocks of bytes one after the other:

| Block  | Size        | Meaning                                             |
| ------ | ----------- | --------------------------------------------------- |
| fine   | 193³        | solidity                                            |
| medium | 129³        | solidity                                            |
| colour | 129³ × 3    | red, green and blue, right only close to the surface |

Corners run from -0.87 to 0.87 along each axis, x fastest, then y, then z. The axes are the
model's: x toward the camera, y to the right, z up. A solidity byte `b` is
`(b - 128) / 127 * 10` on the logarithm of density, measured from the surface: above 128 is
inside.
