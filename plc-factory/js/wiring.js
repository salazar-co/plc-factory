/* PLC Factory - the 24 V control wiring behind every machine's prints, and the two-lead meter that reads it.
 * DOM-free: runs in the browser (window.PLCF.wiring) or Node (module.exports) for tests.
 *
 * The circuit is built from each machine's I/O list, the same way the prints are drawn:
 *   PS1 + -> F2 -> wire 200 (+24V to the inputs) -> field device -> field cable, wire L -> X1-n -> panel wire L -> PLC input I:0/k -> DC COM -> 0V
 *   PS1 + -> F3 -> wire 300 -> output card VDC -> output O:0/k -> panel wire L -> X1-n -> field cable, wire L -> coil / valve / lamp -> 0V
 * 3-wire sensors (photo-eyes, proxes) also take their own power: brown to wire 200, blue to 0V; their black wire is the signal.
 * A breakdown changes one part of one loop (a broken wire, a loose screw, a blown fuse, a dead sensor, a failed
 * output, a burnt coil). The PLC, the machine and the meter all read the same circuit, so what you measure is
 * what the PLC sees. */
(function (root) {
  'use strict';
  const P = root.PLCF || {};

  // ---------- Devices from the I/O list (shared with the prints) ----------
  const sortAddr = (a, b) => +a.split('/')[1] - +b.split('/')[1];
  function classifyIn(tag, desc) {
    const d = (desc || '').toLowerCase(), nc = /\bnc\b|fail-safe|on when healthy|on above|on while|when clear/.test(d) && !/\bno\b/.test(d);
    const three = /sensor|scanner|encoder|camera|transmitter/.test(d);
    const r = (kind, pre, o) => Object.assign({ kind, pre, nc: false, wires: three || /^(pe|prx|sr)$/.test(kind) ? 3 : 2 }, o || {});
    if (/from the hmi/.test(d)) return r('hmi', 'HMI', { wires: 0 });
    if (/safety task|safety input card/.test(d)) return r('hmi', 'GLX', { wires: 0, glx: true });
    if (/\by32\b/.test(d)) return r('sfy', 'SR', { fixed: 'SR1', wires: 2 });
    if (/pushbutton/.test(d)) return r('pb', 'PB', { nc: /\bnc\b/.test(d), wires: 2 });
    if (/relay from vfd|vfd healthy/.test(d)) return r('rly', 'VFD1', { fixed: 'VFD1', wires: 2 });
    if (/flame safeguard/.test(d)) return r('rly', 'FSG1', { fixed: 'FSG1', wires: 2 });
    if (/overload/.test(d)) return r('ol', 'OL', { nc: true, wires: 2 });
    if (/handshake relay/.test(d)) return r('rly', 'CR', { ext: 'next machine', wires: 2 });
    if (/^robot/.test(d)) return r('rly', 'ROB', { ext: 'robot controller', wires: 2 });
    if (/camera/.test(d)) return r('pe', 'CAM', { wires: 3 });
    if (/flame scanner/.test(d)) return r('pe', 'FD', { wires: 3 });
    if (/encoder/.test(d)) return r('prx', 'ENC', { wires: 3 });
    if (/photo-eye/.test(d)) return r('pe', 'PE');
    if (/light curtain|safety relay/.test(d)) return r('sr', 'SR');
    if (/limit switch/.test(d)) return r('ls', 'LS');
    if (/prox/.test(d)) return r('prx', 'PRX');
    if (/reed/.test(d)) return r('prx', 'RS');
    if (/pressure|airflow/.test(d)) return r('ps', 'PS');
    if (/vacuum/.test(d)) return r('ps', 'VS');
    if (/level|overflow/.test(d)) return r('fs', 'FS', { nc: /overflow/.test(d) });
    if (/compliance/.test(d)) return r('ls', 'LS');
    return r('ls', 'S', { nc });
  }
  function classifyOut(tag, desc) {
    const d = (desc || '').toLowerCase();
    const vfd = /\(to vfd(\d)/.exec(d);
    if (vfd) return { kind: 'drv', pre: 'VFD' + vfd[1], fixed: 'VFD' + vfd[1], dterm: ((d.match(/terminal (\w+)/) || [])[1] || 'DI').toUpperCase() };
    if (/stack light|light/.test(d) && /light/.test((tag || '').toLowerCase() + d)) return { kind: 'lt', pre: 'LT', color: /green/.test(d) ? 'G' : /amber/.test(d) ? 'A' : /red/.test(d) ? 'R' : 'W' };
    if (/traverse/.test(d)) return { kind: 'cr', pre: 'CR' };
    if (/contactor|motor/.test(d)) return { kind: 'k', pre: 'K' };
    if (/valve|solenoid|lower the head/.test(d)) return { kind: 'sol', pre: 'Y' };
    return { kind: 'cr', pre: 'CR' };
  }
  // Power loads per training cell (motor starters and heaters), for the power sheet
  const LOADS = {
    c1: [{ k: 'K1', ol: 'OL1', load: 'M1', what: 'CONVEYOR MOTOR', rating: '0.75 kW  FLA 4.0 A', out: 'O:0/0' }],
    c2: [{ k: 'K2', ol: 'OL2', load: 'M1', what: 'CONVEYOR MOTOR', rating: '0.55 kW  FLA 1.4 A', out: 'O:0/0' }],
    c3: [{ k: 'K1', ol: 'OL1', load: 'M1', what: 'INFEED CONVEYOR', rating: '0.37 kW', out: 'O:0/0' },
      { k: 'K2', ol: 'OL2', load: 'M2', what: 'PALLET CONVEYOR', rating: '0.75 kW', out: 'O:0/5' },
      { k: 'VFD1', load: 'M3', what: 'GANTRY TRAVERSE', rating: '1.1 kW  VIA DRIVE', drive: true, out: 'O:0/1' }],
    c4: [{ k: 'K1', ol: 'OL1', load: 'M1', what: 'AGITATOR MOTOR', rating: '2.2 kW  FLA 3.4 A', out: 'O:0/2' },
      { k: 'K2', load: 'HTR1', what: 'IMMERSION HEATER', rating: '9 kW', heater: true, out: 'O:0/3' }],
    c5: [{ k: 'VFD1', load: 'M1', what: 'LABELER CONVEYOR', rating: '0.75 kW  VIA DRIVE', drive: true, out: 'O:0/0' }],
    c6: [{ k: 'K1', ol: 'OL1', load: 'M1', what: 'INFEED CONVEYOR', rating: '0.37 kW', out: 'O:0/0' },
      { k: 'K2', ol: 'OL2', load: 'M2', what: 'TUNNEL CONVEYOR', rating: '0.37 kW', out: 'O:0/2' },
      { k: 'K3', load: 'HTR1', what: 'TUNNEL HEATERS', rating: '6 kW', heater: true, out: 'O:0/3' }]
  };
  function devices(m) {
    const io = m.io || {}, ins = Object.keys(io).filter(a => a.startsWith('I:0')).sort(sortAddr), outs = Object.keys(io).filter(a => a.startsWith('O:0')).sort(sortAddr);
    const count = {}, id = pre => pre + (count[pre] = (count[pre] || 0) + 1);
    const loads = LOADS[m.id] || m.loads || [], ols = loads.filter(l => l.ol).map(l => l.ol);
    let olN = 0;
    const I = ins.map((a, i) => {
      // (step 6 Part 4e) an input that comes over your network from a remote I/O block (RIO1) has no wire to this card
      // (step 6 Part 4f) a point can say what it is (cls): UCP-1's relay contacts, switch tops and level switches
      const c = io[a].net ? { kind: 'hmi', pre: io[a].net, fixed: io[a].net, nc: false, wires: 0, net: io[a].net, alias: io[a].alias }
        : io[a].cls ? Object.assign({ nc: false, wires: 2 }, io[a].cls) : classifyIn(io[a].tag, io[a].desc), line = 201 + i;
      const dev = c.fixed || (c.kind === 'ol' ? ols[olN++] || id('OL') : id(c.pre));
      if (c.kind === 'ol') count.OL = Math.max(count.OL || 0, +dev.replace(/\D/g, '') || 1);
      return Object.assign(c, { addr: a, k: +a.split('/')[1], tag: io[a].tag, desc: io[a].desc, line, wire: String(line), term: i + 1, dev });
    });
    const usedK = {};
    const O = outs.map((a, i) => {
      const c = io[a].cls ? Object.assign({}, io[a].cls) : classifyOut(io[a].tag, io[a].desc), line = 301 + i;
      if (io[a].net) Object.assign(c, { net: io[a].net, alias: io[a].alias, fixed: io[a].net }); // (Part 4e) its valve is on the valve bank VB1 now
      const ld = loads.find(l => l.out === a);
      let dev = c.fixed || (ld && !ld.drive ? ld.k : null);
      if (!dev) { if (c.kind === 'k') { let n = 1; while (usedK['K' + n] || loads.some(l => l.k === 'K' + n)) n++; dev = 'K' + n; usedK[dev] = 1; } else dev = id(c.pre); }
      return Object.assign(c, { addr: a, k: +a.split('/')[1], tag: io[a].tag, desc: io[a].desc, line, wire: String(line), term: ins.length + i + 1, dev, load: ld });
    });
    return { I, O, loads };
  }

  // ---------- Electrical values ----------
  const R = { wire: 0.02, cable: 0.6, screw: 0.003, fuse: 0.05, rin: 3300, osw: 0.25, contact: 0.05, pnp: 1.2, sensor: 1800, psu: 0.05, short: 0.15, coilShort: 0.4 };
  const LOAD_R = { k: 96, cr: 1440, sol: 72, lt: 1200, drv: 4700 };
  const LOAD_NAME = { k: 'contactor coil', cr: 'relay coil', sol: 'solenoid coil', lt: 'pilot light', drv: 'drive input' };
  const V_NOM = 24.1, V_LOW = 19.2, V_DIP = 14.8, PULL_IN = 16, SENSOR_MIN = 10;
  const FUSE_A = { F2: 2, F3: 4 };
  // Each input channel switches ON at a slightly different voltage (real cards vary): 14 to 15.6 V
  const inThr = k => 14 + ((k * 7) % 9) * 0.2;

  // ---------- The circuit ----------
  // Node names for the meter. Elements: { id, a, b, kind, r, loop, sw } (sw: device / output switch, conducts only when closed).
  function build(m) {
    const D = devices(m), nodes = {}, els = [], loops = [];
    const N = (id, name, where) => { nodes[id] = { id, name, where }; return id; };
    const E = (id, a, b, kind, r, loop, extra) => { const e = Object.assign({ id, a, b, kind, r, loop }, extra || {}); els.push(e); return e; };
    N('PS+', 'PS1 + terminal (24 V supply out)', 'panel'); N('0V', '0V bus, DC COM (PS1 −)', 'panel');
    N('F2:L', 'F2 line side (top, from PS1 +)', 'panel'); N('200', 'F2 load side (bottom): wire 200, +24V to the inputs', 'panel');
    N('F3:L', 'F3 line side (top, from PS1 +)', 'panel'); N('300', 'F3 load side (bottom): wire 300', 'panel');
    N('VDC', 'Output card VDC terminal (+24V in)', 'panel'); N('COM', 'Input card DC COM terminal', 'panel');
    E('w:F2', 'PS+', 'F2:L', 'wire', R.wire, null, { name: 'wire from PS1 + to F2' });
    E('fuse:F2', 'F2:L', '200', 'fuse', R.fuse, null, { name: 'fuse F2', fuse: 'F2' });
    E('w:F3', 'PS+', 'F3:L', 'wire', R.wire, null, { name: 'wire from PS1 + to F3' });
    E('fuse:F3', 'F3:L', '300', 'fuse', R.fuse, null, { name: 'fuse F3', fuse: 'F3' });
    E('w:VDC', '300', 'VDC', 'wire', R.wire, null, { name: 'wire 300 to the output card VDC' });
    E('w:COM', 'COM', '0V', 'wire', R.wire, null, { name: 'input card DC COM wire' });
    for (const d of D.I) {
      if (!d.wires) { loops.push({ isIn: true, k: d.k, d, hmi: true }); continue; }
      const L = d.line, n = d.term, a = d.addr, lp = { isIn: true, k: d.k, d, els: [], three: d.wires === 3 };
      const dv = d.dev + (d.ext ? ` (in the ${d.ext})` : '');
      const pin = lp.three ? { p: 'pin 1 (brown, +24V)', o: 'pin 4 (black, output)', n: 'pin 3 (blue, 0V)' } : d.kind === 'sfy' ? { p: 'A1 side of the Y32 output (+24V)', o: `Y32 (auxiliary output to the PLC), wire ${L}` } : { p: 'terminal 3 (common, +24V side)', o: `terminal ${d.nc ? '2 (NC)' : '4 (NO)'}, wire ${L}` };
      N(L + ':p', `${dv} ${pin.p}`, 'field'); N(L + ':o', `${dv} ${pin.o}`, 'field');
      N('X' + n + ':f', `X1-${n}: field wire ${L} end (top)`, 'panel'); N('X' + n, `X1-${n} terminal screw`, 'panel');
      N(a + ':w', `Wire ${L} end at the input card (under the ${a} screw)`, 'panel'); N(a, `${a} terminal on the input card`, 'panel');
      const add = e => { lp.els.push(e.id); return e; };
      add(E(`cab:${L}:p`, '200', L + ':p', 'cable', R.cable, lp, { name: lp.three ? `${d.dev} cable, brown wire (+24V)` : `${d.dev} +24V wire (200)`, field: true }));
      if (lp.three) {
        N(L + ':n', `${dv} ${pin.n}`, 'field');
        add(E(`sen:${L}`, L + ':p', L + ':n', 'sensor', R.sensor, lp, { name: `${d.dev} sensor electronics` }));
        add(E(`cab:${L}:n`, L + ':n', '0V', 'cable', R.cable, lp, { name: `${d.dev} cable, blue wire (0V)`, field: true }));
      }
      add(E(`dev:${L}`, L + ':p', L + ':o', 'dsw', lp.three ? R.pnp : R.contact, lp, { name: lp.three ? `${d.dev} output` : `${d.dev} contact`, sw: true }));
      add(E(`cab:${L}:o`, L + ':o', 'X' + n + ':f', 'cable', R.cable, lp, { name: lp.three ? `${d.dev} cable, black wire ${L}` : `field wire ${L}`, field: true }));
      add(E(`scr:X${n}`, 'X' + n + ':f', 'X' + n, 'screw', R.screw, lp, { name: `wire ${L} under the X1-${n} screw` }));
      add(E(`w:${L}`, 'X' + n, a + ':w', 'wire', R.wire, lp, { name: `panel wire ${L} (X1-${n} to ${a})` }));
      add(E(`scr:${a}`, a + ':w', a, 'screw', R.screw, lp, { name: `wire ${L} under the ${a} screw` }));
      add(E(`in:${a}`, a, 'COM', 'rin', R.rin, lp, { name: `input ${a} on the card` }));
      lp.path = ['200', L + ':p', L + ':o', 'X' + n + ':f', 'X' + n, a + ':w', a];
      loops.push(lp);
    }
    for (const d of D.O) {
      if (d.net) continue; // its valve moved to the valve bank: this card point is spare (nothing on its terminal)
      const L = d.line, n = d.term, a = d.addr, lp = { isIn: false, k: d.k, d, els: [] }, ld = d.kind;
      const term = ld === 'lt' ? ['X1', 'X2'] : ld === 'sol' ? ['1', '2'] : ld === 'drv' ? [d.dterm || 'DI', 'DICOM'] : ['A1', 'A2'];
      N(a, `${a} terminal on the output card`, 'panel'); N(a + ':w', `Wire ${L} end at the output card (under the ${a} screw)`, 'panel');
      N('X' + n, `X1-${n} terminal screw`, 'panel'); N('X' + n + ':f', `X1-${n}: field wire ${L} end (top)`, 'panel');
      N(L + ':a', `${d.dev} ${LOAD_NAME[ld]} terminal ${term[0]}`, 'field'); N(L + ':b', `${d.dev} ${LOAD_NAME[ld]} terminal ${term[1]}`, 'field');
      const add = e => { lp.els.push(e.id); return e; };
      add(E(`out:${a}`, 'VDC', a, 'osw', R.osw, lp, { name: `output ${a} on the card`, sw: true }));
      add(E(`scr:${a}`, a, a + ':w', 'screw', R.screw, lp, { name: `wire ${L} under the ${a} screw` }));
      add(E(`w:${L}`, a + ':w', 'X' + n, 'wire', R.wire, lp, { name: `panel wire ${L} (${a} to X1-${n})` }));
      add(E(`scr:X${n}`, 'X' + n, 'X' + n + ':f', 'screw', R.screw, lp, { name: `wire ${L} under the X1-${n} screw` }));
      add(E(`cab:${L}:a`, 'X' + n + ':f', L + ':a', 'cable', R.cable, lp, { name: `field wire ${L} to ${d.dev}`, field: true }));
      add(E(`load:${L}`, L + ':a', L + ':b', 'load', LOAD_R[ld] || 1000, lp, { name: `${d.dev} ${LOAD_NAME[ld] || 'load'}` }));
      add(E(`cab:${L}:b`, L + ':b', '0V', 'cable', R.cable, lp, { name: `${d.dev} return wire to 0V`, field: true }));
      lp.path = ['VDC', a, a + ':w', 'X' + n, 'X' + n + ':f', L + ':a'];
      loops.push(lp);
    }
    const byId = {}; els.forEach(e => { byId[e.id] = e; });
    const wiredIn = {}, hmiIn = {};
    loops.forEach(l => { if (l.isIn) (l.hmi ? hmiIn : wiredIn)[l.k] = true; });
    return { D, nodes, els, byId, loops, wiredIn, hmiIn, inLoops: loops.filter(l => l.isIn && !l.hmi), outLoops: loops.filter(l => !l.isIn) };
  }
  // The circuit for a machine, rebuilt when its I/O list changes (the build bay)
  function net(m) {
    if (m.panel && P.PANEL) return P.PANEL.net(m); // your own panel (step 6 Part 4): your wires, your parts
    const key = (m.layoutRev || 0) + ':' + Object.keys(m.io || {}).join(',');
    if (!m._net || m._netKey !== key) { m._net = build(m); m._netKey = key; flush(m); }
    return m._net;
  }

  // ---------- Fault state (kept on m.elec, next to the older fault flags) ----------
  // m.elec.f2 / f3 (fuses blown), deadOut (output index), flicker (input index, loose sensor connector),
  // short (+24V shorted to 0V in a sensor cable, blows F2), psuLow (supply sags) are still understood.
  // m.elec.cx = { elementId: mode } for everything else: 'open', 'inter' (makes and breaks), 'dead', 'stuck', 'short'.
  function elec(m) { return m.elec || (m.elec = { f2: false, f3: false, deadOut: null, flicker: null, short: false, psuLow: false, dip: 0, fl: 0, flT: 0, shortT: 0, cx: {}, it: {}, fT: {}, v: 0 }); }
  function cx(m) { const e = elec(m); return e.cx || (e.cx = {}); }
  function flush(m) { const e = elec(m); e.v = (e.v || 0) + 1; e.memo = null; }
  function setFault(m, elId, mode) { const c = cx(m); if (mode) c[elId] = mode; else delete c[elId]; flush(m); }
  // Older breakdowns that set a flag on the machine itself, and the part of the circuit each one breaks
  const LEGACY = { stopWire: ['I:0/1', 'plc'], dsWire: ['I:0/7', 'plc'], solBurnt: ['O:0/1', 'load'], coil: ['O:0/1', 'load'] };
  // The element of one loop: x1 (screw on the terminal strip), plc (screw on the card), wire (panel wire), sig (field
  // cable signal wire), plus (+24V wire to the device), blue (0V wire of a 3-wire sensor), dev (contact / sensor
  // output), sen (sensor electronics), in / out (the card channel), feed (field wire to a load), load (coil), ret (return)
  function elId(N, addr, what) {
    const lp = N.loops.find(l => l.d && l.d.addr === addr && !l.hmi); if (!lp) return null;
    const L = lp.d.line, n = lp.d.term;
    return { x1: `scr:X${n}`, plc: `scr:${addr}`, wire: `w:${L}`, sig: `cab:${L}:o`, plus: `cab:${L}:p`, blue: `cab:${L}:n`, dev: `dev:${L}`, sen: `sen:${L}`, in: `in:${addr}`, out: `out:${addr}`, feed: `cab:${L}:a`, load: `load:${L}`, ret: `cab:${L}:b` }[what] || null;
  }
  // The legacy flags in circuit terms (so the old breakdowns read correctly on the meter too)
  function modes(m) {
    const e = elec(m), N = net(m), out = Object.assign({}, e.cx || {}), f = m.sim && m.sim.flt;
    if (f) for (const k in LEGACY) if (f[k]) { const id = elId(N, LEGACY[k][0], LEGACY[k][1]); if (id) out[id] = 'open'; }
    if (e.f2) out['fuse:F2'] = 'open';
    if (e.f3) out['fuse:F3'] = 'open';
    if (e.deadOut != null) { const lp = N.outLoops.find(l => l.k === e.deadOut); if (lp) out['out:' + lp.d.addr] = 'dead'; }
    if (e.flicker != null) { const lp = N.inLoops.find(l => l.k === e.flicker); if (lp) out[`cab:${lp.d.line}:o`] = 'inter'; }
    if (e.short) { const k = e.shortAt != null ? e.shortAt : 2, lp = N.inLoops.find(l => l.k === k) || N.inLoops[0]; if (lp) out[`cab:${lp.d.line}:p`] = 'short'; }
    return out;
  }
  const powered = m => !m.loto || m.loto.power !== false;
  // PS1's output. No control power (FU1 or FU2 blown on the 480 V side, see power.js) means no 24 V at all.
  function psuRaw(m) { const e = elec(m); if (P.power && !P.power.ctrlOK(m)) return 0; return e.psuLow ? (e.dip > 0 ? V_DIP : V_LOW) : V_NOM; }
  // A panel you built (panel.js): its PS1 can be in current limit, below what the supply would give
  function psuV(m) { const v = psuRaw(m); return m.panel && m._pst && m._pst.V < v ? m._pst.V : v; }

  // ---------- Solver: node voltages from conductances (Gaussian elimination) ----------
  // els: [{a, b, g}], fixed: {node: volts}, inject: {node: amps}. Returns {node: volts}; nodes with no path to a fixed node are left out.
  function solve(els, fixed, inject) {
    const parent = {}, find = x => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
    const add = x => { if (parent[x] === undefined) parent[x] = x; };
    for (const e of els) { add(e.a); add(e.b); const ra = find(e.a), rb = find(e.b); if (ra !== rb) parent[ra] = rb; }
    for (const k in fixed) add(k); for (const k in (inject || {})) add(k);
    const live = {}; for (const k in fixed) live[find(k)] = true;
    const idx = {}, list = [];
    for (const x in parent) if (fixed[x] === undefined && live[find(x)]) { idx[x] = list.length; list.push(x); }
    const n = list.length, A = new Array(n), bv = new Float64Array(n);
    for (let i = 0; i < n; i++) A[i] = new Float64Array(n);
    for (const e of els) {
      const ia = idx[e.a], ib = idx[e.b], g = e.g;
      if (ia !== undefined) A[ia][ia] += g; if (ib !== undefined) A[ib][ib] += g;
      if (ia !== undefined && ib !== undefined) { A[ia][ib] -= g; A[ib][ia] -= g; }
      else if (ia !== undefined && fixed[e.b] !== undefined) bv[ia] += g * fixed[e.b];
      else if (ib !== undefined && fixed[e.a] !== undefined) bv[ib] += g * fixed[e.a];
    }
    for (const k in (inject || {})) if (idx[k] !== undefined) bv[idx[k]] += inject[k];
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      if (Math.abs(A[p][c]) < 1e-15) continue;
      if (p !== c) { const t = A[p]; A[p] = A[c]; A[c] = t; const tb = bv[p]; bv[p] = bv[c]; bv[c] = tb; }
      const piv = A[c][c];
      for (let r = c + 1; r < n; r++) { const f = A[r][c] / piv; if (!f) continue; const Ar = A[r], Ac = A[c]; for (let j = c; j < n; j++) Ar[j] -= f * Ac[j]; bv[r] -= f * bv[c]; }
    }
    const V = {}; for (const k in fixed) V[k] = fixed[k];
    const x = new Float64Array(n);
    for (let r = n - 1; r >= 0; r--) { let s = bv[r]; for (let j = r + 1; j < n; j++) s -= A[r][j] * x[j]; x[r] = Math.abs(A[r][r]) < 1e-15 ? 0 : s / A[r][r]; }
    list.forEach((k, i) => { V[k] = x[i]; });
    return V;
  }

  // ---------- Element states right now ----------
  // st: { cmd: output bits, raw: device states (true = the device passes current), inter: element -> open now }
  function conductance(e, mode, closed, interOpen) {
    if (mode === 'open' || mode === 'dead' && e.kind !== 'osw' && e.kind !== 'dsw' || (mode === 'inter' && interOpen)) return 0;
    if (e.sw) { if (mode === 'dead') return 0; if (mode === 'stuck') return 1 / e.r; return closed ? 1 / e.r : 0; }
    if (e.kind === 'load' && mode === 'short') return 1 / R.coilShort;
    return 1 / e.r;
  }
  // Build the solver's element list. sensorsOn: set of loops whose 3-wire sensor is powered enough to switch.
  function stamp(N, M, st, only, sensorsOn, ohms) {
    const list = [];
    const els = only ? only : N.els;
    for (const e of els) {
      const mode = M[e.id];
      let closed = false;
      if (e.kind === 'dsw') { const lp = e.loop, act = !!st.raw[lp.k] !== !!e.inv; closed = !ohms && act && (!lp.three || sensorsOn.has(lp)) || (ohms && !lp.three && act); }
      if (e.kind === 'osw') closed = !ohms && !!st.cmd[e.loop.k];
      if (e.kind === 'sensor' && ohms && mode === 'dead') { /* a dead sensor reads open */ }
      const g = conductance(e, mode, closed, !!(st.inter && st.inter[e.id]));
      if (g > 0) list.push({ a: e.a, b: e.b, g });
      if (mode === 'short' && e.kind === 'cable') list.push({ a: e.b, b: '0V', g: 1 / R.short }); // the crushed end touches 0V
    }
    return list;
  }

  // ---------- What the PLC and the machine see (every scan) ----------
  // Each loop is solved on its own with the buses as fixed points; results are remembered until something changes.
  function busState(m, M) {
    const on = powered(m), V = on ? psuV(m) : null;
    return { V200: on && M['fuse:F2'] !== 'open' && M['w:F2'] !== 'open' ? V : null, VDC: on && M['fuse:F3'] !== 'open' && M['w:F3'] !== 'open' && M['w:VDC'] !== 'open' ? V : null, com: M['w:COM'] !== 'open' };
  }
  // A short signature of every fault flag: when it changes, remembered loop results are thrown away
  function sig(m) {
    const e = elec(m), c = e.cx || {};
    let s = (e.f2 ? 'a' : '') + (e.f3 ? 'b' : '') + (e.deadOut != null ? 'd' + e.deadOut : '') + (e.flicker != null ? 'f' + e.flicker : '') + (e.short ? 's' + (e.shortAt != null ? e.shortAt : '') : '') + (e.psuLow ? 'p' : '') + '|' + e.v;
    for (const k in c) s += k + c[k];
    if (P.power && !P.power.ctrlOK(m)) s += '|noctl';
    const f = m.sim && m.sim.flt; if (f) for (const k in LEGACY) if (f[k]) s += k;
    if (e.memoSig !== s) { e.memoSig = s; e.memo = {}; }
  }
  function loopEval(m, N, M, lp, act, inter, bus) {
    const e = elec(m), memo = e.memo || (e.memo = {});
    const key = lp.d.addr + (act ? 1 : 0) + (inter ? 'i' : '') + '|' + (lp.isIn ? bus.V200 + (bus.com ? 'c' : 'x') : bus.VDC);
    if (memo[key]) return memo[key];
    const only = lp.els.map(id => N.byId[id]);
    const st = { raw: { [lp.k]: act }, cmd: { [lp.k]: act }, inter: inter ? interMap(m, N, M, lp) : null };
    let res;
    if (lp.isIn) {
      if (bus.V200 == null || !bus.com) res = { on: false, I: 0, sensorV: 0 };
      else {
        const fixed = { '200': bus.V200, '0V': 0, COM: 0 }, sOn = new Set();
        let V = solve(stamp(N, M, st, only, sOn), fixed);
        const sensorV = lp.three ? (V[lp.d.line + ':p'] || 0) - (V[lp.d.line + ':n'] || 0) : 0;
        if (lp.three && act && sensorV >= SENSOR_MIN && M['sen:' + lp.d.line] !== 'dead') { sOn.add(lp); V = solve(stamp(N, M, st, only, sOn), fixed); }
        // the card sees the input only if current flows through its input circuit (a dead channel can have 24 V on its screw)
        const vin = V[lp.d.addr] === undefined ? 0 : V[lp.d.addr];
        res = { on: !M['in:' + lp.d.addr] && vin >= inThr(lp.k), I: current(stamp(N, M, st, only, sOn), V, '200'), sensorV };
      }
    } else {
      if (bus.VDC == null) res = { on: false, I: 0 };
      else {
        const V = solve(stamp(N, M, st, only, new Set()), { VDC: bus.VDC, '0V': 0 });
        const va = V[lp.d.line + ':a'], vb = V[lp.d.line + ':b'];
        // a coil pulls in only if current flows through it: an open coil can have 24 V across it and do nothing
        res = { on: va !== undefined && vb !== undefined && (va - vb) >= PULL_IN && !M['load:' + lp.d.line], I: current(stamp(N, M, st, only, new Set()), V, 'VDC') };
      }
    }
    memo[key] = res;
    return res;
  }
  // Current leaving a fixed node through the listed elements
  function current(list, V, node) {
    let I = 0;
    for (const e of list) {
      if (e.a === node && V[e.b] !== undefined) I += (V[node] - V[e.b]) * e.g;
      else if (e.b === node && V[e.a] !== undefined) I += (V[node] - V[e.a]) * e.g;
    }
    return I;
  }
  // Which intermittent parts are open at this moment
  function interMap(m, N, M, lp) {
    const e = elec(m), out = {};
    for (const id of (lp ? lp.els : Object.keys(M))) if (M[id] === 'inter') out[id] = id === `cab:${(N.inLoops.find(l => l.k === e.flicker) || { d: {} }).d.line}:o` && e.flicker != null ? !!e.fl : !!(e.it && e.it[id]);
    return out;
  }
  // Intermittent connections make and break; a shorted cable or coil draws enough to blow its fuse.
  function step(m, dt) {
    const e = elec(m), on = powered(m);
    if (e.psuLow && on) { e.dip -= dt; if (e.dip < -2 - Math.random() * 5) e.dip = 0.25 + Math.random() * 0.3; }
    if (e.flicker != null) { e.flT -= dt; if (e.flT <= 0) { e.fl = !e.fl && Math.random() < 0.5; e.flT = e.fl ? 0.1 + Math.random() * 0.3 : 1.2 + Math.random() * 2.5; } }
    const c = e.cx || {}; e.it = e.it || {}; e.itT = e.itT || {};
    for (const id in c) if (c[id] === 'inter') { e.itT[id] = (e.itT[id] || 0) - dt; if (e.itT[id] <= 0) { e.it[id] = !e.it[id] && Math.random() < 0.5; e.itT[id] = e.it[id] ? 0.1 + Math.random() * 0.3 : 1.2 + Math.random() * 2.5; } }
  }
  // Inputs as the PLC card sees them. raw[k] = the field device passes current (a made contact, a sensor that sees something).
  function inputs(m, raw, dt) {
    if (m.panel && P.PANEL) return P.PANEL.inputs(m, raw, dt);
    const e = elec(m); step(m, dt || 0.01);
    raw = held(m, raw);
    const N = net(m); sig(m);
    const M = modes(m), bus = busState(m, M), live = bus.V200 != null && bus.com;
    const out = raw.map((v, k) => !!v && live && !N.wiredIn[k] ? true : !!v && !!N.hmiIn[k]);
    let I2 = 0;
    for (const lp of N.loops) {
      if (!lp.isIn || lp.hmi) continue;
      const inter = lp.els.some(id => M[id] === 'inter') && Object.values(interMap(m, N, M, lp)).some(Boolean);
      const r = loopEval(m, N, M, lp, !!raw[lp.k], inter, bus);
      out[lp.k] = r.on; I2 += r.I;
    }
    if (!(dt === 0)) fuseHeat(m, 'F2', I2, dt || 0.01);
    return out;
  }
  // Outputs as they reach the field devices
  function outputs(m, cmd, dt) {
    if (m.panel && P.PANEL) return P.PANEL.outputs(m, cmd, dt);
    const N = net(m); sig(m);
    const M = modes(m), bus = busState(m, M);
    const out = cmd.map(() => false);
    let I3 = 0;
    for (const lp of N.outLoops) {
      const inter = lp.els.some(id => M[id] === 'inter') && Object.values(interMap(m, N, M, lp)).some(Boolean);
      const r = loopEval(m, N, M, lp, !!cmd[lp.k] || M['out:' + lp.d.addr] === 'stuck', inter, bus);
      out[lp.k] = r.on; I3 += r.I;
    }
    // outputs not on the I/O list (spares) pass straight through when the bus is alive
    cmd.forEach((v, k) => { if (!N.outLoops.some(l => l.k === k)) out[k] = !!v && bus.VDC != null; });
    if (dt === undefined || dt > 0) fuseHeat(m, 'F3', I3, dt === undefined ? 0.01 : dt);
    return out;
  }
  // A fuse blows when it carries well over its rating for a moment
  function fuseHeat(m, F, I, dt) {
    const e = elec(m), key = F === 'F2' ? 'f2' : 'f3';
    e.fT = e.fT || {};
    if (I > FUSE_A[F] * 1.5) { e.fT[F] = (e.fT[F] || 0) + dt; if (e.fT[F] > 0.3) { e[key] = true; e.fT[F] = 0; flush(m); if (m.sim && m.sim.events) m.sim.events.push(`Bang. Fuse ${F} blew.`); } }
    else e.fT[F] = 0;
  }

  // ---------- The meter ----------
  // State of the whole panel right now, for the meter
  function now(m) {
    const raw = held(m, m.sim && m.sim.inputs ? m.sim.inputs() : []), cmd = m.plc && m.plc.out ? m.plc.out() : [];
    return { raw, cmd };
  }
  // A device the tech is holding by hand (a button pressed, a hand in a photo-eye beam): m.hold = { input index: state }
  function held(m, raw) {
    if (!m.hold) return raw;
    const out = raw.slice(); for (const k in m.hold) out[k] = m.hold[k];
    return out;
  }
  function fullSolve(m, ohms) {
    const N = net(m), M = modes(m), st = now(m); st.inter = interMap(m, N, M);
    const on = powered(m), bus = busState(m, M);
    if (ohms) return { N, M, st, list: stamp(N, M, st, null, new Set(), true) };
    // the supply: an ideal source behind a small internal resistance
    const fixed = { '0V': 0 }, list0 = stamp(N, M, st, null, new Set());
    if (on) { fixed.SRC = psuV(m); list0.push({ a: 'SRC', b: 'PS+', g: 1 / R.psu }); }
    let V = solve(list0, fixed);
    // sensors switch only when they have power
    const sOn = new Set();
    for (const lp of N.inLoops) if (lp.three && st.raw[lp.k] && M['sen:' + lp.d.line] !== 'dead' && M['dev:' + lp.d.line] !== 'dead') {
      const sv = (V[lp.d.line + ':p'] || 0) - (V[lp.d.line + ':n'] || 0);
      if (sv >= SENSOR_MIN) sOn.add(lp);
    }
    if (sOn.size) { const list = stamp(N, M, st, null, sOn); if (on) list.push({ a: 'SRC', b: 'PS+', g: 1 / R.psu }); V = solve(list, fixed); }
    return { N, M, st, V, bus };
  }
  const fmtV = v => (Math.abs(v) < 0.05 ? '0.0' : v.toFixed(1)) + ' V DC';
  function fmtR(r) { if (r === Infinity) return 'OL'; if (r < 10) return r.toFixed(2) + ' Ω'; if (r < 1000) return r.toFixed(1) + ' Ω'; if (r < 1e6) return (r / 1000).toFixed(2) + ' kΩ'; return 'OL'; }
  // Two leads on two points. mode 'V' (DC volts, power on) or 'R' (ohms and continuity, power off only).
  function measure(m, red, black, mode) {
    if (P.safety && red && black) { const r = P.safety.measure(m, red, black, mode); if (r) return r; } // the safety circuit (sf: points)
    if (P.power && red && black) { const r = P.power.measure(m, red, black, mode); if (r) return r; } // the 480 V side, V AC and the clamp
    const N = net(m);
    if (!red || !black) return { text: '- - -', note: 'Put both leads on a point.' };
    if (!N.nodes[red] || !N.nodes[black]) return { text: '- - -', note: 'That point is not on this machine.' };
    const on = powered(m);
    if (mode === 'R') {
      if (on) return { text: 'LIVE', warn: true, note: 'Ohms only with the machine locked out. A live circuit gives a false reading and can blow the meter fuse.' };
      if (red === black) return { text: '0.00 Ω', value: 0, beep: true };
      const { list } = fullSolve(m, true);
      const V = solve(list, { [black]: 0 }, { [red]: 1 });
      const r = V[red] === undefined ? Infinity : V[red];
      return { text: fmtR(r), value: r, beep: r < 10 };
    }
    const { V } = fullSolve(m, false);
    const a = V[red], b = V[black];
    if (a === undefined || b === undefined) return { text: '0.0 V DC', value: 0, floating: true };
    const v = a - b;
    return { text: fmtV(v), value: v };
  }
  // Every point you can put a lead on, grouped the way the panel is laid out
  function points(m) {
    const N = net(m), out = [];
    for (const id in N.nodes) out.push(Object.assign({ loop: null }, N.nodes[id]));
    N.loops.forEach(lp => { if (lp.path) lp.path.forEach(id => { const p = out.find(x => x.id === id); if (p && !p.loop && id !== '200' && id !== 'VDC') p.loop = lp.d.addr; }); });
    return out;
  }
  const pointName = (m, id) => (net(m).nodes[id] || (P.power && P.power.net(m).nodes[id]) || { name: (P.safety && P.safety.pointName(m, id)) || id }).name;
  const inText = t => /^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t;
  const pn = (m, id) => inText(pointName(m, id));
  // The I/O loop a point is on (bus points like 200, 0V or VDC belong to no single loop)
  function loopAt(m, id) {
    if (!id) return null;
    return net(m).loops.find(l => l.path && (l.path.indexOf(id) > 0 || id === l.d.line + ':n' || id === l.d.line + ':b')) || null;
  }

  // ---------- Hints: where to measure next (half-split) ----------
  // Readings the player took (black lead on 0V) are kept on m.elec.taken: { node: volts }.
  function note(m, red, black, mode, value) {
    if (P.power) P.power.note(m, red, black, mode, value);
    if (mode !== 'V' || black !== '0V' || value == null) return;
    const e = elec(m); (e.taken = e.taken || {})[red] = value;
  }
  function loopOf(m, addr) { return net(m).loops.find(l => l.d && l.d.addr === addr && !l.hmi) || null; }
  // Expected voltage along a loop if the wiring were healthy (with the device in its present state)
  function healthy(m, lp) {
    const st = now(m), act = lp.isIn ? !!st.raw[lp.k] : !!st.cmd[lp.k], on = powered(m);
    if (!on) return lp.path.map(() => 0);
    const V = psuV(m);
    if (lp.isIn) return lp.path.map((id, i) => i <= 1 ? V : act ? V : 0);
    return lp.path.map((id, i) => i === 0 ? V : act ? V : 0);
  }
  function nextHint(m, addr) {
    if (P.power && String(addr).startsWith('pw:')) return P.power.nextHint(m, addr);
    if (P.power && powered(m) && !P.power.ctrlOK(m)) return P.power.nextHint(m, 'pw:ctl'); // no control power: start on the 480 V side
    const e = elec(m), taken = e.taken || {}, M = modes(m), bus = busState(m, M), V = psuV(m);
    const lp = loopOf(m, addr);
    if (!lp && addr !== 'psu') return null;
    if (!powered(m)) return { text: 'The power is off, so every point reads 0 V. Voltage checks need the power on. With it locked out, switch to Ω and check wires and parts end to end instead.', at: null };
    // the supply and the fuses first: they feed everything
    if (e.psuLow || addr === 'psu') {
      if (taken['PS+'] === undefined) return { text: 'Start at the source: black lead on PS1 −, red lead on PS1 +. A good 24 V supply reads 23.5 to 24.5 V, steady.', at: 'PS+' };
      if (e.psuLow) return { text: `PS1 reads only ${taken['PS+'].toFixed(1)} V, and it dips lower every few seconds. 24 V cards need about 20 V to work. The supply is failing: lock out and replace PS1.`, at: null };
    }
    const both = (top, bot, F, what) => taken[top] === undefined || taken[bot] === undefined
      ? { text: `Measure both sides of ${F}: its top (from PS1) and its bottom (${what}).`, at: taken[top] === undefined ? top : bot } : null;
    if ((addr === 'psu' || (lp && lp.isIn)) && bus.V200 == null) return both('F2:L', '200', 'F2', 'wire 200, which feeds every input') || { text: 'F2 has 24 V on top and 0 V underneath: it is blown, so every input is dead. A fuse blows for a reason. Lock out, pull it, and check each device\'s +24V wire to 0V on Ω before you put a new one in. Something reading near 0 Ω is shorted.', at: null };
    if ((addr === 'psu' || (lp && !lp.isIn)) && bus.VDC == null) return both('F3:L', '300', 'F3', 'wire 300, which feeds the output card') || { text: 'F3 has 24 V on top and 0 V underneath: it is blown, so no output can work. A shorted coil blows it. Lock out and check each coil on Ω: a good one reads tens or hundreds of Ω, a shorted one almost 0.', at: null };
    if (lp && lp.isIn && !bus.com) return { text: 'Every input has 24 V on its terminal but the card sees none of them: its DC COM wire to 0V is loose. Check the DC COM terminal on the input card.', at: 'COM' };
    if (!lp) return { text: 'PS1 and the fuses look fine.', at: null };
    const path = lp.path, exp = healthy(m, lp), st = now(m);
    const act = lp.isIn ? !!st.raw[lp.k] : !!st.cmd[lp.k], d = lp.d;
    if (!act) {
      if (lp.isIn) return { text: `${d.dev} is not switched on right now, so its output and wire ${d.line} should read 0 V. Check it has power first: ${lp.three ? `its brown wire (pin 1) should read 24 V, and pin 1 to pin 3 (blue) too` : 'its +24V side should read 24 V'}. If it should be on right now and is not, ${d.ext ? `the ${d.ext} is not giving the signal` : `${d.dev} itself is the problem: look at it (lined up? clean? the target close enough?) or replace it`}. Otherwise ${d.kind === 'pb' ? 'press it' : 'operate it'} and follow the 24 V along wire ${d.line}.`, at: d.line + ':p' };
      return { text: `${d.addr} is off right now, so there is nothing to follow. Measure while the program has it on, or force it on from the programming laptop.`, at: null };
    }
    // the last point known good and the first known bad, from the readings so far
    let good = -1, bad = path.length;
    path.forEach((id, i) => { if (taken[id] === undefined) return; const ok = Math.abs(taken[id] - exp[i]) < 3; if (ok && i > good && i < bad) good = i; if (!ok && i < bad) bad = i; });
    if (good === -1 && bad === path.length) { const mid = Math.floor(path.length / 2); return { text: `Black lead on 0V. Start in the middle of the circuit: measure ${pn(m, path[mid])}. If it has 24 V, the fault is after it; if not, it is before it.`, at: path[mid] }; }
    if (bad === 0) return { text: `There is no 24 V at ${pn(m, path[0])} itself. Go back to the supply: PS1, then ${lp.isIn ? 'F2' : 'F3 and wire 300'}.`, at: lp.isIn ? 'F2:L' : 'F3:L' };
    if (bad === path.length && good === path.length - 1) {
      if (lp.isIn) return { text: `The 24 V gets all the way to ${d.addr}, so the wiring is fine. If the PLC still shows ${d.addr} OFF (its LED is off), that input on the card has failed. Lock out and replace the input card.`, at: null };
      const t = { lt: ['X1', 'X2'], sol: ['1', '2'], drv: [d.dterm || 'DI', 'DICOM'] }[d.kind] || ['A1', 'A2'];
      return { text: `24 V reaches ${d.dev} terminal ${t[0]}. Now measure its other terminal, ${t[1]}: it should read 0 V. If it reads 24 V too, the return wire from ${t[1]} to 0V is broken. If it reads 0 V and the ${LOAD_NAME[d.kind] || 'load'} still does nothing, it has failed: lock out and check it on Ω (open = burnt out).`, at: d.line + ':b' };
    }
    if (bad === good + 1) {
      const a = path[good], b2 = path[bad], seg = segment(lp, good);
      return { text: `You have 24 V at ${pn(m, a)} but not at ${pn(m, b2)}. ${seg}`, at: lp.three && good === 1 ? d.line + ':n' : null, between: [a, b2] };
    }
    const lo = good + 1, hi = bad - 1, mid = Math.floor((lo + hi) / 2);
    return { text: `Next, measure ${pn(m, path[mid])} (black lead on 0V). That splits what is left of the circuit in half.`, at: path[mid] };
  }
  // What lies between point i and point i+1 of a loop's path, and how to check it
  function segment(lp, i) {
    const d = lp.d, L = d.line, n = d.term, a = d.addr;
    if (lp.isIn) return [
      `The fault is in the +24V wire from 200 to ${d.dev}. Lock out and check that wire on Ω.`,
      lp.three ? `Between them is the sensor itself. First check it has power: measure from pin 1 (brown) to pin 3 (blue); it should read 24 V. If it does not, the blue 0V wire is open. If it has power and sees the part but its output stays at 0 V, ${d.dev} has failed.` : `Between them is the ${d.dev} contact itself: it is operated but not closing. ${d.ext ? `The contact is in the ${d.ext}.` : `Replace ${d.dev}.`}`,
      `The fault is in ${lp.three ? `the ${d.dev} cable (black wire ${L}) or its connector at the sensor` : `field wire ${L}`}, between the device and X1-${n}. Lock out and check the wire on Ω, and wiggle the connector.`,
      `The field wire is not making contact in X1-${n}: its screw is loose or the wire is not under it. Lock out and re-terminate it.`,
      `The fault is in panel wire ${L} between X1-${n} and the card. Lock out and check it end to end on Ω.`,
      `Wire ${L} has 24 V at its end but the ${a} terminal does not: the wire is loose under the card's screw. Lock out and re-terminate it.`
    ][i] || '';
    return [
      `24 V is on the card's VDC but not on ${a}, while the program has it on: that output on the card has failed. Lock out and replace the output card.`,
      `The ${a} terminal has 24 V but wire ${L} does not: it is loose under the card's screw. Lock out and re-terminate it.`,
      `The fault is in panel wire ${L} between the card and X1-${n}. Lock out and check it on Ω.`,
      `The panel side of X1-${n} has 24 V but the field wire does not: it is loose under its screw. Lock out and re-terminate it.`,
      `The fault is in field wire ${L} between X1-${n} and ${d.dev}. Lock out and check it on Ω.`
    ][i] || '';
  }

  // ---------- Breakdowns in the circuit ----------
  // Causes for one loop. Each: { c: cause id, el: element, mode, level, what (for the repair) }
  function causes(m, lp) {
    const L = lp.d.line, a = lp.d.addr, n = lp.d.term, dv = lp.d.dev;
    if (lp.isIn) {
      const list = [
        { c: 'x1', el: `scr:X${n}`, mode: 'open', level: 1, fix: 'x1', what: `the loose wire ${L} on X1-${n}` },
        { c: 'cable', el: `cab:${L}:o`, mode: 'open', level: 2, fix: 'cable', what: `the broken ${lp.three ? 'cable to ' + dv : 'field wire ' + L}` },
        { c: 'plc', el: `scr:${a}`, mode: 'open', level: 2, fix: 'plc', what: `the loose wire on the ${a} terminal` },
        { c: 'conn', el: `cab:${L}:o`, mode: 'inter', level: 2, fix: 'conn', what: `the loose connector at ${dv}` },
        { c: 'dev', el: lp.three ? `sen:${L}` : `dev:${L}`, mode: 'dead', level: 1, fix: 'dev', what: `the failed ${dv}` },
        { c: 'card', el: `in:${a}`, mode: 'open', level: 3, fix: 'incard', what: `the failed input ${a} on the card` },
        { c: 'short', el: `cab:${L}:p`, mode: 'short', level: 3, fix: 'cable', what: `the crushed ${dv} cable shorting +24V to 0V` }
      ];
      if (lp.three) list.push({ c: 'blue', el: `cab:${L}:n`, mode: 'open', level: 3, fix: 'cable', what: `the broken blue (0V) wire to ${dv}` });
      if (lp.d.ext) return list.filter(x => x.c !== 'dev' && x.c !== 'conn'); // the far end is in another panel
      return list;
    }
    return [
      { c: 'x1', el: `scr:X${n}`, mode: 'open', level: 1, fix: 'x1', what: `the loose wire ${L} on X1-${n}` },
      { c: 'coil', el: `load:${L}`, mode: 'open', level: 1, fix: 'dev', what: `the burnt-out ${dv} ${LOAD_NAME[lp.d.kind]}` },
      { c: 'plc', el: `scr:${a}`, mode: 'open', level: 2, fix: 'plc', what: `the loose wire on the ${a} terminal` },
      { c: 'cable', el: `cab:${L}:a`, mode: 'open', level: 2, fix: 'cable', what: `the broken field wire ${L} to ${dv}` },
      { c: 'ret', el: `cab:${L}:b`, mode: 'open', level: 2, fix: 'cable', what: `the broken return wire from ${dv} to 0V` },
      { c: 'card', el: `out:${a}`, mode: 'dead', level: 3, fix: 'outcard', what: `the failed output ${a} on the card` },
      { c: 'shorted', el: `load:${L}`, mode: 'short', level: 3, fix: 'dev', what: `the shorted ${dv} ${LOAD_NAME[lp.d.kind]}` }
    ].filter(x => !(lp.d.kind === 'drv' && x.c === 'shorted'));
  }
  // Repairs you can do at a point (on a shift, after locking out). Each fixes some causes.
  function repairs(m, at) {
    if (P.power && String(at).startsWith('pw:')) return P.power.repairs(m, at);
    const N = net(m), out = [];
    if (at === '200' || at === 'F2:L') out.push({ id: 'fuse:F2', label: 'Replace fuse F2' });
    if (at === '300' || at === 'F3:L') out.push({ id: 'fuse:F3', label: 'Replace fuse F3' });
    if (at === 'PS+' || at === '0V') out.push({ id: 'psu', label: 'Replace power supply PS1' });
    if (at === 'COM') out.push({ id: 'w:COM', label: 'Tighten the DC COM wire on the input card' });
    if (at === 'VDC') out.push({ id: 'w:VDC', label: 'Tighten wire 300 on the output card VDC terminal' });
    for (const lp of N.loops) {
      if (!lp.path || !lp.path.includes(at) && !(lp.three && at === lp.d.line + ':n') && !(!lp.isIn && at === lp.d.line + ':b')) continue;
      const d = lp.d, L = d.line, n = d.term, a = d.addr;
      if (at === 'X' + n || at === 'X' + n + ':f') out.push({ id: 'x1:' + a, label: `Re-terminate and tighten wire ${L} on X1-${n}` });
      if (at === a || at === a + ':w') { out.push({ id: 'plc:' + a, label: `Re-terminate and tighten wire ${L} on the ${a} screw` }); out.push({ id: lp.isIn ? 'incard' : 'outcard', label: `Replace the ${lp.isIn ? 'input' : 'output'} card` }); }
      if (at === a + ':w' || at === 'X' + n) out.push({ id: 'w:' + a, label: `Replace panel wire ${L} (X1-${n} to ${a})` });
      if (/:(p|o|n|a|b)$/.test(at) || at === 'X' + n + ':f') {
        out.push({ id: 'cable:' + a, label: d.ext ? `Replace the cable from ${d.dev} in the ${d.ext}` : lp.isIn && lp.three ? `Replace the cable to ${d.dev}` : `Replace field wire ${L}${lp.isIn ? '' : ' and its return'} (${d.dev})` });
        if (lp.isIn && !d.ext) { if (lp.three) out.push({ id: 'conn:' + a, label: `Reseat the connector at ${d.dev}` }); out.push({ id: 'dev:' + a, label: `Replace ${d.dev}` }); }
        if (!lp.isIn) out.push({ id: 'dev:' + a, label: d.kind === 'lt' ? `Replace the ${d.dev} lamp` : `Replace the ${d.dev} ${LOAD_NAME[d.kind]}` });
      }
    }
    const seen = {}; return out.filter(r => !seen[r.id] && (seen[r.id] = 1));
  }
  // Do a repair. Returns { fixed: [what was wrong and is now fixed], none: true if nothing was wrong }.
  function repair(m, id) {
    if (P.power && String(id).startsWith('pw-')) return P.power.repair(m, id);
    const e = elec(m), N = net(m), c = cx(m), fixed = [];
    const clear = (el, what) => { if (c[el]) { delete c[el]; fixed.push(what); } };
    if (id === 'fuse:F2') { if (e.f2) { e.f2 = false; fixed.push('fuse F2'); } clear('fuse:F2', 'fuse F2'); }
    if (id === 'fuse:F3') { if (e.f3) { e.f3 = false; fixed.push('fuse F3'); } clear('fuse:F3', 'fuse F3'); }
    if (id === 'psu' && e.psuLow) { e.psuLow = false; fixed.push('power supply PS1'); }
    if (id === 'w:COM' || id === 'w:VDC') clear(id, id === 'w:COM' ? 'the DC COM wire' : 'wire 300');
    const lp = N.loops.find(l => l.d && id.endsWith(':' + l.d.addr) && !l.hmi);
    if (lp) {
      const L = lp.d.line, n = lp.d.term, a = lp.d.addr, kind = id.split(':')[0];
      if (kind === 'x1') clear(`scr:X${n}`, `wire ${L} on X1-${n}`);
      if (kind === 'plc') clear(`scr:${a}`, `wire ${L} on ${a}`);
      if (kind === 'w') clear(`w:${L}`, `panel wire ${L}`);
      if (kind === 'cable') {
        ['p', 'o', 'n', 'a', 'b'].forEach(s => clear(`cab:${L}:${s}`, `the ${lp.d.dev} cable`));
        if (e.short && (e.shortAt != null ? e.shortAt : 2) === lp.k) { e.short = false; fixed.push(`the ${lp.d.dev} cable`); }
        if (e.flicker === lp.k) { e.flicker = null; fixed.push(`the ${lp.d.dev} cable`); }
      }
      if (kind === 'conn') { if (c[`cab:${L}:o`] === 'inter') clear(`cab:${L}:o`, `the ${lp.d.dev} connector`); if (e.flicker === lp.k) { e.flicker = null; fixed.push(`the ${lp.d.dev} connector`); } }
      if (kind === 'dev') { clear(`sen:${L}`, lp.d.dev); clear(`dev:${L}`, lp.d.dev); clear(`load:${L}`, `the ${lp.d.dev} ${LOAD_NAME[lp.d.kind] || ''}`); }
    }
    const f = m.sim && m.sim.flt;
    if (f) for (const k in LEGACY) if (f[k]) {
      const [addr, what] = LEGACY[k], el = elId(N, addr, what), lp2 = N.loops.find(l => l.d && l.d.addr === addr && !l.hmi);
      if (!el || !lp2) continue;
      const kind = id.split(':')[0], mine = id.endsWith(':' + addr);
      if ((what === 'plc' && mine && kind === 'plc') || (what === 'load' && mine && kind === 'dev')) { f[k] = false; fixed.push(what === 'plc' ? `wire ${lp2.d.line} on ${addr}` : `the ${lp2.d.dev} coil`); }
    }
    if (id === 'incard') N.inLoops.forEach(l => clear(`in:${l.d.addr}`, 'the input card'));
    if (id === 'outcard') { N.outLoops.forEach(l => clear(`out:${l.d.addr}`, 'the output card')); if (e.deadOut != null) { e.deadOut = null; fixed.push('the output card'); } }
    flush(m);
    return { fixed: [...new Set(fixed)], none: !fixed.length };
  }
  const has = (m, el) => (cx(m)[el] || null);
  // Break or mend one part of the loop on an I/O point (used by the hand-written breakdowns)
  const breakAt = (m, addr, what, mode) => { const id = elId(net(m), addr, what); if (id) setFault(m, id, mode === undefined ? 'open' : mode); return id; };
  const brokenAt = (m, addr, what) => { const id = elId(net(m), addr, what); return !!(id && modes(m)[id]); };
  // Voltage from a point to 0V right now, as text (for the older part descriptions)
  const volts = (m, node) => measure(m, node, '0V', 'V').text;
  // A point on the loop of an I/O address: pos (+24V at the device), dev (device output / signal), x1, plc, load (load A1)
  function nodeAt(m, addr, what) {
    const lp = net(m).loops.find(l => l.d && l.d.addr === addr && !l.hmi); if (!lp) return null;
    const L = lp.d.line, n = lp.d.term;
    return { pos: L + ':p', dev: L + ':o', x1: 'X' + n, x1f: 'X' + n + ':f', plc: addr, load: L + ':a', ret: L + ':b', neg: L + ':n' }[what] || null;
  }
  function anyFault(m) { return Object.keys(modes(m)).length > 0 || elec(m).psuLow || !!(P.power && P.power.anyFault(m)); }

  // ---------- Breakdown calls made from the circuit (for shifts and practice) ----------
  // Which loops are worth breaking: ones the machine needs while it runs. START and RESET buttons only matter
  // when someone presses them, HMI bits are not wired, and warnings that are normally off would show nothing.
  function worthBreaking(lp) {
    const d = lp.d, t = d.tag || '';
    if (lp.hmi) return false;
    if (lp.isIn) return !(d.kind === 'pb' && !d.nc) && !/LOW$|^BAD$|_LOW_|ALARM/.test(t) && !/spare/i.test(d.desc || '');
    // also left out: outputs whose loss nobody would notice in this model (the oven burner stays lit once it has
    // lit, so the igniter is not needed again; the sand filter backwashes on without its air scour)
    return d.kind !== 'lt' && !/spare/i.test(d.desc || '') && !/^(READY|ALARM|HORN)$|RESET/.test(t) && !/igniter|air scour/i.test(d.desc || '');
  }
  const lower = s => String(s || '').toLowerCase().replace(/_/g, ' ');
  // The device as an operator would name it: the description up to the first comma or colon
  function what(d) {
    const parts = String(d.desc || d.tag).split(/[,:]/), first = lower(parts[0].split('(')[0].trim().replace(/\s+(valve )?solenoid( y\d)?$|\s+contactor( k\d)?( coil)?$|\s+(motor )?enable$/i, ''));
    // a plain device word gets what it watches: "prox switch (head fully up)"
    if (first.split(' ').length <= 2 && parts[1]) { const rest = lower(parts[1].split('(')[0].trim().replace(/^on (when|while|at|above)\s+/i, '')); if (rest) return `${first} (${rest})`; }
    return first;
  }
  // What the operator says on the radio. Every cause on one loop gives the same call: the tech has to find which.
  // UCP-1, the utilities panel: what its screen and the line show with one of its signals lost (null: nobody would notice)
  function utilitySymptom(m, lp) {
    const d = lp.d, t = d.tag || '', from = String(d.fixed || '').split(' ')[0], nm = m.short || m.id;
    if (/^(C\d+|CP\d+)_RUN$/.test(t)) return null; // only a running light on its screen
    if (/^C\d+_FLT$/.test(t)) return `${nm}'s screen shows a ${from} fault, but nothing is wrong with ${from}: its own display shows no fault.`;
    if (/^CP\d+_ALM$/.test(t)) return `${nm}'s screen has an alarm on ${from}, but the pit is nearly empty and ${from}'s own panel shows no alarm.`;
    if (t === 'FILLER_RUN') return `The filler runs out of drink. ${nm} never starts the pump, and its screen shows no alarm.`;
    if (/_AUTO$/.test(t)) return `The filler is waiting for drink. ${t.replace(/_AUTO$/, '').replace(/(\D)(\d)/, '$1-$2')} doesn't start, although its switch is in AUTO.`;
    if (/_RUN$/.test(t)) return `The filler is waiting for drink. ${nm}'s screen says ${from} failed to start.`;
    if (/_ZS[OC]$/.test(t)) return `The filler is waiting for drink. ${nm}'s screen has a valve fault.`;
    if (/^LSL/.test(t)) return `The filler is waiting for drink. ${nm}'s screen says the tank is low, but its level is fine.`;
    if (/^LSH/.test(t)) return `${nm}'s screen has a high level alarm on the tank, but the tank isn't full.`;
    if (!lp.isIn) return `The filler is waiting for drink. ${nm} asks for it, but nothing happens at the ${d.kind === 'sol' ? 'valve' : 'pump'}.`;
    return `${nm}'s screen has an alarm, but nothing looks wrong at the ${what(d)}.`;
  }
  function symptom(m, lp, o) {
    if (m.kind === 'utility') return utilitySymptom(m, lp);
    const d = lp.d, t = d.tag || '', nm = m.short || m.id, its = (o && o.items) || 'parts';
    if (lp.isIn) {
      if (d.kind === 'pb' && d.nc) return `${nm} will not start. The operator says START does nothing at all.`;
      if (d.kind === 'ol') return `${nm} has stopped and will not restart. The operator says nothing looks tripped.`;
      if (d.kind === 'rly' && d.ext === 'next machine') return `${nm} is sitting idle with its amber light on. The next machine says it is ready, but ${nm} will not send it anything.`;
      if (d.kind === 'rly' && d.ext === 'robot controller') return `${nm} is stuck waiting on the robot. The robot pendant says it has done its part.`;
      if (d.kind === 'rly' && d.fixed === 'FSG1') return `${nm} has its burner lit and FSG1 says the flame is proven, but the belt will not move.`;
      if (d.kind === 'rly') return `${nm} has stopped with a drive fault and will not reset, but the drive display looks normal.`;
      if (d.nc || /_OK$|^OK_|GUARD|^LC_|CURTAIN|FLAME/.test(t)) return `${nm} has stopped with its red light on and will not reset. Nothing looks wrong at the machine.`;
      if (d.kind === 'pe' || d.kind === 'sr') return `${nm} is not working right. The operator says it acts as if the ${what(d)} cannot see the ${its}.`;
      return `${nm} is stuck partway through its cycle and just waits. The operator says it looks like it is waiting on the ${what(d)}.`;
    }
    if (d.kind === 'k') return /heat/i.test(d.desc + t) ? `${nm}: the ${what(d)} stays cold, but the machine acts as if it is on.` : `${nm}: the ${what(d)} is not running, but the machine acts as if it is.`;
    if (d.kind === 'drv') return `${nm}: the drive never starts. Its display shows no fault.`;
    if (d.kind === 'sol') return `${nm}: the ${what(d)} never does anything, and the machine is stuck waiting for it.`;
    return `${nm} is stuck: the ${what(d)} never does anything when it should.`;
  }
  // Calls for the two causes that take out a whole fuse: they look different from a single dead signal
  const fuseCall = (m, F) => m.kind === 'utility' && F === 'F2' ? `${m.short || m.id}'s screen is full of alarms at once, and nothing looks wrong at any of them. The electrician changed fuse F2 once already and it blew again.` : F === 'F2' ? `${m.short || m.id} stopped dead: every sensor and button looks dead. The electrician changed fuse F2 once already and it blew again.`
    : `${m.short || m.id} stopped dead: nothing moves and no lights are on. Fuse F3 has blown.`;
  function circuitFaults(m, opts) {
    const N = net(m), out = [];
    for (const lp of N.loops) {
      if (!worthBreaking(lp) || (m.kind === 'utility' && !utilitySymptom(m, lp))) continue;
      for (const c of causes(m, lp)) {
        const d = lp.d, f = {
          id: `${m.id}-${d.addr}-${c.c}`, cell: m.id, level: c.level, circuit: true, print: d.addr, cause: c.c,
          title: `${d.tag}: ${c.what}`, call: c.c === 'short' ? fuseCall(m, 'F2') : c.c === 'shorted' ? fuseCall(m, 'F3') : symptom(m, lp, opts),
          hint: c.c === 'short' ? `F2 is blown and blows again as soon as it is replaced, so something on the input side is shorted to 0V. Lock out, pull the fuse, and check each sensor's +24V wire to 0V on Ω: the shorted one reads almost 0 Ω. ${d.dev}'s cable is the one.`
            : c.c === 'shorted' ? `F3 is blown. It feeds every output. A shorted coil blows it the moment its output turns on. Lock out and measure each coil on Ω: a good one reads tens or hundreds of Ω, the shorted one almost 0 Ω. Try ${d.dev}.`
            : lp.isIn ? `${d.addr} ${d.tag} stays OFF when ${d.dev} should be on. Black lead on 0V, measure along wire ${d.line}: at ${d.dev}, at X1-${d.term}, and at ${d.addr}. Where the 24 V stops, the fault is just before.`
            : `${d.addr} ${d.tag} comes on in the PLC, but ${d.dev} does nothing. Black lead on 0V, measure at ${d.addr}, at X1-${d.term}, and at ${d.dev}, then across the ${LOAD_NAME[d.kind]} itself.`,
          fix: { circuit: true },
          inject(mm) { setFault(mm, c.el, c.mode); if (c.c === 'short' && P.wiring) elec(mm).fT = {}; },
          repair(mm) { setFault(mm, c.el, null); },
          fixed(mm) { const e = elec(mm); return !cx(mm)[c.el] && !(c.c === 'short' && e.f2) && !(c.c === 'shorted' && e.f3); }
        };
        out.push(f);
      }
    }
    return out;
  }

  const api = { loopAt, held, has, cx, breakAt, brokenAt, volts, nodeAt, elId: (m, a, w) => elId(net(m), a, w), LEGACY, devices, classifyIn, classifyOut, LOADS, LOAD_NAME, LOAD_R, R, SENSOR_MIN, flush, net, elec, modes, setFault, psuV, psuRaw, powered, solve, inputs, outputs, step, measure, points, pointName, note, nextHint, loopOf, causes, repairs, repair, anyFault, circuitFaults, worthBreaking, symptom, fmtR, inThr, V: { V_NOM, V_LOW, V_DIP, PULL_IN } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.PLCF = Object.assign(root.PLCF || {}, { wiring: api });
})(typeof window !== 'undefined' ? window : globalThis);
