import {
    Camera,
    Cartesian3,
    Ellipsoid,
    GeographicProjection,
    Matrix4,
    SceneMode,
    Transforms,
} from "cesium";
import { keepOffGround } from "@/features/scene/lib/groundClearance.js";

// keepOffGround with Cesium's own Camera, frame by frame as a Viewer runs it. Each frame,
// scene.initializeFrame updates the camera and, as a camera.changed listener asks (EntityCluster has
// one), reads its heading and roll: each read sets the camera's frame to east-north-up at the camera and
// back, which recomputes camera.position. Locked on the vehicle, that leaves it up to about 2e-9 m off
// in most frames; free (no frame of its own) it comes back exactly. A fake camera keeps its position
// exactly and cannot show that.

const LON = 8;
const LAT = 47;
// where the app follows the vehicle from: 5 m east of it and 3 m up (CesiumViewer.vue, FOLLOW_VIEW_FROM)
const FOLLOW_VIEW_FROM = new Cartesian3(5, 0, 3);
const ellipsoid = Ellipsoid.WGS84;

// a scene as Cesium's CameraSpec builds one, with a globe whose ground is at `ground`
function cameraScene(ground = 0) {
    const scene = {
        mode: SceneMode.SCENE3D,
        canvas: { clientWidth: 512, clientHeight: 384 },
        drawingBufferWidth: 512,
        drawingBufferHeight: 384,
        mapProjection: new GeographicProjection(ellipsoid),
        ellipsoid,
        globe: { ellipsoid, getHeight: () => ground },
    };
    scene.camera = new Camera(scene);
    scene.camera.changed.addEventListener(() => {});
    return scene;
}

// the vehicle for a camera whose natural height (where the vehicle alone puts it) is `natural`
const vehicleAt = (natural, east = 0) =>
    Cartesian3.fromDegrees(LON + east, LAT, natural - FOLLOW_VIEW_FROM.z);

// one frame in CesiumWidget.render's order: scene.initializeFrame, clock.tick (with a tracked vehicle,
// EntityView.update: the camera's frame set to east-north-up at the vehicle, its position, direction
// and up kept as they were), then scene.render, whose preRender runs keepOffGround
function runFrame(scene, vehicle) {
    const { camera } = scene;
    camera.update(scene.mode);
    camera._updateCameraChanged();
    if (vehicle) {
        const position = Cartesian3.clone(camera.position);
        const direction = Cartesian3.clone(camera.direction);
        const up = Cartesian3.clone(camera.up);
        camera._setTransform(
            Transforms.eastNorthUpToFixedFrame(vehicle, ellipsoid),
        );
        Cartesian3.clone(position, camera.position);
        Cartesian3.clone(direction, camera.direction);
        Cartesian3.clone(up, camera.up);
        Cartesian3.cross(direction, up, camera.right);
    }
    keepOffGround(scene);
}

const heightOver = (scene, ground = 0) =>
    scene.camera.positionCartographic.height - ground;

// the camera locked on the vehicle at FOLLOW_VIEW_FROM, as EntityView's first update puts it
function trackVehicle(natural) {
    const scene = cameraScene();
    scene.camera.lookAtTransform(
        Transforms.eastNorthUpToFixedFrame(vehicleAt(natural), ellipsoid),
        FOLLOW_VIEW_FROM,
    );
    return scene;
}

// one frame for each natural height; after it the camera is at the height expected for that frame
// (the 5 m offset adds about 2 micrometers of height over the curved earth)
function ride(naturals, expected, east = 0) {
    const scene = trackVehicle(naturals[0]);
    naturals.forEach((natural, frame) => {
        runFrame(scene, vehicleAt(natural, east * frame));
        expect(
            heightOver(scene),
            `frame ${frame}, natural ${natural}`,
        ).toBeCloseTo(expected[frame], 4);
    });
    return scene;
}

