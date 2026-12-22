// Checks on your factory's 480 V side (step 6 Part 4c, plc-factory/js/pwr.js), without the 3D game:
//  - the catalog: the NEC motor table, fuse, breaker, 140MT, contactor, overload and drive sizes, the feeder breakers and
//    cables (ampacity and resistance rising, '14' AWG first), and the NEC limits each protection type has
//  - what needs power: with the line laid out and the product piping, the air and the sump in service, seven machine
//    panels, P-101's starter and the packaged C-1, D-1 and CP-301 (eleven feeders), nine motors; some turn backwards with
//    their leads in order (the bump is the only way to know); moving a machine changes what was tested
//  - a saved system is cleaned up the same way every time; the save round trip keeps the draft, the system in service,
//    what it was tested on and its last test
//  - "Size it for me" passes every check and fails the test only on the motors that run backwards; with two leads
//    swapped on those it passes; the machine makers' branch circuits pass their checks
//  - 33 beginner mistakes (fuses that blow on the start or while running, sizes over the NEC limits, the wrong coil,
//    overload ranges and dials, drive parameters, a breaker in front of a drive, feeders over the MOP or the 430.62
//    limit, a cable under the MCA, a long run's voltage drop, a fault current over a package's SCCR, a shared space)
//    fail for the right reason
//  - on the line: your system in service (with a drive, a 140MT and a D-curve breaker on some machines) runs the line
//    exactly like the contractor's temporary feeds; the machines' power circuits, the 24 V side and the prints' data are
//    yours; MSB-1 lists your feeders; the power meter sees the load; the HUD rows
'use strict';

