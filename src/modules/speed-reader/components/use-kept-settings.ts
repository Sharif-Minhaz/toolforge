"use client";

import { useState, useSyncExternalStore } from "react";

import { DEFAULT_SETTINGS } from "../domain/constants";
import { readSettings, writeSettings } from "../domain/memory";
import type { ReaderSettings } from "../types";

// Read once per visit. `getSnapshot` has to hand back the same object each time.
let kept: ReaderSettings | null | undefined;

const subscribeNever = () => () => {};

function getSnapshot(): ReaderSettings | null {
    if (kept === undefined) {
        kept = readSettings();
    }

    return kept;
}

/**
 * The reader's settings: the defaults, then what this browser kept, then what a
 * link asked for, then whatever was changed on this visit. The server knows
 * only the first and third, so the kept ones arrive after hydration.
 */
export function useKeptSettings(fromLink: Partial<ReaderSettings>) {
    const stored = useSyncExternalStore(subscribeNever, getSnapshot, () => null);
    const [changes, setChanges] = useState(fromLink);
    const settings: ReaderSettings = { ...DEFAULT_SETTINGS, ...stored, ...changes };

    function patch(next: Partial<ReaderSettings>) {
        const merged = { ...settings, ...next };

        setChanges((current) => ({ ...current, ...next }));
        writeSettings(merged);
        kept = merged;
    }

    return [settings, patch] as const;
}
