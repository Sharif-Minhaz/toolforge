import {
    Atma,
    Caveat,
    Galada,
    Great_Vibes,
    Herr_Von_Muellerhoff,
    Homemade_Apple,
    Mr_Dafoe,
    Sacramento,
    Tiro_Bangla,
} from "next/font/google";

import type { SignatureFont } from "../types";

/*
 * Open-licence faces, copied into the build by `next/font`, so a name is never
 * sent to Google to be drawn. Not preloaded: each is fetched when a tile on
 * this page first uses it, and no other page fetches any.
 *
 * `adjustFontFallback` is off because it adds a second face built from a local
 * Arial. `document.fonts.load` waits for every face in the list and rejects when
 * one is missing, so on a device without Arial no signature would be drawn.
 */
const greatVibes = Great_Vibes({ weight: "400", preload: false, adjustFontFallback: false });
const mrDafoe = Mr_Dafoe({ weight: "400", preload: false, adjustFontFallback: false });
const herrVon = Herr_Von_Muellerhoff({ weight: "400", preload: false, adjustFontFallback: false });
const sacramento = Sacramento({ weight: "400", preload: false, adjustFontFallback: false });
const homemadeApple = Homemade_Apple({ weight: "400", preload: false, adjustFontFallback: false });
const caveat = Caveat({ preload: false, adjustFontFallback: false });
const galada = Galada({ weight: "400", preload: false, adjustFontFallback: false });
const atma = Atma({ weight: "400", preload: false, adjustFontFallback: false });
const tiroBangla = Tiro_Bangla({
    weight: "400",
    style: "italic",
    preload: false,
    adjustFontFallback: false,
});

export type SignatureFace = {
    /** A proper name, so it is data and not copy. */
    readonly name: string;
    /** A CSS family list. The canvas reads the same one the tiles do. */
    readonly family: string;
};

export const SIGNATURE_FACES: Record<SignatureFont, SignatureFace> = {
    "great-vibes": { name: "Great Vibes", family: greatVibes.style.fontFamily },
    "mr-dafoe": { name: "Mr Dafoe", family: mrDafoe.style.fontFamily },
    "herr-von": { name: "Herr Von Muellerhoff", family: herrVon.style.fontFamily },
    sacramento: { name: "Sacramento", family: sacramento.style.fontFamily },
    "homemade-apple": { name: "Homemade Apple", family: homemadeApple.style.fontFamily },
    caveat: { name: "Caveat", family: caveat.style.fontFamily },
    galada: { name: "Galada", family: galada.style.fontFamily },
    atma: { name: "Atma", family: atma.style.fontFamily },
    "tiro-bangla": { name: "Tiro Bangla", family: tiroBangla.style.fontFamily },
};
