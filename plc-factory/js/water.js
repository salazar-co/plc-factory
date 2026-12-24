/* PLC Factory - Level 4: the water treatment plant. A process plant, not a conveyor line: water flows from the
 * river intake through coagulant dosing, a settling tank, sand filters and a clear well with chlorine dosing, to the
 * high-lift pumps that keep the town's water pressure up. Each unit has its own PLC; units hand off with the same
 * READY / DS_READY handshake as the other plants ("I can take water").
 * New skills: lead/lag pumps, PID loops (new PID instruction) for dose and pressure, a filter backwash sequence,
 * and reading trends. Uses Line / Station from packaging.js, with a flow model instead of items. DOM-free.
 */
(function (root) {
  'use strict';
  const P = root.PLCF && root.PLCF.PACK ? root.PLCF : Object.assign({}, require('./plc.js'), require('./packaging.js'));
  const PK = P.PACK;
  const { c, cmp, rung, ote, otu, ton, lights } = PK;
  const otl = (cm, rows, addr, links) => rung(cm, rows, { op: 'OTL', addr, pre: 0 }, links);
  const mov = (cm, rows, addr, val) => rung(cm, rows, { op: 'MOV', addr, pre: val });
  const pid = (cm, rows, addr, pv, sp, kp, ki) => rung(cm, rows, { op: 'PID', addr, pre: sp, src: pv, kp, ki });
  const W = { PUMP: 45, DOSE_MAX: 2000, CL_MAX: 100, CW_L: 150, WELL_L: 60, HL_MAX: 3, TURB_OK: 0.5, CL_LO: 0.5, CL_HI: 2.0, P_SP: 4 };
  const TYPES = ['intake', 'coag', 'settle', 'filter', 'clearwell', 'highlift'];
  const NAMES = { intake: 'Raw water intake', coag: 'Coagulant dosing', settle: 'Settling tank', filter: 'Sand filter', clearwell: 'Clear well', highlift: 'High-lift pumps' };
  // River flow and town demand change through the "day" (a shift is 15 minutes, so a day is squeezed into minutes)
  const river = t => 42 + 14 * Math.sin(t / 70) + 5 * Math.sin(t / 23);
  const demand = t => 36 + 14 * Math.sin(t / 95 + 1) + 4 * Math.sin(t / 31);

  const base = { 'I:0/0': PK.base['I:0/0'], 'I:0/1': PK.base['I:0/1'], 'I:0/7': { tag: 'DS_READY', desc: 'Handshake relay from the next unit, ON when it can take water' }, 'I:0/15': PK.base['I:0/15'],
    'O:0/4': { tag: 'READY', desc: 'Handshake relay to the unit before, ON when this unit can take water' }, 'O:0/5': PK.base['O:0/5'], 'O:0/6': PK.base['O:0/6'], 'O:0/7': PK.base['O:0/7'], 'B3:0/0': { tag: 'RUN', desc: 'Unit in run mode' } };
  const IO = {
    intake: { 'I:0/2': { tag: 'P1_OK', desc: 'Pump 1 healthy (overload not tripped)' }, 'I:0/3': { tag: 'P2_OK', desc: 'Pump 2 healthy (overload not tripped)' }, 'I:1.0': { tag: 'WELL', desc: 'Wet well level transmitter, %' },
      'O:0/1': { tag: 'P1', desc: 'Raw water pump 1 contactor' }, 'O:0/2': { tag: 'P2', desc: 'Raw water pump 2 contactor' }, 'B3:0/1': { tag: 'CALL1', desc: 'Level high enough for one pump' }, 'B3:0/2': { tag: 'CALL2', desc: 'Level high enough for two pumps' } },
    coag: { 'I:1.0': { tag: 'DOSE', desc: 'Coagulant dose analyser (streaming current), mg/L' }, 'I:1.1': { tag: 'RAW_FLOW', desc: 'Raw water flow meter, L/s' }, 'O:0/1': { tag: 'DOSE_PUMP', desc: 'Dosing pump motor enable' }, 'O:1.0': { tag: 'DOSE_SPEED', desc: 'Dosing pump speed, %' } },
    settle: { 'I:1.0': { tag: 'BLANKET', desc: 'Sludge blanket level (ultrasonic), metres from the floor' }, 'I:1.1': { tag: 'LEVEL', desc: 'Tank level, %' }, 'O:0/1': { tag: 'SLUDGE_PUMP', desc: 'Sludge pump contactor' }, 'O:0/2': { tag: 'FLOC', desc: 'Flocculator paddle motor contactor' }, 'B3:0/2': { tag: 'FULL', desc: 'Tank too full to take more water' } },
    filter: { 'I:1.0': { tag: 'HEADLOSS', desc: 'Filter head loss (differential pressure), metres' }, 'I:1.1': { tag: 'TURB', desc: 'Filtered water turbidity, NTU' }, 'O:0/1': { tag: 'INLET', desc: 'Filter inlet valve (open = filtering)' }, 'O:0/2': { tag: 'BW_PUMP', desc: 'Backwash pump contactor' }, 'O:0/3': { tag: 'AIR', desc: 'Air scour blower contactor' },
      'B3:0/1': { tag: 'ST_SCOUR', desc: 'Backwash step 1: air scour' }, 'B3:0/2': { tag: 'ST_WASH', desc: 'Backwash step 2: water wash' } },
    clearwell: { 'I:1.0': { tag: 'LEVEL', desc: 'Clear well level, %' }, 'I:1.1': { tag: 'CL2', desc: 'Free chlorine analyser, mg/L' }, 'O:0/1': { tag: 'CL_PUMP', desc: 'Chlorine dosing pump enable' }, 'O:1.0': { tag: 'CL_SPEED', desc: 'Chlorine dosing pump speed, %' }, 'B3:0/2': { tag: 'FULL', desc: 'Clear well too full to take more water' } },
    highlift: { 'I:0/2': { tag: 'VFD_OK', desc: 'VFD healthy (not tripped)' }, 'I:1.0': { tag: 'PRESSURE', desc: 'Town main pressure, bar' }, 'I:1.1': { tag: 'CW_LEVEL', desc: 'Clear well level, % (from the clear well)' }, 'O:0/1': { tag: 'PUMP_RUN', desc: 'High-lift pump VFD run command (pump)' }, 'O:1.0': { tag: 'PUMP_SPEED', desc: 'High-lift pump speed reference to the VFD, %' }, 'B3:0/1': { tag: 'LOW_CUT', desc: 'Clear well too low: pumps held off' } }
  };
  function ioFor(t) { const io = Object.assign({}, base, IO[t]); if (t === 'intake') delete io['O:0/4']; if (t === 'highlift') delete io['I:0/7']; return io; }

  // ---------- Units (flow model) ----------
  const lag = (v, target, dt, tau) => v + (target - v) * Math.min(1, dt / tau);
  const inc = (s, key, msg) => { if (!s._ev[key]) { s._ev[key] = true; s.incidents = (s.incidents || 0) + 1; s.events.push(msg); } };
  const DEFS = {
    intake: { first: true,
      init(s) { s.well = 50; s.qOut = 0; s.incidents = 0; },
      inputs(s, I) { I[2] = !s.flt.p1trip; I[3] = !s.flt.p2trip; },
      analog(s) { return [Math.round(Math.max(0, s.well - (s.flt.level ? 40 : 0)) * 10) / 10]; },
      step(s, dt, O, air, L) {
        const q = (O[1] && !s.flt.p1trip ? W.PUMP : 0) + (O[2] && !s.flt.p2trip ? W.PUMP : 0);
        s.qOut = s.well > 1 ? q : 0; s.qIn = L.river(L.t);
        s.well = Math.max(0, Math.min(100, s.well + (s.qIn - s.qOut) * dt / W.WELL_L));
        if (s.well >= 100) inc(s, 'flood', 'The wet well is overflowing: raw water is flooding the intake building.'); else if (s.well < 90) s._ev.flood = false;
        if (q > 0 && s.well < 3) inc(s, 'dry', 'A raw water pump is running dry: the wet well is empty.'); else if (s.well > 10) s._ev.dry = false;
      },
      sound: s => ({ motor: (s.out[1] ? 0.15 : 0) + (s.out[2] ? 0.15 : 0), freq: 70, water: s.qOut ? 0.2 : 0 }) },
    coag: {
      init(s) { s.dose = 0; s.meas = 0; s.qOut = 0; },
      analog(s) { return [Math.round(s.meas * 10) / 10, Math.round((s.qIn || 0) * 10) / 10]; },
      step(s, dt, O, air, L) {
        s.qIn = s.prev() ? s.prev().qOut : L.feed(L.t); s.qOut = s.qIn;
        const rate = O[1] && !s.flt.airlock ? (s.ao[0] || 0) / 100 * W.DOSE_MAX : 0;
        s.dose = s.qIn > 1 ? rate / s.qIn : 0;
        s.meas = lag(s.meas, s.dose, dt, 3);
      },
      sound: s => ({ motor: s.out[1] ? 0.08 : 0, freq: 120, water: s.qIn ? 0.12 : 0 }) },
    settle: {
      init(s) { s.level = 50; s.blanket = 0.5; s.turb = 2; s.qOut = 0; s.dose = 20; s.incidents = 0; },
      analog(s) { return [Math.round(Math.max(0, s.blanket - (s.flt.blanketSensor ? 1.0 : 0)) * 100) / 100, Math.round(s.level * 10) / 10]; },
      step(s, dt, O, air, L) {
        const up = s.prev(); s.qIn = up ? up.qOut : L.feed(L.t); const dose = up ? up.dose : L.feedDose(L.t);
        const open = s.next() ? s.next().accepting : !s.dsHold;
        s.qOut = open ? 90 * s.level / 100 : 0;
        s.level = Math.max(0, Math.min(100, s.level + (s.qIn - s.qOut) * dt / 600));
        if (s.level >= 100) inc(s, 'over', 'The settling tank is overflowing.'); else if (s.level < 92) s._ev.over = false;
        s.blanket += s.qIn * 0.00016 * dt - (O[1] && !s.flt.sludge ? 0.03 * dt : 0); s.blanket = Math.max(0.2, Math.min(3, s.blanket));
        const doseOk = dose >= 15 && dose <= 26;
        let t = doseOk ? 2 : dose < 15 ? 12 : 6;
        if (!O[2]) t += 6;
        if (s.blanket > 2) { t += 25; s.once('carry', true, 'Sludge is carrying over the weirs: the blanket is too high.'); } else s._ev.carry = false;
        if (s.qIn > 1) s.turb = lag(s.turb, t, dt, 8);
      },
      sound: s => ({ motor: (s.out[1] ? 0.1 : 0) + (s.out[2] ? 0.08 : 0), freq: 60, water: 0.1 }) },
    filter: {
      init(s) { s.hl = 0.6; s.turbOut = 0.05; s.meas = 0.05; s.accepting = true; s.qOut = 0; s.scourT = 0; s.washT = 0; s.incidents = 0; },
      analog(s) { return [Math.round(s.hl * 100) / 100, Math.round((s.meas + (s.flt.turbLens ? 0.4 : 0)) * 100) / 100]; },
      step(s, dt, O, air, L) {
        const up = s.prev(); s.qIn = up ? up.qOut : L.feed(L.t); const tin = up ? up.turb : L.feedTurb(L.t);
        const low = !!L.air && s.weakAir(); // its spring shuts the valve when the air is too low to hold it open
        if (low && O[1]) s.once('spring', true, `Only ${s.airBar().toFixed(1)} bar at the filter: the inlet valve's spring has shut it. No water gets through.`); else if (!low) s._ev.spring = false;
        const inlet = O[1] && !s.flt.valve && !low;
        s.accepting = inlet;
        s.qOut = inlet ? s.qIn : 0;
        if (inlet) s.hl += s.qIn * 0.00045 * dt;
        if (O[3]) s.scourT += dt; else if (!O[2]) s.scourT = Math.max(0, s.scourT - dt * 0.2);
        if (O[2]) { s.washT += dt; s.hl -= (s.scourT >= 3 ? 0.25 : 0.12) * dt; s.hl = Math.max(s.scourT >= 3 ? 0.4 : 1.2, s.hl); }
        else if (s.washT > 0) { s.turbOut = tin * 0.03; s.meas = s.turbOut; s.events.push(`Backwash done: head loss back to ${s.hl.toFixed(1)} m.${s.scourT < 3 ? ' Without an air scour first the sand stays dirty.' : ''}`); s.washT = 0; s.scourT = 0; }
        if (O[2] && inlet) inc(s, 'bwin', 'The backwash pump ran with the inlet open: dirty wash water went into the clear well.'); else if (!O[2]) s._ev.bwin = false;
        let t = tin * 0.03;
        if (s.hl > W.HL_MAX) { t = tin * 0.4; s.once('brk', true, 'Filter breakthrough: the head loss is so high that dirt is being pushed through the sand.'); } else s._ev.brk = false;
        if (O[2] && inlet) t = Math.max(t, 5);
        s.turbOut = inlet ? t : s.turbOut; s.meas = lag(s.meas, s.turbOut, dt, 4); s.turb = s.turbOut;
      },
      sound: s => ({ motor: (s.out[2] ? 0.18 : 0) + (s.out[3] ? 0.15 : 0), freq: 75, water: s.qOut ? 0.1 : 0, hiss: s.out[3] ? 0.15 : 0 }) },
    clearwell: {
      init(s) { s.level = 60; s.cl = 1.0; s.meas = 1.0; s.turb = 0.1; s.qOut = 0; s.badT = 0; },
      analog(s) { return [Math.round(s.level * 10) / 10, s.flt.reagent ? 0 : Math.round(s.meas * 100) / 100]; },
      step(s, dt, O, air, L) {
        const up = s.prev(); s.qIn = up ? up.qOut : L.feed(L.t); const tin = up ? up.turb : 0.06;
        const n = s.next(); s.qOut = n ? n.qOut : (s.level > 2 ? L.sink(L.t) : 0);
        // chlorine is dosed at the well inlet; the analyser samples the outlet of the contact baffles (about 20 s later)
        const rate = O[1] ? (s.ao[0] || 0) / 100 * W.CL_MAX : 0, cin = s.qIn > 1 ? rate / s.qIn : s.cl;
        s.cl = Math.max(0, lag(s.cl, Math.max(0, cin - 0.08), dt, 20));
        s.turb = lag(s.turb, s.qIn > 1 ? tin : s.turb, dt, 25);
        s.level = Math.max(0, Math.min(100, s.level + (s.qIn - s.qOut) * dt / W.CW_L));
        s.meas = lag(s.meas, s.cl, dt, 6);
        s.ok = s.turb < W.TURB_OK && s.cl >= W.CL_LO && s.cl <= W.CL_HI;
        s.once('lowcl', s.cl < W.CL_LO - 0.05, 'Chlorine in the clear well is too low: the water is not safely disinfected.');
        s.once('highcl', s.cl > W.CL_HI + 0.1, 'Chlorine in the clear well is too high: customers will complain about the taste.');
        s.once('turb', s.turb > W.TURB_OK, 'The clear well water is cloudy: turbidity is over 0.5 NTU.');
        if (!n) { if (s.ok) L.stats.good += s.qOut * dt / 1000; else L.stats.badWater += s.qOut * dt / 1000; L.stats.demand += L.sink(L.t) * dt / 1000; }
      },
      sound: s => ({ motor: s.out[1] ? 0.06 : 0, freq: 130, water: 0.12 }) },
    highlift: {
      init(s) { s.p = 4; s.qOut = 0; s.speed = 0; s.incidents = 0; s.lowT = 0; s.highT = 0; s.runT = 0; s.cwLevel = 60; },
      inputs(s, I) { I[2] = !s.flt.vfd; },
      analog(s) { const cw = s.prev() ? s.prev().level : s.cwLevel; return [Math.round(Math.max(0, s.p - (s.flt.ps ? 1.8 : 0)) * 100) / 100, Math.round(cw * 10) / 10]; },
      step(s, dt, O, air, L) {
        const cwSrc = s.prev(), cw = cwSrc ? cwSrc.level : s.cwLevel;
        const run = O[1] && !s.flt.vfd;
        s.speed = run ? lag(s.speed, s.ao[0] || 0, dt, 1.5) : lag(s.speed, 0, dt, 1);
        s.qIn = cw > 2 ? 99 : 0;
        const D = L.sink(L.t), q = cw > 1 ? 90 * s.speed / 100 * Math.max(0, 1 - Math.max(0, s.p - 2) / 8) : 0;
        if (run && cw < 2) inc(s, 'dry', 'The high-lift pump is running dry: the clear well is empty.'); else if (cw > 8) s._ev.dry = false;
        s.qOut = q;
        const used = D * Math.sqrt(Math.max(0, s.p) / W.P_SP);
        s.p = Math.max(0, s.p + (q - used) * 0.03 * dt);
        if (!cwSrc) s.cwLevel = Math.max(0, s.cwLevel + (L.feed(L.t) - q) * dt / W.CW_L);
        if (L.t > 20 && O[1]) { s.runT += dt; if (s.p < 3.5) s.lowT += dt; if (s.p > 4.6) s.highT += dt; }
        s.once('plow', s.p < 2.5, 'Town pressure is low: customers on the hill have no water.');
        s.once('phigh', s.p > 5.5, 'Town pressure is too high: risk of burst mains.');
        if (cwSrc) { const okw = cwSrc.ok; if (okw) L.stats.good += used * dt / 1000; else L.stats.badWater += used * dt / 1000; L.stats.demand += D * dt / 1000; }
      },
      sound: s => ({ motor: s.speed / 100 * 0.25, freq: 60 + s.speed * 0.6, water: s.qOut ? 0.15 : 0 }) }
  };

  Object.assign(PK.DEFS, DEFS);
  // A unit is a Station with no conveyor: it moves water, not items
  class Unit extends PK.Station {
    lineState() {
      if (!this.out.slice(1, 4).some(Boolean) && !this.dsReady()) return this.idx < this.line.stations.length - 1 ? 'blocked' : null;
      if (this.idx < this.line.stations.length - 1 && !this.dsReady()) return 'blocked';
      if (this.idx > 0 && (this.qIn || 0) < 1) return 'starved';
      return null;
    }
    step(dt) {
      const O = this.out, L = this.line;
      this.v = O.slice(1, 4).some(Boolean) || (this.ao[0] > 0) ? 1 : 0; this.beltPos = 0;
      if (this.idx === 0 && L.stats.start === null && this.v) L.stats.start = L.t;
      this.def.step(this, dt, O, this.hasAir(), L);
      if (this.idx === L.stations.length - 1) L.move(dt);
    }
    pe() { return false; }
  }
  class Process extends PK.Line {
    constructor(types, opts) {
      super(types, opts);
      this.stations.forEach(s => Object.setPrototypeOf(s, Unit.prototype));
      this.stats.badWater = 0; this.stats.demand = 0;
    }
    river(t) { return this.opts.river ? this.opts.river(t) : river(t); }
    feed(t) { return this.opts.feed ? this.opts.feed(t) : 45; }
    feedDose(t) { return this.opts.feedDose ? this.opts.feedDose(t) : 20; }
    feedTurb(t) { return this.opts.feedTurb ? this.opts.feedTurb(t) : 2; }
    sink(t) { return this.opts.sink ? this.opts.sink(t) : demand(t); }
    move(dt) { this.t += dt; if (this.air) this.air.step(dt, this); } // (the plant's own compressed air, site.js)
    goodCase() { return false; }
    oee() { const st = this.stats, run = st.start === null ? 0 : this.t - st.start; return { run, good: Math.round(st.good), ideal: st.demand, oee: st.demand > 1 ? Math.min(1, st.good / st.demand) : 0 }; }
  }

  // ---------- Known-good programs ----------
  const runRung = () => PK.runRung(false);
  const readyIf = rows => ote('Tell the unit before: I can take water', rows, 'O:0/4');
  function program(type, o) {
    o = o || {}; const R = [];
    if (type === 'intake') {
      R.push(runRung());
      if (o.single) {
        R.push(otl('Wet well above 60%: call the pump', [[c('XIC', 'B3:0/0'), cmp('GRT', 'I:1.0', 60)]], 'B3:0/1'));
        R.push(otu('Below 30%: stop', [[cmp('LES', 'I:1.0', 30)], [c('XIO', 'B3:0/0')]], 'B3:0/1', [[0, 0], [0, 1]]));
        R.push(ote('Pump 1', [[c('XIC', 'B3:0/1'), c('XIC', 'I:0/7')]], 'O:0/1'));
      } else {
        R.push(otl('Above 60%: call one pump', [[c('XIC', 'B3:0/0'), cmp('GRT', 'I:1.0', 60)]], 'B3:0/1'));
        R.push(otu('Below 30%: no pumps', [[cmp('LES', 'I:1.0', 30)], [c('XIO', 'B3:0/0')]], 'B3:0/1', [[0, 0], [0, 1]]));
        R.push(otl('Above 85%: call the second pump', [[c('XIC', 'B3:0/0'), cmp('GRT', 'I:1.0', 85)]], 'B3:0/2'));
        R.push(otu('Below 50%: one pump is enough', [[cmp('LES', 'I:1.0', 50)], [c('XIO', 'B3:0/0')]], 'B3:0/2', [[0, 0], [0, 1]]));
        R.push(ote('Pump 1 (lead)', [[c('XIC', 'B3:0/1'), c('XIC', 'I:0/2'), c('XIC', 'I:0/7')]], 'O:0/1'));
        R.push(ote('Pump 2: lag, or stand in when pump 1 has tripped', [[c('XIC', 'B3:0/2'), c('XIC', 'I:0/3'), c('XIC', 'I:0/7')], [c('XIC', 'B3:0/1'), c('XIO', 'I:0/2')]], 'O:0/2', [[0, 0], [0, 2]]));
      }
      R.push(ote('Green: running', [[c('XIC', 'B3:0/0')]], 'O:0/5'));
      R.push(ote('Amber: dosing not ready', [[c('XIC', 'B3:0/0'), c('XIO', 'I:0/7')]], 'O:0/6'));
      R.push(ote('Red: a pump has tripped', [[c('XIO', 'I:0/2')], [c('XIO', 'I:0/3')]], 'O:0/7', [[0, 0], [0, 1]]));
    }
    if (type === 'coag') {
      R.push(runRung());
      R.push(ote('Dosing pump enabled while running and water is flowing', [[c('XIC', 'B3:0/0'), cmp('GRT', 'I:1.1', 2)]], 'O:0/1'));
      if (o.fixed) R.push(mov('Dosing pump at a fixed 45%', [[c('XIC', 'O:0/1')]], 'O:1.0', 45));
      else R.push(pid('PID: hold the dose at 20 mg/L', [[c('XIC', 'O:0/1')]], 'O:1.0', 'I:1.0', 20, 1.5, 3));
      R.push(readyIf([[c('XIC', 'B3:0/0'), c('XIC', 'I:0/7')]]));
      R.push(...lights(false));
    }
    if (type === 'settle') {
      R.push(runRung());
      R.push(ote('Flocculator runs while running', [[c('XIC', 'B3:0/0')]], 'O:0/2'));
      if (o.timed) {
        R.push(ton('Desludge every 60 s', [[c('XIC', 'B3:0/0'), c('XIO', 'T4:0/DN')]], 'T4:0', 60000));
        R.push(otl('Desludge', [[c('XIC', 'T4:0/DN')]], 'B3:0/1'));
        R.push(ton('for 5 s', [[c('XIC', 'B3:0/1')]], 'T4:1', 5000));
        R.push(otu('Stop desludging', [[c('XIC', 'T4:1/DN')]], 'B3:0/1'));
        R.push(ote('Sludge pump', [[c('XIC', 'B3:0/1')]], 'O:0/1'));
      } else {
        R.push(otl('Sludge pump on above 1.2 m', [[c('XIC', 'B3:0/0'), cmp('GRT', 'I:1.0', 1.2)]], 'O:0/1'));
        R.push(otu('Sludge pump off below 0.6 m or when stopped', [[cmp('LES', 'I:1.0', 0.6)], [c('XIO', 'B3:0/0')]], 'O:0/1', [[0, 0], [0, 1]]));
      }
      R.push(otl('Tank getting full: stop taking water above 90%', [[cmp('GRT', 'I:1.1', 90)]], 'B3:0/2'));
      R.push(otu('Room again below 80%', [[cmp('LES', 'I:1.1', 80)]], 'B3:0/2'));
      R.push(readyIf([[c('XIC', 'B3:0/0'), c('XIO', 'B3:0/2')]]));
      R.push(...lights(false, [c('XIC', 'B3:0/0'), c('XIC', 'B3:0/2')]));
    }
    if (type === 'filter') {
      R.push(runRung());
      if (o.timed) {
        R.push(ton('Backwash every 150 s', [[c('XIC', 'B3:0/0'), c('XIO', 'T4:2/DN')]], 'T4:2', 150000));
        R.push(otl('Start backwash', [[c('XIC', 'T4:2/DN')]], 'B3:0/2'));
        R.push(ote('Inlet open while running', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/7')]], 'O:0/1'));
      } else {
        R.push(otl('Head loss over 2.5 m or turbidity over 0.3 NTU: start a backwash', [[c('XIC', 'B3:0/0'), c('XIO', 'B3:0/1'), c('XIO', 'B3:0/2'), cmp('GRT', 'I:1.0', 2.5)], [null, null, null, cmp('GRT', 'I:1.1', 0.3)]], 'B3:0/1', [[0, 3], [0, 4]]));
        R.push(ote('Inlet open while filtering (not backwashing)', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/7'), c('XIO', 'B3:0/1'), c('XIO', 'B3:0/2')]], 'O:0/1'));
        R.push(ote('Step 1: air scour (holds while stopped)', [[c('XIC', 'B3:0/1'), c('XIC', 'B3:0/0')]], 'O:0/3'));
        R.push(ton('Air scour for 4 s', [[c('XIC', 'B3:0/1'), c('XIC', 'B3:0/0')]], 'T4:0', 4000));
        R.push(otl('Go to step 2', [[c('XIC', 'T4:0/DN')]], 'B3:0/2'));
        R.push(otu('Leave step 1', [[c('XIC', 'B3:0/2')]], 'B3:0/1'));
      }
      // the sequence holds its step while the filter is stopped (a safety stop drops RUN), so nothing restarts on RESET
      R.push(ote('Step 2: backwash pump (holds while stopped)', [[c('XIC', 'B3:0/2'), c('XIC', 'B3:0/0')]], 'O:0/2'));
      R.push(ton('Backwash for 10 s', [[c('XIC', 'B3:0/2'), c('XIC', 'B3:0/0')]], 'T4:1', 10000));
      R.push(otu('Backwash done', [[c('XIC', 'T4:1/DN')]], 'B3:0/2'));
      R.push(readyIf([[c('XIC', 'O:0/1')]]));
      R.push(...lights(false, [c('XIC', 'B3:0/0'), c('XIO', 'O:0/1')]));
    }
    if (type === 'clearwell') {
      R.push(runRung());
      R.push(ote('Chlorine pump enabled while running', [[c('XIC', 'B3:0/0')]], 'O:0/1'));
      if (o.fixed) R.push(mov('Chlorine pump at a fixed 20%', [[c('XIC', 'O:0/1')]], 'O:1.0', 20));
      else R.push(pid('PID: hold free chlorine at 1.0 mg/L', [[c('XIC', 'O:0/1')]], 'O:1.0', 'I:1.1', 1.0, 30, 2));
      R.push(otl('Clear well full above 95%', [[cmp('GRT', 'I:1.0', 95)]], 'B3:0/2'));
      R.push(otu('Room again below 85%', [[cmp('LES', 'I:1.0', 85)]], 'B3:0/2'));
      R.push(readyIf([[c('XIC', 'B3:0/0'), c('XIO', 'B3:0/2')]]));
      R.push(...lights(false, [c('XIC', 'B3:0/0'), c('XIC', 'B3:0/2')]));
    }
    if (type === 'highlift') {
      R.push(runRung());
      if (o.fixed) {
        R.push(ote('Pump runs while running', [[c('XIC', 'B3:0/0')]], 'O:0/1'));
        R.push(mov('Fixed speed 60%', [[c('XIC', 'O:0/1')]], 'O:1.0', 60));
      } else {
        R.push(otl('Clear well below 10%: hold the pumps off', [[cmp('LES', 'I:1.1', 10)]], 'B3:0/1'));
        R.push(otu('Back above 20%', [[cmp('GRT', 'I:1.1', 20)]], 'B3:0/1'));
        R.push(ote('Pump runs while running and the clear well has water', [[c('XIC', 'B3:0/0'), c('XIO', 'B3:0/1')]], 'O:0/1'));
        R.push(pid('PID: hold the town pressure at 4.0 bar', [[c('XIC', 'O:0/1')]], 'O:1.0', 'I:1.0', 4.0, 25, 8));
      }
      R.push(ote('Tell the clear well: pumping', [[c('XIC', 'B3:0/0')]], 'O:0/4'));
      R.push(ote('Green: running', [[c('XIC', 'B3:0/0')]], 'O:0/5'));
      R.push(ote('Amber: low clear well', [[c('XIC', 'B3:0/1')]], 'O:0/6'));
      R.push(ote('Red: VFD tripped', [[c('XIO', 'I:0/2')]], 'O:0/7'));
    }
    return P.lx.withScaling({ version: 1, rungs: R }, type, ioFor(type)); // analog machines start with their CPT scaling rungs
  }

  // ---------- Test benches: one unit with the rest of the plant simulated ----------
  function bench(type, opts) {
    opts = opts || {};
    return class Bench { constructor() { const L = new Process([type], Object.assign({ gap: 0 }, opts)); const s = L.stations[0]; s.dsHold = false; s.bench = L; return s; } };
  }
  const startOnly = [{ t: 0.5, set: { 0: true } }, { t: 0.8, set: { 0: false } }];
  const watchCl = (s, t, O, log) => { if (t > 60) { log.n = (log.n || 0) + 1; if (s.cl < W.CL_LO || s.cl > W.CL_HI) log.bad = (log.bad || 0) + 1; } };
  const watchDose = (s, t, O, log) => { if (t > 30 && s.qIn > 5) { log.n = (log.n || 0) + 1; if (s.dose < 16 || s.dose > 24) log.bad = (log.bad || 0) + 1; } };
  const WO = {
    intake: [{ id: 'w1a', num: 'WO-10101', title: 'Lead/lag raw water pumps', from: 'Operations',
      brief: 'The intake has two raw water pumps but the program only ever runs pump 1. When the river is high, one pump cannot keep up and the wet well floods; when pump 1 trips, nothing pumps at all. Run pump 1 as the lead pump and pump 2 as the lag: lag starts above 85% and stops below 50%. If pump 1 has tripped, pump 2 must take over.',
      req: ['CALL1 (B3:0/1): on above 60%, off below 30%. CALL2 (B3:0/2): on above 85%, off below 50%.', 'P1 = CALL1 and P1_OK. P2 = CALL2 and P2_OK, or CALL1 with pump 1 tripped.', 'No flooding and no pump running dry, even when pump 1 trips.'],
      learn: ['Lead/lag is how almost every pumping station runs: one pump does the normal work, the second helps at high demand and stands in when the first fails. Real stations also swap which pump leads every day so both wear evenly.', 'Watch the WELL trend on the HMI: the level saw-tooths between the start and stop points. That is on/off level control.'],
      hints: ['Add CALL2 rungs like CALL1, with 85 and 50.', 'Pump 2 rung: CALL2, P2_OK, DS_READY, with a branch around CALL2: CALL1, XIO P1_OK.'],
      starter: program('intake', { single: true }), answer: program('intake'),
      test: { kind: 'run', seconds: 200, script: startOnly.concat([{ t: 120, prop: { flt: { p1trip: true } } }]),
        checks: s => [[s.incidents === 0, 'No flooding and no dry running', s._ev.flood ? 'The wet well flooded.' : 'A pump ran dry.'], [s.well < 99, `Wet well at ${Math.round(s.well)}% at the end`, 'The wet well ended full.']] } }],
    coag: [{ id: 'w2a', num: 'WO-10201', title: 'Flow-paced coagulant dose with a PID loop', from: 'Process chemist',
      brief: 'The coagulant pump runs at a fixed 45%. When the raw water flow goes up the dose (mg per litre) goes down, and the floc stops forming; when the flow drops the plant wastes expensive chemical. Use the new PID instruction: measure the dose with the analyser (DOSE, I:1.0), set point 20 mg/L, and let the loop set DOSE_SPEED.',
      req: ['PID on O:1.0 DOSE_SPEED, PV DOSE (I:1.0), SP 20.', 'Kp about 1.5, Ki about 3 (tune it).', 'Dose between 16 and 24 mg/L at least 90% of the time while the flow swings.'],
      learn: ['PID: the output is Kp × error plus the integral of Ki × error. The P part reacts at once; the I part keeps pushing until the error is gone. With P alone the dose would always sit a little under 20.', 'Tuning: raise Kp until it reacts quickly, then add Ki until it settles on the set point without swinging. Too much of either and the trend oscillates.'],
      hints: ['Replace the MOV rung with a PID: tap the output, choose "Control loop", PV DOSE, SP 20, Kp 1.5, Ki 3.'],
      starter: program('coag', { fixed: true }), answer: program('coag'),
      test: { kind: 'run', seconds: 240, script: startOnly, watch: watchDose, feed: t => 45 + 15 * Math.sin(t / 25),
        checks: (s, log) => { const f = log.n ? 1 - (log.bad || 0) / log.n : 0; return [[f >= 0.9, `Dose in range ${Math.round(f * 100)}% of the time`, `The dose was in range only ${Math.round(f * 100)}% of the time.`]]; } } }],
    settle: [{ id: 'w3a', num: 'WO-10301', title: 'Desludge on blanket level', from: 'Operations',
      brief: 'The sludge pump runs for 5 s every minute. On a dirty river day that is not enough: the sludge blanket rises over 2 m and sludge carries over the weirs onto the filters. Desludge on the blanket level instead: sludge pump on above 1.2 m, off below 0.6 m.',
      req: ['OTL SLUDGE_PUMP when BLANKET > 1.2 m; OTU when BLANKET < 0.6 m or not running.', 'Blanket never over 2 m.'],
      learn: ['The ultrasonic blanket detector looks down through the water and sees where the sludge starts. Controlling on a measurement instead of a clock makes the plant cope with whatever the river brings.'],
      hints: ['Delete the timer rungs. Rung: RUN, GRT BLANKET 1.2 to OTL SLUDGE_PUMP. Rung: LES BLANKET 0.6 (branch XIO RUN) to OTU SLUDGE_PUMP.'],
      starter: program('settle', { timed: true }), answer: program('settle'),
      test: { kind: 'run', seconds: 300, script: startOnly, feed: () => 60, watch: (s, t, O, log) => { log.max = Math.max(log.max || 0, s.blanket); },
        checks: (s, log) => [[log.max <= 2, `Blanket peaked at ${log.max.toFixed(2)} m`, `The blanket reached ${log.max.toFixed(2)} m: sludge carried over.`]] } }],
    filter: [{ id: 'w4a', num: 'WO-10401', title: 'Backwash on head loss, with an air scour', from: 'Process engineer',
      brief: 'The filter backwashes every 150 s by the clock, without closing the inlet and without an air scour. At high flow the head loss passes 3 m before the timer comes round and dirt breaks through; and washing with the inlet open sends dirty water to the clear well. Start a backwash when HEADLOSS > 2.5 m or TURB > 0.3 NTU: close the inlet, air scour 4 s, then backwash pump 10 s, then back to filtering.',
      req: ['Steps ST_SCOUR (B3:0/1) and ST_WASH (B3:0/2).', 'INLET only while filtering (no step on).', 'Start on HEADLOSS > 2.5 or TURB > 0.3.', 'No breakthrough and no wash with the inlet open.'],
      learn: ['A backwash pushes clean water up through the sand to lift the dirt out. Scouring with air first breaks up the mud balls; without it the sand stays dirty and the next run is short.', 'While one filter washes, a real plant has several others still running. Here the settling tank has to hold the water for 14 s, so watch its level.'],
      hints: ['Delete the timer rungs. Rung: RUN, XIO ST_SCOUR, XIO ST_WASH, GRT HEADLOSS 2.5 (branch GRT TURB 0.3) to OTL ST_SCOUR.', 'INLET rung: add XIO ST_SCOUR, XIO ST_WASH. AIR = ST_SCOUR; TON T4:0 4000; DN: OTL ST_WASH; ST_WASH: OTU ST_SCOUR.'],
      starter: program('filter', { timed: true }), answer: program('filter'),
      test: { kind: 'run', seconds: 400, script: startOnly, feed: () => 55, watch: (s, t, O, log) => { log.max = Math.max(log.max || 0, s.hl); },
        checks: (s, log) => [[(s.incidents || 0) === 0, 'Never washed with the inlet open', 'The backwash pump ran with the inlet open.'], [log.max <= W.HL_MAX, `Head loss peaked at ${log.max.toFixed(2)} m`, `The head loss reached ${log.max.toFixed(2)} m: breakthrough.`], [s.hl < 2.6, 'Filter clean at the end', 'The filter ended dirty.']] } }],
    clearwell: [{ id: 'w5a', num: 'WO-10501', title: 'Hold free chlorine at 1.0 mg/L', from: 'Water quality',
      brief: 'The chlorine pump runs at a fixed 20%. As the flow and the water change through the day, free chlorine in the clear well drifts below 0.5 mg/L (not safe) or above 2.0 (bad taste). Use a PID on the chlorine analyser (CL2, I:1.1) with a set point of 1.0 mg/L.',
      req: ['PID on O:1.0 CL_SPEED, PV CL2 (I:1.1), SP 1.0.', 'Free chlorine between 0.5 and 2.0 mg/L at least 95% of the time after the first minute.'],
      learn: ['Chlorine is slow: it takes time to mix through the well and the analyser lags behind. Slow processes need a gentle integral, or the loop overshoots and swings.', 'Open the trend on the clear well HMI while it settles.'],
      hints: ['Replace the MOV rung: PID, PV CL2, SP 1.0, Kp 30, Ki 2.'],
      starter: program('clearwell', { fixed: true }), answer: program('clearwell'),
      test: { kind: 'run', seconds: 300, script: startOnly, watch: watchCl, feed: t => 45 + 18 * Math.sin(t / 30), sink: t => 45 + 18 * Math.sin(t / 30),
        checks: (s, log) => { const f = log.n ? 1 - (log.bad || 0) / log.n : 0; return [[f >= 0.95, `Chlorine in range ${Math.round(f * 100)}% of the time`, `Chlorine was in range only ${Math.round(f * 100)}% of the time (now ${s.cl.toFixed(2)} mg/L).`]]; } } }],
    highlift: [{ id: 'w6a', num: 'WO-10601', title: 'Constant town pressure, and protect the pumps', from: 'Network manager',
      brief: 'The high-lift pump runs at a fixed speed, so the town pressure swings with demand: too low at the morning peak, too high at night. And it keeps running when the clear well is empty. Use a PID on PRESSURE with a set point of 4.0 bar to set the pump speed, and hold the pump off when the clear well is below 10% until it is back above 20%.',
      req: ['PID on O:1.0 PUMP_SPEED, PV PRESSURE, SP 4.0.', 'LOW_CUT (B3:0/1): on below 10%, off above 20%; no PUMP_RUN while LOW_CUT.', 'Pressure between 3.5 and 4.6 bar 90% of the time; never run dry.'],
      learn: ['Variable-speed pumps on a pressure loop are how most towns get steady water pressure. The VFD saves a lot of energy compared to throttling a valve.', 'Low-level protection must override the PID: a pump that runs dry burns its seal in minutes.'],
      hints: ['Replace the MOV with a PID: PV PRESSURE, SP 4.0, Kp 25, Ki 8.', 'Rungs: LES CW_LEVEL 10 to OTL LOW_CUT; GRT CW_LEVEL 20 to OTU LOW_CUT. Add XIO LOW_CUT to the PUMP_RUN rung.'],
      starter: program('highlift', { fixed: true }), answer: program('highlift'),
      test: { kind: 'run', seconds: 300, script: startOnly.concat([{ t: 200, prop: { cwLevel: 12 } }]), feed: () => 30,
        checks: s => { const f = s.runT ? 1 - (s.lowT + s.highT) / s.runT : 0; return [[f >= 0.9, `Pressure in range ${Math.round(f * 100)}% of the time`, `Pressure was in range only ${Math.round(f * 100)}% of the time.`], [(s.incidents || 0) === 0, 'Never ran dry', 'The pump ran dry.']]; } } }]
  };
  for (const t of TYPES) { const T = WO[t][0].test; T.Sim = bench(t, { feed: T.feed, sink: T.sink }); }

  // ---------- Breakdowns ----------
  const V = on => on ? '24 V DC' : '0 V DC';
  const fl = (id, cell, level, title, call, hint, part, action, key, print, extra) => Object.assign({ id, print, cell, level, title, call, hint, fix: { part, action }, inject(m) { m.sim.flt[key] = true; }, repair(m) { m.sim.flt[key] = false; } }, key === 'dsWire' ? { fixed(m) { return !m.sim.flt.dsWire; } } : {}, extra || {});
  const FAULTS = [
    fl('w1-p1trip', 'w1', 1, 'Raw water pump 1 tripped', 'Intake alarm: pump 1 tripped. The wet well is climbing.',
      'P1_OK (I:0/2) is off: the pump 1 overload has tripped. A rag has wrapped round the impeller. Lock out, clear the impeller, reset the overload.', 'pump1', 'clear', 'p1trip', 'I:0/2'),
    fl('w3-sludge', 'w3', 1, 'Sludge pump blocked', 'The settling tank blanket alarm is on. The filters are getting dirty fast.',
      'SLUDGE_PUMP (O:0/1) is on but BLANKET keeps rising. The pump suction is blocked with sludge and grit. Lock out, rod out the suction line.', 'sludgepump', 'clear', 'sludge', 'O:0/1'),
    fl('w6-vfd', 'w6', 1, 'High-lift VFD tripped', 'Customers are calling: no water pressure in town.',
      'VFD_OK (I:0/2) is off. The VFD shows an overcurrent trip: the pump coupling was binding. Lock out, check the coupling turns freely, reset the drive.', 'vfd', 'reset', 'vfd', 'I:0/2'),
    fl('w2-airlock', 'w2', 2, 'Coagulant pump air-locked', 'The settled water is getting cloudy. The coagulant pump is running at full speed.',
      'DOSE_SPEED (O:1.0) has gone to 100% but DOSE stays near 0. The dosing pump has an air lock in its suction line. Lock out, bleed the air from the pump head.', 'dosepump', 'bleed', 'airlock', 'O:1.0'),
    fl('w4-valve', 'w4', 2, 'Filter inlet valve stuck shut', 'The settling tank is full and the intake pumps keep stopping.',
      'INLET (O:0/1) is on, but the valve stays shut: its actuator air line has split. Lock out, dump the air, replace the air line.', 'valve', 'replace', 'valve', 'O:0/1'),
    fl('w4-turb', 'w4', 2, 'Dirty turbidimeter', 'The filter keeps backwashing over and over. It barely gets a minute of filtering in.',
      'TURB (I:1.1) reads about 0.45 NTU all the time, so the program starts a backwash every time it finishes one. The turbidimeter lens is coated. Clean it.', 'turbmeter', 'clean', 'turbLens', 'I:1.1', { noLockout: true }),
    fl('w1-level', 'w1', 3, 'Wet well level transmitter fouled', 'Raw water is flooding the intake building floor.',
      'WELL (I:1.0) reads 40% lower than the real level (check it against the sight gauge), so the pumps start too late. The transmitter face is covered in silt. Clean and recalibrate it.', 'level', 'calibrate', 'level', 'I:1.0', { noLockout: true }),
    fl('w3-blanket', 'w3', 3, 'Blanket detector reading low', 'Sludge is carrying over into the filters, but the settling tank HMI says the blanket is low.',
      'BLANKET (I:1.0) reads 1.0 m lower than a hand sample with the sludge judge. Algae on the detector face. Clean it.', 'blanket', 'clean', 'blanketSensor', 'I:1.0', { noLockout: true }),
    fl('w5-reagent', 'w5', 3, 'Chlorine analyser out of reagent', 'Customers say the water smells strongly of chlorine.',
      'CL2 (I:1.1) reads 0.00, so the PID drives the chlorine pump to 100%. A hand test shows over 2 mg/L. The analyser reagent bottle is empty. Replace the reagent.', 'analyser', 'replace', 'reagent', 'I:1.1', { noLockout: true }),
    P.lx.rangeFault({ id: 'w5-range', cell: 'w5', level: 3, title: 'Chlorine analyser output set to the wrong range', part: 'analyser', ch: 1, range: [0, 20, 'mg/L'],
      call: 'Customers say the water tastes of chlorine. The chlorine analyser was swapped for a new one yesterday.',
      hint: 'The analyser display and a hand test kit both read about 2 mg/L, but CL2 (I:1.1) in the PLC says only 0.5, so the PID keeps the chlorine pump flat out. The drawing says 4-20 mA is 0 to 5 mg/L, but the new analyser sends 20 mA at 20 mg/L. Set its 4-20 mA range to 0 to 5 mg/L, like the drawing.' }),
    fl('w6-ps', 'w6', 3, 'Pressure transmitter impulse line blocked', 'Pressure in town is far too high; a main has burst on Hill Street.',
      'PRESSURE (I:1.0) reads 1.8 bar low (compare with the gauge on the header), so the PID runs the pump too fast. The impulse line to the transmitter is blocked. Lock out, clear the line.', 'ps', 'clear', 'ps', 'I:1.0'),
    fl('w1-dswire', 'w1', 3, 'Broken handshake wire', 'The intake pumps will not run. Dosing is running and ready.',
      'Dosing turns its READY output (Local:2:O.Pt04.Data) on, but at the intake DS_READY (I:0/7) is 0 V. Wait: the intake reads the dosing unit. The wire at the intake terminal has come loose. Measure both ends, lock out, reconnect it.', 'panel', 'rewire', 'dsWire', 'I:0/7', { cell: 'w1' })
  ];
  const panelPart = names => ({ name: 'Control panel wiring', actions: [['rewire', 'Reconnect a loose wire']],
    look: s => s.flt.dsWire ? 'The DS_READY wire from the next unit (terminal I:0/7) has pulled out of its terminal.' : 'All the terminal screws are tight.',
    meter: (s, m) => { const i = s.inputs(); return names.map(([n, k]) => ['PLC terminal I:0/' + k + ' ' + n, P.wiring && m ? P.wiring.volts(m, 'I:0/' + k) : V(i[k])]).concat(s.next() ? [['Handshake wire at the next unit\'s READY terminal', V(s.next().readyOut)]] : []); } });
  const sensor = (name, act, bad, good, meter) => ({ name, actions: act, look: s => bad(s) ? bad(s) : good(s), meter });
  const PB = {
    intake: { pump1: sensor('Raw water pump 1', [['clear', 'Clear the impeller and reset'], ['replace', 'Replace the pump']], s => s.flt.p1trip && 'The overload has tripped. With the pump locked out you find a rag wound round the impeller.', () => 'The pump runs smoothly.', s => [['P1_OK', V(!s.flt.p1trip)]]),
      level: sensor('Wet well level transmitter', [['calibrate', 'Clean and recalibrate']], s => s.flt.level && `The sight gauge shows ${Math.round(s.well)}%; the transmitter says ${s.analog()[0]}%. The face is covered in silt.`, s => `Sight gauge and transmitter agree: ${Math.round(s.well)}%.`, (s, m) => P.lx.txRows(s, m, 0)),
      panel: panelPart([['START', 0], ['STOP', 1], ['P1_OK', 2], ['P2_OK', 3], ['DS_READY', 7]]) },
    coag: { dosepump: sensor('Coagulant dosing pump', [['bleed', 'Bleed the air'], ['replace', 'Replace the pump head']], s => s.flt.airlock && 'The pump is clicking away, but the clear suction tube is full of air bubbles and nothing comes out.', () => 'Coagulant pulses through the discharge tube.', s => [['DOSE_SPEED', (s.ao[0] || 0) + ' %'], ['DOSE', s.analog()[0] + ' mg/L']]),
      panel: panelPart([['START', 0], ['STOP', 1], ['DS_READY', 7]]) },
    settle: { sludgepump: sensor('Sludge pump', [['clear', 'Rod out the suction'], ['replace', 'Replace the pump']], s => s.flt.sludge && 'The pump is running but its discharge pipe is cold and quiet. The suction is packed solid.', () => 'Sludge flows when the pump runs.', s => [['Pump contactor', s.out[1] ? 'Pulled in' : 'Open']]),
      blanket: sensor('Sludge blanket detector', [['clean', 'Clean the sensor face']], s => s.flt.blanketSensor && `A hand sample with the sludge judge finds the blanket at ${s.blanket.toFixed(1)} m; the detector says ${s.analog()[0]} m. Green algae on the face.`, s => `The sludge judge and the detector agree: ${s.blanket.toFixed(1)} m.`, (s, m) => P.lx.txRows(s, m, 0, 'Detector display')),
      panel: panelPart([['START', 0], ['STOP', 1], ['DS_READY', 7]]) },
    filter: { valve: sensor('Filter inlet valve', [['replace', 'Replace the actuator air line']], s => s.flt.valve && 'The actuator air line has split; air hisses out and the valve stays shut.', () => 'The valve strokes open and shut.', s => [['INLET command', V(s.out[1])], ['Valve position', s.accepting ? 'Open' : 'Shut']]),
      turbmeter: sensor('Filtered water turbidimeter', [['clean', 'Clean the lens']], s => s.flt.turbLens && `The lens is coated with a brown film. A lab sample reads ${s.turb.toFixed(2)} NTU.`, s => `The lens is clean. A lab sample reads ${s.turb.toFixed(2)} NTU.`, (s, m) => P.lx.txRows(s, m, 1, 'Turbidimeter display')),
      panel: panelPart([['START', 0], ['STOP', 1], ['DS_READY', 7]]) },
    clearwell: { analyser: sensor('Chlorine analyser', [['replace', 'Replace the reagent'], ['rerange', 'Set its 4-20 mA range']], s => s.flt.reagent && `The reagent bottle is empty. A hand test kit reads ${s.cl.toFixed(2)} mg/L. ${P.lx.rangeLook(s, 1)}`, s => `Reagent half full. A hand test kit reads ${s.cl.toFixed(2)} mg/L. ${P.lx.rangeLook(s, 1)}`, (s, m) => P.lx.txRows(s, m, 1, 'Analyser display')),
      panel: panelPart([['START', 0], ['STOP', 1], ['DS_READY', 7]]) },
    highlift: { vfd: sensor('High-lift VFD', [['reset', 'Check the coupling and reset']], s => s.flt.vfd && 'The drive display shows F12 OVERCURRENT. The pump coupling was binding; it turns freely now.', () => 'The drive shows RUN.', s => [['VFD_OK', V(!s.flt.vfd)]]),
      ps: sensor('Pressure transmitter', [['clear', 'Clear the impulse line']], s => s.flt.ps && `The header gauge reads ${s.p.toFixed(1)} bar; the transmitter says ${s.analog()[0]} bar. The impulse line is blocked.`, s => `Gauge and transmitter agree: ${s.p.toFixed(1)} bar.`, (s, m) => P.lx.txRows(s, m, 0)),
      panel: panelPart([['START', 0], ['STOP', 1], ['VFD_OK', 2]]) }
  };
  const PARTS = {}; TYPES.forEach((t, i) => { PARTS['w' + (i + 1)] = PB[t]; });
  if (root.PLCF && root.PLCF.faults) Object.assign(root.PLCF.faults.PARTS, PARTS);

  // ---------- The plant ----------
  const LOADS = t => ({
    intake: [{ k: 'K1', ol: 'OL1', load: 'M1', what: 'RAW WATER PUMP 1', rating: '15 kW', out: 'O:0/1' }, { k: 'K2', ol: 'OL2', load: 'M2', what: 'RAW WATER PUMP 2', rating: '15 kW', out: 'O:0/2' }],
    coag: [{ k: 'K1', ol: 'OL1', load: 'M1', what: 'COAGULANT DOSING PUMP', rating: '0.37 kW', out: 'O:0/1' }],
    settle: [{ k: 'K1', ol: 'OL1', load: 'M1', what: 'SLUDGE PUMP', rating: '4 kW', out: 'O:0/1' }, { k: 'K2', ol: 'OL2', load: 'M2', what: 'FLOCCULATOR', rating: '1.1 kW', out: 'O:0/2' }],
    filter: [{ k: 'K1', ol: 'OL1', load: 'M1', what: 'BACKWASH PUMP', rating: '22 kW', out: 'O:0/2' }, { k: 'K2', ol: 'OL2', load: 'M2', what: 'AIR SCOUR BLOWER', rating: '11 kW', out: 'O:0/3' }],
    clearwell: [{ k: 'K1', ol: 'OL1', load: 'M1', what: 'CHLORINE DOSING PUMP', rating: '0.25 kW', out: 'O:0/1' }],
    highlift: [{ k: 'K1', load: 'VFD1', what: 'HIGH-LIFT PUMP VFD', rating: '45 kW', out: 'O:0/1' }]
  })[t];
  const PLAN = PK.PLAN;
  function machines() {
    const line = new Process(TYPES, { ext: PLAN.ext, ideal: 1, labels: { good: 'Good water (m³)', ideal: 'Town demand (m³)', note: 'OEE here is good water delivered against what the town asked for since the plant started. Low pressure, cloudy water and bad chlorine all pull it down.' } });
    return TYPES.map((t, i) => ({ id: 'w' + (i + 1), kind: 'station', st: t, mod: 'water', name: `${i + 1}: ${NAMES[t]}`, short: NAMES[t], origin: [PLAN.place[i][0], PLAN.place[i][1]], rot: PLAN.place[i][2], turn: PLAN.turns[i] || null, link: PLAN.turns[i] ? 0 : (PLAN.ext[i] || 0),
      io: ioFor(t), wos: WO[t], init: [], good: program(t), loads: LOADS(t), sim: line.stations[i], Sim: WO[t][0].test.Sim, line, air: t === 'filter', unit: true }));
  }
  const counters = m => { const L = m.line, inc = L.stations.reduce((a, s) => a + (s.incidents || 0), 0); return { a: Math.floor(L.stats.good), bad: inc + Math.floor(L.stats.badWater) }; };
  const runningOK = (m, b) => { const c = counters(m); return c.bad <= b.bad && c.a >= b.a + 2; };
  // Trends: each unit keeps the last few minutes of its key value for the HMI
  const TREND = { intake: s => s.well, coag: s => s.meas, settle: s => s.blanket, filter: s => s.hl, clearwell: s => s.cl, highlift: s => s.p };
  const TREND_LABEL = { intake: ['Wet well', '%', 0, 100], coag: ['Dose', 'mg/L', 0, 40], settle: ['Blanket', 'm', 0, 3], filter: ['Head loss', 'm', 0, 3.5], clearwell: ['Free chlorine', 'mg/L', 0, 3], highlift: ['Pressure', 'bar', 0, 7] };
  function trendTick(M) {
    const L = M[0].line; if (L._trT !== undefined && L.t - L._trT < 1) return; L._trT = L.t;
    for (const m of M) { if (!TREND[m.st]) continue; const s = m.sim; s.trend = s.trend || []; s.trend.push(TREND[m.st](s)); if (s.trend.length > 240) s.trend.shift(); }
  }
  function readout(m) {
    const s = m.sim, rows = [];
    if (m.st === 'intake') rows.push(['Wet well', s.well.toFixed(0) + ' %', s.well > 95 ? 'bad' : s.well > 85 ? 'warm' : ''], ['River in / pumped', Math.round(s.qIn || 0) + ' / ' + Math.round(s.qOut) + ' L/s']);
    if (m.st === 'coag') rows.push(['Flow', Math.round(s.qIn || 0) + ' L/s'], ['Dose', s.meas.toFixed(1) + ' mg/L', s.dose < 15 || s.dose > 26 ? 'warm' : ''], ['Pump speed', Math.round(s.ao[0] || 0) + ' %']);
    if (m.st === 'settle') rows.push(['Level', s.level.toFixed(0) + ' %'], ['Sludge blanket', s.blanket.toFixed(2) + ' m', s.blanket > 2 ? 'bad' : s.blanket > 1.5 ? 'warm' : ''], ['Settled turbidity', s.turb.toFixed(1) + ' NTU']);
    if (m.st === 'filter') rows.push(['Head loss', s.hl.toFixed(2) + ' m', s.hl > W.HL_MAX ? 'bad' : s.hl > 2.5 ? 'warm' : ''], ['Filtered turbidity', s.meas.toFixed(2) + ' NTU'], ['State', s.out[2] ? 'Backwash' : s.out[3] ? 'Air scour' : s.accepting ? 'Filtering' : 'Inlet shut']);
    if (m.st === 'clearwell') rows.push(['Level', s.level.toFixed(0) + ' %', s.level < 15 ? 'warm' : ''], ['Free chlorine', s.cl.toFixed(2) + ' mg/L', s.cl < W.CL_LO || s.cl > W.CL_HI ? 'bad' : ''], ['Turbidity', s.turb.toFixed(2) + ' NTU', s.turb > W.TURB_OK ? 'bad' : '']);
    if (m.st === 'highlift') rows.push(['Town pressure', s.p.toFixed(2) + ' bar', s.p < 3.5 || s.p > 4.6 ? 'warm' : ''], ['Pump speed', Math.round(s.speed) + ' %'], ['Town demand', Math.round(m.line.sink(m.line.t)) + ' L/s']);
    return rows;
  }

  const api = { WATER: { W, TYPES, NAMES, IO, ioFor, DEFS, program, WO, FAULTS, PARTS, machines, counters, runningOK, readout, trendTick, TREND_LABEL, Process, Unit, PLAN, lineToWorld: PK.lineToWorld, river, demand } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PLCF = Object.assign(root.PLCF || {}, api);
  if (root.PLCF && root.PLCF.PLANTS) { const p = root.PLCF.PLANTS.find(x => x.id === 'water'); if (p) p.built = true; }
})(typeof window !== 'undefined' ? window : globalThis);
