// Checks on your own control panels (step 6 Part 4a, plc-factory/js/panel.js), without the 3D game:
//  - the catalog (PS1 sizes, fuses, the wire each fuse protects) and the loads each machine's panel carries
//  - a saved panel is cleaned up the same way every time (junk terminals, tags and parts dropped), and the save round
//    trip keeps the draft, the panel in service, the machine it was wired for and its last test
//  - the machine maker's drawing for all seven machines passes its checks, the I/O checkout and the bench run with
//    the same results as the maker's panel; your circuit has the maker's node and part names, so the meter, the hints
//    and the practice breakdowns work on it
//  - 26 beginner panels (contact blocks, NPN sensors, swapped wires, wires on someone else's terminal, coils on +24 V,
//    a backwards LED, shorts that blow F2, a supply in current limit, the analog card on volts or the wrong channel,
//    fuses too big for their wire, missing parts) fail for the right reason, with what a tech would see and why
//  - PS1 limits its current (its 24 V sags) and a fuse blows when it carries too much for too long
//  - on the line: seven panels wired like the maker's run exactly like the maker's line; a wrong one shows on the line;
//    a machine rebuilt with a device on a job its panel never wired puts that panel out of service; the HUD rows
'use strict';

module.exports = function panelChecks(P, check) {
  const G = 'panel', F = P.FACTORY, PN = P.PANEL, BT = P.BOTTLE, MK = P.MK, W = P.wiring, FL = P.faults;
  if (!PN) { check(G, 'panel.js loaded', false, 'P.PANEL is missing'); return; }
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b), clone = o => JSON.parse(JSON.stringify(o));
  const job = size => F.norm({ v: 1, name: 'T', product: 'bottles', size: size || '1000', rate: 480 });
  const f1 = job('1000'), fB = job('both');

  // ---------- The catalog and the loads ----------
  const cat = [];
  if (PN.PSU_IDS.length !== 5 || PN.PSU_IDS.some((k, i) => i && PN.PSU[k].A <= PN.PSU[PN.PSU_IDS[i - 1]].A)) cat.push('PS1 sizes not 5 rising: ' + PN.PSU_IDS.map(k => PN.PSU[k].A).join());
  if (PN.FUSES.join() !== '0.5,1,2,4,6,10') cat.push('fuses ' + PN.FUSES.join());
  if (PN.WIRE_A.F2 !== 4 || PN.WIRE_A.F3 !== 7) cat.push('wire ratings ' + JSON.stringify(PN.WIRE_A));
  const loads = {};
  for (const t of BT.TYPES) {
    const L = PN.loadsOf(PN.devsFor(f1, t)); loads[t] = L;
    if (!(L.f2 > 0.03 && L.f2 < 0.2 && L.f3 > 0.3 && L.f3 < 1.2 && Math.abs(L.total - L.f2 - L.f3 - PN.BASE_A) < 1e-9)) cat.push(`${t} loads ${L.f2.toFixed(2)}/${L.f3.toFixed(2)}`);
    // the maker's parts are big enough for every machine (5 A, 2 A, 4 A), the smallest supply is not
    const ck = PN.checks(f1, t, PN.suggest(f1, t));
    if (!ck.every(c => c.pass)) cat.push(t + ': maker\'s parts fail ' + ck.filter(c => !c.pass).map(c => c.text).join(' '));
  }
  const fl = loads.filler;
  check(G, 'catalog and loads', !cat.length, cat.length ? cat.join('; ') : `5 supplies 0.63-10 A, fuses 0.5-10 A; the filler draws ${fl.f2.toFixed(2)} A on F2, ${fl.f3.toFixed(2)} A on F3, ${fl.total.toFixed(2)} A in all; the maker's 5 A, 2 A and 4 A pass on all seven`);

  // ---------- The save ----------
  const junk = { type: 'filler', psu: 'p999', f2: 3, f3: '4', ai: { 0: 'V', 9: 'mA', 1: 'x' }, dev: { PE_FILL: 'npn', NOPE: 'pnp', STOP_PB: 'maybe' }, w: { 'PE_FILL:o': 'X3', 'PE_FILL:z': 'X3', 'NOPE:o': 'X1', 'CONV:a': 'X99', 'CONV:b': 'AI9', 'FILL:a': 'Q4', 'WEIGHT:-': 'AI0', 'START_PB:p': '24' } };
  const n1 = PN.normSys(junk, 'filler');
  const nOK = n1 && n1.psu === null && n1.f2 === null && n1.f3 === 4 && eq(n1.ai, { 0: 'V' }) && eq(n1.dev, { PE_FILL: 'npn' })
    && eq(Object.keys(n1.w), ['CONV:a', 'PE_FILL:o', 'START_PB:p', 'WEIGHT:-']) && n1.w['CONV:a'] === 'X99' && PN.normSys(junk, 'nope') === null
    && PN.keyOf(n1) === PN.keyOf(PN.normSys(JSON.parse(JSON.stringify(n1)), 'filler'));
  const sv = { panels: { filler: { draft: PN.suggest(f1, 'filler'), installed: PN.suggest(f1, 'filler'), at: 'x', test: { pass: true, at: 5, key: 'k' } }, capper: { draft: 'junk' }, nope: { draft: {} } } };
  const rt = PN.normSave(clone(sv)), rt2 = F.norm(Object.assign(job('1000'), clone(sv)));
  const sOK = rt.panels && Object.keys(rt.panels).join() === 'filler' && eq(rt.panels.filler.draft, PN.suggest(f1, 'filler')) && rt.panels.filler.at === 'x' && rt.panels.filler.test.key === 'k'
    && eq(rt2.panels, rt.panels) && !('panels' in PN.normSave({ panels: { capper: {} } }));
  check(G, 'saved panels clean-up', nOK && sOK, nOK && sOK ? 'unknown parts, tags, wire ends and terminals dropped; the draft, the panel in service, its machine and its test kept' : JSON.stringify({ n1, rt: rt.panels && Object.keys(rt.panels) }));

  // ---------- The maker's drawing on all seven machines ----------
  const mk = [], rates = [];
  for (const t of BT.TYPES) {
    const r = PN.commission(fB, t, PN.suggest(fB, t)), base = MK.commission(MK.makerBuild(t), fB);
    const same = r.runs.length === base.runs.length && r.runs.every((x, i) => x.pass === base.runs[i].pass && Math.abs(x.perMin - base.runs[i].perMin) < 1e-9);
    if (!r.pass || !same || !r.checkout.rows.every(x => x.ok)) mk.push(`${t}: ${r.pass} ${r.runs.map(x => x.perMin.toFixed(1)).join('/')} vs ${base.runs.map(x => x.perMin.toFixed(1)).join('/')} ${r.checkout.rows.filter(x => !x.ok).map(x => x.text).join(' ')}`);
    rates.push(`${t} ${r.runs.map(x => x.perMin.toFixed(0)).join('/')}`);
  }
  check(G, 'maker\'s drawing = maker\'s panel', !mk.length, mk.length ? mk.join(' | ') : 'all seven pass the checkout, and the bench runs as with the maker\'s panel: ' + rates.join(', ') + ' a minute');
  // your circuit names its points and parts like the maker's, so the meter, the hints and the breakdowns work on it
  const pm = PN.machineFor(f1, 'filler', PN.suggest(f1, 'filler')), cm = PN.machineFor(f1, 'filler', null);
  const N1 = W.net(pm), N0 = W.net(cm);
  const sameIds = eq(N1.els.map(e => e.id).sort(), N0.els.map(e => e.id).sort()) && eq(Object.keys(N1.nodes).filter(k => !k.endsWith('~')).sort(), Object.keys(N0.nodes).sort());
  pm.sim = { inputs: () => { const a = new Array(16).fill(false); a[1] = true; a[15] = true; return a; } }; pm.plc = { out: () => new Array(16).fill(false) };
  PN.inputs(pm, pm.sim.inputs(), 0.01); PN.outputs(pm, pm.plc.out(), 0.01);
  const v200 = W.measure(pm, '200', '0V', 'V').text, vX2 = W.measure(pm, 'X2', '0V', 'V').text, vX1 = W.measure(pm, 'X1', '0V', 'V').text;
  const cf = W.circuitFaults(pm), x1f = cf.find(c => c.cause === 'x1' && /STOP_PB/.test(c.title));
  let fOK = false;
  if (x1f) { x1f.inject(pm); const a = PN.inputs(pm, pm.sim.inputs(), 0.01)[1]; x1f.repair(pm); const b = PN.inputs(pm, pm.sim.inputs(), 0.01)[1]; fOK = a === false && b === true && x1f.fixed(pm); }
  check(G, 'meter and breakdowns on your panel', sameIds && v200 === '24.1 V DC' && vX2 === '24.1 V DC' && vX1 === '0.0 V DC' && cf.length >= 30 && fOK,
    `same ${N1.els.length} parts and ${Object.keys(N0.nodes).length} points as the maker's; 200 ${v200}, X1-2 (STOP made) ${vX2}, X1-1 ${vX1}; ${cf.length} practice breakdowns; a loose STOP wire on X1-2 ${fOK ? 'stops the input and is fixed' : 'NOT WORKING'}`);

  // ---------- Beginner panels ----------
  const lessons = [
    ['STOP on a NO block', 'filler', s => { s.dev.STOP_PB = 'no'; }, 'STOP_PB', /already shows STOP_PB OFF \(as if pressed\)/, /needs NC/],
    ['START on a NC block', 'filler', s => { s.dev.START_PB = 'nc'; }, 'START_PB', /already shows START_PB ON \(as if pressed\)/, /start button needs NO/],
    ['an NPN photo-eye', 'filler', s => { s.dev.PE_FILL = 'npn'; }, 'PE_FILL', /saw no change\. Its light came on/, /NPN.*sinking card/],
    ['brown and blue swapped', 'filler', s => { s.w['PE_FILL:p'] = '0'; s.w['PE_FILL:n'] = '24'; }, 'PE_FILL', /light stayed off: it has 0\.0 V across brown and blue/, /brown and blue wires are swapped/],
    ['black on the next terminal', 'filler', s => { s.w['PE_FILL:o'] = 'X5'; }, 'PE_FILL', /saw DS_READY \(Pt07\) change instead/, /black wire is on X1-5/, /2 wires under its screw/],
    ['a sensor not landed', 'capper', s => { delete s.w['PE_CAP:o']; }, 'PE_CAP', /saw no change/, /black wire is not landed/, /not landed yet/],
    ['K1 on +24 V', 'filler', s => { s.w['CONV:a'] = '24'; }, 'CONV', /K1 is on even with every output off/, /A1 wire is on a \+24 V terminal/],
    ['Y1 on K1\'s terminal', 'filler', s => { s.w['FILL:a'] = 'X7'; }, 'FILL', /Forced FILL on: nothing moved/, /on X1-7 \(Pt00 CONV\)/, /2 wires under its screw/],
    ['a coil\'s A2 on an output', 'filler', s => { s.w['CONV:b'] = 'X9'; }, 'CONV', /CR2 \(READY\) came on instead/, /A2 wire is on X1-9/],
    ['a stack light backwards', 'filler', s => { s.w['LT_GREEN:a'] = '0'; s.w['LT_GREEN:b'] = 'X10'; }, 'LT_GREEN', /Forced LT_GREEN on: nothing moved/, /LED segment only lights with \+/],
    ['STOP across +24 V and 0 V', 'filler', s => { s.w['STOP_PB:o'] = '0'; }, null, /F2 blew as soon as the panel was switched on/, /PB2's two wires are on \+24 V and 0 V/],
    ['a black wire on 0 V', 'filler', s => { s.w['PE_FILL:o'] = '0'; }, 'PE_FILL', /bang, F2 blew/, /black \(output\) wire is on 0 V/],
    ['the safety relay on 0 V', 'rinser', s => { s.w['SAFETY_OK:o'] = '0'; }, null, /F2 blew as soon as/, /SR1's two wires are on \+24 V and 0 V/],
    ['PS1 far too small', 'filler', s => { s.psu = 'p06'; }, null, /current limit/, /PS1 is rated 0\.63 A/, /PS1 0\.63 A is too small/],
    ['PS1 a bit small', 'casepacker', s => { s.psu = 'p13'; }, 'ok', null, null, /PS1 1\.3 A is too small/],
    ['F3 too small', 'filler', s => { s.f3 = 0.5; }, 'ok', null, null, /F3 0\.5 A is too small for the outputs/],
    ['F2 bigger than its wire', 'filler', s => { s.f2 = 10; }, 'ok', null, null, /F2 10 A is bigger than the 22 AWG sensor cordsets/],
    ['F3 bigger than its wire', 'capper', s => { s.f3 = 10; }, 'ok', null, null, /F3 10 A is bigger than the 18 AWG output wiring/],
    ['no PS1', 'palletizer', s => { s.psu = null; }, null, /no PS1 in the panel/, null, /Pick a 24 V supply/],
    ['no F2', 'unscrambler', s => { s.f2 = null; }, null, /F2's fuse holder is empty/, null, /Pick a fuse for F2/],
    ['the weight on volts', 'filler', s => { s.ai[0] = 'V'; }, 'WEIGHT', /reads 10\.50 \(in volts\)/, /set up for 0-10 V/],
    ['the weight on AI1', 'filler', s => { s.w['WEIGHT:-'] = 'AI1'; }, 'WEIGHT', /Ch01 has the loop instead/, /− wire is on AI1/],
    ['the weight backwards', 'filler', s => { s.w['WEIGHT:-'] = '24'; s.w['WEIGHT:+'] = 'AI0'; }, 'WEIGHT', /0\.00 mA, an open loop/, /wrong way round: no current/],
    ['START and STOP swapped', 'filler', s => { s.w['START_PB:o'] = 'X2'; s.w['STOP_PB:o'] = 'X1'; }, 'START_PB', /saw STOP_PB \(Pt01\) change instead/, /contact wire is on X1-2/],
    ['the robot contact backwards', 'palletizer', s => { s.w['PLACED:p'] = s.w['PLACED:o']; s.w['PLACED:o'] = '24'; }, 'ok', null, null, null],
    ['a solenoid backwards', 'rinser', s => { const a = s.w['RINSE:a']; s.w['RINSE:a'] = s.w['RINSE:b']; s.w['RINSE:b'] = a; }, 'ok', null, null, null]
  ];
  const lesBad = [];
  for (const [name, t, fn, tag, text, why, ck] of lessons) {
    const s = PN.suggest(f1, t); fn(s);
    const r = PN.commission(f1, t, s), co = r.checkout, cks = r.checks.filter(c => c.pass === false).map(c => c.text).join(' ');
    // 'ok': the checkout passes (wired backwards but works, or a part the checks catch before anything shows)
    if (tag === 'ok') {
      if (!co.pass) lesBad.push(`${name}: the checkout should pass: ${co.power.text} ${co.rows.filter(x => !x.ok).map(x => x.text).join(' ')}`);
      if (ck ? !(ck.test(cks) && !r.pass) : !r.pass) lesBad.push(`${name}: ${r.pass ? 'passed' : 'failed'}, checks "${cks}"`);
      continue;
    }
    if (r.pass) { lesBad.push(name + ': passed'); continue; }
    const row = tag ? co.rows.find(x => x.tag === tag) : null, said = tag ? (row ? row.text : '') : co.power.text + ' ' + co.power.why.join(' ');
    const whyTxt = tag ? (row ? row.why.join(' ') : '') : co.power.why.join(' ') + ' ' + co.power.text;
    if (!text.test(said)) lesBad.push(`${name}: said "${said}"`);
    if (why && !why.test(whyTxt)) lesBad.push(`${name}: why "${whyTxt}"`);
    if (ck && !ck.test(cks)) lesBad.push(`${name}: checks "${cks}"`);
    if (!r.runs.length === co.pass) lesBad.push(`${name}: bench ran on a failed checkout`);
  }
  check(G, 'beginner panels', !lesBad.length, lesBad.length ? lesBad.join(' | ') : `${lessons.length} panels pass or fail for the right reason, each with what the checkout saw and why`);

  // ---------- PS1's current limit and the fuses ----------
  const sup = [];
  { // a dead short with a 10 A F2 and a 5 A supply: the fuse never blows, PS1 sits in current limit
    const s = PN.suggest(f1, 'filler'); s.f2 = 10; s.w['STOP_PB:o'] = '0';
    const m = PN.machineFor(f1, 'filler', s), rest = new Array(16).fill(false); rest[1] = true; rest[15] = true;
    for (let i = 0; i < 1500; i++) { PN.inputs(m, rest, 0.01); PN.outputs(m, new Array(16).fill(false), 0.01); }
    const st = PN.pst(m), e = W.elec(m);
    if (e.f2 || !(st.V < 8)) sup.push(`short on a 10 A F2: blown ${e.f2}, PS1 at ${st.V} V`);
    const in1 = PN.inputs(m, rest, 0.01);
    if (in1[15] || in1[0]) sup.push('inputs on with PS1 in current limit');
  }
  { // the same short on a 4 A F2: more than 1.1 x for 10 s (5 A from PS1) blows it; with a 10 A supply it goes in 0.3 s
    for (const [psu, max] of [['p50', 11], ['p100', 0.5]]) {
      const s = PN.suggest(f1, 'filler'); s.psu = psu; s.f2 = 4; s.w['STOP_PB:o'] = '0';
      const m = PN.machineFor(f1, 'filler', s), rest = new Array(16).fill(false); rest[1] = true;
      let t = 0; for (; t < 15 && !W.elec(m).f2; t += 0.01) { PN.inputs(m, rest, 0.01); PN.outputs(m, new Array(16).fill(false), 0.01); }
      if (!W.elec(m).f2 || t > max || (psu === 'p50' && t < 9)) sup.push(`${psu} into a short on 4 A: ${W.elec(m).f2 ? 'blew after ' + t.toFixed(2) + ' s' : 'never blew'}`);
    }
  }
  { // too small a supply sags under the outputs: coils drop out
    const s = PN.suggest(f1, 'filler'); s.psu = 'p06';
    const m = PN.machineFor(f1, 'filler', s), rest = new Array(16).fill(false); rest[1] = true; rest[15] = true;
    const cmd = new Array(16).fill(false); cmd[0] = true; cmd[1] = true;
    let o = null; for (let i = 0; i < 50; i++) { PN.inputs(m, rest, 0.01); o = PN.outputs(m, cmd, 0.01); }
    if (o[0] || o[1] || !(PN.pst(m).V < 15)) sup.push(`0.63 A with K1 and Y1 on: ${PN.pst(m).V} V, K1 ${o[0]}, Y1 ${o[1]}`);
  }
  check(G, 'supply and fuses', !sup.length, sup.length ? sup.join('; ') : 'a short on a 10 A fuse holds PS1 in current limit and never blows it; on 4 A it blows in 10 s from a 5 A supply, in 0.3 s from a 10 A one; a 0.63 A supply sags under K1 and Y1 and they drop out');

  // ---------- Save, test, put in service, the machine changes ----------
  const sj = job('1000'); sj.layout = F.suggest(sj); sj.plan = sj.layout;
  const e1 = PN.install(sj, 'capper');
  PN.setDraft(sj, 'capper', PN.suggest(sj, 'capper'));
  const e2 = PN.install(sj, 'capper');
  PN.saveTest(sj, 'capper', PN.commission(sj, 'capper', PN.draft(sj, 'capper')));
  const e3 = PN.install(sj, 'capper'), inS = PN.inService(sj, 'capper');
  const row1 = F.readout(sj).find(r => r[0] === 'Machine panels');
  const ch = PN.draft(sj, 'capper'); ch.f2 = 1; PN.setDraft(sj, 'capper', ch);
  const stale = !PN.testOf(sj, 'capper') && PN.inService(sj, 'capper') && !PN.sameAsDraft(sj, 'capper');
  // the capper rebuilt with no eye on PE_CAP: the panel was wired for another machine, so it goes out of service
  const b = MK.makerBuild('capper'); b.dev = b.dev.filter(d => d.job !== 'PE_CAP'); sj.installed = { capper: b };
  const outS = !PN.inService(sj, 'capper') && PN.installed(sj, 'capper'), row2 = F.readout(sj).find(r => r[0] === 'Machine panels');
  const Mx = F.machines(sj), capM = Mx.find(m => m.st === 'capper');
  check(G, 'save, test and put in service', /Test it first/.test(e1 || '') && /Test it first/.test(e2 || '') && e3 === null && inS && row1 && row1[1] === '1 of 7 wired by you, the rest by the machine maker' && stale && outS && /out of service/.test(row2[1]) && !capM.panel,
    `untested: "${e2}"; tested: in service, HUD "${row1 && row1[1]}"; a changed draft needs a new test; a rebuilt machine takes it out of service: "${row2 && row2[1]}"`);

  // ---------- On the line ----------
  const runLine = (f, secs) => {
    P.seed(11);
    const M = F.machines(f);
    for (const m of M) { m.plc = new P.PLC(); m.plc.load(m.good); m.loto = { power: true }; }
    for (let i = 0; i < secs * 100; i++) {
      const t = i / 100;
      for (const x of M) { x.sim.startHeld = t > 0.5 && t < 0.8; x.sim.resetHeld = false; }
      for (const x of M) { x.plc.setInputs(FL.elecIn(x, x.sim.inputs(), 0.01)); x.plc.setAnalog(FL.elecAI(x, P.lx.ai(x.sim))); x.plc.scan(10); x.sim.applyOutputs(FL.elecOut(x, x.plc.out())); x.sim.setAO(x.plc.AO); x.sim.step(0.01); }
      for (const x of M) x.sim.events.length = 0;
    }
    return { M, stats: JSON.stringify(M[0].line.stats), cnt: BT.counters(M[6]) };
  };
  const lf = job('1000'); lf.layout = F.suggest(lf);
  const a1 = runLine(F.norm(lf), 300);
  const lp = clone(F.norm(lf));
  for (const t of BT.TYPES) { PN.setDraft(lp, t, PN.suggest(lp, t)); PN.saveTest(lp, t, PN.commission(lp, t, PN.draft(lp, t))); PN.install(lp, t); }
  const lpN = F.norm(lp), a2 = runLine(lpN, 300), row7 = F.readout(lpN).find(r => r[0] === 'Machine panels');
  const lw = clone(lpN); lw.panels.filler.installed.w['PE_FILL:o'] = 'X5';
  const a3 = runLine(F.norm(lw), 120), s3 = JSON.parse(a3.stats);
  check(G, 'your panels on the line', a1.stats === a2.stats && a2.M.every(m => m.panel) && !a1.M.some(m => m.panel) && row7[1] === 'All seven wired by you' && s3.good === 0 && s3.rejected > 10,
    `seven panels wired like the maker's: ${JSON.parse(a2.stats).made} bottles, ${a2.cnt.a} good cases, the same as the maker's line; the filler's eye on X1-5: ${s3.made} bottles, ${s3.rejected} rejected, no good cases`);
};
