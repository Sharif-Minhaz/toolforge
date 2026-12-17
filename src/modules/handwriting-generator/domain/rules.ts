import { INK_LEVEL } from "./constants";

/** A printed line crosses at least this much of the page. */
const MIN_LENGTH = 0.3;

/** And this much of the other side, or the strokes of a photo one line high would count. */
const MIN_LENGTH_ACROSS = 0.15;

/** What a gap costs a line, per pixel: a faint rule may break, two words may not join into one. */
const GAP_COST = 4;

/**
 * Erases the notebook's own printed lines, in both directions.
 *
 * A rule is told from writing by following it: thin all the way along, never
 * stepping more than one pixel sideways at a time, and far longer than any
 * word. Where a letter crosses it the ink is thick, so the crossing counts for
 * nothing and is left alone.
 */
export function removeRules(ink: Uint8ClampedArray, width: number, height: number): void {
    removeAlong(ink, { along: width, across: height, step: 1, side: width });
    removeAlong(ink, { along: height, across: width, step: width, side: 1 });
}

type Direction = {
    readonly along: number;
    readonly across: number;
    /** Index distance of one step along the line, and of one step to its side. */
    readonly step: number;
    readonly side: number;
};

function removeAlong(ink: Uint8ClampedArray, { along, across, step, side }: Direction): void {
    const maxThickness = Math.max(4, Math.round(along / 300));
    const thin = new Uint8Array(ink.length);

    for (let a = 0; a < along; a += 1) {
        let run = 0;

        for (let c = 0; c <= across; c += 1) {
            if (c < across && ink[a * step + c * side] >= INK_LEVEL) {
                run += 1;
                continue;
            }

            for (let back = 1; back <= run && run <= maxThickness; back += 1) {
                thin[a * step + (c - back) * side] = 1;
            }

            run = 0;
        }
    }

    const follow = (reverse: boolean): Float32Array => {
        const score = new Float32Array(ink.length);

        for (let moved = 0; moved < along; moved += 1) {
            const a = reverse ? along - 1 - moved : moved;
            const before = reverse ? a + 1 : a - 1;

            for (let c = 0; c < across; c += 1) {
                let best = 0;

                if (moved > 0) {
                    for (let n = Math.max(0, c - 1); n <= Math.min(across - 1, c + 1); n += 1) {
                        best = Math.max(best, score[before * step + n * side]);
                    }
                }

                const index = a * step + c * side;

                score[index] =
                    thin[index] === 1
                        ? best + 1
                        : ink[index] >= INK_LEVEL
                          ? best
                          : Math.max(0, best - GAP_COST);
            }
        }

        return score;
    };

    const ahead = follow(false);
    const behind = follow(true);
    const needed = Math.max(along * MIN_LENGTH, across * MIN_LENGTH_ACROSS);

    for (let a = 0; a < along; a += 1) {
        for (let c = 0; c < across; c += 1) {
            const index = a * step + c * side;

            if (thin[index] === 0 || ahead[index] + behind[index] - 1 < needed) {
                continue;
            }

            ink[index] = 0;

            // The rule's soft edge, unless it already belongs to a letter.
            for (const next of [c - 1, c + 1, c - 2, c + 2]) {
                const beside = a * step + next * side;

                if (next >= 0 && next < across && ink[beside] < INK_LEVEL) {
                    ink[beside] = 0;
                }
            }
        }
    }
}
