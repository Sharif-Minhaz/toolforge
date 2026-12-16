const ORIENTATION_TAG = 0x0112;
const SHORT_TYPE = 3;

/**
 * A TIFF holding one tag, the orientation, and nothing else: 26 bytes that
 * keep a sideways phone photo upright without a single other field.
 */
export function buildOrientationTiff(orientation: number): Uint8Array<ArrayBuffer> {
    const tiff = new Uint8Array(26);
    const view = new DataView(tiff.buffer);

    tiff.set([0x4d, 0x4d, 0x00, 0x2a]); // "MM", 42: big-endian TIFF
    view.setUint32(4, 8); // IFD0 straight after the header
    view.setUint16(8, 1); // one entry
    view.setUint16(10, ORIENTATION_TAG);
    view.setUint16(12, SHORT_TYPE);
    view.setUint32(14, 1); // count
    view.setUint16(18, orientation); // value, left-justified in the four bytes
    view.setUint32(22, 0); // no next IFD

    return tiff;
}
