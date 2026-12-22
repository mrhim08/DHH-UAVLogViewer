<template>
    <aside class="nav-side-menu glass">
        <!-- HEADER -->
        <header class="brand">
            <a
                class="brand-home"
                href="./"
                title="DHH Log Viewer, based on UAV Log Viewer by Willian Galvani and contributors (GPL-3.0)"
            >
                <img
                    class="logo"
                    src="@/assets/images/dhh-logo.png"
                    alt="DHH"
                    width="140"
                    height="22"
                />
                <h1 class="title">DHH Log Viewer</h1>
            </a>
            <span v-if="state.file && state.logType" class="log-badge">{{
                state.logType
            }}</span>
            <span class="spacer"></span>
            <!-- narrow windows: shows and hides the menu -->
            <button
                v-collapse-toggle="'menucontent'"
                type="button"
                class="ui-btn ghost icon sm toggle-btn"
                title="Menu"
            >
                <i class="fa-solid fa-bars"></i>
            </button>
        </header>
        <!-- TABHOLDER -->
        <Collapse name="menucontent" class="menu-content" visible>
            <div v-if="state.file" class="filename" :title="state.file">
                <i class="fa-regular fa-file-lines"></i>
                <span>{{ state.file }}</span>
            </div>
            <FlightStats v-if="state.flightStats" />
            <!-- the tabs come with a log: before, the panel only holds the file manager -->
            <nav
                v-if="
                    state.processDone || (state.mapAvailable && !state.showMap)
                "
                class="tabholder"
            >
                <!-- Plot -->
                <button
                    v-if="state.processDone"
                    type="button"
                    :class="selected === 'plot' ? 'selected' : ''"
                    @click="selected = 'plot'"
                >
                    <i class="fa-solid fa-chart-line"></i>Plot
                </button>
                <!-- 3D: reopens the 3D view after it was closed -->
                <button
                    v-if="state.mapAvailable && !state.showMap"
                    type="button"
                    title="Show the 3D view"
                    @click="state.showMap = true"
                >
                    <i class="fa-solid fa-cube"></i>3D
                </button>
                <!-- tools -->
                <button
                    v-if="state.processDone"
                    type="button"
                    :class="selected === 'other' ? 'selected' : ''"
                    @click="selected = 'other'"
                >
                    <i class="fa-solid fa-toolbox"></i>Tools
                </button>
            </nav>
        </Collapse>
        <!-- TOGGLE MENU -->
        <div class="menu-list">
            <Collapse name="menucontent" class="menu-content" visible>
                <div :style="{ display: selected === 'plot' ? '' : 'none' }">
                    <plotSetup />
                    <message-menu />
                </div>
                <div v-if="selected === 'home'">
                    <Dropzone />
                    <div class="buildinfo">
                        <span>Commit {{ state.commit }}</span>
                        <span>Built {{ state.buildDate }}</span>
                    </div>
                </div>
                <div v-if="selected === 'other'" class="tools">
                    <!-- PARAM/MESSAGES/RADIO -->
                    <h2 class="ui-heading">Show / hide</h2>
                    <div v-if="state.processDone" class="show-hide">
                        <label v-if="state.params" class="tile">
                            <input v-model="state.showParams" type="checkbox" />
                            <i class="fa-solid fa-gears"></i>
                            <span>Parameters</span>
                        </label>
                        <label class="tile">
                            <input v-model="state.showRadio" type="checkbox" />
                            <i class="fa-solid fa-gamepad"></i>
                            <span>Radio Sticks</span>
                        </label>
                        <label class="tile">
                            <input v-model="state.showMagfit" type="checkbox" />
                            <i class="fa-solid fa-compass"></i>
                            <span>Mag Fit Tool</span>
                        </label>
                        <label class="tile">
                            <input
                                v-model="state.showEkfHelper"
                                type="checkbox"
                            />
                            <i class="fa-solid fa-compass-drafting"></i>
                            <span>EKF helper</span>
                        </label>
                        <label v-if="state.textMessages" class="tile">
                            <input
                                v-model="state.showMessages"
                                type="checkbox"
                            />
                            <i class="fa-solid fa-comment"></i>
                            <span>Messages</span>
                        </label>
                        <label class="tile">
                            <input
                                v-model="state.showAttitude"
                                type="checkbox"
                            />
                            <i class="fa-solid fa-plane-departure"></i>
                            <span>Attitude</span>
                        </label>
                        <label
                            class="tile"
                            title="Show a widget with the detected sensors"
                        >
                            <input
                                v-model="state.showDeviceIDs"
                                type="checkbox"
                            />
                            <i class="fa-solid fa-microchip"></i>
                            <span>Sensors</span>
                        </label>
                    </div>
                    <h2 class="ui-heading">Capture</h2>
                    <div class="actions">
                        <button
                            v-if="!recording"
                            type="button"
                            class="ui-btn block"
                            @click="startCapture"
                        >
                            <i class="fa-solid fa-circle-dot"></i> Record the
                            screen
                        </button>
                        <button
                            v-if="recording"
                            type="button"
                            class="ui-btn block recording"
                            @click="stopCapture"
                        >
                            <i class="fa-solid fa-stop"></i> End recording
                        </button>
                        <a
                            v-if="chunks"
                            class="ui-btn block"
                            :href="downloadURL"
                            :download="fileName"
                        >
                            <i class="fa-solid fa-download"></i> Download the
                            recording
                        </a>
                        <button
                            v-if="state.logType === 'tlog'"
                            type="button"
                            class="ui-btn block"
                            title="Download a log with starting and end time matching the current views"
                            @click="downloadTrimmed"
                        >
                            <i class="fa-solid fa-scissors"></i> Trimmed log
                        </button>
                    </div>
                    <template v-if="state.files">
                        <h2 class="ui-heading">Files</h2>
                        <ul class="files-list">
                            <li
                                v-for="filename in Object.keys(state.files)"
                                :key="filename"
                                @click="downloadFile(filename)"
                            >
                                <i class="fa-solid fa-file-arrow-down"></i>
                                <span>{{ filename }}</span>
                            </li>
                        </ul>
                    </template>
                    <h2 class="ui-heading">Radio</h2>
                    <div class="radio-mode">
                        <label for="radio-mode"
                            ><i class="fa-solid fa-gamepad"></i> Mode</label
                        >
                        <select
                            id="radio-mode"
                            v-model="state.radioMode"
                            class="ui-select"
                        >
                            <option value="1">1</option>
                            <option value="2">2</option>
                        </select>
                    </div>
                </div>
            </Collapse>
        </div>
    </aside>
