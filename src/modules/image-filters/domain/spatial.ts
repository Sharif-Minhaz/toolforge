/**
 * The looks that read a pixel's neighbours.
 *
 * Every function takes RGBA bytes and returns **new** RGBA bytes with the alpha
 * channel copied across untouched. Radii and block sizes are fractions of the
 * picture's long edge rather than pixels, so the preview (filtered at a fraction
 * of the size) and the export (filtered at full size) show the same picture
 * — a 4-pixel blur on a thumbnail and on a 4000-pixel photograph are not the
 * same effect, and the preview would lie.
 *
 * The exception is `emboss` and `edges`, which are 3 × 3 kernels: they find
 * edges one pixel wide, and one pixel is a different fraction of a different
 * size. The FAQ says so.
 */

import { boxBlur } from "@/modules/tools/domain/box-blur";

type Pixels = Uint8ClampedArray<ArrayBuffer>;

/** Rec. 709 luma, as in the Filter Effects specification's grayscale. */
function luma(r: number, g: number, b: number): number {
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function lumaPlane(data: Uint8ClampedArray, pixelCount: number): Float32Array {
    const plane = new Float32Array(pixelCount);

    for (let index = 0; index < pixelCount; index += 1) {
        plane[index] = luma(data[index * 4], data[index * 4 + 1], data[index * 4 + 2]);
    }

    return plane;
}

function greyFromPlane(plane: Float32Array, alpha: Uint8ClampedArray): Pixels {
    const output = new Uint8ClampedArray(plane.length * 4);

    for (let index = 0; index < plane.length; index += 1) {
        output[index * 4] = plane[index];
        output[index * 4 + 1] = plane[index];
        output[index * 4 + 2] = plane[index];
        output[index * 4 + 3] = alpha[index * 4 + 3];
    }

    return output;
}

function longEdge(width: number, height: number): number {
    return Math.max(width, height);
}

function clampIndex(value: number, length: number): number {
    return value < 0 ? 0 : value >= length ? length - 1 : value;
}

/** The largest blur, as a fraction of the long edge, at an amount of 100. */
const MAX_BLUR_FRACTION = 0.012;

export function blurRadius(width: number, height: number, amount: number): number {
    return Math.round((amount / 100) * MAX_BLUR_FRACTION * longEdge(width, height));
}

export function blur(data: Uint8ClampedArray, width: number, height: number, amount: number) {
    return boxBlur(data, width, height, blurRadius(width, height, amount));
}

/** Unsharp mask: add back the difference between the picture and a blurred copy. */
export function sharpen(data: Uint8ClampedArray, width: number, height: number, amount: number) {
    const output = new Uint8ClampedArray(data);
    const gain = (amount / 100) * 2.5;

    if (gain === 0) {
        return output;
    }

    const radius = Math.max(1, Math.round(0.002 * longEdge(width, height)));
    const blurred = boxBlur(data, width, height, radius);

    for (let index = 0; index < data.length; index += 4) {
        for (let channel = 0; channel < 3; channel += 1) {
            output[index + channel] =
                data[index + channel] + gain * (data[index + channel] - blurred[index + channel]);
        }
    }

    return output;
}

/** The largest block, as a fraction of the long edge, at an amount of 100. */
const MAX_PIXELATE_FRACTION = 0.06;

export function pixelateBlock(width: number, height: number, amount: number): number {
    return Math.max(
        1,
        Math.round((amount / 100) * MAX_PIXELATE_FRACTION * longEdge(width, height)),
    );
}

export function pixelate(data: Uint8ClampedArray, width: number, height: number, amount: number) {
    const output = new Uint8ClampedArray(data);
    const block = pixelateBlock(width, height, amount);

    if (block === 1) {
        return output;
    }

    for (let top = 0; top < height; top += block) {
        for (let left = 0; left < width; left += block) {
            const bottom = Math.min(height, top + block);
            const right = Math.min(width, left + block);
            const sums = [0, 0, 0];

            for (let y = top; y < bottom; y += 1) {
                for (let x = left; x < right; x += 1) {
                    const index = (y * width + x) * 4;

                    sums[0] += data[index];
                    sums[1] += data[index + 1];
                    sums[2] += data[index + 2];
                }
            }

            const count = (bottom - top) * (right - left);

            for (let y = top; y < bottom; y += 1) {
                for (let x = left; x < right; x += 1) {
                    const index = (y * width + x) * 4;

                    output[index] = sums[0] / count;
                    output[index + 1] = sums[1] / count;
                    output[index + 2] = sums[2] / count;
                }
            }
        }
    }

    return output;
}

/** Applies a 3 × 3 kernel to a luma plane, clamping at the edges. */
function convolve(
    plane: Float32Array,
    width: number,
    height: number,
    kernel: readonly number[],
): Float32Array {
    const output = new Float32Array(plane.length);

    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            let sum = 0;

            for (let ky = -1; ky <= 1; ky += 1) {
                for (let kx = -1; kx <= 1; kx += 1) {
                    sum +=
                        kernel[(ky + 1) * 3 + (kx + 1)] *
                        plane[clampIndex(y + ky, height) * width + clampIndex(x + kx, width)];
                }
            }

            output[y * width + x] = sum;
        }
    }

    return output;
}

