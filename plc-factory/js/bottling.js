/* PLC Factory - Level 2: the bottling plant. Seven machines on one linked line, each with its own PLC.
 * Empty bottles go in at the unscrambler and come out as cases of 6 on pallets.
 * New skills here: a recipe for two bottle sizes, filling by weight, and a shift register (BSL) that
 * tracks every bottle from the inspection camera to the reject pusher.
 * Uses the line engine from packaging.js (Line, Station, handshakes, S-shaped floor plan). DOM-free.
 */
(function (root) {
  'use strict';
  const P = root.PLCF && root.PLCF.PACK ? root.PLCF : Object.assign({}, require('./plc.js'), require('./packaging.js'));
  const PK = P.PACK;
  const { c, cmp, rung, ote, otu, ton, runRung, ready, lights } = PK;
  const otl = (cm, rows, addr, links) => rung(cm, rows, { op: 'OTL', addr, pre: 0 }, links);
  const B = { L: 0.09, GAP: 0.03, PITCH: 0.25, TARE: 25, FLOW: 1000, V: 0.8, TOL: 0.03, CASE: 6, IDEAL_S: 11, HOPPER: 600, CAPS: 600, LABELS: 800, CASES: 80 };
  const TYPES = ['unscrambler', 'rinser', 'filler', 'capper', 'blabeler', 'casepacker', 'palletizer'];
  const NAMES = { unscrambler: 'Bottle unscrambler', rinser: 'Rinser', filler: 'Filler', capper: 'Capper', blabeler: 'Bottle labeler', casepacker: 'Case packer', palletizer: 'Palletizer', fillcap: 'Filler-capper', accum: 'Accumulation table', checkw: 'Checkweigher' };
  // (step 6 Part 6d) your factory can fill and cap on one machine, the filler-capper monoblock: KINDS is every bottling
  // machine type (the save keys), NUM the number in each machine's id (f1..f7, the monoblock f8: an id never changes type)
  const KINDS = TYPES.concat(['fillcap', 'accum', 'checkw']);
  const NUM = { unscrambler: 1, rinser: 2, filler: 3, capper: 4, blabeler: 5, casepacker: 6, palletizer: 7, fillcap: 8, accum: 9, checkw: 10 };
  // (step 6 Part 6e) machines that sit between the line's machines: the accumulation table, and (Part 6f) the checkweigher.
  // One of each at most, after the machine you pick (layout.extra); EXTRAS lists them, AFTER where each may go. Both after
  // the same machine: the checkweigher comes first (it is put in last, right after that machine).
  const EXTRAS = ['accum', 'checkw'];
  const AFTER = { accum: ['unscrambler', 'rinser', 'filler', 'capper', 'fillcap', 'blabeler', 'casepacker'], checkw: ['capper', 'fillcap', 'blabeler'] };
  const fills = t => t === 'filler' || t === 'fillcap', caps = t => t === 'capper' || t === 'fillcap';
  // the monoblock's two heads on its 5 m frame: the fill valve and the capping chuck
  const FC = { F: 1.6, C: 3.3 };

  // ---------- I/O maps ----------
  const IO = {
    unscrambler: { 'I:0/2': { tag: 'PE_BACKUP', desc: 'Photo-eye at the outfeed, ON while a bottle blocks it' }, 'I:0/3': { tag: 'HOPPER_OK', desc: 'Bottle hopper level sensor, ON while there are bottles' }, 'O:0/1': { tag: 'FEED', desc: 'Unscrambler drive: stands bottles up and puts them on the belt' } },
    rinser: { 'I:0/2': { tag: 'PE_RINSE', desc: 'Photo-eye at the air knife, ON while a bottle is in front of it' }, 'I:0/3': { tag: 'AIR_OK', desc: 'Air pressure switch, ON above 4 bar' }, 'O:0/1': { tag: 'RINSE', desc: 'Ionised air knife valve: blows dust out of the bottle' } },
    filler: { 'I:0/2': { tag: 'PE_FILL', desc: 'Photo-eye under the fill valve, ON when a bottle is in place' }, 'I:0/3': { tag: 'SIZE_1L', desc: 'Recipe selector from the HMI: ON = 1 litre bottles, OFF = 500 ml' }, 'I:1.0': { tag: 'WEIGHT', desc: 'Load cell under the fill valve, grams (bottle plus drink)' }, 'O:0/1': { tag: 'FILL', desc: 'Fill valve solenoid' }, 'B3:0/1': { tag: 'FULL', desc: 'This bottle has reached its fill weight' } },
    capper: { 'I:0/2': { tag: 'PE_CAP', desc: 'Photo-eye under the capping head, ON when a bottle is in place' }, 'I:0/3': { tag: 'CAP_OK', desc: 'Cap chute sensor, ON while there are caps' }, 'I:0/4': { tag: 'TORQUE_OK', desc: 'Chuck clutch switch, ON when the cap is screwed down tight' }, 'O:0/1': { tag: 'CHUCK', desc: 'Capping chuck: picks a cap and screws it on' }, 'B3:0/1': { tag: 'CAPPED', desc: 'This bottle is done' } },
    blabeler: { 'I:0/2': { tag: 'PE_CAM', desc: 'Camera trigger: ON when a bottle is in front of the inspection camera' }, 'I:0/3': { tag: 'BAD', desc: 'Camera result: ON when the bottle in front of it is bad (fill level, cap or label)' }, 'I:0/4': { tag: 'SCREW_PULSE', desc: 'Prox on the timing screw: one pulse per bottle pocket (0.25 m of travel)' }, 'O:0/1': { tag: 'REJECT', desc: 'Reject pusher valve' }, 'B3:1/0': { tag: 'SR0', desc: 'Shift register bit 0: the bottle at the camera' } },
    casepacker: { 'I:0/2': { tag: 'PE_COUNT', desc: 'Photo-eye after the bottle gate: ON while a bottle passes' }, 'I:0/3': { tag: 'PACKED', desc: 'Robot signal: ON for a moment when it has put 6 bottles in a case' }, 'I:0/4': { tag: 'CASES_OK', desc: 'Case magazine sensor, ON while there are cases' }, 'I:0/5': { tag: 'ZONE_FULL', desc: 'Photo-eye in the pick zone, ON when bottles are queued up to it' }, 'O:0/1': { tag: 'PACK', desc: 'Pick request to the packing robot' }, 'O:0/2': { tag: 'GATE', desc: 'Bottle stop gate: ON holds the next bottle back' } },
    palletizer: PK.IO.palletizer,
    // the monoblock: the filler's points, then the capper's on the points the filler leaves free
    fillcap: { 'I:0/2': { tag: 'PE_FILL', desc: 'Photo-eye under the fill valve, ON when a bottle is in place' }, 'I:0/3': { tag: 'SIZE_1L', desc: 'Recipe selector from the HMI: ON = 1 litre bottles, OFF = 500 ml' },
      'I:0/4': { tag: 'PE_CAP', desc: 'Photo-eye under the capping chuck, ON when a bottle is in place' }, 'I:0/5': { tag: 'CAP_OK', desc: 'Cap chute sensor, ON while there are caps' },
      'I:0/6': { tag: 'TORQUE_OK', desc: 'Chuck clutch switch, ON when the cap is screwed down tight' }, 'I:1.0': { tag: 'WEIGHT', desc: 'Load cell under the fill valve, grams (bottle plus drink)' },
      'O:0/1': { tag: 'FILL', desc: 'Fill valve solenoid' }, 'O:0/2': { tag: 'CHUCK', desc: 'Capping chuck: picks a cap and screws it on' },
      'B3:0/1': { tag: 'FULL', desc: 'The bottle under the valve has reached its fill weight' }, 'B3:0/2': { tag: 'CAPPED', desc: 'The bottle under the chuck is done' } },
    // (Part 6e) the accumulation table: single-file belts in and out (M1) and the table's own drive (M2)
    accum: { 'I:0/2': { tag: 'PE_FULL', desc: 'Photo-eye over the table at its full mark, ON while bottles stand under it' }, 'I:0/3': { tag: 'PE_LOW', desc: 'Photo-eye over the table near the discharge, OFF when the table is (nearly) empty' },
      'O:0/1': { tag: 'TABLE', desc: 'Table drive (M2): moves the bottles across the table to the discharge' },
      'B3:0/1': { tag: 'TBL_FULL', desc: 'The table is full: held on for a moment after PE_FULL clears' } },
    // (Part 6f) the checkweigher: a weigh belt on its load cell, an encoder on the belt, a reject pusher and a locked reject
    // bin with its confirmation eye, its full eye and its door switch, and an air switch on the pusher's supply
    checkw: { 'I:0/2': { tag: 'PE_WEIGH', desc: 'Photo-eye on the weigh belt, ON while a bottle is in front of it' }, 'I:0/3': { tag: 'SIZE_1L', desc: 'Recipe selector from the HMI: ON = 1 litre limits, OFF = 500 ml' },
      'I:0/4': { tag: 'ENC_PULSE', desc: 'Encoder on the belt: one pulse for every 5 cm of belt travel' },
      'I:0/5': { tag: 'PE_CONFIRM', desc: 'Reject confirmation eye across the bin\'s mouth, ON while a pushed bottle falls past it' },
      'I:0/6': { tag: 'BIN_FULL', desc: 'Photo-eye near the top of the reject bin, ON when the bin is full' },
      'I:0/8': { tag: 'BIN_LOCKED', desc: 'Reject bin door switch, ON while the door is shut and locked' },
      'I:0/9': { tag: 'AIR_OK', desc: 'Air pressure switch on the pusher\'s supply, ON above 4 bar' },
      'I:1.0': { tag: 'WEIGHT', desc: 'Weigh belt load cell, grams (whatever is on the weigh belt)' },
      'O:0/1': { tag: 'REJECT', desc: 'Reject pusher valve: pushes the bottle in front of it into the bin' },
      'B3:0/1': { tag: 'W_ONS', desc: 'One-shot storage: weigh each bottle once' },
      'B3:0/2': { tag: 'BAD', desc: 'The bottle just weighed is outside the limits (waits for the next encoder pulse)' },
      'B3:0/4': { tag: 'REJ_FAULT', desc: 'A reject was not proven: the belt stays stopped until START' },
      'B3:0/5': { tag: 'REJ_WAIT', desc: 'A reject is waiting for its confirmation' },
      'B3:0/7': { tag: 'P_ONS', desc: 'One-shot storage: each push waits for its own confirmation' },
      'B3:1/0': { tag: 'SR0', desc: 'Shift register bit 0: a bad bottle, 5 cm past where it was weighed' } }
  };
  // The checkweigher (Part 6f): the weigh belt on its load cell runs from W0 to W1 on the frame; the infeed spaces the
  // bottles at least GAP apart, so only one is ever on the weigh belt. The load cell reads what rests on the weigh belt (a
  // bottle half on it weighs half) and settles with a time constant TAU. The encoder pulses every ENC of belt travel.
  // LIM: a good bottle's weight, grams (the fill within 3 %, plus the 25 g bottle). The bin holds BIN bottles; the
  // confirmation eye sees a pushed bottle CONF seconds after the push. EYE, PU: the machine maker's weigh eye and pusher.
  const CW = { W0: 1.6, W1: 1.9, GAP: 0.3, ENC: 0.05, TAU: 0.015, SETTLE: 100, LIM: { 1000: [995, 1055], 500: [510, 540] }, BIN: 30, CONF: [0.08, 0.3], EYE: 1.72, PU: 2.2, PU2: 2.5 };
  const grams = b => B.TARE + (b.fill || 0);
  const wClass = b => { const L = CW.LIM[b.size === 500 ? 500 : 1000], w = grams(b); return w < L[0] ? 'under' : w > L[1] ? 'over' : 'ok'; };
  // the sorter's I/O (n = 2): a second pusher for the overweight bottles, UNDER and OVER instead of BAD, and a second register
  function ioCheckw(n) {
    const io = Object.assign({}, PK.base, IO.checkw); delete io['I:0/5']; io['I:0/5'] = IO.checkw['I:0/5'];
    if (n === 2) {
      io['O:0/1'] = { tag: 'REJECT', desc: 'Pusher 1 valve: pushes an underweight bottle into the reject bin' };
      io['O:0/2'] = { tag: 'REJECT2', desc: 'Pusher 2 valve: pushes an overweight bottle into the rework bin' };
      io['B3:0/2'] = { tag: 'UNDER', desc: 'The bottle just weighed is underweight (waits for the next encoder pulse)' };
      io['B3:0/3'] = { tag: 'OVER', desc: 'The bottle just weighed is overweight (waits for the next encoder pulse)' };
      io['B3:0/6'] = { tag: 'W_ONS2', desc: 'One-shot storage for the overweight check' };
      io['B3:0/8'] = { tag: 'P_ONS2', desc: 'One-shot storage: each push of pusher 2 waits for its own confirmation' };
      io['B3:1/0'] = { tag: 'SR0', desc: 'Shift register bit 0: an underweight bottle, 5 cm past where it was weighed' };
      io['B3:2/0'] = { tag: 'SR2_0', desc: 'Second shift register bit 0: an overweight bottle, 5 cm past where it was weighed' };
      io['I:0/6'] = { tag: 'BIN_FULL', desc: 'Photo-eyes near the top of both bins, ON when either bin is full' };
      io['I:0/5'] = { tag: 'PE_CONFIRM', desc: 'Reject confirmation eye along both bins\' mouths, ON while a pushed bottle falls past it' };
    }
    return io;
  }
  // The table (Part 6e): bottles come off the infeed belt at TBL.IN, cross the table and go back to single file at
  // TBL.OUT. It holds CAP[model][size] bottles; a bottle needs TBL.T seconds to cross it.
  const TBL = { IN: 1.2, OUT: 3.8, T: 4, CAP: { small: { 500: 60, 1000: 40 }, large: { 500: 150, 1000: 100 } } };
  // Faster heads (step 6 Part 4b): an inline filler with n valves or an inline twin capper. The belt keeps running and
  // two pins hold the bottles: the entry gate (a stop gate you place, IN_GATE) and the exit pin (part of the head,
  // OUT_GATE). Valve or chuck k is at the head's point minus (k-1) x INLINE.P; the exit pin is INLINE.PIN past valve 1.
  // Their extra I/O goes on the spare points of the same cards: Pt08 and up of the OB16, more channels of the IF8.
  const INLINE = { P: 0.21, PIN: 0.05, MAX: 4 };
  const headOut = k => (k === 1 ? 1 : 6 + k);           // FILL1 / CHUCK1 on Pt01, the others on Pt08, Pt09, Pt10
  const torqueIn = k => (k === 1 ? 4 : 8);             // TORQUE_OK1 on Pt04, TORQUE_OK2 on Pt08
  function ioInline(t, n) {
    const io = Object.assign({}, PK.base); delete io['I:0/5'];
    io['I:0/2'] = { tag: 'PE_COUNT', desc: 'Photo-eye just after the entry gate, ON while a bottle goes past (counts them in)' };
    io['I:0/6'] = { tag: 'PE_OUT', desc: 'Photo-eye past the exit pin, ON while a bottle goes past (counts them out)' };
    io['O:0/2'] = { tag: 'IN_GATE', desc: `Entry gate: ON holds the next bottle back while ${n} are under the ${t === 'filler' ? 'valves' : 'chucks'}` };
    io['O:0/3'] = { tag: 'OUT_GATE', desc: `Exit pin: ON (up) holds the bottles under the ${t === 'filler' ? 'valves' : 'chucks'}, OFF lets them out` };
    io['B3:0/5'] = { tag: 'RELEASE', desc: 'All done: the bottles are being let out' };
    if (t === 'filler') {
      io['I:0/3'] = IO.filler['I:0/3'];
      io['I:0/4'] = { tag: 'ZONE_FULL', desc: `Photo-eye over the last valve, ON when its bottle is there (all ${n} in)` };
      for (let k = 1; k <= n; k++) {
        io['O:0/' + headOut(k)] = { tag: 'FILL' + k, desc: `Fill valve ${k} solenoid` };
        io['I:1.' + (k - 1)] = { tag: 'WEIGHT' + k, desc: `Load cell under fill valve ${k}, grams (bottle plus drink)` };
        io['B3:0/' + k] = { tag: 'FULL' + k, desc: `The bottle under valve ${k} has reached its fill weight` };
      }
    } else {
      io['I:0/3'] = IO.capper['I:0/3'];
      io['I:0/5'] = { tag: 'ZONE_FULL', desc: `Photo-eye over the last chuck, ON when its bottle is there (all ${n} in)` };
      for (let k = 1; k <= n; k++) {
        io['O:0/' + headOut(k)] = { tag: 'CHUCK' + k, desc: `Capping chuck ${k}: picks a cap and screws it on` };
        io['I:0/' + torqueIn(k)] = { tag: 'TORQUE_OK' + k, desc: `Chuck ${k} clutch switch, ON when its cap is screwed down tight` };
        io['B3:0/' + k] = { tag: 'CAPPED' + k, desc: `The bottle under chuck ${k} is done` };
      }
    }
    return io;
  }
  // n: how many valves (filler) or chucks (capper) the head has; 2 and up is an inline head
  function ioFor(t, n) {
    if (n > 1 && (t === 'filler' || t === 'capper')) return ioInline(t, Math.min(INLINE.MAX, n));
    if (t === 'checkw') return ioCheckw(n);
    const io = Object.assign({}, PK.base, IO[t]);
    if (t === 'unscrambler') delete io['O:0/4'];
    if (t === 'palletizer') delete io['I:0/7']; else if (t !== 'casepacker' && t !== 'fillcap') delete io['I:0/5'];
    if (t === 'casepacker') delete io['I:0/5'], io['I:0/5'] = IO.casepacker['I:0/5'];
    return io;
  }

  // ---------- Machine behaviour (plugs into packaging.js Station) ----------
  const bottlesIn = s => s.line.items.filter(b => b.kind === 'bottle' && b.state === 'belt' && b.x >= s.x0 && b.x < s.x1);
  const atX = (s, x, tol) => s.line.items.find(b => b.kind === 'bottle' && b.state === 'belt' && Math.abs(b.x - s.lx(x)) <= tol);
  // (Part 6e) an eye over the accumulation table sees the bottles standing under it: the table fills from the discharge
  // back, so with n of C on it the bottles reach back to OUT - (OUT - IN) x n / C. While bottles go on or off near the
  // eye's mark it flickers (the gaps between moving bottles). Off the table it is an ordinary eye over the belt.
  function tableEye(s, tag, x) {
    const d = s.devOf(tag, x); if (!d) return false;
    if (tag === 'PE_FULL' && s.flt.fullAim) return true; // (Part 7a) a breakdown: knocked off its mark, it looks at the side guide
    if (d.x < TBL.IN || d.x > TBL.OUT) return s.job(tag, x);
    // a device you placed sees the bottles on the table as it would one on the belt (across a crowd of bottles a retro
    // eye's beam is broken by their walls, so it sees them like a clear-object eye)
    const MK = root.PLCF && root.PLCF.MK, last = s.tq[s.tq.length - 1];
    if (s.build && d.kind && MK && MK.seesItem && last && !MK.seesItem(d.kind === 'pe_retro' ? 'pe_clear' : d.kind, s.lx(d.x), d.h || 0, Object.assign({}, last, { x: s.lx(d.x) }))) return false;
    const C = DEFS.accum.cap(s), thr = C * (TBL.OUT - d.x) / (TBL.OUT - TBL.IN), n = s.tq.length;
    if (Math.abs(n - thr) <= 2 && s.mv < 0.6) return (Math.floor(s.line.t / 0.15) + n) % 2 === 0;
    return n >= thr;
  }
  const fillOK = b => b.size && Math.abs(b.fill - b.size) <= b.size * B.TOL;
  // the head of a machine you built: how many valves or chucks, and where valve k is (1 = nearest the outfeed)
  const nOf = s => (s.build && s.build.n) || 1;
  const headX = (s, k) => s.hx(2.5) - (k - 1) * INLINE.P;
  // an inline head's pins: the exit pin (up while OUT_GATE is on) holds the bottle that reaches it, unless its centre is
  // already past it; the entry gate (IN_GATE) holds the bottle whose front edge reaches its pin, like the case packer's
  function inlineHold(s, b) {
    if (b.kind !== 'bottle' || nOf(s) < 2) return false;
    const lx = b.x - s.x0, pin = s.hx(2.5) + INLINE.PIN;
    if (s.out[3] && lx + b.L / 2 >= pin - 0.005 && lx < pin) return true;
    const g = s.build.devOf('IN_GATE');
    return !!(s.out[2] && g && lx <= g.x - 0.045 && lx > g.x - 0.125);
  }
  // A pin that comes up under a bottle knocks it over: the entry gate's and the exit pin each have to rise in a gap
  // between two bottles (the same as a real stop pin: it hits the bottle's base and tips it)
  function inlinePins(s, L) {
    if (nOf(s) < 2) return;
    const was = s._pins || [false, false], now = [!!s.out[2], !!s.out[3]], g = s.build.devOf('IN_GATE');
    const xs = [g ? g.x : null, s.hx(2.5) + INLINE.PIN];
    [0, 1].forEach(k => {
      if (!now[k] || was[k] || xs[k] === null) return;
      for (const b of L.items) if (b.kind === 'bottle' && b.state === 'belt' && Math.abs(b.x - s.lx(xs[k])) < b.L / 2 - 0.01) {
        b.state = 'drop'; b.t = 0; L.stats.dropped++;
        s.events.push(k ? 'The exit pin came up under a bottle and knocked it over: the last bottle out was not clear of the pin yet.' : 'The entry gate\'s pin came up under a bottle and knocked it over.');
      }
    });
    s._pins = now;
  }
  const camBad = b => !fillOK(b) || !b.capped || !b.capTight || b.label !== 'good';
  const goodBottle = b => !camBad(b) && b.rinsed;
  const hiss = s => ({ motor: s.v > 0 ? 0.18 : 0, freq: 96, rattle: s.v > 0 ? 0.05 : 0, hiss: s.out[1] ? 0.12 : 0 });
  // The fill valves (the filler, the monoblock's fill head): heads [{ k, x, out }], valve 1 first (nearest the outfeed, over
  // its load cell); who: what the messages call the machine
  function fillStep(s, dt, O, air, L, heads, who) {
    const n = heads.length, vx = heads[0].x, W = who === 'fillcap' ? { m: 'the monoblock', left: 'went past the fill valve' } : { m: 'the filler', left: 'left the filler' };
    const valves = heads.map(h => ({ k: h.k, b: atX(s, h.x, 0.03), open: !!O[h.out] && air }));
    const nOpen = valves.filter(v => v.open).length;
    // the drink comes from your product piping when it is in service (your factory, step 6 part 3): its pump runs
    // while the filler is in run mode (green light), and the flow follows the pressure at the filler inlet. With
    // several valves open they share it (the piping sees them in parallel).
    const total = L.product ? L.product.fill(dt, nOpen, !!s.lights[0]) : B.FLOW * nOpen, flow = nOpen ? total / nOpen : 0;
    if (L.product && L.product.events.length) for (const e of L.product.events.splice(0)) s.events.push(e);
    // warm drink (your heat exchanger, step 6 Part 3c): part of the flow foams over the neck while the valve is open, and
    // some gushes out after it shuts. It all goes down the trench drain (to your floor sump, when it is in service).
    const T = L.product && L.product.drinkT ? L.product.drinkT() : null, foam = T === null ? 0 : L.product.foam();
    for (const { k, b, open } of valves) {
      if (open && b) { b.fill += flow * (1 - foam) * dt; b.filling = true; if (foam > 0) { s.foamed = (s.foamed || 0) + flow * foam * dt; L.toDrain = (L.toDrain || 0) + flow * foam * dt / 1000; } }
      else if (open && !b) { s.spilled += flow * dt; L.toDrain = (L.toDrain || 0) + flow * dt / 1000; if (flow > 1) s.once('spill', true, n > 1 ? `Fill valve ${k} opened with no bottle under it. Drink all over ${W.m}.` : `The fill valve opened with no bottle under it. Drink all over ${W.m}.`); }
      if (!open && b && b.filling) {
        b.filling = false; if (s.flt.drip && k === 1) b.fill += 60; // a sticky valve keeps dripping after it closes
        if (T !== null) { const gone = b.fill * L.product.gush(); if (gone > 0) { b.fill -= gone; s.foamed = (s.foamed || 0) + gone; L.toDrain = (L.toDrain || 0) + gone / 1000; } }
      }
    }
    if (!nOpen) s._ev.spill = false;
    if (T !== null) { if (T > 8 && !s.warmSaid) { s.warmSaid = true; s.events.push(`The drink is ${T.toFixed(1)} °C at the filler: it foams out of the bottles. Carbonated drink only keeps its fizz at 6 °C or colder: check the heat exchanger's ice-water valve.`); } else if (T < 7) s.warmSaid = false; }
    for (const x of bottlesIn(s)) if (!x.checked && x.x > s.lx(vx + 0.5)) { x.checked = true; if (!fillOK(x) && x.size) s.events.push(`A ${x.size === 1000 ? '1 L' : '500 ml'} bottle ${W.left} with ${Math.round(x.fill)} g in it.`); }
  }
  // The capping chucks (the capper, the monoblock's cap head): heads [{ k, x, out }], chuck 1 first (nearest the outfeed)
  function capStep(s, dt, O, air, L, heads, who) {
    const cx = heads[0].x, W = who === 'fillcap' ? 'went past the chuck' : 'left the capper';
    for (const h of heads) {
      const b = atX(s, h.x, 0.03);
      if (!(O[h.out] && air && b && !b.capped)) continue;
      if (!b.capOn) { if (s.caps > 0 && !s.flt.chute) { s.caps--; b.capOn = true; } }
      if (b.capOn) { b.capT = (b.capT || 0) + dt; if (b.capT >= 0.6) { b.capped = true; b.capTight = !(s.flt.clutch && h.k === 1) && s.airBar() >= 4.5; } } // below 4.5 bar the chuck slips
    }
    for (const x of bottlesIn(s)) if (!x.capChecked && x.x > s.lx(cx + 0.5)) { x.capChecked = true; if (!x.capped) s.events.push(`A bottle ${W} with no cap on it.`); else if (!x.capTight) s.events.push(`A bottle ${W} with a loose cap.`); }
    s.once('caps', s.caps === 0, 'The cap chute is empty. Refill it.');
  }
  // the monoblock's heads: from your build (hx the valve, hx2 the chuck), else the machine maker's
  const fcX = s => (s.build ? { f: s.build.hx, c: s.build.hx2 } : { f: FC.F, c: FC.C });
  const DEFS = {
    unscrambler: { first: true, air: true, refill: ['hopper', B.HOPPER, 'Hopper refilled with empty bottles.'],
      init(s) { s.hopper = B.HOPPER; s.feedT = 0; s.spills = 0; s.fed = 0; s.gap = 0; },
      inputs(s, I) { I[2] = s.job('PE_BACKUP', 4.5); I[3] = s.hopper > 0 && !s.flt.hopperEye; },
      step(s, dt, O, air, L) {
        if (O[1] && air) s.feedT += dt;
        const drop = s.hx(0.6); // where the unscrambler puts the bottles on the belt
        const clear = !L.items.some(b => b.state === 'belt' && Math.abs(b.x - s.lx(drop)) < B.L + 0.02);
        const cyc = s.line.air ? 0.75 * Math.max(1, 5 / Math.max(3, s.airBar())) : 0.75; // on low air the star wheel's cylinder is slow
        if (O[1] && air && s.hopper > 0 && s.feedT >= cyc && (clear || !s.v)) { // the star wheel waits for a gap on a moving belt
          s.feedT = 0;
          s.hopper--;
          if (clear && s.v > 0) { L.newItem(s.lx(drop), { kind: 'bottle', L: B.L, size: L.size || 1000, fill: 0, rinsed: false, capped: false, capTight: false, label: null }); s.fed++; }
          else { s.spills++; s.once('spill', true, 'Bottles are spilling out of the unscrambler onto the floor: it kept feeding with nowhere for them to go.'); }
        }
        if (!O[1]) s._ev.spill = false;
        s.once('hopper', s.hopper === 0, 'The bottle hopper is empty. Refill it.');
      },
      sound: hiss },
    rinser: { air: true,
      init(s) { s.airT = 0; s.runT = 0; },
      inputs(s, I) { I[2] = s.job('PE_RINSE', 2.5); I[3] = !s.dumped && (!s.line.air || s.airBar() > 4); }, // AIR_OK: on above 4 bar (your compressed air, step 6 Part 3b)
      step(s, dt, O, air, L) {
        if (O[0]) s.runT += dt;
        const blow = O[1] && air && !s.flt.nozzle;
        if (O[1] && air) s.airT += dt;
        const knife = s.hx(2.5);
        if (blow) for (const b of bottlesIn(s)) if (Math.abs(b.x - s.lx(knife)) < 0.06) { b.rinseT = (b.rinseT || 0) + dt; if (b.rinseT > 0.08) b.rinsed = true; }
      },
      sound: hiss },
    filler: { air: true,
      init(s) { s.sizeSel = 1000; s.spilled = 0; s.gap = 0.12; },
      hold: inlineHold,
      inputs(s, I) {
        if (nOf(s) > 1) { I[2] = s.job('PE_COUNT'); I[3] = s.sizeSel === 1000; I[4] = s.job('ZONE_FULL'); I[6] = s.job('PE_OUT'); return; }
        I[2] = s.job('PE_FILL', 2.545); I[3] = s.sizeSel === 1000;
      },
      // a load cell under each valve: bottle plus drink (the calibration drift is on valve 1's)
      analog(s) { const out = []; for (let k = 1; k <= nOf(s); k++) { const b = atX(s, headX(s, k), 0.03), d = k === 1 && s.flt.drift ? 40 : 0; out.push(b ? Math.round(B.TARE + b.fill + d) : d); } return out; },
      step(s, dt, O, air, L) {
        inlinePins(s, L);
        const heads = []; for (let k = 1; k <= nOf(s); k++) heads.push({ k, x: headX(s, k), out: headOut(k) });
        fillStep(s, dt, O, air, L, heads, 'filler');
      },
      sound: s => ({ motor: s.v > 0 ? 0.18 : 0, freq: 96, rattle: s.v > 0 ? 0.04 : 0, water: s.out[1] ? 0.25 : 0 }) },
    capper: { air: true, refill: ['caps', B.CAPS, 'Cap chute refilled.'],
      init(s) { s.caps = B.CAPS; s.gap = 0.12; },
      hold: inlineHold,
      inputs(s, I) {
        const tight = k => { const b = atX(s, headX(s, k), 0.03); return !!b && b.capped && b.capTight; };
        I[3] = s.caps > 0 && !s.flt.chute;
        if (nOf(s) > 1) { I[2] = s.job('PE_COUNT'); I[5] = s.job('ZONE_FULL'); I[6] = s.job('PE_OUT'); for (let k = 1; k <= nOf(s); k++) I[torqueIn(k)] = tight(k); return; }
        I[2] = s.job('PE_CAP', 2.545); I[4] = tight(1);
      },
      step(s, dt, O, air, L) {
        inlinePins(s, L);
        const heads = []; for (let k = 1; k <= nOf(s); k++) heads.push({ k, x: headX(s, k), out: headOut(k) });
        capStep(s, dt, O, air, L, heads, 'capper');
      },
      sound: s => ({ motor: s.v > 0 ? 0.18 : 0, freq: 96, rattle: s.v > 0 ? 0.04 : 0, whine: s.out[1] ? 0.05 : 0, wfreq: 520 }) },
    // (step 6 Part 6d) the filler-capper monoblock: a fill valve over its load cell and a capping chuck on one frame and one
    // belt. Every stop of the belt stops both heads.
    fillcap: { air: true, refill: ['caps', B.CAPS, 'Cap chute refilled.'],
      init(s) { s.sizeSel = 1000; s.spilled = 0; s.caps = B.CAPS; s.gap = 0.12; },
      inputs(s, I) {
        const X = fcX(s), b = atX(s, X.c, 0.03);
        I[2] = s.job('PE_FILL', X.f + 0.045); I[3] = s.sizeSel === 1000;
        I[4] = s.job('PE_CAP', X.c + 0.045); I[5] = s.caps > 0 && !s.flt.chute; I[6] = !!b && b.capped && b.capTight;
      },
      analog(s) { const b = atX(s, fcX(s).f, 0.03), d = s.flt.drift ? 40 : 0; return [b ? Math.round(B.TARE + b.fill + d) : d]; },
      step(s, dt, O, air, L) {
        const X = fcX(s);
        fillStep(s, dt, O, air, L, [{ k: 1, x: X.f, out: 1 }], 'fillcap');
        capStep(s, dt, O, air, L, [{ k: 1, x: X.c, out: 2 }], 'fillcap');
      },
      sound: s => ({ motor: s.v > 0 ? 0.18 : 0, freq: 96, rattle: s.v > 0 ? 0.04 : 0, water: s.out[1] ? 0.25 : 0, whine: s.out[2] ? 0.05 : 0, wfreq: 520 }) },
    // (Part 6e) the accumulation table. While the machine after it is stopped, the bottles that keep coming go onto the
    // table instead of stopping the machines before it; when it runs again the table feeds them back, first in first out.
    // s.tq: the bottles on the table (out of line.items while they are there). Full: the bottles that still come stand on
    // the infeed belt, and while the machine before keeps pushing into them they fall over (READY off stops that).
    accum: { air: false,
      init(s) { s.tq = []; s.tipped = 0; s.mv = 9; s.pushT = 0; s.took = 0; s.tookHeld = 0; s.maxN = 0; s.outOrder = []; s.rdyN = 0; s.rdy = null; },
      cap(s) { const m = s.build && s.build.model === 'large' ? 'large' : 'small'; return TBL.CAP[m][(s.line.size || 1000) === 500 ? 500 : 1000]; },
      // a bottle that has reached the table's edge waits there while the table is stopped or full
      hold(s, b) { return b.kind === 'bottle' && b.x + b.L / 2 >= s.lx(TBL.IN) - 0.005 && b.x - b.L / 2 < s.lx(TBL.IN) && (!s.out[1] || s.tq.length >= DEFS.accum.cap(s)); },
      inputs(s, I) { I[2] = tableEye(s, 'PE_FULL', 1.5); I[3] = tableEye(s, 'PE_LOW', 3.6); },
      step(s, dt, O, air, L) {
        const C = DEFS.accum.cap(s); s.mv += dt;
        if (O[1]) {
          // onto the table: the bottle at the edge, if there is room
          const b = L.items.find(x => x.kind === 'bottle' && x.state === 'belt' && x.x + x.L / 2 >= s.lx(TBL.IN) - 0.005 && x.x - x.L / 2 < s.lx(TBL.IN) + 0.05);
          if (b && s.tq.length < C) { b.state = 'table'; b.tt = 0; s.tq.push(b); s.took++; if (!s.dsReady()) s.tookHeld++; s.mv = 0; }
          for (const q of s.tq) q.tt += dt;
          // back to single file: the oldest bottle that has crossed, when the discharge belt has room for it
          const q = s.tq[0], at = s.lx(TBL.OUT) + B.L / 2;
          if (q && q.tt >= TBL.T && s.v > 0 && !L.items.some(x => x.state === 'belt' && Math.abs(x.x - at) < x.L / 2 + B.L / 2 + 0.02)) {
            s.tq.shift(); q.state = 'belt'; q.x = at; L.items.push(q); s.outOrder.push(q.id); s.mv = 0;
          }
        }
        s.maxN = Math.max(s.maxN, s.tq.length);
        // line pressure: the table full, its infeed belt full of standing bottles, and the machine before still pushing
        // (on a bench the feed is the machine before: it feeds while READY is on)
        const p = s.prev(), standing = bottlesIn(s).filter(x => x.x < s.lx(TBL.IN)).length, pushing = p ? p.v > 0 : !!s.readyOut;
        if (s.tq.length >= C && standing >= 5 && pushing) s.pushT += dt; else s.pushT = 0; // the infeed belt backed up from the table's edge
        if (s.rdy !== null && s.rdy !== s.readyOut) s.rdyN++; s.rdy = s.readyOut;
        if (s.pushT > 2.5) {
          s.pushT = 0; const v = s.tq.splice(Math.floor(Math.random() * Math.min(8, s.tq.length)), 1)[0];
          if (v) { v.state = 'drop'; v.t = 0; v.x = s.lx(TBL.IN + 0.2); L.items.push(v); L.stats.dropped++; s.tipped++; }
          s.once('tip', true, `Bottles are falling over on the ${NAMES.accum.toLowerCase()}: it is full and the ${p ? (NAMES[p.type] || p.type).toLowerCase() : 'machine before'} keeps pushing into it.`);
        }
        if (s.tq.length < C) s._ev.tip = false;
      },
      sound: s => ({ motor: s.v > 0 ? 0.16 : 0, freq: 88, rattle: s.out[1] && s.tq.length ? 0.12 : 0.03 }) },
    // (Part 6f) the checkweigher. Each bottle crosses the weigh belt; the program weighs it once, tracks a bad one on the
    // encoder and pushes it into the locked bin. s.wf: what the load cell reads. The sorter (a build of model 'sort') has a
    // second pusher: the underweight bottles go into the reject bin (pusher 1), the overweight ones into the rework bin
    // (pusher 2). s.conf: when pushed bottles fell into a bin (the confirmation eye sees each one for a moment).
    // A bench (s.holdOnBad) stops the next machine once, for 4 s, while a bad bottle is on its way to the pusher.
    checkw: { air: true, refill: ['doorT', 4, 'Reject bin unlocked and emptied. It locks again after a few seconds.'],
      init(s) { s.sizeSel = 1000; s.gap = CW.GAP; s.wf = 0; s.pusher = 0; s.pusher2 = 0; s.binN = 0; s.binN2 = 0; s.locked = true; s.doorT = 0;
        s.rejGood = 0; s.rejBad = 0; s.wrongBin = 0; s.missed = 0; s.missT = null; s.weighed = 0; s.badOut = 0; s.overflow = 0; s.airPush = 0; s.conf = []; s.holdT = null; },
      sorter: s => !!(s.build && s.build.model === 'sort'),
      inputs(s, I) {
        const t = s.line.t;
        I[2] = s.job('PE_WEIGH', CW.EYE); I[3] = s.sizeSel === 1000;
        I[4] = !s.flt.enc && (s.beltPos % CW.ENC) < CW.ENC / 2;
        I[5] = !s.flt.confEye && s.conf.some(c => t - c >= CW.CONF[0] && t - c <= CW.CONF[1]); // (Part 7a) a dirty confirmation eye never sees the push
        I[6] = s.binN >= CW.BIN || s.binN2 >= CW.BIN;
        I[8] = s.locked;
        I[9] = !s.dumped && !s.sfDump && (!s.line.air || s.airBar() > 4);
      },
      analog(s) { return [Math.max(0, Math.round(s.wf + (s.flt.tare ? 30 : 0)))]; },
      step(s, dt, O, air, L) {
        const t = L.t, srt = DEFS.checkw.sorter(s), inS = bottlesIn(s);
        // the load cell: what rests on the weigh belt (a bottle half on it weighs half), settling with TAU
        let raw = 0;
        for (const b of inS) { const lx = b.x - s.x0, on = Math.max(0, Math.min(lx + b.L / 2, CW.W1) - Math.max(lx - b.L / 2, CW.W0)) / b.L; if (on > 0) raw += on * grams(b); }
        s.wf += (raw - s.wf) * Math.min(1, dt / CW.TAU);
        // the pushers: each pushes the bottle within 6 cm of it into its bin (a REJECT output with no pusher does nothing)
        const pus = [[s.devOf('REJECT', CW.PU), 1, 'pusher']].concat(srt ? [[s.devOf('REJECT2', CW.PU2), 2, 'pusher2']] : []);
        for (const [pu, k, key] of pus) {
          const was = s[key]; s[key] = Math.max(0, Math.min(1, s[key] + (O[k] && air && pu && !s.flt.stuck && !s.faults.stuck && !s.stuck ? 1 : -1) * dt / 0.08));
          if (!pu || !(was < 0.5 && s[key] >= 0.5)) continue;
          const b = atX(s, pu.x, 0.06);
          if (!b) { if (++s.airPush === 1) s.events.push('The reject pusher fired with no bottle in front of it.'); continue; }
          b.state = 'rej'; b.t = 0; L.stats.rejected++;
          const c = wClass(b);
          if (c === 'ok') { s.rejGood++; L.stats.falseRej++; } else s.rejBad++;
          if (srt && c !== 'ok' && c !== (k === 1 ? 'under' : 'over')) s.wrongBin++;
          if ((k === 1 ? s.binN : s.binN2) >= CW.BIN) { s.overflow++; b.state = 'drop'; L.stats.dropped++; if (s.overflow === 1) s.events.push(`The ${k === 1 ? 'reject' : 'rework'} bin is full: the pusher knocked a bottle onto the floor.`); }
          else { if (k === 1) s.binN++; else s.binN2++; s.conf.push(t); }
        }
        s.conf = s.conf.filter(c => t - c < 1);
        // bottles weighed, bad ones that got past the pusher that should have taken them, bad ones that left the machine
        for (const b of inS) {
          // (Part 7a) s.shortNext: the next few bottles coming in were short-filled upstream (a breakdown's call needs a
          // bad bottle to show a reject that can't be made or proven)
          if (s.shortNext > 0 && !b.cwS && b.x - s.x0 < CW.W0 && b.fill > 0) { b.cwS = true; b.fill = Math.max(0, b.fill - 70); s.shortNext--; }
          const lx = b.x - s.x0, c = wClass(b);
          if (!b.cwW && lx > CW.W1) { b.cwW = true; s.weighed++; }
          for (const [pu, k] of pus) if (pu && c !== 'ok' && (!srt || c === (k === 1 ? 'under' : 'over')) && !b['cwP' + k] && lx > pu.x + 0.07) {
            b['cwP' + k] = true; s.missed++; if (s.missT === null) s.missT = t;
          }
          if (!b.cwOut && lx > 4.8) { b.cwOut = true; if (c !== 'ok') { s.badOut++; s.events.push(`An ${c}weight bottle (${Math.round(grams(b))} g) got past the checkweigher.`); } }
        }
        // the bin door: unlocked to empty the bins, locked again after doorT seconds
        if (s.doorT > 0) { if (s.locked) { s.binN = 0; s.binN2 = 0; s.overflow = 0; } s.locked = false; s.doorT -= dt; if (s.doorT <= 0) { s.doorT = 0; s.locked = true; } }
        // a bench: the next machine stops once for 4 s while a bad bottle is between the weigh belt and the pusher
        if (s.holdOnBad && s.holdT === null && t > 12 && s.v > 0) {
          const p1 = s.devOf('REJECT', CW.PU);
          if (p1 && inS.some(b => wClass(b) !== 'ok' && b.cwW && b.x - s.x0 < p1.x - 0.07)) { s.holdT = t; s.dsHold = true; }
        }
        if (s.holdT !== null && s.dsHold && t - s.holdT >= 4) s.dsHold = false;
        if (s.missT !== null && s.v === 0 && t - s.missT <= 1) s.stopAfterMiss = true; // for the tests: the belt stopped after a missed reject
      },
      sound: s => ({ motor: s.v > 0 ? 0.16 : 0, freq: 100, rattle: s.v > 0 ? 0.04 : 0, hiss: s.out[1] || s.out[2] ? 0.14 : 0 }) },
    blabeler: { air: true, refill: ['labels', B.LABELS, 'New label roll loaded.'],
      hold(s, b) { return b.kind === 'bottle' && !b.pocket && !!b.screwWait && b.x >= s.x0; },
      init(s) { s.labels = B.LABELS; s.gap = B.PITCH - B.L; s.pusher = 0; s.rejGood = 0; s.rejBad = 0; s.n = 0; },
      inputs(s, I) {
        const cam = s.devOf('CAMERA', 2.0), b = cam && atX(s, cam.x, 0.03); // the camera triggers itself on the bottle in front of it
        I[2] = !!b; I[3] = !!b && camBad(b);
        I[4] = !s.flt.pulse && (s.beltPos % B.PITCH) < B.PITCH / 2;
      },
      step(s, dt, O, air, L) {
        // the timing screw puts each bottle in a pocket, 0.25 m apart, lined up with the camera and the pusher
        // One bottle per pocket: a bottle that arrives closer behind the one ahead than a pocket waits at the screw (hold)
        // until the next free pocket comes round to it.
        const ph = s.beltPos % B.PITCH, inS = bottlesIn(s);
        for (const b of inS) {
          if (!b.pocket && b.x - s.x0 < 0.4) {
            const x = s.x0 + ph + Math.round((b.x - s.x0 - ph) / B.PITCH) * B.PITCH;
            const taken = inS.some(o => o !== b && o.pocket && Math.abs(o.x - x) < B.PITCH / 2);
            if (!taken && (!b.screwWait || Math.abs(b.x - x) < 0.012)) { b.x = x; b.pocket = true; b.screwWait = false; } else b.screwWait = true;
          }
          const lx = b.x - s.x0;
          if (!b.label && lx >= s.hx(1.25)) { if (s.labels > 0) { s.labels--; s.n++; b.label = s.flt.splice ? (s.n % 3 ? 'bad' : 'good') : (s.n % 23 === 0 ? 'bad' : 'good'); } else b.label = 'none'; }
        }
        const pu = s.devOf('REJECT', 3.0); // the reject pusher (a REJECT output with no pusher on it does nothing)
        const was = s.pusher; s.pusher = Math.max(0, Math.min(1, s.pusher + (O[1] && air && pu ? 1 : -1) * dt / 0.08));
        if (pu && was < 0.5 && s.pusher >= 0.5) {
          const b = atX(s, pu.x, 0.06);
          if (b) { b.state = 'rej'; b.t = 0; L.stats.rejected++; if (camBad(b)) s.rejBad++; else { s.rejGood++; L.stats.falseRej++; } }
        }
        s.once('labels', s.labels === 0, 'The label roll has run out. Load a new one.');
      },
      sound: hiss },
    casepacker: { air: true, refill: ['cases', B.CASES, 'Case magazine refilled.'],
      init(s) { s.cases = B.CASES; s.gap = 0.08; s.packT = 0; s.placedT = 0; s.packedCases = []; s.robot = 0; },
      hold(s, b) {
        if (b.kind !== 'bottle') return false;
        const lx = b.x - s.x0, bd = s.build;
        if (lx + b.L / 2 >= (bd ? bd.hx : 3.4) - 0.005) return true;     // end stop of the pick zone (the robot's)
        const g = bd ? bd.devOf('GATE') : null;                           // stop gate closed: its pin holds the next bottle
        if (s.out[2] && (bd ? g && lx <= g.x - 0.045 && lx > g.x - 0.125 : lx <= 1.5 && lx > 1.42)) return true;
        return false;
      },
      inputs(s, I) { I[2] = s.job('PE_COUNT', 1.7); I[3] = s.placedT > 0; I[4] = s.cases > 0; I[5] = s.job('ZONE_FULL', 2.48); },
      step(s, dt, O, air, L) {
        s.placedT = Math.max(0, s.placedT - dt);
        if (O[1] && !s.done) {
          s.packT += dt; s.robot = Math.min(1, s.packT / 1.5);
          // a machine you built (step 6): the gripper takes the bottles that are in the zone when it comes down, halfway
          // through the pick; a bottle that gets there later is left for the next case
          if (s.build && !s.grab && s.packT >= 0.75) s.grab = bottlesIn(s).filter(b => b.x - s.x0 >= s.build.hx - 1.1);
          if (s.packT >= 1.5) {
            const zone = s.grab ? s.grab.filter(b => b.state === 'belt') : bottlesIn(s).filter(b => b.x - s.x0 >= 2.3); // the gripper's 6 cups reach 1.1 m back from the end stop
            const weak = s.flt.vac || (s.line.air && s.airBar() < 4); // a split cup, or too little air for the vacuum generator
            const take = weak ? zone.slice(0, 4) : zone;
            if (weak && zone.length > 4) { zone.slice(4).forEach(b => { b.state = 'drop'; b.t = 0; }); s.events.push('The robot dropped bottles on the way to the case. The vacuum on the gripper is weak.'); }
            if (s.cases > 0 && take.length) {
              s.cases--;
              take.forEach(b => { b.state = 'packed'; });
              const n = take.length, ok = take.every(goodBottle);
              L.newItem(s.lx(s.build ? s.build.hx + 0.85 : 4.25), { kind: 'case', L: 0.5, n, good: n === B.CASE && ok, size: take[0].size, bottles: take.map(b => ({ size: b.size, label: b.label })) });
              L.stats.made--; // cases are not new products
              if (n !== B.CASE) s.events.push(`A case was packed with ${n} bottles instead of ${B.CASE}.`);
            }
            L.items = L.items.filter(b => b.state !== 'packed');
            s.done = true; s.placedT = 0.05;
          }
        }
        if (!O[1]) { s.done = false; s.packT = 0; s.grab = null; s.robot = Math.max(0, s.robot - dt / 0.6); }
        s.once('cases', s.cases === 0, 'The case magazine is empty. Refill it.');
      },
      sound: hiss }
  };
  Object.assign(PK.DEFS, DEFS);

  // ---------- Known-good programs ----------
  // The maker's program for an inline head (step 6 Part 4b), n valves or chucks: count n in past the entry gate and close
  // it; once the last one has settled under its valve, fill each to its own weight (or cap each until its clutch says
  // tight, 2 s at most); when all n are done, drop the exit pin and open the entry gate together, so the full bottles go
  // out while the next n come in; n counted out past the exit pin: the pin comes up again. The belt never stops for a
  // bottle, so READY stays on and the machine before keeps running: the bottles queue up against the entry gate.
  function inlineProgram(type, n) {
    const R = [], F = type === 'filler', rel = 'B3:0/5', what = F ? 'valve' : 'chuck', all = [];
    for (let k = 1; k <= n; k++) all.push(c('XIC', 'B3:0/' + k));
    R.push(runRung(false));
    R.push(ote('Belt runs while the next machine is ready: the pins hold the bottles, not the belt', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/7')]], 'O:0/0'));
    R.push(ready());
    R.push(rung('Count the bottles in past the entry gate', [[c('XIC', 'I:0/2')]], { op: 'CTU', addr: 'C5:0', pre: n }));
    R.push(ote(`${n} in: close the entry gate`, [[c('XIC', 'C5:0/DN')]], 'O:0/2'));
    R.push(ton(`All ${n} in place and settled`, [[c('XIC', 'C5:0/DN'), c('XIC', F ? 'I:0/4' : 'I:0/5'), c('XIO', rel)]], 'T4:0', 300));
    for (let k = 1; k <= n; k++) {
      const out = 'O:0/' + headOut(k), done = 'B3:0/' + k;
      if (F) {
        R.push(otl(`Valve ${k}: full at 525 g (500 ml) or 1025 g (1 L)`, [[c('XIC', 'T4:0/DN'), c('XIO', 'I:0/3'), cmp('GEQ', 'I:1.' + (k - 1), 525)], [null, c('XIC', 'I:0/3'), cmp('GEQ', 'I:1.' + (k - 1), 1025)]], done, [[0, 1], [0, 3]]));
        R.push(ote(`Fill valve ${k} open until its bottle is full`, [[c('XIC', 'B3:0/0'), c('XIC', 'T4:0/DN'), c('XIO', done), c('XIO', rel)]], out));
      } else {
        R.push(ote(`Chuck ${k} caps its bottle (needs caps)`, [[c('XIC', 'B3:0/0'), c('XIC', 'T4:0/DN'), c('XIO', done), c('XIO', rel), c('XIC', 'I:0/3')]], out));
        R.push(ton(`Chuck ${k} time limit`, [[c('XIC', out)]], 'T4:' + k, 2000));
        R.push(otl(`Bottle ${k} capped: tight, or gave up after 2 s`, [[c('XIC', 'I:0/' + torqueIn(k))], [c('XIC', 'T4:' + k + '/DN')]], done, [[0, 0], [0, 1]]));
      }
    }
    R.push(rung(`All ${n} done: open the entry gate for the next ${n}`, [all.concat([c('XIO', rel)])], { op: 'RES', addr: 'C5:0', pre: 0 }));
    R.push(otl(`All ${n} done: let them out`, [all.slice()], rel));
    R.push(ote('Exit pin up, except while letting them out', [[c('XIC', 'B3:0/0'), c('XIO', rel)]], 'O:0/3'));
    R.push(rung('Count the bottles out past the exit pin', [[c('XIC', 'I:0/6')]], { op: 'CTU', addr: 'C5:1', pre: n }));
    R.push(otu(`All ${n} out: exit pin up again`, [[c('XIC', 'C5:1/DN')]], rel));
    for (let k = 1; k <= n; k++) R.push(otu(`Ready for the next bottle under ${what} ${k}`, [[c('XIC', 'C5:1/DN')]], 'B3:0/' + k));
    R.push(rung('Start counting out the next ones', [[c('XIC', 'C5:1/DN')]], { op: 'RES', addr: 'C5:1', pre: 0 }));
    R.push(...lights(false, F ? null : [c('XIC', 'B3:0/0'), c('XIO', 'I:0/3')]));
    return P.lx.withScaling({ version: 1, rungs: R }, type, ioFor(type, n));
  }
  function program(type, o) {
    o = o || {}; const R = [];
    if (o.n > 1 && (type === 'filler' || type === 'capper')) return inlineProgram(type, Math.min(INLINE.MAX, o.n));
    if (type === 'unscrambler') {
      R.push(runRung(false));
      R.push(ote('Belt runs while the rinser is ready', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/7')]], 'O:0/0'));
      R.push(ton('Outfeed backed up for 1 s', [[c('XIC', 'I:0/2')]], 'T4:0', 1000));
      R.push(ote(o.noStop ? 'Feed bottles' : 'Feed bottles only while the belt runs and is not backed up', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/3')].concat(o.noStop ? [] : [c('XIC', 'O:0/0'), c('XIO', 'T4:0/DN')])], 'O:0/1'));
      R.push(...lights(false, [c('XIC', 'B3:0/0'), c('XIO', 'O:0/1')]));
    }
    if (type === 'rinser') {
      R.push(runRung(false));
      R.push(ote('Belt runs while the filler is ready', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/7')]], 'O:0/0'));
      R.push(ready());
      R.push(ote(o.always ? 'Air knife on while running' : 'Air knife only while a bottle is in front of it', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/3')].concat(o.always ? [] : [c('XIC', 'I:0/2')])], 'O:0/1'));
      R.push(...lights(false));
    }
    if (type === 'filler') {
      R.push(runRung(false));
      R.push(ote('Belt runs unless a bottle is waiting to be filled', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/7'), c('XIO', 'I:0/2')], [null, null, c('XIC', 'B3:0/1')]], 'O:0/0', [[0, 2], [0, 3]]));
      R.push(ready());
      if (o.timed) {
        R.push(ton('Fill for 0.7 s', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/2')]], 'T4:0', 700));
        R.push(otl('Full', [[c('XIC', 'T4:0/DN')]], 'B3:0/1'));
      } else {
        R.push(otl('500 ml recipe: full at 525 g', [[c('XIC', 'I:0/2'), c('XIO', 'I:0/3'), cmp('GEQ', 'I:1.0', 525)], [null, c('XIC', 'I:0/3'), cmp('GEQ', 'I:1.0', 1025)]], 'B3:0/1', [[0, 1], [0, 3]]));
      }
      R.push(ote('Fill valve open until full', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/2'), c('XIO', 'B3:0/1')]], 'O:0/1'));
      R.push(otu('Bottle gone: ready for the next', [[c('XIO', 'I:0/2')]], 'B3:0/1'));
      R.push(...lights(false));
    }
    if (type === 'capper') {
      R.push(runRung(false));
      R.push(ote('Belt runs unless a bottle is waiting for its cap', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/7'), c('XIO', 'I:0/2')], [null, null, c('XIC', 'B3:0/1')]], 'O:0/0', [[0, 2], [0, 3]]));
      R.push(ready());
      R.push(ote('Chuck runs on a bottle with no cap yet', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/2'), c('XIO', 'B3:0/1')].concat(o.noCapCheck ? [] : [c('XIC', 'I:0/3')])], 'O:0/1'));
      R.push(ton('Chuck time limit', [[c('XIC', 'O:0/1')]], 'T4:0', o.noCapCheck ? 800 : 2000));
      if (o.noCapCheck) R.push(otl('Capped (after the time)', [[c('XIC', 'T4:0/DN')]], 'B3:0/1'));
      else R.push(otl('Capped: tight, or gave up after 2 s', [[c('XIC', 'I:0/4')], [c('XIC', 'T4:0/DN')]], 'B3:0/1', [[0, 0], [0, 1]]));
      R.push(otu('Bottle gone', [[c('XIO', 'I:0/2')]], 'B3:0/1'));
      R.push(...lights(false, [c('XIC', 'B3:0/0'), c('XIO', 'I:0/3')]));
    }
    if (type === 'fillcap') {
      // (step 6 Part 6d) one belt under both heads: it stops while a bottle waits under the valve or under the chuck
      R.push(runRung(false));
      R.push(ote(o.fillOnly ? 'Belt runs unless a bottle is waiting to be filled' : 'Belt runs unless a bottle is waiting to be filled or capped',
        o.fillOnly ? [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/7'), c('XIO', 'I:0/2')], [null, null, c('XIC', 'B3:0/1')]]
          : [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/7'), c('XIO', 'I:0/2'), c('XIO', 'I:0/4')], [null, null, c('XIC', 'B3:0/1'), c('XIC', 'B3:0/2')]],
        'O:0/0', o.fillOnly ? [[0, 2], [0, 3]] : [[0, 2], [0, 3], [0, 4]]));
      R.push(ready());
      R.push(otl('500 ml recipe: full at 525 g', [[c('XIC', 'I:0/2'), c('XIO', 'I:0/3'), cmp('GEQ', 'I:1.0', 525)], [null, c('XIC', 'I:0/3'), cmp('GEQ', 'I:1.0', 1025)]], 'B3:0/1', [[0, 1], [0, 3]]));
      R.push(ote('Fill valve open until full', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/2'), c('XIO', 'B3:0/1')]], 'O:0/1'));
      R.push(otu('Bottle gone from the valve: ready for the next', [[c('XIO', 'I:0/2')]], 'B3:0/1'));
      R.push(ote('Chuck runs on a bottle with no cap yet', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/4'), c('XIO', 'B3:0/2'), c('XIC', 'I:0/5')]], 'O:0/2'));
      R.push(ton('Chuck time limit', [[c('XIC', 'O:0/2')]], 'T4:0', 2000));
      R.push(otl('Capped: tight, or gave up after 2 s', [[c('XIC', 'I:0/6')], [c('XIC', 'T4:0/DN')]], 'B3:0/2', [[0, 0], [0, 1]]));
      R.push(otu('Bottle gone from the chuck', [[c('XIO', 'I:0/4')]], 'B3:0/2'));
      const Lt = lights(false);
      Lt[1] = ote('Amber: waiting for the next machine or for caps', [[c('XIC', 'B3:0/0'), c('XIO', 'I:0/7')], [null, c('XIO', 'I:0/5')]], 'O:0/6', [[0, 1], [0, 2]]);
      R.push(...Lt);
    }
    if (type === 'accum') {
      // (Part 6e) the accumulation table: the belts and the table run whenever the machine runs, so the bottles that the
      // next machine can't take go onto the table; READY tells the machine before to stop only once the table is full.
      // o.starter: the habit from every other machine (belt with DS_READY, READY with the belt): the table never fills.
      // o.raw: READY straight off PE_FULL, with no timers: it chatters while the table empties.
      R.push(runRung(false));
      if (o.starter) {
        R.push(ote('Belts run while the next machine is ready', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/7')]], 'O:0/0'));
        R.push(ote('Table runs with the belts', [[c('XIC', 'O:0/0')]], 'O:0/1'));
        R.push(ready());
      } else {
        R.push(ote('Belts run while the machine runs (not only while the next one is ready)', [[c('XIC', 'B3:0/0')]], 'O:0/0'));
        R.push(ote('Table runs while the machine runs', [[c('XIC', 'B3:0/0')]], 'O:0/1'));
        if (o.raw) R.push(ote('Tell the machine before: ready unless the table is full', [[c('XIC', 'B3:0/0'), c('XIO', 'I:0/2')]], 'O:0/4'));
        else {
          R.push(ton('PE_FULL on for 1 s: the table is full', [[c('XIC', 'I:0/2')]], 'T4:0', 1000));
          R.push(ton('PE_FULL off for 3 s: there is room again', [[c('XIO', 'I:0/2')]], 'T4:1', 3000));
          R.push(otl('Table full', [[c('XIC', 'T4:0/DN')]], 'B3:0/1'));
          R.push(otu('Room again', [[c('XIC', 'T4:1/DN')]], 'B3:0/1'));
          R.push(ote('Tell the machine before: ready unless the table is full', [[c('XIC', 'B3:0/0'), c('XIO', 'B3:0/1')]], 'O:0/4'));
        }
      }
      const Lt = lights(false);
      if (!o.starter) Lt[1] = ote('Amber: the table is full, or the next machine is not ready', [[c('XIC', 'B3:0/0'), c('XIO', 'I:0/7')], [null, c(o.raw ? 'XIC' : 'XIC', o.raw ? 'I:0/2' : 'B3:0/1')]], 'O:0/6', [[0, 1], [0, 2]]);
      R.push(...Lt);
    }
    if (type === 'checkw') {
      // (Part 6f) the checkweigher. Every program weighs each bottle once, 0.1 s after it is fully in front of PE_WEIGH
      // (the scale has settled), against the recipe's limits. o.starter (the machine maker's first program): it times the
      // reject with a TON from the weighing, and nothing proves the push. The answer tracks the bad bit on the encoder in
      // TRACK (BSL, one bit per 5 cm) to the pusher, bit o.bit; every push must be seen by PE_CONFIRM within 0.5 s, and the
      // belt runs only while a reject can be made and proven. o.n === 2: the sorter (UNDER to pusher 1, OVER on TRACK2 to
      // pusher 2 at bit o.bit2).
      const k = o.bit || 8, n2 = o.n === 2, k2 = o.bit2 || 14;
      R.push(runRung(false));
      if (o.starter) R.push(ote('Belt runs while the next machine is ready', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/7')]], 'O:0/0'));
      else R.push(ote('Belt runs while the next machine is ready, and only while a reject can be made and proven', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/7'), c('XIO', 'B3:0/4'), c('XIO', 'I:0/6'), c('XIC', 'I:0/8'), c('XIC', 'I:0/9')]], 'O:0/0'));
      R.push(ready());
      R.push(ton('Bottle on the weigh belt: let the scale settle', [[c('XIC', 'I:0/2')]], 'T4:0', CW.SETTLE));
      const brW = [[0, 2], [0, 4], [1, 2], [1, 4], [2, 2], [2, 4]];
      if (!n2) R.push(otl('Weigh it once: outside the limits for the recipe is BAD', [[c('XIC', 'T4:0/DN'), c('ONS', 'B3:0/1'), c('XIO', 'I:0/3'), cmp('LES', 'I:1.0', CW.LIM[500][0])],
        [null, null, c('XIO', 'I:0/3'), cmp('GRT', 'I:1.0', CW.LIM[500][1])], [null, null, c('XIC', 'I:0/3'), cmp('LES', 'I:1.0', CW.LIM[1000][0])], [null, null, c('XIC', 'I:0/3'), cmp('GRT', 'I:1.0', CW.LIM[1000][1])]], 'B3:0/2', brW));
      else {
        R.push(otl('Weigh it once: underweight for the recipe', [[c('XIC', 'T4:0/DN'), c('ONS', 'B3:0/1'), c('XIO', 'I:0/3'), cmp('LES', 'I:1.0', CW.LIM[500][0])], [null, null, c('XIC', 'I:0/3'), cmp('LES', 'I:1.0', CW.LIM[1000][0])]], 'B3:0/2', [[0, 2], [0, 4]]));
        R.push(otl('Weigh it once: overweight for the recipe', [[c('XIC', 'T4:0/DN'), c('ONS', 'B3:0/6'), c('XIO', 'I:0/3'), cmp('GRT', 'I:1.0', CW.LIM[500][1])], [null, null, c('XIC', 'I:0/3'), cmp('GRT', 'I:1.0', CW.LIM[1000][1])]], 'B3:0/3', [[0, 2], [0, 4]]));
      }
      if (o.starter) {
        const ms = Math.round(((CW.PU - (CW.EYE + 0.025)) / B.V - 0.04) * 100) * 10;
        R.push(ton(`Time from the scale to the pusher (${ms} ms at full belt speed)`, [[c('XIC', 'B3:0/2')]], 'T4:1', ms));
        R.push(ote('Time is up: push', [[c('XIC', 'T4:1/DN')]], 'O:0/1'));
        R.push(ton('Push for 0.1 s', [[c('XIC', 'O:0/1')]], 'T4:2', 100));
        R.push(otu('Pushed: forget it', [[c('XIC', 'T4:2/DN')]], 'B3:0/2'));
      } else {
        R.push(rung('Every 5 cm of belt: shift the bad bit in', [[c('XIC', 'I:0/4')]], { op: 'BSL', addr: 'B3:1', src: 'B3:0/2', pre: 16 }));
        R.push(otu('The bad bit is in the register: clear it', [[c('XIC', 'B3:1/0')]], 'B3:0/2'));
        if (n2) {
          R.push(rung('Every 5 cm of belt: shift the overweight bit in', [[c('XIC', 'I:0/4')]], { op: 'BSL', addr: 'B3:2', src: 'B3:0/3', pre: 16 }));
          R.push(otu('The overweight bit is in the register: clear it', [[c('XIC', 'B3:2/0')]], 'B3:0/3'));
        }
        R.push(ote(`${n2 ? 'Underweight' : 'Bad'} bottle at the pusher (${k} pulses, ${k * 5} cm on): push`, [[c('XIC', 'B3:1/' + k)]], 'O:0/1'));
        if (n2) R.push(ote(`Overweight bottle at pusher 2 (${k2} pulses, ${k2 * 5} cm on): push`, [[c('XIC', 'B3:2/' + k2)]], 'O:0/2'));
        R.push(otl('Each push must be proven: wait for the confirmation eye', n2 ? [[c('XIC', 'O:0/1'), c('ONS', 'B3:0/7')], [c('XIC', 'O:0/2'), c('ONS', 'B3:0/8')]] : [[c('XIC', 'O:0/1'), c('ONS', 'B3:0/7')]], 'B3:0/5', n2 ? [[0, 0], [0, 2]] : undefined));
        R.push(otu('Confirmed: the bottle fell into the bin', [[c('XIC', 'I:0/5')]], 'B3:0/5'));
        R.push(ton('No confirmation within 0.5 s', [[c('XIC', 'B3:0/5')]], 'T4:1', 500));
        R.push(otl('Reject not proven: stop the belt', [[c('XIC', 'T4:1/DN')]], 'B3:0/4'));
        R.push(otu('START resets the reject fault (find the bottle that got past first)', [[c('XIC', 'I:0/0')]], 'B3:0/4'));
        R.push(otu('START: forget the missed reject', [[c('XIC', 'I:0/0')]], 'B3:0/5'));
      }
      const Lt = lights(false);
      if (!o.starter) Lt[2] = ote('Red: safety circuit open, a reject not proven, the bin full or unlocked, or low air', [[c('XIO', 'I:0/15')], [c('XIC', 'B3:0/4')], [c('XIC', 'I:0/6')], [c('XIO', 'I:0/8')], [c('XIO', 'I:0/9')]], 'O:0/7', [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0], [2, 1], [3, 0], [3, 1]]);
      R.push(...Lt);
    }
    if (type === 'blabeler') {
      R.push(runRung(false));
      R.push(ote('Belt runs while the case packer is ready', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/7')]], 'O:0/0'));
      R.push(ready());
      if (o.direct) R.push(ote('Reject when the camera says bad', [[c('XIC', 'I:0/3')]], 'O:0/1'));
      else {
        const k = o.bit || 4; // pockets from the camera to the pusher (a machine you build sets it, step 6)
        R.push(rung('Every pocket: shift the camera result in', [[c('XIC', 'I:0/4')]], { op: 'BSL', addr: 'B3:1', src: 'I:0/3', pre: k > 7 ? 16 : 8 }));
        R.push(ote(`Bad bottle has reached the pusher (${k} pockets on)`, [[c('XIC', 'B3:1/' + k), c('XIC', 'I:0/4')]], 'O:0/1'));
      }
      R.push(...lights(false));
    }
    if (type === 'casepacker') {
      R.push(runRung(false));
      R.push(ote('Belt runs while the palletizer is ready', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/7')]], 'O:0/0'));
      R.push(ready());
      if (o.timed) {
        R.push(ton('Pack every 8 s', [[c('XIC', 'B3:0/0'), c('XIO', 'O:0/1')]], 'T4:0', 8000));
        R.push(otl('Pick', [[c('XIC', 'T4:0/DN'), c('XIC', 'I:0/4')]], 'O:0/1'));
        R.push(otu('Robot done', [[c('XIC', 'I:0/3')]], 'O:0/1'));
      } else {
        R.push(rung('Count bottles past the gate', [[c('XIC', 'I:0/2')]], { op: 'CTU', addr: 'C5:0', pre: 6 }));
        R.push(ote('Six counted: close the gate', [[c('XIC', 'C5:0/DN')]], 'O:0/2'));
        R.push(ton('Pick zone full and settled (times only while the belt runs)', [[c('XIC', 'C5:0/DN'), c('XIC', 'I:0/5'), c('XIC', 'O:0/0')]], 'T4:0', 400));
        R.push(otl('Pick the six', [[c('XIC', 'B3:0/0'), c('XIC', 'T4:0/DN'), c('XIC', 'I:0/4')]], 'O:0/1'));
        R.push(otu('Robot done', [[c('XIC', 'I:0/3')]], 'O:0/1'));
        R.push(rung('Start counting the next six', [[c('XIC', 'I:0/3')]], { op: 'RES', addr: 'C5:0', pre: 0 }));
      }
      R.push(...lights(false, [c('XIC', 'B3:0/0'), c('XIO', 'I:0/4')]));
    }
    if (type === 'palletizer') return PK.program('palletizer', o);
    return P.lx.withScaling({ version: 1, rungs: R }, type, ioFor(type, o.n)); // analog machines start with their CPT scaling rungs
  }

  // ---------- Test benches ----------
  const LINE = { v: B.V, gap: B.GAP, ideal: B.IDEAL_S, goodCase: b => b.kind === 'case' && b.good };
  const bottle = (n, extra) => Object.assign({ kind: 'bottle', L: B.L, size: 1000, fill: 0, rinsed: true, capped: false, capTight: false, label: null }, extra || {});
  Object.assign(PK.FEED_ITEM, {
    rinser: () => bottle(0, { rinsed: false }),
    filler: () => bottle(),
    capper: () => bottle(0, { fill: 1000 }),
    fillcap: () => bottle(),
    accum: () => bottle(0, { fill: 1000, capped: true, capTight: true }),
    // (Part 6f) every 7th bottle underfilled, every 11th overfilled, the rest a few grams either side of the litre
    checkw: n => bottle(0, { fill: n % 7 === 3 ? 940 : n % 11 === 6 ? 1075 : 1000 + ((n * 37) % 21) - 10, capped: true, capTight: true }),
    blabeler: n => bottle(0, { fill: n % 5 === 0 ? 700 : 1000, capped: true, capTight: true }),
    casepacker: () => bottle(0, { fill: 1000, capped: true, capTight: true, label: 'good' })
  });
  const bench = (t, gap) => PK.bench(t, { line: LINE, gap: gap || 0.35 });

  // ---------- Work orders ----------
  const startOnly = [{ t: 0.5, set: { 0: true } }, { t: 0.8, set: { 0: false } }];
  const outB = s => (s.outItems || []).filter(b => b.kind === 'bottle');
  const WO = {
    unscrambler: [{ id: 'b1a', num: 'WO-8101', title: 'Stop feeding when the line backs up', from: 'Line lead',
      brief: 'When the rinser stops, the unscrambler keeps standing bottles up and pushing them out. They have nowhere to go and spill onto the floor. Only feed while the belt is running, and stop feeding if bottles have backed up to the outfeed eye for 1 second.',
      req: ['FEED only while RUN, HOPPER_OK and the belt (CONV) is on.', 'TON T4:0 1000 ms on PE_BACKUP; no feeding while T4:0/DN.', 'No spilled bottles when the rinser stops for 20 s.'],
      learn: ['On a fast line, product keeps coming for a moment after the next machine stops. A "backed up" eye with a short timer is how real lines tell the difference between a bottle going past and a queue.'],
      hints: ['Add XIC CONV (O:0/0) to the FEED rung, so it stops when the belt stops.', 'Rung: PE_BACKUP to TON T4:0 1000. Add XIO T4:0/DN to the FEED rung.'],
      starter: program('unscrambler', { noStop: true }), answer: program('unscrambler'),
      test: { kind: 'run', seconds: 55, script: startOnly.concat([{ t: 15, prop: { dsHold: true } }, { t: 35, prop: { dsHold: false } }]),
        checks: s => [[s.fed >= 25, `${s.fed} bottles fed`, `Only ${s.fed} bottles were fed in 55 s.`], [s.spills === 0, 'No bottles spilled', `${s.spills} bottles spilled onto the floor.`]] } }],
    rinser: [{ id: 'b2a', num: 'WO-8201', title: 'Only blow when there is a bottle', from: 'Energy team',
      brief: 'The ionised air knife blows all the time the rinser runs, even between bottles. Compressed air is one of the most expensive things in a plant. Open the valve only while a bottle is in front of the knife. Every bottle must still get rinsed.',
      req: ['RINSE only while RUN, AIR_OK and PE_RINSE.', 'Every bottle rinsed.', 'Air knife on for less than half the running time.'],
      learn: ['A plant air leak or a valve left open costs real money: making compressed air takes about 8 times the energy of the work it does. Switching air by a sensor is one of the cheapest energy savings there is.'],
      hints: ['Add XIC PE_RINSE (I:0/2) to the RINSE rung.'],
      starter: program('rinser', { always: true }), answer: program('rinser'),
      test: { kind: 'run', seconds: 40, script: startOnly,
        checks: s => { const out = outB(s), un = out.filter(b => !b.rinsed).length, frac = s.runT ? s.airT / s.runT : 1; return [[out.length >= 20, `${out.length} bottles through`, 'Too few bottles came through.'], [un === 0, 'Every bottle rinsed', `${un} bottles went on unrinsed.`], [frac < 0.5, `Air knife on ${Math.round(frac * 100)}% of the time`, `The air knife was on ${Math.round(frac * 100)}% of the time.`]]; } } }],
    filler: [{ id: 'b3a', num: 'WO-8301', title: 'Fill by weight, for both bottle sizes', from: 'Quality',
      brief: 'The filler opens the valve for a fixed time. That was fine for 500 ml, but the plant now also runs 1 litre bottles, and they leave half full. Fill by weight instead: the load cell under the valve reads the bottle plus the drink. Use the recipe selector SIZE_1L from the HMI to pick the target.',
      req: ['FULL latches when WEIGHT ≥ 525 g with SIZE_1L off, or ≥ 1025 g with SIZE_1L on.', 'FILL while PE_FILL and not FULL.', 'Every bottle within 3% of its size, for both recipes.'],
      learn: ['A recipe is a set of numbers for one product. Here it is just one selector bit choosing between two compares; in bigger PLCs a recipe is a block of numbers copied in with MOV.', 'The empty bottle weighs 25 g, so the targets are 500 + 25 and 1000 + 25. That is called the tare weight.'],
      hints: ['Delete the timer rungs. Rung: PE_FILL, XIO SIZE_1L, GEQ WEIGHT 525, OTL FULL.', 'Add a branch around XIO SIZE_1L and the GEQ: XIC SIZE_1L, GEQ WEIGHT 1025.'],
      starter: program('filler', { timed: true }), answer: program('filler'),
      test: { kind: 'run', seconds: 90, script: startOnly.concat([{ t: 26, prop: { feedPause: true } }, { t: 46, prop: { sizeSel: 500, feedPause: false } }]),
        before: s => { const L = s.line, f = L.feed.bind(L); L.opts.feed.item = () => bottle(0, { size: s.sizeSel }); L.feed = dt => { if (!s.feedPause) f(dt); }; },
        checks: s => { const out = outB(s), bad = out.filter(b => !fillOK(b)); const b1 = out.filter(b => b.size === 1000).length, b5 = out.filter(b => b.size === 500).length;
          return [[b1 >= 4 && b5 >= 4, `${b1} litre and ${b5} half-litre bottles filled`, `Only ${b1} litre and ${b5} half-litre bottles came through.`], [bad.length === 0, 'Every bottle filled within 3%', `${bad.length} bottles were wrong, for example ${bad.slice(0, 3).map(b => Math.round(b.fill) + ' g in a ' + (b.size === 1000 ? '1 L' : '500 ml')).join(', ')}.`], [s.spilled === 0, 'No drink spilled', 'The valve opened with no bottle under it.']]; } } }],
    capper: [{ id: 'b4a', num: 'WO-8401', title: 'No cap, no capping', from: 'Quality',
      brief: 'When the cap chute runs empty, the capper still runs its chuck on each bottle, waits, and sends the bottle on with no cap. Use CAP_OK: no chuck without a cap; the bottle waits and the amber light comes on. And only call a bottle capped when the chuck clutch says TORQUE_OK (or after a 2 s time limit, so a bad cap does not stop the line).',
      req: ['CHUCK needs CAP_OK.', 'CAPPED latches on TORQUE_OK, or T4:0/DN after 2 s.', 'Amber while waiting for caps.', 'No bottle leaves without a cap.'],
      learn: ['Never trust a timer to tell you a job is done when there is a sensor that can. The timer is only a back-stop so one bad bottle does not hold up the whole line.'],
      hints: ['Add XIC CAP_OK to the CHUCK rung.', 'Change the CAPPED rung: XIC TORQUE_OK, with a branch XIC T4:0/DN. Set T4:0 to 2000 ms.'],
      starter: program('capper', { noCapCheck: true }), answer: program('capper'),
      test: { kind: 'run', seconds: 50, script: startOnly.concat([{ t: 12, prop: { caps: 0 } }, { t: 26, prop: { caps: 500 } }]),
        checks: s => { const out = outB(s), un = out.filter(b => !b.capped).length; return [[out.length >= 8, `${out.length} bottles capped`, 'Too few bottles came through.'], [un === 0, 'No bottle left without a cap', `${un} bottles left with no cap.`]]; } } }],
    // (step 6 Part 6d) the machine maker's monoblock: its program came from a filler, and only stops the belt for the valve
    fillcap: [{ id: 'b8a', num: 'WO-8801', title: 'One belt, two heads', from: 'Line lead',
      brief: 'The monoblock fills and caps on one belt. Its program came from a plain filler: the belt only stops for a bottle under the fill valve, so bottles roll straight past the chuck and leave with no cap. Stop the belt for a bottle waiting under the chuck too, the same way as for the valve.',
      req: ['CONV stays off while PE_FILL is on and FULL is not, or while PE_CAP is on and CAPPED is not.', 'Every bottle filled within 3% and capped tight.'],
      learn: ['A monoblock puts two machines on one frame and one belt: one panel, one PLC and no conveyor between filling and capping. The price is that nothing buffers between the heads: every stop for one head stops the other.',
        'Two OR branches in a row (in series) make an AND of two ORs: (not waiting to fill OR full) AND (not waiting to cap OR capped).'],
      hints: ['Add XIO PE_CAP (I:0/4) to the belt rung after XIO PE_FILL.', 'Put a branch round it with XIC CAPPED (B3:0/2), the same as XIC FULL round XIO PE_FILL.'],
      starter: program('fillcap', { fillOnly: true }), answer: program('fillcap'),
      test: { kind: 'run', seconds: 50, script: startOnly,
        checks: s => { const out = outB(s), bad = out.filter(b => !fillOK(b)).length, un = out.filter(b => !b.capped || !b.capTight).length;
          return [[out.length >= 8, `${out.length} bottles came through`, `Only ${out.length} bottles came through.`], [bad === 0, 'Every bottle filled within 3%', `${bad} bottles were filled wrong.`], [un === 0, 'Every bottle capped tight', `${un} bottles left with no cap or a loose one.`]]; } } }],
    accum: [{ id: 'b9a', num: 'WO-8901', title: 'Keep the filler running while the labeler is down', from: 'Line lead',
      brief: 'The accumulation table is there so that a short stop after it does not stop the machines before it. Its program came from a plain conveyor: the belts stop when the next machine is not ready, so the table never takes a bottle and the filler stops with the labeler. Run the belts and the table whenever the machine runs, and tell the machine before to stop only once the table is full.',
      req: ['CONV and TABLE run while RUN, not only while DS_READY.', 'READY off once the table is full: PE_FULL on for 1 s (T4:0). READY back on after PE_FULL has been off for 3 s (T4:1).', 'No bottle falls over, every bottle comes out in order, and READY does not chatter.'],
      learn: ['A buffer between machines keeps the line running through short stops: while the next machine is stopped, the table takes what the machine before still makes, and gives it back once the next one runs again. Its size is time: bottles it holds over bottles a minute.',
        'The machines after a buffer must run faster than the ones before it, or the table never empties after a stop. That is why line builders set the speeds in a V: the filler slowest, the machines either side of it faster.',
        'An eye over moving bottles flickers at its mark. A TON on the eye and another on its inverse turn the flicker into one clean change each way (a debounce, with hysteresis).'],
      hints: ['Take XIC DS_READY out of the belt rung, and run TABLE off RUN.', 'TON T4:0 1000 ms on XIC PE_FULL, TON T4:1 3000 ms on XIO PE_FULL; OTL TBL_FULL (B3:0/1) on T4:0.DN, OTU it on T4:1.DN.', 'READY: XIC RUN, XIO TBL_FULL.'],
      starter: program('accum', { starter: true }), answer: program('accum'),
      test: { kind: 'run', seconds: 130, script: startOnly.concat([{ t: 10, prop: { dsHold: true } }, { t: 90, prop: { dsHold: false } }]),
        checks: s => { const out = outB(s), ord = out.every((b, i) => !i || b.id > out[i - 1].id);
          return [[s.tookHeld >= 15, `The table took ${s.tookHeld} bottles while the next machine was stopped`, s.tookHeld ? `The table took only ${s.tookHeld} bottles while the next machine was stopped for 80 s.` : 'The table took no bottles while the next machine was stopped: the belts stopped with DS_READY, so the machine before had to stop too.'],
            [s.tipped === 0, 'No bottle fell over', `${s.tipped} bottles fell over: the table was full and READY stayed on, so the machine before kept pushing.`],
            [s.rdyN <= 6, `READY changed ${s.rdyN} times`, `READY switched ${s.rdyN} times: it follows PE_FULL as the bottles flicker under it. Time it on and off.`],
            [out.length >= 30 && ord, `${out.length} bottles came out, in order`, out.length < 30 ? `Only ${out.length} bottles came out.` : 'The bottles came out in the wrong order.'],
            [s.tq.length <= 8, `The table emptied to ${s.tq.length} bottles once the next machine ran again`, `${s.tq.length} bottles are still on the table 40 s after the next machine started again.`]]; } } }],
    // (step 6 Part 6f) the checkweigher: the machine maker's program times the reject from the scale, and proves nothing
    checkw: [{ id: 'b10a', num: 'WO-9001', title: 'Track every reject, and prove it', from: 'Quality',
      brief: 'A retailer\'s audit found an underweight bottle in a case. It got past the checkweigher while the case packer had the line stopped: the program times the reject with a TON from the scale, so a bad bottle that is between the scale and the pusher when the belt stops goes straight through once it starts again. And if the pusher missed, nobody would know. Track each bad bottle to the pusher on the belt\'s encoder, and make the reject fail-safe, the way retailers\' codes ask.',
      req: ['BSL TRACK (B3:1), 16 bits, bit in BAD, on ENC_PULSE. Clear BAD once TRACK.0 has it. REJECT while TRACK.8 is on (the pusher is 8 pulses, 40 cm, on).',
        'REJ_WAIT (B3:0/5) latches as REJECT comes on (an ONS: one push, one confirmation) and unlatches on PE_CONFIRM. Not confirmed within 0.5 s (T4:1): latch REJ_FAULT (B3:0/4). START unlatches both.',
        'CONV only while RUN, DS_READY, no REJ_FAULT, BIN_FULL off, BIN_LOCKED on and AIR_OK on.',
        'No bad bottle gets past when the belt stops with one on its way, and a stuck pusher, a full or open bin, or low air stops the belt.'],
      learn: ['Track product on belt travel, not on time: when the belt stops, the encoder stops counting, but a timer keeps going. The labeler\'s pusher and the car parts plant\'s diverter do the same; here the bottles are not in pockets, so each bit is 5 cm of belt.',
        'A reject you can\'t prove might not have happened. Retailers\' codes for checkweighers and metal detectors ask for a confirmation sensor, a bin-full sensor, a locked bin with a door switch and an air pressure switch, and the line stops when any of them is wrong.',
        'The scale needs time to settle: a bottle still sliding onto the weigh belt weighs only part of what it should. The program waits 0.1 s after the eye, then weighs it once, with an ONS.'],
      hints: ['Delete the T4:1 and T4:2 timer rungs. Rung: XIC ENC_PULSE to BSL TRACK, Bit in BAD, Length 16. Rung: XIC TRACK.0, OTU BAD. Rung: XIC TRACK.8, OTE REJECT.',
        'Rungs: XIC REJECT, ONS P_ONS, OTL REJ_WAIT. XIC PE_CONFIRM, OTU REJ_WAIT. XIC REJ_WAIT, TON T4:1 500. XIC T4:1.DN, OTL REJ_FAULT. XIC START_PB, OTU REJ_FAULT, and XIC START_PB, OTU REJ_WAIT.',
        'Belt rung: RUN, DS_READY, XIO REJ_FAULT, XIO BIN_FULL, XIC BIN_LOCKED, XIC AIR_OK.'],
      starter: program('checkw', { starter: true }), answer: program('checkw'),
      test: { kind: 'run', runs: [
        { name: 'The next machine stops with a bad bottle on its way to the pusher', seconds: 50, script: startOnly, init: { holdOnBad: true },
          checks: s => { const past = Math.max(s.badOut, s.missed);
            return [[s.weighed >= 30, `${s.weighed} bottles weighed`, `Only ${s.weighed} bottles were weighed in 50 s.`],
              [s.holdT !== null, 'The belt stopped for 4 s with a bad bottle between the scale and the pusher', 'The belt never stopped with a bad bottle between the scale and the pusher.'],
              [past === 0, 'No bad bottle got past', `${past} bad bottle${past > 1 ? 's' : ''} got past the pusher${s.airPush ? ': the pusher fired at nothing while the belt was stopped' : ''}.`],
              [s.rejGood === 0, 'No good bottle rejected', `${s.rejGood} good bottles were pushed into the bin.`]]; } },
        { name: 'The pusher\'s valve sticks', seconds: 30, script: startOnly.concat([{ t: 12, fault: 'stuck' }]),
          watch: (s, t, O, log) => { if (s.missT !== null && log.stopT === undefined && !O[0]) log.stopT = t; if (t >= 29.9) log.endRun = !!O[0]; },
          checks: (s, log) => [[s.missT !== null, 'A bad bottle reached the stuck pusher', 'No bad bottle reached the pusher after it stuck.'],
            [log.stopT !== undefined && log.stopT - s.missT <= 0.8, `The belt stopped ${log.stopT !== undefined ? (log.stopT - s.missT).toFixed(1) : '?'} s after the missed reject`, 'The belt kept running after the pusher missed a bad bottle: nothing proved the push.'],
            [!log.endRun && s.missed <= 1, 'The belt stayed stopped, with only the one bad bottle past for someone to find', `${s.missed} bad bottles got past the stuck pusher.`]] },
        { name: 'The reject bin fills up, then gets emptied', seconds: 45, script: startOnly.concat([{ t: 28, prop: { doorT: 4 } }]), init: { binN: CW.BIN - 2 },
          watch: (s, t, O, log) => { if (s.binN >= CW.BIN && O[0]) log.ranFull = (log.ranFull || 0) + 1; if (!s.locked && O[0]) log.ranOpen = (log.ranOpen || 0) + 1; if (t > 33 && O[0]) log.ranAfter = true; },
          checks: (s, log) => [[s.overflow === 0 && (log.ranFull || 0) <= 2, 'The belt stopped once the bin was full', `The belt kept running with the bin full${s.overflow ? `: ${s.overflow} rejects ended up on the floor` : ''}.`],
            [(log.ranOpen || 0) <= 2, 'The belt stayed stopped while the bin door was open', 'The belt ran with the reject bin\'s door open.'],
            [!!log.ranAfter, 'The belt ran again once the bin was emptied and locked', 'The belt did not run again after the bin was emptied and locked.']] },
        { name: 'The air drops', seconds: 20, script: startOnly.concat([{ t: 8, prop: { dumped: true } }]),
          watch: (s, t, O, log) => { if (t > 8.3 && O[0]) log.ranLow = true; },
          checks: (s, log) => [[!log.ranLow, 'The belt stopped when the air dropped', 'The belt kept running with no air for the pusher.'],
            [s.badOut === 0 && s.missed === 0, 'No bad bottle got past', `${s.missed} bad bottles got past the pusher with no air.`]] }] } }],
    blabeler: [{ id: 'b5a', num: 'WO-8501', title: 'Reject the right bottle', from: 'Quality',
      brief: 'The camera checks fill level, cap and label. The reject pusher is 1 m further on, 4 timing-screw pockets later, so by the time a bad bottle reaches the pusher the camera is looking at a different bottle. Rejecting "when the camera says bad" pushes off good bottles and lets bad ones through. Track each bottle with a shift register.',
      req: ['BSL B3:1, length 8, source BAD (I:0/3), clocked by SCREW_PULSE.', 'REJECT when B3:1/4 is on, during the pulse.', 'No bad bottle gets past, no good bottle rejected.'],
      learn: ['A shift register is a row of bits that moves along with the product. Each clock pulse is one pocket of travel, so a bit put in at the camera reaches bit 4 exactly when its bottle reaches the pusher.', 'Clock it from the machine (the screw), not from the bottles: if there is a gap in the bottles, the pockets still move and the bits must too.'],
      hints: ['Rung: XIC SCREW_PULSE to BSL B3:1, Bit in BAD, Length 8.', 'Change the REJECT rung to XIC B3:1/4, XIC SCREW_PULSE.'],
      starter: program('blabeler', { direct: true }), answer: program('blabeler'),
      test: { kind: 'run', seconds: 50, script: startOnly,
        checks: s => { const out = outB(s), bad = out.filter(camBad).length; return [[out.length + s.rejBad + s.rejGood >= 30, `${out.length + s.rejBad + s.rejGood} bottles inspected`, 'Too few bottles came through.'], [bad === 0, 'No bad bottles got through', `${bad} bad bottles got past the pusher.`], [s.rejGood === 0, 'No good bottles rejected', `${s.rejGood} good bottles were pushed off.`]]; } } }],
    casepacker: [{ id: 'b6a', num: 'WO-8601', title: 'Six bottles in every case', from: 'Warehouse',
      brief: 'The packing robot is called on a timer, so cases get 4, 7 or 9 bottles depending on how fast bottles are coming. Count bottles through the gate, close the gate at 6, pick when the pick zone is full, and start counting again when the robot says PACKED.',
      req: ['CTU C5:0 preset 6 on PE_COUNT.', 'GATE on while C5:0/DN.', 'PACK latches on C5:0/DN and ZONE_FULL for 0.4 s; unlatch and RES C5:0 on PACKED.', 'Every case has exactly 6 bottles.'],
      learn: ['Counting fast product needs a clean signal: one bottle, one pulse. The gate makes the count and the batch the same thing, so the robot always finds the six it was promised.'],
      hints: ['Rung: PE_COUNT to CTU C5:0 preset 6. Rung: C5:0/DN to OTE GATE.', 'Rung: C5:0/DN, ZONE_FULL to TON T4:0 400. Rung: RUN, T4:0/DN, CASES_OK to OTL PACK.', 'Rungs: PACKED to OTU PACK, and PACKED to RES C5:0.'],
      starter: program('casepacker', { timed: true }), answer: program('casepacker'),
      test: { kind: 'run', seconds: 60, script: startOnly,
        checks: s => { const cs = (s.outItems || []).filter(b => b.kind === 'case'); const wrong = cs.filter(x => x.n !== B.CASE); return [[cs.length >= 4, `${cs.length} cases packed`, `Only ${cs.length} cases were packed.`], [wrong.length === 0, 'Every case has 6 bottles', `Cases had ${wrong.map(x => x.n).join(', ')} bottles.`]]; } } }],
    palletizer: PK.WO.palletizer.map(w => Object.assign({}, w, { id: 'b7a', num: 'WO-8701', brief: w.brief.replace('The robot stacks', 'Cases of drinks arrive from the case packer. The robot stacks') }))
  };
  // Benches: bottles close together like a real infeed
  WO.unscrambler[0].test.Sim = bench('unscrambler');
  WO.rinser[0].test.Sim = bench('rinser', 0.25);
  WO.filler[0].test.Sim = (() => { const S = bench('filler', 0.3), T = WO.filler[0].test; return class { constructor() { const s = new S(); T.before(s); return s; } }; })();
  WO.capper[0].test.Sim = bench('capper', 0.3);
  WO.fillcap[0].test.Sim = bench('fillcap', 0.3);
  WO.accum[0].test.Sim = PK.bench('accum', { line: LINE, gap: 1.0, ready: true });
  WO.checkw[0].test.Sim = PK.bench('checkw', { line: LINE, gap: 0.5 });
  WO.blabeler[0].test.Sim = bench('blabeler', 0.18);
  WO.casepacker[0].test.Sim = bench('casepacker', 0.2);

  // ---------- Breakdowns ----------
  const V = on => on ? '24 V DC' : '0 V DC';
  const FAULTS = [
    { id: 'b1-hopper', print: 'I:0/3', cell: 'b1', level: 1, title: 'Dirty hopper level sensor',
      call: 'The unscrambler has stopped feeding bottles, but the operator says the hopper is full.',
      hint: 'HOPPER_OK (I:0/3) is off with a full hopper. The level sensor is covered in sticky drink residue. Lock out, clean the sensor.',
      fix: { part: 'hoppereye', action: 'clean' }, inject(m) { m.sim.flt.hopperEye = true; }, repair(m) { m.sim.flt.hopperEye = false; } },
    { id: 'b4-chute', print: 'I:0/3', cell: 'b4', level: 1, title: 'Cap chute jammed',
      call: 'The capper has stopped with its amber light on. Bottles are backing up to the filler.',
      hint: 'CAP_OK (I:0/3) is off, so the program waits. The chute is full of caps, but one is stuck sideways and nothing comes down. Lock out, dump the air, clear the chute.',
      fix: { part: 'capchute', action: 'clear' }, inject(m) { m.sim.flt.chute = true; }, repair(m) { m.sim.flt.chute = false; } },
    { id: 'b7-paleye', print: 'I:0/4', cell: 'b7', level: 1, title: 'Pallet eye knocked out of line',
      call: 'The palletizer stopped picking. Cases of drinks are backing up into the case packer.',
      hint: 'There is an empty pallet in place, but PAL_PRESENT (I:0/4) is off. A forklift bumped the photo-eye bracket. Realign it.',
      fix: { part: 'paleye', action: 'realign' }, inject(m) { m.sim.flt.palEye = true; }, repair(m) { m.sim.flt.palEye = false; } },
    { id: 'b2-nozzle', print: 'O:0/1', cell: 'b2', level: 2, title: 'Blocked air knife',
      call: 'The quality lab found dust inside bottles from the last pallet. The rinser looks like it is running fine.',
      hint: 'RINSE (O:0/1) turns on for each bottle and the valve clicks, but hardly any air comes out of the knife. Its slot is blocked with label glue and dust. Lock out, dump the air, clean the nozzle.',
      fix: { part: 'nozzle', action: 'clean' }, inject(m) { m.sim.flt.nozzle = true; }, repair(m) { m.sim.flt.nozzle = false; } },
    { id: 'b5-pulse', print: 'I:0/4', cell: 'b5', level: 2, title: 'Timing screw prox out of position',
      call: 'Shipping found bottles with no label and missing caps in cases. The labeler has not rejected anything for a while.',
      hint: 'SCREW_PULSE (I:0/4) never comes on, so the shift register never moves and REJECT never fires. The prox has backed out of its bracket. Lock out, adjust it back to 2 mm from the screw.',
      fix: { part: 'pulsesw', action: 'adjust' }, inject(m) { m.sim.flt.pulse = true; }, repair(m) { m.sim.flt.pulse = false; } },
    { id: 'b5-splice', print: 'O:0/1', cell: 'b5', level: 2, title: 'Label roll badly spliced',
      call: 'The labeler is rejecting about two bottles in three. The reject bin is overflowing.',
      hint: 'The rejects are real: the labels go on crooked. The new label roll was joined to the old one with a bad splice and it is wandering on the rollers. Lock out and re-thread the label web.',
      fix: { part: 'labelhead', action: 'rethread' }, inject(m) { m.sim.flt.splice = true; }, repair(m) { m.sim.flt.splice = false; } },
    { id: 'b6-vac', print: 'O:0/1', cell: 'b6', level: 2, title: 'Gripper vacuum leak',
      call: 'The case packer is dropping bottles on the floor and sending short cases.',
      hint: 'The robot picks six bottles but only holds four. One of the vacuum cups on the gripper is split. Lock out, dump the air, replace the cup.',
      fix: { part: 'gripper', action: 'replace' }, inject(m) { m.sim.flt.vac = true; }, repair(m) { m.sim.flt.vac = false; } },
    { id: 'b4-clutch', print: 'I:0/4', cell: 'b4', level: 2, title: 'Worn capper clutch',
      call: 'The labeler camera is rejecting lots of bottles for loose caps, and the capper seems slow.',
      hint: 'TORQUE_OK (I:0/4) never comes on, so every bottle waits for the 2 s time limit and leaves with a loose cap. The chuck clutch is worn and slips before the cap is tight. Lock out, replace the clutch.',
      fix: { part: 'chuck', action: 'replace' }, inject(m) { m.sim.flt.clutch = true; }, repair(m) { m.sim.flt.clutch = false; } },
    { id: 'b3-drift', print: 'I:1.0', cell: 'b3', level: 3, title: 'Filler load cell out of calibration',
      call: 'Bottles are coming out of the filler a little low, and the labeler camera is rejecting some of them for fill level.',
      hint: 'With nothing on the scale, WEIGHT (I:1.0) reads 40 g instead of 0, so the filler stops 40 g early. Zero (calibrate) the load cell.',
      fix: { part: 'loadcell', action: 'calibrate' }, noLockout: true, inject(m) { m.sim.flt.drift = true; }, repair(m) { m.sim.flt.drift = false; } },
    P.lx.rangeFault({ id: 'b3-range', cell: 'b3', level: 2, title: 'Weight transmitter set to the wrong range', part: 'loadcell', range: [0, 1000, 'g'],
      call: 'The labeler camera is rejecting most bottles for low fill. The filler\'s weight transmitter was swapped for a new one this morning.',
      hint: 'The scale display reads the right weight, but WEIGHT (I:1.0) in the PLC says twice as much, so FILL stops at half the target. The drawing says 4-20 mA is 0 to 2000 g, but the new transmitter sends 20 mA at 1000 g. Set its 4-20 mA range to 0 to 2000 g, like the drawing.' }),
    { id: 'b3-drip', print: 'O:0/1', cell: 'b3', level: 3, title: 'Fill valve dripping after it closes',
      call: 'Bottles are overfilled and sticky on the outside. The camera is rejecting them for fill level.',
      hint: 'WEIGHT stops at the target when FILL turns off, then keeps rising by about 60 g. The valve seal is worn so it keeps dripping. Lock out, dump the air, replace the valve seal.',
      fix: { part: 'valve', action: 'replace' }, inject(m) { m.sim.flt.drip = true; }, repair(m) { m.sim.flt.drip = false; } },
    { id: 'b1-dswire', print: 'I:0/7', cell: 'b1', level: 3, title: 'Broken handshake wire',
      call: 'The unscrambler will not run. The rinser is running and ready, but the unscrambler sits there with its amber light on.',
      hint: 'The rinser turns its READY output (Local:2:O.Pt04.Data) on, but at the unscrambler DS_READY (I:0/7) is 0 V. The handshake wire has come out of its terminal. Measure both ends, lock out, reconnect it.',
      fix: { part: 'panel', action: 'rewire' }, inject(m) { m.sim.flt.dsWire = true; }, repair(m) { m.sim.flt.dsWire = false; }, fixed(m) { return !m.sim.flt.dsWire; } }
  ];
  // (Step 6 Part 7a) breakdowns on the machines of your factory: the hand-written ones of the bottling plant, moved
  // from its cells (b1..b7, BOTTLE.TYPES order) onto your machine of that type (the monoblock takes the filler's and the
  // capper's), and the table's and the checkweigher's own. A handshake wire only breaks where the handshake is a wire.
  const FAULTS_X = {
    accum: [{ id: 'fulleye', print: 'I:0/2', level: 1, title: 'Table full eye knocked off its mark',
      call: 'The machine before the accumulation table keeps stopping and waiting, but the table is nearly empty.',
      hint: 'PE_FULL (I:0/2) is on with only a few bottles on the table, so READY goes off and the machine before waits. Someone knocked the eye\'s bracket: it now looks at the side guide. Lock out, re-aim it at its mark across the table.',
      fix: { part: 'fulleye', action: 'adjust' }, inject(m) { m.sim.flt.fullAim = true; }, repair(m) { m.sim.flt.fullAim = false; } }],
    checkw: [{ id: 'stuck', print: 'O:0/1', level: 2, title: 'Checkweigher pusher valve stuck',
      call: 'QA found a short-filled bottle in a case. The checkweigher stopped with its red light on.',
      hint: 'REJECT (O:0/1) comes on for a bad bottle but the cylinder does not move, so PE_CONFIRM never sees a bottle drop and REJ_FAULT stops the belt. The bad bottle went past: find it. The pusher\'s valve spool is stuck. Lock out, dump the air, replace the valve.',
      fix: { part: 'pusher', action: 'replace' }, inject(m) { m.sim.flt.stuck = true; m.sim.shortNext = 2; }, repair(m) { m.sim.flt.stuck = false; } },
    { id: 'confeye', print: 'I:0/5', level: 2, title: 'Confirmation eye splashed',
      call: 'The checkweigher stopped with its red light on just after it pushed a short-filled bottle out. The bottle is in the bin.',
      hint: 'The push works and the bottle lands in the bin, but PE_CONFIRM (I:0/5) never comes on, so the program can\'t prove the reject and stops the belt. The eye in the chute is splashed with drink. Lock out, clean it.',
      fix: { part: 'pusher', action: 'clean' }, inject(m) { m.sim.flt.confEye = true; m.sim.shortNext = 2; }, repair(m) { m.sim.flt.confEye = false; } },
    { id: 'tare', print: 'I:1.0', level: 3, title: 'Checkweigher scale off zero',
      call: 'The checkweigher is rejecting lots of bottles as overweight. QA weighed some from the reject bin and they are fine.',
      hint: 'With nothing on the weigh belt, WEIGHT (I:1.0) reads 30 g instead of 0, so good bottles weigh in over the limit. Dried drink on the weigh belt. Zero (calibrate) the scale.',
      fix: { part: 'scale', action: 'calibrate' }, noLockout: true, inject(m) { m.sim.flt.tare = true; }, repair(m) { m.sim.flt.tare = false; } }]
  };
  function factoryFaults(machines) {
    const out = [];
    for (const m of machines || []) {
      if (m.kind !== 'station' || !m.sim) continue;
      const t = m.st, from = t === 'fillcap' ? ['filler', 'capper'] : [t], parts = PARTS_BY_TYPE[t] || {};
      const own = FAULTS.filter(f => from.includes(TYPES[Number(f.cell.slice(1)) - 1])).concat(FAULTS_X[t] || []);
      for (const f of own) {
        if (f.fix && f.fix.part && !parts[f.fix.part]) continue;
        if (f.id === 'b1-dswire' && (m.sim.dsNet || m.sim.dsLink && m.hsIn && m.hsIn.via === 'net')) continue;
        out.push(Object.assign({}, f, { id: m.id + '-' + f.id.replace(/^b\d-/, ''), cell: m.id, from: f.id }));
      }
    }
    return out;
  }
  const panelPart = names => ({ name: 'Control panel wiring', actions: [['rewire', 'Reconnect a loose wire']],
    look: s => s.flt.dsWire ? 'The DS_READY wire from the next machine (terminal I:0/7) has pulled out of its terminal.' : 'All the terminal screws are tight.',
    meter: (s, m) => { const i = s.inputs(); return names.map(([n, k]) => ['PLC terminal I:0/' + k + ' ' + n, P.wiring && m ? P.wiring.volts(m, 'I:0/' + k) : V(i[k])]).concat(s.type !== 'palletizer' ? [['Handshake wire at the next machine\'s READY terminal', V(s.next() ? s.next().readyOut : !s.dsHold)]] : []); } });
  const PARTS_BY_TYPE = {
    unscrambler: { hoppereye: { name: 'Hopper level sensor', actions: [['clean', 'Clean the sensor'], ['replace', 'Replace the sensor']],
        look: s => s.flt.hopperEye ? 'The sensor face is coated in dried, sticky drink. It cannot see the bottles behind it.' : `The sensor face is clean. About ${s.hopper} bottles in the hopper.`,
        meter: s => [['Sensor output', V(s.hopper > 0 && !s.flt.hopperEye)]] },
      panel: panelPart([['START', 0], ['STOP', 1], ['PE_BACKUP', 2], ['HOPPER_OK', 3], ['DS_READY', 7]]) },
    rinser: { nozzle: { name: 'Air knife', actions: [['clean', 'Clean the nozzle slot'], ['replace', 'Replace the valve']],
        look: s => s.flt.nozzle ? 'The air slot is caked with label glue and dust. When the valve opens you hear it click, but only a weak puff comes out.' : 'The slot is clean; you feel a strong blast when a bottle passes.',
        meter: s => [['Valve coil', V(s.out[1])], ['Air at the knife', s.out[1] && !s.flt.nozzle ? '4.5 bar' : s.out[1] ? '0.3 bar' : '0 bar']] },
      panel: panelPart([['START', 0], ['STOP', 1], ['PE_RINSE', 2], ['AIR_OK', 3], ['DS_READY', 7]]) },
    filler: { loadcell: { name: 'Fill station load cell and weight transmitter', actions: [['calibrate', 'Zero and calibrate'], ['rerange', 'Set its 4-20 mA range'], ['replace', 'Replace the load cell']],
        look: s => (s.flt.drift ? 'With no bottle on it, the scale display reads 40 g.' : 'With no bottle on it, the scale display reads 0 g.') + ' ' + P.lx.rangeLook(s, 0),
        meter: (s, m) => { const r = P.lx.fieldRange(s, 0), w = 500 + (s.flt.drift ? 40 : 0);
          return P.lx.txRows(s, m, 0, 'Scale display').concat([['Scale display with a 500 g test weight', w + ' g'], ['Loop current with the 500 g test weight', P.lx.toMA(w, r[0], r[1]).toFixed(2) + ' mA']]); } },
      valve: { name: 'Fill valve', actions: [['replace', 'Replace the valve seal'], ['clean', 'Clean the valve']],
        look: s => s.flt.drip ? 'Drink keeps dripping from the valve tip for a second after it closes. The seal is worn.' : 'The valve snaps shut with no drips.',
        meter: s => [['Valve coil', V(s.out[1])]] },
      panel: panelPart([['START', 0], ['STOP', 1], ['PE_FILL', 2], ['SIZE_1L', 3], ['DS_READY', 7]]) },
    capper: { capchute: { name: 'Cap chute', actions: [['clear', 'Clear the chute']],
        look: s => s.flt.chute ? 'One cap is stuck sideways at the bottom of the chute. The rest are queued behind it.' : `Caps slide down freely. About ${s.caps} left.`,
        meter: s => [['Chute sensor CAP_OK', V(s.caps > 0 && !s.flt.chute)]] },
      chuck: { name: 'Capping chuck and clutch', actions: [['replace', 'Replace the clutch'], ['adjust', 'Adjust the torque']],
        look: s => s.flt.clutch ? 'The clutch plates are glazed and worn. It slips before the cap is tight; you can turn caps by hand afterwards.' : 'The clutch grips and the caps are tight.',
        meter: s => [['TORQUE_OK switch', V(s.inputs()[4])], ['Cap torque (test bottle)', s.flt.clutch ? '0.6 N·m (spec 1.8)' : '1.8 N·m']] },
      panel: panelPart([['START', 0], ['STOP', 1], ['PE_CAP', 2], ['CAP_OK', 3], ['TORQUE_OK', 4], ['DS_READY', 7]]) },
    blabeler: { pulsesw: { name: 'Timing screw prox', actions: [['adjust', 'Adjust the prox'], ['replace', 'Replace the prox']],
        look: s => s.flt.pulse ? 'The prox has backed out of its bracket. It sits 12 mm from the screw flight, too far to see it.' : 'The prox is 2 mm from the screw and its LED blinks with every pocket.',
        meter: s => [['SCREW_PULSE output', V(s.inputs()[4])], ['LED', s.flt.pulse ? 'Never lights' : 'Blinking']] },
      labelhead: { name: 'Label head and web', actions: [['rethread', 'Re-thread the label web'], ['replace', 'Replace the label roll']],
        look: s => s.flt.splice ? 'The label web is wandering side to side on the rollers. The splice tape on the new roll is crooked.' : `The web runs straight. About ${s.labels} labels left.`,
        meter: s => [['Labels left', String(s.labels)]] },
      panel: panelPart([['START', 0], ['STOP', 1], ['PE_CAM', 2], ['BAD', 3], ['SCREW_PULSE', 4], ['DS_READY', 7]]) },
    casepacker: { gripper: { name: 'Robot gripper', actions: [['replace', 'Replace the vacuum cup'], ['clean', 'Clean the cups']],
        look: s => s.flt.vac ? 'Two of the six vacuum cups are split. Air hisses through them.' : 'All six cups are soft and sealed.',
        meter: s => [['Vacuum gauge', s.flt.vac ? '-0.2 bar (weak)' : '-0.7 bar']] },
      panel: panelPart([['START', 0], ['STOP', 1], ['PE_COUNT', 2], ['PACKED', 3], ['CASES_OK', 4], ['ZONE_FULL', 5], ['DS_READY', 7]]) },
    palletizer: PK.PARTS.k7
  };
  PARTS_BY_TYPE.fillcap = Object.assign({}, PARTS_BY_TYPE.filler, PARTS_BY_TYPE.capper);
  PARTS_BY_TYPE.accum = { fulleye: { name: 'Table full eye', actions: [['clean', 'Clean the lens'], ['adjust', 'Re-aim the eye']],
      look: s => (s.flt.fullAim ? 'The eye\'s bracket is bent: it points at the side guide, not across the table. ' : '') + `The eye looks across the table at its full mark. About ${s.tq.length} bottles on the table; its LED ${s.inputs()[2] ? 'is on' : 'is off'}.`,
      meter: s => [['PE_FULL output', V(s.inputs()[2])], ['PE_LOW output', V(s.inputs()[3])]] },
    panel: panelPart([['START', 0], ['STOP', 1], ['PE_FULL', 2], ['PE_LOW', 3], ['DS_READY', 7]]) };
  PARTS_BY_TYPE.checkw = { scale: { name: 'Weigh belt load cell and weight transmitter', actions: [['calibrate', 'Zero and calibrate'], ['rerange', 'Set its 4-20 mA range'], ['replace', 'Replace the load cell']],
      look: s => (s.flt.tare ? 'With nothing on the weigh belt, the scale display reads 30 g: drink has dried on the belt.' : 'With nothing on the weigh belt, the scale display reads 0 g.') + ' ' + P.lx.rangeLook(s, 0),
      meter: (s, m) => P.lx.txRows(s, m, 0, 'Scale display') },
    pusher: { name: 'Reject pusher and the locked bin', actions: [['replace', 'Replace the pusher\'s valve'], ['clean', 'Clean the confirmation eye']],
      look: s => (s.flt.stuck || s.faults.stuck || s.stuck ? 'The pusher\'s valve spool is stuck: the cylinder does not move when REJECT comes on.' : 'The cylinder snaps out and back when REJECT comes on.') + ` The reject bin holds ${s.binN} of ${CW.BIN} bottles; its door is ${s.locked ? 'locked' : 'open'}.` + (s.flt.confEye ? ' The confirmation eye in the chute is splashed with drink: its LED stays off when a bottle drops past it.' : ''),
      meter: s => { const i = s.inputs(); return [['REJECT valve coil', V(s.out[1])], ['PE_CONFIRM', V(i[5])], ['BIN_FULL', V(i[6])], ['BIN_LOCKED', V(i[8])], ['AIR_OK', V(i[9])]]; } },
    panel: panelPart([['START', 0], ['STOP', 1], ['PE_WEIGH', 2], ['SIZE_1L', 3], ['ENC_PULSE', 4], ['PE_CONFIRM', 5], ['BIN_FULL', 6], ['DS_READY', 7]]) };
  const PARTS = {}; TYPES.forEach((t, i) => { PARTS['b' + (i + 1)] = PARTS_BY_TYPE[t]; });
  if (root.PLCF && root.PLCF.faults) Object.assign(root.PLCF.faults.PARTS, PARTS);

  // ---------- The plant ----------
  const LOADS = t => [{ k: 'K1', ol: 'OL1', load: 'M1', what: NAMES[t].toUpperCase() + ' CONVEYOR', rating: '0.25 kW  FLA 0.8 A', out: 'O:0/0' }]
    .concat(t === 'palletizer' ? [{ k: 'K2', ol: 'OL2', load: 'M2', what: 'PALLET CONVEYOR', rating: '0.55 kW', out: 'O:0/2' }] : [])
    .concat(t === 'accum' ? [{ k: 'K2', ol: 'OL2', load: 'M2', what: 'TABLE DRIVE', rating: '0.37 kW', out: 'O:0/1' }] : []);
  const PLAN = PK.PLAN;
  // The plant's line. Your own factory (step 6) builds the same machines on its own floor plan: o.plan (place, ext, turns,
  // like PLAN), o.prefix for the ids (f1..f7), o.size (500 or 1000 mL) and o.lineName for the signs.
  function machines(o) {
    o = o || {};
    const plan = o.plan || PLAN;
    const T = o.types || TYPES; // (step 6 Part 6d) your factory's machines, in line order
    const line = new PK.Line(T, Object.assign({ ext: plan.ext }, LINE, o.plan ? { plan } : {}));
    line.size = o.size || 1000;
    const M = T.map((t, i) => ({ id: (o.prefix || 'b') + NUM[t], kind: 'station', st: t, mod: 'bottling', lineName: o.lineName || null, name: `${i + 1}: ${NAMES[t]}`, short: NAMES[t], origin: [plan.place[i][0], plan.place[i][1]], rot: plan.place[i][2], turn: plan.turns[i] || null, link: plan.turns[i] ? 0 : (plan.ext[i] || 0),
      io: ioFor(t), wos: WO[t], init: [], good: program(t), loads: LOADS(t), sim: line.stations[i], Sim: WO[t][0].test.Sim, line, air: t !== 'palletizer' && t !== 'accum' }));
    if (o.size) changeover(line, o.size); // the filler's recipe matches the bottles on the line
    return M;
  }
  // Changeover: the line runs one bottle size at a time (set on the central HMI)
  function changeover(line, size) { line.size = size; for (const s of line.stations) if (fills(s.type) || s.type === 'checkw') s.sizeSel = size; } // (Part 6f) and the checkweigher's limits
  const counters = PK.counters, runningOK = PK.runningOK;
  // HUD / HMI readout rows for each machine
  function readout(m) {
    const s = m.sim, L = m.line, rows = [];
    if (m.st === 'unscrambler') rows.push(['Bottles in hopper', s.hopper, s.hopper < 60 ? 'warm' : ''], ['Bottle size', (L.size === 1000 ? '1 L' : '500 ml')], ['Spilled', s.spills, s.spills ? 'bad' : '']);
    if (m.st === 'rinser') rows.push(['Air knife', s.out[1] ? 'Blowing' : 'Off'], ['Air used', s.runT ? Math.round(s.airT / s.runT * 100) + '% of run time' : '-']);
    if (m.st === 'filler' && nOf(s) > 1) { const n = nOf(s), w = s.analog(), open = []; for (let k = 1; k <= n; k++) if (s.out[headOut(k)]) open.push(k);
      rows.push(['Recipe', s.sizeSel === 1000 ? '1 litre' : '500 ml'], ['Scales', w.map(g => g + ' g').join(', ')], ['Fill valves', open.length ? 'Open: ' + open.join(', ') : 'All closed'], ['Exit pin', s.out[3] ? 'Up' : 'Down']);
      if (L.opts && L.opts.plan) rows.push(['Product', L.product ? L.product.summary() : 'Temporary tote and hose', L.product ? '' : 'warm']); }
    else if (m.st === 'filler') { const w = s.analog()[0]; rows.push(['Recipe', s.sizeSel === 1000 ? '1 litre' : '500 ml'], ['Scale', w + ' g'], ['Fill valve', s.out[1] ? 'Open' : 'Closed']);
      if (L.opts && L.opts.plan) rows.push(['Product', L.product ? L.product.summary() : 'Temporary tote and hose', L.product ? '' : 'warm']); }
    if (m.st === 'fillcap') { const w = s.analog()[0]; rows.push(['Recipe', s.sizeSel === 1000 ? '1 litre' : '500 ml'], ['Scale', w + ' g'], ['Fill valve', s.out[1] ? 'Open' : 'Closed'], ['Caps left', s.caps, s.caps < 60 ? 'warm' : ''], ['Chuck', s.out[2] ? 'Running' : 'Off']);
      if (L.opts && L.opts.plan) rows.push(['Product', L.product ? L.product.summary() : 'Temporary tote and hose', L.product ? '' : 'warm']); }
    if (m.st === 'capper' && nOf(s) > 1) rows.push(['Caps left', s.caps, s.caps < 60 ? 'warm' : ''], ['Chucks', [1, 2].map(k => s.out[headOut(k)] ? 'running' : 'off').join(', ')], ['Exit pin', s.out[3] ? 'Up' : 'Down']);
    else if (m.st === 'capper') rows.push(['Caps left', s.caps, s.caps < 60 ? 'warm' : ''], ['Chuck', s.out[1] ? 'Running' : 'Off']);
    if (m.st === 'blabeler') rows.push(['Labels left', s.labels, s.labels < 80 ? 'warm' : ''], ['Rejected (bad / good)', s.rejBad + ' / ' + s.rejGood, s.rejGood ? 'bad' : ''], ['Register', m.plc && m.plc.R ? m.plc.R.slice(0, 8).map(b => b ? '1' : '0').join('') : '-']);
    if (m.st === 'casepacker') rows.push(['Cases left', s.cases, s.cases < 10 ? 'warm' : ''], ['Bottles counted', m.plc ? m.plc.C[0].acc : 0]);
    if (m.st === 'accum') { const C = DEFS.accum.cap(s), n = s.tq.length;
      rows.push(['On the table', `${n} of ${C} bottles`, n >= C ? 'bad' : n >= 0.85 * C ? 'warm' : ''], ['Table drive', s.out[1] ? 'Running' : 'Off'], ['Fallen over', s.tipped, s.tipped ? 'bad' : '']); }
    if (m.st === 'checkw') { const srt = DEFS.checkw.sorter(s), hi = Math.max(s.binN, s.binN2);
      rows.push(['Recipe', s.sizeSel === 1000 ? '1 litre' : '500 ml'], ['Scale', s.analog()[0] + ' g'], ['Weighed', s.weighed],
        [srt ? 'Reject bin / rework bin' : 'Reject bin', (srt ? `${s.binN} / ${s.binN2}` : `${s.binN}`) + ` of ${CW.BIN}`, hi >= CW.BIN ? 'bad' : hi >= CW.BIN - 5 ? 'warm' : ''],
        ['Bin door', s.locked ? 'Locked' : 'Open', s.locked ? '' : 'warm'], ['Bad bottles past', s.badOut, s.badOut ? 'bad' : ''],
        ['Register', m.plc && m.plc.R ? m.plc.R.map(b => (b ? '1' : '0')).join('') : '-']); }
    return rows;
  }

  const api = { BOTTLE: { B, TYPES, KINDS, NUM, EXTRAS, AFTER, TBL, FC, CW, wClass, grams, FAULTS_X, factoryFaults, fills, caps, PARTS_BY_TYPE, NAMES, IO, ioFor, INLINE, headOut, torqueIn, inlineProgram, LOADS, DEFS, program, WO, FAULTS, PARTS, machines, changeover, counters, runningOK, readout, fillOK, camBad, goodBottle, PLAN, lineToWorld: PK.lineToWorld } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PLCF = Object.assign(root.PLCF || {}, api);
  if (root.PLCF && root.PLCF.PLANTS) { const p = root.PLCF.PLANTS.find(x => x.id === 'bottling'); if (p) p.built = true; }
})(typeof window !== 'undefined' ? window : globalThis);
