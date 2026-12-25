// Each log gets its own parser worker, so nothing left from an earlier log reaches the page:
// its worker is terminated, and callbacks guarded during its load no longer run
export function createLoadSession(createWorker) {
    let worker = null;
    let load = 0;
    return {
        get worker() {
            return worker;
        },
        start() {
            worker?.terminate();
            load += 1;
            worker = createWorker();
            return worker;
        },
        guard(fn) {
            const guarded = load;
            return (...args) => (guarded === load ? fn(...args) : undefined);
        },
    };
}