</template>
<script>
import Dropzone from "@/features/loader/components/SideBarFileManager.vue";
import MessageMenu from "./SideBarMessageMenu.vue";
import { store } from "@/shared/stores/index.js";
import { downloadData } from "@/shared/lib/download.js";
import PlotSetup from "@/features/plot/components/PlotSetup.vue";
import Collapse from "@/shared/ui/Collapse.vue";
import FlightStats from "./FlightStats.vue";

export default {
    name: "Sidebar",
    components: { PlotSetup, MessageMenu, Dropzone, Collapse, FlightStats },
    data() {
        return {
            selected: "home",
            state: store,
            chunks: false,
            blob: null,
            recording: false,
            recorder: null,
            stream: null,
            downloadURL: "",
            fileName: "video.mp4",
        };
    },
    watch: {
        blob() {
            this.downloadURL = URL.createObjectURL(this.blob);
        },
    },
    created() {
        this.$eventHub.$on("set-selected", this.setSelected);
    },
    beforeUnmount() {
        this.$eventHub.$off("set-selected", this.setSelected);
    },
    methods: {
        setSelected(selected) {
            this.selected = selected;
        },

        startCapture() {
            navigator.mediaDevices
                .getDisplayMedia({ video: { mediaSource: "screen" } })
                .then((stream) => {
                    this.record(stream);
                })
                .catch((err) => {
                    console.error("Error:" + err);
                    return null;
                });
        },

        stopCapture() {
            this.recorder.stop();
            this.stream.getTracks().forEach((track) => track.stop());
        },

        record(stream) {
            const recorder = new MediaRecorder(stream);
            const chunks = [];
            recorder.ondataavailable = (e) => chunks.push(e.data);

            this.stream = stream;
            this.recorder = recorder;
            this.recorder.start();

            this.recording = true;

            recorder.onstop = () => {
                const completeBlob = new Blob(chunks, { type: chunks[0].type });
                this.chunks = true;
                this.blob = completeBlob;
                this.recording = false;
            };
        },

        downloadTrimmed() {
            this.$eventHub.$emit("trimFile");
        },

        downloadFile(filename) {
            downloadData(this.state.files[filename], filename);
        },
    },
};
</script>
<style scoped>
/* the brand row and the tabs, as on 3DViewer's and VidBandit's top bars */
.brand {
    display: flex;
    flex: none;
    align-items: center;
    gap: 4px;
    height: 54px;
    padding: 0 8px 0 14px;
    border-bottom: 1px solid var(--line);
}

