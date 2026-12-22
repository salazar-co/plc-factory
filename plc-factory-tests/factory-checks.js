// Checks on your own factory (step 6, plc-factory/js/factory.js), without the 3D game:
//  - the level is on the plant list, and the products, sizes, rates and line steps hang together
//    (bottled drinks has the bottling plant's seven machines, and 480 a shift is about what that plant makes)
//  - a saved job is cleaned up the same way every time (unknown or locked choices fall back), and survives a save round trip
//  - takt time, the job board and the HUD readout say the right things
//  - the hall: the line area, the switchboard's keep-clear space, the docks and the job board don't overlap; you can walk
//    from the door to everything you can use, and reach it (the same collision rules as the 3D view)
//  - the switchboard's numbers agree with each other (transformer size, main breaker, fault current, breaker rating, arc flash
//    label) and its power meter reads a healthy, unloaded 480 V supply
//  - Part 1, the layout planner: link conveyor routes (straight, jog, U-turn, loop) start and end where they should and only
//    turn 90 degrees; the suggested layout passes every check; overlaps, the line area and enclosed machines are caught; a saved
//    layout is cleaned up; the built line is the bottling machines on your floor plan, products stay on the belts, and it runs
//  - Part 2, machines you build from parts (machinekit.js): the parts catalog; a saved build is cleaned up; the machine maker's
//    drawing of each machine passes its commissioning test for both bottle sizes; 28 beginner builds (the wrong sensor, an eye
//    in the wrong place, a missing gate...) pass or fail as they should, each with the right reason; the drawing's measures and
//    the labeler's program follow the parts; Install it needs a passed test of the same build; your machine stands on the line
//    with its devices, I/O texts and program, and comes off again; a line of the maker's builds runs exactly like the stand-ins,
//    and a line of moved and changed builds makes good cases
'use strict';

