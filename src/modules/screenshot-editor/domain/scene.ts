import type { Rect } from "@/modules/tools/types/regions";
import type { Aspect, Point, SceneStyle } from "../types";
import { MAX_SCENE_EDGE, MAX_SCENE_PIXELS } from "./constants";
import type { Size } from "./marks";

/** Where everything goes, in the picture's own pixels. */
export type ScenePlan = Size & {
    /** The picture with its window bar or phone rim. The shadow falls from this. */
    readonly card: Rect;
    readonly picture: Rect;
    readonly radius: number;
    /** The height of a window or browser bar, or 0. */
    readonly bar: number;
    readonly shadow: number;
};

/** The picture alone, whatever the style says: what cropping is done on. */
export const BARE = { backdrop: "none", frame: "none", aspect: "auto" } as const;

const RATIO: Record<Exclude<Aspect, "auto">, number> = {
    "16:9": 16 / 9,
    "4:3": 4 / 3,
    "1:1": 1,
    "4:5": 4 / 5,
};

/**
 * Lays the scene out. A fixed shape is reached by adding background and never
 * by cutting the picture, so nothing the reader marked can fall outside it.
 */
export function planScene(size: Size, style: SceneStyle): ScenePlan {
    const longest = Math.max(size.width, size.height);
    const open = style.backdrop !== "none";
    const bar =
        style.frame === "browser" || style.frame === "window"
            ? Math.round(Math.max(18, size.width * (style.frame === "browser" ? 0.045 : 0.032)))
            : 0;
    const rim = style.frame === "phone" ? Math.round(Math.min(size.width, size.height) * 0.035) : 0;
    const card = { width: size.width + rim * 2, height: size.height + bar + rim * 2 };
    const padding = open ? Math.round((style.padding / 100) * longest * 0.2) : 0;
    const least = { width: card.width + padding * 2, height: card.height + padding * 2 };
    const ratio = style.aspect === "auto" || !open ? null : RATIO[style.aspect];
    const width = ratio === null ? least.width : Math.max(least.width, least.height * ratio);
    const height = ratio === null ? least.height : Math.max(least.height, least.width / ratio);
    const scene = { width: Math.round(width), height: Math.round(height) };
    const x = Math.round((scene.width - card.width) / 2);
    const y = Math.round((scene.height - card.height) / 2);
    const round = (style.radius / 100) * longest * 0.05;

    return {
        ...scene,
        card: { x, y, ...card },
        picture: { x: x + rim, y: y + rim + bar, width: size.width, height: size.height },
        // A phone's corners are its own, whatever the slider says.
        radius:
            style.frame === "phone"
                ? Math.min(card.width, card.height) * 0.11
                : open || style.frame !== "none"
                  ? round
                  : 0,
        bar,
        shadow: open ? (style.shadow / 100) * longest * 0.06 : 0,
    };
}

/** From the picture's pixels to the scene's, and back. `visible` is the part a crop leaves. */
export function toScene(plan: ScenePlan, visible: Rect, point: Point): Point {
    return {
        x: plan.picture.x + point.x - visible.x,
        y: plan.picture.y + point.y - visible.y,
    };
}

export function toPicture(plan: ScenePlan, visible: Rect, point: Point): Point {
    return {
        x: visible.x + point.x - plan.picture.x,
        y: visible.y + point.y - plan.picture.y,
    };
}

/** The wanted enlargement, or the most a browser can draw. */
export function safeScale(plan: Size, wanted: number): number {
    return Math.min(
        wanted,
        MAX_SCENE_EDGE / Math.max(plan.width, plan.height),
        Math.sqrt(MAX_SCENE_PIXELS / (plan.width * plan.height)),
    );
}
