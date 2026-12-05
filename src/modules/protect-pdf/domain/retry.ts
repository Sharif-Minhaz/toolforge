/**
 * Runs an operation, and runs it again from a clean slate if it throws.
 *
 * Not a general retry. It exists for one measured fault: QPDF's WebAssembly build
 * is solid under V8 (twelve hundred encrypt-and-reopen cycles across eight
 * processes, none failing) and intermittently traps under JavaScriptCore — about
 * one fresh process in eight — which is the engine behind Safari and Bun. A trap
 * leaves the instance in an unknown state, so `reset` throws it away before the
 * next attempt. The operations wrapped are deterministic and leave their input
 * untouched, so doing one twice is safe.
 *
 * After `attempts` tries the last failure is thrown: the fault is real, and
 * pretending otherwise would hide it.
 */
export async function withFreshStart<T>(
    operation: () => Promise<T>,
    reset: () => void,
    attempts = 3,
): Promise<T> {
    let failure: unknown;

    for (let attempt = 0; attempt < attempts; attempt += 1) {
        try {
            return await operation();
        } catch (thrown) {
            failure = thrown;
            reset();
        }
    }

    throw failure;
}
