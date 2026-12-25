// The parser worker's answer to a loadType request. It is posted once for every request, after the
// parser is done (the DataFlash and MAVLink parsers post a type's data while loadType runs, so the
// data reaches the page first), also when the type could not be loaded: the page never has to guess
export function answerLoadType(parser, { type, generation }, post) {
    try {
        if (!parser) {
            console.log("parser not ready");
            return;
        }
        parser.loadType(type.split("[")[0]);
    } catch (e) {
        // e.g. a type the log does not contain
        console.warn(`could not load message type ${type}:`, e);
    } finally {
        post({ typeLoadDone: { type, generation } });
    }
}
