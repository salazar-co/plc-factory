// Checks on your floor sump (step 6 Part 3c, plc-factory/js/sump.js), without the 3D game:
//  - the catalog: 3 pits, 3 vortex drain pumps and a well pump, check valves and isolation valves (right and wrong for
//    drain water), 4 discharge sizes
//  - a saved sump is cleaned up the same way every time, and the save round trip keeps the draft, what is in service and
//    the sump test next to the product system and the air
//  - the water: Darcy-Weisbach with Swamee-Jain against Blasius for smooth pipe, the pump curve, the flows balancing at the
//    tee, a bigger pipe giving more flow, and a standing pump with no check valve passing water back down
//  - the pit: the water level follows what comes in and what is pumped out, the alternator swaps the lead pump every cycle,
//    the lag pump stays on to OFF, the alarm
//  - the suggested sump passes every check and the hour (drips, a washdown, a dumped batch) on many line layouts, with and
//    without the product system next to it, and the product system still fits with the pit in the floor
//  - 23 beginner sumps (a small pump, a pipe too big or too small, a well pump, no check valves, wafer checks, the valves in
//    the pit, no rails, floats in the wrong order or too close, OFF under the motor, ALARM above the trench, a small pit,
//    the pit on the filler or far from it, the trench through a machine, the discharge through the compressor room...)
//    pass or fail, each for the right reason
//  - on the line: the sump takes the water from the filler and the relief drain, both pumps Off with the hose running sets
//    the alarm off once, silence, a pump in Hand runs dry and trips once, the HUD row from planned to in service, a moved
//    filler, a moved machine elsewhere
'use strict';

