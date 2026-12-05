"use client";

import { useSyncExternalStore } from "react";

// Whether full screen is allowed does not change during a visit.
const subscribeNever = () => () => {};

/**
 * Whether the page may go full screen. iPhone Safari has no Fullscreen API,
 * and an iframe without permission reports `false`. The server assumes it
 * can, so a desktop never flashes the notice on hydration.
 */
export function useFullscreenEnabled(): boolean {
    return useSyncExternalStore(
        subscribeNever,
        () => document.fullscreenEnabled === true,
        () => true,
    );
}
