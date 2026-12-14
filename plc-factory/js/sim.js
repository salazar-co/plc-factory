/* PLC Factory - conveyor cell physics and field devices.
 * Pure logic: no DOM, no rendering. Coordinates in metres, conveyor runs along +x.
 */
(function (root) {
  'use strict';

  const C = {
    BELT_START: -3.1, END_STOP: 3.0, BOX: 0.45, PE_X: 2.7, JAM_X: 0.6, INFEED_X: -2.75,
    BELT_V: 0.5,           // m/s at full speed
    ACCEL: 0.35, DECEL: 0.6, // seconds to reach full speed / to coast down
    FLA: 4.0,              // motor full-load amps, overload set point
    TRIP_HEAT: 5.0,        // amp-seconds over FLA before the overload trips
    PACK_TIME: 4.0,        // seconds the packer needs per box
    FEED_EVERY: 5.0
  };

  class ConveyorCell {
    constructor() { this.reset(); }

    reset() {
      this.boxes = [];
      this.nextId = 1;
      this.speed = 0; this.beltPos = 0; this.v = 0;
      this.contactor = false;
      this.lights = [false, false, false];
      this.ol = { tripped: false, heat: 0 };
      this.current = 0;
      this.startHeld = false; this.stopHeld = false;
      this.feed = true; this.feedTimer = 2.0;
      this.packer = { box: null, t: 0, phase: 'idle' };
      this.shipped = 0; this.trips = 0;
      this.flt = {}; // breakdown faults (shift mode): jam, peMis, stopWire
      this.events = [];
    }

    peBlocked() { return this.boxes.some(b => b.state !== 'lift' && Math.abs(b.x - C.PE_X) < C.BOX / 2); }

    // Field wiring: what the PLC input terminals see.
    inputs() { return [this.startHeld, !this.stopHeld, this.peBlocked() && !this.flt.peMis, !this.ol.tripped]; }

    // Output terminals: O:0/0 pulls in K1, but the overload contact is hardwired in series with the coil.
    applyOutputs(O) {
      this.contactor = !!O[0] && !this.ol.tripped;
      this.lights = [!!O[1], !!O[2], !!O[3]];
    }

    addBox() {
      if (this.boxes.some(b => b.x - C.BOX / 2 < C.INFEED_X + C.BOX / 2 + 0.05)) return false;
      this.boxes.push({ id: this.nextId++, x: C.INFEED_X, y: 0.7, state: 'belt', still: 0, shade: Math.random() });
      return true;
    }

    resetOverload() {
      if (!this.ol.tripped) return false;
      if (this.ol.heat > C.TRIP_HEAT * 0.6) { this.events.push('Overload is still hot. Wait for it to cool, then reset.'); return false; }
      this.ol.tripped = false; return true;
    }

    step(dt) {
      // Motor: ramp up when the contactor is in, coast down when it drops out.
      if (this.contactor) this.speed = Math.min(1, this.speed + dt / C.ACCEL);
      else this.speed = Math.max(0, this.speed - dt / C.DECEL);
      const v = C.BELT_V * this.speed;
      this.v = v;
      this.beltPos += v * dt;

      // Boxes ride the belt, stop against the end stop or the box in front.
      let limit = C.END_STOP - C.BOX / 2, jammed = 0, onBelt = 0;
      if (this.flt.jam) limit = Math.min(limit, C.JAM_X); // a box wedged under the side guide
      const sorted = this.boxes.filter(b => b.state !== 'lift').sort((a, b) => b.x - a.x);
      for (const b of sorted) {
        onBelt++;
        if (b.y > 0) b.y = Math.max(0, b.y - dt * 3);
        const want = b.state === 'held' ? b.x : b.x + v * dt;
        const nx = Math.min(want, limit);
        const blocked = want > limit + 1e-9 || (b.state === 'held');
        if (blocked && v > 0.02) { b.pressed = true; jammed++; } else b.pressed = false;
        b.still = Math.abs(nx - b.x) < 1e-5 ? b.still + dt : 0;
        b.x = nx;
        limit = b.x - C.BOX;
      }
      // A held box only loads the motor if boxes are pushing into it, count it once.
      const held = sorted.find(b => b.state === 'held');
      if (held && held.pressed && !sorted.some(b => b !== held && b.pressed)) jammed--;

      // Motor current: inrush while accelerating, more load per box, a lot more when the belt slips under jammed boxes.
      if (this.contactor) {
        const inrush = (1 - this.speed) * 6;
        this.current = 2.0 + 0.12 * onBelt + 2.2 * Math.max(0, jammed) + inrush;
      } else this.current = 0;

      // Overload relay: thermal model.
      if (this.current > C.FLA) this.ol.heat += (this.current - C.FLA) * dt;
      else this.ol.heat = Math.max(0, this.ol.heat - 0.4 * dt);
      if (!this.ol.tripped && this.ol.heat >= C.TRIP_HEAT) {
        this.ol.tripped = true; this.contactor = false; this.trips++;
        this.events.push('Overload OL1 tripped. Motor current was ' + this.current.toFixed(1) + ' A, rated ' + C.FLA + ' A.');
      }

      // Packer: takes a box that has come to rest at the end of the line.
      const p = this.packer;
      if (p.phase === 'idle') {
        const cand = sorted.find(b => b.x + C.BOX / 2 > C.PE_X + 0.05 && b.still > 0.5);
        if (cand) { p.box = cand; cand.state = 'held'; p.phase = 'pack'; p.t = 0; }
      } else if (p.phase === 'pack') {
        p.t += dt;
        if (p.t >= C.PACK_TIME) { p.phase = 'lift'; p.t = 0; p.box.state = 'lift'; }
      } else if (p.phase === 'lift') {
        p.t += dt;
        p.box.y = p.t * 1.2;
        if (p.t >= 1.2) {
          this.boxes = this.boxes.filter(b => b !== p.box);
          this.shipped++; p.box = null; p.phase = 'idle';
        }
      }

      // Infeed
      if (this.feed) { this.feedTimer += dt; if (this.feedTimer >= C.FEED_EVERY && this.addBox()) this.feedTimer = 0; }
    }
  }


  /* Cell 2: pneumatic sorter. Boxes ride a short belt; a high photo-eye spots tall boxes and a
   * single-solenoid, spring-return cylinder pushes them into the reject bin. Local x runs 0..5. */
  const S2 = {
    BELT_END: 5.0, INFEED_X: 0.35, BOX: 0.45, PE_TALL: 2.3, PE_PUSH: 3.2,
    BELT_V: 0.45, ACCEL: 0.3, DECEL: 0.3,
    EXTEND_S: 0.45, RETRACT_S: 0.5, PLATE_Z0: 0.55, STROKE: 1.15,
    FEED_EVERY: 3.8, GAP: 1.6
  };
  const PATTERN = [0, 0, 1, 0, 1, 0, 0, 0, 1, 1, 0, 1];

  class SorterCell {
    constructor() { this.reset(); }
    reset() {
      this.boxes = []; this.nextId = 1; this.pi = 0;
      this.speed = 0; this.v = 0; this.beltPos = 0;
      this.contactor = false; this.sol = false; this.lights = [false, false];
      this.cyl = 0; this.air = true;
      this.startHeld = false; this.stopHeld = false;
      this.feed = true; this.feedTimer = 2.5;
      this.good = 0; this.rejected = 0; this.escaped = 0; this.wrong = 0;
      this.flt = {}; this.dumped = false; // faults: solBurnt, tallDirty. dumped = lockout air dump valve open
      this.events = [];
    }
    plateZ() { return S2.PLATE_Z0 - this.cyl * S2.STROKE; }
    onBelt(b) { return b.state === 'belt'; }
    hasAir() { return this.air && !this.dumped && !this.sfDump; } // sfDump: the safety dump valve YS1 vented the air
    peTall() { return this.boxes.some(b => this.onBelt(b) && b.tall && !(this.flt.tallDirty && b.id % 3) && b.z > -0.3 && Math.abs(b.x - S2.PE_TALL) < S2.BOX / 2); }
    pePush() { return this.boxes.some(b => this.onBelt(b) && b.z > -0.55 && Math.abs(b.x - S2.PE_PUSH) < S2.BOX / 2); }
    inputs() {
      return [this.startHeld, !this.stopHeld, this.peTall(), this.pePush(), this.cyl < 0.04, this.cyl > 0.96, this.hasAir()];
    }
    applyOutputs(O) { this.contactor = !!O[0]; this.sol = !!O[1]; this.lights = [!!O[2], !!O[3]]; }
    addBox() {
      if (this.boxes.some(b => b.state === 'belt' && b.x < S2.INFEED_X + S2.GAP)) return false;
      const tall = !!PATTERN[this.pi++ % PATTERN.length];
      this.boxes.push({ id: this.nextId++, x: S2.INFEED_X, z: 0, y: 0.6, tall, state: 'belt', t: 0, shade: Math.random() });
      return true;
    }
    toggleAir() { this.air = !this.air; this.events.push(this.air ? 'Air supply valve opened. Pressure 6 bar.' : 'Air supply valve closed. Pressure dropping to 0 bar.'); }
    step(dt) {
      if (this.contactor) this.speed = Math.min(1, this.speed + dt / S2.ACCEL); else this.speed = Math.max(0, this.speed - dt / S2.DECEL);
      const v = this.v = S2.BELT_V * this.speed; this.beltPos += v * dt;
      // Cylinder: needs air to extend, spring returns it when the solenoid drops out.
      if (this.sol && this.hasAir() && !this.flt.solBurnt) this.cyl = Math.min(1, this.cyl + dt / S2.EXTEND_S);
      else if (!(this.sol && !this.flt.solBurnt)) this.cyl = Math.max(0, this.cyl - dt / S2.RETRACT_S);
      const pz = this.plateZ();
      const belt = this.boxes.filter(b => b.state === 'belt').sort((a, b) => b.x - a.x);
      let limit = Infinity;
      for (const b of belt) {
        if (b.y > 0) b.y = Math.max(0, b.y - dt * 3);
        const onTrack = b.z > -0.3;
        let nx = b.x + v * dt;
        if (onTrack) { nx = Math.min(nx, limit); limit = nx - S2.BOX; }
        b.x = nx;
        // Pusher plate shoves anything in its path
        if (Math.abs(b.x - S2.PE_PUSH) < S2.BOX / 2 + 0.1 && b.z + S2.BOX / 2 > pz) b.z = pz - S2.BOX / 2;
        if (b.z < -0.62) {
          b.state = 'reject'; b.t = 0; this.rejected++;
          if (!b.tall) { this.wrong++; this.events.push('A good (short) box was pushed into the reject bin.'); }
        } else if (b.x > S2.BELT_END) {
          b.state = 'good'; b.t = 0;
          if (b.tall) { this.escaped++; this.events.push('A tall box got through to shipping. It should have been rejected.'); } else this.good++;
        }
      }
      for (const b of this.boxes) if (b.state !== 'belt') {
        b.t += dt;
        if (b.state === 'reject') { b.z -= dt * 0.8; b.y = -Math.min(0.55, b.t * b.t * 4); }
        else { b.x += dt * 0.5; b.y = -Math.min(0.55, b.t * b.t * 4); }
      }
      this.boxes = this.boxes.filter(b => b.state === 'belt' || b.t < 1.2);
      if (this.feed) { this.feedTimer += dt; if (this.feedTimer >= S2.FEED_EVERY && this.addBox()) this.feedTimer = 0; }
    }
  }

  /* Cell 3: palletizer. Infeed belt brings boxes to a pick point; a gantry with a vertical axis and a
   * vacuum cup stacks them 2x2 per layer, 3 layers, on a pallet that a pallet conveyor exchanges.
   * A light curtain guards the pallet area. Local x: infeed 0..3.1, pallet build position x = 4.9. */
  const S3 = {
    END_STOP: 3.1, BW: 0.48, BD: 0.38, BH: 0.3, PICK_X: 2.86, BELT_Y: 0.9, BELT_V: 0.45,
    PAL_X: 4.9, PAL_TOP: 0.39, PAL_V: 0.45, PAL_END: 7.3, PAL_SPAWN: 3.4,
    HEAD_UP: 1.9, HEAD_V: 1.3, TRAV_V: 0.8, PER_LAYER: 4, LAYERS: 3,
    FEED_EVERY: 4.0, ZONE: [3.7, 6.2, -1.1, 1.05]
  };
  class PalletizerCell {
    constructor() { this.reset(); }
    reset() {
      this.boxes = []; this.nextId = 1; this.beltPos = 0; this.v = 0;
      this.out = new Array(9).fill(false);
      this.head = { u: 0, z: S3.HEAD_UP, box: null, slot: null };
      this.pallets = [{ id: 1, x: S3.PAL_X, boxes: [] }]; this.palletId = 1;
      this.startHeld = false; this.stopHeld = false; this.resetHeld = false; this.person = false;
      this.feed = true; this.feedTimer = 3;
      this.placed = 0; this.dropped = 0; this.crashes = 0; this.conflicts = 0; this.shipped = 0; this.shippedCounts = [];
      this.unsafe = 0; this.lights = [false, false, false];
      this.flt = {}; this.dumped = false; this.holdT = 0; // faults: cupTorn, headSw
      this.events = []; this._crash = false; this._conf = false;
    }
    slotPos(k) {
      const i = k % S3.PER_LAYER, layer = Math.floor(k / S3.PER_LAYER);
      return { x: S3.PAL_X + (i % 2 ? 0.26 : -0.26), z: i < 2 ? -0.21 : 0.21, layer };
    }
    palletAt() { return this.pallets.find(p => Math.abs(p.x - S3.PAL_X) < 0.04) || null; }
    headXZ() {
      const s = this.head.slot || this.slotPos(this.palletAt() ? this.palletAt().boxes.length : 0);
      const u = this.head.u; return { x: S3.PICK_X + (s.x - S3.PICK_X) * u, z: s.z * u };
    }
    boxAtPick() { return this.boxes.find(b => b.state === 'belt' && b.x >= S3.PICK_X - 0.02) || null; }
    // Height of whatever is under the head, for the down sensor
    floorUnder() {
      const h = this.head;
      if (h.u < 0.001) { const b = this.boxAtPick(); return b ? S3.BELT_Y + S3.BH : S3.BELT_Y + 0.02; }
      if (h.u > 0.999) { const p = this.palletAt(); if (!p) return 0.05; const k = h.slot ? h.slot.k : 0; return S3.PAL_TOP + p.boxes.filter(b => b.slot % S3.PER_LAYER === k % S3.PER_LAYER).length * S3.BH; }
      return 0.05;
    }
    contactZ() { return this.floorUnder() + (this.head.box ? S3.BH : 0); }
    inputs() {
      const h = this.head;
      return [this.startHeld, !this.stopHeld, !!this.boxAtPick(), h.u < 0.001, h.u > 0.999, h.z >= S3.HEAD_UP - 0.005 && !this.flt.headSw,
        h.z <= this.contactZ() + 0.005, !!h.box, !!this.palletAt(), !this.person, this.resetHeld];
    }
    applyOutputs(O) { for (let i = 0; i < 9; i++) this.out[i] = !!O[i]; this.lights = [this.out[6], this.out[7], this.out[8]]; }
    addBox() {
      if (this.boxes.some(b => b.state === 'belt' && b.x < 0.3 + S3.BW + 0.15)) return false;
      this.boxes.push({ id: this.nextId++, x: 0.3, y: 0.6, z: 0, state: 'belt', shade: Math.random() });
      return true;
    }
    drop(b, why) { b.state = 'fall'; b.t = 0; this.dropped++; this.events.push(why); }
    step(dt) {
      const O = this.out, h = this.head;
      // Infeed belt
      const v = this.v = O[0] ? S3.BELT_V : 0; this.beltPos += v * dt;
      let limit = S3.END_STOP - S3.BW / 2;
      for (const b of this.boxes.filter(b => b.state === 'belt').sort((a, c) => c.x - a.x)) {
        if (b.y > 0) b.y = Math.max(0, b.y - dt * 3);
        b.x = Math.min(b.x + v * dt, limit); limit = b.x - S3.BW;
      }
      // Traverse axis
      const fwd = O[1], rev = O[2];
      if (fwd && rev) { if (!this._conf) { this.conflicts++; this.events.push('Traverse told to go forward and reverse at once. The drive faulted out.'); } this._conf = true; }
      else this._conf = false;
      const moving = (fwd !== rev) && !(fwd && h.u >= 1) && !(rev && h.u <= 0);
      if (moving) {
        if (h.u <= 0.001 && fwd) { const p = this.palletAt(); const k = p ? p.boxes.length : 0; h.slot = Object.assign(this.slotPos(k), { k }); }
        const s = h.slot || this.slotPos(0), len = Math.hypot(s.x - S3.PICK_X, s.z) || 1;
        h.u = Math.max(0, Math.min(1, h.u + (fwd ? 1 : -1) * S3.TRAV_V * dt / len));
        if (h.z < S3.HEAD_UP - 0.08) {
          if (!this._crash) { this.crashes++; this.events.push('Crash! The gantry moved sideways with the head down.'); if (h.box) { this.drop(h.box, 'The box was knocked off the vacuum cup.'); h.box = null; } }
          this._crash = true;
        }
      } else this._crash = false;
      // Vertical axis: driven down by O:0/3, returns up when it drops out
      const cz = this.contactZ();
      if (O[3]) h.z = Math.max(cz, h.z - S3.HEAD_V * dt); else h.z = Math.min(S3.HEAD_UP, h.z + S3.HEAD_V * dt);
      // Vacuum cup
      const vac = O[4] && !this.dumped;
      if (vac && !h.box && h.u < 0.001 && h.z <= S3.BELT_Y + S3.BH + 0.005) { const b = this.boxAtPick(); if (b) { b.state = 'held'; h.box = b; this.holdT = 0; } }
      if (h.box && this.flt.cupTorn && (this.holdT += dt) > 0.7) { this.drop(h.box, 'Vacuum lost on the way. The box dropped off the cup.'); h.box = null; }
      if (!vac && h.box) {
        const b = h.box; h.box = null;
        const p = this.palletAt();
        if (h.u > 0.999 && p && h.z <= cz + 0.01) {
          if (p.boxes.length >= S3.PER_LAYER * S3.LAYERS) this.drop(b, 'Pallet was already full. The box fell off the stack.');
          else { b.state = 'pallet'; b.slot = h.slot.k; b.pallet = p; b.ox = h.slot.x - p.x; b.z = h.slot.z; b.layer = h.slot.layer; p.boxes.push(b); this.placed++; }
        } else this.drop(b, 'The vacuum let go in mid-air. Box dropped.');
      }
      if (h.box) { const xz = this.headXZ(); h.box.x = xz.x; h.box.z = xz.z; h.box.hy = h.z - S3.BH; }
      // Pallet conveyor
      if (O[5]) {
        for (const p of this.pallets) p.x += S3.PAL_V * dt;
        const gone = this.pallets.filter(p => p.x > S3.PAL_END);
        gone.forEach(p => { this.shipped++; this.shippedCounts.push(p.boxes.length); p.boxes.forEach(b => b.state = 'gone'); });
        this.pallets = this.pallets.filter(p => p.x <= S3.PAL_END);
        if (!this.pallets.some(p => p.x < S3.PAL_X + 0.01)) {
          const last = this.pallets[0];
          if (!last || last.x > S3.PAL_X + 1.4) this.pallets.unshift({ id: ++this.palletId, x: S3.PAL_SPAWN, boxes: [] });
        }
      }
      for (const b of this.boxes) if (b.state === 'pallet') b.x = b.pallet.x + b.ox;
      for (const b of this.boxes) if (b.state === 'fall') { b.t += dt; }
      this.boxes = this.boxes.filter(b => b.state !== 'gone' && !(b.state === 'fall' && b.t > 6));
      // Safety monitor: motion commanded while someone is inside the guarded area
      if (this.person && (O[0] || moving || O[3] || O[5])) this.unsafe += dt;
      if (this.feed) { this.feedTimer += dt; if (this.feedTimer >= S3.FEED_EVERY && this.addBox()) this.feedTimer = 0; }
    }
  }

  /* Cell 4: batch mixer. A 1000 L tank with fill and drain valves, low/high level switches, an
   * overflow switch, an agitator and an immersion heater. Temperature comes in as an analog value. */
  const S4 = { CAP: 1000, LOW: 100, HIGH: 800, OVERFLOW: 950, FILL: 80, DRAIN: 110, AMBIENT: 20, HEAT: 1.5 };
  class MixerCell {
    constructor() { this.xkey = 'c4'; this.reset(); } // xkey: which transmitter ranges it has (logix.RANGES)
    reset() {
      this.level = 0; this.temp = S4.AMBIENT; this.out = new Array(8).fill(false);
      this.startHeld = false; this.stopHeld = false; this.lights = [false, false, false];
      this.agitAngle = 0; this.agitSpeed = 0;
      this.faults = { highStuck: false, leak: false };
      this.flt = {}; // shift faults: tempDead
      this.bypass = false; // manual drain bypass, opened by hand to get the level back down
      this.batches = 0; this.badBatches = 0; this.spilled = 0; this.dryAgit = 0; this.dryHeat = 0; this.fight = 0; this.maxTemp = S4.AMBIENT;
      this.mix = 0; this.mixHot = 0; this.peakLevel = 0; this.drainTemp = null; this.batchLog = [];
      this.events = []; this._ev = {};
    }
    once(key, cond, msg) { if (cond && !this._ev[key]) { this._ev[key] = true; this.events.push(msg); } if (!cond) this._ev[key] = false; }
    inputs() {
      return [this.startHeld, !this.stopHeld, this.level > S4.LOW, this.level >= S4.HIGH && !this.faults.highStuck, this.level < S4.OVERFLOW];
    }
    analog() { return [this.flt.tempDead ? -50 : Math.round(this.temp * 10) / 10]; }
    applyOutputs(O) { for (let i = 0; i < 8; i++) this.out[i] = !!O[i]; this.lights = [this.out[4], this.out[5]]; }
    addBox() { return false; }
    step(dt) {
      const O = this.out, before = this.level;
      // fresh product comes in at room temperature and mixes with what is already in the tank
      if (O[0]) { const add = S4.FILL * dt; this.temp = (this.temp * this.level + S4.AMBIENT * add) / (this.level + add); this.level += add; }
      if (O[1]) this.level = Math.max(0, this.level - S4.DRAIN * dt);
      if (this.bypass) { this.level = Math.max(0, this.level - S4.DRAIN * dt); if (this.level < S4.HIGH - 100) { this.bypass = false; this.events.push('Manual drain bypass closed: the level is back below the high mark.'); } }
      if (this.faults.leak) this.level = Math.max(0, this.level - 60 * dt);
      if (O[0] && O[1]) this.fight += dt;
      this.once('fight', O[0] && O[1], 'Fill and drain valves are both open. You are pouring product straight down the drain.');
      if (this.level > S4.CAP) { this.spilled += this.level - S4.CAP; this.level = S4.CAP; }
      this.once('spill', this.level >= S4.CAP && O[0], 'Tank is overflowing! Product is spilling onto the floor.');
      this.peakLevel = Math.max(this.peakLevel, this.level);
      // Agitator
      const turning = O[2] && !this.flt.coupling;
      this.agitSpeed += ((turning ? 1 : 0) - this.agitSpeed) * Math.min(1, dt * 2);
      this.agitAngle += this.agitSpeed * dt * 12;
      if (O[2] && this.level < S4.LOW) this.dryAgit += dt;
      this.once('dryagit', O[2] && this.level < S4.LOW, 'Agitator is running with the tank nearly empty. That wrecks the shaft seal.');
      // Heater: element sits near the bottom
      const wet = this.level > S4.LOW;
      if (O[3] && wet) this.temp += S4.HEAT * (S4.HIGH / Math.max(this.level, 200)) * (turning ? 1 : 0.5) * (this.heatFrac == null ? 1 : this.heatFrac) * dt;
      if (O[3] && !wet) this.dryHeat += dt;
      this.once('dryheat', O[3] && !wet, 'Heater is on with no liquid over the element. It will burn out.');
      this.temp -= (this.temp - S4.AMBIENT) * 0.004 * dt;
      if (this.level < 1) this.temp += (S4.AMBIENT - this.temp) * Math.min(1, dt * 0.2);
      this.maxTemp = Math.max(this.maxTemp, this.temp);
      // Batch bookkeeping: mixed while full, then drained to empty
      if (turning && this.level >= S4.HIGH - 20) { this.mix += dt; if (this.temp >= 60) this.mixHot += dt; }
      if (O[1] && this.drainTemp === null && this.level > S4.HIGH - 50) this.drainTemp = this.temp;
      if (before >= S4.LOW && this.level < S4.LOW && O[1]) {
        const rec = { peak: this.peakLevel, mix: this.mix, mixHot: this.mixHot, temp: this.drainTemp };
        this.batchLog.push(rec);
        if (rec.peak >= S4.HIGH - 20 && rec.mix >= 9.5) this.batches++; else { this.badBatches++; this.events.push('Tank drained before the batch was mixed. Bad batch.'); }
        this.mix = 0; this.mixHot = 0; this.peakLevel = 0; this.drainTemp = null;
      }
    }
  }


  /* Cell 5: box labeler. A conveyor driven by a VFD (variable frequency drive) carries boxes past a
   * photo-eye; a pneumatic tamp presses a label on each box a set time later. Two preset speeds:
   * the drive runs preset 1 (slow) or preset 2 (fast) depending on the SPD_HI output.
   * The drive has its own parameters (accel, decel, presets), fault codes and a fault relay. Local x 0..5.2. */
  const S5 = {
    INFEED_X: 0.35, BELT_END: 5.0, BOX: 0.4, PE_X: 2.0, APP_X: 2.6, BELT_V60: 0.5,
    FEED_DIST: 1.3, TAMP_OUT: 0.12, TAMP_IN: 0.15, TOL: 0.06, ROLL: 500, LOW: 60,
    FLA: 3.0, OC_AMPS: 12
  };
  const VFD_FAULTS = { 12: 'F12 HW OverCurrent', 5: 'F5 OverVoltage' };
  class LabelerCell {
    constructor() { this.reset(); }
    reset() {
      this.boxes = []; this.nextId = 1; this.beltPos = 0; this.v = 0; this.fedAt = -99;
      this.vfd = { hz: 0, amps: 0, run: false, hi: false, fault: 0, trips: 0, p: { acc: 2.0, dec: 2.0, lo: 30, hi: 60 }, ocT: 0 };
      this.out = new Array(8).fill(false); this.lights = [false, false, false];
      this.tamp = 0; this.tampHit = false; this.roll = S5.ROLL;
      this.startHeld = false; this.stopHeld = false; this.resetHeld = false;
      this.feed = true; this.dumped = false;
      this.good = 0; this.crooked = 0; this.missed = 0; this.wasted = 0; this.labeled = 0;
      this.faults = {}; this.flt = {}; this.events = []; this._ev = {}; this._rst = false;
    }
    once(key, cond, msg) { if (cond && !this._ev[key]) { this._ev[key] = true; this.events.push(msg); } if (!cond) this._ev[key] = false; }
    hasAir() { return !this.dumped && !this.sfDump; }
    jammed() { return !!(this.faults.jam || this.flt.jam); }
    peBox() { return this.boxes.some(b => b.state === 'belt' && Math.abs(b.x - S5.PE_X) < S5.BOX / 2); }
    atSpeed() { const d = this.vfd; return !d.fault && d.run && d.hz > 1 && Math.abs(d.hz - (d.hi ? d.p.hi : d.p.lo)) < 0.5; }
    inputs() {
      return [this.startHeld, !this.stopHeld, this.peBox(), !this.vfd.fault, this.atSpeed(), this.tamp < 0.05, this.roll < S5.LOW, this.resetHeld];
    }
    faultText() { return this.vfd.fault ? VFD_FAULTS[this.vfd.fault] : ''; }
    applyOutputs(O) {
      for (let i = 0; i < 8; i++) this.out[i] = !!O[i];
      this.vfd.run = this.out[0]; this.vfd.hi = this.out[1];
      if (this.out[3] && !this._rst) this.resetDrive();
      this._rst = this.out[3];
      this.lights = [this.out[4], this.out[5], this.out[6]];
    }
    resetDrive() { if (this.vfd.fault) { this.vfd.fault = 0; this.events.push('VFD1 fault reset.'); } }
    newRoll() { this.roll = S5.ROLL; this.events.push('New label roll loaded.'); }
    trip(code, why) { const d = this.vfd; if (d.fault) return; d.fault = code; d.trips++; this.events.push('VFD1 tripped: ' + VFD_FAULTS[code] + '. ' + why); }
    addBox() {
      if (this.boxes.some(b => b.state === 'belt' && b.x < S5.INFEED_X + S5.BOX + 0.2)) return false;
      this.boxes.push({ id: this.nextId++, x: S5.INFEED_X, z: 0, y: 0.5, state: 'belt', t: 0, shade: Math.random(), label: null });
      return true;
    }
    step(dt) {
      if (this.faults.lowRoll && !this._lowSet) { this.roll = 40; this._lowSet = true; }
      const d = this.vfd, p = d.p;
      // Drive: ramp toward the commanded preset; coast when faulted.
      const target = d.fault || !d.run ? 0 : (d.hi ? p.hi : p.lo);
      const up = 60 / Math.max(0.05, p.acc), down = 60 / Math.max(0.05, p.dec);
      const was = d.hz;
      if (d.fault) d.hz = Math.max(0, d.hz - 40 * dt);
      else if (d.hz < target) d.hz = Math.min(target, d.hz + up * dt);
      else d.hz = Math.max(target, d.hz - down * dt);
      const accel = d.hz > was + 1e-6, decel = d.hz < was - 1e-6 && !d.fault;
      const jam = this.jammed() && d.hz > 0.5 && !d.fault;
      d.amps = d.hz > 0.2 ? 1.6 + 1.2 * (d.hz / 60) + (accel ? 0.12 * up : 0) + (jam ? 13 : 0) : 0;
      if (d.amps > S5.OC_AMPS) { d.ocT += dt; if (d.ocT > 0.15) this.trip(12, jam ? 'Something is holding the belt.' : 'The motor drew too much current speeding up.'); } else d.ocT = 0;
      if (decel && down > 100 && d.hz > 10) this.trip(5, 'The motor pushed energy back into the drive while stopping too fast.');
      // Belt
      const v = this.v = jam ? 0 : S5.BELT_V60 * d.hz / 60;
      this.beltPos += v * dt;
      // Tamp: needs air
      const ext = this.out[2] && this.hasAir();
      const before = this.tamp;
      if (ext) this.tamp = Math.min(1, this.tamp + dt / S5.TAMP_OUT); else this.tamp = Math.max(0, this.tamp - dt / S5.TAMP_IN);
      if (before < 0.95 && this.tamp >= 0.95) {
        const b = this.boxes.find(b => b.state === 'belt' && Math.abs(b.x - S5.APP_X) < S5.BOX / 2 + 0.02);
        if (this.roll <= 0) this.once('empty', true, 'The label roll is empty. Load a new roll.');
        else {
          this.roll--;
          if (b && b.label === null) { b.label = b.x - S5.APP_X; this.labeled++; }
          else { this.wasted++; this.once('waste', true, 'The tamp fired with no box under it. A label was wasted on the belt.'); }
        }
      }
      // Boxes
      const belt = this.boxes.filter(b => b.state === 'belt').sort((a, b) => b.x - a.x);
      let limit = Infinity;
      for (const b of belt) {
        if (b.y > 0) b.y = Math.max(0, b.y - dt * 3);
        let nx = b.x + v * dt; nx = Math.min(nx, limit); limit = nx - S5.BOX - 0.02;
        // the tamp pad blocks a box while it is down
        if (this.tamp > 0.6 && b.x < S5.APP_X - S5.BOX / 2 && nx > S5.APP_X - S5.BOX / 2 - 0.01) nx = Math.min(nx, S5.APP_X - S5.BOX / 2 - 0.01);
        b.x = nx;
        if (b.x > S5.BELT_END) {
          b.state = 'out'; b.t = 0;
          if (b.label === null) { this.missed++; this.events.push('A box went out with no label.'); }
          else if (Math.abs(b.label) > S5.TOL) { this.crooked++; this.events.push(`A label went on ${Math.round(Math.abs(b.label) * 100)} cm ${b.label > 0 ? 'late (toward the back)' : 'early (toward the front)'} of where it belongs.`); }
          else this.good++;
        }
      }
      for (const b of this.boxes) if (b.state === 'out') { b.t += dt; b.x += dt * 0.5; b.y = -Math.min(0.55, b.t * b.t * 4); }
      this.boxes = this.boxes.filter(b => b.state === 'belt' || b.t < 1.2);
      // Infeed: one box per 1.3 m of belt travel, so the spacing stays the same at any speed
      if (this.feed && v > 0 && this.beltPos - this.fedAt >= S5.FEED_DIST && this.addBox()) this.fedAt = this.beltPos;
      this.once('roll', this.roll < S5.LOW && this.roll > 0, 'The label roll is running low.');
    }
  }


  /* Cell 6: shrink-wrapper. The infeed belt brings a box (already in a film sleeve) under a heated
   * sealing bar, which comes down to seal and cut the film. Then the tunnel conveyor carries it through
   * a heat tunnel that shrinks the film tight. A guard door with a safety relay protects the seal bar.
   * Local x: infeed 0..2.7, seal bar at 2.2, tunnel 3.0..5.0, exit 6.0. */
  const S6 = {
    INFEED_X: 0.35, SPLIT: 2.7, BAR_X: 2.2, PE_X: 2.4, T0: 3.0, T1: 5.0, END: 5.9, BOX: 0.4,
    V_IN: 0.45, V_TUN: 0.4, FEED_DIST: 1.25, BAR_S: 0.3,
    SEAL_MIN: 0.8, SEAL_MAX: 1.6, HOT_MIN: 150, HOT_MAX: 175, AMB: 20, HEAT: 9, LOSS: 0.02
  };
  class WrapperCell {
    constructor() { this.xkey = 'c6'; this.reset(); }
    reset() {
      this.boxes = []; this.nextId = 1; this.inPos = 0; this.tunPos = 0; this.fedAt = -99; this.v = 0;
      this.out = new Array(8).fill(false); this.lights = [false, false];
      this.bar = 0; this.temp = S6.AMB; this.maxTemp = S6.AMB; this.guardOpen = false;
      this.startHeld = false; this.stopHeld = false; this.resetHeld = false;
      this.feed = true; this.dumped = false;
      this.good = 0; this.loose = 0; this.torn = 0; this.burnt = 0; this.crushed = 0; this.sealed = 0;
      this.barWhileOpen = 0; this.runWhileOpen = 0;
      this.faults = {}; this.flt = {}; this.events = []; this._ev = {};
    }
    once(key, cond, msg) { if (cond && !this._ev[key]) { this._ev[key] = true; this.events.push(msg); } if (!cond) this._ev[key] = false; }
    hasAir() { return !this.dumped && !this.sfDump; }
    guardOK() { return !this.guardOpen && !this.flt.guardSw; }
    peSeal() { return this.boxes.some(b => b.state === 'belt' && Math.abs(b.x - S6.PE_X) < S6.BOX / 2); }
    inputs() { return [this.startHeld, !this.stopHeld, this.peSeal(), this.bar < 0.03, this.guardOK(), this.resetHeld]; }
    analog() { return [Math.round(this.temp * 10) / 10]; }
    applyOutputs(O) { for (let i = 0; i < 8; i++) this.out[i] = !!O[i]; this.lights = [this.out[4], this.out[5]]; }
    toggleGuard() { this.guardOpen = !this.guardOpen; this.events.push(this.guardOpen ? 'Guard door opened. The safety relay cut power to the seal bar and the motors.' : 'Guard door closed.'); }
    addBox() {
      if (this.boxes.some(b => b.state === 'belt' && b.x < S6.INFEED_X + S6.BOX + 0.2)) return false;
      this.boxes.push({ id: this.nextId++, x: S6.INFEED_X, z: 0, y: 0.5, state: 'belt', t: 0, shade: Math.random(), seal: null, contact: 0, heat: 0, hot: 0, wrap: 0 });
      return true;
    }
    step(dt) {
      // SR1 takes the power off the seal bar and the motors when the guard opens. In the game the safety layer (safety.js)
      // tells us what SR1 is doing (sfOn); on a bench, SR1 simply follows the guard switch.
      const O = this.out, safe = this.sfOn !== undefined ? this.sfOn : this.guardOK();
      if (!this.guardOK() && (O[0] || O[2])) this.runWhileOpen += dt;
      if (!this.guardOK() && O[1]) this.barWhileOpen += dt;
      this.once('openlive', this.guardOpen && safe && (O[0] || O[1] || O[2]), 'DANGER: the seal bar and the conveyors are live with the guard door open.');
      const inOn = O[0] && safe, tunOn = O[2] && safe;
      // Heat tunnel: heater element unless burnt out
      if (O[3] && !this.flt.heaterBurnt) this.temp += S6.HEAT * (this.heatFrac == null ? 1 : this.heatFrac) * dt;
      this.temp -= (this.temp - S6.AMB) * S6.LOSS * dt;
      this.maxTemp = Math.max(this.maxTemp, this.temp);
      // Seal bar: air cylinder, spring up
      const down = O[1] && safe && this.hasAir();
      if (down) this.bar = Math.min(1, this.bar + dt / S6.BAR_S); else this.bar = Math.max(0, this.bar - dt / S6.BAR_S);
      const vIn = inOn ? S6.V_IN : 0, vT = tunOn ? S6.V_TUN : 0; this.v = vIn;
      this.inPos += vIn * dt; this.tunPos += vT * dt;
      const belt = this.boxes.filter(b => b.state === 'belt').sort((a, b) => b.x - a.x);
      let limit = Infinity;
      for (const b of belt) {
        if (b.y > 0) b.y = Math.max(0, b.y - dt * 3);
        const v = b.x < S6.SPLIT ? vIn : vT;
        let nx = Math.min(b.x + v * dt, limit);
        // the seal bar blocks boxes when it is down
        const under = Math.abs(b.x - S6.BAR_X) < S6.BOX / 2 + 0.05;
        if (this.bar > 0.5 && !under && b.x < S6.BAR_X && nx > S6.BAR_X - S6.BOX / 2 - 0.06) nx = Math.min(nx, S6.BAR_X - S6.BOX / 2 - 0.06);
        if (this.bar > 0.9 && under) {
          if (v > 0 && !b.crush) { b.crush = true; this.crushed++; this.events.push('The seal bar came down on a moving box and crushed it.'); }
          b.contact += dt; b.seal = b.contact;
          nx = b.x; // held by the bar
        }
        limit = nx - S6.BOX - 0.02;
        b.x = nx;
        if (b.x > S6.T0 && b.x < S6.T1) { b.heat += this.temp * dt; b.hot += dt; }
        if (b.x > S6.END) {
          b.state = 'out'; b.t = 0;
          const avg = b.hot > 0 ? b.heat / b.hot : S6.AMB;
          let res = 'good';
          if (b.crush) res = 'crushed';
          else if (b.seal === null) res = 'loose';
          else if (b.seal < S6.SEAL_MIN) res = 'torn';
          else if (b.seal > S6.SEAL_MAX || avg > S6.HOT_MAX) res = 'burnt';
          else if (avg < S6.HOT_MIN) res = 'loose';
          b.wrap = res;
          if (res === 'good') this.good++;
          else if (res === 'loose') { this.loose++; this.events.push(b.seal === null ? 'A box came out with the film never sealed.' : `A box came out with loose film. The tunnel was only ${Math.round(avg)} °C.`); }
          else if (res === 'torn') { this.torn++; this.events.push(`The film tore open in the tunnel. The seal bar was only on it for ${b.seal.toFixed(1)} s.`); }
          else if (res === 'burnt') { this.burnt++; this.events.push(b.seal > S6.SEAL_MAX ? `The seal burnt through: the bar sat on the film for ${b.seal.toFixed(1)} s.` : `The film melted full of holes. The tunnel was ${Math.round(avg)} °C.`); }
        }
      }
      for (const b of this.boxes) if (b.state === 'out') { b.t += dt; b.x += dt * 0.4; b.y = -Math.min(0.55, b.t * b.t * 4); }
      this.boxes = this.boxes.filter(b => b.state === 'belt' || b.t < 1.2);
      for (const b of this.boxes) if (b.state === 'belt' && b.seal !== null && this.bar < 0.9 && b.contact > 0 && !b.sealDone) { b.sealDone = true; this.sealed++; }
      if (this.feed && vIn > 0 && this.inPos - this.fedAt >= S6.FEED_DIST && this.addBox()) this.fedAt = this.inPos;
      this.once('cold', O[0] && this.temp < 120 && this.boxes.some(b => b.state === 'belt' && b.x > S6.T0 - 0.3 && b.x < S6.T0), 'A box is going into a cold tunnel.');
    }
  }

  const api = { WrapperCell, WRAPPER: S6, LabelerCell, LABELER: S5, ConveyorCell, CELL: C, SorterCell, SORTER: S2, PalletizerCell, PALLETIZER: S3, MixerCell, MIXER: S4 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PLCF = Object.assign(root.PLCF || {}, api);
})(typeof window !== 'undefined' ? window : globalThis);
