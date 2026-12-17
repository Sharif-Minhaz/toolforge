"use client";

import { useEffect, useRef } from "react";

import { cn } from "@/lib/utils";
import { releaseCanvas } from "@/modules/tools/domain/canvas";
import { PREVIEW_SCALE } from "../domain/constants";
import { drawPage } from "../domain/pages";
import type { Rgb } from "../types";
import type { WrittenPages } from "./use-written-pages";

type PagePreviewProps = {
    readonly written: WrittenPages;
    readonly index: number;
    readonly colour: Rgb;
    readonly label: string;
    readonly className?: string;
};

/** One page, drawn by the same code as the download, at screen size. */
export function PagePreview({ written, index, colour, label, className }: PagePreviewProps) {
    const ref = useRef<HTMLCanvasElement>(null);
    const { geometry } = written;

    useEffect(() => {
        const page = written.pages[index];

        // A frame later, so the press that asked for this has been painted first:
        // a page takes a few tenths of a second to draw.
        const frame = window.requestAnimationFrame(() => {
            const canvas = ref.current;

            if (page === undefined || canvas === null) {
                return;
            }

            const drawn = drawPage({
                page,
                geometry: written.geometry,
                options: written.options,
                colour,
                scale: PREVIEW_SCALE,
                seed: `${written.seed}-${index}`,
            });

            if (drawn !== null) {
                canvas.width = drawn.width;
                canvas.height = drawn.height;
                canvas.getContext("2d")?.drawImage(drawn, 0, 0);
            }

            releaseCanvas(drawn);
        });

        return () => window.cancelAnimationFrame(frame);
    }, [written, index, colour]);

    return (
        <canvas
            ref={ref}
            width={geometry.width}
            height={geometry.height}
            role="img"
            aria-label={label}
            className={cn("ring-border block h-auto w-full rounded-sm bg-white ring-1", className)}
        />
    );
}
