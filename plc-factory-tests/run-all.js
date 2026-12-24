#!/usr/bin/env node
// Runs every check on PLC Factory and prints one line per check, then a summary.
//
//   node run-all.js                 everything except the browser (about 10 minutes)
//   node run-all.js --quick         work orders and build bay jobs only (seconds)
//   node run-all.js --browser       everything, plus the game in a headless browser
//   node run-all.js --only=faults   one or more groups: wo, build, logix, factory, piping, air, sump, panel, heads, power480, safety4d, network4e, utilities4f, site, site4, programs5a, loop5b, programs5c, drives5d, links6a, links6b, accept6c, mono6d, accum6e, checkw6f, shift7a, utils7b, sys7c, skills7d, trace, wiring, power, safety, faults, lines, browser (comma-separated)
//   node run-all.js --plant=bakery  plant checks for one plant only (training, packaging, bottling, bakery, water, carparts, factory)
//   node run-all.js --all-circuits  run every training circuit and 480 V breakdown, and 4 + 3 per plant machine, end to end (slow)
//   node run-all.js --fault=k7-I:0/3-plc,c2-fuse   only these breakdowns (authored or circuit), with --only=faults
//
// Exit code 0 = everything passed. Anything else = at least one check failed (or the browser test could not run).
'use strict';
const path = require('path');
const P = require('./load.js');
const F = P.faults;

const args = process.argv.slice(2);
const opt = k => { const a = args.find(x => x.startsWith('--' + k + '=')); return a ? a.slice(k.length + 3) : null; };
const ONLY = opt('only') ? opt('only').split(',') : null;
const PLANT = opt('plant');
const want = g => (ONLY ? ONLY.includes(g) : !(args.includes('--quick') && (g === 'faults' || g === 'lines' || g === 'wiring' || g === 'power' || g === 'safety' || g === 'trace')) && (g !== 'browser' || args.includes('--browser')));
const wantPlant = p => !PLANT || PLANT === p;
const ALLC = args.includes('--all-circuits');
const FAULT_IDS = opt('fault') ? opt('fault').split(',') : null;

const results = [];
function check(group, name, pass, note) {
  results.push({ group, name, pass: !!pass, note: note || '' });
  console.log(`${pass ? 'ok  ' : 'FAIL'}  ${group.padEnd(15)} ${String(name).padEnd(30)} ${note || ''}`);
}
const pct = x => Math.round((x || 0) * 100) + '%';
const firstFail = r => (r.lines.find(l => !l.pass) || {}).text || '';
const time = (label, fn) => { const t0 = Date.now(); fn(); console.log(`      (${label}: ${((Date.now() - t0) / 1000).toFixed(0)} s)\n`); };

// ---------- I/O signature: what a tech would see change on a machine's PLC (bits on/off, how often they switch, analog averages) ----------
function sigNew() { return { n: 0, on: {}, rise: {}, prev: {}, sum: {} }; }
function sigAdd(s, plc) {
  s.n++;
  for (const [k, arr] of [['I:0/', plc.I], ['O:0/', plc.O]]) for (let i = 0; i < 16; i++) {
    const key = k + i, v = !!arr[i];
    s.on[key] = (s.on[key] || 0) + (v ? 1 : 0);
    if (v && !s.prev[key]) s.rise[key] = (s.rise[key] || 0) + 1;
    s.prev[key] = v;
  }
  for (let i = 0; i < 8; i++) { s.sum['I:1.' + i] = (s.sum['I:1.' + i] || 0) + (plc.AI[i] || 0); s.sum['O:1.' + i] = (s.sum['O:1.' + i] || 0) + ((plc.AO && plc.AO[i]) || 0); }
}
// what is different on the broken machine's I/O compared with a normal run ('' = nothing a tech could see)
function sigDiff(normal, broken) {
  const out = [];
  for (const key in normal.on) {
    const fa = normal.on[key] / normal.n, fb = (broken.on[key] || 0) / broken.n;
    if (Math.abs(fa - fb) > 0.1) out.push(`${key} on ${pct(fb)} of the time, normally ${pct(fa)}`);
    const ra = normal.rise[key] || 0, rb = broken.rise[key] || 0;
    if (Math.abs(ra - rb) >= Math.max(5, 0.3 * Math.max(ra, rb))) out.push(`${key} switched on ${rb} times, normally ${ra}`);
  }
  for (const key in normal.sum) {
    const ma = normal.sum[key] / normal.n, mb = (broken.sum[key] || 0) / broken.n;
    if (Math.abs(ma - mb) > Math.max(0.5, 0.05 * Math.abs(ma))) out.push(`${key} averaged ${mb.toFixed(1)}, normally ${ma.toFixed(1)}`);
  }
  return out.slice(0, 2).join('; ');
}

