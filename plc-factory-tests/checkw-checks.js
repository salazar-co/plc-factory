// Checks on the checkweigher and the two-way sorter (step 6 Part 6f: plc-factory/js/bottling.js checkw, plc.js the second
// shift register B3:2, machinekit.js the weigh head and its sorter model, progs.js, air.js, pwr.js), without the 3D game:
//  - the layout: a checkweigher after the capper makes an eight-machine line that validates (f10 is the checkweigher); with
//    the accumulation table after the same machine the checkweigher comes first; every spot the planner offers validates
//  - the program: WO-9001's answer passes all four runs; the starter (a TON from the scale) lets a bad bottle past when the
//    next machine stops the belt; tracking without proving the push misses the stuck valve; the interlocks alone don't
//    fix the timer
//  - the PLC: BSL on B3:2 shifts its own register, and B3:2/n is TRACK2.n in Studio 5000 names
//  - the machine builder: the maker's checkweigher and sorter commission at both sizes; a weigh eye too early rejects good
//    bottles and the note says why; a pusher beyond the register's reach fails and the note says why
//  - your own program: the maker's passes on both models, the starter fails
//  - air and power: the pushers are an air user; MSB-1 has 18 feeder spaces, so nine machines and the utilities fit
//  - the line: every bottle made bad on its way in goes into the bin, no good one does
//  - a nine-machine factory (table and checkweigher) with everything yours: every part goes in, eight links
'use strict';

