// A Vite plugin for the build: stops it when the installed Cesium packages are not the ones the display fixes were
// checked with. package.json allows newer versions, and the fixes rely on much more of Cesium than Scene.js.
// So `cesium` and every `@cesium/*` package must have the version below, with none added, none missing and no nested
// copy. It changes no code.
// A package is found by its folder name: an npm alias is not seen, nor what a linked package has in its node_modules.
// When it stops: check these again with the new Cesium, and only then update the versions, here and in
// test/unit/specs/cesiumVersionGuard.spec.js:
// - the ground atmosphere without NaN (scripts/ground-atmosphere-guard.mjs)
// - the underground sync, with the sha256 of Scene.js (scripts/underground-sync-guard.mjs)
// - over the flat globe the track and the vehicle stay on top of the ground (CesiumViewer.vue)
// - the camera stays 0.3 m above the ground, and a locked view comes to rest (groundClearance.js)
// - the timeline labels and the clock's date are in the flight's zone (clockLabels.js; Timeline's private makeLabel
//   and _timeBarSecondsSpan)
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const CHECKED_VERSIONS = {
    cesium: "1.146.0",
    "@cesium/core": "0.1.0",
    "@cesium/engine": "26.4.0",
    "@cesium/wasm-splats": "0.1.0-alpha.2",
    "@cesium/widgets": "16.3.0",
};

function entries(dir) {
    return existsSync(dir) ? readdirSync(dir, { withFileTypes: true }) : [];
}

// The versions of cesium and the @cesium packages under root's node_modules, by their path there: a nested copy,
// also one inside another package, keeps its whole path
export function installedVersions(root) {
    const found = {};
    const scan = (modules, prefix) => {
        const visit = (name, entry) => {
            const dir = join(modules, name);
            const manifest = join(dir, "package.json");
            if (
                (name === "cesium" || name.startsWith("@cesium/")) &&
                existsSync(manifest)
            ) {
                found[prefix + name] = JSON.parse(
                    readFileSync(manifest, "utf8"),
                ).version;
            }
            // not through links, which may lead back up
            if (entry.isDirectory()) {
                scan(
                    join(dir, "node_modules"),
                    `${prefix}${name}/node_modules/`,
                );
            }
        };
        for (const entry of entries(modules)) {
            if (entry.name.startsWith("@")) {
                for (const scoped of entries(join(modules, entry.name))) {
                    visit(`${entry.name}/${scoped.name}`, scoped);
                }
            } else if (!entry.name.startsWith(".")) {
                visit(entry.name, entry);
            }
        }
    };
    scan(join(root, "node_modules"), "");
    return found;
}

function difference(name, installed, checked) {
    if (installed === undefined) {
        return `${name} is missing, checked with ${checked}`;
    }
    if (checked === undefined) {
        return `${name} is ${installed}, not there when checked`;
    }
    return `${name} is ${installed}, checked with ${checked}`;
}

export function checkVersions(installed) {
    const names = Object.keys({ ...CHECKED_VERSIONS, ...installed }).sort();
    const differences = names
        .filter((name) => installed[name] !== CHECKED_VERSIONS[name])
        .map((name) =>
            difference(name, installed[name], CHECKED_VERSIONS[name]),
        );
    if (differences.length > 0) {
        throw new Error(differences.join("; "));
    }
}

export default function cesiumVersionGuard(root = process.cwd()) {
    return {
        name: "dhh-cesium-version-guard",
        buildStart() {
            try {
                checkVersions(installedVersions(root));
            } catch (error) {
                throw new Error(`cesium version guard: ${error.message}`, {
                    cause: error,
                });
            }
        },
    };
}
