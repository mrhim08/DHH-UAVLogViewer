import {
    Cartesian3,
    Cartographic,
    Ellipsoid,
    Matrix4,
    SceneMode,
    Transforms,
} from "cesium";
import {
    GROUND_CLEARANCE,
    clearanceStep,
    keepOffGround,
} from "@/features/scene/lib/groundClearance.js";

// `held` is what the fix has moved the camera along the local up so far and not given back
describe("clearanceStep", () => {
    test("the clearance is 0.3 m", () => {
        expect(GROUND_CLEARANCE).toBe(0.3);
    });

    // height | held -> move | held after (a move of zero may be -0, hence toBeCloseTo)
    test.each([
        ["just above the ground", 0.02, 0, 0.28, 0.28],
        ["a little higher", 0.1, 0, 0.2, 0.2],
        ["exactly on the ground, which counts as above", 0, 0, 0.3, 0.3],
        ["just under the ground", -0.05, 0, -0.25, -0.25],
        ["a little deeper", -0.2, 0, -0.1, -0.1],
        // 0.3 - 0.29 is 0.010000000000000009 in doubles: just past the 1 cm the camera is left alone
        ["0.29 m, the edge of the dead band", 0.29, 0, 0.01, 0.01],
        ["0.295 m, in the dead band: left alone", 0.295, 0, 0, 0],
        ["0.3 m, where it is meant to be", 0.3, 0, 0, 0],
        ["5 m, far away", 5, 0, 0, 0],
        ["-0.29 m, the edge of the dead band", -0.29, 0, -0.01, -0.01],
        ["-0.295 m, in the dead band: left alone", -0.295, 0, 0, 0],
        ["-0.3 m, where it is meant to be", -0.3, 0, 0, 0],
        ["-5 m, far away", -5, 0, 0, 0],
        ["just placed at 0.3 m (float error)", 0.2999999, 0, 0, 0],
        ["just placed at -0.3 m (float error)", -0.2999999, 0, 0, 0],
        [
            "a vehicle carried it closer: pushed out again",
            0.25,
            0.05,
            0.05,
            0.1,
        ],
        ["within 1 cm of the edge: left alone", 0.295, 0.2, 0, 0.2],
        ["a vehicle carried it up: back to the edge", 0.35, 0.2, -0.05, 0.15],
        [
            "carried up to 0.295 m unpushed: back to the edge, not given back",
            0.495,
            0.2,
            -0.195,
            0.005,
        ],
        [
            "carried down to -0.295 m unpushed: back to the edge, not given back",
            -0.495,
            -0.2,
            0.195,
            -0.005,
        ],
        ["its virtual place is below: it crosses", 0.3, 0.6, -0.6, 0],
        [
            "its virtual place is within 1 cm of the edge: nothing given back",
            0.3,
            0.005,
            0,
            0.005,
        ],
        ["below the ground: pushed further down", -0.25, -0.05, -0.05, -0.1],
        [
            "below the ground, virtual place above: it crosses",
            -0.3,
            -0.6,
            0.6,
            0,
        ],
        [
            "it crossed in one step: held on the side it is on",
            -0.05,
            0.2,
            -0.25,
            -0.05,
        ],
        ["no height: nothing changes", NaN, 0.2, 0, 0.2],
        ["no height at all: nothing changes", undefined, 0, 0, 0],
    ])(
        "%s: %f over the ground holding %f moves %f and holds %f",
        (_, height, held, move, after) => {
            const step = clearanceStep(height, held);
            expect(step.move).toBeCloseTo(move, 10);
            expect(step.held).toBeCloseTo(after, 10);
        },
    );

    test("takes a custom clearance", () => {
        expect(clearanceStep(0.5, 0, 1).move).toBeCloseTo(0.5, 10);
        expect(clearanceStep(-0.5, 0, 1).move).toBeCloseTo(-0.5, 10);
        expect(clearanceStep(0.995, 0, 1).move).toBe(0);
    });

    // a camera standing still 0.291 m from the ground on its side, the ground under it 2 mm nearer and
    // back in turn: pushed once to 0.3 m, then its unpushed height is 0.291 or 0.289 m and it stays put
    test.each([
        ["above", 1],
        ["below", -1],
    ])(
        "pushes a camera standing still %s the ground once while the ground flickers by 2 mm",
        (_, side) => {
            let camera = side * 0.291;
            let held = 0;
            [0.002, 0, 0.002, 0, 0.002, 0].forEach((ground, frame) => {
                const step = clearanceStep(camera - side * ground, held);
                camera += step.move;
                held = step.held;
                expect(step.move, `frame ${frame}`).toBeCloseTo(
                    frame === 0 ? side * 0.011 : 0,
                    10,
                );
            });
        },
    );

    // a camera at the edge, carried 1 mm a frame through the ground by the vehicle: given back all at
    // once, it is at its unpushed height
    test.each([
        ["down", 0.3, -0.001],
        ["up", -0.3, 0.001],
    ])(
        "held at the edge, crosses %s only once its unpushed height is 0.3 m past the ground",
        (_, start, carried) => {
            let height = start;
            let held = 0;
            for (
                let frame = 1;
                frame <= 1000 && Math.sign(height) === Math.sign(start);
                frame++
            ) {
                height += carried;
                const step = clearanceStep(height, held);
                height += step.move;
                held = step.held;
            }
            expect(held).toBe(0);
            expect(Math.sign(height)).toBe(-Math.sign(start));
            expect(Math.abs(height)).toBeGreaterThanOrEqual(0.3);
            expect(Math.abs(height)).toBeLessThanOrEqual(0.301 + 1e-9);
        },
    );

    test.each([
        ["down", 0.2, 0.5],
        ["up", -0.2, -0.5],
    ])(
        "does not push a camera that crossed %s again when its height is rounded by 1e-9 m",
        (_, height, held) => {
            const crossed = clearanceStep(height, held);
            expect(crossed.held).toBe(0);
            const edge = height + crossed.move;
            expect(Math.abs(edge)).toBeCloseTo(0.3, 10);
            for (const rounding of [-1e-9, 0, 1e-9]) {
                const next = clearanceStep(edge + rounding, crossed.held);
                expect(next.move, `rounded by ${rounding}`).toBeCloseTo(0, 10);
                expect(next.held, `rounded by ${rounding}`).toBeCloseTo(0, 10);
            }
        },
    );
});

