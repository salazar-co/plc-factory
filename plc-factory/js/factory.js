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
        720: 'Fast: the filler will likely need two heads.', 960: 'Very fast: the filler and capper will need several heads.' },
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
  function uses() {
    const H = HALL, m = H.msb, c = H.comp, mx = (m.x0 + m.x1) / 2, sw = (m.x1 - m.x0) / 5, cd = (c.door[0] + c.door[1]) / 2;
    return [
      { action: 'jobboard', at: [H.board.x, 1.38, H.board.z + 0.25], size: 1.3, name: 'Use the job board: what this factory makes' },
      { action: 'msb', at: [mx - sw, 1.3, H.z0 + m.d + 0.3], size: 1.1, name: 'Look at the main switchboard (MSB-1)' },
      { action: 'msb', at: [mx + sw, 1.3, H.z0 + m.d + 0.3], size: 1.1, name: 'Look at the main switchboard (MSB-1)' },
      { action: 'compressor', at: [cd, 1.2, c.z1 + 0.4], size: 1.2, name: 'Look into the compressor room' },
      { action: 'compressor', at: [c.x0 - 1.2, c.h - 0.45, c.z1 - 0.6], size: 0.7, name: 'Air header (capped)' }];
  }

  // ---------- Main switchboard ----------
  // A 1000 kVA transformer gives 1203 A at 480 V, so a 1200 A main and bus. Its 5.75 % impedance limits a bolted fault to
  // about 21 kA with a stiff utility (1203 A / 0.0575), so the label says 20 kA available and the breakers are 35 kA rated.
  const MSB = { id: 'MSB-1', volts: 480, ln: 277, hz: 60, phases: 3, wires: 4, main: 1200, bus: 1200, feeders: 12, sections: 5,
    fault: 20, aic: 35, // available fault current and the breakers' interrupting rating, kA
    xfmr: { id: 'T-1', kva: 1000, pri: '13.8 kV', sec: '480Y/277 V', z: 5.75, conn: 'delta to wye, neutral solidly grounded' },
    utility: 'Utility transformer T-1 outside the back wall: 1000 kVA, 13.8 kV to 480Y/277 V, 5.75 % impedance',
    // The arc flash label (NFPA 70E): voltage, boundary, and the incident energy at the working distance (not the PPE category too)
    arc: { energy: 7.8, dist: '457 mm (18 in)', boundary: '1.6 m (5 ft 4 in)', limited: '1.0 m (3 ft 6 in)', restricted: '0.3 m (1 ft)', date: '2026-12-15' },
    space: 1.2 }; // metres of working space kept clear in front (NEC 110.26 asks for up to 4 ft at 480 V)
  // What the power meter on the main shows (PM-1). Nothing is connected yet, so no current flows.
  function meter(t, job) {
    t = t || 0;
    const w = (k, a) => 480 + a * Math.sin(t * k) + 0.6 * Math.sin(t * k * 2.7 + 1);
    const vab = w(0.31, 1.4), vbc = w(0.27, 1.1) - 1.2, vca = w(0.23, 1.2) + 0.8;
    const amps = [0, 0, 0];
    return { vab, vbc, vca, van: vab / Math.sqrt(3), vbn: vbc / Math.sqrt(3), vcn: vca / Math.sqrt(3), amps, kw: 0, hz: 60 + 0.02 * Math.sin(t * 0.11), pf: null,
      unbalance: (Math.max(vab, vbc, vca) - (vab + vbc + vca) / 3) / ((vab + vbc + vca) / 3) * 100 };
  }
  // Feeders in use (Part 4 hands them out to machines); Part 0 has none
  function feeders(job) {
    const used = (job && job.feeders) || [];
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
    const built = (f && f.built) || {};
    return p.steps.map(s => Object.assign({ built: !!built[s.id] }, s));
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
      ['Main switchboard', MSB.volts + ' V, ' + MSB.main + ' A main']];
  }

  const FACTORY = { SHIFT_S, PRODUCTS, HALL, MSB, meter, product, obstacles, uses, feeders, defaults, norm, takt, perMin, fmtS, sizeOf, sizeLabel, rateText, steps, board, readout };
  P.FACTORY = FACTORY;
  if (P.PLANTS) { const pl = P.PLANTS.find(x => x.id === 'factory'); if (pl) pl.built = true; }
  if (typeof module !== 'undefined' && module.exports) module.exports = { FACTORY };
})(typeof window !== 'undefined' ? window : globalThis);
