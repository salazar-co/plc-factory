/* PLC Factory - PLC engine, Studio 5000 (Logix) style.
 * Pure logic: no DOM, no rendering. Runs in a browser (window.PLCF) or Node (module.exports).
 * The program format is documented in ../FORMAT.md so it can be reimplemented in another
 * engine (Unreal, Godot, ...) and the same JSON programs reused.
 *
 * Every machine has a CompactLogix 5380 with local 5069 I/O. The player only ever sees tags and Logix addresses.
 * Inside, a program keeps short internal operand ids (the first version's ids, so old saves stay valid):
 *   I:0/n   BOOL alias tag of Local:1:I.Pt{nn}.Data (5069-IB16)     O:0/n  BOOL alias tag of Local:2:O.Pt{nn}.Data (5069-OB16)
 *   IR:n    REAL alias tag (name_RAW) of Local:3:I.Ch{nn}.Data, mA from the transmitter (5069-IF8, 4-20 mA)
 *   I:1.n   REAL tag: the scaled value (°C, kg, %...) that the program works out from IR:n with a CPT
 *   O:1.n   REAL alias tag of Local:4:O.Ch{nn}.Data, % (5069-OF4, scaled 0-100 % in its configuration)
 *   B3:0/n  BOOL tags            B3:1  DINT TRACK (shift register), B3:1/n = TRACK.n
 *   B3:2    DINT TRACK2 (a second shift register, step 6 Part 6f: the two-way sorter), B3:2/n = TRACK2.n
 *   T4:n    TIMER TMRn (.PRE .ACC in ms, .EN .TT .DN)       C5:n  COUNTER CTRn (.PRE .ACC .CU .CD .DN)
 *   N7:n    DINT tags Nn          F8:n  REAL tags Fn
 * js/logix.js turns any text that still has an internal id in it into tags and Logix addresses.
 */
