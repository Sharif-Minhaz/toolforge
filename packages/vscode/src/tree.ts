import * as vscode from "vscode";

import { CATALOGUE, currentLanguage } from "./catalogue";
import { pick, type CatalogueTool } from "./core/catalogue";

type Node =
    | { readonly kind: "category"; readonly id: string }
    | { readonly kind: "tool"; readonly tool: CatalogueTool };

const TIER_LABEL = {
    local: "local",
    online: "online",
    signIn: "sign-in",
    opensSite: "opens site ↗",
} as const;

/**
 * The Tools view: the site's categories, each with its tools, and where each one
 * runs shown beside its name.
 */
export class ToolsTree implements vscode.TreeDataProvider<Node> {
    private readonly iconRoot: vscode.Uri;

    private readonly changed = new vscode.EventEmitter<Node | undefined>();

    private signedIn = false;

    readonly onDidChangeTreeData = this.changed.event;

    constructor(
        private readonly extensionUri: vscode.Uri,
        private readonly favourites: () => readonly string[],
    ) {
        this.iconRoot = vscode.Uri.joinPath(this.extensionUri, "media", "tool-icons");
    }

    /** Once signed in, a tool that needed it shows "online", the same word as any other that needs only the internet. */
    setSignedIn(signedIn: boolean): void {
        if (signedIn !== this.signedIn) {
            this.signedIn = signedIn;
            this.refresh();
        }
    }

    refresh(): void {
        this.changed.fire(undefined);
    }

    getChildren(node?: Node): Node[] {
        if (node === undefined) {
            return CATALOGUE.categories
                .filter((category) => CATALOGUE.tools.some((tool) => tool.category === category.id))
                .map((category) => ({ kind: "category", id: category.id }));
        }

        if (node.kind === "category") {
            return CATALOGUE.tools
                .filter((tool) => tool.category === node.id)
                .map((tool) => ({ kind: "tool", tool }));
        }

        return [];
    }

    getTreeItem(node: Node): vscode.TreeItem {
        const language = currentLanguage();

        if (node.kind === "category") {
            const category = CATALOGUE.categories.find((candidate) => candidate.id === node.id);
            const count = CATALOGUE.tools.filter((tool) => tool.category === node.id).length;
            const item = new vscode.TreeItem(
                category === undefined ? node.id : pick(category.name, language),
                vscode.TreeItemCollapsibleState.Collapsed,
            );

            item.description = String(count);
            item.contextValue = "category";

            return item;
        }

        const { tool } = node;
        const item = new vscode.TreeItem(
            pick(tool.name, language),
            vscode.TreeItemCollapsibleState.None,
        );
        const favourite = this.favourites().includes(tool.id);

        const tier = this.signedIn && tool.tier === "signIn" ? "online" : tool.tier;

        item.description = TIER_LABEL[tier];
        item.tooltip = pick(tool.description, language);
        item.contextValue = `tool.${tier}.${favourite ? "favourite" : "plain"}`;
        // The site's own icon for the tool, one file per theme kind; a favourite shows its star.
        item.iconPath = favourite
            ? new vscode.ThemeIcon("star-full")
            : {
                  light: vscode.Uri.joinPath(this.iconRoot, `${tool.icon}.light.svg`),
                  dark: vscode.Uri.joinPath(this.iconRoot, `${tool.icon}.dark.svg`),
              };
        item.command = { command: "toolforge.openTool", title: "Open", arguments: [tool.id] };

        return item;
    }
}