describe("keepOffGround with Cesium's Camera locked on the vehicle", () => {
    test("R1 lets the camera through the ground when the vehicle goes down", () => {
        ride(
            [0.38, 0.16, 0.0, -0.2, -0.42, -1.2],
            [0.38, 0.3, 0.3, 0.3, -0.42, -1.2],
        );
    });

    test("R2 lets the camera through the ground when the vehicle comes up", () => {
        ride(
            [-1.2, -0.42, -0.2, 0.0, 0.16, 0.38],
            [-1.2, -0.42, -0.3, -0.3, -0.3, 0.38],
        );
    });

    test("R3 forgets what it held when the camera is really moved", () => {
        const scene = ride([0.38, 0.16, 0.0], [0.38, 0.3, 0.3]);
        const { camera } = scene;
        // 5 cm up the local vertical, in the camera's frame as Camera.move takes it
        const up = ellipsoid.geodeticSurfaceNormal(
            camera.positionWC,
            new Cartesian3(),
        );
        Matrix4.multiplyByPointAsVector(camera.inverseTransform, up, up);
        camera.move(up, 0.05);
        expect(heightOver(scene)).toBeCloseTo(0.35, 4);
        // still holding, it would push the camera back to 0.3 m
        runFrame(scene, vehicleAt(0.0));
        expect(heightOver(scene)).toBeCloseTo(0.35, 4);
    });

    test("R5 lets the camera through the ground when the vehicle also moves sideways", () => {
        // 1e-5 degrees east a frame, about 0.76 m
        ride(
            [0.38, 0.16, 0.0, -0.2, -0.42, -1.2],
            [0.38, 0.3, 0.3, 0.3, -0.42, -1.2],
            1e-5,
        );
    });

    // the vehicle 2 mm nearer the ground and back in turn, on the far side of the old 0.29 m edge in odd
    // frames: pushed once, the camera then goes up and down with the vehicle and no more
    test.each([
        ["above", 0.289, 0.291, 1],
        ["below", -0.289, -0.291, -1],
    ])(
        "R6 moves the camera only with the vehicle when its height flickers by 2 mm %s the ground",
        (_, near, far, side) => {
            const scene = trackVehicle(near);
            let before;
            let vehicleBefore;
            for (let frame = 0; frame < 200; frame++) {
                const vehicle = vehicleAt(frame % 2 === 0 ? near : far);
                runFrame(scene, vehicle);
                const at = Cartesian3.clone(scene.camera.positionWC);
                if (frame === 0) {
                    expect(heightOver(scene)).toBeCloseTo(side * 0.3, 4);
                } else {
                    const moved = Cartesian3.subtract(
                        at,
                        before,
                        new Cartesian3(),
                    );
                    const carried = Cartesian3.subtract(
                        vehicle,
                        vehicleBefore,
                        new Cartesian3(),
                    );
                    expect(
                        Cartesian3.distance(moved, carried),
                        `frame ${frame}`,
                    ).toBeLessThan(1e-6);
                }
                before = at;
                vehicleBefore = vehicle;
            }
        },
    );

    // Cesium switching to another vehicle: CesiumWidget's trackedEntity setter calls
    // lookAtTransform(Matrix4.IDENTITY) at once, that frame's preRender runs, and only its postRender
    // makes the new EntityView, whose first update locks the camera on the new vehicle at FOLLOW_VIEW_FROM
    test.each([
        ["1 m over the ground", 1, 1],
        ["0.1 m over the ground", 0.1, 0.3],
        ["0.1 m under the ground", -0.1, -0.3],
    ])(
        "R7 forgets what it held for one vehicle when it follows another from %s",
        (_, natural, expected) => {
            // held 0.3 m over a vehicle whose camera would be on the ground
            const scene = ride([0.38, 0.16, 0.0], [0.38, 0.3, 0.3]);
            const { camera } = scene;
            camera.lookAtTransform(Matrix4.IDENTITY);
            runFrame(scene);
            expect(heightOver(scene)).toBeCloseTo(0.3, 4);
            const other = vehicleAt(natural, 1e-4);
            camera.lookAtTransform(
                Transforms.eastNorthUpToFixedFrame(other, ellipsoid),
                FOLLOW_VIEW_FROM,
            );
            for (let frame = 0; frame < 3; frame++) {
                runFrame(scene, other);
                expect(heightOver(scene), `frame ${frame}`).toBeCloseTo(
                    expected,
                    4,
                );
            }
        },
    );
});

describe("keepOffGround with Cesium's free Camera", () => {
    test("R4 puts a camera placed at 0.1 m at 0.3 m and keeps it there", () => {
        const scene = cameraScene();
        scene.camera.setView({
            destination: Cartesian3.fromDegrees(LON, LAT, 0.1),
            orientation: { heading: 0, pitch: -0.5, roll: 0 },
        });
        for (let frame = 0; frame < 6; frame++) {
            runFrame(scene);
            expect(heightOver(scene), `frame ${frame}`).toBeCloseTo(0.3, 4);
        }
    });

    // the ground under a camera standing still 0.291 m from it is 2 mm nearer in even frames and back in
    // odd ones: pushed once, the camera stays put
    test.each([
        ["above", 0.291, 1],
        ["below", -0.291, -1],
    ])(
        "R8 keeps a camera standing %s the ground still while the ground flickers by 2 mm",
        (_, height, side) => {
            const scene = cameraScene();
            let ground = 0;
            scene.globe.getHeight = () => ground;
            scene.camera.setView({
                destination: Cartesian3.fromDegrees(LON, LAT, height),
                orientation: { heading: 0, pitch: -0.5, roll: 0 },
            });
            let before;
            for (let frame = 0; frame < 200; frame++) {
                ground = frame % 2 === 0 ? side * 0.002 : 0;
                runFrame(scene);
                const at = Cartesian3.clone(scene.camera.positionWC);
                if (frame === 0) {
                    expect(heightOver(scene, ground)).toBeCloseTo(
                        side * 0.3,
                        4,
                    );
                } else {
                    expect(
                        Cartesian3.distance(at, before),
                        `frame ${frame}`,
                    ).toBeLessThan(1e-6);
                }
                before = at;
            }
        },
    );
});
