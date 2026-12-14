/* PLC Factory - ladder logic editor (DOM + SVG). Edits a draft program; main.js downloads it to the PLC. */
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
    CMP: `<rect x="2" y="6" width="20" height="12" rx="2" ${S}/><path d="M9 9l4 3-4 3" ${S}/>`,
    OTE: `<path d="M1 12h5M18 12h5M8 5q-4 7 0 14M16 5q4 7 0 14" ${S}/>`,
    OTL: `<path d="M1 12h5M18 12h5M8 5q-4 7 0 14M16 5q4 7 0 14M10.5 8v8h4" ${S}/>`,
    OTU: `<path d="M1 12h5M18 12h5M8 5q-4 7 0 14M16 5q4 7 0 14M10 8v6q2 3 4 0V8" ${S}/>`,
    TON: `<circle cx="12" cy="13" r="8" ${S}/><path d="M12 8v5l3 2M10 3h4" ${S}/>`,
    TOF: `<circle cx="12" cy="13" r="8" ${S}/><path d="M12 8v5l-3 2M10 3h4" ${S}/>`,
    CTU: `<rect x="3" y="5" width="18" height="14" rx="2" ${S}/><path d="M8 15V9M12 15V9M16 15V9" ${S}/>`,
    PID: `<path d="M3 18c4 0 4-12 9-12s5 8 9 8" ${S}/><path d="M3 12h18" stroke-dasharray="2 2" ${S}/>`,
    MOV: `<rect x="2" y="6" width="20" height="12" rx="2" ${S}/><path d="M6 12h10M13 9l3 3-3 3" ${S}/>`,
    BSL: `<rect x="2" y="8" width="20" height="8" rx="1" ${S}/><path d="M7 8v8M12 8v8M17 8v8M4 5h14l-2-2M18 5l-2 2" ${S}/>`,
    RES: `<path d="M5 12a7 7 0 1 0 2-5M5 4v4h4" ${S}/>`,
    BRANCH: `<path d="M1 7h22M5 7v10h14V7" ${S}/>`,
    WIRE: `<path d="M1 12h22" ${S}/>`,
    ERASE: `<path d="M4 16l9-9 6 6-6 6H8zM9 19h11" ${S}/>`
  };
  // Plain-language palette (Ladder Quest style): picture + friendly name, real instruction name underneath.
  const PIECES = [
    { grp: 'Check a signal' },
    { id: 'XIC', name: 'Is it on?', mn: 'XIC', kind: 'contact', g: 'XIC' },
    { id: 'XIO', name: 'Is it off?', mn: 'XIO', kind: 'contact', g: 'XIO' },
    { id: 'CMP', name: 'Compare a number', mn: 'GRT LES EQU', kind: 'contact', g: 'CMP' },
    { grp: 'Do something' },
    { id: 'OTE', name: 'Turn on', mn: 'OTE', kind: 'out', g: 'OTE' },
    { id: 'OTL', name: 'Latch on', mn: 'OTL', kind: 'out', g: 'OTL' },
    { id: 'OTU', name: 'Unlatch', mn: 'OTU', kind: 'out', g: 'OTL' },
    { id: 'TON', name: 'Wait, then on', mn: 'TON', kind: 'out', g: 'TON' },
    { id: 'TOF', name: 'Stay on a while', mn: 'TOF', kind: 'out', g: 'TOF' },
    { id: 'CTU', name: 'Count up', mn: 'CTU', kind: 'out', g: 'CTU' },
    { id: 'RES', name: 'Reset timer/counter', mn: 'RES', kind: 'out', g: 'RES' },
    { id: 'BSL', name: 'Shift the bits', mn: 'BSL', kind: 'out', g: 'BSL', needs: 'shift' },
    { id: 'MOV', name: 'Set a number', mn: 'MOV', kind: 'out', g: 'MOV', needs: 'ao' },
    { id: 'PID', name: 'Control loop', mn: 'PID', kind: 'out', g: 'PID', needs: 'pid' },
    { grp: 'Wiring' },
    { id: 'BRANCH', name: 'Branch (OR path)', mn: 'BST / BND', kind: 'branch', g: 'BRANCH' },
    { id: 'WIRE', name: 'Plain wire', mn: 'wire', kind: 'wire', g: 'BRANCH' },
    { id: 'ERASE', name: 'Erase', mn: 'delete', kind: 'erase' }
  ];
  const PIECE = {}; PIECES.forEach(p => { if (p.id) PIECE[p.id] = p; });
  const CMP_WORDS = { GRT: 'is more than', LES: 'is less than', GEQ: 'is at least', LEQ: 'is at most', EQU: 'equals', NEQ: 'is not' };
  const HELP = {
    SELECT: 'Tap a piece on a rung to change it. With a mouse you can also drag a piece to move it.',
    XIC: 'Tap a green spot to drop “Is it on?”. It passes power when its signal is ON.',
    XIO: 'Tap a green spot to drop “Is it off?”. It passes power when its signal is OFF.',
    CMP: 'Tap a green spot to drop a compare, like TEMP is more than 65.',
    OTE: 'Tap the output spot at the right end of a rung.', OTL: 'Tap the output spot at the right end of a rung.', OTU: 'Tap the output spot at the right end of a rung.',
    TON: 'Tap the output spot at the right end of a rung.', TOF: 'Tap the output spot at the right end of a rung.', CTU: 'Tap the output spot at the right end of a rung.', RES: 'Tap the output spot at the right end of a rung.',
    WIRE: 'Tap an empty spot on a branch to run a plain wire through it.',
    BRANCH: 'Tap the first piece to go around, then the last one (the same one twice for one piece). Or drag Branch onto a piece.',
    ERASE: 'Tap a piece or a vertical branch line to remove it.',
    PID: 'Tap the output spot at the right end of a rung. Pick the analog output it drives and the measurement (PV) it controls, then set the setpoint, Kp and Ki.',
    MOV: 'Tap the output spot at the right end of a rung. Then pick the analog output and type the number it gets while the rung is true.',
    BSL: 'Tap the output spot at the right end of a rung. Then pick the bit that goes in, and how many bits long the register is.'
  };
  const GLOSSARY = [
    ['Rung', 'One line of logic. Power flows from the left rail to the right. If a path of true pieces reaches the output, the output is true.', 'START → MOTOR: the motor runs while START is held.'],
    ['Scan', 'The PLC reads every input, solves the rungs top to bottom, then writes the outputs. Then it does it again, about every 10 ms here.', 'Use Step to watch one rung at a time.'],
    ['XIC', '“Is it on?” (Examine If Closed). True when its bit is ON. Also called a normally open contact.', 'XIC START is true while START is pressed.'],
    ['XIO', '“Is it off?” (Examine If Open). True when its bit is OFF. Also called a normally closed contact.', 'XIO PE1 is true while nothing blocks the photo-eye.'],
    ['CMP', 'Compare instructions test a number: GRT (more than), LES (less than), GEQ, LEQ, EQU, NEQ.', 'GRT TEMP 65 is true when the tank is hotter than 65 °C.'],
    ['OTE', '“Turn on” (Output Energize). ON while the rung is true, OFF as soon as it is false.', 'START → OTE LAMP: lamp on only while START is held.'],
    ['OTL', '“Latch on” (OTL) sets a bit ON and it stays ON. Only “Unlatch” (OTU) turns it back off.', 'Jam → OTL FAULT, then RESET → OTU FAULT.'],
    ['TON', '“Wait, then on” (Timer On-delay). While its rung is true it counts up. When it reaches the preset, its DN bit turns on. If the rung goes false it resets.', 'TON T4:0 preset 2000 ms: T4:0/DN turns on 2 s after the rung goes true.'],
    ['TOF', '“Stay on a while” (Timer Off-delay). DN is on while the rung is true and stays on for the preset after it goes false.', 'Keep a fan running 5 s after the heater turns off.'],
    ['CTU', '“Count up”. Adds 1 each time its rung goes from false to true. DN turns on when the count reaches the preset.', 'CTU C5:0 preset 5: C5:0/DN after 5 boxes.'],
    ['RES', '“Reset” clears a timer or counter back to 0 and turns off its DN bit.', 'START → RES C5:0 starts a new batch.'],
    ['PID', '“Control loop” (PID). Every scan it compares the measurement (process value, PV) with the setpoint (SP) and sets an analog output from 0 to 100 %. Kp (proportional gain) reacts to how far off it is now; Ki (integral gain, per second) keeps pushing while there is any error left, until the error is zero. Too much Kp or Ki makes the loop overshoot and swing. When the rung is false the loop is off and the output is 0.'],
    ['MOV', '“Set a number” (MOV, move). While its rung is true it copies a number into a word, here an analog output such as a burner firing rate or a pump speed in %. When the rung goes false the output keeps the last number, so give every case its own MOV rung.'],
    ['BSL', '“Shift the bits” (Bit Shift Left). A shift register is a row of bits, one per product position. Each time its rung goes from false to true, every bit moves up one place and the source bit goes into bit 0. Clock it once per product step, and a bit follows its product down the line.', 'Clock BSL B3:1 with the timing screw pulse, source BAD: B3:1/4 is the bottle four pockets later, at the reject pusher.'],
    ['BRANCH', 'A branch is a second path around a piece. Power gets through if either path is true. That is an OR.', 'START OR MOTOR is the seal-in that keeps a motor running.'],
    ['Seal-in', 'A branch around START with the output’s own contact. Once on, the output holds itself on until something in series (like STOP) breaks the rung.', 'START (or MOTOR) and STOP → MOTOR.'],
    ['Interlock', 'A contact in series that blocks an output when it is not safe or not ready.', 'Is it off? LIGHT CURTAIN BROKEN, before the gantry motor.'],
    ['DN EN TT', 'Bits of a timer or counter. DN is done, EN is enabled (rung true), TT is timing.', 'Use XIC T4:0/DN to do something once the time is up.'],
    ['Preset / Accum', 'Preset is the target. Accum is where the timer or counter is now.', 'Preset 2000 ms, Accum 750: three-quarters of a second gone.']
  ];

  function addrOptions(list, sel) {
    const groups = { 'I:': 'Inputs', 'O:': 'Outputs', 'B3': 'Internal bits', 'T4': 'Timers', 'C5': 'Counters' };
    let html = '', cur = '';
    list.forEach(a => {
      const g = groups[a.slice(0, 2)];
      if (g !== cur) { if (cur) html += '</optgroup>'; html += `<optgroup label="${g}">`; cur = g; }
      const tag = P.tagOf(a) || '';
      html += `<option value="${a}" ${a === sel ? 'selected' : ''}>${a}${tag ? '  ' + tag : ''}</option>`;
    });
    return html + '</optgroup>';
  }
  // Signal chips: the named signals as big buttons, everything else in an "other address" list.
  function chips(list, sel, attr) {
    const named = list.filter(a => /^[IO]:/.test(a) || (/^B3/.test(a) && !/^B\d+$/.test(P.tagOf(a))) || /^(T4|C5):[01](\/DN)?$/.test(a));
    const btn = a => `<button class="chip${a === sel ? ' on' : ''}" ${attr}="${a}" title="${esc((P.TAGS && P.TAGS[a] && P.TAGS[a].desc) || a)}"><b>${esc(P.tagOf(a) || a.replace(/\/DN$/, ' done'))}</b><small>${a}</small></button>`;
    const other = list.length > named.length ? `<label class="other">Other <select data-other="${attr}">${'<option value="">address…</option>' + addrOptions(list, named.includes(sel) ? '' : sel)}</select></label>` : '';
    return `<div class="chips">${named.map(btn).join('')}${other}</div>`;
  }

  class LadderEditor {
    constructor(host, opts) {
      this.host = host; this.opts = opts;
      this.tool = 'SELECT'; this.addr = 'I:0/0'; this.sel = null; this.branchStart = null;
      this.cmp = { op: 'GRT', addr: '', k: 60 };
      this.prog = P.clone(opts.program);
      this.undoStack = [];
      this.drag = null; this.step = null; this.forces = {};
      let ui = {}; try { ui = JSON.parse(localStorage.getItem(P.profiles ? P.profiles.uiKey() : 'plcfactory.ui')) || {}; } catch (e) { ui = {}; }
      this.zoom = ui.zoom || 1; this.paper = ui.paper !== false; this.plcNames = !!ui.plcNames;
      host.innerHTML = `
        <div class="lad-bar">
          <div class="stepper" role="group" aria-label="Slow-motion scan"><button id="lad-step" title="Solve the next rung only">Step 1 rung</button><button id="lad-stepscan" title="Finish this scan">Step 1 scan</button><button id="lad-resume" hidden>Run normally</button></div>
          <div class="acts"><button id="lad-names" title="Show friendly names or PLC instruction names first">PLC names</button><button id="lad-gl">Glossary</button><span class="zoom" role="group" aria-label="Zoom"><button id="lad-zo" aria-label="Zoom out">A−</button><button id="lad-zi" aria-label="Zoom in">A+</button></span><button id="lad-theme">Dark view</button><button id="lad-undo">Undo</button><button id="lad-add">Add rung</button><button id="lad-dl" class="primary">Download to PLC</button></div>
          <div class="lad-step" id="lad-stepinfo" hidden></div>
        </div>
        <div class="lad-work">
          <div class="palette" id="lad-pal" role="toolbar" aria-label="Ladder pieces"></div>
          <div class="lad-main">
            <div class="lad-insp" id="lad-insp"></div>
            <div class="lad-rungs" id="lad-rungs"></div>
          </div>
          <aside class="lad-gloss" id="lad-gloss" hidden><div class="gh"><b>Glossary</b><button id="lad-glx" aria-label="Close glossary">✕</button></div>
            ${GLOSSARY.map(([t, d, ex]) => `<div class="ge" data-term="${esc(t)}"><h4>${esc(t)}</h4><p>${esc(d)}</p><p class="ex">Example: ${esc(ex)}</p></div>`).join('')}</aside>
        </div>`;
      this.rungsEl = host.querySelector('#lad-rungs');
      this.inspEl = host.querySelector('#lad-insp');
      this.palEl = host.querySelector('#lad-pal');
      this.glEl = host.querySelector('#lad-gloss');
      this.renderPalette();
      host.querySelector('#lad-add').onclick = () => { this.push(); const i = this.sel ? this.sel.r + 1 : this.prog.rungs.length; this.prog.rungs.splice(i, 0, P.newRung()); this.sel = { r: i, coil: true }; this.changed(); };
      host.querySelector('#lad-undo').onclick = () => { if (this.undoStack.length) { this.prog = JSON.parse(this.undoStack.pop()); this.sel = null; this.changed(); } };
      host.querySelector('#lad-dl').onclick = () => opts.download(P.clone(this.prog));
      host.querySelector('#lad-gl').onclick = () => this.glossary();
      host.querySelector('#lad-glx').onclick = () => { this.glEl.hidden = true; };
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
        PIECES.filter(p => !p.needs || (p.needs === 'ao' ? P.AO_ADDRS.length : p.needs === 'pid' ? P.AO_ADDRS.length : P.SHIFT_ADDRS.length)).map(p => p.grp ? `<div class="pg">${p.grp}</div>` :
          `<button class="piece" data-piece="${p.id}" title="${esc(p.name)} (${esc(p.mn)})">${ic(ICONS[p.id])}<span><b>${esc(p.name)}</b><small>${esc(p.mn)}</small><i>${esc(p.mn)}</i></span></button>`).join('');
    }

    glossary(term) {
      this.glEl.hidden = false;
      this.glEl.querySelectorAll('.ge').forEach(x => x.classList.toggle('hl', x.dataset.term === term));
      const t = term && this.glEl.querySelector(`.ge[data-term="${term}"]`);
      if (t) t.scrollIntoView({ block: 'nearest' });
    }

    load(p) { this.prog = P.clone(p); this.prog.rungs.forEach(P.normalizeRung); this.undoStack = []; this.sel = null; this.branchStart = null; this.step = null; this.render(); }
    setProgram(p) { this.push(); this.prog = P.clone(p); this.prog.rungs.forEach(P.normalizeRung); this.sel = null; this.changed(); }
    push() { this.undoStack.push(JSON.stringify(this.prog)); if (this.undoStack.length > 60) this.undoStack.shift(); }
    changed(rerender = true) { if (rerender) this.render(); this.opts.onChange(P.clone(this.prog)); }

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
        if (tool === 'CMP' && !P.WORD_ADDRS.length) return false;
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
      if (ty === 'contact' && tool === 'CMP' && !P.WORD_ADDRS.length) return 'This machine has no analog values to compare.';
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
        if (k.dataset.k === 'coil') { this.sel = { r, coil: true }; this.render(); return; }
        if (k.dataset.k !== 'cell') return;
        const row = +k.dataset.row, c = +k.dataset.c, cell = this.prog.rungs[r].rows[row][c];
        this.sel = cell && cell.addr ? { r, row, c } : null;
        if (this.sel && !P.CMP_OPS[cell.op]) this.addr = cell.addr;
        this.render(); return;
      }
      if (!k.classList.contains('ok')) { this.opts.toast(this.whyNot(this.tool, k)); return; }
      this.place(this.tool, k, null, false);
    }

    place(tool, k, src, dropped) {
      const r = +k.dataset.r, rung = this.prog.rungs[r];
      if (k.dataset.k === 'link') { this.push(); rung.links[+k.dataset.row][+k.dataset.b] = false; this.tidy(rung); this.changed(); return; }
      if (k.dataset.k === 'coil') {
        const o = rung.out, d = P.OUT_OPS[tool], wasT = P.OUT_OPS[o.op].unit;
        this.push();
        o.op = tool;
        if (!d.addrs.includes(o.addr)) o.addr = d.addrs.includes(this.addr) ? this.addr : d.addrs[0];
        if (d.unit !== wasT || !o.pre) o.pre = d.pre || 0;
        if (d.pid && !/^I:1/.test(o.src || '')) { o.src = P.WORD_ADDRS.find(x => /^I:1/.test(x)) || ''; o.kp = o.kp || 2; o.ki = o.ki || 1; }
        if (d.src && !P.CONTACT_ADDRS.includes(o.src)) o.src = P.CONTACT_ADDRS.includes('I:0/3') ? 'I:0/3' : P.CONTACT_ADDRS[0];
        this.sel = { r, coil: true }; this.changed(); return;
      }
      const row = +k.dataset.row, c = +k.dataset.c, cell = rung.rows[row][c];
      switch (tool) {
        case 'XIC': case 'XIO':
          this.push(); rung.rows[row][c] = { op: tool, addr: P.CONTACT_ADDRS.includes(this.addr) ? this.addr : P.CONTACT_ADDRS[0] }; this.sel = { r, row, c }; this.changed(); break;
        case 'CMP':
          this.push(); rung.rows[row][c] = { op: this.cmp.op, addr: this.cmp.addr || P.WORD_ADDRS[0], k: this.cmp.k }; this.sel = { r, row, c }; this.changed(); break;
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

    pieceName(op) { const p = PIECE[op] || (P.CMP_OPS[op] && PIECE.CMP); return p ? (this.plcNames ? `${op} <small>${esc(p.name)}</small>` : `${esc(p.name)} <small>${op}</small>`) : op; }

    renderInspector() {
      const s = this.sel, el = this.inspEl;
      const what = g => `<button class="ghost wi" data-gl="${g}">What is this?</button>`;
      if (s && s.coil && this.prog.rungs[s.r]) {
        const o = this.prog.rungs[s.r].out, def = P.OUT_OPS[o.op];
        const outs = Object.keys(P.OUT_OPS).filter(k => (k !== 'BSL' || P.SHIFT_ADDRS.length) && (k !== 'MOV' || P.AO_ADDRS.length) && (k !== 'PID' || (P.AO_ADDRS.length))).map(k => `<button class="chip op${k === o.op ? ' on' : ''}" data-oop="${k}">${ic(ICONS[k])}<b>${esc(this.plcNames ? k : PIECE[k].name)}</b><small>${this.plcNames ? esc(PIECE[k].name) : k}</small></button>`).join('');
        el.innerHTML = `<div class="ih"><b>Rung ${s.r} output:</b> ${this.pieceName(o.op)} ${what(PIECE[o.op].g)}</div>
          <div class="ir"><span class="il">Does</span><div class="chips">${outs}</div></div>
          <div class="ir"><span class="il">${def.pre !== undefined || o.op === 'RES' ? (/^T4/.test(def.addrs[0]) && o.op !== 'RES' ? 'Timer' : o.op === 'RES' ? 'Clears' : 'Counter') : 'Signal'}</span>${chips(def.addrs, o.addr, 'data-oaddr')}</div>
          ${def.src ? `<div class="ir"><span class="il">Bit in</span>${chips(P.CONTACT_ADDRS, o.src, 'data-osrc')}</div>` : ''}
          ${def.pid ? `<div class="ir"><span class="il">PV</span>${chips(P.WORD_ADDRS.filter(a => /^I:1/.test(a)), o.src, 'data-osrc')}</div>
            <div class="ir"><span class="il">Loop</span><label>SP <input id="in-sp" type="number" step="0.1" value="${o.pre}"></label> <label>Kp <input id="in-kp" type="number" step="0.5" min="0" value="${o.kp || 0}"></label> <label>Ki <input id="in-ki" type="number" step="0.5" min="0" value="${o.ki || 0}"></label></div>` : ''}
          ${def.pre && !def.pid ? `<div class="ir"><span class="il">${def.unit === 'bits' ? 'Length' : def.zero ? 'Value' : 'Preset'}</span><label><input id="in-pre" type="number" min="${def.zero ? 0 : 1}" step="${def.unit === 'ms' ? 100 : 1}" value="${o.pre}"> ${def.unit === 'ms' ? `ms <small>(${(o.pre / 1000).toFixed(1)} s)</small>` : def.unit}</label></div>` : ''}`;
        el.querySelectorAll('[data-oop]').forEach(b => b.onclick = () => this.place(b.dataset.oop, { dataset: { k: 'coil', r: s.r } }));
        const setA = a => { if (!a) return; this.push(); o.addr = a; this.changed(); };
        el.querySelectorAll('[data-oaddr]').forEach(b => { if (b.tagName === 'BUTTON') b.onclick = () => setA(b.dataset.oaddr); });
        const oth = el.querySelector('[data-other]'); if (oth) oth.onchange = e => setA(e.target.value);
        el.querySelectorAll('[data-osrc]').forEach(b => { if (b.tagName === 'BUTTON') b.onclick = () => { this.push(); o.src = b.dataset.osrc; this.changed(); }; });
        const osel = el.querySelector('[data-other="data-osrc"]'); if (osel) osel.onchange = e => { if (e.target.value) { this.push(); o.src = e.target.value; this.changed(); } };
        const num = (id, f) => { const n = el.querySelector(id); if (n) n.onchange = e => { this.push(); f(+e.target.value || 0); this.changed(); }; };
        num('#in-sp', v => o.pre = v); num('#in-kp', v => o.kp = Math.max(0, v)); num('#in-ki', v => o.ki = Math.max(0, v));
        const pre = el.querySelector('#in-pre');
        if (pre) pre.onchange = e => { this.push(); o.pre = Math.max(def.zero ? 0 : 1, +e.target.value | 0); this.changed(); };
        this.bindWhat(); return;
      }
      const cell = s && !s.coil && this.prog.rungs[s.r] ? this.prog.rungs[s.r].rows[s.row][s.c] : null;
      if (cell && P.CMP_OPS[cell.op]) {
        el.innerHTML = `<div class="ih"><b>Rung ${s.r} check:</b> ${this.pieceName(cell.op)} ${what('CMP')}</div>
          <div class="ir"><span class="il">Value</span><div class="chips">${P.WORD_ADDRS.map(a => `<button class="chip${a === cell.addr ? ' on' : ''}" data-cmpa="${a}"><b>${esc(P.tagOf(a) || a)}</b><small>${a}</small></button>`).join('')}</div></div>
          <div class="ir"><span class="il">Test</span><div class="chips">${Object.keys(P.CMP_OPS).map(k => `<button class="chip${k === cell.op ? ' on' : ''}" data-cmpop="${k}"><b>${P.CMP_OPS[k]} ${this.plcNames ? k : CMP_WORDS[k]}</b><small>${this.plcNames ? CMP_WORDS[k] : k}</small></button>`).join('')}</div></div>
          <div class="ir"><span class="il">Than</span><label><input id="in-cmpk" type="number" step="0.5" value="${cell.k}"></label></div>`;
        const upd = (f) => v => { this.push(); f(v); Object.assign(this.cmp, { op: cell.op, addr: cell.addr, k: cell.k }); this.changed(); };
        el.querySelectorAll('[data-cmpa]').forEach(b => b.onclick = () => upd(v => cell.addr = v)(b.dataset.cmpa));
        el.querySelectorAll('[data-cmpop]').forEach(b => b.onclick = () => upd(v => cell.op = v)(b.dataset.cmpop));
        el.querySelector('#in-cmpk').onchange = e => upd(v => cell.k = +v)(e.target.value);
        this.bindWhat(); return;
      }
      if (cell) {
        el.innerHTML = `<div class="ih"><b>Rung ${s.r} check:</b> ${this.pieceName(cell.op)} ${what(cell.op)}</div>
          <div class="ir"><span class="il">Asks</span><div class="chips">${['XIC', 'XIO'].map(k => `<button class="chip op${k === cell.op ? ' on' : ''}" data-cop="${k}">${ic(ICONS[k])}<b>${this.plcNames ? k : PIECE[k].name}</b><small>${this.plcNames ? PIECE[k].name : k}</small></button>`).join('')}</div></div>
          <div class="ir"><span class="il">Signal</span>${chips(P.CONTACT_ADDRS, cell.addr, 'data-caddr')}</div>`;
        const setA = a => { if (!a) return; this.addr = a; this.push(); cell.addr = a; this.changed(); };
        el.querySelectorAll('[data-caddr]').forEach(b => { if (b.tagName === 'BUTTON') b.onclick = () => setA(b.dataset.caddr); });
        const oth = el.querySelector('[data-other]'); if (oth) oth.onchange = e => setA(e.target.value);
        el.querySelectorAll('[data-cop]').forEach(b => b.onclick = () => { this.push(); cell.op = b.dataset.cop; this.changed(); });
        this.bindWhat(); return;
      }
      const p = PIECE[this.tool];
      el.innerHTML = '<div class="ih">' + (this.tool === 'SELECT'
        ? `<span class="help"><b>Build a rung:</b> drag a piece from the left onto a green spot, or tap a piece and then tap a spot. Then pick its signal here. ${HELP.SELECT}</span>`
        : `<span class="help"><b>${esc(p.name)}</b> <small>${esc(p.mn)}</small>: ${HELP[this.tool]}${this.branchStart ? ' <b>Now tap the last piece.</b>' : ''} Tap the piece again to stop.</span>${p.g ? what(p.g) : ''}`) + '</div>';
      this.bindWhat();
    }
    bindWhat() { this.inspEl.querySelectorAll('[data-gl]').forEach(b => b.onclick = () => this.glossary(b.dataset.gl)); }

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
            const tag = P.tagOf(cell.addr) || cell.addr;
            g.push(`<line class="w" data-l="${ri},${row},${c},L" x1="${x1}" y1="${y}" x2="${x1 + 6}" y2="${y}"/>
              <line class="w" data-l="${ri},${row},${c},R" x1="${x2 - 6}" y1="${y}" x2="${x2}" y2="${y}"/>
              <g class="ct coil box" data-l="${ri},${row},${c},T"><rect x="${x1 + 6}" y="${y - 22}" width="${CW - 12}" height="44" rx="4"/></g>
              <text class="bt" x="${cx}" y="${y - 4}" style="text-anchor:middle">${esc(cell.op)}</text>
              <text class="bv" x="${cx}" y="${y + 15}" style="text-anchor:middle">${esc(tag)} ${P.CMP_OPS[cell.op]} ${esc(cell.k)}</text>
              <text class="ad" x="${cx}" y="${y + 38}" data-word="${esc(cell.addr)}"></text>`);
          } else {
            const tag = P.tagOf(cell.addr);
            g.push(`<line class="w" data-l="${ri},${row},${c},L" x1="${x1}" y1="${y}" x2="${cx - 12}" y2="${y}"/>
              <line class="w" data-l="${ri},${row},${c},R" x1="${cx + 12}" y1="${y}" x2="${x2}" y2="${y}"/>
              <g class="ct" data-l="${ri},${row},${c},T"><rect x="${cx - 12}" y="${y - 16}" width="24" height="32" class="ctbg"/>
              <line x1="${cx - 12}" y1="${y - 16}" x2="${cx - 12}" y2="${y + 16}"/><line x1="${cx + 12}" y1="${y - 16}" x2="${cx + 12}" y2="${y + 16}"/>
              ${cell.op === 'XIO' ? `<line x1="${cx + 11}" y1="${y - 15}" x2="${cx - 11}" y2="${y + 15}"/>` : ''}</g>
              ${tag ? `<text class="tg" x="${cx}" y="${y - 25}">${esc(tag)}</text>` : ''}
              <text class="ad" x="${cx}" y="${y + 33}">${esc(cell.addr)}</text>${this.fmark(cell.addr, cx + 34, y + 29)}`);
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
      const tag = P.tagOf(o.addr);
      let coil;
      if (['OTE', 'OTL', 'OTU'].includes(o.op)) {
        const cx = XC + 105, letter = o.op === 'OTL' ? 'L' : o.op === 'OTU' ? 'U' : '';
        coil = `<line class="w" data-l="${ri},0,0,O" x1="${XC}" y1="${y0}" x2="${cx - 16}" y2="${y0}"/>
          <g class="ct coil" data-l="${ri},0,0,O"><circle class="ctbg" cx="${cx}" cy="${y0}" r="15"/><path d="M${cx - 9} ${y0 - 16} q-11 16 0 32 M${cx + 9} ${y0 - 16} q11 16 0 32" fill="none"/>
          <text class="cl" x="${cx}" y="${y0 + 6}">${letter}</text></g>
          <line class="w" data-l="${ri},0,0,O" x1="${cx + 16}" y1="${y0}" x2="${XR}" y2="${y0}"/>
          ${tag ? `<text class="tg" x="${cx}" y="${y0 - 25}">${esc(tag)}</text>` : ''}<text class="ad" x="${cx}" y="${y0 + 33}">${esc(o.addr)}</text>${this.fmark(o.addr, cx + 38, y0 + 29)}`;
      } else {
        const bx = XC + 18, bw = 176;
        const isT = o.op === 'TON' || o.op === 'TOF';
        coil = `<line class="w" data-l="${ri},0,0,O" x1="${XC}" y1="${y0}" x2="${bx}" y2="${y0}"/>
          <g class="ct coil box" data-l="${ri},0,0,O"><rect x="${bx}" y="${y0 - 36}" width="${bw}" height="72" rx="4"/></g>
          <text class="bt" x="${bx + 10}" y="${y0 - 15}">${o.op}  ${esc(o.addr)}${o.op === 'PID' ? `  Kp ${o.kp || 0} Ki ${o.ki || 0}` : ''}</text>
          ${o.op === 'PID' ? `<text class="bv" x="${bx + 10}" y="${y0 + 7}">PV ${esc(P.tagOf(o.src) || o.src || '?')}  SP ${o.pre}</text><text class="bv" x="${bx + 10}" y="${y0 + 27}" data-acc="${esc(o.addr)}">now -</text>` : o.op === 'MOV' ? `<text class="bv" x="${bx + 10}" y="${y0 + 7}">Value ${o.pre} ${esc(P.OUT_OPS.MOV.unit)} to ${esc(P.tagOf(o.addr) || o.addr)}</text><text class="bv" x="${bx + 10}" y="${y0 + 27}" data-acc="${esc(o.addr)}">now -</text>` : o.op === 'BSL' ? `<text class="bv" x="${bx + 10}" y="${y0 + 7}">In ${esc(P.tagOf(o.src) || o.src || '?')}  len ${o.pre}</text><text class="bv" x="${bx + 10}" y="${y0 + 27}" data-acc="${esc(o.addr)}" data-len="${o.pre}">bits -</text>` : o.op === 'RES' ? `<text class="bv" x="${bx + 10}" y="${y0 + 8}">reset ${isT ? 'timer' : 'counter'}</text>` :
            `<text class="bv" x="${bx + 10}" y="${y0 + 7}">Preset ${o.pre}${isT ? ' ms' : ''}</text><text class="bv" x="${bx + 10}" y="${y0 + 27}" data-acc="${esc(o.addr)}">Accum 0</text>`}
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
      this.rungsEl.querySelectorAll('[data-word]').forEach(el => { el.textContent = online ? 'now ' + (+plc.word(el.dataset.word)).toFixed(1) : el.dataset.word; });
      this.rungsEl.querySelectorAll('[data-acc]').forEach(el => {
        const a = el.dataset.acc, t = plc.timer(a), cn = plc.counter(a);
        if (/^O:1\./.test(a)) { el.textContent = 'now ' + (online ? plc.word(a) : '-'); return; }
        if (a === 'B3:1') { const n = +el.dataset.len || 8; el.textContent = 'bits ' + (online && plc.R ? plc.R.slice(0, n).map((b, i) => b ? i : '·').join(' ') : '-'); return; }
        el.textContent = 'Accum ' + (online ? (t ? Math.round(t.acc) : cn ? cn.acc : 0) : '-');
      });
    }
  }

  root.PLCF = Object.assign(root.PLCF || {}, { LadderEditor });
})(window);
