// import.meta.glob finds nothing when the module is missing, so the spec file still loads
const modules = import.meta.glob("/src/shared/lib/cesiumBase.js");
const load = async () => {
    const loader = modules["/src/shared/lib/cesiumBase.js"];
    if (!loader)
        throw new Error("src/shared/lib/cesiumBase.js does not exist yet");
    return loader();
};

describe("cesiumBaseUrl", () => {
    test.each([
        ["https://h/index.html?file=x#/plot", "https://h/"],
        ["https://h/sub/", "https://h/sub/"],
        ["https://h/sub/index.html", "https://h/sub/"],
        ["https://h", "https://h/"],
        ["http://localhost:5173/", "http://localhost:5173/"],
        [
            "https://viewer.dhhplanner.example/index.html?file=https://logs.titanplanner.example/a.bin",
            "https://viewer.dhhplanner.example/",
        ],
    ])("%s -> %s", async (href, expected) => {
        const { cesiumBaseUrl } = await load();
        expect(cesiumBaseUrl(href)).toBe(expected);
    });

    test("always ends with a slash", async () => {
        const { cesiumBaseUrl } = await load();
        expect(cesiumBaseUrl("https://h/a/b/c.html#x").endsWith("/")).toBe(
            true,
        );
    });
});