const LON = 8;
const LAT = 47;

// a camera `height` above the ellipsoid, in the 3D scene mode, over ground at `ground`
// (`ground` is the height getHeight reports, even when it is undefined or null: 0 only when left out)
function fakeScene(options) {
    const {
        height,
        mode = SceneMode.SCENE3D,
        inverseTransform = Matrix4.IDENTITY,
    } = options;
    const ground = "ground" in options ? options.ground : 0;
    return {
        mode,
        camera: {
            positionCartographic: Cartographic.fromDegrees(LON, LAT, height),
            positionWC: Cartesian3.fromDegrees(LON, LAT, height),
            position: Cartesian3.fromDegrees(LON, LAT, height),
            inverseTransform,
            move: vi.fn(),
        },
        globe: {
            getHeight: vi.fn(() => ground),
            ellipsoid: Ellipsoid.WGS84,
        },
    };
}

const normalAt = (height) =>
    Ellipsoid.WGS84.geodeticSurfaceNormal(
        Cartesian3.fromDegrees(LON, LAT, height),
        new Cartesian3(),
    );

function expectMove(scene, distance, direction) {
    expect(scene.camera.move).toHaveBeenCalledTimes(1);
    const [dir, amount] = scene.camera.move.mock.calls[0];
    expect(amount).toBeCloseTo(distance, 6);
    expect(Cartesian3.magnitude(dir)).toBeCloseTo(1, 6);
    expect(dir.x).toBeCloseTo(direction.x, 6);
    expect(dir.y).toBeCloseTo(direction.y, 6);
    expect(dir.z).toBeCloseTo(direction.z, 6);
}

