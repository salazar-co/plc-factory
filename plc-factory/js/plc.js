/* PLC Factory - PLC engine.
 * Pure logic: no DOM, no rendering. Runs in a browser (window.PLCF) or Node (module.exports).
 * The program format is documented in ../FORMAT.md so it can be reimplemented in another
 * engine (Unreal, Godot, ...) and the same JSON programs reused.
 */
(function (root) {
  'use strict';

  const COLS = 6;          // contact columns per rung
  const MAX_ROWS = 4;      // main row + up to 3 branch rows
  const NUM_T = 4, NUM_C = 4, NUM_B = 8;

  // Tag database and address lists for the machine the editor is connected to.
  // configure() swaps them in place so other modules can keep references to these objects.
  const TAGS = {};
  const CONTACT_ADDRS = [], BIT_OUT_ADDRS = [], TIMER_ADDRS = [], COUNTER_ADDRS = [], WORD_ADDRS = [], SHIFT_ADDRS = [], AO_ADDRS = [];
  const CMP_OPS = { GRT: '>', LES: '<', GEQ: '≥', LEQ: '≤', EQU: '=', NEQ: '≠' };
  function configure(io) {
    for (const k in TAGS) delete TAGS[k];
    Object.assign(TAGS, io);
    for (let i = 0; i < NUM_B; i++) if (!TAGS['B3:0/' + i]) TAGS['B3:0/' + i] = { tag: 'B' + i, desc: 'Internal bit' };
    const keys = Object.keys(io);
    const ins = keys.filter(k => k.startsWith('I:0')), outs = keys.filter(k => k.startsWith('O:0'));
    [CONTACT_ADDRS, BIT_OUT_ADDRS, TIMER_ADDRS, COUNTER_ADDRS, WORD_ADDRS, SHIFT_ADDRS, AO_ADDRS].forEach(a => a.length = 0);
    keys.filter(k => /^I:1\./.test(k)).forEach(a => WORD_ADDRS.push(a));
    keys.filter(k => /^O:1\./.test(k)).forEach(a => { AO_ADDRS.push(a); WORD_ADDRS.push(a); }); // analog outputs (MOV writes them; compares can read them back)
    ins.forEach(a => CONTACT_ADDRS.push(a));
    outs.forEach(a => { CONTACT_ADDRS.push(a); BIT_OUT_ADDRS.push(a); });
    for (let i = 0; i < NUM_B; i++) { CONTACT_ADDRS.push('B3:0/' + i); BIT_OUT_ADDRS.push('B3:0/' + i); }
    for (let i = 0; i < NUM_T; i++) { TIMER_ADDRS.push('T4:' + i); ['DN', 'TT', 'EN'].forEach(b => CONTACT_ADDRS.push('T4:' + i + '/' + b)); }
    for (let i = 0; i < NUM_C; i++) { COUNTER_ADDRS.push('C5:' + i); ['DN', 'CU'].forEach(b => CONTACT_ADDRS.push('C5:' + i + '/' + b)); }
    // Machines that track product have a shift register word, B3:1 (bits B3:1/0 to B3:1/15)
    if (keys.some(k => /^B3:1/.test(k))) {
      SHIFT_ADDRS.push('B3:1');
      for (let i = 0; i < 16; i++) { const a = 'B3:1/' + i; if (!TAGS[a]) TAGS[a] = { tag: 'SR' + i, desc: 'Shift register bit ' + i }; CONTACT_ADDRS.push(a); BIT_OUT_ADDRS.push(a); }
    }
  }

  // Cell 1 I/O map (default). Descriptions are what a tech would see on the drawings.
  const CELL1_IO = {
    'I:0/0': { tag: 'START_PB', desc: 'Start pushbutton, green, wired NO' },
    'I:0/1': { tag: 'STOP_PB', desc: 'Stop pushbutton, red, wired NC (ON when not pressed)' },
    'I:0/2': { tag: 'PE1', desc: 'End-of-line photo-eye, ON when a box blocks the beam' },
    'I:0/3': { tag: 'OL_OK', desc: 'Motor overload aux contact, NC (ON when healthy)' },
    'I:0/15': { tag: 'SAFETY_OK', desc: 'Safety relay SR1 auxiliary output Y32, ON when the safety circuit is made (E-stop out, reset done)' },
    'O:0/0': { tag: 'M1_RUN', desc: 'Conveyor motor contactor K1 coil' },
    'O:0/1': { tag: 'LT_GREEN', desc: 'Stack light green: running' },
    'O:0/2': { tag: 'LT_AMBER', desc: 'Stack light amber: waiting' },
    'O:0/3': { tag: 'LT_RED', desc: 'Stack light red: fault' },
    'B3:0/0': { tag: 'RUN', desc: 'Line in run mode' }
  };
  configure(CELL1_IO);

  const OUT_OPS = {
    OTE: { name: 'Output energize', addrs: BIT_OUT_ADDRS },
    OTL: { name: 'Output latch', addrs: BIT_OUT_ADDRS },
    OTU: { name: 'Output unlatch', addrs: BIT_OUT_ADDRS },
    TON: { name: 'Timer on-delay', addrs: TIMER_ADDRS, pre: 2000, unit: 'ms' },
    TOF: { name: 'Timer off-delay', addrs: TIMER_ADDRS, pre: 2000, unit: 'ms' },
    CTU: { name: 'Count up', addrs: COUNTER_ADDRS, pre: 5, unit: 'counts' },
    RES: { name: 'Reset timer/counter', addrs: TIMER_ADDRS.concat(COUNTER_ADDRS) },
    BSL: { name: 'Bit shift left', addrs: SHIFT_ADDRS, pre: 8, unit: 'bits', src: true },
    MOV: { name: 'Move a number to an analog output', addrs: AO_ADDRS, pre: 50, unit: '%', zero: true },
    PID: { name: 'PID control loop', addrs: AO_ADDRS, pre: 50, unit: 'setpoint', pid: true }
  };

  function tagOf(addr) { return TAGS[addr] ? TAGS[addr].tag : ''; }

  function newRow() { return new Array(COLS).fill(null); }
  function newRung() { return { comment: '', rows: [newRow()], links: [], out: { op: 'OTE', addr: 'O:0/0', pre: 0 } }; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  // Make sure links has one array per row pair, each COLS+1 long.
  function normalizeRung(r) {
    while (r.links.length < r.rows.length - 1) r.links.push(new Array(COLS + 1).fill(false));
    r.links.length = Math.max(0, r.rows.length - 1);
    return r;
  }

  class PLC {
    constructor() {
      this.program = { version: 1, rungs: [] };
      this.mode = 'RUN';
      this.field = new Array(16).fill(false); // physical input terminals, set by the machine
      this.fieldAI = new Array(8).fill(0);     // analog input module values (engineering units)
      this.clearMemory();
    }

    clearMemory() {
      this.I = new Array(16).fill(false);
      this.AI = new Array(8).fill(0);
      this.O = new Array(16).fill(false);
      this.B = new Array(16).fill(false);
      this.R = new Array(16).fill(false); this.bslPrev = {}; this.AO = new Array(8).fill(0); this.pidI = {};
      this.T = []; for (let i = 0; i < NUM_T; i++) this.T.push({ pre: 0, acc: 0, en: false, tt: false, dn: false });
      this.C = []; for (let i = 0; i < NUM_C; i++) this.C.push({ pre: 0, acc: 0, cu: false, dn: false });
      this.scans = 0;
      this.state = []; // per-rung power flow from the last scan, for the online view
      this.forces = {}; // addr -> true/false. Forced inputs override the field; forced outputs override the logic at the output terminals.
      this.Oout = new Array(16).fill(false); // what the output terminals actually drive (logic + forces)
    }

    load(program) {
      this.program = clone(program);
      this.program.rungs.forEach(normalizeRung);
      this.clearMemory();
    }

    force(addr, v) { if (v === null || v === undefined) delete this.forces[addr]; else this.forces[addr] = !!v; this.applyForces(true); }
    clearForces() { this.forces = {}; this.applyForces(true); }
    hasForces() { return Object.keys(this.forces).length > 0; }
    applyForces(outputsOnly) {
      let m;
      for (const a in this.forces) if (!outputsOnly && (m = /^I:0\/(\d+)$/.exec(a))) this.I[+m[1]] = this.forces[a];
      for (let i = 0; i < 16; i++) this.Oout[i] = this.O[i];
      for (const a in this.forces) if ((m = /^O:0\/(\d+)$/.exec(a))) this.Oout[+m[1]] = this.forces[a];
    }
    // The output terminals (what the machine sees): logic outputs with forces applied.
    out() { return this.Oout; }

    setInputs(arr) { for (let i = 0; i < arr.length; i++) this.field[i] = !!arr[i]; }
    setAnalog(arr) { for (let i = 0; i < arr.length; i++) this.fieldAI[i] = +arr[i] || 0; }
    word(addr) {
      let m;
      if ((m = /^I:1\.(\d+)$/.exec(addr))) return this.AI[+m[1]];
      if ((m = /^O:1\.(\d+)$/.exec(addr))) return this.AO[+m[1]];
      if ((m = /^T4:(\d+)\.ACC$/.exec(addr))) return this.T[+m[1]] ? this.T[+m[1]].acc : 0;
      if ((m = /^C5:(\d+)\.ACC$/.exec(addr))) return this.C[+m[1]] ? this.C[+m[1]].acc : 0;
      return 0;
    }

    read(addr) {
      let m;
      if ((m = /^I:0\/(\d+)$/.exec(addr))) return this.I[+m[1]];
      if ((m = /^O:0\/(\d+)$/.exec(addr))) return this.O[+m[1]];
      if ((m = /^B3:0\/(\d+)$/.exec(addr))) return this.B[+m[1]];
      if ((m = /^B3:1\/(\d+)$/.exec(addr))) return this.R[+m[1]];
      if ((m = /^T4:(\d+)\/(EN|TT|DN)$/.exec(addr))) { const t = this.T[+m[1]]; return t ? t[m[2].toLowerCase()] : false; }
      if ((m = /^C5:(\d+)\/(CU|DN)$/.exec(addr))) { const c = this.C[+m[1]]; return c ? c[m[2].toLowerCase()] : false; }
      return false;
    }

    write(addr, v) {
      let m;
      if ((m = /^O:0\/(\d+)$/.exec(addr))) this.O[+m[1]] = v;
      else if ((m = /^B3:0\/(\d+)$/.exec(addr))) this.B[+m[1]] = v;
      else if ((m = /^B3:1\/(\d+)$/.exec(addr))) this.R[+m[1]] = v;
    }

    // One full scan: read inputs -> solve logic top to bottom -> outputs are then read by the machine.
    scan(dtMs) {
      for (let i = 0; i < 16; i++) this.I[i] = this.field[i];
      for (let i = 0; i < 8; i++) this.AI[i] = this.fieldAI[i];
      this.applyForces(false);
      if (this.mode !== 'RUN') { this.O.fill(false); this.state = []; this.scans++; this.applyForces(true); return; }
      const rungs = this.program.rungs;
      this.state = new Array(rungs.length);
      for (let i = 0; i < rungs.length; i++) this.state[i] = this.solveRung(rungs[i], dtMs);
      this.scans++; this.stepIdx = 0; this.applyForces(true);
    }

    // Slow motion: solve one rung. Inputs are read when a scan starts (rung 0).
    // Returns { solved, done }: done means the scan finished and outputs can be written.
    stepRung(dtMs) {
      if (this.mode !== 'RUN') return null;
      const rungs = this.program.rungs, i = this.stepIdx || 0;
      if (i === 0) {
        for (let j = 0; j < 16; j++) this.I[j] = this.field[j];
        for (let j = 0; j < 8; j++) this.AI[j] = this.fieldAI[j];
        this.applyForces(false);
        this.state = new Array(rungs.length);
      }
      if (i < rungs.length) this.state[i] = this.solveRung(rungs[i], dtMs);
      this.stepIdx = i + 1;
      if (this.stepIdx >= rungs.length) { this.stepIdx = 0; this.scans++; this.applyForces(true); return { solved: i, done: true }; }
      return { solved: i, done: false };
    }

    solveRung(r, dt) {
      const R = r.rows.length;
      let n = new Array(R).fill(false);
      n[0] = true; // left rail
      const powerIn = [], truth = [], linkPow = [];
      const applyLinks = (b) => {
        let i = 0;
        while (i < R) {
          let j = i;
          while (j < R - 1 && r.links[j] && r.links[j][b]) j++;
          if (j > i) {
            let v = false; for (let k = i; k <= j; k++) v = v || n[k];
            for (let k = i; k <= j; k++) n[k] = v;
            for (let k = i; k < j; k++) linkPow.push([k, b, v]);
          }
          i = j + 1;
        }
      };
      applyLinks(0);
      for (let c = 0; c < COLS; c++) {
        const next = new Array(R).fill(false);
        for (let row = 0; row < R; row++) {
          const cell = r.rows[row][c];
          (powerIn[row] = powerIn[row] || [])[c] = n[row];
          let pass, t = null;
          if (!cell) pass = row === 0;                 // empty main-row cell is a straight wire
          else if (cell.op === 'WIRE') pass = true;
          else if (cell.op === 'XIC') pass = t = !!this.read(cell.addr);
          else if (cell.op === 'XIO') pass = t = !this.read(cell.addr);
          else if (CMP_OPS[cell.op]) pass = t = compare(cell.op, this.word(cell.addr), +cell.k);
          else pass = false;
          (truth[row] = truth[row] || [])[c] = t;
          next[row] = n[row] && pass;
        }
        n = next;
        applyLinks(c + 1);
      }
      const rungIn = n[0];
      this.execOut(r.out, rungIn, dt);
      return { powerIn, truth, linkPow, out: rungIn };
    }

    execOut(o, on, dt) {
      if (!o || !o.addr) return;
      let m;
      switch (o.op) {
        case 'OTE': this.write(o.addr, on); break;
        case 'OTL': if (on) this.write(o.addr, true); break;
        case 'OTU': if (on) this.write(o.addr, false); break;
        case 'TON': {
          const t = this.timer(o.addr); if (!t) break; t.pre = o.pre | 0;
          if (on) { t.en = true; if (!t.dn) { t.acc += dt; if (t.acc >= t.pre) { t.acc = t.pre; t.dn = true; } } t.tt = !t.dn; }
          else { t.en = t.tt = t.dn = false; t.acc = 0; }
          break;
        }
        case 'TOF': {
          const t = this.timer(o.addr); if (!t) break; t.pre = o.pre | 0;
          if (on) { t.en = true; t.dn = true; t.tt = false; t.acc = 0; }
          else { t.en = false; if (t.dn) { t.tt = true; t.acc += dt; if (t.acc >= t.pre) { t.acc = t.pre; t.dn = false; t.tt = false; } } }
          break;
        }
        case 'CTU': {
          const c = this.counter(o.addr); if (!c) break; c.pre = o.pre | 0;
          if (on && !c.cu) c.acc++;           // counts the false->true transition only
          c.cu = on; c.dn = c.acc >= c.pre;
          break;
        }
        case 'BSL': {
          // On each false->true of the rung: every bit moves up one (bit 0 -> 1 ...), the source bit goes into bit 0
          const was = !!this.bslPrev[o.addr]; this.bslPrev[o.addr] = on;
          if (on && !was && o.addr === 'B3:1') { const n = Math.max(1, Math.min(16, o.pre | 0)); for (let i = n - 1; i > 0; i--) this.R[i] = this.R[i - 1]; this.R[0] = !!this.read(o.src); }
          break;
        }
        case 'PID': {
          // Output (0-100 %) = Kp x error + integral; error = setpoint - PV. Rung false: loop off, output 0.
          const mm = /^O:1\.(\d+)$/.exec(o.addr); if (!mm) break;
          if (!on) { this.pidI[o.addr] = 0; this.AO[+mm[1]] = 0; break; }
          const e = (+o.pre || 0) - this.word(o.src), kp = +o.kp || 0, ki = +o.ki || 0;
          let I = (this.pidI[o.addr] || 0) + ki * e * dt / 1000; I = Math.max(-100, Math.min(100, I));
          const u = kp * e + I; if (u > 100 && e > 0 || u < 0 && e < 0) I = this.pidI[o.addr] || 0; // anti-windup
          this.pidI[o.addr] = I; this.AO[+mm[1]] = Math.round(Math.max(0, Math.min(100, kp * e + I)) * 10) / 10;
          break;
        }
        case 'MOV': { const mm = /^O:1\.(\d+)$/.exec(o.addr); if (on && mm) this.AO[+mm[1]] = +o.pre || 0; break; }
        case 'RES': {
          if (!on) break;
          if ((m = /^T4:(\d+)$/.exec(o.addr))) { const t = this.T[+m[1]]; t.acc = 0; t.dn = t.tt = false; }
          if ((m = /^C5:(\d+)$/.exec(o.addr))) { const c = this.C[+m[1]]; c.acc = 0; c.dn = false; }
          break;
        }
      }
    }
    timer(a) { const m = /^T4:(\d+)$/.exec(a); return m ? this.T[+m[1]] : null; }
    counter(a) { const m = /^C5:(\d+)$/.exec(a); return m ? this.C[+m[1]] : null; }
  }

  function compare(op, a, b) {
    switch (op) { case 'GRT': return a > b; case 'LES': return a < b; case 'GEQ': return a >= b; case 'LEQ': return a <= b; case 'EQU': return a === b; case 'NEQ': return a !== b; }
    return false;
  }

  // Checks a tech's program the way a real editor's "verify" does.
  function verify(program) {
    const warn = [], seen = {};
    program.rungs.forEach((r, i) => {
      const o = r.out;
      if (o.op === 'OTE') {
        if (seen[o.addr] !== undefined) warn.push(`Rung ${seen[o.addr]} and rung ${i} both use OTE on ${o.addr} (${tagOf(o.addr)}). Only the last one wins each scan.`);
        else seen[o.addr] = i;
      }
      if (o.op === 'PID' && !o.src) warn.push(`Rung ${i}: PID needs a process value (PV), an analog input.`);
      if (o.op === 'PID' && !(+o.kp > 0) && !(+o.ki > 0)) warn.push(`Rung ${i}: PID has no gain (Kp and Ki are 0), so it does nothing.`);
      if (o.op === 'BSL' && !o.src) warn.push(`Rung ${i}: BSL needs a source bit (the bit that goes into bit 0).`);
      if ((o.op === 'TON' || o.op === 'TOF' || o.op === 'CTU' || o.op === 'BSL') && !(o.pre > 0)) warn.push(`Rung ${i}: ${o.op} ${o.addr} has no preset.`);
      r.rows.forEach((row, ri) => row.forEach(cell => {
        if (cell && (cell.op === 'XIC' || cell.op === 'XIO') && !CONTACT_ADDRS.includes(cell.addr)) warn.push(`Rung ${i}: contact with no valid address.`);
        if (cell && CMP_OPS[cell.op] && !WORD_ADDRS.includes(cell.addr)) warn.push(`Rung ${i}: ${cell.op} needs an analog input this machine has.`);
      }));
    });
    return warn;
  }

  const api = { PLC, COLS, MAX_ROWS, TAGS, configure, CELL1_IO, CMP_OPS, WORD_ADDRS, CONTACT_ADDRS, SHIFT_ADDRS, AO_ADDRS, OUT_OPS, newRung, newRow, normalizeRung, clone, tagOf, verify };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PLCF = Object.assign(root.PLCF || {}, api);
})(typeof window !== 'undefined' ? window : globalThis);
