# DHH_AGENTS.md

Instructions for coding agents (Claude Code, Codex, ...) working on **DHH Log Viewer**, DHH RC Lab's fork of
Titan Dynamics' UAV Log Viewer (chain: Willian Galvani's UAV Log Viewer -> Titan -> DHH). Read `CLAUDE.md` first for
the code (Vue 3, Vite, Cesium, Plotly, the parsers). This file is DHH-owned: Titan never touches it.

The fork exists to be packed into `viewer.zip` and run inside DHHPlanner (and DHHPlanner-Autotune) with no connection
to the internet. The original credits and the GPLv3 license (`LICENSE`) stay.

## What differs from Titan's

- **No outside connection.** No analytics, no IP lookup, no remote imagery or tiles, no CDN or font host, no service
  worker. The 3D globe uses the imagery Cesium ships; terrain comes only from `quantized/` on the page's own origin
  (not in the zip, so the globe is flat).
- **Not a PWA.** No manifest, `file_handlers` or service worker.
- **Log sources.** A file picked, dropped, or `?file=<url>` for the page's own origin or one file under
  `https://logs.titanplanner.example/` (`src/shared/lib/allowedSource.js`). No `?file=sample`, no `postMessage` loader.
- **CSP in `index.html`.** `connect-src` is `'self'`, that log host, `blob:` and `data:`. `src/shared/lib/allowedSource.js`
  and the CSP carry the same list: change both or neither.
- **Packaging.** `npm run package` builds, runs `scripts/check-dist.mjs`, and writes `viewer.zip` and `viewer.zip.sha256`
  with `scripts/package-viewer.mjs`. `scripts/check-reproducible.mjs` builds twice and compares every file.
