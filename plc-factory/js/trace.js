/* PLC Factory - the test timeline's recorder (step 5, part 5). DOM-free: runs in the browser (window.PLCF.trace) or Node.
 * While a work order test runs, a recorder keeps, scan by scan (10 ms):
 *  - every signal the timeline shows: the machine's inputs and outputs, the analog channels (raw mA and the scaled
 *    REAL tag), the analog outputs, and every BOOL, TIMER, COUNTER, DINT and REAL tag the program uses;
 *  - what the PLC got from the field before each scan (input terminals and analog mA), plus a copy of the PLC's whole
 *    memory every 100 scans. The PLC is deterministic, so plcAt() rebuilds it exactly as it was after any scan (the
 *    power flow of every rung included) by running the same program on from the copy before it, with the same inputs;
 *  - when the test's checks went wrong: they are evaluated every 0.1 s while the test runs. A check that fails at the
 *    end is marked where it last turned from passing to failing, or at the end of the run if it never passed.
 *    Step tests (Cell 1) mark every expectation instead, at the scan where it was checked.
 *  - (step 6 Part 5c) for a program with a GSV: what each module it reads told the controller before each scan (its
 *    EntryStatus and FaultCode), so plcAt() gives the GSV the same answers on a replay.
 *  - (step 6 Part 5d) what each drive run over EtherNet/IP sent before each scan (its status bits and OutputFreq), and
 *    the drives' tags as signals.
 *  - (step 6 Part 6b) what each consumed handshake brought before each scan (Ready, RunMode, ConnectionFaulted), and
 *    the handshake tags as signals.
 * workorders.js (runSimTest, runTest) and buildcore.js (runJob) use it when called with { trace: true }.
 */
