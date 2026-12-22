<template>
    <div id="vuewrapper" class="shell">
        <!-- the title bar strip of the installed app (window controls overlay): drags the window -->
        <div class="titlebar-drag"></div>
        <div
            v-if="(state.mapLoading && !state.mapError) || state.plotLoading"
            id="waiting"
            class="loading"
        >
            <div class="loading-box glass glass-strong">
                <div class="spinner"></div>
                <div class="loading-msg">
                    {{
                        state.plotLoading ? "Plotting…" : "Loading the 3D view…"
                    }}
                </div>
            </div>
        </div>
        <TxInputsViewer
            v-if="state.mapAvailable && state.showMap && state.showRadio"
            @close="state.showRadio = false"
        ></TxInputsViewer>
        <ParamViewer
            v-if="state.showParams"
            @close="state.showParams = false"
        ></ParamViewer>
        <MessageViewer
            v-if="state.showMessages"
            @close="state.showMessages = false"
        ></MessageViewer>
        <DeviceIDViewer
            v-if="state.showDeviceIDs"
            @close="state.showDeviceIDs = false"
        ></DeviceIDViewer>
        <AttitudeViewer
            v-if="state.showAttitude"
            @close="state.showAttitude = false"
        ></AttitudeViewer>
        <MagFitTool
            v-if="state.showMagfit"
            :resizeable="false"
            @close="state.showMagfit = false"
        ></MagFitTool>
        <EkfHelperTool
            v-if="state.showEkfHelper"
            @close="state.showEkfHelper = false"
        ></EkfHelperTool>
        <sidebar />

        <main class="stage" role="main">
            <!-- no log yet: the stage stays empty, and a file dropped anywhere opens -->
            <LogDrop v-if="!state.file" />
            <section v-if="state.plotOn" class="pane plot-pane">
                <Plotly />
            </section>
            <section v-if="state.showMap" class="pane map-pane">
                <CesiumViewer
                    v-if="state.mapAvailable && mapOk && !state.mapError"
                    ref="cesiumViewer"
                />
                <div v-if="state.mapError" class="map-error-container">
                    <i class="fa-solid fa-triangle-exclamation"></i>
                    <h3>Map Initialization Failed</h3>
                    <p>{{ state.mapError }}</p>
                    <button
                        type="button"
                        class="ui-btn"
                        @click="
                            state.mapError = null;
                            state.showMap = false;
                        "
                    >
                        Dismiss
                    </button>
                </div>
                <div
                    v-else-if="!(state.mapAvailable && mapOk)"
                    class="map-error-container"
                >
                    <i class="fa-solid fa-map-location-dot"></i>
                    <h3>No Map Data</h3>
                    <p>
                        This log file does not contain enough GPS or trajectory
                        data to display on the map.
                    </p>
                    <button
                        type="button"
                        class="ui-btn"
                        @click="state.showMap = false"
                    >
                        Close Map
                    </button>
                </div>
            </section>
        </main>
    </div>
</template>

<script>
import Plotly from "@/features/plot/components/Plotly.vue";
import CesiumViewer from "@/features/scene/components/CesiumViewer.vue";
import Sidebar from "@/features/sidebar/components/Sidebar.vue";
import LogDrop from "@/features/loader/components/LogDrop.vue";
import TxInputsViewer from "@/features/widgets/instances/TxInputsViewer.vue";
import ParamViewer from "@/features/widgets/instances/ParamViewer.vue";
import MessageViewer from "@/features/widgets/instances/MessageViewer.vue";
import DeviceIDViewer from "@/features/widgets/instances/DeviceIDViewer.vue";
import AttitudeViewer from "@/features/widgets/instances/AttitudeWidget.vue";
import { keepRaw, store } from "@/shared/stores/index.js";
import { Color } from "cesium";
import colormap from "colormap";
import { DataflashDataExtractor } from "@/features/loader/extractors/dataflashDataExtractor";
import { MavlinkDataExtractor } from "@/features/loader/extractors/mavlinkDataExtractor";
import { DjiDataExtractor } from "@/features/loader/extractors/djiDataExtractor";
import { zoneOfFlight } from "@/shared/lib/flightTime.js";
import { flightStats } from "@/shared/lib/flightStats.js";
import MagFitTool from "@/features/widgets/instances/MagFitTool.vue";
import EkfHelperTool from "@/features/widgets/instances/EkfHelperTool.vue";

// any other log type is DataFlash
const EXTRACTORS = { tlog: MavlinkDataExtractor, dji: DjiDataExtractor };

