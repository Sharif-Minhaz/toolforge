"""One photo in, a solid shape with colours out: TripoSR on a borrowed GPU.

The GPU is held only for what needs one. Checking the picture comes before it and packing
the answer after it, and the surface is found by whoever asked.
"""

import base64
import binascii
import gzip
import io
import math
import os
import sys
import time
import types

import spaces  # Before torch: it stands in for CUDA until a GPU is lent.

import gradio as gr
import numpy as np
import torch
import torch.nn.functional as F
from huggingface_hub import hf_hub_download, snapshot_download
from PIL import Image, UnidentifiedImageError

WEIGHTS = "stabilityai/TripoSR"
WEIGHTS_REVISION = "5b521936b01fbe1890f6f9baed0254ab6351c04a"
SOURCE = "stabilityai/TripoSR"  # The Space of the same name holds the model's own code.
SOURCE_REVISION = "f84354eb350eb07a108faf33a6bc564d455f9764"

PICTURE_SIDE = 512
MAX_PICTURE_CHARS = 1_500_000

FINE_SIDE = 193
MEDIUM_SIDE = 129

SURFACE_DENSITY = 25.0
# How far from the surface a byte can tell, on the logarithm of density.
REACH = 10.0
# Corners further than this from the surface are all one value, so that they pack to nothing.
BAND = 2
POINTS_AT_ONCE = 2_000_000


def load_model():
    # The model's code imports two packages only for things not done here: cutting out
    # backgrounds and marching cubes. The second has to be compiled and often will not.
    for name, attribute in (("rembg", "remove"), ("torchmcubes", "marching_cubes")):
        stand_in = types.ModuleType(name)
        setattr(stand_in, attribute, None)
        sys.modules[name] = stand_in

    sys.path.insert(
        0,
        snapshot_download(
            SOURCE,
            repo_type="space",
            revision=SOURCE_REVISION,
            allow_patterns=["tsr/*.py", "tsr/**/*.py"],
        ),
    )

    from tsr.system import TSR

    for filename in ("config.yaml", "model.ckpt"):
        weights = hf_hub_download(WEIGHTS, filename, revision=WEIGHTS_REVISION)

    return TSR.from_pretrained(
        os.path.dirname(weights), config_name="config.yaml", weight_name="model.ckpt"
    ).eval()


model = load_model().to("cuda")


class Refusal(Exception):
    """Why there is no answer, in a word the caller can act on."""


def ask(planes: torch.Tensor, side: int) -> tuple[torch.Tensor, torch.Tensor]:
    """Height above the surface and colour at every corner of a grid, x fastest."""
    renderer = model.renderer
    along = torch.linspace(-renderer.cfg.radius, renderer.cfg.radius, side, device=planes.device)
    z, y, x = torch.meshgrid(along, along, along, indexing="ij")
    points = torch.stack((x, y, z), dim=-1).reshape(-1, 3)
    heights, colours = [], []

    for some in points.split(POINTS_AT_ONCE):
        answer = renderer.query_triplane(model.decoder, some, planes)
        # Density is the exponential of this. Undoing that afterwards would lose the ends.
        heights.append(
            answer["density"][..., 0] + renderer.cfg.density_bias - math.log(SURFACE_DENSITY)
        )
        colours.append(answer["color"])

    return (
        torch.cat(heights).reshape(side, side, side),
        torch.cat(colours).reshape(side, side, side, 3),
    )


def near_surface(heights: torch.Tensor) -> torch.Tensor:
    """Corners with both inside and outside within reach of them."""
    inside = (heights > 0).float()[None, None]
    width = 2 * BAND + 1

    return (
        F.max_pool3d(inside, width, stride=1, padding=BAND)
        * F.max_pool3d(1 - inside, width, stride=1, padding=BAND)
    )[0, 0] > 0


def to_bytes(heights: torch.Tensor, near: torch.Tensor) -> np.ndarray:
    far = torch.where(heights > 0, REACH, -REACH)
    kept = torch.where(near, heights.clamp(-REACH, REACH), far)

    return (kept / REACH * 127 + 128).round().to(torch.uint8).cpu().numpy()


@spaces.GPU(duration=15)
@torch.inference_mode()
def run(picture: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray, float] | None:
    started = time.perf_counter()
    planes = model([picture], device="cuda")[0]

    if not torch.isfinite(planes).all():
        return None

    fine, _ = ask(planes, FINE_SIDE)
    medium, colour = ask(planes, MEDIUM_SIDE)
    near = near_surface(medium)
    painted = torch.where(near[..., None], colour, 0.5)

    return (
        to_bytes(fine, near_surface(fine)),
        to_bytes(medium, near),
        (painted * 255).round().to(torch.uint8).cpu().numpy(),
        time.perf_counter() - started,
    )


def read_picture(encoded: str) -> np.ndarray:
    if len(encoded) > MAX_PICTURE_CHARS:
        raise Refusal("bad_picture")

    try:
        with Image.open(
            io.BytesIO(base64.b64decode(encoded, validate=True)), formats=("PNG", "JPEG")
        ) as picture:
            # Read from the header, before a small file can unpack into a huge one.
            if picture.size != (PICTURE_SIDE, PICTURE_SIDE):
                raise Refusal("bad_picture")

            return np.asarray(picture.convert("RGB"))
    except (binascii.Error, UnidentifiedImageError, OSError, ValueError) as error:
        raise Refusal("bad_picture") from error


def sculpt(picture: str) -> dict:
    """The solid shape of the object in a picture. See the README for what goes in and out."""
    try:
        answer = run(read_picture(picture))
    except Refusal as refusal:
        return {"refusal": str(refusal)}
    except Exception as error:
        # `spaces` raises errors of its own when it will not lend a GPU, each with a title.
        # Gradio passes on neither that nor the message to whoever is waiting.
        title = getattr(error, "detail", {}).get("title")

        if title is None:
            raise

        print(f"{title}: {error}", flush=True)

        return {"refusal": "quota" if "quota" in title.lower() else "no_gpu"}

    if answer is None:
        return {"refusal": "no_answer"}

    fine, medium, colour, seconds = answer
    packed = gzip.compress(fine.tobytes() + medium.tobytes() + colour.tobytes(), compresslevel=6)

    return {"volume": base64.b64encode(packed).decode("ascii"), "seconds": round(seconds, 2)}


with gr.Blocks(title="Image to 3D volume") as demo:
    gr.Markdown(
        "# Image to 3D volume\n"
        "[TripoSR](https://github.com/VAST-AI-Research/TripoSR) as an API. One photo of an "
        "object goes in, and a solid shape with colours comes out. The README says how to "
        "call it. Pictures are not stored."
    )
    gr.api(sculpt, api_name="sculpt", concurrency_limit=4)

demo.queue(max_size=20).launch()
