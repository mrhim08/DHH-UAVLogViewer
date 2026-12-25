// Which message types the page still has to ask for, and which ones will never come.

// imported in each test, so that each one reports on its own while the module does not exist
// (a path in a variable: Vite fails the whole file on a literal path that is not there)
const MODULE = "@/features/plot/lib/messageLoading.js";
const load = () => import(/* @vite-ignore */ MODULE);

const state = (over = {}) => ({
    messages: {},
    typesLoading: {},
    typesFailed: {},
    logGeneration: 4,
    ...over,
});

// the requests made through the callback, as [type, generation]
function recorder() {
    const asked = [];
    return { asked, request: (...args) => asked.push(args) };
}

describe("requestMissing", () => {
    test("asks for a type that is not loaded, with the log's generation", async () => {
        const { requestMissing } = await load();
        const s = state();
        const { asked, request } = recorder();
        expect(requestMissing(s, ["FMTU"], request)).toEqual(["FMTU"]);
        expect(asked).toEqual([["FMTU", 4]]);
        expect(s.typesLoading).toEqual({ FMTU: true });
    });

    test("asks once for a type named twice", async () => {
        const { requestMissing } = await load();
        const { asked, request } = recorder();
        const types = ["GPS[0]", "BARO", "GPS[0]"];
        expect(requestMissing(state(), types, request)).toEqual([
            "GPS[0]",
            "BARO",
        ]);
        expect(asked).toEqual([
            ["GPS[0]", 4],
            ["BARO", 4],
        ]);
    });

    test.each([
        ["loaded", { messages: { ATT: {} } }],
        ["already asked for", { typesLoading: { ATT: true } }],
        ["known to fail", { typesFailed: { ATT: true } }],
    ])("does not ask for a type %s", async (_, over) => {
        const { requestMissing } = await load();
        const { asked, request } = recorder();
        expect(requestMissing(state(over), ["ATT"], request)).toEqual([]);
        expect(asked).toEqual([]);
    });

    test("does not ask again on a second call", async () => {
        const { requestMissing } = await load();
        const s = state();
        const { asked, request } = recorder();
        requestMissing(s, ["FMTU"], request);
        expect(requestMissing(s, ["FMTU"], request)).toEqual([]);
        expect(asked).toHaveLength(1);
    });
});

describe("typeLoadDone", () => {
    test("reports a type that arrived", async () => {
        const { typeLoadDone } = await load();
        const s = state({
            messages: { ATT: {} },
            typesLoading: { ATT: true },
        });
        expect(typeLoadDone(s, { type: "ATT", generation: 4 })).toEqual({
            type: "ATT",
            failed: false,
        });
        expect(s.typesLoading).toEqual({});
        expect(s.typesFailed).toEqual({});
    });

    test("marks a type that did not arrive as failed", async () => {
        const { typeLoadDone } = await load();
        const s = state({ typesLoading: { FMTU: true, GPS: true } });
        expect(typeLoadDone(s, { type: "FMTU", generation: 4 })).toEqual({
            type: "FMTU",
            failed: true,
        });
        expect(s.typesLoading).toEqual({ GPS: true });
        expect(s.typesFailed).toEqual({ FMTU: true });
    });

    test.each([3, 5])(
        "ignores a reply for another log (generation %s)",
        async (generation) => {
            const { typeLoadDone } = await load();
            const s = state({ typesLoading: { FMTU: true } });
            expect(typeLoadDone(s, { type: "FMTU", generation })).toBeNull();
            expect(s).toEqual(state({ typesLoading: { FMTU: true } }));
        },
    );
});

describe("expressionStatus", () => {
    test("is ready for an expression without messages", async () => {
        const { expressionStatus } = await load();
        expect(expressionStatus(state(), [])).toEqual({
            status: "ready",
            message: null,
        });
    });

    test("is ready when every message is loaded", async () => {
        const { expressionStatus } = await load();
        const s = state({ messages: { ATT: {}, GPS: {} } });
        expect(expressionStatus(s, ["ATT", "GPS"])).toEqual({
            status: "ready",
            message: null,
        });
    });

    test("waits for the first message that is not loaded", async () => {
        const { expressionStatus } = await load();
        const s = state({ messages: { ATT: {} } });
        expect(expressionStatus(s, ["ATT", "FMTU", "BARO"])).toEqual({
            status: "waiting",
            message: "FMTU",
        });
    });

    test("fails on the first failed message, also after a waiting one", async () => {
        const { expressionStatus } = await load();
        const s = state({ typesFailed: { FMTU: true, BARO: true } });
        expect(expressionStatus(s, ["ATT", "FMTU", "BARO"])).toEqual({
            status: "failed",
            message: "FMTU",
        });
    });
});
