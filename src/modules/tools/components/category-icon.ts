import {
    IconAi,
    IconCalculator,
    IconCode,
    IconDeviceDesktop,
    IconPhoto,
    IconShieldLock,
    IconTypography,
    IconWorld,
    type Icon,
} from "@tabler/icons-react";

import type { ToolCategory } from "../types";

/** One glyph per category, shared by the overview grid and the sidebar. */
export const CATEGORY_ICON: Record<ToolCategory, Icon> = {
    images: IconPhoto,
    ai: IconAi,
    text: IconTypography,
    calculators: IconCalculator,
    internet: IconWorld,
    security: IconShieldLock,
    devices: IconDeviceDesktop,
    developer: IconCode,
};
