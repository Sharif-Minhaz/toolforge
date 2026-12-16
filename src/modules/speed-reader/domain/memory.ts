import { DEFAULT_SETTINGS } from "./constants";
import { clampWpm } from "./timing";
import { READER_SIZES, WARM_UPS, WORDS_AT_A_TIME, type ReaderSettings } from "../types";

/**
 * What this browser remembers between visits: the settings, and how far into
 * each text the reader got. Storage is a parameter and every read is total —
 * the shape in `docs/patterns/browser-persistence.md`.
 *
 * A text is remembered by its fingerprint, never by its words. Someone opening
 * this page on a shared computer can learn that a text was read, not what it
 * said.
 */

export const SETTINGS_KEY = "toolforge:speed-reader:settings";
export const PLACES_KEY = "toolforge:speed-reader:places";

/** The oldest place goes when a new one does not fit. */
export const MAX_PLACES = 20;

export type ReaderStorage = {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
};

function browserStorage(): ReaderStorage | undefined {
    try {
        return typeof window === "undefined" ? undefined : window.localStorage;
    } catch {
        return undefined;
    }
}

function read(key: string, storage: ReaderStorage | undefined): unknown {
    try {
        const raw = storage?.getItem(key) ?? null;

        return raw === null ? null : JSON.parse(raw);
    } catch {
        return null;
    }
}

function write(key: string, value: unknown, storage: ReaderStorage | undefined): void {
    try {
        storage?.setItem(key, JSON.stringify(value));
    } catch {
        // Full or blocked storage: the tool works, it just starts fresh next time.
    }
}

function oneOf<T extends string>(values: readonly T[], value: unknown, fallback: T): T {
    return values.find((candidate) => candidate === value) ?? fallback;
}

/** `null` when nothing was kept. A field that cannot be read falls back on its own. */
export function readSettings(
    storage: ReaderStorage | undefined = browserStorage(),
): ReaderSettings | null {
    const value = read(SETTINGS_KEY, storage);

    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return null;
    }

    const record = value as Record<string, unknown>;

    return {
        wpm:
            typeof record.wpm === "number" && Number.isFinite(record.wpm)
                ? clampWpm(record.wpm)
                : DEFAULT_SETTINGS.wpm,
        words: oneOf(WORDS_AT_A_TIME, record.words, DEFAULT_SETTINGS.words),
        size: oneOf(READER_SIZES, record.size, DEFAULT_SETTINGS.size),
        warmUp: oneOf(WARM_UPS, record.warmUp, DEFAULT_SETTINGS.warmUp),
        smartPauses:
            typeof record.smartPauses === "boolean"
                ? record.smartPauses
                : DEFAULT_SETTINGS.smartPauses,
    };
}

export function writeSettings(
    settings: ReaderSettings,
    storage: ReaderStorage | undefined = browserStorage(),
): void {
    write(SETTINGS_KEY, settings, storage);
}

/** FNV-1a over the text, plus its length. Enough to tell twenty texts apart. */
export function fingerprint(text: string): string {
    let hash = 0x811c9dc5;

    for (let index = 0; index < text.length; index += 1) {
        hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
    }

    return `${(hash >>> 0).toString(16)}-${text.length}`;
}

type Place = readonly [id: string, word: number];

function readPlaces(storage: ReaderStorage | undefined): Place[] {
    const value = read(PLACES_KEY, storage);

    return Array.isArray(value)
        ? value.filter(
              (entry): entry is Place =>
                  Array.isArray(entry) &&
                  typeof entry[0] === "string" &&
                  Number.isInteger(entry[1]) &&
                  entry[1] >= 0,
          )
        : [];
}

/** The word a text was left at, or 0. */
export function readPlace(
    text: string,
    storage: ReaderStorage | undefined = browserStorage(),
): number {
    const id = fingerprint(text);

    return readPlaces(storage).find(([known]) => known === id)?.[1] ?? 0;
}

/** Keeps a place; word 0 forgets it, so a finished text starts over. */
export function writePlace(
    text: string,
    word: number,
    storage: ReaderStorage | undefined = browserStorage(),
): void {
    const id = fingerprint(text);
    const others = readPlaces(storage).filter(([known]) => known !== id);
    const next: Place[] = word > 0 ? [[id, word], ...others] : others;

    write(PLACES_KEY, next.slice(0, MAX_PLACES), storage);
}
