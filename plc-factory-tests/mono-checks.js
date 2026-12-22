// Checks on the filler-capper monoblock (step 6 Part 6d: plc-factory/js/bottling.js fillcap, factory.js types and
// setMono, machinekit.js two heads), without the 3D game:
//  - the layout: "Fill and cap" on one machine makes a six-machine line that validates, with fixed ids (f8 is the
//    monoblock); turning it off and on again; a seven-machine layout can't keep mono; the save keeps it
//  - the program: WO-8801's answer passes its bench, the starter (fill only) fails on the caps
//  - the machine builder: the maker's build commissions at both sizes; a chuck eye 10 cm late fails and says why;
//    the chuck can't come closer than 0.6 m past the valve
//  - the line rate with the stand-in monoblock (500 mL near 450 a shift, 1 L near 360) and the planner's note
//  - a monoblock factory with everything yours (links over EtherNet/IP): five links, six panels, UCP-1 runs with the
//    monoblock, and a 300 s acceptance run passes on your own programs, counted at the filler-capper
//  - two machines again and back: your monoblock build is still there
'use strict';

module.exports = function monoChecks(P, check) {
  const G = 'mono6d', F = P.FACTORY, BT = P.BOTTLE, MK = P.MK, A = P.ACCEPT, LK = P.LINK, FL = P.faults, U = P.UTIL;
  if (!BT || !BT.KINDS || !BT.KINDS.includes('fillcap') || !F.setMono || !F.types) { check(G, 'Part 6d loaded', false, 'the monoblock is missing'); return; }
  const yours = require('./yours.js');
  const clone = o => JSON.parse(JSON.stringify(o));
  const job = (size, rate, mono) => { let f = F.norm({ v: 1, name: 'T', product: 'bottles', size: size || '500', rate: rate || 480 }); f.layout = F.suggest(f, mono); f.plan = clone(f.layout); return F.norm(f); };
  // the stand-in (or your) line for secs; returns bottles filled per shift after the first 120 s, and the machines
  const line = (f, secs, o) => {
    P.seed(11);
    const M = F.machines(f), Z = new Array(16).fill(false), seen = new Set(), at = [];
    for (const m of M) { m.plc = new P.PLC(); m.plc.load(m.good); m.loto = { power: true }; }
    let R = o && o.accept ? A.start(f, M, { T: secs }) : null;
    for (let i = 0; i < secs * 100 + 1; i++) {
      const t = i / 100;
      for (const x of M) { x.sim.startHeld = t > 0.5 && t < 0.8; x.sim.resetHeld = false; }
      LK.tick(M, 0.01);
      for (const x of M) {
        x.plc.setInputs(FL.elecIn(x, x.sim.inputs(), 0.01)); if (x.sim.analog) x.plc.setAnalog(P.lx.ai(x.sim)); x.plc.scan(10);
        x.sim.applyOutputs(FL.elecOut(x, x.loto.power ? x.plc.out() : Z)); if (x.sim.setAO) x.sim.setAO(x.plc.AO); x.sim.step(0.01);
      }
      if (R) { A.tick(R, M, 0.01); if (R.done) break; }
      for (const b of M[0].line.items) if (b.checked && !seen.has(b.id)) { seen.add(b.id); at.push(t); }
      for (const x of M) x.sim.events.length = 0;
    }
    const late = at.filter(t => t > 120).length;
    return { M, R, rate: Math.round(late / Math.max(1, secs - 120) * 900) };
  };

  // ---- the layout ----
  {
    const f = job('500', 480, true), v = F.validate(f, f.layout), T = F.types(f), M = F.machines(f);
    const ids = M.filter(m => m.kind !== 'utility').map(m => m.id + ':' + m.st).join(' ');
    check(G, 'monoblock layout', v.ok && f.layout.mono === true && T.length === 6 && T[2] === 'fillcap' && !T.includes('filler') && !T.includes('capper')
      && F.idOf('fillcap') === 'f8' && /f8:fillcap/.test(ids) && !/f3:|f4:/.test(ids) && F.catalog(f).find(c => c.type === 'fillcap').step.name === 'Fill and cap',
      `${v.ok ? 'valid' : 'NOT valid: ' + v.checks.filter(c => !c.ok).map(c => c.text).join('; ')}, line ${ids}`);
    const L7 = F.setMono(clone(f.layout), false), n7 = L7.m.length, gap = L7.m[3] === null, L = F.setMono(L7, true);
    const g = F.norm(clone(f)), seven = F.norm(Object.assign(clone(f), { layout: Object.assign(job('500', 480, false).layout, { mono: true }) }));
    check(G, 'monoblock on and off', n7 === 7 && gap && L.m.length === 6 && L.mono === true && g.layout.mono === true && F.lineTypes(g).length === 6 && !seven.layout.mono && F.nWord(6) === 'six',
      `off: ${n7} spots${gap ? ', the capper\'s empty' : ''}; on again: ${L.m.length}; a seven-machine layout keeps mono: ${!!seven.layout.mono}`);
    const top = F.lineTop(f, f.layout), top1 = F.lineTop(job('1000', 480, true), job('1000', 480, true).layout);
    check(G, 'planner note for the monoblock', top && top1 && /two machines/i.test(JSON.stringify(top)), JSON.stringify(top).slice(0, 160));
  }

  // ---- the program (WO-8801) ----
  {
    const w = BT.WO.fillcap && BT.WO.fillcap[0];
    const a = w && P.runSimTest(w.answer, w.test, w.test.Sim), s = w && P.runSimTest(w.starter, w.test, w.test.Sim);
    const txt = r => r ? (r.checks || r.lines || []).map(l => l.text || l.name).join(' | ') : '';
    check(G, 'WO-8801 one belt, two heads', w && w.num === 'WO-8801' && a.pass && !s.pass && /cap/i.test(txt(s)), `answer ${a && a.pass ? 'passes' : 'FAILS: ' + txt(a)}; starter ${s && !s.pass ? 'fails: ' + txt(s) : 'PASSES'}`);
  }

  // ---- the machine builder ----
  {
    const f = job('both', 480, true), b = MK.makerBuild('fillcap'), r = MK.commission(b, f);
    check(G, 'maker\'s monoblock commissions', r.pass && r.runs.length === 2 && b.head.x2 > b.head.x, r.runs.map(x => `${x.name}: ${x.pass ? 'pass' : 'FAIL ' + x.lines.filter(l => !l.pass).map(l => l.text).join('; ')}`).join(' / '));
    const b2 = clone(b); b2.dev.find(d => d.job === 'PE_CAP').x += 0.1; const r2 = MK.commission(b2, f), why = r2.runs.map(x => x.why.join(' ')).join(' ');
    check(G, 'late chuck eye fails, says why', !r2.pass && /chuck/.test(why), why.slice(0, 160));
    const h = MK.normBuild({ v: 1, type: 'fillcap', head: { x: 3.5, x2: 3.6 }, dev: [] }).head;
    check(G, 'chuck stays 0.6 m past the valve', h.x2 >= h.x + 0.6 - 1e-9 && h.x2 <= MK.HEADS.fillcap.max2, JSON.stringify(h));
  }

  // ---- the line rate ----
  {
    const r5 = line(job('500', 480, true), 300).rate, r1 = line(job('1000', 480, true), 300).rate;
    check(G, 'monoblock line rate', r5 >= 410 && r5 <= 480 && r1 >= 330 && r1 <= 390 && r1 < r5, `500 mL ${r5} a shift, 1 L ${r1} (measured after 120 s)`);
  }

  // ---- a monoblock factory with everything yours ----
  {
    const f = job('500', 480, true), probs = yours(P, f, { net: true }), g = F.norm(clone(f));
    const c = LK.ctxOf(g);
    const rd = JSON.stringify(F.readout ? F.readout(g) : '');
    check(G, 'monoblock factory, everything yours', !probs.length && (c.links || []).length === 5 && /six/i.test(rd) && !A.blockers(g).length,
      `${probs.length ? probs.join('; ') : 'all in service'}; ${(c.links || []).length} links; blockers ${JSON.stringify(A.blockers(g))}`);
    const { M, R } = line(g, 300, { accept: true }), res = R && (R.res || A.result(R)), ls = res ? A.lines(res) : [];
    const u = M.find(m => m.kind === 'utility');
    check(G, 'UCP-1 runs with the monoblock', !!u && !!(u.sim.fillerSt && u.sim.fillerSt() && u.sim.fillerSt().type === 'fillcap'), u ? 'FILLER_RUN follows the filler-capper' : 'no UCP-1 in the line');
    check(G, 'acceptance run on the monoblock', res && res.pass && res.kt === 'fillcap' && /filler-capper/.test(ls.join(' ')), ls.slice(0, 2).join(' '));
    // two machines again, then the monoblock again: your monoblock build is kept (builds are saved per type)
    const h = clone(g); h.layout = clone(job('500', 480, false).layout); h.plan = clone(h.layout);
    const k = F.norm(h), T = F.types(k), v = F.validate(k, k.layout);
    const h2 = clone(k); h2.layout = F.setMono(h2.layout, true); h2.plan = clone(h2.layout); const k2 = F.norm(h2);
    check(G, 'two machines and back', v.ok && !k.layout.mono && T.length === 7 && T.includes('capper') && F.types(k2).length === 6 && !!MK.installed(k2, 'fillcap'),
      `two machines: ${T.join(', ')} (${v.ok ? 'valid' : 'NOT valid: ' + v.checks.filter(c => !c.ok).map(c => c.text).join('; ')}); the monoblock again: build ${MK.installed(k2, 'fillcap') ? 'kept' : 'LOST'}`);
  }
};
