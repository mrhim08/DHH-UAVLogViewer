// Times in the 3D view are differences of whole dates, so a log longer than a day keeps its days.
import { JulianDate } from "cesium";

// found by glob, so that each test is reported while the module does not exist
const libModules = import.meta.glob(
    "../../../src/features/scene/lib/sceneTime.js",
);

let cesiumTimeToMs;
let timelineRangeDiffers;
let isOutsideRange;

beforeEach(async () => {
    const load = Object.values(libModules)[0];
    expect(load, "src/features/scene/lib/sceneTime.js").toBeDefined();
    ({ cesiumTimeToMs, timelineRangeDiffers, isOutsideRange } = await load());
});

const HOUR = 3600;
const DAY = 24 * HOUR;

// late in the UTC day, so that an hour later is past midnight
const start = JulianDate.fromIso8601("2024-03-10T23:30:00Z");
const after = (seconds) =>
    JulianDate.addSeconds(start, seconds, new JulianDate());

describe("cesiumTimeToMs", () => {
    test.each([
        ["at the start", 0],
        ["before the start", -10],
        ["past midnight UTC", HOUR],
        ["exactly 24 hours in", DAY],
        ["49 hours in", 49 * HOUR],
    ])("counts the milliseconds of a time %s", (_, seconds) => {
        expect(cesiumTimeToMs(after(seconds), start, 0)).toBeCloseTo(
            seconds * 1000,
            3,
        );
    });

    test.each([0, -10, 49 * HOUR])(
        "adds the log's first time to %s seconds",
        (seconds) => {
            expect(cesiumTimeToMs(after(seconds), start, 85_770)).toBeCloseTo(
                85_770 + seconds * 1000,
                3,
            );
        },
    );
});

describe("timelineRangeDiffers", () => {
    const shown = [after(0), after(HOUR)];
    const moved = (first, last) => [after(first), after(HOUR + last)];

    test.each([
        ["the same range", 0, 0],
        ["ends half a second away", 0.5, -0.5],
    ])("is false for %s", (_, first, last) => {
        expect(timelineRangeDiffers(moved(first, last), shown)).toBe(false);
    });

    test.each([
        ["a start 2 seconds away", 2, 0],
        ["an end 2 seconds away", 0, 2],
        ["a start one day earlier", -DAY, 0],
        ["an end one day later", 0, DAY],
        ["both ends one day later", DAY, DAY],
    ])("is true for %s", (_, first, last) => {
        expect(timelineRangeDiffers(moved(first, last), shown)).toBe(true);
    });
});

// whole and fractional seconds: their ISO strings do not sort in time order
const noon = JulianDate.fromIso8601("2024-03-10T12:00:00Z");
const afterNoon = (seconds) =>
    JulianDate.addSeconds(noon, seconds, new JulianDate());

describe("isOutsideRange", () => {
    test.each([
        ["half a second after the start", 0.5, 0, HOUR],
        ["half a second before a stop with a fraction", 10, 0, 10.5],
        ["at the start", 0, 0, HOUR],
        ["at the stop", HOUR, 0, HOUR],
        ["days into a long range", 2 * DAY + 0.5, 0, 3 * DAY],
    ])("is false %s", (_, time, start, stop) => {
        expect(
            isOutsideRange(afterNoon(time), afterNoon(start), afterNoon(stop)),
        ).toBe(false);
    });

    test.each([
        ["half a second before the start", -0.5, 0, HOUR],
        ["half a second after the stop", HOUR + 0.5, 0, HOUR],
        ["a day before the start", -DAY, 0, HOUR],
        ["past the stop of a range of days", 3 * DAY + 1, 0, 3 * DAY],
    ])("is true %s", (_, time, start, stop) => {
        expect(
            isOutsideRange(afterNoon(time), afterNoon(start), afterNoon(stop)),
        ).toBe(true);
    });
});

describe("CesiumViewer.onFrameUpdate", () => {
    test("leaves the clock half a second after the timeline start", async () => {
        const { default: CesiumViewer } =
            await import("@/features/scene/components/CesiumViewer.vue");
        const currentTime = afterNoon(0.5);
        const fake = {
            viewer: { clock: { currentTime, startTime: noon } },
            timelineStart: noon,
            timelineStop: afterNoon(HOUR),
            startTimeMs: 0,
            lastEmitted: null,
            $eventHub: { $emit: vi.fn() },
        };
        CesiumViewer.methods.onFrameUpdate.call(fake);
        expect(fake.viewer.clock.currentTime).toBe(currentTime);
    });
});
