import type { Vector3 } from "../types";

/**
 * Where the photo was taken from.
 *
 * Six numbers, which is what a product photo needs: cameras are held level, so
 * there is no roll, and lens distortion is far below the model's error in
 * drawing a box. Picture coordinates are thousandths of the picture's *longer*
 * side on both axes, so a circle stays round whatever the photo's shape.
 */
export type PhotoCamera = {
    /** Radians the camera has walked round from the object's front, toward +x. */
    readonly yaw: number;
    /** Radians it looks down. */
    readonly pitch: number;
    /** One over the distance to the pivot, in 1/cm: how strong the perspective is. */
    readonly nearness: number;
    /** Picture units per centimetre at the pivot. */
    readonly scale: number;
    /** Where the pivot falls in the picture. */
    readonly x: number;
    readonly y: number;
    /** Height of the point the camera turns about, in centimetres, on the centre line. */
    readonly pivot: number;
};

/**
 * The camera as a function from a place on the object to `[across, down, toward
 * the camera in cm]`. Made once for many points: the fit asks for millions, and
 * most of the work is the four sines.
 */
export function projector(camera: PhotoCamera): (point: Vector3) => Vector3 {
    const [cy, sy] = [Math.cos(camera.yaw), Math.sin(camera.yaw)];
    const [cp, sp] = [Math.cos(camera.pitch), Math.sin(camera.pitch)];

    return ([px, py, pz]) => {
        const height = py - camera.pivot;
        const across = px * cy - pz * sy;
        const forward = px * sy + pz * cy;
        const up = height * cp - forward * sp;
        const toward = height * sp + forward * cp;
        // A part behind the camera would flip; held just in front of it instead.
        const magnify = camera.scale / Math.max(0.15, 1 - camera.nearness * toward);

        return [camera.x + across * magnify, camera.y - up * magnify, toward];
    };
}

export function projectPoint(camera: PhotoCamera, point: Vector3): Vector3 {
    return projector(camera)(point);
}
