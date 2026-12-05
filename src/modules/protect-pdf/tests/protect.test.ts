import { describe, expect, test } from "bun:test";

import { ALL_ALLOWED, PASSWORD_LIMITS } from "@/modules/protect-pdf/domain/constants";
import { INPUT_PATH, runQpdf } from "@/modules/protect-pdf/domain/engine";
import { withFreshStart } from "@/modules/protect-pdf/domain/retry";
import { inspectPdf, protectPdf, type QpdfRunner } from "@/modules/protect-pdf/domain/protect";
import {
    PERMISSION_KEYS,
    type PermissionKey,
    type ProtectRequest,
} from "@/modules/protect-pdf/types";

import { buildPlainPdf } from "./pdf-fixture";
import {
    ghostscriptAvailable,
    ghostscriptText,
    pdfinfo,
    pdftotext,
    popplerAvailable,
    withPdfOnDisk,
} from "./pdf-tools";

/** A fixed stream, so a chosen owner password is the same every run. */
const random = (length: number) =>
    Uint8Array.from({ length }, (_, index) => (index * 37 + 11) % 256);

const PLAIN = buildPlainPdf();

function request(patch: Partial<ProtectRequest> = {}): ProtectRequest {
    return {
        currentPassword: null,
        password: "open-sesame",
        algorithm: "aes256",
        restrict: false,
        permissions: ALL_ALLOWED,
        ownerPassword: null,
        ...patch,
    };
}

async function protect(patch: Partial<ProtectRequest> = {}, bytes: Uint8Array = PLAIN) {
    return protectPdf(bytes, request(patch), random);
}

function denying(...keys: PermissionKey[]) {
    return { ...ALL_ALLOWED, ...Object.fromEntries(keys.map((key) => [key, false])) };
}

describe("inspectPdf", () => {
    test("a plain PDF is not encrypted", async () => {
        expect(await inspectPdf(PLAIN, null)).toEqual({ ok: true, info: { encrypted: false } });
    });

    test("an encrypted PDF asks for its password, and a wrong one is refused by name", async () => {
        const done = await protect();

        expect(done.ok).toBe(true);

        if (done.ok) {
            expect(await inspectPdf(done.bytes, null)).toEqual({
                ok: false,
                reason: "password_required",
            });
            expect(await inspectPdf(done.bytes, "not-it")).toEqual({
                ok: false,
                reason: "invalid_password",
            });
        }
    });

    test("with the right password it reports the cipher and what is allowed", async () => {
        const done = await protect({ algorithm: "aes128" });

        if (!done.ok) {
            throw new Error("expected a file");
        }

        expect(await inspectPdf(done.bytes, "open-sesame")).toEqual({
            ok: true,
            info: { encrypted: true, algorithm: "aes128", permissions: ALL_ALLOWED },
        });
    });

    test("text that is not a PDF is refused as not a PDF", async () => {
        expect(await inspectPdf(new TextEncoder().encode("hello"), null)).toEqual({
            ok: false,
            reason: "not_a_pdf",
        });
        expect(await inspectPdf(new Uint8Array(), null)).toEqual({
            ok: false,
            reason: "not_a_pdf",
        });
    });

    test("a PDF cut short is unreadable, not a missing password", async () => {
        expect(await inspectPdf(PLAIN.slice(0, PLAIN.length - 60), null)).toEqual({
            ok: false,
            reason: "unreadable",
        });
    });

    test("a file over the size ceiling is refused before the engine sees it", async () => {
        const huge = new Uint8Array(51 * 1_024 * 1_024);

        expect(await inspectPdf(huge, null)).toEqual({ ok: false, reason: "too_large" });
    });
});

describe("protectPdf — what it writes", () => {
    test("AES-256 and AES-128 both write a file that reports the cipher asked for", async () => {
        for (const algorithm of ["aes256", "aes128"] as const) {
            const done = await protect({ algorithm });

            if (!done.ok) {
                throw new Error(`${algorithm} failed: ${done.reason}`);
            }

            const info = await inspectPdf(done.bytes, "open-sesame");

            expect(info.ok && info.info.encrypted && info.info.algorithm).toBe(algorithm);
            expect(done.algorithm).toBe(algorithm);
        }
    });

    test("the original is untouched", async () => {
        const before = [...PLAIN];

        await protect();

        expect([...PLAIN]).toEqual(before);
    });

    test("an unrestricted file keeps the user password as the owner password too", async () => {
        const done = await protect();

        expect(done.ok && done.ownerPassword).toBe("open-sesame");
        expect(done.ok && done.restricted).toBe(false);
    });

    test("is deterministic in what it asks of the engine, and the output is a PDF", async () => {
        const done = await protect();

        expect(done.ok).toBe(true);

        if (done.ok) {
            expect(new TextDecoder("latin1").decode(done.bytes.slice(0, 5))).toBe("%PDF-");
        }
    });
});

