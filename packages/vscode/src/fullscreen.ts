import * as vscode from "vscode";

/**
 * Takes the editor full screen with everything else hidden, and puts it back.
 *
 * Zen Mode is the one thing VS Code offers that does both: it enters full
 * screen and hides the sidebar, panel, activity bar and status bar. The
 * webview's own Fullscreen API is not available — VS Code does not grant its
 * iframe the `fullscreen` permission — so this is the only way a colour can
 * reach the screen's edges, which is the point of a dead-pixel test.
 *
 * Zen Mode centres a lone editor by default, leaving grey margins that would
 * spoil the test. The centring is read when the mode starts, so the setting is
 * turned off for the one call that starts it and put back straight after; the
 * reader's setting is never left changed, and an interrupted call changes it for
 * a moment at most.
 *
 * **There is no command that only enters Zen Mode**, only a toggle, and no way to
 * read whether it is on. So this keeps its own record: it toggles on only when it
 * is not the one that turned it on, and leaves with `exitZenMode`, which does
 * nothing when the mode is already off. A reader who was in Zen Mode before a
 * test starts will be taken out of it, which is the cost of having no state to
 * read.
 */
export class FullScreen {
    private entered = false;

    async enter(): Promise<void> {
        if (this.entered) {
            return;
        }

        this.entered = true;

        const zen = vscode.workspace.getConfiguration("zenMode");
        const centred = zen.inspect<boolean>("centerLayout");
        const effective =
            centred?.workspaceFolderValue ?? centred?.workspaceValue ?? centred?.globalValue;
        const target =
            centred?.workspaceFolderValue !== undefined
                ? vscode.ConfigurationTarget.WorkspaceFolder
                : centred?.workspaceValue !== undefined
                  ? vscode.ConfigurationTarget.Workspace
                  : vscode.ConfigurationTarget.Global;
        const turnOff = effective !== false;

        try {
            if (turnOff) {
                await zen.update("centerLayout", false, target);
            }

            await vscode.commands.executeCommand("workbench.action.toggleZenMode");
        } finally {
            if (turnOff) {
                await zen.update(
                    "centerLayout",
                    target === vscode.ConfigurationTarget.Global ? centred?.globalValue : effective,
                    target,
                );
            }
        }
    }

    async leave(): Promise<void> {
        if (!this.entered) {
            return;
        }

        this.entered = false;
        await vscode.commands.executeCommand("workbench.action.exitZenMode");
    }
}
