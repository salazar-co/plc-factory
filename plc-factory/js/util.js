/* PLC Factory - step 6, Part 4f: the utilities control panel UCP-1. DOM-free (the game and the Node tests both load it).
 * Until now the product pump started with the filler's green light, the automated valves sat open on their manual
 * overrides, and nobody read the transmitters, the compressors' alarm contacts or the sump panel's alarm. UCP-1 is the
 * panel a system integrator puts in for that: a CompactLogix 5380 with the machine panels' three cards, fed 120 V AC
 * from the lighting panel LP-1, on the back wall right of MSB-1. You wire it in the same planner as the machine panels
 * (save.factory.panels.utilities); its I/O list comes from what is in service, in a fixed order, up to what the cards
 * hold; its program is the integrator's, generated for that I/O list:
 *  - every automated valve opens while the filler runs (FILLER_RUN, a contact of relay CR-F1 in the filler's panel);
 *  - each pump starts in Auto once every air-operated valve reports open (its switch top) and the tank's low-level
 *    switch is made, and stops when the filler stops;
 *  - a pump commanded with no run signal from its starter for 3 s trips (failed to start); no pressure or flow for 5 s while it
 *    runs trips it (dry run); a valve not where it was sent for 5 s is a valve fault, which closes the valves and holds
 *    the pumps off. Trips latch until RESET on UCP-1's HMI, or the pump's switch out of Auto.
 * The HMI on its door alarms on the analog tags (low air, warm drink, a transmitter signal out of range) and on the
 * compressors' and CP-301's alarm contacts. In the game UCP-1 is one more machine (id u1, kind utility) once its panel
 * is in service: terminal, readout, cabinet, meter and prints work on it as on a machine.
 * Exposes PLCF.UTIL: plan, ioOf, program, test, Bench, Cell, machine, attach, benchRun, readout, hmi rows, row, checks.
 */
