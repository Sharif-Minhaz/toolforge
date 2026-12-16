import {
    Aguafina_Script,
    Alex_Brush,
    Alkatra,
    Allison,
    Allura,
    Arizonia,
    Atma,
    Baloo_Da_2,
    Bilbo_Swash_Caps,
    Caveat,
    Cedarville_Cursive,
    Corinthia,
    Damion,
    Dancing_Script,
    Dawning_of_a_New_Day,
    Ephesis,
    Fuggles,
    Galada,
    Great_Vibes,
    Gwendolyn,
    Herr_Von_Muellerhoff,
    Homemade_Apple,
    Hurricane,
    Imperial_Script,
    Inspiration,
    Island_Moments,
    Italianno,
    Kolker_Brush,
    Kristi,
    La_Belle_Aurore,
    Luxurious_Script,
    Marck_Script,
    Mea_Culpa,
    Meddon,
    Meow_Script,
    Miss_Fajardose,
    Monsieur_La_Doulaise,
    MonteCarlo,
    Mr_Dafoe,
    Mr_De_Haviland,
    Mrs_Saint_Delafield,
    Mrs_Sheppards,
    Ms_Madi,
    Nothing_You_Could_Do,
    Parisienne,
    Passions_Conflict,
    Pinyon_Script,
    Qwigley,
    Qwitcher_Grypen,
    Reenie_Beanie,
    Rouge_Script,
    Ruthie,
    Sacramento,
    Satisfy,
    Send_Flowers,
    Square_Peg,
    Tangerine,
    The_Nautigal,
    Tiro_Bangla,
    Vujahday_Script,
    Waterfall,
    Whisper,
    WindSong,
    Yellowtail,
    Zeyada,
} from "next/font/google";

import type { SignatureFont } from "../types";

/*
 * Open-licence faces, copied into the build by `next/font`, so a name is never
 * sent to Google to be drawn. Not preloaded: each is fetched when its tile is
 * first on screen, and no other page fetches any. `next/font` is read by the
 * compiler, so every face needs a call and a constant of its own.
 */
const mrDafoe = Mr_Dafoe({ weight: "400", preload: false });
const greatVibes = Great_Vibes({ weight: "400", preload: false });
const herrVonMuellerhoff = Herr_Von_Muellerhoff({ weight: "400", preload: false });
const mrsSaintDelafield = Mrs_Saint_Delafield({ weight: "400", preload: false });
const mrDeHaviland = Mr_De_Haviland({ weight: "400", preload: false });
const homemadeApple = Homemade_Apple({ weight: "400", preload: false });
const sacramento = Sacramento({ weight: "400", preload: false });
const caveat = Caveat({ preload: false });
const allura = Allura({ weight: "400", preload: false });
const alexBrush = Alex_Brush({ weight: "400", preload: false });
const pinyonScript = Pinyon_Script({ weight: "400", preload: false });
const windSong = WindSong({ weight: "400", preload: false });
const monsieurLaDoulaise = Monsieur_La_Doulaise({ weight: "400", preload: false });
const msMadi = Ms_Madi({ weight: "400", preload: false });
const whisper = Whisper({ weight: "400", preload: false });
const luxuriousScript = Luxurious_Script({ weight: "400", preload: false });
const hurricane = Hurricane({ weight: "400", preload: false });
const qwigley = Qwigley({ weight: "400", preload: false });
const vujahdayScript = Vujahday_Script({ weight: "400", preload: false });
const nothingYouCouldDo = Nothing_You_Could_Do({ weight: "400", preload: false });
const laBelleAurore = La_Belle_Aurore({ weight: "400", preload: false });
const cedarvilleCursive = Cedarville_Cursive({ weight: "400", preload: false });
const reenieBeanie = Reenie_Beanie({ weight: "400", preload: false });
const zeyada = Zeyada({ weight: "400", preload: false });
const dawningOfANewDay = Dawning_of_a_New_Day({ weight: "400", preload: false });
const kristi = Kristi({ weight: "400", preload: false });
const squarePeg = Square_Peg({ weight: "400", preload: false });
const theNautigal = The_Nautigal({ weight: "400", preload: false });
const parisienne = Parisienne({ weight: "400", preload: false });
const arizonia = Arizonia({ weight: "400", preload: false });
const ephesis = Ephesis({ weight: "400", preload: false });
const missFajardose = Miss_Fajardose({ weight: "400", preload: false });
const ruthie = Ruthie({ weight: "400", preload: false });
const italianno = Italianno({ weight: "400", preload: false });
const corinthia = Corinthia({ weight: "400", preload: false });
const meaCulpa = Mea_Culpa({ weight: "400", preload: false });
const imperialScript = Imperial_Script({ weight: "400", preload: false });
const monteCarlo = MonteCarlo({ weight: "400", preload: false });
const gwendolyn = Gwendolyn({ weight: "400", preload: false });
const dancingScript = Dancing_Script({ preload: false });
const satisfy = Satisfy({ weight: "400", preload: false });
const yellowtail = Yellowtail({ weight: "400", preload: false });
const damion = Damion({ weight: "400", preload: false });
const mrsSheppards = Mrs_Sheppards({ weight: "400", preload: false });
const meddon = Meddon({ weight: "400", preload: false });
const marckScript = Marck_Script({ weight: "400", preload: false });
const qwitcherGrypen = Qwitcher_Grypen({ weight: "400", preload: false });
const passionsConflict = Passions_Conflict({ weight: "400", preload: false });
const fuggles = Fuggles({ weight: "400", preload: false });
const waterfall = Waterfall({ weight: "400", preload: false });
const islandMoments = Island_Moments({ weight: "400", preload: false });
const kolkerBrush = Kolker_Brush({ weight: "400", preload: false });
const sendFlowers = Send_Flowers({ weight: "400", preload: false });
const meowScript = Meow_Script({ weight: "400", preload: false });
const allison = Allison({ weight: "400", preload: false });
const rougeScript = Rouge_Script({ weight: "400", preload: false });
const tangerine = Tangerine({ weight: "400", preload: false });
const bilboSwashCaps = Bilbo_Swash_Caps({ weight: "400", preload: false });
const inspiration = Inspiration({ weight: "400", preload: false });
const aguafinaScript = Aguafina_Script({ weight: "400", preload: false });
const galada = Galada({ weight: "400", preload: false });
const atma = Atma({ weight: "400", preload: false });
const tiroBangla = Tiro_Bangla({ weight: "400", style: "italic", preload: false });
const alkatra = Alkatra({ preload: false });
const balooDa2 = Baloo_Da_2({ preload: false });

