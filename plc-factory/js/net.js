/* PLC Factory - step 6, Part 4e: your Ethernet network. DOM-free (the game and the Node tests both load it).
 * Every machine's controller (a CompactLogix 5380, 5069-L320ER, with two Ethernet ports A1 and A2), its HMI, your
 * PowerFlex 525 drives, a valve bank on the filler (VB1) and an ArmorBlock on the palletizer (RIO1) go on EtherNet/IP;
 * the controllers' A1 ports and the central HMI go on the line network through a switch in NC-1 by the control desk.
 * You choose the switches, each controller's port mode (Dual-IP: two networks, nothing passes between them; Linear: one
 * address, the ports pass traffic through), every address and how each device gets it, the real way for that device:
 * the drive's C128 [EN Addr Sel] with C129-C132, or BOOTP; the rotary switches, or DHCP (as shipped) with the BOOTP/DHCP
 * tool on your laptop and its "Disable BOOTP/DHCP"; static or DHCP on a PanelView. Then each module's address in its
 * controller's I/O tree, "Major fault on controller if the connection fails while in Run mode", VB1's outputs on a lost
 * connection (CLEAR or HOLD) and each HMI's shortcut.
 * The test powers it all up (address conflict detection: the first one up keeps an address), opens every connection,
 * pulls every cable one at a time with the line running (the maker's program on a bench shows what the filler does with
 * no valves and the palletizer with frozen eyes) and powers everything off and on again (a weekend shutdown).
 * In service the filler's valves and the palletizer's eyes go over your network: their tags become aliases of VB1's and
 * RIO1's, a pulled cable times their connection out (16#0203), and the controller major faults (Type 03 Code 16) where
 * you set it to. HMIs and the central HMI's tiles lose their controller when their cables come out.
 * Exposes PLCF.NET: the catalog, ctxOf, the plan helpers, checks, commission, bom, the save helpers (save.factory.net),
 * row, attach, and the runtime (tick, inputs, outputs, pull, plug, status, toRun, clearFault).
 */
