import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import groundAtmosphereGuard, {
    UNGUARDED,
    GUARD,
    guardShader,
} from "../../../scripts/ground-atmosphere-guard.mjs";

const SHADER_DIR = "node_modules/@cesium/engine/Source/Shaders";
const GROUND = "GroundAtmosphere.js";
const COMMON = "AtmosphereCommon.js";
const TARGETS = [GROUND, COMMON];

const real = {};
for (const name of TARGETS) {
    real[name] = readFileSync(join(process.cwd(), SHADER_DIR, name), "utf8");
}

const idOf = (name) =>
    `/repo/node_modules/@cesium/engine/Source/Shaders/${name}`;

// The shipped module text is `export default "…";`: evaluate it to get the GLSL.
/* eslint-disable sonarjs/code-eval -- evaluates Cesium's own shipped text in a fresh vm context */
const glslOf = (moduleText) =>
    runInNewContext(moduleText.replace("export default", "").trim());
/* eslint-enable sonarjs/code-eval */

const transformAll = (plugin) => {
    for (const name of TARGETS) {
        plugin.transform(real[name], idOf(name));
    }
};

describe("constants", () => {
    test("UNGUARDED is the exact Cesium statement", () => {
        expect(UNGUARDED).toBe(
            "vec3 cameraToPositionWC = positionWC - czm_viewerPositionWC;",
        );
    });

    test("GUARD is the exact replacement of a zero direction", () => {
        expect(GUARD).toBe(
            "if (cameraToPositionWC == vec3(0.0)) { cameraToPositionWC = vec3(0.0, 0.0, 1.0); }",
        );
    });

    test("GUARD cannot break a double-quoted JS string", () => {
        expect(GUARD).not.toContain('"');
        expect(GUARD).not.toContain("\\");
        expect(GUARD).not.toMatch(/[\r\n]/);
    });
});

describe("guardShader on synthetic text", () => {
    test("inserts a space and the guard right after the one statement", () => {
        expect(guardShader(`a ${UNGUARDED} b`)).toBe(
            `a ${UNGUARDED} ${GUARD} b`,
        );
    });

    test("changes nothing before or after the statement", () => {
        const before = 'head "x" \\n\\\n    ';
        const after = '\\n\\\n    normalize(cameraToPositionWC);\\n\\\n";';
        const out = guardShader(before + UNGUARDED + after);
        expect(out.startsWith(before + UNGUARDED)).toBe(true);
        expect(out.endsWith(after)).toBe(true);
        expect(out).toBe(before + UNGUARDED + " " + GUARD + after);
    });

    test("adds no line break", () => {
        const input = `l1\nl2 ${UNGUARDED}\\n\\\nl3`;
        const out = guardShader(input);
        expect(out.split("\n").length).toBe(input.split("\n").length);
        expect(out).toContain(`${UNGUARDED} ${GUARD}\\n\\\n`);
    });

    test("throws when the statement is absent", () => {
        expect(() => guardShader("void main() {}")).toThrow(Error);
        expect(() => guardShader("")).toThrow(Error);
    });

    test("throws when the statement occurs twice", () => {
        expect(() => guardShader(`${UNGUARDED}\n${UNGUARDED}`)).toThrow(Error);
    });

    test("throws when the statement is already guarded twice over", () => {
        expect(() => guardShader(`${UNGUARDED} ${UNGUARDED}`)).toThrow(Error);
    });
});

// A failure in this block after a Cesium upgrade is the intended alarm
// (the line changed or moved), not a flaky test.
describe.each(TARGETS)("guardShader on the shipped %s", (name) => {
    test("the statement occurs exactly once", () => {
        expect(real[name].split(UNGUARDED).length - 1).toBe(1);
    });

    test("the guarded text is still a module whose GLSL only gained the guard", () => {
        const original = glslOf(real[name]);
        const guarded = glslOf(guardShader(real[name]));
        expect(typeof original).toBe("string");
        expect(guarded).toBe(
            original.replace(UNGUARDED, `${UNGUARDED} ${GUARD}`),
        );
        expect(guarded.split(GUARD).length - 1).toBe(1);
    });

    test("the module text outside the statement is unchanged", () => {
        const out = guardShader(real[name]);
        expect(out).toBe(
            real[name].replace(UNGUARDED, `${UNGUARDED} ${GUARD}`),
        );
    });
});

describe("plugin shape", () => {
    test("has a non-empty name, transform and buildEnd", () => {
        const plugin = groundAtmosphereGuard();
        expect(typeof plugin.name).toBe("string");
        expect(plugin.name.length).toBeGreaterThan(0);
        expect(typeof plugin.transform).toBe("function");
        expect(typeof plugin.buildEnd).toBe("function");
    });

    test("returns a new object on every call", () => {
        expect(groundAtmosphereGuard()).not.toBe(groundAtmosphereGuard());
    });
});

