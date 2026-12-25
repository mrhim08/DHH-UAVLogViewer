import { Cartesian3, DirectionalLight, SunLight } from "cesium";
import { VehicleVisibility } from "@/features/scene/lib/vehicleVisibility.js";

// Cesium's own lighting fade distances stand for "whatever the scene had before"
const DEFAULT_FADE = [1.0e7, 2.0e7];

// the parts of a viewer that VehicleVisibility touches
function fakeViewer() {
    return {
        scene: {
            globe: {
                lightingFadeOutDistance: DEFAULT_FADE[0],
                lightingFadeInDistance: DEFAULT_FADE[1],
                // Cesium's default
                dynamicAtmosphereLighting: true,
            },
            light: null,
            preRender: {
                addEventListener: vi.fn(),
                removeEventListener: vi.fn(),
            },
            camera: { directionWC: new Cartesian3(1, 0, 0) },
            requestRender: vi.fn(),
        },
    };
}

const fade = (globe) => [
    globe.lightingFadeOutDistance,
    globe.lightingFadeInDistance,
];

describe("VehicleVisibility.setRealLighting", () => {
    let viewer;
    let visibility;

    beforeEach(() => {
        viewer = fakeViewer();
        visibility = new VehicleVisibility(viewer);
    });

    // the sky would otherwise be lit by the camera light and turn to night looking up
    it("stops lighting the atmosphere from the scene light without real lighting", () => {
        visibility.setRealLighting(false);

        expect(viewer.scene.globe.dynamicAtmosphereLighting).toBe(false);
    });

    it("lights the atmosphere from the scene light with real lighting", () => {
        viewer.scene.globe.dynamicAtmosphereLighting = false;

        visibility.setRealLighting(true);

        expect(viewer.scene.globe.dynamicAtmosphereLighting).toBe(true);
    });

    it("lights the atmosphere again for a log with a time after one without", () => {
        visibility.setRealLighting(false);
        visibility.setRealLighting(true);

        expect(viewer.scene.globe.dynamicAtmosphereLighting).toBe(true);
    });

    it("lights the scene by the sun with real lighting", () => {
        visibility.setRealLighting(true);

        expect(viewer.scene.light).toBeInstanceOf(SunLight);
    });

    it("lights the scene from the camera without real lighting", () => {
        visibility.setRealLighting(false);

        expect(viewer.scene.light).toBeInstanceOf(DirectionalLight);
    });

    it("shades the ground at any distance with real lighting", () => {
        visibility.setRealLighting(true);

        expect(fade(viewer.scene.globe)).toEqual([0, 1]);
    });

    it("restores the saved fade distances without real lighting", () => {
        visibility.setRealLighting(true);
        visibility.setRealLighting(false);

        expect(fade(viewer.scene.globe)).toEqual(DEFAULT_FADE);
    });

    it.each([true, false])("requests a render (real lighting %s)", (real) => {
        visibility.setRealLighting(real);

        expect(viewer.scene.requestRender).toHaveBeenCalled();
    });
});
