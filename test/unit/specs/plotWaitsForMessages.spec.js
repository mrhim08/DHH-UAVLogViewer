// A plot waits for its messages without a timer, a popup or an endless redraw, and reports a
// missing message instead of throwing.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import Core from "plotly.js/lib/core";
import Plotly from "@/features/plot/components/Plotly.vue";
import { timeAxis } from "@/features/plot/lib/plotTimeAxis.js";

vi.mock("plotly.js/lib/core", () => ({
    default: { newPlot: vi.fn(() => Promise.resolve()) },
}));

const { methods } = Plotly;

beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe("evaluateExpression with a message that is not loaded", () => {
    const ATT = { time_boot_ms: [0, 100, 200], Roll: [1, 2, 3] };
    const FMTU = { time_boot_ms: [0, 100, 200], x: [10, 20, 30] };

    function evaluate(expression, messages) {
        const fake = {
            ...methods,
            state: { messages, plotCache: {}, expressions: [] },
        };
        return fake.evaluateExpression(expression);
    }

    test.each([
        ["the second", "ATT.Roll-FMTU.x", { ATT }, "FMTU"],
        ["the third", "ATT.Roll+FMTU.x+BARO.Alt", { ATT, FMTU }, "BARO"],
        ["an instance", "ATT.Roll-GPS[1].Alt", { ATT }, "GPS[1]"],
    ])("returns an error naming %s one", (_, expression, messages, missing) => {
        let result;
        expect(() => {
            result = evaluate(expression, messages);
        }).not.toThrow();
        expect(String(result.error)).toContain(missing);
    });

    test("returns an error naming the first one", () => {
        const result = evaluate("FMTU.x-ATT.Roll", { ATT });
        expect(String(result.error)).toContain("FMTU");
    });

    test("evaluates when every message is loaded", () => {
        const result = evaluate("FMTU.x-ATT.Roll", { ATT, FMTU });
        expect(result.y).toEqual([9, 18, 27]);
    });
});