module.exports = function checkwChecks(P, check) {
  const G = 'checkw6f', F = P.FACTORY, BT = P.BOTTLE, MK = P.MK, LK = P.LINK, FL = P.faults, R = P.PROGS, W = P.PWR, A = P.AIR;
  if (!BT || !BT.KINDS || !BT.KINDS.includes('checkw') || !BT.CW || !MK.weighBit) { check(G, 'Part 6f loaded', false, 'the checkweigher is missing'); return; }
  const yours = require('./yours.js');
  const clone = o => JSON.parse(JSON.stringify(o));
  const job = (size, rate, sh) => { let f = F.norm({ v: 1, name: 'T', product: 'bottles', size: size || '1000', rate: rate || 360 }); f.layout = F.suggest(f, sh || false); f.plan = clone(f.layout); return F.norm(f); };
  const txt = r => (r ? (r.checks || r.lines || []).map(l => (l.pass === false ? '-' : '+') + (l.text || l.name)).join(' | ') : '');
  const runTxt = r => (r && r.runs ? r.runs.map(x => `${x.name}: ${x.pass ? 'pass' : 'FAIL ' + (x.lines || []).filter(l => !l.pass).map(l => l.text).join('; ')}`).join(' / ') : txt(r));
  const fails = r => ((r && r.lines) || []).filter(l => l.pass === false).map(l => l.text).join(' ');

  // ---- the layout ----
  {
    const f = job('1000', 360, { extra: { checkw: 'capper' } }), v = F.validate(f, f.layout), T = F.types(f), M = F.machines(f);
    const ids = M.filter(m => m.kind !== 'utility').map(m => m.id + ':' + m.st).join(' '), c = F.catalog(f).find(x => x.type === 'checkw');
    check(G, 'checkweigher layout', v.ok && T.length === 8 && T[4] === 'checkw' && T[3] === 'capper' && F.idOf('checkw') === 'f10' && /f10:checkw/.test(ids) && c && c.step.name === 'Check weight' && c.air,
      `${v.ok ? 'valid' : 'NOT valid: ' + v.checks.filter(x => !x.ok).map(x => x.text).join('; ')}, line ${ids}`);
    const both = job('1000', 360, { extra: { checkw: 'capper', accum: 'capper' } }), Tb = F.types(both), vb = F.validate(both, both.layout);
    check(G, 'checkweigher before the table', vb.ok && Tb.length === 9 && Tb[4] === 'checkw' && Tb[5] === 'accum', `${Tb.join(',')} ${vb.ok ? 'valid' : 'NOT valid'}`);
    const bad = []; let n = 0;
    for (const mono of [false, true]) for (const a of BT.AFTER.checkw) for (const t of [null, 'capper', 'blabeler']) {
      if (mono ? (a === 'capper') : a === 'fillcap') continue;
      const ex = { checkw: a }; if (t) ex.accum = mono && t === 'capper' ? 'fillcap' : t;
      const g = job('1000', 360, { mono, extra: ex }), w = F.validate(g, g.layout), ty = F.types(g); n++;
      if (!w.ok || ty.indexOf('checkw') !== ty.indexOf(a) + 1) bad.push(`${mono ? 'mono ' : ''}after ${a}${t ? ' with the table' : ''}: ${w.checks.filter(x => !x.ok).map(x => x.id).join('/') || ty.join(',')}`);
    }
    check(G, 'every checkweigher spot validates', !bad.length, bad.join('; ') || `${n} layouts, with and without the monoblock and the table`);
  }

  // ---- the program (WO-9001) ----
  {
    const w = BT.WO.checkw && BT.WO.checkw[0], run = prog => P.runSimTest(prog, w.test, w.test.Sim);
    const a = run(w.answer), s = run(w.starter);
    // (a test with runs stops at the first run that fails; its lines are one list)
    check(G, 'WO-9001: track every reject, and prove it', w.num === 'WO-9001' && a.pass && a.lines.length >= 12 && !s.pass && /got past the pusher/.test(fails(s)) && !s.lines.some(l => /stuck pusher/.test(l.text)),
      `answer ${a.pass ? 'passes' : 'FAILS: ' + runTxt(a)}; starter ${s.pass ? 'PASSES' : 'fails: ' + runTxt(s).slice(0, 200)}`);
    // tracking on the encoder, but nothing proves the push and nothing stops the belt
    const proof = r => r.out && ['B3:0/4', 'B3:0/5', 'T4:1'].includes(r.out.addr);
    const tr = clone(w.answer); tr.rungs = tr.rungs.filter(r => !proof(r)); tr.rungs[1] = clone(w.starter.rungs[1]);
    const t1 = run(tr);
    check(G, 'tracking without proof misses the stuck valve', !t1.pass && t1.lines.some(l => l.pass && /No bad bottle got past/.test(l.text)) && t1.lines.some(l => /stuck pusher/.test(l.text)) && /belt/i.test(fails(t1)), runTxt(t1).slice(0, 300));
    // the starter's timer with the answer's belt interlocks: still blind while the belt stops
    const ti = clone(w.starter); ti.rungs[1] = clone(w.answer.rungs[1]);
    const t2 = run(ti);
    check(G, 'interlocks alone don\'t fix the timer', !t2.pass && /got past the pusher/.test(fails(t2)) && !t2.lines.some(l => /stuck pusher/.test(l.text)), runTxt(t2).slice(0, 300));
  }

  // ---- the PLC: the second shift register ----
  {
    const io = BT.ioFor('checkw', 2), p = new P.PLC(), c = (op, addr) => ({ op, addr });
    p.load({ rungs: [
      Object.assign(P.newRung ? P.newRung() : {}, { comment: 'shift', rows: [[c('XIC', 'I:0/4')]], links: [], out: { op: 'BSL', addr: 'B3:2', src: 'I:0/3', pre: 16 } }),
      Object.assign(P.newRung ? P.newRung() : {}, { comment: 'out', rows: [[c('XIC', 'B3:2/3')]], links: [], out: { op: 'OTE', addr: 'O:0/2' } })] });
    const I = new Array(16).fill(false), seq = [];
    for (let k = 0; k < 4; k++) { I[3] = k === 0; I[4] = true; p.setInputs(I); p.scan(10); I[4] = false; p.setInputs(I); p.scan(10); seq.push(p.out()[2]); }
    const names = [P.tagOf('B3:2/3', io), (P.buildTags(io)['B3:2'] || {}).tag, P.tagOf('B3:1/8', io)];
    check(G, 'TRACK2: a second shift register', seq.join() === 'false,false,false,true' && p.R2 && p.R2[3] === true && !p.R[3] && names.join() === 'TRACK2.3,TRACK2,TRACK.8',
      `out after each pulse ${seq.join()}; names ${names.join(', ')}`);
  }

  // ---- the machine builder ----
  {
    const f = job('both', 360), res = [];
    for (const m of ['std', 'sort']) { const b = MK.makerBuild('checkw', m), r = MK.commission(b, f); res.push({ m, r, b }); }
    check(G, 'maker\'s checkweigher and sorter commission', res.every(x => x.r.pass) && res[1].b.head.m === 'sort' && MK.weighBit(res[0].b, 'REJECT') === 8 && MK.weighBit(res[1].b, 'REJECT2') === 14,
      res.map(x => `${x.m}: ${x.r.pass ? 'pass' : 'FAIL ' + runTxt(x.r)}`).join('; '));
    const b2 = clone(res[0].b); b2.dev.find(d => d.job === 'PE_WEIGH').x = 1.6; const r2 = MK.commission(b2, f), m2 = MK.measure(b2, f), n2 = Object.values(m2.dev).find(d => d && d.ok === false);
    check(G, 'weigh eye too early: good bottles rejected, says why', !r2.pass && !!n2 && /weigh/i.test(n2.text), `${runTxt(r2).slice(0, 160)}; note: ${n2 ? n2.text : 'none'}`);
    const b3 = clone(res[0].b); b3.dev.find(d => d.job === 'REJECT').x = 2.75; const r3 = MK.commission(b3, f), m3 = MK.measure(b3, f), n3 = Object.values(m3.dev).find(d => d && d.ok === false);
    check(G, 'pusher out of the register\'s reach fails, says why', !r3.pass && !!n3 && /15|reach|register|TRACK/i.test(n3.text), `${runTxt(r3).slice(0, 160)}; note: ${n3 ? n3.text : 'none'}`);
  }

  // ---- your own program ----
  {
    const f = job('both', 360, { extra: { checkw: 'capper' } }), out = [];
    let ok = R.woNum('checkw') === 'WO-9201';
    for (const m of ['std', 'sort']) {
      const b = MK.makerBuild('checkw', m), good = R.commission(MK.vendorProgram(b), b, f), st = R.commission(R.withStarter({ rungs: [] }, { io: MK.ioFor(b), kind: 'station', st: 'checkw' }), b, f);
      ok = ok && good.pass && !st.pass;
      out.push(`${m}: maker's ${good.pass ? 'passes' : 'FAILS ' + good.lines.filter(l => !l.pass).map(l => l.text).join('; ')}, starter ${st.pass ? 'PASSES' : 'fails'}`);
    }
    check(G, 'own program on the checkweigher', ok, out.join('; '));
  }

  // ---- air and power ----
  {
    const f = job('1000', 360, { extra: { checkw: 'capper', accum: 'capper' } }), c = A.ctxOf(f), u = c && c.users.find(x => x.id === 'checkw');
    const pc = W.ctxOf(f), m1 = pc && pc.motors.find(x => x.id === 'checkw:M1');
    check(G, 'pushers on your air, belt on your 480 V side', !!A.USE.checkw && A.USE.checkw.out[1] > 0 && A.USE.checkw.out[2] > 0 && !!u && !!m1 && m1.out === 'O:0/0' && W.SPACES === 18 && F.MSB.feeders === 18 && pc.users.length <= W.SPACES,
      `air user ${u ? 'yes' : 'NO'}; belt motor ${m1 ? m1.out : 'NONE'}; ${pc ? pc.users.length : '?'} feeders for ${W.SPACES} spaces`);
  }

  // ---- the line: bad bottles made on the way in ----
  {
    const f = job('1000', 360, { extra: { checkw: 'capper' } }); P.seed(11);
    const M = F.machines(f), Z = new Array(16).fill(false), cw = M.find(m => m.st === 'checkw');
    for (const m of M) { m.plc = new P.PLC(); m.plc.load(m.good); m.loto = { power: true }; }
    let marked = 0, want = 0;
    for (let i = 0; i < 170 * 100; i++) {
      const t = i / 100;
      for (const x of M) { x.sim.startHeld = t > 0.5 && t < 0.8; x.sim.resetHeld = false; }
      // at 40, 60, 80 and 100 s the next capped bottle on its way into the checkweigher (as soon as there is one) is made under- or overweight
      if (t > 30 && t < 105 && Math.abs(t % 20) < 0.005) want++;
      if (want > marked) {
        const a = cw.sim.lx(0), b = cw.sim.line.items.filter(q => (!q.state || q.state === 'belt') && q.x < a && q.capped && !q.mk).sort((p, q) => q.x - p.x)[0];
        if (b) { b.fill = marked % 2 ? 1060 : 930; b.mk = true; marked++; }
      }
      LK.tick(M, 0.01);
      for (const x of M) { x.plc.setInputs(FL.elecIn(x, x.sim.inputs(), 0.01)); if (x.sim.analog) x.plc.setAnalog(P.lx.ai(x.sim)); x.plc.scan(10); x.sim.applyOutputs(FL.elecOut(x, x.loto.power ? x.plc.out() : Z)); if (x.sim.setAO) x.sim.setAO(x.plc.AO); x.sim.step(0.01); }
      for (const x of M) x.sim.events.length = 0;
    }
    const s = cw.sim;
    check(G, 'on the line: every bad bottle into the bin', marked === 4 && s.rejBad === marked && s.rejGood === 0 && s.badOut === 0 && s.weighed > 25 && M[0].line.stats.dropped === 0 && s.binN === marked,
      `${marked} made bad, ${s.rejBad} rejected, ${s.rejGood} good rejected, ${s.badOut} bad past, ${s.weighed} weighed, ${s.binN} in the bin`);
  }

  // ---- a nine-machine factory with everything yours ----
  {
    const f = job('1000', 360, { extra: { checkw: 'blabeler', accum: 'capper' } }), probs = yours(P, f), g = F.norm(clone(f)), c = LK.ctxOf(g);
    const M = F.machines(g), cw = M.find(m => m.st === 'checkw'), fd = W.feedersOf(g).filter(Boolean).length;
    check(G, 'nine machines, everything yours', !probs.length && (c.links || []).length === 8 && !!cw && cw.yours !== undefined && !!(cw.mcc && cw.mcc.M1) && fd >= 13,
      `${probs.length ? probs.join('; ') : 'all in service'}; ${(c.links || []).length} links; ${fd} feeders`);
  }
};
