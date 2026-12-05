import { describe, expect, test } from "bun:test";

import {
    characterFor,
    ITU_CODES,
    MORSE_CODES,
    patternFor,
    UNOFFICIAL_CODES,
} from "@/modules/morse/domain/alphabet";
import {
    MAX_MORSE_INPUT_LENGTH,
    MAX_SKIPPED_LISTED,
    MORSE_SAMPLE,
    UNKNOWN_CHARACTER,
} from "@/modules/morse/domain/constants";
import { convertMorse } from "@/modules/morse/domain/convert";
import { decodeMorse, looksLikeMorse, normalizeGlyphs } from "@/modules/morse/domain/decode";
import { encodeMorse } from "@/modules/morse/domain/encode";
import { buildMorseExportFilename, createMorseExportFile } from "@/modules/morse/domain/export";
import { morseSearchParamsSchema } from "@/modules/morse/validation/morse-options";

/**
 * The published table, copied here independently of `alphabet.ts` so a typo in
 * one cannot hide behind the same typo in the other. Source: the International
 * Morse Code table on Wikipedia (ITU-R M.1677-1), read through a summary rather
 * than verbatim, and checked by hand against the Recommendation's letters and
 * digits, which are the part nobody disputes.
 */
const PUBLISHED: Record<string, string> = {
    A: ".-",
    B: "-...",
    C: "-.-.",
    D: "-..",
    E: ".",
    F: "..-.",
    G: "--.",
    H: "....",
    I: "..",
    J: ".---",
    K: "-.-",
    L: ".-..",
    M: "--",
    N: "-.",
    O: "---",
    P: ".--.",
    Q: "--.-",
    R: ".-.",
    S: "...",
    T: "-",
    U: "..-",
    V: "...-",
    W: ".--",
    X: "-..-",
    Y: "-.--",
    Z: "--..",
    "0": "-----",
    "1": ".----",
    "2": "..---",
    "3": "...--",
    "4": "....-",
    "5": ".....",
    "6": "-....",
    "7": "--...",
    "8": "---..",
    "9": "----.",
    ".": ".-.-.-",
    ",": "--..--",
    "?": "..--..",
    "'": ".----.",
    "/": "-..-.",
    "(": "-.--.",
    ")": "-.--.-",
    ":": "---...",
    "=": "-...-",
    "+": ".-.-.",
    "-": "-....-",
    '"': ".-..-.",
    "@": ".--.-.",
    "!": "-.-.--",
    ";": "-.-.-.",
    _: "..--.-",
    $: "...-..-",
    "&": ".-...",
};

describe("the table", () => {
    test("matches the published one entry for entry", () => {
        expect(MORSE_CODES).toEqual(PUBLISHED);
    });

    test("no two characters share a pattern, so every one decodes back", () => {
        const patterns = Object.values(MORSE_CODES);

        expect(new Set(patterns).size).toBe(patterns.length);
    });

    test("every pattern is dots and dashes only", () => {
        for (const pattern of Object.values(MORSE_CODES)) {
            expect(pattern).toMatch(/^[.-]+$/);
        }
    });

    test("the official set and the unofficial extras do not overlap", () => {
        for (const character of Object.keys(UNOFFICIAL_CODES)) {
            expect(ITU_CODES[character]).toBeUndefined();
        }
    });

    test("every character reads back to itself", () => {
        for (const [character, pattern] of Object.entries(MORSE_CODES)) {
            expect(characterFor(pattern)).toBe(character);
            expect(patternFor(character)).toBe(pattern);
        }
    });

    test("the alternative exclamation mark decodes but is never written", () => {
        expect(characterFor("---.")).toBe("!");
        expect(patternFor("!")).toBe("-.-.--");
    });
});

