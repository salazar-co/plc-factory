// Checks on UCP-1, the utilities control panel (step 6 Part 4f, plc-factory/js/util.js), without the 3D game:
//  - its I/O list follows what is in service: the suggested piping, air and sump (the filler's run relay, P-101's
//    Hand-Off-Auto and starter contacts, the tank's level switches, the transmitters, the compressor's and CP-301's
//    contacts, RESET from the HMI), a variant with a pressure switch, an air-operated and a mix-proof valve and a mag
//    meter, and a pump on a drive (the drive's run relay); nothing without the product piping in service
//  - the integrator's program verifies, and passes its bench test for both (start with the filler after the valves
//    report open, failed to start, dry run, a stuck valve, the tank low), with and without your panel's wiring
//  - the panel test: the suggested wiring passes; swapped inputs, swapped outputs, swapped switch tops and a 4-20 mA
//    channel set up for 0-10 V fail the I/O checkout; something in UCP-1's spot fails its check; only a passed test goes
//    in service; a change to what is piped takes it out of service
//  - on the line: the line makes the same with UCP-1 as without; Hand-Off-Auto, a starter that doesn't answer, the
//    suction valve shut (dry run), the tank low, the air off (low air), a valve stuck shut (valve fault, named on the HMI)
//  - the save, the program kept with its I/O list (sync), the HUD rows, and the planners' texts point to UCP-1
'use strict';
const fs = require('fs'), path = require('path');

