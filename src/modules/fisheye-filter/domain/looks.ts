import type { Lens, LookId } from "../types";
import { DEFAULT_LENS } from "./constants";

/** What a look sets. The middle of the bend and the surround stay as the reader left them. */
type LookSettings = Omit<Lens, "mode" | "x" | "y" | "surround">;

const plain: LookSettings = {
    strength: DEFAULT_LENS.strength,
    zoom: DEFAULT_LENS.zoom,
    projection: DEFAULT_LENS.projection,
    frame: DEFAULT_LENS.frame,
    vignette: DEFAULT_LENS.vignette,
    fringe: DEFAULT_LENS.fringe,
};

export const LOOKS: Record<LookId, LookSettings> = {
    wide: { ...plain, strength: 35 },
    action: { ...plain, strength: 60 },
    skate: { ...plain, strength: 82, projection: "equisolid", vignette: 35, fringe: 15 },
    ball: { ...plain, strength: 95, projection: "orthographic", frame: "circle" },
    peephole: { ...plain, strength: 90, frame: "circle", vignette: 70, fringe: 40 },
    doorcam: { ...plain, strength: 75, projection: "stereographic", vignette: 55 },
};

export function applyLook(lens: Lens, id: LookId): Lens {
    return { ...lens, ...LOOKS[id], mode: "add" };
}

/** The look a lens still matches, or `null` once a control has moved off it. */
export function lookOf(lens: Lens): LookId | null {
    if (lens.mode !== "add") {
        return null;
    }

    const match = (Object.entries(LOOKS) as [LookId, LookSettings][]).find(([, settings]) =>
        (Object.keys(settings) as (keyof LookSettings)[]).every(
            (key) => settings[key] === lens[key],
        ),
    );

    return match?.[0] ?? null;
}
