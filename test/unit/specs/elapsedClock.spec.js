// A log without an absolute time shows the elapsed time in the 3D view, not a made-up date.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { JulianDate } from "cesium";
import * as labels from "@/features/scene/lib/clockLabels.js";

const BASE = Date.UTC(2000, 0, 1, 12);
const HOUR = 3600;
const DAY = 24 * HOUR;

// the clock's time a number of seconds into the log
const after = (seconds) =>
    JulianDate.addSeconds(
        JulianDate.fromDate(new Date(BASE)),
        seconds,
        new JulianDate(),
    );

// a browser zone far from UTC, so that a local time in place of the elapsed one shows
beforeEach(() => {
    vi.stubEnv("TZ", "America/Chicago");
});

afterEach(() => {
    vi.unstubAllEnvs();
});

describe("elapsed time base", () => {
    test("is 2000-01-01 12:00 UTC", () => {
        expect(labels.ELAPSED_BASE_MS).toBe(BASE);
    });

    test.each([0, 85_770, 98_102_000])(
        "elapsedStart puts %s ms after the base",
        (ms) => {
            const start = labels.elapsedStart(ms);
            expect(start).toBeInstanceOf(Date);
            expect(start.getTime()).toBe(BASE + ms);
        },
    );
});

describe("elapsedClockLabel", () => {
    test.each([
        [true, "Time since boot"],
        [false, "Since log start"],
    ])("with sinceBoot %s is %s", (sinceBoot, label) => {
        expect(labels.elapsedClockLabel(sinceBoot)).toBe(label);
    });
});

describe("elapsedClockTime", () => {
    test.each([
        [0, "00:00:00"],
        [85, "00:01:25"],
        [85.77, "00:01:25"],
        [85.999, "00:01:25"],
        [DAY - 1, "23:59:59"],
        [27 * HOUR + 15 * 60 + 2, "27:15:02"],
        [123 * HOUR, "123:00:00"],
    ])("shows %s s as %s", (seconds, text) => {
        expect(labels.elapsedClockTime(after(seconds))).toBe(text);
    });
});

describe("elapsedTimelineLabel", () => {
    test.each([
        [0, 60, "00:00:00"],
        [85, 60, "00:01:25"],
        [85.77, 60, "00:01:25.770"],
        [85.005, HOUR - 1, "00:01:25.005"],
        [85.77, HOUR, "00:01:25"],
        [85.77, DAY, "00:01:25"],
    ])("shows %s s with a span of %s s as %s", (seconds, span, text) => {
        expect(labels.elapsedTimelineLabel(after(seconds), span)).toBe(text);
    });

    test.each([
        [86 - 1e-7, "00:01:26"],
        [86 - 0.0004, "00:01:26"],
        [86 - 0.0006, "00:01:25.999"],
    ])("rounds %s s to the nearest millisecond", (seconds, text) => {
        expect(labels.elapsedTimelineLabel(after(seconds), 60)).toBe(text);
    });

    // days as on the plots' axis (plotTimeAxis.js): the first 24 hours are day 1
    test.each([
        [DAY - 1, DAY, "23:59:59"],
        [DAY, DAY, "day 2, 00:00:00"],
        [DAY - 1e-7, 60, "day 2, 00:00:00"],
        [27 * HOUR + 15 * 60 + 2, DAY, "day 2, 03:15:02"],
        [2 * DAY + 5.25, 60, "day 3, 00:00:05.250"],
    ])("shows %s s with a span of %s s as %s", (seconds, span, text) => {
        expect(labels.elapsedTimelineLabel(after(seconds), span)).toBe(text);
    });
});

// The 3D timeline can be zoomed out to before the log's time 0: the sign goes in front of the
// label of the same time after 0
describe("elapsed time before the log's start", () => {
    test.each([
        [-1.2, 600, "-00:00:01.200"],
        [-1.2, 7200, "-00:00:01"],
        [-3661, 600, "-01:01:01"],
        [-0.0004, 600, "00:00:00"],
    ])(
        "elapsedTimelineLabel shows %s s with a span of %s s as %s",
        (seconds, span, text) => {
            expect(labels.elapsedTimelineLabel(after(seconds), span)).toBe(
                text,
            );
        },
    );

    test.each([
        [-1.2, "-00:00:01"],
        [-0.4, "00:00:00"],
        [-3661.9, "-01:01:01"],
    ])("elapsedClockTime shows %s s as %s", (seconds, text) => {
        expect(labels.elapsedClockTime(after(seconds))).toBe(text);
    });
});

describe("CesiumViewer.vue getTimeStart()", () => {
    const source = readFileSync(
        join(process.cwd(), "src/features/scene/components/CesiumViewer.vue"),
        "utf8",
    ).replaceAll("\r\n", "\n");
    const start = source.indexOf("\n        getTimeStart() {");
    const body = source.slice(start, source.indexOf("\n        },", start));

    test("is found whole", () => {
        expect(start).toBeGreaterThanOrEqual(0);
        expect(body).toContain("logStartTime(");
    });

    test("gives a log without a time no 2015 date", () => {
        expect(body).not.toMatch(/new Date\(\s*2015\b/);
    });
});
