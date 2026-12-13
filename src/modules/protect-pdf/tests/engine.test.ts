import { describe, expect, test } from "bun:test";

import { runQpdf } from "@/modules/protect-pdf/domain/engine";

import { buildPlainPdf } from "./pdf-fixture";

describe("runQpdf", () => {
    test("loads QPDF and reports its version", async () => {
        const run = await runQpdf(buildPlainPdf(), ["--version"], false);

        expect(run.exitCode).toBe(0);
        expect(run.stdout).toMatch(/version 12\.\d+/);
    });

    test("encrypts and hands the file back", async () => {
        const run = await runQpdf(
            buildPlainPdf(),
            ["--encrypt", "user", "owner", "256", "--", "/input.pdf", "/output.pdf"],
            true,
        );

        expect(run.exitCode).toBe(0);
        expect(run.output).not.toBeNull();
        expect(
            new TextDecoder("latin1").decode(run.output ?? new Uint8Array()).startsWith("%PDF-"),
        ).toBe(true);
    });

    test("reports a file that is not a PDF through its exit status rather than throwing", async () => {
        const run = await runQpdf(
            new TextEncoder().encode("not a pdf"),
            ["--check", "/input.pdf"],
            false,
        );

        expect(run.exitCode).not.toBe(0);
        expect(run.stderr.length).toBeGreaterThan(0);
    });

    test("leaves the host process's exit code as it found it", async () => {
        const before = process.exitCode;

        await runQpdf(new TextEncoder().encode("not a pdf"), ["--check", "/input.pdf"], false);

        // QPDF's own status must not become the test runner's or the server's.
        expect(process.exitCode ?? 0).toBe(before ?? 0);
    });
});
