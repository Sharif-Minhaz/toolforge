import * as vscode from "vscode";

import { t } from "./l10n";

import type { DeliverAction } from "./core/messages";
import { uniqueName } from "./core/files";
import { decodeBase64 } from "./core/output";
import type { OutputPlan } from "./core/output";

/** What the text result does, chosen once in settings or asked each time. */
type OutputMode = "ask" | "replace" | "newDocument" | "clipboard";

function configuredMode(): OutputMode {
    const value = vscode.workspace.getConfiguration("toolforge").get<string>("output", "ask");

    return value === "replace" || value === "newDocument" || value === "clipboard" ? value : "ask";
}

export async function deliver(
    plan: OutputPlan,
    editor: vscode.TextEditor | undefined,
): Promise<void> {
    if (plan.kind === "refusal") {
        // The domain's own name for the refusal, never an engine's message.
        void vscode.window.showErrorMessage(t("ToolForge: {0} ({1})", plan.summary, plan.reason));

        return;
    }

    if (plan.kind === "file") {
        await saveFile(plan.filename, plan.bytes);

        return;
    }

    const hasSelection = editor !== undefined && !editor.selection.isEmpty;
    const mode = configuredMode() === "ask" ? await askMode(hasSelection) : configuredMode();

    if (mode === undefined) {
        return;
    }

    if (mode === "replace" && editor !== undefined) {
        await editor.edit((edit) => {
            edit.replace(editor.selection, plan.text);
        });

        return;
    }

    if (mode === "clipboard") {
        await vscode.env.clipboard.writeText(plan.text);
        void vscode.window.setStatusBarMessage(t("ToolForge: copied"), 2500);

        return;
    }

    const document = await vscode.workspace.openTextDocument({
        content: plan.text,
        language: plan.language,
    });

    await vscode.window.showTextDocument(document, { preview: true });
}

type Choice = vscode.QuickPickItem & { readonly mode: OutputMode };

async function askMode(hasSelection: boolean): Promise<OutputMode | undefined> {
    const items: Choice[] = [
        ...(hasSelection ? [{ label: t("Replace selection"), mode: "replace" as const }] : []),
        { label: t("Open in a new document"), mode: "newDocument" },
        { label: t("Copy to clipboard"), mode: "clipboard" },
    ];

    const picked = await vscode.window.showQuickPick(items, {
        placeHolder: t("What should happen to the result?"),
    });

    return picked?.mode;
}

async function saveFile(filename: string, bytes: Uint8Array): Promise<void> {
    const target = await vscode.window.showSaveDialog({
        defaultUri: vscode.Uri.file(filename),
        saveLabel: t("Save"),
    });

    if (target === undefined) {
        return;
    }

    await vscode.workspace.fs.writeFile(target, bytes);
    void vscode.window.showInformationMessage(t("ToolForge: saved {0}", target.fsPath));
}

/**
 * One explicit action on a result already on screen, from the Workbench's
 * buttons. Unlike `deliver`, nothing is asked: the button said what to do.
 */
export async function applyAction(
    action: DeliverAction,
    plan: OutputPlan,
    editor: vscode.TextEditor | undefined,
): Promise<void> {
    if (plan.kind === "refusal") {
        return;
    }

    if (plan.kind === "file") {
        if (action === "save") {
            await saveFile(plan.filename, plan.bytes);
        }

        return;
    }

    switch (action) {
        case "copy":
            await vscode.env.clipboard.writeText(plan.text);
            void vscode.window.setStatusBarMessage(t("ToolForge: copied"), 2500);

            return;
        case "insert":
        case "replace":
            if (editor === undefined) {
                void vscode.window.showWarningMessage(t("ToolForge: open a file to insert into."));

                return;
            }

            await editor.edit((edit) => {
                if (action === "replace" && !editor.selection.isEmpty) {
                    edit.replace(editor.selection, plan.text);
                } else {
                    edit.insert(editor.selection.active, plan.text);
                }
            });

            return;
        case "newDocument": {
            const document = await vscode.workspace.openTextDocument({
                content: plan.text,
                language: plan.language,
            });

            await vscode.window.showTextDocument(document, { preview: true });

            return;
        }
        case "save":
            await saveFile("result.txt", new TextEncoder().encode(plan.text));
    }
}

/** A file the page made itself, handed over as base64 to be written where the reader chooses. */
export async function saveBase64(filename: string, base64: string): Promise<void> {
    await saveFile(filename, decodeBase64(base64));
}

/**
 * Files made together, written into one folder the reader picks. Names are the
 * page's own, so each is reduced to its last path segment first — a name with a
 * separator in it must not be able to write outside the chosen folder.
 */
export async function saveManyBase64(
    files: readonly { readonly filename: string; readonly base64: string }[],
): Promise<void> {
    if (files.length === 0) {
        return;
    }

    if (files.length === 1) {
        await saveBase64(files[0].filename, files[0].base64);

        return;
    }

    const folders = await vscode.window.showOpenDialog({
        canSelectFiles: false,
        canSelectFolders: true,
        canSelectMany: false,
        openLabel: t("Save here"),
    });

    const folder = folders?.[0];

    if (folder === undefined) {
        return;
    }

    // Never over a file already there, nor over another file of the same batch: a name
    // in use gets the same `-2` the file actions give it.
    const taken = new Set(
        (await vscode.workspace.fs.readDirectory(folder)).map(([entry]) => entry),
    );

    for (const file of files) {
        const base = file.filename.split(/[\\/]/).pop() ?? "file";

        if (base === "" || base === "." || base === "..") {
            continue;
        }

        const name = uniqueName(base, taken);

        taken.add(name);
        await vscode.workspace.fs.writeFile(
            vscode.Uri.joinPath(folder, name),
            decodeBase64(file.base64),
        );
    }

    void vscode.window.showInformationMessage(t("ToolForge: saved {0} files.", files.length));
}
