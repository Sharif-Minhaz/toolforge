import * as vscode from "vscode";

import { t } from "./l10n";
import { CATALOGUE, currentLanguage } from "./catalogue";
import {
    parseWebviewMessage,
    toWire,
    type HostMessage,
    type ToolView,
    type WebviewMessage,
} from "./core/messages";
import { planOutput, type OutputPlan } from "./core/output";
import type { HostedAction, HostedOutcome, HostedService } from "./core/hosted";
import type { LinkAction, LinkOutcome } from "./core/links";
import type { IpAnswer } from "./core/online";
import type { NetworkOutcome } from "./core/remote";
import { findOperation } from "./core/registry";
import { checkedServerUrl } from "./core/server-url";
import { isStudioKind, remoteAccessOf, remotePageMayAsk, type RemoteAccess } from "./core/studios";
import { buildWebviewHtml, makeNonce } from "./core/webview-html";
import { buildToolViews, categoryList } from "./core/workbench-model";
import { FullScreen } from "./fullscreen";
import { applyAction, saveBase64, saveManyBase64 } from "./output";
import { protectFromPage } from "./pdf";
import { PictureJobs } from "./picture-jobs";
import type { Store } from "./store";

export const WORKBENCH_VIEW_ID = "toolforge.workbench";

const MAX_KEPT_PLANS = 20;

/** What reaches ToolForge's server. Injected, so the Workbench is tested without a network. */
export type RemoteServices = {
    /** Runs a networked tool: signs in if needed, calls the server, names how it ended. */
    readonly network: (operation: string, args: Record<string, unknown>) => Promise<NetworkOutcome>;
    /** Asks the server which address this editor reaches it from. No sign-in. */
    readonly lookupIp: () => Promise<IpAnswer>;
    /** The URL shortener: sign-in, the edit tokens, the call. */
    readonly links: (action: LinkAction) => Promise<LinkOutcome>;
    /** The hosted JSON and GraphQL servers: sign-in, the server's secrets, the call. */
    readonly hosted: (service: HostedService, action: HostedAction) => Promise<HostedOutcome>;
};

const OFFLINE_REMOTE: RemoteServices = {
    network: async () => ({
        kind: "refusal",
        reason: "signed_out",
        summary: t("Network tools are not available here."),
    }),
    lookupIp: async () => ({
        ok: false,
        reason: "no_connection",
        summary: t("Could not reach ToolForge."),
    }),
    links: async () => ({
        ok: false,
        reason: "signed_out",
        summary: t("The shortener is not available here."),
    }),
    hosted: async () => ({
        ok: false,
        reason: "signed_out",
        summary: t("Hosted servers are not available here."),
    }),
};

/**
 * Hosts the Workbench in the sidebar and, on request, in an editor tab. Both are
 * the same page talking to the same host through the same messages.
 *
 * Tools never run in the webview. It sends `run`, this runs the tool in the
 * extension host and posts the outcome back, so there is one execution path and
 * the webview holds nothing but what it is shown.
 */
export class Workbench {
    private readonly webviews = new Set<vscode.Webview>();
    /** Per page: two pages count their requests from the same start, so one list would cross them. */
    private readonly plans = new WeakMap<vscode.Webview, Map<number, OutputPlan>>();
    private editor: vscode.TextEditor | undefined = vscode.window.activeTextEditor;
    private pendingToolId: string | null = null;
    /** Pages opened only to cover the screen, with the colour they were asked to add. */
    private readonly covers = new Map<
        vscode.Webview,
        { readonly panel: vscode.WebviewPanel; readonly custom: string }
    >();
    private readonly fullScreen = new FullScreen();
    /** Tabs allowed to reach a remote host, and which; everything else is served the strict policy. */
    private readonly remotePages = new Map<vscode.Webview, RemoteAccess>();
    /** Pages opened to do picture work for the Explorer menu, each with the batch it is serving. */
    private readonly jobPages = new Map<vscode.Webview, PictureJobs>();
    private tools: readonly ToolView[] = [];
    private readonly remote: RemoteServices;

    constructor(
        private readonly extensionUri: vscode.Uri,
        private readonly store: Store,
        remote: Partial<RemoteServices> = {},
    ) {
        this.remote = { ...OFFLINE_REMOTE, ...remote };
        this.refreshTools();
    }

    /** Remembers the last real text editor, because focusing a webview un-focuses the editor. */
    trackEditors(): vscode.Disposable {
        return vscode.window.onDidChangeActiveTextEditor((editor) => {
            if (editor !== undefined) {
                this.editor = editor;
            }
        });
    }