describe("keepOffGround", () => {
    test("pushes a camera 0.02 m over the ground up along the surface normal", () => {
        const scene = fakeScene({ height: 0.02 });
        keepOffGround(scene);
        expectMove(scene, 0.28, normalAt(0.02));
    });

    test("measures the height over the terrain under the camera", () => {
        const scene = fakeScene({ height: 100.1, ground: 100 });
        keepOffGround(scene);
        expect(scene.globe.getHeight).toHaveBeenCalledWith(
            scene.camera.positionCartographic,
        );
        expectMove(scene, 0.2, normalAt(100.1));
    });

    test.each([undefined, null])(
        "takes a ground whose height is %s for sea level",
        (ground) => {
            const scene = fakeScene({ height: 0.1, ground });
            expect(scene.globe.getHeight()).toBe(ground);
            keepOffGround(scene);
            expectMove(scene, 0.2, normalAt(0.1));
        },
    );

    test("pushes a camera under the ground further down", () => {
        const scene = fakeScene({ height: -0.05 });
        keepOffGround(scene);
        expectMove(scene, -0.25, normalAt(-0.05));
    });

    test("leaves a camera 1 m over the ground alone", () => {
        const scene = fakeScene({ height: 1 });
        keepOffGround(scene);
        expect(scene.camera.move).not.toHaveBeenCalled();
    });

    test.each([
        ["2D", SceneMode.SCENE2D],
        ["Columbus view", SceneMode.COLUMBUS_VIEW],
    ])("does nothing in %s", (_, mode) => {
        const scene = fakeScene({ height: 0.02, mode });
        keepOffGround(scene);
        expect(scene.camera.move).not.toHaveBeenCalled();
    });
});

// The camera's own frame, as camera.transform (frame to world) sets it: a camera locked to the vehicle
// has an east-north-up frame at the vehicle, one with a scale has a transform that is not a rigid motion.
// (Cesium's Camera inverts its transform as a rigid motion, so a real Camera cannot hold a scale: the
// camera below is a small stand-in that keeps Camera.move's arithmetic, position += direction * amount.)
const vehicle = Transforms.eastNorthUpToFixedFrame(
    Cartesian3.fromDegrees(8.0001, 47.0001, 5),
);
const FRAMES = [
    ["the world's own frame", Matrix4.IDENTITY],
    ["a frame locked to the vehicle", vehicle],
    [
        "a frame with a scale",
        Matrix4.multiply(
            vehicle,
            Matrix4.fromScale(new Cartesian3(0.5, 0.5, 0.5), new Matrix4()),
            new Matrix4(),
        ),
    ],
];

// like Cesium's Camera: `position` is one object that move changes in place, `transform` can change
function frameScene(frame, height, ground = 0) {
    const transform = Matrix4.clone(frame);
    const position = Matrix4.multiplyByPoint(
        Matrix4.inverse(transform, new Matrix4()),
        Cartesian3.fromDegrees(LON, LAT, height),
        new Cartesian3(),
    );
    const camera = {
        transform,
        get inverseTransform() {
            return Matrix4.inverse(transform, new Matrix4());
        },
        get position() {
            return position;
        },
        set position(value) {
            Cartesian3.clone(value, position);
        },
        get positionWC() {
            return Matrix4.multiplyByPoint(
                transform,
                position,
                new Cartesian3(),
            );
        },
        get positionCartographic() {
            return Ellipsoid.WGS84.cartesianToCartographic(camera.positionWC);
        },
        move: vi.fn((direction, amount) => {
            Cartesian3.add(
                position,
                Cartesian3.multiplyByScalar(
                    direction,
                    amount,
                    new Cartesian3(),
                ),
                position,
            );
        }),
    };
    return {
        mode: SceneMode.SCENE3D,
        camera,
        globe: { getHeight: vi.fn(() => ground), ellipsoid: Ellipsoid.WGS84 },
    };
}

