// Checks on lost connections in your programs and UCP-1's own program (step 6 Part 5c: plc-factory/js/plc.js GSV,
// net.js modStatus and the network test's cable pulls, progs.js, util.js, trace.js), without the 3D game:
//  - GSV in the engine: FaultCode and EntryStatus through a module's connection states, a false rung keeps the value,
//    no hook reads Running, no such module is a minor fault, and verify's warnings
//  - the filler on VB1 and the palletizer on RIO1: the work order says so, the maker's program fails the pulled cable
//    with the GSV tip, the answer passes (and its timeline replays the lost connection as recorded), and the usual
//    mistakes fail where they should (the GSV only on the belt, no red light, the wrong module); EntryStatus = Running
//    passes too
//  - in service: the key has the network modules, a program goes out of service for the network ('net'), a rebuild
//    ('build') and UCP-1's I/O list ('plan'); the save keeps UCP-1's entries
//  - "Major fault on controller" unchecked: the network test's cable pulls pass when your program in service reads the
//    module with a GSV and stops the machine, and fail with the makers' programs or yours without a GSV
//  - in the hall, with the box unchecked: VB1's cable out stops the filler with the red light and no controller fault,
//    the module object's answers through lost, connecting and running, and it waits for START
//  - UCP-1's own program (WO-9101): the work order, the loop check's mistakes, the starter rungs, the integrator's program
//    passes all three runs, a missing trip is marked where the bench looked, the start-up engineer's loop fails, and in
//    service UCP-1 runs yours
'use strict';

