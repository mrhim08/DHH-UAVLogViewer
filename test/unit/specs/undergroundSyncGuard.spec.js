import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import undergroundSyncGuard, {
    SCENE_SHA256,
    checkScene,
} from "../../../scripts/underground-sync-guard.mjs";

// The underground sync writes Cesium's private scene._globeHeight and scene._cameraUnderground. It is
// right only while a frame of Scene.js runs as it did when the sync was checked. Text cannot show which
// of a file's functions run, so the guard pins the whole file: any change, even in a comment, stops the
// build.
// A failure here after a Cesium upgrade is that alarm, on purpose, and with `npm run dev`, which does not
// run the guard, the only one. Check the sync again with the new Cesium, then update the hash in the
// guard and in this spec.

const SCENE_PATH = "node_modules/@cesium/engine/Source/Scene/Scene.js";
const ID = `/repo/${SCENE_PATH}`;

// computed from the installed Scene.js (Cesium 1.146) apart from the guard
const EXPECTED_SHA256 =
    "edb7c1a7bc1cbcb966bd7e40b65227c8028d9be7fe576516f9f04969537d5b03";

const toLf = (code) => code.replaceAll("\r\n", "\n");
const toCrlf = (code) => code.replaceAll("\n", "\r\n");
const real = toLf(readFileSync(join(process.cwd(), SCENE_PATH), "utf8"));

const sha256 = (text) =>
    createHash("sha256").update(text, "utf8").digest("hex");
const changed = (code) =>
    `changed since the underground sync was checked (sha256 ${sha256(toLf(code))})`;
const PREFIX = "underground sync guard: Cesium's Scene.js: ";
const NOT_CHECKED =
    "underground sync guard: Scene.js not checked (did Cesium move it?)";

function errorOf(run) {
    try {
        run();
    } catch (error) {
        return error;
    }
    return undefined;
}

// replaces the first `from`, which must be there: a change that misses would test nothing
function sub(code, from, to) {
    if (!code.includes(from)) {
        throw new Error(`not in the code: ${from}`);
    }
    return code.replace(from, () => to);
}
const subAll = (code, pairs) =>
    pairs.reduce((text, [from, to]) => sub(text, from, to), code);

// another character at one place
const flip = (code, at) =>
    code.slice(0, at) + (code[at] === "x" ? "y" : "x") + code.slice(at + 1);

const END_FRAME = "    scene.globe.endFrame(frameState);\n";
const TRY = "function tryAndCatchError(scene, functionToExecute) {\n";
const PRE_RENDER = "    this._preRender.raiseEvent(this, time);\n";
const DRAW_CALL = "    tryAndCatchError(this, render);\n";
const POST_RENDER = "    this._postRender.raiseEvent(this, time);\n";

// globe.endFrame moves to a helper declared after render(scene), called after postRender
const lateEndFrame = (code) =>
    subAll(code, [
        [END_FRAME, ""],
        [
            TRY,
            `function endGlobeFrame(scene, frameState) {\n${END_FRAME}}\n\n${TRY}`,
        ],
        [POST_RENDER, `${POST_RENDER}    endGlobeFrame(this, frameState);\n`],
    ]);

// The old Scene.prototype.render stays, word for word, in a branch that never runs. The one that runs
// raises preRender after the draw call, and is spelled so that no search for the old calls finds it
function deadCopy(code) {
    const from = code.indexOf("Scene.prototype.render = function (time) {\n");
    const to = code.indexOf("\n};\n", from) + "\n};\n".length;
    const old = code.slice(from, to);
    const running = subAll(old, [
        ["render = function (time) {", "render = function(time) {"],
        ["this._globeHeightDirty", 'this["_globe" + "HeightDirty"]'],
        [PRE_RENDER, ""],
        [DRAW_CALL, DRAW_CALL + PRE_RENDER.replace("(", " (")],
        [POST_RENDER, POST_RENDER.replace("(", " (")],
        ["creditDisplay.endFrame()", "creditDisplay.endFrame ()"],
    ]);
    return sub(code, old, `if (false) {\n${old}}\n${running}`);
}

