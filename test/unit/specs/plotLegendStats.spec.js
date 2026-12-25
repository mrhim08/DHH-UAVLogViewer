import Core from "plotly.js/lib/core";
import Plotly from "@/features/plot/components/Plotly.vue";
import { timeAxis } from "@/features/plot/lib/plotTimeAxis.js";

// The Min, Max and Mean that the plot legend writes for the visible range

vi.mock("plotly.js/lib/core", () => ({ default: { relayout: vi.fn() } }));

const { addMaxMinMeanToTitles } = Plotly.methods;

beforeEach(() => {
    vi.clearAllMocks();
});

// a plot of one trace, "Alt", with a value each second; visible: the range in log milliseconds
function plotThis(values, visible = [-1, 60_000]) {
    const axis = timeAxis({});
    return {
        axis,
        gd: {
            data: [
                {
                    name: "Alt",
                    x: values.map((_, i) => axis.toAxis(i * 1000)),
                    y: values,
                },
            ],
            layout: { xaxis: { range: visible.map(axis.toAxis) } },
        },
    };
}

// the three texts in the legend name, whatever the space between them
function statsOf(fake) {
    const { name } = fake.gd.data[0];
    expect(name.startsWith("Alt | ")).toBe(true);
    return ["Min", "Max", "Mean"].map(
        (label) => new RegExp(`${label}: (\\S+)`).exec(name)?.[1],
    );
}

describe("addMaxMinMeanToTitles", () => {
    test.each([
        [
            "values below 1 with three significant digits",
            [-0.0123, 0.000312, 0.5],
            ["-0.0123", "0.500", "0.163"],
        ],
        [
            "tiny values with three significant digits",
            [0.000312, 0.000312],
            ["0.000312", "0.000312", "0.000312"],
        ],
        [
            "values of 1 or more with two decimals",
            [1, 2, 4],
            ["1.00", "4.00", "2.33"],
        ],
        ["zeros with two decimals", [0, 0], ["0.00", "0.00", "0.00"]],
    ])("writes %s", (_, values, texts) => {
        const fake = plotThis(values);
        addMaxMinMeanToTitles.call(fake);
        expect(statsOf(fake)).toEqual(texts);
        expect(Core.relayout).toHaveBeenCalledTimes(1);
    });

    // null is where the line breaks, not a value
    test.each([
        ["a gap", [586, null, 644], ["586.00", "644.00", "615.00"]],
        [
            "a gap among negative values",
            [-5, null, -2],
            ["-5.00", "-2.00", "-3.50"],
        ],
        ["a gap but keeps a real zero", [0, null, 4], ["0.00", "4.00", "2.00"]],
    ])("leaves out %s", (_, values, texts) => {
        const fake = plotThis(values);
        addMaxMinMeanToTitles.call(fake);
        expect(statsOf(fake)).toEqual(texts);
    });

    test("writes a visible range with only a gap as an empty one", () => {
        const fake = plotThis([1, null, 2], [500, 1500]);
        addMaxMinMeanToTitles.call(fake);
        expect(statsOf(fake)).toEqual(["Infinity", "-Infinity", "NaN"]);
    });

    test("leaves out the gap that addGaps puts in", () => {
        // ten seconds without a message, in log milliseconds
        const data = Plotly.methods.addGaps({
            x: [0, 10_000],
            y: [586, 644],
        });
        expect(data.y).toEqual([586, null, 644]);
        const fake = plotThis(data.y);
        fake.gd.data[0].x = fake.axis.toAxisArray(data.x);
        addMaxMinMeanToTitles.call(fake);
        expect(statsOf(fake)).toEqual(["586.00", "644.00", "615.00"]);
    });

    test("writes an empty visible range as before", () => {
        const fake = plotThis([1, 2], [30_000, 40_000]);
        addMaxMinMeanToTitles.call(fake);
        expect(statsOf(fake)).toEqual(["Infinity", "-Infinity", "NaN"]);
    });

    test("does not add the text twice", () => {
        const fake = plotThis([1, 2]);
        addMaxMinMeanToTitles.call(fake);
        const { name } = fake.gd.data[0];
        addMaxMinMeanToTitles.call(fake);
        expect(fake.gd.data[0].name).toBe(name);
        expect(name.match(/Min:/g)).toHaveLength(1);
        expect(Core.relayout).toHaveBeenCalledTimes(1);
    });
});
