import { describe, expect, test } from "bun:test";

import {
    DEFAULT_OPTIONS,
    EXTRACT_SAMPLE,
    MAX_EXTRACT_INPUT_LENGTH,
    MAX_LISTED,
} from "@/modules/extract-info/domain/constants";
import { toAsciiDigits } from "@/modules/extract-info/domain/digits";
import { findEmails } from "@/modules/extract-info/domain/email";
import {
    buildCsv,
    buildExportFilename,
    buildText,
    createExportFile,
    csvCell,
    valuesOf,
} from "@/modules/extract-info/domain/export";
import { extractInfo } from "@/modules/extract-info/domain/extract";
import { findNumbers } from "@/modules/extract-info/domain/number";
import { findPhones } from "@/modules/extract-info/domain/phone";
import { maskSpans } from "@/modules/extract-info/domain/span";
import type { ExtractionSuccess } from "@/modules/extract-info/types";
import { extractSearchParamsSchema } from "@/modules/extract-info/validation/extract-options";

function scan(text: string, internationalPhones = true): ExtractionSuccess {
    const result = extractInfo(text, { internationalPhones });

    if (!result.ok) {
        throw new Error("expected a result");
    }

    return result;
}

const values = (found: { items: readonly { normalized: string }[] }) =>
    found.items.map((item) => item.normalized);

describe("toAsciiDigits", () => {
    test("turns Bangla, Devanagari and Arabic-Indic digits into 0–9", () => {
        expect(toAsciiDigits("০১২৩৪৫৬৭৮৯")).toBe("0123456789");
        expect(toAsciiDigits("०१२३४५६७८९")).toBe("0123456789");
        expect(toAsciiDigits("٠١٢٣٤٥٦٧٨٩")).toBe("0123456789");
        expect(toAsciiDigits("۰۱۲۳۴۵۶۷۸۹")).toBe("0123456789");
    });

    test("never changes the length, so offsets carry over", () => {
        const text = "আমার ফোন ০১৭১২ abc 😀 ১২৩";

        expect(toAsciiDigits(text)).toHaveLength(text.length);
    });

    test("leaves everything else alone", () => {
        expect(toAsciiDigits("abc 123 আমার")).toBe("abc 123 আমার");
    });
});

describe("emails", () => {
    test("finds a plain address", () => {
        expect(findEmails("write to john@example.com now").map((m) => m.normalized)).toEqual([
            "john@example.com",
        ]);
    });

    test("finds several, with subdomains and plus tags", () => {
        const found = findEmails("a.b+tag@mail.example.co.uk, c_d@x-y.org; e@f.io").map(
            (m) => m.normalized,
        );

        expect(found).toEqual(["a.b+tag@mail.example.co.uk", "c_d@x-y.org", "e@f.io"]);
    });

    test("leaves a trailing full stop, comma, bracket or quote out of the address", () => {
        for (const wrapped of [
            "mail me: john@example.com.",
            "(john@example.com)",
            "<john@example.com>",
            '"john@example.com",',
            "john@example.com;",
        ]) {
            expect(findEmails(wrapped).map((m) => m.normalized)).toEqual(["john@example.com"]);
        }
    });

    test("folds case so one mailbox is one entry", () => {
        expect(findEmails("John@Example.COM").map((m) => m.normalized)).toEqual([
            "john@example.com",
        ]);
    });

    test("reports where each match sits, in the text it was given", () => {
        const text = "x john@example.com y";
        const [match] = findEmails(text);

        expect(text.slice(match.start, match.start + match.length)).toBe("john@example.com");
    });

    test("finds a Unicode domain", () => {
        expect(findEmails("info@বাংলা.বাংলা").length).toBe(1);
    });

    test("is not fooled by a retina image name", () => {
        expect(findEmails("logo@2x.png and hero@3x.webp")).toEqual([]);
    });

    test("rejects what is not an address", () => {
        for (const text of [
            "no at sign here",
            "@mention only",
            "user@",
            "user@nodot",
            "user@.com",
            "user@domain.c",
            "a..b@example.com",
            ".dot@example.com",
            "trail.@example.com",
            "user@exa..mple.com",
        ]) {
            expect(findEmails(text)).toEqual([]);
        }
    });

    test("never starts a mailbox with a character a spreadsheet reads as a formula", () => {
        for (const text of [
            "=cmd@example.com",
            "+cmd@example.com",
            "-cmd@example.com",
            "@cmd@example.com",
        ]) {
            for (const match of findEmails(text)) {
                expect(/^[=+\-@]/.test(text.slice(match.start, match.start + match.length))).toBe(
                    false,
                );
            }
        }
    });

    test("does not start in the middle of a longer token", () => {
        expect(findEmails("foo#bar@example.com").map((m) => m.normalized)).toEqual([
            "bar@example.com",
        ]);
        expect(findEmails("a".repeat(70) + "@example.com")).toEqual([]);
    });
});

