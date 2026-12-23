import { parse } from "node-html-parser";

import { westernDigit } from "@/modules/tools/domain/bangla-digits";

import type {
    BajusGrade,
    BajusPrices,
    LocalSilver,
    RateCode,
    MetalQuote,
    MetalSource,
    RateTable,
} from "../types";
import { CRYPTO_CODES, CURRENCY_CODES } from "../types";
import {
    goldApiResponseSchema,
    fawazMetalResponseSchema,
    fawazUsdResponseSchema,
    frankfurterResponseSchema,
} from "../validation/upstream";
import { parseAmount } from "./amount";
import { GRAMS_PER_VORI } from "./constants";
import {
    compare,
    fromNumber,
    int,
    mul,
    parseExact,
    sub,
    toDecimal,
    toPlainDecimal,
    ZERO,
    type Exact,
} from "./exact";
import { LOCAL_SILVER_BOUNDS_BDT_PER_GRAM, SPOT_BOUNDS_USD_PER_OUNCE } from "./price-sources";

/**
 * Reading the price feeds, as pure functions over what they sent.
 *
 * Every feed is treated as untrusted: shape-checked with Zod, and a price
 * outside a broad plausible band (`SPOT_BOUNDS_USD_PER_OUNCE`) is refused rather
 * than passed on. A zakat figure built on a feed that briefly reported gold at
 * zero would tell somebody they owe nothing, and they would believe it.
 *
 * Prices leave here as decimal strings, not floats and not fractions: they
 * cross from the server to the browser as props, and a string is the one form
 * that survives that trip exactly.
 */

function withinBounds(metal: "gold" | "silver", usdPerOunce: number): boolean {
    const [low, high] = SPOT_BOUNDS_USD_PER_OUNCE[metal];

    return usdPerOunce >= low && usdPerOunce <= high;
}

function quote(
    metal: "gold" | "silver",
    usdPerOunce: number,
    asOf: string,
    source: MetalSource,
): MetalQuote | null {
    const exact = fromNumber(usdPerOunce);

    if (exact === null || !withinBounds(metal, usdPerOunce)) {
        return null;
    }

    return { usdPerOunce: toPlainDecimal(exact), asOf, source };
}

/** `api.gold-api.com/price/XAU` — a live spot price in USD per troy ounce. */
export function readGoldApi(metal: "gold" | "silver", body: unknown): MetalQuote | null {
    const parsed = goldApiResponseSchema.safeParse(body);

    if (!parsed.success || parsed.data.currency !== "USD") {
        return null;
    }

    const symbol = metal === "gold" ? "XAU" : "XAG";

    return parsed.data.symbol === symbol
        ? quote(metal, parsed.data.price, parsed.data.updatedAt, "gold-api")
        : null;
}

/**
 * `currency-api` `/currencies/xau.json` — yesterday's fix, as USD per ounce
 * under `xau.usd`. The fallback when the live feed is down, and labelled as a
 * daily price wherever it is shown.
 */
export function readFawazMetal(metal: "gold" | "silver", body: unknown): MetalQuote | null {
    const parsed = fawazMetalResponseSchema.safeParse(body);

    if (!parsed.success) {
        return null;
    }

    const usd = metal === "gold" ? parsed.data.xau?.usd : parsed.data.xag?.usd;

    // The feed's `date` is a calendar day with no zone; noon UTC names that
    // day in every zone a reader is likely to be in.
    return usd === undefined
        ? null
        : quote(metal, usd, `${parsed.data.date}T12:00:00Z`, "currency-api");
}

const RATE_CODES: ReadonlySet<string> = new Set([...CURRENCY_CODES, ...CRYPTO_CODES]);

function isRateCode(code: string): code is RateCode {
    return RATE_CODES.has(code);
}

