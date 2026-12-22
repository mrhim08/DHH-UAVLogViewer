import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import {
    scanText,
    scanDir,
    FORBIDDEN,
    CHANNELS,
    CHANNEL_EXCEPTIONS,
    scanChannels,
    checkCsp,
} from "../../../scripts/check-dist.mjs";

describe("scanText", () => {
    test("finds nothing in clean text", () => {
        expect(scanText("const a = 1; fetch('/local')")).toEqual([]);
    });

    test.each(FORBIDDEN)("finds %s", (s) => {
        expect(scanText(`x ${s} y`)).toContain(s);
    });

    test("ignores case", () => {
        expect(scanText("https://WWW.GoogleTagManager.com/gtag")).toContain(
            "googletagmanager",
        );
        expect(scanText("SERVICEWORKER.REGISTER('/sw.js')")).toContain(
            "serviceWorker.register",
        );
    });

    test("lists each string once", () => {
        expect(scanText("ipapi.co ipapi.co IPAPI.CO")).toEqual(["ipapi.co"]);
    });

    test("does not flag the allowed log host", () => {
        expect(scanText("https://logs.titanplanner.example/a.bin")).toEqual([]);
    });
});

describe("scanDir and the command", () => {
    let dir;
    const put = (rel, text) => {
        const p = join(dir, rel);
        mkdirSync(join(p, ".."), { recursive: true });
        writeFileSync(p, text);
    };
    const run = (...args) =>
        spawnSync(
            process.execPath,
            [join(process.cwd(), "scripts/check-dist.mjs"), ...args],
            {
                encoding: "utf8",
            },
        );
    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), "dist-"));
    });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    test("clean folder exits 0", () => {
        put("index.html", "<html></html>");
        put("assets/a.js", "console.log(1)");
        expect(run(dir).status).toBe(0);
    });

    test("application match exits 1 and names file and string", () => {
        put("assets/index-1.js", "fetch('https://ipapi.co/json')");
        const r = run(dir);
        expect(r.status).toBe(1);
        expect(r.stdout).toContain("assets/index-1.js: ipapi.co");
    });

    test("a tile server in app code fails", () => {
        put(
            "assets/index-1.js",
            "'https://tile.openstreetmap.org/{z}/{x}/{y}.png'",
        );
        expect(run(dir).status).toBe(1);
    });

    test("tile strings in Cesium resources are reported but pass", () => {
        put("ThirdParty/x.js", "https://services.arcgisonline.com/");
        put("assets/cesium-abc.js", "tile.openstreetmap.org");
        const r = run(dir);
        expect(r.status).toBe(0);
        expect(r.stdout).toContain("ThirdParty/x.js: arcgisonline");
        const res = scanDir(dir);
        expect(res.app).toEqual([]);
        expect(res.cesium.length).toBe(2);
    });

    test("tracking strings fail even inside Cesium", () => {
        put("Workers/w.js", "https://www.googletagmanager.com");
        expect(run(dir).status).toBe(1);
    });

    test("--strict fails on a Cesium match", () => {
        put("Widgets/w.css", "virtualearth");
        expect(run(dir).status).toBe(0);
        expect(run(dir, "--strict").status).toBe(1);
    });

    test("source maps are skipped", () => {
        put("assets/a.js.map", "ipapi.co");
        expect(run(dir).status).toBe(0);
    });
});

// Code that opens a channel to the outside without a URL in the source: a socket, a beacon, a
// peer connection. The built app has none; Cesium and Plotly are scanned too, with no free pass.
const SCRIPT = join(process.cwd(), "scripts/check-dist.mjs");
const CHANNEL_SAMPLES = {
    RTCPeerConnection: "const p = new RTCPeerConnection({iceServers: []})",
    "new SharedWorker": "const w = new SharedWorker('/w.js')",
    sendBeacon: "navigator.sendBeacon('/x', data)",
    "new WebSocket": "const s = new WebSocket(url)",
    "new EventSource": "const e = new EventSource(url)",
    WebTransport: "const t = new WebTransport(url)",
    "link dns-prefetch": '<link rel="dns-prefetch" href="//a.example">',
    "link preconnect":
        "<link href='https://a.example' rel='preconnect' crossorigin>",
};

describe("network channels in code", () => {
    test("every sample is listed as a channel", () => {
        expect(CHANNELS.map((c) => c.name).sort()).toEqual(
            Object.keys(CHANNEL_SAMPLES).sort(),
        );
    });

    test.each(Object.entries(CHANNEL_SAMPLES))("finds %s", (name, code) => {
        expect(scanChannels(code)).toContain(name);
    });

    test("finds nothing in clean code", () => {
        expect(
            scanChannels("fetch('/local'); new Worker('/w.js'); new Map()"),
        ).toEqual([]);
        expect(scanChannels('<link rel="icon" href="./favicon.ico">')).toEqual(
            [],
        );
    });

    test("serviceWorker.register is still forbidden", () => {
        expect(FORBIDDEN).toContain("serviceWorker.register");
    });

    test("every exception names a file, a channel and a reason", () => {
        for (const e of CHANNEL_EXCEPTIONS) {
            expect(e.file, JSON.stringify(e)).toMatch(/\S/);
            expect(CHANNELS.map((c) => c.name)).toContain(e.channel);
            expect(e.reason, JSON.stringify(e)).toMatch(/\S{3,}/);
        }
    });
});

