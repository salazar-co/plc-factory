/* PLC Factory - step 6 part 2: build your own machines (the machine kit). DOM-free: runs in the browser
 * (window.PLCF.MK) and in Node.
 * A machine you build keeps the stand-in's 5 m frame, panel and I/O addresses. You choose where its head works, which
 * devices it has, where each one is mounted and what job (tag) it does for the machine maker's program. The line engine
 * reads the build through s.build (packaging.js Station.job / hx / devOf): runtime() below gives it the head position,
 * the devices and sense(), which decides what each kind of sensor really sees. The commissioning test runs your build on
 * a bench; when it passes, Install it puts your machine on your line in place of the stand-in.
 * save.factory.builds[type] = the draft, .installed[type] = the machine on the line, .tests[type] = the last test.
 */
(function (root) {
  'use strict';
  const P = root.PLCF || {};
  const BT = () => P.BOTTLE, PK = () => P.PACK;

  // ---------- The products, as the sensors see them ----------
  // Heights above the belt top, metres (they match the 3D bottle): the body, the neck above it, the label band, the
  // drink when full. 500 mL is the same bottle scaled to 0.8. Cases are 0.34 m tall cardboard with bottles inside.
  const SHAPE = {
    1000: { H: 0.28, body: 0.2, lbl: [0.065, 0.135], drink: 0.19 },
    500: { H: 0.225, body: 0.16, lbl: [0.052, 0.108], drink: 0.152 }
  };
  const CASE_H = 0.34, NECK = 0.015, EDGE = 0.012, PITCH = 0.25, V = 0.8;
  const shape = b => SHAPE[b.size === 500 ? 500 : 1000];
  const SZ = { 1000: '1 L', 500: '500 mL' };

  // ---------- The parts catalog ----------
  // Devices you place. sense: a sensor (gives a job's input), act: an actuator on an output, cam: the inspection camera.
  // resp: how late the output switches (seconds). Prices are rough US list prices, for interest only (no budget).
  const DEVS = {
    pe_diffuse: { name: 'Diffuse photo-eye', short: 'Diffuse eye', sense: true, price: 85, resp: 0,
      blurb: 'Sends out light and sees it bounce back off the product. One device, no reflector.',
      sees: 'Sees cases and labels. Light goes straight through a clear bottle, so it misses clear plastic.' },
    pe_retro: { name: 'Retro-reflective photo-eye', short: 'Retro eye', sense: true, price: 120, resp: 0,
      blurb: 'Shines across the belt at a reflector and switches when something breaks the beam.',
      sees: 'Sees cases and labels. A clear bottle hardly dims the beam: it only switches at the bottle\'s two edges.' },
    pe_clear: { name: 'Clear-object photo-eye', short: 'Clear-object eye', sense: true, price: 240, resp: 0,
      blurb: 'A retro-reflective eye with a polarizing filter and a very low switching point, made for clear bottles.',
      sees: 'Sees clear bottles, full or empty, and everything else.' },
    ultra: { name: 'Ultrasonic sensor', short: 'Ultrasonic', sense: true, price: 290, resp: 0.04,
      blurb: 'Sends out a sound pulse and listens for the echo. Colour and clear plastic make no difference.',
      sees: 'Sees anything solid, clear bottles too, but switches about 40 ms late.' },
    prox_ind: { name: 'Inductive prox', short: 'Inductive prox', sense: true, price: 45, resp: 0,
      blurb: 'A magnetic field that metal close to its face disturbs. Tough and cheap.',
      sees: 'Only sees metal, a few millimetres from its face.' },
    prox_cap: { name: 'Capacitive prox', short: 'Capacitive prox', sense: true, price: 110, resp: 0.01,
      blurb: 'Senses through a plastic wall. Set up here to see liquid, so it ignores the bottle itself.',
      sees: 'Sees the drink in a bottle, below the drink level. An empty bottle is invisible to it.' },
    gate: { name: 'Stop gate', short: 'Stop gate', act: true, price: 210,
      blurb: 'An air-driven pin that comes up into the belt and holds the next bottle back while its output is on.',
      sees: 'Holds the bottle whose front edge reaches the pin.' },
    pusher: { name: 'Reject pusher', short: 'Reject pusher', act: true, price: 380,
      blurb: 'An air cylinder and a reject bin. It pushes the bottle in front of it off the belt.',
      sees: 'Hits a bottle within 6 cm of it, 0.04 s after its output comes on.' },
    camera: { name: 'Inspection camera', short: 'Camera', cam: true, price: 3200,
      blurb: 'A smart camera with its own light and trigger. It checks the fill level, the cap and the label of the bottle in front of it.',
      sees: 'Looks at the bottle within 3 cm of it: PE_CAM is on while one is there, BAD when that bottle is bad.' }
  };
  const SENSORS = Object.keys(DEVS).filter(k => DEVS[k].sense);
  const FRAME = { name: 'Frame, 5 m table-top chain conveyor and motor, control panel, buttons, stack light', price: 7500 };

  // One head per machine type for now. x: its working point on the frame (metres from the infeed end) and how far you
  // can move it. comes: what is part of the head (with the tags of its I/O).
  const HEADS = {
    unscrambler: { name: 'Rotary bottle unscrambler', price: 68000, x: 0.6, min: 0.45, max: 1.5, point: 'drop point',
      does: 'Stands bottles up from the hopper and sets them on the belt one at a time, at its drop point.',
      comes: ['Bottle hopper with its level sensor (HOPPER_OK)', 'Feed drive (FEED)'] },
    rinser: { name: 'Ionised air knife', price: 9500, x: 2.5, min: 0.8, max: 4.2, point: 'air knife',
      does: 'Blows each bottle out with ionised air while its valve is open. It only rinses a bottle within 6 cm of it.',
      comes: ['Air knife valve (RINSE)', 'Air pressure switch on its supply (AIR_OK)'] },
    filler: { name: 'Net-weight filler, one valve', price: 24000, x: 2.5, min: 0.8, max: 4.2, point: 'fill valve',
      does: 'Fills the bottle under the valve. A load cell under it weighs bottle and drink. It only fills a bottle within 3 cm of the valve.',
      comes: ['Fill valve (FILL)', 'Load cell and weight transmitter (WEIGHT, 4-20 mA)', 'Recipe selector on the HMI (SIZE_1L)'] },
    capper: { name: 'Chuck capper, one head', price: 18500, x: 2.5, min: 0.8, max: 4.2, point: 'chuck',
      does: 'Picks a cap from the chute and screws it on. It only caps a bottle within 3 cm of the chuck.',
      comes: ['Capping chuck (CHUCK)', 'Cap hopper and chute sensor (CAP_OK)', 'Clutch torque switch (TORQUE_OK)'] },
    blabeler: { name: 'Pressure-sensitive label head', price: 21000, x: 1.25, min: 0.6, max: 3.4, point: 'label head',
      does: 'Wraps a label round each bottle as it passes. The timing screw at the infeed spaces the bottles one per pocket, 25 cm apart.',
      comes: ['Label head and roll', 'Timing screw on the infeed with its pulse prox (SCREW_PULSE)'] },
    casepacker: { name: 'Pick-and-place case packer', price: 85000, x: 3.4, min: 2.4, max: 3.9, point: 'end stop',
      does: 'Bottles queue against the end stop, 8 cm apart. A robot with six vacuum cups lifts the ones within 1.1 m of the stop into a case.',
      comes: ['Robot and gripper (PACK, PACKED)', 'Case magazine and its sensor (CASES_OK)', 'End stop of the pick zone'] },
    palletizer: { name: 'Palletizing robot cell', price: 120000, x: 4.6, min: 4.6, max: 4.6, point: 'pick point', fixed: true,
      does: 'Picks each case at the end of the belt and stacks 8 on a pallet; the pallet conveyor changes full pallets.',
      comes: ['Robot (PICK, PLACED)', 'Pallet conveyor (PAL_CONV)', 'Pallet eye on the pallet conveyor (PAL_PRESENT)'] },
    // (step 6 Part 6d) the filler-capper monoblock: two heads on one frame and one belt. x: the fill valve, x2: the chuck
    // (at least 60 cm further on, so a bottle is never under both)
    fillcap: { name: 'Monoblock heads: one fill valve and one capping chuck', price: 39500, x: 1.6, min: 0.6, max: 3.6, point: 'fill valve',
      x2: 3.3, min2: 1.2, max2: 4.4, point2: 'chuck', gap2: 0.6,
      does: 'A fill valve over its load cell and a capping chuck with its cap chute, on one frame over one belt. Each only works on a bottle within 3 cm of it, and every stop of the belt stops both.',
      comes: ['Fill valve (FILL, output Pt01)', 'Load cell and weight transmitter (WEIGHT, 4-20 mA, Ch00)', 'Recipe selector on the HMI (SIZE_1L)', 'Capping chuck (CHUCK, output Pt02)', 'Cap hopper and chute sensor (CAP_OK, input Pt05)', 'Clutch torque switch (TORQUE_OK, input Pt06)'] },
    // (step 6 Part 6e) the accumulation table between two machines: fixed on its frame from 1.20 m to 3.80 m
    accum: { name: 'Inline accumulation table, small', short: 'Small table', price: 26000, x: 1.2, min: 1.2, max: 1.2, point: 'table', fixed: true,
      does: 'A wide slat-chain table between the infeed belt and the outfeed belt, from 1.20 m to 3.80 m. While the outfeed backs up, bottles spread across it in a crowd; side guides funnel them back into single file at the discharge. It holds 40 bottles of 1 L or 60 of 500 mL, and a bottle takes about 4 s to cross it. It fills from the discharge back, so an eye over the table sees the crowd reach it at a certain count.',
      comes: ['Table drive M2 (TABLE, output Pt01)', 'Side guides and the discharge funnel'] },
    // (step 6 Part 6f) the checkweigher: its weigh belt is fixed on the frame from 1.60 m to 1.90 m; you place the weigh eye
    // and the pusher (the sorter: two pushers)
    checkw: { name: 'Checkweigher with a locked reject bin', short: 'Checkweigher', price: 24000, x: 1.6, min: 1.6, max: 1.6, point: 'weigh belt', fixed: true,
      does: 'A weigh belt on a load cell from 1.60 m to 1.90 m. The infeed spaces the bottles at least 30 cm apart, so only one is ever on the weigh belt; a bottle still sliding on weighs only part of its weight, and the scale settles in about 0.1 s. An encoder on the belt pulses every 5 cm. The pusher you mount pushes a bottle within 6 cm of it into the locked reject bin under it.',
      comes: ['Weigh belt load cell and transmitter (WEIGHT, 4-20 mA, Ch00)', 'Recipe selector on the HMI (SIZE_1L)', 'Belt encoder (ENC_PULSE, input Pt04)', 'Locked reject bin with its confirmation eye (PE_CONFIRM, Pt05), full eye (BIN_FULL, Pt06) and door switch (BIN_LOCKED, Pt08)', 'Air pressure switch on the pusher\'s supply (AIR_OK, Pt09)'] }
  };
  // The jobs (tags) of the machine maker's program that a device you place does. dev: what kind of device can do it.
  // what: the product the sensor looks at there. need: without it the machine can't do its job.
  const JOBS = {
    unscrambler: [{ tag: 'PE_BACKUP', dev: 'sense', what: 'empty', on: 'bottles have backed up to it', where: 'near the outfeed, where a queue would back up to', need: false,
      missing: 'the program can\'t tell when bottles back up at the outfeed (it still stops feeding when the belt stops).' }],
    rinser: [{ tag: 'PE_RINSE', dev: 'sense', what: 'empty', on: 'a bottle is in front of the air knife', where: 'at the air knife', need: true,
      missing: 'the air knife only blows while PE_RINSE sees a bottle, so it never blows.' }],
    filler: [{ tag: 'PE_FILL', dev: 'sense', what: 'empty', on: 'a bottle is in place under the fill valve', where: 'so a bottle stops centred under the valve', need: true,
      missing: 'the program never knows a bottle is under the valve, so it never fills.' }],
    capper: [{ tag: 'PE_CAP', dev: 'sense', what: 'full', on: 'a bottle is in place under the chuck', where: 'so a bottle stops centred under the chuck', need: true,
      missing: 'the program never knows a bottle is under the chuck, so it never caps.' }],
    blabeler: [{ tag: 'CAMERA', tags: ['PE_CAM', 'BAD'], dev: 'camera', on: 'checks the bottle in front of it', where: 'after the label head, on a pocket line', need: true,
      missing: 'nothing checks the bottles, so the bad ones go through.' },
    { tag: 'REJECT', dev: 'pusher', on: 'pushes a bad bottle off the belt', where: 'a whole number of pockets after the camera', need: true,
      missing: 'the REJECT output has no pusher on it, so bad bottles stay on the belt.' }],
    casepacker: [{ tag: 'GATE', dev: 'gate', on: 'holds the next bottle back once six have gone past', where: 'just before the count eye', need: true,
      missing: 'nothing holds the 7th bottle back while the robot packs six.' },
    { tag: 'PE_COUNT', dev: 'sense', what: 'labeled', on: 'a bottle goes past the gate', where: 'just after the gate', need: true,
      missing: 'nothing counts the bottles, so the gate never closes and the robot is never called.' },
    { tag: 'ZONE_FULL', dev: 'sense', what: 'labeled', on: 'the bottles have queued up to it', where: 'over the sixth bottle queued from the end stop', need: true,
      missing: 'the robot is only called when ZONE_FULL sees the queue, so it never packs.' }],
    palletizer: [{ tag: 'PE_PICK', dev: 'sense', what: 'case', on: 'a case is at the pick point', where: 'near the end of the belt', need: true,
      missing: 'the robot is only asked to pick when PE_PICK sees a case.' }],
    fillcap: [{ tag: 'PE_FILL', dev: 'sense', what: 'empty', on: 'a bottle is in place under the fill valve', where: 'so a bottle stops centred under the valve', need: true,
      missing: 'the program never knows a bottle is under the valve, so it never fills.' },
    { tag: 'PE_CAP', dev: 'sense', what: 'full', on: 'a bottle is in place under the chuck', where: 'so a bottle stops centred under the chuck', need: true,
      missing: 'the program never knows a bottle is under the chuck, so it never caps.' }],
    checkw: [{ tag: 'PE_WEIGH', dev: 'sense', what: 'full', on: 'a bottle is on the weigh belt in front of it', where: 'over the weigh belt, so the bottle is all the way on it and the scale has settled when the program weighs it, 0.1 s later', need: true,
      missing: 'the program never knows a bottle is on the weigh belt, so it never weighs one and nothing is rejected.' },
    { tag: 'REJECT', dev: 'pusher', on: 'pushes a bad bottle into the reject bin', where: 'past the weigh belt, within 75 cm of the weigh eye (16 encoder pulses)', need: true,
      missing: 'the REJECT output has no pusher on it, so bad bottles stay on the belt.' }],
    accum: [{ tag: 'PE_FULL', dev: 'sense', what: 'full', on: 'the crowd of bottles on the table has reached it', where: 'over the table, at the count where the machine before should stop', need: true,
      missing: 'the program never knows the table is full, so READY stays on and the machine before keeps pushing bottles into a full table.' },
    { tag: 'PE_LOW', dev: 'sense', what: 'full', on: 'bottles stand on the table near its discharge', where: 'over the table, near the discharge', need: false,
      missing: 'nothing tells the HMI that the table is (nearly) empty.' }]
  };
  // The machine maker's drawing: the stand-in's own devices (a line of these runs exactly like the bottling plant)
  const MAKER = {
    unscrambler: [['pe_clear', 'PE_BACKUP', 4.5]], rinser: [['pe_clear', 'PE_RINSE', 2.5]], filler: [['pe_clear', 'PE_FILL', 2.545]],
    capper: [['pe_clear', 'PE_CAP', 2.545]], blabeler: [['camera', 'CAMERA', 2.0], ['pusher', 'REJECT', 3.0]],
    casepacker: [['gate', 'GATE', 1.545], ['pe_clear', 'PE_COUNT', 1.7], ['pe_clear', 'ZONE_FULL', 2.48]], palletizer: [['pe_clear', 'PE_PICK', 4.6]],
    fillcap: [['pe_clear', 'PE_FILL', 1.645], ['pe_clear', 'PE_CAP', 3.345]],
    accum: [['pe_clear', 'PE_FULL', 1.5], ['pe_clear', 'PE_LOW', 3.6]],
    checkw: [['pe_clear', 'PE_WEIGH', 1.72], ['pusher', 'REJECT', 2.2]]
  };
  // (Part 6d) the monoblock: which head a job works at (the chuck for PE_CAP), and that head's point on a build
  const headX = (b, job) => (b.type === 'fillcap' && job === 'PE_CAP' ? b.head.x2 : b.head.x);
  const pointOf = (H, job) => (H.point2 && job === 'PE_CAP' ? H.point2 : H.point);
  const H0 = 0.125; // where a new sensor goes: 12.5 cm above the belt, on the body of both bottle sizes
  const TYPES = Object.keys(HEADS);

  // ---------- Faster heads (step 6 Part 4b) ----------
  // Each type has head models; the first is the stand-in's. An inline head (n valves or chucks, 21 cm apart) keeps its
  // belt running: the entry gate you place lets n bottles in, the exit pin (part of the head, 5 cm past valve 1) holds them
  // under the valves while they fill or get capped, then lets them out as the next n come in. head.x is valve 1, the one
  // nearest the outfeed; valve k is (k-1) x 21 cm further back. Its extra I/O goes on spare points of the same cards.
  const IP = 0.21, PIN = 0.05;
  const inlineHead = (type, n, o) => Object.assign({ id: (type === 'filler' ? 'v' : 'c') + n, n, inline: true, min: Math.round((1.0 + (n - 1) * IP) * 1000) / 1000, max: 4.2 }, o);
  const MODELS = {
    filler: [Object.assign({ id: 'v1', n: 1 }, HEADS.filler),
      inlineHead('filler', 2, { name: 'Inline net-weight filler, 2 valves', short: '2 valves', price: 46000, x: 3.0, point: 'fill valve 1',
        does: 'Two fill valves 21 cm apart, each over its own load cell. The belt keeps running: your entry gate lets two bottles in, the exit pin holds them under the valves while each fills to its weight, then lets them out while the next two come in. A valve only fills a bottle within 3 cm of it.',
        comes: ['Fill valves FILL1 and FILL2 (outputs Pt01, Pt08)', 'Load cells and weight transmitters WEIGHT1 and WEIGHT2 (4-20 mA, Ch00 and Ch01)', 'Exit pin OUT_GATE (output Pt03)', 'Recipe selector on the HMI (SIZE_1L)'] }),
      inlineHead('filler', 4, { name: 'Inline net-weight filler, 4 valves', short: '4 valves', price: 78000, x: 3.0, point: 'fill valve 1',
        does: 'Four fill valves 21 cm apart, each over its own load cell. The belt keeps running: your entry gate lets four bottles in, the exit pin holds them under the valves while each fills to its weight, then lets them out while the next four come in. A valve only fills a bottle within 3 cm of it.',
        comes: ['Fill valves FILL1 to FILL4 (outputs Pt01, Pt08, Pt09, Pt10)', 'Load cells and weight transmitters WEIGHT1 to WEIGHT4 (4-20 mA, Ch00 to Ch03)', 'Exit pin OUT_GATE (output Pt03)', 'Recipe selector on the HMI (SIZE_1L)'] })],
    capper: [Object.assign({ id: 'c1', n: 1 }, HEADS.capper),
      inlineHead('capper', 2, { name: 'Inline twin-chuck capper', short: '2 chucks', price: 39000, x: 3.0, point: 'chuck 1',
        does: 'Two capping chucks 21 cm apart. The belt keeps running: your entry gate lets two bottles in, the exit pin holds them while each chuck screws a cap on until its clutch says tight, then lets them out while the next two come in. A chuck only caps a bottle within 3 cm of it.',
        comes: ['Capping chucks CHUCK1 and CHUCK2 (outputs Pt01, Pt08)', 'Clutch torque switches TORQUE_OK1 and TORQUE_OK2 (inputs Pt04, Pt08)', 'Cap hopper and chute sensor (CAP_OK)', 'Exit pin OUT_GATE (output Pt03)'] })]
  };
  MODELS.accum = [Object.assign({ id: 'std', n: 1 }, HEADS.accum), Object.assign({}, HEADS.accum, { id: 'large', n: 1, name: 'Inline accumulation table, large', short: 'Large table', price: 41000,
    does: HEADS.accum.does.replace('40 bottles of 1 L or 60 of 500 mL', '100 bottles of 1 L or 150 of 500 mL').replace('A wide slat-chain table', 'A wider slat-chain table') })];
  // (Part 6f) the checkweigher, and the same machine as a two-way sorter: a second pusher takes the overweight bottles into
  // the rework bin, so pusher 1 only takes the underweight ones
  MODELS.checkw = [Object.assign({ id: 'std', n: 1 }, HEADS.checkw), Object.assign({}, HEADS.checkw, { id: 'sort', n: 2, name: 'Checkweigher with a two-way sorter', short: 'Two-way sorter', price: 31000,
    does: HEADS.checkw.does.replace('The pusher you mount pushes a bottle within 6 cm of it into the locked reject bin under it.', 'Pusher 1 pushes the underweight bottles into the locked reject bin; pusher 2 pushes the overweight ones into the rework bin beside it (they are safe to drink, but give drink away: QA decides). Each pushes a bottle within 6 cm of it.'),
    comes: HEADS.checkw.comes.map(x => x.replace('Locked reject bin', 'Locked reject and rework bins').replace('full eye (BIN_FULL, Pt06)', 'full eyes (BIN_FULL, Pt06)')),
    jobs: [JOBS.checkw[0], Object.assign({}, JOBS.checkw[1], { on: 'pushes an underweight bottle into the reject bin' }),
      { tag: 'REJECT2', dev: 'pusher', on: 'pushes an overweight bottle into the rework bin', where: 'past the weigh belt, within 75 cm of the weigh eye and at least 20 cm from pusher 1', need: true,
        missing: 'the REJECT2 output has no pusher on it, so the overweight bottles stay on the belt.' }],
    maker: [['pe_clear', 'PE_WEIGH', 1.72], ['pusher', 'REJECT', 2.2], ['pusher', 'REJECT2', 2.5]] })];
  for (const t of TYPES) if (!MODELS[t]) MODELS[t] = [Object.assign({ id: 'std', n: 1 }, HEADS[t])];
  const modelOf = (type, id) => (MODELS[type] || []).find(h => h.id === id) || (MODELS[type] || [])[0] || null;
  // the head of a build (its model, with its catalog data)
  const headOf = b => (b ? modelOf(b.type, b.head && b.head.m) : null);
  // where valve (chuck) k of a head at x is, and its exit pin
  const valveAt = (x, k) => r3(x - (k - 1) * IP);
  const pinAt = x => r3(x + PIN);
  // The jobs of an inline head's placed devices
  function inlineJobs(type, n) {
    const F = type === 'filler', w = F ? 'valve' : 'chuck', last = `${w} ${n}`;
    return [{ tag: 'IN_GATE', dev: 'gate', on: `holds the next bottle back once ${n} have gone past`, where: `just behind the bottle under ${last}`, need: true,
      missing: `nothing holds the next bottles back, so they keep coming in under the ${w}s.` },
    { tag: 'PE_COUNT', dev: 'sense', what: F ? 'empty' : 'full', on: 'a bottle goes past the entry gate', where: 'just after the entry gate', need: true,
      missing: 'nothing counts the bottles in, so the entry gate never closes and the head never starts.' },
    { tag: 'ZONE_FULL', dev: 'sense', what: F ? 'empty' : 'full', on: `the bottle under ${last} is in place`, where: `over ${last}, the last one`, need: true,
      missing: `the head only starts when ZONE_FULL sees the bottle under ${last}, so it never does.` },
    { tag: 'PE_OUT', dev: 'sense', what: 'full', on: 'a bottle goes out past the exit pin', where: '6 to 21 cm past the exit pin', need: true,
      missing: 'nothing counts the bottles out, so the exit pin stays down after the first ones and the next bottles run straight through.' }];
  }
  const isInline = b => !!(headOf(b) || {}).inline;
  const jobsFor = (H, type) => (H && H.inline ? inlineJobs(type, H.n) : (H && H.jobs) || JOBS[type] || []);
  const jobsOf = b => jobsFor(headOf(b), b && b.type);
  // The machine maker's drawing for an inline head at x: the gate 6 cm behind the last bottle, the count eye 15.5 cm
  // after it, the zone eye over the last valve, the out eye 15 cm past the exit pin
  function inlineMaker(n, x) {
    const vN = valveAt(x, n);
    return [['gate', 'IN_GATE', r3(vN - 0.105)], ['pe_clear', 'PE_COUNT', r3(vN + 0.05)], ['pe_clear', 'ZONE_FULL', vN], ['pe_clear', 'PE_OUT', r3(pinAt(x) + 0.15)]];
  }
  const fitsJob = (kind, j) => !!(DEVS[kind] && (j.dev === 'sense' ? DEVS[kind].sense : j.dev === kind));
  const r3 = v => Math.round(v * 1000) / 1000;
  const clamp = (v, lo, hi, d) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
  const X0 = 0.05, X1 = 4.95, HMIN = 0.02, HMAX = 0.6;

  // ---------- Builds ----------
  // m: a head model id (step 6 Part 4b); the stand-in's head is left out of the build
  function startBuild(type, m) {
    const H = modelOf(type, m); if (!H) return null;
    const b = { v: 1, type, head: { x: H.x }, dev: [] }; if (H !== MODELS[type][0]) b.head.m = H.id;
    if (H.x2 !== undefined) b.head.x2 = H.x2;
    return b;
  }
  function makerBuild(type, m) {
    const b = startBuild(type, m); if (!b) return null;
    const H = headOf(b), list = H.inline ? inlineMaker(H.n, H.x) : H.maker || MAKER[type];
    b.dev = list.map(([kind, job, x], i) => ({ id: i + 1, kind, job, x, h: DEVS[kind].sense ? H0 : 0 }));
    return b;
  }
  // A saved build, cleaned up: known kinds only, jobs only on a device that can do them (one device per job), inside the
  // frame (x 0.05..4.95 m, h 0.02..0.6 m above the belt), at most 16 devices, ids kept when they are good.
  function normBuild(b, type) {
    if (b && b.type && type && b.type !== type) return null; // a build for another machine
    type = (b && HEADS[b.type] ? b.type : null) || type;
    if (!HEADS[type]) return null;
    const H = modelOf(type, b && b.head && b.head.m), jobs = jobsFor(H, type);
    const num = v => (typeof v === 'number' ? v : NaN); // anything else in a save is missing
    const hx = b && b.head ? num(b.head.x) : NaN;
    const out = { v: 1, type, head: { x: r3(clamp(hx, H.min, H.max, H.x)) }, dev: [] };
    if (H !== MODELS[type][0]) out.head.m = H.id;
    // the monoblock's chuck: inside its range and at least gap2 past the valve (pushed on if the valve moved up to it)
    if (H.x2 !== undefined) { const lo = Math.max(H.min2, out.head.x + H.gap2); out.head.x2 = r3(clamp(b && b.head ? num(b.head.x2) : NaN, lo, H.max2, Math.max(H.x2, lo))); }
    const used = {}, ids = new Set(), list = b && Array.isArray(b.dev) ? b.dev.slice(0, 16) : [];
    let next = 1; list.forEach(d => { if (d && Number.isInteger(d.id) && d.id > 0) next = Math.max(next, d.id + 1); });
    for (const d of list) {
      const K = d && DEVS[d.kind]; if (!K) continue;
      const j = jobs.find(q => q.tag === d.job && fitsJob(d.kind, q));
      let job = j && !used[j.tag] ? j.tag : null; if (job) used[job] = 1;
      const id = Number.isInteger(d.id) && d.id > 0 && !ids.has(d.id) ? d.id : next++; ids.add(id);
      out.dev.push({ id, kind: d.kind, job, x: r3(clamp(num(d.x), X0, X1, H.x)), h: K.sense ? r3(clamp(num(d.h), HMIN, HMAX, H0)) : 0 });
    }
    return out;
  }
  const keyOf = b => JSON.stringify(normBuild(b));
  const clone = o => JSON.parse(JSON.stringify(o));

  // ---------- What a sensor sees ----------
  // Does a sensor of this kind, mounted h above the belt with its beam (or face) at line position a, see item b?
  function seesItem(kind, a, h, b) {
    if (b.kind === 'bottle') {
      const S = shape(b); if (h > S.H) return false;                    // mounted higher than the bottle
      const hw = h > S.body ? NECK : b.L / 2;                           // above the body it only sees the neck
      if (b.x - hw > a + 0.01 || b.x + hw < a - 0.01) return false;
      const labeled = b.label === 'good' || b.label === 'bad', onLabel = labeled && h >= S.lbl[0] && h <= S.lbl[1];
      if (kind === 'pe_clear' || kind === 'ultra') return true;
      if (kind === 'pe_diffuse') return onLabel;                        // light goes through clear plastic
      if (kind === 'pe_retro') return onLabel || Math.abs(a - (b.x - hw)) <= EDGE || Math.abs(a - (b.x + hw)) <= EDGE; // switches at the edges
      if (kind === 'prox_cap') return S.drink * Math.min(1, (b.fill || 0) / (b.size || 1000)) >= h + 0.01; // the drink, below its level
      return false;                                                    // inductive: no metal in a bottle
    }
    if (h > (b.H || CASE_H)) return false;
    if (b.x - b.L / 2 > a + 0.01 || b.x + b.L / 2 < a - 0.01) return false;
    return kind !== 'prox_ind';                                         // cardboard (and the drink inside) but no metal
  }
  function rawSees(s, d) {
    const a = s.lx(d.x);
    for (const b of s.line.items) if (b.state === 'belt' && seesItem(d.kind, a, d.h, b)) return true;
    return false;
  }
  // The build as the line engine uses it (one per station; slow sensors keep a little history)
  function runtime(build) {
    const b = normBuild(build); if (!b) return null;
    const dev = b.dev.map(d => Object.assign({}, d));
    const H = headOf(b);
    return {
      type: b.type, hx: b.head.x, hx2: b.head.x2, n: H.n, inline: !!H.inline, model: H.id, dev, build: b,
      devOf(job) { return dev.find(d => d.job === job) || null; },
      sense(s, job) { const d = this.devOf(job); return d ? this.state(s, d) : false; },
      // a device's output now: sensors by what they see (late ones lag), the camera while a bottle is in front of it,
      // the gate and pusher by their outputs
      state(s, d) {
        const K = DEVS[d.kind];
        if (d.kind === 'gate') return !!s.out[2];
        if (d.kind === 'pusher') return ((d.job === 'REJECT2' ? s.pusher2 : s.pusher) || 0) > 0.05;
        if (d.kind === 'camera') { const a = s.lx(d.x); return s.line.items.some(b => b.kind === 'bottle' && b.state === 'belt' && Math.abs(b.x - a) <= 0.03); }
        const raw = rawSees(s, d), lag = K.resp || 0;
        if (!lag) return raw;
        const t = s.line.t, q = (d.q = d.q || [[-1e9, false]]);
        if (q[q.length - 1][1] !== raw) q.push([t, raw]);
        let k = q.length - 1; while (k > 0 && q[k][0] > t - lag + 1e-9) k--;
        if (k > 0) q.splice(0, k);
        return q[0][1];
      }
    };
  }

  // ---------- Can this sensor see the product at its job? (the datasheet's answer, for hints and test results) ----------
  const cm = v => { const c = Math.abs(v) * 100; return (c < 10 && Math.round(c * 10) % 10 ? c.toFixed(1) : Math.round(c)) + ' cm'; };
  const fmtM = v => (Math.round(v * 1000) % 10 ? v.toFixed(3) : v.toFixed(2)) + ' m'; // 2.545 m stays 2.545 m
  function verdict(kind, h, what, sizes) {
    const no = why => ({ ok: false, why }), yes = why => ({ ok: true, why: why || '' });
    if (!DEVS[kind] || !DEVS[kind].sense) return yes();
    if (what === 'case') {
      if (kind === 'prox_ind') return no('An inductive prox only sees metal; a cardboard case is invisible to it.');
      if (h > CASE_H) return no(`It is ${cm(h)} up, higher than a case (34 cm): the beam goes over it.`);
      return kind === 'ultra' ? yes('It switches about 40 ms late.') : yes();
    }
    for (const sz of sizes) { const S = SHAPE[sz]; if (h > S.H) return no(`It is ${cm(h)} up, higher than a ${SZ[sz]} bottle (${cm(S.H)} tall): the beam goes over it.`); }
    if (kind === 'prox_ind') return no('An inductive prox only sees metal. A plastic bottle is invisible to it.');
    if (kind === 'pe_clear') return yes();
    if (kind === 'ultra') return yes('It sees every bottle, but switches about 40 ms late: at 0.8 m/s a bottle moves 3.2 cm first.');
    if (kind === 'prox_cap') {
      if (what === 'empty') return no('A capacitive prox set for liquid ignores an empty bottle: there is no drink in it yet.');
      const low = Math.min(...sizes.map(sz => SHAPE[sz].drink)), lz = sizes.find(sz => SHAPE[sz].drink === low);
      return h > low - 0.01 ? no(`It is ${cm(h)} up, above the drink in a ${SZ[lz]} bottle (${cm(low)} deep).`) : yes();
    }
    if (what === 'labeled') {
      const bad = sizes.find(sz => h < SHAPE[sz].lbl[0] || h > SHAPE[sz].lbl[1]);
      if (bad === undefined) return yes();
      const L = SHAPE[bad].lbl, where = `${h < L[0] ? 'below' : 'above'} the label of a ${SZ[bad]} bottle (${cm(L[0])} to ${cm(L[1])} up)`;
      return kind === 'pe_diffuse' ? no(`It is aimed ${where}, where the clear plastic lets its light through.`)
        : no(`It is aimed ${where}: off the label it only switches at the two edges of the clear bottle, twice per bottle.`);
    }
    if (kind === 'pe_diffuse') return no('A diffuse eye waits for its light to bounce back. Light goes straight through a clear bottle.');
    return no('A clear bottle hardly dims the beam of a standard retro-reflective eye: it only switches at the two edges of the bottle, twice per bottle.');
  }
  // the sizes the job runs, 1 L first
  function sizesOf(f) { return !f || f.size === 'both' ? [1000, 500] : [f.size === '500' ? 500 : 1000]; }

  // ---------- Measurements on the drawing (live in the builder) ----------
  // Where a bottle's centre stops when the belt stops on this eye: its front edge (or its neck, if the eye is above the
  // body) trips the beam about 1 cm early; the bottle then moves on for about half a 10 ms scan, and for the sensor's
  // lag if it is a slow one.
  function stopAt(d, size) {
    const S = SHAPE[size], hw = d.h > S.body ? NECK : 0.045;
    return d.x - hw - 0.01 + 0.004 + (DEVS[d.kind].resp || 0) * V;
  }
  // The bottles queued against the case packer's end stop: centres, the first one nearest the stop
  const queue = hx => [0, 1, 2, 3, 4, 5, 6].map(k => hx - 0.005 - 0.045 - k * 0.17);
  const ORD = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th'];
  // Notes per device: { [id]: { ok: true|false|null, text } }, plus the job list
  // An inline head's devices (step 6 Part 4b): the gate just behind the last bottle, the count eye within one bottle
  // after it, the zone eye over the last bottle, the out eye 6 to 21 cm past the exit pin
  function inlineNote(b, d, by) {
    const H = headOf(b), n = H.n, w = b.type === 'filler' ? 'valve' : 'chuck', vN = valveAt(b.head.x, n), pin = pinAt(b.head.x);
    const spots = []; for (let k = 1; k <= n; k++) spots.push(valveAt(b.head.x, k));
    if (d.job === 'IN_GATE' || d.job === 'PE_COUNT') {
      const g = by('IN_GATE'), e = by('PE_COUNT');
      if (g && g.x > vN - 0.05) { const fit = spots.filter(v => v - 0.045 >= g.x).length;
        return { ok: false, text: `The gate is not behind the bottle under ${w} ${n} (its back edge is at ${fmtM(vN - 0.045)}): only ${fit} bottle${fit === 1 ? '' : 's'} fit between it and the exit pin.` }; }
      if (g && e) { const gap = e.x - g.x, ok = gap > 0.005 && gap <= IP + 0.01;
        return { ok, text: gap <= 0.005 ? `The gate is not before the count eye: the ${ORD[n - 1]} bottle is counted before it reaches the gate, so the gate holds it back.` : gap > IP + 0.01 ? `The count eye is ${cm(gap)} after the gate, more than one bottle: the next bottle is past the gate before the ${ORD[n - 1]} is counted.` : `The count eye is ${cm(gap)} after the gate pin: the ${ORD[n - 1]} bottle is past the gate when it is counted, the next one is still behind it.` }; }
      return { ok: null, text: d.job === 'IN_GATE' ? 'Its pin holds the bottle whose front edge reaches it.' : 'Counts each bottle that goes past.' };
    }
    if (d.job === 'ZONE_FULL') {
      const k = spots.findIndex(v => Math.abs(d.x - v) <= 0.055);
      if (k === n - 1) return { ok: true, text: `Over the bottle under ${w} ${n}: it sees the zone full when all ${n} are in.` };
      if (k >= 0) return { ok: null, text: `Over the bottle under ${w} ${k + 1}: it sees the zone full when only ${k + 1} ${k ? 'are' : 'is'} in. The program waits 0.3 s, so the rest must be close behind.` };
      if (d.x < vN) return { ok: false, text: `Behind the bottle under ${w} ${n} (at ${fmtM(vN)}): the bottles never reach it.` };
      return { ok: false, text: d.x > pin ? 'Past the exit pin: it never sees the bottles under the head.' : `Between two ${w}s: the gap between two bottles is under it.` };
    }
    if (d.job === 'PE_OUT') {
      const o = d.x - pin;
      if (o <= 0) return { ok: false, text: 'It is not past the exit pin: it sees the bottles waiting there and counts them before they are let out.' };
      if (o < 0.06) return { ok: false, text: `Only ${cm(o)} past the exit pin: when it counts the last bottle out, that bottle is still over the pin.` };
      if (o > 0.21) return { ok: false, text: `${cm(o)} past the exit pin, more than 21 cm: the next bottle gets past the pin before it comes up again.` };
      return { ok: true, text: `${cm(o)} past the exit pin: the last bottle is clear of the pin when it is counted out, the next one is still behind it.` };
    }
    return { ok: null, text: '' };
  }
  // (Part 6f) the checkweigher's weigh eye: where the bottle is when the program weighs it, 0.1 s after the eye sees its
  // front edge (plus the eye's lag). It must be all the way on the weigh belt, and have been for a moment (the scale settles).
  function weighNote(d) {
    const CW = BT().CW, c = d.x - 0.055 + (DEVS[d.kind].resp || 0) * V + CW.SETTLE / 1000 * V, back = c - 0.045, front = c + 0.045;
    const on = back - CW.W0, off = CW.W1 - front;
    if (on < 0.015) return { ok: false, text: `When the program weighs a bottle (0.1 s after this eye sees it), ${on < 0 ? `its back edge is still ${cm(on)} short of the weigh belt: it weighs only part of its weight` : 'it has only just got all the way onto the weigh belt: the scale has not settled'}. Move the eye further on.` };
    if (off < -0.015) return { ok: false, text: `When the program weighs a bottle (0.1 s after this eye sees it), its front edge is already ${cm(off)} past the end of the weigh belt (${fmtM(CW.W1)}): it weighs only part of its weight. Move the eye back.` };
    const tight = on < 0.03 || off < 0;
    return { ok: tight ? null : true, text: `When the program weighs a bottle (0.1 s after this eye sees it), it is all on the weigh belt: its back edge ${cm(on)} past the start, its front edge ${off >= 0 ? cm(off) + ' short of the end' : 'just at the end'}.${tight ? ' That is close: the reading may be a little light.' : ''}` };
  }
  // and a pusher: how many encoder pulses after the weighing the program pushes, and that it is past the weigh belt
  function pushNote(b, d) {
    const CW = BT().CW, e = b.dev.find(x => x.job === 'PE_WEIGH'), reg = d.job === 'REJECT2' ? 'TRACK2' : 'TRACK';
    if (d.x < CW.W1 + 0.05) return { ok: false, text: `It is over the weigh belt (that runs to ${fmtM(CW.W1)}): a pusher there knocks the bottles while they are weighed. Mount it past ${fmtM(CW.W1 + 0.05)}.` };
    if (!e) return { ok: null, text: 'Put the weigh eye on first: the program counts encoder pulses from the weighing to the pusher.' };
    const n = (d.x - hitMid(e)) / ENC, k = Math.round(n);
    if (n < 0.5) return { ok: false, text: 'It is too close after the weigh eye: a bottle reaches it before it has been weighed.' };
    if (k > 15) return { ok: false, text: `It is ${k} encoder pulses after the weighing; the shift register only holds 16 bits (it can push at most 15 pulses, 75 cm, on).` };
    const o = b.dev.find(x => x.id !== d.id && (x.job === 'REJECT' || x.job === 'REJECT2'));
    if (o && Math.abs(o.x - d.x) < 0.2) return { ok: false, text: `It is only ${cm(o.x - d.x)} from the other pusher: their two bins need 20 cm.` };
    return { ok: true, text: `${k} encoder pulses (${k * 5} cm) after the weighing: the program pushes when the bad bit reaches ${reg}.${k}, with the bottle within 4.5 cm of the pusher.` };
  }
  function measure(build, f) {
    const b = normBuild(build), T = b.type, H = headOf(b), out = {}, sizes = sizesOf(f), JB = jobsOf(b);
    const by = tag => b.dev.find(d => d.job === tag);
    for (const d of b.dev) {
      if (!d.job) { out[d.id] = { ok: null, text: 'Spare: no job, so it is not wired to the PLC.' }; continue; }
      if (H.inline) out[d.id] = inlineNote(b, d, by);
      else if ((T === 'filler' || T === 'capper' || T === 'fillcap') && (d.job === 'PE_FILL' || d.job === 'PE_CAP')) {
        const offs = sizes.map(sz => stopAt(d, sz) - headX(b, d.job)), worst = offs.reduce((m, o) => (Math.abs(o) > Math.abs(m) ? o : m), 0);
        const ok = Math.abs(worst) <= 0.025, pnt = pointOf(H, d.job);
        out[d.id] = { ok, text: `A bottle stops with its centre ${cm(worst)} ${worst < 0 ? 'before' : 'past'} the ${pnt}${sizes.length > 1 ? ' (worst size)' : ''}. The ${pnt} only works within 3 cm.` };
      } else if (T === 'rinser' && d.job === 'PE_RINSE') {
        const off = d.x - b.head.x; out[d.id] = { ok: Math.abs(off) <= 0.05, text: `It is ${cm(off)} ${off < 0 ? 'before' : 'past'} the air knife. The knife rinses a bottle within 6 cm of it.` };
      } else if (T === 'casepacker' && d.job === 'ZONE_FULL') {
        const q = queue(b.head.x); let k = q.findIndex(c => Math.abs(d.x - c) <= 0.055);
        if (k === 5) out[d.id] = { ok: true, text: 'Over the 6th bottle queued from the end stop: it sees the queue when all six are there.' };
        else if (k >= 0) out[d.id] = { ok: null, text: `Over the ${ORD[k]} bottle queued from the end stop: it sees the queue when only ${k + 1} are there. The program waits 0.4 s, so the rest must be close behind.` };
        else if (d.x < q[5]) out[d.id] = { ok: false, text: `Behind the 6th bottle queued from the end stop (at ${fmtM(q[5])}): six bottles never reach it.` };
        else out[d.id] = { ok: false, text: 'Between two queued bottles: the gap between them never covers it steadily.' };
      } else if (T === 'casepacker' && (d.job === 'GATE' || d.job === 'PE_COUNT')) {
        const g = by('GATE'), e = by('PE_COUNT');
        if (g && e) { const gap = e.x - g.x, ok = gap > 0.005 && gap <= 0.17;
          out[d.id] = { ok, text: gap <= 0.005 ? 'The gate is not before the count eye: a bottle is counted before it reaches the gate, so the 6th is held back.' : gap > 0.17 ? `The count eye is ${cm(gap)} after the gate, more than one bottle: the 7th bottle is past the gate before the 6th is counted.` : `The count eye is ${cm(gap)} after the gate pin: the 6th bottle is past the gate when it is counted, the 7th is still behind it.` }; }
        else out[d.id] = { ok: null, text: d.job === 'GATE' ? 'Its pin holds the bottle whose front edge reaches it.' : 'Counts each bottle that goes past.' };
      } else if (T === 'blabeler' && d.job === 'CAMERA') {
        const off = d.x - Math.round(d.x / PITCH) * PITCH, lbl = b.head.x;
        if (d.x < lbl + 0.05) out[d.id] = { ok: false, text: `It is before the label head (at ${fmtM(lbl)}): it would see bottles with no label yet.` };
        else out[d.id] = { ok: Math.abs(off) <= 0.025, text: Math.abs(off) <= 0.005 ? `On pocket line ${Math.round(d.x / PITCH)} (every 25 cm from the infeed).` : `${cm(off)} off pocket line ${Math.round(d.x / PITCH)}: the bottles sit on the pocket lines when the screw pulses.` };
      } else if (T === 'blabeler' && d.job === 'REJECT') {
        const cam = by('CAMERA');
        if (!cam) out[d.id] = { ok: null, text: 'Put the camera on first: the program counts pockets from the camera to the pusher.' };
        else { const n = (d.x - cam.x) / PITCH, k = Math.round(n), off = (n - k) * PITCH;
          out[d.id] = n < 0.5 ? { ok: false, text: 'It is not after the camera: a bottle would reach it before it has been checked.' }
            : k > 15 ? { ok: false, text: 'It is more than 15 pockets after the camera; the shift register only holds 16.' }
              : { ok: off > -0.02 && off < 0.07, text: `${k} pockets after the camera${Math.abs(off) > 0.005 ? `, ${cm(off)} ${off < 0 ? 'short of' : 'past'} the pocket line` : ''}. The program pushes when the bottle's bit reaches ${k}.` }; }
      } else if (T === 'accum' && d.job === 'PE_FULL') {
        // (Part 6e) the count the crowd reaches it at, for each bottle size the job makes
        const r = sizes.map(sz => fullAt(b, d.x, sz)), bad = r.find(x => x.ok === false), soft = r.find(x => x.ok === null);
        out[d.id] = bad ? { ok: false, text: bad.text.replace(/^./, c => c.toUpperCase()) } : soft ? { ok: null, text: soft.text } : { ok: true, text: `READY goes off at about ${r.map(x => `${x.n} of ${x.C} bottles (${SZ[x.sz]})`).join(', ')}. The program waits 1 s before it turns READY off.` };
      } else if (T === 'checkw' && d.job === 'PE_WEIGH') out[d.id] = weighNote(d);
      else if (T === 'checkw' && (d.job === 'REJECT' || d.job === 'REJECT2')) out[d.id] = pushNote(b, d);
      else if (T === 'accum' && d.job === 'PE_LOW') {
        const TB = BT().TBL; out[d.id] = { ok: d.x >= TB.IN && d.x <= TB.OUT ? null : false, text: d.x >= TB.IN && d.x <= TB.OUT ? 'Over the table: OFF once the crowd no longer reaches it.' : 'Off the table: it sees bottles going past, not the table.' };
      } else out[d.id] = { ok: null, text: '' };
      // what the sensor can see at its job (only a datasheet note: the test is the judge)
      if (DEVS[d.kind].sense) { const j = JB.find(q => q.tag === d.job), v = verdict(d.kind, d.h, j.what, sizes); out[d.id].sees = v; }
    }
    const jobs = JB.map(j => { const d = by(j.tag); return { tag: j.tag, need: j.need, dev: d || null, text: d ? `${DEVS[d.kind].short} at ${fmtM(d.x)}` : (j.need ? 'Nothing does this yet' : 'Nothing (optional)') }; });
    // brackets in the same spot
    const clash = [];
    b.dev.forEach((d, i) => b.dev.slice(i + 1).forEach(e => { if (Math.abs(d.x - e.x) < 0.03 && (!DEVS[d.kind].sense || !DEVS[e.kind].sense || Math.abs(d.h - e.h) < 0.04)) clash.push([d.id, e.id]); }));
    return { dev: out, jobs, clash, ready: jobs.every(j => !j.need || j.dev) && !clash.length };
  }

  // ---------- The machine maker's program, I/O and price ----------
  function rejectBit(b) {
    const cam = b.dev.find(d => d.job === 'CAMERA'), pu = b.dev.find(d => d.job === 'REJECT');
    return cam && pu ? Math.max(1, Math.min(15, Math.round((pu.x - cam.x) / PITCH))) : 4;
  }
  // (Part 6f) the checkweigher: a bad bottle's centre is 4.5 to 8.5 cm past the weigh eye (plus the eye's lag) when the
  // pusher hits it with the bad bit in TRACK.0, and 5 cm further for each encoder pulse after that. The program pushes at
  // the bit that puts the pusher nearest the middle of that.
  const CW_HIT = [0.045, 0.085], ENC = 0.05;
  const hitMid = e => e.x + (DEVS[e.kind].resp || 0) * V + (CW_HIT[0] + CW_HIT[1]) / 2;
  function weighBit(b, job) {
    const e = b.dev.find(d => d.job === 'PE_WEIGH'), pu = b.dev.find(d => d.job === job);
    if (!e || !pu) return job === 'REJECT2' ? 15 : 8;
    return Math.max(1, Math.min(15, Math.round((pu.x - hitMid(e)) / ENC)));
  }
  function vendorProgram(build) {
    const b = normBuild(build); if (!b) return null;
    return BT().program(b.type, b.type === 'blabeler' ? { bit: rejectBit(b) } : b.type === 'checkw' ? { n: headOf(b).n, bit: weighBit(b, 'REJECT'), bit2: weighBit(b, 'REJECT2') } : { n: headOf(b).n });
  }
  // The I/O map: the stand-in's addresses, with what is really there on your build
  function ioFor(build) {
    const b = normBuild(build), io = clone(BT().ioFor(b.type, headOf(b).n));
    for (const j of jobsOf(b)) {
      const d = b.dev.find(x => x.job === j.tag), K = d && DEVS[d.kind];
      for (const tag of j.tags || [j.tag]) {
        const a = Object.keys(io).find(k => io[k].tag === tag); if (!a) continue;
        const what = tag === 'BAD' ? 'ON when the bottle in front of it is bad (fill, cap or label)' : tag === 'PE_CAM' ? 'ON while a bottle is in front of it' : (a[0] === 'O' ? '' : 'ON when ') + j.on;
        io[a] = Object.assign({}, io[a], { desc: d ? `${K.name} at ${fmtM(d.x)}${K.sense ? ', ' + cm(d.h) + ' up' : ''}: ${what}` : 'Nothing on your build does this job' });
      }
    }
    return io;
  }
  function price(build) {
    const b = normBuild(build), H = headOf(b);
    const lines = [[FRAME.name, FRAME.price], [H.name, H.price]].concat(b.dev.map(d => [DEVS[d.kind].name + (d.job ? ' (' + d.job + ')' : ' (spare)'), DEVS[d.kind].price]));
    return { lines, total: lines.reduce((s, l) => s + l[1], 0) };
  }
  const money = v => '$' + Math.round(v).toLocaleString('en-US');

  // ---------- Commissioning: run your build on a bench with the maker's program ----------
  const bottle = (size, extra) => Object.assign({ kind: 'bottle', L: 0.09, size, fill: 0, rinsed: true, capped: false, capTight: false, label: null }, extra || {});
  // What comes in, and how close together, as on the line: bottles queue up before the filler and the capper, come
  // one per timing-screw pocket from the labeler to the case packer, and well apart elsewhere. [pitch m, item]
  const FEED = {
    rinser: [0.6, sz => () => bottle(sz, { rinsed: false })],
    filler: [0.15, sz => () => bottle(sz)],
    capper: [0.15, sz => () => bottle(sz, { fill: sz })],
    fillcap: [0.15, sz => () => bottle(sz)],
    // (Part 6e) full, capped bottles 1 m apart (48 a minute), from a machine before that stops while READY is off
    accum: [1.0, sz => () => bottle(sz, { fill: sz, capped: true, capTight: true }), true],
    blabeler: [0.3, sz => n => bottle(sz, { fill: n % 5 === 0 ? Math.round(sz * 0.7) : sz, capped: true, capTight: true })],
    // (Part 6f) every 7th bottle underfilled, every 11th overfilled, the rest a little either side of the size
    checkw: [0.5, sz => n => bottle(sz, { fill: n % 7 === 3 ? Math.round(sz * 0.94) : n % 11 === 6 ? Math.round(sz * 1.075) : sz + ((n * 37) % 21 - 10) * sz / 1000, capped: true, capTight: true })],
    casepacker: [0.25, sz => () => bottle(sz, { fill: sz, capped: true, capTight: true, label: 'good' })],
    palletizer: [1.3, sz => () => ({ kind: 'case', L: 0.5, n: 6, good: true, size: sz })]
  };
  function bench(b, size) {
    const B = BT(), T = b.type, fd = FEED[T];
    const line = new (PK().Line)([T], { v: B.B.V, gap: B.B.GAP, ideal: B.B.IDEAL_S, goodCase: x => x.kind === 'case' && x.good });
    line.size = size;
    const s = line.stations[0];
    s.dsHold = false; s.bench = line; s.build = runtime(b); s.outItems = [];
    if (T === 'filler' || T === 'fillcap' || T === 'checkw') s.sizeSel = size;
    if (T === 'checkw') s.holdOnBad = true; // (Part 6f) the next machine stops once with a bad bottle on its way to the pusher
    const mv = line.move.bind(line); let acc = 0, n = 0;
    line.move = dt => {
      // the infeed: the next product once the belt has moved a pitch and the infeed is clear
      if (fd && s.v > 0 && !s.noFeed && (!fd[2] || s.readyOut)) {
        acc += s.v * dt; const pr = fd[1](size)(n + 1), L = pr.L;
        if (acc >= fd[0] && !line.items.some(x => x.state === 'belt' && x.x - x.L / 2 < s.x0 + L + 0.005)) { acc = 0; n++; line.newItem(s.x0 + L / 2, pr); }
      }
      mv(dt);
      // the end of the bench takes the product away (the palletizer is the real end)
      if (T !== 'palletizer') { for (const x of line.items) if (x.state === 'belt' && x.x + x.L / 2 > s.x1 - 0.06 && s.dsReady() && s.v > 0) { x.state = 'gone'; x.outT = line.t; s.outItems.push(x); } line.items = line.items.filter(x => x.state !== 'gone'); }
    };
    return s;
  }
  const start = [{ t: 0.5, set: { 0: true } }, { t: 0.8, set: { 0: false } }];
  const outB = s => s.outItems.filter(x => x.kind === 'bottle');
  // Per type: seconds, script, the checks ([ok, passed text, failed text]), and what the rate counts
  const TESTS = {
    unscrambler: { seconds: 55, script: start.concat([{ t: 15, prop: { dsHold: true } }, { t: 35, prop: { dsHold: false } }]), unit: 'bottles', holds: [[15, 37]],
      checks: s => [[s.fed >= 25, `${s.fed} bottles stood up and fed`, `Only ${s.fed} bottles were fed in 55 s.`],
        [s.spills === 0, 'No bottles spilled while the rinser was stopped for 20 s', `${s.spills} bottles spilled onto the floor.`]],
      count: s => s.fed, outs: s => s.fed },
    rinser: { seconds: 40, script: start, unit: 'bottles',
      checks: s => { const o = outB(s), un = o.filter(x => !x.rinsed).length; return [[o.length >= 20, `${o.length} bottles came through`, `Only ${o.length} bottles came through in 40 s.`], [o.length ? un === 0 : null, 'Every bottle rinsed', `${un} of ${o.length} bottles went on without being rinsed.`, 'No bottles to check for a rinse']]; },
      note: s => (s.runT ? `The air knife was on ${Math.round(s.airT / s.runT * 100)}% of the running time.` : ''), count: s => outB(s).length },
    filler: { seconds: 60, script: start, unit: 'bottles',
      checks: s => { const o = outB(s), bad = o.filter(x => !BT().fillOK(x)); return [[o.length >= 12, `${o.length} bottles came through`, `Only ${o.length} bottles came through in 60 s.`],
        [o.length ? bad.length === 0 : null, 'Every bottle within 3% of its size', `${bad.length} of ${o.length} bottles were filled wrong, for example ${bad.slice(0, 3).map(x => Math.round(x.fill) + ' g').join(', ')}.`, 'No bottles to weigh'],
        [s.spilled === 0, 'No drink spilled', `The valve opened with no bottle under it: ${Math.round(s.spilled / 1000 * 10) / 10} kg of drink on the floor.`]]; },
      count: s => outB(s).length },
    capper: { seconds: 40, script: start, unit: 'bottles',
      checks: s => { const o = outB(s), un = o.filter(x => !x.capped).length, lo = o.filter(x => x.capped && !x.capTight).length;
        return [[o.length >= 10, `${o.length} bottles came through`, `Only ${o.length} bottles came through in 40 s.`], [o.length ? un === 0 : null, 'No bottle left without a cap', `${un} of ${o.length} bottles left with no cap.`, 'No bottles to check for a cap'], [o.length - un ? lo === 0 : null, 'Every cap tight', `${lo} bottles left with a loose cap.`, 'No caps to check']]; },
      count: s => outB(s).length },
    blabeler: { seconds: 50, script: start, unit: 'bottles',
      checks: s => { const o = outB(s), bad = o.filter(x => BT().camBad(x)).length, n = o.length + s.rejBad + s.rejGood;
        return [[n >= 30, `${n} bottles labeled and inspected`, `Only ${n} bottles came through in 50 s.`], [n ? bad === 0 : null, 'No bad bottle got through', `${bad} bad bottles got past the pusher.`, 'No bottles to inspect'], [n ? s.rejGood === 0 : null, 'No good bottle rejected', `${s.rejGood} good bottles were pushed off.`, 'No bottles to inspect']]; },
      count: s => outB(s).length + s.rejBad + s.rejGood, outs: s => s.outItems.length + s.rejBad + s.rejGood },
    casepacker: { seconds: 60, script: start, unit: 'bottles',
      checks: s => { const cs = s.outItems.filter(x => x.kind === 'case'), wrong = cs.filter(x => x.n !== 6);
        return [[cs.length >= 4, `${cs.length} cases packed`, `Only ${cs.length} cases were packed in 60 s.`], [cs.length ? wrong.length === 0 : null, 'Every case has 6 bottles', `Cases went out with ${wrong.slice(0, 6).map(x => x.n).join(', ')} bottles.`, 'No cases to count']]; },
      count: s => s.outItems.filter(x => x.kind === 'case').reduce((a, x) => a + x.n, 0), per: 6 },
    // (Part 6d) the monoblock: the filler's checks and the capper's on one bench
    fillcap: { seconds: 60, script: start, unit: 'bottles',
      checks: s => { const o = outB(s), bad = o.filter(x => !BT().fillOK(x)), un = o.filter(x => !x.capped).length, lo = o.filter(x => x.capped && !x.capTight).length;
        return [[o.length >= 10, `${o.length} bottles came through`, `Only ${o.length} bottles came through in 60 s.`],
          [o.length ? bad.length === 0 : null, 'Every bottle within 3% of its size', `${bad.length} of ${o.length} bottles were filled wrong, for example ${bad.slice(0, 3).map(x => Math.round(x.fill) + ' g').join(', ')}.`, 'No bottles to weigh'],
          [o.length ? un === 0 : null, 'No bottle left without a cap', `${un} of ${o.length} bottles left with no cap.`, 'No bottles to check for caps'],
          [o.length ? lo === 0 : null, 'Every cap tight', `${lo} of ${o.length} caps went on loose.`, 'No bottles to check for caps'],
          [s.spilled === 0, 'No drink spilled', `The valve opened with no bottle under it: ${Math.round(s.spilled / 1000 * 10) / 10} kg of drink on the floor.`]]; },
      count: s => outB(s).length },
    // (Part 6e) the table: the next machine stops for 80 s; the table takes what the machine before still makes, READY goes
    // off once (or a few times) when it is full, nothing falls over, and it gives every bottle back, in order
    accum: { seconds: 130, script: start.concat([{ t: 10, prop: { dsHold: true } }, { t: 90, prop: { dsHold: false } }]), unit: 'bottles', holds: [[10, 92]],
      checks: s => { const o = outB(s), ord = o.every((x, i) => !i || x.id > o[i - 1].id), C = BT().DEFS.accum.cap(s);
        return [[s.tookHeld >= Math.min(15, C / 2), `The table took ${s.tookHeld} bottles while the next machine was stopped`, s.tookHeld ? `The table took only ${s.tookHeld} bottles while the next machine was stopped for 80 s.` : 'The table took no bottles while the next machine was stopped.'],
          [s.tipped === 0, 'No bottle fell over', `${s.tipped} bottles fell over: the table was full and READY stayed on, so the machine before kept pushing.`],
          [s.rdyN <= 6, `READY changed ${s.rdyN} times`, `READY switched ${s.rdyN} times as the bottles flickered under PE_FULL.`],
          [o.length >= 30 && ord, `${o.length} bottles came out, in order`, o.length < 30 ? `Only ${o.length} bottles came out.` : 'The bottles came out in the wrong order.'],
          [s.tq.length <= 8, `The table emptied to ${s.tq.length} bottles once the next machine ran again`, `${s.tq.length} bottles are still on the table 40 s after the next machine started again.`]]; },
      count: s => outB(s).length },
    // (Part 6f) the checkweigher: the next machine stops for 4 s with a bad bottle on its way to the pusher; every bad bottle
    // goes into its bin and no good one does; at 38 s the pusher's valve sticks, and the belt must stop after the miss
    checkw: { seconds: 48, script: start.concat([{ t: 38, prop: { stuck: true } }]), unit: 'bottles', holds: [[12, 24]],
      checks: s => { const n = s.weighed, srt = BT().DEFS.checkw.sorter(s), pre = s.missT === null || s.missT >= 38;
        return [[n >= 30, `${n} bottles weighed`, `Only ${n} bottles were weighed in 48 s.`],
          [s.holdT !== null, 'The next machine stopped for 4 s with a bad bottle on its way to the pusher', 'The next machine never stopped with a bad bottle between the scale and the pusher.'],
          [n ? pre : null, srt ? 'Every bad bottle went into a bin' : 'Every bad bottle was pushed into the bin', 'A bad bottle got past the pusher before it stuck.', 'No bottles to check'],
          [n ? s.rejGood === 0 : null, 'No good bottle rejected', `${s.rejGood} good bottle${s.rejGood > 1 ? 's were' : ' was'} pushed into the bin.`, 'No bottles to check'],
          srt ? [n ? s.wrongBin === 0 : null, 'Underweight bottles in the reject bin, overweight ones in the rework bin', `${s.wrongBin} bottle${s.wrongBin > 1 ? 's' : ''} went into the wrong bin.`, 'No bottles to check'] : null,
          [s.missT !== null ? !!s.stopAfterMiss : null, 'With the pusher stuck, the belt stopped after the missed reject', 'The pusher stuck at 38 s and the belt kept running: nothing proved the push.', 'No bad bottle reached the stuck pusher']].filter(Boolean); },
      count: s => s.weighed, outs: s => s.weighed },
    palletizer: { seconds: 100, script: start, unit: 'bottles',
      checks: s => { const st = s.line.stats; return [[st.pallets >= 1, `${st.pallets} full pallet${st.pallets === 1 ? '' : 's'} sent out`, 'No full pallet was sent out in 100 s.'], [st.dropped === 0, 'No cases on the floor', `${st.dropped} cases ended up on the floor.`]]; },
      count: s => s.line.stats.onPallet * 6, outs: s => s.line.stats.onPallet, per: 6 }
  };

  // (Part 6e) the table's full mark: an eye over the table at x sees the crowd reach it at this many bottles of C
  function fullAt(b, x, size) {
    const TB = BT().TBL, H = headOf(b), C = TB.CAP[H.id === 'large' ? 'large' : 'small'][size === 500 ? 500 : 1000];
    if (x < TB.IN || x > TB.OUT) return { ok: false, n: null, C, text: `it is at ${fmtM(x)}, off the table (the table runs from ${fmtM(TB.IN)} to ${fmtM(TB.OUT)}): it sees the bottles going past one at a time, not the table filling up.` };
    const n = Math.round(C * (TB.OUT - x) / (TB.OUT - TB.IN));
    if (n >= C - 1) return { ok: null, n, C, text: `READY goes off at about ${n} of ${C} bottles (${SZ[size]}), with the table already full: the bottles still on the infeed belt have nowhere to go.` };
    if (n < C / 4) return { ok: false, n, C, text: `READY goes off at about ${n} of ${C} bottles (${SZ[size]}): the machine before stops when the table has hardly started to fill, so it buffers almost nothing.` };
    return { ok: true, n, C, sz: size, text: `READY goes off at about ${n} of ${C} bottles (${SZ[size]}).` };
  }
  // One bench run: the PLC scans every 10 ms like on the line. A monitor watches each sensor (how often it switched, how
  // many products went past it) and the head (where the bottle was when the valve or chuck opened) for the explanations.
  function benchRun(b, size, opts) {
    const T = b.type, test = TESTS[T], s = bench(b, size), plc = new P.PLC();
    // with opts.panel the maker's program runs through your own panel's wiring (step 6 Part 4); opts.program runs your
    // own program instead of the maker's (Part 5), and opts.trace records the run for the test timeline
    const PN = P.PANEL || (root.PLCF && root.PLCF.PANEL), pm = opts && opts.panel && PN ? PN.benchMachine(b, opts.panel) : null;
    plc.load(opts && opts.program ? opts.program : vendorProgram(b));
    const TRC = opts && opts.trace && P.trace ? P.trace : null;
    const rec = TRC ? TRC.recorder(plc, { name: SZ[size] + ' bottles: the machine\'s job', seconds: test.seconds, key: P.lx.keyOf(s) }) : null;
    const script = test.script.slice(); let si = 0;
    const keys = { 0: 'startHeld', 1: 'stopHeld', 10: 'resetHeld' }, tap = opts && opts.tap;
    const sens = s.build.dev.filter(d => d.job && DEVS[d.kind].sense);
    const mon = { edges: {}, passed: {}, prev: {}, stops: [], frames: opts && opts.record ? [] : null, last: new Map(), outT: [], outN: 0 };
    const outs = test.outs || (x => x.outItems.length);
    const n = Math.round(test.seconds * 100);
    let o1 = false, o2 = false;
    for (let i = 0; i < n; i++) {
      const t = i / 100;
      while (si < script.length && script[si].t <= t + 1e-9) { const st = script[si++]; if (st.set) for (const k in st.set) s[keys[k]] = st.set[k]; if (st.prop) Object.assign(s, st.prop); }
      const raw = P.sfPad(s.inputs(), s), ma = P.lx.ai(s);
      // opts.tap (step 6 Part 4e): something between the bench and the PLC, like a network cable pulled out
      const rin = pm ? PN.inputs(pm, raw, 0.01) : raw;
      plc.setInputs(tap && tap.inputs ? tap.inputs(rin, t, plc, s) : rin); plc.setAnalog(pm ? PN.ai(pm, ma) : ma);
      if (rec) rec.before(plc);
      plc.scan(10);
      if (rec) { rec.after(plc); rec.check(() => test.checks(s)); }
      const out = pm ? PN.outputs(pm, plc.O, 0.01) : plc.O;
      s.applyOutputs(tap && tap.outputs ? tap.outputs(out, t, plc, s) : out); s.setAO(plc.AO); s.step(0.01);
      // sensors: rising edges and products going past
      for (const d of sens) {
        const on = s.build.state(s, d); if (on && !mon.prev[d.id]) mon.edges[d.id] = (mon.edges[d.id] || 0) + 1; mon.prev[d.id] = on;
      }
      for (const it of s.line.items) {
        const was = mon.last.get(it.id), lx = it.x - s.x0;
        // (an eye over the accumulation table sees the crowd, not bottles going past: it is not counted)
        if (was !== undefined && it.state === 'belt') for (const d of sens) if (was < d.x && lx >= d.x && !(T === 'accum' && d.x >= BT().TBL.IN && d.x <= BT().TBL.OUT)) mon.passed[d.id] = (mon.passed[d.id] || 0) + 1;
        mon.last.set(it.id, lx);
      }
      // the head: where was the bottle when the valve or chuck came on? (the monoblock: its valve, and its chuck on Pt02)
      const near = hx => { let best = null; for (const it of s.line.items) if (it.kind === 'bottle' && it.state === 'belt') { const off = it.x - s.x0 - hx; if (best === null || Math.abs(off) < Math.abs(best)) best = off; } return best === null || Math.abs(best) > 0.3 ? null : best; };
      if ((T === 'filler' || T === 'capper' || T === 'fillcap') && plc.O[1] && !o1) mon.stops.push(near(s.build.hx));
      if (T === 'fillcap' && plc.O[2] && !o2) (mon.stops2 = mon.stops2 || []).push(near(s.build.hx2));
      o1 = !!plc.O[1]; o2 = !!plc.O[2];
      // when each product left (for the rate)
      const no = outs(s); while (mon.outN < no) { mon.outN++; mon.outT.push(t); }
      if (mon.frames && i % 5 === 0) mon.frames.push(frame(s, plc));
    }
    const res = test.checks(s);
    // a check with nothing to look at (no bottles came through) is neither passed nor failed: pass null
    const lines = res.map(([ok, yes, no, none]) => (ok === null ? { pass: null, text: none || 'Nothing to check' } : { pass: !!ok, text: ok ? yes : no }));
    // (Part 4b) an inline head's pins must rise in the gaps: a bottle knocked over is a failed test
    const tipped = s.line.stats.dropped || 0;
    if (tipped && isInline(b)) lines.push({ pass: false, text: `${tipped} bottle${tipped > 1 ? 's' : ''} knocked over by a pin coming up under ${tipped > 1 ? 'them' : 'it'}` });
    const pass = lines.every(l => l.pass !== false);
    // Rate: products out per minute from the first one on (while the test holds the next machine up, it doesn't
    // count); a case counts its 6 bottles
    let nOut = 0, tOut = 0;
    for (let k = 1; k < mon.outT.length; k++) { const a = mon.outT[k - 1], c = mon.outT[k]; if (!(test.holds || []).some(([h0, h1]) => a < h1 && c > h0)) { nOut++; tOut += c - a; } }
    const perMin = tOut > 0 ? nOut / tOut * 60 * (test.per || 1) : 0;
    const run = { size, name: (T === 'palletizer' ? 'Cases of ' : '') + SZ[size] + ' bottles', pass, lines, why: pass ? [] : explain(b, s, mon, size), note: test.note ? test.note(s) : '', perMin, frames: mon.frames, seconds: test.seconds };
    if (rec) { const k = lines.findIndex(l => l.pass === false); run.trace = rec.end(k, k >= 0 ? lines[k].text : ''); }
    if (pm) { run.panel = PN.benchNotes(pm); if (!pass) run.why = run.panel.concat(run.why); }
    if (tap && tap.done) run.tap = tap.done(s, plc);
    return run;
  }
  // A replay frame: the products on the bench (x along the frame, what they are), the outputs, the devices' lights
  function frame(s, plc) {
    const it = [];
    for (const b of s.line.items) {
      if (!['belt', 'rej', 'drop', 'jam'].includes(b.state)) continue;
      const fl = (b.capped ? 1 : 0) | (b.label === 'good' ? 2 : 0) | (b.label === 'bad' ? 4 : 0) | (b.rinsed ? 8 : 0) | (b.state !== 'belt' ? 16 : 0) | (b.capTight ? 32 : 0);
      it.push(b.kind === 'bottle' ? [r3(b.x - s.x0), 0, b.size, Math.round(Math.min(1.2, (b.fill || 0) / (b.size || 1000)) * 100) / 100, fl, r3(b.z || 0)] : [r3(b.x - s.x0), 1, b.n || 0, 0, fl, r3(b.z || 0)]);
    }
    let o = 0; for (let k = 0; k < 16; k++) if (plc.O[k]) o |= 1 << k;
    let d = 0; s.build.dev.forEach((x, k) => { if (s.build.state(s, x)) d |= 1 << k; });
    return { t: Math.round(s.line.t * 100) / 100, it, o, d, p: Math.round((s.pusher || 0) * 100) / 100, p2: Math.round((s.pusher2 || 0) * 100) / 100, r: Math.round((s.robot || 0) * 100) / 100, hp: s.hopper, pal: s.pallet ? s.pallet.cases : 0, tq: s.tq ? s.tq.length : 0 };
  }
  // Why it failed, in plain words: missing jobs, sensors that never saw the product or switched twice per product,
  // and what the head and the devices' positions did
  function explain(b, s, mon, size) {
    const T = b.type, H = headOf(b), JB = jobsOf(b), why = [], add = w => { if (w && !why.includes(w)) why.push(w); };
    for (const j of JB) if (j.need && !b.dev.some(d => d.job === j.tag)) add(`Nothing does ${j.tag}: ${j.missing}`);
    const unit = T === 'palletizer' ? 'cases' : 'bottles';
    let blind = false; // a job's sensor that can't see the product: that explains the rest
    for (const d of b.dev) {
      if (!d.job || !DEVS[d.kind].sense) continue;
      const e = mon.edges[d.id] || 0, n = mon.passed[d.id] || 0, j = JB.find(q => q.tag === d.job), v = verdict(d.kind, d.h, j.what, [size]);
      const who = `${d.job} (${DEVS[d.kind].short.toLowerCase()} at ${fmtM(d.x)}, ${cm(d.h)} up)`;
      const saw = n >= 2 && e === 0 ? ` It never came on while ${n} ${unit} went past it.` : n >= 3 && e >= 1.6 * n ? ` It came on ${e} times for ${n} ${unit}.` : '';
      if (!v.ok) { blind = true; add(`${who}: ${v.why}${saw}`); }
      else if (n >= 2 && e === 0) add(`${who} never came on while ${n} ${unit} went past it.`);
      else if (n >= 3 && e >= 1.6 * n) add(`${who} came on ${e} times for ${n} ${unit}: it switched about twice for each one.`);
    }
    // an inline head: what its gate, eyes and pin did (the same notes as the drawing gives)
    if (H.inline) { const by = tag => b.dev.find(d => d.job === tag); for (const tag of ['IN_GATE', 'ZONE_FULL', 'PE_OUT']) { const d = by(tag); if (d) { const r = inlineNote(b, d, by); if (r.ok === false) add(`${tag}: ${r.text}`); } } }
    else if ((T === 'filler' || T === 'capper' || T === 'fillcap') && !blind) for (const [stops, pnt] of [[mon.stops, H.point], [mon.stops2 || [], H.point2]]) {
      if (!stops.length) continue;
      const offs = stops.filter(o => o !== null).sort((a, c) => a - c), none = stops.length - offs.length;
      const med = offs.length ? offs[Math.floor(offs.length / 2)] : null;
      if (med !== null && Math.abs(med) > 0.03) add(`When the ${pnt} came on, the bottle's centre was ${cm(med)} ${med < 0 ? 'before' : 'past'} it (it only works within 3 cm). The belt stops when the eye sees the bottle's front edge, so the bottle's centre stops about half a bottle (4.5 cm) before the eye: mount the eye about 4.5 cm past the ${pnt}.`);
      else if (none > offs.length) add(`The ${pnt} came on with no bottle anywhere near it.`);
    }
    if (T === 'rinser') { const d = b.dev.find(x => x.job === 'PE_RINSE'); if (d && Math.abs(d.x - b.head.x) > 0.05) add(`PE_RINSE is ${cm(d.x - b.head.x)} ${d.x < b.head.x ? 'before' : 'past'} the air knife. The knife blows while the eye sees a bottle, so it blows while the bottle is ${d.x < b.head.x ? 'still on its way' : 'already gone'}.`); }
    if (T === 'blabeler') {
      const cam = b.dev.find(x => x.job === 'CAMERA'), pu = b.dev.find(x => x.job === 'REJECT');
      if (cam && cam.x < b.head.x + 0.05) add(`The camera (at ${fmtM(cam.x)}) is before the label head (at ${fmtM(b.head.x)}): it sees every bottle without a label and calls it bad.`);
      if (cam) { const off = cam.x - Math.round(cam.x / PITCH) * PITCH; if (Math.abs(off) > 0.03) add(`The camera is ${cm(off)} off a pocket line. The shift register takes the camera's answer on each screw pulse, when the bottles sit on the pocket lines (every 25 cm from the infeed), so the camera was looking between two bottles.`); }
      if (cam && pu) { const n = (pu.x - cam.x) / PITCH, k = Math.round(n), off = (n - k) * PITCH;
        if (n < 0.5) add('The pusher is not after the camera: a bottle reaches it before the camera has checked it.');
        else if (off <= -0.02 || off >= 0.07) add(`The pusher is ${k} pockets and ${cm(off)} ${off < 0 ? 'short of' : 'past'} a pocket line after the camera. The program pushes when the bottle's bit reaches ${k}, so the pusher hits ${off < 0 ? 'before' : 'after'} the bottle gets there.`); }
    }
    if (T === 'casepacker') {
      const g = b.dev.find(x => x.job === 'GATE'), e = b.dev.find(x => x.job === 'PE_COUNT'), z = b.dev.find(x => x.job === 'ZONE_FULL');
      if (g && e) { const gap = e.x - g.x;
        if (gap <= 0.005) add('The gate is not before the count eye: the 6th bottle is counted before it reaches the gate, so the gate holds it back and only five go on.');
        else if (gap > 0.17) add(`The count eye is ${cm(gap)} after the gate pin, more than one bottle: when the 6th bottle is counted the 7th has already passed the gate.`); }
      if (z) { const q = queue(b.head.x), k = q.findIndex(c => Math.abs(z.x - c) <= 0.055);
        if (k >= 0 && k < 5) add(`ZONE_FULL is over the ${ORD[k]} bottle queued from the end stop: the robot picks when ${k + 1} are there, before the rest arrive.`);
        else if (k < 0 && z.x < q[5]) add('ZONE_FULL is behind the 6th bottle of the queue: six bottles never reach it, so the robot is never called.'); }
    }
    if (T === 'palletizer') { const d = b.dev.find(x => x.job === 'PE_PICK'); if (d && d.x > 4.88) add('PE_PICK is past where the cases stop at the end of the belt (4.90 m): it never sees one.'); }
    if (T === 'accum') { const d = b.dev.find(x => x.job === 'PE_FULL'); if (d) { const r = fullAt(b, d.x, size); if (r.text && r.ok === false) add('PE_FULL: ' + r.text); } }
    if (T === 'checkw') for (const d of b.dev) { const r = d.job === 'PE_WEIGH' ? weighNote(d) : d.job === 'REJECT' || d.job === 'REJECT2' ? pushNote(b, d) : null; if (r && r.ok === false) add(`${d.job}: ${r.text}`); }
    // what the machine itself reported
    const ev = []; for (const m of s.events || []) { const t = typeof m === 'string' ? m : m && m.text; if (t && !ev.includes(t)) ev.push(t); }
    ev.slice(0, 2).forEach(t => add('The machine: ' + t));
    return why;
  }
  // The whole commissioning test: one run per bottle size the job makes (both sizes: 1 L, then 500 mL)
  function commission(build, f, opts) {
    const b = normBuild(build), sizes = b.type === 'palletizer' ? sizesOf(f).slice(0, 1) : sizesOf(f);
    const runs = []; for (const sz of sizes) { const r = benchRun(b, sz, opts); runs.push(r); if (!r.pass) break; }
    const pass = runs.length === sizes.length && runs.every(r => r.pass);
    const perMin = Math.min(...runs.map(r => r.perMin)), need = f && f.rate ? f.rate / 15 : 0;
    return { pass, runs, perMin, need, key: keyOf(b), sz: sizesOf(f).join(), at: Date.now() };
  }

  // ---------- Your factory's saved builds ----------
  // the steps a machine type does on your line (the monoblock does two: fill and cap)
  function stepOf(f, type) { const c = P.FACTORY ? P.FACTORY.catalog(f) : []; const m = c.find(x => x.type === type); return m ? m.step.id : null; }
  const stepsOf = (f, type) => { const c = P.FACTORY ? P.FACTORY.catalog(f) : [], m = c.find(x => x.type === type); return m ? m.step.ids || [m.step.id] : []; };
  const draft = (f, type) => normBuild(f && f.builds && f.builds[type], type) || startBuild(type);
  function setDraft(f, type, b) { f.builds = f.builds || {}; f.builds[type] = normBuild(b, type); }
  // a test counts for the draft it ran on, and for the bottle sizes the job makes (change the job to both sizes: test again)
  function testOf(f, type) { const t = f && f.tests && f.tests[type]; return t && t.key === keyOf(draft(f, type)) && (!t.sz || t.sz === sizesOf(f).join()) ? t : null; }
  function saveTest(f, type, r) { f.tests = f.tests || {}; f.tests[type] = { pass: r.pass, at: r.at, key: r.key, sz: r.sz || '', perMin: Math.round(r.perMin * 10) / 10 }; }
  function install(f, type) {
    const t = testOf(f, type); if (!t || !t.pass) return 'Test it first: only a build that passed its commissioning test can go on the line.';
    f.installed = f.installed || {}; f.installed[type] = clone(draft(f, type));
    for (const st of stepsOf(f, type)) { f.built = f.built || {}; f.built[st] = true; }
    return null;
  }
  function uninstall(f, type) {
    if (f.installed) delete f.installed[type];
    for (const st of stepsOf(f, type)) if (f.built) delete f.built[st];
  }
  const installed = (f, type) => !!(f && f.installed && f.installed[type]);
  // FACTORY.norm: keep only good builds, installs and tests
  function normSave(out) {
    for (const k of ['builds', 'installed']) {
      const src = out[k]; if (!src || typeof src !== 'object') { delete out[k]; continue; }
      const o = {}; for (const t of TYPES) if (src[t]) { const b = normBuild(src[t], t); if (b) o[t] = b; }
      out[k] = o;
    }
    if (out.tests && typeof out.tests === 'object') { const o = {}; for (const t of TYPES) { const x = out.tests[t]; if (x && typeof x.key === 'string') o[t] = { pass: !!x.pass, at: +x.at || 0, key: x.key, sz: typeof x.sz === 'string' ? x.sz : '', perMin: +x.perMin || 0 }; } out.tests = o; } else delete out.tests;
    if (out.built && typeof out.built === 'object') { const o = {}; for (const k in out.built) if (out.built[k]) o[k] = true; out.built = o; }
    return out;
  }
  // Put your installed build on a machine of the line (factory.js machines())
  function apply(m, build) {
    const b = normBuild(build, m.st); if (!b) return m;
    m.sim.build = runtime(b); m.build = b; m.good = vendorProgram(b); m.io = ioFor(b); m.yours = true;
    return m;
  }

  const MK = { SHAPE, CASE_H, PITCH, DEVS, SENSORS, FRAME, HEADS, JOBS, MAKER, TYPES, fullAt, H0, X0, X1, HMIN, HMAX, SZ,
    MODELS, IP, PIN, modelOf, headOf, jobsOf, weighBit, weighNote, pushNote, inlineJobs, inlineMaker, valveAt, pinAt, inlineNote,
    startBuild, makerBuild, normBuild, keyOf, runtime, seesItem, verdict, sizesOf, stopAt, queue, measure, rejectBit, vendorProgram, ioFor,
    price, money, cm, fmtM, bench, benchRun, TESTS, commission, draft, setDraft, testOf, saveTest, install, uninstall, installed, normSave, apply, stepOf };
  if (root.PLCF) root.PLCF.MK = MK;
  if (typeof module !== 'undefined' && module.exports) module.exports = { MK };
})(typeof window !== 'undefined' ? window : globalThis);
