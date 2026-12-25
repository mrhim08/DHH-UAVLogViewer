<template>
    <div class="file-manager">
        <div
            v-if="file == null && uploadpercentage === -1 && !sampleLoaded"
            id="drop_zone"
            @click="browse"
            @dragover.prevent
            @drop="onDrop"
        >
            <i class="fa-solid fa-file-arrow-up"></i>
            <p><b>Drop a log here</b> or click to browse</p>
            <p class="formats">.bin · .tlog · DJI .txt</p>
            <!-- the drop zone opens the file picker; screen readers get the input with its label -->
            <label for="choosefile" class="visually-hidden"
                >Choose a log file</label
            >
            <input
                id="choosefile"
                class="visually-hidden"
                type="file"
                @change="onChange"
            />
        </div>
        <button
            v-if="file == null && !sampleLoaded"
            type="button"
            class="ui-btn block"
            @click="onLoadSample('sample')"
        >
            <i class="fa-solid fa-play"></i> Open the sample log
        </button>
        <VProgress
            v-if="uploadpercentage > -1"
            :complete="transferMessage"
            :percent="uploadpercentage"
        >
        </VProgress>
        <VProgress
            v-if="state.processPercentage > -1"
            :complete="state.processStatus"
            :percent="state.processPercentage"
        ></VProgress>
    </div>
</template>
<script>
import VProgress from "./SideBarFileManagerProgressBar.vue";
import sampleLog from "@/assets/samples/vtol.tlog";
import { toRaw } from "vue";
import { keepRaw, store, resetLogState } from "@/shared/stores/index.js";
import { downloadObjectUrl } from "@/shared/lib/download.js";
import { isAllowedLogUrl } from "@/shared/lib/allowedSource.js";
import { typeLoadDone } from "@/features/plot/lib/messageLoading.js";
import { createLoadSession } from "@/features/loader/lib/workerIsolation.js";

// webpack 5 and Vite both bundle a worker created this way
const session = createLoadSession(
    () =>
        new Worker(new URL("../parsers/parser.worker.js", import.meta.url), {
            type: "module",
        }),
);

// The last worker that was given a log to parse
let parsingWorker = null;

// The current worker, once it has its log: before that it has nothing to answer from
function readyWorker() {
    return session.worker === parsingWorker ? parsingWorker : null;
}

// The log download still on its way, if any
let download = null;

// Start parsing a log; clears everything left from a previous log first
function parseLog(file, { isTlog, isDji }) {
    resetLogState();
    parsingWorker = session.worker;
    parsingWorker.postMessage({ action: "parse", file, isTlog, isDji });
}

// The worker answers every loadType request; this is the net under a request that gets no answer
const TYPE_LOAD_TIMEOUT_MS = 60_000;
const typeLoadTimers = new Map();

// The worker's answer to a loadType request, or the end of the wait for one
function finishTypeLoad(eventHub, reply) {
    const key = `${reply.generation}:${reply.type}`;
    clearTimeout(typeLoadTimers.get(key));
    typeLoadTimers.delete(key);
    // only the types a plot asked for: widgets and the 3D view send loadType too
    const waiting = Boolean(store.typesLoading[reply.type]);
    if (!waiting && !store.typesFailed[reply.type]) {
        return;
    }
    const result = typeLoadDone(store, reply);
    if (!result) {
        return;
    }
    if (result.failed && waiting) {
        alert(`Could not load ${result.type} from this log`);
    }
    eventHub.$emit("typeLoadDone", result);
}

