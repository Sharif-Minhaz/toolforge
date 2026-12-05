import { describe, expect, test } from "bun:test";

import {
    AES128_PASSWORD_CHARACTERS,
    AES256_PASSWORD_BYTES,
    ALL_ALLOWED,
    OWNER_ALPHABET,
    RESTRICTABLE,
} from "@/modules/protect-pdf/domain/constants";
import { buildOutputFilename } from "@/modules/protect-pdf/domain/filenames";
import { classifyFailure, parseEncryptionReport } from "@/modules/protect-pdf/domain/inspect";
import { buildEncryptJob, buildInspectJob, restrictions } from "@/modules/protect-pdf/domain/job";
import { checkPassword, generateOwnerPassword } from "@/modules/protect-pdf/domain/password";
import { PERMISSION_KEYS } from "@/modules/protect-pdf/types";

describe("checkPassword", () => {
    test("accepts an ordinary password on both ciphers", () => {
        expect(checkPassword("correct horse", "aes256")).toBeNull();
        expect(checkPassword("correct horse", "aes128")).toBeNull();
    });

    test("refuses empty and malformed text", () => {
        expect(checkPassword("", "aes256")).toBe("password_empty");
        expect(checkPassword("a\uD800b", "aes256")).toBe("password_malformed");
        expect(checkPassword("a\uDC00b", "aes128")).toBe("password_malformed");
    });

    test("a paired surrogate — an emoji — is fine on AES-256", () => {
        expect(checkPassword("pass😀", "aes256")).toBeNull();
    });

    test("measures AES-256 in UTF-8 bytes", () => {
        expect(checkPassword("a".repeat(AES256_PASSWORD_BYTES), "aes256")).toBeNull();
        expect(checkPassword("a".repeat(AES256_PASSWORD_BYTES + 1), "aes256")).toBe(
            "password_too_long",
        );
        // 3 bytes each: 42 × 3 = 126 fits, 43 × 3 = 129 does not.
        expect(checkPassword("ক".repeat(42), "aes256")).toBeNull();
        expect(checkPassword("ক".repeat(43), "aes256")).toBe("password_too_long");
        // 4 bytes each.
        expect(checkPassword("😀".repeat(31), "aes256")).toBeNull();
        expect(checkPassword("😀".repeat(32), "aes256")).toBe("password_too_long");
    });

    test("measures AES-128 in characters, and accepts printable ASCII only", () => {
        expect(checkPassword("a".repeat(AES128_PASSWORD_CHARACTERS), "aes128")).toBeNull();
        expect(checkPassword("a".repeat(AES128_PASSWORD_CHARACTERS + 1), "aes128")).toBe(
            "password_too_long",
        );
        expect(checkPassword("pass word ~!@#$%^&*()", "aes128")).toBeNull();
        // QPDF, Poppler and Ghostscript all fail to open a file written with these.
        for (const password of ["café", "é", "ÿ", "€uro", "বাংলা", "😀", "tab	here"]) {
            expect(checkPassword(password, "aes128")).toBe("password_not_ascii");
        }
    });

    test("AES-256 takes all of those", () => {
        for (const password of ["café", "é", "ÿ", "€uro", "বাংলা", "😀", "tab\there"]) {
            expect(checkPassword(password, "aes256")).toBeNull();
        }
    });
});

