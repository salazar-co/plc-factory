// Checks on the test timeline's recorder (plc-factory/js/trace.js), without the 3D game:
//  - every work order test (training cells, plant machines, build bay jobs), with the answer and the starting program,
//    gives exactly the same result with the recorder on as with it off
//  - the replay (trace.plcAt) rebuilds the PLC exactly: at sampled scans, at the end and at the failure, every
//    recorded signal (inputs, outputs, tags, timers with DN, counters, analog) matches the replayed PLC
//  - every failing test gets its failure marked inside the run, and the timeline has a row for every input and output
//  - the live trend's reader gives the same values as the recorder's
'use strict';

module.exports = function traceChecks(P, check, wantPlant) {
  const TR = P.trace;
  const res = { tests: 0, same: 0, replay: 0, scans: 0, bad: [], marks: { broke: 0, end: 0, step: 0 }, maxScans: 0, slow: 0 };
  let tOff = 0, tOn = 0;

  // every recorded signal against the replayed PLC, at a handful of scans
  function replayOK(label, run) {
    const picks = new Set([0, 1, run.n - 1, Math.floor(run.n / 2), run.fail ? run.fail.i : 0]);
    for (let k = 0; k < 6; k++) picks.add(Math.floor(Math.random() * run.n));
    // a random walk backwards and forwards too (the replay keeps its place and goes on from it)
    const order = [...picks].filter(i => i >= 0 && i < run.n).sort((a, b) => a - b);
    order.push(...order.slice().reverse().slice(0, 3));
    for (const i of order) {
      const plc = TR.plcAt(run, i);
      for (const s of run.sigs) {
        const x = TR.reader(s.id)(plc);
        let got;
        if (s.kind === 'bool') got = x ? 1 : 0;
        else if (s.kind === 'timer' || s.kind === 'counter') {
          got = Math.fround(x ? x.acc : 0);
          if ((x && x.dn ? 1 : 0) !== s.d[i]) return `${s.name} .DN differs at scan ${i}`;
        } else got = Math.fround(+x || 0);
        if (got !== s.v[i]) return `${s.name} at scan ${i}: recorded ${s.v[i]}, replay ${got}`;
      }
      res.replay++;
    }
    return '';
  }
  function one(label, io, f) {
    P.seed(11); let a = Date.now(); const off = f(null); tOff += Date.now() - a;
    P.seed(11); a = Date.now(); const on = f({ trace: true }); tOn += Date.now() - a;
    res.tests++;
    if (off.pass !== on.pass || JSON.stringify(off.lines) !== JSON.stringify(on.lines)) { res.bad.push(`${label}: the result changes with the recorder on`); return; }
    res.same++;
    if (!on.trace || !on.trace.runs.length) { res.bad.push(`${label}: no recording`); return; }
    for (const run of on.trace.runs) {
      res.scans += run.n; res.maxScans = Math.max(res.maxScans, run.n);
      const ids = new Set(run.sigs.map(s => s.id));
      const missing = Object.keys(io || {}).filter(id => /^[IO]:0\//.test(id) && !ids.has(id));
      if (missing.length) res.bad.push(`${label}: no timeline row for ${missing.join(', ')}`);
      const why = replayOK(label, run); if (why) res.bad.push(`${label}: replay: ${why}`);
    }
    const last = on.trace.runs[on.trace.runs.length - 1];
    if (!on.pass) {
      if (!last.fail) res.bad.push(`${label}: failed, but no failure mark`);
      else if (!(last.fail.i >= 0 && last.fail.i < last.n)) res.bad.push(`${label}: failure mark outside the run (${last.fail.i} of ${last.n})`);
      else if (!last.fail.text) res.bad.push(`${label}: failure mark without its text`);
      else res.marks[last.fail.how]++;
    } else if (on.trace.runs.some(r => r.fail)) res.bad.push(`${label}: passed, but a run is marked failed`);
  }

  // ---------- Training cells ----------
  if (wantPlant('training')) for (const m of P.TRAINING_CELLS) {
    P.configure(m.io);
    m.wos.forEach((w, i) => {
      const run = (prog, o) => w.test.kind === 'run' ? P.runSimTest(prog, w.test, w.test.Sim || m.Sim, o) : P.runTest(prog, w.test, m.init, o);
      one(w.num + ' answer', m.io, o => run(w.answer, o));
      const start = w.starter || (i > 0 ? m.wos[i - 1].answer : null);
      if (start) one(w.num + ' start', m.io, o => run(start, o));
    });
  }
  // ---------- Plant machines ----------
  for (const [name, MOD] of Object.entries(P.PLANT_MODS)) {
    if (!wantPlant(name)) continue;
    for (const t of MOD.TYPES) {
      const io = MOD.ioFor(t); P.configure(io);
      for (const w of MOD.WO[t]) {
        if (w.setup) continue; // safety setup jobs have no program
        one(w.num + ' answer', io, o => P.runSimTest(w.answer, w.test, w.test.Sim, o));
        if (w.starter) one(w.num + ' start', io, o => P.runSimTest(w.starter, w.test, w.test.Sim, o));
      }
    }
  }
  // ---------- Build bay jobs: an empty program on an empty bay still records ----------
  if (wantPlant('training') && P.buildCore) {
    const B = P.buildCore;
    for (const j of P.BUILD_JOBS) {
      const L = B.emptyLayout(), io = B.ioFrom(L); P.configure(io);
      one(j.num + ' empty', io, o => B.runJob({ version: 1, rungs: [] }, j, L, o));
    }
  }

  // ---------- The live trend reads the same values ----------
  {
    const m = P.TRAINING_CELLS.find(x => x.id === 'c6') || P.TRAINING_CELLS[0];
    P.configure(m.io);
    const w = m.wos[m.wos.length - 1], plc = new P.PLC(); plc.load(w.answer);
    const sim = new m.Sim(); sim.startHeld = true;
    for (let i = 0; i < 300; i++) { if (i === 30) sim.startHeld = false; plc.setInputs(P.sfPad(sim.inputs(), sim)); if (sim.analog) plc.setAnalog(P.lx.ai(sim)); plc.scan(10); sim.applyOutputs(plc.O); sim.step(0.01); }
    const sigs = TR.signals(plc.program, P.lx.keyOf(sim)), wrong = [];
    for (const s of sigs) {
      const x = TR.reader(s.id)(plc), want = s.kind === 'bool' ? plc.read(s.id) : s.kind === 'timer' ? plc.timer(s.id) : s.kind === 'counter' ? plc.counter(s.id) : plc.word(s.id);
      if (s.kind === 'bool' ? !!x !== !!want : x !== want) wrong.push(s.name);
    }
    check('trace', 'live trend reader', !wrong.length && sigs.length > 10, wrong.length ? 'wrong values for ' + wrong.join(', ') : `${sigs.length} signals on ${m.id} read the same as the PLC`);
  }

  check('trace', 'same results', res.same === res.tests && res.tests > 0, `${res.same} of ${res.tests} work order tests give the same result with the recorder on (${tOff} ms off, ${tOn} ms on)`);
  check('trace', 'exact replay', !res.bad.some(b => /replay/.test(b)), `${res.replay} scans replayed, every signal matches the recording (longest run ${res.maxScans} scans)`);
  check('trace', 'failure marks', !res.bad.some(b => /mark/.test(b)), `failed tests marked: ${res.marks.broke} where it went wrong, ${res.marks.end} at the end of the run, ${res.marks.step} at a step`);
  check('trace', 'rows', !res.bad.some(b => /no timeline row|no recording/.test(b)), 'every input and output of every machine has a timeline row');
  if (res.bad.length) console.log('      ' + res.bad.slice(0, 8).join('\n      '));
};
