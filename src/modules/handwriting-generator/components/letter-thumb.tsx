"use client";

import { useEffect, useRef } from "react";

import type { CleanPage, Letter } from "../types";

/** One letter cut out of the photo, on white whatever the theme: it is a picture of paper. */
export function LetterThumb({
    page,
    letter,
}: {
    readonly page: CleanPage;
    readonly letter: Letter;
}) {
    const ref = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        const canvas = ref.current;
        const context = canvas?.getContext("2d");
        const { rect, patches } = letter;

        if (canvas === null || context === null || context === undefined) {
            return;
        }

        canvas.width = rect.width;
        canvas.height = rect.height;

        const image = context.createImageData(rect.width, rect.height);

        for (let y = 0; y < rect.height; y += 1) {
            for (let x = 0; x < rect.width; x += 1) {
                const index = (rect.y + y) * page.width + rect.x + x;

                // Ink from a neighbour is left out here exactly as it is on the page.
                image.data[(y * rect.width + x) * 4 + 3] = patches.includes(page.labels[index])
                    ? page.data[index]
                    : 0;
            }
        }

        context.putImageData(image, 0, 0);
    }, [page, letter]);

    return (
        <canvas
            ref={ref}
            width={1}
            height={1}
            aria-hidden="true"
            className="block max-h-9 max-w-full object-contain"
        />
    );
}