(function (root) {
  'use strict';
  const P = root.PLCF || {};
  const PIPE = () => P.PIPE, AIRM = () => P.AIR, SUMP = () => P.SUMP, PK = () => P.PACK, LX = () => P.lx, PWRM = () => P.PWR;

  const ID = 'u1', TYPE = 'utilities', NAME = 'UCP-1 utilities control panel', SHORT = 'UCP-1';
  const RESET_PT = 15, N_IN = 15, N_OUT = 16, N_AI = 8, N_T = 8;
  // where it stands: against the back wall, right of MSB-1 (the panel 1.2 m wide and 0.65 deep with its door, its
  // laptop stand at lx beside it), and the working space in front of it (NEC 110.26: 3 ft, 0.9 m, for a 120 V panel)
  const SPOT = { x0: -1.85, x1: 0.45, z0: -6, z1: -5.35, cx: -1.25, lx: 0.15, clear: 0.9 };
  const STROKE = { airop: 1.5, mixproof: 2.0, solenoid: 0.15 }; // seconds from shut to open (and back)
  const AIR_OPEN = 4.0;   // bar: an air-operated valve's actuator needs about this much to lift its spring
  const AODD_MIN = 2.0;   // bar: a diaphragm pump stalls below this
  const TMR = { fts: 3000, dry: 5000, valve: 5000 };
  // (Part 5b) the heat exchanger's loop: QA's drink spec at the filler, the integrator's tuning, the valve's actuator
  const TIC = { sp: 4.0, lo: 2.0, hi: 6.0, kp: 40, ki: 2, stroke: 6 }; // the integrator's tuning: Ki = Kp / 20 (an integral time of 20 s)
  const FT_MIN = 0.05;    // L/s: a flow meter reading under this is "no flow" for the dry-run trip
  // The HMI's alarms. Low air matches the plant's own warning: the filter-regulators are set at 5.5 bar and need about
  // 0.3 bar more coming in, so under 5.8 bar at the header the machines are about to run short (they want 5.0 at least)
  const AL = { air: 5.8, warm: 6.0, cold: 2.0, lo: 3.6, hi: 20.5, on: 1.0, settle: 3.0 }; // cold: QA's low limit, with a TIC (Part 5b)
  const RANGE = { pt: [0, 10, 'bar'], dpt: [0, 2, 'bar'], tt: [0, 50, '°C'], ft: [0, 5, 'L/s'], lt: [0, 100, '%'], apt: [0, 10, 'bar'] };
  const PRICE = { cr: 38, lp: 85 };
  // its 120 V feed: a circuit in the lighting panel LP-1 (left of MSB-1), and its own breaker CB1 in the panel
  const LP = { ckt: 7, a: 15, awg: '12', cb: 6 };
  const XV_KINDS = ['airop', 'mixproof'];

  const pt = a => +String(a).split(/[/.]/).pop();
  const numOf = id => (String(id).match(/(\d+)$/) || ['', ''])[1];
  const tagOf = id => String(id).replace(/-/g, '');
  const list = a => a.length <= 1 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
  const f1 = v => (Math.round(v * 10) / 10).toFixed(1);
  const clone = o => JSON.parse(JSON.stringify(o));

  // ---------- What is in service, and UCP-1's I/O list from it ----------
  // The product piping has to be in service (UCP-1 runs its pump and valves); the air and the sump join it if they are.
  function ctxOf(f) {
    const PI = PIPE(); if (!PI || !f) return null;
    const p = PI.inService(f); if (!p) return null;
    const a = AIRM() ? AIRM().inService(f) : null, s = SUMP() ? SUMP().inService(f) : null;
    // the pumps your 480 V side (Part 4c) runs on a drive: their run signal and start input are the drive's, not a contactor's
    const w = PWRM() && PWRM().inService ? PWRM().inService(f) : null, drv = [];
    if (w && w.sys && w.sys.br) for (const k of Object.keys(w.sys.br)) if (/^pump:/.test(k) && w.sys.br[k] && w.sys.br[k].st === 'vfd') drv.push(k.slice(5));
    return { pipe: p, air: a || null, sump: s || null, drv };
  }
  const memoKey = f => JSON.stringify((f && f.pipes) || null) + '|' + JSON.stringify((f && f.layout) || null) + '|' + (f && f.size) + '|' + (f && f.rate) + '|' + JSON.stringify((f && f.installed && f.installed.filler) || null)
    + '|' + JSON.stringify((f && f.power && [f.power.at, f.power.installed && f.power.installed.br]) || null);
  let memo = { k: null, v: null };
  // The plan: { ins, outs, ai, left, pumps, xvs, svs, tanks, sws, comps, cp, key } or null (no product piping in service)
  function plan(f) {
    if (!f) return null;
    const k = memoKey(f); if (memo.k === k) return memo.v;
    const c = ctxOf(f), v = c ? planFrom(c) : null;
    memo = { k, v }; return v;
  }
  // a compressor's two contacts, the HMI's RESET and the air header's transmitter, the same in every UCP-1
  function compIns(id, addIn) {
    const t = tagOf(id);
    return { id, tag: t,
      run: addIn(t + '_RUN', `${id} running: its controller's run relay`, { kind: 'rly', pre: 'CR', fixed: id + ' RUN', ext: `${id} controller`, wires: 2, what: `Run relay contact in ${id}'s controller`, op: `${id} running` }, { k: 'crun', id }),
      ok: addIn(t + '_FLT', `${id} healthy: its controller's alarm relay, NC (opens on a fault)`, { kind: 'rly', pre: 'CR', fixed: id + ' ALM', ext: `${id} controller`, wires: 2, nc: true, rest: true, what: `Alarm relay contact in ${id}'s controller, closed while it is healthy`, op: `${id} faulted (the contact opens)` }, { k: 'cok', id }) };
  }
  const resetIn = () => ({ addr: 'I:0/' + RESET_PT, tag: 'UTIL_RESET', desc: 'Reset from the HMI: clears the trips', cls: { kind: 'hmi', pre: 'HMI', wires: 0 }, src: { k: 'reset' } });
  const airPT = p => ({ tag: tagOf(p.id), desc: `Air header pressure transmitter ${p.id}, bar`, dev: p.id, what: 'Pressure transmitter, 2-wire 4-20 mA loop', range: RANGE.apt, src: { k: 'ap', id: p.id } });
  function planFrom(c) {
    const PI = PIPE(), sys = c.pipe.sys, g = PI.geom(sys, c.pipe.ctx), net = PI.network(sys, g, c.pipe.ctx);
    const ins = [], outs = [], ai = [], left = [];
    let nIn = 0, nOut = 0;
    const fits = (i, o) => nIn + i <= N_IN && nOut + o <= N_OUT;
    const addIn = (tag, desc, cls, src) => { const x = { addr: 'I:0/' + nIn++, tag, desc, cls, src }; ins.push(x); return x.addr; };
    const addOut = (tag, desc, cls, src) => { const x = { addr: 'O:0/' + nOut++, tag, desc, cls, src }; outs.push(x); return x.addr; };
    const runOf = {}; sys.runs.forEach(r => r.parts.forEach(p => { runOf[p.id] = r.id; }));
    const parts = []; sys.runs.forEach(r => r.parts.forEach(p => parts.push(p)));

    addIn('FILLER_RUN', 'Relay CR-F1 in the filler\'s panel, ON while the filler runs (its coil is wired across the filler\'s green light)',
      { kind: 'rly', pre: 'CR', fixed: 'CR-F1', ext: 'filler\'s panel', wires: 2, what: 'Contact of relay CR-F1 in the filler\'s panel (its coil is across the filler\'s green light)', op: 'The filler started (CR-F1 pulled in)' }, { k: 'filler' });

    // the product pumps: a motor's starter gives its Auto contact and its contactor's auxiliary contact, and takes the
    // interposing relay's contact into its Auto circuit; a diaphragm pump takes a solenoid valve on its air
    const pumps = [];
    for (const e of sys.eq.filter(x => x.kind === 'pump')) {
      const d = PI.PUMPS[e.model], n = numOf(e.id), t = tagOf(e.id), aodd = d.fam === 'aodd';
      if (aodd) {
        if (!fits(0, 1)) { left.push(`${e.id} (its air solenoid)`); continue; }
        pumps.push({ id: e.id, tag: t, aodd: true, air: addOut(t + '_AIR', `${e.id} air solenoid: air to the diaphragm pump`, { kind: 'sol', pre: 'Y', fixed: e.id + ' SOL', what: `Solenoid valve on ${e.id}'s air supply (24 V DC coil)` }, { k: 'pair', id: e.id }) });
        continue;
      }
      if (!fits(2, 1)) { left.push(`${e.id} (it keeps running with the filler's green light)`); continue; }
      // on a drive (your 480 V side): the drive panel's switch, the drive's run relay, and its 2-wire run input
      const vfd = (c.drv || []).includes(e.id), box = vfd ? `${e.id} drive panel` : `${e.id} starter`;
      const p = { id: e.id, tag: t, aodd: false, n, vfd };
      p.auto = addIn(t + '_AUTO', `${e.id} Hand-Off-Auto switch on its ${vfd ? 'drive panel' : 'starter'}, ON in Auto`, { kind: 'rly', pre: 'HS', fixed: 'HS-' + n, ext: box, wires: 2, what: `Auto contact block on ${e.id}'s Hand-Off-Auto switch HS-${n}, on its ${vfd ? 'drive panel' : 'starter'}`, op: 'Switched to Auto' }, { k: 'auto', id: e.id });
      p.run = vfd
        ? addIn(t + '_RUN', `${e.id} drive's run relay, ON while the drive runs the motor`, { kind: 'rly', pre: 'K', fixed: e.id + ' VFD', ext: box, wires: 2, what: `Run relay output on ${e.id}'s PowerFlex 525 drive (it closes while the drive runs the motor)`, op: `The drive runs ${e.id}` }, { k: 'run', id: e.id })
        : addIn(t + '_RUN', `${e.id} starter auxiliary contact, ON while its contactor K1 is pulled in`, { kind: 'rly', pre: 'K', fixed: e.id + ' K1', ext: box, wires: 2, what: `Auxiliary contact 13-14 on contactor K1 in ${e.id}'s starter`, op: `K1 pulled in (${e.id} running)` }, { k: 'run', id: e.id });
      p.start = addOut(t + '_START', `Interposing relay CR-${n} coil: its contact runs ${e.id} in Auto`, { kind: 'cr', pre: 'CR', fixed: 'CR-' + n, what: vfd
        ? `Coil of interposing relay CR-${n} (24 V DC); in Auto its contact closes the drive's run input (terminal 02, 2-wire) in ${e.id}'s drive panel`
        : `Coil of interposing relay CR-${n} (24 V DC); its contact closes ${e.id}'s Auto circuit, 120 V AC in the starter` }, { k: 'start', id: e.id });
      pumps.push(p);
    }
    // the automated valves: an air-operated valve's pilot solenoid and its switch top (open and closed sensors);
    // a solenoid valve's coil
    const xvs = [], svs = [];
    for (const p of parts) {
      if (XV_KINDS.includes(p.kind)) {
        // (five at most: the rung that waits for every one to report open holds six contacts)
        if (!fits(2, 1) || xvs.length >= 5) { left.push(`${p.id} (held open on its manual override)`); continue; }
        const n = numOf(p.id), t = tagOf(p.id), v = { id: p.id, tag: t, kind: p.kind, run: runOf[p.id] };
        v.sol = addOut(t + '_SOL', `${p.id} pilot solenoid: air opens the valve, a spring shuts it`, { kind: 'sol', pre: 'Y', fixed: 'XY-' + n, what: `${p.id}'s pilot solenoid in its switch top (24 V DC)` }, { k: 'xv', id: p.id });
        v.zso = addIn(t + '_ZSO', `${p.id} switch top: open sensor, ON when the valve is open (3-wire PNP)`, { kind: 'prx', pre: 'ZSO', fixed: 'ZSO-' + n, wires: 3, what: `Open sensor in ${p.id}'s switch top, 3-wire PNP`, op: 'Valve stroked open' }, { k: 'zso', id: p.id });
        v.zsc = addIn(t + '_ZSC', `${p.id} switch top: closed sensor, ON when the valve is on its seat (3-wire PNP)`, { kind: 'prx', pre: 'ZSC', fixed: 'ZSC-' + n, wires: 3, rest: true, what: `Closed sensor in ${p.id}'s switch top, 3-wire PNP`, op: 'Valve lifted off its seat' }, { k: 'zsc', id: p.id });
        xvs.push(v);
      } else if (p.kind === 'solenoid') {
        if (!fits(0, 1)) { left.push(`${p.id} (held open on its manual override)`); continue; }
        const t = tagOf(p.id), v = { id: p.id, tag: t, kind: p.kind, run: runOf[p.id] };
        v.sol = addOut(t, `Solenoid valve ${p.id} coil: ON opens the valve`, { kind: 'sol', pre: 'Y', fixed: p.id, what: `${p.id}'s coil (24 V DC)` }, { k: 'sv', id: p.id });
        svs.push(v);
      }
    }
    // the tanks' level switches: both fail-safe, made in the normal state, so a broken wire alarms
    const tanks = [];
    for (const e of sys.eq.filter(x => x.kind === 'tank')) {
      const o = e.opts || {}, n = numOf(e.id), tk = { id: e.id, n };
      if (o.lsl) {
        if (fits(1, 0)) tk.lsl = addIn('LSL' + n, `${e.id} low-level switch LSL-${n}, ON while the drink covers it (opens on low level, and on a broken wire)`, { kind: 'fs', pre: 'LSL', fixed: 'LSL-' + n, wires: 2, nc: true, rest: true, what: `Low-level switch LSL-${n} in ${e.id}, contact made while the drink covers it`, op: 'Level fell below it (its contact opens)' }, { k: 'lsl', id: e.id });
        else left.push(`LSL-${n}`);
      }
      if (o.lsh) {
        if (fits(1, 0)) tk.lsh = addIn('LSH' + n, `${e.id} high-level switch LSH-${n}, ON until the drink reaches it (opens on high level)`, { kind: 'fs', pre: 'LSH', fixed: 'LSH-' + n, wires: 2, nc: true, rest: true, what: `High-level switch LSH-${n} in ${e.id}, contact made until the drink reaches it`, op: 'Level up to it (its contact opens)' }, { k: 'lsh', id: e.id });
        else left.push(`LSH-${n}`);
      }
      tanks.push(tk);
    }
    // the product system's pressure and flow switches
    const sws = [];
    for (const p of parts) {
      if (p.kind !== 'ps' && p.kind !== 'fs_therm' && p.kind !== 'fs_paddle') continue;
      if (!fits(1, 0)) { left.push(p.id); continue; }
      const t = tagOf(p.id), three = p.kind === 'fs_therm';
      const cls = p.kind === 'ps' ? { kind: 'ps', pre: 'PSL', fixed: p.id, wires: 2, what: `Pressure switch ${p.id}, contact closes above its setting of ${f1(p.set || 0.5)} bar`, op: 'Pressure above its setting' }
        : three ? { kind: 'fs', pre: 'FSL', fixed: p.id, wires: 3, what: `Thermal flow switch ${p.id}, 3-wire PNP`, op: 'Flow past its tip' }
          : { kind: 'fs', pre: 'FSL', fixed: p.id, wires: 2, what: `Paddle flow switch ${p.id}, contact closes with flow`, op: 'Flow pushes its paddle over' };
      sws.push({ id: p.id, tag: t, kind: p.kind, run: runOf[p.id], addr: addIn(t, p.kind === 'ps' ? `Pressure switch ${p.id} on ${runOf[p.id]}, ON above ${f1(p.set || 0.5)} bar` : `Flow switch ${p.id} on ${runOf[p.id]}, ON with flow`, cls, { k: 'sw', id: p.id }) });
    }
    // the compressors (their own pressure settings run them: UCP-1 only watches) and the sump's pump panel
    const comps = [];
    if (c.air) for (const id of ['C-1', 'C-2']) {
      if (!c.air.sys.pads[id]) continue;
      if (!fits(2, 0)) { left.push(id); continue; }
      comps.push(compIns(id, addIn));
    }
    let cp = null;
    if (c.sump) {
      if (fits(2, 0)) cp = {
        ok: addIn('CP301_ALM', 'CP-301 healthy: its alarm relay, NC (opens on the high-level alarm)', { kind: 'rly', pre: 'CR', fixed: 'CP-301 ALM', ext: 'CP-301 pump panel', wires: 2, nc: true, rest: true, what: 'Alarm relay contact in CP-301, closed until the high-level alarm', op: 'High-level alarm (the contact opens)' }, { k: 'cpok' }),
        run: addIn('CP301_RUN', 'CP-301: a sump pump running', { kind: 'rly', pre: 'CR', fixed: 'CP-301 RUN', ext: 'CP-301 pump panel', wires: 2, what: 'Pump-running contact in CP-301 (either pump)', op: 'A sump pump running' }, { k: 'cprun' }) };
      else left.push('CP-301');
    }
    ins.push(resetIn());

    // analog: the tank's level transmitter, the product transmitters along the runs, then the air header's
    const addAI = (tag, desc, dev, what, range, src) => { if (ai.length >= N_AI) { left.push(dev); return null; } const x = { addr: 'I:1.' + ai.length, tag, desc, dev, what, range, src }; ai.push(x); return x.addr; };
    for (const e of sys.eq.filter(x => x.kind === 'tank')) if ((e.opts || {}).lt) { const n = numOf(e.id); addAI('LT' + n, `Level transmitter LT-${n} on ${e.id}, % full`, 'LT-' + n, 'Level transmitter, 2-wire 4-20 mA loop', RANGE.lt, { k: 'lt', id: e.id }); }
    const fts = {};
    for (const p of parts) {
      const t = tagOf(p.id), at = runOf[p.id];
      if (p.kind === 'pt') addAI(t, `Pressure transmitter ${p.id} on ${at}, bar`, p.id, 'Pressure transmitter, 2-wire 4-20 mA loop', RANGE.pt, { k: 'p', id: p.id });
      else if (p.kind === 'dpt') addAI(t, `Differential pressure transmitter ${p.id} on ${at}, bar`, p.id, 'Differential pressure transmitter, 2-wire 4-20 mA loop', RANGE.dpt, { k: 'dp', id: p.id });
      else if (p.kind === 'tt') addAI(t, `Temperature transmitter ${p.id} (RTD) on ${at}, °C`, p.id, 'Temperature transmitter (RTD head), 2-wire 4-20 mA loop', RANGE.tt, { k: 't', id: p.id });
      else if (p.kind === 'mag' || p.kind === 'coriolis') { const a = addAI(t, `Flow meter ${p.id} on ${at}, L/s`, p.id, (p.kind === 'mag' ? 'Magnetic' : 'Coriolis') + ' flow meter, passive 4-20 mA output', RANGE.ft, { k: 'q', id: p.id }); if (a) fts[p.id] = a; }
    }
    if (c.air) for (const r of c.air.sys.runs || []) for (const p of r.parts || []) if (p.kind === 'pt') { const x = airPT(p); addAI(x.tag, x.desc, x.dev, x.what, x.range, x.src); }
    // (Part 5b) the heat exchanger's ice-water valve: a positioner on a 4-20 mA output (a 5069-OF4 in slot 4), and the
    // loop TIC on the drink's temperature transmitter (the first one there is)
    const ao = []; let tic = null;
    const hxE = sys.eq.find(x => x.kind === 'hx'), tt = ai.find(x => x.src.k === 't');
    if (hxE && tt) {
      const n = numOf(hxE.id);
      ao.push({ addr: 'O:1.0', tag: 'TV' + n, desc: `TV-${n}, the ice-water valve on ${hxE.id}: 4-20 mA to its positioner, 0 % shut to 100 % open (air to open)`, dev: 'TV-' + n,
        what: `Valve positioner on TV-${n}, 2-wire 4-20 mA input (the output card drives the loop current)`, src: { k: 'tv', id: hxE.id } });
      tic = { tag: 'TIC' + n, name: 'TIC-' + n, n, hx: hxE.id, tv: 'TV-' + n, tt: tt.dev, pv: tt.addr, cv: 'O:1.0', sp: TIC.sp, kp: TIC.kp, ki: TIC.ki };
    }

    // each motor pump's protection: the low-level switch of a tank that feeds it (a run permissive), and for the dry-run
    // trip, what tells running dry from waiting: a pressure switch on its discharge, else a pressure transmitter there
    // (under 0.5 bar), else a flow switch or flow meter (they also see no flow while the filler waits for bottles)
    const pts = {}; ai.forEach(x => { if (x.src.k === 'p') pts[x.src.id] = x.addr; });
    for (const p of pumps.filter(x => !x.aodd)) {
      const e = sys.eq.find(x => x.id === p.id);
      const feed = PI.tanksFeeding ? PI.tanksFeeding(sys, net, e) : [], tk = feed.map(t => tanks.find(x => x.id === t.id)).find(t => t && t.lsl);
      if (tk) { p.lsl = tk.lsl; p.tank = tk.id; }
      const dn = PI.sideParts ? PI.sideParts(sys, net, e, 'discharge') : parts, up = PI.sideParts ? PI.sideParts(sys, net, e, 'suction') : [];
      const psl = sws.find(s => s.kind === 'ps' && dn.some(q => q.id === s.id)), ptx = dn.find(q => pts[q.id]);
      const fsl = sws.find(s => s.kind !== 'ps' && dn.concat(up).some(q => q.id === s.id)), ft = dn.concat(up).find(q => fts[q.id]);
      if (psl) p.dry = { by: psl.id, addr: psl.addr, how: 'psl' };
      else if (ptx) p.dry = { by: ptx.id, addr: pts[ptx.id], how: 'pt', k: 0.5 };
      else if (fsl) p.dry = { by: fsl.id, addr: fsl.addr, how: 'fsl' };
      else if (ft) p.dry = { by: ft.id, addr: fts[ft.id], how: 'ft', k: FT_MIN };
    }
    // the program's own tags: bits and timers, within the controller's 16 BOOLs and 8 TIMERs
    let b = 0, tmr = 0;
    const bits = {}, tmrs = {};
    if (xvs.length) { bits.open = 'B3:0/' + b++; bits.vflt = 'B3:0/' + b++; tmrs.valve = 'T4:' + tmr++; }
    for (const p of pumps.filter(x => !x.aodd)) {
      if (tmr < N_T) { p.fts = { bit: 'B3:0/' + b++, tmr: 'T4:' + tmr++ }; }
      if (p.dry && tmr < N_T) { p.dryT = { bit: 'B3:0/' + b++, tmr: 'T4:' + tmr++ }; } else if (p.dry) delete p.dry;
    }
    const pl = { ins, outs, ai, ao, tic, left, pumps, xvs, svs, tanks, sws, comps, cp, bits, tmrs, reset: 'I:0/' + RESET_PT, filler: 'I:0/0' };
    pl.key = JSON.stringify([ins.map(x => x.tag + x.addr), outs.map(x => x.tag + x.addr), ai.map(x => x.tag + x.addr + x.range.join()),
      pumps.map(p => [p.id, p.lsl || '', p.dry ? p.dry.addr : '']), xvs.map(v => v.id)].concat(ao.length ? [ao.map(x => x.tag + x.addr + x.src.id)] : []));
    return pl;
  }

  // ---------- A ready-made plant's UCP-1 (site.js): the compressed air only ----------
  // Its compressors' run and alarm contacts, the header's pressure transmitter, and an amber beacon over the compressor
  // room's door. c: { sys } the installed air system. The same shape as planFrom(), with no filler, pumps or valves.
  const LOW_MS = 3000;
  function planAir(c) {
    const ins = [], outs = [], ai = [], comps = [];
    const addIn = (tag, desc, cls, src) => { const x = { addr: 'I:0/' + ins.length, tag, desc, cls, src }; ins.push(x); return x.addr; };
    for (const id of ['C-1', 'C-2']) if (c.sys.pads[id]) comps.push(compIns(id, addIn));
    ins.push(resetIn());
    outs.push({ addr: 'O:0/0', tag: 'AIR_BEACON', desc: 'Amber beacon over the compressor room door: ON for low air or a compressor fault', cls: { kind: 'lt', pre: 'LT', fixed: 'BCN-1', color: 'A', what: 'Amber beacon BCN-1 over the compressor room door (24 V DC)' }, src: { k: 'beacon' } });
    for (const r of c.sys.runs || []) for (const p of r.parts || []) if (p.kind === 'pt' && ai.length < N_AI) ai.push(Object.assign({ addr: 'I:1.' + ai.length }, airPT(p)));
    const low = { bit: 'B3:0/0', tmr: 'T4:0', pt: ai[0].addr, dev: ai[0].dev };
    const pl = { site: true, wo: c.wo || null, ins, outs, ai, ao: [], tic: null, left: [], pumps: [], xvs: [], svs: [], tanks: [], sws: [], comps, cp: null, bits: {}, tmrs: {}, reset: 'I:0/' + RESET_PT, filler: null, low, beacon: outs[0].addr,
      extra: { [low.bit]: { tag: 'AIR_LOW', desc: `Low air alarm: ${low.dev} under ${AL.air.toFixed(1)} bar for 3 s (latched until RESET)` }, [low.tmr]: { tag: 'AIR_LOW_TMR', desc: `Times ${low.dev} under ${AL.air.toFixed(1)} bar, 3 s` } } };
    pl.key = 'site|' + JSON.stringify([ins, outs, ai].map(a => a.map(x => x.tag + x.addr)));
    return pl;
  }
  // the integrator's program for it
  function airRungs(pl, k) {
    const { c, cmp, ote, ton, otl, otu } = k, L = pl.low, rows = [[c('XIC', L.bit)]].concat(pl.comps.map(x => [c('XIO', x.ok)]));
    return [ton(`Low air: ${L.dev} under ${AL.air.toFixed(1)} bar. 3 s, so one big puff doesn't set it off`, [[cmp('LES', L.pt, AL.air)]], L.tmr, LOW_MS),
      otl('Low air for 3 s: latch the alarm', [[c('XIC', L.tmr + '/DN')]], L.bit),
      otu('RESET on the HMI clears it (it comes back if the air is still low)', [[c('XIC', pl.reset)]], L.bit),
      ote(`The amber beacon: low air, or a compressor's alarm contact open (${list(pl.comps.map(x => x.tag + '_FLT'))}: closed is healthy)`, rows, pl.beacon, rows.slice(1).flatMap((_, i) => [[i, 0], [i, 1]]))];
  }
  function airTest(pl) {
    const B = pt(pl.beacon), C = pl.comps[0], two = pl.comps[1] || null;
    const watch = (sim, t, O, log) => { log.on = log.on || []; const v = !!O[B]; if (log.last !== v) log.on.push([t, v]); log.last = v; };
    const at = (log, t) => { let v = false; for (const [x, s] of log.on || []) if (x <= t + 1e-9) v = s; return v; };
    const first = (log, a) => (log.on || []).find(([x, s]) => s && x >= a);
    const A = (t, v) => ({ t, prop: { airP: v } }), R = t => [{ t, set: { 10: true } }, { t: t + 0.4, set: { 10: false } }];
    const checks = (sim, log) => {
      const f = first(log, 6), dt = f ? f[0] - 6 : null, out = [];
      out.push([!at(log, 1.5), 'Good air, healthy compressors: the beacon is off', 'The beacon is on with good air and healthy compressors']);
      out.push([!at(log, 3.2) && !at(log, 5), 'A dip of 1.5 s didn\'t set it off', 'A dip of 1.5 s set the beacon off: big valves do that all day. Wait 3 s first']);
      out.push([dt !== null && dt >= 2.9 && dt <= 3.4, `Air down to 5.2 bar: the beacon came on ${dt !== null ? dt.toFixed(1) : '3'} s later`, dt === null ? 'The air fell to 5.2 bar and the beacon never came on' : `The beacon came on ${dt.toFixed(1)} s after the air fell, not 3 s`]);
      out.push([at(log, 12), 'The air came back, and the alarm stayed on until someone looked', 'The air came back and the beacon went off by itself: nobody would know it happened']);
      out.push([!at(log, 13.5), 'RESET on the HMI turned it off', 'RESET didn\'t turn the beacon off']);
      out.push([at(log, 15), `${C.id} faulted: the beacon came on at once`, `${C.id}'s alarm contact opened and the beacon stayed off`]);
      out.push([!at(log, 17), `${C.id} healthy again: the beacon went off`, `${C.id} is healthy again and the beacon is still on`]);
      if (two) out.push([at(log, 19), `${two.id} faulted: the beacon came on`, `${two.id}'s alarm contact opened and the beacon stayed off`]);
      return out;
    };
    const script = [A(2, 5.2), A(3.5, 7), A(6, 5.2), A(11, 7)].concat(R(12.5), [{ t: 14.5, prop: { cflt: C.id } }, { t: 16, prop: { cflt: null } }], two ? [{ t: 18, prop: { cflt: two.id } }] : []);
    return { kind: 'run', runs: [{ name: 'The integrator\'s bench run', seconds: 20, script, watch, checks, at: [1.5, 5, 9.5, 12, 13.5, 15, 17].concat(two ? [19] : []) }] };
  }
  function airWO(pl, good) {
    const L = pl.low, cs = list(pl.comps.map(x => x.id));
    return {
      id: (pl.wo || ['WO-U1'])[0], num: (pl.wo || [0, 'WO-7901'])[1], from: 'The utilities integrator', title: 'UCP-1: the compressed air watch',
      brief: `UCP-1 watches the plant's compressed air: ${cs} in the compressor room and the header's pressure at ${L.dev}. The compressors run themselves on their own pressure settings. UCP-1 tells people when something is wrong: an amber beacon over the compressor room door, and the alarms on its own HMI. Download and test runs its program on the integrator's bench: a short dip, low air, and a fault on each compressor. The program works as it is: read it, change it, and see what the test says.`,
      req: [`The beacon comes on when ${L.dev} reads under ${AL.air.toFixed(1)} bar for 3 s, and not for a short dip`, 'The low-air alarm latches: it stays on until RESET on the HMI', 'A compressor fault turns the beacon on at once'],
      learn: ['Every machine\'s regulator is set at 5.5 bar and needs about 0.3 bar more coming in. So 5.8 bar at the header is the last moment to act, not the first moment the line stops.',
        'The alarm contacts are normally closed and open on a fault. A broken wire or a dead compressor controller then looks like a fault, not like everything being fine.',
        'A delay on an alarm (the timer) keeps short dips from crying wolf. People stop looking at a beacon that comes on every hour.',
        'A latched alarm tells you it happened, even after it went away. Then RESET says that someone has seen it.'],
      hints: ['The timer\'s done bit latches AIR_LOW with an OTL. RESET unlatches it with an OTU.', 'The beacon\'s rung has a branch for each reason: AIR_LOW, and each compressor\'s alarm contact as an "is it off?" contact.'],
      answer: good, starter: good, test: airTest(pl)
    };
  }

  // ---------- The I/O list as a machine's io map (wiring.js devices() reads cls, panel.js reads dev/what) ----------
  function ioOf(pl) {
    const io = {};
    if (!pl) return io;
    for (const x of pl.ins.concat(pl.outs)) io[x.addr] = { tag: x.tag, desc: x.desc, cls: x.cls };
    for (const x of pl.ai) io[x.addr] = { tag: x.tag, desc: x.desc, dev: x.dev, what: x.what, zero: 'Loop test at 4 mA', zeroText: 'its 4 mA zero', range: x.range };
    for (const x of pl.ao || []) io[x.addr] = { tag: x.tag, desc: x.desc, dev: x.dev, what: x.what, ao: true };
    Object.assign(io, pl.extra || {});
    const B = pl.bits, T = pl.tmrs;
    if (B.open) io[B.open] = { tag: 'VALVES_OPEN', desc: 'Every air-operated valve reports open (its switch top)' };
    if (B.vflt) io[B.vflt] = { tag: 'VALVE_FLT', desc: 'Valve fault: a valve was not where it was sent for 5 s (latched until RESET)' };
    if (T.valve) io[T.valve] = { tag: 'VALVE_TMR', desc: 'Times a valve that has not reached its position, 5 s' };
    for (const p of pl.pumps) {
      if (p.fts) { io[p.fts.bit] = { tag: p.tag + '_FTS', desc: `${p.id} failed to start: no run signal 3 s after its start (latched until RESET)` }; io[p.fts.tmr] = { tag: p.tag + '_FTS_TMR', desc: `Times ${p.id}'s start against its run signal, 3 s` }; }
      if (p.dryT) { const w = dryWord(p.dry); io[p.dryT.bit] = { tag: p.tag + '_DRY', desc: `${p.id} tripped on dry run: ${w} at ${p.dry.by} for 5 s while it ran (latched until RESET)` }; io[p.dryT.tmr] = { tag: p.tag + '_DRY_TMR', desc: `Times ${w} at ${p.dry.by} while ${p.id} runs, 5 s` }; }
    }
    return io;
  }
  // what the dry-run device sees when the pump runs dry
  const dryWord = d => (d.how === 'psl' || d.how === 'pt' ? 'no pressure' : 'no flow');
  // The transmitters' ranges, for lx (P.lx.RANGES.utilities): the drawings for this I/O list
  function useRanges(pl) { const L = LX(); if (L && pl) L.RANGES[TYPE] = pl.ai.map(x => x.range.slice()); }

  // ---------- The integrator's program ----------
  function program(pl) {
    const K = PK(), L = LX(); if (!K || !pl) return null;
    const { c, cmp, rung, ote, ton } = K;
    const otl = (cm, rows, addr, links) => rung(cm, rows, { op: 'OTL', addr, pre: 0 }, links);
    const otu = (cm, rows, addr, links) => rung(cm, rows, { op: 'OTU', addr, pre: 0 }, links);
    const R = [], B = pl.bits, T = pl.tmrs, FR = pl.filler, RS = pl.reset;
    // scaling: each raw loop current into its tag
    for (const x of pl.ai) {
      const ch = pt(x.addr), r = x.range;
      R.push(rung(`Scale ${x.tag}_RAW (4-20 mA) into ${x.tag}, ${r[0]}-${r[1]} ${r[2]}`, [[]], { op: 'CPT', addr: x.addr, expr: L.scaleExpr(ch, r[0], r[1]) }));
    }
    if (pl.site) return { version: 1, rungs: R.concat(airRungs(pl, { c, cmp, ote, ton, otl, otu })) };
    // the valves: open while the filler runs, shut on a valve fault
    for (const v of pl.xvs.concat(pl.svs)) R.push(ote(`Open ${v.id} while the filler runs${B.vflt ? ' (a valve fault shuts it)' : ''}`, [[c('XIC', FR)].concat(B.vflt ? [c('XIO', B.vflt)] : [])], v.sol));
    if (pl.xvs.length) {
      R.push(ote('Every air-operated valve reports open: its switch top\'s open sensor', [pl.xvs.map(v => c('XIC', v.zso))], B.open));
      const rows = [];
      pl.xvs.forEach(v => { rows.push([c('XIC', v.sol), c('XIO', v.zso)], [c('XIO', v.sol), c('XIO', v.zsc)]); });
      R.push(ton('A valve not where it was sent: sent open and not open, or sent shut and not on its seat', rows, T.valve, TMR.valve));
      R[R.length - 1].links.forEach(row => { row[0] = true; row[2] = true; }); // each pair of contacts is a branch
      R.push(otl('Valve fault after 5 s: shut the valves, hold the pumps off', [[c('XIC', T.valve + '/DN')]], B.vflt));
      R.push(otu('RESET on the HMI clears the valve fault', [[c('XIC', RS)]], B.vflt));
    }
    for (const p of pl.pumps) {
      // (a valve fault shuts the valves, so VALVES_OPEN drops with it)
      const ok = [].concat(B.open ? [c('XIC', B.open)] : [], p.lsl ? [c('XIC', p.lsl)] : []);
      if (p.aodd) { R.push(ote(`Air to ${p.id} while the filler runs${ok.length ? ', the valves are open and the tank has drink' : ''}`, [[c('XIC', FR)].concat(ok)], p.air)); continue; }
      const why = [B.open ? 'every valve reports open' : '', p.lsl ? `${p.tank} has drink (LSL-${numOf(p.tank)})` : ''].filter(Boolean);
      const row = [c('XIC', FR), c('XIC', p.auto)].concat(p.fts ? [c('XIO', p.fts.bit)] : [], p.dryT ? [c('XIO', p.dryT.bit)] : []);
      // six contacts at most: the filler, Auto, the two trips, the valves and the tank
      R.push(ote(`Run ${p.id} in Auto while the filler runs${why.length ? ' and ' + list(why) : ''}`, [row.concat(ok)], p.start));
      if (p.fts) {
        R.push(ton(`${p.id} failed to start: started, but no run signal from its ${p.vfd ? 'drive' : 'starter'}`, [[c('XIC', p.start), c('XIO', p.run)]], p.fts.tmr, TMR.fts));
        R.push(otl(`Trip ${p.id} after 3 s with no run signal`, [[c('XIC', p.fts.tmr + '/DN')]], p.fts.bit));
        R.push(otu(`RESET on the HMI, or ${p.id}'s switch out of Auto, clears its failed-to-start trip`, [[c('XIC', RS)], [c('XIO', p.auto)]], p.fts.bit, [[0, 0], [0, 1]]));
      }
      if (p.dryT) {
        const none = p.dry.how === 'psl' || p.dry.how === 'fsl' ? c('XIO', p.dry.addr) : cmp('LES', p.dry.addr, p.dry.k);
        R.push(ton(`${p.id} running dry: it runs, but ${p.dry.by} sees ${dryWord(p.dry)}${p.dry.how === 'pt' ? ' (under 0.5 bar)' : ''}`, [[c('XIC', p.run), none]], p.dryT.tmr, TMR.dry));
        R.push(otl(`Trip ${p.id} after 5 s of ${dryWord(p.dry)}`, [[c('XIC', p.dryT.tmr + '/DN')]], p.dryT.bit));
        R.push(otu(`RESET on the HMI, or ${p.id}'s switch out of Auto, clears its dry-run trip`, [[c('XIC', RS)], [c('XIO', p.auto)]], p.dryT.bit, [[0, 0], [0, 1]]));
      }
    }
    // (Part 5b) the drink's temperature: a PI loop on the transmitter, TV-1xx on the output card, while the filler runs.
    // A cooling valve has to open more when the drink is warmer than the setpoint: E = PV - SP (the PID's .CA bit set)
    if (pl.tic) { const t = pl.tic; R.push(rung(`${t.name}: hold the drink at ${t.sp.toFixed(1)} °C while the filler runs. ${t.tv} cools: more open when the drink is warm, so E = PV - SP`, [[c('XIC', FR)]], { op: 'PID', addr: t.cv, src: t.pv, pre: t.sp, kp: t.kp, ki: t.ki, ca: 1 })); }
    return { version: 1, rungs: R };
  }

  // ---------- Reading the world: the same I/O list for the bench and the hall ----------
  // W: { filler(), hoa(id), run(id), pos(id), tank(id) -> { level, low, high }, sw(id), comp(id) -> { run, ok }, cp() -> { ok, run }, reset(), val(src) }
  function readIns(pl, W) {
    const I = new Array(16).fill(false);
    for (const x of pl.ins) {
      const s = x.src, k = pt(x.addr);
      I[k] = s.k === 'filler' ? !!W.filler() : s.k === 'auto' ? W.hoa(s.id) === 'auto' : s.k === 'run' ? !!W.run(s.id)
        : s.k === 'zso' ? W.pos(s.id) >= 0.98 && !(W.flt && W.flt.zso && W.flt.zso[s.id]) : s.k === 'zsc' ? W.pos(s.id) <= 0.02
          : s.k === 'lsl' ? !W.tank(s.id).low : s.k === 'lsh' ? !W.tank(s.id).high : s.k === 'sw' ? !!W.sw(s.id)
            : s.k === 'crun' ? !!W.comp(s.id).run : s.k === 'cok' ? !!W.comp(s.id).ok : s.k === 'cpok' ? !!W.cp().ok : s.k === 'cprun' ? !!W.cp().run
              : s.k === 'reset' ? !!W.reset() : false;
    }
    return I;
  }
  const readAI = (pl, W) => pl.ai.map(x => W.val(x.src));
  // A valve moving toward where it is sent; returns the new position (0 shut .. 1 open)
  function stroke(pos, want, kind, dt) { const s = STROKE[kind] || 1; return want > pos ? Math.min(want, pos + dt / s) : Math.max(want, pos - dt / s); }

  // ---------- The bench: the utilities as a test rig, for the panel test and UCP-1's work order ----------
  class Bench {
    constructor(pl) {
      this.type = TYPE; this.pl = pl; this.events = []; this.flt = {}; this.faults = {};
      this.filler = false; this.resetHeld = false; this.out = new Array(16).fill(false); this.t = 0;
      this.hoa = {}; this.run = {}; this.kT = {}; this.pos = {};
      pl.pumps.forEach(p => { this.hoa[p.id] = 'auto'; this.run[p.id] = false; this.kT[p.id] = 0; });
      pl.xvs.concat(pl.svs).forEach(v => { this.pos[v.id] = 0; });
      this.level = 0.6; this.airP = 7.0; this.temp = 3.6; this.noStart = null; this.stuck = null; this.dry = false; this.cflt = null; this.cpAlm = false;
      const B = this;
      this.W = {
        filler: () => B.filler, hoa: id => B.hoa[id], run: id => B.run[id], pos: id => B.pos[id] || 0,
        tank: () => ({ level: B.level, low: B.level < 0.15, high: B.level > 0.95 }),
        sw: id => { const w = pl.sws.find(x => x.id === id); return w && w.kind === 'ps' ? B.press() >= 0.5 : B.flow(); },
        comp: id => ({ run: true, ok: B.cflt !== id }), cp: () => ({ ok: !B.cpAlm, run: false }), reset: () => B.resetHeld,
        val: s => s.k === 'lt' ? B.level * 100 : s.k === 'p' ? B.press() : s.k === 'dp' ? (B.flow() ? 0.35 : 0) : s.k === 't' ? B.temp : s.k === 'q' ? (B.flow() ? 0.9 : 0) : s.k === 'ap' ? B.airP : 0
      };
    }
    // the pump makes pressure whenever it runs with drink in it (against shut valves too); drink flows with the valves open
    wet() { return this.pl.pumps.some(p => this.run[p.id]) && this.level >= 0.15 && !this.dry; }
    press() { return this.wet() ? 2.4 : 0.05; }
    flow() { return this.wet() && this.pl.xvs.every(v => this.pos[v.id] >= 0.98); }
    inputs() { return readIns(this.pl, this.W); }
    analog() { return readAI(this.pl, this.W); }
    applyOutputs(O) { this.out = O.slice(); }
    step(dt) {
      this.t += dt;
      for (const p of this.pl.pumps) {
        if (p.aodd) { this.run[p.id] = !!this.out[pt(p.air)] && this.airP >= AODD_MIN; continue; }
        const want = this.hoa[p.id] === 'hand' || (this.hoa[p.id] === 'auto' && !!this.out[pt(p.start)] && this.noStart !== p.id);
        // the starter: CR-1xx's contact closes the Auto circuit, K1 pulls in a moment later
        this.kT[p.id] = want ? this.kT[p.id] + dt : 0;
        this.run[p.id] = want && this.kT[p.id] >= 0.08;
      }
      for (const v of this.pl.xvs.concat(this.pl.svs)) {
        if (this.stuck === v.id) continue;
        const want = !!this.out[pt(v.sol)] && (v.kind === 'solenoid' || this.airP >= AIR_OPEN) ? 1 : 0;
        this.pos[v.id] = stroke(this.pos[v.id], want, v.kind, dt);
      }
    }
  }

  // The bench run: what it does, and what it checks. Works for runSimTest (UCP-1's work order on the terminal) and for
  // benchRun (the panel test, through your wiring).
  function test(pl) {
    const P1 = pl.pumps.find(p => !p.aodd && p.fts), V1 = pl.xvs[0], D1 = pl.pumps.find(p => p.dryT), L1 = pl.pumps.find(p => p.lsl);
    // the valves' stroke: a pump waits for it before it starts
    const sk = pl.xvs.reduce((a, v) => Math.max(a, STROKE[v.kind] || 1), 0);
    const script = [{ t: 1.2, prop: { filler: true } }, { t: 6, prop: { filler: false } }], marks = [1, 5, 8];
    let t = 8, tA = null, tB = null, tC = null, tD = null;
    if (P1) { tA = t + 0.5; script.push({ t: tA, prop: { noStart: P1.id, filler: true } }, { t: tA + 7, prop: { noStart: null } }, { t: tA + 7, set: { 10: true } }, { t: tA + 7.4, set: { 10: false } }); t = tA + 10; marks.push(tA + 6.5, t); }
    if (V1) { script.push({ t: t + 0.5, prop: { filler: false } }); tB = t + 1 + sk; script.push({ t: tB, prop: { stuck: V1.id } }, { t: tB + 0.5, prop: { filler: true } }, { t: tB + 8, prop: { stuck: null } }, { t: tB + 8, set: { 10: true } }, { t: tB + 8.4, set: { 10: false } }); t = tB + 12; marks.push(tB + 3, tB + 7.5, t); }
    if (!P1 && !V1) { script.push({ t: t + 0.5, prop: { filler: true } }); t += 4; }
    if (D1) { tC = t + 0.5; script.push({ t: tC, prop: { dry: true } }, { t: tC + 7, prop: { dry: false } }, { t: tC + 7, set: { 10: true } }, { t: tC + 7.4, set: { 10: false } }); t = tC + 10; marks.push(tC + 6.5, t); }
    if (L1) { tD = t + 0.5; script.push({ t: tD, prop: { level: 0.1 } }, { t: tD + 2, prop: { level: 0.6 } }); t = tD + 5; marks.push(tD + 1.5, t); }
    script.push({ t: t + 0.5, prop: { filler: false } });
    const seconds = t + 2.5;
    const snapAt = new Set(marks.map(x => Math.round(x * 100)));
    const watch = (sim, tt, O, log) => {
      log.tr = log.tr || {}; log.snap = log.snap || {}; log.prev = log.prev || [];
      O.forEach((v, k) => { if (!!v !== !!log.prev[k]) (log.tr[k] = log.tr[k] || []).push([tt, !!v]); });
      log.prev = O.map(Boolean);
      const i = Math.round(tt * 100); if (snapAt.has(i)) log.snap[i] = { out: O.map(Boolean), run: Object.assign({}, sim.run), pos: Object.assign({}, sim.pos) };
    };
    const S = (log, at) => log.snap && log.snap[Math.round(at * 100)];
    const firstOn = (log, k, a, b) => ((log.tr && log.tr[k]) || []).find(([x, v]) => v && x >= a && x <= b);
    const onIn = (log, k, a, b) => ((log.tr && log.tr[k]) || []).some(([x, v]) => v && x >= a && x <= b);
    const names = a => list(a.map(x => x.id));
    const motors = pl.pumps, valves = pl.xvs.concat(pl.svs);
    const checks = (sim, log) => {
      const out = [], s1 = S(log, 1), s5 = S(log, 5), s8 = S(log, 8);
      out.push([s1 && !s1.out.some(Boolean), 'At rest, with the filler stopped: every output off', `At rest, with the filler stopped, UCP-1 already has ${s1 ? list(pl.outs.filter(x => s1.out[pt(x.addr)]).map(x => x.tag)) : 'outputs'} on`]);
      if (valves.length) out.push([s5 && valves.every(v => s5.pos[v.id] >= 0.98), `The filler started: ${names(valves)} opened`, `The filler started, but ${s5 ? names(valves.filter(v => s5.pos[v.id] < 0.98)) : 'the valves'} didn't open`]);
      if (motors.length) {
        const late = pl.xvs.length ? motors.filter(p => { const k = pt(p.aodd ? p.air : p.start), f = firstOn(log, k, 1, 5); return f && pl.xvs.some(v => { const o = firstOn(log, pt(v.sol), 0, 5); return !o || f[0] < o[0] + STROKE[v.kind] * 0.9; }); }) : [];
        out.push([s5 && motors.every(p => s5.run[p.id]) && !late.length, `${names(motors)} started${pl.xvs.length ? ' once ' + names(pl.xvs) + ' reported open' : ''}`,
          late.length ? `${names(late)} started before ${names(pl.xvs)} reported open: a pump against a shut valve` : `The filler started, but ${s5 ? names(motors.filter(p => !s5.run[p.id])) || 'the pump' : 'the pump'} didn't run`]);
      }
      out.push([s8 && !s8.out.some(Boolean) && motors.every(p => !s8.run[p.id]), `The filler stopped: ${motors.length ? names(motors) + ' stopped' + (valves.length ? ' and ' : '') : ''}${valves.length ? names(valves) + ' shut' : ''}${!motors.length && !valves.length ? 'nothing to stop' : ''}`,
        'The filler stopped, but ' + (s8 ? list(pl.outs.filter(x => s8.out[pt(x.addr)]).map(x => x.tag)) || 'a pump' : 'something') + ' stayed on']);
      if (P1) {
        const k = pt(P1.start), on = firstOn(log, k, tA, tA + sk + 1), off = on && ((log.tr[k] || []).find(([x, v]) => !v && x > on[0] && x < tA + 7));
        const dt = on && off ? off[0] - on[0] : null, sA = S(log, tA + 6.5);
        out.push([dt !== null && dt >= 2.8 && dt <= 3.4 && sA && !sA.out[k], `${P1.id}'s ${P1.vfd ? 'drive' : 'starter'} didn't answer: ${P1.tag}_START dropped ${dt !== null ? dt.toFixed(1) : '3'} s later (failed to start) and stayed off`,
          !on ? `${P1.tag}_START never came on with the filler running` : dt === null ? `${P1.id}'s ${P1.vfd ? 'drive' : 'starter'} didn't answer, and ${P1.tag}_START stayed on: nothing trips a pump that doesn't start` : `${P1.tag}_START dropped ${dt.toFixed(1)} s after it came on, not 3 s`]);
        const sR = S(log, tA + 10);
        out.push([sR && sR.run[P1.id], `After RESET on the HMI, ${P1.id} started again`, `After the fault was cleared and RESET pressed, ${P1.id} didn't start again`]);
      }
      if (V1) {
        const pumpsOn = motors.filter(p => onIn(log, pt(p.aodd ? p.air : p.start), tB, tB + 7.5)), s3 = S(log, tB + 3), s7 = S(log, tB + 7.5);
        out.push([!pumpsOn.length, `${V1.id} stuck shut: no open signal from its switch top, so ${names(motors) || 'no pump'} didn't start`, `${V1.id} stuck shut, but ${names(pumpsOn)} started against it`]);
        out.push([s3 && s3.out[pt(V1.sol)] && s7 && !valves.some(v => s7.out[pt(v.sol)]), `5 s later UCP-1 called a valve fault and shut the valves`, s3 && !s3.out[pt(V1.sol)] ? `${V1.tag}_SOL wasn't on with the filler running` : `${V1.id} sat 5 s without reaching open, and nothing called a valve fault`]);
        const sR = S(log, tB + 12);
        out.push([sR && motors.every(p => sR.run[p.id]) && valves.every(v => sR.pos[v.id] >= 0.98), 'After RESET on the HMI the valves opened and the pumps started again', 'After the valve was freed and RESET pressed, the line didn\'t start again']);
      }
      if (D1) {
        const k = pt(D1.start), sD = S(log, tC + 6.5), off = ((log.tr && log.tr[k]) || []).find(([x, v]) => !v && x > tC && x < tC + 7);
        const dt = off ? off[0] - tC : null;
        const w = dryWord(D1.dry);
        out.push([dt !== null && dt >= 4.9 && dt <= 5.6 && sD && !sD.out[k], `${D1.id} ran dry, ${w} at ${D1.dry.by}: UCP-1 tripped it ${dt !== null ? dt.toFixed(1) : '5'} s later`,
          dt === null ? `${D1.id} ran dry with ${w} at ${D1.dry.by}, and nothing tripped it` : `${D1.id} tripped ${dt.toFixed(1)} s after it ran dry, not 5 s`]);
        const sR = S(log, tC + 10);
        out.push([sR && sR.run[D1.id], `After RESET on the HMI, ${D1.id} started again`, `After the drink came back and RESET was pressed, ${D1.id} didn't start again`]);
      }
      if (L1) {
        const sL = S(log, tD + 1.5), sR = S(log, tD + 5);
        out.push([sL && !sL.run[L1.id], `${L1.tank} low (LSL-${numOf(L1.tank)} open): ${L1.id} stopped`, `${L1.tank} went low and LSL-${numOf(L1.tank)} opened, but ${L1.id} kept running`]);
        out.push([sR && sR.run[L1.id], `The drink came back over LSL-${numOf(L1.tank)}: ${L1.id} ran again`, `The tank filled again, but ${L1.id} didn't restart`]);
      }
      return out;
    };
    // (Part 5c) the moment each check looks at, in the same order, for the test timeline's marker
    const at = [1].concat(valves.length ? [5] : [], motors.length ? [5] : [], [8], P1 ? [tA + 6.5, tA + 10] : [], V1 ? [tB + 7.5, tB + 7.5, tB + 12] : [],
      D1 ? [tC + 6.5, tC + 10] : [], L1 ? [tD + 1.5, tD + 5] : []);
    return { kind: 'run', runs: [{ name: 'The integrator\'s bench run', seconds, script, watch, checks, at }] };
  }

  // The panel test's bench run: the integrator's program through your wiring (panel.js commission)
  // opts: { tap, program (Part 5c: yours instead of the integrator's), name, trace (record it for the test timeline) }
  function benchRun(f, sys, opts) {
    const PN = P.PANEL, pl = plan(f); if (!pl) return { name: 'The integrator\'s bench run', pass: false, lines: [{ pass: false, text: 'Your product piping is not in service: there is nothing for UCP-1 to run.' }], why: [] };
    useRanges(pl);
    const T = test(pl).runs[0], sim = new Bench(pl), plc = new P.PLC(), log = {}, keys = { 10: 'resetHeld' };
    const pm = sys && PN ? benchMachine(pl, sys) : null, tap = opts && opts.tap, name = (opts && opts.name) || T.name;
    plc.load((opts && opts.program) || program(pl));
    const rec = opts && opts.trace && P.trace ? P.trace.recorder(plc, { name, seconds: T.seconds, key: TYPE }) : null;
    const script = T.script.slice().sort((a, b) => a.t - b.t); let si = 0;
    const n = Math.round(T.seconds * 100);
    for (let i = 0; i < n; i++) {
      const t = i / 100;
      while (si < script.length && script[si].t <= t + 1e-9) { const st = script[si++]; if (st.set) for (const k in st.set) sim[keys[k]] = st.set[k]; if (st.prop) Object.assign(sim, st.prop); }
      const raw = sim.inputs(), ma = LX().ai(sim);
      const rin = pm ? PN.inputs(pm, raw, 0.01) : raw;
      plc.setInputs(tap && tap.inputs ? tap.inputs(rin, t, plc, sim) : rin); plc.setAnalog(pm ? PN.ai(pm, ma) : ma);
      if (rec) rec.before(plc);
      plc.scan(10);
      if (rec) rec.after(plc);
      const out = pm ? PN.outputs(pm, plc.O, 0.01) : plc.O;
      sim.applyOutputs(out); sim.step(0.01);
      T.watch(sim, Math.round(t * 100) / 100, out, log);
      if (rec) rec.check(() => T.checks(sim, log));
    }
    const res = T.checks(sim, log), lines = res.map(([ok, yes, no]) => ({ pass: !!ok, text: ok ? yes : no }));
    const pass = lines.every(l => l.pass);
    const run = { name, pass, lines, why: [], note: '', seconds: T.seconds };
    if (rec) {
      const k = lines.findIndex(l => !l.pass); run.trace = rec.end(k, k >= 0 ? lines[k].text : '');
      // a check on a snapshot fails where it looked: the timeline's marker goes there
      if (k >= 0 && T.at && T.at[k] !== undefined) run.trace.fail = { i: Math.min(run.trace.n - 1, Math.round(T.at[k] * 100)), text: lines[k].text, how: 'step' };
    }
    if (pm) { run.panel = PN.benchNotes(pm); if (!pass) run.why = run.panel.slice(); }
    return run;
  }
  // ---------- (Part 5b) The loop test: TIC-1xx on your real product piping ----------
  // Five minutes of the line: the filler fills at the job's pace, stops for 40 s at 2:00 and starts again; from 3:10 the
  // ice water warms from 1.0 to 2.5 °C over 40 s (the ice builder falling behind). UCP-1 runs prog (the integrator's if
  // none). Checks: the drink at the filler inside QA's 2-6 °C for 95 % of the filling time after the first minute,
  // settled within 0.5 °C of the setpoint over the last 50 s, and the valve not swinging end to end (no more than 3).
  const LOOP = { seconds: 300, from: 60, stop: [120, 160], warm: [190, 230, 2.5], last: 250, band: 0.5, swings: 3 };
  function loopRun(f, prog, opts) {
    const pl = plan(f), PI = PIPE(), M = P.MK; if (!pl || !pl.tic) return null;
    const c = ctxOf(f), rt = PI.runtime(c.pipe.sys, c.pipe.ctx), tc = pl.tic;
    useRanges(pl);
    const filler = { type: 'filler', lights: [false] };
    const line = { product: rt, stations: [filler], air: { pl: { p: 6.5 }, read: () => ({ state: 'load', p: 6.5, trip: false }) }, sump: null };
    const cell = new Cell(pl, line), plc = new P.PLC(); cell.tvPos = rt.ticStart(tc.hx, TIC.sp) || 0;
    // your UCP-1 panel's wiring (opts.panel): TV-1xx's positioner gets what its loop is wired to
    const PN = P.PANEL, bm = opts && opts.panel && PN ? benchMachine(pl, opts.panel) : null;
    plc.load(prog || program(pl));
    const TRC = opts && opts.trace && P.trace ? P.trace : null;
    const rec = TRC ? TRC.recorder(plc, { name: `${tc.name}: the drink's temperature`, seconds: LOOP.seconds, key: TYPE }) : null;
    // the filler: fills a bottle (its weight in grams) and indexes the next one in, at the job's pace
    const sz = M && M.sizesOf ? M.sizesOf(f)[0] : 500, g = sz === 1000 || sz === '1000' ? 1025 : 525, nv = c.pipe.ctx.valves || 1;
    const cy = nv * 900 / (f.rate || 480);
    let fillG = 0, idx = 0;
    const ice0 = PI.HEAT.ice;
    const n = Math.round(LOOP.seconds * 100), at = { n: 0, ok: 0 }, last = { lo: Infinity, hi: -Infinity, cv: 0, pos: 0, k: 0 }, sw = { n: 0, side: 0 };
    // bandOk: the drink in QA's band while filling; it keeps its value while the filler is stopped, so the timeline
    // marks where the drink first went out (not where the filler started again)
    let qw = 0, qn = 0, worst = null, bandOk = true;
    for (let i = 0; i < n; i++) {
      const t = i / 100, running = !(t >= LOOP.stop[0] && t < LOOP.stop[1]);
      if (t >= LOOP.warm[0]) rt.th.ice = ice0 + (LOOP.warm[2] - ice0) * Math.min(1, (t - LOOP.warm[0]) / (LOOP.warm[1] - LOOP.warm[0]));
      filler.lights[0] = running;
      if (rec) rec.before(plc);
      plc.setInputs(cell.inputs()); plc.setAnalog(LX().ai(cell));
      plc.scan(10);
      cell.applyOutputs(plc.O); cell.setAO(bm ? PN.ao(bm, plc.AO) : plc.AO); cell.step(0.01);
      // a bottle under the valve fills until its weight; then the next one indexes in
      let open = false;
      if (running) { if (idx > 0) idx -= 0.01; else { open = true; } }
      const gs = rt.fill(0.01, open, running);
      if (open) { fillG += gs * 0.01; if (fillG >= g) { fillG = 0; idx = Math.max(1.0, cy - g / Math.max(1, gs)); } }
      if (rec) rec.after(plc);
      const tf = rt.drinkT(), pv = rt.read(tc.tt).t, pos = rt.tv(tc.hx);
      if (t >= LOOP.from && running) { at.n++; bandOk = tf >= TIC.lo && tf <= TIC.hi; if (bandOk) at.ok++; else if (!worst || Math.abs(tf - TIC.sp) > Math.abs(worst.t - TIC.sp)) worst = { t: tf, at: t }; }
      if (t >= LOOP.last) { last.lo = Math.min(last.lo, pv); last.hi = Math.max(last.hi, pv); last.cv += plc.AO[+tc.cv.split('.')[1]] || 0; last.pos += pos * 100; last.k++; }
      if (t >= LOOP.from) { const side = pos <= 0.2 ? -1 : pos >= 0.8 ? 1 : 0; if (side && sw.side && side !== sw.side) sw.n++; if (side) sw.side = side; }
      if (running) { const e = rt.read(tc.hx); if (e) { qw += e.qw || 0; qn++; } }
      if (rec) rec.check(() => [[bandOk, '', ''], [t < LOOP.last || Math.abs(pv - TIC.sp) <= LOOP.band, '', ''], [sw.n <= LOOP.swings, '', '']]);
    }
    const share = at.n ? at.ok / at.n : 0, cvL = last.k ? last.cv / last.k : 0, posL = last.k ? last.pos / last.k : 0, off = Math.max(Math.abs(last.lo - TIC.sp), Math.abs(last.hi - TIC.sp));
    const lines = [], fx = x => x.toFixed(1), mmss = x => { const q = Math.round(x); return Math.floor(q / 60) + ':' + String(q % 60).padStart(2, '0'); };
    // the loop in the program that was tested: the PID that writes the valve's output
    const pr = prog || program(pl), pid = ((pr && pr.rungs) || []).map(r => r.out).find(o => o && o.op === 'PID' && o.addr === tc.cv) || null;
    lines.push({ pass: share >= 0.95, text: share >= 0.95 ? `The drink at the filler stayed between ${TIC.lo} and ${TIC.hi} °C (QA's spec) ${Math.round(share * 100)}% of the filling time after the first minute`
      : `The drink at the filler was outside QA's ${TIC.lo}-${TIC.hi} °C for ${Math.round((1 - share) * 100)}% of the filling time after the first minute (${fx(worst.t)} °C at ${mmss(worst.at)}).` });
    const settled = off <= LOOP.band;
    // the integral time Kp / Ki (s): a loop on a 20 s exchanger with a thermowell wants about 20 s; under 10 s it is the
    // integral that makes it swing
    const ti = pid && +pid.ki > 0 ? (+pid.kp || 0) / +pid.ki : Infinity, tooFast = ti < 10;
    let why = '';
    if (!settled) {
      const away = last.lo > TIC.sp + LOOP.band || last.hi < TIC.sp - LOOP.band;
      if (!pid) why = ` No PID writes ${tc.tag.replace('TIC', 'TV')} (${tc.cv}), so ${tc.tv} stays shut and nothing cools the drink.`;
      else if (pid.src !== tc.pv) why = ` The PID's PV is ${P.tagOf ? P.tagOf(pid.src) || pid.src : pid.src}, not ${tc.tt}'s tag: it is steering by the wrong measurement.`;
      else if (Math.abs((+pid.pre || 0) - TIC.sp) > 0.05) why = ` The PID's setpoint is ${+pid.pre || 0} °C: QA's spec is ${fx(TIC.sp)} °C.`;
      else if (cvL > 50 && posL < 5) why = ` ${tc.name} writes ${Math.round(cvL)}% but ${tc.tv} stays shut: no current reaches its positioner. Check its two wires on the OF4 (+ on AO, − on AR of its channel).`;
      else if (last.hi < TIC.sp - LOOP.band && cvL > 5) why = ` ${tc.tv} stayed ${Math.round(cvL)}% open with the drink colder than the setpoint: the loop pushes the wrong way. A cooling valve has to open more when the drink is warm: E = PV - SP.`;
      else if (last.lo > TIC.sp + LOOP.band && cvL < 1) why = ` ${tc.tv} stayed shut with the drink warmer than the setpoint: the loop pushes the wrong way. A cooling valve has to open more when the drink is warm: E = PV - SP.`;
      else if (last.lo > TIC.sp + LOOP.band && cvL > 90) why = ` ${tc.tv} is wide open and the drink is still warm: the exchanger can't take out more (more plates, or colder ice water).`;
      else if (away && !(+pid.ki > 0)) why = ' It settled off the setpoint: with no integral (Ki 0) a loop always keeps an offset. Add some Ki.';
      else if (away) why = ' It is still working its way to the setpoint: too little gain. Raise Kp, then Ki.';
      else why = ` It kept swinging around the setpoint.${tooFast ? ` The integral is too fast for the exchanger (Kp / Ki = ${fx(ti)} s): lower Ki.` : ' Too much gain for the valve and the exchanger: lower Kp.'}`;
    }
    lines.push({ pass: settled, text: settled ? `Settled: ${tc.tt} within ${LOOP.band} °C of ${fx(TIC.sp)} °C over the last 50 s`
      : `Not settled: ${tc.tt} read ${fx(last.lo)} to ${fx(last.hi)} °C over the last 50 s, more than ${LOOP.band} °C off ${fx(TIC.sp)} °C.${why}` });
    lines.push({ pass: sw.n <= LOOP.swings, text: sw.n <= LOOP.swings ? `${tc.tv} steady: ${sw.n ? `it swung end to end ${sw.n} time${sw.n > 1 ? 's' : ''}` : 'it never swung end to end'}`
      : `${tc.tv} swung end to end ${sw.n} times: a valve that hunts like that wears out its packing and positioner.${tooFast ? ` The integral is too fast for the exchanger (Kp / Ki = ${fx(ti)} s): lower Ki.` : ' Too much gain: lower Kp.'}` });
    for (const l of lines) l.loop = tc.cv; // main.js points at the PID rung that writes the valve
    const pass = lines.every(l => l.pass);
    const run = { name: `${tc.name}: the drink's temperature`, pass, lines, why: [], seconds: LOOP.seconds, ice: qn ? qw / qn : 0, share, swings: sw.n, settled: [last.lo, last.hi] };
    if (rec) { const k = lines.findIndex(l => !l.pass); run.trace = { runs: [rec.end(k, k >= 0 ? lines[k].text : '')] }; }
    return run;
  }
  // ---------- (Part 5c) Your own program for UCP-1 ----------
  // The starter rungs: each transmitter's raw 4-20 mA scaled into its tag, as the integrator's program does
  function starterRungs(pl) {
    const L = LX(); if (!pl || !L) return { version: 1, rungs: [] };
    return { version: 1, rungs: pl.ai.map(x => ({ comment: `Scale ${x.tag}_RAW (4-20 mA) into ${x.tag}, ${x.range[0]}-${x.range[1]} ${x.range[2]}`, rows: [new Array(P.COLS).fill(null)], links: [],
      out: { op: 'CPT', addr: x.addr, expr: L.scaleExpr(pt(x.addr), x.range[0], x.range[1]) } })) };
  }
  // The loop check: a loop calibrator on each transmitter's channel at 4, 12 and 20 mA (half a second each), and what its
  // scaled tag reads: within 0.5 % of its span of the drawing's range. The HMI's readings and alarms all read these tags.
  const LCHK = { ma: [4, 12, 20], hold: 0.5, tol: 0.005 };
  function loopCheck(pl, prog, opts) {
    const L = LX(), plc = new P.PLC(), name = 'Loop check: each transmitter at 4, 12 and 20 mA';
    plc.load(prog);
    const rec = opts && opts.trace && P.trace ? P.trace.recorder(plc, { name, seconds: LCHK.ma.length * LCHK.hold, key: TYPE }) : null;
    const ins = new Array(16).fill(false), got = pl.ai.map(() => []), per = Math.round(LCHK.hold * 100);
    const want = (x, ma) => L.fromMA(ma, x.range[0], x.range[1]), tol = x => Math.abs(x.range[1] - x.range[0]) * LCHK.tol;
    const okNow = (x, ma) => Math.abs((+plc.AI[pt(x.addr)] || 0) - want(x, ma)) <= tol(x);
    for (const ma of LCHK.ma) {
      const raw = new Array(N_AI).fill(0); for (const x of pl.ai) raw[pt(x.addr)] = ma;
      for (let i = 0; i < per; i++) {
        plc.setInputs(ins); plc.setAnalog(raw);
        if (rec) rec.before(plc);
        plc.scan(10);
        if (rec) { rec.after(plc); rec.check(() => pl.ai.map(x => [okNow(x, ma)])); }
      }
      pl.ai.forEach((x, k) => got[k].push(+plc.AI[pt(x.addr)] || 0));
    }
    const fx = v => (+v || 0).toFixed(2), f1 = v => (Number.isInteger(+v) ? (+v).toFixed(1) : String(+v)), lines = [];
    pl.ai.forEach((x, k) => {
      const g = got[k], u = x.range[2], bad = LCHK.ma.findIndex((ma, i) => Math.abs(g[i] - want(x, ma)) > tol(x));
      if (bad < 0) { lines.push({ pass: true, text: `${x.dev}: ${x.tag} reads ${LCHK.ma.map((ma, i) => fx(g[i])).join(', ')} ${u} at 4, 12 and 20 mA (${x.range[0]}-${x.range[1]} ${u})` }); return; }
      const ma = LCHK.ma[bad], w = want(x, ma), raw = x.tag + '_RAW';
      const why = g.every(v => v === 0) ? `Nothing writes ${x.tag}: scale ${raw} into it with a CPT, ${x.range[0]}-${x.range[1]} ${u} over 4-20 mA (Add starter rungs writes these).`
        : g.every((v, i) => Math.abs(v - LCHK.ma[i]) < 0.01) ? `${x.tag} holds the raw milliamps: scale them, (${raw} - 4.0) * (${f1(x.range[1])} - ${f1(x.range[0])}) / 16.0 + ${f1(x.range[0])}.`
          : `Its drawing says ${x.range[0]}-${x.range[1]} ${u} over 4-20 mA: check the numbers in the CPT that writes ${x.tag}.`;
      lines.push({ pass: false, text: `${x.dev}: ${x.tag} read ${fx(g[bad])} ${u} at ${ma} mA, not ${fx(w)} ${u}. ${why}`, addr: x.addr });
    });
    const pass = lines.every(l => l.pass), run = { name, pass, lines };
    if (rec) { const k = lines.findIndex(l => !l.pass); run.trace = rec.end(k, k >= 0 ? lines[k].text : ''); }
    return run;
  }
  // The work order's test: the loop check, then the integrator's bench run (the filler, a pump that doesn't start, a
  // valve stuck shut, a dry run, a low tank) and, with a TIC, the loop test (5b), all on your program. opts: { panel, trace }
  function ownCommission(prog, f, opts) {
    const pl = plan(f), T = opts && opts.trace && P.trace ? { runs: [] } : null, lines = [], runs = [];
    const done = pass => { const r = { pass, lines, runs }; if (T) r.trace = T; return r; };
    if (!pl) { lines.push({ pass: false, text: 'Your product piping is not in service: there is nothing for UCP-1 to run.' }); return done(false); }
    if (!prog || !prog.rungs || !prog.rungs.length) { lines.push({ pass: false, text: 'The program is empty: write the rungs first (or Add starter rungs for the scaling).' }); return done(false); }
    useRanges(pl);
    const o = { panel: (opts && opts.panel) || null, trace: !!T };
    const r0 = loopCheck(pl, prog, o); runs.push({ name: r0.name, pass: r0.pass }); if (T && r0.trace) T.runs.push(r0.trace);
    lines.push(...(r0.pass ? [{ pass: true, text: `Loop check: ${pl.ai.length > 1 ? `all ${pl.ai.length} transmitters read` : 'the transmitter reads'} right at 4, 12 and 20 mA` }] : r0.lines.filter(l => !l.pass)));
    if (!r0.pass) return done(false);
    const r1 = benchRun(f, o.panel, { program: prog, trace: o.trace, name: 'UCP-1 on the bench' }); runs.push({ name: r1.name, pass: r1.pass }); if (T && r1.trace) T.runs.push(r1.trace);
    lines.push(...r1.lines);
    if (!r1.pass) { for (const w of (r1.why || []).slice(0, 2)) lines.push({ pass: false, text: w }); return done(false); }
    if (pl.tic) {
      const r2 = loopRun(f, prog, o); runs.push({ name: r2.name, pass: r2.pass }); if (T && r2.trace) T.runs.push(...r2.trace.runs);
      lines.push(...r2.lines);
      if (!r2.pass) return done(false);
    }
    return done(true);
  }
  const OWN_WO = 'own-utilities';
  function ownWO(pl, good) {
    const pumps = pl.pumps.map(p => p.id), xv = pl.xvs.map(v => v.id), sv = pl.svs.map(v => v.id), t = pl.tic;
    return {
      id: OWN_WO, num: 'WO-9101', from: 'Commissioning', title: 'Your own program', own: true,
      brief: `UCP-1 came with the integrator's program. Write your own, from a blank project: ${list(pl.ai.map(x => x.dev))} scaled into ${pl.ai.length > 1 ? 'their tags' : 'its tag'}${xv.length + sv.length ? `, ${list(xv.concat(sv))} open with the filler` : ''}${pumps.length ? `, ${list(pumps)} in Auto once the way is open, with ${pl.pumps.some(p => p.fts) ? 'the failed-to-start and ' : ''}dry-run trips` : ''}${xv.length ? ', a valve fault' : ''}, RESET from the HMI${t ? `, and ${t.name} holding the drink at ${TIC.sp.toFixed(1)} °C` : ''}. Your tags are in the I/O and data tab, the integrator's names for the trips and timers too.`,
      req: ['Each transmitter\'s tag reads right: a loop calibrator at 4, 12 and 20 mA on its channel',
        'Every output off with the filler stopped; the valves open and the pumps start with the filler, and stop with it',
        'A pump with no run signal trips in 3 s; running dry for 5 s trips it; a valve not where it was sent for 5 s is a valve fault', 'RESET on the HMI clears the trips']
        .concat(t ? [`${t.name}: the drink at the filler inside ${TIC.lo}-${TIC.hi} °C, settled at ${TIC.sp.toFixed(1)} °C, ${t.tv} not hunting (WO-7811's test)`] : []),
      learn: ['The utilities have no START button: the filler running is what asks for them (FILLER_RUN, from CR-F1 on the filler). Everything else is permissives and trips: a pump starts when the way is open and there is drink to pump, and a trip stops it until someone looks.',
        'Scale every analog input once, at the top of the program, into a REAL tag in engineering units. Every rung, alarm and HMI screen then reads bar or °C, and a new transmitter range is one CPT to change.',
        'A trip latches (OTL) and only a person clears it (RESET on the HMI, or the pump\'s switch out of Auto). A trip that clears by itself restarts a pump against whatever tripped it, again and again.',
        'A loop check is how a new transmitter goes in service: a loop calibrator in place of the transmitter, 4, 12 and 20 mA, and the HMI should read the bottom, middle and top of the range.'],
      hints: ['Start with Add starter rungs: the CPT for each transmitter.',
        `Open the valves on FILLER_RUN${pl.bits.vflt ? ' with XIO VALVE_FLT in series' : ''}, then VALVES_OPEN when every switch top reports open${pl.xvs.length ? '' : ' (no air-operated valves here)'}.`,
        `Each pump: FILLER_RUN, its Auto, ${pl.xvs.length ? 'VALVES_OPEN, ' : ''}the tank's low level switch and XIO of each of its trips in series. A trip: TON on start without run (3 s) or running dry (5 s), OTL on the done bit, OTU on RESET.`,
        'Show answer has the integrator\'s program: compare it rung by rung with yours.'],
      answer: good, starter: null, test: { kind: 'own' }
    };
  }

  function benchMachine(pl, sys) { const PN = P.PANEL; return { id: 'pb-' + TYPE, st: TYPE, kind: 'utility', pseudo: true, io: ioOf(pl), loads: [], panel: PN.normSys(sys, TYPE), loto: { power: true } }; }

  // ---------- In the hall: UCP-1 runs the real utilities ----------
  class Cell {
    constructor(pl, line) {
      this.type = TYPE; this.pl = pl; this.line = line; this.events = []; this.flt = {}; this.faults = {};
      this.out = new Array(16).fill(false); this.resetHeld = false; this.startHeld = false; this.stopHeld = false; this.t = 0; this.acc = 0;
      this.pos = {}; pl.xvs.concat(pl.svs).forEach(v => { this.pos[v.id] = 0; });
      this.al = {}; this.active = []; this.m = null;
      const C = this;
      this.W = {
        filler: () => { const s = C.fillerSt(); return !!(s && s.lights && s.lights[0]); },
        hoa: id => { const r = C.pipe(); return r && r.hoa ? r.hoa[id] : 'off'; },
        // the starter's auxiliary contact follows the motor (Part 7b: a pump can slip on its shaft with its motor running)
        run: id => { const r = C.pipe(); return !!(r && (r.motor && r.motor[id] !== undefined ? r.motor[id] : r.st && r.st.run[id])); },
        pos: id => C.pos[id] || 0, flt: C.flt,
        tank: id => { const r = C.pipe(), x = r && r.read(id); return x ? { level: x.level, low: !!x.low, high: !!x.high } : { level: 0, low: true, high: false }; },
        sw: id => { const r = C.pipe(), x = r && r.read(id); return !!(x && x.on); },
        comp: id => { const A = C.line && C.line.air, x = A && A.read(id); return x ? { run: ['load', 'unload', 'run'].includes(x.state), ok: !x.trip && !x.lock } : { run: false, ok: false }; },
        cp: () => { const S = C.line && C.line.sump, T = SUMP() && SUMP().TAGS; if (!S || !T) return { ok: false, run: false }; const pit = S.read(T.pit); return { ok: !(pit && pit.alarm), run: T.pumps.some(id => { const x = S.read(id); return !!(x && x.run); }) }; },
        reset: () => C.resetHeld,
        val: s => {
          if (s.k === 'ap') { const A = C.line && C.line.air, x = A && A.read(s.id); return x ? Math.max(0, x.p + ((C.flt.tOff || {})[s.id] || 0)) : 0; }
          const r = C.pipe(), x = r && r.read(s.id); if (!x) return 0;
          // (Part 7b) flt.tOff: a transmitter reading off (moisture in TT-101's head shunts its RTD: it reads low)
          return s.k === 'lt' ? x.level * 100 : s.k === 'p' ? Math.max(0, x.p) : s.k === 'dp' ? x.p : s.k === 't' ? x.t + ((C.flt.tOff || {})[s.id] || 0) : s.k === 'q' ? Math.abs(x.q) * 1000 : 0;
        }
      };
    }
    pipe() { return this.line ? this.line.product : null; }
    fillerSt() { return this.line ? this.line.stations.find(s => s.type === 'filler' || s.type === 'fillcap') : null; } // (Part 6d) or the monoblock
    airP() { const A = this.line && this.line.air; return A && A.pl ? A.pl.p : 6.5; }
    inputs() { return readIns(this.pl, this.W); }
    analog() { return readAI(this.pl, this.W); }
    applyOutputs(O) { this.out = O.slice(); }
    setAO(a) { this.ao = a ? a.slice(0, 4) : [0, 0, 0, 0]; }
    step(dt) {
      this.t += dt;
      // (Part 7b) a transmitter drifting (flt.tTo): its error creeps toward the target, 0.04 °C (or bar) a second
      if (this.flt.tTo) for (const id in this.flt.tTo) { const o = this.flt.tOff || (this.flt.tOff = {}), now = o[id] || 0, to = this.flt.tTo[id]; o[id] = now + Math.sign(to - now) * Math.min(Math.abs(to - now), dt * 0.04); }
      const rt = this.pipe();
      if (!rt) { // no product piping (a ready-made plant's UCP-1): the compressors' disconnects and the alarms
        const LP = this.m && this.m.lotoPts, A = this.line && this.line.air;
        if (LP && A && A.lockout) for (const c of A.pl.cs) A.lockout(c.id, !!(LP[c.id] && LP[c.id].power === false));
        this.acc += dt; if (this.acc >= 0.1) { this.alarms(this.acc); this.acc = 0; }
        return;
      }
      // (Part 5b) TV-1xx's positioner follows the output card's 4-20 mA at the actuator's speed; no signal (a broken
      // wire, the card off) and the spring shuts it (air to open)
      const tc = this.pl.tic;
      if (tc && rt.setTv) {
        // (Part 7b) flt.tvAir: the positioner's air tube is split, so its signal can't move the valve: the spring shuts it
        const sig = this.flt.tvWire || this.flt.tvAir ? 0 : Math.max(0, Math.min(100, (this.ao || [])[0] || 0)) / 100;
        if (this.tvPos === undefined) this.tvPos = (rt.ticStart ? rt.ticStart(tc.hx, TIC.sp) : rt.tv(tc.hx)) || 0;
        const k = dt / TIC.stroke; this.tvPos += Math.max(-k, Math.min(k, sig - this.tvPos));
        rt.setTv(tc.hx, this.tvPos);
        // the faceplate's trend: a sample a second for 4 minutes (PV, the output, the valve)
        this.ticT = (this.ticT || 0) + dt;
        if (this.ticT >= 1) {
          this.ticT = 0; const r = rt.read(tc.tt), h = this.ticHist || (this.ticHist = []);
          const plc = this.m && this.m.plc, cv = plc && plc.AO ? +plc.AO[+tc.cv.split('.')[1]] || 0 : (this.ao || [])[0] || 0;
          h.push([r ? r.t : NaN, Math.max(0, Math.min(100, cv)), this.tvPos * 100]); if (h.length > 240) h.shift();
        }
      }
      const air = this.airP();
      rt.ctl = rt.ctl || { run: {} };
      // (Part 7b) the lockout points of the pumps and the compressors: a disconnect off means that motor has no power
      const LP = this.m && this.m.lotoPts, A = this.line && this.line.air;
      if (LP) {
        rt.ctl.off = rt.ctl.off || {};
        for (const p of this.pl.pumps) if (!p.aodd) rt.ctl.off[p.id] = !!(LP[p.id] && LP[p.id].power === false);
        if (A && A.lockout) for (const c of A.pl.cs) A.lockout(c.id, !!(LP[c.id] && LP[c.id].power === false));
      }
      // the pumps' Auto circuits: CR-1xx's contact (or the diaphragm pump's air solenoid)
      for (const p of this.pl.pumps) rt.ctl.run[p.id] = p.aodd ? !!this.out[pt(p.air)] && air >= AODD_MIN : !!this.out[pt(p.start)];
      // the valves stroke toward where their solenoids send them (an air-operated one needs air to open); a valve in
      // flt.stuck (a seized stem) stays where it is
      const stuck = this.flt.stuck || {};
      for (const v of this.pl.xvs.concat(this.pl.svs)) {
        if (stuck[v.id]) continue;
        const want = !!this.out[pt(v.sol)] && (v.kind === 'solenoid' || air >= AIR_OPEN) ? 1 : 0;
        this.pos[v.id] = stroke(this.pos[v.id], want, v.kind, dt);
        if (rt.setValve) rt.setValve(v.id, Math.round(this.pos[v.id] * 10) / 10);
      }
      // the valve that tripped the valve fault, seen the moment it latched (the program then shuts them all, and the
      // HMI still has to name it)
      const vb = this.pl.bits && this.pl.bits.vflt, plc = this.m && this.m.plc;
      if (vb && plc) {
        const on = !!plc.read(vb);
        if (on && !this.vfltWas) this.vbad = this.pl.xvs.filter(v => (this.out[pt(v.sol)] ? this.pos[v.id] < 0.98 : this.pos[v.id] > 0.02)).map(v => v.id);
        this.vfltWas = on;
      }
      this.acc += dt; if (this.acc >= 0.1) { this.alarms(this.acc); this.acc = 0; }
    }
    // The HMI's alarms: each condition has to hold for a second; it says so once, and again only after it cleared
    alarms(dt) {
      const m = this.m, plc = m && m.plc;
      if (!plc || plc.mode !== 'RUN' || (m.loto && m.loto.power === false)) { this.since = 0; this.active = []; return; }
      this.since = (this.since || 0) + dt; if (this.since < AL.settle) return;
      const now = conditions(this.pl, plc, this), act = [];
      for (const c of now) {
        const a = this.al[c.id] || (this.al[c.id] = { t: 0, said: false });
        a.t += dt; a.seen = true;
        if (a.t >= AL.on) { act.push(c); if (!a.said) { a.said = true; this.events.push(c.text); } }
      }
      for (const id in this.al) { const a = this.al[id]; if (!a.seen) { a.t = 0; a.said = false; } a.seen = false; }
      this.active = act;
    }
  }
  // What UCP-1's HMI alarms on right now, from the controller's tags (the way FactoryTalk View alarms on them)
  function conditions(pl, plc, mem) {
    const out = [], I = k => !!plc.I[pt(k)], A = a => +plc.AI[pt(a)] || 0, R = a => (plc.IR ? +plc.IR[pt(a)] : NaN), B = b => !!plc.read(b);
    for (const p of pl.pumps) {
      if (p.fts && B(p.fts.bit)) out.push({ id: p.id + ':fts', text: p.vfd
        ? `${p.id} failed to start: no run signal from its drive 3 s after the start. Check the drive (a fault code on its display, Hand-Off-Auto, the 480 V side), then RESET on UCP-1's HMI.`
        : `${p.id} failed to start: no run signal from its starter 3 s after the start. Check its starter (overload, Hand-Off-Auto, the 480 V side), then RESET on UCP-1's HMI.` });
      if (p.dryT && B(p.dryT.bit)) out.push({ id: p.id + ':dry', text: `${p.id} tripped on dry run: ${dryWord(p.dry)} at ${p.dry.by} for 5 s while it ran. Find out why (a shut suction valve, an empty tank, the ${p.dry.how === 'pt' ? 'transmitter' : p.dry.how === 'ft' ? 'meter' : p.dry.how === 'psl' ? 'switch or its setting' : 'switch'}), then RESET on UCP-1's HMI.${p.dry.how === 'fsl' || p.dry.how === 'ft' ? ' (A flow device also sees no flow while the filler waits for bottles: a pressure switch tells running dry from waiting.)' : ''}` });
    }
    if (pl.bits.vflt && B(pl.bits.vflt)) {
      const now = pl.xvs.filter(v => { const sent = !!plc.out()[pt(v.sol)]; return sent ? !I(v.zso) : !I(v.zsc); }).map(v => v.id);
      const bad = mem && mem.vbad && mem.vbad.length ? mem.vbad : now;
      out.push({ id: 'vflt', text: `Valve fault: ${bad.length ? list(bad) : 'a valve'} didn't reach its position in 5 s, so UCP-1 shut the valves and holds the pump off. Check its air and its switch top, then RESET on UCP-1's HMI.` });
    }
    for (const t of pl.tanks) {
      if (t.lsl && !I(t.lsl)) out.push({ id: t.id + ':lsl', text: `${t.id} low level: LSL-${t.n} is open, so the pump waits for drink (the syrup room sends a new batch).` });
      if (t.lsh && !I(t.lsh)) out.push({ id: t.id + ':lsh', text: `${t.id} high level: LSH-${t.n} is open.` });
    }
    for (const c of pl.comps) if (!I(c.ok)) out.push({ id: c.id + ':flt', text: `${c.id} fault: its controller's alarm contact opened. Go and look at its display in the compressor room.` });
    if (pl.low && B(pl.low.bit) && A(pl.low.pt) >= AL.air) out.push({ id: 'airlow', text: `Low air: it was under ${AL.air.toFixed(1)} bar, and it is back. Find out why (a compressor off or tripped, a big leak), then RESET on UCP-1's HMI turns the beacon off.` });
    if (pl.cp && !I(pl.cp.ok)) out.push({ id: 'cp301', text: 'CP-301 alarm: the sump\'s high-level alarm contact opened. Go and look at the pit.' });
    for (const x of pl.ai) {
      const ma = R(x.addr), v = A(x.addr), u = x.range[2];
      if (ma < AL.lo) out.push({ id: x.tag + ':lo', text: `${x.dev} signal fault: ${isNaN(ma) ? 'no' : ma.toFixed(1) + ' mA'} signal, under ${AL.lo} mA: a broken wire or a dead transmitter. Its reading can't be trusted.` });
      else if (ma > AL.hi) out.push({ id: x.tag + ':hi', text: `${x.dev} signal fault: ${ma.toFixed(1)} mA, over ${AL.hi} mA: ${x.src.k === 't' ? 'an open RTD drives it to full scale' : 'the transmitter is over its range or failed high'}.` });
      else if (x.src.k === 'ap' && v < AL.air) out.push({ id: x.tag + ':low', text: `Low air: ${x.dev} reads ${v.toFixed(1)} ${u} (alarm under ${AL.air.toFixed(1)} bar). The machines' regulators are set at 5.5 bar, so they are about to run short: check the compressors.` });
      else if (x.src.k === 't' && v > AL.warm) out.push({ id: x.tag + ':warm', text: `Drink warm: ${x.dev} reads ${v.toFixed(1)} ${u} (alarm over ${AL.warm} °C). Warm drink foams out of the bottles: check the heat exchanger's ice water${pl.tic ? ` and ${pl.tic.name} on this HMI` : ''}.` });
      else if (x.src.k === 't' && pl.tic && x.addr === pl.tic.pv && v < AL.cold && I(pl.filler)) out.push({ id: x.tag + ':cold', text: `Drink cold: ${x.dev} reads ${v.toFixed(1)} ${u} (QA's spec is ${AL.cold.toFixed(0)}-${AL.warm.toFixed(0)} °C). The bottles sweat before the labeler, and the ice water is wasted: check ${pl.tic.name} on this HMI.` });
    }
    return out;
  }

  // ---------- The machine in MACHINES ----------
  function wo(pl, good) {
    const pumps = pl.pumps.map(p => p.id), xv = pl.xvs.map(v => v.id);
    return {
      id: 'WO-U1', num: 'WO-7801', from: 'The utilities integrator', title: 'UCP-1: the integrator\'s utilities program',
      brief: `UCP-1 came with the integrator's program for the utilities as they are piped: ${pumps.length ? list(pumps) + ' run' + (pumps.length > 1 ? '' : 's') + ' in Auto with the filler' : 'no pump to run'}${xv.length ? `, after ${list(xv)} report open` : ''}. Download and test runs it on the integrator's bench: the filler starts and stops, ${pl.pumps.some(p => p.fts) ? 'a starter that doesn\'t answer trips, ' : ''}${xv.length ? 'a valve that sticks is a valve fault, ' : ''}and RESET on the HMI clears the trips.${pl.tic ? ` ${pl.tic.name}, the drink temperature loop, is QA's job: WO-7811.` : ''} Writing UCP-1's whole program yourself is WO-9101.`,
      req: ['Every output off with the filler stopped', 'The valves open and the pumps start with the filler, and stop with it', 'A pump with no run signal trips in 3 s; running dry (no pressure or no flow) for 5 s trips it; a valve not where it was sent for 5 s is a valve fault', 'RESET on the HMI clears the trips'],
      learn: ['An interposing relay (CR-1xx) lets a 24 V DC PLC output switch a starter\'s 120 V AC Auto circuit: the PLC\'s output card never sees the starter\'s voltage.',
        'A switch top on an air-operated valve tells the PLC where the valve really is. Start a pump only once the valves on its way report open: a pump against a shut valve heats up, or, if it is a positive displacement pump, bursts something.',
        'Failed-to-start: the PLC asked for the motor but its starter\'s auxiliary contact never closed (the overload is out, the switch isn\'t in Auto, the 480 V side is off). The trip latches so the pump doesn\'t try again and again.',
        'Fail-safe switches: the level switches and the alarm contacts are made in the normal state, so a broken wire looks like the alarm, not like everything being fine.',
        'Alarms on analog values live in the HMI (FactoryTalk View alarms on the scaled tags): low air, warm drink, and a signal under 3.6 mA or over 20.5 mA, which is a wiring or transmitter fault, not a real reading.'],
      hints: ['Look at the rung that runs the pump: every condition is a contact in series.', 'The trips are OTL on a timer\'s done bit, and OTU on RESET or the switch out of Auto.'],
      answer: good, starter: good, test: test(pl)
    };
  }
  // (Part 5b) TIC-1xx as the integrator's start-up engineer left it: E = SP - PV (the wrong way for a cooling valve)
  // and no integral. UCP-1 runs it until you fix it (WO-7811).
  const TIC_WO = 'WO-U2';
  function ticStarter(pl, good) {
    const p = clone(good), r = pl.tic && p.rungs.find(x => x.out && x.out.op === 'PID' && x.out.addr === pl.tic.cv);
    if (!r) return p;
    r.comment = `${pl.tic.name}: hold the drink at ${pl.tic.sp.toFixed(1)} °C while the filler runs (start-up settings)`;
    r.out.kp = 40; r.out.ki = 0; delete r.out.ca;
    return p;
  }
  function ticWO(pl, good) {
    const t = pl.tic;
    return {
      id: TIC_WO, num: 'WO-7811', from: 'QA', title: `${t.name}: keep the drink cold`,
      brief: `QA wants the drink at the filler at ${TIC.sp.toFixed(1)} °C, in spec from ${TIC.lo} to ${TIC.hi} °C: warmer and it foams out of the bottles, colder and the bottles sweat before the labeler and the ice water is wasted. ${t.tv} on ${t.hx}'s ice water used to be set by hand. Now UCP-1 drives it from ${t.tt} with ${t.name}, a PID loop out through the 5069-OF4 in slot 4, but the integrator's start-up engineer left the loop half done. Watch it on the live trend, fix the PID and tune it. The test runs five minutes of the line: the filler stops for 40 s, and the ice water warms from 1.0 to 2.5 °C.`,
      req: [`${t.tt} settles within ${LOOP.band} °C of ${TIC.sp.toFixed(1)} °C`, `The drink at the filler stays between ${TIC.lo} and ${TIC.hi} °C for 95% of the filling time after the first minute, through the filler stop and the ice water warming`, `${t.tv} doesn't hunt from end to end (${LOOP.swings} swings at most)`],
      learn: [`${t.tv} is air to open: its positioner turns the 4-20 mA from the card into air on the actuator, 4 mA shut and 20 mA wide open. With no signal or no air its spring shuts it, so a broken wire warms the drink instead of freezing the pipe.`,
        'The control action: Studio 5000\'s PID picks it with the .CA bit, E = SP - PV or E = PV - SP. It follows what the output does to the process: opening a heating valve raises the temperature (E = SP - PV), opening a cooling valve lowers it (E = PV - SP). The wrong one runs to an end and stays there.',
        'Proportional alone always leaves an offset: it takes some error to hold the valve open. The integral (Ki, per second like the PID\'s .KI) keeps moving the output while any error is left, until there is none.',
        `The integral time is Kp / Ki seconds. A good first try is the process's own time: ${t.tt} answers a valve change in about 20 s (the exchanger, then its thermowell), so Ki = Kp / 20. Much faster and the loop swings; much slower and it takes minutes to come back after a stop.`,
        `Tune it with the trend: put ${t.tt.replace('-', '')} (the PV) and ${t.tv.replace('-', '')} (the output) on the live trend, make a change (a filler stop is a good one) and watch. An overshoot that dies out in a swing or two is right; a valve that keeps hunting has too much gain.`],
      hints: [`Put ${t.tt.replace('-', '')} and ${t.tv.replace('-', '')} on the live trend (the terminal's Trends tab, Live) with the line running. When the drink gets colder, which way does ${t.tv.replace('-', '')} go?`,
        `In the PID box, the Action row: for a cooling valve it is E = PV - SP.`,
        'With the action right the drink settles a little warm and stays there: the offset proportional alone leaves. Give it some Ki: Kp / 20 is a good start.'],
      answer: good, starter: ticStarter(pl, good), test: { kind: 'loop' }
    };
  }
  // o (a ready-made plant's, site.js): its id and the back wall's z
  function machine(pl, line, o) {
    o = o || {};
    useRanges(pl);
    const io = ioOf(pl), good = program(pl), sim = new Cell(pl, line);
    const Sim = function () { return new Bench(pl); };
    const wos = pl.site ? [airWO(pl, good)] : [wo(pl, good)].concat(pl.tic ? [ticWO(pl, good)] : []);
    const m = { id: o.id || ID, kind: 'utility', st: TYPE, name: NAME, short: SHORT, origin: [SPOT.cx, o.z === undefined ? SPOT.z0 : o.z], rot: 0, io, wos, init: [], good, loads: [], sim, Sim, line, air: false, util: pl, ukey: pl.key };
    sim.m = m;
    return m;
  }
  // factory.js machines(): UCP-1 joins the line's machines once its panel is in service (after the product piping, air
  // and sump are on the line, before the panels are attached)
  function attach(M, f) {
    const i = M.findIndex(m => m.id === ID); if (i >= 0) M.splice(i, 1);
    const PN = P.PANEL; if (!PN || !PN.inService(f, TYPE)) return null;
    const pl = plan(f); if (!pl) return null;
    const host = M.find(m => m.sim && m.sim.line && m.sim.line.product); if (!host) return null;
    const m = machine(pl, host.sim.line); M.push(m);
    // (Part 5c) your own program: its work order first; once it passed, UCP-1 runs it as its own
    m.maker = clone(m.good);
    m.wos = [ownWO(pl, m.good)].concat(m.wos);
    const PR = P.PROGS; if (PR && PR.inService(f, TYPE)) { m.good = clone(f.progs[TYPE].prog); m.ownProg = true; }
    return m;
  }
  // (Part 5b) what UCP-1 runs when its I/O list is new: the integrator's program, with TIC-1xx as its start-up engineer
  // left it until you have fixed it once (WO-7811)
  function startProg(m, s) { if (m.ownProg) return m.good; const w = m.util && m.util.tic && m.wos.find(x => x.id === TIC_WO); return w && !(s && s.done && s.done[TIC_WO]) ? w.starter : m.good; }
  // (Part 5b) main.js boot: a UCP-1 panel you wired before TV-1xx's positioner joined its I/O list (it is out of service)
  function ofNew(f) {
    const PN = P.PANEL, pu = f && f.panels && f.panels[TYPE]; if (!PN || !pu || !pu.installed || PN.inService(f, TYPE)) return false;
    const pl = plan(f); return !!(pl && pl.tic && !String(pu.at || '').includes(pl.tic.tv.replace('-', '') + ':'));
  }
  // main.js: a saved program from another I/O list (the piping changed since) is replaced by the integrator's program
  // for this one, once. Returns true if it did.
  function sync(m, s) {
    if (!m || m.kind !== 'utility' || !s) return false;
    if (s.ukey === m.ukey) return false;
    const fresh = !s.ukey; s.ukey = m.ukey;
    const p = startProg(m, s); s.draft = clone(p); s.plcProg = clone(p);
    return !fresh;
  }

  // ---------- Where it stands, and the checks that go with that ----------
  // Something of yours in UCP-1's spot or its working space: it can't go in
  function spotRect() { return [SPOT.x0, SPOT.x1, SPOT.z0, SPOT.z1 + SPOT.clear]; }
  const overlap = (a, b) => a[0] < b[1] && b[0] < a[1] && a[2] < b[3] && b[2] < a[3];
  function checks(f) {
    const out = [], c = ctxOf(f);
    if (!c) { out.push({ id: 'pipe', pass: false, text: 'Your product piping has to be in service first: UCP-1 runs its pump and valves.' }); return out; }
    const PI = PIPE(), r = spotRect(), hit = [];
    for (const e of c.pipe.sys.eq) { const fp = PI.footprint ? PI.footprint(e) : null; if (fp && overlap(fp, r)) hit.push(e.id); }
    const SU = SUMP(); if (c.sump && SU && SU.pitRect && overlap(SU.pitRect(c.sump.sys), r)) hit.push('the sump pit');
    out.push({ id: 'spot', pass: !hit.length, text: hit.length ? `UCP-1's spot on the back wall right of MSB-1, and the 0.9 m working space in front of it, has ${list(hit)} in it: move ${hit.length > 1 ? 'them' : 'it'} in the pipe planner.` : 'UCP-1\'s spot on the back wall right of MSB-1 is clear, with its 0.9 m working space.' });
    const pl = plan(f);
    if (pl && pl.left.length) out.push({ id: 'left', pass: true, warn: true, text: `UCP-1's cards are full: ${list(pl.left)} stay${pl.left.length > 1 ? '' : 's'} as ${pl.left.length > 1 ? 'they are' : 'it is'} now.` });
    return out;
  }

  // ---------- What the HUD, the readout and the HMI show ----------
  function readout(m) {
    const pl = m.util, s = m.sim, rows = [], plc = m.plc;
    if (!pl) return rows;
    if (pl.site) for (const c of pl.comps) { const x = s.W.comp(c.id), md = m.line.air.read(c.id).mode; rows.push([c.id, !x.ok ? 'Fault or no power' : md === 'off' ? 'Switched OFF' : x.run ? 'Running' : 'Standing by', !x.ok ? 'bad' : md === 'off' ? 'warm' : '']); }
    else rows.push(['Filler', s.W.filler() ? 'Running: UCP-1 runs the utilities' : 'Stopped']);
    for (const p of pl.pumps) {
      const run = s.W.run(p.id), hoa = s.W.hoa(p.id), tr = plc && ((p.fts && plc.read(p.fts.bit)) ? 'failed to start' : (p.dryT && plc.read(p.dryT.bit)) ? 'dry run' : '');
      rows.push([p.id, tr ? `Tripped: ${tr}` : `${run ? 'Running' : 'Stopped'} (${hoa === 'auto' ? 'Auto' : hoa === 'hand' ? 'Hand' : 'Off'})`, tr ? 'bad' : hoa !== 'auto' ? 'warm' : '']);
    }
    for (const v of pl.xvs.concat(pl.svs)) { const p = s.pos[v.id] || 0; rows.push([v.id, p >= 0.98 ? 'Open' : p <= 0.02 ? 'Shut' : 'Moving']); }
    if (plc) for (const x of pl.ai.slice(0, 4)) rows.push([x.dev, `${LX().fmt(+plc.AI[pt(x.addr)] || 0, x.addr)} ${x.range[2]}`]);
    // (Part 5b) the drink's loop: what TIC-1xx writes and where the valve is
    if (pl.tic && plc && plc.AO) rows.push([pl.tic.name, `${pl.tic.tv} ${Math.round((s.tvPos || 0) * 100)}% open (output ${(+plc.AO[pt(pl.tic.cv)] || 0).toFixed(0)}%)`]);
    const n = (s.active || []).length;
    rows.push(['Alarms', n ? `${n} active on UCP-1's HMI` : 'None', n ? 'bad' : '']);
    return rows;
  }
  // The HMI screen's rows, grouped: [title, [[name, value, class]]]
  function hmiRows(m) {
    const pl = m.util, s = m.sim, plc = m.plc, G = [];
    if (!pl || !plc) return G;
    const I = a => !!plc.I[pt(a)], B = b => !!plc.read(b);
    const pr = pl.site ? [] : [['Filler', I(pl.filler) ? 'Running' : 'Stopped', I(pl.filler) ? 'ok' : '']];
    for (const p of pl.pumps) {
      if (p.aodd) { pr.push([p.id, plc.out()[pt(p.air)] ? 'Air on' : 'Air off', plc.out()[pt(p.air)] ? 'ok' : '']); continue; }
      const tr = p.fts && B(p.fts.bit) ? 'Failed to start' : p.dryT && B(p.dryT.bit) ? 'Dry run trip' : '';
      pr.push([p.id, tr || (I(p.run) ? 'Running' : plc.out()[pt(p.start)] ? 'Starting' : 'Stopped') + (I(p.auto) ? ', Auto' : ', not in Auto'), tr ? 'bad' : I(p.run) ? 'ok' : !I(p.auto) ? 'warm' : '']);
    }
    for (const v of pl.xvs) { const o = I(v.zso), cl = I(v.zsc), sent = !!plc.out()[pt(v.sol)]; pr.push([v.id, (o && !cl ? 'Open' : cl && !o ? 'Shut' : o && cl ? 'Both sensors on' : 'Between') + (sent ? ', sent open' : ', sent shut'), (sent ? !o : !cl) ? 'warm' : o ? 'ok' : '']); }
    for (const v of pl.svs) pr.push([v.id, plc.out()[pt(v.sol)] ? 'Coil on' : 'Coil off', plc.out()[pt(v.sol)] ? 'ok' : '']);
    for (const t of pl.tanks) { if (t.lsl) pr.push([`LSL-${t.n}`, I(t.lsl) ? 'Covered' : 'LOW', I(t.lsl) ? '' : 'bad']); if (t.lsh) pr.push([`LSH-${t.n}`, I(t.lsh) ? 'Below' : 'HIGH', I(t.lsh) ? '' : 'bad']); }
    for (const w of pl.sws) pr.push([w.id, w.kind === 'ps' ? (I(w.addr) ? 'Pressure' : 'No pressure') : (I(w.addr) ? 'Flow' : 'No flow'), I(w.addr) ? 'ok' : '']);
    if (pr.length) G.push(['Product system', pr]);
    if (pl.ai.length) G.push(['Transmitters', pl.ai.map(x => { const ma = plc.IR ? +plc.IR[pt(x.addr)] : 0, bad = ma < AL.lo || ma > AL.hi; return [x.dev, bad ? `Signal fault (${ma.toFixed(1)} mA)` : `${LX().fmt(+plc.AI[pt(x.addr)] || 0, x.addr)} ${x.range[2]}`, bad ? 'bad' : '']; })]);
    const ut = [];
    for (const c of pl.comps) ut.push([c.id, !I(c.ok) ? 'FAULT' : I(c.run) ? 'Running' : 'Standing by', !I(c.ok) ? 'bad' : I(c.run) ? 'ok' : '']);
    if (pl.cp) ut.push(['CP-301 sump', !I(pl.cp.ok) ? 'HIGH LEVEL ALARM' : I(pl.cp.run) ? 'Pumping' : 'Standing by', !I(pl.cp.ok) ? 'bad' : I(pl.cp.run) ? 'ok' : '']);
    if (pl.low) ut.push(['Low-air alarm', B(pl.low.bit) ? 'ON: press RESET' : 'Off', B(pl.low.bit) ? 'bad' : ''], ['Beacon BCN-1', plc.out()[pt(pl.beacon)] ? 'ON' : 'Off', plc.out()[pt(pl.beacon)] ? 'warm' : '']);
    if (ut.length) G.push([pl.site ? 'Compressed air' : 'Air and sump', ut]);
    return G;
  }
  // The HUD row for UCP-1 (the factory readout)
  function row(f) {
    const PN = P.PANEL; if (!PN || !f || !PIPE()) return null;
    const T = 'Utilities panel UCP-1', inst = PN.installed(f, TYPE), live = inst && PN.inService(f, TYPE), c = ctxOf(f);
    if (live) return [T, 'In service: UCP-1 runs the pump and valves' + (P.PROGS && P.PROGS.inService(f, TYPE) ? ' on your own program' : '')];
    if (inst) return [T, 'Out of service: what is piped changed, so its I/O list did. Wire and test it again (the pump runs with the filler\'s green light)', 'warm'];
    if (!c) return [T, 'Comes once your product piping is in service', 'warm'];
    return [T, PN.hasDraft(f, TYPE) ? 'Planned, not in service yet' : 'Not wired yet: the pump runs with the filler\'s green light, the valves sit on their manual overrides', 'warm'];
  }
  // ---------- (Step 6 Part 7b) Breakdowns in your utilities, on a shift ----------
  // UCP-1 is the call's cell: its HMI is where the alarms show. The pumps and the compressors have lockout points of their
  // own (m.lotoPts, their disconnects: a pump's 480 V comes from MSB-1 through its own starter, so UCP-1's disconnect does
  // not make it safe); the valves' switch tops and UCP-1's 24 V side lock out at UCP-1.
  const V = b => (b ? '24 V (on)' : '0 V (off)');
  const pumpDef = (m, id) => { const rt = m.sim.pipe(), e = rt && rt.sys.eq.find(o => o.id === id); return e && PIPE() ? PIPE().PUMPS[e.model] : null; };
  const lotoPt = (m, id) => (m.lotoPts || (m.lotoPts = {}))[id] || (m.lotoPts[id] = { power: true, lock: false, tried: false });
  const lockedOut = (m, id) => { const L = m.lotoPts && m.lotoPts[id]; return !!(L && L.lock && L.power === false); };
  const fla = d => Math.max(1, d.kw * 1000 / (1.732 * 460 * 0.8 * 0.85)); // a motor's full-load amps at 460 V, near enough
  // the pumps a breakdown can turn loose: on UCP-1 (not air-operated), not a submersible (its motor is sealed on it)
  const slipPumps = (m, pl) => pl.pumps.filter(p => !p.aodd && p.start && (pumpDef(m, p.id) || {}).wet !== true);
  function faults(m) {
    const pl = m.util, out = [], ID = m.id; if (!pl) return out; // (a ready-made plant's UCP-1 has its own id)
    const A = m.line && m.line.air, tic = pl.tic;
    for (const p of slipPumps(m, pl)) {
      const d = pumpDef(m, p.id), cf = d && d.fam === 'cf', dry = p.dryT ? p.dry : null;
      out.push({ id: `${ID}-${cf ? 'impeller' : 'coupling'}-${p.id}`, print: p.run, cell: ID, level: 2, loto: p.id,
        title: cf ? `${p.id}'s impeller loose on its shaft` : `${p.id}'s coupling insert torn up`,
        call: dry ? `The filler stopped: no drink. UCP-1's screen has an alarm on ${p.id}.` : `The filler is waiting for drink, and ${p.id} sounds like it is running.`,
        hint: `${p.tag}_RUN is on: the starter runs the motor. But ${dry ? `${dry.by} saw no ${dry.how === 'q' ? 'flow' : 'pressure'}, so UCP-1 tripped it on dry run 5 s later` : 'no drink reaches the filler'}: something between the motor and the drink isn't turning. Lock ${p.id} out at its starter's disconnect (not at UCP-1: the pump's 480 V comes from MSB-1 through its own starter), try it in HAND, open it up${cf ? ' and check the impeller on the shaft' : ' and look at the coupling'}.`,
        fix: { part: 'pump:' + p.id, action: cf ? 'impeller' : 'coupling' },
        repairNote: cf ? `The impeller is back on its key, its nut torqued and locked.` : 'A new coupling insert, the guard back on.',
        after: `turn ${p.id}'s disconnect back ON, then RESET on UCP-1's HMI (the trips latch) and start the line if it stopped`,
        inject(m) { const rt = m.sim.pipe(); if (rt) rt.flt.slip[p.id] = true; }, repair(m) { const rt = m.sim.pipe(); if (rt) delete rt.flt.slip[p.id]; } });
    }
    // (a ready-made plant: the lead compressor, C-1. C-2 stands by, so nothing would show on it)
    if (A && A.pl) for (const c of pl.site ? A.pl.cs.slice(0, 1) : A.pl.cs) {
      const screw = /^(screw|vsd)$/.test(c.d.kind), mon = pl.comps.find(x => x.id === c.id), one = A.pl.cs.length === 1;
      out.push({ id: `${ID}-cooler-${c.id}`, print: mon ? mon.ok : undefined, cell: ID, level: 2, loto: c.id,
        title: `${c.id}'s cooler packed with dust`,
        call: one ? `${mon ? `UCP-1's screen shows a ${c.id} fault` : `${c.id} has stopped`}, and the plant air is falling. Under about 4 bar the machines stop.` : `${mon ? `UCP-1's screen shows a ${c.id} fault` : `${c.id} has stopped`}. The other compressor is carrying the line, with nothing spare.`,
        ready(m) { const x = m.line.air.read(c.id); return !!(x && x.trip); },
        hint: `${c.id}'s controller shut it down on high discharge temperature. ${screw ? 'The oil carries the compressor\'s heat to its cooler' : 'A compressor gets rid of its heat through its cooler'}, and a cooler that can't breathe can't get rid of it. Read its display, lock it out at its disconnect, open it up and look at the cooler. After the fix its switch goes OFF and back to AUTO to reset the controller.`,
        fix: { part: 'comp:' + c.id, action: 'cooler' }, repairNote: 'The cooler is blown out from the inside with low-pressure air: the fins are clean.',
        after: `turn ${c.id}'s disconnect back ON, its switch OFF and back to AUTO to reset its controller${one ? ', then start the line from the central HMI' : ''}`,
        // back in service only once its controller is reset, with its switch in AUTO
        healthy(m) { const x = m.line.air.read(c.id); return !!(x && !x.trip && !x.lock && x.mode === 'auto'); },
        inject(m) { const x = m.line.air.pl.cs.find(o => o.id === c.id); if (!x) return; x.hot = true; x.heat = Math.max(x.heat || 0, 110);
          // one that starts and stops may stand still for the whole shift: it shut down at the end of its last run
          if (pl.site && x.d.ctl === 'ss') { x.heat = 120; x.trip = x.latch = true; x.state = 'trip'; x.q = 0; m.line.air.pl.events.push({ k: 'hot', id: x.id }); } },
        repair(m) { const x = m.line.air.pl.cs.find(o => o.id === c.id); if (x) { x.hot = false; x.heat = 0; } } });
    }
    // a ready-made plant's header transmitter drifting low: a low air alarm with plenty of air in the pipe
    if (pl.site && pl.low) {
      const d = pl.low.dev;
      out.push({ id: `${ID}-ptdrift-${d}`, print: pl.low.pt, cell: ID, level: 2, noLockout: true,
        title: `${d} reading low: its zero has drifted`,
        call: `The amber beacon over the compressor room door is on, and UCP-1's screen says the air is low. The machines all run fine.`,
        ready(m) { return (m.sim.active || []).some(a => /^airlow$|:low$/.test(a.id)); },
        hint: `Don't trust one reading. Compare ${d} with a gauge on the same air: receiver R-1's, or the gauge on any machine's regulator. If they agree with each other and not with ${d}, the air is fine and the transmitter is wrong. Shut its isolation valve, vent it to zero pressure, and it should read 0.0 bar at 4.00 mA.`,
        fix: { part: 'pt:' + d, action: 'cal', alt: ['replace'] }, repairNote: `Vented, ${d} reads 0.0 bar at 4.00 mA again, and back on the header it reads what R-1's gauge reads.`,
        after: 'then RESET on UCP-1\'s HMI (the low air alarm latches)',
        healthy(m) { return !m.plc.read(pl.low.bit) && !(m.sim.active || []).some(a => /^airlow$|:low$/.test(a.id)); },
        inject(m) { (m.sim.flt.tTo = m.sim.flt.tTo || {})[d] = -2.4; }, repair(m) { if (m.sim.flt.tTo) delete m.sim.flt.tTo[d]; if (m.sim.flt.tOff) delete m.sim.flt.tOff[d]; } });
    }
    if (tic) {
      out.push({ id: ID + '-ttwet', print: tic.pv, cell: ID, level: 3, noLockout: true,
        title: `${tic.tt} reading low: moisture in its head`,
        call: `QA: bottles are foaming over at the filler and coming out short. UCP-1's screen shows the drink at ${f1(TIC.sp)} °C, right on its setpoint, and no alarm.`,
        hint: `Don't trust one reading: put a reference thermometer in the drink at the filler. If it disagrees with ${tic.tt}, the transmitter is wrong, and ${tic.name} holds the wrong temperature as well as it can. Water in an RTD's head shunts it, so it reads low. Dry it, then calibrate it against the reference.`,
        fix: { part: 'tt:' + tic.tt, action: 'cal', alt: ['replace'] }, repairNote: `${tic.tt}'s head is dry, a new gasket on its cover, and it reads what the reference reads.`,
        after: `then watch ${tic.name} bring the drink back to ${f1(TIC.sp)} °C`,
        // the call comes once QA sees it: the bottles foam
        ready(m) { const rt = m.sim.pipe(); return !!(rt && rt.drinkT() > 7.5); },
        inject(m) { (m.sim.flt.tTo = m.sim.flt.tTo || {})[tic.tt] = -5; }, repair(m) { if (m.sim.flt.tTo) delete m.sim.flt.tTo[tic.tt]; if (m.sim.flt.tOff) delete m.sim.flt.tOff[tic.tt]; } });
      out.push({ id: ID + '-tvair', print: tic.cv, cell: ID, level: 2, noLockout: true,
        title: `${tic.tv}'s air tube split`,
        call: `The drink at the filler is warming up and the bottles are starting to foam. On UCP-1's screen ${tic.name} keeps opening ${tic.tv}.`,
        hint: `${tic.name}'s output climbs toward 100%, but ${tic.tv} stays shut. Its positioner gets the 4-20 mA, but it can't move the valve without air: air to open, the spring shuts it. Listen at the positioner.`,
        fix: { part: 'tv:' + tic.hx, action: 'tube' }, repairNote: `A new air tube to ${tic.tv}'s positioner, pushed fully into its fittings.`,
        after: `then watch ${tic.name} bring the drink back to ${f1(TIC.sp)} °C`,
        ready(m) { const rt = m.sim.pipe(); return !!(rt && rt.drinkT() > 7); },
        inject(m) { m.sim.flt.tvAir = true; }, repair(m) { m.sim.flt.tvAir = false; } });
    }
    for (const v of pl.xvs.slice(0, 2)) {
      if (!v.zso) continue;
      out.push({ id: `${ID}-zso-${v.id}`, print: v.zso, cell: ID, level: 2,
        title: `${v.id}'s open sensor slipped on its shaft`,
        call: `The filler stopped: no drink. UCP-1's screen has a valve fault.`,
        hint: `${v.tag}_ZSO never came on although the valve opened, so after 5 s UCP-1 called a valve fault, shut the valves and holds the pump off. Look at the valve and its switch top: does the open sensor's LED agree with the valve? Lock out UCP-1 to work on it.`,
        fix: { part: 'xv:' + v.id, action: 'adjust' }, repairNote: `The open sensor's cam is set on the shaft again and its screw tightened: the LED comes on as the valve reaches open.`,
        after: 'then RESET on UCP-1\'s HMI and start the line if it stopped',
        inject(m) { (m.sim.flt.zso = m.sim.flt.zso || {})[v.id] = true; }, repair(m) { if (m.sim.flt.zso) delete m.sim.flt.zso[v.id]; } });
    }
    return out;
  }
  // The parts you inspect on a shift (faults.js PARTS[UCP-1]): look, measure, and what you can do to each
  function parts(m) {
    const pl = m.util, out = {}; if (!pl) return out;
    const A = m.line && m.line.air, tic = pl.tic, ptOf = id => { const rt = m.sim.pipe(), x = rt && rt.read(id); return x && Number.isFinite(x.p) ? Math.max(0, x.p) : NaN; };
    for (const p of slipPumps(m, pl)) {
      const d = pumpDef(m, p.id) || { kw: 1.5, name: 'pump' }, cf = d.fam === 'cf', by = p.dry && p.dry.by;
      out['pump:' + p.id] = { name: `${p.id} ${d.name.replace(/ [A-Z]+-\d+$/, '').toLowerCase()}`,
        actions: [[cf ? 'impeller' : 'coupling', cf ? 'Refit the impeller and torque its nut' : 'Replace the coupling insert'], ['seal', 'Replace the mechanical seal'], ['motor', 'Replace the motor']],
        look: () => {
          const rt = m.sim.pipe(), r = rt && rt.read(p.id), slip = !!(rt && rt.flt.slip[p.id]), mot = !!(r && r.motor);
          if (lockedOut(m, p.id)) return slip ? (cf ? 'Locked out, the casing cover off: the impeller turns by hand on the shaft. Its nut has backed off and the key is worn bright.' : 'Locked out, the coupling guard off: the coupling\'s rubber insert is torn to shreds. The motor\'s half turns, the pump\'s half doesn\'t.')
            : 'Locked out and opened up: the impeller is tight on its shaft, the seal is dry, the coupling is good.';
          const run = mot ? (slip ? `The motor hums and its fan turns at full speed, but the pump is quiet and its casing is cold${by ? `; ${by} reads ${f1(ptOf(by))} bar` : ''}.` : `Motor and pump run smoothly${by ? `; ${by} reads ${f1(ptOf(by))} bar` : ''}.`)
            : `It is stopped${r && r.tripped ? ' (tripped)' : ''}.`;
          return run + ` To open it up, lock it out at its starter's disconnect, beside its Hand-Off-Auto switch.`;
        },
        meter: () => {
          const rt = m.sim.pipe(), r = rt && rt.read(p.id), slip = !!(rt && rt.flt.slip[p.id]), mot = !!(r && r.motor), a = fla(d);
          return [['Motor current (clamp meter)', mot ? `${f1(a * (slip ? 0.33 : 0.82))} A (full load ${f1(a)} A)` : '0.0 A'], [`${p.tag}_RUN (the starter's auxiliary contact)`, V(mot)]].concat(by ? [[by, `${f1(ptOf(by))} bar`]] : []);
        } };
    }
    if (A && A.pl) for (const c of A.pl.cs) {
      const screw = /^(screw|vsd)$/.test(c.d.kind);
      out['comp:' + c.id] = { name: `${c.id} ${c.d.name.replace(/ [A-Z]+-\d+$/, '').toLowerCase()}`,
        actions: [['cooler', 'Blow out the cooler'], ['filter', 'Change the air intake filter'], screw ? ['sep', 'Change the oil separator'] : ['valves', c.d.kind === 'piston' ? 'Change the valve plates' : 'Change the tip seals']],
        look: () => {
          const x = A.read(c.id), T = Math.round(A.tDis(c.id));
          const disp = x.lock ? 'Its display is dark: locked out.' : x.trip ? (x.latch ? `Its display: SHUTDOWN, HIGH DISCHARGE TEMP, ${T} °C.` : 'Its display: THERMAL TRIP. It resets itself once it cools.') : `Its display: ${x.state === 'load' || x.state === 'run' ? 'LOADED' : x.state === 'unload' ? 'UNLOADED' : 'STANDBY'}, discharge ${T} °C, ${f1(x.p)} bar.`;
          if (lockedOut(m, c.id)) return disp + (x.hot ? ' With its side panel off: the cooler\'s fins are packed solid with dust and lint. No air gets through them.' : ' With its side panel off: the cooler is clean, the intake filter and the ' + (screw ? 'separator look' : 'belt look') + ' fine.');
          return disp + (x.hot ? ' The air blowing out of its cooler is weak and hot.' : '') + ' To open it up, lock it out at its disconnect.';
        },
        meter: () => { const x = A.read(c.id); return [['Discharge temperature (its display)', x.lock ? '--' : `${Math.round(A.tDis(c.id))} °C`], ['Receiver R-1', `${f1(x.p)} bar`]].concat(pl.comps.some(q => q.id === c.id) ? [[`${tagOf(c.id)}_FLT to UCP-1`, V(!x.trip && !x.lock)]] : []); } };
    }
    if (pl.site && pl.low && A) {
      const d = pl.low.dev, rg = (pl.ai.find(x => x.dev === d) || {}).range || [0, 10], real = () => { const x = A.read(d); return x && Number.isFinite(x.p) ? Math.max(0, x.p) : A.read('R-1').p; };
      const rd = () => Math.max(0, real() + ((m.sim.flt.tOff || {})[d] || 0)), mA = p => 4 + 16 * Math.max(0, Math.min(1, (p - rg[0]) / (rg[1] - rg[0])));
      out['pt:' + d] = { name: `${d} pressure transmitter on the air header`, actions: [['cal', 'Vent it and set its zero again'], ['replace', 'Replace the transmitter']],
        look: () => `${d}'s display reads ${f1(rd())} bar. Receiver R-1's gauge reads ${f1(A.read('R-1').p)} bar.` + (Math.abs(rd() - real()) > 0.3 ? ` The header can't lose that much on the way: one of the two is wrong.` : ' They agree, but for the little the dryer and the filters take.'),
        meter: () => [[`${d} loop current`, `${mA(rd()).toFixed(2)} mA`], [`${d} reads`, `${f1(rd())} bar`], ['Test gauge on the header', `${f1(real())} bar`], ['Receiver R-1', `${f1(A.read('R-1').p)} bar`]] };
    }
    if (tic) {
      const ref = () => { const rt = m.sim.pipe(); return rt ? rt.drinkT() : NaN; }, rd = () => { const rt = m.sim.pipe(), x = rt && rt.read(tic.tt); return x ? x.t + ((m.sim.flt.tOff || {})[tic.tt] || 0) : NaN; };
      const rg = (pl.ai.find(x => x.dev === tic.tt) || {}).range || [0, 50], mA = t => 4 + 16 * Math.max(0, Math.min(1, (t - rg[0]) / (rg[1] - rg[0])));
      out['tt:' + tic.tt] = { name: `${tic.tt} temperature transmitter`, actions: [['cal', 'Dry its head and calibrate it against the reference'], ['replace', 'Replace the transmitter']],
        look: () => `${tic.tt}'s head display reads ${f1(rd())} °C. Your reference thermometer in the drink at the filler reads ${f1(ref())} °C.` + ((m.sim.flt.tOff || {})[tic.tt] ? ' Under its head cover: drops of water on the terminal block, and the cover\'s gasket is cracked.' : ''),
        meter: () => [[`${tic.tt} loop current`, `${mA(rd()).toFixed(2)} mA`], [`${tic.tt} reads`, `${f1(rd())} °C`], ['Reference thermometer at the filler', `${f1(ref())} °C`]] };
      out['tv:' + tic.hx] = { name: `${tic.tv} ice-water valve and its positioner`, actions: [['tube', 'Replace the split air tube'], ['positioner', 'Replace the positioner'], ['cal', 'Stroke and calibrate the positioner']],
        look: () => { const cv = Math.max(0, Math.min(100, (m.sim.ao || [])[0] || 0)), pos = Math.round((m.sim.tvPos || 0) * 100); return m.sim.flt.tvAir ? `A hiss at the positioner: its air tube is split at the push-in fitting. The valve is ${pos}% open while ${tic.name} asks for ${Math.round(cv)}%.` : `The valve follows its signal: ${tic.name} asks for ${Math.round(cv)}%, it is ${pos}% open.`; },
        meter: () => { const cv = Math.max(0, Math.min(100, (m.sim.ao || [])[0] || 0)); return [['Signal from UCP-1', `${(4 + cv * 0.16).toFixed(2)} mA`], ['Air to the actuator', m.sim.flt.tvAir ? '0.3 bar' : `${f1(Math.min(4, 0.4 + (m.sim.tvPos || 0) * 3.6))} bar`], ['Valve position', `${Math.round((m.sim.tvPos || 0) * 100)}%`]]; } };
    }
    for (const v of pl.xvs.slice(0, 2)) {
      out['xv:' + v.id] = { name: `${v.id} valve and its switch top`, actions: [['adjust', 'Re-set the open sensor\'s cam'], ['sol', 'Replace the pilot solenoid'], ['act', 'Replace the actuator']],
        look: () => { const pos = m.sim.pos[v.id] || 0, slip = !!(m.sim.flt.zso && m.sim.flt.zso[v.id]); return `The valve's indicator says ${pos >= 0.98 ? 'open' : pos <= 0.02 ? 'shut' : 'moving'}.` + (slip && pos >= 0.98 ? ' The open sensor\'s LED is off: its cam has slipped round on the shaft.' : ` Its ${pos >= 0.98 ? 'open' : 'closed'} sensor's LED is ${pos >= 0.98 || pos <= 0.02 ? 'on' : 'off'}.`); },
        meter: () => { const I = readIns(pl, m.sim.W); return [[`${v.tag}_SOL (pilot solenoid)`, V(!!m.sim.out[pt(v.sol)])], [`${v.tag}_ZSO`, V(I[pt(v.zso)])], [`${v.tag}_ZSC`, V(I[pt(v.zsc)])]]; } };
    }
    return out;
  }

  // The price list's extra lines for UCP-1 (panel.js bom)
  function bomLines(pl) {
    const n = pl ? pl.pumps.filter(p => !p.aodd).length : 0, out = [];
    if (n) out.push([`${n} interposing relay${n > 1 ? 's' : ''} CR-1xx (24 V DC coil, 120 V AC contact) and socket${n > 1 ? 's' : ''}`, n * PRICE.cr]);
    out.push([`${LP.a} A breaker in the lighting panel LP-1 (circuit ${LP.ckt}), the 120 V AC feed and CB1`, PRICE.lp]);
    return out;
  }

  const UTIL = { ID, TYPE, NAME, SHORT, SPOT, STROKE, AIR_OPEN, TMR, AL, RANGE, N_IN, RESET_PT, LP,
    ctxOf, plan, planFrom, planAir, ioOf, useRanges, program, readIns, readAI, stroke, Bench, test, benchRun, benchMachine, Cell, conditions, TIC, LOOP, loopRun, TIC_WO,
    starterRungs, LCHK, loopCheck, ownCommission, OWN_WO, ownWO, ticStarter, ticWO, startProg, ofNew,
    wo, machine, attach, sync, spotRect, checks, readout, hmiRows, row, bomLines, faults, parts, lotoPt, lockedOut };
  if (root.PLCF) root.PLCF.UTIL = UTIL;
  if (typeof module !== 'undefined' && module.exports) module.exports = { UTIL };
})(typeof window !== 'undefined' ? window : globalThis);
