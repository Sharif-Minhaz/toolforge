import { buildControls, primaryTextKey } from "./controls";
import { pick, type CatalogueData, type Language } from "./catalogue";
import type { OperationView, ToolView } from "./messages";
import { isStudioKind } from "./studios";
import { INPUT_LANGUAGE, OUTPUT_LANGUAGE, runModeOf } from "./run-mode";
import { findOperation } from "./registry";

/**
 * What the Workbench is told about each tool, built once from the catalogue and
 * the registry. Localised here, on the host, so the webview carries no catalogue.
 */

export function buildToolViews(catalogue: CatalogueData, language: Language): readonly ToolView[] {
    return catalogue.tools.map((tool) => {
        const operations: OperationView[] = [];

        for (const name of tool.operations) {
            const operation = findOperation(name);

            if (operation === undefined) {
                continue;
            }

            const controls = buildControls(operation.schema);

            operations.push({
                name: operation.name,
                title: operation.title,
                description: operation.description,
                kind: operation.kind,
                // A call that leaves the machine is never made on a half-typed input.
                mode: operation.kind === "network" ? "press" : runModeOf(operation.name),
                primaryKey: primaryTextKey(controls),
                inputLanguage: INPUT_LANGUAGE[operation.name] ?? "plain",
                outputLanguage: OUTPUT_LANGUAGE[operation.name] ?? "plain",
                controls: [...controls],
            });
        }

        return {
            id: tool.id,
            name: pick(tool.name, language),
            description: pick(tool.description, language),
            href: tool.href,
            category: tool.category,
            tier: tool.tier,
            icon: tool.icon,
            studio: isStudioKind(tool.studio) ? tool.studio : null,
            operations,
        };
    });
}

export function categoryList(
    catalogue: CatalogueData,
    language: Language,
): readonly { readonly id: string; readonly name: string }[] {
    return catalogue.categories.map((category) => ({
        id: category.id,
        name: pick(category.name, language),
    }));
}
