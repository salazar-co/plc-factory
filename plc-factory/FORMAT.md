# PLC Factory: engine and program format

This is the reference for reimplementing the game's PLC in another engine (Unreal, Godot, ...) and reusing the same ladder programs. The browser version keeps logic and rendering apart:

| File | What it does | Depends on |
|---|---|---|
| `js/plc.js` | PLC engine (Studio 5000 style): tags, memory, scan cycle, ladder solver, CPT expressions, verify | nothing |
| `js/logix.js` | Transmitter ranges and 4-20 mA loop current, CPT scaling rungs, old-save conversion, text conversion to tags and Logix addresses, the "wrong scaling" breakdowns | plc.js |
| `js/sim.js` | Machine physics and field devices: `ConveyorCell` (belt, photo-eye, overload, packer) and `SorterCell` (belt, two photo-eyes, spring-return air cylinder with reed switches, air supply) | nothing |
| `js/workorders.js` | Work orders, sorter I/O map, and headless commissioning tests | plc.js |
| `js/scene.js` | Three.js 3D floor, first-person walking, overview camera; reads state only | three.js, plc, sim |
| `js/technician.js` | The player's PLC technician (low-poly model: hard hat, glasses, hi-vis vest, laptop, meter) and his idle, walk, troubleshoot and wave moves; `play()` blends between them, `bakeClips()` makes AnimationClips for an export | three.js |
| `js/wiring.js` | The 24 V control wiring behind each machine's prints: circuit, fault states, two-lead meter, hints, repairs, circuit breakdowns | nothing |
| `js/meter.js` | The meter's buttons and readout in the panel close-up and on the prints | wiring.js |
| `js/power.js` | The 480 V side behind each machine's power sheet: disconnect, branch fuses, contactors, overloads, motors, heaters, control transformer; AC meter readings, hints, repairs, power breakdowns | wiring.js |
| `js/safety.js` | The hardwired safety circuit of every machine: E-stop, guard switch or light curtain, safety relay (Guardmaster GSR) or GuardLogix safety task, safety contactors KS1/KS2, the oven's flame safeguard, safety breakdowns, setup-job validation | wiring.js |
| `js/trace.js` | Test timeline recorder: every signal of a work order test, scan by scan, the replay of the PLC at any scan, where the failed check went wrong | plc.js |
| `js/ladder.js` | Ladder editor UI, and the read-only `LadderView` the timeline uses | plc.js |
| `js/trend.js` | The terminal's Trends tab: the test timeline (chart, time bar, ladder at a moment) and the live trend (pens) | trace.js, ladder.js |
| `js/factory.js` | Your own factory (step 6): the products, the job (what it makes, rate, takt time), the hall layout and where you use things, the main switchboard MSB-1 and its meter; Part 1's line layout (routes, checks, the line plan, the stand-in machines) | bottling.js at run time |
| `js/factoryhall.js` | The factory hall in 3D (walls, line area grid, MSB-1, compressor room, docks, job board), and a planned line as see-through ghosts | scene.js, factory.js |
| `js/factoryui.js` | The factory's panels: the job, MSB-1 (meter, single-line drawing, feeders, arc flash label), the compressor room | factory.js |
| `js/factoryplan.js` | The layout planner: the top-down plan of the hall, placing, moving, turning and linking the line's machines, the checks, Build it; the plan as ghosts in the 3D hall | factory.js, factoryhall.js |
| `js/machinekit.js` | Step 6 Part 2, DOM-free: the parts catalog (frame, one head per machine type, nine devices with prices), builds and their clean-up, what each sensor sees, the measures on the drawing, the machine maker's program and I/O texts, the commissioning bench test with its explanations, and the save helpers (draft, test, install) | bottling.js, packaging.js, plc.js |
| `js/machinebuilder.js` | The machine builder screen: the side view and close-up of a machine, adding, moving and swapping parts, the jobs, Test it with a replay of the run, Install it, Take it off the line | machinekit.js |
| `js/main.js` | Game loop, HUD, saving | everything |

`plc.js`, `sim.js` and `workorders.js` run in Node too (`node -e "require('./js/workorders.js')"`), so they can be tested without a browser.

Each machine has its own PLC instance and its own program. `PLCF.configure(ioMap, program.tags)` switches the tag names and address lists the editor shows.

## Your factory (step 6)

The "Your factory" level (`PLANTS` id `factory`, level 6) starts as an empty hall. In Part 0 it has no machines: `MACHINES`
is empty, so the game loop scans nothing, the terminal has no PLC to connect to, and the HUD shows the job instead of a
machine. Later parts add the machines you build to `MACHINES`, like a plant module does, so the terminal, PLCs, work
orders and shifts work on them unchanged.

The job is saved per player in `save.factory`:

    { "v": 1, "name": "Riverside Drinks", "product": "bottles", "size": "1000", "rate": 720, "created": 1797327000971, "changed": 1797327000971 }

- `product`: one of `FACTORY.PRODUCTS` (the five plants' products). Only `bottles` is open; a saved job with a locked or
  unknown product, size or rate is cleaned up by `FACTORY.norm()` to the defaults (bottles, 500 mL, 480 a shift).
- `size`: `500`, `1000` or `both` (a recipe on the HMI picks the size). `rate`: bottles per 15-minute shift, 300 / 480 / 720 / 960.
- Clear the job (the job panel, two taps) deletes `save.factory` and the saves of the line's machines (`save.m.f1` ...
  `f7`, UCP-1's `u1`: their PLC programs, terminal drafts and work orders), so a new job's machines start from their
  makers' programs. At start-up with no job, such saves left by an older version go too (fixed in Part 5d: a stand-in
  filler used to load the 2-valve filler's program its maker had put in f3's PLC).
- Takt time = 900 s / rate (1.25 s at 720). Every machine on the line has to finish a bottle within it.
- `FACTORY.HALL` is the floor plan in metres (x along the hall, z towards the entrance): walls, the line area
  (x -4..32, z 2..20, 1 m grid), the job board, MSB-1 on the back wall with 1.2 m kept clear in front, the compressor
  room (x 29..36, z -6..0) and the docks. `FACTORY.obstacles()` are the walk blockers and `FACTORY.uses()` the aim boxes
  (`press('factory', 'jobboard' | 'msb' | 'compressor', down)`); the 3D view and the tests both read them.
- MSB-1: 480Y/277 V, 3 phase 4 wire, 60 Hz, fed by a 1000 kVA, 5.75 % transformer (1203 A, so a 1200 A main and bus;
  about 20 kA available fault current; 35 kA breakers), 12 spare feeder spaces for the machines you wire in Part 4.

### The line layout (Part 1)

`js/factoryplan.js` is the planner (`PLCF.factoryPlan.open()`, from the HUD's "Plan the line", the job panel, or
`press('factory', 'plan')`): a top-down SVG of the hall in world metres, the side list of the line's machines in the
product's order, the checks and notes, and "Build it". On a screen 1600 px wide or more the 3D hall shows beside it;
otherwise "See it in 3D" swaps to the hall. The 3D hall shows the plan as see-through ghosts (`scene.showPlan(v)`,
`clearPlan()` in factoryhall.js), and keeps showing a plan you have not built after you close the planner.

Two layouts are saved in `save.factory`: `plan` (what the planner is working on, saved on every change) and `layout`
(the line that is built). Both have the same shape:

    { "v": 1, "m": [{ "x": -3, "z": 5, "dir": 1 }, ... one per line step, or null], "r": [-1, -1, 2, -1, -1, -1] }

- `m[i]` places step i's machine. Every machine is a 5 m section in its own frame: the product comes in at local x 0 and
  leaves at x 5 along z 0, and the operator side (buttons, laptop, panel, HMI) is local +z. `x, z` is where the product
  comes in, on the 1 m grid; `dir` 1 faces east (local = world), -1 faces west (turned half round). Its zone (the yellow
  lines) is local x 0.05..4.95, z -2.4..2.9 (`FACTORY.MACH`).
- `r[i]` picks the route of the link conveyor from machine i to i + 1: an index into `FACTORY.routes(a, b)` (shortest
  first: straight, jog, U-turn, loop; 90 degree turns only), or -1 for the shortest one that runs clear.