(function (root) {
  'use strict';
  const P = root.PLCF || (root.PLCF = {});
  const FAC = () => P.FACTORY, BT = () => P.BOTTLE, MK = () => P.MK, PWR = () => P.PWR, POW = () => P.power, VFD = () => P.VFD;
  const money = v => '$' + Math.round(v).toLocaleString('en-US');
  const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
  const clone = o => JSON.parse(JSON.stringify(o));
  const hex = c => (typeof c === 'number' ? '16#' + c.toString(16).padStart(4, '0') : String(c || ''));
  const kg = g => (Math.round(g / 100) / 10).toString();
  // (a tag like UCP-1 keeps its capitals)
  const lc = s => (/^[A-Z][A-Z0-9]/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1)), cap = s => s.charAt(0).toUpperCase() + s.slice(1);

  // ---------- The catalog ----------
  const SWITCHES = {
    none: { name: 'No switch', short: 'No switch', ports: 0, price: 0, what: 'One cable from A2 straight to one device' },
    us5: { name: 'Stratix 2000 1783-US5T', short: 'US5T, 5 ports', ports: 5, price: 310, what: 'Unmanaged, 5 ports, link LEDs' },
    us8: { name: 'Stratix 2000 1783-US8T', short: 'US8T, 8 ports', ports: 8, price: 520, what: 'Unmanaged, 8 ports, link LEDs' },
    us16: { name: 'Stratix 2000 1783-US16T', short: 'US16T, 16 ports', ports: 16, price: 1050, what: 'Unmanaged, 16 ports, link LEDs' },
    bms10: { name: 'Stratix 5700 1783-BMS10CGL', short: 'BMS10CGL, 10 ports, managed', ports: 10, price: 3150, managed: true, what: 'Managed, 10 ports: each port\'s link, speed and errors' },
    // (Part 6e) a line with a machine in between has 9 controllers: with the central HMI and the laptop that is 11 ports
    bms20: { name: 'Stratix 5700 1783-BMS20CGL', short: 'BMS20CGL, 18 ports, managed', ports: 18, price: 4950, managed: true, what: 'Managed, 16 Fast Ethernet and 2 Gigabit combo ports: each port\'s link, speed and errors' }
  };
  const SW_IDS = Object.keys(SWITCHES);
  // boot: about how many seconds after power-on each kind is on the network (who is first to an address)
  const KINDS = {
    ctl: { name: 'Controller', model: 'CompactLogix 5380 5069-L320ER', boot: 30 },
    hmi: { name: 'HMI', model: 'PanelView Plus 7, 7 in', boot: 90 },
    chmi: { name: 'Central HMI', model: 'PanelView Plus 7, 15 in', boot: 95 },
    VFD: { name: 'Drive', model: 'PowerFlex 525, embedded EtherNet/IP', boot: 8 },
    VB1: { name: 'Valve bank', model: '8-station valve bank with an EtherNet/IP node', boot: 4, price: 2150, shipped: '000' },
    RIO1: { name: 'ArmorBlock', model: 'ArmorBlock 1732E-IB16M12DR, 16 inputs on M12', boot: 4, price: 690, shipped: '999' }
  };
  const kindOf = id => (/^VFD\d$/.test(id) ? 'VFD' : id);
  const HOWS = {
    hmi: { static: 'Static, typed in the terminal\'s network settings', dhcp: 'DHCP (as shipped)' },
    VFD: { param: 'C128 [EN Addr Sel] 1 Parameters, the address in C129-C132', bootp: 'C128 [EN Addr Sel] 2 BOOTP (as shipped)' },
    VB1: { sw: 'Rotary switches 001-254: 192.168.1.xxx', dhcp: 'Switches at 000: DHCP (as shipped)', dhcpOff: 'Switches at 000: DHCP from your tool, then Disable BOOTP/DHCP' },
    RIO1: { sw: 'Rotary switches 001-254: 192.168.1.xxx', dhcp: 'Switches at 999: DHCP (as shipped)', dhcpOff: 'Switches at 999: DHCP from your tool, then Disable BOOTP/DHCP' }
  };
  HOWS.chmi = HOWS.hmi;
  const viaTool = d => !!d && ['dhcp', 'bootp', 'dhcpOff'].includes(d.how);
  const SHORT = { static: 'static', dhcp: 'DHCP from your tool', param: 'its parameters', bootp: 'BOOTP from your tool', sw: 'its switches', dhcpOff: 'from your tool, DHCP then disabled' };
  // The filler's solenoid valves move onto VB1's stations, in the order of their old output points
  function vbPoints(n) {
    const pts = n > 1 ? [['O:0/1', 'FILL1'], ['O:0/2', 'IN_GATE'], ['O:0/3', 'OUT_GATE']].concat(Array.from({ length: n - 1 }, (_, i) => ['O:0/' + (8 + i), 'FILL' + (i + 2)])) : [['O:0/1', 'FILL']];
    return pts.map(([a, tag], i) => ({ a, tag, st: i + 1, k: +a.split('/')[1], alias: 'VB1:O.Data[0].' + i }));
  }
  // The pallet station's eyes plug into RIO1 (pin 4 of sockets 0 to 2: inputs 0, 2 and 4)
  const RIO_POINTS = [{ a: 'I:0/2', tag: 'PE_PICK', sock: 0, k: 2, alias: 'RIO1:I.Data.0' }, { a: 'I:0/4', tag: 'PAL_PRESENT', sock: 1, k: 4, alias: 'RIO1:I.Data.2' },
    { a: 'I:0/5', tag: 'JAM_OK', sock: 2, k: 5, alias: 'RIO1:I.Data.4' }];
  const SLACK = 6;                 // metres a line cable adds to the floor distance: up to the tray, along it, down to the panel, a loop each end
  const TIMEOUT = 0.1, RETRY = 3;  // a connection times out after 100 ms (the shortest a 5380 allows); a plugged-back one runs again in about 3 s
  const PRICE = { nc1: 640, patch: 22, m12: 48, cat6: 2.4, ends: 36, cord: 32, rioPower: 55 };
  const NC1 = () => { const H = FAC().HALL; return { x: H.x0 + 0.15, z: H.desk.z + 2.6 }; }; // on the west wall, by the control desk
  const MAKER_NET = '192.168.1.', LINE_NET = '10.10.20.';

  // ---------- Addresses ----------
  const IP_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
  function normIp(v) {
    const s = String(v == null ? '' : v).replace(/[^0-9.]/g, '').slice(0, 15), m = IP_RE.exec(s);
    return m && m.slice(1).every(x => +x <= 255) ? m.slice(1).map(Number).join('.') : s;
  }
  // what is wrong with an address for a device (null when it is a good one)
  function ipWhy(s) {
    if (!s) return 'no address yet';
    const m = IP_RE.exec(s); if (!m) return `${s} is not an address (four numbers from 0 to 255 with dots between)`;
    const a = m.slice(1).map(Number);
    if (a.some(x => x > 255)) return `${s}: each number goes up to 255`;
    if (a[0] === 0 || a[0] === 127 || a[0] >= 224) return `${s} can't be a device's address`;
    if (a[3] === 0) return `${s} ends in 0: that is the network's own number, not a device's`;
    if (a[3] === 255) return `${s} ends in 255: that is the network's broadcast address`;
    return null;
  }
  const ipOk = s => !ipWhy(s);
  const net24 = s => String(s).split('.').slice(0, 3).join('.');
  const sameNet = (a, b) => ipOk(a) && ipOk(b) && net24(a) === net24(b);
  const normSw = v => { const s = String(v == null ? '' : v).replace(/\D/g, '').slice(0, 3); return s ? s.padStart(3, '0') : ''; };
  const swOk = s => /^\d{3}$/.test(s || '') && +s >= 1 && +s <= 254;
  const swIp = s => MAKER_NET + Number(s);
  // the address a device is set up to have (by its switches, its own settings or what your tool gives it), or null
  function plannedIp(d) {
    if (!d || !d.how) return null;
    if (d.how === 'sw') return swOk(d.sw) ? swIp(d.sw) : null;
    return d.ip || null;
  }

  // ---------- What is on the network: your machines, their drives, VB1 and RIO1 ----------
  function fillerN(f) { const M = MK(), b = f && f.installed && f.installed.filler, H = M && b ? M.headOf(b) : null; return H && H.n ? H.n : 1; }
  // (Part 6d) VB1's valves: the filler's (one, or an inline head's), or the filler-capper monoblock's fill valve
  const vbOf = (f, t) => (t === 'fillcap' ? vbPoints(1) : vbPoints(fillerN(f)));
  function ctxOf(f) {
    const F = FAC(), B = BT(); if (!F || !B || !f || !f.layout) return null;
    const v = F.validate(f, f.layout); if (!v.ok || !v.plan) return null;
    const pw = PWR() && PWR().inService ? PWR().inService(f) : null, nc = NC1(), mach = [];
    v.cat.forEach((c, i) => {
      const q = f.layout.m[i]; if (!q) return;
      const [x, z] = F.toW(q, 4.35, 1.5), t = c.type, drives = [];
      // your 480 V side's drives, numbered the way it numbers them (pwr.js attach)
      if (pw) for (const ld of ['M1', 'M2']) { const b = pw.sys.br[t + ':' + ld]; if (b && b.st === 'vfd') drives.push({ id: 'VFD' + (drives.length + 1), load: ld, vfd: b.vfd }); }
      mach.push({ t, i, name: c.name, x, z, len: Math.ceil(Math.abs(x - nc.x) + Math.abs(z - nc.z) + SLACK), drives,
        vb: BT().fills(t) ? vbOf(f, t) : null, rio: t === 'palletizer' ? RIO_POINTS : null });
    });
    // (step 6 Part 6c) UCP-1, the utilities panel, once it is in service (Part 4f): one more controller on the line
    // network, so the central HMI can show it; its door HMI is on its A2, as a machine's is
    const U = P.UTIL, PN = P.PANEL;
    if (U && PN && PN.inService(f, U.TYPE) && U.plan(f)) {
      const x = U.SPOT.cx, z = U.SPOT.z1;
      mach.push({ t: U.TYPE, i: mach.length, name: U.SHORT, x, z, len: Math.ceil(Math.abs(x - nc.x) + Math.abs(z - nc.z) + SLACK), drives: [], vb: null, rio: null, util: true });
    }
    const key = mach.map(m => m.t + '@' + m.len + (m.drives.length ? ':' + m.drives.map(d => d.id + '=' + d.load).join(',') : '') + (m.vb ? ':vb' + m.vb.length : '') + (m.rio ? ':rio' : '')).join(';');
    return { f, v, mach, nc, key };
  }
  const machOf = (ctx, t) => (ctx ? ctx.mach.find(m => m.t === t) : null) || null;
  // the devices on a machine's own network besides its controller: its HMI, your drives, VB1 or RIO1
  const devsOf = cm => ['hmi'].concat(cm.drives.map(d => d.id), cm.vb ? ['VB1'] : [], cm.rio ? ['RIO1'] : []);
  function label(cm, id) {
    if (id === 'hmi') return 'HMI';
    const dv = cm && cm.drives ? cm.drives.find(d => d.id === id) : null;
    return dv ? `${id} (${dv.load} drive)` : id;
  }

  // ---------- The saved plan ----------
  //   { v: 1, line: { sw, hmi: { how, ip, to: { [type]: ip } } },
  //     m: { [type]: { mode: 'dual' | 'linear', a1, a2, sw, hmi: { how, ip, to }, dev: { VFD1: { how, ip, tree }, VB1: { how, ip, tree, sw, mf, fs }, RIO1: { how, ip, tree, sw, mf } } } } }
  const pick = (v, ok, d) => (ok.includes(v) ? v : d === undefined ? null : d);
  const TYPES = () => (BT() ? BT().KINDS.concat(P.UTIL ? [P.UTIL.TYPE] : []) : []); // (6c) UCP-1 has its own entry
  function normHmi(h, line) {
    h = h && typeof h === 'object' ? h : {};
    const o = { how: pick(h.how, ['static', 'dhcp']), ip: normIp(h.ip) };
    if (line) { o.to = {}; if (h.to && typeof h.to === 'object') for (const t of TYPES()) if (h.to[t]) o.to[t] = normIp(h.to[t]); }
    else o.to = normIp(h.to);
    return o;
  }
  function normDev(id, d) {
    d = d && typeof d === 'object' ? d : {}; const k = kindOf(id);
    const o = { how: pick(d.how, Object.keys(HOWS[k])), ip: normIp(d.ip), tree: normIp(d.tree) };
    if (k !== 'VFD') { o.sw = normSw(d.sw); o.mf = !!d.mf; }
    if (k === 'VB1') o.fs = pick(d.fs, ['clear', 'hold'], 'clear');
    return o;
  }
  const devEmpty = o => !o.how && !o.ip && !o.tree && !o.sw && !o.mf && (!o.fs || o.fs === 'clear');
  const DEV_RE = /^(VFD[12]|VB1|RIO1)$/;
  function normMach(x) {
    x = x && typeof x === 'object' ? x : {};
    const o = { mode: pick(x.mode, ['dual', 'linear']), a1: normIp(x.a1), a2: normIp(x.a2), sw: pick(x.sw, SW_IDS), hmi: normHmi(x.hmi), dev: {} };
    if (x.dev && typeof x.dev === 'object') for (const id of Object.keys(x.dev).sort()) if (DEV_RE.test(id)) { const d = normDev(id, x.dev[id]); if (!devEmpty(d)) o.dev[id] = d; }
    return o;
  }
  const machEmpty = o => !o.mode && !o.a1 && !o.a2 && !o.sw && !o.hmi.how && !o.hmi.ip && !o.hmi.to && !Object.keys(o.dev).length;
  function normSys(s) {
    s = s && typeof s === 'object' ? s : {};
    const L = s.line && typeof s.line === 'object' ? s.line : {}, o = { v: 1, line: { sw: pick(L.sw, SW_IDS), hmi: normHmi(L.hmi, true) }, m: {} };
    if (s.m && typeof s.m === 'object') for (const t of TYPES()) if (s.m[t]) { const x = normMach(s.m[t]); if (!machEmpty(x)) o.m[t] = x; }
    return o;
  }
  const keyOf = s => JSON.stringify(normSys(s));
  const empty = () => normSys({});
  // the plan with an entry for every machine and device there is now (for the planner and the test)
  function full(sys, ctx) {
    const s = normSys(sys); if (!ctx) return s;
    for (const cm of ctx.mach) {
      const x = s.m[cm.t] || (s.m[cm.t] = normMach({}));
      for (const id of devsOf(cm)) if (id !== 'hmi' && !x.dev[id]) x.dev[id] = normDev(id, {});
    }
    return s;
  }

  // The machine makers' networks, as each machine ships: Dual-IP, its own 192.168.1.x on A2 through an 8-port switch, the
  // HMI at .10, drives at .21 and .22 on their parameters, VB1 and RIO1 on their switches (.31, .41) with the major fault set
  function makerMach(cm) {
    const o = { mode: 'dual', a1: '', a2: MAKER_NET + 1, sw: 'us8', hmi: { how: 'static', ip: MAKER_NET + 10, to: MAKER_NET + 1 }, dev: {} };
    cm.drives.forEach((d, i) => { o.dev[d.id] = { how: 'param', ip: MAKER_NET + (21 + i), tree: MAKER_NET + (21 + i) }; });
    if (cm.vb) o.dev.VB1 = { how: 'sw', sw: '031', ip: '', tree: MAKER_NET + 31, mf: true, fs: 'clear' };
    if (cm.rio) o.dev.RIO1 = { how: 'sw', sw: '041', ip: '', tree: MAKER_NET + 41, mf: true };
    return normMach(o);
  }
  // "Start from the makers' setup": each machine's own network as its maker ships it (the line network stays as you have it)
  function makers(f, sys) {
    const ctx = ctxOf(f), s = normSys(sys); if (!ctx) return s;
    for (const cm of ctx.mach) { const old = s.m[cm.t], m = makerMach(cm); if (old && old.a1) m.a1 = old.a1; s.m[cm.t] = m; }
    return normSys(s);
  }
  // Apprentice, "Set it up for me": the makers' machine networks and a line network on 10.10.20.x through a managed switch
  function suggest(f) {
    const ctx = ctxOf(f), s = empty(); if (!ctx) return s;
    s.line = { sw: ctx.mach.length + 2 <= SWITCHES.bms10.ports ? 'bms10' : 'bms20', hmi: { how: 'static', ip: LINE_NET + 10, to: {} } };
    ctx.mach.forEach((cm, i) => { const m = makerMach(cm); m.a1 = LINE_NET + (cm.util ? 30 : 11 + i); s.m[cm.t] = m; s.line.hmi.to[cm.t] = m.a1; });
    return normSys(s);
  }

  // ---------- The network as cabled ----------
  // Segments: the line switch in NC-1 ('L') and each machine's switch (or, with no switch, the one cable from A2 to its
  // HMI). Ports: each device's Ethernet port with the address it is set to; a cable plugs a port into a segment (when the
  // switch has a free port). A Dual-IP controller has two ports on two networks; a Linear one has one address on both
  // ports and passes traffic between them, so its machine's devices join the line network.
  function graph(ctx, sys) {
    sys = full(sys, ctx);
    const segs = {}, ports = [], cables = [], ctl = {}, L = sys.line;
    const seg = (id, sw, name, direct) => (segs[id] = { id, sw, name, direct: !!direct, cap: direct ? 2 : sw && SWITCHES[sw] ? SWITCHES[sw].ports : 0, used: 0 });
    const port = o => { const p = Object.assign({ links: [] }, o); ports.push(p); return p; };
    const plug = (id, p, s, what) => {
      const c = { id, port: p.id, seg: s ? s.id : null, what, plugged: false };
      if (s && s.used < s.cap) { s.used++; c.plugged = true; p.links.push({ seg: s.id, cable: id }); }
      cables.push(c); return c;
    };
    const ls = L.sw && L.sw !== 'none' ? seg('L', L.sw, 'the line switch') : null;
    for (const cm of ctx.mach) {
      const x = sys.m[cm.t], lin = x.mode === 'linear';
      const a1 = port({ id: cm.t + ':A1', kind: 'ctl', t: cm.t, side: lin ? 'both' : 'line', ip: x.a1, how: 'static', boot: KINDS.ctl.boot, n: cm.i, name: `${cm.name} controller ${lin ? '(A1/A2)' : 'A1'}` });
      ctl[cm.t] = { a1, a2: null, lin };
      plug(cm.t + ':a1', a1, ls, `${cm.name}: A1 to the line switch`).t = cm.t;
    }
    const ch = port({ id: 'chmi', kind: 'chmi', t: null, ip: L.hmi.ip, how: L.hmi.how, d: L.hmi, boot: KINDS.chmi.boot, n: 99, name: 'Central HMI' });
    plug('chmi', ch, ls, 'The central HMI to the line switch');
    for (const cm of ctx.mach) {
      const x = sys.m[cm.t], C = ctl[cm.t], direct = !x.sw || x.sw === 'none';
      const ms = seg(cm.t, direct ? null : x.sw, direct ? `the cable from ${cm.name}'s A2` : `${cm.name}'s switch`, direct);
      const c2 = C.lin ? C.a1 : (C.a2 = port({ id: cm.t + ':A2', kind: 'ctl', t: cm.t, side: 'machine', ip: x.a2, how: 'static', boot: KINDS.ctl.boot, n: cm.i, name: `${cm.name} controller A2` }));
      plug(cm.t + ':a2', c2, ms, direct ? `${cm.name}: A2 straight to its HMI` : `${cm.name}: A2 to its switch`).t = cm.t;
      for (const id of devsOf(cm)) {
        const k = id === 'hmi' ? 'hmi' : kindOf(id), d = id === 'hmi' ? x.hmi : x.dev[id];
        const p = port({ id: cm.t + ':' + id, kind: k, dev: id, t: cm.t, ip: d.ip, how: d.how, d, boot: KINDS[k].boot, n: cm.i, name: `${cm.name} ${label(cm, id)}` });
        if (!direct) plug(cm.t + ':' + id, p, ms, `${cm.name}: ${label(cm, id)} to its switch`).t = cm.t;
        else if (id === 'hmi' && ms.used < ms.cap) { ms.used++; p.links.push({ seg: ms.id, cable: cm.t + ':a2' }); } // the same cable as A2's
        else cables.push({ id: cm.t + ':' + id, port: p.id, seg: null, what: `${cm.name}: ${label(cm, id)}`, plugged: false, why: 'no switch' });
      }
    }
    return { ctx, sys, segs, ports, cables, ctl, port: id => ports.find(p => p.id === id) || null };
  }
  // Which ports can hear each other (cut: { cable id: true } for cables pulled out)
  function domains(G, cut) {
    const par = {};
    const find = x => { if (par[x] === undefined) par[x] = x; while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
    for (const p of G.ports) for (const l of p.links) if (!cut || !cut[l.cable]) { const a = find('p:' + p.id), b = find('s:' + l.seg); if (a !== b) par[a] = b; }
    return { of: id => find('p:' + id), seg: id => find('s:' + id) };
  }
  // Your laptop with the BOOTP/DHCP tool: it hears a network where a switch has a free port to plug it into
  function toolNets(G, D) { const out = new Set(); for (const s of Object.values(G.segs)) if (!s.direct && s.cap > s.used) out.add(D.seg(s.id)); return out; }

  // Power up: each port takes its address by its own settings, or from your tool when it hears it asking. Address
  // conflict detection: the first one up keeps an address; one that finds it taken stays off the network.
  //   o.tool: your laptop is there with the tool running (the first power-up); o.kept: what each had before (a device
  //   whose BOOTP/DHCP you disabled keeps it)
  function powerUp(G, o) {
    o = o || {}; const D = domains(G), tools = o.tool ? toolNets(G, D) : new Set(), got = {}, why = {}, from = {}, held = {};
    const order = G.ports.slice().sort((a, b) => a.boot - b.boot || a.n - b.n);
    for (const p of order) {
      let ip = null, src = null;
      if (!p.how) { why[p.id] = { c: 'how' }; continue; }
      if (p.how === 'static' || p.how === 'param') {
        if (!ipOk(p.ip)) { why[p.id] = { c: 'bad', text: ipWhy(p.ip) }; continue; }
        if (p.kind === 'ctl' && p.side === 'machine' && sameNet(G.ctl[p.t].a1.ip, p.ip)) { why[p.id] = { c: 'overlap' }; continue; }
        ip = p.ip; src = p.how;
      } else if (p.how === 'sw') {
        if (!swOk(p.d.sw)) { why[p.id] = { c: 'sw' }; continue; }
        ip = swIp(p.d.sw); src = 'sw';
      } else if (p.how === 'dhcpOff' && o.kept && o.kept[p.id]) { ip = o.kept[p.id]; src = 'kept'; }
      else {
        // BOOTP / DHCP: it asks at every power-up, and only your tool answers (with the address you typed for its MAC)
        if (!tools.has(D.of(p.id))) { why[p.id] = { c: o.tool ? 'reach' : 'gone' }; continue; }
        if (!ipOk(p.ip)) { why[p.id] = { c: 'bad', text: ipWhy(p.ip) }; continue; }
        ip = p.ip; src = 'tool';
      }
      const k = D.of(p.id) + '|' + ip;
      if (held[k]) { why[p.id] = { c: 'dup', ip, first: held[k] }; continue; }
      held[k] = p.id; got[p.id] = ip; from[p.id] = src;
    }
    return { got, why, from };
  }
  // One connection from a port to an address, expecting a certain port there: { ok, code, why, other }
  function open(G, A, D, p, target, want) {
    const fip = A.got[p.id];
    if (!fip) return { ok: false, code: 'noaddr' };
    if (!ipOk(target)) return { ok: false, code: 'notarget' };
    if (!sameNet(fip, target)) return { ok: false, code: 0x0204, why: 'subnet' };
    const d = D.of(p.id), h = G.ports.find(q => q !== p && A.got[q.id] === target && D.of(q.id) === d) || null;
    if (!h) return { ok: false, code: 0x0204, why: 'nobody' };
    if (h !== want) return h.kind === want.kind ? { ok: false, code: 'wrong', other: h } : { ok: false, code: 0x0114, other: h };
    return { ok: true };
  }
  // Every connection: each controller's I/O tree (VB1, RIO1, drives), each machine HMI, the central HMI's tiles
  function connect(G, A, cut) {
    const D = domains(G, cut), out = {};
    for (const cm of G.ctx.mach) {
      const t = cm.t, x = G.sys.m[t], C = G.ctl[t], mp = C.lin ? C.a1 : C.a2, r = out[t] = { mods: {}, hmi: null, tile: null };
      for (const id of devsOf(cm)) {
        const want = G.port(t + ':' + id);
        if (id === 'hmi') r.hmi = open(G, A, D, want, x.hmi.to, mp);
        else r.mods[id] = Object.assign(open(G, A, D, mp, x.dev[id].tree, want), { from: mp });
      }
      r.tile = open(G, A, D, G.port('chmi'), G.sys.line.hmi.to[t], C.a1);
    }
    return out;
  }

  // ---------- Checks ----------
  function checks(f, sys, ctx) {
    ctx = ctx || ctxOf(f); sys = full(sys, ctx);
    const line = [], mach = {}, all = [];
    const add = (arr, ok, text, part) => { const c = { ok: !!ok, text, part: part || null }; arr.push(c); all.push(c); return c; };
    if (!ctx) { add(line, false, 'Build your line first: there is nothing to network yet'); return { ok: false, line, mach, all, ctx }; }
    const L = sys.line, n = ctx.mach.length, H = L.hmi;
    // the line switch: a port for each controller's A1, the central HMI and your laptop
    if (!L.sw) add(line, false, 'Line network: choose the switch for NC-1', 'lsw');
    else if (L.sw === 'none') add(line, false, `Line network: ${n} controllers and the central HMI need a switch to plug into`, 'lsw');
    else { const sw = SWITCHES[L.sw], need = n + 2; add(line, sw.ports >= need, sw.ports >= need ? `Line switch ${sw.name}: ${need} of its ${sw.ports} ports (${n} controllers, the central HMI, your laptop)` : `Line switch: the ${sw.name} has ${sw.ports} ports, and ${n} controllers, the central HMI and a free one for your laptop need ${need}`, 'lsw'); }
    // the line network's numbers: the central HMI's, or the first controller's
    const ref = ipOk(H.ip) ? net24(H.ip) : (ctx.mach.map(cm => sys.m[cm.t].a1).find(ipOk) || '').split('.').slice(0, 3).join('.') || null;
    if (!H.how) add(line, false, 'Central HMI: choose how it gets its address', 'chmi');
    else { const w = ipWhy(H.ip); add(line, !w, w ? `Central HMI: ${w}` : `Central HMI: ${H.ip} (${SHORT[H.how]})`, 'chmi'); }
    // the addresses on each network (Linear machines' devices are on the line network), for duplicates
    const nets = { L: [] }, own = {};
    if (ipOk(H.ip)) nets.L.push([H.ip, 'the central HMI']);
    for (const cm of ctx.mach) {
      const x = sys.m[cm.t], out = mach[cm.t] = [], who = cm.name, lin = x.mode === 'linear', mip = lin ? x.a1 : x.a2;
      own[cm.t] = out;
      if (!x.mode) add(out, false, `${who}: choose the controller's port mode (Dual-IP or Linear)`, 'mode');
      const w1 = ipWhy(x.a1);
      if (w1) add(out, false, `${who}: A1 (line network): ${w1}`, 'a1');
      else if (ref && net24(x.a1) !== ref) add(out, false, `${who}: A1 ${x.a1} is not on the line network (${ref}.x)`, 'a1');
      else add(out, true, `${who}: A1 ${x.a1} on the line network${lin ? ', and on its machine network (Linear: one address for both ports)' : ''}`, 'a1');
      if (ipOk(x.a1)) nets.L.push([x.a1, `${who}'s controller`]);
      const dk = lin ? 'L' : cm.t;
      if (!lin) {
        nets[dk] = [];
        const w2 = ipWhy(x.a2);
        if (w2) add(out, false, `${who}: A2 (machine network): ${w2}`, 'a2');
        else if (sameNet(x.a1, x.a2)) add(out, false, `${who}: A1 ${x.a1} and A2 ${x.a2} are on the same network. In Dual-IP mode each port needs its own: Studio 5000 won't take it`, 'a2');
        else add(out, true, `${who}: A2 ${x.a2}, its machine network (${net24(x.a2)}.x)`, 'a2');
        if (ipOk(x.a2)) nets[dk].push([x.a2, `${who}'s controller A2`]);
      }
      // the machine's switch: A2, each device and (Dual-IP, with something asking BOOTP/DHCP) a free port for your laptop
      const devs = devsOf(cm), dOf = id => (id === 'hmi' ? x.hmi : x.dev[id]), tool = !lin && devs.some(id => viaTool(dOf(id)));
      if (!x.sw) add(out, false, `${who}: choose its network switch (or none)`, 'sw');
      else if (x.sw === 'none') add(out, devs.length === 1 && !tool, devs.length > 1 ? `${who}: no switch, but one A2 port for ${devs.length} devices (${list(devs.map(id => label(cm, id)))})` : tool ? `${who}: no switch, and the HMI asks for its address by DHCP: there's nowhere on its network to plug your laptop in` : `${who}: no switch, A2 straight to the HMI`, 'sw');
      else {
        const sw = SWITCHES[x.sw], need = devs.length + 1 + (tool ? 1 : 0);
        add(out, sw.ports >= need, sw.ports >= need ? `${who}: ${sw.name}, ${need} of its ${sw.ports} ports${tool ? ' (one free for your laptop and its BOOTP/DHCP tool)' : ''}` : `${who}: the ${sw.name} has ${sw.ports} ports; A2 and ${devs.length} device${devs.length > 1 ? 's' : ''}${tool ? ' and a free one for your laptop (something asks for its address by BOOTP/DHCP)' : ''} need ${need}`, 'sw');
      }
      for (const id of devs) {
        const d = dOf(id), k = id === 'hmi' ? 'hmi' : kindOf(id), nm = `${who} ${label(cm, id)}`;
        if (!d.how) { add(out, false, `${nm}: choose how it gets its address`, id); continue; }
        if (d.how === 'sw' && !swOk(d.sw)) { add(out, false, `${nm}: set its rotary switches to 001-254 (or to ${KINDS[k].shipped} for DHCP)`, id); continue; }
        const ip = plannedIp(d), w = ipWhy(ip);
        if (w) add(out, false, `${nm}: ${w}`, id);
        else if (!sameNet(ip, mip)) add(out, false, `${nm}: ${ip} is not on ${lin ? 'the line network' : 'its machine network'} (${ipOk(mip) ? net24(mip) + '.x' : 'set the controller\'s address first'})${d.how === 'sw' ? `. Its switches only give 192.168.1.xxx: set them to ${KINDS[k].shipped}, give it its address with the BOOTP/DHCP tool and disable DHCP` : ''}`, id);
        else add(out, true, `${nm}: ${ip} (${d.how === 'sw' ? 'switches at ' + d.sw : SHORT[d.how]})`, id);
        if (!w) nets[dk].push([ip, nm]);
        if (id === 'hmi') {
          if (!d.to) add(out, false, `${nm}: set its shortcut to its controller (${ipOk(mip) ? mip : 'the controller\'s address'})`, 'hmi:to');
          else add(out, d.to === mip, d.to === mip ? `${nm} talks to ${mip}, its controller` : `${nm} talks to ${d.to}, but its controller is at ${mip || '?'}`, 'hmi:to');
        } else if (!d.tree) add(out, false, `${who} I/O tree: type ${id}'s address in its module properties`, id + ':tree');
        else add(out, !w && d.tree === ip, !w && d.tree === ip ? `${who} I/O tree: ${id} at ${ip}` : `${who} I/O tree looks for ${id} at ${d.tree}${w ? '' : `, but it is at ${ip}`}`, id + ':tree');
      }
    }
    // two devices on one network with the same address
    for (const k in nets) {
      const by = {}; for (const [ip, who] of nets[k]) (by[ip] = by[ip] || []).push(who);
      for (const ip in by) if (by[ip].length > 1) add(k === 'L' ? line : own[k], false, `${ip} is set on ${by[ip].length} devices on ${k === 'L' ? 'the line network' : 'one network'}: ${list(by[ip])}. Only the first one up gets it`, 'dup');
    }
    // the central HMI's shortcuts: one to each controller's line address
    for (const cm of ctx.mach) {
      const to = H.to[cm.t], a1 = sys.m[cm.t].a1, other = ctx.mach.find(o => o !== cm && sys.m[o.t].a1 === to);
      add(line, !!to && to === a1, !to ? `Central HMI: set the ${lc(cm.name)} shortcut to its controller's A1 address` : to === a1 ? `Central HMI: ${lc(cm.name)} at ${to}` : other ? `Central HMI: the ${lc(cm.name)} shortcut points at ${to}, the ${lc(other.name)}'s controller` : `Central HMI: the ${lc(cm.name)} shortcut points at ${to}, but its controller's A1 is ${a1 || 'not set'}`, 'to:' + cm.t);
    }
    return { ok: all.every(c => c.ok), line, mach, all, ctx };
  }

  // ---------- The test ----------
  const who = p => p ? p.name : '?';
  function addrText(A, p) {
    const ip = A.got[p.id], s = A.from[p.id];
    return `${who(p)}: ${ip} (${s === 'sw' ? 'its switches at ' + p.d.sw : s === 'tool' ? 'from your BOOTP/DHCP tool' : s === 'kept' ? 'kept: DHCP disabled' : s === 'param' ? 'C128 Parameters' : 'static'})`;
  }
  function noAddrText(G, A, p) {
    const y = A.why[p.id] || {}, first = y.first ? G.port(y.first) : null;
    switch (y.c) {
      case 'how': return `${who(p)}: no address method chosen`;
      case 'bad': return `${who(p)}: ${y.text}`;
      case 'sw': return `${who(p)}: its switches at ${p.d.sw || '?'} give no address`;
      case 'overlap': return `${who(p)}: A1 and A2 on the same network. Studio 5000 won't download it`;
      case 'dup': return `${who(p)}: ${y.ip} was already taken by ${who(first)} (up first). It stays off the network${p.kind === 'RIO1' || p.kind === 'VB1' ? ', NS LED steady red' : p.kind === 'ctl' ? ', "Duplicate IP" on its display' : p.kind === 'VFD' ? ', a duplicate address fault on its keypad' : ', "IP address conflict" on its screen'}`;
      case 'reach': return `${who(p)} asked for its address (${p.how === 'bootp' ? 'BOOTP' : 'DHCP'}) and nothing answered: your laptop can't reach its network (no free switch port on it)`;
      case 'gone': return `${who(p)} asked for its address (${p.how === 'bootp' ? 'BOOTP' : 'DHCP'}) and nothing answered: your laptop went home with the BOOTP/DHCP tool. ${p.how === 'bootp' ? 'With C128 at 1 (Parameters) and the address in C129-C132 it keeps it' : p.kind === 'hmi' || p.kind === 'chmi' ? 'A static address in its network settings keeps it' : 'Click "Disable BOOTP/DHCP" in the tool once it has its address, and it keeps it'}`;
      default: return `${who(p)}: no address`;
    }
  }
  function connText(G, r, what, target) {
    if (r.ok) return null;
    if (r.code === 'noaddr') return `${what}: its own port has no address`;
    if (r.code === 'notarget') return `${what}: no address to look for`;
    if (r.code === 'wrong') return `${what}: connected to ${target}, but that is ${who(r.other)}`;
    if (r.code === 0x0114) return `${what}: (16#0114) Electronic keying mismatch: ${target} is ${who(r.other)}, a ${KINDS[r.other.kind].model}`;
    return `${what}: (16#0204) Connection request timed out: ${r.why === 'subnet' ? `${target} is not on its port's network, and there is no router` : `nothing answered at ${target}`}`;
  }
  // (Part 6b) A consumed tag's connection, from the consumer's controller on the line network (its A1) to the address in
  // its I/O tree, expecting the producer's controller there: { ok, code, why, other, text }. o.cut: cables out
  // ({ 'capper:a1': true }); o.dead: the producer has no power (locked out), so nothing of it answers.
  function consumeOpen(f, ut, dt, tree, o) {
    const live = inService(f); if (!live) return { ok: false, code: 'nonet', text: 'your network is not in service' };
    const G = graph(live.ctx, live.sys), U = G.ctl[ut], Dc = G.ctl[dt];
    if (!U || !Dc) return { ok: false, code: 'nonet', text: 'a controller is not on your network' };
    const A = powerUp(G, {});
    if (o && o.dead) { A.got = Object.assign({}, A.got); for (const p of G.ports) if (p.t === dt && p.kind === 'ctl') delete A.got[p.id]; }
    const r = open(G, A, domains(G, o && o.cut), U.a1, tree, Dc.a1);
    return Object.assign(r, { text: r.ok ? null : r.code === 'wrong' ? `connected to ${tree}, but that is ${who(r.other)}, and it produces no ${(o && o.tag) || 'such tag'}` : connText(G, r, 'The connection', tree).replace(/^The connection: /, '') });
  }
  // The maker's program on a bench with a cable pulled while it runs: VB1's valves go to CLEAR or HOLD, or RIO1's eyes
  // freeze; with the major fault set the controller stops at the timeout. What happened after the pull.
  // (Part 5c) with your own program in service on the machine, the bench runs yours: a program that reads the module with
  // a GSV gets 16#4000 / 0 until the connection times out, then 16#1000 / 16#0203
  function pullBench(f, t, d) {
    const M = MK(); if (!M || !M.benchRun) return null;
    const b = (f.installed && f.installed[t]) || M.makerBuild(t); if (!b) return null;
    const vb = BT().fills(t) ? vbOf(f, t) : null, size = f.size === '500' ? 500 : 1000, mid = vb ? 'VB1' : 'RIO1';
    const PR = P.PROGS, prog = PR && PR.inService && PR.inService(f, t) ? f.progs[t].prog : null;
    const io = M.ioFor(b), redK = Object.keys(io).filter(a => io[a].tag === 'LT_RED').map(a => +a.split('/')[1])[0];
    // (Part 5d) your program in service runs the drives your 480 V side puts on EtherNet/IP: they run on the bench too
    // (their own connections stay up). The maker's program never ran them, so with it the bench stays as in 4e.
    const bd = prog && PR.netDrives && PR.benchDrives ? PR.benchDrives(PR.netDrives(f, t), null) : null;
    const tap = { t0: null, lost: false, held: null, frozen: null, base: null, pk: false, prog: !!prog, last: null,
      net(plc) { if (!plc.modules) plc.modules = id => (id !== mid ? null : tap.lost ? { entry: 0x1000, code: 0x0203 } : { entry: 0x4000, code: 0 }); },
      mark(s, tt) { this.t0 = tt; this.base = { out: s.outItems.filter(x => x.kind === 'bottle').length, spilled: s.spilled || 0, dropped: s.line.stats.dropped || 0, placed: s.line.stats.onPallet || 0, pallets: s.line.stats.pallets || 0, picks: 0 }; },
      // the palletizer: RIO1's cable comes out while a case waits at the pick point; its eyes freeze as they were
      inputs(raw, tt, plc, s) {
        this.net(plc);
        if (vb) return raw;
        if (this.t0 === null) { if (!(tt >= 40 && raw[2])) return raw; this.mark(s, tt); this.frozen = RIO_POINTS.map(p => raw[p.k]); }
        if (!this.lost && tt >= this.t0 + TIMEOUT) { this.lost = true; if (d.mf) plc.mode = 'FAULT'; }
        const r = raw.slice(); RIO_POINTS.forEach((p, i) => { r[p.k] = this.frozen[i]; }); return r;
      },
      // the filler: VB1's cable comes out while a fill valve is open (and then the drives, between the PLC and the station)
      outputs(O, tt, plc, s) { const o = this.out(O, tt, plc, s); this.last = bd ? bd.out(o, plc, s) : o; return this.last; },
      out(O, tt, plc, s) {
        if (!vb) {
          if (this.t0 === null) return O;
          if (O[1] && !this.pk) this.base.picks++; this.pk = !!O[1];
          // and then the pallet dispenser runs empty: the pallet that goes out is not replaced
          if (s.pallet && s.pallet.state === 'out' && s.pallet.t > 3.5) { s.pallet.t = 3.5; this.base.empty = true; }
          return O;
        }
        if (this.t0 === null) { const on = vb.some(p => /^FILL/.test(p.tag) && O[p.k]); if (tt >= 20 && on && !this.prev) this.mark(s, tt); this.prev = on; }
        if (this.t0 === null) return O;
        if (!this.lost && tt >= this.t0 + TIMEOUT) { this.lost = true; this.held = vb.map(p => !!O[p.k]); if (d.mf) plc.mode = 'FAULT'; }
        if (!this.lost) return O;
        const o = O.slice(); vb.forEach((p, i) => { o[p.k] = d.fs === 'hold' ? this.held[i] : false; }); return o;
      },
      done(s, plc) {
        const B = this.base; if (!B) return { none: true };
        const bt = s.outItems.filter(x => x.kind === 'bottle').slice(B.out), BTm = BT();
        const over = s.line.items.filter(x => x.kind === 'bottle' && x.size && x.fill > x.size * 1.03).reduce((a, x) => a + (x.fill - x.size), 0) + bt.filter(x => x.size && x.fill > x.size * 1.03).reduce((a, x) => a + (x.fill - x.size), 0);
        return { faulted: plc.mode === 'FAULT', conv: plc.mode === 'RUN' && !!(this.last || plc.O)[0], out: bt.length, bad: bt.filter(x => !BTm.fillOK(x)).length, short: bt.filter(x => x.size && x.fill < x.size * 0.97).length,
          overfilled: bt.filter(x => x.size && x.fill > x.size * 1.03).length, empty: !!B.empty,
          spilled: (s.spilled || 0) - B.spilled, over, dropped: (s.line.stats.dropped || 0) - B.dropped, placed: (s.line.stats.onPallet || 0) - B.placed, pallets: (s.line.stats.pallets || 0) - B.pallets, picks: B.picks, events: (s.events || []).slice(0, 6),
          fill: vb ? vb.some(p => /^FILL/.test(p.tag) && plc.O[p.k]) : false, after: s.line.t - this.t0,
          red: plc.mode === 'RUN' && redK !== undefined && !!plc.O[redK], prog: this.prog };
      } };
    const run = M.benchRun(b, size, prog ? { tap, program: prog } : { tap });
    return run && run.tap ? run.tap : null;
  }
  // What the filler or palletizer did after the pull, in words, from a bench run
  function benchWords(t, r) {
    if (!r || r.none) return BT().fills(t) ? 'it ran on without its valves' : 'it ran on with frozen eyes';
    const out = [];
    if (BT().fills(t)) {
      if (r.over > 50) out.push(`VB1 held a fill valve open and ${kg(r.over)} kg of drink went over the top${r.faulted ? ` of the bottle under it in ${Math.round(r.after)} s (a HOLD output stays as it was, whatever the controller does)` : ''}`);
      if (r.spilled > 50) out.push(`with no bottle under it, ${kg(r.spilled)} kg went on the floor`);
      if (r.overfilled > 0) out.push(`${r.overfilled} bottle${r.overfilled > 1 ? 's' : ''} went out overfilled`);
      if (r.short > 0) out.push(`${r.short} bottle${r.short > 1 ? 's' : ''} went out unfilled or short: the program never knew its valves were gone`);
      if (!out.length) out.push(r.faulted ? 'no valve was open this time, but HOLD would leave one open' : r.fill ? 'the filler sat with FILL on, waiting for a weight that never came: no alarm, and the line backs up behind it' : 'the filler stopped with no alarm');
    } else {
      out.push(`it ran on blind${r.placed ? `, stacking ${r.placed} case${r.placed > 1 ? 's' : ''}` : ''}`);
      if (r.empty) out.push(r.dropped > 0 ? `when the pallet dispenser ran empty, PAL_PRESENT still said a pallet was there and the robot put ${r.dropped} case${r.dropped > 1 ? 's' : ''} down on the floor` : 'when the pallet dispenser ran empty it stopped, by luck');
      return out.join('; ');
    }
    return list(out);
  }
  // (Part 5c) did the program stop the machine itself, safely, with the red light (no controller fault)?
  function stoppedSafe(t, r) {
    if (!r || r.none || r.faulted || r.conv || !r.red) return false;
    // the palletizer: a pick already under way in the 100 ms before the connection timed out may finish (its eyes were
    // still right then); nothing after that, and nothing on the floor
    return BT().fills(t) ? !r.fill && r.over <= 50 && r.spilled <= 50 && !r.overfilled && !r.short : r.placed <= 1 && r.picks <= 1 && !r.dropped;
  }
  const NO_GSV = (r, id) => (r && r.prog ? `. Your own program doesn't stop it either: read ${id} with a GSV in it (its work order, Your own program), or check "Major fault on controller if the connection fails"`
    : '. With the maker\'s program as it is, only "Major fault on controller if the connection fails" stops it');
  // Pull each cable, one at a time, with the line running: what each machine does
  function pulls(f, G, A, base, cache) {
    const rows = [];
    for (const c of G.cables) {
      if (!c.plugged) continue;
      const now = connect(G, A, { [c.id]: true }), say = [], bad = [];
      for (const cm of G.ctx.mach) {
        const t = cm.t, b = base[t], n = now[t], x = G.sys.m[t], ev = [], mn = lc(cm.name);
        const lostM = Object.keys(b.mods).filter(id => b.mods[id].ok && !n.mods[id].ok), mf = lostM.filter(id => x.dev[id].mf);
        for (const id of lostM) ev.push(id === 'VB1' || id === 'RIO1' ? `${id} timed out (#0203)` : `${id}'s status went stale (#0203)`);
        if (b.hmi.ok && !n.hmi.ok) ev.push('its HMI shows Communication error');
        if (b.tile.ok && !n.tile.ok) ev.push('its tile on the central HMI shows No comms');
        if (!ev.length) continue;
        const io = lostM.filter(id => id === 'VB1' || id === 'RIO1');
        let tx = `${c.t === t ? cap(list(ev)) : cm.name + ': ' + list(ev)}`, wrong = null;
        if (mf.length) tx += `. The controller faulted (Type 03 Code 16) and stopped the ${mn}`;
        else if (io.length) tx += `. The controller ran on without ${list(io)}`;
        else tx += `; the ${mn} ran on${lostM.length ? ' (a drive\'s motor starts from its terminal 02)' : ''}`;
        if (io.includes('VB1')) {
          const d = x.dev.VB1, k = t + ':VB1:' + d.mf + ':' + d.fs;
          if (d.mf && d.fs === 'clear') tx += ', and VB1 closed every valve';
          else {
            if (!(k in cache)) cache[k] = pullBench(f, t, d);
            const r = cache[k];
            if (!d.mf && stoppedSafe(t, r)) tx += `, VB1 closed every valve and your program stopped the ${mn} with the red light (it reads VB1 with a GSV)`;
            else wrong = benchWords(t, r) + (d.mf ? '. CLEAR shuts every valve when the connection is lost' : NO_GSV(r, 'VB1'));
          }
        }
        if (io.includes('RIO1')) {
          const d = x.dev.RIO1, k = t + ':RIO1:' + d.mf;
          if (d.mf) tx += ' before it acted on frozen eyes';
          else {
            if (!(k in cache)) cache[k] = pullBench(f, t, d);
            const r = cache[k];
            if (stoppedSafe(t, r)) tx += `, and your program stopped the ${mn} with the red light before it acted on frozen eyes (it reads RIO1 with a GSV)`;
            else wrong = 'its eyes froze as they were and ' + benchWords(t, r) + NO_GSV(r, 'RIO1');
          }
        }
        if (wrong) bad.push(tx + ': ' + wrong); else say.push(tx);
      }
      const tiles = c.id === 'chmi' && !bad.length && say.length === G.ctx.mach.length;
      rows.push({ ok: !bad.length, cable: c.id, text: `${c.what}: ${tiles ? `every tile on the central HMI shows No comms; all ${say.length} machines ran on` : bad.concat(say).join('. ') || 'nothing lost'}` });
    }
    return rows;
  }
  // An HMI's connection in words (a machine HMI shows "Communication error", the central HMI's tile "No comms")
  function hmiText(r, what, target, word) {
    if (r.ok) return null;
    if (r.code === 'noaddr') return `${what}: ${word}: it has no address`;
    if (r.code === 'notarget') return `${what}: no controller address in its shortcut`;
    if (r.code === 'wrong') return `${what}: connected to ${target}, but that is ${who(r.other)}: it would show the wrong machine`;
    if (r.code === 0x0114) return `${what}: ${word}: ${target} is ${who(r.other)}, not a controller`;
    return `${what}: ${word}: ${r.why === 'subnet' ? `${target} is not on its network, and there is no router` : `nothing answered at ${target}`}`;
  }
  function commission(f, sys, opts) {
    const ctx = ctxOf(f), key = keyOf(sys) + '|' + (ctx ? ctx.key : '');
    sys = full(sys, ctx);
    const C = checks(f, sys, ctx), res = { pass: false, lines: [], steps: [], notes: [], checks: C, key, at: Date.now(), tree: {} };
    if (!ctx) { res.lines.push({ pass: false, text: 'Build your line first: there is nothing to network yet.' }); return res; }
    const bad = C.all.filter(c => !c.ok);
    res.lines.push({ pass: !bad.length, text: bad.length ? `Checks: ${bad.length} to fix (${list(bad.slice(0, 2).map(c => c.text.split(':')[0]))}${bad.length > 2 ? '...' : ''})` : 'Checks: every device has a port, and an address on its network' });
    const G = graph(ctx, sys);
    // 1. Power up, with your laptop and its BOOTP/DHCP tool on the network
    const A = powerUp(G, { tool: true }), s1 = { title: 'Power up', rows: [] };
    for (const c of G.cables) if (!c.plugged) s1.rows.push({ ok: false, text: `${c.what}: ${c.why === 'no switch' ? 'no switch, and A2 goes to the HMI: nowhere to plug it in' : c.seg ? `no free port on ${G.segs[c.seg].name}` : 'no switch to plug into'}` });
    for (const p of G.ports) s1.rows.push(A.got[p.id] ? { ok: true, text: addrText(A, p) } : { ok: false, text: noAddrText(G, A, p) });
    // 2. Connections
    const base = connect(G, A, null), s2 = { title: 'Connections', rows: [] };
    for (const cm of ctx.mach) {
      const r = base[cm.t], x = sys.m[cm.t], tr = res.tree[cm.t] = {};
      for (const id in r.mods) {
        const m = r.mods[id], tx = connText(G, m, `${cm.name} I/O tree, ${id}`, x.dev[id].tree);
        tr[id] = m.ok ? { ok: true, text: 'Running' } : { ok: false, code: m.code, text: tx };
        s2.rows.push({ ok: m.ok, text: tx || `${cm.name} I/O tree, ${id} at ${x.dev[id].tree}: Running` });
      }
      s2.rows.push({ ok: r.hmi.ok, text: hmiText(r.hmi, `${cm.name} HMI`, x.hmi.to, 'Communication error') || `${cm.name} HMI to ${x.hmi.to}: connected` });
      s2.rows.push({ ok: r.tile.ok, text: hmiText(r.tile, `Central HMI, the ${lc(cm.name)} tile`, sys.line.hmi.to[cm.t], 'No comms') || `Central HMI, ${lc(cm.name)} at ${sys.line.hmi.to[cm.t]}: connected` });
    }
    // 3. Pull each cable with the line running
    const s3 = { title: 'Pull each cable with the line running', rows: pulls(f, G, A, base, (opts && opts.cache) || {}) };
    // 4. Power everything off and on: your laptop has gone home
    const A2 = powerUp(G, { tool: false, kept: A.got }), after = connect(G, A2, null), s4 = { title: 'Power everything off and on', rows: [] };
    for (const p of G.ports) if (A.got[p.id] && A2.got[p.id] !== A.got[p.id]) s4.rows.push({ ok: false, text: A2.got[p.id] ? `${who(p)} came back as ${A2.got[p.id]}, not ${A.got[p.id]}` : noAddrText(G, A2, p) });
    for (const cm of ctx.mach) {
      const b = base[cm.t], a = after[cm.t], x = sys.m[cm.t], lost = Object.keys(b.mods).filter(id => b.mods[id].ok && !a.mods[id].ok);
      const c23 = lost.filter(id => x.dev[id].mf);
      if (c23.length) s4.rows.push({ ok: false, text: `${cm.name}: the controller faulted on power-up (Type 03 Code 23: ${list(c23)}, a required connection, wasn't made before Run)` });
      for (const id of lost) if (!c23.includes(id)) s4.rows.push({ ok: false, text: `${cm.name}: ${id} didn't connect after the restart (16#0204): its status is gone` });
      if (b.hmi.ok && !a.hmi.ok) s4.rows.push({ ok: false, text: `${cm.name} HMI: Communication error after the restart` });
      if (b.tile.ok && !a.tile.ok) s4.rows.push({ ok: false, text: `Central HMI: no comms with the ${cm.name.toLowerCase()} after the restart` });
    }
    if (!s4.rows.length) s4.rows.push({ ok: true, text: 'Everything came back with the same addresses and connected, with no laptop on the network' });
    res.steps = [s1, s2, s3, s4];
    for (const s of res.steps) {
      s.pass = s.rows.every(r => r.ok);
      const nb = s.rows.filter(r => !r.ok).length;
      res.lines.push({ pass: s.pass, text: `${s.title}: ${s.pass ? { 'Power up': `all ${G.ports.length} ports have their addresses`, Connections: 'every module Running, every HMI connected', 'Pull each cable with the line running': `${s.rows.length} cables pulled, every machine did the right thing`, 'Power everything off and on': 'everything came back by itself' }[s.title] : `${nb} problem${nb > 1 ? 's' : ''}`}` });
    }
    res.notes.push(`${G.ports.length} ports on EtherNet/IP: ${ctx.mach.length} controllers, ${ctx.mach.length} machine HMIs and the central HMI${ctx.mach.some(m => m.drives.length) ? ', ' + ctx.mach.reduce((s, m) => s + m.drives.length, 0) + ' drives' : ''}, VB1 and RIO1.`);
    res.pass = res.lines.every(l => l.pass);
    return res;
  }

  // ---------- Bill of materials ----------
  function bom(f, sys) {
    const ctx = ctxOf(f); sys = full(sys, ctx); const rows = [];
    if (!ctx) return { rows, total: 0 };
    const L = sys.line;
    rows.push({ tag: 'NC-1', name: 'Network cabinet by the control desk: wall-mount enclosure, 24 V DC supply, patch panel', price: PRICE.nc1 });
    if (L.sw && L.sw !== 'none') rows.push({ tag: 'NC-1', name: `Line switch ${SWITCHES[L.sw].name}`, price: SWITCHES[L.sw].price });
    rows.push({ tag: 'Central HMI', name: 'Patch cord from the desk to NC-1', price: PRICE.patch });
    for (const cm of ctx.mach) {
      const x = sys.m[cm.t], sw = x.sw && x.sw !== 'none';
      rows.push({ tag: cm.name, name: `${cm.len} m of shielded Cat 6 on the tray, NC-1 to the controller's A1`, price: Math.round(cm.len * PRICE.cat6 + PRICE.ends) });
      if (sw) rows.push({ tag: cm.name, name: `Machine switch ${SWITCHES[x.sw].name}, on the panel's DIN rail`, price: SWITCHES[x.sw].price });
      const n = sw ? 2 + cm.drives.length : 1;
      rows.push({ tag: cm.name, name: `${n} patch cord${n > 1 ? 's' : ''} in the panel (${sw ? 'A2, the HMI' + (cm.drives.length ? ', ' + cm.drives.map(d => d.id).join(', ') : '') : 'A2 to the HMI'})`, price: n * PRICE.patch });
      if (cm.vb) rows.push({ tag: 'VB1', name: `${KINDS.VB1.model} (the filler's valves move onto it), with its M12 Ethernet cordset`, price: KINDS.VB1.price + PRICE.m12 });
      if (cm.rio) rows.push({ tag: 'RIO1', name: `${KINDS.RIO1.model}, its M12 Ethernet and power cordsets, and 3 cordsets for the eyes`, price: KINDS.RIO1.price + PRICE.m12 + PRICE.rioPower + 3 * PRICE.cord });
    }
    return { rows, total: rows.reduce((s, r) => s + r.price, 0) };
  }

  // ---------- The save (save.factory.net = { draft, installed, at, test }) ----------
  function normSave(out) {
    const s = out && out.net;
    if (!s || typeof s !== 'object') { if (out) delete out.net; return out; }
    const o = {}, ok = v => v && typeof v === 'object' && !Array.isArray(v);
    if (ok(s.draft)) o.draft = normSys(s.draft);
    if (ok(s.installed)) { o.installed = normSys(s.installed); o.at = String(s.at || ''); }
    if (s.test && typeof s.test.key === 'string') o.test = { pass: !!s.test.pass, at: +s.test.at || 0, key: s.test.key };
    if (Object.keys(o).length) out.net = o; else delete out.net;
    return out;
  }
  const slot = f => (f.net = f.net || {});
  const draft = f => (f && f.net && f.net.draft ? normSys(f.net.draft) : empty());
  const hasDraft = f => !!(f && f.net && f.net.draft);
  function setDraft(f, sys) { slot(f).draft = normSys(sys); }
  const installed = f => (f && f.net && f.net.installed ? normSys(f.net.installed) : null);
  const testKey = (f, sys) => { const c = ctxOf(f); return keyOf(sys) + '|' + (c ? c.key : ''); };
  function testOf(f) { const x = f && f.net && f.net.test; return x && x.key === testKey(f, draft(f)) ? x : null; }
  function saveTest(f, r) { slot(f).test = { pass: !!r.pass, at: r.at || Date.now(), key: r.key }; }
  // In service while what is on it is what it was tested with (a new drive, a moved machine or a new filler needs a new test)
  const inService = f => { const s = installed(f), c = s && ctxOf(f); return s && c && f.net.at === c.key ? { sys: full(s, c), ctx: c } : null; };
  function install(f) {
    const x = testOf(f); if (!x || !x.pass) return 'Test it first: only a network that passed its test goes in service.';
    const c = ctxOf(f); slot(f).installed = clone(draft(f)); f.net.at = c ? c.key : ''; return null;
  }
  function uninstall(f) { if (f && f.net) { delete f.net.installed; delete f.net.at; } }
  const sameAsDraft = f => { const s = installed(f); return !!s && keyOf(s) === keyOf(draft(f)); };
  let rowMemo = { k: null, v: null };
  function row(f) {
    if (!f || !f.layout) return null;
    const k = JSON.stringify([f.net, f.layout, f.power, f.installed]);
    if (rowMemo.k === k) return rowMemo.v;
    let v; const s = installed(f), live = inService(f);
    if (live) { const n = live.ctx.mach.reduce((a, cm) => a + devsOf(cm).length, 0); v = ['Network', `Yours: ${live.ctx.mach.length} controllers and ${n + 1} devices on EtherNet/IP`]; }
    else if (s) v = ['Network', 'Yours is out of service: what is on it changed, so test it again', 'warm'];
    else v = ['Network', hasDraft(f) ? 'The machine makers\' own networks (yours is planned)' : 'The machine makers\' own networks', 'warm'];
    rowMemo = { k, v }; return v;
  }

  // ---------- In service ----------
  // Put it on the machines (factory.js machines(), after the builds): m.net, and the filler's valves and the palletizer's
  // eyes re-pointed: their tags become aliases of VB1's and RIO1's (the program is the same)
  function attach(M, f) {
    const live = inService(f), line = M[0] && M[0].line;
    if (line) line.net = live ? { sw: live.sys.line.sw, hmi: live.sys.line.hmi, cut: {} } : null;
    for (const m of M) {
      m.net = null; m.drv = null;
      if (!live || !BT() || !(BT().KINDS.includes(m.st) || m.kind === 'utility')) { attachLone(m); continue; }
      const cm = machOf(live.ctx, m.st), x = live.sys.m[m.st]; if (!cm || !x) { attachLone(m); continue; }
      const n = m.net = { t: m.st, name: cm.name, mode: x.mode, a1: x.a1, a2: x.mode === 'linear' ? null : x.a2, sw: x.sw, direct: !x.sw || x.sw === 'none', hmi: x.hmi,
        devs: devsOf(cm), dev: {}, cut: {}, dmg: {}, conn: {}, held: null, frozen: null, line, len: cm.len };
      for (const id of n.devs) if (id !== 'hmi') n.dev[id] = Object.assign({}, x.dev[id], { ip: plannedIp(x.dev[id]), pts: id === 'VB1' ? cm.vb : id === 'RIO1' ? cm.rio : null, drive: cm.drives.find(v => v.id === id) || null });
      for (const id of n.devs.concat(['tile'])) n.conn[id] = { st: 'run', down: 0, t: 0, code: null };
      const pts = [].concat(cm.vb || [], cm.rio || []);
      if (pts.length) {
        m.io = Object.assign({}, m.io);
        for (const p of pts) {
          const io = m.io[p.a]; if (!io) continue;
          const dev = p.alias.split(':')[0];
          m.io[p.a] = Object.assign({}, io, { net: dev, alias: p.alias, desc: io.desc + (dev === 'VB1' ? `, on VB1 station ${p.st}` : `, plugged into RIO1 socket ${p.sock}`) });
        }
      }
      attachDrives(m, cm);
    }
    return M;
  }
  // (Part 5d) The drives your 480 V side runs over EtherNet/IP (P046 5 or P047 15): their module-defined tags in the
  // machine's I/O list, the load's output off it when the drive starts over the network (terminal 02 does nothing now),
  // and m.drv, each drive's model for the hall. [{ id, load, out, p }] for a machine on the network in service.
  function netDrives(m, cm) {
    const V = VFD(); if (!V || !cm || !cm.drives || !m.mcc) return [];
    const out = [];
    for (const dv of cm.drives) {
      const mc = m.mcc[dv.load], ld = (m.loads || []).find(l => l.k === dv.id || l.load === dv.load);
      if (mc && mc.p && V.netRun(mc.p) && ld && ld.out) out.push({ id: dv.id, load: dv.load, out: ld.out, p: mc.p });
    }
    return out;
  }
  // (Part 5d) A drive set to EtherNet/IP on a machine your network in service does not reach: no connection was ever
  // made, so it has no start (P046 5) or no speed (P047 15), whatever terminal 02 does. Not in the I/O tree either.
  function attachLone(m) {
    const V = VFD(); if (!V || !m.mcc || !m.loads) return;
    for (const ld of m.loads) {
      const mc = m.mcc[ld.load]; if (!/^VFD\d$/.test(ld.k || '') || !mc || !mc.p || !V.netRun(mc.p) || !ld.out) continue;
      (m.drv = m.drv || {})[ld.k] = Object.assign(V.create({ id: ld.k, load: ld.load, p: mc.p, none: true }), { k: +String(ld.out).split('/')[1] });
    }
  }
  function attachDrives(m, cm) {
    m.drv = null;
    const V = VFD(), nd = netDrives(m, cm); if (!nd.length) return;
    m.io = Object.assign({}, m.io); m.drv = {};
    for (const d of nd) {
      const what = `${m.short || m.name || ''} ${d.load === 'M2' ? (m.st === 'accum' ? 'table drive' : 'pallet conveyor') : 'belt'}, ${d.load}`.trim();
      Object.assign(m.io, V.io(d, what));
      if (d.p[46] === 5) delete m.io[d.out];
      m.drv[d.id] = Object.assign(V.create(d), { k: +String(d.out).split('/')[1] });
    }
  }
  // The cables you can pull on a machine, and the one on the central HMI (id 'chmi', on the line)
  const cablesOf = m => (!m || !m.net ? [] : ['a1', 'a2'].concat(m.net.direct ? [] : m.net.devs));
  function cableName(m, id) {
    if (id === 'chmi') return 'the central HMI\'s cable';
    if (id === 'a1') return 'A1, the line network';
    if (id === 'a2') return m.net && m.net.direct ? 'A2, straight to the HMI' : 'A2, to the machine switch';
    return id === 'hmi' ? 'the HMI\'s cable' : id + '\'s cable';
  }
  const lineCut = m => !!(m.net && m.net.line && m.net.line.net && m.net.line.net.cut.chmi);
  const pathOf = (n, id) => (id === 'tile' ? ['a1', 'chmi'] : n.direct ? ['a2'] : ['a2', id]);
  // (Part 7c) dmg: a patch cable crushed on a shift. It looks plugged in, but no link comes through it
  const linkOk = (n, c) => !n.cut[c] && !(n.dmg && n.dmg[c]);
  const isUp = (m, id) => pathOf(m.net, id).every(c => (c === 'chmi' ? !lineCut(m) : linkOk(m.net, c)));
  function pull(m, id, out) {
    if (id === 'chmi') { const L = m && m.net && m.net.line && m.net.line.net; if (L) { L.cut.chmi = out !== false; if (!L.cut.chmi) L.said = false; } return !!L; }
    if (!m || !m.net || !cablesOf(m).includes(id)) return false;
    if (out === false) delete m.net.cut[id]; else m.net.cut[id] = true;
    return true;
  }
  const plug = (m, id) => pull(m, id, false);
  const pulled = (m, id) => (id === 'chmi' ? lineCut(m) : !!(m && m.net && m.net.cut[id]));
  function say(m, text) { if (m.sim && m.sim.events) m.sim.events.push(text); }
  // The controller stops: outputs off, the scan stops, until the key switch goes to PROG and back to RUN
  function majorFault(m, code, mod) {
    const p = m.plc; if (!p || p.mode !== 'RUN') return false;
    p.mode = 'FAULT';
    p.fault = { type: 3, code, mod, text: code === 23 ? 'At least one required connection was not established before going to Run mode.' : 'I/O connection failure.' };
    say(m, `The controller major faulted: Type 03 Code ${code}, ${code === 23 ? 'a required connection (' + mod + ') was not made before Run' : 'I/O fault ' + mod + ' #0203 Connection timed out'}. Outputs off. ${code === 23 ? 'Get ' + mod + ' connected' : 'Plug ' + mod + ' back in'}, then PROG and RUN.`);
    return true;
  }
  // Going to RUN (the key switch, or after a download): a module set to fault the controller must be connected
  function toRun(m) {
    const n = m && m.net; if (!n) return null;
    const id = Object.keys(n.dev).find(k => n.dev[k].mf && n.conn[k].st !== 'run');
    return id ? { type: 3, code: 23, mod: id, text: 'At least one required connection was not established before going to Run mode.' } : null;
  }
  function clearFault(m) { if (m.plc && m.plc.mode === 'FAULT') { m.plc.mode = 'PROG'; m.plc.fault = null; return true; } return false; }
  // The connection clock: once a scan for each machine (faults.elecOut)
  function tick(m, dt) {
    const n = m.net; if (!n) return;
    for (const id in n.conn) {
      const c = n.conn[id], up = isUp(m, id);
      c.t += dt;
      if (!up) {
        c.down += dt;
        if (c.st !== 'lost' && c.down >= TIMEOUT) {
          c.st = 'lost'; c.t = 0; c.code = 0x0203;
          if (id === 'hmi') say(m, 'The HMI lost its controller: "Communication error".');
          else if (id === 'tile') {
            // the central HMI's own cable: one message for the whole line; a controller's A1 cable: that machine's tile
            const L = n.line && n.line.net;
            if (!lineCut(m)) say(m, 'No comms with the central HMI: A1 is out.');
            else if (L && !L.said) { L.said = true; (L.events = L.events || []).push('Central HMI: no comms with any machine. Its network cable is out.'); }
          }
          else {
            const d = n.dev[id];
            say(m, `I/O fault ${id} #0203 Connection timed out. ${id === 'VB1' ? (d.fs === 'hold' ? 'VB1 holds its valves as they were.' : 'VB1 closed its valves.') : id === 'RIO1' ? 'Its inputs are frozen at their last values.' : 'Its status is stale.'}`);
            if (d.mf) majorFault(m, 16, id);
          }
        } else if (c.st === 'lost' && c.code === 0x0203 && c.t >= 1) c.code = 0x0204; // the controller keeps asking, and nothing answers
      } else {
        c.down = 0;
        if (c.st === 'lost') { c.st = 'wait'; c.t = 0; }
        else if (c.st === 'wait' && c.t >= RETRY) { c.st = 'run'; c.t = 0; c.code = null; if (id !== 'tile' && id !== 'hmi') say(m, `${id} is connected again (Running).`); }
      }
    }
  }
  // Messages for the whole line (the central HMI), once each: main.js toasts them
  function lineEvents(M) { const L = M && M[0] && M[0].line && M[0].line.net; return L && L.events && L.events.length ? L.events.splice(0) : []; }
  const connOk = (m, id) => !m || !m.net || !m.net.conn[id] || m.net.conn[id].st === 'run';
  // the HMIs: is a machine's HMI, or its tile on the central HMI, talking to its controller?
  const hmiOk = m => connOk(m, 'hmi');
  const tileOk = m => connOk(m, 'tile');
  // RIO1's eyes: frozen at their last values while the connection is not running (the controller gets nothing new)
  function inputs(m, raw) {
    const n = m && m.net, d = n && n.dev.RIO1; if (!d) return raw;
    const ok = n.conn.RIO1.st === 'run' && isUp(m, 'RIO1');
    if (ok) { n.frozen = d.pts.map(p => raw[p.k]); return raw; }
    if (!n.frozen) n.frozen = d.pts.map(p => raw[p.k]);
    const r = raw.slice(); d.pts.forEach((p, i) => { r[p.k] = n.frozen[i]; }); return r;
  }
  // VB1's valves: what the controller sends (cmd) while the connection runs; CLEAR (off) or HOLD (as they were) once it's
  // lost. out: the outputs as the card's wiring left them (VB1's points are spare on the card now)
  function outputs(m, out, cmd, dt) {
    const n = m && m.net; if (!n) return m && m.drv ? drives(m, out, dt) : out;
    if (dt) tick(m, dt);
    const d = n.dev.VB1; let o = out;
    if (d) {
      o = out.slice(); const run = n.conn.VB1.st === 'run';
      if (run) n.held = d.pts.map(p => !!(cmd || out)[p.k]);
      d.pts.forEach((p, i) => { o[p.k] = run ? n.held[i] : d.fs === 'hold' && n.held ? n.held[i] : false; });
    }
    return m.drv ? drives(m, o, dt) : o;
  }
  // (Part 5d) Each drive run over EtherNet/IP, once a scan: the controller's commands while its connection runs and the
  // controller is in RUN, its fault action otherwise (C143 lost, C144 idle); what it sends back goes to the controller
  // while the connection runs (frozen when it is lost). The load's output: the drive turning its motor (power.js then
  // needs the drive's input power too); the belt's speed follows the drive's frequency.
  function drives(m, out, dt) {
    const V = VFD(); if (!V) return out;
    const n = m.net, p = m.plc, o = out.slice();
    for (const id in m.drv) {
      const d = m.drv[id], c = n && n.conn[id];
      if (dt) {
        const link = d.none ? 'none' : !c || c.st !== 'run' ? 'lost' : !p || p.mode !== 'RUN' ? 'idle' : 'run';
        const ev = V.step(d, p && p.DO ? p.DO[id] : null, !!out[d.k], link);
        if (ev) say(m, ev);
        // (Part 7c) a seizing bearing on the belt it drives: the motor draws more and more, and F007 comes after a few seconds
        if (d.brg && V.moving(d)) { d.brgT = (d.brgT || 0) + dt; if (d.brgT >= BRG_S) { d.brgT = 0; say(m, V.trip(d, 7) + ' It ran a few seconds, then its current climbed past P033.'); } }
        if (p && p.fieldD && link !== 'lost' && link !== 'none') p.fieldD[id] = V.status(d);
      }
      o[d.k] = V.moving(d);
      if (d.load === 'M1' && m.sim) m.sim.spdK = d.hz / 60;
    }
    return o;
  }
  // (Part 5c) GSV Module in a program: the module object's EntryStatus and FaultCode, or null when this controller's I/O
  // tree has no such module. Running: 16#4000 and 0; lost: 16#1000 (Faulted) and 16#0203, 16#0204 a second later;
  // plugged back and connecting again: 16#3000 and the last code, until it runs.
  function modStatus(m, id) {
    const n = m && m.net, c = n && n.dev[id] && n.conn[id]; if (!c) return null;
    return c.st === 'run' ? { entry: 0x4000, code: 0 } : c.st === 'wait' ? { entry: 0x3000, code: c.code || 0 } : { entry: 0x1000, code: c.code || 0x0203 };
  }
  // A drive's status as the HMI shows it (stale once its connection is lost)
  function driveInfo(m, id) {
    const n = m && m.net, d = n && n.dev[id]; if (!d || !d.drive) return null;
    const c = n.conn[id];
    if (c.st !== 'run') return { id, ok: false, text: `${id}: no connection (${hex(c.code)}), status stale` };
    const PW = POW(), b = PW && PW.branches ? PW.branches(m).find(x => x.load === d.drive.load) : null, s = b ? PW.brs(m, b.n) : null;
    const kf = m.mcc && m.mcc[d.drive.load] && m.mcc[d.drive.load].p ? m.mcc[d.drive.load].p.kf || 60 : 60;
    const a = s ? Math.round((s.I[0] + s.I[1] + s.I[2]) / 3 * 100) / 100 : 0;
    // (Part 5d) a drive run over EtherNet/IP: what its model says (it may be faulted, or running at 0 Hz)
    const md = m.drv && m.drv[id], V = VFD();
    if (md && V) { const run = V.running(md), hz = Math.round(md.hz * 10) / 10; return { id, ok: true, run, hz, a, fault: md.fault ? V.fcode(md.fault) : '', text: `${id}: ${V.text(md)}${run && a ? `, ${a.toFixed(2)} A` : ''}` }; }
    const run = !!(s && s.run), hz = run ? Math.round((s.spd || 1) * kf * 10) / 10 : 0;
    return { id, ok: true, run, hz, a, text: `${id}: ${run ? `Running ${hz.toFixed(1)} Hz, ${a.toFixed(2)} A` : 'Stopped'}` };
  }
  // Everything the panel's Network tab shows: the controller's display and ports, the switch, the I/O tree
  function status(m) {
    const n = m && m.net; if (!n) return null;
    const p = m.plc || {}, mods = Object.keys(n.dev);
    const fault = p.mode === 'FAULT' && p.fault ? p.fault : null;
    // (Part 6b) a handshake consumed over EtherNet/IP: the next machine's controller is in this one's I/O tree too
    const hl = m.hsIn && m.hsIn.via === 'net' && m.hsIn.rt ? m.hsIn : null, hc = hl ? hl.rt : null, hid = hl ? hl.dName.replace(/\s+/g, '_') : '';
    const lostMods = mods.filter(id => n.conn[id].st !== 'run'), all = mods.length + (hl ? 1 : 0), lost = lostMods.length + (hc && hc.st !== 'run' ? 1 : 0);
    const disp = fault ? [`Major Fault T03:C${fault.code}`, fault.code === 23 ? `I/O Fault ${fault.mod} #0204 Connection request timed out` : `I/O Fault ${fault.mod} #0203 Connection timed out`]
      : [p.mode || 'RUN'].concat(lostMods.map(id => `I/O Fault ${id} #${hex(n.conn[id].code).slice(3)} ${n.conn[id].code === 0x0203 ? 'Connection timed out' : 'Connection request timed out'}`))
        .concat(hc && hc.st !== 'run' ? [`I/O Fault ${hid} #${hex(hc.code || 0x0203).slice(3)} ${hc.code === 0x0204 ? 'Connection request timed out' : 'Connection timed out'}`] : []);
    const io = !all ? 'off' : lost === all ? 'flashing red' : lost ? 'flashing green' : 'green';
    const ports = [{ id: 'a1', name: 'A1', ip: n.a1, link: linkOk(n, 'a1'), to: 'line switch in NC-1' }, { id: 'a2', name: 'A2', ip: n.mode === 'linear' ? n.a1 : n.a2, link: linkOk(n, 'a2'), to: n.direct ? 'HMI' : 'machine switch' }];
    const tree = mods.map(id => { const d = n.dev[id], c = n.conn[id]; return { id, ip: d.tree, mf: !!d.mf, fs: d.fs || null, st: c.st, code: c.code, text: c.st === 'run' ? 'Running' : c.st === 'wait' ? 'Connecting...' : `Faulted (${hex(c.code)}) ${c.code === 0x0203 ? 'Connection timed out' : 'Connection request timed out'}` }; });
    if (hl) tree.push({ id: hid, ip: hl.tree, mf: false, fs: null, st: hc.st, code: hc.code, hs: hl.name, note: `5069-L320ER controller · consumed ${hl.name}, RPI ${hl.rpi || 20} ms`,
      text: hc.st === 'run' ? `Running: consuming ${hl.name}` : hc.st === 'wait' ? 'Connecting...' : `Faulted (${hex(hc.code || 0x0203)}) ${hc.code === 0x0204 ? 'Connection request timed out' : 'Connection timed out'}: ${hl.name} holds its last value` });
    const sw = n.direct ? null : { name: SWITCHES[n.sw] ? SWITCHES[n.sw].name : '', managed: !!(SWITCHES[n.sw] || {}).managed, ports: ['a2'].concat(n.devs).map(id => ({ id, link: linkOk(n, id) })) };
    return { mode: p.mode, fault, display: disp, io, ports, tree, sw, hmi: hmiOk(m), tile: tileOk(m), modeName: n.mode === 'linear' ? 'Linear' : 'Dual-IP' };
  }
  // An LED for VB1 or RIO1 in the hall: NS green (connected), flashing red (timed out); MS green
  function nsLed(m, id) { const n = m && m.net; if (!n || !n.conn[id]) return null; const st = n.conn[id].st; return st === 'run' ? 'green' : st === 'wait' ? 'flashing green' : 'flashing red'; }
  // The machine readout row
  function readout(m) {
    const n = m && m.net;
    // (Part 5d) drives set to EtherNet/IP that no network reaches
    if (!n) { const lone = m && m.drv ? Object.keys(m.drv) : []; return lone.length ? ['Drives', `${list(lone)} set to EtherNet/IP, but not on your network in service: ${lone.length > 1 ? 'they stand' : 'it stands'}`, 'bad'] : null; }
    const lost = Object.keys(n.dev).filter(id => n.conn[id].st !== 'run').concat(n.conn.hmi.st !== 'run' ? ['HMI'] : [])
      .concat(m.hsIn && m.hsIn.via === 'net' && m.hsIn.rt && m.hsIn.rt.st !== 'run' ? [m.hsIn.name] : []); // (Part 6b) its consumed handshake
    const V = VFD(), flt = m.drv && V ? Object.keys(m.drv).filter(id => m.drv[id].fault).map(id => `${id} ${V.fcode(m.drv[id].fault)}`) : [];
    const txt = (lost.length ? `${list(lost)} not connected` : `${n.mode === 'linear' ? 'Linear' : 'Dual-IP'}, all connected`) + (flt.length ? `; ${list(flt)}` : '');
    return ['Network', txt, lost.length || flt.length ? 'bad' : ''];
  }

  // ---------- (Step 6 Part 7c) Breakdowns in your network and your drives, on a shift ----------
  const BRG_S = 4; // seconds a drive runs on a seizing bearing before F007
  const devWhat = (m, id) => (id === 'VB1' ? 'VB1, the fill valves\' valve bank' : id === 'RIO1' ? 'RIO1, the ArmorBlock with the pallet station\'s eyes' : `${id}, the drive for the ${m.drv && m.drv[id] && m.drv[id].load === 'M2' ? (m.st === 'accum' ? 'table' : 'pallet conveyor') : 'belt'}`);
  const nmOf = m => lc(String((m.net && m.net.name) || m.name || '').replace(/^\d+:\s*/, ''));
  const devCall = (m, id) => (id === 'VB1' ? `The ${nmOf(m)} stopped filling: its fill valves stay shut.` : id === 'RIO1' ? `The ${nmOf(m)} froze in the middle of a pallet.` : `The ${nmOf(m)}'s ${m.drv && m.drv[id] && m.drv[id].load === 'M2' ? (m.st === 'accum' ? 'table' : 'pallet conveyor') : 'belt'} stopped.`);
  function faults(M) {
    const out = [];
    for (const m of M || []) {
      const n = m.net; if (!n || n.direct || m.kind === 'utility') continue;
      for (const id of Object.keys(n.dev)) {
        if (!n.devs.includes(id)) continue;
        out.push({ id: `${m.id}-netcable-${id}`, print: 'NET', cell: m.id, level: 2, title: `${id}'s patch cable crushed`,
          call: devCall(m, id),
          hint: `The controller's display scrolls "I/O Fault ${id} #0203 Connection timed out" and ${id}'s NS light flashes red. At the machine switch the port for ${id} has no link light, though the cable is plugged in at both ends: somewhere along it the cable is crushed. Lock out the machine and fit a new patch cable.`,
          fix: { part: 'net:' + id, action: 'cable' }, repairNote: `A new patch cable from the machine switch to ${id}, run clear of the moving parts and tied in.${n.dev[id].mf ? ` The controller major faulted when ${id} went (it is set to): once ${id} is connected again, key switch to PROG and back to RUN.` : ''}`,
          inject(x) { if (x.net) x.net.dmg[id] = true; }, repair(x) { if (x.net) delete x.net.dmg[id]; } });
      }
      for (const id of Object.keys(m.drv || {})) {
        if (m.drv[id].none) continue;
        out.push({ id: `${m.id}-bearing-${id}`, print: 'NET', cell: m.id, level: 3, title: `${id}: F007 Motor Overload, a bearing seizing`,
          call: devCall(m, id),
          hint: `${id} shows F007 Motor Overload. Clear it and it runs a few seconds, then trips again: its current climbs past P033 as soon as it turns. Not the drive and not its setting: something is dragging. Lock out, turn the belt by hand at its drive pulley, and change the bearing that grinds.`,
          fix: { part: 'drv:' + id, action: 'bearing' }, repairNote: `A new drive-end bearing on the belt's pulley shaft; it turns freely by hand now. ${id}'s F007 still wants a ClearFaults (STOP, then START).`,
          inject(x) { const d = x.drv && x.drv[id]; if (d) { d.brg = true; d.brgT = 0; } }, repair(x) { const d = x.drv && x.drv[id]; if (d) { d.brg = false; d.brgT = 0; } } });
      }
    }
    return out;
  }
  // The parts to look at on a shift (faults.js PARTS): each device's patch cable, each drive
  function parts(m) {
    const out = {}, n = m && m.net, V = VFD(); if (!n || n.direct) return out;
    for (const id of Object.keys(n.dev)) {
      if (!n.devs.includes(id)) continue;
      out['net:' + id] = { name: `${id}'s patch cable, from the machine switch to ${devWhat(m, id)}`, actions: [['reseat', 'Unplug it at both ends and plug it back in'], ['cable', 'Fit a new patch cable'], ['module', `Replace ${id}`]],
        look: () => { const locked = m.loto && m.loto.lock && m.loto.power === false;
          return `Plugged in at both ends; the switch port's link light is ${linkOk(n, id) && !n.cut[id] ? 'on' : 'off'}, and ${id}'s NS light is ${nsLed(m, id) || 'off'}.` + (n.dmg[id] ? (locked ? ' Locked out, you run your hand along it: under the guard rail it is flattened, the jacket split where something pinched it.' : ' It runs along the frame under a guard rail; lock out the machine to follow it in there.') : ''); },
        meter: () => [['Switch port link light', linkOk(n, id) ? 'on' : 'off'], [`${id} NS light`, nsLed(m, id) || 'off'], [`${id} connection`, n.conn[id] ? (n.conn[id].st === 'run' ? 'Running' : n.conn[id].st === 'wait' ? 'Connecting' : `Faulted ${hex(n.conn[id].code || 0x0203)}`) : '']] };
    }
    for (const id of Object.keys(m.drv || {})) {
      const d = m.drv[id]; if (d.none || !V) continue;
      out['drv:' + id] = { name: `${devWhat(m, id)}, and its motor and belt`, actions: [['bearing', 'Change the drive-end bearing on the belt\'s pulley'], ['drive', `Replace ${id}`], ['p033', 'Raise P033 Motor OL Current']],
        look: () => { const locked = m.loto && m.loto.lock && m.loto.power === false;
          return `${id}'s keypad: ${V.text(d)}.` + (d.brg ? (locked ? ' Locked out, you turn the pulley by hand: it is stiff and grinds, and the bearing housing at the drive end is hot.' : ' When it runs you hear a low growl at the belt\'s drive end.') : (locked ? ' Locked out, the pulley turns freely by hand.' : '')); },
        meter: () => [[`${id} status`, V.text(d)], ['Motor current while it runs', d.brg ? 'climbs past P033 in a few seconds' : 'steady, under P033']] };
    }
    return out;
  }

  const NET = { SWITCHES, SW_IDS, KINDS, HOWS, SHORT, PRICE, TIMEOUT, RETRY, MAKER_NET, LINE_NET, RIO_POINTS, vbPoints, kindOf, viaTool,
    normIp, ipWhy, ipOk, net24, sameNet, normSw, swOk, swIp, plannedIp, ctxOf, machOf, devsOf, label, normSys, normMach, normDev, keyOf, empty, full,
    makerMach, makers, suggest, graph, domains, powerUp, connect, consumeOpen, checks, commission, pullBench, benchWords, bom,
    normSave, draft, hasDraft, setDraft, installed, testKey, testOf, saveTest, inService, install, uninstall, sameAsDraft, row, attach,
    cablesOf, cableName, pull, plug, pulled, isUp, tick, lineEvents, majorFault, toRun, clearFault, hmiOk, tileOk, inputs, outputs, modStatus, driveInfo, status, nsLed, readout, money, hex,
    netDrives, attachDrives, drives, faults, parts, BRG_S, linkOk };
  P.NET = NET;
  if (typeof module !== 'undefined' && module.exports) module.exports = { NET };
})(typeof window !== 'undefined' ? window : globalThis);
