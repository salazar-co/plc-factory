// Checks on the drives run over EtherNet/IP (step 6 Part 5d: plc-factory/js/plc.js drive tags, vfd.js, pwr.js P046 5 /
// P047 15 / C143 / C144, net.js attach and the hall, progs.js your program's test, trace.js), without the 3D game:
//  - the engine: a drive's module-defined tags (BOOL and INT), where they can go, the input assembly through fieldD,
//    an INT overflow (minor fault, low 16 bits), and verify's warnings (Start with no Stop, a tag the settings need)
//  - the drive model: Start on 0 to 1 with Stop off, Stop, ClearFaults, the speed in 0.01 Hz, terminal 02, and C143 /
//    C144 0 Fault, 1 Stop, 2 Zero Data, 3 Hold Last; a drive no network reaches
//  - Power it: P046 5 and P047 15 pass the 480 V test, C143 / C144 at 0 stay out of the save, the notes
//  - your program's test: the work order, the answers pass on three machines (P046 5 with P047 15, two drives and
//    RIO1, P046 2 with P047 15 and VB1), the makers' programs and the usual mistakes fail with the right reason and point
//    at the drive's tag, C143 2 and 3 fail, the network not in service fails first, and the timeline replays the drives
//  - in service: the key has the drives' modes, a change in Power it takes the program out ('vfd')
//  - the network test's cable pulls with your program running a drive
//  - in the hall: the drive runs the belt at its speed, its cable out (F073, the red light), STOP and START clear it,
//    C144 2 Zero Data in PROG; a drive no network reaches stands with the maker's program
'use strict';

