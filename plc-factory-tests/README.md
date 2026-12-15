# PLC Factory tests

One command checks the whole game before anything is published:

    node run-all.js            # everything except the browser, about 30 minutes
    node run-all.js --quick    # work orders, build bay jobs and the Studio 5000 checks, under a minute
    node run-all.js --browser  # everything, plus the real game in a headless browser
    node run-all.js --only=faults --all-circuits   # every circuit breakdown end to end (slow, over an hour)

Pick groups with `--only=wo,build,logix,factory,trace,wiring,power,faults,lines,safety,browser`, one plant with
`--plant=training|packaging|bottling|bakery|water|carparts|factory`, and named breakdowns with `--fault=id1,id2`.
`PLCF_ONLY=factory,shift node browser.js` runs only those parts of the browser test (plant ids, `factory`, `tech`, `shift`).
The exit code is 0 only when every check passed.

## What it checks

| Group | Check |
| --- | --- |
| training WO, plant WO | Every work order's answer passes its test, and its starting program (the starter, or the previous answer on that cell) fails. Setup jobs (WO-9301, WO-9501, WO-11201): the right settings pass the validation tests, the sheet as found fails, and every single wrong setting fails too (except a few that are also safe, listed in `OK_ALT`). |
| build job | Each build bay job passes with its answer and a sample layout, and fails with an empty program. |
| logix | The Studio 5000 engine: ONS, RTO, CTU/CTD, MOV and the math instructions (with a DIV by 0 minor fault), compares against a tag, CPT typed with tag names, verify warnings, REAL to DINT rounding. Every machine's tags and members map back to their ids and Logix addresses; every analog channel has a transmitter range and the good program's CPT brings back what the transmitter measures; every work order, I/O description and breakdown text reads in tags with no SLC address left; every part's look and meter text reads cleanly; every breakdown fixed at a part has its repair button; each wrong-scaling breakdown makes the PLC read wrong and its fix makes it read right; old saves without scaling rungs convert and pass their work order. |
| factory | Your own factory (step 6): the level is on the plant list; the products, sizes, rates and line steps hang together (bottled drinks has the bottling plant's seven machines, 480 a shift is within 5% of what that line makes); a saved job is cleaned up the same way every time and survives a save round trip; takt time, the job board and the HUD readout; the hall's line area, the switchboard's keep-clear space, the docks and the job board don't overlap; from the door you can walk to and reach everything you can use, the compressor room has a way in and the whole line area is open floor; the switchboard's ratings agree (transformer, main, fault current, breaker rating, arc flash label) and its meter reads a healthy unloaded 480 V supply. |
| trace | The test timeline's recorder: every work order test (answer and starting program, training cells, plant machines, build bay jobs) gives the same result with the recorder on; replaying the PLC from the recording (`trace.plcAt`) matches every recorded signal at sampled scans, the end and the failure; every failed test has its failure marked inside the run; every input and output has a timeline row; the live trend reads the same values as the PLC. Not in `--quick` (about 20 s). |
| wiring | Every machine's 24 V circuit: healthy inputs follow their devices and outputs reach their loads; every circuit breakdown takes the signal away, the meter shows where, one of the repairs at its points fixes it; following the meter's "Where next?" hints from scratch ends at the right part; every loop that can break on a shift switches on in a normal run. |
| power | Every machine's 480 V side: healthy loads run with 480 V down every branch, 277 V to ground and 120 V from the control transformer; every power breakdown shows (the load stops, its overload trips, it heats less, or the machine goes dead), the meter's hints from scratch name the right part, the right repair is offered, a wrong one changes nothing, and the load runs for 2 minutes after the repair and an overload reset. Also checks the list of motors that only run now and then (power.js) against a normal run. |
| training fault | Each Training center breakdown shows a symptom within 90 s, and the cell runs again after the fix. |
| line run | Each plant runs 600 s on its good programs with OEE of at least 35%, no bad product and no safety incidents. |
| plant fault | Each plant breakdown, injected at 120 s and fixed at 300 s, cuts good output below 85% of normal or makes bad product, and the line runs again after the fix. |
| circuit fault | Circuit breakdowns (a loose screw, a broken cable, a dead sensor, a burnt coil, a blown fuse...) run the same way: one per Training center loop and one per plant machine, or with `--all-circuits` every Training center breakdown and four per plant machine. |
| power fault | 480 V breakdowns end to end in the machine models: one per machine, cycling through the causes (with `--all-circuits`, every Training center one and three per plant machine). A Training center cell gets 60 s for the fault to develop (a motor that loses a phase keeps turning until its overload trips) before the 90 s window. Plant lines get the fault 60 s before the usual 120 s. A welded contactor counts when the load keeps running with its output off, a heater fault when it gives less heat, and a motor when it stands still with its output on (the operator sees it). |
| safety | Every machine's safety circuit: it starts made, SAFETY_OK and RUN are on in a normal run; the E-stop drops KS1, KS2 and the motor power and RUN; START alone does nothing, RESET makes the circuit without restarting the machine, RESET then START runs it; a RESET held for 5 s does nothing (relays); the guard or the light curtain stops it; after a lockout the circuit needs RESET (and a GuardLogix its E-stop test); the meter reads 24 V on the E-stop and the KS coil; every safety breakdown shows its symptom, is repaired while locked out, and the machine runs again. Also runs the three setup benches. |
| browser | Every plant loads in a real browser, runs, and opens its HMI, cabinet, prints and terminal with no page errors; in each plant a failing starter program opens its test timeline at the failure, steps, a tap shows the ladder at that moment, and the live trend draws three pens while the machine runs; your factory opens its job panel on the first visit, saves a job (kept after a reload, then cleared), shows it on the HUD, aiming at the job board, switchboard and compressor room picks each one, the switchboard's meter reads 480 V, Escape closes the panels, no terminal opens with no machines, and it works at phone size; the player's technician walks facing the way he goes, stands still, turns for a side-step, looks at his laptop while the terminal is open side by side, waves when a work order closes, and is hidden in first person; a shift plans breakdown calls. |

## Files

- `load.js` loads the game's DOM-free modules (the same files the browser runs) into Node.
- `run-all.js` runs the checks above.
- `logix-checks.js` holds the logix group, `factory-checks.js` the factory group, `trace-checks.js` the trace group, `wiring-checks.js` the wiring group, `power-checks.js` the power group, `safety-checks.js` the safety group (all called by `run-all.js`).
- `browser.js` drives the game in headless Chromium; screenshots go to `$PLCF_SHOTS` (default: `plcf-shots` in the temp folder).
- `bash backup.sh "what changed"` copies the game, the Android wrapper and these tests into the git clone, commits and pushes.
- backup.sh also puts the built app in `download/PLC-Factory.apk` at the top of the repository (only when its versionCode matches build.gradle). The GitHub Pages start page (`index.html` at the top of the repository, with `.nojekyll`) and the README link to it. GitHub releases can't be made from a session, so the app lives in the repository.

## Setup

Node 18 or newer. The browser test also needs `npm i playwright && npx playwright install chromium`.
It serves `../plc-factory` itself and uses `../plc-factory-android/three.min.js` in place of the cdnjs copy of three.js.