describe.each(FRAMES)("keepOffGround in %s", (_, transform) => {
    test("moves the camera by the exact distance along the world's up", () => {
        const scene = frameScene(transform, 0.02);
        const before = Cartesian3.clone(scene.camera.positionWC);
        keepOffGround(scene);
        const moved = Cartesian3.subtract(
            scene.camera.positionWC,
            before,
            new Cartesian3(),
        );
        const expected = Cartesian3.multiplyByScalar(
            normalAt(0.02),
            0.28,
            new Cartesian3(),
        );
        expect(moved.x).toBeCloseTo(expected.x, 6);
        expect(moved.y).toBeCloseTo(expected.y, 6);
        expect(moved.z).toBeCloseTo(expected.z, 6);
    });

    test.each([
        ["above", 0.02, 0.3],
        ["below", -0.05, -0.3],
    ])("ends 0.3 m from the ground on the side it is on (%s)", (_, h, end) => {
        const scene = frameScene(transform, h);
        keepOffGround(scene);
        // a height read back through cartesianToCartographic is good to a few micrometers
        expect(scene.camera.positionCartographic.height).toBeCloseTo(end, 4);
    });

    test.each([
        ["above", 0.02],
        ["below", -0.05],
    ])("does not move the camera again once placed (%s)", (_, h) => {
        const scene = frameScene(transform, h);
        keepOffGround(scene);
        const placed = Cartesian3.clone(scene.camera.position);
        keepOffGround(scene);
        expect(scene.camera.move).toHaveBeenCalledTimes(1);
        expect(scene.camera.position).toEqual(placed);
    });
});

// The vehicle carries the camera: its frame moves along the local up while the camera's own
// position (its coordinates in that frame) stays as it is, as Cesium's EntityView leaves it.
function carry(scene, distance) {
    const { camera } = scene;
    const shift = Ellipsoid.WGS84.geodeticSurfaceNormal(
        camera.positionWC,
        new Cartesian3(),
    );
    Cartesian3.multiplyByScalar(shift, distance, shift);
    const origin = Matrix4.getTranslation(camera.transform, new Cartesian3());
    Cartesian3.add(origin, shift, origin);
    Matrix4.setTranslation(camera.transform, origin, camera.transform);
}

// where a flight or the user puts the camera: its own position set for a height over the ground
function placeAt(scene, height) {
    scene.camera.position = Matrix4.multiplyByPoint(
        scene.camera.inverseTransform,
        Cartesian3.fromDegrees(LON, LAT, height),
        new Cartesian3(),
    );
}

const heightOver = (scene, ground = 0) =>
    scene.camera.positionCartographic.height - ground;

// the vehicle lowers (or raises) the camera by `step` for `count` calls; after each one the camera is
// where the vehicle puts it (virtual place) except in the band, where it sits 0.3 m off on its side
function ride(frame, { start, step, count, side, ground = 0 }) {
    const scene = frameScene(frame, ground + start, ground);
    for (let call = 1; call <= count; call++) {
        carry(scene, step);
        keepOffGround(scene);
        const virtual = start + step * call;
        const height = heightOver(scene, ground);
        if (Math.abs(virtual) >= 0.3) {
            expect(height, `call ${call}`).toBeCloseTo(virtual, 4);
        } else {
            expect(Math.sign(height), `call ${call}`).toBe(side);
            expect(Math.abs(height), `call ${call}`).toBeGreaterThanOrEqual(
                0.29,
            );
            expect(Math.abs(height), `call ${call}`).toBeLessThanOrEqual(0.31);
        }
    }
}

// the camera held 0.3 m over the ground by a vehicle that is 0.1 m over it
function holdAbove(frame) {
    const scene = frameScene(frame, 0.5);
    for (let call = 0; call < 8; call++) {
        carry(scene, -0.05);
        keepOffGround(scene);
    }
    expect(heightOver(scene)).toBeCloseTo(0.3, 4);
    return scene;
}

