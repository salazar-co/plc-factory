# PLC Factory

A 3D browser game about the job of a maintenance technician: walk a factory floor, find faults,
and write ladder logic for the machines' PLCs. It runs in any browser with WebGL and as an Android app.

### ▶ [Play it in your browser](https://salazar-co.github.io/plc-factory/)

### ⬇ [Download the Android app (PLC-Factory.apk)](https://github.com/salazar-co/plc-factory/raw/main/download/PLC-Factory.apk)

Open the downloaded file on your phone to install it. If Android asks, allow installing apps from your
browser. A new version installs over the old one and keeps your saves.

Saves stay in the browser or app you played in. To move a player to another device, use Export on the
game's menu, then Import on the other device.

| Folder | What it is |
| --- | --- |
| `plc-factory/` | The game: `index.html` and plain JavaScript in `js/` (Three.js r128). `FORMAT.md` documents the program format and PLC instructions. |
| `plc-factory-android/` | A WebView wrapper that bundles the game for Android. Read its README before building. |
| `plc-factory-tests/` | Saved tests: `node run-all.js` checks every work order, breakdown and line; `node browser.js` plays the game in a headless browser. |

## How the website works

GitHub Pages serves this repository as a website: `index.html` at the top is the start page, the game itself
is `plc-factory/`, and the app is `download/PLC-Factory.apk` (every backup puts the newest app there).
To run it from your own copy, serve the `plc-factory` folder with any local web server
(for example `npx serve plc-factory`) and open it in a browser.

## Tests

```
cd plc-factory-tests
node run-all.js --quick     # work orders, build bay jobs and Studio 5000 checks, under a minute
node run-all.js             # everything except the browser, about 25 minutes
node run-all.js --browser   # everything, plus the game in a headless browser (needs playwright), about 32 minutes
```

## Not in this repository

The Android signing key (`plcfactory.keystore`) and its passwords (`signing.properties`) are kept out of git
on purpose. The same key is needed for every update of the app, so keep a safe copy of both files.
