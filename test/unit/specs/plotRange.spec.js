import Core from "plotly.js/lib/core";
import Plotly from "@/features/plot/components/Plotly.vue";
import { timeAxis } from "@/features/plot/lib/plotTimeAxis.js";

vi.mock("plotly.js/lib/core", () => ({
    default: { newPlot: vi.fn(() => Promise.resolve()) },
}));

const { plot } = Plotly.methods;

// log times in milliseconds
const CHOSEN = [10_000, 20_000];
const FLIGHT_START = Date.UTC(2026, 6, 8, 16, 0, 0);

// plot() with the parts that need a browser (traces, bands, cursor, buttons) left out
function plotThis(origin) {
    return {
        state: {
            file: "flight.bin",
            expressions: [{ name: "Alt", axis: 0, color: "#fff" }],
            expressionErrors: [],
            plotLoading: true,
        },
        timeOrigin: origin,
        plotInstance: null,
        axis: timeAxis(origin),
        gd: { on: vi.fn(), _fullLayout: { xaxis: {} } },
        $eventHub: { $emit: vi.fn() },
        expressionsArePlottable: () => true,
        findMessagesInExpression: () => [],
        messagesAreAvailable: () => true,
        traceFor: () => ({ x: [0, 60_000], y: [1, 2] }),
        calculateXAxisDomain: () => [0.02, 0.98],
        csvButton: () => ({}),
        popupButton: () => ({}),
        onRangeChanged: vi.fn(),
        addModeShapes: vi.fn(),
        addEvents: vi.fn(),
        addParamChanges: vi.fn(),
        addCursorLine: vi.fn(),
    };
}

// the layout each newPlot call got, as it was then (plot() reuses one object)
const layouts = [];

beforeEach(() => {
    layouts.length = 0;
    Core.newPlot.mockImplementation((gd, data, layout) => {
        layouts.push(structuredClone(layout));
        return Promise.resolve();
    });
    vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe("plot() when the plot is drawn again", () => {
    test("an automatic time axis keeps no old range", () => {
        const fake = plotThis({});
        plot.call(fake);
        // Plotly's own pick from the mode changes, cut short of the data
        fake.gd._fullLayout.xaxis = {
            autorange: true,
            range: [fake.axis.toAxis(5000), fake.axis.toAxis(8000)],
        };
        plot.call(fake);
        expect(layouts).toHaveLength(2);
        expect(layouts[1].xaxis).not.toHaveProperty("range");
    });

    test("a range the user chose is kept", () => {
        const fake = plotThis({});
        plot.call(fake);
        fake.gd._fullLayout.xaxis = {
            autorange: false,
            range: CHOSEN.map(fake.axis.toAxis),
        };
        plot.call(fake);
        expect(layouts[1].xaxis.range).toEqual(CHOSEN.map(fake.axis.toAxis));
    });

    test("a chosen range stays on the same log times when the axis moves", () => {
        const fake = plotThis({});
        plot.call(fake);
        fake.gd._fullLayout.xaxis = {
            autorange: false,
            range: CHOSEN.map(fake.axis.toAxis),
        };
        // the log's start time arrives
        fake.timeOrigin = { start: FLIGHT_START, timeZone: "UTC" };
        plot.call(fake);
        const moved = timeAxis(fake.timeOrigin);
        expect(moved.key).not.toBe(timeAxis({}).key);
        expect(layouts[1].xaxis.range).toEqual(CHOSEN.map(moved.toAxis));
    });
});
