import { context2d, createCanvas } from "@/modules/tools/domain/canvas";
import type { PageInk, PageGeometry, Rgb, WritingOptions } from "../types";
import { layOnPaper } from "./paper";
import { inkPage } from "./raster";

type DrawInput = {
    readonly page: PageInk;
    readonly geometry: PageGeometry;
    readonly options: WritingOptions;
    readonly colour: Rgb;
    /** Pixels per page unit. */
    readonly scale: number;
    /** Each page is its own sheet, so each gets its own creases. */
    readonly seed: string;
};

/** Browser glue: a finished page on a canvas. Everything it shows is decided in what it calls. */
export function drawPage({
    page,
    geometry,
    options,
    colour,
    scale,
    seed,
}: DrawInput): HTMLCanvasElement | null {
    const ink = inkPage(page, geometry, scale);
    const pixels = layOnPaper({
        ink,
        colour,
        paper: options.paper,
        geometry,
        scale,
        strength: options.scan ? options.scanStrength / 100 : 0,
        seed,
    });
    const canvas = createCanvas(ink);
    const context = canvas === null ? null : context2d(canvas);

    if (canvas === null || context === null) {
        return null;
    }

    const image = context.createImageData(ink.width, ink.height);

    image.data.set(pixels);
    context.putImageData(image, 0, 0);

    return canvas;
}
