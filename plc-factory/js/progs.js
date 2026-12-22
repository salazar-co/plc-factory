/* PLC Factory - your own programs (step 6, part 5a). DOM-free: runs in the browser (window.PLCF.PROGS) or in Node.
 * In your factory every machine you built and installed gets a work order "Your own program" (WO-91n1, first in its
 * terminal): write the machine's program from a blank project, with the tags of what you built. Its commissioning test:
 *  1. Start, stop and the safety circuit, on the bench with no product: START runs the belt; the next machine not
 *     ready (DS_READY off) stops it and ready again runs it, with no new START (a handshake is not a stop); STOP stops
 *     everything; the safety circuit opens (SAFETY_OK off): everything off and the red light; it closes: still stopped
 *     until START. READY to the machine before follows the belt; green while running. The palletizer is the end of the
 *     line: no DS_READY, and its jam switch (JAM_OK) stops it like the safety circuit does.
 *  2. The machine's job: the builder's bench test (machinekit.js TESTS) for each bottle size the factory runs, with your
 *     program on your build, through your panel's wiring when that is in service.
 * A program that passes is the machine's own program: save.factory.progs[type] = { prog, key, at }, key = the build's
 * key. factory.js machines() calls PROGS.apply: while the build is the one it was tested on, the machine's known-good
 * program (m.good) is yours, so a shift and the line's acceptance run (Part 6) use it.
 * (Part 5c) With your network in service, the filler's valves are on VB1 and the palletizer's eyes on RIO1: run 1 also
 * pulls that module's cable with the machine running. Your program reads the connection with a GSV (Module, FaultCode)
 * and has to stop the machine with the red light, and wait for START once the module is back. The key of a program in
 * service includes those modules, so a program tested without them goes out of service when your network goes in.
 * UCP-1's own program (UTIL) is kept here too: save.factory.progs.utilities, its key UCP-1's plan key.
 */
