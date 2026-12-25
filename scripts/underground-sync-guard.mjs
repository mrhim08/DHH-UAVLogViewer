// A Vite plugin for the build: stops it when Cesium's Scene.js is not the one the underground sync was checked with.
// The sync writes the private scene._globeHeight and scene._cameraUnderground (src/features/scene/lib/undergroundSync.js);
// that is right only while a frame runs as in Cesium 1.146. So the sha256 of the whole file is pinned: any change to
// its text stops the build, even a harmless one or one in a comment. Other guards check Cesium's ground atmosphere
// shaders (scripts/ground-atmosphere-guard.mjs) and its packages' versions (scripts/cesium-version-guard.mjs).
// It changes no code.
// When it stops: check the sync again with the new Cesium (a camera locked on a vehicle that goes underground still
// sees the ground, and draws no more frames once it is still), and only then update the hash, here and in
// test/unit/specs/undergroundSyncGuard.spec.js.
import { createHash } from "node:crypto";

// of Cesium 1.146's Scene.js, in UTF-8 with LF line ends
export const SCENE_SHA256 =
    "edb7c1a7bc1cbcb966bd7e40b65227c8028d9be7fe576516f9f04969537d5b03";

const SCENE = "/@cesium/engine/Source/Scene/Scene.js";

export function checkScene(code) {
    const hash = createHash("sha256")
        .update(code.replaceAll("\r\n", "\n"), "utf8")
        .digest("hex");
    if (hash !== SCENE_SHA256) {
        throw new Error(
            `changed since the underground sync was checked (sha256 ${hash})`,
        );
    }
}

// ids may have backslashes on Windows and a ?query
function isScene(id) {
    return id.replaceAll("\\", "/").split("?")[0].endsWith(SCENE);
}

export default function undergroundSyncGuard() {
    let checked = false;
    return {
        name: "dhh-underground-sync-guard",
        transform(code, id) {
            if (!isScene(id)) {
                return undefined;
            }
            try {
                checkScene(code);
                checked = true;
            } catch (error) {
                throw new Error(
                    `underground sync guard: Cesium's Scene.js: ${error.message}`,
                    { cause: error },
                );
            }
            return undefined;
        },
        // a build that never saw Scene.js would ship the sync unchecked; a failed build has its own error
        buildEnd(error) {
            if (error) {
                return;
            }
            if (!checked) {
                throw new Error(
                    "underground sync guard: Scene.js not checked (did Cesium move it?)",
                );
            }
        },
    };
}
