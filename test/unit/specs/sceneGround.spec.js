import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
    Cartesian3,
    Cartographic,
    ImageryLayer,
    TileMapServiceImageryProvider,
    Viewer,
    sampleTerrainMostDetailed,
} from "cesium";
import CesiumViewer from "@/features/scene/components/CesiumViewer.vue";

// terrain sampling needs a tileset: the specs hand back a height instead
vi.mock("cesium", async (importOriginal) => ({
    ...(await importOriginal()),
    sampleTerrainMostDetailed: vi.fn(),
    Viewer: vi.fn(),
}));

const { createViewer, setup2, updateGlobeOpacity } = CesiumViewer.methods;

// what setup2 calls on the component, none of which is under test here
const SETUP_STEPS = [
    "loadTrajectory",
    "processTrajectory",
    "addModel",
    "updateAndPlotTrajectory",
    "plotComparisonTrajectories",
    "plotMission",
    "plotFences",
    "changeCamera",
    "fitTrajectoryBounds",
    "updateTimelineColors",
    "updateScaleBar",
    "updateGlobeOpacity",
    "onTimelineZoom",
];

const positions = [Cartographic.fromDegrees(8, 47, 100)];

// terrainLevel: what terrainLevelAt reports at the takeoff (-1 without terrain)
function setupThis(terrainLevel, ready = Promise.resolve()) {
    const fake = {
        tornDown: false,
        terrainSampled: false,
        correctedTrajectory: [Cartographic.fromDegrees(8, 47, 100)],
        globeOpacityInterval: null,
        state: {
            trajectorySources: ["gps"],
            currentTrajectory: [[8, 47, 100, 0]],
            mission: [],
            fences: [],
            mapLoading: true,
            mapError: null,
        },
        // the flag createViewer leaves on
        viewer: {
            scene: {
                globe: { depthTestAgainstTerrain: true },
                requestRender: vi.fn(),
            },
        },
        terrainLevelAt: vi.fn(() => terrainLevel),
        waitForCesiumReady: vi.fn(() => ready),
    };
    for (const name of SETUP_STEPS) {
        fake[name] = vi.fn();
    }
    return fake;
}

// the globe and the vehicle (by default 18 m below the flat globe) as updateGlobeOpacity finds them
function opacityThis({ depthTest, translucent, availability, height = -18 }) {
    const globe = {
        depthTestAgainstTerrain: depthTest,
        translucency: { enabled: translucent },
        showGroundAtmosphere: false,
    };
    return {
        state: { vehicle: "copter" },
        model: {
            position: {
                getValue: () => Cartesian3.fromDegrees(8, 47, height),
            },
        },
        viewer: {
            clock: { currentTime: {} },
            terrainProvider: { availability },
            scene: { globe, requestRender: vi.fn() },
        },
    };
}

beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe("setup2 on the ground", () => {
    test.each([
        ["no terrain tile", -1],
        ["only a coarse terrain level", 5],
    ])("depth test against terrain is off with %s", async (_, level) => {
        const fake = setupThis(level);
        await setup2.call(fake, positions);
        expect(fake.viewer.scene.globe.depthTestAgainstTerrain).toBe(false);
    });

    test("depth test against terrain stays on with real terrain", async () => {
        const fake = setupThis(14);
        await setup2.call(fake, positions);
        expect(fake.viewer.scene.globe.depthTestAgainstTerrain).toBe(true);
    });
});

describe("updateGlobeOpacity", () => {
    test("opaque globe under the flat ground, and a redraw", () => {
        const fake = opacityThis({ depthTest: false, translucent: true });
        updateGlobeOpacity.call(fake);
        expect(fake.viewer.scene.globe.translucency.enabled).toBe(false);
        expect(fake.viewer.scene.requestRender).toHaveBeenCalled();
    });

    test("no redraw for a vehicle above the flat ground", () => {
        const fake = opacityThis({
            depthTest: false,
            translucent: false,
            height: 50,
        });
        updateGlobeOpacity.call(fake);
        expect(fake.viewer.scene.globe.translucency.enabled).toBe(false);
        expect(fake.viewer.scene.requestRender).not.toHaveBeenCalled();
    });

    test("translucent globe over 1 m under real terrain", async () => {
        sampleTerrainMostDetailed.mockResolvedValue([
            Cartographic.fromDegrees(8, 47, 0),
        ]);
        const fake = opacityThis({
            depthTest: true,
            translucent: false,
            availability: {},
        });
        updateGlobeOpacity.call(fake);
        await vi.advanceTimersByTimeAsync(0);
        expect(fake.viewer.scene.globe.translucency.enabled).toBe(true);
        expect(fake.viewer.scene.requestRender).toHaveBeenCalled();
    });
});