(function (root) {
  'use strict';

  const COLS = 6;          // instruction columns per rung
  const MAX_ROWS = 4;      // main row + up to 3 branch rows
  const NUM_T = 8, NUM_C = 8, NUM_B = 16, NUM_N = 8, NUM_F = 8;
  const pad2 = n => String(n).padStart(2, '0');

  // Tag database and operand lists for the machine the editor is connected to.
  // configure() swaps them in place so other modules can keep references to these objects.
  const TAGS = {};
  const NAMES = {}; // upper-case tag name -> internal id
  const CONTACT_ADDRS = [], BIT_OUT_ADDRS = [], TIMER_ADDRS = [], COUNTER_ADDRS = [], WORD_ADDRS = [], SHIFT_ADDRS = [], AO_ADDRS = [],
    DEST_ADDRS = [], ONS_ADDRS = [], GSV_ADDRS = [];
  // (step 6 Part 5c) the modules in this controller's I/O tree that a GSV can read: the network modules its points are
  // on (VB1, RIO1), from the I/O map's net field
  const MODULES = [];
  // GSV Module: what a module object answers. EntryStatus: only bits 12-15 count (16#4000 Running, 16#1000 Faulted,
  // 16#3000 Connecting); FaultCode: 0 while the connection runs, else the code (16#0203 Connection timed out ...)
  const GSV_ATTRS = { EntryStatus: 'the connection\'s state: 16#4000 Running, 16#1000 Faulted, 16#3000 Connecting', FaultCode: 'the connection\'s fault: 0 while it runs, 16#0203 when it timed out' };
  const MOD_OK = { entry: 0x4000, code: 0 };
  // (step 6 Part 5d) PowerFlex 525 drives run over EtherNet/IP: each drive's module-defined tags, named as in its
  // profile. Out: the Logic Command bits Start (1), Stop (0) and ClearFaults (3), and FreqCommand; in: the Logic Status
  // bits Ready (0), Active (1), Faulted (7) and AtReference (8), and OutputFreq. Frequencies are INTs in hundredths of a
  // hertz: 6000 is 60.00 Hz. The internal id is the tag itself (VFD1:O.Start).
  const DRV_O_BITS = ['Start', 'Stop', 'ClearFaults'], DRV_I_BITS = ['Ready', 'Active', 'Faulted', 'AtReference'];
  const DRV_RE = /^(VFD\d):([IO])\.(\w+)$/;
  const isDrvBit = id => { const m = DRV_RE.exec(id || ''); return !!m && (m[2] === 'O' ? DRV_O_BITS : DRV_I_BITS).includes(m[3]); };
  const isDrvWord = id => { const m = DRV_RE.exec(id || ''); return !!m && (m[2] === 'O' ? m[3] === 'FreqCommand' : m[3] === 'OutputFreq'); };
  // the drives this controller runs over EtherNet/IP (from the I/O map's drv field)
  const DRIVES = [];
  // (step 6 Part 6b) your line links over EtherNet/IP: each controller produces its handshake for the machine before it
  // and consumes the next machine's, both called <Name>_HS: a HANDSHAKE (a UDT: ConnectionStatus, a CONNECTION_STATUS,
  // first, then Ready) or a plain DINT (bit 0 is ready, and no connection status). The internal id is the tag itself
  // (Capper_HS.Ready, Capper_HS.ConnectionStatus.RunMode, Capper_HS.0). A consumed tag is only read here: the network
  // writes it. HS lists this controller's: [{ name, dir: 'prod' | 'cons', type: 'HANDSHAKE' | 'DINT', from }]
  const HS_RE = /^([A-Z][A-Za-z]*_HS)\.(Ready|0|ConnectionStatus\.RunMode|ConnectionStatus\.ConnectionFaulted)$/;
  const isHsBit = id => HS_RE.test(id || '');
  const HS = [];
  // INT: what Logix keeps of a bigger number (the low 16 bits)
  const toInt = v => { const x = Math.round(+v || 0); return ((x & 0xFFFF) ^ 0x8000) - 0x8000; };
  const CMP_OPS = { GRT: '>', LES: '<', GEQ: '≥', LEQ: '≤', EQU: '=', NEQ: '≠' };

  // ---------- Logix addresses and data types ----------
  function logixAddr(id) {
    let m;
    if ((m = /^I:0\/(\d+)$/.exec(id))) return `Local:1:I.Pt${pad2(m[1])}.Data`;
    if ((m = /^O:0\/(\d+)$/.exec(id))) return `Local:2:O.Pt${pad2(m[1])}.Data`;
    if ((m = /^IR:(\d+)$/.exec(id))) return `Local:3:I.Ch${pad2(m[1])}.Data`;
    if ((m = /^O:1\.(\d+)$/.exec(id))) return `Local:4:O.Ch${pad2(m[1])}.Data`;
    return '';
  }
  function fromLogix(s) {
    const m = /^Local:([1-4]):([IO])\.(Pt|Ch)(\d+)(\.Data)?$/i.exec(s); if (!m) return '';
    const n = +m[4];
    return { 1: 'I:0/' + n, 2: 'O:0/' + n, 3: 'IR:' + n, 4: 'O:1.' + n }[m[1]] || '';
  }
  function typeOf(id) {
    if (/^(I:0\/|O:0\/|B3:0\/|B3:[12]\/)\d+$/.test(id) || /^(T4|C5):\d+\/\w+$/.test(id)) return 'BOOL';
    if (/^T4:\d+$/.test(id)) return 'TIMER';
    if (/^C5:\d+$/.test(id)) return 'COUNTER';
    if (/^(N7:\d+|B3:[12]|(T4|C5):\d+\.(ACC|PRE))$/.test(id)) return 'DINT';
    if (/^(IR:\d+|I:1\.\d+|O:1\.\d+|F8:\d+)$/.test(id)) return 'REAL';
    if (isDrvBit(id)) return 'BOOL';
    if (isDrvWord(id)) return 'INT';
    if (isHsBit(id)) return 'BOOL';
    return '';
  }
  const isNumId = id => { const t = typeOf(id); return t === 'DINT' || t === 'REAL' || t === 'INT'; };
  const isIntId = id => { const t = typeOf(id); return t === 'DINT' || t === 'INT'; };
  // A number typed as a literal: '4.0' is a REAL, '4' a DINT (it matters for DIV)
  const NUM_RE = /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/;
  const isLit = x => typeof x === 'number' || (typeof x === 'string' && NUM_RE.test(x.trim()));

  // Build a tag database from a machine's I/O map (its drawings) plus the tags the player made (program.tags).
  function buildTags(io, user) {
    const T = {};
    io = io || {}; user = user || {};
    for (const a in io) {
      const e = Object.assign({}, io[a]), ty = typeOf(a);
      e.type = ty;
      const al = io[a].alias || logixAddr(a); if (al) e.alias = al; // (step 6 Part 4e) a point on your network: an alias of VB1's or RIO1's
      if (/^I:1\./.test(a)) e.scaled = true;
      T[a] = e;
      const m = /^I:1\.(\d+)$/.exec(a);
      if (m && !io['IR:' + m[1]]) T['IR:' + m[1]] = { tag: io[a].tag + '_RAW', desc: 'Raw signal from the transmitter, mA (4-20 mA). The program scales it into ' + io[a].tag + ' with a CPT.', type: 'REAL', alias: logixAddr('IR:' + m[1]), raw: true };
    }
    const spare = (id, tag, ty, desc) => { if (!T[id]) T[id] = { tag, desc, type: ty, spare: true }; };
    for (let i = 0; i < NUM_B; i++) spare('B3:0/' + i, 'B' + i, 'BOOL', 'Spare BOOL tag');
    for (let i = 0; i < NUM_T; i++) spare('T4:' + i, 'TMR' + i, 'TIMER', 'Spare TIMER tag');
    for (let i = 0; i < NUM_C; i++) spare('C5:' + i, 'CTR' + i, 'COUNTER', 'Spare COUNTER tag');
    for (let i = 0; i < NUM_N; i++) spare('N7:' + i, 'N' + i, 'DINT', 'Spare DINT tag (whole numbers)');
    for (let i = 0; i < NUM_F; i++) spare('F8:' + i, 'F' + i, 'REAL', 'Spare REAL tag (decimal numbers)');
    if (Object.keys(io).some(k => /^B3:1/.test(k))) T['B3:1'] = { tag: 'TRACK', desc: 'Shift register: one bit per product position (TRACK.0 to TRACK.15)', type: 'DINT' };
    if (Object.keys(io).some(k => /^B3:2/.test(k))) T['B3:2'] = { tag: 'TRACK2', desc: 'Second shift register: one bit per product position (TRACK2.0 to TRACK2.15)', type: 'DINT' };
    for (const id in user) {
      const u = user[id];
      if (!u || !u.tag || !T[id] || !T[id].spare) continue; // only spare tags can be made into your own
      T[id] = { tag: u.tag, desc: u.desc || '', type: T[id].type, user: true };
    }
    return T;
  }
  function namesOf(T) { const N = {}; for (const id in T) N[T[id].tag.toUpperCase()] = id; return N; }

  // The name the player sees for an internal id: a tag, a tag member (TMR0.DN) or a bit of TRACK.
  function tagOf(a, db) {
    const T = db || TAGS;
    if (!a) return '';
    if (T[a]) return T[a].tag;
    let m;
    if ((m = /^(T4|C5):(\d+)[/.](\w+)$/.exec(a))) { const b = m[1] + ':' + m[2]; return (T[b] ? T[b].tag : (m[1] === 'T4' ? 'TMR' : 'CTR') + m[2]) + '.' + m[3]; }
    if ((m = /^B3:([12])\/(\d+)$/.exec(a))) { const r = 'B3:' + m[1]; return (T[r] ? T[r].tag : m[1] === '1' ? 'TRACK' : 'TRACK2') + '.' + m[2]; }
    if ((m = /^B3:0\/(\d+)$/.exec(a))) return 'B' + m[1];
    if ((m = /^N7:(\d+)$/.exec(a))) return 'N' + m[1];
    if ((m = /^F8:(\d+)$/.exec(a))) return 'F' + m[1];
    if ((m = /^IR:(\d+)$/.exec(a))) return T['I:1.' + m[1]] ? T['I:1.' + m[1]].tag + '_RAW' : logixAddr(a);
    if (DRV_RE.test(a) || HS_RE.test(a)) return a;
    return logixAddr(a);
  }
  // Internal id for a name the player typed: a tag, a member (TMR0.DN, CTR1.ACC), TRACK.n, or a Logix address.
  function idOf(name, db) {
    const N = db ? namesOf(db) : NAMES;
    if (!name) return '';
    const s = String(name).trim(), up = s.toUpperCase();
    if (N[up]) return N[up];
    const lg = fromLogix(s); if (lg) return lg;
    const T = db || TAGS; for (const a in T) if (T[a].alias && /^(VB|RIO)\d/.test(T[a].alias) && T[a].alias.toUpperCase() === up) return a; // VB1:O.Data[0].0, RIO1:I.Data.0
    const m = /^(.+)\.(\w+)$/.exec(up); if (!m) return '';
    const base = N[m[1]], mem = m[2]; if (!base) return '';
    if (/^T4:\d+$/.test(base)) return ['DN', 'TT', 'EN'].includes(mem) ? base + '/' + mem : ['ACC', 'PRE'].includes(mem) ? base + '.' + mem : '';
    if (/^C5:\d+$/.test(base)) return ['DN', 'CU', 'CD'].includes(mem) ? base + '/' + mem : ['ACC', 'PRE'].includes(mem) ? base + '.' + mem : '';
    if ((base === 'B3:1' || base === 'B3:2') && /^\d+$/.test(mem) && +mem < 16) return base + '/' + (+mem);
    return '';
  }
  const TAG_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/;
  // Can this name be used for a new tag? Returns '' when it can, or the reason it cannot.
  function nameProblem(name, db) {
    const T = db || TAGS;
    if (!TAG_NAME_RE.test(name || '')) return 'A tag name starts with a letter and uses only letters, numbers and _ (up to 40).';
    if (/__/.test(name) || /_$/.test(name)) return 'Studio 5000 does not allow two _ in a row or a _ at the end.';
    if (namesOf(T)[name.toUpperCase()]) return 'There is already a tag called ' + name.toUpperCase() + '.';
    if (/^(B|TMR|CTR|N|F)\d+$/i.test(name)) return 'That name is kept for the spare tags. Pick a name that says what it is for.';
    return '';
  }

  function configure(io, user) {
    for (const k in TAGS) delete TAGS[k];
    Object.assign(TAGS, buildTags(io, user));
    for (const k in NAMES) delete NAMES[k];
    Object.assign(NAMES, namesOf(TAGS));
    const keys = Object.keys(io || {});
    [CONTACT_ADDRS, BIT_OUT_ADDRS, TIMER_ADDRS, COUNTER_ADDRS, WORD_ADDRS, SHIFT_ADDRS, AO_ADDRS, DEST_ADDRS, ONS_ADDRS, GSV_ADDRS, MODULES, DRIVES, HS].forEach(a => a.length = 0);
    [...new Set(keys.map(k => io[k] && io[k].net).filter(Boolean))].sort().forEach(x => MODULES.push(x));
    [...new Set(keys.map(k => io[k] && io[k].drv).filter(Boolean))].sort().forEach(x => DRIVES.push(x));
    const ins = keys.filter(k => /^I:0\//.test(k)), outs = keys.filter(k => /^O:0\//.test(k));
    const ai = keys.filter(k => /^I:1\./.test(k)), ao = keys.filter(k => /^O:1\./.test(k));
    ai.forEach(a => { WORD_ADDRS.push(a); DEST_ADDRS.push(a); });
    ai.forEach(a => WORD_ADDRS.push('IR:' + a.slice(4)));
    ao.forEach(a => { AO_ADDRS.push(a); WORD_ADDRS.push(a); DEST_ADDRS.push(a); }); // analog outputs (MOV writes them; compares can read them back)
    ins.forEach(a => CONTACT_ADDRS.push(a));
    outs.forEach(a => { CONTACT_ADDRS.push(a); BIT_OUT_ADDRS.push(a); });
    // (Part 5d) the drives' tags: their bits are contacts (the Logic Command bits are outputs too), their words numbers
    keys.filter(isDrvBit).forEach(a => { CONTACT_ADDRS.push(a); if (/:O\./.test(a)) BIT_OUT_ADDRS.push(a); });
    keys.filter(isDrvWord).forEach(a => { WORD_ADDRS.push(a); if (/:O\./.test(a)) DEST_ADDRS.push(a); });
    // (Part 6b) the handshake tags: all of them are contacts; only the one this controller produces is an output
    keys.filter(isHsBit).forEach(a => {
      const e = io[a], nm = HS_RE.exec(a)[1];
      CONTACT_ADDRS.push(a); if (e.hs === 'prod') BIT_OUT_ADDRS.push(a);
      if (!HS.some(h => h.name === nm)) HS.push({ name: nm, dir: e.hs === 'prod' ? 'prod' : 'cons', type: e.hsType || 'HANDSHAKE', from: e.hsFrom || '' });
    });
    for (let i = 0; i < NUM_B; i++) { const a = 'B3:0/' + i; CONTACT_ADDRS.push(a); BIT_OUT_ADDRS.push(a); ONS_ADDRS.push(a); }
    for (let i = 0; i < NUM_T; i++) { TIMER_ADDRS.push('T4:' + i); ['DN', 'TT', 'EN'].forEach(b => CONTACT_ADDRS.push('T4:' + i + '/' + b)); WORD_ADDRS.push('T4:' + i + '.ACC'); }
    for (let i = 0; i < NUM_C; i++) { COUNTER_ADDRS.push('C5:' + i); ['DN', 'CU', 'CD'].forEach(b => CONTACT_ADDRS.push('C5:' + i + '/' + b)); WORD_ADDRS.push('C5:' + i + '.ACC'); }
    for (let i = 0; i < NUM_N; i++) { WORD_ADDRS.push('N7:' + i); DEST_ADDRS.push('N7:' + i); GSV_ADDRS.push('N7:' + i); }
    for (let i = 0; i < NUM_F; i++) { WORD_ADDRS.push('F8:' + i); DEST_ADDRS.push('F8:' + i); }
    // Machines that track product have a shift register, the DINT TRACK (bits TRACK.0 to TRACK.15)
    for (const r of ['B3:1', 'B3:2']) if (TAGS[r]) {
      SHIFT_ADDRS.push(r);
      for (let i = 0; i < 16; i++) { const a = r + '/' + i; CONTACT_ADDRS.push(a); BIT_OUT_ADDRS.push(a); }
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

  // Output instructions (one per rung, at the right end). addrs: what the main operand can be.
  const OUT_OPS = {
    OTE: { name: 'Output Energize', addrs: BIT_OUT_ADDRS },
    OTL: { name: 'Output Latch', addrs: BIT_OUT_ADDRS },
    OTU: { name: 'Output Unlatch', addrs: BIT_OUT_ADDRS },
    TON: { name: 'Timer On Delay', addrs: TIMER_ADDRS, pre: 2000, unit: 'ms' },
    TOF: { name: 'Timer Off Delay', addrs: TIMER_ADDRS, pre: 2000, unit: 'ms' },
    RTO: { name: 'Retentive Timer On', addrs: TIMER_ADDRS, pre: 2000, unit: 'ms' },
    CTU: { name: 'Count Up', addrs: COUNTER_ADDRS, pre: 5, unit: 'counts' },
    CTD: { name: 'Count Down', addrs: COUNTER_ADDRS, pre: 5, unit: 'counts' },
    RES: { name: 'Reset', addrs: [] },
    BSL: { name: 'Bit Shift Left', addrs: SHIFT_ADDRS, pre: 8, unit: 'bits', src: true },
    MOV: { name: 'Move', addrs: DEST_ADDRS, pre: 50, zero: true, mov: true },
    ADD: { name: 'Add', addrs: DEST_ADDRS, math: '+' },
    SUB: { name: 'Subtract', addrs: DEST_ADDRS, math: '-' },
    MUL: { name: 'Multiply', addrs: DEST_ADDRS, math: '×' },
    DIV: { name: 'Divide', addrs: DEST_ADDRS, math: '÷' },
    CPT: { name: 'Compute', addrs: DEST_ADDRS, expr: true },
    PID: { name: 'PID control loop', addrs: AO_ADDRS, pre: 50, unit: 'setpoint', pid: true },
    // (step 6 Part 5c) GSV Module <inst> <attr> <dest>: a module's connection, into a DINT
    GSV: { name: 'Get System Value', addrs: GSV_ADDRS, gsv: true }
  };
  // RES clears a timer or a counter; configure() rebuilds both lists, so RES reads them live
  Object.defineProperty(OUT_OPS.RES, 'addrs', { get: () => TIMER_ADDRS.concat(COUNTER_ADDRS), enumerable: true });

  function newRow() { return new Array(COLS).fill(null); }
  function newRung() { return { comment: '', rows: [newRow()], links: [], out: { op: 'OTE', addr: 'O:0/0', pre: 0 } }; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  // Make sure links has one array per row pair, each COLS+1 long.
  function normalizeRung(r) {
    while (r.links.length < r.rows.length - 1) r.links.push(new Array(COLS + 1).fill(false));
    r.links.length = Math.max(0, r.rows.length - 1);
    return r;
  }

  // ---------- CPT expressions ----------
  // Stored with internal ids, e.g. "(IR:0 - 4.0) * 150.0 / 16.0 + 0.0"; shown and typed with tag names.
  const ID_TOKEN = /^(IR:\d+|I:1\.\d+|O:1\.\d+|N7:\d+|F8:\d+|(?:T4|C5):\d+\.(?:ACC|PRE)|B3:[12]|VFD\d:[IO]\.(?:FreqCommand|OutputFreq))/;
  const NUM_TOKEN = /^(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?/;
  const NAME_TOKEN = /^(?:Local:\d:[IO]\.(?:Pt|Ch)\d+(?:\.Data)?|VFD\d:[IO]\.\w+|[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)?)/;
  function tokens(s, byName, db) {
    const out = []; let i = 0;
    while (i < s.length) {
      const ch = s[i];
      if (/\s/.test(ch)) { i++; continue; }
      if ('+-*/()'.includes(ch)) { out.push({ t: 'op', v: ch }); i++; continue; }
      const rest = s.slice(i);
      let m = !byName && ID_TOKEN.exec(rest);
      if (m) { out.push({ t: 'id', v: m[0] }); i += m[0].length; continue; }
      if ((m = NUM_TOKEN.exec(rest))) { out.push({ t: 'num', v: m[0] }); i += m[0].length; continue; }
      if (byName && (m = NAME_TOKEN.exec(rest))) {
        const id = idOf(m[0], db);
        if (!id) return { err: `"${m[0]}" is not a tag on this machine.` };
        if (!isNumId(id)) return { err: `${m[0]} is a ${typeOf(id) || 'BOOL'}. A CPT works with numbers (DINT, INT or REAL tags).` };
        out.push({ t: 'id', v: id, name: m[0] }); i += m[0].length; continue;
      }
      return { err: `I can't read "${rest.slice(0, 12)}".` };
    }
    return { toks: out };
  }
  // Recursive descent: expr = term (+|- term)*, term = factor (*|/ factor)*, factor = -factor | (expr) | number | tag
  function parseToks(toks) {
    let p = 0;
    const peek = () => toks[p], take = () => toks[p++];
    function expr() { let a = term(); while (peek() && peek().t === 'op' && (peek().v === '+' || peek().v === '-')) { const op = take().v, b = term(); const x = a; a = op === '+' ? (P => x(P) + b(P)) : (P => x(P) - b(P)); } return a; }
    function term() { let a = factor(); while (peek() && peek().t === 'op' && (peek().v === '*' || peek().v === '/')) { const op = take().v, b = factor(); const x = a; a = op === '*' ? (P => x(P) * b(P)) : (P => x(P) / b(P)); } return a; }
    function factor() {
      const k = take();
      if (!k) throw new Error('The expression ends too soon.');
      if (k.t === 'op' && k.v === '-') { const f = factor(); return P => -f(P); }
      if (k.t === 'op' && k.v === '+') return factor();
      if (k.t === 'op' && k.v === '(') { const e = expr(); const c = take(); if (!c || c.v !== ')') throw new Error('A ( has no matching ).'); return e; }
      if (k.t === 'num') { const v = parseFloat(k.v); return () => v; }
      if (k.t === 'id') { const id = k.v; return P => P.word(id); }
      throw new Error(`"${k.v}" is in the wrong place.`);
    }
    const f = expr();
    if (p < toks.length) throw new Error(`"${toks[p].v}" is in the wrong place.`);
    return f;
  }
  const exprCache = new Map();
  function compileExpr(expr) {
    const key = String(expr || '');
    if (exprCache.has(key)) return exprCache.get(key);
    let res;
    const tk = tokens(key, false);
    if (tk.err) res = { err: tk.err };
    else if (!tk.toks.length) res = { err: 'The expression is empty.' };
    else { try { res = { fn: parseToks(tk.toks), ids: tk.toks.filter(t => t.t === 'id').map(t => t.v) }; } catch (e) { res = { err: e.message }; } }
    exprCache.set(key, res);
    return res;
  }
  // Typed with tag names -> stored form with internal ids. Returns { expr } or { err }.
  function exprFromText(text, db) {
    const tk = tokens(String(text || ''), true, db);
    if (tk.err) return { err: tk.err };
    if (!tk.toks.length) return { err: 'Type an expression, for example (TEMP_RAW - 4.0) * 150.0 / 16.0' };
    try { parseToks(tk.toks); } catch (e) { return { err: e.message }; }
    let s = '';
    tk.toks.forEach((t, i) => {
      const prev = tk.toks[i - 1];
      const unary = t.t === 'op' && (t.v === '-' || t.v === '+') && (!prev || (prev.t === 'op' && prev.v !== ')'));
      if (t.t === 'op' && '+-*/'.includes(t.v) && !unary) s += ' ' + t.v + ' ';
      else s += t.v;
    });
    return { expr: s.replace(/\s+/g, ' ').trim() };
  }
  // Stored form -> what the player sees (tag names)
  const ID_ALL = new RegExp(ID_TOKEN.source.slice(1), 'g');
  function exprText(expr, db) { return String(expr || '').replace(ID_ALL, id => tagOf(id, db)); }

  // REAL -> DINT the way Logix does it: round to nearest, .5 to the even number
  function toDint(v) {
    if (!isFinite(v)) return 0;
    const f = Math.floor(v), d = v - f;
    const r = d > 0.5 ? f + 1 : d < 0.5 ? f : (f % 2 === 0 ? f : f + 1);
    return Math.max(-2147483648, Math.min(2147483647, r));
  }

  // A REAL holds about 7 significant digits (32-bit float). Keeping 7 also means (8.2 - 4.0) * 2000.0 / 16.0 is 525, not 524.9999999.
  const real = v => isFinite(v) ? +(+v).toPrecision(7) : v;

  // Every operand id a program uses (for "is this spare tag free?" and the tag browser)
  function usedIds(prog) {
    const S = new Set();
    const add = x => { if (typeof x === 'string' && x && !isLit(x)) S.add(x); };
    for (const r of (prog && prog.rungs) || []) {
      for (const row of r.rows) for (const c of row) if (c && c.op !== 'WIRE') { add(c.addr); if (typeof c.k === 'string') add(c.k); }
      const o = r.out; if (!o) continue;
      add(o.addr); add(o.src); add(o.srcB);
      if (o.op === 'CPT') { const c = compileExpr(o.expr); if (c.ids) c.ids.forEach(add); }
    }
    const base = new Set();
    for (const a of S) { base.add(a); const m = /^((?:T4|C5):\d+)[/.]\w+$/.exec(a); if (m) base.add(m[1]); const r = /^(B3:[12])\//.exec(a); if (r) base.add(r[1]); }
    return base;
  }
  // The first spare tag of this type that nothing uses, for "New tag"
  function freeId(type, prog, db) {
    const T = db || TAGS, used = usedIds(prog), pool = { BOOL: ['B3:0/', NUM_B], TIMER: ['T4:', NUM_T], COUNTER: ['C5:', NUM_C], DINT: ['N7:', NUM_N], REAL: ['F8:', NUM_F] }[type];
    if (!pool) return '';
    for (let i = 0; i < pool[1]; i++) { const id = pool[0] + i; if (T[id] && T[id].spare && !used.has(id) && !(prog && prog.tags && prog.tags[id])) return id; }
    return '';
  }

  class PLC {
    constructor() {
      this.program = { version: 1, rungs: [] };
      this.mode = 'RUN';
      this.field = new Array(16).fill(false); // physical input terminals, set by the machine
      this.fieldAI = new Array(8).fill(0);     // analog input module channels, mA (from the transmitters, see logix.ai)
      this.fieldD = {};                        // (Part 5d) what each drive on EtherNet/IP last sent: { VFD1: { Ready, Active, Faulted, AtReference, OutputFreq } }
      this.fieldH = {};                        // (Part 6b) what each consumed handshake last brought: { Capper_HS: { ready, run, faulted } }
      this.clearMemory();
    }

    clearMemory() {
      this.I = new Array(16).fill(false);
      this.IR = new Array(8).fill(0);  // Local:3:I.Chnn.Data, mA
      this.AI = new Array(8).fill(0);  // the scaled REAL tags (I:1.n) the program writes
      this.O = new Array(16).fill(false);
      this.B = new Array(NUM_B).fill(false);
      this.R = new Array(16).fill(false); this.R2 = new Array(16).fill(false); this.bslPrev = {}; this.AO = new Array(8).fill(0); this.pidI = {};
      this.N = new Array(NUM_N).fill(0); this.F = new Array(NUM_F).fill(0);
      this.DO = {}; this.DI = {}; // (Part 5d) the drives' output and input tags: { VFD1: { Start, Stop, ClearFaults, FreqCommand } }, { VFD1: { Ready, ... } }
      this.HP = {}; this.HC = {}; // (Part 6b) the handshake it produces { Filler_HS: { ready } } and the one it consumes { Capper_HS: { ready, run, faulted } }
      this.T = []; for (let i = 0; i < NUM_T; i++) this.T.push({ pre: 0, acc: 0, en: false, tt: false, dn: false });
      this.C = []; for (let i = 0; i < NUM_C; i++) this.C.push({ pre: 0, acc: 0, cu: false, cd: false, dn: false });
      this.scans = 0;
      this.minor = null; // last minor fault { rung, text }, like S:MINOR (divide by zero...)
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
    // The analog input module's channels in mA (logix.ai(sim) turns the transmitters' readings into loop current)
    setAnalog(arr) { for (let i = 0; i < arr.length; i++) this.fieldAI[i] = +arr[i] || 0; }

    word(addr) {
      let m;
      if ((m = /^I:1\.(\d+)$/.exec(addr))) return this.AI[+m[1]];
      if ((m = /^IR:(\d+)$/.exec(addr))) return this.IR[+m[1]];
      if ((m = /^O:1\.(\d+)$/.exec(addr))) return this.AO[+m[1]];
      if ((m = /^N7:(\d+)$/.exec(addr))) return this.N[+m[1]] || 0;
      if ((m = /^F8:(\d+)$/.exec(addr))) return this.F[+m[1]] || 0;
      if ((m = /^T4:(\d+)\.(ACC|PRE)$/.exec(addr))) { const t = this.T[+m[1]]; return t ? (m[2] === 'ACC' ? Math.round(t.acc) : t.pre) : 0; }
      if ((m = /^C5:(\d+)\.(ACC|PRE)$/.exec(addr))) { const c = this.C[+m[1]]; return c ? (m[2] === 'ACC' ? c.acc : c.pre) : 0; }
      if (addr === 'B3:1' || addr === 'B3:2') { const R = addr === 'B3:1' ? this.R : this.R2; let v = 0; for (let i = 0; i < 16; i++) if (R[i]) v |= 1 << i; return v; }
      if ((m = DRV_RE.exec(addr))) { const d = (m[2] === 'O' ? this.DO : this.DI)[m[1]]; return d ? (+d[m[3]] || 0) : 0; }
      return 0;
    }
    // Store a number in a DINT or REAL tag (a DINT rounds the way Logix does)
    setWord(addr, v) {
      let m;
      if ((m = /^I:1\.(\d+)$/.exec(addr))) this.AI[+m[1]] = real(v);
      else if ((m = /^O:1\.(\d+)$/.exec(addr))) this.AO[+m[1]] = real(v);
      else if ((m = /^N7:(\d+)$/.exec(addr))) this.N[+m[1]] = toDint(v);
      else if ((m = /^F8:(\d+)$/.exec(addr))) this.F[+m[1]] = real(v);
      else if ((m = /^C5:(\d+)\.ACC$/.exec(addr))) { const c = this.C[+m[1]]; if (c) { c.acc = toDint(v); c.dn = c.acc >= c.pre; } }
      else if ((m = /^T4:(\d+)\.ACC$/.exec(addr))) { const t = this.T[+m[1]]; if (t) t.acc = Math.max(0, toDint(v)); }
      else if ((m = DRV_RE.exec(addr)) && m[2] === 'O' && m[3] === 'FreqCommand') {
        // an INT: a number too big for it overflows (Logix keeps the low 16 bits and logs a minor fault)
        const x = toDint(v), y = toInt(x);
        if (x !== y) this.fault(`Overflow: ${x} does not fit ${addr}, an INT (-32768 to 32767). It holds ${y}.`);
        (this.DO[m[1]] = this.DO[m[1]] || {}).FreqCommand = y;
      }
    }
    // A source operand: a number typed in the instruction, or a tag
    val(x) {
      if (typeof x === 'number') return x;
      if (typeof x !== 'string' || x === '') return 0;
      if (NUM_RE.test(x.trim())) return parseFloat(x);
      return this.word(x);
    }

    read(addr) {
      let m;
      if ((m = /^I:0\/(\d+)$/.exec(addr))) return this.I[+m[1]];
      if ((m = /^O:0\/(\d+)$/.exec(addr))) return this.O[+m[1]];
      if ((m = /^B3:0\/(\d+)$/.exec(addr))) return this.B[+m[1]];
      if ((m = /^B3:([12])\/(\d+)$/.exec(addr))) return (m[1] === '1' ? this.R : this.R2)[+m[2]];
      if ((m = /^T4:(\d+)\/(EN|TT|DN)$/.exec(addr))) { const t = this.T[+m[1]]; return t ? t[m[2].toLowerCase()] : false; }
      if ((m = /^C5:(\d+)\/(CU|CD|DN)$/.exec(addr))) { const c = this.C[+m[1]]; return c ? c[m[2].toLowerCase()] : false; }
      if ((m = DRV_RE.exec(addr))) { const d = (m[2] === 'O' ? this.DO : this.DI)[m[1]]; return !!(d && d[m[3]]); }
      if ((m = HS_RE.exec(addr))) {
        const c = this.HC[m[1]], pr = this.HP[m[1]];
        if (m[2] === 'ConnectionStatus.RunMode') return !!(c && c.run);
        if (m[2] === 'ConnectionStatus.ConnectionFaulted') return c ? !!c.faulted : !pr; // a consumed tag that never connected reads faulted
        return !!(c ? c.ready : pr && pr.ready);
      }
      return false;
    }

    write(addr, v) {
      let m;
      if ((m = /^O:0\/(\d+)$/.exec(addr))) this.O[+m[1]] = v;
      else if ((m = /^B3:0\/(\d+)$/.exec(addr))) this.B[+m[1]] = v;
      else if ((m = /^B3:([12])\/(\d+)$/.exec(addr))) (m[1] === '1' ? this.R : this.R2)[+m[2]] = v;
      else if ((m = DRV_RE.exec(addr)) && m[2] === 'O' && DRV_O_BITS.includes(m[3])) (this.DO[m[1]] = this.DO[m[1]] || {})[m[3]] = !!v;
      else if ((m = HS_RE.exec(addr)) && (m[2] === 'Ready' || m[2] === '0') && !this.HC[m[1]] && !this.fieldH[m[1]]) (this.HP[m[1]] = this.HP[m[1]] || {}).ready = !!v;
    }
    // (Part 6b) the handshake this controller produces, as the network sends it (its last value, whatever the mode)
    produced(name) { return !!(this.HP[name] && this.HP[name].ready); }
    // what the network brought for a consumed handshake: { ready, run, faulted }
    consume(name, v) { this.fieldH[name] = { ready: !!(v && v.ready), run: !!(v && v.run), faulted: !v || !!v.faulted }; }

    readInputs() {
      for (let i = 0; i < 16; i++) this.I[i] = this.field[i];
      for (let i = 0; i < 8; i++) this.IR[i] = this.fieldAI[i];
      for (const id in this.fieldD) this.DI[id] = Object.assign({}, this.fieldD[id]); // (Part 5d) the drives' input assemblies
      for (const id in this.fieldH) this.HC[id] = Object.assign({}, this.fieldH[id]); // (Part 6b) the consumed handshakes
      this.applyForces(false);
    }

    // One full scan: read inputs -> solve logic top to bottom -> outputs are then read by the machine.
    scan(dtMs) {
      this.readInputs();
      if (this.mode !== 'RUN') { this.O.fill(false); this.state = []; this.scans++; this.applyForces(true); return; }
      const rungs = this.program.rungs;
      this.state = new Array(rungs.length);
      for (let i = 0; i < rungs.length; i++) { this.rungNo = i; this.state[i] = this.solveRung(rungs[i], dtMs); }
      this.scans++; this.stepIdx = 0; this.applyForces(true);
    }

    // Slow motion: solve one rung. Inputs are read when a scan starts (rung 0).
    // Returns { solved, done }: done means the scan finished and outputs can be written.
    stepRung(dtMs) {
      if (this.mode !== 'RUN') return null;
      const rungs = this.program.rungs, i = this.stepIdx || 0;
      if (i === 0) { this.readInputs(); this.state = new Array(rungs.length); }
      if (i < rungs.length) { this.rungNo = i; this.state[i] = this.solveRung(rungs[i], dtMs); }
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
          else if (cell.op === 'ONS') {
            // One-shot: true for one scan when the power coming in goes false -> true. The storage bit remembers the last scan.
            const inp = n[row], was = !!this.read(cell.addr);
            this.write(cell.addr, inp);
            pass = t = inp && !was;
          }
          else if (CMP_OPS[cell.op]) pass = t = compare(cell.op, this.word(cell.addr), this.val(cell.k));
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

    fault(text) { this.minor = { rung: this.rungNo, text, scan: this.scans }; }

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
        case 'RTO': {
          // Retentive: times while the rung is true, KEEPS the time when it goes false. Only a RES clears it.
          const t = this.timer(o.addr); if (!t) break; t.pre = o.pre | 0;
          if (on) { t.en = true; if (!t.dn) { t.acc += dt; if (t.acc >= t.pre) { t.acc = t.pre; t.dn = true; } } t.tt = !t.dn; }
          else { t.en = false; t.tt = false; }
          break;
        }
        case 'CTU': {
          const c = this.counter(o.addr); if (!c) break; c.pre = o.pre | 0;
          if (on && !c.cu) c.acc++;           // counts the false->true transition only
          c.cu = on; c.dn = c.acc >= c.pre;
          break;
        }
        case 'CTD': {
          const c = this.counter(o.addr); if (!c) break; c.pre = o.pre | 0;
          if (on && !c.cd) c.acc--;           // counts down on the false->true transition (CTU and CTD can share a counter)
          c.cd = on; c.dn = c.acc >= c.pre;
          break;
        }
        case 'BSL': {
          // On each false->true of the rung: every bit moves up one (bit 0 -> 1 ...), the source bit goes into bit 0
          const was = !!this.bslPrev[o.addr]; this.bslPrev[o.addr] = on;
          if (on && !was && (o.addr === 'B3:1' || o.addr === 'B3:2')) { const R = o.addr === 'B3:1' ? this.R : this.R2, n = Math.max(1, Math.min(16, o.pre | 0)); for (let i = n - 1; i > 0; i--) R[i] = R[i - 1]; R[0] = !!this.read(o.src); }
          break;
        }
        case 'PID': {
          // Output (0-100 %) = Kp x error + integral. The control action (Studio 5000's .CA bit) sets the error:
          // E = SP - PV (the default: more output when the PV is low, like a heater) or, with o.ca, E = PV - SP (more output
          // when the PV is high, like a cooling valve). Rung false: loop off, output 0.
          const mm = /^O:1\.(\d+)$/.exec(o.addr); if (!mm) break;
          if (!on) { this.pidI[o.addr] = 0; this.AO[+mm[1]] = 0; break; }
          const sp = +o.pre || 0, pv = this.word(o.src), e = o.ca ? pv - sp : sp - pv, kp = +o.kp || 0, ki = +o.ki || 0;
          let I = (this.pidI[o.addr] || 0) + ki * e * dt / 1000; I = Math.max(-100, Math.min(100, I));
          const u = kp * e + I; if (u > 100 && e > 0 || u < 0 && e < 0) I = this.pidI[o.addr] || 0; // anti-windup
          this.pidI[o.addr] = I; this.AO[+mm[1]] = Math.round(Math.max(0, Math.min(100, kp * e + I)) * 10) / 10;
          break;
        }
        case 'GSV': {
          // Get System Value, class Module: the module object of a module in the I/O tree (inst) answers its EntryStatus
          // or its FaultCode. The machine (or a test bench) gives the PLC modules(name): its connection, or null when
          // there is no such module. A PLC with none (a bench with no network) finds every module running.
          if (!on || !o.inst) break;
          const st = this.modules ? this.modules(o.inst) : MOD_OK;
          if (!st) { this.fault(`GSV: there is no module ${o.inst} in this controller's I/O tree. ${tagOf(o.addr) || o.addr} keeps its value.`); break; }
          this.setWord(o.addr, o.attr === 'EntryStatus' ? st.entry : (st.code || 0));
          break;
        }
        case 'MOV': {
          // Source: a tag (src) or the number typed in the instruction (pre). Copies every scan the rung is true.
          if (!on) break;
          this.setWord(o.addr, o.src !== undefined && o.src !== '' && o.src !== null ? this.val(o.src) : (+o.pre || 0));
          break;
        }
        case 'ADD': case 'SUB': case 'MUL': case 'DIV': {
          if (!on) break;
          const a = this.val(o.src), b = this.val(o.srcB);
          if (o.op === 'DIV' && b === 0) { this.fault('Divide by zero: ' + (tagOf(o.srcB) || o.srcB) + ' is 0. The destination keeps its old value.'); break; }
          let v = o.op === 'ADD' ? a + b : o.op === 'SUB' ? a - b : o.op === 'MUL' ? a * b : a / b;
          // all whole numbers (DINT tags or numbers typed without a point): Logix drops the fraction of a DIV
          if (o.op === 'DIV' && isIntId(o.addr) && intOperand(o.src) && intOperand(o.srcB)) v = Math.trunc(v);
          this.setWord(o.addr, v);
          break;
        }
        case 'CPT': {
          if (!on) break;
          const c = compileExpr(o.expr); if (!c.fn) break;
          const v = c.fn(this);
          if (!isFinite(v)) { this.fault('CPT result is not a number (divide by zero?). The destination keeps its old value.'); break; }
          this.setWord(o.addr, v);
          break;
        }
        case 'RES': {
          if (!on) break;
          if ((m = /^T4:(\d+)$/.exec(o.addr))) { const t = this.T[+m[1]]; if (t) { t.acc = 0; t.dn = t.tt = false; } }
          if ((m = /^C5:(\d+)$/.exec(o.addr))) { const c = this.C[+m[1]]; if (c) { c.acc = 0; c.dn = false; } }
          break;
        }
      }
    }
    timer(a) { const m = /^T4:(\d+)$/.exec(a); return m ? this.T[+m[1]] : null; }
    counter(a) { const m = /^C5:(\d+)$/.exec(a); return m ? this.C[+m[1]] : null; }
  }
  function intOperand(x) { return typeof x === 'number' ? Number.isInteger(x) : isLit(x) ? !/[.eE]/.test(x) : isIntId(x); }

  function compare(op, a, b) {
    switch (op) { case 'GRT': return a > b; case 'LES': return a < b; case 'GEQ': return a >= b; case 'LEQ': return a <= b; case 'EQU': return a === b; case 'NEQ': return a !== b; }
    return false;
  }

  // Checks a tech's program the way Studio 5000's "Verify" does.
  function verify(program) {
    const warn = [], seen = {}, ons = {}, writes = {}, reads = {};
    const nm = a => tagOf(a) || a || '?';
    const okSrc = x => isLit(x) || WORD_ADDRS.includes(x);
    const rd = (a, i) => { if (a && !isLit(a)) (reads[a] = reads[a] || []).push(i); };
    program.rungs.forEach((r, i) => {
      const o = r.out, d = OUT_OPS[o.op] || {};
      if (o.op === 'OTE') {
        if (seen[o.addr] !== undefined) warn.push(`Rung ${seen[o.addr]} and rung ${i} both use OTE on ${nm(o.addr)}. Only the last one wins each scan.`);
        else seen[o.addr] = i;
      }
      if (['OTE', 'OTL', 'OTU'].includes(o.op)) (writes[o.addr] = writes[o.addr] || []).push(i);
      if (o.op === 'PID' && !o.src) warn.push(`Rung ${i}: PID needs a process value (PV), an analog input.`);
      if (o.op === 'PID' && !(+o.kp > 0) && !(+o.ki > 0)) warn.push(`Rung ${i}: PID has no gain (Kp and Ki are 0), so it does nothing.`);
      if (o.op === 'PID') rd(o.src, i);
      if (o.op === 'GSV' && !o.inst) warn.push(`Rung ${i}: GSV needs the module to read (Instance Name).`);
      else if (o.op === 'GSV' && MODULES.length && !MODULES.includes(o.inst)) warn.push(`Rung ${i}: GSV reads ${o.inst}, but this controller's I/O tree has no module ${o.inst} (it has ${MODULES.join(', ')}).`);
      else if (o.op === 'GSV' && !MODULES.length) warn.push(`Rung ${i}: GSV reads ${o.inst}, but this controller has no network modules in its I/O tree.`);
      if (o.op === 'GSV' && !GSV_ATTRS[o.attr]) warn.push(`Rung ${i}: GSV needs the attribute to read: EntryStatus or FaultCode.`);
      if (o.op === 'BSL' && !o.src) warn.push(`Rung ${i}: BSL needs a source bit (the bit that goes into bit 0).`);
      if (['TON', 'TOF', 'RTO', 'CTU', 'BSL'].includes(o.op) && !(o.pre > 0)) warn.push(`Rung ${i}: ${o.op} ${nm(o.addr)} has no preset.`);
      if (d.math) {
        if (!okSrc(o.src)) warn.push(`Rung ${i}: ${o.op} needs Source A (a number or a DINT/REAL tag).`);
        if (!okSrc(o.srcB)) warn.push(`Rung ${i}: ${o.op} needs Source B (a number or a DINT/REAL tag).`);
        if (o.op === 'DIV' && isLit(o.srcB) && parseFloat(o.srcB) === 0) warn.push(`Rung ${i}: DIV by 0. The controller would log a minor fault.`);
        rd(o.src, i); rd(o.srcB, i);
      }
      if (d.mov && o.src) { if (!okSrc(o.src)) warn.push(`Rung ${i}: MOV source ${nm(o.src)} is not a number tag.`); rd(o.src, i); }
      if (d.expr) { const c = compileExpr(o.expr); if (c.err) warn.push(`Rung ${i}: CPT expression: ${c.err}`); else c.ids.forEach(a => rd(a, i)); }
      if (d.math || d.mov || d.expr) {
        if (!DEST_ADDRS.includes(o.addr)) warn.push(`Rung ${i}: ${o.op} needs a destination you can write (a DINT or REAL tag, or an analog output).`);
        (writes[o.addr] = writes[o.addr] || []).push(i);
      }
      r.rows.forEach(row => row.forEach(cell => {
        if (cell && (cell.op === 'XIC' || cell.op === 'XIO') && !CONTACT_ADDRS.includes(cell.addr)) warn.push(`Rung ${i}: contact with no valid tag.`);
        if (cell && CMP_OPS[cell.op]) {
          if (!WORD_ADDRS.includes(cell.addr)) warn.push(`Rung ${i}: ${cell.op} needs a number tag this machine has.`);
          rd(cell.addr, i); if (typeof cell.k === 'string') rd(cell.k, i);
        }
        if (cell && cell.op === 'ONS') {
          if (!ONS_ADDRS.includes(cell.addr)) warn.push(`Rung ${i}: ONS needs a BOOL storage bit of its own (an internal BOOL tag).`);
          else if (ons[cell.addr] !== undefined) warn.push(`Rung ${ons[cell.addr]} and rung ${i} use the same ONS storage bit ${nm(cell.addr)}. Each one-shot needs its own.`);
          else ons[cell.addr] = i;
        }
      }));
    });
    for (const a in ons) if (writes[a]) warn.push(`${nm(a)} is the storage bit of the ONS on rung ${ons[a]}, but rung ${writes[a][0]} also writes it. Nothing else may use a storage bit.`);
    // (Part 5d) a drive run over EtherNet/IP: Start is a momentary start (it keeps running when Start goes back to 0), and
    // the tags its settings need (P046 5: Start; P047 15: FreqCommand) must be written
    for (const d of DRIVES) {
      const st = d + ':O.Start', sp = d + ':O.Stop';
      if (writes[st] && !writes[sp]) warn.push(`${st} starts ${d}, but nothing writes ${sp}: a PowerFlex keeps running when Start goes back to 0. Set ${sp} to stop it (XIO of the bit that starts it).`);
    }
    for (const a in TAGS) if (TAGS[a].need && !writes[a]) warn.push(`Nothing writes ${a}: ${TAGS[a].need}`);
    // (Part 6b) a handshake tag this controller does not have (its link goes by cable, or another machine's name)
    const hsUsed = new Set();
    program.rungs.forEach(r => { [r.out].concat(...r.rows).forEach(c => { if (c && HS_RE.test(c.addr || '')) hsUsed.add(c.addr); }); });
    for (const a of hsUsed) if (!TAGS[a]) warn.push(`${a}: this controller has no tag ${HS_RE.exec(a)[1]}${HS.length ? ` (it has ${HS.map(h => h.name).join(' and ')})` : ': none of its links goes over EtherNet/IP'}. It reads 0.`);
    for (const h of HS) if (h.dir === 'prod' && !writes[h.name + (h.type === 'DINT' ? '.0' : '.Ready')]) warn.push(`Nothing writes ${h.name}${h.type === 'DINT' ? '.0' : '.Ready'}: the machine before reads it to know this one can take product. Put it on a rung with READY.`);
    // the handshake it consumes: Ready with its connection status (Ready keeps its last value in PROG and once the
    // connection is lost); a terminal whose wire went (I:0/7 once its link goes over EtherNet/IP) reads nothing
    const contacts = new Set(); program.rungs.forEach(r => r.rows.forEach(row => row.forEach(c => { if (c && (c.op === 'XIC' || c.op === 'XIO')) contacts.add(c.addr); })));
    for (const h of HS) if (h.dir === 'cons' && h.type !== 'DINT') {
      const has = k => contacts.has(h.name + '.' + k);
      if (!has('Ready')) warn.push(`Nothing reads ${h.name}.Ready: the ${h.from || 'next machine'} tells this machine it is ready over EtherNet/IP now. Use it where the program had DS_READY.`);
      else if (!has('ConnectionStatus.RunMode') || !has('ConnectionStatus.ConnectionFaulted')) warn.push(`${h.name}.Ready keeps its last value with the ${h.from || 'next machine'} in PROG or the connection lost: read ${h.name}.ConnectionStatus.RunMode (XIC) and ${h.name}.ConnectionStatus.ConnectionFaulted (XIO) with it.`);
    }
    for (const a in TAGS) if (TAGS[a].unwired && contacts.has(a)) warn.push(`${nm(a)} (${logixAddr(a)}) has nothing on it now: ${TAGS[a].unwired}`);
    // A scaled analog tag that is read but never worked out (no CPT): it stays at 0
    for (const a in reads) if (/^I:1\./.test(a) && !writes[a]) warn.push(`${nm(a)} is used on rung ${reads[a][0]} but nothing writes it, so it stays 0. Scale ${nm('IR:' + a.slice(4))} into it with a CPT.`);
    return warn;
  }

  const api = { PLC, COLS, MAX_ROWS, NUM_T, NUM_C, NUM_B, NUM_N, NUM_F, TAGS, NAMES, configure, buildTags, CELL1_IO, CMP_OPS, WORD_ADDRS, CONTACT_ADDRS, SHIFT_ADDRS, AO_ADDRS,
    BIT_OUT_ADDRS, TIMER_ADDRS, COUNTER_ADDRS, DEST_ADDRS, ONS_ADDRS, OUT_OPS, newRung, newRow, normalizeRung, clone, tagOf, idOf, typeOf, logixAddr, fromLogix,
    nameProblem, freeId, usedIds, compileExpr, exprFromText, exprText, isLit, toDint, verify, GSV_ADDRS, MODULES, GSV_ATTRS, MOD_OK,
    DRIVES, DRV_O_BITS, DRV_I_BITS, DRV_RE, isDrvBit, isDrvWord, toInt, HS, HS_RE, isHsBit };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PLCF = Object.assign(root.PLCF || {}, api);
})(typeof window !== 'undefined' ? window : globalThis);
