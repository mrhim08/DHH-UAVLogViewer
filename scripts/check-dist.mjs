// Scan a build folder for strings that would mean a connection to the outside.
// Usage: node scripts/check-dist.mjs [folder=dist] [--strict] [--csp]
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const FORBIDDEN = [
    "googletagmanager",
    "google-analytics",
    "ipapi.co",
    "ipwho.is",
    "iana.org",
    "titan-dynamics",
    "icanhazip",
    "galvanicloop",
    "maptiler",
    "mt{s}.google",
    "google.com/vt",
    "virtualearth",
    "arcgisonline",
    "kartverket",
    "openseamap",
    "tile.openstreetmap",
    "serviceWorker.register",
    "workbox",
];

// These fail even inside the Cesium library: they are tracking, lookups or keys
export const ALWAYS_FAIL = [
    "googletagmanager",
    "google-analytics",
    "ipapi.co",
    "ipwho.is",
    "icanhazip",
    "galvanicloop",
    "titan-dynamics",
    "maptiler",
    "iana.org",
];

// Code that opens a channel to the outside without a URL in the source. These fail everywhere,
// the libraries included, unless listed in CHANNEL_EXCEPTIONS
export const CHANNELS = [
    { name: "RTCPeerConnection", pattern: /RTCPeerConnection\b/ },
    { name: "new SharedWorker", pattern: /\bnew\s+(?:\w+\.)*SharedWorker\b/ },
    { name: "sendBeacon", pattern: /\bsendBeacon\b/ },
    { name: "new WebSocket", pattern: /\bnew\s+(?:\w+\.)*WebSocket\b/ },
    { name: "new EventSource", pattern: /\bnew\s+(?:\w+\.)*EventSource\b/ },
    { name: "WebTransport", pattern: /\bWebTransport\b/ },
    { name: "link dns-prefetch", pattern: /<link\b[^>]*\bdns-prefetch\b/i },
    { name: "link preconnect", pattern: /<link\b[^>]*\bpreconnect\b/i },
];

// { file, channel, reason }: file as printed (relative to the folder), channel a name above
export const CHANNEL_EXCEPTIONS = [];

// The one outside host the page may connect to (see src/shared/lib/allowedSource.js)
const LOG_ORIGIN = "https://logs.titanplanner.example";

const TEXT_EXT = new Set([".js", ".mjs", ".css", ".html", ".json"]);
const CESIUM_FOLDERS = ["Workers", "ThirdParty", "Assets", "Widgets"];

// Distinct forbidden strings found in text, case-insensitive, as listed in FORBIDDEN
export function scanText(text) {
    const lower = String(text ?? "").toLowerCase();
    return FORBIDDEN.filter((s) => lower.includes(s.toLowerCase()));
}

// Names of the channels found in text, as listed in CHANNELS
export function scanChannels(text) {
    return CHANNELS.filter((c) => c.pattern.test(text)).map((c) => c.name);
}

// Problems in the page's CSP meta tag, [] if none. Every directive may only name the page itself,
// blob: and data:, and connect-src also the log host
export function checkCsp(html) {
    const metas =
        html.replace(/<!--[\s\S]*?-->/g, "").match(/<meta\b[^>]*>/gi) ?? [];
    const meta = metas.find((m) =>
        /http-equiv=["']?Content-Security-Policy["'\s]/i.test(m),
    );
    const policy = meta?.match(/\bcontent=(["'])(.*?)\1/is)?.[2];
    if (!policy) return ["no Content-Security-Policy meta tag"];
    const problems = [];
    const directives = policy.split(";").map((d) => d.trim().split(/\s+/));
    if (!directives.some(([name]) => name.toLowerCase() === "default-src")) {
        problems.push("default-src is missing");
    }
    for (const [name, ...sources] of directives) {
        const directive = name.toLowerCase();
        for (const source of sources) {
            const allowed =
                source.startsWith("'") || // 'self', 'none', 'unsafe-eval'...
                source === "blob:" ||
                source === "data:" ||
                (directive === "connect-src" && source === LOG_ORIGIN);
            if (!allowed) problems.push(`${directive} allows ${source}`);
        }
    }
    return problems;
}

// Cesium's copied resource folders, and a chunk named after it or holding its Ion client
export function isCesiumFile(relPath, text = "") {
    const parts = relPath.split(/[\\/]/);
    if (CESIUM_FOLDERS.includes(parts[0])) return true;
    if (/cesium/i.test(parts[parts.length - 1])) return true;
    return (
        text.includes("defaultAccessToken") && text.includes("CESIUM_BASE_URL")
    );
}

function* walk(dir) {
    for (const name of readdirSync(dir).sort()) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) yield* walk(p);
        else yield p;
    }
}

function isExcepted({ file, match }, exceptions) {
    return exceptions.some((e) => e.file === file && e.channel === match);
}

// Returns { app, cesium, failing }, each [{file, match}]
export function scanDir(
    dir,
    { strict = false, exceptions = CHANNEL_EXCEPTIONS } = {},
) {
    const result = { app: [], cesium: [], failing: [] };
    for (const path of walk(dir)) {
        const ext = path.slice(path.lastIndexOf(".")).toLowerCase();
        if (!TEXT_EXT.has(ext)) continue; // .map and binaries are skipped
        const rel = relative(dir, path).split(sep).join("/");
        const text = readFileSync(path, "utf8");
        const found = scanText(text);
        const channels = scanChannels(text).map((match) => ({
            file: rel,
            match,
        }));
        const cesium = isCesiumFile(rel, text);
        for (const match of found) {
            const hit = { file: rel, match };
            (cesium ? result.cesium : result.app).push(hit);
            const lowerAlways = ALWAYS_FAIL.map((s) => s.toLowerCase());
            if (
                strict ||
                !cesium ||
                lowerAlways.includes(match.toLowerCase())
            ) {
                result.failing.push(hit);
            }
        }
        (cesium ? result.cesium : result.app).push(...channels);
        result.failing.push(
            ...channels.filter((h) => !isExcepted(h, exceptions)),
        );
    }
    return result;
}

function main(argv) {
    const strict = argv.includes("--strict");
    const dir = resolve(argv.find((a) => !a.startsWith("--")) ?? "dist");
    let result;
    let csp = [];
    try {
        result = scanDir(dir, { strict });
        if (argv.includes("--csp"))
            csp = checkCsp(readFileSync(join(dir, "index.html"), "utf8"));
    } catch (e) {
        console.error(`cannot scan ${dir}: ${e.message}`);
        return 2;
    }
    console.log("In application code:");
    result.app.forEach((h) => console.log(`${h.file}: ${h.match}`));
    console.log("In the Cesium library:");
    result.cesium.forEach((h) => console.log(`${h.file}: ${h.match}`));
    csp.forEach((p) => console.error(`FAIL: index.html CSP: ${p}`));
    if (result.failing.length) {
        console.error(`FAIL: ${result.failing.length} forbidden match(es)`);
    }
    if (csp.length || result.failing.length) return 1;
    console.log("OK: no forbidden strings");
    return 0;
}

if (
    process.argv[1] &&
    resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
    process.exit(main(process.argv.slice(2)));
}
