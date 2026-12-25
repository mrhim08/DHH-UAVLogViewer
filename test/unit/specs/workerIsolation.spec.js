// Each log gets its own parser worker, and whatever is still on its way from an earlier log is
// dropped.
import SideBarFileManager from "@/features/loader/components/SideBarFileManager.vue";
import { store } from "@/shared/stores/index.js";

// the component creates workers on import or later, so the fake has to exist before the imports
const { workers } = vi.hoisted(() => {
    const workers = [];
    vi.stubGlobal(
        "Worker",
        class {
            constructor() {
                this.onmessage = null;
                this.postMessage = vi.fn();
                this.terminate = vi.fn();
                workers.push(this);
            }
        },
    );
    return { workers };
});

// found by glob, so that the component tests below still run while the module does not exist
const libModules = import.meta.glob(
    "../../../src/features/loader/lib/workerIsolation.js",
);

async function createSession(createWorker) {
    const load = Object.values(libModules)[0];
    expect(load, "src/features/loader/lib/workerIsolation.js").toBeDefined();
    const { createLoadSession } = await load();
    return createLoadSession(createWorker);
}

// a promise that the test settles when it wants to
function deferred() {
    let settle;
    const promise = new Promise((resolve) => {
        settle = resolve;
    });
    return { promise, resolve: settle };
}

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe("createLoadSession", () => {
    const newWorker = () => new Worker("parser");

    // a reply the way a browser delivers it, also one that was queued before terminate()
    const reply = (worker, data) => worker.onmessage({ data });

    test("has no worker before the first load", async () => {
        const session = await createSession(newWorker);
        expect(session.worker).toBeNull();
    });

    test("start() returns the new worker and makes it the current one", async () => {
        const createWorker = vi.fn(newWorker);
        const session = await createSession(createWorker);
        const worker = session.start();
        expect(createWorker).toHaveBeenCalledTimes(1);
        expect(worker).toBe(createWorker.mock.results[0].value);
        expect(session.worker).toBe(worker);
    });

    test("start() terminates the previous load's worker", async () => {
        const session = await createSession(newWorker);
        const a = session.start();
        const b = session.start();
        expect(a.terminate).toHaveBeenCalledTimes(1);
        expect(b.terminate).not.toHaveBeenCalled();
        expect(session.worker).toBe(b);
    });

    test.each([
        ["percentage", 50],
        ["availableMessages", {}],
        ["metadata", {}],
        ["messages", {}],
        ["messagesDoneLoading", true],
        ["messageType", "ATT"],
        ["files", []],
        ["typeLoadDone", { type: "ATT", generation: 1 }],
        ["error", "bad log"],
        ["url", "blob:trimmed"],
    ])("drops a %s reply of the previous load", async (key, value) => {
        const session = await createSession(newWorker);
        const handler = vi.fn();
        const a = session.start();
        a.onmessage = session.guard(handler);
        const b = session.start();
        b.onmessage = session.guard(handler);
        reply(a, { [key]: value });
        expect(handler).not.toHaveBeenCalled();
    });

    test("passes on the replies of the current load", async () => {
        const session = await createSession(newWorker);
        const handler = vi.fn();
        session.start();
        const b = session.start();
        b.onmessage = session.guard(handler);
        reply(b, { percentage: 10 });
        expect(handler).toHaveBeenCalledWith({ data: { percentage: 10 } });
    });

    test("a guarded callback of the current load gets its arguments and returns its result", async () => {
        const session = await createSession(newWorker);
        session.start();
        const add = session.guard((x, y) => x + y);
        expect(add(2, 3)).toBe(5);
    });

    test("drops a file read that finishes after the next load started", async () => {
        const session = await createSession(newWorker);
        const read = deferred();
        const parse = vi.fn();
        session.start();
        const done = read.promise.then(session.guard(parse));
        session.start();
        read.resolve(new ArrayBuffer(1));
        await done;
        expect(parse).not.toHaveBeenCalled();
    });

    test("drops a timer of the previous load", async () => {
        vi.useFakeTimers();
        const session = await createSession(newWorker);
        const giveUp = vi.fn();
        session.start();
        setTimeout(session.guard(giveUp), 1000);
        session.start();
        vi.advanceTimersByTime(1000);
        expect(giveUp).not.toHaveBeenCalled();
    });

    test("leaves only one worker alive after many loads", async () => {
        const made = [];
        const session = await createSession(() => {
            made.push(newWorker());
            return made.at(-1);
        });
        session.start();
        session.start();
        session.start();
        session.start();
        const alive = made.filter((w) => w.terminate.mock.calls.length === 0);
        expect(alive).toEqual([session.worker]);
    });
});

