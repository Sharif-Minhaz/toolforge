import { z } from "zod";

import { SCREENSHOT_FORMATS } from "../types";

/**
 * `/tools/screenshot-editor?format=webp`. Marks are never carried in a link:
 * they describe one picture, which a link cannot hold.
 */
export const screenshotSearchParamsSchema = z.object({
    format: z.enum(SCREENSHOT_FORMATS).optional().catch(undefined),
});
