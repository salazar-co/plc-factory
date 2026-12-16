// Checks on your product piping (step 6 Part 3, plc-factory/js/piping.js), without the 3D game:
//  - the catalog: 11 pumps whose curves hang together (a centrifugal pump's curve reaches zero head at its top flow), the
//    valves, inline parts and instruments, which ones are sanitary, the tube sizes, and the filler's fill valve (1.0 L/s at 1.5 bar)
//  - a saved system is cleaned up the same way every time (bad tags, kinds, sizes, positions, valve settings, tees to nowhere
//    and tees in a circle), and the save round trip keeps the draft, what is in service and the water test
//  - the flow solver: flow balances at every joint, every pipe's pressure drop is Darcy-Weisbach with its fittings, the pump
//    sits on its curve, a centrifugal pump against a shut valve makes its shut-off head, and a lobe pump's relief valve holds
//    the pressure just over its setting with all the flow going back to the tank
//  - the suggested system passes every check and the water test, for each bottle size, and on 50 different line layouts
//  - beginner systems (the wrong pump, no relief valve, a check valve in backwards, a high suction, a ball valve, no gauge,
//    a valve out of reach...) pass or fail as they should, each for the right reason
//  - (Part 3c) the heat exchangers: four packs whose numbers hang together (the brazed one isn't sanitary); the temperature
//    model keeps its heat balance (what the drink gives up the ice water takes), a standing pipe warms toward the hall on its
//    time constant; exchanger lessons (none, on a dead end, brazed, its ice-water valve shut or too low, no temperature
//    transmitter, on the pump's suction, bare pipe after it); TT-101 and the valve press on the line; a shut ice-water valve
//    makes warm drink foam out of the bottles (they leave low, the filler says why once, and it goes down the drain); a system
//    put in service before Part 3c comes out of service until it has an exchanger
//  - on the line: the filler draws from your system, a shut suction valve starves it (said once, not every scan), the
//    Hand-Off-Auto switch, the tank level and a new batch; the HUD row through planned, tested and in service; Put it in
//    service needs a passed test of the same system; a line with your piping makes good cases with full bottles, and a line
//    your piping no longer fits goes back to the temporary tote
'use strict';

