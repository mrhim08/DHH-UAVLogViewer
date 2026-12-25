// The store's record of message types asked for, and its reset when another log is opened.
import { resetLogState, store } from "@/shared/stores/index.js";

describe("store", () => {
    test("starts with no types loading", () => {
        expect(store.typesLoading).toEqual({});
    });

    test("starts with no failed types", () => {
        expect(store.typesFailed).toEqual({});
    });

    test("numbers the log", () => {
        expect(store.logGeneration).toBeTypeOf("number");
    });
});

describe("resetLogState", () => {
    test("forgets the types still loading", () => {
        store.typesLoading = { ATT: true };
        resetLogState();
        expect(store.typesLoading).toEqual({});
    });

    test("forgets the failed types", () => {
        store.typesFailed = { FMTU: true };
        resetLogState();
        expect(store.typesFailed).toEqual({});
    });

    // a late reply for the previous log must not mark a type of the new one
    test("moves to the next log generation", () => {
        const before = store.logGeneration;
        expect(before).toBeTypeOf("number");
        resetLogState();
        expect(store.logGeneration).toBe(before + 1);
    });
});
