import { existsSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
import eslint from "vite-plugin-eslint2";
import { viteStaticCopy } from "vite-plugin-static-copy";
import groundAtmosphereGuard from "./scripts/ground-atmosphere-guard.mjs";
import undergroundSyncGuard from "./scripts/underground-sync-guard.mjs";
import cesiumVersionGuard from "./scripts/cesium-version-guard.mjs";

// The commit the app is built from, shown in the sidebar. Read from .git instead of running git;
// in a worktree .git is a file naming its git directory. "unknown" without a repository.
function gitCommit() {
    try {
        const gitDir = statSync(".git").isFile()
            ? readFileSync(".git", "utf8")
                  .replace(/^gitdir:\s*/, "")
                  .trim()
            : ".git";
        const head = readFileSync(join(gitDir, "HEAD"), "utf8").trim();
        if (!head.startsWith("ref: ")) {
            return head; // a detached HEAD is the commit itself
        }
        const ref = head.slice("ref: ".length);
        // a worktree's branches live in the main repository's git directory
        const commonFile = join(gitDir, "commondir");
        const commonDir = existsSync(commonFile)
            ? resolve(gitDir, readFileSync(commonFile, "utf8").trim())
            : gitDir;
        const loose = join(commonDir, ref);
        if (existsSync(loose)) {
            return readFileSync(loose, "utf8").trim();
        }
        const packed = readFileSync(join(commonDir, "packed-refs"), "utf8");
        return packed
            .split("\n")
            .find((line) => line.endsWith(` ${ref}`))
            .slice(0, 40);
    } catch {
        return "unknown";
    }
}

// The build date shown in the sidebar: SOURCE_DATE_EPOCH (seconds) if set, else the commit's
// date, so the same sources build the same files. Never the clock.
function buildDate() {
    const epoch = Number(process.env.SOURCE_DATE_EPOCH);
    if (process.env.SOURCE_DATE_EPOCH && Number.isFinite(epoch)) {
        return new Date(epoch * 1000).toISOString();
    }
    try {
        // eslint-disable-next-line sonarjs/no-os-command-from-path -- git is the only source of the commit date
        return execFileSync("git", ["log", "-1", "--format=%cI"], {
            encoding: "utf8",
        }).trim();
    } catch {
        return "unknown";
    }
}

// Cesium loads its web workers, decoders (ThirdParty: Draco, KTX2), images and widget files at
// runtime from CESIUM_BASE_URL: its built folders go next to index.html
const CESIUM_FOLDERS = ["Workers", "ThirdParty", "Assets", "Widgets"];

export default defineConfig(({ command, mode }) => ({
    // relative URLs: dist/ works wherever it is served from
    base: "./",
    plugins: [
        vue(),
        viteStaticCopy({
            targets: CESIUM_FOLDERS.map((dir) => ({
                src: `node_modules/cesium/Build/Cesium/${dir}`,
                dest: ".",
                // dist/Workers, not dist/node_modules/cesium/Build/Cesium/Workers
                rename: { stripBase: 4 },
            })),
        }),
        // lint the sources while developing, fixing what ESLint can fix (it rewrites them)
        command === "serve" && mode !== "test" && eslint({ fix: true }),
        // Cesium's ground atmosphere without the NaN that paints tiles black; fails a build it cannot guard
        command === "build" && groundAtmosphereGuard(),
        // changes no code; fails a build if the sha256 of Cesium's Scene.js differs from the underground sync's
        command === "build" && undergroundSyncGuard(),
        // changes no code; fails a build whose Cesium packages are not the versions the display fixes were checked with
        command === "build" && cesiumVersionGuard(),
    ],
    define: {
        _COMMIT_: JSON.stringify(gitCommit()),
        _BUILDDATE_: JSON.stringify(buildDate()),
        // Node's name for it, which Plotly's has-hover uses (webpack 5 mapped it by itself)
        global: "globalThis",
    },
    resolve: {
        alias: { "@": fileURLToPath(new URL("src", import.meta.url)) },
    },
    // the vehicle models and the sample log are imported as file URLs
    assetsInclude: ["**/*.glb", "**/*.tlog"],
    build: {
        outDir: "dist",
        // the URLs plot.ardupilot.org has always had (static/...)
        assetsDir: "static",
        // files under 10 kB become data URLs, as with webpack
        assetsInlineLimit: 10000,
        rolldownOptions: {
            output: {
                // the libraries apart from the app, so that a new version of the app does not
                // download them again
                codeSplitting: {
                    // module ids use forward slashes, also on Windows
                    groups: [
                        { name: "cesium", test: /node_modules\/@?cesium\// },
                        { name: "plotly", test: /node_modules\/plotly\.js\// },
                        {
                            name: "vue",
                            test: /node_modules\/(@vue|vue|vue-router)\//,
                        },
                        { name: "vendor", test: /node_modules\// },
                    ],
                },
            },
        },
    },
    // the parser worker is a module worker (new Worker(..., { type: "module" }))
    worker: { format: "es" },
    // the app's page only, not every .html in the project (e.g. the Nightwatch report)
    optimizeDeps: { entries: ["index.html"] },
    server: {
        host: "0.0.0.0",
        port: 8080,
        watch:
            process.env.VITE_USE_POLLING === "true"
                ? { usePolling: true, interval: 500 }
                : undefined,
    },
}));
