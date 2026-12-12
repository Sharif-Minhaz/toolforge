import type { Control } from "./controls";

/**
 * Turning what somebody typed into the value a schema expects.
 *
 * Pure, so the palette flow's parsing can be tested without VS Code. A prompt
 * hands back a string; a number, a boolean or a JSON document needs reading
 * before it is an argument.
 */

export type Parsed =
    | { readonly ok: true; readonly value: unknown }
    | { readonly ok: false; readonly message: string };

export function parseAnswer(control: Control, answer: string): Parsed {
    switch (control.kind) {
        case "text":
        case "choice":
            return { ok: true, value: answer };
        case "boolean":
            return { ok: true, value: answer === "true" };
        case "number": {
            const value = Number(answer);

            if (answer.trim() === "" || !Number.isFinite(value)) {
                return { ok: false, message: "Enter a number." };
            }

            if (control.integer && !Number.isInteger(value)) {
                return { ok: false, message: "Enter a whole number." };
            }

            if (control.min !== null && value < control.min) {
                return { ok: false, message: `Must be at least ${control.min}.` };
            }

            if (control.max !== null && value > control.max) {
                return { ok: false, message: `Must be at most ${control.max}.` };
            }

            return { ok: true, value };
        }
        case "json":
            try {
                return { ok: true, value: JSON.parse(answer) as unknown };
            } catch {
                return { ok: false, message: "Enter valid JSON." };
            }
    }
}

/** The required controls that still have no value once the selection has filled the primary one. */
export function missingRequired(
    controls: readonly Control[],
    given: Readonly<Record<string, unknown>>,
): readonly Control[] {
    return controls.filter((control) => control.required && given[control.key] === undefined);
}

/** Optional controls that can be offered in the palette; JSON documents are not. */
export function optionalControls(controls: readonly Control[]): readonly Control[] {
    return controls.filter((control) => !control.required && control.kind !== "json");
}