describe("setup2 when the ground is ready", () => {
    // runs setup2 up to the wait for the ground, then releases it
    async function setupAndRelease() {
        let release;
        const ready = new Promise((resolve) => {
            release = resolve;
        });
        const fake = setupThis(-1, ready);
        const done = setup2.call(fake, positions);
        await vi.advanceTimersByTimeAsync(0);
        // setup2 got to the wait, so the checks below are about what comes after it
        expect(fake.waitForCesiumReady).toHaveBeenCalled();
        return { fake, release, done };
    }

    test("measures the scale only after the ground is ready", async () => {
        const { fake, release, done } = await setupAndRelease();
        expect(fake.updateScaleBar).not.toHaveBeenCalled();
        release();
        await done;
        expect(fake.updateScaleBar).toHaveBeenCalled();
    });

    test("measures the scale again every second", async () => {
        const { fake, release, done } = await setupAndRelease();
        release();
        await done;
        const before = fake.updateScaleBar.mock.calls.length;
        vi.advanceTimersByTime(3000);
        expect(fake.updateScaleBar.mock.calls.length - before).toBe(3);
    });

    test("checks the globe opacity at once, then every second", async () => {
        const { fake, release, done } = await setupAndRelease();
        expect(fake.updateGlobeOpacity).not.toHaveBeenCalled();
        release();
        await done;
        expect(fake.updateGlobeOpacity).toHaveBeenCalled();
        const before = fake.updateGlobeOpacity.mock.calls.length;
        vi.advanceTimersByTime(3000);
        expect(fake.updateGlobeOpacity.mock.calls.length - before).toBe(3);
    });
});

describe("updateGlobeOpacity before the model exists", () => {
    test.each([
        ["no model", null],
        ["a model without a position", {}],
    ])("leaves the globe alone with %s", (_, model) => {
        const fake = opacityThis({ depthTest: false, translucent: true });
        fake.model = model;
        expect(() => updateGlobeOpacity.call(fake)).not.toThrow();
        expect(fake.viewer.scene.globe.translucency.enabled).toBe(true);
        expect(fake.viewer.scene.requestRender).not.toHaveBeenCalled();
    });
});

describe("keeping the camera off the ground", () => {
    test("the viewer stops it before it frees the graphics", () => {
        const order = [];
        const fake = {
            state: {},
            $eventHub: { $off: vi.fn() },
            removeGroundClearance: vi.fn(() => order.push("remove")),
            graphics: { destroy: vi.fn(() => order.push("graphics")) },
            viewer: {
                isDestroyed: () => false,
                destroy: vi.fn(() => order.push("viewer")),
            },
        };
        CesiumViewer.beforeUnmount.call(fake);
        expect(fake.removeGroundClearance).toHaveBeenCalledTimes(1);
        expect(order).toEqual(["remove", "graphics", "viewer"]);
    });

    test("the viewer stops the underground sync once, before it frees the graphics and the viewer", () => {
        const order = [];
        const fake = {
            state: {},
            $eventHub: { $off: vi.fn() },
            removeUndergroundSync: vi.fn(() => order.push("remove")),
            graphics: { destroy: vi.fn(() => order.push("graphics")) },
            viewer: {
                isDestroyed: () => false,
                destroy: vi.fn(() => order.push("viewer")),
            },
        };
        CesiumViewer.beforeUnmount.call(fake);
        expect(fake.removeUndergroundSync).toHaveBeenCalledTimes(1);
        expect(order).toEqual(["remove", "graphics", "viewer"]);
    });

    test("the viewer tears down without it before the scene is set up", () => {
        const fake = {
            state: {},
            $eventHub: { $off: vi.fn() },
            viewer: { isDestroyed: () => false, destroy: vi.fn() },
        };
        expect(() => CesiumViewer.beforeUnmount.call(fake)).not.toThrow();
    });

    // asyncSetup needs a whole viewer (terrain, entities, knockout): the wiring is pinned in the source
    describe("in asyncSetup", () => {
        const source = readFileSync(
            join(
                process.cwd(),
                "src/features/scene/components/CesiumViewer.vue",
            ),
            "utf8",
        ).replace(/\s+/g, " ");

        test("listens before every frame and keeps the way to stop it", () => {
            expect(source).toMatch(
                /this\.removeGroundClearance = this\.viewer\.scene\.preRender\.addEventListener\( ?\(\) => beforeRender\(this\.viewer\.scene\),? ?\)/,
            );
        });

        test("listens after every frame and keeps the way to stop it", () => {
            expect(source).toMatch(
                /this\.removeUndergroundSync = this\.viewer\.scene\.postRender\.addEventListener\( ?\(\) => syncUnderground\(this\.viewer\.scene\),? ?\)/,
            );
        });

        test("starts right after the graphics quality is applied", () => {
            expect(source).toMatch(
                /this\.graphics\.apply\(this\.state\.graphicsQuality\); this\.removeGroundClearance =/,
            );
        });

        test("imports beforeRender and syncUnderground from their module", () => {
            expect(source).toMatch(
                /import \{ beforeRender, syncUnderground,? \} from "@\/features\/scene\/lib\/undergroundSync\.js"/,
            );
        });
    });
});

describe("createViewer", () => {
    test("hides nothing shallower than 10 km under the flat ground", () => {
        // the bundled imagery would otherwise be fetched
        vi.spyOn(ImageryLayer, "fromProviderAsync").mockReturnValue({});
        vi.spyOn(TileMapServiceImageryProvider, "fromUrl").mockResolvedValue(
            {},
        );
        createViewer.call({});
        expect(Viewer.mock.calls[0][1].depthPlaneEllipsoidOffset).toBe(-10000);
    });
});