// After a repair: a tripped overload is left to cool, then reset (the player presses its RESET in the panel)
function resetOverloads(m) {
  const PW = P.power; if (!PW) return;
  for (const b of PW.net(m).B) if (PW.tripped(m, b)) { PW.brs(m, b.n).heat = 0; PW.resetOL(m, b.n); }
}
// A welded contactor: the load keeps running with its output off. The operator sees it when STOP does nothing.
function runsWhenOff(m, f) {
  if (!f.power || f.cause !== 'weld') return '';
  const b = P.power.net(m).B.find(x => 'pw:' + x.n === f.print); if (!b || b.outK == null) return '';
  const o = m.plc.out().slice(); o[b.outK] = false;
  return P.power.outputs(m, o, 0)[b.outK] ? `${b.load} keeps running with ${b.out} off` : '';
}
// A heater that lost a phase or an element: on, it gives only part of its heat. The operator sees it take longer to warm up.
function heatsLess(m, f) {
  if (!f.power) return '';
  const b = P.power.net(m).B.find(x => 'pw:' + x.n === f.print); if (!b || b.kind !== 'heater' || b.outK == null) return '';
  const o = m.plc.out().slice(), keep = m.sim.heatFrac; o[b.outK] = true;
  P.power.outputs(m, o, 0); const fr = m.sim.heatFrac; m.sim.heatFrac = keep;
  return fr < 0.99 ? `${b.load} gives only ${Math.round(fr * 100)}% of its heat` : '';
}
// A motor standing still (tripped, or humming on two phases) while the PLC still has its output on: the operator sees
// the paddles stop even where the process only drifts slowly (the settling tank's flocculator)
function stoppedWhenOn(m, f) {
  if (!f.power) return '';
  const b = P.power.net(m).B.find(x => 'pw:' + x.n === f.print); if (!b || b.kind !== 'motor' || b.outK == null) return '';
  return m.plc.out()[b.outK] && !P.power.brs(m, b.n).run ? `${b.load} stands still with ${b.out} on` : '';
}
// The list of loads that run only now and then (power.js) must match a normal run: an overload dial set too low or a
// dragging bearing is only made on a load that runs at least 80% of the time, or it would never trip.
function dutyCheck(label, duty, samples) {
  const bad = [];
  for (const [key, on] of Object.entries(duty)) {
    const [id, load] = key.split(':'), d = on / samples, steady = P.power.steady({ id }, { load });
    if (steady !== (d >= 0.8)) bad.push(`${key} runs ${Math.round(d * 100)}% of the time but is ${steady ? 'not ' : ''}in the now-and-then list`);
  }
  check('power', 'duty ' + label, !bad.length, bad.length ? bad.slice(0, 4).join('; ') : `${Object.keys(duty).length} motors with an overload match the list in power.js`);
}
// 480 V breakdowns for the end-to-end runs: one per machine (all of them with --all-circuits on the training cells,
// three per plant machine), cycling through the causes so every kind gets run somewhere
function powerPick(m, i, all) {
  const list = P.power.faults(m), byCause = [...new Set(list.map(f => f.cause))];
  if (all) return list;
  return [0].map(o => { const c = byCause[(i + o) % byCause.length]; const mine = list.filter(f => f.cause === c); return mine[(i * 5 + o) % mine.length]; }).filter(Boolean);
}