/** Units of each supported currency per US dollar, from the rows a feed sent. */
function rateTable(rows: readonly (readonly [string, number])[]): RateTable["perUsd"] {
    const table: Partial<Record<RateCode, string>> = { USD: "1" };

    for (const [code, rate] of rows) {
        const exact = fromNumber(rate);

        if (isRateCode(code) && exact !== null && rate > 0) {
            table[code] = toPlainDecimal(exact);
        }
    }

    return table;
}

/** Frankfurter v2 `/v2/rates?base=USD` — an array of `{ quote, rate, date }`. */
export function readFrankfurter(body: unknown): RateTable | null {
    const parsed = frankfurterResponseSchema.safeParse(body);

    if (!parsed.success || parsed.data.length === 0) {
        return null;
    }

    const rows = parsed.data
        .filter((row) => row.base === "USD")
        .map((row) => [row.quote, row.rate] as const);
    const dates = parsed.data.map((row) => row.date).sort();

    return {
        perUsd: rateTable(rows),
        asOf: `${dates.at(-1)}T12:00:00Z`,
        source: "frankfurter",
    };
}

/** `currency-api` `/currencies/usd.json` — lower-case codes under `usd`. */
export function readFawazRates(body: unknown): RateTable | null {
    const parsed = fawazUsdResponseSchema.safeParse(body);

    if (!parsed.success) {
        return null;
    }

    const rows = Object.entries(parsed.data.usd).map(
        ([code, rate]) => [code.toUpperCase(), rate] as const,
    );

    return {
        perUsd: rateTable(rows),
        asOf: `${parsed.data.date}T12:00:00Z`,
        source: "currency-api",
    };
}

const BAJUS_PRODUCT = /^(?:(22|21|18)\s*KARAT|(TRADITIONAL))\s+(GOLD|SILVER)$/i;

const BAJUS_PRICE = /^([\d,]+(?:\.\d+)?)\s*BDT\s*\/\s*GRAM$/i;

/** `27-Nov-2026.pdf` in the "View In PDF" link is the only date on the page. */
const BAJUS_DATE = /(\d{1,2})-(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)-(\d{4})\.pdf/i;

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

const KARAT_GRADES: Readonly<Record<string, BajusGrade>> = {
    "22": "k22",
    "21": "k21",
    "18": "k18",
};

type GradeTable = Partial<Record<BajusGrade, string>>;

function completeTable(side: GradeTable): Record<BajusGrade, string> | null {
    const { k22, k21, k18, traditional } = side;

    return k22 === undefined || k21 === undefined || k18 === undefined || traditional === undefined
        ? null
        : { k22, k21, k18, traditional };
}