.brand-home {
    display: flex;
    align-items: center;
    gap: 9px;
    min-width: 0;
}

.logo {
    flex: none;
    width: auto;
    height: 22px;
}

.title {
    margin: 0;
    padding-left: 9px;
    overflow: hidden;
    border-left: 1px solid var(--line-2);
    color: var(--muted);
    font-size: 12px;
    font-weight: 600;
    line-height: 22px;
    white-space: nowrap;
    text-overflow: ellipsis;
}

.log-badge {
    margin-left: 2px;
    padding: 4px 6px;
    border-radius: 6px;
    background: rgb(var(--accent-rgb) / 12%);
    color: var(--accent);
    font: 10px/1 var(--mono);
    letter-spacing: 0.04em;
    text-transform: uppercase;
}

.spacer {
    flex: 1;
}

.brand .ui-btn {
    color: var(--muted);
}

.brand .ui-btn:hover {
    color: var(--text);
}

.toggle-btn {
    display: none;
}

.filename {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 10px 10px 0;
    padding: 7px 10px;
    border: 1px solid var(--line);
    border-radius: var(--radius-ctl);
    background: var(--fill);
    color: var(--muted);
    font-size: 12px;
}

.filename i {
    margin: 0;
    color: var(--accent);
}

.filename span {
    overflow: hidden;
    color: var(--text);
    font-weight: 600;
    white-space: nowrap;
    text-overflow: ellipsis;
}

.tabholder {
    display: flex;
    gap: 2px;
    margin-top: 10px;
    padding: 6px;
    border-block: 1px solid var(--line);
    background: #000;
}

.tabholder button {
    display: flex;
    flex: 1;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 32px;
    border: 0;
    border-radius: 8px;
    background: none;
    color: var(--muted);
    font-weight: 600;
    cursor: pointer;
    transition:
        background 0.15s,
        color 0.15s;
}

.tabholder button i {
    margin: 0;
    font-size: 13px;
}

.tabholder button:hover {
    color: var(--text);
}

.tabholder button.selected {
    background: var(--fill);
    color: var(--text);
}

.tabholder button.selected i {
    color: var(--accent);
}

.menu-list {
    flex: 1;
    min-height: 0;
    overflow: hidden auto;
}

/* on the panel inside, so that the closed menu (narrow windows) takes no room */
.menu-list > .menu-content {
    padding: 4px 8px 16px;
}

.buildinfo {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin: 18px 12px 0;
    color: var(--dim);
    font: 10.5px/1.5 var(--mono);
}

/* TOOLS TAB */

