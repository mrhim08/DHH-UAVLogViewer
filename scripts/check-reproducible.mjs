// Build twice into two temp folders and compare every file by SHA-256.
// Usage: node scripts/check-reproducible.mjs   (slow: run by hand, not from vitest)
import { createHash } from "node:crypto";
import {
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { spawnSync } from "node:child_process";

function hashes(dir) {
    const out = new Map();
    const walk = (d) => {
        for (const n of readdirSync(d).sort()) {
            const p = join(d, n);
            if (statSync(p).isDirectory()) walk(p);
            else
                out.set(
                    relative(dir, p).split(sep).join("/"),
                    createHash("sha256").update(readFileSync(p)).digest("hex"),
                );
        }
    };
    walk(dir);
    return out;
}

const root = mkdtempSync(join(tmpdir(), "repro-"));
const dirs = [join(root, "a"), join(root, "b")];
try {
    for (const outDir of dirs) {
        const r = spawnSync(
            process.execPath,
            [
                "node_modules/vite/bin/vite.js",
                "build",
                "--outDir",
                outDir,
                "--emptyOutDir",
            ],
            { stdio: "inherit" },
        );
        if (r.status !== 0) {
            console.error(`build into ${outDir} failed (exit ${r.status})`);
            process.exit(2);
        }
    }
    const [a, b] = dirs.map(hashes);
    const names = [...new Set([...a.keys(), ...b.keys()])].sort();
    const diff = names.filter((n) => a.get(n) !== b.get(n));
    diff.forEach((n) =>
        console.log(
            `DIFFERENT: ${n}${!a.has(n) || !b.has(n) ? " (only in one build)" : ""}`,
        ),
    );
    console.log(`${names.length} files, ${diff.length} different`);
    process.exitCode = diff.length ? 1 : 0;
} finally {
    rmSync(root, { recursive: true, force: true });
}
