import * as vscode from "vscode";

import { t } from "./l10n";

import { currentLanguage } from "./catalogue";
import { runFileAction, suggestionsFor, type FilePorts } from "./file-actions";
import { FILE_ACTIONS, RESIZE_CHOICES, type FileAction, type FileActionId } from "./core/files";
import type { Workbench } from "./workbench";

export const FILE_COMMAND_PREFIX = "toolforge.file.";

/** The editor's side of the Explorer menu: what a file is, how to read and write it, how to ask. */
function portsFor(workbench: Workbench): FilePorts<vscode.Uri> {
    return {
        nameOf: (file) => file.path.slice(file.path.lastIndexOf("/") + 1),
        sibling: (file, name) => vscode.Uri.joinPath(file, "..", name),
        size: async (file) => (await vscode.workspace.fs.stat(file)).size,
        read: (file) => Promise.resolve(vscode.workspace.fs.readFile(file)),
        write: (file, bytes) => Promise.resolve(vscode.workspace.fs.writeFile(file, bytes)),
        namesBeside: async (file) =>
            new Set(
                (await vscode.workspace.fs.readDirectory(vscode.Uri.joinPath(file, ".."))).map(
                    ([name]) => name,
                ),
            ),
        askResize: async () => {
            const picked = await vscode.window.showQuickPick(
                RESIZE_CHOICES.map((choice) => ({
                    label:
                        choice.kind === "percent"
                            ? `${choice.percent}%`
                            : t("{0} px wide", choice.pixels),
                    description:
                        choice.kind === "percent" ? t("of the original size") : t("height follows"),
                    choice,
                })),
                {
                    title: t("Resize to…"),
                    placeHolder: t(
                        "Pictures already smaller than this are skipped, never enlarged.",
                    ),
                },
            );

            return picked?.choice;
        },
        askPassword: () =>
            Promise.resolve(
                vscode.window.showInputBox({
                    title: t("Protect with a password"),
                    prompt: t(
                        "The PDF will need this password to open. It is not stored or shown again.",
                    ),
                    password: true,
                    validateInput: (value) =>
                        value.length === 0 ? t("Enter a password.") : undefined,
                }),
            ),
        progress: (title, task) =>
            Promise.resolve(
                vscode.window.withProgress(
                    { location: vscode.ProgressLocation.Notification, title, cancellable: false },
                    (progress) => task((message) => progress.report({ message })),
                ),
            ),
        say: async (raw, kind, button) => {
            // Notifications turn `[text](command:…)` into a clickable command, and these messages
            // carry workspace file names. Breaking every `](` keeps a crafted name as plain text.
            const text = raw.replaceAll("](", "] (");
            const buttons = button === undefined ? [] : [button];
            const choice =
                kind === "warn"
                    ? await vscode.window.showWarningMessage(text, ...buttons)
                    : await vscode.window.showInformationMessage(text, ...buttons);

            return choice !== undefined && choice === button;
        },
        reveal: (file) =>
            Promise.resolve(vscode.commands.executeCommand("revealInExplorer", file)).then(
                () => undefined,
            ),
        pictures: () => workbench.openPictureJobs(),
        title: (action: FileAction) => (currentLanguage() === "bn" ? action.bn : action.en),
    };
}

/** The files a menu click means: the whole selection when there is one, else the clicked file. */
export function targetsOf(clicked: unknown, selected: unknown): vscode.Uri[] {
    const list = Array.isArray(selected)
        ? selected.filter((item): item is vscode.Uri => item instanceof vscode.Uri)
        : [];

    if (list.length > 0) {
        return list;
    }

    return clicked instanceof vscode.Uri ? [clicked] : [];
}

/** "Suggest…": the file's actions, the likely ones first with the reason beside them. */
async function suggestFor(workbench: Workbench, files: readonly vscode.Uri[]): Promise<void> {
    const first = files[0];

    if (first === undefined) {
        return;
    }

    const ports = portsFor(workbench);
    const suggestions = await suggestionsFor(ports, first);
    const picked = await vscode.window.showQuickPick(
        suggestions.map((entry) => ({
            label: `${entry.reason === null ? "" : "$(lightbulb) "}${ports.title(entry.action)}`,
            description: entry.reason ?? undefined,
            id: entry.action.id as FileActionId,
        })),
        {
            title: t("ToolForge · {0}", ports.nameOf(first)),
            placeHolder: t("Pick what to make. The original is not changed."),
        },
    );

    if (picked !== undefined) {
        await runFileAction(ports, picked.id, files);
    }
}

export function registerFileCommands(context: vscode.ExtensionContext, workbench: Workbench): void {
    for (const action of FILE_ACTIONS) {
        context.subscriptions.push(
            vscode.commands.registerCommand(
                `${FILE_COMMAND_PREFIX}${action.id}`,
                (clicked: unknown, selected: unknown) =>
                    runFileAction(portsFor(workbench), action.id, targetsOf(clicked, selected)),
            ),
        );
    }

    context.subscriptions.push(
        vscode.commands.registerCommand(
            `${FILE_COMMAND_PREFIX}suggest`,
            (clicked: unknown, selected: unknown) =>
                suggestFor(workbench, targetsOf(clicked, selected)),
        ),
    );
}