describe("Bangladeshi mobile numbers", () => {
    const CANONICAL = "+8801712345678";

    test("every common spelling of one number lands on one canonical form", () => {
        for (const spelling of [
            "01712345678",
            "01712-345678",
            "01712 345678",
            "017 1234 5678",
            "017-1234-5678",
            "01712.345.678",
            "+8801712345678",
            "+880 1712345678",
            "+880 1712-345678",
            "+880-1712-345678",
            "+88 01712345678",
            "+88 01712-345678",
            "+88-01712345678",
            "8801712345678",
            "880 1712345678",
            "008801712345678",
            "00 880 1712345678",
        ]) {
            const found = findPhones(`call ${spelling} today`, true);

            expect(found.map((m) => m.normalized)).toEqual([CANONICAL]);
            expect(found[0]?.region).toBe("bd");
        }
    });

    test("accepts every operator prefix, 013 to 019", () => {
        for (const prefix of ["013", "014", "015", "016", "017", "018", "019"]) {
            expect(findPhones(`${prefix}12345678`, true).length).toBe(1);
        }
    });

    test("refuses 010, 011 and 012, which are not mobile operators", () => {
        for (const prefix of ["010", "011", "012"]) {
            expect(findPhones(`${prefix}12345678`, true)).toEqual([]);
        }
    });

    test("refuses a run of digits that is the wrong length", () => {
        expect(findPhones("0171234567", true)).toEqual([]);
        expect(findPhones("017123456789", true)).toEqual([]);
        expect(findPhones("01712345678901", true)).toEqual([]);
    });

    test("refuses a number without a country code that does not start with 0", () => {
        expect(findPhones("1712345678", true)).toEqual([]);
    });

    test("refuses a bare twelve-digit number that merely starts 88", () => {
        expect(findPhones("881712345678", true)).toEqual([]);
    });

    test("does not take a number from inside a longer run of digits or letters", () => {
        expect(findPhones("9901712345678", true)).toEqual([]);
        expect(findPhones("A01712345678", true)).toEqual([]);
        expect(findPhones("01712345678X", true).length).toBe(1);
    });

    test("does not fuse two numbers, or one split across a line break", () => {
        expect(findPhones("01712345678 01812345678", true).map((m) => m.normalized)).toEqual([
            "+8801712345678",
            "+8801812345678",
        ]);
        expect(findPhones("0171234\n5678", true)).toEqual([]);
    });

    test("reads Bangla digits through the extractor and reports them as written", () => {
        const result = scan("ফোন: ০১৭১২-৩৪৫৬৭৮");

        expect(values(result.phone)).toEqual(["+8801712345678"]);
        expect(result.phone.items[0]?.written).toBe("০১৭১২-৩৪৫৬৭৮");
    });
});

describe("international numbers", () => {
    test("finds a + number with the separators numbers carry", () => {
        const found = findPhones(
            "US +1 (415) 555-2671, UK +44 20 7946 0958, IN +91 98765 43210",
            true,
        );

        expect(found.map((m) => m.normalized)).toEqual([
            "+14155552671",
            "+442079460958",
            "+919876543210",
        ]);
        expect(found.every((m) => m.region === "international")).toBe(true);
    });

    test("needs the plus: a bare run of digits is not a phone number", () => {
        expect(findPhones("account 4155552671 and invoice 442079460958", true)).toEqual([]);
    });

    test("does not take a 00 prefix for other countries", () => {
        expect(findPhones("code 0012345678", true)).toEqual([]);
    });

    test("holds the digit count to what a phone number can be", () => {
        expect(findPhones("+1234567", true)).toEqual([]);
        expect(findPhones("+12345678", true).length).toBe(1);
        expect(findPhones("+123456789012345", true).length).toBe(1);
        expect(findPhones("+1234567890123456", true)).toEqual([]);
    });

    test("can be switched off, leaving Bangladeshi numbers", () => {
        const text = "+1 415 555 2671 and 01712345678";

        expect(findPhones(text, false).map((m) => m.normalized)).toEqual(["+8801712345678"]);
        expect(findPhones(text, true).length).toBe(2);
    });

    test("a +880 number that is not a mobile is still an international number", () => {
        const found = findPhones("Dhaka office +880 2 9876543", true);

        expect(found.map((m) => m.normalized)).toEqual(["+88029876543"]);
        expect(found[0]?.region).toBe("international");
    });

    test("a Bangladeshi number is not reported twice", () => {
        expect(findPhones("+880 1712 345678", true)).toHaveLength(1);
    });
});

