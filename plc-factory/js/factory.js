/* PLC Factory - step 6: your own factory. Part 0 is the empty hall and the job (what the factory makes, and how
 * much per shift). Later parts add the layout planner, the machine builder, piping, wiring, programs and
 * commissioning on top of this. DOM-free (runs in Node for the tests).
 *
 * The factory is saved per player in save.factory (see FORMAT.md, "Your factory"):
 *   { v: 1, name, product, size, rate, created, changed }
 */
(function (root) {
  'use strict';
  const P = root.PLCF = root.PLCF || {};

  // A game shift is 15 minutes, so every rate is per 15-minute shift
  const SHIFT_S = 900;

  // What a factory can make: the five plants' products. Their machines become the parts catalog.
  // Bottled drinks comes first (the plan proves the whole flow with it); the others open after the bottling line.
  const PRODUCTS = [
    { id: 'bottles', plant: 'bottling', open: true, name: 'Bottled drinks', unit: 'bottle', units: 'bottles',
      blurb: 'Empty bottles come in on pallets; they leave filled, capped, labeled and packed in cases of 6 on pallets.',
      ships: 'cases of 6 on pallets', ideal: 490,
      sizes: [{ id: '500', name: '500 mL', fill: 500 }, { id: '1000', name: '1 L', fill: 1000 },
        { id: 'both', name: 'Both sizes', fill: 0, note: 'a recipe on the HMI picks the size' }],
      rates: [300, 480, 720, 960],
      rateNotes: { 300: 'An easy pace for your first line.', 480: 'About what the bottling plant makes.',
        720: 'Fast: needs a filler with 2 or 4 fill valves and a twin-chuck capper.', 960: 'Very fast: a 2- or 4-valve filler and a twin-chuck capper, and the case packer has to keep up.' },
      steps: [
        { id: 'unscramble', name: 'Unscramble', does: 'Stands the empty bottles up and feeds them single file' },
        { id: 'rinse', name: 'Rinse', does: 'Blows each bottle out with ionised air' },
        { id: 'fill', name: 'Fill', does: 'Fills each bottle by weight to its target' },
        { id: 'cap', name: 'Cap', does: 'Puts a cap on and torques it' },
        { id: 'label', name: 'Label and inspect', does: 'Labels each bottle; a camera rejects bad ones' },
        { id: 'pack', name: 'Case pack', does: 'Packs bottles 6 to a case' },
        { id: 'palletize', name: 'Palletize', does: 'Stacks the cases on pallets for shipping' }] },
    { id: 'cases', plant: 'packaging', open: false, name: 'Cases of boxed goods', unit: 'case', units: 'cases',
      blurb: 'Flat case blanks and products come in; sealed, labeled, wrapped cases leave on pallets.',
      steps: [{ id: 'erect', name: 'Erect cases' }, { id: 'load', name: 'Load product' }, { id: 'weigh', name: 'Check weight' },
        { id: 'seal', name: 'Seal' }, { id: 'label', name: 'Label' }, { id: 'wrap', name: 'Shrink-wrap' }, { id: 'palletize', name: 'Palletize' }] },
    { id: 'bread', plant: 'bakery', open: false, name: 'Bread', unit: 'loaf', units: 'loaves',
      blurb: 'Flour and water come in; baked, sliced and bagged loaves leave.',
      steps: [{ id: 'dose', name: 'Dose flour' }, { id: 'mix', name: 'Mix dough' }, { id: 'proof', name: 'Proof' }, { id: 'bake', name: 'Bake' },
        { id: 'cool', name: 'Cool' }, { id: 'slice', name: 'Slice' }, { id: 'bag', name: 'Bag' }] },
    { id: 'water', plant: 'water', open: false, name: 'Clean water', unit: 'cubic metre', units: 'cubic metres',
      blurb: 'River water comes in; treated, filtered drinking water goes out to the town.',
      steps: [{ id: 'intake', name: 'Pump in' }, { id: 'dose', name: 'Dose chemicals' }, { id: 'settle', name: 'Settle' }, { id: 'filter', name: 'Filter' },
        { id: 'store', name: 'Store' }, { id: 'pump', name: 'Pump out' }] },
    { id: 'brackets', plant: 'carparts', open: false, name: 'Car brackets', unit: 'bracket', units: 'brackets',
      blurb: 'Steel coil comes in; stamped, welded, painted and checked brackets leave on racks.',
      steps: [{ id: 'feed', name: 'Feed coil' }, { id: 'stamp', name: 'Stamp' }, { id: 'weld', name: 'Weld' }, { id: 'paint', name: 'Paint' },
        { id: 'inspect', name: 'Inspect' }, { id: 'rack', name: 'Load racks' }] }
  ];
  const product = id => PRODUCTS.find(p => p.id === id) || null;

  // ---------- The hall (world metres; the camera looks along -z when it starts) ----------
  const HALL = {
    x0: -8, x1: 36, z0: -6, z1: 26, h: 6,                          // inside faces of the walls, wall height
    spawn: { x: 0, z: 23.4, yaw: -0.3 },                             // just inside the entrance, looking into the hall (job board ahead, right)
    door: { x: 0, w: 1.4 },                                          // the personnel door in the +z wall
    build: { x0: -4, x1: 32, z0: 2, z1: 20 },                        // the floor marked out for the line (Part 1's planner)
    board: { x: 1.6, z: 20.9 },                                      // job board on legs in the front aisle, facing the entrance
    msb: { x0: -6.5, x1: -2, z: -6, d: 0.6 },                        // MSB-1 against the back wall
    comp: { x0: 29, x1: 36, z0: -6, z1: 0, door: [30.2, 31.8], h: 3.2 }, // compressor room in the back right corner
    recv: { x: -8, z: 6, w: 3.6 },                                   // receiving dock door (west wall)
    ship: { x: 36, z: 16, w: 3.6 }                                   // shipping dock door (east wall)
  };
  // Things you walk into (x0, x1, z0, z1), besides the walls
  function obstacles() {
    const H = HALL, c = H.comp, t = 0.2, o = [];
    o.push([H.msb.x0, H.msb.x1, H.z0, H.z0 + H.msb.d]);                                    // switchboard
    o.push([H.board.x - 1.1, H.board.x + 1.1, H.board.z - 0.25, H.board.z + 0.25]);       // job board
    o.push([c.x0, c.x0 + t, c.z0, c.z1]);                                                  // compressor room side wall
    o.push([c.x0, c.door[0], c.z1 - t, c.z1], [c.door[1], c.x1, c.z1 - t, c.z1]);           // front wall, with its door gap
    o.push([H.x0, H.x0 + 2.4, H.recv.z + 2.4, H.recv.z + 4.6]);                            // pallets of empty bottles at receiving
    o.push([H.x1 - 2.6, H.x1, H.ship.z - 4.8, H.ship.z - 2.6]);                            // empty pallets at shipping
    return o;
  }

  // Where you use things: the 3D aim boxes sit at these points (x, y, z in metres, size of the box), and the tests check
  // that you can walk up to each one and reach it
  function uses(hall) {
    const H = Object.assign({ board: HALL.board }, hall || HALL), m = H.msb, c = H.comp, mx = (m.x0 + m.x1) / 2, sw = (m.x1 - m.x0) / 5, cd = (c.door[0] + c.door[1]) / 2;
    return [
      { action: 'jobboard', at: [H.board.x, 1.38, H.board.z + 0.25], size: 1.3, name: 'Use the job board: what this factory makes' },
      { action: 'msb', at: [mx - sw, 1.3, H.z0 + m.d + 0.3], size: 1.1, name: 'Look at the main switchboard (MSB-1)' },
      { action: 'msb', at: [mx + sw, 1.3, H.z0 + m.d + 0.3], size: 1.1, name: 'Look at the main switchboard (MSB-1)' },
      { action: 'compressor', at: [cd, 1.2, c.z1 + 0.4], size: 1.2, name: 'Look into the compressor room' },
      { action: 'compressor', at: [c.x0 - 1.2, c.h - 0.45, c.z1 - 0.6], size: 0.7, name: 'Air header: look into the compressor room' }];
  }

  // ---------- Main switchboard ----------
  // A 1000 kVA transformer gives 1203 A at 480 V, so a 1200 A main and bus. Its 5.75 % impedance limits a bolted fault to
  // about 21 kA with a stiff utility (1203 A / 0.0575), so the label says 20 kA available and the breakers are 35 kA rated.
  const MSB = { id: 'MSB-1', volts: 480, ln: 277, hz: 60, phases: 3, wires: 4, main: 1200, bus: 1200, feeders: 18, sections: 5,
    fault: 20, aic: 35, // available fault current and the breakers' interrupting rating, kA
    xfmr: { id: 'T-1', kva: 1000, pri: '13.8 kV', sec: '480Y/277 V', z: 5.75, conn: 'delta to wye, neutral solidly grounded' },
    utility: 'Utility transformer T-1 outside the back wall: 1000 kVA, 13.8 kV to 480Y/277 V, 5.75 % impedance',
    // The arc flash label (NFPA 70E): voltage, boundary, and the incident energy at the working distance (not the PPE category too)
    arc: { energy: 7.8, dist: '457 mm (18 in)', boundary: '1.6 m (5 ft 4 in)', limited: '1.0 m (3 ft 6 in)', restricted: '0.3 m (1 ft)', date: '2026-12-15' },
    space: 1.2 }; // metres of working space kept clear in front (NEC 110.26 asks for up to 4 ft at 480 V)
  // What the power meter on the main shows (PM-1). Nothing is connected yet, so no current flows.
  // load: what your factory draws (PWR.liveLoad), once your 480 V side is in service
  function meter(t, job, load) {
    t = t || 0;
    const w = (k, a) => 480 + a * Math.sin(t * k) + 0.6 * Math.sin(t * k * 2.7 + 1);
    const vab = w(0.31, 1.4), vbc = w(0.27, 1.1) - 1.2, vca = w(0.23, 1.2) + 0.8;
    const amps = load ? load.amps.slice() : [0, 0, 0];
    return { vab, vbc, vca, van: vab / Math.sqrt(3), vbn: vbc / Math.sqrt(3), vcn: vca / Math.sqrt(3), amps, kw: load ? load.kw : 0, hz: 60 + 0.02 * Math.sin(t * 0.11), pf: load ? load.pf : null,
      unbalance: (Math.max(vab, vbc, vca) - (vab + vbc + vca) / 3) / ((vab + vbc + vca) / 3) * 100 };
  }
  // Feeders in use: your 480 V side in service (Part 4c) hands them out
  function feeders(job) {
    const used = (job && job.feeders) || (P.PWR && job ? P.PWR.feedersOf(job) : []);
    return Array.from({ length: MSB.feeders }, (_, i) => used[i] || { n: i + 1, spare: true, name: 'SPARE', amps: 0 });
  }

  // ---------- The job ----------
  function defaults() { return { v: 1, name: 'My bottling plant', product: 'bottles', size: '500', rate: 480 }; }
  // A saved job, cleaned up: unknown or closed products, sizes and rates fall back to the defaults
  function norm(f) {
    const d = defaults();
    if (!f || typeof f !== 'object') return null;
    const p = product(f.product);
    const out = Object.assign({}, f);
    out.v = 1;
    out.name = String(f.name || '').replace(/\s+/g, ' ').trim().slice(0, 40) || d.name;
    if (!p || !p.open) { out.product = d.product; }
    const q = product(out.product);
    out.size = q.sizes && q.sizes.some(s => s.id === f.size) ? f.size : (q.sizes ? q.sizes[0].id : null);
    out.rate = q.rates && q.rates.includes(+f.rate) ? +f.rate : (q.rates ? q.rates[Math.min(1, q.rates.length - 1)] : 0);
    // Part 1: the layout being planned and the one that is built (dropped when they don't fit the product's line)
    for (const k of ['plan', 'layout']) {
      let src = f[k] || null;
      // (Part 6d) a monoblock layout has one spot fewer than two machines; a save where it doesn't is a two-machine layout
      // (Part 6e) and one with a machine between has one more: a save whose spots don't fit its shape loses the extra, then the monoblock
      if (src && Array.isArray(src.m) && src.m.length !== catalog(out, src).length) {
        const tries = [{ extra: null }, { mono: false }, { mono: false, extra: null }].map(o => Object.assign({}, src, o));
        src = tries.find(t => t.m.length === catalog(out, t).length) || tries[2];
      }
      const n = catalog(out, src).length, L = n ? normLayout(src, n) : null; if (L) out[k] = L; else delete out[k];
    }
    // Part 2: the machines you build (drafts, the ones installed on the line, their last commissioning tests)
    if (P.MK) P.MK.normSave(out);
    // Part 3: the product piping (the draft, the system in service, its last water test)
    if (P.PIPE) P.PIPE.normSave(out);
    if (P.AIR) P.AIR.normSave(out); // Part 3b: your compressed air
    if (P.SUMP) P.SUMP.normSave(out); // Part 3c: your floor sump
    if (P.PANEL) P.PANEL.normSave(out); // Part 4a: your machines' control panels
    if (P.PWR) P.PWR.normSave(out); // Part 4c: your 480 V side (branch circuits, starters, drives, feeders)
    if (P.SAFE) P.SAFE.normSave(out); // Part 4d: your safety circuits, per machine type
    if (P.NET) P.NET.normSave(out); // Part 4e: your Ethernet network
    if (P.PROGS) P.PROGS.normSave(out); // Part 5a: your own programs that passed their commissioning test
    if (P.LINK) P.LINK.normSave(out); // Part 6a: your handshake links between the machines
    if (P.ACCEPT) P.ACCEPT.normSave(out); // Part 6c: the acceptance run's report, and production
    return out;
  }
  const takt = f => (f && f.rate ? SHIFT_S / f.rate : 0);
  const perMin = f => (f && f.rate ? f.rate / (SHIFT_S / 60) : 0);
  // seconds, short: 3, 1.88, 2.5, 12
  const fmtS = s => String(s >= 10 ? Math.round(s) : s >= 2 ? Math.round(s * 10) / 10 : Math.round(s * 100) / 100);
  function sizeOf(f) { const p = f && product(f.product); return p && p.sizes ? p.sizes.find(s => s.id === f.size) || p.sizes[0] : null; }
  const sizeLabel = f => { const sz = sizeOf(f); return !sz ? '' : sz.id === 'both' ? '500 mL and 1 L' : sz.name; };
  // One line per rate option, for the job panel
  function rateText(p, r) {
    const t = SHIFT_S / r;
    return { rate: r, head: r.toLocaleString('en-US') + ' ' + p.units + ' a shift', sub: Math.round(r / 15) + ' a minute, one every ' + fmtS(t) + ' s',
      note: (p.rateNotes && p.rateNotes[r]) || '' };
  }
  // The steps the product's line needs, with how many are built (Part 2 marks them)
  function steps(f) {
    const p = f && product(f.product);
    if (!p) return [];
    const built = (f && f.built) || {}, cat = f && f.installed ? catalog(f) : null;
    // (Part 6d) built: the machine doing the step on your line is yours (the monoblock does two)
    const mine = id => (cat ? cat.some(c => (c.step.ids || [c.step.id]).includes(id) && f.installed[c.type]) : !!built[id]);
    return p.steps.map(s => Object.assign({ built: mine(s.id) }, s));
  }
  // What the job board in the hall shows
  function board(f) {
    if (!f) return { title: 'JOB BOARD', lines: ['No job yet.', 'Use this board to pick what', 'this factory makes.'], steps: [] };
    const p = product(f.product), sz = sizeOf(f);
    return {
      title: f.name.toUpperCase(),
      lines: [
        'Makes: ' + p.name + (sz ? ', ' + sizeLabel(f) : ''),
        'Target: ' + f.rate.toLocaleString('en-US') + ' ' + p.units + ' a shift (' + Math.round(perMin(f)) + ' a minute)',
        'Takt time: ' + fmtS(takt(f)) + ' s per ' + p.unit,
        'Ships as: ' + (p.ships || p.units)],
      steps: steps(f).map(s => ({ name: s.name, built: s.built }))
    };
  }
  // HUD readout rows while there are no machines to read
  function readout(f) {
    if (!f) return [['Job', 'Not picked yet', 'warm'], ['Next', 'Use the job board by the door']];
    const p = product(f.product), st = steps(f), b = st.filter(s => s.built).length;
    return [['Makes', p.name + (sizeOf(f) ? ', ' + sizeLabel(f) : '')], ['Target', f.rate.toLocaleString('en-US') + ' a shift'],
      ['Takt time', fmtS(takt(f)) + ' s per ' + p.unit], ['Line steps built', b + ' of ' + st.length, b < st.length ? 'warm' : ''],
      layoutRow(f), P.PIPE && f.layout ? P.PIPE.row(f) : null, P.AIR && f.layout ? P.AIR.row(f) : null, P.SUMP && f.layout ? P.SUMP.row(f) : null, P.PANEL && f.layout ? P.PANEL.row(f) : null, P.UTIL && f.layout ? P.UTIL.row(f) : null, P.PWR && f.layout ? P.PWR.row(f) : null, P.SAFE && f.layout ? P.SAFE.row(f) : null, P.NET && f.layout ? P.NET.row(f) : null, P.PROGS && f.layout ? P.PROGS.row(f) : null, P.LINK && f.layout ? P.LINK.row(f) : null, P.ACCEPT && f.layout ? P.ACCEPT.row(f) : null, ['Main switchboard', MSB.volts + ' V, ' + MSB.main + ' A main' + (P.PWR && P.PWR.feedersOf(f).filter(Boolean).length ? ', ' + P.PWR.feedersOf(f).filter(Boolean).length + ' of your feeders' : '')]].filter(Boolean);
  }

  // Where the line's layout stands (cheap: the HUD asks ten times a second, so no checks are run here)
  function layoutRow(f) {
    const has = L => !!(L && L.m && L.m.some(Boolean)), same = has(f.layout) && (!f.plan || JSON.stringify(f.plan) === JSON.stringify(f.layout));
    if (has(f.layout)) return ['Layout', same ? 'Built' : 'Built, changes planned', same ? '' : 'warm'];
    return ['Layout', has(f.plan) ? 'Planned, not built yet' : 'Not planned yet', 'warm'];
  }

  // ---------- Part 1: the line layout ----------
  // Until you build your own machines (Part 2), the bottling plant's machines stand in, with their known-good programs,
  // so a line runs end to end as soon as it is placed. Every machine is a 5 m section in its own frame: the product comes
  // in at x 0 and leaves at x 5 along z 0, and its operator side (buttons, laptop, panel) is +z. It faces east (dir 1) or
  // west (dir -1); its origin (x, z) is where the product comes in, on the 1 m grid.
  const MACH = {
    len: 5,
    zone: [0.05, 4.95, -2.4, 2.9],                 // the yellow lines on the floor around it
    // what you walk into: the same boxes the 3D hall builds for a plant machine (belt, panel, laptop, buttons, disconnect, stack light)
    blocks: [[0, 5, -0.62, 0.62], [3.8, 5, 0.9, 2.15], [2.13, 2.67, 2.15, 2.55], [0.35, 0.85, 1.15, 1.45], [1.15, 1.55, 1.18, 1.42], [4.28, 4.52, -0.87, -0.63]],
    airBlock: [1.78, 2.02, 1.2, 1.4],              // the air dump valve, on the machines that use air
    // what you use on it: action, x, y, z, aim box size, what it is
    uses: [['start', 0.6, 1.15, 1.42, 0.16, 'START and STOP buttons'], ['estop', 0.6, 1.36, 1.45, 0.15, 'E-stop'], ['disc', 1.35, 1.25, 1.42, 0.4, 'main disconnect'],
      ['computer', 2.4, 1.05, 2.35, 0.6, 'programming laptop'], ['cabinet', 4.35, 1.1, 1.5, 1.15, 'control panel'], ['hmi', 4.8, 1.35, 2.18, 0.42, 'machine HMI']],
    refill: { unscrambler: [1, 1.8, -0.5, 0.6, 'bottle hopper'], capper: [1.7, 2.1, -0.75, 0.45, 'cap hopper'], blabeler: [1.25, 1.85, -0.6, 0.35, 'label reel'], casepacker: [4.25, 0.6, -1, 0.5, 'case blanks'], checkw: [2.2, 0.7, -0.95, 0.5, 'reject bin'] },
    belt: 0.45                                     // half the width of a link conveyor (its walk block)
  };
  const WALK = { eye: 1.62, reach: 2.6, r: 0.3, margin: 0.4, cell: 0.1 }; // as in the 3D hall: eye height, reach, the tech's radius
  // The control desk with the central HMI (it stands once your line is built), in the aisle west of the line area
  HALL.desk = { x: -6.6, z: 15 };
  const DESK_BLOCK = [HALL.desk.x - 0.45, HALL.desk.x + 0.45, HALL.desk.z - 0.95, HALL.desk.z + 0.95];

  // The machines a product's line is made of, in the order of its steps
  // (Part 6d) the machines your line is made of, in line order: the seven bottling machines, or six with the filler-capper
  // monoblock (layout.mono: true), which does the fill and the cap step on one frame. L: the layout (default: the built one,
  // else the one being planned).
  // (Part 6e) and the machines you put between them (layout.extra: { accum: the type it goes after }).
  function types(f, L) {
    const B = P.BOTTLE, p = product((f && f.product) || 'bottles');
    if (!B || !p || p.id !== 'bottles') return [];
    if (L === undefined) L = f && (f.layout || f.plan);
    return typesOf(L);
  }
  function typesOf(L) {
    const B = P.BOTTLE; if (!B) return [];
    const T = L && L.mono ? B.TYPES.filter(t => t !== 'capper').map(t => (t === 'filler' ? 'fillcap' : t)) : B.TYPES.slice();
    const x = L && L.extra;
    if (x) for (const t of B.EXTRAS || []) { const k = x[t] ? T.indexOf(sameStep(x[t], T)) : -1; if (k >= 0 && k < T.length - 1) T.splice(k + 1, 0, t); }
    return T;
  }
  // the machine on a line that does the step of type t (the monoblock stands for the filler and the capper)
  function sameStep(t, T) { if (T.includes(t)) return t; if (t === 'filler' || t === 'capper') return T.includes('fillcap') ? 'fillcap' : null; if (t === 'fillcap') return T.includes('capper') ? 'capper' : null; return null; }
  const MONO_STEP = { id: 'fill', ids: ['fill', 'cap'], name: 'Fill and cap', does: 'Fills each bottle by weight and screws its cap on, on one frame' };
  // (Part 6e) the accumulation table does no step of the product: it keeps the machines before it running through short stops
  const ACCUM_STEP = { id: 'buffer', ids: [], name: 'Buffer', does: 'Takes bottles while the machine after it is stopped and gives them back once it runs again' };
  // (Part 6f) nor does the checkweigher: it weighs every bottle and takes the bad ones out
  const CHECKW_STEP = { id: 'check', ids: [], name: 'Check weight', does: 'Weighs every bottle and pushes the ones outside the limits into a locked bin' };
  function catalog(f, L) {
    const B = P.BOTTLE, p = product((f && f.product) || 'bottles');
    if (!B || !p || p.id !== 'bottles') return [];
    return types(f, L).map((t, i) => ({ i, type: t, num: B.NUM[t], name: B.NAMES[t], step: t === 'fillcap' ? MONO_STEP : t === 'accum' ? ACCUM_STEP : t === 'checkw' ? CHECKW_STEP : p.steps[B.TYPES.indexOf(t)],
      air: t !== 'palletizer' && t !== 'accum', refill: MACH.refill[t === 'fillcap' ? 'capper' : t] || null }));
  }
  const stepCount = (f, L) => catalog(f, L).length;
  const idOf = t => 'f' + ((P.BOTTLE && P.BOTTLE.NUM[t]) || 0); // your factory's machine ids: f1..f7, the monoblock f8, the table f9, the checkweigher f10
  // the built line's machine types (for the HUD rows' counts), and a count in words ("All seven", "All six")
  const lineTypes = f => (f && f.layout ? types(f, f.layout) : P.BOTTLE ? P.BOTTLE.TYPES.slice() : []);
  const nWord = n => ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'][n] || String(n);

  // save.factory.plan (what the planner is working on) and save.factory.layout (the line that is built):
  //   { v: 1, m: [{ x, z, dir } or null, one per step], r: [route pick per link, -1 = the shortest clear one] }
  function normLayout(L, n) {
    if (!L || typeof L !== 'object' || !Array.isArray(L.m) || !n) return null;
    const m = Array.from({ length: n }, (_, i) => {
      const q = L.m[i]; if (!q || typeof q !== 'object') return null;
      const x = Math.round(+q.x), z = Math.round(+q.z), dir = +q.dir === -1 ? -1 : 1;
      return Number.isFinite(x) && Number.isFinite(z) && Math.abs(x) < 100 && Math.abs(z) < 100 ? { x, z, dir } : null;
    });
    const r = Array.from({ length: n - 1 }, (_, i) => { const v = Math.round(+((L.r || [])[i])); return Number.isFinite(v) && v >= 0 && v < 30 ? v : -1; });
    return shaped(L, m, r);
  }
  // a layout's shape: the monoblock (layout.mono) and the machines between (layout.extra), kept on a new m and r
  function extraOf(L) {
    const B = P.BOTTLE, x = L && L.extra, o = {};
    if (x && typeof x === 'object' && B) for (const t of B.EXTRAS || []) if (B.AFTER[t] && B.AFTER[t].includes(x[t])) o[t] = x[t];
    return Object.keys(o).length ? o : null;
  }
  function shaped(L, m, r) {
    const o = { v: 1 }; if (L && L.mono) o.mono = true;
    const x = extraOf(L); if (x) o.extra = x;
    o.m = m; o.r = r; return o;
  }
  const emptyLayout = (n, sh) => shaped(sh && typeof sh === 'object' ? sh : { mono: !!sh }, new Array(n).fill(null), new Array(Math.max(0, n - 1)).fill(-1));
  // (Part 6e) the same layout in a new shape: each machine keeps its spot, a new one waits to be placed, and a link keeps its
  // route pick only while it joins the same two spots
  function reshape(L, to) {
    const T0 = typesOf(L), T1 = typesOf(to), old = t => (T0.includes(t) ? T0.indexOf(t) : t === 'fillcap' ? T0.indexOf('filler') : t === 'filler' ? T0.indexOf('fillcap') : -1);
    const m = T1.map(t => { const k = old(t); return k >= 0 ? L.m[k] || null : null; });
    const r = T1.slice(0, -1).map((t, j) => { const a = old(t), b = old(T1[j + 1]); return a >= 0 && b === a + 1 && L.r[a] >= 0 ? L.r[a] : -1; });
    return shaped(to, m, r);
  }
  // (Part 6d) the same layout with the monoblock on or off: on, it takes the filler's spot and the capper's goes; off, the
  // capper needs placing again (its links' route picks go back to the shortest clear one)
  function setMono(L, on) {
    if (!L || !!L.mono === !!on) return L;
    const x = extraOf(L), to = { mono: !!on };
    // a table after the filler or the capper goes after the monoblock, and after the capper once it is two machines again
    if (x) { to.extra = {}; for (const t in x) to.extra[t] = on && (x[t] === 'filler' || x[t] === 'capper') ? 'fillcap' : !on && x[t] === 'fillcap' ? 'capper' : x[t]; }
    return reshape(L, to);
  }
  // (Part 6e) put a machine between two of the line's machines (after: the type it follows), or take it out (after: null)
  function setExtra(L, t, after) {
    if (!L) return L;
    const x = Object.assign({}, extraOf(L) || {}); if (after) x[t] = after; else delete x[t];
    return reshape(L, { mono: !!L.mono, extra: x });
  }

  // ---------- Geometry (world metres) ----------
  const toW = (q, lx, lz) => [q.x + q.dir * lx, q.z + q.dir * lz]; // a machine facing west is turned half round
  function rectW(q, r) { const [ax, az] = toW(q, r[0], r[2]), [bx, bz] = toW(q, r[1], r[3]); return [Math.min(ax, bx), Math.max(ax, bx), Math.min(az, bz), Math.max(az, bz)]; }
  const zoneW = q => rectW(q, MACH.zone);
  const outfeed = q => [q.x + MACH.len * q.dir, q.z];
  const overlap = (a, b, e) => a[0] < b[1] - (e || 0) && b[0] < a[1] - (e || 0) && a[2] < b[3] - (e || 0) && b[2] < a[3] - (e || 0);
  const inside = (a, b) => a[0] >= b[0] - 1e-6 && a[1] <= b[1] + 1e-6 && a[2] >= b[2] - 1e-6 && a[3] <= b[3] + 1e-6;
  const plen = pts => pts.reduce((s, p, i) => i ? s + Math.abs(p[0] - pts[i - 1][0]) + Math.abs(p[1] - pts[i - 1][1]) : 0, 0);
  const segRect = (a, b, w) => [Math.min(a[0], b[0]) - w, Math.max(a[0], b[0]) + w, Math.min(a[1], b[1]) - w, Math.max(a[1], b[1]) + w];
  const segs = pts => pts.slice(1).map((p, i) => [pts[i], p]);
  const uniq = a => [...new Set(a)];

  // The ways a link conveyor can run from the end of machine a to the start of machine b, shortest first. Every turn is
  // 90 degrees; a conveyor leaves a machine straight for at least 1 m and comes into the next one straight.
  function routes(a, b) {
    const [ax, az] = outfeed(a), bx = b.x, bz = b.z, da = a.dir, db = b.dir, out = [], seen = new Set();
    const add = (kind, pts) => {
      const p2 = pts.filter((p, i) => i === 0 || p[0] !== pts[i - 1][0] || p[1] !== pts[i - 1][1]);
      const key = p2.map(p => p.join(',')).join(' '); if (seen.has(key)) return; seen.add(key);
      out.push({ kind, pts: p2, len: plen(p2) });
    };
    if (da === db) {
      const ahead = (bx - ax) * da; // how far the next machine's infeed is ahead of this outfeed
      if (az === bz && ahead >= 1) add('straight', [[ax, az], [bx, bz]]);
      if (az !== bz && ahead >= 2) for (const cx of uniq([ax + da, ax + da * Math.round(ahead / 2), bx - da])) add('jog', [[ax, az], [cx, az], [cx, bz], [bx, bz]]);
    } else if (az !== bz) {
      for (const k of [1, 2, 3]) { const X = da > 0 ? Math.max(ax, bx) + k : Math.min(ax, bx) - k; add('uturn', [[ax, az], [X, az], [X, bz], [bx, bz]]); }
    }
    // a return loop: out, along a lane past both machines, and back in (a machine behind, alongside or facing this one)
    const za = zoneW(a), zb = zoneW(b);
    for (const L of uniq([Math.floor(Math.min(za[2], zb[2]) - 0.5), Math.ceil(Math.max(za[3], zb[3]) + 0.5)])) {
      const x1 = ax + da, x2 = bx - db;
      add('loop', [[ax, az], [x1, az], [x1, L], [x2, L], [x2, bz], [bx, bz]]);
    }
    return out.sort((p, q) => p.len - q.len);
  }

  // Everything you walk into, for a layout: the hall, its machines and their conveyors (x0, x1, z0, z1)
  function blocksFor(m, links, cat, desk) {
    const o = obstacles().slice();
    m.forEach((q, i) => { if (!q) return; for (const r of MACH.blocks) o.push(rectW(q, r)); if (cat[i] && cat[i].air) o.push(rectW(q, MACH.airBlock)); });
    for (const L of links) if (L) for (const [a, b] of segs(L.pts)) o.push(segRect(a, b, MACH.belt));
    if (desk) o.push(DESK_BLOCK);
    return o;
  }
  // Where the tech can stand: flood fill from the door on a 0.1 m grid (the tech is 0.3 m round)
  function walkMap(blocks) {
    const H = HALL, S = WALK.cell, R = WALK.r, bx = [H.x0 + 0.35, H.x1 - 0.35, H.z0 + 0.35, H.z1 - 0.35];
    const nx = Math.round((H.x1 - H.x0) / S), nz = Math.round((H.z1 - H.z0) / S), bad = new Uint8Array(nx * nz), seen = new Uint8Array(nx * nz);
    const cx = i => H.x0 + (i + 0.5) * S, cz = j => H.z0 + (j + 0.5) * S;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const x = cx(i), z = cz(j); if (x < bx[0] || x > bx[1] || z < bx[2] || z > bx[3]) bad[j * nx + i] = 1; }
    for (const [x0, x1, z0, z1] of blocks) {
      const i0 = Math.max(0, Math.ceil((x0 - R - H.x0) / S - 0.5)), i1 = Math.min(nx - 1, Math.floor((x1 + R - H.x0) / S - 0.5));
      const j0 = Math.max(0, Math.ceil((z0 - R - H.z0) / S - 0.5)), j1 = Math.min(nz - 1, Math.floor((z1 + R - H.z0) / S - 0.5));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const x = cx(i), z = cz(j); if (x > x0 - R && x < x1 + R && z > z0 - R && z < z1 + R) bad[j * nx + i] = 1; }
    }
    const si = Math.floor((H.spawn.x - H.x0) / S), sj = Math.floor((H.spawn.z - H.z0) / S), q = [], startOK = !bad[sj * nx + si];
    if (startOK) { seen[sj * nx + si] = 1; q.push(sj * nx + si); }
    while (q.length) {
      const k = q.pop(), i = k % nx, j = (k - i) / nx;
      if (i > 0 && !bad[k - 1] && !seen[k - 1]) { seen[k - 1] = 1; q.push(k - 1); }
      if (i < nx - 1 && !bad[k + 1] && !seen[k + 1]) { seen[k + 1] = 1; q.push(k + 1); }
      if (j > 0 && !bad[k - nx] && !seen[k - nx]) { seen[k - nx] = 1; q.push(k - nx); }
      if (j < nz - 1 && !bad[k + nx] && !seen[k + nx]) { seen[k + nx] = 1; q.push(k + nx); }
    }
    // how close the tech's eyes get to a point (x, y, z), less half its aim box: within WALK.reach - margin is in reach
    function reach(x, y, z, size) {
      const rr = WALK.reach + 0.5, i0 = Math.max(0, Math.floor((x - rr - H.x0) / S)), i1 = Math.min(nx - 1, Math.ceil((x + rr - H.x0) / S));
      const j0 = Math.max(0, Math.floor((z - rr - H.z0) / S)), j1 = Math.min(nz - 1, Math.ceil((z + rr - H.z0) / S));
      let best = Infinity;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (seen[j * nx + i]) { const d = Math.hypot(cx(i) - x, WALK.eye - y, cz(j) - z); if (d < best) best = d; }
      return best - (size || 0) / 2;
    }
    return { reach, seen, nx, nz, cell: S, x0: H.x0, z0: H.z0, start: startOK };
  }

  // ---------- The checks ----------
  // Everything about a layout: each link's route, the checks (all must pass to build it), notes, and the line plan for the
  // line engine (packaging.js Line: place, ext, turns, the same shape as a plant's PLAN)
  function validate(f, layout) {
    const L0 = layout || (f && (f.plan || f.layout)) || null, cat = catalog(f, L0), n = cat.length, L = normLayout(L0, n) || emptyLayout(n, L0);
    const m = L.m, Bd = HALL.build, checks = [], notes = [], bad = { m: {}, link: {}, use: {} };
    const placed = m.filter(Boolean).length;
    // the links: the picked route, or the shortest one that runs clear of the machines, the hall and the links before it
    const links = [], linkOpts = [];
    const zones = m.map(q => q ? zoneW(q) : null);
    const clearOf = (pts, i, done) => {
      for (const [k, [a, b]] of segs(pts).entries()) {
        const r = segRect(a, b, MACH.belt), rIn = segRect(a, b, MACH.belt - 0.05);
        if (!inside(r, [Bd.x0, Bd.x1, Bd.z0, Bd.z1])) return false;
        for (let j = 0; j < n; j++) if (zones[j] && overlap(rIn, zones[j]) && !((j === i && k === 0) || (j === i + 1 && k === pts.length - 2))) return false;
        for (const o of done) if (o) for (const [c, d] of segs(o.pts)) if (overlap(rIn, segRect(c, d, MACH.belt - 0.05))) return false;
      }
      return true;
    };
    for (let i = 0; i < n - 1; i++) {
      if (!m[i] || !m[i + 1]) { links.push(null); linkOpts.push([]); continue; }
      const opts = routes(m[i], m[i + 1]); linkOpts.push(opts);
      let pick = L.r[i] >= 0 && L.r[i] < opts.length ? L.r[i] : -1;
      if (pick < 0) { pick = opts.findIndex(o => clearOf(o.pts, i, links)); if (pick < 0) pick = 0; }
      links.push(opts.length ? Object.assign({ pick, of: opts.length, auto: !(L.r[i] >= 0 && L.r[i] < opts.length) }, opts[pick]) : null);
    }
    // 1. every step's machine is on the floor
    const missing = cat.filter((c, i) => !m[i]);
    checks.push({ id: 'placed', ok: !missing.length, text: !missing.length ? `All ${n} machines are on the floor, in the order the product needs them` : `Place ${missing.length === 1 ? 'the ' + missing[0].name : missing.length + ' more machines'} (${placed} of ${n} placed)` });
    // 2. inside the line area
    const out = [];
    m.forEach((q, i) => { if (q && !inside(zones[i], [Bd.x0, Bd.x1, Bd.z0, Bd.z1])) { out.push(cat[i].name); bad.m[i] = 'out'; } });
    links.forEach((k, i) => { if (k && segs(k.pts).some(([a, b]) => !inside(segRect(a, b, MACH.belt), [Bd.x0, Bd.x1, Bd.z0, Bd.z1]))) { out.push('the conveyor after the ' + cat[i].name); bad.link[i] = 'out'; } });
    checks.push({ id: 'area', ok: !out.length, text: !out.length ? 'Everything is inside the marked line area' : 'Outside the line area: ' + list(out) });
    // 3. nothing overlaps: machines, conveyors through machines, conveyors across each other
    const hits = [];
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (zones[i] && zones[j] && overlap(zones[i], zones[j], 1e-6)) { hits.push(`the ${cat[i].name} and the ${cat[j].name}`); bad.m[i] = bad.m[j] = 'hit'; }
    links.forEach((k, i) => {
      if (!k) return;
      const S = segs(k.pts);
      S.forEach(([a, b], s) => {
        const rIn = segRect(a, b, MACH.belt - 0.05);
        for (let j = 0; j < n; j++) if (zones[j] && overlap(rIn, zones[j]) && !((j === i && s === 0) || (j === i + 1 && s === S.length - 1))) { hits.push(`the conveyor after the ${cat[i].name} runs into the ${cat[j].name}`); bad.link[i] = 'hit'; bad.m[j] = bad.m[j] || 'hit'; }
        for (let t = s + 2; t < S.length; t++) if (overlap(rIn, segRect(S[t][0], S[t][1], MACH.belt - 0.05))) { hits.push(`the conveyor after the ${cat[i].name} crosses itself`); bad.link[i] = 'hit'; }
      });
      for (let j = i + 1; j < links.length; j++) if (links[j] && S.some(([a, b]) => segs(links[j].pts).some(([c, d]) => overlap(segRect(a, b, MACH.belt - 0.05), segRect(c, d, MACH.belt - 0.05))))) { hits.push(`the conveyors after the ${cat[i].name} and the ${cat[j].name} cross`); bad.link[i] = bad.link[j] = 'hit'; }
    });
    checks.push({ id: 'clear', ok: !hits.length, text: !hits.length ? 'Nothing overlaps: machines, conveyors and walkways are clear' : 'In each other\'s way: ' + list(uniq(hits)) });
    // 4. every link has a way to run
    const noRoute = links.map((k, i) => m[i] && m[i + 1] && !k ? cat[i].name : null).filter(Boolean);
    if (noRoute.length) checks.push({ id: 'route', ok: false, text: 'No way to run a conveyor after the ' + list(noRoute) });
    // 5. you can walk up to every machine's buttons, laptop, panel and HMI (and what you refill)
    const W = walkMap(blocksFor(m, links, cat, placed === n));
    const far = [];
    m.forEach((q, i) => {
      if (!q) return;
      const miss = [];
      for (const [act, x, y, z, size, what] of MACH.uses.concat(cat[i].refill ? [['refill', ...cat[i].refill]] : [])) {
        const [wx, wz] = toW(q, x, z);
        if (W.reach(wx, y, wz, size) > WALK.reach - WALK.margin) { miss.push(what); (bad.use[i] = bad.use[i] || []).push([act, wx, wz]); }
      }
      if (miss.length) far.push(`the ${cat[i].name}'s ${list(miss)}`);
    });
    checks.push({ id: 'walk', ok: !far.length && placed > 0, text: !placed ? 'You can walk up to every machine (nothing placed yet)' : !far.length ? 'You can walk up to every machine\'s buttons, laptop and panel' : 'You can\'t reach ' + list(far) });
    // Notes: buffers on the links, forklift runs, and the rate the stand-in machines can make
    const B = P.BOTTLE, pitch = B ? B.B.L + B.B.GAP : 0.12;
    links.forEach((k, i) => { if (k) k.holds = Math.floor(k.len / pitch); });
    if (m[0]) notes.push(`Forklift from the receiving dock to the ${cat[0].name}: about ${Math.round(Math.abs(m[0].x - HALL.x0) + Math.abs(m[0].z - HALL.recv.z))} m`);
    if (m[n - 1]) { const [ex, ez] = outfeed(m[n - 1]); notes.push(`Forklift from the ${cat[n - 1].name} to the shipping dock: about ${Math.round(Math.abs(HALL.x1 - ex) + Math.abs(HALL.ship.z - ez))} m`); }
    if (f && f.rate) { const t = lineTop(f, L); notes.push(t.top < f.rate * 0.95 ? `With ${t.heads}, this line makes about ${t.top} bottles a shift at most, less than your target of ${f.rate}. ${t.next}` : `With ${t.heads}, this line makes about ${t.top} bottles a shift at most, enough for your target of ${f.rate}.`); }
    const conv = links.reduce((s, k) => s + (k ? k.len : 0), 0);
    if (placed > 1) notes.push(`Conveyor between the machines: ${Math.round(conv)} m in all`);
    const ok = checks.every(c => c.ok);
    const plan = placed === n ? { place: m.map(q => [q.x, q.z, q.dir > 0 ? 0 : Math.PI]), ext: {}, turns: {} } : null;
    if (plan) links.forEach((k, i) => { if (k) { plan.ext[i] = k.len; plan.turns[i] = k.pts.map(p => p.slice()); } });
    return { ok, checks, notes, links, linkOpts, layout: L, bad, plan, placed, n, cat, walk: W };
  }
  // What the line can make in a shift with the filler and capper heads installed (step 6 Part 4b), measured on the line
  // after warm-up, [1 L, 500 mL]: one fill valve and one chuck stop and start the whole line for every bottle; a fast
  // filler alone or a twin capper alone moves the bottleneck next door; with both the case packer sets the pace.
  const TOPS = { '00': [380, 470], '10': [590, 590], '01': [480, 640], '11': [970, 970], mono: [360, 450] };
  function lineTop(f, L) {
    // (Part 6d) the monoblock: one valve and one chuck on one belt, a little slower than the two machines on 1 L
    if ((L === undefined ? f && (f.layout || f.plan) : L || {}).mono) {
      const r = TOPS.mono, top = f && f.size === '500' ? r[1] : f && f.size === '1000' ? r[0] : Math.min(r[0], r[1]);
      return { top, heads: 'the filler-capper monoblock', next: 'For more, fill and cap on two machines with faster heads (Plan it: Fill and cap on two machines).', fast: { filler: false, capper: false }, mono: true };
    }
    const fast = t => (P.MK && f && f.installed && f.installed[t] && P.MK.headOf(f.installed[t]).n > 1) ? 1 : 0;
    const fi = fast('filler'), ca = fast('capper');
    const at = k => { const r = TOPS[k]; return f && f.size === '500' ? r[1] : f && f.size === '1000' ? r[0] : Math.min(r[0], r[1]); };
    const top = at('' + fi + ca), goal = (f && f.rate || 0) * 0.95;
    const heads = (fi ? 'a fast filler' : 'a one-valve filler') + (ca ? ' and a twin capper' : ' and a one-chuck capper');
    // the smallest change that reaches the target
    const up = ['' + 1 + ca, '' + fi + 1, '11'].filter(k => k !== '' + fi + ca).find(k => at(k) >= goal);
    const what = { filler: 'a filler with 2 or 4 fill valves', capper: 'a twin-chuck capper' };
    const next = !up ? 'Past this the case packer sets the pace.'
      : `Build and install ${[+up[0] > fi ? what.filler : '', +up[1] > ca ? what.capper : ''].filter(Boolean).join(' and ')} in the machine builder (about ${at(up)} a shift).`;
    return { top, heads, next, fast: { filler: !!fi, capper: !!ca } };
  }
  function list(a) { return a.length <= 1 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }

  // A first layout to start from: an S in three rows, like the bottling plant's line, that passes every check
  // (Part 6d/6e) sh: the shape to suggest for (a layout, or true for the monoblock): six to nine spots along the same S
  // (Part 6f: the table and the checkweigher both make nine)
  const S_SPOTS = [[-3, 5, 1], [5, 5, 1], [13, 5, 1], [18, 12, -1], [10, 12, -1], [5, 17, 1], [13, 17, 1], [21, 17, 1], [27, 17, 1]];
  function suggest(f, sh) {
    const shape = sh && typeof sh === 'object' ? { mono: !!sh.mono, extra: extraOf(sh) } : { mono: !!sh }, n = stepCount(f, shape);
    if (n < 6 || n > S_SPOTS.length) return emptyLayout(n, shape);
    return shaped(shape, S_SPOTS.slice(0, n).map(([x, z, dir]) => ({ x, z, dir })), new Array(n - 1).fill(-1));
  }

  // Your built line: the stand-in machines placed as laid out, on one line engine with your conveyors
  function machines(f) {
    const B = P.BOTTLE; if (!B || !f || !f.layout) return [];
    const v = validate(f, f.layout); if (!v.ok || !v.plan) return [];
    const M = B.machines({ prefix: 'f', types: types(f, f.layout), plan: v.plan, size: f.size === '500' ? 500 : 1000, lineName: f.name });
    M.forEach((m, i) => {
      // Part 2: a machine you built and installed takes the stand-in's place (same frame, panel and I/O addresses)
      if (P.MK && f.installed && f.installed[m.st]) P.MK.apply(m, f.installed[m.st]);
      // Part 5a: your built machines get "Your own program" first in their terminal, and run yours once it passed
      if (P.PROGS && m.yours) P.PROGS.apply(m, f);
      const k = v.links[i];
      if (k) { let best = 0; segs(k.pts).forEach(([a, b], s) => { if (plen([a, b]) > plen(segs(k.pts)[best])) best = s; }); m.turnLabel = ['Link conveyor', `${fmtM(k.len)}, holds about ${k.holds} bottles`, best]; }
      if (P.faults && P.faults.PARTS && B.PARTS_BY_TYPE[m.st]) P.faults.PARTS[m.id] = B.PARTS_BY_TYPE[m.st];
    });
    // Part 3: your product piping in service feeds the filler (until then it fills from a temporary tote and hose)
    if (P.PIPE) P.PIPE.attach(M, f);
    // Part 3b: your compressed air in service feeds the machines (until then a rented compressor outside does)
    if (P.AIR) P.AIR.attach(M, f);
    // Part 3c: your floor sump in service takes the water from the trench under the filler (until then a contractor's pump does)
    if (P.SUMP) P.SUMP.attach(M, f);
    // Part 4f: the utilities control panel UCP-1 in service runs the pump and valves and watches the utilities (until then the
    // pump runs with the filler's green light and the automated valves sit on their manual overrides)
    if (P.UTIL) { const u = P.UTIL.attach(M, f); if (u && P.faults && P.faults.PARTS && P.UTIL.parts) P.faults.PARTS[u.id] = P.UTIL.parts(u); } // (Part 7b) its parts to inspect on a shift
    // Part 4a: your own control panels in service (until then each machine has the machine maker's panel), and UCP-1's
    if (P.PANEL) P.PANEL.attach(M, f);
    // Part 4c: your 480 V side in service (until then the machine makers' branch circuits on the contractor's temporary feeds)
    if (P.PWR) P.PWR.attach(M, f);
    // Part 4d: the guard doors on the capper, case packer and palletizer, and your own safety circuits in service
    if (P.SAFE) P.SAFE.attach(M, f);
    // Part 4e: your Ethernet network in service (the filler's valves on VB1, the palletizer's eyes on RIO1, the HMIs' links)
    if (P.NET) P.NET.attach(M, f);
    // Part 6a: your handshake links in service (until then the integrator's temporary handshake cables)
    if (P.LINK) P.LINK.attach(M, f);
    // (Part 7c) the parts of the systems you built that a shift can break, on each machine: its handshake cable and READY
    // relay, its network patch cables and drives, its air at the valve manifold (new objects: the type's parts are shared)
    if (P.faults && P.faults.PARTS) for (const m of M) {
      if (m.kind === 'utility' || m.kind === 'custom') continue;
      const x = Object.assign({}, P.LINK && P.LINK.parts ? P.LINK.parts(m, M) : {}, P.NET && P.NET.parts ? P.NET.parts(m) : {}, P.AIR && P.AIR.parts ? P.AIR.parts(m) : {});
      if (Object.keys(x).length) P.faults.PARTS[m.id] = Object.assign({}, P.faults.PARTS[m.id] || {}, x);
    }
    // Part 4b: OEE counts against your target pace once it is faster than the plant's (one case every 11 s)
    if (M[0] && f.rate) M[0].line.opts.ideal = Math.min(B.B.IDEAL_S, Math.round(SHIFT_S * B.B.CASE / f.rate * 10) / 10);
    return M;
  }
  const fmtM = v => (Math.round(v * 10) / 10).toString().replace(/\.0$/, '') + ' m';
  const built = f => !!(f && f.layout && validate(f, f.layout).ok);

  const FACTORY = { SHIFT_S, PRODUCTS, HALL, MSB, meter, product, obstacles, uses, feeders, defaults, norm, takt, perMin, fmtS, sizeOf, sizeLabel, rateText, steps, board, readout,
    MACH, WALK, DESK_BLOCK, types, typesOf, lineTypes, nWord, catalog, idOf, setMono, setExtra, extraOf, MONO_STEP, ACCUM_STEP, CHECKW_STEP, normLayout, emptyLayout, zoneW, rectW, toW, outfeed, routes, segs, segRect, blocksFor, walkMap, validate, suggest, machines, built, fmtM, TOPS, lineTop };
  P.FACTORY = FACTORY;
  if (P.PLANTS) { const pl = P.PLANTS.find(x => x.id === 'factory'); if (pl) pl.built = true; }
  if (typeof module !== 'undefined' && module.exports) module.exports = { FACTORY };
})(typeof window !== 'undefined' ? window : globalThis);
