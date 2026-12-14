# PLC Factory

A 3D browser game about the job of a maintenance technician: walk a factory floor, find faults,
and write ladder logic for the machines' PLCs. It runs in any browser with WebGL and as an Android app.

| Folder | What it is |
| --- | --- |
| `plc-factory/` | The game: `index.html` and plain JavaScript in `js/` (Three.js r128). `FORMAT.md` documents the program format and PLC instructions. |
| `plc-factory-android/` | A WebView wrapper that bundles the game for Android. Read its README before building. |
| `plc-factory-tests/` | Saved tests: `node run-all.js` checks every work order, breakdown and line; `node browser.js` plays the game in a headless browser. |

## Running it

Open `plc-factory/index.html` from a local web server (for example `npx serve plc-factory`).

## Tests

```
cd plc-factory-tests
node run-all.js --quick   # work orders and build jobs, a few seconds
node run-all.js           # everything, about 7 minutes
node browser.js           # needs playwright with chromium
```

## Not in this repository

The Android signing key (`plcfactory.keystore`) and its passwords (`signing.properties`) are kept out of git
on purpose. The same key is needed for every update of the app, so keep a safe copy of both files.
