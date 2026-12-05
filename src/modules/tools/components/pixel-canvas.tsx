"use client";

import { useEffect, useRef } from "react";

import { cn } from "@/lib/utils";

type PixelCanvasProps = {
    readonly pixels: ImageData;
    /** The accessible name; a canvas has no text of its own. */
    readonly label: string;
    readonly className?: string;
};

/**
 * Paints `ImageData` into a canvas whose CSS size is the layout's business.
 *
 * Drawn in an effect, because a canvas has no declarative form — the effect sets
 * no React state, so it neither trips the set-state-in-effect rule nor changes
 * anything the server rendered.
 */
export function PixelCanvas({ pixels, label, className }: PixelCanvasProps) {
    const ref = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        const canvas = ref.current;
        const context = canvas?.getContext("2d");

        if (canvas === null || context === null || context === undefined) {
            return;
        }

        // Resizing a canvas reallocates and clears it, so it is done only when
        // the size really changed — a tool that repaints on every drag would
        // otherwise pay for a fresh canvas each frame.
        if (canvas.width !== pixels.width || canvas.height !== pixels.height) {
            canvas.width = pixels.width;
            canvas.height = pixels.height;
        }

        context.putImageData(pixels, 0, 0);
    }, [pixels]);

    return (
        <canvas
            ref={ref}
            role="img"
            aria-label={label}
            className={cn("block h-auto w-full", className)}
        />
    );
}
