// Checks on TIC-101, UCP-1's drink temperature loop (step 6 Part 5b, plc-factory/js/util.js, piping.js, panel.js),
// without the 3D game:
//  - the loop in UCP-1's I/O list and the integrator's program: TV101 on the 5069-OF4 in slot 4 (Local:4:O.Ch00), the
//    PID on TT101 at 4.0 °C with E = PV - SP, only while the filler runs; the PLC's PID follows its control action
//  - the loop test on your real piping: the integrator's loop passes; the start-up engineer's (E = SP - PV, no Ki) and
//    each tuning mistake fail with what went wrong (the wrong way, no integral, the integral too fast, too much gain, no
//    PID, the wrong setpoint, the wrong PV); the timeline records it with UCP-1's tags
//  - the OF4 on your panel: the suggested wiring passes the I/O checkout with 12 mA at 50 %; swapped wires and the wrong
//    channel fail; the loop follows your wiring (on the wrong channel no current reaches the positioner)
//  - QA's work order WO-7811 on UCP-1, the program UCP-1 starts with (the start-up engineer's loop until you fixed it
//    once), and the one-time note for a UCP-1 panel wired before the OF4
//  - in the hall: the integrator's loop holds the drink near 4 °C with no alarms and fills the faceplate's trend; the
//    start-up engineer's loop lets the drink go warm (the HMI says so); a broken positioner wire shuts the valve
'use strict';

