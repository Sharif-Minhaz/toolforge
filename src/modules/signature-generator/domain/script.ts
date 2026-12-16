import { BENGALI_FONTS, LATIN_FONTS, type NameScript, type SignatureFont } from "../types";

/**
 * Which typefaces can write a name. Bangla wins when both are present: its
 * faces carry Latin letters too, and the Latin ones have no Bangla.
 */
export function scriptOf(name: string): NameScript {
    if (/\p{Script=Bengali}/u.test(name)) {
        return "bengali";
    }

    const letters = name.match(/\p{L}/gu) ?? [];

    return letters.every((letter) => /\p{Script=Latin}/u.test(letter)) ? "latin" : "other";
}

/** An unsupported name still gets the Latin list: the browser fills in letters they lack. */
export function fontsFor(script: NameScript): readonly SignatureFont[] {
    return script === "bengali" ? BENGALI_FONTS : LATIN_FONTS;
}

/** The chosen face, or the first that can write the name. The choice itself is kept. */
export function usableFont(font: SignatureFont, script: NameScript): SignatureFont {
    const fonts = fontsFor(script);

    return fonts.includes(font) ? font : fonts[0];
}
