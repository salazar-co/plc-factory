// Checks on the ready-made plants' breakdowns on a shift (plc-factory/js/site.js faults and parts, with util.js, air.js
// and shift.js's rules for when a call opens and closes), without the 3D game. In each plant:
//  - the list: the lead compressor's cooler, the header transmitter drifting, a leak at each machine that shows one, a
//    tripped feeder at every machine; each has a part to look at with its fix, a lockout point where one is needed, and a
//    skill it counts toward
//  - UCP-1's own wiring breakdowns read as they should
//  - each kind on the running line: it shows (the beacon and the alarm, under 4 bar at the machine, a dead machine), the
//    call opens within its 4 minutes, the line runs again after the fix and the call can close, but not before
'use strict';

module.exports = function site4Checks(P, check, ONLY) {
  const G = 'site4', S = P.SITE, A = P.AIR, U = P.UTIL, FL = P.faults, Z = new Array(16).fill(false);
  if (!S.faults) { check(G, 'loaded', false, 'SITE.faults is missing'); return; }
  const PLANT = { bottling: P.BOTTLE, packaging: P.PACK, carparts: P.CARPARTS, bakery: P.BAKERY, water: P.WATER };
  const LEAKS = { bottling: 'capper casepacker', packaging: 'erector sealer labeler wrapper', carparts: 'coil press weld paint', bakery: 'mixer bagger', water: 'filter' };
  let plant;
  const boot = () => {
    P.seed(11);
    const M = PLANT[plant].machines(), u = S.attach(M);
    for (const m of M) { m.plc = new P.PLC(); m.plc.load(m.good); m.loto = { power: true, lock: false, dumped: false, tried: false, who: '' }; }
    S.wire(M);
    return { M, u, line: M[0].line, air: M[0].line.air };
  };
  const step = (g, held) => {
    for (const x of g.M) {
      const on = x.loto.power;
      x.sim.startHeld = held === 'start' && x.kind === 'station'; x.sim.resetHeld = held === 'reset';
      x.plc.setInputs(FL.elecIn(x, x.sim.inputs(), 0.01)); if (x.sim.analog) x.plc.setAnalog(P.lx.ai(x.sim)); x.plc.scan(10);
      const o = FL.elecOut(x, on ? x.plc.out() : Z, 0.01); x.sim.applyOutputs(on ? o : Z); if (x.sim.setAO) x.sim.setAO(x.plc.AO); x.sim.step(0.01); x.sim.events.length = 0;
    }
  };
  const run = (g, secs, held, until) => { for (let i = 0; i < secs * 100; i++) { step(g, held && i < 30 ? held : null); if (until && i % 10 === 0 && until()) return i / 100; } return until ? null : secs; };

  for (const id of Object.keys(S.SITES)) {
    if (ONLY && !ONLY.includes(id)) continue;
    S.use(id); plant = id;
    {
      const g = boot(), fl = S.faults(g.M), bad = [], st = g.M.filter(m => m.kind === 'station');
      const want = [`${g.u.id}-cooler-C-1`, `${g.u.id}-ptdrift-PT-201`].concat(LEAKS[id].split(' ').map(t => g.M.find(m => m.st === t).id + '-airleak'), st.map(m => m.id + '-feeder'));
      if (fl.map(f => f.id).join() !== want.join()) bad.push('the list: ' + fl.map(f => f.id).join(' '));
      for (const f of fl) {
        const m = g.M.find(x => x.id === f.cell), part = P.faults.PARTS[m.id] && P.faults.PARTS[m.id][f.fix.part];
        if (!part) { bad.push(`${f.id}: no part ${f.fix.part}`); continue; }
        if (!part.actions.some(a => a[0] === f.fix.action)) bad.push(`${f.id}: no ${f.fix.action} on ${f.fix.part}`);
        const say = () => part.look(m.sim, m) + JSON.stringify(part.meter(m.sim, m));
        const a = say(); f.inject(m); const b = say(); f.repair(m); if (/undefined|NaN/.test(a + b)) bad.push(f.id + ' says ' + a + b);
        if (/feeder|ptdrift/.test(f.id) && a === b && !/ptdrift/.test(f.id)) bad.push(f.id + ' shows nothing');
        const sk = P.SKILLS.kindOf(f), w = /feeder/.test(f.id) ? 'power' : /ptdrift/.test(f.id) ? 'analog' : 'air'; if (sk !== w) bad.push(`${f.id} counts toward ${sk}`);
        for (const t of [f.title, f.call, f.hint, f.repairNote]) if (!t || /undefined|NaN|—|–/.test(t)) bad.push(`${f.id}: "${t}"`);
      }
      const wf = P.wiring.circuitFaults(g.u, {}).concat(P.power.faults(g.u, {}));
      for (const f of wf) if (!f.title || !f.call || /undefined|NaN/.test(f.title + f.call + f.hint)) bad.push(`${f.id}: ${f.title} / ${f.call}`);
      check(G, id + ' breakdowns', !bad.length, bad.slice(0, 4).join('; ') || `${fl.length} in the plant's systems, each with its part, its fix and its skill; ${wf.length} in UCP-1's wiring`);
    }
    // one of each kind, on the running line
    const kinds = ['cooler', 'ptdrift', 'feeder'].concat(LEAKS[id].split(' ').map(t => 'airleak:' + t)), bad = [], notes = [];
    for (const k of kinds) {
      const g = boot(), ev = (g.line.stats || {}), [kind, type] = k.split(':'), fl = S.faults(g.M);
      const f = type ? fl.find(x => x.id === g.M.find(m => m.st === type).id + '-airleak') : kind === 'feeder' ? fl.filter(x => /-feeder$/.test(x.id))[1] || fl.find(x => /-feeder$/.test(x.id)) : fl.find(x => x.id.includes(kind));
      const m = g.M.find(x => x.id === f.cell), MOD = PLANT[id], closes = b => (!f.healthy || f.healthy(m)) && m.loto.power && !m.loto.lock && MOD.runningOK(m, b);
      run(g, 1); run(g, 90, 'start');
      f.inject(m);
      const us = type && g.air.users.find(s => s.u.id === type); let low = 99;
      const at = f.ready ? run(g, 240, null, () => f.ready(m)) : (run(g, 20, null, () => { if (us) low = Math.min(low, us.p); return false; }), 20);
      if (at === null) { bad.push(`${k}: nothing to see after 4 minutes`); continue; }
      run(g, 10);
      const act = (g.u.sim.active || []).map(a => a.id), beacon = g.u.sim.out[0];
      if (kind === 'cooler' && (!act.includes('C-1:flt') || !beacon || g.air.read('C-2').mode !== 'auto')) bad.push(`cooler: alarms ${act.join()}, beacon ${beacon}`);
      if (kind === 'ptdrift' && (!act.some(x => /low/.test(x)) || !beacon || g.air.read('R-1').p < 6)) bad.push(`ptdrift: alarms ${act.join()}, beacon ${beacon}, ${g.air.read('R-1').p.toFixed(1)} bar`);
      if (kind === 'feeder' && (m.loto.power || !m.loto.own.power || m.plc.out().some(Boolean) && m.sim.out.some(Boolean))) bad.push('feeder: the machine is not dead');
      if (us && !(low < 4)) bad.push(`${k}: ${low.toFixed(2)} bar left`);
      if (us && g.air.read('R-1').p < 5.8) bad.push(`${k}: it pulls the whole plant down to ${g.air.read('R-1').p.toFixed(1)} bar`);
      if (kind === 'feeder') { // closed on the short: bang. Off, locked: a lockout for the cable, not with only DS1 off
        const n = +f.loto.slice(1), say = [S.feederDo(n, 'on', 'T'), S.feederDo(n, 'lock', 'T'), S.feederDo(n, 'off', 'T')], t2 = S.feederDo(n, 'on', 'T'), F0 = S.list[n - 1], bang = F0.trip && !F0.on;
        S.feederDo(n, 'off', 'T'); m.loto.own.power = false; m.loto.own.lock = true; const own = S.breakerPt(f.loto).lock; m.loto.own.power = true; m.loto.own.lock = false;
        S.feederDo(n, 'lock', 'T'); const pt = S.breakerPt(f.loto);
        if (say[0] !== null || say[1] !== null || !say[2] || !bang || !/tripped again/.test(t2) || own || !pt.lock || pt.power) bad.push('feeder: its breaker ' + JSON.stringify([say, t2, own, pt.lock]));
      }
      f.repair(m);
      if (kind === 'feeder') { S.feederDo(+f.loto.slice(1), 'unlock', 'T'); S.feederDo(+f.loto.slice(1), 'on', 'T'); }
      if (kind === 'cooler') { if (closes({ a: -9, bad: 1e9 })) bad.push('cooler: the call closes with the compressor still shut down'); run(g, 5); }
      if (kind === 'ptdrift') { run(g, 5); if (closes({ a: -9, bad: 1e9 })) bad.push('ptdrift: the call closes with the alarm still on'); }
      if (kind === 'cooler') { // it cools before its controller lets it start again
        const t = run(g, 400, null, () => { if (g.air.read('C-1').mode === 'auto') g.air.compMode('C-1', 'off'); g.air.compMode('C-1', 'auto'); return f.healthy(m); }); if (t === null) bad.push('cooler: C-1 stays down'); else notes.push(`C-1 back ${Math.round(t)} s after the fix`); }
      for (const x of g.M) if (x.sim.clearJam) x.sim.clearJam();
      run(g, 2, 'reset'); let base = MOD.counters(m);
      const back = run(g, 420, 'start', () => { const c = MOD.counters(m); if (c.bad > base.bad) base = c; g.k = (g.k || 0) + 1; if (g.k % 200 === 0) { for (const x of g.M) { if (x.sim.clearJam) x.sim.clearJam(); x.sim.startHeld = true; } } return closes(base); });
      if (back === null) bad.push(`${k}: the line doesn't run again (${JSON.stringify(MOD.counters(m))})`);
      else notes.push(`${k.replace('airleak:', 'leak ')} ${us ? low.toFixed(1) + ' bar' : 'called at ' + Math.round(at) + ' s'}, runs again in ${Math.round(back)} s`);
    }
    check(G, id + ' on the line', !bad.length, bad.join('; ') || notes.join('; '));
    for (const k of Object.keys(P.faults.PARTS)) if (/^[a-z]u1$/.test(k)) delete P.faults.PARTS[k];
  }
  S.use(null);
};