// ---------- Work orders: the answer must pass, the starting program must fail ----------
function testWO(w, prog, m) {
  const r = w.test.kind === 'run' ? P.runSimTest(prog, w.test, w.test.Sim || m.Sim) : P.runTest(prog, w.test, m.init);
  seeLines(w.num, r, m.io); return r;
}
// Every result line a work order test shows must read in tags once converted (the game shows them through lx.text)
const lineLeft = []; let lineN = 0;
function seeLines(label, r, io) {
  for (const l of (r && r.lines) || []) { lineN++; const t = P.lx.text(l.text, io), left = P.lx.leftovers(t); if (left.length) lineLeft.push(`${label}: ${left.join(' ')} in "${t.slice(0, 60)}"`); }
}
function trainingWOs() {
  for (const m of P.TRAINING_CELLS) {
    P.configure(m.io);
    m.wos.forEach((w, i) => {
      const r = testWO(w, w.answer, m);
      check('training WO', `${w.num} ${m.id}`, r.pass, r.pass ? w.title : 'answer fails: ' + firstFail(r));
      // The starting point is the starter program, or (for later work orders on a cell) the previous answer.
      const start = w.starter || (i > 0 ? m.wos[i - 1].answer : null);
      if (start) { const r0 = testWO(w, start, m); check('training WO', `${w.num} start`, !r0.pass, r0.pass ? 'the starting program already passes' : 'fails as it should: ' + firstFail(r0)); }
    });
  }
}
// Settings on the setup sheets that are acceptable besides the textbook value (shorter or longer, still safe)
const OK_ALT = { 'glx.disc=100': 1, 'glx.fbTime=1000': 1, 'fsg.purge=30': 1, 'fsg.tfi=4': 1, 'fsg.ffrt=0.8': 1 };
function plantWOs() {
  for (const [name, MOD] of Object.entries(P.PLANT_MODS)) {
    if (!wantPlant(name)) continue;
    for (const t of MOD.TYPES) {
      P.configure(MOD.ioFor(t));
      for (const w of MOD.WO[t]) {
        // Setup jobs (safety devices): the right settings pass every validation test, the sheet as found does not
        if (w.setup) {
          const S = P.safety, g = S.validate(w.setup, S.GOOD[w.setup]), a = S.validate(w.setup, S.AS_FOUND[w.setup]);
          check('plant WO', `${w.num} ${name}/${t}`, g.pass, g.pass ? w.title + ` (${g.lines.length} validation tests)` : 'good settings fail: ' + firstFail(g));
          check('plant WO', `${w.num} as found`, !a.pass, a.pass ? 'the sheet as found already passes' : 'fails as it should: ' + firstFail(a));
          for (const [key, , opts] of S.SHEETS[w.setup]) for (const [v] of opts) {
            const c = Object.assign({}, S.GOOD[w.setup], { [key]: v }), r = S.validate(w.setup, c);
            if (r.pass && !OK_ALT[w.setup + '.' + key + '=' + v] && v !== S.GOOD[w.setup][key]) check('plant WO', `${w.num} ${key}=${v}`, false, 'this wrong setting passes the validation');
            if (!r.pass && OK_ALT[w.setup + '.' + key + '=' + v]) check('plant WO', `${w.num} ${key}=${v}`, false, 'this acceptable setting fails: ' + firstFail(r));
          }
          continue;
        }
        const r = P.runSimTest(w.answer, w.test, w.test.Sim); seeLines(w.num, r, MOD.ioFor(t));
        check('plant WO', `${w.num} ${name}/${t}`, r.pass, r.pass ? w.title : 'answer fails: ' + firstFail(r));
        if (w.starter) { const r0 = P.runSimTest(w.starter, w.test, w.test.Sim); seeLines(w.num, r0, MOD.ioFor(t)); check('plant WO', `${w.num} start`, !r0.pass, r0.pass ? 'the starter already passes' : 'fails as it should: ' + firstFail(r0)); }
      }
    }
  }
}