describe("generateOwnerPassword", () => {
    const counting = (length: number) => Uint8Array.from({ length }, (_, index) => index % 256);

    test("is the requested length and only the alphabet", () => {
        const password = generateOwnerPassword(counting, 24);

        expect(password).toHaveLength(24);
        expect([...password].every((character) => OWNER_ALPHABET.includes(character))).toBe(true);
    });

    test("leaves out look-alike characters", () => {
        for (const character of "0O1lI") {
            expect(OWNER_ALPHABET.includes(character)).toBe(false);
        }
    });

    test("is deterministic for a given stream, and different for a different one", () => {
        const other = (length: number) =>
            Uint8Array.from({ length }, (_, index) => (index * 7 + 3) % 256);

        expect(generateOwnerPassword(counting)).toBe(generateOwnerPassword(counting));
        expect(generateOwnerPassword(counting)).not.toBe(generateOwnerPassword(other));
    });

    test("throws away bytes that would bias the draw, and still finishes", () => {
        const limit = 256 - (256 % OWNER_ALPHABET.length);
        // Mostly rejected bytes with a few good ones.
        const stingy = (length: number) =>
            Uint8Array.from({ length }, (_, index) => (index % 5 === 0 ? 3 : limit + 1));

        const password = generateOwnerPassword(stingy, 10);

        expect(password).toHaveLength(10);
        expect(password).toBe(OWNER_ALPHABET[3].repeat(10));
    });

    test("no character is favoured: a full pass over every accepted byte uses each equally", () => {
        const limit = 256 - (256 % OWNER_ALPHABET.length);
        const everyAccepted = (length: number) =>
            Uint8Array.from({ length }, (_, index) => index % limit);
        const total = OWNER_ALPHABET.length * 4;
        const password = generateOwnerPassword(everyAccepted, total);
        const counts = new Map<string, number>();

        for (const character of password) {
            counts.set(character, (counts.get(character) ?? 0) + 1);
        }

        expect(counts.size).toBe(OWNER_ALPHABET.length);
        expect(new Set(counts.values())).toEqual(new Set([4]));
    });
});

describe("restrictions and the job JSON", () => {
    test("nothing denied writes no options at all", () => {
        expect(restrictions(ALL_ALLOWED)).toEqual({});
    });

    test("print has three states, decided by the pair of print permissions", () => {
        expect(restrictions({ ...ALL_ALLOWED, printHighQuality: false })).toEqual({ print: "low" });
        expect(restrictions({ ...ALL_ALLOWED, print: false })).toEqual({ print: "none" });
        // High quality without print is not a state a reader can be in: print wins.
        expect(restrictions({ ...ALL_ALLOWED, print: false, printHighQuality: true })).toEqual({
            print: "none",
        });
    });

    test("each other permission maps to its own option", () => {
        expect(restrictions({ ...ALL_ALLOWED, copy: false })).toEqual({ extract: "n" });
        expect(restrictions({ ...ALL_ALLOWED, edit: false })).toEqual({ modifyOther: "n" });
        expect(restrictions({ ...ALL_ALLOWED, annotate: false })).toEqual({ annotate: "n" });
        expect(restrictions({ ...ALL_ALLOWED, forms: false })).toEqual({ form: "n" });
        expect(restrictions({ ...ALL_ALLOWED, assemble: false })).toEqual({ assemble: "n" });
    });

    test("accessibility is never written, even when denied", () => {
        expect(restrictions({ ...ALL_ALLOWED, accessibility: false })).toEqual({});
    });

    test("every restrictable permission is in the list, and accessibility is not", () => {
        expect(RESTRICTABLE).not.toContain("accessibility");
        expect<readonly string[]>(PERMISSION_KEYS.filter((key) => key !== "accessibility")).toEqual(
            [...RESTRICTABLE],
        );
    });

    test("AES-256 writes a 256bit block; AES-128 opts into AES explicitly", () => {
        const base = {
            currentPassword: null,
            userPassword: "u",
            ownerPassword: "o",
            permissions: ALL_ALLOWED,
        };
        const job256 = JSON.parse(buildEncryptJob({ ...base, algorithm: "aes256" }));
        const job128 = JSON.parse(buildEncryptJob({ ...base, algorithm: "aes128" }));

        expect(job256.encrypt).toEqual({ userPassword: "u", ownerPassword: "o", "256bit": {} });
        expect(job128.encrypt["128bit"]).toEqual({ useAes: "y" });
        expect(job128.encrypt["256bit"]).toBeUndefined();
    });

    test("the current password is included only when there is one", () => {
        const base = {
            userPassword: "u",
            ownerPassword: "o",
            algorithm: "aes256" as const,
            permissions: ALL_ALLOWED,
        };

        expect(
            JSON.parse(buildEncryptJob({ ...base, currentPassword: null })).password,
        ).toBeUndefined();
        expect(JSON.parse(buildEncryptJob({ ...base, currentPassword: "old" })).password).toBe(
            "old",
        );
    });

    test("a password is carried as data: quotes, backslashes and a leading dash survive", () => {
        const job = JSON.parse(
            buildEncryptJob({
                currentPassword: '-"x\\',
                userPassword: '@"\\n',
                ownerPassword: "--",
                algorithm: "aes256",
                permissions: ALL_ALLOWED,
            }),
        );

        expect(job.password).toBe('-"x\\');
        expect(job.encrypt.userPassword).toBe('@"\\n');
        expect(job.encrypt.ownerPassword).toBe("--");
    });

    test("an inspection job asks for the encryption report, with the password if given", () => {
        expect(JSON.parse(buildInspectJob(null))).toEqual({
            inputFile: "/input.pdf",
            showEncryption: "",
        });
        expect(JSON.parse(buildInspectJob("pw")).password).toBe("pw");
    });
});

