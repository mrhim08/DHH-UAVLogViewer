import { Clock, JulianDate, Timeline } from "cesium";
import { DateTime, Settings } from "luxon";
import { clockDate, timelineLabel } from "@/features/scene/lib/clockLabels.js";

// The labels of the 3D view's timeline and the date of its clock, in the zone of the flight as the
// clock's time is.

// a browser zone that no flight below is in, so that taking it by mistake shows
const BROWSER_ZONE = "America/Chicago";
const HOUR = 3600;
const DAY = 24 * HOUR;
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

const at = (iso) => JulianDate.fromIso8601(iso);
const shifted = (iso, seconds) =>
    JulianDate.addSeconds(at(iso), seconds, new JulianDate());

// how CesiumViewer.vue's timeFormatter gets the clock's time
function clockTime(date, zone) {
    let dateTime = DateTime.fromISO(JulianDate.toIso8601(date));
    const zoned = zone ? dateTime.setZone(zone) : dateTime;
    if (zoned.isValid) {
        dateTime = zoned;
    }
    return dateTime;
}
const zoneName = (dateTime) =>
    dateTime.offsetNameShort || dateTime.offsetNameLong;
const two = (number) => String(number).padStart(2, "0");

let locale;

beforeEach(() => {
    vi.stubEnv("TZ", BROWSER_ZONE);
    locale = Settings.defaultLocale;
    Settings.defaultLocale = "en-US";
});

afterEach(() => {
    Settings.defaultLocale = locale;
    vi.unstubAllEnvs();
});

test("the stubbed browser zone is in effect", () => {
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(BROWSER_ZONE);
});

const CASES = [
    [
        "a local day after the UTC day",
        "2026-12-23T18:00:00Z",
        "Asia/Ho_Chi_Minh",
        "Dec 24 2026",
        "01:00:00 GMT+7",
    ],
    [
        "west of UTC across midnight and the year",
        "2026-01-01T03:00:00Z",
        "America/Los_Angeles",
        "Dec 31 2025",
        "19:00:00 PST",
    ],
    [
        "a new year east of UTC",
        "2026-12-31T17:30:05Z",
        "Asia/Ho_Chi_Minh",
        "Jan 1 2027",
        "00:30:05 GMT+7",
    ],
    [
        "a new month",
        "2027-02-28T17:00:00Z",
        "Asia/Ho_Chi_Minh",
        "Mar 1 2027",
        "00:00:00 GMT+7",
    ],
    [
        "a half-hour zone",
        "2026-12-24T20:00:00Z",
        "Asia/Kolkata",
        "Dec 25 2026",
        "01:30:00 GMT+5:30",
    ],
    [
        "winter in a zone with a clock change",
        "2026-01-15T12:00:00Z",
        "America/New_York",
        "Jan 15 2026",
        "07:00:00 EST",
    ],
    [
        "summer in a zone with a clock change",
        "2026-07-15T12:00:00Z",
        "America/New_York",
        "Jul 15 2026",
        "08:00:00 EDT",
    ],
    [
        "the last second before the clocks go back",
        "2026-11-01T05:59:59Z",
        "America/New_York",
        "Nov 1 2026",
        "01:59:59 EDT",
    ],
    [
        "the first second after the clocks go back",
        "2026-11-01T06:00:00Z",
        "America/New_York",
        "Nov 1 2026",
        "01:00:00 EST",
    ],
    [
        "a UTC flight",
        "2026-12-24T23:05:09Z",
        "UTC",
        "Dec 24 2026",
        "23:05:09 UTC",
    ],
];

describe("clockDate and timelineLabel", () => {
    test.each(CASES)("%s", (_, iso, zone, day, time) => {
        expect(clockDate(at(iso), zone)).toBe(day);
        expect(timelineLabel(at(iso), zone, DAY)).toBe(`${day} ${time}`);
    });

    test.each([
        ["null", null],
        ["undefined", undefined],
        ["a zone the browser does not know", "Mars/Olympus_Mons"],
    ])("take the browser's zone for %s", (_, zone) => {
        const date = at("2026-12-24T03:00:00Z");
        expect(clockDate(date, zone)).toBe("Dec 23 2026");
        expect(timelineLabel(date, zone, DAY)).toBe("Dec 23 2026 21:00:00 CST");
    });

    test.each([
        "Asia/Ho_Chi_Minh",
        "America/Los_Angeles",
        "Asia/Kolkata",
        "Australia/Adelaide",
        "Europe/London",
        "UTC",
        null,
        "Mars/Olympus_Mons",
    ])("agree with the clock's time in %s", (zone) => {
        for (const iso of [
            "2026-01-01T00:00:00Z",
            "2026-03-29T01:00:00Z",
            "2026-07-15T23:59:59Z",
            "2026-10-25T00:30:00Z",
            "2026-12-31T18:45:30Z",
        ]) {
            const date = at(iso);
            const time = clockTime(date, zone);
            const day = `${MONTHS[time.month - 1]} ${time.day} ${time.year}`;
            expect(clockDate(date, zone)).toBe(day);
            expect(timelineLabel(date, zone, DAY)).toBe(
                `${day} ${two(time.hour)}:${two(time.minute)}:${two(time.second)} ${zoneName(time)}`,
            );
        }
    });

    test.each(["vi-VN", "de-DE", "ar-EG", "en-US"])(
        "write English months and a 24-hour clock in a %s browser",
        (language) => {
            Settings.defaultLocale = language;
            const date = at("2026-12-24T15:31:18Z");
            const zone = "Europe/Berlin";
            expect(clockDate(date, zone)).toBe("Dec 24 2026");
            // the zone's name stays the one the clock shows in that language
            expect(timelineLabel(date, zone, DAY)).toBe(
                `Dec 24 2026 16:31:18 ${zoneName(clockTime(date, zone))}`,
            );
        },
    );
});