// ---------- Build bay jobs (Training center cell 7) ----------
function buildJobs() {
  const B = P.buildCore;
  const lay = spec => {
    const L = B.emptyLayout();
    for (const [t, s] of spec) { const e = B.addPart(L, t, s); if (e) throw new Error('layout: ' + e); }
    let i = 0, o = 0;
    for (const pt of B.points(L)) B.wire(L, pt.key, pt.io === 'I' ? 'I:0/' + (i++) : 'O:0/' + (o++));
    return L;
  };
  const cases = { b1: [['pbs'], ['stack'], ['gate', 7], ['pe', 7]], b2: [['pbs'], ['pusher', 8], ['pe', 8]], b3: [['pbs'], ['stack'], ['dropper', 6], ['pe', 7]] };
  for (const j of P.BUILD_JOBS) {
    if (!cases[j.id]) { check('build job', j.num, false, 'no test layout for this job: add one to cases in run-all.js'); continue; }
    const L = lay(cases[j.id]); P.configure(B.ioFrom(L));
    const prog = j.answerFor(L);
    if (typeof prog === 'string') { check('build job', j.num, false, prog); continue; }
    const r = B.runJob(prog, j, L), r0 = B.runJob({ version: 1, rungs: [] }, j, L);
    check('build job', `${j.num} answer`, r.pass, r.pass ? j.title : firstFail(r));
    check('build job', `${j.num} empty`, !r0.pass, r0.pass ? 'an empty program passes' : 'fails as it should');
  }
}