export default {
    name: "Home",
    components: {
        Sidebar,
        Plotly,
        CesiumViewer,
        LogDrop,
        TxInputsViewer,
        ParamViewer,
        MessageViewer,
        DeviceIDViewer,
        AttitudeViewer,
        MagFitTool,
        EkfHelperTool,
    },
    data() {
        return {
            state: store,
            dataExtractor: null,
        };
    },
    computed: {
        mapOk() {
            return (
                this.state.flightModeChanges !== undefined &&
                this.state.currentTrajectory !== undefined &&
                this.state.currentTrajectory.length > 0 &&
                (Object.keys(this.state.timeAttitude).length > 0 ||
                    Object.keys(this.state.timeAttitudeQ).length > 0)
            );
        },
        setOfModes() {
            const set = [];
            if (!this.state.flightModeChanges) {
                return [];
            }
            for (const mode of this.state.flightModeChanges) {
                if (!set.includes(mode[1])) {
                    set.push(mode[1]);
                }
            }
            return set;
        },
    },
    watch: {
        "state.showMap"() {
            this.$nextTick(() => this.$eventHub.$emit("force-resize-plotly"));
        },
    },
    created() {
        this.$eventHub.$on("messagesDoneLoading", this.extractFlightData);
        this.$eventHub.$on("cesium-time-changed", this.seekParams);
        this.state.messages = keepRaw({});
        this.state.timeAttitude = [];
        this.state.timeAttitudeQ = [];
        this.state.currentTrajectory = [];
    },
    beforeUnmount() {
        this.$eventHub.$off("messagesDoneLoading", this.extractFlightData);
        this.$eventHub.$off("cesium-time-changed", this.seekParams);
    },
    methods: {
        extractFlightData() {
            // chosen per log: a page can load a tlog and later a DataFlash log
            this.dataExtractor =
                EXTRACTORS[this.state.logType] ?? DataflashDataExtractor;
            if (
                "FMTU" in this.state.messages &&
                this.state.messages.FMTU.length === 0
            ) {
                this.state.processStatus = "ERROR PARSING?";
            }
            // each step deletes the messages it no longer needs, so the order matters
            const flightSeries = this.dataExtractor.extractFlightSeries(
                this.state.messages,
            );
            this.extractTimeline();
            this.extractVehicleAndParams();
            if (this.state.textMessages.length === 0) {
                this.state.textMessages =
                    this.dataExtractor.extractTextMessages(this.state.messages);
            }
            delete this.state.messages.MSG;

            if (this.state.colors.length === 0) {
                this.generateColorMMap();
            }
            this.extractAttitudeData();
            this.extractTrajectoryData();
            this.state.flightStats = flightStats(
                flightSeries,
                this.state.currentTrajectory,
            );
            this.extractMetadata();
            delete this.state.messages.AHR2;
            delete this.state.messages.POS;
            delete this.state.messages.GPS;

            this.state.fences = this.dataExtractor.extractFences(
                this.state.messages,
            );

            this.state.processStatus = "Processed!";
            this.state.processDone = true;
            // Change to plot view after 2 seconds so the Processed status is readable
            setTimeout(() => {
                this.$eventHub.$emit("set-selected", "plot");
            }, 2000);

            // Only set showMap to true if it is available and was previously unavailable
            if (!this.state.mapAvailable) {
                this.state.mapAvailable =
                    this.state.currentTrajectory.length > 0;
                if (this.state.mapAvailable) {
                    this.state.showMap = true;
                }
            }
        },

        extractTimeline() {
            if (this.state.flightModeChanges.length === 0) {
                this.state.flightModeChanges =
                    this.dataExtractor.extractFlightModes(this.state.messages);
            }
            delete this.state.messages.MODE;

            if (this.state.events.length === 0) {
                this.state.events = this.dataExtractor.extractEvents(
                    this.state.messages,
                );
            }
            delete this.state.messages.STAT;
            delete this.state.messages.EV;

            if (this.state.mission.length === 0) {
                this.state.mission = this.dataExtractor.extractMission(
                    this.state.messages,
                );
            }
            delete this.state.messages.CMD;
        },

        // parameter values at the playback time
        seekParams(time) {
            this.state.params?.seek(time);
        },

        extractVehicleAndParams() {
            this.state.vehicle = this.dataExtractor.extractVehicleType(
                this.state.messages,
            );
            if (this.state.params === undefined) {
                this.state.params = keepRaw(
                    this.dataExtractor.extractParams(this.state.messages),
                );
                if (this.state.params !== undefined) {
                    this.state.defaultParams =
                        this.dataExtractor.extractDefaultParams(
                            this.state.messages,
                        );
                }
            }
            if (this.state.vehicle === "quadcopter") {
                this.state.vehicle +=
                    this.state.params?.get("FRAME_TYPE") === 0 ? "+" : "x";
            }
        },

        extractAttitudeData() {
            this.state.attitudeSources =
                this.dataExtractor.extractAttitudeSources(this.state.messages);
            const { quaternions, eulers } = this.state.attitudeSources;
            if (quaternions.length > 0) {
                this.state.attitudeSource = quaternions[0];
                this.state.timeAttitudeQ = keepRaw(
                    this.dataExtractor.extractAttitudeQ(
                        this.state.messages,
                        quaternions[0],
                    ),
                );
            } else if (eulers.length > 0) {
                this.state.attitudeSource = eulers[0];
                this.state.timeAttitude = keepRaw(
                    this.dataExtractor.extractAttitude(
                        this.state.messages,
                        eulers[0],
                    ),
                );
            }
            const list = Object.keys(this.state.timeAttitude);
            this.state.lastTime = Number.parseInt(list[list.length - 1]);
        },

        extractTrajectoryData() {
            this.state.trajectorySources =
                this.dataExtractor.extractTrajectorySources(
                    this.state.messages,
                );
            if (this.state.trajectorySources.length === 0) {
                return;
            }
            const first = this.state.trajectorySources[0];
            this.state.trajectorySource = first;
            this.state.trajectories = keepRaw(
                this.dataExtractor.extractTrajectory(
                    this.state.messages,
                    first,
                ),
            );
            try {
                this.state.currentTrajectory = keepRaw(
                    this.state.trajectories[first].trajectory,
                );
                this.state.timeTrajectory = keepRaw(
                    this.state.trajectories[first].timeTrajectory,
                );
            } catch {
                console.log("unable to load trajectory");
            }
        },

        extractMetadata() {
            try {
                const gps = this.state.messages?.GPS?.time_boot_ms
                    ? this.state.messages.GPS
                    : this.state.messages["GPS[0]"];
                // tlog and DJI logs have no GPS time to extract here: their parser already
                // sent the start time with the metadata, so keep that one
                const startTime = this.dataExtractor.extractStartTime(gps);
                if (startTime !== undefined) {
                    this.state.metadata = { ...this.state.metadata, startTime };
                }
            } catch (error) {
                console.log("unable to load metadata");
                console.log(error);
            }
            // where the flight was (also without GPS messages): the plots show the local time there
            this.state.metadata = {
                ...this.state.metadata,
                timeZone: zoneOfFlight(this.state.currentTrajectory),
            };
            try {
                this.state.namedFloats =
                    this.dataExtractor.extractNamedValueFloatNames(
                        this.state.messages,
                    );
                console.log(this.state.namedFloats);
            } catch (error) {
                console.log("unable to load named floats");
                console.log(error);
            }
        },

        generateColorMMap() {
            const colorMapOptions = {
                colormap: "hsv",
                nshades: Math.max(11, this.setOfModes.length),
                format: "rgbaString",
                alpha: 1,
            };
            // colormap used on legend.
            this.state.cssColors = colormap(colorMapOptions);

            // colormap used on Cesium
            colorMapOptions.format = "float";
            this.state.colors = keepRaw(
                colormap(colorMapOptions).map(
                    (rgba) => new Color(rgba[0], rgba[1], rgba[2]),
                ),
            );
        },
    },
};
</script>

