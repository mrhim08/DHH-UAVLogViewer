// @vitest-environment node
// node: vite.config.js, imported below, builds file URLs that jsdom's URL does not serve
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import cesiumVersionGuard, {
    CHECKED_VERSIONS,
    checkVersions,
    installedVersions,
} from "../../../scripts/cesium-version-guard.mjs";
import viteConfig from "../../../vite.config.js";

// The display fixes reach into Cesium beyond Scene.js, and package.json allows newer versions.
// A failure here after an upgrade is that alarm, on purpose: check the fixes again with the new
// Cesium, then update the versions in the guard and here.

// read from the installed packages, written apart from the guard
const EXPECTED = {
    cesium: "1.146.0",
    "@cesium/core": "0.1.0",
    "@cesium/engine": "26.4.0",
    "@cesium/wasm-splats": "0.1.0-alpha.2",
    "@cesium/widgets": "16.3.0",
};

const roots = [];

// a project folder whose node_modules has the given packages (path under node_modules to version)
function project(packages) {
    const root = mkdtempSync(join(tmpdir(), "cesium-guard-"));
    roots.push(root);
    for (const [path, version] of Object.entries(packages)) {
        const dir = join(root, "node_modules", ...path.split("/"));
        mkdirSync(dir, { recursive: true });
        writeFileSync(
            join(dir, "package.json"),
            JSON.stringify({ name: "x", version }),
        );
    }
    return root;
}

afterEach(() => {
    vi.restoreAllMocks();
    for (const root of roots.splice(0)) {
        rmSync(root, { recursive: true, force: true });
    }
});

function errorOf(run) {
    try {
        run();
    } catch (error) {
        return error;
    }
    return undefined;
}

const without = (name) =>
    Object.fromEntries(
        Object.entries(EXPECTED).filter(([key]) => key !== name),
    );

describe("CHECKED_VERSIONS", () => {
    test("is the five packages of Cesium 1.146", () => {
        expect(CHECKED_VERSIONS).toEqual(EXPECTED);
    });
});

describe("the installed Cesium", () => {
    test("is the five checked packages, with no other copy", () => {
        expect(installedVersions(process.cwd())).toEqual(EXPECTED);
    });

    test("passes the check", () => {
        expect(checkVersions(installedVersions(process.cwd()))).toBeUndefined();
    });
});

describe("installedVersions", () => {
    test("reads cesium and every package of the @cesium scope", () => {
        const packages = { ...EXPECTED, "@cesium/new-thing": "1.0.0" };
        expect(installedVersions(project(packages))).toEqual(packages);
    });

    test("leaves out other packages", () => {
        const root = project({
            cesium: "1.146.0",
            "cesium-extra": "1.0.0",
            "@other/engine": "1.0.0",
            vue: "3.0.0",
            "cesium/node_modules/protobufjs": "8.0.0",
        });
        expect(installedVersions(root)).toEqual({ cesium: "1.146.0" });
    });

    test.each([
        "cesium/node_modules/@cesium/engine",
        "@cesium/widgets/node_modules/@cesium/engine",
        "@cesium/engine/node_modules/cesium",
    ])("lists the nested copy %s under its path", (path) => {
        const packages = { ...EXPECTED, [path]: "9.9.9" };
        expect(installedVersions(project(packages))).toEqual(packages);
    });

    test("lists a copy nested in a nested copy", () => {
        const outer = "cesium/node_modules/@cesium/widgets";
        const packages = {
            ...EXPECTED,
            [outer]: "9.9.9",
            [`${outer}/node_modules/@cesium/core`]: "8.8.8",
        };
        expect(installedVersions(project(packages))).toEqual(packages);
    });

    test("is empty without a node_modules folder", () => {
        expect(installedVersions(project({}))).toEqual({});
    });

    test("is empty when node_modules has no Cesium", () => {
        expect(installedVersions(project({ vue: "3.0.0" }))).toEqual({});
    });
});