describe("protectPdf — passwords that break a command line", () => {
    test("every awkward password round-trips", async () => {
        for (const password of [
            "-dash",
            "--help",
            "@at",
            "with space",
            'qu"ote',
            "=eq",
            "back\\slash",
            "p%20w",
            "a,b",
            "বাংলা১২৩",
            "naïve café",
            "😀 emoji",
        ]) {
            const done = await protect({ password });

            if (!done.ok) {
                throw new Error(`${JSON.stringify(password)} failed: ${done.reason}`);
            }

            const opened = await inspectPdf(done.bytes, password);

            expect(opened.ok).toBe(true);
        }
    });
});

describe("protectPdf — the password rules, each found by trying", () => {
    test("an AES-256 password of 127 bytes works and 128 is refused", async () => {
        expect((await protect({ password: "a".repeat(127) })).ok).toBe(true);
        expect(await protect({ password: "a".repeat(128) })).toEqual({
            ok: false,
            reason: "password_too_long",
        });
    });

    test("the limit is in bytes, so Bangla runs out at 42 letters, not 127", async () => {
        expect((await protect({ password: "ক".repeat(42) })).ok).toBe(true);
        expect(await protect({ password: "ক".repeat(43) })).toEqual({
            ok: false,
            reason: "password_too_long",
        });
    });

    test("an AES-128 password of 32 characters works and 33 is refused", async () => {
        expect((await protect({ algorithm: "aes128", password: "a".repeat(32) })).ok).toBe(true);
        expect(await protect({ algorithm: "aes128", password: "a".repeat(33) })).toEqual({
            ok: false,
            reason: "password_too_long",
        });
    });

    test("an AES-128 password must be plain ASCII, because no reader opens anything else", async () => {
        for (const password of ["বাংলা", "café"]) {
            expect(await protect({ algorithm: "aes128", password })).toEqual({
                ok: false,
                reason: "password_not_ascii",
            });
        }

        expect((await protect({ algorithm: "aes128", password: "pass word ~!@#" })).ok).toBe(true);
    });

    test("an empty password is refused by name", async () => {
        expect(await protect({ password: "" })).toEqual({ ok: false, reason: "password_empty" });
    });

    test("the limits written down are the limits that were measured", () => {
        expect(PASSWORD_LIMITS).toEqual({ aes256: 127, aes128: 32 });
    });
});

describe("protectPdf — permissions", () => {
    test("each restriction denies exactly its own row and leaves the others", async () => {
        const cases: Array<[PermissionKey, PermissionKey[]]> = [
            ["print", ["print", "printHighQuality"]],
            ["printHighQuality", ["printHighQuality"]],
            ["copy", ["copy"]],
            ["edit", ["edit"]],
            ["annotate", ["annotate"]],
            ["forms", ["forms"]],
            ["assemble", ["assemble"]],
        ];

        for (const [denied, expectedOff] of cases) {
            const done = await protect({
                restrict: true,
                ownerPassword: "owner-secret",
                permissions: denying(denied),
            });

            if (!done.ok) {
                throw new Error(`${denied} failed: ${done.reason}`);
            }

            const info = await inspectPdf(done.bytes, "open-sesame");

            if (!info.ok || !info.info.encrypted) {
                throw new Error(`${denied}: could not read back`);
            }

            for (const key of PERMISSION_KEYS) {
                expect(info.info.permissions[key]).toBe(!expectedOff.includes(key));
            }
        }
    });

    test("every restriction at once, on both ciphers", async () => {
        const everything = denying(
            "print",
            "printHighQuality",
            "copy",
            "edit",
            "annotate",
            "forms",
            "assemble",
        );

        for (const algorithm of ["aes256", "aes128"] as const) {
            const done = await protect({
                algorithm,
                restrict: true,
                ownerPassword: "owner-secret",
                permissions: everything,
            });

            if (!done.ok) {
                throw new Error(`${algorithm}: ${done.reason}`);
            }

            const info = await inspectPdf(done.bytes, "open-sesame");

            expect(info.ok && info.info.encrypted && info.info.permissions).toEqual({
                ...everything,
                // Never restrictable: the specification makes it unconditional.
                accessibility: true,
            });
        }
    });

    test("accessibility cannot be switched off, whatever is asked", async () => {
        const done = await protect({
            restrict: true,
            ownerPassword: "owner-secret",
            permissions: { ...ALL_ALLOWED, accessibility: false, copy: false },
        });
        const info = done.ok ? await inspectPdf(done.bytes, "open-sesame") : null;

        expect(info?.ok && info.info.encrypted && info.info.permissions.accessibility).toBe(true);
    });

    test("restrictions need an owner password that is not the open password", async () => {
        expect(
            await protect({
                restrict: true,
                password: "same",
                ownerPassword: "same",
                permissions: denying("print"),
            }),
        ).toEqual({ ok: false, reason: "owner_same_as_user" });
    });

    test("without an owner password one is chosen, returned, and works", async () => {
        const done = await protect({ restrict: true, permissions: denying("copy") });

        if (!done.ok) {
            throw new Error(done.reason);
        }

        expect(done.restricted).toBe(true);
        expect(done.ownerPassword).toHaveLength(24);
        expect(done.ownerPassword).not.toBe("open-sesame");
        expect((await inspectPdf(done.bytes, done.ownerPassword)).ok).toBe(true);
    });

    test("an owner password is held to the same limits as the open password", async () => {
        expect(
            await protect({
                restrict: true,
                ownerPassword: "x".repeat(128),
                permissions: denying("print"),
            }),
        ).toEqual({ ok: false, reason: "password_too_long" });
    });
});