// ---------- Training center breakdowns: a symptom while broken, runs again after the fix ----------
// Each cell runs 70 s, breaks for 90 s, then gets the fix and up to 150 s to run again (the operator presses STOP,
// RESET and START). A symptom is lost output or bad product, or something a tech would see change on the cell's I/O.
function trainingFaults() {
  const mk = id => { const plc = new P.PLC(); const prog = F.goodProgram(id, P); plc.load(prog); plc.mode = 'RUN'; const c = P.TRAINING_CELLS.find(x => x.id === id); return { id, short: id, io: c.io, sim: new c.Sim(), plc, prog }; };
  const run = (m, sec, ops, sig, each) => {
    for (let i = 0; i < sec * 100; i++) {
      const t = i / 100; if (ops) ops(m, t);
      m.plc.setInputs(F.elecIn(m, m.sim.inputs(), 0.01)); if (m.sim.analog) m.plc.setAnalog(P.lx.ai(m.sim));
      m.plc.scan(10); m.sim.applyOutputs(F.elecOut(m, m.plc.out())); if (m.sim.setAO) m.sim.setAO(m.plc.AO); m.sim.step(0.01);
      if (sig) sigAdd(sig, m.plc);
      if (each && i % 100 === 99 && each(m, t)) return true;
    }
    return false;
  };
  // the operator: press START (and RESET where there is one); the batch mixer is started again whenever it is idle
  const startAt = ts => (m, t) => { m.sim.startHeld = ts.some(x => t >= x && t < x + 0.3); if (m.id === 'c3') m.sim.resetHeld = ts.some(x => t >= x - 0.6 && t < x - 0.3); };
  const mixOp = (m, t) => { const idle = !m.plc.out().slice(0, 4).some(Boolean); m.sim.startHeld = idle && (t % 3) < 0.3; };
  const afterFix = (m, t) => {
    m.sim.stopHeld = t >= 0.5 && t < 0.8;
    m.sim.resetHeld = t >= 0.9 && t < 1.3; // the blue RESET: the safety relay needs a press of 0.25 to 3 s (and c3, c5, c6 read it too)
    if (m.id === 'c4') { if (t < 0.3 && m.sim.level >= 950) m.sim.bypass = true; if (t > 1.2) mixOp(m, t); } else m.sim.startHeld = t >= 1.1 && t < 1.4; // an overfilled mixer is drained by hand first
  };
  // what the player does for faults that are fixed by a setting or the program, not a part
  const playerFix = {
    'c2-air': m => { m.sim.air = true; },
    'c5-accel': m => { m.sim.vfd.p.acc = 2; },
    'c6-dwell': m => { m.plc.program.rungs.find(x => x.out.addr === 'T4:0').out.pre = 1500; },
    'c3-short': m => { F.elec(m).f2 = false; },
    'c2-fuse': m => { F.elec(m).f2 = false; },
    'c4-prog': m => { m.plc.program.rungs.find(x => x.out.op === 'TON' && x.out.pre === 1000).out.pre = 10000; }
  };
  const normal = {};
  // circuit breakdowns from the wiring model: one cause on every circuit a shift can break, cycling through the causes
  const circ = [];
  P.TRAINING_CELLS.forEach((c, ci) => {
    const list = P.wiring.circuitFaults({ id: c.id, short: c.id, io: c.io }), loops = [...new Set(list.map(f => f.print))];
    loops.forEach((a, li) => { const mine = list.filter(f => f.print === a && f.cause !== 'conn'); if (ALLC) circ.push(...mine); else circ.push(mine[(li * 3 + ci) % mine.length]); });
  });
  const pw = P.TRAINING_CELLS.flatMap((c, i) => powerPick({ id: c.id, short: c.id, io: c.io }, i, ALLC));
  const tList = FAULT_IDS ? F.FAULTS.concat(P.TRAINING_CELLS.flatMap(c => P.wiring.circuitFaults({ id: c.id, short: c.id, io: c.io }).concat(P.power.faults({ id: c.id, short: c.id, io: c.io })))).filter(f => FAULT_IDS.includes(f.id)) : F.FAULTS.concat(circ, pw);
  for (const f of tList) {
    if (!P.TRAINING_CELLS.some(c => c.id === f.cell)) continue;
    const op = f.cell === 'c4' ? mixOp : startAt([1]);
    if (!normal[f.cell]) {
      P.seed(7); const n = mk(f.cell); run(n, 70, op); const c0 = F.counters(n); normal[f.cell] = sigNew();
      const du = {}, B = P.power.net(n).B.filter(b => b.kind === 'motor' && b.ol); B.forEach(b => { du[n.id + ':' + b.load] = 0; });
      run(n, 90, f.cell === 'c4' ? mixOp : null, normal[f.cell], x => { B.forEach(b => { if (P.power.brs(x, b.n).run) du[x.id + ':' + b.load]++; }); return false; });
      normal[f.cell].count = [c0, F.counters(n)];
      if (B.length) dutyCheck(f.cell, du, 90);
    }
    P.seed(7);
    const m = mk(f.cell);
    run(m, 70, op);
    const base0 = F.counters(m);
    f.inject(m);
    // a 480 V fault can take a minute to show: a motor that loses a phase while running keeps turning until its overload trips
    if (f.power) run(m, 60, f.cell === 'c4' ? mixOp : null);
    const base1 = f.power ? F.counters(m) : base0, sig = sigNew();
    run(m, 90, f.cell === 'c4' ? mixOp : null, sig);
    const lost = !F.runningOK(m, base1), io = sigDiff(normal[f.cell], sig) || runsWhenOff(m, f) || heatsLess(m, f) || stoppedWhenOn(m, f);
    f.repair(m); if (playerFix[f.id]) playerFix[f.id](m);
    if (f.circuit) { const e = F.elec(m); e.f2 = false; e.f3 = false; } // a shorted wire or coil also blew its fuse: the tech replaces it
    if (m.sim.ol && m.sim.ol.tripped) { run(m, 20, null); m.sim.ol.heat = 0; m.sim.resetOverload(); }
    resetOverloads(m);
    // after the fix: anything already damaged may still come out bad, so count from the last bad one
    let base = F.counters(m), when = null;
    run(m, 150, afterFix, null, (x, t) => { const c = F.counters(x); if (c.bad > base.bad) base = c; if (F.runningOK(x, base)) { when = Math.round(t); return true; } return false; });
    const fixedFn = f.fixed ? f.fixed(m) : true;
    check(f.power ? 'power fault' : f.circuit ? 'circuit fault' : 'training fault', f.id, (lost || io) && when !== null && fixedFn !== false,
      `symptom ${lost ? 'lost output' : io ? 'on the I/O (' + io + ')' : 'NONE'}, runs after the fix ${when !== null ? 'yes, ' + when + ' s' : 'NO'}`);
  }
}

