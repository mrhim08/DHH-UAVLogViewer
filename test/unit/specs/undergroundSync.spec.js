import {
    Camera,
    Cartesian3,
    Ellipsoid,
    EllipsoidTerrainProvider,
    GeographicProjection,
    SceneMode,
    Transforms,
} from "cesium";
import {
    beforeRender,
    syncUnderground,
} from "@/features/scene/lib/undergroundSync.js";

// Cesium's Scene.initializeFrame sets scene._cameraUnderground from scene._globeHeight BEFORE anything
// moves the camera in the frame (the tracked vehicle's clock tick, keepOffGround), and a frame with the
// camera under the ground draws no tile. syncUnderground writes both private fields for where the camera
// really is; beforeRender is the scene.preRender listener that runs it right after keepOffGround.

const LON = 8;
const LAT = 47;
// where the app follows the vehicle from: 5 m east of it and 3 m up (CesiumViewer.vue, FOLLOW_VIEW_FROM)
const FOLLOW_VIEW_FROM = new Cartesian3(5, 0, 3);
const ellipsoid = Ellipsoid.WGS84;
// what the fields hold before a call, so a test sees whether the call wrote them
const STALE_HEIGHT = -6156.2135567284;

// a scene with the fields Cesium has, a camera at `height` and real terrain whose ground is `ground`
function fakeScene({
    height = 10,
    ground = 0,
    under = false,
    mode = SceneMode.SCENE3D,
} = {}) {
    return {
        mode,
        camera: { positionCartographic: { height } },
        globe: {
            show: true,
            terrainProvider: {},
            getHeight: vi.fn(() => ground),
        },
        _globeHeight: STALE_HEIGHT,
        _cameraUnderground: under,
        requestRender: vi.fn(),
    };
}

// the same without the two private fields
function sceneWithout(...names) {
    const scene = fakeScene();
    for (const name of names) {
        delete scene[name];
    }
    return scene;
}

const written = (scene) => ({
    globeHeight: scene._globeHeight,
    under: scene._cameraUnderground,
});

describe("syncUnderground writes the two fields for where the camera is", () => {
    test.each([
        ["below the ground", -0.35, 0, true],
        ["above the ground", 0.35, 0, false],
        ["exactly on the ground: not under it, as in Cesium", 0, 0, false],
        ["below a ground that is itself under the ellipsoid", -9, -5, true],
        ["above a ground that is itself under the ellipsoid", -3, -5, false],
        ["above a high ground", 120, 100, false],
        ["below a high ground", 80, 100, true],
    ])("%s", (_, height, ground, under) => {
        const scene = fakeScene({ height, ground });
        syncUnderground(scene);
        expect(scene._globeHeight).toBe(ground);
        expect(scene._cameraUnderground).toBe(under);
    });

    test("asks the globe for the height under the camera's own cartographic position", () => {
        const scene = fakeScene({ height: 3, ground: 1 });
        syncUnderground(scene);
        expect(scene.globe.getHeight).toHaveBeenCalledWith(
            scene.camera.positionCartographic,
        );
    });
});

describe("syncUnderground's return value", () => {
    test("is true when the flag was wrong: it was false and the camera is under", () => {
        const scene = fakeScene({ height: -1, under: false });
        expect(syncUnderground(scene)).toBe(true);
    });

    test("is true when the flag was wrong: it was true and the camera is above", () => {
        const scene = fakeScene({ height: 1, under: true });
        expect(syncUnderground(scene)).toBe(true);
        expect(scene._cameraUnderground).toBe(false);
    });

    test("is false when the flag was right and the camera is under", () => {
        const scene = fakeScene({ height: -1, under: true });
        expect(syncUnderground(scene)).toBe(false);
    });

    test("is false when the flag was right and the camera is above", () => {
        const scene = fakeScene({ height: 1, under: false });
        expect(syncUnderground(scene)).toBe(false);
    });

    test("is false but still writes the height when only the height was off", () => {
        const scene = fakeScene({ height: 1, ground: 0.5, under: false });
        expect(syncUnderground(scene)).toBe(false);
        expect(scene._globeHeight).toBe(0.5);
    });

    test("is false the second time with the same camera", () => {
        const scene = fakeScene({ height: -1, under: false });
        expect(syncUnderground(scene)).toBe(true);
        expect(syncUnderground(scene)).toBe(false);
    });
});

