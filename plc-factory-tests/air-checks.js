// Checks on your compressed air (step 6 Part 3b, plc-factory/js/air.js), without the 3D game:
//  - the catalog: 5 compressors (load/unload screws, a VSD, an oil-free scroll, a shop piston at 50% duty), receivers,
//    drains, dryers, the room's filters, 11 parts for the pipes, the air each machine uses, and the pipe sizes
//  - a saved system is cleaned up the same way every time (bad tags, models, settings, positions, tees to nowhere and in a
//    circle, too many runs or parts), and the save round trip keeps the draft, what is in service and the air test
//  - the flow model: Atlas Copco's pressure drop formula, flow balance at every joint, a ring main, a shut valve, and the
//    filter-regulators holding their setting while they get enough
//  - the compressor room: the receiver's pressure follows dp/dt = (in - out) x atm / V, load/unload, start/stop, the VSD,
//    the screw's run-on timer, the piston's thermal trip, the leaks
//  - the suggested system passes every check and the air test for each bottle size and rate, and on many line layouts
//  - 30 beginner systems (a piston compressor, no receiver, no dryer, no regulator, a valve out of reach, oil at the
//    rinser, a lubricator, a 20 mm header, a dryer too small, a compressor set too low...) pass or fail, each for the right reason
//  - on the line: each machine's air, a shut valve (said once), the plant short of air (said once, not for every machine),
//    the HUD row through planned, tested and in service, a line on your air making what it makes on the rented compressor,
//    a compressor switched off, a moved machine, and an air-operated pump in the product system on your air
'use strict';