export type SignatureFace = {
    /** A proper name, so it is data and not copy. */
    readonly name: string;
    /** A CSS family list. The canvas reads the same one the tiles do. */
    readonly family: string;
    /**
     * Its size in the list, in rem. At one shared size some of these are half as
     * tall as others, so each is set to about the same height of letter.
     */
    readonly tile: number;
};

export const SIGNATURE_FACES: Record<SignatureFont, SignatureFace> = {
    "mr-dafoe": { name: "Mr Dafoe", family: mrDafoe.style.fontFamily, tile: 1.72 },
    "great-vibes": { name: "Great Vibes", family: greatVibes.style.fontFamily, tile: 1.49 },
    "herr-von": {
        name: "Herr Von Muellerhoff",
        family: herrVonMuellerhoff.style.fontFamily,
        tile: 1.61,
    },
    "mrs-saint-delafield": {
        name: "Mrs Saint Delafield",
        family: mrsSaintDelafield.style.fontFamily,
        tile: 1.86,
    },
    "mr-de-haviland": { name: "Mr De Haviland", family: mrDeHaviland.style.fontFamily, tile: 1.91 },
    "homemade-apple": {
        name: "Homemade Apple",
        family: homemadeApple.style.fontFamily,
        tile: 1.13,
    },
    sacramento: { name: "Sacramento", family: sacramento.style.fontFamily, tile: 1.66 },
    caveat: { name: "Caveat", family: caveat.style.fontFamily, tile: 1.7 },
    allura: { name: "Allura", family: allura.style.fontFamily, tile: 1.96 },
    "alex-brush": { name: "Alex Brush", family: alexBrush.style.fontFamily, tile: 1.64 },
    "pinyon-script": { name: "Pinyon Script", family: pinyonScript.style.fontFamily, tile: 1.65 },
    "wind-song": { name: "WindSong", family: windSong.style.fontFamily, tile: 1.59 },
    "monsieur-la-doulaise": {
        name: "Monsieur La Doulaise",
        family: monsieurLaDoulaise.style.fontFamily,
        tile: 1.5,
    },
    "ms-madi": { name: "Ms Madi", family: msMadi.style.fontFamily, tile: 1.64 },
    whisper: { name: "Whisper", family: whisper.style.fontFamily, tile: 1.91 },
    "luxurious-script": {
        name: "Luxurious Script",
        family: luxuriousScript.style.fontFamily,
        tile: 1.91,
    },
    hurricane: { name: "Hurricane", family: hurricane.style.fontFamily, tile: 1.77 },
    qwigley: { name: "Qwigley", family: qwigley.style.fontFamily, tile: 2.11 },
    "vujahday-script": {
        name: "Vujahday Script",
        family: vujahdayScript.style.fontFamily,
        tile: 1.64,
    },
    "nothing-you-could-do": {
        name: "Nothing You Could Do",
        family: nothingYouCouldDo.style.fontFamily,
        tile: 1.49,
    },
    "la-belle-aurore": {
        name: "La Belle Aurore",
        family: laBelleAurore.style.fontFamily,
        tile: 1.6,
    },
    "cedarville-cursive": {
        name: "Cedarville Cursive",
        family: cedarvilleCursive.style.fontFamily,
        tile: 1.53,
    },
    "reenie-beanie": { name: "Reenie Beanie", family: reenieBeanie.style.fontFamily, tile: 1.71 },
    zeyada: { name: "Zeyada", family: zeyada.style.fontFamily, tile: 1.74 },
    "dawning-of-a-new-day": {
        name: "Dawning of a New Day",
        family: dawningOfANewDay.style.fontFamily,
        tile: 1.72,
    },
    kristi: { name: "Kristi", family: kristi.style.fontFamily, tile: 1.78 },
    "square-peg": { name: "Square Peg", family: squarePeg.style.fontFamily, tile: 1.85 },
    "the-nautigal": { name: "The Nautigal", family: theNautigal.style.fontFamily, tile: 1.81 },
    parisienne: { name: "Parisienne", family: parisienne.style.fontFamily, tile: 1.65 },
    arizonia: { name: "Arizonia", family: arizonia.style.fontFamily, tile: 1.72 },
    ephesis: { name: "Ephesis", family: ephesis.style.fontFamily, tile: 1.75 },
    "miss-fajardose": {
        name: "Miss Fajardose",
        family: missFajardose.style.fontFamily,
        tile: 1.98,
    },
    ruthie: { name: "Ruthie", family: ruthie.style.fontFamily, tile: 1.77 },
    italianno: { name: "Italianno", family: italianno.style.fontFamily, tile: 2.05 },
    corinthia: { name: "Corinthia", family: corinthia.style.fontFamily, tile: 2.13 },
    "mea-culpa": { name: "Mea Culpa", family: meaCulpa.style.fontFamily, tile: 1.49 },
    "imperial-script": {
        name: "Imperial Script",
        family: imperialScript.style.fontFamily,
        tile: 1.7,
    },
    "monte-carlo": { name: "MonteCarlo", family: monteCarlo.style.fontFamily, tile: 1.64 },
    gwendolyn: { name: "Gwendolyn", family: gwendolyn.style.fontFamily, tile: 1.75 },
    "dancing-script": {
        name: "Dancing Script",
        family: dancingScript.style.fontFamily,
        tile: 1.66,
    },
    satisfy: { name: "Satisfy", family: satisfy.style.fontFamily, tile: 1.54 },
    yellowtail: { name: "Yellowtail", family: yellowtail.style.fontFamily, tile: 1.5 },
    damion: { name: "Damion", family: damion.style.fontFamily, tile: 1.66 },
    "mrs-sheppards": { name: "Mrs Sheppards", family: mrsSheppards.style.fontFamily, tile: 1.54 },
    meddon: { name: "Meddon", family: meddon.style.fontFamily, tile: 1.27 },
    "marck-script": { name: "Marck Script", family: marckScript.style.fontFamily, tile: 1.73 },
    "qwitcher-grypen": {
        name: "Qwitcher Grypen",
        family: qwitcherGrypen.style.fontFamily,
        tile: 2.25,
    },
    "passions-conflict": {
        name: "Passions Conflict",
        family: passionsConflict.style.fontFamily,
        tile: 2.25,
    },
    fuggles: { name: "Fuggles", family: fuggles.style.fontFamily, tile: 2.02 },
    waterfall: { name: "Waterfall", family: waterfall.style.fontFamily, tile: 2.12 },
    "island-moments": {
        name: "Island Moments",
        family: islandMoments.style.fontFamily,
        tile: 2.25,
    },
    "kolker-brush": { name: "Kolker Brush", family: kolkerBrush.style.fontFamily, tile: 2.25 },
    "send-flowers": { name: "Send Flowers", family: sendFlowers.style.fontFamily, tile: 1.51 },
    "meow-script": { name: "Meow Script", family: meowScript.style.fontFamily, tile: 1.69 },
    allison: { name: "Allison", family: allison.style.fontFamily, tile: 2.03 },
    "rouge-script": { name: "Rouge Script", family: rougeScript.style.fontFamily, tile: 1.76 },
    tangerine: { name: "Tangerine", family: tangerine.style.fontFamily, tile: 1.92 },
    "bilbo-swash-caps": {
        name: "Bilbo Swash Caps",
        family: bilboSwashCaps.style.fontFamily,
        tile: 1.69,
    },
    inspiration: { name: "Inspiration", family: inspiration.style.fontFamily, tile: 1.74 },
    "aguafina-script": {
        name: "Aguafina Script",
        family: aguafinaScript.style.fontFamily,
        tile: 1.41,
    },
    galada: { name: "Galada", family: galada.style.fontFamily, tile: 1.5 },
    atma: { name: "Atma", family: atma.style.fontFamily, tile: 1.5 },
    "tiro-bangla": { name: "Tiro Bangla", family: tiroBangla.style.fontFamily, tile: 1.5 },
    alkatra: { name: "Alkatra", family: alkatra.style.fontFamily, tile: 1.5 },
    "baloo-da-2": { name: "Baloo Da 2", family: balooDa2.style.fontFamily, tile: 1.5 },
};
