import type { RasterFormat } from "@/modules/tools/types";
import type { Rect } from "@/modules/tools/types/regions";

export type Point = { readonly x: number; readonly y: number };

export const MARK_KINDS = [
    "arrow",
    "box",
    "highlight",
    "text",
    "step",
    "pen",
    "blur",
    "pixelate",
    "spotlight",
] as const;

export type MarkKind = (typeof MARK_KINDS)[number];

/** Marks that are a rectangle, and so are resized from their corners. */
export const AREA_KINDS = ["box", "highlight", "blur", "pixelate", "spotlight"] as const;

export type AreaKind = (typeof AREA_KINDS)[number];

export const EDITOR_TOOLS = ["select", ...MARK_KINDS, "crop"] as const;

export type EditorTool = (typeof EDITOR_TOOLS)[number];

export const MARK_SIZES = ["small", "medium", "large"] as const;

export type MarkSize = (typeof MARK_SIZES)[number];

type MarkBase = {
    readonly id: string;
    readonly size: MarkSize;
    /** `#rrggbb`. Blur, pixelate and spotlight ignore it. */
    readonly color: string;
};

/** Every position is in the picture's own pixels, so a crop or a new frame moves nothing. */
export type Mark =
    | (MarkBase & { readonly kind: "arrow"; readonly from: Point; readonly to: Point })
    | (MarkBase & Rect & { readonly kind: AreaKind })
    | (MarkBase & Point & { readonly kind: "text"; readonly text: string })
    | (MarkBase & Point & { readonly kind: "step" })
    | (MarkBase & { readonly kind: "pen"; readonly points: readonly Point[] });

export type AreaMark = Extract<Mark, { kind: AreaKind }>;

/** What undo steps through. The frame around the picture is a setting and stays out of it. */
export type EditorDocument = {
    readonly marks: readonly Mark[];
    /** `null` for the whole picture. */
    readonly crop: Rect | null;
};

export const BACKDROPS = [
    "none",
    "clear",
    "violet",
    "sunset",
    "ocean",
    "forest",
    "candy",
    "slate",
    "sand",
    "custom",
] as const;

export type Backdrop = (typeof BACKDROPS)[number];

export const WINDOW_FRAMES = ["none", "browser", "window", "phone"] as const;

export type WindowFrame = (typeof WINDOW_FRAMES)[number];

export const ASPECTS = ["auto", "16:9", "4:3", "1:1", "4:5"] as const;

export type Aspect = (typeof ASPECTS)[number];

export type SceneStyle = {
    readonly backdrop: Backdrop;
    /** Used by the `custom` backdrop. */
    readonly backdropColor: string;
    /** 0–100 each. */
    readonly padding: number;
    readonly radius: number;
    readonly shadow: number;
    readonly frame: WindowFrame;
    readonly darkFrame: boolean;
    /** Shown in the browser frame's address bar. */
    readonly address: string;
    readonly aspect: Aspect;
};

export const SCREENSHOT_FORMATS = [
    "png",
    "jpeg",
    "webp",
] as const satisfies readonly RasterFormat[];

export type ScreenshotFormat = (typeof SCREENSHOT_FORMATS)[number];

export const SCREENSHOT_SCALES = ["1", "2"] as const;

export type ScreenshotScale = (typeof SCREENSHOT_SCALES)[number];

export type ScreenshotOutput = {
    readonly format: ScreenshotFormat;
    /** 10–100. Ignored by PNG. */
    readonly quality: number;
    readonly scale: ScreenshotScale;
};
