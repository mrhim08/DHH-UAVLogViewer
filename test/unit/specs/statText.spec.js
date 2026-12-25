import { statText } from "@/features/plot/lib/statText.js";

// The plot legend's Min, Max and Mean: two decimals made small values read 0.00

describe("statText", () => {
    test.each([
        [0, "0.00"],
        [-0, "0.00"],
        [1, "1.00"],
        [-1, "-1.00"],
        [3.14159, "3.14"],
        [-1234.5678, "-1234.57"],
        [123456.789, "123456.79"],
        [1e21, "1e+21"],
    ])("writes %s with two decimals, as before", (value, text) => {
        expect(statText(value)).toBe(text);
    });

    test.each([
        [0.000312, "0.000312"],
        [-0.0123, "-0.0123"],
        [0.5, "0.500"],
        [-0.5, "-0.500"],
        [0.123456, "0.123"],
        [0.999, "0.999"],
        // rounding up to 1 keeps three digits
        [0.9996, "1.00"],
        [-0.9996, "-1.00"],
        // below 1e-6 toPrecision writes an exponent, which still shows the size
        [1e-9, "1.00e-9"],
        [-1.234e-7, "-1.23e-7"],
        [Number.MIN_VALUE, "4.94e-324"],
    ])("writes %s with three significant digits", (value, text) => {
        expect(statText(value)).toBe(text);
    });

    test.each([
        [Infinity, "Infinity"],
        [-Infinity, "-Infinity"],
        [Number.NaN, "NaN"],
    ])("writes %s as before", (value, text) => {
        expect(statText(value)).toBe(text);
    });
});