module.exports = function prog5cChecks(P, check) {
  const G = 'programs5c', R = P.PROGS, MK = P.MK, F = P.FACTORY, N = P.NET, U = P.UTIL, FL = P.faults, PN = P.PANEL;
  if (!R || !R.netAware || !U || !U.ownCommission || !N || !N.modStatus) { check(G, 'Part 5c loaded', false, 'progs.js netAware, util.js ownCommission or net.js modStatus is missing'); return; }
  const clone = o => JSON.parse(JSON.stringify(o));
  const fails = r => (r && r.lines ? r.lines.filter(l => !l.pass).map(l => l.text).join(' / ') : String(r));
  const tagAddr = (io, tag) => Object.keys(io).find(a => io[a] && io[a].tag === tag);
  const row = cells => { const r = new Array(P.COLS).fill(null); (cells || []).forEach((c, i) => { r[i] = c; }); return r; };
  const rung = (rows, out) => { const r = { comment: '', rows: rows.map(row), links: [], out }; P.normalizeRung(r); return r; };

  // ---------- GSV in the engine ----------
  {
    const bad = [];
    P.configure({ 'I:0/0': { tag: 'START_PB' }, 'O:0/1': { tag: 'FILL', net: 'VB1' } }, null);
    if (JSON.stringify(P.MODULES) !== '["VB1"]') bad.push('MODULES ' + JSON.stringify(P.MODULES));
    const gsv = (attr, addr, inst) => ({ op: 'GSV', cls: 'Module', inst: inst === undefined ? 'VB1' : inst, attr, addr });
    const prog = { version: 1, rungs: [rung([[]], gsv('FaultCode', 'N7:0')), rung([[]], gsv('EntryStatus', 'N7:1')), rung([[{ op: 'XIC', addr: 'I:0/0' }]], gsv('FaultCode', 'N7:2'))] };
    const plc = new P.PLC(); plc.load(prog); let st = null; plc.modules = id => (id === 'VB1' ? st : null);
    const scan = on => { const I = new Array(16).fill(false); I[0] = !!on; plc.setInputs(I); plc.scan(10); return [plc.N[0], plc.N[1], plc.N[2]].join(); };
    st = { entry: 0x4000, code: 0 }; const a = scan(true);
    st = { entry: 0x1000, code: 0x0203 }; const b = scan(false);
    st = { entry: 0x3000, code: 0x0204 }; const c = scan(true);
    if (a !== '0,16384,0' || b !== '515,4096,0' || c !== '516,12288,516') bad.push(`running ${a}, lost with the third rung false ${b}, connecting ${c}`);
    const p2 = new P.PLC(); p2.load(prog); p2.setInputs(new Array(16).fill(true)); p2.scan(10);
    if (p2.N[0] !== 0 || p2.N[1] !== 0x4000 || p2.minor) bad.push(`no hook: ${p2.N[0]}, ${p2.N[1]}, ${JSON.stringify(p2.minor)}`);
    const p3 = new P.PLC(); p3.load(prog); p3.modules = () => null; p3.N[0] = 7; p3.setInputs(new Array(16).fill(false)); p3.scan(10);
    if (!p3.minor || !/^GSV: there is no module VB1 in this controller's I\/O tree\. \S+ keeps its value\./.test(p3.minor.text) || p3.N[0] !== 7) bad.push('no such module: ' + JSON.stringify(p3.minor) + ' ' + p3.N[0]);
    const w = P.verify({ version: 1, rungs: [rung([[]], gsv('FaultCode', 'N7:0', '')), rung([[]], gsv('FaultCode', 'N7:1', 'RIO1')), rung([[]], gsv('Mode', 'N7:2'))] }).join(' | ');
    if (!/Rung 0: GSV needs the module to read/.test(w) || !/Rung 1: GSV reads RIO1, but this controller's I\/O tree has no module RIO1 \(it has VB1\)/.test(w) || !/Rung 2: GSV needs the attribute to read: EntryStatus or FaultCode/.test(w)) bad.push('verify: ' + w);
    P.configure({ 'I:0/0': { tag: 'START_PB' } }, null);
    const w2 = P.verify({ version: 1, rungs: [rung([[]], gsv('FaultCode', 'N7:0'))] }).join(' | ');
    if (P.MODULES.length || !/GSV reads VB1, but this controller has no network modules in its I\/O tree/.test(w2)) bad.push('no modules: ' + JSON.stringify(P.MODULES) + ' ' + w2);
    check(G, 'GSV in the engine', !bad.length, bad.length ? bad.join('; ') : 'FaultCode 0 / 515 / 516 and EntryStatus 16384 / 4096 / 12288 through running, lost and connecting; a false rung keeps its word; no hook reads Running; no such module is a minor fault; verify warns on no module, the wrong module, no network and a bad attribute');
  }

  // ---------- A factory with your builds and your network ----------
  const job = (size, rate) => {
    let f = F.norm({ v: 1, name: 'T', product: 'bottles', size: size || '1000', rate: rate || 380 }); f.layout = F.suggest(f); f = F.norm(f);
    f.installed = f.installed || {}; for (const t of R.ORDER) f.installed[t] = MK.makerBuild(t);
    return F.norm(f);
  };
  const netOn = f => { const s = N.suggest(f); N.setDraft(f, s); N.saveTest(f, N.commission(f, N.draft(f))); N.install(f); return f; };
  const f = netOn(job());
  const Mx = F.machines(f), fi = Mx.find(m => m.st === 'filler'), pa = Mx.find(m => m.st === 'palletizer'), ca = Mx.find(m => m.st === 'capper');

  // ---------- The filler on VB1 and the palletizer on RIO1 ----------
  let fiAns = null, paAns = null;
  {
    const bad = [], seen = [];
    const nf = R.netOf(f, 'filler'), np = R.netOf(f, 'palletizer');
    if (nf.length !== 1 || nf[0].id !== 'VB1' || nf[0].fs !== 'clear' || !nf[0].pts.some(p => p.tag === 'FILL') || np.length !== 1 || np[0].id !== 'RIO1'
      || np[0].pts.map(p => p.tag).join() !== 'PE_PICK,PAL_PRESENT,JAM_OK' || R.netOf(f, 'capper').length) bad.push('netOf ' + JSON.stringify([nf, np].map(x => x.map(y => [y.id, y.fs, y.pts.map(p => p.tag).join('/')]))));
    const w = fi.wos[0];
    if (!w || w.id !== 'own-filler' || !/Your network has VB1, the valve bank, in its I\/O tree: the test pulls its cable with it running\./.test(w.brief)
      || !w.req.includes('VB1\'s cable pulled with the filler running: it stops with the red light, and once it is back it waits for START')
      || !w.learn.some(l => /^VB1 \(the fill valves\) is on your network, not on the local cards\./.test(l)) || !w.learn.some(l => /^GSV \(Get System Value\)/.test(l))
      || !/^VB1: a rung with GSV Module VB1 FaultCode into a DINT/.test(w.hints[w.hints.length - 1])) bad.push('the filler\'s work order: ' + JSON.stringify({ brief: w && w.brief, req: w && w.req, hint: w && w.hints.slice(-1) }));
    if (!/the test pulls its cable/.test(pa.wos[0].brief) || !pa.wos[0].learn.some(l => /^RIO1 \(the pallet station's eyes and the jam switch\) is on your network/.test(l)) || ca.wos[0].learn.some(l => /GSV/.test(l))) bad.push('the palletizer\'s or the capper\'s work order');
    const test = (m, name, prog, pass, re, opts) => {
      P.configure(m.io, prog.tags || null);
      const r = R.commission(prog, m.build, f, opts || {});
      if (r.pass !== pass || (re && !re.test(fails(r)))) bad.push(`${m.st}, ${name}: ${r.pass ? 'passed' : fails(r)}`); else seen.push(name);
      return r;
    };
    // the makers' programs: the cable step, with the GSV tip
    const rf = test(fi, 'the maker\'s', fi.maker, false, /^At \d+\.\d s \(VB1's cable comes out: the filler stops, red light\): VB1 \(the valve bank with its fill valves\) is not talking: its connection timed out \(16#0203\), so the filler has to stop: the belt \(CONV\) should be off\. Read VB1's connection with a GSV \(Module VB1 FaultCode into a DINT: 0 while it runs\) and break the seal-in while it is not 0\.$/);
    if (rf.lines[0].addr !== tagAddr(fi.io, 'CONV') || rf.lines[0].want !== false) bad.push('the maker\'s filler program points at ' + rf.lines[0].addr);
    test(pa, 'the maker\'s', pa.maker, false, /^At \d+\.\d s \(RIO1's cable comes out: the palletizer stops, red light\): RIO1 \(the ArmorBlock with its eyes and the jam switch\) is not talking/);
    // the answers pass, with the cable step on the timeline
    fiAns = fi.wos[0].answer; paAns = pa.wos[0].answer;
    const ok = test(fi, 'the answer', fiAns, true, null, { trace: true });
    test(pa, 'the answer', paAns, true);
    if (!/^Start, stop and the safety circuit: START, the handshake, STOP, an E-stop and VB1's cable pulled all behave$/.test(ok.lines[0].text)) bad.push('the pass line: ' + ok.lines[0].text);
    // the timeline replays the lost connection as it was recorded
    const run = ok.trace && ok.trace.runs[0], wd = tagAddr(fiAns.tags, 'VB1_FAULT'), nk = tagAddr(fiAns.tags, 'NET_OK');
    if (!run || !run.mods || !run.mods.VB1 || !wd || !nk) bad.push('the timeline: ' + JSON.stringify({ mods: run && Object.keys(run.mods || {}), wd, nk }));
    else {
      const sw = run.sigs.find(s => s.id === wd), sk = run.sigs.find(s => s.id === nk);
      let i0 = -1; for (let i = 0; i < run.n && i0 < 0; i++) if (sw.v[i]) i0 = i;
      const diff = [i0 - 1, i0, i0 + 60, i0 + 150, run.n - 1].filter(i => { const p = P.trace.plcAt(run, i); return p.N[+wd.split(':')[1]] !== sw.v[i] || !!p.B[+nk.split('/')[1]] !== !!sk.v[i]; });
      if (i0 < 0 || sw.v[i0] !== 515 || sk.v[i0] || sw.v[i0 + 150] !== 516 || diff.length) bad.push(`the replay: first lost at scan ${i0} (${sw && sw.v[i0]}), differs at ${diff}`);
    }
    // the usual mistakes
    const rIdx = (p, addr) => p.rungs.findIndex(r => r.out && r.out.op === 'OTE' && r.out.addr === addr);
    const run1 = tagAddr(fi.io, 'RUN') || 'B3:0/0', conv = tagAddr(fi.io, 'CONV'), red = tagAddr(fi.io, 'LT_RED'), green = tagAddr(fi.io, 'LT_GREEN');
    {
      // NET_OK on the belt and the green light, not in the seal-in: VB1 back, it runs again on its own
      const p = clone(fiAns), s = p.rungs[rIdx(p, run1)];
      s.rows[0] = s.rows[0].map(c => (c && c.op === 'XIC' && c.addr === nk ? null : c));
      for (const a of [conv, green]) { const b = p.rungs[rIdx(p, a)]; b.rows[0][b.rows[0].findIndex(c => !c)] = { op: 'XIC', addr: nk }; }
      test(fi, 'NET_OK on the belt only', p, false, /VB1 is connected again: still stopped until START\): VB1 came back \(Running again\) and the filler started on its own\. Losing VB1 must drop RUN \(in the seal-in\)/);
    }
    {
      // the red light as the maker had it
      const p = clone(fiAns); p.rungs[rIdx(p, red)] = clone(fi.maker.rungs[rIdx(fi.maker, red)]);
      test(fi, 'no red light for it', p, false, /\(VB1's cable comes out: the filler stops, red light\): The red light should be ON while VB1 is lost/);
    }
    {
      // GSV on a module the filler doesn't have: a minor fault, the word stays 0, nothing stops it
      const p = clone(fiAns); p.rungs.find(r => r.out.op === 'GSV').out.inst = 'RIO1';
      test(fi, 'the wrong module', p, false, /VB1's cable comes out.*is not talking/);
    }
    {
      // EntryStatus = Running instead of FaultCode = 0: passes (Rockwell's other way)
      const p = clone(fiAns); p.rungs.find(r => r.out.op === 'GSV').out.attr = 'EntryStatus';
      p.rungs.find(r => r.out.addr === nk).rows[0].forEach(c => { if (c && c.op === 'EQU') c.k = 16384; });
      test(fi, 'EntryStatus = Running', p, true);
    }
    check(G, `your filler on VB1 and palletizer on RIO1: the cable comes out (${seen.length} programs)`, !bad.length, bad.length ? bad.join('; ') : 'the work orders name the modules, the makers\' programs fail the pulled cable with the GSV tip and point at CONV, the answers pass (the timeline replays VB1_FAULT 515 then 516 and NET_OK off as recorded), NET_OK on the belt only, no red light and the wrong module fail, EntryStatus = Running passes');
  }

  // ---------- In service: the key and what takes a program out ----------
  {
    const bad = [];
    const g = job(); netOn(g);
    const kf = R.progKey(g, 'filler'), kp = R.progKey(g, 'palletizer'), kc = R.progKey(g, 'capper');
    if (!/\|net:VB1$/.test(kf) || !/\|net:RIO1$/.test(kp) || /\|net:/.test(kc)) bad.push(`keys ${[kf, kp, kc].map(k => String(k).split('|').slice(-1)).join(' ')}`);
    R.install(g, 'filler', fiAns); R.install(g, 'capper', ca.maker);
    const M1 = F.machines(g), f1 = M1.find(m => m.st === 'filler');
    if (!f1.ownProg || JSON.stringify(f1.good) !== JSON.stringify(fiAns) || JSON.stringify(f1.wos[0].answer) !== JSON.stringify(fiAns)) bad.push('the filler with yours in service');
    // the network comes out: the filler's program goes out (net), the capper's stays
    N.uninstall(g);
    const o1 = R.prune(g);
    if (o1.join() !== 'filler' || o1.why.filler !== 'net' || !g.progsOld.filler || !R.inService(g, 'capper')) bad.push('network out: ' + JSON.stringify([o1, o1.why]));
    // a rebuild: the capper's goes out (build)
    g.installed.capper = MK.makerBuild('capper', 'c2'); const o2 = R.prune(g);
    if (o2.join() !== 'capper' || o2.why.capper !== 'build') bad.push('rebuild: ' + JSON.stringify([o2, o2.why]));
    // UCP-1's program with another I/O list (plan); the save keeps UCP-1's entries
    g.progs = { utilities: { prog: { version: 1, rungs: [rung([[]], { op: 'OTE', addr: 'O:0/0' })] }, key: 'ucp|old', at: 5 } };
    const o3 = R.prune(g);
    if (o3.join() !== 'utilities' || o3.why.utilities !== 'plan' || !g.progsOld.utilities) bad.push('UCP-1: ' + JSON.stringify([o3, o3.why]));
    const sv = { progs: { utilities: { prog: { rungs: [] }, key: 'ucp|x', at: '3' }, junk: { prog: { rungs: [] }, key: 'k' } }, progsOld: { utilities: { prog: { rungs: [] }, at: 1 } } };
    R.normSave(sv);
    if (!sv.progs || Object.keys(sv.progs).join() !== 'utilities' || sv.progs.utilities.at !== 3 || !sv.progsOld || !sv.progsOld.utilities) bad.push('normSave ' + JSON.stringify(sv));
    check(G, 'in service with your network', !bad.length, bad.length ? bad.join('; ') : 'the key ends |net:VB1 or |net:RIO1 (none on the capper); the network coming out takes the filler\'s program out (net), a rebuild the capper\'s (build), another I/O list UCP-1\'s (plan); the save keeps UCP-1\'s');
  }

  // ---------- "Major fault on controller" unchecked: the network test's cable pulls ----------
  {
    const bad = [];
    const g = job(); netOn(g);
    const mf = (t, id, v) => { const d = N.draft(g); d.m[t].dev[id].mf = v; N.setDraft(g, d); };
    mf('filler', 'VB1', false); mf('palletizer', 'RIO1', false);
    const texts = r => { const out = []; const walk = o => { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === 'object') { if (typeof o.text === 'string' && /(VB1|RIO1) to its switch/.test(o.text)) out.push(o.text); for (const k in o) walk(o[k]); } }; walk(r); return [...new Set(out)].join(' / '); };
    const r0 = N.commission(g, N.draft(g)), t0 = texts(r0);
    if (r0.pass || !/VB1 to its switch: VB1 timed out \(#0203\)\. The controller ran on without VB1: the filler sat with FILL on.*With the maker's program as it is, only "Major fault on controller if the connection fails" stops it/.test(t0)
      || !/RIO1 to its switch: .*its eyes froze as they were and it ran on blind, stacking \d+ cases.*With the maker's program as it is/.test(t0)) bad.push('the makers\' programs: ' + t0);
    R.install(g, 'filler', fi.maker); R.install(g, 'palletizer', pa.maker);
    const r1 = N.commission(g, N.draft(g)), t1 = texts(r1);
    if (r1.pass || !/Your own program doesn't stop it either: read VB1 with a GSV in it \(its work order, Your own program\)/.test(t1)) bad.push('yours without a GSV: ' + t1);
    R.install(g, 'filler', fiAns); R.install(g, 'palletizer', paAns);
    const r2 = N.commission(g, N.draft(g)), t2 = texts(r2);
    if (!r2.pass || !/VB1 to its switch: VB1 timed out \(#0203\)\. The controller ran on without VB1, VB1 closed every valve and your program stopped the filler with the red light \(it reads VB1 with a GSV\)/.test(t2)
      || !/RIO1 to its switch: RIO1 timed out \(#0203\)\. The controller ran on without RIO1, and your program stopped the palletizer with the red light before it acted on frozen eyes/.test(t2)) bad.push('yours with a GSV: ' + (r2.pass ? 'passed ' : 'failed ') + t2);
    check(G, '"Major fault on controller" unchecked: the network test\'s pulls', !bad.length, bad.length ? bad.join('; ') : 'fails with the makers\' programs (the filler sat with FILL on, the palletizer stacked blind) and with yours without a GSV; passes with yours reading VB1 and RIO1');
  }

  // ---------- In the hall, with the box unchecked ----------
  {
    const bad = [], SCAN = 10;
    const g = job(); netOn(g); R.install(g, 'filler', fiAns);
    const M = F.machines(g);
    for (const m of M) { m.plc = new P.PLC(); m.plc.load(m.good); m.loto = { power: true }; m.plc.modules = id => N.modStatus(m, id); }
    const fm = M.find(m => m.st === 'filler'), cm = M.find(m => m.st === 'capper');
    fm.net.dev.VB1.mf = false;
    const run = sec => { for (let i = 0; i < sec * 100; i++) for (const m of M) {
      m.plc.setInputs(FL.elecIn(m, m.sim.inputs(), SCAN / 1000)); if (m.sim.analog) m.plc.setAnalog(FL.elecAI(m, P.lx.ai(m.sim)));
      m.plc.scan(SCAN); m.sim.applyOutputs(FL.elecOut(m, m.plc.out(), SCAN / 1000)); if (m.sim.setAO) m.sim.setAO(m.plc.AO); m.sim.step(SCAN / 1000); } };
    const start = ms => { for (const m of ms) m.sim.startHeld = true; run(0.3); for (const m of ms) m.sim.startHeld = false; };
    const O = (m, tag) => !!m.plc.O[+tagAddr(m.io, tag).split('/')[1]], st = () => JSON.stringify(N.modStatus(fm, 'VB1'));
    start(M); run(40);
    const s0 = st(), conv0 = O(fm, 'CONV');
    N.pull(fm, 'VB1'); run(0.5);
    const s1 = st(), a1 = { mode: fm.plc.mode, conv: O(fm, 'CONV'), red: O(fm, 'LT_RED'), green: O(fm, 'LT_GREEN') };
    run(1.2); const s2 = st();
    N.plug(fm, 'VB1'); run(1); const s3 = st(); run(3); const s4 = st(), a4 = { conv: O(fm, 'CONV'), red: O(fm, 'LT_RED') };
    start([fm]); run(1); const a5 = O(fm, 'CONV') || O(fm, 'LT_GREEN');
    if (s0 !== '{"entry":16384,"code":0}' || !conv0) bad.push(`running: ${s0}, the belt ${conv0}`);
    if (s1 !== '{"entry":4096,"code":515}' || a1.mode !== 'RUN' || a1.conv || !a1.red || a1.green) bad.push(`cable out: ${s1} ${JSON.stringify(a1)}`);
    if (s2 !== '{"entry":4096,"code":516}') bad.push('a second later: ' + s2);
    if (s3 !== '{"entry":12288,"code":516}' || s4 !== '{"entry":16384,"code":0}' || a4.conv || a4.red) bad.push(`plugged back: ${s3} then ${s4}, ${JSON.stringify(a4)}`);
    if (!a5) bad.push('START did not run it again');
    if (N.modStatus(fm, 'RIO1') !== null || N.modStatus(cm, 'VB1') !== null) bad.push('a module the machine doesn\'t have');
    check(G, 'in the hall: VB1 out with the major fault unchecked', !bad.length, bad.length ? bad.join('; ') : 'the filler on your program stops with the red light and no controller fault; the module answers 16#1000 / 515, 516 a second later, 16#3000 while it connects again, 16#4000 / 0; stopped until START');
  }

  // ---------- UCP-1's own program ----------
  {
    const bad = [], seen = [], T = 'utilities';
    const inService = (h, M2) => { const c = M2.ctxOf(h), s = M2.suggest(c); M2.setDraft(h, s); M2.saveTest(h, M2.commission(s, c)); return M2.install(h, c); };
    let h = F.norm({ v: 1, name: 'T', product: 'bottles', size: '500', rate: 480 }); h.layout = F.suggest(h); h = F.norm(h);
    inService(h, P.PIPE); inService(h, P.AIR); inService(h, P.SUMP);
    { const s = PN.suggest(h, T), r = PN.commission(h, T, s); PN.setDraft(h, T, s); PN.saveTest(h, T, r); PN.install(h, T); }
    const pl = U.plan(h), good = U.program(pl), um = F.machines(h).find(m => m.kind === 'utility');
    P.configure(U.ioOf(pl), null);
    const w = um && um.wos[0];
    if (!um || um.wos.map(x => x.num).join() !== 'WO-9101,WO-7801,WO-7811' || w.id !== 'own-utilities' || !w.own || JSON.stringify(w.answer) !== JSON.stringify(good) || JSON.stringify(um.maker) !== JSON.stringify(good) || um.ownProg
      || !/^UCP-1 came with the integrator's program\. Write your own, from a blank project: LT-101, TT-101, PT-101 and PT-201 scaled into their tags, P-101 in Auto once the way is open/.test(w.brief) || !/TIC-101 holding the drink at 4\.0 °C/.test(w.brief)
      || w.req[0] !== 'Each transmitter\'s tag reads right: a loop calibrator at 4, 12 and 20 mA on its channel' || !/^TIC-101: the drink at the filler inside 2-6 °C/.test(w.req[w.req.length - 1]) || !/Writing UCP-1's whole program yourself is WO-9101\./.test(um.wos[1].brief)) bad.push('the work orders: ' + JSON.stringify(um ? { wos: um.wos.map(x => x.num), brief: w.brief, req: w.req } : null));
    const test = (name, prog, pass, re, opts) => { const r = U.ownCommission(prog, h, opts || {}); if (r.pass !== pass || (re && !re.test(fails(r)))) bad.push(`${name}: ${r.pass ? 'passed' : fails(r)}`); else seen.push(name); return r; };
    test('a blank project', { version: 1, rungs: [] }, false, /^The program is empty: write the rungs first \(or Add starter rungs for the scaling\)\.$/);
    const st = R.withStarter({ version: 1, rungs: [] }, um);
    if (st.rungs.length !== pl.ai.length || st.rungs.some(r => r.out.op !== 'CPT')) bad.push('the starter rungs: ' + st.rungs.map(r => r.out.op).join());
    const rs = test('the starter rungs', st, false, /The filler started, but P-101 didn't run/);
    if (!rs.lines[0].pass || !/^Loop check: all 4 transmitters read right at 4, 12 and 20 mA$/.test(rs.lines[0].text)) bad.push('the starter rungs\' loop check: ' + rs.lines[0].text);
    const ok = test('the integrator\'s, through your UCP-1 panel', good, true, null, { trace: true, panel: um.panel });
    if (!ok.trace || ok.trace.runs.map(x => x.name).join(' | ') !== 'Loop check: each transmitter at 4, 12 and 20 mA | UCP-1 on the bench | TIC-101: the drink\'s temperature') bad.push('the timeline: ' + (ok.trace ? ok.trace.runs.map(x => x.name).join(' | ') : 'none'));
    // the loop check's mistakes
    const cpt = (p, ch) => p.rungs.find(r => r.out.op === 'CPT' && r.out.addr === 'I:1.' + ch);
    { const p = clone(good); p.rungs = p.rungs.filter(r => r !== cpt(p, 1)); test('no CPT for TT101', p, false, /^TT-101: TT101 read 0\.00 °C at 12 mA, not 25\.00 °C\. Nothing writes TT101: scale TT101_RAW into it with a CPT, 0-50 °C over 4-20 mA \(Add starter rungs writes these\)\.$/); }
    { const p = clone(good); cpt(p, 0).out.expr = 'IR:0'; test('LT101 = the raw mA', p, false, /^LT-101: LT101 read 4\.00 % at 4 mA, not 0\.00 %\. LT101 holds the raw milliamps: scale them, \(LT101_RAW - 4\.0\) \* \(100\.0 - 0\.0\) \/ 16\.0 \+ 0\.0\.$/); }
    { const p = clone(good); cpt(p, 2).out.expr = cpt(p, 2).out.expr.replace('(10.0 - 0.0)', '(16.0 - 0.0)'); test('PT101 on the wrong span', p, false, /^PT-101: PT101 read 8\.00 bar at 12 mA, not 5\.00 bar\. Its drawing says 0-10 bar over 4-20 mA: check the numbers in the CPT that writes PT101\.$/); }
    // a dry-run trip that never latches: "nothing tripped it", marked where the bench looked
    {
      const p = clone(good), dry = pl.pumps.find(x => x.dryT);
      p.rungs = p.rungs.filter(r => !(r.out.op === 'OTL' && r.out.addr === dry.dryT.bit));
      test('no dry-run trip', p, false, /P-101 ran dry with no pressure at PT-101, and nothing tripped it/);
      const b = U.benchRun(h, null, { program: p, trace: true }), k = b.lines.findIndex(l => !l.pass), at = U.test(pl).runs[0].at;
      if (!b.trace || !b.trace.fail || b.trace.fail.how !== 'step' || b.trace.fail.i !== Math.round(at[k] * 100) || b.trace.name !== 'The integrator\'s bench run') bad.push('the dry-run mark: ' + JSON.stringify(b.trace && b.trace.fail) + ' at ' + at[k]);
    }
    test('the start-up engineer\'s loop', U.ticStarter(pl, good), false, /TV-101 stayed shut with the drink warmer than the setpoint: the loop pushes the wrong way/);
    // in service: UCP-1 runs yours
    R.install(h, T, good);
    const um2 = F.machines(h).find(m => m.kind === 'utility'), row = U.row(h);
    if (!um2.ownProg || JSON.stringify(um2.good) !== JSON.stringify(good) || U.startProg(um2, { done: {} }) !== um2.good || !/^In service: UCP-1 runs the pump and valves on your own program$/.test(row[1])) bad.push('in service: ' + JSON.stringify({ own: um2.ownProg, row }));
    check(G, `UCP-1's own program, WO-9101 (${seen.length} programs)`, !bad.length, bad.length ? bad.join('; ') : 'first in UCP-1\'s terminal; blank fails as empty; the starter CPTs pass the loop check, not the bench; the integrator\'s passes the loop check, the bench and TIC-101 through your panel (3 timeline runs); no CPT, the raw mA and the wrong span fail the loop check; no dry-run trip fails, marked where the bench looked; the start-up engineer\'s loop fails; in service UCP-1 runs yours');
  }
};
