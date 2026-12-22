/* PLC Factory - step 6, Part 3c: your floor sump. DOM-free (the game and the Node tests both load it).
 * A trench drain (a 200 mm grated channel that falls 1%) starts under your filler and runs to the pit you put in the
 * floor. Two submersible drain pumps stand on guide rails in it; each lifts the water up its own riser, through a check
 * valve and an isolation valve above the hatch, into one PVC discharge that runs overhead (3.1 m) to SC-1, the building
 * drain through the back wall. Four floats (OFF, LEAD, LAG, ALARM) run them from a packaged duplex panel on a post by the
 * pit: an alternator swaps the lead pump every cycle; each pump has a Hand-Off-Auto switch and a run light; a red beacon
 * and a horn go with the ALARM float.
 * The sump test: an hour in 1 s steps. Drips all the time (0.05 L/s), the sanitation crew's washdown (four hoses, 3 L/s)
 * from minute 10 to 30, and a 2,000 L bad batch dumped (5 L/s) from minute 40 to 47. On the line the water comes from the filler (what it spills,
 * what foams over), a relief line's floor drain, and the washdown hose by the filler.
 * Exposes PLCF.SUMP: the catalog, normSys, ctxOf, geom, flows (via plant), checks, commission, bom, suggest, runtime,
 * the save helpers (save.factory.pipes.sump), row, attach.
 */
