// Checks on the 24 V wiring model (wiring.js) of every machine, without the 3D game:
//  - healthy circuits: every input follows its device, every output reaches its load, ohms readings make sense
//  - every generated circuit breakdown: the PLC loses the signal (or the load loses power), the meter shows where,
//    one of the repairs offered at the points of that circuit fixes it, and not too many do
//  - following the meter's "Where next?" hints from scratch ends at the right part, for every breakdown
//  - every circuit that can be broken on a shift switches on at some point in a normal run (so a break shows)
'use strict';

module.exports = function wiringChecks(P, check, wantPlant) {
  const W = P.wiring, F = P.faults;
  const all = [];
  if (wantPlant('training')) for (const c of P.TRAINING_CELLS) all.push({ id: c.id, short: c.id, io: c.io, plant: 'training' });
  for (const k in P.PLANT_MODS) if (wantPlant(k)) for (const m of P.PLANT_MODS[k].machines()) all.push({ id: m.id, short: m.short, io: m.io, loads: m.loads, plant: k });
  const mock = (m, raw, cmd, power) => { m.sim = { inputs: () => raw, flt: {}, events: [] }; m.plc = { out: () => cmd }; m.loto = { power: power !== false }; m.elec = null; m._net = null; m.hold = null; return m; };
  const ON = Array(16).fill(true), OFF = Array(16).fill(false);

  for (const m0 of all) {
    const fails = [], N = W.net(mock(m0, ON, ON));
    let n = 0;
    const ok = (c, msg) => { n++; if (!c && fails.length < 3) fails.push(msg); };
    // healthy, everything on, then everything off
    let m = mock(m0, ON, ON), I = W.inputs(m, ON, 0.01), O = W.outputs(m, ON, 0.01);
    for (const lp of N.inLoops) { ok(I[lp.k], `${lp.d.addr} not ON`); const v = parseFloat(W.volts(m, lp.d.addr)); ok(v > 23 && v < 24.2, `${lp.d.addr} reads ${v}`); }
    for (const lp of N.outLoops) { ok(O[lp.k], `${lp.d.addr} not ON`); ok(W.measure(m, lp.d.line + ':a', lp.d.line + ':b', 'V').value > 22, `${lp.d.addr} load voltage`); }
    m = mock(m0, OFF, OFF); I = W.inputs(m, OFF, 0.01); O = W.outputs(m, OFF, 0.01);
    for (const lp of N.inLoops) { ok(!I[lp.k], `${lp.d.addr} not OFF`); ok(parseFloat(W.volts(m, lp.d.addr)) < 1, `${lp.d.addr} off voltage`); }
    for (const lp of N.outLoops) ok(!O[lp.k], `${lp.d.addr} out not OFF`);
    // ohms, locked out
    m = mock(m0, ON, OFF, false);
    for (const lp of N.inLoops) ok(W.measure(m, 'X' + lp.d.term + ':f', lp.d.line + ':o', 'R').value < 1, `${lp.d.addr} cable ohms`);
    for (const lp of N.outLoops) { const r = W.measure(m, lp.d.line + ':a', lp.d.line + ':b', 'R').value; ok(r > 50 && r < 6000, `${lp.d.addr} coil ohms ${r}`); }
    ok(W.measure(mock(m0, ON, ON), 'X1', '0V', 'R').text === 'LIVE', 'ohms allowed on a live circuit');
    // every breakdown: symptom, the meter shows it, a repair fixes it, the hints lead there
    let nf = 0, hintsOK = 0, hintsN = 0;
    for (const f of W.circuitFaults(mock(m0, ON, ON))) {
      nf++;
      const lp = N.loops.find(l => l.d && l.d.addr === f.print && !l.hmi);
      m = mock(m0, ON, ON); f.inject(m);
      for (let i = 0; i < 60; i++) { I = W.inputs(m, ON, 0.01); O = W.outputs(m, ON, 0.01); }
      if (f.cause === 'conn') { let off = false; for (let i = 0; i < 3000 && !off; i++) off = !W.inputs(m, ON, 0.01)[lp.k]; ok(off, `${f.id} never drops out`); continue; }
      ok(lp.isIn ? !I[lp.k] : !O[lp.k], `${f.id}: no symptom`);
      if (f.cause === 'short') ok(m.elec.f2, `${f.id}: F2 did not blow`);
      if (f.cause === 'shorted') ok(m.elec.f3, `${f.id}: F3 did not blow`);
      const pts = [...new Set(lp.path.concat([lp.d.line + ':n', lp.d.line + ':b', '200', '300', 'PS+']))];
      const reps = [...new Set(pts.flatMap(p => W.repairs(m, p).map(r => r.id)))];
      const right = reps.filter(id => {
        const mm = mock(m0, ON, ON); f.inject(mm); for (let i = 0; i < 60; i++) { W.inputs(mm, ON, 0.01); W.outputs(mm, ON, 0.01); }
        W.repair(mm, id); if (f.cause === 'short') W.repair(mm, 'fuse:F2'); if (f.cause === 'shorted') W.repair(mm, 'fuse:F3');
        return f.fixed(mm);
      });
      ok(right.length >= 1 && right.length <= 2, `${f.id}: ${right.length} repairs fix it (${reps.join(', ')})`);
      // follow the hints with the black lead on 0V
      const mh = mock(m0, ON, ON); f.inject(mh); for (let i = 0; i < 60; i++) { W.inputs(mh, ON, 0.01); W.outputs(mh, ON, 0.01); }
      let h = null;
      for (let s = 0; s < 8; s++) { h = W.nextHint(mh, f.print); if (!h || !h.at) break; W.note(mh, h.at, '0V', 'V', W.measure(mh, h.at, '0V', 'V').value); }
      const want = { x1: /not making contact in X1|loose under its screw/, plc: /loose under the card's screw/, cable: /cable|field wire|return wire|\+24V wire/, dev: /has failed|contact itself|itself|Replace|Ω \(open/, card: /card has failed|replace the (input|output) card/i, short: /F2 has 24 V on top/, shorted: /F3 has 24 V on top/, blue: /blue 0V wire/, coil: /has failed|open = burnt/, ret: /return wire/ }[f.cause];
      hintsN++; if (h && want && want.test(h.text)) hintsOK++; else if (fails.length < 3) fails.push(`${f.id}: hints end at "${h ? h.text.slice(0, 80) : 'nothing'}"`);
    }
    n += hintsN;
    check('wiring', `${m0.id} circuit`, !fails.length && hintsOK === hintsN, `${n - fails.length} of ${n} checks, ${nf} breakdowns, hints right ${hintsOK} of ${hintsN}${fails.length ? ': ' + fails.join('; ') : ''}`);
  }

  // every circuit a shift can break switches on in a normal run (otherwise breaking it would show nothing)
  const quiet = [];
  if (wantPlant('training')) for (const c of P.TRAINING_CELLS) {
    P.seed(7);
    const plc = new P.PLC(); plc.load(F.goodProgram(c.id, P)); plc.mode = 'RUN';
    const m = { id: c.id, short: c.id, io: c.io, sim: new c.Sim(), plc, loto: { power: true } }, sI = {}, sO = {};
    for (let i = 0; i < 16000; i++) {
      const t = i / 100;
      if (c.id === 'c4') { const idle = !plc.out().slice(0, 4).some(Boolean); m.sim.startHeld = idle && (t % 3) < 0.3; }
      else { m.sim.startHeld = t >= 1 && t < 1.3; if (['c3', 'c5', 'c6'].includes(c.id)) m.sim.resetHeld = t >= 0.4 && t < 0.7; }
      const I = F.elecIn(m, m.sim.inputs(), 0.01); plc.setInputs(I); if (m.sim.analog) plc.setAnalog(m.sim.analog());
      plc.scan(10); const O = F.elecOut(m, plc.out(), 0.01); m.sim.applyOutputs(O); if (m.sim.setAO) m.sim.setAO(plc.AO); m.sim.step(0.01);
      I.forEach((v, k) => { if (v) sI[k] = 1; }); O.forEach((v, k) => { if (v) sO[k] = 1; });
    }
    for (const lp of W.net(m).loops) if (W.worthBreaking(lp) && !(lp.isIn ? sI : sO)[lp.k]) quiet.push(`${c.id} ${lp.d.addr}`);
  }
  for (const k in P.PLANT_MODS) {
    if (!wantPlant(k)) continue;
    const MOD = P.PLANT_MODS[k]; P.seed(11);
    const M = MOD.machines(), seen = {};
    for (const m of M) { m.plc = new P.PLC(); m.plc.load(m.good); m.loto = { power: true }; seen[m.id] = { I: {}, O: {} }; }
    for (let i = 0; i < 30000; i++) {
      const t = i / 100;
      for (const x of M) { x.sim.startHeld = t > 0.5 && t < 0.8; x.sim.resetHeld = t < 0.3; }
      for (const x of M) {
        const I = F.elecIn(x, x.sim.inputs(), 0.01); x.plc.setInputs(I); x.plc.setAnalog(x.sim.analog()); x.plc.scan(10);
        const O = F.elecOut(x, x.plc.out(), 0.01); x.sim.applyOutputs(O); x.sim.setAO(x.plc.AO); x.sim.step(0.01);
        I.forEach((v, j) => { if (v) seen[x.id].I[j] = 1; }); O.forEach((v, j) => { if (v) seen[x.id].O[j] = 1; });
      }
      for (const x of M) x.sim.events.length = 0;
    }
    for (const m of M) for (const lp of W.net(m).loops) if (W.worthBreaking(lp) && !(lp.isIn ? seen[m.id].I : seen[m.id].O)[lp.k]) quiet.push(`${m.id} ${lp.d.addr}`);
  }
  check('wiring', 'no silent breakdowns', !quiet.length, quiet.length ? 'never on in a normal run: ' + quiet.join(', ') : 'every circuit a shift can break switches on in a normal run');
};
