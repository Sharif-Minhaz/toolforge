import * as vscode from "vscode";

import type { Language } from "./core/catalogue";

export { CATALOGUE } from "./core/catalogue-data";

/** Bengali only when the editor itself is set to it; everything else reads English. */
export function currentLanguage(): Language {
    return vscode.env.language.toLowerCase().startsWith("bn") ? "bn" : "en";
}
