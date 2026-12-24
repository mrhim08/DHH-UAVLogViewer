import { EllipsoidTerrainProvider, SceneMode } from "cesium";
import { keepOffGround } from "./groundClearance.js";

// Cesium's Scene.initializeFrame sets scene._cameraUnderground from scene._globeHeight BEFORE anything moves
// the camera in the frame (the tracked vehicle's clock tick, keepOffGround), and a frame drawn with the flag
// false while the camera is under the ground draws no tile. With the camera under the flat ground, the tile
// height callback that initializeFrame registers also writes to _globeHeight a height picked on a coarse tile
// (measured: -56992 m, -6156 m where the ground is at 0), so the flag stays false. This writes both private
// fields for where the camera really is. The build stops when the sha256 of the whole Scene.js is not that of
// Cesium 1.146, which this was checked with (scripts/underground-sync-guard.mjs).

// scenes already warned about, so a changed Cesium is said once and not every frame
const warned = new WeakSet();

// true when the flag was wrong (the frame must be drawn again)
export function syncUnderground(scene) {
    const { camera, globe } = scene;
    if (scene.mode !== SceneMode.SCENE3D || !globe || globe.show === false) {
        return false;
    }
    const position = camera.positionCartographic;
    if (!position) {
        return false;
    }
    if (!("_globeHeight" in scene) || !("_cameraUnderground" in scene)) {
        if (!warned.has(scene)) {
            warned.add(scene);
            console.warn(
                "underground sync: Cesium's scene has no _globeHeight or _cameraUnderground; a camera under the ground can draw nothing",
            );
        }
        return false;
    }
    const ground =
        globe.terrainProvider instanceof EllipsoidTerrainProvider
            ? 0
            : globe.getHeight(position);
    if (ground === undefined) {
        return false;
    }
    const under = position.height < ground;
    const wrong = scene._cameraUnderground !== under;
    scene._globeHeight = ground;
    scene._cameraUnderground = under;
    return wrong;
}

// scene.preRender: the camera is where it will be drawn once keepOffGround has had its say
export function beforeRender(scene) {
    keepOffGround(scene);
    if (syncUnderground(scene)) {
        scene.requestRender();
    }
}
