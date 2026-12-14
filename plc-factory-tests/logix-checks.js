// Checks on the Studio 5000 side (plc.js instructions, logix.js tags, transmitters and scaling), without the 3D game:
//  - every new instruction (ONS, RTO, CTD, ADD, SUB, MUL, DIV, CPT, MOV from a tag, compares against a tag) does what Logix does
//  - Verify catches the classic mistakes (shared ONS storage bit, a scaled tag nothing writes, a CPT that does not parse)
//  - every tag name and Logix address of every machine turns back into the same internal id
//  - every analog machine's program scales its raw mA into the same value the transmitter measures
//  - no text a player reads (work orders, breakdown calls and hints, I/O descriptions) still shows an SLC 500 address
//  - a program saved before Studio 5000 (no scaling rungs) is converted and passes its work order again
'use strict';

module.exports = function logixChecks(P, check, wantPlant) {
  const LX = P.lx;
  const row = cells => cells.concat(new Array(P.COLS - cells.length).fill(null));
  const rung = (cells, out) => ({ comment: '', rows: [row(cells)], links: [], out });
  const c = (op, addr) => ({ op, addr });
  const run = (prog, scans, each, dt) => { const plc = new P.PLC(); plc.load({ version: 1, rungs: prog }); for (let i = 0; i < scans; i++) { if (each) each(plc, i); plc.scan(dt || 10); } return plc; };

  // ---------- Instructions ----------
  if (wantPlant('training')) {
    P.configure(P.CELL1_IO);
    // ONS: B0 true for exactly one scan each time START goes on
    { let ones = 0; run([rung([c('XIC', 'I:0/0'), c('ONS', 'B3:0/1')], { op: 'OTE', addr: 'B3:0/2' })], 60, (p, i) => { p.setInputs([i >= 5 && i < 20 || i >= 30 && i < 50]); if (p.B[2]) ones++; });
      check('logix', 'ONS', ones === 2, `true for ${ones} scans over two presses (want 2)`); }
    // RTO keeps its time when the rung goes false; RES clears it
    { const plc = run([rung([c('XIC', 'I:0/0')], { op: 'RTO', addr: 'T4:0', pre: 1000 }), rung([c('XIC', 'I:0/1')], { op: 'RES', addr: 'T4:0' })], 140, (p, i) => p.setInputs([i < 40 || i >= 70, false]));
      const t = plc.T[0];
      const mid = run([rung([c('XIC', 'I:0/0')], { op: 'RTO', addr: 'T4:0', pre: 1000 })], 60, (p, i) => p.setInputs([i < 40])).T[0];
      const res = run([rung([c('XIC', 'I:0/0')], { op: 'RTO', addr: 'T4:0', pre: 1000 }), rung([c('XIC', 'I:0/1')], { op: 'RES', addr: 'T4:0' })], 60, (p, i) => p.setInputs([i < 40, i >= 50])).T[0];
      check('logix', 'RTO', mid.acc === 400 && !mid.dn && !mid.en && t.dn && t.acc === 1000 && res.acc === 0 && !res.dn, `held ${mid.acc} ms with the rung false; done at ${t.acc}; after RES ${res.acc}`); }
    // CTU and CTD share a counter
    { const plc = run([rung([c('XIC', 'I:0/0')], { op: 'CTU', addr: 'C5:0', pre: 3 }), rung([c('XIC', 'I:0/1')], { op: 'CTD', addr: 'C5:0', pre: 3 })], 80,
      (p, i) => p.setInputs([[2, 6, 10, 14].includes(Math.floor(i / 2)) && i % 2 === 0, [20, 24].includes(Math.floor(i / 2)) && i % 2 === 0]));
      check('logix', 'CTU and CTD', plc.C[0].acc === 2 && !plc.C[0].dn, `4 up, 2 down: ACC ${plc.C[0].acc}, DN ${plc.C[0].dn}`); }
    // Math
    { const plc = run([
      rung([], { op: 'MOV', addr: 'F8:0', pre: 7.5 }),
      rung([], { op: 'ADD', addr: 'F8:1', src: 'F8:0', srcB: '2.25' }),
      rung([], { op: 'SUB', addr: 'N7:0', src: '10', srcB: 'F8:0' }),       // 2.5 -> DINT rounds to even: 2
      rung([], { op: 'MUL', addr: 'N7:1', src: 'F8:0', srcB: '-1' }),       // -7.5 -> -8
      rung([], { op: 'DIV', addr: 'N7:2', src: '7', srcB: '2' }),           // all whole numbers: 3
      rung([], { op: 'DIV', addr: 'N7:3', src: '7.0', srcB: '2' }),         // a REAL in it: 3.5 -> 4
      rung([], { op: 'DIV', addr: 'F8:2', src: 'F8:1', srcB: 'N7:7' }),     // divide by zero: minor fault, F8:2 keeps 0
      rung([], { op: 'MOV', addr: 'N7:4', src: 'F8:1' }),                    // 9.75 -> 10
      rung([], { op: 'CPT', addr: 'F8:3', expr: '-(F8:0 + 2.5) * 2.0 / (1.0 + 3.0) - N7:2' })
    ], 2);
      const v = [plc.F[0], plc.F[1], plc.N[0], plc.N[1], plc.N[2], plc.N[3], plc.F[2], plc.N[4], plc.F[3]];
      const want = [7.5, 9.75, 2, -8, 3, 4, 0, 10, -8];
      check('logix', 'MOV ADD SUB MUL DIV CPT', v.every((x, i) => x === want[i]) && plc.minor && /zero/i.test(plc.minor.text), `got ${v.join(', ')} (want ${want.join(', ')}); minor fault: ${plc.minor ? plc.minor.text : 'none'}`); }
    // Compare against a tag
    { const plc = run([rung([], { op: 'MOV', addr: 'N7:0', pre: 5 }), rung([{ op: 'GRT', addr: 'C5:0.ACC', k: 'N7:0' }], { op: 'OTE', addr: 'B3:0/3' }), rung([c('XIC', 'I:0/0')], { op: 'CTU', addr: 'C5:0', pre: 99 })], 40,
      (p, i) => p.setInputs([i % 4 === 0]));
      check('logix', 'GRT against a tag', plc.C[0].acc === 10 && plc.B[3] === true, `CTR0.ACC ${plc.C[0].acc} > N0 5: ${plc.B[3]}`); }
    // CPT typed with tag names, and back
    { P.configure(P.MIX_IO);
      const t = P.exprFromText('(TEMP_RAW-4.0)*(150.0-0.0)/(20.0-4.0)+0.0');
      const back = P.exprText(t.expr), bad = P.exprFromText('(TEMP_RAW - 4.0 * 2'), bad2 = P.exprFromText('START_PB + 1'), bad3 = P.exprFromText('NOSUCH * 2');
      check('logix', 'CPT typed with tags', t.expr === '(IR:0 - 4.0) * (150.0 - 0.0) / (20.0 - 4.0) + 0.0' && back === '(TEMP_RAW - 4.0) * (150.0 - 0.0) / (20.0 - 4.0) + 0.0' && bad.err && bad2.err && bad3.err,
        `${t.expr || t.err} | ${back} | errors: ${[bad.err, bad2.err, bad3.err].map(x => x ? 'yes' : 'NO').join(' ')}`); }
    // Verify
    { P.configure(P.MIX_IO);
      const w = P.verify({ rungs: [
        rung([c('XIC', 'I:0/0'), c('ONS', 'B3:0/7')], { op: 'OTE', addr: 'B3:0/8' }),
        rung([c('XIC', 'I:0/1'), c('ONS', 'B3:0/7')], { op: 'OTE', addr: 'B3:0/9' }),
        rung([{ op: 'GRT', addr: 'I:1.0', k: 60 }], { op: 'OTE', addr: 'O:0/3' }),
        rung([], { op: 'CPT', addr: 'F8:0', expr: '(IR:0 - 4.0' }),
        rung([], { op: 'DIV', addr: 'F8:1', src: 'F8:0', srcB: '0' })] });
      const has = re => w.some(x => re.test(x));
      check('logix', 'Verify', has(/same ONS storage bit/) && has(/TEMP is used on rung 2 but nothing writes it/) && has(/CPT expression/) && has(/DIV by 0/), w.length + ' warnings: ' + w.map(x => x.slice(0, 40)).join(' | ')); }
    // REAL -> DINT rounding
    { const r = [2.5, 3.5, -2.5, 2.4999, -0.6].map(P.toDint);
      check('logix', 'REAL to DINT rounding', r.join() === '2,4,-2,2,-1', r.join(', ')); }
  }

  // ---------- Every machine: tags, addresses, transmitters, scaling ----------
  const all = [];
  if (wantPlant('training')) for (const t of P.TRAINING_CELLS) all.push({ id: t.id, io: t.io, wos: t.wos, key: t.id, Sim: t.Sim, plant: 'training', good: P.faults.goodProgram(t.id, P) });
  for (const k in P.PLANT_MODS) if (wantPlant(k)) for (const m of P.PLANT_MODS[k].machines()) all.push(Object.assign(m, { key: LX.keyOfM(m), plant: k, MOD: P.PLANT_MODS[k] }));
  let badNames = [];
  for (const m of all) {
    const db = P.buildTags(m.io), ids = Object.keys(db).concat(...[0, 1, 2, 3, 4, 5, 6, 7].map(i => ['T4:' + i + '/DN', 'T4:' + i + '.ACC', 'C5:' + i + '/CU', 'C5:' + i + '/CD', 'C5:' + i + '.ACC']));
    if (db['B3:1']) for (let i = 0; i < 16; i++) ids.push('B3:1/' + i);
    for (const id of ids) {
      const name = P.tagOf(id, db), back = P.idOf(name, db);
      if (!name || back !== id) badNames.push(`${m.id} ${id} -> ${name} -> ${back}`);
      const al = P.logixAddr(id); if (al && P.idOf(al, db) !== id && !(id.startsWith('IR:') && P.idOf(al, db) === id)) badNames.push(`${m.id} ${id} -> ${al} -> ${P.idOf(al, db)}`);
    }
    const names = Object.values(db).map(e => e.tag.toUpperCase()); const dup = names.filter((x, i) => names.indexOf(x) !== i);
    if (dup.length) badNames.push(`${m.id} duplicate tag names ${dup.join(', ')}`);
  }
  check('logix', 'tag names and addresses', !badNames.length, badNames.length ? badNames.slice(0, 4).join('; ') : `${all.length} machines, every tag and member maps back to its id`);

  // Analog: the transmitter's range is known, and the good program's CPT brings back what the transmitter measures
  for (const m of all) {
    const chans = Object.keys(m.io).filter(a => /^I:1\./.test(a));
    if (!chans.length) continue;
    const miss = chans.filter(a => !LX.rangeOf(m.key, +a.slice(4)));
    if (miss.length) { check('logix', m.id + ' ranges', false, 'no transmitter range for ' + miss.join(', ')); continue; }
    const good = m.good || m.wos[m.wos.length - 1].answer;
    const scaled = chans.every(a => good.rungs.some(r => r.out.op === 'CPT' && r.out.addr === a));
    // run the bench (training) or the machine's line, and compare the PLC's scaled tags with the transmitter
    let worst = 0, n = 0;
    if (m.plant === 'training') {
      const sim = new m.Sim(), plc = new P.PLC(); plc.load(good);
      for (let i = 0; i < 3000; i++) { sim.startHeld = i > 50 && i < 80; plc.setInputs(P.sfPad(sim.inputs(), sim)); plc.setAnalog(LX.ai(sim)); plc.scan(10);
        const v = sim.analog(); chans.forEach(a => { const ch = +a.slice(4), r = LX.rangeOf(m.key, ch); if (v[ch] < r[0] || v[ch] > r[1]) return; worst = Math.max(worst, Math.abs(plc.AI[ch] - v[ch]) / (r[1] - r[0])); n++; });
        sim.applyOutputs(plc.O); if (sim.setAO) sim.setAO(plc.AO); sim.step(0.01); }
    } else {
      const plc = new P.PLC(); plc.load(good);
      for (let i = 0; i < 2000; i++) { plc.setAnalog(LX.ai(m.sim)); plc.scan(10); const v = m.sim.analog(); chans.forEach(a => { const ch = +a.slice(4), r = LX.rangeOf(m.key, ch); worst = Math.max(worst, Math.abs(plc.AI[ch] - v[ch]) / (r[1] - r[0])); n++; }); m.sim.step(0.01); }
    }
    check('logix', m.id + ' scaling', scaled && worst < 1e-6, `${chans.map(a => m.io[a].tag + ' ' + LX.rangeOf(m.key, +a.slice(4)).join(' ')).join(', ')}: ${scaled ? 'CPT in the program' : 'NO CPT'}, worst error ${(worst * 100).toExponential(1)}% of span over ${n} readings`);
  }

  // ---------- Texts: no SLC address left once converted ----------
  const texts = [];
  const add = (where, s, io) => { if (typeof s === 'string') texts.push([where, s, io]); else if (Array.isArray(s)) s.forEach((x, i) => add(where + '.' + i, x, io)); };
  const seenWO = new Set();
  for (const m of all) {
    for (const w of m.wos || []) if (!seenWO.has(w)) { seenWO.add(w); for (const k of ['title', 'brief', 'req', 'learn', 'hints', 'ansWhy']) add(`${m.id} ${w.id || w.num}.${k}`, w[k], m.io); }
    for (const a in m.io) add(`${m.id} io ${a}`, m.io[a].desc, m.io);
  }
  const faults = (P.faults.FAULTS || []).map(f => [f, (P.TRAINING_CELLS.find(t => t.id === f.cell) || {}).io]);
  for (const k in P.PLANT_MODS) if (wantPlant(k)) { const MOD = P.PLANT_MODS[k], ms = MOD.machines(); for (const f of MOD.FAULTS) faults.push([f, (ms.find(x => x.id === f.cell) || {}).io]); }
  for (const [f, io] of faults) for (const k of ['title', 'call', 'hint', 'repairNote']) add(`${f.id}.${k}`, f[k], io);
  let left = [];
  for (const [where, s, io] of texts) { const t = LX.text(s, io); const l = LX.leftovers(t).concat((t.match(/\b(SLC|RSLogix|data table|B3 bits?|N7|T4|C5)\b/g) || [])); if (l.length) left.push(`${where}: ${l.join(' ')}`); }
  check('logix', 'texts converted', !left.length, left.length ? `${left.length} texts still show SLC: ${left.slice(0, 3).join(' | ')}` : `${texts.length} texts, no SLC address left`);

  // ---------- Parts up close: every look and meter text reads in tags and card points, and every fix can be done ----------
  const F = P.faults, partIssues = [], fixIssues = [];
  const withPlc = m => { const plc = new P.PLC(); plc.load(m.good || m.wos[m.wos.length - 1].answer); plc.mode = 'RUN'; return plc; };
  const machine = m => m.plant === 'training' ? { id: m.id, short: m.id, io: m.io, sim: new m.Sim(), plc: withPlc(m) } : Object.assign(m, { plc: withPlc(m) });
  for (const m of all) {
    const parts = F.PARTS[m.id]; if (!parts) continue;
    const x = machine(m);
    for (let i = 0; i < 300; i++) { x.plc.setAnalog(LX.ai(x.sim)); x.plc.scan(10); x.sim.step(0.01); }
    for (const [name, part] of Object.entries(parts)) {
      let rows;
      try { rows = [['look', part.look(x.sim, x)]].concat(part.meter(x.sim, x)); } catch (e) { partIssues.push(`${m.id} ${name}: ${e.message}`); continue; }
      for (const [k, v] of rows) for (const t of [k, String(v)]) {
        const h = LX.text(t, m.io, { hw: true });
        if (/undefined|NaN|\[object/.test(h) || LX.leftovers(h).length) partIssues.push(`${m.id} ${name}: "${h.slice(0, 70)}"`);
      }
    }
  }
  const allFaults = (F.FAULTS || []).filter(f => wantPlant('training') && P.TRAINING_CELLS.some(t => t.id === f.cell)).concat(...Object.keys(P.PLANT_MODS).filter(wantPlant).map(k => P.PLANT_MODS[k].FAULTS));
  for (const f of allFaults) {
    if (!f.fix || !f.fix.part || f.fixed) continue; // with fixed(), the call closes on the machine's state (a valve, a fuse in the cabinet...)
    const part = (F.PARTS[f.cell] || {})[f.fix.part];
    if (!part) fixIssues.push(`${f.id}: no part "${f.fix.part}" on ${f.cell}`);
    else if (![f.fix.action].concat(f.fix.alt || []).some(a => part.actions.some(x => x[0] === a))) fixIssues.push(`${f.id}: ${f.fix.part} has no "${f.fix.action}" button`);
  }
  check('logix', 'parts up close', !partIssues.length, partIssues.length ? partIssues.slice(0, 3).join(' | ') : `${all.filter(m => F.PARTS[m.id]).length} machines, every look and meter text reads cleanly`);
  check('logix', 'fix buttons', !fixIssues.length, fixIssues.length ? fixIssues.slice(0, 3).join(' | ') : `${allFaults.filter(f => f.fix && f.fix.part && !f.fixed).length} breakdowns fixed at a part, each has its part and its repair button`);

  // The "wrong scaling" breakdowns: a transmitter set to another range, or a CPT edited wrong. Each must make the PLC
  // read wrong, and its fix must make it read right again.
  for (const f of allFaults.filter(f => (f.fix && f.fix.action === 'rerange') || (f.fix && f.fix.program && /^I:1\./.test(f.print || '')))) {
    const m = all.find(x => x.id === f.cell); if (!m) continue;
    const x = machine(m), ch = +f.print.slice(4), r = LX.rangeOf(m.key, ch);
    const err = () => { // worst error of the PLC's scaled tag against what the transmitter measures, over its range
      let w = 0; for (const fr of [0.1, 0.5, 0.9]) { const v = r[0] + fr * (r[1] - r[0]), fr2 = LX.fieldRange(x.sim, ch), ma = LX.toMA(v, fr2[0], fr2[1]);
        const plc = new P.PLC(); plc.load(x.plc.program); plc.mode = 'RUN'; const a = new Array(8).fill(4); a[ch] = ma; plc.setAnalog(a); plc.scan(10); plc.scan(10);
        w = Math.max(w, Math.abs(plc.AI[ch] - v) / (r[1] - r[0])); } return w; };
    const e0 = err(); f.inject(x); const e1 = err(), fx1 = f.fixed ? f.fixed(x) : null; f.repair(x); const e2 = err(), fx2 = f.fixed ? f.fixed(x) : null;
    check('logix', f.id, e0 < 1e-4 && e1 > 0.05 && e2 < 1e-4 && fx1 !== true && fx2 !== false,
      `reads ${(e0 * 100).toFixed(2)}% off, broken ${(e1 * 100).toFixed(1)}% off${fx1 === false ? ' (not fixed)' : ''}, after the fix ${(e2 * 100).toFixed(2)}% off${fx2 ? ' (fixed)' : ''}`);
  }

  // ---------- Saves from before Studio 5000 ----------
  const olds = [];
  for (const m of all) {
    if (!LX.RANGES[m.key]) continue;
    const w = (m.wos || []).filter(x => x.answer && x.test && x.test.kind === 'run').slice(-1)[0]; if (!w) continue;
    const old = LX.withoutScaling(P.clone(w.answer));
    const reads = JSON.stringify(old).includes('"I:1.');
    const before = P.runSimTest(old, w.test, w.test.Sim || m.Sim);
    const conv = P.clone(old), changed = LX.convertSave(conv, m.key, m.io);
    const after = P.runSimTest(conv, w.test, w.test.Sim || m.Sim);
    olds.push(m.id);
    check('logix', m.id + ' old save', changed && after.pass, `${w.id || w.num}: old program ${before.pass ? 'passes' : 'fails'} without scaling (it reads ${reads ? 'an' : 'no'} analog value), converted ${after.pass ? 'passes' : 'FAILS: ' + ((after.lines.find(l => !l.pass) || {}).text || '')}`);
  }
};
