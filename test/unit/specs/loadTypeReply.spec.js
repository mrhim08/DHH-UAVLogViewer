// The parser worker answers every loadType request, so the page never has to guess with a timer
// whether a message type is still on its way or will never come.

// imported in each test, so that each one reports on its own while the module does not exist
// (a path in a variable: Vite fails the whole file on a literal path that is not there)
const MODULE = "@/features/loader/parsers/loadTypeReply.js";
const load = () => import(/* @vite-ignore */ MODULE);

const request = (type, generation = 3) => ({
    action: "loadType",
    type,
    generation,
});

beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe("answerLoadType", () => {
    test("asks the parser for the type without its instance", async () => {
        const { answerLoadType } = await load();
        const asked = [];
        const parser = { loadType: (type) => asked.push(type) };
        answerLoadType(parser, request("IMU[0]"), () => {});
        expect(asked).toEqual(["IMU"]);
    });

    test("replies once, with the type and generation as requested", async () => {
        const { answerLoadType } = await load();
        const posted = [];
        const parser = { loadType: () => {} };
        answerLoadType(parser, request("IMU[0]", 7), (m) => posted.push(m));
        expect(posted).toEqual([
            { typeLoadDone: { type: "IMU[0]", generation: 7 } },
        ]);
    });

    test("replies after loadType has returned", async () => {
        const { answerLoadType } = await load();
        const order = [];
        const parser = {
            loadType: () => {
                order.push("loading");
                order.push("loaded");
            },
        };
        answerLoadType(parser, request("GPS"), () => order.push("reply"));
        expect(order).toEqual(["loading", "loaded", "reply"]);
    });

    test("replies once when loadType throws, without throwing", async () => {
        const { answerLoadType } = await load();
        const posted = [];
        const parser = {
            loadType: () => {
                throw new Error("no such type");
            },
        };
        expect(() =>
            answerLoadType(parser, request("FMTU", 2), (m) => posted.push(m)),
        ).not.toThrow();
        expect(posted).toEqual([
            { typeLoadDone: { type: "FMTU", generation: 2 } },
        ]);
    });

    test("replies once when there is no parser yet", async () => {
        const { answerLoadType } = await load();
        const posted = [];
        answerLoadType(undefined, request("ATT", 0), (m) => posted.push(m));
        expect(posted).toEqual([
            { typeLoadDone: { type: "ATT", generation: 0 } },
        ]);
    });
});