    private signedIn = false;

    private refreshTools(): void {
        // Once signed in, a tool that needed it is simply online: there is nothing left to ask for.
        this.tools = buildToolViews(CATALOGUE, currentLanguage()).map((tool) =>
            this.signedIn && tool.tier === "signIn" ? { ...tool, tier: "online" } : tool,
        );
    }

    /** Tells every page whether a sign-in exists, so a tool's tag says "online" instead of "sign-in". */
    setSignedIn(signedIn: boolean): void {
        if (signedIn === this.signedIn) {
            return;
        }

        this.signedIn = signedIn;
        this.refreshTools();

        for (const webview of this.webviews) {
            this.post(webview, { type: "tools", tools: [...this.tools] });
        }
    }

    resolveView(view: vscode.WebviewView): void {
        this.attach(view.webview, t("ToolForge"));
        view.onDidDispose(() => this.webviews.delete(view.webview));
    }

    openPanel(toolId: string | null, remote: RemoteAccess | null = null): void {
        const panel = vscode.window.createWebviewPanel(
            "toolforge.workbenchPanel",
            "ToolForge",
            vscode.ViewColumn.Active,
            {
                enableScripts: true,
                retainContextWhenHidden: true,
                localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, "dist")],
            },
        );

        panel.iconPath = {
            light: vscode.Uri.joinPath(this.extensionUri, "media", "panel-light.svg"),
            dark: vscode.Uri.joinPath(this.extensionUri, "media", "panel-dark.svg"),
        };
        this.pendingToolId = toolId;

        if (remote !== null) {
            this.remotePages.set(panel.webview, remote);
        }

        this.attach(panel.webview, "ToolForge", remote);
        panel.onDidDispose(() => {
            this.webviews.delete(panel.webview);
            this.remotePages.delete(panel.webview);
        });
    }

    /**
     * The screen test: a page that is nothing but a coloured cover, in an editor tab
     * taken full screen. It cannot live in the sidebar, which Zen Mode hides.
     */
    async openCover(custom: string): Promise<void> {
        const panel = vscode.window.createWebviewPanel(
            "toolforge.cover",
            t("ToolForge screen test"),
            vscode.ViewColumn.Active,
            {
                enableScripts: true,
                localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, "dist")],
            },
        );

        this.covers.set(panel.webview, { panel, custom });
        this.attach(panel.webview, "ToolForge");
        // Not a Workbench: tool requests and list updates are not for it.
        this.webviews.delete(panel.webview);
        panel.onDidDispose(() => {
            this.covers.delete(panel.webview);
            this.webviews.delete(panel.webview);
            void this.fullScreen.leave();
        });

        await this.fullScreen.enter();
    }

    /**
     * A tab that does picture work and shows its progress. `close` ends it; the
     * reader closing it first cancels whatever is still waiting.
     */
    openPictureJobs(): { readonly jobs: PictureJobs; readonly close: () => void } {
        const panel = vscode.window.createWebviewPanel(
            "toolforge.jobs",
            t("ToolForge is working"),
            { viewColumn: vscode.ViewColumn.Active, preserveFocus: true },
            {
                enableScripts: true,
                localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, "dist")],
            },
        );
        const jobs = new PictureJobs((message) => this.post(panel.webview, message));

        this.jobPages.set(panel.webview, jobs);
        this.attach(panel.webview, "ToolForge");
        this.webviews.delete(panel.webview);
        panel.onDidDispose(() => {
            this.jobPages.delete(panel.webview);
            jobs.cancel();
        });

        return { jobs, close: () => panel.dispose() };
    }

    private closeCover(webview: vscode.Webview): void {
        this.covers.get(webview)?.panel.dispose();
    }

    /** Opens a tool in whichever Workbench is showing, and brings the sidebar forward. */
    async showTool(toolId: string): Promise<void> {
        await this.store.markOpened(toolId);
        this.pendingToolId = toolId;

        // Never a remote tab: it keeps its own tool (see `remotePageMayAsk`).
        const targets = [...this.webviews].filter((webview) => !this.remotePages.has(webview));

        if (targets.length === 0) {
            await vscode.commands.executeCommand(`${WORKBENCH_VIEW_ID}.focus`);

            return;
        }

        for (const webview of targets) {
            this.post(webview, { type: "openTool", toolId });
        }

        this.pendingToolId = null;
        await vscode.commands.executeCommand(`${WORKBENCH_VIEW_ID}.focus`);
    }

    command(name: "home" | "clear"): void {
        this.broadcast({ type: "command", name });
    }

    sendLists(): void {
        this.broadcast({
            type: "lists",
            favourites: [...this.store.favourites()],
            recent: [...this.store.recent()],
        });
    }

    private attach(
        webview: vscode.Webview,
        title: string,
        remote: RemoteAccess | null = null,
    ): void {
        webview.options = {
            enableScripts: true,
            localResourceRoots: [vscode.Uri.joinPath(this.extensionUri, "dist")],
        };

        const nonce = makeNonce();

        webview.html = buildWebviewHtml({
            cspSource: webview.cspSource,
            nonce,
            scriptUri: webview
                .asWebviewUri(vscode.Uri.joinPath(this.extensionUri, "dist", "webview.js"))
                .toString(),
            styleUri: webview
                .asWebviewUri(vscode.Uri.joinPath(this.extensionUri, "dist", "webview.css"))
                .toString(),
            language: currentLanguage(),
            title,
            remote,
        });

        this.webviews.add(webview);
        webview.onDidReceiveMessage((raw: unknown) => {
            const message = parseWebviewMessage(raw);

            // A model or speed tab runs a third party's script, so it is answered only for what
            // its own tool needs, never for the sign-in, the clipboard or the network tools.
            if (
                message !== null &&
                (!this.remotePages.has(webview) || remotePageMayAsk(message.type))
            ) {
                void this.handle(webview, message);
            }
        });
    }

    private post(webview: vscode.Webview, message: HostMessage): void {
        void webview.postMessage(message);
    }

    private broadcast(message: HostMessage): void {
        for (const webview of this.webviews) {
            this.post(webview, message);
        }
    }

    private selectionText(): string | null {
        const editor = this.editor;

        if (editor === undefined || editor.selection.isEmpty) {
            return null;
        }

        return editor.document.getText(editor.selection);
    }

    private async handle(webview: vscode.Webview, message: WebviewMessage): Promise<void> {
        switch (message.type) {
            case "ready": {
                const openToolId = this.pendingToolId;

                this.pendingToolId = null;
                this.post(webview, {
                    type: "init",
                    language: currentLanguage(),
                    tools: [...this.tools],
                    categories: [...categoryList(CATALOGUE, currentLanguage())],
                    icons: { ...CATALOGUE.icons },
                    favourites: [...this.store.favourites()],
                    recent: [...this.store.recent()],
                    openToolId,
                    hasSelection: this.selectionText() !== null,
                    cover: this.covers.get(webview) ?? null,
                    job: this.jobPages.has(webview),
                    models: this.remotePages.has(webview),
                });

                return;
            }
            case "run":
                await this.run(webview, message.requestId, message.operation, message.args);

                return;
            case "useSelection":
                this.post(webview, {
                    type: "selection",
                    requestId: message.requestId,
                    text: this.selectionText(),
                });

                return;
            case "deliver": {
                const plan = this.plansOf(webview).get(message.requestId);

                if (plan !== undefined) {
                    await applyAction(message.action, narrow(plan, message.part), this.editor);
                }

                return;
            }
            case "protectPdf": {
                const plan = await protectFromPage(message);

                this.remember(webview, message.requestId, plan);
                this.post(webview, {
                    type: "outcome",
                    requestId: message.requestId,
                    result: toWire(plan),
                });

                return;
            }
            case "saveFile":
                await saveBase64(message.filename, message.base64);

                return;
            case "saveFiles":
                await saveManyBase64(message.files);

                return;
            case "copyText":
                await vscode.env.clipboard.writeText(message.text);
                void vscode.window.setStatusBarMessage(t("ToolForge: copied"), 2500);

                return;
            case "favourite":
                await this.store.setFavourite(message.toolId, message.on);
                this.sendLists();

                return;
            case "opened":
                await this.store.markOpened(message.toolId);
                this.sendLists();

                return;
            case "openSite":
                await openSite(message.toolId);

                return;
            case "openInEditor":
                this.openPanel(message.toolId);

                return;
            case "openRemoteTab": {
                // The host decides what the tab may reach from the tool, never from the page.
                const studio = CATALOGUE.tools.find((tool) => tool.id === message.toolId)?.studio;
                const remote =
                    studio !== undefined && isStudioKind(studio) ? remoteAccessOf(studio) : null;

                if (remote !== null) {
                    this.openPanel(message.toolId, remote);
                }

                return;
            }
            case "hosted": {
                const outcome = await this.remote.hosted(message.service, message.action);

                this.post(webview, {
                    type: "hostedResult",
                    requestId: message.requestId,
                    outcome: outcome.ok
                        ? {
                              ok: true,
                              servers: [...outcome.servers],
                              recoveryKey: outcome.recoveryKey,
                              accessToken: outcome.accessToken,
                          }
                        : outcome,
                });

                return;
            }
            case "links": {
                const outcome = await this.remote.links(message.action);

                this.post(webview, {
                    type: "linksResult",
                    requestId: message.requestId,
                    outcome: outcome.ok
                        ? { ok: true, created: outcome.created, links: [...outcome.links] }
                        : outcome,
                });

                return;
            }
            case "openUrl": {
                // Only a web address with no credentials in it; the page never opens anything else.
                const target = webAddress(message.url);

                if (target !== null) {
                    await vscode.env.openExternal(target);
                }

                return;
            }
            case "lookupIp": {
                const answer = await this.remote.lookupIp();

                this.post(webview, {
                    type: "ipResult",
                    requestId: message.requestId,
                    answer: answer.ok ? { ok: true, rows: [...answer.rows] } : answer,
                });

                return;
            }
            case "openCover":
                await this.openCover(message.custom);

                return;
            case "closeCover":
                this.closeCover(webview);

                return;
            case "jobReady":
            case "jobDone":
            case "jobFailed":
                this.jobPages.get(webview)?.receive(message);

                return;
        }
    }

    private plansOf(webview: vscode.Webview): Map<number, OutputPlan> {
        let plans = this.plans.get(webview);

        if (plans === undefined) {
            plans = new Map();
            this.plans.set(webview, plans);
        }

        return plans;
    }

    /** Keeps the most recent results, so a button on one still works and memory stays bounded. */
    private remember(webview: vscode.Webview, requestId: number, plan: OutputPlan): void {
        const plans = this.plansOf(webview);

        plans.set(requestId, plan);

        if (plans.size > MAX_KEPT_PLANS) {
            const oldest = plans.keys().next();

            if (oldest.done !== true) {
                plans.delete(oldest.value);
            }
        }
    }

    private async run(
        webview: vscode.Webview,
        requestId: number,
        operationName: string,
        args: Record<string, unknown>,
    ): Promise<void> {
        const operation = findOperation(operationName);

        if (operation === undefined) {
            this.post(webview, {
                type: "outcome",
                requestId,
                result: {
                    kind: "refusal",
                    reason: "unknown_operation",
                    summary: t("That tool is not available."),
                },
            });

            return;
        }

        if (operation.kind === "network") {
            const answer = await this.remote.network(operation.name, args);
            const plan: OutputPlan =
                answer.kind === "outcome"
                    ? planOutput(operation.name, answer.outcome)
                    : { kind: "refusal", reason: answer.reason, summary: answer.summary };

            this.remember(webview, requestId, plan);
            this.post(webview, { type: "outcome", requestId, result: toWire(plan) });

            return;
        }

        const outcome = await operation.run(args);
        const plan = planOutput(operation.name, outcome);

        this.remember(webview, requestId, plan);

        this.post(webview, { type: "outcome", requestId, result: toWire(plan) });
    }
}

