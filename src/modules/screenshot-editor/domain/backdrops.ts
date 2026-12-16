import type { Backdrop } from "../types";
import type { Size } from "./marks";

type Gradient = { readonly angle: number; readonly stops: readonly string[] };

export type GradientBackdrop = Exclude<Backdrop, "none" | "clear" | "custom">;

/* Paint behind the reader's picture, the same in both themes, so raw colours. */
export const GRADIENTS: Record<GradientBackdrop, Gradient> = {
    violet: { angle: 135, stops: ["#8b5cf6", "#6366f1", "#22d3ee"] },
    sunset: { angle: 135, stops: ["#f97316", "#ec4899", "#8b5cf6"] },
    ocean: { angle: 160, stops: ["#0ea5e9", "#1e40af"] },
    forest: { angle: 135, stops: ["#a3e635", "#059669"] },
    candy: { angle: 120, stops: ["#fbcfe8", "#c4b5fd", "#a5f3fc"] },
    slate: { angle: 160, stops: ["#475569", "#0f172a"] },
    sand: { angle: 135, stops: ["#fef3c7", "#fdba74"] },
};

export function isGradient(backdrop: Backdrop): backdrop is GradientBackdrop {
    return backdrop in GRADIENTS;
}

export function gradientCss({ angle, stops }: Gradient): string {
    return `linear-gradient(${angle}deg, ${stops.join(", ")})`;
}

/**
 * The line CSS draws `linear-gradient(angle)` along, so the canvas paints what
 * the tile showed: through the middle, and long enough that the corners get
 * exactly the first and last colour.
 */
export function gradientLine(angle: number, { width, height }: Size) {
    const turn = (angle * Math.PI) / 180;
    const x = Math.sin(turn);
    const y = -Math.cos(turn);
    const half = (Math.abs(width * x) + Math.abs(height * y)) / 2;

    return {
        x0: width / 2 - x * half,
        y0: height / 2 - y * half,
        x1: width / 2 + x * half,
        y1: height / 2 + y * half,
    };
}
