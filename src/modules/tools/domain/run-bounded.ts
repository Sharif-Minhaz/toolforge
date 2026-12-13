import { runInNewContext } from "node:vm";

/**
 * Runs a synchronous function and stops it once `timeoutMs` has passed.
 *
 * For work whose cost a stranger chooses, run on our own thread: a regular
 * expression is the case that matters. A pattern like `(a+)+$` on forty
 * characters backtracks for hours, and the budget a matcher checks *between*
 * matches cannot interrupt a match in progress. On the server that one call
 * freezes the event loop for every request sharing the instance, so it is a
 * denial of service by a single request. The site's own page runs the match in
 * a Worker with a kill timer; the server, the bots and the editor have no such
 * Worker, and this is their kill timer.
 *
 * `vm`'s timeout is a watchdog that terminates whatever JavaScript is running,
 * whichever realm the function came from, and V8 checks for that inside a
 * regular expression's backtracking. Node-only, so it lives in `repository/`
 * and never reaches a browser bundle. An error thrown by `work` itself is
 * passed through unchanged; only the timeout becomes `{ ok: false }`.
 */
export type Bounded<T> = { readonly ok: true; readonly value: T } | { readonly ok: false };

const TIMEOUT_CODE = "ERR_SCRIPT_EXECUTION_TIMEOUT";

export function runBounded<T>(work: () => T, timeoutMs: number): Bounded<T> {
    const holder: { result?: { readonly value: T } } = {};

    try {
        runInNewContext(
            "work()",
            {
                work: () => {
                    holder.result = { value: work() };
                },
            },
            { timeout: timeoutMs },
        );
    } catch (caught) {
        if (
            typeof caught === "object" &&
            caught !== null &&
            "code" in caught &&
            caught.code === TIMEOUT_CODE
        ) {
            return { ok: false };
        }

        throw caught;
    }

    return holder.result === undefined ? { ok: false } : { ok: true, value: holder.result.value };
}
