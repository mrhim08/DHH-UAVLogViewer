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
