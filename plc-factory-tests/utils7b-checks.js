// Checks on the breakdowns in your utilities (step 6 Part 7b: util.js faults and parts, the lockout points, piping.js
// and air.js hooks; shift.js and the halls are checked in the browser part shift7b), without the 3D game:
//  - UCP-1's breakdowns on a line with everything yours (and an automated valve to the filler): each with a part to
//    inspect that has its fix, the pump's and the compressor's at their own lockout points
//  - the lockout points: a pump off at its starter's disconnect doesn't run in HAND and UCP-1 trips it when the filler
//    asks for it; a compressor off at its disconnect doesn't run and UCP-1 sees its fault contact open
//  - each breakdown on the line: it shows (less made, UCP-1's alarm, the drink warm), its call waits for that, and the
//    line runs again after the fix (locked out where it says, then RESET on UCP-1's HMI)
'use strict';

module.exports = function utils7bChecks(P, check) {
  const G = 'utils7b', F = P.FACTORY, BT = P.BOTTLE, FL = P.faults, LK = P.LINK, U = P.UTIL;
  if (!U || !U.faults || !U.parts) { check(G, 'Part 7b loaded', false, 'UTIL.faults is missing'); return; }
  const yours = require('./yours.js');
  const clone = o => JSON.parse(JSON.stringify(o));
  let f = F.norm({ v: 1, name: 'T', product: 'bottles', size: '1000', rate: 360 });
  f.layout = F.suggest(f, { extra: { checkw: 'capper', accum: 'blabeler' } }); f.plan = clone(f.layout); f = F.norm(f);
  // the suggested piping with an air-operated valve on the line to the filler
  const probs = yours(P, f, { piping: s => { s.runs.find(r => r.b && r.b.eq === 'filler').parts.push({ id: 'XV-103', kind: 'airop', s: 1.6 }); } });
  if (probs.length) { check(G, 'a factory with everything yours', false, probs.join('; ')); return; }
  const line = () => { P.seed(11); const M = F.machines(F.norm(clone(f))); for (const m of M) { m.plc = new P.PLC(); m.plc.load(m.good); m.loto = { power: true }; } return { M, u: M.find(m => m.kind === 'utility') }; };
  const Z = new Array(16).fill(false);
  const tick = M => { LK.tick(M, 0.01); for (const x of M) { x.plc.setInputs(FL.elecIn(x, x.sim.inputs(), 0.01)); if (x.sim.analog) x.plc.setAnalog(P.lx.ai(x.sim)); x.plc.scan(10); x.sim.applyOutputs(FL.elecOut(x, x.loto.power ? x.plc.out() : Z)); if (x.sim.setAO) x.sim.setAO(x.plc.AO); x.sim.step(0.01); } for (const x of M) x.sim.events.length = 0; };
  const want = ['u1-impeller-P-101', 'u1-cooler-C-1', 'u1-ttwet', 'u1-tvair', 'u1-zso-XV-103'];

  // ---- the breakdowns and their parts ----
  {
    const { u } = line(), fl = U.faults(u), PT = U.parts(u), bad = [];
    for (const x of fl) {
      const part = PT[x.fix.part];
      if (!part) { bad.push(`${x.id}: no part ${x.fix.part}`); continue; }
      if (!part.actions.some(a => a[0] === x.fix.action)) bad.push(`${x.id}: ${x.fix.part} has no ${x.fix.action}`);
      if (!x.call || !x.hint || !x.title || typeof x.inject !== 'function' || typeof x.repair !== 'function' || x.cell !== u.id) bad.push(x.id + ' incomplete');
      if (/^(pump|comp):/.test(x.fix.part) !== !!x.loto) bad.push(`${x.id}: its lockout point`);
      try { const t = part.look(u.sim, u), r = part.meter(u.sim, u); if (!t || !r.length) bad.push(x.fix.part + ': nothing to see'); } catch (e) { bad.push(`${x.fix.part}: ${e.message}`); }
    }
    check(G, 'breakdowns in your utilities', !bad.length && fl.map(x => x.id).join() === want.join(), bad.join('; ') || `${fl.length}: ${fl.map(x => `${x.id}${x.loto ? ' (lock out ' + x.loto + ')' : x.noLockout ? ' (no lockout)' : ' (lock out UCP-1)'}`).join(', ')}`);
  }

  // ---- the lockout points ----
  {
    const { M, u } = line(), rt = u.line.product, A = u.line.air, out = [];
    for (let i = 0; i < 2000; i++) { for (const x of M) x.sim.startHeld = i > 50 && i < 80; tick(M); }
    const ran = !!rt.motor['P-101'] && A.read('C-1').state !== 'off';
    U.lotoPt(u, 'P-101').power = false; U.lotoPt(u, 'C-1').power = false;
    rt.cycleHOA('P-101'); rt.cycleHOA('P-101'); // OFF, then HAND
    for (let i = 0; i < 400; i++) tick(M);
    const hand = rt.hoa['P-101'] === 'hand' && !rt.motor['P-101'];
    rt.cycleHOA('P-101'); // back to AUTO: the filler asks for it, UCP-1 trips it in 3 s
    for (let i = 0; i < 600; i++) tick(M);
    const fts = (u.sim.active || []).some(a => a.id === 'P-101:fts'), c1 = A.read('C-1'), cflt = (u.sim.active || []).some(a => a.id === 'C-1:flt');
    out.push(`running ${ran}; P-101 in HAND with its disconnect off: ${hand ? "doesn't run" : 'RUNS'}; in AUTO UCP-1 ${fts ? 'tripped it (failed to start)' : 'did NOT trip it'}; C-1 ${c1.state}${cflt ? ', UCP-1 sees its fault' : ', UCP-1 sees NO fault'}`);
    U.lotoPt(u, 'P-101').power = true; U.lotoPt(u, 'C-1').power = true;
    for (let i = 0; i < 600; i++) { u.sim.resetHeld = i > 100 && i < 130; for (const x of M) x.sim.startHeld = i > 200 && i < 230; tick(M); }
    const back = !!rt.motor['P-101'];
    out.push(`back on and RESET: P-101 ${back ? 'runs' : 'still stopped'}`);
    check(G, 'lockout points at the pump and the compressor', ran && hand && fts && c1.state === 'off' && cflt && back, out.join('; '));
  }

  // ---- each breakdown on the line ----
  {
    const INJ = 90, REP = 200, END = 420;
    const run = fid => {
      const { M, u } = line(), fl = fid ? U.faults(u).find(x => x.id === fid) : null, rt = u.line.product, starts = [0.5], resets = [], seen = new Set(), cw = M.find(x => x.st === 'checkw');
      let before = 0, during = 0, base = null, ok, ready, rej = 0, lastBin = 0, gap = 0;
      for (let i = 0; i < END * 100; i++) {
        const t = i / 100;
        for (const x of M) { x.sim.startHeld = starts.some(s => t > s && t < s + 0.3); x.sim.resetHeld = x === u && resets.some(s => t > s && t < s + 0.3); }
        if (i === INJ * 100) { before = M[0].line.stats.made; if (fl) fl.inject(u); }
        // the lockout the call asks for, 3 s before the repair
        if (fl && i === (REP - 3) * 100 && !fl.noLockout) { const L = fl.loto ? U.lotoPt(u, fl.loto) : u.loto; L.power = false; L.lock = true; }
        if (i === REP * 100) {
          during = M[0].line.stats.made;
          if (fl) { fl.repair(u); if (fl.loto) { const L = U.lotoPt(u, fl.loto); L.power = true; L.lock = false; } }
          u.loto.power = true;
          for (const x of M) { if (x.sim.clearJam) x.sim.clearJam(); if (x.st === 'checkw') x.sim.doorT = 4; }
          resets.push(REP + 0.5); starts.push(REP + 1.5); base = BT.counters(u);
        }
        if (fl && i === REP * 100 + 50 && /cooler/.test(fl.id)) { u.line.air.compMode(fl.loto, 'off'); u.line.air.compMode(fl.loto, 'auto'); }
        // the crew: empties a full reject bin, and starts the line again every 20 s after the fix
        if (i > REP * 100 && i % 100 === 0 && cw && cw.sim.binN >= 30 && !cw.sim.doorT) cw.sim.doorT = 4;
        if (i > REP * 100 && i % 2000 === 0) starts.push(t + 0.7);
        tick(M);
        if (t > INJ && t < REP) {
          for (const a of u.sim.active || []) seen.add(a.id);
          if (cw) { const n = cw.sim.binN || 0; if (n > lastBin) rej += n - lastBin; lastBin = n; }
          const T = rt.drinkT(), rd = rt.read('TT-101'), off = ((u.sim.flt.tOff || {})['TT-101'] || 0);
          if (T > 7.5 && rd && rd.t + off < 5.5) gap++;
          if (fl && ready === undefined && (!fl.ready || fl.ready(u)) && t - INJ > 10) ready = Math.round(t - INJ);
        }
        if (base && BT.counters(u).bad > base.bad) base = BT.counters(u);
        if (base && ok === undefined && BT.runningOK(u, base)) ok = Math.round(t - REP);
      }
      return { made: during - before, ok, ready, rej, seen: [...seen], gap };
    };
    const N = run(null), out = [];
    const shows = {
      'u1-impeller-P-101': r => r.made < 0.85 * N.made && r.seen.includes('P-101:dry'),
      'u1-cooler-C-1': r => r.seen.includes('C-1:flt'),
      'u1-ttwet': r => r.gap > 0 && !r.seen.some(a => /TT101/.test(a)),
      'u1-tvair': r => r.seen.includes('TT101:warm') && r.rej > 0,
      'u1-zso-XV-103': r => r.made < 0.85 * N.made && r.seen.includes('vflt')
    };
    let good = N.made > 30 && !N.seen.length;
    for (const id of want) {
      const r = run(id), sh = shows[id](r), ok = sh && r.ok !== undefined && r.ready !== undefined && r.ready <= 180;
      good = good && ok;
      out.push(`${id}: ${r.made} made, ${r.rej} rejected${r.seen.length ? ', UCP-1: ' + r.seen.join(' ') : ''}${id === 'u1-ttwet' ? `, ${r.gap / 100} s with the drink over 7.5 °C and TT-101 under 5.5 °C` : ''}${sh ? '' : ' (NO SYMPTOM)'}, called ${r.ready !== undefined ? r.ready + ' s in' : 'NEVER'}, ${r.ok !== undefined ? 'runs ' + r.ok + ' s after the fix' : 'DOES NOT RUN AGAIN'}`);
    }
    check(G, 'utilities breakdowns on the line', good, `normally ${N.made} made in ${REP - INJ} s${N.seen.length ? ' (UCP-1 alarms: ' + N.seen.join(' ') + ')' : ''}; ${out.join('; ')}`);
  }
};
