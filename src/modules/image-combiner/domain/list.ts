import { MAX_FILES } from "./constants";

/** Moves one entry to a new position, returning a new list; out-of-range moves change nothing. */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
    if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) {
        return [...items];
    }

    const next = [...items];
    const [moved] = next.splice(from, 1);

    next.splice(to, 0, moved);

    return next;
}

export function removeAt<T>(items: readonly T[], index: number): T[] {
    return items.filter((_, position) => position !== index);
}

export type IntakePlan = {
    /** How many of the arriving files are taken, in the order they came. */
    readonly accepted: number;
    /** How many were turned away for want of room. */
    readonly skipped: number;
};

/** How much of a batch fits, given what the list already holds. Never negative. */
export function planIntake(held: number, arriving: number, max = MAX_FILES): IntakePlan {
    const room = Math.max(0, max - Math.max(0, held));
    const accepted = Math.min(room, Math.max(0, arriving));

    return { accepted, skipped: Math.max(0, arriving) - accepted };
}