// A log's worker outlives this component, which only exists while the sidebar shows its home
// tab. Forward on-demand requests to the current worker from one app-wide listener, registered
// the first time the component is created and never removed (per-instance listeners would either
// stop working once the component is destroyed or pile up each time it is recreated).
let workerRequestsForwarded = false;
// A ?file= log loads once per page: this component mounts again each time the home tab shows,
// and loading it again would discard the plots and reset the widgets
let urlFileLoaded = false;
function forwardWorkerRequests(eventHub) {
    if (workerRequestsForwarded) {
        return;
    }
    workerRequestsForwarded = true;
    eventHub.$on("loadType", (type) => {
        const worker = readyWorker();
        if (!worker) {
            return;
        }
        const request = { type, generation: store.logGeneration };
        worker.postMessage({ action: "loadType", ...request });
        const key = `${request.generation}:${type}`;
        clearTimeout(typeLoadTimers.get(key));
        typeLoadTimers.set(
            key,
            setTimeout(
                session.guard(() => finishTypeLoad(eventHub, request)),
                TYPE_LOAD_TIMEOUT_MS,
            ),
        );
    });
    eventHub.$on("trimFile", () => {
        // a plain array: the worker can't receive Vue's proxy of it
        readyWorker()?.postMessage({
            action: "trimFile",
            time: toRaw(store.timeRange),
        });
    });
}