module.exports = function sumpChecks(P, check) {
  const G = 'sump', F = P.FACTORY, S = P.SUMP, PI = P.PIPE, BT = P.BOTTLE, FL = P.faults;
  if (!S) { check(G, 'sump.js loaded', false, 'P.SUMP is missing'); return; }
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b), clone = o => JSON.parse(JSON.stringify(o));
  const job = (size, extra) => { const f = F.norm(Object.assign({ v: 1, name: 'T', product: 'bottles', size: size || '500', rate: 480 }, extra || {})); f.layout = F.suggest(f); f.plan = f.layout; return f; };
  const f5 = job('500'), ctx = S.ctxOf(f5), base = S.suggest(ctx);
  const fails = r => r.lines.filter(l => !l.pass).map(l => l.text);

  // ---------- The catalog ----------
  const bad = [];
  const PV = Object.values(S.PITS), pitsUp = PV.every((p, i) => !i || (p.d > PV[i - 1].d && p.depth > PV[i - 1].depth && p.price > PV[i - 1].price));
  for (const [k, p] of Object.entries(S.PITS)) if (!(p.d > 0 && p.depth > 1 && p.price > 0 && p.name && p.spec && p.teaches)) bad.push(k);
  for (const [k, u] of Object.entries(S.PUMPS)) if (!(u.kw > 0 && u.H0 > 0 && u.qmax > 0 && u.solids > 0 && u.cover > 0 && u.starts > 0 && u.price > 0 && u.name && u.spec && u.teaches)) bad.push(k);
  for (const [k, c] of Object.entries(S.CHECKS)) if (!(c.name && c.teaches && c.price >= 0 && (c.ok || c.why))) bad.push(k);
  for (const [k, c] of Object.entries(S.ISOS)) if (!(c.name && c.teaches && c.price >= 0)) bad.push(k);
  const sizesUp = S.SIZE_IDS.every((s, i) => !i || (S.SIZES[s].id > S.SIZES[S.SIZE_IDS[i - 1]].id && S.SIZES[s].m > S.SIZES[S.SIZE_IDS[i - 1]].m));
  const vortex = Object.keys(S.PUMPS).filter(k => S.PUMPS[k].solids >= 35).join(), okChecks = Object.keys(S.CHECKS).filter(k => S.CHECKS[k].ok).join(), okIsos = Object.keys(S.ISOS).filter(k => S.ISOS[k].ok).join();
  check(G, 'parts catalog', !bad.length && PV.length === 3 && pitsUp && vortex === 'sd07,sd15,sd30' && S.PUMPS.sub4.well && okChecks === 'ball,swing' && okIsos === 'gate,ball' && sizesUp && S.SIZE_IDS.length === 4
    && S.VMIN === 0.6 && S.VMAX === 2.4 && S.FLOATS.join() === 'off,lead,lag,alarm',
  bad.length ? 'bad: ' + bad.join(', ') : `3 pits, drain pumps ${vortex} (the well pump SUB-4 has a fine screen), check valves that suit drain water: ${okChecks}; isolation: ${okIsos}; 4 discharge sizes; ${S.VMIN} to ${S.VMAX} m/s`);

  // ---------- A saved sump is cleaned up ----------
  const junk = { draft: { v: 7, pit: { model: 'sp99', x: 3, z: 4 }, pump: 'turbo', check: 'flap', iso: 'x', valves: 'roof', rails: 'yes', floats: { off: 0.42, lead: 9, lag: 'x', alarm: 1.13 }, size: 5, pick: 12, tpick: 2.5 },
    installed: { pit: null }, at: 7, test: { pass: 1, key: 5 } };
  const fj = clone(f5); fj.pipes = { sump: clone(junk) }; S.normSave(fj);
  const dj = fj.pipes.sump.draft;
  const cleanOK = dj && dj.pit === null && dj.pump === 'sd15' && dj.check === 'ball' && dj.iso === 'gate' && dj.valves === 'top' && dj.rails === 1 && eq(dj.floats, { off: 0.4, lead: 0.8, lag: 0.95, alarm: 1.15 })
    && dj.size === '2' && dj.pick === -1 && dj.tpick === -1 && !fj.pipes.sump.installed && !('at' in fj.pipes.sump) && !fj.pipes.sump.test;
  const pitRound = S.normSys({ pit: { model: 'sp12', x: 15.3, z: 3.26 } }).pit, noPit = S.normSys({ pit: { model: 'sp12', x: 'a', z: 3 } }).pit;
  // the round trip: a sump in service next to the product system and the air
  const fr = job('500'), cr = S.ctxOf(fr); S.setDraft(fr, base); const tr = S.commission(base, cr); S.saveTest(fr, tr); const inst = S.install(fr, cr);
  fr.pipes.product = { draft: PI.suggest(PI.ctxOf(fr)) }; fr.pipes.air = { draft: P.AIR.suggest(P.AIR.ctxOf(fr)) };
  const fr2 = F.norm(clone(fr)), sv = fr2.pipes && fr2.pipes.sump;
  const tripOK = inst && sv && eq(sv.draft, S.normSys(base)) && eq(sv.installed, S.normSys(base)) && sv.at === cr.key && sv.test && sv.test.pass && sv.test.key === tr.key && !!fr2.pipes.product.draft && !!fr2.pipes.air.draft;
  check(G, 'a saved sump is cleaned up', cleanOK && pitRound.x === 15.5 && pitRound.z === 3.5 && noPit === null && tripOK,
    !cleanOK ? 'junk kept: ' + JSON.stringify(fj.pipes.sump) : !tripOK ? 'round trip lost something: ' + JSON.stringify(sv) : 'unknown models and settings go back to the usual ones, floats to 5 cm steps, the pit to half a metre; the draft, the sump in service and its test survive a save beside the product system and the air');

  // ---------- The water ----------
  const g0 = S.geom(base, ctx), H = S.hydOf(base, g0);
  const q = 0.0045, D = 0.0525, v = q / (Math.PI * D * D / 4), Re = v * D / 1e-6, blas = 0.316 / Math.pow(Re, 0.25) * (10 / D) * v * v / (2 * 9.81), hf = S.loss(q, D, 10, 0);
  const mid = (base.floats.off + base.floats.lead) / 2, zw = -H.d.depth + mid;
  const one = S.solveAt(H, mid, [true, false]), both = S.solveAt(H, mid, [true, true]);
  const riser = (x, K) => S.loss(x, H.S.id, H.riserL, K === undefined ? H.riserK : K);
  const eOne = Math.abs(H.Hp(one.q[0]) - riser(one.q[0]) - (one.HT - zw)), eDis = Math.abs(one.HT - S.Y - S.loss(one.qd, H.S.id, H.discL, H.discK));
  const balOne = Math.abs(one.q[0] + one.q[1] - one.qd), balBoth = Math.abs(both.q[0] + both.q[1] - both.qd);
  const curveOK = Math.abs(H.Hp(0) - H.pu.H0) < 1e-9 && Math.abs(H.Hp(H.pu.qmax / 3600)) < 1e-9;
  const big = S.solveAt(S.hydOf(Object.assign({}, base, { size: '3' }), g0), mid, [true, false]);
  const nc = S.normSys(Object.assign({}, base, { check: 'none' })), Hn = S.hydOf(nc, S.geom(nc, ctx)), oneN = S.solveAt(Hn, mid, [true, false]);
  const backOK = oneN.q[1] < -1e-4 && oneN.qd < oneN.q[0] * 0.6 && Math.abs(oneN.q[0] + oneN.q[1] - oneN.qd) < 1e-6;
  const waterOK = Math.abs(hf - blas) / blas < 0.05 && eOne < 0.01 && eDis < 0.01 && balOne < 1e-6 && balBoth < 1e-6 && curveOK && both.qd > one.qd * 1.2 && both.qd < one.qd * 2 && big.qd > one.qd && backOK;
  check(G, 'the pumps and the discharge', waterOK,
    `2 in at 4.5 L/s loses ${hf.toFixed(3)} m in 10 m (Blasius ${blas.toFixed(3)}); one pump ${(one.qd * 1000).toFixed(2)} L/s (pump head = lift + losses within ${(eOne * 100).toFixed(2)} cm), both ${(both.qd * 1000).toFixed(2)} L/s, a 3 in pipe ${(big.qd * 1000).toFixed(2)} L/s; with no check valves ${(-oneN.q[1] * 1000).toFixed(2)} of ${(oneN.q[0] * 1000).toFixed(2)} L/s runs back down the standing pump${waterOK ? '' : ' FAILED'}`);

  // ---------- The pit ----------
  // a steady 2 L/s (less than one pump): the level follows in - out, the alternator swaps the lead each cycle
  const pl = S.plant(base, g0), st = pl.st, h0 = st.h;
  let inV = 0, outV = 0, order = [], wasRun = [false, false];
  for (let t = 0; t < 3000; t++) { pl.step(1, 0.002); inV += 0.002; outV += st.qnet; for (let i = 0; i < 2; i++) { if (st.run[i] && !wasRun[i]) order.push(i); wasRun[i] = st.run[i]; } }
  const massErr = Math.abs((inV - outV) - pl.A * (st.h - h0));
  const alternates = order.length >= 4 && order.every((x, i) => !i || x !== order[i - 1]);
  // 6 L/s (more than one pump, less than two): the lag pump starts at LAG and both stop together at OFF
  const pl2 = S.plant(base, g0), st2 = pl2.st;
  let lagH = null, stopH = null, both2 = false;
  for (let t = 0; t < 1200; t++) {
    const was = st2.run.slice(); pl2.step(1, 0.006);
    if (st2.run[0] && st2.run[1] && !(was[0] && was[1]) && lagH === null) lagH = st2.h;
    if (st2.run[0] && st2.run[1]) both2 = true;
    if (was[0] && was[1] && !st2.run[0] && !st2.run[1] && stopH === null) stopH = st2.h;
  }
  const lagOK = both2 && lagH !== null && lagH >= base.floats.lag - 0.01 && stopH !== null && stopH <= base.floats.off + 0.01;
  // the alarm sounds above ALARM and clears a little below it
  const pl3 = S.plant(base, g0); pl3.st.hoa = ['off', 'off']; let alarmH = null;
  for (let t = 0; t < 3000 && alarmH === null; t++) { pl3.step(1, 0.002); if (pl3.st.alarm) alarmH = pl3.st.h; }
  check(G, 'the pit, floats and alternator', massErr < 1e-6 && alternates && lagOK && alarmH !== null && Math.abs(alarmH - base.floats.alarm) < 0.01,
    `water balance within ${(massErr * 1e6).toFixed(2)} mL over 50 minutes; the lead swapped every cycle (${order.map(i => S.TAGS.pumps[i]).slice(0, 4).join(', ')}...); at 6 L/s the lag pump started at ${lagH === null ? '?' : S.fcm(lagH)} and both stopped at ${stopH === null ? '?' : S.fcm(stopH)}; the alarm at ${alarmH === null ? 'never' : S.fcm(alarmH)}`);

  // ---------- The suggested sump ----------
  const C0 = S.checks(base, ctx), r0 = S.commission(base, ctx), bm = S.bom(base, C0.g);
  const sugOK = C0.ok && r0.pass && base.pit && base.pump === 'sd15' && base.size === '2' && bm.total === bm.rows.reduce((a, r) => a + r.price, 0) && bm.total > 10000 && r0.trace.length === 360;
  check(G, 'suggested sump', sugOK, sugOK ? `passes every check and the hour: one pump ${S.fls(r0.one.qd * 1000)} at ${r0.one.v.toFixed(2)} m/s; the washdown peaked at ${S.fcm(r0.maxN)}, the dump at ${S.fcm(r0.maxD)} (trench at ${S.fcm(r0.inlet)}); starts ${r0.starts.join(' and ')}, at worst ${r0.worst} an hour; ${S.money(bm.total)}`
    : C0.checks.filter(c => !c.ok).map(c => c.text).concat(fails(r0)).join(' | '));
  // on many line layouts (S-patterns, either way round), every other one with the product system drafted first; the
  // product system still passes with the pit in the floor
  const splits = [[3, 2, 2], [3, 4], [4, 3], [2, 3, 2], [2, 2, 3], [2, 2, 2, 1], [1, 2, 2, 2], [3, 3, 1], [1, 3, 3]];
  const zsets = { 2: [[3, 12], [5, 14], [8, 18], [3, 19], [10, 19]], 3: [[3, 10, 17], [5, 12, 17], [2, 9, 19], [4, 11, 18]], 4: [[2, 7, 12, 17], [3, 8, 13, 19]] };
  let nLay = 0, withP = 0; const layBad = [], spots = new Set();
  for (const sp of [7, 8, 9]) for (const split of splits) for (const zs of zsets[split.length]) for (const x0 of [-3, 0, 4]) for (const flip of [1, -1]) {
    const m = []; let dir = flip;
    split.forEach((n, row) => { for (let i = 0; i < n; i++) m.push({ x: dir > 0 ? x0 + i * sp : x0 + (n - 1 - i) * sp + 5, z: zs[row], dir }); dir = -dir; });
    const f = F.norm(Object.assign(clone(f5), { layout: { v: 1, m, r: new Array(6).fill(-1) } }));
    if (!f.layout || !F.validate(f, f.layout).ok) continue;
    const c = S.ctxOf(f); if (!c) { layBad.push('no filler'); continue; }
    const k = c.key + ',' + c.filler.q.dir; if (spots.has(k)) continue; spots.add(k); nLay++;
    if (nLay % 2) { PI.setDraft(f, PI.suggest(PI.ctxOf(f))); withP++; }
    const s = S.suggest(c), C = S.checks(s, c);
    if (!s.pit || !C.ok) { layBad.push(`trench from ${c.start}: ${s.pit ? C.checks.filter(x => !x.ok).map(x => x.text).join('; ') : 'no pit'}`); continue; }
    const r = S.commission(s, c); if (!r.pass) { layBad.push(`trench from ${c.start}, test: ${fails(r).join('; ')}`); continue; }
    if (PI.draft(f)) { S.setDraft(f, s); S.saveTest(f, r); S.install(f, c); const pk = PI.checks(PI.draft(f), PI.ctxOf(f)); if (!pk.ok) layBad.push(`the product system with the pit at ${s.pit.x}, ${s.pit.z}: ${pk.checks.filter(x => !x.ok).map(x => x.text).join('; ')}`); }
  }
  check(G, 'suggestion on other layouts', nLay >= 20 && withP >= 10 && !layBad.length, layBad.length ? `${layBad.length} of ${nLay}: ${layBad.slice(0, 2).join(' | ')}` : `${nLay} lines laid out differently (${withP} with the product system planned first): the suggestion passes every check and the hour on each, and the product system still fits`);

  // ---------- Beginner sumps ----------
  const sz = o => S.normSys(Object.assign(clone(base), o));
  const fl = o => Object.assign({}, base.floats, o);
  const R = ctx.start, H0 = F.HALL;
  // the far spot: the first clear place with a trench over 30 m (its inlet comes in 40 cm or more below the floor)
  let far = null;
  for (let x = H0.x0 + 1; x < H0.x1 - 1 && !far; x += 1) for (let z = H0.z0 + 1; z < H0.z1 - 1 && !far; z += 1) {
    const s = sz({ pit: { model: 'sp10', x, z } }), C = S.checks(s, ctx);
    if (C.g.trench && C.g.trench.len > 30 && C.checks.filter(c => !c.ok).every(c => c.id === 'floats')) far = s;
  }
  // a trench route through a machine; a discharge route through the compressor room
  let tHit = null, dHit = null;
  for (let x = R[0] - 6; x <= R[0] + 6 && !tHit; x += 0.5) for (let z = R[1] - 6; z <= R[1] + 6 && !tHit; z += 0.5) {
    const s = sz({ pit: { model: 'sp12', x, z } }), g = S.geom(s, ctx);
    if (!g.pit || g.trench.hit || g.trench.of < 2 || S.checks(s, ctx).checks.some(c => !c.ok)) continue;
    for (let i = 0; i < g.trench.of; i++) if (S.geom(Object.assign({}, s, { tpick: i }), ctx).trench.hit) { tHit = Object.assign({}, s, { tpick: i }); break; }
  }
  for (let x = H0.comp.x0 - 1; x <= H0.x1 - 1.5 && !dHit; x += 0.5) for (let z = H0.comp.z1 + 1.5; z <= H0.comp.z1 + 6 && !dHit; z += 0.5) {
    const s = sz({ pit: { model: 'sp12', x, z } }), g = S.geom(s, ctx);
    if (!g.pit || g.disch.hit) continue;
    for (let i = 0; i < g.disch.of; i++) { const g2 = S.geom(Object.assign({}, s, { pick: i }), ctx); if (/compressor room/.test(g2.disch.hit || '')) { dHit = Object.assign({}, s, { pick: i }); break; } }
  }
  const fillerAt = ctx.filler.q, onFiller = sz({ pit: { model: 'sp12', x: Math.round((fillerAt.x + 2.5 * fillerAt.dir) * 2) / 2, z: fillerAt.z } });
  const lessons = [
    ['a small pump: one can\'t keep up with the washdown', sz({ pump: 'sd07' }), /During the washdown the water reached LAG/],
    ['a big pump in a 2 in pipe: too fast', sz({ pump: 'sd30' }), /over 2\.4 m\/s/],
    ['a 1½ in pipe: too fast, the checks slam', sz({ size: '1.5' }), /over 2\.4 m\/s/],
    ['a 4 in pipe on small pumps: too slow, grit settles', sz({ pump: 'sd07', size: '4' }), /grit and broken glass settle/],
    ['a well pump in a drain sump', sz({ pump: 'sub4', floats: { off: 0.9, lead: 1.0, lag: 1.2, alarm: 1.4 } }), /fine intake screen/],
    ['no check valves: the water goes round', sz({ check: 'none' }), /runs straight back down through P-302/],
    ['spring wafer check valves', sz({ check: 'wafer' }), /hang on their springs/],
    ['no isolation valves', sz({ iso: 'none' }), /can't pull a pump/],
    ['the valves down in the pit', sz({ valves: 'pit' }), /permit-required confined space/],
    ['no guide rails', sz({ rails: 0 }), /No guide rails/],
    ['floats in the wrong order', sz({ floats: fl({ lag: 0.7 }) }), /go up in order/],
    ['floats 5 cm apart', sz({ floats: fl({ lag: 0.85 }) }), /at least 10 cm apart/],
    ['OFF under the motor', sz({ pump: 'sd30', size: '3', floats: fl({ off: 0.3 }) }), /raise OFF/],
    ['ALARM above where the trench comes in', sz({ floats: fl({ alarm: 1.7 }) }), /too close to where the trench comes in/],
    ['a small pit with the floats close: too many starts', sz({ pit: Object.assign({}, base.pit, { model: 'sp10' }), floats: fl({ lead: 0.5 }) }), /start \d+ times an hour/],
    ['small pumps in a small pit: the dump backs up the trench', sz({ pit: Object.assign({}, base.pit, { model: 'sp10' }), pump: 'sd07', size: '1.5' }), /the trench backed up/],
    ['the pit under the filler', onFiller, /SP-301 is on the Filler/],
    ['the pit far from the filler: the trench comes in deep', far, /too close to where the trench comes in/],
    ['the trench through a machine', tHit, /The trench from the filler runs into/],
    ['the discharge through the compressor room', dHit, /DR-301 runs into the compressor room/],
    ['swing check valves pass', sz({ check: 'swing' }), null],
    ['a 3 in pipe passes', sz({ size: '3' }), null],
    ['a big pit passes', sz({ pit: Object.assign({}, base.pit, { model: 'sp15' }) }), null]];
  const lesBad = [];
  for (const [name, s, why] of lessons) {
    if (!s) { lesBad.push(name + ': no such spot found'); continue; }
    const r = S.commission(s, ctx), f = fails(r);
    if (why ? r.pass || !f.some(t => why.test(t)) : !r.pass) lesBad.push(`${name}: ${r.pass ? 'passed' : f.join('; ')}`);
  }
  check(G, 'beginner sumps', !lesBad.length, lesBad.length ? lesBad.join(' | ') : `${lessons.length} sumps pass or fail for the right reason (the far pit's trench is ${far.pit && S.geom(far, ctx).trench.len.toFixed(0)} m long)`);

  // ---------- On the line ----------
  const runLine = (f, secs, hook) => {
    P.seed(11);
    const M = F.machines(f);
    for (const m of M) { m.plc = new P.PLC(); m.plc.load(m.good); m.loto = { power: true }; }
    for (let i = 0; i < secs * 100; i++) {
      const t = i / 100;
      if (hook) hook(t, M);
      for (const x of M) { x.sim.startHeld = t > 0.5 && t < 0.8; x.sim.resetHeld = false; }
      for (const x of M) { x.plc.setInputs(FL.elecIn(x, x.sim.inputs(), 0.01)); x.plc.setAnalog(P.lx.ai(x.sim)); x.plc.scan(10); x.sim.applyOutputs(FL.elecOut(x, x.plc.out())); x.sim.setAO(x.plc.AO); x.sim.step(0.01); }
      for (const x of M) x.sim.events.length = 0;
    }
    return { M, sump: M[0].line.sump || null, cnt: BT.counters(M[6]) };
  };
  const inServ = () => { const f = job('500'), c = S.ctxOf(f), s = S.suggest(c); S.setDraft(f, s); S.saveTest(f, S.commission(s, c)); S.install(f, c); return F.norm(clone(f)); };
  const fS = inServ(), plain = runLine(F.norm(clone(job('500'))), 200);
  let h1 = null;
  const lined = runLine(fS, 200, (t, M) => { const r = M[0].line.sump; if (r && Math.abs(t - 100) < 0.005) { h1 = r.st.h; M[0].line.toDrain = 50; } });
  const sp = lined.sump, rose = sp && h1 !== null && sp.st.h - h1 > 0.04;
  const lineOK = !!sp && !plain.sump && lined.cnt.a === plain.cnt.a && !lined.M[0].line.toDrain && rose;
  check(G, 'a line with your sump', lineOK, `sump on the line: ${!!sp}; ${lined.cnt.a} good cases (without it ${plain.cnt.a}); 50 L down the trench raised the pit ${sp && h1 !== null ? S.fcm(sp.st.h - h1) : '?'}; ${sp ? sp.summary() : ''}`);
  // the runtime with a stand-in line (fast): both pumps Off and the hose on; silence; back to Auto; a pump in Hand
  const ctxS = S.ctxOf(fS), sysS = S.installed(fS);
  const standIn = () => ({ toDrain: 0, product: { toDrain: 0 }, stations: [{ type: 'filler', events: [] }] });
  const runRt = (secs, hook) => { const rt = S.runtime(sysS, ctxS), L = standIn(); for (let i = 0; i < secs * 10; i++) { const t = i / 10; if (hook) hook(t, rt, L); rt.step(0.1, L); } return { rt, ev: L.stations[0].events }; };
  let hornAt = null, quiet = null;
  const offRun = runRt(1600, (t, rt) => {
    if (Math.abs(t - 1) < 0.05) { rt.hoseToggle(); rt.cycleHOA('P-301'); rt.cycleHOA('P-302'); }
    if (rt.horn && hornAt === null) hornAt = t;
    if (Math.abs(t - 1150) < 0.05) quiet = rt.silence() && !rt.horn;
    if (Math.abs(t - 1200) < 0.05) { rt.cycleHOA('P-301'); rt.cycleHOA('P-301'); rt.cycleHOA('P-302'); rt.cycleHOA('P-302'); }
  });
  const nAlarm = offRun.ev.filter(e => /sump alarm/.test(e)).length, back = offRun.rt.st.h < sysS.floats.lead + 0.01 && !offRun.rt.st.alarm;
  const handRun = runRt(900, (t, rt) => { if (Math.abs(t - 1) < 0.05) { rt.cycleHOA('P-301'); rt.cycleHOA('P-301'); } });
  const nTrip = handRun.ev.filter(e => /P-301 tripped/.test(e)).length, rd = handRun.rt.read('P-301'), lv = handRun.rt.read('SP-301');
  check(G, 'on the line: the alarm, Hand and the thermal trip', nAlarm === 1 && hornAt !== null && quiet && back && nTrip === 1 && rd.hoa === 'hand' && lv.level < sysS.floats.off,
    `both pumps Off with the hose on: the alarm after ${hornAt === null ? 'never' : Math.round(hornAt / 60) + ' min'} (said ${nAlarm} time${nAlarm === 1 ? '' : 's'}), silenced ${!!quiet}, back to ${S.fcm(offRun.rt.st.h)} on Auto; P-301 in Hand pumped the pit to ${S.fcm(lv.level)} and tripped (said ${nTrip} time${nTrip === 1 ? '' : 's'})`);

  // ---------- The HUD row ----------
  const fH = job('500'), cH = S.ctxOf(fH), rows = [];
  rows.push(S.row(fH)[1]);
  S.setDraft(fH, base); rows.push(S.row(fH)[1]);
  const bad1 = sz({ pump: 'sd07' }); S.setDraft(fH, bad1); S.saveTest(fH, S.commission(bad1, cH)); rows.push(S.row(fH)[1]);
  S.setDraft(fH, base); S.saveTest(fH, S.commission(base, cH)); rows.push(S.row(fH)[1]);
  S.install(fH, cH); rows.push(S.row(fH)[1]);
  S.setDraft(fH, sz({ check: 'swing' })); rows.push(S.row(fH)[1]);
  const want = [/^Not built yet/, /^Planned, not tested yet/, /^Planned, failed/, /^Passed its sump test/, /^In service$/, /^In service, changes planned/];
  const rowsOK = rows.every((t, i) => want[i].test(t));
  // the filler moves 1 m: out of service until it is tested again; the palletizer moves: still in service
  const fM = clone(fH); S.setDraft(fM, base);
  const iF = F.catalog(fM).findIndex(c => c.type === 'filler'), iP = F.catalog(fM).findIndex(c => c.type === 'palletizer');
  const moved = clone(fM); moved.layout.m[iF].x += 1; moved.plan = moved.layout;
  const movedOK = F.validate(moved, moved.layout).ok, rowMoved = S.row(F.norm(clone(moved)))[1], svcMoved = S.inService(F.norm(clone(moved)));
  let rowPal = null;
  for (const dx of [1, -1, 2, -2]) { const o = clone(fM); o.layout.m[iP].x += dx; o.plan = o.layout; if (F.validate(o, o.layout).ok) { rowPal = S.row(F.norm(clone(o)))[1]; break; } }
  const Mo = F.machines(F.norm(clone(moved)));
  check(G, 'the HUD row and a moved filler', rowsOK && movedOK && /test the sump again/.test(rowMoved) && !svcMoved && !Mo[0].line.sump && rowPal === 'In service',
    rowsOK ? `${rows.join(' / ')}; the filler 1 m along: "${rowMoved}"; the palletizer moved: "${rowPal}"` : 'rows: ' + rows.join(' / '));
  // the product system: its suggestion keeps off the pit in the floor, and equipment on the pit fails
  const fP = clone(fH); S.setDraft(fP, base); S.install(fP, S.ctxOf(fP));
  const pc = PI.ctxOf(fP), pS = PI.suggest(pc), pOK = PI.checks(pS, pc).ok;
  const onPit = clone(pS); const pump = onPit.eq.find(e => e.kind === 'pump'); pump.x = base.pit.x; pump.z = base.pit.z;
  const pBad = PI.checks(onPit, pc), pHit = !pBad.ok && pBad.checks.some(c => !c.ok && /sump pit SP-301/.test(c.text));
  check(G, 'the product system and the pit', pOK && pHit, `the product suggestion with the pit in the floor passes: ${pOK}; ${pump.id} moved onto the pit: ${pHit ? pBad.checks.find(c => !c.ok && /sump pit/.test(c.text)).text : 'NOT CAUGHT'}`);
};