module.exports = function loopChecks(P, check) {
  const G = 'loop5b', F = P.FACTORY, U = P.UTIL, PI = P.PIPE, A = P.AIR, SU = P.SUMP, PN = P.PANEL, FL = P.faults;
  if (!U || !U.loopRun) { check(G, 'util.js has the loop', false, 'P.UTIL.loopRun is missing'); return; }
  const clone = o => JSON.parse(JSON.stringify(o)), T = 'utilities';
  const job = () => { const f = F.norm({ v: 1, name: 'T', product: 'bottles', size: '500', rate: 480 }); f.layout = F.suggest(f); return F.norm(f); };
  const inService = (f, M, sys) => { const c = M.ctxOf(f), s = sys || M.suggest(c); M.setDraft(f, s); M.saveTest(f, M.commission(s, c)); return M.install(f, c); };
  const ucp = (f, sys) => { const s = sys || PN.suggest(f, T), r = PN.commission(f, T, s); PN.setDraft(f, T, s); PN.saveTest(f, T, r); return { r, e: PN.install(f, T) }; };
  const fails = r => (r && r.lines ? r.lines.filter(l => !l.pass).map(l => l.text).join(' / ') : String(r));
  const f = job(); inService(f, PI); inService(f, A); inService(f, SU);
  const pl = U.plan(f), t = pl && pl.tic, good = U.program(pl);
  const pidOf = p => { const r = p.rungs.find(x => x.out && x.out.op === 'PID'); return r ? r.out : null; };
  const variant = (kp, ki, ca, more) => { const p = clone(good), o = pidOf(p); o.kp = kp; o.ki = ki; if (ca) o.ca = 1; else delete o.ca; if (more) more(o, p); return p; };
  P.configure(U.ioOf(pl), null); // the tags the timeline and the texts use, as UCP-1's terminal has them

  // ---------- The loop in the plan and the program ----------
  {
    const bad = [];
    if (!t || t.name !== 'TIC-101' || t.tv !== 'TV-101' || t.tt !== 'TT-101' || t.hx !== 'E-101' || t.cv !== 'O:1.0' || t.pv !== 'I:1.1') bad.push('tic ' + JSON.stringify(t));
    if (!pl.ao || pl.ao.length !== 1 || pl.ao[0].tag !== 'TV101' || pl.ao[0].addr !== 'O:1.0') bad.push('ao ' + JSON.stringify(pl.ao));
    const io = U.ioOf(pl);
    if (!io['O:1.0'] || io['O:1.0'].tag !== 'TV101' || P.logixAddr('O:1.0') !== 'Local:4:O.Ch00.Data') bad.push('O:1.0 ' + JSON.stringify(io['O:1.0']) + ' ' + P.logixAddr('O:1.0'));
    const o = pidOf(good), r = good.rungs.find(x => x.out === o);
    if (!o || o.src !== 'I:1.1' || +o.pre !== 4 || o.ca !== 1 || o.kp !== 40 || o.ki !== 2) bad.push('PID ' + JSON.stringify(o));
    if (!r || r.rows[0][0].op !== 'XIC' || r.rows[0][0].addr !== pl.filler || r.rows[0].slice(1).some(c => c && c.op !== 'WIRE' && c.op)) bad.push('PID rung condition ' + JSON.stringify(r && r.rows[0]));
    if (!PN.devsFor(f, T).some(d => d.aout && d.tag === 'TV101' && d.ch === 0)) bad.push('no TV101 positioner in the panel planner');
    // the PID in the PLC: TT101 at 6 °C (TT-101 is 0-50 °C), the filler running: E = PV - SP opens the valve, E = SP - PV shuts it
    const out = (prog, on) => { const plc = new P.PLC(); plc.load(prog); const I = new Array(16).fill(false); I[0] = on; plc.setInputs(I); const ma = new Array(8).fill(12); ma[1] = 4 + 16 * 6 / 50; plc.setAnalog(ma); plc.scan(10); plc.scan(10); return plc.AO[0]; };
    const a1 = out(good, true), a0 = out(variant(40, 2, 0), true), aOff = out(good, false);
    if (!(a1 > 79 && a1 < 82) || a0 !== 0 || aOff !== 0) bad.push(`PID out at 6 °C: E = PV - SP ${a1}, E = SP - PV ${a0}, filler stopped ${aOff}`);
    check(G, 'the loop in the plan', !bad.length, bad.length ? bad.join('; ') : `TV101 on Local:4:O.Ch00 (OF4 slot 4); the integrator's PID on TT101 at 4.0 °C, E = PV - SP, Kp 40 Ki 2, while FILLER_RUN; at 6 °C it writes ${a1.toFixed(1)} % (E = SP - PV: 0)`);
  }

  // ---------- The loop test ----------
  {
    const bad = [], seen = [];
    const want = (name, prog, pass, re) => {
      const r = U.loopRun(f, prog);
      if (!r || r.pass !== pass || (re && !re.test(fails(r)))) bad.push(`${name}: ${r ? (r.pass ? 'passed' : fails(r)) : 'no result'}`);
      else seen.push(name);
      return r;
    };
    const ok = want('the integrator\'s', good, true);
    if (ok && (ok.swings || Math.abs(ok.settled[0] - 4) > 0.2 || Math.abs(ok.settled[1] - 4) > 0.2)) bad.push(`the integrator's loop: settled ${ok.settled}, ${ok.swings} swings`);
    want('the start-up engineer\'s', U.ticStarter(pl, good), false, /TV-101 stayed shut with the drink warmer than the setpoint: the loop pushes the wrong way\. A cooling valve has to open more when the drink is warm: E = PV - SP/);
    want('action fixed, no Ki', variant(40, 0, 1), false, /It settled off the setpoint: with no integral \(Ki 0\) a loop always keeps an offset/);
    want('Kp 10 Ki 5', variant(10, 5, 1), false, /The integral is too fast for the exchanger \(Kp \/ Ki = 2\.0 s\): lower Ki/);
    want('Kp 500 Ki 50', variant(500, 50, 1), false, /TV-101 swung end to end \d+ times: a valve that hunts like that wears out its packing and positioner\. Too much gain: lower Kp/);
    want('Kp 5 Ki 0.1', variant(5, 0.1, 1), false, /too little gain\. Raise Kp, then Ki/);
    want('no PID', (() => { const p = clone(good); p.rungs = p.rungs.filter(x => !(x.out && x.out.op === 'PID')); return p; })(), false, /No PID writes TV101 \(O:1\.0\), so TV-101 stays shut/);
    want('SP 6', variant(40, 2, 1, o => { o.pre = 6; }), false, /The PID's setpoint is 6 °C: QA's spec is 4\.0 °C/);
    want('PV on PT101', variant(40, 2, 1, o => { o.src = 'I:1.2'; }), false, /The PID's PV is PT101, not TT-101's tag/);
    // the timeline: five minutes, UCP-1's tags, the failure marked
    const tr = U.loopRun(f, U.ticStarter(pl, good), { trace: true }), run = tr && tr.trace && tr.trace.runs && tr.trace.runs[0];
    const names = run ? run.sigs.map(s => s.name) : [];
    if (!run || run.n < 29990 || !names.includes('TT101') || !names.includes('TV101') || !names.includes('FILLER_RUN') || !run.fail || run.fail.how !== 'broke' || Math.abs(run.fail.i - 6000) > 50) bad.push(`trace: ${run ? run.n + ' scans, ' + names.slice(0, 12).join(' ') + ', fail ' + JSON.stringify(run.fail) : 'none'}`);
    check(G, 'the loop test', !bad.length, bad.length ? bad.join('; ') : `the integrator's loop passes (settled ${ok.settled.map(x => x.toFixed(2)).join('-')} °C); ${seen.length - 1} mistakes fail with what went wrong; the timeline has ${run.n} scans of UCP-1's tags, marked where it went wrong (${(run.fail.i / 100).toFixed(0)} s: the filler's restart)`);
  }

  // ---------- The OF4 on your panel ----------
  {
    const bad = [], s0 = PN.suggest(f, T);
    if (s0.w['TV101:+'] !== 'AO0' || s0.w['TV101:-'] !== 'AR0') bad.push('suggested ' + s0.w['TV101:+'] + '/' + s0.w['TV101:-']);
    const terms = PN.terminals(PN.devsFor(f, T)).map(x => x.id).filter(id => /^A[OR]/.test(id)).join(' ');
    if (terms !== 'AO0 AR0 AO1 AR1 AO2 AR2 AO3 AR3') bad.push('terminals ' + terms);
    const rowOf = r => (r.checkout ? r.checkout.rows.find(x => x.tag === 'TV101') : null) || {};
    const r0 = PN.commission(f, T, s0);
    if (!r0.pass || !/^Ch00 forced to 50 %: 12\.00 mA through TV-101's positioner/.test(rowOf(r0).text)) bad.push('suggested: ' + r0.pass + ' ' + rowOf(r0).text);
    if (!PN.bom(f, T, s0).lines.some(l => /5069-OF4/.test(l[0]))) bad.push('no OF4 in the parts list');
    const sw = clone(s0); sw.w['TV101:+'] = 'AR0'; sw.w['TV101:-'] = 'AO0';
    const r1 = PN.commission(f, T, sw), w1 = (rowOf(r1).why || []).join(' ');
    if (r1.pass || !/wrong way round/.test(w1)) bad.push('swapped: ' + r1.pass + ' ' + w1);
    const c1 = clone(s0); c1.w['TV101:+'] = 'AO1'; c1.w['TV101:-'] = 'AR1';
    const r2 = PN.commission(f, T, c1);
    if (r2.pass || !/TV-101's positioner is on Ch01/.test(rowOf(r2).text)) bad.push('channel 1: ' + r2.pass + ' ' + rowOf(r2).text);
    const bm = U.benchMachine(pl, c1), d = PN.devicesOf(bm).find(x => x.aout);
    if (PN.aoOn(bm, d) !== 1 || PN.ao(bm, [50, 0, 0, 0])[0] !== 0 || PN.ao(U.benchMachine(pl, s0), [50, 0, 0, 0])[0] !== 50) bad.push('routing');
    const l1 = U.loopRun(f, good, { panel: c1 }), l0 = U.loopRun(f, good, { panel: s0 });
    if (l1.pass || !/TIC-101 writes 100% but TV-101 stays shut: no current reaches its positioner/.test(fails(l1)) || !l0.pass) bad.push(`the loop on your wiring: channel 1 ${fails(l1)}; suggested ${l0.pass}`);
    check(G, 'the OF4 on your panel', !bad.length, bad.length ? bad.join('; ') : 'TV101 + on AO0 and - on AR0 passes (12.00 mA at 50 %); swapped wires and channel 1 fail the checkout; the loop follows your wiring');
  }

  // ---------- QA's work order, and what UCP-1 starts with ----------
  const fu = F.norm(clone(f)), d0 = ucp(fu);
  let M = null, u = null;
  {
    const bad = [];
    if (d0.e) bad.push('UCP-1 install: ' + d0.e);
    else {
      M = F.machines(fu); u = M.find(m => m.id === U.ID);
      const w = u && u.wos.find(x => x.id === U.TIC_WO);
      // (Part 5c) "Your own program" (WO-9101) comes first
      if (!u || u.wos.map(x => x.num).join() !== 'WO-9101,WO-7801,WO-7811' || !w || w.test.kind !== 'loop') bad.push('work orders ' + (u ? u.wos.map(x => x.num).join() : 'no UCP-1'));
      else {
        const o = pidOf(w.starter);
        if (!o || o.ca || o.kp !== 40 || o.ki !== 0 || JSON.stringify(w.answer) !== JSON.stringify(good)) bad.push('starter ' + JSON.stringify(o));
        const txt = [w.title, w.brief].concat(w.req, w.learn, w.hints).join(' ');
        for (const k of ['TIC-101', 'TV-101', 'TT-101', '5069-OF4', 'E = PV - SP', 'Kp / 20', 'live trend']) if (!txt.includes(k)) bad.push('the texts lack ' + k);
        if (JSON.stringify(U.startProg(u, {})) !== JSON.stringify(w.starter) || JSON.stringify(U.startProg(u, { done: { [U.TIC_WO]: true } })) !== JSON.stringify(good)) bad.push('startProg');
        const s1 = {}, s2 = { ukey: 'old', done: { [U.TIC_WO]: true } };
        if (U.sync(u, s1) || JSON.stringify(s1.plcProg) !== JSON.stringify(w.starter) || !U.sync(u, s2) || JSON.stringify(s2.plcProg) !== JSON.stringify(good)) bad.push('sync');
      }
      // a UCP-1 panel wired before the OF4 (its I/O key without TV101): out of service, said once at boot
      const fo = clone(fu); fo.panels[T].at = String(fo.panels[T].at).replace(/,?TV101:[^,]*/, '');
      if (!U.ofNew(fo) || U.ofNew(fu) || PN.inService(fo, T) || !PN.inService(fu, T)) bad.push(`ofNew: old ${U.ofNew(fo)}, now ${U.ofNew(fu)}`);
    }
    check(G, 'QA\'s work order', !bad.length, bad.length ? bad.join('; ') : 'WO-7811 on UCP-1 (the loop test, the start-up engineer\'s loop as its starter, the integrator\'s as its answer); UCP-1 starts with that loop until you fixed it once; a panel wired before the OF4 is out of service and said once');
  }

  // ---------- In the hall ----------
  if (u) {
    const bad = [], ev = [];
    const line = (prog) => { const L = F.machines(F.norm(clone(fu))); for (const m of L) { m.plc = new P.PLC(); m.plc.load(m.id === U.ID && prog ? prog : m.good); m.loto = { power: true }; } return L; };
    const run = (L, secs) => { for (let i = 0; i < secs * 100; i++) { for (const x of L) { x.plc.setInputs(FL.elecIn(x, x.sim.inputs(), 0.01)); if (x.sim.analog) x.plc.setAnalog(FL.elecAI(x, P.lx.ai(x.sim))); x.plc.scan(10); x.sim.applyOutputs(FL.elecOut(x, x.plc.out(), 0.01)); if (x.sim.setAO) x.sim.setAO(x.panel && PN.ao ? PN.ao(x, x.plc.AO) : x.plc.AO); x.sim.step(0.01); } for (const x of L) for (const e of x.sim.events.splice(0)) ev.push(x.short + ': ' + e); } };
    const start = L => { for (const m of L) m.sim.startHeld = true; run(L, 0.3); for (const m of L) m.sim.startHeld = false; };
    // the integrator's loop
    P.seed(7); const L1 = line(null), u1 = L1.find(m => m.id === U.ID); start(L1); run(L1, 150);
    const pv1 = u1.plc.word('I:1.1'), h = u1.sim.ticHist || [], al1 = ev.filter(e => /^UCP-1/.test(e));
    if (!(pv1 > 3.5 && pv1 < 4.6) || h.length < 140 || !(u1.sim.tvPos > 0.15 && u1.sim.tvPos < 0.7) || al1.length) bad.push(`integrator's: TT101 ${pv1.toFixed(2)} °C, valve ${u1.sim.tvPos}, ${h.length} trend samples, alarms ${al1.join(' / ')}`);
    // the start-up engineer's loop: the valve stays shut, the drink goes warm, the HMI says so
    ev.length = 0; P.seed(7); const L2 = line(U.ticStarter(pl, good)), u2 = L2.find(m => m.id === U.ID); start(L2); run(L2, 90);
    const warm = u2.sim.active.find(a => a.id === 'TT101:warm');
    if (!warm || !/Drink warm: TT-101 reads 1\d\.\d °C .*check the heat exchanger's ice water and TIC-101 on this HMI/.test(warm.text) || u2.sim.tvPos > 0.01 || u2.line.product.drinkT() < 10) bad.push(`start-up engineer's: valve ${u2.sim.tvPos}, drink ${u2.line.product.drinkT().toFixed(1)} °C, alarm ${warm && warm.text}`);
    // TV-101's wire off with the integrator's loop: the spring shuts the valve
    ev.length = 0; P.seed(7); const L3 = line(null), u3 = L3.find(m => m.id === U.ID); start(L3); run(L3, 30); u3.sim.flt.tvWire = true; run(L3, 8);
    if (u3.sim.tvPos > 0.001 || !(u3.plc.AO[0] > 0)) bad.push(`wire off: valve ${u3.sim.tvPos}, output ${u3.plc.AO[0]}`);
    if (U.hmiRows(u1).map(g => g[0]).join() !== 'Product system,Transmitters,Air and sump') bad.push('HMI rows ' + U.hmiRows(u1).map(g => g[0]).join());
    check(G, 'TIC-101 in the hall', !bad.length, bad.length ? bad.join('; ') : `the integrator's loop holds TT101 at ${pv1.toFixed(2)} °C (valve ${Math.round(u1.sim.tvPos * 100)} % open, no alarms, ${h.length} s on the faceplate's trend); the start-up engineer's loop lets the drink go to ${u2.line.product.drinkT().toFixed(0)} °C with "Drink warm" on the HMI; a broken positioner wire shuts the valve`);
  }
};