.tools {
    padding: 10px 4px 0;
}

.tools .ui-heading {
    margin: 14px 2px 8px;
}

.tools .ui-heading:first-child {
    margin-top: 4px;
}

.show-hide {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
    gap: 6px;
}

/* a tool window's on/off tile: the checkbox is the tile */
.tile {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 7px;
    min-height: 70px;
    margin: 0;
    padding: 10px 6px 8px;
    border: 1px solid var(--line);
    border-radius: 12px;
    background: rgb(255 255 255 / 3%);
    color: var(--muted);
    font-size: 11.5px;
    font-weight: 600;
    text-align: center;
    cursor: pointer;
    transition:
        background 0.15s,
        border-color 0.15s,
        color 0.15s;
}

.tile input {
    position: absolute;
    opacity: 0;
    pointer-events: none;
}

.tile i {
    margin: 0;
    font-size: 17px;
}

.tile:hover {
    border-color: var(--line-2);
    background: rgb(255 255 255 / 6%);
    color: var(--text);
}

.tile:has(input:checked) {
    border-color: rgb(var(--accent-rgb) / 45%);
    background: rgb(var(--accent-rgb) / 8%);
    color: var(--text);
}

.tile:has(input:checked) i {
    color: var(--accent);
}

.tile:has(input:focus-visible) {
    box-shadow: 0 0 0 3px rgb(var(--accent-rgb) / 25%);
}

.actions {
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.actions .ui-btn {
    justify-content: flex-start;
    font-weight: 600;
}

.actions .recording {
    border-color: rgb(var(--danger-rgb) / 45%);
    background: rgb(var(--danger-rgb) / 16%);
    color: var(--danger);
}

.files-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin: 0;
    padding: 0;
    list-style: none;
}

.files-list li {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 8px;
    border-radius: 8px;
    cursor: pointer;
}

.files-list li:hover {
    background: var(--fill-hover);
}

.files-list i {
    margin: 0;
    color: var(--accent);
}

.radio-mode {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 0 2px;
}

.radio-mode label {
    color: var(--muted);
}

.radio-mode i {
    margin: 0 6px 0 0;
}

.radio-mode .ui-select {
    width: 90px;
}

@media only screen and (max-width: 991px) {
    .toggle-btn {
        display: inline-flex;
    }

    /* the menu closed: the brand row is the whole bar */
    .nav-side-menu:not(:has(.collapse.show)) .brand {
        border-bottom-color: transparent;
    }
}
</style>

<style>
/* NAV SIDE MENU: a glass panel at the left of the stage (Layout.vue) */

.nav-side-menu {
    position: fixed;
    top: var(--top);
    bottom: var(--gap);
    left: var(--gap);
    z-index: 1002;
    display: flex;
    flex-direction: column;
    width: var(--side-w);
    overflow: hidden;
    color: var(--text);
}

/* the lists of the plot tab (plot setup, presets, message fields) */

.nav-side-menu ul,
.nav-side-menu li {
    margin: 0;
    padding: 0;
    list-style: none;
    line-height: 32px;
    cursor: pointer;
}

.nav-side-menu li {
    border-radius: 8px;
    transition: background 0.15s;
}

.nav-side-menu li:hover {
    background: var(--fill-hover);
}

.nav-side-menu a.section {
    display: block;
    padding: 0 6px;
    color: var(--text);
    font-weight: 600;
}

.nav-side-menu .section i,
.nav-side-menu .expand {
    color: var(--muted);
    font-size: 11px;
}

/* MEDIA QUERIES: narrow windows put the panel across the top, opened from the menu button */

@media only screen and (max-width: 991px) {
    .nav-side-menu {
        right: var(--gap);
        bottom: auto;
        width: auto;
        max-height: calc(100% - var(--top) - var(--gap));
    }

    .nav-side-menu .menu-list {
        flex: 0 1 auto;
    }
}
</style>
