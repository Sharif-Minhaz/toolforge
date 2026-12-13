import bn from "@/messages/bn.json";
import en from "@/messages/en.json";

import { runCommandId } from "../src/core/commands";
import { extensionsOf, FILE_ACTIONS, menuExtensions } from "../src/core/files";
import { EXTENSION_OPERATIONS, LOCAL_OPERATIONS } from "../src/core/registry";

/**
 * The generated part of the extension's `package.json`.
 *
 * Commands, their titles and the settings come from the registry, so a tool
 * added to the site appears here without anyone editing a manifest, and a tool
 * removed from it takes its command along. A test regenerates this in memory and
 * compares it with the committed file, which is how a hand-edit or a forgotten
 * regeneration is caught.
 */

type Catalogue = { readonly tools: Readonly<Record<string, { readonly name?: string }>> };

const catalogues: Readonly<Record<"en" | "bn", Catalogue>> = {
    en: en as unknown as Catalogue,
    bn: bn as unknown as Catalogue,
};

function nlsKey(operationName: string): string {
    return `toolforge.cmd.${operationName.replace(/^toolforge_/, "")}.title`;
}

/** How many local operations a tool has, so a title is only extended when it must be. */
function operationsOfTool(toolId: string): number {
    return LOCAL_OPERATIONS.filter((operation) => operation.toolId === toolId).length;
}

/**
 * English uses the registry's own operation title. Bengali has no operation
 * titles, only tool names, so a tool with several operations keeps its English
 * verb after the Bengali name rather than showing three identical commands.
 */
function title(locale: "en" | "bn", operationName: string): string {
    const operation = LOCAL_OPERATIONS.find((candidate) => candidate.name === operationName);

    if (operation === undefined) {
        throw new Error(`no local operation named ${operationName}`);
    }

    if (locale === "en") {
        return `ToolForge: ${operation.title}`;
    }

    const name = catalogues.bn.tools[operation.toolId]?.name ?? operation.toolId;

    return operationsOfTool(operation.toolId) > 1
        ? `ToolForge: ${name} — ${operation.title}`
        : `ToolForge: ${name}`;
}

/**
 * The views and the commands around them, which no tool adds or removes. Their
 * words are here in both languages, beside the ids, so a title cannot be added
 * to one catalogue and forgotten in the other.
 */
const FIXED_COMMANDS = [
    {
        id: "toolforge.openWorkbench",
        key: "openWorkbench",
        en: "Open the Workbench",
        bn: "ওয়ার্কবেঞ্চ খুলুন",
    },
    {
        id: "toolforge.openInEditorArea",
        key: "openInEditorArea",
        en: "Open the Workbench in the Editor Area",
        bn: "এডিটর এলাকায় ওয়ার্কবেঞ্চ খুলুন",
        icon: "$(go-to-file)",
    },
    {
        id: "toolforge.workbench.home",
        key: "home",
        en: "Back to All Tools",
        bn: "সব টুলে ফিরুন",
        icon: "$(home)",
    },
    {
        id: "toolforge.workbench.clear",
        key: "clear",
        en: "Clear the Input",
        bn: "ইনপুট মুছুন",
        icon: "$(clear-all)",
    },
    { id: "toolforge.openTool", key: "openTool", en: "Open Tool", bn: "টুল খুলুন" },
    {
        id: "toolforge.favourite",
        key: "favourite",
        en: "Add to Favourites",
        bn: "প্রিয়তে যোগ করুন",
        icon: "$(star-empty)",
    },
    {
        id: "toolforge.unfavourite",
        key: "unfavourite",
        en: "Remove from Favourites",
        bn: "প্রিয় থেকে সরান",
        icon: "$(star-full)",
    },
    {
        id: "toolforge.openOnWebsite",
        key: "openOnWebsite",
        en: "Open on the Website",
        bn: "ওয়েবসাইটে খুলুন",
        icon: "$(link-external)",
    },
] as const;

/** Commands that only make sense with a tool in hand, so they stay out of the palette. */
const HIDDEN_FROM_PALETTE = [
    "toolforge.openTool",
    "toolforge.favourite",
    "toolforge.unfavourite",
    "toolforge.openOnWebsite",
    "toolforge.workbench.home",
    "toolforge.workbench.clear",
] as const;

const VIEW_WORDS = {
    container: { en: "ToolForge", bn: "ToolForge" },
    workbench: { en: "Workbench", bn: "ওয়ার্কবেঞ্চ" },
    tools: { en: "Tools", bn: "টুল" },
} as const;

/** The Explorer's submenu: its commands, their groups, and the `when` that shows each on the right files. */
const FILE_COMMAND_PREFIX = "toolforge.file.";
const FILE_MENU_ID = "toolforge.fileMenu";
const FILE_GROUP_ORDER = { image: 1, document: 2, text: 3, file: 4 } as const;

function extensionClause(extensions: readonly string[]): string {
    return `resourceExtname =~ /^\\.(${extensions.join("|")})$/i`;
}

function fileMenu(): {
    commands: readonly { command: string; when: string; group: string }[];
    entry: Record<string, string>;
} {
    const commands = [
        {
            command: `${FILE_COMMAND_PREFIX}suggest`,
            when: extensionClause(menuExtensions()),
            group: "0_suggest@1",
        },
        ...FILE_ACTIONS.map((action, index) => ({
            command: `${FILE_COMMAND_PREFIX}${action.id}`,
            when: extensionClause(extensionsOf(action)),
            group: `${FILE_GROUP_ORDER[action.group]}_${action.group}@${index + 1}`,
        })),
    ];

    return {
        commands,
        entry: {
            submenu: FILE_MENU_ID,
            when: `!explorerResourceIsFolder && ${extensionClause(menuExtensions())}`,
            group: "7_modification@1",
        },
    };
}

