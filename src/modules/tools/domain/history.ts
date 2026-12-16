/** How many steps of undo are kept. */
export const MAX_HISTORY = 100;

/**
 * Undo and redo over any immutable value.
 *
 * A snapshot per step rather than a list of operations: the value is a handful
 * of small shapes, so storing whole states costs nothing and makes every
 * step trivially reversible — there is no "undo a drag" to get subtly wrong.
 */
export type History<T> = {
    readonly past: readonly T[];
    readonly present: T;
    readonly future: readonly T[];
};

export function startHistory<T>(present: T): History<T> {
    return { past: [], present, future: [] };
}

/** Records a new state. Anything that had been undone is gone: a new edit starts a new branch. */
export function commit<T>(history: History<T>, next: T, max = MAX_HISTORY): History<T> {
    if (Object.is(next, history.present)) {
        return history;
    }

    return {
        past: [...history.past, history.present].slice(-max),
        present: next,
        future: [],
    };
}

export function undo<T>(history: History<T>): History<T> {
    const previous = history.past.at(-1);

    if (previous === undefined) {
        return history;
    }

    return {
        past: history.past.slice(0, -1),
        present: previous,
        future: [history.present, ...history.future],
    };
}

export function redo<T>(history: History<T>): History<T> {
    const [next, ...rest] = history.future;

    if (next === undefined) {
        return history;
    }

    return { past: [...history.past, history.present], present: next, future: rest };
}

export function canUndo<T>(history: History<T>): boolean {
    return history.past.length > 0;
}

export function canRedo<T>(history: History<T>): boolean {
    return history.future.length > 0;
}
