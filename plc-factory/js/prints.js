/* PLC Factory - electrical prints, Allen-Bradley style.
 * Each cell gets three sheets drawn from its I/O map: power distribution, PLC inputs, PLC outputs.
 * Rungs carry line numbers, wires carry the line number as their wire number, devices carry
 * cross-references (a coil lists the line its contacts are on). Tap a device for its details,
 * or jump to it in the control panel. Small rings are test points: tap one to put the meter's lead on it.
 * Readings taken with the black lead on 0V are pencilled next to the point. */
(function (root) {
  'use strict';
  const P = root.PLCF, G = P.game;
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const W = 1100, H = 760, INK = '#16202a', RED = '#c0262d';

  // ---------- Devices from the I/O map (the same circuit the meter reads: wiring.js) ----------
  const WR = P.wiring, devices = m => WR.devices(m);

  // ---------- Drawing helpers ----------
  const T = (x, y, s, o = {}) => `<text x="${x}" y="${y}" font-size="${o.s || 13}" fill="${o.c || INK}" text-anchor="${o.a || 'start'}" font-family="${o.f || 'Arial, Helvetica, sans-serif'}"${o.w ? ' font-weight="700"' : ''}>${esc(s)}</text>`;
  const L = (x1, y1, x2, y2, o = {}) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${o.c || INK}" stroke-width="${o.w || 1.6}"${o.d ? ` stroke-dasharray="${o.d}"` : ''}/>`;
  const Rc = (x, y, w, h, o = {}) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${o.f || 'none'}" stroke="${o.c || INK}" stroke-width="${o.w || 1.6}"${o.d ? ` stroke-dasharray="${o.d}"` : ''}/>`;
  const C = (x, y, r, o = {}) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${o.f || 'none'}" stroke="${o.c || INK}" stroke-width="${o.w || 1.6}"/>`;
  const dot = (x, y) => `<circle cx="${x}" cy="${y}" r="3" fill="${INK}"/>`;
  const PENCIL = '"Comic Sans MS", "Segoe Print", cursive';
  // A test point: a ring you can put a meter lead on, with the last reading pencilled beside it
  function TP(m, x, y, node, o = {}) {
    const l = P.meter ? P.meter.lead(m, node) : null, col = l === 'red' ? RED : l === 'black' ? '#111' : null, mk = P.meter ? P.meter.marks(m)[node] : null;
    return `<g data-tp="${node}" class="tp"><circle cx="${x}" cy="${y}" r="13" fill="transparent"/><circle cx="${x}" cy="${y}" r="${o.r || 4.5}" fill="#fff" stroke="${col || '#3f6f9f'}" stroke-width="${col ? 3.2 : 1.6}"/>`
      + (col ? `<path d="M${x + 4} ${y - 4} l10 -13" stroke="${col}" stroke-width="3.2" stroke-linecap="round"/>` : '')
      + (mk ? T(x + (o.mx || 6), y + (o.my || -10), mk, { s: 14, c: RED, f: PENCIL, a: o.ma || 'start' }) : '') + '</g>';
  }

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
    s += T(tx + 8, ty + 44, title, { s: 13, w: 1 }) + T(tx + 268, ty + 44, `DWG E-${/^c\d$/.test(m.id) ? m.id.slice(1) : m.id.toUpperCase()}0${no}`, { s: 12 });
    s += T(tx + 8, ty + 70, 'MAINTENANCE COPY · KEEP IN PANEL', { s: 10 }) + T(tx + 268, ty + 70, `SHEET ${no} OF ${total}`, { s: 12, w: 1 });
    return s;
  }
  const lineNo = (y, n) => T(36, y + 4, String(n), { s: 12, w: 1 });
  const wireNo = (x, y, n) => T(x, y - 5, String(n), { s: 10.5, a: 'middle' });
  const term = (x, y, n) => C(x, y, 5, { f: '#fff' }) + T(x, y + 18, 'X1-' + n, { s: 9.5, a: 'middle' });

  // ---------- Sheet 1: power ----------
  function powerSheet(m, D) {
    let s = sheetFrame(m, 1, 3, 'POWER DISTRIBUTION');
    const px = [120, 150, 180], PWR = P.power, B = PWR ? PWR.net(m).B : null, tp = (x, y, id, o) => (B ? TP(m, x, y, id, o) : '');
    const ground = (x, y) => L(x, y, x, y + 8) + L(x - 9, y + 8, x + 9, y + 8) + L(x - 6, y + 12, x + 6, y + 12) + L(x - 3, y + 16, x + 3, y + 16);
    s += T(110, 62, '480 VAC  3 PH  60 HZ', { s: 12, w: 1 }) + T(110, 78, 'FROM MCC BUCKET 4B', { s: 10.5 });
    ['L1', 'L2', 'L3'].forEach((n, i) => { s += T(px[i], 100, n, { s: 11, a: 'middle', w: 1 }) + L(px[i], 106, px[i], 140) + tp(px[i], 122, 'pw:L' + (i + 1), { mx: i === 0 ? -8 : 6, ma: i === 0 ? 'end' : 'start' }); });
    if (B) s += T(200, 120, 'LINE SIDE: LIVE EVEN', { s: 10, c: RED, w: 1 }) + T(200, 133, 'WITH DS1 OFF', { s: 10, c: RED, w: 1 });
    // DS1 disconnect (ganged, dashed link) and Q1 breaker
    px.forEach((x, i) => { s += L(x, 140, x - 10, 164) + dot(x, 140) + L(x, 168, x, 200) + tp(x, 186, 'pw:D' + (i + 1), { mx: -8, ma: 'end', my: 4 }); });
    s += L(98, 154, 190, 154, { d: '4 3', w: 1.2 }) + T(200, 152, 'DS1', { w: 1 }) + T(200, 168, 'MAIN DISCONNECT', { s: 10.5 }) + T(200, 182, 'LOCKOUT POINT', { s: 10.5, c: RED, w: 1 });
    px.forEach((x, i) => { s += `<path d="M${x} 200 q 10 12 0 24" fill="none" stroke="${INK}" stroke-width="1.6"/>` + L(x, 224, x, 250) + tp(x, 240, 'pw:B' + (i + 1), { mx: -8, ma: 'end', my: 4 }); });
    s += T(200, 216, 'Q1', { w: 1 }) + T(200, 230, `MAIN BREAKER ${B && B.length ? PWR.mainA(m) : 20} A`, { s: 10.5 });
    // Horizontal power bus
    const by = [270, 290, 310], loads = D.loads, n = loads.length, colW = 190, x0 = 300;
    px.forEach((x, i) => { s += L(x, 250, x, by[i]) + dot(x, by[i]) + L(x, by[i], x0 + colW * (n + 0.5) + 90, by[i]); });
    ['L1', 'L2', 'L3'].forEach((t, i) => { s += T(x0 + colW * (n + 0.5) + 96, by[i] + 4, t, { s: 10 }); });
    loads.forEach((ld, j) => {
      const cx = x0 + j * colW, xs = [cx, cx + 20, cx + 40], ref = 103 + j, b = B && B[j], n = j + 1;
      xs.forEach((x, i) => { s += dot(x, by[i]) + L(x, by[i], x, 360); });
      s += T(cx - 16, 336, String(ref), { a: 'end', w: 1, s: 12 });
      if (b) {
        xs.forEach((x, i) => { s += Rc(x - 4, 318, 8, 20, { f: '#fff', w: 1.3 }) + L(x, 318, x, 338, { w: 1 }) + tp(x, 348, `pw:F${n}.${i + 1}`, { r: 3.8, mx: 0, my: -8, ma: 'middle' }); });
        s += T(cx + 50, 326, `${b.fuses[0]}-${b.fuses[2].slice(2)}`, { s: 10, w: 1 }) + T(cx + 50, 339, `${b.fuseA} A`, { s: 9.5 });
      }
      if (ld.drive) {
        s += Rc(cx - 14, 360, 68, 70, { f: '#fff' }) + T(cx + 20, 392, ld.k, { a: 'middle', w: 1 }) + T(cx + 20, 406, 'VFD', { a: 'middle', s: 10.5 }) + T(cx + 20, 420, 'FWD/REV: ' + D.O.filter(o => o.kind === 'cr' && /trav/i.test(o.tag)).map(o => o.line).join(', '), { a: 'middle', s: 9 });
        if (b) xs.forEach((x, i) => { s += tp(x, 370, `pw:M${n}.${i + 1}`, { r: 3.8, mx: 0, my: 14, ma: 'middle' }); });
        xs.forEach(x => { s += L(x, 430, x, 470); });
      } else {
        // contactor main contacts
        xs.forEach(x => { s += L(x, 360, x, 372) + L(x - 8, 372, x + 8, 372) + L(x - 8, 384, x + 8, 384) + L(x, 384, x, 410); });
        s += L(cx - 12, 378, cx + 52, 378, { d: '3 3', w: 1 }) + T(cx + 58, 376, ld.k, { w: 1 }) + T(cx + 58, 390, `coil ${D.O.find(o => o.addr === ld.out).line}`, { s: 9.5 });
        if (b && b.k) xs.forEach((x, i) => { s += tp(x, 398, `pw:K${n}.${i + 1}`, { r: 3.8, mx: 0, my: -7, ma: 'middle' }); });
        if (ld.ol) {
          xs.forEach(x => { s += `<path d="M${x} 410 q 7 5 0 10 q -7 5 0 10 q 7 5 0 10" fill="none" stroke="${INK}" stroke-width="1.5"/>` + L(x, 440, x, 470); });
          s += T(cx + 58, 428, ld.ol, { w: 1 }) + T(cx + 58, 442, (D.I.find(i => i.kind === 'ol' && i.dev === ld.ol) ? 'aux NC: ' + D.I.find(i => i.kind === 'ol' && i.dev === ld.ol).line : 'aux not wired'), { s: 9.5 });
          if (b && b.ol) { s += T(cx + 58, 455, `set ${b.fla} A (FLA)`, { s: 9.5 }); xs.forEach((x, i) => { s += tp(x, 450, `pw:O${n}.${i + 1}`, { r: 3.8, mx: 0, my: -7, ma: 'middle' }); }); }
        } else xs.forEach(x => { s += L(x, 410, x, 470); });
      }
      const isDrv = b ? b.kind === 'drive' : !!ld.drive;
      if (!ld.drive) s += T(cx - 6, 466, 'T1', { s: 9, a: 'end' });
      if (b && !ld.drive) xs.forEach((x, i) => { s += tp(x, 468, `pw:M${n}.${i + 1}`, { r: 3.8, mx: i === 2 ? 8 : 0, my: i === 2 ? 4 : -7, ma: i === 2 ? 'start' : 'middle' }); });
      if (ld.heater) { s += Rc(cx - 10, 474, 60, 52, { f: '#fff' }); xs.forEach(x => { s += `<path d="M${x} 476 l5 6 l-10 6 l10 6 l-10 6 l10 6 l-10 6 l5 6" fill="none" stroke="${INK}" stroke-width="1.3"/>`; }); }
      else if (isDrv && !ld.drive) { s += Rc(cx - 14, 474, 68, 50, { f: '#fff' }) + T(cx + 20, 496, ld.load, { a: 'middle', w: 1 }) + T(cx + 20, 512, 'DRIVE INPUT', { a: 'middle', s: 9.5 }); }
      else { s += C(cx + 20, 500, 30, { f: '#fff' }) + T(cx + 20, 497, 'MTR', { a: 'middle', s: 11, w: 1 }) + T(cx + 20, 512, ld.load, { a: 'middle', s: 11 }); }
      if (b && b.kind !== 'drive') s += L(cx + 50, 500, cx + 66, 500) + ground(cx + 66, 500) + tp(cx + 66, 500, `pw:M${n}.G`, { r: 3.8, mx: 8, my: -6 });
      s += T(cx + 20, 550, ld.load + '  ' + ld.what, { a: 'middle', s: 11, w: 1 }) + T(cx + 20, 566, ld.rating, { a: 'middle', s: 10 });
    });
    // Control power: transformer and 24 V supply
    const tx = x0 + n * colW + 20;
    s += dot(tx, by[0]) + dot(tx + 24, by[1]) + L(tx, by[0], tx, 360) + L(tx + 24, by[1], tx + 24, 360);
    s += Rc(tx - 6, 340, 12, 20, { f: '#fff' }) + Rc(tx + 18, 340, 12, 20, { f: '#fff' }) + T(tx + 36, 354, 'FU1, FU2  3 A', { s: 9.5 });
    s += `<path d="M${tx - 4} 372 q 8 6 16 0 q 8 6 16 0 q 8 6 16 0" fill="none" stroke="${INK}" stroke-width="1.5"/><path d="M${tx - 4} 386 q 8 -6 16 0 q 8 -6 16 0 q 8 -6 16 0" fill="none" stroke="${INK}" stroke-width="1.5"/>` + L(tx, 360, tx, 370) + L(tx + 24, 360, tx + 24, 370);
    s += T(tx + 54, 382, 'T1  480/120 VAC 250 VA', { s: 10 }) + L(tx, 388, tx, 420) + L(tx + 24, 388, tx + 24, 420);
    if (B) {
      s += tp(tx, 364, 'pw:C1', { r: 3.6, mx: -8, ma: 'end', my: 4 }) + tp(tx + 24, 364, 'pw:C2', { r: 3.6, mx: 8, my: 4 });
      s += T(tx - 8, 403, 'X1', { s: 9.5, a: 'end' }) + tp(tx, 406, 'pw:X1', { r: 3.6, mx: -8, ma: 'end', my: 14 }) + tp(tx + 24, 406, 'pw:X2', { r: 3.6, mx: 8, my: 14 }) + T(tx + 30, 401, 'X2', { s: 9.5 });
      s += L(tx + 24, 412, tx + 84, 412) + dot(tx + 24, 412) + ground(tx + 84, 412) + tp(tx + 84, 412, 'pw:PE', { r: 3.6, mx: 8, my: -4 }) + T(tx + 96, 432, 'PE', { s: 10, w: 1 });
    }
    s += Rc(tx - 16, 420, 74, 56, { f: '#fff' }) + T(tx + 21, 442, 'PS1', { a: 'middle', w: 1 }) + T(tx + 21, 458, '24 V DC 5 A', { a: 'middle', s: 10 });
    s += L(tx, 476, tx, 600) + L(tx + 36, 476, tx + 36, 620) + `<g data-p="psu" class="hot">` + Rc(tx - 16, 420, 74, 56, { f: 'transparent', c: 'transparent' }) + '</g>';
    s += T(tx - 6, 492, '+', { s: 12, w: 1, a: 'end' }) + T(tx + 42, 492, '−', { s: 12, w: 1 }) + TP(m, tx, 498, 'PS+', { mx: -8, ma: 'end' }) + TP(m, tx + 36, 498, '0V');
    s += L(tx, 600, tx - 20, 600) + L(tx + 36, 620, tx - 20, 620) + T(tx - 24, 604, '+24V  TO 200 (SH 2), 300 (SH 3)', { s: 10.5, w: 1, a: 'end' }) + T(tx - 24, 624, '0V  (DC COM)  TO SH 2, SH 3', { s: 10.5, w: 1, a: 'end' });
    s += T(60, 690, 'All lines dead when DS1 is OFF. Lock and tag DS1, then test for zero energy (try START) before touching anything.', { s: 11, c: RED });
    return s;
  }

  // ---------- Sheet 2: inputs ----------
  function inputSheet(m, D, hl, marks) {
    let s = sheetFrame(m, 2, 3, 'PLC INPUTS  I:0');
    const rows = D.I, y0 = 160, rowH = Math.min(56, (m.io['I:1.0'] ? 380 : 450) / Math.max(1, rows.length)), mx = 760;
    s += T(70, 54, '+24V DC', { w: 1 }) + T(70, 70, 'FROM PS1 (SH 1)', { s: 10 }) + lineNo(y0 - 46, 200);
    s += L(90, 76, 90, 96) + Rc(84, 96, 12, 22, { f: '#fff' }) + T(104, 112, 'F2  2 A', { s: 10 }) + TP(m, 90, 88, 'F2:L', { mx: -8, ma: 'end' }) + TP(m, 90, 126, '200', { mx: -8, ma: 'end' });
    s += L(90, 118, 90, y0 + rowH * (rows.length - 1)) + wireNo(108, y0 - 22, 200);
    s += Rc(mx, y0 - 30, 110, rowH * rows.length + 50, { f: '#eef1f4', w: 2 }) + T(mx + 55, y0 - 38, 'DC INPUT  I:0', { a: 'middle', w: 1, s: 12 }) + T(mx + 55, y0 - 54, '16 PT SINKING', { a: 'middle', s: 10 });
    rows.forEach((d, i) => {
      const y = y0 + i * rowH, on = hl === d.addr;
      s += `<g data-p="${d.addr}" class="hot${on ? ' hl' : ''}">`;
      if (on) s += `<rect x="60" y="${y - rowH / 2 + 2}" width="${mx + 330 - 60}" height="${rowH - 4}" fill="#ffd54a55" stroke="none"/>`;
      void i;
      s += `<rect x="60" y="${y - rowH / 2 + 2}" width="${mx + 330 - 60}" height="${rowH - 4}" fill="transparent"/>`;
      if (d.kind === 'hmi') {
        s += lineNo(y, d.line) + T(220, y + 4, 'SET FROM THE HMI OVER THE NETWORK  ·  NO FIELD WIRING', { s: 10.5 }) + L(545, y, mx, y, { d: '4 4', w: 1 });
        s += T(mx + 8, y + 4, 'IN' + d.addr.split('/')[1], { s: 11 }) + T(mx + 118, y + 4, d.addr, { s: 12, w: 1 }) + T(mx + 184, y + 4, d.tag, { s: 11 }) + '</g>';
        return;
      }
      s += lineNo(y, d.line) + dot(90, y) + L(90, y, 220, y) + inSym(d, 220, y) + L(280, y, 540, y) + term(540, y, d.term) + L(545, y, mx, y);
      s += T(212, y - 7, d.dev, { a: 'end', w: 1, s: 12 });
      s += wireNo(130, y, 200) + wireNo(420, y, d.wire) + wireNo(650, y, d.wire);
      s += T(mx + 8, y + 4, 'IN' + d.addr.split('/')[1], { s: 11 }) + T(mx + 118, y + 4, d.addr, { s: 12, w: 1 }) + T(mx + 184, y + 4, d.tag, { s: 11 });
      if (d.kind === 'ol') s += T(296, y + 4, '(SH 1)', { s: 9 });
      if (d.ext) s += T(250, y - 14, 'IN THE ' + d.ext.toUpperCase(), { s: 8.5, a: 'middle' });
      // test points: device +24V side and output side (3-wire sensors also have their 0V wire), X1, the card
      const L0 = d.line;
      s += TP(m, 220, y, L0 + ':p', { mx: -4, my: -12, ma: 'end' }) + TP(m, 280, y, L0 + ':o');
      if (d.wires === 3) s += L(261, y + 17, 268, y + 17) + TP(m, 272, y + 17, L0 + ':n', { r: 3.5, my: 14 }) + T(279, y + 26, 'BU 0V', { s: 8 });
      s += TP(m, 524, y, 'X' + d.term + ':f', { mx: -6, ma: 'end' }) + TP(m, 540, y, 'X' + d.term, { r: 5 }) + TP(m, mx - 14, y, d.addr + ':w', { mx: -6, ma: 'end' }) + TP(m, mx, y, d.addr);
      s += '</g>';
    });
    const ey = y0 + rowH * rows.length;
    s += T(mx + 8, ey + 4, 'DC COM', { s: 11 }) + L(mx, ey, 600, ey) + L(600, ey, 600, ey + 40) + T(590, ey + 56, '0V  (DC COM) FROM PS1', { s: 10.5, w: 1, a: 'middle' });
    s += TP(m, mx, ey, 'COM') + TP(m, 600, ey + 40, '0V', { mx: 8 });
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
    s += TP(m, mx + 55, 72, 'F3:L', { mx: -8, ma: 'end' }) + TP(m, mx + 55, 106, '300', { mx: -8, ma: 'end' }) + TP(m, mx + 75, y0 - 40, 'VDC', { my: -6 });
    s += lineNo(y0 - 50, 300) + T(mx + 40, y0 - 46, '300', { s: 10.5, a: 'end' });
    s += Rc(mx, y0 - 40, 110, rowH * rows.length + 30, { f: '#eef1f4', w: 2 }) + T(mx + 55, y0 - 22, 'DC OUTPUT  O:0', { a: 'middle', w: 1, s: 12 }) + T(mx + 55, y0 - 8, 'VDC', { a: 'middle', s: 10 });
    s += T(rr - 10, 70, '0V', { w: 1, a: 'end' }) + T(rr - 10, 86, '(DC COM)', { s: 10, a: 'end' }) + L(rr, 76, rr, y0 + rowH * (rows.length - 1)) + TP(m, rr, 92, '0V', { mx: 8 });
    rows.forEach((d, i) => {
      const y = y0 + i * rowH, on = hl === d.addr;
      s += `<g data-p="${d.addr}" class="hot${on ? ' hl' : ''}">`;
      s += `<rect x="40" y="${y - rowH / 2 + 2}" width="${rr - 30}" height="${rowH - 4}" fill="${on ? '#ffd54a55' : 'transparent'}"/>`;
      s += lineNo(y, d.line) + T(mx - 6, y + 4, d.addr, { s: 12, w: 1, a: 'end' }) + T(mx + 8, y + 4, 'OUT' + d.addr.split('/')[1], { s: 11 });
      s += L(mx + 110, y, 470, y) + term(470, y, d.term) + L(475, y, 700, y) + outSym(d, 700, y) + L(760, y, rr, y) + dot(rr, y);
      s += wireNo(300, y, d.wire) + wireNo(600, y, d.wire) + T(730, y - 18, d.dev, { a: 'middle', w: 1, s: 12 }) + T(790, y - 6, d.tag, { s: 10.5 });
      const ref = d.load ? (d.load.drive ? 'drive input' : `contacts ${103 + D.loads.indexOf(d.load)}`) : '';
      if (ref) s += T(790, y + 15, ref, { s: 9.5 });
      s += TP(m, mx + 110, y, d.addr, { my: -9 }) + TP(m, mx + 128, y, d.addr + ':w', { my: 18 }) + TP(m, 470, y, 'X' + d.term, { r: 5, my: -12 }) + TP(m, 486, y, 'X' + d.term + ':f', { my: 18 });
      s += TP(m, 700, y, d.line + ':a', { mx: -4, my: 20, ma: 'end' }) + TP(m, 760, y, d.line + ':b', { my: 20 });
      s += '</g>';
    });
    return s;
  }

  // ---------- Viewer ----------
  const box = document.createElement('div'); box.id = 'prints'; box.hidden = true; box.setAttribute('role', 'dialog');
  box.innerHTML = `<div class="pr-bar"><b class="pr-t"></b><span class="pr-tabs"></span><span class="sp"></span>
    <button data-z="-1" aria-label="Zoom out">−</button><button data-z="1" aria-label="Zoom in">+</button><button data-key>Symbols</button><button data-x>Close</button></div>
    <div class="pr-main"><div class="pr-sheet"></div><div class="pr-side" hidden><div class="pr-meter"></div><div class="pr-info"></div></div></div>`;
  document.body.appendChild(box);
  const sheetEl = box.querySelector('.pr-sheet'), side = box.querySelector('.pr-side'), meterEl = box.querySelector('.pr-meter'), infoEl = box.querySelector('.pr-info');
  let infoHtml = '', meterHtml = '';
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
    const D = devices(m), hl = hlAddr(), mk = {};
    const body = sheet === 1 ? powerSheet(m, D) : sheet === 2 ? inputSheet(m, D, hl, mk) : outputSheet(m, D, hl, mk);
    sheetEl.innerHTML = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" style="width:${zoom * 100}%">${body}</svg>`;
    box.querySelector('.pr-t').textContent = m.short + ' prints';
    box.querySelector('.pr-tabs').innerHTML = ['Power', 'Inputs', 'Outputs'].map((n, i) => `<button data-sh="${i + 1}" aria-pressed="${sheet === i + 1}">${i + 1}. ${n}</button>`).join('');
  }
  const meterOn = () => !!(P.meter && m && (P.meter.S(m).red || P.meter.S(m).next));
  function showSide(html) { if (html !== undefined) { infoHtml = html || ''; infoEl.innerHTML = infoHtml; } refreshMeter(); side.hidden = !infoHtml && !meterOn(); }
  function refreshMeter() { const h = meterOn() ? P.meter.html(m) : ''; if (h !== meterHtml) { meterEl.innerHTML = h; meterHtml = h; } }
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
      <p class="small">${d.kind === 'hmi' ? 'This bit is set from the HMI screen over the network. There is nothing to measure.' : isIn ? `With the device made, 24 V flows from +24V through F2, ${esc(d.dev)}, wire ${d.wire} and terminal X1-${d.term} into ${esc(d.addr)}. Black lead on 0V, then tap the rings along line ${d.line}: where the 24 V stops, the fault is just before.` : `When ${esc(d.addr)} turns on, the card sends 24 V out on wire ${d.wire} through X1-${d.term} to ${esc(d.dev)}, and back to 0V. Tap the rings along line ${d.line} to follow it.`}</p>
      <button data-panel="${esc(d.addr)}">Find it in the panel</button>`);
  }

  function open(machine, at) {
    m = machine; sel = null; meterHtml = ''; showSide('');
    const pwr = !!(at && at.startsWith('pw'));
    if (at) { sel = pwr ? null : at; sheet = at.startsWith('O') ? 3 : at === 'psu' || pwr ? 1 : 2; } else sheet = 2;
    if (document.pointerLockElement) document.exitPointerLock();
    G.clearKeys(); box.hidden = false; draw(); if (pwr) powerInfo(at); else if (at) info(at);
  }
  // A 480 V point: what that branch is, and how to measure down it
  function powerInfo(at) {
    const PW = P.power; if (!PW || !PW.net(m).B.length || !at || at === 'pw:') return showSide('');
    const b = /^pw:\d+$/.test(at) ? PW.net(m).B.find(x => x.n === +at.slice(3)) : PW.branchAt(m, at);
    if (!b) return showSide(`<h4>Control power</h4><p>FU1 and FU2 (3 A) feed T1's 480 V primary from L1 and L2. T1 steps it down to 120 V AC on X1 (X2 is bonded to ground), which feeds PS1. If FU1 or FU2 blows, PS1 goes dead and every 24 V signal with it.</p><button data-panel="pw:ctl">Find it in the panel</button>`);
    showSide(`<h4>${esc(b.load)}  ·  ${esc(b.what || '')}</h4>
      <table class="meter"><tr><td>Fuses</td><td><b>${esc(b.fuses.join(', '))} (${b.fuseA} A)</b></td></tr>${b.k ? `<tr><td>Contactor</td><td><b>${esc(b.k)}, coil on wire ${esc(b.coilLine)}</b></td></tr>` : ''}${b.ol ? `<tr><td>Overload</td><td><b>${esc(b.ol)}, dial ${b.range[0]} to ${b.range[1]} A</b></td></tr>` : ''}</table>
      <p>${esc(PW.nameplate(b))}</p>
      <p class="small">Meter on V AC, phase to phase at each level: fuse bottoms, ${b.k ? 'contactor, ' : ''}${b.ol ? 'overload, ' : ''}${b.kind === 'drive' ? 'drive input' : 'terminal box'}. All three pairs should read about 480 V. Where one pair drops, the open is just above that level. A clamp on one wire reads the current.</p>
      <button data-panel="${esc(at)}">Find it in the panel</button>`);
  }
  function close() { if (m && P.meter) P.meter.release(m, true); m = null; box.hidden = true; }
  // keep the meter's reading live while the prints are open
  let lastT = 0;
  (function loop(t) { if (m && !box.hidden && t - lastT > 300) { lastT = t; refreshMeter(); } requestAnimationFrame(loop); })(0);

  box.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (b && m) {
      if (b.dataset.x !== undefined) return close();
      if (b.dataset.sh) { sheet = +b.dataset.sh; sel = null; showSide(''); return draw(); }
      if (b.dataset.z) { zoom = Math.max(1, Math.min(3, zoom + (+b.dataset.z) * 0.5)); return draw(); }
      if (b.dataset.key !== undefined) return showSide(!infoEl.querySelector('.key') ? KEY_HTML : '');
      if (P.meter && P.meter.handle(m, b)) { draw(); return showSide(); }
      if (b.dataset.panel && P.cabinet) { const mm = m; close(); return P.cabinet.open(mm, b.dataset.panel); }
      return;
    }
    const tp = e.target.closest('[data-tp]');
    if (tp && m && P.meter) {
      P.meter.place(m, tp.getAttribute('data-tp'));
      const red = P.meter.S(m).red, lp = red && !String(red).startsWith('pw:') ? WR.loopAt(m, red) : null; if (lp) sel = lp.d.addr;
      draw(); if (lp) info(lp.d.addr); else if (red && String(red).startsWith('pw:') && sheet === 1) powerInfo(red); else showSide();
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
    <li><b>X1-n</b> = terminal n on terminal strip X1.</li>
    <li><b>Small rings</b> = test points. Tap one to put the waiting meter lead on it. The same points are in the panel.</li>
    <li><b>Red pencil</b> = your own meter readings, written where you took them.</li>
    <li><b>Sheet 1, 480 V</b>: small boxes on the phase lines are fuses (FU). Three plates with a dashed link = contactor main contacts. Wavy lines = overload heaters. The rings on L1-L3 above DS1 stay live even with DS1 off.</li>
    <li><b>Ground symbol</b> (three short lines) = PE, the ground bar. Motor frames and T1's X2 bond to it.</li></ul></div>`;

  P.prints = {
    open, close, isOpen: () => !!m, devices,
    mark(mach, addr, text) { (marks[mach.id] = marks[mach.id] || {})[addr] = text; if (m === mach) draw(); },
    clearMarks() { for (const k in marks) delete marks[k]; }
  };
})(window);
