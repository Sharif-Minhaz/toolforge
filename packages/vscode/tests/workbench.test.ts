import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { CATALOGUE } from "../src/core/catalogue-data";
import { buildControls } from "../src/core/controls";
import { initialValues, readForm } from "../src/core/form";
import {
    MAX_ARGUMENT_BYTES,
    parseHostMessage,
    parseWebviewMessage,
    toWire,
} from "../src/core/messages";
import { planOutput } from "../src/core/output";
import { findOperation, LOCAL_OPERATIONS } from "../src/core/registry";
import { INPUT_LANGUAGE, OUTPUT_LANGUAGE, runModeOf } from "../src/core/run-mode";
import {
    MAX_FAVOURITES,
    MAX_RECENT,
    pushRecent,
    sanitiseIds,
    toggleFavourite,
} from "../src/core/state";
import { buildContentSecurityPolicy, buildWebviewHtml, makeNonce } from "../src/core/webview-html";
import { buildToolViews, categoryList } from "../src/core/workbench-model";

describe("favourites and recent", () => {
    test("a favourite goes first and is never doubled", () => {
        expect(toggleFavourite(["a", "b"], "b", true)).toEqual(["b", "a"]);
        expect(toggleFavourite(["a", "b"], "a", false)).toEqual(["b"]);
    });

    test("both lists are bounded", () => {
        const many = Array.from({ length: 40 }, (_, index) => `t${index}`);

        expect(
            many.reduce<readonly string[]>((list, id) => toggleFavourite(list, id, true), []),
        ).toHaveLength(MAX_FAVOURITES);
        expect(many.reduce<readonly string[]>((list, id) => pushRecent(list, id), [])).toHaveLength(
            MAX_RECENT,
        );
    });

    test("recent moves a repeat to the front", () => {
        expect(pushRecent(["a", "b", "c"], "c")).toEqual(["c", "a", "b"]);
    });

    test("stored ids that no longer exist, repeat, or are not strings are dropped", () => {
        expect(sanitiseIds(["a", "gone", "a", 4, null, "b"], new Set(["a", "b"]))).toEqual([
            "a",
            "b",
        ]);
        expect(sanitiseIds("nope", new Set(["a"]))).toEqual([]);
    });
});

describe("run mode", () => {
    test("generators wait for a press", () => {
        for (const name of [
            "toolforge_uuid_generate",
            "toolforge_rsa_generate",
            "toolforge_password_generate",
        ]) {
            expect(runModeOf(name), name).toBe("press");
        }
    });

    test("a conversion answers as you type", () => {
        expect(runModeOf("toolforge_base64_convert")).toBe("live");
    });

    test("every name in the tables is a real operation", () => {
        for (const name of [...Object.keys(INPUT_LANGUAGE), ...Object.keys(OUTPUT_LANGUAGE)]) {
            expect(findOperation(name), name).toBeDefined();
        }
    });
});

describe("the form", () => {
    const base64 = findOperation("toolforge_base64_convert");

    test("an empty required field is not ready, and is not an error", () => {
        const controls = buildControls(base64!.schema);
        const reading = readForm(controls, initialValues(controls));

        expect(reading.ok).toBe(false);

        if (!reading.ok) {
            expect(reading.missing.length).toBeGreaterThan(0);
            expect(reading.problems).toEqual({});
        }
    });

    test("typed text becomes arguments", () => {
        const controls = buildControls(base64!.schema);
        const key = controls.find((control) => control.kind === "text")!.key;
        const reading = readForm(controls, { ...initialValues(controls), [key]: "hello" });

        expect(reading.ok).toBe(true);
    });

    test("a field over its ceiling is a problem beside it, never a cut", () => {
        const operation = LOCAL_OPERATIONS.find((candidate) =>
            buildControls(candidate.schema).some(
                (control) => control.kind === "text" && control.maxLength !== null,
            ),
        )!;
        const controls = buildControls(operation.schema);
        const control = controls.find(
            (candidate) => candidate.kind === "text" && candidate.maxLength !== null,
        )!;

        if (control.kind !== "text" || control.maxLength === null) {
            throw new Error("unreachable");
        }

        const reading = readForm(controls, {
            ...initialValues(controls),
            [control.key]: "x".repeat(control.maxLength + 1),
        });

        expect(reading.ok).toBe(false);

        if (!reading.ok) {
            expect(reading.problems[control.key]).toBeString();
        }
    });
});

