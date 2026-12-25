// The text of the plot legend's Min, Max and Mean: three significant digits for a nonzero value
// between -1 and 1, where two decimals made small values read 0.00, and two decimals for the rest,
// 0 included
export function statText(value) {
    const size = Math.abs(value);
    return size > 0 && size < 1 ? value.toPrecision(3) : value.toFixed(2);
}
