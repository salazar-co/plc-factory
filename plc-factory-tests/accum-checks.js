// Checks on the accumulation table (step 6 Part 6e: plc-factory/js/bottling.js accum, factory.js layout.extra and
// setExtra, machinekit.js the table's build and test, progs.js, pwr.js its table drive), without the 3D game:
//  - the layout: a table after the capper makes an eight-machine line that validates (f9 is the table); the table moves
//    with the monoblock and back; taking it out joins the machines again; a save whose spots don't fit loses the table
//  - the program: WO-8901's answer passes its bench; the starter (belts on DS_READY) takes no bottles; READY straight
//    off PE_FULL chatters; READY that never goes off lets the bottles fall over
//  - the machine builder: the maker's build commissions at both sizes and on the large table; PE_FULL too near the
//    discharge fails and says why; a diffuse eye can't see clear bottles; the note gives the count READY goes off at
//  - your own program: the maker's passes; the starter rungs fail where the belt stops for the next machine
//  - the 480 V side: the table drive M2 (1/2 hp, O:0/1) next to the belt motor
//  - the line: the labeler stopped for 45 s holds the filler up for less with the table after the capper, nothing
//    falls over, and the table empties again
//  - a factory with the table and everything yours: every part goes in, seven links
'use strict';

module.exports = function accumChecks(P, check) {
  const G = 'accum6e', F = P.FACTORY, BT = P.BOTTLE, MK = P.MK, LK = P.LINK, FL = P.faults, R = P.PROGS, W = P.PWR;
  if (!BT || !BT.KINDS || !BT.KINDS.includes('accum') || !F.setExtra || !BT.TBL) { check(G, 'Part 6e loaded', false, 'the accumulation table is missing'); return; }
  const yours = require('./yours.js');
  const clone = o => JSON.parse(JSON.stringify(o));
  const job = (size, rate, sh) => { let f = F.norm({ v: 1, name: 'T', product: 'bottles', size: size || '1000', rate: rate || 360 }); f.layout = F.suggest(f, sh || false); f.plan = clone(f.layout); return F.norm(f); };
  const txt = r => (r ? (r.checks || r.lines || []).map(l => (l.pass === false ? '-' : '+') + (l.text || l.name)).join(' | ') : '');

  // ---- the layout ----
  {
    const f = job('1000', 360, { extra: { accum: 'capper' } }), v = F.validate(f, f.layout), T = F.types(f), M = F.machines(f);
    const ids = M.filter(m => m.kind !== 'utility').map(m => m.id + ':' + m.st).join(' ');
    check(G, 'table layout', v.ok && T.length === 8 && T[4] === 'accum' && T[3] === 'capper' && F.idOf('accum') === 'f9' && /f9:accum/.test(ids)
      && F.catalog(f).find(c => c.type === 'accum').step.name === 'Buffer' && !F.catalog(f).find(c => c.type === 'accum').air,
      `${v.ok ? 'valid' : 'NOT valid: ' + v.checks.filter(c => !c.ok).map(c => c.text).join('; ')}, line ${ids}`);
    // with the monoblock: after the filler-capper; two machines again: after the capper; out: seven again
    const Lm = F.setMono(clone(f.layout), true), Lb = F.setMono(Lm, false), Lo = F.setExtra(clone(f.layout), 'accum', null);
    const km = F.typesOf(Lm), kb = F.typesOf(Lb);
    check(G, 'table with the monoblock and out', Lm.extra.accum === 'fillcap' && km.length === 7 && km[3] === 'accum' && km[2] === 'fillcap' && Lb.extra.accum === 'capper' && kb[4] === 'accum'
      && Lm.m[3] && Lm.m[3].x === f.layout.m[4].x && !Lo.extra && Lo.m.length === 7 && Lo.m[4] && Lo.m[4].x === f.layout.m[5].x,
      `mono: ${km.join(',')}; back: ${kb.join(',')}; out: ${F.typesOf(Lo).join(',')}`);
    // every place the planner offers validates with the suggested layout, with and without the monoblock
    const bad = [];
    for (const mono of [false, true]) for (const a of BT.AFTER.accum) {
      if (mono ? (a === 'filler' || a === 'capper') : a === 'fillcap') continue;
      const g = job('1000', 360, { mono, extra: { accum: a } }), w = F.validate(g, g.layout);
      if (!w.ok || F.types(g).indexOf('accum') !== F.types(g).indexOf(a) + 1) bad.push(`${mono ? 'mono ' : ''}after ${a}: ${w.checks.filter(c => !c.ok).map(c => c.id).join('/')}`);
    }
    check(G, 'every table spot validates', !bad.length, bad.join('; ') || `${BT.AFTER.accum.length} spots, with and without the monoblock`);
    const seven = F.norm(Object.assign(clone(f), { layout: Object.assign(job('1000', 360).layout, { extra: { accum: 'capper' } }) }));
    check(G, 'a save whose spots don\'t fit loses the table', !seven.layout.extra && seven.layout.m.length === 7 && F.norm(clone(f)).layout.extra.accum === 'capper', JSON.stringify(seven.layout.extra || null));
  }

  // ---- the program (WO-8901) ----
  {
    const w = BT.WO.accum && BT.WO.accum[0];
    const run = prog => P.runSimTest(prog, w.test, w.test.Sim);
    const a = run(w.answer), s = run(w.starter), raw = run(BT.program('accum', { raw: true }));
    const never = clone(w.answer), rr = never.rungs.find(x => x.out && x.out.addr === 'O:0/4'); rr.rows = [[rr.rows[0][0]]]; rr.links = []; const n = run(never);
    check(G, 'WO-8901 keeps the filler running', w.num === 'WO-8901' && a.pass && !s.pass && /no bottles/.test(txt(s)), `answer ${a.pass ? 'passes' : 'FAILS: ' + txt(a)}; starter ${s.pass ? 'PASSES' : 'fails: ' + txt(s)}`);
    check(G, 'READY straight off PE_FULL chatters', !raw.pass && /READY switched/.test(txt(raw)), txt(raw));
    check(G, 'READY that never goes off tips bottles', !n.pass && /fell over/.test(txt(n)), txt(n));
  }

  // ---- the machine builder ----
  {
    const f = job('both', 360), b = MK.makerBuild('accum'), r = MK.commission(b, f);
    const lg = MK.makerBuild('accum', 'large'), rl = MK.commission(lg, f);
    check(G, 'maker\'s table commissions', r.pass && r.runs.length === 2 && rl.pass && lg.head.m === 'large' && BT.DEFS.accum.cap({ build: MK.runtime(lg), line: { size: 1000 } }) === 100,
      `small: ${r.runs.map(x => `${x.name} ${x.pass ? 'pass' : 'FAIL ' + x.lines.filter(l => !l.pass).map(l => l.text).join('; ')}`).join(' / ')}; large: ${rl.pass ? 'pass' : 'FAIL'}`);
    const b2 = clone(b); b2.dev.find(d => d.job === 'PE_FULL').x = 3.5; const r2 = MK.commission(b2, f), why2 = r2.runs.map(x => x.why.join(' ')).join(' ');
    check(G, 'full eye near the discharge fails, says why', !r2.pass && /hardly started to fill/.test(why2), why2.slice(0, 200));
    const b3 = clone(b); b3.dev.find(d => d.job === 'PE_FULL').kind = 'pe_diffuse'; const r3 = MK.commission(b3, f), why3 = r3.runs.map(x => x.why.join(' ')).join(' ');
    check(G, 'diffuse full eye misses clear bottles', !r3.pass && /clear/.test(why3) && /fell over/.test(r3.runs[0].lines.map(l => l.text).join(' ')), why3.slice(0, 200));
    const m = MK.measure(b, f), note = m.dev[1];
    check(G, 'note: the count READY goes off at', note && note.ok === true && /35 of 40/.test(note.text) && /53 of 60/.test(note.text), note ? note.text : 'no note');
  }

  // ---- your own program (WO-9191) ----
  {
    const f = job('1000', 360, { extra: { accum: 'capper' } }), b = MK.makerBuild('accum');
    const good = R.commission(MK.vendorProgram(b), b, f), st = R.commission(R.withStarter({ rungs: [] }, { io: MK.ioFor(b), kind: 'station', st: 'accum' }), b, f);
    check(G, 'own program on the table', R.woNum('accum') === 'WO-9191' && good.pass && !st.pass && /table keeps running/.test(st.lines.filter(l => !l.pass).map(l => l.text).join(' ')),
      `maker's ${good.pass ? 'passes' : 'FAILS: ' + good.lines.filter(l => !l.pass).map(l => l.text).join('; ')}; starter ${st.pass ? 'PASSES' : 'fails: ' + st.lines.filter(l => !l.pass).map(l => l.text).join('; ').slice(0, 160)}`);
  }

  // ---- the 480 V side ----
  {
    const f = job('1000', 360, { extra: { accum: 'capper' } }), c = W.ctxOf(f), m2 = c && c.motors.find(x => x.id === 'accum:M2'), m1 = c && c.motors.find(x => x.id === 'accum:M1');
    check(G, 'table drive on the 480 V side', !!m1 && !!m2 && m2.out === 'O:0/1' && m2.hp === '1/2' && m2.flc === 1.1 && /table drive/i.test(m2.what) && BT.LOADS('accum').some(l => l.load === 'M2' && l.out === 'O:0/1'),
      m2 ? JSON.stringify({ out: m2.out, hp: m2.hp, flc: m2.flc, what: m2.what }) : 'no table drive');
  }

  // ---- the line: the labeler stopped for 45 s ----
  {
    const go = sh => {
      const f = job('1000', 360, sh); P.seed(11);
      const M = F.machines(f), Z = new Array(16).fill(false);
      for (const m of M) { m.plc = new P.PLC(); m.plc.load(m.good); m.loto = { power: true }; }
      const lab = M.find(m => m.st === 'blabeler'), fil = M.find(m => m.st === 'filler'), acc = M.find(m => m.st === 'accum');
      let idle = 0;
      for (let i = 0; i < 260 * 100; i++) {
        const t = i / 100;
        for (const x of M) { x.sim.startHeld = t > 0.5 && t < 0.8; x.sim.resetHeld = false; }
        lab.sim.stopHeld = t >= 90 && t < 90.3; if (t >= 135 && t < 135.3) lab.sim.startHeld = true;
        LK.tick(M, 0.01);
        for (const x of M) { x.plc.setInputs(FL.elecIn(x, x.sim.inputs(), 0.01)); if (x.sim.analog) x.plc.setAnalog(P.lx.ai(x.sim)); x.plc.scan(10); x.sim.applyOutputs(FL.elecOut(x, x.loto.power ? x.plc.out() : Z)); if (x.sim.setAO) x.sim.setAO(x.plc.AO); x.sim.step(0.01); }
        if (t > 30 && !fil.sim.v && !fil.sim.out[1]) idle += 0.01;
        for (const x of M) x.sim.events.length = 0;
      }
      return { idle: Math.round(idle), made: M[0].line.stats.made, dropped: M[0].line.stats.dropped, acc: acc && acc.sim };
    };
    const a = go(false), b = go({ extra: { accum: 'capper' } });
    check(G, 'the table keeps the filler running', b.idle < a.idle - 20 && b.made > a.made && b.acc.tipped === 0 && b.dropped === 0 && b.acc.tq.length <= 8,
      `filler held up ${a.idle} s without the table, ${b.idle} s with it; ${a.made} vs ${b.made} filled; ${b.acc.tipped} fell over, ${b.acc.tq.length} left on the table`);
  }

  // ---- a factory with the table and everything yours ----
  {
    const f = job('1000', 360, { extra: { accum: 'capper' } }), probs = yours(P, f), g = F.norm(clone(f)), c = LK.ctxOf(g);
    const M = F.machines(g), acc = M.find(m => m.st === 'accum');
    check(G, 'table factory, everything yours', !probs.length && (c.links || []).length === 7 && !!acc && acc.yours !== undefined && !!(acc.mcc && acc.mcc.M2),
      `${probs.length ? probs.join('; ') : 'all in service'}; ${(c.links || []).length} links; table drive ${acc && acc.mcc && acc.mcc.M2 ? 'wired' : 'MISSING'}`);
  }
};
