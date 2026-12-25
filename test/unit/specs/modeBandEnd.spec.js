import { modeBandEnd } from "@/features/plot/lib/modeBandEnd.js";
import { dataEnd, timeAxis } from "@/features/plot/lib/plotTimeAxis.js";

// Where the band of the last flight mode ends. With no plotted data there is no last plotted time,
// and NaN there made Plotly drop the band and complain.

const AXES = [
    ["time since boot", {}],
    [
        "the clock time of a flight",
        { start: Date.UTC(2026, 6, 8, 16), timeZone: "Asia/Ho_Chi_Minh" },
    ],
];
// the start of the last mode, in log milliseconds
const START = 10_000;

describe.each(AXES)("modeBandEnd on an axis of %s", (_, origin) => {
    const axis = timeAxis(origin);
    // a trace with these log times
    const trace = (...times) => ({ x: times.map(axis.toAxis) });
    const NO_DATA = [
        ["there are no traces", []],
        ["all traces are empty", [trace(), trace()]],
        ["a trace has no x", [{}]],
    ];

    test.each([
        ["one trace", [trace(1000, 60_000)], 60_000],
        [
            "several traces",
            [trace(1000, 30_000), trace(2000, 70_000), trace(3000, 50_000)],
            70_000,
        ],
        [
            "one of the traces is empty",
            [trace(), trace(1000, 40_000), {}],
            40_000,
        ],
    ])("is the last plotted time: %s", (__, traces, end) => {
        const result = modeBandEnd(axis, traces, [0, 90_000], START);
        expect(result).toBe(axis.fromAxis(dataEnd(traces)));
        expect(result).toBe(end);
        expect(modeBandEnd(axis, traces, null, START)).toBe(end);
    });

    // the band would be drawn backwards, over the mode before it
    test.each([
        ["before it", [trace(1000, 4000)]],
        ["at log time 0", [trace(0)]],
        ["at it", [trace(1000, START)]],
    ])("is the start when the data ends %s", (__, traces) => {
        expect(modeBandEnd(axis, traces, [0, 90_000], START)).toBe(START);
        expect(modeBandEnd(axis, traces, null, START)).toBe(START);
    });

    test("takes log time 0 as a plotted time", () => {
        expect(modeBandEnd(axis, [trace(0)], [0, 90_000], 0)).toBe(0);
        expect(modeBandEnd(axis, [trace(0)], null, 0)).toBe(0);
    });

    // a flight without mode changes has no start
    test.each([
        ["with data", [trace(1000, 60_000)]],
        ["without data", []],
    ])("is not NaN without a start, %s", (__, traces) => {
        expect(modeBandEnd(axis, traces, [0, 90_000], undefined)).not.toBeNaN();
        expect(modeBandEnd(axis, traces, null, undefined)).not.toBeNaN();
    });

    test.each(NO_DATA)("is the time range's end when %s", (__, traces) => {
        expect(modeBandEnd(axis, traces, [0, 90_000], START)).toBe(90_000);
    });

    test.each(NO_DATA)(
        "is the start without a time range: %s",
        (__, traces) => {
            expect(modeBandEnd(axis, traces, null, START)).toBe(START);
            expect(modeBandEnd(axis, traces, undefined, START)).toBe(START);
        },
    );

    test.each([
        ["before the start", [0, 4000]],
        ["at the start", [0, START]],
        ["at NaN", [0, Number.NaN]],
        ["at both ends NaN", [Number.NaN, Number.NaN]],
        ["at infinity", [0, Infinity]],
    ])("is the start when the time range ends %s", (__, timeRange) => {
        expect(modeBandEnd(axis, [], timeRange, START)).toBe(START);
    });

    test("needs only the end of the time range", () => {
        expect(modeBandEnd(axis, [], [Number.NaN, 90_000], START)).toBe(90_000);
    });
});