describe("SideBarFileManager when a second log is opened while the first one loads", () => {
    const { methods } = SideBarFileManager;

    // the component without a DOM: its data and methods on a plain object
    function component() {
        const vm = {
            ...SideBarFileManager.data(),
            $eventHub: { $on: vi.fn(), $off: vi.fn(), $emit: vi.fn() },
        };
        for (const [name, method] of Object.entries(methods)) {
            vm[name] = method.bind(vm);
        }
        SideBarFileManager.created.call(vm);
        SideBarFileManager.mounted.call(vm);
        return vm;
    }

    const logFile = (name, read) => ({ name, arrayBuffer: () => read });

    // the worker that was asked to parse this buffer
    const parserOf = (buffer) =>
        workers.find((worker) =>
            worker.postMessage.mock.calls.some(
                ([request]) => request.file === buffer,
            ),
        );

    beforeEach(() => {
        vi.spyOn(console, "log").mockImplementation(() => {});
    });

    test("does not add the first log's messageType reply to the second log", async () => {
        const vm = component();
        const bufferA = new ArrayBuffer(1);
        const bufferB = new ArrayBuffer(2);
        await vm.process(logFile("a.bin", Promise.resolve(bufferA)));
        const workerA = parserOf(bufferA);
        await vm.process(logFile("b.bin", Promise.resolve(bufferB)));
        store.messages = {};

        workerA.onmessage?.({
            data: { messageType: "ATT", messageList: { from: "a" } },
        });
        expect(store.messages).toEqual({});

        parserOf(bufferB).onmessage({
            data: { messageType: "GPS", messageList: { from: "b" } },
        });
        expect(store.messages).toEqual({ GPS: { from: "b" } });
    });

    test("terminates the first log's worker", async () => {
        const vm = component();
        const bufferA = new ArrayBuffer(1);
        await vm.process(logFile("a.bin", Promise.resolve(bufferA)));
        const workerA = parserOf(bufferA);
        await vm.process(logFile("b.bin", Promise.resolve(new ArrayBuffer(2))));
        expect(workerA.terminate).toHaveBeenCalled();
    });

    test("does not parse the first file when its read ends after the second one's", async () => {
        const vm = component();
        const readA = deferred();
        const bufferA = new ArrayBuffer(1);
        const bufferB = new ArrayBuffer(2);
        const first = vm.process(logFile("a.bin", readA.promise));
        await vm.process(logFile("b.bin", Promise.resolve(bufferB)));
        readA.resolve(bufferA);
        await first;
        expect(parserOf(bufferB)).toBeDefined();
        expect(parserOf(bufferA)).toBeUndefined();
    });

    test("does not parse a download that ends after a file was opened", async () => {
        const requests = [];
        vi.stubGlobal(
            "XMLHttpRequest",
            class {
                constructor() {
                    requests.push(this);
                }
                open() {}
                send() {}
                addEventListener() {}
            },
        );
        const vm = component();
        const bufferA = new ArrayBuffer(1);
        const bufferB = new ArrayBuffer(2);
        vm.onLoadSample("/logs/a.bin");
        await vm.process(logFile("b.bin", Promise.resolve(bufferB)));
        requests[0].response = bufferA;
        requests[0].onload();
        expect(parserOf(bufferB)).toBeDefined();
        expect(parserOf(bufferA)).toBeUndefined();
    });
});

// A fresh copy of the component module for each test: its request listeners are registered only
// once per module, on the event hub of the first component.
async function freshComponent() {
    vi.resetModules();
    const { default: Component } =
        await import("@/features/loader/components/SideBarFileManager.vue");
    const { store: state } = await import("@/shared/stores/index.js");
    const listeners = {};
    const vm = {
        ...Component.data(),
        $eventHub: {
            $on: (name, listener) => (listeners[name] = listener),
            $off: vi.fn(),
            $emit: (name, value) => listeners[name]?.(value),
        },
    };
    for (const [name, method] of Object.entries(Component.methods)) {
        vm[name] = method.bind(vm);
    }
    Component.created.call(vm);
    return { vm, state };
}

// the requests of one kind a worker was sent
const sent = (worker, action) =>
    worker.postMessage.mock.calls
        .map(([request]) => request)
        .filter((request) => request.action === action);

