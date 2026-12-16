/**
 * Which picture format a file really is, from its first bytes.
 *
 * Never from the file name or the MIME type a browser guessed: a `.jpg` that is
 * really a PNG is the commonest way an image tool silently does the wrong thing.
 */

export type ImageFormat = "jpeg" | "png" | "webp" | "tiff" | "avif" | "heic" | "gif" | "bmp";

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** ISO-BMFF brands, from the `ftyp` box, that mean a HEIF still image. */
const HEIC_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"]);
const AVIF_BRANDS = new Set(["avif", "avis"]);

/**
 * Every size a BMP's second header comes in. `BM` alone is two letters, and a
 * text file that opens with "BMW" has them too.
 */
const BMP_HEADER_SIZES = new Set([12, 40, 52, 56, 64, 108, 124]);

function ascii(bytes: Uint8Array, start: number, length: number): string {
    return String.fromCharCode(...bytes.subarray(start, start + length));
}

export function detectImageFormat(bytes: Uint8Array): ImageFormat | null {
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
        return "jpeg";
    }

    if (bytes.length >= 8 && PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)) {
        return "png";
    }

    if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") {
        return "webp";
    }

    if (bytes.length >= 4) {
        const mark = ascii(bytes, 0, 4);

        if (mark === "II*\0" || mark === "MM\0*") {
            return "tiff";
        }

        if (mark === "GIF8") {
            return "gif";
        }
    }

    if (bytes.length >= 18 && ascii(bytes, 0, 2) === "BM") {
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

        if (BMP_HEADER_SIZES.has(view.getUint32(14, true))) {
            return "bmp";
        }
    }

    if (bytes.length >= 12 && ascii(bytes, 4, 4) === "ftyp") {
        const brand = ascii(bytes, 8, 4);

        if (AVIF_BRANDS.has(brand)) {
            return "avif";
        }

        if (HEIC_BRANDS.has(brand)) {
            return "heic";
        }
    }

    return null;
}
