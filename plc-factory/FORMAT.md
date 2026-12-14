# PLC Factory: engine and program format

This is the reference for reimplementing the game's PLC in another engine (Unreal, Godot, ...) and reusing the same ladder programs. The browser version keeps logic and rendering apart:

| File | What it does | Depends on |
|---|---|---|
| `js/plc.js` | PLC engine: memory, scan cycle, ladder solver, verify | nothing |
| `js/sim.js` | Machine physics and field devices: `ConveyorCell` (belt, photo-eye, overload, packer) and `SorterCell` (belt, two photo-eyes, spring-return air cylinder with reed switches, air supply) | nothing |
| `js/workorders.js` | Work orders, sorter I/O map, and headless commissioning tests | plc.js |
| `js/scene.js` | Three.js 3D floor, first-person walking, overview camera; reads state only | three.js, plc, sim |
| `js/ladder.js` | Ladder editor UI | plc.js |
| `js/main.js` | Game loop, HUD, saving | everything |

`plc.js`, `sim.js` and `workorders.js` run in Node too (`node -e "require('./js/workorders.js')"`), so they can be tested without a browser.

Each machine has its own PLC instance and its own program. `PLCF.configure(ioMap)` switches the tag names and address lists the editor shows.

## Game loop

Each 10 ms tick, in this order:

1. `plc.setInputs(cell.inputs())`: copy field wiring into the PLC's input terminals.
2. `plc.scan(10)`: read inputs into the input image, solve every rung top to bottom, outputs written to the output image.
3. `cell.applyOutputs(plc.O)`: output terminals drive the field devices (K1 contactor, stack lights).
4. `cell.step(0.01)`: physics.

Slow motion (editor Step buttons): that machine's tick is skipped and `plc.stepRung(10)` is called instead. It reads inputs when `stepIdx` is 0, solves one rung, and returns `{solved, done}`. When `done`, the game runs steps 3 and 4 once. Resuming finishes the partial scan first.

## Memory and addresses (SLC 500 style)

| Address | Meaning |
|---|---|
| `I:0/0`..`I:0/15` | Input image bits |
| `I:1.0`..`I:1.7` | Analog input words, in engineering units (for example °C) |
| `O:0/0`..`O:0/15` | Output image bits |
| `B3:0/0`..`B3:0/7` | Internal bits |
| `T4:n` (n 0..3) | Timer. Bits `T4:n/EN`, `T4:n/TT`, `T4:n/DN`. Words `pre`, `acc` in ms |
| `C5:n` (n 0..3) | Counter. Bits `C5:n/CU`, `C5:n/DN`. Words `pre`, `acc` |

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

Cell 3 (palletizer) and Cell 4 (batch mixer) I/O maps are in `js/workorders.js` (`PAL_IO`, `MIX_IO`). The mixer feeds temperature in as analog input `I:1.0` each scan via `plc.setAnalog([...])`.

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
| CTU | acc += 1 on a false-to-true change of the rung. DN = acc >= pre. Keeps its value until RES |
| RES | if rungTrue: reset the timer or counter named by `addr` (acc = 0, DN = 0) |
| BSL | Bit shift left on `B3:1` (16 bits, `B3:1/0`..`B3:1/15`). On a false-to-true change of the rung, every bit moves up one place (bit n goes to n+1, the top bit drops off) and bit 0 takes the value of `src` (a contact address). `pre` is the length shown in the editor. Only offered when the machine's I/O map has a `B3:1` key (Level 2 bottle labeler, Level 5 vision inspection) |
| MOV | Writes the number `pre` into the analog output `addr` (`O:1.0`..`O:1.7`, 0-100 %) while the rung is true. The output keeps its last value when the rung goes false (like a real MOV). Only offered when the I/O map has an `O:1.n` key (Level 3 oven firing rate) |
| PID | Control loop on the analog output `addr` (`O:1.n`). `src` is the process value (an analog input `I:1.n`), `pre` the setpoint, `kp` and `ki` the gains. Each scan: error = setpoint - PV; output = kp x error + integral, where integral += ki x error x dt (seconds), both clamped to 0-100 % (anti-windup). Rung false: output 0 and the integral resets. Only offered with an `O:1.n` key (Level 4 water plant) |

## Work order tests

A test is a list of steps run against a fresh PLC with 10 ms scans. Inputs start as `[START=0, STOP=1, PE1=0, OL_OK=1]`.

```json
{ "set": {"0": true}, "wait": 200, "expect": {"0": true}, "ok": "START runs the motor", "fail": "Pressing START did not turn on O:0/0." }
```

`set` changes input bits, `wait` scans for that many ms, `expect` checks output bits. The first failed check stops the test and shows its `fail` text.

Run tests (`kind: "run"`, used by cells 3 and 4) run the program against the real machine model for a number of seconds, with a timed `script` (button presses, a person entering the light curtain, injected faults like a stuck level switch), then `checks(sim)` returns `[passed, passText, failText]` rows. A test may hold several `runs`.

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
