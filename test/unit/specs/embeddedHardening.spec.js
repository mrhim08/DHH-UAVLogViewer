import { readFileSync } from "node:fs";
import { join } from "node:path";

// The viewer runs inside DHHPlanner's WebView2 and loads a log from ?file=. Nothing in src sends it
// a window message, and it is not an installable app. These tests read the sources, as the
// component and the entry point cannot be loaded without a browser.
const ROOT = process.cwd();
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");

describe("window message listener", () => {
    const manager = read(
        "src/features/loader/components/SideBarFileManager.vue",
    );

    // Nobody in src, and not DHHPlanner (it opens ?file=), posts a window message to the page.
    // A listener that takes any sender's buffer lets any frame or window feed the parser, so the
    // listener goes. Were a sender added, the listener must check event.source/origin first.
    test("SideBarFileManager.vue does not listen for messages from other windows", () => {
        expect(manager).not.toMatch(
            /window\s*\.\s*addEventListener\(\s*["']message["']/,
        );
    });

    test("SideBarFileManager.vue does not load a log from a message", () => {
        expect(manager).not.toMatch(
            /event\.data\.type\s*===?\s*["']arrayBuffer["']/,
        );
    });

    test("the log still loads from ?file= and from a dropped file", () => {
        expect(manager).toMatch(/open-log-file/);
        expect(manager).toMatch(/\bfile\b/);
    });
});

describe("no installed-app entry points", () => {
    test("src/app/main.js has no launchQueue", () => {
        expect(read("src/app/main.js")).not.toMatch(/launchQueue/);
    });

    test("the router has no /v/:id route", () => {
        expect(read("src/app/router/index.js")).not.toMatch(/\/v\/:id/);
    });

    test("README.md has no install-as-an-app section", () => {
        const readme = read("README.md");
        expect(readme).not.toMatch(/install as an app/i);
        expect(readme).not.toMatch(/\bPWA\b/);
    });
});

describe("Plotly.vue pop-out window", () => {
    const text = read("src/features/plot/components/Plotly.vue");
    const open = text.indexOf("window.open(");
    // from window.open to the end of the button's click handler
    const handler = text.slice(open, text.indexOf("csvButton()", open));

    test("the pop-out button is found", () => {
        expect(open).toBeGreaterThan(0);
        expect(handler.length).toBeGreaterThan(0);
    });

    // window.open returns null when the pop-up is blocked; the timer then threw a TypeError
    // every second for ever, and the null went into state.childPlots
    test("a blocked pop-up (null from window.open) is handled before the timer starts", () => {
        const guard = handler.search(
            /if\s*\(\s*!\s*newWindow\b|newWindow\s*(===?|==)\s*null|newWindow\s*\?\?/,
        );
        const timer = handler.indexOf("setInterval(");
        expect(guard, "no null check on newWindow").toBeGreaterThanOrEqual(0);
        expect(guard).toBeLessThan(timer);
    });

    test("a null window is not kept in childPlots", () => {
        const guard = handler.search(
            /if\s*\(\s*!\s*newWindow\b|newWindow\s*(===?|==)\s*null/,
        );
        const push = handler.indexOf("childPlots.push(newWindow)");
        expect(guard, "no null check on newWindow").toBeGreaterThanOrEqual(0);
        expect(guard).toBeLessThan(push);
    });
});
