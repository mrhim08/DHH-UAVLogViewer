import { Cartesian3, Matrix4, SceneMode } from "cesium";

// Closer than this to the flat ground the globe paints black: the near plane is 0.1 m and tiles of level 29
// and deeper are not drawn. Cesium's ground atmosphere gives NaN higher up, to about 0.45 m, where a float32
// terrain vertex meets the camera: that one is the build's (scripts/ground-atmosphere-guard.mjs).
export const GROUND_CLEARANCE = 0.3; // meters

// Per component, absolute: a relative one would allow meters at earth-sized coordinates
const POSITION_TOLERANCE = 1e-6; // meters

const direction = new Cartesian3();

// Per scene: `held`, and a copy of camera.position as keepOffGround left it (Cesium changes that object
// in place, so a kept reference would always compare equal)
const states = new WeakMap();

// One step for a camera `height` above the ground (negative: below it) that has been moved `held` along
// the local up and not given back. Where it would be without that (`virtual`) decides: `clearance` or
// more off the ground, all of `held` is given back, which is how a camera carried by the vehicle crosses
// the ground; nearer, the camera goes to `clearance` on the side it is on, unless it is 1 cm or less from
// there. That dead band keeps a camera just placed there still, and keeps the push 1 cm from where it is
// given back, so a height that wavers by millimeters there does not move the camera every frame. A
// height of NaN or undefined fails every comparison: it moves nothing and keeps `held`.
export function clearanceStep(height, held, clearance = GROUND_CLEARANCE) {
    const virtual = height - held;
    if (Math.abs(virtual) >= clearance) {
        return { move: 0 - held, held: 0 }; // not -held: that is -0 when nothing is held
    }
    const edge = height < 0 ? -clearance : clearance;
    const away = edge - height;
    const move = Math.abs(away) > 0.01 ? away : 0;
    return { move, held: held + move };
}

export function keepOffGround(scene) {
    let state = states.get(scene);
    if (!state) {
        state = { held: 0, position: undefined };
        states.set(scene, state);
    }
    if (scene.mode !== SceneMode.SCENE3D) {
        state.held = 0;
        return;
    }
    const { camera, globe } = scene;
    // Cesium's EntityView keeps camera.position across frames, so what was moved stays in it until given
    // back; if something else moved the camera (the user, a flight, a new view), nothing is held any more.
    // Not an exact compare: Cesium reads the camera's heading every frame for camera.changed, which sets its
    // frame to east-north-up and back and leaves camera.position a few nanometers off
    if (
        !Cartesian3.equalsEpsilon(
            camera.position,
            state.position,
            0,
            POSITION_TOLERANCE,
        )
    ) {
        state.held = 0;
    }
    const height =
        camera.positionCartographic.height -
        (globe.getHeight(camera.positionCartographic) ?? 0);
    const step = clearanceStep(height, state.held);
    if (step.move !== 0) {
        globe.ellipsoid.geodeticSurfaceNormal(camera.positionWC, direction);
        // camera.move takes its direction in the camera's reference frame; left as that frame has it (not
        // normalized), so a frame with a scale still moves the camera `step.move` in the world
        Matrix4.multiplyByPointAsVector(
            camera.inverseTransform,
            direction,
            direction,
        );
        camera.move(direction, step.move);
    }
    state.held = step.held;
    state.position = Cartesian3.clone(camera.position, state.position);
}