module.exports = function pipingChecks(P, check) {
  const G = 'piping', F = P.FACTORY, PI = P.PIPE, BT = P.BOTTLE, FL = P.faults;
  if (!PI) { check(G, 'piping.js loaded', false, 'P.PIPE is missing'); return; }
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b), clone = o => JSON.parse(JSON.stringify(o));
  const job = (size, extra) => { const f = F.norm(Object.assign({ v: 1, name: 'T', product: 'bottles', size: size || '500', rate: 480 }, extra || {})); f.layout = F.suggest(f); f.plan = f.layout; return f; };
  const f5 = job('500'), ctx = PI.ctxOf(f5), base = PI.suggest(ctx);

  // ---------- The catalog ----------
  const PU = PI.PUMPS, pumpBad = [];
  for (const [k, d] of Object.entries(PU)) {
    if (!PI.PUMP_KINDS[d.kind] || !(d.price > 0) || !d.teaches || !d.fits || !d.name || !(d.rated > 0)) pumpBad.push(k + ' text');
    if (d.fam === 'cf' && !(d.H0 > 0 && d.b > 0 && Math.abs(d.H0 - d.b * d.qmax * d.qmax) / d.H0 < 0.03 && d.qbep < d.qmax)) pumpBad.push(k + ' curve');
    if (d.fam === 'pd' && !(d.q > 0 && d.slip >= 0 && d.slip < 0.1)) pumpBad.push(k + ' flow');
    if (d.fam === 'aodd' && !(d.q7 > 0 && d.air > 0 && d.rated >= d.air)) pumpBad.push(k + ' air');
  }
  const partBad = Object.entries(PI.PARTS).filter(([, d]) => !(d.price > 0 && d.teaches && d.tag && /^[A-Z]+$/.test(d.tag) && d.rated > 0 && ['valve', 'inline', 'instr'].includes(d.cat))).map(([k]) => k);
  const dirty = Object.keys(PI.PARTS).filter(k => !PI.PARTS[k].san).sort().join();
  const sizesUp = PI.SIZE_IDS.every((s, i) => !i || (PI.SIZES[s].id > PI.SIZES[PI.SIZE_IDS[i - 1]].id && PI.SIZES[s].m > PI.SIZES[PI.SIZE_IDS[i - 1]].m));
  // the fill valve: Kv 2.94 m3/h passes 1.0 L/s at 1.5 bar (Q = Kv sqrt(dp), dp in bar)
  const kvQ = PI.FILL.kv * Math.sqrt(1.5) / 3.6;
  // (Part 3c) heat exchangers: more plates take more heat out and lose less pressure; only the brazed one can't be opened to clean
  const hxs = Object.entries(PI.HX), hxBad = hxs.filter(([, d]) => !(d.name && d.spec && d.teaches && d.price > 0 && d.UA > 0 && d.dp > 0 && d.dpw > 0 && d.L > 0)).map(([k]) => k);
  const phe = ['phe15', 'phe25', 'phe41', 'phe61'].map(k => PI.HX[k]), pheUp = phe.every((d, i) => !i || (d.UA > phe[i - 1].UA && d.dp < phe[i - 1].dp && d.price > phe[i - 1].price));
  const hxDirty = hxs.filter(([, d]) => !d.san).map(([k]) => k).join();
  check(G, 'parts catalog', Object.keys(PU).length === 11 && !pumpBad.length && !partBad.length && Object.keys(PI.VALVES).length === 14 && Object.keys(PI.TAPS).length === 8
    && dirty === 'ball,fs_paddle,gate,globe,pi_plain,solenoid' && Object.values(PU).filter(d => !d.san).map(d => d.kind).sort().join() === 'gear,metering,multistage,submersible'
    && sizesUp && PI.SIZE_IDS.length === 5 && Math.abs(kvQ - 1.0) < 0.02 && Object.keys(PI.TANKS).length === 3 && hxs.length === 5 && !hxBad.length && pheUp && hxDirty === 'bphe30',
    pumpBad.length || partBad.length || hxBad.length ? 'bad: ' + pumpBad.concat(partBad, hxBad).join(', ') : `11 pumps (curves meet zero head at their top flow), ${Object.keys(PI.PARTS).length} valves, parts and instruments; not sanitary: ${dirty}; the fill valve passes ${kvQ.toFixed(2)} L/s at 1.5 bar; `
      + `${hxs.length} heat exchangers (more plates: more heat out, less pressure lost${pheUp ? '' : ' NOT'}; not sanitary: ${hxDirty})`);

  // ---------- A saved system is cleaned up ----------
  const junk = { v: 7, eq: [
    { id: 'T-101', kind: 'tank', model: 't2000', x: 15.26, z: 0.9, rot: 5, opts: { lsl: 'yes', lt: 0 } },
    { id: 'T-101', kind: 'tank', model: 't1000', x: 3, z: 3 },                    // the same tag twice
    { id: 'P-101', kind: 'pump', model: 'ad1', x: 15.5, z: 3, rot: -1, set: { air: 3.3 } },
    { id: 'P-102', kind: 'pump', model: 'ad1', x: 9, z: 3, set: { air: 12 } },        // air out of range: back to 6 bar
    { id: 'P-7', kind: 'pump', model: 'sc15', x: 1, z: 1 },                           // a bad tag
    { id: 'P-103', kind: 'pump', model: 'nope', x: 1, z: 1 },                         // no such pump
    { id: 'X-101', kind: 'boiler', x: 1, z: 1 },                                      // no such kind
    { id: 'FD-101', kind: 'drain', x: 'a', z: 1 },                                    // no position
    { id: 'E-101', kind: 'hx', model: 'phe25', x: 16.4, z: 3.1, rot: 6, set: { tv: 0.73 } }, // valve to the nearest 5%
    { id: 'E-102', kind: 'hx', model: 'phe99', x: 1, z: 1 },                          // no such exchanger
    { id: 'E-103', kind: 'hx', model: 'bphe30', x: 2, z: 2, set: { tv: 3 } },          // past wide open: back to 70%
    'junk'],
  runs: [
    { id: 'L-101', a: { eq: 'T-101', port: 'out' }, b: { eq: 'P-101', port: 'suction' }, size: 7, h: 'sky', pick: 9, ins: 0,
      parts: [{ id: 'HV-101', kind: 'bfly', s: 0.4, open: 3 }, { id: 'HV-102', kind: 'warp', s: 1 }, { id: 'XX-1', kind: 'ball', s: 1 }, { id: 'CHK-101', kind: 'check', s: 0.2, dir: -1 }, { id: 'PI-101', kind: 'pi_dia', s: -2 }] },
    { id: 'L-102', a: { eq: 'P-101', port: 'discharge' }, b: { eq: 'filler', port: 'in' }, size: '1.5', h: 'high', pick: 1, ins: 'yes',
      parts: [{ id: 'PSV-101', kind: 'relief', s: 1, set: 40 }, { id: 'PSL-101', kind: 'ps', s: 2, set: 0.04 }, { id: 'FV-101', kind: 'control', s: 3, open: 0.333 }] },
    { id: 'L-103', a: { run: 'L-104', s: 1 }, b: { eq: 'T-101', port: 'in' } },       // a tee onto a run that isn't there
    { id: 'L-105', a: { run: 'L-106', s: 1 }, b: { eq: 'T-101', port: 'in' } },       // two tees on each other, in a circle
    { id: 'L-106', a: { run: 'L-105', s: 1 }, b: null },
    { id: 'T-101', a: null, b: null }] };                                              // a run with an equipment tag
  const nj = PI.normSys(junk);
  const want = { v: 1, eq: [
    { id: 'T-101', kind: 'tank', x: 15.5, z: 1, model: 't2000', rot: 1, opts: { lsl: 1, lsh: 0, lt: 0 } },
    { id: 'P-101', kind: 'pump', x: 15.5, z: 3, model: 'ad1', rot: 3, set: { air: 3.5 } },
    { id: 'P-102', kind: 'pump', x: 9, z: 3, model: 'ad1', rot: 0, set: { air: 6 } },
    { id: 'E-101', kind: 'hx', x: 16.5, z: 3, model: 'phe25', rot: 2, set: { tv: 0.75 } },
    { id: 'E-103', kind: 'hx', x: 2, z: 2, model: 'bphe30', rot: 0, set: { tv: 0.7 } }],
  runs: [
    { id: 'L-101', a: { eq: 'T-101', port: 'out' }, b: { eq: 'P-101', port: 'suction' }, size: '1.5', h: 'low', pick: -1,
      parts: [{ id: 'CHK-101', kind: 'check', s: 0.2, dir: -1 }, { id: 'HV-101', kind: 'bfly', s: 0.4, open: 1 }] },
    { id: 'L-102', a: { eq: 'P-101', port: 'discharge' }, b: { eq: 'filler', port: 'in' }, size: '1.5', h: 'high', pick: 1,
      parts: [{ id: 'PSV-101', kind: 'relief', s: 1, set: 3, dir: 1 }, { id: 'PSL-101', kind: 'ps', s: 2, set: 0.5 }, { id: 'FV-101', kind: 'control', s: 3, open: 0.35 }], ins: 1 },
    { id: 'L-103', a: null, b: { eq: 'T-101', port: 'in' }, size: '1.5', h: 'low', pick: -1, parts: [] },
    { id: 'L-105', a: null, b: { eq: 'T-101', port: 'in' }, size: '1.5', h: 'low', pick: -1, parts: [] },
    { id: 'L-106', a: { run: 'L-105', s: 1 }, b: null, size: '1.5', h: 'low', pick: -1, parts: [] }] }; // the circle is cut at L-105
  const fs = clone(f5); PI.setDraft(fs, base); PI.saveTest(fs, { pass: true, at: 5, key: 'k', sz: '500' }); fs.pipes.product.installed = clone(base); fs.pipes.product.at = '15.5,4.25'; fs.pipes.junk = 1;
  const round = F.norm(clone(fs)), bad1 = F.norm(Object.assign(clone(f5), { pipes: { product: { draft: 'x', installed: { eq: 5 }, test: { pass: 1 } } } }));
  const cleanOK = eq(nj, want) && eq(PI.normSys(nj), nj) && eq(PI.normSys(base), base) && PI.normSys(null) === null && PI.normSys('x') === null
    && eq(round.pipes.product.draft, base) && eq(round.pipes.product.installed, base) && round.pipes.product.test.pass === true && round.pipes.product.at === '15.5,4.25' && !('junk' in round.pipes)
    && eq(bad1.pipes, { product: { installed: { v: 1, eq: [], runs: [] } } }) && !('pipes' in F.norm(clone(f5)));
  check(G, 'saved system clean-up', cleanOK, cleanOK ? 'bad tags, kinds, models, sizes, heights, routes, insulation and settings (an exchanger\'s ice-water valve too) fixed or dropped; tees to nowhere and in a circle cut loose; a save round trip keeps it'
    : 'got ' + JSON.stringify(nj).slice(0, 400) + ' / ' + JSON.stringify(bad1.pipes));

  // ---------- The flow solver ----------
  const solveAt = (sys, st) => { const g = PI.geom(sys, ctx), net = PI.network(sys, g, ctx), S = Object.assign({ run: { 'P-101': 1 }, fill: true, level: { 'T-101': 1.2 } }, st || {}); return { net, sol: PI.hydraulics(net, S, 40), S }; };
  const A = solveAt(base), net = A.net, sol = A.sol, Hs = sol.H, Qs = sol.Q;
  // flow in = flow out at every joint that isn't a tank, a drain or open air
  let worstBal = 0;
  net.nodes.forEach(nd => { if (nd.fixed) return; let s = 0; net.links.forEach((l, k) => { if (l.b === nd.i) s += Qs[k]; if (l.a === nd.i) s -= Qs[k]; }); worstBal = Math.max(worstBal, Math.abs(s)); });
  // each pipe: the head lost is Darcy-Weisbach (Swamee-Jain friction factor, drawn stainless) plus its fittings
  const NU = 1.0e-6, EPS = 1.5e-6, g9 = 9.81;
  let worstPipe = 0, pipes = 0;
  net.links.forEach((l, k) => {
    if (l.type !== 'pipe' || Math.abs(Qs[k]) < 1e-5) return;
    const v = Math.abs(Qs[k]) / l.A, Re = v * l.D / NU, f = Re < 2300 ? 64 / Re : 0.25 / Math.pow(Math.log10(EPS / (3.7 * l.D) + 5.74 / Math.pow(Re, 0.9)), 2);
    const h = (f * l.L / l.D + l.K) * v * v / (2 * g9), got = (Hs[l.a] - Hs[l.b]) * Math.sign(Qs[k]);
    worstPipe = Math.max(worstPipe, Math.abs(got - h) / Math.max(h, 0.01)); pipes++;
  });
  // the pump on its curve (H = H0 - b q^2, q in m3/h), and the fill valve on its Kv
  const pk = net.links.findIndex(l => l.type === 'pump'), pl = net.links[pk], qh = Qs[pk] * 3600, curve = PU.sc15.H0 - PU.sc15.b * qh * qh, made = Hs[pl.b] - Hs[pl.a];
  const fk = net.links.findIndex(l => l.type === 'fill'), fl = net.links[fk], pIn = (Hs[fl.a] - net.nodes[fl.a].el) / PI.BAR;
  // against a shut fill valve the pump makes its shut-off head: tank level + outlet height + H0 at the inlet, less its height
  const B = solveAt(base, { fill: false }), pShut = (B.sol.H[B.net.at['filler.in']] - PI.FILL.inY) / PI.BAR, wantShut = (0.45 + 1.2 + PU.sc15.H0 - PI.FILL.inY) / PI.BAR;
  // a lobe pump with a relief valve back to the tank: against the shut fill valve the relief passes the pump's flow, just over its set pressure
  const lobe = clone(base); lobe.eq.find(e => e.id === 'P-101').model = 'sl4';
  lobe.runs.push({ id: 'L-104', a: { run: 'L-102', s: 0.45 }, b: { eq: 'T-101', port: 'in' }, size: '1', h: 'high', pick: -1, parts: [{ id: 'PSV-101', kind: 'relief', s: 0.5, set: 2.3, dir: 1 }] });
  const lob = PI.normSys(lobe), C2 = solveAt(lob, { fill: false }), rk = C2.net.links.findIndex(l => l.type === 'relief'), rl = C2.net.links[rk];
  const relP = (C2.sol.H[rl.a] - C2.sol.H[rl.b]) / PI.BAR, relQ = C2.sol.Q[rk], lobeQ = PU.sl4.q / 3600;
  // (Part 3c) the heat exchanger's drink side loses its rated pressure drop (bar at 1 L/s) times the flow squared
  const hk = net.links.findIndex(l => l.type === 'hx'), hl = net.links[hk], hxQ = Qs[hk] * 1000, hxDp = (Hs[hl.a] - Hs[hl.b]) / PI.BAR * Math.sign(hxQ), hxWant = PI.HX[hl.eq.model].dp * hxQ * hxQ;
  const solverOK = sol.ok && worstBal < 1e-7 && pipes >= 4 && worstPipe < 0.01 && Math.abs(made - curve) / curve < 0.01 && pIn > 1 && pIn < 2.5
    && Math.abs(pShut - wantShut) < 0.03 && C2.sol.ok && relP > 2.3 && relP < 2.9 && Math.abs(relQ - lobeQ) / lobeQ < 0.03 && hk >= 0 && Math.abs(hxDp - hxWant) / hxWant < 0.01;
  check(G, 'flow solver', solverOK, `flow balances to ${worstBal.toExponential(0)} m3/s at every joint; ${pipes} pipe lengths within ${(worstPipe * 100).toFixed(2)}% of Darcy-Weisbach; P-101 at ${qh.toFixed(1)} m3/h makes ${made.toFixed(2)} m (curve ${curve.toFixed(2)}); `
    + `${pIn.toFixed(2)} bar at the filler; shut-off ${pShut.toFixed(2)} bar (${wantShut.toFixed(2)} by hand); a lobe pump's relief valve (set 2.3 bar) passes ${(relQ * 1000).toFixed(2)} of its ${(lobeQ * 1000).toFixed(2)} L/s at ${relP.toFixed(2)} bar; `
    + `E-101 loses ${hxDp.toFixed(3)} bar at ${hxQ.toFixed(2)} L/s (${hxWant.toFixed(3)} from its rating)`);

  // ---------- (Part 3c) The heat model ----------
  // settled: what the drink gives up the ice water takes, and both agree with the effectiveness; more plates get colder
  const H = PI.HEAT, heatBad = [];
  for (const m of Object.keys(PI.HX)) for (const qL of [0.1, 0.3, 0.6, 1.2]) for (const tv of [0.1, 0.4, 0.7, 1]) {
    const d = PI.HX[m], r = PI.hxSteady(d, qL, tv), qw = PI.iceFlow(d, tv) / 3.6, Cp = qL * H.cpP, Cw = qw * H.cpW;
    const kwP = Cp * (H.tank - r.out), kwW = Cw * (r.wOut - H.ice), kwE = r.e * Math.min(Cp, Cw) * (H.tank - H.ice);
    if (!(Math.abs(kwP - r.kw) < 1e-6 && Math.abs(kwW - r.kw) < 1e-6 && Math.abs(kwE - r.kw) < 1e-6 && r.e > 0 && r.e <= 1 && r.out >= H.ice && r.out < H.tank && r.wOut <= H.tank)) heatBad.push(`${m} ${qL} L/s ${tv}`);
  }
  const outs = ['phe15', 'phe25', 'phe41'].map(m => PI.hxSteady(PI.HX[m], 0.4, 0.7).out), colder = outs[0] > outs[1] && outs[1] > outs[2];
  const shutOut = PI.hxSteady(PI.HX.phe25, 0.4, 0).out, standOut = PI.hxSteady(PI.HX.phe25, 0, 0.7).out;
  const valveUp = [0, 0.2, 0.4, 0.6, 0.8, 1].map(tv => PI.iceFlow(PI.HX.phe25, tv)).every((q, i, a) => !i || q > a[i - 1]) && PI.iceFlow(PI.HX.phe25, 0) === 0;
  // a standing pipe after the exchanger warms toward the hall on its time constant (the suggested L-103, insulated)
  const hp0 = PI.heatPath(base, net), th0 = PI.heatState(hp0, 0.7, 0.3), t0 = th0.tF;
  for (let i = 0, n = Math.round(hp0.tau); i < n; i++) PI.heatStep(th0, hp0, 0.7, 1, 0, 0);
  const wantT = H.room + (t0 - H.room) * Math.exp(-Math.round(hp0.tau) / hp0.tau);
  const heatOK = !heatBad.length && colder && shutOut === H.tank && standOut === H.ice && valveUp && hp0.l && hp0.l.id === 'E-101' && Math.abs(th0.tF - wantT) < 0.01 && hp0.runs.join() === 'L-103';
  check(G, 'the heat model', heatOK, heatBad.length ? 'heat balance off: ' + heatBad.slice(0, 4).join(', ')
    : `the drink's heat equals the ice water's in 64 settled cases; at 0.4 L/s the PHE-15, 25 and 41 give ${outs.map(t => t.toFixed(1)).join(', ')} °C; valve shut ${shutOut} °C, no flow ${standOut} °C; `
      + `L-103 standing for ${Math.round(hp0.tau / 60)} min warms ${t0.toFixed(1)} to ${th0.tF.toFixed(2)} °C (${wantT.toFixed(2)} by hand)`);

  // ---------- The suggested system ----------
  const sugBad = [];
  for (const size of ['500', '1000', 'both']) {
    const f = job(size), c = PI.ctxOf(f), s = PI.suggest(c), C = PI.checks(s, c), r = PI.commission(s, c);
    if (!C.ok) sugBad.push(size + ': ' + C.checks.filter(x => !x.ok).map(x => x.text).join('; '));
    else if (!r.pass) sugBad.push(size + ' test: ' + r.lines.filter(x => !x.pass).map(x => x.text).join('; '));
    else if (!(r.pAvg >= PI.FILL.lo && r.pAvg <= PI.FILL.hi && r.pMax < PI.FILL.max && r.minNPSH > 2 && r.sz === c.sizes.join() && r.tRun <= PI.HEAT.cold && r.tAfter <= PI.HEAT.cold && r.heat && r.heat.trace.length > 400)) sugBad.push(size + ` numbers: ${r.pAvg} bar, max ${r.pMax}, NPSH ${r.minNPSH}, ${r.tRun} °C, ${r.tAfter} °C after a stop`);
  }
  const ids = base.eq.map(e => e.id).concat(base.runs.map(r => r.id), base.runs.flatMap(r => r.parts.map(p => p.id))).sort().join();
  const bm = PI.bom(base, PI.geom(base, ctx)), rT = PI.commission(base, ctx);
  check(G, 'suggested system', !sugBad.length && ids === 'CHK-101,E-101,HV-101,HV-102,L-101,L-102,L-103,P-101,PI-101,PT-101,T-101,TT-101' && bm.total === bm.rows.reduce((a, r) => a + r.price, 0) && bm.total > 20000,
    sugBad.length ? sugBad.join(' | ') : `passes every check and the water test for 500 mL, 1 L and both: ${rT.pAvg.toFixed(2)} bar at the filler while filling, ${rT.pMax.toFixed(2)} bar at most, NPSH ${rT.minNPSH.toFixed(1)} m; drink at ${rT.tRun.toFixed(1)} °C (${rT.tAfter.toFixed(1)} after a stop); ${PI.money(bm.total)}`);
  // on 50 different line layouts (S-patterns with the filler on the first, middle or last row, either way round)
  const splits = [[3, 2, 2], [3, 4], [4, 3], [2, 3, 2], [2, 2, 3], [2, 2, 2, 1], [1, 2, 2, 2], [3, 3, 1], [1, 3, 3]];
  const zsets = { 2: [[3, 12], [5, 14], [8, 18], [3, 19], [10, 19]], 3: [[3, 10, 17], [5, 12, 17], [2, 9, 19], [4, 11, 18]], 4: [[2, 7, 12, 17], [3, 8, 13, 19]] };
  let nLay = 0, layBad = [];
  const spots = new Set();
  for (const sp of [7, 8, 9]) for (const split of splits) for (const zs of zsets[split.length]) for (const x0 of [-3, 0, 4]) for (const flip of [1, -1]) {
    const m = []; let dir = flip;
    split.forEach((n, row) => { for (let i = 0; i < n; i++) m.push({ x: dir > 0 ? x0 + i * sp : x0 + (n - 1 - i) * sp + 5, z: zs[row], dir }); dir = -dir; });
    const f = F.norm(Object.assign(clone(f5), { layout: { v: 1, m, r: new Array(6).fill(-1) } }));
    if (!f.layout || !F.validate(f, f.layout).ok) continue;
    const c = PI.ctxOf(f); if (!c) { layBad.push('no filler'); continue; }
    const key = [c.filler.x, c.filler.z, c.filler.q.dir].join(); if (spots.has(key)) continue; spots.add(key); nLay++;
    const s = PI.suggest(c), C = PI.checks(s, c);
    if (!C.ok) { layBad.push(`filler at ${c.filler.x}, ${c.filler.z}: ${C.checks.filter(x => !x.ok).map(x => x.text).join('; ')}`); continue; }
    const r = PI.commission(s, c); if (!r.pass) layBad.push(`filler at ${c.filler.x}, ${c.filler.z}, test: ${r.lines.filter(x => !x.pass).map(x => x.text).join('; ')}`);
  }
  check(G, 'suggestion on other layouts', nLay >= 20 && !layBad.length, layBad.length ? `${layBad.length} of ${nLay}: ${layBad.slice(0, 2).join(' | ')}` : `${nLay} lines with the filler in a different place: the suggestion passes every check and the water test on each`);

  // ---------- The lessons ----------
  const pump = (s, m) => { s.eq.find(e => e.kind === 'pump').model = m; return s; };
  const part = (s, id) => s.runs.flatMap(r => r.parts).find(p => p.id === id);
  const relief = (s, set) => { s.runs.push({ id: 'L-104', a: { run: 'L-102', s: 0.45 }, b: { eq: 'T-101', port: 'in' }, size: '1', h: 'high', parts: [{ id: 'PSV-101', kind: 'relief', s: 0.5, set, dir: 1 }] }); return s; };
  // (Part 3c) the line without its heat exchanger: the pump's discharge pipe goes straight to the filler with all the parts
  const run = (s, id) => s.runs.find(r => r.id === id);
  const noHx = s => {
    const L2 = run(s, 'L-102'), L3 = run(s, 'L-103');
    L2.b = { eq: 'filler', port: 'in' }; L2.parts = L2.parts.concat(L3.parts); L2.parts.forEach((p, i) => { p.s = 0.25 + i * 0.3; });
    s.runs = s.runs.filter(r => r !== L3); s.eq = s.eq.filter(e => e.kind !== 'hx'); return s;
  };
  // ... and with it on the pump's suction: tank, exchanger, pump, filler
  const suctionHx = s => {
    const ex = s.eq.find(e => e.kind === 'hx'); noHx(s); s.eq.push(ex);
    run(s, 'L-101').b = { eq: 'E-101', port: 'in' };
    s.runs.push({ id: 'L-104', a: { eq: 'E-101', port: 'out' }, b: { eq: 'P-101', port: 'suction' }, size: '2', h: 'low', parts: [] }); return s;
  };
  // [name, change, passes?, what a failing line (or a note) must say]
  const lessons = [
    ['gear pump', s => pump(s, 'gp4'), false, /Not sanitary.*gear pump/, /Fit a relief valve back to the tank/],
    ['lobe pump, no relief valve', s => pump(s, 'sl4'), false, /\d+ bar reaches the pipe, rated 10 bar: a positive displacement pump/],
    ['lobe pump and a relief valve', s => relief(pump(s, 'sl4'), 2.3), true, /relief valve is open \d+% of the time/],
    ['relief valve in backwards', s => { relief(pump(s, 'sl4'), 2.3); part(s, 'PSV-101').dir = -1; return s; }, false, /PSV-101 is in backwards, so it never opens/],
    ['pump too small (SC-07)', s => pump(s, 'sc07'), false, /Only 0\.\d+ bar at the fill valve/],
    ['pump too big (SC-40)', s => pump(s, 'sc40'), false, /above 2\.5 bar the drink sprays out/],
    ['multistage booster', s => pump(s, 'mb6'), false, /Not sanitary.*multistage/, /rated 4 bar/],
    ['submersible on the floor', s => pump(s, 'sub4'), false, /has to sit under water/],
    ['diaphragm pump at 6 bar air', s => pump(s, 'ad1'), false, /turn the diaphragm pump's air regulator down/],
    ['diaphragm pump at 4 bar air', s => { pump(s, 'ad1'); s.eq[1].set = { air: 4 }; return s; }, true, /air regulator is at 4 bar/],
    ['metering pump', s => pump(s, 'mp1'), false, /makes only 12 L\/h/],
    ['progressive cavity and a relief', s => relief(pump(s, 'pc4'), 2.3), true, /relief valve is open/],
    ['small lobe pump and a relief', s => relief(pump(s, 'sl2'), 2.3), false, /Only 0\.\d+ bar at the fill valve/],
    ['suction valve shut', s => { part(s, 'HV-101').open = 0; return s; }, false, /P-101 is starved.*HV-101 on the suction is shut/],
    ['globe valve on the suction', s => { const p = part(s, 'HV-101'); p.kind = 'globe'; p.open = 0.1; return s; }, false, /Not sanitary.*globe valve/],
    ['discharge valve shut', s => { part(s, 'HV-102').open = 0; return s; }, false, /HV-102 is shut/],
    ['check valve in backwards', s => { part(s, 'CHK-101').dir = -1; return s; }, false, /CHK-101 is in backwards/],
    ['suction run high', s => { s.runs[0].h = 'high'; return s; }, false, /high point of L-101.*loses its prime/],
    ['no discharge hand valve', s => { s.runs[1].parts = s.runs[1].parts.filter(p => p.id !== 'HV-102'); return s; }, false, /can't lock out P-101's discharge/],
    ['ball valve', s => { part(s, 'HV-101').kind = 'ball'; return s; }, false, /Not sanitary.*HV-101 \(ball valve\)/],
    ['plain gauge', s => { part(s, 'PI-101').kind = 'pi_plain'; return s; }, false, /Not sanitary.*PI-101 \(pressure gauge\)/],
    ['no gauge', s => { s.runs.forEach(r => { r.parts = r.parts.filter(p => !/^P[IT]-/.test(p.id)); }); return s; }, false, /Add a pressure gauge or transmitter after P-101/],
    ['no low-level switch', s => { s.eq[0].opts.lsl = 0; return s; }, false, /Nothing stops P-101 running dry/],
    ['hand valve up high', s => { part(s, 'HV-102').s = 2.6; return s; }, false, /can't reach HV-102 \(2\.7 m up/],
    ['1 in discharge', s => { s.runs[1].size = '1'; return s; }, true, /L-102 2\.\d+ m\/s/],
    ['pump on the filler', s => { s.eq[1].z = 5; return s; }, false, /In the way: P-101 is on the Filler/],
    // (Part 3c) the heat exchanger
    ['no heat exchanger', s => noHx(s), false, /put a plate heat exchanger between the pump and the filler/],
    ['exchanger teed off on a dead end', s => { const ex = s.eq.find(e => e.kind === 'hx'); noHx(s); s.eq.push(ex); s.runs.push({ id: 'L-104', a: { run: 'L-102', s: 0.7 }, b: { eq: 'E-101', port: 'in' }, size: '1.5', h: 'high', parts: [] }); return s; },
      false, /E-101 isn't on the drink's way to the filler/],
    ['brazed exchanger', s => { s.eq[2].model = 'bphe30'; return s; }, false, /Not sanitary.*E-101 \(brazed heat exchanger: it can't be opened to clean\)/],
    ['ice-water valve shut', s => { s.eq[2].set.tv = 0; return s; }, false, /reaches the filler at 18\.0 °C.*TV-101 is shut/],
    ['small exchanger, valve at 20%', s => { s.eq[2].model = 'phe15'; s.eq[2].set.tv = 0.2; return s; }, false, /Open TV-101 further: at 20%/],
    ['no temperature transmitter', s => { run(s, 'L-103').parts = run(s, 'L-103').parts.filter(p => p.id !== 'TT-101'); return s; }, false, /Add a temperature transmitter after E-101/],
    ['exchanger on the suction', s => suctionHx(s), false, /E-101 is under a vacuum .* leak ice water into the drink/],
    ['bare pipe after the exchanger', s => { delete run(s, 'L-103').ins; return s; }, true, /L-103 is bare: cold tube sweats and drips/]];
  const lessonBad = [];
  for (const [name, fn, pass, ...why] of lessons) {
    const s = PI.normSys(fn(clone(base))), r = PI.commission(s, ctx), said = r.lines.filter(l => !l.pass).map(l => l.text).concat(pass ? r.notes : []).join(' / ');
    if (r.pass !== pass) lessonBad.push(`${name}: ${r.pass ? 'passed' : 'failed'} (${said.slice(0, 160)})`);
    else for (const w of why) if (!w.test(said)) lessonBad.push(`${name}: doesn't say ${w} (${said.slice(0, 160)})`);
  }
  check(G, 'the lessons', !lessonBad.length, lessonBad.length ? lessonBad.join('; ') : `${lessons.length} systems pass or fail as they should, each with the right reason`);

  // ---------- On the line: the runtime ----------
  const rt = PI.runtime(base, ctx);
  let gIn = 0; for (let i = 0; i < 1000; i++) gIn += rt.fill(0.01, i % 180 < 50, true) * 0.01;
  const ok1 = rt.read('P-101').run && rt.read('PI-101').p > 2 && rt.events.length === 0;
  rt.toggleValve('HV-101'); let gShut = 0; for (let i = 0; i < 1000; i++) gShut += rt.fill(0.01, i % 180 < 50, true) * 0.01;
  const starved = rt.events.filter(e => /P-101 is running with no drink getting in/.test(e)).length, evShut = rt.events.length;
  rt.toggleValve('HV-101'); let gBack = 0; for (let i = 0; i < 1000; i++) gBack += rt.fill(0.01, i % 180 < 50, true) * 0.01;
  const hoa = [rt.cycleHOA('P-101'), rt.read('P-101').run]; rt.fill(0.01, false, true); const offRun = rt.read('P-101').run;
  const hand = rt.cycleHOA('P-101'); rt.fill(0.01, false, false); const handRun = rt.read('P-101').run; const auto = rt.cycleHOA('P-101'); rt.fill(0.01, false, false); const autoIdle = rt.read('P-101').run;
  const lv0 = rt.read('T-101').level; rt.st.level['T-101'] = 0.1; rt.fill(0.01, true, true); const low = rt.events.some(e => /T-101 is low: the syrup room is sending a new batch/.test(e));
  for (let i = 0; i < 700; i++) rt.fill(0.01, false, true); const refilled = rt.read('T-101').level;
  check(G, 'on the line: the runtime', ok1 && gIn > 2500 && starved === 1 && evShut === 1 && gShut < 0.05 * gIn && gBack > 0.9 * gIn && hoa[0] === 'off' && !offRun && hand === 'hand' && handRun && auto === 'auto' && !autoIdle && low && refilled > 0.8 && lv0 > 0.8,
    `${Math.round(gIn)} g in 10 s of fills; suction shut: ${Math.round(gShut)} g and ${starved} "no drink getting in" (said once); open again: ${Math.round(gBack)} g; Off stops it, Hand runs it with the filler stopped, Auto waits for the filler; a low tank calls a new batch (${Math.round(refilled * 100)}% again)`);

  // (Part 3c) the drink's temperature on the line: TT-101 reads it, the press in the hall steps the ice-water valve 10% (round
  // to shut after wide open), and with the ice water shut the drink warms until it foams
  const rtH = PI.runtime(base, ctx);
  for (let i = 0; i < 6000; i++) rtH.fill(0.01, i % 180 < 50, true);
  const tt1 = rtH.read('TT-101'), e1 = rtH.read('E-101'), tvA = rtH.tv('E-101'), cold1 = rtH.drinkT(), foam1 = rtH.foam();
  const stepsTV = [1, 2, 3, 4].map(() => rtH.tvStep('E-101'));
  for (let i = 0; i < 30000; i++) rtH.fill(0.01, i % 180 < 50, true);
  const tWarm = rtH.drinkT(), foamW = rtH.foam(), gushW = rtH.gush(), e2 = rtH.read('E-101'), tt2 = rtH.read('TT-101');
  check(G, 'on the line: the drink\'s temperature', tt1.t <= PI.HEAT.cold && /°C$/.test(tt1.text) && Math.abs(tt1.t - cold1) < 1 && e1.kw > 5 && e1.qw > 0.3 && tvA === 0.7 && foam1 === 0
    && eq(stepsTV, [0.8, 0.9, 1, 0]) && tWarm > 12.8 && foamW > 0.2 && gushW > 0.03 && e2.kw === 0 && e2.qw === 0 && tt2.t > 12.8,
    `TT-101 reads ${tt1.text} (the filler gets ${cold1.toFixed(1)} °C, ${Math.round(e1.kw)} kW into ${e1.qw.toFixed(2)} L/s of ice water); the valve press goes ${stepsTV.map(v => Math.round(v * 100) + '%').join(', ')}; `
      + `5 minutes with it shut: ${tWarm.toFixed(1)} °C at the filler, ${Math.round(foamW * 100)}% of the flow foams over, ${(gushW * 100).toFixed(1)}% gushes out after the valve shuts`);

  // ---------- The HUD row and Put it in service ----------
  const fh = clone(f5), rows = [];
  rows.push(PI.row(fh)[1]); PI.setDraft(fh, base); rows.push(PI.row(fh)[1]);
  const early = PI.install(fh, ctx);
  const failed = PI.normSys(clone(base)); failed.runs[0].h = 'high'; PI.setDraft(fh, failed); PI.saveTest(fh, PI.commission(failed, ctx)); rows.push(PI.row(fh)[1]); const noFail = PI.install(fh, ctx);
  PI.setDraft(fh, base); PI.saveTest(fh, PI.commission(base, ctx)); rows.push(PI.row(fh)[1]); const yes = PI.install(fh, ctx); rows.push(PI.row(fh)[1]);
  const moved = clone(base); moved.eq[0].x += 0.5; PI.setDraft(fh, moved); const stale = !PI.testOf(fh, ctx); rows.push(PI.row(fh)[1]);
  const kept = F.norm(clone(fh)); const keepOK = eq(PI.installed(kept), base) && eq(PI.draft(kept), PI.normSys(moved));
  PI.uninstall(fh); rows.push(PI.row(fh)[1]);
  const wantRows = ['Not piped yet: the filler uses a temporary tote', 'Planned, not tested yet', 'Planned, failed its water test', 'Passed its water test, not in service yet', 'In service', 'In service, changes planned', 'Planned, not tested yet'];
  check(G, 'HUD row and Put it in service', eq(rows, wantRows) && !early && !noFail && yes && stale && keepOK && F.readout(kept).some(r => r[0] === 'Product piping'),
    rows.join(' / ') + `; Put it in service needs a passed test of this system (${early || noFail ? 'NOT' : 'yes'}), a change needs a new test`);

  // ---------- A line with your piping ----------
  const runLine = (f, secs, hook) => {
    P.seed(11);
    const M = F.machines(f), ev = [];
    for (const m of M) { m.plc = new P.PLC(); m.plc.load(m.good); m.loto = { power: true }; }
    for (let i = 0; i < secs * 100; i++) {
      const t = i / 100;
      if (hook) hook(t, M);
      for (const x of M) { x.sim.startHeld = t > 0.5 && t < 0.8; x.sim.resetHeld = false; }
      for (const x of M) { x.plc.setInputs(FL.elecIn(x, x.sim.inputs(), 0.01)); x.plc.setAnalog(P.lx.ai(x.sim)); x.plc.scan(10); x.sim.applyOutputs(FL.elecOut(x, x.plc.out())); x.sim.setAO(x.plc.AO); x.sim.step(0.01); }
      for (const x of M) { for (const e of x.sim.events) ev.push(e); x.sim.events.length = 0; }
    }
    return { M, ev, rt: M[0].line.product || null, stats: M[0].line.stats, cnt: BT.counters(M[6]), inc: M.reduce((a, x) => a + (x.sim.incidents || 0), 0) };
  };
  const inServ = size => { const f = job(size), c = PI.ctxOf(f), s = PI.suggest(c); PI.setDraft(f, s); PI.saveTest(f, PI.commission(s, c)); PI.install(f, c); return F.norm(clone(f)); };
  const lineRes = [];
  for (const size of ['500', '1000']) {
    const tote = runLine(F.norm(clone(job(size))), 300), piped = runLine(inServ(size), 300);
    const want = size === '500' ? 500 : 1000, fills = piped.M[0].line.items.filter(it => it.fill > 0 && it.capped).map(it => it.fill);
    lineRes.push({ size, tote: tote.cnt.a, piped: piped.cnt.a, bad: piped.cnt.bad + piped.inc, rt: !!piped.rt && !tote.rt, made: piped.stats.made, toteMade: tote.stats.made, fillsOK: fills.every(v => Math.abs(v - want) / want < 0.02) });
  }
  const lineOK = lineRes.every(r => r.rt && r.piped >= r.tote && r.piped >= 8 && !r.bad && r.made >= r.toteMade && r.fillsOK);
  check(G, 'a line with your piping', lineOK, lineRes.map(r => `${r.size} mL: ${r.piped} good cases (temporary tote ${r.tote}), ${r.made} bottles made (tote ${r.toteMade}), ${r.bad} bad${r.fillsOK ? '' : ', SOME FILLS OFF'}${r.rt ? '' : ', NOT ON YOUR PIPING'}`).join('; '));
  // shut the suction valve from 60 s to 120 s: the filler starves (said once), nothing underfilled leaves, and it picks up again
  let rtS = null;
  const sh = runLine(inServ('500'), 200, (t, M) => { rtS = M[0].line.product; if (Math.abs(t - 60) < 0.005) rtS.toggleValve('HV-101'); if (Math.abs(t - 120) < 0.005) rtS.toggleValve('HV-101'); });
  const nStarve = sh.ev.filter(e => /no drink getting in/.test(e)).length, under = sh.cnt.bad; // the filler passes its supply's events on as its own
  check(G, 'a shut valve starves the filler', nStarve === 1 && !under && sh.cnt.a >= 2 && sh.stats.made < lineRes[0].made * 200 / 300,
    `${sh.stats.made} bottles in 200 s with HV-101 shut for a minute (${Math.round(lineRes[0].made * 200 / 300)} with it open), ${sh.cnt.a} good cases, ${under} bad, "no drink getting in" said ${nStarve} time${nStarve === 1 ? '' : 's'}`);
  // (Part 3c) shut the ice-water valve at 1 s: warm drink foams out of the bottles, they leave the filler low and get thrown out,
  // the filler says why (once), and the foam and the gushes go down the drain
  const warm = runLine(inServ('500'), 240, (t, M) => { if (Math.abs(t - 1) < 0.005) M[0].line.product.st.tv['E-101'] = 0; });
  const fW = warm.M.find(m => m.st === 'filler'), nWarm = warm.ev.filter(e => /foams out of the bottles/.test(e)).length, nLow = warm.ev.filter(e => /left the filler with/.test(e)).length;
  const cold = runLine(inServ('500'), 120), fC0 = cold.M.find(m => m.st === 'filler');
  check(G, 'warm drink foams out of the bottles', nWarm === 1 && nLow >= 5 && warm.stats.rejected >= 5 && !warm.cnt.bad && fW.sim.foamed > 1000 && warm.M[0].line.toDrain > 1 && !(fC0.sim.foamed > 0) && !cold.ev.some(e => /foams out|left the filler with/.test(e)),
    `ice water shut: ${nLow} bottles left the filler low, the camera pushed ${warm.stats.rejected} off (${warm.cnt.bad} bad cases), ${(fW.sim.foamed / 1000).toFixed(1)} L foamed (${warm.M[0].line.toDrain.toFixed(1)} L down the drain), "foams out of the bottles" said ${nWarm} time${nWarm === 1 ? '' : 's'}; `
      + `with it open: ${fC0.sim.foamed ? 'SOME' : 'no'} foam`);
  // a system put in service before Part 3c (no exchanger) comes out of service, and the HUD says why
  const fo = inServ('500'); fo.pipes.product.installed = PI.normSys(noHx(clone(base)));
  const fo2 = F.norm(clone(fo)), rowO = PI.row(fo2), Mo = F.machines(fo2);
  check(G, 'an older system needs an exchanger', !Mo[0].line.product && rowO[2] === 'bad' && /needs a heat exchanger now/.test(rowO[1]) && !PI.inService(fo2), `HUD "${rowO[1]}"`);
  // move the filler a metre: the piping comes out of service until it passes its water test again (the line goes back to the
  // temporary tote, and the HUD says so); a test where it stands now puts it back. A tank in a machine's way can't stay in service.
  const fm = inServ('500'); fm.layout = clone(fm.layout); fm.layout.m[2].x += 1; fm.plan = fm.layout;
  const fm2 = F.norm(clone(fm)), Mf = F.machines(fm2), rowM = PI.row(fm2), cM = PI.ctxOf(fm2), svcM = PI.inService(fm2);
  PI.saveTest(fm2, PI.commission(PI.draft(fm2), cM)); const back = PI.install(fm2, cM), Mb = F.machines(F.norm(clone(fm2)));
  const fh2 = inServ('500'); fh2.pipes.product.installed.eq[0].x = 13; fh2.pipes.product.installed.eq[0].z = 5; // T-101 on the filler
  const rowH = PI.row(fh2), Mh = F.machines(F.norm(clone(fh2)));
  check(G, 'a moved filler takes it out of service', F.validate(fm2, fm2.layout).ok && Mf.length === 7 && !Mf[0].line.product && !svcM && rowM[2] === 'bad' && /moved: test the piping again/.test(rowM[1])
    && back && !!Mb[0].line.product && PI.row(fm2)[1] === 'In service' && !Mh[0].line.product && /no longer fits/.test(rowH[1]),
    `filler moved 1 m: on the temporary tote, HUD "${rowM[1]}"; tested again where it stands: back in service; a tank on the filler: "${rowH[1]}"`);
};