function noticeDate(html: string): string | null {
    const link = html.match(/[^"']*\.pdf/i)?.[0] ?? "";
    let decoded = link;

    try {
        decoded = decodeURIComponent(link);
    } catch {
        // A malformed escape: read the link as it stands.
    }

    const dated = BAJUS_DATE.exec(decoded);

    if (dated === null) {
        return null;
    }

    const month = String(MONTHS.indexOf(dated[2].toLowerCase()) + 1).padStart(2, "0");

    return `${dated[3]}-${month}-${dated[1].padStart(2, "0")}`;
}

/**
 * The Bangladesh Jewellers Association's published retail prices, read off its
 * price page: BDT per gram for 22, 21 and 18 karat and "traditional", for gold
 * and for silver.
 *
 * An HTML page, not an API, so this is deliberately strict: every one of the
 * eight prices must be found and plausible, or the whole reading is `null` and
 * the tool falls back to spot. Half a table read from a changed page is worse
 * than none.
 */
export function readBajus(html: string): BajusPrices | null {
    const root = parse(html);
    const prices: { gold: GradeTable; silver: GradeTable } = { gold: {}, silver: {} };

    for (const row of root.querySelectorAll("table.gold-table tr, table.silver-table tr")) {
        const product = row.querySelector("h6")?.text.replace(/\s+/g, " ").trim() ?? "";
        const priceText = row.querySelector("span.price")?.text.trim() ?? "";
        const match = BAJUS_PRODUCT.exec(product);
        const number = BAJUS_PRICE.exec(priceText);

        if (match === null || number === null) {
            continue;
        }

        const grade = match[2] === undefined ? KARAT_GRADES[match[1]] : "traditional";
        const metal = match[3].toLowerCase() === "gold" ? "gold" : "silver";
        const value = parseExact(number[1].replaceAll(",", ""));

        if (grade !== undefined && value !== null && value.n > 0n) {
            prices[metal][grade] = toDecimal(value, 2);
        }
    }

    const gold = completeTable(prices.gold);
    const silver = completeTable(prices.silver);

    return gold === null || silver === null
        ? null
        : { gold, silver, effectiveDate: noticeDate(html) };
}

/** January and February are also spelled with a final `ী`, as ICU does; both are read. */
const BANGLA_MONTHS = [
    "জানুয়ারি",
    "ফেব্রুয়ারি",
    "মার্চ",
    "এপ্রিল",
    "মে",
    "জুন",
    "জুলাই",
    "আগস্ট",
    "সেপ্টেম্বর",
    "অক্টোবর",
    "নভেম্বর",
    "ডিসেম্বর",
].map((month) => month.normalize("NFC"));

/** `২৩ ডিসেম্বর, ২০২৬` at the end of a caption, as `2026-12-23`. */
function banglaDate(text: string): string | null {
    const western = Array.from(text.normalize("NFC"), (char) => westernDigit(char) ?? char).join(
        "",
    );
    const match = /(\d{1,2})\s+([^\s\d,]+),?\s+(\d{4})\s*$/.exec(western);
    const month = match === null ? -1 : BANGLA_MONTHS.indexOf(match[2].replace("ী", "ি"));

    return match === null || month === -1
        ? null
        : `${match[3]}-${String(month + 1).padStart(2, "0")}-${match[1].padStart(2, "0")}`;
}

function takaCell(text: string): Exact | null {
    const parsed = parseAmount(text.replace("৳", ""));

    return parsed.ok && parsed.value.n > 0n ? parsed.value : null;
}

/**
 * What a gram of 99.9% silver sells for in Bangladesh, read off Silver Kinen's
 * price table. The nisab is valued at this: see "The silver nisab is priced in
 * Bangladesh" in `docs/case-studies/zakat.md`.
 *
 * As strict as `readBajus`. The gram and the vori must both be there and agree
 * to within a taka, so a table that changes its unit is refused rather than
 * read eleven times too large, and a price with no date is refused too.
 */
export function readLocalSilver(html: string): LocalSilver | null {
    const root = parse(html);
    const rows = root.querySelectorAll("table tr").map((row) => ({
        weight: row.querySelector("th")?.text.trim() ?? "",
        price: takaCell(row.querySelector("td")?.text ?? ""),
    }));
    const gram = rows.find((row) => row.weight === "১ গ্রাম")?.price ?? null;
    const vori = rows.find((row) => row.weight.startsWith("১ ভরি"))?.price ?? null;
    const date = banglaDate(root.querySelector("table caption")?.text ?? "");

    if (gram === null || vori === null || date === null) {
        return null;
    }

    const drift = sub(mul(gram, parseExact(GRAMS_PER_VORI) ?? ZERO), vori);
    const low = parseExact(LOCAL_SILVER_BOUNDS_BDT_PER_GRAM.low) ?? ZERO;
    const high = parseExact(LOCAL_SILVER_BOUNDS_BDT_PER_GRAM.high) ?? ZERO;

    return compare(drift, int(1)) > 0 ||
        compare(drift, int(-1)) < 0 ||
        compare(gram, low) < 0 ||
        compare(gram, high) > 0
        ? null
        : { bdtPerGram: toDecimal(gram, 2), date };
}
