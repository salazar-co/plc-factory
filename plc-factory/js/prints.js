/* PLC Factory - electrical prints, Allen-Bradley style.
 * Each cell gets three sheets drawn from its I/O map: power distribution, PLC inputs, PLC outputs.
 * Rungs carry line numbers, wires carry the line number as their wire number, devices carry
 * cross-references (a coil lists the line its contacts are on). Tap a device for its details,
 * or jump to it in the control panel. Meter readings taken in the panel are pencilled onto the print. */
(function (root) {
  'use strict';
  const P = root.PLCF, G = P.game;
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const W = 1100, H = 760, INK = '#16202a', RED = '#c0262d';

  // ---------- Devices from the I/O map ----------
  const sortAddr = (a, b) => +a.split('/')[1] - +b.split('/')[1];
  function classifyIn(tag, desc) {
    const d = desc.toLowerCase(), nc = /\bnc\b|fail-safe|on when healthy|on above|on while|when clear/.test(d) && !/\bno\b/.test(d);
    if (/pushbutton/.test(d)) return { kind: 'pb', pre: 'PB', nc: /\bnc\b/.test(d) };
    if (/relay from vfd/.test(d)) return { kind: 'rly', pre: 'VFD1', nc: false, fixed: 'VFD1' };
    if (/overload/.test(d)) return { kind: 'ol', pre: 'OL', nc: true };
    if (/photo-eye/.test(d)) return { kind: 'pe', pre: 'PE', nc: false };
    if (/light curtain|safety relay/.test(d)) return { kind: 'sr', pre: 'SR', nc: false };
    if (/limit switch/.test(d)) return { kind: 'ls', pre: 'LS', nc: false };
    if (/prox/.test(d)) return { kind: 'prx', pre: 'PRX', nc: false };
    if (/reed/.test(d)) return { kind: 'prx', pre: 'RS', nc: false };
    if (/pressure/.test(d)) return { kind: 'ps', pre: 'PS', nc: false };
    if (/vacuum/.test(d)) return { kind: 'ps', pre: 'VS', nc: false };
    if (/level|overflow/.test(d)) return { kind: 'fs', pre: 'FS', nc: /overflow/.test(d) };
    if (/compliance/.test(d)) return { kind: 'ls', pre: 'LS', nc: false };
    return { kind: 'ls', pre: 'S', nc };
  }
  function classifyOut(tag, desc) {
    const d = desc.toLowerCase();
    if (/\(to vfd1/.test(d)) return { kind: 'drv', pre: 'VFD1', fixed: 'VFD1', dterm: ((d.match(/terminal (\w+)/) || [])[1] || 'DI').toUpperCase() };
    if (/stack light|light/.test(d) && /light/.test(tag.toLowerCase() + d)) return { kind: 'lt', pre: 'LT', color: /green/.test(d) ? 'G' : /amber/.test(d) ? 'A' : /red/.test(d) ? 'R' : 'W' };
    if (/traverse/.test(d)) return { kind: 'cr', pre: 'CR' };
    if (/contactor|motor/.test(d)) return { kind: 'k', pre: 'K' };
    if (/valve|solenoid|lower the head/.test(d)) return { kind: 'sol', pre: 'Y' };
    return { kind: 'cr', pre: 'CR' };
  }
  // Power loads per cell (motor starters and the heater) for sheet 1
  const LOADS = {
    c1: [{ k: 'K1', ol: 'OL1', load: 'M1', what: 'CONVEYOR MOTOR', rating: '0.75 kW  FLA 4.0 A', out: 'O:0/0' }],
    c2: [{ k: 'K2', ol: 'OL2', load: 'M1', what: 'CONVEYOR MOTOR', rating: '0.55 kW  FLA 1.4 A', out: 'O:0/0' }],
    c3: [{ k: 'K1', ol: 'OL1', load: 'M1', what: 'INFEED CONVEYOR', rating: '0.37 kW', out: 'O:0/0' },
      { k: 'K2', ol: 'OL2', load: 'M2', what: 'PALLET CONVEYOR', rating: '0.75 kW', out: 'O:0/5' },
      { k: 'VFD1', load: 'M3', what: 'GANTRY TRAVERSE', rating: '1.1 kW  VIA DRIVE', drive: true, out: 'O:0/1' }],
    c4: [{ k: 'K1', ol: 'OL1', load: 'M1', what: 'AGITATOR MOTOR', rating: '2.2 kW  FLA 3.4 A', out: 'O:0/2' },
      { k: 'K2', load: 'HTR1', what: 'IMMERSION HEATER', rating: '9 kW', heater: true, out: 'O:0/3' }],
    c5: [{ k: 'VFD1', load: 'M1', what: 'LABELER CONVEYOR', rating: '0.75 kW  VIA DRIVE', drive: true, out: 'O:0/0' }],
    c6: [{ k: 'K1', ol: 'OL1', load: 'M1', what: 'INFEED CONVEYOR', rating: '0.37 kW', out: 'O:0/0' },
      { k: 'K2', ol: 'OL2', load: 'M2', what: 'TUNNEL CONVEYOR', rating: '0.37 kW', out: 'O:0/2' },
      { k: 'K3', load: 'HTR1', what: 'TUNNEL HEATERS', rating: '6 kW', heater: true, out: 'O:0/3' }]
  };

  function devices(m) {
    const io = m.io, ins = Object.keys(io).filter(a => a.startsWith('I:0')).sort(sortAddr), outs = Object.keys(io).filter(a => a.startsWith('O:0')).sort(sortAddr);
    const count = {}, id = pre => pre + (count[pre] = (count[pre] || 0) + 1);
    const loads = LOADS[m.id] || m.loads || [];
    const I = ins.map((a, i) => {
      const c = classifyIn(io[a].tag, io[a].desc), line = 201 + i;
      let dev = c.fixed || (c.kind === 'ol' ? (loads.find(l => l.ol) || {}).ol || id('OL') : id(c.pre));
      if (c.kind === 'ol') count.OL = Math.max(count.OL || 0, 1);
      return Object.assign(c, { addr: a, tag: io[a].tag, desc: io[a].desc, line, wire: String(line), term: i + 1, dev });
    });
    const usedK = {};
    const O = outs.map((a, i) => {
      const c = classifyOut(io[a].tag, io[a].desc), line = 301 + i;
      const ld = loads.find(l => l.out === a);
      let dev = c.fixed || (ld && !ld.drive ? ld.k : null);
      if (!dev) { if (c.kind === 'k') { let n = 1; while (usedK['K' + n] || loads.some(l => l.k === 'K' + n)) n++; dev = 'K' + n; usedK[dev] = 1; } else dev = id(c.pre); }
      return Object.assign(c, { addr: a, tag: io[a].tag, desc: io[a].desc, line, wire: String(line), term: ins.length + i + 1, dev, load: ld });
    });
    return { I, O, loads };
  }

  // ---------- Drawing helpers ----------
  const T = (x, y, s, o = {}) => `<text x="${x}" y="${y}" font-size="${o.s || 13}" fill="${o.c || INK}" text-anchor="${o.a || 'start'}" font-family="${o.f || 'Arial, Helvetica, sans-serif'}"${o.w ? ' font-weight="700"' : ''}>${esc(s)}</text>`;
  const L = (x1, y1, x2, y2, o = {}) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${o.c || INK}" stroke-width="${o.w || 1.6}"${o.d ? ` stroke-dasharray="${o.d}"` : ''}/>`;
  const Rc = (x, y, w, h, o = {}) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${o.f || 'none'}" stroke="${o.c || INK}" stroke-width="${o.w || 1.6}"${o.d ? ` stroke-dasharray="${o.d}"` : ''}/>`;
  const C = (x, y, r, o = {}) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${o.f || 'none'}" stroke="${o.c || INK}" stroke-width="${o.w || 1.6}"/>`;
  const dot = (x, y) => `<circle cx="${x}" cy="${y}" r="3" fill="${INK}"/>`;

  // A contact sits on a horizontal wire between x and x+40, centred on y. NO = two plates, NC adds the slash.
  function contact(x, y, nc) { return L(x, y, x + 14, y) + L(x + 14, y - 9, x + 14, y + 9) + L(x + 26, y - 9, x + 26, y + 9) + L(x + 26, y, x + 40, y) + (nc ? L(x + 10, y + 10, x + 30, y - 10) : ''); }
  // Input device symbols (width 60, centred on y)
  function inSym(d, x, y) {
    let s = '';
    const nc = d.nc;
    if (d.kind === 'pb') {
      s += L(x, y, x + 18, y) + L(x + 42, y, x + 60, y) + C(x + 20, y, 2.5) + C(x + 40, y, 2.5);
      const bar = nc ? y + 4 : y - 8; s += L(x + 16, bar, x + 44, bar) + L(x + 30, bar, x + 30, y - 18) + L(x + 24, y - 18, x + 36, y - 18);
    } else if (d.kind === 'ol') { s += L(x, y, x + 10, y) + contact(x + 10, y, true) + L(x + 50, y, x + 60, y); }
    else {
      s += L(x, y, x + 10, y) + contact(x + 10, y, nc) + L(x + 50, y, x + 60, y);
      const ax = x + 30, ay = y + 10;
      if (d.kind === 'ls') s += L(ax, ay, ax - 6, ay + 10) + L(ax - 6, ay + 10, ax + 6, ay + 10) + L(ax + 6, ay + 10, ax, ay);
      if (d.kind === 'prx') s += `<path d="M${ax} ${ay} l7 7 l-7 7 l-7 -7 z" fill="none" stroke="${INK}" stroke-width="1.4"/>`;
      if (d.kind === 'ps') s += `<path d="M${ax - 8} ${ay + 10} a8 8 0 0 1 16 0 z" fill="none" stroke="${INK}" stroke-width="1.4"/>` + L(ax, ay, ax, ay + 2);
      if (d.kind === 'fs') s += L(ax, ay, ax, ay + 6) + C(ax, ay + 11, 5);
      if (d.kind === 'pe') s += Rc(ax - 11, ay, 22, 13) + `<path d="M${ax - 6} ${ay + 7} l5 -3 m0 0 l-1 4 M${ax} ${ay + 10} l5 -3 m0 0 l-1 4" stroke="${INK}" fill="none" stroke-width="1.2"/>`;
      if (d.kind === 'sr') s += Rc(ax - 14, ay, 28, 14) + T(ax, ay + 11, 'SAFE', { s: 8, a: 'middle', w: 1 });
    }
    return s;
  }
  // Output device symbols (width 60)
  function outSym(d, x, y) {
    if (d.kind === 'lt') return L(x, y, x + 16, y) + C(x + 30, y, 14) + T(x + 30, y + 5, d.color, { a: 'middle', w: 1, s: 13 }) + [0, 1, 2, 3, 4, 5, 6, 7].map(i => { const a = i * Math.PI / 4; return L(x + 30 + Math.cos(a) * 17, y + Math.sin(a) * 17, x + 30 + Math.cos(a) * 22, y + Math.sin(a) * 22, { w: 1.1 }); }).join('') + L(x + 44, y, x + 60, y);
    if (d.kind === 'drv') return L(x, y, x + 8, y) + Rc(x + 8, y - 13, 44, 26, { f: '#fff' }) + T(x + 30, y + 4, d.dterm, { a: 'middle', s: 10, w: 1 }) + L(x + 52, y, x + 60, y, { d: '3 3' });
    if (d.kind === 'sol') return L(x, y, x + 14, y) + Rc(x + 14, y - 11, 32, 22) + `<path d="M${x + 18} ${y} l4 -6 l4 12 l4 -12 l4 12 l4 -12 l4 6" fill="none" stroke="${INK}" stroke-width="1.3"/>` + L(x + 46, y, x + 60, y);
    return L(x, y, x + 16, y) + C(x + 30, y, 14) + L(x + 44, y, x + 60, y); // coil (K or CR)
  }

  function sheetFrame(m, no, total, title) {
    let s = `<rect x="0" y="0" width="${W}" height="${H}" fill="#fbfaf5"/>` + Rc(14, 14, W - 28, H - 28, { w: 2.2 });
    // title block
    const tx = W - 404, ty = H - 92;
    s += Rc(tx, ty, 390, 78, { w: 1.6 }) + L(tx, ty + 26, tx + 390, ty + 26) + L(tx, ty + 52, tx + 390, ty + 52) + L(tx + 260, ty + 26, tx + 260, ty + 78);
    s += T(tx + 8, ty + 18, 'PLC FACTORY  ·  ' + m.name.toUpperCase(), { s: 12, w: 1 });
    s += T(tx + 8, ty + 44, title, { s: 13, w: 1 }) + T(tx + 268, ty + 44, `DWG E-${m.id.slice(1)}0${no}`, { s: 12 });
    s += T(tx + 8, ty + 70, 'MAINTENANCE COPY · KEEP IN PANEL', { s: 10 }) + T(tx + 268, ty + 70, `SHEET ${no} OF ${total}`, { s: 12, w: 1 });
    return s;
  }
  const lineNo = (y, n) => T(36, y + 4, String(n), { s: 12, w: 1 });
  const wireNo = (x, y, n) => T(x, y - 5, String(n), { s: 10.5, a: 'middle' });
  const term = (x, y, n) => C(x, y, 5, { f: '#fff' }) + T(x, y + 18, 'X1-' + n, { s: 9.5, a: 'middle' });

  // ---------- Sheet 1: power ----------
  function powerSheet(m, D) {
    let s = sheetFrame(m, 1, 3, 'POWER DISTRIBUTION');
    const px = [120, 150, 180];
    s += T(110, 62, '480 VAC  3 PH  60 HZ', { s: 12, w: 1 }) + T(110, 78, 'FROM MCC BUCKET 4B', { s: 10.5 });
    ['L1', 'L2', 'L3'].forEach((n, i) => { s += T(px[i], 100, n, { s: 11, a: 'middle', w: 1 }) + L(px[i], 106, px[i], 140); });
    // DS1 disconnect (ganged, dashed link) and Q1 breaker
    px.forEach(x => { s += L(x, 140, x - 10, 164) + dot(x, 140) + L(x, 168, x, 200); });
    s += L(98, 154, 190, 154, { d: '4 3', w: 1.2 }) + T(200, 152, 'DS1', { w: 1 }) + T(200, 168, 'MAIN DISCONNECT', { s: 10.5 }) + T(200, 182, 'LOCKOUT POINT', { s: 10.5, c: RED, w: 1 });
    px.forEach(x => { s += `<path d="M${x} 200 q 10 12 0 24" fill="none" stroke="${INK}" stroke-width="1.6"/>` + L(x, 224, x, 250); });
    s += T(200, 216, 'Q1', { w: 1 }) + T(200, 230, 'MAIN BREAKER 20 A', { s: 10.5 });
    // Horizontal power bus
    const by = [270, 290, 310], loads = D.loads, n = loads.length, colW = 190, x0 = 300;
    px.forEach((x, i) => { s += L(x, 250, x, by[i]) + dot(x, by[i]) + L(x, by[i], x0 + colW * (n + 0.5) + 90, by[i]); });
    ['L1', 'L2', 'L3'].forEach((t, i) => { s += T(x0 + colW * (n + 0.5) + 96, by[i] + 4, t, { s: 10 }); });
    loads.forEach((ld, j) => {
      const cx = x0 + j * colW, xs = [cx, cx + 20, cx + 40], ref = 103 + j;
      xs.forEach((x, i) => { s += dot(x, by[i]) + L(x, by[i], x, 360); });
      s += T(cx + 20, 352, String(ref), { a: 'middle', w: 1, s: 12 });
      if (ld.drive) {
        s += Rc(cx - 14, 360, 68, 70, { f: '#fff' }) + T(cx + 20, 384, ld.k, { a: 'middle', w: 1 }) + T(cx + 20, 400, 'VFD', { a: 'middle', s: 10.5 }) + T(cx + 20, 416, 'FWD/REV: ' + D.O.filter(o => o.kind === 'cr' && /trav/i.test(o.tag)).map(o => o.line).join(', '), { a: 'middle', s: 9 });
        xs.forEach(x => { s += L(x, 430, x, 470); });
      } else {
        // contactor main contacts
        xs.forEach(x => { s += L(x, 360, x, 372) + L(x - 8, 372, x + 8, 372) + L(x - 8, 384, x + 8, 384) + L(x, 384, x, 410); });
        s += L(cx - 12, 378, cx + 52, 378, { d: '3 3', w: 1 }) + T(cx + 58, 376, ld.k, { w: 1 }) + T(cx + 58, 390, `coil ${D.O.find(o => o.addr === ld.out).line}`, { s: 9.5 });
        if (ld.ol) {
          xs.forEach(x => { s += `<path d="M${x} 410 q 7 5 0 10 q -7 5 0 10 q 7 5 0 10" fill="none" stroke="${INK}" stroke-width="1.5"/>` + L(x, 440, x, 470); });
          s += T(cx + 58, 428, ld.ol, { w: 1 }) + T(cx + 58, 442, (D.I.find(i => i.kind === 'ol' && i.dev === ld.ol) ? 'aux NC: ' + D.I.find(i => i.kind === 'ol' && i.dev === ld.ol).line : 'aux not wired'), { s: 9.5 });
        } else xs.forEach(x => { s += L(x, 410, x, 470); });
      }
      s += T(cx - 6, 466, 'T1', { s: 9, a: 'end' });
      if (ld.heater) { s += Rc(cx - 10, 470, 60, 56, { f: '#fff' }); xs.forEach(x => { s += `<path d="M${x} 474 l5 6 l-10 6 l10 6 l-10 6 l10 6 l-10 6 l5 6" fill="none" stroke="${INK}" stroke-width="1.3"/>`; }); }
      else { s += C(cx + 20, 500, 30, { f: '#fff' }) + T(cx + 20, 497, 'MTR', { a: 'middle', s: 11, w: 1 }) + T(cx + 20, 512, ld.load, { a: 'middle', s: 11 }); }
      s += T(cx + 20, 550, ld.load + '  ' + ld.what, { a: 'middle', s: 11, w: 1 }) + T(cx + 20, 566, ld.rating, { a: 'middle', s: 10 });
    });
    // Control power: transformer and 24 V supply
    const tx = x0 + n * colW + 20;
    s += dot(tx, by[0]) + dot(tx + 24, by[1]) + L(tx, by[0], tx, 360) + L(tx + 24, by[1], tx + 24, 360);
    s += Rc(tx - 6, 340, 12, 20, { f: '#fff' }) + Rc(tx + 18, 340, 12, 20, { f: '#fff' }) + T(tx + 36, 354, 'FU1, FU2  3 A', { s: 9.5 });
    s += `<path d="M${tx - 4} 372 q 8 6 16 0 q 8 6 16 0 q 8 6 16 0" fill="none" stroke="${INK}" stroke-width="1.5"/><path d="M${tx - 4} 386 q 8 -6 16 0 q 8 -6 16 0 q 8 -6 16 0" fill="none" stroke="${INK}" stroke-width="1.5"/>` + L(tx, 360, tx, 370) + L(tx + 24, 360, tx + 24, 370);
    s += T(tx + 54, 382, 'T1  480/120 VAC 250 VA', { s: 10 }) + L(tx, 388, tx, 420) + L(tx + 24, 388, tx + 24, 420);
    s += Rc(tx - 16, 420, 74, 56, { f: '#fff' }) + T(tx + 21, 442, 'PS1', { a: 'middle', w: 1 }) + T(tx + 21, 458, '24 V DC 5 A', { a: 'middle', s: 10 });
    s += L(tx, 476, tx, 600) + L(tx + 36, 476, tx + 36, 620) + `<g data-p="psu" class="hot">` + Rc(tx - 16, 420, 74, 56, { f: 'transparent', c: 'transparent' }) + '</g>';
    s += L(tx, 600, tx - 20, 600) + L(tx + 36, 620, tx - 20, 620) + T(tx - 24, 604, '+24V  TO 200 (SH 2), 300 (SH 3)', { s: 10.5, w: 1, a: 'end' }) + T(tx - 24, 624, '0V  (DC COM)  TO SH 2, SH 3', { s: 10.5, w: 1, a: 'end' });
    s += T(60, 690, 'All lines dead when DS1 is OFF. Lock and tag DS1, then test for zero energy (try START) before touching anything.', { s: 11, c: RED });
    return s;
  }

  // ---------- Sheet 2: inputs ----------
  function inputSheet(m, D, hl, marks) {
    let s = sheetFrame(m, 2, 3, 'PLC INPUTS  I:0');
    const rows = D.I, y0 = 160, rowH = Math.min(56, (m.io['I:1.0'] ? 380 : 450) / Math.max(1, rows.length)), mx = 760;
    s += T(70, 54, '+24V DC', { w: 1 }) + T(70, 70, 'FROM PS1 (SH 1)', { s: 10 }) + lineNo(y0 - 46, 200);
    s += L(90, 76, 90, 96) + Rc(84, 96, 12, 22, { f: '#fff' }) + T(104, 112, 'F2  2 A', { s: 10 });
    s += L(90, 118, 90, y0 + rowH * (rows.length - 1)) + wireNo(108, y0 - 22, 200);
    s += Rc(mx, y0 - 30, 110, rowH * rows.length + 50, { f: '#eef1f4', w: 2 }) + T(mx + 55, y0 - 38, 'DC INPUT  I:0', { a: 'middle', w: 1, s: 12 }) + T(mx + 55, y0 - 54, '16 PT SINKING', { a: 'middle', s: 10 });
    rows.forEach((d, i) => {
      const y = y0 + i * rowH, on = hl === d.addr;
      s += `<g data-p="${d.addr}" class="hot${on ? ' hl' : ''}">`;
      if (on) s += `<rect x="60" y="${y - rowH / 2 + 2}" width="${mx + 330 - 60}" height="${rowH - 4}" fill="#ffd54a55" stroke="none"/>`;
      s += `<rect x="60" y="${y - rowH / 2 + 2}" width="${mx + 330 - 60}" height="${rowH - 4}" fill="transparent"/>`;
      s += lineNo(y, d.line) + dot(90, y) + L(90, y, 220, y) + inSym(d, 220, y) + L(280, y, 540, y) + term(540, y, d.term) + L(545, y, mx, y);
      s += T(212, y - 7, d.dev, { a: 'end', w: 1, s: 12 });
      s += wireNo(130, y, 200) + wireNo(420, y, d.wire) + wireNo(650, y, d.wire);
      s += T(mx + 8, y + 4, 'IN' + d.addr.split('/')[1], { s: 11 }) + T(mx + 118, y + 4, d.addr, { s: 12, w: 1 }) + T(mx + 184, y + 4, d.tag, { s: 11 });
      if (d.kind === 'ol') s += T(296, y + 4, '(SH 1)', { s: 9 });
      const mk = marks && marks[d.addr];
      if (mk) s += T(300, y + 19, mk, { s: 16, c: RED, f: '"Comic Sans MS", "Segoe Print", cursive' });
      s += '</g>';
    });
    const ey = y0 + rowH * rows.length;
    s += T(mx + 8, ey + 4, 'DC COM', { s: 11 }) + L(mx, ey, 600, ey) + L(600, ey, 600, ey + 40) + T(590, ey + 56, '0V  (DC COM) FROM PS1', { s: 10.5, w: 1, a: 'middle' });
    if (m.io['I:1.0']) {
      const ay = Math.min(H - 150, ey + 70);
      s += `<g data-p="ana" class="hot${hl === 'I:1.0' ? ' hl' : ''}">` + (hl === 'I:1.0' ? `<rect x="60" y="${ay - 26}" width="${mx + 270}" height="52" fill="#ffd54a55"/>` : `<rect x="60" y="${ay - 26}" width="${mx + 270}" height="52" fill="transparent"/>`);
      s += lineNo(ay, 200 + rows.length + 2) + C(250, ay, 18, { f: '#fff' }) + T(250, ay + 4, 'TT', { a: 'middle', w: 1, s: 11 }) + T(250, ay - 24, 'TT1', { a: 'middle', w: 1, s: 12 });
      s += L(268, ay - 6, 540, ay - 6) + L(268, ay + 6, 540, ay + 6) + T(420, ay - 10, '+  4-20 mA', { s: 10, a: 'middle' }) + Rc(mx, ay - 22, 110, 44, { f: '#eef1f4', w: 2 }) + L(540, ay - 6, mx, ay - 6) + L(540, ay + 6, mx, ay + 6);
      s += T(mx + 8, ay + 4, 'IN0 +/-', { s: 11 }) + T(mx + 118, ay + 4, 'I:1.0', { s: 12, w: 1 }) + T(mx + 184, ay + 4, 'TEMP 0-150 °C', { s: 11 }) + T(mx + 55, ay - 28, 'ANALOG IN  I:1', { a: 'middle', w: 1, s: 11 }) + '</g>';
    }
    return s;
  }

  // ---------- Sheet 3: outputs ----------
  function outputSheet(m, D, hl, marks) {
    let s = sheetFrame(m, 3, 3, 'PLC OUTPUTS  O:0');
    const rows = D.O, rowH = Math.min(52, 520 / Math.max(1, rows.length)), y0 = 130, mx = 110, rr = 960;
    s += T(mx, 60, '+24V DC FROM PS1 (SH 1)', { s: 11, w: 1 }) + L(mx + 55, 66, mx + 55, 78) + Rc(mx + 49, 78, 12, 22, { f: '#fff' }) + T(mx + 68, 92, 'F3  4 A', { s: 10 }) + L(mx + 55, 100, mx + 55, y0 - 40);
    s += lineNo(y0 - 50, 300) + T(mx + 40, y0 - 46, '300', { s: 10.5, a: 'end' });
    s += Rc(mx, y0 - 40, 110, rowH * rows.length + 30, { f: '#eef1f4', w: 2 }) + T(mx + 55, y0 - 22, 'DC OUTPUT  O:0', { a: 'middle', w: 1, s: 12 }) + T(mx + 55, y0 - 8, 'VDC', { a: 'middle', s: 10 });
    s += T(rr - 10, 70, '0V', { w: 1, a: 'end' }) + T(rr - 10, 86, '(DC COM)', { s: 10, a: 'end' }) + L(rr, 76, rr, y0 + rowH * (rows.length - 1));
    rows.forEach((d, i) => {
      const y = y0 + i * rowH, on = hl === d.addr;
      s += `<g data-p="${d.addr}" class="hot${on ? ' hl' : ''}">`;
      s += `<rect x="40" y="${y - rowH / 2 + 2}" width="${rr - 30}" height="${rowH - 4}" fill="${on ? '#ffd54a55' : 'transparent'}"/>`;
      s += lineNo(y, d.line) + T(mx - 6, y + 4, d.addr, { s: 12, w: 1, a: 'end' }) + T(mx + 8, y + 4, 'OUT' + d.addr.split('/')[1], { s: 11 });
      s += L(mx + 110, y, 470, y) + term(470, y, d.term) + L(475, y, 700, y) + outSym(d, 700, y) + L(760, y, rr, y) + dot(rr, y);
      s += wireNo(300, y, d.wire) + wireNo(600, y, d.wire) + T(730, y - 18, d.dev, { a: 'middle', w: 1, s: 12 }) + T(790, y - 6, d.tag, { s: 10.5 });
      const ref = d.load ? (d.load.drive ? 'drive input' : `contacts ${103 + D.loads.indexOf(d.load)}`) : '';
      if (ref) s += T(790, y + 15, ref, { s: 9.5 });
      const mk = marks && marks[d.addr];
      if (mk) s += T(488, y + 19, mk, { s: 16, c: RED, f: '"Comic Sans MS", "Segoe Print", cursive' });
      s += '</g>';
    });
    return s;
  }

  // ---------- Viewer ----------
  const box = document.createElement('div'); box.id = 'prints'; box.hidden = true; box.setAttribute('role', 'dialog');
  box.innerHTML = `<div class="pr-bar"><b class="pr-t"></b><span class="pr-tabs"></span><span class="sp"></span>
    <button data-z="-1" aria-label="Zoom out">−</button><button data-z="1" aria-label="Zoom in">+</button><button data-key>Symbols</button><button data-x>Close</button></div>
    <div class="pr-main"><div class="pr-sheet"></div><div class="pr-side" hidden></div></div>`;
  document.body.appendChild(box);
  const sheetEl = box.querySelector('.pr-sheet'), side = box.querySelector('.pr-side');
  let m = null, sheet = 1, zoom = 1, sel = null;
  const marks = {}; // m.id -> addr -> text pencilled on the print

  function hlAddr() {
    if (sel) return sel;
    const S = P.shift, lvl = P.shiftUI && P.shiftUI.level;
    if (!S || !S.active || lvl !== 1) return null;
    const c = S.calls.find(c => (c.state === 'open') && c.f.cell === m.id && c.f.print);
    return c ? c.f.print : null;
  }
  function draw() {
    const D = devices(m), hl = hlAddr(), mk = marks[m.id] || {};
    const body = sheet === 1 ? powerSheet(m, D) : sheet === 2 ? inputSheet(m, D, hl, mk) : outputSheet(m, D, hl, mk);
    sheetEl.innerHTML = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" style="width:${zoom * 100}%">${body}</svg>`;
    box.querySelector('.pr-t').textContent = m.short + ' prints';
    box.querySelector('.pr-tabs').innerHTML = ['Power', 'Inputs', 'Outputs'].map((n, i) => `<button data-sh="${i + 1}" aria-pressed="${sheet === i + 1}">${i + 1}. ${n}</button>`).join('');
  }
  function showSide(html) { side.hidden = !html; side.innerHTML = html || ''; }
  function info(addr) {
    const D = devices(m), d = D.I.concat(D.O).find(x => x.addr === addr);
    if (addr === 'ana') return showSide(`<h4>TT1 temperature transmitter</h4><p>Loop powered, 4-20 mA into analog input I:1.0. 4 mA is 0 °C, 20 mA is 150 °C. A broken wire reads 0 mA.</p><button data-panel="ana">Measure it in the panel</button>`);
    if (addr === 'psu') return showSide(`<h4>PS1 24 V DC power supply</h4><p>Feeds every input (through F2) and every output (through F3). If it is low or dead, everything goes strange at once.</p><button data-panel="psu">Measure it in the panel</button>`);
    if (!d) return showSide('');
    const isIn = d.addr.startsWith('I');
    showSide(`<h4>${esc(d.dev)}  ·  ${esc(d.tag)}</h4>
      <table class="meter"><tr><td>PLC address</td><td><b>${esc(d.addr)}</b></td></tr><tr><td>Line / wire number</td><td><b>${d.line}</b></td></tr>
      <tr><td>Terminal</td><td><b>X1-${d.term}</b></td></tr><tr><td>Contact</td><td><b>${isIn ? (d.nc ? 'Normally closed (NC)' : 'Normally open (NO)') : d.kind === 'lt' ? 'Pilot light' : d.kind === 'sol' ? 'Solenoid' : 'Coil'}</b></td></tr></table>
      <p>${esc(d.desc)}.</p>
      <p class="small">${isIn ? `With the device made, 24 V flows from +24V through F2, ${esc(d.dev)}, wire ${d.wire} and terminal X1-${d.term} into ${esc(d.addr)}. Measure at both ends of wire ${d.wire} to find where it stops.` : `When ${esc(d.addr)} turns on, the card sends 24 V out on wire ${d.wire} through X1-${d.term} to ${esc(d.dev)}, and back to 0V.`}</p>
      <button data-panel="${esc(d.addr)}">Find it in the panel</button>`);
  }

  function open(machine, at) {
    m = machine; sel = null; showSide('');
    if (at) { sel = at; sheet = at.startsWith('O') ? 3 : at === 'psu' ? 1 : 2; } else sheet = 2;
    if (document.pointerLockElement) document.exitPointerLock();
    G.clearKeys(); box.hidden = false; draw(); if (at) info(at);
  }
  function close() { m = null; box.hidden = true; }

  box.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (b && m) {
      if (b.dataset.x !== undefined) return close();
      if (b.dataset.sh) { sheet = +b.dataset.sh; sel = null; showSide(''); return draw(); }
      if (b.dataset.z) { zoom = Math.max(1, Math.min(3, zoom + (+b.dataset.z) * 0.5)); return draw(); }
      if (b.dataset.key !== undefined) return showSide(side.hidden || !side.querySelector('.key') ? KEY_HTML : '');
      if (b.dataset.panel && P.cabinet) { const mm = m; close(); return P.cabinet.open(mm, b.dataset.panel); }
      return;
    }
    const g = e.target.closest('[data-p]'); if (!g || !m) return;
    sel = g.getAttribute('data-p'); draw(); info(sel);
  });
  addEventListener('keydown', e => { if (e.key === 'Escape' && m) { e.stopImmediatePropagation(); close(); } }, true);

  const KEY_HTML = `<div class="key"><h4>Symbols (Allen-Bradley style)</h4><ul>
    <li><b>PB</b> pushbutton. Bar above the contacts = NO, bar below = NC.</li>
    <li><b>Two plates</b> = normally open contact. A slash through them = normally closed.</li>
    <li><b>LS</b> limit switch (triangle lever). <b>PRX/RS</b> proximity or reed switch (diamond). <b>PS/VS</b> pressure or vacuum switch (dome). <b>FS</b> float switch (ball). <b>PE</b> photo-eye.</li>
    <li><b>Circle</b> = coil: K contactor, CR control relay. A coil lists the line its contacts are on.</li>
    <li><b>Circle with rays</b> = pilot light (G green, A amber, R red). <b>Box with zigzag</b> = solenoid Y.</li>
    <li><b>Line numbers</b> are down the left. Every wire is numbered with the line it starts on, and its number is printed on the wire sleeve in the panel.</li>
    <li><b>X1-n</b> = terminal n on terminal strip X1. <b>Red pencil</b> = your own meter readings.</li></ul></div>`;

  P.prints = {
    open, close, isOpen: () => !!m, devices,
    mark(mach, addr, text) { (marks[mach.id] = marks[mach.id] || {})[addr] = text; if (m === mach) draw(); },
    clearMarks() { for (const k in marks) delete marks[k]; }
  };
})(window);
