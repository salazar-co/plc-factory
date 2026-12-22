// Checks on your factory's line links (step 6 Part 6a, plc-factory/js/link.js), without the 3D game:
//  - the catalog: the relay's six contact pairs and what each does with the coil in and out (EN 50005: x1 common, x2 NC,
//    x4 NO), the two cables; the six links of the bottling line from the infeed, their devices and lengths
//  - the suggested links pass the loop check; the normally closed contact fails steps 1-4 and says it reads backwards;
//    12-14 fails step 1 and says it never closes; a link with no cable is not checked; the parts list
//  - a saved plan is cleaned up the same way every time; only a passed test goes in service; a moved machine takes the
//    links out of service until they are tested again
//  - on the line: the machine before reads your link (sim.dsLink), the line makes the same with your links as with the
//    temporary cables; a pulled cable stops the machine before from feeding and it runs again when plugged back in, with
//    no new START; the HUD rows
'use strict';

module.exports = function linkChecks(P, check) {
  const G = 'links6a', F = P.FACTORY, LK = P.LINK, BT = P.BOTTLE, FL = P.faults;
  if (!LK) { check(G, 'link.js loaded', false, 'P.LINK is missing'); return; }
  const clone = o => JSON.parse(JSON.stringify(o));
  const job = () => { const f = F.norm({ v: 1, name: 'T', product: 'bottles', size: '1000', rate: 480 }); f.layout = F.suggest(f); return F.norm(f); };

  // ---------- The catalog ----------
  const bad = [];
  const want = { '11-14': [false, true], '21-24': [false, true], '11-12': [true, false], '21-22': [true, false], '12-14': [false, false], '22-24': [false, false] };
  if (LK.PAIRS.join() !== Object.keys(want).sort((a, b) => LK.PAIRS.indexOf(a) - LK.PAIRS.indexOf(b)).join() || LK.PAIRS.length !== 6) bad.push('pairs ' + LK.PAIRS.join());
  for (const [p, [off, on]] of Object.entries(want)) if (LK.closes(p, false) !== off || LK.closes(p, true) !== on) bad.push(`${p}: coil out ${LK.closes(p, false)}, in ${LK.closes(p, true)}`);
  if (LK.kindOf('11-14') !== 'no' || LK.kindOf('21-22') !== 'nc' || LK.kindOf('22-24') !== 'never' || LK.kindOf('11-24') !== null || LK.closes('11-24', true)) bad.push('kinds across poles');
  if (Object.keys(LK.CABLES).join() !== 'c2,c4' || LK.CABLES.c4.cores !== 4 || !(LK.CABLES.c4.perM > LK.CABLES.c2.perM)) bad.push('cables');
  const f = job(), c = LK.ctxOf(f);
  if (!c || c.links.length !== 6) bad.push('links ' + (c ? c.links.length : 'no ctx'));
  else {
    const ids = c.links.map(l => `${l.id}:${l.t}<${l.d.t}`).join(' ');
    if (ids !== 'W-301:unscrambler<rinser W-302:rinser<filler W-303:filler<capper W-304:capper<blabeler W-305:blabeler<casepacker W-306:casepacker<palletizer') bad.push(ids);
    if (c.links.some(l => l.inD.dev !== 'CR1' || !/^CR\d$/.test(l.outD.dev) || !(l.len >= 6 && l.len < 60))) bad.push('devices ' + c.links.map(l => `${l.inD.dev}/${l.outD.dev}/${l.len}`).join(' '));
  }
  check(G, 'the catalog', !bad.length, bad.length ? bad.join('; ') : `six pairs (x1-x4 closed with the coil in, x1-x2 with it out, x2-x4 never), 2 and 4 cores; six links from W-301 (the rinser to the unscrambler) to W-306, ${c.links.map(l => l.len + ' m').join(', ')}`);

  // ---------- The loop check ----------
  const b2 = [];
  const good = LK.suggest(f), rg = LK.commission(f, good);
  if (!rg.pass || rg.links.length !== 6 || rg.links.some(x => x.steps.length !== 5 || !x.steps.every(s => s.ok))) b2.push('the suggested links: ' + JSON.stringify(rg.lines));
  if (LK.checks(f, good).all.some(x => !x.ok)) b2.push('the suggested links have checks to fix');
  const mix = clone(good); mix.links.filler.c = '11-12'; mix.links.capper.c = '12-14'; mix.links.rinser.c = '21-24'; delete mix.links.blabeler.cable;
  const rm = LK.commission(f, mix), by = t => rm.links.find(x => x.t === t);
  if (rm.pass) b2.push('a plan with NC, 12-14 and a missing cable passed');
  const nc = by('filler'), nv = by('capper'), p2 = by('rinser'), miss = by('blabeler');
  if (!nc || nc.pass || nc.steps.map(s => s.ok ? 1 : 0).join('') !== '00001' || !/normally closed contact: it opens when the coil pulls in, so the signal reads backwards/.test(nc.steps[0].text) || !/dead, and the filler reads it as ready/.test(nc.steps[3].text)) b2.push('NC: ' + (nc ? nc.steps.map(s => s.text).join(' / ') : 'none'));
  if (!nv || nv.pass || nv.steps.map(s => s.ok ? 1 : 0).join('') !== '01111' || !/12-14 never closes: 12 and 14 only meet through 11/.test(nv.steps[0].text)) b2.push('12-14: ' + (nv ? nv.steps.map(s => s.text).join(' / ') : 'none'));
  if (!p2 || !p2.pass) b2.push('21-24 failed');
  if (!miss || miss.pass || miss.steps.length !== 1 || !/^Not checked: pick the cable for W-305/.test(miss.steps[0].text)) b2.push('missing cable: ' + JSON.stringify(miss));
  if (!rm.lines[0] || !/3 of the 6 links failed: W-303, W-304 and W-305/.test(rm.lines[0].text)) b2.push('summary ' + JSON.stringify(rm.lines));
  const bm = LK.bom(f, good), b0 = LK.bom(f, LK.empty());
  if (bm.rows.length !== 12 || !(bm.total > 150 && bm.total < 800) || b0.rows.length) b2.push(`parts list ${bm.rows.length} rows, $${Math.round(bm.total)}`);
  const ce = LK.commission(f, LK.empty());
  if (ce.pass || ce.links.some(x => x.pass)) b2.push('an empty plan passed');
  check(G, 'the loop check', !b2.length, b2.length ? b2.join('; ') : `the suggested links pass all 5 steps on all 6; NC fails steps 1-4 ("reads backwards", "a dead capper reads as ready"), 12-14 fails step 1 ("never closes"), a missing cable is not checked; parts $${Math.round(bm.total)}`);

  // ---------- The save, in service ----------
  const b3 = [];
  const dirty = { v: 1, links: { filler: { c: '11-14', cable: 'c4', x: 1 }, capper: { c: '13-14', cable: 'c9' }, 'Bad Key': { c: '11-14' }, rinser: { cable: 'c2' } } };
  const n1 = LK.normSys(dirty), n2 = LK.normSys(n1);
  if (JSON.stringify(n1) !== JSON.stringify(n2) || JSON.stringify(n1) !== '{"v":1,"links":{"filler":{"c":"11-14","cable":"c4"},"rinser":{"cable":"c2"}}}') b3.push('normSys ' + JSON.stringify(n1));
  const f2 = job();
  LK.setDraft(f2, good);
  if (!/Test them first/.test(LK.install(f2) || '')) b3.push('installed without a test');
  LK.saveTest(f2, LK.commission(f2, LK.draft(f2)));
  if (LK.install(f2)) b3.push('a passed test did not install');
  if (!LK.inService(f2)) b3.push('not in service after install');
  const saved = F.norm(clone(f2));
  if (!saved.link || !LK.inService(saved) || LK.keyOf(saved.link.installed) !== LK.keyOf(good)) b3.push('the save lost it: ' + JSON.stringify(saved.link));
  const r1 = LK.row(f2);
  if (!r1 || r1[0] !== 'Line links' || !/^Yours: 6 handshake cables/.test(r1[1])) b3.push('row ' + JSON.stringify(r1));
  const moved = clone(saved); moved.layout.m[3].x += 2; const mv = F.norm(moved);
  const kept = F.validate(mv, mv.layout).ok;
  if (kept && LK.inService(mv)) b3.push('a moved machine kept the links in service');
  if (kept && !/out of service/.test((LK.row(mv) || [])[1] || '')) b3.push('moved row ' + JSON.stringify(LK.row(mv)));
  const f3 = job(); LK.setDraft(f3, mix); LK.saveTest(f3, LK.commission(f3, LK.draft(f3)));
  if (!LK.install(f3) || LK.inService(f3)) b3.push('a failed test went in service');
  const r0 = LK.row(job());
  if (!r0 || !/integrator's temporary handshake cables/.test(r0[1])) b3.push('row without links ' + JSON.stringify(r0));
  check(G, 'the save and the service', !b3.length, b3.length ? b3.join('; ') : `the plan is cleaned up the same way twice; only a passed test goes in service; ${kept ? 'a moved machine takes the links out of service' : 'the moved layout did not validate (skipped)'}; the job row says "${r1[1]}"`);

  // ---------- On the line ----------
  const b4 = [];
  const run = (ff, secs, ev) => {
    P.seed(11);
    const M = F.machines(ff);
    for (const m of M) { m.plc = new P.PLC(); m.plc.load(m.good); m.loto = { power: true }; }
    for (let i = 0; i < secs * 100; i++) {
      const t = i / 100;
      for (const x of M) { x.sim.startHeld = t > 0.5 && t < 0.8; x.sim.resetHeld = false; }
      if (ev) ev(M, i);
      for (const x of M) { x.plc.setInputs(FL.elecIn(x, x.sim.inputs(), 0.01)); x.plc.setAnalog(P.lx.ai(x.sim)); x.plc.scan(10); x.sim.applyOutputs(FL.elecOut(x, x.plc.out())); x.sim.setAO(x.plc.AO); x.sim.step(0.01); }
      for (const x of M) x.sim.events.length = 0;
      if (i % 100 === 0) for (const x of M) { const d = BT.DEFS[x.st]; if (d && d.refill) x.sim[d.refill[0]] = d.refill[1]; }
    }
    return { M, st: M[0].line.stats };
  };
  const plain = run(job(), 120), mine = run(saved, 120);
  if (plain.M.some(m => m.sim.dsLink || m.hsIn || m.hsOut)) b4.push('links on a line without yours');
  const on = mine.M.map(m => (m.sim.dsLink ? 'L' : '-') + (m.hsIn ? 'i' : '-') + (m.hsOut ? 'o' : '-')).join(' ');
  if (on !== 'Li- Lio Lio Lio Lio Lio --o') b4.push('attach ' + on);
  if (mine.st.made !== plain.st.made || mine.st.bad || mine.st.dropped) b4.push(`made ${mine.st.made} with your links, ${plain.st.made} without (bad ${mine.st.bad}, dropped ${mine.st.dropped})`);
  // pull W-303 at the filler at 40 s and plug it back at 50 s: the filler stops feeding the capper, then runs on its own
  const log = [];
  const pr = run(saved, 64, (M, i) => {
    const fl = M[2];
    if (i === 4000) LK.pull(fl, 'W-303', true);
    if (i === 5000) LK.pull(fl, 'W-303', false);
    if (i === 4400) log.push({ ds: fl.sim.dsReady(), v: fl.sim.v, pulled: LK.pulled(fl, 'W-303'), rows: LK.readout(fl, M), out: LK.readout(M[3], M), name: LK.cableName(fl, 'W-303'), name2: LK.cableName(M[3], 'W-303'), cables: LK.cablesOf(fl).join() });
    if (i === 6300) log.push({ ds: fl.sim.dsReady(), v: fl.sim.v, pulled: LK.pulled(fl, 'W-303'), presses: fl.sim.startHeld });
  });
  const [a1, a2] = log;
  if (!a1 || a1.ds || a1.v > 0 || !a1.pulled) b4.push('pulled: ' + JSON.stringify(a1));
  if (a1 && (!/^W-303 from the capper: unplugged$/.test(a1.rows[0][1]) || a1.rows[0][2] !== 'bad' || !/^W-302 to the rinser: CR2/.test(a1.rows[1][1]))) b4.push('rows ' + JSON.stringify(a1.rows));
  if (a1 && (a1.name !== 'W-303, the handshake from the capper' || a1.name2 !== 'W-303, the handshake to the filler' || a1.cables !== 'W-303,W-302')) b4.push(`names ${a1.name} / ${a1.name2} / ${a1.cables}`);
  if (!a2 || !a2.ds || !(a2.v > 0) || a2.pulled) b4.push('plugged back: ' + JSON.stringify(a2));
  check(G, 'on the line', !b4.length, b4.length ? b4.join('; ') : `the machine before reads each link; ${mine.st.made} bottles in 120 s with your links, the same as with the temporary cables; W-303 out stops the filler (DS_READY off, belt stopped) and plugged back in it runs on with no START`);
};
