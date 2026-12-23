import type { PhotoPixels, Vector3 } from "@/modules/image-to-3d/types";

/** A picture painted by a rule, so a test can say exactly what is in it. */
export function paint(
    width: number,
    height: number,
    colourAt: (x: number, y: number) => Vector3,
): PhotoPixels {
    const data = new Uint8ClampedArray(width * height * 4).fill(255);

    for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
            data.set(colourAt(x, y), (y * width + x) * 4);
        }
    }

    return { width, height, data };
}

export const WHITE: Vector3 = [255, 255, 255];
export const RED: Vector3 = [190, 40, 30];
export const BLUE: Vector3 = [30, 60, 170];

export function isIn(x: number, y: number, [left, top, right, bottom]: readonly number[]): boolean {
    return x >= left && x < right && y >= top && y < bottom;
}