describe("messages", () => {
    test("a good message parses and a stranger is refused", () => {
        expect(parseWebviewMessage({ type: "ready" })).toEqual({ type: "ready" });
        expect(parseWebviewMessage({ type: "deliver", requestId: 1, action: "rm -rf" })).toBeNull();
        expect(parseWebviewMessage({ type: "nope" })).toBeNull();
        expect(parseWebviewMessage("ready")).toBeNull();
        expect(parseWebviewMessage(null)).toBeNull();
    });

    test("arguments over the ceiling are refused", () => {
        const huge = { text: "x".repeat(MAX_ARGUMENT_BYTES + 10) };

        expect(
            parseWebviewMessage({ type: "run", requestId: 1, operation: "x", args: huge }),
        ).toBeNull();
        expect(
            parseWebviewMessage({
                type: "run",
                requestId: 1,
                operation: "x",
                args: { text: "ok" },
            }),
        ).not.toBeNull();
    });

    test("a negative or fractional request id is refused", () => {
        expect(parseWebviewMessage({ type: "useSelection", requestId: -1 })).toBeNull();
        expect(parseWebviewMessage({ type: "useSelection", requestId: 1.5 })).toBeNull();
    });

    test("a saved file is bounded and must be named", () => {
        expect(
            parseWebviewMessage({ type: "saveFile", filename: "a.png", base64: "AAAA" }),
        ).not.toBeNull();
        expect(parseWebviewMessage({ type: "saveFile", filename: "a.png" })).toBeNull();
        expect(
            parseWebviewMessage({ type: "saveFile", filename: "x".repeat(300), base64: "AAAA" }),
        ).toBeNull();
    });

    test("several files are bounded in count and named", () => {
        const file = { filename: "a.png", base64: "AAAA" };

        expect(parseWebviewMessage({ type: "saveFiles", files: [file, file] })).not.toBeNull();
        expect(
            parseWebviewMessage({
                type: "saveFiles",
                files: Array.from({ length: 65 }, () => file),
            }),
        ).toBeNull();
        expect(
            parseWebviewMessage({ type: "saveFiles", files: [{ filename: "a.png" }] }),
        ).toBeNull();
    });

    test("copied text is bounded", () => {
        expect(parseWebviewMessage({ type: "copyText", text: "#ff0000" })).not.toBeNull();
        expect(parseWebviewMessage({ type: "copyText", text: "x".repeat(100_001) })).toBeNull();
    });

    test("host messages are checked as well", () => {
        expect(parseHostMessage({ type: "command", name: "home" })).not.toBeNull();
        expect(parseHostMessage({ type: "command", name: "explode" })).toBeNull();
    });

    test("a file's bytes never cross to the webview", () => {
        const wire = toWire({
            kind: "file",
            filename: "a.wav",
            mime: "audio/wav",
            bytes: new Uint8Array(10),
            summary: "s",
        });

        expect(wire).toEqual({
            kind: "file",
            filename: "a.wav",
            mime: "audio/wav",
            size: 10,
            summary: "s",
        });
    });
});

describe("the workbench model", () => {
    const views = buildToolViews(CATALOGUE, "en");

    test("one view per catalogue tool", () => {
        expect(views).toHaveLength(CATALOGUE.tools.length);
    });

    test("every view survives the protocol", () => {
        const parsed = parseHostMessage({
            type: "init",
            language: "en",
            tools: views,
            categories: categoryList(CATALOGUE, "en"),
            icons: CATALOGUE.icons,
            favourites: [],
            recent: [],
            openToolId: null,
            hasSelection: false,
            cover: null,
            job: false,
            models: false,
        });

        expect(parsed).not.toBeNull();
    });

    test("a local tool has operations and a link-out tool has none", () => {
        for (const view of views) {
            if (view.tier === "opensSite") {
                expect(view.operations, view.id).toEqual([]);
            } else if (view.studio === null) {
                expect(view.operations.length, view.id).toBeGreaterThan(0);
            }
        }
    });

    test("a network operation never runs as you type", () => {
        for (const view of views) {
            for (const operation of view.operations) {
                if (operation.kind === "network") {
                    expect(operation.mode, operation.name).toBe("press");
                }
            }
        }
    });

    test("Bengali names come through", () => {
        const bangla = buildToolViews(CATALOGUE, "bn");

        expect(bangla.some((view, index) => view.name !== views[index]?.name)).toBe(true);
    });

    test("a refusal reaches the webview with its own name", () => {
        const operation = findOperation("toolforge_hash_detect")!;

        return operation.run({ hash: "not-a-hash" }).then((outcome) => {
            const wire = toWire(planOutput(operation.name, outcome));

            expect(wire.kind === "refusal" || wire.kind === "text").toBe(true);
        });
    });
});