module.exports = function prog5dChecks(P, check) {
  const G = 'drives5d', R = P.PROGS, MK = P.MK, F = P.FACTORY, N = P.NET, W = P.PWR, V = P.VFD, FL = P.faults;
  if (!V || !R || !R.driveAware || !N || !N.attachDrives || !W || !W.netNotes) { check(G, 'Part 5d loaded', false, 'vfd.js, progs.js driveAware, net.js attachDrives or pwr.js netNotes is missing'); return; }
  const clone = o => JSON.parse(JSON.stringify(o));
  const fails = r => (r && r.lines ? r.lines.filter(l => !l.pass).map(l => l.text).join(' / ') : String(r));
  const tagAddr = (io, tag) => Object.keys(io).find(a => io[a] && io[a].tag === tag);
  const row = cells => { const r = new Array(P.COLS).fill(null); (cells || []).forEach((c, i) => { r[i] = c; }); return r; };
  const rung = (rows, out) => { const r = { comment: '', rows: rows.map(row), links: [], out }; P.normalizeRung(r); return r; };

  // ---------- The engine ----------
  {
    const bad = [];
    const io = Object.assign({ 'I:0/0': { tag: 'START_PB' } }, V.io({ id: 'VFD1', load: 'M1', p: { 46: 5, 47: 15 } }, 'belt, M1'));
    P.configure(io, null);
    if (P.typeOf('VFD1:O.Start') !== 'BOOL' || P.typeOf('VFD1:I.Faulted') !== 'BOOL' || P.typeOf('VFD1:O.FreqCommand') !== 'INT' || P.typeOf('VFD1:I.OutputFreq') !== 'INT') bad.push('types');
    const has = (L, a) => L.includes(a);
    if (!has(P.BIT_OUT_ADDRS, 'VFD1:O.Stop') || has(P.BIT_OUT_ADDRS, 'VFD1:I.Active') || !has(P.CONTACT_ADDRS, 'VFD1:I.Faulted') || !has(P.CONTACT_ADDRS, 'VFD1:O.Start')
      || !has(P.DEST_ADDRS, 'VFD1:O.FreqCommand') || has(P.DEST_ADDRS, 'VFD1:I.OutputFreq') || !has(P.WORD_ADDRS, 'VFD1:I.OutputFreq') || P.MODULES.join() !== 'VFD1' || P.DRIVES.join() !== 'VFD1') bad.push('operand lists');
    const prog = { version: 1, rungs: [rung([[{ op: 'XIC', addr: 'I:0/0' }]], { op: 'OTE', addr: 'VFD1:O.Start' }), rung([[]], { op: 'MOV', addr: 'VFD1:O.FreqCommand', pre: 6000 }),
      rung([[{ op: 'XIC', addr: 'VFD1:I.Active' }, { op: 'GEQ', addr: 'VFD1:I.OutputFreq', k: 5900 }]], { op: 'OTE', addr: 'B3:0/1' })] };
    const plc = new P.PLC(); plc.load(prog);
    plc.fieldD.VFD1 = { Ready: true, Active: true, Faulted: false, AtReference: true, OutputFreq: 5990 };
    const I = new Array(16).fill(false); I[0] = true; plc.setInputs(I); plc.scan(10);
    if (!plc.DO.VFD1 || plc.DO.VFD1.Start !== true || plc.DO.VFD1.FreqCommand !== 6000 || !plc.read('B3:0/1') || plc.word('VFD1:I.OutputFreq') !== 5990) bad.push('a scan: ' + JSON.stringify({ DO: plc.DO, B: plc.read('B3:0/1') }));
    const p2 = new P.PLC(); p2.load({ version: 1, rungs: [rung([[]], { op: 'MOV', addr: 'VFD1:O.FreqCommand', pre: 40000 })] }); p2.setInputs(new Array(16).fill(false)); p2.scan(10);
    if (!p2.minor || !/^Overflow: 40000 does not fit VFD1:O\.FreqCommand, an INT \(-32768 to 32767\)\. It holds -25536\./.test(p2.minor.text) || p2.word('VFD1:O.FreqCommand') !== -25536) bad.push('overflow: ' + JSON.stringify(p2.minor) + ' ' + p2.word('VFD1:O.FreqCommand'));
    const w = P.verify({ version: 1, rungs: [rung([[{ op: 'XIC', addr: 'I:0/0' }]], { op: 'OTE', addr: 'VFD1:O.Start' })] }).join(' | ');
    if (!/VFD1:O\.Start starts VFD1, but nothing writes VFD1:O\.Stop: a PowerFlex keeps running when Start goes back to 0/.test(w) || !/Nothing writes VFD1:O\.FreqCommand: VFD1 takes its speed over EtherNet\/IP \(P047 15\), so it runs at 0\.00 Hz/.test(w)) bad.push('verify: ' + w);
    const w2 = P.verify(prog).join(' | ');
    if (/FreqCommand/.test(w2) || !/nothing writes VFD1:O\.Stop/.test(w2)) bad.push('verify with the speed: ' + w2);
    check(G, 'drive tags in the engine', !bad.length, bad.length ? bad.join('; ') : 'BOOL bits and INT words where they belong; the input assembly through fieldD; 40000 overflows to -25536 with a minor fault; verify warns about Start with no Stop and an unwritten FreqCommand');
  }

  // ---------- The drive model ----------
  {
    const bad = [];
    const mk = p => V.create({ id: 'VFD1', load: 'M1', p: Object.assign({ 46: 5, 47: 15, kf: 60 }, p) });
    const go = (d, cmd, link, term) => V.step(d, cmd, !!term, link || 'run');
    let d = mk();
    go(d, { Start: true, FreqCommand: 6000 }); const a = d.hz;
    go(d, { Start: false, FreqCommand: 6000 }); const b = d.hz;                     // Start back to 0: keeps running
    go(d, { Stop: true, FreqCommand: 6000 }); const c = d.hz;                       // Stop
    go(d, { Start: true, Stop: true, FreqCommand: 6000 }); const e = d.run;         // Start with Stop on: no start
    go(d, { Start: true, FreqCommand: 6000 }); const f = d.run;                     // Start already on when Stop goes off: no edge
    if (a !== 60 || b !== 60 || c !== 0 || e || f) bad.push(`start/stop ${[a, b, c, e, f]}`);
    d = mk(); go(d, { Start: true, FreqCommand: 7000 }); const cl = d.ref; go(d, { Start: true, FreqCommand: -5 }); const cl0 = d.ref;
    if (cl !== 6000 || cl0 !== 0) bad.push(`clamp ${cl} ${cl0}`);
    d = mk(); go(d, { Start: true, FreqCommand: 3000 }); V.trip(d, 7);
    const st = V.status(d); go(d, { Start: false, ClearFaults: false, FreqCommand: 3000 }); go(d, { ClearFaults: true, FreqCommand: 3000 }); const clr = d.fault;
    go(d, { Start: true, FreqCommand: 3000 }); const again = d.hz;
    if (!st.Faulted || st.Ready || st.Active || clr !== 0 || again !== 30) bad.push(`fault ${JSON.stringify(st)} cleared ${clr} again ${again}`);
    // keypad speed and terminal 02 (2-wire)
    d = mk({ 46: 2, 47: 2, kf: 45 }); go(d, null, 'run', true); const t1 = d.hz; go(d, { Stop: true }, 'run', true); const t2 = d.hz; go(d, null, 'run', false); const t3 = d.hz;
    if (t1 !== 45 || t2 !== 45 || t3 !== 0) bad.push(`terminal 02 ${[t1, t2, t3]}`);
    // the fault actions, running at 60 Hz when the connection drops (C143) or the controller leaves Run (C144)
    const loss = (k, a, link) => { const x = mk({ [k]: a }); go(x, { Start: true, FreqCommand: 6000 }); const ev = go(x, null, link); return { hz: x.hz, run: V.running(x), fault: x.fault, ev, x }; };
    const l0 = loss(143, 0, 'lost'), l1 = loss(143, 1, 'lost'), l2 = loss(143, 2, 'lost'), l3 = loss(143, 3, 'lost'), i2 = loss(144, 2, 'idle');
    if (l0.fault !== 73 || l0.hz !== 0 || !/^VFD1: F073 EN Net Loss, its connection timed out \(C143 0 Fault\): it stopped\.$/.test(l0.ev)) bad.push('C143 0 ' + JSON.stringify(l0.ev));
    if (l1.run || l1.fault || !/^VFD1 stopped: its connection timed out \(C143 1 Stop\)\.$/.test(l1.ev)) bad.push('C143 1 ' + l1.ev);
    if (!l2.run || l2.hz !== 0 || !/stays running: its connection timed out, and C143 2 Zero Data only zeroes its speed reference/.test(l2.ev)) bad.push('C143 2 ' + l2.ev);
    if (l3.hz !== 60 || !/carries on at 60\.0 Hz: its connection timed out, and C143 3 Hold Last/.test(l3.ev)) bad.push('C143 3 ' + l3.ev);
    // Zero Data: back in Run it moves off again with no new Start
    go(i2.x, { Start: true, FreqCommand: 6000 }, 'run'); if (i2.hz !== 0 || !/the controller stopped running, and C144 2 Zero Data/.test(i2.ev) || i2.x.hz !== 60) bad.push(`C144 2 ${i2.ev} back ${i2.x.hz}`);
    // no connection ever made: no start, no speed, no fault
    d = V.create({ id: 'VFD1', load: 'M1', p: { 46: 5, 47: 15 }, none: true }); go(d, { Start: true, FreqCommand: 6000 }, 'run'); const n1 = [d.run, d.hz, d.fault].join();
    d = V.create({ id: 'VFD1', load: 'M1', p: { 46: 2, 47: 15 }, none: true }); go(d, null, 'run', true); const n2 = [d.run, d.hz, d.fault].join();
    if (n1 !== 'false,0,0' || n2 !== 'true,0,0') bad.push(`no network ${n1} / ${n2}`);
    check(G, 'the drive model', !bad.length, bad.length ? bad.join('; ') : 'Start on 0 to 1 with Stop off, Stop stops it, ClearFaults; FreqCommand clamped 0-6000; terminal 02 and the keypad; C143 0 F073 / 1 Stop / 2 Zero Data / 3 Hold Last; C144 2 moves off again in Run; no network: it stands');
  }

  // ---------- A factory with your builds, your 480 V side (drives) and your network ----------
  const job = () => {
    let f = F.norm({ v: 1, name: 'T', product: 'bottles', size: '1000', rate: 380 }); f.layout = F.suggest(f); f = F.norm(f);
    f.installed = f.installed || {}; for (const t of R.ORDER) f.installed[t] = MK.makerBuild(t);
    return F.norm(f);
  };
  // drives on the loads given, with the parameters given; leads in the order each turns the right way
  function withDrives(f, set) {
    const cw = W.ctxOf(f), sw = W.suggest(f);
    for (const id in set) { const lead = sw.br[id].leads; sw.br[id] = W.sizeBranch(W.motorOf(cw, id), { vfd: true }); sw.br[id].leads = lead; Object.assign(sw.br[id].p, set[id]); }
    for (const m of cw.motors) { const b = sw.br[m.id]; if (b && W.bump(m, b).dir < 0) b.leads = '132'; }
    W.setDraft(f, sw); const r = W.commission(f, sw); W.saveTest(f, r); const e = W.install(f);
    return e ? { err: e + ' ' + fails(r), r } : { f, r };
  }
  const netOn = f => { const s = N.suggest(f); N.setDraft(f, s); N.saveTest(f, N.commission(f, N.draft(f))); N.install(f); return f; };
  const SET = { 'unscrambler:M1': { 46: 5, 47: 15 }, 'filler:M1': { 46: 2, 47: 15 }, 'palletizer:M1': { 46: 5, 47: 2 }, 'palletizer:M2': { 46: 5, 47: 15 } };

  // ---------- Power it ----------
  const wd = withDrives(job(), SET);
  {
    const bad = [];
    if (wd.err) bad.push('the 480 V test with P046 5 / P047 15 did not pass: ' + wd.err);
    else {
      const notes = (wd.r.notes || []).join(' | ');
      if (!/its drive starts and takes its speed over EtherNet\/IP \(P046 5, P047 15\): your own program runs it/.test(notes) || !/its drive takes its speed over EtherNet\/IP \(P047 15\)/.test(notes)) bad.push('notes: ' + notes);
      const br = W.installed(wd.f).br, u = br['unscrambler:M1'];
      if (!u || u.p[46] !== 5 || u.p[47] !== 15 || 143 in u.p || 144 in u.p) bad.push('the save: ' + JSON.stringify(u && u.p));
    }
    // C143 / C144 2 and 3: a warning note, not a failure
    const w2 = withDrives(job(), { 'unscrambler:M1': { 46: 5, 47: 15, 143: 3, 144: 2 } });
    const n2 = w2.r ? (w2.r.notes || []).join(' | ') : '';
    if (w2.err || !/C143 3 Hold Last: with its network cable out the drive carries on at its last speed/.test(n2) || !/C144 2 Zero Data: with the controller in Program mode or faulted the drive goes to 0 Hz but stays running/.test(n2)) bad.push('C143 3 / C144 2: ' + (w2.err || n2));
    // the 4c keypad drive: 0 at C143 / C144 stays out, so a save from before 5d keeps its key
    const b0 = W.normSys({ br: { 'capper:M1': { prot: 'mpcb', st: 'vfd', vfd: Object.keys(W.VFDS)[0], p: { 46: 2, 47: 2, 143: 0, 144: 7 } } } }).br['capper:M1'];
    if (!b0 || !b0.p || 143 in b0.p || 144 in b0.p) bad.push('normSys ' + JSON.stringify(b0 && b0.p));
    check(G, 'Power it: P046 5, P047 15, C143, C144', !bad.length, bad.length ? bad.join('; ') : 'the 480 V test passes with the drives on EtherNet/IP and says who runs them; C143 3 / C144 2 give warning notes; 0 stays out of the save');
  }
  if (wd.err) return;
  const f = netOn(wd.f);
  const Mx = F.machines(f), un = Mx.find(m => m.st === 'unscrambler'), fi = Mx.find(m => m.st === 'filler'), pa = Mx.find(m => m.st === 'palletizer'), ca = Mx.find(m => m.st === 'capper');

  // ---------- Your program's test ----------
  let unAns = null, fiAns = null, paAns = null;
  {
    const bad = [], seen = [];
    const nd = R.netDrives(f, 'unscrambler'), no = R.netOf(f, 'palletizer');
    if (nd.length !== 1 || nd[0].id !== 'VFD1' || nd[0].out !== 'O:0/0' || no.map(x => x.id).join() !== 'RIO1,VFD1,VFD2' || R.netOf(f, 'filler').map(x => x.id).join() !== 'VB1,VFD1' || R.netDrives(f, 'capper').length) bad.push('the drives ' + JSON.stringify([nd, no.map(x => x.id)]));
    // the machine's I/O: the drive's tags, and no CONV once the drive starts over the network
    if (!un.io['VFD1:O.Start'] || un.io['VFD1:O.Start'].net !== 'VFD1' || tagAddr(un.io, 'CONV') || !tagAddr(fi.io, 'CONV') || !pa.io['VFD2:O.FreqCommand'] || tagAddr(pa.io, 'PAL_CONV')) bad.push('the I/O lists');
    const w = un.wos[0];
    if (!/VFD1, the belt's drive, takes its start and its speed over EtherNet\/IP \(P046 5, P047 15 in Power it\): your program runs it with its tags \(VFD1:O\.Start, :O\.Stop, :O\.ClearFaults, :O\.FreqCommand\)/.test(w.brief)
      || /\bCONV\b/.test(w.brief) || !w.req.includes('VFD1 runs the belt at 60.00 Hz, and STOP stops it') || !w.req.some(r => /^A drive fault \(F007 Motor Overload\) stops the unscrambler with the red light; STOP then START clears it/.test(r))
      || !w.learn.some(l => /^Start is a momentary start/.test(l)) || !w.learn.some(l => /^C143 \[EN Comm Flt Actn\]/.test(l)) || w.hints.some(h => /XIC CONV/.test(h))
      || !w.hints.some(h => /^VFD1: the belt's rung writes a BOOL \(a new tag, like BELT_RUN\) instead of CONV\. Then XIC BELT_RUN, OTE VFD1:O\.Start, and XIO BELT_RUN, OTE VFD1:O\.Stop\. MOV 6000 into VFD1:O\.FreqCommand/.test(h))) bad.push('the unscrambler\'s work order: ' + JSON.stringify({ brief: w.brief, req: w.req, hints: w.hints }));
    if (!pa.wos[0].hints.some(h => /OTE PAL_RUN/.test(h)) || !/VFD1 and VFD2 run the belts at speed/.test(pa.wos[0].req.join('|')) || ca.wos[0].learn.some(l => /PowerFlex/.test(l))) bad.push('the palletizer\'s or the capper\'s work order');
    const test = (m, name, prog, pass, re, opts, fac) => {
      P.configure(m.io, prog.tags || null);
      const r = R.commission(prog, m.build, fac || f, opts || {});
      if (r.pass !== pass || (re && !re.test(fails(r)))) bad.push(`${m.st}, ${name}: ${r.pass ? 'passed' : fails(r)}`); else seen.push(name);
      return r;
    };
    unAns = un.wos[0].answer; fiAns = fi.wos[0].answer; paAns = pa.wos[0].answer;
    const ok = test(un, 'the answer', unAns, true, null, { trace: true });
    test(fi, 'the answer', fiAns, true); test(pa, 'the answer', paAns, true);
    if (!/^Start, stop and the safety circuit: START, the handshake, STOP, VFD1 tripping, an E-stop and VFD1's cable pulled all behave$/.test(ok.lines[0].text)) bad.push('the pass line: ' + ok.lines[0].text);
    const rm = test(un, 'the maker\'s', un.maker, false, /^At 1\.5 s \(START: the machine runs\): VFD1 did not start: nothing sets VFD1:O\.Start\. Set it with the bit that runs the belt/);
    if (rm.lines[0].addr !== 'VFD1:O.Start' || rm.lines[0].want !== true) bad.push('the maker\'s points at ' + rm.lines[0].addr);
    test(fi, 'the maker\'s', fi.maker, false, /VFD1 runs at 0\.00 Hz, not 60\.00 Hz: VFD1:O\.FreqCommand is in hundredths of a hertz, so 60\.00 Hz is 6000 \(nothing writes it, so it is 0\)/);
    // the usual mistakes
    const at = (p, addr) => p.rungs.findIndex(r => r.out && r.out.addr === addr);
    const drop = (p, addr) => { const q = clone(p); q.rungs.splice(at(q, addr), 1); return q; };
    const r1 = test(un, 'no Stop', drop(unAns, 'VFD1:O.Stop'), false, /^At 3\.2 s \(the rinser is not ready: the belt waits\): VFD1 kept running: a PowerFlex keeps running when Start goes back to 0 \(Start is a momentary start\)\. Set VFD1:O\.Stop to stop it/);
    if (r1.lines[0].addr !== 'VFD1:O.Stop') bad.push('no Stop points at ' + r1.lines[0].addr);
    let q = clone(unAns); q.rungs[at(q, 'VFD1:O.FreqCommand')].out.pre = 60;
    test(un, 'FreqCommand 60', q, false, /VFD1 runs at 0\.60 Hz, not 60\.00 Hz: VFD1:O\.FreqCommand is in hundredths of a hertz, so 60\.00 Hz is 6000 \(60 is 0\.60 Hz\)/);
    const r3 = test(un, 'no ClearFaults', drop(unAns, 'VFD1:O.ClearFaults'), false, /\(STOP, then START: VFD1's fault is cleared and the unscrambler runs\): VFD1 is still faulted \(F007 Motor Overload\): nothing cleared it\. Pulse VFD1:O\.ClearFaults/);
    if (r3.lines[0].addr !== 'VFD1:O.ClearFaults') bad.push('no ClearFaults points at ' + r3.lines[0].addr);
    q = clone(unAns); q.rungs[at(q, 'VFD1:O.Stop')].rows[0][0].op = 'XIC';
    test(un, 'Stop on with Start', q, false, /VFD1 did not start: VFD1:O\.Stop is on too, and Stop keeps a PowerFlex from starting/);
    q = clone(unAns); q.rungs[at(q, 'VFD1:O.Start')].rows[0][0] = null;
    test(un, 'Start always on', q, false, /VFD1 did not start: VFD1:O\.Start was already on before Stop went off\. A PowerFlex starts on the change of Start from 0 to 1/);
    const okId = tagAddr(unAns.tags, 'DRIVES_OK'), run = tagAddr(un.io, 'RUN') || 'B3:0/0';
    q = clone(unAns); { const s = q.rungs[at(q, run)]; s.rows[0] = s.rows[0].map(c => (c && c.addr === okId ? null : c)); }
    test(un, 'Faulted not in the seal-in', q, false, /\(VFD1 trips \(F007 Motor Overload\): the unscrambler stops, red light\): The green light should be off while VFD1 is faulted: the unscrambler is not running\. Put XIO VFD1:I\.Faulted in the seal-in/);
    q = clone(unAns); q.rungs[at(q, 'VFD1:O.ClearFaults')].rows[0][0] = { op: 'XIC', addr: tagAddr(un.io, 'START_PB') };
    test(un, 'ClearFaults on START', q, true);
    test(un, 'no GSV', R.driveAware(clone(un.maker), un.io, nd), false, /\(VFD1's cable comes out: the unscrambler stops, red light\): The green light should be off while VFD1 is lost: the unscrambler is not running\. Read VFD1's connection with a GSV/);
    const net = a => R.netOf(f, 'unscrambler').map(x => (x.drv ? Object.assign({}, x, { drv: Object.assign({}, x.drv, { p: Object.assign({}, x.drv.p, { 143: a }) }) }) : x));
    test(un, 'C143 1 Stop', unAns, true, null, { net: net(1) });
    test(un, 'C143 2 Zero Data', unAns, false, /VFD1 stayed running at 0 Hz with its cable out: C143 \[EN Comm Flt Actn\] is 2 Zero Data.*Set C143 to 0 Fault or 1 Stop/, { net: net(2) });
    test(un, 'C143 3 Hold Last', unAns, false, /VFD1 carried on with its cable out: C143 \[EN Comm Flt Actn\] is 3 Hold Last, so it keeps its last command and nothing from the controller can stop it/, { net: net(3) });
    test(pa, 'VFD2 not cleared', drop(paAns, 'VFD2:O.ClearFaults'), false, /\(STOP, then START: VFD2's fault is cleared and the palletizer runs\): VFD2 is still faulted \(F007 Motor Overload\)/);
    test(pa, 'VFD2 no Stop', drop(paAns, 'VFD2:O.Stop'), false, /VFD2 kept running after VFD2:O\.Start went back to 0: a PowerFlex keeps running until VFD2:O\.Stop stops it/);
    test(pa, 'VFD2 no speed', drop(paAns, 'VFD2:O.FreqCommand'), false, /VFD2 never turned the pallet conveyor: VFD2:O\.FreqCommand is 0/);
    // the network not in service: fails first
    const g = clone(f); delete g.net;
    test(un, 'no network', unAns, false, /^VFD1 \(the belt's drive\) takes its start and its speed over EtherNet\/IP \(P046 5, P047 15\), but your network is not in service: your program has no way to reach it\. Put it on your network/, null, g);
    // the timeline: the drive's trip and its cable, replayed as recorded
    const tr = ok.trace && ok.trace.runs[0];
    if (!tr || !tr.drv || !tr.drv.VFD1) bad.push('the timeline has no drive');
    else {
      const sF = tr.sigs.find(s => s.id === 'VFD1:I.Faulted'), sS = tr.sigs.find(s => s.id === 'VFD1:O.Start'), sQ = tr.sigs.find(s => s.id === 'VFD1:I.OutputFreq');
      let i0 = -1; for (let i = 0; i < tr.n && i0 < 0; i++) if (sF && sF.v[i]) i0 = i;
      const diff = sF && sS && sQ ? [i0 - 1, i0, i0 + 50, Math.floor(tr.n / 2), tr.n - 1].filter(i => { const p = P.trace.plcAt(tr, i); return !!p.read('VFD1:I.Faulted') !== !!sF.v[i] || !!p.read('VFD1:O.Start') !== !!sS.v[i] || p.word('VFD1:I.OutputFreq') !== sQ.v[i]; }) : ['no signals'];
      if (i0 < 0 || diff.length || !ok.trace.runs[1] || !ok.trace.runs[1].drv) bad.push(`the replay: first faulted at ${i0}, differs at ${diff}, job run drives ${!!(ok.trace.runs[1] && ok.trace.runs[1].drv)}`);
    }
    check(G, `your program runs the drives (${seen.length} programs)`, !bad.length, bad.length ? bad.join('; ') : 'the work orders name the drives and their tags; the answers pass on the unscrambler, the filler and the palletizer; the makers\' programs, a missing Stop, FreqCommand 60, no ClearFaults, Stop with Start, Start always on, Faulted out of the seal-in, no GSV, C143 2 and 3 and the network out of service fail with their reason; the timeline replays the trip');
  }

  // ---------- In service: the key and what takes a program out ----------
  {
    const bad = [];
    const k = R.progKey(f, 'unscrambler'), kp = R.progKey(f, 'palletizer'), kc = R.progKey(f, 'capper');
    if (!/\|net:VFD1\|vfd:VFD1=M1:5\/15\/0$/.test(k) || !/\|net:RIO1,VFD1,VFD2\|vfd:VFD1=M1:5\/2\/0,VFD2=M2:5\/15\/0$/.test(kp) || /\|vfd:/.test(kc)) bad.push('keys ' + [k, kp, kc].map(x => String(x).split('}').slice(-1)).join(' '));
    const g = clone(f); R.install(g, 'unscrambler', unAns); R.install(g, 'palletizer', paAns);
    const M1 = F.machines(g), u1 = M1.find(m => m.st === 'unscrambler');
    if (!u1.ownProg || JSON.stringify(u1.good) !== JSON.stringify(unAns)) bad.push('the unscrambler with yours in service');
    // C143 changed in Power it (and tested again): the unscrambler's goes out ('vfd'), the palletizer's stays
    const sw = clone(W.installed(g)); sw.br['unscrambler:M1'].p[143] = 1; W.setDraft(g, sw); W.saveTest(g, W.commission(g, sw)); const e = W.install(g);
    const o1 = R.prune(g);
    if (e || o1.join() !== 'unscrambler' || o1.why.unscrambler !== 'vfd' || !R.inService(g, 'palletizer')) bad.push('C143 changed: ' + JSON.stringify([e, o1, o1.why]));
    // back to the keypad and terminal 02: the palletizer's goes out too ('vfd')
    const s2 = clone(W.installed(g)); Object.assign(s2.br['palletizer:M2'].p, { 46: 2, 47: 2 }); W.setDraft(g, s2); W.saveTest(g, W.commission(g, s2)); W.install(g);
    const o2 = R.prune(g);
    if (o2.join() !== 'palletizer' || o2.why.palletizer !== 'vfd') bad.push('VFD2 back on its terminals: ' + JSON.stringify([o2, o2.why]));
    check(G, 'in service with drives on EtherNet/IP', !bad.length, bad.length ? bad.join('; ') : 'the key ends |vfd:VFD1=M1:5/15/0 (none on the capper); C143 changed in Power it takes the program out (vfd), and so does a drive back on its terminals');
  }

  // ---------- The network test's cable pulls with your program running a drive ----------
  {
    const bad = [];
    const g = clone(f); R.install(g, 'filler', fiAns); R.install(g, 'palletizer', paAns);
    const d = N.draft(g); d.m.filler.dev.VB1.mf = false; d.m.palletizer.dev.RIO1.mf = false; N.setDraft(g, d);
    const texts = r => { const out = []; const walk = o => { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === 'object') { if (typeof o.text === 'string' && /(VB1|RIO1) to its switch/.test(o.text)) out.push(o.text); for (const k in o) walk(o[k]); } }; walk(r); return out.join(' | '); };
    const r = N.commission(g, N.draft(g)), t = texts(r);
    if (!r.pass || !/VB1 to its switch: .*your program stopped the filler with the red light/.test(t) || !/RIO1 to its switch: .*your program stopped the palletizer with the red light/.test(t)) bad.push((r.pass ? 'passed: ' : 'failed: ') + t);
    check(G, 'the network test\'s pulls with your drives', !bad.length, bad.length ? bad.join('; ') : 'with your programs in service running VFD1 (and VFD2), VB1\'s and RIO1\'s cables out stop the filler and the palletizer with the red light');
  }

  // ---------- In the hall ----------
  {
    const bad = [], SCAN = 10;
    const g = clone(f); R.install(g, 'unscrambler', unAns);
    const sw = clone(W.installed(g)); sw.br['unscrambler:M1'].p[144] = 2; W.setDraft(g, sw); W.saveTest(g, W.commission(g, sw)); W.install(g); R.install(g, 'unscrambler', unAns);
    const M = F.machines(g);
    for (const m of M) { m.plc = new P.PLC(); m.plc.load(m.good); m.loto = { power: true }; m.plc.modules = id => N.modStatus(m, id); }
    const um = M.find(m => m.st === 'unscrambler'), d = um.drv && um.drv.VFD1;
    const run = sec => { for (let i = 0; i < sec * 100; i++) for (const m of M) {
      if (m.plc.mode === 'RUN') { m.plc.setInputs(FL.elecIn(m, m.sim.inputs(), SCAN / 1000)); if (m.sim.analog) m.plc.setAnalog(FL.elecAI(m, P.lx.ai(m.sim))); m.plc.scan(SCAN); }
      m.sim.applyOutputs(FL.elecOut(m, m.plc.mode === 'RUN' ? m.plc.out() : new Array(16).fill(false), SCAN / 1000)); if (m.sim.setAO) m.sim.setAO(m.plc.AO); m.sim.step(SCAN / 1000); } };
    const press = (ms, k) => { for (const m of ms) m.sim[k] = true; run(0.3); for (const m of ms) m.sim[k] = false; };
    const O = tag => !!um.plc.O[+tagAddr(um.io, tag).split('/')[1]];
    if (!um.ownProg || !d || d.none) bad.push('the unscrambler: ' + JSON.stringify({ own: um.ownProg, drv: um.drv && Object.keys(um.drv) }));
    else {
      press(M, 'startHeld'); run(5);
      const a0 = { hz: d.hz, spd: um.sim.spdK, act: um.plc.read('VFD1:I.Active'), q: um.plc.word('VFD1:I.OutputFreq'), green: O('LT_GREEN') };
      if (a0.hz !== 60 || a0.spd !== 1 || !a0.act || a0.q !== 6000 || !a0.green) bad.push('running: ' + JSON.stringify(a0));
      um.sim.events = [];
      N.pull(um, 'VFD1'); run(0.5);
      const a1 = { fault: d.fault, hz: d.hz, red: O('LT_RED'), green: O('LT_GREEN'), mode: um.plc.mode, ev: (um.sim.events || []).join(' ') };
      if (a1.fault !== 73 || a1.hz || !a1.red || a1.green || a1.mode !== 'RUN' || !/VFD1: F073 EN Net Loss, its connection timed out \(C143 0 Fault\): it stopped\./.test(a1.ev)) bad.push('cable out: ' + JSON.stringify(a1));
      N.plug(um, 'VFD1'); run(4);
      const a2 = { seen: um.plc.read('VFD1:I.Faulted'), red: O('LT_RED'), hz: d.hz };
      press([um], 'startHeld'); run(1); const a3 = d.hz;
      press([um], 'stopHeld'); run(0.5); press([um], 'startHeld'); run(1);
      const a4 = { hz: d.hz, fault: d.fault, green: O('LT_GREEN') };
      if (!a2.seen || !a2.red || a2.hz || a3 || a4.hz !== 60 || a4.fault || !a4.green) bad.push(`back: ${JSON.stringify(a2)}, START alone ${a3}, STOP and START ${JSON.stringify(a4)}`);
      // the controller to PROG with C144 2 Zero Data: 0 Hz, still running; back in RUN it moves off on its own
      um.plc.mode = 'PROG'; run(0.5); const p1 = { hz: d.hz, run: d.run };
      um.plc.mode = 'RUN'; run(0.5); const p2 = d.hz;
      if (p1.hz !== 0 || !p1.run || p2 !== 60) bad.push(`PROG with C144 2: ${JSON.stringify(p1)}, back in RUN ${p2}`);
      const ro = N.readout(um);
      if (!ro || ro[0] !== 'Network') bad.push('readout ' + JSON.stringify(ro));
    }
    // a drive set to EtherNet/IP with no network in service: it stands, whatever the maker's program does
    const h = clone(f); delete h.net; const Mh = F.machines(h), uh = Mh.find(m => m.st === 'unscrambler');
    for (const m of Mh) { m.plc = new P.PLC(); m.plc.load(m.good); m.loto = { power: true }; m.plc.modules = id => N.modStatus(m, id); }
    const dh = uh.drv && uh.drv.VFD1;
    if (!dh || !dh.none || uh.io['VFD1:O.Start'] || !tagAddr(uh.io, 'CONV')) bad.push('no network: ' + JSON.stringify({ drv: uh.drv && Object.keys(uh.drv), conv: tagAddr(uh.io, 'CONV') }));
    else {
      const runH = sec => { for (let i = 0; i < sec * 100; i++) for (const m of Mh) {
        m.plc.setInputs(FL.elecIn(m, m.sim.inputs(), SCAN / 1000)); if (m.sim.analog) m.plc.setAnalog(FL.elecAI(m, P.lx.ai(m.sim)));
        m.plc.scan(SCAN); m.sim.applyOutputs(FL.elecOut(m, m.plc.out(), SCAN / 1000)); if (m.sim.setAO) m.sim.setAO(m.plc.AO); m.sim.step(SCAN / 1000); } };
      for (const m of Mh) m.sim.startHeld = true; runH(0.3); for (const m of Mh) m.sim.startHeld = false; runH(3);
      const ro = N.readout(uh);
      if (!uh.plc.O[0] || dh.hz || uh.sim.v || !ro || ro[0] !== 'Drives' || !/VFD1 set to EtherNet\/IP, but not on your network in service: it stands/.test(ro[1])) bad.push(`no network: CONV ${uh.plc.O[0]}, ${dh.hz} Hz, belt ${uh.sim.v}, ${JSON.stringify(ro)}`);
    }
    check(G, 'in the hall', !bad.length, bad.length ? bad.join('; ') : 'VFD1 runs the belt at 60 Hz from your program; its cable out: F073 and the red light, START alone does nothing, STOP and START run it again; C144 2 in PROG stays running at 0 Hz and moves off back in RUN; with no network it stands');
  }
};
