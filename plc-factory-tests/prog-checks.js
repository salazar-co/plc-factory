// Checks on your own programs (step 6 Part 5a, plc-factory/js/progs.js), without the 3D game:
//  - the commissioning test: every machine maker's program passes it (each type, the inline 2- and 4-valve fillers and
//    the twin capper, each bottle size), with a timeline run for the basics and one per size
//  - the starter rungs pass the basics (start, stop, the handshake, a jam, the safety circuit) but not the machine's job,
//    and adding them to a whole program changes nothing that already works
//  - the usual mistakes fail at the right moment and point at the right output: no SAFETY_OK in the seal-in, SAFETY_OK
//    on the belt only (a restart on its own), no DS_READY on the belt, no STOP, no seal, the lights and READY wrong, no
//    JAM_OK on the palletizer, no job rungs; an empty program fails
//  - the work order: first in each machine you built, none on the stand-ins, its texts name only that machine's tags
//  - in service: a passed program is the machine's own (m.good), the job panel row, a rebuild takes it out of service and
//    keeps it to load again, back to the maker's by hand, the save cleaned up on load
'use strict';

module.exports = function progChecks(P, check) {
  const G = 'programs5a', R = P.PROGS, MK = P.MK, F = P.FACTORY, K = P.PACK;
  if (!R) { check(G, 'progs.js loaded', false, 'P.PROGS is missing'); return; }
  const clone = o => JSON.parse(JSON.stringify(o));
  const both = { size: 'both' };
  const tagAddr = (io, tag) => Object.keys(io).find(a => io[a] && io[a].tag === tag);
  const fails = r => r.lines.filter(l => !l.pass).map(l => l.text).join(' / ');

  // the maker's programs pass, with a timeline for every run
  const HEADS = [['unscrambler'], ['rinser'], ['filler'], ['filler', 'v2'], ['filler', 'v4'], ['capper'], ['capper', 'c2'], ['blabeler'], ['casepacker'], ['palletizer']];
  const bad = [];
  let runs = 0, ms = 0;
  for (const [t, mod] of HEADS) {
    const b = MK.makerBuild(t, mod), io = MK.ioFor(b); P.configure(io, null);
    const t0 = Date.now(), r = R.commission(MK.vendorProgram(b), b, both, { trace: true }); ms += Date.now() - t0;
    const want = 1 + (t === 'palletizer' ? 1 : 2);
    if (!r.pass || !r.trace || r.trace.runs.length !== want || !/^Start, stop and the safety circuit/.test(r.lines[0].text)) bad.push(`${t}${mod ? ' ' + mod : ''}: ${r.pass ? 'passed' : fails(r)}, ${r.trace ? r.trace.runs.length : 0} runs`);
    runs += r.trace ? r.trace.runs.length : 0;
  }
  check(G, `every machine maker's program passes the new commissioning test (${HEADS.length} heads, ${runs} timeline runs, ${Math.round(ms / 100) / 10} s)`, !bad.length, bad.join('; '));

  // the starter rungs: the basics pass, the job does not; added to a whole program, they change nothing
  const st = [];
  for (const [t, mod] of HEADS) {
    const b = MK.makerBuild(t, mod), io = MK.ioFor(b), m = { st: t, io, build: b, good: MK.vendorProgram(b), yours: true }; P.configure(io, null);
    const s = R.starterRungs(m), r = R.commission(s, b, both, {});
    if (!P.verify || P.verify(s).length) { /* warnings are fine; errors would throw in load */ }
    if (!r.lines[0] || !r.lines[0].pass || r.pass) st.push(`${t}${mod ? ' ' + mod : ''} starter: basics ${r.lines[0] && r.lines[0].pass}, job ${r.pass} (${fails(r)})`);
    const w = R.withStarter(MK.vendorProgram(b), m), r2 = R.commission(w, b, both, {});
    if (!r2.pass || w.rungs.length !== m.good.rungs.length) st.push(`${t}${mod ? ' ' + mod : ''} maker + starter: ${w.rungs.length} rungs (maker ${m.good.rungs.length}), ${r2.pass ? 'passed' : fails(r2)}`);
    const w2 = R.withStarter({ version: 1, rungs: [] }, m);
    if (JSON.stringify(w2.rungs) !== JSON.stringify(s.rungs)) st.push(`${t}: the starter rungs on a blank project differ from starterRungs()`);
  }
  const fl = MK.makerBuild('filler'), flm = { st: 'filler', io: MK.ioFor(fl), build: fl, good: MK.vendorProgram(fl), yours: true }, fls = R.starterRungs(flm);
  const cpt = fls.rungs.filter(r => r.out.op === 'CPT').length;
  check(G, `the starter rungs pass the basics but not the job, on every head (the filler's scale its weight with ${cpt} CPT); added to a whole program they change nothing`, !st.length && cpt >= 1, st.join('; ') || 'no CPT rung for the filler');

  // the usual mistakes, at the right moment and pointing at the right output
  const MIS = [
    ['unscrambler', 'no SAFETY_OK in the seal-in', (g, A) => { g.rungs[ri(g, A, 'RUN')].rows[0][2] = null; }, 'CONV', false, /safety circuit opens.*Put SAFETY_OK in the seal-in/],
    ['unscrambler', 'SAFETY_OK on the belt only', (g, A) => { g.rungs[ri(g, A, 'RUN')].rows[0][2] = null; g.rungs[ri(g, A, 'CONV')].rows[0][2] = K.c('XIC', A('SAFETY_OK')); }, 'LT_GREEN', false, /safety circuit opens.*seal-in/],
    ['rinser', 'no DS_READY on the belt', (g, A) => { const r = g.rungs[ri(g, A, 'CONV')]; r.rows[0] = r.rows[0].map(c => (c && c.addr === A('DS_READY') ? null : c)); }, 'CONV', false, /filler is not ready/],
    ['capper', 'no STOP', (g, A) => { const r = g.rungs[ri(g, A, 'RUN')]; r.rows[0] = r.rows[0].map(c => (c && c.addr === A('STOP_PB') ? null : c)); }, 'CONV', false, /^At [\d.]+ s \(STOP: everything stops\): After STOP/],
    ['casepacker', 'no seal', (g, A) => { g.rungs[ri(g, A, 'RUN')].rows[1][0] = null; }, 'CONV', true, /^At 1\.5 s \(START: the machine runs\)/],
    ['unscrambler', 'the green light on SAFETY_OK', (g, A) => { g.rungs[ri(g, A, 'LT_GREEN')].rows[0][0] = K.c('XIC', A('SAFETY_OK')); }, 'LT_GREEN', false, /STOP: everything stops/],
    ['palletizer', 'READY on SAFETY_OK', (g, A) => { g.rungs[ri(g, A, 'READY')].rows[0][0] = K.c('XIC', A('SAFETY_OK')); }, 'READY', false, /READY to the machine before should be OFF/],
    ['palletizer', 'no JAM_OK in the seal-in', (g, A) => { const r = g.rungs[ri(g, A, 'RUN')]; r.rows[0] = r.rows[0].map(c => (c && c.addr === A('JAM_OK') ? null : c)); }, 'CONV', false, /a jam \(JAM_OK off\).*put JAM_OK in the seal-in/],
    ['unscrambler', 'no red light', (g, A) => { g.rungs.splice(ri(g, A, 'LT_RED'), 1); }, 'LT_RED', true, /red light should be ON/],
    ['filler', 'no READY', (g, A) => { g.rungs.splice(ri(g, A, 'READY'), 1); }, 'READY', true, /that is how it knows it may send product/]
  ];
  function ri(g, A, tag) { return g.rungs.findIndex(r => r.out.addr === A(tag) && r.out.op === 'OTE'); }
  const mis = [];
  for (const [t, label, fn, tag, want, re] of MIS) {
    const b = MK.makerBuild(t), io = MK.ioFor(b), g = clone(MK.vendorProgram(b)), A = x => tagAddr(io, x); P.configure(io, null);
    fn(g, A);
    const r = R.commission(g, b, both, { trace: true }), l = r.lines[r.lines.length - 1];
    const run = r.trace && r.trace.runs[r.trace.runs.length - 1];
    if (r.pass || !l || l.pass || l.addr !== A(tag) || l.want !== want || !re.test(l.text) || !run || !run.fail) mis.push(`${t}, ${label}: ${r.pass ? 'passed' : `${l && l.text} [${l && (P.tagOf(l.addr) || l.addr)} ${l && l.want}]`}${run && run.fail ? '' : ', no failure on the timeline'}`);
  }
  // the job rungs missing: the basics pass, a bottle-size run fails
  { const b = MK.makerBuild('unscrambler'), io = MK.ioFor(b), g = clone(MK.vendorProgram(b)); P.configure(io, null);
    g.rungs = g.rungs.filter(r => r.out.addr !== tagAddr(io, 'FEED'));
    const r = R.commission(g, b, both, {});
    if (r.pass || !r.lines[0].pass || !r.lines.some(l => !l.pass && /^1 L bottles: .*fed/.test(l.text))) mis.push('unscrambler with no FEED rung: ' + fails(r)); }
  // an empty program
  { const b = MK.makerBuild('rinser'), r = R.commission({ version: 1, rungs: [] }, b, both, {});
    if (r.pass || !/The program is empty/.test(r.lines[0].text)) mis.push('the empty program: ' + JSON.stringify(r.lines)); }
  check(G, `the usual mistakes fail at the right moment and point at the output (${MIS.length} mistakes, no job rungs, an empty program)`, !mis.length, mis.join('; '));

  // the work order on the machines you built, none on the stand-ins
  const job = () => { const f = F.norm({ v: 1, name: 'T', product: 'bottles', size: 'both', rate: 480 }); f.layout = F.suggest(f); return F.norm(f); };
  const build = (f, t, mod) => { MK.setDraft(f, t, MK.makerBuild(t, mod)); MK.saveTest(f, t, MK.commission(MK.draft(f, t), f, {})); return MK.install(f, t); };
  const f = job();
  const e1 = build(f, 'capper'), e2 = build(f, 'blabeler');
  const M = F.machines(f), cap = M.find(m => m.st === 'capper'), lab = M.find(m => m.st === 'blabeler'), fil = M.find(m => m.st === 'filler');
  const wo = cap && cap.wos[0], wn = [];
  if (e1 || e2) wn.push('install: ' + (e1 || e2));
  if (!wo || !wo.own || wo.num !== 'WO-9141' || wo.title !== 'Your own program' || wo.from !== 'Commissioning' || wo.req.length !== 4 || wo.starter !== null) wn.push('the capper\'s first work order: ' + JSON.stringify(wo && { id: wo.id, num: wo.num, title: wo.title, req: wo.req && wo.req.length }));
  if (cap && cap.wos.filter(w => w.own).length !== 1) wn.push('the capper has ' + cap.wos.filter(w => w.own).length + ' own work orders');
  if (fil && fil.wos.some(w => w.own)) wn.push('the stand-in filler has the work order');
  if (!lab || lab.wos[0].num !== 'WO-9151' || !lab.wos[0].hints.some(h => new RegExp(`B3:1/${MK.rejectBit(lab.build)}\\b`).test(h)) || lab.wos[0].hints.some(h => /\{rb\}/.test(h))) wn.push('the labeler\'s hints: ' + (lab && lab.wos[0].hints.join(' | ')));
  if (cap && !(cap.maker && JSON.stringify(cap.maker) === JSON.stringify(cap.good) && !cap.ownProg)) wn.push('the capper should run its maker\'s program');
  // the texts name only the machine's own tags (and the bits every program has)
  const ALWAYS = ['RUN', 'FULL', 'CAPPED', 'RELEASE'];
  for (const [t, mod] of HEADS) {
    const g2 = job(); build(g2, t, mod); const m = F.machines(g2).find(x => x.st === t), w = m && m.wos[0];
    if (!w || !w.own) { wn.push(`${t} ${mod || ''}: no work order`); continue; }
    const tags = new Set(Object.values(m.io).map(x => x && x.tag).filter(Boolean)), text = [w.brief].concat(w.req, w.hints).join(' ');
    const odd = [...new Set((text.match(/\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b|\b(?:CONV|READY|FEED|RINSE|CHUCK|GATE|PACK|PICK|REJECT|BAD|WEIGHT|PACKED|PLACED)\d?\b/g) || []))]
      .filter(x => !tags.has(x) && !ALWAYS.includes(x) && !(/_RAW$/.test(x) && tags.has(x.slice(0, -4))));
    if (odd.length) wn.push(`${t} ${mod || ''}: the texts name ${odd.join(', ')}, not on this machine`);
    if (JSON.stringify(w.answer) !== JSON.stringify(m.good)) wn.push(`${t} ${mod || ''}: the answer is not the maker's program`);
  }
  check(G, 'the "Your own program" work order is first on each machine you built (WO-9141 on the capper), none on the stand-ins, and its texts name only that machine\'s tags', !wn.length, wn.join('; '));

  // in service, a rebuild, back to the maker's, the save
  const sv = [];
  const mine = clone(cap.maker); mine.rungs[0].comment = 'mine';
  if (R.inService(f, 'capper') || R.row(f)[1] !== 'The makers\' programs (write your own: "Your own program" in each machine\'s terminal)') sv.push('before: ' + R.row(f));
  if (!R.install(f, 'capper', mine) || !R.inService(f, 'capper')) sv.push('install did not put it in service');
  if (R.install(f, 'filler', mine)) sv.push('a program went in service on the stand-in filler');
  const M2 = F.machines(f), cap2 = M2.find(m => m.st === 'capper');
  if (!cap2.ownProg || cap2.good.rungs[0].comment !== 'mine' || JSON.stringify(cap2.maker) !== JSON.stringify(MK.vendorProgram(f.installed.capper))) sv.push('the capper on the line does not run yours');
  if (R.row(f)[1] !== 'Yours on 1 of the 2 machines you built') sv.push('row: ' + R.row(f)[1]);
  const kept = F.norm(clone(f));
  if (!kept.progs || !kept.progs.capper || !R.inService(kept, 'capper')) sv.push('the save lost it: ' + JSON.stringify(kept.progs && Object.keys(kept.progs)));
  const junk = F.norm(Object.assign(clone(f), { progs: { capper: f.progs.capper, rinser: { prog: { rungs: 'x' }, key: 1 }, nope: { prog: { rungs: [] }, key: 'k' } }, progsOld: { filler: { prog: { rungs: [] } }, x: 1 } }));
  if (Object.keys(junk.progs).join() !== 'capper' || Object.keys(junk.progsOld || {}).join() !== 'filler') sv.push('the save kept junk: ' + JSON.stringify([Object.keys(junk.progs), Object.keys(junk.progsOld || {})]));
  // the same build installed again keeps it; a rebuild (the twin capper) takes it out and keeps it to load again
  build(f, 'capper');
  if (!R.inService(f, 'capper') || R.prune(f).length) sv.push('the same build installed again took it out');
  build(f, 'capper', 'c2');
  const out = R.prune(f), M3 = F.machines(f), cap3 = M3.find(m => m.st === 'capper');
  if (out.join() !== 'capper' || R.inService(f, 'capper') || !R.oldProg(f, 'capper') || R.oldProg(f, 'capper').rungs[0].comment !== 'mine') sv.push('the rebuild: ' + JSON.stringify({ out, old: !!R.oldProg(f, 'capper') }));
  if (cap3.ownProg || JSON.stringify(cap3.good) !== JSON.stringify(MK.vendorProgram(f.installed.capper))) sv.push('after the rebuild the capper does not run the twin capper maker\'s program');
  if (R.row(f)[1] !== 'The makers\' programs (write your own: "Your own program" in each machine\'s terminal)') sv.push('row after the rebuild: ' + R.row(f)[1]);
  // your program for the twin capper passes and goes in, which clears the one kept
  const twin = R.commission(cap3.maker, cap3.build, f, {});
  if (!twin.pass) sv.push('the twin capper maker\'s program failed: ' + fails(twin));
  R.install(f, 'capper', cap3.maker);
  if (!R.inService(f, 'capper') || R.oldProg(f, 'capper') || f.progsOld) sv.push('installing again did not clear the one kept');
  // back to the maker's by hand keeps yours to load again
  if (!R.uninstall(f, 'capper') || R.inService(f, 'capper') || !R.oldProg(f, 'capper') || f.progs) sv.push('back to the maker\'s: ' + JSON.stringify({ progs: f.progs, old: !!R.oldProg(f, 'capper') }));
  // the stand-in back: out of service at the next load
  R.install(f, 'capper', cap3.maker); MK.uninstall(f, 'capper');
  if (R.prune(f).join() !== 'capper' || !R.oldProg(f, 'capper')) sv.push('the stand-in back did not take it out');
  check(G, 'a passed program is the machine\'s own (the job panel row, kept in the save), a rebuild or the stand-in takes it out and keeps it to load again, and back to the maker\'s by hand', !sv.length, sv.join('; '));
};
