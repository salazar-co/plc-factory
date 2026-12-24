// Loads the game's DOM-free modules (PLC, machines, work orders, breakdowns, every plant) into one object for Node.
// The game itself runs these same files in the browser; here they run without any 3D or HTML.
'use strict';
const path = require('path');
const J = path.join(__dirname, '..', 'plc-factory', 'js');
const r = f => require(path.join(J, f));

const P = r('plc.js');
Object.assign(P, r('logix.js')); // P.lx: tags, Logix addresses, transmitters and CPT scaling (also seen by modules that require plc.js)
Object.assign(P, r('trace.js')); // P.trace: records a work order test scan by scan for the test timeline
Object.assign(P, r('sim.js'), r('workorders.js'));
global.PLCF = P; // the plant modules merge their parts lists into faults.PARTS through this, like in the browser
P.wiring = r('wiring.js'); // the 24 V control wiring behind every machine (loads before faults.js, like in the browser)
P.power = r('power.js'); // the 480 V side: fuses, contactors, overloads, motors, heaters, the control transformer
P.safety = r('safety.js'); // E-stops, safety relays / GuardLogix, safety contactors, the oven's flame safeguard
const F = r('faults.js');
P.faults = F;
Object.assign(P, r('packaging.js'));
for (const f of ['bottling.js', 'bakery.js', 'water.js', 'carparts.js']) Object.assign(P, r(f));
Object.assign(P, r('buildcore.js'));
r('plants.js'); // the plant list (P.PLANTS) the menu shows
Object.assign(P, r('factory.js')); // step 6: your own factory (the job, the hall layout, the switchboard)
Object.assign(P, r('machinekit.js')); // step 6 part 2: the machines you build (parts, sensors, commissioning test)
Object.assign(P, r('progs.js')); // step 6 part 5a: your own programs (the work order, starter rungs, the commissioning test)
Object.assign(P, r('piping.js')); // step 6 part 3: the product piping (tank, pumps, pipes, valves, instruments, flow model)
Object.assign(P, r('air.js')); // step 6 part 3b: your compressed air (compressors, receiver, dryer, header, drops)
Object.assign(P, r('sump.js')); // step 6 part 3c: your floor sump (trench, pit, duplex drain pumps on floats)
Object.assign(P, r('panel.js')); // step 6 part 4a: your machines' control panels (24 V supply, fuses, every field wire)
Object.assign(P, r('pwr.js')); // step 6 part 4c: the 480 V side of your factory (branch circuits, starters, drives, feeders from MSB-1)
Object.assign(P, r('safe.js')); // step 6 part 4d: your safety circuits (E-stop, safety relay, guard switch, safety contactors, validation)
Object.assign(P, r('net.js')); // step 6 part 4e: your Ethernet network (switches, addresses, the I/O tree, connection faults)
Object.assign(P, r('vfd.js')); // step 6 part 5d: a PowerFlex 525 run over EtherNet/IP (start, stop, speed, its fault actions)
Object.assign(P, r('util.js')); // step 6 part 4f: the utilities control panel UCP-1 (its I/O list, the integrator's program, the bench)
r('site.js'); // the ready-made plants' switchboard and compressed air (P.SITE; no plant in use until SITE.use(id))
Object.assign(P, r('link.js')); // step 6 part 6a: your handshake links between the machines (the relay contact, the cable, the loop check)
Object.assign(P, r('accept.js')); // step 6 part 6c: the acceptance run (one shift at the target rate, OEE at the filler) and production
Object.assign(P, r('skills.js')); // step 6 part 7d: your skills (what you have proven: tests passed, breakdowns fixed on a shift)
// factory.js looks the plant modules up at run time on PLCF, as in the browser (its stand-in machines are the bottling plant's)
Object.assign(globalThis.PLCF, P);

// Every plant level and the module that runs it (same table as main.js)
P.PLANT_MODS = { packaging: P.PACK, bottling: P.BOTTLE, bakery: P.BAKERY, water: P.WATER, carparts: P.CARPARTS };

// The Training center cells (same table as main.js, without the 3D parts)
P.TRAINING_CELLS = [
  { id: 'c1', io: P.CELL1_IO, wos: P.WORK_ORDERS, init: [false, true, false, true], Sim: P.ConveyorCell },
  { id: 'c2', io: P.SORTER_IO, wos: P.SORTER_WO, init: P.SORTER_INIT, Sim: P.SorterCell },
  { id: 'c3', io: P.PAL_IO, wos: P.PAL_WO, init: P.PAL_INIT, Sim: P.PalletizerCell },
  { id: 'c4', io: P.MIX_IO, wos: P.MIX_WO, init: P.MIX_INIT, Sim: P.MixerCell },
  { id: 'c5', io: P.LAB_IO, wos: P.LAB_WO, init: P.LAB_INIT, Sim: P.LabelerCell },
  { id: 'c6', io: P.WRAP_IO, wos: P.WRAP_WO, init: P.WRAP_INIT, Sim: P.WrapperCell }
];

// Repeatable randomness: some machines use Math.random (a flickering connector, a mis-picked part), so the tests
// seed it before every run. Two runs with the same seed behave exactly the same until a breakdown is injected.
let seed = 1;
P.seed = s => { seed = (s >>> 0) || 1; };
Math.random = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

module.exports = P;
