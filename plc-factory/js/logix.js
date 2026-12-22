/* PLC Factory - Studio 5000 (Logix) helpers. DOM-free: runs in the browser (window.PLCF.lx) or Node (module.exports.lx).
 *  - The analog transmitters: every analog machine's transmitters and their ranges (the drawings), and ai(sim),
 *    which turns what they measure into the 4-20 mA loop current the 5069-IF8 module reads.
 *  - The CPT scaling rungs every analog machine's program starts with, and the conversion of old saved programs.
 *  - text(): turns any text written with the internal ids (I:0/3, B3:0/0, T4:0/DN...) into tags and Logix addresses.
 */
(function (root) {
  'use strict';
  const P = root.PLCF || require('./plc.js');

  // ---------- Transmitters ----------
  // Per machine (training cell id, or plant station type), per analog input channel: [low, high, unit]
  // = what 4 mA and 20 mA stand for. These are the drawings; a transmitter swapped for another range is a breakdown.
  const RANGES = {
    c4: [[0, 150, '°C']],                       // Cell 4 mixer tank temperature
    c6: [[0, 250, '°C']],                       // Cell 6 shrink tunnel temperature
    weigher: [[0, 10000, 'g']],                 // L1 checkweigher load cells
    wrapper: [[0, 250, '°C']],                  // L1 shrink tunnel
    filler: [[0, 2000, 'g'], [0, 2000, 'g'], [0, 2000, 'g'], [0, 2000, 'g']], // L2 filler scale (an inline filler has one per valve)
    fillcap: [[0, 2000, 'g']],                  // the filler-capper monoblock's scale under its fill valve (step 6 Part 6d)
    checkw: [[0, 2000, 'g']],                   // the checkweigher's weigh belt load cell (step 6 Part 6f)
    mixer: [[0, 50, 'kg']],                     // L3 mixing bowl load cells
    proofer: [[0, 60, '°C']],                   // L3 proofer air
    oven: [[0, 400, '°C']],                     // L3 oven thermocouple transmitter
    cooler: [[0, 150, '°C']],                   // L3 infrared loaf thermometer
    intake: [[0, 100, '%']],                    // L4 wet well level
    coag: [[0, 50, 'mg/L'], [0, 150, 'L/s']],   // L4 dose analyser, raw water flow meter
    settle: [[0, 5, 'm'], [0, 100, '%']],       // L4 sludge blanket, tank level
    filter: [[0, 5, 'm'], [0, 5, 'NTU']],       // L4 filter head loss, turbidity
    clearwell: [[0, 100, '%'], [0, 5, 'mg/L']], // L4 clear well level, free chlorine
    highlift: [[0, 10, 'bar'], [0, 100, '%']]   // L4 town main pressure, clear well level
  };
  // Which machine a sim is: training cells say so (xkey), plant stations by their type
  const keyOf = sim => (sim && (sim.xkey || sim.type)) || '';
  const keyOfM = m => (m && (m.st || (m.sim && m.sim.xkey) || m.id)) || '';
  function rangeOf(key, ch) { const r = RANGES[key]; return r && r[ch] ? r[ch] : null; }
  // The range the transmitter in the field really has (normally the drawing's; the "wrong range" breakdown changes it)
  function fieldRange(sim, ch) { const x = sim && sim.flt && sim.flt.xrange; return (x && x[ch]) || rangeOf(keyOf(sim), ch); }

  // Engineering value -> loop current. A transmitter drives 4-20 mA over its range; below 0 or above 21 mA the module
  // cannot read (a dead transmitter or an open loop reads 0 mA).
  function toMA(v, lo, hi) { const ma = 4 + 16 * (v - lo) / (hi - lo); return Math.max(0, Math.min(21, ma)); }
  // What the analog input module reads from this machine's transmitters, mA per channel
  function ai(sim) {
    const v = sim && sim.analog ? sim.analog() : [], out = new Array(v.length);
    for (let i = 0; i < v.length; i++) { const r = fieldRange(sim, i); out[i] = r ? toMA(+v[i] || 0, r[0], r[1]) : 0; }
    return out;
  }
  // and back again, the way a correct CPT does it
  function fromMA(ma, lo, hi) { return (ma - 4) * (hi - lo) / 16 + lo; }

  // ---------- CPT scaling rungs ----------
  const f1 = x => Number.isInteger(+x) ? (+x).toFixed(1) : String(+x);
  // Scaled = (Raw - 4.0) x (EU high - EU low) / (20.0 - 4.0) + EU low
  function scaleExpr(ch, lo, hi) { return `(IR:${ch} - 4.0) * (${f1(hi)} - ${f1(lo)}) / (20.0 - 4.0) + ${f1(lo)}`; }
  function scaleRung(key, ch, io) {
    const r = rangeOf(key, ch); if (!r) return null;
    const tag = io && io['I:1.' + ch] ? io['I:1.' + ch].tag : 'channel ' + ch;
    return { comment: `Scale ${tag}_RAW (4-20 mA) into ${tag}, ${r[0]}-${r[1]} ${r[2]}`, rows: [new Array(P.COLS).fill(null)], links: [],
      out: { op: 'CPT', addr: 'I:1.' + ch, expr: scaleExpr(ch, r[0], r[1]) } };
  }
  // Is this rung one of the plain scaling rungs (an unconditional CPT into a scaled analog tag)?
  const isScaleRung = r => r && r.out && r.out.op === 'CPT' && /^I:1\.\d+$/.test(r.out.addr) && r.rows.every(row => row.every(c => !c || c.op === 'WIRE'));
  // Channels this machine scales: every analog input its drawings have and we know the range of
  function channels(key, io) {
    const r = RANGES[key] || [];
    return r.map((_, ch) => ch).filter(ch => !io || io['I:1.' + ch]);
  }
  // Put the scaling rungs at the top of a program that has none for a channel (mutates and returns prog)
  function withScaling(prog, key, io) {
    if (!prog || !prog.rungs) return prog;
    const done = new Set(prog.rungs.filter(r => r.out && ['CPT', 'MOV', 'ADD', 'SUB', 'MUL', 'DIV'].includes(r.out.op)).map(r => r.out.addr));
    const add = channels(key, io).filter(ch => !done.has('I:1.' + ch)).map(ch => scaleRung(key, ch, io)).filter(Boolean);
    if (add.length) prog.rungs.unshift(...add);
    return prog;
  }
  function withoutScaling(prog) { return prog && prog.rungs ? Object.assign({}, prog, { rungs: prog.rungs.filter(r => !isScaleRung(r)) }) : prog; }

  // ---------- Text: internal ids -> tags and Logix addresses ----------
  const ID_SRC = '(?:I:0\\/\\d+|O:0\\/\\d+|I:1\\.\\d+|O:1\\.\\d+|IR:\\d+|B3:0\\/\\d+|B3:[12]\\/\\d+|B3:[12](?![\\/\\d])|T4:\\d+(?:[\\/.](?:DN|TT|EN|ACC|PRE))?|C5:\\d+(?:[\\/.](?:DN|CU|CD|ACC|PRE))?|N7:\\d+|F8:\\d+)';
  const ID_ANY = new RegExp('(?<![\\w:.])' + ID_SRC + '(?![\\w])', 'g');
  const PAREN = new RegExp('([A-Za-z_][A-Za-z0-9_]*)? ?\\((' + ID_SRC + ')\\)', 'g');
  const PAREN_LIST = new RegExp('([A-Za-z_][A-Za-z0-9_]*) \\((' + ID_SRC + '), ', 'g');
  const WORD_ID = new RegExp('([A-Za-z_][A-Za-z0-9_]*)(, | )(' + ID_SRC + ')(?![\\w])', 'g');
  const ID_WORD = new RegExp('(?<![\\w:.])(' + ID_SRC + ') ([A-Za-z_][A-Za-z0-9_]*)', 'g');
  const RANGE_TO = /\bO:0\/(\d+) to O:0\/(\d+)\b/g, RANGE_TO_I = /\bI:0\/(\d+) to I:0\/(\d+)\b/g;
  const dbCache = new WeakMap();
  function dbFor(io, user) {
    if (!io) return P.TAGS;
    if (user) return P.buildTags(io, user);
    let d = dbCache.get(io); if (!d) { d = P.buildTags(io); dbCache.set(io, d); }
    return d;
  }
  const pt = id => P.logixAddr(id).replace(/\.Data$/, '');
  // opts.hw: a hardware text (3D label, panel, terminal): I/O as module points, Local:1:I.Pt02
  function text(s, io, opts) {
    if (s === null || s === undefined || typeof s !== 'string' || !/[A-Z]\d?:\d/.test(s)) return s;
    const db = dbFor(io, opts && opts.user), hw = opts && opts.hw;
    const isIO = id => /^(I:0\/|O:0\/|O:1\.|IR:)/.test(id);
    const same = (w, id) => !!w && w.toUpperCase() === (P.tagOf(id, db) || '').toUpperCase();
    let out = s;
    if (hw) {
      out = out.replace(RANGE_TO, (_, a, b) => `${pt('O:0/' + a)} to Pt${String(b).padStart(2, '0')}`).replace(RANGE_TO_I, (_, a, b) => `${pt('I:0/' + a)} to Pt${String(b).padStart(2, '0')}`);
      // a scaled value named with its own tag is just the tag ("TEMP (I:1.0) reads 40 °C low"): its channel carries mA, not °C
      out = out.replace(PAREN, (all, word, id) => /^I:1\./.test(id) && same(word, id) ? word : all);
      // a second point on the same card in one text is just its point: "START Local:1:I.Pt00, STOP Pt01"
      let slot = '';
      out = out.replace(ID_ANY, id => {
        const full = isIO(id) ? pt(id) : /^I:1\./.test(id) ? pt('IR:' + id.slice(4)) : '';
        if (!full) return P.tagOf(id, db);
        const sl = full.replace(/(Pt|Ch)\d+$/, '');
        if (sl === slot) return full.slice(sl.length);
        slot = sl; return full;
      });
      return out;
    }
    // "TAG (I:0/3)" -> "TAG (Local:1:I.Pt03.Data)"; "TAG (B3:0/0)" -> "TAG" when TAG is the tag's own name
    out = out.replace(PAREN, (all, word, id) => {
      const name = P.tagOf(id, db);
      if (isIO(id)) return (word ? word + ' ' : '') + '(' + P.logixAddr(id) + ')';
      if (same(word, id)) return word;
      return (word ? word + ' ' : '') + '(' + name + ')';
    });
    // "SPD_HI (O:0/1, fast preset)" -> "SPD_HI (Local:2:O.Pt01.Data, fast preset)"; "RUN (B3:0/0, ..." -> "RUN (..."
    out = out.replace(PAREN_LIST, (all, word, id) => isIO(id) ? `${word} (${P.logixAddr(id)}, ` : same(word, id) ? `${word} (` : `${word} (${P.tagOf(id, db)}, `);
    // the tag's own name right next to its id: "SAFETY_OK, I:0/15" / "TEMP I:1.0" / "B3:0/0 RUN" / "O:1.0 DOSE_SPEED"
    out = out.replace(WORD_ID, (all, word, sep, id) => !same(word, id) ? all : isIO(id) ? (sep === ' ' ? `${word} (${P.logixAddr(id)})` : `${word}, ${P.logixAddr(id)}`) : word);
    out = out.replace(ID_WORD, (all, id, word) => !same(word, id) ? all : isIO(id) ? `${word} (${P.logixAddr(id)})` : word);
    out = out.replace(ID_ANY, id => P.tagOf(id, db) || id);
    return out;
  }
  // Any internal id still in a text? (for the tests: nothing the player reads may show one)
  function leftovers(s) { return typeof s === 'string' ? (s.match(ID_ANY) || []) : []; }

  // ---------- Saved games ----------
  // A program saved before Studio 5000 came in has no scaling rungs: put them in, once. Returns true if it changed.
  function convertSave(prog, key, io) {
    if (!prog || !prog.rungs || !RANGES[key]) return false;
    const n = prog.rungs.length; withScaling(prog, key, io);
    return prog.rungs.length !== n;
  }

  // Value shown for a REAL or DINT tag (online view, tag monitor)
  function fmt(v, id) {
    if (typeof v !== 'number' || !isFinite(v)) return String(v);
    if (id && (P.typeOf(id) === 'DINT' || P.typeOf(id) === 'INT')) return String(Math.round(v)); // (Part 5d) a drive's INT words
    const a = Math.abs(v);
    return a >= 1000 ? v.toFixed(1) : a >= 10 ? v.toFixed(2) : v.toFixed(3);
  }

  // ---------- Transmitters up close, and the "wrong scaling" breakdowns ----------
  const rtxt = r => `${r[0]} to ${r[1]} ${r[2]}`;
  // Meter rows for the transmitter on channel ch: what its own display shows (shown overrides it, e.g. a blank display),
  // the loop current into the analog card, and the scaled tag in the PLC (what the program made of that current)
  function txRows(sim, m, ch, what, shown) {
    const r = fieldRange(sim, ch) || [0, 0, ''], v = sim && sim.analog ? +sim.analog()[ch] || 0 : 0, ma = ai(sim)[ch] || 0;
    const io = m && m.io && m.io['I:1.' + ch], unit = r[2] ? ' ' + r[2] : '';
    const rows = [[what || 'Transmitter display', shown !== undefined ? shown : String(Math.round(v * 100) / 100) + unit],
      [`4-20 mA loop into I:1.${ch}`, ma < 0.05 ? '0.00 mA (open loop)' : ma.toFixed(2) + ' mA']];
    if (io && m.plc && m.plc.AI) rows.push([`${io.tag} in the PLC`, fmt(m.plc.AI[ch], 'I:1.' + ch) + unit]);
    return rows;
  }
  // What a tech finds in the transmitter's setup menu: the range its 4-20 mA output is set to, against the drawing
  function rangeLook(sim, ch) {
    const want = rangeOf(keyOf(sim), ch), have = fieldRange(sim, ch);
    if (!want || !have) return '';
    if (have[0] === want[0] && have[1] === want[1]) return `Its setup menu has the 4-20 mA output set to ${rtxt(have)}, the same as the drawing.`;
    return `Its setup menu has the 4-20 mA output set to ${rtxt(have)}: 4 mA = ${have[0]}, 20 mA = ${have[1]} ${have[2]}. The drawing says ${rtxt(want)}.`;
  }
  // Does this program turn channel ch's loop current into the drawing's value? Runs a copy of it at 4, 12 and 20 mA.
  function scalesRight(prog, key, ch) {
    const r = rangeOf(key, ch); if (!r || !prog || !prog.rungs) return true;
    return [0, 0.5, 1].every(f => {
      const plc = new P.PLC(); plc.load(prog); plc.mode = 'RUN';
      const ma = new Array(8).fill(4); ma[ch] = 4 + 16 * f; plc.setAnalog(ma);
      for (let i = 0; i < 3; i++) plc.scan(10);
      return Math.abs((+plc.AI[ch] || 0) - (r[0] + f * (r[1] - r[0]))) <= 0.005 * (r[1] - r[0]);
    });
  }
  // A transmitter whose 4-20 mA output is set to another range than the drawing (and the CPT) say. The fix is at the
  // transmitter: set its range to the drawing's. o: { id, cell, level, title, call, hint, part, range: [lo, hi, unit], ch }
  function rangeFault(o) {
    const ch = o.ch || 0;
    return Object.assign({ print: 'I:1.' + ch, fix: { part: o.part, action: 'rerange' }, noLockout: true,
      repairNote: 'You set the transmitter\'s 4-20 mA range to the one on the drawing.',
      inject(m) { m.sim.flt.xrange = Object.assign({}, m.sim.flt.xrange, { [ch]: o.range }); },
      repair(m) { const x = Object.assign({}, m.sim.flt.xrange); delete x[ch]; if (Object.keys(x).length) m.sim.flt.xrange = x; else delete m.sim.flt.xrange; } }, o);
  }
  // Someone edited the CPT that scales channel ch. The fix is in the program: o.wrong(ch, lo, hi) is the bad expression.
  function scaleFault(o) {
    const ch = o.ch || 0, addr = 'I:1.' + ch;
    const rung = prog => prog && prog.rungs ? prog.rungs.find(r => r.out && r.out.op === 'CPT' && r.out.addr === addr) : null;
    return Object.assign({ print: addr, fix: { program: true }, noLockout: true,
      inject(m) { const r = rung(m.plc.program), g = rangeOf(keyOfM(m), ch); if (r && g) { r.out.expr = o.wrong(ch, g[0], g[1]); m.prog = JSON.parse(JSON.stringify(m.plc.program)); } },
      // what the tech ends up doing (the tests use it; in the game the player edits the rung and downloads)
      repair(m) { const r = rung(m.plc.program), g = rangeOf(keyOfM(m), ch); if (r && g) r.out.expr = scaleExpr(ch, g[0], g[1]); },
      fixed(m) { return m.plc.mode === 'RUN' && scalesRight(m.plc.program, keyOfM(m), ch); } }, o);
  }

  const lx = { RANGES, keyOf, keyOfM, rangeOf, fieldRange, toMA, fromMA, ai, scaleExpr, scaleRung, isScaleRung, channels, withScaling, withoutScaling,
    text, leftovers, convertSave, fmt, dbFor, txRows, rangeLook, scalesRight, rangeFault, scaleFault, f1 };
  if (typeof module !== 'undefined' && module.exports) module.exports = { lx };
  else root.PLCF = Object.assign(root.PLCF || {}, { lx });
})(typeof window !== 'undefined' ? window : globalThis);
