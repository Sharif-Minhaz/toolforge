const ORIENTATION_TAG = 0x0112;
const SHORT_TYPE = 3;

/** The `Exif\0\0` header an EXIF block carries before its TIFF bytes in JPEG and, often, WebP. */
export const EXIF_HEADER = new Uint8Array([0x45, 0x78, 0x69, 0x66, 0x00, 0x00]);

export function hasExifHeader(bytes: Uint8Array): boolean {
    return EXIF_HEADER.every((byte, index) => bytes[index] === byte);
}

/** The TIFF bytes inside an EXIF block, with or without the `Exif\0\0` header. */
export function tiffOf(block: Uint8Array): Uint8Array {
    return hasExifHeader(block) ? block.subarray(EXIF_HEADER.length) : block;
}

/**
 * The orientation tag from IFD0, or `null` when there is none or the TIFF is
 * damaged. Read here rather than through the tag parser because the stripper
 * needs it synchronously, and it is the one tag the stripper writes back.
 */
export function readOrientation(tiff: Uint8Array): number | null {
    if (tiff.length < 8) {
        return null;
    }

    const little = tiff[0] === 0x49 && tiff[1] === 0x49;
    const big = tiff[0] === 0x4d && tiff[1] === 0x4d;

    if (!little && !big) {
        return null;
    }

    const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
    const ifd = view.getUint32(4, little);

    if (ifd + 2 > tiff.length) {
        return null;
    }

    const count = view.getUint16(ifd, little);

    for (let index = 0; index < count; index++) {
        const entry = ifd + 2 + index * 12;

        if (entry + 12 > tiff.length) {
            return null;
        }

        if (view.getUint16(entry, little) === ORIENTATION_TAG) {
            if (view.getUint16(entry + 2, little) !== SHORT_TYPE) {
                return null;
            }

            const value = view.getUint16(entry + 8, little);

            return value >= 1 && value <= 8 ? value : null;
        }
    }

    return null;
}

/**
 * The orientation a JPEG carries, or `null` when it names none.
 *
 * Walks the segments ahead of the picture data and stops there: EXIF is always
 * in front of it, and a multi-megabyte scan has nothing more to say.
 */
export function readJpegOrientation(bytes: Uint8Array): number | null {
    let at = 2;

    while (at + 4 <= bytes.length && bytes[at] === 0xff) {
        const marker = bytes[at + 1];

        // Fill bytes: any number of 0xFF may precede a marker.
        if (marker === 0xff) {
            at += 1;
            continue;
        }

        if (marker === 0xda) {
            return null;
        }

        const length = (bytes[at + 2] << 8) | bytes[at + 3];
        const payload = bytes.subarray(at + 4, at + 2 + length);

        if (marker === 0xe1 && hasExifHeader(payload)) {
            return readOrientation(tiffOf(payload));
        }

        at += 2 + length;
    }

    return null;
}

/** Orientations 5 to 8 are drawn turned a quarter, so width and height swap. */
export function isQuarterTurned(orientation: number | null): boolean {
    return orientation !== null && orientation >= 5;
}
