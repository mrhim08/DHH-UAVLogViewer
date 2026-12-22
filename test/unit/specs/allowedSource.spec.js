// import.meta.glob finds nothing when the module is missing, so the spec file still loads
const modules = import.meta.glob("/src/shared/lib/allowedSource.js");
const load = async () => {
    const loader = modules["/src/shared/lib/allowedSource.js"];
    if (!loader)
        throw new Error("src/shared/lib/allowedSource.js does not exist yet");
    return loader();
};

const ORIGIN = "https://viewer.dhhplanner.example";
const ok = async (u, o = ORIGIN) => (await load()).isAllowedLogUrl(u, o);

describe("isAllowedLogUrl", () => {
    test.each([
        "https://logs.titanplanner.example/flight1.bin",
        "https://logs.titanplanner.example/My%20flight.tlog",
        "https://logs.titanplanner.example:443/flight1.bin",
    ])("allows the log host: %s", async (u) => {
        expect(await ok(u)).toBe(true);
    });

    test("allows the same origin as the page", async () => {
        expect(await ok(`${ORIGIN}/logs/a.bin`)).toBe(true);
        expect(await ok(`${ORIGIN}/a.bin`)).toBe(true);
    });

    test.each([
        ["another host", "https://example.com/a.bin"],
        [
            "plain http on the log host",
            "http://logs.titanplanner.example/a.bin",
        ],
        ["a suffix host", "https://logs.titanplanner.example.evil.com/a.bin"],
        ["a prefix host", "https://evil-logs.titanplanner.example/a.bin"],
        [
            "userinfo disguise",
            "https://logs.titanplanner.example@evil.com/x.bin",
        ],
        ["a non-default port", "https://logs.titanplanner.example:8443/a.bin"],
        ["no file name", "https://logs.titanplanner.example/"],
        ["no path", "https://logs.titanplanner.example"],
        ["two path segments", "https://logs.titanplanner.example/a/b.bin"],
        ["file: scheme", "file:///etc/passwd"],
        ["javascript: scheme", "javascript:alert(1)"],
        ["protocol-relative other host", "//evil.com/a.bin"],
        [
            "same host as the page over http",
            "http://viewer.dhhplanner.example/a.bin",
        ],
    ])("rejects %s", async (_n, u) => {
        expect(await ok(u)).toBe(false);
    });

    test.each([[""], ["not a url"], [undefined], [null], [42]])(
        "returns false without throwing for %j",
        async (u) => {
            const { isAllowedLogUrl } = await load();
            expect(isAllowedLogUrl(u, ORIGIN)).toBe(false);
        },
    );
});
