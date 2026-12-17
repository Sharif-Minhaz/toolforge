import { fitWithinEdge } from "@/modules/tools/domain/pixels";
import type { PixelSize } from "@/modules/tools/types";
import { browserCanvasFactory, type CanvasFactory } from "@/modules/tools/domain/image-codec";

/**
 * A smaller copy of a picture, for a preview or a thumbnail grid.
 *
 * Filtering a 24-megapixel photograph on every press of a thumbnail would make
 * the controls feel broken, so everything on screen is filtered at a fraction of
 * the size and the full-resolution pass happens once, on export. The `canvas`
 * factory is injected like the codec's, so the sizing is the only part a test
 * needs to reach.
 *
 * Returns the picture itself when it already fits: scaling up would only blur it.
 */
export function downscalePixels(
    source: ImageData,
    maxEdge: number,
    createCanvas: CanvasFactory = browserCanvasFactory,
): ImageData {
    return drawAt(source, fitWithinEdge(source, maxEdge), createCanvas);
}

/**
 * A copy of a picture whose longest edge is `edge`, enlarged at most
 * `maxEnlarge` times. For code that measures strokes, which a tiny picture draws
 * in one or two pixels: enlarged smoothly, their edges can be told apart again.
 */
export function rescalePixels(
    source: ImageData,
    edge: number,
    maxEnlarge: number,
    createCanvas: CanvasFactory = browserCanvasFactory,
): ImageData {
    const scale = Math.min(maxEnlarge, edge / Math.max(source.width, source.height));

    return drawAt(
        source,
        {
            width: Math.max(1, Math.round(source.width * scale)),
            height: Math.max(1, Math.round(source.height * scale)),
        },
        createCanvas,
    );
}

function drawAt(source: ImageData, target: PixelSize, createCanvas: CanvasFactory): ImageData {
    if (target.width === source.width && target.height === source.height) {
        return source;
    }

    const from = createCanvas(source.width, source.height);
    const fromContext = from.getContext("2d");
    const to = createCanvas(target.width, target.height);
    const toContext = to.getContext("2d");

    if (fromContext === null || toContext === null) {
        return source;
    }

    fromContext.putImageData(source, 0, 0);
    toContext.imageSmoothingEnabled = true;
    toContext.imageSmoothingQuality = "high";
    toContext.drawImage(from, 0, 0, target.width, target.height);

    return toContext.getImageData(0, 0, target.width, target.height);
}