// ---------- Plant runs: a whole line with the good programs, with or without a breakdown ----------
// Breakdown runs: start at 0.5 s, break at 120 s, fix at 300 s (plus clear jams, press RESET and START), stop at 600 s.
const INJ_S = 120, REP_S = 300;
function plantRun(MOD, f) {
  P.seed(11);
  const M = MOD.machines();
  for (const m of M) { m.plc = new P.PLC(); m.plc.load(m.good); m.loto = { power: true }; }
  const m = f ? M.find(x => x.id === f.cell) : M[M.length - 1];
  const INJ = INJ_S, REP = REP_S, END = 600, starts = [0.5], out = { id: f ? f.id : 'normal' };
  let base = null;
  out.sig = {}; out.duty = {}; for (const x of M) out.sig[x.id] = sigNew();
  for (let i = 0; i < END * 100; i++) {
    const t = i / 100;
    for (const x of M) { x.sim.startHeld = starts.some(s => t > s && t < s + 0.3); x.sim.resetHeld = starts.some(s => t > s - 0.6 && t < s - 0.2); x.sim.estop = x.esT !== undefined && t >= x.esT && t < x.esT + 0.2; }
    if (i === REP * 100 + 2) m.loto.power = true;
    // after the repair: a safety controller that lost its 24 V wants its E-stop tested before the RESET (GuardLogix cold start)
    if (i === REP * 100 + 5) for (const x of M) if (P.safety.has(x) && !P.safety.status(x).ok) x.esT = t;
    // a 480 V fault can take a minute to show (a motor that loses a phase while running keeps turning until its overload trips), so it goes in 60 s early
    if (f && i === (f.power ? INJ - 60 : INJ) * 100) f.inject(m);
    if (i === INJ * 100) out.before = MOD.counters(m);
    if (!f && i >= INJ * 100 && i < REP * 100 && i % 100 === 0) for (const x of M) for (const b of P.power.net(x).B) if (b.kind === 'motor' && b.ol) { const k = x.id + ':' + b.load; out.duty[k] = (out.duty[k] || 0) + (P.power.brs(x, b.n).run ? 1 : 0); }
    if (i === REP * 100) {
      out.during = MOD.counters(m); if (f) out.stuck = runsWhenOff(m, f) || heatsLess(m, f) || stoppedWhenOn(m, f);
      // the crew repairs it locked out (unless the job needs no lockout), so the machine loses its power for a moment:
      // a GuardLogix comes back cold and a latched DCS fault is gone, as on the real job
      if (f) { f.repair(m); if (F.elec(m).f3) F.elec(m).f3 = false; if (f.circuit) F.elec(m).f2 = false; resetOverloads(m); if (!f.noLockout) m.loto.power = false; }
      for (const x of M) x.sim.clearJam();
      // like a crew would: a stack the PLC has under-counted (missed PLACED signals) comes off by hand
      for (const x of M) if (x.sim.pallet && x.sim.pallet.state === 'in' && x.sim.pallet.cases >= 8 && x.plc.C[0].acc < 8) MOD.PARTS[x.id].pallet.ops[0][2](x);
      starts.push(REP + 1); base = MOD.counters(m);
    }
    for (const x of M) {
      x.plc.setInputs(F.elecIn(x, x.sim.inputs(), 0.01)); x.plc.setAnalog(P.lx.ai(x.sim)); x.plc.scan(10);
      x.sim.applyOutputs(F.elecOut(x, x.plc.out())); x.sim.setAO(x.plc.AO); x.sim.step(0.01);
    }
    for (const x of M) x.sim.events.length = 0;
    if (i >= (INJ + 10) * 100 && i < REP * 100) for (const x of M) sigAdd(out.sig[x.id], x.plc);
    if (base && MOD.counters(m).bad > base.bad) base = MOD.counters(m);
    if (base && out.ok === undefined && MOD.runningOK(m, base)) out.ok = Math.round(t - REP);
  }
  out.end = MOD.counters(m);
  out.oee = M[0].line.oee().oee;
  out.incidents = M.reduce((a, x) => a + (x.sim.incidents || 0), 0);
  return out;
}
function plants() {
  for (const [name, MOD] of Object.entries(P.PLANT_MODS)) {
    if (!wantPlant(name)) continue;
    if (FAULT_IDS && !MOD.FAULTS.concat(MOD.machines().flatMap(m => P.wiring.circuitFaults(m).concat(P.power.faults(m)))).some(f => FAULT_IDS.includes(f.id))) continue;
    const t0 = Date.now();
    const normal = plantRun(MOD, null);
    if (want('faults') || want('power')) dutyCheck(name, normal.duty, REP_S - INJ_S);
    if (want('lines')) check('line run', name, normal.oee >= 0.35 && normal.end.bad === 0 && normal.incidents === 0,
      `OEE ${pct(normal.oee)}, good ${normal.end.a}, bad ${normal.end.bad}, safety incidents ${normal.incidents}`);
    if (want('faults')) {
      const nd = normal.during.a - normal.before.a;
      const circ = MOD.machines().flatMap((m, i) => { const list = P.wiring.circuitFaults(m).filter(f => f.cause !== 'conn'); return (ALLC ? [0, 11, 23, 37] : [0]).map(o => list[(i * 7 + 3 + o) % list.length]); });
      const pw = MOD.machines().flatMap((m, i) => { const list = P.power.faults(m), causes = [...new Set(list.map(f => f.cause))]; return (ALLC ? [0, 1, 2] : [0]).map(o => { const c = causes[(i + o) % causes.length], mine = list.filter(f => f.cause === c); return mine[(i * 5 + o) % mine.length]; }).filter(Boolean); });
      const pList = FAULT_IDS ? MOD.FAULTS.concat(MOD.machines().flatMap(m => P.wiring.circuitFaults(m).concat(P.power.faults(m)))).filter(f => FAULT_IDS.includes(f.id)) : MOD.FAULTS.concat(circ, pw);
      if (FAULT_IDS && !pList.length) continue;
      for (const f of pList) {
        const r = plantRun(MOD, f), fd = r.during.a - r.before.a, bad = r.during.bad - r.before.bad;
        // a symptom: less good product or bad product (while broken, or over the whole run as damaged product
        // works its way down the line), or something a tech would see change on the broken machine's I/O
        const lost = fd < 0.85 * nd || bad > 0 || r.end.a < 0.9 * normal.end.a || r.end.bad > normal.end.bad;
        const io = lost ? '' : sigDiff(normal.sig[f.cell], r.sig[f.cell]) || r.stuck;
        check(f.power ? 'power fault' : f.circuit ? 'circuit fault' : 'plant fault', f.id, (lost || io) && r.ok !== undefined,
          `symptom ${lost ? `lost output (good ${fd} vs ${nd} normally, bad +${bad})` : io ? 'on the I/O (' + io + ')' : 'NONE'}, runs after the fix ${r.ok !== undefined ? 'yes, ' + r.ok + ' s' : 'NO'}`);
      }
    }
    console.log(`      (${name}: ${((Date.now() - t0) / 1000).toFixed(0)} s)\n`);
  }
}