- `FACTORY.validate(job, layout)` gives the links, the checks (all must pass to build: every machine placed, inside the
  line area, nothing overlapping, and the walk check: from the door you can get within reach of every machine's START,
  E-stop, disconnect, laptop, panel, HMI and what you refill, by the 3D view's own rules), notes, and `plan`, the line
  plan for the line engine: `{ place: [[x, z, rot]], ext: { i: link length }, turns: { i: [[x, z] waypoints] } }`, the
  same shape as a plant's `PLAN`. `FACTORY.normLayout()` cleans a saved layout; `FACTORY.suggest(job)` is a layout in an
  S that passes every check.
- Until you build your own machines (Part 2, below), the bottling plant's machines stand in, with their known-good programs:
  `FACTORY.machines(job)` calls `BOTTLE.machines({ plan, prefix: 'f', size, lineName })`, so the ids are f1..f7 and their
  saves never touch the bottling plant's. `PK.Line` takes `opts.plan` and `lineToWorld()` follows it, so products ride
  your conveyors. The control desk with the central HMI stands at `HALL.desk` (x -6.6, z 15) once the line is built.
- "Build it" writes `layout`, then the game reloads (`sessionStorage plcfactory.boot = play`) and main.js puts the
  machines into `MACHINES`, as a plant module does.

### Your machines (Part 2)

`js/machinebuilder.js` is the builder (`PLCF.machineBuilder.open(type)`, from the HUD's "Build machines", the job
panel's "Build the machines", or `press('factory', 'build')`). Each machine of the line is built on the same frame as
its stand-in (5 m table-top chain, motor, panel, buttons, stack light): you move its process head along the belt and
put devices where you want them. The machine maker's program is already in the PLC and reads each job's tag; your build
decides what those tags really see. Wiring the panel and writing the program come in later parts.

A build, saved per machine type in `save.factory.builds[type]` (the draft) and `save.factory.installed[type]` (the one
on the line):

    { "v": 1, "type": "filler", "head": { "x": 2.5 },
      "dev": [{ "id": 1, "kind": "pe_clear", "job": "PE_FILL", "x": 2.545, "h": 0.125 }] }

- `head.x` is the head's working point in the machine's own metres (the fill valve, the chuck, the air knife, the label
  head, the case packer's end stop, the unscrambler's drop point; the palletizer's is fixed), inside `HEADS[type].min`
  to `max`.
- `dev[]`: at most 16 devices. `kind` is one of `pe_diffuse`, `pe_retro`, `pe_clear`, `ultra`, `prox_ind`, `prox_cap`
  (sensors, at `x` along the belt and `h` above the belt top), `gate`, `pusher`, `camera` (actuators, `h` 0). `job` is
  the tag the device does (`JOBS[type]`), or null for a spare part. A job can only go on a device that can do it, and
  only one device does each job.
- `MK.normBuild(b, type)` cleans a saved build (numbers clamped, unknown parts dropped, a build for another machine
  refused); `MK.makerBuild(type)` is the machine maker's drawing, the stand-in's own devices.

What a sensor sees (`MK.seesItem`, `MK.verdict` for the plain-words datasheet answer): a clear-object eye and an
ultrasonic sensor see everything (the ultrasonic switches 40 ms late); a diffuse eye only sees a bottle's label band; a
retro-reflective eye sees the label band, and elsewhere only the two edges of a clear bottle (two pulses per bottle);
an inductive prox never sees the product; a capacitive prox sees the drink below its level (10 ms late). Cases are
seen by every kind but the inductive prox, up to 34 cm high.

At run time `MK.apply(m, build)` puts an installed build on the line: `m.sim.build = MK.runtime(build)`, the machine's
program is `MK.vendorProgram(build)` (the bottling program; the labeler's shift register is tapped at the pusher's
pocket), and `m.io` describes each job's device. The line engine asks the build through three Station helpers in
packaging.js: `job(tag, x)` (the device doing that job, or the stand-in's eye at x), `hx(x)` (the head's point) and
`devOf(tag, x)`. A line of the maker's builds runs exactly like the stand-in line.

Test it (`MK.commission(build, job, { record })`) runs the machine alone on a bench for each bottle size the job
makes: its own infeed, the maker's program scanning every 10 ms, the machine's checks (bottles through, fill within
3 %, caps on and tight, bad bottles out, six to a case, a full pallet), its rate against the line's need, and, when a
run fails, why in plain words (which sensor, what it saw or missed, how far off the bottle stopped). With `record` each
run keeps frames for the replay. `save.factory.tests[type]` keeps `{ pass, at, key, perMin }`; the test only counts
while `key` matches the draft (`MK.keyOf`). Install it (`MK.install`) needs a passed test of the same draft, copies it
to `installed`, marks the line step built (`save.factory.built[step]`), writes the maker's program into the machine's
save (the old one kept in `.prev`) and reloads with the machine on the line; the 3D view draws the head where you put
it and your devices with their live state.

### Your piping (Part 3)

`js/piping.js` (`PLCF.PIPE`, no DOM, runs in Node) is the product system: the catalog, the saved system, the flow model,
the checks, the commissioning water test, and the runtime the filler draws from. `js/pipeplan.js` is the planner
(`PLCF.pipePlan.open()`, from the HUD's "Pipe it", the job panel's "Pipe the product", or `press('factory', 'pipe')`):
a plan in world metres, the P&ID drawn from the same system, the water test with its charts, and Put it in service.
`js/pipehall.js` draws the system in the hall (tanks with sight glasses, pumps by kind with a Hand-Off-Auto post, tube with
elbows, stands and hanger rods, valves with their handles, gauges with live needles) and handles the presses
`pv:HV-101` (open or shut a hand valve), `hoa:P-101` (Auto, Off, Hand) and `tank:T-101` (its level, or a new batch).

A system, saved in `save.factory.pipes.product` as `{ draft, installed, at, test: { pass, at, key, sz } }`:

    { "v": 1,
      "eq": [{ "id": "T-101", "kind": "tank", "model": "t2000", "x": 15.5, "z": 1, "rot": 1, "opts": { "lsl": 1, "lsh": 1, "lt": 1 } },
             { "id": "P-101", "kind": "pump", "model": "sc15", "x": 15.5, "z": 3, "rot": 1, "set": {} }],
      "runs": [{ "id": "L-101", "a": { "eq": "T-101", "port": "out" }, "b": { "eq": "P-101", "port": "suction" }, "size": "2", "h": "low",
                 "pick": -1, "parts": [{ "id": "HV-101", "kind": "bfly", "s": 0.15, "open": 1 }] },
               { "id": "L-102", "a": { "eq": "P-101", "port": "discharge" }, "b": { "eq": "filler", "port": "in" }, "size": "1.5", "h": "high",
                 "pick": -1, "parts": [{ "id": "CHK-101", "kind": "check", "s": 0.25, "dir": 1 }, { "id": "PI-101", "kind": "pi_dia", "s": 0.6 }] }] }

- `eq[]`: tanks (`t1000`, `t2000`, `t5000`; options low-level switch, high-level switch, radar level transmitter), pumps
  (`PUMPS`: centrifugal SC-07/15/40, multistage MB-6, submersible SUB-4, gear GP-4, lobe SL-2/4, progressive cavity PC-4,
  air-operated diaphragm AD-1 with `set.air` in bar, metering MP-1) and floor drains, at `x`, `z` on a 0.5 m grid, turned
  by `rot` (0-3, quarter turns: rot 1 points the equipment's +x along world +z). Tags are ISA style: `T-1xx`, `P-1xx`, `FD-1xx`.
- `runs[]`: a pipe from end `a` to end `b`. An end is an equipment port, the filler's product inlet `{ eq: 'filler', port: 'in' }`,
  or a tee on another run `{ run: 'L-102', s: 2.5 }` (metres along it). `size` is sanitary tube `1`, `1.5`, `2`, `2.5` or
  `3` in; `h` is `low` (45 cm up, along the floor) or `high` (2.7 m, overhead); `pick` chooses one of the plan routes
  (straight, an L either way, a Z), -1 for the first that runs clear.
- `parts[]`: valves (`bfly`, `ball`, `gate`, `globe` by hand with `open` 0-1; `check` and `relief` with `dir` and the relief's
  `set` bar; `solenoid`, `airop`, `mixproof` held open on their manual override until Part 4 wires them; `control` set by
  hand until Part 5's PID), inline parts (`strainer`, `filter`, `mag`, `coriolis`) and instruments (`pi_dia`, `pi_plain`, `pt`,
  `ps` with its `set`, `dpt`, `fs_therm`, `fs_paddle`, `tt`), at `s` metres along the run. Tags follow `VALVES`/`TAPS[kind].tag`.
- `PIPE.normSys` cleans a saved system the same way every time (bad tags, kinds, models and numbers dropped or fixed,
  tees to a missing run or in a circle cut loose); `PIPE.normSave` cleans the whole slot.

The flow model is a pipe network solved like EPANET's global gradient method: water at 20 C, Darcy-Weisbach with the
Swamee-Jain friction factor and a K for every elbow, tee, tank outlet and valve (a valve's K grows as it closes, along
its characteristic: quick-opening, linear, equal-percentage or butterfly). Pumps: a centrifugal pump follows its curve
H = H0 - b q^2 (q in m3/h) and closes like a check valve when it can't make the head; a positive displacement pump makes
its flow less a slip that grows with pressure (so a shut valve sends the pressure up until a relief valve lifts or the
pipe bursts); a diaphragm pump stalls at its air pressure. Where the suction head would fall below the vapour pressure
(NPSH available under what the pump needs) the pump's speed is turned down until it doesn't: a cavitating or starved
pump makes less flow. The filler's fill valve has Kv 2.94 m3/h (1.0 L/s at 1.5 bar) and wants 1.0-2.5 bar while
filling, never above 4 bar at its inlet.

`PIPE.checks(sys, ctx)` are the live checks in the planner (a tank and a pump, every pipe joined once a port, tank to pump
to filler, clear of the machines and walls, every pump switch and hand valve within reach at 2 m or lower, sanitary, a
hand valve each side of every pump, a gauge on each discharge, dry-run protection, a low suction). `PIPE.commission`
is the water test: the line's fill and index cycle, then 5 s against the shut fill valve, recording every pressure, flow
and suction head. It passes when the checks pass, the pressure while filling is in the filler's range, nothing goes over
its rating, the pumps have NPSH to spare and a fill takes no longer than the line allows. `save.factory.pipes.product.test`
only counts while its `key` matches the draft and the filler's place (`PIPE.keyOf(draft) + '|' + ctx.key`).

Put it in service (`PIPE.install`) needs a passed test of the same draft; it copies the draft to `installed` and keeps the
filler inlet's place in `at`. When the filler moves (a new layout, or its fill head moved in the machine builder) the system
comes out of service until it passes its water test again. On the line `factory.js` `machines()` calls `PIPE.attach(M, f)`:
the filler's `line.product` is `PIPE.runtime(sys, ctx)`, and the filler step asks it every scan for the grams per second
into the bottle (`rt.fill(dt, valveOpen, fillerRunning)`); without one it fills from the maker's temporary tote at 1000 g/s.
The pump runs in Auto while the filler runs (Hand always, Off never), tanks drain and get a new batch when low, and a pump
problem (starved, cavitating, running dry) is said once through the filler's events. The HUD row "Product piping" comes
from `PIPE.row(f)`.

### Your compressed air (Part 3b)

`js/air.js` (`PLCF.AIR`, no DOM, runs in Node) is the compressed air: the catalog, the saved system, where everything
stands, the flow model, the compressor room (receiver and compressor controls), the checks, the air test, a suggested
system, and the runtime that gives each machine its air. `js/airplan.js` is the planner (`PLCF.airPlan.open()`, from the
product planner's Product | Air switch, or the compressor room panel's "Plan the compressed air"): the hall in world
metres with the four pads in the compressor room, the parts on each drop listed beside it with their heights, the P&ID
drawn from the same system, the air test with a receiver chart and a lowest-pressure-per-machine chart, and Put it in
service. `js/airhall.js` draws it in the hall (compressors by kind with an Auto/Off switch and run light on the panel,
the receiver with its gauge and drain, the dryer, the room piping out through the header stub, the aluminium header and
drops with hanger rods, ball valves, filter-regulators with live gauges, filters and instruments) and handles the presses
`av:HV-201` (open or shut a ball valve; the toast names the machines it feeds) and `cm:C-1` (Auto or Off).

A system, saved in `save.factory.pipes.air` as `{ draft, installed, at, test: { pass, at, key, sz } }`:

    { "v": 1,
      "pads": { "C-1": { "model": "scr7", "set": 7.5 }, "C-2": null,
                "R-1": { "model": "r500", "drain": "zero" }, "D-1": { "model": "ref30", "gp": 1, "coal": 1 } },
      "runs": [{ "id": "CA-201", "a": { "to": "room" }, "b": { "to": "casepacker" }, "size": "40", "pick": -1,
                 "parts": [{ "id": "PT-201", "kind": "pt", "s": 1.45 }, { "id": "HV-201", "kind": "ball", "d": 0.83, "open": 1 },
                           { "id": "FR-201", "kind": "fr", "d": 0.63, "set": 5.5 }] },
               { "id": "CA-202", "a": { "run": "CA-201", "s": 28.2 }, "b": { "to": "unscrambler" }, "size": "25", "pick": -1, "parts": [] }] }

- `pads`: `C-1` and `C-2` take compressors (`COMPS`: screws `scr7` 7.5 kW 20 L/s and `scr11` 11 kW 30 L/s on load/unload,
  `vsd15` 15 kW 12-42 L/s on a variable-speed drive, the oil-free scroll `scroll` 9 L/s and the shop piston `piston` 8 L/s at
  50% duty, both start/stop) with `set`, the pressure it unloads or stops at (5.5-9.5 bar; it loads again 1 bar lower);
  `R-1` a receiver (`r270` to `r2000` litres) with a `drain` (`manual`, `timer`, `zero` loss); `D-1` a dryer (`ref30`,
  `ref60` refrigerated, `des30` desiccant, or `null`) with the room's general-purpose (`gp`) and coalescing (`coal`) filters.
- `runs[]`: aluminium air pipe overhead at 3.4 m, `size` `20`, `25`, `40` or `63` mm, from end `a` to end `b`. An end is the
  header outlet `{ to: 'room' }` (where the stub comes out of the compressor room), a machine's air inlet `{ to: 'capper' }`
  (its type), an air-operated pump's air inlet `{ to: 'P-101' }`, or a tee on another run `{ run: 'CA-201', s: 28.2 }`.
  Tags are `CA-2xx`; the parts' tags are in the 200s too. `pick` chooses one of the plan routes, -1 for the first clear one.
- `parts[]`: `ball` (lockable ball valve, `open` 0 or 1), `fr` (filter-regulator, `set` bar), filters `coal`, `carbon`,
  `sterile`, a `lube` lubricator (it fails the checks in a food plant), and instruments `pi`, `pt`, `psl` (with its `set`),
  `drain` (drip leg), `ft` (thermal mass flow meter). A part has `s`, metres along the run from its `a` end, or `d`, metres
  back from its `b` end: `AIR.anchor(sys, ctx)` (called by `AIR.setDraft`) saves the parts on the drop down to a machine
  with `d`, so a machine that moves keeps its valve and regulator at the same height.
- `AIR.normSys` cleans a saved system the same way every time; `AIR.normSave` cleans the whole slot.

The flow model: a pipe loses dp = 450 q^1.85 L / (d^5 p1) bar (Atlas Copco: q in L/s of free air, L the length with every
bend and tee as an equivalent length, d the inside diameter in mm, p1 bar absolute); a valve or filter loses K q^2. Each
pattern of machines drawing air is solved once with the global gradient method (loops are fine) and cached. The room: the
receiver's pressure follows dp/dt = (made - used) x 1.013 / V (V the receiver, the compressors and dryer, your pipes and the
stub); a load/unload screw unloads at its setting, runs on unloaded for 6 minutes and then stops; a start/stop machine
starts at its cut-in; the VSD holds 0.3 bar under its setting between 12 and 42 L/s; the piston's thermal trips after
2 minutes of running over its duty. Each filter-regulator holds its setting while at least half a bar more comes in. The
machines' air comes from their own outputs (`AIR.USE`: the unscrambler's jets, the rinser's air knife, the fill valve
actuator, the capper's chuck, the labeler's reject pusher, the case packer's vacuum gripper and gate, and a bleed while
each runs) and the leaks (`AIR.LEAK`, a little at every joint).

`AIR.checks(sys, ctx)` are the live checks in the planner: a compressor, a receiver, a dryer, a coalescing filter after it
for oil-injected compressors, every pipe joined at both ends and fed from the header outlet, a drop to every machine that
uses air, a filter-regulator on each machine's drop with a ball valve ahead of it, every valve and regulator within reach at
2 m or lower, oil-free and sterile air at the rinser, no lubricators, clear of the walls with room between the parts.
`AIR.commission` is the air test: a leak-down with the line stopped, 5 minutes of the makers' air demand at the job's rate
through every pipe (the pressure at each machine), then 25 more minutes of the room alone (how the compressors cycle). It
passes when the checks pass, the leaks are 10% or less of what the compressors make, every machine keeps 5.0 bar or more,
the header loses 0.1 bar or less on average, the compressors make the average plus 25%, nothing short-cycles or overheats,
and the dryer is rated for all the compressors can push. `save.factory.pipes.air.test` counts only while its `key` matches
the draft and the machines' places (`AIR.keyOf(draft) + '|' + ctx.key`).

Put it in service (`AIR.install`) needs a passed test of the same draft; it copies the draft to `installed` and keeps the
machines' places in `at`: a machine that moves takes the system out of service until it passes its air test again. On the
line `factory.js` `machines()` calls `AIR.attach(M, f)`: `line.air` is `AIR.runtime(sys, ctx)`, stepped once a scan from
the line's move. Each station asks `line.air.bar(idx)` for its pressure (`hasAir()` is 3 bar or more): the rinser's AIR_OK
is on above 4 bar, the capper's chuck slips below 4.5 (loose caps), the case packer's vacuum is weak below 4, the
unscrambler slows below 5. A shut valve on a drop, or the whole plant short of air, is said once. Without a system in
service a rented compressor outside feeds every machine at 6 bar. The HUD row "Compressed air" comes from `AIR.row(f)`.

### The heat exchanger and the floor sump (Part 3c)

**The heat exchanger.** Carbonated drink keeps its fizz only cold, so the product system needs a plate heat exchanger
between the pump and the filler. In `js/piping.js` it is equipment of kind `hx` (`PIPE.HX`: the gasketed plate exchangers
`phe15`, `phe25`, `phe41`, more plates for more cooling and less pressure drop, and the brazed `bphe30`, which fails the
sanitary check), tag `E-1xx`, with two ports: `in` (the drink inlet, top) and `out` (the drink outlet, on a 42 cm spool
at the bottom so the pipe rising from it clears the top one). Ice water at 1 C comes from the plant's ice-water mains (2.8
bar supply, 0.8 bar return) through its control valve `TV-1xx` (equal-percentage, Kv 6.3, rangeability 30), set by hand
in `eq.set.tv` (0-1, 0.7 by default) until Part 5's PID; in the hall `press('factory', 'tv:E-101')` opens it 10% more
(from fully open it goes to shut). A run can be insulated (`run.ins: 1`), and `tt` is a temperature transmitter part.

    { "id": "E-101", "kind": "hx", "model": "phe25", "x": 16.5, "z": 3, "rot": 1, "set": { "tv": 0.7 } }

The heat model: the drink leaves the tank at 18 C and the hall is 24 C. The exchanger is counterflow (epsilon-NTU) on
the drink's average flow over 15 s, and its outlet follows with a 20 s lag. The pipe from the exchanger to the filler is one
mixed volume that warms toward the hall (time constant 3300 s x D / 34.8 mm bare, 8 times slower insulated). At the
filler, drink over 6 C foams: a share clamp((T - 6) x 0.035, 0, 0.4) of the flow foams over instead of going into the
bottle, and when the valve shuts a share clamp((T - 9) x 0.008, 0, 0.07) gushes back out; the camera pushes the low
bottles off, and the foam goes down the drain. The check `cool` wants an exchanger on the drink's way from a tank to the
filler (a teed-off dead end cools nothing; on the pump's suction it pulls a vacuum), and the water test wants the drink at
the filler 6 C or colder while filling and after a stop, with the drink side 0.1 bar or more above the ice water (so a
leaking plate lets drink out, never water in). Runtime: `rt.drinkT()`, `rt.foam()`, `rt.gush()`, `rt.tv(id)`,
`rt.tvStep(id)`, `rt.read('TT-101')` and `rt.read('E-101')`.

**The floor sump.** `js/sump.js` (`PLCF.SUMP`, no DOM, runs in Node) is the floor drain: a grated trench (200 mm wide,
10 cm deep where it starts, falling 1%) from under the filler's fill head to a pit in the floor, two submersible drain
pumps on guide rails in it, a check valve and an isolation valve on each riser, a tee, and a PVC discharge up to 3.1 m and
along to SC-1, the building drain through the back wall (x 12). A packaged duplex panel CP-301 on a post by the pit runs
them on four floats. `js/sumpplan.js` is the planner (`PLCF.sumpPlan.open()`, from the Product | Air | Sump switch or the
job panel's "Drain the floor"): the plan (tap the floor to put the pit there, drag it, another route for the trench and the
discharge), a Section through the pit (drag the floats), cards for each choice, the checks, the sump test with a level
chart and a starts chart, and Put it in service. `js/sumphall.js` draws it in the hall and handles the presses `sh:P-301`
and `sh:P-302` (Hand-Off-Auto: Auto, Off, Hand), `sh:silence` (the alarm horn) and `sh:hose` (the washdown hose by the filler).

A sump, saved in `save.factory.pipes.sump` as `{ draft, installed, at, test: { pass, at, key, sz } }`:

    { "v": 1, "pit": { "model": "sp12", "x": 15.5, "z": 3 }, "pump": "sd15", "check": "ball", "iso": "gate",
      "valves": "top", "rails": 1, "floats": { "off": 0.4, "lead": 0.8, "lag": 0.95, "alarm": 1.1 }, "size": "2",
      "pick": -1, "tpick": -1 }

- `pit`: `sp10` (1.0 m across, 1.5 m deep), `sp12` (1.2 x 1.8), `sp15` (1.5 x 2.1), at `x`, `z` on a 0.5 m grid (null until placed).
- `pump` (both pumps are the same model, tags P-301 and P-302): the vortex drain pumps `sd07` (0.75 kW), `sd15` (1.5 kW) and
  `sd30` (3 kW), each with its curve H = H0 - b q^2, the solids it passes, the water it needs over its motor (`cover`) and
  its starts an hour; and `sub4`, a well pump with a fine intake screen (it fails the solids check).
- `check`: `ball` or `swing` (both fine), `wafer` (rags hang on its spring) or `none`; `iso`: `gate`, `ball` or `none`;
  `valves`: `top` (above the hatch) or `pit` (down in it: a confined space); `rails`: 1 or 0.
- `floats`: OFF, LEAD, LAG and ALARM in metres above the pit floor (5 cm steps). The lead pump starts at LEAD and runs to
  OFF; the lag pump joins at LAG and stays on to OFF; the alternator swaps the lead pump every cycle; the beacon and horn
  go with ALARM.
- `size`: the discharge, PVC `1.5`, `2`, `3` or `4` in. `pick` and `tpick` choose a route for the discharge and the
  trench (-1: the first clear one). `SUMP.normSys` cleans a saved sump the same way every time.

The water: each riser and the discharge lose head by Darcy-Weisbach (Swamee-Jain), and the flows balance at the tee by
bisection on its head (a standing pump with no check valve lets water back down through it, so the running one mostly
pumps round). The pit's level follows what comes in less what is pumped out over its area; below 12 cm the pumps suck air;
a pump running with its motor out of the water trips on its thermal switch after a minute and resets when it cools. With no
check valves the water in the risers and the discharge runs back into the pit at every stop. `SUMP.checks(sys, ctx)`: the
pit in the floor clear of the machines, conveyors, walls and the product system; the trench clear of machine frames (it may
cross aisles, conveyors and pipes); the floats in order, 10 cm apart, OFF keeping the motors covered, ALARM 5 cm or more
below where the trench comes in (the further the pit, the deeper the trench comes in); check and isolation valves that suit
drain water; valves above the hatch and guide rails (nobody climbs into the pit); a pump that passes 35 mm solids; the panel
within reach; the discharge clear of the compressor room. `SUMP.commission` is the sump test, an hour in 1 s steps: drips
(0.05 L/s) all along, the sanitation crew's four hoses (3 L/s) from minute 10 to 30, and a 2,000 L bad batch dumped (5 L/s)
from minute 40 to 47. It passes when the checks pass, one pump moves the water up the discharge at 0.6 to 2.4 m/s (2 to 8
ft/s), one pump keeps up with the washdown on its own (the LAG float never lifts before the dump), the trench doesn't back up
during the dump, and no pump starts more than its motor allows, in the hour or at worst (water in at half a pump's flow, a
cycle every 4V/Q, shared by the alternator). The test's `key` is `SUMP.keyOf(draft) + '|' + ctx.key`, where `ctx.key` is
where the trench starts: other machines can move without a new test (the checks still catch a clash).

Put it in service (`SUMP.install`) needs a passed test of the same draft. On the line `factory.js` `machines()` calls
`SUMP.attach(M, f)`: `line.sump` is `SUMP.runtime(sys, ctx)`, stepped from the line's move every 0.1 s. It takes what the
filler spills or foams over (`line.toDrain`, litres), what a relief line dumps down a floor drain (`line.product.toDrain`),
the drips and the washdown hose (0.75 L/s while on). The alarm, a trench backing up and a tripped pump are said once through
the filler's events. `rt.read('SP-301')` gives the level, alarm and floats, `rt.read('P-301')` a pump's state. Until a sump is
in service a contractor's temporary pump keeps the pit down. The product system treats a pit in service as in its way. The
HUD row "Floor sump" comes from `SUMP.row(f)`.

### Your control panels (Part 4a)

Each bottling machine's control panel can be your own (`js/panel.js`, DOM-free, `PLCF.PANEL`; the planner is
`js/panelplan.js`, `PLCF.panelPlan`, opened by "Wire the machines" on the job panel). The I/O list stays the machine
maker's (`BOTTLE.ioFor`, or `MK.ioFor` of your installed build), so the maker's program runs unchanged: your own I/O list
comes with Part 5. The panel shop has wired each X1 terminal to its card point (numbered as on the prints: inputs in
point order from X1-1, then the outputs; an HMI bit keeps its number as a spare terminal).

A panel, saved per machine type in `save.factory.panels[type] = { draft, installed, at, test }`:

```json
{ "v": 1, "type": "filler", "psu": "p50", "f2": 2, "f3": 4, "ai": { "0": "mA" },
  "dev": { "PE_FILL": "pnp", "START_PB": "no", "STOP_PB": "nc" },
  "w": { "PE_FILL:p": "24", "PE_FILL:n": "0", "PE_FILL:o": "X3", "CONV:a": "X7", "CONV:b": "0", "WEIGHT:+": "24", "WEIGHT:-": "AI0" } }
```

- `psu`: PS1, one of `p06` `p13` `p25` `p50` `p100` (0.63 to 10 A); `f2`, `f3`: the fuses in amps (0.5, 1, 2, 4, 6, 10);
  null until fitted (an empty fuse holder is an open circuit).
- `dev`: a 3-wire sensor's output (`pnp` or `npn`; a new one is PNP) and a pushbutton's contact block (`no` or `nc`; a new
  one is NO). `ai`: an IF8 channel's set-up, `mA` (4-20 mA) or `V` (0-10 V).
- `w`: where each field wire is landed, by `TAG:wire`. Wires: a 3-wire sensor `p` (brown), `n` (blue), `o` (black); a
  contact `p` (+24 V side) and `o` (to the input); a coil or light `a` (A1, from the output) and `b` (A2, to 0 V); the
  transmitter `+` and `-`. Terminals: `24` (the +24 V row, wire 200 after F2), `0` (the 0 V row), `X1`..`Xn`, `AI0`..`AI7`.
  A wire not in `w` is not landed.
- `PANEL.normSys(p, type)` cleans one up (unknown parts, tags, wires and terminals dropped, keys sorted), `keyOf` is its
  key, `suggest(f, type)` the machine maker's drawing, `empty(type)` nothing fitted.

The circuit (`PANEL.net(m)` for a machine with `m.panel`; `wiring.js` `net`, `inputs` and `outputs` hand over to it) has
the same node and part ids as `wiring.js`'s, with each field cable ending wherever you landed it (or on a loose end
`L:k~`). Each scan it is cut at the buses (wire 200, the output card's VDC, 0 V, the input card's COM), each piece solved on
its own with the buses held, and the answer remembered by its switch states. A pushbutton's contact block flips its
contact (`inv`), an NPN sensor switches its black wire to 0 V, an LED segment passes no current backwards, a sensor needs
10 V across brown and blue, a coil pulls in at 16 V either way round. A point whose job has no device on your build
passes its signal straight through, as the maker's panel does. PS1 limits its current: above its rating its voltage falls
to rating x the load's resistance (`m._pst.V`, which `wiring.psuV` reports). A fuse blows above 1.5 x its rating for
0.3 s or 1.1 x for 10 s (`m.elec.f2`/`f3`, as for any blown fuse). `PANEL.ai(m, mA)` is what the IF8 reads: a
transmitter needs + on the +24 V row and − on a current input; on a 0-10 V channel it reads 10.5. `faults.elecAI` routes
the line's analog through it.

The test (`PANEL.commission(f, type, sys)`): the checks (PS1 at least 1.25 x everything on at once, the controller,
cards and HMI being 0.8 A; each fuse at least 1.25 x its load and no bigger than its wire, 4 A for F2's 22 AWG cordsets
and 7 A for F3's 18 AWG wiring; every wire landed; one wire per X1 or AI terminal), the I/O checkout (switch on; each
input operated on its own and each output forced on its own, with what the PLC saw and why, against the maker's drawing),
then `MK.benchRun` with `{ panel }` for each bottle size. Its key is `keyOf(sys)` plus `ioKey(f, type)`, the machine's
devices and their wires. Put it in service (`PANEL.install`) needs a passed test; `at` keeps the machine it was tested
on. `factory.js` `machines()` calls `PANEL.attach(M, f)` after the builds: a machine gets `m.panel` while `at` matches
its machine (a rebuilt machine with other devices puts it out of service). The prints draw your PS1, F2 and F3. The HUD
row "Machine panels" comes from `PANEL.row(f)`; the machine readout says whose panel it has.

### Faster heads (Part 4b)

The filler and the capper come in head models (`MK.MODELS[type]`, the first is the stand-in's): fillers `v1` (1 valve),
`v2` and `v4` (inline net-weight fillers, 2 or 4 valves), cappers `c1` and `c2` (inline twin-chuck). A build saves its
model as `head.m` (left out for the stand-in's head, so older saves are unchanged); `MK.headOf(b)` gives the model,
`MK.jobsOf(b)` its jobs. An inline head's `head.x` is valve (chuck) 1, the one nearest the outfeed; valve k is at
`MK.valveAt(x, k)` = x − (k − 1) × 0.21 m, and the exit pin, part of the head, is at `MK.pinAt(x)` = x + 0.05.

An inline head keeps its belt running. Its placed devices: `IN_GATE` (a gate, O:0/2) holds the next bottle once n are
counted in by `PE_COUNT` (I:0/2); `ZONE_FULL` sits over valve n; `PE_OUT` (I:0/6) counts them out 6 to 21 cm past the
exit pin `OUT_GATE` (O:0/3). The maker's program (`BOTTLE.inlineProgram(type, n)`, or `program(type, { n })`) counts n in
(CTU C5:0, gate shut at DN), waits 0.3 s with the zone full (T4:0), fills each valve to its own weight (filler: FILLk,
WEIGHTk on I:1.(k − 1), FULLk on B3:0/k) or caps each until TORQUE_OKk or 2 s (capper: CHUCKk, CAPPEDk), then latches
RELEASE (B3:0/5): the exit pin drops and the gate opens together, and n are counted out (CTU C5:1) before the pin comes
back up. The extra points are spare points on the same three cards (`BOTTLE.headOut(k)`: valve 1 on O:0/1, valve k > 1 on
O:0/(6 + k); `torqueIn(k)`: chuck 1 on I:0/4, chuck 2 on I:0/8; weights on IF8 Ch00-03). A station drives all 16 points
of its OB16 (`Station.out`). A pin that comes up under a bottle knocks it over (`stats.dropped`, and a failed bench line).

`L.product.fill(dt, nOpen, running)` takes the number of fill valves open and returns the g/s through all of them; the
piping solves n valves in parallel (resistance R/n²). `PIPE.ctxOf(f).valves` is the installed filler's valve count; the
water test opens them all, and the test key gets `,v2`/`,v4`, so a new filler needs a new water test. `PIPE.suggest`
sizes the system for the valves (`SUGGEST`: 1 valve SC-15, 1½ in, PHE-25 at 70%; 2 valves PHE-41 at 85%; 4 valves SC-40,
2 in, PHE-61 at 80%). Panels keep the tags of every model of their type (`tagsOf`).

The line with both fast heads makes about 65 bottles a minute (970 a shift), where the case packer sets the pace; a
fast filler alone about 590 a shift, a twin capper alone 480 (1 L) / 640 (500 mL), the stand-ins 380 / 470.
`FACTORY.lineTop(f)` and `TOPS` give these for the layout note; the line's OEE pace (`line.opts.ideal`) is the job's
target when that is faster than one case every 11 s. The case packer's "zone full and settled" timer only runs while
its belt runs (a bottle stopped on the eye with the belt is not a full zone).

### Your 480 V side (Part 4c)

The whole factory's power is one system (`js/pwr.js`, DOM-free, `PLCF.PWR`; the planner is `js/pwrplan.js`,
`PLCF.pwrPlan`, opened by "Power it" on the job panel), saved in `save.factory.power = { draft, installed, at, test }`.
What needs power comes from `PWR.ctxOf(f)`: each machine's conveyor motor M1 (0.25 kW, FLA 0.8 A; the palletizer also has M2,
0.55 kW, FLA 1.5 A, NEC table 1.6 A) on its machine panel with a 250 VA control transformer; with your product piping in
service, each pump's motor on its own starter (sized from the NEC table, FLA 90% of it, a 120 V AC coil off its own
transformer); with your air and sump in service, the packaged machines (C-1, C-2, D-1, CP-301), which have a nameplate
MCA and MOP and need only a feeder. Each user's cable runs from MSB-1 up to the tray, along it and down: the floor
distance plus 9 m. `ctx.key` (users, lengths, nameplates, motors) is what a test and the system in service hold to.

```json
{ "v": 1,
  "br": { "filler:M1": { "prot": "tdf", "a": 1.25, "st": "dol", "k": "C09", "coil": "dc24", "ol": "E1B", "dial": 0.8, "leads": "123" },
          "capper:M1": { "prot": "mpcb", "r": "C10", "dial": 0.8, "st": "dol", "k": "C09", "coil": "dc24", "leads": "213" },
          "blabeler:M1": { "prot": "tdf", "a": 3, "st": "vfd", "vfd": "D1P4", "leads": "123",
                          "p": { "31": 460, "32": 60, "33": 0.8, "34": 0.8, "36": 1725, "41": 2, "42": 2, "46": 2, "47": 2, "kf": 60 } } },
  "fd": { "mach:filler": { "sp": 3, "a": 15, "awg": "14" }, "pkg:C-1": { "sp": 9, "a": 20, "awg": "12" } } }
```

