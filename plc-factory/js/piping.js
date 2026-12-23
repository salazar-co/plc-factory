/* PLC Factory - step 6 part 3: pumps, pipes, valves and instruments (the product system). DOM-free: runs in the browser
 * (window.PLCF.PIPE) and in Node.
 * You pipe the drink from a product tank to the filler: the tank, the pump (8 kinds), the pipe (sanitary tube, five
 * sizes, run low or high), the valves (10 kinds) and the instruments. A flow model works out the flow and pressure in
 * every pipe from the pump's curve, the pipe sizes and lengths, and how far each valve is open (one flow and one
 * pressure per pipe, not a 3D fluid simulation). A commissioning water test judges the system; "Put it in service"
 * feeds your line's filler from it. Part 3c adds plate heat exchangers cooled by ice water (the drink has to reach the
 * filler at 6 °C or colder), the drink's temperature along the line, and insulated runs.
 * save.factory.pipes.product = { draft, installed, test } (see FORMAT.md, "Your piping (Part 3)").
 */
(function (root) {
  'use strict';
  const P = root.PLCF || {};
  const FAC = () => P.FACTORY;

  // ---------- The drink (water at 20 C) and the units ----------
  // Heads are metres of drink, flows m3/s. Gauge pressure in bar = (head - height) / BAR.
  const RHO = 998, G = 9.81, NU = 1.0e-6, EPS = 1.5e-6;          // density, kinematic viscosity, tube roughness (drawn stainless)
  const BAR = 1e5 / (RHO * G);                                     // 10.21 m of drink per bar
  const PATM = 10.35, PVAP = 0.24;                                 // the atmosphere, and the vapour pressure at 20 C, in metres
  const CLOSED = 1e-9;                                             // a shut valve's conductance (no flow)
  // Sanitary tube (16 gauge, 1.65 mm wall): inside diameter, price a metre installed (welded or clamped)
  const SIZES = {
    '1': { name: '1 in', id: 0.0221, m: 38 }, '1.5': { name: '1½ in', id: 0.0348, m: 52 }, '2': { name: '2 in', id: 0.0475, m: 68 },
    '2.5': { name: '2½ in', id: 0.0602, m: 92 }, '3': { name: '3 in', id: 0.0729, m: 118 } };
  const SIZE_IDS = Object.keys(SIZES).sort((a, b) => SIZES[a].id - SIZES[b].id); // smallest first ('1.5' would sort after '3' as a key)
  const area = d => Math.PI * d * d / 4;
  const Y = { low: 0.45, high: 2.7 };                              // a run's height: low (along the floor) or high (overhead)
  const HAND_MAX = 2.0;                                            // a hand valve higher than this needs a ladder
  const BEND = 24, TEE = 40;                                       // $ per welded elbow, per tee
  const K_BEND = 0.3, K_IN = 0.5, K_OUT = 1.0, K_TEE = 1.0;         // fittings: elbow, tank outlet, free discharge, tee branch
  // The filler maker's spec for the product inlet: 1.0 to 2.5 bar while filling, never above 4 bar. The fill valve
  // passes 1.0 L/s at 1.5 bar (Kv 2.94 m3/h), the same 1000 g/s the maker's temporary supply gave.
  const FILL = { kv: 2.94, lo: 1.0, hi: 2.5, max: 4.0, y: 1.25, inY: 1.55, back: -0.75, K: 2 };

  // ---------- The catalog ----------
  // Tanks: diameter, straight side (the liquid height when full), on legs with the outlet 0.45 m up
  const TANKS = {
    t1000: { name: 'Product tank, 1,000 L', d: 1.1, h: 1.1, price: 16500 },
    t2000: { name: 'Product tank, 2,000 L', d: 1.4, h: 1.4, price: 24000 },
    t5000: { name: 'Product tank, 5,000 L', d: 1.9, h: 1.85, price: 41000 } };
  const TANK_TEXT = 'Sanitary stainless and vented (it holds no pressure). It holds a batch from the syrup room. The outlet is at the bottom; return lines come in at the top.';
  const TANK_OPTS = {
    lsl: { tag: 'LSL', name: 'Low-level switch', price: 450, teaches: 'Trips before the tank runs dry, so the pump can be stopped (dry-run protection).' },
    lsh: { tag: 'LSH', name: 'High-level switch', price: 450, teaches: 'Stops the batch transfer before the tank overflows.' },
    lt: { tag: 'LT', name: 'Level transmitter (radar, 4–20 mA)', price: 2400, teaches: 'The level in percent, for the PLC and the HMI.' } };
  const DRAIN = { name: 'Floor drain with funnel', price: 350, teaches: 'A relief line can dump here instead of going back to the tank, but every drop that goes down the drain is product thrown away.' };
  // Heat exchangers (Part 3c). The syrup room sends the drink at 18 °C; the filler puts the fizz in under CO2 as it fills,
  // and CO2 only stays in cold drink, so above 6 °C it foams out of the bottle. Plate packs cooled by ice water from the
  // plant's ice bank, counterflow. UA kW/K; dp: bar at 1 L/s, drink side and water side; L: frame length (local x).
  const HX = {
    phe15: { name: 'Plate heat exchanger PHE-15', spec: '15 plates, 0.9 m²', hold: 1.2, UA: 4.0, dp: 0.60, dpw: 0.45, L: 0.55, san: true, price: 5200,
      teaches: 'Gasketed plates in a frame: undo the tie bars and the pack opens for cleaning and inspection. The smallest pack: cheap, but the drink leaves warmer and it loses the most pressure.' },
    phe25: { name: 'Plate heat exchanger PHE-25', spec: '25 plates, 1.6 m²', hold: 2.1, UA: 7.2, dp: 0.32, dpw: 0.25, L: 0.75, san: true, price: 6900,
      teaches: 'Gasketed plates in a frame. More plates means more area: the drink gets closer to the ice water\'s temperature and the flow splits over more channels, so it loses less pressure.' },
    phe41: { name: 'Plate heat exchanger PHE-41', spec: '41 plates, 2.8 m²', hold: 3.6, UA: 12.6, dp: 0.18, dpw: 0.14, L: 1.0, san: true, price: 9600,
      teaches: 'A big gasketed pack: room for a faster line, and the drink leaves within a degree or two of the ice water.' },
    phe61: { name: 'Plate heat exchanger PHE-61', spec: '61 plates, 4.2 m²', UA: 18.8, dp: 0.11, dpw: 0.09, L: 1.3, san: true, price: 12800,
      teaches: 'For the fastest lines: a filler with 4 fill valves draws about 4 L/s. The pressure lost in a pack goes with the square of the flow, so 4 times the flow loses 16 times the pressure in a small one.' },
    bphe30: { name: 'Brazed plate heat exchanger BPHE-30', spec: '30 plates, 1.4 m², brazed', UA: 6.4, dp: 0.38, dpw: 0.30, L: 0.3, san: false, price: 1450,
      teaches: 'Cheap and compact: the plates are brazed together into one block. It can\'t be opened to clean or inspect, so drink would spoil in it: fine for water or glycol, not for product.' } };
  const HX_TEXT = 'Comes with its ice-water hook-up: two isolation valves and a temperature control valve (TV) on the supply, with a positioner you set by hand. Once UCP-1 is in service its loop TIC-1xx drives it from the temperature transmitter after the exchanger.';
  // The drink, the hall and the ice water (°C, bar). The control valve on the ice-water supply: equal percentage, Kv 6.3,
  // rangeability 30. cp: kW/K for each L/s. tauBare: seconds for bare 1½ in tube full of drink to warm most of the way to
  // the hall (scaled by size); insulated 8 times slower. lag, mean: the exchanger's outlet lag and its flow average, s.
  const HEAT = { tank: 18, room: 24, ice: 1.0, cold: 6, sup: 2.8, ret: 0.8, kv: 6.3, range: 30, cpP: 3.99, cpW: 4.19, tauBare: 3300, insul: 8, lag: 20, flush: 5, mean: 15, margin: 0.1, sensor: 8 };
  const INSUL = 26; // $ a metre of insulation (closed-cell, with a jacket), for 1½ in tube
  // Pumps. fam: cf = centrifugal family (H = w^2 H0 - a w q - b q^2, q in m3/h), pd = positive displacement (q m3/h at full
  // speed, slip = the share it loses at 10 bar), aodd = air-operated diaphragm (q7 m3/h at 6.9 bar air into no pressure).
  // npsh: suction head it needs (m, at its best flow qbep). rated: casing pressure, bar. prime: primes itself.
  const PUMPS = {
    sc07: { kind: 'centrifugal', fam: 'cf', name: 'Sanitary centrifugal pump SC-07', spec: '0.75 kW, 1750 rpm', kw: 0.75, H0: 7.5, a: 0, b: 0.03, qmax: 15.8, qbep: 7, npsh: 1.0, san: true, prime: false, rated: 10, price: 3900,
      fits: 'Low-pressure transfer and gravity fillers', teaches: 'At half the speed of the SC-15 it makes about a quarter of the pressure: a pump\'s head goes with the square of its speed.' },
    sc15: { kind: 'centrifugal', fam: 'cf', name: 'Sanitary centrifugal pump SC-15', spec: '1.5 kW, 3500 rpm', kw: 1.5, H0: 24, a: 0, b: 0.05, qmax: 21.9, qbep: 10, npsh: 2.0, san: true, prime: false, rated: 10, price: 4800,
      fits: 'Product to the filler, water, cooling water', teaches: 'Flow falls as pressure rises, along its curve. It can\'t prime itself, so it needs a flooded suction, and it runs hot pumping against a shut valve for long.' },
    sc40: { kind: 'centrifugal', fam: 'cf', name: 'Sanitary centrifugal pump SC-40', spec: '4 kW, 3500 rpm', kw: 4, H0: 38, a: 0, b: 0.04, qmax: 30.8, qbep: 16, npsh: 2.5, san: true, prime: false, rated: 10, price: 6400,
      fits: 'Long runs, high lines, cleaning-in-place supply', teaches: 'Too big for one filler: it overshoots the pressure the filler wants. A throttled valve wastes its power; a smaller pump (or a VFD, in Part 4) is the fix.' },
    mb6: { kind: 'multistage', fam: 'cf', name: 'Multistage booster pump MB-6', spec: '4 kW, 6 stages', kw: 4, H0: 92, a: 0, b: 0.6, qmax: 12.4, qbep: 6, npsh: 1.5, san: false, prime: false, rated: 16, price: 3900,
      fits: 'High-pressure water and washdown', teaches: 'Stages add up: six impellers in a row make about 9 bar. Built for water, not drink: crevices and a seal that can\'t be cleaned in place.' },
    sub4: { kind: 'submersible', fam: 'cf', name: 'Submersible pump SUB-4', spec: '2.2 kW, 4 in well pump', kw: 2.2, H0: 48, a: 0, b: 0.7, qmax: 8.3, qbep: 5, npsh: 0, san: false, prime: true, rated: 16, price: 2600, wet: true,
      fits: 'Wells and wet wells', teaches: 'The water around it cools its motor, so it has to sit under water: in a dry spot the motor burns out. Not for drink (oil-filled motor, cable in the liquid).' },
    gp4: { kind: 'gear', fam: 'pd', name: 'External gear pump GP-4', spec: '1.5 kW, 1.2 L/s', kw: 1.5, q: 4.2, slip: 0.02, npsh: 2.5, san: false, prime: true, rated: 16, price: 2400,
      fits: 'Oil, syrup, glue', teaches: 'Positive displacement: flow is set by its speed, not by the pressure. Against a shut valve the pressure climbs until a relief valve lifts or something breaks. Not sanitary: product hides between the gears.' },
    sl2: { kind: 'lobe', fam: 'pd', name: 'Sanitary lobe pump SL-2', spec: '0.75 kW, 0.6 L/s', kw: 0.75, q: 2.16, slip: 0.03, npsh: 1.5, san: true, prime: true, rated: 12, price: 8200,
      fits: 'Product in food plants, thick or gentle', teaches: 'Sanitary positive displacement: the flow is fixed, so the pressure is whatever the filler valve needs to pass it. Needs a relief valve, because the fill valve shuts between bottles.' },
    sl4: { kind: 'lobe', fam: 'pd', name: 'Sanitary lobe pump SL-4', spec: '1.5 kW, 1.2 L/s', kw: 1.5, q: 4.32, slip: 0.03, npsh: 1.5, san: true, prime: true, rated: 12, price: 9600,
      fits: 'Product in food plants, thick or gentle', teaches: 'Sanitary positive displacement: the flow is fixed, so the pressure is whatever the filler valve needs to pass it. Needs a relief valve, because the fill valve shuts between bottles.' },
    pc4: { kind: 'pc', fam: 'pd', name: 'Progressive cavity pump PC-4', spec: '2.2 kW, 1.1 L/s, hygienic', kw: 2.2, q: 3.96, slip: 0.01, npsh: 1.0, san: true, prime: true, rated: 12, price: 12800, dryKills: true,
      fits: 'Thick product, sludge', teaches: 'A steel rotor turning in a rubber stator. It burns the stator up in seconds if it runs dry, and as a positive displacement pump it needs a relief valve. For a thin drink a centrifugal pump costs a third as much.' },
    ad1: { kind: 'aodd', fam: 'aodd', name: 'Air-operated diaphragm pump AD-1', spec: '1 in, sanitary, on plant air', kw: 0, q7: 8.6, npsh: 1.0, san: true, prime: true, rated: 8.6, price: 3300, air: 6,
      fits: 'Chemical transfer, drums, gentle product', teaches: 'Runs on compressed air and can\'t push harder than its air pressure: it stalls safely against a shut valve. Its air regulator sets its top pressure. The flow pulses with each stroke.' },
    mp1: { kind: 'metering', fam: 'pd', name: 'Metering pump MP-1', spec: '0.1 kW, up to 12 L/h', kw: 0.1, q: 0.012, slip: 0.005, npsh: 1.0, san: false, prime: true, rated: 10, price: 1450,
      fits: 'Chemical dosing', teaches: 'A few litres an hour, set by stroke length and speed, checked with a drawdown test. Far too small to feed a filler.' } };
  const PUMP_KINDS = { centrifugal: 'Centrifugal', multistage: 'Multistage booster', submersible: 'Submersible', gear: 'Gear', lobe: 'Lobe (sanitary)', pc: 'Progressive cavity', aodd: 'Air-operated diaphragm', metering: 'Metering' };
  // Valves and inline parts. K: resistance wide open (h = K v^2 / 2g). ch: how the flow opens up with the handle
  // (quick, lin, eq, bfly). hand: you turn it (a lockout point). auto: worked by air or a coil (wired to UCP-1 in Part 4f;
  // held open on its manual override until UCP-1 is in service). rated: bar. tag: ISA letters.
  const VALVES = {
    bfly: { cat: 'valve', name: 'Butterfly valve (sanitary)', K: 0.6, ch: 'bfly', hand: true, san: true, rated: 10, price: 160, tag: 'HV',
      teaches: 'A disc that turns a quarter turn, easy to clean: the usual hand valve in a drink plant, and a lockout point.' },
    ball: { cat: 'valve', name: 'Ball valve', K: 0.05, ch: 'quick', hand: true, san: false, rated: 16, price: 180, tag: 'HV',
      teaches: 'Quick on and off and a good lockout point, but the cavity round the ball traps drink that spoils: not used in drink lines.' },
    gate: { cat: 'valve', name: 'Gate valve', K: 0.15, ch: 'quick', hand: true, san: false, rated: 16, price: 260, tag: 'HV',
      teaches: 'Isolates big water lines. Used to throttle, it wears its seat and leaks. Not sanitary (cavities, stem threads).' },
    globe: { cat: 'valve', name: 'Globe valve', K: 7, ch: 'lin', hand: true, san: false, rated: 16, price: 340, tag: 'HV',
      teaches: 'Throttles flow by hand, with a big pressure drop even wide open. Not sanitary.' },
    check: { cat: 'valve', name: 'Check valve (sanitary)', K: 2.0, check: true, san: true, rated: 10, price: 290, tag: 'CHK',
      teaches: 'Lets the drink through one way only, so the line stays full when the pump stops. Put in backwards, it blocks everything.' },
    solenoid: { cat: 'valve', name: 'Solenoid valve (24 V, brass)', K: 12, auto: true, san: false, rated: 10, price: 120, tag: 'SV',
      teaches: 'A 24 V coil lifts a plunger off a small seat. Small bore, big pressure drop, and not sanitary. Its coil goes on an output of UCP-1, the utilities panel (Wire the machines); until UCP-1 is in service it stays open on its manual override.' },
    airop: { cat: 'valve', name: 'Air-operated on/off valve (sanitary)', K: 2.5, auto: true, san: true, rated: 10, price: 1450, tag: 'XV',
      teaches: 'A seat valve that air opens on a PLC output, with a switch top that tells the PLC open or closed. Not a lockout point: a signal can open it. Its pilot and switch top go to UCP-1, the utilities panel (Wire the machines); until UCP-1 is in service it is held open on its manual override.' },
    control: { cat: 'valve', name: 'Control valve, 4–20 mA (sanitary)', K: 6, ch: 'eq', auto: true, set: true, san: true, rated: 10, price: 4200, tag: 'FV',
      teaches: 'Goes to a position from a 4–20 mA signal, and its positioner reports where it is. In the product line you set its positioner by hand (the heat exchanger\'s TV is the one UCP-1\'s loop drives).' },
    relief: { cat: 'valve', name: 'Pressure relief valve (sanitary)', relief: true, san: true, rated: 10, price: 850, tag: 'PSV',
      teaches: 'Opens above its set pressure and sends the flow back to the tank or a drain. A positive displacement pump needs one. Put in backwards, it never opens.' },
    mixproof: { cat: 'valve', name: 'Mix-proof valve (double seat)', K: 4, auto: true, san: true, rated: 10, price: 6800, tag: 'XV',
      teaches: 'Two seats with a leak chamber between them, so product and cleaning fluid can\'t mix. It weeps at its leak port when a seal fails.' },
    strainer: { cat: 'inline', name: 'Basket strainer (sanitary)', K: 2.5, san: true, rated: 10, price: 720, tag: 'STR',
      teaches: 'Catches lumps before they reach the pump. It clogs over time: watch the pressure drop across it.' },
    filter: { cat: 'inline', name: 'Cartridge filter, 5 micron (sanitary)', K: 20, san: true, rated: 10, price: 1350, tag: 'F',
      teaches: 'Polishes the drink before the filler. Its pressure drop climbs as the cartridge loads: a DP transmitter tells you when to change it.' },
    mag: { cat: 'inline', name: 'Magnetic flow meter (sanitary)', K: 0.1, san: true, rated: 10, price: 2600, tag: 'FT', meter: true,
      teaches: 'Flow and total with no moving parts and almost no pressure drop. Reads wrong when the pipe runs part full or the meter isn\'t grounded.' },
    coriolis: { cat: 'inline', name: 'Coriolis flow meter', K: 6, san: true, rated: 10, price: 7800, tag: 'FT', meter: true,
      teaches: 'Measures mass flow and density directly. Very accurate, costly, and its bent tubes add pressure drop.' } };
  // Instruments that tap the pipe (no pressure drop)
  const TAPS = {
    pi_dia: { cat: 'instr', name: 'Pressure gauge, diaphragm seal (sanitary)', san: true, rated: 10, price: 380, tag: 'PI', reads: 'p',
      teaches: 'A gauge with a diaphragm seal: no dead end for drink to sit in.' },
    pi_plain: { cat: 'instr', name: 'Pressure gauge (plain Bourdon tube)', san: false, rated: 10, price: 45, tag: 'PI', reads: 'p',
      teaches: 'Cheap, but drink sits in its tube and spoils: not sanitary.' },
    pt: { cat: 'instr', name: 'Pressure transmitter, 4–20 mA (sanitary)', san: true, rated: 10, price: 1150, tag: 'PT', reads: 'p',
      teaches: 'Pressure as 4–20 mA for the PLC, 0–10 bar. A broken wire reads 0 mA, below the 4 mA zero, so the PLC can tell it from zero pressure.' },
    ps: { cat: 'instr', name: 'Pressure switch (sanitary)', san: true, rated: 10, price: 520, tag: 'PSL', reads: 'p', set: true,
      teaches: 'Changes over at its set pressure. Set low on a pump\'s discharge it shows "no flow", so the pump can be stopped before it runs dry.' },
    dpt: { cat: 'instr', name: 'Differential pressure transmitter', san: true, rated: 10, price: 2900, tag: 'PDT', reads: 'dp',
      teaches: 'The pressure drop from here to the next part downstream: across a filter or strainer it climbs as it clogs.' },
    fs_therm: { cat: 'instr', name: 'Flow switch (thermal, sanitary)', san: true, rated: 10, price: 780, tag: 'FSL', reads: 'q',
      teaches: 'Senses flow by how fast the drink cools its heated tip. No moving parts. Flow or no flow, to keep a pump from running dry.' },
    fs_paddle: { cat: 'instr', name: 'Flow switch (paddle)', san: false, rated: 16, price: 260, tag: 'FSL', reads: 'q',
      teaches: 'A paddle the flow pushes over. Flow or no flow. The paddle sits in the drink and isn\'t sanitary; it sticks or bends.' },
    tt: { cat: 'instr', name: 'Temperature transmitter (RTD, sanitary thermowell)', san: true, rated: 10, price: 420, tag: 'TT', reads: 't',
      teaches: 'Drink temperature for the PLC. An open RTD sends the reading to full scale.' } };
  const PARTS = Object.assign({}, VALVES, TAPS);
  const partOf = k => PARTS[k] || null;
  const PREFIX = { tank: 'T', pump: 'P', drain: 'FD', hx: 'E' };

  // ---------- Small helpers ----------
  const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const r3 = v => Math.round(v * 1000) / 1000;
  const money = v => '$' + Math.round(v).toLocaleString('en-US');
  const fbar = v => (Math.abs(v) >= 100 ? Math.round(v) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2)) + ' bar';
  const flowText = q => { const l = q * 1000; return l >= 0.1 ? (l >= 10 ? Math.round(l) : l.toFixed(2)) + ' L/s' : Math.round(l * 3600) + ' L/h'; };
  const fm = v => (Math.round(v * 100) / 100).toString() + ' m';
  const list = a => a.length <= 1 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
  const nameOf = e => e.kind === 'tank' ? TANKS[e.model].name : e.kind === 'pump' ? PUMPS[e.model].name : e.kind === 'hx' ? HX[e.model].name : DRAIN.name;
  const fC = v => (Math.round(v * 10) / 10).toFixed(1) + ' °C';

  // ---------- The saved system ----------
  //   { v: 1, eq: [{ id: 'T-101', kind: 'tank', model: 't2000', x, z, rot, opts: { lsl, lsh, lt } },
  //                { id: 'P-101', kind: 'pump', model: 'sc15', x, z, rot, set: { air } }, { id: 'FD-101', kind: 'drain', x, z },
  //                { id: 'E-101', kind: 'hx', model: 'phe25', x, z, rot, set: { tv: 0.7 } }],
  //     runs: [{ id: 'L-101', a: end, b: end, size: '2', h: 'low' | 'high', pick: -1, ins: 1 (insulated, left out when not),
  //              parts: [{ id: 'HV-101', kind: 'bfly', s: 0.4, open: 1, set: bar, dir: 1 | -1 }] }] }
  // An end is an equipment port { eq: 'T-101', port: 'out' }, your filler's product inlet { eq: 'filler', port: 'in' }, or
  // a tee on another run { run: 'L-102', s: 2.5 } (s = metres along that run from its start). A heat exchanger's set.tv is
  // its ice-water control valve's hand-set position, 0 (shut) to 1 (wide open), in 5% steps.
  const MAX = { eq: 12, runs: 24, parts: 12 };
  const PORTS = { tank: ['out', 'in'], pump: ['suction', 'discharge'], drain: ['in'], filler: ['in'], hx: ['in', 'out'] };
  const TV_DEF = 0.7;
  function normEnd(e, eqIds) {
    if (!e || typeof e !== 'object') return null;
    if (typeof e.run === 'string') { const s = num(e.s); return /^L-\d{3}$/.test(e.run) && s >= 0 && s < 500 ? { run: e.run, s: r3(s) } : null; }
    if (e.eq === 'filler') return e.port === 'in' ? { eq: 'filler', port: 'in' } : null;
    const k = eqIds[e.eq]; return k && PORTS[k].includes(e.port) ? { eq: e.eq, port: e.port } : null;
  }
  function normSys(s) {
    if (!s || typeof s !== 'object') return null;
    const out = { v: 1, eq: [], runs: [] }, kinds = {}, tags = new Set();
    for (const e of (Array.isArray(s.eq) ? s.eq : []).slice(0, MAX.eq)) {
      if (!e || typeof e !== 'object' || !PREFIX[e.kind]) continue;
      const id = String(e.id || ''), x = num(e.x), z = num(e.z);
      if (!new RegExp('^' + PREFIX[e.kind] + '-\\d{3}$').test(id) || tags.has(id) || !(Math.abs(x) < 100) || !(Math.abs(z) < 100)) continue;
      const o = { id, kind: e.kind, x: Math.round(x * 2) / 2, z: Math.round(z * 2) / 2 };
      if (e.kind === 'tank') { if (!TANKS[e.model]) continue; o.model = e.model; o.rot = ((Math.round(num(e.rot)) || 0) % 4 + 4) % 4; const op = e.opts || {}; o.opts = { lsl: op.lsl ? 1 : 0, lsh: op.lsh ? 1 : 0, lt: op.lt ? 1 : 0 }; }
      else if (e.kind === 'pump') {
        if (!PUMPS[e.model]) continue; o.model = e.model; o.rot = ((Math.round(num(e.rot)) || 0) % 4 + 4) % 4;
        const st = e.set || {}; o.set = {}; if (PUMPS[e.model].fam === 'aodd') { const a = num(st.air); o.set.air = a >= 1 && a <= 7 ? Math.round(a * 2) / 2 : PUMPS[e.model].air; }
      } else if (e.kind === 'hx') {
        if (!HX[e.model]) continue; o.model = e.model; o.rot = ((Math.round(num(e.rot)) || 0) % 4 + 4) % 4;
        const tv = num((e.set || {}).tv); o.set = { tv: tv >= 0 && tv <= 1 ? Math.round(tv * 20) / 20 : TV_DEF };
      }
      tags.add(id); kinds[id] = e.kind; out.eq.push(o);
    }
    const runIds = new Set();
    for (const r of (Array.isArray(s.runs) ? s.runs : []).slice(0, MAX.runs)) {
      if (!r || typeof r !== 'object') continue;
      const id = String(r.id || ''); if (!/^L-\d{3}$/.test(id) || tags.has(id)) continue;
      const o = { id, a: normEnd(r.a, kinds), b: normEnd(r.b, kinds), size: SIZE_IDS.includes(String(r.size)) ? String(r.size) : '1.5', h: r.h === 'high' ? 'high' : 'low',
        pick: Number.isInteger(r.pick) && r.pick >= 0 && r.pick < 8 ? r.pick : -1, parts: [] };
      if (r.ins) o.ins = 1; // insulated (Part 3c): left out when bare, so older saves keep their keys
      for (const q of (Array.isArray(r.parts) ? r.parts : []).slice(0, MAX.parts)) {
        if (!q || typeof q !== 'object') continue;
        const d = partOf(q.kind), pid = String(q.id || ''), sv = num(q.s);
        if (!d || tags.has(pid) || !new RegExp('^' + d.tag + '-\\d{3}$').test(pid) || !(sv >= 0 && sv < 500)) continue;
        const p = { id: pid, kind: q.kind, s: r3(sv) };
        if (d.hand || d.kind === 'control' || q.kind === 'control') { const op = num(q.open); p.open = op >= 0 && op <= 1 ? Math.round(op * 20) / 20 : 1; }
        if (d.relief) { const v = num(q.set); p.set = v >= 0.3 && v <= 10 ? Math.round(v * 10) / 10 : 3; }
        if (q.kind === 'ps') { const v = num(q.set); p.set = v >= 0.1 && v <= 10 ? Math.round(v * 10) / 10 : 0.5; }
        if (d.check || d.relief) p.dir = q.dir === -1 ? -1 : 1;
        tags.add(pid); o.parts.push(p);
      }
      o.parts.sort((p, q) => p.s - q.s);
      tags.add(id); runIds.add(id); out.runs.push(o);
    }
    // tees must sit on another run that exists, and must not hang off each other in a circle
    for (const r of out.runs) for (const k of ['a', 'b']) if (r[k] && r[k].run && (!runIds.has(r[k].run) || r[k].run === r.id)) r[k] = null;
    const host = r => ['a', 'b'].map(k => r[k] && r[k].run).filter(Boolean);
    const byId = {}; out.runs.forEach(r => { byId[r.id] = r; });
    for (const r of out.runs) {
      // a circle: following the hosts leads back to this run (two tees on one host is fine: that is a loop of pipe)
      const seen = new Set(); let q = host(r).slice(), bad = false;
      while (q.length) { const h = q.pop(); if (h === r.id) { bad = true; break; } if (seen.has(h)) continue; seen.add(h); q.push(...host(byId[h])); }
      if (bad) for (const k of ['a', 'b']) if (r[k] && r[k].run) r[k] = null;
    }
    return out;
  }
  const keyOf = s => JSON.stringify(normSys(s));
  // the next free tag for a prefix (HV-101, HV-102...)
  function nextTag(sys, prefix) {
    const used = new Set(); (sys.eq || []).forEach(e => used.add(e.id)); (sys.runs || []).forEach(r => { used.add(r.id); r.parts.forEach(p => used.add(p.id)); });
    for (let n = 101; n < 1000; n++) if (!used.has(prefix + '-' + n)) return prefix + '-' + n;
    return null;
  }

  // ---------- Where things are (world metres; y is height) ----------
  // Turn a local (x, z) by rot quarter turns: rot 1 points the local +x along world +z (south on the plan)
  const turn = (rot, x, z) => rot === 1 ? [-z, x] : rot === 2 ? [-x, -z] : rot === 3 ? [z, -x] : [x, z];
  const PUMP_BOX = [-0.6, 0.6, -0.26, 0.26];       // the pump's base plate (local)
  const HOA_AT = [0.66, 0.95, 0.3];                // its local Hand-Off-Auto station (x, y, z)
  // A heat exchanger's frame (local): the fixed plate with all four connections at -x, the pack and the pressure plate
  // toward +x. The drink goes in at the top and out at the bottom (z -0.1); the ice water the other way (z +0.1), up and
  // down a drop from the ice-water header, with its control valve's positioner in reach. Each bottom connection comes out
  // on a 30 cm spool, so the pipe that rises from it clears the top one. The box takes in the spools.
  const HX_BOX = d => [-d.L / 2 - 0.48, d.L / 2 + 0.12, -0.26, 0.26];
  const HX_WATER = { y0: 0.30, y1: 0.95, z: 0.1, top: 3.2, x0: 0.42, x1: 0.12 }; // x0, x1: out from the pack, bottom and top
  const tvAt = d => [-d.L / 2 - HX_WATER.x0, 1.35, HX_WATER.z];
  function portsLocal(e) {
    if (e.kind === 'tank') { const T = TANKS[e.model]; return { out: [T.d / 2 + 0.14, 0.45, 0], in: [0, 0.45 + T.h + 0.18, 0] }; }
    if (e.kind === 'pump') return { suction: [-0.6, 0.32, 0], discharge: [-0.3, 0.62, 0] };
    if (e.kind === 'hx') { const d = HX[e.model]; return { in: [-d.L / 2 - HX_WATER.x1, HX_WATER.y1, -HX_WATER.z], out: [-d.L / 2 - HX_WATER.x0, HX_WATER.y0, -HX_WATER.z] }; }
    return { in: [0, 0.35, 0] };
  }
  function footprint(e) {
    if (e.kind === 'tank') { const r = TANKS[e.model].d / 2 + 0.08; return [e.x - r, e.x + r, e.z - r, e.z + r]; }
    const box = e.kind === 'pump' ? PUMP_BOX : e.kind === 'hx' ? HX_BOX(HX[e.model]) : null;
    if (box) { const [ax, az] = turn(e.rot, box[0], box[2]), [bx, bz] = turn(e.rot, box[1], box[3]); return [e.x + Math.min(ax, bx), e.x + Math.max(ax, bx), e.z + Math.min(az, bz), e.z + Math.max(az, bz)]; }
    return [e.x - 0.3, e.x + 0.3, e.z - 0.3, e.z + 0.3];
  }
  const local = (e, l) => { const [x, z] = turn(e.rot || 0, l[0], l[2]); return [e.x + x, l[1], e.z + z]; };

  // Your line around the piping: the filler's product inlet, the machines and conveyors (from the built layout)
  function ctxOf(f, layout) {
    const F = FAC(); if (!F || !f) return null;
    const L = layout || f.layout; if (!L) return null;
    const v = F.validate(f, L); if (!v.plan) return null;
    // (Part 6d) the machine that fills: the filler, or the filler-capper monoblock (its fill valve sits further in)
    const i = v.cat.findIndex(c => c.type === 'filler' || c.type === 'fillcap'); if (i < 0) return null;
    const ft = v.cat[i].type, BT = P.BOTTLE || (root.PLCF && root.PLCF.BOTTLE);
    const q = L.m[i], b = f.installed && f.installed[ft], hx = b && b.head && Number.isFinite(b.head.x) ? b.head.x : ft === 'fillcap' && BT ? BT.FC.F : 2.5;
    const [x, z] = F.toW(q, hx, FILL.back);
    const sizes = !f.size || f.size === 'both' ? [1000, 500] : [f.size === '500' ? 500 : 1000];
    // (Part 4b) an inline filler fills 2 or 4 bottles at once off one inlet manifold: the water test opens them all
    const valves = b && P.MK && ft === 'filler' ? P.MK.headOf(b).n || 1 : 1;
    return { f, v, L, filler: { x, z, y: FILL.inY, q, hx, i, name: v.cat[i].name }, sizes, valves, rate: f.rate || 480, key: [r3(x), r3(z), sizes.join()].concat(valves > 1 ? ['v' + valves] : []).join(',') };
  }
  function portAt(sys, ctx, end) {
    if (!end || end.run) return null;
    if (end.eq === 'filler') return ctx && ctx.filler ? [ctx.filler.x, ctx.filler.y, ctx.filler.z] : null;
    const e = sys.eq.find(o => o.id === end.eq); if (!e) return null;
    const l = portsLocal(e)[end.port]; return l ? local(e, l) : null;
  }

  // The ways a run can go on the plan from A to B (x, z): straight, an L either way, a Z with its jog half way
  function routes2(A, B) {
    const out = [], seen = new Set(), eq = (p, q) => Math.abs(p[0] - q[0]) < 1e-6 && Math.abs(p[1] - q[1]) < 1e-6;
    const add = pts => { const p2 = pts.filter((p, i) => i === 0 || !eq(p, pts[i - 1])); const k = p2.map(p => p.map(r3).join(',')).join(' '); if (!seen.has(k)) { seen.add(k); out.push(p2); } };
    if (Math.abs(A[0] - B[0]) < 1e-6 || Math.abs(A[1] - B[1]) < 1e-6) add([A, B]);
    else {
      add([A, [B[0], A[1]], B]); add([A, [A[0], B[1]], B]);
      const xm = Math.round(A[0] + B[0]) / 2, zm = Math.round(A[1] + B[1]) / 2;
      add([A, [xm, A[1]], [xm, B[1]], B]); add([A, [A[0], zm], [B[0], zm], B]);
    }
    return out;
  }
  const segLen = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  function pathLen(pts) { let s = 0; for (let i = 1; i < pts.length; i++) s += segLen(pts[i - 1], pts[i]); return s; }
  function pointAt(pts, s) {
    let acc = 0;
    for (let i = 1; i < pts.length; i++) {
      const L = segLen(pts[i - 1], pts[i]);
      if (acc + L >= s - 1e-9 || i === pts.length - 1) { const t = L ? clamp((s - acc) / L, 0, 1) : 0, a = pts[i - 1], b = pts[i]; return { p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t], seg: i - 1, dir: L ? [(b[0] - a[0]) / L, (b[1] - a[1]) / L, (b[2] - a[2]) / L] : [1, 0, 0] }; }
      acc += L;
    }
    return { p: pts[0].slice(), seg: 0, dir: [1, 0, 0] };
  }
  // the corners along a path: s of each bend
  function bendsOf(pts) { const out = []; let acc = 0; for (let i = 1; i < pts.length - 1; i++) { acc += segLen(pts[i - 1], pts[i]); out.push(acc); } return out; }
  const segRect = (a, b, w) => [Math.min(a[0], b[0]) - w, Math.max(a[0], b[0]) + w, Math.min(a[2], b[2]) - w, Math.max(a[2], b[2]) + w];
  const overlap = (a, b) => a[0] < b[1] && b[0] < a[1] && a[2] < b[3] && b[2] < a[3];

  // Everything in the way on the floor, as rectangles with what each one is
  function floorThings(ctx) {
    const F = FAC(), o = [];
    if (!F) return o;
    F.obstacles().forEach(r => o.push({ r, what: 'the hall\'s fixtures' }));
    const H = F.HALL, m = H.msb, c = H.comp;
    o.push({ r: [m.x0, m.x1, H.z0, H.z0 + m.d + F.MSB.space], what: 'the switchboard\'s keep-clear space' });
    o.push({ r: [c.x0, c.x1, c.z0, c.z1], what: 'the compressor room', high: true });
    if (ctx && ctx.v) {
      const { v, L } = ctx;
      L.m.forEach((q, i) => { if (q) F.MACH.blocks.forEach(b => o.push({ r: F.rectW(q, b), what: 'the ' + v.cat[i].name, m: i })); });
      v.links.forEach((k, i) => { if (k) F.segs(k.pts).forEach(([a, b]) => o.push({ r: F.segRect(a, b, F.MACH.belt), what: 'the conveyor after the ' + v.cat[i].name })); });
      o.push({ r: F.DESK_BLOCK, what: 'the control desk' });
    }
    // Part 3c: the floor sump's pit once it is in the floor (its hatch, risers and valves)
    const SU = P.SUMP, sp = SU && ctx && ctx.f ? SU.installed(ctx.f) : null;
    if (sp && sp.pit) o.push({ r: SU.pitRect(sp), what: 'the sump pit SP-301' });
    return o;
  }

  // ---------- Geometry of a system: ports, every run's path, parts, blocks ----------
  function geom(sys, ctx) {
    const F = FAC(), runs = {}, order = [], byId = {}, ports = {};
    sys.runs.forEach(r => { byId[r.id] = r; });
    for (const e of sys.eq) for (const [k, l] of Object.entries(portsLocal(e))) ports[e.id + '.' + k] = local(e, l);
    if (ctx && ctx.filler) ports['filler.in'] = [ctx.filler.x, ctx.filler.y, ctx.filler.z];
    // hosts before the runs teed onto them
    const visit = (r, depth) => { if (!r || order.includes(r) || depth > 30) return; for (const k of ['a', 'b']) if (r[k] && r[k].run) visit(byId[r[k].run], depth + 1); order.push(r); };
    sys.runs.forEach(r => visit(r, 0));
    const things = floorThings(ctx), eqRects = sys.eq.map(e => ({ r: footprint(e), what: e.id, eq: e.id }));
    const endPos = end => {
      if (!end) return null;
      if (end.run) { const h = runs[end.run]; if (!h) return null; return pointAt(h.pts, clamp(end.s, 0, h.len)).p; }
      return end.eq === 'filler' ? ports['filler.in'] || null : ports[end.eq + '.' + end.port] || null;
    };
    for (const r of order) {
      const A = endPos(r.a), B = endPos(r.b), y = Y[r.h];
      if (!A || !B) { runs[r.id] = { r, A, B, pts: A && B ? [A, B] : [], len: 0, opts: [], pick: 0, parts: [], open: true }; continue; }
      const opts = routes2([A[0], A[2]], [B[0], B[2]]).map(p2 => {
        const pts = [A.slice()]; const push = p => { const l = pts[pts.length - 1]; if (segLen(l, p) > 1e-6) pts.push(p); };
        push([A[0], y, A[2]]); for (const q of p2) push([q[0], y, q[1]]); push(B.slice());
        return pts;
      });
      // pick: yours, or the first that runs clear (a low run must miss the machines, conveyors and equipment)
      const ends = [r.a, r.b].map(e => e && e.eq).filter(Boolean);
      const clearOf = pts => r.h === 'high' ? !hitsHigh(pts, things) : !hitsLow(pts, y, things, eqRects, ends, ctx);
      let pick = r.pick >= 0 && r.pick < opts.length ? r.pick : opts.findIndex(clearOf);
      if (pick < 0) pick = 0;
      const pts = opts[pick] || [A, B], len = pathLen(pts);
      const parts = r.parts.map(p => { const s = clamp(p.s, 0, len), at = pointAt(pts, s); return Object.assign({}, p, { s, pos: at.p, vec: at.dir, def: partOf(p.kind) }); });
      runs[r.id] = { r, A, B, pts, len, opts, pick, of: opts.length, auto: !(r.pick >= 0 && r.pick < opts.length), parts, bends: bendsOf(pts), y };
    }
    // walking blocks: equipment, low runs along the floor, and a riser where a tee drops into an aisle
    const blocks = [];
    sys.eq.forEach(e => { if (e.kind !== 'drain') blocks.push(footprint(e)); });
    for (const id in runs) {
      const g = runs[id]; if (!g.pts.length) continue;
      for (let i = 1; i < g.pts.length; i++) { const a = g.pts[i - 1], b = g.pts[i]; if (Math.max(a[1], b[1]) < 2.1 && Math.abs(a[1] - b[1]) < 1e-6) blocks.push(segRect(a, b, 0.09)); }
    }
    return { runs, order, ports, blocks, things, eqRects };
  }
  // A low run runs into a machine, a conveyor, a wall or other equipment (its own ends' equipment may sit on it)
  function hitsLow(pts, y, things, eqRects, ends, ctx) {
    const F = FAC(), H = F ? F.HALL : null, last = pts.length - 1;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i]; if (Math.abs(a[1] - y) > 1e-6 || Math.abs(b[1] - y) > 1e-6) continue;
      const rr = segRect(a, b, 0.08);
      if (H && (rr[0] < H.x0 || rr[1] > H.x1 || rr[2] < H.z0 || rr[3] > H.z1)) return 'the hall wall';
      for (const t of things) {
        if (!overlap(rr, t.r)) continue;
        // the last stretch into the filler's product inlet may pass its own machine's back
        if (t.m !== undefined && ctx && t.m === ctx.filler.i && (i === last || i === 1)) continue;
        return t.what;
      }
      for (const t of eqRects) if (!ends.includes(t.eq) && overlap(rr, t.r)) return t.what;
    }
    return null;
  }
  function hitsHigh(pts, things) {
    const F = FAC(), H = F ? F.HALL : null;
    for (let i = 1; i < pts.length; i++) {
      const rr = segRect(pts[i - 1], pts[i], 0.05);
      if (H && (rr[0] < H.x0 || rr[1] > H.x1 || rr[2] < H.z0 || rr[3] > H.z1)) return 'the hall wall';
      for (const t of things) if (t.high && overlap(rr, t.r)) return t.what;
    }
    return null;
  }

  // ---------- The flow network ----------
  // Nodes: equipment ports, the parts along each run (a valve is two nodes and a link between them; an instrument taps
  // one node), tee points. Fixed heads: a tank outlet (its height + the level), free outlets (a tank's top inlet, a
  // floor drain, an open pipe end, the air under the open fill valve). Links: pipe stretches, valves, pumps, the fill valve.
  function network(sys, g, ctx) {
    const nodes = [], links = [], at = {}, partNode = {}, tankOut = {}, teeAt = {};
    const node = (key, p, extra) => { const n = Object.assign({ i: nodes.length, key, el: p[1], x: p[0], z: p[2] }, extra || {}); nodes.push(n); if (key) at[key] = n.i; return n.i; };
    for (const e of sys.eq) {
      const pl = portsLocal(e);
      for (const k of Object.keys(pl)) {
        const p = local(e, pl[k]);
        if (e.kind === 'tank' && k === 'out') { const i = node(e.id + '.out', p, { fixed: true, tank: e.id }); tankOut[e.id] = i; }
        else if ((e.kind === 'tank' && k === 'in') || e.kind === 'drain') node(e.id + '.' + k, p, { fixed: true, free: true });
        else node(e.id + '.' + k, p);
      }
      if (e.kind === 'pump') links.push({ type: 'pump', id: e.id, a: at[e.id + '.suction'], b: at[e.id + '.discharge'], eq: e, def: PUMPS[e.model], D: SIZES['1.5'].id, A: area(SIZES['1.5'].id) });
      // a heat exchanger's drink side: a loss that goes with the square of the flow (its dp bar at 1 L/s)
      if (e.kind === 'hx') { const d = HX[e.model]; links.push({ type: 'hx', id: e.id, a: at[e.id + '.in'], b: at[e.id + '.out'], eq: e, def: d, R: d.dp * BAR / 1e-6, D: SIZES['1.5'].id, A: area(SIZES['1.5'].id) }); }
    }
    if (ctx && ctx.filler) {
      const f = ctx.filler, inI = node('filler.in', [f.x, f.y, f.z]), atm = node('filler.atm', [f.x, FILL.y, f.z], { fixed: true, free: true });
      const D = SIZES['1'].id, A = area(D), R = BAR * Math.pow(3600 / FILL.kv, 2) + FILL.K / (2 * G * A * A);
      links.push({ type: 'fill', id: 'FILL', a: inI, b: atm, R, D, A });
    }
    // tees: where each branch joins its host
    for (const r of sys.runs) for (const k of ['a', 'b']) if (r[k] && r[k].run) (teeAt[r[k].run] = teeAt[r[k].run] || []).push({ s: r[k].s, key: r.id + '.' + k });
    for (const r of g.order) {
      const G0 = g.runs[r.id]; if (!G0 || !G0.pts.length) continue;
      const D = SIZES[r.size].id, A = area(D);
      const endNode = (end, which) => {
        if (!end) return node(r.id + '.' + which + '.open', which === 'a' ? G0.A || [0, 0, 0] : G0.B || [0, 0, 0], { fixed: true, free: true, open: r.id });
        if (end.run) return at[r.id + '.' + which];
        return at[(end.eq === 'filler' ? 'filler' : end.eq) + '.' + end.port];
      };
      const ev = [];
      for (const p of G0.parts) ev.push({ s: p.s, part: p });
      for (const t of teeAt[r.id] || []) ev.push({ s: clamp(t.s, 0, G0.len), tee: t.key });
      ev.sort((u, v) => u.s - v.s);
      let cur = endNode(r.a, 'a'), s0 = 0, first = true;
      const pipeTo = (to, s1, last) => {
        const L = Math.max(0, s1 - s0); let K = G0.bends.filter(b => b > s0 - 1e-9 && b < s1 + 1e-9).length * K_BEND;
        if (first && r.a && r.a.eq && tankOut[r.a.eq] !== undefined && r.a.port === 'out') K += K_IN;
        if (first && r.a && r.a.run) K += K_TEE;
        if (last && r.b && r.b.eq && (nodes[to].free || nodes[to].fixed)) K += K_OUT;
        if (last && r.b && r.b.run) K += K_TEE;
        links.push({ type: 'pipe', id: r.id + '@' + r3(s0), run: r.id, a: cur, b: to, L: Math.max(L, 0.01), D, A, K,
          Rl: 128 * NU * Math.max(L, 0.01) / (G * Math.PI * Math.pow(D, 4)), s0, s1 });
        first = false; s0 = s1; cur = to;
      };
      for (const e of ev) {
        const p = e.part ? pointAt(G0.pts, e.s).p : pointAt(G0.pts, e.s).p;
        if (e.tee) { const n = node(e.tee, p, { tee: true }); pipeTo(n, e.s, false); continue; }
        const d = e.part.def;
        if (d.cat === 'instr') { const n = node(e.part.id, p, { tap: e.part.id }); partNode[e.part.id] = { at: n, run: r.id }; pipeTo(n, e.s, false); continue; }
        const nIn = node(e.part.id + '.in', p); pipeTo(nIn, e.s, false);
        const nOut = node(e.part.id + '.out', p);
        const rev = (d.check || d.relief) && e.part.dir === -1;
        links.push({ type: d.check ? 'check' : d.relief ? 'relief' : 'valve', id: e.part.id, a: rev ? nOut : nIn, b: rev ? nIn : nOut, part: e.part, def: d, D, A, run: r.id });
        partNode[e.part.id] = { at: nIn, out: nOut, run: r.id };
        cur = nOut;
      }
      pipeTo(endNode(r.b, 'b'), G0.len, true);
    }
    return { nodes, links, at, partNode, tankOut };
  }

  // ---------- The solver (global gradient method, as in EPANET) ----------
  // Every link has a head loss h(Q) = H_a - H_b. Each round: p = 1 / h'(Q), y = p h(Q); solve the node heads from
  // continuity (a weighted Laplacian), then Q = Q - y + p (H_a - H_b). Check valves, relief valves and pumps that can't
  // make the head switch open or shut between rounds.
  function sj(Re, D) { const t = Math.log10(EPS / (3.7 * D) + 5.74 / Math.pow(Re, 0.9)); return 0.25 / (t * t); }
  const charOf = (ch, th) => ch === 'eq' ? Math.pow(30, th - 1) : ch === 'lin' ? th : ch === 'bfly' ? Math.pow(th, 1.5) : 1 - (1 - th) * (1 - th);
  // a valve's opening (0 shut .. 1 wide open) as it stands: hand valves from their handle (st.open overrides), automated
  // ones held open on their manual override (the control valve at its hand-set position)
  function openOf(l, st) {
    const p = l.part, d = l.def;
    if (st && st.open && st.open[l.id] !== undefined) return st.open[l.id];
    if (d.hand || p.kind === 'control') return p.open === undefined ? 1 : p.open;
    return 1;
  }
  function gauss(A, F, n) {
    for (let c = 0; c < n; c++) {
      let piv = c, best = Math.abs(A[c * n + c]);
      for (let r = c + 1; r < n; r++) { const v = Math.abs(A[r * n + c]); if (v > best) { best = v; piv = r; } }
      if (best < 1e-300) continue;
      if (piv !== c) { for (let k = c; k < n; k++) { const t = A[c * n + k]; A[c * n + k] = A[piv * n + k]; A[piv * n + k] = t; } const t = F[c]; F[c] = F[piv]; F[piv] = t; }
      const d = A[c * n + c];
      for (let r = c + 1; r < n; r++) { const f = A[r * n + c] / d; if (!f) continue; for (let k = c; k < n; k++) A[r * n + k] -= f * A[c * n + k]; F[r] -= f * F[c]; }
    }
    const x = new Float64Array(n);
    for (let r = n - 1; r >= 0; r--) { let s = F[r]; for (let k = r + 1; k < n; k++) s -= A[r * n + k] * x[k]; const d = A[r * n + r]; x[r] = Math.abs(d) > 1e-300 ? s / d : 0; }
    return x;
  }
  // st: { w: { pumpId: speed 0..1 }, air: { pumpId: bar }, fill: bool, open: { valveId: 0..1 }, level: { tankId: m }, Q, H, status }
  function solve(net, st) {
    st = st || {};
    const { nodes, links } = net, N = nodes.length, M = links.length;
    const H = new Float64Array(N), fixed = new Uint8Array(N), idx = new Int32Array(N).fill(-1);
    let n = 0;
    for (const nd of nodes) {
      if (nd.tank !== undefined) { fixed[nd.i] = 1; H[nd.i] = nd.el + Math.max(0, (st.level && st.level[nd.tank]) || 0); }
      else if (nd.fixed) { fixed[nd.i] = 1; H[nd.i] = nd.el; }
      else { idx[nd.i] = n++; H[nd.i] = st.H && Number.isFinite(st.H[nd.i]) ? st.H[nd.i] : nd.el + 2; }
    }
    const Q = new Float64Array(M), p = new Float64Array(M), y = new Float64Array(M);
    const status = links.map((l, k) => (st.status && st.status[k]) || 'open');
    for (let k = 0; k < M; k++) Q[k] = st.Q && Number.isFinite(st.Q[k]) ? st.Q[k] : 1e-4;
    const speed = l => (st.w && st.w[l.id] !== undefined ? st.w[l.id] : 0);
    const airOf = l => (st.air && st.air[l.id] !== undefined ? st.air[l.id] : (l.eq && l.eq.set && l.eq.set.air) || l.def.air || 6);
    const shut = k => { p[k] = CLOSED; y[k] = Q[k]; };
    const quad = (k, R) => { const q = Math.abs(Q[k]), h = R * Q[k] * q, dh = Math.max(2 * R * q, 1); p[k] = 1 / dh; y[k] = p[k] * h; };
    function coef(k) {
      const l = links[k];
      if (l.type === 'pipe') {
        const q = Math.abs(Q[k]), Re = q * l.D / (l.A * NU), Rk = l.K / (2 * G * l.A * l.A);
        let h, dh;
        if (Re < 1e-6 || 64 / Re >= sj(Re, l.D)) { h = l.Rl * Q[k] + Rk * Q[k] * q; dh = l.Rl + 2 * Rk * q; }
        else { const Rf = sj(Re, l.D) * l.L / (l.D * 2 * G * l.A * l.A); h = (Rf + Rk) * Q[k] * q; dh = 2 * (Rf + Rk) * q; }
        dh = Math.max(dh, l.Rl + 1); p[k] = 1 / dh; y[k] = p[k] * h; return;
      }
      if (l.type === 'fill') { const nv = +st.fill || 0; if (!nv) shut(k); else quad(k, l.R / (nv * nv)); return; } // n fill valves open side by side (Part 4b)
      if (l.type === 'hx') { quad(k, l.R); return; }
      if (l.type === 'valve') { const th = openOf(l, st); if (th <= 0.001) shut(k); else quad(k, l.def.K / Math.pow(charOf(l.def.ch, th), 2) / (2 * G * l.A * l.A)); return; }
      if (l.type === 'check') { if (status[k] === 'closed') shut(k); else quad(k, l.def.K / (2 * G * l.A * l.A)); return; }
      if (l.type === 'relief') { if (status[k] === 'closed') shut(k); else { const c = 2.5e-4, hs = l.part.set * BAR; p[k] = c; y[k] = c * hs + Q[k]; } return; }
      if (l.type === 'pump') {
        const d = l.def, w = speed(l);
        if (d.fam === 'cf') {
          if (w <= 0.01) { quad(k, 20 / (2 * G * l.A * l.A)); return; } // a stopped centrifugal pump: just a passage
          if (status[k] === 'closed') { shut(k); return; }
          const qh = 3600 * Q[k], gain = w * w * d.H0 - d.a * w * qh - d.b * qh * Math.abs(qh), dh = Math.max(3600 * (d.a * w + 2 * d.b * Math.abs(qh)), 10);
          p[k] = 1 / dh; y[k] = p[k] * -gain; return;
        }
        if (d.fam === 'pd') { const Qd = w * d.q / 3600, s = d.slip * (d.q / 3600) / (10 * BAR); p[k] = s; y[k] = Q[k] - Qd; return; }
        // AODD: Q = Qm (1 - dH / Ha); it stalls (no flow either way) when the head it must make reaches its air pressure
        if (w <= 0.01 || status[k] === 'closed') { shut(k); return; }
        const air = airOf(l), Ha = air * BAR, Qm = d.q7 / 3600 * (air / 6.9) * w;
        p[k] = Qm / Ha; y[k] = Q[k] - Qm; return;
      }
      shut(k);
    }
    function statusPass() {
      let ch = false;
      links.forEach((l, k) => {
        const dH = H[l.a] - H[l.b];
        if (l.type === 'check') { if (status[k] === 'open' && Q[k] < -1e-7) { status[k] = 'closed'; ch = true; } else if (status[k] === 'closed' && dH > 0.02) { status[k] = 'open'; ch = true; } }
        else if (l.type === 'relief') { const hs = l.part.set * BAR; if (status[k] === 'open' && Q[k] < 0) { status[k] = 'closed'; ch = true; } else if (status[k] === 'closed' && dH > hs) { status[k] = 'open'; ch = true; } }
        else if (l.type === 'pump' && l.def.fam === 'cf' && speed(l) > 0.01) { const sh = speed(l) * speed(l) * l.def.H0; if (status[k] === 'open' && Q[k] < -1e-7) { status[k] = 'closed'; ch = true; } else if (status[k] === 'closed' && -dH < sh) { status[k] = 'open'; ch = true; } }
        else if (l.type === 'pump' && l.def.fam === 'aodd' && speed(l) > 0.01) { const Ha = airOf(l) * BAR; if (status[k] === 'open' && Q[k] < 0) { status[k] = 'closed'; ch = true; } else if (status[k] === 'closed' && -dH < Ha) { status[k] = 'open'; ch = true; } }
      });
      return ch;
    }
    const Am = new Float64Array(n * n), Fv = new Float64Array(n);
    let it = 0, ok = false;
    for (it = 0; it < 80; it++) {
      for (let k = 0; k < M; k++) coef(k);
      Am.fill(0); Fv.fill(0);
      for (let k = 0; k < M; k++) {
        const l = links[k], i = idx[l.a], j = idx[l.b], pk = p[k], r = Q[k] - y[k];
        if (i >= 0) { Am[i * n + i] += pk; Fv[i] -= r; if (j >= 0) Am[i * n + j] -= pk; else Fv[i] += pk * H[l.b]; }
        if (j >= 0) { Am[j * n + j] += pk; Fv[j] += r; if (i >= 0) Am[j * n + i] -= pk; else Fv[j] += pk * H[l.a]; }
      }
      for (const nd of nodes) { const u = idx[nd.i]; if (u >= 0) { Am[u * n + u] += 1e-12; Fv[u] += 1e-12 * nd.el; } } // a node cut off by shut valves keeps its height
      const x = gauss(Am, Fv, n);
      for (const nd of nodes) if (idx[nd.i] >= 0) H[nd.i] = x[idx[nd.i]];
      let dq = 0, sq = 0;
      for (let k = 0; k < M; k++) { const l = links[k], qn = Q[k] - y[k] + p[k] * (H[l.a] - H[l.b]); dq += Math.abs(qn - Q[k]); sq += Math.abs(qn); Q[k] = qn; }
      const ch = it >= 1 && it < 60 ? statusPass() : false;
      if (!ch && dq <= 1e-9 + 1e-6 * sq) { ok = true; break; }
    }
    return { H, Q, status, ok, it };
  }

  // Pumps with their speed, suction head and cavitation: solve, and where a pump would pull the suction below the
  // vapour pressure (NPSH available < required) turn its effective speed down until it doesn't: a starved or
  // cavitating pump makes less flow, and with its suction shut, none.
  function npshReq(d, Q) { if (d.fam !== 'cf') return d.npsh; const q = Math.abs(Q) * 3600; return d.npsh * (0.6 + 0.4 * Math.pow(q / d.qbep, 2)); }
  function hydraulics(net, st, rounds) {
    st.cav = st.cav || {};
    let sol = null;
    for (let r = 0; r < (rounds || 40); r++) {
      st.w = {};
      for (const l of net.links) if (l.type === 'pump') st.w[l.id] = (st.run && st.run[l.id] ? 1 : 0) * (st.cav[l.id] === undefined ? 1 : st.cav[l.id]);
      sol = solve(net, st); st.Q = sol.Q; st.H = sol.H; st.status = sol.status;
      let adj = false;
      net.links.forEach((l, k) => {
        if (l.type !== 'pump' || !(st.run && st.run[l.id])) return;
        const s = net.nodes[l.a], a = sol.H[l.a] - s.el + PATM - PVAP, need = npshReq(l.def, sol.Q[k]), c = st.cav[l.id] === undefined ? 1 : st.cav[l.id];
        if (l.def.wet) { if (c > 0) { st.cav[l.id] = 0; adj = true; } return; } // a submersible pump on a dry floor: no water reaches it
        if (a < need - 0.05 && c > 0.0005) { st.cav[l.id] = c * (a < 0 ? 0.5 : 0.8); adj = true; }
        else if (a > need + 0.6 && c < 1) { st.cav[l.id] = Math.min(1, c * 1.25 + 0.02); adj = true; }
      });
      if (!adj) break;
    }
    return sol;
  }
  // gauge pressure at a node, bar
  const pAt = (net, H, i) => (H[i] - net.nodes[i].el) / BAR;

  // ---------- The drink's temperature (Part 3c) ----------
  // Ice water through the control valve, m3/h: the 2 bar between the supply and the return is shared by the valve (Kv at
  // its position, equal percentage) and the plates' water side.
  function iceFlow(d, tv) {
    if (!d || !(tv > 0.001)) return 0;
    const kv = HEAT.kv * Math.pow(HEAT.range, Math.min(1, tv) - 1), rw = d.dpw / (3.6 * 3.6);
    return Math.sqrt((HEAT.sup - HEAT.ret) / (1 / (kv * kv) + rw));
  }
  // The ice-water side's pressure in the plates: the return plus the plates' own loss (the valve upstream takes the rest)
  const waterP = (d, tv) => HEAT.ret + d.dpw * Math.pow(iceFlow(d, tv) / 3.6, 2);
  // Settled: what the exchanger does with a mean drink flow qL (L/s) and its valve at tv. Counterflow effectiveness-NTU.
  // ice: the ice water's supply temperature (HEAT.ice unless the loop test warms it)
  function hxSteady(d, qL, tv, tIn, ice) {
    tIn = tIn === undefined ? HEAT.tank : tIn; ice = ice === undefined ? HEAT.ice : ice;
    const qw = iceFlow(d, tv) / 3.6, Cp = Math.max(0, qL) * HEAT.cpP, Cw = qw * HEAT.cpW;
    if (Cw < 1e-9) return { out: tIn, wOut: ice, kw: 0, qw: 0, e: 0 };       // no ice water: no cooling
    if (Cp < 1e-9) return { out: ice, wOut: ice, kw: 0, qw, e: 1 };      // drink standing in the plates goes to the ice water
    const Cmin = Math.min(Cp, Cw), Cr = Cmin / Math.max(Cp, Cw), N = d.UA / Cmin, x = Math.exp(-N * (1 - Cr));
    const e = Math.abs(1 - Cr) < 1e-6 ? N / (1 + N) : (1 - x) / (1 - Cr * x), kw = e * Cmin * (tIn - ice);
    return { out: tIn - kw / Cp, wOut: ice + kw / Cw, kw, qw, e };
  }
  const tvOf = (e, st) => (st && st.tv && st.tv[e.id] !== undefined ? st.tv[e.id] : e.set && e.set.tv !== undefined ? e.set.tv : TV_DEF);
  // how fast a pipe full of drink warms toward the hall (s): bigger tube holds more drink for its skin; insulation slows it
  function tauOf(sys, l) { const r = sys.runs.find(x => x.id === l.run); return HEAT.tauBare * (l.D / SIZES['1.5'].id) * (r && r.ins ? HEAT.insul : 1); }
  // The exchanger the filler's drink comes through, and the pipe between them: its volume (m3), its warming time constant,
  // and how far along it (0..1 of the volume) each node sits. null when there is no filler; l null with no exchanger.
  function heatPath(sys, net) {
    const fin = net.at['filler.in']; if (fin === undefined) return null;
    // walk the pipes from node `from` without going through `skip` (a link test) until `goal` (a node test) is met
    const walk = (from, skip, goal) => {
      const prev = new Map([[from, -1]]), q = [from];
      while (q.length) {
        const i = q.shift(); if (goal(i)) return { prev, end: i };
        net.links.forEach((m, k) => { if (skip(m)) return; const j = m.a === i ? m.b : m.b === i ? m.a : -1; if (j >= 0 && !prev.has(j)) { prev.set(j, k); q.push(j); } });
      }
      return null;
    };
    for (const l of net.links) {
      if (l.type !== 'hx') continue;
      for (const from of [l.b, l.a]) { // piped either way round, the drink still goes through
        // the drink has to come into the other side from a tank (an exchanger teed off on a dead end cools nothing)
        const back = from === l.b ? l.a : l.b;
        if (!walk(back, m => m === l || m.type === 'fill', i => net.nodes[i].tank !== undefined)) continue;
        const w = walk(from, m => m.type === 'hx' || m.type === 'fill', i => i === fin);
        if (!w) continue;
        const prev = w.prev;
        const chain = []; for (let i = fin; i !== from;) { const k = prev.get(i), m = net.links[k]; chain.unshift({ k, i }); i = m.a === i ? m.b : m.a; }
        let V = 0, gain = 0; const at = { [from]: 0 }, runs = new Set();
        for (const c of chain) { const m = net.links[c.k]; if (m.type === 'pipe') { const v = m.A * m.L; V += v; gain += v / tauOf(sys, m); runs.add(m.run); } at[c.i] = V; }
        const frac = {}; for (const i in at) frac[i] = V > 0 ? at[i] / V : 0;
        return { l, k: net.links.indexOf(l), V, tau: gain > 0 ? V / gain : Infinity, frac, runs: [...runs] };
      }
    }
    return { l: null, k: -1, V: 0, tau: Infinity, frac: {}, runs: [] };
  }
  // The temperatures as they change: the exchanger's mean flow and outlet, and the drink at the filler. Starts settled as
  // if the line had been running with a mean flow qMean (L/s).
  function heatState(path, tv, qMean) {
    const th = { q: qMean || 0, tHx: HEAT.tank, tF: HEAT.tank, kw: 0, qw: 0, wOut: HEAT.ice };
    if (path && path.l) { const s = hxSteady(path.l.def, th.q, tv); th.tHx = th.tF = s.out; th.kw = s.kw; th.qw = s.qw; th.wOut = s.wOut; }
    return th;
  }
  // One step of dt seconds; qFill and qHx: the drink flowing now (L/s) into the filler and through the exchanger
  function heatStep(th, path, tv, dt, qFill, qHx) {
    if (!path || !path.l) { th.tF = th.tHx = HEAT.tank; return th; }
    th.q += (Math.abs(qHx) - th.q) * Math.min(1, dt / HEAT.mean);
    const s = hxSteady(path.l.def, th.q, tv, undefined, th.ice); th.kw = s.kw; th.qw = s.qw; th.wOut = s.wOut;
    // the drink standing in the plates: ice water flowing chills it (HEAT.lag); with the ice water shut only fresh drink
    // pushing through moves it (its flow over the plates' hold-up); with neither it stays where it is
    const rate = s.qw > 1e-6 ? 1 / HEAT.lag : Math.min(1 / HEAT.flush, Math.abs(qHx) / path.l.def.hold);
    th.tHx += (s.out - th.tHx) * Math.min(1, dt * rate);
    // what goes into the pipe: the exchanger's drink, mixed with any that went round it straight from the tank
    const share = qFill > 1e-6 ? Math.min(1, Math.abs(qHx) / qFill) : 1, tIn = HEAT.tank + (th.tHx - HEAT.tank) * share;
    const Vl = path.V * 1000, a = Vl > 1e-6 ? Math.max(0, qFill) / Vl : 0, b = 1 / path.tau;
    if (Vl <= 1e-6) th.tF = tIn;
    else { const k = a + b, tInf = k > 0 ? (a * tIn + b * HEAT.room) / k : th.tF; th.tF = tInf + (th.tF - tInf) * Math.exp(-k * dt); }
    return th;
  }
  // the drink's temperature at a node: before the exchanger the tank's, along the pipe after it blending to the filler's
  const tempAt = (path, th, i) => path && path.l && path.frac[i] !== undefined ? th.tHx + (th.tF - th.tHx) * path.frac[i] : HEAT.tank;
  // What warm drink does at the filler: the share of the flow that foams over the neck while the valve is open, and the
  // share of the fill that gushes out after it shuts (above about 12.8 °C a bottle leaves outside its 3% tolerance)
  const foamShare = T => Math.max(0, Math.min(0.4, (T - HEAT.cold) * 0.035));
  const gushShare = T => Math.max(0, Math.min(0.07, (T - 9) * 0.008));

  // ---------- The checks (live in the planner) ----------
  function checks(sys, ctx) {
    sys = normSys(sys) || { v: 1, eq: [], runs: [] };
    const F = FAC(), g = geom(sys, ctx), net = network(sys, g, ctx), out = [], bad = { eq: {}, run: {}, part: {} };
    const tanks = sys.eq.filter(e => e.kind === 'tank'), pumps = sys.eq.filter(e => e.kind === 'pump');
    const add = (id, ok, yes, no) => out.push({ id, ok: !!ok, text: ok ? yes : no });
    // 1. the pieces
    add('pieces', tanks.length && pumps.length, 'A product tank and a pump are on the floor', !tanks.length && !pumps.length ? 'Put a product tank and a pump on the floor' : !tanks.length ? 'Put a product tank on the floor' : 'Put a pump on the floor');
    // 2. every pipe joined at both ends, one pipe on each port
    const loose = [], double = [], use = {};
    for (const r of sys.runs) {
      if (!r.a || !r.b) { loose.push(r.id); bad.run[r.id] = 'loose'; }
      for (const k of ['a', 'b']) { const e = r[k]; if (e && e.eq) { const key = e.eq + '.' + e.port; (use[key] = use[key] || []).push(r.id); } }
      if (r.a && r.b && r.a.eq && r.b.eq && r.a.eq === r.b.eq && r.a.port === r.b.port) { loose.push(r.id); bad.run[r.id] = 'loose'; }
    }
    for (const k in use) if (use[k].length > 1) { double.push(k.replace('.', ' ') + ' (' + list(use[k]) + ')'); use[k].forEach(id => { bad.run[id] = 'double'; }); }
    add('ends', !loose.length && !double.length, sys.runs.length ? 'Every pipe is joined at both ends, one pipe to a port' : 'No pipes yet',
      loose.length ? 'Not joined at both ends: ' + list(loose) : 'Two pipes on one port (use a tee): ' + list(double));
    // 3. tank to pump to filler, through the pipes
    const conn = connection(sys, net);
    add('path', conn.ok, `The drink can get from ${conn.tank} through ${conn.pump} to the filler`, conn.why);
    // 4. clear of the machines, conveyors, walls and each other
    const hits = [];
    const H = F ? F.HALL : null;
    sys.eq.forEach((e, i) => {
      const r = footprint(e);
      if (H && (r[0] < H.x0 || r[1] > H.x1 || r[2] < H.z0 || r[3] > H.z1)) { hits.push(e.id + ' is through the hall wall'); bad.eq[e.id] = 'hit'; }
      for (const t of g.things) if (overlap(r, t.r)) { hits.push(`${e.id} is on ${t.what}`); bad.eq[e.id] = 'hit'; break; }
      sys.eq.forEach((o, j) => { if (j > i && overlap(r, footprint(o))) { hits.push(`${e.id} and ${o.id} overlap`); bad.eq[e.id] = bad.eq[o.id] = 'hit'; } });
    });
    for (const id in g.runs) {
      const gr = g.runs[id]; if (!gr.pts.length) continue;
      const ends = [gr.r.a, gr.r.b].map(e => e && e.eq).filter(Boolean);
      const w = gr.r.h === 'high' ? hitsHigh(gr.pts, g.things) : hitsLow(gr.pts, gr.y, g.things, g.eqRects, ends, ctx);
      if (w) { hits.push(`${id} runs into ${w}`); bad.run[id] = 'hit'; }
      // parts need room: 15 cm apart, and not past the ends
      gr.parts.forEach((p, k) => { if (k && p.s - gr.parts[k - 1].s < 0.15) { hits.push(`${gr.parts[k - 1].id} and ${p.id} are too close together on ${id}`); bad.part[p.id] = 'hit'; } });
    }
    add('clear', !hits.length, 'Tanks, pumps and low pipes are clear of the machines, conveyors and walls', 'In the way: ' + list(hits.slice(0, 4)) + (hits.length > 4 ? ` and ${hits.length - 4} more` : ''));
    // 5. you can walk up to the machines, the pumps' switches and every hand valve; hand valves at 2 m or lower
    const far = [];
    if (F && ctx && ctx.v) {
      const W = F.walkMap(F.blocksFor(ctx.L.m, ctx.v.links, ctx.v.cat, true).concat(g.blocks));
      ctx.L.m.forEach((q, i) => {
        if (!q) return; const miss = [];
        for (const [, x, yy, z, size, what] of F.MACH.uses.concat(ctx.v.cat[i].refill ? [['refill', ...ctx.v.cat[i].refill]] : [])) { const [wx, wz] = F.toW(q, x, z); if (W.reach(wx, yy, wz, size) > F.WALK.reach - F.WALK.margin) miss.push(what); }
        if (miss.length) far.push(`the ${ctx.v.cat[i].name}'s ${list(miss)}`);
      });
      for (const e of pumps) { const p = local(e, HOA_AT); if (W.reach(p[0], p[1], p[2], 0.2) > F.WALK.reach - F.WALK.margin) { far.push(`${e.id}'s Hand-Off-Auto switch`); bad.eq[e.id] = bad.eq[e.id] || 'far'; } }
      for (const e of sys.eq) if (e.kind === 'hx') { const p = local(e, tvAt(HX[e.model])); if (W.reach(p[0], p[1], p[2], 0.2) > F.WALK.reach - F.WALK.margin) { far.push(`TV-${e.id.slice(2)}, ${e.id}'s ice-water valve`); bad.eq[e.id] = bad.eq[e.id] || 'far'; } }
      for (const id in g.runs) for (const p of g.runs[id].parts) if (p.def.hand) {
        if (p.pos[1] > HAND_MAX) { far.push(`${p.id} (${fm(p.pos[1])} up: put hand valves at 2 m or lower)`); bad.part[p.id] = 'far'; }
        else if (W.reach(p.pos[0], p.pos[1], p.pos[2], 0.2) > F.WALK.reach - F.WALK.margin) { far.push(p.id); bad.part[p.id] = 'far'; }
      }
    }
    add('reach', !far.length, 'You can walk up to the machines, the pump switches and every hand valve', 'You can\'t reach ' + list(far.slice(0, 4)) + (far.length > 4 ? ` and ${far.length - 4} more` : ''));
    // 6. sanitary: everything the drink touches
    const dirty = [];
    for (const e of pumps) if (!PUMPS[e.model].san) { dirty.push(`${e.id} (${PUMP_KINDS[PUMPS[e.model].kind].toLowerCase()} pump)`); bad.eq[e.id] = bad.eq[e.id] || 'san'; }
    for (const e of sys.eq) if (e.kind === 'hx' && !HX[e.model].san) { dirty.push(`${e.id} (brazed heat exchanger: it can't be opened to clean)`); bad.eq[e.id] = bad.eq[e.id] || 'san'; }
    for (const id in g.runs) for (const p of g.runs[id].parts) if (!p.def.san) { dirty.push(`${p.id} (${p.def.name.replace(/ \(.*\)$/, '').toLowerCase()})`); bad.part[p.id] = bad.part[p.id] || 'san'; }
    add('san', !dirty.length, 'Everything the drink touches is sanitary', 'Not sanitary, the drink would spoil in it: ' + list(dirty.slice(0, 4)) + (dirty.length > 4 ? ` and ${dirty.length - 4} more` : ''));
    // 7. a hand valve each side of every pump, so it can be locked out and opened up
    const iso = [];
    for (const e of pumps) for (const side of ['suction', 'discharge']) { const w = isolated(net, e, side); if (w) { iso.push(`${e.id}'s ${side} (${w})`); bad.eq[e.id] = bad.eq[e.id] || 'iso'; } }
    add('iso', pumps.length && !iso.length, 'Each pump can be locked out: a hand valve on each side', pumps.length ? 'You can\'t lock out ' + list(iso) + ': it needs a hand valve between it and the liquid' : 'Each pump needs a hand valve on each side');
    // 8. a gauge on each pump's discharge, and something that stops it running dry
    const noGauge = [], noDry = [];
    for (const e of pumps) {
      const dn = sideParts(sys, net, e, 'discharge');
      if (!dn.some(p => partOf(p.kind).reads === 'p')) noGauge.push(e.id);
      const sp = sideParts(sys, net, e, 'suction'), feeds = tanksFeeding(sys, net, e);
      if (!(dn.some(p => p.kind === 'ps' || partOf(p.kind).reads === 'q') || feeds.some(t => t.opts && t.opts.lsl) || sp.some(p => partOf(p.kind).reads === 'q'))) noDry.push(e.id);
    }
    add('gauge', pumps.length && !noGauge.length, 'Every pump has a pressure gauge or transmitter on its discharge', 'Add a pressure gauge or transmitter after ' + (list(noGauge) || 'the pump') + ': without it you can\'t check the pump against its curve');
    add('dry', pumps.length && !noDry.length, 'Every pump is protected from running dry (a low-level switch, flow switch or pressure switch)', 'Nothing stops ' + (list(noDry) || 'the pump') + ' running dry: add a low-level switch in the tank, a flow switch or a low-pressure switch');
    // 9. the suction runs low: a high point traps air and the pump loses its prime
    const high = [];
    for (const e of pumps) for (const rid of sideRuns(sys, net, e, 'suction')) { const gr = g.runs[rid]; if (gr && gr.r.h === 'high') { high.push(rid); bad.run[rid] = bad.run[rid] || 'high'; } }
    add('suction', !high.length, 'Suction pipes run low and short, with no high point', 'Air collects at the high point of ' + list(high) + ' and the pump loses its prime: run suction pipes low');
    // 10. (Part 3c) the drink is cooled on its way to the filler, and a temperature transmitter after the exchanger shows it
    const hp = heatPath(sys, net), hxs = sys.eq.filter(e => e.kind === 'hx');
    const cooled = !!(hp && hp.l && conn.ok);
    add('cool', cooled, `${cooled ? hp.l.id : 'A heat exchanger'} cools the drink on its way to the filler`,
      hxs.length ? `${list(hxs.map(e => e.id))} ${hxs.length > 1 ? 'aren\'t' : 'isn\'t'} on the drink's way to the filler: pipe it in between the pump and the filler`
        : `The drink comes from the syrup room at ${HEAT.tank} °C, and the filler can only keep the fizz in drink at ${HEAT.cold} °C or colder: put a plate heat exchanger between the pump and the filler`);
    if (hxs.length) hxs.forEach(e => { if (!cooled || (hp.l && hp.l.id !== e.id)) bad.eq[e.id] = bad.eq[e.id] || 'cool'; });
    if (cooled) {
      const tts = []; sys.runs.forEach(r => r.parts.forEach(p => { if (p.kind === 'tt') tts.push(p.id); }));
      const after = tts.filter(id => { const pn = net.partNode[id]; return pn && hp.frac[pn.at] !== undefined; });
      add('temp', after.length, `${after[0]} after ${hp.l.id} shows the drink's temperature on its way to the filler`,
        `Add a temperature transmitter after ${hp.l.id}${tts.length ? ` (${list(tts)} ${tts.length > 1 ? 'are' : 'is'} before it, where the drink is still warm)` : ''}: without it nobody can see what goes to the filler, and UCP-1's loop TIC-1xx has nothing to work from`);
    }
    return { checks: out, ok: out.every(c => c.ok), ready: out.filter(c => ['pieces', 'ends', 'path'].includes(c.id)).every(c => c.ok), bad, g, net, sys, conn, hp };
  }
  // Walk the network from a pump port without going through the pump: every link and node on that side
  function sideWalk(net, e, side, stopAt) {
    const start = net.at[e.id + '.' + side], seen = new Set([start]), q = [start], linksSeen = [];
    while (q.length) {
      const i = q.pop();
      net.links.forEach((l, k) => {
        if (l.type === 'pump' && l.id === e.id) return;
        const j = l.a === i ? l.b : l.b === i ? l.a : -1; if (j < 0) return;
        if (!linksSeen.includes(k)) linksSeen.push(k);
        if (stopAt && stopAt(l)) return;
        if (!seen.has(j)) { seen.add(j); q.push(j); }
      });
    }
    return { nodes: seen, links: linksSeen };
  }
  function sideParts(sys, net, e, side) {
    const w = sideWalk(net, e, side, l => l.type === 'pump' || l.type === 'fill'), ids = new Set();
    for (const k of w.links) { const l = net.links[k]; if (l.part) ids.add(l.part.id); }
    for (const i of w.nodes) { const nd = net.nodes[i]; if (nd.tap) ids.add(nd.tap); }
    const all = []; sys.runs.forEach(r => r.parts.forEach(p => { if (ids.has(p.id)) all.push(p); }));
    return all;
  }
  function sideRuns(sys, net, e, side) {
    const w = sideWalk(net, e, side, l => l.type === 'pump' || l.type === 'fill'), ids = new Set();
    for (const k of w.links) { const l = net.links[k]; if (l.run) ids.add(l.run); }
    return [...ids];
  }
  function tanksFeeding(sys, net, e) {
    const w = sideWalk(net, e, 'suction', l => l.type === 'pump');
    return sys.eq.filter(t => t.kind === 'tank' && w.nodes.has(net.at[t.id + '.out']));
  }
  // Is a pump port cut off from the liquid (tank outlets, the filler's line, other pumps) by a hand valve? null if so,
  // or what is still open to it
  function isolated(net, e, side) {
    const w = sideWalk(net, e, side, l => (l.type === 'valve' && l.def.hand) || (l.type === 'pump'));
    for (const i of w.nodes) { const nd = net.nodes[i]; if (nd.tank !== undefined) return 'open to ' + nd.tank; if (nd.key === 'filler.in') return 'open to the filler'; }
    for (const k of w.links) { const l = net.links[k]; if (l.type === 'pump' && l.id !== e.id) return 'open to ' + l.id; }
    return null;
  }
  // Tank -> pump -> filler, along pipes (valves open or shut)
  function connection(sys, net) {
    const fin = net.at['filler.in'];
    if (fin === undefined) return { ok: false, why: 'Your line has no filler to pipe to' };
    const pumps = sys.eq.filter(e => e.kind === 'pump');
    const reach = (from, block) => { const seen = new Set([from]), q = [from]; while (q.length) { const i = q.pop(); for (const l of net.links) { if (block(l)) continue; const j = l.a === i ? l.b : l.b === i ? l.a : -1; if (j >= 0 && !seen.has(j)) { seen.add(j); q.push(j); } } } return seen; };
    const fromFiller = reach(fin, l => l.type === 'pump' || l.type === 'fill');
    const pump = pumps.find(e => fromFiller.has(net.at[e.id + '.discharge']));
    if (!pump) return { ok: false, why: pumps.some(e => fromFiller.has(net.at[e.id + '.suction'])) ? 'The filler is piped to a pump\'s suction: pipe the pump\'s discharge to the filler' : 'Pipe a pump\'s discharge to the filler\'s product inlet' };
    const fromSuction = reach(net.at[pump.id + '.suction'], l => l.type === 'pump' || l.type === 'fill');
    const tank = sys.eq.find(e => e.kind === 'tank' && fromSuction.has(net.at[e.id + '.out']));
    if (!tank) return { ok: false, why: `Pipe ${pump.id}'s suction to the product tank's outlet` };
    return { ok: true, tank: tank.id, pump: pump.id };
  }

  // ---------- The commissioning water test ----------
  // The pump runs and the fill valve opens and shuts as it does on the line (a fill, then 1.2 s for the next bottle),
  // then the fill valve stays shut for 5 s (dead head). Every pressure, flow and suction head is recorded.
  const INDEX_S = 1.2;
  function commission(sysIn, ctx) {
    const sys = normSys(sysIn) || { v: 1, eq: [], runs: [] }, C = checks(sys, ctx), lines = [], notes = [];
    const res = { pass: false, lines, notes, checks: C.checks, key: keyOf(sys) + '|' + (ctx ? ctx.key : ''), sz: ctx ? ctx.sizes.join() : '', at: Date.now(), trace: [], points: [] };
    if (!C.ready || !ctx) { lines.push({ pass: false, text: 'The test needs a tank, a pump and the filler piped together first.' }); return res; }
    const { net } = C, pumps = net.links.filter(l => l.type === 'pump');
    const st = { run: {}, level: {}, fill: false, cav: {} };
    for (const l of pumps) st.run[l.id] = true;
    for (const e of sys.eq) if (e.kind === 'tank') st.level[e.id] = TANKS[e.model].h * 0.8;
    const fin = net.at['filler.in'], fillK = net.links.findIndex(l => l.type === 'fill');
    const target = Math.max(...ctx.sizes), nv = ctx.valves || 1;
    let t = 0, pMax = -1e9, pMaxAt = '', minNPSH = Infinity, minCav = 1, relT = 0, openT = 0, fillP = [], fills = [], qFill = [];
    const record = (sol, dt) => {
      const pf = pAt(net, sol.H, fin);
      if (st.fill) { openT += dt; fillP.push(pf); qFill.push(sol.Q[fillK]); }
      // the highest pressure anywhere, and on what
      net.nodes.forEach(nd => { if (nd.fixed) return; const p = (sol.H[nd.i] - nd.el) / BAR; if (p > pMax) { pMax = p; pMaxAt = nd.key; } });
      net.links.forEach((l, k) => {
        if (l.type === 'relief' && sol.status[k] === 'open' && sol.Q[k] > 1e-6) relT += dt;
        if (l.type === 'pump') { const a = sol.H[l.a] - net.nodes[l.a].el + PATM - PVAP; minNPSH = Math.min(minNPSH, a); if (st.cav[l.id] !== undefined) minCav = Math.min(minCav, st.cav[l.id]); }
      });
      res.trace.push({ t: r3(t), p: Math.round(pf * 100) / 100, q: Math.round(sol.Q[fillK] * 1e5) / 100, open: st.fill });
    };
    // fills: open until the bottle has its target, then shut for the index
    const dt = 0.05; let sol = hydraulics(net, st);
    for (let n = 0; n < 6 && t < 40; n++) {
      st.fill = nv; let g = 0, ft = 0; // g: what each bottle under a valve has
      while (g < target && ft < 8) { sol = hydraulics(net, st, 8); g += Math.max(0, sol.Q[fillK]) / nv * RHO * 1000 * dt; ft += dt; t += dt; record(sol, dt); }
      fills.push({ s: ft, g });
      st.fill = false;
      for (let k = 0; k < INDEX_S / dt; k++) { sol = hydraulics(net, st, 8); t += dt; record(sol, dt); }
    }
    const closed = hydraulics(net, st, 60); record(closed, 0);
    st.fill = nv; const opened = hydraulics(net, st, 60); st.fill = false;
    // operating points for the pump chart
    pumps.forEach(l => { const k = net.links.indexOf(l); const hd = (s2) => s2.H[l.b] - s2.H[l.a]; res.points.push({ id: l.id, open: { q: opened.Q[k] * 3600, h: hd(opened) }, shut: { q: closed.Q[k] * 3600, h: hd(closed) } }); });
    // ---- the lines ----
    for (const c of C.checks) lines.push({ pass: c.ok, text: c.text, check: c.id });
    const pAvg = fillP.length ? fillP.reduce((s, v) => s + v, 0) / fillP.length : 0, qAvg = qFill.length ? qFill.reduce((s, v) => s + v, 0) / qFill.length : 0;
    const pLo = fillP.length ? Math.min(...fillP) : 0, pHi = fillP.length ? Math.max(...fillP) : 0;
    const why = noFlowWhy(sys, net, opened, st);
    // flow reaches the filler
    const fv = nv > 1 ? `the ${nv} fill valves` : 'the fill valve';
    lines.push(qAvg > 0.05e-3 ? { pass: true, text: `Drink reaches ${fv}: ${flowText(qAvg)} while ${nv > 1 ? 'they are' : 'it is'} open` } : { pass: false, text: `Hardly any drink reaches ${fv}` + (why ? ': ' + why : '') });
    // the pressure while filling
    const fr = `${FILL.lo.toFixed(1)} to ${FILL.hi.toFixed(1)} bar`;
    lines.push(pLo >= FILL.lo - 0.02 && pHi <= FILL.hi + 0.02 ? { pass: true, text: `${fbar(Math.max(0, pAvg))} at ${fv} while filling (the filler wants ${fr})` }
      : pLo < FILL.lo - 0.02 ? { pass: false, text: `Only ${fbar(Math.max(0, pLo))} at ${fv} while filling: the filler wants ${fr}, so every fill is slow${nv > 1 ? `. ${nv} valves open together draw ${nv} times the flow of one: the pump and pipe have to carry it` : ''}` }
        : { pass: false, text: `${fbar(pHi)} at ${fv} while filling: above ${FILL.hi} bar the drink sprays out of the bottle and foams` });
    // nothing over its rating (the filler's inlet, the pump casing, the pipe and every part)
    const over = overRated(sys, net, closed, opened);
    lines.push(!over.length ? { pass: true, text: `Nothing goes over its rated pressure: the most is ${fbar(Math.max(0, pMax))}, with the fill valve shut` } : { pass: false, text: over[0] });
    // the suction: a starved pump moves nothing; a cavitating one loses pressure (or flow) and wears its impeller away
    const starved = pumps.find(l => { const k = net.links.indexOf(l); return l.def.wet || (st.cav[l.id] !== undefined && st.cav[l.id] < 0.97 && Math.abs(opened.Q[k]) < 2e-5); });
    const pd = pumps.some(l => l.def.fam !== 'cf'), lost = Math.round((pd ? 1 - minCav : 1 - minCav * minCav) * 100);
    lines.push(starved ? { pass: false, text: starved.def.wet ? `${starved.id} can't run here. ${suctionWhy(sys, net, st)}` : `${starved.id} is starved: nothing gets into it, so it moves no drink. ${suctionWhy(sys, net, st) || 'Check the suction side.'}` }
      : minCav < 0.9 ? { pass: false, text: `The pump cavitates (it rattles like gravel in the casing): the suction can't feed it, so it loses ${lost}% of its ${pd ? 'flow' : 'pressure'}. ${suctionWhy(sys, net, st) || ''}`.trim() }
        : { pass: true, text: `No cavitation: at least ${fm(minNPSH)} of suction head, the pump needs ${fm(maxNPSHr(net, st))}` });
    const fs = fills.length ? fills.reduce((s, f) => s + f.s, 0) / fills.length : 0;
    // ---- (Part 3c) the drink's temperature: 5 minutes of fills at the job's pace, a 10 minute stop, 2 minutes again ----
    const heatNotes = [], hp = C.hp, hxL = hp && hp.l, cooled = C.checks.some(c => c.id === 'cool' && c.ok);
    if (hxL && cooled) {
      const e = hxL.eq, d = hxL.def, tv = tvOf(e), tvTag = 'TV-' + e.id.slice(2), qF = Math.max(0, opened.Q[fillK]) * 1000, qX = Math.abs(opened.Q[hp.k]) * 1000;
      const cycle = Math.max(nv * 900 / (ctx.rate || 480), (fs || 1) + 1.0), fsR = fs || 1, mean = qX * fsR / cycle;
      const th = heatState(hp, tv, mean), trace = [], at = [], dtH = 0.1;
      let tt = 0, nextFill = 0;
      const run = (until, filling) => {
        for (; tt < until - 1e-9; tt += dtH) {
          let open = false;
          if (filling) { if (tt >= nextFill) { at.push({ t: tt, T: th.tF }); nextFill += cycle; } open = tt < nextFill - cycle + fsR; }
          heatStep(th, hp, tv, dtH, open ? qF : 0, open ? qX : 0);
          if (Math.round(tt * 10) % 20 === 0) trace.push({ t: Math.round(tt), f: Math.round(th.tF * 100) / 100, x: Math.round(th.tHx * 100) / 100, open: filling });
        }
      };
      run(300, true); const kwRun = th.kw, qwRun = th.qw, wOut = th.wOut; run(900, false); nextFill = 900; run(1020, true);
      const steady = at.filter(a => a.t >= 120 && a.t < 300), tRun = steady.length ? steady.reduce((s, a) => s + a.T, 0) / steady.length : th.tF;
      const first = at.filter(a => a.t >= 900).slice(0, 10), tAfter = first.length ? Math.max(...first.map(a => a.T)) : tRun;
      const open1 = hxSteady(d, mean, 1).out, share = qF > 1e-6 ? qX / qF : 1;
      const why = tv <= 0.001 ? `${tvTag} is shut, so no ice water goes through ${e.id}`
        : share < 0.9 ? `${Math.round((1 - share) * 100)}% of the drink goes round ${e.id} instead of through it`
          : open1 <= HEAT.cold - 0.1 && tv < 0.999 ? `open ${tvTag} further: at ${Math.round(tv * 100)}% too little ice water goes through to take the heat away (wide open would give ${fC(open1)})`
            : `${e.id} is too small for this flow: even with ${tvTag} wide open the drink only gets down to ${fC(open1)}. A pack with more plates gets closer to the ice water`;
      lines.push(tRun <= HEAT.cold + 0.05 ? { pass: true, text: `While the line runs the drink reaches the filler at ${fC(tRun)} (${HEAT.cold} °C or colder keeps the fizz in the bottle)` }
        : { pass: false, text: `The drink reaches the filler at ${fC(tRun)} while the line runs: above ${HEAT.cold} °C it foams out of the bottles. ${why.replace(/^./, c => c.toUpperCase())}` });
      // the sanitary rule: drink side above the ice-water side while filling
      const pD = Math.min(pAt(net, opened.H, hxL.a), pAt(net, opened.H, hxL.b)), pW = waterP(d, tv);
      lines.push(pD >= pW + HEAT.margin ? { pass: true, text: `The drink stays above the ice water in ${e.id} (${fbar(pD)} against ${fbar(pW)} while filling): a pinhole in a plate leaks drink into the water, never water into the drink` }
        : { pass: false, text: `The drink in ${e.id} is ${pD < 0 ? `under a vacuum (${fbar(pD)})` : `at only ${fbar(pD)}`} while filling, not above the ice water's ${fbar(pW)}: a pinhole in a plate would leak ice water into the drink. Put the exchanger on the pump's discharge, ahead of anything that throttles` });
      if (tv > 0.001) heatNotes.push(`${tvTag} at ${Math.round(tv * 100)}% passes ${flowText(qwRun / 1000)} of ${fC(HEAT.ice).replace('.0 ', ' ')} ice water; it goes back at ${fC(wOut)}, and ${e.id} takes ${Math.round(kwRun)} kW out of the drink while the line runs`);
      const bare = hp.runs.filter(id => { const r = sys.runs.find(x => x.id === id); return r && !r.ins; });
      if (tRun <= HEAT.cold + 0.05) heatNotes.push(`After a 10-minute stop the first bottles get drink at ${fC(tAfter)}: it warms while it stands in ${list(hp.runs) || 'the pipe'}${bare.length ? `. ${list(bare)} ${bare.length > 1 ? 'are' : 'is'} bare: cold tube sweats and drips, and insulating it keeps the drink cold` : ', but the insulation slows that down'}`);
      const sizes = ctx.sizes || [1000];
      if (tv <= 0.001 || kwRun < 0.5) { /* nothing more to say until the ice water flows */ }
      else if (sizes.length > 1) {
        const tOf = m => { const fsz = m / 1000 / Math.max(1e-6, qF / nv), cy = Math.max(nv * 900 / (ctx.rate || 480), fsz + 1.0); return hxSteady(d, qX * fsz / cy, tv).out; };
        heatNotes.push(`With ${tvTag} where it is, 500 mL bottles get ${fC(tOf(500))} drink and 1 L bottles ${fC(tOf(1000))}: a valve set by hand can't follow the load (UCP-1's loop TIC-1xx moves it to hold the temperature)`);
      } else heatNotes.push(`At half the pace (a slow start-up) the drink would come out at ${fC(hxSteady(d, mean / 2, tv).out)}: a valve set by hand can't follow the load (UCP-1's loop TIC-1xx moves it to hold the temperature)`);
      res.heat = { id: e.id, trace, tRun, tAfter, mean, tv, kw: kwRun, cold: HEAT.cold, stop: [300, 900] };
      res.tRun = tRun; res.tAfter = tAfter;
    }
    // ---- notes ----
    if (fs) notes.push(`A ${target === 1000 ? '1 L' : '500 mL'} fill takes ${fs.toFixed(2)} s here (the maker's temporary supply took ${(target / 1000).toFixed(2)} s)`);
    const vel = velocities(sys, net, opened);
    if (vel.length) notes.push('Speed of the drink while filling: ' + vel.map(v => `${v.id} ${v.v.toFixed(2)} m/s${v.warn ? ' (' + v.warn + ')' : ''}`).join(', '));
    pumps.forEach(l => {
      const d = l.def, k = net.links.indexOf(l);
      if (d.fam === 'cf') { const q = Math.abs(opened.Q[k]) * 3600; notes.push(`${l.id} runs at ${q.toFixed(1)} m³/h while filling, ${Math.round(q / d.qbep * 100)}% of its best-efficiency flow (${d.qbep} m³/h)`); }
      if (d.fam === 'pd' || d.fam === 'aodd') { const fr2 = t ? relT / t : 0; if (relT > 0) notes.push(`The relief valve is open ${Math.round(fr2 * 100)}% of the time${fr2 > 0.5 ? ': it\'s meant to protect, not to control. Product going round and round through it warms up' : ''}`); }
      if (d.fam === 'aodd') notes.push(`${l.id}'s air regulator is at ${(l.eq.set && l.eq.set.air) || d.air} bar, so it can never push above that`);
    });
    if (ctx.f && ctx.f.rate > 480 && qAvg && nv === 1) notes.push(`A filler with 2 or 4 fill valves (for ${ctx.f.rate} a shift) draws 2 or 4 times this flow: size the pipe and pump with room to grow`);
    if (nv > 1 && qAvg) notes.push(`${nv} fill valves open together: each gets ${flowText(qAvg / nv)}`);
    notes.push(...heatNotes);
    const b = bom(sys, C.g); notes.push(`Parts and pipe: ${money(b.total)}`);
    res.pass = lines.every(l => l.pass);
    res.pAvg = pAvg; res.qAvg = qAvg; res.fillS = fs; res.pMax = pMax; res.minNPSH = minNPSH;
    return res;
  }
  function maxNPSHr(net, st) { let m = 0; net.links.forEach((l, k) => { if (l.type === 'pump') m = Math.max(m, npshReq(l.def, st.Q ? st.Q[k] : 0)); }); return m; }
  function velocities(sys, net, sol) {
    const out = [], seen = {};
    net.links.forEach((l, k) => { if (l.type !== 'pipe') return; const v = Math.abs(sol.Q[k]) / l.A; if (!seen[l.run] || v > seen[l.run]) seen[l.run] = v; });
    for (const id in seen) {
      const v = seen[id]; if (v < 0.005) continue;
      const suct = sys.eq.some(e => e.kind === 'pump' && sideRuns(sys, net, e, 'suction').includes(id));
      out.push({ id, v, warn: suct && v > 1.5 ? 'fast for a suction pipe: keep under 1.5 m/s' : v > 3 ? 'too fast: noise, wear and water hammer' : '' });
    }
    return out;
  }
  // Why no drink gets through: a shut valve, a check valve in backwards, a stalled or stopped pump
  function noFlowWhy(sys, net, sol, st) {
    const why = [];
    net.links.forEach((l, k) => {
      if (l.type === 'valve' && openOf(l, st) <= 0.001) why.push(`${l.id} is shut`);
      if (l.type === 'check' && l.part.dir === -1) why.push(`${l.id} is in backwards (its arrow points the wrong way)`);
      if (l.type === 'pump' && l.def.wet) why.push(`${l.id} is a submersible pump standing on a dry floor: it has to sit under water`);
      if (l.type === 'pump' && l.def.fam === 'pd' && l.def.q < 0.5) why.push(`${l.id} makes only ${Math.round(l.def.q * 1000)} L/h; the filler takes about 3,600 L/h while it fills`);
      if (l.type === 'pump' && l.def.fam === 'aodd' && sol.status[k] === 'closed') why.push(`${l.id} stalls: its air pressure is too low to push the drink`);
    });
    return list(why.slice(0, 2));
  }
  function suctionWhy(sys, net, st) {
    for (const e of sys.eq.filter(o => o.kind === 'pump')) {
      if (PUMPS[e.model].wet) return `A submersible pump has to sit under water (in a well or a sump): ${e.id} is on a dry floor, where its motor burns out.`;
      const w = sideWalk(net, e, 'suction', l => l.type === 'pump' || l.type === 'fill');
      for (const k of w.links) {
        const l = net.links[k];
        if (l.type === 'valve' && openOf(l, st) <= 0.001) return `${l.id} on the suction is shut.`;
        if (l.type === 'valve' && openOf(l, st) < 0.6) return `${l.id} on the suction is only part open: never throttle a pump's suction.`;
        if (l.type === 'check' && l.part.dir === -1) return `${l.id} on the suction is in backwards.`;
        if (l.type === 'valve' && l.def.K >= 10) return `${l.id} chokes the suction.`;
      }
      const pts = sideRuns(sys, net, e, 'suction');
      const small = sys.runs.filter(r => pts.includes(r.id) && SIZES[r.size].id < 0.034);
      if (small.length) return `The suction pipe ${small[0].id} is too small: keep suction pipes as big as the pump's inlet (2 in).`;
    }
    return '';
  }
  // Pressures over what the parts are rated for, worst first: with the fill valve shut, and open
  function overRated(sys, net, ...sols) {
    const out = [];
    const ratingAt = i => {
      const nd = net.nodes[i]; let r = 10, what = 'the pipe';
      if (nd.key === 'filler.in') return { r: FILL.max, what: 'the filler\'s product inlet' };
      for (const l of net.links) {
        if (l.a !== i && l.b !== i) continue;
        if (l.type === 'pump' && l.def.rated < r) { r = l.def.rated; what = l.id + '\'s casing'; }
        if (l.def && l.def.rated && l.type !== 'pump' && l.def.rated < r) { r = l.def.rated; what = l.id; }
      }
      if (nd.tap) { const d = TAPS[sys.runs.flatMap(rr => rr.parts).find(p => p.id === nd.tap).kind]; if (d && d.rated < r) { r = d.rated; what = nd.tap; } }
      return { r, what };
    };
    for (const sol of sols) for (const nd of net.nodes) {
      if (nd.fixed) continue;
      const p = (sol.H[nd.i] - nd.el) / BAR, R = ratingAt(nd.i);
      const back = sys.runs.flatMap(r => r.parts).filter(q => q.kind === 'relief' && q.dir === -1).map(q => q.id);
      const hint = hasPD(sys) && !hasRelief(sys) ? ': a positive displacement pump keeps pushing against the shut fill valve until something bursts. Fit a relief valve back to the tank'
        : hasPD(sys) && back.length ? `: ${list(back)} is in backwards, so it never opens` : hasAODD(sys) ? ': turn the diaphragm pump\'s air regulator down' : '';
      if (p > R.r + 0.05) out.push({ p, text: `${fbar(p)} reaches ${R.what}, rated ${R.r} bar${hint}` });
    }
    out.sort((a, b) => b.p - a.p);
    return out.map(o => o.text);
  }
  const hasPD = sys => sys.eq.some(e => e.kind === 'pump' && PUMPS[e.model].fam === 'pd');
  const hasAODD = sys => sys.eq.some(e => e.kind === 'pump' && PUMPS[e.model].fam === 'aodd');
  const hasRelief = sys => sys.runs.some(r => r.parts.some(p => p.kind === 'relief'));

  // ---------- Parts list and prices ----------
  function bom(sys, g) {
    const rows = [];
    for (const e of sys.eq) {
      if (e.kind === 'tank') { rows.push({ tag: e.id, name: TANKS[e.model].name, price: TANKS[e.model].price }); for (const k in TANK_OPTS) if (e.opts && e.opts[k]) rows.push({ tag: TANK_OPTS[k].tag + '-' + e.id.slice(2), name: TANK_OPTS[k].name, price: TANK_OPTS[k].price }); }
      else if (e.kind === 'pump') rows.push({ tag: e.id, name: PUMPS[e.model].name + ' (' + PUMPS[e.model].spec + ')', price: PUMPS[e.model].price });
      else if (e.kind === 'hx') { rows.push({ tag: e.id, name: HX[e.model].name + ' (' + HX[e.model].spec + ')', price: HX[e.model].price }); rows.push({ tag: 'TV-' + e.id.slice(2), name: 'Ice-water hook-up: control valve with positioner, two isolation valves, the drop from the header', price: 4600 }); }
      else rows.push({ tag: e.id, name: DRAIN.name, price: DRAIN.price });
    }
    const metres = {}, insM = {}; let bends = 0, tees = 0;
    for (const r of sys.runs) {
      const gr = g && g.runs[r.id];
      if (gr) { metres[r.size] = (metres[r.size] || 0) + gr.len; bends += (gr.bends || []).length; if (r.ins) insM[r.size] = (insM[r.size] || 0) + gr.len; }
      for (const k of ['a', 'b']) if (r[k] && r[k].run) tees++;
      for (const p of r.parts) rows.push({ tag: p.id, name: partOf(p.kind).name, price: Math.round(partOf(p.kind).price * (r.size === '2.5' ? 1.3 : r.size === '3' ? 1.6 : r.size === '1' ? 0.85 : 1)) });
    }
    for (const s of SIZE_IDS) if (metres[s]) rows.push({ tag: '', name: `${SIZES[s].name} sanitary tube, ${metres[s].toFixed(1)} m`, price: Math.round(metres[s] * SIZES[s].m) });
    for (const s of SIZE_IDS) if (insM[s]) rows.push({ tag: '', name: `Insulation on ${SIZES[s].name} tube, ${insM[s].toFixed(1)} m`, price: Math.round(insM[s] * INSUL * SIZES[s].id / SIZES['1.5'].id) });
    if (bends) rows.push({ tag: '', name: `Elbows (${bends})`, price: bends * BEND });
    if (tees) rows.push({ tag: '', name: `Tees (${tees})`, price: tees * TEE });
    return { rows, total: rows.reduce((s, r) => s + r.price, 0) };
  }

  // ---------- A suggested system ----------
  // A system that passes every check: a 2,000 L tank, a centrifugal pump, butterfly valves each side of the pump, a check
  // valve and a gauge, then a plate heat exchanger (its ice-water valve at 70%) and the insulated line on to the filler with
  // a temperature transmitter and a pressure transmitter. First behind the filler (sliding along it), then the nearest free
  // floor round the filler's inlet, with the tank's outlet and the pump's suction facing each other and the exchanger
  // beside the pump (away from its switch) or beyond its motor.
  // What the suggestion puts in for the filler's fill valves (Part 4b): 2 valves draw about twice the drink, so the
  // exchanger needs more plates; 4 valves need the bigger pump and pipe too (all measured with the water test)
  const SUGGEST = { 1: { pump: 'sc15', size: '1.5', suct: '2', hx: 'phe25', tv: TV_DEF }, 2: { pump: 'sc15', size: '1.5', suct: '2', hx: 'phe41', tv: 0.85 },
    4: { pump: 'sc40', size: '2', suct: '2.5', hx: 'phe61', tv: 0.8 } };
  function suggest(ctx) {
    if (!ctx) return null;
    const SG = SUGGEST[ctx.valves] || SUGGEST[1];
    const F = FAC(), q = ctx.filler.q, hx = ctx.filler.hx, fin = [ctx.filler.x, ctx.filler.z], H = F.HALL, things = floorThings(ctx);
    const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]]; // a rot's +x on the floor (rot 0..3)
    const half = v => Math.round(v * 2) / 2;
    const hxSpot = (px, pz, rot, side) => { const [wx, wz] = turn(rot, side ? 1.5 : 0, side ? 0 : -1.0); return [half(px + wx), half(pz + wz)]; };
    const make = (model, tx, tz, px, pz, rot, side) => {
      const [ex, ez] = hxSpot(px, pz, rot, side || 0);
      const sys = { v: 1, eq: [
        { id: 'T-101', kind: 'tank', model, x: tx, z: tz, rot, opts: { lsl: 1, lsh: 1, lt: 1 } },
        { id: 'P-101', kind: 'pump', model: SG.pump, x: px, z: pz, rot, set: {} },
        { id: 'E-101', kind: 'hx', model: SG.hx, x: ex, z: ez, rot, set: { tv: SG.tv } }],
        runs: [
          { id: 'L-101', a: { eq: 'T-101', port: 'out' }, b: { eq: 'P-101', port: 'suction' }, size: SG.suct, h: 'low', pick: -1, parts: [{ id: 'HV-101', kind: 'bfly', s: 0.15, open: 1 }] },
          { id: 'L-102', a: { eq: 'P-101', port: 'discharge' }, b: { eq: 'E-101', port: 'in' }, size: SG.size, h: 'high', pick: -1,
            parts: [{ id: 'CHK-101', kind: 'check', s: 0.25, dir: 1 }, { id: 'PI-101', kind: 'pi_dia', s: 0.6 }, { id: 'HV-102', kind: 'bfly', s: 0.95, open: 1 }] },
          { id: 'L-103', a: { eq: 'E-101', port: 'out' }, b: { eq: 'filler', port: 'in' }, size: SG.size, h: 'high', pick: -1, ins: 1, parts: [{ id: 'TT-101', kind: 'tt', s: 0.4 }] }] };
      const n = normSys(sys), L = geom(n, ctx).runs['L-103'];
      if (L) n.runs[2].parts.push({ id: 'PT-101', kind: 'pt', s: r3(Math.max(1.2, L.len - 0.4)) });
      return n;
    };
    const inHall = r => r[0] >= H.x0 + 0.3 && r[1] <= H.x1 - 0.3 && r[2] >= H.z0 + 0.3 && r[3] <= H.z1 - 0.3;
    const free = r => inHall(r) && !things.some(t => overlap(r, t.r));
    const zones = ctx.L.m.map((m, i) => (m && i !== ctx.filler.i ? F.zoneW(m) : null)).filter(Boolean);
    const cands = [], seen = new Set();
    const add = (model, tx, tz, rot, cost) => {
      const D = TANKS[model].d / 2 + 1.15, [ux, uz] = DIRS[rot], px = half(tx + ux * D), pz = half(tz + uz * D), k = [model, tx, tz, rot].join();
      if (seen.has(k)) return; seen.add(k);
      const t = { kind: 'tank', model, x: tx, z: tz, rot }, p = { kind: 'pump', model: SG.pump, x: px, z: pz, rot }, rt = footprint(t), rp = footprint(p);
      if (!free(rt) || !free(rp) || overlap(rt, rp)) return;
      // the exchanger's spots that are free: beside the pump, or beyond its motor
      const sides = [0, 1].filter(sd => { const [ex, ez] = hxSpot(px, pz, rot, sd), re = footprint({ kind: 'hx', model: SG.hx, x: ex, z: ez, rot }); return free(re) && !overlap(re, rt) && !overlap(re, rp); });
      if (!sides.length) return;
      const dis = local(p, portsLocal(p).discharge), far = Math.abs(dis[0] - fin[0]) + Math.abs(dis[2] - fin[1]);
      const behind = Math.hypot(tx - fin[0], tz - fin[1]) < Math.hypot(px - fin[0], pz - fin[1]) ? 3 : 0; // the tank between the pump and the filler
      const inZone = zones.some(z => overlap(rt, z) || overlap(rp, z)) ? 4 : 0;                       // on another machine's floor space
      cands.push({ model, tx, tz, px, pz, rot, sides, cost: cost === undefined ? far + behind + inZone : cost });
    };
    // 1. behind the filler, where its inlet is (the way the machine maker draws it)
    const rotBack = q.dir > 0 ? 1 : 3;
    [0, 1.5, -1.5, 3, -3].forEach((dx, i) => { const tw = F.toW(q, hx + dx, -3.9); add('t2000', half(tw[0]), half(tw[1]), rotBack, -10 + i); });
    // 2. the nearest free floor round the inlet, a metre grid out to 9 m, each way round
    for (let gx = -9; gx <= 9; gx++) for (let gz = -9; gz <= 9; gz++) for (let rot = 0; rot < 4; rot++) add('t2000', half(fin[0] + gx), half(fin[1] + gz), rot);
    cands.sort((a, b) => a.cost - b.cost);
    let first = null, tried = 0;
    for (const c of cands) {
      for (const sd of c.sides) { const n = make(c.model, c.tx, c.tz, c.px, c.pz, c.rot, sd); if (!first) first = n; if (checks(n, ctx).ok) return n; tried++; }
      if (tried >= 60) break;
    }
    // 3. a smaller tank in the tightest spots
    cands.length = 0;
    for (let gx = -6; gx <= 6; gx++) for (let gz = -6; gz <= 6; gz++) for (let rot = 0; rot < 4; rot++) add('t1000', half(fin[0] + gx), half(fin[1] + gz), rot);
    cands.sort((a, b) => a.cost - b.cost);
    tried = 0;
    for (const c of cands) { for (const sd of c.sides) { const n = make(c.model, c.tx, c.tz, c.px, c.pz, c.rot, sd); if (checks(n, ctx).ok) return n; tried++; } if (tried >= 30) break; }
    // nothing fits cleanly: the first one, for you to move
    if (first) return first;
    const pw = F.toW(q, hx, -2.05), tw = F.toW(q, hx, -3.9);
    return make('t2000', half(tw[0]), half(tw[1]), half(pw[0]), half(pw[1]), rotBack, 0);
  }

  // ---------- On the line: the filler draws product from the system ----------
  // The pump runs in Auto while the filler is in run mode (its green light: the filler maker's panel starts it until
  // UCP-1, the utilities panel of Part 4f, is in service and runs it through rt.ctl), in Hand always, in Off never. Hand valves turn in 3D. The tank level falls as you fill,
  // and a new batch comes from the syrup room when it gets low (or when you ask for one at the tank).
  function runtime(sysIn, ctx) {
    const sys = normSys(sysIn); if (!sys || !ctx) return null;
    const g = geom(sys, ctx), net = network(sys, g, ctx), fillK = net.links.findIndex(l => l.type === 'fill');
    if (fillK < 0) return null;
    const st = { run: {}, level: {}, fill: false, cav: {}, open: {}, tv: {} };
    const hoa = {}, tripped = {};
    sys.eq.forEach(e => { if (e.kind === 'tank') st.level[e.id] = TANKS[e.model].h * 0.85; if (e.kind === 'pump') hoa[e.id] = 'auto'; });
    let sol = null, dirty = true, since = 0, lastLv = {}, runKey = '';
    const events = [], mon = {};
    // (Part 3c) the drink's temperature: it starts settled as if the line had been running at the job's pace
    const hp = heatPath(sys, net), hxE = hp && hp.l ? hp.l.eq : null, tvNow = () => (hxE ? tvOf(hxE, st) : 0);
    let th = heatState(hp, tvNow(), 0);
    const tSens = {}; // (Part 5b) what each temperature transmitter reads (it lags the drink)
    if (hxE) {
      const nv = ctx.valves || 1, s0 = { run: {}, level: Object.assign({}, st.level), fill: nv, cav: {} }; sys.eq.forEach(e => { if (e.kind === 'pump') s0.run[e.id] = true; });
      const o = hydraulics(net, s0, 20), qO = Math.max(0, o.Q[fillK]) * 1000, qX = Math.abs(o.Q[hp.k]) * 1000, kg = Math.max(...(ctx.sizes || [1000])) / 1000;
      const fsz = qO > 1e-3 ? kg / (qO / nv) : 1, cy = Math.max(nv * 900 / (ctx.rate || 480), fsz + 1.0);
      th = heatState(hp, tvNow(), qX * fsz / cy);
    }
    const rt = {
      sys, g, net, st, hoa, tripped, events, hp, toDrain: 0, drainQ: 0, ctl: null,
      // (Step 6 Part 7b) breakdowns: slip[id] = the motor turns but the pump doesn't (a loose impeller, a torn coupling);
      // motor[id] = its motor is running (the starter's auxiliary contact), which st.run (the pump moving drink) follows
      flt: { slip: {} }, motor: {},
      get th() { return th; },
      // called by the filler every scan: how many fill valves are open (true = 1), is the filler running; returns the g/s
      // through all of them together
      fill(dt, open, running) {
        open = +open || 0;
        let key = '';
        // (Part 4f) a pump on UCP-1 runs in Auto on its interposing relay's contact (rt.ctl.run), the others with the filler
        const auto = id => (rt.ctl && rt.ctl.run[id] !== undefined ? !!rt.ctl.run[id] : running);
        // (Part 7b) a pump locked out at its starter's disconnect (rt.ctl.off) can't run, in Hand or Auto
        for (const e of sys.eq) if (e.kind === 'pump') {
          const mot = !tripped[e.id] && !(rt.ctl && rt.ctl.off && rt.ctl.off[e.id]) && (hoa[e.id] === 'hand' || (hoa[e.id] === 'auto' && auto(e.id)));
          rt.motor[e.id] = mot; st.run[e.id] = mot && !rt.flt.slip[e.id]; key += st.run[e.id] ? '1' : '0';
        }
        if (key !== runKey || st.fill !== open) dirty = true;
        runKey = key; st.fill = open; since += dt;
        for (const id in st.level) if (Math.abs(st.level[id] - (lastLv[id] || 0)) > 0.01) dirty = true;
        if (dirty || since > 0.5) { const el = since; sol = hydraulics(net, st, dirty ? 6 : 2); dirty = false; since = 0; for (const id in st.level) lastLv[id] = st.level[id]; rt.watch(el); rt.drainQ = drainFlow(); }
        // the drink's temperature, and what a relief line dumps down a floor drain (the sump takes it, Part 3c)
        heatStep(th, hp, tvNow(), dt, open ? Math.max(0, sol.Q[fillK]) * 1000 : 0, hp && hp.l ? Math.abs(sol.Q[hp.k]) * 1000 : 0);
        // (Part 5b) a temperature transmitter's RTD sits in a thermowell: it follows the drink HEAT.sensor seconds behind
        for (const id in tSens) tSens[id] += (tempAt(hp, th, net.partNode[id].at) - tSens[id]) * Math.min(1, dt / HEAT.sensor);
        rt.toDrain += rt.drainQ * dt * 1000;
        // the tanks drain through their outlets and fill from returns
        for (const e of sys.eq) if (e.kind === 'tank') {
          const T = TANKS[e.model], A = area(T.d), o = net.at[e.id + '.out'], i = net.at[e.id + '.in'];
          let q = 0; net.links.forEach((l, k) => { if (l.a === o) q -= sol.Q[k]; if (l.b === o) q += sol.Q[k]; if (l.b === i) q += Math.max(0, sol.Q[k]); if (l.a === i) q -= Math.max(0, sol.Q[k]); });
          st.level[e.id] = clamp(st.level[e.id] + q * dt / A, 0, T.h);
          // the syrup room sends a new batch when the drink is down to the low-level switch's height (15%)
          if (st.level[e.id] < 0.15 * T.h && !rt.batchT) { rt.batchT = 6; events.push(`${e.id} is low: the syrup room is sending a new batch.`); }
        }
        if (rt.batchT) { rt.batchT -= dt; if (rt.batchT <= 0) { rt.batchT = 0; for (const e of sys.eq) if (e.kind === 'tank') st.level[e.id] = TANKS[e.model].h * 0.85; dirty = true; } }
        return open ? Math.max(0, sol.Q[fillK]) * RHO * 1000 : 0;
      },
      // Say each pump problem once: it has to last half a second, and it is said again only after 5 s of running well.
      // (The speed the pump can hold while it cavitates hunts from one solve to the next, so a short good spell doesn't count.)
      watch(dt) {
        dt = dt || 0;
        net.links.forEach((l, k) => {
          if (l.type !== 'pump') return;
          const m = mon[l.id] || (mon[l.id] = { bad: 0, good: 0, said: '', kind: '' });
          const c = st.cav[l.id] === undefined ? 1 : st.cav[l.id], q = Math.abs(sol.Q[k]);
          const cond = !st.run[l.id] ? '' : l.def.wet && c === 0 ? 'dry' : c < 0.9 ? (q < 2e-5 ? 'starved' : 'cav') : '';
          if (cond) { m.bad += dt; m.good = 0; m.kind = cond; }
          else { m.good += dt; if (m.good > 1.5) { m.bad = 0; m.kind = ''; } if (m.good > 5) m.said = ''; }
          if (m.kind && m.bad >= 0.5 && !m.said) {
            m.said = m.kind;
            events.push(m.kind === 'dry' ? `${l.id} is running dry: a submersible pump has to sit under water.`
              : m.kind === 'starved' ? `${l.id} is running with no drink getting in: check its suction.`
              : `${l.id} is cavitating: it rattles like gravel in the casing.`);
          }
        });
        // a burst: far over the rating trips the pump (the gasket blows and the motor overload goes)
        for (const nd of net.nodes) { if (nd.fixed) continue; const p = (sol.H[nd.i] - nd.el) / BAR; if (p > 16) { for (const e of sys.eq) if (e.kind === 'pump' && st.run[e.id]) { tripped[e.id] = true; events.push(`A clamp gasket blew out at ${nd.key.replace(/\..*/, '')} (${Math.round(p)} bar): ${e.id} tripped. Reset it at its switch.`); } dirty = true; break; } }
      },
      solve() { sol = hydraulics(net, st, 30); dirty = false; return sol; },
      // the drink at the filler, °C, and what that does there: the share of the flow that foams over the neck while the
      // valve is open, and the share of the fill that gushes out after it shuts
      drinkT() { return th.tF; },
      foam() { return foamShare(th.tF); },
      gush() { return gushShare(th.tF); },
      // the heat exchanger's ice-water valve: its position now, and a press in the hall (10% more, round to shut after wide open)
      tv(id) { const e = sys.eq.find(o => o.id === id && o.kind === 'hx'); return e ? tvOf(e, st) : null; },
      tvStep(id) { const e = sys.eq.find(o => o.id === id && o.kind === 'hx'); if (!e || rt.tvAuto(id)) return null; const v = tvOf(e, st); st.tv[id] = v >= 0.999 ? 0 : Math.min(1, Math.round((v + 0.1) * 10) / 10); return st.tv[id]; },
      // (Part 5b) UCP-1's TIC loop moves the valve through its positioner (pos 0 shut .. 1 open); the hand setting waits
      setTv(id, pos) { const e = sys.eq.find(o => o.id === id && o.kind === 'hx'); if (!e) return null; rt.ctl = rt.ctl || { run: {} }; (rt.ctl.tv = rt.ctl.tv || {})[id] = true; st.tv[id] = Math.max(0, Math.min(1, pos)); return st.tv[id]; },
      tvAuto(id) { return !!(rt.ctl && rt.ctl.tv && rt.ctl.tv[id]); },
      // (Part 5b) when UCP-1 takes the valve over, the drink starts where its loop holds it (sp, °C, at the running flow):
      // the valve's position for that, and the exchanger, the pipe and the transmitters as if it had run there
      ticStart(id, sp) {
        const e = sys.eq.find(o => o.id === id && o.kind === 'hx'); if (!e || !hp || !hp.l || hp.l.eq !== e) return e ? tvOf(e, st) : null;
        let lo = 0, hi = 1;
        for (let k = 0; k < 30; k++) { const mid = (lo + hi) / 2; if (hxSteady(hp.l.def, th.q, mid, undefined, th.ice).out > sp) lo = mid; else hi = mid; }
        const ice = th.ice; st.tv[id] = Math.round((lo + hi) / 2 * 1000) / 1000;
        th = heatState(hp, st.tv[id], th.q); if (ice !== undefined) th.ice = ice;
        for (const k in tSens) delete tSens[k];
        return st.tv[id];
      },
      valveOpen(id) { const l = net.links.find(x => x.id === id); return l ? openOf(l, st) : 0; },
      // (Part 4f) an automated valve on UCP-1 goes where its solenoid sends it (pos 0 shut .. 1 open), off its manual override
      setValve(id, pos) {
        const l = net.links.find(x => x.id === id && x.type === 'valve' && x.def.auto && !x.def.set); if (!l) return null;
        if (st.open[id] !== pos) { st.open[id] = pos; dirty = true; }
        return pos;
      },
      toggleValve(id) {
        const l = net.links.find(x => x.id === id && x.type === 'valve' && x.def.hand); if (!l) return null;
        const now = openOf(l, st); st.open[id] = now > 0.001 ? 0 : (l.part.open > 0.001 ? l.part.open : 1); dirty = true;
        return st.open[id];
      },
      cycleHOA(id) { if (!(id in hoa)) return null; hoa[id] = hoa[id] === 'auto' ? 'off' : hoa[id] === 'off' ? 'hand' : 'auto'; if (tripped[id]) { tripped[id] = false; } dirty = true; return hoa[id]; },
      newBatch(id) { const e = sys.eq.find(o => o.id === id && o.kind === 'tank'); if (!e) return false; st.level[id] = TANKS[e.model].h * 0.85; dirty = true; return true; },
      // what each instrument and pump shows now
      read(id) {
        if (!sol) sol = hydraulics(net, st, 20);
        const pn = net.partNode[id];
        if (pn) {
          const part = g.runs[pn.run].parts.find(p => p.id === id), d = part.def;
          if (d.reads === 'p') { const p = pAt(net, sol.H, pn.at); return { p, text: fbar(Math.max(0, p)), on: part.kind === 'ps' ? p >= (part.set || 0.5) : undefined }; }
          if (d.reads === 'dp') { const nx = nextNode(net, pn); const dp = nx >= 0 ? (sol.H[pn.at] - sol.H[nx]) / BAR : 0; return { p: dp, text: fbar(dp) }; }
          if (d.reads === 'q' || d.meter) { const q = flowAt(net, sol, pn.at, pn.run); return { q, text: flowText(Math.abs(q)), on: Math.abs(q) > 0.05e-3 }; }
          if (d.reads === 't') { const t = tSens[id] !== undefined ? tSens[id] : (tSens[id] = tempAt(hp, th, pn.at)); return { t, text: fC(t) }; }
          if (d.cat === 'valve' || d.cat === 'inline') { const k = net.links.findIndex(l => l.id === id); const q = k >= 0 ? sol.Q[k] : 0; return { q, open: k >= 0 ? (net.links[k].type === 'valve' ? openOf(net.links[k], st) : sol.status[k] === 'open' ? 1 : 0) : 0, text: d.meter ? flowText(Math.abs(q)) : '' }; }
        }
        const e = sys.eq.find(o => o.id === id);
        if (e && e.kind === 'pump') { const k = net.links.findIndex(l => l.id === id); return { run: !!st.run[id], motor: rt.motor[id] !== undefined ? !!rt.motor[id] : !!st.run[id], hoa: hoa[id], tripped: !!tripped[id], q: sol.Q[k], dp: (sol.H[net.links[k].b] - sol.H[net.links[k].a]) / BAR, cav: st.cav[id] !== undefined && st.cav[id] < 0.9 && st.run[id] }; }
        if (e && e.kind === 'tank') { const T = TANKS[e.model]; return { level: st.level[id] / T.h, litres: Math.round(st.level[id] * area(T.d) * 1000), low: st.level[id] < 0.15 * T.h, high: st.level[id] > 0.95 * T.h }; }
        if (e && e.kind === 'hx') { const on = hxE && hxE.id === id; return { tIn: HEAT.tank, tOut: on ? th.tHx : HEAT.tank, tF: th.tF, tv: tvOf(e, st), qw: on ? th.qw : iceFlow(HX[e.model], tvOf(e, st)) / 3.6, wOut: on ? th.wOut : HEAT.ice, kw: on ? th.kw : 0 }; }
        return null;
      },
      fillPressure() { if (!sol) sol = hydraulics(net, st, 20); return pAt(net, sol.H, net.at['filler.in']); },
      summary() {
        const t = sys.eq.find(e => e.kind === 'tank'), p = sys.eq.find(e => e.kind === 'pump');
        const tr = t ? rt.read(t.id) : null, pr = p ? rt.read(p.id) : null;
        return `${t ? `${t.id} ${Math.round(tr.level * 100)}%` : ''}${p ? `, ${p.id} ${pr.tripped ? 'tripped' : pr.run ? 'running' : 'stopped'} (${hoa[p.id]})` : ''}, ${fbar(Math.max(0, rt.fillPressure()))} and ${fC(th.tF)} at the filler`;
      }
    };
    // drink going down floor drains (a relief line dumped to a drain), m3/s
    function drainFlow() {
      let q = 0;
      for (const e of sys.eq) if (e.kind === 'drain') { const i = net.at[e.id + '.in']; net.links.forEach((l, k) => { if (l.b === i) q += Math.max(0, sol.Q[k]); if (l.a === i) q += Math.max(0, -sol.Q[k]); }); }
      return q;
    }
    sol = hydraulics(net, st, 30);
    return rt;
  }
  function nextNode(net, pn) {
    // the node just past the next part downstream on the same run (for a DP transmitter)
    const start = pn.at; let best = -1;
    const k = net.links.findIndex(l => l.type === 'pipe' && l.a === start && l.run === pn.run); if (k < 0) return -1;
    const j = net.links[k].b; const v = net.links.find(l => l.a === j && (l.type === 'valve' || l.type === 'check' || l.type === 'relief'));
    best = v ? v.b : j; return best;
  }
  function flowAt(net, sol, i, run) { const k = net.links.findIndex(l => l.type === 'pipe' && l.run === run && (l.a === i || l.b === i)); return k >= 0 ? sol.Q[k] : 0; }

  // ---------- Save helpers (save.factory.pipes.product) ----------
  function normSave(f) {
    const src = f && f.pipes; if (!src || typeof src !== 'object') { if (f) delete f.pipes; return f; }
    const o = {}, s = src.product;
    if (src.air && typeof src.air === 'object') o.air = src.air; // the compressed air system (air.js cleans it up)
    if (src.sump && typeof src.sump === 'object') o.sump = src.sump; // the floor sump (sump.js cleans it up)
    if (s && typeof s === 'object') {
      const p = {}, d = normSys(s.draft), i = normSys(s.installed), t = s.test;
      if (d) p.draft = d; if (i) p.installed = i;
      if (i && typeof s.at === 'string' && /^-?[\d.]+,-?[\d.]+$/.test(s.at)) p.at = s.at;
      if (t && typeof t.key === 'string') p.test = { pass: !!t.pass, at: +t.at || 0, key: t.key, sz: typeof t.sz === 'string' ? t.sz : '' };
      o.product = p;
    }
    f.pipes = o; return f;
  }
  const slot = f => { f.pipes = f.pipes || {}; f.pipes.product = f.pipes.product || {}; return f.pipes.product; };
  const draft = f => (f && f.pipes && f.pipes.product && f.pipes.product.draft) || null;
  const installed = f => (f && f.pipes && f.pipes.product && f.pipes.product.installed) || null;
  function setDraft(f, sys) { slot(f).draft = normSys(sys); }
  function testOf(f, ctx) { const t = f && f.pipes && f.pipes.product && f.pipes.product.test, d = draft(f); return t && d && t.key === keyOf(d) + '|' + (ctx ? ctx.key : '') ? t : null; }
  function saveTest(f, r) { slot(f).test = { pass: r.pass, at: r.at, key: r.key, sz: r.sz || '' }; }
  // Where the filler's inlet was when the system went into service: if the filler moves (a new layout, or its fill head moved
  // in the machine builder), the system comes out of service until it passes its water test again
  const spotOf = ctx => (ctx ? r3(ctx.filler.x) + ',' + r3(ctx.filler.z) : '');
  const sameSpot = (f, ctx) => { const p = f && f.pipes && f.pipes.product; return !p || !p.at || p.at === spotOf(ctx); };
  function install(f, ctx) { const t = testOf(f, ctx); if (!t || !t.pass) return false; const p = slot(f); p.installed = normSys(draft(f)); p.at = spotOf(ctx); return true; }
  function uninstall(f) { if (f && f.pipes && f.pipes.product) { delete f.pipes.product.installed; delete f.pipes.product.at; } }
  // Is the installed system still good for the line as it stands now (the layout or the filler may have moved)?
  function inService(f) {
    const s = installed(f), ctx = ctxOf(f); if (!s || !ctx || !sameSpot(f, ctx)) return null;
    const c = checks(s, ctx); return c.ok ? { sys: s, ctx } : null;
  }
  // The HUD row for the product piping (the HUD asks ten times a second: worked out again only when the save changes)
  let rowMemo = { k: null, v: null };
  function row(f) {
    if (!f || !f.layout) return null;
    const b = f.installed && f.installed.filler, k = JSON.stringify(f.pipes || null) + '|' + JSON.stringify(f.layout) + '|' + f.size + '|' + (b && b.head ? b.head.x : '');
    if (rowMemo.k === k) return rowMemo.v;
    const s = installed(f), d = draft(f), ctx = ctxOf(f), T = 'Product piping';
    let v;
    if (s) {
      const moved = !!(ctx && !sameSpot(f, ctx)), C = ctx && !moved ? checks(s, ctx) : null, ok = !!(C && C.ok), changed = !!(d && keyOf(d) !== keyOf(s));
      const noCool = !!(C && !ok && C.checks.filter(c => !c.ok).every(c => c.id === 'cool'));
      v = moved ? [T, 'The filler has moved: test the piping again (the filler is on its temporary tote)', 'bad']
        : noCool ? [T, 'It needs a heat exchanger now (warm drink foams out of the bottles): the filler is on its temporary tote', 'bad']
          : !ok ? [T, 'It no longer fits the line: the filler is on its temporary tote', 'bad'] : [T, changed ? 'In service, changes planned' : 'In service', changed ? 'warm' : ''];
    } else if (!d) v = [T, 'Not piped yet: the filler uses a temporary tote', 'warm'];
    else { const t = ctx && testOf(f, ctx); v = [T, t && t.pass ? 'Passed its water test, not in service yet' : t ? 'Planned, failed its water test' : 'Planned, not tested yet', 'warm']; }
    rowMemo = { k, v }; return v;
  }
  // factory.js machines(): put the product system on the line, for the filler to draw from
  function attach(M, f) {
    const ok = inService(f); if (!ok) return null;
    const m = M.find(x => x.st === 'filler' || x.st === 'fillcap'); if (!m || !m.sim || !m.sim.line) return null;
    const rt = runtime(ok.sys, ok.ctx); if (!rt) return null;
    m.sim.line.product = rt; rt.filler = m;
    return rt;
  }

  const PIPE = { RHO, G, BAR, PATM, PVAP, SIZES, SIZE_IDS, Y, HAND_MAX, FILL, TANKS, TANK_OPTS, TANK_TEXT, DRAIN, PUMPS, PUMP_KINDS, VALVES, TAPS, PARTS, PREFIX, PORTS, MAX, HOA_AT, PUMP_BOX,
    HX, HX_TEXT, HEAT, INSUL, TV_DEF, HX_BOX, HX_WATER, tvAt, iceFlow, waterP, hxSteady, heatPath, heatState, heatStep, tempAt, tvOf, foamShare, gushShare, fC,
    partOf, normSys, keyOf, nextTag, turn, portsLocal, footprint, local, ctxOf, portAt, routes2, pathLen, pointAt, geom, network, solve, hydraulics, npshReq, pAt, charOf, openOf,
    checks, commission, connection, isolated, sideParts, tanksFeeding, bom, suggest, runtime, normSave, draft, installed, setDraft, testOf, saveTest, install, uninstall, inService, spotOf, sameSpot, attach, row,
    money, fbar, flowText, fm, nameOf, INDEX_S };
  if (root.PLCF) root.PLCF.PIPE = PIPE;
  if (typeof module !== 'undefined' && module.exports) module.exports = { PIPE };
})(typeof window !== 'undefined' ? window : globalThis);