describe("the page", () => {
    const input = {
        cspSource: "https://example.invalid",
        nonce: "NONCE",
        scriptUri: "https://example.invalid/webview.js",
        styleUri: "https://example.invalid/webview.css",
        language: "en",
        title: 'A "title" <b>',
    } as const;

    test("the policy allows nothing remote and no inline code", () => {
        const policy = buildContentSecurityPolicy(input);

        expect(policy).toContain("default-src 'none'");
        expect(policy).toContain("script-src 'nonce-NONCE'");
        expect(policy).not.toContain("unsafe-inline");
        expect(policy).not.toContain("unsafe-eval");
        expect(policy).not.toMatch(/https?:\/\/(?!example\.invalid)/);
    });

    test("only a model tab may fetch a model and run WebAssembly, and only from the model's host", () => {
        const strict = buildContentSecurityPolicy(input);
        const models = buildContentSecurityPolicy({ ...input, remote: "models" });

        expect(strict).not.toContain("wasm-unsafe-eval");
        expect(strict).not.toContain("connect-src");
        expect(strict).not.toContain("blob:'");
        expect(models).toContain("script-src 'nonce-NONCE' 'wasm-unsafe-eval' blob:");
        expect(models).toContain("connect-src https://staticimgly.com blob: data:");
        expect(models).toContain("worker-src blob:");
        expect(models).not.toContain("unsafe-inline");
        expect(models).not.toMatch(/ 'unsafe-eval'/);
        // Beyond the editor's own resource origin, the one remote host is the model's publisher.
        const remote = [...models.matchAll(/https?:\/\/[^\s;]+/g)]
            .map((match) => match[0])
            .filter((host) => host !== "https://example.invalid");

        expect(remote).toEqual(["https://staticimgly.com"]);
    });

    test("the one script carries the nonce, and nothing is inline", () => {
        const html = buildWebviewHtml(input);

        expect(html).toContain(
            '<script nonce="NONCE" src="https://example.invalid/webview.js"></script>',
        );
        expect(html.match(/<script/g)).toHaveLength(1);
        expect(html).not.toContain("<style");
        expect(html).not.toMatch(/\son[a-z]+=/);
    });

    test("the title is escaped", () => {
        expect(buildWebviewHtml(input)).toContain("A &quot;title&quot; &lt;b&gt;");
    });

    test("a nonce is 32 characters and differs each time", () => {
        const first = makeNonce();

        expect(first).toMatch(/^[A-Za-z0-9]{32}$/);
        expect(makeNonce()).not.toBe(first);
    });
});

describe("an answer with several parts", () => {
    test("number to words is split into its four results, not one JSON document", async () => {
        const operation = findOperation("toolforge_number_to_words_convert")!;
        const plan = planOutput(operation.name, await operation.run({ number: "45446576657" }));

        expect(plan.kind).toBe("text");

        if (plan.kind === "text") {
            expect(plan.parts.map((part) => part.label)).toEqual([
                "English",
                "Bangla",
                "Numeral",
                "Bangla numeral",
            ]);
            expect(plan.parts[0]?.text).toContain("forty-five billion");
            expect(plan.parts[1]?.text).toContain("পঁয়তাল্লিশ");
            // The whole answer is still there for "copy everything".
            expect(plan.text).toContain("english");
        }
    });

    test("a tool with two named fields shows each, labelled", async () => {
        const operation = findOperation("toolforge_rsa_generate")!;
        const plan = planOutput(operation.name, await operation.run({}));

        expect(plan.kind === "text" && plan.parts.map((part) => part.label)).toEqual([
            "Public key",
            "Private key",
        ]);
    });

    test("a single-field answer is not split", async () => {
        const operation = findOperation("toolforge_base64_convert")!;
        const plan = planOutput(
            operation.name,
            await operation.run({ text: "hi", mode: "encode" }),
        );

        expect(plan.kind === "text" && plan.parts).toEqual([]);
    });

    test("a piece can be named in a deliver message", () => {
        expect(
            parseWebviewMessage({ type: "deliver", requestId: 1, action: "copy", part: 2 }),
        ).not.toBeNull();
        expect(
            parseWebviewMessage({ type: "deliver", requestId: 1, action: "copy", part: -1 }),
        ).toBeNull();
    });
});

describe("the tool header", () => {
    test("names the tool once", () => {
        const source = readFileSync(
            join(import.meta.dir, "..", "webview", "ToolHeader.tsx"),
            "utf8",
        );

        expect(source.match(/<h1>/g)).toHaveLength(1);
        expect(source.match(/tool\.description/g)).toHaveLength(1);
    });
});