// Each change is made inside its test: after a Cesium upgrade one that no longer fits fails alone, and
// does not hide the others
const CHANGES = [
    ["the first character changes", (code) => flip(code, 0)],
    [
        "a character in the middle changes",
        (code) => flip(code, Math.floor(code.length / 2)),
    ],
    ["the last character changes", (code) => flip(code, code.length - 1)],
    [
        "a letter changes case",
        (code) => sub(code, "export default Scene;", "export default scene;"),
    ],
    ["a comment is added at the end", (code) => `${code}// a comment\n`],
    [
        "a comment with no line end is added at the end",
        (code) => `${code}// a comment`,
    ],
    [
        "a word changes in a line comment",
        (code) => sub(code, "// Negate the sun", "// Reverse the sun"),
    ],
    [
        "a word changes in a block comment",
        (code) => sub(code, " * Update and render", " * Refresh and render"),
    ],
    ["a blank line is added at the start", (code) => `\n${code}`],
    ["a blank line is added at the end", (code) => `${code}\n`],
    [
        "a blank line is added between two lines",
        (code) => sub(code, "\n\n", "\n\n\n"),
    ],
    [
        "a blank line between two lines is removed",
        (code) => sub(code, "\n\n", "\n"),
    ],
    [
        "the last line end is removed",
        (code) => sub(code, "export default Scene;\n", "export default Scene;"),
    ],
    [
        "a line is indented by one space more",
        (code) => sub(code, DRAW_CALL, ` ${DRAW_CALL}`),
    ],
    [
        "a line gets a space at its end",
        (code) => sub(code, DRAW_CALL, DRAW_CALL.replace("\n", " \n")),
    ],
    [
        "a space inside a line is removed",
        (code) => sub(code, DRAW_CALL, DRAW_CALL.replace(", ", ",")),
    ],
    [
        "a CR is added inside a line",
        (code) => sub(code, DRAW_CALL, DRAW_CALL.replace(", ", ",\r ")),
    ],
    ["a line end becomes a CR alone", (code) => sub(code, "\n", "\r")],
    ["a line ends with CR CR LF", (code) => sub(code, "\n", "\r\r\n")],
    ["nothing is left", () => ""],
    ["globe.endFrame runs after postRender, in a helper", lateEndFrame],
    ["the checked render is dead code and another one runs", deadCopy],
    [
        "a harmless edit is made far from the frame (stops on purpose)",
        (code) =>
            sub(
                code,
                "  return scene._picking.updateMostDetailedRayPicks(scene);\n",
                "  const picking = scene._picking;\n  return picking.updateMostDetailedRayPicks(scene);\n",
            ),
    ],
];

describe("SCENE_SHA256", () => {
    test("is the hash of the whole Scene.js of Cesium 1.146", () => {
        expect(SCENE_SHA256).toBe(EXPECTED_SHA256);
    });
});

describe("checkScene", () => {
    test("accepts the installed Scene.js", () => {
        expect(checkScene(real)).toBeUndefined();
    });

    test("accepts the installed Scene.js with CRLF line ends", () => {
        const crlf = toCrlf(real);
        expect(crlf).not.toBe(real);
        expect(checkScene(crlf)).toBeUndefined();
    });

    test.each(CHANGES)("throws when %s", (_, change) => {
        const code = change(real);
        expect(code).not.toBe(real);
        const error = errorOf(() => checkScene(code));
        expect(error).toBeInstanceOf(Error);
        expect(error.message).toBe(changed(code));
    });

    test("names the hash with LF line ends for a changed file with CRLF", () => {
        const code = `${real}// a comment\n`;
        const error = errorOf(() => checkScene(toCrlf(code)));
        expect(error).toBeInstanceOf(Error);
        expect(error.message).toBe(changed(code));
    });
});

