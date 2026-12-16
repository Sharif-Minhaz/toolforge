"use client";

import { useRef, useState } from "react";

import {
    canRedo,
    canUndo,
    commit,
    redo,
    startHistory,
    undo,
    type History,
} from "@/modules/tools/domain/history";
import type { EditorDocument } from "../types";

const EMPTY: EditorDocument = { marks: [], crop: null };

type EditorHistory = {
    /** What is on screen, a drag in progress included. */
    readonly document: EditorDocument;
    /** Shows a change without recording it. A drag is a hundred of these and one undo step. */
    readonly preview: (next: EditorDocument) => void;
    /** Records whatever `preview` last showed. */
    readonly settle: () => void;
    readonly change: (edit: (current: EditorDocument) => EditorDocument) => void;
    /** Drops what `preview` showed. */
    readonly cancel: () => void;
    readonly reset: () => void;
    readonly undo: (() => void) | null;
    readonly redo: (() => void) | null;
};

/**
 * The editor's undo. Anything a gesture has in flight is recorded before the
 * next change, so an undo pressed straight after a colour edit undoes the edit.
 */
export function useEditorHistory(): EditorHistory {
    const [history, setHistory] = useState<History<EditorDocument>>(() => startHistory(EMPTY));
    const [live, setLive] = useState<EditorDocument | null>(null);
    // Two events can land before a render; the second has to see the first.
    const pending = useRef<EditorDocument | null>(null);

    function show(next: EditorDocument | null) {
        pending.current = next;
        setLive(next);
    }

    function update(step: (current: History<EditorDocument>) => History<EditorDocument>) {
        const unsaved = pending.current;

        show(null);
        setHistory((current) => step(unsaved === null ? current : commit(current, unsaved)));
    }

    return {
        document: live ?? history.present,
        preview: show,
        settle: () => update((current) => current),
        change: (edit) => update((current) => commit(current, edit(current.present))),
        cancel: () => show(null),
        reset: () => {
            show(null);
            setHistory(startHistory(EMPTY));
        },
        undo: live !== null || canUndo(history) ? () => update(undo) : null,
        redo: live === null && canRedo(history) ? () => update(redo) : null,
    };
}
