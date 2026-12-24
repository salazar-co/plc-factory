/* PLC Factory - the ready-made plants' own switchboard and compressed air (all five plants; not the Training center).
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
  const T1_A = 0.52;    // a machine panel's 250 VA control transformer, A at 480 V
  const LP_FEED = { kva: 15, a: 25, fla: 18, use: 6 }; // T-2, 480 to 208Y/120 V for LP-1: NEC 450.3(B), 125% of 18 A and the next size up

  // The big pumps in the water plant need more than your factory's list (pwr.js) goes to: copper in the 75 °C column
  const BIG_AWG = { '1/0': { amp: 150, r: 0.39 }, '2/0': { amp: 175, r: 0.31 }, '3/0': { amp: 200, r: 0.25 } }, BIG_BRK = [110, 125, 150, 175, 200];
  const SMALL = { 14: 15, 12: 20, 10: 30 }; // NEC 240.4(D): the biggest breaker on a small conductor

  // The lines that share packaging.js's floor plan stand in the same hall. The back wall's face is at z -4.9; the
  // compressor room stands past the end of the first row, its door facing the hall.
  const HALL = { x0: -8, x1: 34, z0: -4.9, z1: 26, h: 6, msb: { x0: -6.5, x1: -2, z: -4.9, d: 0.6 },
    comp: { x0: 27, x1: 34, z0: -4.9, z1: 1.1, door: [28.2, 29.8], h: 3.2, east: true } };
  // Two 7.5 kW screws: C-1 leads, C-2 (set 0.4 bar lower) stands by and starts when C-1 can't hold the pressure; the
  // dryer is rated for both of them running
  const TWO_SCREWS = { 'C-2': { model: 'scr7', set: 7.1 }, 'D-1': { model: 'ref60', gp: 1, coal: 1 } };
  // Oil-free scrolls in the bakery, where the air goes into the bread bags; two small pistons in the water plant, whose only
  // air user is an actuator. Both kinds start and stop on their pressure, so they get a big receiver.
  const SCROLLS = { 'C-1': { model: 'scroll', set: 7.5 }, 'C-2': { model: 'scroll', set: 7.1 }, 'R-1': { model: 'r2000', drain: 'zero' }, 'D-1': { model: 'ref30', gp: 1, coal: 1 } };
  const PISTONS = { 'C-1': { model: 'piston', set: 7.5 }, 'C-2': { model: 'piston', set: 7.1 }, 'R-1': { model: 'r1000', drain: 'zero' }, 'D-1': { model: 'ref30', gp: 1, coal: 1 } };
  // ucp: UCP-1's machine id, its own in each plant, so each keeps its own program and work order in the save (not u1:
  // main.js clears u1, your factory's UCP-1, from a save with no factory in it). rate: 900 over the seconds an item takes.
  const SITES = {
    bottling: { name: 'the bottling plant', ucp: 'bu1', wo: ['WO-U1', 'WO-7901'], rate: 480, sizes: [1000, 500], hall: HALL, pads: TWO_SCREWS },
    packaging: { name: 'the packaging plant', ucp: 'ku1', wo: ['WO-U1k', 'WO-7902'], rate: 90, sizes: [500], hall: HALL, pads: TWO_SCREWS },
    carparts: { name: 'the car parts plant', ucp: 'au1', wo: ['WO-U1a', 'WO-7903'], rate: 140, sizes: [500], hall: Object.assign({}, HALL, { air: 4.1 }), /* over the press, 3.6 m */ pads: TWO_SCREWS },
    bakery: { name: 'the bakery', ucp: 'du1', wo: ['WO-U1d', 'WO-7904'], rate: 220, sizes: [500], hall: HALL, pads: SCROLLS },
    water: { name: 'the water plant', ucp: 'wu1', wo: ['WO-U1w', 'WO-7905'], rate: 140, sizes: [500], hall: HALL, pads: PISTONS }
  };

  let cur = null;
  const SITE = { SITES, id: null, list: [], use, hall, attach, wire, ctx, air, feeders, feederOf, feederDo, breakerPt, faults, parts, liveLoad, uses, obstacles, awgOf, get BRK() { return P.PWR.BRK.concat(BIG_BRK); }, get cur() { return cur; } };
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
  function awgOf(w) { return P.PWR.AWG[w] || BIG_AWG[w]; }
  // { n, id, name, amps, awg, len, load, on, trip, short, lock, who, m | pt }: on and lock are the breaker as you left it;
  // trip: it opened by itself (its handle halfway), short: a cable fault past it, so it trips again when you close it
  function feeders(M, rt) {
    const W = P.PWR, H = cur.hall, mx = (H.msb.x0 + H.msb.x1) / 2, mz = H.z0 + H.msb.d, out = [];
    const lenTo = (x, z) => Math.ceil(Math.abs(x - mx) + Math.abs(z - mz) + W.TRAY);
    const add = (id, name, amps, load, x, z, o) => {
      const len = lenTo(x, z), awg = W.AWG_IDS.concat(Object.keys(BIG_AWG)).find(w => (SMALL[w] || awgOf(w).amp) >= amps && Math.sqrt(3) * load * awgOf(w).r * len / 1000 / 480 <= 0.02) || '3/0';
      out.push(Object.assign({ n: out.length + 1, id, name, amps, awg, len, load, on: true, trip: false, short: false, lock: false, who: '' }, o || {}));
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
  // The feeder breaker's handle: 'off' (also what resets a tripped one), 'on', 'lock', 'unlock'. Returns what to say, or
  // null when it can't be done.
  function feederDo(n, act, who) {
    const f = SITE.list[n - 1]; if (!f || f.fixed) return null;
    const what = f.name.replace(/ (panel|compressor)$/, ''), nm = `MSB-1 F${f.n} (${what})`;
    if (act === 'off' && f.on) { f.on = false; return `${nm} OFF. The ${f.pt ? 'compressor' : 'machine'}'s disconnect is dead on both sides now.`; }
    if (act === 'off' && f.trip) { f.trip = false; return `${nm}: the handle is all the way to OFF, so its trip is reset. Find out why it tripped before you turn it on.`; }
    if (act === 'on' && !f.on && !f.lock && !f.trip) {
      if (f.short) { f.trip = true; return `${nm} tripped again the moment you closed it, with a bang. Something past it is shorted. Never close a breaker onto a fault a second time: lock it out and test the cable.`; }
      f.on = true; if (f.loto) f.loto.tried = false;
      return `${nm} ON. ${f.pt ? 'In AUTO it starts on its own when the pressure falls.' : f.loto && !f.loto.power ? 'The machine\'s own disconnect is still OFF.' : 'At the machine: press the blue RESET, then START.'}`;
    }
    if (act === 'lock' && !f.on && !f.lock && !f.trip) { f.lock = true; f.who = who || 'you'; if (f.loto) f.loto.tried = false; return `${nm}: your lock and tag are on the breaker. Now try to start it at the machine: nothing should move.`; }
    if (act === 'unlock' && f.lock) { f.lock = false; if (f.loto) f.loto.tried = false; return `${nm}: your lock is off. The breaker is still OFF.`; }
    return null;
  }
  // ---------- Breakdowns on a shift ----------
  // The feeder breaker as a lockout point of its own: the cable past it is dead only with this one off, whatever the
  // machine's own disconnect says. The try-out is the machine's START, so that is noted on the machine (f.loto).
  function breakerPt(id) {
    const f = SITE.list[+String(id).slice(1) - 1]; if (!f) return { power: true, lock: false, tried: false };
    return f.pt1 || (f.pt1 = { get power() { return f.on; }, get lock() { return f.lock; }, get who() { return f.who; }, get tried() { return !!(f.loto && f.loto.tried); }, set tried(v) { if (f.loto) f.loto.tried = v; } });
  }
  // A machine's feeder tripped on a chafed cable
  function feederFault(m, f) {
    return { id: `${m.id}-feeder`, print: 'DS1', cell: m.id, level: 2, loto: 'F' + f.n,
      title: `Its feeder cable chafed through, and MSB-1 F${f.n} tripped`,
      call: 'It went dead all at once: no lights, no screen, nothing. The machines around it still have power.',
      hint: `Its disconnect is ON but the machine is dead. Measure at DS1's top terminals: 0 V there too, so the power is lost before the machine. The prints say it comes from MSB-1 F${f.n}: go and look at that breaker. A handle standing halfway has tripped, and a feeder doesn't trip for nothing. Turn it to OFF, lock it, and test the cable to ground before anyone turns it on.`,
      fix: { part: 'feed:F' + f.n, action: 'cable' }, repairNote: 'A new cable from MSB-1 to DS1, clear of the tray\'s edge, its lugs torqued. It tests over 500 MΩ to ground.',
      after: `take your lock off MSB-1 F${f.n} and turn it ON, then at the machine press the blue RESET and START`,
      inject() { f.short = true; f.trip = true; f.on = false; const S = P.game && P.game.scene; if (S && S.refreshMSB) S.refreshMSB(); }, repair() { f.short = false; } };
  }
  function feederPart(m, f) {
    return { name: `MSB-1 F${f.n} and the cable to its disconnect`, actions: [['cable', 'Pull in a new feeder cable'], ['breaker', 'Replace the breaker'], ['bigger', 'Fit a bigger breaker']],
      look: () => (f.trip ? `F${f.n}'s handle stands halfway between ON and OFF: it has tripped.` : f.on ? `F${f.n} is ON.` : `F${f.n} is OFF${f.lock ? `, locked by ${f.who}` : ''}.`)
        + ` It is ${f.amps} A, on ${f.len} m of ${f.awg} AWG to DS1 on the machine's panel.`
        + (f.short ? ' You follow the cable: where it drops out of the tray its jacket is worn through on the sharp edge, and there is a black burn mark on the metal.' : ' You follow the cable along the tray: its jacket is sound all the way.'),
      meter: () => { const dead = !f.on && f.lock, v = x => (dead ? x : 'Lock F' + f.n + ' out first'); return [[`Voltage on F${f.n}'s load side`, f.on ? '480 V' : '0 V'], ['Insulation tester (1000 V), phase A to ground', v('over 500 MΩ')], ['Phase B to ground', v(f.short ? '0.0 MΩ' : 'over 500 MΩ')], ['Phase C to ground', v('over 500 MΩ')]]; } };
  }
  // shift.js: this plant's breakdowns, besides its machines' own
  function faults(M) {
    if (!cur) return [];
    const u = M.find(m => m.kind === 'utility');
    return (u ? P.UTIL.faults(u) : []).concat(P.AIR.faults(M), M.filter(m => m.kind === 'station' && feederOf(m)).map(m => feederFault(m, feederOf(m))));
  }
  // faults.js PARTS: what you look at and work on for them
  function parts(m) {
    if (m.kind === 'utility') return P.UTIL.parts(m);
    const f = feederOf(m); return Object.assign({}, P.AIR.parts(m), f ? { ['feed:F' + f.n]: feederPart(m, f) } : {});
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
    const U = P.UTIL, u = U.machine(U.planAir({ sys: rt.sys, wo: cur.wo }), line, { id: cur.ucp, z: cur.hall.z0 });
    M.push(u);
    if (P.faults && P.faults.PARTS) for (const m of M) { const x = parts(m); if (Object.keys(x).length) P.faults.PARTS[m.id] = Object.assign({}, P.faults.PARTS[m.id] || {}, x); }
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