<style scoped>
/* The stage: the sidebar and the views float over the dark background as glass panels, with
   --gap around and between them (theme.css). The installed app's title bar strip
   (titlebar-area-height, 0 in a browser tab) stays free above them. */
.shell {
    --top: calc(env(titlebar-area-height, 0px) + var(--gap));

    height: 100%;
}

.titlebar-drag {
    position: fixed;
    top: 0;
    left: env(titlebar-area-x, 0);
    width: env(titlebar-area-width, 0);
    height: env(titlebar-area-height, 0);
    -webkit-app-region: drag;
    app-region: drag;
}

.stage {
    position: fixed;
    inset: var(--top) var(--gap) var(--gap) calc(var(--side-w) + 2 * var(--gap));
    display: flex;
    flex-direction: column;
    gap: var(--gap);
    min-width: 0;
}

.pane {
    position: relative;
    flex: 1 1 0;
    min-height: 0;
    overflow: hidden;
    border: 1px solid var(--line);
    border-radius: var(--radius);
    box-shadow: 0 10px 40px -10px rgb(0 0 0 / 60%);
}

.plot-pane {
    padding: 6px 4px 2px;
    background: var(--plot-pane);
}

.map-pane {
    background: #000;
}

/* phones and narrow windows: the sidebar is a bar across the top (Sidebar.vue) */
@media only screen and (max-width: 991px) {
    .stage {
        /* under the closed menu bar: its 54px brand row and border */
        top: calc(var(--top) + 56px + var(--gap));
        left: var(--gap);
    }
}

.loading {
    position: fixed;
    inset: 0;
    z-index: 1000;
    display: grid;
    place-items: center;
    background: rgb(0 0 0 / 45%);
    backdrop-filter: blur(3px);
}

.loading-box {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 16px;
    min-width: 260px;
    padding: 28px 36px;
}

.loading-msg {
    color: var(--muted);
    font-size: 13px;
}

.map-error-container {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    height: 100%;
    padding: 2rem;
    background: var(--glass);
    color: var(--text);
    text-align: center;
}

.map-error-container i {
    margin-bottom: 1rem;
    font-size: 2.5rem;
    color: var(--accent);
}

.map-error-container h3 {
    margin-bottom: 0.5rem;
    font-size: 18px;
    font-weight: 650;
}

.map-error-container p {
    max-width: 460px;
    margin-bottom: 1.5rem;
    color: var(--muted);
}
</style>
