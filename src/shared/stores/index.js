import "@/shared/lib/mavextra/mavextra";
import "@/shared/lib/mavextra/mymavextra";
import { markRaw, reactive } from "vue";
import { eventHub } from "@/shared/lib/eventHub.js";

// Log data the app only replaces, never edits in place (messages, trajectories, attitudes,
// parameters, plot data, Cesium colors): Vue keeps it as it is instead of proxying every object
// and array in it. Assigning it to the store still updates whatever shows it.
export function keepRaw(value) {
    return value !== null && typeof value === "object" ? markRaw(value) : value;
}

// The app's shared state. Components use it as "state: store" in data() and change it directly.
export const store = reactive({
    // currentTrajectory: [],
    trajectorySource: "",
    trajectories: {},
    timeTrajectory: {},
    timeAttitude: {},
    timeAttitudeQ: {},
    logType: "",
    defaultParams: {},
    showParams: false,
    showRadio: false,
    showMessages: false,
    showDeviceIDs: false,
    showAttitude: false,
    showEkfHelper: false,
    flightModeChanges: [],
    file: null,
    events: [],
    cssColors: [],
    colors: [],
    mapAvailable: false,
    mission: [],
    fences: [],
    showFences: true,
    showMap: false,
    showMagfit: false,
    currentTime: false,
    processDone: false,
    plotOn: false,
    processStatus: "Pre-processing...",
    processPercentage: -1,
    mapLoading: false,
    mapError: null,
    plotLoading: false,
    timeRange: null,
    textMessages: [],
    namedFloats: [],
    metadata: null,
    // { airTime, distance, maxFromHome } of the whole log (shared/lib/flightStats.js)
    flightStats: null,
    // cesium menu:
    modelScale: 1.0,
    // the vehicle model uploaded in the 3D settings, { name, url } (features/scene/lib/vehicleModel.js)
    customModel: null,
    // the step of the Graphics slider (GRAPHICS_LEVELS in features/scene/lib/graphicsQuality.js)
    graphicsQuality: 2,
    heightOffset: 0.0,
    showClickableTrajectory: false,
    showTrajectory: true,
    trajectorySources: [],
    // Extra trajectory sources overlaid for comparison with the primary one.
    comparisonTrajectories: [],
    // Solid colors used (by index) to draw the comparison trajectory overlays.
    comparisonTrajectoryColors: [
        "#00ffff",
        "#ff00ff",
        "#ffff00",
        "#ff8000",
        "#00ff80",
        "#8000ff",
    ],
    attitudeSources: {},
    attitudeSource: null,
    showWaypoints: true,
    // the 3D view opens on the whole flight with the camera free; "follow" locks it to the vehicle
    cameraType: "free",
    expressions: [], // holds message name
    expressionErrors: [],
    plotCache: {},
    // message types asked of the parser worker, and those it could not load (messageLoading.js)
    typesLoading: {},
    typesFailed: {},
    // the number of the log, so that an answer about an earlier one is told apart
    logGeneration: 0,
    allAxis: [0, 1, 2, 3, 4, 5],
    // the plot series colours, bright enough for the dark plots (theme.css)
    allColors: [
        "#ff911b",
        "#5ee7ff",
        "#4ade80",
        "#f472b6",
        "#a78bfa",
        "#facc15",
    ],
    radioMode: "2",
    /* global _COMMIT_ */
    commit: _COMMIT_.slice(0, 6),
    /* global _BUILDDATE_ */
    buildDate: _BUILDDATE_,
    childPlots: [],
});

// Everything derived from the loaded log. Cleared before a new log is parsed (e.g. a second log
// sent by an embedding page), so nothing carries over from the previous one: flight modes,
// parameters, trajectories, and plots whose cached data belongs to the old log.
// First y axis / color that no plotted expression uses (the last one when all are taken)
export function firstFreeAxis(state) {
    return (
        state.allAxis.find(
            // saved presets may hold the axis as a string
            (axis) =>
                !state.expressions.some((field) => Number(field.axis) === axis),
        ) ?? state.allAxis.at(-1)
    );
}

export function firstFreeColor(state) {
    return (
        state.allColors.find(
            (color) =>
                !state.expressions.some((field) => field.color === color),
        ) ?? state.allColors.at(-1)
    );
}

// Remove every plotted expression and close the plot, as removing the last plot does
export function clearExpressions(state) {
    state.expressions.splice(0);
    state.plotOn = false;
}

export function resetLogState() {
    Object.assign(store, {
        mapAvailable: false,
        showMap: false,
        mapError: null,
        files: undefined,
        flightModeChanges: [],
        events: [],
        mission: [],
        fences: [],
        textMessages: [],
        namedFloats: [],
        metadata: null,
        flightStats: null,
        params: undefined,
        defaultParams: {},
        trajectorySource: "",
        trajectorySources: [],
        trajectories: {},
        currentTrajectory: [],
        timeTrajectory: {},
        timeAttitude: {},
        timeAttitudeQ: {},
        attitudeSources: {},
        attitudeSource: null,
        timeRange: null,
        expressions: [],
        expressionErrors: [],
        plotCache: {},
        typesLoading: {},
        typesFailed: {},
        logGeneration: store.logGeneration + 1,
        // the mode color palette is sized for the log's flight modes
        colors: [],
        cssColors: [],
    });
    // params is not reactive: widgets that list it recompute on this event, and would otherwise
    // keep rendering the previous log's parameters from a cache
    eventHub.$emit("paramsUpdated");
}