describe("encodeMorse", () => {
    test("SOS", () => {
        expect(encodeMorse("SOS").text).toBe("... --- ...");
    });

    test("the sample sentence, which is the reference's own output", () => {
        expect(encodeMorse(MORSE_SAMPLE.text).text).toBe(MORSE_SAMPLE.morse);
    });

    test("is case-insensitive", () => {
        expect(encodeMorse("sos").text).toBe(encodeMorse("SOS").text);
        expect(encodeMorse("Hello").text).toBe(encodeMorse("HELLO").text);
    });

    test("separates letters with a space and words with ' / '", () => {
        expect(encodeMorse("a b").text).toBe(".- / -...");
    });

    test("any run of whitespace is one word break", () => {
        expect(encodeMorse("a \t  b").text).toBe(".- / -...");
        expect(encodeMorse("  a  ").text).toBe(".-");
    });

    test("folds accents to the base letter", () => {
        expect(encodeMorse("Café").text).toBe(encodeMorse("CAFE").text);
        expect(encodeMorse("ñ ü").text).toBe(encodeMorse("N U").text);
    });

    test("an uppercase-expanding letter encodes as the letters it becomes", () => {
        expect(encodeMorse("ß").text).toBe(encodeMorse("SS").text);
    });

    test("encodes digits and punctuation", () => {
        expect(encodeMorse("1+1=2.").text).toBe(".---- .-.-. .---- -...- ..--- .-.-.-");
    });

    test("skips what Morse has no code for, reports it, and closes up the gap", () => {
        const result = encodeMorse("Hello ✓ ToolForge");

        expect(result.text).toBe(MORSE_SAMPLE.morse);
        expect(result.skipped).toEqual(["✓"]);
        expect(result.skippedCount).toBe(1);
    });

    test("a word made only of unsupported characters leaves no empty gap", () => {
        expect(encodeMorse("a 😀 b").text).toBe(".- / -...");
        expect(encodeMorse("😀").text).toBe("");
    });

    test("counts repeats but lists each skipped character once", () => {
        const result = encodeMorse("a✓b✓c✓");

        expect(result.skipped).toEqual(["✓"]);
        expect(result.skippedCount).toBe(3);
    });

    test("stops listing past the cap but keeps counting", () => {
        const many = Array.from({ length: 40 }, (_, index) =>
            String.fromCodePoint(0x4e00 + index),
        ).join("");
        const result = encodeMorse(many);

        expect(result.skipped).toHaveLength(MAX_SKIPPED_LISTED);
        expect(result.skippedCount).toBe(40);
    });

    test("keeps line breaks, encoding each line on its own", () => {
        expect(encodeMorse("a\nb\r\nc").text).toBe(".-\n-...\n-.-.");
    });

    test("empty input is empty output", () => {
        expect(encodeMorse("")).toEqual({ text: "", skipped: [], skippedCount: 0 });
    });
});

describe("decodeMorse", () => {
    test("SOS", () => {
        expect(decodeMorse("... --- ...").text).toBe("SOS");
    });

    test("the sample, which is the reference's own output read back", () => {
        expect(decodeMorse(MORSE_SAMPLE.morse).text).toBe("HELLO TOOLFORGE");
    });

    test("a slash, a bar or three spaces each end a word", () => {
        expect(decodeMorse(".- / -...").text).toBe("A B");
        expect(decodeMorse(".- | -...").text).toBe("A B");
        expect(decodeMorse(".-   -...").text).toBe("A B");
        expect(decodeMorse(".-/-...").text).toBe("A B");
    });

    test("one or two spaces only separate letters", () => {
        expect(decodeMorse(".- -...").text).toBe("AB");
        expect(decodeMorse(".-  -...").text).toBe("AB");
    });

    test("reads the dots and dashes a word processor makes", () => {
        expect(decodeMorse("·−·· ·−−").text).toBe(decodeMorse(".-.. .--").text);
        expect(decodeMorse("•–•• •––").text).toBe(decodeMorse(".-.. .--").text);
        expect(decodeMorse("._.. .__").text).toBe(decodeMorse(".-.. .--").text);
        expect(decodeMorse("．－．． ．－－").text).toBe(decodeMorse(".-.. .--").text);
    });

    test("an unrecognised group is a visible mark and is reported, not skipped silently", () => {
        const result = decodeMorse(".- ......... -...");

        expect(result.text).toBe(`A${UNKNOWN_CHARACTER}B`);
        expect(result.skipped).toEqual(["........."]);
        expect(result.skippedCount).toBe(1);
    });

    test("keeps line breaks, decoding each line on its own", () => {
        expect(decodeMorse(".-\n-...\r\n-.-.").text).toBe("A\nB\nC");
    });

    test("runs of separators leave no empty words", () => {
        expect(decodeMorse(" / .- / / -... / ").text).toBe("A B");
    });

    test("empty input is empty output", () => {
        expect(decodeMorse("")).toEqual({ text: "", skipped: [], skippedCount: 0 });
        expect(decodeMorse("   ").text).toBe("");
    });
});