- `br`, by motor id (`type:M1`, `type:M2`, `pump:P-101`): `prot` is the short-circuit protection, `tdf` (class CC
  time-delay fuses, NEC 430.52 up to 175% of the table current), `fast` (class CC fast-acting, 300%), `mcbC`/`mcbD`
  (1489-M breaker, C or D curve, 250%), or `mpcb` (140MT, its range `r` B40..D16 and its `dial`, no fuses or overload
  relay). `a` is the fuse or breaker size from its list. `st` is `dol` (contactor `k` C09..C23, its `coil` `dc24` or
  `ac120`, overload relay `ol` 193-E1A..E1D and its `dial` in amps) or `vfd` (PowerFlex 525 `vfd` D1P4..D010 with its
  parameters `p`: P031-P047 and `kf`, the keypad frequency; a new drive comes with its own rating in P033/P034 and 1 in
  P046/P047). `leads` is the order the motor's T1 T2 T3 land on the overload or the drive (`123` .. `321`).
- `fd`, by user id (`mach:type`, `pump:P-101`, `pkg:C-1` ...): `sp` the feeder space F1..F12 in MSB-1, `a` the molded-case
  breaker (15..100 A), `awg` the THHN copper cable (14..1 AWG, NEC 310.16 at 75 °C).
- `PWR.normSys` cleans one up, `keyOf` is its key, `empty()` nothing, `suggest(f)` the Apprentice's "Size it for me"
  (time-delay fuses at 150%, overloads at the FLA, each feeder breaker up to its maximum and a cable that carries the
  breaker with 2% drop at most, all leads `123`), `makers(f, sys)` the machine makers' drawings (fast fuses at 225% of
  the FLA, C09 with a 24 V DC coil, the overload at the FLA; pumps and feeders left as they were).

The checks (`PWR.checks(f, sys)`, per motor `branchCheck(m, b)`): the protection within its NEC 430.52 limit (the next
standard size up allowed); for a drive, the input fuses the manual lists (125% of its input current up to its maximum;
not a breaker, not a 140MT); the contactor's AC-3 rating over the FLA; the overload's or the 140MT's range around the
FLA and its dial from 95% of the nameplate FLA up to 125% (service factor 1.15) or 115% (1.0) of it (NEC 430.32); the
drive's output over the FLA and its nameplate in P031-P036. Per feeder: one user per space; the breaker no bigger than
the nameplate's MOP, or for a panel than the largest branch device plus everything else (NEC 430.62; 15 A is the
smallest made); the cable at least the MCA, or 125% of the largest motor's table current plus the rest (430.24); 3%
voltage drop at most at full load; the fault current at its end (277 V over the source impedance that gives 20 kA at
MSB-1 plus the cable) under the user's SCCR (a panel 65 kA with class CC fuses, 10 kA with 1489-M breakers; a packaged
machine 5 kA).

The test (`PWR.commission(f, sys)`): the checks, then each feeder closes on its largest start (the start's first peak,
1.4 x, under 10 x the breaker), then each motor is bumped, started, run and jammed on paper:
- the bump (`PWR.bump(m, b)`): a 24 V DC coil on a pump's 120 V AC starter burns out, a 120 V AC coil on a PLC output
  chatters; a drive needs P046 = 2 (the PLC's run on its terminal block) and P047 = 2 with 60 Hz on the keypad. Which way
  the motor turns is `m.sense` (fixed per motor id) times the leads' order: a swap of two leads reverses it, moving all
  three round does not. With the leads in order, the unscrambler's, the labeler's and both palletizer motors run
  backwards.
- the start: across the line, 6 x FLA for the motor's start time (0.3 s a conveyor, 0.4 s the pallet conveyor, 1.5 s a
  centrifugal pump, 0.8 s a positive-displacement one) against the device's melt or trip time, t = K / (r² − 1) at r x
  its rating (time-delay K 240, fast K 6, breakers K 60), a breaker's instant trip against the first peak (C 7.5 x,
  D 15 x, 140MT 13 x the top of its range); on a drive, Accel and Decel Time 0.5 to 5 s.
- the run: 10 minutes at 75% of the FLA (85% a pump) against the protection and the dial (the overload's heat as
  `power.js`); on a drive against P033.
- the jam: class 10 trips in 10 x (6 / r)² s at r x its dial; the motor stands 20 s locked.

`res.motors[id] = { lines, bump }`, `res.feeders[id]`, `res.lines` (Checks; Bumped every motor; Start and run; Feeders).
Its key is `keyOf(sys)` plus `ctx.key`. Put it in service (`PWR.install`) needs a passed test; `at` is the `ctx.key` it was
tested with, so a moved machine, a new pump or compressor puts it out of service (`PWR.inService`).

In service, `factory.js` `machines()` calls `PWR.attach(M, f)` after the panels: each line machine gets
`m.mcc[load] = { fla, flc, prot, fuseA, k, coil, ol, dial, drive, leads, p, range }` and `m.mccFeed = { sp, a, awg, len }`.
`power.js` `branches()` takes the FLA, the fuse or breaker (`cb` `CBn`/`MPn` for breakers), the dial and the range from
it; a motor on a drive is a `drive` branch, and its PLC output's description becomes "... run, 2-wire (to VFDn terminal
02)", so the field wiring lands it on the drive (`wiring.js` `classifyOut`, kind `drv`). The prints and the cabinet draw
your parts, and sheet 1 says which MSB-1 feeder the panel comes from. `FACTORY.feeders(job)` lists your feeders on MSB-1
(`PWR.feedersOf`), and its meter adds up `PWR.liveLoad(M, f, LINE)` (the line's motors as `power.js` runs them, the
transformers, the product and sump pumps while they run, the compressors as the air runs them, the dryer). The HUD row "480 V power" comes from `PWR.row(f)`. Until yours is in service, the machines run on the
makers' branch circuits and the contractor's temporary feeds, as before.

### Your safety circuits (Part 4d)

Each machine of your line has its own safety circuit (the engine is `js/safety.js`, as in step 5 part 3; your parts and
wiring come from `js/safe.js`, DOM-free, `PLCF.SAFE`; the planner is `js/safeplan.js`, `PLCF.safePlan`, opened by "Make it
safe" on the job panel), saved per machine type in `save.factory.safety[type] = { draft, installed, at, test }`.

The capper, the case packer and the palletizer of your factory have a hinged guard door with an interlock switch GS1
(`m.sfGuard`, set by `SAFE.attach`; the door is `m.sim.guard`, `m.sim.toggleGuard()` from E / Use on the door in the hall,
the 3D door in `scene.js`). The machine makers' risk assessments (`SAFE.hazards(type)`, given, not the player's to do) ask
for PL d (ISO 13849-1) on the E-stop of all seven and on the guard door of those three; the other four have bolted covers.
The makers' circuits: a GSR DI with ES1 on input 1 and a 440K GS1 on input 2 on the three, a GSR SI with ES1 on the others.
The bottling plant level is unchanged.

```json
{ "v": 1, "relay": "di", "es": "dual", "kst": "100S", "gst": "440N",
  "es2": "S21", "in2a": "S32", "in2b": "S42", "mirror": "yes", "ks": "14/24", "aux": "Y32", "logic": "AND", "reset": "MM" }
```

- The parts: `relay` `si` (440R-S12R2, one dual-channel input) or `di` (440R-D22R2, two); `es` `dual` (two NC blocks) or
  `single` (one, with S12 jumpered to S22 at SR1); `gst` (guarded machines only) `440K` (coded tongue, two NC, positive
  opening), `440N` (SensaGuard, RFID-coded, two self-testing OSSDs on a 4-wire cable) or `802T` (a limit switch with a
  roller lever: not an interlock device, ISO 14119); `kst` `100S` (safety contactors whose NC auxiliary is a mirror
  contact, IEC 60947-4-1 Annex F) or `100C` (a standard contactor with a clip-on NC block that follows the coil).
- The wiring rows (`SAFE.ROWS`, shown by `rowsFor(sys, type)`): `es2` what feeds ES1's channel 2 (`S21`, or `S11` like
  channel 1); `in2a`/`in2b` where GS1's channels (or OSSD1/OSSD2) land (`S32`/`S42`, the E-stop's `S12`/`S22`, or the
  test outputs `S11`/`S21`); `mirror` the KS mirror contacts in series with RESET into S34 (`yes`/`no`); `ks` what feeds
  the KS coils (`14/24` or `Y32`, a 50 mA signal output); `aux` where the PLC's I:0/15 SAFETY_OK comes from (`Y32` or
  `S12`); `logic` (GSR DI) `AND`/`OR`; `reset` `MM` (monitored manual) or `AM`. `null` = not chosen yet.
- `SAFE.normSys(s, type)` cleans one up, `keyOf` is its key, `empty(type)` nothing chosen, `makers(type)` the maker's
  drawing, `missing`/`complete`, `cfgOf(sys, type)` the settings `safety.js` runs (`m.sfCfg`, `DEF.gsr`'s keys plus
  `relay`, `es`, `es2`, `kst`, `gst`).

The checks (`SAFE.checks(type, sys)`): everything chosen and landed; a relay with an input for each device (a GSR SI on
a guarded machine, or a GSR DI with nothing on input 2, fails); ES1 on two channels; GS1 a coded interlock; contactors
with mirror contacts; and the performance level it reaches (`SAFE.pl`: PL e, Category 4, when every channel starts at
its own pulse test output, the guard is on its own input and both contactors are checked by their mirror contacts;
otherwise PL c at best, with the reasons) against the PL d asked for.

The test (`SAFE.commission(f, type, sys)`) runs `safety.validatePlan(type, cfg, guarded)` on a bench copy (`m.bench`,
cold start; `m.benchOff` switches its 24 V off): off at power-up; a short RESET pulls in KS1/KS2 and SAFETY_OK; ES1 drops
them at once, pulling it out does not restart it and SAFETY_OK stays off until RESET; the guard drops them the same way;
a held RESET is refused; ES1's channel 1 shorted (a crushed cable, `es:short1`): ES1 must still stop it and RESET is
refused until it is fixed; a short between ES1's channels (`es:cross`): SR1 locks out (`m.sf.xf`, "SR1 FAULT", cleared by
switching it off and on), which it can only see with each channel on its own test output; KS1 welded: RESET refused. 15
steps on a machine with only an E-stop, 19 with a guard. `res.lines` (Checks; the bench), `res.bench` (each step),
`res.pass`. Its key is `keyOf(sys)` plus `atKey(type)`. Put it in service (`SAFE.install`) needs a passed test.

In service, `factory.js` `machines()` calls `SAFE.attach(M, f)` after the 480 V side: each machine gets `m.sfCfg` (yours,
or null for the maker's) and `m.sfMine`. `safety.js` `layout(m)` then follows your relay and guard switch, `step` your
wiring (`put(T, c.in2a, ...)`, `c.es`, `c.es2`, `c.kst` through `ksMirror`), `net(m)` your wiring for the meter (a
SensaGuard's nodes are `sf:GS1.24`, `sf:GS1.0V`, `sf:GS1.OS1`, `sf:GS1.OS2`), and the prints' sheet 4 and the panel's Safety
tab draw it (`prints.js` draws `cfgOf(m)` only when `m.sfMine` or `m.sfDraft` is set: every other print shows the maker's
design, which the step 5 setup jobs compare the as-found settings against). The breakdowns are the same four; on a
SensaGuard `gs:bypass` is a spare actuator taped to the sensor face. The HUD row "Safety circuits" comes from `SAFE.row(f)`.

### Your Ethernet network (Part 4e)

One EtherNet/IP network for your factory (the engine is `js/net.js`, DOM-free, `PLCF.NET`; the planner is `js/netplan.js`,
`PLCF.netPlan`, overlay `#nwln`, opened by "Network it" (`#fc-net`) on the job panel; NC-1 in the hall is `js/nethall.js`),
saved in `save.factory.net = { draft, installed, at, test }`. What is on it comes from what is built and in service
(`NET.ctxOf(f)`): each of your 7 machines' controller (CompactLogix 5380 5069-L320ER, two Ethernet ports A1 and A2) and HMI
(PanelView Plus 7, 7 in), the central HMI at the desk (15 in), your 4c drives (PowerFlex 525, `VFD1`/`VFD2` in the order
`pwr.js` numbers them), VB1 on the filler (an 8-station valve bank with an EtherNet/IP node: the filler's solenoid valves
move onto its stations, `NET.vbPoints(n)` for an n-valve filler) and RIO1 on the palletizer (ArmorBlock 1732E-IB16M12DR:
PE_PICK, PAL_PRESENT and JAM_OK plug into its sockets 0-2, `NET.RIO_POINTS`), and the line switch in NC-1 by the desk.
`ctx.key` lists the machines, their A1 cable lengths (floor distance to NC-1 + 6 m), drives, VB1 and RIO1: a change there
takes the network out of service until it is tested again. The bottling plant level and step 5 are unchanged.

```json
{ "v": 1,
  "line": { "sw": "bms10", "hmi": { "how": "static", "ip": "10.10.20.10", "to": { "filler": "10.10.20.13" } } },
  "m": { "filler": { "mode": "dual", "a1": "10.10.20.13", "a2": "192.168.1.1", "sw": "us8",
                     "hmi": { "how": "static", "ip": "192.168.1.10", "to": "192.168.1.1" },
                     "dev": { "VFD1": { "how": "param", "ip": "192.168.1.21", "tree": "192.168.1.21" },
                              "VB1": { "how": "sw", "sw": "031", "ip": "", "tree": "192.168.1.31", "mf": true, "fs": "clear" } } } } }
```

- `line.sw` and each machine's `sw`: `none`, `us5`/`us8`/`us16` (Stratix 2000 1783-US5T/US8T/US16T, unmanaged) or `bms10`
  (Stratix 5700 1783-BMS10CGL, managed), `NET.SWITCHES`. The line switch needs a port for each controller, the central
  HMI and your laptop; a machine switch one for A2 and each device, plus one for your laptop while anything on it gets
  its address by BOOTP/DHCP. `none` on a machine: one cable from A2 straight to its HMI (only when that is all there is).
- `mode`: `dual` (Dual-IP: A1 on the line network, A2 on its own machine network, no routing between them, the two must
  not overlap) or `linear` (one address on both ports, which pass traffic: the machine's devices join the line network).
- `how` (`NET.HOWS`): HMIs `static` or `dhcp` (as shipped); drives `param` (C128 [EN Addr Sel] 1 Parameters, the address
  in C129-C132) or `bootp` (C128 2, as shipped); VB1 and RIO1 `sw` (rotary switches 001-254 give 192.168.1.xxx), `dhcp`
  (switches at 000 / 999 as shipped) or `dhcpOff` (DHCP from your tool, then Disable BOOTP/DHCP). `ip` is the address
  you type (or give from your tool); `tree` the address in the module's properties in the controller's I/O tree; `to` an
  HMI's shortcut to its controller (the central HMI's one per machine, to each A1).
- `mf` (VB1, RIO1): "Major fault on controller if connection fails while in Run mode". `fs` (VB1): `clear` (every valve
  shuts when the connection is lost) or `hold` (they stay as they were). Drives are status only in 4e: their start stays
  on terminal 02, and a lost drive connection just makes its status stale. Part 5d runs them over the network (P046 5,
  P047 15): see "The drives run over EtherNet/IP (Part 5d)".
- `NET.normSys(s)` cleans one up, `keyOf` is its key, `empty()` nothing chosen, `full(sys, ctx)` an entry for every
  device there is now, `makers(f, sys)` the machine makers' networks ("Start from the machine makers' setup": Dual-IP,
  192.168.1.1 on A2 through a US8T, the HMI at .10, drives at .21/.22 on their parameters, VB1 and RIO1 on switches 031 and
  041 with `mf` set; A1 and the line network are left to you), `suggest(f)` the Apprentice's "Set it up for me" (the
  makers' machine networks, a BMS10CGL in NC-1, the central HMI at 10.10.20.10, the controllers at 10.10.20.11-17).

The checks (`NET.checks(f, sys)`): a switch with enough ports on each network; every address valid (`NET.ipWhy`: four
numbers 0-255, not ending in .0 or .255, not starting 0, 127 or 224 and up) and on its own network (/24); A1 and A2 on different networks
in Dual-IP; no address on two devices of one network; each module's I/O tree address the device's own; each HMI's
shortcut its controller's address. `parts` name what each check is about for the planner (`lsw`, `chmi`, `mode`, `a1`,
`a2`, `sw`, a device id, `id:tree`, `hmi:to`, `dup`).

