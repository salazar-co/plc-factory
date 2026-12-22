// Checks on the acceptance run and production (step 6 Part 6c: plc-factory/js/accept.js, net.js UCP-1 on your
// network), without the 3D game:
//  - OEE the way the run counts it: availability, performance (at most 100%), quality, an open stop of 10 s or more,
//    the causes merged and sorted, the report's lines, the save cleaned up
//  - the stand-in line at 500 mL and 480 a shift passes; the start-up wait is named; bottles filled before the run
//    don't count; the camera's rejects count against quality
//  - 1 L at 480 a shift (its line tops out near 380) fails on performance, and the report says why
//  - stops and what held the filler up: the capper locked out, the unscrambler's hopper empty, each named in the
//    report with its time
//  - production: a factory with everything yours (its links over EtherNet/IP) passes the run on your own programs and
//    goes into production; a planned layout change keeps it there; a change in service or something temporary takes it
//    out; a passed run with temporary rows left doesn't put it in; a failed run neither
//  - UCP-1 on your network: in the plan, its address, the commissioning test, the central HMI's tile connection, the
//    A1 cable pulled
'use strict';

module.exports = function acceptChecks(P, check) {
  const G = 'accept6c', F = P.FACTORY, A = P.ACCEPT, N = P.NET, LK = P.LINK, R = P.PROGS, PN = P.PANEL, W = P.PWR, U = P.UTIL, FL = P.faults, BT = P.BOTTLE;
  if (!A || !A.start || !A.prodKey || !N || !U) { check(G, 'Part 6c loaded', false, 'accept.js is missing'); return; }
  const yours = require('./yours.js');
  const clone = o => JSON.parse(JSON.stringify(o));
  const job = (size, rate) => { let f = F.norm({ v: 1, name: 'T', product: 'bottles', size: size || '500', rate: rate || 480 }); f.layout = F.suggest(f); return F.norm(f); };
  // The line for secs of line time, the acceptance run started at `at` (s) for T s; ev(M, i, R) each scan
  const run = (f, o) => {
    P.seed(11);
    const M = F.machines(f), Z = new Array(16).fill(false), at = o.at || 0;
    for (const m of M) { m.plc = new P.PLC(); m.plc.load(m.good); m.loto = { power: true }; }
    let Rn = null; const evs = [];
    for (let i = 0; i < (at + o.T) * 100 + 1; i++) {
      const t = i / 100;
      if (i === at * 100) Rn = A.start(f, M, { T: o.T });
      for (const x of M) { x.sim.startHeld = t > 0.5 && t < 0.8; x.sim.resetHeld = false; }
      if (o.ev) o.ev(M, i, Rn);
      LK.tick(M, 0.01);
      for (const x of M) { x.plc.setInputs(FL.elecIn(x, x.sim.inputs(), 0.01)); if (x.sim.analog) x.plc.setAnalog(P.lx.ai(x.sim)); x.plc.scan(10); x.sim.applyOutputs(FL.elecOut(x, x.loto.power ? x.plc.out() : Z)); x.sim.setAO(x.plc.AO); x.sim.step(0.01); }
      if (Rn) A.tick(Rn, M, 0.01);
      for (const x of M) while (x.sim.events.length) evs.push(x.st + ': ' + x.sim.events.shift());
      if (Rn && Rn.done) break;
    }
    return { M, R: Rn, res: Rn && Rn.res, evs };
  };
  const by = (M, st) => M.find(m => m.st === st);

  // ---------- OEE the way the run counts it ----------
  {
    const bad = [];
    const R0 = { id: 99, T: 900, t: 900, rate: 480, takt: 900 / 480, filled: 440, bad: { weight: 2, temp: 0, rej: 6, drop: 0, crush: 1 }, stopT: 45, shortT: 12, cur: null, done: true,
      stops: [{ t0: 100, d: 25, k: 'blocked', why: 'Capper: it is locked out' }, { t0: 400, d: 12, k: 'starved', why: 'Unscrambler: its bottle hopper is empty' }, { t0: 700, d: 8 + 0, k: 'blocked', why: 'Capper: it is locked out' }] };
    R0.stopT = R0.stops.reduce((a, s) => a + s.d, 0);
    const n = A.now(R0), near = (v, w) => Math.abs(v - w) < 1e-9;
    if (!near(n.a, (900 - 45) / 900) || !near(n.p, (900 / 480) * 440 / 855) || !near(n.q, 431 / 440) || !near(n.oee, n.a * n.p * n.q) || n.good !== 431 || n.nBad !== 9 || n.run !== 855) bad.push('now ' + JSON.stringify(n));
    // an open stop counts once it is 10 s long; a shorter one not yet
    const o1 = A.now(Object.assign(clone(R0), { t: 900, cur: { t0: 880, k: 'starved', why: {} } })), o2 = A.now(Object.assign(clone(R0), { t: 900, cur: { t0: 895, k: 'starved', why: {} } }));
    if (o1.stopT !== 65 || o2.stopT !== 45) bad.push(`open stops ${o1.stopT} ${o2.stopT}`);
    // performance never above 100%
    if (A.now(Object.assign(clone(R0), { filled: 600, bad: {} })).p !== 1) bad.push('performance over 100%');
    const res = A.result(R0);
    if (res.target !== 480 || res.rate !== 480 || res.stopT !== 45 || res.shortT !== 12 || JSON.stringify(res.bad) !== '{"weight":2,"rej":6,"crush":1}'
      || JSON.stringify(res.causes) !== '[{"why":"Capper: it is locked out","d":33,"n":2},{"why":"Unscrambler: its bottle hopper is empty","d":12,"n":1}]' || res.pass !== (res.oee >= A.PASS)) bad.push('result ' + JSON.stringify(res));
    const L = A.lines(res);
    const want = [/^Passed: OEE 90% \(85% needed\) = availability 95% x performance 96% x quality 98%\.$/,
      /^The filler filled 440 bottles in 15:00; your target is 480 \(480 a shift\), and 431 of them were good\.$/,
      /^Availability: the filler stood 0:45 in stops of 10 s or more\. Capper: it is locked out \(0:33, 2 times\); Unscrambler: its bottle hopper is empty \(0:12\)\.$/,
      /^Performance: while it ran it filled at 96% of your target pace, with 0:12 of short waits\. A line slower than its target shows here: faster heads \(Plan it\) or a lower target \(the job board\)\.$/,
      /^Quality: 2 filled outside 3% of its size, 6 rejected by the camera, 1 crushed\.$/];
    want.forEach((re, i) => { if (!re.test(L[i] || '')) bad.push(`line ${i + 1}: ${L[i]}`); });
    // the save: what pass() keeps, cleaned up by FACTORY.norm
    const f = job(); A.pass(f, res);
    const g = F.norm(Object.assign(clone(f), { accept: Object.assign(clone(f.accept), { oee: 7, causes: [{ why: 3 }, { why: 'x', d: 2.7, n: 1 }], bad: { rej: 6, junk: 4 }, left: ['a', 5] }), prod: { at: 1 } }));
    if (!f.accept || f.accept.rate !== 480 || f.accept.T !== 900 || f.accept.stopT !== 45 || f.accept.shortT !== 12 || A.lines(F.norm(clone(f)).accept).join() !== L.join()) bad.push('the saved report: ' + JSON.stringify(f.accept));
    if (g.accept.oee !== 1 || JSON.stringify(g.accept.causes) !== '[{"why":"x","d":2,"n":1}]' || JSON.stringify(g.accept.bad) !== '{"rej":6}' || g.accept.left.join() !== 'a' || g.prod) bad.push('normSave ' + JSON.stringify(g.accept) + ' ' + JSON.stringify(g.prod));
    check(G, 'OEE, the way the run counts it', !bad.length, bad.length ? bad.join('; ') : 'A = run / planned, P = takt x filled / run (at most 100%), Q = good / filled; an open stop counts at 10 s; causes merged and sorted; the report\'s five lines; the save keeps the report and is cleaned up');
  }

  // ---------- The stand-in line ----------
  let f500 = null;
  {
    const bad = [];
    f500 = job('500', 480);
    const a = run(f500, { T: 300 }), r = a.res;
    if (!r || !r.pass || r.a < 0.9 || r.a > 0.97 || r.p < 0.97 || r.q < 0.9 || r.q >= 1 || !r.bad.rej || r.filled < 140 || r.filled > 162
      || !r.causes.length || r.causes[0].why !== 'Start-up: the first bottles on their way from the unscrambler' || r.causes[0].n !== 1) bad.push('cold start: ' + JSON.stringify(r));
    // started with the line already running: no start-up stop, and the bottles filled before it don't count
    let before = 0; const b = run(f500, { at: 60, T: 120, ev: (M, i) => { if (i === 6001) before = M[0].line.items.filter(x => x.kind === 'bottle' && x.accRun === 0).length; } }), q = b.res;
    if (!q || q.stopT || q.causes.length || q.filled < 60 || q.filled > 66 || q.a !== 1 || !(before > 0)) bad.push('warm start: ' + JSON.stringify(q) + ' before ' + before);
    // the stock: every supply full at the start
    const M = F.machines(f500); for (const m of M) { const d = BT.DEFS[m.st]; if (d && d.refill) m.sim[d.refill[0]] = 3; }
    A.start(f500, M, {}); const low = M.filter(m => { const d = BT.DEFS[m.st]; return d && d.refill && m.sim[d.refill[0]] !== d.refill[1]; });
    if (low.length) bad.push('not stocked: ' + low.map(m => m.st).join());
    check(G, 'the stand-in line, 500 mL at 480 a shift', !bad.length, bad.length ? bad.join('; ') : `passes at OEE ${A.pct(r.oee)} (5 min: A ${A.pct(r.a)}, the start-up wait named; P ${A.pct(r.p)}; Q ${A.pct(r.q)}, ${r.bad.rej} camera rejects); a run started on a running line has no start-up stop and doesn't count what was filled before; every supply stocked`);
  }

  // ---------- A line slower than its target ----------
  {
    const bad = [];
    const a = run(job('1000', 480), { T: 300 }), r = a.res, L = r ? A.lines(r) : [];
    if (!r || r.pass || r.p > 0.85 || r.a < 0.9 || !/^Failed: OEE \d+% \(85% needed\)/.test(L[0]) || !/^Performance: while it ran it filled at \d+% of your target pace, with \d+:\d\d of short waits\. A line slower than its target shows here/.test(L[3])) bad.push(JSON.stringify(r) + ' ' + L.join(' | '));
    check(G, '1 L at 480 a shift fails on performance', !bad.length, bad.length ? bad.join('; ') : `OEE ${A.pct(r.oee)}: performance ${A.pct(r.p)} (the 1 L line tops out near 380 a shift), and the report says to fit faster heads or lower the target`);
  }

  // ---------- Stops and what held the filler up ----------
  {
    const bad = [];
    // the unscrambler's hopper empty 40-130 s, refilled; the capper locked out 170-230 s (then RESET and START at the
    // machine). The hopper goes first: after the capper's stop the bottles queued before the filler would cover it.
    const a = run(f500, { T: 300, ev: (M, i) => {
      const ca = by(M, 'capper'), un = by(M, 'unscrambler');
      if (i >= 4000 && i < 13000) un.sim.hopper = 0;
      if (i === 13000) un.sim.hopper = BT.DEFS.unscrambler.refill[1];
      if (i === 17000) ca.loto = { power: false, lock: true };
      if (i === 23000) ca.loto = { power: true };
      if (i >= 23050 && i < 23090) ca.sim.resetHeld = true;
      if (i >= 23150 && i < 23180) ca.sim.startHeld = true;
    } }), r = a.res;
    const c = k => r && r.causes.find(x => x.why === k);
    const lo = c('Capper: it is locked out'), hp = c('Unscrambler: its bottle hopper is empty');
    if (!r || r.pass || !lo || lo.d < 40 || lo.d > 75 || !hp || hp.d < 20 || hp.d > 75 || r.a > 0.8 || !/Capper: it is locked out \(\d:\d\d\)/.test(A.lines(r)[2])) bad.push(JSON.stringify(r && { oee: r.oee, a: r.a, causes: r.causes, filled: r.filled }) + ' events ' + a.evs.slice(0, 8).join(' | '));
    check(G, 'stops and what held the filler up', !bad.length, bad.length ? bad.join('; ') : `the capper locked out a minute: "${lo.why}" (${A.mmss(lo.d)}); the hopper empty: "${hp.why}" (${A.mmss(hp.d)}); availability ${A.pct(r.a)}, so it fails`);
  }

  // ---------- Production ----------
  {
    const bad = [];
    const fy = job('500', 480), pr = yours(P, fy, { net: true });
    if (pr.length) bad.push('everything yours: ' + pr.join(' / '));
    const g = F.norm(clone(fy));
    if (A.blockers(g).length || JSON.stringify(A.row(g)) !== '["Production","Not yet: run the acceptance run (central HMI)","warm"]') bad.push('before: ' + JSON.stringify([A.blockers(g), A.row(g)]));
    // the run on your own programs, every handshake over EtherNet/IP, UCP-1 on yours
    const a = run(g, { T: 300 }), r = a.res, M = a.M;
    if (!M.every(m => m.ownProg) || !by(M, 'filler').hsIn || by(M, 'filler').hsIn.via !== 'net' || !M.some(m => m.kind === 'utility' && m.net)) bad.push('the line is not all yours: ' + M.map(m => `${m.st}:${!!m.ownProg}`).join());
    if (!r || !r.pass) bad.push('the run: ' + JSON.stringify(r));
    else {
      const out = A.pass(g, r);
      if (!out.prod || out.left.length || !g.prod || g.prod.key !== A.prodKey(g) || !/^In production: acceptance run passed, OEE \d+%$/.test(A.row(g)[1]) || A.row(g)[2]) bad.push('production: ' + JSON.stringify([out, A.row(g)]));
      const h = F.norm(clone(g));
      if (!h.prod || h.prod.key !== g.prod.key || A.boot(h) !== null || !h.prod) bad.push('after a save: ' + JSON.stringify(h.prod));
      // a layout change only planned keeps it in production
      const pl = F.norm(clone(g)); pl.plan = clone(pl.layout); pl.plan.m.reverse(); const pl2 = F.norm(pl);
      if (F.readout(pl2).find(x => x[0] === 'Layout')[1] !== 'Built, changes planned' || A.boot(pl2) !== null) bad.push('a planned change: ' + JSON.stringify(F.readout(pl2).find(x => x[0] === 'Layout')));
      // a program tested again: the line changed
      const ch = F.norm(clone(g)), ca = F.machines(ch).find(m => m.st === 'capper'); ch.progs.capper.at -= 1000; R.install(ch, 'capper', ca.wos[0].answer);
      const t1 = A.boot(ch);
      if (t1 !== 'Your factory is out of production: the line changed since its acceptance run. Run it again (central HMI) to go back into production.' || ch.prod
        || !/^Acceptance run passed \(OEE \d+%\), but not in production: run it again$/.test(A.row(ch)[1])) bad.push('a change: ' + t1 + ' ' + JSON.stringify(A.row(ch)));
      // something temporary again: the power back on the contractor's feeds
      const tp = F.norm(clone(g)); W.uninstall(tp);
      const t2 = A.boot(tp);
      if (!/^Your factory is out of production: 480 V power: Temporary feeds/.test(t2 || '') || tp.prod) bad.push('temporary: ' + t2);
    }
    // a passed run on the makers' line: not in production, the temporary rows listed
    const mk = clone(f500), good = Object.assign({}, r || {}, { pass: true, oee: 0.9, a: 0.95, p: 0.97, q: 0.98, causes: [], bad: {} }), o2 = A.pass(mk, good);
    if (o2.prod || mk.prod || !o2.left.some(x => /^Machine panels: /.test(x)) || !o2.left.some(x => /^Network: /.test(x)) || !/^Acceptance run passed \(OEE 90%\), but not in production: \d+ still temporary$/.test(A.row(mk)[1])) bad.push('the makers\' line: ' + JSON.stringify([o2, A.row(mk)]));
    // a failed run: no production, and the row says so
    const fl = F.norm(clone(fy)), o3 = A.pass(fl, Object.assign({}, good, { pass: false, oee: 0.6 }));
    if (o3.prod || fl.prod || A.row(fl)[1] !== 'Acceptance run failed: OEE 60% (85% needed)') bad.push('a failed run: ' + JSON.stringify(A.row(fl)));
    check(G, 'production', !bad.length, bad.length ? bad.join('; ') : `everything yours passes on your own programs (OEE ${r ? A.pct(r.oee) : '?'} in 5 min) and goes into production; it survives a save and a planned layout change; a program tested again or the power back on temporary feeds takes it out; the makers' line passes but stays out; a failed run too`);
  }

  // ---------- UCP-1 on your network ----------
  {
    const bad = [], T = U.TYPE;
    const inService = (f, M) => { const c = M.ctxOf(f), s = M.suggest(c); M.setDraft(f, s); M.saveTest(f, M.commission(s, c)); return M.install(f, c); };
    const f = job('500', 480);
    const c0 = N.ctxOf(f);
    if (c0.mach.some(m => m.util)) bad.push('UCP-1 on the network before its panel is in service');
    inService(f, P.PIPE); inService(f, P.AIR); inService(f, P.SUMP);
    { const s = PN.suggest(f, T), r = PN.commission(f, T, s); PN.setDraft(f, T, s); PN.saveTest(f, T, r); PN.install(f, T); }
    const c1 = N.ctxOf(f), um = c1.mach.find(m => m.util), s = N.suggest(f);
    if (!um || um.t !== T || um.name !== 'UCP-1' || !s.m[T] || s.m[T].a1 !== '10.10.20.30' || s.line.hmi.to[T] !== '10.10.20.30') bad.push('the plan: ' + JSON.stringify([um, s.m[T], s.line && s.line.hmi.to[T]]));
    const r = N.commission(f, s);
    if (!r.pass) bad.push('the test: ' + r.lines.filter(l => !l.pass).map(l => l.text).join(' / '));
    N.setDraft(f, s); N.saveTest(f, r); N.install(f);
    const M = F.machines(F.norm(clone(f))), u = M.find(m => m.kind === 'utility');
    if (!u || !u.net || u.net.a1 !== '10.10.20.30' || !u.net.conn.tile || !N.tileOk(u) || !N.hmiOk(u) || JSON.stringify(N.row(f)) !== '["Network","Yours: 8 controllers and 11 devices on EtherNet/IP"]') bad.push('in service: ' + JSON.stringify([u && u.net && Object.keys(u.net.conn), N.row(f)]));
    else {
      u.sim.events.length = 0; N.pull(u, 'a1'); for (let k = 0; k < 30; k++) N.tick(u, 0.1);
      if (N.tileOk(u) || !N.hmiOk(u) || u.sim.events.join() !== 'No comms with the central HMI: A1 is out.') bad.push(`A1 pulled: tile ${N.tileOk(u)}, its own HMI ${N.hmiOk(u)}, ${u.sim.events.join(' | ')}`);
      N.plug(u, 'a1'); for (let k = 0; k < 60; k++) N.tick(u, 0.1);
      if (!N.tileOk(u)) bad.push('plugged back: the tile stays out');
    }
    check(G, 'UCP-1 on your network', !bad.length, bad.length ? bad.join('; ') : 'in the plan once its panel is in service, A1 10.10.20.30 on the line network; the test passes with it (27 ports); the central HMI\'s tile connects; its A1 out: No comms on the central HMI (its message), its own HMI still talks; plugged back, the tile comes back');
  }
};
