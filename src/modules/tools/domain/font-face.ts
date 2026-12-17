/**
 * The typeface itself, out of the family list `next/font` hands over.
 *
 * The list ends in a stand-in built from the device's own Arial.
 * `document.fonts.load` waits for every face it is given and rejects when one is
 * missing, so asking for the whole list fails wherever Arial is not installed.
 */
export function ownFace(family: string): string {
    return family.split(",")[0].trim();
}
