// A Vite plugin for the build: guards Cesium's ground atmosphere against a zero camera-to-vertex vector.
// Tiles of level 27 and 28 are smaller than the float32 spacing at Earth-radius coordinates; when such a
// tile's one float32 point is the camera's, normalize(vec3(0.0)) gives NaN and the whole tile is black.
// A source transform, so that a Cesium that changed or moved the statement fails the build.

export const UNGUARDED =
    "vec3 cameraToPositionWC = positionWC - czm_viewerPositionWC;";

// no quote, backslash or line break: it goes inside the shader's double-quoted JS string as it is
export const GUARD =
    "if (cameraToPositionWC == vec3(0.0)) { cameraToPositionWC = vec3(0.0, 0.0, 1.0); }";

const SHADERS = "/@cesium/engine/Source/Shaders/";
const TARGETS = ["GroundAtmosphere.js", "AtmosphereCommon.js"];

// The code with the guard right after the one UNGUARDED, on the same line. Throws unless it occurs
// exactly once: none means Cesium changed it, two would leave one of them unguarded
export function guardShader(code) {
    const parts = code.split(UNGUARDED);
    if (parts.length !== 2) {
        throw new Error(
            `"${UNGUARDED}" occurs ${parts.length - 1} times, not once`,
        );
    }
    return `${parts[0]}${UNGUARDED} ${GUARD}${parts[1]}`;
}

// the target an id names, or undefined (ids may have backslashes on Windows and a ?query)
function targetOf(id) {
    const path = id.replaceAll("\\", "/").split("?")[0];
    return TARGETS.find((name) => path.endsWith(SHADERS + name));
}

export default function groundAtmosphereGuard() {
    const done = new Set();
    return {
        name: "dhh-ground-atmosphere-guard",
        transform(code, id) {
            const name = targetOf(id);
            if (!name) {
                return undefined;
            }
            try {
                const guarded = guardShader(code);
                done.add(name);
                return { code: guarded, map: null };
            } catch (error) {
                throw new Error(
                    `ground atmosphere guard: Cesium's ${name}: ${error.message}`,
                    { cause: error },
                );
            }
        },
        // a build that never saw a target would ship it unguarded; a failed build has its own error
        buildEnd(error) {
            if (error) {
                return;
            }
            const missing = TARGETS.filter((name) => !done.has(name));
            if (missing.length > 0) {
                throw new Error(
                    `ground atmosphere guard: ${missing.join(" and ")} not transformed (did Cesium move it?)`,
                );
            }
        },
    };
}
