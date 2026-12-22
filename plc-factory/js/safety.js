/* PLC Factory - the safety circuits (step 5, part 3). Every machine has an E-stop (ES1) and a blue safety reset (RS1).
 * A Guardmaster safety relay (SR1), or on the car parts line a Compact GuardLogix safety controller (GLX1), watches them
 * and any guard switch (GS1) or light curtain (LC1), and drives two safety contactors (KS1, KS2) whose main contacts feed
 * the motor bus (see power.js), plus the safety dump valve YS1 on machines with air. The normal PLC only reads the
 * status on I:0/15 SAFETY_OK, stops its sequence cleanly and asks for a fresh START.
 * The bakery oven also has a flame safeguard (FSG1): it runs the purge, the trial for ignition and flame proving, and
 * the PLC only calls for heat.
 * DOM-free: window.PLCF.safety in the browser, module.exports in Node. Meter point ids start with 'sf:'.
 *
 *   GSR SI 440R-S12R2 / GSR DI 440R-D22R2: A1 +24 V, A2 0 V, S11/S21 pulse test outputs, S12/S22 input 1, S32/S42 input 2,
 *   S34 reset (monitored manual: 0 -> 24 -> 0 V within 0.25..3 s, resets as the button is let go), 13-14 and 23-24 safety
 *   outputs, Y32 auxiliary (non-safety) output to the PLC. The NC mirror contacts of KS1 and KS2 sit in series with the
 *   reset button: a welded contactor holds its mirror contact open, so the relay cannot be reset.
 *   GuardLogix: 5069-IB8S In0/In1 E-stop (test sources T0/T1), In2/In3 light curtain OSSDs (no test source), In4 reset,
 *   In5/In6 KS1/KS2 mirror feedback; 5069-OBV8S Out0/Out1 to KS1/KS2. Safety task: a DCS per input device, a CROUT
 *   for the contactors (negative feedback). */
