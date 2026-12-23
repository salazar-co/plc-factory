// Checks on the breakdowns in the systems you built (step 6 Part 7c: link.js, net.js and air.js faults and parts, the
// drives' bearing and the machines' air leak hooks; shift.js, the cabinet and the halls are checked in the browser part
// shift7c), without the 3D game:
//  - the breakdowns on a line with everything yours and two drives on EtherNet/IP: each with a part to look at on the
//    machine it is called on, which has its fix; none on the unscrambler's handshake (its own breakdown covers it), no
//    air leak on the rinser; handshakes over EtherNet/IP have no cable to break
//  - a crushed patch cable looks plugged in, and plugging it back does nothing
//  - each kind of breakdown on the line: it shows (the machine before waits, a connection timed out, F007, loose caps,
//    dropped bottles), and the line runs again after the fix (the machine locked out and its air dumped)
'use strict';

module.exports = function sys7cChecks(P, check) {
  const G = 'sys7c', F = P.FACTORY, BT = P.BOTTLE, FL = P.faults, LK = P.LINK, N = P.NET, A = P.AIR;
  if (!LK.faults || !N.faults || !A.faults) { check(G, 'Part 7c loaded', false, 'LINK/NET/AIR.faults is missing'); return; }
  const yours = require('./yours.js');
  const clone = o => JSON.parse(JSON.stringify(o));
  const fresh = () => { const f = F.norm({ v: 1, name: 'T', product: 'bottles', size: '1000', rate: 360 }); f.layout = F.suggest(f, { extra: { checkw: 'capper', accum: 'blabeler' } }); f.plan = clone(f.layout); return F.norm(f); };
  // the unscrambler's belt and the palletizer's pallet conveyor on drives started and sped over EtherNet/IP
  const DRV = { 'unscrambler:M1': { 46: 5, 47: 15 }, 'palletizer:M2': { 46: 5, 47: 15 } };
  const power = (sw, cw, W) => { for (const id in DRV) { const lead = sw.br[id].leads; sw.br[id] = W.sizeBranch(W.motorOf(cw, id), { vfd: true }); sw.br[id].leads = lead; Object.assign(sw.br[id].p, DRV[id]); } };
  const f = fresh(), probs = yours(P, f, { power });
  if (probs.length) { check(G, 'a factory with everything yours', false, probs.join('; ')); return; }
  const line = () => { P.seed(11); const M = F.machines(F.norm(clone(f))); for (const m of M) { m.plc = new P.PLC(); m.plc.load(m.good); m.loto = { power: true }; } return M; };
  const all = M => [LK, N, A].flatMap(X => X.faults(M));
  const Z = new Array(16).fill(false);

  // ---- the breakdowns and their parts ----
  {
    const M = line(), fl = all(M), bad = [], ids = fl.map(x => x.id);
    for (const x of fl) {
      const m = M.find(y => y.id === x.cell), part = m && FL.PARTS[m.id] && FL.PARTS[m.id][x.fix.part];
      if (!part) { bad.push(`${x.id}: no part ${x.fix.part} on ${x.cell}`); continue; }
      if (!part.actions.some(a => a[0] === x.fix.action)) bad.push(`${x.id}: ${x.fix.part} has no ${x.fix.action}`);
      if (part.actions.length < 2) bad.push(`${x.id}: nothing wrong to choose at ${x.fix.part}`);
      if (!x.call || !x.hint || !x.title || !x.repairNote || typeof x.inject !== 'function' || typeof x.repair !== 'function' || x.loto || x.noLockout) bad.push(x.id + ' incomplete');
      if (/undefined|NaN|\[object/.test(x.call + x.hint + x.title + x.repairNote)) bad.push(x.id + ': ' + x.call);
      try { const t = part.look(m.sim, m), r = part.meter(m.sim, m); if (!t || !r.length || /undefined|NaN/.test(t + JSON.stringify(r))) bad.push(x.fix.part + ': ' + t); } catch (e) { bad.push(`${x.fix.part}: ${e.message}`); }
    }
    const want = ['f2-hsbreak', 'f3-readyburnt', 'f6-hsbreak', 'f7-readyburnt', 'f3-netcable-VB1', 'f7-netcable-RIO1', 'f1-netcable-VFD1', 'f1-bearing-VFD1', 'f7-bearing-VFD1', 'f4-airleak', 'f10-airleak', 'f6-airleak'];
    const miss = want.filter(id => !ids.includes(id)), extra = ids.filter(id => /^f1-hsbreak|^f2-readyburnt|^f2-airleak|^f3-airleak|^f5-airleak/.test(id));
    check(G, 'breakdowns in your cables, network, drives and air', !bad.length && !miss.length && !extra.length && ids.length === 23,
      bad.concat(miss.map(id => 'missing ' + id), extra.map(id => 'not wanted ' + id)).join('; ') || `${ids.length}: ${ids.join(' ')}`);
  }

  // ---- over EtherNet/IP: no cable to break; a crushed patch cable looks plugged in ----
  {
    const g = fresh(), pr = yours(P, g, { net: true }), bad = pr.slice();
    if (!pr.length) {
      P.seed(11); const M = F.machines(F.norm(clone(g))), fl = all(M);
      if (fl.some(x => /hsbreak|readyburnt/.test(x.id))) bad.push('handshake breakdowns over EtherNet/IP: ' + fl.filter(x => /hsbreak|readyburnt/.test(x.id)).map(x => x.id).join());
      const fil = M.find(m => m.st === 'filler'), x = fl.find(y => y.id === fil.id + '-netcable-VB1');
      if (!x) bad.push('no VB1 cable breakdown'); else {
        x.inject(fil);
        if (N.pulled(fil, 'VB1') || N.isUp(fil, 'VB1')) bad.push('crushed: ' + [N.pulled(fil, 'VB1'), N.isUp(fil, 'VB1')]);
        N.plug(fil, 'VB1'); if (N.isUp(fil, 'VB1')) bad.push('plugging it back fixed a crushed cable');
        const st = N.status(fil), port = st.sw && st.sw.ports.find(p => p.id === 'VB1'); if (!port || port.link) bad.push('the switch port\'s link light: ' + JSON.stringify(port));
        x.repair(fil); if (!N.isUp(fil, 'VB1')) bad.push('a new cable did not bring it back');
      }
    }
    check(G, 'handshakes over EtherNet/IP, a crushed patch cable', !bad.length, bad.join('; ') || 'no handshake cable breakdowns over EtherNet/IP; the crushed VB1 cable looks plugged in, its link light off, plugging it back does nothing, a new one brings it back');
  }

  // ---- each kind on the line: it shows, and the line runs again after the fix ----
  {
    const INJ = 90, REP = 160, END = 260;
    const run = fid => {
      const M = line(), fl = fid ? all(M).find(x => x.id === fid) : null, c = fl ? M.find(m => m.id === fl.cell) : M[0], starts = [0.5];
      let before, during, base, ok, said = [], meter = '';
      for (let i = 0; i < END * 100; i++) {
        const t = i / 100;
        for (const x of M) { x.sim.startHeld = starts.some(s => t > s && t < s + 0.3); x.sim.resetHeld = starts.some(s => t > s - 0.6 && t < s - 0.2); }
        if (fl && i === INJ * 100) fl.inject(c);
        if (i === INJ * 100) before = M[0].line.stats.made;
        if (fl && i === (REP - 5) * 100) meter = FL.PARTS[c.id][fl.fix.part].meter(c.sim, c).map(r => r.join(': ')).join('; ');
        if (i === REP * 100 - 300) { c.loto.power = false; c.loto.lock = true; c.sim.dumped = true; }
        if (i === REP * 100) {
          during = M[0].line.stats.made;
          if (fl) fl.repair(c);
          c.loto.power = true; c.loto.lock = false; c.sim.dumped = false;
          if (c.plc.mode === 'FAULT') N.clearFault(c);
          for (const x of M) { if (x.sim.clearJam) x.sim.clearJam(); if (x.st === 'checkw') x.sim.doorT = 4; }
          starts.push(REP + 1.5); base = BT.counters(c);
        }
        if (i === REP * 100 + 300 && c.plc.mode !== 'RUN') { c.plc.mode = 'RUN'; starts.push(t + 0.7); } // PROG, then RUN once it is connected
        if (i > REP * 100 && i % 100 === 0) for (const x of M) if (x.st === 'checkw' && x.sim.binN >= 30 && !x.sim.doorT) x.sim.doorT = 4;
        if (i > REP * 100 && i % 2000 === 0) starts.push(t + 0.7);
        LK.tick(M, 0.01);
        for (const x of M) { x.plc.setInputs(FL.elecIn(x, x.sim.inputs(), 0.01)); if (x.sim.analog) x.plc.setAnalog(P.lx.ai(x.sim)); x.plc.scan(10); x.sim.applyOutputs(FL.elecOut(x, x.loto.power ? x.plc.out() : Z, 0.01)); if (x.sim.setAO) x.sim.setAO(x.plc.AO); x.sim.step(0.01); }
        for (const x of M) { if (t > INJ && t < REP && x.sim.events.length) said.push(...x.sim.events.map(e => x.id + ': ' + e)); x.sim.events.length = 0; }
        if (base && BT.counters(c).bad > base.bad) base = BT.counters(c);
        if (base && ok === undefined && BT.runningOK(c, base)) ok = Math.round(t - REP);
      }
      return { made: during - before, ok, said: [...new Set(said)].join(' | '), meter };
    };
    const norm = run(null), bad = [], got = [];
    const cases = [
      ['f4-hsbreak', r => r.made < norm.made / 3 && /DS_READY \(I:0\/7\): 0 V/.test(r.meter) && /across its contact: 0 V \(closed\)/.test(r.meter)],
      ['f10-readyburnt', r => r.made < norm.made / 3 && /Across its contact: 24 V \(open\)/.test(r.meter)],
      ['f3-netcable-VB1', r => r.made < norm.made / 3 && /f3: I\/O fault VB1 #0203 Connection timed out/.test(r.said)],
      ['f1-bearing-VFD1', r => r.made < norm.made / 3 && /f1: VFD1: F007 Motor Overload\. It ran a few seconds/.test(r.said)],
      ['f4-airleak', r => /f4: Low air: 3\.\d+ bar at the Capper \(.* a loud hiss/.test(r.said) && /loose cap/.test(r.said)],
      ['f6-airleak', r => /f6: Low air: 3\.\d+ bar at the Case packer/.test(r.said) && /dropped bottles/.test(r.said)]];
    for (const [id, shows] of cases) {
      const r = run(id); got.push(`${id}: ${r.made} made, runs ${r.ok === undefined ? 'NO' : r.ok + ' s'} after`);
      if (!shows(r)) bad.push(`${id} does not show: made ${r.made} of ${norm.made}; ${r.meter}; ${r.said.slice(0, 300)}`);
      if (r.ok === undefined) bad.push(`${id}: the line does not run again after the fix`);
    }
    check(G, 'your systems\' breakdowns on the line', !bad.length, bad.join(' / ') || `normally ${norm.made} made in 70 s; ${got.join('; ')}`);
  }
};
