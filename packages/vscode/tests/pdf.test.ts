import { describe, expect, test } from "bun:test";
import { join } from "node:path";

import { buildPlainPdf } from "@/modules/protect-pdf/tests/pdf-fixture";

import { bundleExtension } from "../build/bundle";
import { PERMISSION_KEYS } from "@/modules/protect-pdf/types";
import { parseWebviewMessage } from "../src/core/messages";
import { PROTECT_REASON_TEXT, protectFromPage } from "../src/pdf";
import { PROTECT_ALGORITHMS } from "@/modules/protect-pdf/types";

const allowed = Object.fromEntries(PERMISSION_KEYS.map((key) => [key, true]));

function request(overrides: Record<string, unknown> = {}) {
    const message = parseWebviewMessage({
        type: "protectPdf",
        requestId: 1,
        filename: "My Report.pdf",
        pdfBase64: Buffer.from(buildPlainPdf()).toString("base64"),
        currentPassword: null,
        password: "correct horse",
        algorithm: "aes256",
        restrict: false,
        ownerPassword: null,
        permissions: allowed,
        ...overrides,
    });

    if (message === null || message.type !== "protectPdf") {
        throw new Error("the request was refused by the protocol");
    }

    return message;
}

// A counter, not zeros: the owner password is drawn from these bytes.
const random = (length: number) => Uint8Array.from({ length }, (_, index) => index * 7);

describe("Protect PDF in the extension host", () => {
    test("writes a protected file the engine has already reopened", async () => {
        const plan = await protectFromPage(request(), random);

        expect(plan.kind).toBe("file");

        if (plan.kind === "file") {
            expect(plan.filename).toBe("My-Report-protected.pdf");
            expect(plan.mime).toBe("application/pdf");
            expect(new TextDecoder().decode(plan.bytes.slice(0, 5))).toBe("%PDF-");
            expect(plan.note).toBeUndefined();
        }
    }, 30_000);

    test("a chosen owner password is shown once, and one the reader typed is not", async () => {
        const chosen = await protectFromPage(request({ restrict: true }), random);
        const typed = await protectFromPage(
            request({ restrict: true, ownerPassword: "my owner pw" }),
            random,
        );

        expect(chosen.kind === "file" && chosen.note).toContain("Owner password");
        expect(typed.kind === "file" && typed.note).toBeUndefined();
    }, 30_000);

    test("every refusal keeps its domain name and has words for the reader", async () => {
        const tooLong = await protectFromPage(request({ password: "x".repeat(200) }), random);
        const notPdf = await protectFromPage(
            request({ pdfBase64: Buffer.from("not a pdf at all").toString("base64") }),
            random,
        );
        const sameOwner = await protectFromPage(
            request({ restrict: true, ownerPassword: "correct horse" }),
            random,
        );

        expect(tooLong).toMatchObject({ kind: "refusal", reason: "password_too_long" });
        expect(notPdf).toMatchObject({ kind: "refusal", reason: "not_a_pdf" });
        expect(sameOwner).toMatchObject({ kind: "refusal", reason: "owner_same_as_user" });

        for (const text of Object.values(PROTECT_REASON_TEXT)) {
            expect(text.length).toBeGreaterThan(5);
        }
    }, 30_000);

    test("the protocol refuses an unknown cipher and a missing permission", () => {
        expect(parseWebviewMessage({ ...request(), algorithm: "rc4" })).toBeNull();
        expect(parseWebviewMessage({ ...request(), permissions: { print: true } })).toBeNull();
        expect(PROTECT_ALGORITHMS).toEqual(["aes256", "aes128"]);
    });
});

describe("the bundle finds its PDF engine", () => {
    test("the engine's path points beside extension.js, not into node_modules", async () => {
        const result = await bundleExtension({
            packageRoot: join(import.meta.dir, ".."),
            write: false,
            outfile: join(import.meta.dir, "..", "dist", "extension.js"),
        });
        const code = result.outputFiles?.[0]?.text ?? "";

        expect(code).toContain('"./qpdf.wasm"');
        expect(code).not.toContain("node_modules/@neslinesli93/qpdf-wasm/dist/qpdf.wasm");
        expect(code).toContain("__extensionUrl");
    }, 60_000);
});
