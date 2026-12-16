import { pngChunk } from "@/modules/tools/domain/png-chunk";

/**
 * Gives a 256-colour PNG an opacity for every one of its colours.
 *
 * A PNG may list fewer and the rest count as solid. The decoder inside pdfkit
 * (`png-js` 1.1.0) fills the list up to 255 entries rather than 256, so the last
 * colour comes out invisible: holes in the picture, only in files squeezed to a
 * full palette with transparency, which is what pngquant and TinyPNG write. A
 * list that is already complete never reaches that line. A smaller palette is left
 * alone: it has no 256th colour to lose, and a list longer than the palette is a
 * file strict decoders reject.
 */

const PALETTE_COLOUR_TYPE = 3;
const PALETTE_SIZE = 256;

/** Signature, then IHDR's length, type, width, height and bit depth. */
const COLOUR_TYPE_OFFSET = 25;
const SIGNATURE_LENGTH = 8;

export function padPaletteAlpha(bytes: Uint8Array): Uint8Array {
    if (bytes[0] !== 0x89 || bytes[COLOUR_TYPE_OFFSET] !== PALETTE_COLOUR_TYPE) {
        return bytes;
    }

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let at = SIGNATURE_LENGTH;
    let colours = 0;

    while (at + 12 <= bytes.length) {
        const length = view.getUint32(at);
        const end = at + 12 + length;
        const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));

        // tRNS always comes before the picture data.
        if (type === "IDAT" || end > bytes.length) {
            return bytes;
        }

        if (type === "PLTE") {
            colours = length / 3;
        }

        if (type === "tRNS") {
            if (colours !== PALETTE_SIZE || length >= PALETTE_SIZE) {
                return bytes;
            }

            const opacity = new Uint8Array(PALETTE_SIZE).fill(255);

            opacity.set(bytes.subarray(at + 8, at + 8 + length));

            const chunk = pngChunk("tRNS", opacity);
            const padded = new Uint8Array(bytes.length - (end - at) + chunk.length);

            padded.set(bytes.subarray(0, at));
            padded.set(chunk, at);
            padded.set(bytes.subarray(end), at + chunk.length);

            return padded;
        }

        at = end;
    }

    return bytes;
}
