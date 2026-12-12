import * as vscode from "vscode";

import { t } from "./l10n";

import { missingRequired, optionalControls, parseAnswer } from "./core/arguments";
import { buildControls, primaryTextKey, type Control } from "./core/controls";
import { planOutput } from "./core/output";
import type { ExtensionOperation } from "./core/registry";
import { deliver } from "./output";

/**
 * The command-palette flow for one tool: the selection fills the primary field,
 * the rest is asked for, and the answer is delivered the way settings say.
 *
 * Tools run in this process — a local tool's input never leaves the machine —
 * and a refusal is shown with the domain's own name for it.
 */

export async function runFromPalette(operation: ExtensionOperation): Promise<void> {
    const controls = buildControls(operation.schema);
    const editor = vscode.window.activeTextEditor;
    const args: Record<string, unknown> = {};

    const primary = primaryTextKey(controls);

    if (primary !== null && editor !== undefined) {
        const text = editor.selection.isEmpty
            ? editor.document.getText()
            : editor.document.getText(editor.selection);

        if (text.length > 0) {
            args[primary] = text;
        }
    }

    for (const control of missingRequired(controls, args)) {
        const answer = await ask(control, operation.title);

        if (answer === undefined) {
            return;
        }

        args[control.key] = answer;
    }

    const optional = optionalControls(controls);

    if (optional.length > 0 && (await wantsOptions(operation.title))) {
        for (const control of optional) {
            const answer = await ask(control, operation.title);

            if (answer === undefined) {
                return;
            }

            args[control.key] = answer;
        }
    }

    const outcome = await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Window, title: t("ToolForge: {0}", operation.title) },
        () => operation.run(args),
    );

    await deliver(planOutput(operation.name, outcome), editor);
}

async function wantsOptions(title: string): Promise<boolean> {
    const picked = await vscode.window.showQuickPick(
        [
            { label: t("Run with defaults"), choose: false },
            { label: t("Choose options…"), choose: true },
        ],
        { title: t("ToolForge: {0}", title) },
    );

    return picked?.choose === true;
}

/** The answer as an argument value, or `undefined` when the prompt was dismissed. */
async function ask(control: Control, title: string): Promise<unknown> {
    const heading = t("ToolForge: {0}", title);

    if (control.kind === "choice") {
        const picked = await vscode.window.showQuickPick(
            control.options.map((option) => ({
                label: option,
                description: option === control.defaultValue ? t("default") : undefined,
            })),
            { title: heading, placeHolder: control.label },
        );

        return picked?.label;
    }

    if (control.kind === "boolean") {
        const picked = await vscode.window.showQuickPick(
            [
                { label: t("Yes"), value: "true" },
                { label: t("No"), value: "false" },
            ],
            { title: heading, placeHolder: control.label },
        );

        return picked === undefined ? undefined : picked.value === "true";
    }

    for (;;) {
        const answer = await vscode.window.showInputBox({
            title: heading,
            prompt:
                control.description === ""
                    ? control.label
                    : `${control.label} — ${control.description}`,
            value: initialValue(control),
            ignoreFocusOut: true,
        });

        if (answer === undefined) {
            return undefined;
        }

        const parsed = parseAnswer(control, answer);

        if (parsed.ok) {
            return parsed.value;
        }

        void vscode.window.showWarningMessage(parsed.message);
    }
}

function initialValue(control: Control): string {
    if (control.kind === "text" || control.kind === "number") {
        return control.defaultValue === null ? "" : String(control.defaultValue);
    }

    return "";
}
