// Differences of whole Julian dates: the time of day alone loses the days of a long log
import { JulianDate } from "cesium";

// The log time (ms) of a Cesium time, from the date that startTimeMs is at; negative before it
export function cesiumTimeToMs(time, start, startTimeMs) {
    return startTimeMs + JulianDate.secondsDifference(time, start) * 1000;
}

// Whether a time is before start or after stop. JavaScript's < and > would compare the dates'
// text, where 12:00:00.5Z sorts before 12:00:00Z
export function isOutsideRange(time, start, stop) {
    return (
        JulianDate.lessThan(time, start) || JulianDate.greaterThan(time, stop)
    );
}

// Whether an end of the wanted [start, end] is more than 1 second from the shown one
export function timelineRangeDiffers(wanted, shown) {
    return wanted.some(
        (time, i) => Math.abs(JulianDate.secondsDifference(time, shown[i])) > 1,
    );
}
