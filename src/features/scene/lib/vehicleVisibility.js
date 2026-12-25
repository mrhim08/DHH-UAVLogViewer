import { Cartesian3, DirectionalLight, SunLight } from "cesium";

// Keeps the vehicle visible in the 3D view.
// With the log's real time and place, the sun lights the vehicle and the ground as it
// did then, night included. Without them (no absolute time or no position), a light from the
// camera shows the vehicle in its own colours and the ground stays fully lit.
export class VehicleVisibility {
    constructor(viewer) {
        this.viewer = viewer;
        const globe = viewer.scene.globe;
        this.defaultFade = [
            globe.lightingFadeOutDistance,
            globe.lightingFadeInDistance,
        ];
        this.sunLight = new SunLight();
        this.cameraLight = new DirectionalLight({
            direction: new Cartesian3(0, 0, -1),
        });
        this.realLighting = true;
        this.onPreRender = () => this.followCamera();
        viewer.scene.preRender.addEventListener(this.onPreRender);
    }

    setRealLighting(real) {
        const scene = this.viewer.scene;
        this.realLighting = real;
        scene.light = real ? this.sunLight : this.cameraLight;
        // Cesium only shades the ground from far away (beyond about 10,000 km) by default; with
        // real lighting shade it at any distance (its night side keeps 30 % of the brightness)
        const [fadeOut, fadeIn] = real ? [0, 1] : this.defaultFade;
        scene.globe.lightingFadeOutDistance = fadeOut;
        scene.globe.lightingFadeInDistance = fadeIn;
        // the sky takes its light from scene.light: the camera's would turn it to night looking up
        scene.globe.dynamicAtmosphereLighting = real;
        scene.requestRender();
    }

    followCamera() {
        if (!this.realLighting) {
            Cartesian3.clone(
                this.viewer.scene.camera.directionWC,
                this.cameraLight.direction,
            );
        }
    }

    destroy() {
        this.viewer.scene.preRender.removeEventListener(this.onPreRender);
    }
}
