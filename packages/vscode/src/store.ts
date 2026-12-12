import * as vscode from "vscode";

import { CATALOGUE } from "./catalogue";
import { pushRecent, sanitiseIds, toggleFavourite } from "./core/state";

const FAVOURITES_KEY = "toolforge.favourites";
const RECENT_KEY = "toolforge.recent";

const KNOWN = new Set(CATALOGUE.tools.map((tool) => tool.id));

/**
 * Favourites and recent tools in `globalState`: this machine only, never synced
 * and never sent anywhere. Ids the catalogue no longer has are dropped on read.
 */
export class Store {
    private readonly changed = new vscode.EventEmitter<void>();

    readonly onDidChange = this.changed.event;

    constructor(private readonly memento: vscode.Memento) {}

    favourites(): readonly string[] {
        return sanitiseIds(this.memento.get(FAVOURITES_KEY), KNOWN);
    }

    recent(): readonly string[] {
        return sanitiseIds(this.memento.get(RECENT_KEY), KNOWN);
    }

    async setFavourite(toolId: string, on: boolean): Promise<void> {
        if (!KNOWN.has(toolId)) {
            return;
        }

        await this.memento.update(FAVOURITES_KEY, toggleFavourite(this.favourites(), toolId, on));
        this.changed.fire();
    }

    async markOpened(toolId: string): Promise<void> {
        if (!KNOWN.has(toolId)) {
            return;
        }

        await this.memento.update(RECENT_KEY, pushRecent(this.recent(), toolId));
        this.changed.fire();
    }
}