- **Workflows.** The deploy workflows do not run on push (hand start only); nothing is published.
- **Branding.** DHH name and logo; Titan's logo and the map-provider logos are gone.
- **Display fixes** (drop one when Titan fixes it). Over the flat globe the track and the vehicle are drawn on top of the
  ground, so a flight lower than its takeoff stays in view (`CesiumViewer.vue`: `depthTestAgainstTerrain` off in `setup2`,
  `depthPlaneEllipsoidOffset`). A camera that comes closer than 0.29 m to that ground, above or below it, is moved out to
  0.3 m (`groundClearance.js`, started in `CesiumViewer.vue`'s `asyncSetup`); what was moved is given back only once the
  camera, without it, would be fully outside the 0.3 m band, so a camera carried by the vehicle goes through the ground
  with it. The camera's position is compared with where it was left within 1e-6 m on each component of its own frame's
  coordinates (an absolute tolerance), because Cesium reads the camera's heading every frame for `camera.changed`, which
  in a tracking frame can move `camera.position` by a few nanometers. The build adds a guard to Cesium's
  `GroundAtmosphere.js` and `AtmosphereCommon.js` against the zero camera-to-vertex vector that paints tiles black up to
  about 0.45 m (`scripts/ground-atmosphere-guard.mjs`, in `vite.config.js`); `npm run dev` runs without it, and the
  build fails when either file no longer has the statement exactly once. Cesium sets its underground flag before the
  camera is moved in the frame. Measured on the flat globe, with the camera under the ground: a tile height callback of
  Cesium's also writes to `scene._globeHeight` a height picked on a coarse tile (-56992 m and -6156 m where the ground is
  at 0), so the flag stays false and no tile is drawn. Without a fix, a camera locked on a vehicle that goes under that
  ground shows only the starry background. `undergroundSync.js` runs before and after each frame drawn (`preRender` and
  `postRender`, connected in `CesiumViewer.vue`) and writes `scene._globeHeight` and `scene._cameraUnderground` for the
  camera's position. It writes only in 3D, with the globe shown, a camera position, both fields present in the scene (if
  one is missing it warns once) and a known ground height: 0 on the flat globe, `globe.getHeight` on real terrain, once
  that has a value. It was checked with Cesium 1.146: the build stops when the sha256 of the whole `Scene.js`, with LF
  line ends, is not that version's (`scripts/underground-sync-guard.mjs`), so any change to its text stops it, even a
  harmless one or one in a comment. When it stops, check the fix again (camera locked on a vehicle that goes
  underground: the ground stays in view, and a still camera draws no more frames), and only then update the hash, in
  that script and in `undergroundSyncGuard.spec.js`. `npm run dev` does not run the plugin;
  `undergroundSyncGuard.spec.js` makes the same check on the installed file.
  The scale bar is measured again every second.
  A graph opens with all of its data unless somebody chose a range (`Plotly.vue`, `plot`). Tests:
  `test/unit/specs/sceneGround.spec.js`, `groundClearance.spec.js`, `groundClearanceCamera.spec.js`,
  `groundAtmosphereGuard.spec.js`, `undergroundSync.spec.js`, `undergroundSyncGuard.spec.js` and `plotRange.spec.js`.
  The timeline's labels and the clock's date are in the flight's zone, as the clock's time is (`clockLabels.js`, set in
  `CesiumViewer.vue`'s `asyncSetup` on Cesium's private `Timeline.makeLabel` and on the clock's `dateFormatter`). The
  legend's Min, Max and Mean take three significant digits for a nonzero value between -1 and 1, and two decimals for
  the rest, 0 included (`statText.js`). The three leave out the breaks in the plotted line (`null` in the data, which
  was counted as 0). The last flight mode's band has an end also when no data is plotted, and never one before its
  start (`modeBandEnd.js`); both are used in `Plotly.vue`. Tests:
  `clockLabels.spec.js`, `statText.spec.js`, `plotLegendStats.spec.js`, `modeBandEnd.spec.js` and
  `plotModeBands.spec.js`.
  A graph waits for its message types without a timer of its own: the parser worker answers every `loadType` request
  with `typeLoadDone` and the log's number, after the data (`loadTypeReply.js`). Expressions with their data are drawn and
  those still loading are left out, and one naming a message or field that the log's list does not have gets its own
  red line without stopping the others. A type that does not come gets one alert and a red line under its expression
  (`messageLoading.js`, `Plotly.vue`; `SideBarFileManager.vue` gives up after 60 s without an answer). Tests:
  `loadTypeReply.spec.js`, `messageLoading.spec.js`, `logLoadState.spec.js` and `plotWaitsForMessages.spec.js`.
  The graph's toolbar has no "Open in new window" button.
  Each log gets its own parser worker, and the log chosen last wins: the earlier worker is terminated, its download is
  aborted and the callbacks of its load are dropped (`createLoadSession` in `workerIsolation.js`). Until the new log is
  read, `loadType` and `trimFile` requests are ignored. Tests: `workerIsolation.spec.js`.
  Time differences in the 3D view go through `sceneTime.js`, never `secondsOfDay`, so a log longer than a day keeps its
  days. Tests: `sceneTime.spec.js`.
  A log without an absolute time or a position is lit from the camera, with `dynamicAtmosphereLighting` off so the sky
  does not turn to night (`vehicleVisibility.js`). Tests: `vehicleVisibility.spec.js`.
  For a log without an absolute time the 3D view's clock and timeline show the log's own time ("Time since boot" for a
  DataFlash log, "Since log start" for others) on a fixed base date (`clockLabels.js`, `CesiumViewer.vue`'s
  `getTimeStart`). Tests: `elapsedClock.spec.js`.
- **Cesium's versions.** `package.json` allows newer Cesium, so the build stops unless `cesium` and the `@cesium/*`
  packages are exactly the checked ones, with none added, missing or nested (`scripts/cesium-version-guard.mjs`, in
  `vite.config.js`; the versions are listed there). Other than by these versions and the guards above, Cesium's files
  are not checked. When it stops, check the display fixes again (the list is at the top of the script), and only then
  update the versions, there and in `cesiumVersionGuard.spec.js`.

## Rules (do not weaken)

- Nothing in the page may open a connection to another host: no `fetch`, XHR, image, script, font, `WebSocket`,
  `EventSource`, `sendBeacon`, `RTCPeerConnection`, `SharedWorker`, `<link rel=preconnect>` or `dns-prefetch`.
- `scripts/check-dist.mjs` is the net under that rule: it fails on forbidden strings (analytics, IP lookup and tile
  hosts, `serviceWorker.register`, `workbox`) and on channels like those above. Never add to its allowed lists to get a
  build through; find the code that brought the string.
- Do not add a dependency, or raise one, without reading its code path for network use. After a lockfile change read the
  whole `package-lock.json` diff: the hashes pinned in DHHPlanner do not detect a malicious package that is already in
  the lockfile.
- Tests: `test/unit/specs/noExternalConnections.spec.js`, `checkDist.spec.js`, `allowedSource.spec.js`,
  `embeddedHardening.spec.js`, `packageViewer.spec.js`, `cesiumBase.spec.js` guard these rules. Do not edit one to make it pass.

## Commands (Node 22.24.0 through npx, as CI and DHHPlanner build)

The zip's bytes depend on the Node (zlib) version and the operating system, so the package is made with Node 22.24.0 on
Windows. Run from the repository's folder in PowerShell:

```powershell
git submodule update --init --recursive
npx -y -p node@22.24.0 -p npm@10 -c "npm ci --ignore-scripts"
npx -y -p node@22.24.0 -p npm@10 -c "npm run unit"                    # 807 passed, 2 skipped
npx -y -p node@22.24.0 -p npm@10 -c "npm run lint"
npx -y -p node@22.24.0 -p npm@10 -c "npm run package"                 # viewer.zip, viewer.zip.sha256
npx -y -p node@22.24.0 -p npm@10 -c "node scripts/check-reproducible.mjs"   # "0 different"
```

`npm run lint:all` adds the CSS, Markdown and Prettier checks.

## Merging titan/main

```powershell
git status --short                       # clean first
git fetch titan                          # titan = Titan-Dynamics/UAVLogViewer
git merge --no-edit titan/main
git submodule update --init --recursive
git diff ORIG_HEAD HEAD -- package.json package-lock.json   # read all of it
```

Then run the commands above, from `npm ci` to `check-reproducible`. Conflict rule: **no outside connection and DHH
identity win; take Titan's fixes and features otherwise.** Hot spots: `index.html` (the CSP), `vite.config.js`,
`SideBarFileManager.vue`, `CesiumViewer.vue`, `Plotly.vue`, `App.vue`, `package.json`. If Titan adds a feature that
talks to a server, take the feature out, not the check. Commit, and ask the owner before `git push origin main`.
DHHPlanner pins a commit that is on `main` of this fork, so push before anyone pins it.

## Handing the build to DHHPlanner and DHHPlanner-Autotune

The product of this repository is two files, `viewer.zip` and `viewer.zip.sha256` (one line: the SHA-256 of the zip,
two spaces, `viewer.zip`). Both are git-ignored.

- **DHHPlanner:** do not copy by hand. Push the commit to `main` of this fork, then in the DHHPlanner repository run
  `LogViewer\build-viewer.ps1 -Source <this clone> -UpdatePin`. It needs a clean tree here, builds that commit, and
  writes `sha=` and `zipsha256=` into `LogViewer\UPSTREAM`. CI builds the zip again and refuses one that does not hash to `zipsha256=`.
- **DHHPlanner-Autotune:** give it the same two files; it must verify the zip against the `.sha256` before it unpacks.
  Not checked from this repository (its code is elsewhere).

Whoever embeds the viewer in another app must set the same browser rules, or the viewer's guarantee does not hold:

- The browser starts with `--host-resolver-rules="MAP * ~NOTFOUND" --webrtc-ip-handling-policy=disable_non_proxied_udp`
  (no DNS, no WebRTC UDP), in a user data folder of its own. Not `--force-webrtc-...`: it does nothing. In WebView2 the
  variable `WEBVIEW2_USER_DATA_FOLDER`, if set, wins over the creation properties and must be unset while the browser
  is created.
- The page is served from files on a name of the embedder's choice over https; the log, one file, at
  `https://logs.titanplanner.example/<file name>`, from a folder that holds only that log.
- The window may reach only those two hosts, open no new window and follow no link to another site.
- Measured in DHHPlanner on WebView2 159 with those rules: 0 DNS lookups, 0 TCP connections, 0 UDP bytes to the outside.
  Without the arguments the browser sends about 20 kB per start to `edge.microsoft.com` and `config.edge.skype.com`.

## Known limits

- Encrypted DJI logs cannot be read (a key server would be needed).
- No satellite imagery, and no terrain unless a tileset is served from the page's own origin.
- A graph in a window of its own (the graph's toolbar has no button for one), and links to other sites, do not work.