export type Manifest = {
    readonly contributes: {
        readonly commands: readonly {
            command: string;
            title: string;
            category: string;
            icon?: string;
        }[];
        readonly configuration: Record<string, unknown>;
        readonly viewsContainers: Record<string, unknown>;
        readonly views: Record<string, unknown>;
        readonly menus: Record<string, unknown>;
        readonly submenus: readonly { id: string; label: string }[];
    };
    readonly nls: Record<"en" | "bn", Record<string, string>>;
};

export function buildManifest(): Manifest {
    const commands = [
        ...FIXED_COMMANDS.map((command) => ({
            command: command.id,
            title: `%toolforge.cmd.${command.key}.title%`,
            category: "ToolForge",
            ...("icon" in command ? { icon: command.icon } : {}),
        })),
        ...LOCAL_OPERATIONS.map((operation) => ({
            command: runCommandId(operation),
            title: `%${nlsKey(operation.name)}%`,
            category: "ToolForge",
        })),
        {
            command: `${FILE_COMMAND_PREFIX}suggest`,
            title: "%toolforge.file.suggest.title%",
            category: "ToolForge",
        },
        ...FILE_ACTIONS.map((action) => ({
            command: `${FILE_COMMAND_PREFIX}${action.id}`,
            title: `%toolforge.file.${action.id}.title%`,
            category: "ToolForge",
        })),
    ];
    const files = fileMenu();

    const nls = (locale: "en" | "bn"): Record<string, string> => ({
        ...Object.fromEntries(
            LOCAL_OPERATIONS.map((operation) => [
                nlsKey(operation.name),
                title(locale, operation.name),
            ]),
        ),
        ...Object.fromEntries(
            FIXED_COMMANDS.map((command) => [
                `toolforge.cmd.${command.key}.title`,
                command[locale],
            ]),
        ),
        "toolforge.file.suggest.title":
            locale === "en"
                ? "Suggest what to do with this file…"
                : "এই ফাইলে কী করা যায় তার পরামর্শ…",
        "toolforge.fileMenu": "ToolForge",
        ...Object.fromEntries(
            FILE_ACTIONS.map((action) => [`toolforge.file.${action.id}.title`, action[locale]]),
        ),
        "toolforge.view.container": VIEW_WORDS.container[locale],
        "toolforge.view.workbench": VIEW_WORDS.workbench[locale],
        "toolforge.view.tools": VIEW_WORDS.tools[locale],
        "toolforge.config.title": "ToolForge",
        "toolforge.config.output":
            locale === "en"
                ? "What to do with a tool's text result."
                : "টুলের টেক্সট ফলাফল নিয়ে কী করা হবে।",
        "toolforge.config.serverUrl":
            locale === "en"
                ? "The ToolForge server the network tools call."
                : "নেটওয়ার্ক টুল যে ToolForge সার্ভারকে ডাকে।",
    });

    return {
        contributes: {
            viewsContainers: {
                activitybar: [
                    {
                        id: "toolforge",
                        title: "%toolforge.view.container%",
                        // A solid silhouette: VS Code draws it as a mask in the theme's colour,
                        // so only the outline reads, and at 24 px only a bold one does.
                        icon: "media/activity-bar.svg",
                    },
                ],
            },
            views: {
                toolforge: [
                    {
                        type: "webview",
                        id: "toolforge.workbench",
                        name: "%toolforge.view.workbench%",
                    },
                    { id: "toolforge.tools", name: "%toolforge.view.tools%" },
                ],
            },
            menus: {
                "view/title": [
                    {
                        command: "toolforge.workbench.home",
                        when: "view == toolforge.workbench",
                        group: "navigation@1",
                    },
                    {
                        command: "toolforge.workbench.clear",
                        when: "view == toolforge.workbench",
                        group: "navigation@2",
                    },
                    {
                        command: "toolforge.openInEditorArea",
                        when: "view == toolforge.workbench",
                        group: "navigation@3",
                    },
                ],
                "view/item/context": [
                    {
                        command: "toolforge.favourite",
                        when: "view == toolforge.tools && viewItem =~ /\\.plain$/",
                        group: "inline",
                    },
                    {
                        command: "toolforge.unfavourite",
                        when: "view == toolforge.tools && viewItem =~ /\\.favourite$/",
                        group: "inline",
                    },
                    {
                        command: "toolforge.openOnWebsite",
                        when: "view == toolforge.tools && viewItem =~ /^tool\\./",
                        group: "navigation",
                    },
                ],
                "explorer/context": [files.entry],
                [FILE_MENU_ID]: files.commands,
                // These take a file from the Explorer; with none in hand they would do nothing.
                commandPalette: [
                    ...HIDDEN_FROM_PALETTE.map((command) => ({ command, when: "false" })),
                    ...files.commands.map(({ command }) => ({ command, when: "false" })),
                ],
            },
            commands,
            submenus: [{ id: FILE_MENU_ID, label: "%toolforge.fileMenu%" }],
            configuration: {
                title: "%toolforge.config.title%",
                properties: {
                    "toolforge.output": {
                        type: "string",
                        default: "ask",
                        enum: ["ask", "replace", "newDocument", "clipboard"],
                        description: "%toolforge.config.output%",
                    },
                    "toolforge.serverUrl": {
                        type: "string",
                        // Never from a workspace: see `src/core/server-url.ts`.
                        scope: "application",
                        default: "https://toolforge.minhaz.bond",
                        description: "%toolforge.config.serverUrl%",
                    },
                },
            },
        },
        nls: { en: nls("en"), bn: nls("bn") },
    };
}

/** How many operations the registry offers, for the test that cross-checks the manifest. */
export const OFFERED_OPERATION_COUNT = EXTENSION_OPERATIONS.length;