// ---------- The game in a browser (separate script, needs playwright) ----------
function browser() {
  const r = require('child_process').spawnSync(process.execPath, [path.join(__dirname, 'browser.js')], { stdio: 'inherit' });
  check('browser', 'all plants', r.status === 0, r.status === 0 ? 'no page errors' : r.status === 2 ? 'could not run: playwright missing' : 'see the browser output above');
}

if (want('wo')) time('work orders', () => {
  if (wantPlant('training')) trainingWOs(); plantWOs();
  check('logix', 'test result texts', !lineLeft.length, lineLeft.length ? `${lineLeft.length} lines still show SLC: ${lineLeft.slice(0, 3).join(' | ')}` : `${lineN} result lines, all in tags`);
});
if (want('build') && wantPlant('training')) time('build bay', buildJobs);
if (want('logix')) time('studio 5000', () => require('./logix-checks.js')(P, check, wantPlant));
if (want('factory') && (!PLANT || PLANT === 'factory')) time('your factory', () => require('./factory-checks.js')(P, check));
if (want('piping') && (!PLANT || PLANT === 'factory')) time('your piping', () => require('./piping-checks.js')(P, check));
if (want('air') && (!PLANT || PLANT === 'factory')) time('your compressed air', () => require('./air-checks.js')(P, check));
if (want('sump') && (!PLANT || PLANT === 'factory')) time('your floor sump', () => require('./sump-checks.js')(P, check));
if (want('panel') && (!PLANT || PLANT === 'factory')) time('your control panels', () => require('./panel-checks.js')(P, check));
if (want('heads') && (!PLANT || PLANT === 'factory')) time('faster heads', () => require('./heads-checks.js')(P, check));
if (want('power480') && (!PLANT || PLANT === 'factory')) time('your 480 V side', () => require('./pwr-checks.js')(P, check));
if (want('safety4d') && (!PLANT || PLANT === 'factory')) time('your safety circuits', () => require('./safe-checks.js')(P, check));
if (want('network4e') && (!PLANT || PLANT === 'factory')) time('your network', () => require('./net-checks.js')(P, check));
if (want('utilities4f') && (!PLANT || PLANT === 'factory')) time('your utilities panel', () => require('./util-checks.js')(P, check));
if (want('programs5a') && (!PLANT || PLANT === 'factory')) time('your own programs', () => require('./prog-checks.js')(P, check));
if (want('loop5b') && (!PLANT || PLANT === 'factory')) time('TIC-101, the drink temperature loop', () => require('./loop-checks.js')(P, check));
if (want('programs5c') && (!PLANT || PLANT === 'factory')) time('lost connections and UCP-1\'s own program', () => require('./prog5c-checks.js')(P, check));
if (want('drives5d') && (!PLANT || PLANT === 'factory')) time('drives run over EtherNet/IP', () => require('./prog5d-checks.js')(P, check));
if (want('links6a') && (!PLANT || PLANT === 'factory')) time('your line links', () => require('./link-checks.js')(P, check));
if (want('links6b') && (!PLANT || PLANT === 'factory')) time('your links over EtherNet/IP', () => require('./link6b-checks.js')(P, check));
if (want('accept6c') && (!PLANT || PLANT === 'factory')) time('the acceptance run and production', () => require('./accept-checks.js')(P, check));
if (want('mono6d') && (!PLANT || PLANT === 'factory')) time('the filler-capper monoblock', () => require('./mono-checks.js')(P, check));
if (want('accum6e') && (!PLANT || PLANT === 'factory')) time('the accumulation table', () => require('./accum-checks.js')(P, check));
if (want('checkw6f') && (!PLANT || PLANT === 'factory')) time('the checkweigher and the sorter', () => require('./checkw-checks.js')(P, check));
if (want('shift7a') && (!PLANT || PLANT === 'factory')) time('shifts in your factory', () => require('./shift7a-checks.js')(P, check));
if (want('utils7b') && (!PLANT || PLANT === 'factory')) time('breakdowns in your utilities', () => require('./utils7b-checks.js')(P, check));
if (want('sys7c') && (!PLANT || PLANT === 'factory')) time('breakdowns in your cables, network, drives and air', () => require('./sys7c-checks.js')(P, check));
if (want('skills7d') && (!PLANT || PLANT === 'factory')) time('your skills', () => require('./skills7d-checks.js')(P, check));
if (want('site') && (!PLANT || P.SITE.SITES[PLANT])) time('the plants\' own switchboards and air', () => require('./site-checks.js')(P, check, PLANT ? [PLANT] : null));
if (want('site4') && (!PLANT || P.SITE.SITES[PLANT])) time('breakdowns in the plants\' switchboards and air', () => require('./site4-checks.js')(P, check, PLANT ? [PLANT] : null));
if (want('trace')) time('test timeline', () => require('./trace-checks.js')(P, check, wantPlant));
if (want('wiring')) time('wiring', () => require('./wiring-checks.js')(P, check, wantPlant));
if (want('power')) time('power', () => require('./power-checks.js')(P, check, wantPlant));
if (want('safety')) time('safety', () => require('./safety-checks.js')(P, check, wantPlant));
if (want('faults') && wantPlant('training')) time('training breakdowns', trainingFaults);
if (want('lines') || want('faults') || want('power')) plants();
if (want('browser')) browser();

const groups = {};
for (const r of results) { const g = groups[r.group] || (groups[r.group] = { ok: 0, n: 0 }); g.n++; if (r.pass) g.ok++; }
console.log('\nSummary');
for (const [g, v] of Object.entries(groups)) console.log(`  ${g.padEnd(15)} ${v.ok} of ${v.n} passed`);
const failed = results.filter(r => !r.pass);
if (failed.length) { console.log(`\n${failed.length} FAILED:`); for (const r of failed) console.log(`  ${r.group}: ${r.name}  ${r.note}`); }
else console.log('\nAll checks passed.');
process.exit(failed.length ? 1 : 0);