module.exports = function airChecks(P, check) {
  const G = 'air', F = P.FACTORY, A = P.AIR, PI = P.PIPE, BT = P.BOTTLE, FL = P.faults;
  if (!A) { check(G, 'air.js loaded', false, 'P.AIR is missing'); return; }
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b), clone = o => JSON.parse(JSON.stringify(o));
  const job = (size, rate, extra) => { const f = F.norm(Object.assign({ v: 1, name: 'T', product: 'bottles', size: size || '500', rate: rate || 480 }, extra || {})); f.layout = F.suggest(f); f.plan = f.layout; return f; };
  const f5 = job('500'), ctx = A.ctxOf(f5), base = A.suggest(ctx);
  const drop = (s, to) => s.runs.find(r => r.b && r.b.to === to);
  const part = (s, id) => s.runs.flatMap(r => r.parts).find(p => p.id === id);
  const r3 = v => Math.round(v * 1000) / 1000;

  // ---------- The catalog ----------
  const bad = [];
  for (const [k, d] of Object.entries(A.COMPS)) {
    if (!(d.kw > 0 && d.fad > 0 && d.price > 0 && d.starts > 0) || !d.name || !d.spec || !d.teaches || !d.fits || !A.COMP_KINDS[d.kind] || !['lu', 'ss', 'vsd'].includes(d.ctl)) bad.push(k);
    if (d.ctl === 'vsd' && !(d.min > 0 && d.min < d.fad)) bad.push(k + ' range');
  }
  const RV = Object.values(A.RECVS), recvUp = RV.every((r, i) => !i || (r.L > RV[i - 1].L && r.price > RV[i - 1].price));
  for (const [k, d] of Object.entries(A.DRYERS)) if (!(d.rated > 0 && d.dp > 0 && d.price > 0 && d.pdp && d.teaches)) bad.push(k);
  for (const [k, d] of Object.entries(A.PARTS)) {
    if (!(d.price > 0 && d.teaches && /^[A-Z]+$/.test(d.tag) && ['valve', 'inline', 'instr'].includes(d.cat))) bad.push(k);
    if (d.cat !== 'instr' && !(d.dp > 0 && d.at > 0)) bad.push(k + ' loss');
  }
  for (const [k, u] of Object.entries(A.USE)) if (!(u.bleed > 0 && u.what && u.pulses.length && u.pulses.every(([o, q]) => u.out[o] === q || (u.act && u.act({ cutT: 0.1 }) === q && u.act({ cutT: 0 }) === 0)))) bad.push(k + ' air'); // (the coil line's die: its air isn't tied to an output)
  const sizesUp = A.SIZE_IDS.every((s, i) => !i || (A.SIZES[s].id > A.SIZES[A.SIZE_IDS[i - 1]].id && A.SIZES[s].m > A.SIZES[A.SIZE_IDS[i - 1]].m));
  const oilFree = Object.keys(A.COMPS).filter(k => !A.COMPS[k].oil).join(), duty = Object.keys(A.COMPS).filter(k => A.COMPS[k].duty).map(k => k + ' ' + A.COMPS[k].duty).join();
  check(G, 'parts catalog', !bad.length && Object.keys(A.COMPS).length === 5 && RV.length === 4 && recvUp && Object.keys(A.DRAINS).length === 3 && Object.keys(A.DRYERS).length === 3
    && Object.keys(A.RFILT).length === 2 && Object.keys(A.PARTS).length === 11 && Object.keys(A.USE).sort().join() === 'bagger,blabeler,capper,casepacker,checkw,coil,erector,fillcap,filler,filter,inspect,labeler,loader,mixer,paint,press,rinser,sealer,unscrambler,weigher,weld,wrapper'
    && sizesUp && oilFree === 'scroll' && duty === 'piston 0.5' && A.DRYERS.des30.purge > 0 && A.MIN_OK === 5 && A.SET_FR === 5.5,
  bad.length ? 'bad: ' + bad.join(', ') : `5 compressors (oil-free: ${oilFree}; ${duty} duty), 4 receivers, 3 drains, 3 dryers, 2 room filters, ${Object.keys(A.PARTS).length} parts, the air of ${Object.keys(A.USE).length} machine types (the monoblock and the checkweigher too), 4 pipe sizes`);

  // ---------- A saved system is cleaned up ----------
  const junk = { v: 9, pads: {
    'C-1': { model: 'scr7', set: 12 },               // set out of range: back to 7.5
    'C-2': { model: 'turbo', set: 7 },                // no such compressor
    'R-1': { model: 'r500', drain: 'magic' },         // no such drain: a manual one
    'D-1': { model: 'nope', gp: 1 } },                // no such dryer; the filter stays
  runs: [
    { id: 'CA-201', a: { to: 'room' }, b: { to: 'capper' }, size: 7, pick: 12, parts: [
      { id: 'HV-201', kind: 'ball', s: 30, open: 3 },  // open
      { id: 'HV-202', kind: 'ball', s: 31, open: 0 },  // stays shut
      { id: 'FR-201', kind: 'fr', s: 30.5, set: 12 },  // back to 5.5
      { id: 'PSL-201', kind: 'psl', s: 2, set: 'x' },  // 4.5
      { id: 'FR-202', kind: 'ball', s: 3 },            // the tag doesn't fit the kind
      { id: 'XX-201', kind: 'warp', s: 3 },            // no such part
      { id: 'PI-201', kind: 'pi', s: -1 },             // no position
      { id: 'HV-201', kind: 'ball', s: 4 }] },         // the same tag twice
    { id: 'CA-201', a: { to: 'room' }, b: null },       // the same run twice
    { id: 'CA-7', a: null, b: null },                   // a bad tag
    { id: 'C-1', a: null, b: null },                    // a pad's tag
    { id: 'CA-203', a: { run: 'CA-299', s: 1 }, b: { to: 'nowhere' } },  // a tee onto a run that isn't there; not a user
    { id: 'CA-204', a: { run: 'CA-205', s: 1 }, b: { to: 'filler' } },   // two tees on each other, in a circle
    { id: 'CA-205', a: { run: 'CA-204', s: 2 }, b: { to: 'rinser' } },
    { id: 'CA-206', a: { run: 'CA-206', s: 1 }, b: { to: 'P-101' } },    // a tee on itself; an air-operated pump is a user
    'junk'] };
  const want = { v: 1, pads: { 'C-1': { model: 'scr7', set: 7.5 }, 'C-2': null, 'R-1': { model: 'r500', drain: 'manual' }, 'D-1': { model: null, gp: 1, coal: 0 } },
    runs: [
      { id: 'CA-201', a: { to: 'room' }, b: { to: 'capper' }, size: '25', pick: -1, parts: [
        { id: 'PSL-201', kind: 'psl', s: 2, set: 4.5 }, { id: 'HV-201', kind: 'ball', s: 30, open: 1 }, { id: 'FR-201', kind: 'fr', s: 30.5, set: 5.5 }, { id: 'HV-202', kind: 'ball', s: 31, open: 0 }] },
      { id: 'CA-203', a: null, b: null, size: '25', pick: -1, parts: [] },
      { id: 'CA-204', a: null, b: { to: 'filler' }, size: '25', pick: -1, parts: [] },     // the circle is cut at CA-204
      { id: 'CA-205', a: { run: 'CA-204', s: 2 }, b: { to: 'rinser' }, size: '25', pick: -1, parts: [] },
      { id: 'CA-206', a: null, b: { to: 'P-101' }, size: '25', pick: -1, parts: [] }] };
  const nj = A.normSys(junk);
  const many = A.normSys({ runs: Array.from({ length: 40 }, (_, i) => ({ id: 'CA-' + (201 + i), parts: Array.from({ length: 15 }, (_, k) => ({ id: 'PI-' + (201 + i * 15 + k), kind: 'pi', s: k })) })) });
  const fs = clone(f5); A.setDraft(fs, base); A.saveTest(fs, { pass: true, at: 5, key: 'k', sz: '500' }); fs.pipes.air.installed = clone(base); fs.pipes.air.at = ctx.spot; fs.pipes.air.junk = 1;
  const round = F.norm(clone(fs)), bad1 = F.norm(Object.assign(clone(f5), { pipes: { air: { draft: 'x', installed: { runs: 5 }, test: { pass: 1 } } } }));
  const cleanOK = eq(nj, want) && eq(A.normSys(nj), nj) && eq(A.normSys(base), base) && A.normSys(null) === null && A.normSys('x') === null
    && many.runs.length === A.MAX.runs && many.runs.every(r => r.parts.length === A.MAX.parts)
    && eq(round.pipes.air, { draft: base, installed: base, at: ctx.spot, test: { pass: true, at: 5, key: 'k', sz: '500' } })
    && eq(bad1.pipes, { air: { installed: A.empty() } }) && eq(F.norm(Object.assign(clone(f5), { pipes: { air: 'x' } })).pipes, {});
  check(G, 'saved system clean-up', cleanOK, cleanOK ? `bad tags, models, settings, positions and ends fixed or dropped; tees to nowhere and in a circle cut loose; at most ${A.MAX.runs} runs of ${A.MAX.parts} parts; a save round trip keeps it`
    : 'got ' + JSON.stringify(nj).slice(0, 500) + ' / ' + JSON.stringify(bad1.pipes));

  // ---------- The flow model ----------
  // the formula on one pipe: 40 mm (36 mm inside), 100 m, 20 L/s, 7 bar gauge (8 bar absolute)
  const one = { nodes: [{ i: 0, fixed: true }, { i: 1 }], links: [{ type: 'pipe', a: 0, b: 1, c: 450 * 100 / Math.pow(36, 5) }] };
  const dp1 = -A.solve(one, new Float64Array([0, 20]), null, 8).H[1], dpHand = 450 * Math.pow(20, 1.85) * 100 / (Math.pow(36, 5) * 8);
  const g0 = A.geom(base, ctx), net = A.network(base, g0, ctx), p1 = 8.0;
  const dem = new Float64Array(net.nodes.length); for (const u of ctx.users) dem[net.userNode[u.id]] = 5;
  const balance = (nt, sol, d) => { let w = 0; for (const nd of nt.nodes) { if (nd.fixed) continue; let q = -(d[nd.i] || 0); nt.links.forEach((l, k) => { if (l.a === nd.i) q -= sol.Q[k]; if (l.b === nd.i) q += sol.Q[k]; }); w = Math.max(w, Math.abs(q)); } return w; };
  const lawErr = (nt, sol) => {
    let w = 0, n = 0;
    nt.links.forEach((l, k) => {
      const q = sol.Q[k]; if (Math.abs(q) < 0.05) return;
      const want2 = l.type === 'pipe' ? 450 * Math.pow(Math.abs(q), 1.85) * l.leq / (Math.pow(l.d, 5) * p1) : l.K * q * q, got = (sol.H[l.a] - sol.H[l.b]) * Math.sign(q);
      w = Math.max(w, Math.abs(got - want2) / Math.max(want2, 1e-6)); n++;
    });
    return { w, n };
  };
  const sol = A.solve(net, dem, null, p1), law1 = lawErr(net, sol);
  let outQ = 0; net.links.forEach((l, k) => { if (l.a === 0) outQ += sol.Q[k]; if (l.b === 0) outQ -= sol.Q[k]; });
  // a ring main: a pipe between the unscrambler's drop and the filler's, overhead
  const ring = clone(base); ring.runs.push({ id: 'CA-299', a: { run: 'CA-202', s: 3 }, b: { run: 'CA-206', s: 3 }, size: '25', pick: -1, parts: [] });
  const rs = A.normSys(ring), net2 = A.network(rs, A.geom(rs, ctx), ctx), dem2 = new Float64Array(net2.nodes.length); for (const u of ctx.users) dem2[net2.userNode[u.id]] = 5;
  const sol2 = A.solve(net2, dem2, null, p1), law2 = lawErr(net2, sol2), kRing = net2.links.findIndex(l => l.run === 'CA-299');
  // HV-206 shut: the filler has no air, the others do
  const sol3 = A.solve(net, dem, { 'HV-206': true }, p1), up3 = A.userP(net, sol3, A.userOf(ctx, 'filler'), 7);
  // the regulators hold 5.5 bar while they get enough; with too little coming in they pass what they get
  const at7 = ctx.users.map(u => A.userP(net, sol, u, 7.0).p), at56 = ctx.users.map(u => A.userP(net, sol, u, 5.6).p);
  const flowOK = Math.abs(dp1 - dpHand) < 1e-6 && Math.abs(dp1 - 0.0237) < 0.001 && balance(net, sol, dem) < 1e-6 && law1.n > 10 && law1.w < 0.01 && Math.abs(outQ - 5 * ctx.users.length) < 1e-6
    && balance(net2, sol2, dem2) < 1e-6 && law2.w < 0.01 && Math.abs(sol2.Q[kRing]) > 0.01
    && sol3.H[net.userNode.filler] === -Infinity && up3.shut && up3.p === 0 && ctx.users.filter(u => u.id !== 'filler').every(u => sol3.H[net.userNode[u.id]] > -1)
    && at7.every(p => p >= 5.4 && p <= 5.5 + 1e-9) && at56.every(p => p < 5.5 && p > 5.2);
  check(G, 'flow model', flowOK, `one pipe loses ${dp1.toFixed(4)} bar (${dpHand.toFixed(4)} by hand); flow balances at every joint; ${law1.n} links within ${(law1.w * 100).toFixed(2)}% of the formula; a ring main carries ${Math.abs(sol2.Q[kRing]).toFixed(2)} L/s; `
    + `HV-206 shut leaves the filler with ${up3.p} bar; the regulators give ${Math.min(...at7).toFixed(2)}-${Math.max(...at7).toFixed(2)} bar from 7 bar, ${Math.min(...at56).toFixed(2)}-${Math.max(...at56).toFixed(2)} from 5.6`);

  // ---------- The compressor room ----------
  const room = (pads, demand, secs, hook) => {
    const s = A.normSys(Object.assign(A.empty(), { pads })), pl = A.plant(s, A.geom(s, ctx)), log = { lo: 99, hi: 0, st: new Set() };
    for (let k = 0; k < secs * 10; k++) { const t = k / 10; if (hook) hook(t, pl); pl.step(0.1, typeof demand === 'function' ? demand(t) : demand); if (t > 60) { log.lo = Math.min(log.lo, pl.p); log.hi = Math.max(log.hi, pl.p); } log.st.add(pl.cs.map(c => c.state).join()); }
    return { pl, log };
  };
  const R500 = { model: 'r500', drain: 'zero' };
  // the receiver: dp/dt = (in - out) x atm / V
  const rA = A.plant(A.normSys(Object.assign(A.empty(), { pads: { 'C-1': { model: 'scr7', set: 7.5 }, 'R-1': R500 } })), { runs: {} }), pA0 = rA.p; rA.step(1, 12);
  const dpdt = rA.p - pA0, dpWant = -12 * A.PA / rA.V;
  const lu = room({ 'C-1': { model: 'scr7', set: 7.5 }, 'R-1': R500 }, 12, 900), c1 = lu.pl.cs[0];
  // the screw unloaded for 6 minutes stops its motor, and starts again on low pressure
  let offAt = null, startAt = null;
  const ro = room({ 'C-1': { model: 'scr7', set: 7.5 }, 'R-1': R500 }, t => (t < 400 ? 0.3 : 12), 600, (t, pl) => { const c = pl.cs[0]; if (offAt === null && c.state === 'off') offAt = t; if (offAt !== null && startAt === null && c.state === 'load') startAt = t; });
  const ss = room({ 'C-1': { model: 'scroll', set: 7.5 }, 'R-1': { model: 'r1000', drain: 'zero' } }, 6, 900);
  const vs = room({ 'C-1': { model: 'vsd15', set: 7.5 }, 'R-1': R500 }, 25, 600), vsLow = room({ 'C-1': { model: 'vsd15', set: 7.5 }, 'R-1': R500 }, 6, 900);
  const pi = room({ 'C-1': { model: 'piston', set: 7.5 }, 'R-1': { model: 'r270', drain: 'zero' } }, 6, 1200), piTrip = pi.pl.events.filter(e => e.k === 'trip').length;
  const off = room({ 'C-1': { model: 'scr7', set: 7.5 }, 'R-1': R500 }, 12, 120, (t, pl) => { if (t === 0) pl.cs[0].mode = 'off'; });
  // the leaks: a little at every joint
  let lk = A.LEAK.room; for (const r of base.runs) { const gr = g0.runs[r.id]; lk += gr.bends.length * A.LEAK.bend + r.parts.length * A.LEAK.part; for (const k of ['a', 'b']) lk += r[k] && r[k].run ? A.LEAK.tee : r[k] ? A.LEAK.end : 0; }
  const roomOK = Math.abs(dpdt - dpWant) < 1e-9 && lu.log.lo > c1.cutIn - 0.15 && lu.log.hi < c1.set + 0.05 && c1.loads >= 8 && c1.starts === 0
    && offAt >= 355 && offAt < 400 && startAt > 400 && ro.pl.cs[0].starts === 1
    && ss.log.lo > 6.35 && ss.log.hi < 7.55 && ss.pl.cs[0].starts >= 2 && vs.log.lo > 7.0 && vs.log.hi < 7.4 && vs.log.st.has('run') && vsLow.log.st.has('unload') && vsLow.log.lo > 6.8
    && piTrip >= 1 && [...pi.log.st].some(x => x === 'trip') && off.pl.p < 7.5 - 2 && off.pl.cs[0].q === 0 && Math.abs(A.leaks(base, g0) - lk) < 1e-9 && lk > 0.5 && lk < 2;
  check(G, 'the compressor room', roomOK, `the receiver falls ${(-dpdt).toFixed(4)} bar in 1 s at 12 L/s (${(-dpWant).toFixed(4)} from dp/dt); a screw at 12 L/s holds ${lu.log.lo.toFixed(2)}-${lu.log.hi.toFixed(2)} bar, ${c1.loads} loads in 15 minutes; `
    + `unloaded it stops at ${offAt === null ? '?' : Math.round(offAt)} s and starts again at ${startAt === null ? '?' : Math.round(startAt)} s; the scroll starts ${ss.pl.cs[0].starts} times; the VSD holds ${vs.log.lo.toFixed(2)}-${vs.log.hi.toFixed(2)} bar; `
    + `the piston trips ${piTrip} times in 20 minutes at 75% of its air; switched off, the receiver falls to ${off.pl.p.toFixed(2)} bar in 2 minutes; leaks ${lk.toFixed(2)} L/s`);

  // ---------- The suggested system ----------
  const sugBad = [], picks = [];
  for (const [size, rate] of [['500', 300], ['500', 480], ['1000', 480], ['both', 480], ['1000', 720], ['both', 960]]) {
    const f = job(size, rate), c = A.ctxOf(f), s = A.suggest(c), C = A.checks(s, c), r = A.commission(s, c);
    picks.push(`${size}/${rate} ${s.pads['C-1'].model}`);
    if (!C.ok) sugBad.push(`${size}/${rate}: ` + C.checks.filter(x => !x.ok).map(x => x.text).join('; '));
    else if (!r.pass) sugBad.push(`${size}/${rate} test: ` + r.lines.filter(x => !x.pass).map(x => x.text).join('; '));
    else if (r.sz !== c.sizes.join() || r.users.length !== 6 || r.trace.length !== 300) sugBad.push(`${size}/${rate}: ${r.sz} ${r.users.length} users ${r.trace.length} trace points`);
  }
  const ids = base.runs.map(r => r.id).concat(base.runs.flatMap(r => r.parts.map(p => p.id))).sort().join();
  const bm = A.bom(base, g0), rT = A.commission(base, ctx);
  check(G, 'suggested system', !sugBad.length && ids === 'CA-201,CA-202,CA-203,CA-204,CA-205,CA-206,F-201,F-202,F-203,FR-201,FR-202,FR-203,FR-204,FR-205,FR-206,HV-201,HV-202,HV-203,HV-204,HV-205,HV-206,PT-201'
    && bm.total === bm.rows.reduce((a, r) => a + r.price, 0) && bm.total > 15000 && rT.pass && rT.dpAvg <= 0.1 && picks.join().includes('both/960 scr11'),
  sugBad.length ? sugBad.join(' | ') : `passes every check and the air test at ${picks.length} sizes and rates (${picks.join(', ')}); the lowest machine ${Math.min(...rT.users.map(u => u.min)).toFixed(2)} bar, the header loses ${rT.dpAvg.toFixed(3)} bar; ${A.money(bm.total)}`);
  // on many different line layouts (S-patterns, either way round)
  const splits = [[3, 2, 2], [3, 4], [4, 3], [2, 3, 2], [2, 2, 3], [2, 2, 2, 1], [1, 2, 2, 2], [3, 3, 1], [1, 3, 3]];
  const zsets = { 2: [[3, 12], [5, 14], [8, 18], [3, 19], [10, 19]], 3: [[3, 10, 17], [5, 12, 17], [2, 9, 19], [4, 11, 18]], 4: [[2, 7, 12, 17], [3, 8, 13, 19]] };
  let nLay = 0; const layBad = [], spots = new Set();
  for (const sp of [7, 8, 9]) for (const split of splits) for (const zs of zsets[split.length]) for (const x0 of [-3, 0, 4]) for (const flip of [1, -1]) {
    const m = []; let dir = flip;
    split.forEach((n, row) => { for (let i = 0; i < n; i++) m.push({ x: dir > 0 ? x0 + i * sp : x0 + (n - 1 - i) * sp + 5, z: zs[row], dir }); dir = -dir; });
    const f = F.norm(Object.assign(clone(f5), { layout: { v: 1, m, r: new Array(6).fill(-1) } }));
    if (!f.layout || !F.validate(f, f.layout).ok) continue;
    const c = A.ctxOf(f); if (!c || c.users.length !== 6) { layBad.push('no users'); continue; }
    if (spots.has(c.spot)) continue; spots.add(c.spot); nLay++;
    const s = A.suggest(c), C = A.checks(s, c);
    if (!C.ok) { layBad.push(`layout ${nLay}: ${C.checks.filter(x => !x.ok).map(x => x.text).join('; ')}`); continue; }
    const r = A.commission(s, c); if (!r.pass) layBad.push(`layout ${nLay}, test: ${r.lines.filter(x => !x.pass).map(x => x.text).join('; ')}`);
  }
  check(G, 'suggestion on other layouts', nLay >= 40 && !layBad.length, layBad.length ? `${layBad.length} of ${nLay}: ${layBad.slice(0, 2).join(' | ')}` : `${nLay} lines laid out differently: the suggestion passes every check and the air test on each`);

  // ---------- The lessons ----------
  const pads = (s, o) => { Object.assign(s.pads, o); return s; };
  const without = (s, to, kind) => { const r = drop(s, to); r.parts = r.parts.filter(p => p.kind !== kind); return s; };
  const after = (s, to, kind, id, dd) => { const r = drop(s, to), q = r.parts.find(p => p.kind === 'fr'); r.parts.push({ id, kind, d: r3(q.d - dd) }); return s; }; // dd below the regulator
  // [name, change, passes?, what a failing line (or a note) must say]
  const lessons = [
    ['a shop piston compressor', s => pads(s, { 'C-1': { model: 'piston', set: 7.5 } }), false, /can make 8\.0 L\/s, but the line needs/, /overheated: its thermal tripped \(it is rated for 50%\)/],
    ['one oil-free scroll', s => pads(s, { 'C-1': { model: 'scroll', set: 7.5 } }), false, /can make 9\.0 L\/s, but the line needs/],
    ['two scrolls, a sterile filter at the rinser', s => { pads(s, { 'C-1': { model: 'scroll', set: 7.5 }, 'C-2': { model: 'scroll', set: 7.2 } }); without(s, 'rinser', 'coal'); return without(s, 'rinser', 'carbon'); }, true, /C-2 ran \d+% of the time, started/],
    ['no receiver', s => pads(s, { 'R-1': null }), false, /Put a receiver on R-1/, /loads \d\.\d times a minute \(a screw wants 2 or fewer\): it needs a receiver/],
    ['a 270 L receiver', s => { s.pads['R-1'].model = 'r270'; return s; }, true, /No short cycling in 30 minutes of the line: C-1 [01]\.\d loads a minute/],
    ['no dryer', s => pads(s, { 'D-1': null }), false, /Put a dryer on D-1/, /fit a coalescing filter after the dryer/],
    ['no filters after the dryer', s => { s.pads['D-1'].gp = 0; s.pads['D-1'].coal = 0; return s; }, false, /C-1 puts a little oil in the air: fit a coalescing filter/],
    ['no general-purpose filter', s => { s.pads['D-1'].gp = 0; return s; }, true, /coalescing filter with no general-purpose filter ahead of it/],
    ['the dryer too small for a VSD', s => pads(s, { 'C-1': { model: 'vsd15', set: 7.5 } }), false, /rated 30 L\/s, but the compressors can push 42 L\/s through it/],
    ['a VSD and a bigger dryer', s => { pads(s, { 'C-1': { model: 'vsd15', set: 7.5 } }); s.pads['D-1'].model = 'ref60'; return s; }, true, /C-1 ran \d+% of the time, at \d+% of its top speed/],
    ['a desiccant dryer', s => { s.pads['D-1'].model = 'des30'; return s; }, true, /desiccant dryer's purge uses another 4\.5 L\/s/],
    ['a standby compressor', s => { pads(s, { 'C-2': { model: 'scr7', set: 7.2 } }); s.pads['D-1'].model = 'ref60'; return s; }, true, /C-2 stood by/, /If C-1 breaks down, C-2 alone can carry the line/],
    ['a timer drain', s => { s.pads['R-1'].drain = 'timer'; return s; }, true, /timer drain blows about 0\.\d L\/s of good air away/],
    ['a manual drain', s => { s.pads['R-1'].drain = 'manual'; return s; }, true, /manual drain: someone has to open it every shift/],
    ['set to unload at 6.0 bar', s => { s.pads['C-1'].set = 6.0; return s; }, false, /the compressors are set too low: C-1 loads again at 5\.00 bar/],
    ['set to unload at 9.0 bar', s => { s.pads['C-1'].set = 9.0; return s; }, true, /The air takes about/],
    ['no regulator at the filler', s => without(s, 'filler', 'fr'), false, /No filter-regulator on the drop to the Filler/],
    ['no ball valve at the capper', s => without(s, 'capper', 'ball'), false, /Put a ball valve on the drop to the Capper, ahead of its regulator/],
    ['the ball valve after the regulator', s => { const r = drop(s, 'capper'), b = r.parts.find(p => p.kind === 'ball'), q = r.parts.find(p => p.kind === 'fr'), t = b.d; b.d = q.d; q.d = t; return s; }, false, /Put a ball valve on the drop to the Capper/],
    ['a valve up high', s => { const p = part(s, 'HV-202'); p.d = r3(p.d + 0.65); return s; }, false, /You can't reach HV-202 \(2\.6 m up/],
    ['the regulator turned down', s => { part(s, 'FR-206').set = 4.5; return s; }, false, /The Filler got down to 4\.50 bar.*its regulator is set at 4\.50 bar/],
    ['a valve left shut', s => { part(s, 'HV-205').open = 0; return s; }, false, /The Capper got down to 0\.00 bar.*HV-205 is shut/],
    ['the rinser without its carbon filter', s => without(s, 'rinser', 'carbon'), false, /its drop needs a carbon filter/],
    ['the rinser without its sterile filter', s => without(s, 'rinser', 'sterile'), false, /its drop needs a sterile filter/],
    ['a lubricator', s => after(s, 'capper', 'lube', 'L-201', 0.2), false, /Take L-201 out: no lubricators in a food plant/],
    ['an open end', s => { s.runs.push({ id: 'CA-299', a: { run: 'CA-201', s: 20 }, b: null, size: '25', pick: -1, parts: [] }); return s; }, false, /Open ends blow air away: join CA-299/],
    ['two pipes on one inlet', s => { s.runs.push({ id: 'CA-299', a: { run: 'CA-201', s: 20 }, b: { to: 'capper' }, size: '25', pick: -1, parts: [] }); return s; }, false, /Two pipes on one inlet \(tee off instead\): capper/],
    ['a 25 mm header', s => { s.runs[0].size = '25'; return s; }, true, /The header loses 0\.0\d bar on average/],
    ['a 20 mm header', s => { s.runs[0].size = '20'; return s; }, false, /The header loses 0\.1\d bar on average.*every bar the compressors make up for costs about 7% more power/],
    ['parts too close together', s => after(s, 'capper', 'pi', 'PI-201', 0.05), false, /FR-205 and PI-201 are too close together on CA-205/]];
  const lessonBad = [];
  for (const [name, fn, pass, ...why] of lessons) {
    const s = A.normSys(fn(clone(base))), r = A.commission(s, ctx), said = r.lines.filter(l => !l.pass || pass).map(l => l.text).concat(r.notes).join(' / ');
    if (r.pass !== pass) lessonBad.push(`${name}: ${r.pass ? 'passed' : 'failed'} (${r.lines.filter(l => !l.pass).map(l => l.text).join(' / ').slice(0, 200)})`);
    else for (const w of why) if (!w.test(said)) lessonBad.push(`${name}: doesn't say ${w} (${said.slice(0, 200)})`);
  }
  check(G, 'the lessons', !lessonBad.length, lessonBad.length ? lessonBad.join('; ') : `${lessons.length} systems pass or fail as they should, each with the right reason`);

  // ---------- The runtime, on a line of stand-in stations ----------
  const rt = A.runtime(base, ctx), stations = Array.from({ length: 7 }, (_, i) => ({ type: F.validate(f5, f5.layout).cat[i].type, out: [1, 0, 0, 0, 0, 0, 0, 0], v: 0, events: [] })), L = { stations };
  const tick = (secs, cb) => { for (let k = 0; k < secs * 100; k++) { const t = k / 100; stations.forEach((s, i) => { s.out[1] = ((t + i * 0.37) % 2) < 0.4 ? 1 : 0; }); rt.step(0.01, L); if (cb) cb(t); } };
  const idx = id => A.userOf(ctx, id).i, said = re => rt.events.filter(e => re.test(e)).length;
  tick(60);
  const ok0 = ctx.users.every(u => Math.abs(rt.bar(u.i) - 5.5) < 0.2) && rt.read('R-1').p > 6.3 && rt.read('HV-202').text === 'open' && rt.read('FR-202').text === '5.50 bar' && rt.read('PT-201').p > 6 && !rt.events.length;
  rt.toggleValve('HV-202'); tick(5);
  const shut1 = { p: rt.bar(idx('unscrambler')), said: said(/No air at the Bottle unscrambler: a valve on its drop is shut/), others: ctx.users.filter(u => u.id !== 'unscrambler').every(u => rt.bar(u.i) > 5.3), read: rt.read('HV-202').text };
  tick(5); shut1.said2 = said(/No air at the Bottle unscrambler/);
  rt.toggleValve('HV-202'); tick(0.1); const back1 = rt.bar(idx('unscrambler'));
  rt.compMode('C-1', 'off'); let lowAt = null; tick(240, t => { if (lowAt === null && said(/Plant air is low/)) lowAt = t; });
  const offS = { p: rt.read('R-1').p, plant: said(/Plant air is low: .* \(the compressors are switched off\)/), each: said(/Low air: /), cap: rt.bar(idx('capper')), sum: rt.summary() };
  rt.compMode('C-1', 'auto'); tick(300); const rec = { p: rt.read('R-1').p, cap: rt.bar(idx('capper')), sum: rt.summary() };
  check(G, 'on the line: the runtime', ok0 && shut1.p === 0 && shut1.said === 1 && shut1.said2 === 1 && shut1.others && shut1.read === 'shut' && back1 > 5.3
    && offS.plant === 1 && offS.each === 0 && offS.p < 4 && offS.cap < 4.5 && /C-1 off/.test(offS.sum) && lowAt > 30 && rec.p > 6.4 && rec.cap > 5.3 && /C-1 (loaded|unloaded)/.test(rec.sum),
  `every machine at 5.5 bar; HV-202 shut: the unscrambler at ${shut1.p} bar, said ${shut1.said2} time; C-1 off: "plant air is low" after ${lowAt === null ? '?' : Math.round(lowAt)} s, said ${offS.plant} time (${offS.each} per-machine messages), `
    + `${offS.p.toFixed(2)} bar at the receiver and ${offS.cap.toFixed(2)} at the capper after 4 minutes; back on Auto: ${rec.p.toFixed(2)} bar, the capper at ${rec.cap.toFixed(2)}`);

  // ---------- The HUD row and Put it in service ----------
  const fh = clone(f5), rows = [], T = 'Compressed air', rowOf = f => (F.readout(f).find(r => r[0] === T) || [])[1];
  rows.push(rowOf(fh)); A.setDraft(fh, base); rows.push(rowOf(fh));
  const early = A.install(fh, ctx);
  const failed = A.normSys(clone(base)); failed.pads['R-1'] = null; A.setDraft(fh, failed); A.saveTest(fh, A.commission(failed, ctx)); rows.push(rowOf(fh)); const noFail = A.install(fh, ctx);
  A.setDraft(fh, base); A.saveTest(fh, A.commission(base, ctx)); rows.push(rowOf(fh)); const yes = A.install(fh, ctx); rows.push(rowOf(fh));
  const changed = clone(base); changed.pads['R-1'].model = 'r1000'; A.setDraft(fh, changed); const stale = !A.testOf(fh, ctx); rows.push(rowOf(fh));
  const kept = F.norm(clone(fh)), keepOK = eq(A.installed(kept), base) && eq(A.draft(kept), A.normSys(changed)) && !!A.inService(kept);
  A.uninstall(fh); rows.push(rowOf(fh));
  const wantRows = ['Not piped yet: a rented compressor outside feeds the line', 'Planned, not tested yet', 'Planned, failed its air test', 'Passed its air test, not in service yet', 'In service', 'In service, changes planned', 'Planned, not tested yet'];
  check(G, 'HUD row and Put it in service', eq(rows, wantRows) && !early && !noFail && yes && stale && keepOK && !A.inService(fh),
    rows.join(' / ') + `; Put it in service needs a passed test of this system (${early || noFail ? 'NOT' : 'yes'}), a change needs a new test`);

  // ---------- A line on your air ----------
  const runLine = (f, secs, hook) => {
    P.seed(11);
    const M = F.machines(f), ev = [], low = {};
    for (const m of M) { m.plc = new P.PLC(); m.plc.load(m.good); m.loto = { power: true }; }
    const air = M[0].sim.line.air || null;
    for (let i = 0; i < secs * 100; i++) {
      const t = i / 100;
      if (hook) hook(t, M, air);
      for (const x of M) { x.sim.startHeld = t > 0.5 && t < 0.8; x.sim.resetHeld = false; }
      for (const x of M) { x.plc.setInputs(FL.elecIn(x, x.sim.inputs(), 0.01)); x.plc.setAnalog(P.lx.ai(x.sim)); x.plc.scan(10); x.sim.applyOutputs(FL.elecOut(x, x.plc.out())); x.sim.setAO(x.plc.AO); x.sim.step(0.01); }
      for (const x of M) { for (const e of x.sim.events) ev.push(e); x.sim.events.length = 0; }
      if (air) for (const s of air.users) low[s.u.id] = Math.min(low[s.u.id] === undefined ? 99 : low[s.u.id], s.p);
    }
    return { M, ev, air, low, stats: M[0].line.stats, cnt: BT.counters(M[6]), inc: M.reduce((a, x) => a + (x.sim.incidents || 0), 0) };
  };
  const inServ = (f0, mod) => { const f = clone(f0), c = A.ctxOf(f); let s = A.suggest(c); if (mod) s = A.normSys(mod(clone(s))); A.setDraft(f, s); A.saveTest(f, A.commission(s, c)); A.install(f, c); return F.norm(clone(f)); };
  const lineRes = [];
  for (const size of ['500', '1000']) {
    const f = job(size), rented = runLine(F.norm(clone(f)), 300), yours = runLine(inServ(f), 300);
    lineRes.push({ size, rented: rented.cnt.a, yours: yours.cnt.a, made: yours.stats.made, rMade: rented.stats.made, bad: yours.cnt.bad + yours.inc, on: !!yours.air && !rented.air, low: Math.min(...Object.values(yours.low)), ev: yours.ev.length, rec: yours.air ? yours.air.pl.p : 0 });
  }
  check(G, 'a line on your air', lineRes.every(r => r.on && r.yours === r.rented && r.made === r.rMade && !r.bad && r.low >= A.MIN_OK && !r.ev && r.rec > 6.3),
    lineRes.map(r => `${r.size} mL: ${r.yours} good cases (rented compressor ${r.rented}), ${r.made} bottles made, ${r.bad} bad, every machine at ${r.low.toFixed(2)} bar or more${r.on ? '' : ', NOT ON YOUR AIR'}`).join('; '));
  // HV-202 shut from 60 s to 120 s: the unscrambler stops (said once), nothing bad; then C-1 switched off for 4 minutes
  const sh = runLine(inServ(f5), 480, (t, M, air) => {
    if (Math.abs(t - 60) < 0.005 || Math.abs(t - 120) < 0.005) air.toggleValve('HV-202');
    if (Math.abs(t - 150) < 0.005) air.compMode('C-1', 'off');
    if (Math.abs(t - 330) < 0.005) air.compMode('C-1', 'auto');
  });
  const nNo = sh.ev.filter(e => /No air at the Bottle unscrambler: a valve on its drop is shut/.test(e)).length, nPlant = sh.ev.filter(e => /Plant air is low/.test(e)).length;
  const madeOpen = lineRes[0].made, loose = sh.ev.filter(e => /loose cap|no cap on it/.test(e)).length;
  check(G, 'a shut valve and a compressor switched off', nNo === 1 && nPlant === 1 && sh.stats.made < madeOpen * 480 / 300 - 25 && loose >= 1 && sh.air.pl.p > 5.5 && sh.air.pl.cs[0].mode === 'auto',
    `${sh.stats.made} bottles in 8 minutes (${Math.round(madeOpen * 480 / 300)} with good air): HV-202 shut for a minute, "no air at the unscrambler" said ${nNo} time; C-1 off for 3 minutes, "plant air is low" said ${nPlant} time, ${loose} bottles capped badly as the air ran down; back to ${sh.air.pl.p.toFixed(2)} bar on Auto`);

  // ---------- A moved machine, and a system that no longer fits ----------
  const fm = inServ(f5); fm.layout = clone(fm.layout); fm.layout.m[3].x += 1; fm.plan = fm.layout;
  const fm2 = F.norm(clone(fm)), Mf = F.machines(fm2), rowM = A.row(fm2), cM = A.ctxOf(fm2);
  A.saveTest(fm2, A.commission(A.draft(fm2), cM)); const back2 = A.install(fm2, cM), Mb = F.machines(F.norm(clone(fm2)));
  const fn2 = inServ(f5); fn2.pipes.air.installed.runs = fn2.pipes.air.installed.runs.filter(r => !(r.b && r.b.to === 'capper'));
  const rowN = A.row(fn2), Mn = F.machines(F.norm(clone(fn2)));
  check(G, 'a moved machine takes it out of service', F.validate(fm2, fm2.layout).ok && Mf.length === 7 && !Mf[0].sim.line.air && rowM[2] === 'bad' && /A machine has moved: test the air again/.test(rowM[1])
    && back2 && !!Mb[0].sim.line.air && A.row(fm2)[1] === 'In service' && !Mn[0].sim.line.air && /no longer fits/.test(rowN[1]),
  `the capper moved 1 m: the rented compressor feeds the line, HUD "${rowM[1]}"; tested again where it stands: back in service; a drop taken out: "${rowN[1]}"`);

  // ---------- An air-operated pump in your product system, on your air ----------
  const fp = clone(f5), pc = PI.ctxOf(fp), ps = clone(PI.suggest(pc)), pump = ps.eq.find(e => e.kind === 'pump');
  pump.model = 'ad1'; pump.set = { air: 4 };
  PI.setDraft(fp, PI.normSys(ps)); PI.saveTest(fp, PI.commission(PI.draft(fp), pc)); const pInst = PI.install(fp, pc);
  const fpa = inServ(F.norm(clone(fp))), ca = A.ctxOf(fpa), ad = A.draft(fpa), aDrop = drop(ad, pump.id), hvP = aDrop && aDrop.parts.find(p => p.kind === 'ball');
  let pAir = null, pShut = null;
  const ap = runLine(fpa, 200, (t, M, air) => {
    const pr = M[0].line.product;
    if (Math.abs(t - 90) < 0.005) pAir = { air: pr.st.air[pump.id], pf: pr.fillPressure() };
    if (Math.abs(t - 100) < 0.005 && hvP) air.toggleValve(hvP.id);
    if (Math.abs(t - 110) < 0.005) pShut = { air: pr.st.air[pump.id], pf: pr.fillPressure() };
    if (Math.abs(t - 150) < 0.005 && hvP) air.toggleValve(hvP.id);
  });
  const nP = ap.ev.filter(e => new RegExp(`No air at ${pump.id}, the air-operated pump: a valve on its drop is shut`).test(e)).length;
  check(G, 'an air-operated pump on your air', pInst && ca.users.some(u => u.id === pump.id && u.kind === 'aodd') && !!hvP && !aDrop.parts.some(p => p.kind === 'fr') && !!ap.air && !!ap.M[0].line.product
    && pAir && pAir.air === 4 && pAir.pf > 1 && pShut && pShut.air === 0 && pShut.pf < 0.3 && nP === 1 && !ap.cnt.bad,
  `${pump.id} (diaphragm pump, its regulator at 4 bar) gets a drop with ${hvP ? hvP.id : 'NO ball valve'}; on the line it pumps at ${pAir ? pAir.pf.toFixed(2) : '?'} bar to the filler; ${hvP ? hvP.id : '?'} shut: ${pShut ? pShut.pf.toFixed(2) : '?'} bar, said ${nP} time; ${ap.stats.made} bottles, ${ap.cnt.bad} bad`);
};
