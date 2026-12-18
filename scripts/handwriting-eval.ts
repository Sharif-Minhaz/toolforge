/**
 * Measures the Handwriting Generator's reader, so a change to it can say what
 * it moved. See `docs/plans/handwriting-generator-v2.md`, Phase 0.
 *
 *     bun scripts/handwriting-eval.ts                 the synthetic photos only
 *     bun scripts/handwriting-eval.ts <folder>        and every photo in <folder>
 *     bun scripts/handwriting-eval.ts <folder> --json one JSON line per photo
 *     bun scripts/handwriting-eval.ts <folder> --quick without the damaged texts
 *
 * A photo in the folder is `<name>.png|jpg|jpeg|webp` with its exact words in
 * `<name>.txt` and, optionally, `eng` or `ben` in `<name>.lang` (guessed from the
 * words otherwise). Handwriting is personal: the folder lives outside the
 * repository and is never committed.
 *
 * Photos are decoded with `sharp`, which Next installs and the module's own
 * tests already use, turned by their orientation tag as a browser does, and
 * scaled exactly as the page scales them before reading.
 */
import { readdir } from "node:fs/promises";
import { basename, extname, join } from "node:path";

import sharp from "sharp";

import { isMostlyBangla } from "../src/modules/handwriting-generator/domain/align";
import { cleanPhoto } from "../src/modules/handwriting-generator/domain/clean";
import { MAX_ENLARGE, WORK_EDGE } from "../src/modules/handwriting-generator/domain/constants";
import { splitUnits } from "../src/modules/handwriting-generator/domain/units";
import { evaluate, type Evaluation } from "../src/modules/handwriting-generator/tests/evaluation";
import { takePhoto, type PhotoOptions } from "../src/modules/handwriting-generator/tests/fixtures";
import type { WritingLanguage } from "../src/modules/handwriting-generator/types";

type Pixels = { readonly width: number; readonly height: number; readonly data: Uint8ClampedArray };

type Case = {
    readonly name: string;
    readonly text: string;
    readonly language: WritingLanguage;
    readonly pixels: () => Promise<Pixels>;
};

const IMAGE = new Set([".png", ".jpg", ".jpeg", ".webp"]);

const SYNTHETIC_ENGLISH = "noon lion bob pin\nbon pool nip lip\noil boon pill\nTop lib bin";
const SYNTHETIC_BANGLA = "কাল কেল কিল লাক\nকাক লিল কেক কালা\nলাল কিলা কেলা";

const synthetic = (
    name: string,
    text: string,
    language: WritingLanguage,
    options?: PhotoOptions,
): Case => ({ name, text, language, pixels: async () => takePhoto(text, options) });

async function decode(path: string): Promise<Pixels> {
    // `metadata` describes the file as stored; tags 5 to 8 are quarter turns.
    const { width = 1, height = 1, orientation = 1 } = await sharp(path).metadata();
    const [w, h] = orientation >= 5 ? [height, width] : [width, height];
    const scale = Math.min(MAX_ENLARGE, WORK_EDGE / Math.max(w, h));
    const { data, info } = await sharp(path)
        .rotate()
        .resize({
            width: Math.max(1, Math.round(w * scale)),
            height: Math.max(1, Math.round(h * scale)),
        })
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });

    return { width: info.width, height: info.height, data: new Uint8ClampedArray(data) };
}

async function folderCases(folder: string): Promise<Case[]> {
    const names = (await readdir(folder)).toSorted();
    const cases: Case[] = [];

    for (const file of names.filter((name) => IMAGE.has(extname(name).toLowerCase()))) {
        const stem = basename(file, extname(file));
        const textFile = Bun.file(join(folder, `${stem}.txt`));

        if (!(await textFile.exists())) {
            continue;
        }

        const text = (await textFile.text()).trim();
        const langFile = Bun.file(join(folder, `${stem}.lang`));
        const stated = (await langFile.exists()) ? (await langFile.text()).trim() : "";
        const language: WritingLanguage =
            stated === "ben" || stated === "eng"
                ? stated
                : isMostlyBangla(splitUnits(text))
                  ? "ben"
                  : "eng";

        cases.push({ name: stem, text, language, pixels: () => decode(join(folder, file)) });
    }

    return cases;
}

const percent = (value: number) => `${(value * 100).toFixed(1)}%`;
const median = (values: readonly number[]) =>
    values.length === 0 ? Number.NaN : values.toSorted((a, b) => a - b)[values.length >> 1];

function row(name: string, language: WritingLanguage, result: Evaluation | string): string {
    if (typeof result === "string") {
        return `${name.padEnd(28)} ${language}  refused: ${result}`;
    }

    const worst = result.damage.reduce((high, { wrongShare }) => Math.max(high, wrongShare), 0);

    return [
        name.padEnd(28),
        language,
        String(result.expected).padStart(6),
        String(result.kept).padStart(6),
        percent(result.coverage).padStart(7),
        (result.poor ? "poor" : "").padStart(5),
        `${result.ms.toFixed(0)} ms`.padStart(9),
        percent(worst).padStart(7),
    ].join(" ");
}

async function main() {
    const args = process.argv.slice(2);
    const json = args.includes("--json");
    const quick = args.includes("--quick");
    const folder = args.find((arg) => !arg.startsWith("--"));
    const cases: Case[] = [
        synthetic("synthetic: English", SYNTHETIC_ENGLISH, "eng"),
        synthetic("synthetic: English, joined", SYNTHETIC_ENGLISH, "eng", { joined: true }),
        synthetic("synthetic: English, ruled", SYNTHETIC_ENGLISH, "eng", { ruled: true }),
        synthetic("synthetic: Bangla", SYNTHETIC_BANGLA, "ben"),
        ...(folder === undefined ? [] : await folderCases(folder)),
    ];
    const coverage: Record<WritingLanguage, number[]> = { eng: [], ben: [] };

    if (!json) {
        process.stdout.write(
            `${"photo".padEnd(28)} lang  pieces   kept    M8  poor   M7 time  worst M1\n`,
        );
    }

    for (const { name, text, language, pixels } of cases) {
        const cleaned = cleanPhoto(await pixels());
        const result = cleaned.ok
            ? evaluate(cleaned.page, text, {
                  language,
                  models: quick ? [] : undefined,
                  rates: [0.1, 0.2],
                  seeds: 2,
              })
            : cleaned.reason;

        if (typeof result !== "string" && !name.startsWith("synthetic")) {
            coverage[language].push(result.coverage);
        }

        process.stdout.write(
            json
                ? `${JSON.stringify({ name, language, result })}\n`
                : `${row(name, language, result)}\n`,
        );
    }

    if (!json && folder !== undefined) {
        for (const language of ["eng", "ben"] as const) {
            if (coverage[language].length > 0) {
                process.stdout.write(
                    `M8 median, ${language}: ${percent(median(coverage[language]))} over ${coverage[language].length} photos\n`,
                );
            }
        }
    }
}

await main();
