import type { ExtensionOperation } from "./registry";

/**
 * Command ids and titles are derived from the registry's tool name, never typed,
 * so a tool cannot ship under two ids or lose its command when it is renamed.
 */

export const RUN_COMMAND_PREFIX = "toolforge.run.";

export function runCommandId(operation: Pick<ExtensionOperation, "name">): string {
    return `${RUN_COMMAND_PREFIX}${operation.name.replace(/^toolforge_/, "")}`;
}

export function operationNameFromCommand(commandId: string): string | null {
    return commandId.startsWith(RUN_COMMAND_PREFIX)
        ? `toolforge_${commandId.slice(RUN_COMMAND_PREFIX.length)}`
        : null;
}

export function commandTitle(operation: Pick<ExtensionOperation, "title">): string {
    return `ToolForge: ${operation.title}`;
}
