import { parseAnswer } from "./arguments";
import type { Control } from "./controls";

/**
 * The Workbench form's state, held as what was typed and read into arguments
 * only when a run is due. Pure, so it is tested without a webview.
 *
 * A text box is never capped here: the meter shows the ceiling and the run is
 * refused beyond it, because cutting a document silently makes a different one.
 */

export type FormValues = Readonly<Record<string, string | boolean>>;

export function initialValues(controls: readonly Control[]): FormValues {
    const values: Record<string, string | boolean> = {};

    for (const control of controls) {
        switch (control.kind) {
            case "boolean":
                values[control.key] = control.defaultValue ?? false;
                break;
            case "json":
                values[control.key] =
                    control.defaultValue === null || control.defaultValue === undefined
                        ? ""
                        : JSON.stringify(control.defaultValue, null, 2);
                break;
            case "choice":
                values[control.key] =
                    control.defaultValue ?? (control.required ? (control.options[0] ?? "") : "");
                break;
            case "number":
            case "text":
                values[control.key] =
                    control.defaultValue === null ? "" : String(control.defaultValue);
        }
    }

    return values;
}

export type FormReading =
    | { readonly ok: true; readonly args: Record<string, unknown> }
    | {
          readonly ok: false;
          /** Required controls with nothing in them yet — not an error, just not ready. */
          readonly missing: readonly string[];
          /** Controls whose content is wrong, beside the input, by key. */
          readonly problems: Readonly<Record<string, string>>;
      };

export function readForm(controls: readonly Control[], values: FormValues): FormReading {
    const args: Record<string, unknown> = {};
    const missing: string[] = [];
    const problems: Record<string, string> = {};

    for (const control of controls) {
        const raw = values[control.key];

        if (control.kind === "boolean") {
            args[control.key] = raw === true;
            continue;
        }

        const text = typeof raw === "string" ? raw : "";

        if (text === "" || (control.kind !== "text" && text.trim() === "")) {
            if (control.required) {
                missing.push(control.key);
            }

            continue;
        }

        if (
            control.kind === "text" &&
            control.maxLength !== null &&
            text.length > control.maxLength
        ) {
            problems[control.key] = `${text.length} / ${control.maxLength}`;
            continue;
        }

        const parsed = parseAnswer(control, text);

        if (parsed.ok) {
            args[control.key] = parsed.value;
        } else {
            problems[control.key] = parsed.message;
        }
    }

    if (missing.length > 0 || Object.keys(problems).length > 0) {
        return { ok: false, missing, problems };
    }

    return { ok: true, args };
}
