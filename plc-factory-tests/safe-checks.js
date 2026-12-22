// Checks on your factory's safety circuits (step 6 Part 4d, plc-factory/js/safe.js and safety.js), without the 3D game:
//  - the catalog: two safety relays, two E-stops, three guard switches (two coded interlocks and a limit switch), two kinds
//    of contactor, the wiring rows; the machine makers' risk assessments (the E-stop PLr d on all seven machines, the guard
//    door PLr d on the capper, the case packer and the palletizer, bolted covers on the others)
//  - the machine makers' circuits pass the checks (PL e) and the bench validation on all seven; an empty circuit lists
//    what is missing and cannot be tested; the parts lists
//  - 21 beginner mistakes fail for the right reason (on the checks, on the bench or both); a SensaGuard passes
//  - a saved circuit is cleaned up the same way every time; the save round trip; only a passed test goes in service, and
//    an edit after the test needs a new one
//  - on the line: the guard doors, the makers' circuits (GSR DI on the guarded machines, GSR SI on the others); opening the
//    capper's door stops it and it runs again after RESET and START; all seven yours in service make exactly what the
//    makers' circuits make; a SensaGuard in service (its OSSDs on the meter, the door, a cheated sensor); the HUD rows
'use strict';

module.exports = function safeChecks(P, check) {
  const G = 'safety4d', F = P.FACTORY, S = P.SAFE, SF = P.safety, BT = P.BOTTLE, FL = P.faults;
  if (!S) { check(G, 'safe.js loaded', false, 'P.SAFE is missing'); return; }
  const clone = o => JSON.parse(JSON.stringify(o)), T = BT.TYPES;
  const job = () => { const f = F.norm({ v: 1, name: 'T', product: 'bottles', size: '1000', rate: 380 }); f.layout = F.suggest(f); return F.norm(f); };
  const f = job();

  // ---------- The catalog ----------
  const cat = [];
  if (Object.keys(S.RELAYS).join() !== 'si,di' || S.RELAYS.si.inputs !== 1 || S.RELAYS.di.inputs !== 2) cat.push('relays ' + Object.keys(S.RELAYS).join());
  if (Object.keys(S.ESTOPS).join() !== 'dual,single') cat.push('E-stops ' + Object.keys(S.ESTOPS).join());
  if (Object.keys(S.GSWS).join() !== '440K,440N,802T' || !S.GSWS['440K'].ok || !S.GSWS['440N'].ok || !S.GSWS['440N'].ossd || S.GSWS['802T'].ok) cat.push('guard switches ' + Object.keys(S.GSWS).join());
  if (Object.keys(S.KSTS).join() !== '100S,100C' || !S.KSTS['100S'].ok || S.KSTS['100C'].ok) cat.push('contactors ' + Object.keys(S.KSTS).join());
  if (S.ROWS.map(r => r[0]).join() !== 'es2,in2a,in2b,mirror,ks,aux,logic,reset') cat.push('rows ' + S.ROWS.map(r => r[0]).join());
  if (S.GUARDED.join() !== 'capper,casepacker,palletizer,fillcap') cat.push('guarded ' + S.GUARDED.join()); // (Part 6d) the monoblock's chuck too
  for (const t of T) {
    const H = S.hazards(t), g = S.isGuarded(t);
    if (H[0].id !== 'estop' || H[0].plr !== 'd' || (g ? H[1].id !== 'guard' || H[1].plr !== 'd' || H[1].dev !== 'GS1' : H[1].id !== 'cover' || H[1].plr !== null)) cat.push('hazards ' + t);
    if (S.rowsFor(S.makers(t), t).length !== (g ? 8 : 5)) cat.push(`${t}: ${S.rowsFor(S.makers(t), t).length} wiring rows`);
  }
  if (S.rowLabel(S.ROWS[1], { gst: '440N' }) !== 'GS1 OSSD1 (black) goes to') cat.push('440N row label');
  check(G, 'catalog', !cat.length, cat.length ? cat.join('; ') : 'GSR SI / DI, E-stop with one or two NC blocks, 440K / 440N / 802T, 100S / 100-C; E-stop PLr d on all seven, guard door PLr d on 3 (and the monoblock)');

  // ---------- The machine makers' circuits ----------
  const mk = [], steps = {};
  for (const t of T) {
    const s = S.makers(t), r = S.commission(f, t, s), e = S.commission(f, t, S.empty(t)), g = S.isGuarded(t), p = S.pl(t, s), b = S.bom(t, s);
    steps[t] = r.bench.length;
    if (!r.pass || !S.complete(s, t) || r.checks.some(c => !c.ok) || !p || p.level !== 'e') mk.push(`${t}: ${r.lines.filter(l => !l.pass).map(l => l.text).join(' | ')}`);
    if (r.bench.length !== (g ? 19 : 15) || !r.bench.every(l => l.pass)) mk.push(`${t}: ${r.bench.length} bench steps`);
    if (e.pass || S.missing(S.empty(t), t).length !== (g ? 10 : 7) || e.bench.length || !/needs every part chosen/.test(e.lines[1] ? e.lines[1].text : '') || S.pl(t, S.empty(t)) !== null) mk.push(`${t}: empty ${e.pass} ${S.missing(S.empty(t), t).length}`);
    if (b.total !== (g ? 980 : 735) || b.rows.length !== (g ? 6 : 5)) mk.push(`${t}: parts $${b.total}, ${b.rows.length} rows`);
    if (SF.layout({ st: t, mod: 'bottling', kind: 'station', sfGuard: g, sfCfg: S.cfgOf(s, t) }).short !== (g ? 'GSR DI' : 'GSR SI')) mk.push(`${t}: relay`);
  }
  const bomE = S.bom('capper', S.empty('capper'));
  if (bomE.rows.length !== 1 || bomE.rows[0].tag !== 'RS1') mk.push('empty parts list ' + bomE.rows.map(r => r.tag).join());
  check(G, 'the makers\' circuits', !mk.length, mk.length ? mk.join('; ') : `pass on all seven (PL e): ${steps.capper} bench steps on a guarded machine, ${steps.filler} on the others; $980 and $735 of parts; empty ones list 10 or 7 things to choose`);

  // ---------- Beginner mistakes ----------
  const bad = [], said = [];
  const tryIt = (t, ch, re, where) => {
    const s = Object.assign({}, S.makers(t), ch), r = S.commission(f, t, s);
    const C = r.checks.filter(c => !c.ok).map(c => c.text), B = r.bench.filter(l => !l.pass).map(l => l.text);
    const hit = (where === 'checks' ? C : where === 'bench' ? B : C.concat(B)).find(x => re.test(x));
    if (r.pass || !hit || (where === 'bench' && C.length) || (where === 'checks' && B.length)) bad.push(`${t} ${JSON.stringify(ch)}: ${r.pass ? 'passed' : C.concat(B).join(' | ') || '?'}`);
    else said.push(hit);
  };
  tryIt('capper', { relay: 'si' }, /a GSR SI has one input/);
  tryIt('capper', { relay: 'si' }, /nothing watches GS1/, 'any');
  tryIt('filler', { relay: 'di', logic: 'AND' }, /input 2 would have nothing on it/);
  tryIt('capper', { es: 'single' }, /Category 1 at best/);
  tryIt('filler', { es: 'single' }, /channel 1 shorted \(a crushed cable\), ES1 no longer stops it/);
  tryIt('capper', { es2: 'S11' }, /short between ES1's two channels went unnoticed/);
  tryIt('capper', { es2: 'S11' }, /both E-stop channels on one pulse test output/);
  tryIt('capper', { gst: '802T' }, /not an interlock: not coded/, 'checks');
  tryIt('palletizer', { gst: '802T' }, /PL c at best, with a guard switch that is easy to cheat/, 'checks');
  tryIt('capper', { kst: '100C' }, /not a mirror contact/);
  tryIt('casepacker', { kst: '100C' }, /auxiliary NC block closed when its coil dropped/);
  tryIt('capper', { mirror: 'no' }, /SR1 reset with KS1 welded shut\. Wire the KS1 and KS2 mirror contacts/);
  tryIt('filler', { mirror: 'no' }, /not checked by mirror contacts/);
  tryIt('capper', { ks: 'Y32' }, /Y32 is a 50 mA signal output/, 'bench');
  tryIt('rinser', { ks: 'Y32' }, /cannot drive contactor coils/, 'bench');
  tryIt('capper', { aux: 'S12' }, /I:0\/15 is wired from S12/, 'bench');
  tryIt('capper', { logic: 'OR' }, /with the logic switch on OR/, 'bench');
  tryIt('capper', { reset: 'AM' }, /reset with the RESET button held in/, 'bench');
  tryIt('capper', { in2a: 'S12', in2b: 'S22' }, /input 2 never made: GS1 is not on S32 and S42/, 'bench');
  tryIt('palletizer', { in2b: 'S21' }, /input 2 never made/, 'bench');
  tryIt('casepacker', { in2a: null }, /Wiring: land GS1's channel 1/, 'checks');
  const sgr = S.commission(f, 'palletizer', Object.assign({}, S.makers('palletizer'), { gst: '440N' }));
  if (!sgr.pass) bad.push('a SensaGuard on the palletizer: ' + sgr.lines.filter(l => !l.pass).map(l => l.text).join(' | '));
  check(G, 'beginner mistakes', !bad.length, bad.length ? bad.join(' || ') : `21 mistakes fail for the right reason, e.g. ${said.slice(0, 3).map(t => '"' + t.slice(0, 70) + '…"').join(', ')}; a SensaGuard passes`);

  // ---------- The save ----------
  const sv = [];
  const fs = job(), e0 = S.install(fs, 'capper');
  if (!/^Test it first/.test(e0 || '')) sv.push('install before a test: ' + e0);
  S.setDraft(fs, 'capper', Object.assign({}, S.makers('capper'), { gst: '440N', junk: 1, ks: 'nonsense' }));
  const d0 = S.draft(fs, 'capper');
  if (d0.junk !== undefined || d0.ks !== null || d0.gst !== '440N' || S.complete(d0, 'capper')) sv.push('draft ' + JSON.stringify(d0));
  S.setDraft(fs, 'capper', Object.assign({}, S.makers('capper'), { gst: '440N' }));
  S.saveTest(fs, 'capper', S.commission(fs, 'capper', S.draft(fs, 'capper')));
  if (!S.testOf(fs, 'capper') || !S.testOf(fs, 'capper').pass) sv.push('the test was not kept');
  const e1 = S.install(fs, 'capper');
  if (e1 !== null || !S.inService(fs, 'capper') || !S.sameAsDraft(fs, 'capper')) sv.push('install after a passed test: ' + e1);
  S.setDraft(fs, 'filler', Object.assign({}, S.makers('filler'), { reset: 'AM' }));
  S.saveTest(fs, 'filler', S.commission(fs, 'filler', S.draft(fs, 'filler')));
  if (!/^Test it first/.test(S.install(fs, 'filler') || '')) sv.push('a failed test went in service');
  // an edit after the test needs a new test
  S.setDraft(fs, 'capper', Object.assign({}, S.makers('capper'), { gst: '440K' }));
  if (S.testOf(fs, 'capper') || S.sameAsDraft(fs, 'capper') || !S.inService(fs, 'capper')) sv.push('an edit after the test');
  fs.safety.bogus = { draft: {} }; fs.safety.rinser = 'nonsense';
  const a = F.norm(clone(fs)), b = F.norm(clone(a));
  if (JSON.stringify(a.safety) !== JSON.stringify(b.safety) || a.safety.bogus || a.safety.rinser || !a.safety.capper.installed || a.safety.capper.installed.gst !== '440N' || a.safety.capper.at !== 'v1:capper:door'
    || a.safety.capper.draft.gst !== '440K' || !a.safety.filler.test || a.safety.filler.test.pass) sv.push('round trip ' + JSON.stringify(a.safety).slice(0, 200));
  const u = clone(a); S.uninstall(u, 'capper'); S.clearDraft(u, 'filler');
  if (S.installed(u, 'capper') || !S.hasDraft(u, 'capper') || u.safety.filler) sv.push('uninstall / clear');
  if (F.norm({ v: 1, name: 'x', product: 'bottles', size: '1000', rate: 380, safety: 'junk' }).safety !== undefined) sv.push('junk safety kept');
  check(G, 'the save', !sv.length, sv.length ? sv.join('; ') : 'cleaned the same way twice, draft / in service / tested-on / last test kept, only a passed test goes in service, an edit needs a new test');

  // ---------- On the line ----------
  const runLine = (fx, secs, hook) => {
    P.seed(11);
    const M = F.machines(fx), ev = [];
    for (const m of M) { m.plc = new P.PLC(); m.plc.load(m.good); m.loto = { power: true }; }
    for (let i = 0; i < secs * 100; i++) {
      const t = i / 100;
      for (const x of M) { x.sim.startHeld = (t > 0.5 && t < 0.8) || !!(hook && hook.start && t > hook.start && t < hook.start + 0.3); x.sim.resetHeld = !!(hook && hook.reset && t > hook.reset && t < hook.reset + 0.5); }
      if (hook && hook.at && Math.abs(t - hook.at) < 0.005) hook.fn(M);
      if (hook && hook.at2 && Math.abs(t - hook.at2) < 0.005) hook.fn2(M);
      if (hook && hook.mid && Math.abs(t - hook.mid.t) < 0.005) hook.mid.fn(M);
      for (const x of M) { x.plc.setInputs(FL.elecIn(x, x.sim.inputs(), 0.01)); x.plc.setAnalog(FL.elecAI(x, P.lx.ai(x.sim))); x.plc.scan(10); x.sim.applyOutputs(FL.elecOut(x, x.plc.out())); x.sim.setAO(x.plc.AO); x.sim.step(0.01); }
      for (const x of M) { ev.push(...x.sim.events.map(e => x.st + ': ' + e)); x.sim.events.length = 0; }
    }
    return { M, stats: M[0].line.stats, ev };
  };
  const ln = [];
  const a1 = runLine(F.norm(clone(f)), 240);
  const guards = a1.M.filter(m => m.sfGuard).map(m => m.st).join(), lay = a1.M.map(m => SF.layout(m).short).join();
  if (guards !== 'capper,casepacker,palletizer' || lay !== 'GSR SI,GSR SI,GSR SI,GSR DI,GSR SI,GSR DI,GSR DI' || a1.M.some(m => m.sfMine || m.sfCfg) || a1.stats.made < 100) ln.push(`makers' line: guards ${guards}, ${lay}, made ${a1.stats.made}`);
  // the capper's guard door opened at 100 s and closed at 110 s, RESET at 112 s, START at 114 s
  const cap = M => M.find(x => x.st === 'capper');
  let mid = null;
  const a2 = runLine(F.norm(clone(f)), 240, { at: 100, fn: M => cap(M).sim.toggleGuard(), at2: 110, fn2: M => cap(M).sim.toggleGuard(), reset: 112, start: 114,
    mid: { t: 105, fn: M => { const m = cap(M); mid = { on: SF.st(m).on, out: !!m.sim.out[1] || !!m.plc.out()[0], status: SF.status(m).text, gs: SF.measure(m, 'sf:GS1.12', '0V', 'V').text }; } } });
  const doorEv = a2.ev.filter(e => /^capper: Guard door/.test(e));
  if (!mid || mid.on || mid.out || !/Guard open/.test(mid.status) || !/^0\.0 V/.test(mid.gs) || doorEv.length !== 2 || !(a2.stats.made < a1.stats.made && a2.stats.made > a1.stats.made - 20) || !SF.st(cap(a2.M)).on)
    ln.push(`the door: ${JSON.stringify(mid)}, ${doorEv.join(' / ')}, made ${a2.stats.made} against ${a1.stats.made}, on after ${SF.st(cap(a2.M)).on}`);
  // all seven yours (the makers' circuits) in service
  const fy = clone(f);
  for (const t of T) { S.setDraft(fy, t, S.makers(t)); S.saveTest(fy, t, S.commission(fy, t, S.draft(fy, t))); if (S.install(fy, t)) ln.push('install ' + t); }
  const fyN = F.norm(clone(fy)), a3 = runLine(fyN, 240), row3 = F.readout(fyN).find(r => r[0] === 'Safety circuits');
  if (JSON.stringify(a3.stats) !== JSON.stringify(a1.stats) || a3.M.filter(m => m.sfMine).length !== 7 || !row3 || row3[1] !== 'All seven yours, validated') ln.push(`all seven yours: made ${a3.stats.made} against ${a1.stats.made}, ${row3}`);
  // a SensaGuard on the capper: its OSSDs go to 0 V with the door open; taped up (cheated), the door no longer stops it
  const y = clone(fy); S.setDraft(y, 'capper', Object.assign({}, S.makers('capper'), { gst: '440N' })); S.saveTest(y, 'capper', S.commission(y, 'capper', S.draft(y, 'capper'))); S.install(y, 'capper');
  let sg = null;
  const a4 = runLine(F.norm(clone(y)), 120, { at: 60, fn: M => { const m = cap(M); sg = { shut: SF.measure(m, 'sf:GS1.OS1', '0V', 'V').text }; m.sim.toggleGuard(); },
    mid: { t: 65, fn: M => { const m = cap(M); Object.assign(sg, { open: SF.measure(m, 'sf:GS1.OS1', '0V', 'V').text, on: SF.st(m).on, look: SF.parts(m).guard.look(m.sim, m) }); m.sim.toggleGuard(); } } });
  const m4 = cap(a4.M);
  if (!sg || SF.layout(m4).gst !== '440N' || !/^2[34]\.\d V/.test(sg.shut) || !/^0\.0 V/.test(sg.open) || sg.on || !/light is red/.test(sg.look)) ln.push('SensaGuard ' + JSON.stringify(sg));
  SF.setFault(m4, 'gs:bypass', true);
  for (let i = 0; i < 100; i++) { m4.sim.resetHeld = i > 10 && i < 50; SF.step(m4, 0.01); }
  const on0 = SF.st(m4).on; m4.sim.toggleGuard(); for (let i = 0; i < 30; i++) SF.step(m4, 0.01);
  const cheat = SF.st(m4).on, lookC = SF.parts(m4).guard.look(m4.sim, m4);
  if (!on0 || !cheat || !/spare actuator is taped/.test(lookC)) ln.push(`a cheated SensaGuard: on ${on0}, still on with the door open ${cheat}, "${lookC}"`);
  // the HUD rows
  const rows = [F.readout(F.norm(clone(f))).find(r => r[0] === 'Safety circuits')];
  const fp = clone(f); S.setDraft(fp, 'filler', S.makers('filler')); rows.push(F.readout(F.norm(fp)).find(r => r[0] === 'Safety circuits'));
  rows.push(F.readout(F.norm(y)).find(r => r[0] === 'Safety circuits'));
  const fo = clone(f); S.setDraft(fo, 'capper', S.makers('capper')); S.saveTest(fo, 'capper', S.commission(fo, 'capper', S.draft(fo, 'capper'))); S.install(fo, 'capper'); rows.push(F.readout(F.norm(fo)).find(r => r[0] === 'Safety circuits'));
  if (rows[0][1] !== 'The machine makers\'' || rows[0][2] !== 'warm' || rows[1][1] !== 'The machine makers\' (1 of yours planned)' || rows[2][1] !== 'All seven yours, validated' || rows[3][1] !== '1 of 7 yours, the rest the machine makers\'') ln.push('rows ' + rows.map(r => r && r[1]).join(' / '));
  check(G, 'your circuits on the line', !ln.length, ln.length ? ln.join('; ') : `guard doors on 3 machines; the capper's door stopped it (GS1 12 at ${mid.gs.split(' ')[0]} V) and RESET, START ran it again (${a2.stats.made} made against ${a1.stats.made}); all seven yours made exactly the same; a SensaGuard's OSSD1 ${sg.shut} shut, ${sg.open} open; a taped-up one cheated`);
};
