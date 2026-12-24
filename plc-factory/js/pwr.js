/* PLC Factory - step 6, Part 4c: the 480 V side of your factory. DOM-free (the game and the Node tests both load it).
 * Every motor gets a branch circuit sized from its nameplate: short-circuit protection (fuses or a breaker), a starter
 * (a contactor with its coil and an overload relay, or a PowerFlex 525 drive with its parameters) and its three leads
 * landed in an order (which way a motor turns with them in order is its own business: bump it). Every panel and every
 * packaged machine (compressors, the dryer, the sump's pump panel) gets a feeder from MSB-1: a breaker and a cable run
 * along the tray, sized by the NEC rules a real electrician works to (430.24, 430.52, 430.62, MCA and MOP, voltage drop,
 * the fault current against the panel's SCCR).
 * The test checks it all, then bumps, starts and runs every motor and works out what a jam would do. In service, the
 * machines' power circuits (power.js: the meter, the prints, the power breakdowns) use your fuses, contactors,
 * overloads and drives, and MSB-1 lists your feeders.
 * Exposes PLCF.PWR: the catalogs, ctxOf, normSys, empty, keyOf, suggest, makers, branchCheck, feederNeeds, checks,
 * bump, commission, bom, the save helpers (save.factory.power), row, attach, feedersOf.
 */