describe("timelineLabel milliseconds", () => {
    const ZONE = "Asia/Ho_Chi_Minh";
    const ISO = "2026-12-24T15:31:18Z";

    test.each([
        [0.25, "22:31:18.250"],
        [0.005, "22:31:18.005"],
        [-0.0006, "22:31:17.999"],
    ])("shows %s s from a second without a zone name", (offset, time) => {
        const date = shifted(ISO, offset);
        expect(timelineLabel(date, ZONE, HOUR - 1)).toBe(`Dec 24 2026 ${time}`);
    });

    test("shows whole seconds and the zone from an hour of span", () => {
        const date = shifted(ISO, 0.25);
        expect(timelineLabel(date, ZONE, HOUR)).toBe(
            "Dec 24 2026 22:31:18 GMT+7",
        );
    });

    test("shows the zone on a whole second in a short span", () => {
        expect(timelineLabel(at(ISO), ZONE, 10)).toBe(
            "Dec 24 2026 22:31:18 GMT+7",
        );
    });

    test.each([-1e-7, -0.0004, 0.0004])(
        "rounds %s s from a second to that second",
        (offset) => {
            const date = shifted(ISO, offset);
            expect(timelineLabel(date, ZONE, 10)).toBe(
                "Dec 24 2026 22:31:18 GMT+7",
            );
        },
    );

    test("rounds a float error under local midnight to the next day", () => {
        const date = shifted("2026-12-24T17:00:00Z", -1e-7);
        expect(JulianDate.lessThan(date, at("2026-12-24T17:00:00Z"))).toBe(
            true,
        );
        expect(timelineLabel(date, ZONE, DAY)).toBe(
            "Dec 25 2026 00:00:00 GMT+7",
        );
    });
});

// The clock's time cuts what is under a millisecond: 0.1 microseconds before midnight it still reads
// 11:59 PM. Its date must change with it, not round up a day ahead.
describe.each([
    ["midnight", "2026-12-24T17:00:00Z", "Dec 24 2026", "Dec 25 2026"],
    ["the new year", "2026-12-31T17:00:00Z", "Dec 31 2026", "Jan 1 2027"],
])("clockDate around local %s", (_, midnight, before, after) => {
    test.each([
        [-1e-7, before],
        [-0.0004, before],
        [-0.0006, before],
        [0, after],
        [0.0004, after],
    ])("is the day of the clock's time %s s from it", (offset, day) => {
        const zone = "Asia/Ho_Chi_Minh";
        const date = shifted(midnight, offset);
        const time = clockTime(date, zone);
        expect(`${MONTHS[time.month - 1]} ${time.day} ${time.year}`).toBe(day);
        expect(clockDate(date, zone)).toBe(day);
    });
});

describe("in UTC the labels are Cesium's own", () => {
    test.each([
        ["2026-07-05T04:05:06Z", DAY],
        ["2026-07-05T04:05:06.250Z", 60],
        ["2026-07-05T04:05:06.250Z", DAY],
    ])("at %s with a span of %s s", (iso, span) => {
        const date = at(iso);
        expect(timelineLabel(date, "UTC", span)).toBe(
            Timeline.prototype.makeLabel.call(
                { _timeBarSecondsSpan: span },
                date,
            ),
        );
    });
});

// The app replaces the private makeLabel on its viewer's timeline. A Cesium that drops or renames it
// would leave the labels in UTC with no error.
describe("Cesium's Timeline", () => {
    let container;
    let timeline;

    beforeEach(() => {
        // jsdom lays nothing out and draws nothing
        vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
            clearRect() {},
        });
        vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(1000);
        Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
            configurable: true,
            get: () => 100,
        });
        container = document.body.appendChild(document.createElement("div"));
        timeline = new Timeline(container, new Clock());
    });

    afterEach(() => {
        timeline.destroy();
        container.remove();
        delete HTMLElement.prototype.offsetWidth;
        vi.restoreAllMocks();
    });

    test("labels its ticks with the instance's makeLabel, span known", () => {
        expect(typeof Timeline.prototype.makeLabel).toBe("function");
        const spans = new Set();
        timeline.makeLabel = function (time) {
            spans.add(this._timeBarSecondsSpan);
            return `own ${JulianDate.toIso8601(time, 0)}`;
        };
        timeline.zoomTo(at("2026-12-24T10:00:00Z"), at("2026-12-24T12:00:00Z"));
        const labels = [
            ...container.querySelectorAll(".cesium-timeline-ticLabel"),
        ].map((label) => label.textContent);
        expect(labels.length).toBeGreaterThan(1);
        expect(labels.filter((label) => !label.startsWith("own "))).toEqual([]);
        expect([...spans]).toEqual([2 * HOUR]);
    });
});
