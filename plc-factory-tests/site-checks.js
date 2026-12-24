// Checks on a ready-made plant's own switchboard and compressed air (plc-factory/js/site.js), without the 3D game:
//  - its air system passes the same air test as one you plan yourself (air.js commission), with both compressors
//  - every feeder's breaker and cable suit what they feed, no two share a space, and the prints name each machine's feeder
//  - UCP-1's program verifies, passes its bench test, also through its wiring; a program without the 3 s delay or the latch fails
//  - on the line: it makes the same as with the constant 6 bar it had before; a valve shut in the hall starves its machine;
//    both compressors off brings the pressure down, UCP-1's beacon and alarm on, the bottles still count right; RESET
//  - lockout: a feeder off kills its machine up to the top of its disconnect, its lock counts as a lockout, the
//    machine's own disconnect is a separate handle; a compressor locked out at its feeder doesn't run
//  - the other plants, and your factory, are as they were
'use strict';

module.exports = function siteChecks(P, check, ONLY) {
  const G = 'site', S = P.SITE, A = P.AIR, U = P.UTIL, FL = P.faults, W = P.PWR, PW = P.power;
  const hall0 = S.hall(), pads0 = JSON.stringify(A.padsAt());
  const PLANT = { bottling: P.BOTTLE, packaging: P.PACK, carparts: P.CARPARTS, bakery: P.BAKERY, water: P.WATER }; let plant = 'bottling';
  const boot = air => {
    P.seed(11);
    const M = PLANT[plant].machines(), u = air ? S.attach(M) : null;
    for (const m of M) { m.plc = new P.PLC(); m.plc.load(m.good); m.loto = { power: true, lock: false, dumped: false, tried: false, who: '' }; }
    if (air) S.wire(M);
    return { M, u, line: M[0].line, air: M[0].line.air || null, ev: [], low: {} };
  };
  const run = (g, secs, start) => {
    for (let i = 0; i < secs * 100; i++) {
      const t = i / 100;
      for (const x of g.M) {
        const on = x.loto.power;
        if (x.kind === 'station') { x.sim.startHeld = !!start && t > 0.5 && t < 0.8; x.sim.resetHeld = false; }
        x.plc.setInputs(FL.elecIn(x, x.sim.inputs(), 0.01)); if (x.sim.analog) x.plc.setAnalog(P.lx.ai(x.sim)); x.plc.scan(10);
        const o = FL.elecOut(x, on ? x.plc.out() : new Array(16).fill(false), 0.01); x.sim.applyOutputs(on ? o : new Array(16).fill(false)); if (x.sim.setAO) x.sim.setAO(x.plc.AO); x.sim.step(0.01);
        for (const e of x.sim.events) g.ev.push([x.id, e]); x.sim.events.length = 0;
      }
      if (g.air) for (const s of g.air.users) g.low[s.u.id] = Math.min(g.low[s.u.id] === undefined ? 99 : g.low[s.u.id], s.p);
    }
    return g;
  };

  for (const id of Object.keys(S.SITES)) {
    if (ONLY && !ONLY.includes(id)) continue;
    S.use(id); plant = id;
    const g = boot(true), u = g.u, c = S.ctx(g.M), r = A.commission(S.air(c), c);
    check(G, id + ' air test', r.pass && c.users.length === { bottling: 6, packaging: 6, carparts: 5, bakery: 2, water: 1 }[id], r.pass ? `${c.users.length} drops, lowest ${Math.min(...r.users.map(x => x.min)).toFixed(2)} bar at a machine, header loses ${r.dpAvg.toFixed(2)} bar, ${Math.round((r.cap / (r.avg + r.leak) - 1) * 100)}% to spare` : r.lines.filter(l => !l.pass).map(l => l.text).join(' / '));

    const bad = [], cap = { 14: 15, 12: 20, 10: 30 };
    S.list.forEach((f, i) => {
      if (f.n !== i + 1) bad.push(`${f.name} is F${f.n}`);
      if (!S.BRK.includes(f.amps)) bad.push(`${f.name}: ${f.amps} A is no standard breaker`);
      if (f.amps > (cap[f.awg] || S.awgOf(f.awg).amp)) bad.push(`${f.name}: ${f.awg} AWG behind ${f.amps} A`);
      if (f.load > f.amps * 0.8 + 1e-9 || (f.mca && f.amps < f.mca)) bad.push(`${f.name}: ${f.amps} A for ${f.load.toFixed(1)} A`);
      const m = f.m && g.M.find(x => x.id === f.m);
      if (m && (f.amps < PW.mainA(m) || !m.mccFeed || m.mccFeed.sp !== f.n)) bad.push(`${f.name}: its breaker or its prints`);
    });
    const need = g.M.filter(m => m.kind === 'station').length + 4;
    check(G, id + ' feeders', !bad.length && S.list.length === need && S.list.length <= P.FACTORY.MSB.feeders, bad.length ? bad.slice(0, 4).join('; ') : `${S.list.length} feeders, each breaker and cable suits its load, on the prints`);

    P.configure(u.io, null); const v = P.verify(u.good, u.io), w = u.wos[0], ok = P.runSimTest(w.answer, w.test, u.Sim);
    const edit = fn => { const p = P.clone(w.answer); fn(p.rungs); return P.runSimTest(p, w.test, u.Sim).pass; };
    const noDelay = edit(R => { R.find(x => x.out.op === 'TON').out.pre = 100; }), noLatch = edit(R => { R.find(x => x.out.op === 'OTL').out.op = 'OTE'; R.splice(R.findIndex(x => x.out.op === 'OTU'), 1); });
    const lost = P.lx.leftovers(w.test.runs[0].checks({}, {}).flat().filter(x => typeof x === 'string').concat(w.brief, w.req, w.learn, w.hints).map(t => P.lx.text(t, u.io)).join(' '));
    check(G, id + ' UCP-1', !v.length && ok.pass && !noDelay && !noLatch && !lost.length, v.length ? v.join('; ') : ok.pass ? noDelay || noLatch ? 'a wrong program passed: ' + [noDelay && 'no delay', noLatch && 'no latch'] : `${ok.lines.length} checks passed; without the delay or the latch it fails` : ok.lines.filter(l => !l.pass).map(l => l.text).join('; '));
    const FP = P.faults.PARTS[u.id], wr = P.wiring.devices(u);
    const txt = Object.values(FP).map(x => x.look(u.sim, u) + x.meter(u.sim, u).flat().join(' ')).join(' ') + U.readout(u).flat().join(' ') + JSON.stringify(U.hmiRows(u));
    check(G, id + ' UCP-1 screens', Object.keys(FP).sort().join() === 'comp:C-1,comp:C-2,pt:PT-201' && wr.I.length === 5 && wr.O.length === 1 && !/undefined|NaN|[Ff]iller|pump/.test(txt), /undefined|NaN|[Ff]iller|pump/.test(txt) ? txt.slice(0, 200) : 'its wiring, readout, HMI and compressors to look at');

    // the line, with the air and with the constant 6 bar the plant had before
    S.use(null); const was = run(boot(false), 420, true); S.use(id); const now = run(boot(true), 420, true);
    const n0 = was.line.stats, n1 = now.line.stats, lowest = Math.min(...Object.values(now.low)), alarms = now.ev.filter(e => e[0] === u.id || /[Ll]ow air|No air|Plant air/.test(e[1]));
    check(G, id + ' line', (id === 'water' ? n0.good > 10 : n0.made > (id === 'bottling' ? 60 : 30)) && Math.abs(n1.made - n0.made) <= 2 && (n1.good === n0.good || Math.abs(n1.good - n0.good) <= 1) && lowest > 5 && !alarms.length, `made ${n1.made} (${n0.made} before), good ${n1.good} (${n0.good}), lowest air ${lowest.toFixed(2)} bar${alarms.length ? ', ' + alarms[0][1] : ''}`);

    // a valve shut in the hall, then both compressors off
    const gr = now.air.net.drops, hv = us => now.air.sys.runs.find(x => x.id === gr[us].run).parts.find(p => p.kind === 'ball').id, one = c.users[c.users.length - 1].id;
    now.air.toggleValve(hv(one)); run(now, 6); const cut = now.air.read(one).p, others = now.air.read(c.users[0].id).p, said = now.ev.some(e => /No air at the/.test(e[1]));
    now.air.toggleValve(hv(one)); run(now, 3);
    const u2 = now.u, back = now.air.read(one).p; now.ev.length = 0;
    now.air.compMode('C-1', 'off'); run(now, 400); for (let w = 0; w < 1500 && !now.air.read('C-2').starts; w += 20) run(now, 20); const c2 = now.air.read('C-2').starts, pr = now.air.pl.p, quiet = !u2.sim.out[0];
    now.air.compMode('C-2', 'off'); let t = 0; while (t < 2400 && !u2.sim.out[0]) { run(now, 5); t += 5; }
    const pB = now.air.read('PT-201').p, ev = now.ev.find(e => e[0] === u2.id); run(now, 5); const ev2 = now.ev.find(e => e[0] === u2.id) || ev;
    now.air.compMode('C-1', 'auto'); now.air.compMode('C-2', 'auto'); run(now, 60); const latched = u2.sim.out[0]; u2.sim.resetHeld = true; run(now, 0.5); u2.sim.resetHeld = false; run(now, 0.5);
    check(G, id + ' air lost', cut < 0.1 && (others > 5 || c.users.length < 2) && said && back > 5 && c2 >= 1 && pr > 5.8 && quiet && pB < 5.8 && ev2 && /Low air/.test(ev2[1]) && latched && !u2.sim.out[0], `a shut valve: ${cut.toFixed(1)} bar there, ${others.toFixed(1)} elsewhere${said ? '' : ' (nothing said)'}; C-1 off: C-2 started, ${pr.toFixed(1)} bar; both off: the beacon at ${pB.toFixed(1)} bar after ${t} s${ev2 ? '' : ' (no alarm)'}; RESET ${u2.sim.out[0] ? 'left it on' : 'cleared it'}`);

    // lockout at the switchboard
    const m = now.M[0], f = S.feederOf(m), volts = () => parseFloat(PW.measure(m, 'pw:L1', 'pw:L2', 'VAC').text), steps = [];
    const st = (what, x) => { if (!x) steps.push(what); };
    m.loto.power = false; st('DS1 off leaves its top live', volts() > 400 && !m.loto.power && f.on); m.loto.power = true;
    st('no lock on a breaker that is on', S.feederDo(f.n, 'lock', 'Sam') === null);
    st('off', S.feederDo(f.n, 'off') && volts() < 1 && !m.loto.power && m.loto.own.power && !m.loto.lock);
    st('lock', S.feederDo(f.n, 'lock', 'Sam') && m.loto.lock && m.loto.who === 'Sam' && !m.loto.own.lock && S.feederDo(f.n, 'on') === null);
    m.loto.power = false; m.loto.lock = true; m.loto.who = 'Kim'; st('two locks', m.loto.who === 'Kim'); m.loto.lock = false; st('its own lock off, still locked at the feeder', m.loto.lock && m.loto.who === 'Sam'); m.loto.power = true;
    st('unlock and on', S.feederDo(f.n, 'unlock') && !m.loto.lock && !m.loto.power && S.feederDo(f.n, 'on') && m.loto.power && volts() > 400);
    const fc = S.list.find(x => x.pt === 'C-1'); S.feederDo(fc.n, 'off'); S.feederDo(fc.n, 'lock', 'Sam'); run(now, 1);
    st('C-1 locked out', now.air.read('C-1').lock && U.lockedOut(now.u, 'C-1') && !now.u.plc.I[1] && now.u.sim.out[0]); S.feederDo(fc.n, 'unlock'); S.feederDo(fc.n, 'on'); run(now, 1); st('C-1 back', !now.air.read('C-1').lock && !now.u.sim.out[0]);
    st('LP-1 stays on', S.feederDo(S.list.length, 'off') === null);
    const kw = S.liveLoad(now.M, now.line).kw; st('PM-1 reads ' + kw.toFixed(1) + ' kW', kw > 3 && kw < (id === 'water' ? 130 : id === 'bakery' ? 45 : 30));
    check(G, id + ' lockout', !steps.length, steps.length ? 'wrong: ' + steps.join(', ') : `a feeder off and locked is a lockout, the machine's disconnect stays its own; PM-1 reads ${kw.toFixed(1)} kW`);

    // 3.5 bar at one machine at a time: what goes wrong there, and only there
    const LOW = { packaging: { erector: /vacuum cups let go/, loader: /loader gate moved/, sealer: /Flaps were not folded/, labeler: /label fell off/, wrapper: /film tore/ },
      carparts: { coil: /die didn't go through/, press: /clutch can't hold/, weld: /weld is bad/, paint: /thin paint/ }, bakery: { mixer: /valves don't open/, bagger: /can't blow the bag open/ }, water: { filter: /spring has shut it/ } }[id];
    if (LOW) {
      const wrong = [];
      for (const st in LOW) {
        const h = boot(true), i = h.M.findIndex(m => m.st === st), bar = h.air.bar; h.air.bar = k => (k === i ? 3.5 : bar(k)); run(h, id === 'packaging' || id === 'bakery' ? 200 : 90, true);
        if (!h.ev.some(e => e[0] === h.M[i].id && LOW[st].test(e[1]))) wrong.push(st + ': ' + (h.ev.map(e => e[1])[0] || 'nothing said'));
      }
      check(G, id + ' low air', !wrong.length, wrong.length ? wrong.join('; ') : `3.5 bar at one machine: ${Object.keys(LOW).join(', ')} each do bad work and say why`);
    }
    delete P.faults.PARTS[u.id];
  }
  S.use('training'); check(G, 'elsewhere', !S.cur && S.hall() === hall0 && JSON.stringify(A.padsAt()) === pads0, 'your factory\'s hall is as it was, the Training center has no site');
  S.use(null);
};
