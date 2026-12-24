/* PLC Factory - the 480 V side behind every machine's power sheet: the main disconnect DS1, main breaker Q1,
 * branch fuses, contactors, overload relays, motors and heaters, and the control transformer T1 that feeds
 * the 24 V supply PS1. DOM-free: runs in the browser (window.PLCF.power) or Node (module.exports) for tests.
 *
 *   L1 L2 L3 (480 V, live even with DS1 off) -> DS1 -> Q1 -> power bus -> branch fuses -> K main contacts (1-2, 3-4, 5-6)
 *     -> OL heaters -> motor cable -> motor terminal box T1 T2 T3 -> windings
 *   power bus L1, L2 -> FU1, FU2 -> T1 primary H1-H2 (480 V) -> secondary X1-X2 (120 V, X2 bonded to PE) -> PS1
 *
 * The meter reads it: V AC from a phasor solve of the whole circuit, Ω with the power off, A with a clamp on one
 * conductor. The machine follows it: a motor turns only with all three phases (or keeps turning on two, drawing
 * more current, until its overload trips), a heater gives part of its heat with a phase or an element missing,
 * and with FU1 or FU2 blown there is no 24 V at all. Overloads heat with current squared above their dial setting.
 * Node ids start with 'pw:' so they never clash with the 24 V points in wiring.js. */