(function (root) {
  'use strict';
  const P = root.PLCF || require('./plc.js');
  const KEY_EVERY = 100;   // a copy of the PLC memory every 100 scans (1 s)
  const CHECK_EVERY = 10;  // the test's checks, every 10 scans (0.1 s)
  const DT = 10;           // ms per scan

  // A deep copy of plain data: arrays, objects, numbers, booleans, strings, null
  function deep(v) {
    if (Array.isArray(v)) return v.map(deep);
    if (v && typeof v === 'object') { const o = {}; for (const k in v) o[k] = deep(v[k]); return o; }
    return v;
  }
  // The PLC's memory: everything on it except the program and the last scan's power flow (both come back on a replay)
  const SKIP = { program: 1, state: 1 };
  function snap(plc) { const o = {}; for (const k of Object.keys(plc)) if (!SKIP[k] && typeof plc[k] !== 'function') o[k] = deep(plc[k]); return o; }

  // A fast reader for a signal (the recorder reads every signal on every scan)
  function reader(id) {
    let m;
    if ((m = /^I:0\/(\d+)$/.exec(id))) { const n = +m[1]; return p => p.I[n]; }
    if ((m = /^O:0\/(\d+)$/.exec(id))) { const n = +m[1]; return p => p.O[n]; }
    if ((m = /^B3:0\/(\d+)$/.exec(id))) { const n = +m[1]; return p => p.B[n]; }
    if ((m = /^B3:1\/(\d+)$/.exec(id))) { const n = +m[1]; return p => p.R[n]; }
    if ((m = /^B3:2\/(\d+)$/.exec(id))) { const n = +m[1]; return p => p.R2[n]; }
    if ((m = /^T4:(\d+)$/.exec(id))) { const n = +m[1]; return p => p.T[n]; }
    if ((m = /^C5:(\d+)$/.exec(id))) { const n = +m[1]; return p => p.C[n]; }
    if ((m = /^N7:(\d+)$/.exec(id))) { const n = +m[1]; return p => p.N[n] || 0; }
    if ((m = /^F8:(\d+)$/.exec(id))) { const n = +m[1]; return p => p.F[n] || 0; }
    if ((m = /^I:1\.(\d+)$/.exec(id))) { const n = +m[1]; return p => p.AI[n]; }
    if ((m = /^IR:(\d+)$/.exec(id))) { const n = +m[1]; return p => p.IR[n]; }
    if ((m = /^O:1\.(\d+)$/.exec(id))) { const n = +m[1]; return p => p.AO[n]; }
    return P.typeOf(id) === 'BOOL' ? p => p.read(id) : p => p.word(id);
  }

  // The signals the timeline shows for a program on the configured machine, in the I/O monitor's order:
  // inputs, outputs, analog (raw mA, then the scaled tag), analog outputs, then the program's own BOOL, TIMER,
  // COUNTER, DINT and REAL tags. key = the machine's transmitter drawings (logix.keyOf), for the units.
  function signals(program, key, db) {
    const T = db || P.TAGS, used = P.usedIds(program || { rungs: [] }), out = [];
    const shown = id => T[id] && (!T[id].spare || used.has(id));
    const num = a => +a.split(/[/.:]/).pop();
    const ids = Object.keys(T), pick = re => ids.filter(a => re.test(a)).sort((a, b) => num(a) - num(b));
    const add = (id, kind, group, unit) => out.push({ id, kind, group, unit: unit || '', name: P.tagOf(id, T) || id, desc: (T[id] && T[id].desc) || '' });
    pick(/^I:0\/\d+$/).forEach(a => add(a, 'bool', 'in'));
    pick(/^O:0\/\d+$/).forEach(a => add(a, 'bool', 'out'));
    pick(/^I:1\.\d+$/).forEach(a => {
      const ch = num(a), r = P.lx && P.lx.rangeOf(key, ch);
      add('IR:' + ch, 'num', 'ana', 'mA');
      add(a, 'num', 'ana', r ? r[2] : '');
      const s = out[out.length - 1]; if (r) s.range = [r[0], r[1]];
      out[out.length - 2].range = [0, 20];
    });
    pick(/^O:1\.\d+$/).forEach(a => { add(a, 'num', 'ana', '%'); out[out.length - 1].range = [0, 100]; });
    // (Part 5d) the drives on EtherNet/IP: what the program sends them, then what they send back
    const drv = ids.filter(a => P.DRV_RE && P.DRV_RE.test(a)), ord = a => { const m = P.DRV_RE.exec(a); return m[1] + (m[2] === 'O' ? '0' : '1'); };
    drv.sort((a, b) => ord(a) < ord(b) ? -1 : ord(a) > ord(b) ? 1 : 0).forEach(a => {
      if (P.isDrvWord(a)) { add(a, 'num', 'drv', '0.01 Hz'); out[out.length - 1].range = [0, 6000]; } else add(a, 'bool', 'drv');
    });
    // (Part 6b) the handshakes over EtherNet/IP: the one it consumes (with its connection status), the one it produces
    ids.filter(a => P.isHsBit && P.isHsBit(a)).forEach(a => add(a, 'bool', 'hs'));
    pick(/^B3:0\/\d+$/).filter(shown).forEach(a => add(a, 'bool', 'tag'));
    [...used].filter(a => /^B3:[12]\/\d+$/.test(a)).sort((a, b) => a.slice(0, 4).localeCompare(b.slice(0, 4)) || num(a) - num(b)).forEach(a => add(a, 'bool', 'tag'));
    pick(/^T4:\d+$/).filter(shown).forEach(a => add(a, 'timer', 'tag', 'ms'));
    pick(/^C5:\d+$/).filter(shown).forEach(a => add(a, 'counter', 'tag'));
    pick(/^(N7|F8):\d+$/).filter(shown).forEach(a => add(a, 'num', 'tag'));
    return out;
  }

  class Recorder {
    // opts: { name, seconds (how long the run will be, to size the arrays), key (transmitter drawings) }
    constructor(plc, opts) {
      opts = opts || {};
      this.name = opts.name || '';
      this.program = P.clone(plc.program);
      this.cap = Math.max(16, Math.round((opts.seconds || 10) * 1000 / DT) + 4);
      this.n = 0;
      this.sigs = signals(this.program, opts.key).map(s => Object.assign(s, { rd: reader(s.id) }));
      for (const s of this.sigs) this.alloc(s, this.cap);
      this.field = new Uint16Array(this.cap);
      this.ai = {};               // analog channel -> Float64Array of mA (only channels that ever carried current)
      this.keys = [];             // PLC memory before scan 0, 100, 200...
      this.ck = [];               // [scan, [ok, ok, ...] or null] while the test runs
      this.marks = [];            // step tests: every expectation { i, pass, text, addr }
      // (Part 5c) the modules the program's GSVs read: EntryStatus (-1: no such module) and FaultCode before each scan
      const ids = [...new Set(((this.program && this.program.rungs) || []).map(r => r.out).filter(o => o && o.op === 'GSV' && o.inst).map(o => o.inst))];
      this.mods = null;
      if (ids.length) { this.mods = {}; for (const id of ids) this.mods[id] = { e: new Int32Array(this.cap), c: new Int32Array(this.cap) }; }
      this.drv = null;            // (Part 5d) each drive's status bits (Ready 1, Active 2, Faulted 4, AtReference 8) and OutputFreq before each scan
      this.hs = null;             // (Part 6b) each consumed handshake before each scan: Ready 1, RunMode 2, ConnectionFaulted 4
    }
    alloc(s, cap) {
      const B = s.kind === 'bool', old = s.v, oldD = s.d;
      s.v = B ? new Uint8Array(cap) : new Float32Array(cap);
      if (s.kind === 'timer' || s.kind === 'counter') s.d = new Uint8Array(cap);
      if (old) { s.v.set(old); if (oldD) s.d.set(oldD); }
    }
    grow() {
      const cap = this.cap * 2;
      for (const s of this.sigs) this.alloc(s, cap);
      const f = new Uint16Array(cap); f.set(this.field); this.field = f;
      for (const ch in this.ai) { const a = new Float64Array(cap); a.set(this.ai[ch]); this.ai[ch] = a; }
      if (this.mods) for (const id in this.mods) { const m = this.mods[id], e = new Int32Array(cap), c = new Int32Array(cap); e.set(m.e); c.set(m.c); m.e = e; m.c = c; }
      if (this.drv) for (const id in this.drv) { const d = this.drv[id], b = new Uint8Array(cap), f = new Int32Array(cap); b.set(d.b); f.set(d.f); d.b = b; d.f = f; }
      if (this.hs) for (const id in this.hs) { const b = new Uint8Array(cap); b.set(this.hs[id]); this.hs[id] = b; }
      this.cap = cap;
    }
    // Right before plc.scan(): what the field gives the PLC, and every 100 scans a copy of its memory
    before(plc) {
      const n = this.n;
      if (n >= this.cap) this.grow();
      if (n % KEY_EVERY === 0) this.keys.push(snap(plc));
      let f = 0; for (let k = 0; k < 16; k++) if (plc.field[k]) f |= 1 << k;
      this.field[n] = f;
      for (let ch = 0; ch < plc.fieldAI.length; ch++) {
        const v = plc.fieldAI[ch];
        if (v || this.ai[ch]) { if (!this.ai[ch]) this.ai[ch] = new Float64Array(this.cap); this.ai[ch][n] = v; }
      }
      if (this.mods) for (const id in this.mods) {
        const st = plc.modules ? plc.modules(id) : P.MOD_OK, m = this.mods[id];
        m.e[n] = st ? st.entry : -1; m.c[n] = st ? (st.code || 0) : 0;
      }
      for (const id in plc.fieldD || {}) {
        if (!this.drv) this.drv = {};
        if (!this.drv[id]) this.drv[id] = { b: new Uint8Array(this.cap), f: new Int32Array(this.cap) };
        const x = plc.fieldD[id], d = this.drv[id];
        d.b[n] = (x.Ready ? 1 : 0) | (x.Active ? 2 : 0) | (x.Faulted ? 4 : 0) | (x.AtReference ? 8 : 0); d.f[n] = x.OutputFreq | 0;
      }
      for (const id in plc.fieldH || {}) {
        if (!this.hs) this.hs = {};
        if (!this.hs[id]) this.hs[id] = new Uint8Array(this.cap);
        const x = plc.fieldH[id]; this.hs[id][n] = (x.ready ? 1 : 0) | (x.run ? 2 : 0) | (x.faulted ? 4 : 0);
      }
    }
    // Right after plc.scan(): every signal's value
    after(plc) {
      const n = this.n;
      for (const s of this.sigs) {
        const x = s.rd(plc);
        if (s.kind === 'bool') s.v[n] = x ? 1 : 0;
        else if (s.kind === 'timer' || s.kind === 'counter') { s.v[n] = x ? x.acc : 0; s.d[n] = x && x.dn ? 1 : 0; if (x && x.pre > (s.pre || 0)) s.pre = x.pre; }
        else s.v[n] = +x || 0;
      }
      this.n = n + 1;
    }
    // Every 0.1 s: how the test's checks stand now (fn returns the checks list; it may throw early in a run)
    check(fn) {
      if ((this.n % CHECK_EVERY) !== 0) return;
      let ok = null;
      try { ok = fn().map(c => !!c[0]); } catch (e) { ok = null; }
      this.ck.push([this.n - 1, ok]);
    }
    // Step tests: an expectation, checked now
    mark(pass, text, addr) { this.marks.push({ i: Math.max(0, this.n - 1), pass: !!pass, text: text || '', addr: addr || '' }); }

    // The run's record. failed = index of the check that failed at the end (-1: none), text = its message.
    end(failed, text) {
      const n = this.n, cut = a => a.subarray(0, n);
      const sigs = this.sigs.map(s => {
        const o = { id: s.id, kind: s.kind, group: s.group, name: s.name, desc: s.desc, unit: s.unit, v: cut(s.v) };
        if (s.d) o.d = cut(s.d);
        if (s.pre !== undefined) o.pre = s.pre;
        if (s.range) o.range = s.range;
        let lo = Infinity, hi = -Infinity, changed = false;
        for (let i = 0; i < n; i++) { const x = o.v[i]; if (x < lo) lo = x; if (x > hi) hi = x; if (i && x !== o.v[i - 1]) changed = true; }
        if (o.d) for (let i = 1; i < n && !changed; i++) if (o.d[i] !== o.d[i - 1]) changed = true;
        o.min = n ? lo : 0; o.max = n ? hi : 0; o.changed = changed;
        return o;
      });
      const ai = {}; for (const ch in this.ai) ai[ch] = cut(this.ai[ch]);
      const run = { name: this.name, n, dt: DT, program: this.program, sigs, field: cut(this.field), ai, keys: this.keys, marks: this.marks, fail: null };
      if (this.mods) { run.mods = {}; for (const id in this.mods) run.mods[id] = { e: cut(this.mods[id].e), c: cut(this.mods[id].c) }; }
      if (this.drv) { run.drv = {}; for (const id in this.drv) run.drv[id] = { b: cut(this.drv[id].b), f: cut(this.drv[id].f) }; }
      if (this.hs) { run.hs = {}; for (const id in this.hs) run.hs[id] = cut(this.hs[id]); }
      const bad = this.marks.find(k => !k.pass);
      if (bad) run.fail = { i: bad.i, text: bad.text, how: 'step', addr: bad.addr };
      else if (failed >= 0) {
        // where did it last turn from passing to failing?
        let at = -1, prev = null;
        for (const [i, ok] of this.ck) {
          if (!ok || ok[failed] === undefined) continue;
          if (prev === true && ok[failed] === false) at = i;
          prev = ok[failed];
        }
        run.fail = at >= 0 ? { i: at, text: text || '', how: 'broke' } : { i: Math.max(0, n - 1), text: text || '', how: 'end' };
      }
      return run;
    }
  }

  // Put the recorded field inputs of scan s into a PLC
  function feed(plc, run, s) {
    const f = run.field[s];
    for (let k = 0; k < 16; k++) plc.field[k] = !!((f >> k) & 1);
    for (let ch = 0; ch < plc.fieldAI.length; ch++) plc.fieldAI[ch] = run.ai[ch] ? run.ai[ch][s] : 0;
    if (run.drv) for (const id in run.drv) { const b = run.drv[id].b[s]; plc.fieldD[id] = { Ready: !!(b & 1), Active: !!(b & 2), Faulted: !!(b & 4), AtReference: !!(b & 8), OutputFreq: run.drv[id].f[s] }; }
    if (run.hs) for (const id in run.hs) { const b = run.hs[id][s]; plc.fieldH[id] = { ready: !!(b & 1), run: !!(b & 2), faulted: !!(b & 4) }; }
  }
  // The PLC exactly as it was right after scan i of a recorded run (the returned PLC is reused by the next call)
  const CACHE = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  function plcAt(run, i) {
    if (!run.n) return null;
    i = Math.max(0, Math.min(run.n - 1, Math.round(i)));
    let c = CACHE && CACHE.get(run);
    if (!c) {
      const plc = new P.PLC(); plc.load(run.program); c = { plc, at: -1, s: 0 }; if (CACHE) CACHE.set(run, c);
      // (Part 5c) a GSV gets what its module told the controller before that scan
      if (run.mods) plc.modules = id => { const m = run.mods[id]; if (!m) return P.MOD_OK; const e = m.e[c.s]; return e < 0 ? null : { entry: e, code: m.c[c.s] }; };
    }
    const k = Math.floor(i / KEY_EVERY) * KEY_EVERY;
    let from;
    if (c.at >= k && c.at <= i) from = c.at + 1;           // already in this second: keep scanning forward
    else { Object.assign(c.plc, deep(run.keys[k / KEY_EVERY])); from = k; }
    for (let s = from; s <= i; s++) { feed(c.plc, run, s); c.s = s; c.plc.scan(DT); }
    c.at = i;
    return c.plc;
  }

  // A signal's value after scan i, as the timeline prints it
  function valueText(s, i) {
    if (i < 0 || i >= s.v.length) return '';
    const x = s.v[i];
    if (s.kind === 'bool') return x ? '1' : '0';
    if (s.kind === 'timer') return `${Math.round(x)} ms${s.d[i] ? ' DN' : ''}`;
    if (s.kind === 'counter') return `${x}${s.d[i] ? ' DN' : ''}`;
    const v = P.lx ? P.lx.fmt(x, s.id) : String(x);
    return s.unit ? v + ' ' + s.unit : v;
  }

  const trace = { KEY_EVERY, CHECK_EVERY, DT, signals, Recorder, recorder: (plc, opts) => new Recorder(plc, opts), plcAt, valueText, reader, snap };
  if (typeof module !== 'undefined' && module.exports) module.exports = { trace };
  else root.PLCF = Object.assign(root.PLCF || {}, { trace });
})(typeof window !== 'undefined' ? window : globalThis);
