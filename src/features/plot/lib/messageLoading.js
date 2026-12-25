// The message types the plots ask the parser worker for. The state (the store) has the loaded
// messages, the types still loading, the types that will never come and the number of the log they
// belong to

function isLoaded(state, type) {
    return state.messages?.[type] !== undefined;
}

// Calls request(type, generation) once for each type that is neither loaded, asked for nor failed,
// and returns those types
export function requestMissing(state, types, request) {
    const missing = [...new Set(types)].filter(
        (type) =>
            !isLoaded(state, type) &&
            !state.typesLoading[type] &&
            !state.typesFailed[type],
    );
    for (const type of missing) {
        state.typesLoading[type] = true;
        request(type, state.logGeneration);
    }
    return missing;
}

// Records the worker's answer: { type, failed }, or null for an answer about another log
export function typeLoadDone(state, { type, generation }) {
    if (generation !== state.logGeneration) {
        return null;
    }
    const failed = !isLoaded(state, type);
    delete state.typesLoading[type];
    if (failed) {
        state.typesFailed[type] = true;
    } else {
        // the data can come after the page had given up
        delete state.typesFailed[type];
    }
    return { type, failed };
}

// Whether an expression with these messages can be drawn: "ready", "waiting" or "failed", with the
// message that holds it back
export function expressionStatus(state, messages) {
    const failed = messages.find((type) => state.typesFailed[type]);
    if (failed !== undefined) {
        return { status: "failed", message: failed };
    }
    const waiting = messages.find((type) => !isLoaded(state, type));
    if (waiting !== undefined) {
        return { status: "waiting", message: waiting };
    }
    return { status: "ready", message: null };
}
