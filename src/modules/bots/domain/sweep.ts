/**
 * Which promised deletions to carry out now.
 *
 * A serverless function cannot sleep ten minutes, so a secret's deletion is a
 * row with a due time, and whichever request arrives next does what is due.
 * Telegram only lets a bot delete a message younger than 48 hours, so a row
 * older than that is **dropped without calling the API** — the call would fail
 * and the row would be retried forever.
 */

export const TELEGRAM_DELETE_WINDOW_MS = 48 * 60 * 60 * 1_000;

/** How many deletions one request attempts, so a backlog never slows an answer. */
export const SWEEP_BATCH = 20;

export type DueDeletion = {
    readonly id: string;
    readonly dueAt: Date;
    /** When the message was sent; what the 48-hour rule counts from. */
    readonly createdAt: Date;
};

export type SweepPlan<Row extends DueDeletion> = {
    /** Due and still deletable: call the API for these. */
    readonly attempt: readonly Row[];
    /** Due but past Telegram's window: remove the row, do not call. */
    readonly expired: readonly Row[];
    /** Not yet due: leave alone. */
    readonly waiting: number;
};

export function planSweep<Row extends DueDeletion>(
    rows: readonly Row[],
    now: Date,
    batch: number = SWEEP_BATCH,
): SweepPlan<Row> {
    const due = rows
        .filter((row) => row.dueAt.getTime() <= now.getTime())
        .sort((left, right) => left.dueAt.getTime() - right.dueAt.getTime());
    const expired = due.filter(
        (row) => now.getTime() - row.createdAt.getTime() >= TELEGRAM_DELETE_WINDOW_MS,
    );
    const live = due.filter((row) => !expired.includes(row));

    return {
        attempt: live.slice(0, batch),
        expired,
        waiting: rows.length - due.length,
    };
}

/** The delays `/settings` offers, in seconds. The first is the default. */
export const DELETE_DELAYS = [600, 60, 3600] as const;

export const DEFAULT_DELETE_SECONDS = 600;

export function isDeleteDelay(seconds: number): seconds is (typeof DELETE_DELAYS)[number] {
    return (DELETE_DELAYS as readonly number[]).includes(seconds);
}
