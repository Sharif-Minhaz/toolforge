import { spellingsOf, type Field } from "./fields";

/**
 * A chat message, as the arguments of one tool.
 *
 * `/hash_generate --algorithm sha256 abc` and `/uuid --version 7` are both
 * ordinary: **flags first, then the text**. The first token that is not a flag
 * starts the text, and everything from there to the end is kept verbatim — so
 * a document that happens to contain `--` is never read as options.
 *
 * Nothing here decides whether a value is *acceptable*. It decides what *type* a
 * flag's value was meant to be, and hands the result to the tool's own strict
 * schema, which is the single validator. That is also why an unknown flag is
 * refused **by name** here instead of being dropped: `--bytes 64` on a tool
 * whose field is `byteLength` must not quietly give a smaller secret.
 */

export const ARGUMENT_REFUSALS = [
    "unknown_flag",
    "missing_value",
    "invalid_number",
    "invalid_boolean",
    "invalid_json",
    "duplicate_flag",
    "text_not_accepted",
] as const;

export type ArgumentRefusal = (typeof ARGUMENT_REFUSALS)[number];

export type ParsedArguments =
    | { readonly ok: true; readonly args: Readonly<Record<string, unknown>> }
    | {
          readonly ok: false;
          readonly reason: ArgumentRefusal;
          /** The flag the refusal is about, as typed; `null` for `text_not_accepted`. */
          readonly flag: string | null;
          /** The flags that would have been accepted, for the refusal to name. */
          readonly accepted: readonly string[];
      };

export type ParseInput = {
    readonly fields: readonly Field[];
    readonly primary: string | null;
    readonly text: string;
    /** The message being replied to, when there is one and it has text. */
    readonly replied: string | null;
};

const TRUE_WORDS = new Set(["true", "yes", "on", "1"]);
const FALSE_WORDS = new Set(["false", "no", "off", "0"]);

export function parseArguments(input: ParseInput): ParsedArguments {
    const { fields, primary } = input;
    const accepted = fields.map((field) => `--${spellingsOf(field.key)[1]}`);
    const args: Record<string, unknown> = {};
    const text = input.text;
    let cursor = 0;

    for (;;) {
        cursor = skipSpaces(text, cursor);

        if (!text.startsWith("--", cursor)) {
            break;
        }

        // A bare `--` ends the options, so text that starts with `--` is still reachable.
        if (isEnd(text, cursor + 2)) {
            cursor = skipSpaces(text, cursor + 2);
            break;
        }

        const nameStart = cursor + 2;
        let nameEnd = nameStart;

        while (nameEnd < text.length && !/[\s=]/.test(text.charAt(nameEnd))) {
            nameEnd += 1;
        }

        const typed = text.slice(nameStart, nameEnd);
        const field = fields.find(
            (candidate) =>
                spellingsOf(candidate.key).includes(typed.toLowerCase()) ||
                spellingsOf(candidate.key).includes(typed),
        );

        if (field === undefined) {
            return refuse("unknown_flag", `--${typed}`, accepted);
        }

        if (field.key in args) {
            return refuse("duplicate_flag", `--${typed}`, accepted);
        }

        cursor = nameEnd;
        let raw: string | null = null;

        if (text.charAt(cursor) === "=") {
            const value = readToken(text, cursor + 1);

            raw = value.token;
            cursor = value.next;
        } else if (field.kind === "boolean") {
            const peek = readToken(text, skipSpaces(text, cursor));

            if (peek.token !== null && isBooleanWord(peek.token)) {
                raw = peek.token;
                cursor = peek.next;
            } else {
                raw = "true";
            }
        } else {
            const value = readToken(text, skipSpaces(text, cursor));

            raw = value.token;
            cursor = value.next;
        }

        if (raw === null) {
            return refuse("missing_value", `--${typed}`, accepted);
        }

        const coerced = coerce(field, raw);

        if (!coerced.ok) {
            return refuse(coerced.reason, `--${typed}`, accepted);
        }

        args[field.key] = coerced.value;
    }

    const body = text.slice(cursor).trim();
    const replied = input.replied?.trim() ?? "";
    const required = fields.filter((field) => field.kind === "text" && field.required);

    if (primary === null) {
        return body.length > 0 && replied.length === 0
            ? refuse("text_not_accepted", null, accepted)
            : { ok: true, args };
    }

    // Two required text fields (`diff`): the replied-to message is the first and
    // what was typed is the second, which is the order a person reads them in.
    if (required.length >= 2 && replied.length > 0 && body.length > 0) {
        const [first, second] = required;

        if (first !== undefined && second !== undefined) {
            if (!(first.key in args)) {
                args[first.key] = replied;
            }

            if (!(second.key in args)) {
                args[second.key] = body;
            }

            return { ok: true, args };
        }
    }

    const chosen = body.length > 0 ? body : replied;

    if (chosen.length > 0 && !(primary in args)) {
        args[primary] = chosen;
    }

    return { ok: true, args };
}

