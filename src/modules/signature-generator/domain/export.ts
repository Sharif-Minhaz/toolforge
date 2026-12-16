import { isHexColor } from "@/modules/tools/domain/readable-ink";
import { toFilenameStem } from "@/modules/tools/domain/filenames";
import type { PixelSize } from "@/modules/tools/types";
import { DEFAULT_INK } from "./constants";

type SvgInput = {
    readonly path: string;
    /** What the path was traced at. */
    readonly traced: PixelSize;
    /** How many traced pixels make one at 1×. */
    readonly scale: number;
    readonly ink: string;
};

/**
 * `evenodd` so the hole in an "o" is a hole whichever way round a program
 * draws it. The colour is checked rather than escaped: it is the only value
 * here a reader can type, and it has exactly one valid shape.
 */
export function buildSvg({ path, traced, scale, ink }: SvgInput): string {
    const fill = isHexColor(ink) ? ink : DEFAULT_INK;
    const size = (value: number) => Math.max(1, Math.round(value / scale));

    return `<svg xmlns="http://www.w3.org/2000/svg" width="${size(traced.width)}" height="${size(traced.height)}" viewBox="0 0 ${traced.width} ${traced.height}"><path fill="${fill}" fill-rule="evenodd" d="${path}"/></svg>\n`;
}

/** `signature-olivia-hartman.png`, or `signature.png` for a drawn one. */
export function buildSignatureFilename(name: string, extension: "png" | "svg"): string {
    const trimmed = name.trim();

    return trimmed === ""
        ? `signature.${extension}`
        : `signature-${toFilenameStem(`${trimmed}.${extension}`).toLowerCase()}.${extension}`;
}