// Source guards: how the new plot() waits is not fixed, so these only rule out the old way.
describe("Plotly.vue waits for messages without a timeout", () => {
    const source = readFileSync(
        join(process.cwd(), "src/features/plot/components/Plotly.vue"),
        "utf8",
    ).replaceAll("\r\n", "\n");

    // the text of a method, from its name to the closing brace at the same indentation
    function method(name) {
        const start = source.search(
            new RegExp(`\\n {8}${name}\\([^)]*\\) \\{`),
        );
        expect(start, `method ${name} not found`).toBeGreaterThanOrEqual(0);
        return source.slice(start, source.indexOf("\n        },", start));
    }

    test("the methods read by the guards are found whole", () => {
        expect(method("plot")).toContain("Plotly.newPlot");
        expect(method("addPlots")).toContain("this.createNewField(");
    });

    test("plot() does not call waitForMessages", () => {
        expect(method("plot")).not.toMatch(/waitForMessages/);
    });

    test("plot() does not open an alert", () => {
        expect(method("plot")).not.toMatch(/\balert\s*\(/);
    });

    test("plot() does not call itself again from a catch", () => {
        expect(method("plot")).not.toMatch(/\.catch\([\s\S]*this\.plot\(\)/);
    });

    test("addPlots() does not call waitForMessages", () => {
        expect(method("addPlots")).not.toMatch(/waitForMessages/);
    });
});

describe("the plot's mode bar", () => {
    // the names of the buttons plot() adds, with everything that needs a browser left out
    function addedButtons() {
        const fake = {
            state: {
                file: "flight.bin",
                expressions: [{ name: "Alt", axis: 0, color: "#fff" }],
                expressionErrors: [],
                plotLoading: true,
                messages: {},
                typesLoading: {},
                typesFailed: {},
                logGeneration: 0,
            },
            timeOrigin: {},
            plotInstance: null,
            axis: timeAxis({}),
            gd: { on: vi.fn(), _fullLayout: { xaxis: {} } },
            $eventHub: { $emit: vi.fn() },
            expressionsArePlottable: () => true,
            findMessagesInExpression: () => [],
            messagesAreAvailable: () => true,
            traceFor: () => ({ x: [0, 60_000], y: [1, 2] }),
            calculateXAxisDomain: () => [0.02, 0.98],
            csvButton: () => ({ name: "downloadCsv" }),
            popupButton: () => ({ name: "Open in new window" }),
            onRangeChanged: vi.fn(),
            addModeShapes: vi.fn(),
            addEvents: vi.fn(),
            addParamChanges: vi.fn(),
            addCursorLine: vi.fn(),
        };
        Core.newPlot.mockClear();
        methods.plot.call(fake);
        const config = Core.newPlot.mock.calls[0][3];
        return config.modeBarButtonsToAdd.map((button) => button.name);
    }

    // it does nothing in the embedded app
    test("has no open-in-new-window button", () => {
        expect(addedButtons()).not.toContain("Open in new window");
    });

    test("keeps the CSV download button", () => {
        expect(addedButtons()).toContain("downloadCsv");
    });

    test("the popupButton method stays", () => {
        expect(methods.popupButton).toBeTypeOf("function");
    });
});

describe("plot() with an expression that names something the log does not have", () => {
    const roll = { name: "ATT.Roll", axis: 0, color: "#111" };
    const pitch = { name: "ATT.Pitch", axis: 0, color: "#222" };
    const badType = { name: "NOPE.x", axis: 0, color: "#333" };
    const badField = { name: "ATT.Nope", axis: 0, color: "#444" };
    // in the log, but its data has not arrived from the worker yet
    const waiting = { name: "BARO.Alt", axis: 0, color: "#555" };

    function plot(expressions) {
        const fake = {
            ...methods,
            state: {
                file: "flight.bin",
                expressions,
                expressionErrors: [],
                plotCache: {},
                plotLoading: true,
                messages: {
                    ATT: {
                        time_boot_ms: [0, 100],
                        Roll: [1, 2],
                        Pitch: [3, 4],
                    },
                },
                messageTypes: {
                    ATT: { expressions: ["Roll", "Pitch"] },
                    BARO: { expressions: ["Alt"] },
                },
                typesLoading: {},
                typesFailed: {},
                logGeneration: 0,
            },
            messagesInLog: ["ATT", "BARO"],
            timeOrigin: {},
            plotInstance: null,
            axis: timeAxis({}),
            gd: { on: vi.fn(), _fullLayout: { xaxis: {} } },
            $eventHub: { $emit: vi.fn() },
            calculateXAxisDomain: () => [0.02, 0.98],
            csvButton: () => ({ name: "downloadCsv" }),
            setAxisTitle: vi.fn(),
            onRangeChanged: vi.fn(),
            addModeShapes: vi.fn(),
            addEvents: vi.fn(),
            addParamChanges: vi.fn(),
            addCursorLine: vi.fn(),
        };
        Core.newPlot.mockClear();
        methods.plot.call(fake);
        return fake;
    }

    const plottedNames = () =>
        Core.newPlot.mock.calls.at(-1)?.[1].map((trace) => trace.name);

    describe.each([
        ["first", [badType, roll, pitch], 0],
        ["in the middle", [roll, badType, pitch], 1],
        ["last", [roll, pitch, badType], 2],
    ])("when the wrong one is %s", (_, expressions, bad) => {
        test("draws the other expressions", () => {
            plot([...expressions]);
            expect(plottedNames()).toEqual(["ATT.Roll", "ATT.Pitch"]);
        });

        test("puts an error on its line only", () => {
            const { state } = plot([...expressions]);
            const expected = [null, null, null];
            expected[bad] = expect.stringContaining("NOPE");
            expect(state.expressionErrors).toEqual(expected);
        });
    });

    test("draws the others when a field name is wrong", () => {
        const { state } = plot([badField, roll]);
        expect(plottedNames()).toEqual(["ATT.Roll"]);
        expect(state.expressionErrors).toEqual([
            expect.stringContaining("ATT.Nope"),
            null,
        ]);
    });

    test("records every wrong expression, not only the first", () => {
        const { state } = plot([badType, roll, badField]);
        expect(state.expressionErrors).toEqual([
            expect.stringContaining("NOPE"),
            null,
            expect.stringContaining("ATT.Nope"),
        ]);
    });

    test("asks the worker for the waiting type and not for the unknown one", () => {
        const { $eventHub } = plot([badType, waiting, roll]);
        expect($eventHub.$emit.mock.calls).toEqual([["loadType", "BARO"]]);
    });

    test("still leaves out the expression that waits for its data", () => {
        const { state } = plot([badType, waiting, roll]);
        expect(plottedNames()).toEqual(["ATT.Roll"]);
        expect(state.expressionErrors).toEqual([
            expect.stringContaining("NOPE"),
            null,
            null,
        ]);
    });
});

describe("plot() after the last expression was removed", () => {
    test("clears the errors of the expressions that are gone", () => {
        const state = {
            expressions: [],
            expressionErrors: ["invalid message: NOPE"],
            plotLoading: true,
        };
        methods.plot.call({ ...methods, state });
        expect(state.expressionErrors).toEqual([]);
    });
});