describe("SideBarFileManager requests to the worker", () => {
    let alert;

    beforeEach(() => {
        vi.useFakeTimers();
        alert = vi.fn();
        vi.stubGlobal("alert", alert);
        vi.spyOn(console, "log").mockImplementation(() => {});
    });

    // a log that was chosen and whose file is still being read
    async function chosen() {
        const { vm, state } = await freshComponent();
        const read = deferred();
        const done = vm.process({
            name: "a.bin",
            arrayBuffer: () => read.promise,
        });
        const finishRead = async () => {
            read.resolve(new ArrayBuffer(1));
            await done;
        };
        return { vm, state, finishRead, worker: workers.at(-1) };
    }

    test("does not send loadType to a worker that has no log yet", async () => {
        const { vm, worker } = await chosen();
        vm.$eventHub.$emit("loadType", "ATT");
        expect(worker.postMessage).not.toHaveBeenCalled();
    });

    test("starts no timeout and shows no alert for a loadType it did not send", async () => {
        const { vm, state } = await chosen();
        state.typesLoading.ATT = true;
        vm.$eventHub.$emit("loadType", "ATT");
        expect(vi.getTimerCount()).toBe(0);
        vi.advanceTimersByTime(60_000);
        expect(alert).not.toHaveBeenCalled();
    });

    test("does not send trimFile to a worker that has no log yet", async () => {
        const { vm, worker } = await chosen();
        vm.$eventHub.$emit("trimFile");
        expect(worker.postMessage).not.toHaveBeenCalled();
    });

    test("sends nothing while the next log's file is still being read", async () => {
        const { vm, finishRead, worker: workerA } = await chosen();
        await finishRead();
        vm.process({ name: "b.bin", arrayBuffer: () => deferred().promise });
        const workerB = workers.at(-1);
        vm.$eventHub.$emit("loadType", "ATT");
        vm.$eventHub.$emit("trimFile");
        expect(sent(workerA, "loadType")).toEqual([]);
        expect(sent(workerA, "trimFile")).toEqual([]);
        expect(workerB.postMessage).not.toHaveBeenCalled();
    });

    test("sends loadType once the worker has the log, and gives up on it after a minute", async () => {
        const { vm, state, finishRead, worker } = await chosen();
        await finishRead();
        state.typesLoading.ATT = true;
        vm.$eventHub.$emit("loadType", "ATT");
        expect(sent(worker, "loadType")).toEqual([
            {
                action: "loadType",
                type: "ATT",
                generation: state.logGeneration,
            },
        ]);
        vi.advanceTimersByTime(60_000);
        expect(alert).toHaveBeenCalledTimes(1);
    });

    test("clears the previous log's loadType timeout when the next log is chosen", async () => {
        const { vm, finishRead } = await chosen();
        await finishRead();
        vm.$eventHub.$emit("loadType", "ATT");
        expect(vi.getTimerCount()).toBe(1);
        vm.process({ name: "b.bin", arrayBuffer: () => deferred().promise });
        expect(vi.getTimerCount()).toBe(0);
    });

    test("sends trimFile once the worker has the log", async () => {
        const { vm, finishRead, worker } = await chosen();
        await finishRead();
        vm.$eventHub.$emit("trimFile");
        expect(sent(worker, "trimFile")).toHaveLength(1);
    });
});

describe("SideBarFileManager with a log download still on its way", () => {
    let alert;
    let requests;

    beforeEach(() => {
        alert = vi.fn();
        requests = [];
        vi.stubGlobal("alert", alert);
        vi.stubGlobal(
            "XMLHttpRequest",
            class {
                constructor() {
                    requests.push(this);
                    // abort() sends an error event too, the worst a request could do
                    this.abort = vi.fn(() => this.onerror?.(new Error()));
                }
                open() {}
                send() {}
                addEventListener() {}
            },
        );
        vi.spyOn(console, "log").mockImplementation(() => {});
    });

    const file = () => ({
        name: "b.bin",
        arrayBuffer: () => Promise.resolve(new ArrayBuffer(1)),
    });

    test("aborts it when a file is chosen", async () => {
        const { vm } = await freshComponent();
        vm.onLoadSample("/logs/a.bin");
        await vm.process(file());
        expect(requests[0].abort).toHaveBeenCalledTimes(1);
    });

    test("aborts it when another download starts", async () => {
        const { vm } = await freshComponent();
        vm.onLoadSample("/logs/a.bin");
        vm.onLoadSample("/logs/b.bin");
        expect(requests[0].abort).toHaveBeenCalledTimes(1);
        expect(requests[1].abort).not.toHaveBeenCalled();
    });

    test("shows no alert for the download it gave up", async () => {
        const { vm } = await freshComponent();
        vm.onLoadSample("/logs/a.bin");
        await vm.process(file());
        expect(alert).not.toHaveBeenCalled();
    });

    test("still shows an alert when the current download fails", async () => {
        const { vm } = await freshComponent();
        vm.onLoadSample("/logs/a.bin");
        requests[0].onerror(new Error());
        expect(alert).toHaveBeenCalledTimes(1);
    });
});