describe("syncUnderground over an ellipsoid terrain", () => {
    // on the plain ellipsoid Cesium draws the far side of the earth with coarse tiles, and the height it
    // picks on them is far from the ground at the camera (measured: -56992.14 and -6156.21)
    const flat = (height, picked) => {
        const scene = fakeScene({ height, ground: picked });
        scene.globe.terrainProvider = new EllipsoidTerrainProvider();
        return scene;
    };

    test.each([
        ["a negative one", -6156.2135567284],
        ["a very negative one", -56992.14],
        ["a positive one", 4000],
    ])("takes the ground as 0 whatever the globe picked: %s", (_, picked) => {
        const scene = flat(-0.35, picked);
        expect(syncUnderground(scene)).toBe(true);
        expect(scene._globeHeight).toBe(0);
        expect(scene._cameraUnderground).toBe(true);
    });

    test("a camera 5 m up is not under the ground even if the globe picked -6156 m", () => {
        const scene = flat(5, -6156.2135567284);
        scene._cameraUnderground = true;
        expect(syncUnderground(scene)).toBe(true);
        expect(scene._globeHeight).toBe(0);
        expect(scene._cameraUnderground).toBe(false);
    });

    test("a camera at -3000 m is under the ground even if the globe picked -6156 m", () => {
        const scene = flat(-3000, -6156.2135567284);
        syncUnderground(scene);
        expect(scene._cameraUnderground).toBe(true);
    });
});

describe("syncUnderground over a terrain it cannot read", () => {
    test("writes nothing and returns false when the globe has no height there", () => {
        const scene = fakeScene({ height: -1, under: false });
        scene.globe.getHeight = vi.fn(() => undefined);
        expect(syncUnderground(scene)).toBe(false);
        expect(written(scene)).toEqual({
            globeHeight: STALE_HEIGHT,
            under: false,
        });
    });
});

describe("syncUnderground leaves a scene alone", () => {
    const cases = [
        ["not in 3D: 2D", { mode: SceneMode.SCENE2D }],
        ["not in 3D: Columbus view", { mode: SceneMode.COLUMBUS_VIEW }],
        ["not in 3D: morphing", { mode: SceneMode.MORPHING }],
    ];

    test.each(cases)("%s", (_, options) => {
        const scene = fakeScene({ height: -1, ...options });
        expect(syncUnderground(scene)).toBe(false);
        expect(written(scene)).toEqual({
            globeHeight: STALE_HEIGHT,
            under: false,
        });
        expect(scene.globe.getHeight).not.toHaveBeenCalled();
    });

    test("without a globe", () => {
        const scene = fakeScene({ height: -1 });
        delete scene.globe;
        expect(syncUnderground(scene)).toBe(false);
        expect(written(scene)).toEqual({
            globeHeight: STALE_HEIGHT,
            under: false,
        });
    });

    test("with the globe hidden", () => {
        const scene = fakeScene({ height: -1 });
        scene.globe.show = false;
        expect(syncUnderground(scene)).toBe(false);
        expect(written(scene)).toEqual({
            globeHeight: STALE_HEIGHT,
            under: false,
        });
        expect(scene.globe.getHeight).not.toHaveBeenCalled();
    });

    test("when the camera has no cartographic position", () => {
        const scene = fakeScene({ height: -1 });
        scene.camera.positionCartographic = undefined;
        expect(syncUnderground(scene)).toBe(false);
        expect(written(scene)).toEqual({
            globeHeight: STALE_HEIGHT,
            under: false,
        });
    });
});