(function (root) {
  'use strict';
  const P = root.PLCF || (root.PLCF = {});
  const WR = () => P.wiring;

  // ---------- Which machine has what ----------
  const GUARD = { c6: true, slicer: true }, CURTAIN = { c3: true, press: true };
  const AIR_CELLS = { c2: true, c5: true, c6: true };
  // Hazards the safety circuit switches off directly, besides the motor bus (KS1/KS2) and the air (YS1): the press
  // clutch/brake valve, the robots' safeguard stop inputs, the training palletizer's vertical axis drive.
  const DIRECT = { c3: [1, 2, 3], press: [1], weld: [2], palletizer: [1] };
  const typeOf = m => m.st || m.id;
  const has = m => !!m && m.kind !== 'custom' && m.kind !== 'utility' && !!m.io && Object.keys(m.io).length > 0; // (UCP-1 has no safety circuit)
  // Step 6 Part 4d: in your factory the capper, case packer and palletizer have a guard door (m.sfGuard), and your own
  // safety circuit (m.sfCfg) can choose the relay (relay: 'si' | 'di') and the guard switch (gst: '440K' | '440N' | '802T').
  function layout(m) {
    const t = typeOf(m), sc = m.sfCfg || null, key = t + '|' + (m.mod || '') + '|' + (m.kind || '') + '|' + (m.sfGuard ? 'g' : '') + '|' + (sc ? (sc.relay || '') + (sc.gst || '') : '');
    if (m._sfl && m._sflKey === key) return m._sfl;
    const glx = m.mod === 'carparts', guard = !!GUARD[t] || !!m.sfGuard, curtain = !!CURTAIN[t], di = sc && sc.relay ? sc.relay === 'di' : guard || curtain;
    const air = m.kind === 'station' ? (m.air !== undefined ? !!m.air : m.st !== 'palletizer') : !!AIR_CELLS[m.id];
    const L = { t, glx, guard, curtain, di, air, direct: DIRECT[t] || [], ctl: glx ? 'GLX1' : 'SR1',
      model: glx ? 'Compact GuardLogix 5380 safety controller with 5069-IB8S safety inputs and 5069-OBV8S safety outputs'
        : di ? 'Guardmaster GSR DI safety relay, 440R-D22R2 (two dual-channel inputs)' : 'Guardmaster GSR SI safety relay, 440R-S12R2 (one dual-channel input)',
      short: glx ? 'GuardLogix' : di ? 'GSR DI' : 'GSR SI',
      dev2: guard ? 'GS1' : curtain ? 'LC1' : null, gst: guard ? (sc && sc.gst) || '440K' : null };
    m._sfl = L; m._sflKey = key;
    return L;
  }
  // Settings and wiring of the safety device. A setup job (work order) tries other values on a bench copy.
  const DEF = {
    gsr: { in2a: 'S32', in2b: 'S42', rst: 'S34', mirror: 'yes', aux: 'Y32', ks: '14/24', logic: 'AND', reset: 'MM', es: 'dual', es2: 'S21', kst: '100S' },
    glx: { lcA: 'In2', lcB: 'In3', test2: 'None', test3: 'None', inType: 'EQUIV', disc: 50, restart: 'MANUAL', cold: 'AUTO', fbType: 'NEG', fbTime: 250, actuate: 'AND' }
  };
  const cfgOf = m => m.sfCfg || (layout(m).glx ? DEF.glx : DEF.gsr);

  // ---------- State ----------
  const chan = () => ({ a: false, b: false, brk: null, stuck: false });
  const ksNew = on => ({ state: !!on, t: 0 });
  const dcsNew = () => ({ o1: false, fp: false, code: 0, diag: 0, disc: 0, half: null, tested: false, started: false, rPrev: false, autoT: 0, a: false, b: false });
  const croutNew = () => ({ o1: false, o2: false, fp: false, code: 0, diag: 0, t1: 0, t2: 0, rPrev: false, hold: false });
  // A level starts warm: the operators reset every machine before the shift. A bench (setup job) starts cold.
  const dcsWarm = () => Object.assign(dcsNew(), { o1: true, tested: true, started: true, a: true, b: true });
  const croutWarm = () => Object.assign(croutNew(), { o1: true, o2: true });
  function st(m) {
    if (m.sf) return m.sf;
    const w = !m.sfCold;
    return (m.sf = { cx: {}, on: w, pw: w, v24: w ? 24 : 0, ch: { 1: chan(), 2: chan() }, s34T: 0, lastPulse: 0, ks: [ksNew(w), ksNew(w)], coil: [w, w],
      os: [w, w], osPrev: null, dE: w ? dcsWarm() : dcsNew(), dL: w ? dcsWarm() : dcsNew(), cr: w ? croutWarm() : croutNew(), pts: {}, bad: {}, T: {}, in1: w, in2: w, status15: w, status14: false, stops: 0, wasPw: w, rel: 0, v: 0, relT: 0 });
  }
  const event = (m, t) => { if (m.sim && m.sim.events) m.sim.events.push(t); };
  function setFault(m, id, on) { const S = st(m); if (on) S.cx[id] = true; else delete S.cx[id]; S.v++; }
  const anyFault = m => !!m.sf && Object.keys(m.sf.cx).length > 0;

  // What the devices in the field are doing right now (true = the contact or beam is made)
  function field(m) {
    const s = m.sim || {}, L = layout(m), f = s.flt || {};
    const out = { estop: !!s.estop, reset: !!s.resetHeld, guard: true, clearA: true, clearB: true };
    if (L.guard) out.guard = L.t === 'c6' ? !s.guardOpen && !f.guardSw : s.guard !== false;
    if (L.curtain) { const clear = !s.person && !f.lcAlign; out.clearA = clear && !f.chA; out.clearB = clear; }
    return out;
  }
  // 24 V at the safety relay / safety I/O: fed from wire 200 (fuse F2), so no control power, a blown F2 or a lockout kills it
  function v24(m) {
    if (m.bench) return m.benchOff ? 0 : 24.1;
    const W = WR(); if (!W) return 24.1;
    if (!W.powered(m)) return 0;
    const e = W.elec(m), c = e.cx || {};
    if (e.f2 || c['fuse:F2'] || c['w:F2']) return 0;
    return W.psuV(m);
  }

  // ---------- Safety contactors KS1, KS2 (20 ms to pull in or drop out) ----------
  function ksStep(S, coils, dt) {
    for (let i = 0; i < 2; i++) {
      const k = S.ks[i], want = !!coils[i];
      if (k.state !== want) { k.t += dt; if (k.t >= 0.02 - 1e-9) { k.state = want; k.t = 0; } } else k.t = 0;
    }
  }
  const welded = (S, i) => !!S.cx['ks' + (i + 1) + ':weld'];
  const ksClosed = (S, i) => welded(S, i) || S.ks[i].state;   // main contacts
  const ksMirror = (S, i, std) => (std || !welded(S, i)) && !S.ks[i].state; // NC mirror contact 21-22 (std: a 100-C's auxiliary NC block)

  // ---------- Guardmaster relay ----------
  // No simultaneity limit: a channel may close long after the other. But a channel that opens and closes again while the
  // other stays closed leaves the input unsatisfied (IN light off, no fault light) until both channels have been open.
  function chanSat(c, a, b) {
    if (!a && !b) { c.brk = null; c.stuck = false; }
    else if (c.a && c.b && a !== b) c.brk = a ? 'b' : 'a';
    else if (c.brk && a && b) c.stuck = true;
    c.a = a; c.b = b;
    return a && b && !c.stuck;
  }
  const put = (T, k, v) => { if (k in T) T[k] = T[k] || !!v; };
  // The light curtain's two OSSD outputs: OSSD2 follows OSSD1 one scan later (they never switch at exactly the same time)
  function ossd(S, a, b, dt) {
    const prev = S.osPrev || [a, b];
    const o = [a, prev[1]];
    if (dt > 0) S.osPrev = [a, b];
    S.os = o; return o;
  }
  function stepGSR(m, S, L, F, dt) {
    const c = cfgOf(m), cx = S.cx, pw = S.pw, single = c.es === 'single';
    // es:short1 = channel 1's two wires shorted together (a crushed cable): the contact no longer opens the channel.
    // One contact block: S12 is jumpered to S22 at the relay, so both inputs follow the one contact.
    const s12 = pw && ((!F.estop && !cx['es:1']) || !!cx['es:short1']);
    const T = { S12: s12, S22: single ? s12 : pw && !F.estop && !cx['es:2'], S32: false, S42: false, S34: false };
    // es:cross = channel 1 shorted to channel 2. With each channel fed from its own pulse test output (S11, S21) the
    // relay sees the other channel's pulses and locks out; with both fed from S11 it cannot tell, and the two inputs act as one.
    if (!pw) S.xf = false;
    if (cx['es:cross'] && !single && pw) { if (c.es2 === 'S11') { const j = T.S12 || T.S22; T.S12 = j; T.S22 = j; } else S.xf = true; }
    if (L.guard) { const cl = pw && (F.guard || !!cx['gs:bypass']); put(T, c.in2a, cl); put(T, c.in2b, cl); }
    if (L.curtain) { const o = ossd(S, F.clearA && pw, F.clearB && pw, dt); put(T, c.in2a, o[0]); put(T, c.in2b, o[1] && !cx['lc:2']); }
    const std = c.kst === '100C';
    put(T, c.rst, pw && (c.mirror === 'no' || (ksMirror(S, 0, std) && ksMirror(S, 1, std))) && F.reset);
    S.T = T;
    const in1 = chanSat(S.ch[1], T.S12, T.S22), in2 = L.di ? chanSat(S.ch[2], T.S32, T.S42) : true;
    S.in1 = in1; S.in2 = in2;
    const ok = !S.xf && (!L.di ? in1 : c.logic === 'OR' ? in1 || in2 : in1 && in2);
    if (!pw) { S.on = false; S.s34T = 0; }
    else {
      if (S.on && !ok) S.on = false;
      if (c.reset === 'AM') { if (!S.on && ok && T.S34) S.on = true; S.s34T = 0; }
      else if (T.S34) S.s34T += dt;
      else {
        if (S.s34T > 0) { S.lastPulse = S.s34T; if (!S.on && ok && S.s34T >= 0.25 && S.s34T <= 3) S.on = true; }
        S.s34T = 0;
      }
    }
    // Y32 is a 50 mA signal output: wired to the contactor coils, it cannot pull them in
    S.coil = c.ks === 'Y32' ? [false, false] : [S.on, S.on];
    S.status15 = pw && (c.aux === 'S12' ? T.S12 : S.on);
    S.status14 = false;
  }

  // ---------- GuardLogix safety task ----------
  // Dual Channel Input Stop. c: { type: 'EQUIV' | 'COMPL', disc (ms), restart: 'MANUAL' | 'AUTO', cold: 'MANUAL' | 'AUTO' }
  function dcs(d, a, b, status, reset, c, dt) {
    const A = !!a, B = c.type === 'COMPL' ? !b : !!b;
    const active = A && B, safe = !A && !B, rEdge = reset && !d.rPrev; d.rPrev = reset;
    if (!status) { if (d.started && !d.fp) { d.fp = true; d.code = 0x20; } d.o1 = false; d.diag = 0x20; d.a = A; d.b = B; return d; }
    if (A !== B) { d.disc += dt * 1000; if (d.disc > c.disc && !d.fp) { d.fp = true; d.code = A ? 0x4000 : 0x4001; d.tested = false; } }
    else d.disc = 0;
    if (d.a && d.b && A !== B) d.half = A ? 'B' : 'A';            // one channel went safe, the other is still active
    if (safe) d.half = null;
    else if (d.half && active && !d.fp) { d.fp = true; d.code = d.half === 'A' ? 0x4002 : 0x4003; d.tested = false; }
    if (safe) d.tested = true;
    if (d.fp || !active) { d.o1 = false; d.autoT = 0; }
    if (d.fp) { if (rEdge && d.tested && active) { d.fp = false; d.code = 0; d.o1 = true; d.started = true; } }
    else if (active && !d.o1) {
      if (!d.started && c.cold === 'AUTO') { d.o1 = true; d.started = true; }
      else if (!d.started && !d.tested) d.diag = 0x4000;          // not tested since power-up
      else if (c.restart === 'AUTO') { d.autoT += dt; if (d.autoT >= 0.05 - 1e-9) { d.o1 = true; d.started = true; } }
      else if (rEdge) { d.o1 = true; d.started = true; }
    }
    if (d.o1) d.diag = 0; else if (d.fp && !d.tested) d.diag = 0x4001; else if (!d.fp && d.started && reset && active) d.diag = 0x05;
    d.a = A; d.b = B;
    return d;
  }
  // Configurable Redundant Output. cf: { fbType: 'NEG' | 'POS', fbTime (ms) }
  function crout(c, act, fb1, fb2, reset, cf, dt) {
    const neg = cf.fbType !== 'POS', rEdge = reset && !c.rPrev; c.rPrev = reset;
    if (c.fp && rEdge && (neg ? fb1 && fb2 : !fb1 && !fb2)) { c.fp = false; c.code = 0; c.hold = true; }
    if (!act) c.hold = false;
    c.diag = c.hold && act ? 0x5000 : 0;
    const on = !!act && !c.fp && !c.hold;
    if (on !== c.o1) { c.o1 = c.o2 = on; c.t1 = c.t2 = 0; }
    const want1 = neg ? !c.o1 : c.o1, want2 = neg ? !c.o2 : c.o2;
    c.t1 = fb1 === want1 ? 0 : c.t1 + dt * 1000; c.t2 = fb2 === want2 ? 0 : c.t2 + dt * 1000;
    const late1 = c.t1 > cf.fbTime, late2 = c.t2 > cf.fbTime;
    if (!c.fp && (late1 || late2)) {
      c.fp = true; c.o1 = c.o2 = false;
      c.code = late1 && late2 ? (want1 ? 0x5006 : 0x5009) : late1 ? (want1 ? 0x5007 : 0x500A) : (want2 ? 0x5008 : 0x500B);
      c.t1 = c.t2 = 0;
    }
    return c;
  }
  function stepGLX(m, S, L, F, dt) {
    const c = cfgOf(m), cx = S.cx;
    if (!S.pw) {
      if (S.wasPw) { S.dE = dcsNew(); S.dL = dcsNew(); S.cr = croutNew(); }
      S.wasPw = false; S.on = false; S.coil = [false, false]; S.status15 = false; S.status14 = false; S.pts = {}; S.bad = {};
      return;
    }
    S.wasPw = true;
    const pt = { In0: !F.estop && !cx['es:1'], In1: !F.estop && !cx['es:2'], In2: false, In3: false, In4: F.reset, In5: ksMirror(S, 0), In6: ksMirror(S, 1), In7: false };
    const bad = {};
    if (L.curtain) {
      const o = ossd(S, F.clearA, F.clearB, dt);
      put(pt, c.lcA, o[0]); put(pt, c.lcB, o[1] && !cx['lc:2']);
      if (c.test2 !== 'None') bad[c.lcA] = true;
      if (c.test3 !== 'None') bad[c.lcB] = true;
    }
    for (const k in bad) pt[k] = false; // a point set up for test pulses it never gets back reports a fault and reads OFF
    S.pts = pt; S.bad = bad;
    const reset = pt.In4;
    const E = dcs(S.dE, pt.In0, pt.In1, true, reset, { type: 'EQUIV', disc: 500, restart: 'MANUAL', cold: 'MANUAL' }, dt);
    let LC = { o1: true, fp: false };
    if (L.curtain) LC = dcs(S.dL, pt[c.lcA], pt[c.lcB], !bad[c.lcA] && !bad[c.lcB], reset, { type: c.inType, disc: +c.disc, restart: c.restart, cold: c.cold }, dt);
    const act = !L.curtain ? E.o1 : c.actuate === 'OR' ? E.o1 || LC.o1 : c.actuate === 'LC' ? LC.o1 : E.o1 && LC.o1;
    crout(S.cr, act, pt.In5, pt.In6, reset, { fbType: c.fbType, fbTime: +c.fbTime }, dt);
    S.coil = [S.cr.o1, S.cr.o2];
    S.on = S.cr.o1 && S.cr.o2;
    S.status15 = S.on;
    S.status14 = E.fp || (L.curtain && LC.fp) || S.cr.fp;
  }

  // ---------- One scan ----------
  function step(m, dt) {
    const S = st(m), L = layout(m), F = field(m);
    S.v24 = v24(m); S.pw = S.v24 >= 16;
    const was = S.on;
    if (L.glx) stepGLX(m, S, L, F, dt); else stepGSR(m, S, L, F, dt);
    ksStep(S, S.coil, dt);
    if (S.rel > 0) { S.rel -= dt; if (S.rel <= 0 && m.sim) m.sim.estop = false; } // an operator pulls the E-stop back out
    if (!was && S.on) restartCheck(m);
    if (was && !S.on) S.stops++;
    if (m.sim) { m.sim.sfOn = S.on; m.sim.sfDump = L.air && !S.on; }
  }
  // The safety circuit just closed. If the PLC still has motors or valves on, they start the moment KS1 and KS2 pull in.
  function restartCheck(m) {
    const o = m.plc && m.plc.out ? m.plc.out() : null, W = WR(); if (!o || !W) return;
    const haz = W.net(m).outLoops.filter(l => l.d.kind === 'k' || l.d.kind === 'drv' || l.d.kind === 'sol').map(l => l.k);
    if (haz.some(k => o[k])) event(m, `${m.short || m.id} started moving the moment the safety circuit was reset. The program should drop RUN when SAFETY_OK (I:0/15) goes off, so that it needs a fresh START.`);
  }
  // The PLC inputs: SAFETY_OK from Y32 or the safety task (and SAFETY_FLT, LC_A, LC_B on the car parts line)
  function inputs(m, raw, dt) {
    if (!has(m) || !m.sim) return raw;
    step(m, dt == null ? 0.01 : dt);
    const S = st(m), L = layout(m), out = raw.slice();
    while (out.length < 16) out.push(false);
    out[15] = !!S.status15;
    // a cheater actuator in the guard switch fools its auxiliary contact to the PLC as well
    if (L.guard && S.cx['gs:bypass']) out[L.t === 'c6' ? 4 : 3] = true;
    if (L.glx) {
      out[14] = !!S.status14;
      if (L.curtain) { out[3] = !!S.pts.In2; out[4] = !!S.pts.In3; }
    }
    return out;
  }
  // The outputs: hazards wired through the safety circuit itself lose their power while it is open
  function outputs(m, o) {
    if (!has(m) || !m.sim) return o;
    const S = st(m), L = layout(m);
    if (S.on || !L.direct.length) return o;
    const out = o.slice(); for (const k of L.direct) out[k] = false;
    return out;
  }
  // For power.js: are KS1's and KS2's main contacts closed?
  function ks(m) { const S = st(m); return [ksClosed(S, 0), ksClosed(S, 1)]; }

  // ---------- What to tell the operator ----------
  const hex = n => '16#' + n.toString(16).toUpperCase().padStart(4, '0');
  const DCS_CODE = { 0x20: 'Input Status went off (I/O connection lost)', 0x4000: 'discrepancy: channel A active, channel B safe', 0x4001: 'discrepancy: channel B active, channel A safe',
    0x4002: 'channel A went safe and back while B stayed active', 0x4003: 'channel B went safe and back while A stayed active' };
  const CROUT_CODE = { 0x5006: 'Feedback 1 and 2 did not turn ON in time', 0x5007: 'Feedback 1 (KS1) did not turn ON in time', 0x5008: 'Feedback 2 (KS2) did not turn ON in time',
    0x5009: 'Feedback 1 and 2 did not turn OFF in time', 0x500A: 'Feedback 1 (KS1) did not turn OFF in time', 0x500B: 'Feedback 2 (KS2) did not turn OFF in time' };
  function status(m) {
    if (!has(m)) return { ok: true, text: '', short: '' };
    const S = st(m), L = layout(m), F = field(m), dev = L.guard ? 'the guard' : 'the light curtain';
    if (!S.pw) return { ok: false, short: 'NO 24 V', text: `No 24 V at ${L.ctl}, so the safety circuit is open` };
    if (S.on) return { ok: true, short: 'OK', text: 'Safety circuit made' };
    if (F.estop) return { ok: false, short: 'E-STOP', text: 'E-STOP pressed: twist it to pull it out, then press the blue RESET' };
    if (L.guard && !F.guard && !S.cx['gs:bypass']) return { ok: false, short: 'GUARD OPEN', text: 'Guard open: close it, then press the blue RESET' };
    if (L.curtain && m.sim && m.sim.person) return { ok: false, short: 'CURTAIN', text: 'Someone is in the light curtain: step out, then press the blue RESET' };
    if (L.glx) {
      const E = S.dE, C = S.dL, R = S.cr;
      if (E.fp) return { ok: false, short: 'SAFETY FAULT', text: `E-stop DCS fault ${hex(E.code)} (${DCS_CODE[E.code] || 'fault'}). Press and pull out the E-stop, then RESET` };
      if (L.curtain && C.fp) return { ok: false, short: 'SAFETY FAULT', text: `Light curtain DCS fault ${hex(C.code)} (${DCS_CODE[C.code] || 'fault'}). Break and clear the curtain, then RESET` };
      if (R.fp) return { ok: false, short: 'SAFETY FAULT', text: `Contactor CROUT fault ${hex(R.code)} (${CROUT_CODE[R.code] || 'fault'}). RESET clears it only once both feedbacks are ON` };
      if (!E.started && !E.tested) return { ok: false, short: 'TEST E-STOP', text: 'The safety controller has just started: test the E-stop (press it and pull it out), then press RESET' };
      if (L.curtain && !C.started && !C.tested) return { ok: false, short: 'TEST CURTAIN', text: 'The safety controller has just started: break the light curtain once, then press RESET' };
      if (!E.o1 && !(S.pts.In0 && S.pts.In1)) return { ok: false, short: 'E-STOP CIRCUIT', text: 'The E-stop circuit is open (In0/In1 not both on) but the button is out' };
      if (L.curtain && !C.o1 && !(S.pts[cfgOf(m).lcA] && S.pts[cfgOf(m).lcB])) return { ok: false, short: 'CURTAIN CIRCUIT', text: 'The light curtain inputs are not both on although nobody is in it' };
      return { ok: false, short: 'RESET', text: 'Press the blue RESET to close the safety circuit' };
    }
    if (S.xf) return { ok: false, short: 'SR1 FAULT', text: 'SR1 found a short between its input channels and locked out (its fault light flashes): find the short, then switch the power off and on' };
    if (!S.in1) return { ok: false, short: 'SR1 IN1', text: 'SR1 input 1 (E-stop circuit) is not made, although the E-stop is out' };
    if (L.di && !S.in2) return { ok: false, short: 'SR1 IN2', text: `SR1 input 2 (${dev}) is not made, although ${dev} is ${L.guard ? 'closed' : 'clear'}` };
    return { ok: false, short: 'RESET', text: 'Press the blue RESET (a short press) to close the safety circuit' };
  }
  // The relay's lights / the controller's status, for the panel close-up
  function lights(m) {
    const S = st(m), L = layout(m);
    if (L.glx) {
      const pts = S.pts || {}, out = {};
      for (const k of ['In0', 'In1', 'In2', 'In3', 'In4', 'In5', 'In6', 'In7']) out[k] = S.bad[k] ? 'red' : pts[k] ? 'on' : 'off';
      return { ok: S.pw ? (S.status14 ? 'flash' : 'green') : 'off', pts: out, out0: S.coil[0], out1: S.coil[1] };
    }
    return { pwr: S.pw ? 'green' : 'off', in1: S.pw && S.in1, in2: S.pw && S.in2, out: S.on, flt: !!S.xf };
  }

  // ---------- Breakdowns (shifts) ----------
  // Each is a fault object like the ones in faults.js / wiring.js: inject, repair, fixed, fix { part, action }.
  function faults(m, opts) {
    if (!has(m)) return [];
    const L = layout(m), name = m.short || m.id, ctl = L.ctl, out = [];
    const mk = (cause, level, title, call, hint, fix, el, extra) => Object.assign({
      id: `${m.id}-sf-${cause}`, cell: m.id, level, safety: true, cause, title, call, hint, fix,
      inject(mm) { setFault(mm, el, true); if (this.press && mm.sim) { mm.sim.estop = true; st(mm).rel = 1.2; } },
      repair(mm) { setFault(mm, el, false); },
      fixed(mm) { return !st(mm).cx[el]; }
    }, extra || {});
    const in1 = L.glx ? 'In0 and In1 on the 5069-IB8S' : 'S12 and S22 on SR1';
    out.push(mk('estop', 1, 'E-stop contact block off', `${name} stopped by itself. The operator says nobody touched the E-stop, and the blue RESET does nothing.`,
      `The E-stop is pulled out, but the safety circuit will not make. Look at ${ctl}: ${L.glx ? 'the E-stop DCS shows a discrepancy' : 'its IN1 light is off'}. Black lead on 0V, measure ${in1}: channel 1 has 24 V, channel 2 has 0 V. Follow channel 2 back to ES1: terminal 21 has 24 V, terminal 22 has 0 V, so the contact is open with the button out. The contact block behind the button has come off its latch.`,
      { part: 'estop', action: 'reseat', alt: ['replace'] }, 'es:2'));
    out.push(mk('ksweld', 2, 'Safety contactor KS1 welded', `Someone hit the E-stop on ${name} to clear a jam. It is pulled back out, but the machine will not reset.`,
      `${ctl} has its inputs made${L.glx ? '' : ' (IN lights on)'} but will not reset. The reset only works when both safety contactors have really dropped out: their NC mirror contacts are in series with RESET${L.glx ? ' (CROUT feedback on In5 and In6)' : ' into S34'}. Measure across KS1 21-22 and KS2 21-22 with the power on: the one with 24 V across it is open. KS1's main contacts have welded shut, so its mirror contact stays open. On the 480 V side, KS1's load side is still live with ${ctl} off. Replace KS1.`,
      { part: 'safety', action: 'ks1' }, 'ks1:weld', { press: true }));
    if (L.curtain) out.push(mk('ossd', 2, 'Light curtain OSSD2 wire broken', `${name} stopped. Nobody is in the light curtain and it shows all green, but RESET does nothing.`,
      `The curtain itself is happy (green), so its OSSD outputs are on. Black lead on 0V: at the curtain's cable, OSSD1 (black) and OSSD2 (white) both have 24 V. At ${L.glx ? `${cfgOf(m).lcA} and ${cfgOf(m).lcB} on the safety input card` : 'S32 and S42 on SR1'}, OSSD1 has 24 V but OSSD2 has 0 V. The white conductor is broken in the cable between them. Replace the receiver cable.`,
      { part: 'curtainsf', action: 'cable' }, 'lc:2'));
    if (L.guard) out.push(mk('bypass', 2, 'Guard switch bypassed', `An operator says ${name} kept running when they opened the guard to clear it. Find out why before somebody gets hurt.`,
      L.gst === '440N' ? `Open the guard with the machine running: it keeps going, and ${ctl}'s IN2 light stays on. On the SensaGuard GS1 a spare actuator is taped to the sensor face, and the door's own actuator is cracked and hangs loose, so the sensor always sees an actuator. Somebody cheated it to stop nuisance trips. Remove the spare actuator and fit a new one on the door, then test it.`
        : `Open the guard with the machine running: it keeps going, and ${ctl}'s IN2 light stays on. At the guard switch GS1 the door's own actuator is bent and hangs loose, and a spare actuator is zip-tied into the switch head, so the switch always thinks the door is closed. Somebody cheated it to stop nuisance trips. Remove the cheater and fit a new door actuator, then test it.`,
      { part: 'guard', action: 'cheater' }, 'gs:bypass', { noSymptom: true }));
    return out;
  }
  // What each safety part looks like up close (merged into the inspect parts of every machine)
  function parts(m) {
    if (!has(m)) return {};
    const L = layout(m), out = {};
    const vf = v => (Math.abs(v) < 0.05 ? '0.0' : v.toFixed(1)) + ' V DC';
    const at = (mm, a) => { const r = measure(mm, a, '0V', 'V'); return r && r.value != null ? vf(r.value) : (r && r.text) || '- - -'; };
    out.estop = { name: 'E-stop ES1', actions: [['reseat', 'Refit the contact blocks'], ['replace', 'Replace the E-stop']],
      look: (s, mm) => { const S = st(mm); return (s.estop ? 'The red mushroom head is pushed in and latched. Twist it to pull it out. ' : 'The red mushroom head is out. ') + (S.cx['es:2'] ? 'Behind the panel, the second contact block (21-22) has popped off its latch and hangs on its wires.' : 'Behind it, both contact blocks (11-12 and 21-22) sit tight on their latches.'); },
      meter: (s, mm) => [['ES1 terminal 11 (channel 1 in)', at(mm, 'sf:ES1.11')], ['ES1 terminal 12 (channel 1 out)', at(mm, 'sf:ES1.12')], ['ES1 terminal 21 (channel 2 in)', at(mm, 'sf:ES1.21')], ['ES1 terminal 22 (channel 2 out)', at(mm, 'sf:ES1.22')]] };
    out.safety = { name: `${L.ctl} and the safety contactors`, actions: [['ks1', 'Replace KS1'], ['ks2', 'Replace KS2'], ['sr1', `Replace ${L.ctl === 'SR1' ? 'SR1' : 'the safety input card'}`]],
      look: (s, mm) => { const S = st(mm); return `${status(mm).text}. ` + (welded(S, 0) ? 'KS1 stays pulled in although its coil has no voltage: its main contacts have welded shut. ' : '') + (S.on ? 'KS1 and KS2 are pulled in.' : 'KS1 and KS2 should be dropped out.'); },
      meter: (s, mm) => [['KS1 coil A1', at(mm, 'sf:KS1.A1')], ['KS2 coil A1', at(mm, 'sf:KS2.A1')], ['Across KS1 21-22 (mirror contact)', meterAcross(mm, 'sf:KS1.21', 'sf:KS1.22')], ['Across KS2 21-22 (mirror contact)', meterAcross(mm, 'sf:KS2.21', 'sf:KS2.22')]] };
    if (L.guard) out.guard = { name: 'Guard switch GS1', actions: [['cheater', 'Remove the cheater, fit a new door actuator'], ['replace', 'Replace the guard switch']],
      look: (s, mm) => L.gst === '440N' ? (st(mm).cx['gs:bypass'] ? 'The door\'s own actuator is cracked and hangs loose. A spare actuator is taped to the sensor face, so it always sees one.' : (field(mm).guard ? 'The SensaGuard\'s light is green: it reads the coded actuator on the door.' : 'The door is open; the SensaGuard\'s light is red.'))
        : st(mm).cx['gs:bypass'] ? 'The door\'s own actuator is bent and hangs loose. A spare actuator tongue is zip-tied into the switch head, so the switch always reads closed.' : (field(mm).guard ? 'The door actuator sits in the switch head.' : 'The door is open; its actuator is out of the switch head.'),
      meter: (s, mm) => L.gst === '440N' ? [['GS1 OSSD1 (black)', at(mm, 'sf:GS1.OS1')], ['GS1 OSSD2 (white)', at(mm, 'sf:GS1.OS2')]] : [['GS1 terminal 12 (channel 1 out)', at(mm, 'sf:GS1.12')], ['GS1 terminal 22 (channel 2 out)', at(mm, 'sf:GS1.22')]] };
    if (L.curtain) out.curtainsf = { name: 'Light curtain LC1 and its cable', actions: [['cable', 'Replace the receiver cable']],
      look: (s, mm) => { const F = field(mm); return (F.clearA && F.clearB ? 'All beams are clear and the receiver shows green.' : 'The receiver shows red: a beam is blocked or a channel is off.') + (st(mm).cx['lc:2'] ? ' The cable is squashed flat where it runs under the guard fence.' : ''); },
      meter: (s, mm) => [['OSSD1 at the receiver (black)', at(mm, 'sf:LC1.OS1')], ['OSSD2 at the receiver (white)', at(mm, 'sf:LC1.OS2')], ['OSSD1 at ' + (L.glx ? cfgOf(mm).lcA : 'S32'), at(mm, L.glx ? 'sf:' + cfgOf(mm).lcA : 'sf:S32')], ['OSSD2 at ' + (L.glx ? cfgOf(mm).lcB : 'S42'), at(mm, L.glx ? 'sf:' + cfgOf(mm).lcB : 'sf:S42')]] };
    return out;
  }
  // A repair at a safety part (from the inspect panel). Returns true when it fixed something.
  function repair(m, part, action) {
    const S = st(m), cx = S.cx;
    const fix = { estop: { reseat: ['es:1', 'es:2'], replace: ['es:1', 'es:2'] }, safety: { ks1: ['ks1:weld'], ks2: ['ks2:weld'] }, guard: { cheater: ['gs:bypass'], replace: [] }, curtainsf: { cable: ['lc:2'] } }[part];
    const ids = (fix && fix[action]) || [], done = ids.filter(id => cx[id]);
    done.forEach(id => setFault(m, id, false));
    if (part === 'safety' && /^ks/.test(action)) S.ks[+action[2] - 1] = ksNew();
    return done.length > 0;
  }

  // ---------- The circuit, for the meter ----------
  const IN_NAME = { S12: 'input 1, channel 1', S22: 'input 1, channel 2', S32: 'input 2, channel 1', S42: 'input 2, channel 2', S34: 'reset input' };
  function build(m) {
    const L = layout(m), c = cfgOf(m), nodes = {}, els = [], R = L.ctl;
    const N = (id, name, where) => { nodes[id] = { id, name, where: where || 'panel' }; return id; };
    const E = (id, a, b, kind, r, o) => { els.push(Object.assign({ id, a, b, kind, r }, o || {})); };
    N('200', 'Wire 200: +24 V from F2'); N('0V', '0V bus');
    const ch1 = L.glx ? ['sf:T0', 'sf:In0'] : ['sf:S11', 'sf:S12'], ch2 = L.glx ? ['sf:T1', 'sf:In1'] : ['sf:S21', 'sf:S22'];
    if (L.glx) {
      N('sf:SA', 'Safety I/O SA power terminal (+24 V)'); E('w:SA', '200', 'sf:SA', 'wire', 0.02);
      N('sf:T0', '5069-IB8S T0 (test output 0, to the E-stop channel 1)'); N('sf:T1', '5069-IB8S T1 (test output 1, to the E-stop channel 2)');
      E('drv:T0', 'sf:SA', 'sf:T0', 'src', 5); E('drv:T1', 'sf:SA', 'sf:T1', 'src', 5);
      for (let i = 0; i < 8; i++) { N('sf:In' + i, `5069-IB8S In${i} (${['E-stop channel 1', 'E-stop channel 2', L.curtain ? 'light curtain OSSD1' : 'spare', L.curtain ? 'light curtain OSSD2' : 'spare', 'safety reset RS1', 'KS1 feedback (mirror contact)', 'KS2 feedback (mirror contact)', 'spare'][i]})`); E('in:In' + i, 'sf:In' + i, '0V', 'rin', 3300); }
      N('sf:Out0', '5069-OBV8S Out0 (to KS1 coil)'); N('sf:Out1', '5069-OBV8S Out1 (to KS2 coil)');
      E('out:0', 'sf:SA', 'sf:Out0', 'out', 0.2, { i: 0 }); E('out:1', 'sf:SA', 'sf:Out1', 'out', 0.2, { i: 1 });
    } else {
      N('sf:A1', `${R} A1 (+24 V supply)`); N('sf:A2', `${R} A2 (0 V)`);
      E('w:A1', '200', 'sf:A1', 'wire', 0.02); E('w:A2', 'sf:A2', '0V', 'wire', 0.02);
      N('sf:S11', `${R} S11 (pulse test output, channel 1)`); N('sf:S21', `${R} S21 (pulse test output, channel 2)`);
      E('drv:S11', 'sf:A1', 'sf:S11', 'src', 5); E('drv:S21', 'sf:A1', 'sf:S21', 'src', 5);
      ['S12', 'S22'].concat(L.di ? ['S32', 'S42'] : []).concat(['S34']).forEach(t => { N('sf:' + t, `${R} ${t} (${IN_NAME[t]})`); E('in:' + t, 'sf:' + t, 'sf:A2', 'rin', 2200); });
      N('sf:13', `${R} 13 (safety output 1, supply side)`); N('sf:14', `${R} 14 (safety output 1, to KS1)`);
      N('sf:23', `${R} 23 (safety output 2, supply side)`); N('sf:24', `${R} 24 (safety output 2, to KS2)`);
      E('w:13', '200', 'sf:13', 'wire', 0.02); E('w:23', '200', 'sf:23', 'wire', 0.02);
      E('out:0', 'sf:13', 'sf:14', 'out', 0.05, { i: 0 }); E('out:1', 'sf:23', 'sf:24', 'out', 0.05, { i: 1 });
    }
    // E-stop ES1: two NC contacts (your circuit: one contact block with S12 jumpered to S22, or channel 2 fed from S11)
    if (!L.glx && c.es2 === 'S11') ch2[0] = 'sf:S11';
    N('sf:ES1.11', 'ES1 terminal 11 (channel 1, from ' + ch1[0].slice(3) + ')', 'field'); N('sf:ES1.12', 'ES1 terminal 12 (channel 1, to ' + ch1[1].slice(3) + ')', 'field');
    E('cab:es11', ch1[0], 'sf:ES1.11', 'cable', 0.3); E('c:es1', 'sf:ES1.11', 'sf:ES1.12', 'nc', 0.01, { dev: 'es', ch: 1 }); E('cab:es12', 'sf:ES1.12', ch1[1], 'cable', 0.3);
    if (!L.glx && c.es === 'single') E('w:j1222', 'sf:S12', 'sf:S22', 'wire', 0.02);
    else {
      N('sf:ES1.21', 'ES1 terminal 21 (channel 2, from ' + ch2[0].slice(3) + ')', 'field'); N('sf:ES1.22', 'ES1 terminal 22 (channel 2, to ' + ch2[1].slice(3) + ')', 'field');
      E('cab:es21', ch2[0], 'sf:ES1.21', 'cable', 0.3); E('c:es2', 'sf:ES1.21', 'sf:ES1.22', 'nc', 0.01, { dev: 'es', ch: 2 }); E('cab:es22', 'sf:ES1.22', ch2[1], 'cable', 0.3);
    }
    // Guard switch GS1 on input 2
    if (L.guard && L.gst === '440N') {
      // a SensaGuard: powered from 200, two self-testing OSSD outputs
      N('sf:GS1.24', 'GS1 cable, brown (+24 V)', 'field'); N('sf:GS1.0V', 'GS1 cable, blue (0 V)', 'field');
      N('sf:GS1.OS1', 'GS1 cable, black (OSSD1)', 'field'); N('sf:GS1.OS2', 'GS1 cable, white (OSSD2)', 'field');
      E('cab:gs24', '200', 'sf:GS1.24', 'cable', 0.4); E('cab:gs0', 'sf:GS1.0V', '0V', 'cable', 0.4); E('gs:load', 'sf:GS1.24', 'sf:GS1.0V', 'rin', 600);
      E('gs:o1', 'sf:GS1.24', 'sf:GS1.OS1', 'gsossd', 1.2); E('gs:o2', 'sf:GS1.24', 'sf:GS1.OS2', 'gsossd', 1.2);
      E('cab:gso1', 'sf:GS1.OS1', 'sf:' + c.in2a, 'cable', 0.4); E('cab:gso2', 'sf:GS1.OS2', 'sf:' + c.in2b, 'cable', 0.4);
    } else if (L.guard) {
      const to = k => 'sf:' + c[k];
      N('sf:GS1.11', 'GS1 terminal 11 (channel 1, from S11)', 'field'); N('sf:GS1.12', 'GS1 terminal 12 (channel 1 out)', 'field');
      N('sf:GS1.21', 'GS1 terminal 21 (channel 2, from S21)', 'field'); N('sf:GS1.22', 'GS1 terminal 22 (channel 2 out)', 'field');
      E('cab:gs11', 'sf:S11', 'sf:GS1.11', 'cable', 0.3); E('c:gs1', 'sf:GS1.11', 'sf:GS1.12', 'nc', 0.01, { dev: 'gs' }); E('cab:gs12', 'sf:GS1.12', to('in2a'), 'cable', 0.3);
      E('cab:gs21', 'sf:S21', 'sf:GS1.21', 'cable', 0.3); E('c:gs2', 'sf:GS1.21', 'sf:GS1.22', 'nc', 0.01, { dev: 'gs' }); E('cab:gs22', 'sf:GS1.22', to('in2b'), 'cable', 0.3);
    }
    // Light curtain LC1: receiver powered from 200, two PNP OSSD outputs
    if (L.curtain) {
      const a = L.glx ? 'sf:' + c.lcA : 'sf:' + c.in2a, b = L.glx ? 'sf:' + c.lcB : 'sf:' + c.in2b;
      N('sf:LC1.24', 'LC1 receiver cable, brown (+24 V)', 'field'); N('sf:LC1.0V', 'LC1 receiver cable, blue (0 V)', 'field');
      N('sf:LC1.OS1', 'LC1 receiver cable, black (OSSD1)', 'field'); N('sf:LC1.OS2', 'LC1 receiver cable, white (OSSD2)', 'field');
      E('cab:lc24', '200', 'sf:LC1.24', 'cable', 0.6); E('cab:lc0', 'sf:LC1.0V', '0V', 'cable', 0.6); E('lc:load', 'sf:LC1.24', 'sf:LC1.0V', 'rin', 400);
      E('os:1', 'sf:LC1.24', 'sf:LC1.OS1', 'ossd', 1.2, { i: 0 }); E('os:2', 'sf:LC1.24', 'sf:LC1.OS2', 'ossd', 1.2, { i: 1 });
      E('cab:os1', 'sf:LC1.OS1', a, 'cable', 0.6); E('cab:os2', 'sf:LC1.OS2', b, 'cable', 0.6, { flt: 'lc:2' });
    }
    // Reset: +24 V through the KS mirror contacts and RS1 (relay: into S34) / RS1 to In4 and each mirror contact to its own input (GuardLogix)
    ['KS1', 'KS2'].forEach(k => { N(`sf:${k}.21`, `${k} mirror contact terminal 21 (NC)`); N(`sf:${k}.22`, `${k} mirror contact terminal 22 (NC)`); N(`sf:${k}.A1`, `${k} coil A1`); });
    N('sf:RS1.13', 'RS1 reset button terminal 13', 'field'); N('sf:RS1.14', 'RS1 reset button terminal 14', 'field');
    E('m:ks1', 'sf:KS1.21', 'sf:KS1.22', 'mirror', 0.02, { i: 0 }); E('m:ks2', 'sf:KS2.21', 'sf:KS2.22', 'mirror', 0.02, { i: 1 });
    E('c:rs1', 'sf:RS1.13', 'sf:RS1.14', 'no', 0.02, { dev: 'rs' });
    if (L.glx) {
      E('w:ks1fb', '200', 'sf:KS1.21', 'wire', 0.05); E('w:ks1in', 'sf:KS1.22', 'sf:In5', 'wire', 0.05);
      E('w:ks2fb', '200', 'sf:KS2.21', 'wire', 0.05); E('w:ks2in', 'sf:KS2.22', 'sf:In6', 'wire', 0.05);
      E('w:rs13', '200', 'sf:RS1.13', 'cable', 0.3); E('w:rs14', 'sf:RS1.14', 'sf:In4', 'cable', 0.3);
      E('w:o0', 'sf:Out0', 'sf:KS1.A1', 'wire', 0.05); E('w:o1', 'sf:Out1', 'sf:KS2.A1', 'wire', 0.05);
    } else {
      if (c.mirror === 'no') E('w:fb2', '200', 'sf:RS1.13', 'cable', 0.3);
      else { E('w:fb', '200', 'sf:KS1.21', 'wire', 0.05); E('w:fb12', 'sf:KS1.22', 'sf:KS2.21', 'wire', 0.05); E('w:fb2', 'sf:KS2.22', 'sf:RS1.13', 'cable', 0.3); }
      E('w:rs14', 'sf:RS1.14', 'sf:' + c.rst, 'cable', 0.3);
      E('w:o0', 'sf:14', 'sf:KS1.A1', 'wire', 0.05); E('w:o1', 'sf:24', 'sf:KS2.A1', 'wire', 0.05);
    }
    E('coil:ks1', 'sf:KS1.A1', '0V', 'coil', 105); E('coil:ks2', 'sf:KS2.A1', '0V', 'coil', 105);
    if (L.air) { N('sf:YS1.1', 'YS1 safety dump valve coil, terminal 1'); E('w:ys1', L.glx ? 'sf:Out1' : 'sf:24', 'sf:YS1.1', 'cable', 0.4); E('coil:ys1', 'sf:YS1.1', '0V', 'coil', 72); }
    return { nodes, els };
  }
  function net(m) {
    const key = typeOf(m) + (m.sfGuard ? 'g' : '') + JSON.stringify(cfgOf(m));
    if (!m._sfnet || m._sfnetKey !== key) { m._sfnet = build(m); m._sfnetKey = key; }
    return m._sfnet;
  }
  // Is this element passing current right now? (ohms: the power is off, nothing is energized)
  function conducts(m, e, ohms) {
    const S = st(m), F = field(m), cx = S.cx;
    if (e.flt && cx[e.flt]) return false;
    switch (e.kind) {
      case 'nc':
        if (e.dev === 'es') return !F.estop && !cx['es:' + e.ch];
        if (e.dev === 'gs') return F.guard || !!cx['gs:bypass'];
        return true;
      case 'no': return e.dev === 'rs' ? F.reset : false;
      case 'mirror': return ksMirror(S, e.i, cfgOf(m).kst === '100C');
      case 'out': return !ohms && S.pw && !!S.coil[e.i];
      case 'ossd': return !ohms && S.pw && !!S.os[e.i];
      case 'gsossd': return !ohms && S.pw && (F.guard || !!cx['gs:bypass']);
      case 'src': return !ohms;
      default: return true;
    }
  }
  function solveNow(m, ohms) {
    const N = net(m), list = [];
    for (const e of N.els) if (conducts(m, e, ohms)) list.push({ a: e.a, b: e.b, g: 1 / e.r });
    return list;
  }
  const isSf = id => typeof id === 'string' && id.startsWith('sf:');
  const fmtV = v => (Math.abs(v) < 0.05 ? '0.0' : v.toFixed(1)) + ' V DC';
  // Two leads; at least one on a safety point. Modes 'V' (DC) and 'R' (ohms, power off). Others are for the 24 V / 480 V sides.
  function measure(m, red, black, mode) {
    if (!has(m) || !(isSf(red) || isSf(black))) return null;
    const N = net(m), W = WR();
    if (mode === 'R') {
      if (W && W.powered(m)) return { text: 'LIVE', warn: true, note: 'Ohms only with the machine locked out.' };
      if (!N.nodes[red] || !N.nodes[black]) return { text: '- - -', note: 'Measure ohms between two points of the safety circuit.' };
      if (red === black) return { text: '0.00 Ω', value: 0, beep: true };
      const V = W.solve(solveNow(m, true), { [black]: 0 }, { [red]: 1 });
      const r = V[red] === undefined ? Infinity : V[red];
      return { text: W.fmtR(r), value: r, beep: r < 10 };
    }
    if (mode !== 'V') return { text: '- - -', note: 'The safety circuit is 24 V DC: use V DC.' };
    const S = st(m);
    const fixed = { '0V': 0 }; if (S.v24 > 0) fixed['200'] = S.v24;
    const V = W ? W.solve(solveNow(m, false), fixed) : {};
    const val = id => isSf(id) || id === '200' || id === '0V' ? (V[id] === undefined ? 0 : V[id]) : (W ? (W.measure(m, id, '0V', 'V').value || 0) : 0);
    if (!N.nodes[red] && isSf(red)) return { text: '- - -', note: 'That point is not on this machine.' };
    if (!N.nodes[black] && isSf(black)) return { text: '- - -', note: 'That point is not on this machine.' };
    const v = val(red) - val(black);
    return { text: fmtV(v), value: v };
  }
  function meterAcross(m, a, b) { const r = measure(m, a, b, 'V'); return r ? r.text : '- - -'; }
  const points = m => has(m) ? Object.values(net(m).nodes).filter(n => isSf(n.id)) : [];
  const pointName = (m, id) => (has(m) && net(m).nodes[id] ? net(m).nodes[id].name : null);

  // ---------- Flame safeguard FSG1 (the bakery oven) ----------
  // The PLC only asks for heat (CALL) and sets the firing rate. FSG1 proves the combustion air, purges, sparks and opens
  // the gas valves for the trial for ignition, keeps them open only while its scanner sees flame, and locks out on a
  // failure until someone presses its reset. Settings: purge (s), trial for ignition (s), flame failure response (s).
  const FSG_DEF = { flame: 'F', air: 'AIR', valves: 'MV', purge: 10, tfi: 10, ffrt: 2, onFail: 'LOCKOUT' };
  const FSG_TEXT = { standby: 'Standby', purge: 'Pre-purge', tfi: 'Trial for ignition', run: 'Running: main flame proven', lockout: 'LOCKOUT' };
  function fsgNew() { return { state: 'standby', t: 0, airT: 0, flameT: 0, gas: false, ign: false, run: false, alarm: false, first: '', flameV: 0, rPrev: false, lowFire: true, lockouts: 0, purged: 0, airOpen: false, hold: 0 }; }
  // s: the oven's station model. inp: { call, limits, air (switch made), flame (the scanner sees flame), reset }. Called once per scan.
  function fsgStep(s, dt, inp, cfg) {
    const f = s.fsg || (s.fsg = fsgNew()), c = cfg || s.fsgCfg || FSG_DEF;
    // a jumpered airflow switch always reads made; scanner wires swapped give no flame signal at all
    const airIn = c.air === 'JUMPER' ? true : !!inp.air, flameIn = c.flame === 'F' ? !!inp.flame : false;
    // the flame signal (0 to 5 V DC, 1.25 V needed): about 4 V on a clean scanner; a sooty lens gives a weak signal
    // that drifts under 1.25 V for several seconds at a time
    f.flameV = flameIn ? (inp.weak ? 0.9 + 0.6 * (0.5 + 0.5 * Math.sin((s.line ? s.line.t : f.t) * 0.2)) : 4.1) : 0;
    const seen = f.flameV >= 1.25;
    const rEdge = inp.reset && !f.rPrev; f.rPrev = inp.reset;
    const lock = why => { f.state = 'lockout'; f.first = why; f.t = 0; f.lockouts++; if (s.events) s.events.push('Flame safeguard FSG1 locked out: ' + why + '.'); };
    f.t += dt;
    switch (f.state) {
      case 'standby':
        f.airT = 0; f.flameT = 0;
        // the airflow switch must be seen open before the fan starts, or it could be stuck or jumpered
        if (!airIn) { f.airOpen = true; f.hold = 0; }
        if (inp.call && inp.limits) {
          if (f.airOpen) { f.state = 'purge'; f.t = 0; f.airOpen = false; }
          else { f.hold += dt; if (f.hold >= 30) lock('the airflow switch was already made before the fan started (stuck or jumpered)'); }
        } else f.hold = 0;
        break;
      case 'purge':
        if (!inp.call || !inp.limits) { f.state = 'standby'; break; }
        if (seen) { lock('flame signal during the purge (false flame)'); break; }
        if (airIn) { f.airT += dt; f.purged = f.airT; } else { f.airT = 0; if (f.t > 10) lock('airflow not proven within 10 s of the purge'); }
        if (f.state === 'purge' && f.airT >= c.purge) { f.state = 'tfi'; f.t = 0; }
        break;
      case 'tfi':
        if (!inp.call || !inp.limits) { f.state = 'standby'; break; }
        if (!airIn) { lock('airflow lost during the trial for ignition'); break; }
        if (seen) { f.state = 'run'; f.t = 0; f.flameT = 0; }
        else if (f.t >= c.tfi) lock(`no flame by the end of the ${c.tfi} s trial for ignition`);
        break;
      case 'run':
        if (!inp.call || !inp.limits) { f.state = 'standby'; break; }
        if (!airIn) { if (c.onFail === 'RECYCLE') { f.state = 'purge'; f.t = 0; f.airT = 0; } else lock('airflow lost while running'); break; }
        if (seen) f.flameT = 0;
        else { f.flameT += dt; if (f.flameT >= c.ffrt) { if (c.onFail === 'RECYCLE') { f.state = 'purge'; f.t = 0; f.airT = 0; if (s.events) s.events.push('FSG1 lost the flame and is trying again (recycle).'); } else lock('flame failure while running'); } }
        break;
      case 'lockout':
        if (rEdge) { f.state = 'standby'; f.t = 0; f.first = ''; }
        break;
    }
    const gasCmd = f.state === 'tfi' || f.state === 'run';
    f.ign = f.state === 'tfi';
    // where the gas valves and the igniter are really wired
    f.gas = c.valves === 'MV' ? gasCmd : c.valves === 'IGN' ? f.ign : false;
    f.run = f.state === 'run';
    f.alarm = f.state === 'lockout';
    f.lowFire = f.state !== 'run';
    f.text = FSG_TEXT[f.state] + (f.state === 'standby' && f.hold > 0 ? ': waiting for the airflow switch to open' : f.state === 'purge' ? ` ${Math.floor(f.airT)} of ${c.purge} s` + (airIn ? '' : ', waiting for airflow') : f.state === 'tfi' ? ` ${f.t.toFixed(1)} of ${c.tfi} s` : f.state === 'lockout' ? ': ' + f.first : '');
    return f;
  }

  // ---------- Setup jobs: the settings sheet and the validation tests (on a bench copy) ----------
  // Each sheet row: [key, label, [[value, text], ...]]. The machine keeps its settings unless the sheet passes.
  const SHEETS = {
    gsr: [
      ['in2a', 'GS1 channel 1 (contact 11-12) goes to', [['S12', 'S12 (input 1, with the E-stop)'], ['S32', 'S32 (input 2, channel 1)'], ['S11', 'S11']]],
      ['in2b', 'GS1 channel 2 (contact 21-22) goes to', [['S22', 'S22 (input 1, with the E-stop)'], ['S42', 'S42 (input 2, channel 2)'], ['S21', 'S21']]],
      ['mirror', 'KS1 and KS2 mirror contacts (21-22)', [['yes', 'In series with RESET into S34'], ['no', 'Not wired']]],
      ['ks', 'KS1 and KS2 coils are fed from', [['14/24', 'Safety outputs 14 and 24'], ['Y32', 'Y32']]],
      ['aux', 'PLC input I:0/15 SAFETY_OK is wired from', [['Y32', 'Y32 (auxiliary output)'], ['S12', 'S12']]],
      ['logic', 'Logic switch: inputs', [['AND', 'IN1 AND IN2'], ['OR', 'IN1 OR IN2']]],
      ['reset', 'Logic switch: reset', [['MM', 'Monitored manual (MM)'], ['AM', 'Automatic / manual (AM)']]]
    ],
    glx: [
      ['lcA', 'Light curtain OSSD1 and OSSD2 go to', [['In2', 'In2 and In3'], ['In0', 'In0 and In1 (with the E-stop)']]],
      ['test2', 'Test source for those two points', [['None', 'None'], ['T0', 'T0 and T1']]],
      ['inType', 'DCS_LC input type', [['EQUIV', 'Equivalent'], ['COMPL', 'Complementary']]],
      ['disc', 'DCS_LC discrepancy time', [[50, '50 ms'], [100, '100 ms'], [500, '500 ms'], [3000, '3000 ms']]],
      ['restart', 'DCS_LC restart type', [['MANUAL', 'Manual'], ['AUTO', 'Automatic']]],
      ['fbType', 'CROUT feedback type', [['NEG', 'Negative'], ['POS', 'Positive']]],
      ['fbTime', 'CROUT feedback reaction time', [[10, '10 ms'], [250, '250 ms'], [1000, '1000 ms']]],
      ['actuate', 'CROUT actuate', [['AND', 'DCS_ESTOP.O1 AND DCS_LC.O1'], ['OR', 'DCS_ESTOP.O1 OR DCS_LC.O1'], ['LC', 'DCS_LC.O1 only']]]
    ],
    fsg: [
      ['flame', 'Flame scanner wires', [['F', 'Blue to F, white to G'], ['REV', 'White to F, blue to G']]],
      ['air', 'Combustion air switch', [['AIR', 'Wired to the airflow input'], ['JUMPER', 'Airflow input jumpered']]],
      ['valves', 'Main gas valves wired to', [['MV', 'Main valve terminal (MV)'], ['IGN', 'Ignition terminal (IGN)']]],
      ['purge', 'Pre-purge time', [[5, '5 s'], [10, '10 s'], [30, '30 s']]],
      ['tfi', 'Trial for ignition', [[4, '4 s'], [10, '10 s'], [15, '15 s']]],
      ['ffrt', 'Flame failure response time', [[0.8, '0.8 s'], [2, '2 s'], [6, '6 s']]],
      ['onFail', 'On a flame failure', [['LOCKOUT', 'Lock out (manual reset)'], ['RECYCLE', 'Recycle (purge and try again)']]]
    ]
  };
  // as the job finds it, and the known-good settings
  const AS_FOUND = {
    gsr: Object.assign({}, DEF.gsr, { mirror: 'no', logic: 'OR', reset: 'AM' }),
    glx: Object.assign({}, DEF.glx, { test2: 'T0', restart: 'AUTO', fbType: 'POS', disc: 3000 }),
    fsg: Object.assign({}, FSG_DEF, { air: 'JUMPER', purge: 5, ffrt: 6, onFail: 'RECYCLE' })
  };
  const GOOD = { gsr: DEF.gsr, glx: DEF.glx, fsg: FSG_DEF };
  // the GLX sheet sets both OSSD points with one row
  const norm = (kind, c) => { const o = Object.assign({}, GOOD[kind], c); if (kind === 'glx') { o.lcB = o.lcA === 'In0' ? 'In1' : 'In3'; o.test3 = o.test2 === 'None' ? 'None' : 'T1'; } return o; };
  // Steps through phases on a bench machine. A phase: { set(m), secs, check(m, S) -> [pass, why], ok, bad, stop }
  function phases(m, list) {
    const lines = [];
    for (const ph of list) {
      if (ph.set) ph.set(m);
      const n = Math.round((ph.secs == null ? 0.3 : ph.secs) / 0.01);
      for (let i = 0; i < n; i++) step(m, 0.01);
      if (!ph.check) continue;
      const r = ph.check(m, st(m)), ok = Array.isArray(r) ? r[0] : r;
      lines.push({ pass: !!ok, text: ok ? ph.ok : ((Array.isArray(r) && r[1]) || ph.bad) });
      if (!ok && ph.stop) break;
    }
    return { pass: lines.length > 0 && lines.every(l => l.pass), lines };
  }
  const press = (k, secs) => [{ set: m => { m.sim[k] = true; }, secs: secs || 0.4 }, { set: m => { m.sim[k] = false; }, secs: 0.2 }];
  const bothOff = S => !ksClosed(S, 0) && !ksClosed(S, 1);
  function benchFor(kind, cfg) {
    const t = kind === 'glx' ? 'press' : 'slicer', mod = kind === 'glx' ? 'carparts' : 'bakery';
    return { id: 'bench', st: t, mod, kind: 'station', short: 'Bench', io: { 'I:0/0': {} }, bench: true, sfCold: true, sfCfg: cfg,
      sim: { estop: false, resetHeld: false, guard: true, person: false, flt: {}, events: [] } };
  }
  function validateGSR(c) {
    const m = benchFor('gsr', c);
    const why = (m, S) => !S.in1 ? 'input 1 (the E-stop) is not made' : !S.in2 ? 'input 2 never made: GS1 is not on S32 and S42, the input 2 terminals (S11 and S21 are the test pulse outputs that feed the switch)' : '';
    return phases(m, [
      { secs: 0.5, check: (m, S) => !S.on, ok: 'Off at power-up until someone presses RESET', bad: 'It came on at power-up without RESET.', stop: true },
      ...press('resetHeld'),
      { check: (m, S) => S.on ? (c.ks === 'Y32' ? [false, 'SR1 reset, but KS1 and KS2 did not pull in: Y32 is a 50 mA signal output and cannot drive contactor coils. Feed the coils from the safety outputs 14 and 24.'] : true) : [false, 'RESET did not close the safety circuit: ' + (why(m, S) || 'SR1 stayed off') + '.'],
        ok: 'A short press of RESET pulls in KS1 and KS2', stop: true },
      { check: (m, S) => S.status15, ok: 'SAFETY_OK (I:0/15) is on while the circuit is made', bad: 'SAFETY_OK (I:0/15) is off with the circuit made.' },
      { set: m => { m.sim.guard = false; }, secs: 0.1, check: (m, S) => bothOff(S), ok: 'Opening the guard drops KS1 and KS2 at once',
        bad: c.logic === 'OR' ? 'Opening the guard did not drop KS1 and KS2: with the logic switch on OR, the E-stop input alone keeps the outputs on. Use AND.' : 'Opening the guard did not drop KS1 and KS2.', stop: true },
      { check: (m, S) => !S.status15, ok: 'SAFETY_OK goes off with the guard open', bad: 'SAFETY_OK stayed on with the guard open: I:0/15 is wired from S12, which only shows the E-stop channel. Wire it from Y32.' },
      { set: m => { m.sim.guard = true; }, secs: 1, check: (m, S) => !S.on, ok: 'Closing the guard does not restart it', bad: 'Closing the guard restarted it by itself.' },
      { set: m => { m.sim.resetHeld = true; }, secs: 5, check: (m, S) => !S.on, ok: 'A RESET held in (stuck or taped down) does not reset it',
        bad: 'SR1 reset with the RESET button held in. Set the reset to monitored manual (MM): it only resets on a short press, as the button is let go.', stop: true },
      { set: m => { m.sim.resetHeld = false; }, secs: 0.3 },
      ...press('resetHeld'),
      { set: m => { m.sim.estop = true; }, secs: 0.1, check: (m, S) => bothOff(S), ok: 'The E-stop drops KS1 and KS2', bad: 'The E-stop did not drop KS1 and KS2.' },
      { set: m => { m.sim.estop = false; }, secs: 0.3 },
      ...press('resetHeld'),
      { set: m => { setFault(m, 'ks1:weld', true); m.sim.guard = false; }, secs: 0.3 },
      { set: m => { m.sim.guard = true; }, secs: 0.3 },
      ...press('resetHeld'),
      { check: (m, S) => !S.on, ok: 'With KS1 welded shut, RESET is refused (its mirror contact is open)',
        bad: 'SR1 reset with KS1 welded shut. Wire the KS1 and KS2 mirror contacts in series with RESET into S34, so a welded contactor stops the reset.' }
    ]);
  }
  // Step 6 Part 4d: the whole safety circuit of a machine in your factory, on the bench, the way a start-up engineer
  // validates one (ISO 13849-2): every stop device, the reset, and the faults the circuit has to find by itself.
  // type: the machine type; cfg: DEF.gsr's keys plus relay, gst; guarded: the machine has a guard door.
  function validatePlan(type, cfg, guarded) {
    const c = Object.assign({}, GOOD.gsr, cfg || {});
    const m = { id: 'bench', st: type, mod: 'bottling', kind: 'station', short: 'Bench', io: { 'I:0/0': {} }, bench: true, sfCold: true, sfCfg: c, sfGuard: !!guarded,
      sim: { estop: false, resetHeld: false, guard: true, person: false, flt: {}, events: [] } };
    const L = layout(m), G = L.guard;
    const why = (m, S) => S.xf ? 'SR1 is locked out' : !S.in1 ? 'input 1 (the E-stop) is not made'
      : !S.in2 ? (G ? 'input 2 never made: GS1 is not on S32 and S42, the input 2 terminals (S11 and S21 are the pulse test outputs that feed the switch)'
        : 'input 2 never made: SR1 is a GSR DI with nothing on S32 and S42. A machine with only an E-stop takes a GSR SI') : '';
    const made = ok => [...press('resetHeld'), { check: (m, S) => S.on ? (c.ks === 'Y32' ? [false, 'SR1 reset, but KS1 and KS2 did not pull in: Y32 is a 50 mA signal output and cannot drive contactor coils. Feed the coils from the safety outputs 14 and 24.'] : true)
      : [false, 'RESET did not close the safety circuit: ' + (why(m, S) || 'SR1 stayed off') + '.'], ok, stop: true }];
    const reArm = () => [{ set: m => { m.sim.estop = true; }, secs: 0.2 }, { set: m => { m.sim.estop = false; }, secs: 0.3 }, ...press('resetHeld')];
    return phases(m, [
      { secs: 0.5, check: (m, S) => !S.on, ok: 'Off at power-up until someone presses RESET', bad: 'It came on at power-up without RESET.', stop: true },
      ...made('A short press of RESET pulls in KS1 and KS2'),
      { check: (m, S) => S.status15, ok: 'SAFETY_OK (I:0/15) is on while the circuit is made', bad: 'SAFETY_OK (I:0/15) is off with the circuit made.' },
      { set: m => { m.sim.estop = true; }, secs: 0.1, check: (m, S) => bothOff(S), ok: 'ES1 drops KS1 and KS2 at once',
        bad: G && c.in2a === 'S12' ? 'ES1 did not drop KS1 and KS2: GS1 is wired onto S12 and S22 with the E-stop, in parallel with it, so the closed guard keeps input 1 made. Put GS1 on input 2 (S32 and S42).'
          : L.di && c.logic === 'OR' ? 'ES1 did not drop KS1 and KS2: with the logic switch on OR, the closed guard on input 2 alone keeps the outputs on. Use AND.' : 'ES1 did not drop KS1 and KS2.', stop: true },
      { check: (m, S) => !S.status15, ok: 'SAFETY_OK goes off with ES1 pressed', bad: 'SAFETY_OK stayed on with ES1 pressed.' },
      { set: m => { m.sim.estop = false; }, secs: 1, check: (m, S) => !S.on, ok: 'Pulling ES1 back out does not restart it', bad: 'Pulling ES1 back out restarted it by itself.', stop: true },
      { check: (m, S) => !S.status15, ok: 'SAFETY_OK stays off until RESET',
        bad: 'SAFETY_OK came back on as soon as ES1 was pulled out, before RESET: I:0/15 is wired from S12, which only shows the E-stop\'s channel 1. The PLC thinks the machine is safe while KS1 and KS2 are still out, and starts it the moment someone resets. Wire it from Y32.' },
      ...(G ? [
        ...made('RESET makes it again'),
        { set: m => { m.sim.guard = false; }, secs: 0.1, check: (m, S) => bothOff(S), ok: 'Opening the guard door drops KS1 and KS2 at once',
          bad: !L.di ? 'Opening the guard did not drop KS1 and KS2: SR1 is a GSR SI, with only one input, so nothing watches GS1. A machine with an E-stop and a guard switch takes a GSR DI.'
            : c.logic === 'OR' ? 'Opening the guard did not drop KS1 and KS2: with the logic switch on OR, the E-stop input alone keeps the outputs on. Use AND.' : 'Opening the guard did not drop KS1 and KS2.', stop: true },
        { check: (m, S) => !S.status15, ok: 'SAFETY_OK goes off with the guard open', bad: 'SAFETY_OK stayed on with the guard open: I:0/15 is wired from S12, which only shows the E-stop channel. Wire it from Y32.' },
        { set: m => { m.sim.guard = true; }, secs: 1, check: (m, S) => !S.on, ok: 'Closing the guard does not restart it', bad: 'Closing the guard restarted it by itself.' }
      ] : []),
      { set: m => { m.sim.resetHeld = true; }, secs: 5, check: (m, S) => !S.on, ok: 'A RESET held in (stuck or taped down) does not reset it',
        bad: 'SR1 reset with the RESET button held in. Set the reset to monitored manual (MM): it only resets on a short press, as the button is let go.', stop: true },
      { set: m => { m.sim.resetHeld = false; }, secs: 0.3 },
      ...made('A short press of RESET makes it'),
      // a crushed cable shorts channel 1: the E-stop has to stop it on channel 2, and SR1 has to refuse a reset until it is found
      { set: m => { setFault(m, 'es:short1', true); m.sim.estop = true; }, secs: 0.1, check: (m, S) => bothOff(S), ok: 'With channel 1 shorted (a crushed cable), ES1 still stops it on channel 2',
        bad: c.es === 'single' ? 'With channel 1 shorted (a crushed cable), ES1 no longer stops it: with one contact block and S12 jumpered to S22, one fault takes the E-stop away. Fit a second contact block for channel 2, from S21 to S22.' : 'With channel 1 shorted, ES1 did not stop it.', stop: true },
      { set: m => { m.sim.estop = false; }, secs: 0.3 }, ...press('resetHeld'),
      { check: (m, S) => !S.on, ok: 'and SR1 refuses a reset while it is shorted (channel 2 opened on its own)', bad: 'SR1 reset with channel 1 still shorted.' },
      { set: m => { setFault(m, 'es:short1', false); }, secs: 0.1 }, ...reArm(),
      { check: (m, S) => S.on, ok: 'Short fixed: ES1 pressed and pulled out, RESET makes it again', bad: 'With the short fixed, RESET did not make it again.', stop: true },
      // a short between the two channels
      { set: m => { setFault(m, 'es:cross', true); }, secs: 0.1, check: (m, S) => !S.on && !!S.xf, ok: 'A short between ES1\'s two channels: SR1 finds it at once by its test pulses and locks out',
        bad: c.es2 === 'S11' ? 'A short between ES1\'s two channels went unnoticed: with channel 2 fed from S11 as well, SR1 cannot tell the channels apart, and one more fault would take the E-stop away. Feed channel 2 from S21, the second pulse test output.' : 'A short between the two channels went unnoticed.' },
      { set: m => { setFault(m, 'es:cross', false); m.benchOff = true; }, secs: 0.2 }, { set: m => { m.benchOff = false; }, secs: 0.3 }, ...press('resetHeld'),
      { check: (m, S) => S.on, ok: 'Short fixed and the power switched off and on: RESET makes it again', bad: 'With the short fixed and the power cycled, RESET did not make it again.', stop: true },
      // a welded safety contactor
      { set: m => { setFault(m, 'ks1:weld', true); m.sim.estop = true; }, secs: 0.3 }, { set: m => { m.sim.estop = false; }, secs: 0.3 }, ...press('resetHeld'),
      { check: (m, S) => !S.on, ok: 'With KS1 welded shut, RESET is refused (its mirror contact stays open)',
        bad: c.mirror === 'no' ? 'SR1 reset with KS1 welded shut. Wire the KS1 and KS2 mirror contacts in series with RESET into S34, so a welded contactor stops the reset.'
          : c.kst === '100C' ? 'SR1 reset with KS1 welded shut: the 100-C\'s auxiliary NC block closed when its coil dropped, although its main poles stayed welded. 100S safety contactors have mirror contacts, which never close while a main pole is welded (IEC 60947-4-1 Annex F).'
            : 'SR1 reset with KS1 welded shut.' }
    ]);
  }
  function validateGLX(c) {
    const m = benchFor('glx', c);
    const codeTxt = S => S.cr.fp ? `CROUT fault ${hex(S.cr.code)} (${CROUT_CODE[S.cr.code] || ''})` : S.dL.fp ? `DCS_LC fault ${hex(S.dL.code)} (${DCS_CODE[S.dL.code] || ''})` : S.dE.fp ? `DCS_ESTOP fault ${hex(S.dE.code)}` : '';
    const whyNot = (m, S) => {
      if (Object.keys(S.bad).length) return 'In2 and In3 show a fault: they are set to use test sources T0 and T1, but the light curtain\'s OSSDs make their own test pulses. Set Test Source to None for OSSD points.';
      if (S.dL.fp && c.inType === 'COMPL') return `${codeTxt(S)}: Complementary expects one channel ON and one OFF, but both OSSDs are ON when the curtain is clear. Use Equivalent.`;
      if (S.cr.fp && c.fbType === 'POS') return `${codeTxt(S)}: the KS1 and KS2 mirror contacts are normally closed, so they are ON when the contactors are off. Set the feedback type to Negative.`;
      if (S.cr.fp && +c.fbTime < 20) return `${codeTxt(S)}: the contactors take about 20 ms to pull in or drop out, longer than the ${c.fbTime} ms feedback time. Allow more time.`;
      if (!S.dE.tested) return 'the E-stop test did not register: In0 and In1 stayed on with the E-stop pressed, because the OSSDs are wired to In0 and In1 too. Wire the curtain to In2 and In3.';
      return codeTxt(S) || 'the press stayed off';
    };
    return phases(m, [
      { secs: 0.5, check: (m, S) => !S.on, ok: 'Off at power-up', bad: c.actuate !== 'AND' ? 'KS1 and KS2 pulled in at power-up with no reset: with this CROUT actuate, the light curtain DCS alone turns them on. It must be DCS_ESTOP.O1 AND DCS_LC.O1.' : 'KS1 and KS2 pulled in at power-up without a reset.', stop: true },
      ...press('resetHeld'),
      { check: (m, S) => !S.on, ok: 'After power-up, RESET alone is refused until the E-stop is tested', bad: 'RESET started it without the E-stop test after power-up.' },
      ...press('estop'), { secs: 0.2 }, ...press('resetHeld'),
      { check: (m, S) => S.on ? true : [false, 'After the E-stop test and RESET it stayed off: ' + whyNot(m, S)], ok: 'After the E-stop test and RESET, KS1 and KS2 pull in', stop: true },
      { set: m => { m.sim.person = true; }, secs: 0.1, check: (m, S) => bothOff(S), ok: 'Breaking the light curtain drops KS1 and KS2',
        bad: c.actuate === 'OR' ? 'Breaking the curtain did not stop the press: CROUT actuate is DCS_ESTOP.O1 OR DCS_LC.O1, so the E-stop alone keeps it on. Use AND.' : 'Breaking the curtain did not stop the press.', stop: true },
      { set: m => { m.sim.person = false; }, secs: 1, check: (m, S) => !S.on, ok: 'Clearing the curtain does not restart it', bad: 'The press restarted by itself 50 ms after the curtain cleared. Set DCS_LC Restart Type to Manual.' },
      ...press('resetHeld'),
      { check: (m, S) => S.on, ok: 'RESET after the curtain is clear starts it again', bad: 'RESET with the curtain clear did not start it again.', stop: true },
      { set: m => { m.sim.estop = true; }, secs: 0.1, check: (m, S) => bothOff(S), ok: 'The E-stop drops KS1 and KS2', bad: 'Pressing the E-stop did not stop the press: CROUT actuate must use DCS_ESTOP.O1 AND DCS_LC.O1.', stop: true },
      { set: m => { m.sim.estop = false; }, secs: 0.2 }, ...press('resetHeld'),
      { set: m => { setFault(m, 'lc:2', true); }, secs: 0.3, check: (m, S) => bothOff(S) && S.dL.fp && S.dL.code === 0x4000, ok: 'A broken OSSD2 wire is caught at once: DCS_LC fault 16#4000',
        bad: `A broken OSSD2 wire was not reported within 0.3 s: the discrepancy time (${c.disc} ms) is too long. OSSDs switch within a few ms of each other: use 50 or 100 ms.` },
      { set: m => { setFault(m, 'lc:2', false); m.sim.person = true; }, secs: 0.2 }, { set: m => { m.sim.person = false; }, secs: 0.2 }, ...press('resetHeld'),
      { check: (m, S) => S.on, ok: 'Repaired: break the curtain once, RESET, and it runs', bad: 'After the OSSD2 repair it would not reset.', stop: true },
      { set: m => { setFault(m, 'ks1:weld', true); m.sim.person = true; }, secs: 1.2, check: (m, S) => S.cr.fp && S.cr.code === 0x5007, ok: 'A welded KS1 is caught: CROUT fault 16#5007 (feedback 1 did not turn ON: its mirror contact stayed open)',
        bad: 'A welded KS1 was not caught by the CROUT.' },
      { set: m => { m.sim.person = false; }, secs: 0.2 }, ...press('resetHeld'),
      { check: (m, S) => !S.on, ok: 'And RESET is refused until KS1 is replaced', bad: 'The press reset with KS1 welded shut.' }
    ]);
  }
  // The oven burner on a bench: the PLC calls for heat and runs the fan, FSG1 does the rest
  function validateFSG(c) {
    const s = { events: [], line: { t: 0 } }, lines = [];
    let want = false, air = 0, flame = false, cock = true, blow = 0, noFl = 0, noFlMax = 0, reset = false, fanTrip = false, firstGas = null, callT = null;
    const tick = dt => {
      s.line.t += dt;
      // the PLC: RUN drops on FSG_ALARM; CALL_HEAT follows the fan output, and a tripped fan motor does not change that
      const f0 = s.fsg || fsgNew(), call = want && !f0.alarm, fan = call && !fanTrip;
      if (call && callT === null) callT = s.line.t;
      air = fan ? Math.min(1, air + dt) : Math.max(0, air - dt * 1.5);
      const f = fsgStep(s, dt, { call, limits: true, air: air > 0.8, flame, weak: false, reset }, c);
      const gas = f.gas && cock;
      if (gas && firstGas === null && callT !== null) firstGas = s.line.t - callT;
      if (blow > 0) { blow -= dt; flame = false; } else if (!gas || air < 0.5) flame = false; else if (!flame && f.ign) flame = true;
      if (f.gas && !flame) { noFl += dt; noFlMax = Math.max(noFlMax, noFl); } else noFl = 0;   // valves open, no flame
      return f;
    };
    const run = secs => { let f; for (let i = 0; i < Math.round(secs / 0.01); i++) f = tick(0.01); return f || s.fsg; };
    const line = (pass, ok, bad) => { lines.push({ pass: !!pass, text: pass ? ok : bad }); return !!pass; };
    const done = () => ({ pass: lines.every(l => l.pass), lines });
    run(1); want = true; let f = run(60);
    if (!line(f.state === 'run', 'Lights off: airflow proven, pre-purge, trial for ignition, main flame proven',
      f.state === 'run' ? '' : c.air === 'JUMPER' ? 'FSG1 never started its pre-purge: its airflow input was already made before the fan started. The air switch is jumpered out: wire the switch to the airflow input.'
        : c.flame !== 'F' ? 'FSG1 locked out at the end of the trial for ignition: it never saw a flame signal. The scanner wires are swapped (it is polarity sensitive): blue to F, white to G.'
        : c.valves === 'IGN' ? 'The main flame went out the moment the trial for ignition ended: the main gas valves are on the ignition terminal, which is only on during the trial. Wire them to MV.'
        : 'FSG1 did not light the burner: ' + (f.first || f.text))) return done();
    line(firstGas >= 10.5, `Pre-purge ran ${Math.round(firstGas - 0.8)} s with airflow proven before any gas (4 air changes need 10 s)`, `Gas came on only ${Math.max(0, firstGas - 0.8).toFixed(0)} s after the airflow was proven. The oven holds 2.4 m³ and the fan moves 0.96 m³/s: 4 air changes need a 10 s pre-purge.`);
    noFl = 0; noFlMax = 0; blow = 0.5; f = run(8);
    line(noFlMax <= 4, `Flame failure: the gas shut ${noFlMax.toFixed(1)} s after the flame went out`, `The gas stayed on for ${noFlMax.toFixed(1)} s with no flame. The flame failure response must be 4 s or less (NFPA 86).`);
    if (!line(f.state === 'lockout', 'After a flame failure FSG1 locks out', 'After the flame failure FSG1 started a new purge by itself (recycle). On this oven a flame failure must lock out until a person has looked and pressed RESET.')) return done();
    f = run(5); line(f.state === 'lockout' && !f.gas, 'It stays locked out until RESET', 'It did not stay locked out.');
    reset = true; run(0.3); reset = false; want = false; callT = null; firstGas = null; run(2); want = true; f = run(60);
    if (!line(f.state === 'run', 'After RESET and START it purges and lights again', 'After RESET and START it did not light again: ' + (f.first || f.text))) return done();
    want = false; run(2); cock = false; noFl = 0; noFlMax = 0; want = true; f = run(60);
    line(f.state === 'lockout' && noFlMax <= 10.05, `No flame on the trial: gas valves open ${noFlMax.toFixed(1)} s, then locked out`, f.state !== 'lockout' ? 'With no flame on the trial for ignition it did not lock out.' : `The gas valves were open ${noFlMax.toFixed(1)} s with no flame during the trial for ignition. Keep the trial to 10 s or less.`);
    cock = true; reset = true; run(0.3); reset = false; want = false; run(2); want = true; run(60);
    fanTrip = true; noFl = 0; noFlMax = 0; f = run(3);
    line(f.state === 'lockout' && !f.gas, 'Combustion air lost: gas shut and locked out', 'With the combustion air lost the burner did not lock out.');
    return done();
  }
  function validate(kind, cfg) {
    const c = norm(kind, cfg || {});
    return kind === 'gsr' ? validateGSR(c) : kind === 'glx' ? validateGLX(c) : validateFSG(c);
  }

  const api = { has, layout, DEF, cfgOf, st, field, step, inputs, outputs, ks, status, lights, faults, parts, repair, setFault, anyFault, measure, points, pointName, net,
    welded: (m, i) => welded(st(m), i), ksMirror: (m, i) => ksMirror(st(m), i), hex, DCS_CODE, CROUT_CODE, dcs, crout, dcsNew, croutNew,
    FSG_DEF, fsgNew, fsgStep, FSG_TEXT, v24, SHEETS, AS_FOUND, GOOD, validate, validatePlan, norm };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.PLCF = Object.assign(root.PLCF || {}, { safety: api });
})(typeof window !== 'undefined' ? window : globalThis);
