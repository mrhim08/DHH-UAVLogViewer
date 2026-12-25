import { JulianDate } from "cesium";
import { DateTime } from "luxon";

// The labels of the 3D view's timeline and the date of its clock, in the zone of the flight as the
// clock's time is, and in the format of Cesium's own labels, which are in UTC. The date cuts what is
// under a millisecond, as the clock's time does, so that both change day together; a timeline label
// rounds to the nearest millisecond, so that a float error does not show as the second before

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

// the date in the given zone, or the browser's (no zone, or one newer than its time zone data)
function zonedTime(date, timeZone) {
    const dateTime = DateTime.fromJSDate(JulianDate.toDate(date));
    const zoned = timeZone ? dateTime.setZone(timeZone) : dateTime;
    return zoned.isValid ? zoned : dateTime;
}

function dayText(dateTime) {
    return `${MONTHS[dateTime.month - 1]} ${dateTime.day} ${dateTime.year}`;
}

export function clockDate(date, timeZone) {
    return dayText(zonedTime(date, timeZone));
}

// span: the seconds the timeline shows; under an hour a fraction of a second takes the zone's place
export function timelineLabel(date, timeZone, span) {
    const rounded = JulianDate.addSeconds(date, 0.0005, new JulianDate());
    const dateTime = zonedTime(rounded, timeZone);
    const suffix =
        span < 3600 && dateTime.millisecond > 0
            ? `.${String(dateTime.millisecond).padStart(3, "0")}`
            : ` ${dateTime.offsetNameShort || dateTime.offsetNameLong}`;
    return `${dayText(dateTime)} ${dateTime.toFormat("HH:mm:ss", { locale: "en-US" })}${suffix}`;
}

// A log without an absolute time has its time 0 here on the 3D view's clock, which then shows the
// time since that 0, as the plots' axis does. Noon, where a Julian day starts: the seconds of the
// day that the viewer subtracts run on until the next noon
export const ELAPSED_BASE_MS = Date.UTC(2000, 0, 1, 12);
const BASE_DATE = JulianDate.fromDate(new Date(ELAPSED_BASE_MS));

// the clock's date at a log time
export function elapsedStart(ms) {
    return new Date(ELAPSED_BASE_MS + ms);
}

// sinceBoot: the log's time 0 is the boot (DataFlash), else the start of the log
export function elapsedClockLabel(sinceBoot) {
    return sinceBoot ? "Time since boot" : "Since log start";
}

// milliseconds since the log's time 0, rounded to the microsecond to drop the float error
function elapsedMs(date) {
    const ms = JulianDate.secondsDifference(date, BASE_DATE) * 1000;
    return Math.round(ms * 1000) / 1000;
}

// HH:MM:SS of whole seconds; the timeline can be zoomed out to before the log's time 0
function hms(seconds) {
    const total = Math.abs(seconds);
    const parts = [total / 3600, (total / 60) % 60, total % 60].map((part) =>
        String(Math.floor(part)).padStart(2, "0"),
    );
    return `${seconds < 0 ? "-" : ""}${parts.join(":")}`;
}

// the clock's time; the hours run on past a day
export function elapsedClockTime(date) {
    return hms(Math.trunc(elapsedMs(date) / 1000));
}

// span: as for timelineLabel; past a day the labels count days, "day 1" being the first one
export function elapsedTimelineLabel(date, span) {
    // before the log's time 0: the same label of the absolute value, with a minus sign
    const signedMs = Math.round(elapsedMs(date));
    const ms = Math.abs(signedMs);
    let seconds = Math.floor(ms / 1000);
    const fraction = ms - seconds * 1000;
    let day = "";
    if (seconds >= 86_400) {
        day = `day ${Math.floor(seconds / 86_400) + 1}, `;
        seconds %= 86_400;
    }
    const suffix =
        span < 3600 && fraction > 0
            ? `.${String(fraction).padStart(3, "0")}`
            : "";
    // no "-00:00:00": only when what is shown is not zero
    const sign = signedMs < 0 && (day || seconds > 0 || suffix) ? "-" : "";
    return `${sign}${day}${hms(seconds)}${suffix}`;
}
