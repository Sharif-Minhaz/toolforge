import { engineFrom, sealEngine } from "@/modules/tools/domain/pdf-engine";
import type { PageFormat } from "../types";
import { PAGE_DPI, PAGE_SIZES } from "./constants";

/** PDF lengths are points, 72 to the inch. */
const POINTS = 72 / PAGE_DPI;

/**
 * One picture per page, edge to edge, at the paper's real size, so a print at
 * 100% is the size of the page it imitates.
 *
 * @param pages JPEG `data:` URIs.
 */
export async function buildScanPdf(
    pages: readonly string[],
    format: PageFormat,
): Promise<Uint8Array<ArrayBuffer>> {
    const pdfMake = sealEngine(engineFrom(await import("pdfmake")));
    const { width, height } = PAGE_SIZES[format];
    const size = { width: width * POINTS, height: height * POINTS };
    const buffer = await pdfMake
        .createPdf({
            pageSize: size,
            pageMargins: 0,
            content: pages.map((image, index) => ({
                image,
                ...size,
                // Placed rather than flowed: a picture exactly as tall as its page
                // is pushed onto the next one by a rounding error.
                absolutePosition: { x: 0, y: 0 },
                ...(index === 0 ? {} : { pageBreak: "before" as const }),
            })),
        })
        .getBuffer();

    return new Uint8Array(buffer);
}