describe("numbers", () => {
    const normalized = (text: string) => findNumbers(text).map((m) => m.normalized);

    test("finds integers and decimals", () => {
        expect(normalized("12 items at 3.5 each, 0.25 off")).toEqual(["12", "3.5", "0.25"]);
    });

    test("reads thousands grouping, Western and South Asian", () => {
        expect(normalized("1,234,567")).toEqual(["1234567"]);
        expect(normalized("12,34,567")).toEqual(["1234567"]);
        expect(normalized("1,24,500.75")).toEqual(["124500.75"]);
        expect(normalized("100,000")).toEqual(["100000"]);
    });

    test("does not read a comma list as one number", () => {
        expect(normalized("1,2,3")).toEqual(["1", "2", "3"]);
        expect(normalized("a: 10, 20, 30")).toEqual(["10", "20", "30"]);
    });

    test("an invalid grouping ends the number at the comma", () => {
        expect(normalized("1234,567")).toEqual(["1234", "567"]);
        expect(normalized("3,14")).toEqual(["3", "14"]);
    });

    test("a sign counts only when it stands on its own", () => {
        expect(normalized("net -5.5 or +7")).toEqual(["-5.5", "7"]);
        expect(normalized("−12")).toEqual(["-12"]);
        expect(normalized("(-3)")).toEqual(["-3"]);
        expect(normalized("2026-12-05")).toEqual(["2026", "12", "05"]);
        expect(normalized("10-20")).toEqual(["10", "20"]);
    });

    test("keeps leading zeros, which are part of an identifier", () => {
        expect(normalized("007")).toEqual(["007"]);
    });

    test("a number glued to letters in front is an identifier, not a number", () => {
        expect(normalized("ref A1042, v2, COVID19, item_7")).toEqual([]);
    });

    test("a number followed by letters is still a number", () => {
        expect(normalized("5kg and the 12th and 50%")).toEqual(["5", "12", "50"]);
    });

    test("a version or a dotted date is none", () => {
        expect(normalized("v1.2.3 and 12.05.2026 and 192.168.0.1")).toEqual([]);
    });

    test("a decimal at the end of a sentence keeps the full stop out", () => {
        expect(normalized("It cost 5. Then 6.5.")).toEqual(["5", "6.5"]);
    });

    test("finds a number inside brackets and after a colon", () => {
        expect(normalized("(42) time 10:30")).toEqual(["42", "10", "30"]);
    });
});

describe("extractInfo — the three passes together", () => {
    test("a phone number is not also four numbers", () => {
        const result = scan("call 01712-345678 or +1 (415) 555-2671");

        expect(values(result.phone)).toEqual(["+8801712345678", "+14155552671"]);
        expect(result.number.items).toEqual([]);
    });

    test("an email's digits are not numbers", () => {
        const result = scan("john123@example456.com");

        expect(values(result.email)).toEqual(["john123@example456.com"]);
        expect(result.number.items).toEqual([]);
    });

    test("numbers outside emails and phones are still found beside them", () => {
        const result = scan("12 items, ask a@b.co or 01712345678 for 3.5");

        expect(values(result.number)).toEqual(["12", "3.5"]);
    });

    test("counts repeats, lists each value once, and keeps first-seen order", () => {
        const result = scan("b@x.co a@x.co b@x.co B@X.CO");

        expect(values(result.email)).toEqual(["b@x.co", "a@x.co"]);
        expect(result.email.items.map((item) => item.count)).toEqual([3, 1]);
        expect(result.email.distinct).toBe(2);
        expect(result.email.occurrences).toBe(4);
    });

    test("keeps the first spelling as written", () => {
        const result = scan("01712-345678 then 01712345678");

        expect(result.phone.items[0]).toMatchObject({
            normalized: "+8801712345678",
            written: "01712-345678",
            count: 2,
            region: "bd",
        });
    });

    test("the sample finds what it promises", () => {
        const result = scan(EXTRACT_SAMPLE);

        expect(values(result.email)).toEqual([
            "rahim.uddin@example.com.bd",
            "support@jellykit.site",
        ]);
        expect(values(result.phone)).toEqual([
            "+8801712345678",
            "+8801812345678",
            "+8801911234567",
            "+14155552671",
        ]);
        expect(values(result.number)).toEqual(["124500.75", "12", "-5.5"]);
    });

    test("empty input finds nothing", () => {
        const result = scan("");

        expect(result.email.items).toEqual([]);
        expect(result.phone.items).toEqual([]);
        expect(result.number.items).toEqual([]);
    });

    test("is deterministic", () => {
        expect(scan(EXTRACT_SAMPLE)).toEqual(scan(EXTRACT_SAMPLE));
    });

    test("honours the international switch", () => {
        expect(scan("+1 415 555 2671", false).phone.items).toEqual([]);
        expect(scan("+1 415 555 2671", true).phone.items.length).toBe(1);
        expect(DEFAULT_OPTIONS.internationalPhones).toBe(true);
    });

    test("refuses an input past the ceiling by name, and takes one exactly at it", () => {
        expect(extractInfo("a".repeat(MAX_EXTRACT_INPUT_LENGTH + 1), DEFAULT_OPTIONS)).toEqual({
            ok: false,
            reason: "too_long",
        });
        expect(extractInfo("a".repeat(MAX_EXTRACT_INPUT_LENGTH), DEFAULT_OPTIONS).ok).toBe(true);
    });

    test("lists at most MAX_LISTED values but still counts every one", () => {
        const text = Array.from({ length: MAX_LISTED + 25 }, (_, index) => `n${index}@x.co`).join(
            " ",
        );
        const result = scan(text);

        expect(result.email.items).toHaveLength(MAX_LISTED);
        expect(result.email.distinct).toBe(MAX_LISTED + 25);
        expect(result.email.occurrences).toBe(MAX_LISTED + 25);
    });
});

