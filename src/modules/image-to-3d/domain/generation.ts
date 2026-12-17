import {
    checkImageFile,
    type ImageFileCheck,
    type ImageFileFacts,
} from "@/modules/tools/domain/image-file";

import { MAX_UPLOAD_BYTES, UPLOAD_EDGE, UPLOAD_IMAGE_TYPES } from "./constants";

/**
 * The upload gate, shared by the island and the action. The island checks so
 * the button can say why it is off; the action checks again because the island
 * is one devtools edit away.
 */
export function checkUploadImage(
    file: ImageFileFacts,
): ImageFileCheck<(typeof UPLOAD_IMAGE_TYPES)[number]> {
    return checkImageFile(file, { allowedTypes: UPLOAD_IMAGE_TYPES, maxBytes: MAX_UPLOAD_BYTES });
}

/**
 * The size the browser downsizes to before uploading: longest edge at most
 * `UPLOAD_EDGE`, never enlarged, never below a pixel.
 */
export function uploadSize(width: number, height: number): { width: number; height: number } {
    const scale = Math.min(1, UPLOAD_EDGE / Math.max(width, height));

    return {
        width: Math.max(1, Math.round(width * scale)),
        height: Math.max(1, Math.round(height * scale)),
    };
}