export default {
    name: "Dropzone",
    components: {
        VProgress,
    },
    data: function () {
        return {
            uploadpercentage: -1,
            sampleLoaded: false,
            transferMessage: "",
            state: store,
            file: null,
        };
    },
    created() {
        forwardWorkerRequests(this.$eventHub);
        // a file dropped anywhere on the page (LogDrop.vue)
        this.$eventHub.$on("open-log-file", this.process);
    },
    beforeUnmount() {
        this.$eventHub.$off("open-log-file", this.process);
    },
    mounted() {
        const url = document.location.search.split("?file=")[1];
        if (url && !urlFileLoaded) {
            urlFileLoaded = true;
            const source = decodeURIComponent(url);
            // only the page's own origin and the log host; anything else is refused
            if (isAllowedLogUrl(source, window.location.origin)) {
                this.onLoadSample(source);
            } else {
                console.warn("refusing to load a log from", source);
            }
        }
    },
    methods: {
        // a new worker for the log that was just chosen: the one chosen last wins
        startLoad() {
            const worker = session.start();
            worker.onmessage = session.guard(this.onWorkerMessage);
            // after start(), so the events abort() sends are dropped too
            download?.abort?.();
            // the earlier log's requests will get no answer
            typeLoadTimers.forEach((timer) => clearTimeout(timer));
            typeLoadTimers.clear();
        },
        onWorkerMessage(event) {
            if (event.data.percentage) {
                this.state.processPercentage = event.data.percentage;
            } else if (event.data.availableMessages) {
                this.$eventHub.$emit(
                    "messageTypes",
                    event.data.availableMessages,
                );
            } else if (event.data.metadata) {
                this.state.metadata = event.data.metadata;
            } else if (event.data.messages) {
                this.state.messages = keepRaw(event.data.messages);
                this.$eventHub.$emit("messages");
            } else if (event.data.messagesDoneLoading) {
                this.$eventHub.$emit("messagesDoneLoading");
            } else if (event.data.messageType) {
                this.state.messages[event.data.messageType] =
                    event.data.messageList;
                this.$eventHub.$emit("messages");
            } else if (event.data.files) {
                this.state.files = keepRaw(event.data.files);
                this.$eventHub.$emit("messages");
            } else if (event.data.typeLoadDone) {
                finishTypeLoad(this.$eventHub, event.data.typeLoadDone);
            } else if (event.data.error) {
                this.state.processStatus = event.data.error;
            } else if (event.data.url) {
                this.downloadFileFromURL(event.data.url);
            }
        },
        onLoadSample(file) {
            this.startLoad();
            let url;
            if (file === "sample") {
                this.state.file = "sample";
                url = sampleLog;
                this.state.logType = "tlog";
            } else {
                url = file;
                // Set the file name for display purposes (My%20Log.bin is "My Log.bin")
                const urlParts = url.split("?")[0].split("/");
                this.state.file = decodeURIComponent(urlParts.at(-1));
            }
            const oReq = new XMLHttpRequest();
            download = oReq;
            console.log(`loading file from ${url}`);

            // Set the log type based on file extension, in any case (.BIN, .TLOG)
            const lowerUrl = url.toLowerCase();
            const isTlog = lowerUrl.includes(".tlog");
            const isDji = lowerUrl.includes(".txt");
            this.state.logType = isTlog ? "tlog" : "bin";
            if (isDji) {
                this.state.logType = "dji";
            }

            oReq.open("GET", url, true);
            oReq.responseType = "arraybuffer";

            // Use arrow function to preserve 'this' context
            oReq.onload = session.guard(() => {
                const arrayBuffer = oReq.response;

                this.transferMessage = "Download Done";
                this.sampleLoaded = true;
                parseLog(arrayBuffer, { isTlog, isDji });
            });
            oReq.addEventListener(
                "progress",
                session.guard((e) => {
                    if (e.lengthComputable) {
                        this.uploadpercentage = (100 * e.loaded) / e.total;
                    }
                }),
                false,
            );
            oReq.onerror = session.guard((error) => {
                alert(
                    "unable to fetch remote file, check CORS settings in the target server",
                );
                console.log(error);
            });

            oReq.send();
        },
        onChange() {
            const fileinput = document.getElementById("choosefile");
            this.process(fileinput.files[0]);
        },
        onDrop(ev) {
            // Prevent default behavior (Prevent file from being opened)
            ev.preventDefault();
            if (ev.dataTransfer.items) {
                // Use DataTransferItemList interface to access the file(s)
                for (const element of ev.dataTransfer.items) {
                    // If dropped items aren't files, reject them
                    if (element.kind === "file") {
                        const file = element.getAsFile();
                        this.process(file);
                    }
                }
            } else {
                // Use DataTransfer interface to access the file(s)
                for (let i = 0; i < ev.dataTransfer.files.length; i++) {
                    console.log(
                        "... file[" +
                            i +
                            "].name = " +
                            ev.dataTransfer.files[i].name,
                    );
                    console.log(ev.dataTransfer.files[i]);
                }
            }
        },
        process: async function (file) {
            this.startLoad();
            // the progress of a download this file replaces would stay on screen
            this.uploadpercentage = -1;
            this.state.file = file.name;
            this.state.processStatus = "Pre-processing...";
            this.state.processPercentage = 100;
            this.file = file;
            this.state.logType = file.name.endsWith("tlog") ? "tlog" : "bin";
            if (file.name.endsWith(".txt")) {
                this.state.logType = "dji";
            }
            // taken now: both are dropped if another log is chosen during the read
            const parse = session.guard(parseLog);
            const fail = session.guard((error) => {
                console.error("Failed to read file", error);
                this.state.processStatus =
                    "Error reading file: " + (error?.message ?? error);
            });
            let data;
            try {
                data = await file.arrayBuffer();
            } catch (error) {
                fail(error);
                return;
            }
            parse(data, {
                isTlog: file.name.endsWith("tlog"),
                isDji: file.name.endsWith("txt"),
            });
        },
        fixData(message) {
            if (message.name === "GLOBAL_POSITION_INT") {
                message.lat = message.lat / 10000000;
                message.lon = message.lon / 10000000;
                message.relative_alt = message.relative_alt / 1000;
            }
            return message;
        },
        browse() {
            document.getElementById("choosefile").click();
        },
        downloadFileFromURL(url) {
            downloadObjectUrl(
                url,
                this.state.file + "-trimmed." + this.state.logType,
            );
        },
    },
};
</script>
<style scoped>
.file-manager {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 4px 0;
}

#drop_zone {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    padding: 22px 14px 18px;
    border: 1.5px dashed var(--line-2);
    border-radius: var(--radius);
    background: rgb(255 255 255 / 2%);
    color: var(--muted);
    text-align: center;
    cursor: pointer;
    transition:
        border-color 0.15s,
        background 0.15s;
}

#drop_zone:hover {
    border-color: rgb(var(--accent-rgb) / 45%);
    background: rgb(var(--accent-rgb) / 5%);
}

#drop_zone i {
    margin: 0 0 4px;
    font-size: 26px;
    color: var(--accent);
}

#drop_zone p {
    margin: 0;
}

#drop_zone b {
    color: var(--text);
    font-weight: 650;
}

#drop_zone .formats {
    color: var(--dim);
    font: 11px var(--mono);
}
</style>
