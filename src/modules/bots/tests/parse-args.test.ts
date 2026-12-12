import { describe, expect, test } from "bun:test";

import { BOT_OPERATIONS } from "../domain/catalogue";
import { parseArguments, type ParsedArguments } from "../domain/parse-args";
import { resolveCommand } from "../domain/operations";

function run(command: string, text: string, replied: string | null = null): ParsedArguments {
    const operation = resolveCommand(BOT_OPERATIONS, command);

    if (operation === null) {
        throw new Error(`no such command ${command}`);
    }

    return parseArguments({
        fields: operation.fields,
        primary: operation.primary,
        text,
        replied,
    });
}

function args(parsed: ParsedArguments): Readonly<Record<string, unknown>> {
    if (!parsed.ok) {
        throw new Error(`refused: ${parsed.reason}`);
    }

    return parsed.args;
}

describe("parseArguments", () => {
    test("the first text fills the tool's primary field", () => {
        expect(args(run("base64", "hello world"))).toEqual({ text: "hello world" });
    });

    test("leading flags are options and the rest is text, kept verbatim", () => {
        const parsed = args(run("hash_generate", "--algorithm sha256 a  --b\nc"));

        expect(parsed).toEqual({ algorithm: "sha256", text: "a  --b\nc" });
    });

    test("a flag may be written kebab-case, snake_case or as the schema key", () => {
        expect(args(run("base64", "--data-uri hi"))).toMatchObject({ dataUri: true });
        expect(args(run("base64", "--data_uri false hi"))).toMatchObject({ dataUri: false });
        expect(args(run("base64", "--dataUri=yes hi"))).toMatchObject({ dataUri: true });
    });

    test("numbers are numbers, and a non-number is refused by name", () => {
        expect(args(run("uuid", "--version 7 --quantity 3"))).toEqual({ version: 7, quantity: 3 });
        expect(run("uuid", "--version seven")).toMatchObject({
            ok: false,
            reason: "invalid_number",
            flag: "--version",
        });
    });

    test("quoted values may hold spaces, with a backslash escape", () => {
        expect(args(run("hash_generate", `--algorithm "sha 256" x`))).toMatchObject({
            algorithm: "sha 256",
            text: "x",
        });
        expect(args(run("hash_generate", `--algorithm 'a\\'b' x`))).toMatchObject({
            algorithm: "a'b",
        });
    });

    test("an unknown flag is refused by name and the accepted ones are listed", () => {
        const parsed = run("uuid", "--bytes 64");

        expect(parsed).toMatchObject({ ok: false, reason: "unknown_flag", flag: "--bytes" });

        if (!parsed.ok) {
            expect(parsed.accepted).toContain("--version");
        }
    });

    test("a repeated flag, a flag with no value, and a bad boolean are each named", () => {
        expect(run("uuid", "--version 4 --version 7")).toMatchObject({ reason: "duplicate_flag" });
        expect(run("uuid", "--version")).toMatchObject({ reason: "missing_value" });
        expect(run("base64", "--padded=maybe x")).toMatchObject({ reason: "invalid_boolean" });
    });

    test("a number-valued choice is sent as the number it spells", () => {
        expect(args(run("uuid", "--version 7"))).toEqual({ version: 7 });
        expect(args(run("rsa", "--key-size 4096"))).toEqual({ keySize: 4096 });
    });

    test("an optional-or-null field is just an option you may leave off", () => {
        expect(args(run("age_calculator_calculate", "--min-years 18"))).toMatchObject({
            minYears: 18,
        });
    });

    test("a bare -- ends the options, so text may start with two dashes", () => {
        expect(args(run("base64", "-- --not-a-flag"))).toEqual({ text: "--not-a-flag" });
    });

    test("a bare boolean flag means true and does not swallow the text", () => {
        const parsed = args(run("base64", "--padded hello"));

        expect(parsed).toEqual({ padded: true, text: "hello" });
    });

    test("a tool that takes no text refuses stray words but accepts none", () => {
        expect(run("uuid", "hello")).toMatchObject({ ok: false, reason: "text_not_accepted" });
        expect(args(run("uuid", ""))).toEqual({});
    });

    test("a replied-to message fills the primary field when nothing was typed", () => {
        expect(args(run("base64", "", "from the reply"))).toEqual({ text: "from the reply" });
    });

    test("typed text wins over the replied-to message for a one-field tool", () => {
        expect(args(run("base64", "typed", "from the reply"))).toEqual({ text: "typed" });
    });

    test("a two-text tool takes the reply first and what was typed second", () => {
        const parsed = args(run("diff", "second", "first"));

        expect(parsed).toEqual({ left: "first", right: "second" });
    });
});
