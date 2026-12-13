import { afterAll, beforeAll, describe, expect, mock, test } from "bun:test";

import { parseHostMessage, type HostMessage, type WebviewMessage } from "../src/core/messages";

/**
 * The extension host against a stand-in for `vscode`: activation, and the whole
 * conversation a Workbench has with it. Nothing here proves how it looks, only
 * that every message the page will send is answered and every answer is one the
 * page will accept.
 */

const registered = new Map<string, (...args: unknown[]) => unknown>();
const clipboard: string[] = [];
const opened: string[] = [];
const memory = new Map<string, unknown>();
const networkCalls: { operation: string; args: Record<string, unknown> }[] = [];

class Emitter<T> {
    private readonly listeners = new Set<(value: T) => void>();
    readonly event = (listener: (value: T) => void) => {
        this.listeners.add(listener);

        return { dispose: () => this.listeners.delete(listener) };
    };
    fire(value: T): void {
        for (const listener of this.listeners) {
            listener(value);
        }
    }
    dispose(): void {}
}

const uri = (path: string) => ({ path, fsPath: path, toString: () => path });

mock.module("vscode", () => ({
    EventEmitter: Emitter,
    ThemeIcon: class {
        constructor(readonly id: string) {}
    },
    TreeItem: class {
        constructor(
            readonly label: string,
            readonly collapsibleState?: number,
        ) {}
    },
    TreeItemCollapsibleState: { None: 0, Collapsed: 1, Expanded: 2 },
    ProgressLocation: { Window: 10 },
    ViewColumn: { Active: -1 },
    Uri: {
        file: uri,
        parse: uri,
        joinPath: (base: { path: string }, ...parts: string[]) =>
            uri([base.path, ...parts].join("/")),
    },
    l10n: {
        t: (message: string, ...args: unknown[]) =>
            message.replace(/\{(\d+)\}/g, (_whole, index: string) => String(args[Number(index)])),
    },
    commands: {
        registerCommand: (id: string, handler: (...args: unknown[]) => unknown) => {
            registered.set(id, handler);

            return { dispose: () => registered.delete(id) };
        },
        executeCommand: async () => undefined,
    },
    authentication: {
        onDidChangeSessions: () => ({ dispose: () => undefined }),
        getSession: async () => undefined,
    },
    env: {
        language: "en",
        clipboard: { writeText: async (text: string) => void clipboard.push(text) },
        openExternal: async (target: { path: string }) => void opened.push(target.path),
    },
    workspace: {
        getConfiguration: () => ({ get: (_key: string, fallback: unknown) => fallback }),
        openTextDocument: async () => ({}),
        fs: { writeFile: async () => undefined },
    },
    window: {
        activeTextEditor: undefined,
        onDidChangeActiveTextEditor: () => ({ dispose() {} }),
        registerWebviewViewProvider: () => ({ dispose() {} }),
        registerTreeDataProvider: () => ({ dispose() {} }),
        createWebviewPanel: () => ({ webview: {}, onDidDispose: () => ({ dispose() {} }) }),
        setStatusBarMessage: () => ({ dispose() {} }),
        showWarningMessage: async () => undefined,
        showErrorMessage: async () => undefined,
        showInformationMessage: async () => undefined,
        showQuickPick: async () => undefined,
        showInputBox: async () => undefined,
        showSaveDialog: async () => undefined,
        showTextDocument: async () => undefined,
        withProgress: async (_options: unknown, task: () => Promise<unknown>) => task(),
    },
}));

type FakeWebview = {
    html: string;
    options: unknown;
    cspSource: string;
    posted: unknown[];
    deliver: (message: unknown) => void;
    asWebviewUri: (target: { path: string }) => { toString(): string };
    postMessage: (message: unknown) => Promise<boolean>;
    onDidReceiveMessage: (listener: (message: unknown) => void) => { dispose(): void };
};