module.exports = function pwrChecks(P, check) {
  const G = 'power480', F = P.FACTORY, W = P.PWR, BT = P.BOTTLE, FL = P.faults;
  if (!W) { check(G, 'pwr.js loaded', false, 'P.PWR is missing'); return; }
  const clone = o => JSON.parse(JSON.stringify(o)), eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const job = size => F.norm({ v: 1, name: 'T', product: 'bottles', size: size || '1000', rate: 480 });

  // ---------- The catalog ----------
  const cat = [];
  const rising = (a, name) => { for (let i = 1; i < a.length; i++) if (!(a[i] > a[i - 1])) { cat.push(name + ' not rising at ' + a[i]); return; } };
  rising(W.NEC.map(r => r[0]), 'NEC kW'); rising(W.NEC.map(r => r[2]), 'NEC FLC');
  rising(W.FUSE_SIZES, 'fuse sizes'); rising(W.MCB_SIZES, 'breaker sizes'); rising(W.BRK, 'feeder breakers');
  rising(W.AWG_IDS.map(w => W.AWG[w].amp), 'cable ampacity'); rising(W.AWG_IDS.map(w => -W.AWG[w].r), 'cable resistance');
  rising(W.VFD_IDS.map(k => W.VFDS[k].out), 'drive amps'); rising(Object.keys(W.KS).map(k => W.KS[k].a), 'contactor amps');
  if (W.AWG_IDS[0] !== '14' || W.AWG_IDS[W.AWG_IDS.length - 1] !== '1') cat.push('cable order ' + W.AWG_IDS.join());
  if (W.PROT.tdf.max !== 1.75 || W.PROT.fast.max !== 3 || W.PROT.mcbC.max !== 2.5 || W.PROT.mcbD.max !== 2.5) cat.push('NEC 430.52 limits ' + W.PROT_IDS.map(k => W.PROT[k].max).join());
  if (W.BRK[0] !== 15 || W.SPACES !== 18) cat.push('smallest breaker ' + W.BRK[0] + ', spaces ' + W.SPACES);
  if (W.necRow(1.5)[2] !== 3.4 || W.necRow(7.5)[2] !== 14 || W.necRow(4)[2] !== 7.6) cat.push('NEC rows ' + [1.5, 7.5, 4].map(k => W.necRow(k)[2]).join());
  if (W.protMax('tdf', 3.4) !== 6 || W.protMax('fast', 0.8) !== 2.5 || W.protMax('mcbD', 3.4) !== 10) cat.push('protMax ' + [W.protMax('tdf', 3.4), W.protMax('fast', 0.8), W.protMax('mcbD', 3.4)].join());
  check(G, 'catalog', !cat.length, cat.length ? cat.join('; ') : `${W.NEC.length} NEC rows, ${W.FUSE_SIZES.length} fuse sizes, ${Object.keys(W.MPCB).length} 140MT ranges, ${W.VFD_IDS.length} drives, breakers ${W.BRK[0]}-${W.BRK[W.BRK.length - 1]} A, cables 14-1 AWG; limits 175/300/250%`);

  // ---------- What needs power ----------
  const f = job('1000'); f.layout = F.suggest(f); f.plan = f.layout;
  const PI = P.PIPE, A = P.AIR, S = P.SUMP;
  let c = PI.ctxOf(f), s = PI.suggest(c); PI.setDraft(f, s); PI.saveTest(f, PI.commission(s, c)); PI.install(f, c);
  c = A.ctxOf(f); s = A.suggest(c); A.setDraft(f, s); A.saveTest(f, A.commission(s, c)); A.install(f, c);
  c = S.ctxOf(f); s = S.suggest(c); S.setDraft(f, s); S.saveTest(f, S.commission(s, c)); S.install(f, c);
  const ctx = W.ctxOf(f), bare = job('1000'); bare.layout = F.suggest(bare);
  const ctx0 = W.ctxOf(bare), back = ctx ? ctx.motors.filter(m => m.sense < 0).map(m => m.id) : [];
  const moved = clone(f); moved.layout.m[2].x += 1; const ctxM = W.ctxOf(moved);
  const ids = ctx ? ctx.users.map(u => u.id).join() : '';
  const needOK = ctx && ctx.users.length === 11 && ctx.motors.length === 9 && /pump:P-101/.test(ids) && /pkg:C-1/.test(ids) && /pkg:D-1/.test(ids) && /pkg:CP-301/.test(ids)
    && ctx.users.every(u => u.len > 9 && u.len < 120) && back.length >= 2 && back.length <= 6 && ctx0 && ctx0.users.length === 7 && ctx0.motors.length === 8
    && ctxM && ctxM.key !== ctx.key && W.ctxOf(job('1000')) === null && ctx.users.filter(u => u.plate).every(u => u.plate.mca > 0 && u.plate.mop >= 15 && u.plate.mop >= u.plate.mca);
  check(G, 'what needs power', needOK, ctx ? `${ctx.users.length} feeders (${ctx.users.map(u => u.short + ' ' + u.len + ' m').join(', ')}), ${ctx.motors.length} motors, backwards with leads in order: ${back.join(', ')}; the bare line: ${ctx0 && ctx0.users.length} feeders` : 'no ctx');

  // ---------- The save ----------
  const junk = { v: 9, br: { 'filler:M1': { prot: 'tdf', a: 1.3, st: 'dol', k: 'C99', coil: 'ac230', ol: 'E1B', dial: '0.8', leads: '4321' }, 'x y': { prot: 'tdf' },
    'capper:M1': { prot: 'mpcb', r: 'C10', a: 2, dial: 0.8, st: 'dol', k: 'C09', coil: 'dc24', ol: 'E1B', leads: '132' },
    'rinser:M1': { prot: 'fast', a: 2, st: 'vfd', vfd: 'D1P4', p: { 33: '0.8', 46: 2.4, 99: 5 } } },
    fd: { 'mach:filler': { sp: 19, a: 17, awg: '0' }, 'pkg:C-1': { sp: '3', a: 30, awg: '10' } }, junk: 1 };
  const nj = W.normSys(junk), fb = nj.br['filler:M1'], cb = nj.br['capper:M1'], rb = nj.br['rinser:M1'];
  const svOK = fb && fb.a === null && fb.k === null && fb.coil === null && fb.dial === 0.8 && fb.leads === '123' && !nj.br['x y'] && cb.r === 'C10' && cb.a === undefined && cb.ol === undefined
    && rb.p && rb.p[33] === 0.8 && rb.p[46] === 2 && rb.p[31] === 460 && rb.p[99] === undefined && eq(nj.fd['mach:filler'], { sp: null, a: null, awg: null }) && eq(nj.fd['pkg:C-1'], { sp: 3, a: 30, awg: '10' })
    && eq(W.normSys(nj), nj) && !('junk' in nj);
  const fs = clone(f), sug = W.suggest(fs);
  fs.power = { draft: sug, installed: sug, at: 'x', test: { pass: true, at: 5, key: 'k' }, junk: 1 };
  const rt = F.norm(clone(fs));
  const rtOK = rt.power && eq(rt.power.draft, sug) && eq(rt.power.installed, sug) && rt.power.at === 'x' && rt.power.test.key === 'k' && !('junk' in rt.power) && !('power' in F.norm(Object.assign(clone(fs), { power: 'nope' })));
  check(G, 'the save', svOK && rtOK, `junk cleaned (${JSON.stringify(fb)}); round trip ${rtOK ? 'keeps' : 'LOSES'} the draft, the system in service, where and its test`);

  // ---------- Size it for me, the makers' drawings ----------
  const ck = W.checks(f, sug), r1 = W.commission(f, sug);
  const fixed = clone(sug); for (const id of back) fixed.br[id].leads = '213';
  const r2 = W.commission(f, fixed);
  const backSeen = ctx.motors.filter(m => r1.motors[m.id].bump.dir < 0).map(m => m.id);
  const mk = W.makers(f, W.empty()), mkC = W.checks(f, mk), mkBad = Object.keys(mkC.motors).filter(id => mkC.motors[id].some(x => !x.ok));
  const sizeOK = ck.ok && !r1.pass && r1.lines[0].pass && !r1.lines[1].pass && eq(backSeen, back) && r1.lines[2].pass && r1.lines[3].pass && r2.pass
    && mkBad.length === 1 && mkBad[0] === 'pump:P-101' && Object.keys(mkC.feeders).every(id => mkC.feeders[id].some(x => !x.ok));
  check(G, 'size it, the makers', sizeOK, `sized for me: checks ${ck.ok ? 'pass' : 'FAIL'}, test "${r1.lines[1].text}"; two leads swapped on those: ${r2.pass ? 'passes' : 'FAILS ' + r2.lines.filter(l => !l.pass).map(l => l.text).join(' / ')}; the makers' drawings leave ${mkBad.join(', ')} and the feeders to do`);

  // ---------- Beginner mistakes ----------
  const bad = [];
  const motor = id => W.motorOf(ctx, id);
  const why = (sys, cx) => {
    const C = W.checks(f, sys, cx || ctx), r = W.commission(f, sys);
    return [].concat(...Object.values(C.motors), ...Object.values(C.feeders)).filter(x => !x.ok).map(x => 'CHECK ' + x.text)
      .concat(...Object.values(r.motors).map(m => m.lines.filter(l => !l.pass).map(l => 'TEST ' + l.text)), ...Object.values(r.feeders).map(fl => fl.filter(l => !l.pass).map(l => 'TEST ' + l.text)));
  };
  const tryIt = (name, re, fn, cx) => { const sys = clone(fixed); fn(sys); const w = why(sys, cx); const ok = w.length > 0 && w.every(t => re.test(t)); if (!ok) bad.push(`${name}: ${w.join(' | ') || 'passed'}`); return w[0] || ''; };
  const F1 = 'filler:M1', PU = 'pump:P-101', M2 = 'palletizer:M2';
  const vfd = sys => { sys.br[F1] = W.sizeBranch(motor(F1), { vfd: true }); sys.br[F1].leads = fixed.br[F1].leads; return sys.br[F1]; };
  const said = [];
  said.push(tryIt('fast 1 A', /fast-acting fuses blew as it started/, s => { Object.assign(s.br[F1], { prot: 'fast', a: 1 }); }));
  tryIt('fast 3.2 A', /over the NEC 430\.52 limit of 2\.5 A/, s => { Object.assign(s.br[F1], { prot: 'fast', a: 3.2 }); });
  said.push(tryIt('time-delay 0.5 A', /blew after \d+ s of running/, s => { s.br[F1].a = 0.5; }));
  tryIt('time-delay 2 A', /over the NEC 430\.52 limit of 1\.6 A/, s => { s.br[F1].a = 2; });
  said.push(tryIt('fast 6 A on the pump', /P-101: the fast-acting fuses blew as it started/, s => { Object.assign(s.br[PU], { prot: 'fast', a: 6 }); }));
  tryIt('C curve 1.6 A on M2', /tripped at once on the starting peak/, s => { Object.assign(s.br[M2], { prot: 'mcbC', a: 1.6 }); });
  tryIt('D curve 13 A on the pump', /over the NEC 430\.52 limit/, s => { Object.assign(s.br[PU], { prot: 'mcbD', a: 13 }); });
  tryIt('140MT wrong range', /covers 1-1\.6 A, and the motor's FLA is 0\.8 A/, s => { s.br[F1] = { prot: 'mpcb', r: 'C16', dial: 1.0, st: 'dol', k: 'C09', coil: 'dc24', leads: fixed.br[F1].leads }; });
  tryIt('140MT no range', /choose the 140MT's range/, s => { s.br[F1] = { prot: 'mpcb', dial: 0.8, st: 'dol', k: 'C09', coil: 'dc24', leads: fixed.br[F1].leads }; });
  said.push(tryIt('dial low', /under the nameplate FLA 0\.8 A/, s => { s.br[F1].dial = 0.6; }));
  tryIt('dial high, SF 1.0', /over 115% of the nameplate 1\.5 A/, s => { s.br[M2].dial = 1.8; });
  tryIt('dial off its range', /only goes from 0\.2 to 1 A/, s => { s.br[F1].dial = 1.1; });
  tryIt('overload range', /193-E1C covers 1-5 A/, s => { Object.assign(s.br[F1], { ol: 'E1C', dial: 1 }); });
  said.push(tryIt('AC coil on the PLC', /chatters and won't pull in/, s => { s.br[F1].coil = 'ac120'; }));
  said.push(tryIt('DC coil on the pump', /coil burnt out/, s => { s.br[PU].coil = 'dc24'; }));
  tryIt('no contactor', /choose a contactor/, s => { delete s.br[F1].k; });
  tryIt('no starter', /choose a starter|has no starter yet/, s => { delete s.br[F1].st; });
  said.push(tryIt('a new drive as it comes', /P033 Motor OL Current 1\.4 A|P046 Start Source 1 is 1/, s => { const b = vfd(s); b.vfd = 'D1P4'; b.p = W.vfdDefault('D1P4'); }));
  tryIt('drive speed on its pot', /Speed Reference1 is 1 \(Drive Pot\)/, s => { vfd(s).p[47] = 1; });
  tryIt('drive at 50 Hz', /running at 50 Hz/, s => { vfd(s).p.kf = 50; });
  said.push(tryIt('drive accel 0.2 s', /F012 HW OverCurrent/, s => { vfd(s).p[41] = 0.2; }));
  tryIt('drive decel 8 s', /8 s to stop/, s => { vfd(s).p[42] = 8; });
  tryIt('drive accel 10 s', /10 s to reach speed/, s => { vfd(s).p[41] = 10; });
  tryIt('drive OL current low', /P033 Motor OL Current 0\.5 A|F007 Motor Overload/, s => { vfd(s).p[33] = 0.5; });
  tryIt('drive too small', /gives 1\.4 A, less than the motor's 1\.5 A/, s => { const b = W.sizeBranch(motor(M2), { vfd: true }); b.vfd = 'D1P4'; b.leads = fixed.br[M2].leads; s.br[M2] = b; });
  tryIt('breaker ahead of a drive', /lists class CC or J fuses for its input, not a breaker/, s => { const b = vfd(s); b.prot = 'mcbD'; b.a = 3; });
  tryIt('drive fuses too big', /input fuses 10 A for the D1P4 drive/, s => { vfd(s).a = 10; });
  said.push(tryIt('feeder over the MOP', /C-1: 40 A is over the nameplate's MOP of 30 A/, s => { s.fd['pkg:C-1'].a = 40; }));
  tryIt('machine feeder 20 A', /20 A is over the panel's maximum of 15 A/, s => { s.fd['mach:filler'].a = 20; });
  tryIt('shared space', /already feeds/, s => { s.fd['pkg:C-1'].sp = s.fd['mach:filler'].sp; });
  // a bigger compressor (its nameplate MCA 27.1 A) on 14 AWG; the same 500 m away; a package right at the switchboard
  const big = clone(ctx); const bc = big.users.find(u => u.id === 'pkg:C-1'); bc.plate = Object.assign({}, bc.plate, { mca: 27.1, mop: 45, fla: 21.8, flc: 21 });
  said.push(tryIt('cable under the MCA', /carries only 20 A, under the 27\.1 A it needs|voltage drop at full load over 45 m: over 3%/, s => { s.fd['pkg:C-1'].awg = '14'; s.fd['pkg:C-1'].a = 30; }, big));
  const far = clone(ctx); far.users.find(u => u.id === 'pkg:C-1').len = 500;
  tryIt('a long run', /voltage drop at full load over 500 m: over 3%/, s => { s.fd['pkg:C-1'].awg = '10'; }, far);
  const near = clone(ctx); near.users.find(u => u.id === 'pkg:C-1').len = 2;
  tryIt('right by the switchboard', /over its 5 kA SCCR/, s => { s.fd['pkg:C-1'].awg = '10'; }, near);
  check(G, 'beginner mistakes', !bad.length, bad.length ? bad.join(' || ') : `33 mistakes fail for the right reason, e.g. ${said.filter(Boolean).slice(0, 4).map(t => '"' + t.replace(/^(CHECK|TEST) /, '') + '"').join(', ')}`);

  // ---------- On the line ----------
  const runLine = (fx, secs) => {
    P.seed(11);
    const M = F.machines(fx);
    for (const m of M) { m.plc = new P.PLC(); m.plc.load(m.good); m.loto = { power: true }; }
    for (let i = 0; i < secs * 100; i++) {
      const t = i / 100;
      for (const x of M) { x.sim.startHeld = t > 0.5 && t < 0.8; x.sim.resetHeld = false; }
      for (const x of M) { x.plc.setInputs(FL.elecIn(x, x.sim.inputs(), 0.01)); x.plc.setAnalog(FL.elecAI(x, P.lx.ai(x.sim))); x.plc.scan(10); x.sim.applyOutputs(FL.elecOut(x, x.plc.out())); x.sim.setAO(x.plc.AO); x.sim.step(0.01); }
      for (const x of M) x.sim.events.length = 0;
    }
    return { M, stats: JSON.stringify(M[0].line.stats) };
  };
  // the line on the contractor's temporary feeds
  const a1 = runLine(F.norm(clone(f)), 240);
  // your system in service: the filler on a drive, the capper on a 140MT, the labeler on a D-curve breaker
  const mine = clone(fixed);
  mine.br[F1] = Object.assign(W.sizeBranch(motor(F1), { vfd: true }), { leads: fixed.br[F1].leads });
  mine.br['capper:M1'] = { prot: 'mpcb', r: 'C10', dial: 0.8, st: 'dol', k: 'C09', coil: 'dc24', leads: fixed.br['capper:M1'].leads };
  mine.br['blabeler:M1'] = Object.assign({}, fixed.br['blabeler:M1'], { prot: 'mcbD', a: 2 });
  const fy = clone(f), e1 = W.install(fy);
  W.setDraft(fy, mine); const e2 = W.install(fy);
  const rm = W.commission(fy, W.draft(fy)); W.saveTest(fy, rm); const e3 = W.install(fy);
  const fyN = F.norm(clone(fy)), a2 = runLine(fyN, 240);
  const byT = t => a2.M.find(m => m.st === t);
  const fm = byT('filler'), cm = byT('capper'), lm = byT('blabeler'), pm = byT('palletizer');
  const fb2 = P.power.net(fm).B[0], cb2 = P.power.net(cm).B[0], lb2 = P.power.net(lm).B[0], pb2 = P.power.net(pm).B;
  const fo = P.wiring.devices(fm).O.find(o => o.addr === 'O:0/0'), co = P.wiring.devices(cm).O.find(o => o.addr === 'O:0/0');
  const tripped = a2.M.some(m => m.pwr && Object.values(m.pwr.br || {}).some(b => b.trip)), blown = a2.M.some(m => m.pwr && Object.keys(m.pwr.cx || {}).length);
  const feeds = F.feeders(fyN).filter(x => !x.spare), row = F.readout(fyN).find(r => r[0] === '480 V power'), msb = F.readout(fyN).find(r => r[0] === 'Main switchboard');
  const load = W.liveLoad(a2.M, fyN, null);
  // P-101 running adds its running current (85% of its FLA) to PM-1's reading
  const loadP = W.liveLoad(a2.M, fyN, { product: { read: id => (id === 'P-101' ? { run: true } : null) } }), pumpA = loadP ? (loadP.amps[0] - load.amps[0]) / 1.012 : 0;
  const lineOK = /Test it first/.test(e1 || '') && /Test it first/.test(e2 || '') && rm.pass && e3 === null && a1.stats === a2.stats && JSON.parse(a2.stats).made > 100
    && a2.M.every(m => m.mcc) && !a1.M.some(m => m.mcc)
    && fb2.kind === 'drive' && fb2.drive === 'D1P4' && !fb2.k && fo.kind === 'drv' && fo.dev === 'VFD1' && co.kind === 'k'
    && cb2.prot === 'mpcb' && cb2.cb === 'MP1' && cb2.ol === 'MP1' && cb2.dial === 0.8 && lb2.cb === 'CB1' && lb2.fuseA === 2 && pb2[1].fla === 1.5 && pb2[0].fuseA === fixed.br['palletizer:M1'].a
    && !tripped && !blown && feeds.length === 11 && feeds.every(x => x.amps >= 15 && x.awg && x.len) && row && /^Yours: 11 feeders/.test(row[1]) && /11 of your feeders/.test(msb[1])
    && load && load.amps[0] > 3 && load.amps[0] < 20 && load.kw > 1 && Math.abs(pumpA - 0.85 * W.motorOf(W.ctxOf(fyN), 'pump:P-101').fla) < 0.01;
  const mv = clone(fyN); mv.layout.m[2].x += 1; const mvN = F.norm(mv), rowMv = F.readout(mvN).find(r => r[0] === '480 V power');
  const outOK = !W.inService(mvN) && /out of service/.test(rowMv[1]) && F.machines(mvN).every(m => !m.mcc);
  const rows = [F.readout(F.norm(clone(f))).find(r => r[0] === '480 V power')[1]];
  const fp = clone(f); W.setDraft(fp, sug); rows.push(F.readout(F.norm(fp)).find(r => r[0] === '480 V power')[1]);
  const rowsOK = rows[0] === 'Temporary feeds from the contractor' && rows[1] === 'Temporary feeds (yours is planned)';
  check(G, 'your 480 V side on the line', lineOK && outOK && rowsOK,
    `untested: "${e2}"; in service, the line made ${JSON.parse(a2.stats).made} bottles, the same as on the temporary feeds; the filler's O:0/0 runs ${fo.dev} (terminal ${fo.dterm}), the capper on ${cb2.cb} at ${cb2.dial} A, the labeler on ${lb2.cb} ${lb2.fuseA} A; MSB-1: ${feeds.length} feeders, ${load ? load.amps[0].toFixed(1) : '?'} A, ${load ? load.kw.toFixed(1) : '?'} kW, +${pumpA.toFixed(2)} A with P-101 running; HUD "${row && row[1]}"; a moved machine: "${rowMv[1]}"; ${rows.join(' / ')}`);
};