describe("round trips", () => {
    test("every character in the table survives both ways", () => {
        const everything = Object.keys(MORSE_CODES).join(" ");

        expect(decodeMorse(encodeMorse(everything).text).text).toBe(everything);
    });

    test("ordinary sentences come back upper-cased with their word breaks", () => {
        for (const sentence of ["Hello, world!", "Meet at 9:30 (sharp).", "a-b_c d=e+f"]) {
            expect(decodeMorse(encodeMorse(sentence).text).text).toBe(sentence.toUpperCase());
        }
    });

    test("multi-line text keeps its lines", () => {
        expect(decodeMorse(encodeMorse("one\ntwo\nthree").text).text).toBe("ONE\nTWO\nTHREE");
    });
});

describe("looksLikeMorse and normalizeGlyphs", () => {
    test("true for dots, dashes, spaces and word separators; false for anything else", () => {
        expect(looksLikeMorse(".- / -...")).toBe(true);
        expect(looksLikeMorse("·−·· ·−−")).toBe(true);
        expect(looksLikeMorse("SOS")).toBe(false);
        expect(looksLikeMorse(".- hello")).toBe(false);
        expect(looksLikeMorse("   ")).toBe(false);
        expect(looksLikeMorse("")).toBe(false);
    });

    test("folds every glyph to the table's own dot and dash", () => {
        // Three dot glyphs, then five dash glyphs.
        expect(normalizeGlyphs("·•∙－–—_−")).toBe("...-----");
    });
});

describe("convertMorse", () => {
    test("converts both ways and reports statistics", () => {
        const result = convertMorse("SOS", "to-morse");

        expect(result.ok).toBe(true);

        if (result.ok) {
            expect(result.text).toBe("... --- ...");
            expect(result.stats.characters).toBe(11);
            expect(result.notice).toBeNull();
        }
    });

    test("refuses an input past the ceiling by name", () => {
        expect(convertMorse("a".repeat(MAX_MORSE_INPUT_LENGTH + 1), "to-morse")).toEqual({
            ok: false,
            reason: "too_long",
        });
        expect(convertMorse("a".repeat(MAX_MORSE_INPUT_LENGTH), "to-morse").ok).toBe(true);
    });

    test("notices Morse pasted going to Morse, and text pasted going to text", () => {
        const wrongWay = convertMorse(".- / -...", "to-morse");
        const plain = convertMorse("hello", "to-text");

        expect(wrongWay.ok && wrongWay.notice).toBe("looks_like_morse");
        expect(plain.ok && plain.notice).toBe("not_morse");
    });

    test("an empty input has no notice", () => {
        const result = convertMorse("", "to-text");

        expect(result.ok && result.notice).toBeNull();
    });

    test("passes the skipped characters through for the page to name", () => {
        const result = convertMorse("a ✓", "to-morse");

        expect(result.ok && result.skipped).toEqual(["✓"]);
    });
});

describe("export and search params", () => {
    test("names the file for which side of the code is inside", () => {
        const generatedAt = new Date("2026-12-05T10:15:00.000Z");

        expect(buildMorseExportFilename({ direction: "to-morse", generatedAt })).toBe(
            "toolforge-morse-20261205T101500Z.txt",
        );
        expect(buildMorseExportFilename({ direction: "to-text", generatedAt })).toBe(
            "toolforge-morse-decoded-20261205T101500Z.txt",
        );
    });

    test("ends the file with a newline, once", () => {
        const generatedAt = new Date("2026-12-05T10:15:00.000Z");

        expect(
            createMorseExportFile({ content: "...", direction: "to-morse", generatedAt }).content,
        ).toBe("...\n");
        expect(
            createMorseExportFile({ content: "...\n", direction: "to-morse", generatedAt }).content,
        ).toBe("...\n");
        expect(
            createMorseExportFile({ content: "", direction: "to-morse", generatedAt }).content,
        ).toBe("");
    });

    test("search params degrade one field at a time", () => {
        expect(morseSearchParamsSchema.parse({ text: "sos", to: "text" })).toEqual({
            text: "sos",
            to: "to-text",
        });
        expect(morseSearchParamsSchema.parse({ text: "x".repeat(5000), to: "morse" })).toEqual({
            text: undefined,
            to: "to-morse",
        });
        expect(morseSearchParamsSchema.parse({ to: "sideways" })).toEqual({
            text: undefined,
            to: undefined,
        });
    });
});
