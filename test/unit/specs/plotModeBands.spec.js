import Core from "plotly.js/lib/core";
import Plotly from "@/features/plot/components/Plotly.vue";
import { timeAxis } from "@/features/plot/lib/plotTimeAxis.js";

// The flight-mode bands behind the plot, also while no plotted expression has data

vi.mock("plotly.js/lib/core", () => ({ default: { relayout: vi.fn() } }));

const { addModeShapes, getMode, getModeColor } = Plotly.methods;

// the axis of the time since boot puts time 0 here in a UTC browser
const BASE = Date.UTC(2000, 0, 1);
const MODES = [
    [0, "MANUAL"],
    [10_000, "AUTO"],
];

beforeEach(() => {
    vi.stubEnv("TZ", "UTC");
    vi.clearAllMocks();
});

afterEach(() => {
    vi.unstubAllEnvs();
});

// what addModeShapes hands to Plotly
function shapesFor({ modes = MODES, traces = [], timeRange = null }) {
    const fake = {
        state: {
            flightModeChanges: modes,
            timeRange,
            cssColors: ["red", "green"],
        },
        axis: timeAxis({}),
        gd: { data: traces },
        getMode,
        getModeColor,
        get setOfModes() {
            return Plotly.computed.setOfModes.call(this);
        },
    };
    addModeShapes.call(fake);
    expect(Core.relayout).toHaveBeenCalledTimes(1);
    const [gd, update] = Core.relayout.mock.calls[0];
    expect(gd).toBe(fake.gd);
    return update.shapes;
}

const band = (from, to, fillcolor) => ({
    type: "rect",
    xref: "x",
    yref: "paper",
    x0: BASE + from,
    y0: 0,
    x1: BASE + to,
    y1: 1,
    fillcolor,
    opacity: 0.09,
    line: { width: 0 },
});

const NO_DATA = [
    ["there are no traces", []],
    ["the trace is empty", [{ x: [], y: [] }]],
];

describe("addModeShapes with data", () => {
    test("ends the last band at the last plotted time, as before", () => {
        const traces = [{ x: [BASE, BASE + 60_000], y: [1, 2] }];
        expect(shapesFor({ traces, timeRange: [0, 90_000] })).toEqual([
            band(0, 10_000, "red"),
            band(10_000, 60_000, "green"),
        ]);
    });

    test("gives the last band no width when the data ends before it", () => {
        const traces = [{ x: [BASE, BASE + 4000], y: [1, 2] }];
        expect(shapesFor({ traces, timeRange: [0, 90_000] })).toEqual([
            band(0, 10_000, "red"),
            band(10_000, 10_000, "green"),
        ]);
    });
});

describe("addModeShapes without data", () => {
    test.each(NO_DATA)(
        "ends the last band at the end of the time range when %s",
        (_, traces) => {
            expect(shapesFor({ traces, timeRange: [0, 90_000] })).toEqual([
                band(0, 10_000, "red"),
                band(10_000, 90_000, "green"),
            ]);
        },
    );

    test.each(NO_DATA)(
        "gives the last band no width without a time range when %s",
        (_, traces) => {
            expect(shapesFor({ traces })).toEqual([
                band(0, 10_000, "red"),
                band(10_000, 10_000, "green"),
            ]);
        },
    );

    test("gives the last band no width when the time range ends before it", () => {
        expect(shapesFor({ timeRange: [0, 4000] })).toEqual([
            band(0, 10_000, "red"),
            band(10_000, 10_000, "green"),
        ]);
    });

    test("takes two mode changes at the same time", () => {
        const modes = [
            [5000, "MANUAL"],
            [5000, "AUTO"],
        ];
        const shapes = shapesFor({ modes, timeRange: [0, 90_000] });
        expect(shapes.map(({ x0, x1 }) => [x0, x1])).toEqual([
            [BASE + 5000, BASE + 5000],
            [BASE + 5000, BASE + 90_000],
        ]);
    });
});

describe("addModeShapes without mode changes", () => {
    test.each([
        ["with data", [{ x: [BASE, BASE + 60_000], y: [1, 2] }]],
        ["without data", []],
    ])("gives no shapes %s", (_, traces) => {
        expect(shapesFor({ modes: [], traces })).toEqual([]);
    });
});
