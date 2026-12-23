// Checks on your skills (step 6 Part 7d: skills.js; the menu screen and the shift's records are checked in the browser
// parts skills and shift7a), without the 3D game:
//  - every breakdown in every plant, your factory, UCP-1 and your systems has a skill, by its own kind (none falls to
//    "machines" by default), and the 24 V, 480 V and safety faults by their pattern
//  - the tests: a factory with everything yours (and a drive) proves the skills it tested, the record keeps them when
//    the job is cleared, and work orders closed anywhere prove ladder logic
//  - the fixes: a call closed proves its skill, and lockout/tagout only when it was clean; the page's view
'use strict';

module.exports = function skills7dChecks(P, check) {
  const G = 'skills7d', S = P.SKILLS, F = P.FACTORY;
  if (!S) { check(G, 'Part 7d loaded', false, 'PLCF.SKILLS is missing'); return; }
  const yours = require('./yours.js');
  const clone = o => JSON.parse(JSON.stringify(o));

  // ---- every breakdown has a skill ----
  {
    const bad = [], seen = {};
    const add = (f, where) => { const k = S.kindOf(f); if (!k || !S.byId(k)) bad.push(`${where} ${f.id}: ${k}`); (seen[k] = seen[k] || []).push(f.id); return k; };
    const hand = [].concat(P.faults.FAULTS, ...Object.values(P.PLANT_MODS).map(M => M.FAULTS || []));
    for (const f of hand) {
      const head = f.id.replace(/^[a-z]+\d+-/, '').split('-')[0];
      if (!f.fix.program && !(head in S.SUF)) bad.push(`${f.id}: "${head}" is not in the list (it would fall to machines)`);
      add(f, 'plant');
    }
    // your factory, everything yours, with a drive on EtherNet/IP and an automated valve: its machines, UCP-1, your systems
    let f = F.norm({ v: 1, name: 'T', product: 'bottles', size: '1000', rate: 360 }); f.layout = F.suggest(f, { extra: { checkw: 'capper', accum: 'blabeler' } }); f.plan = clone(f.layout); f = F.norm(f);
    const power = (sw, cw, W) => { const id = 'unscrambler:M1', lead = sw.br[id].leads; sw.br[id] = W.sizeBranch(W.motorOf(cw, id), { vfd: true }); sw.br[id].leads = lead; Object.assign(sw.br[id].p, { 46: 5, 47: 15 }); };
    const probs = yours(P, f, { power, piping: s => { s.runs.find(r => r.b && r.b.eq === 'filler').parts.push({ id: 'XV-103', kind: 'airop', s: 1.6 }); } });
    if (probs.length) bad.push('yours: ' + probs.join('; '));
    P.seed(11); const M = F.machines(F.norm(clone(f)));
    const fac = P.BOTTLE.factoryFaults(M).concat(M.filter(m => m.kind === 'utility').flatMap(m => P.UTIL.faults(m)), [P.LINK, P.NET, P.AIR].flatMap(X => X.faults(M)));
    for (const x of fac) add(x, 'factory');
    const want = { 'f10-stuck': 'air', 'f9-fulleye': 'sensors', 'f10-tare': 'analog', 'u1-impeller-P-101': 'piping', 'u1-cooler-C-1': 'air', 'u1-ttwet': 'analog', 'u1-tvair': 'analog', 'u1-zso-XV-103': 'piping',
      'f4-hsbreak': 'links', 'f10-readyburnt': 'links', 'f3-netcable-VB1': 'network', 'f1-bearing-VFD1': 'drives', 'f4-airleak': 'air', 'c4-prog': 'ladder', 'b6-vac': 'air', 'c5-accel': 'drives', 'a2-chA': 'safety', 'w1-p1trip': 'power' };
    const all = hand.concat(fac);
    for (const id in want) { const x = all.find(y => y.id === id); if (!x) bad.push('no breakdown ' + id); else if (S.kindOf(x) !== want[id]) bad.push(`${id}: ${S.kindOf(x)}, not ${want[id]}`); }
    // the 24 V circuit faults, the 480 V ones and the safety ones, on the training cells and your factory's machines
    const ms = P.TRAINING_CELLS.map(c => Object.assign({ id: c.id, io: c.io, wos: c.wos, sim: new c.Sim(), short: c.id, name: c.id }, c)).concat(M.filter(m => m.kind === 'station'));
    let nc = 0, np = 0, ns = 0;
    for (const m of ms) {
      try { for (const x of P.wiring.circuitFaults(m, { items: 'boxes' })) { nc++; if (S.kindOf(x) !== 'wiring') bad.push(`${x.id}: ${S.kindOf(x)}`); } } catch (e) { /* a cell without wiring */ }
      try { for (const x of P.power.faults(m, { items: 'boxes' })) { np++; if (S.kindOf(x) !== 'power') bad.push(`${x.id}: ${S.kindOf(x)}`); } } catch (e) { /* no 480 V side */ }
      try { if (P.safety.has(m)) for (const x of P.safety.faults(m)) { ns++; if (S.kindOf(x) !== 'safety') bad.push(`${x.id}: ${S.kindOf(x)}`); } } catch (e) { /* no safety circuit */ }
    }
    if (!nc || !np || !ns) bad.push(`circuit faults ${nc}, 480 V ${np}, safety ${ns}`);
    check(G, 'every breakdown has a skill', !bad.length, bad.join('; ').slice(0, 900) || `${hand.length} hand-written, ${fac.length} in your factory, ${nc} 24 V, ${np} 480 V, ${ns} safety: ${Object.keys(seen).map(k => `${k} ${seen[k].length}`).join(', ')}`);

    // ---- the tests ----
    const save = { factory: f, m: { c1: { done: { wo1: true, wo2: true } } } }, bad2 = [];
    const nw = S.scan(save);
    const exp = ['wiring', 'power', 'drives', 'ladder', 'scratch', 'network', 'mech', 'piping', 'air', 'safety', 'links'];
    for (const id of exp) if (!nw.includes(id)) bad2.push('not proven: ' + id);
    for (const id of nw) if (!exp.includes(id)) bad2.push('proven by nothing: ' + id);
    const v = S.view(save), txt = JSON.stringify(v);
    if (/undefined|NaN|\[object/.test(txt)) bad2.push('the view: ' + txt.slice(0, 300));
    const lad = v.areas.flatMap(a => a.skills).find(k => k.id === 'ladder');
    if (!lad || !/^2 work orders closed$/.test(lad.tests[0] || '')) bad2.push('ladder: ' + JSON.stringify(lad));
    if (S.scan(save).length) bad2.push('a second scan proved something new');
    // the job cleared: the record keeps them; acceptance and a good shift add theirs
    delete save.factory; S.scan(save);
    if (S.provenIds(save).length !== exp.length) bad2.push('after clearing the job: ' + S.provenIds(save).join());
    save.factory = { accept: { at: 1, pass: true, oee: 0.91 } }; save.career = { shifts: 3, good: 1, best: 2100, total: 4000 };
    const nw2 = S.scan(save);
    if (nw2.join() !== 'commission,shifts') bad2.push('acceptance and a good shift: ' + nw2.join());
    const mech = S.view(save).areas.flatMap(a => a.skills).find(k => k.id === 'mech');
    check(G, 'tests you passed', !bad2.length, bad2.join('; ') || `${exp.length} skills from your factory, kept when the job is cleared; then the acceptance run and a good shift. Machines: ${mech.tests.length} builds, e.g. "${mech.tests[0]}"`);

    // ---- the fixes ----
    const s2 = {}, bad3 = [];
    const f1 = all.find(x => x.id === 'f4-airleak'), f2 = all.find(x => x.id === 'f3-netcable-VB1');
    let r = S.fixed(s2, f1, { where: 'Capper', what: 'A push-in fitting cracked', plant: 'factory', level: 2, hint: false, clean: true });
    if (r.slice().sort().join() !== 'air,loto') bad3.push('a clean fix: ' + r.join());
    r = S.fixed(s2, f1, { where: 'Capper', what: 'again', level: 3, clean: true });
    if (r.length || s2.skills.fix.air.n !== 2 || s2.skills.fix.loto.n !== 2) bad3.push('the second: ' + r.join() + ' ' + JSON.stringify(s2.skills.fix));
    r = S.fixed(s2, f2, { where: 'Filler', what: 'VB1\'s patch cable crushed', level: 1, hint: true, clean: false });
    if (r.join() !== 'network' || s2.skills.fix.loto.n !== 2) bad3.push('not clean: ' + r.join() + ' loto ' + s2.skills.fix.loto.n);
    const nk = S.view(s2).areas.flatMap(a => a.skills).find(k => k.id === 'network'), lt = S.lastText(nk.last);
    if (lt !== 'Filler: VB1\'s patch cable crushed (Apprentice level, with a hint)') bad3.push('last: ' + lt);
    if (S.view(s2).proven !== 3) bad3.push('proven ' + S.view(s2).proven);
    check(G, 'breakdowns you fixed', !bad3.length, bad3.join('; ') || `a clean fix proves its skill and lockout/tagout, one without a try-out only its skill; "${lt}"`);
  }
};