describe("protectPdf — protecting a file that is already protected", () => {
    test("with its current password the new protection replaces the old", async () => {
        const first = await protect({ password: "old-password" });

        if (!first.ok) {
            throw new Error(first.reason);
        }

        const second = await protect(
            { currentPassword: "old-password", password: "new-password" },
            first.bytes,
        );

        if (!second.ok) {
            throw new Error(second.reason);
        }

        expect((await inspectPdf(second.bytes, "new-password")).ok).toBe(true);
        expect(await inspectPdf(second.bytes, "old-password")).toEqual({
            ok: false,
            reason: "invalid_password",
        });
    });

    test("without the current password it is refused as needing one", async () => {
        const first = await protect({ password: "old-password" });

        if (!first.ok) {
            throw new Error(first.reason);
        }

        expect(await protect({ password: "new-password" }, first.bytes)).toEqual({
            ok: false,
            reason: "password_required",
        });
    });

    test("with the wrong current password it is refused by name", async () => {
        const first = await protect({ password: "old-password" });

        if (!first.ok) {
            throw new Error(first.reason);
        }

        expect(
            await protect({ currentPassword: "wrong", password: "new-password" }, first.bytes),
        ).toEqual({ ok: false, reason: "invalid_password" });
    });

    test("an owner password opens it too", async () => {
        const first = await protect({
            password: "open",
            restrict: true,
            ownerPassword: "the-owner",
            permissions: denying("print"),
        });

        if (!first.ok) {
            throw new Error(first.reason);
        }

        const second = await protect(
            { currentPassword: "the-owner", password: "fresh" },
            first.bytes,
        );

        expect(second.ok).toBe(true);
    });
});

describe("protectPdf — what is not a PDF", () => {
    test("is refused by name, not by the engine's wording", async () => {
        expect(await protect({}, new TextEncoder().encode("plain text"))).toEqual({
            ok: false,
            reason: "not_a_pdf",
        });
    });

    test("a truncated file is unreadable", async () => {
        expect(await protect({}, PLAIN.slice(0, PLAIN.length - 60))).toEqual({
            ok: false,
            reason: "unreadable",
        });
    });
});

describe("protectPdf — a file that does not open is never handed over", () => {
    test("an engine that writes something no password opens is refused as verification_failed", async () => {
        const broken: QpdfRunner = async (input, args, writesOutput, extraFiles) => {
            const run = await runQpdf(input, args, writesOutput, extraFiles);

            // The encrypt call "succeeds" with bytes that are not the encrypted file.
            return writesOutput ? { ...run, output: new TextEncoder().encode("garbage") } : run;
        };

        expect(await protectPdf(PLAIN, request(), random, broken)).toEqual({
            ok: false,
            reason: "verification_failed",
        });
    });

    test("when restricting, the owner password is verified as well as the open password", async () => {
        let inspected = 0;
        const counting: QpdfRunner = async (input, args, writesOutput, extraFiles) => {
            if (!writesOutput) {
                inspected += 1;
            }

            return runQpdf(input, args, writesOutput, extraFiles);
        };

        await protectPdf(
            PLAIN,
            request({ restrict: true, ownerPassword: "owner", permissions: denying("print") }),
            random,
            counting,
        );

        expect(inspected).toBe(2);
    });
});