(function (root) {
  'use strict';
  const P = root.PLCF || {};
  const FAC = () => P.FACTORY, PIPE = () => P.PIPE;
  const G = 9.81, NU = 1.0e-6, EPS = 1.5e-6;        // water at 20 °C; smooth PVC
  const Y = 3.1;                                     // the discharge runs overhead at this height
  const HATCH = 0.3;                                 // the valves sit this far above the hatch
  const SC1 = { x: 12, y: 3.1, name: 'SC-1, the building drain' }; // through the back wall
  const TRENCH = { w: 0.2, d0: 0.10, fall: 0.01, price: 210 };     // grated channel: 10 cm deep where it starts, falls 1%
  const FLOW = { base: 0.05, wash: 3.0, hoses: 4, dump: 5.0, hose: 0.75 }; // L/s: drips; the sanitation crew's 4 hoses; a 2,000 L batch dumped; one hose
  const TEST = { T: 3600, wash: [600, 1800], dump: [2400, 2820] };   // seconds: washdown minutes 10-30, the dump minutes 40-47
  const PANEL = { price: 2400, y: 1.4, name: 'Duplex pump panel CP-301' };
  const RAIL_PRICE = 450, FLOAT_PRICE = 90, SC1_PRICE = 380;
  const VMIN = 0.6, VMAX = 2.4;                      // m/s with one pump: 2 ft/s keeps grit and glass moving; over 8 ft/s wears the pipe and slams the checks

  // ---------- The catalog ----------
  const PITS = {
    sp10: { name: 'Sump pit SP-10', spec: '1.0 m across, 1.5 m deep', d: 1.0, depth: 1.5, price: 3800,
      teaches: 'The smallest basin: cheap to set in the floor, but each centimetre between the floats holds only 7.9 L, so the pumps start often.' },
    sp12: { name: 'Sump pit SP-12', spec: '1.2 m across, 1.8 m deep', d: 1.2, depth: 1.8, price: 4900,
      teaches: 'The usual size for one filling line: 11 L a centimetre, and deep enough for both pumps\' floats with room under the trench.' },
    sp15: { name: 'Sump pit SP-15', spec: '1.5 m across, 2.1 m deep', d: 1.5, depth: 2.1, price: 6600,
      teaches: 'A big basin: 18 L a centimetre gives long, easy pump cycles and room to swallow a dumped batch. The water sits in it longer, though.' } };
  const PIT_TEXT = 'A plastic basin set in concrete with an aluminium hatch at floor level. The trench comes in through its side.';
  const PUMPS = {
    sd07: { name: 'Drain pump SD-07', spec: '0.75 kW, 10 m, 15 m³/h', kw: 0.75, H0: 10, qmax: 15, solids: 35, cover: 0.30, starts: 20, price: 1350,
      teaches: 'A small vortex pump: the impeller sits back out of the flow, so labels, caps and broken glass up to 35 mm swirl past it. Its motor needs water over it to stay cool.' },
    sd15: { name: 'Drain pump SD-15', spec: '1.5 kW, 14 m, 24 m³/h', kw: 1.5, H0: 14, qmax: 24, solids: 50, cover: 0.35, starts: 15, price: 1950,
      teaches: 'The usual drain pump for a line: one keeps up with a washdown on its own, and 50 mm solids go through.' },
    sd30: { name: 'Drain pump SD-30', spec: '3 kW, 19 m, 36 m³/h', kw: 3, H0: 19, qmax: 36, solids: 50, cover: 0.40, starts: 12, price: 2900,
      teaches: 'A big drain pump for a high or long lift. A bigger motor may start fewer times an hour: every start heats it.' },
    sub4: { name: 'Well pump SUB-4', spec: '2.2 kW, 4 in, fine intake screen', kw: 2.2, H0: 48, qmax: 8.3, solids: 3, cover: 0.9, starts: 20, price: 2600, well: true,
      teaches: 'Built for clean well water: a long, thin pump with a fine screen round its intake. In a drain sump labels, caps and broken glass clog the screen within a day.' } };
  const CHECKS = {
    ball: { name: 'Ball check valve', price: 260, K: 1.5, ok: true,
      teaches: 'A rubber-coated ball lifts off its seat while the pump pushes and rolls back when it stops. Nothing for rags to hang on: the usual check valve on a drain riser.' },
    swing: { name: 'Swing check valve', price: 220, K: 2.0, ok: true,
      teaches: 'A hinged flap with a full bore: fine for drain water, though it can slam shut when the pump stops.' },
    wafer: { name: 'Spring wafer check valve', price: 140, K: 3.5, ok: false, why: 'labels, string and rags from the filler hang on their springs and hold them open, so the water runs back',
      teaches: 'A thin spring-loaded disc made for clean water. In drain water rags, labels and string hang on its spring and hold it open.' },
    none: { name: 'No check valve', price: 0, K: 0, ok: false, none: true, why: 'every time a pump stops the water in the discharge runs back into the pit, and the running pump pushes water back down through the one that is standing',
      teaches: 'Every time a pump stops the water in the discharge runs back into the pit, and the pump that is running pushes water back down through the one that isn\'t.' } };
  const ISOS = {
    gate: { name: 'Gate valve', price: 180, K: 0.2, ok: true, teaches: 'Full bore when it is open, so nothing catches. Shut it to pull a pump while the other one keeps the pit down.' },
    ball: { name: 'Full-port ball valve', price: 150, K: 0.1, ok: true, teaches: 'A quarter turn and a full bore: quick to shut when you pull a pump.' },
    none: { name: 'No isolation valve', price: 0, K: 0, ok: false, none: true, teaches: 'You can\'t pull a pump while the other runs: it would pump water straight out of the open riser.' } };
  const SIZES = { '1.5': { name: '1½ in', id: 0.0409, m: 16 }, '2': { name: '2 in', id: 0.0525, m: 21 }, '3': { name: '3 in', id: 0.0779, m: 34 }, '4': { name: '4 in', id: 0.1023, m: 52 } };
  const SIZE_IDS = ['1.5', '2', '3', '4'];
  const FLOATS = ['off', 'lead', 'lag', 'alarm'];
  const FLOAT_TEXT = { off: 'OFF: both pumps stop here (keep the motors covered)', lead: 'LEAD: the lead pump starts', lag: 'LAG: the other pump starts too', alarm: 'ALARM: beacon and horn' };
  const TAGS = { pit: 'SP-301', pumps: ['P-301', 'P-302'], checks: ['CHK-301', 'CHK-302'], isos: ['HV-301', 'HV-302'], panel: 'CP-301', line: 'DR-301', trench: 'TD-301' };

  // ---------- Helpers ----------
  const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const r3 = v => Math.round(v * 1000) / 1000;
  const money = v => '$' + Math.round(v).toLocaleString('en-US');
  const fls = q => (q >= 10 ? Math.round(q) : q >= 1 ? q.toFixed(1) : q.toFixed(2)) + ' L/s';
  const fcm = h => Math.round(h * 100) + ' cm';
  const fmin = s => { const m = Math.floor(s / 60), x = Math.round(s % 60); return x ? `${m} min ${x} s` : `${m} min`; };
  const list = a => a.length <= 1 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
  const overlap = (a, b) => a[0] < b[1] && b[0] < a[1] && a[2] < b[3] && b[2] < a[3];
  const segRect = (a, b, w) => [Math.min(a[0], b[0]) - w, Math.max(a[0], b[0]) + w, Math.min(a[1], b[1]) - w, Math.max(a[1], b[1]) + w];
  const plen = pts => { let s = 0; for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return s; };
  const area = d => Math.PI * d * d / 4;

  // ---------- The saved system ----------
  //   { v: 1, pit: { model: 'sp12', x, z } | null, pump: 'sd15', check: 'ball', iso: 'gate', valves: 'top' | 'pit',
  //     rails: 1 | 0, floats: { off, lead, lag, alarm } (m above the pit floor, 5 cm steps), size: '2' (the discharge),
  //     pick: discharge route (-1 = the first clear one), tpick: trench route }
  const DEF = { pump: 'sd15', check: 'ball', iso: 'gate', valves: 'top', rails: 1, floats: { off: 0.4, lead: 0.8, lag: 0.95, alarm: 1.1 }, size: '2' };
  const pickOf = v => (Number.isInteger(v) && v >= 0 && v < 8 ? v : -1);
  function normSys(s) {
    if (!s || typeof s !== 'object') return null;
    const o = { v: 1, pit: null, pump: PUMPS[s.pump] ? s.pump : DEF.pump, check: CHECKS[s.check] ? s.check : DEF.check, iso: ISOS[s.iso] ? s.iso : DEF.iso,
      valves: s.valves === 'pit' ? 'pit' : 'top', rails: s.rails === 0 || s.rails === false ? 0 : 1, floats: {}, size: SIZES[String(s.size)] ? String(s.size) : DEF.size,
      pick: pickOf(s.pick), tpick: pickOf(s.tpick) };
    const p = s.pit;
    if (p && typeof p === 'object' && PITS[p.model]) { const x = num(p.x), z = num(p.z); if (Math.abs(x) < 100 && Math.abs(z) < 100) o.pit = { model: p.model, x: Math.round(x * 2) / 2, z: Math.round(z * 2) / 2 }; }
    const fl = s.floats && typeof s.floats === 'object' ? s.floats : {};
    for (const k of FLOATS) { const v = num(fl[k]); o.floats[k] = v >= 0.05 && v <= 3 ? Math.round(v * 20) / 20 : DEF.floats[k]; }
    return o;
  }
  const keyOf = s => JSON.stringify(normSys(s));
  const empty = () => normSys({});

  // ---------- Your line round the sump: where the trench starts (under the filler's fill head) ----------
  function ctxOf(f, layout) {
    const F = FAC(); if (!F || !f) return null;
    const L = layout || f.layout; if (!L) return null;
    const v = F.validate(f, L); if (!v.plan) return null;
    // (Part 6d) the machine that fills: the filler, or the filler-capper monoblock (its fill valve sits further in)
    const i = v.cat.findIndex(c => c.type === 'filler' || c.type === 'fillcap'); if (i < 0) return null;
    const ft = v.cat[i].type, BT = P.BOTTLE || (root.PLCF && root.PLCF.BOTTLE);
    const q = L.m[i], b = f.installed && f.installed[ft], hx = b && b.head && Number.isFinite(b.head.x) ? b.head.x : ft === 'fillcap' && BT ? BT.FC.F : 2.5;
    const [sx, sz] = F.toW(q, hx, 0), start = [r3(sx), r3(sz)];
    return { f, v, L, start, filler: { i, q, hx, name: v.cat[i].name }, key: start.join(',') };
  }
  // what is on the floor: the hall's fixtures, the switchboard's keep-clear space, the compressor room, the desk, the
  // machines (each block; the first is its frame), the conveyors, and your product system's equipment
  function thingsOf(ctx) {
    const F = FAC(), H = F.HALL, o = [];
    F.obstacles().forEach(r => o.push({ r, what: 'the hall\'s fixtures' }));
    o.push({ r: [H.msb.x0, H.msb.x1, H.z0, H.z0 + H.msb.d + F.MSB.space], what: 'the switchboard\'s keep-clear space', keep: true });
    o.push({ r: [H.comp.x0, H.comp.x1, H.comp.z0, H.comp.z1], what: 'the compressor room', room: true });
    o.push({ r: F.DESK_BLOCK, what: 'the control desk' });
    if (ctx) {
      ctx.L.m.forEach((q, i) => { if (q) F.MACH.blocks.forEach((b, k) => o.push({ r: F.rectW(q, b), what: 'the ' + ctx.v.cat[i].name, m: i, frame: !k })); });
      ctx.v.links.forEach((k, i) => { if (k) F.segs(k.pts).forEach(([a, b]) => o.push({ r: F.segRect(a, b, F.MACH.belt), what: 'the conveyor after the ' + ctx.v.cat[i].name, belt: true })); });
      const PI = PIPE(), ps = PI && ctx.f ? (PI.draft(ctx.f) || PI.installed(ctx.f)) : null;
      if (ps) {
        for (const e of ps.eq) o.push({ r: PI.footprint(e), what: e.id, eq: true });
        const pc = PI.ctxOf(ctx.f), pg = pc ? PI.geom(ps, pc) : null; // the product pipes that run along the floor
        if (pg) pg.blocks.forEach(r => o.push({ r, what: 'a product pipe along the floor', pipe: true }));
      }
    }
    return o;
  }
  // the ways from A to B on the plan: straight, an L either way, a Z with its jog half way (as the product pipes)
  function routes(A, B) { const PI = PIPE(); return PI ? PI.routes2(A, B) : [[A, B]]; }

  // the pit's footprint on the floor: its hatch, the risers and valves beside it, the guard rail round an open hatch
  const pitRect = s => { const R = PITS[s.pit.model].d / 2 + 0.15; return [s.pit.x - R, s.pit.x + R, s.pit.z - R, s.pit.z + R]; };
  // ---------- Where things are ----------
  // the pit, the trench from under the filler to the pit's side, the discharge (up out of the hatch to 3.1 m, along, to
  // SC-1 in the back wall), and the panel's post beside the pit
  function geom(sys, ctx) {
    const F = FAC(), H = F.HALL, out = { things: ctx ? thingsOf(ctx) : [], pit: null, trench: null, disch: null, panel: null };
    if (!sys || !sys.pit || !ctx) return out;
    const d = PITS[sys.pit.model], R = d.d / 2, px = sys.pit.x, pz = sys.pit.z;
    out.pit = { x: px, z: pz, d, r: R, rect: pitRect(sys) };
    // the trench: its last stretch stops at the pit's side
    const topts = routes(ctx.start, [px, pz]).filter(p => p.length >= 2).map(p => {
      const pts = p.map(q => q.slice()), n = pts.length, a = pts[n - 2], b = pts[n - 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L > R) { const t = (L - R) / L; pts[n - 1] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; } else pts.pop();
      return pts;
    }).filter(pts => pts.length >= 2);
    if (!topts.length) topts.push([ctx.start.slice(), ctx.start.slice()]);
    const tHit = pts => trenchHits(pts, out.things, ctx);
    let tp = sys.tpick >= 0 && sys.tpick < topts.length ? sys.tpick : topts.findIndex(pts => !tHit(pts));
    if (tp < 0) tp = 0;
    const tpts = topts[tp], tlen = plen(tpts), invert = TRENCH.d0 + TRENCH.fall * tlen;
    out.trench = { pts: tpts, len: tlen, pick: tp, of: topts.length, auto: !(sys.tpick >= 0 && sys.tpick < topts.length), invert, inlet: d.depth - invert, hit: tHit(tpts) };
    // the discharge: up from the hatch, overhead to SC-1
    const B = [SC1.x, H.z0 + 0.15], dopts = routes([px, pz], B);
    const dHit = p2 => { for (let i = 1; i < p2.length; i++) { const r = segRect(p2[i - 1], p2[i], 0.05); if (r[0] < H.x0 || r[1] > H.x1 || r[2] < H.z0 || r[3] > H.z1) return 'the hall wall'; for (const t of out.things) if (t.room && overlap(r, t.r)) return t.what; } return null; };
    let dp = sys.pick >= 0 && sys.pick < dopts.length ? sys.pick : dopts.findIndex(p2 => !dHit(p2));
    if (dp < 0) dp = 0;
    const p2 = dopts[dp] || [[px, pz], B];
    const pts3 = [[px, HATCH + 0.25, pz]]; for (const q of p2) pts3.push([q[0], Y, q[1]]); pts3.push([SC1.x, Y, H.z0]);
    let len = 0; for (let i = 1; i < pts3.length; i++) len += Math.hypot(pts3[i][0] - pts3[i - 1][0], pts3[i][1] - pts3[i - 1][1], pts3[i][2] - pts3[i - 1][2]);
    out.disch = { pts: pts3, len, bends: Math.max(0, pts3.length - 2), pick: dp, of: dopts.length, auto: !(sys.pick >= 0 && sys.pick < dopts.length), hit: dHit(p2) };
    // the panel's post: on the first side of the pit with room for it (and off the trench)
    const sides = [[1, 0], [0, 1], [-1, 0], [0, -1]];
    let pick = null;
    for (const [sx, sz] of sides) {
      const x = px + sx * (R + 0.35), z = pz + sz * (R + 0.35), r = [x - 0.15, x + 0.15, z - 0.15, z + 0.15];
      if (r[0] < H.x0 + 0.2 || r[1] > H.x1 - 0.2 || r[2] < H.z0 + 0.2 || r[3] > H.z1 - 0.2) continue;
      if (out.things.some(t => !t.keep && overlap(r, t.r))) continue;
      if (tpts.some((q, i) => i && overlap(r, segRect(tpts[i - 1], q, TRENCH.w / 2)))) continue;
      pick = { x, z, r, face: [sx, sz] }; break;
    }
    out.panel = pick || { x: px + R + 0.35, z: pz, r: [px + R + 0.2, px + R + 0.5, pz - 0.15, pz + 0.15], face: [1, 0], none: true };
    return out;
  }
  // what a trench runs into: machine frames (the filler's own where it starts under it), the compressor room, the hall's
  // fixtures, the desk, equipment. It may cross aisles and run under conveyors.
  function trenchHits(pts, things, ctx) {
    const F = FAC(), H = F.HALL;
    for (let i = 1; i < pts.length; i++) {
      const r = segRect(pts[i - 1], pts[i], TRENCH.w / 2);
      if (r[0] < H.x0 || r[1] > H.x1 || r[2] < H.z0 || r[3] > H.z1) return 'the hall wall';
      for (const t of things) {
        if (t.belt || t.keep || t.pipe || !overlap(r, t.r)) continue; // it may run under conveyors and pipes
        if (t.frame && ctx && t.m === ctx.filler.i && i === 1) continue; // it starts under the filler's frame
        return t.what;
      }
    }
    return null;
  }

  // ---------- The water ----------
  // Head lost (m) through a pipe of length L and bore D with fittings K at q (m³/s): Darcy-Weisbach, Swamee-Jain
  function loss(q, D, L, K) {
    q = Math.abs(q); if (q < 1e-9) return 0;
    const A = area(D), v = q / A, Re = v * D / NU, f = Re < 2300 ? 64 / Math.max(Re, 1) : 0.25 / Math.pow(Math.log10(EPS / (3.7 * D) + 5.74 / Math.pow(Re, 0.9)), 2);
    return (f * L / D + K) * v * v / (2 * G);
  }
  // the flow (m³/s, 0 up) at which a falling function fn(q) reaches 0
  function root0(fn, hi) { if (fn(0) <= 0) return 0; let lo = 0; hi = hi || 0.05; while (fn(hi) > 0 && hi < 2) hi *= 2; for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; if (fn(m) > 0) lo = m; else hi = m; } return (lo + hi) / 2; }
  // The pumps, risers and discharge as a little network: the two risers meet in a tee above the hatch, then one pipe to
  // SC-1 (open to the air, 3.1 m up). At pit level h (m above the pit floor) with the pumps run = [a, b] running: each
  // pump's flow (m³/s; a stopped pump with no check valve passes water back down, negative), the discharge flow, the
  // head at the tee. Cached by what runs and the level to the centimetre.
  function hydOf(sys, g) {
    const d = PITS[sys.pit.model], pu = PUMPS[sys.pump], S = SIZES[sys.size], ck = CHECKS[sys.check], iv = ISOS[sys.iso];
    const riserL = d.depth + HATCH + 0.4, riserK = 0.5 + 2 * 0.9 + ck.K + iv.K + 1.0, discL = g.disch.len, discK = 0.9 * g.disch.bends + 1.0;
    const b = pu.H0 / (pu.qmax * pu.qmax), Hp = q => pu.H0 - b * Math.pow(q * 3600, 2);
    const vert = d.depth + HATCH + 0.4 + (Y - HATCH - 0.25);
    return { d, pu, S, ck, iv, riserL, riserK, discL, discK, Hp, back: !!ck.none, Kstop: 25, drainback: area(S.id) * vert };
  }
  const INTAKE = 0.12; // below this the pumps suck air: no flow, and the motor heats
  function solveAt(H, h, run) {
    if (h < INTAKE) return { q: [0, 0], qd: 0, qnet: 0, HT: Y, head: [0, 0], dry: true };
    const zw = -H.d.depth + h, D = H.S.id;
    const pumpQ = HT => root0(q => H.Hp(q) - loss(q, D, H.riserL, H.riserK) - (HT - zw));
    const backQ = HT => (HT <= zw ? 0 : root0(q => (HT - zw) - loss(q, D, H.riserL, H.riserK + H.Kstop)));
    const discQ = HT => (HT <= Y ? 0 : root0(q => (HT - Y) - loss(q, D, H.discL, H.discK)));
    const each = HT => [0, 1].map(i => (run[i] ? pumpQ(HT) : H.back ? -backQ(HT) : 0));
    // the flows balance at the tee: what the pumps push up = what goes on to SC-1 + what runs back down a standing pump.
    // Below 3.1 m nothing reaches SC-1: a running pump's water only goes round through the other one (no check valves).
    const bal = HT => each(HT).reduce((s, q) => s + q, 0) - discQ(HT);
    if (!run.some(Boolean)) return { q: [0, 0], qd: 0, qnet: 0, HT: Math.max(Y, zw), head: [0, 0] };
    let lo = zw, hi = zw + H.pu.H0 + 0.5;
    for (let k = 0; k < 34; k++) { const m = (lo + hi) / 2; if (bal(m) > 0) lo = m; else hi = m; }
    const HT = (lo + hi) / 2, q = each(HT), qd = discQ(HT);
    return { q, qd, qnet: q[0] + q[1], HT, head: q.map(x => (x > 0 ? H.Hp(x) : 0)) };
  }
  // The pit and its pumps: the floats, the alternator, Hand-Off-Auto, starts, the alarm, a motor that runs dry
  function plant(sys, g) {
    const H = hydOf(sys, g), A = area(H.d.d), fl = sys.floats, cache = new Map();
    const st = { t: 0, h: fl.off, run: [false, false], hoa: ['auto', 'auto'], lead: 0, cycle: false, lag: false, alarm: false, backup: false,
      starts: [[], []], hot: [0, 0], trip: [false, false], q: [0, 0], qd: 0, qnet: 0, drained: 0, floats: { off: false, lead: false, lag: false, alarm: false } };
    const flowsAt = (h, run) => {
      const k = (run[0] ? 1 : 0) + (run[1] ? 2 : 0) + ':' + Math.round(h * 100);
      let r = cache.get(k); if (!r) { r = solveAt(H, Math.round(h * 100) / 100, run); cache.set(k, r); } return r;
    };
    function step(dt, qin) {
      st.t += dt;
      const f = st.floats; f.off = st.h > fl.off; f.lead = st.h > fl.lead; f.lag = st.h > fl.lag; f.alarm = st.h > fl.alarm;
      if (f.lead && !st.cycle) st.cycle = true;
      if (st.cycle && f.lag) st.lag = true;
      if (st.cycle && !f.off) { st.cycle = false; st.lag = false; st.lead = 1 - st.lead; } // the alternator swaps the lead pump
      const auto = [false, false]; if (st.cycle) { auto[st.lead] = true; if (st.lag) auto[1 - st.lead] = true; }
      const was = st.run.slice();
      for (let i = 0; i < 2; i++) st.run[i] = !st.trip[i] && (st.hoa[i] === 'hand' || (st.hoa[i] === 'auto' && auto[i]));
      for (let i = 0; i < 2; i++) if (st.run[i] && !was[i]) st.starts[i].push(st.t);
      // with no check valve the water standing in the risers and the discharge runs back when the pumps stop
      if (H.back && was.some(Boolean) && !st.run.some(Boolean)) { st.h += H.drainback / A; st.drained += H.drainback; }
      const r = flowsAt(st.h, st.run); st.q = r.q; st.qd = r.qd; st.qnet = r.qnet;
      st.h = clamp(st.h + (qin - r.qnet) * dt / A, 0, H.d.depth);
      // a motor out of the water heats; its thermal switch trips it after a minute and resets once it has cooled
      for (let i = 0; i < 2; i++) {
        if (st.run[i] && st.h < H.pu.cover) st.hot[i] += dt; else st.hot[i] = Math.max(0, st.hot[i] - dt * 0.5);
        if (st.hot[i] > 60) st.trip[i] = true; else if (st.trip[i] && st.hot[i] <= 0) st.trip[i] = false;
      }
      st.alarm = st.h > fl.alarm || (st.alarm && st.h > fl.alarm - 0.02);
      st.backup = !!(g.trench && st.h >= g.trench.inlet);
      return st;
    }
    return { H, A, st, step, flowsAt };
  }
  // starts in the last hour (or all of them in a test that lasts an hour)
  const startsIn = (st, i, T) => st.starts[i].filter(t => t > st.t - (T || 3600)).length;

  // ---------- The checks (live in the planner) ----------
  function checks(sysIn, ctx) {
    const sys = normSys(sysIn) || empty(), out = [], bad = {};
    const add = (id, ok, yes, no) => out.push({ id, ok: !!ok, text: ok ? yes : no });
    if (!ctx) return { ok: false, ready: false, checks: [{ id: 'line', ok: false, text: 'Build your line first: the trench starts under the filler' }], g: geom(sys, null), bad };
    const F = FAC(), H = F.HALL, g = geom(sys, ctx);
    add('pit', !!sys.pit, `${sys.pit ? PITS[sys.pit.model].name : 'The pit'} is set in the floor`, 'Put the sump pit in the floor, near the filler: the trench runs to it');
    if (!sys.pit) return { ok: false, ready: false, checks: out, g, bad };
    const pd = PITS[sys.pit.model], pu = PUMPS[sys.pump], fl = sys.floats, tr = g.trench;
    // 1. where the pit is
    const pr = g.pit.rect, inHall = pr[0] > H.x0 + 0.2 && pr[1] < H.x1 - 0.2 && pr[2] > H.z0 + 0.2 && pr[3] < H.z1 - 0.2;
    const on = g.things.find(t => overlap(pr, t.r));
    add('place', inHall && !on, `${TAGS.pit} is clear of the machines, the conveyors and the walls`, !inHall ? `${TAGS.pit} is through the hall wall` : `${TAGS.pit} is on ${on ? on.what : ''}`);
    if (!inHall || on) bad.pit = 'hit';
    // 2. the trench
    add('trench', !tr.hit, `The trench runs ${tr.len.toFixed(1)} m from under the filler to the pit and comes in ${fcm(tr.invert)} below the floor`,
      `The trench from the filler runs into ${tr.hit}: it can cross aisles and run under conveyors, not through machines${g.trench.of > 1 ? ' (try another route)' : ''}`);
    if (tr.hit) bad.trench = 'hit';
    // 3. the floats: in order, 10 cm apart, OFF keeps the motors covered, ALARM below where the trench comes in
    const order = fl.off < fl.lead && fl.lead < fl.lag && fl.lag < fl.alarm, gaps = order && fl.lead - fl.off >= 0.0999 && fl.lag - fl.lead >= 0.0999 && fl.alarm - fl.lag >= 0.0999;
    const covered = fl.off >= pu.cover - 1e-9, under = fl.alarm <= tr.inlet - 0.0499;
    add('floats', order && gaps && covered && under, `Floats OFF ${fcm(fl.off)}, LEAD ${fcm(fl.lead)}, LAG ${fcm(fl.lag)}, ALARM ${fcm(fl.alarm)}: in order, the motors stay covered, and the alarm sounds before the trench backs up`,
      !order ? 'The floats have to go up in order: OFF, LEAD, LAG, ALARM' : !gaps ? 'Keep the floats at least 10 cm apart, or they tangle and switch together'
        : !covered ? `OFF at ${fcm(fl.off)} lets the water fall below ${pu.name.split(' ').pop()}'s motor (it has to stay under ${fcm(pu.cover)} of water to keep cool): raise OFF`
          : `ALARM at ${fcm(fl.alarm)} is too close to where the trench comes in (${fcm(tr.inlet)} up): the trench would back up before anyone hears the horn. Keep ALARM 5 cm or more below it`);
    if (!(order && gaps && covered && under)) bad.floats = 'bad';
    // 4. the valves on each riser: right for drain water
    const ck = CHECKS[sys.check], iv = ISOS[sys.iso];
    add('check', ck.ok, `${ck.name}s on both risers: the water can't run back`, ck.none ? `No check valves: ${ck.why}` : `${ck.name}s: ${ck.why}`);
    add('iso', iv.ok, `${iv.name}s above the checks: either pump can come out while the other works`, iv.teaches);
    // 5. getting at it without climbing in
    const access = sys.valves === 'top' && sys.rails;
    add('access', access, 'The valves are above the hatch and the pumps come up their guide rails on a chain: nobody climbs into the pit',
      sys.valves === 'pit' ? 'The valves are down in the pit: to work on them someone climbs into a permit-required confined space (no fresh air, gas from souring drink, a long way out). Put them above the hatch'
        : 'No guide rails: pulling a pump means climbing into the pit, a permit-required confined space. Rails and a chain bring it up through the hatch');
    if (!access) bad.access = 'bad';
    // 6. a drain pump that passes what comes down the trench
    add('solids', pu.solids >= 35, `${pu.name.split(' ').pop()} passes ${pu.solids} mm solids: caps, labels and broken glass go through it`,
      `${pu.name} has a fine intake screen (only ${pu.solids} mm gets through): caps, labels and broken glass from the filler clog it. Use a vortex drain pump`);
    // 7. the panel within reach, the discharge clear overhead
    let reach = !g.panel.none;
    if (reach) {
      const W = F.walkMap(F.blocksFor(ctx.L.m, ctx.v.links, ctx.v.cat, true).concat([g.pit.rect, g.panel.r], g.things.filter(t => t.eq || t.pipe).map(t => t.r)));
      reach = W.reach(g.panel.x, PANEL.y, g.panel.z, 0.25) <= F.WALK.reach - F.WALK.margin;
    }
    add('panel', reach, `${TAGS.panel}, the pump panel on its post by the pit, is in reach`, g.panel.none ? 'There\'s no room beside the pit for the pump panel\'s post' : `You can't walk up to ${TAGS.panel}, the pump panel beside the pit: move the pit out where you can reach it`);
    if (!reach) bad.panel = 'far';
    add('route', !g.disch.hit, `${TAGS.line} runs overhead (${Y} m) to ${SC1.name} in the back wall: ${g.disch.len.toFixed(1)} m`, `${TAGS.line} runs into ${g.disch.hit} overhead${g.disch.of > 1 ? ': try another route' : ''}`);
    if (g.disch.hit) bad.route = 'hit';
    return { ok: out.every(c => c.ok), ready: true, checks: out, g, bad };
  }

  // ---------- The sump test ----------
  function commission(sysIn, ctx) {
    const sys = normSys(sysIn) || empty(), C = checks(sys, ctx), key = keyOf(sys) + '|' + (ctx ? ctx.key : '');
    const res = { pass: false, lines: [], notes: [], key, at: Date.now(), sz: '' };
    if (!C.ready) { res.lines.push({ pass: false, text: C.checks.filter(c => !c.ok).map(c => c.text)[0] || 'Place the pit first' }); return res; }
    const g = C.g, pl = plant(sys, g), st = pl.st, H = pl.H, fl = sys.floats, pu = H.pu, A = pl.A, tags = TAGS.pumps, pname = pu.name.split(' ').pop();
    for (const c of C.checks) if (!c.ok) res.lines.push({ pass: false, text: c.text });
    // what one pump and both do half way between OFF and LEAD
    const mid = (fl.off + fl.lead) / 2, one = pl.flowsAt(mid, [true, false]), both = pl.flowsAt(mid, [true, true]);
    const v1 = one.qd / area(H.S.id), v2 = both.qd / area(H.S.id), qWash = FLOW.wash + FLOW.base, qDump = FLOW.dump + FLOW.base;
    // an hour
    const trace = [];
    let maxN = 0, maxD = 0, lagAt = -1, alarmAt = -1, backAt = -1, bothT = 0;
    for (let t = 0; t < TEST.T; t++) {
      const wash = t >= TEST.wash[0] && t < TEST.wash[1], dump = t >= TEST.dump[0] && t < TEST.dump[1];
      const qin = (FLOW.base + (wash ? FLOW.wash : 0) + (dump ? FLOW.dump : 0)) / 1000;
      pl.step(1, qin);
      const normal = t < TEST.dump[0];
      if (normal) maxN = Math.max(maxN, st.h); else maxD = Math.max(maxD, st.h);
      if (normal && st.lag && lagAt < 0) lagAt = t;
      if (normal && st.alarm && alarmAt < 0) alarmAt = t;
      if (st.backup && backAt < 0) backAt = t;
      if (st.run[0] && st.run[1]) bothT++;
      if (t % 10 === 0) trace.push({ t, h: Math.round(st.h * 1000) / 1000, r: (st.run[0] ? 1 : 0) + (st.run[1] ? 2 : 0), qin: Math.round(qin * 1e5) / 100, qd: Math.round(st.qd * 1e5) / 100 });
    }
    const n = [startsIn(st, 0, TEST.T + 1), startsIn(st, 1, TEST.T + 1)];
    // the worst case for starts: water coming in at half one pump's flow (a cycle every 4V/Q), shared by the alternator
    const V = A * (fl.lead - fl.off), Q = one.qnet, cyc = Q > 1e-6 ? 4 * V / Q : Infinity, worst = Q > 1e-6 ? Math.ceil(3600 / cyc / 2) : 0;
    // 1. the discharge: one pump moves the water up it at 0.6 to 2.4 m/s
    const back = H.back && one.q[1] < -1e-6;
    res.lines.push(back ? { pass: false, text: `With no check valves ${fls(-one.q[1] * 1000)} of the ${fls(one.q[0] * 1000)} ${tags[0]} pumps runs straight back down through ${tags[1]}: only ${fls(Math.max(0, one.qd) * 1000)} reaches ${SC1.name}` }
      : one.qd <= 1e-5 ? { pass: false, text: `${tags[0]} can't lift the water to ${SC1.name}: ${pname} makes ${pu.H0} m at most, and the lift alone is ${(Y + H.d.depth - mid).toFixed(1)} m` }
        : v1 < VMIN ? { pass: false, text: `Only ${v1.toFixed(2)} m/s in ${TAGS.line} with one pump: grit and broken glass settle in it and block it. A smaller pipe keeps it moving at ${VMIN} m/s (2 ft/s) or more` }
          : v1 > VMAX ? { pass: false, text: `${v1.toFixed(2)} m/s in ${TAGS.line} with one pump: over ${VMAX} m/s (8 ft/s) the pipe wears, friction eats the pump's head, and the check valves slam shut when a pump stops. A bigger pipe` }
            : { pass: true, text: `One pump sends ${fls(one.qd * 1000)} up ${TAGS.line} at ${v1.toFixed(2)} m/s: fast enough to carry grit and glass, slow enough not to slam the check valves (${VMIN} to ${VMAX} m/s)` });
    // 2. a normal day: one pump keeps up with the washdown on its own, so the other is a real standby
    res.lines.push(lagAt < 0 && alarmAt < 0 ? { pass: true, text: `During the washdown (${FLOW.hoses} hoses, ${FLOW.wash} L/s for 20 minutes) one pump kept up on its own: the water peaked at ${fcm(maxN)}, below LAG at ${fcm(fl.lag)}, so the other pump is a real standby` }
      : { pass: false, text: `During the washdown the water reached LAG ${fmin(Math.max(0, (lagAt >= 0 ? lagAt : alarmAt) - TEST.wash[0]))} in and the second pump had to help: with either pump out for repair the pit would overflow. One pump has to keep up with ${fls(qWash)} on its own; ${pname} moves ${fls(one.qnet * 1000)} here` });
    // 3. the dump: the trench doesn't back up
    const dumpL = Math.round((TEST.dump[1] - TEST.dump[0]) * FLOW.dump / 100) * 100;
    res.lines.push(backAt < 0 ? { pass: true, text: `When a bad batch was dumped (${dumpL.toLocaleString('en-US')} L at ${FLOW.dump} L/s) ${bothT ? 'both pumps ran and ' : ''}the water peaked at ${fcm(maxD)}, below where the trench comes in (${fcm(g.trench.inlet)})` }
      : { pass: false, text: `When a bad batch was dumped (${dumpL.toLocaleString('en-US')} L at ${FLOW.dump} L/s) the pit filled to the trench ${fmin(Math.max(0, backAt - TEST.dump[0]))} in: the trench backed up and drink spread over the floor round the filler. ${both.qnet * 1000 >= qDump ? 'Start the lag pump sooner (a lower LAG float)' : `Both pumps together move ${fls(both.qnet * 1000)}: bigger pumps, a bigger pipe, or a bigger pit to hold the rest`}` });
    // 4. starts
    const most = Math.max(...n), okStarts = most <= pu.starts && worst <= pu.starts;
    res.lines.push(okStarts ? { pass: true, text: `Each pump started at most ${most} times in the hour; at worst (water in at half a pump's flow, a cycle every ${fmin(cyc)}, the alternator sharing them) ${worst} an hour, within ${pname}'s ${pu.starts}` }
      : { pass: false, text: `${most > pu.starts ? `A pump started ${most} times in the hour` : `At worst (water in at half a pump's flow) each pump would start ${worst} times an hour`}: ${pname} may start only ${pu.starts}, and every start heats the motor. Put more water between OFF and LEAD (${Math.round(V * 1000)} L now): a bigger pit, or the floats further apart` });
    // notes
    res.notes.push(`${tags[0]} alone: ${(one.qnet * 3600).toFixed(1)} m³/h (${fls(one.qnet * 1000)}) against ${one.head[0].toFixed(1)} m of head; both together ${fls(both.qnet * 1000)} (${v2.toFixed(1)} m/s in ${TAGS.line})`);
    res.notes.push(`The alternator took turns: ${tags[0]} started ${n[0]} times and ${tags[1]} ${n[1]}; ${bothT ? `both ran together for ${fmin(bothT)}` : 'the second pump never had to help'}`);
    if (H.back) res.notes.push(`With no check valves ${Math.round(H.drainback * 1000)} L run back into the pit every time the pumps stop, and the pumps start again sooner`);
    const fillMin = V / (FLOW.base / 1000) / 60;
    res.notes.push(`On drips alone (${FLOW.base} L/s) the pit takes ${Math.round(fillMin)} minutes to fill from OFF to LEAD, and ${Math.round(A * fl.off * 1000)} L below OFF never leave: sugary water that sits goes sour and smells. Washing the pit out is part of sanitation (Part 7)`);
    const b = bom(sys, g); res.notes.push(`Parts and pipe: ${money(b.total)}`);
    res.pass = res.lines.every(l => l.pass);
    Object.assign(res, { trace, one: { q: one.qnet, qd: one.qd, head: one.head[0], v: v1 }, both: both.qnet, v2, maxN, maxD, starts: n, worst, cyc, inlet: g.trench.inlet, floats: Object.assign({}, fl), depth: H.d.depth, lagAt, alarmAt, backAt, bothT });
    return res;
  }

  // ---------- The parts list ----------
  function bom(sysIn, g) {
    const sys = normSys(sysIn); if (!sys || !sys.pit) return { rows: [], total: 0 };
    const rows = [], add = (tag, name, price) => { if (price > 0) rows.push({ tag, name, price }); };
    const pd = PITS[sys.pit.model], pu = PUMPS[sys.pump], ck = CHECKS[sys.check], iv = ISOS[sys.iso], S = SIZES[sys.size];
    add(TAGS.pit, pd.name + ' with its hatch', pd.price);
    TAGS.pumps.forEach(t => add(t, pu.name + ' (' + pu.spec + ')', pu.price));
    if (sys.rails) add('', 'Guide rails and lifting chains, both pumps', 2 * RAIL_PRICE);
    if (!ck.none) add('CHK-301/302', ck.name + 's', 2 * ck.price);
    if (!iv.none) add('HV-301/302', iv.name + 's', 2 * iv.price);
    add('LS-301..304', 'Floats: OFF, LEAD, LAG, ALARM', 4 * FLOAT_PRICE);
    add(TAGS.panel, 'Duplex pump panel: alternator, Hand-Off-Auto, run lights, beacon and horn', PANEL.price);
    if (g && g.trench) add(TAGS.trench, `Trench drain, ${g.trench.len.toFixed(1)} m of 200 mm grated channel`, g.trench.len * TRENCH.price);
    if (g && g.disch) add(TAGS.line, `${S.name} PVC discharge and risers, ${(g.disch.len + 2 * (pd.depth + HATCH)).toFixed(1)} m`, (g.disch.len + 2 * (pd.depth + HATCH)) * S.m);
    add('SC-1', 'Connection to the building drain', SC1_PRICE);
    return { rows, total: rows.reduce((s, r) => s + r.price, 0) };
  }

  // ---------- A suggested sump ----------
  // The pit as close to the filler as it fits (a short trench comes in shallow), an SP-12 with two SD-15s, ball checks and
  // gate valves above the hatch, rails, a 2 in discharge, floats spaced for easy cycles
  function suggest(ctx) {
    const base = { v: 1, pit: null, pump: 'sd15', check: 'ball', iso: 'gate', valves: 'top', rails: 1, size: '2', pick: -1, tpick: -1, floats: Object.assign({}, DEF.floats) };
    if (!ctx) return normSys(base);
    const F = FAC(), H = F.HALL, things = thingsOf(ctx), [sx, sz] = ctx.start, cands = [];
    for (let dx = -9; dx <= 9; dx += 0.5) for (let dz = -9; dz <= 9; dz += 0.5) { const x = Math.round((sx + dx) * 2) / 2, z = Math.round((sz + dz) * 2) / 2; cands.push([x, z, Math.abs(x - sx) + Math.abs(z - sz)]); }
    cands.sort((a, b) => a[2] - b[2]);
    const fit = s => { const t = geom(s, ctx).trench; s.floats.alarm = Math.min(s.floats.alarm, Math.floor((t.inlet - 0.05) * 20) / 20); return s; };
    let tries = 0;
    for (const [x, z] of cands) {
      const R = PITS.sp12.d / 2 + 0.15, r = [x - R, x + R, z - R, z + R];
      if (r[0] < H.x0 + 0.4 || r[1] > H.x1 - 0.4 || r[2] < H.z0 + 0.4 || r[3] > H.z1 - 0.4) continue;
      if (things.some(t => overlap(pad(r, 0.3), t.r))) continue;
      const s = normSys(Object.assign({}, base, { pit: { model: 'sp12', x, z } }));
      const g = geom(s, ctx); if (g.trench.hit || g.disch.hit || g.panel.none) continue;
      fit(s);
      if (++tries > 40) break;
      if (!checks(s, ctx).ok) continue;
      // the pipe and pump that pass the hour (a short, low lift can push a 2 in pipe too fast: then 3 in)
      for (const [pump, size] of [['sd15', '2'], ['sd15', '3'], ['sd30', '3']]) { const o = Object.assign({}, s, { pump, size }); if (commission(o, ctx).pass) return normSys(o); }
      return s;
    }
    return normSys(base);
  }
  const pad = (r, m) => [r[0] - m, r[1] + m, r[2] - m, r[3] + m];

  // ---------- On the line ----------
  // The water: drips (0.05 L/s), what the filler spills and foams over, a relief line's floor drain, and the washdown
  // hose by the filler (0.6 L/s while it is on). Floats, the alternator, Hand-Off-Auto and the alarm work; each problem is
  // said once.
  function runtime(sysIn, ctx) {
    const sys = normSys(sysIn); if (!sys || !sys.pit || !ctx) return null;
    const g = geom(sys, ctx), pl = plant(sys, g), st = pl.st, events = [];
    const rt = {
      sys, g, pl, st, events, ctx, hose: false, horn: false, quiet: false, acc: 0, inQ: 0, line: null, tripSaid: [false, false],
      // a message: to the filler (where the trench starts), so the game shows it, and kept here
      say(msg) { const L = rt.line, s0 = L && (L.stations.find(x => x.type === 'filler' || x.type === 'fillcap') || L.stations[0]); if (s0) s0.events.push(msg); events.push(msg); if (events.length > 50) events.shift(); },
      // every scan from the line: the water that came down the trench since the last step
      step(dt, L) {
        if (L) rt.line = L;
        rt.acc += dt; if (rt.acc < 0.1 - 1e-9) return;
        const d = rt.acc; rt.acc = 0;
        let litres = FLOW.base * d + (rt.hose ? FLOW.hose * d : 0);
        if (L) { if (L.toDrain) { litres += L.toDrain; L.toDrain = 0; } if (L.product && L.product.toDrain) { litres += L.product.toDrain; L.product.toDrain = 0; } }
        rt.inQ = litres / d;
        const a0 = st.alarm, b0 = st.backup, t0 = st.trip.slice();
        pl.step(d, litres / 1000 / d);
        if (st.alarm && !a0) { rt.quiet = false; rt.say(`The sump alarm: the water in ${TAGS.pit} is up to the ALARM float (${fcm(st.h)}). Is a pump switched off or tripped? The pump panel ${TAGS.panel} is by the pit.`); }
        rt.horn = st.alarm && !rt.quiet;
        if (st.backup && !b0) rt.say(`The trench is backing up: ${TAGS.pit} is full to where the trench comes in, and water is pooling round the filler.`);
        for (let i = 0; i < 2; i++) if (st.trip[i] && !t0[i] && !rt.tripSaid[i]) rt.tripSaid[i] = true, rt.say(`${TAGS.pumps[i]} tripped on its thermal switch: it ran with its motor out of the water (Hand runs it past the OFF float). It resets once it cools.`);
      },
      cycleHOA(id) { const i = TAGS.pumps.indexOf(id); if (i < 0) return null; rt.tripSaid[i] = false; st.hoa[i] = st.hoa[i] === 'auto' ? 'off' : st.hoa[i] === 'off' ? 'hand' : 'auto'; return st.hoa[i]; },
      hoseToggle() { rt.hose = !rt.hose; return rt.hose; },
      silence() { if (!st.alarm) return false; rt.quiet = true; rt.horn = false; return true; },
      read(id) {
        if (id === TAGS.pit) return { level: st.h, pct: st.h / PITS[sys.pit.model].depth, alarm: st.alarm, backup: st.backup, lead: TAGS.pumps[st.lead], floats: Object.assign({}, st.floats), inQ: rt.inQ };
        const i = TAGS.pumps.indexOf(id);
        if (i >= 0) return { run: st.run[i], hoa: st.hoa[i], trip: st.trip[i], q: st.q[i], lead: st.lead === i, starts: startsIn(st, i) };
        return null;
      },
      summary() {
        const pn = i => `${TAGS.pumps[i]} ${st.trip[i] ? 'tripped' : st.run[i] ? 'running' : st.hoa[i] === 'off' ? 'off' : 'standing by'}${st.lead === i ? ' (lead)' : ''}`;
        return `${TAGS.pit} at ${fcm(st.h)}${st.alarm ? ' ALARM' : ''}, ${pn(0)}, ${pn(1)}${rt.hose ? ', hose on' : ''}`;
      }
    };
    return rt;
  }

  // ---------- Save helpers (save.factory.pipes.sump) ----------
  function normSave(f) {
    if (!f || !f.pipes || typeof f.pipes !== 'object') return f;
    const s = f.pipes.sump;
    if (!s || typeof s !== 'object') { delete f.pipes.sump; return f; }
    const o = {}, d = normSys(s.draft), i = normSys(s.installed), t = s.test;
    if (d) o.draft = d; if (i && i.pit) o.installed = i;
    if (o.installed && typeof s.at === 'string' && s.at.length < 200) o.at = s.at;
    if (t && typeof t.key === 'string') o.test = { pass: !!t.pass, at: +t.at || 0, key: t.key, sz: '' };
    f.pipes.sump = o; return f;
  }
  const slot = f => { f.pipes = f.pipes || {}; f.pipes.sump = f.pipes.sump || {}; return f.pipes.sump; };
  const draft = f => (f && f.pipes && f.pipes.sump && f.pipes.sump.draft) || null;
  const installed = f => (f && f.pipes && f.pipes.sump && f.pipes.sump.installed) || null;
  function setDraft(f, sys) { slot(f).draft = normSys(sys); }
  function testOf(f, ctx) { const t = f && f.pipes && f.pipes.sump && f.pipes.sump.test, d = draft(f); return t && d && t.key === keyOf(d) + '|' + (ctx ? ctx.key : '') ? t : null; }
  function saveTest(f, r) { slot(f).test = { pass: r.pass, at: r.at, key: r.key, sz: '' }; }
  // where the trench started (under the filler's fill head) when it went in service: if the filler moves, or the layout
  // changes, it comes out of service until it passes its test again
  const sameSpot = (f, ctx) => { const s = f && f.pipes && f.pipes.sump; return !s || !s.at || (!!ctx && s.at === ctx.key); };
  function install(f, ctx) { const t = testOf(f, ctx); if (!t || !t.pass) return false; const s = slot(f); s.installed = normSys(draft(f)); s.at = ctx.key; return true; }
  function uninstall(f) { if (f && f.pipes && f.pipes.sump) { delete f.pipes.sump.installed; delete f.pipes.sump.at; } }
  function inService(f) {
    const s = installed(f), ctx = ctxOf(f); if (!s || !ctx || !sameSpot(f, ctx)) return null;
    return checks(s, ctx).ok ? { sys: s, ctx } : null;
  }
  let rowMemo = { k: null, v: null };
  function row(f) {
    if (!f || !f.layout) return null;
    const b = f.installed && f.installed.filler, k = JSON.stringify((f.pipes && f.pipes.sump) || null) + '|' + JSON.stringify(f.layout) + '|' + (b && b.head ? b.head.x : '') + '|' + JSON.stringify((f.pipes && f.pipes.product) || null);
    if (rowMemo.k === k) return rowMemo.v;
    const s = installed(f), d = draft(f), ctx = ctxOf(f), T = 'Floor sump';
    let v;
    if (s) {
      const moved = !!(ctx && !sameSpot(f, ctx)), ok = !!(ctx && !moved && checks(s, ctx).ok), changed = !!(d && keyOf(d) !== keyOf(s));
      v = moved ? [T, 'The line has changed: test the sump again (a contractor\'s pump keeps the pit down)', 'bad']
        : !ok ? [T, 'It no longer fits the line: a contractor\'s pump keeps the pit down', 'bad'] : [T, changed ? 'In service, changes planned' : 'In service', changed ? 'warm' : ''];
    } else if (!d || !d.pit) v = [T, 'Not built yet: a contractor\'s temporary pump keeps the pit down', 'warm'];
    else { const t = ctx && testOf(f, ctx); v = [T, t && t.pass ? 'Passed its sump test, not in service yet' : t ? 'Planned, failed its sump test' : 'Planned, not tested yet', 'warm']; }
    rowMemo = { k, v }; return v;
  }
  // factory.js machines(): put the sump on the line (Line.move steps it with the water that comes down the trench)
  function attach(M, f) {
    const ok = inService(f); if (!ok) return null;
    const m = M.find(x => x.sim && x.sim.line); if (!m) return null;
    const rt = runtime(ok.sys, ok.ctx); if (!rt) return null;
    m.sim.line.sump = rt;
    return rt;
  }

  const SUMP = { Y, HATCH, INTAKE, SC1, TRENCH, FLOW, TEST, PANEL, VMIN, VMAX, PITS, PIT_TEXT, PUMPS, CHECKS, ISOS, SIZES, SIZE_IDS, FLOATS, FLOAT_TEXT, TAGS, DEF, RAIL_PRICE, FLOAT_PRICE,
    normSys, keyOf, empty, ctxOf, thingsOf, pitRect, geom, trenchHits, loss, hydOf, solveAt, plant, startsIn, checks, commission, bom, suggest, runtime,
    normSave, draft, installed, setDraft, testOf, saveTest, sameSpot, install, uninstall, inService, row, attach, money, fls, fcm, fmin };
  if (root.PLCF) root.PLCF.SUMP = SUMP;
  if (typeof module !== 'undefined' && module.exports) module.exports = { SUMP };
})(typeof window !== 'undefined' ? window : globalThis);