function refuse(
    reason: ArgumentRefusal,
    flag: string | null,
    accepted: readonly string[],
): ParsedArguments {
    return { ok: false, reason, flag, accepted };
}

function skipSpaces(text: string, from: number): number {
    let at = from;

    while (at < text.length && /\s/.test(text.charAt(at))) {
        at += 1;
    }

    return at;
}

function isEnd(text: string, at: number): boolean {
    return at >= text.length || /\s/.test(text.charAt(at));
}

/** One value: quoted (`"a b"`, `'a b'`, with `\"` escaped) or up to the next space. */
function readToken(text: string, from: number): { token: string | null; next: number } {
    if (from >= text.length) {
        return { token: null, next: from };
    }

    const open = text.charAt(from);

    if (open === '"' || open === "'") {
        let value = "";
        let at = from + 1;

        while (at < text.length && text.charAt(at) !== open) {
            if (text.charAt(at) === "\\" && at + 1 < text.length) {
                at += 1;
            }

            value += text.charAt(at);
            at += 1;
        }

        return { token: value, next: Math.min(at + 1, text.length) };
    }

    let end = from;

    while (end < text.length && !/\s/.test(text.charAt(end))) {
        end += 1;
    }

    return end === from ? { token: null, next: from } : { token: text.slice(from, end), next: end };
}

function isBooleanWord(word: string): boolean {
    const lower = word.toLowerCase();

    return TRUE_WORDS.has(lower) || FALSE_WORDS.has(lower);
}

type Coerced =
    | { readonly ok: true; readonly value: unknown }
    | { readonly ok: false; readonly reason: ArgumentRefusal };

function coerce(field: Field, raw: string): Coerced {
    switch (field.kind) {
        case "number": {
            const value = Number(raw);

            return raw.trim().length > 0 && Number.isFinite(value)
                ? { ok: true, value }
                : { ok: false, reason: "invalid_number" };
        }
        case "boolean": {
            const lower = raw.toLowerCase();

            if (TRUE_WORDS.has(lower)) {
                return { ok: true, value: true };
            }

            return FALSE_WORDS.has(lower)
                ? { ok: true, value: false }
                : { ok: false, reason: "invalid_boolean" };
        }
        case "json":
            try {
                return { ok: true, value: JSON.parse(raw) as unknown };
            } catch {
                return { ok: false, reason: "invalid_json" };
            }
        case "choice": {
            if (!field.numeric) {
                return { ok: true, value: raw };
            }

            const value = Number(raw);

            return raw.trim().length > 0 && Number.isFinite(value)
                ? { ok: true, value }
                : { ok: false, reason: "invalid_number" };
        }
        case "text":
            return { ok: true, value: raw };
    }
}

/** `{padded: true, mode: "decode"}` → `--padded true --mode decode`. */
export function serialiseFlags(
    args: Readonly<Record<string, unknown>>,
    kebab: (key: string) => string,
): string {
    return Object.entries(args)
        .map(([key, value]) => {
            const text = typeof value === "string" ? value : JSON.stringify(value);
            const quoted = /\s|["']/.test(text) ? `"${text.replaceAll('"', '\\"')}"` : text;

            return `--${kebab(key)} ${quoted}`;
        })
        .join(" ");
}
