import type { PictureEdit, RgbaImage } from "../types";

import { cropPixels } from "./compose";
import { flipPixels, rotatePixels, rotateQuarterTurns } from "./orient";

/**
 * Hand edits as a list rather than as pixels.
 *
 * Every picture in a batch can be cropped and turned on its own, and keeping a
 * decoded copy of each — let alone of every undo step — is gigabytes at twenty
 * phone photographs. Every edit here is a pure function of the pixels before
 * it, so the list and the original file *are* the edited picture: replaying one
 * over the other gives back the same bytes.
 */
export function applyEdit(image: RgbaImage, edit: PictureEdit): RgbaImage {
    switch (edit.kind) {
        case "crop":
            return cropPixels(image, edit.rect);
        case "turn":
            return rotateQuarterTurns(image, edit.turns);
        case "flip":
            return flipPixels(image, edit.axis);
        case "rotate":
            return rotatePixels(image, edit.degrees);
    }
}

/** Oldest first, each edit taken from the result of the one before. */
export function replayEdits(image: RgbaImage, edits: readonly PictureEdit[]): RgbaImage {
    return edits.reduce(applyEdit, image);
}

/**
 * Whether somebody placed a crop on this picture by hand.
 *
 * A batch's shape lock cuts every picture it is shared with, and a box the
 * reader placed is a more specific answer to the same question — so a picture
 * that has one is left out of the shared cut.
 */
export function hasHandCrop(edits: readonly PictureEdit[]): boolean {
    return edits.some((edit) => edit.kind === "crop");
}