describe("plugin transform", () => {
    test.each(TARGETS)("guards %s with a forward-slash id", (name) => {
        const plugin = groundAtmosphereGuard();
        expect(plugin.transform(real[name], idOf(name))).toEqual({
            code: guardShader(real[name]),
            map: null,
        });
    });

    test.each(TARGETS)("guards %s with a backslash id", (name) => {
        const plugin = groundAtmosphereGuard();
        const id = `C:\\repo\\node_modules\\@cesium\\engine\\Source\\Shaders\\${name}`;
        expect(plugin.transform(real[name], id)).toEqual({
            code: guardShader(real[name]),
            map: null,
        });
    });

    test.each(TARGETS)("guards %s with a ?query suffix", (name) => {
        const plugin = groundAtmosphereGuard();
        expect(plugin.transform(real[name], `${idOf(name)}?v=1`)).toEqual({
            code: guardShader(real[name]),
            map: null,
        });
    });

    test.each([
        "/repo/node_modules/@cesium/engine/Source/Shaders/GlobeFS.js",
        "/repo/src/GroundAtmosphere.js",
        "/repo/node_modules/other/Source/Shaders/AtmosphereCommon.js",
        "/repo/node_modules/@cesium/engine/Source/Shaders/Other/GroundAtmosphere.js",
        "/repo/src/main.js",
    ])("ignores %s", (id) => {
        const plugin = groundAtmosphereGuard();
        const result = plugin.transform(real[GROUND], id);
        expect(result == null).toBe(true);
    });

    test("ignored ids are not remembered as done", () => {
        const plugin = groundAtmosphereGuard();
        plugin.transform(real[GROUND], "/repo/src/GroundAtmosphere.js");
        plugin.transform(
            real[COMMON],
            "/repo/node_modules/other/Source/Shaders/AtmosphereCommon.js",
        );
        expect(() => plugin.buildEnd()).toThrow(Error);
    });

    test.each(TARGETS)(
        "throws naming %s when its code lacks the statement",
        (name) => {
            const plugin = groundAtmosphereGuard();
            expect(() =>
                plugin.transform("export default 'x';", idOf(name)),
            ).toThrow(name);
        },
    );

    test.each(TARGETS)("throws when %s has the statement twice", (name) => {
        const plugin = groundAtmosphereGuard();
        const twice = `${real[name]}\n${UNGUARDED}`;
        expect(() => plugin.transform(twice, idOf(name))).toThrow(Error);
    });
});

describe("plugin buildEnd", () => {
    test("does not throw after both targets were transformed", () => {
        const plugin = groundAtmosphereGuard();
        transformAll(plugin);
        expect(() => plugin.buildEnd()).not.toThrow();
    });

    test("throws naming AtmosphereCommon.js when only GroundAtmosphere.js was done", () => {
        const plugin = groundAtmosphereGuard();
        plugin.transform(real[GROUND], idOf(GROUND));
        expect(() => plugin.buildEnd()).toThrow(COMMON);
        expect(() => plugin.buildEnd()).not.toThrow(GROUND);
    });

    test("throws naming GroundAtmosphere.js when only AtmosphereCommon.js was done", () => {
        const plugin = groundAtmosphereGuard();
        plugin.transform(real[COMMON], idOf(COMMON));
        expect(() => plugin.buildEnd()).toThrow(GROUND);
        expect(() => plugin.buildEnd()).not.toThrow(COMMON);
    });

    test("throws naming both files when none was done", () => {
        const plugin = groundAtmosphereGuard();
        expect(() => plugin.buildEnd()).toThrow(GROUND);
        expect(() => plugin.buildEnd()).toThrow(COMMON);
    });

    test("does not throw when the build already failed", () => {
        const plugin = groundAtmosphereGuard();
        expect(() => plugin.buildEnd(new Error("x"))).not.toThrow();
    });

    test("does not throw for a failed build even after one target", () => {
        const plugin = groundAtmosphereGuard();
        plugin.transform(real[GROUND], idOf(GROUND));
        expect(() => plugin.buildEnd(new Error("x"))).not.toThrow();
    });

    test("two instances share no state", () => {
        const a = groundAtmosphereGuard();
        const b = groundAtmosphereGuard();
        transformAll(a);
        expect(() => a.buildEnd()).not.toThrow();
        expect(() => b.buildEnd()).toThrow(Error);
    });

    test("a half-done instance does not complete another one", () => {
        const a = groundAtmosphereGuard();
        const b = groundAtmosphereGuard();
        a.transform(real[GROUND], idOf(GROUND));
        b.transform(real[COMMON], idOf(COMMON));
        expect(() => a.buildEnd()).toThrow(COMMON);
        expect(() => b.buildEnd()).toThrow(GROUND);
    });
});
