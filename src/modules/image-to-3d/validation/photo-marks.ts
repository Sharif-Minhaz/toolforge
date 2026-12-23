import { z } from "zod";

import type { LocateItem } from "../domain/locate-request";
import { NO_MARKS, type PhotoBox, type PhotoLine, type PhotoMarks } from "../domain/photo-fit";

/**
 * Reads the model's boxes and lines into picture units.
 *
 * Nothing here can fail the generation. A mark that is malformed, inside out or
 * about a part that was never listed is dropped, and with none left the object
 * keeps the proportions it was first described with.
 */

const coordinate = z.number().finite().min(0).max(1000);
const point = z.tuple([coordinate, coordinate]);

const boxSchema = z.object({
    id: z.number().int(),
    box_2d: z.tuple([coordinate, coordinate, coordinate, coordinate]),
});

const lineSchema = z.object({ id: z.number().int(), bottom: point, top: point });

const marksSchema = z.object({
    boxes: z.array(z.unknown()).catch([]),
    lines: z.array(z.unknown()).catch([]),
});

/** Marks overlapping this much are one piece of the object, marked twice. */
const SAME_BOX_SHARE = 0.7;
const SAME_LINE_UNITS = 25;

function overlap(a: PhotoBox, b: PhotoBox): number {
    const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    const shared = Math.max(0, width) * Math.max(0, height);
    const area = (box: PhotoBox) => (box.right - box.left) * (box.bottom - box.top);

    return shared / (area(a) + area(b) - shared);
}

function sameItem(a: readonly number[], b: readonly number[]): boolean {
    return a[0] === b[0];
}

/** The first of every set of marks that say the same thing about the same item. */
function distinct<Mark>(marks: readonly Mark[], same: (a: Mark, b: Mark) => boolean): Mark[] {
    return marks.filter((mark, index) => !marks.slice(0, index).some((seen) => same(seen, mark)));
}

export function parsePhotoMarks(
    content: string,
    items: readonly LocateItem[],
    picture: { readonly width: number; readonly height: number },
): PhotoMarks {
    let json: unknown;

    try {
        json = JSON.parse(content);
    } catch {
        return NO_MARKS;
    }

    const parsed = marksSchema.safeParse(json);
    const longer = Math.max(picture.width, picture.height);

    if (!parsed.success || longer <= 0) {
        return NO_MARKS;
    }

    // The model measures each side in thousandths of itself; the camera needs
    // one unit for both, or a circle in a wide photo is an ellipse.
    const across = picture.width / longer;
    const down = picture.height / longer;

    const boxes = parsed.data.boxes.flatMap((raw): PhotoBox[] => {
        const box = boxSchema.safeParse(raw);
        const item = box.success ? items[box.data.id - 1] : undefined;

        if (!box.success || item === undefined) {
            return [];
        }

        const [top, left, bottom, right] = box.data.box_2d;

        return right > left && bottom > top
            ? [
                  {
                      pieces: item.pieces,
                      left: left * across,
                      top: top * down,
                      right: right * across,
                      bottom: bottom * down,
                  },
              ]
            : [];
    });
    const lines = parsed.data.lines.flatMap((raw): PhotoLine[] => {
        const line = lineSchema.safeParse(raw);
        const item = line.success ? items[line.data.id - 1] : undefined;

        if (!line.success || item === undefined || !item.upright) {
            return [];
        }

        const [bottomDown, bottomAcross] = line.data.bottom;
        const [topDown, topAcross] = line.data.top;

        return bottomDown > topDown
            ? [
                  {
                      pieces: item.pieces,
                      bottom: [bottomAcross * across, bottomDown * down],
                      top: [topAcross * across, topDown * down],
                  },
              ]
            : [];
    });

    return {
        boxes: distinct(
            boxes,
            (a, b) => sameItem(a.pieces, b.pieces) && overlap(a, b) > SAME_BOX_SHARE,
        ),
        lines: distinct(
            lines,
            (a, b) =>
                sameItem(a.pieces, b.pieces) &&
                Math.hypot(a.bottom[0] - b.bottom[0], a.bottom[1] - b.bottom[1]) < SAME_LINE_UNITS,
        ),
    };
}