(function (root) {
  'use strict';
  const P = root.PLCF || (root.PLCF = {});
  const FAC = () => P.FACTORY, BT = () => P.BOTTLE, PIPE = () => P.PIPE, AIR = () => P.AIR, SUMP = () => P.SUMP;

  // ---------- Values ----------
  const VLL = 480, VLN = 277, ISC_MSB = 20000;            // volts; the bolted fault current at MSB-1 (A, from its label)
  const ZS = VLN / ISC_MSB;                               // the source impedance that gives it (ohms per phase)
  const LRA = 6, PEAK = 1.4;                              // starting current (x FLA) and the first half-cycle's peak on top
  const OL_TRIP = 40;                                      // as power.js: an overload's heat rises (r^2 - 1) a second, trips at 40
  const STALL = 20;                                        // seconds a stalled motor stands its locked-rotor current
  const RUN_S = 600;                                       // the test run: 10 minutes
  const T1_A = 0.52, T1P_A = 0.21;                         // a machine panel's 250 VA control transformer, a pump starter's 100 VA (A at 480 V)
  const TRAY = 9;                                          // metres a feeder adds to the floor distance: up to the tray, down, slack in each end
  const r2 = x => Math.round(x * 100) / 100;
  const money = v => '$' + Math.round(v).toLocaleString('en-US');
  const fA = a => (a == null || !isFinite(a)) ? '-' : a < 10 ? String(r2(a)).replace(/(\.\d)0$/, '$1') + ' A' : Math.round(a * 10) / 10 + ' A';
  const pct = x => Math.round(x * 100) + '%';
  const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];

  // NEC Table 430.250: full-load current of 460 V three-phase motors, by size (kW, hp, A). Size wires, fuses and breakers
  // from it (430.6(A)(1)); set the overload from the nameplate FLA (430.6(A)(2)).
  const NEC = [[0.37, '1/2', 1.1], [0.55, '3/4', 1.6], [0.75, '1', 2.1], [1.1, '1-1/2', 3.0], [1.5, '2', 3.4], [2.2, '3', 4.8], [3.7, '5', 7.6],
    [5.5, '7-1/2', 11], [7.5, '10', 14], [11, '15', 21], [15, '20', 27], [18.5, '25', 34], [22, '30', 40]];
  function necRow(kw) { let b = NEC[0]; for (const r of NEC) if (Math.abs(r[0] - kw) < Math.abs(b[0] - kw)) b = r; return b; }

  // Branch short-circuit protection. max: the NEC 430.52 limit (x FLC; the next standard size up is allowed).
  // K: melt or trip time t = K / (r^2 - 1) at r x the rating. inst: a breaker's instant trip (x rating) against the
  // first peak of the starting current. sccr: what a panel built with it is rated to stand (kA at 480Y/277 V).
  const FUSE_SIZES = [0.5, 0.8, 1, 1.25, 1.6, 2, 2.5, 3, 3.2, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30];
  const MCB_SIZES = [0.5, 1, 1.6, 2, 3, 4, 6, 8, 10, 13, 15, 20, 25, 30];
  const PROT = {
    tdf: { name: 'Class CC time-delay fuses', short: 'time-delay fuses', tag: 'FU', max: 1.75, K: 240, sizes: FUSE_SIZES, sccr: 100, price: 120, fuse: true,
      teaches: 'LP-CC fuses in a 1492-FB3 holder. The time delay rides through the motor\'s starting current, so they can be sized close: NEC 430.52 allows up to 175% of the table current.' },
    fast: { name: 'Class CC fast-acting fuses', short: 'fast-acting fuses', tag: 'FU', max: 3.0, K: 6, sizes: FUSE_SIZES, sccr: 100, price: 110, fuse: true,
      teaches: 'Fast fuses melt quickly on any overcurrent, the starting current too. They need room: up to 300% of the table current, and a slow-starting load needs most of it.' },
    mcbC: { name: '1489-M breaker, C curve', short: 'C-curve breaker', tag: 'CB', max: 2.5, K: 60, inst: 7.5, sizes: MCB_SIZES, sccr: 10, price: 95,
      teaches: 'A miniature breaker: no fuses to stock, reset it after a trip. The C curve trips at once between 5 and 10 times its rating, close to a motor\'s first peak. Up to 250%.' },
    mcbD: { name: '1489-M breaker, D curve', short: 'D-curve breaker', tag: 'CB', max: 2.5, K: 60, inst: 15, sizes: MCB_SIZES, sccr: 10, price: 110,
      teaches: 'The motor version of the miniature breaker: the D curve waits until 10 to 20 times its rating before it trips at once, so starts don\'t trip it. Up to 250%.' },
    mpcb: { name: '140MT motor protection breaker', short: 'motor protection breaker', tag: 'MP', inst: 13, sccr: 65, price: 210, ol: true,
      teaches: 'A breaker and an overload in one: its dial is set to the motor\'s FLA like an overload, and it trips at once at 13 times the top of its range. With a contactor it makes a whole starter, no fuses.' }
  };
  const PROT_IDS = Object.keys(PROT);
  const MPCB = { B40: [0.25, 0.4], B63: [0.4, 0.63], C10: [0.63, 1.0], C16: [1.0, 1.6], C25: [1.6, 2.5], C40: [2.5, 4.0], C63: [4.0, 6.3], D10: [6.3, 10], D16: [10, 16] };
  // Starters
  const KS = { C09: { a: 9, price: 120 }, C12: { a: 12, price: 140 }, C16: { a: 16, price: 175 }, C23: { a: 23, price: 230 } };
  const COILS = { dc24: '24 V DC coil', ac120: '120 V AC coil' };
  const OLS = { E1A: [0.1, 0.5], E1B: [0.2, 1.0], E1C: [1.0, 5.0], E1D: [3.2, 16] };
  const OL_PRICE = 260;
  // PowerFlex 525 drives, 480 V: output amps, input amps, the input fuses the drive manual lists (min is 125% of the input)
  const VFDS = { D1P4: { out: 1.4, inp: 1.9, kw: 0.4, fmax: 6, price: 560 }, D2P3: { out: 2.3, inp: 3.2, kw: 0.75, fmax: 6, price: 640 },
    D4P0: { out: 4.0, inp: 5.7, kw: 1.5, fmax: 10, price: 760 }, D6P0: { out: 6.0, inp: 7.5, kw: 2.2, fmax: 15, price: 890 }, D010: { out: 10.5, inp: 13.8, kw: 4, fmax: 25, price: 1150 } };
  const VFD_IDS = Object.keys(VFDS);
  // (Part 5d) 5 and 15: the drive's embedded EtherNet/IP port, so your program starts it and sends its speed
  const START_SRC = { 1: 'Keypad', 2: 'DigIn TrmBlk', 3: 'Serial/DSI', 4: 'Network Opt', 5: 'EtherNet/IP' };
  const SPEED_REF = { 1: 'Drive Pot', 2: 'Keypad Freq', 3: 'Serial/DSI', 4: 'Network Opt', 5: '0-10V Input', 6: '4-20mA Input', 15: 'EtherNet/IP' };
  // (Part 5d) what the drive does when its EtherNet/IP connection times out (C143) or the controller stops running
  // (C144). 4 Send Flt Cfg (C145-C150) is not in the game.
  const EN_ACT = { 0: 'Fault', 1: 'Stop', 2: 'Zero Data', 3: 'Hold Last' };
  // A new drive out of the box (its own rating where the motor's goes)
  const vfdDefault = id => ({ 31: 460, 32: 60, 33: VFDS[id].out, 34: VFDS[id].out, 36: 1750, 41: 10, 42: 10, 46: 1, 47: 1, kf: 60, 143: 0, 144: 0 });
  const PARAMS = [[31, 'Motor NP Volts', 'V'], [32, 'Motor NP Hertz', 'Hz'], [33, 'Motor OL Current', 'A'], [34, 'Motor NP FLA', 'A'], [36, 'Motor NP RPM', 'rpm'],
    [41, 'Accel Time 1', 's'], [42, 'Decel Time 1', 's'], [46, 'Start Source 1', ''], [47, 'Speed Reference1', ''], ['kf', 'Keypad Freq', 'Hz'],
    [143, 'EN Comm Flt Actn', ''], [144, 'EN Idle Flt Actn', '']];
  const INT_P = [46, 47, 143, 144];
  // Is this drive run over EtherNet/IP (its start, its speed or both)?
  const netRun = p => !!p && (p[46] === 5 || p[47] === 15);
  const LEADS = ['123', '132', '213', '231', '312', '321'];
  const odd = l => ['132', '213', '321'].includes(l);
  // Feeders: molded-case breakers in MSB-1 (NEC 240.6 standard sizes; 15 A is the smallest), THHN copper in conduit
  // (NEC 310.16 at 75 °C; resistance from Chapter 9 Table 9, ohms per km), the ground wire from NEC 250.122
  const BRK = [15, 20, 25, 30, 35, 40, 45, 50, 60, 70, 80, 90, 100];
  const AWG = { '14': { amp: 20, r: 10.2, price: 4 }, '12': { amp: 25, r: 6.6, price: 5 }, '10': { amp: 35, r: 3.9, price: 7 }, '8': { amp: 50, r: 2.56, price: 10 },
    '6': { amp: 65, r: 1.61, price: 14 }, '4': { amp: 85, r: 1.02, price: 20 }, '3': { amp: 100, r: 0.82, price: 24 }, '2': { amp: 115, r: 0.66, price: 29 }, '1': { amp: 130, r: 0.52, price: 36 } };
  const AWG_IDS = ['14', '12', '10', '8', '6', '4', '3', '2', '1']; // (Object.keys would put '1' first)
  const egcOf = a => a <= 15 ? '14' : a <= 20 ? '12' : a <= 60 ? '10' : '8';
  const brkPrice = a => 420 + a * 4.5;
  const SPACES = 18; // MSB-1's feeder spaces (FACTORY.MSB.feeders): 6 in each of its three feeder sections (18 since Part 6f: nine machines and the utilities need 13)
  const stdUp = (sizes, a) => sizes.find(s => s >= a - 1e-9);
  const stdDown = a => { let b = BRK[0]; for (const s of BRK) if (s <= a + 1e-9) b = s; return b; };

  // ---------- What needs power ----------
  const LINE = {
    M1: { tag: 'M1', kw: 0.25, hp: '1/3', fla: 0.8, flc: 0.8, rpm: 1725, sf: 1.15, start: 0.3, run: 0.75, conv: true, k: 'K1', ol: 'OL1', out: 'O:0/0' },
    M2: { tag: 'M2', kw: 0.55, hp: '3/4', fla: 1.5, flc: 1.6, rpm: 1140, sf: 1.0, start: 0.4, run: 0.75, conv: true, k: 'K2', ol: 'OL2', out: 'O:0/2' }
  };
  // (step 6 Part 6e) the accumulation table's M2 is its table drive, a 1/2 hp gearmotor on O:0/1 (NEC 430.250: 1.1 A at 460 V)
  const TABLE_M2 = { tag: 'M2', kw: 0.37, hp: '1/2', fla: 1.0, flc: 1.1, rpm: 1725, sf: 1.15, start: 0.3, run: 0.7, conv: true, k: 'K2', ol: 'OL2', out: 'O:0/1' };
  const motorDef = (type, ld) => (type === 'accum' && ld === 'M2' ? TABLE_M2 : LINE[ld]);
  const loadsOf = type => (type === 'palletizer' || type === 'accum' ? ['M1', 'M2'] : ['M1']);
  // Which way each motor turns with its leads in order: the motor maker's and the utility's business, not yours. Fixed
  // per motor (the same in every game), so the bump is the only way to know.
  function senseOf(id) { let h = 7; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return (h >> 4) & 1 ? -1 : 1; }
  function pumpMotor(e, d) {
    const row = necRow(d.kw), rpm = /3500/.test(d.spec) ? 3510 : 1755;
    return { tag: e.id, kw: d.kw, hp: row[1], flc: row[2], fla: r2(row[2] * 0.9), rpm, sf: 1.15, start: d.fam === 'cf' ? 1.5 : 0.8, run: 0.85, pump: true, k: 'K1', ol: 'OL1' };
  }
  // Packaged machines: the nameplate gives MCA and MOP (the maker did the 430 sums inside)
  function pkgPlate(kwMain, extra, nMain) {
    const flc = necRow(kwMain)[2], n = nMain || 1, other = extra + (n - 1) * flc;
    return { flc, mca: r2(1.25 * flc + other), mop: Math.max(15, stdDown(2.25 * flc + other)), fla: r2(n * flc + extra) };
  }
  // Everything in your factory that needs power now: { motors, users, key }
  function ctxOf(f) {
    const F = FAC(), B = BT(); if (!F || !B || !f || !f.layout) return null;
    const v = F.validate(f, f.layout); if (!v.ok || !v.plan) return null;
    const H = F.HALL, mx = (H.msb.x0 + H.msb.x1) / 2, mz = H.z0 + H.msb.d;
    const lenTo = (x, z) => Math.ceil(Math.abs(x - mx) + Math.abs(z - mz) + TRAY);
    const motors = [], users = [];
    v.cat.forEach((c, i) => {
      const q = f.layout.m[i]; if (!q) return;
      const [x, z] = F.toW(q, 4.35, 1.5), uid = 'mach:' + c.type;
      const ms = loadsOf(c.type).map(t => Object.assign({}, motorDef(c.type, t), { id: c.type + ':' + t, user: uid, mtype: c.type,
        what: t === 'M2' ? (c.type === 'accum' ? 'Table drive' : 'Pallet conveyor') : c.name + ' conveyor', where: c.name, label: c.name + ' ' + t, sense: senseOf(c.type + ':' + t), coil: 'dc24' }));
      motors.push(...ms);
      users.push({ id: uid, kind: 'mach', name: c.name + ' panel', short: c.name, x, z, len: lenTo(x, z), motors: ms.map(m => m.id), t1: T1_A, sccrFixed: 65 });
    });
    const PI = PIPE(), ps = PI && PI.inService ? PI.inService(f) : null;
    if (ps) for (const e of ps.sys.eq) {
      if (e.kind !== 'pump') continue; const d = PI.PUMPS[e.model]; if (!d || !d.kw) continue;
      const m = Object.assign(pumpMotor(e, d), { id: 'pump:' + e.id, user: 'pump:' + e.id, what: e.id + ' ' + d.name.replace(/ [A-Z]+-\d+$/, '').toLowerCase(), where: e.id + ' starter', label: e.id, sense: senseOf('pump:' + e.id), coil: 'ac120', model: e.model });
      motors.push(m);
      users.push({ id: m.user, kind: 'pump', name: e.id + ' starter', short: e.id, x: e.x, z: e.z, len: lenTo(e.x, e.z), motors: [m.id], t1: T1P_A, sccrFixed: 65 });
    }
    const AI = AIR(), as = AI && AI.inService ? AI.inService(f) : null;
    if (as) {
      const pads = AI.padsAt();
      for (const id of ['C-1', 'C-2']) {
        const o = as.sys.pads[id]; if (!o) continue; const d = AI.COMPS[o.model]; if (!d || !d.kw) continue;
        const pl = pkgPlate(d.kw, 0.8);
        users.push({ id: 'pkg:' + id, kind: 'pkg', name: id + ' compressor', short: id, what: d.name + ', ' + d.spec, x: pads[id].x, z: pads[id].z, len: lenTo(pads[id].x, pads[id].z), plate: Object.assign(pl, { sccr: 5 }), motors: [] });
      }
      const dr = as.sys.pads['D-1'], dd = dr && dr.model ? AI.DRYERS[dr.model] : null;
      if (dd && dd.kw) {
        const pl = pkgPlate(dd.kw, 0.3);
        users.push({ id: 'pkg:D-1', kind: 'pkg', name: 'D-1 dryer', short: 'D-1', what: dd.name, x: pads['D-1'].x, z: pads['D-1'].z, len: lenTo(pads['D-1'].x, pads['D-1'].z), plate: Object.assign(pl, { sccr: 5 }), motors: [] });
      }
    }
    const SU = SUMP(), ss = SU && SU.inService ? SU.inService(f) : null;
    if (ss) {
      const g = SU.geom(ss.sys, ss.ctx), d = SU.PUMPS[ss.sys.pump];
      if (g && g.panel && d && d.kw) {
        const pl = pkgPlate(d.kw, 0.5, 2);
        users.push({ id: 'pkg:CP-301', kind: 'pkg', name: 'CP-301 sump pump panel', short: 'CP-301', what: 'Duplex panel for two ' + d.name.replace(/ [A-Z]+-\d+$/, '').toLowerCase() + 's, ' + d.spec.split(',')[0], x: g.panel.x, z: g.panel.z, len: lenTo(g.panel.x, g.panel.z), plate: Object.assign(pl, { sccr: 5 }), motors: [] });
      }
    }
    const key = users.map(u => u.id + '@' + u.len + (u.plate ? ':' + u.plate.mca + '/' + u.plate.mop : '')).join(';') + '|' + motors.map(m => m.id + ':' + m.fla).join(',');
    return { f, v, motors, users, key, msb: { x: mx, z: mz } };
  }
  const motorOf = (ctx, id) => (ctx ? ctx.motors.find(m => m.id === id) : null) || null;
  const userOf = (ctx, id) => (ctx ? ctx.users.find(u => u.id === id) : null) || null;

  // ---------- The saved system ----------
  //   { v: 1, br: { 'filler:M1': { prot: 'tdf', a: 1.6, st: 'dol', k: 'C09', coil: 'dc24', ol: 'E1B', dial: 0.8, leads: '123' }
  //                   | { prot: 'mpcb', r: 'C10', dial: 0.8, st: 'dol', k: 'C09', coil: 'dc24', leads: '132' }
  //                   | { prot: 'tdf', a: 3, st: 'vfd', vfd: 'D1P4', p: { 31: 460, ..., kf: 60 }, leads: '123' } },
  //     fd: { 'mach:filler': { sp: 3, a: 15, awg: '14' }, 'pkg:C-1': { ... } } }
  const num = v => (typeof v === 'number' ? v : parseFloat(v));
  const okNum = (v, lo, hi) => { const n = num(v); return isFinite(n) && n >= lo && n <= hi ? n : null; };
  function normBr(b) {
    if (!b || typeof b !== 'object') return null;
    const o = { prot: PROT[b.prot] ? b.prot : null, st: b.st === 'vfd' ? 'vfd' : b.st === 'dol' ? 'dol' : null, leads: LEADS.includes(String(b.leads)) ? String(b.leads) : '123' };
    if (o.prot === 'mpcb') { o.r = MPCB[b.r] ? b.r : null; o.dial = okNum(b.dial, 0.05, 20); }
    else if (o.prot) { const a = okNum(b.a, 0.1, 40); o.a = a != null && PROT[o.prot].sizes.includes(a) ? a : null; }
    if (o.st === 'dol') {
      o.k = KS[b.k] ? b.k : null; o.coil = COILS[b.coil] ? b.coil : null;
      if (o.prot !== 'mpcb') { o.ol = OLS[b.ol] ? b.ol : null; o.dial = okNum(b.dial, 0.05, 20); }
    } else if (o.st === 'vfd') {
      o.vfd = VFDS[b.vfd] ? b.vfd : null;
      const d = o.vfd ? vfdDefault(o.vfd) : null, src = b.p && typeof b.p === 'object' ? b.p : {};
      if (d) {
        o.p = {};
        for (const [k] of PARAMS) { const v = okNum(src[k], 0, 10000); o.p[k] = v == null ? d[k] : INT_P.includes(k) ? Math.round(v) : r2(v); }
        // (Part 5d) C143 and C144: 0 to 3, and left out at 0 (their default), so a save from before 5d keeps its test
        for (const k of [143, 144]) { if (!(o.p[k] >= 1 && o.p[k] <= 3)) delete o.p[k]; }
      }
    }
    return o;
  }
  function normFd(x) {
    if (!x || typeof x !== 'object') return null;
    const sp = Math.round(num(x.sp)), a = num(x.a);
    return { sp: sp >= 1 && sp <= SPACES ? sp : null, a: BRK.includes(a) ? a : null, awg: AWG[String(x.awg)] ? String(x.awg) : null };
  }
  const ID_RE = /^[a-z]+:[A-Za-z0-9-]{1,16}(:M\d)?$/;
  function normSys(s) {
    const o = { v: 1, br: {}, fd: {} };
    if (!s || typeof s !== 'object') return o;
    for (const k of Object.keys(s.br || {}).sort()) { if (!ID_RE.test(k)) continue; const b = normBr(s.br[k]); if (b) o.br[k] = b; }
    for (const k of Object.keys(s.fd || {}).sort()) { if (!ID_RE.test(k)) continue; const x = normFd(s.fd[k]); if (x) o.fd[k] = x; }
    return o;
  }
  const keyOf = s => JSON.stringify(normSys(s));
  const empty = () => normSys({});
  const clone = o => JSON.parse(JSON.stringify(o));

  // ---------- Sizing helpers ----------
  // The NEC 430.52 maximum for a branch device (the next standard size up is allowed)
  function protMax(prot, flc) { const d = PROT[prot]; return d && d.sizes ? stdUp(d.sizes, d.max * flc) || d.sizes[d.sizes.length - 1] : null; }
  const olMax = m => r2(m.fla * (m.sf >= 1.15 ? 1.25 : 1.15));
  const olRange = b => b.prot === 'mpcb' ? MPCB[b.r] : b.st === 'dol' ? OLS[b.ol] : null;
  const vfdOf = b => b && b.st === 'vfd' ? VFDS[b.vfd] : null;
  // The branch device's rating, for the feeder sums (430.62): a fuse or breaker's amps, a 140MT's top setting
  function devA(b) { if (!b || !b.prot) return 0; return b.prot === 'mpcb' ? (MPCB[b.r] ? MPCB[b.r][1] : 0) : b.a || 0; }
  // Good sizes for a motor (the Apprentice's "size it for me")
  function sizeBranch(m, opts) {
    opts = opts || {};
    const b = { prot: 'tdf', st: 'dol', leads: '123' };
    b.a = stdUp(FUSE_SIZES, 1.5 * m.flc);
    b.k = 'C09'; for (const k of Object.keys(KS)) if (KS[k].a >= m.fla) { b.k = k; break; }
    b.coil = m.coil; b.ol = Object.keys(OLS).find(k => OLS[k][0] <= m.fla && OLS[k][1] >= m.fla) || 'E1C'; b.dial = m.fla;
    if (opts.vfd) {
      const id = VFD_IDS.find(k => VFDS[k].out >= m.fla) || 'D010', d = VFDS[id];
      return { prot: 'tdf', a: stdUp(FUSE_SIZES, 1.25 * d.inp), st: 'vfd', vfd: id, leads: '123',
        p: Object.assign(vfdDefault(id), { 33: m.fla, 34: m.fla, 36: m.rpm, 41: 2, 42: 2, 46: 2, 47: 2, kf: 60 }) };
    }
    return b;
  }
  function feederNeeds(ctx, sys, u) {
    if (u.plate) return { amp: u.plate.mca, max: u.plate.mop, load: u.plate.fla, start: u.plate.flc * LRA + (u.plate.fla - u.plate.flc), sccr: u.plate.sccr, how: 'plate' };
    const ms = u.motors.map(id => motorOf(ctx, id)).filter(Boolean);
    const big = ms.reduce((a, m) => (!a || m.flc > a.flc ? m : a), null);
    const others = ms.filter(m => m !== big).reduce((s, m) => s + m.flc, 0) + u.t1;
    const amp = r2((big ? 1.25 * big.flc : 0) + others);
    const bigDev = big ? devA(sys.br[big.id]) : 0;
    const max = Math.max(15, stdDown(bigDev + others));
    // the panel's SCCR: its weakest part (the main breaker Q1 is 65 kA; class CC fuses 100 kA; 1489-M 10 kA)
    let sccr = u.sccrFixed || 65;
    for (const m of ms) { const b = sys.br[m.id]; if (b && PROT[b.prot]) sccr = Math.min(sccr, PROT[b.prot].sccr); }
    const load = r2(ms.reduce((s, m) => s + m.fla, 0) + u.t1);
    return { amp, max, load, start: big ? big.fla * LRA + (load - big.fla) : load, sccr, how: 'sum', big, bigDev, others: r2(others) };
  }
  function suggest(f) {
    const ctx = ctxOf(f), s = empty(); if (!ctx) return s;
    for (const m of ctx.motors) s.br[m.id] = sizeBranch(m);
    ctx.users.forEach((u, i) => {
      const n = feederNeeds(ctx, s, u);
      const a = Math.min(n.max, Math.max(15, stdUp(BRK, n.amp) || 15));
      const brk = n.how === 'plate' ? Math.min(n.max, stdUp(BRK, n.amp)) : a;
      // good practice beyond the minimum: a cable that also carries its breaker's rating, and 2% drop at most
      const awg = AWG_IDS.find(w => AWG[w].amp >= Math.max(n.amp, brk) && vdrop(u.len, n.load, w) <= 0.02) || '1';
      s.fd[u.id] = { sp: i + 1, a: brk, awg };
    });
    return normSys(s);
  }
  // The machine makers' drawings: the branch circuits on their machines (not the pumps, not the feeders)
  function makers(f, sys) {
    const ctx = ctxOf(f), s = normSys(clone(sys || empty())); if (!ctx) return s;
    for (const m of ctx.motors) if (m.conv) {
      const a = stdUp(FUSE_SIZES, 2.25 * m.fla);
      s.br[m.id] = { prot: 'fast', a, st: 'dol', k: 'C09', coil: 'dc24', ol: Object.keys(OLS).find(k => OLS[k][0] <= m.fla && OLS[k][1] >= m.fla), dial: m.fla, leads: '123' };
    }
    return normSys(s);
  }
  const vdrop = (len, I, awg) => Math.sqrt(3) * I * AWG[awg].r / 1000 * len / VLL;
  const iscAt = (len, awg) => VLN / (ZS + AWG[awg].r / 1000 * len);

  // ---------- Checks: what a real inspector or start-up engineer would look at before power goes on ----------
  // Each motor: [{ ok, text, part }]; each feeder: the same. checks(f, sys) gathers them.
  function branchCheck(m, b) {
    const out = [], add = (ok, text, part) => out.push({ ok: !!ok, text, part: part || null });
    if (!b || !b.prot) { add(false, `${m.label}: choose its short-circuit protection`, 'prot'); }
    const D = b && PROT[b.prot], vf = vfdOf(b);
    if (!b || !b.st) add(false, `${m.label}: choose a starter: a contactor and overload, or a drive`, 'st');
    if (D && b.prot === 'mpcb') {
      if (!b.r) add(false, `${m.label}: choose the 140MT's range`, 'prot');
      if (b.st === 'vfd') add(false, `${m.label}: the drive manual lists fuses for its input, not a 140MT: use fuses`, 'prot');
    } else if (D) {
      if (!b.a) add(false, `${m.label}: choose the ${D.short}' size`, 'prot');
      else if (vf) {
        const lo = stdUp(FUSE_SIZES, 1.25 * vf.inp);
        if (!D.fuse) add(false, `${m.label}: the drive manual lists class CC or J fuses for its input, not a breaker`, 'prot');
        else add(b.a >= lo && b.a <= vf.fmax, `${m.label}: input fuses ${fA(b.a)} for the ${b.vfd} drive (its manual: ${fA(lo)} to ${fA(vf.fmax)})`, 'prot');
      } else {
        const mx = protMax(b.prot, m.flc);
        add(b.a <= mx, b.a <= mx ? `${m.label}: ${D.short} ${fA(b.a)}, within the NEC 430.52 limit of ${fA(mx)} (${pct(D.max)} of ${fA(m.flc)})`
          : `${m.label}: ${D.short} ${fA(b.a)} are over the NEC 430.52 limit of ${fA(mx)} (${pct(D.max)} of the table's ${fA(m.flc)}): a fault in the motor leads would burn them before they cleared`, 'prot');
      }
    }
    if (b && b.st === 'dol') {
      if (!b.k) add(false, `${m.label}: choose a contactor`, 'k');
      else add(KS[b.k].a >= m.fla, `${m.label}: contactor 100-${b.k}, ${KS[b.k].a} A (AC-3) for ${fA(m.fla)}`, 'k');
      if (!b.coil) add(false, `${m.label}: choose the contactor's coil`, 'coil');
      const rg = olRange(b), what = b.prot === 'mpcb' ? '140MT dial' : 'overload dial';
      if (b.prot !== 'mpcb' && !b.ol) add(false, `${m.label}: choose an overload relay`, 'ol');
      else if (rg) {
        if (m.fla < rg[0] || m.fla > rg[1]) add(false, `${m.label}: the ${b.prot === 'mpcb' ? '140MT-' + b.r : '193-' + b.ol} covers ${rg[0]}-${rg[1]} A, and the motor's FLA is ${fA(m.fla)}: choose the range with ${fA(m.fla)} in it`, b.prot === 'mpcb' ? 'prot' : 'ol');
        if (b.dial == null) add(false, `${m.label}: set the ${what}`, 'dial');
        else if (b.dial < rg[0] - 1e-9 || b.dial > rg[1] + 1e-9) add(false, `${m.label}: the ${what} only goes from ${rg[0]} to ${rg[1]} A`, 'dial');
        else if (b.dial > olMax(m) + 1e-9) add(false, `${m.label}: ${what} at ${fA(b.dial)} is over ${pct(m.sf >= 1.15 ? 1.25 : 1.15)} of the nameplate ${fA(m.fla)} (NEC 430.32, service factor ${m.sf}): in a jam the motor would cook before it tripped`, 'dial');
        else if (b.dial < m.fla * 0.95) add(false, `${m.label}: ${what} at ${fA(b.dial)} is under the nameplate FLA ${fA(m.fla)}: it will trip whenever the motor works hard. Set it to the nameplate`, 'dial');
        else add(true, `${m.label}: ${what} at ${fA(b.dial)} (nameplate FLA ${fA(m.fla)}, NEC limit ${fA(olMax(m))})`, 'dial');
      }
    }
    if (b && b.st === 'vfd') {
      if (!vf) add(false, `${m.label}: choose the drive`, 'vfd');
      else {
        add(vf.out >= m.fla, vf.out >= m.fla ? `${m.label}: PowerFlex 525 ${b.vfd}, ${fA(vf.out)} out, for ${fA(m.fla)}` : `${m.label}: the ${b.vfd} gives ${fA(vf.out)}, less than the motor's ${fA(m.fla)}`, 'vfd');
        const p = b.p, near = (a, x, t) => Math.abs(a - x) <= Math.max(t || 0.02, 1e-9) * x;
        const bad = [];
        if (!near(p[31], 460)) bad.push(`P031 Motor NP Volts ${p[31]} (nameplate 460)`);
        if (!near(p[32], 60)) bad.push(`P032 Motor NP Hertz ${p[32]} (nameplate 60)`);
        if (!near(p[33], m.fla, 0.05)) bad.push(`P033 Motor OL Current ${p[33]} A (nameplate FLA ${m.fla})`);
        if (!near(p[34], m.fla, 0.05)) bad.push(`P034 Motor NP FLA ${p[34]} A (nameplate ${m.fla})`);
        if (!near(p[36], m.rpm)) bad.push(`P036 Motor NP RPM ${p[36]} (nameplate ${m.rpm})`);
        add(!bad.length, bad.length ? `${m.label}: the drive doesn't know its motor: ${list(bad)}` : `${m.label}: the drive has the motor's nameplate (P031-P036)`, 'vfd');
      }
    }
    return out;
  }
  function checks(f, sys, ctx) {
    ctx = ctx || ctxOf(f); sys = normSys(sys);
    const motors = {}, feeders = {}, general = [];
    if (!ctx) return { ok: false, motors, feeders, general: [{ ok: false, text: 'Build your line first: there is nothing to power yet' }], ctx };
    for (const m of ctx.motors) motors[m.id] = branchCheck(m, sys.br[m.id]);
    const used = {};
    for (const u of ctx.users) {
      const x = sys.fd[u.id], out = [], add = (ok, text, part) => out.push({ ok: !!ok, text, part: part || null });
      feeders[u.id] = out;
      if (!x || !x.sp) { add(false, `${u.short}: choose a feeder space in MSB-1`, 'sp'); }
      else if (used[x.sp]) add(false, `${u.short}: space F${x.sp} already feeds ${used[x.sp]}`, 'sp');
      else used[x.sp] = u.short;
      const n = feederNeeds(ctx, sys, u);
      if (!x || !x.a) add(false, `${u.short}: choose the feeder breaker`, 'a');
      else if (n.how === 'plate') add(x.a <= n.max, x.a <= n.max ? `${u.short}: ${x.a} A breaker, within the nameplate's MOP ${n.max} A` : `${u.short}: ${x.a} A is over the nameplate's MOP of ${n.max} A (maximum overcurrent protection): its motors wouldn't be protected`, 'a');
      else add(x.a <= n.max, x.a <= n.max ? `${u.short}: ${x.a} A breaker, within the panel's ${n.max} A maximum (NEC 430.62)` : `${u.short}: ${x.a} A is over the panel's maximum of ${n.max} A (NEC 430.62: the largest branch device plus the other loads, ${n.max === 15 ? 'and 15 A is the smallest made' : 'rounded down'})`, 'a');
      if (!x || !x.awg) add(false, `${u.short}: choose the cable`, 'awg');
      else {
        const W = AWG[x.awg];
        add(W.amp >= n.amp, W.amp >= n.amp ? `${u.short}: ${x.awg} AWG carries ${W.amp} A, at least the ${fA(n.amp)} it needs (${n.how === 'plate' ? 'MCA on the nameplate' : 'NEC 430.24: 125% of the largest motor plus the rest'})`
          : `${u.short}: ${x.awg} AWG carries only ${W.amp} A, under the ${fA(n.amp)} it needs (${n.how === 'plate' ? 'the nameplate\'s MCA, minimum circuit ampacity' : 'NEC 430.24: 125% of the largest motor plus the rest'})`, 'awg');
        const vd = vdrop(u.len, n.load, x.awg);
        add(vd <= 0.03, `${u.short}: ${Math.round(vd * 1000) / 10}% voltage drop at full load over ${u.len} m${vd <= 0.03 ? '' : ': over 3%, the motors run hot and start slow. A bigger cable'}`, 'awg');
        const isc = iscAt(u.len, x.awg) / 1000;
        add(isc <= n.sccr, isc <= n.sccr ? `${u.short}: ${Math.round(isc * 10) / 10} kA of fault current reaches it, under its ${n.sccr} kA SCCR` : `${u.short}: ${Math.round(isc * 10) / 10} kA of fault current reaches it, over its ${n.sccr} kA SCCR: in a short it could blow apart. ${n.how === 'plate' ? 'A longer or smaller cable limits it' : 'Class CC fuses raise the panel\'s SCCR'}`, 'sccr');
      }
    }
    const all = [].concat(...Object.values(motors), ...Object.values(feeders), general);
    return { ok: all.every(c => c.ok), motors, feeders, general, ctx };
  }

  // ---------- Bump, start, run: what each motor does on the bench ----------
  function bump(m, b) {
    if (!b || !b.st) return { ok: false, text: `${m.label} has no starter yet.` };
    if (b.st === 'dol') {
      if (!b.coil) return { ok: false, text: `${m.label}: its contactor has no coil yet.` };
      if (b.coil !== m.coil) return b.coil === 'ac120'
        ? { ok: false, coil: true, text: `${m.label}: the contactor chatters and won't pull in. Its coil is for 120 V AC, and the PLC output gives it 24 V DC.` }
        : { ok: false, coil: true, burnt: true, text: `${m.label}: a smell of hot varnish and the contactor drops out. Its 24 V DC coil burnt out on the starter's 120 V AC: fit one for 120 V AC.` };
    } else {
      const p = b.p || {};
      if (!vfdOf(b)) return { ok: false, text: `${m.label}: no drive chosen yet.` };
      if (m.pump ? false : p[46] !== 2 && p[46] !== 5) return { ok: false, text: `${m.label}: the PLC's RUN comes in on the drive's terminal block, but P046 Start Source 1 is ${p[46]} (${START_SRC[p[46]] || '?'}): the drive ignores it. Set P046 to 2 (DigIn TrmBlk), or 5 (EtherNet/IP) for your own program to start it over the network.` };
      if (p[47] === 1) return { ok: false, text: `${m.label}: the drive says RUN, 0.0 Hz. P047 Speed Reference1 is 1 (Drive Pot) and the pot on the front is at zero. Set P047 to 2 (Keypad Freq) and the Keypad Freq to 60 Hz.` };
      if (p[47] !== 2 && !(p[47] === 15 && !m.pump)) return { ok: false, text: `${m.label}: the drive runs at 0.0 Hz: P047 Speed Reference1 is ${p[47]} (${SPEED_REF[p[47]] || '?'}), and nothing sends it a speed that way yet. Use 2 (Keypad Freq)${m.pump ? '' : ', or 15 (EtherNet/IP) for your own program to send it'}.` };
    }
    const dir = m.sense * (odd(b.leads) ? -1 : 1);
    const what = m.conv ? (dir > 0 ? 'the belt crept toward the outfeed: forward' : 'the belt crept back toward the infeed: backwards')
      : (dir > 0 ? 'the shaft turned the way of the arrow on the pump casing: right' : 'the shaft turned against the arrow on the pump casing: backwards');
    return { ok: dir > 0, dir, text: `${m.label} bumped: ${what}.` + (dir > 0 ? '' : ' Swap any two of its three leads (moving all three round keeps the same direction).') };
  }
  // melt or trip time of a branch device at a current (seconds; Infinity if never)
  function tripTime(b, I) {
    const D = PROT[b.prot]; if (!D) return Infinity;
    if (b.prot === 'mpcb') {
      const rg = MPCB[b.r]; if (!rg) return Infinity;
      if (I * PEAK > D.inst * rg[1]) return 0.005;
      const r = I / (b.dial || rg[1]); return r > 1.05 ? OL_TRIP / (r * r - 1) : Infinity;
    }
    if (!b.a) return Infinity;
    if (D.inst && I * PEAK > D.inst * b.a) return 0.005;
    const r = I / b.a; return r > 1.05 ? D.K / (r * r - 1) : Infinity;
  }
  // One motor through the test: start, run, jam. Returns { lines: [{pass, text}], start, run }
  function runMotor(m, b) {
    const lines = [], add = (pass, text, bump) => lines.push({ pass: !!pass, text, m: m.id, bump: !!bump });
    const bu = bump(m, b);
    add(bu.ok, bu.text, true);
    const res = { lines, bump: bu };
    if (!bu.ok && !bu.dir) return res;
    const vf = vfdOf(b);
    // the start
    if (vf) {
      const p = b.p;
      const Is = r2(Math.min(1.5, 0.75 + 0.35 / Math.max(0.1, p[41])) * m.fla), tIn = tripTime(b, Is * vf.inp / vf.out);
      if (p[41] < 0.5) add(false, `${m.label}: F012 HW OverCurrent as it started: ${p[41]} s to 60 Hz is too quick for the load. Accel Time 1 (P041) at least 0.5 s.`);
      else if (p[41] > 5) add(false, `${m.label}: ${p[41]} s to reach speed (P041): every start of the belt loses ${Math.round((p[41] - 2) * 10) / 10} s against the drawing's 2 s, and the line loses its pace. 0.5 to 5 s.`);
      else add(tIn > 10, `${m.label}: started on the drive in ${p[41]} s, ${fA(Is)} at most.`);
      if (p[42] < 0.5) add(false, `${m.label}: F005 OverVoltage on the stop: the load pushed energy back into the drive faster than it could take it. Decel Time 1 (P042) at least 0.5 s.`);
      else if (p[42] > 5) add(false, `${m.label}: ${p[42]} s to stop (P042): bottles coast into the next machine after it says stop. 0.5 to 5 s.`);
      if (p[47] !== 15 && Math.abs(p.kf - 60) > 0.5) add(false, `${m.label}: running at ${p.kf} Hz, the belt runs at ${Math.round(0.8 * p.kf / 60 * 100) / 100} m/s, and every timer in the maker's program is set for 0.8 m/s at 60 Hz. Keypad Freq 60 Hz.`);
    } else {
      const Is = LRA * m.fla, t = tripTime(b, Is);
      const D = PROT[b.prot];
      if (t < m.start) add(false, `${m.label}: ${t < 0.01 ? (D.inst ? `the ${D.short} tripped at once on the starting peak (about ${fA(Is * PEAK)}, over ${D.inst} x its rating)` : 'tripped at once') : `the ${D.short} ${D.fuse ? 'blew' : 'tripped'} as it started: ${fA(Is)} for ${m.start} s melts ${fA(b.a)} ${D.short} in ${r2(t)} s`}. ${D.fuse ? 'Bigger fuses (within the NEC limit), or time-delay ones' : b.prot === 'mcbC' ? 'A D-curve breaker rides through starts' : 'A bigger size'}.`);
      else add(true, `${m.label}: started across the line, ${fA(Is)} for ${m.start} s; the ${D.short} would have taken ${t === Infinity ? 'it forever' : r2(t) + ' s'}${t < 3 * m.start ? ' (close: they age and blow some day)' : ''}.`);
    }
    // the run: 10 minutes at its load
    const Ir = r2(m.run * m.fla);
    if (vf) {
      const p = b.p, r = Ir / Math.max(0.01, p[33]);
      add(r <= 1.05, r <= 1.05 ? `${m.label}: ran 10 minutes at ${fA(Ir)} (P033 ${fA(p[33])}).` : `${m.label}: F007 Motor Overload after a while: it runs at ${fA(Ir)}, over the ${fA(p[33])} in P033.`);
    } else {
      const t = tripTime(b, Ir), D = PROT[b.prot];
      if (b.prot !== 'mpcb' && t < RUN_S) add(false, `${m.label}: the ${D.short} ${D.fuse ? 'blew' : 'tripped'} after ${Math.round(t)} s of running at ${fA(Ir)}: ${fA(b.a)} is too small for the running current.`);
      const dial = b.dial, rr = dial ? Ir / dial : 0, tOL = rr > 1.05 ? OL_TRIP / (rr * rr - 1) : Infinity;
      if (tOL < RUN_S) add(false, `${m.label}: the ${b.prot === 'mpcb' ? '140MT' : 'overload'} tripped after ${Math.round(tOL)} s: it runs at ${fA(Ir)} and the dial is at ${fA(dial)}.`);
      else if (dial) add(true, `${m.label}: ran 10 minutes at ${fA(Ir)} against its dial at ${fA(dial)}.`);
      // the jam (worked out, not done): class 10 trips at 6 x its setting in 10 s
      if (dial) {
        const r = LRA * m.fla / dial, tj = 10 * (6 / r) * (6 / r);
        add(tj <= STALL, tj <= STALL ? `${m.label}: in a jam (${fA(LRA * m.fla)}) the ${b.prot === 'mpcb' ? '140MT' : 'overload'} trips in about ${Math.round(tj)} s; the motor stands ${STALL} s.` : `${m.label}: in a jam (${fA(LRA * m.fla)}) the ${b.prot === 'mpcb' ? '140MT' : 'overload'} would take ${Math.round(tj)} s to trip, and the motor burns out after ${STALL}.`);
      }
    }
    return res;
  }
  // The whole test. Same shape as the other systems' tests: { pass, lines, notes, checks, key, at, motors, feeders }
  function commission(f, sys) {
    sys = normSys(sys);
    const ctx = ctxOf(f), C = checks(f, sys, ctx);
    const res = { pass: false, lines: [], notes: [], checks: C, key: keyOf(sys) + '|' + (ctx ? ctx.key : ''), at: Date.now(), motors: {}, feeders: {} };
    if (!ctx) { res.lines.push({ pass: false, text: 'Build your line first: there is nothing to power yet.' }); return res; }
    const bad = [].concat(...Object.values(C.motors), ...Object.values(C.feeders)).filter(c => !c.ok);
    res.lines.push({ pass: !bad.length, text: bad.length ? `Checks: ${bad.length} to fix before the power goes on (${list(bad.map(c => c.text.split(':')[0]).filter((x, i, a) => a.indexOf(x) === i).slice(0, 3))}${bad.length > 3 ? '...' : ''})` : 'Checks: every branch circuit and feeder is sized to the code' });
    for (const u of ctx.users) {
      const x = sys.fd[u.id], n = feederNeeds(ctx, sys, u), fl = [];
      if (x && x.a) {
        const peak = n.start * PEAK;
        fl.push({ pass: peak < 10 * x.a, text: peak < 10 * x.a ? `F${x.sp || '?'} ${x.a} A closed and held the largest start (${fA(n.start)}).` : `F${x.sp || '?'} ${x.a} A tripped on the starting current (${fA(n.start)}).` });
      }
      if (x && x.awg) fl.push({ pass: true, text: `Feeder ${u.short}: ${u.len} m of ${x.awg} AWG, full load ${fA(n.load)}, ${Math.round(vdrop(u.len, n.load, x.awg) * 1000) / 10}% drop.` });
      res.feeders[u.id] = fl;
    }
    for (const m of ctx.motors) res.motors[m.id] = runMotor(m, sys.br[m.id]);
    const ml = [].concat(...Object.values(res.motors).map(r => r.lines)).filter(l => !l.bump || !res.motors[l.m].bump.dir), fl = [].concat(...Object.values(res.feeders));
    const nameOf = id => { const m = motorOf(ctx, id); return m ? m.label : id; };
    const back = ctx.motors.filter(m => res.motors[m.id].bump.dir < 0).map(m => m.label);
    const mBad = ml.filter(l => !l.pass), fBad = fl.filter(l => !l.pass);
    res.lines.push({ pass: !back.length, text: back.length ? `Bumped every motor: ${list(back)} ${back.length > 1 ? 'run' : 'runs'} backwards` : `Bumped every motor: all ${ctx.motors.length} turn the right way` });
    res.lines.push({ pass: !mBad.length, text: mBad.length ? `Start and run: ${mBad.length} problem${mBad.length > 1 ? 's' : ''} (${list(mBad.map(l => nameOf(l.m)).filter((x, i, a) => a.indexOf(x) === i).slice(0, 3))}${mBad.length > 3 ? '...' : ''})` : `Start and run: every motor started, ran 10 minutes and would trip in time in a jam` });
    res.lines.push({ pass: !fBad.length, text: fBad.length ? `Feeders: ${fBad.length} tripped` : `Feeders: all ${ctx.users.length} closed and held` });
    // (Part 5d) the drives run over EtherNet/IP: who runs them now, and what they do when the connection goes
    for (const m of ctx.motors) { const b = sys.br[m.id]; if (b && b.st === 'vfd' && b.p && !m.pump) res.notes.push(...netNotes(m, b.p)); }
    const tot = ctx.users.reduce((s, u) => s + feederNeeds(ctx, sys, u).load, 0);
    res.notes.push(`Everything at full load draws about ${fA(tot)} from MSB-1 (its main is 1200 A).`);
    res.notes.push(`${ctx.users.length} of ${SPACES} feeder spaces used.`);
    res.pass = res.lines.every(l => l.pass);
    return res;
  }

  // (Part 5d) A drive run over EtherNet/IP: what runs it now, and what C143 and C144 make it do
  function netNotes(m, p) {
    if (!netRun(p)) return [];
    const st = p[46] === 5, sp = p[47] === 15, out = [];
    out.push(`${m.label}: its drive ${st && sp ? 'starts and takes its speed' : st ? 'starts' : 'takes its speed'} over EtherNet/IP (${[st ? 'P046 5' : '', sp ? 'P047 15' : ''].filter(Boolean).join(', ')}): your own program runs it, once your network is in service (Your own program, in the ${m.where.toLowerCase()}'s terminal). The maker's program ${st ? 'starts it on terminal 02, which it ignores now' : 'never sends it a speed'}.`);
    const warn = (k, when) => {
      const a = p[k] || 0;
      if (a === 2) out.push(`${m.label}: C${k} ${a} Zero Data: ${when} the drive goes to 0 Hz but stays running, and moves off again on its own when the controller is back. 0 Fault or 1 Stop stops it.`);
      if (a === 3) out.push(`${m.label}: C${k} ${a} Hold Last: ${when} the drive carries on at its last speed, and nothing from the controller can stop it. 0 Fault or 1 Stop stops it.`);
    };
    warn(143, 'with its network cable out'); warn(144, 'with the controller in Program mode or faulted');
    return out;
  }

  // ---------- Bill of materials ----------
  function bom(f, sys) {
    sys = normSys(sys); const ctx = ctxOf(f), rows = [];
    if (!ctx) return { rows, total: 0 };
    for (const m of ctx.motors) {
      const b = sys.br[m.id]; if (!b) continue;
      const parts = [];
      if (PROT[b.prot]) parts.push([PROT[b.prot].name + (b.prot === 'mpcb' ? (b.r ? ' ' + b.r : '') : b.a ? ' ' + fA(b.a) : ''), PROT[b.prot].price]);
      if (b.st === 'dol') { if (KS[b.k]) parts.push([`Contactor 100-${b.k}, ${COILS[b.coil] || 'coil'}`, KS[b.k].price]); if (b.prot !== 'mpcb' && OLS[b.ol]) parts.push([`Overload relay 193-${b.ol}`, OL_PRICE]); }
      if (vfdOf(b)) parts.push([`PowerFlex 525 drive 25B-${b.vfd}`, VFDS[b.vfd].price]);
      for (const [name, price] of parts) rows.push({ tag: m.label, name, price });
    }
    for (const u of ctx.users) {
      const x = sys.fd[u.id]; if (!x) continue;
      if (x.a) rows.push({ tag: 'F' + (x.sp || '?'), name: `${x.a} A feeder breaker in MSB-1, for ${u.short}`, price: brkPrice(x.a) });
      if (x.awg) rows.push({ tag: 'F' + (x.sp || '?'), name: `${u.len} m of 3 x ${x.awg} AWG + ${egcOf(x.a || 15)} AWG ground, in conduit on the tray`, price: u.len * AWG[x.awg].price * 4 });
    }
    return { rows, total: rows.reduce((s, r) => s + r.price, 0) };
  }

  // ---------- The save (save.factory.power = { draft, installed, at, test }) ----------
  function normSave(out) {
    const s = out && out.power;
    if (!s || typeof s !== 'object') { if (out) delete out.power; return out; }
    const o = {}, ok = v => v && typeof v === 'object' && !Array.isArray(v);
    if (ok(s.draft)) o.draft = normSys(s.draft);
    if (ok(s.installed)) { o.installed = normSys(s.installed); o.at = String(s.at || ''); }
    if (s.test && typeof s.test.key === 'string') o.test = { pass: !!s.test.pass, at: +s.test.at || 0, key: s.test.key };
    if (Object.keys(o).length) out.power = o; else delete out.power;
    return out;
  }
  const slot = f => (f.power = f.power || {});
  const draft = f => (f && f.power && f.power.draft ? normSys(f.power.draft) : empty());
  const hasDraft = f => !!(f && f.power && f.power.draft);
  function setDraft(f, sys) { slot(f).draft = normSys(sys); }
  const installed = f => (f && f.power && f.power.installed ? normSys(f.power.installed) : null);
  const testKey = (f, sys) => { const c = ctxOf(f); return keyOf(sys) + '|' + (c ? c.key : ''); };
  function testOf(f) { const x = f && f.power && f.power.test; return x && x.key === testKey(f, draft(f)) ? x : null; }
  function saveTest(f, r) { slot(f).test = { pass: !!r.pass, at: r.at || Date.now(), key: r.key }; }
  // In service while what needs power is what it was tested with (a new compressor, or a machine moved, needs a new test)
  const inService = f => { const s = installed(f), c = s && ctxOf(f); return s && c && f.power.at === c.key ? { sys: s, ctx: c } : null; };
  function install(f) {
    const x = testOf(f); if (!x || !x.pass) return 'Test it first: only a system that passed its test goes in service.';
    const c = ctxOf(f); slot(f).installed = clone(draft(f)); f.power.at = c ? c.key : ''; return null;
  }
  function uninstall(f) { if (f && f.power) { delete f.power.installed; delete f.power.at; } }
  let rowMemo = { k: null, v: null };
  function row(f) {
    if (!f || !f.layout) return null;
    const k = JSON.stringify([f.power, f.layout, f.pipes, f.installed]);
    if (rowMemo.k === k) return rowMemo.v;
    let v;
    const s = installed(f), live = inService(f);
    if (live) v = ['480 V power', `Yours: ${live.ctx.users.length} feeders from MSB-1, ${live.ctx.motors.length} motors`];
    else if (s) v = ['480 V power', 'Yours is out of service: what it feeds changed, so test it again', 'warm'];
    else v = ['480 V power', hasDraft(f) ? 'Temporary feeds (yours is planned)' : 'Temporary feeds from the contractor', 'warm'];
    rowMemo = { k, v }; return v;
  }
  // MSB-1's feeder list from your system in service: [{ n, name, amps, awg, len, user }]
  function feedersOf(f) {
    const live = inService(f); if (!live) return [];
    const out = [];
    for (const u of live.ctx.users) { const x = live.sys.fd[u.id]; if (x && x.sp) out[x.sp - 1] = { n: x.sp, name: u.name, amps: x.a, awg: x.awg, len: u.len, user: u.id }; }
    return out;
  }
  // Put it on the machines (factory.js machines(), after the builds): each machine's branch circuits from your system.
  // m.mcc[load] = { fla, fuseA, prot, k, coil, ol, dial, drive, leads } for power.js; m.mccFeed = the feeder.
  function attach(M, f) {
    const live = inService(f);
    for (const m of M) {
      m.mcc = null; m.mccFeed = null;
      if (!live || !BT() || !BT().KINDS.includes(m.st)) continue;
      const o = {};
      for (const t of ['M1', 'M2']) {
        const id = m.st + ':' + t, mo = motorOf(live.ctx, id), b = live.sys.br[id]; if (!mo || !b) continue;
        o[t] = { fla: mo.fla, flc: mo.flc, prot: b.prot, fuseA: b.prot === 'mpcb' ? (MPCB[b.r] || [0, 0])[1] : b.a, k: b.st === 'dol' ? b.k : null, coil: b.coil || null,
          ol: b.st === 'dol' && b.prot !== 'mpcb' ? b.ol : null, dial: b.dial != null ? b.dial : mo.fla, drive: b.st === 'vfd' ? b.vfd : null, leads: b.leads, p: b.p || null, range: olRange(b) || null };
      }
      m.mcc = o;
      // a motor on a drive: the PLC's output runs the drive (its terminal 02, 2-wire) instead of pulling in a contactor
      let nv = 0;
      if (Array.isArray(m.loads) && m.loads.some(ld => o[ld.load] && o[ld.load].drive)) {
        m.io = Object.assign({}, m.io);
        m.loads = m.loads.map(ld => {
          if (!o[ld.load] || !o[ld.load].drive) return ld;
          const k = 'VFD' + (++nv), io = m.io[ld.out];
          if (io) m.io[ld.out] = Object.assign({}, io, { desc: io.desc.replace(/ contactor K\d+$/, '') + ` run, 2-wire (to ${k} terminal 02)` });
          return Object.assign({}, ld, { k, ol: null, drive: true, rating: ld.rating.replace(/\s+FLA.*$/, '') + '  VIA DRIVE' });
        });
      }
      const u = userOf(live.ctx, 'mach:' + m.st), x = u && live.sys.fd[u.id];
      if (x) m.mccFeed = { sp: x.sp, a: x.a, awg: x.awg, len: u.len };
      m._pnet = null;
    }
    return M;
  }

  // What the factory draws from MSB-1 right now (for PM-1): your machines' motors as power.js runs them, their control
  // transformers, the product pumps and the sump pumps while they run, the compressors as the air runs them, the dryer.
  // line: the game's LINE ({ air, product, sump }, any of them missing). Only with your 480 V side in service.
  function liveLoad(M, f, line) {
    const live = inService(f); if (!live) return null;
    const L = line || {}, ctx = live.ctx;
    let I = 0;
    for (const m of M || []) {
      if (!m.mcc) continue;
      const br = m.pwr && m.pwr.br; if (br) for (const k in br) { const x = br[k]; I += (x.I[0] + x.I[1] + x.I[2]) / 3; }
      I += T1_A * 0.4;
    }
    for (const m of ctx.motors) {
      if (!m.pump) continue;
      const r = L.product && L.product.read ? L.product.read(m.tag) : null;
      I += T1P_A * 0.4 + (r && r.run ? m.run * m.fla : 0);
    }
    const sp = userOf(ctx, 'pkg:CP-301'), SU = SUMP();
    if (sp && L.sump && L.sump.read && SU && SU.TAGS) for (const t of SU.TAGS.pumps) { const r = L.sump.read(t); if (r && r.run) I += 0.85 * sp.plate.flc; }
    if (L.air && L.air.pl && L.air.pl.cs) for (const c of L.air.pl.cs) I += (c.kw || 0) * 1000 / (Math.sqrt(3) * VLL * 0.85);
    const d = userOf(ctx, 'pkg:D-1'); if (d) I += d.plate.fla * 0.7;
    return { amps: [I * 1.012, I * 0.991, I * 0.997], kw: Math.sqrt(3) * VLL * I * 0.82 / 1000, pf: I > 0.05 ? 0.82 : null };
  }

  const PWR = { VLL, VLN, ISC_MSB, LRA, PEAK, STALL, NEC, PROT, PROT_IDS, FUSE_SIZES, MCB_SIZES, MPCB, KS, COILS, OLS, OL_PRICE, VFDS, VFD_IDS, START_SRC, SPEED_REF, PARAMS, EN_ACT, netRun, netNotes,
    TRAY, pkgPlate, LEADS, BRK, AWG, AWG_IDS, SPACES, LINE, TABLE_M2, motorDef, loadsOf, egcOf, brkPrice, necRow, senseOf, ctxOf, motorOf, userOf, normSys, keyOf, empty, protMax, olMax, olRange, vfdOf, vfdDefault, devA,
    sizeBranch, feederNeeds, suggest, makers, vdrop, iscAt, branchCheck, checks, bump, tripTime, runMotor, commission, bom,
    normSave, draft, hasDraft, setDraft, installed, testKey, testOf, saveTest, inService, install, uninstall, row, feedersOf, attach, liveLoad, money, fA, odd };
  P.PWR = PWR;
  if (typeof module !== 'undefined' && module.exports) module.exports = { PWR };
})(typeof window !== 'undefined' ? window : globalThis);