describe.each(FRAMES)("a camera carried by the vehicle in %s", (_, frame) => {
    test("S1 crosses the ground when the vehicle goes down through it", () => {
        ride(frame, { start: 0.52, step: -0.05, count: 30, side: 1 });
    });

    test("S2 crosses the ground when the vehicle comes up through it", () => {
        ride(frame, { start: -0.52, step: 0.05, count: 30, side: -1 });
    });

    test("S3 leaves nothing in its own position after a landing and a take-off", () => {
        const scene = frameScene(frame, 0.5);
        const start = Cartesian3.clone(scene.camera.position);
        for (let call = 0; call < 8; call++) {
            carry(scene, -0.05);
            keepOffGround(scene);
        }
        expect(heightOver(scene)).toBeCloseTo(0.3, 4);
        for (let call = 0; call < 8; call++) {
            carry(scene, 0.05);
            keepOffGround(scene);
        }
        expect(heightOver(scene)).toBeCloseTo(0.5, 4);
        // the pushes go along normals a few 1e-8 apart: 1e-6 m, not exactly equal
        expect(Cartesian3.distance(scene.camera.position, start)).toBeLessThan(
            1e-6,
        );
    });

    test("S4 stands still once held", () => {
        const scene = holdAbove(frame);
        const held = Cartesian3.clone(scene.camera.position);
        scene.camera.move.mockClear();
        for (let call = 0; call < 3; call++) {
            keepOffGround(scene);
        }
        expect(scene.camera.move).not.toHaveBeenCalled();
        expect(scene.camera.position).toEqual(held);
    });

    test("S5 forgets what it held when the user moves the camera", () => {
        const scene = holdAbove(frame);
        // 1 m sideways at the same height
        const east = Cartesian3.cross(
            Cartesian3.UNIT_Z,
            Ellipsoid.WGS84.geodeticSurfaceNormal(
                scene.camera.positionWC,
                new Cartesian3(),
            ),
            new Cartesian3(),
        );
        Cartesian3.normalize(east, east);
        Matrix4.multiplyByPointAsVector(
            scene.camera.inverseTransform,
            east,
            east,
        );
        scene.camera.position = Cartesian3.add(
            scene.camera.position,
            east,
            new Cartesian3(),
        );
        scene.camera.move.mockClear();
        keepOffGround(scene);
        expect(scene.camera.move).not.toHaveBeenCalled();
        for (let call = 1; call <= 11; call++) {
            carry(scene, -0.05);
            keepOffGround(scene);
        }
        expect(heightOver(scene)).toBeGreaterThanOrEqual(0.29);
        expect(heightOver(scene)).toBeLessThanOrEqual(0.31);
        carry(scene, -0.06);
        keepOffGround(scene);
        expect(heightOver(scene)).toBeCloseTo(-0.31, 4);
    });

    test("S6 stays off the ground while a flight writes its position every frame", () => {
        const scene = frameScene(frame, 1);
        for (const height of [0.2, 0.15, 0.1, 0.05]) {
            placeAt(scene, height);
            keepOffGround(scene);
            expect(heightOver(scene)).toBeGreaterThanOrEqual(0.29);
            expect(heightOver(scene)).toBeLessThanOrEqual(0.31);
        }
    });

    test("S7 forgets what it held outside the 3D mode", () => {
        const scene = holdAbove(frame);
        scene.mode = SceneMode.SCENE2D;
        scene.camera.move.mockClear();
        keepOffGround(scene);
        expect(scene.camera.move).not.toHaveBeenCalled();
        scene.mode = SceneMode.SCENE3D;
        carry(scene, -0.45);
        keepOffGround(scene);
        expect(heightOver(scene)).toBeCloseTo(-0.3, 4);
    });

    test.each([
        ["Columbus view", SceneMode.COLUMBUS_VIEW],
        ["a morph", SceneMode.MORPHING],
    ])("S12 forgets what it held in %s too", (_, mode) => {
        const scene = holdAbove(frame);
        scene.mode = mode;
        scene.camera.move.mockClear();
        keepOffGround(scene);
        expect(scene.camera.move).not.toHaveBeenCalled();
        scene.mode = SceneMode.SCENE3D;
        carry(scene, -0.45);
        keepOffGround(scene);
        expect(heightOver(scene)).toBeCloseTo(-0.3, 4);
    });

    test("S13 moves nothing and keeps what it held in a frame without a ground height", () => {
        const scene = holdAbove(frame);
        const held = Cartesian3.clone(scene.camera.position);
        scene.camera.move.mockClear();
        scene.globe.getHeight.mockReturnValueOnce(NaN);
        keepOffGround(scene);
        expect(scene.camera.move).not.toHaveBeenCalled();
        expect(scene.camera.position).toEqual(held);
        // still held 0.2 m: it crosses to 0.3 - 0.45 - 0.2 = -0.35 m (see S8)
        carry(scene, -0.45);
        keepOffGround(scene);
        expect(heightOver(scene)).toBeCloseTo(-0.35, 4);
    });
});

