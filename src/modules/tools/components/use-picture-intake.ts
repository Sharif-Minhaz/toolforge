"use client";

import { useState } from "react";

import { describeError, logEvent } from "@/modules/observability/domain/logger";
import { downscalePixels } from "../domain/downscale";
import { decodeToPixels } from "../domain/image-codec";
import { checkImageFile } from "../domain/image-file";
import { turnClockwise } from "../domain/pixels";
import {
    MAX_PICTURE_PIXELS,
    PICTURE_LIMITS,
    PICTURE_PREVIEW_EDGE,
    type PictureFailureReason,
} from "../domain/single-picture";

export type LoadedPicture = {
    readonly name: string;
    readonly pixels: ImageData;
    /** The reduced copy everything on screen is drawn from. */
    readonly preview: ImageData;
};

type PictureIntake = {
    readonly picture: LoadedPicture | null;
    readonly loading: boolean;
    readonly problem: PictureFailureReason | null;
    /** Takes the first file. Resolves to whether a new picture is now open. */
    readonly open: (files: readonly File[]) => Promise<boolean>;
    /** Lets go of the picture, and of what was wrong with the last file. */
    readonly close: () => void;
    /** Turns the open picture a quarter clockwise, for a photo stored on its side. */
    readonly turn: () => void;
};

const toImageData = ({ width, height, data }: ReturnType<typeof turnClockwise>) =>
    new ImageData(new Uint8ClampedArray(data), width, height);

/**
 * One picture, from a drop, a paste or an address, checked and decoded. A file
 * that is refused leaves the picture already open where it is.
 */
export function usePictureIntake(): PictureIntake {
    const [picture, setPicture] = useState<LoadedPicture | null>(null);
    const [loading, setLoading] = useState(false);
    const [problem, setProblem] = useState<PictureFailureReason | null>(null);

    async function open(files: readonly File[]): Promise<boolean> {
        const file = files[0];

        if (file === undefined || loading) {
            return false;
        }

        const checked = checkImageFile(file, PICTURE_LIMITS);

        setProblem(checked.ok ? null : checked.reason);

        if (!checked.ok) {
            return false;
        }

        setLoading(true);

        try {
            const pixels = await decodeToPixels(file);

            if (pixels === null) {
                setProblem("undecodable");

                return false;
            }

            if (pixels.width * pixels.height > MAX_PICTURE_PIXELS) {
                setProblem("too_many_pixels");

                return false;
            }

            setPicture({
                name: file.name,
                pixels,
                preview: downscalePixels(pixels, PICTURE_PREVIEW_EDGE),
            });

            return true;
        } catch (caught) {
            logEvent("error", "picture.decode_threw", { error: describeError(caught) });
            setProblem("undecodable");

            return false;
        } finally {
            setLoading(false);
        }
    }

    function close() {
        setPicture(null);
        setProblem(null);
    }

    function turn() {
        setPicture((current) =>
            current === null
                ? null
                : {
                      ...current,
                      pixels: toImageData(turnClockwise(current.pixels)),
                      preview: toImageData(turnClockwise(current.preview)),
                  },
        );
    }

    return { picture, loading, problem, open, close, turn };
}
