/* PLC Factory - Level 1: the packaging plant. Seven machines on one linked line, each with its own PLC.
 * Cases flow from the case erector to the palletizer. Each machine tells the one before it that it is
 * READY (its infeed belt runs); the one before reads that as DS_READY (downstream ready).
 * DOM-free: runs in Node for tests. Line coordinates: x along the line, section k spans [5k, 5k+5].
 */
(function (root) {
  'use strict';
  const P = root.PLCF || Object.assign({}, require('./plc.js'));
  const K = { SEC: 5, L: 0.5, V: 0.4, GAP: 0.5, OVER: 0.15, AMB: 20, HEAT: 12, LOSS: 0.05, PRODUCTS: 6, PER_PALLET: 8, IDEAL_S: 7 };
  // Other plants add their own machine types here (see bottling.js): { init, inputs, analog, step, hold, first }
  const DEFS = {};
  const TYPES = ['erector', 'loader', 'weigher', 'sealer', 'labeler', 'wrapper', 'palletizer'];
  const NAMES = { erector: 'Case erector', loader: 'Product loader', weigher: 'Checkweigher', sealer: 'Case sealer', labeler: 'Case labeler', wrapper: 'Shrink-wrapper', palletizer: 'Palletizer' };

  // ---------- I/O maps ----------
  const base = {
    'I:0/0': { tag: 'START_PB', desc: 'Start pushbutton, green, wired NO' },
    'I:0/1': { tag: 'STOP_PB', desc: 'Stop pushbutton, red, wired NC (ON when not pressed)' },
    'I:0/5': { tag: 'JAM_OK', desc: 'Jam detect photo-eye, NC (ON when there is no jam)' },
    'I:0/7': { tag: 'DS_READY', desc: 'Handshake relay from the next machine, ON when it is ready for a case' },
    'I:0/15': { tag: 'SAFETY_OK', desc: 'Safety relay SR1 auxiliary output Y32, ON when the safety circuit is made (E-stop out, reset done)' },
    'O:0/0': { tag: 'CONV', desc: 'Conveyor motor contactor K1' },
    'O:0/4': { tag: 'READY', desc: 'Handshake relay to the machine before, ON when this machine takes cases' },
    'O:0/5': { tag: 'LT_GREEN', desc: 'Stack light green, running' },
    'O:0/6': { tag: 'LT_AMBER', desc: 'Stack light amber, waiting' },
    'O:0/7': { tag: 'LT_RED', desc: 'Stack light red, fault' },
    'B3:0/0': { tag: 'RUN', desc: 'Machine in run mode' }
  };
  const IO = {
    erector: { 'I:0/2': { tag: 'CASE_EXIT', desc: 'Photo-eye at the outfeed, ON when a case blocks it' }, 'I:0/3': { tag: 'ARM_OUT', desc: 'Prox switch, forming arm fully out' }, 'I:0/4': { tag: 'BLANKS_OK', desc: 'Magazine level switch, ON while there are blanks' }, 'O:0/1': { tag: 'ERECT', desc: 'Forming arm valve solenoid' } },
    loader: { 'I:0/2': { tag: 'PE_LOAD', desc: 'Photo-eye under the loader, ON when a case blocks it' }, 'I:0/3': { tag: 'PROD_OK', desc: 'Product supply level switch, ON while there is product' }, 'O:0/1': { tag: 'LOAD', desc: 'Loader gate valve solenoid, drops one product per stroke' }, 'B3:0/1': { tag: 'FULL', desc: 'Case is full' } },
    weigher: { 'I:0/2': { tag: 'PE_SCALE', desc: 'Photo-eye on the scale, ON when a case blocks it' }, 'I:0/3': { tag: 'PE_REJ', desc: 'Photo-eye at the reject pusher, ON when a case blocks it' }, 'I:1.0': { tag: 'WEIGHT', desc: 'Scale load cell, grams (analog input)' }, 'O:0/1': { tag: 'REJECT', desc: 'Reject pusher valve solenoid' }, 'B3:0/1': { tag: 'UNDER', desc: 'Case on the scale is underweight' }, 'B3:0/2': { tag: 'PUSHED', desc: 'Reject done' } },
    sealer: { 'I:0/2': { tag: 'PE_IN', desc: 'Photo-eye at the infeed, ON when a case blocks it' }, 'I:0/3': { tag: 'TAPE_OK', desc: 'Tape roll sensor, ON while there is tape' }, 'I:0/4': { tag: 'TAPE_LOW', desc: 'Tape roll low sensor, ON when the roll is nearly empty' }, 'O:0/1': { tag: 'FOLD', desc: 'Flap folder valve solenoid' } },
    labeler: { 'I:0/2': { tag: 'PE_LBL', desc: 'Photo-eye before the applicator, ON when a case blocks it' }, 'I:0/3': { tag: 'LABELS_OK', desc: 'Label roll sensor, ON while there are labels' }, 'O:0/1': { tag: 'APPLY', desc: 'Label pad valve solenoid' }, 'B3:0/1': { tag: 'PENDING', desc: 'A case is on its way to the applicator' } },
    wrapper: { 'I:0/2': { tag: 'PE_SEAL', desc: 'Photo-eye under the seal bar, ON when a case blocks it' }, 'I:0/3': { tag: 'BAR_UP', desc: 'Prox switch, seal bar fully up' }, 'I:1.0': { tag: 'TUNNEL_TEMP', desc: 'Tunnel temperature transmitter, °C (analog input)' }, 'O:0/1': { tag: 'SEAL_BAR', desc: 'Seal bar valve solenoid, lowers the hot bar' }, 'O:0/2': { tag: 'HEATER', desc: 'Tunnel heater contactor K2' }, 'B3:0/1': { tag: 'SEALING', desc: 'Seal bar cycle running' }, 'B3:0/2': { tag: 'SEALED', desc: 'This case is done' } },
    palletizer: { 'I:0/2': { tag: 'PE_PICK', desc: 'Photo-eye at the pick point, ON when a case blocks it' }, 'I:0/3': { tag: 'PLACED', desc: 'Robot signal, ON for a moment when a case is placed' }, 'I:0/4': { tag: 'PAL_PRESENT', desc: 'Photo-eye, ON when an empty or part pallet is in place' }, 'O:0/1': { tag: 'PICK', desc: 'Robot pick request (to the robot)' }, 'O:0/2': { tag: 'PAL_CONV', desc: 'Pallet conveyor motor contactor K2' } }
  };
  function ioFor(type) {
    const io = Object.assign({}, base, IO[type]);
    if (type === 'erector') delete io['O:0/4'];
    if (type === 'palletizer') delete io['I:0/7'];
    if (!['erector', 'sealer', 'wrapper', 'palletizer'].includes(type)) delete io['I:0/5'];
    return io;
  }

  // ---------- The line ----------
  class Line {
    constructor(types, opts) {
      this.opts = opts || {};
      this.items = []; this.nextId = 1; this.t = 0;
      // opts.ext: extra belt (a turn conveyor) on the end of some machines, driven by that machine's motor
      const ext = this.opts.ext || {}; let x = this.opts.x0 || 0;
      this.stations = types.map((ty, i) => { const st = new Station(this, ty, i, x, K.SEC + (ext[i] || 0)); x = st.x1; return st; });
      this.stats = { made: 0, onPallet: 0, good: 0, bad: 0, rejected: 0, falseRej: 0, pallets: 0, crushed: 0, dropped: 0, start: null };
    }
    get x1() { return this.stations[this.stations.length - 1].x1; }
    sectionAt(x) { return this.stations.find(s => x >= s.x0 && x < s.x1) || null; }
    newItem(x, props) { const it = Object.assign({ id: this.nextId++, x, z: 0, y: 0, L: K.L, state: 'belt', products: 0, folded: false, sealed: false, labeled: false, wrap: null, crushed: false, t: 0, shade: Math.random() }, props || {}); this.items.push(it); this.stats.made++; return it; }
    // Feed from outside (tests of a single machine)
    feed(dt) {
      const f = this.opts.feed; if (!f) return;
      const s0 = this.stations[0]; if (!s0.v) return;
      if (f.ready && !s0.readyOut) return; // (step 6 Part 6e) a feed that stands for the machine before: it stops while READY is off
      f.acc = (f.acc || 0) + s0.v * dt;
      const clear = !this.items.some(b => b.state === 'belt' && b.x - b.L / 2 < s0.x0 + K.L + 0.05);
      if (f.acc >= f.gap && clear && (f.count === undefined || (f.fed || 0) < f.count)) { f.acc = 0; f.fed = (f.fed || 0) + 1; const pr = f.item ? f.item(f.fed) : {}; this.newItem(s0.x0 + (pr.L || K.L) / 2, pr); }
    }
    move(dt) {
      this.t += dt;
      if (this.air) this.air.step(dt, this); // your compressed air (step 6 Part 3b): the receiver and each machine's pressure
      if (this.sump) this.sump.step(dt, this); // your floor sump (step 6 Part 3c): the water from the trench, the floats, the pumps
      this.feed(dt);
      const belt = this.items.filter(b => b.state === 'belt').sort((a, b) => b.x - a.x);
      let ahead = null;
      for (const b of belt) {
        const s = this.sectionAt(b.x); let v = s ? s.v : 0;
        if (s && s.hold(b)) v = 0;
        let nx = b.x + v * dt;
        // zero-pressure accumulation: queued cases keep one case length apart, so each eye sees the gap
        const gap = s && s.gap !== undefined ? s.gap : this.opts.gap !== undefined ? this.opts.gap : K.GAP;
        if (ahead) nx = Math.min(nx, ahead.x - ahead.L / 2 - gap - b.L / 2);
        // a case can only ride a little way onto a stopped belt
        const nxt = s && this.stations[s.idx + 1];
        if (nxt && !nxt.v) nx = Math.min(nx, nxt.x0 + K.OVER - b.L / 2);
        if (!nxt && s) nx = Math.min(nx, s.x1 - 0.05 - b.L / 2); // end stop
        if (nx < b.x) nx = b.x;
        b.x = nx; ahead = b;
        if (!s || b.x - b.L / 2 > this.x1) { b.state = 'gone'; }
      }
      for (const b of this.items) if (b.state === 'rej' || b.state === 'drop') { b.t += dt; b.z = -Math.min(1.0, b.t * 2.4); b.y = -Math.min(0.55, Math.max(0, b.t - 0.3) ** 2 * 5); }
      this.items = this.items.filter(b => b.state === 'belt' || b.state === 'jam' || ((b.state === 'rej' || b.state === 'drop') && b.t < 1.2));
      if (this.opts.sinkAll && belt.length) { /* tests: the end takes everything */ }
    }
    goodCase(b) { if (this.opts.goodCase) return this.opts.goodCase(b); return b.products === K.PRODUCTS && b.sealed && b.labeled && b.wrap === 'good' && !b.crushed; }
    oee() {
      const st = this.stats, run = st.start === null ? 0 : this.t - st.start;
      const ideal = run / (this.opts.ideal || K.IDEAL_S);
      return { run, good: st.good, ideal, oee: ideal > 1 ? Math.min(1, st.good / ideal) : 0 };
    }
  }

  // ---------- One machine on the line ----------
  class Station {
    constructor(line, type, idx, x0, len) {
      this.line = line; this.type = type; this.idx = idx; this.x0 = x0; this.x1 = x0 + (len || K.SEC);
      this.v = 0; this.beltPos = 0; this.out = new Array(16).fill(false); this.lights = [false, false, false];
      this.startHeld = false; this.stopHeld = false; this.resetHeld = false; this.dumped = false;
      this.events = []; this._ev = {}; this.faults = {}; this.flt = {};
      this.jam = false; this.readyOut = false; this.dsHold = false; this.ao = [0, 0, 0, 0, 0, 0, 0, 0];
      this.arm = 0; this.armPrev = 0; this.parts = []; this.lastDrop = -9; this.dropPrev = false;
      this.blanks = 120; this.tape = 100; this.labels = 300; this.supply = true;
      this.temp = K.AMB; this.maxTemp = K.AMB; this.bar = 0; this.pad = 0; this.pusher = 0;
      this.pallet = { cases: 0, state: 'in', t: 0, good: 0 }; this.placedT = 0; this.pickT = 0;
      this.idle = 0; this.counts = { done: 0 };
      this.def = DEFS[type] || null; if (this.def && this.def.init) this.def.init(this);
    }
    get loc() { return this.x0; }
    lx(x) { return this.x0 + x; }
    once(key, cond, msg) { if (cond && !this._ev[key]) { this._ev[key] = true; this.events.push(msg); } if (!cond) this._ev[key] = false; }
    hasAir() { return !this.dumped && !this.sfDump && (!this.line.air || this.line.air.bar(this.idx) >= 3); } // sfDump: the safety dump valve YS1 has vented the air (safety circuit open)
    // the air pressure at the machine, bar: from your compressed air system (step 6 Part 3b), else the plant's steady 6 bar
    airBar() { return this.dumped || this.sfDump ? 0 : this.line.air ? this.line.air.bar(this.idx) : 6; }
    // On a plant's own compressed air (site.js): weak is under 4 bar, and a cylinder's speed falls off below 4.5 bar. With
    // the steady 6 bar (a bench) neither shows.
    weakAir() { return !!this.line.air && this.airBar() < 4; }
    airK() { return this.line.air ? Math.max(0.3, Math.min(1, this.airBar() / 4.5)) : 1; }
    next() { return this.line.stations[this.idx + 1] || null; }
    prev() { return this.line.stations[this.idx - 1] || null; }
    // (step 6 Part 6a) your line links: the machine before reads the next one's READY through your cable (link.js)
    dsReady() { if (this.dsLink) return this.dsLink(this); const n = this.next(); return n ? n.readyOut : !this.dsHold; }
    pe(x) { const a = this.lx(x); return this.line.items.some(b => b.state === 'belt' && b.x - b.L / 2 <= a + 0.01 && b.x + b.L / 2 >= a - 0.01); }
    // A machine you built (step 6, machinekit.js) reads its own head position and devices from this.build:
    // job(tag, x) is the sensor that has that job (the plant's ideal eye at x without a build), hx(x) the head's working
    // point (x without a build), devOf(tag, x) the device that has that job ({ x } without a build, null if none).
    job(tag, x) { return this.build ? this.build.sense(this, tag) : this.pe(x); }
    hx(x) { return this.build ? this.build.hx : x; }
    devOf(tag, x) { return this.build ? this.build.devOf(tag) : { x }; }
    at(x, tol) { const a = this.lx(x); return this.line.items.find(b => b.state === 'belt' && Math.abs(b.x - a) <= tol); }
    hold(b) { return this.def && this.def.hold ? this.def.hold(this, b) : false; }
    inputs() {
      const I = new Array(16).fill(false), T = this.type;
      // (step 6 Part 6b) a link over EtherNet/IP leaves nothing on I:0/7: the program reads the consumed tag instead
      I[0] = this.startHeld; I[1] = !this.stopHeld; I[5] = !this.jam; I[7] = this.dsNet ? false : this.dsReady();
      I[15] = this.safetyOK !== false; // on a bench; in the game the safety layer (safety.js) sets it
      if (T === 'erector') { I[2] = this.pe(4.6); I[3] = this.arm > 0.97; I[4] = this.blanks > 0; }
      if (T === 'loader') { I[2] = this.pe(2.8); I[3] = this.supply && !this.flt.chute; }
      if (T === 'weigher') { I[2] = this.pe(2.3); I[3] = this.pe(3.0); }
      if (T === 'sealer') { I[2] = this.pe(0.9) && !this.flt.peDirty; I[3] = this.tape > 0; I[4] = this.tape < 10; }
      if (T === 'labeler') { I[2] = this.pe(2.0); I[3] = this.labels > 0; }
      if (T === 'wrapper') { I[2] = this.pe(1.85); I[3] = this.bar < 0.03 && !this.flt.barSw; }
      if (this.def && this.def.inputs) this.def.inputs(this, I);
      if (T === 'palletizer') { I[2] = this.job('PE_PICK', 4.6); I[3] = this.placedT > 0; I[4] = this.pallet.state === 'in' && this.pallet.cases < K.PER_PALLET + 1 && !this.flt.palEye; }
      return I;
    }
    analog() {
      if (this.def && this.def.analog) return this.def.analog(this);
      if (this.type === 'weigher') { const b = this.at(2.3, 0.3); return [b ? Math.round(300 + 1000 * b.products + (b.id * 37 % 60) - 30) + (this.flt.drift ? 850 : 0) : (this.flt.drift ? 850 : 0)]; }
      if (this.type === 'wrapper') return [Math.round((this.temp - (this.flt.tcLow ? 35 : 0)) * 10) / 10];
      return [0];
    }
    applyOutputs(O) { for (let i = 0; i < 16; i++) this.out[i] = !!O[i]; // all 16 points of the OB16 (step 6 Part 4b heads use Pt08 and up)
      this.lights = [this.out[5], this.out[6], this.out[7]]; this.readyOut = this.type !== 'erector' && !(this.def && this.def.first) && this.out[4]; }
    setAO(a) { this.ao = a ? a.slice(0, 8) : [0, 0, 0, 0, 0, 0, 0, 0]; }
    running() { return this.v > 0; }
    clearJam() {
      if (!this.jam) return false;
      this.jam = false; this.line.items = this.line.items.filter(b => !(b.state === 'jam' && b.x >= this.x0 && b.x < this.x1));
      for (const b of this.line.items) if (b.state === 'jam') b.state = 'belt';
      return true;
    }
    jamNow(msg, b) { this.jam = true; this.jams = (this.jams || 0) + 1; if (b) { b.state = 'jam'; if (!b.crushed) this.line.stats.crushed++; b.crushed = true; } this.events.push(msg); }
    sound() { if (this.def && this.def.sound) return this.def.sound(this); const r = this.v > 0; return { motor: r ? 0.2 : 0, freq: 92, rattle: r ? 0.07 : 0 }; }
    step(dt) {
      const O = this.out, T = this.type, air = this.hasAir(), L = this.line;
      // (step 6 Part 5d) spdK: a belt on a drive run over EtherNet/IP goes at the drive's frequency over 60 Hz
      this.v = O[0] && !this.jam ? (this.line.opts.v || K.V) * (this.spdK == null ? 1 : this.spdK) : 0; this.beltPos += this.v * dt;
      if (this.idx === 0 && L.stats.start === null && this.v > 0) L.stats.start = L.t;
      if (this.def && this.def.step) this.def.step(this, dt, O, air, L);
      if (T === 'erector') {
        const was = this.arm; this.arm = Math.max(0, Math.min(1, this.arm + (O[1] && air ? this.airK() : -1) * dt / 0.6));
        if (was < 0.95 && this.arm >= 0.95) {
          if (this.blanks <= 0) this.once('noblank', true, 'The forming arm cycled with an empty magazine.');
          else if (this.flt.cups) { this.blanks--; this.once('cups', true, 'The forming arm came back without opening the blank. It dropped inside the machine.'); }
          else if (this.weakAir()) { this.blanks--; this.events.push(`Only ${this.airBar().toFixed(1)} bar at the machine: the vacuum cups let go of the blank and it dropped inside.`); }
          else {
            this.blanks--;
            const there = L.items.find(b => b.state === 'belt' && Math.abs(b.x - this.lx(0.8)) < K.L);
            if (there) this.jamNow('The forming arm came down on a case that had not moved away. Case crushed, machine jammed.', there);
            else L.newItem(this.lx(0.8));
          }
        }
        this.once('blanks', this.blanks === 0, 'The case blank magazine is empty. Refill it.');
      }
      if (T === 'loader') {
        const sol = O[1] && air;
        if (sol && !this.dropPrev && L.t - this.lastDrop >= 0.4) { this.lastDrop = L.t; if (this.weakAir()) this.once('gate', true, `Only ${this.airBar().toFixed(1)} bar at the machine: the loader gate moved, but not far enough to drop a product.`); else if (this.supply && !this.flt.chute) this.parts.push({ x: this.lx(2.5), t: 0, miss: (this.counts.done++ * 7919) % 67 === 0 }); }
        this.dropPrev = sol; if (!this.weakAir()) this._ev.gate = false;
        for (const q of this.parts) {
          q.t += dt;
          if (q.t >= 0.3 && !q.done) {
            q.done = true;
            const c = L.items.find(b => b.state === 'belt' && Math.abs(b.x - q.x) <= 0.2);
            if (c && !q.miss) c.products++;
            else if (!c) this.once('spill' + Math.floor(L.t), true, 'A product missed the case and fell on the belt.');
          }
        }
        this.parts = this.parts.filter(q => q.t < 0.7);
      }
      if (T === 'weigher') {
        const was = this.pusher; this.pusher = Math.max(0, Math.min(1, this.pusher + (O[1] && air ? this.airK() : -1) * dt / 0.25));
        if (was < 0.5 && this.pusher >= 0.5) {
          const b = L.items.find(b => b.state === 'belt' && Math.abs(b.x - this.lx(3.0)) < b.L / 2 + 0.15);
          if (b && Math.abs(b.x - this.lx(3.0)) <= 0.15) { b.state = 'rej'; b.t = 0; L.stats.rejected++; if (b.products === K.PRODUCTS) { L.stats.falseRej++; this.events.push('A full case was rejected.'); } }
          else if (b) this.events.push('The reject pusher hit the edge of a case.');
        }
      }
      if (T === 'sealer') {
        for (const b of L.items) {
          if (b.state !== 'belt') continue;
          const lx = b.x - this.x0;
          if (lx > 1.2 && lx < 1.5 && O[1] && air && !this.weakAir()) b.folded = true;
          if (lx >= 1.9 && lx < 2.0 && !b.folded && !b.sealCheck) { b.sealCheck = true; this.jamNow('Flaps were not folded: a flap caught in the taping head. Machine jammed.', b); }
          if (lx >= 2.6 && !b.sealed && b.folded && !b.taped) { b.taped = true; if (this.tape > 0) { this.tape--; b.sealed = true; } }
        }
      }
      if (T === 'labeler') {
        const was = this.pad; this.pad = Math.max(0, Math.min(1, this.pad + (O[1] && air && !this.flt.coil ? this.airK() : -1) * dt / 0.2));
        if (was < 0.5 && this.pad >= 0.5 && this.labels > 0) {
          this.labels--;
          const b = L.items.find(b => b.state === 'belt' && Math.abs(b.x - this.lx(2.6)) <= 0.12);
          if (this.weakAir()) this.events.push(`Only ${this.airBar().toFixed(1)} bar at the machine: the label fell off the pad.`); else if (b) b.labeled = true; else this.events.push('A label went on the belt instead of a case.');
        }
      }
      if (T === 'wrapper') {
        if (O[2]) this.temp += K.HEAT * (this.heatFrac == null ? 1 : this.heatFrac) * dt;
        this.temp -= (this.temp - K.AMB) * K.LOSS * dt; this.maxTemp = Math.max(this.maxTemp, this.temp);
        const down = O[1] && air; this.bar = Math.max(0, Math.min(1, this.bar + (down ? this.airK() : -1) * dt / 0.3));
        for (const b of L.items) {
          if (b.state !== 'belt') continue;
          const lx = b.x - this.x0;
          if (this.bar > 0.9 && Math.abs(lx - 1.6) < 0.3) { if (this.v > 0) { this.jamNow('The seal bar came down on a moving case. Machine jammed.', b); continue; } b.seal = (b.seal || 0) + dt * (this.weakAir() ? 0.4 : 1); }
          if (lx > 2.6 && lx < 4.4) { b.heat = (b.heat || 0) + this.temp * dt; b.hot = (b.hot || 0) + dt; }
          if (lx >= 4.4 && b.wrap === null) {
            const avg = b.hot ? b.heat / b.hot : K.AMB;
            b.wrap = !b.seal ? 'loose' : b.seal < 0.8 ? 'torn' : b.seal > 1.6 || avg > 175 ? 'burnt' : avg < 150 ? 'loose' : 'good';
            if (b.wrap !== 'good') this.events.push({ loose: 'A case came out with loose film.', torn: 'The film tore: seal time too short.', burnt: 'The film burnt.' }[b.wrap]);
          }
        }
      }
      if (T === 'palletizer') {
        this.placedT = Math.max(0, this.placedT - dt);
        const b = L.items.find(b => b.state === 'belt' && b.x + b.L / 2 >= this.lx(4.6));
        if (O[1] && b) { this.pickT += dt; if (this.pickT >= 1.0) {
          this.pickT = 0; b.state = 'picked';
          const p = this.pallet;
          if (p.state !== 'in' || p.cases >= K.PER_PALLET) { L.stats.dropped++; this.jamNow(p.state !== 'in' ? 'The robot put a case down where there was no pallet. Case on the floor.' : 'The robot stacked a ninth case on a full pallet. It fell off.'); }
          else { p.cases++; L.stats.onPallet++; if (L.goodCase(b)) { L.stats.good++; p.good++; } else L.stats.bad++; }
          this.placedT = 0.3;
        } } else this.pickT = 0;
        L.items = L.items.filter(x => x.state !== 'picked');
        const p = this.pallet;
        if (O[2]) {
          p.t += dt;
          if (p.state === 'in' && p.t > 0.2 && !p.fresh) { p.state = 'out'; if (p.cases >= K.PER_PALLET) L.stats.pallets++; else if (p.cases) this.events.push(`A part pallet with ${p.cases} cases was sent out.`); }
          if (p.state === 'out' && p.t > 4) { this.pallet = { cases: 0, state: 'in', t: 0, good: 0, fresh: true }; } // the pallet stop holds the new one
        } else { p.t = p.state === 'in' ? 0 : p.t; p.fresh = false; }
      }
      if (this.idx === this.line.stations.length - 1) this.line.move(dt);
    }
    // For the HMI: starved or blocked?
    lineState() {
      if (!this.out[0] && this.idx !== 0) return null;
      const items = this.line.items.filter(b => b.state === 'belt' && b.x >= this.x0 && b.x < this.x1);
      if (this.type !== 'palletizer' && !this.dsReady() && items.length) return 'blocked';
      if (this.idx !== 0 && !items.length) return 'starved';
      return null;
    }
  }

  // ---------- Known-good programs ----------
  const c = (op, addr) => ({ op, addr }), cmp = (op, addr, k) => ({ op, addr, k });
  function rung(comment, rows, out, links) {
    const r = { comment, rows: rows.map(row => { const a = new Array(P.COLS).fill(null); row.forEach((x, i) => a[i] = x); return a; }), links: [], out };
    P.normalizeRung(r); (links || []).forEach(([k, b]) => r.links[k][b] = true); return r;
  }
  const ote = (cm, rows, addr, links) => rung(cm, rows, { op: 'OTE', addr, pre: 0 }, links);
  const otl = (cm, rows, addr, links) => rung(cm, rows, { op: 'OTL', addr, pre: 0 }, links);
  const otu = (cm, rows, addr, links) => rung(cm, rows, { op: 'OTU', addr, pre: 0 }, links);
  const ton = (cm, rows, addr, pre) => rung(cm, rows, { op: 'TON', addr, pre });
  // SAFETY_OK (I:0/15) is in every seal-in: an E-stop drops RUN, so after the safety reset the machine needs a fresh START
  // START, STOP, SAFETY_OK (I:0/15) and any extra conditions, sealed in by RUN. With SAFETY_OK in the seal-in, a stop by
  // the safety circuit drops RUN, so the machine needs a fresh START after RESET.
  function runRung(jam, extra) { return rung('Start/stop with seal-in', [[c('XIC', 'I:0/0'), c('XIC', 'I:0/1'), c('XIC', 'I:0/15')].concat(jam ? [c('XIC', 'I:0/5')] : [], extra || []), [c('XIC', 'B3:0/0')]], { op: 'OTE', addr: 'B3:0/0', pre: 0 }, [[0, 0], [0, 1]]); }
  function lights(jam, amberRow) {
    const R = [ote('Green: running', [[c('XIC', 'B3:0/0')]], 'O:0/5')];
    R.push(ote('Amber: waiting', [amberRow || [c('XIC', 'B3:0/0'), c('XIO', 'I:0/7')]], 'O:0/6'));
    // Red: the safety circuit is open (E-stop pressed, guard open, or waiting for the blue RESET), or a jam
    if (jam) R.push(ote('Red: jammed or safety circuit open', [[c('XIO', 'I:0/5')], [c('XIO', 'I:0/15')]], 'O:0/7', [[0, 0], [0, 1]]));
    else R.push(ote('Red: safety circuit open (E-stop, guard or waiting for RESET)', [[c('XIO', 'I:0/15')]], 'O:0/7'));
    return R;
  }
  const ready = () => ote('Tell the machine before: ready while my belt runs', [[c('XIC', 'O:0/0')]], 'O:0/4');
  function program(type, o) {
    o = o || {}; const R = [];
    if (type === 'erector') {
      R.push(runRung(true));
      R.push(ote('Outfeed runs while the loader is ready', [[c('XIC', 'B3:0/0')].concat(o.noHandshake ? [] : [c('XIC', 'I:0/7')])], 'O:0/0'));
      R.push(ton('Case every 3 s', [[c('XIC', 'B3:0/0')].concat(o.noHandshake ? [] : [c('XIC', 'I:0/7')]).concat([c('XIC', 'I:0/4'), c('XIO', 'T4:0/DN')])], 'T4:0', 3000));
      R.push(otl('Form a case', [[c('XIC', 'T4:0/DN')]], 'O:0/1'));
      R.push(otu('Arm out: let it come back', [[c('XIC', 'I:0/3')]], 'O:0/1'));
      R.push(...lights(true, [c('XIC', 'B3:0/0'), c('XIO', 'I:0/7')]));
    }
    if (type === 'loader') {
      R.push(runRung(false));
      R.push(ote('Belt runs unless a case is being filled', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/7'), c('XIO', 'I:0/2')], [null, null, c('XIC', 'T4:2/DN')]], 'O:0/0', [[0, 2], [0, 3]]));
      R.push(ready());
      R.push(ton('Flasher on-time', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/2'), c('XIC', 'I:0/3'), c('XIO', 'C5:0/DN'), c('XIO', 'T4:1/DN')]], 'T4:0', 300));
      R.push(ton('Flasher off-time', [[c('XIC', 'T4:0/DN')]], 'T4:1', 300));
      R.push(ote('One product per stroke', [[c('XIC', 'T4:0/DN')]], 'O:0/1'));
      R.push(rung('Count products', [[c('XIC', 'T4:0/DN')]], { op: 'CTU', addr: 'C5:0', pre: o.count || 6 }));
      R.push(ton('Full: let the last product land', [[c('XIC', 'C5:0/DN')]], 'T4:2', 500));
      R.push(rung('Case gone: reset the count', [[c('XIO', 'I:0/2')]], { op: 'RES', addr: 'C5:0', pre: 0 }));
      R.push(...lights(false));
    }
    if (type === 'weigher') {
      R.push(runRung(false));
      R.push(ote('Belt runs while the sealer is ready', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/7')]], 'O:0/0'));
      R.push(ready());
      if (!o.noReject) {
        R.push(otl('Underweight case on the scale', [[c('XIC', 'I:0/2'), cmp('LES', 'I:1.0', 6000), cmp('GRT', 'I:1.0', 100)]], 'B3:0/1'));
        R.push(ton('Wait until it is centred on the pusher', [[c('XIC', 'I:0/3'), c('XIC', 'B3:0/1')]], 'T4:0', 400));
        R.push(ote('Push it off', [[c('XIC', 'T4:0/DN')]], 'O:0/1'));
        R.push(otl('Pushed', [[c('XIC', 'T4:0/DN')]], 'B3:0/2'));
        R.push(otu('Done: forget it', [[c('XIC', 'B3:0/2'), c('XIO', 'I:0/3')]], 'B3:0/1'));
        R.push(otu('Done: ready for the next', [[c('XIC', 'B3:0/2'), c('XIO', 'I:0/3')]], 'B3:0/2'));
      }
      R.push(...lights(false));
    }
    if (type === 'sealer') {
      R.push(runRung(true));
      R.push(ote(o.plainFold ? 'Belt runs while the labeler is ready and there is tape' : 'Belt runs while the labeler is ready (or a case is being folded) and there is tape', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/7'), c('XIC', 'I:0/3')]].concat(o.plainFold ? [] : [[null, c('XIC', 'T4:0/DN')]]), 'O:0/0', o.plainFold ? [] : [[0, 1], [0, 2]]));
      R.push(ready());
      if (o.plainFold) R.push(ote('Fold the flaps while the eye sees the case', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/2')]], 'O:0/1'));
      else {
        R.push(rung('Keep folding 1.5 s after the eye clears', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/2')]], { op: 'TOF', addr: 'T4:0', pre: 1500 }));
        R.push(ote('Fold the flaps', [[c('XIC', 'T4:0/DN')]], 'O:0/1'));
      }
      if (o.plainFold) R.push(...lights(true));
      else R.push(ote('Green: running', [[c('XIC', 'B3:0/0')]], 'O:0/5'),
        ote('Amber: waiting or tape low', [[c('XIC', 'B3:0/0'), c('XIO', 'I:0/7')], [c('XIC', 'I:0/4')]], 'O:0/6', [[0, 0], [0, 2]]),
        ote('Red: jammed', [[c('XIO', 'I:0/5')]], 'O:0/7'));
    }
    if (type === 'labeler') {
      R.push(runRung(false));
      R.push(ote(o.direct ? 'Belt runs while the wrapper is ready' : 'Belt runs while the wrapper is ready, or until the case on its way is labelled', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/7')]].concat(o.direct ? [] : [[null, c('XIC', 'B3:0/1')]]), 'O:0/0', o.direct ? [] : [[0, 1], [0, 2]]));
      R.push(ready());
      if (o.direct) {
        R.push(ton('Wait for the case to reach the pad', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/2')]], 'T4:0', 1500));
        R.push(ote('Apply the label', [[c('XIC', 'T4:0/DN')]], 'O:0/1'));
      } else {
        R.push(otl('Case seen: remember it', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/2'), c('XIC', 'I:0/3')]], 'B3:0/1'));
        R.push(ton('Travel time to the pad', [[c('XIC', 'B3:0/1')]], 'T4:0', 2000));
        R.push(ote('Apply the label', [[c('XIC', 'T4:0/DN')]], 'O:0/1'));
        R.push(ton('Pad out time', [[c('XIC', 'T4:0/DN')]], 'T4:1', 300));
        R.push(otu('Labelled: forget it', [[c('XIC', 'T4:1/DN'), c('XIO', 'I:0/2')]], 'B3:0/1'));
      }
      R.push(...lights(false));
    }
    if (type === 'wrapper') {
      R.push(runRung(true));
      R.push(otl('Case under the bar: start sealing', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/2'), c('XIO', 'B3:0/2')]], 'B3:0/1'));
      R.push(ote('Seal bar down while sealing', [[c('XIC', 'B3:0/1')]], 'O:0/1'));
      R.push(ton('Seal time', [[c('XIC', 'B3:0/1')]], 'T4:0', o.seal || 1500));
      R.push(otl('Seal done: this case is finished', [[c('XIC', 'T4:0/DN')]], 'B3:0/2'));
      R.push(otu('Seal done: stop sealing', [[c('XIC', 'T4:0/DN')]], 'B3:0/1'));
      R.push(otu('Case has left the eye', [[c('XIO', 'I:0/2')]], 'B3:0/2'));
      R.push(ote('Belt runs when not sealing, bar up, tunnel hot, palletizer ready', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/7'), c('XIO', 'B3:0/1'), c('XIC', 'I:0/3')].concat(o.noHeat ? [] : [cmp('GEQ', 'I:1.0', 150)])], 'O:0/0'));
      R.push(ready());
      if (!o.noHeat) {
        R.push(otl('Heater on below 155 °C', [[c('XIC', 'B3:0/0'), cmp('LES', 'I:1.0', 155)]], 'O:0/2'));
        R.push(otu('Heater off above 165 °C or when stopped', [[cmp('GRT', 'I:1.0', 165)], [c('XIO', 'B3:0/0')]], 'O:0/2', [[0, 0], [0, 1]]));
      }
      R.push(...lights(true));
    }
    if (type === 'palletizer') {
      R.push(runRung(true));
      R.push(ote('Belt runs with RUN', [[c('XIC', 'B3:0/0')]], 'O:0/0'));
      R.push(ote('Tell the wrapper: ready while my belt runs and no case is waiting at the pick point', [[c('XIC', 'O:0/0'), c('XIO', 'I:0/2')]], 'O:0/4'));
      R.push(otl('Case at the pick point: ask the robot', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/2'), c('XIC', 'I:0/4')].concat(o.noCount ? [] : [c('XIO', 'C5:0/DN')])], 'O:0/1'));
      R.push(otu('Placed: robot is done', [[c('XIC', 'I:0/3')]], 'O:0/1'));
      if (!o.noCount) {
        R.push(rung('Count cases on the pallet', [[c('XIC', 'I:0/3')]], { op: 'CTU', addr: 'C5:0', pre: K.PER_PALLET }));
        R.push(ote('Pallet full: send it out', [[c('XIC', 'C5:0/DN'), c('XIO', 'T4:0/DN')]], 'O:0/2'));
        R.push(ton('Pallet change time', [[c('XIC', 'C5:0/DN')]], 'T4:0', 4500));
        R.push(rung('New pallet: count from zero', [[c('XIC', 'T4:0/DN')]], { op: 'RES', addr: 'C5:0', pre: 0 }));
      }
      R.push(...lights(true, [c('XIC', 'C5:0/DN')]));
    }
    return P.lx.withScaling({ version: 1, rungs: R }, type, ioFor(type)); // analog machines start with their CPT scaling rungs
  }

  // ---------- Single-machine test benches (for work orders) ----------
  const FEED_ITEM = {
    loader: () => ({}), weigher: n => ({ products: n % 3 === 0 ? 5 : 6 }), sealer: () => ({ products: 6 }),
    labeler: () => ({ products: 6, folded: true, sealed: true }), wrapper: () => ({ products: 6, folded: true, sealed: true, labeled: true }),
    palletizer: () => ({ products: 6, folded: true, sealed: true, labeled: true, wrap: 'good' })
  };
  function bench(type, opts) {
    opts = opts || {};
    return class Bench {
      constructor() {
        const first = type === 'erector' || (DEFS[type] && DEFS[type].first);
        const line = new Line([type], Object.assign({ feed: first ? null : { gap: opts.gap || 1.3, count: opts.count, item: FEED_ITEM[type], ready: !!opts.ready } }, opts.line || {}));
        const s = line.stations[0];
        s.dsHold = false; s.bench = line;
        if (opts.temp) s.temp = opts.temp;
        // the end of the bench takes cases away (except the palletizer, which is the real end)
        if (type !== 'palletizer') { const mv = line.move.bind(line); line.move = dt => { mv(dt); for (const b of line.items) if (b.state === 'belt' && b.x + b.L / 2 > s.x1 - 0.06 && s.dsReady() && s.v > 0) { b.state = 'gone'; s.counts.out = (s.counts.out || 0) + 1; s.outItems = (s.outItems || []).concat([b]); } line.items = line.items.filter(b => b.state !== 'gone'); }; }
        return s;
      }
    };
  }

  // ---------- Work orders ----------
  const startOnly = [{ t: 0.5, set: { 0: true } }, { t: 0.8, set: { 0: false } }];
  const WO = {
    erector: [{ id: 'k1a', num: 'WO-7101', title: 'Stop making cases nobody can take', from: 'Line lead',
      brief: 'When the loader stops, the erector keeps running its outfeed and forming cases. They pile up at the transfer until the forming arm comes down on one. Use the DS_READY handshake from the loader: only run the outfeed and form cases while the loader is ready.',
      req: ['CONV only while RUN and DS_READY.', 'The case timer T4:0 only times while DS_READY.', 'No crushed cases when the loader stops for 25 s.'],
      learn: ['A handshake is a plain 24 V signal wired from one machine\'s output card to the next machine\'s input card. Here the loader\'s READY output (O:0/4) lands on the erector\'s DS_READY input (I:0/7).', 'Starved means a machine has nothing to work on; blocked means it cannot get rid of what it made. A good handshake turns a crash into a short, tidy wait.'],
      hints: ['Add XIC DS_READY (I:0/7) to the CONV rung.', 'Add XIC DS_READY to the T4:0 rung too, so no case is formed while the outfeed is stopped.'],
      starter: program('erector', { noHandshake: true }), answer: program('erector'),
      test: { kind: 'run', seconds: 60, script: startOnly.concat([{ t: 15, prop: { dsHold: true } }, { t: 40, prop: { dsHold: false } }]),
        checks: s => [[s.line.stats.made >= 8, `${s.line.stats.made} cases formed`, `Only ${s.line.stats.made} cases were formed in 60 s.`],
          [!s.jam && s.line.stats.made > 0, 'No crushed cases while the loader was stopped', 'The forming arm crushed a case while the loader was stopped.']] } }],
    loader: [{ id: 'k2a', num: 'WO-7201', title: 'Six products in every case', from: 'Quality',
      brief: 'The loader drops products into each case through a gate valve, one product per stroke. Cases must leave with exactly 6. Stop the case under the loader, pulse the gate 6 times, give the last product time to land, then let the case go.',
      req: ['Belt stops when PE_LOAD sees a case, until it is full.', 'Flasher T4:0/T4:1 pulses LOAD; CTU C5:0 counts 6.', 'Wait 0.5 s (T4:2) after the 6th before moving.', 'RES C5:0 when the case has left the eye.'],
      learn: ['This is the same flasher and counter as the tote job in the build bay, now on a real line. The eye is one slot past the gate so the case stops right under it.'],
      hints: ['Belt rung: RUN, DS_READY, and (XIO PE_LOAD or T4:2/DN).', 'Flasher: RUN, PE_LOAD, PROD_OK, XIO C5:0/DN, XIO T4:1/DN to TON T4:0 300. T4:0/DN to TON T4:1 300 and to OTE LOAD.', 'T4:0/DN to CTU C5:0 preset 6. C5:0/DN to TON T4:2 500. XIO PE_LOAD to RES C5:0.'],
      starter: { version: 1, rungs: [runRung(false), ote('Belt runs with RUN', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/7')]], 'O:0/0'), ready()] }, answer: program('loader'),
      test: { kind: 'run', seconds: 70, script: startOnly,
        checks: s => { const out = s.outItems || []; const bad = out.filter(b => b.products !== 6); return [[out.length >= 4, `${out.length} cases filled`, `Only ${out.length} cases left the loader.`], [bad.length <= 1, 'Cases leave with 6 products', `Cases left with ${bad.map(b => b.products).join(', ')} products.`]]; } } }],
    weigher: [{ id: 'k3a', num: 'WO-7301', title: 'Reject underweight cases', from: 'Quality',
      brief: 'Every case crosses the scale. A full case weighs about 6.3 kg (case 300 g plus 6 products of 1 kg). If a product is missing it weighs about 5.3 kg. Push underweight cases off into the reject bin; full cases go on.',
      req: ['PE_SCALE and WEIGHT below 6000 g (and above 100 g) latch UNDER (B3:0/1).', 'At PE_REJ, wait for the case to be centred (T4:0), then REJECT.', 'Unlatch UNDER and PUSHED after the case has gone.', 'No full case rejected, no light case passed.'],
      learn: ['WEIGHT is an analog input in grams. Only read it while PE_SCALE says a case is on the scale, or you weigh nothing.', 'The scale and the pusher are close enough that only one case is between them at a time. On a faster line you would need a shift register to track which case is which: that comes in the bottling plant.'],
      hints: ['Rung: PE_SCALE, LES WEIGHT 6000, GRT WEIGHT 100 to OTL UNDER.', 'Rung: PE_REJ, UNDER to TON T4:0 400. Rung: T4:0/DN to OTE REJECT and OTL PUSHED.', 'Rungs: PUSHED, XIO PE_REJ to OTU UNDER and OTU PUSHED.'],
      starter: program('weigher', { noReject: true }), answer: program('weigher'),
      test: { kind: 'run', seconds: 50, script: startOnly,
        checks: s => { const out = s.outItems || [], light = out.filter(b => b.products < 6).length, st = s.line.stats; return [[out.length + st.rejected >= 6, `${out.length + st.rejected} cases weighed`, 'Too few cases crossed the scale.'], [light === 0, 'Every light case was rejected', `${light} light cases went on to the sealer.`], [st.falseRej === 0, 'No full case rejected', `${st.falseRej} full cases were rejected.`]]; } } }],
    sealer: [{ id: 'k4a', num: 'WO-7401', title: 'Fold the flaps first', from: 'Maintenance planner',
      brief: 'The flap folder only works while the infeed eye sees the case, so it lets go before the case has passed the folding arms. Flaps spring back up and catch in the taping head. Keep the folder on for a while after the eye clears, using an off-delay timer. Show amber when the tape is low.',
      req: ['TOF T4:0 on RUN and PE_IN, about 1.5 s.', 'FOLD from T4:0/DN, and keep the belt running while T4:0/DN so a stop never leaves a case half folded.', 'Amber when waiting or TAPE_LOW.', 'No flap jams.'],
      learn: ['An off-delay timer (TOF) is ON while its rung is true and stays on for the preset after the rung goes false. Perfect for "keep doing this a little longer".', 'The folding arms are 0.3 to 0.6 m past the eye. At 0.4 m/s that is about 1.5 s.'],
      hints: ['Rung: RUN, PE_IN to TOF T4:0 preset 1500.', 'Rung: T4:0/DN to OTE FOLD.', 'Amber rung: (RUN and XIO DS_READY) or TAPE_LOW.'],
      starter: program('sealer', { plainFold: true }), answer: program('sealer'),
      test: { kind: 'run', seconds: 45, script: startOnly,
        checks: s => { const out = s.outItems || []; return [[!s.jam, 'No flap jams', 'A flap caught in the taping head. Keep FOLD on longer.'], [out.length >= 4 && out.every(b => b.sealed), `${out.length} cases sealed`, 'Cases were not sealed.']]; } } }],
    labeler: [{ id: 'k5a', num: 'WO-7501', title: 'Label every case', from: 'Shipping',
      brief: 'The eye is 0.6 m before the label pad, so the case is gone from the eye before it reaches the pad. A timer on the eye alone resets too early. Remember the case with a bit, time the travel to the pad, apply the label, then forget it.',
      req: ['PE_LBL latches PENDING (B3:0/1).', 'PENDING times T4:0, about 2 s; T4:0/DN fires APPLY. Keep the belt running while PENDING, or the timer runs while the case stands still.', 'Pad out time T4:1, then unlatch PENDING.', 'Every case labelled, no labels on the belt.'],
      learn: ['When the thing you are waiting for is longer than the signal that starts it, latch the signal. This "remember the event" bit is the first step to tracking products on a line.'],
      hints: ['Rung: RUN, PE_LBL, LABELS_OK to OTL PENDING.', 'Rung: PENDING to TON T4:0 preset 2000. Rung: T4:0/DN to OTE APPLY.', 'Rung: T4:0/DN to TON T4:1 300. Rung: T4:1/DN, XIO PE_LBL to OTU PENDING.'],
      starter: program('labeler', { direct: true }), answer: program('labeler'),
      test: { kind: 'run', seconds: 45, script: startOnly,
        checks: s => { const out = s.outItems || []; const un = out.filter(b => !b.labeled).length; return [[out.length >= 4, `${out.length} cases through`, 'Too few cases came through.'], [un === 0, 'Every case labelled', `${un} cases left without a label.`]]; } } }],
    wrapper: [{ id: 'k6a', num: 'WO-7601', title: 'Hold the tunnel at 160 °C', from: 'Quality',
      brief: 'The shrink tunnel heater must hold 150 to 175 °C, and cases must not go in cold. Turn the heater on below 155 and off above 165 (and when stopped). The belt waits until the tunnel is at least 150 °C.',
      req: ['HEATER OTL while RUN and TUNNEL_TEMP < 155.', 'HEATER OTU above 165 or when stopped.', 'Belt needs TUNNEL_TEMP ≥ 150.', 'Every case wrapped tight.'],
      learn: ['The same deadband control as Cell 6 in the Training center, now in a line: while the tunnel heats up, the cases wait upstream and the line shows blocked.'],
      hints: ['Rung: RUN, LES TUNNEL_TEMP 155 to OTL HEATER.', 'Rung: GRT TUNNEL_TEMP 165, branch XIO RUN, to OTU HEATER.', 'Add GEQ TUNNEL_TEMP 150 to the CONV rung.'],
      starter: program('wrapper', { noHeat: true }), answer: program('wrapper'),
      test: { kind: 'run', seconds: 80, script: startOnly,
        checks: s => { const out = s.outItems || []; const bad = out.filter(b => b.wrap !== 'good').length; return [[out.length >= 3, `${out.length} cases wrapped`, 'Too few cases came through.'], [bad === 0, 'Every case wrapped tight', `${bad} cases came out with a bad wrap.`], [s.maxTemp <= 178, 'Tunnel never overheated', `The tunnel reached ${Math.round(s.maxTemp)} °C.`]]; } } }],
    palletizer: [{ id: 'k7a', num: 'WO-7701', title: 'Change the pallet after 8 cases', from: 'Warehouse',
      brief: 'The robot stacks 8 cases on a pallet (2 layers of 4). Then the full pallet must go out on the pallet conveyor and an empty one comes in, which takes about 4 s. Count the cases, run the pallet conveyor, and do not ask the robot to pick while the pallet is being changed.',
      req: ['CTU C5:0 preset 8 on PLACED.', 'PAL_CONV runs while C5:0/DN until T4:0 (4.5 s) is done; then RES C5:0.', 'No pick while the pallet is full or missing.', 'No cases on the floor.'],
      learn: ['Most palletizer faults on real lines are about the pallet, not the robot: a pick during a pallet change, or a ninth case on a full pallet.'],
      hints: ['Add XIO C5:0/DN to the PICK latch rung. Rung: PLACED to CTU C5:0 preset 8.', 'Rung: C5:0/DN, XIO T4:0/DN to OTE PAL_CONV. Rung: C5:0/DN to TON T4:0 4500.', 'Rung: T4:0/DN to RES C5:0.'],
      starter: program('palletizer', { noCount: true }), answer: program('palletizer'),
      test: { kind: 'run', seconds: 100, script: startOnly,
        checks: s => { const st = s.line.stats; return [[st.pallets >= 1, `${st.pallets} full pallets sent out`, 'No full pallet was sent out.'], [st.dropped === 0, 'No cases on the floor', `${st.dropped} cases ended up on the floor.`]]; } } }]
  };
  for (const t of TYPES) WO[t].forEach(w => { w.test.Sim = bench(t); });

  // ---------- The plant ----------
  const LOADS = t => [{ k: 'K1', ol: 'OL1', load: 'M1', what: NAMES[t].toUpperCase() + ' CONVEYOR', rating: '0.37 kW  FLA 1.0 A', out: 'O:0/0' }]
    .concat(t === 'wrapper' ? [{ k: 'K2', load: 'HTR1', what: 'TUNNEL HEATERS', rating: '4 kW', heater: true, out: 'O:0/2' }] : [])
    .concat(t === 'palletizer' ? [{ k: 'K2', ol: 'OL2', load: 'M2', what: 'PALLET CONVEYOR', rating: '0.55 kW', out: 'O:0/2' }] : []);
  // ---------- Floor plan: an S-shaped line in three rows ----------
  // Row A runs east (erector, loader, checkweigher), a turn conveyor carries cases to row B, which runs west
  // (sealer, labeler), and a second turn conveyor feeds row C running east (shrink-wrapper, palletizer).
  // Machines in a row are 2.5 m apart, joined by a short linking conveyor (driven by the machine before it).
  const ROW = 10, LINK = 2.5, PITCH = 5 + LINK, TURN = ROW + 2; // rows 10 m apart; a turn conveyor is 1 m out, 10 m across, 1 m back
  const AX = [0, PITCH, 2 * PITCH], EAST = AX[2] + 5, BX = [EAST, EAST - PITCH], WEST = BX[1] - 5, CX = [WEST, WEST + PITCH];
  const PLAN = { ext: { 0: LINK, 1: LINK, 2: TURN, 3: LINK, 4: TURN, 5: LINK },
    place: [[AX[0], 0, 0], [AX[1], 0, 0], [AX[2], 0, 0], [BX[0], ROW, Math.PI], [BX[1], ROW, Math.PI], [CX[0], 2 * ROW, 0], [CX[1], 2 * ROW, 0]],
    // turn conveyor waypoints in world x,z (start at the end of the machine that drives it)
    turns: { 2: [[EAST, 0], [EAST + 1, 0], [EAST + 1, ROW], [EAST, ROW]], 4: [[WEST, ROW], [WEST - 1, ROW], [WEST - 1, 2 * ROW], [WEST, 2 * ROW]] },
    link: LINK, bounds: [-8, EAST + 6, -4.6, 2 * ROW + 6] };
  // Line coordinate -> world position and heading (yaw 0 = travelling east)
  // (a line can bring its own floor plan in opts.plan: your own factory's layout, step 6)
  function lineToWorld(line, x) {
    const PL = (line.opts && line.opts.plan) || PLAN;
    const s = line.sectionAt(x) || line.stations[line.stations.length - 1], i = s.idx, [ox, oz, r] = PL.place[i], lx = x - s.x0;
    if (lx <= K.SEC || !PL.turns[i]) return r ? { x: ox - lx, z: oz, yaw: Math.PI } : { x: ox + lx, z: oz, yaw: 0 };
    let d = lx - K.SEC; const P = PL.turns[i];
    for (let k = 0; k < P.length - 1; k++) {
      const [ax, az] = P[k], [bx, bz] = P[k + 1], L = Math.hypot(bx - ax, bz - az);
      if (d <= L || k === P.length - 2) { const f = Math.min(1, d / L); return { x: ax + (bx - ax) * f, z: az + (bz - az) * f, yaw: Math.atan2(-(bz - az), bx - ax) }; }
      d -= L;
    }
  }
  function machines() {
    const line = new Line(TYPES, { ext: PLAN.ext });
    return TYPES.map((t, i) => ({ id: 'k' + (i + 1), kind: 'station', st: t, name: `${i + 1}: ${NAMES[t]}`, short: NAMES[t], origin: [PLAN.place[i][0], PLAN.place[i][1]], rot: PLAN.place[i][2], turn: PLAN.turns[i] || null, link: PLAN.turns[i] ? 0 : (PLAN.ext[i] || 0), io: ioFor(t), wos: WO[t], init: [],
      good: program(t), loads: LOADS(t), sim: line.stations[i], Sim: bench(t), line }));
  }
  function stationTest(type, prog, opts) { // headless helper for Node tests
    const Sim = bench(type, opts); return P.runSimTest ? P.runSimTest(prog, WO[type][0].test, Sim) : null;
  }

  // ---------- Plant shift: breakdowns on the line ----------
  // Same shape as faults.js: cell, level (1 Apprentice+, 2 Technician+, 3 Controls engineer), fix { part, action }.
  const V = on => on ? '24 V DC' : '0 V DC';
  const FAULTS = [
    { id: 'k1-cups', print: 'O:0/1', cell: 'k1', level: 1, title: 'Torn vacuum cups on the erector',
      call: 'The case erector is cycling, but no cases come out. The operator can hear blanks dropping inside the machine.',
      hint: 'The forming arm moves and ERECT turns on, so the PLC is fine. Look at the vacuum cups that pull the blank open: they are torn and cannot hold it. Lock out, replace the cups.',
      fix: { part: 'cups', action: 'replace' },
      inject(m) { m.sim.flt.cups = true; }, repair(m) { m.sim.flt.cups = false; } },
    { id: 'k2-chute', print: 'I:0/3', cell: 'k2', level: 1, title: 'Product chute blocked',
      call: 'The product loader has stopped filling. Empty cases are waiting under it and the amber light is on.',
      hint: 'PROD_OK (I:0/3) is off, so the program will not drop products. Look at the product chute above the loader: a product is wedged across it. Lock out and clear it.',
      fix: { part: 'chute', action: 'clear' },
      inject(m) { m.sim.flt.chute = true; }, repair(m) { m.sim.flt.chute = false; } },
    { id: 'k4-pe', print: 'I:0/2', cell: 'k4', level: 1, title: 'Dirty sealer infeed eye',
      call: 'The case sealer jammed: a flap caught in the taping head. Everything before it is blocked.',
      hint: 'The folder only fires while PE_IN (I:0/2) sees a case, and PE_IN never comes on. Its lens is covered in cardboard dust. Lock out, clean the lens, clear the jam, then restart.',
      fix: { part: 'pein', action: 'clean' },
      inject(m) { m.sim.flt.peDirty = true; }, repair(m) { m.sim.flt.peDirty = false; } },
    { id: 'k7-paleye', print: 'I:0/4', cell: 'k7', level: 1, title: 'Pallet eye knocked out of line',
      call: 'The palletizer stopped picking. Cases are backing up along the line.',
      hint: 'There is an empty pallet in place, but PAL_PRESENT (I:0/4) is off, so the program will not ask the robot to pick. A forklift bumped the photo-eye bracket. Realign it.',
      fix: { part: 'paleye', action: 'realign' },
      inject(m) { m.sim.flt.palEye = true; }, repair(m) { m.sim.flt.palEye = false; } },
    { id: 'k1-dswire', print: 'I:0/7', cell: 'k1', level: 2, title: 'Broken handshake wire',
      call: 'The case erector will not run. The loader is running and says it is ready, but the erector just sits there with its amber light on.',
      hint: 'The loader turns its READY output (Local:2:O.Pt04.Data) on, but at the erector DS_READY (I:0/7) is 0 V. The handshake wire between the two panels has come out of the erector\'s terminal. Measure both ends, lock out, reconnect it.',
      fix: { part: 'panel', action: 'rewire' },
      inject(m) { m.sim.flt.dsWire = true; }, repair(m) { m.sim.flt.dsWire = false; }, fixed(m) { return !m.sim.flt.dsWire; } },
    { id: 'k5-coil', print: 'O:0/1', cell: 'k5', level: 2, title: 'Label pad valve coil burnt out',
      call: 'Shipping says cases are arriving on the pallets without labels.',
      hint: 'APPLY (O:0/1) comes on at the right time, but the pad never moves. The valve coil has 24 V across it but is open circuit inside. Lock out, dump the air, replace the coil.',
      fix: { part: 'pad', action: 'replace' },
      inject(m) { m.sim.flt.coil = true; }, repair(m) { m.sim.flt.coil = false; }, fixed(m) { return !m.sim.flt.coil; } },
    { id: 'k6-barsw', print: 'I:0/3', cell: 'k6', level: 2, title: 'Seal bar up switch out of position',
      call: 'The shrink-wrapper sealed a case and then stopped. The whole line before it is blocked.',
      hint: 'The belt rung needs BAR_UP (I:0/3). The bar is up, but the switch never makes: its bracket slipped. Lock out, dump the air, adjust the switch.',
      fix: { part: 'barsw', action: 'adjust' },
      inject(m) { m.sim.flt.barSw = true; }, repair(m) { m.sim.flt.barSw = false; } },
    { id: 'k5-f3', print: 'psu', cell: 'k5', level: 2, title: 'Blown output fuse F3 on the labeler',
      call: 'The labeler is dead: its belt has stopped and none of its stack lights are on. Cases are piling up in front of it.',
      hint: 'The PLC is in RUN and its output LEDs are on, but nothing at the machine gets power. All outputs are fed through F3. Lock out and replace fuse F3 in the control panel.',
      fix: { part: 'panel', action: 'fuse3' },
      inject(m) { if (P.faults) P.faults.elec(m).f3 = true; }, repair(m) { if (P.faults) P.faults.elec(m).f3 = false; }, fixed(m) { return !(P.faults && P.faults.elec(m).f3); } },
    { id: 'k3-drift', print: 'I:1.0', cell: 'k3', level: 3, title: 'Checkweigher out of calibration',
      call: 'The warehouse found cases on the pallets with only 5 products in them. The checkweigher has not rejected anything for a while.',
      hint: 'With nothing on the scale, WEIGHT (I:1.0) reads about 850 g instead of 0. A light case reads over 6000 g and passes. Zero (calibrate) the scale.',
      fix: { part: 'scale', action: 'calibrate' }, noLockout: true,
      inject(m) { m.sim.flt.drift = true; }, repair(m) { m.sim.flt.drift = false; } },
    { id: 'k6-tc', print: 'I:1.0', cell: 'k6', level: 3, title: 'Tunnel temperature reading low',
      call: 'Cases are coming out of the shrink tunnel with brown, burnt film.',
      hint: 'The HMI says the tunnel is at 160 °C, but a hand-held probe reads about 195 °C. The transmitter reads 35 °C low, so the program heats too much. Recalibrate the transmitter.',
      fix: { part: 'temp', action: 'recal' }, noLockout: true,
      inject(m) { m.sim.flt.tcLow = true; }, repair(m) { m.sim.flt.tcLow = false; } }
  ];
  // Inspectable parts on each machine (the 3D model has an 'inspect:<part>' spot for each, except the panel)
  const panelPart = names => ({ name: 'Control panel wiring', actions: [['rewire', 'Reconnect a loose wire']],
    look: s => s.flt.dsWire ? 'The DS_READY wire from the next machine (terminal I:0/7) has pulled out of its terminal. Its ferrule is hanging loose.' : 'All the terminal screws are tight.',
    meter: (s, m) => { const i = s.inputs(); return names.map(([n, k]) => ['PLC terminal I:0/' + k + ' ' + n, P.wiring && m ? P.wiring.volts(m, 'I:0/' + k) : V(i[k])]).concat(s.type !== 'palletizer' ? [['Handshake wire at the next machine\'s READY terminal', V(s.next() ? s.next().readyOut : !s.dsHold)]] : []); } });
  // What this line calls its items and stacks (the palletizer is reused in other plants)
  const words = s => { const l = (s.line && s.line.opts && s.line.opts.labels) || {}, items = l.items || 'cases', unit = (l.units || 'pallets').replace(/s$/, '');
    const cap = t => t[0].toUpperCase() + t.slice(1); return { items, item: l.item || 'case', unit, Items: cap(items), Unit: cap(unit) }; };
  const PARTS_BY_TYPE = {
    erector: { cups: { name: 'Forming vacuum cups', actions: [['replace', 'Replace the vacuum cups']],
        look: s => s.flt.cups ? 'Two of the four rubber cups are split. When the arm comes out you can hear air leaking, and the blank slips off.' : 'The rubber cups are soft and grip the blank firmly.',
        meter: s => [['Vacuum gauge', s.flt.cups ? '-0.15 bar (weak)' : '-0.65 bar']] },
      panel: panelPart([['START', 0], ['STOP', 1], ['CASE_EXIT', 2], ['ARM_OUT', 3], ['BLANKS_OK', 4], ['JAM_OK', 5], ['DS_READY', 7]]) },
    loader: { chute: { name: 'Product chute', actions: [['clear', 'Clear the chute']],
        look: s => s.flt.chute ? 'A product is wedged sideways across the chute. Nothing behind it can slide down.' : 'Products slide down the chute freely.',
        meter: s => [['Chute level switch PROD_OK', V(s.supply && !s.flt.chute)]] },
      panel: panelPart([['START', 0], ['STOP', 1], ['PE_LOAD', 2], ['PROD_OK', 3], ['DS_READY', 7]]) },
    weigher: { scale: { name: 'Scale load cell', actions: [['calibrate', 'Zero and calibrate the scale'], ['rerange', 'Set its 4-20 mA range'], ['replace', 'Replace the load cell']],
        look: s => (s.flt.drift ? 'The scale display reads 0.85 kg with nothing on it. The zero has drifted since the last calibration.' : 'The display reads 0.00 kg with nothing on it.') + ' ' + P.lx.rangeLook(s, 0),
        meter: (s, m) => P.lx.txRows(s, m, 0, 'Scale display').concat([['Scale display with a 5.00 kg test weight', s.flt.drift ? '5850 g' : '5000 g']]) },
      panel: panelPart([['START', 0], ['STOP', 1], ['PE_SCALE', 2], ['PE_REJ', 3], ['DS_READY', 7]]) },
    sealer: { pein: { name: 'PE_IN infeed photo-eye', actions: [['clean', 'Clean the lens'], ['realign', 'Realign'], ['replace', 'Replace the sensor']],
        look: s => s.flt.peDirty ? 'The lens is caked with cardboard dust. You can barely see the red light.' : 'The lens is clean and the beam is on the reflector.',
        meter: s => [['Sensor output', V(s.pe(0.9) && !s.flt.peDirty)]] },
      panel: panelPart([['START', 0], ['STOP', 1], ['PE_IN', 2], ['TAPE_OK', 3], ['TAPE_LOW', 4], ['JAM_OK', 5], ['DS_READY', 7]]) },
    labeler: { pad: { name: 'Label pad valve', actions: [['replace', 'Replace the valve coil']],
        look: s => s.flt.coil ? 'The coil is cold even while APPLY is on, and there is a burnt smell.' : (s.out[1] ? 'The coil is warm and the valve clicked over.' : 'The valve looks fine.'),
        meter: s => [['Coil terminals', V(s.out[1])], ['Coil resistance (power off)', s.flt.coil ? 'open circuit' : '480 Ω']] },
      panel: panelPart([['START', 0], ['STOP', 1], ['PE_LBL', 2], ['LABELS_OK', 3], ['DS_READY', 7]]) },
    wrapper: { temp: { name: 'Tunnel temperature transmitter', actions: [['recal', 'Recalibrate'], ['rerange', 'Set its 4-20 mA range'], ['replace', 'Replace the transmitter']],
        look: s => 'A hand-held probe in the tunnel reads ' + s.temp.toFixed(0) + ' °C. ' + P.lx.rangeLook(s, 0),
        meter: (s, m) => P.lx.txRows(s, m, 0).concat([['Hand-held probe', s.temp.toFixed(1) + ' °C']]) },
      barsw: { name: 'BAR_UP prox switch', actions: [['adjust', 'Adjust the switch'], ['replace', 'Replace the switch']],
        look: s => s.flt.barSw ? 'The switch bracket has slipped down. With the bar fully up there is a 10 mm gap, too far for the prox to see it.' : 'The bar sits 2 mm from the switch face when it is up.',
        meter: s => [['Switch output', V(s.bar < 0.03 && !s.flt.barSw)], ['Switch LED', s.bar < 0.03 && !s.flt.barSw ? 'On' : 'Off']] },
      panel: panelPart([['START', 0], ['STOP', 1], ['PE_SEAL', 2], ['BAR_UP', 3], ['JAM_OK', 5], ['DS_READY', 7]]) },
    palletizer: { paleye: { name: 'PAL_PRESENT photo-eye', actions: [['realign', 'Realign'], ['clean', 'Clean the lens'], ['replace', 'Replace the sensor']],
        look: s => s.flt.palEye ? 'The bracket is bent: the beam points over the pallet instead of at it. Fork marks on the guard.' : 'The beam lands on the pallet edge.',
        meter: s => [['Sensor output', V(s.pallet.state === 'in' && !s.flt.palEye)]] },
      pallet: { name: 'Pallet and stack', actions: [],
        // After a missed PLACED signal the PLC's count is behind the real stack. A real crew takes the cases off by hand.
        ops: [['unload', 'Take everything off the stack by hand', m => { const p = m.sim.pallet; if (p.state === 'in') { p.cases = 0; p.good = 0; } }, { loto: true }]],
        look: s => { const p = s.pallet, w = words(s); if (p.state !== 'in') return `The ${w.unit} conveyor is changing the ${w.unit}.`;
          return `${p.cases} of ${K.PER_PALLET} ${w.items} on the ${w.unit}.` + (p.cases >= K.PER_PALLET ? ` It is full. If the robot keeps stacking onto it, the PLC has counted fewer ${w.items} than are really there: take them off by hand, clear the dropped ${w.item}, then restart.` : ''); },
        meter: s => { const w = words(s); return [[`${w.Items} on the ${w.unit}`, `${s.pallet.state === 'in' ? s.pallet.cases : 0} of ${K.PER_PALLET}`], [`${w.Unit} conveyor`, s.out[2] ? 'Running' : 'Stopped']]; } },
      panel: panelPart([['START', 0], ['STOP', 1], ['PE_PICK', 2], ['PLACED', 3], ['PAL_PRESENT', 4], ['JAM_OK', 5]]) }
  };
  const PARTS = {}; TYPES.forEach((t, i) => { PARTS['k' + (i + 1)] = PARTS_BY_TYPE[t]; });
  // Shift helpers: line output counts as "running again"
  const counters = m => { const L = m.sim.line.stats; return { a: L.good, bad: (m.sim.jams || 0) + L.bad + L.dropped }; };
  const runningOK = (m, base) => { const c = counters(m); return c.bad <= base.bad && c.a >= base.a + 2; };
  if (root.PLCF && root.PLCF.faults) Object.assign(root.PLCF.faults.PARTS, PARTS);

  // Reword a work order for another plant that reuses this machine (the palletizer as a tray stacker or a rack loader).
  // pairs: [[regex, replacement], ...] applied to every text the player reads, rung comments and the test's result lines.
  function reword(w, pairs) {
    const f = t => typeof t === 'string' ? pairs.reduce((s, [a, b]) => s.replace(a, b), t) : t;
    const prog = p => p && Object.assign({}, p, { rungs: p.rungs.map(r => Object.assign({}, r, { comment: f(r.comment) })) });
    const o = Object.assign({}, w, { title: f(w.title), brief: f(w.brief), req: (w.req || []).map(f), learn: (w.learn || []).map(f), hints: (w.hints || []).map(f), starter: prog(w.starter), answer: prog(w.answer) });
    if (w.test && w.test.checks) { const ck = w.test.checks; o.test = Object.assign({}, w.test, { checks: s => ck(s).map(r => [r[0], f(r[1]), f(r[2])]) }); }
    return o;
  }

  const api = { PACK: { K, TYPES, NAMES, Line, Station, ioFor, program, bench, WO, machines, reword, stationTest, FAULTS, PARTS, counters, runningOK, PLAN, lineToWorld, DEFS, FEED_ITEM, IO, NAMES_ALL: NAMES, rung, ote, otl, otu, ton, runRung, ready, lights, c, cmp, base } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PLCF = Object.assign(root.PLCF || {}, api);
  if (root.PLCF && root.PLCF.PLANTS) { const p = root.PLCF.PLANTS.find(x => x.id === 'packaging'); if (p) p.built = true; }
})(typeof window !== 'undefined' ? window : globalThis);