(function (root) {
  'use strict';
  const P = root.PLCF || {};
  const MK = () => P.MK, PK = () => P.PACK, LX = () => P.lx, TR = () => P.trace;
  const clone = o => JSON.parse(JSON.stringify(o));
  // (Part 6d) the filler-capper monoblock last: its work order is WO-9181
  // (Part 6e) and the accumulation table after it: WO-9191; (Part 6f) the checkweigher: WO-9201
  const ORDER = ['unscrambler', 'rinser', 'filler', 'capper', 'blabeler', 'casepacker', 'palletizer', 'fillcap', 'accum', 'checkw'];
  const NAME = { unscrambler: 'unscrambler', rinser: 'rinser', filler: 'filler', capper: 'capper', blabeler: 'labeler', casepacker: 'case packer', palletizer: 'palletizer', fillcap: 'filler-capper', accum: 'accumulation table', checkw: 'checkweigher' };
  const NEXT = { unscrambler: 'rinser', rinser: 'filler', filler: 'capper', capper: 'labeler', blabeler: 'case packer', casepacker: 'palletizer', fillcap: 'labeler' };
  // the machine after this one on your line (the table, when it sits in between)
  function nextName(f, type) {
    const T = P.FACTORY && f && f.layout ? P.FACTORY.lineTypes(f) : null, k = T ? T.indexOf(type) : -1;
    return k >= 0 && k < T.length - 1 ? NAME[T[k + 1]] : NEXT[type] || 'next machine';
  }
  const woId = type => 'own-' + type;
  const woNum = type => (type === 'checkw' ? 'WO-9201' : 'WO-91' + (ORDER.indexOf(type) + 1) + '1');
  const addrOf = (io, tag) => Object.keys(io || {}).find(a => io[a] && io[a].tag === tag) || null;
  const pt = a => +String(a).split('/')[1];
  const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
  // Outputs that a stopped machine may leave on: the amber and red lights, and the pins and gates that hold bottles
  const MAY_STAY = ['LT_AMBER', 'LT_RED', 'GATE', 'IN_GATE', 'OUT_GATE', 'REJECT', 'REJECT2']; // (Part 6f) a pusher may stay out with its bottle, the belt stopped

  // ---------- (Part 5c) The modules on your network that a machine's points are on ----------
  // While your network is in service: VB1 (the filler's valves) and RIO1 (the palletizer's eyes), with what VB1 does with
  // its outputs on a lost connection (CLEAR or HOLD). [{ id, pts: [{ a, tag, k }], fs }]
  function netOf(f, type) {
    const N = P.NET, live = N && f && f.net && N.inService(f); if (!live) return [];
    const cm = N.machOf(live.ctx, type), x = live.sys.m && live.sys.m[type]; if (!cm || !x || !x.dev) return [];
    const out = [];
    if (cm.vb && x.dev.VB1) out.push({ id: 'VB1', pts: cm.vb, fs: x.dev.VB1.fs === 'hold' ? 'hold' : 'clear' });
    if (cm.rio && x.dev.RIO1) out.push({ id: 'RIO1', pts: cm.rio });
    // (Part 5d) and the drives your 480 V side runs over EtherNet/IP: { id: 'VFD1', drv: { id, load, out, p } }
    for (const d of netDrives(f, type)) if (x.dev[d.id]) out.push({ id: d.id, drv: d });
    return out;
  }
  // (Part 5d) The drives your 480 V side in service runs over EtherNet/IP on this machine (P046 5 or P047 15), whether
  // your network is in service or not: [{ id: 'VFD1', load: 'M1', out: 'O:0/0', p }], numbered as pwr.js numbers them
  function netDrives(f, type) {
    const W = P.PWR, V = P.VFD, live = W && V && f && f.power && W.inService(f); if (!live) return [];
    const out = []; let n = 0;
    for (const ld of ['M1', 'M2']) {
      const b = live.sys.br[type + ':' + ld]; if (!b || b.st !== 'vfd') continue;
      const id = 'VFD' + (++n);
      // (Part 6e) the accumulation table's M2 is its table drive, on O:0/1 (the palletizer's is its pallet conveyor)
      const def = W.motorDef ? W.motorDef(type, ld) : W.LINE[ld], tbl = type === 'accum' && ld === 'M2';
      if (b.p && V.netRun(b.p) && def) out.push({ id, load: ld, out: def.out, p: b.p, what: ld === 'M1' ? 'belt' : tbl ? 'table drive' : 'pallet conveyor', bool: ld === 'M1' ? 'BELT_RUN' : tbl ? 'TABLE_RUN' : 'PAL_RUN' });
    }
    return out;
  }
  const drvWhat = d => d.what || (d.load === 'M2' ? 'pallet conveyor' : 'belt');
  const drvBool = d => d.bool || (d.load === 'M2' ? 'PAL_RUN' : 'BELT_RUN');
  // (Part 6b) The handshakes over EtherNet/IP in service on a machine (link.js): { cons, prod }, each { name, ... } or null
  const NO_HS = { cons: null, prod: null };
  const hsOf = (f, t) => (P.LINK && P.LINK.hsOf && f ? P.LINK.hsOf(f, t) : NO_HS);
  const hasHs = hs => !!(hs && (hs.cons || hs.prod));
  const isHs = a => !!(P.isHsBit && P.isHsBit(a));
  // The I/O list on a bench: the build's, plus the drives' tags (and without a drive's terminal 02 output when it starts
  // over the network), as the machine's is once your network is in service; (Part 6b) plus the handshake tags of its
  // links over EtherNet/IP (and DS_READY with no wire on it)
  function benchIo(io, drives, hs) {
    const V = P.VFD, L = P.LINK, nd = V && drives && drives.length;
    if (!nd && !(L && hasHs(hs))) return io;
    const o = Object.assign({}, io);
    if (nd) for (const d of drives) { Object.assign(o, V.io(d, drvWhat(d) + ', ' + d.load)); if (d.p[46] === 5) delete o[d.out]; }
    if (L && hs && hs.cons) {
      Object.assign(o, L.hsIo(hs.cons.name, 'cons', NAME[hs.cons.from] || hs.cons.from));
      const ds = addrOf(o, 'DS_READY');
      if (ds) o[ds] = Object.assign({}, o[ds], { unwired: `the ${NAME[hs.cons.from] || 'next machine'} says it is ready over EtherNet/IP now (${hs.cons.name}), so this terminal has no wire on it. Read ${hs.cons.name}.Ready with its connection status instead.` });
    }
    if (L && hs && hs.prod) Object.assign(o, L.hsIo(hs.prod.name, 'prod', NAME[hs.prod.to] || hs.prod.to));
    return o;
  }
  // The drives on a bench, between the PLC and the station as on the line: each scan, the controller's commands while the
  // drive's connection runs (conn: the bench's connection clocks, for a cable pulled) and the controller is in RUN, its
  // fault action otherwise; what it sends back goes to the controller (frozen while the connection is down); the load's
  // output is the drive turning its motor, and the belt goes at the drive's frequency.
  function benchDrives(drives, conn) {
    const V = P.VFD, dv = {};
    if (V) for (const d of drives || []) dv[d.id] = Object.assign(V.create(d), { k: pt(d.out) });
    function out(o, plc, s) {
      if (!V || !Object.keys(dv).length) return o;
      const r = o.slice();
      for (const id in dv) {
        const d = dv[id], c = conn && conn[id], link = c && c.st !== 'run' ? 'lost' : plc.mode !== 'RUN' ? 'idle' : 'run';
        V.step(d, plc.DO[id], !!o[d.k], link);
        if (link !== 'lost') plc.fieldD[id] = V.status(d);
        r[d.k] = V.moving(d);
        if (r[d.k]) { d.ran = true; d.maxHz = Math.max(d.maxHz || 0, d.hz); }
        const cmd = plc.DO[id] || {}; if (d.startNet && link === 'run' && V.running(d) && !cmd.Start && !cmd.Stop) d.ranOn = true;
        if (d.load === 'M1' && s) s.spdK = d.hz / 60;
      }
      return r;
    }
    return { dv, out };
  }
  const atSpeed = d => P.VFD.running(d) && Math.abs(d.hz - (d.refNet ? 60 : d.kf)) <= 0.5;
  // After a failed job run: what the drives did (the build passed with the maker's program, so they are the likely cause)
  function drvAfter(bd) {
    const V = P.VFD, out = [];
    for (const id in bd.dv) {
      const d = bd.dv[id], w = drvWhat(d);
      if (d.fault) out.push(`${id} ended the run faulted (${V.fcode(d.fault)}).`);
      else if (!d.ran) out.push(d.refNet && !d.ref ? `${id} never turned the ${w}: ${id}:O.FreqCommand is 0 (it is in hundredths of a hertz: 60.00 Hz is 6000).`
        : d.startNet ? `${id} never turned the ${w}: nothing started it (${id}:O.Start from 0 to 1, with ${id}:O.Stop off).` : `${id} never turned the ${w}.`);
      else if (d.ranOn) out.push(`${id} kept running after ${id}:O.Start went back to 0: a PowerFlex keeps running until ${id}:O.Stop stops it (Start is a momentary start). Stop is XIO of the bit that starts it.`);
      else if (d.refNet && Math.abs(d.maxHz - 60) > 0.5) out.push(`${id} ran the ${w} at ${d.maxHz.toFixed(2)} Hz at most, not 60.00 Hz: ${id}:O.FreqCommand is in hundredths of a hertz, so 60.00 Hz is 6000.`);
    }
    return out;
  }
  // Why a drive check failed, in words (null: the check's own text says it)
  function drvWhy(d, want, plc, prog) {
    const V = P.VFD, id = d.id;
    if (want) {
      if (d.fault) return `${id} is still faulted (${V.fcode(d.fault)}): nothing cleared it. Pulse ${id}:O.ClearFaults when STOP (or START) is pressed: a rung with XIO STOP_PB and OTE ${id}:O.ClearFaults.`;
      if (!d.run) {
        if (!d.startNet) return null;
        const c = (plc && plc.DO[id]) || {};
        const writes = prog && prog.rungs && prog.rungs.some(r => r.out && r.out.addr === id + ':O.Start');
        if (!c.Start) return writes ? `${id} did not start: ${id}:O.Start stayed off. Follow its rung back: what should have turned it on did not.` : `${id} did not start: nothing sets ${id}:O.Start. Set it with the bit that runs the ${drvWhat(d)} (a 0 to 1 starts the drive).`;
        if (c.Stop) return `${id} did not start: ${id}:O.Stop is on too, and Stop keeps a PowerFlex from starting. Stop is the opposite of Start: XIO of the same bit.`;
        return `${id} did not start: ${id}:O.Start was already on before Stop went off. A PowerFlex starts on the change of Start from 0 to 1, with Stop at 0: drive Start from the bit that runs the ${drvWhat(d)}.`;
      }
      if (d.zero) return `${id} is running at 0 Hz (Zero Data).`;
      const w = d.refNet ? 60 : d.kf;
      if (Math.abs(d.hz - w) > 0.5) return d.refNet ? `${id} runs at ${d.hz.toFixed(2)} Hz, not 60.00 Hz: ${id}:O.FreqCommand is in hundredths of a hertz, so 60.00 Hz is 6000${d.ref > 0 && d.ref < 100 ? ` (${d.ref} is ${(d.ref / 100).toFixed(2)} Hz)` : d.ref === 0 ? ' (nothing writes it, so it is 0)' : ''}.` : null;
      return null;
    }
    if (V.running(d)) return d.zero ? `${id} is still running at 0 Hz (Zero Data): it moves off again as soon as it gets a speed.` : `${id} kept running: a PowerFlex keeps running when Start goes back to 0 (Start is a momentary start). Set ${id}:O.Stop to stop it: XIO of the bit that starts it.`;
    return null;
  }
  const MOD_WHAT = { VB1: 'the valve bank with its fill valves', RIO1: 'the ArmorBlock with its eyes and the jam switch' };
  const modWhat = (x) => (x.drv ? `the drive for the ${drvWhat(x.drv)}` : MOD_WHAT[x.id] || 'a module');
  const NET_T = () => (P.NET ? { out: P.NET.TIMEOUT, retry: P.NET.RETRY } : { out: 0.1, retry: 3 });

  // ---------- Run 1: start, stop and the safety circuit ----------
  // The script (buttons by key, props on the bench station) and the checks: at t, each [address, ON?, what is wrong]
  function basics(io, type, mods, hs, nextNm) {
    // (Part 6b) a link over EtherNet/IP: the machine before's READY is the tag this one produces; DS_READY is the tag it
    // consumes, with its connection status
    const hsC = hs && hs.cons, hsP = hs && hs.prod;
    const A = tag => addrOf(io, tag), conv = A('CONV'), relay = A('READY'), ready = hsP ? hsP.name + '.Ready' : relay, green = A('LT_GREEN'), red = A('LT_RED');
    const ds = A('DS_READY'), jam = A('JAM_OK'), next = nextNm || NEXT[type] || 'next machine';
    const rdy = hsP ? `${hsP.name}.Ready (to the ${NAME[hsP.to] || 'machine before'} over EtherNet/IP)` : 'READY to the machine before';
    // (Part 5d) the drives run over EtherNet/IP. A check on '@VFD1' reads the drive: running at its speed, or not running;
    // on '!VFD1': no fault. A belt whose drive starts over the network (P046 5) has no CONV any more: its drive is the belt.
    const drives = (mods || []).filter(x => x.drv).map(x => x.drv), d1 = drives.find(d => d.load === 'M1'), d2 = drives.find(d => d.load === 'M2');
    const belt = d1 && d1.p[46] === 5 ? '@' + d1.id : conv, bn = d1 && d1.p[46] === 5 ? d1.id : 'CONV';
    const pal = d2 && d2.p[46] === 5 ? '@' + d2.id : null;
    const procs = Object.keys(io).filter(a => /^O:0\/\d+$/.test(a) && a !== conv && a !== relay && a !== green && !MAY_STAY.includes(io[a].tag)).sort((a, b) => pt(a) - pt(b));
    const S = [], C = [];
    const press = (t, k) => S.push({ t, set: { [k]: true } }, { t: t + 0.3, set: { [k]: false } });
    const at = (t, say, want) => C.push({ t, say, want: want.filter(w => w[0]) });
    const running = (why) => [[belt, true, `${why}, the belt (${bn}) should run.`]].concat(d1 && belt === conv ? [['@' + d1.id, true, `${why}, ${d1.id} should run the belt at its speed.`]] : [])
      .concat([[ready, true, `${rdy} should be ON while your belt runs: that is how it knows it may send product.`], [green, true, 'The green light should be ON while the machine runs.']]);
    const stopped = (why, tip) => [[belt, false, `${why}, the belt (${bn}) should be off.${tip ? ' ' + tip : ''}`], [ready, false, `${rdy} should be OFF while your belt is stopped.`], [green, false, `The green light should be OFF while the machine is stopped.${tip ? ' ' + tip : ''}`]]
      .concat(pal ? [[pal, false, `${why}, the ${drvWhat(d2)} (${d2.id}) should be off: nothing on a stopped machine moves.`]] : [])
      .concat(procs.map(a => [a, false, `${why}, ${io[a].tag} should be off: nothing on a stopped machine moves.`]));
    let t = 0.5;
    press(t, 0); at(t + 1, 'START: the machine runs', running('After START'));
    if (type === 'accum' && (hsC || ds)) {
      // (Part 6e) the accumulation table: while the next machine is not ready its belts and table keep running (it takes the
      // bottles), and READY to the machine before stays on while the table has room
      S.push({ t: t + 2, hs: hsC ? { ready: false } : undefined, prop: hsC ? undefined : { dsHold: true } }, { t: t + 3.5, hs: hsC ? { ready: true } : undefined, prop: hsC ? undefined : { dsHold: false } });
      at(t + 2.7, `The ${next} is not ready: the table keeps running`, [[belt, true, `The ${next} is not ready${hsC ? ` (${hsC.name}.Ready 0)` : ' (DS_READY off)'}, but the table's belt (${bn}) should keep running: the table takes the bottles while the ${next} waits. That is what it is for.`],
        [ready, true, `${rdy} should stay ON while the table has room: the machine before only stops once the table is full.`]]);
      t += 5;
    } else if (hsC) {
      // (Part 6b) the handshake over EtherNet/IP: the next machine not ready, its controller in PROG (RunMode 0, Ready
      // still 1), the connection lost (ConnectionFaulted 1, Ready and RunMode held): the belt waits each time, and runs
      // again on its own once it is back (a handshake is not a stop)
      const N = hsC.name, rd = N + '.Ready', rm = N + '.ConnectionStatus.RunMode', cf = N + '.ConnectionStatus.ConnectionFaulted';
      const wait = why => [[belt, false, why], [ready, false, `${rdy} should follow your belt: OFF while it waits.`]];
      const again = why => [[belt, true, `${why}, so the belt (${bn}) should run again with no new START: a handshake is not a stop.`]];
      S.push({ t: t + 2, hs: { ready: false } }, { t: t + 3.5, hs: { ready: true } });
      at(t + 2.7, `The ${next} is not ready (${rd} 0): the belt waits`, wait(`The ${next} is not ready (${rd} is 0), so the belt (${bn}) has to stop. Over EtherNet/IP DS_READY has no wire on it: read ${rd} where you had DS_READY.`));
      at(t + 4.2, `The ${next} is ready again: the belt runs on its own`, again(`${rd} is 1 again`));
      t += 5;
      S.push({ t, hs: { run: false } }, { t: t + 1.5, hs: { run: true } });
      at(t + 0.7, `The ${next}'s controller goes to PROG (RunMode 0, Ready still 1): the belt waits`, wait(`The ${next}'s controller is in PROG: ${rd} still reads 1 (in PROG it keeps sending its last value), but ${rm} is 0. The belt has to wait: XIC ${rm} next to ${rd}.`));
      at(t + 2.2, `The ${next} is back in RUN: the belt runs on its own`, again(`The ${next} is back in RUN`));
      t += 3;
      S.push({ t, hs: { faulted: true } }, { t: t + 1.5, hs: { faulted: false } });
      at(t + 0.7, `The connection to the ${next} is lost (ConnectionFaulted 1): the belt waits`, wait(`The connection to the ${next} is lost: ${cf} is 1, and ${rd} and RunMode hold what it last sent (1). The belt has to wait: XIO ${cf} next to ${rd}.`));
      at(t + 2.2, `The connection is back: the belt runs on its own`, again(`The connection to the ${next} is back`));
      t += 3;
    } else if (ds) {
      S.push({ t: t + 2, prop: { dsHold: true } }, { t: t + 3.5, prop: { dsHold: false } });
      at(t + 2.7, `The ${next} is not ready: the belt waits`, [[belt, false, `The ${next} is not ready (DS_READY off), so the belt (${bn}) has to stop: the bottles would pile up against it.`], [ready, false, 'READY to the machine before should follow your belt: OFF while it waits.']]);
      at(t + 4.2, `The ${next} is ready again: the belt runs on its own`, [[belt, true, `The ${next} is ready again (DS_READY back on), so the belt (${bn}) should run again with no new START: a handshake is not a stop.`]]);
      t += 5;
    } else if (jam) {
      S.push({ t: t + 2, prop: { jam: true } }, { t: t + 3.5, prop: { jam: false } });
      at(t + 2.7, 'A jam (JAM_OK off): the palletizer stops', [[belt, false, 'The jam switch opened (JAM_OK off), so the palletizer has to stop: put JAM_OK in the seal-in.'], [red, true, 'The red light should be ON while the machine is jammed.']]);
      at(t + 4.5, 'The jam is cleared: it waits for START', [[belt, false, 'The jam was cleared and the palletizer started again on its own: after a jam it must wait for START (JAM_OK in the seal-in drops RUN).']]);
      press(t + 5, 0); at(t + 6, 'START after the jam', running('After START'));
      t += 7;
    }
    press(t, 1); at(t + 1, 'STOP: everything stops', stopped('After STOP'));
    press(t + 2, 0); at(t + 3, 'START again', running('After START'));
    t += 4;
    S.push({ t, prop: { safetyOK: false } }, { t: t + 1.5, prop: { safetyOK: true } });
    at(t + 0.5, 'The safety circuit opens: everything off, red light', stopped('With the safety circuit open (SAFETY_OK off: an E-stop)', 'Put SAFETY_OK in the seal-in, so RUN drops the moment it opens.').concat([[red, true, 'The red light should be ON while the safety circuit is open (SAFETY_OK off).']]));
    at(t + 2.5, 'The safety circuit closes: still stopped until START', [[belt, false, 'The safety circuit closed again and the machine started on its own. Put SAFETY_OK in the seal-in, so the machine needs a fresh START after an E-stop.'], [red, false, 'The red light should go off once the safety circuit is closed again.']]);
    press(t + 3.5, 0); at(t + 4.5, 'START after the safety circuit', running('After START'));
    t += 5;
    const nm = NAME[type] || 'machine', NT = NET_T();
    // (Part 5d) each drive trips with the machine running (F007 Motor Overload: a jam made it draw too much); the operator
    // clears the jam and presses STOP, then START
    for (const d of drives) {
      S.push({ t, drv: { trip: d.id, code: 7 } });
      at(t + 0.6, `${d.id} trips (F007 Motor Overload): the ${nm} stops, red light`, [[green, false, `The green light should be off while ${d.id} is faulted: the ${nm} is not running. Put XIO ${d.id}:I.Faulted in the seal-in, so RUN drops.`, true],
        [ready, false, `${rdy} should be OFF while ${d.id} is faulted: your belt is stopped.`, true],
        [red, true, `The red light should be ON while ${d.id} is faulted: XIC ${d.id}:I.Faulted on a branch of the red light tells the operator why the ${nm} stopped.`, true]]
        .concat(procs.map(a => [a, false, `With ${d.id} faulted the ${nm} is stopped, so ${io[a].tag} should be off.`, true])));
      press(t + 2, 1); press(t + 2.8, 0);
      at(t + 3.8, `STOP, then START: ${d.id}'s fault is cleared and the ${nm} runs`, [['!' + d.id, true, `${d.id} is still faulted (F007 Motor Overload): nothing cleared it. Pulse ${d.id}:O.ClearFaults when STOP (or START) is pressed: a rung with XIO STOP_PB and OTE ${d.id}:O.ClearFaults.`, true]].concat(running('After STOP and START')));
      t += 4.4;
    }
    // (Part 5c) each network module's cable comes out with the machine running, and goes back 1.5 s later
    for (const x of mods || []) {
      const id = x.id, d = x.drv, gsv = `Read ${id}'s connection with a GSV (Module ${id} FaultCode into a DINT: 0 while it runs) and break the seal-in while it is not 0.`;
      S.push({ t, net: { cut: id } }, { t: t + 1.5, net: { plug: id } });
      const lost = [[ready, false, `${rdy} should be OFF while ${id} is lost: your belt is stopped.`], [green, false, `The green light should be off while ${id} is lost: the ${nm} is not running.${d ? ' ' + gsv : ''}`],
        [red, true, `The red light should be ON while ${id} is lost: it tells the operator why the ${nm} stopped. Put the lost connection on the red light too.`]]
        .concat(procs.map(a => [a, false, `With ${id} lost the ${nm} is stopped, so ${io[a].tag} should be off.`]));
      const back = t + 1.5 + NT.retry + 0.6;
      if (d) {
        // (Part 5d) a drive: what it does itself with its cable out is its C143; then the program has to stop the machine
        const a = d.p[143] || 0;
        const self = a === 3 ? `${id} carried on with its cable out: C143 [EN Comm Flt Actn] is 3 Hold Last, so it keeps its last command and nothing from the controller can stop it. Set C143 to 0 Fault or 1 Stop in its parameters (Power it).`
          : a === 2 ? `${id} stayed running at 0 Hz with its cable out: C143 [EN Comm Flt Actn] is 2 Zero Data, which only zeroes its speed reference, so it moves off again as soon as it gets a speed. Set C143 to 0 Fault or 1 Stop in its parameters (Power it).`
            : `${id} should stop with its cable out (C143 [EN Comm Flt Actn]).`;
        at(t + 0.6, `${id}'s cable comes out: the ${nm} stops, red light`, [['@' + id, false, self, true]].concat(lost));
        at(back, `${id} is connected again: still stopped until START`, [[belt, false, `${id} came back (Running again) and the ${nm} started on its own. Losing ${id} must drop RUN (in the seal-in), so it waits for a fresh START.`, true]]
          .concat(a === 0 ? [] : [[red, false, `${id} is connected again: the red light should be off now.`]]));
        // with C143 0 Fault it shows F073 until something clears it: STOP clears it in the answer
        press(back + 0.4, 1); press(back + 1.2, 0); at(back + 2.2, `STOP, then START after ${id} came back`, running('After STOP and START'));
        t = back + 2.8;
        continue;
      }
      at(t + 0.6, `${id}'s cable comes out: the ${nm} stops, red light`, [[belt, false, `${id} (${modWhat(x)}) is not talking: its connection timed out (16#0203), so the ${nm} has to stop: the belt (${bn}) should be off. ${gsv}`, true]].concat(lost));
      at(back, `${id} is connected again: still stopped until START`, [[belt, false, `${id} came back (Running again) and the ${nm} started on its own. Losing ${id} must drop RUN (in the seal-in), so it waits for a fresh START.`, true],
        [red, false, `${id} is connected again: the red light should be off now.`]]);
      press(back + 0.4, 0); at(back + 1.4, `START after ${id} came back`, running('After START'));
      t = back + 2;
    }
    return { script: S.sort((a, b) => a.t - b.t), checks: C, seconds: Math.round(t * 10) / 10, drives, hs: { cons: hsC || null, prod: hsP || null } };
  }
  const NAME1 = 'Start, stop and the safety circuit';
  // "The safety circuit opens" -> "the safety circuit opens"; "START again" and tag names stay as they are
  const low = t => { const w = t.split(/[\s:('’]/)[0]; return w.length > 1 && w === w.toUpperCase() ? t : t[0].toLowerCase() + t.slice(1); };
  // One run of the basics on the bench (no product), through your panel's wiring when opts.panel is given
  function basicsRun(prog, b, size, opts) {
    const mods = (opts && opts.net) || [], drives = mods.filter(x => x.drv).map(x => x.drv), hs = (opts && opts.hs) || NO_HS;
    const M = MK(), io = benchIo(M.ioFor(b), drives, hs), st = basics(io, b.type, mods, hs, opts && opts.next), s = M.bench(b, size), plc = new P.PLC(), PN = P.PANEL;
    s.noFeed = true;
    // (Part 6b) a handshake consumed over EtherNet/IP: nothing on DS_READY's terminal; the script sets what the tag brings
    const hst = { ready: true, run: true, faulted: false };
    if (hs.cons) s.dsNet = true;
    // (Part 5c) the bench's network: each module's connection clock, as on the line (100 ms to time out, about 3 s to
    // connect again once the cable is back). Not set to fault the controller here: your program has to stop the machine.
    const NT = NET_T(), conn = {};
    for (const x of mods) conn[x.id] = { x, cut: false, st: 'run', down: 0, t: 0, code: null, held: null, frozen: null };
    plc.modules = id => { const c = conn[id]; if (!c) return null; return c.st === 'run' ? { entry: 0x4000, code: 0 } : c.st === 'wait' ? { entry: 0x3000, code: c.code || 0 } : { entry: 0x1000, code: c.code || 0x0203 }; };
    const clock = dt => { for (const id in conn) { const c = conn[id]; c.t += dt;
      if (c.cut) { c.down += dt; if (c.st !== 'lost' && c.down >= NT.out) { c.st = 'lost'; c.t = 0; c.code = 0x0203; } else if (c.st === 'lost' && c.code === 0x0203 && c.t >= 1) c.code = 0x0204; }
      else { c.down = 0; if (c.st === 'lost') { c.st = 'wait'; c.t = 0; } else if (c.st === 'wait' && c.t >= NT.retry) { c.st = 'run'; c.t = 0; c.code = null; } } } };
    const netIn = raw => { let r = raw; for (const id in conn) { const c = conn[id]; if (id !== 'RIO1') continue;
      if (c.st === 'run' && !c.cut) { c.frozen = c.x.pts.map(p => raw[p.k]); continue; } if (!c.frozen) c.frozen = c.x.pts.map(p => raw[p.k]);
      r = r.slice(); c.x.pts.forEach((p, i) => { r[p.k] = c.frozen[i]; }); } return r; };
    const netOut = O => { let o = O; for (const id in conn) { const c = conn[id]; if (id !== 'VB1') continue;
      if (c.st === 'run') { c.held = c.x.pts.map(p => !!O[p.k]); continue; }
      o = o.slice(); c.x.pts.forEach((p, i) => { o[p.k] = c.x.fs === 'hold' && c.held ? c.held[i] : false; }); } return o; };
    const pm = opts && opts.panel && PN ? PN.benchMachine(b, opts.panel) : null;
    // (Part 5d) the drives run over EtherNet/IP, between the PLC and the station
    const bd = benchDrives(drives, conn);
    const okAt = (a, on) => {
      if (isHs(a)) return !!plc.read(a) === on; // (Part 6b) the produced handshake
      if (a[0] === '@') { const d = bd.dv[a.slice(1)]; return !d || (on ? atSpeed(d) : !P.VFD.running(d)); }
      if (a[0] === '!') { const d = bd.dv[a.slice(1)]; return !d || !d.fault === on; }
      return !!plc.O[pt(a)] === on;
    };
    // the tag a failed drive check points at (the rung to look at): Start to run it, Stop to stop it, ClearFaults
    const tagAt = (a, on) => (a[0] === '@' ? a.slice(1) + (on ? ':O.Start' : ':O.Stop') : a[0] === '!' ? a.slice(1) + ':O.ClearFaults' : a);
    plc.load(prog);
    const rec = opts && opts.trace && TR() ? TR().recorder(plc, { name: NAME1, seconds: st.seconds, key: LX().keyOf(s) }) : null;
    const keys = { 0: 'startHeld', 1: 'stopHeld' };
    let si = 0, ci = 0, fail = null;
    const n = Math.round(st.seconds * 100);
    for (let i = 0; i < n && !fail; i++) {
      const t = i / 100;
      while (si < st.script.length && st.script[si].t <= t + 1e-9) { const x = st.script[si++]; if (x.set) for (const k in x.set) s[keys[k]] = x.set[k]; if (x.prop) Object.assign(s, x.prop);
        if (x.net) { const c = conn[x.net.cut || x.net.plug]; if (c) c.cut = !!x.net.cut; }
        if (x.drv && bd.dv[x.drv.trip]) P.VFD.trip(bd.dv[x.drv.trip], x.drv.code);
        if (x.hs) Object.assign(hst, x.hs); }
      clock(0.01);
      if (hs.cons) plc.consume(hs.cons.name, hst);
      const raw = netIn(P.sfPad(s.inputs(), s)), ma = LX().ai(s);
      plc.setInputs(pm ? PN.inputs(pm, raw, 0.01) : raw); plc.setAnalog(pm ? PN.ai(pm, ma) : ma);
      if (rec) rec.before(plc);
      plc.scan(10);
      if (rec) rec.after(plc);
      const out = bd.out(netOut(pm ? PN.outputs(pm, plc.O, 0.01) : plc.O), plc, s);
      s.applyOutputs(out); s.setAO(plc.AO); s.step(0.01);
      while (ci < st.checks.length && st.checks[ci].t <= t + 1e-9) {
        const ck = st.checks[ci++], bad = ck.want.find(([a, on]) => !okAt(a, on));
        if (bad) {
          const d = (bad[0][0] === '@' || bad[0][0] === '!') && bd.dv[bad[0].slice(1)], why = d && !bad[3] && bad[0][0] === '@' ? drvWhy(d, bad[1], plc, prog) : null;
          fail = { pass: false, text: `At ${ck.t.toFixed(1)} s (${low(ck.say)}): ${why || bad[2]}`, addr: tagAt(bad[0], bad[1]), want: bad[1] };
        }
        if (rec) rec.mark(!bad, bad ? fail.text : ck.say, bad ? fail.addr : '');
        if (fail) break;
      }
    }
    const lines = fail ? [fail] : [{ pass: true, text: `${NAME1}: START, ${hs.cons ? `the handshake over EtherNet/IP (not ready, PROG, the connection lost), ` : io && addrOf(io, 'DS_READY') ? 'the handshake, ' : addrOf(io, 'JAM_OK') ? 'a jam, ' : ''}STOP${drives.length ? ', ' + list(drives.map(d => d.id + ' tripping')) : ''}${mods.length ? ', an E-stop and ' + list(mods.map(x => x.id + '\'s cable pulled')) : ' and an E-stop'} all behave` }];
    const run = { name: NAME1, pass: !fail, lines };
    if (rec) run.trace = rec.end(-1, '');
    return run;
  }

  // ---------- The commissioning test ----------
  // prog: your program; b: the build installed on the machine; f: the factory save (for the bottle sizes);
  // opts: { panel (your panel's system, when it is in service), trace }. Returns { pass, lines, trace, perMin, runs }.
  function commission(prog, b, f, opts) {
    const M = MK(); b = M.normBuild(b);
    const T = opts && opts.trace && TR() ? { runs: [] } : null, lines = [], runs = [];
    const done = pass => { const r = { pass, lines, runs, perMin: runs.length ? Math.min(...runs.filter(x => x.perMin !== undefined).map(x => x.perMin)) : 0 }; if (T) r.trace = T; return r; };
    if (!prog || !prog.rungs || !prog.rungs.length) { lines.push({ pass: false, text: 'The program is empty: write the rungs first (or Add starter rungs for the basics).' }); return done(false); }
    const o = { panel: opts && opts.panel, trace: !!T };
    const sizes = b.type === 'palletizer' ? M.sizesOf(f).slice(0, 1) : M.sizesOf(f);
    const net = opts && opts.net !== undefined ? opts.net : netOf(f, b.type);
    // (Part 6b) its links over EtherNet/IP in service: the handshake it consumes, the one it produces
    const hs = opts && opts.hs !== undefined ? opts.hs || NO_HS : hsOf(f, b.type);
    // (Part 5d) a drive run over EtherNet/IP needs your network in service with the drive on it: no other way to reach it
    if (!(opts && opts.net !== undefined)) {
      const miss = netDrives(f, b.type).filter(d => !net.some(x => x.id === d.id));
      if (miss.length) {
        const live = P.NET && f && f.net && P.NET.inService(f);
        lines.push({ pass: false, text: miss.map(d => `${d.id} (the ${drvWhat(d)}'s drive) takes its ${d.p[46] === 5 ? 'start' + (d.p[47] === 15 ? ' and its speed' : '') : 'speed'} over EtherNet/IP (${[d.p[46] === 5 ? 'P046 5' : '', d.p[47] === 15 ? 'P047 15' : ''].filter(Boolean).join(', ')})`).join('; ')
          + `, but ${live ? (miss.length > 1 ? 'they are' : 'it is') + ' not on your network' : 'your network is not in service'}: your program has no way to reach ${miss.length > 1 ? 'them' : 'it'}. Put ${miss.length > 1 ? 'them' : 'it'} on your network and the network in service (Network it), or set ${miss.length > 1 ? 'them' : 'it'} back to ${miss.length > 1 ? 'their' : 'its'} terminals and keypad in Power it (P046 2, P047 2).` });
        return done(false);
      }
    }
    const r1 = basicsRun(prog, b, sizes[0], Object.assign({ net, hs, next: nextName(f, b.type) }, o));
    lines.push(...r1.lines); if (T && r1.trace) T.runs.push(r1.trace);
    if (!r1.pass) return done(false);
    const drives = net.filter(x => x.drv).map(x => x.drv);
    // (Part 6b) a consumed handshake on the job runs: the next machine ready unless the run holds it (the unscrambler's
    // 20 s with the rinser stopped), in RUN, connected; DS_READY's terminal has no wire on it
    const dsK = hs.cons ? pt(addrOf(M.ioFor(b), 'DS_READY') || '') : NaN;
    const hsIn = hs.cons ? (rin, t, plc, s) => { plc.consume(hs.cons.name, { ready: !s.dsHold, run: true, faulted: false }); if (!(dsK >= 0)) return rin; const r = rin.slice(); r[dsK] = false; return r; } : null;
    for (const sz of sizes) {
      const bd = drives.length ? benchDrives(drives, null) : null;
      const tap = bd || hsIn ? { inputs: hsIn || undefined, outputs: bd ? (out, t, plc, s) => bd.out(out, plc, s) : undefined } : undefined;
      const r = M.benchRun(b, sz, { program: prog, panel: o.panel, trace: o.trace, tap });
      if (T && r.trace) T.runs.push(r.trace);
      runs.push({ name: r.name, pass: r.pass, perMin: r.perMin });
      for (const l of r.lines) if (l.pass !== null) lines.push({ pass: !!l.pass, text: `${r.name}: ${l.text}` });
      if (!r.pass) { for (const w of (bd ? drvAfter(bd).slice(0, 1) : []).concat(r.why || []).slice(0, 2)) lines.push({ pass: false, text: w }); return done(false); }
    }
    return done(true);
  }

  // ---------- Starter rungs: the basics every machine has ----------
  function starterRungs(m) {
    const K = PK(), L = LX(), io = m.io, A = tag => addrOf(io, tag);
    const { c, rung, ote } = K, R = [];
    const run = A('RUN') || 'B3:0/0', start = A('START_PB'), stop = A('STOP_PB'), sf = A('SAFETY_OK'), jam = A('JAM_OK'), ds = A('DS_READY');
    const conv = A('CONV'), ready = A('READY'), green = A('LT_GREEN'), red = A('LT_RED');
    // the analog channels scaled into their tags, as the maker's programs do
    for (const a of Object.keys(io).filter(x => /^I:1\.\d+$/.test(x)).sort()) { const r = L.scaleRung(L.keyOfM(m), +a.split('.')[1], io); if (r) R.push(r); }
    if (start && stop && sf) R.push(rung('Start/stop with seal-in: SAFETY_OK in it, so an E-stop drops RUN', [[c('XIC', start), c('XIC', stop), c('XIC', sf)].concat(jam ? [c('XIC', jam)] : []), [c('XIC', run)]], { op: 'OTE', addr: run, pre: 0 }, [[0, 0], [0, 1]]));
    if (conv) R.push(ote(ds ? 'Belt runs while the next machine is ready' : 'Belt runs with RUN', [[c('XIC', run)].concat(ds ? [c('XIC', ds)] : [])], conv));
    if (ready && conv) R.push(ote('Tell the machine before: ready while my belt runs', [[c('XIC', conv)]], ready));
    if (green) R.push(ote('Green: running', [[c('XIC', run)]], green));
    if (red && sf) R.push(jam ? ote('Red: jammed or safety circuit open', [[c('XIO', jam)], [c('XIO', sf)]], red, [[0, 0], [0, 1]]) : ote('Red: safety circuit open', [[c('XIO', sf)]], red));
    return { version: 1, rungs: R };
  }
  // The starter rungs in front of what is already there (rungs that drive the same outputs are left out of the new ones)
  function withStarter(prog, m) {
    const have = (prog && prog.rungs) || [], st = (m && m.kind === 'utility' && P.UTIL ? P.UTIL.starterRungs(m.util) : starterRungs(m)).rungs; // (5c) UCP-1: its scaling
    const outs = new Set(have.map(r => r.out && r.out.op + ':' + r.out.addr));
    return { version: 1, rungs: st.filter(r => !outs.has(r.out.op + ':' + r.out.addr)).concat(clone(have)) };
  }

  // Rung helpers for the answers: a free id in a program, a row, a rung
  function freeIn(p, io) {
    const used = P.usedIds ? P.usedIds(p) : new Set();
    return (pre, n) => { for (let i = 0; i < n; i++) { const id = pre + i; if (!used.has(id) && !p.tags[id] && !(io && io[id])) { used.add(id); return id; } } return null; };
  }
  const rowOf = a => { const r = new Array(P.COLS).fill(null); a.forEach((x, i) => r[i] = x); return r; };
  const mkRung = (comment, rows, out, links) => { const r = { comment, rows: rows.map(rowOf), links: [], out }; P.normalizeRung(r); (links || []).forEach(([k, b]) => { r.links[k][b] = true; }); return r; };
  // The red light: on while any of these contacts says something is wrong (one branch each)
  function redRung(p, red, why, br) {
    const ri = p.rungs.findIndex(r => r.out && r.out.op === 'OTE' && r.out.addr === red); if (ri < 0) return;
    p.rungs[ri] = mkRung(`Red: ${why}`, br, { op: 'OTE', addr: red, pre: 0 }, br.slice(1).map((_, k) => [[k, 0], [k, 1]]).flat());
  }
  // One more contact in series on the seal-in's first row
  function inSeal(p, run, c) {
    const seal = p.rungs.find(r => r.out && r.out.op === 'OTE' && r.out.addr === run);
    if (seal) { const k = seal.rows[0].findIndex(x => !x); if (k >= 0) seal.rows[0][k] = c; }
  }

  // ---------- (Part 5c) A program that watches its network modules ----------
  // GSV Module <id> FaultCode into a DINT every scan, NET_OK while every one of them is 0, NET_OK in the seal-in and a
  // lost module on the red light. Used for the answer: the maker's program never watched them (4e).
  function netAware(prog, io, mods) {
    const p = clone(prog), A = tag => addrOf(io, tag); if (!mods || !mods.length) return p;
    const run = A('RUN') || 'B3:0/0', sf = A('SAFETY_OK'), jam = A('JAM_OK'), red = A('LT_RED');
    p.tags = Object.assign({}, p.tags || {});
    const free = freeIn(p, io);
    const words = mods.map(x => { const w = free('N7:', 8); p.tags[w] = { tag: x.id + '_FAULT', desc: `${x.id}'s connection: GSV Module ${x.id} FaultCode (0 while it runs, 16#0203 when it timed out)` }; return w; });
    const ok = free('B3:0/', 16); p.tags[ok] = { tag: 'NET_OK', desc: 'Every module on the machine network is talking (their FaultCodes are 0)' };
    const add = mods.map((x, i) => mkRung(`${x.id}'s connection: FaultCode is 0 while it runs`, [[]], { op: 'GSV', cls: 'Module', inst: x.id, attr: 'FaultCode', addr: words[i], pre: 0 }));
    add.push(mkRung(`NET_OK: ${list(mods.map(x => x.id))} talking`, [words.map(w => ({ op: 'EQU', addr: w, k: 0 }))], { op: 'OTE', addr: ok, pre: 0 }));
    // after the scaling rungs, before the seal-in
    const at = Math.max(0, p.rungs.findIndex(r => !(r.out && r.out.op === 'CPT')));
    p.rungs.splice(at, 0, ...add);
    inSeal(p, run, { op: 'XIC', addr: ok });
    redRung(p, red, `${jam ? 'jammed, ' : ''}safety circuit open or ${list(mods.map(x => x.id))} lost`, [sf, jam].filter(Boolean).map(a => [{ op: 'XIO', addr: a }]).concat([[{ op: 'XIO', addr: ok }]]));
    return p;
  }

  // ---------- (Part 5d) A program that runs its drives over EtherNet/IP ----------
  // For the answer, on top of netAware: a drive that starts over the network (P046 5) has the load's output turned into
  // a BOOL that says the belt should run (BELT_RUN; the pallet conveyor's PAL_RUN), contacts too, with Start on it and
  // Stop on XIO of it; one that takes its speed over the network (P047 15) gets 6000 (60.00 Hz) in FreqCommand; STOP
  // clears the drives' faults; DRIVES_OK (no drive faulted) goes in the seal-in and on the red light.
  function driveAware(prog, io, drives) {
    const p = clone(prog), A = tag => addrOf(io, tag); if (!drives || !drives.length) return p;
    const run = A('RUN') || 'B3:0/0', stop = A('STOP_PB'), sf = A('SAFETY_OK'), jam = A('JAM_OK'), red = A('LT_RED');
    p.tags = Object.assign({}, p.tags || {});
    const free = freeIn(p, io);
    for (const d of drives) {
      let bit = null;
      if (d.p[46] === 5) {
        const nm = drvBool(d); bit = free('B3:0/', 16);
        p.tags[bit] = { tag: nm, desc: `The ${drvWhat(d)} should run: it starts ${d.id}, and ${d.id} stops when it goes off` };
        for (const r of p.rungs) {
          if (r.out && r.out.addr === d.out) r.out = Object.assign({}, r.out, { addr: bit });
          for (const rw of r.rows) rw.forEach((c, i) => { if (c && c.addr === d.out) rw[i] = Object.assign({}, c, { addr: bit }); });
        }
      }
      const add = [], nm = bit && p.tags[bit].tag;
      if (bit) add.push(mkRung(`${d.id} runs the ${drvWhat(d)}: Start with ${nm} (a PowerFlex starts on Start going 0 to 1)`, [[{ op: 'XIC', addr: bit }]], { op: 'OTE', addr: d.id + ':O.Start', pre: 0 }),
        mkRung(`${d.id} stops when ${nm} goes off: Start going back to 0 does not stop it`, [[{ op: 'XIO', addr: bit }]], { op: 'OTE', addr: d.id + ':O.Stop', pre: 0 }));
      if (d.p[47] === 15) add.push(mkRung(`${d.id}'s speed: 60.00 Hz (FreqCommand is in hundredths of a hertz)`, [[]], { op: 'MOV', addr: d.id + ':O.FreqCommand', pre: 6000 }));
      if (stop) add.push(mkRung(`STOP clears ${d.id}'s fault (once its cause is gone)`, [[{ op: 'XIO', addr: stop }]], { op: 'OTE', addr: d.id + ':O.ClearFaults', pre: 0 }));
      // right after the rung that says the load should run
      const at = p.rungs.findIndex(r => r.out && r.out.addr === (bit || d.out));
      p.rungs.splice(at >= 0 ? at + 1 : p.rungs.length, 0, ...add);
    }
    const ok = free('B3:0/', 16); p.tags[ok] = { tag: 'DRIVES_OK', desc: `No drive faulted (${list(drives.map(d => d.id + ':I.Faulted'))} off)` };
    const si = p.rungs.findIndex(r => r.out && r.out.op === 'OTE' && r.out.addr === run);
    p.rungs.splice(si >= 0 ? si : 0, 0, mkRung(`DRIVES_OK: ${list(drives.map(d => d.id))} not faulted`, [drives.map(d => ({ op: 'XIO', addr: d.id + ':I.Faulted' }))], { op: 'OTE', addr: ok, pre: 0 }));
    inSeal(p, run, { op: 'XIC', addr: ok });
    const net = Object.keys(p.tags).find(k => p.tags[k] && p.tags[k].tag === 'NET_OK');
    redRung(p, red, `${jam ? 'jammed, ' : ''}safety circuit open${net ? ', a module lost' : ''} or a drive faulted`, [sf, jam, net].filter(Boolean).map(a => [{ op: 'XIO', addr: a }]).concat([[{ op: 'XIO', addr: ok }]]));
    return p;
  }

  // ---------- (Part 6b) A program whose handshakes go over EtherNet/IP ----------
  // For the answer: the handshake it consumes becomes DS_OK (Ready with RunMode on and ConnectionFaulted off) wherever
  // the program read DS_READY; the one it produces is a rung of its own after READY's: <Name>_HS.Ready the same as READY.
  function linkAware(prog, io, hs) {
    const p = clone(prog); if (!hasHs(hs)) return p;
    const A = tag => addrOf(io, tag);
    p.tags = Object.assign({}, p.tags || {});
    const free = freeIn(p, io);
    if (hs.cons) {
      const N = hs.cons.name, ds = A('DS_READY'), ok = free('B3:0/', 16), who = NAME[hs.cons.from] || 'next machine';
      p.tags[ok] = { tag: 'DS_OK', desc: `The ${who} is ready: ${N}.Ready, with its controller in RUN and the connection running` };
      for (const r of p.rungs) for (const rw of r.rows) rw.forEach((c, i) => { if (c && ds && c.addr === ds) rw[i] = Object.assign({}, c, { addr: ok }); });
      const rung = mkRung(`DS_OK: the ${who} is ready (${N}), in RUN, and the connection runs`, [[{ op: 'XIC', addr: N + '.Ready' }, { op: 'XIC', addr: N + '.ConnectionStatus.RunMode' }, { op: 'XIO', addr: N + '.ConnectionStatus.ConnectionFaulted' }]], { op: 'OTE', addr: ok, pre: 0 });
      const at = p.rungs.findIndex(r => r.rows.some(rw => rw.some(c => c && c.addr === ok)));
      p.rungs.splice(at >= 0 ? at : 0, 0, rung);
    }
    if (hs.prod) {
      const N = hs.prod.name, ready = A('READY'), src = ready || A('CONV');
      const ri = p.rungs.findIndex(r => r.out && r.out.op === 'OTE' && r.out.addr === ready);
      p.rungs.splice(ri >= 0 ? ri + 1 : p.rungs.length, 0, mkRung(`${N}.Ready to the ${NAME[hs.prod.to] || 'machine before'} over EtherNet/IP: the same as READY`, [[{ op: 'XIC', addr: src }]], { op: 'OTE', addr: N + '.Ready', pre: 0 }));
    }
    return p;
  }

  // ---------- The work order ----------
  const JOB = {
    unscrambler: { job: 'stands bottles up from the hopper and feeds them out (FEED) while the belt runs, the hopper has bottles (HOPPER_OK) and the outfeed has not backed up (PE_BACKUP on for a second)',
      req: 'At least 25 bottles fed in 55 s, and none spilled while the rinser is stopped for 20 s',
      hints: ['Start with the starter rungs: START, STOP and SAFETY_OK sealed in by RUN, the belt on RUN and DS_READY, the lights.', 'PE_BACKUP on for 1 s means the bottles have backed up: a TON on PE_BACKUP (T4:0, 1000 ms).', 'FEED: XIC RUN, XIC HOPPER_OK, XIC CONV, XIO T4:0/DN.'] },
    rinser: { job: 'blows each bottle clean with the air knife (RINSE) while a bottle is in front of it (PE_RINSE), the air is on (AIR_OK) and the rinser runs',
      req: 'At least 20 bottles through in 40 s, every one rinsed',
      hints: ['Start with the starter rungs: START, STOP and SAFETY_OK sealed in by RUN, the belt on RUN and DS_READY, READY, the lights.', 'RINSE: XIC RUN, XIC AIR_OK, XIC PE_RINSE. Blowing all the time works too, but it wastes compressed air.'] },
    filler: { job: 'stops each bottle under the valve (PE_FILL), fills it by weight (WEIGHT, scaled from 4-20 mA) to 525 g for 500 mL or 1025 g for 1 L (SIZE_1L), then lets it go',
      req: 'At least 12 bottles filled in 60 s for each bottle size you make, every one within 3% of its size, and no drink spilled',
      hints: ['Start with the starter rungs: they scale WEIGHT_RAW into WEIGHT with a CPT, and seal in RUN.', 'The belt stops while a bottle is under the valve and not full: XIC RUN, XIC DS_READY, then a branch: XIO PE_FILL, or XIC FULL.', 'FULL (a BOOL you latch): XIC PE_FILL, XIO SIZE_1L, GEQ WEIGHT 525, or XIC SIZE_1L, GEQ WEIGHT 1025, then OTL FULL. XIO PE_FILL unlatches it (OTU) when the bottle has gone.', 'FILL: XIC RUN, XIC PE_FILL, XIO FULL.'] },
    fillcap: { job: 'fills and caps on one belt: it stops for each bottle under the valve (PE_FILL) and fills it by weight (WEIGHT, scaled from 4-20 mA) to 525 g for 500 mL or 1025 g for 1 L (SIZE_1L), and stops for each bottle under the chuck (PE_CAP) and screws a cap on (CHUCK) while there are caps (CAP_OK) until the clutch says tight (TORQUE_OK)',
      req: 'At least 10 bottles filled and capped in 50 s for each bottle size you make, every one within 3% of its size, none without a cap, every cap tight, and no drink spilled',
      hints: ['Start with the starter rungs: they scale WEIGHT_RAW into WEIGHT with a CPT, and seal in RUN.', 'One belt for both heads: it stops while a bottle waits under the valve or under the chuck. XIC RUN, XIC DS_READY, then a branch (XIO PE_FILL, or XIC FULL), then a second branch (XIO PE_CAP, or XIC CAPPED).',
        'FULL (a BOOL you latch): PE_FILL and WEIGHT at its target (GEQ, per recipe). FILL: XIC RUN, XIC PE_FILL, XIO FULL. Unlatch FULL when PE_FILL goes off.',
        'CHUCK: XIC RUN, XIC PE_CAP, XIO CAPPED, XIC CAP_OK. CAPPED (a BOOL you latch) on TORQUE_OK, or a TON on CHUCK (2000 ms) as a back-stop. Unlatch CAPPED when PE_CAP goes off.'] },
    capper: { job: 'stops each bottle under the chuck (PE_CAP), screws a cap on (CHUCK) while there are caps (CAP_OK) until the clutch says tight (TORQUE_OK), then lets it go',
      req: 'At least 10 bottles capped in 40 s, none left without a cap and every cap tight',
      hints: ['Start with the starter rungs.', 'The belt stops while a bottle is under the chuck and not capped: XIC RUN, XIC DS_READY, then XIO PE_CAP, or XIC CAPPED.', 'CHUCK: XIC RUN, XIC PE_CAP, XIO CAPPED, XIC CAP_OK. A TON on CHUCK (2000 ms) gives up on a cap that never gets tight.', 'CAPPED: TORQUE_OK, or the timer done, OTL; XIO PE_CAP unlatches it.'] },
    blabeler: { job: 'labels the bottles, and the camera after the label head says which are bad (BAD, checked on each pocket: SCREW_PULSE); the pusher (REJECT) pushes each bad one off when it gets there',
      req: 'At least 30 bottles labeled and inspected in 50 s, no bad bottle through and no good bottle rejected',
      hints: ['Start with the starter rungs.', 'A shift register remembers which pocket holds a bad bottle: BSL on B3:1 (8 bits) on each SCREW_PULSE, with BAD as the bit it takes in.', 'REJECT when the bad bit reaches the pusher\'s pocket: XIC B3:1/{rb}, XIC SCREW_PULSE (your pusher is {rb} pockets after your camera).'] },
    accum: { job: 'runs its belts and its table drive (TABLE) whenever it runs, so the table takes bottles while the next machine is stopped, and turns READY to the machine before off only once the table is full (PE_FULL on for 1 s), and back on once PE_FULL has been off for 3 s',
      req: 'The table takes bottles while the next machine is stopped for 80 s, no bottle falls over, READY changes no more than 6 times, every bottle comes out in order, and the table empties again, for each bottle size you make',
      hints: ['Start with the starter rungs, then take XIC DS_READY out of the belt rung: the table keeps running while the next machine waits.', 'TABLE: XIC RUN.',
        'TBL_FULL (a BOOL you latch): TON T4:0 1000 ms on XIC PE_FULL, OTL TBL_FULL on T4:0.DN; TON T4:1 3000 ms on XIO PE_FULL, OTU TBL_FULL on T4:1.DN.', 'READY: XIC RUN, XIO TBL_FULL.'] },
    // (Part 6f) the checkweigher; the sorter's hints come from sortHints
    checkw: { job: 'weighs each bottle once, 0.1 s after the weigh eye (PE_WEIGH) sees it, against the recipe\'s limits (SIZE_1L), tracks each bad one to the pusher on the belt\'s encoder (ENC_PULSE) and pushes it into the locked bin (REJECT); every push must be proven by the confirmation eye (PE_CONFIRM) within 0.5 s, and the belt only runs while no push is unproven, the bin is not full (BIN_FULL) and is locked (BIN_LOCKED), and the pusher has air (AIR_OK)',
      req: 'At least 30 bottles weighed in 48 s, every bad bottle in the bin even when the next machine stops with one on its way to the pusher, no good bottle rejected, and the belt stopped once the stuck pusher missed one, for each bottle size you make',
      hints: ['Start with the starter rungs (they scale WEIGHT), and add to the belt rung: XIO REJ_FAULT, XIO BIN_FULL, XIC BIN_LOCKED, XIC AIR_OK.',
        'TON T4:0 100 ms on PE_WEIGH: the scale has settled. BAD (a BOOL you latch): XIC T4:0.DN, ONS, then one branch per limit: XIO SIZE_1L with LES WEIGHT 510 or GRT WEIGHT 540, XIC SIZE_1L with LES WEIGHT 995 or GRT WEIGHT 1055.',
        'BSL TRACK (16 bits) on ENC_PULSE, Bit in BAD; XIC TRACK.0 unlatches BAD; REJECT on XIC TRACK.{rb} (your pusher is {rb} pulses after the weighing).',
        'Prove each push: XIC REJECT, ONS, OTL REJ_WAIT; XIC PE_CONFIRM, OTU REJ_WAIT; TON 500 ms on REJ_WAIT; its DN latches REJ_FAULT; START unlatches REJ_FAULT and REJ_WAIT.'] },
    casepacker: { job: 'counts six bottles past the gate (PE_COUNT), closes the gate (GATE), and once the six are queued and settled at ZONE_FULL, calls the robot (PACK) to put them in a case (PACKED when done), while there are cases (CASES_OK)',
      req: 'At least 4 cases packed in 60 s, every case with 6 bottles',
      hints: ['Start with the starter rungs.', 'CTU C5:0, preset 6, on PE_COUNT. GATE on C5:0/DN.', 'A TON (400 ms) on C5:0/DN, ZONE_FULL and CONV: the six have settled. Then XIC RUN, XIC T4:0/DN, XIC CASES_OK: OTL PACK.', 'PACKED: OTU PACK and RES C5:0 for the next six.'] },
    palletizer: { job: 'calls the robot (PICK) for each case at the pick point (PE_PICK) while there is a pallet (PAL_PRESENT), counts 8 cases a pallet (PLACED), sends the full pallet out (PAL_CONV) and waits 4.5 s for the next',
      req: 'At least 1 full pallet sent out in 100 s, and no case on the floor',
      hints: ['Start with the starter rungs: the palletizer\'s seal-in has JAM_OK in it too.', 'PICK: XIC RUN, XIC PE_PICK, XIC PAL_PRESENT, XIO C5:0/DN, OTL. PLACED: OTU PICK, and CTU C5:0 preset 8.', 'A full pallet: XIC C5:0/DN, XIO T4:0/DN, OTE PAL_CONV, and a TON T4:0 4500 ms on C5:0/DN; T4:0/DN resets the count (RES C5:0).'] }
  };
  // The inline heads (Part 4b) work in groups: the job and the hints follow them
  function inlineJob(t, n) {
    const list = x => Array.from({ length: n }, (_, i) => x + (i + 1)).join(', ');
    return `lets ${n} bottles in past the entry gate (counted on PE_COUNT, IN_GATE), ` + (t === 'filler'
      ? `fills each one by weight (${list('FILL')}, each with its scale: ${list('WEIGHT')}, from 4-20 mA) to 525 g for 500 mL or 1025 g for 1 L (SIZE_1L)`
      : `caps each one (${list('CHUCK')}, each until its clutch says tight: ${list('TORQUE_OK')}) while there are caps (CAP_OK)`) + ', then lets them out together (OUT_GATE, counted on PE_OUT)';
  }
  function inlineHints(b, n, what) {
    return ['Start with the starter rungs (with the filler they scale each weight into its tag).', `Count ${n} bottles in past the entry gate (CTU C5:0, preset ${n}, on PE_COUNT) and close IN_GATE on C5:0/DN.`,
      `When all ${n} are in place (ZONE_FULL) and settled (a TON, 300 ms), ${what}; each one latches its own done bit.`,
      `All ${n} done: release them (a RELEASE bit drops OUT_GATE, the exit pin) and reset the in-count; count them out on PE_OUT (CTU C5:1, preset ${n}); all out: pin up again, unlatch the done bits, RES C5:1.`];
  }
  // (Part 5d) what a module on your network is, and what it does on its own when its connection drops
  const modIs = x => (x.drv ? `the ${drvWhat(x.drv)}'s drive` : x.id === 'VB1' ? 'the valve bank' : 'the ArmorBlock');
  const modHas = x => (x.drv ? `the ${drvWhat(x.drv)}'s drive` : x.id === 'VB1' ? 'the fill valves' : 'the pallet station\'s eyes and the jam switch');
  const modLoss = x => (x.drv ? `${x.id} does what its C143 says, and its status tags freeze` : x.id === 'VB1' ? 'VB1 shuts or holds its valves on its own (CLEAR or HOLD) and the belt would run on, filling nothing' : 'RIO1\'s inputs freeze at their last values, so a jam or a missing pallet goes unseen');
  // what a drive takes over EtherNet/IP, in words and in parameters
  const drvTakes = d => (d.p[46] === 5 ? 'start' + (d.p[47] === 15 ? ' and its speed' : '') : 'speed');
  const drvPars = d => [d.p[46] === 5 ? 'P046 5' : '', d.p[47] === 15 ? 'P047 15' : ''].filter(Boolean).join(', ');
  function ownWO(m, f) {
    const M = MK(), b = m.build, t = m.st, J = JOB[t], H = M.headOf(b), nm = NAME[t], mods = netOf(f, t), ids = mods.map(x => x.id);
    // (Part 5d) the drives your 480 V side runs over EtherNet/IP (on your network or not yet): a load they start leaves the I/O
    const nd = netDrives(f, t), gone = new Set(nd.filter(d => d.p[46] === 5).map(d => d.out));
    const tags = Object.keys(m.io).filter(a => /^(I:0|O:0|I:1)/.test(a) && !gone.has(a)).map(a => m.io[a].tag);
    let hints = J.hints.map(h => h.replace(/\{rb\}/g, String(t === 'blabeler' ? M.rejectBit(b) : t === 'checkw' ? M.weighBit(b, 'REJECT') : '')));
    // (Part 6f) the two-way sorter: two registers, one per pusher
    if (t === 'checkw' && H.n === 2) hints = [hints[0], hints[1].replace('BAD (a BOOL you latch)', 'UNDER and OVER (BOOLs you latch, each with its own ONS)').replace(/, then one branch per limit.*$/, ': UNDER below the limit for the recipe (LES WEIGHT 510 or 995), OVER above it (GRT WEIGHT 540 or 1055).'),
      `BSL TRACK on ENC_PULSE with Bit in UNDER, and BSL TRACK2 on ENC_PULSE with Bit in OVER; TRACK.0 unlatches UNDER, TRACK2.0 unlatches OVER. REJECT on XIC TRACK.${M.weighBit(b, 'REJECT')}, REJECT2 on XIC TRACK2.${M.weighBit(b, 'REJECT2')}.`,
      hints[3].replace('XIC REJECT, ONS, OTL REJ_WAIT', 'XIC REJECT, ONS (or XIC REJECT2 with its own ONS), OTL REJ_WAIT')];
    if (H.inline) hints = inlineHints(b, H.n, t === 'filler' ? 'fill each valve to its weight (FILLn while its FULLn is off)' : 'cap each bottle (CHUCKn until its TORQUE_OKn, or 2 s)');
    for (const d of nd) if (d.p[46] === 5 && m.io[d.out]) { const re = new RegExp('\\b' + m.io[d.out].tag + '\\b', 'g'), nb = drvBool(d); hints = hints.map(h => h.replace(re, nb)); }
    if (nd.length) hints = hints.map(h => h.replace(/the belt on RUN and DS_READY/, 'the belt\'s rung on RUN and DS_READY').replace(/^Start with the starter rungs([^.]*)\./, `Start with the starter rungs$1 (with ${list(nd.filter(d => d.p[46] === 5).map(d => d.id)) || 'the drives'} on the network they leave the drive${nd.length > 1 ? 's\'' : '\'s'} rungs to you).`));
    const sizes = M.sizesOf(f).map(s => M.SZ[s]);
    const one = nd.length === 1, D1 = nd[0];
    // (Part 6b) its links over EtherNet/IP
    const hs = hsOf(f, t), hC = hs.cons, hP = hs.prod, hcW = hC ? NAME[hC.from] : '', hpW = hP ? NAME[hP.to] : '';
    if (hC) hints = hints.map(h => (/^Start with the starter rungs/.test(h) ? h : h.replace(/\bDS_READY\b/g, 'DS_OK')));
    const hsBrief = (hC ? ` Its link to the ${hcW} goes over EtherNet/IP: your program reads ${hC.name}, which the ${hcW} produces, where the maker's read DS_READY (its terminal has no wire on it now).` : '')
      + (hP ? ` Its link to the ${hpW} goes over EtherNet/IP: your program writes ${hP.name}.Ready, which the ${hpW} consumes, with READY.` : '');
    return {
      id: woId(t), num: woNum(t), from: 'Commissioning', title: 'Your own program', own: true,
      brief: `The ${nm} came with its maker's program. Write your own, from a blank project: the ${nm} ${H.inline ? inlineJob(t, H.n) : J.job}.${nd.length ? ' ' + nd.map(d => `${d.id}, ${modIs({ drv: d })}, takes its ${drvTakes(d)} over EtherNet/IP (${drvPars(d)} in Power it)`).join('; ') + `: your program runs ${one ? 'it' : 'them'} with ${one ? 'its' : 'their'} tags (${D1.id}:O.Start, :O.Stop, :O.ClearFaults${nd.some(d => d.p[47] === 15) ? ', :O.FreqCommand' : ''}) and reads ${one ? 'its' : 'their'} status back (${D1.id}:I.Faulted, :I.Active).` : ''}${mods.length ? ` Your network has ${list(mods.map(x => (x.drv ? x.id : `${x.id}, ${modIs(x)},`)))} in its I/O tree: the test pulls ${ids.length > 1 ? 'their cables' : 'its cable'} with it running.` : ''}${hsBrief} The I/O and data tab has the tags of what you built (${list(tags)}). The commissioning test runs your program on the bench: first the basics every machine needs (start, stop, the handshake with the ${NEXT[t] || 'machine before'} and the safety circuit), then the same job test the maker's program passed when you installed the ${nm}${sizes.length > 1 ? `, for ${list(sizes)}` : ''}. Once it passes it is the ${nm}'s own program: a shift and the line's acceptance run use it.`,
      req: [t === 'palletizer' ? 'START runs it, STOP stops it, and a jam (JAM_OK off) stops it until START' : t === 'accum' ? `START runs it, STOP stops it, and the belts and the table keep running while the ${nextName(f, t)} is not ready: READY to the machine before goes off only once the table is full` : hC ? `START runs it, STOP stops it, and the belt waits while the ${nextName(f, t)} is not ready (${hC.name}.Ready 0), in PROG (RunMode 0) or not connected (ConnectionFaulted 1)` : `START runs it, STOP stops it, and the belt waits while the ${nextName(f, t)} is not ready (DS_READY off)`,
        'The safety circuit open (SAFETY_OK off): everything off and the red light; closed again, it stays stopped until START',
        (hP ? `${hP.name}.Ready to the ${hpW} follows your belt, and ` : addrOf(m.io, 'READY') ? 'READY to the machine before follows your belt, and ' : '') + 'the green light is on while it runs']
        .concat(nd.length ? [`${list(nd.map(d => d.id))} ${one ? 'runs' : 'run'} ${one ? 'the ' + drvWhat(D1) : 'the belts'} at ${nd.every(d => d.p[47] === 15) ? '60.00 Hz' : 'speed'}, and STOP stops ${one ? 'it' : 'them'}`,
          `A drive fault (F007 Motor Overload) stops the ${nm} with the red light; STOP then START clears it and the ${nm} runs again`] : [])
        .concat(mods.length ? [`${list(ids)}'s cable pulled with the ${nm} running: it stops with the red light, and once ${ids.length > 1 ? 'they are' : 'it is'} back it waits for START`] : [])
        .concat([J.req + (H.inline ? ` (your ${H.n}-${t === 'filler' ? 'valve' : 'chuck'} head)` : '')]),
      learn: ['Every machine program starts with the same basics: a seal-in (START, STOP and SAFETY_OK, held in by RUN), the belt, the handshakes with the machines either side, and the stack light. "Add starter rungs" writes those for you.',
        'SAFETY_OK in the seal-in matters: the safety relay cuts the outputs on an E-stop, but RUN would still be on and the machine would start again the moment the E-stop is reset. A machine that starts on its own is how people get hurt.',
        'DS_READY is the next machine saying it can take product. Stopping your belt while it is off is not a fault and needs no START: the line just waits.']
        .concat(nd.length ? ['A PowerFlex 525 takes its start from P046 [Start Source 1] and its speed from P047 [Speed Reference1]. Set to EtherNet/IP (P046 5, P047 15), terminal 02 and the keypad speed do nothing: your program sends the Logic Command (Start, Stop, ClearFaults) and the frequency, and the drive sends its Logic Status back (Ready, Active, Faulted, AtReference) with its output frequency.',
          'Start is a momentary start: a 0 to 1 starts the drive, and going back to 0 does not stop it. Stop stops it, and keeps it from starting while it is on. So Start is the bit that says the belt should run, and Stop is XIO of the same bit.',
          'FreqCommand and OutputFreq are in hundredths of a hertz: 6000 is 60.00 Hz. A drive that faults (F007 Motor Overload when its motor draws too much, a jam) stops and stays faulted until ClearFaults goes 0 to 1 with the cause gone. Faulted in the seal-in stops the rest of the machine with it; STOP is a good moment to clear it.',
          'C143 [EN Comm Flt Actn] says what the drive does when its connection drops: 0 Fault (F073 EN Net Loss, the default) and 1 Stop stop it; 2 Zero Data keeps it running at 0 Hz, ready to move off again, and 3 Hold Last carries on at its last speed, and nothing from the controller can stop it. C144 [EN Idle Flt Actn] does the same when the controller leaves Run.'] : [])
        .concat(mods.length ? [`${list(mods.map(x => `${x.id} (${modHas(x)})`))} ${ids.length > 1 ? 'are' : 'is'} on your network, not on the local cards. When a connection drops, the controller stops hearing from the module: ${mods.map(modLoss).join('; ')}. Unless the module is set to major fault the controller, only your program can stop the machine.`,
          'GSV (Get System Value) reads what the controller knows about a module: class Module, the module\'s name, and FaultCode (0 while its connection runs, 16#0203 once it timed out) or EntryStatus (16#4000 Running). Rockwell says test FaultCode for not 0, or EntryStatus for Running, never EntryStatus for Faulted: the module leaves Faulted each time it tries again.'] : [])
        .concat(hC || hP ? ['Produced and consumed tags: one controller produces a tag and another consumes it over EtherNet/IP, with the same name and data type both ends, at controller scope. The consumer asks for it in its I/O tree (the producer\'s controller at its address) and gets it every RPI.',
          'Consumed data keeps its last value: a producer in PROG keeps sending what it had, and once the connection is lost nothing new comes at all. That is why the handshake type starts with CONNECTION_STATUS: RunMode (1 while the producer is in RUN) and ConnectionFaulted (1 while the connection is lost). Ready counts only with RunMode on and ConnectionFaulted off.'] : []),
      hints: hints.concat(nd.map(d => (d.p[46] === 5 ? `${d.id}: the ${drvWhat(d)}'s rung writes a BOOL (a new tag, like ${drvBool(d)}) instead of ${m.io[d.out] ? m.io[d.out].tag : d.out}. Then XIC ${d.load === 'M2' ? 'PAL_RUN' : 'BELT_RUN'}, OTE ${d.id}:O.Start, and XIO ${d.load === 'M2' ? 'PAL_RUN' : 'BELT_RUN'}, OTE ${d.id}:O.Stop.` : `${d.id} still starts on terminal 02 (${m.io[d.out] ? m.io[d.out].tag : d.out}): only its speed comes over the network.`)
        + (d.p[47] === 15 ? ` MOV 6000 into ${d.id}:O.FreqCommand (no conditions): 60.00 Hz.` : '') + ` XIO STOP_PB, OTE ${d.id}:O.ClearFaults; XIO ${d.id}:I.Faulted in the seal-in, and XIC ${d.id}:I.Faulted on a branch of the red light.`))
        .concat(mods.length ? [`${list(ids)}: ${ids.length > 1 ? 'one each: ' : ''}a rung with GSV Module ${ids[0]} FaultCode into a DINT (a new DINT tag, like ${ids[0]}_FAULT), no conditions, so it reads every scan. Then EQU ${ids[0]}_FAULT 0 in the seal-in, and XIO of it on a branch of the red light.`] : [])
        .concat(hC ? [`DS_OK, a new BOOL: XIC ${hC.name}.Ready, XIC ${hC.name}.ConnectionStatus.RunMode, XIO ${hC.name}.ConnectionStatus.ConnectionFaulted. Use XIC DS_OK where the starter rungs have DS_READY (its terminal has nothing on it now).`] : [])
        .concat(hP ? [`A rung after READY's: XIC READY, OTE ${hP.name}.Ready. The ${hpW} reads it instead of the READY relay.`] : []),
      answer: linkAware(driveAware(mods.length ? netAware(m.good, m.io, mods) : clone(m.good), m.io, nd), m.io, hs), starter: null,
      test: { kind: 'own' }
    };
  }

  // ---------- In service ----------
  const keyOf = b => MK().keyOf(b);
  const UT = 'utilities';
  // The key a program is tested on: the build, and (Part 5c) the network modules its points are on; UCP-1's: its plan
  function progKey(f, type) {
    if (type === UT) { const U = P.UTIL, pl = U && f && U.plan(f); return pl ? 'ucp|' + pl.key : null; }
    const b = f && f.installed && f.installed[type]; if (!b) return null;
    const mods = netOf(f, type), dv = netDrives(f, type), hs = hsOf(f, type);
    // (Part 6b) and its handshakes over EtherNet/IP: the one it consumes, the one it produces
    const hk = [hs.cons ? 'c=' + hs.cons.name : '', hs.prod ? 'p=' + hs.prod.name : ''].filter(Boolean).join(',');
    return keyOf(b) + (mods.length ? '|net:' + mods.map(x => x.id).join(',') : '') + (dv.length ? '|vfd:' + dv.map(d => `${d.id}=${d.load}:${d.p[46]}/${d.p[47]}/${d.p[143] || 0}`).join(',') : '') + (hk ? '|hs:' + hk : '');
  }
  const keyBase = k => String(k || '').replace(/\|hs:[^|]*$/, '').replace(/\|vfd:[^|]*$/, '').replace(/\|net:[^|]*$/, '');
  const keyVfd = k => (String(k || '').match(/\|vfd:[^|]*/) || [''])[0], keyHs = k => (String(k || '').match(/\|hs:[^|]*/) || [''])[0];
  function entry(f, type) { return f && f.progs && f.progs[type] || null; }
  function inService(f, type) { const p = entry(f, type); return !!(p && p.prog && p.key && p.key === progKey(f, type)); }
  function install(f, type, prog) {
    const k = progKey(f, type); if (!k) return false;
    f.progs = f.progs || {}; f.progs[type] = { prog: clone(prog), key: k, at: Date.now() };
    if (f.progsOld) { delete f.progsOld[type]; if (!Object.keys(f.progsOld).length) delete f.progsOld; }
    return true;
  }
  // Back to the maker's program by hand: yours is kept like a pruned one, so the terminal can load it again
  function uninstall(f, type) {
    if (!f || !f.progs || !f.progs[type]) return false;
    (f.progsOld = f.progsOld || {})[type] = { prog: f.progs[type].prog, at: f.progs[type].at }; delete f.progs[type];
    if (!Object.keys(f.progs).length) delete f.progs;
    return true;
  }
  // At boot: a program tested on a build that has changed since (rebuilt, or the stand-in is back) goes out of service.
  // It is kept in f.progsOld[type], so its terminal can load it again to fix it for the new build.
  // out.why[t]: 'net' when only what is on your network changed (the build is the same), 'vfd' when a drive's start,
  // speed or connection-loss action changed in Power it (Part 5d), 'hs' when a link to it went over EtherNet/IP or back
  // to a cable (Part 6b), 'plan' for UCP-1, else 'build'
  function prune(f) {
    const out = []; out.why = {};
    if (!f || !f.progs) return out;
    for (const t of Object.keys(f.progs)) if (!inService(f, t)) {
      const k = progKey(f, t), was = String(f.progs[t].key || '');
      out.why[t] = t === UT ? 'plan' : !k || keyBase(k) !== keyBase(was) ? 'build' : keyVfd(k) !== keyVfd(was) ? 'vfd' : keyHs(k) !== keyHs(was) ? 'hs' : 'net';
      (f.progsOld = f.progsOld || {})[t] = { prog: f.progs[t].prog, at: f.progs[t].at }; delete f.progs[t]; out.push(t);
    }
    if (!Object.keys(f.progs).length) delete f.progs;
    return out;
  }
  const oldProg = (f, t) => (f && f.progsOld && f.progsOld[t] ? f.progsOld[t].prog : null);
  // factory.js machines(): your machines get the work order first, and run your program as their own once it passed
  function apply(m, f) {
    if (!m || !m.yours || !m.build || !JOB[m.st]) return m;
    m.maker = clone(m.good);
    m.wos = [ownWO(m, f)].concat((m.wos || []).filter(w => !w.own));
    if (inService(f, m.st)) { m.good = clone(f.progs[m.st].prog); m.ownProg = true; }
    return m;
  }
  // factory.js norm(): a saved entry needs a program with rungs and the key of the build it was tested on
  function normSave(out) {
    if (!out) return;
    if (!out.progs || typeof out.progs !== 'object') out.progs = {};
    const p = {};
    for (const t of ORDER.concat([UT])) { const e = out.progs[t]; if (e && e.prog && Array.isArray(e.prog.rungs) && typeof e.key === 'string') p[t] = { prog: e.prog, key: e.key, at: +e.at || 0 }; }
    if (Object.keys(p).length) out.progs = p; else delete out.progs;
    const o = {};
    for (const t of ORDER.concat([UT])) { const e = out.progsOld && out.progsOld[t]; if (e && e.prog && Array.isArray(e.prog.rungs)) o[t] = { prog: e.prog, at: +e.at || 0 }; }
    if (Object.keys(o).length) out.progsOld = o; else delete out.progsOld;
  }
  function row(f) {
    const inst = (P.FACTORY ? P.FACTORY.lineTypes(f) : ORDER).filter(t => f && f.installed && f.installed[t]); if (!inst.length) return null; // (Part 6d) on your line
    const k = inst.filter(t => inService(f, t)).length;
    return ['Programs', k ? `Yours on ${k} of the ${inst.length} machine${inst.length > 1 ? 's' : ''} you built` : 'The makers\' programs (write your own: "Your own program" in each machine\'s terminal)'];
  }

  const PROGS = { ORDER, NAME, woId, woNum, basics, basicsRun, commission, starterRungs, withStarter, ownWO, inService, install, uninstall, prune, oldProg, apply, normSave, row,
    netOf, netAware, progKey, netDrives, benchIo, benchDrives, driveAware, hsOf, linkAware };
  if (root.PLCF) root.PLCF.PROGS = PROGS;
  if (typeof module !== 'undefined' && module.exports) module.exports = { PROGS };
})(typeof window !== 'undefined' ? window : globalThis);