// Cesium renaming _globeHeight or _cameraUnderground must not make the fix add properties nothing reads
describe("syncUnderground when Cesium no longer has a private field", () => {
    let warn;
    beforeEach(() => {
        warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    });
    afterEach(() => {
        vi.restoreAllMocks();
    });

    test.each([
        ["_globeHeight", ["_globeHeight"]],
        ["_cameraUnderground", ["_cameraUnderground"]],
        ["both", ["_globeHeight", "_cameraUnderground"]],
    ])("without %s: returns false and adds no property", (_, names) => {
        const scene = sceneWithout(...names);
        const keys = Object.keys(scene).sort();
        expect(syncUnderground(scene)).toBe(false);
        expect(Object.keys(scene).sort()).toEqual(keys);
        for (const name of names) {
            expect(name in scene).toBe(false);
        }
    });

    test("without _globeHeight: the other field is not written either", () => {
        const scene = sceneWithout("_globeHeight");
        // under the ground, flag false: a write would make it true
        scene.camera.positionCartographic.height = -1;
        scene._cameraUnderground = false;
        syncUnderground(scene);
        expect(scene._cameraUnderground).toBe(false);
    });

    test("without _cameraUnderground: _globeHeight is not written either", () => {
        const scene = sceneWithout("_cameraUnderground");
        syncUnderground(scene);
        expect(scene._globeHeight).toBe(STALE_HEIGHT);
    });

    test("warns exactly once for the scene, however often it is called", () => {
        const scene = sceneWithout("_cameraUnderground");
        syncUnderground(scene);
        syncUnderground(scene);
        syncUnderground(scene);
        expect(warn).toHaveBeenCalledTimes(1);
    });

    test("warns separately for another scene", () => {
        const first = sceneWithout("_globeHeight");
        const second = sceneWithout("_globeHeight");
        syncUnderground(first);
        syncUnderground(second);
        syncUnderground(first);
        syncUnderground(second);
        expect(warn).toHaveBeenCalledTimes(2);
    });

    test("the warning names a private field", () => {
        syncUnderground(sceneWithout("_globeHeight"));
        expect(String(warn.mock.calls[0][0])).toMatch(
            /_globeHeight|_cameraUnderground/,
        );
    });

    test("does not warn for a scene that has both fields", () => {
        syncUnderground(fakeScene({ height: -1 }));
        syncUnderground(fakeScene({ height: 1 }));
        expect(warn).not.toHaveBeenCalled();
    });

    test("does not warn for a scene that is not in 3D", () => {
        syncUnderground(fakeScene({ mode: SceneMode.SCENE2D }));
        expect(warn).not.toHaveBeenCalled();
    });
});

// ---- beforeRender with Cesium's own Camera locked on a vehicle ----

// a scene as Cesium's CameraSpec builds one, with a globe whose ground is at `ground`, plus the fields
function cameraScene(ground = 0) {
    const scene = {
        mode: SceneMode.SCENE3D,
        canvas: { clientWidth: 512, clientHeight: 384 },
        drawingBufferWidth: 512,
        drawingBufferHeight: 384,
        mapProjection: new GeographicProjection(ellipsoid),
        ellipsoid,
        globe: {
            ellipsoid,
            show: true,
            terrainProvider: {},
            getHeight: () => ground,
        },
        _globeHeight: ground,
        _cameraUnderground: false,
        requestRender: vi.fn(),
    };
    scene.camera = new Camera(scene);
    scene.camera.changed.addEventListener(() => {});
    return scene;
}

// the vehicle for a camera whose natural height (where the vehicle alone puts it) is `natural`
const vehicleAt = (natural) =>
    Cartesian3.fromDegrees(LON, LAT, natural - FOLLOW_VIEW_FROM.z);

// the camera locked on the vehicle at FOLLOW_VIEW_FROM, as EntityView's first update puts it
function trackVehicle(natural) {
    const scene = cameraScene();
    scene.camera.lookAtTransform(
        Transforms.eastNorthUpToFixedFrame(vehicleAt(natural), ellipsoid),
        FOLLOW_VIEW_FROM,
    );
    return scene;
}

// one frame in CesiumWidget.render's order: scene.initializeFrame (which, here, is where the flag has
// just been computed from the camera as the last frame left it), clock.tick (EntityView.update: the
// camera's frame set to east-north-up at the vehicle, its position kept as it was), scene.render's
// preRender, which is what beforeRender is
function runFrame(scene, natural) {
    const { camera } = scene;
    camera.update(scene.mode);
    camera._updateCameraChanged();
    const position = Cartesian3.clone(camera.position);
    const direction = Cartesian3.clone(camera.direction);
    const up = Cartesian3.clone(camera.up);
    camera._setTransform(
        Transforms.eastNorthUpToFixedFrame(vehicleAt(natural), ellipsoid),
    );
    Cartesian3.clone(position, camera.position);
    Cartesian3.clone(direction, camera.direction);
    Cartesian3.clone(up, camera.up);
    Cartesian3.cross(direction, up, camera.right);
    beforeRender(scene);
}

const heightOf = (scene) => scene.camera.positionCartographic.height;

