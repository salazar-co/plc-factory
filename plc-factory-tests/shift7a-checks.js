// Checks on shifts in your factory (step 6 Part 7a: bottling.js factoryFaults and the table's and checkweigher's
// breakdowns, accept.js prodKey; shift.js and menu.js are checked in the browser part shift7a), without the 3D game:
//  - the breakdowns of a nine-machine factory with everything yours: the bottling plant's moved onto your machines by
//    type, the table's and the checkweigher's own; each on one of your machines, with a part to inspect and its fix
//  - the handshake wire only where the handshake is a wire; the monoblock takes the filler's and the capper's
//  - the production key is the same after the save is read again (a machine between others is installed out of order)
//  - the new breakdowns on the line: each one shows (less made) and the line runs again after the fix
'use strict';

module.exports = function shift7aChecks(P, check) {
  const G = 'shift7a', F = P.FACTORY, BT = P.BOTTLE, FL = P.faults, LK = P.LINK, A = P.ACCEPT;
  if (!BT || !BT.factoryFaults || !A) { check(G, 'Part 7a loaded', false, 'BOTTLE.factoryFaults is missing'); return; }
  const yours = require('./yours.js');
  const clone = o => JSON.parse(JSON.stringify(o));
  const job = sh => { let f = F.norm({ v: 1, name: 'T', product: 'bottles', size: '1000', rate: 360 }); f.layout = F.suggest(f, sh || false); f.plan = clone(f.layout); return F.norm(f); };

  const f = job({ extra: { checkw: 'capper', accum: 'blabeler' } }), probs = yours(P, f);
  if (probs.length) { check(G, 'a factory with everything yours', false, probs.join('; ')); return; }

  // ---- the breakdowns ----
  {
    const M = F.machines(F.norm(clone(f))), fl = BT.factoryFaults(M), ids = M.map(m => m.id), bad = [];
    for (const x of fl) {
      const m = M.find(q => q.id === x.cell), part = m && BT.PARTS_BY_TYPE[m.st] && BT.PARTS_BY_TYPE[m.st][x.fix.part];
      if (!m) bad.push(x.id + ' on no machine');
      else if (!part || !(part.actions || []).some(a => a[0] === x.fix.action)) bad.push(`${x.id}: no ${x.fix.part} ${x.fix.action} on the ${m.st}`);
      if (!x.call || !x.hint || !x.title || typeof x.inject !== 'function' || typeof x.repair !== 'function') bad.push(x.id + ' incomplete');
    }
    const want = ['f1-hopper', 'f1-dswire', 'f2-nozzle', 'f3-drift', 'f3-range', 'f3-drip', 'f4-chute', 'f4-clutch', 'f10-stuck', 'f10-confeye', 'f10-tare', 'f5-pulse', 'f5-splice', 'f9-fulleye', 'f6-vac', 'f7-paleye'];
    check(G, 'breakdowns on your machines', !bad.length && fl.map(x => x.id).join() === want.join() && fl.every(x => ids.includes(x.cell) && !/^b\d/.test(x.cell)),
      bad.join('; ') || `${fl.length}: ${fl.map(x => x.id).join(' ')}`);
    // over EtherNet/IP there is no handshake wire to break; the monoblock gets the filler's and the capper's breakdowns
    const fn = job(), pn = yours(P, fn, { net: true }), Mn = F.machines(F.norm(clone(fn))), fln = BT.factoryFaults(Mn);
    const Mm = F.machines(job({ mono: true })), flm = BT.factoryFaults(Mm), mono = flm.filter(x => x.cell === F.idOf('fillcap')).map(x => x.from).sort().join();
    check(G, 'handshake wire and the monoblock', !pn.length && !fln.some(x => /dswire/.test(x.id)) && fln.length === 11 && mono === 'b3-drift,b3-drip,b3-range,b4-chute,b4-clutch',
      `${pn.length ? pn.join('; ') : 'over the network: ' + fln.length + ' breakdowns, no handshake wire'}; the monoblock: ${mono}`);
  }

  // ---- the production key across a save round trip ----
  {
    const k = A.prodKey(f), g = F.norm(clone(f));
    check(G, 'production key survives a reload', !!k && k === A.prodKey(g) && !A.blockers(g).length, `${k} / ${A.prodKey(g)}; ${A.blockers(g).length} temporary`);
  }

  // ---- the new breakdowns on the line ----
  {
    const INJ = 90, REP = 200, END = 330;
    const run = fid => {
      P.seed(11); const M = F.machines(F.norm(clone(f))), Z = new Array(16).fill(false);
      for (const m of M) { m.plc = new P.PLC(); m.plc.load(m.good); m.loto = { power: true }; }
      const fl = fid ? BT.factoryFaults(M).find(x => x.id === fid) : null, m = fl ? M.find(x => x.id === fl.cell) : null, starts = [0.5];
      let before = 0, during = 0, base = null, ok;
      for (let i = 0; i < END * 100; i++) {
        const t = i / 100;
        for (const x of M) { x.sim.startHeld = starts.some(s => t > s && t < s + 0.3); x.sim.resetHeld = starts.some(s => t > s - 0.6 && t < s - 0.2); }
        if (fl && i === INJ * 100) fl.inject(m);
        if (i === INJ * 100) before = M[0].line.stats.made;
        if (i === REP * 100) {
          during = M[0].line.stats.made;
          // the crew's repair, locked out, with the jams cleared and the reject bins emptied; then RESET and START
          if (fl) { fl.repair(m); if (!fl.noLockout) m.loto.power = false; }
          for (const x of M) { if (x.sim.clearJam) x.sim.clearJam(); if (x.st === 'checkw') x.sim.doorT = 4; }
          starts.push(REP + 1); base = m ? BT.counters(m) : null;
        }
        if (i === REP * 100 + 2 && m) m.loto.power = true;
        LK.tick(M, 0.01);
        for (const x of M) { x.plc.setInputs(FL.elecIn(x, x.sim.inputs(), 0.01)); if (x.sim.analog) x.plc.setAnalog(P.lx.ai(x.sim)); x.plc.scan(10); x.sim.applyOutputs(FL.elecOut(x, x.loto.power ? x.plc.out() : Z)); if (x.sim.setAO) x.sim.setAO(x.plc.AO); x.sim.step(0.01); }
        for (const x of M) x.sim.events.length = 0;
        if (base && BT.counters(m).bad > base.bad) base = BT.counters(m);
        if (base && ok === undefined && BT.runningOK(m, base)) ok = Math.round(t - REP);
      }
      return { made: during - before, ok };
    };
    const N = run(null), out = [];
    let good = N.made > 30;
    for (const id of ['f9-fulleye', 'f10-stuck', 'f10-confeye', 'f10-tare']) {
      const r = run(id), shows = r.made < 0.85 * N.made;
      good = good && shows && r.ok !== undefined;
      out.push(`${id} ${r.made} made${shows ? '' : ' (NO SYMPTOM)'}, ${r.ok !== undefined ? 'runs ' + r.ok + ' s after the fix' : 'DOES NOT RUN AGAIN'}`);
    }
    check(G, 'table and checkweigher breakdowns on the line', good, `normally ${N.made} made in ${REP - INJ} s; ${out.join('; ')}`);
  }
};