function fakeWebview(): FakeWebview {
    let listener: (message: unknown) => void = () => undefined;
    const webview: FakeWebview = {
        html: "",
        options: undefined,
        cspSource: "vscode-resource:",
        posted: [],
        deliver: (message) => listener(message),
        asWebviewUri: (target) => ({ toString: () => `vscode-resource:${target.path}` }),
        postMessage: async (message) => {
            webview.posted.push(message);

            return true;
        },
        onDidReceiveMessage: (next) => {
            listener = next;

            return { dispose() {} };
        },
    };

    return webview;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

const memento = {
    get: (key: string, fallback: unknown) => (memory.has(key) ? memory.get(key) : fallback),
    update: async (key: string, value: unknown) => void memory.set(key, value),
    keys: () => [...memory.keys()],
};

let webview: FakeWebview;

function messages(): HostMessage[] {
    return webview.posted.flatMap((raw) => parseHostMessage(raw) ?? []);
}

beforeAll(async () => {
    const { Workbench } = await import("../src/workbench");
    const { Store } = await import("../src/store");
    const bench = new Workbench(uri("/ext") as never, new Store(memento as never), {
        network: async (operation, args) => {
            networkCalls.push({ operation, args });

            return { kind: "refusal", reason: "signed_out", summary: "Sign in with GitHub." };
        },
    });

    webview = fakeWebview();
    bench.resolveView({ webview, onDidDispose: () => ({ dispose() {} }) } as never);
});

const send = async (message: WebviewMessage) => {
    webview.deliver(message);
    await settle();
};

describe("activation", () => {
    // Activation points the process-wide PDF font directory at the fake `/ext`; put it back
    // so a later file's conversion (`mcp/tests/protocol.test.ts`) reads the repository's fonts.
    afterAll(async () => {
        const { setPdfFontDirectory } = await import("@/modules/mcp/tools/pdf-converter");

        setPdfFontDirectory(null);
    });

    test("registers a command per local tool and the Workbench commands", async () => {
        const { activate } = await import("../src/extension");

        activate({
            extensionUri: uri("/ext"),
            globalState: memento,
            secrets: {
                get: async () => undefined,
                store: async () => undefined,
                delete: async () => undefined,
            },
            subscriptions: [],
        } as never);

        for (const id of [
            "toolforge.openWorkbench",
            "toolforge.openInEditorArea",
            "toolforge.workbench.home",
            "toolforge.workbench.clear",
            "toolforge.openTool",
            "toolforge.favourite",
            "toolforge.unfavourite",
            "toolforge.openOnWebsite",
            "toolforge.run.base64_convert",
        ]) {
            expect(registered.has(id), id).toBe(true);
        }
    });

    test("every registered command is declared in the manifest, and the reverse", async () => {
        const { buildManifest } = await import("../build/manifest");
        const declared = new Set(
            buildManifest().contributes.commands.map((command) => command.command),
        );

        expect([...registered.keys()].filter((id) => !declared.has(id))).toEqual([]);
        expect([...declared].filter((id) => !registered.has(id))).toEqual([]);
    });
});

describe("a Workbench conversation", () => {
    test("the page is served with a nonce policy and its own script", () => {
        expect(webview.html).toContain("Content-Security-Policy");
        expect(webview.html).toContain("vscode-resource:/ext/dist/webview.js");
        expect(webview.html).toContain("vscode-resource:/ext/dist/webview.css");
    });

    test("ready is answered with an init the page accepts", async () => {
        await send({ type: "ready" });

        const init = messages().find((message) => message.type === "init");

        expect(init?.type).toBe("init");

        if (init?.type === "init") {
            expect(init.tools.length).toBeGreaterThan(50);
        }
    });

    test("a tool runs, and the answer comes back to the same request", async () => {
        await send({
            type: "run",
            requestId: 7,
            operation: "toolforge_base64_convert",
            args: { text: "hi", mode: "encode" },
        });

        const outcome = messages().find(
            (message) => message.type === "outcome" && message.requestId === 7,
        );

        expect(outcome?.type === "outcome" && outcome.result.kind).toBe("text");
    });

    test("a refusal comes back by name, not as a crash", async () => {
        await send({
            type: "run",
            requestId: 8,
            operation: "toolforge_jwt_decode",
            args: { token: "nonsense" },
        });

        const outcome = messages().find(
            (message) => message.type === "outcome" && message.requestId === 8,
        );

        expect(outcome?.type).toBe("outcome");
    });

    test("an unknown operation is refused by name", async () => {
        await send({ type: "run", requestId: 9, operation: "toolforge_nothing", args: {} });

        const outcome = messages().find(
            (message) => message.type === "outcome" && message.requestId === 9,
        );

        expect(outcome?.type === "outcome" && outcome.result).toMatchObject({
            kind: "refusal",
            reason: "unknown_operation",
        });
    });

    test("a network tool goes through the network runner, and a refusal comes back by name", async () => {
        await send({
            type: "run",
            requestId: 10,
            operation: "toolforge_domain_inspector_inspect",
            args: { domain: "example.com" },
        });

        const outcome = messages().find(
            (message) => message.type === "outcome" && message.requestId === 10,
        );

        expect(outcome?.type === "outcome" && outcome.result).toMatchObject({
            kind: "refusal",
            reason: "signed_out",
        });
        expect(networkCalls).toEqual([
            { operation: "toolforge_domain_inspector_inspect", args: { domain: "example.com" } },
        ]);
    });

    test("copy sends the stored result to the clipboard", async () => {
        await send({ type: "deliver", requestId: 7, action: "copy" });

        expect(clipboard.at(-1)).toBe("aGk=");
    });

    test("a deliver for a result that was never made does nothing", async () => {
        const before = clipboard.length;

        await send({ type: "deliver", requestId: 999, action: "copy" });

        expect(clipboard).toHaveLength(before);
    });

    test("a favourite is saved and the lists are sent back", async () => {
        await send({ type: "favourite", toolId: "base64", on: true });

        const lists = messages()
            .filter((message) => message.type === "lists")
            .at(-1);

        expect(lists?.type === "lists" && lists.favourites).toContain("base64");
    });

    test("opening a link-out tool goes to the site", async () => {
        await send({ type: "openSite", toolId: "base64" });

        expect(opened.at(-1)).toContain("https://toolforge.minhaz.bond/");
    });

    test("a studio tool reaches the page with its pipeline named", async () => {
        const init = messages().find((message) => message.type === "init");

        expect(
            init?.type === "init" &&
                init.tools.find((tool) => tool.id === "image-compressor")?.studio,
        ).toBe("compress");
        expect(init?.type === "init" && Object.keys(init.icons).length).toBeGreaterThan(20);
    });

    test("a malformed message is ignored, not thrown", async () => {
        const before = webview.posted.length;

        await send({ type: "run" } as never);
        await send("garbage" as never);

        expect(webview.posted).toHaveLength(before);
    });
});
