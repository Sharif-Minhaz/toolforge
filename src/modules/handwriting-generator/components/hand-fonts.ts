"use client";

import {
    Alkatra,
    Atma,
    Caveat,
    Galada,
    Kalam,
    Patrick_Hand,
    Reenie_Beanie,
} from "next/font/google";

import type { BanglaHand, LatinHand } from "../types";

/*
 * Open-licence faces, copied into the build by `next/font`, for the letters a
 * photo does not have. Not preloaded: each is fetched when a page first needs it.
 * `next/font` is read by the compiler, so every face needs a call of its own.
 */
const caveat = Caveat({ preload: false });
const kalam = Kalam({ weight: "300", preload: false });
const patrickHand = Patrick_Hand({ weight: "400", preload: false });
const reenieBeanie = Reenie_Beanie({ weight: "400", preload: false });
const atma = Atma({ weight: "300", preload: false });
const galada = Galada({ weight: "400", preload: false });
const alkatra = Alkatra({ preload: false });

/** CSS family lists, which is what a canvas takes. */
export const HAND_FAMILIES: Record<LatinHand | BanglaHand, string> = {
    caveat: caveat.style.fontFamily,
    kalam: kalam.style.fontFamily,
    "patrick-hand": patrickHand.style.fontFamily,
    "reenie-beanie": reenieBeanie.style.fontFamily,
    atma: atma.style.fontFamily,
    galada: galada.style.fontFamily,
    alkatra: alkatra.style.fontFamily,
};