describe("checkVersions", () => {
    test("accepts the checked versions, in any order", () => {
        const reversed = Object.fromEntries(Object.entries(EXPECTED).reverse());
        expect(checkVersions(reversed)).toBeUndefined();
    });

    test.each([
        [
            "another version",
            { ...EXPECTED, "@cesium/engine": "26.5.0" },
            "@cesium/engine is 26.5.0, checked with 26.4.0",
        ],
        [
            "an added package",
            { ...EXPECTED, "@cesium/new": "1.0.0" },
            "@cesium/new is 1.0.0, not there when checked",
        ],
        [
            "a missing package",
            without("@cesium/core"),
            "@cesium/core is missing, checked with 0.1.0",
        ],
        [
            "a nested copy, even of the checked version",
            { ...EXPECTED, "cesium/node_modules/@cesium/engine": "26.4.0" },
            "cesium/node_modules/@cesium/engine is 26.4.0, not there when checked",
        ],
    ])("names %s", (_, installed, message) => {
        const error = errorOf(() => checkVersions(installed));
        expect(error).toBeInstanceOf(Error);
        expect(error.message).toBe(message);
    });

    test("lists every difference, sorted by name", () => {
        const installed = {
            "@cesium/widgets": "17.0.0",
            "@cesium/new": "1.0.0",
            cesium: "1.147.0",
            "@cesium/engine": "26.4.0",
            "@cesium/wasm-splats": "0.1.0-alpha.2",
        };
        expect(errorOf(() => checkVersions(installed))?.message).toBe(
            "@cesium/core is missing, checked with 0.1.0; " +
                "@cesium/new is 1.0.0, not there when checked; " +
                "@cesium/widgets is 17.0.0, checked with 16.3.0; " +
                "cesium is 1.147.0, checked with 1.146.0",
        );
    });

    test("names all five when nothing is installed", () => {
        expect(errorOf(() => checkVersions({}))?.message).toBe(
            "@cesium/core is missing, checked with 0.1.0; " +
                "@cesium/engine is missing, checked with 26.4.0; " +
                "@cesium/wasm-splats is missing, checked with 0.1.0-alpha.2; " +
                "@cesium/widgets is missing, checked with 16.3.0; " +
                "cesium is missing, checked with 1.146.0",
        );
    });
});

describe("plugin", () => {
    const upgraded = () => project({ ...EXPECTED, "@cesium/engine": "26.5.0" });
    const DIFFERENCE = "@cesium/engine is 26.5.0, checked with 26.4.0";

    test("is named dhh-cesium-version-guard, with buildStart", () => {
        const plugin = cesiumVersionGuard();
        expect(plugin.name).toBe("dhh-cesium-version-guard");
        expect(typeof plugin.buildStart).toBe("function");
    });

    test("is a new object on every call", () => {
        expect(cesiumVersionGuard()).not.toBe(cesiumVersionGuard());
    });

    test("lets the build start with the checked versions", () => {
        expect(
            cesiumVersionGuard(project(EXPECTED)).buildStart(),
        ).toBeUndefined();
    });

    test("stops the build, with the difference and its cause", () => {
        const plugin = cesiumVersionGuard(upgraded());
        const error = errorOf(() => plugin.buildStart());
        expect(error).toBeInstanceOf(Error);
        expect(error.message).toBe(`cesium version guard: ${DIFFERENCE}`);
        expect(error.cause).toBeInstanceOf(Error);
        expect(error.cause.message).toBe(DIFFERENCE);
    });

    test("checks the current folder when given none", () => {
        vi.spyOn(process, "cwd").mockReturnValue(upgraded());
        const plugin = cesiumVersionGuard();
        expect(errorOf(() => plugin.buildStart())?.message).toBe(
            `cesium version guard: ${DIFFERENCE}`,
        );
    });
});

describe("vite.config.js", () => {
    const names = (command, mode) =>
        viteConfig({ command, mode })
            .plugins.flat()
            .filter(Boolean)
            .map((plugin) => plugin.name);

    test("has the guard in a build", () => {
        expect(names("build", "production")).toContain(
            "dhh-cesium-version-guard",
        );
    });

    test("leaves it out of the dev server", () => {
        expect(names("serve", "development")).not.toContain(
            "dhh-cesium-version-guard",
        );
    });
});