module.exports = function utilChecks(P, check) {
  const G = 'utilities4f', F = P.FACTORY, U = P.UTIL, PI = P.PIPE, A = P.AIR, SU = P.SUMP, PN = P.PANEL, W = P.PWR, FL = P.faults;
  if (!U) { check(G, 'util.js loaded', false, 'P.UTIL is missing'); return; }
  const clone = o => JSON.parse(JSON.stringify(o)), T = 'utilities';
  const job = () => { const f = F.norm({ v: 1, name: 'T', product: 'bottles', size: '1000', rate: 380 }); f.layout = F.suggest(f); return F.norm(f); };
  const inService = (f, M, sys) => { const c = M.ctxOf(f), s = sys || M.suggest(c); M.setDraft(f, s); M.saveTest(f, M.commission(s, c)); return M.install(f, c); };
  const ucp = (f, sys) => { const s = sys || PN.suggest(f, T), r = PN.commission(f, T, s); PN.setDraft(f, T, s); PN.saveTest(f, T, r); return { r, e: PN.install(f, T) }; };
  const tags = a => a.map(x => x.tag).join(' ');
  const lines = r => (r.lines || []).filter(l => !l.pass).map(l => l.text).join(' / ');

  // the suggested utilities
  const f0 = job();
  const p0 = U.plan(f0);
  inService(f0, PI); inService(f0, A); inService(f0, SU);
  const f = F.norm(clone(f0)), pl = U.plan(f);
  // the variant: a pressure switch on P-101's discharge, an air-operated valve, a mix-proof valve before the filler and a mag meter
  function variant() {
    const v = job(), c = PI.ctxOf(v), s = PI.suggest(c);
    s.runs[1].parts.push({ id: 'PSL-101', kind: 'ps', s: 1.5, set: 0.5 });
    s.runs[2].parts.push({ id: 'XV-101', kind: 'airop', s: 2.0 }, { id: 'FT-101', kind: 'mag', s: 3.0 }, { id: 'XV-102', kind: 'mixproof', s: 4.5 });
    s.runs[1].parts.sort((a, b) => a.s - b.s); s.runs[2].parts.sort((a, b) => a.s - b.s);
    if (!inService(v, PI, s)) return null;
    inService(v, A); inService(v, SU);
    return F.norm(clone(v));
  }
  const fv = variant(), pv = fv && U.plan(fv);

  // ---------- The I/O list ----------
  {
    const bad = [];
    if (p0 !== null) bad.push('a plan with nothing in service');
    if (!pl) bad.push('no plan with the piping in service');
    else {
      if (tags(pl.ins) !== 'FILLER_RUN P101_AUTO P101_RUN LSL101 LSH101 C1_RUN C1_FLT CP301_ALM CP301_RUN UTIL_RESET') bad.push('inputs ' + tags(pl.ins));
      if (pl.ins[0].addr !== 'I:0/0' || pl.ins[pl.ins.length - 1].addr !== 'I:0/15') bad.push('FILLER_RUN at I:0/0 and RESET at I:0/15');
      if (tags(pl.outs) !== 'P101_START' || pl.outs[0].cls.fixed !== 'CR-101') bad.push('outputs ' + tags(pl.outs));
      if (tags(pl.ai) !== 'LT101 TT101 PT101 PT201' || pl.ai[2].range.join() !== '0,10,bar') bad.push('analog ' + tags(pl.ai));
      const p = pl.pumps[0];
      if (!p || p.dry.how !== 'pt' || p.dry.by !== 'PT-101' || p.lsl !== 'I:0/3' || pl.left.length) bad.push('P-101 ' + JSON.stringify(p && p.dry));
      if (!pl.ins.filter(x => x.cls.rest).every(x => /^(LSL101|LSH101|C1_FLT|CP301_ALM)$/.test(x.tag))) bad.push('the contacts that are closed at rest');
    }
    if (!pv) bad.push('the variant did not go in service');
    else {
      if (tags(pv.ins) !== 'FILLER_RUN P101_AUTO P101_RUN XV101_ZSO XV101_ZSC XV102_ZSO XV102_ZSC LSL101 LSH101 PSL101 C1_RUN C1_FLT CP301_ALM CP301_RUN UTIL_RESET') bad.push('variant inputs ' + tags(pv.ins));
      if (tags(pv.outs) !== 'P101_START XV101_SOL XV102_SOL') bad.push('variant outputs ' + tags(pv.outs));
      if (pv.pumps[0].dry.how !== 'psl' || pv.pumps[0].dry.by !== 'PSL-101' || !pv.ai.some(x => x.tag === 'FT101')) bad.push('variant dry run by ' + pv.pumps[0].dry.by);
    }
    // P-101 on a drive in your 480 V side: the drive's run relay and its run input, the same I/O list
    const fd = clone(f), c = W.ctxOf(fd), sw = W.suggest(fd);
    sw.br['pump:P-101'] = Object.assign({}, sw.br['pump:P-101'], { st: 'vfd', vfd: 'D1P4' });
    fd.power = { draft: sw, installed: W.normSys(sw), at: c.key, test: { pass: true, at: 1, key: c.key } };
    const pd = U.plan(F.norm(fd)), run = pd && pd.ins.find(x => x.tag === 'P101_RUN');
    if (!pd || !pd.pumps[0].vfd || !run || run.cls.fixed !== 'P-101 VFD' || !/drive panel/.test(run.cls.ext) || pd.key !== pl.key) bad.push('on a drive ' + JSON.stringify(run && run.cls));
    check(G, 'the I/O list', !bad.length, bad.length ? bad.join('; ') : `${pl.ins.length} inputs, ${pl.outs.length} output, ${pl.ai.length} analog from the suggested utilities (dry run by ${pl.pumps[0].dry.by}); the variant ${pv.ins.length} in, ${pv.outs.length} out, dry run by ${pv.pumps[0].dry.by}; nothing until the piping is in service; on a drive its run relay`);
  }

  // ---------- The integrator's program and its bench test ----------
  {
    const bad = [], seen = [];
    for (const [name, x] of [['suggested', pl], ['variant', pv]]) {
      if (!x) continue;
      const prog = U.program(x);
      P.configure(U.ioOf(x), null);
      const v = P.verify(prog); if (v.length) bad.push(name + ' verify ' + v.join(', '));
      U.useRanges(x);
      const r = P.runSimTest(prog, U.test(x), function () { return new U.Bench(x); });
      if (!r.pass) bad.push(name + ': ' + lines(r));
      seen.push(`${name} ${prog.rungs.length} rungs, ${r.lines.length} bench lines`);
    }
    const b0 = U.benchRun(f, null), bv = fv && U.benchRun(fv, null);
    if (!b0.pass) bad.push('bench run ' + lines(b0));
    if (!bv || !bv.pass) bad.push('variant bench run ' + (bv ? lines(bv) : 'none'));
    const want = ['valve fault', 'dry run', 'failed to start'].filter(w => !(bv ? bv.lines : []).some(l => new RegExp(w.split(' ')[0], 'i').test(l.text)));
    if (want.length) bad.push('the variant bench run never tried: ' + want.join(', '));
    check(G, 'the integrator\'s program', !bad.length, bad.length ? bad.join('; ') : seen.join(', ') + ', all pass');
  }

  // ---------- The panel test ----------
  let fu = null;
  {
    const bad = [];
    const sys = PN.suggest(f, T), r = PN.commission(f, T, sys);
    if (!r.pass) bad.push('the suggested wiring: ' + r.checks.filter(c => c.pass === false).map(c => c.text).concat(r.checkout.rows.filter(x => !x.ok).map(x => x.text), r.runs.length ? [lines(r.runs[0])] : []).join(' / '));
    if (!r.checks.some(c => c.id === 'spot' && c.pass)) bad.push('no spot check');
    const fx = clone(f);
    if (PN.install(fx, T) === null) bad.push('it went in service without a test');
    const mistakes = [], fail = (name, s, why) => { const x = PN.commission(f, T, s); const txt = x.checkout.rows.filter(y => y.ok === false).map(y => y.text).join(' / '); if (x.pass || !why.test(txt)) mistakes.push(`${name}: ${x.pass ? 'passed' : txt.slice(0, 120)}`); };
    const swapIn = clone(sys); [swapIn.w['P101_AUTO:o'], swapIn.w['P101_RUN:o']] = [sys.w['P101_RUN:o'], sys.w['P101_AUTO:o']];
    fail('HS-101 and K1 swapped', swapIn, /P101_RUN/);
    const ana = clone(sys); ana.ai[0] = 'V';
    fail('LT-101 set up for 0-10 V', ana, /LT101|Ch00/);
    const off = clone(sys); delete off.w['LSL101:o'];
    fail('LSL-101 not landed', off, /LSL101/);
    if (pv) {
      const sv = PN.suggest(fv, T), rv = PN.commission(fv, T, sv);
      if (!rv.pass) bad.push('the variant\'s suggested wiring: ' + rv.checkout.rows.filter(x => !x.ok).map(x => x.text).concat(rv.runs.length ? [lines(rv.runs[0])] : []).join(' / '));
      const zs = clone(sv); [zs.w['XV101_ZSO:o'], zs.w['XV101_ZSC:o']] = [sv.w['XV101_ZSC:o'], sv.w['XV101_ZSO:o']];
      const x = PN.commission(fv, T, zs); if (x.pass) mistakes.push('ZSO-101 and ZSC-101 swapped passed');
      const so = clone(sv); [so.w['P101_START:a'], so.w['XV101_SOL:a']] = [sv.w['XV101_SOL:a'], sv.w['P101_START:a']];
      const y = PN.commission(fv, T, so); if (y.pass) mistakes.push('CR-101 and XY-101 swapped passed');
    }
    // something of yours in UCP-1's spot by MSB-1
    const fp0 = PI.footprint; PI.footprint = e => (e.kind === 'tank' ? [-1.5, -0.5, -5.9, -5.1] : fp0(e));
    const sp = U.checks(f).find(c => c.id === 'spot'); PI.footprint = fp0;
    if (!sp || sp.pass || !/T-101/.test(sp.text)) bad.push('a tank in the spot: ' + JSON.stringify(sp));
    const fi = clone(f), done = ucp(fi, sys);
    if (done.e) bad.push('install: ' + done.e);
    fu = F.norm(clone(fi));
    if (!PN.inService(fu, T)) bad.push('not in service after a save');
    if (mistakes.length) bad.push(...mistakes);
    // a change to what is piped (the tank's high-level switch taken off) takes it out of service
    const fc = clone(fi), cs = PI.installed(fc); const t = cs.eq.find(e => e.kind === 'tank'); t.opts = Object.assign({}, t.opts, { lsh: false });
    if (!inService(fc, PI, PI.normSys(cs))) bad.push('the changed piping did not go in service');
    else if (PN.inService(fc, T) || !/Out of service/.test(U.row(fc)[1])) bad.push('still in service after the piping changed: ' + U.row(fc)[1]);
    check(G, 'the panel test', !bad.length, bad.length ? bad.join('; ') : `the suggested wiring passes (${r.checkout.rows.length} rows in the I/O checkout, ${r.runs[0].lines.length} bench lines); 5 mistakes fail; a tank in the spot fails; in service only after a passed test, out of service when the piping changes`);
  }

  // ---------- On the line ----------
  const line = fx => { const M = F.machines(F.norm(clone(fx))); for (const m of M) { m.plc = new P.PLC(); m.plc.load(m.good); m.loto = { power: true }; } return M; };
  const ev = [];
  const run = (M, secs, hook) => { for (let i = 0; i < secs * 100; i++) { for (const x of M) { x.plc.setInputs(FL.elecIn(x, x.sim.inputs(), 0.01)); if (x.sim.analog) x.plc.setAnalog(FL.elecAI(x, P.lx.ai(x.sim))); x.plc.scan(10); x.sim.applyOutputs(FL.elecOut(x, x.plc.out(), 0.01)); if (x.sim.setAO) x.sim.setAO(x.plc.AO); x.sim.step(0.01); } for (const x of M) for (const e of x.sim.events.splice(0)) ev.push(x.short + ': ' + e); if (hook) hook(i / 100); } };
  const start = M => { for (const m of M) m.sim.startHeld = true; run(M, 0.3); for (const m of M) m.sim.startHeld = false; };
  const reset = (M, u) => { u.sim.resetHeld = true; run(M, 0.4); u.sim.resetHeld = false; };
  let Mb = null, u = null;
  if (fu) {
    const bad = [];
    P.seed(7); const Ma = line(f); start(Ma); run(Ma, 240);
    P.seed(7); Mb = line(fu); start(Mb); run(Mb, 240);
    u = Mb.find(m => m.id === U.ID);
    const sa = JSON.stringify(Ma[0].line.stats), sb = JSON.stringify(Mb[0].line.stats);
    if (!u || !u.panel || Ma.some(m => m.id === U.ID)) bad.push('UCP-1 on the line: ' + Mb.map(m => m.id).join());
    if (sa !== sb) bad.push(`the line made ${sa} without UCP-1, ${sb} with it`);
    if (u && (!u.line.product.st.run['P-101'] || !u.plc.out()[0])) bad.push('P-101 not running on UCP-1');
    if (ev.some(e => /^UCP-1/.test(e))) bad.push('alarms in a plain run: ' + ev.filter(e => /^UCP-1/.test(e)).join(' / '));
    check(G, 'the line with UCP-1', !bad.length, bad.length ? bad.join('; ') : `the same 4 minutes with and without it (${Ma[0].line.stats.made} made, ${Ma[0].line.stats.good} good cases); P-101 runs on CR-101; no alarms`);
  }
  if (u) {
    const bad = [], rt = u.line.product, p = u.util.pumps[0], B = b => !!u.plc.read(b), act = () => u.sim.active.map(a => a.id);
    // Hand-Off-Auto to Off: it stops, nothing trips; back to Auto it runs
    rt.cycleHOA('P-101'); run(Mb, 5);
    if (rt.st.run['P-101'] || u.plc.out()[0] || B(p.fts.bit)) bad.push('HOA Off');
    rt.cycleHOA('P-101'); rt.cycleHOA('P-101'); run(Mb, 3);
    if (!rt.st.run['P-101']) bad.push('back in Auto, not running');
    // the starter doesn't answer: failed to start in 3 s, on the HMI; RESET with it fixed runs it again
    rt.tripped['P-101'] = true; let t0 = null; run(Mb, 6, t => { if (t0 === null && B(p.fts.bit)) t0 = t; });
    const fts = act().includes('P-101:fts') && u.sim.active.find(a => a.id === 'P-101:fts').text;
    if (t0 === null || t0 < 2.8 || t0 > 3.3 || !fts || u.plc.out()[0]) bad.push(`failed to start after ${t0} s, alarm ${fts}`);
    rt.tripped['P-101'] = false; reset(Mb, u); run(Mb, 3);
    if (!rt.st.run['P-101'] || B(p.fts.bit)) bad.push('after RESET');
    // the suction valve shut: no pressure at PT-101, the dry-run trip in 5 s
    rt.toggleValve('HV-101'); let t1 = null; run(Mb, 8, t => { if (t1 === null && B(p.dryT.bit)) t1 = t; });
    const dry = act().includes('P-101:dry');
    if (t1 === null || t1 < 4.8 || t1 > 7 || !dry || rt.st.run['P-101']) bad.push(`dry run after ${t1} s, alarm ${dry}`);
    rt.toggleValve('HV-101'); reset(Mb, u); run(Mb, 4);
    if (!rt.st.run['P-101']) bad.push('after the dry run and RESET');
    // the tank low: LSL-101 stops the pump, the syrup room's batch brings it back
    rt.st.level['T-101'] = 0.14 * PI.TANKS[rt.sys.eq.find(e => e.id === 'T-101').model].h; let lo = null, back = null;
    run(Mb, 30, t => { if (lo === null && !u.plc.I[3]) lo = t; if (lo !== null && back === null && u.plc.I[3]) back = t; });
    if (lo === null || back === null || !rt.st.run['P-101'] || !ev.some(e => /UCP-1: T-101 low level/.test(e))) bad.push(`tank low: LSL open at ${lo}, closed at ${back}`);
    // the air off: low air on the HMI under 5.8 bar
    u.line.air.compMode('C-1', 'off'); let la = null; run(Mb, 150, t => { if (la === null && act().includes('PT201:low')) la = t; });
    const pa = u.plc.AI[3];
    u.line.air.compMode('C-1', 'auto'); run(Mb, 40);
    if (la === null || !ev.some(e => /UCP-1: Low air: PT-201 reads 5\.\d bar \(alarm under 5\.8 bar\)/.test(e))) bad.push(`low air (${pa.toFixed(2)} bar after 150 s): ` + ev.filter(e => /Low air/.test(e)).join(' / '));
    // the HUD and the HMI
    const ro = U.readout(u), hm = U.hmiRows(u);
    if (!ro.some(r => r[0] === 'P-101' && /Running \(Auto\)/.test(r[1])) || hm.map(g => g[0]).join() !== 'Product system,Transmitters,Air and sump') bad.push('readout ' + JSON.stringify(ro.slice(0, 3)));
    check(G, 'UCP-1 in play', !bad.length, bad.length ? bad.join('; ') : `Off stops P-101 without a trip; a starter that doesn't answer trips in ${t0.toFixed(1)} s; HV-101 shut trips it dry in ${t1.toFixed(1)} s; RESET runs it again; T-101 low stops it until the batch; low air at ${la.toFixed(0)} s with C-1 off`);
  }
  // a valve stuck shut on the variant's line: the valve fault names it, the pump never starts; freed, RESET runs it all
  if (pv) {
    const bad = [], fv1 = clone(fv), d = ucp(fv1);
    if (d.e) bad.push('variant install: ' + d.e);
    else {
      const M = line(fv1), uv = M.find(m => m.id === U.ID), rt = uv.line.product;
      uv.sim.flt.stuck = { 'XV-101': true };
      const n0 = ev.length; start(M); run(M, 9);
      const vf = uv.sim.active.find(a => a.id === 'vflt');
      if (!vf || !/XV-101 didn't reach its position/.test(vf.text) || rt.st.run['P-101'] || uv.plc.out()[1]) bad.push('stuck: ' + JSON.stringify(vf) + ' run ' + rt.st.run['P-101']);
      uv.sim.flt.stuck = {}; reset(M, uv); run(M, 6);
      if (!rt.st.run['P-101'] || rt.valveOpen('XV-101') < 0.99 || uv.sim.active.length) bad.push('freed and RESET: run ' + rt.st.run['P-101'] + ', XV-101 ' + rt.valveOpen('XV-101'));
      if (!ev.slice(n0).some(e => /UCP-1: Valve fault: XV-101/.test(e))) bad.push('no valve fault alarm');
    }
    check(G, 'a stuck valve', !bad.length, bad.length ? bad.join('; ') : 'XV-101 stuck shut: the valve fault names it, P-101 never starts; freed and RESET, the valves open and P-101 runs');
  }

  // ---------- The save, sync, the HUD row, the texts ----------
  {
    const bad = [];
    if (fu) {
      const r2 = F.norm(clone(fu));
      if (!PN.inService(r2, T) || JSON.stringify(r2.panels[T]) !== JSON.stringify(fu.panels[T])) bad.push('the save round trip');
      if (U.row(fu)[1] !== 'In service: UCP-1 runs the pump and valves') bad.push('row ' + U.row(fu)[1]);
    }
    if (!/Comes once your product piping is in service/.test(U.row(job())[1])) bad.push('row without piping ' + U.row(job())[1]);
    if (u) {
      const s = { ukey: 'old', draft: { rungs: [] }, plcProg: { rungs: [] } };
      if (!U.sync(u, s) || s.ukey !== u.ukey || s.plcProg.rungs.length !== u.good.rungs.length || U.sync(u, s)) bad.push('sync');
      if (U.sync(u, {}) !== false) bad.push('sync on a new save said it replaced something');
    }
    const JS = path.join(__dirname, '..', 'plc-factory', 'js'), src = n => fs.readFileSync(path.join(JS, n), 'utf8');
    for (const [n, re] of [['pipeplan.js', /Until you wire it \(Part 4\)/], ['airplan.js', /Until you wire them \(Part 4\)/], ['sumpplan.js', /Until you wire it \(Part 4\)/], ['air.js', /you wire it in Part 4/], ['piping.js', /Wired in Part 4;/]]) if (re.test(src(n))) bad.push(n + ' still says Part 4');
    if (!/UCP-1/.test(src('pipeplan.js')) || !/UCP-1/.test(src('airplan.js')) || !/UCP-1/.test(src('sumpplan.js'))) bad.push('a planner doesn\'t name UCP-1');
    check(G, 'the save and the texts', !bad.length, bad.length ? bad.join('; ') : 'the save keeps it in service; a program from another I/O list is replaced once; the HUD rows; the planners name UCP-1');
  }
};
