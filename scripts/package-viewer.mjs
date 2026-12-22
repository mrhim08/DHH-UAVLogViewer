// Pack the build (dist/) into viewer.zip with its viewer.zip.sha256, for DHHPlanner.
// Usage: node scripts/package-viewer.mjs   (npm run package builds first)
// The zip is deterministic: entries sorted by name, one fixed timestamp, only node:zlib.
import { createHash } from "node:crypto";
import {
    existsSync,
    readdirSync,
    readFileSync,
    statSync,
    writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { deflateRawSync } from "node:zlib";

const DOS_DATE = (1 << 5) | 1; // 1980-01-01: year 0 since 1980, month 1, day 1
const DOS_TIME = 0; // 00:00:00

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
});

function crc32(buf) {
    let c = 0xffffffff;
    for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

// entries: [{ name, data: Buffer }] -> the zip file as a Buffer
export function buildZip(entries) {
    // by code point, not by locale, so the order is the same on every machine
    const sorted = [...entries].sort(
        (a, b) => Number(a.name > b.name) - Number(a.name < b.name),
    );
    const locals = [];
    const centrals = [];
    let offset = 0;
    for (const { name, data } of sorted) {
        const nameBuf = Buffer.from(name, "utf8");
        const raw = Buffer.from(data);
        const packed = deflateRawSync(raw, { level: 9 });
        const stored = packed.length >= raw.length;
        const body = stored ? raw : packed;
        const method = stored ? 0 : 8;
        const crc = crc32(raw);

        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0);
        local.writeUInt16LE(20, 4); // version needed
        local.writeUInt16LE(0x0800, 6); // names are UTF-8
        local.writeUInt16LE(method, 8);
        local.writeUInt16LE(DOS_TIME, 10);
        local.writeUInt16LE(DOS_DATE, 12);
        local.writeUInt32LE(crc, 14);
        local.writeUInt32LE(body.length, 18);
        local.writeUInt32LE(raw.length, 22);
        local.writeUInt16LE(nameBuf.length, 26);
        locals.push(local, nameBuf, body);

        const central = Buffer.alloc(46);
        central.writeUInt32LE(0x02014b50, 0);
        central.writeUInt16LE(20, 4); // version made by
        local.copy(central, 6, 4, 30); // the local header's fields, from version needed on
        central.writeUInt32LE(offset, 42);
        centrals.push(central, nameBuf);

        offset += local.length + nameBuf.length + body.length;
    }
    const centralSize = centrals.reduce((n, b) => n + b.length, 0);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(sorted.length, 8);
    end.writeUInt16LE(sorted.length, 10);
    end.writeUInt32LE(centralSize, 12);
    end.writeUInt32LE(offset, 16);
    return Buffer.concat([...locals, ...centrals, end]);
}

function* walk(dir) {
    for (const name of readdirSync(dir).sort()) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) yield* walk(p);
        else yield p;
    }
}

function main() {
    const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
    const dist = join(root, "dist");
    if (!existsSync(dist)) {
        console.error("dist/ does not exist: run npm run build first");
        return 1;
    }
    const check = spawnSync(
        process.execPath,
        [join(root, "scripts", "check-dist.mjs"), dist, "--csp"],
        {
            stdio: "inherit",
        },
    );
    if (check.status !== 0) {
        console.error("check-dist failed: viewer.zip not created");
        return 1;
    }
    const entries = [...walk(dist)].map((p) => ({
        name: relative(dist, p).split(sep).join("/"),
        data: readFileSync(p),
    }));
    const zip = buildZip(entries);
    const sha256 = createHash("sha256").update(zip).digest("hex");
    writeFileSync(join(root, "viewer.zip"), zip);
    writeFileSync(join(root, "viewer.zip.sha256"), `${sha256}  viewer.zip\n`);
    console.log(
        `viewer.zip: ${entries.length} files, ${zip.length} bytes, sha256 ${sha256}`,
    );
    return 0;
}

if (
    process.argv[1] &&
    resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
    process.exit(main());
}