function webAddress(raw: string): vscode.Uri | null {
    let url: URL;

    try {
        url = new URL(raw);
    } catch {
        return null;
    }

    if (
        (url.protocol !== "https:" && url.protocol !== "http:") ||
        url.username !== "" ||
        url.password !== ""
    ) {
        return null;
    }

    return vscode.Uri.parse(url.toString(), true);
}

export async function openSite(toolId: string): Promise<void> {
    const tool = CATALOGUE.tools.find((candidate) => candidate.id === toolId);

    if (tool === undefined) {
        return;
    }

    const base = serverUrl().replace(/\/+$/, "");

    await vscode.env.openExternal(vscode.Uri.parse(`${base}${tool.href}`));
}

/** The configured server, checked: see `core/server-url.ts`. */
export function serverUrl(): string {
    return checkedServerUrl(
        vscode.workspace.getConfiguration("toolforge").get<string>("serverUrl"),
    );
}

/** The one piece of a multi-part answer a button belongs to; the whole plan when none is named. */
function narrow(plan: OutputPlan, part: number | undefined): OutputPlan {
    if (plan.kind !== "text" || part === undefined) {
        return plan;
    }

    const piece = plan.parts[part];

    return piece === undefined ? plan : { ...plan, text: piece.text, parts: [] };
}