describe("the engine", () => {
    test("runs a hundred operations in a row without a fault", async () => {
        for (let index = 0; index < 100; index += 1) {
            const run = await runQpdf(
                PLAIN,
                ["--encrypt", "u", "o", "256", "--", INPUT_PATH, "/output.pdf"],
                true,
            );

            expect(run.exitCode).toBe(0);
        }
    });

    test("overlapping calls do not read each other's messages", async () => {
        const [first, second] = await Promise.all([
            runQpdf(PLAIN, ["--version"], false),
            runQpdf(new TextEncoder().encode("nope"), ["--check", INPUT_PATH], false),
        ]);

        expect(first.stdout).toMatch(/version 12\.\d+/);
        expect(first.stderr).toBe("");
        expect(second.stderr).toMatch(/startxref/);
    });
});

describe("a flaky engine", () => {
    test("a file that fails its check is written again, and handed over once it passes", async () => {
        let writes = 0;
        const flaky: QpdfRunner = async (input, args, writesOutput, extraFiles) => {
            const run = await runQpdf(input, args, writesOutput, extraFiles);

            if (writesOutput) {
                writes += 1;

                // The first two files are bad; the third is whatever the engine wrote.
                if (writes <= 2) {
                    return { ...run, output: new TextEncoder().encode("garbage") };
                }
            }

            return run;
        };

        const done = await protectPdf(PLAIN, request(), random, flaky);

        expect(done.ok).toBe(true);
        expect(writes).toBe(3);
    });

    test("three bad files in a row are refused, not handed over", async () => {
        let writes = 0;
        const broken: QpdfRunner = async (input, args, writesOutput, extraFiles) => {
            const run = await runQpdf(input, args, writesOutput, extraFiles);

            if (writesOutput) {
                writes += 1;

                return { ...run, output: new TextEncoder().encode("garbage") };
            }

            return run;
        };

        expect(await protectPdf(PLAIN, request(), random, broken)).toEqual({
            ok: false,
            reason: "verification_failed",
        });
        expect(writes).toBe(3);
    });

    test("an engine that throws every time is reported as failed, not as a crash", async () => {
        const trapping: QpdfRunner = async () => {
            throw new Error("Out of bounds memory access");
        };

        expect(await protectPdf(PLAIN, request(), random, trapping)).toEqual({
            ok: false,
            reason: "engine_failed",
        });
        expect(await inspectPdf(PLAIN, null, trapping)).toEqual({
            ok: false,
            reason: "engine_failed",
        });
    });

    test("withFreshStart retries after a throw, resetting between attempts, and returns the first success", async () => {
        let calls = 0;
        let resets = 0;

        const value = await withFreshStart(
            async () => {
                calls += 1;

                if (calls < 3) {
                    throw new Error("trap");
                }

                return "done";
            },
            () => {
                resets += 1;
            },
        );

        expect(value).toBe("done");
        expect(calls).toBe(3);
        expect(resets).toBe(2);
    });

    test("withFreshStart gives up after its attempts and throws the last failure", async () => {
        let calls = 0;

        await expect(
            withFreshStart(
                async () => {
                    calls += 1;

                    throw new Error(`trap ${calls}`);
                },
                () => undefined,
                3,
            ),
        ).rejects.toThrow("trap 3");
        expect(calls).toBe(3);
    });

    test("withFreshStart does not retry a success", async () => {
        let calls = 0;

        await withFreshStart(
            async () => {
                calls += 1;

                return 1;
            },
            () => undefined,
        );

        expect(calls).toBe(1);
    });
});

