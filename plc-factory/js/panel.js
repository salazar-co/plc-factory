/* PLC Factory - step 6, Part 4a: your own control panels. DOM-free (the game and the Node tests both load it).
 * For each machine of your line you build its panel (the 24 V supply PS1, the fuses F2 and F3, each sensor's output
 * type, each pushbutton's contact block, the analog channel's set-up) and land every field wire of its I/O on the
 * terminal strip: a 3-wire sensor's brown, blue and black, a contact's two wires, a coil's A1 and A2, the weight
 * transmitter's 4-20 mA loop. The I/O list stays the machine maker's: its program needs its tags on its points (Part 5
 * gives you your own I/O list with your own program).
 * Your wiring becomes a circuit in the same form as wiring.js's, with the same node and element ids, so the meter, the
 * hints, the practice faults and the prints work on it. Each scan the circuit is cut at the 24 V buses (wire 200, the
 * output card's VDC, 0 V) and each piece is solved on its own and remembered, so wrong wiring behaves like the real
 * thing: a sensor with no supply, an output shorted to 0 V, a fuse that blows, a signal on someone else's point, a coil
 * that is always on, a supply in current limit.
 * Exposes PLCF.PANEL: the catalog, devicesOf, terminals, normSys, empty, suggest, keyOf, loadsOf, checks, net, inputs,
 * outputs, ai, checkout, commission, bom, the save helpers (save.factory.panels), row, attach.
 */
