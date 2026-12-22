// Checks on your factory's Ethernet network (step 6 Part 4e, plc-factory/js/net.js), without the 3D game:
//  - the catalog: five line or machine switches, the devices and how each gets its address, VB1's stations (one valve or
//    an inline head's valves and gates), RIO1's sockets, the address rules (network and broadcast numbers, rotary switches)
//  - the suggested setup passes all four steps of the test (power up, connections, a pull of every cable with the line
//    running, power off and on), with and without your drives; the machine makers' setup leaves only the line network
//    to do; an empty plan lists what is missing; the parts list
//  - 21 mistakes fail (or pass) for the right reason: a module that doesn't fault the controller, HOLD on the filler's
//    valves, Linear ports on the makers' addresses, a switch too small, BOOTP and DHCP after your laptop has gone home,
//    the I/O tree pointing at the wrong address or the wrong kind of device, duplicates, overlapping A1 and A2 ...
//  - a saved plan is cleaned up the same way every time; only a passed test goes in service; a change to the plan or to
//    what is on it (a drive taken out) needs a new test
//  - on the line: the tags become aliases (the program unchanged), the line makes the same with your network as without;
//    VB1's cable out faults the filler (Type 03 Code 16), going to RUN without it is Code 23, plugged back in it runs
//    again; the central HMI's cable out loses every tile at once; RIO1 without the major fault freezes its eyes and the
//    controller runs on; the HUD rows
'use strict';