describe("beforeRender with Cesium's Camera locked on a vehicle that goes down", () => {
    // frame 1: 0.05 m, held at +0.30 (held 0.25). Frame 2: the vehicle 0.2 m lower puts the camera at
    // +0.10, keepOffGround holds it at +0.30 again (held 0.45). Frame 3: 0.2 m lower again, +0.10, and
    // keepOffGround gives all of what it held back: the camera ends 0.35 m under the ground, in the very
    // call the flag is to be right about
    test("the flag is true after the frame in which keepOffGround takes the camera under the ground", () => {
        const scene = trackVehicle(0.05);
        runFrame(scene, 0.05);
        expect(heightOf(scene)).toBeCloseTo(0.3, 4);
        expect(scene._cameraUnderground).toBe(false);
        runFrame(scene, -0.15);
        expect(heightOf(scene)).toBeCloseTo(0.3, 4);
        expect(scene._cameraUnderground).toBe(false);
        runFrame(scene, -0.35);
        expect(heightOf(scene)).toBeCloseTo(-0.35, 4);
        expect(scene._cameraUnderground).toBe(true);
        expect(scene._globeHeight).toBe(0);
    });

    test("asks for one more render in that frame and in no other", () => {
        const scene = trackVehicle(0.05);
        runFrame(scene, 0.05);
        runFrame(scene, -0.15);
        expect(scene.requestRender).not.toHaveBeenCalled();
        runFrame(scene, -0.35);
        expect(scene.requestRender).toHaveBeenCalledTimes(1);
        // standing still under the ground: the flag is right, nothing to ask for
        runFrame(scene, -0.35);
        runFrame(scene, -0.35);
        expect(scene.requestRender).toHaveBeenCalledTimes(1);
    });

    test("the flag goes back to false in the frame in which the camera comes up through the ground", () => {
        const scene = trackVehicle(-1.2);
        runFrame(scene, -1.2);
        expect(scene._cameraUnderground).toBe(true);
        scene.requestRender.mockClear();
        runFrame(scene, -0.2);
        runFrame(scene, 0.38);
        expect(heightOf(scene)).toBeCloseTo(0.38, 4);
        expect(scene._cameraUnderground).toBe(false);
        expect(scene.requestRender).toHaveBeenCalledTimes(1);
    });

    // what Cesium does: scene.postRender (this is its listener) runs after the tile height callbacks, which
    // on the ellipsoid have written the picked height of a coarse tile over _globeHeight
    test("syncUnderground after the frame puts _globeHeight back and keeps the flag", () => {
        const scene = trackVehicle(-1.2);
        runFrame(scene, -1.2);
        expect(scene._cameraUnderground).toBe(true);
        scene.requestRender.mockClear();
        scene._globeHeight = STALE_HEIGHT;
        expect(syncUnderground(scene)).toBe(false);
        expect(scene._globeHeight).toBe(0);
        expect(scene._cameraUnderground).toBe(true);
        runFrame(scene, -1.2);
        expect(scene.requestRender).not.toHaveBeenCalled();
    });

    // a frame that is not drawn has no postRender: _globeHeight is what the tiles left, the flag is what
    // initializeFrame computed from it
    test("without a postRender the next beforeRender sets the flag and asks once", () => {
        const scene = trackVehicle(-1.2);
        scene._globeHeight = STALE_HEIGHT;
        scene._cameraUnderground = false;
        runFrame(scene, -1.2);
        expect(heightOf(scene)).toBeCloseTo(-1.2, 4);
        expect(scene._cameraUnderground).toBe(true);
        expect(scene._globeHeight).toBe(0);
        expect(scene.requestRender).toHaveBeenCalledTimes(1);
        runFrame(scene, -1.2);
        expect(scene.requestRender).toHaveBeenCalledTimes(1);
    });
});

describe("beforeRender", () => {
    test("asks for a render when the flag was wrong and the camera did not move", () => {
        const scene = fakeScene({ height: -1, under: false });
        beforeRender(scene);
        expect(scene._cameraUnderground).toBe(true);
        expect(scene.requestRender).toHaveBeenCalledTimes(1);
    });

    test("asks for nothing when the flag was right", () => {
        const scene = fakeScene({ height: -1, under: true });
        beforeRender(scene);
        expect(scene.requestRender).not.toHaveBeenCalled();
    });

    test("asks for nothing when syncUnderground has nothing to do (2D)", () => {
        const scene = fakeScene({ height: -1, mode: SceneMode.SCENE2D });
        beforeRender(scene);
        expect(scene.requestRender).not.toHaveBeenCalled();
        expect(scene._globeHeight).toBe(STALE_HEIGHT);
    });
});
