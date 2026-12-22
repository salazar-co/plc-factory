// Checks on your line links over EtherNet/IP (step 6 Part 6b: plc-factory/js/link.js network links, plc.js handshake
// tags, net.js consumeOpen and the I/O tree row, progs.js the handshake in your programs' tests, trace.js), without the
// 3D game:
//  - the engine: <Name>_HS tags (BOOL), where they can go, the produced Ready (any mode) and the consumed tag through
//    fieldH, a consumed tag that never connected, and verify's warnings
//  - the plan and the loop check over your network: HANDSHAKE passes all five steps and says what it read; a DINT fails
//    PROG, locked out and unplugged; a wrong address (nobody, another controller, an HMI, another subnet) says why and
//    checks nothing else; what each link needs (your network, both machines yours, the type, the address)
//  - the save and the service: a network link goes in service only tested; the row; a network change takes it out;
//    LINK.hsOf
//  - your programs: the key gets |hs:, a program tested before goes out ('hs'); the work orders; the answers pass on the
//    consumer and the producer; the makers' programs and the usual mistakes fail with the right reason; the timeline
//    replays the consumed tag
//  - on the line: the tags on both controllers, nothing on I:0/7; the line makes as much as with the cable; the next
//    machine in PROG, locked out or its A1 cable out stops the machine before, which runs again on its own once it is
//    back; the I/O tree, the readout and the messages; the makers' programs leave the machine before waiting
'use strict';