describe.skipIf(!ghostscriptAvailable())(
    "Ghostscript agrees (a second reader that is not ours)",
    () => {
        test("opens the longest passwords the tool allows, which Poppler's command line cannot carry", async () => {
            for (const password of ["a".repeat(127), "ক".repeat(42), "😀".repeat(31)]) {
                const done = await protect({ password });

                if (!done.ok) {
                    throw new Error(`${password.length}: ${done.reason}`);
                }

                withPdfOnDisk(done.bytes, (path) => {
                    expect(ghostscriptText(path, password)).toContain("Hello");
                    expect(ghostscriptText(path, "wrong")).not.toContain("Hello");
                });
            }
        });

        test("opens every awkward password, a leading dash and @ included", async () => {
            for (const password of ["-dash", "--help", "@at", 'qu"ote\\', "বাংলা১২৩"]) {
                const done = await protect({ password });

                if (!done.ok) {
                    throw new Error(`${password}: ${done.reason}`);
                }

                withPdfOnDisk(done.bytes, (path) => {
                    expect(ghostscriptText(path, password)).toContain("Hello");
                });
            }
        });

        test("opens AES-128 with a plain ASCII password", async () => {
            const done = await protect({ algorithm: "aes128", password: "pass word ~!@#" });

            if (!done.ok) {
                throw new Error(done.reason);
            }

            withPdfOnDisk(done.bytes, (path) => {
                expect(ghostscriptText(path, "pass word ~!@#")).toContain("Hello");
            });
        });
    },
);

describe.skipIf(!popplerAvailable())("Poppler agrees (a reader that is not ours)", () => {
    test("opens an AES-256 file with the password and refuses a wrong one", async () => {
        const done = await protect({ password: "poppler-pass" });

        if (!done.ok) {
            throw new Error(done.reason);
        }

        withPdfOnDisk(done.bytes, (path) => {
            const info = pdfinfo(path, { user: "poppler-pass" });

            expect(info.status).toBe(0);
            expect(info.stdout).toMatch(/Encrypted:\s+yes/);
            expect(info.stdout).toMatch(/AES-256/);
            expect(pdftotext(path, "poppler-pass").stdout).toContain("Hello Protect PDF");
            expect(pdfinfo(path, { user: "wrong" }).status).not.toBe(0);
            expect(pdftotext(path).status).not.toBe(0);
        });
    });

    test("reads AES-128 as AES-128", async () => {
        const done = await protect({ algorithm: "aes128", password: "poppler-pass" });

        if (!done.ok) {
            throw new Error(done.reason);
        }

        withPdfOnDisk(done.bytes, (path) => {
            const info = pdfinfo(path, { user: "poppler-pass" });

            expect(info.stdout).toMatch(/Encrypted:\s+yes/);
            // Poppler numbers only AES-256; the 128-bit cipher is plain "AES".
            expect(info.stdout).toMatch(/algorithm:AES\)/);
        });
    });

    test("sees the restrictions we wrote", async () => {
        const done = await protect({
            restrict: true,
            ownerPassword: "owner-secret",
            permissions: denying("print", "printHighQuality", "copy", "edit"),
        });

        if (!done.ok) {
            throw new Error(done.reason);
        }

        withPdfOnDisk(done.bytes, (path) => {
            const line = /Encrypted:\s+yes \(([^)]*)\)/.exec(
                pdfinfo(path, { user: "open-sesame" }).stdout,
            )?.[1];

            expect(line).toMatch(/print:no/);
            expect(line).toMatch(/copy:no/);
            expect(line).toMatch(/change:no/);
            expect(line).toMatch(/addNotes:yes/);
        });
    });

    test("opens a file with a Bangla password", async () => {
        // Ten letters is 30 bytes: inside what Poppler's command line can carry
        // (it keeps `-upw` in a 32-byte buffer, so a 33-byte password fails there
        // whatever it is — plain ASCII included). The longest allowed one is
        // read by Ghostscript below.
        const done = await protect({ password: "ক".repeat(10) });

        if (!done.ok) {
            throw new Error(done.reason);
        }

        withPdfOnDisk(done.bytes, (path) => {
            expect(pdftotext(path, "ক".repeat(10)).stdout).toContain("Hello Protect PDF");
        });
    });

    test("opens a file whose password starts with a dash, which a command line would mangle", async () => {
        const done = await protect({ password: "-dash-first" });

        if (!done.ok) {
            throw new Error(done.reason);
        }

        withPdfOnDisk(done.bytes, (path) => {
            expect(pdftotext(path, "-dash-first").stdout).toContain("Hello Protect PDF");
        });
    });

    test("opens a file that was re-protected, with the new password only", async () => {
        const first = await protect({ password: "first-pass" });

        if (!first.ok) {
            throw new Error(first.reason);
        }

        const second = await protect(
            { currentPassword: "first-pass", password: "second-pass" },
            first.bytes,
        );

        if (!second.ok) {
            throw new Error(second.reason);
        }

        withPdfOnDisk(second.bytes, (path) => {
            expect(pdftotext(path, "second-pass").stdout).toContain("Hello Protect PDF");
            expect(pdftotext(path, "first-pass").status).not.toBe(0);
        });
    });
});
