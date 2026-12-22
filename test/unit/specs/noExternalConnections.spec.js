import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { FORBIDDEN } from "../../../scripts/check-dist.mjs";

const ROOT = process.cwd();
const TEXT = /\.(js|mjs|vue|css|scss|html|json|md)$/i;

function walk(dir, out = []) {
    for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (name === ".git") continue;
        if (statSync(p).isDirectory()) walk(p, out);
        else if (TEXT.test(name)) out.push(p);
    }
    return out;
}

// every application source file, the JsDataflashParser submodule included
const files = [
    join(ROOT, "index.html"),
    join(ROOT, "vite.config.js"),
    join(ROOT, "package.json"),
    ...walk(join(ROOT, "src")),
].map((p) => ({
    path: relative(ROOT, p).replaceAll("\\", "/"),
    text: readFileSync(p, "utf8"),
}));

const offenders = (needle, { caseSensitive = false } = {}) =>
    files
        .filter((f) =>
            caseSensitive
                ? f.text.includes(needle)
                : f.text.toLowerCase().includes(needle.toLowerCase()),
        )
        .map((f) => f.path);

describe("no connection to the outside in the sources", () => {
    test.each(FORBIDDEN)("no source mentions %s", (needle) => {
        expect(offenders(needle)).toEqual([]);
    });

    test("no Google Analytics gtag", () => {
        expect(offenders("gtag(")).toEqual([]);
    });

    test("no is-online package", () => {
        expect(offenders("is-online", { caseSensitive: true })).toEqual([]);
    });

    test("no service worker or PWA plugin", () => {
        expect([
            ...offenders("vite-plugin-pwa"),
            ...offenders("virtual:pwa-register"),
        ]).toEqual([]);
    });
});

describe("index.html", () => {
    const html = readFileSync(join(ROOT, "index.html"), "utf8");
    const csp = () => {
        const m = html.match(
            /<meta[^>]+http-equiv=["']Content-Security-Policy["'][^>]*>/i,
        );
        expect(
            m,
            "index.html has no Content-Security-Policy meta tag",
        ).not.toBeNull();
        const content = m[0].match(/content=("([^"]*)"|'([^']*)')/i);
        const directives = {};
        for (const d of (content[2] ?? content[3]).split(";")) {
            const [name, ...vals] = d.trim().split(/\s+/);
            if (name) directives[name] = vals;
        }
        return directives;
    };

    test("CSP default-src is 'self'", () => {
        expect(csp()["default-src"]).toEqual(["'self'"]);
    });

    test("CSP connect-src allows only self, the log host, blob: and data:", () => {
        expect([...csp()["connect-src"]].sort()).toEqual(
            [
                "'self'",
                "https://logs.titanplanner.example",
                "blob:",
                "data:",
            ].sort(),
        );
    });

    test("no script or link points to an external host", () => {
        const refs = [
            ...html.matchAll(
                /<(?:script|link)\b[^>]*?\b(?:src|href)=["']([^"']+)["']/gi,
            ),
        ].map((m) => m[1]);
        expect(refs.filter((u) => /^(https?:)?\/\//i.test(u))).toEqual([]);
    });

    test("title contains DHH", () => {
        expect(html.match(/<title>([^<]*)<\/title>/i)?.[1] ?? "").toContain(
            "DHH",
        );
    });

    test("no Titan branding in index.html", () => {
        expect(html).not.toContain("Titan");
    });

    test("no Titan branding in Sidebar.vue", () => {
        const sidebar = readFileSync(
            join(ROOT, "src/features/sidebar/components/Sidebar.vue"),
            "utf8",
        );
        expect(sidebar).not.toContain("Titan");
    });
});

describe("package.json packaging", () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));

    test("has a package script that calls the packager", () => {
        expect(pkg.scripts.package, "no package script").toBeDefined();
        expect(pkg.scripts.package).toContain("scripts/package-viewer.mjs");
    });
});

describe("index.html CSP, WebView2 contract", () => {
    const html = readFileSync(join(ROOT, "index.html"), "utf8");
    const directives = () => {
        const m = html.match(
            /<meta[^>]+http-equiv=["']Content-Security-Policy["'][^>]*>/i,
        );
        expect(
            m,
            "index.html has no Content-Security-Policy meta tag",
        ).not.toBeNull();
        const content = m[0].match(/content=("([^"]*)"|'([^']*)')/i);
        const out = {};
        for (const d of (content[2] ?? content[3]).split(";")) {
            const [name, ...vals] = d.trim().split(/\s+/);
            if (name) out[name] = vals;
        }
        return out;
    };

    test("script-src allows 'self', 'unsafe-eval' and 'wasm-unsafe-eval' (Cesium needs them)", () => {
        const s = directives()["script-src"] ?? [];
        expect(s).toContain("'self'");
        expect(s).toContain("'unsafe-eval'");
        expect(s).toContain("'wasm-unsafe-eval'");
    });

    test("script-src has no 'unsafe-inline' and no outside host", () => {
        const s = directives()["script-src"] ?? [];
        expect(s).not.toContain("'unsafe-inline'");
        expect(s.filter((v) => /^(https?:)?\/\//i.test(v))).toEqual([]);
    });

    test("no directive names a host except the log host", () => {
        const hosts = Object.values(directives())
            .flat()
            .filter((v) => /^(https?|wss?):\/\//i.test(v) || /^\/\//.test(v));
        expect(
            hosts.filter((h) => h !== "https://logs.titanplanner.example"),
        ).toEqual([]);
    });

    test("object-src 'none', base-uri 'self', form-action 'none'", () => {
        const d = directives();
        expect(d["object-src"]).toEqual(["'none'"]);
        expect(d["base-uri"]).toEqual(["'self'"]);
        expect(d["form-action"]).toEqual(["'none'"]);
    });
});

describe("Cesium base URL", () => {
    const vite = readFileSync(join(ROOT, "vite.config.js"), "utf8");

    test("vite.config.js does not define CESIUM_BASE_URL as an empty string", () => {
        // an empty base makes Cesium ask for index.html/Assets/... when the page is index.html?file=
        expect(vite).not.toMatch(
            /CESIUM_BASE_URL\s*:\s*JSON\.stringify\(\s*(""|''|``)\s*\)/,
        );
        expect(vite).not.toMatch(/CESIUM_BASE_URL\s*:\s*(""|'')/);
    });

    test("the sources assign window.CESIUM_BASE_URL from cesiumBaseUrl()", () => {
        const user = files.filter(
            (f) =>
                /window\.CESIUM_BASE_URL\s*=/.test(f.text) &&
                /cesiumBaseUrl\s*\(/.test(f.text),
        );
        expect(
            user.map((f) => f.path),
            "nothing sets window.CESIUM_BASE_URL",
        ).not.toEqual([]);
    });
});

describe("reproducible build", () => {
    const vite = readFileSync(join(ROOT, "vite.config.js"), "utf8");

    test("vite.config.js never reads the clock", () => {
        expect(vite).not.toMatch(/new\s+Date\(\s*\)/);
        expect(vite).not.toMatch(/Date\.now\(\s*\)/);
    });

    test("the build date comes from SOURCE_DATE_EPOCH or the commit", () => {
        expect(vite).toContain("SOURCE_DATE_EPOCH");
    });
});
