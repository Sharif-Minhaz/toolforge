import { useEffect, useState } from "preact/hooks";

/** A value that follows another 300 ms after it stops changing — for a slider or a typed number. */
export function useDebounced<T>(value: T, delay = 300): T {
    const [settled, setSettled] = useState(value);

    useEffect(() => {
        const timer = setTimeout(() => setSettled(value), delay);

        return () => clearTimeout(timer);
    }, [value, delay]);

    return settled;
}
