import { toBanglaDigits } from "@/modules/tools/domain/bangla-digits";
import type { DocumentBlock } from "../types";
import { splitUnits } from "./units";

/** What a chart writes of its own accord: ticks, values and shares. */
const CHART_MARKS = "0123456789.-%";

function textsOf(block: DocumentBlock): readonly string[] {
    switch (block.kind) {
        case "blank":
            return [];
        case "table":
            return block.rows.flat();
        case "chart":
            return [
                block.title,
                ...block.points.map((point) => point.label),
                block.banglaDigits ? toBanglaDigits(CHART_MARKS) : CHART_MARKS,
            ];
        default:
            return [block.text];
    }
}

/** Every letter a document will write, each once. */
export function unitsOf(blocks: readonly DocumentBlock[]): string[] {
    return [...new Set(blocks.flatMap(textsOf).flatMap(splitUnits))];
}
