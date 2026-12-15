// Checks on your own factory (step 6, plc-factory/js/factory.js), without the 3D game:
//  - the level is on the plant list, and the products, sizes, rates and line steps hang together
//    (bottled drinks has the bottling plant's seven machines, and 480 a shift is about what that plant makes)
//  - a saved job is cleaned up the same way every time (unknown or locked choices fall back), and survives a save round trip
//  - takt time, the job board and the HUD readout say the right things
//  - the hall: the line area, the switchboard's keep-clear space, the docks and the job board don't overlap; you can walk
//    from the door to everything you can use, and reach it (the same collision rules as the 3D view)
//  - the switchboard's numbers agree with each other (transformer size, main breaker, fault current, breaker rating, arc flash
//    label) and its power meter reads a healthy, unloaded 480 V supply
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
};