(function (root) {
  'use strict';
  const P = root.PLCF || (root.PLCF = {});
  const WR = () => P.wiring;

  // ---------- Values ----------
  const VLL = 480, VPH = VLL / Math.sqrt(3), ANG = [0, -2 * Math.PI / 3, 2 * Math.PI / 3];
  const R = { contact: 0.002, fuse: 0.008, cable: 0.12, gf: 0.35, bond: 0.001 };
  const OL_TRIP = 40, OL_COOL = 1.2, OL_RESET = 0.5; // overload "heat": trips at 40, cools 1.2 a second, resets below half
  const LRA = 6, RUN = 0.75, HOT = 2;                 // locked-rotor and running current (x FLA); a dragging bearing's load
  const DIAL_LOW = 0.5;                                // a wrongly set overload dial (x FLA): turned all the way down
  // Loads that run only now and then in normal production (index conveyors that stop at a photo-eye, pallet and tray
  // conveyors, a standby pump, a backwash pump...). A dial set too low or a dragging bearing heats the overload only
  // while the motor runs, and it cools off in between, so those two breakdowns are only made on loads that run most
  // of the time. run-all.js measures every load in a normal run and fails if this list is out of date.
  const NOW_AND_THEN = new Set(['c1:M1', 'c3:M2', 'c4:M1', 'c6:M1', 'k1:M1', 'k2:M1', 'k7:M2', 'b1:M1', 'b2:M1', 'b3:M1', 'b4:M1', 'b7:M2',
    'd1:M1', 'd1:M2', 'd2:M1', 'd3:M1', 'd4:M1', 'd5:M1', 'd6:M1', 'd7:M2', 'w1:M2', 'w3:M1', 'w4:M1', 'w4:M2', 'a1:M1', 'a1:M2', 'a2:M1', 'a3:M1', 'a6:M2']);
  const steady = (m, b) => !NOW_AND_THEN.has(m.id + ':' + b.load);
  const NEC = [[0.25, 0.8], [0.37, 1.1], [0.55, 1.6], [0.75, 2.1], [1.1, 3.0], [1.5, 3.4], [2.2, 4.8], [4, 7.6], [5.5, 11], [7.5, 14], [11, 21], [15, 27], [18.5, 34], [22, 40], [30, 52], [37, 65], [45, 77]];
  const FUSE_A = [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 35, 40, 45, 50, 60, 70, 80, 90, 100, 110, 125, 150, 175, 200];
  const PH = ['L1', 'L2', 'L3'], TT = ['T1', 'T2', 'T3'];
  const powered = m => !m.loto || m.loto.power !== false;
  const fed = m => !(m.loto && m.loto.fd && !m.loto.fd.on); // its feeder breaker at MSB-1 (site.js): off, even the top of DS1 is dead
  const r2 = x => Math.round(x * 100) / 100;
  const amps = a => a < 10 ? a.toFixed(a < 1 ? 2 : 1) : String(Math.round(a));

  // ---------- Branches from the machine's loads (the same list the power sheet draws) ----------
  const kwOf = r => +((/([\d.]+)\s*kW/.exec(r || '') || [])[1] || 0);
  function flaOf(ld) {
    const f = /FLA\s*([\d.]+)/.exec(ld.rating || ''); if (f) return +f[1];
    const kw = kwOf(ld.rating) || 0.37;
    if (ld.heater) return r2(kw * 1000 / (Math.sqrt(3) * VLL));
    let best = NEC[0]; for (const row of NEC) if (Math.abs(row[0] - kw) < Math.abs(best[0] - kw)) best = row;
    return ld.drive || /^VFD/.test(ld.load) ? r2(best[1] * 1.1) : best[1];
  }
  function branches(m) {
    const D = WR().devices(m), out = [];
    let fu = 3;
    D.loads.forEach((ld, j) => {
      // your own branch circuit (step 6 Part 4c, pwr.js attach): your fuses or breaker, starter, overload dial or drive
      const mc = m.mcc && m.mcc[ld.load] || null;
      const n = j + 1, kind = ld.heater ? 'heater' : (mc ? mc.drive : ld.drive || /^VFD/.test(ld.load)) ? 'drive' : 'motor';
      const fla = mc ? mc.fla : flaOf(ld), oD = D.O.find(o => o.addr === ld.out);
      const fuseA = mc && mc.fuseA ? mc.fuseA : FUSE_A.find(a => a >= fla * (kind === 'motor' ? 2.25 : 1.5)) || 200;
      const ol = kind === 'motor' ? (mc && mc.prot === 'mpcb' ? 'MP' + n : ld.ol || null) : null;
      const prot = mc ? mc.prot : 'fuse', tag = prot === 'mpcb' ? 'MP' + n : /^mcb/.test(prot) ? 'CB' + n : null;
      out.push({ n, ld, kind, k: kind === 'drive' ? null : ld.k, ol, load: ld.load, what: ld.what, rating: ld.rating, kw: kwOf(ld.rating), fla, fuseA, prot, cb: tag, dial: mc ? mc.dial : null,
        drive: mc ? mc.drive : null, mine: !!mc,
        fuses: [fu, fu + 1, fu + 2].map(x => 'FU' + x), out: ld.out, outK: oD ? oD.k : null, coilLine: oD ? oD.line : null,
        olIn: ((D.I.find(i => i.kind === 'ol' && i.dev === ld.ol) || {}).k), range: ol ? (mc && mc.range ? mc.range : [r2(fla * 0.5), r2(fla * 1.6)]) : null });
      fu += 3;
    });
    return out;
  }
  const brOf = (m, n) => net(m).B.find(b => b.n === n) || null;

  // ---------- The circuit ----------
  function build(m) {
    const B = branches(m), nodes = {}, els = [];
    const N = (id, name, o) => { nodes[id] = Object.assign({ id, name, where: 'panel' }, o || {}); return id; };
    const E = (id, a, b, kind, o) => { const e = Object.assign({ id, a, b, kind }, o || {}); els.push(e); return e; };
    PH.forEach((p, i) => {
      N('pw:L' + (i + 1), `DS1 line side ${p}: incoming 480 V, live even with DS1 off`, { line: true });
      N('pw:D' + (i + 1), `DS1 load side ${p} (to Q1)`);
      N('pw:B' + (i + 1), `Q1 load side ${p}: the power bus`);
      E('ds:' + (i + 1), 'pw:L' + (i + 1), 'pw:D' + (i + 1), 'ds', { name: `DS1 pole ${p}` });
      E('q1:' + (i + 1), 'pw:D' + (i + 1), 'pw:B' + (i + 1), 'q1', { name: `Q1 pole ${p}` });
    });
    N('pw:PE', 'PE ground bar');
    // control power
    N('pw:C1', 'FU1 load side (bottom), to T1 H1'); N('pw:C2', 'FU2 load side (bottom), to T1 H2');
    E('fu:FU1', 'pw:B1', 'pw:C1', 'fuse', { name: 'fuse FU1', fuse: 'FU1' });
    E('fu:FU2', 'pw:B2', 'pw:C2', 'fuse', { name: 'fuse FU2', fuse: 'FU2' });
    E('xp:T1', 'pw:C1', 'pw:C2', 'xp', { name: 'T1 primary winding', z: [250, 880], rdc: 18 });
    N('pw:X1', 'T1 secondary X1: 120 V AC to PS1 L', { sec: true }); N('pw:X2', 'T1 secondary X2: neutral to PS1 N, bonded to PE', { sec: true });
    // Safety contactors KS1 and KS2 (driven by the safety relay / safety controller, see safety.js): their main contacts in
    // series between the power bus and the branch fuses, so an E-stop takes the power off every motor and heater
    const SFT = P.safety && P.safety.has(m) && B.length > 0, bus = p => SFT ? 'pw:H' + (p + 1) : 'pw:B' + (p + 1);
    if (SFT) PH.forEach((p, i) => {
      N('pw:S' + (i + 1), `KS1 terminal ${2 * i + 2} (${TT[i]}): between KS1 and KS2`);
      N('pw:H' + (i + 1), `KS2 terminal ${2 * i + 2} (${TT[i]}): the safety-switched bus to the branch fuses`);
      E('ks:1.' + (i + 1), 'pw:B' + (i + 1), 'pw:S' + (i + 1), 'ks', { name: `KS1 main contact ${2 * i + 1}-${2 * i + 2}`, ks: 0, ph: i });
      E('ks:2.' + (i + 1), 'pw:S' + (i + 1), 'pw:H' + (i + 1), 'ks', { name: `KS2 main contact ${2 * i + 1}-${2 * i + 2}`, ks: 1, ph: i });
    });
    for (const b of B) {
      const n = b.n, zr = VPH / (RUN * b.fla), zl = VPH / (LRA * b.fla);
      [0, 1, 2].forEach(p => {
        const F = `pw:F${n}.${p + 1}`, K = `pw:K${n}.${p + 1}`, O = `pw:O${n}.${p + 1}`, M = `pw:M${n}.${p + 1}`;
        N(F, `${b.fuses[p]} load side (bottom)${b.k ? `: ${b.k} terminal ${2 * p + 1} (${PH[p]})` : ''}`, { br: n, ph: p });
        E('fu:' + b.fuses[p], bus(p), F, 'fuse', { name: b.cb ? `${b.cb} pole ${p + 1}` : 'fuse ' + b.fuses[p], fuse: b.fuses[p], br: n, ph: p });
        let at = F;
        if (b.k) { N(K, `${b.k} terminal ${2 * p + 2} (${TT[p]}, load side)`, { br: n, ph: p }); E(`k:${n}.${p + 1}`, F, K, 'pole', { name: `${b.k} main contact ${2 * p + 1}-${2 * p + 2}`, br: n, ph: p }); at = K; }
        if (b.ol) { N(O, `${b.ol} terminal ${2 * p + 2}/${TT[p]} (out to the motor)`, { br: n, ph: p }); E(`ol:${n}.${p + 1}`, at, O, 'olh', { name: `${b.ol} heater ${p + 1}`, br: n, ph: p, r: r2(0.8 / b.fla) }); at = O; }
        N(M, b.kind === 'drive' ? `${b.load} input terminal ${['R/L1', 'S/L2', 'T/L3'][p]}` : `${b.load} terminal box ${TT[p]}`, { br: n, ph: p, where: b.kind === 'drive' ? 'panel' : 'field' });
        E(`cab:${n}.${p + 1}`, at, M, 'cable', { name: `${b.load} cable, conductor ${TT[p]}`, br: n, ph: p });
        if (b.kind === 'motor') {
          E(`wd:${n}.${p + 1}`, M, `pw:M${n}.N`, 'wind', { name: `${b.load} winding ${TT[p]}`, br: n, ph: p, zrun: polar(zr, 0.55), zlr: polar(zl, 1.3), rdc: r2(24 / b.fla) });
          E(`gf:${n}.${p + 1}`, M, 'pw:PE', 'gf', { name: `${b.load} winding ${TT[p]} to frame`, br: n, ph: p });
        }
        if (b.kind === 'drive') E(`dv:${n}.${p + 1}`, M, `pw:M${n}.N`, 'drv', { name: `${b.load} input`, br: n, ph: p, z: [VPH / (RUN * b.fla), 0] });
      });
      if (b.kind === 'motor' || b.kind === 'drive') N(`pw:M${n}.N`, `${b.load} star point (inside)`, { hidden: true, br: n });
      if (b.kind === 'heater') {
        const rh = r2(VLL * VLL / (b.kw * 1000 / 3 || 1000));
        [['a', 1, 2], ['b', 2, 3], ['c', 3, 1]].forEach(([x, i, j]) => E(`ht:${n}.${x}`, `pw:M${n}.${i}`, `pw:M${n}.${j}`, 'htr', { name: `${b.load} element ${TT[i - 1]}-${TT[j - 1]}`, br: n, r: rh }));
      }
      if (b.kind !== 'drive') E(`frame:${n}`, `pw:M${n}.G`, 'pw:PE', 'bond', { br: n });
      if (b.kind !== 'drive') N(`pw:M${n}.G`, `${b.load} frame (ground screw in the terminal box)`, { br: n, where: 'field' });
    }
    const byId = {}; els.forEach(e => { byId[e.id] = e; });
    return { B, nodes, els, byId, ids: Object.keys(nodes), safety: SFT };
  }
  function polar(mag, ang) { return [mag * Math.cos(ang), mag * Math.sin(ang)]; }
  function net(m) {
    const key = (m.layoutRev || 0) + ':' + Object.keys(m.io || {}).join(',') + ':' + JSON.stringify(m.loads || []) + ':' + !!(P.safety && P.safety.has(m)) + ':' + JSON.stringify(m.mcc || null);
    if (!m._pnet || m._pnetKey !== key) { m._pnet = build(m); m._pnetKey = key; if (m.pwr) m.pwr.memo = null; }
    return m._pnet;
  }

  // ---------- State: fault modes, overload dials, the motors ----------
  // m.pwr = { cx: { elementId: 'open' | 'weld' }, gnd: { branch: phase }, load: { branch: factor }, dial: { branch: amps },
  //           br: { branch: { spd, heat, trip, kin, run, hum, I: [a, b, c], frac } }, taken: { reading key: value }, v }
  function st(m) { return m.pwr || (m.pwr = { cx: {}, gnd: {}, load: {}, dial: {}, br: {}, taken: {}, v: 0 }); }
  function brs(m, n) { const s = st(m); return s.br[n] || (s.br[n] = { spd: 0, heat: 0, trip: false, kin: false, run: false, hum: false, I: [0, 0, 0], frac: 1 }); }
  function flush(m) { const s = st(m); s.v++; s.memo = null; s.taken = {}; }
  function setFault(m, id, mode) { const c = st(m).cx; if (mode) c[id] = mode; else delete c[id]; flush(m); }
  function dialOf(m, b) { const d = st(m).dial[b.n]; return d == null ? (b.dial || b.fla) : d; }
  const event = (m, t) => { if (m.sim && m.sim.events) m.sim.events.push(t); };
  function blow(m, fuse) { if (st(m).cx['fu:' + fuse] === 'open') return; setFault(m, 'fu:' + fuse, 'open'); event(m, `Bang. Fuse ${fuse} blew.`); }
  // Control power for the 24 V supply: the disconnect on, FU1 and FU2 good, T1 good
  function ctrlOK(m) { const c = st(m).cx; return powered(m) && !c['fu:FU1'] && !c['fu:FU2'] && !c['xp:T1']; }
  // the contactor pushed in by hand (power off only, for an ohms check of its contacts)
  const held = (m, b) => !!(m.hold && b.k && m.hold['K:' + b.n]);

  // A tripped overload (the training conveyor also has its own overload model for jams)
  const tripped = (m, b) => !!b.ol && (brs(m, b.n).trip || (b.n === 1 && m.sim && m.sim.ol && m.sim.ol.tripped));
  function resetOL(m, n) {
    const b = brOf(m, n), s = brs(m, n); if (!b || !b.ol) return { ok: false, text: 'No overload there.' };
    const simOL = n === 1 && m.sim && m.sim.ol;
    if (!s.trip && !(simOL && simOL.tripped)) return { ok: false, text: `${b.ol} is not tripped.` };
    if (s.heat > OL_TRIP * OL_RESET) return { ok: false, text: `${b.ol} is still hot. Wait for it to cool, then reset.` };
    if (simOL && simOL.tripped && m.sim.resetOverload && !m.sim.resetOverload()) return { ok: false, text: `${b.ol} is still hot. Wait for it to cool, then reset.` };
    s.trip = false; return { ok: true, text: `${b.ol} reset.` };
  }

  // Heat from a delta heater with these phases live and these elements whole (fraction of full power)
  function heatFrac(ph, el) {
    const pairs = [[0, 1, 0], [1, 2, 1], [2, 0, 2]], live = ph.filter(Boolean).length;
    if (live === 3) return pairs.reduce((a, [, , e]) => a + (el[e] ? 1 / 3 : 0), 0);
    if (live < 2) return 0;
    const r = ph.indexOf(false); let f = 0;
    for (const [i, j, e] of pairs) if (i !== r && j !== r && el[e]) f += 1 / 3;          // straight across the two live phases
    const via = pairs.filter(([i, j]) => i === r || j === r).map(([, , e]) => el[e]);    // two elements in series through the dead phase
    if (via[0] && via[1]) f += 2 * (1 / 3) * 0.25;
    return f;
  }

  // One scan of the power side. o: the outputs the 24 V side energized (contactor coils pulled in).
  // Returns the outputs as the machine model should see them: a motor's output is on only while it really turns.
  function outputs(m, o, dt) {
    const N = net(m), S = st(m), on = powered(m), res = o.slice();
    if (!N.B.length) return res;
    const live = dt === undefined || dt > 0, d = dt === undefined ? 0.01 : dt;
    const ksOK = N.safety ? P.safety.ks(m).every(Boolean) : true;
    if (N.safety) { const k = P.safety.ks(m).map(x => x ? 1 : 0).join(''); if (S.ksSig !== k) { S.ksSig = k; S.memo = null; } }
    for (const b of N.B) {
      const s = brs(m, b.n), cx = S.cx;
      const coil = b.k ? !!o[b.outK] : true;
      const kin = !!b.k && coil && !tripped(m, b);   // the overload's 95-96 contact is in series with the coil
      const pole = p => { if (!b.k) return true; const md = cx[`k:${b.n}.${p + 1}`]; return md === 'weld' ? true : md === 'open' ? false : kin; };
      let ph = [0, 1, 2].map(p => on && ksOK && !cx['fu:' + b.fuses[p]] && pole(p) && !cx[`ol:${b.n}.${p + 1}`] && !cx[`cab:${b.n}.${p + 1}`]);
      if (live) {
        if (s.kin !== kin) { s.kin = kin; S.memo = null; }
        // a winding shorted to the frame: that phase's fuse blows as soon as it is switched on
        const g = S.gnd[b.n];
        if (g != null && ph[g] && b.kind === 'motor') { blow(m, b.fuses[g]); ph = ph.map((x, p) => p === g ? false : x); }
      }
      if (b.kind === 'motor') {
        const eff = ph.map((x, p) => x && cx[`wd:${b.n}.${p + 1}`] !== 'open'), nEff = eff.filter(Boolean).length;
        const lf = S.load[b.n] || 1;
        let run = false, hum = false, I = [0, 0, 0];
        if (nEff === 3) { run = true; I = eff.map(() => RUN * lf * b.fla); }
        else if (nEff === 2 && s.spd > 0.5) { run = true; I = eff.map(x => x ? 1.73 * RUN * lf * b.fla : 0); }
        else if (nEff === 2) { hum = true; I = eff.map(x => x ? 0.87 * LRA * b.fla : 0); }
        if (live) {
          if (s.run !== run) S.memo = null;
          s.spd = run ? Math.min(1, s.spd + d * 2) : Math.max(0, s.spd - d / 1.5);
          if (hum && !s.hum) event(m, `${b.load} hums but does not turn.`);
          s.run = run; s.hum = hum; s.I = I;
          if (b.ol) {
            const ratio = Math.max(...I) / dialOf(m, b);
            if (ratio > 1.05) s.heat = Math.min(OL_TRIP * 1.5, s.heat + (ratio * ratio - 1) * d); else s.heat = Math.max(0, s.heat - OL_COOL * d);
            if (!s.trip && s.heat >= OL_TRIP) { s.trip = true; S.memo = null; event(m, `${b.ol} tripped on overload.`); }
          }
        }
        if (b.outK != null && b.k) res[b.outK] = run;
      } else if (b.kind === 'heater') {
        const el = ['a', 'b', 'c'].map(x => cx[`ht:${b.n}.${x}`] !== 'open');
        const frac = heatFrac(ph, el);
        if (live) { s.frac = frac; s.run = frac > 0; }
        if (m.sim) m.sim.heatFrac = frac;
        if (b.outK != null) res[b.outK] = frac > 0;
      } else if (b.k && b.outK != null) {
        // a drive behind a contactor: it runs only with all three phases
        res[b.outK] = ph.every(Boolean);
        if (live) s.run = res[b.outK];
      } else if (b.kind === 'drive' && b.outK != null) {
        // a drive fed straight from its fuses: its run command does nothing without input power
        res[b.outK] = !!res[b.outK] && ph.every(Boolean);
        if (live) s.run = res[b.outK];
      }
    }
    return res;
  }
  // The overload's auxiliary contact (95-96 NC) where it is wired to a PLC input: it opens when the overload trips
  function inputs(m, raw) {
    const N = net(m); let out = raw;
    for (const b of N.B) if (b.olIn != null && brs(m, b.n).trip) { if (out === raw) out = raw.slice(); out[b.olIn] = false; }
    return out;
  }

  // ---------- Solving the circuit ----------
  const inv = z => { const d = z[0] * z[0] + z[1] * z[1]; return [z[0] / d, -z[1] / d]; };
  function zOf(m, e, ohms) {
    const S = st(m), md = S.cx[e.id];
    switch (e.kind) {
      case 'ds': return powered(m) ? [R.contact, 0] : null;
      case 'q1': return [R.contact, 0];
      case 'fuse': return md === 'open' ? null : [R.fuse, 0];
      case 'pole': { if (md === 'open') return null; const b = brOf(m, e.br); const closed = md === 'weld' || (ohms ? held(m, b) : brs(m, e.br).kin); return closed ? [R.contact, 0] : null; }
      case 'ks': { const k = P.safety ? P.safety.ks(m) : [true, true]; return k[e.ks] && !(ohms && !(P.safety && P.safety.welded(m, e.ks))) ? [R.contact, 0] : null; }
      case 'olh': return md === 'open' ? null : [e.r, 0];
      case 'cable': return md === 'open' ? null : [R.cable, 0];
      case 'wind': return md === 'open' ? null : ohms ? [e.rdc, 0] : brs(m, e.br).run ? e.zrun : e.zlr;
      case 'gf': return S.gnd[e.br] === e.ph ? [R.gf, 0] : null;
      case 'htr': return md === 'open' ? null : [e.r, 0];
      case 'drv': return ohms ? null : e.z;
      case 'xp': return md === 'open' ? null : ohms ? [e.rdc, 0] : e.z;
      case 'bond': return [R.bond, 0];
    }
    return null;
  }
  // Complex nodal solve. els: [{a, b, y: [re, im]}]; fixed: {node: [re, im]}; inject: {node: [re, im]} amps.
  // Nodes with no path to a fixed or injected node are left out (they float).
  function solve(els, fixed, inject) {
    const parent = {}, find = x => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
    const add = x => { if (parent[x] === undefined) parent[x] = x; };
    for (const e of els) { add(e.a); add(e.b); const ra = find(e.a), rb = find(e.b); if (ra !== rb) parent[ra] = rb; }
    for (const k in fixed) add(k); for (const k in (inject || {})) add(k);
    const anchored = {}; for (const k in fixed) anchored[find(k)] = true;
    const idx = {}, list = [];
    for (const x in parent) if (fixed[x] === undefined && anchored[find(x)]) { idx[x] = list.length; list.push(x); }
    const n = list.length, A = [];
    for (let i = 0; i < n; i++) { A.push(new Float64Array(2 * n + 2)); A[i][2 * i] += 1e-9; }
    const ad = (r, c, y, s) => { A[r][2 * c] += s * y[0]; A[r][2 * c + 1] += s * y[1]; };
    const rh = (r, y, v) => { A[r][2 * n] += y[0] * v[0] - y[1] * v[1]; A[r][2 * n + 1] += y[0] * v[1] + y[1] * v[0]; };
    for (const e of els) {
      const ia = idx[e.a], ib = idx[e.b];
      if (ia !== undefined) { ad(ia, ia, e.y, 1); if (ib !== undefined) ad(ia, ib, e.y, -1); else if (fixed[e.b]) rh(ia, e.y, fixed[e.b]); }
      if (ib !== undefined) { ad(ib, ib, e.y, 1); if (ia !== undefined) ad(ib, ia, e.y, -1); else if (fixed[e.a]) rh(ib, e.y, fixed[e.a]); }
    }
    for (const k in (inject || {})) if (idx[k] !== undefined) { A[idx[k]][2 * n] += inject[k][0]; A[idx[k]][2 * n + 1] += inject[k][1]; }
    for (let k = 0; k < n; k++) {
      let p = k, best = -1;
      for (let i = k; i < n; i++) { const v = A[i][2 * k] * A[i][2 * k] + A[i][2 * k + 1] * A[i][2 * k + 1]; if (v > best) { best = v; p = i; } }
      if (best < 1e-30) continue;
      if (p !== k) { const t = A[p]; A[p] = A[k]; A[k] = t; }
      const Ak = A[k], pr = Ak[2 * k], pi = Ak[2 * k + 1], dd = pr * pr + pi * pi;
      for (let i = k + 1; i < n; i++) {
        const Ai = A[i], ar = Ai[2 * k], ai = Ai[2 * k + 1]; if (ar === 0 && ai === 0) continue;
        const fr = (ar * pr + ai * pi) / dd, fi = (ai * pr - ar * pi) / dd;
        for (let j = k; j <= n; j++) { const br = Ak[2 * j], bi = Ak[2 * j + 1]; if (br === 0 && bi === 0) continue; Ai[2 * j] -= fr * br - fi * bi; Ai[2 * j + 1] -= fr * bi + fi * br; }
      }
    }
    const x = new Float64Array(2 * n);
    for (let k = n - 1; k >= 0; k--) {
      const Ak = A[k]; let sr = Ak[2 * n], si = Ak[2 * n + 1];
      for (let j = k + 1; j < n; j++) { const ar = Ak[2 * j], ai = Ak[2 * j + 1]; if (ar === 0 && ai === 0) continue; sr -= ar * x[2 * j] - ai * x[2 * j + 1]; si -= ar * x[2 * j + 1] + ai * x[2 * j]; }
      const pr = Ak[2 * k], pi = Ak[2 * k + 1], dd = pr * pr + pi * pi;
      if (dd < 1e-30) continue;
      x[2 * k] = (sr * pr + si * pi) / dd; x[2 * k + 1] = (si * pr - sr * pi) / dd;
    }
    const V = {}; for (const k in fixed) V[k] = fixed[k];
    list.forEach((k, i) => { V[k] = [x[2 * i], x[2 * i + 1]]; });
    return V;
  }
  function sig(m) { const S = st(m), N = net(m); return S.v + '|' + (powered(m) ? 1 : 0) + (fed(m) ? '' : 'x') + '|' + (N.safety ? P.safety.ks(m).map(x => x ? 1 : 0).join('') : '') + '|' + N.B.map(b => { const s = brs(m, b.n); return (s.kin ? 'k' : '') + (s.run ? 'r' : ''); }).join(','); }
  // Phasor voltages of every node right now (cached until something changes)
  function solveAC(m) {
    const S = st(m), key = sig(m);
    if (S.memo && S.memo.key === key) return S.memo.V;
    const N = net(m), fixed = { 'pw:PE': [0, 0] };
    ANG.forEach((a, i) => { fixed['pw:L' + (i + 1)] = fed(m) ? [VPH * Math.cos(a), VPH * Math.sin(a)] : [0, 0]; });
    const list = [];
    for (const e of N.els) { const z = zOf(m, e, false); if (z) list.push({ a: e.a, b: e.b, y: inv(z), e }); }
    const V = solve(list, fixed);
    const c1 = V['pw:C1'], c2 = V['pw:C2'];
    V['pw:X2'] = [0, 0];
    V['pw:X1'] = c1 && c2 && !S.cx['xp:T1'] ? [(c1[0] - c2[0]) / 4, (c1[1] - c2[1]) / 4] : [0, 0];
    S.memo = { key, V, list };
    return V;
  }
  const mag = v => Math.hypot(v[0], v[1]);
  const vdiff = (a, b) => [(a ? a[0] : 0) - (b ? b[0] : 0), (a ? a[1] : 0) - (b ? b[1] : 0)];
  // Is there voltage on this point right now (to the ground bar)?
  function liveAt(m, id) { const V = solveAC(m), v = V[id]; return !!v && mag(v) > 30; }

  // ---------- The meter ----------
  const isP = (m, id) => !!(id && net(m).nodes[id]);
  // Volts AC between two points. A 24 V point counts as ground for AC (the 0V bus is bonded to PE).
  function vac(m, red, black) { const V = solveAC(m); return mag(vdiff(isP(m, red) ? V[red] : [0, 0], isP(m, black) ? V[black] : [0, 0])); }
  function ohms(m, red, black) {
    const N = net(m), list = [];
    for (const e of N.els) { const z = zOf(m, e, true); if (z) list.push({ a: e.a, b: e.b, y: inv(z) }); }
    if (red === black) return 0;
    const V = solve(list, { [black]: [0, 0] }, { [red]: [1, 0] });
    const v = V[red]; if (!v) return Infinity;
    const r = mag(v); return r > 4e7 ? Infinity : r;
  }
  // Clamp current in one conductor: the branch and phase of the point the clamp is on
  function clampAt(m, id) {
    const node = net(m).nodes[id]; if (!node) return null;
    if (id === 'pw:C1' || id === 'pw:C2') { const V = solveAC(m); return ctrlOK(m) ? 0.31 + 0.02 * Math.sin(Date.now() / 900) : mag(vdiff(V['pw:C1'], V['pw:C2'])) / 915; }
    if (node.br == null || node.ph == null) return null;
    const b = brOf(m, node.br), s = brs(m, b.n);
    if (b.kind === 'motor') return s.I[node.ph] * (1 + 0.015 * Math.sin(Date.now() / 700 + node.ph));
    // heaters and drives: from the circuit
    const V = solveAC(m), e = net(m).byId[`cab:${b.n}.${node.ph + 1}`], z = zOf(m, e, false);
    return z ? mag(vdiff(V[e.a], V[e.b])) * mag(inv(z)) : 0;
  }
  const fmtV = v => (v < 1 ? v.toFixed(2) : v < 100 ? v.toFixed(1) : Math.round(v).toString()) + ' V AC';
  // red, black: point ids (either may be a 24 V point). mode: 'V' (DC), 'VAC', 'R', 'A'.
  function measure(m, red, black, mode) {
    const pr = isP(m, red), pb = isP(m, black), on = powered(m);
    if (mode === 'A') {
      if (!pr) return { text: '0.00 A', value: 0, note: 'Clamp around one conductor of a motor or heater circuit: tap a fuse, contactor, overload or motor terminal for the red jaw. Only the clamp is used.' };
      const a = clampAt(m, red);
      if (a == null) return { text: '- - -', note: 'Clamp one conductor: a branch fuse, a contactor or overload terminal, or a motor lead.' };
      return { text: amps(a) + ' A', value: a, clamp: true };
    }
    if (!pr && !pb) return mode === 'VAC' ? { text: '0.00 V AC', value: 0, note: 'This is the 24 V DC side: switch the meter to V DC.' } : null;
    if (mode === 'R') {
      if ((pr && liveAt(m, red)) || (pb && liveAt(m, black)) || (fed(m) && ((pr && net(m).nodes[red].line) || (pb && net(m).nodes[black].line)))) return { text: 'LIVE', warn: true, note: on ? 'Ohms only with the machine locked out. On a live 480 V circuit an ohmmeter reading means nothing and can blow the meter.' : 'The line side of DS1 is still live with DS1 off: the feed comes from the building. Never measure ohms there.' };
      if (pr !== pb) return { text: 'OL', value: Infinity, note: 'The 480 V side and the 24 V side are only joined through T1, so there is no path between them.' };
      const r = ohms(m, red, black), t = r === Infinity ? 'OL' : WR().fmtR(r);
      return { text: t, value: r, beep: r < 10 };
    }
    if (mode === 'V') return { text: '0.0 V DC', value: 0, note: 'This is the 480 V AC side. A meter on V DC reads about 0 here: switch to V AC.' };
    const v = vac(m, red, black);
    return { text: fmtV(v), value: v, ac: true };
  }
  // A reading the player took, for the hints
  function note(m, red, black, mode, value) {
    if (value == null || !(isP(m, red) || isP(m, black))) return;
    const S = st(m), k = mode === 'A' ? 'A|' + red : mode + '|' + [red, black].sort().join('|');
    S.taken[k] = value;
  }
  function taken(m, mode, a, b) { const S = st(m); return S.taken[mode === 'A' ? 'A|' + a : mode + '|' + [a, b].sort().join('|')]; }
  function points(m) { return Object.values(net(m).nodes).filter(x => !x.hidden); }
  const pointName = (m, id) => (net(m).nodes[id] || { name: id }).name;
  // The branch a point belongs to (for hints and repairs), and the hint key for a point
  function branchAt(m, id) { const nd = net(m).nodes[id]; return nd && nd.br ? brOf(m, nd.br) : null; }
  function keyAt(m, id) { const nd = net(m).nodes[id]; if (!nd) return null; return nd.br ? 'pw:' + nd.br : 'pw:ctl'; }

  // ---------- Breakdowns ----------
  const hash = s => [...s].reduce((a, c) => a + c.charCodeAt(0), 0);
  function causes(m, b) {
    const n = b.n, p = (n + hash(m.id)) % 3, list = [];
    const fz = b.fuses[p], L = PH[p], T = TT[p];
    if (b.kind === 'drive') return list;
    list.push({ c: 'fuse', level: 1, set: s => { s.cx['fu:' + fz] = 'open'; }, broken: s => s.cx['fu:' + fz] === 'open', what: `fuse ${fz} (${L})`, fixes: ['pw-fuse:' + fz] });
    if (b.k) list.push({ c: 'pole', level: 2, set: s => { s.cx[`k:${n}.${p + 1}`] = 'open'; }, broken: s => s.cx[`k:${n}.${p + 1}`] === 'open', what: `the burnt ${b.k} contact ${2 * p + 1}-${2 * p + 2}`, fixes: ['pw-k:' + n] });
    if (b.k) list.push({ c: 'weld', level: 2, set: s => { [1, 2, 3].forEach(q => { s.cx[`k:${n}.${q}`] = 'weld'; }); }, broken: s => [1, 2, 3].some(q => s.cx[`k:${n}.${q}`] === 'weld'), what: `${b.k}'s welded main contacts`, fixes: ['pw-k:' + n] });
    list.push({ c: 'cable', level: 2, set: s => { s.cx[`cab:${n}.${p + 1}`] = 'open'; }, broken: s => s.cx[`cab:${n}.${p + 1}`] === 'open', what: `the broken ${T} conductor in the ${b.load} cable`, fixes: ['pw-cable:' + n] });
    if (b.kind === 'motor') {
      if (b.ol && steady(m, b)) list.push({ c: 'dial', level: 2, set: s => { s.dial[n] = r2(Math.max(b.range[0], b.fla * DIAL_LOW)); }, broken: s => s.dial[n] != null && Math.abs(s.dial[n] - b.fla) > 0.05 * b.fla, what: `${b.ol}'s dial, set below the motor's FLA`, fixes: ['pw-dial:' + n] });
      if (b.ol && steady(m, b)) list.push({ c: 'bearing', level: 2, set: s => { s.load[n] = HOT; }, broken: s => (s.load[n] || 1) > 1, what: `the failing bearing in ${b.load}`, fixes: ['pw-motor:' + n] });
      list.push({ c: 'winding', level: 3, set: s => { s.cx[`wd:${n}.${p + 1}`] = 'open'; }, broken: s => s.cx[`wd:${n}.${p + 1}`] === 'open', what: `the open ${T} winding in ${b.load}`, fixes: ['pw-motor:' + n] });
      list.push({ c: 'ground', level: 3, set: s => { s.gnd[n] = p; }, broken: s => s.gnd[n] === p, what: `${b.load}'s ${T} winding shorted to the frame`, fixes: ['pw-motor:' + n, 'pw-fuse:' + fz] });
    }
    if (b.kind === 'heater') list.push({ c: 'element', level: 2, set: s => { s.cx[`ht:${n}.${['a', 'b', 'c'][p]}`] = 'open'; }, broken: s => s.cx[`ht:${n}.${['a', 'b', 'c'][p]}`] === 'open', what: `the burnt-out ${b.load} element`, fixes: ['pw-heater:' + n] });
    return list;
  }
  // What the operator says on the radio
  function callText(m, b, c, o) {
    const nm = m.short || m.id, what = (b.what || '').toLowerCase(), it = (o && o.item) || 'product';
    if (b.kind === 'heater') return {
      fuse: `${nm}: the ${what} take forever to warm up and never quite get there. ${it[0].toUpperCase() + it.slice(1)} is waiting.`,
      pole: `${nm}: the ${what} heat very slowly, and the temperature sags whenever ${it} goes through.`,
      cable: `${nm}: the ${what} take forever to warm up and never quite get there.`,
      weld: `${nm}: the ${what} will not switch off. The temperature keeps climbing past the setpoint.`,
      element: `${nm}: the ${what} heat up slower than they used to and struggle to hold temperature.`
    }[c];
    return {
      fuse: `${nm}: the ${what} motor (${b.load}) hums and will not turn, then it clicks off.`,
      pole: `${nm}: the ${what} motor (${b.load}) hums when it should start, then it clicks off.`,
      cable: `${nm}: the ${what} motor (${b.load}) will not start. It just hums for a second.`,
      weld: `${nm}: the ${what} will not stop! STOP does nothing to it. We had to switch off the disconnect.`,
      dial: `${nm}: the ${what} keeps stopping by itself after half a minute or so. Somebody resets the overload in the panel and it runs again for a while.`,
      bearing: `${nm}: the ${what} motor sounds rough and runs hot, and it keeps tripping out after half a minute or so.`,
      winding: `${nm}: the ${what} motor (${b.load}) hums and will not turn. The electrician says the fuses are all good.`,
      ground: `${nm}: there was a bang from the panel when the ${what} started, and now the motor just hums.`
    }[c];
  }
  function titleOf(b, c) {
    const W2 = { fuse: 'blown branch fuse', pole: 'burnt contactor contact', weld: 'welded contactor', cable: 'broken motor cable conductor', dial: 'overload dial set too low',
      bearing: 'failing motor bearing', winding: 'open motor winding', ground: 'motor winding shorted to ground', element: 'burnt-out heater element' };
    return `${W2[c]} on ${b.load} (${b.what.toLowerCase()})`;
  }
  function faults(m, opts) {
    const N = net(m), out = [], WN = WR().net(m);
    // a load nobody would notice stopping is left out, like its 24 V loop (the sand filter backwashes on without its air scour)
    const worth = b => { const lp = WN.outLoops.find(l => l.d.addr === b.out); return !lp || WR().worthBreaking(lp); };
    for (const b of N.B.filter(worth)) for (const k of causes(m, b)) {
      const id = `${m.id}-pw${b.n}-${k.c}`;
      out.push({ id, cell: m.id, circuit: true, power: true, print: 'pw:' + b.n, cause: k.c, level: k.level, title: titleOf(b, k.c),
        call: callText(m, b, k.c, opts), fix: { circuit: true }, fixes: k.fixes,
        hint: 'Start at the power sheet: measure the three phases where they enter the contactor, then follow them toward the motor.',
        inject(mm) { const s = st(mm); k.set(s); flush(mm); },
        repair(mm) { k.fixes.forEach(f => repair(mm, f)); },
        fixed(mm) { return !k.broken(st(mm)) && !Object.keys(st(mm).cx).some(x => x.startsWith('fu:') && net(mm).byId[x] && net(mm).byId[x].br === b.n); } });
    }
    // no control power at all: FU1 blown (a shorted T1 is rare; the fuse is the usual one)
    if (N.B.length) out.push({ id: `${m.id}-pw-fu1`, cell: m.id, circuit: true, power: true, print: 'pw:ctl', cause: 'fu1', level: 1,
      title: 'blown control transformer fuse FU1', call: `${m.short || m.id} is completely dead: no lights, no HMI, nothing. The disconnect is ON.`, fix: { circuit: true }, fixes: ['pw-fuse:FU1'],
      hint: 'No 24 V at all: start at PS1, then follow the power back through T1 and its fuses.',
      inject(mm) { setFault(mm, 'fu:FU1', 'open'); }, repair(mm) { repair(mm, 'pw-fuse:FU1'); }, fixed(mm) { return !st(mm).cx['fu:FU1']; } });
    return out;
  }
  function anyFault(m) { const s = st(m); return Object.keys(s.cx).length > 0 || Object.keys(s.gnd).length > 0 || Object.values(s.load).some(x => x > 1) || net(m).B.some(b => s.dial[b.n] != null && Math.abs(s.dial[b.n] - b.fla) > 0.05 * b.fla); }

  // ---------- Repairs (with the machine locked out) ----------
  function repairs(m, at) {
    const N = net(m), nd = N.nodes[at], out = []; if (!nd) return out;
    if (at === 'pw:C1' || at === 'pw:B1') out.push({ id: 'pw-fuse:FU1', label: 'Replace fuse FU1' });
    if (at === 'pw:C2' || at === 'pw:B2') out.push({ id: 'pw-fuse:FU2', label: 'Replace fuse FU2' });
    if (/^pw:B/.test(at)) N.B.forEach(b => out.push({ id: 'pw-fuse:' + b.fuses[+at.slice(4) - 1], label: `Replace fuse ${b.fuses[+at.slice(4) - 1]} (${b.load})` }));
    const b = nd.br ? brOf(m, nd.br) : null;
    if (b) {
      const p = nd.ph, kind = at.slice(3, 4);
      if (kind === 'F' && p != null) out.push({ id: 'pw-fuse:' + b.fuses[p], label: `Replace fuse ${b.fuses[p]}` });
      if (b.k && (kind === 'F' || kind === 'K')) out.push({ id: 'pw-k:' + b.n, label: `Replace contactor ${b.k}` });
      if (b.ol && (kind === 'K' || kind === 'O')) out.push({ id: 'pw-dial:' + b.n, label: `Set ${b.ol}'s dial to the motor's FLA (${amps(b.fla)} A)` });
      if (kind === 'O' || kind === 'M' || (kind === 'K' && !b.ol)) out.push({ id: 'pw-cable:' + b.n, label: `Replace the ${b.load} cable` });
      if (kind === 'M' && b.kind === 'motor') out.push({ id: 'pw-motor:' + b.n, label: `Replace motor ${b.load}` });
      if (kind === 'M' && b.kind === 'heater') out.push({ id: 'pw-heater:' + b.n, label: `Replace the ${b.load} elements` });
    }
    const seen = {}; return out.filter(r => !seen[r.id] && (seen[r.id] = 1));
  }
  function repair(m, id) {
    const S = st(m), c = S.cx, fixed = [], N = net(m);
    const clear = (el, what) => { if (c[el]) { delete c[el]; fixed.push(what); } };
    const [kind, arg] = id.split(':'), b = /^\d+$/.test(arg || '') ? brOf(m, +arg) : null, n = b && b.n;
    if (kind === 'pw-fuse') clear('fu:' + arg, 'fuse ' + arg);
    if (kind === 'pw-k' && b) [1, 2, 3].forEach(q => clear(`k:${n}.${q}`, `contactor ${b.k}`));
    if (kind === 'pw-cable' && b) [1, 2, 3].forEach(q => { clear(`cab:${n}.${q}`, `the ${b.load} cable`); clear(`ol:${n}.${q}`, `the ${b.load} cable`); });
    if (kind === 'pw-dial' && b && S.dial[n] != null) { if (Math.abs(S.dial[n] - b.fla) > 0.05 * b.fla) fixed.push(`${b.ol}'s setting`); delete S.dial[n]; }
    if (kind === 'pw-motor' && b) {
      [1, 2, 3].forEach(q => clear(`wd:${n}.${q}`, `motor ${b.load}`));
      if (S.gnd[n] != null) { delete S.gnd[n]; fixed.push(`motor ${b.load}`); }
      if ((S.load[n] || 1) > 1) { delete S.load[n]; fixed.push(`motor ${b.load}`); }
      brs(m, n).heat = 0; brs(m, n).trip = false;
    }
    if (kind === 'pw-heater' && b) ['a', 'b', 'c'].forEach(x => clear(`ht:${n}.${x}`, `the ${b.load} elements`));
    flush(m);
    void N;
    const uniq = [...new Set(fixed)];
    return { fixed: uniq, none: !uniq.length };
  }

  // ---------- Hints: where to measure next on the power side ----------
  // key: 'pw:<branch>' or 'pw:ctl'. Readings the player took are on m.pwr.taken.
  function nextHint(m, key) {
    const N = net(m), S = st(m), on = powered(m);
    const vt = (a, b) => taken(m, 'VAC', a, b), rt = (a, b) => taken(m, 'R', a, b), at = a => taken(m, 'A', a);
    const ask = (text, a, b2, mode) => ({ text, at: a, black: b2, mode });
    if (key === 'pw:ctl') {
      if (!on) return ask('The disconnect is off, so there is nothing to measure yet. Turn it on (stand to the side of the panel) and start at PS1.', null);
      const ps = WR().measure(m, 'PS+', '0V', 'V').value || 0;
      if (ps > 20) return ask('PS1 puts out 24 V, so the control power is fine.', null);
      if (vt('pw:X1', 'pw:X2') === undefined) return ask('PS1 has no 24 V out. Is it getting power? Meter on V AC: measure its input, T1 X1 to X2. It should read about 120 V.', 'pw:X1', 'pw:X2', 'VAC');
      if (vt('pw:X1', 'pw:X2') > 100) return ask('PS1 gets 120 V AC but gives no 24 V DC: PS1 has failed. Lock out and replace it.', null);
      if (vt('pw:C1', 'pw:C2') === undefined) return ask('No 120 V from T1. Measure its primary: H1 to H2 (the bottoms of FU1 and FU2). It should read 480 V.', 'pw:C1', 'pw:C2', 'VAC');
      if (vt('pw:C1', 'pw:C2') > 400) return ask('T1 has 480 V in but nothing out: T1 has failed. Lock out and check it on Ω.', null);
      if (vt('pw:B1', 'pw:C1') === undefined) return ask('No 480 V on T1. Measure across FU1, top to bottom. A good fuse reads about 0 V across it; a blown one reads voltage.', 'pw:B1', 'pw:C1', 'VAC');
      if (vt('pw:B1', 'pw:C1') > 100) return ask('FU1 reads voltage across it: it is blown. Lock out, check T1\'s primary on Ω (H1 to H2 should read a few ohms, not 0), then replace FU1.', null);
      if (vt('pw:B2', 'pw:C2') === undefined) return ask('FU1 is fine. Measure across FU2, top to bottom.', 'pw:B2', 'pw:C2', 'VAC');
      return ask(vt('pw:B2', 'pw:C2') > 100 ? 'FU2 reads voltage across it: it is blown. Lock out and replace it.' : 'Both fuses are fine. Check the supply to the panel: the bus, Q1 load side L1 to L2.', vt('pw:B2', 'pw:C2') > 100 ? null : 'pw:B1', 'pw:B2', 'VAC');
    }
    const b = brOf(m, +String(key).replace('pw:', '')); if (!b) return null;
    const n = b.n, Fp = p => `pw:F${n}.${p + 1}`, Kp = p => `pw:K${n}.${p + 1}`, Mp = p => `pw:M${n}.${p + 1}`, Op = p => b.ol ? `pw:O${n}.${p + 1}` : b.k ? Kp(p) : Fp(p);
    const pairs = [[0, 1], [1, 2], [2, 0]], cx = S.cx, fz = p => b.fuses[p], heater = b.kind === 'heater';
    const blown = [0, 1, 2].filter(p => cx['fu:' + fz(p)] === 'open');
    const welded = b.k && [1, 2, 3].some(q => cx[`k:${n}.${q}`] === 'weld');
    const openPast = [1, 2, 3].some(q => cx[`k:${n}.${q}`] === 'open' || cx[`cab:${n}.${q}`] || cx[`wd:${n}.${q}`]) || (heater && ['a', 'b', 'c'].some(x => cx[`ht:${n}.${x}`]));
    const current = !heater && b.ol && ((S.load[n] || 1) > 1 || (S.dial[n] != null && Math.abs(S.dial[n] - b.fla) > 0.05 * b.fla));
    const load = heater ? 'heater' : 'motor', box = `${b.load}'s terminal box`;
    // A contactor that stays in with its coil off
    if (welded) {
      const coilAt = `${b.coilLine}:a`, et = m.elec && m.elec.taken ? m.elec.taken[coilAt] : undefined;
      if (!on) return ask(`It runs whenever the disconnect is on, so check it live: turn the power on, press STOP, and measure ${b.k}'s coil.`, null);
      if (et === undefined) return ask(`It runs when it should be stopped. First, is ${b.k} being told to pull in? Press STOP, then meter on V DC: measure its coil, A1 (wire ${b.coilLine}) to 0V.`, coilAt, '0V', 'V');
      if (et > 16) return ask(`${b.k}'s coil has 24 V, so the program has it on right now. Press STOP (or wait until the program switches it off) and measure the coil again.`, coilAt, '0V', 'V');
      if (vt(Fp(0), Kp(0)) === undefined) return ask(`${b.k}'s coil is off, yet the ${load} runs. Meter on V AC: measure across one of its main contacts, top (${PH[0]}) to bottom (${TT[0]}). An open contact reads voltage across it; a closed one about 0 V.`, Fp(0), Kp(0), 'VAC');
      if (vt(Fp(0), Kp(0)) < 30) return ask(`About 0 V across ${b.k}'s contact with its coil off: the main contacts are welded shut. Lock out and replace ${b.k}. Never trust a contactor to stop a ${load} for work: that is what the disconnect and your lock are for.`, null);
      return ask(`${b.k}'s ${PH[0]} contact is open. Check the other two the same way.`, Fp(1), Kp(1), 'VAC');
    }
    // 1. the three phases where they enter the contactor (the fuse bottoms): live whenever the disconnect is on
    const need = pairs.find(([i, j]) => vt(Fp(i), Fp(j)) === undefined);
    const lows = pairs.filter(([i, j]) => vt(Fp(i), Fp(j)) !== undefined && vt(Fp(i), Fp(j)) < 400);
    if (!lows.length && need) {
      if (!on) return ask(`Start where the power enters ${b.k || b.load}. Voltage checks need the power on: turn it on, meter on V AC, and measure the bottoms of its fuses phase to phase.`, null);
      return ask(vt(Fp(0), Fp(1)) === undefined ? `Start where the power enters ${b.k || b.load}: meter on V AC, measure the bottoms of its fuses phase to phase, ${PH[0]} to ${PH[1]}, ${PH[1]} to ${PH[2]} and ${PH[2]} to ${PH[0]}. Each should read about 480 V.` : `Next pair at the fuse bottoms: ${PH[need[0]]} to ${PH[need[1]]}.`, Fp(need[0]), Fp(need[1]), 'VAC');
    }
    if (lows.length) {
      const common = [0, 1, 2].find(p => lows.length >= 2 && lows.every(([i, j]) => i === p || j === p));
      const g = common !== undefined ? common : lows[0][0];
      const tried = [0, 1, 2].filter(p => vt('pw:B' + (p + 1), Fp(p)) !== undefined), found = tried.find(p => vt('pw:B' + (p + 1), Fp(p)) > 100);
      if (found === undefined) {
        if (!on) return ask('Turn the power back on to measure across the fuses.', null);
        const nx = [g, 0, 1, 2].find(p => !tried.includes(p));
        if (nx === undefined) return ask('All three fuses read about 0 V across them now. Measure the three phases at the fuse bottoms again.', Fp(0), Fp(1), 'VAC');
        return ask(`${lows.length > 1 && common !== undefined ? `Both low pairs include ${PH[common]}: that phase is missing` : 'One phase is missing'} below the fuses. Measure across each fuse, top to bottom (V AC): a good fuse reads about 0 V across it, a blown one reads voltage. Try ${fz(nx)}.`, 'pw:B' + (nx + 1), Fp(nx), 'VAC');
      }
      if (S.gnd[n] != null && rt(Mp(S.gnd[n]), `pw:M${n}.G`) === undefined) return ask(`${fz(found)} is blown. Fuses blow for a reason: before you put a new one in, lock out and check ${b.load}'s windings to its frame on Ω (T1, T2 and T3 to the ground screw in ${box}). A good motor reads OL.`, Mp(S.gnd[n]), `pw:M${n}.G`, 'R');
      if (S.gnd[n] != null) return ask(`${b.load}'s ${TT[S.gnd[n]]} winding is shorted to the frame: that is what blew ${fz(found)}, and it will blow every new fuse. Replace motor ${b.load}, then the fuse.`, null);
      return ask(`${fz(found)} reads voltage across it: it is blown. Lock out, check the ${load} to ground on Ω (OL is good), then replace ${fz(found)}.`, null);
    }
    // 2. the supply is good. A fault past the fuses: find it dead, on ohms
    if (openPast) {
      if (on) return ask(`All three phases reach ${b.k || b.load}, so the fault is further on${b.ol ? `, and ${b.ol} trips too fast to chase it live` : ''}. Lock out and switch the meter to Ω.`, b.k ? Fp(0) : Op(0), b.k ? Kp(0) : Op(1), 'R');
      if (b.k) {
        const pv = [0, 1, 2].map(p => rt(Fp(p), Kp(p)));
        const nx = pv.findIndex(v => v === undefined);
        if (nx >= 0) return ask(`Press "Push ${b.k} in by hand" on the meter, then measure across each of its main contacts, top to bottom. About 0 Ω is good. Contact ${2 * nx + 1}-${2 * nx + 2} next.`, Fp(nx), Kp(nx), 'R');
        const open = pv.map(v => v > 1);
        if (open.every(Boolean)) return ask(`All three contacts read well above 0 Ω (what you see is the motor through the other phases). Did you push ${b.k} in by hand first? Press "Push ${b.k} in by hand" on the meter and measure them again.`, Fp(0), Kp(0), 'R');
        if (open.some(Boolean)) return ask(`${b.k}'s ${PH[open.indexOf(true)]} contact reads ${WR().fmtR(pv[open.indexOf(true)])} even pushed in, the others about 0 Ω: it is burnt open. Replace ${b.k}.`, null);
      }
      const ov = pairs.map(([i, j]) => rt(Op(i), Op(j))), ox = ov.findIndex(v => v === undefined);
      const from = b.ol ? `${b.ol}'s output` : `${b.k}'s output`;
      if (ox >= 0) return ask(`${b.k ? `${b.k}'s contacts are good. Let go of it, then measure ` : 'Measure '}the circuit out to the ${load} from ${from}: ${TT[0]}-${TT[1]}, ${TT[1]}-${TT[2]} and ${TT[2]}-${TT[0]}. All three should read the same.`, Op(pairs[ox][0]), Op(pairs[ox][1]), 'R');
      const bad = phaseOff(ov);
      const mv = pairs.map(([i, j]) => rt(Mp(i), Mp(j))), mx = mv.findIndex(v => v === undefined);
      if (bad.kind === 'none') return ask(`The circuit from ${from} reads the same on all three pairs, so it is whole. Check the ${load} itself at ${box}.`, Mp(0), Mp(1), 'R');
      if (mx >= 0 && mv.filter(v => v !== undefined).length < 3) return ask(`${bad.text} Is it the cable or the ${load}? Measure the same pairs at ${box}, ${TT[pairs[mx][0]]}-${TT[pairs[mx][1]]} next.`, Mp(pairs[mx][0]), Mp(pairs[mx][1]), 'R');
      const atBox = phaseOff(mv);
      if (atBox.kind === 'none') return ask(`At ${box} all three pairs read the same, but not from ${from}: the cable between them is broken (the ${TT[bad.ph]} conductor). Replace the ${b.load} cable.`, null);
      return ask(heater ? `${box} shows the same: an element inside is burnt out. Replace the ${b.load} elements.` : `${box} shows the same open ${TT[atBox.ph]}: the ${TT[atBox.ph]} winding is open inside the motor. Replace motor ${b.load}.`, null);
    }
    if (!on) return ask(`With the power on and the ${load} running, measure its current with the clamp.`, null);
    if (heater) {
      if (at(Op(0)) === undefined) return ask(`Supply is good. With the heater on, clamp each of its three leads (meter on A). All three should draw about ${amps(b.fla)} A.`, Op(0), null, 'A');
      return ask(`The heater circuit checks out: ${amps(at(Op(0)))} A per lead. If it is still slow, look at the temperature control on the 24 V side.`, null);
    }
    // 3. it runs, then trips: compare its current with the nameplate
    if (current || (b.ol && brs(m, n).trip)) {
      if (at(Op(0)) === undefined) return ask(`Supply is good all the way. ${tripped(m, b) ? `Reset ${b.ol}, restart, and w` : 'W'}hile the motor runs, clamp a motor lead at ${b.ol}'s output (meter on A). Compare with the FLA on the motor's nameplate: ${amps(b.fla)} A.`, Op(0), null, 'A');
      const I = at(Op(0));
      if (I < 0.05) return ask(`The clamp read 0 A: the motor was not running. Reset ${b.ol}, restart, and clamp it while it runs.`, Op(0), null, 'A');
      if (I > b.fla * 1.05) return ask(`${b.load} draws ${amps(I)} A, over its ${amps(b.fla)} A FLA, and the same on every phase: the motor is working too hard. That is mechanical, a failing bearing or something dragging. Lock out and turn the shaft by hand: a rough, hot bearing means replace the motor.`, null);
      return ask(`${b.load} draws a normal ${amps(I)} A, so the overload should not trip. Check ${b.ol}'s dial: it must be set to the motor's FLA, ${amps(b.fla)} A. It is set to ${amps(dialOf(m, b))} A.`, null);
    }
    return ask(`The power to ${b.load} checks out. If it still does not run, look at the 24 V side: is ${b.k || 'it'} being switched on?`, null);
  }
  // Which phase the three pair readings point at: 'none' (all alike), 'open' (two pairs open, the third fine)
  function phaseOff(v) {
    if (v.some(x => x === undefined)) return { kind: 'unknown' };
    const pairs = [[0, 1], [1, 2], [2, 0]], inf = v.map(x => x === Infinity);
    if (inf.filter(Boolean).length >= 2) { const ok = inf.indexOf(false), ph = ok < 0 ? 0 : [2, 0, 1][ok]; return { kind: 'open', ph, text: `Two pairs read OL and both include ${TT[ph]}: ${TT[ph]} is open somewhere.` }; }
    const lo = Math.min(...v), hi = Math.max(...v);
    if (hi > lo * 1.25) { const k = v.indexOf(hi), ph = pairs[k][0]; return { kind: 'open', ph, text: `${TT[pairs[k][0]]}-${TT[pairs[k][1]]} reads much higher than the other two.` }; }
    return { kind: 'none' };
  }

  // ---------- Overview for the panel close-up and the prints ----------
  function view(m) {
    const N = net(m);
    return N.B.map(b => {
      const s = brs(m, b.n), c = st(m).cx;
      return { b, kin: s.kin || (b.k && [1, 2, 3].some(q => c[`k:${b.n}.${q}`] === 'weld')), trip: tripped(m, b), heat: Math.min(1, s.heat / OL_TRIP), dial: b.ol ? dialOf(m, b) : null,
        run: s.run, hum: s.hum, blown: b.fuses.filter(f => c['fu:' + f] === 'open') };
    });
  }
  // Q1, the machine's main breaker: the biggest branch fuse plus the other loads' full load amps (and the control
  // transformer), rounded down to a standard size but never below the biggest fuse, and 15 A at least (the smallest
  // standard breaker size)
  function mainA(m) {
    const B = net(m).B; if (!B.length) return 20;
    const big = B.reduce((a, b) => (b.fuseA > a.fuseA ? b : a), B[0]);
    const need = big.fuseA + B.filter(b => b !== big).reduce((t, b) => t + b.fla, 0) + 0.6;
    return Math.max(15, big.fuseA, FUSE_A.filter(a => a <= need).pop() || big.fuseA);
  }
  function setDial(m, n, a) { const b = brOf(m, n); if (!b || !b.ol) return; st(m).dial[n] = Math.max(b.range[0], Math.min(b.range[1], r2(a))); flush(m); }
  function nameplate(b) {
    if (b.kind === 'heater') return `${b.load}: ${b.kw} kW, 480 V, 3 PH, delta. ${amps(b.fla)} A per line.`;
    if (b.kind === 'drive') return `${b.load}: drive input 480 V, 3 PH. ${amps(b.fla)} A.`;
    return `${b.load}: ${b.kw || ''} kW, 460 V, 3 PH, 60 Hz, FLA ${amps(b.fla)} A, SF 1.15, 1750 RPM.`;
  }

  const api = { net, branches, st, brs, ctrlOK, keyAt, outputs, inputs, measure, note, taken, points, pointName, branchAt, isP: isP, liveAt, faults, causes, anyFault,
    repairs, repair, nextHint, resetOL, setDial, dialOf, view, nameplate, heatFrac, setFault, flush, tripped, steady, mainA, solveAC, V: { VLL, VPH, OL_TRIP, LRA, RUN } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  P.power = api;
})(typeof window !== 'undefined' ? window : globalThis);
