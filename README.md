# PLC Factory

A 3D browser game about the job of a maintenance technician: walk a factory floor, find faults,
and write ladder logic for the machines' PLCs. It runs in any browser with WebGL and as an Android app.

| Folder | What it is |
| --- | --- |
| `plc-factory/` | The game: `index.html` and plain JavaScript in `js/` (Three.js r128). `FORMAT.md` documents the program format and PLC instructions. |
| `plc-factory-android/` | A WebView wrapper that bundles the game for Android. Read its README before building. |
| `plc-factory-tests/` | Saved tests: `node run-all.js` checks every work order, breakdown and line; `node browser.js` plays the game in a headless browser. |

## Play it

- **In a browser:** open the website link in the About box at the top right of this page. GitHub Pages serves
  this repository as a website: `index.html` here is the start page, and the game itself is `plc-factory/`.
- **On Android:** download [`download/PLC-Factory.apk`](download/PLC-Factory.apk) on your phone (or tap
  "Android app" on the website), then open it. If Android asks, allow installing apps from your browser.
  A new version installs over the old one and keeps your saves.

Saves stay in the browser or app you played in. To move a player to another device, use Export on the game's
menu, then Import on the other device.

To run it from your own copy, serve the `plc-factory` folder with any local web server
(for example `npx serve plc-factory`) and open it in a browser.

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