describe("network channels in a build folder", () => {
    let dir;
    const put = (rel, text) => {
        mkdirSync(dirname(join(dir, rel)), { recursive: true });
        writeFileSync(join(dir, rel), text);
    };
    const run = (...args) =>
        spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8" });
    beforeEach(() => {
        dir = mkdtempSync(join(tmpdir(), "dist-"));
    });
    afterEach(() => rmSync(dir, { recursive: true, force: true }));

    test.each(Object.entries(CHANNEL_SAMPLES))(
        "%s in app code exits 1 and is named",
        (name, code) => {
            put("static/index-1.js", code);
            const r = run(dir);
            expect(r.status).toBe(1);
            expect(r.stdout).toContain(`static/index-1.js: ${name}`);
        },
    );

    test("a channel inside the Cesium library fails too", () => {
        put("static/cesium-abc.js", "new WebSocket(u)");
        expect(run(dir).status).toBe(1);
    });

    test("a dns-prefetch link in a page fails", () => {
        put(
            "index.html",
            '<html><head><link rel="dns-prefetch" href="//a.example"></head></html>',
        );
        expect(run(dir).status).toBe(1);
    });

    test("an exception clears that file and channel only", () => {
        put("static/lib.js", "new WebSocket(u); navigator.sendBeacon(u)");
        const exceptions = [
            { file: "static/lib.js", channel: "new WebSocket", reason: "test" },
        ];
        const res = scanDir(dir, { exceptions });
        expect(res.failing.map((h) => h.match)).toEqual(["sendBeacon"]);
    });

    test("an exception never covers another file", () => {
        put("static/a.js", "new WebSocket(u)");
        put("static/b.js", "new WebSocket(u)");
        const exceptions = [
            { file: "static/a.js", channel: "new WebSocket", reason: "test" },
        ];
        const res = scanDir(dir, { exceptions });
        expect(res.failing.map((h) => h.file)).toEqual(["static/b.js"]);
    });

    test("an excepted channel is still listed in the output", () => {
        put("static/lib.js", "new WebSocket(u)");
        const res = scanDir(dir, {
            exceptions: [
                {
                    file: "static/lib.js",
                    channel: "new WebSocket",
                    reason: "test",
                },
            ],
        });
        expect(res.failing).toEqual([]);
        expect([...res.app, ...res.cesium].map((h) => h.match)).toContain(
            "new WebSocket",
        );
    });
});

describe("checkCsp", () => {
    const page = (csp) =>
        `<html><head><meta http-equiv="Content-Security-Policy" content="${csp}"></head></html>`;
    const GOOD =
        "default-src 'self'; connect-src 'self' https://logs.titanplanner.example blob: data:";

    test("accepts the policy of the viewer", () => {
        expect(checkCsp(page(GOOD))).toEqual([]);
    });

    test("fails without a CSP meta tag", () => {
        expect(checkCsp("<html></html>").join("\n")).toMatch(
            /no Content-Security-Policy/i,
        );
    });

    test.each([
        ["default-src *", "default-src"],
        ["default-src 'self' https:", "default-src"],
        ["default-src 'self' http:", "default-src"],
        ["default-src 'self' https://cdn.example", "default-src"],
        ["default-src 'self'; connect-src *", "connect-src"],
        ["default-src 'self'; connect-src 'self' https:", "connect-src"],
        ["default-src 'self'; connect-src 'self' http:", "connect-src"],
        [
            "default-src 'self'; connect-src 'self' wss://x.example",
            "connect-src",
        ],
        [
            "default-src 'self'; connect-src 'self' https://other.example",
            "connect-src",
        ],
    ])("rejects %s", (csp, directive) => {
        expect(checkCsp(page(csp)).join("\n")).toContain(directive);
    });

    test("the command checks it with --csp and not without", () => {
        const d = mkdtempSync(join(tmpdir(), "dist-"));
        try {
            writeFileSync(join(d, "index.html"), page("default-src *"));
            const run = (...a) =>
                spawnSync(process.execPath, [SCRIPT, d, ...a], {
                    encoding: "utf8",
                });
            expect(run().status).toBe(0);
            expect(run("--csp").status).toBe(1);
        } finally {
            rmSync(d, { recursive: true, force: true });
        }
    });

    test("the CSP of index.html at the root passes", () => {
        expect(
            checkCsp(readFileSync(join(process.cwd(), "index.html"), "utf8")),
        ).toEqual([]);
    });

    const distIndex = join(process.cwd(), "dist", "index.html");
    test.skipIf(!existsSync(distIndex))(
        "the CSP of dist/index.html passes",
        () => {
            expect(checkCsp(readFileSync(distIndex, "utf8"))).toEqual([]);
        },
    );
});

describe("the real build folder", () => {
    const dist = join(process.cwd(), "dist");
    test.skipIf(!existsSync(dist))(
        "dist has no network channel and a safe CSP",
        () => {
            const r = spawnSync(process.execPath, [SCRIPT, dist, "--csp"], {
                encoding: "utf8",
            });
            expect(r.stdout + r.stderr).not.toMatch(/FAIL/);
            expect(r.status).toBe(0);
        },
    );
});
