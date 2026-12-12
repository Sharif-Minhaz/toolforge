/**
 * Favourites and recent tools, as pure list operations.
 *
 * The lists live in `globalState` on this machine only; this is the logic that
 * keeps them sane, kept apart so it can be tested without VS Code. Ids that no
 * longer exist in the catalogue are dropped on read, so a tool removed from the
 * site (CLAUDE.md rule 20a) never leaves a dead favourite behind.
 */

export const MAX_RECENT = 8;
export const MAX_FAVOURITES = 24;

export function toggleFavourite(
    favourites: readonly string[],
    toolId: string,
    on: boolean,
): readonly string[] {
    const without = favourites.filter((id) => id !== toolId);

    if (!on) {
        return without;
    }

    return [toolId, ...without].slice(0, MAX_FAVOURITES);
}

/** Most recent first, no repeats, bounded. */
export function pushRecent(recent: readonly string[], toolId: string): readonly string[] {
    return [toolId, ...recent.filter((id) => id !== toolId)].slice(0, MAX_RECENT);
}

/** Drops ids the catalogue no longer has, and anything that is not a string. */
export function sanitiseIds(stored: unknown, known: ReadonlySet<string>): readonly string[] {
    if (!Array.isArray(stored)) {
        return [];
    }

    const seen = new Set<string>();
    const ids: string[] = [];

    for (const entry of stored) {
        if (typeof entry === "string" && known.has(entry) && !seen.has(entry)) {
            seen.add(entry);
            ids.push(entry);
        }
    }

    return ids;
}