describe("plugin shape", () => {
    test("is named dhh-underground-sync-guard, with transform and buildEnd", () => {
        const plugin = undergroundSyncGuard();
        expect(plugin.name).toBe("dhh-underground-sync-guard");
        expect(typeof plugin.transform).toBe("function");
        expect(typeof plugin.buildEnd).toBe("function");
    });

    test("returns a new object on every call", () => {
        expect(undergroundSyncGuard()).not.toBe(undergroundSyncGuard());
    });
});

describe("plugin transform", () => {
    const IDS = [
        ["a forward-slash id", ID],
        [
            "a backslash id",
            "C:\\repo\\node_modules\\@cesium\\engine\\Source\\Scene\\Scene.js",
        ],
        ["a ?query suffix", `${ID}?v=1`],
    ];
    const BROKEN = `${real}// a comment\n`;

    test.each(IDS)("checks Scene.js with %s and changes nothing", (_, id) => {
        const plugin = undergroundSyncGuard();
        expect(plugin.transform(real, id)).toBeUndefined();
        expect(() => plugin.buildEnd()).not.toThrow();
    });

    test.each(IDS)("throws for a changed Scene.js, with %s", (_, id) => {
        const plugin = undergroundSyncGuard();
        const error = errorOf(() => plugin.transform(BROKEN, id));
        expect(error).toBeInstanceOf(Error);
        expect(error.message).toBe(PREFIX + changed(BROKEN));
    });

    test("keeps checkScene's error as the cause", () => {
        const plugin = undergroundSyncGuard();
        const error = errorOf(() => plugin.transform(BROKEN, ID));
        expect(error?.cause).toBeInstanceOf(Error);
        expect(error.cause.message).toBe(changed(BROKEN));
    });

    test("a Scene.js that failed the check is not remembered as checked", () => {
        const plugin = undergroundSyncGuard();
        expect(() => plugin.transform(BROKEN, ID)).toThrow(Error);
        expect(errorOf(() => plugin.buildEnd())?.message).toBe(NOT_CHECKED);
    });

    test.each([
        "/repo/node_modules/@cesium/engine/Source/Scene/Globe.js",
        "/repo/node_modules/@cesium/engine/Source/Scene/SceneTransforms.js",
        "/repo/node_modules/other/Source/Scene/Scene.js",
        "/repo/node_modules/@cesium/engine/Source/Core/Scene.js",
        "/repo/src/Scene.js",
        "/repo/src/main.js",
    ])("ignores %s, whatever its code", (id) => {
        const plugin = undergroundSyncGuard();
        expect(plugin.transform("export default 1;", id)).toBeUndefined();
        expect(plugin.transform(real, id)).toBeUndefined();
        expect(errorOf(() => plugin.buildEnd())?.message).toBe(NOT_CHECKED);
    });
});

describe("plugin buildEnd", () => {
    test("does not throw after Scene.js was checked", () => {
        const plugin = undergroundSyncGuard();
        plugin.transform(real, ID);
        expect(() => plugin.buildEnd()).not.toThrow();
    });

    test("throws when Scene.js was never seen", () => {
        const plugin = undergroundSyncGuard();
        const error = errorOf(() => plugin.buildEnd());
        expect(error).toBeInstanceOf(Error);
        expect(error.message).toBe(NOT_CHECKED);
    });

    test("does not throw when the build already failed", () => {
        const plugin = undergroundSyncGuard();
        expect(() => plugin.buildEnd(new Error("x"))).not.toThrow();
    });

    test("two instances share no state", () => {
        const a = undergroundSyncGuard();
        const b = undergroundSyncGuard();
        a.transform(real, ID);
        expect(() => a.buildEnd()).not.toThrow();
        expect(errorOf(() => b.buildEnd())?.message).toBe(NOT_CHECKED);
    });
});
