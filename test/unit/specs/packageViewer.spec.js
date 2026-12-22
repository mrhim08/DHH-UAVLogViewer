import { inflateRawSync } from "node:zlib";

// import.meta.glob finds nothing when the module is missing, so the spec file still loads
const modules = import.meta.glob("/scripts/package-viewer.mjs");
const load = async () => {
    const loader = modules["/scripts/package-viewer.mjs"];
    if (!loader)
        throw new Error("scripts/package-viewer.mjs does not exist yet");
    return loader();
};

// reads a zip through its end-of-central-directory record and central directory
function readZip(buf) {
    let eocd = -1;
    for (let i = buf.length - 22; i >= 0; i--) {
        if (buf.readUInt32LE(i) === 0x06054b50) {
            eocd = i;
            break;
        }
    }
    if (eocd < 0) throw new Error("no end of central directory");
    const count = buf.readUInt16LE(eocd + 10);
    let p = buf.readUInt32LE(eocd + 16);
    const out = [];
    for (let n = 0; n < count; n++) {
        if (buf.readUInt32LE(p) !== 0x02014b50)
            throw new Error("bad central entry");
        const method = buf.readUInt16LE(p + 10);
        const time = buf.readUInt16LE(p + 12);
        const date = buf.readUInt16LE(p + 14);
        const csize = buf.readUInt32LE(p + 20);
        const nameLen = buf.readUInt16LE(p + 28);
        const extraLen = buf.readUInt16LE(p + 30);
        const commentLen = buf.readUInt16LE(p + 32);
        const local = buf.readUInt32LE(p + 42);
        const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
        const lNameLen = buf.readUInt16LE(local + 26);
        const lExtraLen = buf.readUInt16LE(local + 28);
        const start = local + 30 + lNameLen + lExtraLen;
        const raw = buf.subarray(start, start + csize);
        const data = method === 0 ? Buffer.from(raw) : inflateRawSync(raw);
        out.push({ name, data, time, date });
        p += 46 + nameLen + extraLen + commentLen;
    }
    return out;
}

const entries = [
    { name: "index.html", data: Buffer.from("<html></html>") },
    { name: "assets/app.js", data: Buffer.from("console.log(1);".repeat(50)) },
    { name: "a.txt", data: Buffer.alloc(0) },
];

describe("buildZip", () => {
    test("returns a Buffer that reads back with the same names and bytes", async () => {
        const { buildZip } = await load();
        const zip = buildZip(entries);
        expect(Buffer.isBuffer(zip)).toBe(true);
        const back = readZip(zip);
        for (const e of entries) {
            expect(
                back.find((b) => b.name === e.name)?.data.equals(e.data),
            ).toBe(true);
        }
        expect(back).toHaveLength(entries.length);
    });

    test("is byte-identical for the same input", async () => {
        const { buildZip } = await load();
        expect(
            buildZip(entries).equals(buildZip(entries.map((e) => ({ ...e })))),
        ).toBe(true);
    });

    test("is byte-identical whatever the input order, entries sorted by name", async () => {
        const { buildZip } = await load();
        const a = buildZip(entries);
        const b = buildZip([...entries].reverse());
        expect(a.equals(b)).toBe(true);
        const names = readZip(a).map((e) => e.name);
        expect(names).toEqual([...names].sort());
    });

    test("uses one fixed timestamp, whatever the clock says", async () => {
        const { buildZip } = await load();
        const first = buildZip(entries);
        const back = readZip(first);
        expect(new Set(back.map((e) => `${e.date}:${e.time}`)).size).toBe(1);
        const realNow = Date.now;
        Date.now = () => realNow() + 86400000 * 400;
        try {
            expect(buildZip(entries).equals(first)).toBe(true);
        } finally {
            Date.now = realNow;
        }
    });

    test("handles an empty list", async () => {
        const { buildZip } = await load();
        expect(readZip(buildZip([]))).toEqual([]);
    });
});
