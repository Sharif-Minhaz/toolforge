/**
 * International Morse, ITU-R M.1677-1, plus the handful of punctuation marks
 * everyone keys though the Recommendation never defined them.
 *
 * One table, read both ways, so a character cannot be encodable and
 * undecodable. The first group is the Recommendation; the second is the
 * widely-used extras (`!`, `&`, `;`, `_`, `$`), which the page and the FAQ say
 * are unofficial. Patterns use `.` and `-` and nothing else.
 */
export const ITU_CODES: Readonly<Record<string, string>> = {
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
};

/** In wide use, but not in the Recommendation. */
export const UNOFFICIAL_CODES: Readonly<Record<string, string>> = {
    "!": "-.-.--",
    "&": ".-...",
    ";": "-.-.-.",
    _: "..--.-",
    $: "...-..-",
};

export const MORSE_CODES: Readonly<Record<string, string>> = {
    ...ITU_CODES,
    ...UNOFFICIAL_CODES,
};

/**
 * Accepted when reading, never written: a second pattern some operators use for
 * a character that already has a first. `---.` is the alternative `!`.
 */
const DECODE_ALIASES: Readonly<Record<string, string>> = {
    "---.": "!",
};

const DECODE_TABLE: ReadonlyMap<string, string> = new Map<string, string>([
    ...Object.entries(MORSE_CODES).map(([character, code]): [string, string] => [code, character]),
    ...Object.entries(DECODE_ALIASES),
]);

/** The character a pattern stands for, or `undefined` for one that is not Morse. */
export function characterFor(pattern: string): string | undefined {
    return DECODE_TABLE.get(pattern);
}

/** The pattern for a character, in upper case, or `undefined` when Morse has none. */
export function patternFor(character: string): string | undefined {
    return MORSE_CODES[character];
}