module.exports = function link6bChecks(P, check) {
  const G = 'links6b', F = P.FACTORY, LK = P.LINK, N = P.NET, R = P.PROGS, MK = P.MK, FL = P.faults, BT = P.BOTTLE, TR = P.trace;
  if (!LK || !LK.hsOf || !LK.tick || !N || !N.consumeOpen || !R || !R.linkAware || !P.isHsBit) { check(G, 'Part 6b loaded', false, 'link.js network links, net.js consumeOpen, progs.js linkAware or plc.js handshake tags missing'); return; }
  const clone = o => JSON.parse(JSON.stringify(o));
  const fails = r => (r && r.lines ? r.lines.filter(l => !l.pass).map(l => l.text).join(' / ') : String(r));
  const row = cells => { const r = new Array(P.COLS).fill(null); (cells || []).forEach((c, i) => { r[i] = c; }); return r; };
  const rung = (rows, out) => { const r = { comment: '', rows: rows.map(row), links: [], out }; P.normalizeRung(r); return r; };

  // ---------- The engine ----------
  {
    const bad = [];
    const io = Object.assign({ 'I:0/0': { tag: 'START_PB' }, 'I:0/7': { tag: 'DS_READY', unwired: 'the capper says it is ready over EtherNet/IP now.' }, 'O:0/4': { tag: 'READY' } },
      LK.hsIo('Capper_HS', 'cons', 'capper'), LK.hsIo('Filler_HS', 'prod', 'rinser'));
    P.configure(io, null);
    const has = (L, a) => L.includes(a);
    if (['Capper_HS.Ready', 'Capper_HS.ConnectionStatus.RunMode', 'Capper_HS.ConnectionStatus.ConnectionFaulted', 'Filler_HS.Ready'].some(a => P.typeOf(a) !== 'BOOL' || !has(P.CONTACT_ADDRS, a))) bad.push('types or contacts');
    if (!has(P.BIT_OUT_ADDRS, 'Filler_HS.Ready') || has(P.BIT_OUT_ADDRS, 'Capper_HS.Ready') || P.HS.map(h => h.name + ':' + h.dir).join() !== 'Capper_HS:cons,Filler_HS:prod') bad.push('outputs / HS ' + JSON.stringify(P.HS));
    // (LINK.tick and the bench tests hand every consumed tag its data before the first scan; before that it reads faulted)
    const plc = new P.PLC();
    plc.load({ version: 1, rungs: [rung([[{ op: 'XIC', addr: 'I:0/0' }]], { op: 'OTE', addr: 'Filler_HS.Ready' }),
      rung([[{ op: 'XIC', addr: 'Capper_HS.Ready' }, { op: 'XIC', addr: 'Capper_HS.ConnectionStatus.RunMode' }, { op: 'XIO', addr: 'Capper_HS.ConnectionStatus.ConnectionFaulted' }]], { op: 'OTE', addr: 'B3:0/1' })] });
    const I = new Array(16).fill(false); I[0] = true; plc.setInputs(I); plc.scan(10);
    const never = { ok: plc.read('B3:0/1'), cf: plc.read('Capper_HS.ConnectionStatus.ConnectionFaulted'), prod: plc.produced('Filler_HS') };
    plc.consume('Capper_HS', { ready: false, run: true, faulted: false });
    plc.load({ version: 1, rungs: plc.program.rungs.concat([rung([[{ op: 'XIC', addr: 'I:0/0' }]], { op: 'OTE', addr: 'Capper_HS.Ready' })]) });
    plc.scan(10);
    const wrote = plc.read('Capper_HS.Ready');
    plc.consume('Capper_HS', { ready: true, run: true, faulted: false }); plc.scan(10);
    const on = plc.read('B3:0/1');
    if (wrote) bad.push('a rung wrote the consumed Ready');
    plc.consume('Capper_HS', { ready: true, run: false, faulted: false }); plc.scan(10);
    const prog = plc.read('B3:0/1');
    plc.consume('Capper_HS', { ready: true, run: true, faulted: true }); plc.scan(10);
    const lost = plc.read('B3:0/1'), rd = plc.read('Capper_HS.Ready');
    plc.mode = 'PROG'; I[0] = false; plc.setInputs(I); plc.scan(10);
    const held = plc.produced('Filler_HS');
    if (never.ok || !never.cf || !never.prod) bad.push('never connected / produced: ' + JSON.stringify(never));
    if (!on || prog || lost || !rd) bad.push(`DS_OK in RUN ${on}, PROG ${prog}, lost ${lost} (Ready held ${rd})`);
    if (!held) bad.push('the produced Ready did not hold in PROG');
    // verify: nothing reads the consumed Ready; Ready with no status; a contact on the unwired DS_READY; nothing writes the
    // produced Ready; a handshake this controller doesn't have
    const w1 = P.verify({ version: 1, rungs: [rung([[{ op: 'XIC', addr: 'I:0/7' }]], { op: 'OTE', addr: 'O:0/4' })] }).join(' | ');
    if (!/Nothing reads Capper_HS\.Ready: the capper tells this machine it is ready over EtherNet\/IP now/.test(w1) || !/DS_READY \(Local:1:I\.Pt07\.Data\) has nothing on it now/.test(w1) || !/Nothing writes Filler_HS\.Ready/.test(w1)) bad.push('verify 1: ' + w1);
    const w2 = P.verify({ version: 1, rungs: [rung([[{ op: 'XIC', addr: 'Capper_HS.Ready' }]], { op: 'OTE', addr: 'Filler_HS.Ready' }), rung([[{ op: 'XIC', addr: 'Labeler_HS.Ready' }]], { op: 'OTE', addr: 'B3:0/2' })] }).join(' | ');
    if (!/Capper_HS\.Ready keeps its last value with the capper in PROG or the connection lost: read Capper_HS\.ConnectionStatus\.RunMode \(XIC\) and Capper_HS\.ConnectionStatus\.ConnectionFaulted \(XIO\)/.test(w2)
      || !/Labeler_HS\.Ready: this controller has no tag Labeler_HS \(it has Capper_HS and Filler_HS\)\. It reads 0\./.test(w2) || /Nothing writes Filler_HS/.test(w2)) bad.push('verify 2: ' + w2);
    check(G, 'handshake tags in the engine', !bad.length, bad.length ? bad.join('; ') : 'BOOLs, the produced Ready an output; it holds in PROG; a consumed tag never connected reads ConnectionFaulted 1; Ready with RunMode and not ConnectionFaulted is true only in RUN and connected; verify warns about the unread tag, Ready alone, DS_READY with no wire, the unwritten produced tag and a tag the controller lacks');
  }

  // ---------- A factory with your builds, your network and your links ----------
  const job = () => {
    let f = F.norm({ v: 1, name: 'T', product: 'bottles', size: '1000', rate: 380 }); f.layout = F.suggest(f); f = F.norm(f);
    f.installed = {}; for (const t of R.ORDER) f.installed[t] = MK.makerBuild(t);
    return F.norm(f);
  };
  const netOn = f => { const s = N.suggest(f); N.setDraft(f, s); N.saveTest(f, N.commission(f, N.draft(f))); N.install(f); return f; };
  const f0 = netOn(job()), ns = N.installed(f0), a1 = t => ns.m[t].a1;
  const netPlan = (f, over) => { const p = LK.suggest(f); Object.assign(p.links, over || { filler: { via: 'net', type: 'hs', tree: a1('capper') } }); return p; };

  // ---------- The plan and the loop check ----------
  {
    const bad = [];
    const n1 = LK.normSys({ v: 1, links: { filler: { via: 'net', type: 'hs', tree: ' 10.10.20.014 ', c: '11-14', cable: 'c4' }, capper: { via: 'net', type: 'udt' }, rinser: { c: '11-14', cable: 'c4', type: 'hs', tree: '1.2.3.4' } } });
    if (JSON.stringify(n1) !== '{"v":1,"links":{"capper":{"via":"net"},"filler":{"via":"net","type":"hs","tree":"10.10.20.14"},"rinser":{"c":"11-14","cable":"c4"}}}' || JSON.stringify(LK.normSys(n1)) !== JSON.stringify(n1)) bad.push('normSys ' + JSON.stringify(n1));
    const pl = netPlan(f0, { filler: { via: 'net', type: 'hs', tree: a1('capper') }, capper: { via: 'net', type: 'dint', tree: a1('blabeler') }, rinser: { via: 'net', type: 'hs', tree: '10.10.20.99' },
      blabeler: { via: 'net', type: 'hs', tree: a1('capper') }, casepacker: { via: 'net', type: 'hs', tree: ns.m.palletizer.hmi.ip || '' }, unscrambler: { via: 'net', type: 'hs', tree: '192.168.7.20' } });
    const r = LK.commission(f0, pl), by = t => r.links.find(x => x.t === t);
    const hs = by('filler'), di = by('capper'), nob = by('rinser'), oth = by('blabeler'), hmi = by('casepacker'), sub = by('unscrambler');
    if (!hs || !hs.pass || hs.id !== 'Capper_HS' || !hs.net || hs.steps.length !== 5 || hs.steps.map(s => [s.read.ready, s.read.run, s.read.faulted].map(Number).join('')).join(' ') !== '110 010 100 111 111'
      || !/^1\. Capper_HS\.Ready forced on at the capper's laptop, the capper in RUN: the filler reads Ready 1, RunMode 1, ConnectionFaulted 0\. It may feed\.$/.test(hs.steps[0].text)
      || !/^3\. Forced on again, then the capper's key switch to PROG: the filler reads Ready 1, RunMode 0, ConnectionFaulted 0\. Ready still reads 1 \(in PROG the capper keeps sending its last value\), but RunMode went 0, so it waits\.$/.test(hs.steps[2].text)
      || !/ConnectionFaulted is 1, and Ready and RunMode hold what the capper last sent/.test(hs.steps[3].text)) bad.push('HANDSHAKE: ' + JSON.stringify(hs && hs.steps.map(s => s.text)));
    if (!di || di.pass || di.steps.map(s => s.ok ? 1 : 0).join('') !== '11000' || !/^1\. Labeler_HS\.0 forced on/.test(di.steps[0].text) || !/Labeler_HS\.0 still reads 1, and a plain DINT has nothing that says the bottle labeler is not running/.test(di.steps[2].text)
      || !/A plain DINT has no ConnectionFaulted bit to say the data is stale\. Pick HANDSHAKE/.test(di.steps[3].text)) bad.push('DINT: ' + JSON.stringify(di && di.steps.map(s => s.text)));
    const one = (x, re, what) => { if (!x || x.pass || x.steps.length !== 1 || x.steps[0].id !== 'conn' || !re.test(x.steps[0].text)) bad.push(what + ': ' + JSON.stringify(x && x.steps)); };
    one(nob, /\(16#0204\) Connection request timed out: nothing answered at 10\.10\.20\.99\. The rinser never hears the filler, so nothing else was checked\./, 'nobody');
    one(oth, /connected to 10\.10\.20\.\d+, but that is Capper controller A1, and it produces no CasePacker_HS/, 'another controller');
    if (ns.m.palletizer.hmi.ip && N.sameNet(ns.m.palletizer.hmi.ip, a1('casepacker'))) one(hmi, /\(16#0114\) Electronic keying mismatch/, 'an HMI');
    one(sub, /\(16#0204\) Connection request timed out: 192\.168\.7\.20 is not on its port's network, and there is no router/, 'another subnet');
    if (!/^5 of the 6 links failed: /.test(r.lines[0].text) && !/^6 of the 6 links failed/.test(r.lines[0].text)) bad.push('summary ' + r.lines[0].text);
    // what a link needs
    const nn = job(), cn = LK.checks(nn, netPlan(nn)).link.filler.filter(x => !x.ok).map(x => x.id).join();
    if (cn !== 'net') bad.push('no network: ' + cn);
    const nb = clone(f0); delete nb.installed.capper; const cb = LK.checks(F.norm(nb), netPlan(nb)).link.filler.filter(x => !x.ok);
    if (cb.map(x => x.id).join() !== 'own' || !/build and install the capper in the machine builder first/.test(cb[0].text)) bad.push('not yours: ' + JSON.stringify(cb));
    const ct = LK.checks(f0, netPlan(f0, { filler: { via: 'net', tree: '10.10.20.300' } })).link.filler.filter(x => !x.ok);
    if (ct.map(x => x.id).join() !== 'type,tree' || !/each number goes up to 255/.test(ct[1].text)) bad.push('type and address: ' + JSON.stringify(ct));
    const all = LK.commission(f0, netPlan(f0, Object.fromEntries(LK.ctxOf(f0).links.map(l => [l.t, { via: 'net', type: 'hs', tree: a1(l.d.t) }]))));
    if (!all.pass || !/Over EtherNet\/IP that is the connection status: RunMode and ConnectionFaulted\./.test(all.lines[0].text) || LK.bom(f0, netPlan(f0)).rows.length !== 10) bad.push('all six: ' + fails(all));
    check(G, 'the plan and the loop check over your network', !bad.length, bad.length ? bad.join('; ') : 'HANDSHAKE passes all five steps (110 / 010 / 100 / 111 / 111); a DINT fails PROG, locked out and unplugged; nobody at the address, another controller, an HMI and another subnet each say why and check nothing else; each link needs your network, both machines yours, the type and a good address; no cable on the parts list');
  }

  // ---------- The save and the service ----------
  const f1 = clone(f0);
  {
    const bad = [];
    LK.setDraft(f1, netPlan(f1));
    if (!/Test them first/.test(LK.install(f1) || '')) bad.push('installed untested');
    LK.saveTest(f1, LK.commission(f1, LK.draft(f1)));
    if (LK.install(f1) || !LK.inService(f1)) bad.push('not in service after a passed test');
    const rw = LK.row(f1);
    if (!rw || rw[1] !== 'Yours: 5 handshake cables, W-301, W-302, W-304, W-305 and W-306; 1 over EtherNet/IP, Capper_HS') bad.push('row ' + JSON.stringify(rw));
    const h1 = LK.hsOf(f1, 'filler'), h2 = LK.hsOf(f1, 'capper'), h3 = LK.hsOf(f1, 'rinser');
    if (!h1.cons || h1.cons.name !== 'Capper_HS' || h1.cons.from !== 'capper' || h1.prod || !h2.prod || h2.prod.to !== 'filler' || h2.cons || h3.cons || h3.prod) bad.push('hsOf ' + JSON.stringify([h1, h2, h3]));
    const sv = F.norm(clone(f1));
    if (!LK.inService(sv) || !LK.isNet(sv.link.installed.links.filler)) bad.push('the save lost it');
    const off = clone(sv); N.uninstall(off);
    if (LK.inService(off) || !/need your network in service/.test((LK.row(off) || [])[1] || '')) bad.push('network out: ' + JSON.stringify(LK.row(off)));
    const ch = clone(sv); const s2 = N.installed(ch); s2.m.capper.a1 = '10.10.20.44'; ch.net.installed = s2;
    if (LK.inService(ch) || !/the line or your network changed/.test((LK.row(ch) || [])[1] || '')) bad.push('network changed: ' + JSON.stringify(LK.row(ch)));
    const cab = job(); netOn(cab); LK.setDraft(cab, LK.suggest(cab)); LK.saveTest(cab, LK.commission(cab, LK.draft(cab))); LK.install(cab);
    const k1 = LK.installed(cab) && cab.link.at; const nc = clone(cab); const s3 = N.installed(nc); s3.m.capper.a1 = '10.10.20.44'; nc.net.installed = s3;
    if (!LK.inService(nc) || k1 !== LK.ctxOf(cab).key) bad.push('a network change took cable links out');
    check(G, 'the save and the service', !bad.length, bad.length ? bad.join('; ') : 'a network link goes in service only tested; "Yours: 5 handshake cables, ...; 1 over EtherNet/IP, Capper_HS"; it survives the save; your network out of service or changed takes it out (cable links stay); hsOf names the consumer and the producer');
  }

  // ---------- Your programs ----------
  let fA = null;
  {
    const bad = [];
    const g = clone(f0); const M0 = F.machines(g), fi0 = M0.find(m => m.st === 'filler');
    const plainAns = fi0.wos[0].answer; const rp = R.commission(plainAns, fi0.build, g, {});
    if (!rp.pass) bad.push('the cable answer failed: ' + fails(rp));
    R.install(g, 'filler', plainAns);
    const kc = R.progKey(g, 'filler');
    LK.setDraft(g, netPlan(g)); LK.saveTest(g, LK.commission(g, LK.draft(g))); LK.install(g);
    const kn = R.progKey(g, 'filler'), kp = R.progKey(g, 'capper');
    if (kn !== kc + '|hs:c=Capper_HS' || !/\|hs:p=Capper_HS$/.test(kp)) bad.push(`keys ${kc} -> ${kn}, capper ${kp}`);
    const out = R.prune(g);
    if (out.join() !== 'filler' || out.why.filler !== 'hs' || !R.oldProg(g, 'filler')) bad.push('prune ' + JSON.stringify([out, out.why]));
    const M = F.machines(g), fi = M.find(m => m.st === 'filler'), ca = M.find(m => m.st === 'capper');
    const wf = fi.wos[0], wc = ca.wos[0];
    if (!/Its link to the capper goes over EtherNet\/IP: your program reads Capper_HS, which the capper produces, where the maker's read DS_READY \(its terminal has no wire on it now\)\./.test(wf.brief)
      || wf.req[0] !== 'START runs it, STOP stops it, and the belt waits while the capper is not ready (Capper_HS.Ready 0), in PROG (RunMode 0) or not connected (ConnectionFaulted 1)'
      || !wf.learn.some(l => /^Consumed data keeps its last value/.test(l)) || !/^DS_OK, a new BOOL: XIC Capper_HS\.Ready, XIC Capper_HS\.ConnectionStatus\.RunMode, XIO Capper_HS\.ConnectionStatus\.ConnectionFaulted/.test(wf.hints[wf.hints.length - 1])
      || !wf.hints.some(h => /XIC DS_OK/.test(h)) || !wf.hints.some(h => /^Start with the starter rungs/.test(h) && !/DS_OK/.test(h))) bad.push('the filler\'s work order: ' + JSON.stringify({ brief: wf.brief.slice(-400), req: wf.req[0], hints: wf.hints }));
    if (!/Its link to the filler goes over EtherNet\/IP: your program writes Capper_HS\.Ready, which the filler consumes, with READY\./.test(wc.brief) || !/^Capper_HS\.Ready to the filler follows your belt/.test(wc.req[2])
      || wc.hints[wc.hints.length - 1] !== 'A rung after READY\'s: XIC READY, OTE Capper_HS.Ready. The filler reads it instead of the READY relay.') bad.push('the capper\'s work order: ' + JSON.stringify({ req: wc.req, hint: wc.hints.slice(-1) }));
    const T = (prog, m, re, what) => { const r = R.commission(prog, m.build, g, {}); if (re === true) { if (!r.pass) bad.push(`${what} failed: ${fails(r)}`); return r; } if (r.pass || !re.test(fails(r))) bad.push(`${what}: ${r.pass ? 'passed' : fails(r)}`); return r; };
    const ra = T(wf.answer, fi, true, 'the filler\'s answer'), rc = T(wc.answer, ca, true, 'the capper\'s answer');
    if (ra.pass && !/the handshake over EtherNet\/IP \(not ready, PROG, the connection lost\)/.test(ra.lines[0].text)) bad.push('run 1 text ' + ra.lines[0].text);
    T(fi.maker, fi, /^At 1\.5 s \(START: the machine runs\): After START, the belt \(CONV\) should run\./, 'the filler\'s maker program');
    T(ca.maker, ca, /^At 1\.5 s \(START: the machine runs\): Capper_HS\.Ready \(to the filler over EtherNet\/IP\) should be ON while your belt runs/, 'the capper\'s maker program');
    // the usual mistakes: Ready alone; Ready and RunMode without ConnectionFaulted; the producer's rung missing
    const edit = (p, fn) => { const q = clone(p); fn(q); return q; };
    const dsRung = p => p.rungs.find(r => /^DS_OK: /.test(r.comment || ''));
    const only = edit(wf.answer, q => { const r = dsRung(q); r.rows[0][1] = null; r.rows[0][2] = null; P.normalizeRung(r); });
    T(only, fi, /The capper's controller is in PROG: Capper_HS\.Ready still reads 1 \(in PROG it keeps sending its last value\), but Capper_HS\.ConnectionStatus\.RunMode is 0\. The belt has to wait: XIC Capper_HS\.ConnectionStatus\.RunMode next to Capper_HS\.Ready\./, 'Ready alone');
    const noCf = edit(wf.answer, q => { const r = dsRung(q); r.rows[0][2] = null; P.normalizeRung(r); });
    T(noCf, fi, /The connection to the capper is lost: Capper_HS\.ConnectionStatus\.ConnectionFaulted is 1, and Capper_HS\.Ready and RunMode hold what it last sent \(1\)\. The belt has to wait: XIO Capper_HS\.ConnectionStatus\.ConnectionFaulted/, 'no ConnectionFaulted');
    const noProd = edit(wc.answer, q => { q.rungs = q.rungs.filter(r => !(r.out && r.out.addr === 'Capper_HS.Ready')); });
    T(noProd, ca, /Capper_HS\.Ready \(to the filler over EtherNet\/IP\) should be ON while your belt runs/, 'the producer\'s rung missing');
    // the timeline replays the consumed tag
    const tr = R.commission(wf.answer, fi.build, g, { trace: true }), run = tr.trace && tr.trace.runs[0];
    if (!run || !run.hs || !run.hs.Capper_HS || !run.sigs.some(s => s.id === 'Capper_HS.ConnectionStatus.ConnectionFaulted' && s.group === 'hs' && s.changed)) bad.push('timeline: ' + JSON.stringify(run && { hs: !!run.hs, sigs: run.sigs.filter(s => s.group === 'hs').map(s => s.id) }));
    else {
      const k = run.sigs.find(s => s.id === 'Capper_HS.ConnectionStatus.ConnectionFaulted'), i = k.v.indexOf(1), pl = i > 0 ? TR.plcAt(run, i) : null;
      if (!pl || !pl.read('Capper_HS.ConnectionStatus.ConnectionFaulted') || !pl.read('Capper_HS.Ready')) bad.push('plcAt at the lost connection');
    }
    if (ra.pass) R.install(g, 'filler', wf.answer); if (rc.pass) R.install(g, 'capper', wc.answer);
    fA = g;
    check(G, 'your programs over EtherNet/IP', !bad.length, bad.length ? bad.join('; ') : 'the key gets |hs:, a program tested on the cable goes out ("hs"); the work orders say what to read and write; the answers pass on the filler and the capper; the makers\' programs, Ready alone, no ConnectionFaulted and no produced Ready fail with the right reason; the timeline replays the consumed tag');
  }

  // ---------- On the line ----------
  {
    const bad = [];
    const run = (ff, secs, ev) => {
      P.seed(11);
      const M = F.machines(ff), evs = [];
      for (const m of M) { m.plc = new P.PLC(); m.plc.load(m.good); m.loto = { power: true }; }
      const Z = new Array(16).fill(false);
      for (let i = 0; i < secs * 100; i++) {
        const t = i / 100;
        for (const x of M) { x.sim.startHeld = t > 0.5 && t < 0.8; x.sim.resetHeld = false; }
        if (ev) ev(M, i);
        LK.tick(M, 0.01);
        for (const x of M) { x.plc.setInputs(FL.elecIn(x, x.sim.inputs(), 0.01)); x.plc.setAnalog(P.lx.ai(x.sim)); x.plc.scan(10); x.sim.applyOutputs(FL.elecOut(x, x.loto.power ? x.plc.out() : Z)); x.sim.setAO(x.plc.AO); x.sim.step(0.01); }
        for (const x of M) while (x.sim.events.length) evs.push(x.st + ': ' + x.sim.events.shift());
        if (i % 100 === 0) for (const x of M) { const d = BT.DEFS[x.st]; if (d && d.refill) x.sim[d.refill[0]] = d.refill[1]; }
      }
      return { M, st: M[0].line.stats, evs };
    };
    const M0 = F.machines(fA), fi0 = M0.find(m => m.st === 'filler'), ca0 = M0.find(m => m.st === 'capper');
    if (!fi0.sim.dsNet || fi0.sim.inputs()[7] || !fi0.io['Capper_HS.ConnectionStatus.ConnectionFaulted'] || !fi0.io['I:0/7'].unwired || !ca0.io['Capper_HS.Ready'] || ca0.io['Capper_HS.ConnectionStatus.RunMode']
      || fi0.hsIn.via !== 'net' || ca0.hsOut !== fi0.hsIn || LK.cablesOf(fi0).join() !== 'W-302' || !fi0.ownProg || !ca0.ownProg) bad.push('attach');
    const cab = clone(f0); const plain = run(cab, 120), mine = run(fA, 120);
    if (mine.st.made !== plain.st.made || mine.st.bad || mine.st.dropped) bad.push(`made ${mine.st.made} over EtherNet/IP, ${plain.st.made} on the temporary cables`);
    // The capper in PROG, locked out and its A1 cable out, each for a while; how far the filler's belt moved in each window
    // (it stops under the valve to fill, so one moment says little), and what the panels said in each
    const log = {}, moved = {}, W = { run: [1500, 2100], prog: [2160, 2400], back: [2450, 3000], loto: [3030, 3200], power: [3700, 4300], a1: [4330, 4600], plugged: [4950, 5600] };
    const sc = run(fA, 57, (M, i) => {
      const fi = M.find(m => m.st === 'filler'), ca = M.find(m => m.st === 'capper');
      for (const k in W) if (i >= W[k][0] && i < W[k][1]) moved[k] = (moved[k] || 0) + fi.sim.v * 0.01;
      const snap = k => { log[k] = { st: fi.hsIn.rt.st, ready: fi.hsIn.rt.ready, rows: LK.readout(fi, M).map(r => r[1]), out: LK.readout(ca, M).map(r => r[1]), tree: (N.status(fi).tree.find(r => r.hs) || {}).text, disp: N.status(fi).display.join(' / '), io: N.status(fi).io }; };
      if (i === 2000) snap('run');
      if (i === 2100) ca.plc.mode = 'PROG';
      if (i === 2300) snap('prog');
      if (i === 2400) ca.plc.mode = 'RUN';
      if (i === 3000) ca.loto.power = false;
      if (i === 3100) snap('loto');
      if (i === 3200) ca.loto.power = true;
      if (i >= 3500 && i < 3540) ca.sim.resetHeld = true;
      if (i >= 3600 && i < 3630) ca.sim.startHeld = true;
      if (i === 4200) snap('power');
      if (i === 4300) N.pull(ca, 'a1', true);
      if (i === 4400) snap('a1');
      if (i === 4600) N.plug(ca, 'a1');
      if (i === 4700) snap('wait');
      if (i === 5500) snap('plugged');
    });
    const L = log, mv = k => +(moved[k] || 0).toFixed(2);
    if (!L.run || !(mv('run') > 0) || L.run.st !== 'run' || L.run.rows[0] !== 'Capper_HS from the capper over EtherNet/IP: ready' || L.run.out[0] !== 'Capper_HS.Ready to the filler over EtherNet/IP: 1' || L.run.tree !== 'Running: consuming Capper_HS' || L.run.io !== 'green') bad.push('running ' + JSON.stringify([mv('run'), L.run]));
    if (!L.prog || mv('prog') > 0 || L.prog.rows[0] !== 'Capper_HS from the capper over EtherNet/IP: Ready 1, RunMode 0 (not in RUN)') bad.push('PROG ' + JSON.stringify([mv('prog'), L.prog]));
    if (!(mv('back') > 0)) bad.push('back in RUN: the filler moved ' + mv('back'));
    if (!L.loto || mv('loto') > 0 || L.loto.st !== 'lost' || L.loto.rows[0] !== 'Capper_HS from the capper over EtherNet/IP: connection lost (16#0203), Ready held at 1' || !/Faulted \(16#0203\) Connection timed out: Capper_HS holds its last value/.test(L.loto.tree || '')
      || !/I\/O Fault Capper #0203 Connection timed out/.test(L.loto.disp) || L.loto.io !== 'flashing green') bad.push('locked out ' + JSON.stringify([mv('loto'), L.loto]));
    if (!L.power || !(mv('power') > 0) || L.power.st !== 'run') bad.push('power back, RESET and START ' + JSON.stringify([mv('power'), L.power]));
    if (!L.a1 || mv('a1') > 0 || L.a1.st !== 'lost') bad.push('A1 out ' + JSON.stringify([mv('a1'), L.a1]));
    if (!L.wait || L.wait.st !== 'wait' || !/connection coming back/.test(L.wait.rows[0])) bad.push('plugged, connecting ' + JSON.stringify(L.wait));
    if (!L.plugged || !(mv('plugged') > 0) || L.plugged.st !== 'run') bad.push('plugged back ' + JSON.stringify([mv('plugged'), L.plugged]));
    const ev = sc.evs.filter(e => /Capper_HS/.test(e));
    if (ev.length !== 4 || ev[0] !== 'filler: Capper_HS: the connection to the capper timed out (16#0203). Capper_HS.ConnectionStatus.ConnectionFaulted is 1; Ready and RunMode keep their last values.' || ev[1] !== 'filler: Capper_HS is connected again: the capper is sending.') bad.push('messages ' + JSON.stringify(ev));
    // the makers' programs with a network link: the filler waits for ever
    const mk = clone(fA); delete mk.progs; const wm = run(mk, 60), fw = wm.M.find(m => m.st === 'filler');
    if (fw.ownProg || wm.st.made > 0 || fw.sim.v > 0) bad.push(`the makers' programs: made ${wm.st.made}, filler belt ${fw.sim.v}`);
    check(G, 'on the line', !bad.length, bad.length ? bad.join('; ') : `the tags on both controllers, nothing on the filler's I:0/7; ${mine.st.made} bottles in 120 s over EtherNet/IP, the same as on the cables; the capper in PROG, locked out (16#0203, Ready held at 1) or its A1 out stops the filler, which runs again on its own once the capper is back; the I/O tree, the display and the messages; with the makers' programs the filler waits`);
  }
};
