/* PLC Factory - ladder logic editor, Studio 5000 (Logix Designer) style (DOM + SVG).
 * Edits a draft program; main.js downloads it to the PLC. Everything is shown with tags and Logix addresses;
 * the program keeps its internal operand ids (see plc.js). The player can make their own tags (program.tags). */
(function (root) {
  'use strict';
  const P = root.PLCF;
  const COLS = P.COLS, X0 = 34, CW = 118, RH = 96, XC = X0 + COLS * CW, XR = XC + 210, TOP = 6;
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const ic = d => `<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">${d}</svg>`;
  const S = 'stroke="currentColor" stroke-width="2" fill="none"';
  const ICONS = {
    SELECT: `<path d="M6 4l12 7-6 1-3 6z" fill="currentColor"/>`,
    XIC: `<path d="M1 12h7M16 12h7M8 5v14M16 5v14" ${S}/>`,
    XIO: `<path d="M1 12h7M16 12h7M8 5v14M16 5v14M17 5L7 19" ${S}/>`,
    ONS: `<path d="M1 12h5M18 12h5" ${S}/><rect x="6" y="6" width="12" height="12" rx="1" ${S}/><path d="M10 9l2-1v8" ${S}/>`,
    CMP: `<rect x="2" y="6" width="20" height="12" rx="2" ${S}/><path d="M9 9l4 3-4 3" ${S}/>`,
    OTE: `<path d="M1 12h5M18 12h5M8 5q-4 7 0 14M16 5q4 7 0 14" ${S}/>`,
    OTL: `<path d="M1 12h5M18 12h5M8 5q-4 7 0 14M16 5q4 7 0 14M10.5 8v8h4" ${S}/>`,
    OTU: `<path d="M1 12h5M18 12h5M8 5q-4 7 0 14M16 5q4 7 0 14M10 8v6q2 3 4 0V8" ${S}/>`,
    TON: `<circle cx="12" cy="13" r="8" ${S}/><path d="M12 8v5l3 2M10 3h4" ${S}/>`,
    TOF: `<circle cx="12" cy="13" r="8" ${S}/><path d="M12 8v5l-3 2M10 3h4" ${S}/>`,
    RTO: `<circle cx="12" cy="13" r="8" ${S}/><path d="M12 8v5l3 2M10 3h4" ${S}/><circle cx="12" cy="13" r="1.5" fill="currentColor"/>`,
    CTU: `<rect x="3" y="5" width="18" height="14" rx="2" ${S}/><path d="M8 15V9M12 15V9M16 15V9" ${S}/>`,
    CTD: `<rect x="3" y="5" width="18" height="14" rx="2" ${S}/><path d="M7 15V9M11 15V9M14 10l2.5 4 2.5-4" ${S}/>`,
    PID: `<path d="M3 18c4 0 4-12 9-12s5 8 9 8" ${S}/><path d="M3 12h18" stroke-dasharray="2 2" ${S}/>`,
    MOV: `<rect x="2" y="6" width="20" height="12" rx="2" ${S}/><path d="M6 12h10M13 9l3 3-3 3" ${S}/>`,
    GSV: `<rect x="3" y="5" width="18" height="14" rx="2" ${S}/><path d="M6 12h3l2-4 2 8 2-4h3" ${S}/>`,
    MATH: `<rect x="2" y="4" width="20" height="16" rx="2" ${S}/><path d="M6 8h4M8 6v4M14 8h4M6 13l3 3M9 13l-3 3M14 14.5h4" ${S}/>`,
    CPT: `<rect x="2" y="4" width="20" height="16" rx="2" ${S}/><path d="M9 7q-2 0-2 3v6q0 2-2 2M5 11h4M12 10l5 6M17 10l-5 6" ${S}/>`,
    BSL: `<rect x="2" y="8" width="20" height="8" rx="1" ${S}/><path d="M7 8v8M12 8v8M17 8v8M4 5h14l-2-2M18 5l-2 2" ${S}/>`,
    RES: `<path d="M5 12a7 7 0 1 0 2-5M5 4v4h4" ${S}/>`,
    BRANCH: `<path d="M1 7h22M5 7v10h14V7" ${S}/>`,
    WIRE: `<path d="M1 12h22" ${S}/>`,
    ERASE: `<path d="M4 16l9-9 6 6-6 6H8zM9 19h11" ${S}/>`
  };
  // Plain-language palette (Ladder Quest style): picture + friendly name, the real Logix instruction underneath.
  const PIECES = [
    { grp: 'Check a signal' },
    { id: 'XIC', name: 'Is it on?', mn: 'XIC', kind: 'contact', g: 'XIC' },
    { id: 'XIO', name: 'Is it off?', mn: 'XIO', kind: 'contact', g: 'XIO' },
    { id: 'ONS', name: 'Only once', mn: 'ONS', kind: 'contact', g: 'ONS' },
    { id: 'CMP', name: 'Compare numbers', mn: 'GRT LES EQU', kind: 'contact', g: 'CMP' },
    { grp: 'Do something' },
    { id: 'OTE', name: 'Turn on', mn: 'OTE', kind: 'out', g: 'OTE' },
    { id: 'OTL', name: 'Latch on', mn: 'OTL', kind: 'out', g: 'OTL' },
    { id: 'OTU', name: 'Unlatch', mn: 'OTU', kind: 'out', g: 'OTL' },
    { id: 'TON', name: 'Wait, then on', mn: 'TON', kind: 'out', g: 'TON' },
    { id: 'TOF', name: 'Stay on a while', mn: 'TOF', kind: 'out', g: 'TOF' },
    { id: 'RTO', name: 'Timer that remembers', mn: 'RTO', kind: 'out', g: 'RTO' },
    { id: 'CTU', name: 'Count up', mn: 'CTU', kind: 'out', g: 'CTU' },
    { id: 'CTD', name: 'Count down', mn: 'CTD', kind: 'out', g: 'CTD' },
    { id: 'RES', name: 'Reset timer/counter', mn: 'RES', kind: 'out', g: 'RES' },
    { id: 'BSL', name: 'Shift the bits', mn: 'BSL', kind: 'out', g: 'BSL', needs: 'shift' },
    { grp: 'Numbers' },
    { id: 'MOV', name: 'Copy a number', mn: 'MOV', kind: 'out', g: 'MOV' },
    { id: 'MATH', name: 'Math', mn: 'ADD SUB MUL DIV', kind: 'out', g: 'MATH' },
    { id: 'CPT', name: 'Formula', mn: 'CPT', kind: 'out', g: 'CPT' },
    { id: 'PID', name: 'Control loop', mn: 'PID', kind: 'out', g: 'PID', needs: 'pid' },
    { id: 'GSV', name: 'Module status', mn: 'GSV', kind: 'out', g: 'GSV', needs: 'mods' },
    { grp: 'Wiring' },
    { id: 'BRANCH', name: 'Branch (OR path)', mn: 'BST / BND', kind: 'branch', g: 'BRANCH' },
    { id: 'WIRE', name: 'Plain wire', mn: 'wire', kind: 'wire', g: 'BRANCH' },
    { id: 'ERASE', name: 'Erase', mn: 'delete', kind: 'erase' }
  ];
  const PIECE = {}; PIECES.forEach(p => { if (p.id) PIECE[p.id] = p; });
  const MATH_OPS = ['ADD', 'SUB', 'MUL', 'DIV'];
  MATH_OPS.forEach(k => { PIECE[k] = PIECE.MATH; ICONS[k] = ICONS.MATH; });
  const pieceOf = op => PIECE[op] || (P.CMP_OPS[op] && PIECE.CMP);
  const MATH_WORDS = { ADD: 'A + B', SUB: 'A - B', MUL: 'A × B', DIV: 'A ÷ B' };
  const CMP_WORDS = { GRT: 'is more than', LES: 'is less than', GEQ: 'is at least', LEQ: 'is at most', EQU: 'equals', NEQ: 'is not' };
  const MEMBER_WORDS = { DN: 'done', TT: 'timing', EN: 'enabled', CU: 'up rung', CD: 'down rung', ACC: 'accum', PRE: 'preset' };
  const OUT_HELP = 'Tap the output spot at the right end of a rung.';
  const HELP = {
    SELECT: 'Tap a piece on a rung to change it. With a mouse you can also drag a piece to move it.',
    XIC: 'Tap a green spot to drop “Is it on?”. It passes power when its tag is ON.',
    XIO: 'Tap a green spot to drop “Is it off?”. It passes power when its tag is OFF.',
    ONS: 'Tap a green spot after the condition, for example right after START_PB. It passes power for one scan only, when the power reaching it turns on. It gets a BOOL storage tag of its own.',
    CMP: 'Tap a green spot to drop a compare, like TEMP is more than 65.',
    OTE: OUT_HELP, OTL: OUT_HELP, OTU: OUT_HELP, TON: OUT_HELP, TOF: OUT_HELP, CTU: OUT_HELP, RES: OUT_HELP,
    RTO: OUT_HELP + ' An RTO keeps its time when the rung goes false. Only a RES clears it.',
    CTD: OUT_HELP + ' A CTD takes 1 off the count each time its rung goes true. Give it the same counter as a CTU to count up and down.',
    WIRE: 'Tap an empty spot on a branch to run a plain wire through it.',
    BRANCH: 'Tap the first piece to go around, then the last one (the same one twice for one piece). Or drag Branch onto a piece.',
    ERASE: 'Tap a piece or a vertical branch line to remove it.',
    PID: OUT_HELP + ' Pick the analog output it drives and the measurement (PV) it controls, then set the setpoint, Kp and Ki.',
    MOV: OUT_HELP + ' Then type the source (a number or a tag) and pick the destination tag. It copies every scan while the rung is true.',
    MATH: OUT_HELP + ' Then pick ADD, SUB, MUL or DIV, type Source A and Source B (numbers or tags) and pick the tag the answer goes in.',
    CPT: OUT_HELP + ' Then type a formula with tags, numbers, + - * / and ( ), and pick the tag the answer goes in.',
    BSL: OUT_HELP + ' Then pick the bit that goes in, and how many bits long the register is.',
    GSV: OUT_HELP + ' Then pick the module in the I/O tree (VB1, RIO1), what to read (FaultCode is 0 while its connection runs) and the DINT it goes in. Another rung compares it: NEQ VB1_FAULT 0 means VB1 is not talking.'
  };
  const GLOSSARY = [
    ['Tag', 'Studio 5000 works with named tags, not memory addresses. Every tag has a name and a data type: BOOL (on or off), DINT (whole number), REAL (decimal number), TIMER or COUNTER.', 'START_PB, RUN, TMR0, TEMP.'],
    ['Alias', 'An alias tag is a second name for an I/O point. START_PB is an alias for Local:1:I.Pt00.Data, which is slot 1 of the local chassis (the 5069-IB16 input card), point 0.', 'Local:2:O.Pt03.Data is slot 2 (the 5069-OB16 output card), point 3.'],
    ['New tag', 'Make your own tags in Tags, or with + New tag in a tag picker. Give it a name that says what it is for, and pick its data type. Names use letters, numbers and _.', 'A BOOL JAM_SEEN, a TIMER FILL_TMR, a REAL AVG_WEIGHT.'],
    ['Rung', 'One line of logic. Power flows from the left rail to the right. If a path of true pieces reaches the output, the output is true.', 'START → MOTOR: the motor runs while START is held.'],
    ['Scan', 'The PLC reads every input, solves the rungs top to bottom, then writes the outputs. Then it does it again, about every 10 ms here.', 'Use Step to watch one rung at a time.'],
    ['XIC', '“Is it on?” (Examine If Closed). True when its tag is ON. Also called a normally open contact.', 'XIC START_PB is true while START is pressed.'],
    ['XIO', '“Is it off?” (Examine If Open). True when its tag is OFF. Also called a normally closed contact.', 'XIO PE1 is true while nothing blocks the photo-eye.'],
    ['ONS', '“Only once” (One Shot). True for exactly one scan when the power reaching it goes from off to on, then false until it goes off and on again. Its storage BOOL remembers the last scan, so every ONS needs a storage tag that nothing else uses.', 'XIC START_PB, ONS START_ONS, then ADD 1 to a count: one per press, not one per scan.'],
    ['CMP', 'Compare instructions test numbers: GRT (more than), LES (less than), GEQ (at least), LEQ (at most), EQU (equal), NEQ (not equal). Source B can be a number or another tag.', 'GRT TEMP 65 is true when the tank is hotter than 65 °C.'],
    ['OTE', '“Turn on” (Output Energize). ON while the rung is true, OFF as soon as it is false.', 'START → OTE LAMP: lamp on only while START is held.'],
    ['OTL', '“Latch on” (OTL) sets a bit ON and it stays ON. Only “Unlatch” (OTU) turns it back off.', 'Jam → OTL FAULT, then RESET → OTU FAULT.'],
    ['TON', '“Wait, then on” (Timer On Delay). While its rung is true .ACC counts up in milliseconds. When it reaches .PRE, .DN turns on. If the rung goes false it resets.', 'TON TMR0 preset 2000 ms: TMR0.DN turns on 2 s after the rung goes true.'],
    ['TOF', '“Stay on a while” (Timer Off Delay). DN is on while the rung is true and stays on for the preset after it goes false.', 'Keep a fan running 5 s after the heater turns off.'],
    ['RTO', '“Timer that remembers” (Retentive Timer On). Like a TON, but when the rung goes false it keeps its time and carries on from there next time. Only a RES clears it.', 'Total run time of a pump: RTO PUMP_HRS, and RES it after a service.'],
    ['CTU', '“Count up”. Adds 1 each time its rung goes from false to true. DN turns on when .ACC reaches .PRE.', 'CTU CTR0 preset 5: CTR0.DN after 5 boxes.'],
    ['CTD', '“Count down”. Takes 1 off .ACC each time its rung goes from false to true. A CTU and a CTD on the same counter count up and down.', 'Cases into a buffer: CTU BUFFER. Cases out: CTD BUFFER. BUFFER.ACC is how many are inside.'],
    ['RES', '“Reset” clears a timer or counter back to 0 and turns off its DN bit.', 'START → RES CTR0 starts a new batch.'],
    ['MOV', '“Copy a number” (Move). While its rung is true it copies the source (a number or a tag) into the destination tag every scan. When the rung goes false the destination keeps the last number, so give every case its own MOV rung.', 'MOV 30 → FIRE_RATE sets the burner to low fire.'],
    ['ADD SUB MUL DIV', 'Math: Dest = Source A + - × ÷ Source B, every scan the rung is true. A DINT holds whole numbers (a REAL put into a DINT is rounded). A DIV with only whole numbers drops the fraction. Dividing by zero is a minor fault, and the destination keeps its old value.', 'Behind an ONS, ADD COUNT 1 → COUNT adds one per press.'],
    ['CPT', '“Formula” (Compute). Works out an expression with tags, numbers, + - * / and brackets, and puts the answer in the destination tag.', '(TEMP_RAW - 4.0) * (150.0 - 0.0) / (20.0 - 4.0) + 0.0 → TEMP'],
    ['Scaling', 'An analog input card (5069-IF8) reads a transmitter as a current from 4.0 to 20.0 mA. The program scales it into real units with a CPT: Scaled = (Raw - 4.0) × (High - Low) / (20.0 - 4.0) + Low. Low and High are the transmitter range from the drawings.', 'A 0 to 150 °C transmitter at 12.0 mA: (12.0 - 4.0) × 150.0 / 16.0 = 75.0 °C.'],
    ['PID', '“Control loop” (PID). Every scan it compares the measurement (process value, PV) with the setpoint (SP) and sets an analog output from 0 to 100 %. Kp (proportional gain) reacts to how far off it is now. Ki (integral gain, per second) keeps pushing while there is any error left, until the error is zero. Too much Kp or Ki makes the loop overshoot and swing. The action picks which way it works: E = SP − PV gives more output when the PV is under the setpoint (a heater, a dosing pump); E = PV − SP gives more output when the PV is over it (a cooling valve). In Studio 5000 that is the PID\'s .CA bit. When the rung is false the loop is off and the output is 0.'],
    ['GSV', '“Module status” (Get System Value). Reads something the controller keeps about itself or one of its modules into a tag. Class Module, Instance VB1 (a module in the I/O tree): FaultCode is 0 while the connection runs and 16#0203 (515) once it timed out; EntryStatus is 16#4000 (16384) Running, 16#1000 Faulted, 16#3000 Connecting (only bits 12 to 15 count). Rockwell says to test FaultCode for not 0 (or EntryStatus for Running), not EntryStatus for Faulted: the module leaves Faulted while it tries again.', 'GSV Module VB1 FaultCode VB1_FAULT, then NEQ VB1_FAULT 0: VB1 is lost, stop the filler.'],
    ['BSL', '“Shift the bits” (Bit Shift Left). A shift register is a row of bits, one per product position. Each time its rung goes from false to true, every bit moves up one place and the source bit goes into bit 0. Clock it once per product step, and a bit follows its product down the line.', 'Clock BSL TRACK with the timing screw pulse, source BAD: TRACK.4 is the bottle four pockets later, at the reject pusher.'],
    ['BRANCH', 'A branch is a second path around a piece. Power gets through if either path is true. That is an OR.', 'START OR MOTOR is the seal-in that keeps a motor running.'],
    ['Seal-in', 'A branch around START with the output’s own contact. Once on, the output holds itself on until something in series (like STOP) breaks the rung.', 'START (or MOTOR) and STOP → MOTOR.'],
    ['Interlock', 'A contact in series that blocks an output when it is not safe or not ready.', 'Is it off? LIGHT CURTAIN BROKEN, before the gantry motor.'],
    ['DN EN TT', 'Members of a TIMER or COUNTER tag. .DN is done, .EN is enabled (rung true), .TT is timing. A COUNTER has .CU and .CD for its count up and count down rungs.', 'XIC TMR0.DN does something once the time is up.'],
    ['Preset / Accum', '.PRE is the target. .ACC is where the timer or counter is now. Timers count in milliseconds.', 'Preset 2000 ms, Accum 750: three-quarters of a second gone.']
  ];

  // The small line under a tag in a picker: its I/O point, or what kind of tag it is
  function subOf(a) {
    const e = P.TAGS[a];
    if (e && e.alias) return e.alias.replace(/\.Data$/, '');
    const mem = /^(?:T4|C5):\d+[/.](\w+)$/.exec(a); if (mem) return MEMBER_WORDS[mem[1]] || mem[1];
    if (/^B3:1\//.test(a)) return 'TRACK bit';
    if (/^B3:2\//.test(a)) return 'TRACK2 bit';
    if (/^I:1\./.test(a)) return 'REAL, scaled';
    return P.typeOf(a);
  }
  const GROUPS = [[/^I:0\//, 'Inputs (Local:1)'], [/^O:0\//, 'Outputs (Local:2)'], [/^IR:/, 'Analog in, raw mA (Local:3)'], [/^I:1\./, 'Analog in, scaled'], [/^O:1\./, 'Analog out (Local:4)'],
    [/^VFD\d:O\./, 'Drive outputs (EtherNet/IP)'], [/^VFD\d:I\./, 'Drive inputs (EtherNet/IP)'], [/^[A-Z][A-Za-z]*_HS\./, 'Handshakes (produced and consumed)'],
    [/^B3:0\//, 'BOOL tags'], [/^B3:1/, 'TRACK'], [/^B3:2/, 'TRACK2'], [/^T4:/, 'TIMER tags'], [/^C5:/, 'COUNTER tags'], [/^N7:/, 'DINT tags'], [/^F8:/, 'REAL tags']];
  const groupOf = a => (GROUPS.find(g => g[0].test(a)) || [null, 'Other'])[1];
  function addrOptions(list, sel) {
    let html = '', cur = '';
    list.forEach(a => {
      const g = groupOf(a);
      if (g !== cur) { if (cur) html += '</optgroup>'; html += `<optgroup label="${g}">`; cur = g; }
      html += `<option value="${a}" ${a === sel ? 'selected' : ''}>${esc(P.tagOf(a))}  (${esc(subOf(a))})</option>`;
    });
    return html + '</optgroup>';
  }
  const baseOf = a => { const m = /^((?:T4|C5):\d+)[/.]/.exec(a); return m ? m[1] : a; };
  const named = a => P.TAGS[a] && !P.TAGS[a].spare;
  // Tag chips: I/O, named tags and tags the program uses as big buttons (of a timer or counter only .DN), the rest
  // in an "Other" list, and + New tag buttons for the data types this operand takes.
  function chips(list, sel, attr, used, newTypes) {
    const big = list.filter(a => {
      if (a === sel || /^([IO]:[01]|IR:)/.test(a) || named(a)) return true;
      const mem = /^(?:T4|C5):\d+\/(\w+)$/.exec(a);
      if (mem) return mem[1] === 'DN' && (named(baseOf(a)) || (used && used.has(baseOf(a))));
      return !!(used && used.has(baseOf(a)));
    });
    const btn = a => `<button class="chip${a === sel ? ' on' : ''}" ${attr}="${a}" title="${esc((P.TAGS[a] && P.TAGS[a].desc) || P.tagOf(a))}"><b>${esc(P.tagOf(a))}</b><small>${esc(subOf(a))}</small></button>`;
    const others = list.filter(a => !big.includes(a));
    const other = others.length ? `<label class="other">Other <select data-other="${attr}"><option value="">tag…</option>${addrOptions(others, '')}</select></label>` : '';
    const nt = [].concat(newTypes || []).map(t => `<button class="chip newtag" data-newtag="${t}" data-for="${attr}"><b>+ New tag</b><small>${t}</small></button>`).join('');
    return `<div class="chips">${big.map(btn).join('')}${other}${nt}</div>`;
  }
  // A number typed in an instruction, or a tag, as the player sees it
  const opText = x => x === undefined || x === null || x === '' ? '' : P.isLit(x) ? String(x) : P.tagOf(x);
  const NUMERIC = a => ['DINT', 'INT', 'REAL'].includes(P.typeOf(a)); // INT: a drive's words (Part 5d)
  // Break a long CPT expression into lines that fit its box
  function wrap(s, n) {
    const out = []; let line = '';
    for (const w of String(s).split(' ')) { if (line && (line + ' ' + w).length > n) { out.push(line); line = w; } else line = line ? line + ' ' + w : w; }
    if (line) out.push(line);
    return out;
  }
  const fit = (t, px, per) => t.length * per > px ? ` textLength="${px}" lengthAdjust="spacingAndGlyphs"` : '';
  // A tag's value now, for the tag list and the rungs
  function valueOf(plc, id) {
    const ty = P.typeOf(id);
    if (ty === 'BOOL') return plc.read(id) ? '1' : '0';
    if (ty === 'TIMER') { const t = plc.timer(id); return t ? `${Math.round(t.acc)} / ${t.pre} ms${t.dn ? ' DN' : ''}` : ''; }
    if (ty === 'COUNTER') { const c = plc.counter(id); return c ? `${c.acc} / ${c.pre}${c.dn ? ' DN' : ''}` : ''; }
    const v = P.lx.fmt(plc.word(id), id);
    return /^IR:/.test(id) ? v + ' mA' : v;
  }

  class LadderEditor {
    constructor(host, opts) {
      this.host = host; this.opts = opts;
      this.tool = 'SELECT'; this.addr = 'I:0/0'; this.sel = null; this.branchStart = null;
      this.cmp = { op: 'GRT', addr: '', k: 60 };
      this.prog = P.clone(opts.program);
      this.undoStack = [];
      this.drag = null; this.step = null; this.forces = {}; this.newTag = null; this.tagForm = null; this.livePlc = null;
      let ui = {}; try { ui = JSON.parse(localStorage.getItem(P.profiles ? P.profiles.uiKey() : 'plcfactory.ui')) || {}; } catch (e) { ui = {}; }
      this.zoom = ui.zoom || 1; this.paper = ui.paper !== false; this.plcNames = !!ui.plcNames;
      host.innerHTML = `
        <div class="lad-bar">
          <div class="stepper" role="group" aria-label="Slow-motion scan"><button id="lad-step" title="Solve the next rung only">Step 1 rung</button><button id="lad-stepscan" title="Finish this scan">Step 1 scan</button><button id="lad-resume" hidden>Run normally</button></div>
          <div class="acts"><button id="lad-tags" title="Controller tags: every tag in this PLC, and make your own">Tags</button><button id="lad-names" title="Show friendly names or PLC instruction names first">PLC names</button><button id="lad-gl">Glossary</button><span class="zoom" role="group" aria-label="Zoom"><button id="lad-zo" aria-label="Zoom out">A−</button><button id="lad-zi" aria-label="Zoom in">A+</button></span><button id="lad-theme">Dark view</button><button id="lad-undo">Undo</button><button id="lad-add">Add rung</button><button id="lad-dl" class="primary">Download to PLC</button></div>
          <div class="lad-step" id="lad-stepinfo" hidden></div>
        </div>
        <div class="lad-work">
          <div class="palette" id="lad-pal" role="toolbar" aria-label="Ladder pieces"></div>
          <div class="lad-main">
            <div class="lad-insp" id="lad-insp"></div>
            <div class="lad-rungs" id="lad-rungs"></div>
          </div>
          <aside class="lad-gloss" id="lad-gloss" hidden><div class="gh"><b>Glossary</b><button id="lad-glx" aria-label="Close glossary">✕</button></div>
            ${GLOSSARY.map(([t, d, ex]) => `<div class="ge" data-term="${esc(t)}"><h4>${esc(t)}</h4><p>${esc(d)}</p>${ex ? `<p class="ex">Example: ${esc(ex)}</p>` : ''}</div>`).join('')}</aside>
          <aside class="lad-gloss lad-tags" id="lad-tagbox" hidden></aside>
        </div>`;
      this.rungsEl = host.querySelector('#lad-rungs');
      this.inspEl = host.querySelector('#lad-insp');
      this.palEl = host.querySelector('#lad-pal');
      this.glEl = host.querySelector('#lad-gloss');
      this.tagEl = host.querySelector('#lad-tagbox');
      this.renderPalette();
      host.querySelector('#lad-add').onclick = () => { this.push(); const i = this.sel ? this.sel.r + 1 : this.prog.rungs.length; this.prog.rungs.splice(i, 0, P.newRung()); this.sel = { r: i, coil: true }; this.changed(); };
      host.querySelector('#lad-undo').onclick = () => { if (this.undoStack.length) { this.prog = JSON.parse(this.undoStack.pop()); this.sel = null; this.changed(); } };
      host.querySelector('#lad-dl').onclick = () => opts.download(P.clone(this.prog));
      host.querySelector('#lad-gl').onclick = () => this.glossary();
      host.querySelector('#lad-glx').onclick = () => { this.glEl.hidden = true; };
      host.querySelector('#lad-tags').onclick = () => { this.tagEl.hidden = !this.tagEl.hidden; if (!this.tagEl.hidden) { this.glEl.hidden = true; this.renderTags(); } };
      const stepBtn = (id, what) => host.querySelector(id).onclick = () => this.stepView(opts.step ? opts.step(what) : null);
      stepBtn('#lad-step', 'rung'); stepBtn('#lad-stepscan', 'scan'); stepBtn('#lad-resume', 'resume');
      const saveUi = () => { try { localStorage.setItem(P.profiles ? P.profiles.uiKey() : 'plcfactory.ui', JSON.stringify({ zoom: this.zoom, paper: this.paper, plcNames: this.plcNames })); } catch (e) { /* not saved */ } };
      const applyView = () => {
        this.rungsEl.style.setProperty('--lz', this.zoom);
        this.rungsEl.classList.toggle('paper', this.paper);
        host.querySelector('#lad-theme').textContent = this.paper ? 'Dark view' : 'Paper view';
        host.querySelector('#lad-names').textContent = this.plcNames ? 'Friendly names' : 'PLC names';
        this.palEl.classList.toggle('mn', this.plcNames);
        saveUi();
      };
      host.querySelector('#lad-zi').onclick = () => { this.zoom = Math.min(1.8, +(this.zoom + 0.15).toFixed(2)); applyView(); };
      host.querySelector('#lad-zo').onclick = () => { this.zoom = Math.max(0.7, +(this.zoom - 0.15).toFixed(2)); applyView(); };
      host.querySelector('#lad-theme').onclick = () => { this.paper = !this.paper; applyView(); };
      host.querySelector('#lad-names').onclick = () => { this.plcNames = !this.plcNames; applyView(); this.renderInspector(); };
      applyView();
      this.rungsEl.addEventListener('click', e => { if (this.suppressClick) { this.suppressClick = false; return; } this.onClick(e); });
      this.rungsEl.addEventListener('change', e => {
        const t = e.target;
        if (t.dataset.comment !== undefined) { this.push(); this.prog.rungs[+t.dataset.comment].comment = t.value; this.changed(false); }
      });
      // Drag and drop: from the palette, or (mouse) an existing piece on a rung.
      this.palEl.addEventListener('pointerdown', e => {
        const b = e.target.closest('[data-piece]'); if (!b) return;
        e.preventDefault();
        this.drag = { tool: b.dataset.piece, x0: e.clientX, y0: e.clientY, moved: false, from: 'pal' };
      });
      this.rungsEl.addEventListener('pointerdown', e => {
        if (e.pointerType !== 'mouse' || e.button !== 0 || this.tool !== 'SELECT') return;
        const k = e.target.closest('[data-k="cell"]'); if (!k) return;
        const r = +k.dataset.r, row = +k.dataset.row, c = +k.dataset.c, cell = this.prog.rungs[r].rows[row][c];
        if (!cell || !cell.addr) return;
        this.drag = { tool: 'MOVE', src: { r, row, c }, x0: e.clientX, y0: e.clientY, moved: false, from: 'rung' };
      });
      document.addEventListener('pointermove', e => this.dragMove(e));
      document.addEventListener('pointerup', e => this.dragEnd(e));
      document.addEventListener('pointercancel', () => this.dragCancel());
      const bar = host.querySelector('.lad-bar');
      if (root.ResizeObserver) new ResizeObserver(() => host.style.setProperty('--barh', bar.offsetHeight + 'px')).observe(bar);
      this.render();
    }

    renderPalette() {
      this.palEl.innerHTML = `<button class="piece sel-tool" data-piece="SELECT">${ic(ICONS.SELECT)}<span><b>Point and change</b><small>select</small></span></button>` +
        PIECES.filter(p => !p.needs || (p.needs === 'pid' ? P.AO_ADDRS.length : p.needs === 'mods' ? P.MODULES.length : P.SHIFT_ADDRS.length)).map(p => p.grp ? `<div class="pg">${p.grp}</div>` :
          `<button class="piece" data-piece="${p.id}" title="${esc(p.name)} (${esc(p.mn)})">${ic(ICONS[p.id])}<span><b>${esc(p.name)}</b><small>${esc(p.mn)}</small><i>${esc(p.mn)}</i></span></button>`).join('');
      this.palEl.querySelectorAll('[data-piece]').forEach(b => b.classList.toggle('on', b.dataset.piece === this.tool));
    }

    glossary(term) {
      this.glEl.hidden = false; this.tagEl.hidden = true;
      this.glEl.querySelectorAll('.ge').forEach(x => x.classList.toggle('hl', x.dataset.term === term));
      const t = term && this.glEl.querySelector(`.ge[data-term="${term}"]`);
      if (t) t.scrollIntoView({ block: 'nearest' });
    }

    load(p) {
      this.prog = P.clone(p); this.prog.rungs.forEach(P.normalizeRung);
      this.undoStack = []; this.sel = null; this.branchStart = null; this.step = null; this.newTag = null; this.tagForm = null;
      this.renderPalette(); this.render(); if (!this.tagEl.hidden) this.renderTags();
    }
    setProgram(p) { this.push(); this.prog = P.clone(p); this.prog.rungs.forEach(P.normalizeRung); this.sel = null; this.changed(); }
    push() { this.undoStack.push(JSON.stringify(this.prog)); if (this.undoStack.length > 60) this.undoStack.shift(); }
    // onChange first: main.js rebuilds the tag database from the program's own tags before the rungs are drawn again
    changed(rerender = true) { this.opts.onChange(P.clone(this.prog)); if (rerender) { this.render(); if (!this.tagEl.hidden) this.renderTags(); } }

    // ----- drag and drop -----
    dragMove(e) {
      const d = this.drag; if (!d) return;
      if (!d.moved) {
        if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 7) return;
        d.moved = true; d.prevTool = this.tool; this.tool = d.tool === 'MOVE' ? 'MOVE' : d.tool; this.moveSrc = d.src; this.branchStart = null;
        const p = PIECE[d.tool], cell = d.src && this.prog.rungs[d.src.r].rows[d.src.row][d.src.c];
        d.ghost = document.createElement('div'); d.ghost.className = 'lad-ghost';
        d.ghost.innerHTML = p ? `${ic(ICONS[p.id])}<b>${esc(p.name)}</b>` : `${ic(ICONS[cell.op] || ICONS.CMP)}<b>${esc(P.tagOf(cell.addr) || cell.addr)}</b>`;
        document.body.appendChild(d.ghost); document.body.classList.add('dragging');
        this.render();
      }
      d.ghost.style.transform = `translate(${e.clientX + 12}px, ${e.clientY + 12}px)`;
      const t = this.targetAt(e);
      if (d.hov && d.hov !== t) d.hov.classList.remove('hov');
      if (t) t.classList.add('hov'); d.hov = t;
    }
    targetAt(e) {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      return el && el.closest ? el.closest('#lad-rungs [data-k]') : null;
    }
    dragEnd(e) {
      const d = this.drag; if (!d) return;
      this.drag = null;
      if (!d.moved) { if (d.from === 'pal') this.pickTool(d.tool); return; }
      const t = this.targetAt(e);
      d.ghost.remove(); document.body.classList.remove('dragging');
      this.tool = d.prevTool === 'MOVE' ? 'SELECT' : d.prevTool; this.moveSrc = null;
      if (d.from === 'rung') this.suppressClick = true;
      if (!t) { this.render(); return; }
      if (!t.classList.contains('ok')) { this.opts.toast(this.whyNot(d.tool, t)); this.render(); return; }
      this.place(d.tool, t, d.src, true);
    }
    dragCancel() { const d = this.drag; this.drag = null; if (d && d.ghost) { d.ghost.remove(); document.body.classList.remove('dragging'); this.tool = d.prevTool || 'SELECT'; this.moveSrc = null; this.render(); } }

    setForces(f) { const ch = JSON.stringify(f) !== JSON.stringify(this.forces); this.forces = f; if (ch) this.render(); }
    fmark(addr, x, y) { return addr in this.forces ? `<rect class="fzb" x="${x - 9}" y="${y - 9}" width="38" height="16" rx="3" opacity=".25"/><text class="fz" x="${x + 10}" y="${y + 3}">F ${this.forces[addr] ? 'ON' : 'OFF'}</text>` : ''; }

    pickTool(id) {
      this.tool = (this.tool === id && id !== 'SELECT') ? 'SELECT' : id;
      this.branchStart = null; this.render();
    }

    // Which spots can this piece snap into? (Wiring mistakes are not allowed; logic mistakes are.)
    canDrop(tool, k, rung) {
      const kind = k.dataset.k, p = PIECE[tool];
      const ty = tool === 'MOVE' ? 'contact' : p ? p.kind : '';
      if (kind === 'link') return ty === 'erase';
      if (kind === 'coil') return ty === 'out';
      const row = +k.dataset.row, c = +k.dataset.c, cell = rung.rows[row][c];
      const onPath = row === 0 || this.inBranch(rung, row, c);
      if (ty === 'contact') {
        if (tool === 'MOVE' && this.moveSrc && this.moveSrc.r === +k.dataset.r && this.moveSrc.row === row && this.moveSrc.c === c) return false;
        return onPath;
      }
      if (ty === 'branch') return onPath;
      if (ty === 'wire') return row > 0 && onPath && !(cell && cell.op === 'WIRE');
      if (ty === 'erase') return !!cell && !(row === 0 && cell.op === 'WIRE');
      return false;
    }
    whyNot(tool, k) {
      const p = PIECE[tool], ty = tool === 'MOVE' ? 'contact' : p ? p.kind : '';
      if (k.dataset.k === 'coil') return ty === 'contact' ? 'Checks go in the middle of the rung. The right end is for the output, the thing the rung does.' : 'That can’t go there.';
      if (ty === 'out') return 'Outputs go at the right end of the rung, in the output spot.';
      if (+k.dataset.row > 0) return 'That spot is not on a power path yet. Drag a Branch onto a piece first, then fill the branch.';
      return 'That piece can’t go there. Drop it on a green spot.';
    }

    onClick(e) {
      const btn = e.target.closest('[data-ract]');
      if (btn) {
        const i = +btn.dataset.r, R = this.prog.rungs;
        this.push();
        if (btn.dataset.ract === 'del') R.splice(i, 1);
        if (btn.dataset.ract === 'up' && i > 0) [R[i - 1], R[i]] = [R[i], R[i - 1]];
        if (btn.dataset.ract === 'down' && i < R.length - 1) [R[i + 1], R[i]] = [R[i], R[i + 1]];
        this.sel = null; this.changed(); return;
      }
      const k = e.target.closest('[data-k]');
      if (!k) return;
      const r = +k.dataset.r;
      if (this.tool === 'SELECT') {
        this.newTag = null;
        if (k.dataset.k === 'coil') { this.sel = { r, coil: true }; this.render(); return; }
        if (k.dataset.k !== 'cell') return;
        const row = +k.dataset.row, c = +k.dataset.c, cell = this.prog.rungs[r].rows[row][c];
        this.sel = cell && cell.addr ? { r, row, c } : null;
        if (this.sel && (cell.op === 'XIC' || cell.op === 'XIO')) this.addr = cell.addr;
        this.render(); return;
      }
      if (!k.classList.contains('ok')) { this.opts.toast(this.whyNot(this.tool, k)); return; }
      this.place(this.tool, k, null, false);
    }

    // A storage BOOL for a new ONS: the first spare BOOL, named ONS_1, ONS_2...
    onsTag() {
      const id = P.freeId('BOOL', this.prog); if (!id) return '';
      const taken = new Set(Object.values(P.TAGS).map(e => e.tag.toUpperCase()).concat(Object.values(this.prog.tags || {}).map(t => String(t.tag).toUpperCase())));
      let n = 1; while (taken.has('ONS_' + n)) n++;
      this.prog.tags = this.prog.tags || {};
      this.prog.tags[id] = { tag: 'ONS_' + n, desc: 'One-shot storage bit (only its ONS uses it)' };
      return id;
    }
    // A new spare to put the answer of math in: an F (REAL) the program does not use yet
    freeDest() {
      const used = P.usedIds(this.prog);
      return P.DEST_ADDRS.find(a => /^F8:/.test(a) && !used.has(a) && !(this.prog.tags || {})[a]) || P.DEST_ADDRS.find(a => /^F8:/.test(a)) || P.DEST_ADDRS[0];
    }

    place(tool, k, src, dropped) {
      const r = +k.dataset.r, rung = this.prog.rungs[r];
      if (k.dataset.k === 'link') { this.push(); rung.links[+k.dataset.row][+k.dataset.b] = false; this.tidy(rung); this.changed(); return; }
      if (k.dataset.k === 'coil') {
        const o = rung.out;
        if (tool === 'MATH') tool = MATH_OPS.includes(o.op) ? o.op : 'ADD';
        const d = P.OUT_OPS[tool], was = P.OUT_OPS[o.op] || {};
        const numeric = d.math || d.mov || d.expr;
        this.push();
        o.op = tool;
        if (!d.addrs.includes(o.addr)) o.addr = d.addrs.includes(this.addr) ? this.addr : d.mov && P.AO_ADDRS.length ? P.AO_ADDRS[0] : numeric ? this.freeDest() : d.gsv ? (P.freeId('DINT', this.prog) || d.addrs[0]) : d.addrs[0];
        if (d.gsv) { o.cls = 'Module'; if (!o.inst || (P.MODULES.length && !P.MODULES.includes(o.inst))) o.inst = P.MODULES[0] || ''; if (!P.GSV_ATTRS[o.attr]) o.attr = 'FaultCode'; }
        else { delete o.cls; delete o.inst; delete o.attr; }
        if (d.unit !== was.unit || !o.pre) o.pre = d.pre || 0;
        if (d.pid && !/^I:1/.test(o.src || '')) { o.src = P.WORD_ADDRS.find(x => /^I:1/.test(x)) || ''; o.kp = o.kp || 2; o.ki = o.ki || 1; }
        if (d.src && !P.CONTACT_ADDRS.includes(o.src)) o.src = P.CONTACT_ADDRS.includes('I:0/3') ? 'I:0/3' : P.CONTACT_ADDRS[0];
        if (d.math) {
          if (o.src === undefined || o.src === '' || !(P.isLit(o.src) || P.WORD_ADDRS.includes(o.src))) o.src = was.mov && o.pre !== undefined ? String(o.pre) : '0';
          if (o.srcB === undefined || o.srcB === '') o.srcB = '1';
        }
        if (d.mov && o.src !== undefined && !(P.isLit(o.src) || P.WORD_ADDRS.includes(o.src))) delete o.src;
        if (d.expr && !o.expr) o.expr = '0.0';
        if (!d.math) delete o.srcB;
        if (!d.expr) delete o.expr;
        if (!d.math && !d.mov && !d.src && !d.pid) delete o.src;
        if (!d.pid) { delete o.kp; delete o.ki; delete o.ca; }
        this.sel = { r, coil: true }; this.newTag = null; this.changed(); return;
      }
      const row = +k.dataset.row, c = +k.dataset.c, cell = rung.rows[row][c];
      switch (tool) {
        case 'XIC': case 'XIO':
          this.push(); rung.rows[row][c] = { op: tool, addr: P.CONTACT_ADDRS.includes(this.addr) ? this.addr : P.CONTACT_ADDRS[0] }; this.sel = { r, row, c }; this.changed(); break;
        case 'ONS': {
          this.push();
          const id = this.onsTag();
          if (!id) { this.undoStack.pop(); this.opts.toast('Every spare BOOL tag is in use, so there is none left to store the one-shot. Free one up first.'); return; }
          rung.rows[row][c] = { op: 'ONS', addr: id }; this.sel = { r, row, c }; this.changed();
          this.opts.toast(`One-shot added with its own storage tag ${P.tagOf(id)}. You can rename it in Tags.`); break;
        }
        case 'CMP':
          this.push(); rung.rows[row][c] = { op: this.cmp.op, addr: P.WORD_ADDRS.includes(this.cmp.addr) ? this.cmp.addr : P.WORD_ADDRS[0], k: this.cmp.k }; this.sel = { r, row, c }; this.changed(); break;
        case 'MOVE': {
          const sr = this.prog.rungs[src.r], piece = sr.rows[src.row][src.c];
          this.push();
          sr.rows[src.row][src.c] = (src.row > 0 && this.inBranch(sr, src.row, src.c)) ? { op: 'WIRE' } : null;
          rung.rows[row][c] = piece; this.tidy(sr); this.sel = { r, row, c }; this.changed(); break;
        }
        case 'WIRE':
          this.push(); rung.rows[row][c] = { op: 'WIRE' }; this.changed(); break;
        case 'ERASE':
          this.push();
          rung.rows[row][c] = (row > 0 && this.inBranch(rung, row, c) && cell.op !== 'WIRE') ? { op: 'WIRE' } : null;
          this.tidy(rung); this.sel = null; this.changed(); break;
        case 'BRANCH':
          if (dropped) { this.makeBranch(rung, row, c, c); break; }
          if (!this.branchStart || this.branchStart.r !== r || this.branchStart.row !== row) { this.branchStart = { r, row, c }; this.render(); return; }
          this.makeBranch(rung, row, Math.min(c, this.branchStart.c), Math.max(c, this.branchStart.c));
          this.branchStart = null; break;
      }
    }

    // Is this cell between two vertical links on its row (or explicitly wired)?
    inBranch(rung, row, c) {
      const L = rung.links[row - 1]; if (!L) return false;
      let left = false, right = false;
      for (let b = 0; b <= c; b++) if (L[b]) left = true;
      for (let b = c + 1; b <= COLS; b++) if (L[b]) right = true;
      return left && right;
    }

    makeBranch(rung, row, c1, c2) {
      let k = -1;
      for (let i = row + 1; i < rung.rows.length; i++) {
        let free = true; for (let c = c1; c <= c2; c++) if (rung.rows[i][c]) free = false;
        if (free) { k = i; break; }
      }
      this.push();
      if (k < 0) {
        if (rung.rows.length >= P.MAX_ROWS) { this.undoStack.pop(); this.opts.toast('This rung already has the most branches it can hold.'); this.render(); return; }
        rung.rows.push(P.newRow()); P.normalizeRung(rung); k = rung.rows.length - 1;
      }
      for (let j = row; j < k; j++) { rung.links[j][c1] = true; rung.links[j][c2 + 1] = true; }
      for (let c = c1; c <= c2; c++) rung.rows[k][c] = { op: 'WIRE' };
      this.changed();
      this.opts.toast('Branch added. Now place a contact on it.');
    }

    // Drop empty branch rows at the bottom.
    tidy(rung) {
      while (rung.rows.length > 1) {
        const last = rung.rows.length - 1;
        const empty = rung.rows[last].every(x => !x) && !rung.links[last - 1].some(Boolean);
        if (!empty) break;
        rung.rows.pop(); P.normalizeRung(rung);
      }
    }

    pieceName(op) { const p = pieceOf(op); return p ? (this.plcNames ? `${op} <small>${esc(p.name)}</small>` : `${esc(p.name)} <small>${op}</small>`) : op; }

    // ----- making your own tags -----
    makeTag(type, name, desc) {
      name = String(name || '').trim().toUpperCase();
      const why = P.nameProblem(name); if (why) return { err: why };
      const id = P.freeId(type, this.prog); if (!id) return { err: `Every spare ${type} tag is in use. Delete one of your own ${type} tags first.` };
      this.prog.tags = this.prog.tags || {};
      this.prog.tags[id] = { tag: name, desc: String(desc || '').trim() };
      return { id, name };
    }
    // The New tag form in the inspector, under a tag picker
    newTagRow() {
      const nt = this.newTag; if (!nt) return '';
      return `<div class="ir newtag-row"><span class="il">New ${nt.type}</span><div class="chips"><input id="nt-name" value="${esc(nt.name || '')}" placeholder="NAME_OF_TAG" maxlength="40" autocomplete="off" spellcheck="false" aria-label="New tag name">
        <input id="nt-desc" value="${esc(nt.desc || '')}" placeholder="What it is for (optional)" maxlength="80" aria-label="New tag description"><button id="nt-ok" class="primary">Create</button><button id="nt-x" class="ghost">Cancel</button>${nt.err ? `<span class="nt-err">${esc(nt.err)}</span>` : ''}</div></div>`;
    }
    bindNewTag(apply) {
      const el = this.inspEl;
      el.querySelectorAll('[data-newtag]').forEach(b => b.onclick = () => { this.newTag = { type: b.dataset.newtag, for: b.dataset.for }; this.renderInspector(); const n = el.querySelector('#nt-name'); if (n) n.focus(); });
      const ok = el.querySelector('#nt-ok'); if (!ok) return;
      const go = () => {
        const nt = this.newTag; nt.name = el.querySelector('#nt-name').value; nt.desc = el.querySelector('#nt-desc').value;
        this.push();
        const r = this.makeTag(nt.type, nt.name, nt.desc);
        if (r.err) { this.undoStack.pop(); nt.err = r.err; this.renderInspector(); const n = el.querySelector('#nt-name'); if (n) n.focus(); return; }
        this.newTag = null; apply(nt.for, r.id); this.changed();
        this.opts.toast(`New ${nt.type} tag ${r.name} made.`);
      };
      ok.onclick = go;
      el.querySelector('#nt-name').onkeydown = e => { if (e.key === 'Enter') go(); };
      el.querySelector('#nt-x').onclick = () => { this.newTag = null; this.renderInspector(); };
    }
    // A number or a tag typed in an operand box: { v } (a number string or the tag's id) or { err }
    operand(text) {
      const t = String(text || '').trim();
      if (!t) return { err: 'Type a number or a tag name.' };
      if (P.isLit(t)) return { v: t };
      const id = P.idOf(t);
      if (!id) return { err: `There is no tag called ${t.toUpperCase()} in this PLC. Make it in Tags first.` };
      if (!NUMERIC(id)) return { err: `${P.tagOf(id)} is a ${P.typeOf(id)}. This needs a number, or a DINT, INT or REAL tag.` };
      return { v: id };
    }

    renderInspector() {
      const s = this.sel, el = this.inspEl;
      const what = g => `<button class="ghost wi" data-gl="${g}">What is this?</button>`;
      const used = P.usedIds(this.prog);
      if (s && s.coil && this.prog.rungs[s.r]) {
        const o = this.prog.rungs[s.r].out, def = P.OUT_OPS[o.op] || {};
        const numeric = def.math || def.mov || def.expr;
        const show = k => (k !== 'BSL' || P.SHIFT_ADDRS.length) && (k !== 'PID' || P.AO_ADDRS.length) && (k !== 'GSV' || P.MODULES.length || o.op === 'GSV') && !['SUB', 'MUL', 'DIV'].includes(k);
        const outs = Object.keys(P.OUT_OPS).filter(show).map(k => {
          const kk = k === 'ADD' ? 'MATH' : k, on = kk === 'MATH' ? MATH_OPS.includes(o.op) : k === o.op, pc = PIECE[kk];
          return `<button class="chip op${on ? ' on' : ''}" data-oop="${kk}">${ic(ICONS[kk])}<b>${esc(this.plcNames ? pc.mn : pc.name)}</b><small>${esc(this.plcNames ? pc.name : pc.mn)}</small></button>`;
        }).join('');
        const newTypes = ['OTE', 'OTL', 'OTU'].includes(o.op) ? 'BOOL' : ['TON', 'TOF', 'RTO'].includes(o.op) ? 'TIMER' : ['CTU', 'CTD'].includes(o.op) ? 'COUNTER' : numeric ? ['REAL', 'DINT'] : def.gsv ? 'DINT' : '';
        const label = ['TON', 'TOF', 'RTO'].includes(o.op) ? 'Timer' : ['CTU', 'CTD'].includes(o.op) ? 'Counter' : o.op === 'RES' ? 'Clears' : o.op === 'BSL' ? 'Array' : numeric || def.gsv ? 'Dest' : o.op === 'PID' ? 'Output' : 'Tag';
        let extra = '';
        if (def.math) extra = `<div class="ir"><span class="il">Math</span><div class="chips">${MATH_OPS.map(k => `<button class="chip${k === o.op ? ' on' : ''}" data-mop="${k}"><b>${k}</b><small>${MATH_WORDS[k]}</small></button>`).join('')}</div></div>
          <div class="ir"><span class="il">Source A</span><label><input id="in-sa" value="${esc(opText(o.src))}" placeholder="number or tag" spellcheck="false" autocomplete="off"></label><span class="il">Source B</span><label><input id="in-sb" value="${esc(opText(o.srcB))}" placeholder="number or tag" spellcheck="false" autocomplete="off"></label></div>`;
        if (def.mov) extra = `<div class="ir"><span class="il">Source</span><label><input id="in-ms" value="${esc(o.src !== undefined && o.src !== '' ? opText(o.src) : String(o.pre === undefined ? 0 : o.pre))}" placeholder="number or tag" spellcheck="false" autocomplete="off"></label><small class="help">A number, or a tag to copy from.</small></div>`;
        if (def.expr) {
          const ce = P.compileExpr(o.expr);
          extra = `<div class="ir"><span class="il">Expression</span><label class="wide"><input id="in-ex" value="${esc(P.exprText(o.expr))}" placeholder="(TEMP_RAW - 4.0) * (150.0 - 0.0) / (20.0 - 4.0) + 0.0" spellcheck="false" autocomplete="off"></label></div>
          <div class="ir"><span class="il"></span><small class="help">Tags, numbers, + - * / and ( ). To scale a 4-20 mA input: (RAW - 4.0) * (HIGH - LOW) / (20.0 - 4.0) + LOW, with the transmitter range from the drawings.${ce.err ? ` <b class="nt-err">${esc(ce.err)}</b>` : ''}</small></div>`;
        }
        const pidRows = def.pid ? `<div class="ir"><span class="il">PV</span>${chips(P.WORD_ADDRS.filter(a => /^I:1/.test(a)), o.src, 'data-osrc')}</div>
            <div class="ir"><span class="il">Loop</span><label>SP <input id="in-sp" type="number" step="0.1" value="${o.pre}"></label> <label>Kp <input id="in-kp" type="number" step="0.5" min="0" value="${o.kp || 0}"></label> <label>Ki <input id="in-ki" type="number" step="0.5" min="0" value="${o.ki || 0}"></label></div>
            <div class="ir"><span class="il">Action</span><div class="chips"><button data-ca="0" class="chip${o.ca ? '' : ' on'}" title="More output when the PV is under the setpoint: a heater, a dosing pump"><b>E = SP − PV</b><small>.CA 0: a heater</small></button><button data-ca="1" class="chip${o.ca ? ' on' : ''}" title="More output when the PV is over the setpoint: a cooling valve"><b>E = PV − SP</b><small>.CA 1: a cooling valve</small></button></div></div>` : '';
        // (step 6 Part 5c) GSV: class Module, the module (instance) and what to read (attribute)
        const mods = P.MODULES.length ? P.MODULES : (o.inst ? [o.inst] : []);
        const gsvRows = def.gsv ? `<div class="ir"><span class="il">Class</span><span class="il-v"><b>Module</b> <small class="help">a module in this controller's I/O tree</small></span></div>
            <div class="ir"><span class="il">Instance</span><div class="chips">${mods.length ? mods.map(x => `<button class="chip${x === o.inst ? ' on' : ''}" data-ginst="${esc(x)}"><b>${esc(x)}</b><small>${esc(x === 'VB1' ? 'valve bank' : x === 'RIO1' ? 'ArmorBlock' : 'module')}</small></button>`).join('') : '<small class="help">No network modules in this controller\'s I/O tree.</small>'}</div></div>
            <div class="ir"><span class="il">Attribute</span><div class="chips">${Object.keys(P.GSV_ATTRS).map(k => `<button class="chip${k === o.attr ? ' on' : ''}" data-gattr="${k}" title="${esc(P.GSV_ATTRS[k])}"><b>${k}</b><small>${k === 'FaultCode' ? '0 while it runs' : '16#4000 Running'}</small></button>`).join('')}</div></div>` : '';
        const preRow = def.pre && !def.pid && !def.mov ? `<div class="ir"><span class="il">${def.unit === 'bits' ? 'Length' : 'Preset'}</span><label><input id="in-pre" type="number" min="1" step="${def.unit === 'ms' ? 100 : 1}" value="${o.pre}"> ${def.unit === 'ms' ? `ms <small>(${(o.pre / 1000).toFixed(1)} s)</small>` : esc(def.unit || '')}</label></div>` : '';
        el.innerHTML = `<div class="ih"><b>Rung ${s.r} output:</b> ${this.pieceName(o.op)} <small>${esc(def.name || '')}</small> ${what(pieceOf(o.op).g)}</div>
          <div class="ir"><span class="il">Does</span><div class="chips">${outs}</div></div>
          ${extra}
          <div class="ir"><span class="il">${label}</span>${chips(numeric ? P.DEST_ADDRS : def.addrs, o.addr, 'data-oaddr', used, newTypes)}</div>
          ${def.src ? `<div class="ir"><span class="il">Bit in</span>${chips(P.CONTACT_ADDRS, o.src, 'data-osrc', used)}</div>` : ''}
          ${pidRows}${gsvRows}${preRow}${this.newTagRow()}`;
        el.querySelectorAll('[data-oop]').forEach(b => b.onclick = () => this.place(b.dataset.oop, { dataset: { k: 'coil', r: s.r } }));
        el.querySelectorAll('[data-mop]').forEach(b => b.onclick = () => { this.push(); o.op = b.dataset.mop; this.changed(); });
        const setA = a => { if (!a) return; this.push(); o.addr = a; this.changed(); };
        el.querySelectorAll('button[data-oaddr]').forEach(b => b.onclick = () => setA(b.dataset.oaddr));
        const oth = el.querySelector('[data-other="data-oaddr"]'); if (oth) oth.onchange = e => setA(e.target.value);
        el.querySelectorAll('button[data-osrc]').forEach(b => b.onclick = () => { this.push(); o.src = b.dataset.osrc; this.changed(); });
        const osel = el.querySelector('[data-other="data-osrc"]'); if (osel) osel.onchange = e => { if (e.target.value) { this.push(); o.src = e.target.value; this.changed(); } };
        const num = (id, f) => { const n = el.querySelector(id); if (n) n.onchange = e => { this.push(); f(+e.target.value || 0); this.changed(); }; };
        num('#in-sp', v => o.pre = v); num('#in-kp', v => o.kp = Math.max(0, v)); num('#in-ki', v => o.ki = Math.max(0, v));
        el.querySelectorAll('button[data-ca]').forEach(b => b.onclick = () => { this.push(); if (b.dataset.ca === '1') o.ca = 1; else delete o.ca; this.changed(); });
        el.querySelectorAll('button[data-ginst]').forEach(b => b.onclick = () => { this.push(); o.inst = b.dataset.ginst; this.changed(); });
        el.querySelectorAll('button[data-gattr]').forEach(b => b.onclick = () => { this.push(); o.attr = b.dataset.gattr; this.changed(); });
        const pre = el.querySelector('#in-pre');
        if (pre) pre.onchange = e => { this.push(); o.pre = Math.max(1, +e.target.value | 0); this.changed(); };
        const opIn = (id, f, back) => { const n = el.querySelector(id); if (n) n.onchange = e => { const r = this.operand(e.target.value); if (r.err) { this.opts.toast(r.err, 'warn'); e.target.value = back(); return; } this.push(); f(r.v); this.changed(); }; };
        opIn('#in-sa', v => o.src = v, () => opText(o.src)); opIn('#in-sb', v => o.srcB = v, () => opText(o.srcB));
        opIn('#in-ms', v => { if (P.isLit(v)) { delete o.src; o.pre = parseFloat(v); } else o.src = v; }, () => o.src ? opText(o.src) : String(o.pre));
        const ex = el.querySelector('#in-ex');
        if (ex) ex.onchange = e => { const r = P.exprFromText(e.target.value); if (r.err) { this.opts.toast('CPT: ' + r.err, 'warn'); return; } this.push(); o.expr = r.expr; this.changed(); };
        this.bindNewTag((f, id) => { if (f === 'data-oaddr') o.addr = id; });
        this.bindWhat(); return;
      }
      const cell = s && !s.coil && this.prog.rungs[s.r] ? this.prog.rungs[s.r].rows[s.row][s.c] : null;
      if (cell && P.CMP_OPS[cell.op]) {
        el.innerHTML = `<div class="ih"><b>Rung ${s.r} check:</b> ${this.pieceName(cell.op)} ${what('CMP')}</div>
          <div class="ir"><span class="il">Source A</span>${chips(P.WORD_ADDRS, cell.addr, 'data-cmpa', used, ['REAL', 'DINT'])}</div>
          <div class="ir"><span class="il">Test</span><div class="chips">${Object.keys(P.CMP_OPS).map(k => `<button class="chip${k === cell.op ? ' on' : ''}" data-cmpop="${k}"><b>${P.CMP_OPS[k]} ${this.plcNames ? k : CMP_WORDS[k]}</b><small>${this.plcNames ? CMP_WORDS[k] : k}</small></button>`).join('')}</div></div>
          <div class="ir"><span class="il">Source B</span><label><input id="in-cmpk" value="${esc(opText(cell.k))}" placeholder="number or tag" spellcheck="false" autocomplete="off"></label><small class="help">A number, or another tag to compare with.</small></div>${this.newTagRow()}`;
        const upd = f => v => { this.push(); f(v); Object.assign(this.cmp, { op: cell.op, addr: cell.addr, k: cell.k }); this.changed(); };
        el.querySelectorAll('button[data-cmpa]').forEach(b => b.onclick = () => upd(v => cell.addr = v)(b.dataset.cmpa));
        const oth = el.querySelector('[data-other="data-cmpa"]'); if (oth) oth.onchange = e => { if (e.target.value) upd(v => cell.addr = v)(e.target.value); };
        el.querySelectorAll('[data-cmpop]').forEach(b => b.onclick = () => upd(v => cell.op = v)(b.dataset.cmpop));
        el.querySelector('#in-cmpk').onchange = e => { const r = this.operand(e.target.value); if (r.err) { this.opts.toast(r.err, 'warn'); e.target.value = opText(cell.k); return; } upd(v => cell.k = P.isLit(v) ? +v : v)(r.v); };
        this.bindNewTag((f, id) => { cell.addr = id; });
        this.bindWhat(); return;
      }
      if (cell && cell.op === 'ONS') {
        el.innerHTML = `<div class="ih"><b>Rung ${s.r} check:</b> ${this.pieceName('ONS')} <small>One Shot</small> ${what('ONS')}</div>
          <div class="ir"><span class="il">Storage</span>${chips(P.ONS_ADDRS, cell.addr, 'data-caddr', used, 'BOOL')}</div>
          <div class="ir"><span class="il"></span><small class="help">The storage BOOL remembers whether power reached the ONS last scan. Give every ONS its own, and use it nowhere else.</small></div>${this.newTagRow()}`;
        const setA = a => { if (!a) return; this.push(); cell.addr = a; this.changed(); };
        el.querySelectorAll('button[data-caddr]').forEach(b => b.onclick = () => setA(b.dataset.caddr));
        const oth = el.querySelector('[data-other="data-caddr"]'); if (oth) oth.onchange = e => setA(e.target.value);
        this.bindNewTag((f, id) => { cell.addr = id; });
        this.bindWhat(); return;
      }
      if (cell) {
        el.innerHTML = `<div class="ih"><b>Rung ${s.r} check:</b> ${this.pieceName(cell.op)} ${what(cell.op)}</div>
          <div class="ir"><span class="il">Asks</span><div class="chips">${['XIC', 'XIO'].map(k => `<button class="chip op${k === cell.op ? ' on' : ''}" data-cop="${k}">${ic(ICONS[k])}<b>${this.plcNames ? k : PIECE[k].name}</b><small>${this.plcNames ? PIECE[k].name : k}</small></button>`).join('')}</div></div>
          <div class="ir"><span class="il">Tag</span>${chips(P.CONTACT_ADDRS, cell.addr, 'data-caddr', used, 'BOOL')}</div>${this.newTagRow()}`;
        const setA = a => { if (!a) return; this.addr = a; this.push(); cell.addr = a; this.changed(); };
        el.querySelectorAll('button[data-caddr]').forEach(b => b.onclick = () => setA(b.dataset.caddr));
        const oth = el.querySelector('[data-other="data-caddr"]'); if (oth) oth.onchange = e => setA(e.target.value);
        el.querySelectorAll('[data-cop]').forEach(b => b.onclick = () => { this.push(); cell.op = b.dataset.cop; this.changed(); });
        this.bindNewTag((f, id) => { cell.addr = id; this.addr = id; });
        this.bindWhat(); return;
      }
      const p = PIECE[this.tool];
      el.innerHTML = '<div class="ih">' + (this.tool === 'SELECT' || !p
        ? `<span class="help"><b>Build a rung:</b> drag a piece from the left onto a green spot, or tap a piece and then tap a spot. Then pick its tag here. ${HELP.SELECT}</span>`
        : `<span class="help"><b>${esc(p.name)}</b> <small>${esc(p.mn)}</small>: ${HELP[this.tool]}${this.branchStart ? ' <b>Now tap the last piece.</b>' : ''} Tap the piece again to stop.</span>${p.g ? what(p.g) : ''}`) + '</div>';
      this.bindWhat();
    }
    bindWhat() { this.inspEl.querySelectorAll('[data-gl]').forEach(b => b.onclick = () => this.glossary(b.dataset.gl === 'MATH' ? 'ADD SUB MUL DIV' : b.dataset.gl)); }

    // ----- Controller Tags: every tag in this PLC; make, rename and delete your own -----
    renderTags() {
      const el = this.tagEl, used = P.usedIds(this.prog), plc = this.livePlc, user = this.prog.tags || {};
      const ids = Object.keys(P.TAGS);
      const groups = [['I/O (alias tags)', id => /^(I:0|O:0|IR|O:1)/.test(id)], ['Drives on EtherNet/IP (module-defined tags)', id => /^VFD\d:/.test(id)], ['Handshakes over EtherNet/IP (produced and consumed tags)', id => !!(P.isHsBit && P.isHsBit(id))], ['Analog, scaled (REAL)', id => /^I:1\./.test(id)], ['BOOL', id => /^B3:0/.test(id) || /^B3:[12]\//.test(id)],
        ['TIMER', id => /^T4/.test(id)], ['COUNTER', id => /^C5/.test(id)], ['DINT', id => /^(N7|B3:[12]$)/.test(id)], ['REAL', id => /^F8/.test(id)]];
      const row = id => {
        const e = P.TAGS[id], mine = !!user[id];
        return `<tr class="${mine ? 'mine' : ''}"><td><b>${esc(e.tag)}</b>${mine ? ` <button class="ghost tx" data-ren="${id}" title="Rename" aria-label="Rename ${esc(e.tag)}">✎</button><button class="ghost tx" data-del="${id}" title="Delete" aria-label="Delete ${esc(e.tag)}">✕</button>` : ''}</td>
          <td class="ty">${esc(e.alias ? e.alias : e.type || P.typeOf(id))}</td><td class="v" data-tv="${id}">${plc ? esc(valueOf(plc, id)) : ''}</td></tr>${e.desc ? `<tr class="d"><td colspan="3">${esc(e.desc)}</td></tr>` : ''}`;
      };
      const nt = this.tagForm || { name: '', type: 'BOOL', desc: '' };
      el.innerHTML = `<div class="gh"><b>Controller Tags</b><button id="lad-tagx" aria-label="Close tags">✕</button></div>
        <p class="tnote">Every tag in this machine's CompactLogix 5380. The I/O points are alias tags for the 5069 cards in the local chassis. Tags you make are saved with the program.</p>
        <div class="tagnew"><b>New tag</b><input id="tg-name" value="${esc(nt.name)}" placeholder="NAME" maxlength="40" spellcheck="false" autocomplete="off" aria-label="New tag name">
          <select id="tg-type" aria-label="Data type">${['BOOL', 'TIMER', 'COUNTER', 'DINT', 'REAL'].map(t => `<option ${t === nt.type ? 'selected' : ''}>${t}</option>`).join('')}</select>
          <input id="tg-desc" value="${esc(nt.desc)}" placeholder="Description (optional)" maxlength="80" aria-label="Description"><button id="tg-ok" class="primary">Create</button>${nt.err ? `<p class="nt-err">${esc(nt.err)}</p>` : ''}</div>
        ${groups.map(([g, f]) => {
          const list = ids.filter(id => f(id) && (!P.TAGS[id].spare || used.has(id)));
          const free = ids.filter(id => f(id) && P.TAGS[id].spare && !used.has(id)).map(id => P.TAGS[id].tag);
          return list.length || free.length ? `<h4>${g}</h4>${list.length ? `<table class="tagtab">${list.map(row).join('')}</table>` : ''}${free.length ? `<p class="tnote">Spare, free to use: ${esc(free.join(' '))}</p>` : ''}` : '';
        }).join('')}`;
      el.querySelector('#lad-tagx').onclick = () => { el.hidden = true; };
      const make = () => {
        const f = this.tagForm = { name: el.querySelector('#tg-name').value, type: el.querySelector('#tg-type').value, desc: el.querySelector('#tg-desc').value };
        this.push(); const r = this.makeTag(f.type, f.name, f.desc);
        if (r.err) { this.undoStack.pop(); f.err = r.err; this.renderTags(); return; }
        this.tagForm = null; this.changed(); this.opts.toast(`New ${f.type} tag ${r.name} made. It is in every tag picker now.`);
      };
      el.querySelector('#tg-ok').onclick = make;
      el.querySelector('#tg-name').onkeydown = e => { if (e.key === 'Enter') make(); };
      el.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
        const id = b.dataset.del;
        if (used.has(id)) { this.opts.toast(`${P.tagOf(id)} is used in the program. Take it out of the rungs first.`, 'warn'); return; }
        this.push(); delete this.prog.tags[id]; this.changed();
      });
      el.querySelectorAll('[data-ren]').forEach(b => b.onclick = () => {
        const id = b.dataset.ren, cell = b.closest('td'), old = P.tagOf(id);
        cell.innerHTML = `<input class="ren" value="${esc(old)}" maxlength="40" spellcheck="false" aria-label="New name">`;
        const inp = cell.querySelector('input'); inp.focus(); inp.select();
        let done = false;
        const finish = keep => {
          if (done) return; done = true;
          const name = inp.value.trim().toUpperCase();
          if (!keep || !name || name === old.toUpperCase()) { this.renderTags(); return; }
          const why = P.nameProblem(name); if (why) { this.opts.toast(why, 'warn'); this.renderTags(); return; }
          this.push(); this.prog.tags[id].tag = name; this.changed();
        };
        inp.onkeydown = e => { if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false); };
        inp.onblur = () => finish(true);
      });
    }

    render() {
      this.palEl.querySelectorAll('[data-piece]').forEach(b => b.classList.toggle('on', b.dataset.piece === this.tool));
      this.renderInspector();
      this.rungsEl.innerHTML = this.prog.rungs.map((r, i) => this.rungHTML(r, i)).join('') ||
        '<p class="help pad">No rungs. Press Add rung.</p>';
      this.rungsEl.dataset.tool = this.tool;
      this.rungsEl.classList.toggle('arming', this.tool !== 'SELECT');
      this.markStep();
    }

    // Slow-motion scan view: which rungs are solved this scan, which is next.
    stepView(info) {
      this.step = info && info.active ? info : null;
      const box = this.host.querySelector('#lad-stepinfo');
      box.hidden = !this.step;
      this.host.querySelector('#lad-resume').hidden = !this.step;
      if (info && info.msg) box.innerHTML = info.msg;
      if (info && info.toast) this.opts.toast(info.toast);
      this.markStep();
      const cur = this.rungsEl.querySelector('.rung.next') || this.rungsEl.querySelector('.rung.justdone');
      if (cur) cur.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
    markStep() {
      const st = this.step;
      this.rungsEl.querySelectorAll('.rung').forEach((el, i) => {
        el.classList.toggle('next', !!st && i === st.next);
        el.classList.toggle('justdone', !!st && i === st.solved);
        el.classList.toggle('pending', !!st && i > st.solved && st.next !== 0 && i !== st.next);
      });
    }
    flash(ri) {
      const el = this.rungsEl.querySelectorAll('.rung')[ri]; if (!el) return;
      el.scrollIntoView({ block: 'center' });
      el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
    }

    // Under an I/O tag, Studio 5000 shows what it is an alias for: <Local:1:I.Pt02.Data>
    aliasText(addr, x, y) {
      const e = P.TAGS[addr]; if (!e || !e.alias) return '';
      const t = '<' + e.alias + '>';
      return `<text class="al" x="${x}" y="${y}"${fit(t, CW - 8, 5.6)}>${esc(t)}</text>`;
    }

    rungHTML(r, ri) {
      P.normalizeRung(r);
      const R = r.rows.length, H = TOP * 2 + R * RH, yOf = row => TOP + row * RH + RH / 2;
      const g = [];
      g.push(`<line class="rail" x1="10" y1="0" x2="10" y2="${H}"/><line class="rail" x1="${XR}" y1="0" x2="${XR}" y2="${H}"/>`);
      g.push(`<line class="w" data-l="${ri},0,0,L" x1="10" y1="${yOf(0)}" x2="${X0}" y2="${yOf(0)}"/>`);
      for (let row = 0; row < R; row++) {
        const y = yOf(row);
        for (let c = 0; c < COLS; c++) {
          const x1 = X0 + c * CW, x2 = x1 + CW, cx = x1 + CW / 2, cell = r.rows[row][c];
          const sel = this.sel && !this.sel.coil && this.sel.r === ri && this.sel.row === row && this.sel.c === c;
          const bs = this.branchStart && this.branchStart.r === ri && this.branchStart.row === row && this.branchStart.c === c;
          const ok = this.tool !== 'SELECT' && this.canDrop(this.tool, { dataset: { k: 'cell', r: ri, row, c } }, r);
          g.push(`<rect class="hit${sel ? ' sel' : ''}${bs ? ' bs' : ''}${ok ? ' ok' : ''}" data-k="cell" data-r="${ri}" data-row="${row}" data-c="${c}" x="${x1 + 2}" y="${y - RH / 2 + 2}" width="${CW - 4}" height="${RH - 4}" rx="6"/>`);
          if (!cell) {
            if (row === 0) g.push(`<line class="w" data-l="${ri},${row},${c},L" x1="${x1}" y1="${y}" x2="${x2}" y2="${y}"/>`);
            else g.push(`<circle class="slot" cx="${cx}" cy="${y}" r="2"/>`);
          } else if (cell.op === 'WIRE') {
            g.push(`<line class="w" data-l="${ri},${row},${c},L" x1="${x1}" y1="${y}" x2="${x2}" y2="${y}"/>`);
          } else if (P.CMP_OPS[cell.op]) {
            const txt = `${P.tagOf(cell.addr) || cell.addr} ${P.CMP_OPS[cell.op]} ${opText(cell.k)}`;
            g.push(`<line class="w" data-l="${ri},${row},${c},L" x1="${x1}" y1="${y}" x2="${x1 + 6}" y2="${y}"/>
              <line class="w" data-l="${ri},${row},${c},R" x1="${x2 - 6}" y1="${y}" x2="${x2}" y2="${y}"/>
              <g class="ct coil box" data-l="${ri},${row},${c},T"><rect x="${x1 + 6}" y="${y - 22}" width="${CW - 12}" height="44" rx="4"/></g>
              <text class="bt" x="${cx}" y="${y - 4}" style="text-anchor:middle">${esc(cell.op)}</text>
              <text class="bv" x="${cx}" y="${y + 15}" style="text-anchor:middle"${fit(txt, CW - 20, 7.2)}>${esc(txt)}</text>
              <text class="ad" x="${cx}" y="${y + 38}" data-word="${esc(cell.addr)}"></text>`);
          } else if (cell.op === 'ONS') {
            const tag = P.tagOf(cell.addr);
            g.push(`<line class="w" data-l="${ri},${row},${c},L" x1="${x1}" y1="${y}" x2="${cx - 20}" y2="${y}"/>
              <line class="w" data-l="${ri},${row},${c},R" x1="${cx + 20}" y1="${y}" x2="${x2}" y2="${y}"/>
              <g class="ct ons" data-l="${ri},${row},${c},T"><rect class="ctbg" x="${cx - 20}" y="${y - 14}" width="40" height="28"/><path d="M${cx - 20} ${y - 14}h40v28h-40z"/></g>
              <text class="cl" x="${cx}" y="${y + 5}" style="font-size:13px">ONS</text>
              <text class="tg" x="${cx}" y="${y - 25}"${fit(tag, CW - 8, 9)}>${esc(tag)}</text>`);
          } else {
            const tag = P.tagOf(cell.addr);
            g.push(`<line class="w" data-l="${ri},${row},${c},L" x1="${x1}" y1="${y}" x2="${cx - 12}" y2="${y}"/>
              <line class="w" data-l="${ri},${row},${c},R" x1="${cx + 12}" y1="${y}" x2="${x2}" y2="${y}"/>
              <g class="ct" data-l="${ri},${row},${c},T"><rect x="${cx - 12}" y="${y - 16}" width="24" height="32" class="ctbg"/>
              <line x1="${cx - 12}" y1="${y - 16}" x2="${cx - 12}" y2="${y + 16}"/><line x1="${cx + 12}" y1="${y - 16}" x2="${cx + 12}" y2="${y + 16}"/>
              ${cell.op === 'XIO' ? `<line x1="${cx + 11}" y1="${y - 15}" x2="${cx - 11}" y2="${y + 15}"/>` : ''}</g>
              ${tag ? `<text class="tg" x="${cx}" y="${y - 25}"${fit(tag, CW - 8, 9)}>${esc(tag)}</text>` : ''}
              ${this.aliasText(cell.addr, cx, y + 33)}${this.fmark(cell.addr, cx + 34, y + 29)}`);
          }
        }
      }
      for (let k = 0; k < R - 1; k++) for (let b = 0; b <= COLS; b++) if (r.links[k][b]) {
        const x = X0 + b * CW;
        g.push(`<line class="w lk" data-l="${ri},${k},${b},K" x1="${x}" y1="${yOf(k)}" x2="${x}" y2="${yOf(k + 1)}"/>
          <rect class="lhit${this.tool === 'ERASE' ? ' ok' : ''}" data-k="link" data-r="${ri}" data-row="${k}" data-b="${b}" x="${x - 7}" y="${yOf(k)}" width="14" height="${RH}"/>`);
      }
      // Output instruction
      const o = r.out, y0 = yOf(0), csel = this.sel && this.sel.coil && this.sel.r === ri;
      const tag = P.tagOf(o.addr), def = P.OUT_OPS[o.op] || {};
      let coil;
      if (['OTE', 'OTL', 'OTU'].includes(o.op)) {
        const cx = XC + 105, letter = o.op === 'OTL' ? 'L' : o.op === 'OTU' ? 'U' : '';
        coil = `<line class="w" data-l="${ri},0,0,O" x1="${XC}" y1="${y0}" x2="${cx - 16}" y2="${y0}"/>
          <g class="ct coil" data-l="${ri},0,0,O"><circle class="ctbg" cx="${cx}" cy="${y0}" r="15"/><path d="M${cx - 9} ${y0 - 16} q-11 16 0 32 M${cx + 9} ${y0 - 16} q11 16 0 32" fill="none"/>
          <text class="cl" x="${cx}" y="${y0 + 6}">${letter}</text></g>
          <line class="w" data-l="${ri},0,0,O" x1="${cx + 16}" y1="${y0}" x2="${XR}" y2="${y0}"/>
          ${tag ? `<text class="tg" x="${cx}" y="${y0 - 25}"${fit(tag, 190, 9)}>${esc(tag)}</text>` : ''}${this.aliasText(o.addr, cx, y0 + 33)}${this.fmark(o.addr, cx + 38, y0 + 29)}`;
      } else {
        // A Studio 5000 instruction box: mnemonic and name on top, then one line per operand
        const bx = XC + 14, bw = 184, lines = [];
        const L = (k, v, attrs, full) => lines.push({ k, v: String(v), attrs: attrs || '', full });
        const acc = `data-acc="${esc(o.addr)}"`;
        if (['TON', 'TOF', 'RTO'].includes(o.op)) { L('Timer', tag); L('Preset', o.pre + ' ms'); L('Accum', '0', acc); }
        else if (['CTU', 'CTD'].includes(o.op)) { L('Counter', tag); L('Preset', o.pre); L('Accum', '0', acc); }
        else if (o.op === 'RES') L(/^T4/.test(o.addr) ? 'Timer' : 'Counter', tag);
        else if (o.op === 'BSL') { L('Array', tag); L('Source', P.tagOf(o.src) || '?'); L('Length', o.pre); L('Bits', '-', `${acc} data-len="${o.pre}"`); }
        else if (o.op === 'PID') { L('PV', P.tagOf(o.src) || '?'); L('SP', `${o.pre}   Kp ${o.kp || 0}  Ki ${o.ki || 0}`); L('E', o.ca ? 'PV − SP' : 'SP − PV'); L('CV', tag, `${acc} data-name="${esc(tag)}"`); }
        else if (o.op === 'MOV') { L('Source', o.src !== undefined && o.src !== '' ? opText(o.src) : o.pre); L('Dest', tag, `${acc} data-name="${esc(tag)}"`); }
        else if (o.op === 'GSV') { L('Class Name', 'Module'); L('Instance Name', o.inst || '?'); L('Attribute Name', o.attr || '?'); L('Dest', tag, `${acc} data-name="${esc(tag)}"`); }
        else if (def.math) { L('Source A', opText(o.src)); L('Source B', opText(o.srcB)); L('Dest', tag, `${acc} data-name="${esc(tag)}"`); }
        else if (o.op === 'CPT') { L('Dest', tag, `${acc} data-name="${esc(tag)}"`); const w = wrap(P.exprText(o.expr), 24); if (w.length > 3) { w.length = 3; w[2] += ' …'; } w.forEach(x => L('', x, '', true)); }
        // the value column: after the operand names (GSV's Class Name / Instance Name / Attribute Name are long)
        const n = lines.length, bh = Math.max(56, 24 + n * 17), top = y0 - bh / 2, kx = o.op === 'GSV' ? 100 : 70;
        coil = `<line class="w" data-l="${ri},0,0,O" x1="${XC}" y1="${y0}" x2="${bx}" y2="${y0}"/>
          <g class="ct coil box" data-l="${ri},0,0,O"><rect x="${bx}" y="${top}" width="${bw}" height="${bh}" rx="4"/></g>
          <text class="bt" x="${bx + 8}" y="${top + 17}">${esc(o.op)}</text><text class="bn" x="${bx + 50}" y="${top + 16}"${fit(def.name || '', bw - 56, 6.4)}>${esc(def.name || '')}</text>
          ${lines.map((l, i) => { const y = top + 35 + i * 17;
            return l.full ? `<text class="bv ex" x="${bx + 8}" y="${y}"${fit(l.v, bw - 16, 7.6)}>${esc(l.v)}</text>`
              : `<text class="bl" x="${bx + 8}" y="${y}">${esc(l.k)}</text><text class="bv" x="${bx + kx}" y="${y}" ${l.attrs}${fit(l.v, bw - kx - 6, 7.2)}>${esc(l.v)}</text>`; }).join('')}
          <line class="w" data-l="${ri},0,0,O" x1="${bx + bw}" y1="${y0}" x2="${XR}" y2="${y0}"/>`;
      }
      const cok = PIECE[this.tool] && PIECE[this.tool].kind === 'out';
      g.push(`<rect class="hit${csel ? ' sel' : ''}${cok ? ' ok' : ''}" data-k="coil" data-r="${ri}" x="${XC + 4}" y="${y0 - RH / 2 + 2}" width="${XR - XC - 8}" height="${RH - 4}" rx="6"/>`);
      g.push(coil);
      return `<div class="rung">
        <div class="rh"><span class="rn">${ri}</span><input data-comment="${ri}" value="${esc(r.comment || '')}" placeholder="Rung comment" aria-label="Comment for rung ${ri}">
          <button data-ract="up" data-r="${ri}" title="Move up" aria-label="Move rung up">&#8593;</button><button data-ract="down" data-r="${ri}" title="Move down" aria-label="Move rung down">&#8595;</button><button data-ract="del" data-r="${ri}" title="Delete rung" aria-label="Delete rung">&#10005;</button></div>
        <svg class="lad" viewBox="0 0 ${XR + 10} ${H}">${g.join('')}</svg></div>`;
    }

    // Online view: colour what is true and where power flows, from the PLC's last scan.
    live(plc, online) {
      this.livePlc = online ? plc : null;
      this.rungsEl.classList.toggle('online', online);
      const els = this.rungsEl.querySelectorAll('[data-l]');
      for (const el of els) {
        if (!online) { el.classList.remove('p'); continue; }
        const [ri, row, c, kind] = el.dataset.l.split(',');
        const st = plc.state[+ri]; if (!st) { el.classList.remove('p'); continue; }
        let on = false;
        if (kind === 'L') on = !!(st.powerIn[row] && st.powerIn[row][c]);
        else if (kind === 'R') on = !!(st.powerIn[row][c] && st.truth[row][c]);
        else if (kind === 'T') on = !!st.truth[row][c];
        else if (kind === 'O') on = st.out;
        else if (kind === 'K') on = st.linkPow.some(([k, b, v]) => k === +row && b === +c && v);
        el.classList.toggle('p', on);
      }
      this.rungsEl.querySelectorAll('[data-word]').forEach(el => { el.textContent = online ? '= ' + valueOf(plc, el.dataset.word) : ''; });
      this.rungsEl.querySelectorAll('[data-acc]').forEach(el => {
        const a = el.dataset.acc, t = plc.timer(a), cn = plc.counter(a);
        if (a === 'B3:1' || a === 'B3:2') { const n = +el.dataset.len || 8, R = a === 'B3:1' ? plc.R : plc.R2; el.textContent = online && R ? R.slice(0, n).map((b, i) => b ? i : '·').join(' ') : '-'; return; }
        if (t || cn) { el.textContent = online ? String(t ? Math.round(t.acc) : cn.acc) : '0'; return; }
        const name = el.dataset.name || '';
        el.textContent = online ? `${name} = ${valueOf(plc, a)}` : name;
        // keep it inside the instruction box (the name alone was fitted when the rung was drawn)
        if (el.dataset.fit === undefined) el.dataset.fit = el.getAttribute('textLength') || '';
        if (el.textContent.length * 7.2 > 108) { el.setAttribute('textLength', 108); el.setAttribute('lengthAdjust', 'spacingAndGlyphs'); }
        else if (el.dataset.fit) el.setAttribute('textLength', el.dataset.fit); else el.removeAttribute('textLength');
      });
      if (!this.tagEl.hidden) this.tagEl.querySelectorAll('[data-tv]').forEach(el => { el.textContent = online ? valueOf(plc, el.dataset.tv) : ''; });
    }
  }

  // Read-only ladder for the test timeline (trend.js): the editor's own drawing, coloured from any PLC, such as one
  // replayed to a moment of a recorded test (trace.plcAt). Uses the editor's view settings (zoom, paper or dark).
  class LadderView {
    constructor(host) {
      this.host = host; this.sel = null; this.branchStart = null; this.tool = 'SELECT'; this.forces = {}; this.tagEl = { hidden: true };
      host.innerHTML = '<div class="lad-rungs lad-view"></div>';
      this.rungsEl = host.firstChild; this.prog = null;
    }
    show(prog) {
      this.prog = prog;
      let ui = {}; try { ui = JSON.parse(localStorage.getItem(P.profiles ? P.profiles.uiKey() : 'plcfactory.ui')) || {}; } catch (e) { ui = {}; }
      this.rungsEl.style.setProperty('--lz', ui.zoom || 1);
      this.rungsEl.classList.toggle('paper', ui.paper !== false);
      this.rungsEl.innerHTML = prog.rungs.map((r, i) => this.rungHTML(P.clone(r), i)).join('') || '<p class="help pad">No rungs in this program.</p>';
      this.rungsEl.querySelectorAll('.rh input').forEach(el => { el.readOnly = true; el.tabIndex = -1; });
    }
    // Outline every instruction that uses this tag (a timer's or counter's members count too)
    markTag(id) {
      this.rungsEl.querySelectorAll('.tagmark').forEach(el => el.classList.remove('tagmark'));
      if (!id || !this.prog) return [];
      const same = a => a === id || (typeof a === 'string' && a.replace(/[/.](DN|TT|EN|CU|CD|ACC|PRE)$/, '') === id);
      const where = [];
      this.prog.rungs.forEach((r, ri) => {
        r.rows.forEach((row, k) => row.forEach((c, j) => { if (c && (same(c.addr) || same(c.k))) { where.push(ri); const el = this.rungsEl.querySelector(`[data-l="${ri},${k},${j},T"]`); if (el) el.classList.add('tagmark'); } }));
        const o = r.out;
        if (o && ([o.addr, o.src, o.srcB].some(same) || (o.op === 'CPT' && (P.compileExpr(o.expr).ids || []).some(same)))) {
          where.push(ri); this.rungsEl.querySelectorAll(`[data-l="${ri},0,0,O"]`).forEach(el => { if (el.tagName !== 'line') el.classList.add('tagmark'); });
        }
      });
      return [...new Set(where)];
    }
    rungEl(ri) { return this.rungsEl.querySelectorAll('.rung')[ri] || null; }
  }
  ['rungHTML', 'aliasText', 'fmark', 'live', 'canDrop'].forEach(k => { LadderView.prototype[k] = LadderEditor.prototype[k]; });

  root.PLCF = Object.assign(root.PLCF || {}, { LadderEditor, LadderView });
})(window);
