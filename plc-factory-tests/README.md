# PLC Factory tests

One command checks the whole game before anything is published:

    node run-all.js            # everything except the browser, about 10 minutes
    node run-all.js --quick    # work orders and build bay jobs only, a few seconds
    node run-all.js --browser  # everything, plus the real game in a headless browser

Pick groups with `--only=wo,build,faults,lines,browser` and one plant with
`--plant=training|packaging|bottling|bakery|water|carparts`. The exit code is 0 only when every check passed.

## What it checks

| Group | Check |
| --- | --- |
| training WO, plant WO | Every work order's answer passes its test, and its starting program (the starter, or the previous answer on that cell) fails. |
| build job | Each build bay job passes with its answer and a sample layout, and fails with an empty program. |
| training fault | Each Training center breakdown shows a symptom within 90 s, and the cell runs again after the fix. |
| line run | Each plant runs 600 s on its good programs with OEE of at least 35%, no bad product and no safety incidents. |
| plant fault | Each plant breakdown, injected at 120 s and fixed at 300 s, cuts good output below 85% of normal or makes bad product, and the line runs again after the fix. |
| browser | Every plant loads in a real browser, runs, and opens its HMI, cabinet, prints and terminal with no page errors; a shift plans breakdown calls. |

## Files

- `load.js` loads the game's DOM-free modules (the same files the browser runs) into Node.
- `run-all.js` runs the checks above.
- `browser.js` drives the game in headless Chromium; screenshots go to `$PLCF_SHOTS` (default: `plcf-shots` in the temp folder).
- `bash backup.sh "what changed"` copies the game, the Android wrapper and these tests into the git clone, commits and pushes.

## Setup

Node 18 or newer. The browser test also needs `npm i playwright && npx playwright install chromium`.
It serves `../plc-factory` itself and uses `../plc-factory-android/three.min.js` in place of the cdnjs copy of three.js.