describe("maskSpans", () => {
    test("blanks the spans and keeps every other index where it was", () => {
        const masked = maskSpans("ab12cd34", [{ start: 2, length: 2 }]);

        expect(masked).toBe("ab  cd34");
        expect(masked).toHaveLength(8);
    });

    test("no spans is the same text", () => {
        expect(maskSpans("abc", [])).toBe("abc");
    });
});

describe("export", () => {
    const result = scan("a@x.co 01712345678 12, 'quoted' and a@x.co");

    test("csv has a header and one row per distinct value", () => {
        expect(buildCsv(result).split("\n")).toEqual([
            "type,value,as_written,count",
            "email,a@x.co,a@x.co,2",
            "phone,+8801712345678,01712345678,1",
            "number,12,12,1",
            "",
        ]);
    });

    test("csv quotes a cell with a comma, quote or line break, and doubles its quotes", () => {
        expect(csvCell("a,b")).toBe('"a,b"');
        expect(csvCell('say "hi"')).toBe('"say ""hi"""');
        expect(csvCell("a\nb")).toBe('"a\nb"');
        expect(csvCell("plain")).toBe("plain");
    });

    test("csv defuses a cell a spreadsheet would run as a formula", () => {
        expect(csvCell("=1+1")).toBe("'=1+1");
        expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
        expect(csvCell("\tx")).toBe("'\tx");
        // A legitimate phone or negative number is left exactly as it is.
        expect(csvCell("+8801712345678")).toBe("+8801712345678");
        expect(csvCell("-5.5")).toBe("-5.5");
    });

    test("no cell the extractor produces begins with = or @", () => {
        const hostile = scan("=cmd@x.co @a@b.co +cmd@x.co");

        for (const line of buildCsv(hostile).split("\n").slice(1)) {
            for (const cell of line.split(",")) {
                expect(/^[=@]/.test(cell)).toBe(false);
            }
        }
    });

    test("text groups values under a heading per kind that has any, and skips the empty ones", () => {
        expect(buildText(result)).toBe("email\na@x.co\n\nphone\n+8801712345678\n\nnumber\n12\n");
        expect(buildText(scan("nothing here"))).toBe("");
        expect(buildText(scan("only a@x.co"))).toBe("email\na@x.co\n");
    });

    test("valuesOf is one value per line, for the copy button", () => {
        expect(valuesOf(result, "email")).toBe("a@x.co");
        expect(valuesOf(scan("a@x.co b@x.co"), "email")).toBe("a@x.co\nb@x.co");
        expect(valuesOf(scan(""), "email")).toBe("");
    });

    test("names the file for the instant and the format", () => {
        const generatedAt = new Date("2026-12-05T10:15:00.000Z");

        expect(buildExportFilename({ format: "csv", generatedAt })).toBe(
            "toolforge-extracted-20261205T101500Z.csv",
        );
        expect(createExportFile({ result, format: "txt", generatedAt }).mimeType).toBe(
            "text/plain;charset=utf-8",
        );
        expect(createExportFile({ result, format: "csv", generatedAt }).mimeType).toBe(
            "text/csv;charset=utf-8",
        );
    });
});

describe("search params", () => {
    test("degrade one field at a time", () => {
        expect(extractSearchParamsSchema.parse({ text: "hi", international: "0" })).toEqual({
            text: "hi",
            international: false,
        });
        expect(
            extractSearchParamsSchema.parse({ text: "x".repeat(5000), international: "1" }),
        ).toEqual({
            text: undefined,
            international: true,
        });
        expect(extractSearchParamsSchema.parse({ international: "maybe" })).toEqual({
            text: undefined,
            international: undefined,
        });
    });
});