module.exports = function netChecks(P, check) {
  const G = 'network4e', F = P.FACTORY, N = P.NET, W = P.PWR, BT = P.BOTTLE, FL = P.faults;
  if (!N) { check(G, 'net.js loaded', false, 'P.NET is missing'); return; }
  const clone = o => JSON.parse(JSON.stringify(o)), T = BT.TYPES;
  const job = () => { const f = F.norm({ v: 1, name: 'T', product: 'bottles', size: '1000', rate: 380 }); f.layout = F.suggest(f); return F.norm(f); };
  // a 480 V side of your own with drives on the filler and both palletizer motors (leads in the order each turns the right way)
  function withDrives(f) {
    const cw = W.ctxOf(f), sw = W.suggest(f);
    for (const id of ['filler:M1', 'palletizer:M1', 'palletizer:M2']) { const lead = sw.br[id].leads; sw.br[id] = W.sizeBranch(W.motorOf(cw, id), { vfd: true }); sw.br[id].leads = lead; }
    for (const m of cw.motors) { const b = sw.br[m.id]; if (b && W.bump(m, b).dir < 0) b.leads = '132'; }
    W.setDraft(f, sw); W.saveTest(f, W.commission(f, sw)); const e = W.install(f);
    return e ? null : f;
  }
  const f0 = job(), f = withDrives(job());
  if (!f) { check(G, 'a 480 V side with drives', false, 'could not put one in service'); return; }

  // ---------- The catalog ----------
  const cat = [];
  if (N.SW_IDS.join() !== 'none,us5,us8,us16,bms10,bms20' || N.SW_IDS.map(k => N.SWITCHES[k].ports).join() !== '0,5,8,16,10,18' || !N.SWITCHES.bms10.managed || N.SWITCHES.us8.managed) cat.push('switches ' + N.SW_IDS.join());
  if (N.KINDS.VB1.shipped !== '000' || N.KINDS.RIO1.shipped !== '999' || !/1732E-IB16M12DR/.test(N.KINDS.RIO1.model)) cat.push('VB1 / RIO1 as shipped');
  if (Object.keys(N.HOWS.VFD).join() !== 'param,bootp' || Object.keys(N.HOWS.VB1).join() !== 'sw,dhcp,dhcpOff' || Object.keys(N.HOWS.hmi).join() !== 'static,dhcp') cat.push('how each gets its address');
  const v1 = N.vbPoints(1), v4 = N.vbPoints(4);
  if (v1.length !== 1 || v1[0].tag !== 'FILL' || v1[0].a !== 'O:0/1' || v1[0].alias !== 'VB1:O.Data[0].0') cat.push('VB1 with one valve ' + JSON.stringify(v1));
  if (v4.map(p => p.tag).join() !== 'FILL1,IN_GATE,OUT_GATE,FILL2,FILL3,FILL4' || v4[5].a !== 'O:0/10' || v4[5].st !== 6) cat.push('VB1 on a 4-valve head ' + v4.map(p => p.tag + '@' + p.a).join());
  if (N.RIO_POINTS.map(p => `${p.tag}=${p.alias}`).join() !== 'PE_PICK=RIO1:I.Data.0,PAL_PRESENT=RIO1:I.Data.2,JAM_OK=RIO1:I.Data.4') cat.push('RIO1 ' + N.RIO_POINTS.map(p => p.tag).join());
  const why = { '': /no address/, '10.10.20.0': /network's own number/, '10.10.20.255': /broadcast/, '127.0.0.1': /can't be/, '192.168.1.300': /up to 255/, '10.10.20': /not an address/ };
  for (const ip in why) if (!why[ip].test(N.ipWhy(ip) || '')) cat.push(`ipWhy(${ip}) = ${N.ipWhy(ip)}`);
  if (N.ipWhy('10.10.20.11') || N.normIp(' 010.10.20.011 ') !== '10.10.20.11') cat.push('a good address');
  if (N.normSw('31') !== '031' || N.swOk('000') || N.swOk('999') || !N.swOk('254') || N.swIp('041') !== '192.168.1.41') cat.push('rotary switches');
  if (N.TIMEOUT !== 0.1) cat.push('timeout ' + N.TIMEOUT);
  check(G, 'catalog', !cat.length, cat.length ? cat.join('; ') : 'US5T / US8T / US16T / BMS10CGL; VB1 1 or 6 stations, RIO1 sockets 0-2; network and broadcast addresses refused; switches 001-254');

  // ---------- The suggested setup, the makers' setup, an empty plan ----------
  const sug = [], ports = r => +((r.notes[0] || '').match(/^(\d+) ports/) || [])[1];
  const c0 = N.ctxOf(f0), c1 = N.ctxOf(f);
  if (!c0 || c0.mach.length !== 7 || c0.mach.some(m => m.drives.length)) sug.push('the factory with no drives: ' + (c0 && c0.key));
  if (!c1 || c1.mach.find(m => m.t === 'filler').drives.map(d => d.id + '=' + d.load).join() !== 'VFD1=M1' || c1.mach.find(m => m.t === 'palletizer').drives.length !== 2) sug.push('the drives ' + (c1 && c1.key));
  const r0 = N.commission(f0, N.suggest(f0)), r1 = N.commission(f, N.suggest(f));
  if (!r0.pass || ports(r0) !== 24) sug.push('suggested, no drives: ' + r0.lines.filter(l => !l.pass).map(l => l.text).join(' / ') + ' ports ' + ports(r0));
  if (!r1.pass || ports(r1) !== 27 || r1.steps.length !== 4 || r1.steps[2].rows.length !== 27) sug.push('suggested, with drives: ' + r1.lines.map(l => (l.pass ? '' : 'x ') + l.text).join(' / '));
  const mk = N.checks(f, N.makers(f, N.empty())), mkBad = mk.all.filter(c => !c.ok);
  if (mkBad.length !== 16 || mkBad.some(c => !/^(lsw|chmi|a1|to:\w+)$/.test(c.part || ''))) sug.push('the makers\' setup leaves ' + mkBad.map(c => c.part + ': ' + c.text).join(' / '));
  const e0 = N.commission(f, N.empty());
  if (e0.pass || e0.checks.all.filter(c => !c.ok).length < 49) sug.push('an empty plan: ' + e0.checks.all.filter(c => !c.ok).length + ' to fix');
  const b = N.bom(f, N.suggest(f)), has = re => b.rows.some(r => re.test(r.name));
  if (!has(/Network cabinet/) || !has(/1783-BMS10CGL/) || !has(/ArmorBlock 1732E-IB16M12DR/) || !has(/valve bank/) || !(b.total > 9000)) sug.push('parts list ' + N.money(b.total));
  check(G, 'suggested setup passes', !sug.length, sug.length ? sug.join('; ') : `27 ports, all four steps pass (24 without your drives); the makers' setup leaves ${mkBad.length} line network settings; an empty plan ${e0.checks.all.filter(c => !c.ok).length} to fix; parts ${N.money(b.total)}`);

  // ---------- Mistakes ----------
  const base = N.suggest(f), cache = {}, out = [];
  const M = {
    vb_nomf: [s => { s.m.filler.dev.VB1.mf = false; }, /ran on without VB1: the filler sat with FILL on/],
    vb_hold: [s => { s.m.filler.dev.VB1.fs = 'hold'; }, /held a fill valve open .* over the top .*HOLD output stays/],
    vb_hold_nomf: [s => { s.m.filler.dev.VB1.fs = 'hold'; s.m.filler.dev.VB1.mf = false; }, /went on the floor and \d+ bottles went out overfilled/],
    rio_nomf: [s => { s.m.palletizer.dev.RIO1.mf = false; }, /ran on blind, stacking \d+ cases; .* on the floor/],
    linear: [s => { s.m.capper.mode = 'linear'; }, /Capper HMI: 192\.168\.1\.10 is not on the line network/],
    linear2: [s => { s.m.capper.mode = 'linear'; s.m.rinser.mode = 'linear'; }, /Capper HMI: 192\.168\.1\.10 was already taken by Rinser HMI/],
    us8: [s => { s.line.sw = 'us8'; }, /has 8 ports, and 7 controllers, the central HMI and a free one for your laptop need 9/],
    bootp: [s => { s.m.filler.dev.VFD1.how = 'bootp'; }, /VFD1 .*asked for its address \(BOOTP\) and nothing answered/],
    hmidhcp: [s => { s.m.capper.hmi.how = 'dhcp'; }, /Capper HMI asked for its address \(DHCP\) and nothing answered/],
    rio_dhcp: [s => { s.m.palletizer.dev.RIO1.how = 'dhcp'; s.m.palletizer.dev.RIO1.ip = '192.168.1.41'; }, /Type 03 Code 23: RIO1/],
    rio_dhcpoff: [s => { s.m.palletizer.dev.RIO1.how = 'dhcpOff'; s.m.palletizer.dev.RIO1.ip = '192.168.1.41'; }, null],
    tree: [s => { s.m.filler.dev.VB1.tree = '192.168.1.32'; }, /VB1: \(16#0204\) Connection request timed out/],
    treeDrive: [s => { s.m.filler.dev.VB1.tree = '192.168.1.21'; }, /\(16#0114\) Electronic keying mismatch/],
    dupA1: [s => { s.m.capper.a1 = '10.10.20.13'; }, /"Duplicate IP" on its display/],
    overlap: [s => { s.m.capper.a2 = '10.10.20.1'; }, /Studio 5000 won't/],
    hmito: [s => { s.m.capper.hmi.to = '192.168.1.2'; }, /Capper HMI: Communication error: nothing answered at 192\.168\.1\.2/],
    tileTo: [s => { s.line.hmi.to.capper = '10.10.20.13'; }, /it would show the wrong machine/],
    dupHmi: [s => { s.m.capper.hmi.ip = '192.168.1.1'; }, /"IP address conflict" on its screen/],
    sw_none: [s => { s.m.capper.sw = 'none'; s.m.filler.sw = 'none'; }, /Filler: no switch, but one A2 port for 3 devices/],
    us5: [s => { s.m.palletizer.sw = 'us5'; }, null],
    empty: [s => { for (const k in s) delete s[k]; }, /choose the switch for NC-1/]
  };
  let nOk = 0, slow = 0;
  for (const k in M) {
    const s = clone(base); M[k][0](s);
    const t0 = Date.now(), r = N.commission(f, s, { cache }); slow = Math.max(slow, Date.now() - t0);
    const txt = r.checks.all.filter(c => !c.ok).map(c => c.text).concat(...r.steps.map(st => st.rows.filter(x => !x.ok).map(x => x.text))).join(' | ');
    const ok = M[k][1] ? !r.pass && M[k][1].test(txt) : r.pass;
    if (ok) nOk++; else out.push(`${k}: ${r.pass ? 'passed' : txt.slice(0, 300)}`);
  }
  check(G, 'mistakes', !out.length, out.length ? out.join('; ') : `${nOk} setups fail or pass for the right reason, e.g. no major fault on VB1: "the filler sat with FILL on"; HOLD: "a fill valve open, over the top"; BOOTP: nothing answers after your laptop goes home; a DHCP-disabled RIO1 and a 5-port palletizer switch pass (slowest test ${slow} ms)`);

  // ---------- The save ----------
  const sv = [], g = job(), gf = withDrives(g), sg = N.suggest(gf);
  const dirty = clone(sg); dirty.m.filler.dev.VB1.sw = '31'; dirty.m.filler.a2 = ' 192.168.001.001 '; dirty.junk = 1; dirty.m.nope = { mode: 'dual' }; dirty.line.sw = 'us99';
  const n1 = N.normSys(dirty);
  if (N.keyOf(n1) !== N.keyOf(N.normSys(n1)) || n1.m.filler.dev.VB1.sw !== '031' || n1.m.filler.a2 !== '192.168.1.1' || n1.m.nope || n1.line.sw !== null || n1.junk) sv.push('clean-up ' + JSON.stringify(n1).slice(0, 160));
  if (N.keyOf(N.full(sg, N.ctxOf(gf))) !== N.keyOf(sg)) sv.push('full() changes the key');
  N.setDraft(gf, sg);
  if (N.install(gf) === null) sv.push('went in service with no test');
  const rg = N.commission(gf, N.draft(gf)); N.saveTest(gf, rg);
  if (!rg.pass || N.install(gf) !== null || !N.inService(gf)) sv.push('a passed test did not go in service');
  const rt = F.norm(JSON.parse(JSON.stringify(gf))); // the save round trip
  if (!rt.net || N.keyOf(N.installed(rt)) !== N.keyOf(sg) || !N.inService(rt) || !N.testOf(rt) || !N.testOf(rt).pass) sv.push('round trip ' + JSON.stringify(rt.net && Object.keys(rt.net)));
  const ed = clone(N.draft(gf)); ed.m.capper.hmi.ip = '192.168.1.11'; N.setDraft(gf, ed);
  if (N.testOf(gf) || !N.inService(gf) || N.sameAsDraft(gf)) sv.push('an edit after the test: test ' + !!N.testOf(gf));
  const gx = clone(gf); W.uninstall(gx); // the drives go: what is on the network changed
  if (N.inService(gx) || !/out of service/.test((N.row(gx) || [])[1] || '')) sv.push('a drive taken out: still in service ' + JSON.stringify(N.row(gx)));
  N.uninstall(gf); if (N.inService(gf) || N.installed(gf)) sv.push('uninstall');
  check(G, 'the save', !sv.length, sv.length ? sv.join('; ') : 'cleaned the same way twice, only a passed test goes in service, the round trip keeps it, an edit or a drive taken out needs a new test');

  // ---------- On the line ----------
  const ln = [], SCAN = 10;
  function line(fx) {
    const Mx = F.machines(fx);
    for (const m of Mx) { m.plc = new P.PLC(); m.plc.load(m.good); m.loto = { power: true }; }
    return Mx;
  }
  const run = (Mx, sec) => { for (let i = 0; i < sec * 100; i++) for (const m of Mx) {
    m.plc.setInputs(FL.elecIn(m, m.sim.inputs(), SCAN / 1000)); if (m.sim.analog) m.plc.setAnalog(FL.elecAI(m, P.lx.ai(m.sim)));
    m.plc.scan(SCAN); m.sim.applyOutputs(FL.elecOut(m, m.plc.out(), SCAN / 1000)); if (m.sim.setAO) m.sim.setAO(m.plc.AO); m.sim.step(SCAN / 1000); } };
  const start = Mx => { for (const m of Mx) m.sim.startHeld = true; run(Mx, 0.3); for (const m of Mx) m.sim.startHeld = false; };
  const drain = m => m.sim.events.splice(0);
  // the same factory with the makers' networks, and with yours in service
  const fa = withDrives(job()), fb = withDrives(job());
  const sb = N.suggest(fb); N.setDraft(fb, sb); N.saveTest(fb, N.commission(fb, sb)); N.install(fb);
  const Ma = line(fa), Mb = line(fb);
  const fi = Mb.find(m => m.st === 'filler'), pa = Mb.find(m => m.st === 'palletizer');
  if (Ma.some(m => m.net) || Mb.some(m => !m.net) || fi.net.devs.join() !== 'hmi,VFD1,VB1' || pa.net.devs.join() !== 'hmi,VFD1,VFD2,RIO1') ln.push('on the machines: ' + Mb.map(m => m.st + ':' + (m.net ? m.net.devs.join('/') : '-')).join(' '));
  P.configure(fi.io, null);
  if (fi.io['O:0/1'].alias !== 'VB1:O.Data[0].0' || P.TAGS['O:0/1'].alias !== 'VB1:O.Data[0].0' || P.idOf('VB1:O.Data[0].0') !== 'O:0/1' || !/on VB1 station 1/.test(fi.io['O:0/1'].desc)) ln.push('FILL alias ' + JSON.stringify(fi.io['O:0/1']));
  if (pa.io['I:0/2'].alias !== 'RIO1:I.Data.0' || P.wiring.devices(pa).I.find(d => d.addr === 'I:0/2').net !== 'RIO1') ln.push('PE_PICK on RIO1');
  start(Ma); start(Mb); run(Ma, 120); run(Mb, 120);
  const made = Mx => Mx[0].line ? Mx[0].line.stats.made : null;
  if (made(Ma) !== made(Mb) || !(made(Mb) > 10)) ln.push(`the line made ${made(Mb)} on your network, ${made(Ma)} on the makers'`);
  Mb.forEach(drain);
  // the filler's belt drive over 10 s: Running at some Hz while it moves bottles, Stopped while it fills
  let seen = null; for (let k = 0; k < 100 && !seen; k++) { run(Mb, 0.1); const d = N.driveInfo(fi, 'VFD1'); if (d.ok && d.run && d.hz > 0) seen = d; }
  if (N.readout(fi)[1] !== 'Dual-IP, all connected' || !seen || !/^VFD1: Running \d+\.\d Hz, \d+\.\d\d A$/.test(seen.text)) ln.push('readout ' + JSON.stringify([N.readout(fi), seen, N.driveInfo(fi, 'VFD1')]));
  // VB1's cable out: the major fault, then back
  N.pull(fi, 'VB1'); run(Mb, 0.2);
  const ev1 = drain(fi).join(' ');
  if (fi.plc.mode !== 'FAULT' || fi.plc.fault.code !== 16 || fi.plc.fault.mod !== 'VB1' || !/I\/O fault VB1 #0203/.test(ev1) || !/major faulted: Type 03 Code 16/.test(ev1) || fi.plc.out().some(Boolean)) ln.push('VB1 pulled: ' + fi.plc.mode + ' ' + ev1);
  const st = N.status(fi);
  if (!/Major Fault T03:C16/.test(st.display[0]) || st.io !== 'flashing red' && st.io !== 'flashing green' || st.tree.find(r => r.id === 'VB1').st !== 'lost' || st.sw.ports.find(q => q.id === 'VB1').link) ln.push('status ' + JSON.stringify(st).slice(0, 200));
  if (!N.toRun(fi) || N.toRun(fi).code !== 23) ln.push('to RUN without VB1: ' + JSON.stringify(N.toRun(fi)));
  run(Mb, 1); if (fi.net.conn.VB1.code !== 0x0204) ln.push('still asking: ' + N.hex(fi.net.conn.VB1.code));
  N.plug(fi, 'VB1'); run(Mb, 1); const w1 = fi.net.conn.VB1.st; run(Mb, 3);
  if (w1 !== 'wait' || fi.net.conn.VB1.st !== 'run' || N.toRun(fi) || !/VB1 is connected again/.test(drain(fi).join(' '))) ln.push(`plugged back: ${w1} then ${fi.net.conn.VB1.st}`);
  if (!N.clearFault(fi) || fi.plc.mode !== 'PROG') ln.push('clear the fault: ' + fi.plc.mode);
  fi.plc.mode = 'RUN';
  // the central HMI's cable: every tile at once, one message
  N.pull(fi, 'chmi'); run(Mb, 0.3);
  const lev = N.lineEvents(Mb);
  if (Mb.some(m => N.tileOk(m)) || lev.length !== 1 || !/Central HMI: no comms with any machine/.test(lev[0]) || Mb.some(m => drain(m).some(t => /central HMI/.test(t)))) ln.push('the central HMI cable: ' + Mb.map(m => N.tileOk(m)).join() + ' ' + lev.join());
  N.plug(fi, 'chmi'); run(Mb, 4); if (!Mb.every(m => N.tileOk(m))) ln.push('the tiles did not come back');
  // the palletizer's HMI cable, then RIO1 without the major fault: frozen eyes, the controller runs on
  N.pull(pa, 'hmi'); run(Mb, 0.3); if (N.hmiOk(pa) || !/Communication error/.test(drain(pa).join(' '))) ln.push('the palletizer HMI cable'); N.plug(pa, 'hmi'); run(Mb, 4);
  pa.net.dev.RIO1.mf = false; N.pull(pa, 'RIO1'); run(Mb, 2);
  const ev2 = drain(pa).join(' ');
  if (pa.plc.mode !== 'RUN' || !pa.net.frozen || pa.net.frozen.length !== 3 || !/frozen at their last values/.test(ev2) || N.readout(pa)[1] !== 'RIO1 not connected') ln.push('RIO1 without the major fault: ' + pa.plc.mode + ' ' + ev2 + ' ' + JSON.stringify(N.readout(pa)));
  if (N.driveInfo(pa, 'VFD1').ok) { /* its own cable is still in */ } else ln.push('VFD1 lost with RIO1');
  N.pull(pa, 'a2'); run(Mb, 0.3); if (N.driveInfo(pa, 'VFD1').ok || !/status stale/.test(N.driveInfo(pa, 'VFD1').text)) ln.push('A2 out: ' + JSON.stringify(N.driveInfo(pa, 'VFD1')));
  check(G, 'on the line', !ln.length, ln.length ? ln.join('; ') : `the tags are aliases, the line made ${made(Mb)} on your network as on the makers'; VB1 out: Type 03 Code 16, Code 23 going to RUN, Running 3 s after it is back; the central HMI cable: 7 tiles, 1 message; RIO1 with no major fault: eyes frozen, it runs on`);

  // ---------- The HUD rows ----------
  const hud = [], h = withDrives(job()), rowOf = x => (F.readout(x).find(r => r[0] === 'Network') || [])[1] || '';
  const a0 = rowOf(h); N.setDraft(h, N.suggest(h)); const a1 = rowOf(h);
  N.saveTest(h, N.commission(h, N.draft(h))); N.install(h); const a2 = rowOf(h);
  const hx = clone(h); W.uninstall(hx); const a3 = rowOf(hx);
  if (a0 !== 'The machine makers\' own networks' || a1 !== 'The machine makers\' own networks (yours is planned)' || a2 !== 'Yours: 7 controllers and 13 devices on EtherNet/IP' || !/out of service/.test(a3)) hud.push([a0, a1, a2, a3].join(' / '));
  check(G, 'HUD rows', !hud.length, hud.length ? hud.join('; ') : [a0, a1, a2, a3].join(' / '));
};
