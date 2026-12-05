/**
 * A box blur over RGBA bytes: the primitive both the Image Filters' Blur and the
 * Blur & Redact tool's blur are built on.
 *
 * Lifted here when the second tool needed it. The alpha channel is copied across
 * untouched; only colour is averaged. A radius under one returns an exact copy.
 */

type Pixels = Uint8ClampedArray<ArrayBuffer>;

function clampIndex(value: number, length: number): number {
    return value < 0 ? 0 : value >= length ? length - 1 : value;
}

/** One running-sum pass along rows or columns, clamping at the edges. */
function blurPass(
    source: Uint8ClampedArray,
    target: Uint8ClampedArray,
    width: number,
    height: number,
    radius: number,
    horizontal: boolean,
): void {
    const length = horizontal ? width : height;
    const lines = horizontal ? height : width;
    const step = horizontal ? 4 : width * 4;
    const lineStep = horizontal ? width * 4 : 4;
    const size = radius * 2 + 1;

    for (let line = 0; line < lines; line += 1) {
        const base = line * lineStep;

        for (let channel = 0; channel < 3; channel += 1) {
            let sum = 0;

            for (let offset = -radius; offset <= radius; offset += 1) {
                sum += source[base + clampIndex(offset, length) * step + channel];
            }

            for (let position = 0; position < length; position += 1) {
                target[base + position * step + channel] = sum / size;

                sum +=
                    source[base + clampIndex(position + radius + 1, length) * step + channel] -
                    source[base + clampIndex(position - radius, length) * step + channel];
            }
        }
    }
}

/**
 * Three box passes in each direction — close enough to a Gaussian that nobody
 * can tell, and a running sum keeps the cost independent of the radius.
 */
export function boxBlur(
    data: Uint8ClampedArray,
    width: number,
    height: number,
    radius: number,
    passes = 3,
): Pixels {
    const output = new Uint8ClampedArray(data);

    if (radius < 1) {
        return output;
    }

    const scratch = new Uint8ClampedArray(data);

    for (let pass = 0; pass < passes; pass += 1) {
        blurPass(output, scratch, width, height, radius, true);
        blurPass(scratch, output, width, height, radius, false);
    }

    return output;
}
