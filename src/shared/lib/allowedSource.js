// Where a log may be downloaded from: the page's own origin, or one file directly under the log
// host the desktop app serves (https://logs.titanplanner.example/<file name>). Same list as
// the connect-src of index.html.
const LOG_HOST = "logs.titanplanner.example";

// url: what ?file= gave; origin: the page's own (window.location.origin).
// Never throws: anything that is not an absolute URL is refused.
export function isAllowedLogUrl(url, origin) {
    if (typeof url !== "string") {
        return false;
    }
    let parsed;
    try {
        parsed = new URL(url);
    } catch {
        return false;
    }
    if (parsed.username || parsed.password) {
        return false;
    }
    if (
        parsed.protocol === "https:" &&
        parsed.hostname === LOG_HOST &&
        parsed.port === "" &&
        /^\/[^/]+$/.test(parsed.pathname)
    ) {
        return true;
    }
    // "null" (file: pages) is an origin nothing may match
    return (
        (parsed.protocol === "https:" || parsed.protocol === "http:") &&
        parsed.origin === origin
    );
}
