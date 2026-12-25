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