// the camera stands still `height` from the sea-level ground; the ground under it is 2 mm nearer in
// even frames and back in odd ones: after the first push its unpushed height stays within 1 cm of the
// edge, so nothing is pushed or given back again
describe.each(FRAMES)(
    "a camera standing still over ground that flickers in %s",
    (_, frame) => {
        test.each([
            ["above", 0.291, 1],
            ["below", -0.291, -1],
        ])("S14 stays put %s the ground once pushed", (_, height, side) => {
            const scene = frameScene(frame, height);
            let ground = 0;
            scene.globe.getHeight.mockImplementation(() => ground);
            let before;
            for (let call = 0; call < 200; call++) {
                ground = call % 2 === 0 ? side * 0.002 : 0;
                keepOffGround(scene);
                const at = Cartesian3.clone(scene.camera.positionWC);
                if (call === 0) {
                    expect(heightOver(scene, ground)).toBeCloseTo(
                        side * 0.3,
                        4,
                    );
                } else {
                    expect(
                        Cartesian3.distance(at, before),
                        `call ${call}`,
                    ).toBeLessThan(1e-6);
                }
                before = at;
            }
        });
    },
);

describe("keepOffGround with several scenes", () => {
    test("S8 keeps what it held for each scene apart", () => {
        const first = holdAbove(vehicle);
        const second = frameScene(vehicle, 0.5);
        keepOffGround(second);
        expect(second.camera.move).not.toHaveBeenCalled();
        // the first still holds 0.2 m: its virtual place 0.1 - 0.45 is 0.35 m under the ground
        carry(first, -0.45);
        keepOffGround(first);
        expect(heightOver(first)).toBeCloseTo(-0.35, 4);
    });
});

// camera.position changed in place along each axis, both ways, as Cesium's own rounding changes it
const AXES = [
    ["+x", new Cartesian3(1, 0, 0)],
    ["-x", new Cartesian3(-1, 0, 0)],
    ["+y", new Cartesian3(0, 1, 0)],
    ["-y", new Cartesian3(0, -1, 0)],
    ["+z", new Cartesian3(0, 0, 1)],
    ["-z", new Cartesian3(0, 0, -1)],
];

function nudge(scene, axis, distance) {
    const { position } = scene.camera;
    const before = Cartesian3.clone(position);
    Cartesian3.add(
        position,
        Cartesian3.multiplyByScalar(axis, distance, new Cartesian3()),
        position,
    );
    // at 4e6 m a double is good to about 1e-9 m: the nudge must change it
    expect(Cartesian3.equals(position, before)).toBe(false);
}

describe.each(FRAMES)(
    "a camera carried by the vehicle and rounded in %s",
    (_, frame) => {
        test.each([1e-9, 1e-8])(
            "S10 still crosses the ground when its position is off by %f between calls",
            (distance) => {
                for (const [name, axis] of AXES) {
                    // S1 with the nudge before each call
                    const scene = frameScene(frame, 0.52);
                    for (let call = 1; call <= 30; call++) {
                        carry(scene, -0.05);
                        nudge(scene, axis, distance);
                        keepOffGround(scene);
                        const virtual = 0.52 - 0.05 * call;
                        const height = heightOver(scene);
                        const at = `${name}, call ${call}`;
                        if (Math.abs(virtual) >= 0.3) {
                            expect(height, at).toBeCloseTo(virtual, 4);
                        } else {
                            expect(height, at).toBeGreaterThanOrEqual(0.29);
                            expect(height, at).toBeLessThanOrEqual(0.31);
                        }
                    }
                }
            },
        );

        test.each([1e-4, 1e-3])(
            "S11 forgets what it held when its position is moved by %f",
            (distance) => {
                for (const [name, axis] of AXES) {
                    // held 0.2 m: kept, the camera would cross to 0.3 - 0.45 - 0.2 = -0.35 m (see S8)
                    const scene = holdAbove(frame);
                    nudge(scene, axis, distance);
                    keepOffGround(scene);
                    carry(scene, -0.45);
                    keepOffGround(scene);
                    expect(heightOver(scene), name).toBeCloseTo(-0.3, 4);
                }
            },
        );
    },
);

describe("keepOffGround over ground that is not at sea level", () => {
    test("S9 crosses ground 10 m up when the vehicle goes down through it", () => {
        ride(vehicle, {
            start: 0.52,
            step: -0.05,
            count: 30,
            side: 1,
            ground: 10,
        });
    });
});