describe("parseEncryptionReport", () => {
    // Captured from QPDF 12.2.0 itself, not typed from memory.
    const AES256 = [
        "R = 6",
        "P = -3392",
        "User password = ",
        "Supplied password is owner password",
        "extract for accessibility: allowed",
        "extract for any purpose: not allowed",
        "print low resolution: not allowed",
        "print high resolution: not allowed",
        "modify document assembly: not allowed",
        "modify forms: not allowed",
        "modify annotations: not allowed",
        "modify other: not allowed",
        "modify anything: not allowed",
        "stream encryption method: AESv3",
        "string encryption method: AESv3",
        "file encryption method: AESv3",
    ].join("\n");

    test("a plain file", () => {
        expect(parseEncryptionReport("File is not encrypted")).toEqual({ encrypted: false });
    });

    test("an AES-256 report, restrictions read row by row", () => {
        expect(parseEncryptionReport(AES256)).toEqual({
            encrypted: true,
            algorithm: "aes256",
            permissions: {
                print: false,
                printHighQuality: false,
                copy: false,
                edit: false,
                annotate: false,
                forms: false,
                assemble: false,
                accessibility: true,
            },
        });
    });

    test("AES-128, RC4-128 and the 40-bit revision are told apart", () => {
        expect(
            parseEncryptionReport("R = 4\nstream encryption method: AESv2").encrypted &&
                (
                    parseEncryptionReport("R = 4\nstream encryption method: AESv2") as {
                        algorithm: string;
                    }
                ).algorithm,
        ).toBe("aes128");
        expect(
            (parseEncryptionReport("R = 3\nstream encryption method: RC4") as { algorithm: string })
                .algorithm,
        ).toBe("rc4-128");
        expect(
            (parseEncryptionReport("R = 2\nstream encryption method: RC4") as { algorithm: string })
                .algorithm,
        ).toBe("rc4-40");
        expect(
            (
                parseEncryptionReport("R = 9\nstream encryption method: Mystery") as {
                    algorithm: string;
                }
            ).algorithm,
        ).toBe("unknown");
    });

    test("a row QPDF does not print reads as allowed, not as refused", () => {
        const info = parseEncryptionReport("R = 6\nstream encryption method: AESv3");

        expect(info.encrypted && info.permissions).toEqual(ALL_ALLOWED);
    });
});

describe("classifyFailure — held to QPDF's own words", () => {
    test("a wrong password is told from a missing one by whether one was given", () => {
        expect(classifyFailure("this.program: /input.pdf: invalid password", true)).toBe(
            "invalid_password",
        );
        expect(classifyFailure("this.program: /input.pdf: invalid password", false)).toBe(
            "password_required",
        );
    });

    test("not a PDF, and everything else unreadable", () => {
        expect(
            classifyFailure(
                "WARNING: /input.pdf: can't find PDF header\nthis.program: /input.pdf: can't find startxref",
                false,
            ),
        ).toBe("not_a_pdf");
        expect(classifyFailure("this.program: /input.pdf: can't find startxref", false)).toBe(
            "unreadable",
        );
        expect(classifyFailure("", false)).toBe("unreadable");
    });
});

describe("buildOutputFilename", () => {
    test("is the reader's name plus what was done", () => {
        // Whitespace becomes a hyphen, like every other tool's output name.
        expect(buildOutputFilename("Report 2026.pdf")).toBe("Report-2026-protected.pdf");
        expect(buildOutputFilename("scan")).toBe("scan-protected.pdf");
    });
});