The test (`NET.commission(f, sys, { cache })`) cables it up (`graph`: a port per device, a cable per port into its switch
while it has a free port) and runs it: (1) Power up with your laptop and its BOOTP/DHCP tool on every network with a free
switch port (`powerUp`: devices come up in boot order, controllers 30 s, HMIs 90 s, drives 8 s, VB1 and RIO1 4 s; the
first one up keeps an address and a duplicate stays off the network; BOOTP/DHCP only gets an answer from your tool);
(2) Connections (`connect`: each I/O tree module Running, or 16#0204 Connection request timed out when nobody answers,
16#0114 when the device at that address is another kind, each HMI connected or "Communication error", each tile on the
central HMI or "No comms"); (3) Pull each cable with the line running (`pulls`: what each machine loses; VB1 with `mf` and
`clear` shuts every valve and faults the controller, RIO1 with `mf` faults it before it acts on frozen eyes; any other
setting runs the maker's filler or palletizer on a bench with the cable out, `MK.benchRun(..., { tap })`, and says what
happened: a filler waiting with FILL on for a weight that never comes, a valve held open, or a case put down on the floor
where the pallet ran out); (4) Power everything off and on
with your laptop gone home: what got its address only from your tool comes back with none, and a module with `mf` that
doesn't connect faults the controller on power-up (Type 03 Code 23). `res.lines` (Checks and the four steps), `res.steps`
(each step's rows), `res.tree` (what each I/O tree shows), `res.pass`. Its key is `keyOf(sys)` plus `ctx.key`. Put it in
service (`NET.install`) needs a passed test.

In service, `factory.js` `machines()` calls `NET.attach(M, f)` after the safety circuits: each machine gets `m.net` (mode,
addresses, devices, `cut` for pulled cables, `conn[id] = { st: 'run' | 'lost' | 'wait', down, t, code }` per device plus
`tile`), the line gets `line.net` (`cut.chmi`), and the filler's valve and the palletizer's eye points become aliases of
VB1's and RIO1's (`m.io[a].net`, `.alias`, e.g. `FILL` = `VB1:O.Data[0].0`, `PE_PICK` = `RIO1:I.Data.0`; the program is the
same and the old card points are spare). `faults.elecOut` calls `NET.outputs(m, out, cmd, dt)` every scan: `tick` counts
each connection down (lost after 100 ms, `NET.TIMEOUT`, 16#0203; 16#0204 after a second more; back to Running about 3 s,
`NET.RETRY`, after it is plugged back in) and VB1 drives its stations (CLEAR or HOLD once lost); `faults.elecIn` calls
`NET.inputs` (RIO1's eyes freeze at their last values). A lost module with `mf` major faults the controller
(`m.plc.mode = 'FAULT'`, `m.plc.fault = { type: 3, code: 16, mod }`: outputs off, no scan); the key switch then goes to
PROG (fault cleared) and back to RUN, which `NET.toRun(m)` refuses with Code 23 while such a module is not connected
(also after a download). `NET.pull(m, id, out)`, `plug`, `pulled`, `cablesOf(m)` (`a1`, `a2` and each device's cable,
`chmi` for the central HMI's cable at NC-1); `status(m)` is what the panel's Network tab draws (the controller's RUN,
FORCE, SD and OK lights and its scrolling display, the ports, the switch, the I/O tree); `hmiOk(m)`, `tileOk(m)` for the
HMIs; `driveInfo(m, id)` the drive rows on the machine HMI; `nsLed(m, id)` VB1's and RIO1's NS lights in the hall;
`readout(m)` the machine's HUD row; `lineEvents(M)` messages for the whole line. The prints get sheet 5 (the network) and
the moved points on sheets 2 and 3; the HUD row "Network" comes from `NET.row(f)`.

### Your utilities panel (Part 4f)

UCP-1, the utilities control panel (the engine is `js/util.js`, DOM-free, `PLCF.UTIL`; in the hall `js/utilhall.js`),
runs the utilities you piped in Part 3: the product pumps, the automated valves, and it watches the tank's level
switches, the transmitters, the compressors and the sump panel CP-301. It is one more panel in the Part 4a planner
(type `utilities`, offered once your product piping is in service), saved like the others in
`save.factory.panels.utilities = { draft, installed, at, test }`. Until it is in service the pump starts and stops with
the filler's green light and the automated valves sit open on their manual overrides, as in Part 3.

The hardware is a machine panel's (5069-L320ER, 5069-IB16 in slot 1, 5069-OB16 in slot 2, 5069-IF8 in slot 3, PS1, F2,
F3, X1), on the back wall right of MSB-1 (`UTIL.SPOT`: x -1.85..0.45, z -6..-5.35, with 0.9 m of working space in front;
the laptop stand at `SPOT.lx`). Its 120 V AC comes from the lighting panel LP-1 on the wall by MSB-1 (`UTIL.LP`: circuit 7,
15 A, 12 AWG, CB1 6 A in UCP-1). The interposing relays CR-1xx sit on UCP-1's rail: a 24 V DC coil on the output card and
a contact wired out to the pump starter's 120 V Auto circuit (or the drive's run input, terminal 02, when the 480 V side
runs the pump on a PowerFlex 525), so their terminals carry the starter's voltage.

`UTIL.plan(f)` (memoised on the piping, layout, size, rate, filler and 480 V side) is the integrator's I/O list from what
is in service (`ctxOf(f)`: `{ pipe, air, sump, drv }`, `drv` the pumps on a drive), or null without product piping:

- `ins`: FILLER_RUN (relay CR-F1 in the filler's panel, its coil across the filler's green light); per motor pump
  `P101_AUTO` (HS-101's Auto contact) and `P101_RUN` (K1's auxiliary 13-14, or the drive's run relay); per air-operated or
  mix-proof valve (five at most) `XV101_ZSO` / `XV101_ZSC` (its switch top); the tank's `LSL101` and `LSH101` (made in the
  normal state); a product pressure or flow switch; per compressor `C1_RUN` and `C1_FLT` (its alarm contact, made while
  healthy); CP-301's `CP301_ALM` (made while healthy) and `CP301_RUN`; `UTIL_RESET` on point 15 (`RESET_PT`), from the HMI.
- `outs`: per motor pump `P101_START` (CR-101's coil), per diaphragm pump its air solenoid, per automated valve its pilot
  solenoid (`XV101_SOL`), per solenoid valve its coil.
- `ai` (eight at most, 4-20 mA on the IF8, `UTIL.RANGE`): LT-101 0-100 %, TT-101 0-50 °C, product PTs 0-10 bar, a DP
  transmitter 0-2 bar, a flow meter 0-5 L/s, the air header PT-201 0-10 bar. `useRanges(pl)` puts them in `lx.RANGES.utilities`.
- `pumps[]` `{ id, tag, n, vfd, auto, run, start, lsl, tank, fts: { bit, tmr }, dryT: { bit, tmr }, dry }`, or
  `{ aodd: true, air }`; the dry-run device `dry = { by, addr, how }` is the first there is of the discharge pressure
  switch (`psl`), the discharge PT (`pt`, under 0.5 bar), a flow switch (`fsl`), a flow meter (`ft`, under 0.05 L/s).
- `xvs`, `svs`, `tanks`, `comps`, `cp`, `bits` (`open` VALVES_OPEN, `vflt` VALVE_FLT), `tmrs`, `left` (what didn't fit on
  the cards: it stays as it is now), `key` (a change takes the panel out of service; `ioOf(pl)` is the machine's `io`).

`UTIL.program(pl)` is the integrator's program: the CPT scaling rungs; each valve's solenoid on FILLER_RUN (and not
VALVE_FLT); VALVES_OPEN when every switch top reports open; a 5 s valve timer (`TMR.valve`) on any valve not where it was
sent, latching VALVE_FLT (which shuts them all, so VALVES_OPEN drops and the pumps stop), cleared by RESET; each motor
pump's START on FILLER_RUN, Auto, no trip, VALVES_OPEN and LSL (six contacts at most); failed-to-start (`TMR.fts` 3 s:
START with no RUN) and dry run (`TMR.dry` 5 s: RUN and the dry device's no pressure / no flow) latch with OTL and clear on
RESET or the switch out of Auto. `wo(pl, good)` is WO-U1 in UCP-1's terminal; `test(pl)` its bench run, `benchRun(f, sys,
opts)` the same through your wiring (`benchMachine` is the stand-in machine the panel engine wires up), the panel test's
last step. `PANEL.checks(f, 'utilities', sys)` ends with `UTIL.checks(f)`: the product piping in service, nothing of yours in the
spot (`spotRect()`), and a warning for `left`.

In service, `factory.js` `machines()` calls `UTIL.attach(M, f)` after the piping, air and sump: UCP-1 joins MACHINES as
`{ id: 'u1', kind: 'utility', st: 'utilities', short: 'UCP-1', util: pl, ukey: pl.key }` with a `UTIL.Cell` as its sim
(then `PANEL.attach` gives it `m.panel` like the machines). The Cell reads the world (`W`: the filler's green light, the
pump's Hand-Off-Auto and run, the valves' positions, the tank, the switches, the compressors, CP-301, RESET, the analog
values) and drives it: `rt.ctl.run[id]` runs each pump in Auto on its relay (a diaphragm pump on its solenoid, with at least
2 bar of air), and each valve strokes toward its solenoid (`STROKE`: 1.5 s air-operated, 2.0 s mix-proof, 0.15 s solenoid;
an air-operated one opens only with 4 bar, `AIR_OPEN`) through `rt.setValve(id, pos)`. `flt.stuck[id]` is a seized valve
stem (it stays where it is). The HMI alarms (`conditions(pl, plc, cell)`, each must hold for a second, `AL.on`, after 3 s
in RUN, `AL.settle`): failed to start, dry run, the valve fault (naming the valve that tripped it, `cell.vbad`), tank low and
high, a compressor fault, CP-301's alarm, a signal under 3.6 mA or over 20.5 mA, low air under 5.8 bar (the plant warning;
the machines' regulators are at 5.5 bar), drink warm over 6 °C. `main.js` calls `UTIL.sync(m, s)` on load: a saved program
for another I/O list is replaced by the integrator's, once (`s.ukey`). `readout(m)` and `hmiRows(m)` are the HUD and its
HMI (RESET, Acknowledge, no START or STOP: CR-F1 starts it; it is not on the central HMI, that is Part 6); `row(f)` the job
panel's "Utilities panel UCP-1" row; `bomLines(pl)` the relays and LP-1's breaker. The prints' sheet 1 is the 120 V feed
from LP-1 with the relays' contacts; the panel view draws the IF8 with a row per channel (`ana:N` measures that loop).

### Your own programs (Part 5a)

Each machine you built and installed (Part 2) comes with its maker's program. Part 5a lets you write your own, from a
blank project (the engine is `js/progs.js`, DOM-free, `PLCF.PROGS`). `factory.js machines()` calls `PROGS.apply(m, f)` for
each machine of yours (`m.yours`): it keeps the maker's program as `m.maker`, puts the work order **"Your own program"**
first in `m.wos` (`id 'own-' + type`, `num` WO-9111 for the unscrambler to WO-9171 for the palletizer, from Commissioning,
`own: true`, `starter: null`, `answer` = the maker's program, `test: { kind: 'own' }`) and, when your program is in
service, sets `m.good` to it and `m.ownProg = true`. The stand-ins (machines you did not build) get no such work order.

The work order's texts follow the build: `JOB[type]` (the job, the requirement, the hints; the labeler's hint names its
reject bit `B3:1/{rb}` from `MK.rejectBit(b)`), with `inlineJob` / `inlineHints` for the 2- and 4-valve fillers and the
twin capper (Part 4b), and the tags of what you built in the brief.

**The commissioning test**, `PROGS.commission(prog, b, f, { panel, trace })` (returns `{ pass, lines, runs, perMin, trace }`):

1. An empty program fails at once ("The program is empty").
2. Run 1, *Start, stop and the safety circuit* (`basics(io, type)`, `basicsRun`): the bench with no product
   (`s.noFeed`), through your panel's wiring when `panel` is the panel in service. The script presses START, takes the next
   machine's DS_READY away for 1.5 s (the belt and READY must stop and come back with no new START), or on the palletizer
   opens JAM_OK (it must stop and wait for START), presses STOP (the belt, READY, the green light and every process output
   off; the amber and red lights and the gates may stay), START again, then opens the safety circuit for 1.5 s
   (everything off and the red light; closed again it must stay stopped until START). 14.5 s, the palletizer 16.5 s.
   A failure says when and what, with `addr` and `want` so the terminal points at the rung that drives it; "no SAFETY_OK
   in the seal-in" and "SAFETY_OK on the belt only" both get the tip to put SAFETY_OK in the seal-in.
3. Then the builder's bench test for each bottle size (`MK.benchRun(b, size, { program, panel, trace })`, the palletizer
   one size), the same job test the maker's program passed when you installed the machine. Its count line says what came
   through; the checks after it say whether they were filled, capped, labeled or packed right.

Every run is on the test timeline (`trace.runs`), opened at the failure.

**Starter rungs**, `starterRungs(m)` / `withStarter(prog, m)`: the CPT scaling of each analog channel (as the maker's
programs do), the seal-in (START_PB, STOP_PB, SAFETY_OK and on the palletizer JAM_OK, held in by RUN), the belt (RUN and
DS_READY), READY (XIC CONV), the green light (XIC RUN) and the red light (XIO SAFETY_OK, with JAM_OK on a branch on the
palletizer). `withStarter` puts them at the top and skips any whose output your program already drives. They pass run 1 on
every machine but never the job.

**In service** (`save.factory.progs[type] = { prog, key, at }`, `key` = `MK.keyOf` of the build it was tested on):
`install(f, type, prog)` after a passed test (main.js also sets `m.good` and `m.ownProg`, so a shift and the line's
acceptance run use it), `inService(f, type)` (the key still matches the installed build), `uninstall(f, type)` (back to
the maker's program by hand), and `prune(f)` at boot: a program tested on a build that has changed since (rebuilt, or the
stand-in is back) goes out of service. Both keep the program in `save.factory.progsOld[type] = { prog, at }`, which
`oldProg(f, type)` gives the terminal ("Load your last program"); a passed test clears it. `normSave` (from `FACTORY.norm`)
drops entries without rungs or a key. The machine builder's Install keeps your program in the PLC when the build is the
same one. `row(f)` is the job HUD's "Programs" row ("Yours on k of the n machines you built").

The terminal (main.js `renderWO`): a note (runs its maker's program until yours passes / in service), and the buttons
Download and test, Start a blank project, Add starter rungs, Load your last program (when one is kept) and Back to the
maker's program (while yours is in service). At boot a toast says which programs a rebuild took out of service.

Not in 5a: TIC-101, the heat exchanger's PID loop on UCP-1 (5b), UCP-1's own program and what your programs do when a
network connection drops (5c), the drives started and sped over EtherNet/IP (5d), naming your own tags.

### TIC-101, UCP-1's drink temperature loop (Part 5b)

Once the product piping with its heat exchanger and the temperature transmitter after it is in service, UCP-1 drives the
exchanger's ice-water valve TV-1xx itself (`js/util.js`, DOM-free). `planFrom` adds to UCP-1's plan
`ao = [{ addr: 'O:1.0', tag: 'TV101', dev: 'TV-101', src: { k: 'tv', id: hx } }]` (a 5069-OF4 in slot 4, channel 0,
`Local:4:O.Ch00.Data`, 0-100 % = 4-20 mA) and `tic = { tag: 'TIC101', name: 'TIC-101', hx, tv, tt, pv: <TT's I:1.x>,
cv: 'O:1.0', sp, kp, ki }`; `ioOf` lists TV101, and `pl.key` gets the output (so a UCP-1 panel wired before 5b goes out of
service: main.js says so once, `UTIL.ofNew(f)`, `save.of5b`). `TIC = { sp: 4.0, lo: 2.0, hi: 6.0, kp: 40, ki: 2, stroke: 6 }`:
QA's setpoint and spec, the integrator's tuning (Ki = Kp / 20, an integral time of 20 s) and the actuator's full stroke in s.

**The PID's control action** (`plc.js`): `o.ca` set gives E = PV - SP (Studio 5000's .CA bit 1, a cooling valve), unset
E = SP - PV (bit 0, the default, a heater). The ladder editor's PID form has an Action row (`data-ca` 0/1), the rung box
shows `E  PV − SP` or `E  SP − PV`, and `describe()` says it. The integrator's program ends with the loop:
`XIC FILLER_RUN → PID TV101, PV TT101, SP 4.0, Kp 40, Ki 2, E = PV − SP` (rung false: the output 0, the valve shuts).

**In the hall** (`Cell.step`): TV-1xx's positioner follows the card's output (after your panel's wiring: main.js routes
`m.plc.AO` through `PANEL.ao(m, AO)` when `m.panel`) at `1 / TIC.stroke` per second; no signal or `flt.tvWire` shuts it
(air to open). The first step calls `rt.ticStart(hx, TIC.sp)`: the valve's position and the drink as if the loop had held
4.0 °C. `rt.setTv(id, pos)` marks the valve as UCP-1's (`rt.tvAuto(id)`): the hand presses (`tvStep`, the pipe planner,
the hall) are refused with a toast. The Cell keeps `ticHist` (a sample a second for 4 minutes: PV, the PID's output, the
valve %) for the HMI faceplate. With a TIC, UCP-1's HMI also alarms "Drink cold" under 2.0 °C while the filler runs.

**The thermowell** (`piping.js`): every temperature transmitter reads the drink through a first-order lag
`HEAT.sensor = 8` s (`tSens`), which with the exchanger's 20 s and the valve's stroke is what makes too much gain swing.

**What UCP-1 starts with**: `startProg(m, s)` = the integrator's program with TIC-1xx as its start-up engineer left it
(`ticStarter`: E = SP - PV, Kp 40, Ki 0) until you have closed WO-7811 once, then the integrator's. `sync` uses it when
UCP-1's I/O list is new. With the start-up engineer's loop the valve stays shut and the drink goes to the tank's 18 °C
("Drink warm" on UCP-1's HMI, foam at the filler).

**QA's work order** `ticWO` (`id 'WO-U2'`, WO-7811, "TIC-101: keep the drink cold", `starter` = the start-up engineer's
loop, `answer` = the integrator's program, `test: { kind: 'loop' }`). main.js runs `UTIL.loopRun(save.factory, prog,
{ trace, panel: m.panel })`:

- `LOOP = { seconds: 300, from: 60, stop: [120, 160], warm: [190, 230, 2.5], last: 250, band: 0.5, swings: 3 }`: five
  minutes of your real piping (`PIPE.runtime`), the filler filling at the job's pace, stopped from 2:00 to 2:40, the ice
  water warming from 1.0 to 2.5 °C from 3:10 to 3:50; UCP-1's Cell and PLC at 10 ms.
- Lines: the drink at the filler inside QA's 2-6 °C for 95 % of the filling time after the first minute; TT-1xx settled
  within 0.5 °C of 4.0 over the last 50 s; the valve swinging end to end (under 20 % to over 80 %) 3 times at most. Each
  line has `loop: 'O:1.0'`, so the terminal points at the PID rung.
- Why it didn't settle, in this order: no PID writes the valve; the PID's PV is not the TT's tag; the setpoint is not 4.0;
  the output is high but the valve stays shut (no current reaches the positioner: the wiring); the valve open with the
  drink too cold or shut with it too warm (the wrong action); wide open and still warm (the exchanger's limit); off the
  setpoint with Ki 0 (the offset); still on its way (too little gain); swinging (the integral too fast when Kp / Ki is
  under 10 s, else too much gain).
- The timeline (`trace.runs[0]`) records UCP-1's tags. Its first check (the drink in QA's band) keeps its value while the
  filler is stopped, so a loop that lets the drink go warm is marked where the drink first went out, not where the filler
  starts again.

**The OF4 on your panel** (`panel.js`): `devicesOf` gives each O:1.x an `aout` device (wires `+` and `-`), `terminals`
adds AO0/AR0..AO3/AR3, the suggested drawing lands TV101:+ on AOk and TV101:- on ARk (k = its channel), the bill of
materials adds the 5069-OF4 ($980), and the I/O checkout forces each channel to 50 %: "Ch00 forced to 50 %: 12.00 mA
through TV-101's positioner". Swapped wires and the wrong channel fail with what is wrong. `ao(m, AO)` routes the card's
outputs through your wiring, `aoOn(m, d)` gives the channel a positioner's loop is closed on (or -1), `maOf(pct)` the mA.
The panel planner draws the OF4 card, the AO terminal group and a side section on the card; the cabinet shows slot 4 under
the IF8 with each channel's mA (probe `aout:k`: what the program writes, the loop current, the valve); the prints' sheet 3
draws the output loop under the OB16's rows (and `info('aout:k')`).

**The faceplate** (`hmi.js ticFace`): on UCP-1's HMI, PV, SP, the output (% and mA), the valve, the mode (Auto while the
filler runs) and the tuning (Kp, Ki, the action), then two 4-minute trends: TT-1xx against the setpoint and QA's band, and
what the PID writes against where the valve is. UCP-1's HUD readout adds a TIC-1xx row (the valve's opening and the
output).

Tests: run-all group `loop5b` (`plc-factory-tests/loop-checks.js`, 5 checks, about 30 s) and the browser part `tic`.

Not in 5b: UCP-1's own program (5c), cascade, feed-forward or derivative, manual mode on the faceplate, the ice-water plant.

### Lost connections in your programs, and UCP-1's own program (Part 5c)

**GSV in the engine** (`plc.js`): an output instruction `{ op: 'GSV', cls: 'Module', inst, attr, addr }`, *Get System
Value*: the Module object of `inst` (a module in the controller's I/O tree), `attr` `'FaultCode'` or `'EntryStatus'`, into
the DINT `addr` (N7:n, `GSV_ADDRS`). The PLC asks `plc.modules(inst)` for `{ entry, code }`; with no `modules` hook it gets
`MOD_OK` (16#4000 Running, code 0), so every bench and line run without a network reads Running. `modules` returning null
(no such module) faults the controller with a GSV message. `MODULES` (from `configure`) lists the modules the configured
I/O is on (the unique `io[a].net`, sorted); `GSV_ATTRS` explains the two attributes. Verify warns on a GSV with no
instance, an instance not in `MODULES`, a machine with no network modules, and an unknown attribute.

The ladder editor's piece **Module status** (`GSV`, kind out) shows in the palette only while `MODULES` has a module. The
inspector has Class (Module), Instance (a chip per module, `data-ginst`), Attribute (`data-gattr`) and Dest (a DINT;
a new GSV gets a free one); the rung box draws Class Name, Instance Name, Attribute Name and Dest. HELP and the glossary
explain FaultCode (0 running, 16#0203 = 515 connection timed out) and EntryStatus (16#4000 = 16384 Running, 16#1000
Faulted, 16#3000 Connecting), and Rockwell's advice: test FaultCode for not 0, or EntryStatus for Running, never for
Faulted (the module leaves Faulted each time it tries again). `describe()` writes `GSV Module VB1 FaultCode → VB1_FAULT`.

**Where the answers come from**: `NET.modStatus(m, id)` (`net.js`) for a machine in the hall: null unless the module is in
`m.net.dev` with a connection clock; running 16#4000 / 0; lost 16#1000 / 16#0203 (16#0204 a second later); plugged back and
reconnecting 16#3000 / the last code until it runs (about 3 s). main.js sets `m.plc.modules` on every machine PLC. The
test timeline (`trace.js`) records, for a program with a GSV, each module's EntryStatus and FaultCode before every scan
(`run.mods[id] = { e, c }`, -1 = no such module), and `plcAt` gives the replayed GSV the same answers, so the ladder at a
moment shows the seal-in broken while the cable was out.

**Your machines on the network** (`progs.js`): `netOf(f, type)` gives, while your network is in service, the modules
your machine's points are on: the filler's `{ id: 'VB1', pts, fs: 'clear'|'hold' }` and the palletizer's `{ id: 'RIO1',
pts }` (PE_PICK, PAL_PRESENT, JAM_OK). The commissioning test's run 1 (`basics(io, type, mods)`, `basicsRun`) then pulls
each module's cable after the E-stop step and START: the bench has the same connection clock (`NET.TIMEOUT` 100 ms,
`NET.RETRY` 3 s), RIO1's inputs freeze at their last values, VB1 clears (or holds) its valves by itself. 0.6 s after the
cut: the belt, READY, the green light and every process output off (in the program's outputs), the red light on; the
cable goes back 1.5 s after the cut, and 0.6 s after the module runs again: still stopped (a fresh START is needed) and the
red light off; then START runs it. The bench never sets the module to fault the controller: the program has to stop the
machine. The maker's program fails it ("VB1 ... is not talking: its connection timed out (16#0203), so the filler has to
stop: the belt (CONV) should be off", with the GSV tip); the work order's answer `netAware(prog, io, mods)` adds a GSV
rung per module (FaultCode into a new DINT tag `<id>_FAULT`), `NET_OK` (EQU of each word with 0), XIC NET_OK in the
seal-in and XIO NET_OK on a branch of the red light. The own work order's brief, Done when, tech notes and last hint say
what the network modules do when their connection drops and how to read them with a GSV.

**Major fault unchecked** (`net.js`): the network test's cable pulls (step 4, `pulls`) run the bench (`pullBench`) with
the machine's own program when one is in service (`PROGS.inService`), and give a GSV on the module 16#4000 / 0 until the
connection times out, then 16#1000 / 16#0203. With "Major fault on controller" unchecked on VB1 or RIO1, the pull passes
when that program stopped the machine itself (`stoppedSafe`: no controller fault, the belt off, the red light on; the
filler with FILL off and nothing spilled, over- or underfilled; the palletizer with at most the one pick that was under
way in the 100 ms before the timeout, and nothing on the floor): "your program stopped the filler with the red light (it
reads VB1 with a GSV)". Otherwise it fails as in 4e, saying whether the maker's program or your own one doesn't read it.
The planner explains the checkbox under it; the terminal warns when you go back to the maker's program while a module of
that machine is unchecked. In the hall, a module with the box unchecked leaves the controller running: the program's GSV
reads `NET.modStatus`.

`progKey(f, type)` is the build's key plus `|net:VB1` (or RIO1) while those points are on your network, so a program tested
before your network went in (or after it came out) goes out of service at boot; `prune` says why in `out.why[type]`:
`'build'`, `'net'` (the build is the same) or `'plan'` (UCP-1). main.js's boot toasts say which and why
(`progsOutText`), the network's own toast included.

**UCP-1's own program** (`util.js`): `UTIL.attach` keeps the integrator's program as `m.maker`, puts **"Your own program"**
first (`ownWO`, `id 'own-utilities'`, WO-9101, from Commissioning, `own: true`, `answer` = the integrator's program, `test:
{ kind: 'own' }`) and, while `PROGS.inService(f, 'utilities')` (key `'ucp|' + plan key`: what is piped and wired), sets
`m.good` and `m.ownProg`. `startProg` gives your program while it is in service. Starter rungs (`starterRungs(pl)`, through
`PROGS.withStarter`): a CPT for each transmitter. The test, `ownCommission(prog, f, { panel, trace })`:

1. An empty program fails at once.
2. **The loop check** (`loopCheck`, `LCHK = { ma: [4, 12, 20], hold: 0.5, tol: 0.005 }`): a loop calibrator on every
   transmitter's channel at 4, 12 and 20 mA, half a second each; each scaled tag within 0.5 % of its span of the drawing's
   value. A tag nothing writes, a tag holding the raw mA and wrong numbers in the CPT each get their own line.
3. **UCP-1 on the bench**: `benchRun(f, panel, { program, trace, name })`, the integrator's bench run on your program
   (the filler starts and stops, a starter that doesn't answer, a valve stuck shut, a dry run, a low tank). `test(pl)`
   gives each check the moment it looks at (`at`), where the timeline marks a failure. A trip only counts while its fault
   is still there (a pump stopped later by something else is "nothing tripped it").
4. With a TIC, the loop test (5b, `loopRun`) on your program.

The terminal says "UCP-1 runs the integrator's program until yours passes", "Back to the integrator's program", and the
starter toast names the CPTs. The job HUD's UCP-1 row says "on your own program" while it is in service.

Tests: run-all group `programs5c` (`plc-factory-tests/prog5c-checks.js`) and the browser part `net5c`.

Not in 5c: the drives started and sped over EtherNet/IP (5d), UCP-1 on your network, a module set to fault the controller
in your program's test, ConnectionFaulted and the other module-defined status tags.

### The drives run over EtherNet/IP (Part 5d)

A PowerFlex 525 from your 480 V side (4c) can take its start and its speed from your program over EtherNet/IP instead of
terminal 02 and the keypad. Only your 7 machines' drives (VFD1 on M1, VFD2 on the palletizer's M2), not UCP-1's pumps.

**Power it** (`pwr.js`): `START_SRC` adds 5 *EtherNet/IP* (P046 [Start Source 1]), `SPEED_REF` adds 15 *EtherNet/IP*
(P047 [Speed Reference1]); `PARAMS` add C143 [EN Comm Flt Actn] and C144 [EN Idle Flt Actn], `EN_ACT` 0 Fault (the
default), 1 Stop, 2 Zero Data, 3 Hold Last (the drive's 4 Send Flt Cfg is not in the game). `normBr` leaves C143 / C144
out of the save while they are 0, so a 4c save keeps its key and its test. The bump accepts P046 2 or 5 and P047 2 or
15 (pumps: 2 only). `netNotes(m, p)` adds the test's notes: who runs the drive now, and a warning for C143 / C144 2 or 3
(what the drive does then), which the 480 V test does not fail: your program's test shows it in action.
`netRun(p)`: P046 5 or P047 15. The planner (`pwrplan.js`) has a select for each (`data-pp="143"`), labels C143/C144 and
explains them.

**The drive's tags** (`plc.js`): a drive run over the network on your network in service puts its module-defined tags
in the machine's I/O list (`NET.attach` → `attachDrives`, from `VFD.io(d, what)`): `VFDn:O.Start`, `:O.Stop`,
`:O.ClearFaults` (BOOL, Logic Command bits 1, 0 and 3), `:O.FreqCommand` (INT), `:I.Ready`, `:I.Active`, `:I.Faulted`,
`:I.AtReference` (BOOL, Logic Status bits 0, 1, 7 and 8), `:I.OutputFreq` (INT). Each has `drv` and `net` = the drive's
id, so `MODULES` has it and a GSV can read it; `need` on O.Start (P046 5) and O.FreqCommand (P047 15) is verify's
"Nothing writes ...". With P046 5 the load's output point (CONV O:0/0, PAL_CONV O:0/2) leaves the I/O list. The internal
id is the tag itself (`DRV_RE`, `isDrvBit`, `isDrvWord`); `typeOf` says BOOL or INT; bits go in `CONTACT_ADDRS` (O bits
also in `BIT_OUT_ADDRS`), words in `WORD_ADDRS` (FreqCommand also in `DEST_ADDRS`); `DRIVES` lists the drives. The PLC
keeps `DO[id]` (what the program writes) and `DI[id]` (what it reads), and `fieldD[id]`, what the drive last sent,
copied into `DI` at each scan's input read. An INT keeps its low 16 bits (`toInt`): writing 40000 holds -25536 and logs
a minor fault ("Overflow: ..."). CPT reads and writes the words by name. Verify warns about Start written with no Stop
(a PowerFlex keeps running when Start goes back to 0). The ladder editor groups them as "Drive outputs / inputs
(EtherNet/IP)", the tag list as "Drives on EtherNet/IP (module-defined tags)", the I/O tab lists them after the analog
channels, and the timeline (`trace.js`, group `drv`) records each drive's input assembly before every scan
(`run.drv[id] = { b, f }`: Ready 1, Active 2, Faulted 4, AtReference 8; OutputFreq) and replays it.

**The drive** (`vfd.js`, `PLCF.VFD`, DOM-free): `create({ id, load, p, none })` → `{ run, fault, ref, hz, zero, link,
startNet, refNet, c143, c144, kf }`; `step(d, cmd, term, link)` once a scan, link `'run'` (the connection runs and the
controller is in RUN), `'lost'` (timed out: C143) or `'idle'` (PROG or faulted: C144). On a change to lost or idle: 0
Fault (F073 EN Net Loss, it stops), 1 Stop, 2 Zero Data (the reference goes to 0, the drive stays running and moves off
again once the controller sends a speed: no fresh Start), 3 Hold Last (it carries on). While the link runs: ClearFaults 0
to 1 clears a fault; with P046 5 Stop at 1 stops it, and Start 0 to 1 with Stop at 0 and no fault starts it (a
momentary start: Start back at 0 does not stop it); with P047 15 the reference is FreqCommand clamped to 0-6000 (0.01 Hz,
P044 60.00 Hz), else the keypad's `kf`. With P046 2 it runs while terminal 02 is on (2-wire, a fresh 0 to 1 after a stop or
a fault). `hz` follows at once (no ramp on the belts; the 480 V bench checks the accel and decel times). `trip(d, code)`
(F007 Motor Overload), `status(d)` the input assembly, `running` (a run command, even at 0 Hz), `moving` (hz > 0.05),
`text`. `none: true` (link `'none'`): a drive set to EtherNet/IP that no network in service reaches: it never takes a
command, so it has no start (P046 5) or no speed (P047 15), whatever terminal 02 does, and no fault.

**In the hall** (`net.js`): `NET.outputs` runs VB1, then `drives(m, out, dt)`: each drive steps with its link (the
connection clock, `idle` when the PLC is not in RUN), sends its status to `plc.fieldD` unless the link is down (the
controller keeps the last one), sets the load's output to the motor turning and `m.sim.spdK = hz / 60` for M1 (the
packaging stations' belt speed). What a drive does on its own is a toast ("VFD1: F073 EN Net Loss, its connection timed
out (C143 0 Fault): it stopped."). A download puts the controller in PROG, so with C144 0 the drive faults: STOP clears it
in a program that pulses ClearFaults on STOP. `attachLone(m)` gives a machine your network doesn't reach its drives with
`none` (faults.js calls `NET.outputs` for `m.net || m.drv`); the readout row "Drives" says it stands. The readout's
Network row lists a faulted drive. main.js's boot toasts (`drvNote`, with the 480 V side's or the network's toast) say
when a network-started drive's machine still runs its maker's program (it only turns on terminal 02, so the belt stands)
or when a drive no network reaches stands; the starter-rung toast says the belt's rungs are yours when VFD1 starts the
belt over the network (the starter rungs skip the belt and READY without CONV). The 480 V planner says "Its drive starts
over EtherNet/IP".

**Your program's test** (`progs.js`): `netDrives(f, type)` gives the drives your 480 V side in service runs over the
network on that machine (`[{ id, load, out, p }]`, numbered VFD1/VFD2 in M1, M2 order like `pwr.js`); `netOf` adds each as
a module `{ id, drv }` once it is on your network. `commission` fails first when a drive is run over the network and your
network is not in service, or the drive is not on it. Run 1 (`basics`, `basicsRun`) runs the drives between the PLC and the
station (`benchIo` adds their tags, `benchDrives(drives, conn)` steps each with the bench's connection clocks and the PLC's
mode): a check on `'@VFD1'` reads the drive (running at its speed: 60.00 Hz with P047 15, the keypad's otherwise; or not
running), `'!VFD1'` its fault; when VFD1 starts the belt over the network, the belt checks are on it. After the E-stop
step each drive trips (F007 Motor Overload) with the machine running: the green light, READY and the process outputs off,
the red light on; then STOP and START: the fault cleared (ClearFaults on STOP or START both pass) and the machine runs.
The cable pull loop (5c) pulls each drive's cable too: the drive must stop by itself (C143 0 or 1; 2 "stayed running at
0 Hz", 3 "carried on" fail with the C143 text), and the program must stop the machine with the red light (its status tags
freeze while the cable is out, so only a GSV sees it); back in, still stopped (the red light off unless C143 0 left F073),
then STOP and START run it. A failed drive check says why (`drvWhy`: nothing sets Start, Stop on too, Start already on,
still faulted, FreqCommand in hundredths, kept running: set Stop) and points at the drive's tag (`addr`: `VFD1:O.Start`
to run it, `:O.Stop` to stop it, `:O.ClearFaults`). The job runs (`MK.benchRun` with a `tap.outputs`) run the drives too;
when one fails, `drvAfter` adds what the drives did (faulted, never turned the belt, kept running with Start back at 0,
the wrong speed). The answer is `driveAware(netAware(maker's, io, mods), io, drives)`: a drive started over the network has
the load's output turned into a BOOL (`BELT_RUN`, `PAL_RUN`; its contacts too) with `OTE VFDn:O.Start` on XIC of it and
`OTE VFDn:O.Stop` on XIO of it; `MOV 6000` into FreqCommand with P047 15; `OTE VFDn:O.ClearFaults` on XIO STOP_PB;
`DRIVES_OK` (XIO each Faulted) in the seal-in and XIO DRIVES_OK on a branch of the red light. The work order's brief,
Done when, tech notes (P046/P047, the momentary Start, Stop, ClearFaults, 0.01 Hz, C143/C144) and hints say how; its hints
call the load's output BELT_RUN / PAL_RUN. `progKey` adds `|vfd:VFD1=M1:5/15/0` (each drive's P046, P047 and C143), so a
change in Power it takes the program out of service; `prune` says `'vfd'`. The network test's cable pulls (`pullBench`)
run the drives too when your program in service runs them.

Tests: run-all group `drives5d` (`plc-factory-tests/prog5d-checks.js`) and the browser part `vfd5d`.

Not in 5d (said plainly in the game or left out): Jog, direction, datalinks, the drive's fault code and other parameters
over the network, P043/P044, Send Flt Cfg, UCP-1's pump drives, the HMI's speed setpoint, the controller to PROG in your
program's test (the engine has no prescan: play only). Checked with Rockwell's manuals: C143/C144 and their actions, the
Logic Command and Status bits, the frequency in 0.01 Hz, F073; not checked: that F073 is also the idle fault's code, and
the profile's exact tag names and "Start is a momentary start" (taken from the PowerFlex 4-class manuals).

### Your line links (Part 6a)

Each machine tells the one before it that it can take bottles: its READY output (O:0/4) pulls in a relay in its own panel
(its CRn, the coil `wiring.js` names on O:0/4), and a contact of that relay, on a cable back over the tray, switches the
machine before's own +24 V (wire 200) into its DS_READY input (I:0/7, the "relay contact in the next machine" of
Part 4a). The engine is `js/link.js` (DOM-free, `PLCF.LINK`); the planner is `js/linkplan.js` (`PLCF.linkPlan`, overlay
`#lkln`, ids `lk-*`), opened by "Link the line" (`#fc-link`) on the job panel. Until your links are in service the
integrator's temporary cables do it: `Station.dsReady()` reads the next station's `readyOut`, as in the plants.

`LINK.ctxOf(f)` lists the links from the infeed: link k runs from machine k+1's READY relay back to machine k's DS_READY,
named `W-30k` (W-301 the rinser to the unscrambler ... W-306 the palletizer to the case packer), with its length (the
floor distance between the two panels, `FACTORY.toW(q, 4.35, 1.5)`, + 6 m) and the two devices (`inD`: DS_READY's CR1,
its X1 terminal and line; `outD`: the READY relay, its terminal and line). `ctx.key` is each link's two machines and
length: a moved machine takes your links out of service until they are tested again.

```json
{ "draft": { "v": 1, "links": { "unscrambler": { "c": "11-14", "cable": "c4" }, "filler": { "c": "11-12", "cable": "c2" } } },
  "installed": { "v": 1, "links": { ... } }, "at": "<ctx.key>", "test": { "pass": true, "at": 1797940000000, "key": "..." } }
```

- `links` is keyed by the machine the link tells (the one with DS_READY). `c` is the pair of terminals on the READY relay
  the two cores land on, `LINK.PAIRS`: `11-14`, `11-12`, `12-14`, `21-24`, `21-22`, `22-24` (EN 50005: the first digit
  is the pole, x1 common, x2 normally closed, x4 normally open). `LINK.closes(pair, coil)`: x1-x4 closed with the coil
  pulled in, x1-x2 with it dropped out, x2-x4 never.
- `cable`: `c2` (2-core 18 AWG TC-ER) or `c4` (4-core, a spare pair landed and tagged at both ends), `LINK.CABLES`, priced
  per metre (for interest only). Core 1 black carries the machine before's +24 V out, core 2 white brings it back.
- The test (`LINK.commission`) is a loop check of every link, five steps each: READY forced on (DS_READY must be ON),
  forced off, the next machine's key switch to PROG (its outputs off), the next machine locked out, the cable unplugged at
  the machine before (all OFF). A normally closed pair reads backwards (steps 1-4 fail: a stopped or dead machine looks
  ready); x2-x4 never closes (step 1 fails). On the right contact steps 3 and 5 always pass on a cable: they are there
  for links over the network (Part 6b), where a tag can hold its last value. A link with no contact or no cable is "Not
  checked". `install` needs a passed test of the draft. `LINK.stepsOf(l)` lists the five steps (`id`, `text`, `coil`,
  `plugged`, `want`); the planner draws them as a loop check sheet under the link's drawing and fills in what each step
  read after a test.
- In service (`LINK.attach`, after the network in `FACTORY.machines`): `sim.dsLink` on the machine before (asked first
  by `Station.dsReady()`) is the next machine's `readyOut` through your contact, open while the cable is unplugged
  (`line.links.cut[id]`, `LINK.pull(m, id, out)`); `m.hsIn` (the link in) and `m.hsOut` (the link out) on both machines.
  The panel's 24 V view unplugs or plugs each link cable at that machine (Free play; on a shift only plug back), the prints
  get sheet "Line links" (a sheet's number is its place in the set now: `numOf`), the machine's readout gets "Handshake
  in" and "Handshake out", and the job board a "Line links" row.

Tests: run-all group `links6a` (`plc-factory-tests/link-checks.js`) and the browser part `link`.

Not in 6a: links over EtherNet/IP (produced and consumed tags, Part 6b), the timed line run on OEE (Part 6c), link
breakdowns on a shift (Part 7). Checked: EN 50005 contact numbering (11/12/14, 21/22/24, A1/A2 on a 2-changeover relay).

### Links over EtherNet/IP (Part 6b)

A link can go over your network instead of a cable ("How it goes" in Link the line). The next machine's controller
produces a tag and the machine before's consumes it, named by the line standard after the producer: `LINK.HS_NAME`
(`Rinser_HS`, `Filler_HS`, `Capper_HS`, `Labeler_HS`, `CasePacker_HS`, `Palletizer_HS`), controller scope, the same data
type both ends, RPI `LINK.RPI` (20 ms). No cable: the machine before's I:0/7 has nothing on it (`sim.dsNet`).

```json
{ "links": { "filler": { "via": "net", "type": "hs", "tree": "10.10.20.14" }, "unscrambler": { "c": "11-14", "cable": "c4" } } }
```

- `via: "net"` keeps `type` (`LINK.HS_TYPES`: `hs` = the UDT HANDSHAKE, ConnectionStatus : CONNECTION_STATUS first, then
  Ready : BOOL; `dint` = a plain DINT, bit 0 = Ready) and `tree` (the producer's address in the consumer's I/O tree);
  `normSys` drops `c` and `cable` for it, and `type` and `tree` for a cable link.
- Checks (`LINK.netChecks`): your network in service (`NET.inService`), both machines built by you (`f.installed`: only
  they get your own programs), the type, a good address. `testKey` and `at` add your network's key (its installed plan +
  its ctx key) when any link goes over it: a network change takes the links out of service.
- The loop check over the network (`LINK.netLoopOf`, steps `LINK.netStepsOf(l, type)`): the connection first,
  `NET.consumeOpen(f, ut, dt, tree, o)` = `open()` from the consumer's A1 to the address, wanting the producer's A1
  (16#0204 nobody or another subnet, another controller "produces no <tag>", 16#0114 another kind of device; then
  nothing else is checked). Then: Ready forced on in RUN (feed), forced off, PROG (RunMode 0, Ready holds 1), locked out
  (`o.dead`: ConnectionFaulted 1, Ready and RunMode hold), the producer's A1 out (`o.cut`). Each step reads Ready,
  RunMode, ConnectionFaulted; "feed" = Ready and RunMode and not ConnectionFaulted. A DINT reads bit 0 only, so steps 3-5
  fail and it never goes in service. Each step's `read` fills the planner's loop check sheet.
- In service (`LINK.attach`): the consumer's `m.io` gets `<Name>_HS.Ready`, `.ConnectionStatus.RunMode`,
  `.ConnectionStatus.ConnectionFaulted` (`hs: 'cons'`), its I:0/7 entry `unwired`; the producer's gets `<Name>_HS.Ready`
  (`hs: 'prod'`) (`LINK.hsIo`). `m.hsIn`/`m.hsOut` carry `{ via: 'net', name, type, tree, rpi, uIp, dIp, rt }`;
  `sim.dsLink` is what the consumer gets (for the HMI's blocked/starved). `LINK.tick(M, dt)` runs once a scan before the
  controllers scan (main.js): the connection runs while both A1 cables are in and the producer has power; lost after
  `NET.TIMEOUT` (16#0203, then 16#0204), back after `NET.RETRY`. While it runs the consumer gets `plc.produced(name)`
  and RunMode = the producer in RUN; from the moment it drops nothing new comes (`plc.consume(name, { ready, run,
  faulted })`). The consumer's I/O tree (`NET.status`) lists the producer's controller; the readout, Controller Tags,
  the ladder pickers, the timeline (`run.hs`) and the prints (sheet "Line links": `linkNetDraw`; sheet "Network": the
  tree row, produced and consumed) show it.
- The engine (`plc.js`): the tag is the internal id (`HS_RE`, `isHsBit`, `typeOf` BOOL); `configure` makes them contacts
  and the produced Ready an output (`HS`: `{ name, dir, type, from }`); `write` sets `HP` (what this controller produces,
  any mode), `readInputs` copies `fieldH` into `HC`; a consumed tag never connected reads ConnectionFaulted 1. `verify`
  warns: a handshake tag the controller doesn't have, nothing writes the produced Ready, nothing reads the consumed Ready,
  Ready read without RunMode and ConnectionFaulted, a contact on an `unwired` terminal.
- Your programs (`progs.js`): `PROGS.hsOf(f, t)` = `LINK.hsOf`, `{ cons, prod }`. `progKey` adds `|hs:c=<name>,p=<name>`
  (prune reason `hs`). `benchIo(io, drives, hs)` adds the tags; run 1 (`basics(io, type, mods, hs)`) for a consumer:
  Ready 0, RunMode 0 with Ready 1, ConnectionFaulted 1 with the rest held: the belt waits each time and runs again on its
  own; for a producer the READY checks read `<Name>_HS.Ready`. The job runs feed the consumed tag from `dsHold`
  (`tap.inputs`). The answer: `linkAware` (DS_OK = Ready, RunMode, not ConnectionFaulted, in place of every DS_READY;
  `<Name>_HS.Ready` on a rung after READY's).

Tests: run-all group `links6b` (`plc-factory-tests/link6b-checks.js`) and the browser part `link6b`.

Not in 6b: heartbeats, unicast/multicast and RPI choices, safety over the network (CIP Safety). Checked (Rockwell):
produced/consumed tags are controller scope with matching data types, the consumed RPI sets the update rate, they can't
be bridged over two networks, the connection status is a CONNECTION_STATUS first member (RunMode, ConnectionFaulted).
Not verified: what RunMode does once the connection is lost (the game holds it with the data).

### UCP-1 on your network (Part 6c)

Once UCP-1's panel is in service it joins your network like a machine: `NET.ctxOf` adds `{ t: 'utilities', name:
'UCP-1', util: true }` (the plan's row, the switch ports, the cables, the commissioning test), `NET.suggest` gives its
A1 the line network's `.30` (10.10.20.30), its A2 the usual machine network with its door HMI. In play (`NET.attach`,
`m.kind === 'utility'` too) it has the `hmi` and `tile` connections: the central HMI shows a UCP-1 tile after the line
(`hmi.js utilTile`, the first rows of its own screen, a back button on its screen), and its alarms join the central list
while the tile is connected. Not on your network: a note says the central HMI can't show it. Its A1 out: the tile says
No comms, its door HMI still talks.

### The acceptance run and production (Part 6c)

One shift (`FACTORY.SHIFT_S`, 15 min of play) at your target rate, started from the central HMI ("Acceptance run": it
stocks every machine's supply and presses Start line), measured at the filler, the key machine (`js/accept.js`,
`PLCF.ACCEPT`, DOM-free; `main.js` ticks it every scan, `P.game.scanFor(secs)` runs scans without frames for the tests).

- The filler's state (`keyState`): running while a valve fills or an empty bottle is on its way to one; starved once it
  has no empty bottle (the filled ones queued on its outfeed don't count); blocked when it holds them because the next
  machine is not ready; down for a reason at the machine (`downWhy`: locked out, disconnect off, faulted, PROG, safety
  open or waiting for RESET, jammed, a supply empty, the red light). Any other machine: `stateOf`.
- A wait of `STOP_S` (10 s) or more is a stop. Its cause follows the line from the filler (upstream when starved,
  downstream when blocked) to the first machine that is down or stopped (`causeOf`); a stop that had such a machine is
  named after it even when the refill after it took longer ("running, but not feeding fast enough" names a stop only
  when nothing was down). Before the first bottle on a cold line: "Start-up: the first bottles on their way".
- Counting: a bottle counts when the filler checks it (valve 1 + 0.5 m); bad when filled outside `BOTTLE.TOL`, filled
  with the drink outside QA's 2-6 °C (with your product piping), or later rejected by the camera, dropped or crushed.
  Bottles filled before the run (`accRun 0`) don't count.
- OEE = A x P x Q: A = run / planned (planned = the time so far), P = takt x filled / run (at most 1), Q = good / filled.
  Pass at `PASS` (85%).
- Save: `save.factory.accept = { at, pass, oee, a, p, q, filled, good, target, rate, T, stopT, shortT, causes: [{ why, d,
  n }] (top 4), bad: { weight, temp, rej, drop, crush }, left: [...] }` (`ACCEPT.lines` rebuilds the report) and, when it
  passed with no `blockers` (the job board's `warm` rows, a layout change only planned aside), `save.factory.prod =
  { at, key, oee }`. `prodKey` hashes the layout, the builds, the rate and size, and every system's installed plan and
  test stamp (pipes, panels, power, safety, network, links, programs). `boot(f)` at the boot and every 2 s in play: a
  key that changed or a blocker takes the factory out of production (a toast and the central HMI's alarm list say
  why); a change during a run stops it. The job board's row "Production" (`ACCEPT.row`) and the report count what is
  still temporary now, not when the run ended.

Tests: run-all group `accept6c` (`plc-factory-tests/accept-checks.js`, with `yours.js`: a factory with everything yours
through each module's API) and the browser part `accept`.

Not in 6c: the run's speed losses split by machine, a quality hold on the bottles of a stop, DIN 8782's own terms and
limits for a line acceptance (the standard is not public).

### The filler-capper monoblock (Part 6d)

Plan it can put the filler and the capper on one frame over one belt, run by one PLC: "Fill and cap" in the planner's
side panel (`data-mono`). The line is then a list of six machines instead of seven.

- Type `fillcap` (`BOTTLE.NAMES.fillcap` "Filler-capper"). Machine ids are fixed per type (`BOTTLE.NUM`: unscrambler 1 to
  palletizer 7, fillcap 8), so `f8` is always the monoblock and no id ever changes type. `BOTTLE.KINDS` = the seven
  `TYPES` + `fillcap` (save keys, membership); `BOTTLE.fills(t)` / `caps(t)` say which types fill or cap.
- `save.factory.layout.mono` (and `plan.mono`): `FACTORY.types(f, L)` lists the line's types in order (with mono the
  filler becomes `fillcap` and the capper drops out); `lineTypes(f)` for counts, `nWord(n)` for "All six". `catalog(f,
  L)` entries carry `num`; the monoblock's step is `MONO_STEP` (`id 'fill'`, `ids ['fill', 'cap']`, "Fill and cap").
  `setMono(L, on)` takes the capper's spot out of the layout (or puts an empty one back); `normLayout` keeps mono only
  for a six-machine layout. `emptyLayout(n, mono)`, `suggest(f, mono)`, `idOf(type)`.
- Heads (`BOTTLE.FC = { F: 1.6, C: 3.3 }`): the fill valve over its scale at F and the capping chuck with its cap bowl
  at C, on one belt section. Both index: PE_FILL stops a bottle under the valve, PE_CAP under the chuck.
- I/O (`BOTTLE.IO.fillcap`): I:0/2 PE_FILL, I:0/3 SIZE_1L, I:0/4 PE_CAP, I:0/5 CAP_OK, I:0/6 TORQUE_OK, I:1.0 WEIGHT; O:0/1
  FILL, O:0/2 CHUCK; B3:0/1 FULL, B3:0/2 CAPPED. `logix.js RANGES.fillcap` scales WEIGHT 0-2000 g.
- Engine: the filler and capper steps are `fillStep(s, dt, O, air, L, heads, who)` and `capStep(...)`, with heads
  `[{ k, x, out }]`; the monoblock calls both (out 1 at F, out 2 at C, or the build's `hx` / `hx2`). `util.js fillerSt`
  and every "the filler" lookup (piping, sump, air, net VB1, accept) take the filler or the monoblock.
- Program (`BOTTLE.program('fillcap')`): the belt runs unless a bottle waits under a head that is still working (two
  series branches); FULL latches at WEIGHT >= 525 g (1025 g for 1 L) and FILL runs until it; CHUCK needs CAP_OK and runs
  until TORQUE_OK or T4:0 (2 s); amber while running with DS_READY or CAP_OK off.
- Work order WO-8801 "One belt, two heads" (`BOTTLE.WO.fillcap`, starter fills only): 50 s bench, at least 8 through,
  fill within 3%, capped tight.
- Machine builder: `MK.HEADS.fillcap` (fill valve x 1.6 in 0.6-3.6, chuck x2 3.3 in 1.2-4.4, x2 >= x + `gap2` 0.6);
  `build.head.x2`; jobs PE_FILL (empty bottle) and PE_CAP (full bottle); `MK.headX(b, job)` and `pointOf(H, job)` measure
  each eye against its own head; the bench test (60 s, five checks) records stops for out 1 and out 2 apart. The builder
  draws both heads with their own handles (`data-head="1"`, `"2"`).
- Rates (Node, measured after 120 s of line): two machines 453 a shift at 500 mL, 378 at 1 L; the monoblock 450 and 360
  (`FACTORY.lineTop`, `TOPS.mono`). Where the chuck sits does not change the rate.
- Everything per machine follows `lineTypes`: panels, power, safety (`safe.js GUARDED` + a guard door at the chuck),
  network ("Filler-capper controller", VB1 on its fill column), links (`FillerCapper_HS`), programs (`progs.js`, WO-9181)
  and the acceptance run's key machine (`ACCEPT.keyName(kt)`, `keyOf(f)`; `accept.kt`).

Tests: run-all group `mono6d` (`plc-factory-tests/mono-checks.js`) and the browser part `mono`.

Not in 6d: rotary monoblocks (many valves on a turret), a rinser in the same frame (a "tribloc"), the custom transfer,
diverter and sorter machines (Part 6e).

### The accumulation table (Part 6e)

Plan it can put an accumulation table between two machines of the line: "Between machines" in the planner's side panel
(`#fp-accum`: None, or after one of the machines). The line is then a list of eight machines (seven with the monoblock).

- Type `accum` (`BOTTLE.NAMES.accum` "Accumulation table", `NUM.accum` 9, so `f9`). `BOTTLE.KINDS` = the seven `TYPES` +
  `fillcap` + `accum`. `BOTTLE.EXTRAS` lists the machines that go between others; `BOTTLE.AFTER.accum` the types it may
  follow (not the palletizer). `BOTTLE.TBL = { IN: 1.2, OUT: 3.8, T: 4, CAP }`: the table from 1.20 m to 3.80 m on its
  frame; a bottle needs T seconds to cross; it holds `CAP[small|large][500|1000]` bottles (60/40, 150/100).
- `save.factory.layout.extra = { accum: <type it follows> }` (and `plan.extra`). `FACTORY.typesOf(L)` inserts it after that
  type (`sameStep`: after the filler or the capper means after the monoblock when mono is on); `setExtra(L, 'accum',
  after | null)` and `setMono(L, on)` both go through `reshape(L, shape)`: every machine keeps its spot, a new one waits
  to be placed, a link keeps its route pick only while it joins the same two spots. `extraOf(L)`; `normLayout` keeps
  mono and extra; `norm` drops the extra (then mono) when a save's spots don't fit its shape. `emptyLayout(n, shape)` and
  `suggest(f, shape)` take a layout (or `true` for the monoblock): `suggest` gives the first 6, 7 or 8 spots of one S
  (`S_SPOTS`), which validates for every table position. The table's catalog step is `ACCUM_STEP` (`id 'buffer'`, `ids
  []`: it marks no product step done); `air: false`.
- I/O (`BOTTLE.IO.accum`): I:0/2 PE_FULL, I:0/3 PE_LOW, O:0/0 CONV (its belts), O:0/1 TABLE (the table drive M2), B3:0/1
  TBL_FULL, plus the usual START/STOP/DS_READY/READY/lights.
- Engine (`DEFS.accum`): with TABLE on, a bottle reaching IN goes onto the table (`state 'table'`, out of `line.items`,
  into `s.tq`); the oldest that has crossed for T s goes back onto the belt at OUT when there is room (first in, first
  out: `s.outOrder`). A bottle at IN waits while TABLE is off or the table is full (`hold`). The table fills from the
  discharge back, so an eye over it at x sees the crowd at `C x (OUT - x) / (OUT - IN)` bottles, and flickers within 2 of
  that count while bottles move on or off (`tableEye`; a device you placed must see the bottle there, `MK.seesItem`,
  with a retro eye counted as seeing a crowd). Line pressure: the table full, 5 or more bottles standing on its infeed,
  and the machine before still running (on a bench: READY on) for 2.5 s knocks one over (`s.tipped`, `stats.dropped`,
  an event). `s.tookHeld` counts bottles taken while DS_READY was off; `s.rdyN` counts READY changes.
- Program (`BOTTLE.program('accum')`): CONV and TABLE on RUN (not DS_READY); TON T4:0 1000 ms on PE_FULL and T4:1 3000
  ms on its inverse latch and unlatch TBL_FULL; READY = RUN and not TBL_FULL. `{ starter: true }`: the belts on RUN and
  DS_READY (a plain conveyor's habit); `{ raw: true }`: READY straight off PE_FULL (no timers).
- Work order WO-8901 "Keep the filler running while the labeler is down" (`BOTTLE.WO.accum`): 130 s bench, feed 48 a
  minute that stops while READY is off (`PK.bench(..., { ready: true })`), the next machine held from 10 s to 90 s.
  Checks: took at least 15 while held; none fell over; READY changed at most 6 times; at least 30 out, in order; at most
  8 left on the table at the end. The starter takes none, raw chatters (about 27 changes), READY never off tips bottles.
- Machine builder: `MK.HEADS.accum` (fixed, x 1.2) with `MK.MODELS.accum` std (small, $26,000) and `large` ($41,000);
  `runtime().model` is the head model's id. Jobs PE_FULL (need) and PE_LOW; the maker's drawing has clear-object eyes at
  1.5 and 3.6 m. `MK.fullAt(b, x, size)` gives the count READY goes off at; the drawing note and the failed test's
  explanation say it (fail below a quarter of the table, a note at the very end). The bench feed for the table (`FEED.accum`,
  1 m apart) stops while READY is off; eyes over the table are not counted as "never came on". The builder draws the
  table with count marks and, in a replay, the crowd (`frame.tq`).
- Your own program (`progs.js`, WO-9191): the basics run checks the table keeps running while the next machine is not
  ready and READY stays on; `nextName(f, type)` names the machine after each one on your line.
- 480 V: the table drive M2 is `PWR.TABLE_M2` (1/2 hp, FLC 1.1 A at 460 V, O:0/1; `motorDef(type, ld)`, `loadsOf(type)`);
  `BOTTLE.LOADS('accum')` has K2/OL2 "TABLE DRIVE". A drive on the network names it "table drive" and its BOOL
  `TABLE_RUN`. Network: 9 controllers + the central HMI + the laptop need 11 ports, so the suggested line switch is the
  `bms20` (Stratix 5700 1783-BMS20CGL, 16 Fast Ethernet + 2 Gigabit combo ports) when the `bms10` is too small. Links:
  `AccumTable_HS`. Not guarded, no air.
- 3D: the slat deck, side guides and discharge funnel, the M2 motor, the crowd from `s.tq` (`view.tbl`). HUD rows: on
  the table n of C, the table drive, fallen over.

Tests: run-all group `accum6e` (`plc-factory-tests/accum-checks.js`) and the browser part `accum`.

Not in 6e: the reject diverter with a checkweigher and the sorter (Part 6f), a bi-directional side table (off the line).

### The checkweigher and the two-way sorter (Part 6f)

Plan it can put a checkweigher after the capper, the monoblock or the labeler ("Between machines", `#fp-checkw`). With the
accumulation table after the same machine, the checkweigher comes first. A line can have nine machines.

- Type `checkw` (`BOTTLE.NAMES.checkw` "Checkweigher", `NUM.checkw` 10, so `f10`). `BOTTLE.EXTRAS = ['accum', 'checkw']`,
  `AFTER.checkw = ['capper', 'fillcap', 'blabeler']`. Catalog step `CHECKW_STEP` (`id 'check'`, "Check weight"); `air: true`.
  `save.factory.layout.extra.checkw = <type it follows>`, through `setExtra(L, 'checkw', t)` like the table. `S_SPOTS` has a
  ninth spot (27, 17).
- `BOTTLE.CW = { W0 1.6, W1 1.9, GAP 0.3, ENC 0.05, TAU 0.015, SETTLE 100, LIM, BIN 30, CONF, EYE 1.72, PU 2.2, PU2 2.5 }`: the
  weigh belt from 1.60 to 1.90 m, bottles spaced at least 30 cm (`s.gap`), one encoder pulse per 5 cm, the load cell's
  filter, 100 ms to settle, limits `LIM[1000] = [995, 1055]` and `LIM[500] = [510, 540]` g (gross: 25 g of bottle + fill;
  `grams(b)`, `wClass(b)` under/over/ok), 30 bottles a bin. The load cell reads the fraction of each bottle that stands on
  the weigh belt (`I:1.0`, g).
- I/O (`BOTTLE.IO.checkw`): I:0/2 PE_WEIGH, I:0/3 SIZE_1L, I:0/4 ENC_PULSE, I:0/5 PE_CONFIRM (the bin's chute), I:0/6
  BIN_FULL, I:0/8 BIN_LOCKED (door switch), I:0/9 AIR_OK, I:1.0 WEIGHT; O:0/1 REJECT; B3:0/1 W_ONS, B3:0/2 BAD, B3:0/4
  REJ_FAULT, B3:0/5 REJ_WAIT, B3:0/7 P_ONS, B3:1 TRACK. `ioFor('checkw', 2)` (the sorter) adds O:0/2 REJECT2, B3:0/2 UNDER,
  B3:0/3 OVER, B3:0/6 W_ONS2, B3:0/8 P_ONS2 and B3:2 TRACK2.
- PLC: a second shift register `B3:2` (`TRACK2`, `plc.R2`, 16 bits) for the sorter; `BSL` takes B3:1 or B3:2.
- Engine (`DEFS.checkw`): pushers ramp out over 0.08 s and push a bottle at the 0.5 crossing within 6 cm (`s.pusher`,
  `s.pusher2`); a stuck valve (`flt.stuck`, `faults.stuck`, `s.stuck`) does not move. Counters `weighed`, `rejGood`,
  `rejBad`, `wrongBin`, `missed`, `badOut`, `overflow` (a push into a full bin drops the bottle on the floor). Each push
  into the bin makes PE_CONFIRM blink (`s.conf`). `refill` is the bin door: `doorT` 4 s unlocked, the bins emptied. Bench
  props: `holdOnBad` (the next machine stops for 4 s with a weighed bad bottle short of the pusher), `stopAfterMiss`.
- Program (`BOTTLE.program('checkw', o)`): the belt on RUN, DS_READY, not REJ_FAULT, not BIN_FULL, BIN_LOCKED and AIR_OK;
  TON T4:0 100 ms on PE_WEIGH, then weigh once (ONS) against the recipe's limits into BAD; BSL TRACK on ENC_PULSE with BAD
  as the source; REJECT on TRACK.k (`o.bit`, default 8); REJ_WAIT latched on REJECT's rising edge, unlatched by PE_CONFIRM;
  TON T4:1 500 ms on REJ_WAIT latches REJ_FAULT; START resets. `o.n === 2`: UNDER and OVER, TRACK2 and REJECT2 on bit
  `o.bit2` (default 14). `{ starter: true }`: a TON from the weighing to the pusher at full belt speed, nothing proven.
- Work order WO-9001 "Track every reject, and prove it" (`BOTTLE.WO.checkw`, from Quality): four runs on the bench (feed
  0.5 m apart, every 7th bottle under, every 11th over): the next machine stops with a bad bottle on its way (50 s), the
  pusher's valve sticks (30 s), the bin fills and is emptied (45 s), the air drops (20 s).
- Machine builder: `MK.HEADS.checkw` (fixed weigh belt at 1.6 m, $24,000) with `MK.MODELS.checkw` std and `sort` (two
  pushers, $31,000, jobs add REJECT2; the maker's REJECT2 at 2.5 m). `MK.weighBit(b, job)` is the bit that puts the pusher
  nearest the bottle (5 cm a bit, 1 to 15); `vendorProgram` passes it. Notes: `weighNote` (the eye too early: part of the
  bottle not on the belt yet when weighed), `pushNote` (over the weigh belt, no eye, too close, beyond 15 pulses, less
  than 20 cm from the other pusher). The commissioning test (48 s) holds the line from 12 to 24 s and sticks the valve at
  38 s.
- Your own program (`progs.js`, WO-9201). Air: `AIR.USE.checkw` (the pushers, 2 L/s each while out; 1 reject in 25 for
  the air test). Links `Checkweigher_HS`; acceptance name "checkweigher". MSB-1 has 18 feeder spaces (`PWR.SPACES`,
  `FACTORY.MSB.feeders`: 6 a section), since nine machines and the utilities need 13.
- 3D: the weigh belt on its load cell, the encoder wheel, for each pusher a locked bin with its confirmation eye, bin-full
  eye, door lamp and a fill bar (`view.cw`). HUD rows: recipe, scale, weighed, the bins, the door, bad bottles past.

Tests: run-all group `checkw6f` (`plc-factory-tests/checkw-checks.js`) and the browser part `checkw`.

Not in 6f: a metal detector, a reject with an air blast or a flipper arm, statistics (mean, standard deviation, the
average-fill rules) on the HMI.

### Shifts in your factory (Part 7a)

- The menu's "Start a shift" opens in your factory once the line is in production: `save.factory.prod` with
  `prod.key === ACCEPT.prodKey(f)` and nothing temporary (`ACCEPT.blockers(f)` empty). main.js checks the same at boot;
  a shift that no longer qualifies falls back to Free play (`profiles.setMode('free')`).
- `ACCEPT.prodKey` sorts `f.installed` by type (since 7a): the save is read back in its own order, and a machine between
  others is installed out of it, so the key used to change on every reload.
- On a shift every machine runs `m.good`: your program where it is in service (`progs.js`), else the maker's.
- The calls (`shift.js`, `SH.pool` lists them): `BOTTLE.factoryFaults(machines)`. The bottling plant's `FAULTS` move
  from their cell (b1..b7 in `BOTTLE.TYPES` order) onto your machine of that type, id `<machine id>-<name>` (f3-drift),
  `from` = the original id; the monoblock takes the filler's and the capper's; a breakdown whose part the type lacks is
  left out, and so is the handshake wire when the handshake runs over EtherNet/IP. `BOTTLE.FAULTS_X` adds the table's
  (`fulleye`: knocked off its mark, PE_FULL always on, `flt.fullAim`; fix fulleye adjust) and the checkweigher's
  (`stuck`: the pusher's valve, `flt.stuck`; `confeye`: the confirmation eye, `flt.confEye`; `tare`: the scale reads 30 g,
  `flt.tare`, no lockout). `stuck` and `confeye` also set `s.shortNext = 2`: the next two bottles into the checkweigher
  are 70 g short, so the call has a reject to miss. Plus your machines' 24 V and 480 V faults and their safety faults,
  as on the plant shifts.
- The operator empties a checkweigher bin that is nearly full, unless a call on that machine is open.

Tests: run-all group `shift7a` (`plc-factory-tests/shift7a-checks.js`) and the browser part `shift7a`.

### Breakdowns in your utilities (Part 7b)

- UCP-1 (`u1`, kind `utility`) is a call cell on a shift in your factory: `UTIL.faults(m)` adds its breakdowns to the
  pool, and its 24 V wiring faults (`WR.circuitFaults`) join like any machine's. Its counters are the line's
  (`PACK.counters`), so its call closes once the line makes good cases again. `UTIL.parts(m)` is `faults.PARTS.u1`
  (factory.js sets it when UCP-1 attaches): `pump:<id>`, `comp:<id>`, `tt:<TT>`, `tv:<HX>`, `xv:<id>`.
- Lockout points: `m.lotoPts[<pump or compressor id>] = { power, lock, who, tried }` (`UTIL.lotoPt`). A breakdown with
  `loto` locks out there, not at `m.loto`; `noLockout` needs none. `Cell.step` passes them on: `rt.ctl.off[id]` (piping:
  the pump's motor can't run, in Hand or Auto) and `air.lockout(id, on)` (the compressor doesn't run; UCP-1 sees its
  fault contact open). shift.js: `work(m, pt)`, the loto panel `{ kind: 'loto', m, pt }`, `shiftUI.loto(m, pt)` and
  `shiftUI.tryOut(m, pt)` (the pump's Hand-Off-Auto or the compressor's switch with the disconnect off). The pipe hall
  draws each starter's disconnect under its switch (`pd:<id>`) and the spots `pi:` (pump), `ti:` (temperature
  transmitter), `vi:` (TV positioner); the compressor room `cd:` and `ci:`; utilhall.js gives UCP-1 a main disconnect.
- Hooks: piping runtime `rt.flt.slip[id]` (the motor turns, the pump doesn't: `rt.motor[id]` on, `st.run[id]` off; the
  starter's aux contact follows the motor); air plant `c.hot` (heat +1/s while making air, a latched shutdown `c.latch`
  at 120, reset by its switch Off then Auto), `c.lock`, `rt.tDis(id)`; UCP-1 `flt.tTo[tt]` (a transmitter's error
  creeps to it at 0.04 °C/s, `flt.tOff` is where it is now), `flt.tvAir` (the positioner has signal but no air),
  `flt.zso[id]` (the open sensor stays off).
- A breakdown can have `ready(m)`: its call is announced once that is true (the drink warm, the compressor down), at the
  latest 240 s after it broke; `after` is what the tech does after the repair (the repair toast).

Tests: run-all group `utils7b` (`plc-factory-tests/utils7b-checks.js`; `yours.js` takes `opts.piping(s)` to add an
air-operated valve) and the browser part `shift7a`, which also runs `shift7b`.

### Breakdowns in your cables, network, drives and air (Part 7c)

- On a shift in your factory, shift.js adds `LINK.faults(M)`, `NET.faults(M)` and `AIR.faults(M)` to the pool (`SYSF`),
  at most one of each kind a shift (`hsbreak`, `readyburnt`, `netcable`, `bearing`, `airleak`): a link has two, and they
  would crowd out the rest. Their parts sit on the machine each is called on: factory.js merges `LINK.parts(m, M)`,
  `NET.parts(m)` and `AIR.parts(m)` into a new `faults.PARTS[m.id]` (the type's parts object is shared). They lock out at
  the machine's main disconnect (`m.loto`, with its air dumped).
- Handshake cables (on cables only, not the unscrambler's: its own breakdown covers it): `<u>-hsbreak` breaks a
  conductor at the machine before's terminals (`line.links.dmg[W]`; part `hs:<W>` there, fix `reterm`, also `cable`);
  `<d>-readyburnt` burns the next machine's READY relay contact (`line.links.burnt[W]`: its coil pulls in, a NO contact
  stays open; part `ready:<W>` there, fix `relay`). `LINK.state` returns `dmg` and `burnt`.
- Network: `<m>-netcable-<dev>` crushes a device's patch cable (`m.net.dmg[dev]`: `NET.isUp` and the link lights treat it
  like a pulled cable, but `NET.pulled` is false and plugging it in does nothing; part `net:<dev>`, fix `cable`). A
  module set to fault the controller faults it; the repair note says PROG and back to RUN. `<m>-bearing-<VFD>` (only a
  drive on EtherNet/IP, `m.drv`) sets `d.brg`: `NET.drives` trips it F007 after `BRG_S` (4 s) of turning, every time it
  is cleared, until a new bearing (part `drv:<VFD>`, fix `bearing`; `drive` and `p033` are wrong).
- Air: `<m>-airleak` (checkweigher, capper, monoblock, case packer) leaks `LEAK_Q` 10 L/s after the machine's regulator
  (`rt.leak[type]`): its pressure sags `LEAK_SAG` 0.17 bar per L/s (about 3.8 bar), so AIR_OK goes off, the chuck slips
  or the vacuum is weak. The low-air message names the hiss. Part `air:manifold`, fix `fitting`. Not the rinser: its
  program only shuts the air knife, and the unrinsed bottles show as bad cases minutes later, after the table.
- Where to look: on a shift the cabinet lists `Look at:` buttons for `hs:`/`ready:` (the I/O view) and `net:`/`drv:` (the
  network view), which close the cabinet and open the part (`data-a="look:<part>"`); the air hall puts a spot `ai:<type>`
  on each machine's filter-regulator (on a shift the part, else its gauge in a toast).

Tests: run-all group `sys7c` (`plc-factory-tests/sys7c-checks.js`; `yours.js` takes `opts.power(sw, ctx, PWR)` to put
drives on EtherNet/IP) and the browser part `shift7a`, which also runs `shift7c`.

### Your skills (Part 7d)

- `js/skills.js` (`PLCF.SKILLS`, DOM-free): 16 skills in 5 areas (`AREAS`, `ALL`). A skill is proven by a test passed or
  a breakdown fixed on a shift. The record is the player's, in the save:
  `save.skills = { v: 1, test: { <skill>: { <key>: { at, what } } }, fix: { <skill>: { n, last: { at, where, what, plant, level, hint } } } }`,
  so clearing a job or a new factory keeps it ("Reset progress" wipes it with the rest of the save).
- `SKILLS.scan(save)` notes the tests the save shows (main.js `persist()` calls it every save): your machine builds
  (`f.tests`), piping, sump and air (`f.pipes.*.test`), control panels, the 480 V side (drives: a `vfd` branch in it),
  safety circuits, network, links (`.test.pass`), own programs (`f.progs[t].prog`), the acceptance run (`f.accept.pass`),
  UCP-1's TIC job (`save.m.u1.done['WO-U2']`) and own program, work orders closed on any machine (`save.m[*].done`),
  good shifts (`save.career.good`). Returns the skills proven for the first time.
- `SKILLS.kindOf(f)`: a breakdown's skill, by the end of its id after the cell id (`SUF`) and how it is fixed (a
  program fix is ladder logic); the 24 V circuit faults (`<cell>-I:0/1-...`), 480 V (`<cell>-pw<n>-...`) and safety
  (`<cell>-sf-...`) by their pattern. A new kind of breakdown needs its suffix in `SUF`, or it counts as machines
  (the `skills7d` checks fail on a hand-written one that isn't listed).
- shift.js: `work()` marks the machine's open call `unsafe` (hands in a live machine), `noTry` (no try-out) or `locked`;
  `closeCall` calls `SKILLS.fixed(save, f, { where, what, plant, level, hint, clean })`, clean = it needed a lockout and
  was locked, tried, not unsafe; that also proves lockout/tagout. The shift report lists the skills proven for the
  first time on that shift (`SH.newSkills` and a scan against `SH.skills0`).
- menu.js: screen `skills` ("Your skills" on the main menu and the pause menu, `.sk[data-skill=<id>]` rows).

Tests: run-all group `skills7d` (`plc-factory-tests/skills7d-checks.js`), the browser part `skills`, and the end of
`shift7c` (the call closes into your skills, the report).

## The ready-made plants' own switchboard and air (js/site.js)

Your factory has you plan its 480 V side, its air and UCP-1; a ready-made plant comes with them installed and running.
`js/site.js` (`PLCF.SITE`, DOM-free) keeps what each such plant has: one entry in `SITES` for each of the five.
They all share packaging.js's floor plan, so they share one hall.

- `SITES[id]`: `hall` (the shape of `FACTORY.HALL`: walls, `msb`, `comp`; `comp.east` adds an east wall to the compressor
  room, `air` is the header's height, 3.4 m if left out), `ucp` and `wo` (UCP-1's machine id and work order: its own in each
  plant, so each keeps its own program in the save), `rate` (900 over the seconds an item takes) and `sizes` for the air's demand, `pads` (compressors and dryer over what `AIR.suggest` picks).
- `use(id)` picks the plant (in the browser when the file loads, from the menu's choice; `null` for none). `hall()` is the
  active plant's hall, else `FACTORY.HALL`: air.js, factoryhall.js, airhall.js and utilhall.js build in whichever it is.
- `attach(MACHINES)` (main.js, before the saves are read): `line.air` (air.js `runtime`), `SITE.list` (the feeders),
  each machine's `mccFeed` for its prints, and UCP-1 as machine `bu1`, `ku1`, `au1`, `du1` or `wu1` (not `u1`, which main.js clears without a factory).
- Feeders `{ n, id, name, amps, awg, len, load, on, trip, short, lock, who }`: a machine's breaker is its panel's Q1 (`power.mainA`), a
  packaged unit's its MOP (`PWR.pkgPlate`), the cable by NEC 240.4(D) and 2% drop. `feederDo(n, 'off'|'on'|'lock'|'unlock', who)`.
- Lockout in two places: `wire(MACHINES)` turns `m.loto.power`, `lock` and `who` (and the compressors' `m.lotoPts`) into the
  sum of the machine's own disconnect (`m.loto.own`) and its feeder (`m.loto.fd`). With the feeder off, power.js has no
  voltage on the line side of DS1 either.
- Air each machine uses: `AIR.USE` by machine type; `low` is what the low-air message says goes wrong there, `act(st)` is air
  not tied to an output. What low air does: `Station.weakAir()` (under 4 bar) and `airK()` (cylinder speed) in packaging.js,
  used there and in the other plants' modules; without `line.air` (a bench) neither shows.
- UCP-1 (`UTIL.planAir`): each compressor's run and alarm contacts, the header's PT, the amber beacon BCN-1. Low air (under
  5.8 bar for 3 s) latches until RESET; a compressor fault lights it at once. WO-7901 to WO-7905 test it.
- In 3D: `buildSite()` in factoryhall.js; presses go through `cb.press('factory', ...)` as in your factory.
- Breakdowns on a shift (`faults(MACHINES)`, `parts(m)`; shift.js adds them to the plant's own, at most one of each kind a
  shift): the lead compressor's cooler and the header transmitter drifting low (util.js), a cracked fitting at a machine's
  valve manifold (air.js, `LEAK_ON`: the machines where it shows), a machine's feeder tripped on a chafed cable, and
  UCP-1's own wiring (wiring.js `utilitySymptom` words those calls).
- A tripped feeder: `trip` (the handle halfway; `off` resets it) and `short` (a cable fault past it: closing it trips it
  again). Its cable is locked out at the breaker itself: `breakerPt('F3')`, the call's `loto`. Its part is `feed:F3`,
  opened from MSB-1's feeder table on a shift ("Look at it"). The transmitter's part is `pt:PT-201`.
- A fault's `healthy(m)`, when it has one, must hold before its call closes (the controller reset, the alarm cleared).
- Tests: `run-all.js --only=site` and `--only=site4` (breakdowns), browser parts `site` and `shift`.

## Game loop

Each 10 ms tick, in this order:

1. `plc.setInputs(cell.inputs())`: copy field wiring into the PLC's input terminals. Analog machines also call `plc.setAnalog(PLCF.lx.ai(cell))`: the transmitters' 4-20 mA loop currents.
2. `plc.scan(10)`: read inputs into the input image, solve every rung top to bottom, outputs written to the output image.
3. `cell.applyOutputs(plc.O)`: output terminals drive the field devices (K1 contactor, stack lights).
4. `cell.step(0.01)`: physics.

Slow motion (editor Step buttons): that machine's tick is skipped and `plc.stepRung(10)` is called instead. It reads inputs when `stepIdx` is 0, solves one rung, and returns `{solved, done}`. When `done`, the game runs steps 3 and 4 once. Resuming finishes the partial scan first.

## Tags, internal ids and Logix addresses (step 5, part 4)

Every machine has a CompactLogix 5380 (5069-L320ER) with local 5069 I/O: slot 1 a 5069-IB16 (24 V DC sinking inputs), slot 2 a 5069-OB16 (24 V DC sourcing outputs), slot 3 a 5069-IF8 (4-20 mA analog in) and slot 4 a 5069-OF4 (analog out, configured 0-100 %). The player only sees tags and Logix addresses. The program JSON keeps short internal ids (the first version's SLC-like ids, so old saves stay valid):

| Internal id | Tag type | What the player sees |
|---|---|---|
| `I:0/n` | BOOL alias | its tag (START_PB), alias for `Local:1:I.Ptnn.Data` |
| `O:0/n` | BOOL alias | its tag (M1_RUN), alias for `Local:2:O.Ptnn.Data` |
| `IR:n` | REAL alias | `<tag>_RAW`, alias for `Local:3:I.Chnn.Data`: the transmitter's loop current in mA |
| `I:1.n` | REAL | the scaled value (°C, kg, %...) that the program works out from `IR:n` with a CPT |
| `O:1.n` | REAL alias | its tag (FIRE_RATE), alias for `Local:4:O.Chnn.Data`, 0-100 % |
| `B3:0/n` (n 0..15) | BOOL | its tag, or the spare `Bn` |
| `B3:1`, `B3:1/n` | DINT | TRACK (the shift register) and its bits TRACK.n |
| `T4:n` (n 0..7) | TIMER | TMRn or its tag. Members `.PRE` `.ACC` (ms), `.EN` `.TT` `.DN` (`T4:n/DN`, `T4:n.ACC`) |
| `C5:n` (n 0..7) | COUNTER | CTRn or its tag. Members `.PRE` `.ACC`, `.CU` `.CD` `.DN` |
| `N7:n` (n 0..7) | DINT | Nn or its tag |
| `F8:n` (n 0..7) | REAL | Fn or its tag |

`buildTags(io, user)` makes the tag database: the machine's I/O map (its drawings), a `_RAW` tag for every analog input, the spares, and the player's own tags. `tagOf(id)`, `idOf(name)` (a tag, a member like `TMR0.DN`, `TRACK.3`, or a Logix address), `logixAddr(id)`, `typeOf(id)` (BOOL, DINT, REAL, TIMER, COUNTER) go between them. A tag name starts with a letter, uses letters, digits and `_` (no `__`, no `_` at the end, up to 40), and cannot take a spare's name (`nameProblem(name)`).

`PLCF.lx.text(s, io)` turns any text written with internal ids (work orders, hints, calls, device descriptions) into tags and Logix addresses: "TEMP (I:1.0)" becomes "TEMP", "M1_RUN (O:0/0)" becomes "M1_RUN (Local:2:O.Pt00.Data)". With `{hw: true}` (3D labels, panel cards, prints, meter points) I/O becomes the card point (`Local:1:I.Pt03`, a second point on the same card just `Pt04`) and `I:1.n` its raw channel (`Local:3:I.Ch00`).

Cell 1 I/O map:

| Address | Tag | Field device |
|---|---|---|
| I:0/0 | START_PB | Green pushbutton, NO |
| I:0/1 | STOP_PB | Red pushbutton, NC (ON when not pressed) |
| I:0/2 | PE1 | Photo-eye, ON when blocked |
| I:0/3 | OL_OK | Overload aux contact, NC (ON when healthy) |
| O:0/0 | M1_RUN | Contactor K1 coil. Hardwired in series with the overload contact |
| O:0/1..3 | LT_GREEN, LT_AMBER, LT_RED | Stack light |

Cell 2 (pneumatic sorter) I/O map:

| Address | Tag | Field device |
|---|---|---|
| I:0/0 | START_PB | Pushbutton, NO |
| I:0/1 | STOP_PB | Pushbutton, NC |
| I:0/2 | PE_TALL | High photo-eye, only tall boxes break it |
| I:0/3 | PE_PUSH | Low photo-eye at the pusher |
| I:0/4 | CYL_RET | Reed switch, cylinder home |
| I:0/5 | CYL_EXT | Reed switch, cylinder out |
| I:0/6 | AIR_OK | Pressure switch |
| O:0/0 | CONV_RUN | Conveyor contactor K2 |
| O:0/1 | SOL_EXT | Valve solenoid Y1, spring return |
| O:0/2..3 | LT_GREEN, LT_RED | Stack light |

Sorter tests start with inputs `[0, 1, 0, 0, 1, 0, 1]`.

Cell 3 (palletizer) and Cell 4 (batch mixer) I/O maps are in `js/workorders.js` (`PAL_IO`, `MIX_IO`). The mixer's temperature transmitter reaches the PLC as loop current (`plc.setAnalog(PLCF.lx.ai(cell))`, read as TEMP_RAW) and the program's first rung scales it into TEMP (`I:1.0`).

## Program JSON

```json
{
  "version": 1,
  "rungs": [
    {
      "comment": "Start/stop with seal-in",
      "rows": [
        [ {"op":"XIC","addr":"I:0/0"}, {"op":"XIC","addr":"I:0/1"}, {"op":"XIC","addr":"I:0/3"}, null, null, null ],
        [ {"op":"XIC","addr":"O:0/0"}, null, null, null, null, null ]
      ],
      "links": [ [true, true, false, false, false, false, false] ],
      "out": {"op":"OTE","addr":"O:0/0","pre":0}
    }
  ]
}
```

- `rows`: a grid. Row 0 is the main line, rows 1..3 are branches. Every row has exactly 6 cells (`COLS`).
- A cell is `null`, `{"op":"WIRE"}`, `{"op":"XIC","addr":...}` (normally open, true when the bit is ON), `{"op":"XIO","addr":...}` (normally closed, true when the bit is OFF), or a compare `{"op":"GRT","addr":"I:1.0","k":65}`. Compare ops: GRT (>), LES (<), GEQ (>=), LEQ (<=), EQU (=), NEQ (!=); `addr` may also be `T4:n.ACC` or `C5:n.ACC`.
- `null` in row 0 is a straight wire. `null` in a branch row is an open circuit (nothing there).
- `links[k][b]` is a vertical line joining row `k` and row `k+1` at boundary `b`. Boundaries run 0..6: boundary 0 is the left edge of column 0, boundary 6 is the right edge of the last column. So `links` has `rows.length - 1` arrays, each 7 long.
- `out`: one output instruction per rung, fed from row 0 at boundary 6.
- `{"op":"ONS","addr":"B3:0/4"}` is a one-shot contact: true for one scan when the power reaching it goes from false to true. `addr` is its storage BOOL, which nothing else may use (`verify` warns).
- A compare's `k` may be a number or a numeric tag id (`"k":"N7:0"`).
- `tags` (optional): the player's own tags, `{ "<spare id>": {"tag": "BATCH_DONE", "desc": "..."} }`. Only spare ids (B3:0/n, T4:n, C5:n, N7:n, F8:n not in the I/O map) can be renamed.

## Solving a rung

```
power[row] = (row == 0)               // left rail feeds row 0 only
merge(boundary 0)
for c in 0..5:
    for each row: power[row] = power[row] AND passes(cell[row][c])
    merge(boundary c+1)
rungTrue = power[0]
execute(out, rungTrue)
```

`merge(b)`: rows joined by a chain of links at boundary `b` all take the OR of their power.

## Output instructions

| op | Behaviour each scan |
|---|---|
| OTE | bit = rungTrue |
| OTL | if rungTrue: bit = 1 |
| OTU | if rungTrue: bit = 0 |
| TON | true: EN=1, acc += dt until acc >= pre, then DN=1; TT = EN and not DN. false: all bits 0, acc = 0 |
| TOF | true: EN=1, DN=1, acc=0. false: EN=0; while DN, acc += dt and TT=1; at pre, DN=0, TT=0 |
| RTO | Retentive timer: times like a TON while true, but keeps `acc` (and DN) when the rung goes false. Only a RES clears it |
| CTU | acc += 1 on a false-to-true change of the rung. DN = acc >= pre. Keeps its value until RES |
| CTD | acc -= 1 on a false-to-true change of the rung (sets CD). DN = acc >= pre. A CTU and a CTD may share one counter |
| RES | if rungTrue: reset the timer or counter named by `addr` (acc = 0, DN = 0) |
| BSL | Bit shift left on `B3:1` (16 bits, `B3:1/0`..`B3:1/15`). On a false-to-true change of the rung, every bit moves up one place (bit n goes to n+1, the top bit drops off) and bit 0 takes the value of `src` (a contact address). `pre` is the length shown in the editor. Only offered when the machine's I/O map has a `B3:1` key (Level 2 bottle labeler, Level 5 vision inspection) |
| MOV | While true, copies `src` (a numeric tag id) or, without `src`, the number `pre` into `addr` (any DINT or REAL tag: `O:1.n`, `I:1.n`, `N7:n`, `F8:n`). Keeps its value when the rung goes false |
| ADD SUB MUL DIV | While true, `addr` = `src` op `srcB`; each source is a numeric tag id or a number typed as text (`"4.0"` is a REAL, `"4"` a DINT). DIV by 0 makes a minor fault and leaves `addr` alone. With every operand a whole number (DINT tags or numbers without a point) and a DINT destination, DIV drops the fraction, as Logix does; a REAL result going into a DINT rounds (.5 to even) |
| CPT | While true, `addr` = the expression `expr`: numbers, numeric tag ids, `+ - * /` and brackets, stored with internal ids (`(IR:0 - 4.0) * (150.0 - 0.0) / (20.0 - 4.0) + 0.0`). `exprFromText(text)` turns what the player types (tag names) into this form; `exprText(expr)` turns it back. A result that is not a number makes a minor fault |
| PID | Control loop on the analog output `addr` (`O:1.n`). `src` is the process value (an analog input `I:1.n`), `pre` the setpoint, `kp` and `ki` the gains. Each scan: error = setpoint - PV; output = kp x error + integral, where integral += ki x error x dt (seconds), both clamped to 0-100 % (anti-windup). Rung false: output 0 and the integral resets. Only offered with an `O:1.n` key (Level 4 water plant) |

## Work order tests

A test is a list of steps run against a fresh PLC with 10 ms scans. Inputs start as `[START=0, STOP=1, PE1=0, OL_OK=1]`.

```json
{ "set": {"0": true}, "wait": 200, "expect": {"0": true}, "ok": "START runs the motor", "fail": "Pressing START did not turn on O:0/0." }
```

`set` changes input bits, `wait` scans for that many ms, `expect` checks output bits. The first failed check stops the test and shows its `fail` text.

Run tests (`kind: "run"`, used by cells 3 and 4) run the program against the real machine model for a number of seconds, with a timed `script` (button presses, a person entering the light curtain, injected faults like a stuck level switch), then `checks(sim)` returns `[passed, passText, failText]` rows. A test may hold several `runs`.

## The test timeline (step 5, part 5)

`runSimTest(program, test, Sim, { trace: true })`, `runTest(program, steps, init, { trace: true })` and the build bay's `runJob(program, job, layout, { trace: true })` also return `r.trace = { runs: [run, ...] }`: one record per run that was played (a test stops at its first failed run). The game always asks for it; the Node tests only in `run-all --only=trace`. Results are the same with and without it.

A run record (`trace.js`, `Recorder.end()`):

| Field | What it holds |
|---|---|
| `n`, `dt` | scans recorded, ms per scan (10). Sample `i` is the state right after the scan at `i * 10 ms`. |
| `program` | a copy of the tested program (the ladder view draws this one, not the editor's) |
| `sigs[]` | one per timeline row: `{ id, kind: bool / timer / counter / num, group: in / out / ana / tag, name, unit, v, d, pre, min, max, range, changed }`. `v` holds one value per scan (Uint8Array for BOOLs, Float32Array for numbers, the ACC of timers and counters); `d` is the .DN bit of timers and counters. Rows: every input and output of the machine, each analog channel as raw mA (`IR:n`) and scaled REAL (`I:1.n`), analog outputs, then every BOOL, TIMER, COUNTER, DINT and REAL tag the program uses (`trace.signals()`). |
| `field`, `ai` | what the PLC got from the field before each scan: input terminals packed in a Uint16Array, analog mA per channel in Float64Array |
| `keys` | a copy of the whole PLC memory (every field of the PLC object except `program` and `state`) before scans 0, 100, 200... |
| `fail` | `{ i, text, how }`: `broke` = the scan where the failed check last turned from passing to failing (the checks are evaluated every 0.1 s while the test runs), `end` = it never passed, so it is marked at the end of the run, `step` = a step test's failed expectation (with `addr`, the output it watched) |
| `marks` | step tests: every expectation `{ i, pass, text, addr }` |

`trace.plcAt(run, i)` returns a PLC exactly as it was right after scan `i`, power flow of every rung included: it restores the copy before `i` and runs the same program with the recorded field inputs (the PLC has no randomness and no clock of its own). It keeps its place, so stepping forward costs one scan. `run-all --only=trace` checks the replay against the recording for every work order test.

The live trend (`trend.js`) samples up to 8 pens of the connected machine after every scan (`trendUI.sample(m)` in the game loop and in slow motion) into a 60 s buffer. Pens are saved per machine in `save.m[id].pens`.

## Build bay machine files (step 3, part 5)

Exported from the build planner's Share tab. Logic lives in `js/buildcore.js` (DOM-free).

```json
{ "type": "plcfactory-machine", "v": 1, "job": "b1|b2|b3", "by": "Sam", "date": "YYYY-MM-DD",
  "layout": { "v": 1, "parts": [{ "uid": "motor", "type": "motor" }, { "uid": "pe1", "type": "pe", "slot": 7, "n": 1 }],
              "wires": { "pe1.sig": "I:0/5", "motor.k1": "O:0/0" } },
  "program": { "version": 1, "rungs": [ ... ] } }
```

- Part types: motor (always there), pbs, stack (fixed spots), pe, pusher, gate, dropper (in belt slots 0-11, 0.5 m apart, slot x = -2.75 + 0.5*slot).
- Wires map `uid.point` to a terminal. The I/O map (tags/descriptions) is generated from the wires, so prints and the editor follow the wiring.
- Belt 0.4 m/s. Gate plate 0.2 m past the slot centre, spring-up (ON lowers it). Pusher 0.25 s stroke, diverts if the box centre is within 0.15 m. Dropper: one part per rising edge, 0.5 s reload, 0.3 s fall, lands if the tote centre is within 0.25 m.

## Control wiring and the meter (step 5, part 2)

Every machine has a real 24 V DC control circuit, built by `js/wiring.js` from its I/O map (`m.io`, address to `{tag, desc}`), the same way the prints are drawn. The PLC, the machine model and the meter all read this one circuit: an input is ON only if enough current flows through the card's input, and an output's load only pulls in if it gets enough voltage. A breakdown changes one part of one loop, so what you measure is what the PLC sees.

```
PS1 + -> F2 (2 A) -> wire 200 -> field device -> field wire L -> X1-n -> panel wire L -> input I:0/k (3.3 kΩ) -> DC COM -> 0V
PS1 + -> F3 (4 A) -> wire 300 -> card VDC -> output O:0/k -> panel wire L -> X1-n -> field wire L -> coil / valve / lamp -> return -> 0V
```

Input loop `i` uses wire number `201+i`, output loop `i` uses `301+i`; X1 terminals are numbered in the same order as the prints. 3-wire sensors (photo-eyes, proxes, encoders, cameras, scanners, transmitters) take their own power: brown to wire 200, blue to 0V, black is the signal. Inputs set from the HMI over the network have no field wiring. Devices "in the next machine" or "in the robot controller" are wired from another panel, so their device-side repairs are a cable change only.

**Nodes** (where a meter lead can go): `PS+`, `0V`, `F2:L`, `200`, `F3:L`, `300`, `VDC`, `COM`; per input `L:p`, `L:o`, `L:n` (3-wire only), `Xn:f` (field wire end), `Xn` (X1 screw), `I:0/k:w` (wire end at the card), `I:0/k`; per output `O:0/k`, `O:0/k:w`, `Xn`, `Xn:f`, `L:a`, `L:b` (load terminals).

**Elements** (`{id, a, b, kind, r}`): `w:*` panel wires 0.02 Ω, `cab:L:p|o|n|a|b` field cables 0.6 Ω, `scr:Xn` / `scr:I:0/k` screws, `fuse:F2|F3`, `dev:L` device contact (switch), `sen:L` sensor electronics 1.8 kΩ, `in:I:0/k` input 3.3 kΩ, `out:O:0/k` output switch 0.25 Ω, `load:L` the load. Loads: contactor coil 96 Ω, relay coil 1440 Ω, solenoid 72 Ω, pilot light 1200 Ω, drive input 4.7 kΩ.

**Voltages**: supply 24.1 V (19.2 V when weak, dipping to 14.8 V under load). An input card channel switches on between 14 and 15.6 V (each channel differs a little). A coil pulls in at 16 V. A 3-wire sensor needs 10 V to work. A fuse blows after 0.3 s above 1.5 times its rating.

**Solver**: nodes joined by near-zero parts are merged, then the rest is solved as a conductance matrix (Gaussian elimination). Each scan solves every loop on its own against the bus voltages and keeps the result until the fault state changes, so the cost per scan is small. The meter does a full solve of the whole panel.

**Fault state** lives on the machine as `m.elec`:

```json
{ "cx": { "scr:X3": "open", "cab:203:o": "inter", "sen:205": "dead", "out:O:0/2": "stuck", "load:302": "short" },
  "f2": false, "f3": false, "psuLow": false }
```

`open` (broken wire, loose screw, burnt coil), `inter` (opens and closes at random: loose connector), `dead` (sensor or output that does nothing), `stuck` (output stuck on), `short` (cable crushed between +24V and 0V, or a shorted coil: the fuse blows). Older authored breakdowns still set `f2`, `f3`, `deadOut`, `flicker`, `short`, `psuLow`, and a few machine flags map onto circuit parts (`stopWire`, `dsWire` to the input screw, `solBurnt` / `coil` to the load).

**Meter**: `measure(m, red, black, 'V' | 'R')`. Volts between any two points. Ohms only with the machine locked out (otherwise it reads `LIVE`): it injects 1 A at the red lead and reads the voltage, `OL` when open, beeps under 10 Ω. Devices can be held by hand (`m.hold`) while measuring, so you can work a limit switch and watch the reading change.

**Circuit breakdowns**: `circuitFaults(m)` lists every useful breakdown on a machine: for each wired loop, a loose X1 screw, a broken field cable, a loose wire on the card, a loose connector (intermittent), a dead device, a failed input, a crushed cable that blows F2, a broken blue wire; for outputs, a loose X1 screw, a burnt coil, a loose card screw, a broken field wire or return, a dead output, a shorted coil that blows F3. Ids are `<machine>-<address>-<cause>`, with a `level` (1 Apprentice, 2 Technician, 3 Controls engineer) and a call text written from what the operator would see. Loops where a break would not stop production (lamps, spares, alarms, low-level switches, NO pushbuttons) are left out.

**Hints and repairs**: `nextHint(m, addr)` says where to measure next from the readings taken so far (supply, fuse, then half-splitting the loop), never the answer. `repairs(m, point)` lists the work you can do at a point (re-terminate a screw, replace a wire, cable, connector, device, fuse, card or the power supply); `repair(m, id)` does it and reports what it fixed. On a shift, repairs need a lockout and a wrong one costs points.

### The panel in 3D: 24 V side and 480 V side (js/panel3d.js)

- `cabinet.js` opens the 24 V and 480 V sides in 3D when the device can draw it; `localStorage plcfactory.panel3d = 'off'` keeps the flat
  drawing (its button, or `P.cabinet.set3d(false)`). The Safety and Network sides are still drawings. While it shows, main.js doesn't draw the hall.
- Nothing about the circuit lives in panel3d.js: points and wires come from `P.wiring.net(m)` (or panel.js for your own panel),
  readings and lead positions from meter.js. A lead on a node shows on the nearest of that node's screws (200 and 0V have several).
  A lead on a field point (`201:p`) shows where that device's cable leaves the panel.
- API: `show(ctx)` returns the element, `sync()` (4 times a second and after every action) updates lights, readings and leads and
  rebuilds the panel when its circuit or a visibly loose wire changes, `hide()` frees it, `probe()` is for the tests. `ctx` (cabinet.js
  `ctx3`) is all it knows about the game. It has its own WebGL renderer, kept between panels, and draws only when something changed.
- Units are cm on the plate. Wires leave a screw, follow ducts T, A, B, C (across) and VD (down), one lane each.
- A dragged probe touches a point after resting on it 110 ms, so passing over screws takes no reading. Lifting it clears that lead.
- 480 V side (`buildPower`): parts, points and wires come from `P.power.net(m)`, one column per branch: fuses or a breaker, the
  contactor, the overload or drive, then the load's terminal box below the enclosure. Brown, orange and yellow are L1, L2 and L3.
- With the dial on A the red lead becomes the clamp. It closes around the nearest wire that carries a `node`, and that node is what
  meter.js measures. A lead whose point isn't on the side being shown is lifted when you change sides.
- On a shift a live 480 V point without PPE only counts when you let go of the probe, so the warning comes once, not while passing by.
- Loose wires hang at Apprentice only; tracing a wire works at every level but Controls engineer.

## The 480 V side (step 5, part 2b)

`js/power.js` builds each machine's power circuit from the same load list the power sheet draws (`wiring.devices(m).loads`: `{k, ol, load, what, rating, out, heater, drive}`). One branch per load:

```
L1 L2 L3 (480 V, live even with DS1 off) -> DS1 -> Q1 -> power bus -> branch fuses FUn -> K main contacts 1-2, 3-4, 5-6
  -> OL heaters -> motor cable -> terminal box T1 T2 T3 -> windings (or heater elements in delta, or a drive's input)
bus L1, L2 -> FU1, FU2 (3 A) -> T1 primary H1-H2 480 V -> secondary X1-X2 120 V (X2 bonded to PE) -> PS1 (the 24 V supply)
```

The supply is a grounded wye: 480 V phase to phase, 277 V phase to ground. Full load amps come from the `FLA` in the rating, or from the NEC motor table by kW; fuses are sized 225 % of FLA for motors, 150 % for heaters and drives. Overload dials run from 0.5 to 1.6 times FLA and start at FLA.

**Nodes** start with `pw:` so they never clash with the 24 V points: `pw:L1-3` (DS1 line side), `pw:D1-3` (DS1 load side), `pw:B1-3` (Q1 load side), `pw:S1-3` and `pw:H1-3` (between the safety contactors KS1 and KS2, and after KS2: the bus that feeds the branch fuses, on every machine with a safety circuit; FU1 and FU2 stay on `pw:B`), `pw:PE`, `pw:C1`/`pw:C2` (bottoms of FU1/FU2), `pw:X1`/`pw:X2` (T1 secondary), and per branch `n` and phase `p`: `pw:Fn.p` (fuse bottom), `pw:Kn.p` (contactor load side), `pw:On.p` (overload out), `pw:Mn.p` (terminal box or drive input), `pw:Mn.G` (motor frame).

**Machine behaviour**: each scan, `outputs(m, o, dt)` takes the outputs the 24 V side energized and returns what the machine model should see. A motor turns only with all three phases; on two phases it keeps turning if it was already up to speed (drawing 1.73 times the current) or hums at locked-rotor current if it was stopped. An overload heats with the square of the current above its dial setting, trips at 40 (its 95-96 contact is in series with the coil, and opens the OL_OK input where one is wired), cools at 1.2 a second and can be reset below 20. A heater gives part of its heat with a phase or an element missing (`m.sim.heatFrac`). With FU1 or FU2 blown there is no 24 V at all. `inputs(m, raw)` opens the overload's input when it trips. `dt` 0 means just looking (no state changes).

**Fault state** lives on the machine as `m.pwr`:

```json
{ "cx": { "fu:FU4": "open", "k:1.2": "open", "k:2.1": "weld", "cab:1.3": "open", "wd:1.2": "open", "ht:2.b": "open" },
  "gnd": { "1": 2 }, "load": { "1": 2 }, "dial": { "1": 0.5 },
  "br": { "1": { "spd": 1, "heat": 12.5, "trip": false, "kin": true, "run": true, "hum": false, "I": [0.75, 0.75, 0.75], "frac": 1 } } }
```

**Meter**: `measure(m, red, black, mode)` with modes `V` (DC), `VAC`, `R` (ohms, power off only; `LIVE` otherwise) and `A` (clamp: the current in the conductor under the red lead). AC volts come from a phasor solve of the whole circuit; a 24 V point counts as ground. Live 480 V points need arc-flash PPE: in Free play a reminder, on a shift Apprentices are stopped and higher levels lose points. With the power off, a contactor can be pushed in by hand (`m.hold['K:n']`) to measure across its contacts.

**Power breakdowns**: `faults(m)` lists, per branch, a blown fuse (Apprentice), a burnt contactor pole, welded contacts, a broken conductor in the motor cable, an overload dial set too low, a dragging bearing (Technician), an open winding, a winding shorted to the frame that blows its fuse (Controls engineer); a burnt-out element for heaters; and FU1 blown (the whole machine dead). Ids are `<machine>-pw<n>-<cause>` and `<machine>-pw-fu1`. A low dial and a dragging bearing only trip a motor that runs most of the time, so they are only made on loads that are not in the `NOW_AND_THEN` list (run-all.js checks that list against a normal run).

**Hints and repairs**: `nextHint(m, 'pw:n' | 'pw:ctl')` walks the branch the way an electrician would: phase-to-phase at the fuse bottoms, across each fuse, a ground check, ohms across each contactor pole with the contactor held in, down to the terminal box, and the clamp to tell a high current (bearing) from a normal one (dial). `repairs(m, point)` and `repair(m, id)` (ids `pw-fuse:FUx`, `pw-k:n`, `pw-cable:n`, `pw-dial:n`, `pw-motor:n`, `pw-heater:n`) work like the 24 V ones; a motor or fuse change also clears a tripped overload's cause, but a tripped overload still needs its RESET in the panel.

## Safety circuits (step 5, part 3)

`js/safety.js` gives every machine (not the build bay) a hardwired safety circuit that works without the PLC, as on a real job.

- **Every machine**: E-stop ES1 (two NC contacts), blue reset RS1, safety contactors KS1 and KS2. Their main poles sit in series in each phase between Q1 and the branch fuses (`pw:S`, `pw:H` above); the control transformer is fed ahead of them, so the 24 V stays up. Machines with air also get a safety dump valve YS1, fed with KS2.
- **Training cells, packaging, bottling, bakery, water**: a Guardmaster GSR relay SR1. GSR SI (440R-S12R2) with the E-stop on input 1, or GSR DI (440R-D22R2) where there is also a guard switch GS1 (c6, d5) or a light curtain LC1 (c3) on input 2. Pulse test outputs S11/S21, inputs S12/S22 and S32/S42, monitored manual reset on S34 (a press of 0.25 to 3 s that acts as the button is let go), the KS1/KS2 mirror contacts in series with the reset, safety outputs 13-14 and 23-24 to the KS coils, the non-safety auxiliary Y32 to the PLC's I:0/15.
- **Car parts (a1-a6)**: a Compact GuardLogix 5380 (GLX1) with a 5069-IB8S (T0/T1 test outputs; In0/In1 E-stop, In2/In3 light curtain OSSDs on a2, In4 RESET, In5/In6 KS mirror feedback) and a 5069-OBV8S (Out0/Out1 to the KS coils). The safety task is modelled as DCS_ESTOP (equivalent, 50 ms discrepancy, manual restart, manual cold start: test the E-stop after power-up), DCS_LC (equivalent, auto cold start) and CROUT (negative feedback, 250 ms), with Rockwell's fault codes (DCS 16#4000 to 16#4003 and 16#20, CROUT 16#5006 to 16#500B). SAFETY_OK and SAFETY_FLT reach the standard PLC as I:0/15 and I:0/14.

Each scan (faults.js): `elecIn = wiring.inputs(power.inputs(safety.inputs(raw)))` and `elecOut = safety.outputs(power.outputs(wiring.outputs(out)))`. `safety.step(m, dt)` runs the relay or the safety task from the field devices (`field(m)`: E-stop, guard, curtain beams, RESET); `inputs()` writes SAFETY_OK (and SAFETY_FLT); `outputs()` switches off what the safety contactors feed directly; `ks(m)` tells power.js whether the KS poles are closed. State lives on `m.sf` (`cx` faults, `on`, `ks`, `coil`, the DCS/CROUT records `dE`, `dL`, `cr`, `status15`...). A level starts warm (circuit made); a bench copy (`m.sfCold`) starts cold. Settings come from `cfgOf(m)`: `m.sfCfg`, or `DEF.gsr` / `DEF.glx`.

**The PLC only reads SAFETY_OK.** It is in every start/stop seal-in (`runRung` in packaging.js), so an E-stop drops RUN and the machine needs a fresh START after RESET; the red stack light shows the circuit is open. If a hazardous output comes back on by itself after RESET, the sim logs an event. The HMI's RESET soft key does not reset a safety circuit: that is the blue RESET at the machine.

**Meter**: nodes start with `sf:` (`sf:S12`, `sf:ES1.11`, `sf:KS1.A1`, `sf:KS1.21`, `sf:In0`, `sf:LC1.OS2`, `sf:YS1.1`...). `net(m)` is the netlist (wires, cables, contacts, coils, OSSDs), `measure(m, red, black, mode)` reads it. The panel close-up has a Safety tab and the prints a sheet 4 with the same points.

**Breakdowns** (`faults(m)`, ids `<machine>-sf-<cause>`, flagged `safety: true`): an E-stop contact block off its latch (`es:2`), KS1 welded (`ks1:weld`: a relay will not reset because the mirror contact is open, a GuardLogix CROUT faults 16#5007), the light curtain's OSSD2 conductor broken (`lc:2`), a guard switch cheated with a spare actuator (`gs:bypass`: no symptom, the operator reports it). Repairs go through the inspect parts `estop`, `safety`, `curtainsf` and `guard`. `shift.plan()` puts one safety breakdown in about 60 % of shifts.

**Setup jobs** replace three work orders: WO-9501 (d5 slicer, `setup: 'gsr'`), WO-11201 (a2 press, `'glx'`) and WO-9301 (d3 oven, `'fsg'`); their test is `{kind: 'setup'}`. The player fills a settings sheet (`SHEETS[kind]`: rows `[key, label, [[value, text], ...]]`), starting from `AS_FOUND[kind]`; `validate(kind, cfg)` runs the validation tests on a bench copy and returns `{pass, lines: [{pass, text}]}`; `GOOD[kind]` is the answer. A passed setup is saved per player (`s.setup[woId]`) and applied to the machine (`m.sfCfg`, or `m.sim.fsgCfg` for the oven).

**Flame safeguard** (`fsgStep(s, dt, inp)`, oven d3, settings `FSG_DEF`): standby (the airflow switch must be seen open before the fan starts), pre-purge once airflow is proven (`purge` s, 4 air changes), trial for ignition (`tfi` s, pilot and igniter; the flame signal must reach 1.25 V DC, a clean scanner gives about 4 V), main flame, run; flame failure response `ffrt` s; lockout on a flame failure, a false flame, a loss of airflow or a jumpered air switch, reset with RESET. The PLC only calls for heat (O:0/2 CALL_HEAT) and sets the firing rate (O:1.0 FIRE_RATE); FSG1 reports BURNER_ON (I:0/2) and FSG_ALARM (I:0/3).

## Analog, scaling and the wrong-scaling breakdowns (step 5, part 4)

`js/logix.js` (`PLCF.lx`) knows every analog machine's transmitters. `RANGES[key][ch] = [low, high, unit]` is the drawing: what 4 mA and 20 mA stand for (`key` is the training cell id or the plant station type, `keyOf(sim)`, `keyOfM(m)`). The machine model gives what each transmitter measures (`sim.analog()`, engineering units); `ai(sim)` turns that into loop current through the range the transmitter in the field really has (`fieldRange(sim, ch)`: the drawing's, unless `sim.flt.xrange[ch]` says otherwise), 4 + 16 x (v - low) / (high - low), clamped to 0-21 mA. A dead transmitter or an open loop reads 0 mA.

Every analog machine's program starts with one scaling rung per channel, an unconditional CPT into the scaled tag: `scaleRung(key, ch, io)`, expression `scaleExpr(ch, low, high)` = `(IR:ch - 4.0) * (high - low) / (20.0 - 4.0) + low`. Program builders wrap their programs with `withScaling(prog, key, io)`. Saved programs from before Studio 5000 had no scaling rungs (the analog word was already in °C); `convertSave` adds them once when a save loads, and `withoutScaling` takes them out again (the tests use it). Analog outputs (`O:1.n`) stay in percent.

**Breakdowns**: `rangeFault(o)` makes a transmitter whose 4-20 mA output is set to another range than the drawing (`inject` sets `sim.flt.xrange`), fixed at the part with the `rerange` action; `scaleFault(o)` edits the CPT that scales a channel (`o.wrong(ch, low, high)` is the bad expression), fixed in the program: `fixed(m)` runs a copy of the downloaded program at 4, 12 and 20 mA (`scalesRight(prog, key, ch)`), so any correct scaling counts, even the player's own. There are five: c6-range (0-400 °C instead of 0-250, the film burns), c4-scale (the "- 4.0" gone, batches drain lukewarm), b3-range (0-1000 g instead of 0-2000, bottles half full), d3-scale (divided by 20 instead of 16, loaves burn) and w5-range (0-20 mg/L instead of 0-5, too much chlorine). Transmitter parts show `rangeLook(sim, ch)` (the range in the setup menu against the drawing) and `txRows(sim, m, ch)`: the transmitter's own display, the loop current into the card and the scaled tag in the PLC.

The batch mixer (c4) counts a batch that drains below 50 °C as bad on a shift (`faults.counters`), and fresh product now mixes in at room temperature as the tank fills.
