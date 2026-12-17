import { context2d, createCanvas, releaseCanvas, toPngBlob } from "@/modules/tools/domain/canvas";
import type { Rect } from "@/modules/tools/types/regions";
import type { CleanPage, WritingLanguage } from "../types";
import { AI_PICTURE_EDGE, AI_PICTURE_QUALITY, RECOGNISER_LETTER_HEIGHT } from "./constants";

/** Paper left around the writing. A letter that touches the edge is read badly. */
const MARGIN = 0.02;

/** The part of the page with writing on it. */
export function writtenArea({ width, height, patches }: CleanPage): Rect {
    const margin = Math.round(Math.max(width, height) * MARGIN);
    let left = width;
    let top = height;
    let right = 0;
    let bottom = 0;

    for (const { rect } of patches) {
        left = Math.min(left, rect.x);
        top = Math.min(top, rect.y);
        right = Math.max(right, rect.x + rect.width);
        bottom = Math.max(bottom, rect.y + rect.height);
    }

    const x = Math.max(0, left - margin);
    const y = Math.max(0, top - margin);

    return {
        x,
        y,
        width: Math.max(1, Math.min(width, right + margin) - x),
        height: Math.max(1, Math.min(height, bottom + margin) - y),
    };
}

/** How far to shrink a page so its letters are the size the recogniser reads best. */
export function recogniserScale({ patches, stroke }: CleanPage): number {
    const heights = patches
        .map(({ rect }) => rect.height)
        // Dots and commas say nothing about how tall the letters are.
        .filter((height) => height > stroke * 2.5)
        .toSorted((a, b) => a - b);
    const height = heights[Math.floor(heights.length / 2)];

    return height === undefined ? 1 : Math.min(1, RECOGNISER_LETTER_HEIGHT / height);
}

/** Black on white, levelled and free of the paper: far easier to read than the photo was. */
async function drawPage(
    page: CleanPage,
    area: Rect,
    scale: number,
    encode: (canvas: HTMLCanvasElement) => Promise<Blob | null>,
): Promise<Blob | null> {
    const full = createCanvas(area);
    const small = createCanvas({
        width: Math.max(1, Math.round(area.width * scale)),
        height: Math.max(1, Math.round(area.height * scale)),
    });

    try {
        const from = full === null ? null : context2d(full);
        const to = small === null ? null : context2d(small);

        if (full === null || small === null || from === null || to === null) {
            return null;
        }

        const image = from.createImageData(area.width, area.height);

        for (let index = 0; index < area.width * area.height; index += 1) {
            const column = index % area.width;
            const row = (index - column) / area.width;
            const value = 255 - page.data[(area.y + row) * page.width + area.x + column];

            image.data.set([value, value, value, 255], index * 4);
        }

        from.putImageData(image, 0, 0);
        to.drawImage(full, 0, 0, small.width, small.height);

        return await encode(small);
    } finally {
        releaseCanvas(full);
        releaseCanvas(small);
    }
}

export function pictureForRecogniser(
    page: CleanPage,
    language: WritingLanguage,
): Promise<Blob | null> {
    // Bangla is read as well at any size, and its vowel signs are the first to blur.
    const scale = language === "eng" ? recogniserScale(page) : 1;

    return drawPage(page, writtenArea(page), scale, toPngBlob);
}

/**
 * The writing alone, cropped and without its paper. Nothing else that was in the
 * photo leaves the device, and the model gets every pixel it looks at as writing.
 */
export function pictureForAi(page: CleanPage): Promise<Blob | null> {
    const area = writtenArea(page);

    return drawPage(
        page,
        area,
        Math.min(1, AI_PICTURE_EDGE / Math.max(area.width, area.height)),
        (canvas) =>
            new Promise((resolve) => {
                canvas.toBlob(resolve, "image/jpeg", AI_PICTURE_QUALITY);
            }),
    );
}
