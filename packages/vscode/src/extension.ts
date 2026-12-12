import { setPdfFontDirectory } from "@/modules/mcp/tools/pdf-converter";
import { GithubSignIn } from "./auth";
import { runHosted } from "./core/hosted";
import { runLinks } from "./core/links";
import { lookupMyIp } from "./core/online";
import { runNetworkTool } from "./core/remote";
import { registerFileCommands } from "./files";
import { hostedSecretStore } from "./hosted-store";
import { linkTokenStore } from "./links-store";
import { join } from "node:path";
import * as vscode from "vscode";

import { CATALOGUE } from "./catalogue";
import { runCommandId } from "./core/commands";
import { LOCAL_OPERATIONS } from "./core/registry";
import { runFromPalette } from "./palette";
import { Store } from "./store";
import { ToolsTree } from "./tree";
import { openSite, Workbench, WORKBENCH_VIEW_ID } from "./workbench";

/** A tree node or a bare id, whichever a command was invoked with. */
function toolIdOf(argument: unknown): string | null {
    if (typeof argument === "string") {
        return argument;
    }

    if (typeof argument === "object" && argument !== null && "tool" in argument) {
        const tool = (argument as { tool?: { id?: unknown } }).tool;

        return typeof tool?.id === "string" ? tool.id : null;
    }

    return null;
}

function serverUrl(): string {
    return vscode.workspace
        .getConfiguration("toolforge")
        .get<string>("serverUrl", "https://toolforge.minhaz.bond");
}

function callFetch(url: string, init: RequestInit): Promise<Response> {
    return fetch(url, init);
}

/**
 * Registers the views and one command per local tool.
 *
 * Nothing here touches the network and nothing runs at start-up beyond reading
 * the saved favourites: the tools run in this process.
 */
export function activate(context: vscode.ExtensionContext): void {
    // The PDF converter's Bengali and monospace packs ship inside the extension.
    setPdfFontDirectory(join(context.extensionUri.fsPath, "dist", "fonts"));

    const store = new Store(context.globalState);
    const signIn = new GithubSignIn(context.secrets);
    const secrets = hostedSecretStore(context.secrets);
    const linkTokens = linkTokenStore(context.secrets);
    const tree = new ToolsTree(context.extensionUri, () => store.favourites());
    /** Reads whether a sign-in exists, silently, and tells the tree and the pages. */
    const refreshAuth = async (): Promise<void> => {
        const signedIn = await signIn.isSignedIn();

        workbench.setSignedIn(signedIn);
        tree.setSignedIn(signedIn);
    };
    // A call may have just signed in (or been told its token was bad), so look again after each.
    const afterwards = async <T>(call: Promise<T>): Promise<T> => {
        try {
            return await call;
        } finally {
            void refreshAuth();
        }
    };
    const workbench: Workbench = new Workbench(context.extensionUri, store, {
        network: (operation, args) =>
            afterwards(
                runNetworkTool({ signIn, baseUrl: serverUrl, fetch: callFetch }, operation, args),
            ),
        lookupIp: () => lookupMyIp({ baseUrl: serverUrl(), fetch: callFetch }),
        links: (action) =>
            afterwards(
                runLinks(
                    { signIn, baseUrl: serverUrl, fetch: callFetch, tokens: linkTokens },
                    action,
                ),
            ),
        hosted: (service, action) =>
            afterwards(
                runHosted(
                    { signIn, baseUrl: serverUrl, fetch: callFetch, secrets },
                    service,
                    action,
                ),
            ),
    });

    void refreshAuth();

    context.subscriptions.push(
        workbench.trackEditors(),
        vscode.window.registerWebviewViewProvider(
            WORKBENCH_VIEW_ID,
            {
                resolveWebviewView: (view) => workbench.resolveView(view),
            },
            { webviewOptions: { retainContextWhenHidden: true } },
        ),
        vscode.window.registerTreeDataProvider("toolforge.tools", tree),
        store.onDidChange(() => tree.refresh()),
        vscode.authentication.onDidChangeSessions((event) => {
            if (event.provider.id === "github") {
                void refreshAuth();
            }
        }),
    );

    for (const operation of LOCAL_OPERATIONS) {
        context.subscriptions.push(
            vscode.commands.registerCommand(runCommandId(operation), () =>
                runFromPalette(operation),
            ),
        );
    }

    const register = (id: string, handler: (...args: unknown[]) => unknown): void => {
        context.subscriptions.push(vscode.commands.registerCommand(id, handler));
    };

    registerFileCommands(context, workbench);

    register("toolforge.openWorkbench", () =>
        vscode.commands.executeCommand(`${WORKBENCH_VIEW_ID}.focus`),
    );
    register("toolforge.openInEditorArea", () => workbench.openPanel(null));
    register("toolforge.workbench.home", () => workbench.command("home"));
    register("toolforge.workbench.clear", () => workbench.command("clear"));

    register("toolforge.openTool", async (argument) => {
        const id = toolIdOf(argument);
        const tool = CATALOGUE.tools.find((candidate) => candidate.id === id);

        if (tool === undefined) {
            return;
        }

        // A tool the browser does the work for opens its page; anything else opens here.
        if (tool.tier === "opensSite") {
            await openSite(tool.id);

            return;
        }

        await workbench.showTool(tool.id);
    });

    register("toolforge.favourite", async (argument) => {
        const id = toolIdOf(argument);

        if (id !== null) {
            await store.setFavourite(id, true);
            workbench.sendLists();
        }
    });

    register("toolforge.unfavourite", async (argument) => {
        const id = toolIdOf(argument);

        if (id !== null) {
            await store.setFavourite(id, false);
            workbench.sendLists();
        }
    });

    register("toolforge.openOnWebsite", async (argument) => {
        const id = toolIdOf(argument);

        if (id !== null) {
            await openSite(id);
        }
    });
}

export function deactivate(): void {}
