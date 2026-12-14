// Checks on the 480 V side (power.js) of every machine, without the 3D game:
//  - healthy: every contactor-fed load runs with its output on, no overload trips in 5 minutes, 480 V phase to
//    phase down every branch, 277 V phase to ground, 120 V on the control transformer's secondary
//  - every generated power breakdown: it shows (the load stops, its overload trips, it heats less, or the whole
//    machine goes dead), following the meter's "Where next?" hints from scratch ends at the right part, the right
//    repair is offered at the points of that branch, a wrong repair changes nothing, and after the repair (and an
//    overload reset) the load runs normally for 2 minutes
'use strict';

module.exports = function powerChecks(P, check, wantPlant) {
  const PW = P.power, W = P.wiring;
  const all = [];
  if (wantPlant('training')) for (const c of P.TRAINING_CELLS) all.push({ id: c.id, short: c.id, io: c.io });
  for (const k in P.PLANT_MODS) if (wantPlant(k)) for (const m of P.PLANT_MODS[k].machines()) all.push({ id: m.id, short: m.short, io: m.io, loads: m.loads });
  // the word the last hint must name for each cause
  const KEY = { fuse: f => f.fixes[0].split(':')[1], pole: (f, b) => b.k, weld: () => 'welded', cable: () => 'cable', dial: () => 'dial', bearing: () => 'bearing', winding: () => 'winding', ground: () => 'frame', element: () => 'element', fu1: () => 'FU1' };
  const mock = (m0, cmd, raw) => ({ id: m0.id, short: m0.short, io: m0.io, loads: m0.loads, loto: { power: true }, sim: { events: [], inputs: () => raw }, plc: { out: () => cmd } });

  for (const m0 of all) {
    const fails = [];
    let n = 0, nf = 0, okf = 0;
    const ok = (c, msg) => { n++; if (!c && fails.length < 4) fails.push(msg); };
    // ---- healthy ----
    const ON = Array(16).fill(true), m = mock(m0, ON, ON), N = PW.net(m);
    let res;
    for (let i = 0; i < 30000; i++) res = PW.outputs(m, ON, 0.01);
    for (const b of N.B) {
      if (b.k && b.outK != null) ok(res[b.outK] === true, `${b.load}: does not run when healthy`);
      ok(!PW.brs(m, b.n).trip, `${b.load}: overload trips when healthy`);
      const v1 = PW.measure(m, `pw:F${b.n}.1`, `pw:F${b.n}.2`, 'VAC').value, vm = PW.measure(m, `pw:M${b.n}.1`, `pw:M${b.n}.2`, 'VAC').value;
      ok(Math.abs(v1 - 480) < 5 && (b.kind === 'drive' || Math.abs(vm - 480) < 10), `${b.load}: reads ${v1.toFixed(0)} / ${vm.toFixed(0)} V, not 480`);
    }
    if (N.B.length) {
      const vL = PW.measure(m, 'pw:L1', 'pw:L2', 'VAC').value, vG = PW.measure(m, 'pw:L1', 'pw:PE', 'VAC').value, vX = PW.measure(m, 'pw:X1', 'pw:X2', 'VAC').value;
      ok(Math.abs(vL - 480) < 1 && Math.abs(vG - 277) < 1 && Math.abs(vX - 120) < 2, `supply reads ${vL.toFixed(0)} / ${vG.toFixed(0)} / ${vX.toFixed(0)} V`);
      ok(PW.ctrlOK(m), 'no control power when healthy');
    }
    // ---- every breakdown ----
    for (const f0 of PW.faults(mock(m0, ON, ON))) {
      nf++;
      const why = [], cmd = Array(16).fill(true), x = mock(m0, cmd, Array(16).fill(true));
      const f = PW.faults(x).find(y => y.id === f0.id), NX = PW.net(x), b = f.print === 'pw:ctl' ? null : NX.B.find(y => 'pw:' + y.n === f.print);
      const step = sec => { let r; for (let i = 0; i < sec * 100; i++) r = PW.outputs(x, cmd, 0.01); return r; };
      step(5);
      f.inject(x);
      // it shows
      let sym = false;
      if (f.cause === 'fu1') sym = !PW.ctrlOK(x);
      else if (f.cause === 'weld') { cmd[b.outK] = false; sym = step(2)[b.outK] === true; }
      else for (let t = 0; t < 120 && !sym; t++) { const r = step(1); sym = PW.tripped(x, b) || (b.outK != null && !r[b.outK]) || (b.kind === 'heater' && PW.brs(x, b.n).frac < 0.99); }
      if (!sym) why.push('no symptom');
      // the hints, from scratch, the way a player would follow them
      let verdict = null; const walk = [];
      for (let s = 0; s < 25; s++) {
        const h = PW.nextHint(x, f.print);
        if (!h) { why.push('no hint'); break; }
        if (!h.at) { verdict = h.text; break; }
        if (h.mode === 'R') x.loto.power = false; else if (!x.loto.power) { x.loto.power = true; step(0.5); }
        x.hold = h.mode === 'R' && /^pw:F/.test(h.at) && /^pw:K/.test(h.black || '') ? { ['K:' + b.n]: true } : null;
        if (h.mode === 'A') { for (let t = 0; t < 200 && PW.tripped(x, b); t++) { PW.resetOL(x, b.n); cmd[b.outK] = false; step(1); } cmd[b.outK] = true; step(4); }
        if (h.mode === 'V') { cmd.fill(false); step(0.5); }
        if (h.mode === 'VAC') step(0.2);
        let r;
        if (PW.isP(x, h.at) || PW.isP(x, h.black)) { r = PW.measure(x, h.at, h.black || '0V', h.mode); PW.note(x, h.at, h.black, h.mode, r.value); }
        else { r = W.measure(x, h.at, h.black || '0V', 'V'); W.note(x, h.at, h.black || '0V', 'V', r.value); }
        walk.push(`${h.mode} ${h.at}${h.black ? '~' + h.black : ''} = ${r.text}`);
      }
      if (!verdict) why.push('the hints never name a part: ' + walk.slice(-2).join(' | '));
      else if (!verdict.includes(KEY[f.cause](f, b))) why.push(`the last hint misses "${KEY[f.cause](f, b)}": ${verdict}`);
      // the right repair is offered on this branch (or the control power), a wrong one changes nothing
      const offered = new Set();
      for (const id of Object.keys(NX.nodes)) if (!NX.nodes[id].hidden && (!b || NX.nodes[id].br === b.n || !NX.nodes[id].br)) PW.repairs(x, id).forEach(r => offered.add(r.id));
      for (const id of f.fixes) if (!offered.has(id)) why.push('repair not offered: ' + id);
      const wrong = [...offered].find(id => !f.fixes.includes(id) && !/^pw-fuse/.test(id));
      if (wrong && !PW.repair(x, wrong).none) why.push('a wrong repair changed something: ' + wrong);
      // repair, reset the overload once it has cooled, run for 2 minutes
      x.loto.power = false; x.hold = null; f.repair(x); x.loto.power = true; cmd.fill(true);
      for (let t = 0; t < 200 && b && PW.tripped(x, b); t++) { PW.resetOL(x, b.n); step(1); }
      if (!f.fixed(x)) why.push('still broken after the repair');
      let bad = f.cause === 'fu1' && !PW.ctrlOK(x);
      for (let t = 0; t < 120 && b && !bad; t++) { const r = step(1); bad = (b.k && b.outK != null && !r[b.outK]) || PW.tripped(x, b) || (b.kind === 'heater' && PW.brs(x, b.n).frac < 0.99); }
      if (bad) why.push('does not run normally after the repair');
      if (why.length) { if (fails.length < 4) fails.push(`${f.id}: ${why.join('; ')}`); } else okf++;
    }
    check('power', m0.id, !fails.length && okf === nf, `${N.B.length} branches, ${n} healthy checks, ${okf} of ${nf} breakdowns OK${fails.length ? ': ' + fails.join(' / ') : ''}`);
  }
};
