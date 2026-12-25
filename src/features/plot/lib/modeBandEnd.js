import { dataEnd } from "@/features/plot/lib/plotTimeAxis.js";

// The log time where the band of the last flight mode ends: the last plotted time, or the end of the
// time range in view when no data is plotted; never before the band's start. A NaN there made Plotly
// drop the band and complain, and an end before the start draws the band backwards
export function modeBandEnd(axis, traces, timeRange, start) {
    const last = dataEnd(traces);
    const end = Number.isFinite(last) ? axis.fromAxis(last) : timeRange?.[1];
    return !Number.isFinite(end) || end < start ? start : end;
}
