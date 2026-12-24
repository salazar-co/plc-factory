/* PLC Factory - step 6, Part 3b: your compressed air. DOM-free, like piping.js, so the tests run it in Node.
 * The compressor room has four poured pads: C-1 and C-2 take compressors, R-1 the receiver, D-1 the dryer and its
 * filters, piped the standard way (compressors into the wet receiver, then the dryer and filters, out through the header
 * stub to the header outlet in the hall). From there you run the header and a drop to each machine in aluminium air pipe,
 * overhead at 3.4 m, with ball valves, filter-regulators, filters and instruments on them. This file has the catalog, the
 * saved system, where everything is, the flow model (Atlas Copco's pressure drop formula, a global gradient solve for
 * each pattern of machines drawing air), the receiver and the compressors' controls, the checks, the air test, a
 * suggested system, and the runtime that gives each machine its air while the line runs.
 * Saved in save.factory.pipes.air (see FORMAT.md, "Your compressed air (Part 3b)").
 */
(function (root) {
  'use strict';
  const P = root.PLCF || {};
  const FAC = () => P.FACTORY, PIPE = () => P.PIPE;
  const HALL = () => (P.SITE ? P.SITE.hall() : P.FACTORY.HALL); // your factory's hall, or a ready-made plant's (site.js)

  // ---------- Units and the numbers that matter ----------
  // Pressures in bar gauge (bar absolute where it says so), air flows in litres a second of free air (FAD, at 1 atm)
  const PA = 1.013;                 // the atmosphere, bar absolute
  const Y = 3.4;                    // air pipe runs overhead: above the product pipes (2.7 m) and the machines
  const HAND_MAX = 2.0;             // a valve or a regulator higher than this needs a ladder
  const LEAK_SAG = 0.17;             // (Part 7c) bar lost at a machine for each L/s leaking after its regulator
  const MIN_OK = 5.0;               // the machine makers want at least this at the machine (they are set up for 5.5)
  const P_NOAIR = 3.0, P_AIROK = 4.0, P_CHUCK = 4.5, P_VAC = 4.0; // below these: nothing moves / the rinser's AIR_OK / loose caps / weak vacuum
  const SET_FR = 5.5;               // the filter-regulators' setting
  const INLET = [1.9, 1.12, 1.32];  // a machine's air inlet: the top of its air dump valve (machine frame: x along it, y up, z to the operator side)
  const AODD_IN = [0.25, 0.92, -0.08]; // an air-operated diaphragm pump's air inlet: its own filter-regulator on the post (pump frame)
  const RUN_ON = 360;               // a screw unloaded this long stops its motor (it starts again on low pressure)
  const HEAT_TRIP = 120;            // a piston compressor's heat (seconds of running over its duty) when its thermal trips
  const PRICE_KWH = 0.12, HOURS = 4000; // what the air costs: $ a kWh, running hours a year (two shifts)

  // ---------- The catalog ----------
  // Aluminium compressed air pipe (push-fit): inside diameter mm, $ a metre, $ a fitting (elbow or tee)
  const SIZES = {
    '20': { id: 17, name: '20 mm', m: 16, fit: 12 },
    '25': { id: 22, name: '25 mm', m: 22, fit: 16 },
    '40': { id: 36, name: '40 mm', m: 40, fit: 30 },
    '63': { id: 59, name: '63 mm', m: 74, fit: 64 }
  };
  const SIZE_IDS = ['20', '25', '40', '63'];
  // Compressors: kW, FAD L/s at 7.5 bar, control (lu = load/unload, ss = start/stop, vsd = variable speed), oil in the air
  const COMPS = {
    scr7: { kind: 'screw', name: 'Rotary screw compressor', spec: '7.5 kW, 20 L/s', kw: 7.5, fad: 20, ctl: 'lu', oil: true, starts: 6, price: 9800,
      fits: 'A small plant\'s main compressor', teaches: 'An oil-injected screw loads (makes air) until the pressure reaches its setting, then unloads and runs on without making air, on about 30% of its power. After 6 minutes unloaded its motor stops.' },
    scr11: { kind: 'screw', name: 'Rotary screw compressor', spec: '11 kW, 30 L/s', kw: 11, fad: 30, ctl: 'lu', oil: true, starts: 6, price: 12500,
      fits: 'A line that will grow', teaches: 'The same kind, half as big again. Running unloaded a lot of the time wastes power: don\'t buy far more than you need.' },
    vsd15: { kind: 'vsd', name: 'Rotary screw compressor with a VSD', spec: '15 kW, 12 to 42 L/s', kw: 15, fad: 42, min: 12, ctl: 'vsd', oil: true, starts: 6, price: 19800,
      fits: 'A demand that swings', teaches: 'A variable-speed drive slows the motor to make just the air the line uses and holds the pressure steady. It saves the most where the demand swings; below 12 L/s it starts and stops.' },
    scroll: { kind: 'scroll', name: 'Oil-free scroll compressor', spec: '5.5 kW, 9 L/s, oil-free', kw: 5.5, fad: 9, ctl: 'ss', oil: false, starts: 10, price: 11000,
      fits: 'Air that touches the product', teaches: 'No oil in the compression chamber, so no oil in the air (a sterile filter still goes where the air touches the product). It starts and stops on its pressure switch, so it wants a big receiver.' },
    piston: { kind: 'piston', name: 'Piston compressor (shop type)', spec: '4 kW, 8 L/s, 50% duty', kw: 4, fad: 8, ctl: 'ss', oil: true, duty: 0.5, starts: 10, price: 2600,
      fits: 'A workshop, not a production line', teaches: 'Cheap, but rated for 50% duty: run it more than half the time and it overheats and trips. It starts and stops on its pressure switch.' }
  };
  const COMP_KINDS = { screw: 'Rotary screw', vsd: 'Screw with VSD', scroll: 'Oil-free scroll', piston: 'Piston' };
  const RECVS = {
    r270: { name: 'Air receiver, 270 L', L: 270, d: 0.55, h: 1.5, price: 650 },
    r500: { name: 'Air receiver, 500 L', L: 500, d: 0.65, h: 1.9, price: 1100 },
    r1000: { name: 'Air receiver, 1,000 L', L: 1000, d: 0.8, h: 2.3, price: 1900 },
    r2000: { name: 'Air receiver, 2,000 L', L: 2000, d: 1.0, h: 2.8, price: 3400 }
  };
  const RECV_TEXT = 'A pressure vessel: it stores air so the compressors don\'t load and unload with every puff, and water drops out in it before the dryer. It comes with its code relief valve and a gauge.';
  const DRAINS = {
    manual: { name: 'Manual drain (a ball valve)', price: 0, loss: 0, teaches: 'Someone has to open it every shift. Forget, and the water goes on to the dryer.' },
    timer: { name: 'Timer drain', price: 140, loss: 0.15, teaches: 'A solenoid valve opens for a few seconds every few minutes, water or not: it blows good air away all day.' },
    zero: { name: 'Zero-loss drain', price: 450, loss: 0, teaches: 'A float lets the water out and shuts before any air gets away.' }
  };
  const DRYERS = {
    ref30: { kind: 'ref', name: 'Refrigerated dryer, 30 L/s', rated: 30, dp: 0.2, kw: 0.6, pdp: '+3 °C', price: 2900,
      teaches: 'Chills the air to 3 °C so the water condenses out and drains away. Size it for what the compressors can make, not for what the line uses.' },
    ref60: { kind: 'ref', name: 'Refrigerated dryer, 60 L/s', rated: 60, dp: 0.2, kw: 1.1, pdp: '+3 °C', price: 4600,
      teaches: 'The same, for two compressors or a big one.' },
    des30: { kind: 'des', name: 'Desiccant dryer, 30 L/s', rated: 30, dp: 0.25, purge: 0.15, pdp: '-40 °C', price: 6800,
      teaches: 'Two towers of beads take the water out down to -40 °C, for air in cold places or for the most sensitive work. It uses 15% of its rated air to dry the tower that is resting.' }
  };
  const RFILT = {
    gp: { name: 'General-purpose filter, 1 micron', rated: 60, dp: 0.07, price: 380, teaches: 'Catches rust, pipe scale and the water the dryer missed.' },
    coal: { name: 'Coalescing filter, 0.01 micron', rated: 60, dp: 0.1, price: 520, teaches: 'Catches oil droplets from an oil-injected compressor before they get into the header.' }
  };
  const PADS = ['C-1', 'C-2', 'R-1', 'D-1'];
  // Parts along your air pipes. dp bar at `at` L/s (a filter's or valve's loss goes with the square of the flow)
  const PARTS = {
    ball: { tag: 'HV', cat: 'valve', hand: true, name: 'Ball valve, lockable', dp: 0.01, at: 20, price: 45,
      teaches: 'Shuts the drop so you can work on its filter-regulator without stopping the header. Lock it shut for lockout; the machine\'s own dump valve then vents what is left.' },
    fr: { tag: 'FR', cat: 'inline', reg: true, reads: 'p', name: 'Filter-regulator with gauge', dp: 0.15, at: 25, price: 160,
      teaches: 'Cleans the air and holds the machine\'s pressure steady at its setting, whatever the header does above it. It can\'t give more than it gets: it needs about half a bar more coming in.' },
    coal: { tag: 'F', cat: 'inline', oil: 1, name: 'Coalescing filter, 0.01 micron', dp: 0.1, at: 20, price: 210,
      teaches: 'Catches oil droplets and fine dirt. Air that touches the product must be oil-free.' },
    carbon: { tag: 'F', cat: 'inline', oil: 2, name: 'Activated carbon filter', dp: 0.07, at: 20, price: 260,
      teaches: 'Takes out the oil vapour and smell that a coalescing filter lets through. It goes after a coalescing filter.' },
    sterile: { tag: 'F', cat: 'inline', sterile: true, name: 'Sterile air filter, stainless', dp: 0.1, at: 20, price: 640,
      teaches: 'The last filter before the product: it catches bacteria. Air blown into bottles or onto the drink goes through one.' },
    lube: { tag: 'L', cat: 'inline', lube: true, name: 'Lubricator', dp: 0.05, at: 20, price: 95,
      teaches: 'Adds an oil mist for old-style air tools. Modern valves and cylinders are greased for life, and in a food plant the mist from the exhausts ends up on the product.' },
    drain: { tag: 'DT', cat: 'instr', name: 'Drip leg with auto drain', price: 180,
      teaches: 'Water that gets past the dryer collects at the far end of the header. A drip leg with an automatic drain lets it out.' },
    pi: { tag: 'PI', cat: 'instr', reads: 'p', name: 'Pressure gauge', price: 35,
      teaches: 'Shows the pressure here. A gauge at the far end of the header shows how much the header loses.' },
    pt: { tag: 'PT', cat: 'instr', reads: 'p', name: 'Pressure transmitter, 4-20 mA', price: 420,
      teaches: 'Sends the header pressure on 4-20 mA to UCP-1, the utilities panel (Wire the machines): a low-air alarm on its HMI before the machines run short.' },
    psl: { tag: 'PSL', cat: 'instr', reads: 'p', name: 'Low-pressure switch', price: 140,
      teaches: 'Opens when the pressure falls below its setting: a machine\'s "air OK" input.' },
    ft: { tag: 'FT', cat: 'inline', meter: true, reads: 'q', name: 'Thermal mass flow meter', dp: 0.02, at: 30, price: 1450,
      teaches: 'Measures the air going by. On the header it shows what the line really uses, and the leaks when the line stops.' }
  };
  // The air each machine uses (FAD, L/s): while each output is on, and a bleed while the machine runs (pilot valves, the
  // ioniser). pulses = the makers' figures for the air test: [output, L/s, seconds on, once every so many bottles];
  // measured on the maker's line (the filler's fill is longer for a 1 L bottle).
  const USE = {
    unscrambler: { out: { 1: 6.0 }, bleed: 0.4, what: 'orienting jets and the star wheel', pulses: [[1, 6.0, 0.75, 1]] },
    rinser: { out: { 1: 16 }, bleed: 0.4, what: 'the ionised air knife', pulses: [[1, 16, 0.15, 1]] },
    filler: { out: { 1: 2.8 }, bleed: 0.3, what: 'the fill valve actuator', pulses: [[1, 2.8, sz => (sz === 500 ? 0.42 : 0.81), 1]] },
    capper: { out: { 1: 6.0 }, bleed: 0.3, what: 'the capping chuck and its air motor', pulses: [[1, 6.0, 0.43, 1]] },
    // (Part 6d) the filler-capper monoblock: its fill valve actuator (O:0/1) and its capping chuck (O:0/2) on one drop
    fillcap: { out: { 1: 2.8, 2: 6.0 }, bleed: 0.4, what: 'the fill valve actuator and the capping chuck', pulses: [[1, 2.8, sz => (sz === 500 ? 0.42 : 0.81), 1], [2, 6.0, 0.43, 1]] },
    blabeler: { out: { 1: 2.0 }, bleed: 0.3, what: 'the reject pusher', pulses: [[1, 2.0, 0.16, 25]] },
    // (Part 6f) the checkweigher's reject pusher (O:0/1) and the sorter's rework pusher (O:0/2); the maker counts on 1 reject in 25
    checkw: { out: { 1: 2.0, 2: 2.0 }, bleed: 0.2, what: 'the reject pusher (two on the sorter)', pulses: [[1, 2.0, 0.16, 25]] },
    casepacker: { out: { 1: 12, 2: 1.0 }, bleed: 0.4, what: 'the vacuum gripper and the bottle gate', pulses: [[1, 12, 1.5, 6], [2, 1.0, 1.8, 6]] },
    // The ready-made packaging and car parts plants (site.js). low: what too little air does there. act: air that isn't
    // tied to an output's on time (the blanking die's valve is on for one scan, its cylinder takes half a second)
    erector: { out: { 1: 8.0 }, bleed: 0.4, what: 'the forming arm and its vacuum cups', pulses: [[1, 8.0, 0.6, 1]], low: 'Below 4 bar the vacuum cups let go of the blank.' },
    loader: { out: { 1: 2.0 }, bleed: 0.3, what: 'the loader gate', pulses: [[1, 2.0, 0.3, 1 / 6]], low: 'Below 4 bar the gate doesn\'t open far enough to drop a product.' },
    weigher: { out: { 1: 2.0 }, bleed: 0.2, what: 'the reject pusher', pulses: [[1, 2.0, 0.16, 10]], low: 'The reject pusher is slow, so it hits late.' },
    sealer: { out: { 1: 3.0 }, bleed: 0.3, what: 'the flap folder', pulses: [[1, 3.0, 2.75, 1]], low: 'Below 4 bar the flaps don\'t fold all the way.' },
    labeler: { out: { 1: 4.0 }, bleed: 0.3, what: 'the label pad and its vacuum', pulses: [[1, 4.0, 0.3, 1]], low: 'Below 4 bar the label pad can\'t hold a label.' },
    wrapper: { out: { 1: 5.0 }, bleed: 0.3, what: 'the seal bar', pulses: [[1, 5.0, 1.5, 1]], low: 'Below 4 bar the seal bar presses too lightly to seal the film.' },
    coil: { out: {}, act: st => (st.cutT > 0 ? 6.0 : 0), bleed: 0.3, what: 'the blanking die', pulses: [[2, 6.0, 0.5, 1]], low: 'Below 4 bar the blanking die can\'t cut the strip.' },
    press: { out: { 1: 5.0 }, bleed: 0.3, what: 'the clutch and brake', pulses: [[1, 5.0, 1.0, 1]], low: 'Below 4 bar the clutch can\'t hold, so the ram stays where it is.' },
    weld: { out: { 1: 3.0 }, bleed: 0.3, what: 'the fixture clamps', pulses: [[1, 3.0, 2.35, 1]], low: 'Below 4 bar the clamps hold the part too loosely for a good weld.' },
    paint: { out: { 1: 9.0 }, bleed: 0.3, clean: ['coal', 'carbon'], what: 'the spray gun', pulses: [[1, 9.0, 0.8, 1]], low: 'Below 4 bar the spray is thin.' },
    inspect: { out: { 1: 2.0 }, bleed: 0.2, what: 'the reject diverter', pulses: [[1, 2.0, 0.7, 9]], low: 'The reject diverter is slow, so it moves late.' },
    // the bakery and the water plant (clean: the fine filters its drop needs, for air that touches the product or carries the paint)
    mixer: { out: { 1: 3.0, 2: 1.0, 4: 2.5 }, bleed: 0.3, what: 'the flour valve, the water valve and the divider', pulses: [[1, 3.0, 2, 32], [2, 1.0, 2.5, 32], [4, 2.5, 1.2, 1]], low: 'Below 4 bar the flour comes slowly and the divider can\'t cut the dough.' },
    bagger: { out: { 1: 6.0, 2: 3.0 }, bleed: 0.3, clean: ['coal', 'carbon', 'sterile'], what: 'the bag jet and the pusher', pulses: [[1, 6.0, 1.05, 1], [2, 3.0, 0.6, 1]], low: 'Below 4 bar the jet can\'t blow a bag open.' },
    filter: { out: { 1: 0.5 }, bleed: 0.2, what: 'the inlet valve\'s actuator', pulses: [[1, 0.5, 69, 12.5]], low: 'Below 4 bar its spring shuts the inlet valve, and no water gets through.' }
  };
  const aoddAir = set => 6 * Math.max(1, Math.min(7, set || 6)) / 7; // an air-operated pump uses about 6 L/s at 7 bar while it runs
  // Leaks with new push-fit fittings: a little at every joint, always on
  const LEAK = { room: 0.15, bend: 0.02, tee: 0.05, part: 0.03, end: 0.02 };

  // ---------- Small helpers ----------
  const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const r3 = v => Math.round(v * 1000) / 1000;
  const r1 = v => Math.round(v * 10) / 10;
  const money = v => '$' + Math.round(v).toLocaleString('en-US');
  const fbar = v => (Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2)) + ' bar';
  const fls = q => (q >= 10 ? Math.round(q) : q.toFixed(1)) + ' L/s';
  const fm = v => (Math.round(v * 100) / 100).toString() + ' m';
  const list = a => a.length <= 1 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
  const times = n => (n === 1 ? 'once' : n === 2 ? 'twice' : n + ' times');
  const segLen = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  function bendsOf(pts) { const out = []; let acc = 0; for (let i = 1; i < pts.length - 1; i++) { acc += segLen(pts[i - 1], pts[i]); out.push(acc); } return out; }
  const segRect = (a, b, w) => [Math.min(a[0], b[0]) - w, Math.max(a[0], b[0]) + w, Math.min(a[2], b[2]) - w, Math.max(a[2], b[2]) + w];
  const compName = m => COMPS[m] ? COMPS[m].name + ', ' + COMPS[m].spec : m;

  // ---------- The saved system ----------
  //   { v: 1, pads: { 'C-1': { model: 'scr7', set: 7.5 } | null, 'C-2': ..., 'R-1': { model: 'r500', drain: 'zero' } | null,
  //                   'D-1': { model: 'ref30' | null, gp: 1, coal: 1 } | null },
  //     runs: [{ id: 'CA-201', a: end, b: end, size: '40', pick: -1,
  //              parts: [{ id: 'PT-201', kind: 'pt', s }, { id: 'HV-201', kind: 'ball', d, open: 1 }, { id: 'FR-201', kind: 'fr', d, set: 5.5 }] }] }
  // A part has s, metres along the run from its a end, or d, metres back from its b end: the parts on the drop down to a
  // machine are saved with d, so they keep their height on the drop when the machine moves (see anchor()).
  // An end is the header outlet { to: 'room' }, a machine's air inlet { to: 'capper' } (its type), an air-operated pump's
  // air inlet { to: 'P-102' }, or a tee on another run { run: 'CA-201', s } (s = metres along that run from its start).
  // A compressor's set is the pressure it unloads (or stops) at; it loads again 1 bar lower.
  const MAX = { runs: 30, parts: 10 };
  const userId = t => typeof t === 'string' && (t === 'room' || !!USE[t] || /^P-\d{3}$/.test(t));
  function normEnd(e) {
    if (!e || typeof e !== 'object') return null;
    if (typeof e.run === 'string') { const s = num(e.s); return /^CA-\d{3}$/.test(e.run) && s >= 0 && s < 500 ? { run: e.run, s: r3(s) } : null; }
    return userId(e.to) ? { to: e.to } : null;
  }
  const defSet = id => (id === 'C-2' ? 7.2 : 7.5);
  function normSys(s) {
    if (!s || typeof s !== 'object') return null;
    const sp = s.pads && typeof s.pads === 'object' ? s.pads : {}, out = { v: 1, pads: {}, runs: [] }, tags = new Set(PADS);
    for (const id of ['C-1', 'C-2']) {
      const o = sp[id]; if (!o || typeof o !== 'object' || !COMPS[o.model]) { out.pads[id] = null; continue; }
      const v = num(o.set); out.pads[id] = { model: o.model, set: v >= 5.5 && v <= 9.5 ? r1(v) : defSet(id) };
    }
    const r = sp['R-1']; out.pads['R-1'] = r && typeof r === 'object' && RECVS[r.model] ? { model: r.model, drain: DRAINS[r.drain] ? r.drain : 'manual' } : null;
    const d = sp['D-1'];
    if (d && typeof d === 'object' && (DRYERS[d.model] || d.gp || d.coal)) out.pads['D-1'] = { model: DRYERS[d.model] ? d.model : null, gp: d.gp ? 1 : 0, coal: d.coal ? 1 : 0 };
    else out.pads['D-1'] = null;
    const runIds = new Set();
    for (const q of (Array.isArray(s.runs) ? s.runs : []).slice(0, MAX.runs)) {
      if (!q || typeof q !== 'object') continue;
      const id = String(q.id || ''); if (!/^CA-\d{3}$/.test(id) || tags.has(id)) continue;
      const o = { id, a: normEnd(q.a), b: normEnd(q.b), size: SIZES[String(q.size)] ? String(q.size) : '25', pick: Number.isInteger(q.pick) && q.pick >= 0 && q.pick < 8 ? q.pick : -1, parts: [] };
      for (const pp of (Array.isArray(q.parts) ? q.parts : []).slice(0, MAX.parts)) {
        if (!pp || typeof pp !== 'object') continue;
        const dd = PARTS[pp.kind], pid = String(pp.id || ''), sv = num(pp.s), dv = num(pp.d), byEnd = dv >= 0 && dv < 500;
        if (!dd || tags.has(pid) || !new RegExp('^' + dd.tag + '-\\d{3}$').test(pid) || !(byEnd || (sv >= 0 && sv < 500))) continue;
        const p = byEnd ? { id: pid, kind: pp.kind, d: r3(dv) } : { id: pid, kind: pp.kind, s: r3(sv) };
        if (dd.hand) p.open = pp.open === 0 ? 0 : 1;
        if (dd.reg) { const v = num(pp.set); p.set = v >= 1 && v <= 8 ? r1(v) : SET_FR; }
        if (pp.kind === 'psl') { const v = num(pp.set); p.set = v >= 1 && v <= 8 ? r1(v) : 4.5; }
        tags.add(pid); o.parts.push(p);
      }
      o.parts.sort((p, q2) => (p.d === undefined ? 0 : 1) - (q2.d === undefined ? 0 : 1) || (p.d === undefined ? p.s - q2.s : q2.d - p.d)); // from the a end
      tags.add(id); runIds.add(id); out.runs.push(o);
    }
    // tees must sit on another run that exists, and must not hang off each other in a circle (as in piping.js)
    for (const r2 of out.runs) for (const k of ['a', 'b']) if (r2[k] && r2[k].run && (!runIds.has(r2[k].run) || r2[k].run === r2.id)) r2[k] = null;
    const host = r2 => ['a', 'b'].map(k => r2[k] && r2[k].run).filter(Boolean);
    const byId = {}; out.runs.forEach(r2 => { byId[r2.id] = r2; });
    for (const r2 of out.runs) {
      // a circle: following the hosts leads back to this run (two tees on one host is fine: that is a ring main)
      const seen = new Set(); let q = host(r2).slice(), bad = false;
      while (q.length) { const h = q.pop(); if (h === r2.id) { bad = true; break; } if (seen.has(h)) continue; seen.add(h); q.push(...host(byId[h])); }
      if (bad) for (const k of ['a', 'b']) if (r2[k] && r2[k].run) r2[k] = null;
    }
    return out;
  }
  const keyOf = s => JSON.stringify(normSys(s));
  // Each part saved the way it should stay put: on the last drop of a run that ends at a machine (or a pump) by d, its
  // distance back from that end, so a machine that moves takes its valve and regulator with it at the same height; the
  // rest by s, from the run's a end. Needs the line (ctx) to know where the drops are; without it the system is as it was.
  function anchor(sysIn, ctx) {
    const sys = normSys(sysIn); if (!sys || !ctx) return sys;
    const g = geom(sys, ctx);
    for (const r of sys.runs) {
      const gr = g.runs[r.id]; if (!gr || !gr.pts.length) continue;
      const toUser = !!(r.b && r.b.to && r.b.to !== 'room'), drop = toUser && gr.hi < gr.len - 1e-6;
      r.parts = r.parts.map(p => {
        const q = gr.parts.find(x => x.id === p.id), o = Object.assign({}, p); delete o.s; delete o.d;
        if (drop && q.s >= gr.hi - 1e-6) o.d = r3(gr.len - q.s); else o.s = r3(q.s);
        return o;
      });
    }
    return normSys(sys);
  }
  const empty = () => ({ v: 1, pads: { 'C-1': null, 'C-2': null, 'R-1': null, 'D-1': null }, runs: [] });
  // the next free tag for a prefix: the air system's tags are in the 200s (the product system has the 100s)
  function nextTag(sys, prefix) {
    const used = new Set(); (sys.runs || []).forEach(r => { used.add(r.id); r.parts.forEach(p => used.add(p.id)); });
    for (let n = 201; n < 1000; n++) if (!used.has(prefix + '-' + n)) return prefix + '-' + n;
    return null;
  }
  // Where things stand in the compressor room (factoryhall.js pours the pads and runs the capped stub): each pad's centre
  // and size, and the stub that carries the air from the dryer out to the header outlet
  function padsAt() {
    const C = HALL().comp;
    return { 'C-1': { x: C.x0 + 1.4, z: C.z0 + 1.0, w: 1.6, d: 1.1 }, 'C-2': { x: C.x0 + 3.4, z: C.z0 + 1.0, w: 1.6, d: 1.1 },
      'R-1': { x: C.x1 - 1.3, z: C.z0 + 1.0, w: 1.3, d: 1.3, round: true }, 'D-1': { x: C.x1 - 1.1, z: C.z0 + 3.2, w: 1.0, d: 0.8 } };
  }
  function stub() { const C = HALL().comp; return { y: C.h - 0.45, z: C.z1 - 0.6, x0: C.x0 - 1.4, x1: C.x1 - 0.8, vx: C.x0 + 0.9, flange: 1.3 }; }
  const comps = sys => ['C-1', 'C-2'].filter(id => sys.pads[id]).map(id => Object.assign({ id }, sys.pads[id], { d: COMPS[sys.pads[id].model] }));
  const capacity = sys => comps(sys).reduce((s, c) => s + c.d.fad, 0);

  // ---------- Your line around the air: the header outlet, and what uses air ----------
  function ctxOf(f, layout) {
    const F = FAC(); if (!F || !f) return null;
    const L = layout || f.layout; if (!L) return null;
    const v = F.validate(f, L); if (!v.plan) return null;
    const users = [];
    v.cat.forEach((c, i) => { const q = L.m[i]; if (!q || !c.air || !USE[c.type]) return; const [x, z] = F.toW(q, INLET[0], INLET[2]); users.push({ id: c.type, kind: 'mach', i, name: c.name, x, y: INLET[1], z, q }); });
    // the air-operated pumps of your product system in service take a drop too
    const PI = PIPE(), ps = PI && PI.inService ? PI.inService(f) : null;
    if (ps) for (const e of ps.sys.eq) if (e.kind === 'pump' && PI.PUMPS[e.model].fam === 'aodd') {
      const p = PI.local(e, AODD_IN); users.push({ id: e.id, kind: 'aodd', name: e.id + ' (air-operated pump)', x: p[0], y: p[1], z: p[2], air: (e.set && e.set.air) || PI.PUMPS[e.model].air });
    }
    const sb = stub(), outlet = { x: sb.x0, y: sb.y, z: sb.z };
    const sizes = !f.size || f.size === 'both' ? [1000, 500] : [f.size === '500' ? 500 : 1000];
    const spot = users.map(u => u.id + '@' + r3(u.x) + ',' + r3(u.z)).join(';');
    return { f, v, L, users, outlet, sizes, rate: f.rate || 480, spot, key: spot + '|' + (f.rate || 480) + '|' + sizes.join() };
  }
  const userOf = (ctx, id) => (ctx ? ctx.users.find(u => u.id === id) : null) || null;

  // ---------- Geometry: every run's path (up to 3.4 m, along, and down at its far end) ----------
  function geom(sys, ctx) {
    const PI = PIPE(), runs = {}, order = [], byId = {}, ports = {};
    sys.runs.forEach(r => { byId[r.id] = r; });
    if (ctx) { ports.room = [ctx.outlet.x, ctx.outlet.y, ctx.outlet.z]; for (const u of ctx.users) ports[u.id] = [u.x, u.y, u.z]; }
    const visit = (r, depth) => { if (!r || order.includes(r) || depth > 30) return; for (const k of ['a', 'b']) if (r[k] && r[k].run) visit(byId[r[k].run], depth + 1); order.push(r); };
    sys.runs.forEach(r => visit(r, 0));
    const endPos = end => {
      if (!end) return null;
      if (end.run) { const h = runs[end.run]; if (!h || !h.pts.length) return null; return PI.pointAt(h.pts, clamp(end.s, h.lo, h.hi)).p; }
      return ports[end.to] || null;
    };
    const H = HALL(), yo = H.air || Y; // (a ready-made plant with a tall machine has its header higher)
    const wall = pts => { for (let i = 1; i < pts.length; i++) { const rr = segRect(pts[i - 1], pts[i], 0.05); if (rr[0] < H.x0 || rr[1] > H.x1 || rr[2] < H.z0 || rr[3] > H.z1) return 'the hall wall'; } return null; };
    for (const r of order) {
      const A = endPos(r.a), B = endPos(r.b);
      if (!A || !B) { runs[r.id] = { r, A, B, pts: A && B ? [A, B] : [], len: 0, opts: [], pick: 0, of: 0, parts: [], bends: [], lo: 0, hi: 0 }; continue; }
      const opts = PI.routes2([A[0], A[2]], [B[0], B[2]]).map(p2 => {
        const pts = [A.slice()]; const push = p => { const l = pts[pts.length - 1]; if (segLen(l, p) > 1e-6) pts.push(p); };
        push([A[0], yo, A[2]]); for (const q of p2) push([q[0], yo, q[1]]); push(B.slice());
        return pts;
      });
      let pick = r.pick >= 0 && r.pick < opts.length ? r.pick : opts.findIndex(p => !wall(p));
      if (pick < 0) pick = 0;
      const pts = opts[pick] || [A, B], len = PI.pathLen(pts);
      // the overhead stretch, where tees go: past the rise at its start and before the drop at its end
      const vert = (a, b) => Math.hypot(b[0] - a[0], b[2] - a[2]) < 1e-6;
      const lo = pts.length > 1 && vert(pts[0], pts[1]) ? segLen(pts[0], pts[1]) : 0;
      const hi = pts.length > 1 && vert(pts[pts.length - 2], pts[pts.length - 1]) ? len - segLen(pts[pts.length - 2], pts[pts.length - 1]) : len;
      const parts = r.parts.map(p => { const s = clamp(p.d !== undefined ? len - p.d : p.s, 0, len), at = PI.pointAt(pts, s); return Object.assign({}, p, { s, pos: at.p, vec: at.dir, def: PARTS[p.kind] }); }).sort((a, b) => a.s - b.s);
      runs[r.id] = { r, A, B, pts, len, opts, pick, of: opts.length, auto: !(r.pick >= 0 && r.pick < opts.length), parts, bends: bendsOf(pts), lo, hi: Math.max(lo, hi), wall: wall(pts) };
    }
    return { runs, order, ports };
  }

  // ---------- The flow network ----------
  // Nodes: the header outlet (its pressure is the room's: the receiver less the dryer and filters), each user's inlet, the
  // tee points, and the parts (a valve or a filter is two nodes and a link; an instrument taps one node). Links: pipe
  // stretches with their bends and tee fittings as equivalent length, and the parts.
  function network(sys, g, ctx) {
    const nodes = [], at = {}, links = [], partNode = {}, userNode = {}, partLink = {}, runNodes = {};
    const node = (key, extra) => { if (at[key] !== undefined) return at[key]; const i = nodes.length; nodes.push(Object.assign({ i, key }, extra || {})); at[key] = i; return i; };
    node('room', { fixed: true });
    if (ctx) for (const u of ctx.users) userNode[u.id] = node('u:' + u.id, { user: u.id });
    const tees = {}; sys.runs.forEach(r => { tees[r.id] = []; });
    const teeS = e => { const h = g.runs[e.run]; return h && h.pts.length ? r3(clamp(e.s, h.lo, h.hi)) : null; };
    for (const r of sys.runs) for (const k of ['a', 'b']) { const e = r[k]; if (e && e.run && tees[e.run]) { const s = teeS(e); if (s !== null) tees[e.run].push(s); } }
    const endKey = (r, k) => {
      const e = r[k]; if (!e) return 'open:' + r.id + '.' + k;
      if (e.run) { const s = teeS(e); return s === null ? 'open:' + r.id + '.' + k : 'tee:' + e.run + '@' + s; }
      if (e.to !== 'room' && !(ctx && userNode[e.to] !== undefined)) return 'open:' + r.id + '.' + k; // a user that is not on the line now
      return e.to === 'room' ? 'room' : 'u:' + e.to;
    };
    for (const gr of g.order.map(r => g.runs[r.id])) {
      const r = gr.r, id = r.id; if (!gr.pts.length || gr.len <= 0) continue;
      const D = SIZES[r.size].id / 1000, dmm = SIZES[r.size].id;
      const cuts = [{ s: 0, key: endKey(r, 'a'), end: 'a' }];
      for (const s of tees[id]) cuts.push({ s, key: 'tee:' + id + '@' + s, tee: true });
      for (const p of gr.parts) cuts.push({ s: p.s, part: p });
      cuts.push({ s: gr.len, key: endKey(r, 'b'), end: 'b' });
      cuts.sort((x, y) => x.s - y.s || (x.end === 'a' ? -1 : y.end === 'a' ? 1 : x.end === 'b' ? 1 : y.end === 'b' ? -1 : 0));
      const seq = [];
      let cur = node(cuts[0].key, { open: cuts[0].key.startsWith('open:') }), curS = 0, first = true; seq.push(cur);
      const pipe = (toNode, s) => {
        const ds = s - curS, nb = gr.bends.filter(b => b > curS + 1e-9 && b <= s + 1e-9).length;
        // a branch's tee fitting goes on its first or last stretch; a tee on this run adds a little where it passes through
        let leq = ds + nb * 30 * D + 20 * D;
        if (first && r.a && r.a.run) leq += 60 * D;
        if (s >= gr.len - 1e-9 && r.b && r.b.run) leq += 60 * D;
        links.push({ type: 'pipe', run: id, a: cur, b: toNode, len: ds, leq: Math.max(0.05, leq), d: dmm, c: 450 * Math.max(0.05, leq) / Math.pow(dmm, 5) });
        cur = toNode; curS = s; first = false; seq.push(cur);
      };
      for (let i = 1; i < cuts.length; i++) {
        const c = cuts[i];
        if (c.part) {
          const p = c.part, d = p.def, inN = node('p:' + p.id + ':in', { part: p.id, run: id });
          if (c.s - curS > 1e-6 || i === 1) pipe(inN, c.s); else { links.push({ type: 'pipe', run: id, a: cur, b: inN, len: 0, leq: 0.05, d: dmm, c: 450 * 0.05 / Math.pow(dmm, 5) }); cur = inN; seq.push(cur); }
          if (d.cat === 'instr') { partNode[p.id] = inN; continue; }
          const outN = node('p:' + p.id + ':out', { part: p.id, run: id });
          partLink[p.id] = links.length;
          links.push({ type: 'part', id: p.id, kind: p.kind, def: d, part: p, run: id, a: inN, b: outN, K: Math.max(1e-7, d.dp / (d.at * d.at)), hand: !!d.hand, reg: !!d.reg });
          partNode[p.id] = inN; cur = outN; seq.push(cur);
        } else pipe(node(c.key, { open: c.key.startsWith('open:') }), c.s);
      }
      runNodes[id] = seq;
    }
    // each user's drop: the run that ends at it, its filter-regulator, and which way the run goes
    const drops = {};
    if (ctx) for (const u of ctx.users) {
      const r = sys.runs.find(q => ['a', 'b'].some(k => q[k] && q[k].to === u.id)); if (!r) continue;
      const k = r.b && r.b.to === u.id ? 'b' : 'a', gr = g.runs[r.id];
      const frs = gr ? gr.parts.filter(p => p.kind === 'fr') : [];
      // the filter-regulator nearest the user regulates it
      const fr = frs.length ? (k === 'b' ? frs[frs.length - 1] : frs[0]) : null;
      const li = fr ? partLink[fr.id] : -1, lk = li >= 0 ? links[li] : null;
      drops[u.id] = { run: r.id, end: k, fr: fr ? fr.id : null, set: fr ? fr.set : null, frIn: lk ? (k === 'b' ? lk.a : lk.b) : -1, frOut: lk ? (k === 'b' ? lk.b : lk.a) : -1, user: userNode[u.id] };
    }
    return { nodes, at, links, partNode, userNode, partLink, runNodes, drops };
  }

  // ---------- The solver ----------
  // With the demands fixed, the pressure everywhere is the outlet's less losses that depend only on the flows: so each
  // pattern of demands is solved once (global gradient method, as in EPANET; loops are fine) and remembered.
  // Pipe: dp = 450 q^1.85 L / (d^5 p1) (Atlas Copco: bar, L/s of free air, m, mm, bar absolute). Parts: dp = K q^2.
  // Returns H (each node's pressure relative to the outlet: 0 at the outlet, less downstream; -Infinity with no air) and Q.
  const Q0 = 0.02; // below this flow (L/s) a link is taken as straight-line (keeps the matrix sound with no flow)
  function law(l, q, p1) {
    const aq = Math.abs(q);
    if (l.type === 'pipe') { const r = l.c / p1; if (aq < Q0) { const g = r * Math.pow(Q0, 0.85); return [g * q, g]; } const t = r * Math.pow(aq, 0.85); return [t * q, 1.85 * t]; }
    if (aq < Q0) { const g = l.K * Q0; return [g * q, g]; }
    return [l.K * aq * q, 2 * l.K * aq];
  }
  // conjugate gradients with a diagonal preconditioner, on the network's matrix (symmetric, positive definite)
  function pcg(nu, diag, ei, ej, ew, b, x) {
    const Ax = v => { const y = new Float64Array(nu); for (let i = 0; i < nu; i++) y[i] = diag[i] * v[i]; for (let k = 0; k < ei.length; k++) { const i = ei[k], j = ej[k], w = ew[k]; y[i] -= w * v[j]; y[j] -= w * v[i]; } return y; };
    const r = new Float64Array(nu), z = new Float64Array(nu), p = new Float64Array(nu);
    const y0 = Ax(x); let bn = 0; for (let i = 0; i < nu; i++) { r[i] = b[i] - y0[i]; bn += b[i] * b[i]; }
    bn = Math.sqrt(bn) || 1;
    for (let i = 0; i < nu; i++) { z[i] = r[i] / diag[i]; p[i] = z[i]; }
    let rz = 0; for (let i = 0; i < nu; i++) rz += r[i] * z[i];
    for (let it = 0; it < 4 * nu + 20; it++) {
      const Ap = Ax(p); let pAp = 0; for (let i = 0; i < nu; i++) pAp += p[i] * Ap[i];
      if (!(pAp > 0)) break;
      const a = rz / pAp; let rn = 0;
      for (let i = 0; i < nu; i++) { x[i] += a * p[i]; r[i] -= a * Ap[i]; rn += r[i] * r[i]; }
      if (Math.sqrt(rn) < 1e-12 * bn) break;
      let rz2 = 0; for (let i = 0; i < nu; i++) { z[i] = r[i] / diag[i]; rz2 += r[i] * z[i]; }
      const bt = rz2 / rz; rz = rz2;
      for (let i = 0; i < nu; i++) p[i] = z[i] + bt * p[i];
    }
    return x;
  }
  function solve(net, dem, shut, p1) {
    const n = net.nodes.length, m = net.links.length, links = net.links;
    const on = links.map(l => !(l.type === 'part' && l.hand && shut && shut[l.id]));
    const adj = Array.from({ length: n }, () => []);
    links.forEach((l, k) => { if (on[k]) { adj[l.a].push(k); adj[l.b].push(k); } });
    const reach = new Uint8Array(n), stack = [0]; reach[0] = 1;
    while (stack.length) { const i = stack.pop(); for (const k of adj[i]) { const l = links[k], j = l.a === i ? l.b : l.a; if (!reach[j]) { reach[j] = 1; stack.push(j); } } }
    const idx = new Int32Array(n).fill(-1); let nu = 0; for (let i = 1; i < n; i++) if (reach[i]) idx[i] = nu++;
    const D = new Float64Array(n); for (let i = 0; i < n; i++) if (reach[i] && dem[i]) D[i] = dem[i];
    const H = new Float64Array(n), Q = new Float64Array(m), live = [];
    for (let k = 0; k < m; k++) if (on[k] && reach[links[k].a] && reach[links[k].b]) live.push(k);
    let x = new Float64Array(nu);
    for (let it = 0; it < 40; it++) {
      const diag = new Float64Array(nu), F = new Float64Array(nu), ei = [], ej = [], ew = [], Pk = new Float64Array(m), Yk = new Float64Array(m);
      for (let i = 1; i < n; i++) if (idx[i] >= 0) F[idx[i]] -= D[i];
      for (const k of live) {
        const l = links[k], [h, g] = law(l, Q[k], p1), pk = 1 / g, yk = pk * h; Pk[k] = pk; Yk[k] = yk;
        const ia = idx[l.a], ib = idx[l.b];
        if (ia >= 0) { diag[ia] += pk; F[ia] -= Q[k] - yk; }
        if (ib >= 0) { diag[ib] += pk; F[ib] += Q[k] - yk; }
        if (ia >= 0 && ib >= 0) { ei.push(ia); ej.push(ib); ew.push(pk); }
      }
      for (let i = 0; i < nu; i++) if (!(diag[i] > 0)) diag[i] = 1e-9;
      x = pcg(nu, diag, ei, ej, ew, F, x);
      for (let i = 1; i < n; i++) if (idx[i] >= 0) H[i] = x[idx[i]];
      let dq = 0;
      for (const k of live) { const l = links[k], q = Q[k] - Yk[k] + Pk[k] * (H[l.a] - H[l.b]); dq = Math.max(dq, Math.abs(q - Q[k])); Q[k] = q; }
      if (dq < 1e-5 && it > 1) break;
    }
    for (let i = 1; i < n; i++) if (!reach[i]) H[i] = -Infinity;
    return { H, Q, reach };
  }

  // ---------- The room: compressors, receiver, dryer and filters ----------
  // Shared by the air test and the line. step(dt, demand) moves the receiver pressure on and runs the compressors'
  // controls; out(q) is the pressure at the header outlet for the flow leaving the room.
  function plant(sys, g) {
    const pads = sys.pads, R = pads['R-1'] ? RECVS[pads['R-1'].model] : null, Dp = pads['D-1'], Dr = Dp && Dp.model ? DRYERS[Dp.model] : null;
    let pipeL = 0; for (const id in g.runs) { const gr = g.runs[id]; if (gr.len) pipeL += gr.len * Math.PI / 4 * Math.pow(SIZES[gr.r.size].id / 1000, 2) * 1000; }
    const V = (R ? R.L : 0) + 25 + pipeL + 22; // the receiver, the compressors' and dryer's insides, your pipes and the header stub
    let K = 0; if (Dr) K += Dr.dp / (Dr.rated * Dr.rated);
    if (Dp && Dp.gp) K += RFILT.gp.dp / (RFILT.gp.rated * RFILT.gp.rated);
    if (Dp && Dp.coal) K += RFILT.coal.dp / (RFILT.coal.rated * RFILT.coal.rated);
    const cs = comps(sys).map((c, i) => ({ id: c.id, d: c.d, set: c.set, cutIn: c.set - 1, mode: 'auto', state: i ? 'off' : c.d.ctl === 'ss' ? 'off' : c.d.ctl === 'vsd' ? 'run' : 'unload', q: 0, heat: 0, trip: false, starts: 0, loads: 0, loadT: 0, runT: 0, unT: 0, kwh: 0, kw: 0, lead: i === 0, startAt: [] }));
    const top = cs.length ? Math.max(...cs.map(c => c.set)) : 7;
    const pl = { V, K, R, Dr, cs, p: top, t: 0, purge: Dr && Dr.purge ? Dr.purge * Dr.rated : 0, drain: pads['R-1'] ? DRAINS[pads['R-1'].drain].loss : 0, kwh: 0, qin: 0, qout: 0, events: [],
      out(q) { return pl.p - K * q * q; },
      start(c) { c.starts++; c.startAt.push(pl.t); },
      step(dt, dem) {
        pl.t += dt;
        const p = pl.p, f = clamp((p + PA) / (6.5 + PA), 0, 1); // as the pressure sags, the line draws less
        const running = cs.some(c => c.state === 'load' || c.state === 'run' || c.state === 'unload');
        const qout = dem * f + pl.drain + (running ? pl.purge : 0);
        let qin = 0;
        for (const c of cs) {
          const d = c.d;
          // (Step 6 Part 7b) locked out at its disconnect: no power, so it doesn't run (a latched shutdown stays latched)
          if (c.lock) { c.state = c.trip ? 'trip' : 'off'; c.q = 0; c.heat = Math.max(0, c.heat - dt * (d.duty || 0.5)); }
          else if (c.mode === 'off') { if (c.state !== 'off') c.state = 'off'; c.q = 0; }
          // a thermal trip resets itself once it has cooled; a controller's high-temperature shutdown (c.latch) waits for
          // its switch to go Off and back to Auto
          else if (c.trip) { c.state = 'trip'; c.q = 0; c.heat -= dt * (d.duty || 0.5); if (c.heat <= 0) { c.heat = 0; if (!c.latch) { c.trip = false; c.state = 'off'; } } }
          else if (d.ctl === 'lu') {
            if (c.state === 'off') { if (p <= c.cutIn) { pl.start(c); c.state = 'load'; c.loads++; } }
            else if (c.state === 'load') { if (p >= c.set) { c.state = 'unload'; c.unT = 0; } }
            else { c.unT += dt; if (p <= c.cutIn) { c.state = 'load'; c.loads++; } else if (c.unT >= RUN_ON) c.state = 'off'; }
            c.q = c.state === 'load' ? d.fad : 0;
          } else if (d.ctl === 'ss') {
            if (c.state === 'off') { if (p <= c.cutIn) { pl.start(c); c.state = 'run'; } }
            else if (p >= c.set) c.state = 'off';
            c.q = c.state === 'run' ? d.fad : 0;
            if (d.duty) {
              c.heat = Math.max(0, c.heat + (c.state === 'run' ? 1 - d.duty : c.hot ? 0 : -d.duty) * dt); // a cooler packed with dust keeps its heat in
              if (c.heat > HEAT_TRIP) { c.trip = true; c.state = 'trip'; c.q = 0; pl.events.push({ k: 'trip', id: c.id, t: pl.t }); }
            }
          } else {
            // the VSD holds set - 0.3: it makes what goes out, plus a little to close the gap, between its slowest and fastest.
            // Wanting less than its slowest, it overshoots to its setting and unloads (and stops after its run-on time)
            const tgt = c.set - 0.3;
            if (c.state === 'off') { if (p <= tgt - 0.2) { pl.start(c); c.state = 'run'; } }
            else if (c.state === 'unload') { c.unT += dt; if (p <= tgt - 0.2) { c.state = 'run'; c.loads++; } else if (c.unT >= RUN_ON) c.state = 'off'; }
            if (c.state === 'run') {
              const want = qout - qin + (tgt - p) * V / (PA * 4);
              if (want < d.min && p >= c.set) { c.state = 'unload'; c.unT = 0; c.q = 0; } else c.q = clamp(want, d.min, d.fad);
            } else c.q = 0;
          }
          // (Part 7b) a cooler packed with dust: the discharge gets hotter while it makes air, until its controller shuts it down
          if (c.hot && (c.state === 'load' || c.state === 'run')) { c.heat += dt; if (c.heat > HEAT_TRIP) { c.trip = true; c.latch = true; c.state = 'trip'; c.q = 0; pl.events.push({ k: 'hot', id: c.id, t: pl.t }); } }
          if (c.state === 'load' || c.state === 'run') { c.runT += dt; c.loadT += dt; } else if (c.state === 'unload') c.runT += dt;
          // power: a screw unloaded runs on 30%; a VSD's power follows its speed; 7% more for every bar over 7
          const kwp = d.kw * 1.15, pf = 1 + 0.07 * (p - 7);
          c.kw = c.state === 'load' || (c.state === 'run' && d.ctl === 'ss') ? kwp * pf : c.state === 'unload' ? kwp * (d.ctl === 'vsd' ? 0.2 : 0.3) : c.state === 'run' ? kwp * (0.12 + 0.88 * c.q / d.fad) * pf : 0;
          c.kwh += c.kw * dt / 3600; c.made = (c.made || 0) + c.q * dt;
          qin += c.q;
        }
        const dryKw = Dr && Dr.kw && running ? Dr.kw : 0;
        pl.kwh += (cs.reduce((s, c) => s + c.kw, 0) + dryKw) * dt / 3600;
        pl.p = Math.max(0, p + (qin - qout) * PA / V * dt);
        pl.qin = qin; pl.qout = qout;
        return pl.p;
      }
    };
    return pl;
  }
  // Leaks: a little at every joint of your pipes and the room, always on (and a timer drain's blasts)
  function leaks(sys, g) {
    let q = LEAK.room;
    for (const r of sys.runs) {
      const gr = g.runs[r.id]; if (!gr || !gr.len) continue;
      q += gr.bends.length * LEAK.bend + r.parts.length * LEAK.part;
      for (const k of ['a', 'b']) if (r[k] && r[k].run) q += LEAK.tee; else if (r[k]) q += LEAK.end;
    }
    return q;
  }

  // ---------- Pressure at each user, for a demand pattern ----------
  // the filter-regulator holds its setting if it gets enough; the parts after it lose a little more
  function userP(net, sol, u, pOut) {
    const dr = net.drops[u.id]; if (!dr) return { p: 0, pin: 0, noDrop: true };
    const H = sol.H, hu = H[dr.user];
    if (!(hu > -Infinity)) return { p: 0, pin: 0, pfr: 0, shut: true };
    if (dr.frIn < 0) { const p = Math.max(0, pOut + hu); return { p, pin: p, pfr: p }; }
    const pin = pOut + H[dr.frIn], pfr = Math.min(dr.set, pOut + H[dr.frOut]), p = pfr - (H[dr.frOut] - hu);
    return { p: Math.max(0, p), pin: Math.max(0, pin), pfr: Math.max(0, pfr) };
  }

  // ---------- The checks (live in the planner) ----------
  function checks(sysIn, ctx) {
    const sys = normSys(sysIn) || empty(), F = FAC(), PI = PIPE(), g = geom(sys, ctx), net = network(sys, g, ctx), out = [], bad = { pad: {}, run: {}, part: {}, user: {} };
    const add = (id, ok, yes, no) => out.push({ id, ok: !!ok, text: ok ? yes : no });
    const cs = comps(sys), pads = sys.pads;
    // 1. the room
    add('comp', cs.length, `${list(cs.map(c => c.id))}: ${list(cs.map(c => COMP_KINDS[c.d.kind].toLowerCase() + ' ' + c.d.spec.split(',')[0]))}`, 'Put a compressor on C-1');
    if (!cs.length) bad.pad['C-1'] = 'empty';
    add('recv', pads['R-1'], 'A receiver on R-1 stores air for the peaks', 'Put a receiver on R-1: without one the compressor loads and unloads with every puff');
    if (!pads['R-1']) bad.pad['R-1'] = 'empty';
    const dry = pads['D-1'] && pads['D-1'].model;
    add('dry', dry, 'A dryer on D-1 takes the water out', 'Put a dryer on D-1: wet air rusts the pipe and the valves stick');
    if (!dry) bad.pad['D-1'] = 'empty';
    // an oil-injected compressor puts a little oil in the air: a coalescing filter after the dryer takes it out
    const oily = cs.filter(c => c.d.oil).map(c => c.id), coalOK = !!(pads['D-1'] && pads['D-1'].coal);
    add('rfilt', !oily.length || coalOK, coalOK ? 'A coalescing filter after the dryer takes out the oil' : cs.length ? 'Oil-free compressors: no oil in the air' : 'No compressor yet',
      `${list(oily)} put${oily.length > 1 ? '' : 's'} a little oil in the air: fit a coalescing filter after the dryer, on D-1, or every machine's exhaust blows oil mist near the product`);
    if (oily.length && !coalOK) bad.pad['D-1'] = bad.pad['D-1'] || 'filter';
    // 2. every pipe joined at both ends, one pipe to a port, fed from the room
    const loose = [], double = [], use = {};
    for (const r of sys.runs) {
      if (!r.a || !r.b) { loose.push(r.id); bad.run[r.id] = 'loose'; }
      for (const k of ['a', 'b']) { const e = r[k]; if (e && e.to) (use[e.to] = use[e.to] || []).push(r.id); }
      if (r.a && r.b && r.a.to && r.a.to === r.b.to) { loose.push(r.id); bad.run[r.id] = 'loose'; }
      for (const k of ['a', 'b']) { const e = r[k]; if (e && e.to && e.to !== 'room' && ctx && !userOf(ctx, e.to)) { loose.push(r.id + ` (${e.to} is not on the line)`); bad.run[r.id] = 'loose'; } }
    }
    for (const k in use) if (use[k].length > 1) { double.push((k === 'room' ? 'the header outlet' : k) + ' (' + list(use[k]) + ')'); use[k].forEach(id => { bad.run[id] = 'double'; }); }
    add('ends', !loose.length && !double.length, sys.runs.length ? 'Every pipe is joined at both ends, one pipe to an inlet' : 'No pipes yet',
      loose.length ? 'Open ends blow air away: join ' + list(loose.slice(0, 4)) + ' at both ends' : 'Two pipes on one inlet (tee off instead): ' + list(double));
    // fed from the header outlet: which runs and users the room reaches (all valves open)
    const sol0 = solve(net, new Float64Array(net.nodes.length), null, 8.5);
    const dead = sys.runs.filter(r => { const s = net.runNodes[r.id]; return !s || !s.some(i => sol0.reach[i]); }).map(r => r.id);
    dead.forEach(id => { bad.run[id] = bad.run[id] || 'dead'; });
    add('fed', sys.runs.length && !dead.length, 'Every pipe is fed from the header outlet', !sys.runs.length ? 'Run the header from the header outlet (by the compressor room)' : 'Not fed from the header outlet: ' + list(dead.slice(0, 4)));
    // 3. every machine that uses air has a drop
    const noAir = ctx ? ctx.users.filter(u => !net.drops[u.id] || !(sol0.H[net.drops[u.id].user] > -Infinity)) : [];
    noAir.forEach(u => { bad.user[u.id] = 'noair'; });
    add('users', ctx && ctx.users.length && !noAir.length, ctx ? `Every machine that uses air has a drop (${ctx.users.length})` : 'No line', 'No air to ' + list(noAir.map(u => u.kind === 'mach' ? 'the ' + u.name : u.id)) + ': run a drop to ' + (noAir.length > 1 ? 'each' : 'it'));
    // 4. a filter-regulator on each machine's drop, and a ball valve ahead of it
    const noFR = [], noBall = [];
    if (ctx) for (const u of ctx.users) {
      const dr = net.drops[u.id]; if (!dr) continue;
      const gr = g.runs[dr.run], ps = gr ? gr.parts : [];
      if (u.kind === 'mach' && !dr.fr) { noFR.push(u.name); bad.run[dr.run] = bad.run[dr.run] || 'fr'; }
      // a ball valve between the header and the regulator (or the user, where there is no regulator)
      const frP = dr.fr ? ps.find(p => p.id === dr.fr) : null, lim = frP ? frP.s : (dr.end === 'b' ? gr.len : 0);
      const ok = ps.some(p => p.kind === 'ball' && (dr.end === 'b' ? p.s < lim : p.s > lim));
      if (!ok) { noBall.push(u.kind === 'mach' ? u.name : u.id); bad.run[dr.run] = bad.run[dr.run] || 'ball'; }
    }
    add('fr', !noFR.length, 'A filter-regulator on each machine\'s drop', 'No filter-regulator on the drop to the ' + list(noFR) + ': it would get the header\'s full pressure, and its dirt');
    add('ball', !noBall.length, 'A ball valve on each drop, ahead of the regulator', 'Put a ball valve on the drop to the ' + list(noBall) + ', ahead of its regulator: you can\'t change the regulator without shutting the whole header');
    // 5. within reach: valves and regulators at 2 m or lower, and you can walk up to them
    const far = [];
    const W = F && ctx && ctx.v ? F.walkMap(F.blocksFor(ctx.L.m, ctx.v.links, ctx.v.cat, true)) : null;
    for (const id in g.runs) for (const p of g.runs[id].parts) if (p.def.hand || p.def.reg) {
      if (p.pos[1] > HAND_MAX) { far.push(`${p.id} (${fm(p.pos[1])} up: keep it at 2 m or lower)`); bad.part[p.id] = 'far'; }
      else if (W && W.reach(p.pos[0], p.pos[1], p.pos[2], 0.2) > F.WALK.reach - F.WALK.margin) { far.push(p.id); bad.part[p.id] = 'far'; }
    }
    add('reach', !far.length, 'You can reach every ball valve and regulator', 'You can\'t reach ' + list(far.slice(0, 4)) + (far.length > 4 ? ` and ${far.length - 4} more` : ''));
    // 6. oil-free air where it touches the product (the rinser blows it into the bottles)
    const oilFree = cs.length && cs.every(c => !c.d.oil);
    const rin = ctx ? ctx.users.find(u => u.id === 'rinser') : null;
    let oilOK = true, oilWhy = '';
    if (rin && net.drops.rinser) {
      const ps = (g.runs[net.drops.rinser.run] || { parts: [] }).parts.map(p => p.kind);
      const ster = ps.includes('sterile'), co = ps.includes('coal'), ca = ps.includes('carbon');
      oilOK = ster && (oilFree || (co && ca));
      oilWhy = !ster ? 'a sterile filter' : !co && !ca ? 'a coalescing filter and a carbon filter (or oil-free compressors)' : !co ? 'a coalescing filter' : 'a carbon filter';
      if (!oilOK) bad.run[net.drops.rinser.run] = bad.run[net.drops.rinser.run] || 'oil';
    }
    add('oil', oilOK, rin ? 'Oil-free, sterile air at the rinser (it blows into the bottles)' : 'No air touches the product', `The rinser blows air into the bottles: its drop needs ${oilWhy}`);
    // 7. no lubricators in a food plant
    const lubes = []; for (const id in g.runs) for (const p of g.runs[id].parts) if (p.def.lube) { lubes.push(p.id); bad.part[p.id] = 'lube'; }
    add('lube', !lubes.length, 'No lubricators: no oil mist near the product', 'Take ' + list(lubes) + ' out: no lubricators in a food plant (the oil mist from the exhausts lands on the product)');
    // 8. clear of the walls, parts with room between them
    const hits = [];
    for (const id in g.runs) {
      const gr = g.runs[id]; if (!gr.pts.length) continue;
      if (gr.wall) { hits.push(`${id} runs into ${gr.wall}`); bad.run[id] = 'hit'; }
      gr.parts.forEach((p, k) => { if (k && p.s - gr.parts[k - 1].s < 0.15 - 1e-6) { hits.push(`${gr.parts[k - 1].id} and ${p.id} are too close together on ${id}`); bad.part[p.id] = 'hit'; } });
    }
    add('clear', !hits.length, 'Pipes clear of the walls, parts with room to work on them', 'In the way: ' + list(hits.slice(0, 4)) + (hits.length > 4 ? ` and ${hits.length - 4} more` : ''));
    const ready = cs.length > 0 && !!(ctx && ctx.users.some(u => net.drops[u.id] && sol0.H[net.drops[u.id].user] > -Infinity));
    return { checks: out, ok: out.every(c => c.ok), ready, bad, g, net, sys };
  }

  // ---------- The demand ----------
  // The makers' figures as pulses at your job's rate: each machine's valve opens for its time once a bottle (or a case)
  function designUsers(ctx, size) {
    const takt = 900 / (ctx.rate || 480);
    return ctx.users.map(u => {
      if (u.kind === 'aodd') return { u, bleed: 0, pulses: [{ o: 0, q: aoddAir(u.air), on: 1, period: 1, phase: 0 }] };
      const U = USE[u.id];
      return { u, bleed: U.bleed, pulses: U.pulses.map(([o, q, on, every], j) => { const per = every * takt; return { o, q, on: typeof on === 'function' ? on(size) : on, period: per, phase: ((u.i * 0.37 + j * 0.21) % 1) * per }; }) };
    });
  }
  const pulseQ = (du, t) => { let q = du.bleed; for (const p of du.pulses) if (((t + p.phase) % p.period) < p.on) q += p.q; return q; };
  function designAvg(ctx, size) { return designUsers(ctx, size).reduce((s, du) => s + du.bleed + du.pulses.reduce((a, p) => a + p.q * Math.min(1, p.on / p.period), 0), 0); }

  // ---------- The air test ----------
  // A leak-down with the line stopped, then 5 minutes of the makers' air demand at your job's rate (the bigger bottle) through
  // every pipe, and 25 minutes more of the compressor room alone with the same demand, to see how the compressors cycle
  function commission(sysIn, ctx) {
    const sys = normSys(sysIn) || empty(), C = checks(sys, ctx), lines = [], notes = [];
    const res = { pass: false, lines, notes, checks: C.checks, key: keyOf(sys) + '|' + (ctx ? ctx.key : ''), sz: ctx ? ctx.sizes.join() : '', at: Date.now(), trace: [], users: [], comps: [] };
    if (!C.ready || !ctx) { lines.push({ pass: false, text: 'The test needs a compressor, and the header piped to at least one machine.' }); return res; }
    const { g, net } = C, cs = comps(sys), cap = capacity(sys), size = ctx.sizes.includes(1000) ? 1000 : 500;
    const p1 = Math.max(...cs.map(c => c.set)) - 0.5 + PA;
    const qLeak = leaks(sys, g), du = designUsers(ctx, size), avg = designAvg(ctx, size), cache = new Map();
    const pl = plant(sys, g), n = net.nodes.length;
    const users = ctx.users.map(u => ({ u, min: Infinity, minIn: Infinity, sum: 0, n: 0, lowT: 0 }));
    // the leak-down: line stopped, so the compressors only make up the leaks (and the drain and the dryer's purge)
    const qStill = qLeak + pl.drain; // the leaks and a timer drain's blasts (a desiccant dryer's purge is said apart)
    // a ball valve you left shut in the plan stays shut in the test
    const shut = {}; for (const r of sys.runs) for (const p of r.parts) if (PARTS[p.kind].hand && p.open === 0) shut[p.id] = true;
    const shutIds = Object.keys(shut);
    // 5 minutes of the line
    const dt = 0.1, T = 300; let dpHdr = 0, dpSum = 0, dpN = 0, maxDry = 0, qPeak = 0;
    for (let k = 0; k < T / dt; k++) {
      const t = k * dt, dem = new Float64Array(n); let key = '', tot = qLeak;
      du.forEach((d, i) => { const q = pulseQ(d, t), ni = net.userNode[d.u.id]; dem[ni] = q; tot += q; key += Math.round(q * 10) + ','; });
      let sol = cache.get(key); if (!sol) { sol = solve(net, dem, shut, p1); cache.set(key, sol); }
      pl.step(dt, tot);
      const pOut = pl.out(pl.qout);
      maxDry = Math.max(maxDry, pl.qout); qPeak = Math.max(qPeak, tot);
      let worstIn = Infinity;
      users.forEach(s => { const r = userP(net, sol, s.u, pOut); s.min = Math.min(s.min, r.p); s.minIn = Math.min(s.minIn, r.pin); s.sum += r.p; s.n++; if (r.p < MIN_OK) s.lowT += dt; if (!r.shut && !r.noDrop) worstIn = Math.min(worstIn, r.pin); });
      if (worstIn < Infinity) { const dh = pOut - worstIn; dpHdr = Math.max(dpHdr, dh); dpSum += dh; dpN++; }
      if (k % 10 === 0) res.trace.push({ t: Math.round(t), p: Math.round(pl.p * 100) / 100, q: r1(tot), st: pl.cs.map(c => c.state[0]).join('') });
    }
    // then 25 more minutes of the room alone, with the same demand: how often the compressors load and start needs longer
    const T2 = 1800;
    for (let k = Math.round(T / dt); k < T2 / dt; k++) { const t = k * dt; let tot = qLeak; for (const d of du) tot += pulseQ(d, t); pl.step(dt, tot); qPeak = Math.max(qPeak, tot); }
    // ---- the lines ----
    for (const c of C.checks) lines.push({ pass: c.ok, text: c.text, check: c.id });
    // leaks, measured the way a plant does it: line stopped, how much of the time the compressor loads
    const leakPct = cap ? qStill / cap * 100 : 100;
    const purgeTxt = pl.purge ? `. The desiccant dryer's purge uses another ${fls(pl.purge)} whenever a compressor runs` : '';
    lines.push(leakPct <= 10 ? { pass: true, text: `Leak-down with the line stopped: the compressors make up ${fls(qStill)} of leaks, ${Math.round(leakPct)}% of what they can make (10% or less is a tight system)${purgeTxt}` }
      : { pass: false, text: `Leak-down with the line stopped: ${fls(qStill)} is going nowhere, ${Math.round(leakPct)}% of what the compressors can make. More than 10% is a leaky system${purgeTxt}` });
    // the pressure at every machine
    const low = users.filter(s => s.min < MIN_OK - 1e-6).sort((a, b) => a.min - b.min);
    const lowest = users.slice().sort((a, b) => a.min - b.min)[0];
    if (!low.length) lines.push({ pass: true, text: `Every machine got at least ${fbar(lowest.min)} through the run (the makers want ${MIN_OK.toFixed(1)} or more)` });
    else {
      const s = low[0], dr = net.drops[s.u.id], set = dr && dr.set ? dr.set : MIN_OK, pRecMin = Math.min(...res.trace.map(q => q.p));
      const cutMin = Math.min(...pl.cs.map(c => c.cutIn));
      const why = s.min <= 0.01 && shutIds.length ? `${list(shutIds)} ${shutIds.length > 1 ? 'are' : 'is'} shut`
        : pl.cs.some(c => c.trip || c.heat > 0 && c.d.duty && c.state === 'trip') ? 'a compressor overheated and tripped'
        : pRecMin < Math.min(...pl.cs.map(c => c.cutIn)) - 0.3 ? `the compressors can't keep up: the receiver fell to ${fbar(pRecMin)}`
          : cutMin < set + 0.6 ? `the compressors are set too low: ${list(pl.cs.map(c => `${c.id} loads again at ${fbar(c.cutIn)}`))}, and a regulator set at ${fbar(set)} needs about ${fbar(set + 0.6)} coming in`
          : s.minIn < set + 0.3 ? `only ${fbar(s.minIn)} reaches its regulator: the header and its drop lose too much on the way`
            : `its regulator is set at ${fbar(set)}`;
      lines.push({ pass: false, text: `The ${s.u.kind === 'mach' ? s.u.name : s.u.id} got down to ${fbar(s.min)} (the makers want ${MIN_OK.toFixed(1)}): ${why}${low.length > 1 ? `. ${low.length - 1} more machine${low.length > 2 ? 's' : ''} ran short too` : ''}` });
    }
    // the header: 0.1 bar or less from the header outlet to the farthest regulator, on average
    const dpAvg = dpN ? dpSum / dpN : 0;
    lines.push(dpAvg <= 0.1 + 1e-9 ? { pass: true, text: `The header loses ${fbar(dpAvg)} on average from the header outlet to the farthest regulator, ${fbar(dpHdr)} at the worst moment (0.1 bar or less is the aim)` }
      : { pass: false, text: `The header loses ${fbar(dpAvg)} on average from the header outlet to the farthest regulator (${fbar(dpHdr)} at the worst moment): 0.1 bar or less is the aim. A bigger header pays for itself: every bar the compressors make up for costs about 7% more power` });
    // capacity with 25% to spare
    const need = (avg + qLeak + pl.drain + pl.purge) * 1.25;
    lines.push(cap >= need ? { pass: true, text: `The compressors can make ${fls(cap)} for an average of ${fls(avg + qLeak + pl.drain + pl.purge)} at ${ctx.rate} a shift: ${Math.round((cap / (need / 1.25) - 1) * 100)}% to spare` }
      : { pass: false, text: `The compressors can make ${fls(cap)}, but the line needs ${fls(avg + qLeak + pl.drain + pl.purge)} on average at ${ctx.rate} a shift, plus 25% to spare: ${fls(need)}` });
    // cycling: a screw likes a load cycle of at least 30 s; a motor no more than its starts an hour
    const cyc = [], hot = [];
    for (const c of pl.cs) {
      const perMin = c.loads / (T2 / 60), perHour = c.starts * 3600 / T2;
      if (c.d.ctl === 'lu' && perMin > 2) cyc.push(`${c.id} loads ${perMin.toFixed(1)} times a minute (a screw wants 2 or fewer)`);
      if (perHour > c.d.starts) cyc.push(`${c.id}'s motor would start ${Math.round(perHour)} times an hour (it is rated for ${c.d.starts})`);
      const tripped = c.trip || pl.events.some(e => e.k === 'trip' && e.id === c.id);
      if (c.d.duty && (tripped || c.runT / T2 > c.d.duty + 0.02)) hot.push(`${c.id} ran ${Math.round(c.runT / T2 * 100)}% of the time${tripped ? ' and overheated: its thermal tripped' : ''} (it is rated for ${Math.round(c.d.duty * 100)}%)`);
      res.comps.push({ id: c.id, model: c.d, load: c.loadT / T2, run: c.runT / T2, loads: c.loads, starts: c.starts, kwh: c.kwh, trip: tripped, speed: c.loadT ? (c.made || 0) / c.loadT / c.d.fad : 0 });
    }
    const R = sys.pads['R-1'] ? RECVS[sys.pads['R-1'].model] : null;
    const short = [];
    if (cyc.length) short.push(list(cyc) + (R && R.L < 2000 ? ': a bigger receiver evens it out' : !R ? ': it needs a receiver' : ''));
    if (hot.length) short.push(list(hot) + ': a production line needs a compressor rated for continuous duty');
    lines.push(!short.length ? { pass: true, text: `No short cycling in 30 minutes of the line: ${pl.cs.map(c => `${c.id} ${c.d.ctl === 'lu' ? `${(c.loads / (T2 / 60)).toFixed(1)} loads a minute` : `${Math.round(c.starts * 3600 / T2)} starts an hour`}`).join(', ')}` }
      : { pass: false, text: short.join('. ') });
    // the dryer: rated for all the compressors can push through it
    const Dr = sys.pads['D-1'] && sys.pads['D-1'].model ? DRYERS[sys.pads['D-1'].model] : null;
    if (Dr) lines.push(Dr.rated >= cap - 1e-9 ? { pass: true, text: `${Dr.name} is rated for the ${fls(cap)} the compressors can make` }
      : { pass: false, text: `${Dr.name} is rated ${fls(Dr.rated)}, but the compressors can push ${fls(cap)} through it: over its rating the water gets past` });
    // ---- notes ----
    const kwh = pl.kwh, kw = kwh / (T2 / 3600);
    notes.push(`The air takes about ${kw.toFixed(1)} kW on average: about ${money(kw * HOURS * PRICE_KWH)} a year at ${HOURS.toLocaleString('en-US')} hours and ${money(PRICE_KWH * 100) .replace('$', '')} cents a kWh`);
    for (const c of res.comps) notes.push(!c.load ? `${c.id} stood by: it never had to start` : c.model.ctl === 'vsd' ? `${c.id} ran ${Math.round(c.load * 100)}% of the time, at ${Math.round(c.speed * 100)}% of its top speed on average`
      : `${c.id} ${c.model.ctl === 'lu' ? 'loaded' : 'ran'} ${Math.round(c.load * 100)}% of the time, ${c.model.ctl === 'lu' ? times(c.loads) : 'started ' + times(c.starts)} in 30 minutes`);
    if (sys.pads['D-1'] && sys.pads['D-1'].coal && !sys.pads['D-1'].gp) notes.push('D-1 has a coalescing filter with no general-purpose filter ahead of it: the dirt clogs it in weeks');
    if (cs.length === 1) notes.push(`There is no standby: if ${cs[0].id} breaks down, the line stops when the receiver runs down`);
    else { const big = cs.slice().sort((a, b) => b.d.fad - a.d.fad)[0], rest = cap - big.d.fad, nd = avg + qLeak; notes.push(rest >= nd ? `If ${big.id} breaks down, ${cs.filter(c => c !== big).map(c => c.id).join(' and ')} alone can carry the line (${fls(rest)} for ${fls(nd)})` : `If ${big.id} breaks down, ${cs.filter(c => c !== big).map(c => c.id).join(' and ')} alone makes ${fls(rest)} of the ${fls(nd)} the line needs`); }
    if (sys.pads['R-1'] && sys.pads['R-1'].drain === 'manual') notes.push('R-1 has a manual drain: someone has to open it every shift, or the water goes on to the dryer');
    if (sys.pads['R-1'] && sys.pads['R-1'].drain === 'timer') notes.push(`R-1's timer drain blows about ${fls(DRAINS.timer.loss)} of good air away, around the clock`);
    if (Dr && Dr.purge) notes.push(`The desiccant dryer purges ${fls(pl.purge)} whenever a compressor runs`);
    notes.push(`Peak demand in the run: ${fls(qPeak)} for a moment, when several valves opened together (the receiver covers it)`);
    if (ctx.rate > 480) notes.push('Faster machines (in the wiring part) will use this air at your job\'s rate: the line as it is runs slower, so it uses less until then');
    const b = bom(sys, g); notes.push(`Compressor room, pipe and parts: ${money(b.total)}`);
    res.users = users.map(s => ({ id: s.u.id, name: s.u.kind === 'mach' ? s.u.name : s.u.id, min: s.min, minIn: s.minIn, avg: s.n ? s.sum / s.n : 0 }));
    res.pass = lines.every(l => l.pass);
    res.avg = avg; res.leak = qStill; res.cap = cap; res.dpHdr = dpHdr; res.dpAvg = dpAvg; res.kw = kw; res.size = size;
    return res;
  }

  // ---------- Parts list and prices ----------
  function bom(sys, g) {
    const rows = [], pads = sys.pads;
    for (const id of ['C-1', 'C-2']) if (pads[id]) rows.push({ tag: id, name: compName(pads[id].model), price: COMPS[pads[id].model].price });
    if (pads['R-1']) { const R = RECVS[pads['R-1'].model], dr = DRAINS[pads['R-1'].drain]; rows.push({ tag: 'R-1', name: R.name, price: R.price }); if (dr.price) rows.push({ tag: '', name: dr.name, price: dr.price }); }
    if (pads['D-1']) { const d = pads['D-1']; if (d.model) rows.push({ tag: 'D-1', name: DRYERS[d.model].name, price: DRYERS[d.model].price }); if (d.gp) rows.push({ tag: '', name: RFILT.gp.name, price: RFILT.gp.price }); if (d.coal) rows.push({ tag: '', name: RFILT.coal.name, price: RFILT.coal.price }); }
    const cs = comps(sys); if (cs.length) rows.push({ tag: '', name: `Room piping, ${cs.length === 2 ? 'two check and isolation valves' : 'a check and an isolation valve'}`, price: 420 * cs.length });
    const metres = {}, fits = {};
    for (const r of sys.runs) {
      const gr = g && g.runs[r.id];
      if (gr) { metres[r.size] = (metres[r.size] || 0) + gr.len; fits[r.size] = (fits[r.size] || 0) + (gr.bends || []).length; }
      for (const k of ['a', 'b']) if (r[k] && r[k].run) fits[r.size] = (fits[r.size] || 0) + 1;
      for (const p of r.parts) rows.push({ tag: p.id, name: PARTS[p.kind].name, price: Math.round(PARTS[p.kind].price * (r.size === '40' ? 1.3 : r.size === '63' ? 1.8 : 1)) });
    }
    for (const s of SIZE_IDS) if (metres[s]) rows.push({ tag: '', name: `${SIZES[s].name} aluminium air pipe, ${metres[s].toFixed(1)} m and ${fits[s] || 0} fittings`, price: Math.round(metres[s] * SIZES[s].m + (fits[s] || 0) * SIZES[s].fit) });
    return { rows, total: rows.reduce((s, r) => s + r.price, 0) };
  }

  // ---------- A suggested system ----------
  // The smallest compressor with 25% to spare, a receiver with a zero-loss drain, a refrigerated dryer sized for the
  // compressor with both filters; a 40 mm header from the outlet to the farthest machine,
  // a 25 mm drop teed off it to each of the others, each with a ball valve and a filter-regulator (and the rinser's filters).
  function suggest(ctx) {
    if (!ctx) return null;
    const PI = PIPE(), sys = empty(), avg = designAvg(ctx, ctx.sizes.includes(1000) ? 1000 : 500) + 1.2;
    const pick = avg * 1.25 <= 20 ? 'scr7' : avg * 1.25 <= 30 ? 'scr11' : 'vsd15';
    sys.pads['C-1'] = { model: pick, set: 7.5 };
    sys.pads['R-1'] = { model: pick === 'scr7' ? 'r500' : 'r1000', drain: 'zero' };
    sys.pads['D-1'] = { model: COMPS[pick].fad <= 30 ? 'ref30' : 'ref60', gp: 1, coal: 1 };
    if (!ctx.users.length) return normSys(sys);
    const out = ctx.outlet, dist = u => Math.abs(u.x - out.x) + Math.abs(u.z - out.z);
    const us = ctx.users.slice().sort((a, b) => dist(b) - dist(a));
    const dropParts = u => {
      const ps = [], at = h => r3(h - u.y); // d for a height on the drop: metres back up from the inlet
      if (u.kind === 'aodd') { ps.push({ kind: 'ball', d: at(Math.min(1.9, u.y + 0.6)), open: 1 }); return ps; }
      ps.push({ kind: 'ball', d: at(1.95), open: 1 }, { kind: 'fr', d: at(1.75), set: SET_FR });
      const fine = u.id === 'rinser' ? ['coal', 'carbon', 'sterile'] : (USE[u.id] && USE[u.id].clean) || [];
      fine.forEach((kind, i) => ps.push({ kind, d: at([1.6, 1.45, 1.3][i]) }));
      return ps;
    };
    const addParts = (r, ps) => { for (const p of ps) { p.id = nextTag(sys, PARTS[p.kind].tag); r.parts.push(p); } };
    // the header: from the outlet to the farthest machine (its last stretch is that machine's drop)
    const first = us[0], hdr = { id: 'CA-201', a: { to: 'room' }, b: { to: first.id }, size: '40', pick: -1, parts: [] };
    sys.runs.push(hdr);
    const gh = geom(normSys(sys), ctx).runs['CA-201'];
    addParts(hdr, dropParts(first));
    addParts(hdr, [{ kind: 'pt', s: r3(Math.min(gh.lo + 0.8, gh.hi)) }]);
    // each other machine: a drop teed off the header where it passes nearest (on the plan)
    for (const u of us.slice(1)) {
      let best = null;
      for (let s = gh.lo + 0.3; s <= gh.hi - 0.3 + 1e-9; s += 0.25) { const p = PI.pointAt(gh.pts, s).p, d = Math.abs(p[0] - u.x) + Math.abs(p[2] - u.z); if (!best || d < best.d - 1e-9) best = { d, s: r3(s) }; }
      if (!best) best = { s: r3(gh.lo) };
      while (sys.runs.some(q => q.a && q.a.run === 'CA-201' && Math.abs(q.a.s - best.s) < 0.25)) best.s = r3(best.s + 0.3 <= gh.hi ? best.s + 0.3 : best.s - 0.3); // one tee a spot
      const r = { id: nextTag(sys, 'CA'), a: { run: 'CA-201', s: best.s }, b: { to: u.id }, size: '25', pick: -1, parts: [] };
      sys.runs.push(r);
      addParts(r, dropParts(u));
    }
    return normSys(sys);
  }

  // ---------- On the line: the machines draw air from the system ----------
  // line.air: step(dt) once a scan (from the line's move), bar(i) for station i's pressure at its machine, and the room.
  function runtime(sysIn, ctx) {
    const sys = normSys(sysIn); if (!sys || !ctx) return null;
    const g = geom(sys, ctx), net = network(sys, g, ctx), cs = comps(sys);
    if (!cs.length) return null;
    const p1 = Math.max(...cs.map(c => c.set)) - 0.5 + PA, pl = plant(sys, g), qLeak = leaks(sys, g), n = net.nodes.length;
    const shut = {}; for (const r of sys.runs) for (const p of r.parts) if (PARTS[p.kind].hand && p.open === 0) shut[p.id] = true;
    const cache = new Map(), byIdx = {}, mon = {}, events = [];
    const us = ctx.users.map(u => ({ u, q: 0, p: 6, pin: 6 }));
    us.forEach(s => { if (s.u.kind === 'mach') byIdx[s.u.i] = s; });
    let sol = null, solKey = '', pOut = pl.p, line = null, gen = 0;
    const rt = {
      sys, g, net, pl, ctx, events, users: us, shut,
      // (Step 6 Part 7c) a leak after a machine's regulator (a cracked fitting at its valve manifold), by user id: L/s
      leak: {},
      // the line's move calls this once a scan
      step(dt, L) {
        line = L || line;
        let key = gen + ':', tot = qLeak;
        const dem = new Float64Array(n);
        for (const s of us) {
          let q = 0;
          if (s.u.kind === 'mach') {
            const st = line && line.stations[s.u.i];
            if (st && !st.dumped && !st.sfDump) { const U = USE[s.u.id]; if (st.out[0] || st.v > 0) q += U.bleed; for (const o in U.out) if (st.out[o]) q += U.out[o]; if (U.act) q += U.act(st); q += rt.leak[s.u.id] || 0; }
          } else {
            const pr = line && line.product; q = pr && pr.st && pr.st.run[s.u.id] ? aoddAir(s.u.air) : 0;
          }
          s.q = q; dem[net.userNode[s.u.id]] = q; tot += q; key += Math.round(q * 10) + ',';
        }
        if (key !== solKey) { sol = cache.get(key); if (!sol) { if (cache.size > 400) cache.clear(); sol = solve(net, dem, shut, p1); cache.set(key, sol); } solKey = key; }
        pl.step(dt, tot);
        pOut = pl.out(pl.qout);
        for (const s of us) {
          const r = userP(net, sol, s.u, pOut); s.p = r.p; s.pin = r.pin; s.pfr = r.pfr;
          // (Part 7c) a leak after the regulator pulls the machine's air down past what the regulator can make up
          if (rt.leak[s.u.id] && s.q > 0) s.p = Math.max(0, s.p - LEAK_SAG * rt.leak[s.u.id]);
          if (s.u.kind === 'aodd' && line && line.product && line.product.st) { line.product.st.air = line.product.st.air || {}; line.product.st.air[s.u.id] = Math.min(s.u.air, s.p); }
        }
        rt.watch(dt);
        for (const e of pl.events) if (e.k === 'hot') rt.say(null, `${e.id} shut down: high discharge temperature (its display shows ${Math.round(rt.tDis(e.id))} °C). It stays down until its switch goes OFF and back to AUTO.`);
        for (const e of pl.events.splice(0)) if (e.k === 'trip') rt.say(null, `${e.id} overheated and its thermal tripped: a ${COMPS[sys.pads[e.id].model].name.toLowerCase()} is rated for ${Math.round((COMPS[sys.pads[e.id].model].duty || 1) * 100)}% duty. It resets when it cools.`);
      },
      // a machine's air at its inlet (after its regulator), bar
      bar(i) { const s = byIdx[i]; return s ? s.p : 6; },
      // A low-air problem is said once: it has to last half a second, and it is said again after 10 s of good air. When the
      // whole plant is short (the receiver is low) that is said once, not for every machine.
      watch(dt) {
        const pm = mon.plant || (mon.plant = { bad: 0, good: 0, said: false }), plantLow = pl.p < SET_FR + 0.3;
        if (plantLow) { pm.bad += dt; pm.good = 0; } else { pm.good += dt; if (pm.good > 10) { pm.said = false; pm.bad = 0; } }
        if (pm.bad >= 0.5 && !pm.said) {
          pm.said = true;
          const tr = pl.cs.filter(c => c.trip).map(c => c.id), off = pl.cs.every(c => c.mode === 'off');
          rt.say(null, `Plant air is low: ${fbar(pl.p)} at the receiver (${tr.length ? list(tr) + ' tripped' : off ? 'the compressors are switched off' : 'the compressors can\'t keep up'}). Every machine is short of air.`);
        }
        for (const s of us) {
          const m = mon[s.u.id] || (mon[s.u.id] = { bad: 0, good: 0, said: false });
          if (s.u.kind !== 'mach') {
            // an air-operated pump in your product system: no air, no drink to the filler
            const pr = line && line.product, runs = !!(pr && pr.st && pr.st.run && pr.st.run[s.u.id]);
            if (runs && s.p < 1 && !plantLow) { m.bad += dt; m.good = 0; } else { m.good += dt; if (m.good > 10) { m.said = false; m.bad = 0; } }
            if (m.bad >= 0.5 && !m.said) {
              m.said = true;
              rt.say(line.stations.find(x => x.type === 'filler' || x.type === 'fillcap') || null, `No air at ${s.u.id}, the air-operated pump: ${s.pin <= 0.01 ? 'a valve on its drop is shut' : `only ${fbar(s.pin)} reaches it`}. It stops pumping, and the filler gets no drink.`);
            }
            continue;
          }
          const st = line && line.stations[s.u.i], wants = st && !st.dumped && !st.sfDump;
          if (wants && s.p < MIN_OK - 0.3 && !plantLow) { m.bad += dt; m.good = 0; } else { m.good += dt; if (m.good > 10) { m.said = false; m.bad = 0; } }
          if (m.bad >= 0.5 && !m.said) {
            m.said = true;
            const fx = s.u.id === 'rinser' ? ' AIR_OK goes off below 4 bar.' : s.u.id === 'capper' || s.u.id === 'fillcap' ? ' Below 4.5 bar the chuck slips and the caps go on loose.' : s.u.id === 'casepacker' ? ' Below 4 bar the gripper\'s vacuum is too weak to hold the bottles.' : USE[s.u.id].low ? ' ' + USE[s.u.id].low : '';
            if (s.p <= 0.01 && s.pin <= 0.01) rt.say(st, `No air at the ${s.u.name}: a valve on its drop is shut.${fx}`);
            else rt.say(st, `Low air: ${fbar(s.p)} at the ${s.u.name} (${s.pin < SET_FR ? `only ${fbar(s.pin)} reaches its regulator` : rt.leak[s.u.id] ? `${fbar(s.pin)} reaches its regulator, and a loud hiss comes from inside the machine` : 'its regulator is turned down'}).${fx}`);
          }
        }
      },
      say(st, msg) { if (st) st.events.push(msg); else if (line) { const s0 = line.stations.find(x => USE[x.type]) || line.stations[0]; s0.events.push(msg); } events.push(msg); if (events.length > 50) events.shift(); },
      valveOpen(id) { return shut[id] ? 0 : 1; },
      // the users with no way for the air to reach them, with the valves as they are now
      cutOff() { const s0 = solve(net, new Float64Array(n), shut, p1); return us.filter(s => !(s0.H[net.userNode[s.u.id]] > -Infinity)).map(s => s.u); },
      toggleValve(id) {
        const r = sys.runs.find(q => q.parts.some(p => p.id === id && PARTS[p.kind].hand)); if (!r) return null;
        if (shut[id]) delete shut[id]; else shut[id] = true;
        gen++; cache.clear(); solKey = '';
        return shut[id] ? 0 : 1;
      },
      // the compressors' local switch: Auto (runs on its pressure settings) or Off
      compMode(id, mode) { const c = pl.cs.find(x => x.id === id); if (!c) return null; c.mode = mode || (c.mode === 'auto' ? 'off' : 'auto'); if (c.mode === 'auto' && c.trip && c.heat <= 0 && !c.lock) { c.trip = false; c.latch = false; } return c.mode; },
      // (Part 7b) its disconnect: off (locked out) or on
      lockout(id, on) { const c = pl.cs.find(x => x.id === id); if (c) c.lock = !!on; return !!c; },
      // (Part 7b) the discharge temperature its display shows, °C: about 80 making air, more as a dirty cooler heats it up
      tDis(id) { const c = pl.cs.find(x => x.id === id); if (!c) return NaN; const on = c.state === 'load' || c.state === 'run'; return (on || c.trip ? 80 : 35) + (c.hot || c.latch ? 32 * Math.min(1.1, c.heat / HEAT_TRIP) : 0); },
      read(id) {
        const c = pl.cs.find(x => x.id === id);
        if (c) return { state: c.state, mode: c.mode, q: c.q, kw: c.kw, starts: c.starts, hours: c.runT / 3600, trip: c.trip, latch: !!c.latch, hot: !!c.hot, lock: !!c.lock, heat: c.heat, p: pl.p };
        if (id === 'R-1') return { p: pl.p, q: pl.qout, text: fbar(pl.p) };
        if (id === 'D-1') return { p: pOut, q: pl.qout, text: fbar(pOut) };
        const s = us.find(x => x.u.id === id); if (s) return { p: s.p, pin: s.pin, q: s.q, text: fbar(s.p) };
        let part = null; for (const gid in g.runs) { const q = g.runs[gid].parts.find(p => p.id === id); if (q) { part = q; break; } }
        if (!part || !sol) return null;
        const d = part.def;
        if (d.reg) { const u = us.find(x => net.drops[x.u.id] && net.drops[x.u.id].fr === id); if (u) return { p: u.pfr, pin: u.pin, text: fbar(u.pfr) }; }
        if (d.reads === 'q') { const k = net.partLink[id]; const q = k !== undefined ? Math.abs(sol.Q[k]) : 0; return { q, text: fls(q) }; }
        const pn = net.partNode[id], h = pn !== undefined ? sol.H[pn] : -Infinity, p = h > -Infinity ? Math.max(0, pOut + h) : 0;
        if (d.hand) return { p, open: shut[id] ? 0 : 1, text: shut[id] ? 'shut' : 'open' };
        return { p, text: fbar(p), on: part.kind === 'psl' ? p >= (part.set || 4.5) : undefined };
      },
      demand() { return us.reduce((a, s) => a + s.q, 0) + qLeak; },
      summary() {
        const st = pl.cs.map(c => `${c.id} ${c.mode === 'off' ? 'off' : c.trip ? 'tripped' : c.state === 'load' ? 'loaded' : c.state === 'unload' ? 'unloaded' : c.state === 'run' ? 'running' : 'stopped'}`).join(', ');
        return `${fbar(pl.p)} at the receiver, ${st}`;
      }
    };
    return rt;
  }

  // ---------- Save helpers (save.factory.pipes.air) ----------
  function normSave(f) {
    if (!f || !f.pipes || typeof f.pipes !== 'object') return f;
    const s = f.pipes.air;
    if (!s || typeof s !== 'object') { delete f.pipes.air; return f; }
    const o = {}, d = normSys(s.draft), i = normSys(s.installed), t = s.test;
    if (d) o.draft = d; if (i) o.installed = i;
    if (i && typeof s.at === 'string' && s.at.length < 2000) o.at = s.at;
    if (t && typeof t.key === 'string') o.test = { pass: !!t.pass, at: +t.at || 0, key: t.key, sz: typeof t.sz === 'string' ? t.sz : '' };
    f.pipes.air = o; return f;
  }
  const slot = f => { f.pipes = f.pipes || {}; f.pipes.air = f.pipes.air || {}; return f.pipes.air; };
  const draft = f => (f && f.pipes && f.pipes.air && f.pipes.air.draft) || null;
  const installed = f => (f && f.pipes && f.pipes.air && f.pipes.air.installed) || null;
  function setDraft(f, sys) { slot(f).draft = anchor(sys, ctxOf(f)); }
  function testOf(f, ctx) { const t = f && f.pipes && f.pipes.air && f.pipes.air.test, d = draft(f); return t && d && t.key === keyOf(d) + '|' + (ctx ? ctx.key : '') ? t : null; }
  function saveTest(f, r) { slot(f).test = { pass: r.pass, at: r.at, key: r.key, sz: r.sz || '' }; }
  // Where the machines' air inlets were when it went into service: a machine that moves (a new layout) takes the system
  // out of service until it passes its air test again
  const sameSpot = (f, ctx) => { const a = f && f.pipes && f.pipes.air; return !a || !a.at || (!!ctx && a.at === ctx.spot); };
  function install(f, ctx) { const t = testOf(f, ctx); if (!t || !t.pass) return false; const a = slot(f); a.installed = normSys(draft(f)); a.at = ctx.spot; return true; }
  function uninstall(f) { if (f && f.pipes && f.pipes.air) { delete f.pipes.air.installed; delete f.pipes.air.at; } }
  function inService(f) {
    const s = installed(f), ctx = ctxOf(f); if (!s || !ctx || !sameSpot(f, ctx)) return null;
    return checks(s, ctx).ok ? { sys: s, ctx } : null;
  }
  let rowMemo = { k: null, v: null };
  function row(f) {
    if (!f || !f.layout) return null;
    const b = f.installed && f.installed.filler, k = JSON.stringify(f.pipes || null) + '|' + JSON.stringify(f.layout) + '|' + f.size + '|' + f.rate + '|' + (b && b.head ? b.head.x : '');
    if (rowMemo.k === k) return rowMemo.v;
    const s = installed(f), d = draft(f), ctx = ctxOf(f), T = 'Compressed air';
    let v;
    if (s) {
      const moved = !!(ctx && !sameSpot(f, ctx)), ok = !!(ctx && !moved && checks(s, ctx).ok), changed = !!(d && keyOf(d) !== keyOf(s));
      v = moved ? [T, 'A machine has moved: test the air again (a rented compressor feeds the line)', 'bad']
        : !ok ? [T, 'It no longer fits the line: a rented compressor feeds it', 'bad'] : [T, changed ? 'In service, changes planned' : 'In service', changed ? 'warm' : ''];
    } else if (!d) v = [T, 'Not piped yet: a rented compressor outside feeds the line', 'warm'];
    else { const t = ctx && testOf(f, ctx); v = [T, t && t.pass ? 'Passed its air test, not in service yet' : t ? 'Planned, failed its air test' : 'Planned, not tested yet', 'warm']; }
    rowMemo = { k, v }; return v;
  }
  // factory.js machines(): put the air system on the line
  function attach(M, f) {
    const ok = inService(f); if (!ok) return null;
    const m = M.find(x => x.sim && x.sim.line); if (!m) return null;
    const rt = runtime(ok.sys, ok.ctx); if (!rt) return null;
    m.sim.line.air = rt;
    return rt;
  }

  // ---------- (Step 6 Part 7c) A breakdown in a machine's air, on a shift ----------
  // A push-in fitting cracked at the machine's valve manifold, after its regulator: only on machines where low air shows
  // (AIR_OK on the checkweigher, the capper's chuck, the case packer's vacuum). Not the rinser: its program only keeps the air
  // knife shut without AIR_OK, so the unrinsed bottles show up as bad cases minutes later, after the table
  const LEAK_Q = 10; // L/s out of the crack: about 3.8 bar left at the machine
  // what the operators see when a machine's air leaks away: only the machines where that shows
  const LEAK_ON = { checkw: 'The checkweigher keeps stopping by itself.',
    capper: 'Loose caps are coming off the capper.', fillcap: 'Loose caps are coming off the monoblock.', casepacker: 'The case packer keeps dropping bottles.',
    erector: 'The erector keeps dropping its cardboard blanks.', sealer: 'Boxes are coming out of the sealer with their flaps up.', labeler: 'Labels keep falling off the labeler\'s pad.', wrapper: 'The wrapper\'s seals are opening up.',
    coil: 'The blanking die isn\'t cutting through the strip.', press: 'The press has stopped making parts. Its ram isn\'t coming down.', weld: 'QA is turning back welds: the parts moved in the fixture.', paint: 'Parts are leaving the paint booth with thin paint.',
    mixer: 'The divider isn\'t cutting the dough, and the flour comes in slowly.', bagger: 'The bagger isn\'t opening its bags.', filter: 'No water is coming through the filter.' };
  const airOf = m => { const L = (m && (m.line || (m.sim && m.sim.line))) || null; return L && L.air && L.air.users ? L.air : null; };
  const leakUser = (rt, m) => rt && rt.users.find(s => s.u.id === m.st) || null;
  function faults(M) {
    const out = [];
    for (const m of M || []) {
      const rt = airOf(m), s = leakUser(rt, m); if (!s || !LEAK_ON[m.st] || !rt.net.drops[m.st]) continue;
      const fr = rt.net.drops[m.st].fr, set = rt.net.drops[m.st].set || SET_FR;
      out.push({ id: `${m.id}-airleak`, print: 'AIR', cell: m.id, level: 2, title: 'A push-in fitting cracked at its valve manifold',
        call: LEAK_ON[m.st],
        hint: `Its regulator${fr ? ' ' + fr : ''} is set to ${set.toFixed(1)} bar, but its gauge reads under 4 while the machine runs, and the pipe before it has plenty. There is a loud hiss from the valve manifold: air is getting out after the regulator. Lock out, dump the air, and change the cracked fitting.`,
        fix: { part: 'air:manifold', action: 'fitting' }, repairNote: 'A new push-in fitting at the manifold, the tube cut square and pushed fully home.',
        inject(x) { const r = airOf(x); if (r) r.leak[x.st] = LEAK_Q; }, repair(x) { const r = airOf(x); if (r) delete r.leak[x.st]; } });
    }
    return out;
  }
  function parts(m) {
    const rt = airOf(m), s = leakUser(rt, m); if (!s || !LEAK_ON[m.st] || !rt.net.drops[m.st]) return {};
    const dr = rt.net.drops[m.st], set = dr.set || SET_FR;
    return { 'air:manifold': { name: `Its air: the regulator${dr.fr ? ' ' + dr.fr : ''}, the valve manifold and its fittings`, actions: [['fitting', 'Change the cracked push-in fitting'], ['reg', `Turn the regulator up past ${set.toFixed(1)} bar`], ['filter', 'Change the filter element']],
      look: () => { const locked = m.loto && m.loto.lock && m.loto.power === false, leak = !!rt.leak[m.st];
        if (leak && locked) return 'With the air dumped you find it: the push-in fitting on the manifold\'s supply port is split along its body.';
        return `The regulator gauge shows ${fbar(s.p)}.` + (leak ? ' A loud hiss from the valve manifold, and you feel air blowing out near its supply port.' : ' No hiss: the fittings hold.'); },
      meter: () => [[`Regulator gauge (set ${set.toFixed(1)} bar)`, fbar(s.p)], ['Before the regulator', fbar(s.pin)]] } };
  }

  const AIR = { faults, parts, LEAK_Q, LEAK_SAG, PA, Y, HAND_MAX, MIN_OK, P_NOAIR, P_AIROK, P_CHUCK, P_VAC, SET_FR, INLET, AODD_IN, SIZES, SIZE_IDS, COMPS, COMP_KINDS, RECVS, RECV_TEXT, DRAINS, DRYERS, RFILT, PADS, PARTS, USE, LEAK, MAX,
    normSys, keyOf, anchor, empty, nextTag, padsAt, stub, comps, capacity, ctxOf, userOf, geom, network, solve, plant, leaks, userP, checks, designUsers, designAvg, pulseQ, commission, bom, suggest, runtime,
    normSave, draft, installed, setDraft, testOf, saveTest, sameSpot, install, uninstall, inService, row, attach, aoddAir, money, fbar, fls, fm, compName };
  if (root.PLCF) root.PLCF.AIR = AIR;
  if (typeof module !== 'undefined' && module.exports) module.exports = { AIR };
})(typeof window !== 'undefined' ? window : globalThis);
