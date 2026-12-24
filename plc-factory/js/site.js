/* PLC Factory - the ready-made plants' own switchboard and compressed air (Part 1: the bottling plant).
 * Your factory (step 6) has you plan these; a ready-made plant comes with them installed and running. This module keeps
 * what each such plant has, without any 3D, so the game, the tests and the prints agree on it:
 *  - hall: where the walls, MSB-1 and the compressor room stand (the same shape as FACTORY.HALL, so the 3D parts in
 *    factoryhall.js, airhall.js and utilhall.js, and the air's geometry in air.js, work in either hall)
 *  - air: the compressors, receiver and dryer, and the header with a drop to each machine (air.js runs it on line.air)
 *  - feeders: MSB-1's feeder for each machine panel, the compressors, the dryer and the lighting panel LP-1, sized from
 *    their motors. A feeder is a lockout point: off, the machine it feeds is dead up to the top of its disconnect.
 *  - UCP-1 (util.js planAir): the utilities panel that watches the compressors and the header pressure, and lights the beacon.
 * use(id) picks the plant (the browser does it below, from the menu's choice); attach(M) puts it on the plant's machines.
 */
(function (root) {
  'use strict';
  const P = root.PLCF || (root.PLCF = {});
  const UCP_ID = 'bu1'; // (not u1: main.js clears u1, your factory's UCP-1, from a save with no factory in it)
  const T1_A = 0.52;    // a machine panel's 250 VA control transformer, A at 480 V
  const LP_FEED = { kva: 15, a: 25, fla: 18, use: 6 }; // T-2, 480 to 208Y/120 V for LP-1: NEC 450.3(B), 125% of 18 A and the next size up

  const SMALL = { 14: 15, 12: 20, 10: 30 }; // NEC 240.4(D): the biggest breaker on a small conductor

  const SITES = {
    bottling: {
      name: 'the bottling plant', rate: 480, sizes: [1000, 500],
      // the back wall's face is at z -4.9; the compressor room stands past the end of the line, its door facing the hall
      hall: { x0: -8, x1: 34, z0: -4.9, z1: 26, h: 6, msb: { x0: -6.5, x1: -2, z: -4.9, d: 0.6 },
        comp: { x0: 27, x1: 34, z0: -4.9, z1: 1.1, door: [28.2, 29.8], h: 3.2, east: true } },
      // two 7.5 kW screws: C-1 leads, C-2 (set 0.4 bar lower) stands by and starts when C-1 can't hold the pressure; the
      // dryer is rated for both of them running
      pads: { 'C-2': { model: 'scr7', set: 7.1 }, 'D-1': { model: 'ref60', gp: 1, coal: 1 } }
    }
  };

  let cur = null;
  const SITE = { SITES, UCP_ID, id: null, list: [], use, hall, attach, wire, ctx, air, feeders, feederOf, feederDo, liveLoad, uses, obstacles, get cur() { return cur; } };
  function use(id) { cur = SITES[id] || null; SITE.id = cur ? id : null; SITE.list = []; return cur; }
  // the hall the shared parts stand in: this plant's, or your factory's
  function hall() { return cur ? cur.hall : P.FACTORY.HALL; }

  // A point in a machine's own frame (x along its belt, z toward its panel), in the hall
  const toW = (m, x, z) => (m.rot ? [m.origin[0] - x, m.origin[1] - z] : [m.origin[0] + x, m.origin[1] + z]);

  // ---------- Compressed air ----------
  function ctx(M) {
    const A = P.AIR, sb = A.stub(), users = [];
    M.forEach((m, i) => { if (m.kind !== 'station' || !A.USE[m.st]) return; const [x, z] = toW(m, A.INLET[0], A.INLET[2]); users.push({ id: m.st, kind: 'mach', i, name: m.short, x, y: A.INLET[1], z }); });
    const spot = users.map(u => u.id + '@' + u.x + ',' + u.z).join(';');
    return { f: null, v: null, L: null, users, outlet: { x: sb.x0, y: sb.y, z: sb.z }, sizes: cur.sizes.slice(), rate: cur.rate, spot, key: SITE.id + '|' + spot };
  }
  // the system as installed: air.js's own suggestion for these machines, with this plant's compressors
  function air(c) { const s = P.AIR.suggest(c); Object.assign(s.pads, JSON.parse(JSON.stringify(cur.pads || {}))); return P.AIR.normSys(s); }

  // ---------- MSB-1's feeders ----------
  // { n, id, name, amps, awg, len, load, on, lock, who, m | pt }: on and lock are the breaker as you left it
  function feeders(M, rt) {
    const W = P.PWR, H = cur.hall, mx = (H.msb.x0 + H.msb.x1) / 2, mz = H.z0 + H.msb.d, out = [];
    const lenTo = (x, z) => Math.ceil(Math.abs(x - mx) + Math.abs(z - mz) + W.TRAY);
    const add = (id, name, amps, load, x, z, o) => {
      const len = lenTo(x, z), awg = W.AWG_IDS.find(w => (SMALL[w] || W.AWG[w].amp) >= amps && W.vdrop(len, load, w) <= 0.02) || '1';
      out.push(Object.assign({ n: out.length + 1, id, name, amps, awg, len, load, on: true, lock: false, who: '' }, o || {}));
    };
    for (const m of M) {
      if (m.kind !== 'station') continue;
      const B = P.power.net(m).B, [x, z] = toW(m, 4.35, 1.5);
      add('mach:' + m.id, m.short + ' panel', P.power.mainA(m), B.reduce((s, b) => s + b.fla, 0) + T1_A, x, z, { m: m.id });
    }
    const pads = P.AIR.padsAt(), sys = rt.sys.pads;
    for (const id of ['C-1', 'C-2']) if (sys[id]) { const pl = W.pkgPlate(P.AIR.COMPS[sys[id].model].kw, 0.8); add('pkg:' + id, id + ' compressor', pl.mop, pl.fla, pads[id].x, pads[id].z, { pt: id, mca: pl.mca }); }
    const D = sys['D-1'] && P.AIR.DRYERS[sys['D-1'].model];
    if (D && D.kw) { const pl = W.pkgPlate(D.kw, 0.3); add('pkg:D-1', 'D-1 dryer', pl.mop, pl.fla, pads['D-1'].x, pads['D-1'].z, { fixed: 'the dryer', mca: pl.mca }); }
    add('lp:LP-1', 'LP-1, by transformer T-2', LP_FEED.a, LP_FEED.fla, H.msb.x0 - 0.75, H.z0, { fixed: 'the lights and UCP-1' });
    return out;
  }
  function feederOf(m) { return (m ? SITE.list.find(f => f.m === m.id) : null) || null; }
  // Two places take a machine's power away: its own disconnect (own) and its feeder at MSB-1 (fd). Everything that asks
  // whether it has power or is locked out (loto.power, loto.lock, loto.who) gets the answer for both.
  function gang(L, fd) {
    const own = { power: L.power !== false, lock: !!L.lock, who: L.who || '' };
    Object.defineProperty(L, 'own', { value: own }); Object.defineProperty(L, 'fd', { value: fd });
    Object.defineProperty(L, 'power', { enumerable: true, get: () => own.power && fd.on, set: v => { own.power = !!v; } });
    Object.defineProperty(L, 'lock', { enumerable: true, get: () => own.lock || fd.lock, set: v => { own.lock = !!v; } });
    Object.defineProperty(L, 'who', { enumerable: true, get: () => (own.lock ? own.who : fd.lock ? fd.who : own.who), set: v => { own.who = v; } });
    return L;
  }
  // main.js, once every machine has its lockout state (m.loto)
  function wire(M) {
    if (!cur) return;
    const U = M.find(m => m.kind === 'utility');
    for (const f of SITE.list) {
      const L = f.m ? (M.find(m => m.id === f.m) || {}).loto : f.pt && U ? P.UTIL.lotoPt(U, f.pt) : null;
      if (L && !L.fd) gang(L, f);
      if (L) f.loto = L;
    }
  }
  // The feeder breaker's handle: 'off', 'on', 'lock', 'unlock'. Returns what to say, or null when it can't be done.
  function feederDo(n, act, who) {
    const f = SITE.list[n - 1]; if (!f || f.fixed) return null;
    const what = f.name.replace(/ (panel|compressor)$/, ''), nm = `MSB-1 F${f.n} (${what})`;
    if (act === 'off' && f.on) { f.on = false; return `${nm} OFF. The ${f.pt ? 'compressor' : 'machine'}'s disconnect is dead on both sides now.`; }
    if (act === 'on' && !f.on && !f.lock) {
      f.on = true; if (f.loto) f.loto.tried = false;
      return `${nm} ON. ${f.pt ? 'In AUTO it starts on its own when the pressure falls.' : f.loto && !f.loto.power ? 'The machine\'s own disconnect is still OFF.' : 'At the machine: press the blue RESET, then START.'}`;
    }
    if (act === 'lock' && !f.on && !f.lock) { f.lock = true; f.who = who || 'you'; if (f.loto) f.loto.tried = false; return `${nm}: your lock and tag are on the breaker. Now try to start it at the machine: nothing should move.`; }
    if (act === 'unlock' && f.lock) { f.lock = false; if (f.loto) f.loto.tried = false; return `${nm}: your lock is off. The breaker is still OFF.`; }
    return null;
  }
  // What PM-1 reads: the machines' motors as power.js runs them, the control transformers, the compressors, the dryer, LP-1
  function liveLoad(M, line) {
    if (!cur) return null;
    let I = 0;
    for (const m of M || []) {
      if (m.kind !== 'station') continue; const f = feederOf(m); if (f && !f.on) continue;
      const br = m.pwr && m.pwr.br; if (br) for (const k in br) { const x = br[k]; I += (x.I[0] + x.I[1] + x.I[2]) / 3; }
      if (m.loto && m.loto.power) I += T1_A * 0.4;
    }
    if (line && line.air) for (const c of line.air.pl.cs) I += (c.kw || 0) * 1000 / (Math.sqrt(3) * 480 * 0.85);
    for (const f of SITE.list) if (f.id === 'pkg:D-1') I += f.load * 0.7; else if (f.id === 'lp:LP-1') I += LP_FEED.use;
    return { amps: [I * 1.012, I * 0.991, I * 0.997], kw: Math.sqrt(3) * 480 * I * 0.82 / 1000, pf: I > 0.05 ? 0.82 : null };
  }

  // ---------- On the plant ----------
  // main.js, right after the plant's machines are made: the air on the line, the feeders, the prints' feeder, UCP-1
  function attach(M) {
    if (!cur || !M.length || !M[0].line) return null;
    const c = ctx(M), rt = P.AIR.runtime(air(c), c), line = M[0].line;
    line.air = rt;
    SITE.list = feeders(M, rt);
    for (const f of SITE.list) if (f.m) M.find(m => m.id === f.m).mccFeed = { sp: f.n, a: f.amps, awg: f.awg, len: f.len };
    const U = P.UTIL, u = U.machine(U.planAir({ sys: rt.sys }), line, { id: UCP_ID, z: cur.hall.z0 });
    M.push(u);
    if (P.faults && P.faults.PARTS) P.faults.PARTS[u.id] = U.parts(u);
    return u;
  }

  // ---------- In the hall ----------
  // What you walk into, and where you use things (as FACTORY.obstacles() and FACTORY.uses() for your factory)
  function obstacles() {
    const H = cur.hall, c = H.comp, t = 0.2;
    return [[H.msb.x0, H.msb.x1, H.z0, H.z0 + H.msb.d], [c.x0, c.x0 + t, c.z0, c.z1], [c.x1 - t, c.x1, c.z0, c.z1], [c.x0, c.door[0], c.z1 - t, c.z1], [c.door[1], c.x1, c.z1 - t, c.z1]];
  }
  function uses() { return P.FACTORY.uses(cur.hall).filter(u => u.action !== 'jobboard'); }

  P.SITE = SITE;
  if (typeof window !== 'undefined' && P.plant && P.plant.current) use(P.plant.current().id);
  if (typeof module !== 'undefined' && module.exports) module.exports = { SITE };
})(typeof window !== 'undefined' ? window : globalThis);