module.exports = function factoryChecks(P, check) {
  const F = P.FACTORY, H = F.HALL, M = F.MSB, G = 'factory';
  if (!F) { check(G, 'factory.js loaded', false, 'P.FACTORY is missing'); return; }

  // ---------- The level ----------
  const pl = (P.PLANTS || []).find(p => p.id === 'factory');
  check(G, 'on the plant list', pl && pl.built && pl.level === 6 && pl.own, pl ? `level ${pl.level}, ${pl.built ? 'open' : 'not open'}` : 'missing');

  // ---------- Products ----------
  const plantIds = new Set((P.PLANTS || []).map(p => p.id));
  const open = F.PRODUCTS.filter(p => p.open).map(p => p.id);
  const badPlant = F.PRODUCTS.filter(p => !plantIds.has(p.plant)).map(p => p.id);
  check(G, 'products', F.PRODUCTS.length === 5 && open.join() === 'bottles' && !badPlant.length && F.PRODUCTS.every(p => p.steps.length >= 6),
    `${F.PRODUCTS.length} products, open: ${open.join(', ')}${badPlant.length ? ', no plant for ' + badPlant.join(', ') : ''}`);
  const bot = F.product('bottles'), BT = P.BOTTLE;
  const ideal = BT ? BT.B.CASE * F.SHIFT_S / BT.B.IDEAL_S : 0;
  check(G, 'bottled drinks = the bottling line', BT && bot.steps.length === BT.TYPES.length && Math.abs(bot.ideal - ideal) / ideal < 0.01 && Math.abs(480 - ideal) / ideal < 0.05,
    BT ? `${bot.steps.length} steps for ${BT.TYPES.length} machines; that line makes ${ideal.toFixed(0)} a shift, 480 is ${Math.round(Math.abs(480 - ideal) / ideal * 100)}% off` : 'no bottling module');

  // ---------- The job ----------
  const d = F.defaults(), eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const cases = [
    [null, null, 'no job'],
    ['x', null, 'not an object'],
    [{}, { name: 'My bottling plant', product: 'bottles', size: '500', rate: 480 }, 'empty job gets the defaults'],
    [{ name: '  Riverside   Drinks ', product: 'bottles', size: 'both', rate: 960 }, { name: 'Riverside Drinks', product: 'bottles', size: 'both', rate: 960 }, 'spaces tidied'],
    [{ name: 'X'.repeat(60), product: 'bottles', size: '1000', rate: '720' }, { name: 'X'.repeat(40), size: '1000', rate: 720 }, 'long name cut, rate as text'],
    [{ name: 'Bread co', product: 'bread', size: 'big', rate: 100 }, { name: 'Bread co', product: 'bottles', size: '500', rate: 480 }, 'locked product falls back'],
    [{ product: 'nope', size: '2000', rate: 7 }, { name: d.name, product: 'bottles', size: '500', rate: 480 }, 'unknown choices fall back']];
  const bad = [];
  for (const [inp, want, label] of cases) {
    const got = F.norm(inp);
    if (want === null ? got !== null : !got || Object.keys(want).some(k => got[k] !== want[k]) || got.v !== 1) bad.push(label + ': ' + JSON.stringify(got));
  }
  const job = F.norm({ name: 'Riverside Drinks', product: 'bottles', size: '1000', rate: 720, created: 1, changed: 2 });
  const round = F.norm(JSON.parse(JSON.stringify(job)));
  check(G, 'saved job clean-up', !bad.length && eq(round, job) && round.created === 1, bad.length ? bad[0] : `${cases.length} cases, save round trip keeps it`);

  // ---------- Takt time, the board and the HUD ----------
  const rows = bot.rates.map(r => F.rateText(bot, r));
  const taktOK = bot.rates.every(r => Math.abs(F.takt({ rate: r }) - 900 / r) < 1e-9) && F.fmtS(900 / 480) === '1.88' && F.fmtS(3) === '3' && F.fmtS(900 / 960) === '0.94' && F.fmtS(12.4) === '12';
  const subs = rows.map(t => t.sub).join(' | ');
  check(G, 'takt time', taktOK && subs === '20 a minute, one every 3 s | 32 a minute, one every 1.88 s | 48 a minute, one every 1.25 s | 64 a minute, one every 0.94 s' && rows.every(t => t.note),
    subs);
  const b0 = F.board(null), b1 = F.board(job), r1 = F.readout(job), r0 = F.readout(null);
  const boardOK = b0.title === 'JOB BOARD' && !b0.steps.length && b1.title === 'RIVERSIDE DRINKS' && b1.lines[0] === 'Makes: Bottled drinks, 1 L'
    && b1.lines[1] === 'Target: 720 bottles a shift (48 a minute)' && b1.lines[2] === 'Takt time: 1.25 s per bottle' && b1.steps.length === 7 && b1.steps.every(s => !s.built);
  const both = F.board(F.norm({ size: 'both' })).lines[0];
  check(G, 'job board', boardOK && both === 'Makes: Bottled drinks, 500 mL and 1 L', boardOK ? b1.lines.join(' / ') : JSON.stringify(b1));
  const ro = Object.fromEntries(r1.map(r => [r[0], r[1]]));
  check(G, 'HUD readout', ro.Makes === 'Bottled drinks, 1 L' && ro.Target === '720 a shift' && ro['Takt time'] === '1.25 s per bottle' && ro['Line steps built'] === '0 of 7' && r0[0][1] === 'Not picked yet',
    r1.map(r => r[0] + ': ' + r[1]).join(', '));
  const st = F.steps(Object.assign({}, job, { built: { fill: true, cap: true } }));
  check(G, 'line steps', st.length === 7 && st.filter(s => s.built).map(s => s.id).join() === 'fill,cap' && st.every(s => s.does), st.map(s => s.name).join(', '));

  // ---------- The hall ----------
  const B = H.build, OB = F.obstacles(), R = 0.3, EYE = 1.62, REACH = 2.6;
  const inside = (r, o) => r[0] >= o[0] && r[1] <= o[1] && r[2] >= o[2] && r[3] <= o[3];
  const overlap = (a, b) => a[0] < b[1] && a[1] > b[0] && a[2] < b[3] && a[3] > b[2];
  const hall = [H.x0, H.x1, H.z0, H.z1], area = [B.x0, B.x1, B.z0, B.z1];
  const keep = [H.msb.x0, H.msb.x1, H.z0 + H.msb.d, H.z0 + H.msb.d + M.space];
  const hits = OB.filter(o => overlap(o, area));
  const keepHit = OB.filter(o => overlap(o, keep));
  check(G, 'hall layout', inside(area, hall) && !hits.length && !keepHit.length && !overlap(keep, area) && H.spawn.z > B.z1 && H.board.z > B.z1,
    `line area ${B.x1 - B.x0} x ${B.z1 - B.z0} m in a ${H.x1 - H.x0} x ${H.z1 - H.z0} m hall${hits.length ? ', ' + hits.length + ' obstacles in it' : ''}${keepHit.length ? ', something in the keep-clear space' : ''}`);

  // Walk: the 3D view's rules (walls 0.35 m in, obstacles grown by the tech's 0.3 m), on a 0.1 m grid from the door
  const bounds = [H.x0 + 0.35, H.x1 - 0.35, H.z0 + 0.35, H.z1 - 0.35];
  const collides = (x, z) => x < bounds[0] || x > bounds[1] || z < bounds[2] || z > bounds[3] || OB.some(([x0, x1, z0, z1]) => x > x0 - R && x < x1 + R && z > z0 - R && z < z1 + R);
  const S = 0.1, nx = Math.round((H.x1 - H.x0) / S), nz = Math.round((H.z1 - H.z0) / S), seen = new Uint8Array(nx * nz);
  const cx = i => H.x0 + (i + 0.5) * S, cz = j => H.z0 + (j + 0.5) * S;
  const si = Math.floor((H.spawn.x - H.x0) / S), sj = Math.floor((H.spawn.z - H.z0) / S);
  const startOK = !collides(H.spawn.x, H.spawn.z);
  const q = [[si, sj]]; seen[sj * nx + si] = 1; let n = 0;
  while (q.length) {
    const [i, j] = q.pop(); n++;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= nx || b >= nz || seen[b * nx + a]) continue;
      if (collides(cx(a), cz(b))) continue; seen[b * nx + a] = 1; q.push([a, b]);
    }
  }
  const reach = [];
  for (const u of F.uses()) {
    let best = Infinity;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (seen[j * nx + i]) {
      const dd = Math.hypot(cx(i) - u.at[0], EYE - u.at[1], cz(j) - u.at[2]) - u.size / 2; if (dd < best) best = dd;
    }
    reach.push([u.action, best]);
  }
  const far = reach.filter(r => r[1] > REACH - 0.4);
  // the compressor room has a way in, and the whole line area is open floor you can walk on
  const room = [H.comp.x0 + 1, H.comp.x1 - 1, H.comp.z0 + 1, H.comp.z1 - 1], walkable = (r) => { let k = 0, t = 0; for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const x = cx(i), z = cz(j); if (x > r[0] && x < r[1] && z > r[2] && z < r[3]) { t++; if (seen[j * nx + i]) k++; } } return t ? k / t : 0; };
  const inRoom = walkable(room), onArea = walkable([B.x0 + 0.5, B.x1 - 0.5, B.z0 + 0.5, B.z1 - 0.5]);
  check(G, 'walk to everything', startOK && !far.length && inRoom > 0.6 && onArea > 0.999,
    `${(n * S * S).toFixed(0)} m² walkable; closest reach ${reach.map(r => r[0] + ' ' + r[1].toFixed(2) + ' m').join(', ')}; compressor room ${Math.round(inRoom * 100)}%, line area ${Math.round(onArea * 100)}% open`);

  // ---------- MSB-1 ----------
  const fla = M.xfmr.kva * 1000 / (Math.sqrt(3) * M.volts), maxFault = fla / (M.xfmr.z / 100) / 1000;
  const fd = F.feeders(null);
  check(G, 'switchboard ratings', Math.abs(fla - M.main) / M.main < 0.02 && M.bus >= M.main && M.fault <= maxFault && M.aic > maxFault && fd.length === M.feeders && fd.every(f => f.spare) && Math.abs(M.volts / Math.sqrt(3) - M.ln) < 1,
    `T-1 ${M.xfmr.kva} kVA gives ${fla.toFixed(0)} A for a ${M.main} A main; bolted fault at most ${maxFault.toFixed(1)} kA (label ${M.fault} kA, breakers ${M.aic} kA); ${fd.length} spare feeders`);
  const A = M.arc, m = v => parseFloat(String(v));
  check(G, 'arc flash label', A.energy > 1.2 && m(A.boundary) > m(A.limited) && m(A.limited) === 1.0 && m(A.restricted) === 0.3 && /457 mm/.test(A.dist) && /^\d{4}-\d\d-\d\d$/.test(A.date) && M.space >= 1.07,
    `${A.energy} cal/cm² at ${A.dist}, boundary ${A.boundary}, approach ${A.limited} / ${A.restricted}, ${M.space} m clear in front`);
  let worst = { ll: 0, ln: 0, hz: 0, ub: 0 }, amps = 0;
  for (let t = 0; t < 600; t += 0.7) {
    const r = F.meter(t);
    for (const v of [r.vab, r.vbc, r.vca]) worst.ll = Math.max(worst.ll, Math.abs(v - 480) / 480);
    worst.ln = Math.max(worst.ln, Math.abs(r.van - r.vab / Math.sqrt(3)), Math.abs(r.vbn - r.vbc / Math.sqrt(3)), Math.abs(r.vcn - r.vca / Math.sqrt(3)));
    worst.hz = Math.max(worst.hz, Math.abs(r.hz - 60)); worst.ub = Math.max(worst.ub, r.unbalance); amps += r.amps.reduce((a, b) => a + b, 0) + r.kw;
  }
  check(G, 'power meter', worst.ll < 0.01 && worst.ln < 0.01 && worst.hz < 0.05 && worst.ub < 1 && amps === 0,
    `voltage within ${(worst.ll * 100).toFixed(2)}% of 480 V, ${worst.hz.toFixed(3)} Hz off 60, unbalance up to ${worst.ub.toFixed(2)}%, no load`);

  // ---------- Part 1: the line layout ----------
  const cat = F.catalog(job), BT2 = P.BOTTLE;
  check(G, 'line catalog', cat.length === 7 && cat.map(c => c.type).join() === BT2.TYPES.join() && cat.map(c => c.step.id).join() === bot.steps.map(x => x.id).join() && cat.every(c => c.name === BT2.NAMES[c.type]) && F.catalog(F.norm({ product: 'bread' })).length === 7,
    cat.map(c => c.name + ' (' + c.step.name + ')').join(', '));
  // routes: from the outfeed of a to the infeed of b, 90 degree turns only, out of a and into b the way each one runs
  const rnd = (() => { let k = 7; return () => (k = (k * 16807) % 2147483647) / 2147483647; })();
  const routeBad = []; let nRoutes = 0;
  const routeOK = (a, b, r) => {
    const S2 = F.segs(r.pts), [ox, oz] = F.outfeed(a), last = r.pts[r.pts.length - 1];
    const len = S2.reduce((t, [u, w]) => t + Math.abs(w[0] - u[0]) + Math.abs(w[1] - u[1]), 0);
    return r.pts[0][0] === ox && r.pts[0][1] === oz && last[0] === b.x && last[1] === b.z && S2.length >= 1 && S2.every(([u, w]) => (u[0] === w[0]) !== (u[1] === w[1]))
      && S2[0][0][1] === S2[0][1][1] && (S2[0][1][0] - S2[0][0][0]) * a.dir > 0 && S2[S2.length - 1][0][1] === S2[S2.length - 1][1][1] && (S2[S2.length - 1][1][0] - S2[S2.length - 1][0][0]) * b.dir > 0
      && Math.abs(len - r.len) < 1e-9;
  };
  for (let t = 0; t < 400; t++) {
    const a = { x: Math.round(-4 + rnd() * 30), z: Math.round(3 + rnd() * 14), dir: rnd() < 0.5 ? 1 : -1 }, b = { x: Math.round(-4 + rnd() * 30), z: Math.round(3 + rnd() * 14), dir: rnd() < 0.5 ? 1 : -1 };
    const rs = F.routes(a, b); nRoutes += rs.length;
    if (!rs.length) routeBad.push('none for ' + JSON.stringify([a, b]));
    rs.forEach((r, k) => { if (!routeOK(a, b, r) || (k && r.len < rs[k - 1].len)) routeBad.push(r.kind + ' ' + JSON.stringify([a, b, r.pts])); });
  }
  const r1s = F.routes({ x: 0, z: 5, dir: 1 }, { x: 8, z: 5, dir: 1 })[0], ru = F.routes({ x: 0, z: 5, dir: 1 }, { x: 5, z: 12, dir: -1 })[0], rj = F.routes({ x: 0, z: 5, dir: 1 }, { x: 9, z: 7, dir: 1 })[0];
  const kinds = r1s.kind === 'straight' && r1s.len === 3 && ru.kind === 'uturn' && ru.len === 9 && rj.kind === 'jog' && rj.len === 6;
  check(G, 'link conveyor routes', !routeBad.length && kinds, routeBad.length ? routeBad.length + ' bad, e.g. ' + routeBad[0] : `${nRoutes} routes for 400 pairs of machines; in a row ${r1s.kind} ${r1s.len} m, next row ${ru.kind} ${ru.len} m, offset ${rj.kind} ${rj.len} m`);
  // the suggested layout: every check passes; its links are the bottling plant's buffers or longer
  const sug = F.suggest(job), vs = F.validate(job, sug);
  const lens = vs.links.map(k => k && k.len);
  check(G, 'suggested layout', vs.ok && vs.checks.length === 4 && vs.plan && vs.plan.place.length === 7 && lens.every(x => x >= 3) && vs.links.every((k, i) => vs.plan.ext[i] === k.len && vs.plan.turns[i].length === k.pts.length),
    vs.checks.map(c => (c.ok ? 'ok ' : 'NO ') + c.id).join(', ') + '; links ' + lens.join(', ') + ' m');
  // what the checks catch
  const fails = [], with1 = (i, q) => { const L2 = JSON.parse(JSON.stringify(sug)); L2.m[i] = q; return L2; }, failing = v2 => v2.checks.filter(c => !c.ok).map(c => c.id).join();
  const vO = F.validate(job, with1(1, { x: 0, z: 5, dir: 1 })); if (vO.ok || !/clear/.test(failing(vO)) || !vO.bad.m[0] || !vO.bad.m[1]) fails.push('two machines on top of each other: ' + failing(vO));
  const vA = F.validate(job, with1(0, { x: -7, z: 5, dir: 1 })); if (vA.ok || !/area/.test(failing(vA)) || vA.bad.m[0] !== 'out') fails.push('outside the line area: ' + failing(vA));
  const vP = F.validate(job, with1(6, null)); if (vP.ok || failing(vP) !== 'placed' || vP.plan) fails.push('one machine not placed: ' + failing(vP));
  const enc = F.emptyLayout(7); enc.m[0] = { x: 0, z: 10, dir: 1 }; enc.m[1] = { x: 12, z: 10, dir: -1 }; // the rinser faces back: its conveyor loops round its operator side
  const vE = F.validate(job, enc); if (!/walk/.test(failing(vE)) || !vE.bad.use[1] || vE.links[0].kind !== 'loop') fails.push('machine fenced in by its conveyor: ' + failing(vE));
  // a route you pick is kept (the third U-turn after the filler, 2 m wider), and is checked like any other
  const vX = F.validate(job, Object.assign(JSON.parse(JSON.stringify(sug)), { r: [-1, -1, 2, -1, -1, -1] }));
  if (vX.links[2].pick !== 2 || vX.links[2].auto || vX.links[2].kind !== 'uturn' || vX.links[2].len !== 13 || !vX.ok) fails.push('a picked route: ' + JSON.stringify(vX.links[2]));
  check(G, 'layout checks catch problems', !fails.length, fails.length ? fails.join('; ') : 'machines on top of each other, outside the area, one missing, a machine fenced in by its own conveyor; a picked route is kept');
  // saved layouts
  const nl = F.normLayout({ v: 3, m: [{ x: '4.4', z: 7, dir: -1 }, null, 'x', { x: 1e9, z: 2, dir: 1 }, { x: 2, z: 3, dir: 5 }], r: [2, -7, 'a', 99] }, 7);
  const nlOK = nl && nl.m.length === 7 && nl.m[0].x === 4 && nl.m[0].dir === -1 && nl.m[1] === null && nl.m[2] === null && nl.m[3] === null && nl.m[4].dir === 1 && nl.m[6] === null && nl.r.join() === '2,-1,-1,-1,-1,-1'
    && F.normLayout('junk', 7) === null && F.normLayout({ m: [] }, 0) === null;
  const kept = F.norm(Object.assign({}, job, { plan: sug, layout: sug })), dropped = F.norm(Object.assign({}, job, { plan: 'x', layout: { m: 'y' } }));
  check(G, 'saved layout clean-up', nlOK && eq(kept.plan, sug) && eq(kept.layout, sug) && !('plan' in dropped) && !('layout' in dropped), nlOK ? 'bad numbers, directions and route picks fixed; junk layouts dropped' : JSON.stringify(nl));
  const rowOf = f => F.readout(f).find(r => r[0] === 'Layout')[1];
  const planned = Object.assign({}, job, { plan: sug }), builtJ = Object.assign({}, job, { plan: sug, layout: sug }), changedJ = Object.assign({}, job, { plan: with1(6, null), layout: sug });
  check(G, 'layout on the HUD', rowOf(job) === 'Not planned yet' && rowOf(planned) === 'Planned, not built yet' && rowOf(builtJ) === 'Built' && rowOf(changedJ) === 'Built, changes planned', [job, planned, builtJ, changedJ].map(rowOf).join(' / '));
  // the built line: the bottling machines, on your floor plan, with your conveyors
  const half = F.norm(Object.assign({}, job, { size: '500', layout: sug })), MS = F.machines(half), LN = MS[0] && MS[0].line;
  const placeOK = MS.length === 7 && MS.every((m, i) => m.id === 'f' + (i + 1) && m.origin[0] === sug.m[i].x && m.origin[1] === sug.m[i].z && m.rot === (sug.m[i].dir > 0 ? 0 : Math.PI) && m.line === LN && P.faults.PARTS[m.id]);
  // products stay on a belt: every point along the line is over a machine's belt or a link conveyor
  const onBelt = (x, z) => sug.m.some(q => { const r = F.rectW(q, [0, 5, -0.62, 0.62]); return x >= r[0] - 0.01 && x <= r[1] + 0.01 && z >= r[2] - 0.01 && z <= r[3] + 0.01; })
    || vs.links.some(k => F.segs(k.pts).some(([u, w]) => { const r = F.segRect(u, w, 0.46); return x >= r[0] && x <= r[1] && z >= r[2] && z <= r[3]; }));
  let off = 0, pts = 0;
  for (let x = 0; x <= LN.x1; x += 0.25) { const w = P.PACK.lineToWorld(LN, x); pts++; if (!onBelt(w.x, w.z)) off++; }
  check(G, 'built line', placeOK && !off && LN.size === 500 && MS[2].sim.sizeSel === 500 && Math.abs(LN.x1 - (7 * 5 + lens.reduce((a, b2) => a + b2, 0))) < 1e-6,
    `${MS.map(m => m.id).join(' ')}, line ${LN.x1} m, ${pts - off} of ${pts} points along it over a belt, filler recipe ${MS[2].sim.sizeSel} mL`);
  // and it runs: start it, 300 s, cases on pallets and nothing bad (the same programs as the bottling plant)
  P.seed(11);
  for (const m of MS) { m.plc = new P.PLC(); m.plc.load(m.good); m.loto = { power: true }; }
  const FL = P.faults;
  for (let i = 0; i < 30000; i++) {
    const t = i / 100;
    for (const x of MS) { x.sim.startHeld = t > 0.5 && t < 0.8; x.sim.resetHeld = false; }
    for (const x of MS) { x.plc.setInputs(FL.elecIn(x, x.sim.inputs(), 0.01)); x.plc.setAnalog(P.lx.ai(x.sim)); x.plc.scan(10); x.sim.applyOutputs(FL.elecOut(x, x.plc.out())); x.sim.setAO(x.plc.AO); x.sim.step(0.01); }
    for (const x of MS) x.sim.events.length = 0;
  }
  const cnt = BT2.counters(MS[6]), inc = MS.reduce((a, x) => a + (x.sim.incidents || 0), 0);
  check(G, 'built line runs', cnt.a >= 8 && !cnt.bad && !inc, `${cnt.a} good cases in 300 s, ${cnt.bad} bad, ${inc} incidents, OEE ${Math.round(LN.oee().oee * 100)}%`);
  // ---------- Part 2: machines you build from parts (machinekit.js) ----------
  const MK = P.MK;
  if (!MK) { check(G, 'machinekit.js loaded', false, 'P.MK is missing'); return; }
  const K = MK.DEVS, dKinds = Object.keys(K);
  // the catalog: a head for every machine of the line, a price on everything, a device kind for every job
  const headBad = MK.TYPES.filter(t => { const h = MK.HEADS[t]; return !(h.min <= h.x && h.x <= h.max && h.price > 0 && h.does && h.does.length && h.comes && h.comes.length); });
  const jobBad = MK.TYPES.flatMap(t => MK.JOBS[t].filter(j => !dKinds.some(k => (j.dev === 'sense' ? K[k].sense : j.dev === k))).map(j => t + ' ' + j.tag));
  const makerBad = MK.TYPES.filter(t => !eq(MK.normBuild(MK.makerBuild(t)), MK.makerBuild(t)));
  const pr = MK.price(MK.makerBuild('filler'));
  check(G, 'Part 2: parts catalog', MK.TYPES.join() === (BT2.KINDS || BT2.TYPES).join() && !headBad.length && dKinds.length === 9 && dKinds.every(k => K[k].price > 0 && K[k].blurb && K[k].sees) && !jobBad.length && !makerBad.length
    && pr.total === MK.FRAME.price + MK.HEADS.filler.price + K.pe_clear.price,
    `${MK.TYPES.length} heads, ${dKinds.length} device kinds; maker's filler ${MK.money ? MK.money(pr.total) : pr.total}${headBad.length ? '; bad heads ' + headBad : ''}${jobBad.length ? '; no device for ' + jobBad : ''}${makerBad.length ? '; maker builds not clean ' + makerBad : ''}`);
  // a saved build is cleaned up: numbers clamped, unknown parts dropped, a job only on a device that can do it, one device per job
  const nb = MK.normBuild({ type: 'filler', head: { x: 9 }, dev: [{ id: 1, kind: 'gate', job: 'PE_FILL', x: 2, h: 0.1 }, { id: 2, kind: 'pe_clear', job: 'PE_FILL', x: -3, h: 5 },
    { id: 3, kind: 'pe_clear', job: 'PE_FILL', x: 2.6, h: 0.1 }, { id: 3, kind: 'laser', x: 1 }, { id: 'z', kind: 'ultra', job: 'BOGUS', x: '2', h: null }] });
  const nbWant = { v: 1, type: 'filler', head: { x: 4.2 }, dev: [{ id: 1, kind: 'gate', job: null, x: 2, h: 0 }, { id: 2, kind: 'pe_clear', job: 'PE_FILL', x: 0.05, h: 0.6 },
    { id: 3, kind: 'pe_clear', job: null, x: 2.6, h: 0.1 }, { id: 4, kind: 'ultra', job: null, x: 2.5, h: 0.125 }] };
  const many = MK.normBuild({ type: 'rinser', dev: Array.from({ length: 20 }, (_, i) => ({ id: i + 1, kind: 'pe_diffuse', x: 1 + i * 0.1, h: 0.1 })) });
  check(G, 'Part 2: saved build clean-up', eq(nb, nbWant) && many.dev.length === 16 && MK.normBuild(null) === null && MK.normBuild({ type: 'nope' }) === null && MK.normBuild({ type: 'filler' }, 'capper') === null
    && MK.draft({ builds: { capper: { type: 'filler' } } }, 'capper').type === 'capper', eq(nb, nbWant) ? 'head and parts clamped, a laser dropped, jobs only where they fit, at most 16 parts, a filler build is not a capper' : JSON.stringify(nb));

  // the machine maker's drawing of each machine passes its commissioning test, for both bottle sizes, at least as fast as the line needs
  const fb = F.norm({ product: 'bottles', size: 'both', rate: 480 });
  const mk = MK.TYPES.map(t => ({ t, r: MK.commission(MK.makerBuild(t), fb, {}) }));
  // (Part 6d) the monoblock is the one slower than a 480 line at 1 L (one valve and one chuck on one belt): the planner says so
  const mkBad = mk.filter(x => !x.r.pass || !(x.r.perMin >= x.r.need * (x.t === 'fillcap' ? 0.9 : 1)) || x.r.runs.length !== (x.t === 'palletizer' ? 1 : 2));
  check(G, 'Part 2: maker\'s builds pass', !mkBad.length, mkBad.length ? mkBad.map(x => x.t + ': ' + x.r.runs.map(r => r.name + ' ' + (r.pass ? 'pass' : 'fail')).join(', ')).join('; ')
    : mk.map(x => `${x.t} ${x.r.perMin.toFixed(0)}/min`).join(', ') + ` (the line needs ${mk[0].r.need.toFixed(0)}/min)`);

  // the lessons: builds that a beginner would make, and whether they pass, with the reason the test gives
  const BB = (t, fn) => { const b = MK.makerBuild(t); fn(b); return b; }, dv = (b, j) => b.dev.find(d => d.job === j);
  const lessons = [
    ['filler eye at the valve', BB('filler', b => { dv(b, 'PE_FILL').x = 2.5; }), false, /centre was 5\.5 cm before it/],
    ['filler diffuse eye', BB('filler', b => { dv(b, 'PE_FILL').kind = 'pe_diffuse'; }), false, /straight through a clear bottle/],
    ['filler retro eye', BB('filler', b => { dv(b, 'PE_FILL').kind = 'pe_retro'; }), false, /two edges/],
    ['filler capacitive prox', BB('filler', b => { dv(b, 'PE_FILL').kind = 'prox_cap'; }), false, /ignores an empty bottle/],
    ['filler inductive prox', BB('filler', b => { dv(b, 'PE_FILL').kind = 'prox_ind'; }), false, /only sees metal/],
    ['filler ultrasonic at 2.545', BB('filler', b => { dv(b, 'PE_FILL').kind = 'ultra'; }), true],
    ['filler ultrasonic at 2.58', BB('filler', b => { Object.assign(dv(b, 'PE_FILL'), { kind: 'ultra', x: 2.58 }); }), false, /past it/],
    ['filler eye 25 cm up', BB('filler', b => { dv(b, 'PE_FILL').h = 0.25; }), false, /higher than a 500 mL bottle/],
    ['filler eye on the neck', BB('filler', b => { dv(b, 'PE_FILL').h = 0.18; }), true],
    ['filler with no eye', BB('filler', b => { b.dev = []; }), false, /Nothing does PE_FILL/],
    ['filler head moved to 1.5 m', BB('filler', b => { b.head.x = 1.5; dv(b, 'PE_FILL').x = 1.545; }), true],
    ['capper capacitive 10 cm up', BB('capper', b => { Object.assign(dv(b, 'PE_CAP'), { kind: 'prox_cap', h: 0.1 }); }), true],
    ['capper capacitive 17 cm up', BB('capper', b => { Object.assign(dv(b, 'PE_CAP'), { kind: 'prox_cap', h: 0.17 }); }), false, /above the drink in a 500 mL bottle/],
    ['rinser eye 20 cm early', BB('rinser', b => { dv(b, 'PE_RINSE').x = 2.3; }), false, /20 cm before the air knife/],
    ['labeler pusher off a pocket', BB('blabeler', b => { dv(b, 'REJECT').x = 2.9; }), false, /short of a pocket line/],
    ['labeler pusher 5 pockets on', BB('blabeler', b => { dv(b, 'REJECT').x = 3.25; }), true],
    ['labeler camera off a pocket', BB('blabeler', b => { dv(b, 'CAMERA').x = 2.1; dv(b, 'REJECT').x = 3.1; }), false, /off a pocket line/],
    ['labeler camera before the label', BB('blabeler', b => { dv(b, 'CAMERA').x = 1.0; dv(b, 'REJECT').x = 2.0; }), false, /before the label head/],
    ['labeler with no pusher', BB('blabeler', b => { b.dev = b.dev.filter(d => d.job !== 'REJECT'); }), false, /Nothing does REJECT/],
    ['packer count on a retro eye', BB('casepacker', b => { dv(b, 'PE_COUNT').kind = 'pe_retro'; }), false, /twice per bottle/],
    ['packer diffuse eyes on the label', BB('casepacker', b => { Object.assign(dv(b, 'PE_COUNT'), { kind: 'pe_diffuse', h: 0.09 }); Object.assign(dv(b, 'ZONE_FULL'), { kind: 'pe_diffuse', h: 0.09 }); }), true],
    ['packer zone eye behind the 6th', BB('casepacker', b => { dv(b, 'ZONE_FULL').x = 2.2; }), false, /behind the 6th bottle/],
    ['packer with no gate', BB('casepacker', b => { b.dev = b.dev.filter(d => d.job !== 'GATE'); }), false, /7 bottles instead of 6/],
    ['packer gate after the count eye', BB('casepacker', b => { dv(b, 'GATE').x = 1.8; }), false, /not before the count eye/],
    ['packer gate far before the eye', BB('casepacker', b => { dv(b, 'GATE').x = 1.3; }), false, /more than one bottle/],
    ['palletizer inductive prox', BB('palletizer', b => { dv(b, 'PE_PICK').kind = 'prox_ind'; }), false, /cardboard case is invisible/],
    ['palletizer diffuse eye', BB('palletizer', b => { dv(b, 'PE_PICK').kind = 'pe_diffuse'; }), true],
    ['unscrambler with no eye', BB('unscrambler', b => { b.dev = []; }), true]
  ];
  const lessonBad = [];
  for (const [name, b, pass, why] of lessons) {
    const r = MK.commission(b, fb, {}), text = r.runs.map(x => x.why.join(' ')).join(' ');
    if (r.pass !== pass || (why && !why.test(text))) lessonBad.push(`${name}: ${r.pass ? 'passed' : 'failed'} (${text.slice(0, 160)})`);
  }
  check(G, 'Part 2: the lessons', !lessonBad.length, lessonBad.length ? lessonBad.join('; ') : `${lessons.length} builds pass or fail as they should, each with the right reason`);

  // the drawing measures: a stop offset under the valve, the 6th bottle, the pocket lines; the labeler program follows the pusher
  const ms = (t, fn) => { const b = BB(t, fn); return { b, m: MK.measure(b, fb) }; };
  const m0 = ms('filler', () => {}), m1 = ms('filler', b => { dv(b, 'PE_FILL').x = 2.5; }), m2 = ms('casepacker', b => { dv(b, 'ZONE_FULL').x = 2.8; }), m3 = ms('casepacker', b => { dv(b, 'ZONE_FULL').x = 2.2; });
  const at = (x, j) => x.m.dev[dv(x.b, j).id] || {};
  const prog = b => JSON.stringify(MK.vendorProgram(b));
  const p4 = prog(MK.makerBuild('blabeler')), p5 = prog(BB('blabeler', b => { dv(b, 'REJECT').x = 3.25; }));
  const sameProg = MK.TYPES.filter(t => t !== 'blabeler').every(t => prog(MK.makerBuild(t)) === JSON.stringify(BT2.program(t)));
  check(G, 'Part 2: measures and programs', at(m0, 'PE_FILL').ok === true && at(m1, 'PE_FILL').ok === false && at(m2, 'ZONE_FULL').ok === null && at(m3, 'ZONE_FULL').ok === false
    && MK.rejectBit(MK.makerBuild('blabeler')) === 4 && /B3:1\/4"/.test(p4) && /B3:1\/5"/.test(p5) && !/B3:1\/5"/.test(p4) && sameProg,
    `filler eye at the valve: ${at(m1, 'PE_FILL').text}; labeler program shifts to bit ${MK.rejectBit(BB('blabeler', b => { dv(b, 'REJECT').x = 3.25; }))} for a pusher 5 pockets on`);

  // the save: a draft, its test, Install it, a changed draft needs a new test, the factory job keeps it all
  const sj2 = F.norm({ product: 'bottles', size: '1000', rate: 480, layout: sug });
  const fill2 = BB('filler', b => { b.head.x = 1.5; dv(b, 'PE_FILL').x = 1.545; });
  MK.setDraft(sj2, 'filler', fill2);
  const e1 = MK.install(sj2, 'filler');
  MK.saveTest(sj2, 'filler', MK.commission(MK.draft(sj2, 'filler'), sj2, {}));
  const e2 = MK.install(sj2, 'filler');
  const stepF = MK.stepOf(sj2, 'filler');
  const afterInstall = MK.installed(sj2, 'filler') && eq(sj2.installed.filler, MK.normBuild(fill2)) && sj2.built[stepF] === true;
  MK.setDraft(sj2, 'filler', BB('filler', b => { b.head.x = 1.6; dv(b, 'PE_FILL').x = 1.645; }));
  const stale = MK.testOf(sj2, 'filler') === null && !!MK.install(sj2, 'filler') && sj2.installed.filler.head.x === 1.5;
  // a test on 1 L bottles does not count once the job makes both sizes
  const sizeJob = F.norm({ product: 'bottles', size: '1000', rate: 480 }); MK.setDraft(sizeJob, 'capper', MK.makerBuild('capper'));
  MK.saveTest(sizeJob, 'capper', MK.commission(MK.draft(sizeJob, 'capper'), sizeJob, {}));
  const t1L = !!MK.testOf(sizeJob, 'capper'); sizeJob.size = 'both'; const tBoth = MK.testOf(sizeJob, 'capper');
  const rt = F.norm(JSON.parse(JSON.stringify(Object.assign({}, sj2, { installed: Object.assign({}, sj2.installed, { nope: {}, capper: { type: 'filler' } }), tests: Object.assign({}, sj2.tests, { rinser: { pass: true } }) }))));
  const kept2 = eq(rt.installed, sj2.installed) && eq(rt.builds, sj2.builds) && eq(rt.tests, sj2.tests) && rt.built[stepF] === true;
  check(G, 'Part 2: save and Install it', !!e1 && !e2 && afterInstall && stale && kept2 && t1L && tBoth === null,
    `untested: "${e1}"; tested: installed, step "${stepF}" built; a changed draft or other bottle sizes need a new test; the job keeps builds, tests and installs and drops junk`);

  // on the line: your filler stands as machine 3 with its devices, I/O descriptions and the maker's program
  const MS2 = F.machines(sj2), m3f = MS2[2];
  const ioPE = m3f && Object.values(m3f.io).find(x => x.tag === 'PE_FILL');
  check(G, 'Part 2: your machine on the line', MS2.length === 7 && m3f.yours && m3f.sim.build && m3f.sim.build.hx === 1.5 && MS2.filter(m => m.yours).length === 1 && prog(m3f.build) === JSON.stringify(m3f.good)
    && ioPE && /Clear-object photo-eye at 1\.545 m, 13 cm up/.test(ioPE.desc) && m3f.sim.hx(2.5) === 1.5,
    m3f ? `${m3f.id} yours, head at ${m3f.sim.build && m3f.sim.build.hx} m, PE_FILL: ${ioPE && ioPE.desc}` : 'no machines');
  MK.uninstall(sj2, 'filler');
  const back = F.machines(sj2)[2];
  check(G, 'Part 2: take it off the line', !MK.installed(sj2, 'filler') && !sj2.built[stepF] && !back.yours && !back.sim.build, 'the stand-in is back as machine 3');

  // a line of the maker's builds runs exactly like the stand-in line; a line of moved and changed builds makes good cases too
  const runLine = (f, secs) => {
    P.seed(11);
    const M = F.machines(f);
    for (const m of M) { m.plc = new P.PLC(); m.plc.load(m.good); m.loto = { power: true }; }
    for (let i = 0; i < secs * 100; i++) {
      const t = i / 100;
      for (const x of M) { x.sim.startHeld = t > 0.5 && t < 0.8; x.sim.resetHeld = false; }
      for (const x of M) { x.plc.setInputs(FL.elecIn(x, x.sim.inputs(), 0.01)); x.plc.setAnalog(P.lx.ai(x.sim)); x.plc.scan(10); x.sim.applyOutputs(FL.elecOut(x, x.plc.out())); x.sim.setAO(x.plc.AO); x.sim.step(0.01); }
      for (const x of M) x.sim.events.length = 0;
    }
    return { M, stats: JSON.stringify(M[0].line.stats), cnt: BT2.counters(M[6]), inc: M.reduce((a, x) => a + (x.sim.incidents || 0), 0) };
  };
  const lf = F.norm({ product: 'bottles', size: '1000', rate: 480, layout: sug });
  const a1 = runLine(lf, 300);
  const lm = JSON.parse(JSON.stringify(lf)); lm.installed = {}; for (const t of BT2.TYPES) lm.installed[t] = MK.makerBuild(t);
  const a2 = runLine(F.norm(lm), 300);
  check(G, 'Part 2: maker\'s builds = stand-ins', a1.stats === a2.stats && a2.M.every(m => m.yours) && !a1.M.some(m => m.yours), `the same ${a2.cnt.a} good cases, ${JSON.parse(a2.stats).made} bottles made, all 7 yours`);
  const lc = JSON.parse(JSON.stringify(lf)); lc.installed = {
    unscrambler: BB('unscrambler', b => { b.head.x = 1.0; }),
    rinser: BB('rinser', b => { dv(b, 'PE_RINSE').kind = 'ultra'; }),
    filler: BB('filler', b => { b.head.x = 1.5; dv(b, 'PE_FILL').x = 1.545; b.dev.push({ id: 9, kind: 'pe_diffuse', job: null, x: 3.6, h: 0.15 }); }),
    capper: BB('capper', b => { Object.assign(dv(b, 'PE_CAP'), { kind: 'prox_cap', h: 0.1 }); }),
    blabeler: BB('blabeler', b => { dv(b, 'REJECT').x = 3.25; }),
    casepacker: BB('casepacker', b => { b.head.x = 3.0; dv(b, 'GATE').x = 1.145; dv(b, 'PE_COUNT').x = 1.3; dv(b, 'ZONE_FULL').x = 2.08; }),
    palletizer: BB('palletizer', b => { dv(b, 'PE_PICK').kind = 'pe_diffuse'; })
  };
  const passAll = BT2.TYPES.every(t => MK.commission(lc.installed[t], lc, {}).pass);
  const a3 = runLine(F.norm(lc), 300);
  check(G, 'Part 2: a line of your builds runs', passAll && a3.cnt.a >= 8 && !a3.cnt.bad && !a3.inc,
    `heads moved, an ultrasonic, a capacitive prox, a diffuse eye, the pusher 5 pockets on: ${passAll ? 'each passes its test' : 'NOT all pass their tests'}; ${a3.cnt.a} good cases in 300 s, ${a3.cnt.bad} bad, ${a3.inc} incidents`);
};
