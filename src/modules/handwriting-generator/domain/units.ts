import { splitClusters } from "@/modules/tools/domain/clusters";

/**
 * The letters of a text: a Latin one, or a Bangla one with every mark it carries
 * (কি, ক্ষ). `partsOf` cuts a Bangla one further, into what the pen writes apart.
 */
export function splitUnits(text: string): string[] {
    return splitClusters(text.normalize("NFC")).filter((unit) => !/^\s+$/u.test(unit));
}

export function isBangla(unit: string): boolean {
    // The dandas belong to every Indic script, so Unicode gives them to none.
    return /[\p{Script=Bengali}।॥]/u.test(unit);
}

/** Curly quotes and long dashes are written with the same strokes as the plain ones. */
const PLAIN_FORMS: Readonly<Record<string, string>> = {
    "‘": "'",
    "’": "'",
    "“": '"',
    "”": '"',
    "–": "-",
    "—": "-",
};

export function plainUnit(unit: string): string {
    return PLAIN_FORMS[unit] ?? unit;
}

/** The letters whose top is open: the headline stops at them, or never starts. */
const HEADLESS = /^[এঐওঔঙঞৎংঃঁখগণথধপশ০-৯।॥]/u;

export function hasHeadline(unit: string): boolean {
    // Of the signs, the uprights hang from it and the hooks on the left do not.
    return (
        /^[ািীৗ]/u.test(unit) || (isBangla(unit) && /^\p{L}/u.test(unit) && !HEADLESS.test(unit))
    );
}

/**
 * A letter's outline in x-heights, measured from the line it is written on.
 * Used to tell which piece of ink is which letter, and to find the writing line.
 */
export type UnitShape = {
    readonly top: number;
    readonly bottom: number;
    readonly width: number;
};

const LATIN_SHAPES: readonly (readonly [string, UnitShape])[] = [
    ["acenosuvxz", { top: 1, bottom: 0, width: 0.95 }],
    ["r", { top: 1, bottom: 0, width: 0.7 }],
    ["mw", { top: 1, bottom: 0, width: 1.5 }],
    ["bdhk", { top: 1.8, bottom: 0, width: 0.95 }],
    ["l", { top: 1.8, bottom: 0, width: 0.3 }],
    ["f", { top: 1.8, bottom: 0, width: 0.7 }],
    ["t", { top: 1.5, bottom: 0, width: 0.7 }],
    ["i", { top: 1.5, bottom: 0, width: 0.3 }],
    ["j", { top: 1.5, bottom: -0.7, width: 0.5 }],
    ["gpqy", { top: 1, bottom: -0.7, width: 0.95 }],
    ["ABCDEFGHKLNOPQRSTUVXYZ&", { top: 1.7, bottom: 0, width: 1.2 }],
    ["MW", { top: 1.7, bottom: 0, width: 1.7 }],
    ["IJ", { top: 1.7, bottom: 0, width: 0.5 }],
    ["023456789$#%", { top: 1.6, bottom: 0, width: 0.9 }],
    ["1!|/", { top: 1.6, bottom: 0, width: 0.3 }],
    ["?", { top: 1.6, bottom: 0, width: 0.7 }],
    [".", { top: 0.2, bottom: 0, width: 0.2 }],
    [",;", { top: 0.25, bottom: -0.3, width: 0.25 }],
    [":", { top: 0.9, bottom: 0, width: 0.2 }],
    ["'", { top: 1.7, bottom: 1.2, width: 0.2 }],
    ['"', { top: 1.7, bottom: 1.2, width: 0.45 }],
    ["-~", { top: 0.65, bottom: 0.45, width: 0.7 }],
    ["_", { top: 0.05, bottom: -0.1, width: 1 }],
    ["=", { top: 0.8, bottom: 0.3, width: 0.8 }],
    ["+*", { top: 1, bottom: 0.1, width: 0.9 }],
    ["()[]{}", { top: 1.7, bottom: -0.2, width: 0.45 }],
];

const LATIN_LOOKUP: ReadonlyMap<string, UnitShape> = new Map(
    LATIN_SHAPES.flatMap(([units, shape]) =>
        [...units].map((unit): [string, UnitShape] => [unit, shape]),
    ),
);

const UNKNOWN_SHAPE: UnitShape = { top: 1.4, bottom: 0, width: 1 };

/** How far signs above the headline and below the line reach, in x-heights. */
const BANGLA_ABOVE = 0.6;
const BANGLA_BELOW = 0.55;

function banglaShape(unit: string, body: number): UnitShape {
    if (/^[০-৯]/u.test(unit)) {
        return { top: 1.3, bottom: 0, width: 0.9 };
    }

    if (/^[।॥]/u.test(unit)) {
        return { top: body, bottom: 0, width: 0.2 };
    }

    const conjunct = /্./u.test(unit);
    // ি and ী curl over the headline; so do ঐ, ঔ, ই, ঈ, ট, ঠ and a reph.
    const above = /[িীৈৌঁইঈঐঔটঠউঊ]|^র্./u.test(unit);
    const below = /[ুূৃ]/u.test(unit);

    return {
        top: body + (above ? BANGLA_ABOVE : 0),
        bottom: below ? -BANGLA_BELOW : 0,
        width: 1.25 + (conjunct ? 0.35 : 0) + besideMarks(unit) * 0.5,
    };
}

/** Marks written to the left or the right of a Bangla letter. ো is both at once, and আ is অ with a া. */
function besideMarks(unit: string): number {
    return [...unit].filter((mark) => /[ািীেৈআ]/u.test(mark)).length + (/[োৌ]/u.test(unit) ? 2 : 0);
}

/** How many times the pen starts afresh along the line to write it. */
export function piecesOf(unit: string): number {
    return isBangla(unit) ? 1 + besideMarks(unit) : plainUnit(unit) === '"' ? 2 : 1;
}

export function shapeOf(unit: string, banglaBody: number): UnitShape {
    return isBangla(unit)
        ? banglaShape(unit, banglaBody)
        : (LATIN_LOOKUP.get(plainUnit(unit)) ?? UNKNOWN_SHAPE);
}