/** Sums to zero, so a flat area has no response and lands on exactly mid grey. */
const EMBOSS_KERNEL = [-2, -1, 0, -1, 0, 1, 0, 1, 2] as const;
const SOBEL_X = [-1, 0, 1, -2, 0, 2, -1, 0, 1] as const;
const SOBEL_Y = [-1, -2, -1, 0, 0, 0, 1, 2, 1] as const;

/** Raised relief: the directional kernel's response, centred on mid grey. */
export function emboss(data: Uint8ClampedArray, width: number, height: number): Pixels {
    const response = convolve(lumaPlane(data, width * height), width, height, EMBOSS_KERNEL);

    return greyFromPlane(
        response.map((value) => value + 128),
        data,
    );
}

/** Sobel outlines: the gradient's magnitude, white edges on black. */
export function edges(data: Uint8ClampedArray, width: number, height: number): Pixels {
    const plane = lumaPlane(data, width * height);
    const gx = convolve(plane, width, height, SOBEL_X);
    const gy = convolve(plane, width, height, SOBEL_Y);

    return greyFromPlane(
        gx.map((value, index) => Math.hypot(value, gy[index])),
        data,
    );
}

/**
 * Pencil drawing by colour dodge: the grey picture divided by the inverse of its
 * own blurred negative. Flat areas go white, and only where the picture changes
 * does the "pencil" leave a line.
 */
export function sketch(data: Uint8ClampedArray, width: number, height: number): Pixels {
    const grey = lumaPlane(data, width * height);
    const negative = greyFromPlane(
        grey.map((value) => 255 - value),
        data,
    );
    const radius = Math.max(2, Math.round(0.012 * longEdge(width, height)));
    const blurred = boxBlur(negative, width, height, radius);

    return greyFromPlane(
        grey.map((value, index) => {
            const divisor = 255 - blurred[index * 4];

            return divisor <= 0 ? 255 : (value * 255) / divisor;
        }),
        data,
    );
}

/**
 * Comic-book dots: one round dot per cell, sized by how dark the cell is.
 * Black dots on white, with a one-pixel soft edge so they are not stair-stepped.
 */
export function halftone(data: Uint8ClampedArray, width: number, height: number): Pixels {
    const grey = lumaPlane(data, width * height);
    const plane = new Float32Array(grey.length);
    const cell = Math.max(4, Math.round(0.015 * longEdge(width, height)));

    for (let top = 0; top < height; top += cell) {
        for (let left = 0; left < width; left += cell) {
            const bottom = Math.min(height, top + cell);
            const right = Math.min(width, left + cell);
            let total = 0;

            for (let y = top; y < bottom; y += 1) {
                for (let x = left; x < right; x += 1) {
                    total += grey[y * width + x];
                }
            }

            const darkness = 1 - total / ((bottom - top) * (right - left) * 255);

            if (darkness <= 0) {
                // A pure white cell has no dot. Skipping it also avoids the soft
                // edge turning a dot of radius zero into a grey speck.
                for (let y = top; y < bottom; y += 1) {
                    plane.fill(255, y * width + left, y * width + right);
                }

                continue;
            }

            // A dot of radius cell·√2/2 covers the whole cell, so full black fills it.
            const dotRadius = cell * Math.SQRT1_2 * Math.sqrt(Math.max(0, darkness));
            const centreX = (left + right) / 2;
            const centreY = (top + bottom) / 2;

            for (let y = top; y < bottom; y += 1) {
                for (let x = left; x < right; x += 1) {
                    const distance = Math.hypot(x + 0.5 - centreX, y + 0.5 - centreY);
                    const coverage = Math.min(1, Math.max(0, distance - dotRadius + 0.5));

                    plane[y * width + x] = coverage * 255;
                }
            }
        }
    }

    return greyFromPlane(plane, data);
}