(function (root) {
  'use strict';
  const P = root.PLCF || {};
  const W = () => P.wiring, BT = () => P.BOTTLE, MK = () => P.MK, UT = () => P.UTIL;
  // (Part 4f) the panels you can build: one per machine type, and UCP-1 for the utilities
  const isUtil = t => !!UT() && t === UT().TYPE;
  const TYPES = () => (BT() ? BT().KINDS : []).concat(UT() ? [UT().TYPE] : []); // (Part 6d) every kind, the monoblock too
  const V_NOM = 24.1, PULL_IN = 16;

  // ---------- The catalog ----------
  // Rough US list prices, for interest only (no budget). PS1 feeds the controller, its cards and the HMI (BASE_A, always),
  // the sensors and inputs through F2 and the outputs through F3. Above its rating it limits its current: its voltage drops.
  const PSU = {
    p06: { name: 'PS1 24 V DC 0.63 A (15 W)', A: 0.63, price: 60 },
    p13: { name: 'PS1 24 V DC 1.3 A (30 W)', A: 1.3, price: 85 },
    p25: { name: 'PS1 24 V DC 2.5 A (60 W)', A: 2.5, price: 140 },
    p50: { name: 'PS1 24 V DC 5 A (120 W)', A: 5, price: 230 },
    p100: { name: 'PS1 24 V DC 10 A (240 W)', A: 10, price: 390 }
  };
  const PSU_IDS = Object.keys(PSU);
  const FUSES = [0.5, 1, 2, 4, 6, 10];
  const BASE_A = 0.8;                 // the 5069-L320ER controller, its cards and the machine's HMI
  const WIRE_A = { F2: 4, F3: 7 };    // what each fuse protects: the 22 AWG sensor cordsets, the 18 AWG output wiring
  const SPARE = 1.25;                 // size the supply and fuses for everything that can be on at once, plus 25%
  const MAKER = { psu: 'p50', f2: 2, f3: 4 };
  const PRICE = { box: 1450, cpu: 4200, ib16: 390, ob16: 480, if8: 1050, of4: 980, fuse: 24, tb: 2.1, cord: 28, cable: 9 };
  const CPU = 'CompactLogix 5380 controller 5069-L320ER';
  const CARDS = [['Slot 1', '5069-IB16', '16 sinking inputs, 24 V DC'], ['Slot 2', '5069-OB16', '16 sourcing outputs, 24 V DC, 0.5 A each'], ['Slot 3', '5069-IF8', '8 analog inputs, set up per channel']];

  const pad2 = n => String(n).padStart(2, '0');
  const ptOf = a => { let m = /^I:0\/(\d+)$/.exec(a); if (m) return 'Pt' + pad2(m[1]); m = /^O:0\/(\d+)$/.exec(a); if (m) return 'Pt' + pad2(m[1]); m = /^I:1\.(\d+)$/.exec(a); return m ? 'Ch' + pad2(m[1]) : a; };
  const money = v => '$' + Math.round(v).toLocaleString('en-US');
  const fmtA = a => (a < 1 ? String(+a.toFixed(2)) : a < 10 ? String(+a.toFixed(1)) : String(Math.round(a))) + ' A';
  const clone = o => JSON.parse(JSON.stringify(o));

  // ---------- The devices on the maker's I/O list, and the wires each brings to the panel ----------
  const COLOR = { brown: '#8a5a2b', blue: '#2f6fd0', black: '#222', red: '#c62828', dc: '#1f4fa8', ret: '#9db7e8' };
  function wiresOf(d) {
    // (Part 5b) a valve positioner on the OF4: the card drives the loop current out of its + terminal and back on its return
    if (d.aout) return [{ k: '+', name: '+ (signal in)', c: COLOR.red, ok: 'AO' + d.ch }, { k: '-', name: '− (signal return)', c: COLOR.black, ok: 'AR' + d.ch }];
    if (d.analog) return [{ k: '+', name: '+ (loop supply)', c: COLOR.red, ok: '24' }, { k: '-', name: '− (loop out)', c: COLOR.black, ok: 'AI' + d.ch }];
    if (d.isIn) {
      if (d.three) return [{ k: 'p', name: 'brown (+24 V)', c: COLOR.brown, ok: '24' }, { k: 'n', name: 'blue (0 V)', c: COLOR.blue, ok: '0' }, { k: 'o', name: 'black (signal)', c: COLOR.black, ok: 'X' + d.term }];
      if (d.kind === 'sfy') return [{ k: 'p', name: 'Y32 supply (+24 V)', c: COLOR.dc, ok: '24' }, { k: 'o', name: 'Y32 output', c: COLOR.dc, ok: 'X' + d.term }];
      return [{ k: 'p', name: 'contact, +24 V side', c: COLOR.dc, ok: '24' }, { k: 'o', name: 'contact, to the input', c: COLOR.dc, ok: 'X' + d.term }];
    }
    const t = d.kind === 'lt' ? ['X1 (+)', 'X2 (−)'] : d.kind === 'sol' ? ['1', '2'] : ['A1', 'A2'];
    return [{ k: 'a', name: t[0] + ', from the output', c: COLOR.dc, ok: 'X' + d.term }, { k: 'b', name: t[1] + ', to 0 V', c: COLOR.ret, ok: '0' }];
  }
  // What a device is, in words (the build's own description says where it is)
  function what(d) {
    if (d.what0) return d.what0; // (Part 4f) UCP-1's points say what they are
    if (d.analog) return 'Weight transmitter, 2-wire 4-20 mA loop';
    if (d.aout) return 'Valve positioner, 4-20 mA input';
    if (d.net) return d.isIn ? `Plugged into ${d.net} (your network): no wire to this card` : `Its valve is on ${d.net} now (your network): nothing on this terminal`;
    if (d.hmi) return 'Set from the HMI over the network: no wire';
    if (d.none) return 'Nothing on your build does this job: nothing to wire';
    if (d.kind === 'sfy') return 'Safety relay SR1, auxiliary output Y32 (in this panel)';
    if (d.ext) return `Relay contact in the ${d.ext}`;
    if (d.pb) return d.tag === 'STOP_PB' ? 'Stop pushbutton, red' : d.tag === 'START_PB' ? 'Start pushbutton, green' : 'Pushbutton';
    if (d.three) return /camera/i.test(d.desc) ? 'Inspection camera output' : /prox/i.test(d.desc) ? 'Prox switch, 3-wire' : /photo-eye|eye\b/i.test(d.desc) ? 'Photo-eye, 3-wire' : 'Sensor, 3-wire';
    if (d.isIn) return 'Switch contact';
    return { k: 'Contactor coil', cr: 'Relay coil', sol: 'Solenoid valve coil', lt: 'Stack light segment (LED)', drv: 'Drive input' }[d.kind] || 'Coil';
  }
  // Every device of a machine (m.io, m.loads), in the order of the maker's drawing
  function devicesOf(m) {
    const D = W().devices(m), out = [];
    for (const d of D.I) {
      const x = Object.assign({}, d, { isIn: true, hmi: !d.wires, three: d.wires === 3, pb: d.kind === 'pb', what0: d.what || null });
      x.none = !x.hmi && /nothing on your build/i.test(d.desc || '');
      out.push(x);
    }
    for (const d of D.O) out.push(Object.assign({}, d, { isIn: false, none: /nothing on your build/i.test(d.desc || '') || !!d.net, led: d.kind === 'lt', what0: d.what || null }));
    for (const a of Object.keys(m.io || {}).filter(a => /^I:1\.\d+$/.test(a))) {
      const ch = +a.split('.')[1], x = m.io[a];
      out.push({ analog: true, isIn: true, addr: a, ch, tag: x.tag, desc: x.desc, dev: x.dev || 'WT' + (ch + 1), kind: 'ai', what0: x.what || null, zero: x.zero || null, zeroText: x.zeroText || null });
    }
    // (Part 5b) the analog outputs (O:1.x, a 5069-OF4 in slot 4): UCP-1's ice-water valve positioner
    for (const a of Object.keys(m.io || {}).filter(a => /^O:1\.\d+$/.test(a))) {
      const ch = +a.split('.')[1], x = m.io[a];
      out.push({ aout: true, isIn: false, addr: a, ch, tag: x.tag, desc: x.desc, dev: x.dev || 'AO' + ch, kind: 'ao', what0: x.what || null });
    }
    for (const d of out) { d.wl = d.hmi || d.none ? [] : wiresOf(d); d.what = what(d); }
    return out;
  }
  // The terminals on this panel: +24 V and 0 V (a row each), X1-n (prewired to its card point), the IF8's inputs
  function terminals(devs) {
    const t = [{ id: '24', name: '+24 V', note: 'wire 200, after F2' }, { id: '0', name: '0 V', note: 'DC common' }], x = [];
    for (const d of devs) if (!d.analog && !d.aout) x.push(d.hmi ? { id: 'X' + d.term, n: d.term, name: 'X1-' + d.term, note: 'spare', spare: true } : { id: 'X' + d.term, n: d.term, name: 'X1-' + d.term, note: `${ptOf(d.addr)} ${d.tag}`, isIn: d.isIn, addr: d.addr, tag: d.tag, none: !!d.none });
    x.sort((a, b) => a.n - b.n);
    const ai = devs.some(d => d.analog) ? [0, 1, 2, 3, 4, 5, 6, 7].map(k => ({ id: 'AI' + k, name: 'AI' + k, note: 'IF8 Ch' + pad2(k) + ' in', ai: k })) : [];
    // (Part 5b) the OF4's channels: each a current out (+) and its return (−)
    const ao = devs.some(d => d.aout) ? [0, 1, 2, 3].flatMap(k => [{ id: 'AO' + k, name: 'AO' + k, note: 'OF4 Ch' + pad2(k) + ' out (+)', ao: k }, { id: 'AR' + k, name: 'AR' + k, note: 'OF4 Ch' + pad2(k) + ' return (−)', ar: k }]) : [];
    return t.concat(x, ai, ao);
  }
  const termName = (id, devs) => { if (!id) return 'nowhere'; const t = terminals(devs).find(x => x.id === id); return t ? (t.id === '24' || t.id === '0' ? `a ${t.name} terminal` : `${t.name} (${t.note})`) : id; };

  // A machine for the planner, the checkout and the bench: your installed build (or the maker's) with this panel
  function machineFor(f, type, sys) {
    if (isUtil(type)) return { id: 'pn-' + type, st: type, kind: 'utility', pseudo: true, io: UT().ioOf(UT().plan(f)), loads: [], panel: sys || null, loto: { power: true } };
    const b = f && f.installed && f.installed[type] && MK() ? MK().normBuild(f.installed[type], type) : null;
    return { id: 'pn-' + type, st: type, pseudo: true, io: b ? MK().ioFor(b) : BT().ioFor(type), loads: BT().LOADS(type), panel: sys || null, loto: { power: true } };
  }
  const devsFor = (f, type) => devicesOf(machineFor(f, type, null));

  // ---------- The panel you build (saved per machine type) ----------
  //   { v: 1, type, psu: 'p50', f2: 2, f3: 4, ai: { 0: 'mA' }, dev: { PE_FILL: 'pnp', STOP_PB: 'nc' }, w: { 'PE_FILL:o': 'X3' } }
  // (UCP-1's TV-1xx positioner, Part 5b: its wires on 'AOk' and 'ARk', the OF4's channel k; the channels are 4-20 mA)
  // psu, f2, f3 null until you pick them; dev: a sensor's output (pnp | npn), a pushbutton's contact block (no | nc);
  // w: where each wire is landed ('24', '0', 'Xn', 'AIk'), or missing (not landed).
  const TERM_RE = /^(24|0|X\d{1,2}|AI[0-7]|AO[0-3]|AR[0-3])$/;
  // every tag a machine of this type can have, whatever head it has (Part 4b: an inline filler's FILL1..FILL4, IN_GATE...)
  function tagsOf(type) {
    if (isUtil(type)) return { has: t => /^[A-Z][A-Z0-9_]{0,23}$/.test(t) }; // UCP-1's tags follow what is piped
    const ns = MK() && MK().MODELS && MK().MODELS[type] ? MK().MODELS[type].map(h => h.n || 1) : [1], out = new Set();
    for (const n of new Set(ns)) for (const x of Object.values(BT().ioFor(type, n))) out.add(x.tag);
    return out;
  }
  function normSys(p, type) {
    type = type || (p && p.type);
    if (!TYPES().includes(type)) return null;
    const tags = tagsOf(type);
    const o = { v: 1, type, psu: null, f2: null, f3: null, ai: {}, dev: {}, w: {} };
    if (p && typeof p === 'object') {
      if (PSU[p.psu]) o.psu = p.psu;
      if (FUSES.includes(+p.f2)) o.f2 = +p.f2;
      if (FUSES.includes(+p.f3)) o.f3 = +p.f3;
      if (p.ai && typeof p.ai === 'object') for (const k of Object.keys(p.ai).sort()) if (/^[0-7]$/.test(k) && (p.ai[k] === 'mA' || p.ai[k] === 'V')) o.ai[k] = p.ai[k];
      if (p.dev && typeof p.dev === 'object') for (const t of Object.keys(p.dev).sort()) if (tags.has(t) && ['pnp', 'npn', 'no', 'nc'].includes(p.dev[t])) o.dev[t] = p.dev[t];
      if (p.w && typeof p.w === 'object') for (const key of Object.keys(p.w).sort()) {
        const i = key.lastIndexOf(':'), t = key.slice(0, i), k = key.slice(i + 1), v = String(p.w[key]);
        if (tags.has(t) && /^[pnoab+-]$/.test(k) && TERM_RE.test(v)) o.w[key] = v;
      }
    }
    return o;
  }
  const empty = type => normSys({}, type);
  const keyOf = sys => JSON.stringify(normSys(sys));
  // A sensor's output and a pushbutton's contact block, as you chose them (a new sensor is PNP, a new button NO)
  const choiceOf = (sys, d) => (sys && sys.dev[d.tag]) || (d.pb ? 'no' : 'pnp');
  const aiCfg = (sys, k) => (sys && sys.ai[k]) || 'mA';
  // The machine maker's drawing: its parts, every wire where the prints put it
  function suggest(f, type) {
    const o = { psu: MAKER.psu, f2: MAKER.f2, f3: MAKER.f3, ai: {}, dev: {}, w: {} };
    for (const d of devsFor(f, type)) {
      if (d.three) o.dev[d.tag] = 'pnp';
      if (d.pb) o.dev[d.tag] = d.nc ? 'nc' : 'no';
      if (d.analog) o.ai[d.ch] = 'mA';
      for (const w of d.wl) o.w[d.tag + ':' + w.k] = w.ok;
    }
    return normSys(o, type);
  }

  // ---------- Loads: what the supply and the fuses carry with everything on ----------
  function loadsOf(devs) {
    const R = W().R, LR = W().LOAD_R; let f2 = 0, f3 = 0;
    const parts = [];
    for (const d of devs) {
      if (d.analog) { f2 += 0.02; parts.push([d.dev, 0.02, 'F2']); continue; }
      if (d.hmi || d.none || d.aout) continue;
      if (d.isIn) { const a = V_NOM / R.rin + (d.three ? V_NOM / R.sensor : 0); f2 += a; }
      else { const a = V_NOM / (LR[d.kind] || 1000); f3 += a; parts.push([d.dev, a, 'F3']); }
    }
    return { f2, f3, base: BASE_A, total: f2 + f3 + BASE_A, parts };
  }

  // ---------- Checks: what you can see by looking at the panel ----------
  function checks(f, type, sys) {
    sys = normSys(sys, type);
    const devs = devsFor(f, type), L = loadsOf(devs), out = [];
    const add = (id, pass, text) => out.push({ id, pass, text });
    const S = PSU[sys.psu];
    if (!S) add('psu', false, 'Pick a 24 V supply for PS1.');
    else add('psu', S.A >= L.total * SPARE, S.A >= L.total * SPARE ? `PS1 ${fmtA(S.A)} carries the ${fmtA(L.total)} this panel can draw at once (the controller, cards and HMI ${fmtA(BASE_A)}, the inputs ${fmtA(L.f2)}, the outputs ${fmtA(L.f3)}) with room to spare.`
      : `PS1 ${fmtA(S.A)} is too small: with every output on the panel draws ${fmtA(L.total)} (the controller, cards and HMI ${fmtA(BASE_A)}, the inputs ${fmtA(L.f2)}, the outputs ${fmtA(L.f3)}). Size it for that plus 25%: at least ${fmtA(L.total * SPARE)}.`);
    for (const [F, load, what, wire] of [['F2', L.f2, 'the sensors and inputs', '22 AWG sensor cordsets'], ['F3', L.f3, 'the outputs', '18 AWG output wiring']]) {
      const r = sys[F.toLowerCase()];
      if (!r) { add(F.toLowerCase(), false, `Pick a fuse for ${F} (${what}).`); continue; }
      const big = r > WIRE_A[F], small = r < load * SPARE;
      add(F.toLowerCase(), !big && !small, big ? `${F} ${fmtA(r)} is bigger than the ${wire} can carry (${fmtA(WIRE_A[F])}): a crushed cable would burn before the fuse blows. Use ${fmtA(WIRE_A[F])} or less.`
        : small ? `${F} ${fmtA(r)} is too small for ${what}: they draw ${fmtA(load)} with everything on, so it needs at least ${fmtA(load * SPARE)}.`
          : `${F} ${fmtA(r)} carries ${what} (${fmtA(load)}) and protects the ${wire} (${fmtA(WIRE_A[F])}).`);
    }
    const loose = [];
    for (const d of devs) for (const w of d.wl) if (!sys.w[d.tag + ':' + w.k]) loose.push(`${d.dev} ${w.name.split(' (')[0].split(',')[0]} (${d.tag})`);
    const nw = devs.reduce((s, d) => s + d.wl.length, 0);
    add('wired', !loose.length, !loose.length ? `All ${nw} wires are landed.` : `${loose.length} of ${nw} wires not landed yet: ${loose.slice(0, 6).join(', ')}${loose.length > 6 ? ', ...' : ''}.`);
    // two signal wires under one screw of X1 or one analog input: you can see that by looking
    const on = {};
    for (const d of devs) for (const w of d.wl) { const t = sys.w[d.tag + ':' + w.k]; if (t && t !== '24' && t !== '0') (on[t] = on[t] || []).push(`${d.dev} ${w.name.split(' (')[0].split(',')[0]}`); }
    const dbl = Object.keys(on).filter(t => on[t].length > 1);
    add('share', !dbl.length, !dbl.length ? 'One wire under each X1 screw.' : dbl.map(t => `${termName(t, devs)} has ${on[t].length} wires under its screw: ${on[t].join(' and ')}.`).join(' '));
    // (Part 4f) UCP-1: its spot by MSB-1 has to be clear (and a note when its cards are full)
    if (isUtil(type)) out.push(...UT().checks(f));
    return out;
  }

  // ---------- The circuit from your wiring (same ids as wiring.js) ----------
  const FIXED = new Set(['PS+', 'F2:L', '200', 'F3:L', '300', 'VDC', '0V', 'COM']);
  function build(m) {
    const w = W(), R = w.R, LR = w.LOAD_R, sys = m.panel, devs = devicesOf(m), nodes = {}, els = [], loops = [];
    const N = (id, name, where) => { if (!nodes[id]) nodes[id] = { id, name, where }; return id; };
    const E = (id, a, b, kind, r, loop, extra) => { const e = Object.assign({ id, a, b, kind, r, loop }, extra || {}); els.push(e); return e; };
    N('PS+', 'PS1 + terminal (24 V supply out)', 'panel'); N('0V', '0V bus, DC COM (PS1 −)', 'panel');
    N('F2:L', 'F2 line side (top, from PS1 +)', 'panel'); N('200', 'F2 load side (bottom): wire 200, +24V to the inputs', 'panel');
    N('F3:L', 'F3 line side (top, from PS1 +)', 'panel'); N('300', 'F3 load side (bottom): wire 300', 'panel');
    N('VDC', 'Output card VDC terminal (+24V in)', 'panel'); N('COM', 'Input card DC COM terminal', 'panel');
    E('w:F2', 'PS+', 'F2:L', 'wire', R.wire, null, { name: 'wire from PS1 + to F2', bus: true });
    E('fuse:F2', 'F2:L', '200', 'fuse', R.fuse, null, { name: 'fuse F2', fuse: 'F2', bus: true });
    E('w:F3', 'PS+', 'F3:L', 'wire', R.wire, null, { name: 'wire from PS1 + to F3', bus: true });
    E('fuse:F3', 'F3:L', '300', 'fuse', R.fuse, null, { name: 'fuse F3', fuse: 'F3', bus: true });
    E('w:VDC', '300', 'VDC', 'wire', R.wire, null, { name: 'wire 300 to the output card VDC', bus: true });
    E('w:COM', 'COM', '0V', 'wire', R.wire, null, { name: 'input card DC COM wire', bus: true });
    // the panel shop's side: each X1 terminal prewired to its card point. A point whose job has no device on your
    // build ("none") keeps its terminal and passes its signal straight through, as the maker's panel does.
    const loopOf = {}, pass = [];
    for (const d of devs) {
      if (d.analog || d.aout) continue;
      if (d.hmi) { loops.push({ isIn: true, k: d.k, d, hmi: true }); continue; }
      const L = d.line, n = d.term, a = d.addr, lp = { isIn: d.isIn, k: d.k, d, els: [], three: !!d.three };
      const add = e => { lp.els.push(e.id); return e; };
      N('X' + n + ':f', `X1-${n}: field wire ${L} end (top)`, 'panel'); N('X' + n, `X1-${n} terminal screw`, 'panel');
      if (d.isIn) {
        N(a + ':w', `Wire ${L} end at the input card (under the ${a} screw)`, 'panel'); N(a, `${a} terminal on the input card`, 'panel');
        add(E(`scr:X${n}`, 'X' + n + ':f', 'X' + n, 'screw', R.screw, lp, { name: `wire ${L} under the X1-${n} screw` }));
        add(E(`w:${L}`, 'X' + n, a + ':w', 'wire', R.wire, lp, { name: `panel wire ${L} (X1-${n} to ${a})` }));
        add(E(`scr:${a}`, a + ':w', a, 'screw', R.screw, lp, { name: `wire ${L} under the ${a} screw` }));
        add(E(`in:${a}`, a, 'COM', 'rin', R.rin, lp, { name: `input ${a} on the card` }));
        lp.path = ['200', L + ':p', L + ':o', 'X' + n + ':f', 'X' + n, a + ':w', a];
      } else {
        N(a, `${a} terminal on the output card`, 'panel'); N(a + ':w', `Wire ${L} end at the output card (under the ${a} screw)`, 'panel');
        add(E(`out:${a}`, 'VDC', a, 'osw', R.osw, lp, { name: `output ${a} on the card`, sw: true }));
        add(E(`scr:${a}`, a, a + ':w', 'screw', R.screw, lp, { name: `wire ${L} under the ${a} screw` }));
        add(E(`w:${L}`, a + ':w', 'X' + n, 'wire', R.wire, lp, { name: `panel wire ${L} (${a} to X1-${n})` }));
        add(E(`scr:X${n}`, 'X' + n, 'X' + n + ':f', 'screw', R.screw, lp, { name: `wire ${L} under the X1-${n} screw` }));
        lp.path = ['VDC', a, a + ':w', 'X' + n, 'X' + n + ':f', L + ':a'];
      }
      if (d.none) { lp.none = true; pass.push(lp); } else { loops.push(lp); loopOf[d.tag] = lp; }
    }
    // the field devices, with their cables to wherever you landed them
    const end = (d, wk, wn) => {
      const t = sys.w[d.tag + ':' + wk];
      if (t === '24') return '200';
      if (t === '0') return '0V';
      if (t && /^X\d+$/.test(t) && nodes[t + ':f']) return t + ':f';
      return N(`${d.line}:${wk}~`, `${d.dev} ${wn} wire, its loose end${t && /^AI/.test(t) ? ' (on ' + t + ', an analog input)' : ''}`, 'field');
    };
    for (const d of devs) {
      if (d.analog || d.aout || d.hmi || d.none) continue;
      const lp = loopOf[d.tag], L = d.line, add = e => { lp.els.push(e.id); return e; }, wn = k => d.wl.find(x => x.k === k).name.split(' (')[0].split(',')[0];
      const dv = d.dev + (d.ext ? ` (in the ${d.ext})` : '');
      if (d.isIn) {
        const ch = choiceOf(sys, d), npn = d.three && ch === 'npn';
        const pin = d.three ? { p: 'pin 1 (brown, +24V)', o: 'pin 4 (black, output)' } : d.kind === 'sfy' ? { p: 'A1 side of the Y32 output (+24V)', o: `Y32 (auxiliary output to the PLC), wire ${L}` }
          : d.pb ? (ch === 'nc' ? { p: 'NC contact block terminal 1', o: `NC contact block terminal 2, wire ${L}` } : { p: 'NO contact block terminal 3', o: `NO contact block terminal 4, wire ${L}` })
            : { p: 'terminal 3 (common, +24V side)', o: `terminal ${d.nc ? '2 (NC)' : '4 (NO)'}, wire ${L}` };
        N(L + ':p', `${dv} ${pin.p}`, 'field');
        N(L + ':o', `${dv} ${pin.o}`, 'field');
        add(E(`cab:${L}:p`, end(d, 'p', wn('p')), L + ':p', 'cable', R.cable, lp, { name: d.three ? `${d.dev} cable, brown wire (+24V)` : `${d.dev} +24V wire`, field: true }));
        if (d.three) {
          N(L + ':n', `${dv} pin 3 (blue, 0V)`, 'field');
          add(E(`sen:${L}`, L + ':p', L + ':n', 'sensor', R.sensor, lp, { name: `${d.dev} sensor electronics` }));
          add(E(`cab:${L}:n`, L + ':n', end(d, 'n', wn('n')), 'cable', R.cable, lp, { name: `${d.dev} cable, blue wire (0V)`, field: true }));
        }
        add(E(`dev:${L}`, npn ? L + ':o' : L + ':p', npn ? L + ':n' : L + ':o', 'dsw', d.three ? R.pnp : R.contact, lp,
          { name: d.three ? `${d.dev} output (${npn ? 'NPN' : 'PNP'})` : `${d.dev} contact`, sw: true, inv: !!d.pb && (choiceOf(sys, d) === 'nc') !== !!d.nc, npn }));
        add(E(`cab:${L}:o`, L + ':o', end(d, 'o', wn('o')), 'cable', R.cable, lp, { name: d.three ? `${d.dev} cable, black wire ${L}` : `field wire ${L}`, field: true }));
      } else {
        const t = d.kind === 'lt' ? ['X1', 'X2'] : d.kind === 'sol' ? ['1', '2'] : ['A1', 'A2'];
        N(L + ':a', `${d.dev} ${W().LOAD_NAME[d.kind] || 'load'} terminal ${t[0]}`, 'field'); N(L + ':b', `${d.dev} ${W().LOAD_NAME[d.kind] || 'load'} terminal ${t[1]}`, 'field');
        add(E(`cab:${L}:a`, end(d, 'a', wn('a')), L + ':a', 'cable', R.cable, lp, { name: `field wire ${L} to ${d.dev}`, field: true }));
        add(E(`load:${L}`, L + ':a', L + ':b', 'load', LR[d.kind] || 1000, lp, { name: `${d.dev} ${W().LOAD_NAME[d.kind] || 'load'}`, led: d.kind === 'lt' }));
        add(E(`cab:${L}:b`, L + ':b', end(d, 'b', wn('b')), 'cable', R.cable, lp, { name: `${d.dev} return wire to 0V`, field: true }));
      }
    }
    const byId = {}; els.forEach(e => { byId[e.id] = e; });
    const wiredIn = {}, hmiIn = {};
    loops.forEach(l => { if (l.isIn) (l.hmi ? hmiIn : wiredIn)[l.k] = true; });
    // the pieces: everything joined by parts other than the bus wiring, cut at the buses
    const par = {}, find = x => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
    for (const id in nodes) if (!FIXED.has(id)) par[id] = id;
    for (const e of els) if (!e.bus && !FIXED.has(e.a) && !FIXED.has(e.b)) { const a = find(e.a), b = find(e.b); if (a !== b) par[a] = b; }
    const byRoot = {}, comps = [];
    for (const e of els) {
      if (e.bus) continue;
      const n = !FIXED.has(e.a) ? e.a : !FIXED.has(e.b) ? e.b : null; if (n == null) continue;
      const r = find(n);
      let c = byRoot[r]; if (!c) { c = byRoot[r] = { i: comps.length, els: [], sw: [], ins: [], loads: [], sens: [], leds: [], inter: [] }; comps.push(c); }
      c.els.push(e);
      if (e.sw) c.sw.push(e);
      if (e.kind === 'rin') c.ins.push({ a: e.a, k: e.loop.k });
      if (e.kind === 'load') { c.loads.push(e); if (e.led) c.leds.push(e); }
      if (e.kind === 'sensor') c.sens.push(e.loop);
    }
    return { D: w.devices(m), devs, nodes, els, byId, loops, pass, wiredIn, hmiIn, inLoops: loops.filter(l => l.isIn && !l.hmi), outLoops: loops.filter(l => !l.isIn), comps, panel: true };
  }
  // The circuit of a machine with your panel: rebuilt when its panel or its I/O list is replaced (attach, the bench)
  function net(m) {
    if (!m._cnet || m._cnetSys !== m.panel || m._cnetIo !== m.io) { m._cnet = build(m); m._cnetSys = m.panel; m._cnetIo = m.io; m._pst = null; W().flush(m); }
    return m._cnet;
  }

  // ---------- Solving it, piece by piece, every scan ----------
  function pst(m) { return m._pst || (m._pst = { V: V_NOM, raw: [], cmd: [], memo: {}, n: 0, sig: '', ft: { F2: [0, 0], F3: [0, 0] }, vMin: V_NOM, ccT: 0, t: 0, blown: [], I: 0 }); }
  // The fault modes, plus the parts you haven't fitted: an empty fuse holder is an open circuit
  function modesOf(m) {
    const M = W().modes(m), sys = m.panel;
    if (sys && !sys.f2) M['fuse:F2'] = 'open';
    if (sys && !sys.f3) M['fuse:F3'] = 'open';
    return M;
  }
  // The buses: wire 200 after F2, VDC after F3, the input card's COM. No PS1 fitted, no 24 V.
  function busOf(m, M) {
    const w = W(), v = w.powered(m) && m.panel && m.panel.psu ? w.psuV(m) : 0, on = v > 0;
    return { V200: on && M['fuse:F2'] !== 'open' && M['w:F2'] !== 'open' ? v : null, VDC: on && M['fuse:F3'] !== 'open' && M['w:F3'] !== 'open' && M['w:VDC'] !== 'open' ? v : null, com: M['w:COM'] !== 'open' };
  }
  function cond(e, mode, closed, interOpen, blocked) {
    const R = W().R;
    if (mode === 'open' || (mode === 'dead' && e.kind !== 'osw' && e.kind !== 'dsw') || (mode === 'inter' && interOpen)) return 0;
    if (e.sw) { if (mode === 'dead') return 0; if (mode === 'stuck') return 1 / e.r; return closed ? 1 / e.r : 0; }
    if (e.kind === 'load' && mode === 'short') return 1 / R.coilShort;
    if (blocked) return 0;
    return 1 / e.r;
  }
  // One piece of the circuit, solved with the buses held at their voltages; remembered by its switch states
  function evalComp(m, c, M, raw, cmd, bus, inter) {
    const st = pst(m), w = W();
    let key = c.i + ':';
    for (const e of c.sw) key += e.kind === 'osw' ? (cmd[e.loop.k] ? 1 : 0) : (!!raw[e.loop.k] !== !!e.inv ? 1 : 0);
    for (const lp of c.sens) key += raw[lp.k] ? 's' : 'z';
    for (const e of c.els) if (M[e.id] === 'inter') key += inter[e.id] ? 'o' : 'c';
    key += '|' + (bus.V200 == null ? '-' : bus.V200.toFixed(1)) + '|' + (bus.VDC == null ? '-' : bus.VDC.toFixed(1)) + (bus.com ? 'c' : 'x');
    const hit = st.memo[key]; if (hit) return hit;
    const fixed = { '0V': 0, '200': bus.V200 == null ? 0 : bus.V200, VDC: bus.VDC == null ? 0 : bus.VDC };
    if (bus.com) fixed.COM = 0;
    const sOn = new Set(), blocked = new Set();
    const closedOf = e => e.kind === 'dsw' ? (!!raw[e.loop.k] !== !!e.inv) && (!e.loop.three || sOn.has(e.loop)) : e.kind === 'osw' ? !!cmd[e.loop.k] : false;
    const list = () => {
      const out = [];
      for (const e of c.els) {
        const g = cond(e, M[e.id], closedOf(e), !!inter[e.id], blocked.has(e.id));
        if (g > 0) out.push({ a: e.a, b: e.b, g });
        if (M[e.id] === 'short' && e.kind === 'cable') out.push({ a: e.b, b: '0V', g: 1 / w.R.short }); // the crushed end touches 0V
      }
      return out;
    };
    let V = w.solve(list(), fixed);
    const sv = lp => (V[lp.d.line + ':p'] || 0) - (V[lp.d.line + ':n'] || 0);
    // a 3-wire sensor switches only with enough supply across its brown and blue
    for (const lp of c.sens) if (raw[lp.k] && M['sen:' + lp.d.line] !== 'dead' && M['dev:' + lp.d.line] !== 'dead' && sv(lp) >= w.SENSOR_MIN) sOn.add(lp);
    if (sOn.size) V = w.solve(list(), fixed);
    // an LED segment wired backwards passes no current
    for (const e of c.leds) if ((V[e.a] || 0) - (V[e.b] || 0) < -0.5) blocked.add(e.id);
    if (blocked.size) V = w.solve(list(), fixed);
    const r = { inBits: {}, devOn: {}, I200: 0, IVDC: 0, lit: {}, pw: {}, sv: {} };
    // the card sees an input only if current flows through its input circuit
    for (const x of c.ins) r.inBits[x.k] = bus.com && !M['in:' + x.a] && V[x.a] !== undefined && V[x.a] >= w.inThr(x.k);
    // a coil pulls in only if current flows through it (an LED only forwards)
    for (const e of c.loads) {
      const va = V[e.a], vb = V[e.b], dv = va === undefined || vb === undefined ? 0 : va - vb;
      r.devOn[e.loop.k] = !M[e.id] && (e.led ? dv >= PULL_IN && !blocked.has(e.id) : Math.abs(dv) >= PULL_IN);
    }
    for (const lp of c.sens) { const v = sv(lp); r.sv[lp.k] = Math.round(v * 10) / 10; r.pw[lp.k] = v >= w.SENSOR_MIN && M['sen:' + lp.d.line] !== 'dead'; r.lit[lp.k] = sOn.has(lp); }
    // what this piece draws from wire 200 and from VDC
    for (const e of c.els) {
      const g = cond(e, M[e.id], closedOf(e), !!inter[e.id], blocked.has(e.id));
      if (g) for (const [bn, k] of [['200', 'I200'], ['VDC', 'IVDC']]) {
        if (e.a === bn && V[e.b] !== undefined) r[k] += (fixed[bn] - V[e.b]) * g;
        else if (e.b === bn && V[e.a] !== undefined) r[k] += (fixed[bn] - V[e.a]) * g;
      }
      if (M[e.id] === 'short' && e.kind === 'cable') { if (e.b === '200') r.I200 += fixed['200'] / w.R.short; if (e.b === 'VDC') r.IVDC += fixed.VDC / w.R.short; }
    }
    if (++st.n > 6000) { st.memo = {}; st.n = 0; }
    st.memo[key] = r;
    return r;
  }
  function sigOf(m, M) { const e = W().elec(m); let s = String(e.v || 0) + (e.psuLow ? 'p' : ''); for (const k of Object.keys(M).sort()) s += k + M[k]; return s; }
  // Which intermittent parts are open at this moment (the old loose-connector flag flickers on its own clock)
  function interOf(m, N, M) {
    const e = W().elec(m), out = {}, fl = e.flicker != null ? N.inLoops.find(l => l.k === e.flicker) : null, flId = fl ? `cab:${fl.d.line}:o` : null;
    for (const id in M) if (M[id] === 'inter') out[id] = id === flId ? !!e.fl : !!(e.it && e.it[id]);
    return out;
  }
  function evalAll(m, raw, cmd) {
    const N = net(m), M = modesOf(m), st = pst(m), sg = sigOf(m, M);
    if (st.sig !== sg) { st.sig = sg; st.memo = {}; st.n = 0; st.lastKey = null; }
    const bus = busOf(m, M), inter = interOf(m, N, M);
    // most scans nothing changed since the last call: same answer
    let key = '';
    for (let k = 0; k < raw.length; k++) key += raw[k] ? 1 : 0;
    key += '|'; for (let k = 0; k < cmd.length; k++) key += cmd[k] ? 1 : 0;
    key += '|' + bus.V200 + '|' + bus.VDC + bus.com; for (const id in inter) key += inter[id] ? 'o' : 'c';
    if (st.lastKey === key) return st.lastRes;
    const out = { inBits: {}, devOn: {}, I200: 0, IVDC: 0, lit: {}, pw: {}, sv: {}, bus };
    for (const c of N.comps) {
      const r = evalComp(m, c, M, raw, cmd, bus, inter);
      Object.assign(out.inBits, r.inBits); Object.assign(out.lit, r.lit); Object.assign(out.pw, r.pw); Object.assign(out.sv, r.sv);
      for (const k in r.devOn) out.devOn[k] = out.devOn[k] || r.devOn[k];
      out.I200 += r.I200; out.IVDC += r.IVDC;
    }
    st.lastKey = key; st.lastRes = out;
    return out;
  }
  // Inputs as the card sees them (by card point). raw: the field devices by the maker's points (true = passes current,
  // the way the maker's drawing has them: a stop button's NC contact passes current until it is pressed)
  function inputs(m, raw, dt) {
    const w = W(); w.step(m, dt || 0.01);
    raw = w.held(m, raw || []);
    const st = pst(m); st.raw = raw.slice();
    const N = net(m), r = evalAll(m, st.raw, st.cmd), live = r.bus.V200 != null && r.bus.com, out = [], known = {};
    for (let k = 0; k < Math.max(16, raw.length); k++) out.push(false);
    for (const lp of N.loops) if (lp.isIn) { known[lp.k] = 1; out[lp.k] = lp.hmi ? !!raw[lp.k] : !!r.inBits[lp.k]; }
    for (const lp of N.pass) if (lp.isIn) { known[lp.k] = 1; out[lp.k] = (!!raw[lp.k] && live) || !!r.inBits[lp.k]; }
    for (let k = 0; k < out.length; k++) if (!known[k]) out[k] = !!raw[k] && live; // spare points
    st.last = r;
    return out;
  }
  // Outputs as they reach the devices (by the maker's points): a device works when its coil gets 16 V or more
  function outputs(m, cmd, dt) {
    const st = pst(m); st.cmd = (cmd || []).slice();
    const N = net(m), r = evalAll(m, st.raw, st.cmd), vdc = r.bus.VDC != null, out = st.cmd.map(() => false), known = {};
    for (const lp of N.outLoops) { known[lp.k] = 1; out[lp.k] = !!r.devOn[lp.k]; }
    for (const lp of N.pass) if (!lp.isIn) { known[lp.k] = 1; out[lp.k] = !!st.cmd[lp.k] && vdc; }
    st.cmd.forEach((v, k) => { if (!known[k]) out[k] = !!v && vdc; });
    if (dt === undefined || dt > 0) supply(m, r, dt === undefined ? 0.01 : dt);
    st.last = r;
    return out;
  }
  // PS1 and the fuses. PS1 holds 24 V up to its rating, then limits its current: its voltage falls to what the load
  // lets through at that current. A fuse blows at 1.5 x its rating within 0.3 s, at 1.1 x within 10 s.
  function supply(m, r, dt) {
    const st = pst(m), sys = m.panel, w = W(), e = w.elec(m), Vs = w.powered(m) && sys.psu ? w.psuRaw(m) : 0;
    st.t += dt;
    for (const [F, I, key] of [['F2', r.I200, 'f2'], ['F3', r.IVDC, 'f3']]) {
      const rating = sys[key], t = st.ft[F];
      if (e[key] || !rating) { t[0] = t[1] = 0; continue; }
      t[0] = I > rating * 1.5 ? t[0] + dt : 0;
      t[1] = I > rating * 1.1 ? t[1] + dt : Math.max(0, t[1] - dt);
      if (t[0] > 0.3 || t[1] > 10) {
        e[key] = true; t[0] = t[1] = 0; w.flush(m); st.blown.push({ F, I: Math.round(I * 100) / 100, t: Math.round(st.t * 10) / 10 });
        if (m.sim && m.sim.events) m.sim.events.push(`Bang. Fuse ${F} blew.`);
      }
    }
    if (Vs <= 0) { st.V = V_NOM; st.I = 0; return; }
    const A = PSU[sys.psu].A, Vbus = Math.min(Vs, st.V), I = (r.I200 || 0) + (r.IVDC || 0) + BASE_A * Vbus / V_NOM;
    st.I = I;
    if (I <= 1e-9) { st.V = Vs; return; }
    // the load as a resistance; at the rated current it lets through A x R volts
    const nv = Math.max(0.1, Math.min(Vs, Math.round(A * (Vbus / I) * 10) / 10));
    if (nv < Vs - 0.05) st.ccT += dt;
    st.V = nv; st.vMin = Math.min(st.vMin, nv);
  }
  // The analog loop: the transmitter needs +24 V on its + and its − on a current input; the IF8 channel reads it there
  function ai(m, ma) {
    const sys = m.panel; if (!sys) return ma;
    const N = net(m), out = [0, 0, 0, 0, 0, 0, 0, 0], bus = busOf(m, modesOf(m));
    for (const d of N.devs) if (d.analog) {
      const p = sys.w[d.tag + ':+'], q = sys.w[d.tag + ':-'];
      if (p !== '24' || !/^AI[0-7]$/.test(q || '') || bus.V200 == null || bus.V200 < 12) continue;
      const k = +q.slice(2);
      out[k] = aiCfg(sys, k) === 'V' ? 10.5 : (+ma[d.ch] || 0);
    }
    return out;
  }

  // (Part 5b) The analog output loop: the OF4 channel's current goes out of AOk, through the positioner's + to −, and back
  // on ARk. Returns what each positioner gets, by its own channel (O:1.ch), in % of 4-20 mA: 0 with no loop.
  function ao(m, AO) {
    const sys = m.panel, out = [0, 0, 0, 0]; if (!sys) return (AO || out).slice(0, 4);
    for (const d of devicesOf(m)) if (d.aout) {
      const p = sys.w[d.tag + ':+'], q = sys.w[d.tag + ':-'];
      if (!/^AO[0-3]$/.test(p || '') || q !== 'AR' + p.slice(2)) continue;
      out[d.ch] = Math.max(0, Math.min(100, +(AO || [])[+p.slice(2)] || 0));
    }
    return out;
  }
  const maOf = pct => 4 + 0.16 * pct;
  // (Part 5b) the output card channel a positioner's loop is closed on (+ on AOk and − on ARk), or -1. The
  // integrator's panel is wired by the drawing.
  function aoOn(m, d) {
    const sys = m.panel; if (!sys) return d.ch;
    const p = sys.w[d.tag + ':+'], q = sys.w[d.tag + ':-'];
    return /^AO[0-3]$/.test(p || '') && q === 'AR' + p.slice(2) ? +p.slice(2) : -1;
  }

  // ---------- Why a device misbehaves: its wires and parts against the maker's drawing ----------
  function diag(sys, d, devs) {
    const why = [], get = k => sys.w[d.tag + ':' + k], wn = w => w.name.split(' (')[0].split(',')[0];
    if (d.three && get('p') === '0' && get('n') === '24') why.push(`${d.dev}'s brown and blue wires are swapped: the sensor gets its supply the wrong way round and stays dead.`);
    else if (d.analog && get('+') && get('-') && get('+') === 'AI' + d.ch && get('-') === '24') why.push(`${d.dev}'s two wires are the wrong way round: no current can flow round the loop (0 mA).`);
    else if (d.aout && get('+') && get('-') && /^AR/.test(get('+')) && /^AO/.test(get('-'))) why.push(`${d.dev}'s two wires are the wrong way round: the positioner only passes current from + to −, so it gets 0 mA and the valve stays shut (air to open).`);
    else if (d.aout && /^AO[0-3]$/.test(get('+') || '') && /^AR[0-3]$/.test(get('-') || '') && get('+').slice(2) !== get('-').slice(2)) why.push(`${d.dev}'s + is on ${get('+')} but its − on ${get('-')}: a channel's current only comes back on its own return, so no loop is made.`);
    else if (d.led && get('a') === '0' && get('b') === 'X' + d.term) why.push(`${d.dev}'s two wires are the wrong way round: an LED segment only lights with + on its X1 terminal.`);
    else for (const w of d.wl) {
      const t = get(w.k);
      if (!t) why.push(`${d.dev}'s ${wn(w)} wire is not landed.`);
      else if (t !== w.ok) why.push(`${d.dev}'s ${wn(w)} wire is on ${termName(t, devs)}; the drawing puts it on ${termName(w.ok, devs)}.`);
    }
    const ch = choiceOf(sys, d);
    if (d.three && ch === 'npn') why.push(`${d.dev} is an NPN sensor: it switches its black wire to 0 V, but the 5069-IB16 is a sinking card that needs current pushed into it. Use the PNP version.`);
    if (d.pb && (ch === 'nc') !== !!d.nc) why.push(d.nc ? `${d.tag} has a NO contact block. A stop button needs NC: closed until it is pressed, so a broken wire stops the machine too.` : `${d.tag} has a NC contact block: its contact is closed until it is pressed, so the PLC sees it pressed all the time. A start button needs NO.`);
    if (d.analog) { const q = get('-'), k = q && /^AI/.test(q) ? +q.slice(2) : null; if (k !== null && aiCfg(sys, k) === 'V') why.push(`IF8 Ch${pad2(k)} is set up for 0-10 V, but the transmitter sends 4-20 mA. On a voltage input the loop can't flow: the card reads about 10.5 V, and the program takes that as 10.5 mA.`); }
    // someone else's wire on this device's terminals
    for (const w of d.wl) {
      if (w.ok === '24' || w.ok === '0') continue;
      for (const o of devs) if (o !== d) for (const x of o.wl) if (sys.w[o.tag + ':' + x.k] === w.ok) why.push(`${o.dev}'s ${wn(x)} wire (${o.tag}) is on ${termName(w.ok, devs)} too, ${d.tag}'s terminal.`);
    }
    return why;
  }

  // ---------- The I/O checkout: each device on its own, the way a commissioning tech does it ----------
  // At rest: no button pressed, no sensor seeing anything, the safety circuit made (SR1's Y32 on), every output off.
  const restRaw = d => (d.pb ? !!d.nc : d.kind === 'sfy' || !!d.rest); // (Part 4f) rest: a fail-safe contact, made at rest
  const opRaw = d => !restRaw(d);
  function opText(d) {
    if (d.op) return d.op; // (Part 4f) UCP-1's points say how they are worked
    if (d.pb) return 'Pressed';
    if (d.kind === 'sfy') return 'E-stop pressed (SR1 drops out)';
    if (d.ext) return `The relay in the ${d.ext} pulled in`;
    if (d.three) return /camera/i.test(d.desc) ? (d.tag === 'BAD' ? 'The camera calls a bottle bad' : 'A bottle in front of the camera') : /prox/i.test(d.desc) ? 'Target at its face' : /level|hopper|magazine|chute/i.test(d.desc) ? 'Sees product' : 'Beam blocked (a bottle in front)';
    return 'Operated';
  }
  function checkout(f, type, sys) {
    sys = normSys(sys, type);
    const m = machineFor(f, type, sys), N = net(m), devs = N.devs, D = devs.filter(d => !d.analog && !d.aout && !d.hmi && !d.none);
    const ins = D.filter(d => d.isIn), outs = D.filter(d => !d.isIn), zero = new Array(16).fill(false);
    const rest = new Array(16).fill(false); for (const d of ins) rest[d.k] = restRaw(d);
    const blownNow = () => { const e = W().elec(m); return e.f2 ? 'F2' : e.f3 ? 'F3' : null; };
    const run = (raw, cmd, n) => { let bits, dv; for (let i = 0; i < n; i++) { bits = inputs(m, raw, 0.01); dv = outputs(m, cmd, 0.01); } return { bits, dv, last: pst(m).last }; };
    const tags = {}; for (const d of devs) if (!d.analog && !d.aout) tags[d.k + (d.isIn ? 'i' : 'o')] = d;
    const nameIn = k => { const d = tags[k + 'i']; return d ? `${d.tag} (Pt${pad2(k)})` : `spare input Pt${pad2(k)}`; };
    const nameOut = k => { const d = tags[k + 'o']; return d ? `${d.dev} (${d.tag})` : `spare output Pt${pad2(k)}`; };
    const res = { rows: [], power: null, pass: false, vMin: V_NOM };
    const missing = !sys.psu ? 'There is no PS1 in the panel: nothing has 24 V.' : !sys.f2 ? 'F2\'s fuse holder is empty: no 24 V gets to wire 200, so every sensor and input is dead.' : !sys.f3 ? 'F3\'s fuse holder is empty: no 24 V gets to the output card, so no output can switch anything.' : null;
    if (missing) {
      res.power = { ok: false, text: missing, why: [] };
      res.rows = D.map(d => ({ tag: d.tag, dev: d.dev, isIn: d.isIn, ok: null, text: `Not checked: ${!sys.psu ? 'pick PS1' : 'put a fuse in ' + (!sys.f2 ? 'F2' : 'F3')} first.`, why: [] }));
      return res;
    }
    const r0 = run(rest, zero, 50);
    let fb = blownNow();
    if (fb) {
      res.power = { ok: false, text: `Bang: ${fb} blew as soon as the panel was switched on.`, why: shortWhy(sys, devs, fb, rest) };
      res.rows = D.map(d => ({ tag: d.tag, dev: d.dev, isIn: d.isIn, ok: null, text: `Not checked: ${fb} is blown.`, why: [] }));
      return res;
    }
    const V0 = pst(m).V;
    res.power = { ok: V0 > V_NOM - 0.5, text: V0 > V_NOM - 0.5 ? `Switched on: PS1 ${V0.toFixed(1)} V, no fuse blew.` : `Switched on: PS1 only gives ${V0.toFixed(1)} V at rest: it is in current limit.`, why: V0 > V_NOM - 0.5 ? [] : [`PS1 is rated ${fmtA(PSU[sys.psu].A)}, but the panel draws more than that with every output off (the controller, its cards and the HMI alone take ${fmtA(BASE_A)}).`] };
    const bits0 = r0.bits, dv0 = r0.dv;
    let stop = null;
    for (const d of ins) {
      if (stop) { res.rows.push({ tag: d.tag, dev: d.dev, isIn: true, ok: null, text: `Not checked: ${stop} is blown.`, why: [] }); continue; }
      const raw = rest.slice(); raw[d.k] = opRaw(d);
      const r1 = run(raw, zero, 50); fb = blownNow();
      const op = opText(d), want0 = restRaw(d), want1 = opRaw(d), row = { tag: d.tag, dev: d.dev, isIn: true, op, why: [] };
      const changed = []; for (let k = 0; k < 16; k++) if (!!r1.bits[k] !== !!bits0[k]) changed.push(k);
      const others = changed.filter(k => k !== d.k), moved = [];
      for (let k = 0; k < 16; k++) if (!!r1.dv[k] !== !!dv0[k] && tags[k + 'o']) moved.push(k);
      const restOK = !!bits0[d.k] === want0, opOK = !!r1.bits[d.k] === want1;
      const light = d.three ? (r1.last.lit[d.k] ? ' Its light came on.' : r1.last.pw[d.k] ? ' Its light stayed off.' : ` Its light stayed off: it has ${Math.max(0, r1.last.sv[d.k] || 0).toFixed(1)} V across brown and blue.`) : '';
      if (fb) { row.ok = false; row.text = `${op}: bang, ${fb} blew.`; stop = fb; row.why = shortWhy(sys, devs, fb, raw); res.rows.push(row); continue; }
      row.ok = restOK && opOK && !others.length && !moved.length;
      const onOff = v => (v ? 'ON' : 'OFF');
      if (row.ok) row.text = `${op}: ${d.tag} (Pt${pad2(d.k)}) went ${onOff(want1)}, nothing else changed.${light}`;
      else {
        const t = [];
        if (!restOK) t.push(`At rest the PLC already shows ${d.tag} ${onOff(!!bits0[d.k])}${d.pb ? ` (as if ${bits0[d.k] === !d.nc ? 'pressed' : 'released'})` : ''}.`);
        if (!changed.length) t.push(`${op}: the PLC saw no change.`);
        else if (!changed.includes(d.k)) t.push(`${op}: the PLC saw ${others.map(nameIn).join(' and ')} change instead.`);
        else { if (!opOK) t.push(`${op}: ${d.tag} went ${onOff(!!r1.bits[d.k])}.`); if (others.length) t.push(`${others.map(nameIn).join(' and ')} changed too.`); }
        if (moved.length) t.push(`${moved.map(nameOut).join(' and ')} ${moved.some(k => r1.dv[k]) ? 'came on' : 'went off'} with it, with every output off.`);
        row.text = t.join(' ') + light;
        row.why = diag(sys, d, devs);
        if (!row.why.length && r1.last.bus.V200 != null && r1.last.bus.V200 < 20) row.why.push(`PS1 is in current limit: the 24 V is down to ${r1.last.bus.V200.toFixed(1)} V.`);
      }
      res.rows.push(row);
      run(rest, zero, 30);
    }
    for (const d of outs) {
      if (stop) { res.rows.push({ tag: d.tag, dev: d.dev, isIn: false, ok: null, text: `Not checked: ${stop} is blown.`, why: [] }); continue; }
      const cmd = zero.slice(); cmd[d.k] = true;
      const r1 = run(rest, cmd, 50); fb = blownNow();
      const row = { tag: d.tag, dev: d.dev, isIn: false, op: `Forced ${d.tag} on`, why: [] };
      if (fb) { row.ok = false; row.text = `Forced ${d.tag} on: bang, ${fb} blew.`; stop = fb; row.why = shortWhy(sys, devs, fb, rest, cmd); res.rows.push(row); continue; }
      const onNow = []; for (let k = 0; k < 16; k++) if (r1.dv[k]) onNow.push(k);
      const restOn = []; for (let k = 0; k < 16; k++) if (dv0[k]) restOn.push(k);
      const moved = onNow.filter(k => !restOn.includes(k));
      const verb = d.kind === 'lt' ? 'lit' : d.kind === 'sol' ? 'switched' : 'pulled in';
      row.ok = !!r1.dv[d.k] && moved.length === 1 && !restOn.length;
      if (row.ok) row.text = `Forced ${d.tag} on: ${d.dev} ${verb}, nothing else moved.`;
      else {
        const t = [];
        if (restOn.includes(d.k)) t.push(`${d.dev} is on even with every output off.`);
        if (!r1.dv[d.k]) t.push(`Forced ${d.tag} on: ${moved.length ? moved.filter(k => k !== d.k).map(nameOut).join(' and ') + ' came on instead' : 'nothing moved'}.`);
        else if (moved.filter(k => k !== d.k).length) t.push(`Forced ${d.tag} on: ${d.dev} ${verb}, and ${moved.filter(k => k !== d.k).map(nameOut).join(' and ')} too.`);
        else if (!restOn.includes(d.k) && restOn.length) t.push(`Forced ${d.tag} on: ${d.dev} ${verb}, but ${restOn.map(nameOut).join(' and ')} ${restOn.length > 1 ? 'are' : 'is'} on with every output off.`);
        row.text = t.join(' ');
        row.why = diag(sys, d, devs);
        for (const k of restOn) if (k !== d.k && tags[k + 'o']) row.why.push(...diag(sys, tags[k + 'o'], devs).filter(x => !row.why.includes(x)));
        if (!row.why.length && r1.last.bus.VDC != null && r1.last.bus.VDC < PULL_IN + 1) row.why.push(`PS1 is in current limit: the 24 V is down to ${r1.last.bus.VDC.toFixed(1)} V, too little to pull a coil in.`);
      }
      res.rows.push(row);
      run(rest, zero, 30);
    }
    // the weight transmitter: the empty scale should read its zero (4 mA) on the channel the program reads
    for (const d of devs.filter(x => x.analog)) {
      if (stop) { res.rows.push({ tag: d.tag, dev: d.dev, isIn: true, ok: null, text: `Not checked: ${stop} is blown.`, why: [] }); continue; }
      const ma = [], want = 4; for (let k = 0; k < 8; k++) ma.push(0); ma[d.ch] = want;
      const z = d.zero || 'Empty scale', got = ai(m, ma), row = { tag: d.tag, dev: d.dev, isIn: true, op: z, why: [] };
      const on = got.map((v, k) => (v ? k : -1)).filter(k => k >= 0);
      row.ok = Math.abs(got[d.ch] - want) < 0.01 && on.length === 1;
      row.text = row.ok ? `${z}: Ch${pad2(d.ch)} reads 4.00 mA, ${d.zeroText || 'the scale\'s zero'}.` : `${z}: Ch${pad2(d.ch)} reads ${(got[d.ch] || 0).toFixed(2)}${aiCfg(sys, d.ch) === 'V' ? ' (in volts)' : ' mA'}${got[d.ch] === 0 ? ', an open loop' : ''}${on.filter(k => k !== d.ch).length ? `; Ch${pad2(on.find(k => k !== d.ch))} has the loop instead` : ''}.`;
      if (!row.ok) row.why = diag(sys, d, devs);
      res.rows.push(row);
    }
    // (Part 5b) each valve positioner: its channel at 50 % should put 12 mA through it, and the valve half open
    for (const d of devs.filter(x => x.aout)) {
      const cmd = [0, 0, 0, 0]; cmd[d.ch] = 50;
      const got = ao(m, cmd), row = { tag: d.tag, dev: d.dev, isIn: false, op: `Ch${pad2(d.ch)} forced to 50 %`, why: [] };
      const p = sys.w[d.tag + ':+'], q = sys.w[d.tag + ':-'], on = /^AO[0-3]$/.test(p || '') && q === 'AR' + p.slice(2) ? +p.slice(2) : null;
      row.ok = Math.abs(got[d.ch] - 50) < 0.01;
      row.text = row.ok ? `Ch${pad2(d.ch)} forced to 50 %: ${maOf(50).toFixed(2)} mA through ${d.dev}'s positioner, the valve strokes to half open.`
        : on !== null && on !== d.ch ? `Ch${pad2(d.ch)} forced to 50 %: ${d.dev}'s positioner is on Ch${pad2(on)}, which sits at ${maOf(0).toFixed(2)} mA, so the valve stays shut.`
          : `Ch${pad2(d.ch)} forced to 50 %: ${d.dev}'s positioner gets 0 mA (no loop), and the valve stays shut.`;
      if (!row.ok) row.why = diag(sys, d, devs);
      res.rows.push(row);
    }
    res.vMin = pst(m).vMin;
    res.pass = res.power.ok && res.rows.every(r => r.ok === true);
    return res;
  }
  // What blew the fuse: the wires that join +24 V and 0 V through next to nothing
  function shortWhy(sys, devs, F, raw, cmd) {
    const why = [];
    for (const d of devs) {
      if (d.analog || d.aout) continue;
      const g = k => sys.w[d.tag + ':' + k];
      if (d.isIn && !d.three && d.wl.length) { const a = g('p'), b = g('o'); if ((a === '24' && b === '0') || (a === '0' && b === '24')) why.push(`${d.dev}'s two wires are on +24 V and 0 V: ${d.pb ? 'its contact' : 'the contact'} joins them straight together${d.pb && restRaw(d) !== (choiceOf(sys, d) === 'no') ? ' when it closes' : ''}.`); }
      if (d.isIn && d.three) { const o = g('o'); if (o === '24' || o === '0') why.push(`${d.dev}'s black (output) wire is on ${o === '24' ? '+24 V' : '0 V'}: it shorts the sensor's output.`); }
      if (!d.isIn) { const a = g('a'), b = g('b'); if ((a === '24' && b === '0') || (a === '0' && b === '24')) why.push(`${d.dev} is wired straight across +24 V and 0 V.`); else if (a && /^X/.test(a) && b && /^X/.test(b)) why.push(`${d.dev}'s two wires are both on X1 terminals.`); else if (a === '0' && b && /^X/.test(b)) why.push(`${d.dev}'s A1 and A2 are swapped.`); }
    }
    if (!why.length) why.push(`Something joins ${F === 'F2' ? 'wire 200 (+24 V after F2)' : 'an output'} to 0 V. Look for a wire on the wrong side of a contact or a coil.`);
    return why;
  }

  // ---------- The whole test: the checks, the checkout, then the bench run with the maker's program through your wiring ----------
  // (the bench machine is your build on the line, or the machine maker's if you haven't put one in)
  function buildFor(f, type) { const b = f && f.installed && f.installed[type] && MK().normBuild(f.installed[type], type); return b || MK().makerBuild(type); }
  function commission(f, type, sys, opts) {
    sys = normSys(sys, type);
    // (Part 4f) UCP-1: its spot by MSB-1 has to be clear, and the integrator's program runs on its bench through your wiring
    if (isUtil(type)) {
      const ck = checks(f, type, sys), co = checkout(f, type, sys), runs = co.pass ? [UT().benchRun(f, sys, opts)] : [];
      const pass = ck.every(c => c.pass !== false) && co.pass && runs.length === 1 && runs[0].pass;
      return { pass, checks: ck, checkout: co, runs, key: testKey(f, type, sys), at: Date.now() };
    }
    const ck = checks(f, type, sys), co = checkout(f, type, sys), runs = [];
    const b = buildFor(f, type), sizes = type === 'palletizer' ? MK().sizesOf(f).slice(0, 1) : MK().sizesOf(f);
    if (co.pass) for (const sz of sizes) { const r = MK().benchRun(b, sz, Object.assign({}, opts || {}, { panel: sys })); runs.push(r); if (!r.pass) break; }
    const pass = ck.every(c => c.pass !== false) && co.pass && runs.length === sizes.length && runs.every(r => r.pass);
    return { pass, checks: ck, checkout: co, runs, key: testKey(f, type, sys), at: Date.now() };
  }
  // The bench's machine (machinekit.js benchRun): your build with this panel, and what the run did to the supply and fuses
  function benchMachine(b, sys) { return { id: 'pb-' + b.type, st: b.type, pseudo: true, io: MK().ioFor(b), loads: BT().LOADS(b.type), panel: normSys(sys, b.type), loto: { power: true } }; }
  function benchNotes(pm) {
    const st = pst(pm), out = [];
    for (const x of st.blown) out.push(`Fuse ${x.F} blew ${x.t} s into the run: it carried ${fmtA(x.I)} against its ${fmtA(pm.panel[x.F.toLowerCase()])}.`);
    if (st.ccT > 0.2) out.push(`PS1 went into current limit for ${Math.round(st.ccT)} s of the run: the 24 V fell to ${st.vMin.toFixed(1)} V.`);
    return out;
  }

  // ---------- Price list ----------
  function bom(f, type, sys) {
    sys = normSys(sys, type);
    const devs = devsFor(f, type), lines = [], ana = devs.some(d => d.analog), aout = devs.some(d => d.aout);
    const nT = terminals(devs).filter(t => /^X/.test(t.id)).length + 8;
    lines.push(['Enclosure, backplate, DIN rail and wire duct', PRICE.box], [CPU, PRICE.cpu], ['5069-IB16 input card', PRICE.ib16], ['5069-OB16 output card', PRICE.ob16]);
    if (ana) lines.push(['5069-IF8 analog input card', PRICE.if8]);
    if (aout) lines.push(['5069-OF4 analog output card', PRICE.of4]);
    if (sys.psu) lines.push([PSU[sys.psu].name, PSU[sys.psu].price]);
    if (sys.f2) lines.push([`F2 ${fmtA(sys.f2)} fuse and holder`, PRICE.fuse]);
    if (sys.f3) lines.push([`F3 ${fmtA(sys.f3)} fuse and holder`, PRICE.fuse]);
    lines.push([`${nT} terminal blocks (X1, +24 V, 0 V)`, Math.round(nT * PRICE.tb)]);
    const cords = devs.filter(d => d.three).length, cables = devs.filter(d => !d.three && d.wl.length).length;
    if (cords) lines.push([`${cords} sensor cordset${cords > 1 ? 's' : ''} (M12, 4-wire, 5 m)`, cords * PRICE.cord]);
    if (cables) lines.push([`Field cable and ferrules for ${cables} devices`, cables * PRICE.cable]);
    if (isUtil(type)) lines.push(...UT().bomLines(UT().plan(f)));
    return { lines, total: lines.reduce((s, l) => s + l[1], 0) };
  }

  // ---------- The save (save.factory.panels[type] = { draft, installed, at, test }) ----------
  // A test counts for the panel it ran on and for the machine it was wired to: the devices on its I/O list (put a
  // sensor on a job that had none, and the panel needs wiring and testing again). `at` = that machine when it went in.
  const ioKey = (f, t) => devsFor(f, t).map(d => d.tag + ':' + (d.none ? '-' : d.hmi ? 'h' : d.wl.map(w => w.k).join(''))).join(',');
  function normSave(out) {
    const src = out && out.panels;
    if (!src || typeof src !== 'object') { if (out) delete out.panels; return out; }
    const o = {};
    for (const t of TYPES()) {
      const s = src[t]; if (!s || typeof s !== 'object') continue;
      const ok = v => v && typeof v === 'object' && !Array.isArray(v);
      const x = {}, d = ok(s.draft) && normSys(s.draft, t), i = ok(s.installed) && normSys(s.installed, t);
      if (d) x.draft = d;
      if (i) { x.installed = i; x.at = String(s.at || ''); }
      if (s.test && typeof s.test.key === 'string') x.test = { pass: !!s.test.pass, at: +s.test.at || 0, key: s.test.key };
      if (Object.keys(x).length) o[t] = x;
    }
    if (Object.keys(o).length) out.panels = o; else delete out.panels;
    return out;
  }
  const slot = (f, t) => { f.panels = f.panels || {}; f.panels[t] = f.panels[t] || {}; return f.panels[t]; };
  const draft = (f, t) => (f && f.panels && f.panels[t] && f.panels[t].draft && normSys(f.panels[t].draft, t)) || empty(t);
  const hasDraft = (f, t) => !!(f && f.panels && f.panels[t] && f.panels[t].draft);
  function setDraft(f, t, sys) { slot(f, t).draft = normSys(sys, t); }
  function clearDraft(f, t) { if (f && f.panels && f.panels[t]) { delete f.panels[t].draft; delete f.panels[t].test; if (!f.panels[t].installed) delete f.panels[t]; } }
  const installed = (f, t) => !!(f && f.panels && f.panels[t] && f.panels[t].installed);
  const testKey = (f, t, sys) => keyOf(sys) + '|' + ioKey(f, t);
  function testOf(f, t) { const x = f && f.panels && f.panels[t] && f.panels[t].test; return x && x.key === testKey(f, t, draft(f, t)) ? x : null; }
  function saveTest(f, t, r) { slot(f, t).test = { pass: !!r.pass, at: r.at || Date.now(), key: r.key }; }
  // Your panel is in service while the machine is the one it was tested on
  const inService = (f, t) => installed(f, t) && f.panels[t].at === ioKey(f, t);
  const sameAsDraft = (f, t) => installed(f, t) && keyOf(f.panels[t].installed) === keyOf(draft(f, t));
  function install(f, t) {
    const x = testOf(f, t); if (!x || !x.pass) return 'Test it first: only a panel that passed its test can go in service.';
    const s = slot(f, t); s.installed = clone(draft(f, t)); s.at = ioKey(f, t); return null;
  }
  function uninstall(f, t) { if (f && f.panels && f.panels[t]) { delete f.panels[t].installed; delete f.panels[t].at; } }
  // The HUD row
  function row(f) {
    if (!f || !BT()) return null;
    const F = P.FACTORY, T = F ? F.lineTypes(f) : BT().TYPES, mine = T.filter(t => inService(f, t)).length, stale = T.filter(t => installed(f, t) && !inService(f, t)).length;
    const plans = T.filter(t => hasDraft(f, t) && !installed(f, t)).length;
    if (stale) return ['Machine panels', `${stale} of yours out of service: its machine changed, so test it again`, 'warm'];
    if (mine === T.length) return ['Machine panels', `All ${F ? F.nWord(T.length) : T.length} wired by you`];
    if (mine) return ['Machine panels', `${mine} of ${T.length} wired by you, the rest by the machine maker`];
    return ['Machine panels', plans ? `The machine maker's (${plans} of yours planned)` : 'The machine maker\'s', 'warm'];
  }
  // Put your panels in service on the line's machines (factory.js machines(), after the builds are applied)
  function attach(M, f) {
    for (const m of M) {
      const t = m.st;
      if (!TYPES().includes(t)) continue;
      const sys = inService(f, t) ? normSys(f.panels[t].installed, t) : null;
      m.panel = sys; m._cnet = null; m._pst = null; m._net = null;
    }
    return M;
  }

  const PANEL = { PSU, PSU_IDS, FUSES, BASE_A, WIRE_A, SPARE, MAKER, CARDS, CPU, PRICE, COLOR, ptOf, money, fmtA, TYPES, isUtil,
    wiresOf, devicesOf, terminals, termName, machineFor, devsFor, normSys, empty, keyOf, choiceOf, aiCfg, suggest, loadsOf, checks, ao, aoOn, maOf,
    net, inputs, outputs, ai, pst, diag, restRaw, opRaw, opText, checkout, commission, benchMachine, benchNotes, bom,
    normSave, ioKey, draft, hasDraft, setDraft, clearDraft, installed, testKey, testOf, saveTest, inService, sameAsDraft, install, uninstall, row, attach };
  if (root.PLCF) root.PLCF.PANEL = PANEL;
  if (typeof module !== 'undefined' && module.exports) module.exports = { PANEL };
})(typeof window !== 'undefined' ? window : globalThis);
