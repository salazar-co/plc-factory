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
  // The 24 V parts: your own panel's (step 6 Part 4), else the machine maker's
  const rat = m => { const PN = P.PANEL, s = m && m.panel; return { psu: '24 V DC ' + (s && PN && PN.PSU[s.psu] ? PN.fmtA(PN.PSU[s.psu].A) : '5 A'), f2: s && s.f2 && PN ? PN.fmtA(s.f2) : '2 A', f3: s && s.f3 && PN ? PN.fmtA(s.f3) : '4 A' }; };
  const SF = () => P.safety, hasSF = m => !!(SF() && m && SF().has(m));
  // (step 6 Part 4e) your network adds a sheet after the others: sheet 5 inside; (Part 6a) your line links sheet 6.
  // A sheet's number on the print is its place in the set.
  const hasNet = m => !!(P.NET && m && m.net), hasLink = m => !!(P.LINK && m && (m.hsIn || m.hsOut));
  const SHEETS = m => [[1, 'Power'], [2, 'Inputs'], [3, 'Outputs']].concat(hasSF(m) ? [[4, 'Safety']] : [], hasNet(m) ? [[5, 'Network']] : [], hasLink(m) ? [[6, 'Line links']] : []);
  const NS = m => SHEETS(m).length, numOf = (m, k) => SHEETS(m).findIndex(x => x[0] === k) + 1 || k;
  // where a point went on your network: RIO1's socket, VB1's station
  function netPt(m, d) {
    const n = m.net, dv = n && d.net && n.dev[d.net]; if (!dv || !dv.pts) return null;
    const k = +d.addr.split('/')[1], p = dv.pts.find(q => q.k === k); return p ? Object.assign({ dev: d.net }, p) : null;
  }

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
  // I/O point of the 5069 card, as on Logix drawings: Local:1:I.Pt03
  const pt = id => P.logixAddr(id).replace(/\.Data$/, '');
  // The transmitter's range on the drawings (what a correct CPT scales with), and its ISA tag
  const anaRange = (m, ch) => (P.lx && P.lx.rangeOf(P.lx.keyOfM(m), ch)) || [0, 100, '%'];
  const anaDev = (rg, i) => ({ '°C': 'TT', g: 'WT', kg: 'WT', m: 'LT', '%': 'LT', 'L/s': 'FT', bar: 'PT', NTU: 'AT', 'mg/L': 'AT' }[rg[2]] || 'XT') + (i + 1);
  const ANA_NAME = { TT: 'temperature transmitter', WT: 'load cell and weight transmitter', LT: 'level transmitter', FT: 'flow transmitter', PT: 'pressure transmitter', AT: 'analyzer transmitter' };
  const wireNo = (x, y, n) => T(x, y - 5, String(n), { s: 10.5, a: 'middle' });
  const term = (x, y, n) => C(x, y, 5, { f: '#fff' }) + T(x, y + 18, 'X1-' + n, { s: 9.5, a: 'middle' });

  // ---------- Sheet 1: power ----------
  function powerSheet(m, D) {
    let s = sheetFrame(m, 1, NS(m), 'POWER DISTRIBUTION');
    const px = [120, 150, 180], PWR = P.power, B = PWR ? PWR.net(m).B : null, tp = (x, y, id, o) => (B ? TP(m, x, y, id, o) : '');
    const ground = (x, y) => L(x, y, x, y + 8) + L(x - 9, y + 8, x + 9, y + 8) + L(x - 6, y + 12, x + 6, y + 12) + L(x - 3, y + 16, x + 3, y + 16);
    s += T(110, 62, '480 VAC  3 PH  60 HZ', { s: 12, w: 1 }) + T(110, 78, m.mccFeed ? `FROM MSB-1 F${m.mccFeed.sp} (${m.mccFeed.a} A), ${m.mccFeed.len} M OF ${m.mccFeed.awg} AWG` : 'FROM MCC BUCKET 4B', { s: 10.5 });
    ['L1', 'L2', 'L3'].forEach((n, i) => { s += T(px[i], 100, n, { s: 11, a: 'middle', w: 1 }) + L(px[i], 106, px[i], 140) + tp(px[i], 122, 'pw:L' + (i + 1), { mx: i === 0 ? -8 : 6, ma: i === 0 ? 'end' : 'start' }); });
    if (B) s += T(200, 120, 'LINE SIDE: LIVE EVEN', { s: 10, c: RED, w: 1 }) + T(200, 133, m.loto && m.loto.fd ? `WITH DS1 OFF (DEAD WITH MSB-1 F${m.loto.fd.n} OFF)` : 'WITH DS1 OFF', { s: 10, c: RED, w: 1 });
    // DS1 disconnect (ganged, dashed link) and Q1 breaker
    px.forEach((x, i) => { s += L(x, 140, x - 10, 164) + dot(x, 140) + L(x, 168, x, 200) + tp(x, 186, 'pw:D' + (i + 1), { mx: -8, ma: 'end', my: 4 }); });
    s += L(98, 154, 190, 154, { d: '4 3', w: 1.2 }) + T(200, 152, 'DS1', { w: 1 }) + T(200, 168, 'MAIN DISCONNECT', { s: 10.5 }) + T(200, 182, 'LOCKOUT POINT', { s: 10.5, c: RED, w: 1 });
    px.forEach((x, i) => { s += `<path d="M${x} 200 q 10 12 0 24" fill="none" stroke="${INK}" stroke-width="1.6"/>` + L(x, 224, x, 250) + tp(x, 240, 'pw:B' + (i + 1), { mx: -8, ma: 'end', my: 4 }); });
    s += T(200, 216, 'Q1', { w: 1 }) + T(200, 230, `MAIN BREAKER ${B && B.length ? PWR.mainA(m) : 20} A`, { s: 10.5 });
    // Horizontal power bus
    const by = [270, 290, 310], loads = D.loads, n = loads.length, colW = 190, x0 = 300, tx = x0 + n * colW + 20;
    // With a safety circuit, the safety contactors KS1 then KS2 sit in every phase between Q1 and the branch fuses.
    // The control transformer is fed ahead of them, so the 24 V stays up when the safety circuit drops.
    const SFT = !!(B && PWR.net(m).safety), busEnd = SFT ? tx - 34 : x0 + colW * (n + 0.5) + 90;
    const pole = (x, y) => L(x, y - 6, x, y + 6) + L(x + 8, y - 6, x + 8, y + 6);
    px.forEach((x, i) => {
      s += L(x, 250, x, by[i]) + dot(x, by[i]);
      if (!SFT) { s += L(x, by[i], busEnd, by[i]); return; }
      s += L(x, by[i], 190, by[i]) + pole(190, by[i]) + L(198, by[i], 226, by[i]) + pole(226, by[i]) + L(234, by[i], busEnd, by[i]);
      s += tp(212, by[i], 'pw:S' + (i + 1), { r: 3.4, mx: 0, my: -6, ma: 'middle' }) + tp(262, by[i], 'pw:H' + (i + 1), { r: 3.4, mx: 0, my: -6, ma: 'middle' });
    });
    if (SFT) s += L(194, 260, 194, 318, { d: '3 3', w: 1 }) + L(230, 260, 230, 318, { d: '3 3', w: 1 }) + T(194, 330, 'KS1', { a: 'middle', w: 1, s: 11 }) + T(230, 330, 'KS2', { a: 'middle', w: 1, s: 11 })
      + T(212, 346, 'SAFETY CONTACTORS', { a: 'middle', s: 9 }) + T(212, 358, 'COILS: SHEET 4', { a: 'middle', s: 9 });
    ['L1', 'L2', 'L3'].forEach((t, i) => { s += T(busEnd + 6, by[i] + 4, t, { s: 10 }); });
    loads.forEach((ld, j) => {
      const cx = x0 + j * colW, xs = [cx, cx + 20, cx + 40], ref = 103 + j, b = B && B[j], n = j + 1;
      xs.forEach((x, i) => { s += dot(x, by[i]) + L(x, by[i], x, 360); });
      s += T(cx - 16, 336, String(ref), { a: 'end', w: 1, s: 12 });
      if (b) {
        xs.forEach((x, i) => { s += Rc(x - 4, 318, 8, 20, { f: '#fff', w: 1.3 }) + L(x, 318, x, 338, { w: 1 }) + tp(x, 348, `pw:F${n}.${i + 1}`, { r: 3.8, mx: 0, my: -8, ma: 'middle' }); });
        s += T(cx + 50, 326, b.cb || `${b.fuses[0]}-${b.fuses[2].slice(2)}`, { s: 10, w: 1 }) + T(cx + 50, 339, b.prot === 'mpcb' && b.range ? `${b.range[0]}-${b.range[1]} A` : `${b.fuseA} A`, { s: 9.5 });
      }
      if (ld.drive) {
        s += Rc(cx - 14, 360, 68, 70, { f: '#fff' }) + T(cx + 20, 392, ld.k, { a: 'middle', w: 1 }) + T(cx + 20, 406, 'VFD', { a: 'middle', s: 10.5 }) + T(cx + 20, 420, (fr => fr.length ? 'FWD/REV: ' + fr.join(', ') : 'RUN: ' + ((D.O.find(o => o.addr === ld.out) || {}).line || ''))(D.O.filter(o => o.kind === 'cr' && /trav/i.test(o.tag)).map(o => o.line)), { a: 'middle', s: 9 });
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
          if (b && b.ol) { s += T(cx + 58, 455, b.dial ? `set ${b.dial} A` : `set ${b.fla} A (FLA)`, { s: 9.5 }); xs.forEach((x, i) => { s += tp(x, 450, `pw:O${n}.${i + 1}`, { r: 3.8, mx: 0, my: -7, ma: 'middle' }); }); }
        } else xs.forEach(x => { s += L(x, 410, x, 470); });
      }
      const isDrv = b ? b.kind === 'drive' : !!ld.drive;
      if (!ld.drive) s += T(cx - 6, 466, 'T1', { s: 9, a: 'end' });
      if (b && !ld.drive) xs.forEach((x, i) => { s += tp(x, 468, `pw:M${n}.${i + 1}`, { r: 3.8, mx: i === 2 ? 8 : 0, my: i === 2 ? 4 : -7, ma: i === 2 ? 'start' : 'middle' }); });
      if (ld.heater) { s += Rc(cx - 10, 474, 60, 52, { f: '#fff' }); xs.forEach(x => { s += `<path d="M${x} 476 l5 6 l-10 6 l10 6 l-10 6 l10 6 l-10 6 l5 6" fill="none" stroke="${INK}" stroke-width="1.3"/>`; }); }
      else if (isDrv && !ld.drive) { s += Rc(cx - 14, 474, 68, 50, { f: '#fff' }) + T(cx + 20, 496, ld.load, { a: 'middle', w: 1 }) + T(cx + 20, 512, 'DRIVE INPUT', { a: 'middle', s: 9.5 }); }
      else { s += C(cx + 20, 500, 30, { f: '#fff' }) + T(cx + 20, 497, 'MTR', { a: 'middle', s: 11, w: 1 }) + T(cx + 20, 512, ld.load, { a: 'middle', s: 11 }); }
      if (b && b.kind !== 'drive') s += L(cx + 50, 500, cx + 66, 500) + ground(cx + 66, 500) + tp(cx + 66, 500, `pw:M${n}.G`, { r: 3.8, mx: 8, my: -6 });
      s += T(cx + 20, 550, ld.load + '  ' + ld.what, { a: 'middle', s: 11, w: 1 }) + T(cx + 20, 566, b && b.mine && !ld.drive && !/FLA/.test(ld.rating) ? `${ld.rating}  FLA ${b.fla} A` : ld.rating, { a: 'middle', s: 10 });
    });
    // Control power: transformer and 24 V supply
    if (SFT) s += dot(px[0], 256) + dot(px[1], 262) + L(px[0], 256, tx, 256) + L(px[1], 262, tx + 24, 262) + L(tx, 256, tx, 360) + L(tx + 24, 262, tx + 24, 360) + T(tx + 32, 254, 'FED AHEAD OF KS1/KS2', { s: 9 });
    else s += dot(tx, by[0]) + dot(tx + 24, by[1]) + L(tx, by[0], tx, 360) + L(tx + 24, by[1], tx + 24, 360);
    s += Rc(tx - 6, 340, 12, 20, { f: '#fff' }) + Rc(tx + 18, 340, 12, 20, { f: '#fff' }) + T(tx + 36, 354, 'FU1, FU2  3 A', { s: 9.5 });
    s += `<path d="M${tx - 4} 372 q 8 6 16 0 q 8 6 16 0 q 8 6 16 0" fill="none" stroke="${INK}" stroke-width="1.5"/><path d="M${tx - 4} 386 q 8 -6 16 0 q 8 -6 16 0 q 8 -6 16 0" fill="none" stroke="${INK}" stroke-width="1.5"/>` + L(tx, 360, tx, 370) + L(tx + 24, 360, tx + 24, 370);
    s += T(tx + 54, 382, 'T1  480/120 VAC 250 VA', { s: 10 }) + L(tx, 388, tx, 420) + L(tx + 24, 388, tx + 24, 420);
    if (B) {
      s += tp(tx, 364, 'pw:C1', { r: 3.6, mx: -8, ma: 'end', my: 4 }) + tp(tx + 24, 364, 'pw:C2', { r: 3.6, mx: 8, my: 4 });
      s += T(tx - 8, 403, 'X1', { s: 9.5, a: 'end' }) + tp(tx, 406, 'pw:X1', { r: 3.6, mx: -8, ma: 'end', my: 14 }) + tp(tx + 24, 406, 'pw:X2', { r: 3.6, mx: 8, my: 14 }) + T(tx + 30, 401, 'X2', { s: 9.5 });
      s += L(tx + 24, 412, tx + 84, 412) + dot(tx + 24, 412) + ground(tx + 84, 412) + tp(tx + 84, 412, 'pw:PE', { r: 3.6, mx: 8, my: -4 }) + T(tx + 96, 432, 'PE', { s: 10, w: 1 });
    }
    s += Rc(tx - 16, 420, 74, 56, { f: '#fff' }) + T(tx + 21, 442, 'PS1', { a: 'middle', w: 1 }) + T(tx + 21, 458, rat(m).psu, { a: 'middle', s: 10 });
    s += L(tx, 476, tx, 600) + L(tx + 36, 476, tx + 36, 620) + `<g data-p="psu" class="hot">` + Rc(tx - 16, 420, 74, 56, { f: 'transparent', c: 'transparent' }) + '</g>';
    s += T(tx - 6, 492, '+', { s: 12, w: 1, a: 'end' }) + T(tx + 42, 492, '−', { s: 12, w: 1 }) + TP(m, tx, 498, 'PS+', { mx: -8, ma: 'end' }) + TP(m, tx + 36, 498, '0V');
    s += L(tx, 600, tx - 20, 600) + L(tx + 36, 620, tx - 20, 620) + T(tx - 24, 604, '+24V  TO 200 (SH 2), 300 (SH 3)', { s: 10.5, w: 1, a: 'end' }) + T(tx - 24, 624, '0V  (DC COM)  TO SH 2, SH 3', { s: 10.5, w: 1, a: 'end' });
    s += T(60, 690, 'All lines dead when DS1 is OFF. Lock and tag DS1, then test for zero energy (try START) before touching anything.', { s: 11, c: RED });
    return s;
  }

  // ---------- Sheet 1 for UCP-1 (step 6 Part 4f): 120 V from LP-1, its breaker CB1 and PS1, and the interposing relays'
  // contacts, which close each pump starter's own 120 V Auto circuit (in the starter, not in this panel) ----------
  function utilPowerSheet(m, D) {
    const U = P.UTIL, lp = (U && U.LP) || { ckt: 7, a: 15, awg: '12', cb: 6 }, pl = m.util || { pumps: [] };
    let s = sheetFrame(m, 1, NS(m), 'POWER DISTRIBUTION');
    const ground = (x, y) => L(x, y, x, y + 8) + L(x - 9, y + 8, x + 9, y + 8) + L(x - 6, y + 12, x + 6, y + 12) + L(x - 3, y + 16, x + 3, y + 16);
    s += T(110, 62, '120 VAC  1 PH  60 HZ', { s: 12, w: 1 }) + T(110, 78, `FROM LP-1 CIRCUIT ${lp.ckt} (${lp.a} A), ${lp.awg} AWG IN CONDUIT`, { s: 10.5 });
    s += T(120, 100, 'L1', { s: 11, a: 'middle', w: 1 }) + T(150, 100, 'N', { s: 11, a: 'middle', w: 1 }) + T(180, 100, 'PE', { s: 11, a: 'middle', w: 1 });
    // CB1, UCP-1's own breaker on L1
    s += L(120, 106, 120, 150) + `<path d="M120 150 q 10 12 0 24" fill="none" stroke="${INK}" stroke-width="1.6"/>` + L(120, 174, 120, 270);
    s += T(200, 160, 'CB1', { w: 1 }) + T(200, 174, `${lp.cb} A, 1 POLE`, { s: 10.5 }) + T(200, 190, `LOCKOUT POINT: LP-1 CIRCUIT ${lp.ckt}`, { s: 10.5, c: RED, w: 1 });
    s += L(150, 106, 150, 290) + L(180, 106, 180, 130) + ground(180, 130);
    // the 120 V across to PS1
    const tx = 640;
    s += dot(120, 270) + L(120, 270, tx, 270) + dot(150, 290) + L(150, 290, tx + 24, 290) + L(tx, 270, tx, 420) + L(tx + 24, 290, tx + 24, 420);
    s += T(tx + 34, 300, 'L1, N TO PS1', { s: 10 });
    s += Rc(tx - 16, 420, 74, 56, { f: '#fff' }) + T(tx + 21, 442, 'PS1', { a: 'middle', w: 1 }) + T(tx + 21, 458, rat(m).psu, { a: 'middle', s: 10 });
    s += L(tx, 476, tx, 600) + L(tx + 36, 476, tx + 36, 620) + `<g data-p="psu" class="hot">` + Rc(tx - 16, 420, 74, 56, { f: 'transparent', c: 'transparent' }) + '</g>';
    s += T(tx - 6, 492, '+', { s: 12, w: 1, a: 'end' }) + T(tx + 42, 492, '−', { s: 12, w: 1 }) + TP(m, tx, 498, 'PS+', { mx: -8, ma: 'end' }) + TP(m, tx + 36, 498, '0V');
    s += L(tx, 600, tx - 20, 600) + L(tx + 36, 620, tx - 20, 620) + T(tx - 24, 604, '+24V  TO 200 (SH 2), 300 (SH 3)', { s: 10.5, w: 1, a: 'end' }) + T(tx - 24, 624, '0V  (DC COM)  TO SH 2, SH 3', { s: 10.5, w: 1, a: 'end' });
    // the interposing relays: mounted in UCP-1, a 24 V DC coil on the output card (sheet 3) and a contact wired out
    // to the starter's Auto circuit (or the drive's run input), so its terminals carry the starter's own voltage
    const crs = D.O.filter(d => d.kind === 'cr');
    if (crs.length) {
      const bx = 230, by = 340, bh = 50 + crs.length * 64;
      s += Rc(bx - 20, by - 30, 330, bh, { d: '6 4', w: 1.2 }) + T(bx - 10, by - 12, 'IN UCP-1, CONTACTS WIRED OUT TO EACH PUMP', { s: 10, w: 1 });
      crs.forEach((d, i) => {
        const y = by + 30 + i * 64, p = pl.pumps.find(q => q.start === d.addr), vfd = !!(p && p.vfd), who = p ? p.id : d.tag;
        s += L(bx, y, bx + 20, y) + contact(bx + 20, y, false) + L(bx + 60, y, bx + 80, y);
        s += T(bx + 40, y - 16, `${d.dev} 11-14`, { s: 10.5, w: 1, a: 'middle' }) + T(bx + 90, y + 4, vfd ? `${who} DRIVE: RUN INPUT, TERMINAL 02` : `${who} STARTER: AUTO CIRCUIT`, { s: 10 });
        s += T(bx + 90, y + 18, vfd ? 'THE DRIVE\'S OWN 24 V DC' : 'FOREIGN VOLTAGE: 120 VAC FROM ITS T1', { s: 9.5 }) + T(bx, y + 32, `COIL: ${d.addr}, LINE ${d.line} (SH 3)`, { s: 9.5 });
      });
    }
    s += T(60, 690, `Lock and tag LP-1 circuit ${lp.ckt}, then test for zero energy. The relay contacts carry each starter's own 120 V: lock out the starter too.`, { s: 11, c: RED });
    return s;
  }

  // ---------- Sheet 2: inputs ----------
  function inputSheet(m, D, hl, marks) {
    let s = sheetFrame(m, 2, NS(m), 'PLC INPUTS  LOCAL SLOT 1');
    const rows = D.I, y0 = 160, ach = Object.keys(m.io).filter(a => /^I:1\.\d+$/.test(a)), rowH = Math.min(56, (ach.length ? 450 - 70 * ach.length : 450) / Math.max(1, rows.length)), mx = 760;
    s += T(70, 54, '+24V DC', { w: 1 }) + T(70, 70, 'FROM PS1 (SH 1)', { s: 10 }) + lineNo(y0 - 46, 200);
    s += L(90, 76, 90, 96) + Rc(84, 96, 12, 22, { f: '#fff' }) + T(104, 112, 'F2  ' + rat(m).f2, { s: 10 }) + TP(m, 90, 88, 'F2:L', { mx: -8, ma: 'end' }) + TP(m, 90, 126, '200', { mx: -8, ma: 'end' });
    s += L(90, 118, 90, y0 + rowH * (rows.length - 1)) + wireNo(108, y0 - 22, 200);
    s += Rc(mx, y0 - 30, 110, rowH * rows.length + 50, { f: '#eef1f4', w: 2 }) + T(mx + 55, y0 - 38, '5069-IB16  SLOT 1', { a: 'middle', w: 1, s: 11 }) + T(mx + 55, y0 - 54, '16 PT SINKING', { a: 'middle', s: 10 }) + T(mx + 118, y0 - 38, 'ALIAS FOR', { s: 9.5 }) + T(mx + 228, y0 - 38, 'TAG', { s: 9.5 });
    rows.forEach((d, i) => {
      const y = y0 + i * rowH, on = hl === d.addr;
      s += `<g data-p="${d.addr}" class="hot${on ? ' hl' : ''}">`;
      if (on) s += `<rect x="60" y="${y - rowH / 2 + 2}" width="${mx + 330 - 60}" height="${rowH - 4}" fill="#ffd54a55" stroke="none"/>`;
      void i;
      s += `<rect x="60" y="${y - rowH / 2 + 2}" width="${mx + 330 - 60}" height="${rowH - 4}" fill="transparent"/>`;
      const np = d.net ? netPt(m, d) : null;
      if (np) {
        s += lineNo(y, d.line) + T(220, y + 4, `PHOTO-EYE ON ${np.dev} SOCKET ${np.sock} (M12 CORDSET)  ·  ETHERNET/IP, SH ${numOf(m, 5)}  ·  NOT ON THIS CARD`, { s: 10.5 }) + L(700, y, mx, y, { d: '4 4', w: 1 });
        s += T(mx + 8, y + 4, 'IN' + d.addr.split('/')[1], { s: 11, c: '#7a8590' }) + T(mx + 118, y + 4, np.alias, { s: 11, w: 1 }) + T(mx + 228, y + 4, d.tag, { s: 11 }) + '</g>';
        return;
      }
      if (d.kind === 'hmi') {
        s += lineNo(y, d.line) + T(220, y + 4, 'SET FROM THE HMI OVER THE NETWORK  ·  NO FIELD WIRING', { s: 10.5 }) + L(545, y, mx, y, { d: '4 4', w: 1 });
        s += T(mx + 8, y + 4, 'IN' + d.addr.split('/')[1], { s: 11 }) + T(mx + 118, y + 4, pt(d.addr), { s: 11, w: 1 }) + T(mx + 228, y + 4, d.tag, { s: 11 }) + '</g>';
        return;
      }
      s += lineNo(y, d.line) + dot(90, y) + L(90, y, 220, y) + inSym(d, 220, y) + L(280, y, 540, y) + term(540, y, d.term) + L(545, y, mx, y);
      s += T(212, y - 7, d.dev, { a: 'end', w: 1, s: 12 });
      s += wireNo(130, y, 200) + wireNo(420, y, d.wire) + wireNo(650, y, d.wire);
      s += T(mx + 8, y + 4, 'IN' + d.addr.split('/')[1], { s: 11 }) + T(mx + 118, y + 4, pt(d.addr), { s: 11, w: 1 }) + T(mx + 228, y + 4, d.tag, { s: 11 });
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
    // Analog inputs: each transmitter loop into the 5069-IF8 in slot 3, with the range the program must scale with
    ach.forEach((a, i) => {
      const ch = +a.split('.')[1], key = i ? 'ana:' + ch : 'ana', ay = Math.min(H - 150 + i * 60, ey + 70 + i * 66), rg = anaRange(m, ch), tag = m.io[a].tag, dev = anaDev(rg, i);
      s += `<g data-p="${key}" class="hot${hl === key ? ' hl' : ''}"><rect x="60" y="${ay - 26}" width="${mx + 270}" height="52" fill="${hl === key ? '#ffd54a55' : 'transparent'}"/>`;
      s += lineNo(ay, 200 + rows.length + 2 + i) + C(250, ay, 18, { f: '#fff' }) + T(250, ay + 4, dev.slice(0, 2), { a: 'middle', w: 1, s: 11 }) + T(250, ay - 24, dev, { a: 'middle', w: 1, s: 12 });
      s += T(296, ay + 22, `RANGE ${rg[0]} TO ${rg[1]} ${rg[2]}  =  4 TO 20 mA`, { s: 10, w: 1 });
      s += L(268, ay - 6, 540, ay - 6) + L(268, ay + 6, 540, ay + 6) + T(420, ay - 10, '+  4-20 mA', { s: 10, a: 'middle' }) + Rc(mx, ay - 22, 110, 44, { f: '#eef1f4', w: 2 }) + L(540, ay - 6, mx, ay - 6) + L(540, ay + 6, mx, ay + 6);
      s += T(mx + 8, ay + 4, `IN${ch} +/-`, { s: 11 }) + T(mx + 118, ay + 4, pt('IR:' + ch), { s: 11, w: 1 }) + T(mx + 228, ay + 4, tag + '_RAW', { s: 11 });
      if (!i) s += T(mx + 55, ay - 28, '5069-IF8  SLOT 3', { a: 'middle', w: 1, s: 11 });
      s += '</g>';
    });
    return s;
  }

  // ---------- Sheet 3: outputs ----------
  function outputSheet(m, D, hl, marks) {
    // (Part 5b) UCP-1's analog outputs (TV-1xx's positioner on the 5069-OF4 in slot 4) go under the OB16's rows
    const aos = Object.keys(m.io).filter(a => /^O:1\.\d+$/.test(a));
    let s = sheetFrame(m, 3, NS(m), aos.length ? 'PLC OUTPUTS  LOCAL SLOTS 2 AND 4' : 'PLC OUTPUTS  LOCAL SLOT 2');
    const rows = D.O, rowH = Math.min(52, (aos.length ? 520 - 80 * aos.length : 520) / Math.max(1, rows.length)), y0 = 130, mx = 110, rr = 960;
    s += T(mx, 60, '+24V DC FROM PS1 (SH 1)', { s: 11, w: 1 }) + L(mx + 55, 66, mx + 55, 78) + Rc(mx + 49, 78, 12, 22, { f: '#fff' }) + T(mx + 68, 92, 'F3  ' + rat(m).f3, { s: 10 }) + L(mx + 55, 100, mx + 55, y0 - 40);
    s += TP(m, mx + 55, 72, 'F3:L', { mx: -8, ma: 'end' }) + TP(m, mx + 55, 106, '300', { mx: -8, ma: 'end' }) + TP(m, mx + 75, y0 - 40, 'VDC', { my: -6 });
    s += lineNo(y0 - 50, 300) + T(mx + 40, y0 - 46, '300', { s: 10.5, a: 'end' });
    s += Rc(mx, y0 - 40, 110, rowH * rows.length + 30, { f: '#eef1f4', w: 2 }) + T(mx + 55, y0 - 22, '5069-OB16  SLOT 2', { a: 'middle', w: 1, s: 11 }) + T(mx - 6, y0 - 22, 'Local:2:O.', { a: 'end', s: 9.5 }) + T(mx + 55, y0 - 8, 'VDC', { a: 'middle', s: 10 });
    s += T(rr - 10, 70, '0V', { w: 1, a: 'end' }) + T(rr - 10, 86, '(DC COM)', { s: 10, a: 'end' }) + L(rr, 76, rr, y0 + rowH * (rows.length - 1)) + TP(m, rr, 92, '0V', { mx: 8 });
    rows.forEach((d, i) => {
      const y = y0 + i * rowH, on = hl === d.addr;
      s += `<g data-p="${d.addr}" class="hot${on ? ' hl' : ''}">`;
      s += `<rect x="40" y="${y - rowH / 2 + 2}" width="${rr - 30}" height="${rowH - 4}" fill="${on ? '#ffd54a55' : 'transparent'}"/>`;
      const np = d.net ? netPt(m, d) : null;
      if (np) {
        s += lineNo(y, d.line) + T(mx - 6, y + 4, pt(d.addr).replace(/^Local:2:O\./, ''), { s: 12, w: 1, a: 'end', c: '#7a8590' }) + T(mx + 8, y + 4, 'OUT' + d.addr.split('/')[1] + '  SPARE', { s: 11, c: '#7a8590' });
        s += L(mx + 110, y, 470, y, { d: '4 4', w: 1 }) + T(490, y + 4, `${d.tag} MOVED TO ${np.dev} STATION ${np.st}  ·  ${np.alias}  ·  ON ETHERNET/IP, SH ${numOf(m, 5)}`, { s: 10.5 }) + '</g>';
        return;
      }
      s += lineNo(y, d.line) + T(mx - 6, y + 4, pt(d.addr).replace(/^Local:2:O\./, ''), { s: 12, w: 1, a: 'end' }) + T(mx + 8, y + 4, 'OUT' + d.addr.split('/')[1], { s: 11 });
      s += L(mx + 110, y, 470, y) + term(470, y, d.term) + L(475, y, 700, y) + outSym(d, 700, y) + L(760, y, rr, y) + dot(rr, y);
      s += wireNo(300, y, d.wire) + wireNo(600, y, d.wire) + T(730, y - 18, d.dev, { a: 'middle', w: 1, s: 12 }) + T(790, y - 6, d.tag, { s: 10.5 });
      const ref = d.load ? (d.load.drive ? 'drive input' : `contacts ${103 + D.loads.indexOf(d.load)}`) : '';
      if (ref) s += T(790, y + 15, ref, { s: 9.5 });
      s += TP(m, mx + 110, y, d.addr, { my: -9 }) + TP(m, mx + 128, y, d.addr + ':w', { my: 18 }) + TP(m, 470, y, 'X' + d.term, { r: 5, my: -12 }) + TP(m, 486, y, 'X' + d.term + ':f', { my: 18 });
      s += TP(m, 700, y, d.line + ':a', { mx: -4, my: 20, ma: 'end' }) + TP(m, 760, y, d.line + ':b', { my: 20 });
      s += '</g>';
    });
    aos.forEach((a, i) => {
      const ch = +a.split('.')[1], key = 'aout:' + ch, x = m.io[a], ay = y0 + rowH * (rows.length - 0.5) + 60 + i * 76, c2 = String(ch).padStart(2, '0');
      s += `<g data-p="${key}" class="hot${hl === key ? ' hl' : ''}"><rect x="40" y="${ay - 34}" width="${rr - 30}" height="64" fill="${hl === key ? '#ffd54a55' : 'transparent'}"/>`;
      if (!i) s += T(mx + 55, ay - 28, '5069-OF4  SLOT 4', { a: 'middle', w: 1, s: 11 });
      s += lineNo(ay, 300 + rows.length + 2 + i) + T(mx - 6, ay + 4, 'Ch' + c2, { s: 12, w: 1, a: 'end' }) + Rc(mx, ay - 22, 110, 44, { f: '#eef1f4', w: 2 }) + T(mx + 8, ay - 2, `AO${ch} (+)`, { s: 10.5 }) + T(mx + 8, ay + 14, `AR${ch} (−)`, { s: 10.5 });
      s += L(mx + 110, ay - 6, 712, ay - 6) + L(mx + 110, ay + 6, 712, ay + 6) + T(420, ay - 10, '+  4-20 mA', { s: 10, a: 'middle' });
      s += C(730, ay, 18, { f: '#fff' }) + T(730, ay + 4, 'I/P', { a: 'middle', w: 1, s: 10 }) + T(730, ay - 24, x.dev || x.tag, { a: 'middle', w: 1, s: 12 });
      s += T(760, ay - 2, `${x.tag}  ·  POSITIONER, AIR TO OPEN`, { s: 10.5 }) + T(760, ay + 13, '4 mA = SHUT  ·  20 mA = OPEN  ·  NO SIGNAL: SPRING SHUTS', { s: 9.5 });
      s += '</g>';
    });
    return s;
  }

  // ---------- Sheet 6: your line links (step 6 Part 6a) ----------
  // One link: the machine before's panel on the left (its own +24 V out on core 1, back on core 2 to its DS_READY input),
  // the cable on the tray, the next machine's panel on the right (its READY relay: two changeover contacts, the cores on
  // the pair you picked, the coil on its READY output). lk: { id, c, cable, len, inD, outD, uName, dName }
  const LK_POS = { 12: 0, 11: 1, 14: 2, 22: 3, 21: 4, 24: 5 };
  function linkDraw(lk, y0, o) {
    o = o || {};
    const LK = P.LINK, cb = LK && lk.cable ? LK.CABLES[lk.cable] : null, up = t => String(t || '').toUpperCase();
    const pr = lk.c ? lk.c.split('-') : null, xs = k => 772 + LK_POS[k] * 34 + (LK_POS[k] > 2 ? 20 : 0);
    let s = T(60, y0 + 16, `${lk.id}  ·  ${up(lk.dName)} TELLS ${up(lk.uName)} IT IS READY`, { s: 13, w: 1 });
    // the machine before: F2, wire 200 out on core 1; core 2 back to X1-n and the input card
    const yA = y0 + 92, yB = y0 + 150, yb = y0 + 178;
    s += Rc(56, y0 + 30, 350, 226, { d: '6 4', w: 1.2 }) + T(66, y0 + 48, `${up(lk.uName)} PANEL  ·  RECEIVES`, { s: 10.5, w: 1 });
    s += T(80, y0 + 70, '+24V DC FROM PS1 (SH 1)', { s: 10 }) + L(100, y0 + 74, 100, y0 + 80) + Rc(94, y0 + 80, 12, 20, { f: '#fff' }) + T(112, y0 + 94, 'F2', { s: 10 });
    s += L(100, y0 + 100, 100, yA + 8) + L(100, yA + 8, 120, yA) + L(120, yA, 406, yA) + dot(100, yA + 8) + wireNo(160, yA, 200) + T(170, yA + 16, 'WIRE 200, +24 V (THIS PANEL\'S OWN)', { s: 9.5 });
    s += Rc(72, yB - 22, 118, 50, { f: '#eef1f4', w: 1.6 }) + T(131, yB - 6, '5069-IB16 SLOT 1', { s: 9.5, a: 'middle', w: 1 }) + T(131, yB + 9, `Pt07  ${lk.inD.tag || 'DS_READY'}`, { s: 10, a: 'middle', w: 1 }) + T(131, yB + 22, 'Local:1:I.Pt07.Data', { s: 9, a: 'middle' });
    s += L(190, yB, 406, yB) + term(250, yB, lk.inD.term) + wireNo(320, yB, lk.inD.line);
    // the cable on the tray: core 1 black, core 2 white (and the spare pair)
    s += L(406, yA, 700, yA, { w: 2.6 }) + L(406, yB, 700, yB, { w: 2.6 });
    s += T(553, yA - 10, `CORE 1  BLACK`, { s: 10, a: 'middle', w: 1 }) + T(553, yB - 10, `CORE 2  WHITE`, { s: 10, a: 'middle', w: 1 });
    s += T(553, yB + 26, `${lk.id}  ·  ${cb ? up(cb.name) : 'CABLE NOT PICKED'}`, { s: 10, a: 'middle', w: 1 }) + T(553, yB + 40, `${lk.len || '?'} M ON THE CABLE TRAY`, { s: 9.5, a: 'middle' });
    if (cb && cb.cores > 2) s += T(553, yB + 54, 'CORES 3 RED, 4 GREEN: SPARE, LANDED AND TAGGED AT BOTH ENDS', { s: 9, a: 'middle' });
    // the next machine: its READY relay with both poles, the cores on the pair you picked
    s += Rc(700, y0 + 30, 344, 226, { d: '6 4', w: 1.2 }) + T(710, y0 + 48, `${up(lk.dName)} PANEL  ·  SENDS`, { s: 10.5, w: 1 });
    s += Rc(756, y0 + 84, 230, yb - y0 - 84, { f: '#fff', w: 1.4 }) + T(760, y0 + 78, `${lk.outD.dev}  PLUG-IN RELAY, 2 CHANGEOVER CONTACTS, 24 V DC COIL`, { s: 9 });
    for (const p of [1, 2]) {
      const a = xs(p * 10 + 2), mm = xs(p * 10 + 1), b = xs(p * 10 + 4), top = y0 + 104;
      s += L(a, yb, a, top) + L(a, top, a + 10, top) + L(b, yb, b, top) + L(b, top, b - 10, top) + L(mm, yb, mm, top + 30) + L(mm, top + 30, a + 9, top + 2, { w: 2 }) + dot(mm, top + 30);
      for (const k of [p * 10 + 2, p * 10 + 1, p * 10 + 4]) s += C(xs(k), yb, 5, { f: '#fff' }) + T(xs(k), yb + 18, String(k), { s: 10, a: 'middle', w: 1 });
    }
    // the coil, from its READY output
    const cx = 1008;
    s += C(cx, y0 + 124, 13) + T(cx, y0 + 128, 'CR', { s: 9, a: 'middle', w: 1 }) + L(cx, y0 + 96, cx, y0 + 111) + L(cx, y0 + 137, cx, y0 + 150);
    s += T(cx + 4, y0 + 94, 'A1', { s: 9 }) + T(cx + 4, y0 + 162, 'A2', { s: 9 }) + T(710, y0 + 63, `COIL A1: Pt04 ${lk.outD.tag || 'READY'}, LINE ${lk.outD.line} (SH 3)  ·  A2: 0 V`, { s: 9 });
    // the cores into the relay: in at the panel edge, down under the terminal row, up into their terminals
    // (each core has its own run down: the black one outside, the white one inside and deeper, so they never touch)
    const land = (y, k, depth, vx) => { if (!k) return L(700, y, 728, y) + T(732, y + 4, '?', { s: 13, c: RED, w: 1 }); const x = xs(+k), yy = yb + depth; return L(700, y, vx, y) + L(vx, y, vx, yy) + L(vx, yy, x, yy) + L(x, yy, x, yb + 5) + dot(x, yb + 5); };
    s += land(yA, pr && pr[0], 34, 740) + land(yB, pr && pr[1], 50, 722);
    s += T(550, y0 + 274, `DRY CONTACT: ${up(lk.uName)}'S OWN 24 V GOES OUT ON CORE 1, THROUGH THE CONTACT AND BACK ON CORE 2. THE TWO PANELS' SUPPLIES ARE NOT JOINED.`, { s: 9, a: 'middle' });
    return s;
  }
  // (Part 6b) One link over EtherNet/IP: the consumer's controller on the left (the producer in its I/O tree, the
  // consumed tag and its members), the line network through NC-1, the producer's controller on the right (the produced
  // tag, Ready written by its program). lk: { name, type, tree, uName, dName, uIp, dIp, rpi }
  function linkNetDraw(lk, y0) {
    const up = t => String(t || '').toUpperCase(), hs = lk.type !== 'dint', nm = lk.name || '?', ty = lk.type === 'dint' ? 'DINT' : lk.type ? 'HANDSHAKE' : 'TYPE NOT PICKED';
    let s = T(60, y0 + 16, `${nm}  ·  ${up(lk.dName)} TELLS ${up(lk.uName)} IT IS READY  ·  OVER ETHERNET/IP`, { s: 13, w: 1 });
    const ctl = (x, y, ip) => Rc(x, y, 210, 48, { f: '#eef1f4', w: 1.6 }) + T(x + 105, y + 19, '5069-L320ER', { s: 10.5, a: 'middle', w: 1 }) + T(x + 105, y + 35, `A1  ${ip || '?'}`, { s: 10, a: 'middle' });
    // the machine before: it consumes the tag, with the next machine's controller in its I/O tree
    s += Rc(56, y0 + 30, 400, 226, { d: '6 4', w: 1.2 }) + T(66, y0 + 48, `${up(lk.uName)} PANEL  ·  CONSUMES`, { s: 10.5, w: 1 }) + ctl(76, y0 + 60, lk.uIp);
    s += T(76, y0 + 128, 'I/O TREE, ETHERNET:', { s: 9.5, w: 1 }) + T(76, y0 + 142, `5069-L320ER ${up(lk.dName)} AT ${lk.tree || '?'}  ·  RPI ${lk.rpi || 20} MS`, { s: 9.5 });
    const mem = hs ? ['.ConnectionStatus.RunMode', '.ConnectionStatus.ConnectionFaulted', '.Ready'] : lk.type ? ['.0  (BIT 0 = READY, NO CONNECTION STATUS)'] : [];
    s += Rc(76, y0 + 152, 360, 24 + mem.length * 15, { f: '#fff', w: 1.4 }) + T(84, y0 + 168, `CONSUMED  ${nm} : ${ty}  (CONTROLLER SCOPE)`, { s: 10, w: 1 });
    mem.forEach((t, i) => { s += T(96, y0 + 184 + i * 15, nm + t + (hs ? '  BOOL' : ''), { s: 9.5 }); });
    s += T(76, y0 + 248, 'DS_READY (LOCAL:1:I.PT07) HAS NO WIRE ON IT', { s: 9 });
    // the line network through NC-1: both A1 cables
    const ny = y0 + 84;
    s += L(286, ny, 812, ny, { w: 3 }) + Rc(489, ny - 22, 120, 44, { f: '#fff', w: 1.6 }) + T(549, ny - 4, 'NC-1', { s: 10.5, a: 'middle', w: 1 }) + T(549, ny + 12, 'LINE SWITCH', { s: 9, a: 'middle' });
    s += T(388, ny - 8, 'A1 CABLE', { s: 9, a: 'middle' }) + T(711, ny - 8, 'A1 CABLE', { s: 9, a: 'middle' }) + T(549, ny + 40, `LINE NETWORK  ${P.NET ? P.NET.LINE_NET + '0' : ''} / 255.255.255.0`, { s: 9.5, a: 'middle' });
    // the next machine: it produces the tag, and its program writes Ready
    s += Rc(644, y0 + 30, 400, 226, { d: '6 4', w: 1.2 }) + T(654, y0 + 48, `${up(lk.dName)} PANEL  ·  PRODUCES`, { s: 10.5, w: 1 }) + ctl(812, y0 + 60, lk.dIp);
    s += Rc(664, y0 + 152, 360, 54, { f: '#fff', w: 1.4 }) + T(672, y0 + 168, `PRODUCED  ${nm} : ${ty}  (CONTROLLER SCOPE)`, { s: 10, w: 1 });
    s += T(684, y0 + 184, `${nm}${hs ? '.Ready' : '.0'}  ←  OTE, ON A RUNG WITH READY`, { s: 9.5 }) + T(684, y0 + 199, `CONSUMED BY THE ${up(lk.uName)}`, { s: 9.5 });
    s += T(550, y0 + 274, hs ? 'NO CABLE OF ITS OWN. ONCE THE CONNECTION IS LOST THE DATA KEEPS ITS LAST VALUE: CONNECTIONFAULTED SAYS SO, RUNMODE 0 IN PROG.'
      : 'NO CABLE OF ITS OWN. A DINT HAS NO CONNECTION STATUS: IN PROG OR WITH THE CONNECTION LOST IT STILL READS ITS LAST VALUE.', { s: 9, a: 'middle' });
    return s;
  }
  const linkAny = (lk, y0) => (lk.via === 'net' ? linkNetDraw(lk, y0) : linkDraw(lk, y0));
  // the sheet: the link this machine gets (from the next machine) on top, the one it sends (to the machine before) under it
  function linkSheet(m) {
    let s = sheetFrame(m, numOf(m, 6), NS(m), 'LINE LINKS: HANDSHAKES');
    if (m.hsIn) s += linkAny(m.hsIn, 40); else s += T(60, 70, 'NO HANDSHAKE IN: THIS MACHINE FEEDS NOTHING AFTER IT', { s: 11 });
    if (m.hsOut) s += linkAny(m.hsOut, 340); else s += T(60, 370, 'NO HANDSHAKE OUT: NOTHING FEEDS THIS MACHINE', { s: 11 });
    return s;
  }

  // ---------- Sheet 5: your Ethernet network (step 6 Part 4e) ----------
  // The line network on top (NC-1's switch to A1), the controller, the machine network under it (A2 to the machine
  // switch and each device on it), then the I/O tree's connection settings and the cable schedule.
  function netSheet(m) {
    const N = P.NET, n = m.net, no = numOf(m, 5), sys = n.line && n.line.net, lin = n.mode === 'linear';
    let s = sheetFrame(m, no, NS(m), 'ETHERNET/IP NETWORK');
    const box2 = (x, y, w, h, lines, o = {}) => Rc(x, y, w, h, { f: o.f || '#fff', w: 1.8 }) + lines.map((t, i) => T(x + w / 2, y + 18 + i * 15, t, { a: 'middle', s: i ? 10 : 11.5, w: !i })).join('');
    const howOf = (id, d) => (id === 'hmi' ? N.SHORT[d.how] || d.how : N.SHORT[d.how] || d.how);
    // the line network
    const ly = 92;
    s += L(60, ly, 1040, ly, { w: 4 }) + T(60, ly - 12, `LINE NETWORK  ${N.LINE_NET}0 / 255.255.255.0`, { s: 12, w: 1 });
    s += box2(70, ly + 14, 220, 50, ['NC-1 LINE SWITCH', sys && N.SWITCHES[sys.sw] ? N.SWITCHES[sys.sw].name : '']) + L(180, ly, 180, ly + 14);
    s += box2(320, ly + 14, 220, 50, ['CENTRAL HMI', `${N.KINDS.chmi.model}, ${sys && sys.hmi ? sys.hmi.ip || '' : ''}`]) + L(430, ly, 430, ly + 14);
    // the controller, its A1 dropping from the line network
    const cx = 600, cy = 150;
    s += L(cx + 60, ly, cx + 60, cy) + T(cx + 66, cy - 8, `A1  ${n.a1}`, { s: 11, w: 1 });
    s += box2(cx, cy, 300, 92, [`${N.KINDS.ctl.model}`, `${m.name.toUpperCase()}`, ...(lin ? ['ETHERNET/IP MODE: LINEAR (A1 AND A2 ONE NETWORK)', `ONE ADDRESS: ${n.a1} / 255.255.255.0`] : ['ETHERNET/IP MODE: DUAL-IP (A1 AND A2 SEPARATE)', `A2 ${n.a2} / 255.255.255.0`, 'NO ROUTING BETWEEN THE PORTS'])], { f: '#eef1f4' });
    s += T(cx + 300, cy + 108, `A1 cable: ${n.len || '?'} m shielded Cat 6 in the tray from NC-1`, { s: 9.5, a: 'end' });
    // the machine network
    const my = 330, devs = n.devs || [];
    s += L(cx + 240, cy + 92, cx + 240, my) + T(cx + 246, my - 10, lin ? 'A2 (SAME NETWORK)' : `A2  ${n.a2}`, { s: 11, w: 1 });
    s += L(60, my, 1040, my, { w: 4 }) + T(60, my - 12, lin ? 'MACHINE DEVICES  (ON THE LINE NETWORK: LINEAR)' : `MACHINE NETWORK  ${N.MAKER_NET}0 / 255.255.255.0`, { s: 12, w: 1 });
    if (!n.direct) s += box2(70, my + 14, 210, 50, ['MACHINE SWITCH', N.SWITCHES[n.sw] ? N.SWITCHES[n.sw].name : '']) + L(175, my, 175, my + 14);
    const dw = Math.min(180, (1040 - 300) / Math.max(1, devs.length) - 12);
    devs.forEach((id, i) => {
      const x = 300 + i * (dw + 12), d = id === 'hmi' ? n.hmi : n.dev[id], k = N.kindOf(id), model = id === 'hmi' ? N.KINDS.hmi.model : d && d.drive ? `PowerFlex 525 25B-${d.drive.vfd || ''}` : N.KINDS[k] ? N.KINDS[k].model.split(',')[0] : '';
      s += L(x + dw / 2, my, x + dw / 2, my + 14) + box2(x, my + 14, dw, 78, [id === 'hmi' ? 'HMI' : d && d.drive ? `${id} (${d.drive.load})` : id, model.length > 30 ? model.slice(0, 30) : model, (d && (d.ip || d.tree)) || '', d ? 'ADDRESS: ' + howOf(id, d).toUpperCase() : '']);
      if (!n.direct) s += T(x + dw / 2, my + 106, `SWITCH PORT ${i + 2}`, { s: 9, a: 'middle' });
    });
    // the I/O tree's connections
    const ty = 470;
    s += T(60, ty, 'I/O TREE: CONNECTIONS', { s: 12, w: 1 }) + L(60, ty + 6, 660, ty + 6, { w: 1 });
    const cols = [60, 150, 270, 330, 520];
    ['MODULE', 'ADDRESS', 'TIMEOUT', 'MAJOR FAULT ON LOSS IN RUN', 'ON LOSS'].forEach((h, i) => { s += T(cols[i], ty + 22, h, { s: 9.5, w: 1 }); });
    const mods = Object.keys(n.dev);
    mods.forEach((id, i) => {
      const d = n.dev[id], y = ty + 40 + i * 17;
      s += T(cols[0], y, id, { s: 10.5, w: 1 }) + T(cols[1], y, d.tree || '', { s: 10.5 }) + T(cols[2], y, Math.round(N.TIMEOUT * 1000) + ' ms', { s: 10.5 }) + T(cols[3], y, d.mf ? 'YES' : 'NO', { s: 10.5, w: !!d.mf });
      s += T(cols[4], y, id === 'VB1' ? (d.fs === 'hold' ? 'VALVES HOLD' : 'VALVES CLEAR (OFF)') : id === 'RIO1' ? 'INPUTS FREEZE' : 'STATUS STALE', { s: 10.5 });
    });
    // (Part 6b) a handshake consumed over EtherNet/IP: the next machine's controller in the I/O tree
    const hc = m.hsIn && m.hsIn.via === 'net' ? m.hsIn : null, rows = mods.length + (hc ? 1 : 0);
    if (hc) {
      const y = ty + 40 + mods.length * 17;
      s += T(cols[0], y, `${hc.dName.toUpperCase()} CTRL`, { s: 10.5, w: 1 }) + T(cols[1], y, hc.tree || '', { s: 10.5 }) + T(cols[2], y, Math.round(N.TIMEOUT * 1000) + ' ms', { s: 10.5 }) + T(cols[3], y, 'NO', { s: 10.5 })
        + T(cols[4], y, `${hc.name} HOLDS, CONNECTIONFAULTED 1`, { s: 10.5 });
    }
    if (!rows) s += T(cols[0], ty + 40, 'NO I/O MODULES ON THIS MACHINE\'S NETWORK', { s: 10.5 });
    let py = ty + 48 + Math.max(1, rows) * 17;
    // (Part 6b) its produced and consumed tags
    const ho = m.hsOut && m.hsOut.via === 'net' ? m.hsOut : null;
    if (hc) { s += T(60, py, `CONSUMED: ${hc.name} : HANDSHAKE FROM THE ${hc.dName.toUpperCase()} AT ${hc.tree}, RPI ${(P.LINK && P.LINK.RPI) || 20} MS (LINE SHEET: LINE LINKS)`, { s: 9.5 }); py += 15; }
    if (ho) { s += T(60, py, `PRODUCED: ${ho.name} : HANDSHAKE, CONSUMED BY THE ${ho.uName.toUpperCase()} (${ho.name}.Ready ON A RUNG WITH READY)`, { s: 9.5 }); py += 15; }
    // where the points went
    for (const id of ['VB1', 'RIO1']) {
      const d = n.dev[id]; if (!d || !d.pts) continue;
      s += T(60, py, `${id}: ${d.pts.map(p => `${p.tag} = ${p.alias}${id === 'VB1' ? ' (station ' + p.st + ')' : ' (socket ' + p.sock + ')'}`).join(';  ')}`, { s: 9.5 }); py += 15;
    }
    s += T(60, py + 6, 'A module with MAJOR FAULT ON LOSS stops the controller (Type 03 Code 16) when its connection times out in Run;', { s: 9.5 });
    s += T(60, py + 20, 'going to Run without it gives Type 03 Code 23. The program is unchanged: the tags above are aliases.', { s: 9.5 });
    return s;
  }

  // ---------- Sheet 4: the safety circuit ----------
  // Drawn as a ladder between +24 V (wire 200, after F2) and 0V. The safety relay / safety I/O is shown in parts (dashed
  // boxes with the same tag): its test outputs on the left of a channel, its inputs on the right, as on a real print.
  const mush = (x, y) => L(x + 20, y - 9, x + 20, y - 18) + `<path d="M${x + 11} ${y - 18} a9 9 0 0 1 18 0 z" fill="${RED}" stroke="${INK}" stroke-width="1.2"/>`;
  const posOpen = (x, y) => C(x + 20, y + 15, 5.5, { w: 1.2 }) + `<path d="M${x + 20} ${y + 19} v-7 m-3 3 l3 -3 l3 3" fill="none" stroke="${INK}" stroke-width="1.2"/>`;
  const pbNO = (x, y, col) => L(x, y, x + 18, y) + L(x + 42, y, x + 60, y) + C(x + 20, y, 2.5) + C(x + 40, y, 2.5) + L(x + 16, y - 8, x + 44, y - 8) + L(x + 30, y - 8, x + 30, y - 18) + `<rect x="${x + 22}" y="${y - 24}" width="16" height="6" fill="${col}" stroke="${INK}" stroke-width="1.1"/>`;
  const coil = (x, y, t) => C(x, y, 14, { f: '#fff' }) + T(x, y + 4, t, { a: 'middle', s: 10, w: 1 });
  const lever = (x, y) => L(x + 20, y + 9, x + 20, y + 15) + C(x + 20, y + 19, 4, { w: 1.2 }); // a roller lever (802T limit switch)
  // the parts of your own safety circuit (step 6 Part 4d), for the note under the drawing
  const GS_CAT = { '440K': 'GS1 440K-T11 tongue switch', '440N': 'GS1 440N-Z SensaGuard', '802T': 'GS1 802T limit switch' };
  function safetySheet(m, sel) {
    const S = SF(), Lo = S.layout(m), G = S.GOOD[Lo.glx ? 'glx' : 'gsr'];
    // Your own circuit (in service, or in the "Make it safe" planner) is drawn the way you designed it. Every other print
    // shows the maker's design: a setup job compares the as-found settings against it.
    const own = !Lo.glx && !!(m.sfMine || m.sfDraft), c = own ? S.cfgOf(m) : S.DEF.gsr, single = c.es === 'single';
    let s = sheetFrame(m, numOf(m, 4), NS(m), 'SAFETY CIRCUIT');
    const XL = 80, XR = 1010, y0 = 112, rh = 48, LX = 218, RT = 780, NX = 480;
    const rows = [];
    const row = (key, fn) => rows.push([key, fn]);
    const tpA = (x, y, id, o) => TP(m, x, y, id, Object.assign({ r: 4, mx: 0, my: -10, ma: 'middle' }, o || {}));
    // detached parts of the controller: [label, x] boxes drawn after the rows
    const ctl = Lo.ctl, inCard = Lo.glx ? 'GLX1 5069-IB8S' : `${ctl} ${Lo.short}`;
    const leftT = [], rightT = [];
    // terminals of the controller: left ones (test outputs) label to their left, right ones (inputs) to their right, inside the dashed box
    const tL = (y, t) => tpA(LX, y, 'sf:' + t, { mx: 6, my: -8, ma: 'start' }) + T(LX - 9, y + 4, t, { s: 9.5, a: 'end' });
    const tR = (y, t) => tpA(RT, y, 'sf:' + t, { mx: -6, my: -8, ma: 'end' }) + T(RT + 9, y + 4, t, { s: 9.5 });
    const ab = (x, y, id, t, left) => tpA(x, y, id, left ? { mx: -4, my: -8, ma: 'end' } : { mx: 4, my: -8, ma: 'start' }) + T(x, y + 16, t, { s: 8.5, a: 'middle' });
    const chan = (key, line, from, to, dev, a, b, sym, note) => row(key, (y) => {
      leftT.push([y, from]); rightT.push([y, to]);
      return lineNo(y, line) + L(LX, y, 380, y) + tL(y, from) + ab(380, y, `sf:${dev}.${a}`, a, true) + contact(380, y, true) + sym(380, y) + ab(420, y, `sf:${dev}.${b}`, b) + L(420, y, RT, y) + tR(y, to)
        + T(326, y - 6, dev, { s: 11, w: 1, a: 'end' }) + (note ? T(NX, y - 6, note, { s: 9.5 }) : '');
    });
    let ln = 401;
    const next = (k = 1) => { const v = ln; ln += k; return v; };
    const n = next();
    if (Lo.glx) row('sf:GLX1', y => lineNo(y, n) + dot(XL, y) + L(XL, y, RT, y) + tR(y, 'SA') + T(NX, y - 6, 'SAFETY I/O SUPPLY (FEEDS T0, T1, OUT0, OUT1)', { s: 9.5 }) + (rightT.push([y, 'SA']), ''));
    else row('sf:SR1', y => lineNo(y, n) + dot(XL, y) + L(XL, y, 830, y) + tpA(830, y, 'sf:A1', { mx: -6, my: -8, ma: 'end' }) + T(830, y + 16, 'A1', { s: 8.5, a: 'middle' }) + Rc(842, y - 14, 70, 28, { f: '#fff' }) + T(877, y + 4, ctl, { a: 'middle', w: 1, s: 11 })
      + L(912, y, XR, y) + tpA(924, y, 'sf:A2', { mx: 6, my: -8, ma: 'start' }) + T(924, y + 16, 'A2', { s: 8.5, a: 'middle' }) + dot(XR, y) + T(NX, y - 6, `${Lo.di ? '440R-D22R2 GSR DI' : '440R-S12R2 GSR SI'}  ·  24 V DC SUPPLY`, { s: 9.5 }));
    const t0 = Lo.glx ? 'T0' : 'S11', t1 = Lo.glx ? 'T1' : 'S21';
    chan('sf:ES1', next(), t0, Lo.glx ? 'In0' : 'S12', 'ES1', '11', '12', mush, single ? 'E-STOP  ·  ONE NC CONTACT BLOCK, POSITIVE OPENING' : 'E-STOP CHANNEL 1  ·  NC, POSITIVE OPENING');
    if (single) {
      // one contact block: S12 jumpered to S22 at the relay, so both inputs follow the one contact
      const lj = next();
      row('sf:ES1', y => { rightT.push([y, 'S22']); const jx = RT - 40; return lineNo(y, lj) + dot(jx, y - rh) + L(jx, y - rh, jx, y) + L(jx, y, RT, y) + tR(y, 'S22') + T(NX, y - 6, 'JUMPER S12 TO S22 AT SR1: NO SECOND CHANNEL', { s: 9.5 }); });
    } else chan('sf:ES1', next(), Lo.glx ? t1 : c.es2 === 'S11' ? 'S11' : t1, Lo.glx ? 'In1' : 'S22', 'ES1', '21', '22', mush, !Lo.glx && c.es2 === 'S11' ? 'E-STOP CHANNEL 2  ·  FROM S11, THE SAME PULSES AS CHANNEL 1' : 'E-STOP CHANNEL 2');
    if (Lo.guard && Lo.gst === '440N') {
      // a SensaGuard: powered from wire 200, two self-testing OSSD outputs (drawn like the light curtain)
      const i1 = c.in2a, i2 = c.in2b, l1 = next(2);
      row('sf:GS1', y => { rightT.push([y, i1]); rightT.push([y + rh, i2]);
        return lineNo(y, l1) + lineNo(y + rh, l1 + 1) + dot(XL, y) + L(XL, y, 380, y) + ab(356, y, 'sf:GS1.24', 'BN +24 V', true)
          + Rc(380, y - 14, 120, rh + 26, { f: '#fff' }) + T(440, y + 8, 'GS1', { a: 'middle', w: 1, s: 12 }) + T(440, y + 22, 'SENSAGUARD', { a: 'middle', s: 9 }) + T(440, y + 34, '2 × OSSD', { a: 'middle', s: 9 })
          + L(500, y, RT, y) + ab(524, y, 'sf:GS1.OS1', 'BK OSSD1') + L(500, y + rh, RT, y + rh) + ab(524, y + rh, 'sf:GS1.OS2', 'WH OSSD2')
          + tR(y, i1) + tR(y + rh, i2) + T(NX + 80, y - 6, 'GUARD OSSD1  ·  ON WITH THE DOOR SHUT', { s: 9.5 }) + T(NX + 80, y + rh - 6, 'GUARD OSSD2', { s: 9.5 })
          + L(330, y + rh, 380, y + rh) + ab(330, y + rh, 'sf:GS1.0V', 'BU 0V', true); });
      rows.push(null);
    } else if (Lo.guard) {
      const lim = Lo.gst === '802T';
      chan('sf:GS1', next(), t0, c.in2a, 'GS1', '11', '12', lim ? lever : posOpen, lim ? 'GUARD CHANNEL 1  ·  802T LIMIT SWITCH: NOT CODED, NOT A SAFETY SWITCH' : 'GUARD CHANNEL 1  ·  CLOSED WITH THE DOOR SHUT');
      chan('sf:GS1', next(), t1, c.in2b, 'GS1', '21', '22', lim ? lever : posOpen, 'GUARD SWITCH CHANNEL 2');
    }
    if (Lo.curtain) {
      const i1 = Lo.glx ? 'In2' : 'S32', i2 = Lo.glx ? 'In3' : 'S42', l1 = next(2);
      row('sf:LC1', y => { rightT.push([y, i1]); rightT.push([y + rh, i2]);
        return lineNo(y, l1) + lineNo(y + rh, l1 + 1) + dot(XL, y) + L(XL, y, 380, y) + ab(356, y, 'sf:LC1.24', 'BN +24 V', true)
          + Rc(380, y - 14, 120, rh + 26, { f: '#fff' }) + T(440, y + 8, 'LC1', { a: 'middle', w: 1, s: 12 }) + T(440, y + 22, 'RECEIVER', { a: 'middle', s: 9 }) + T(440, y + 34, '2 × PNP OSSD', { a: 'middle', s: 9 })
          + L(500, y, RT, y) + ab(524, y, 'sf:LC1.OS1', 'BK OSSD1') + L(500, y + rh, RT, y + rh) + ab(524, y + rh, 'sf:LC1.OS2', 'WH OSSD2')
          + tR(y, i1) + tR(y + rh, i2) + T(NX + 80, y - 6, 'LIGHT CURTAIN OSSD1', { s: 9.5 }) + T(NX + 80, y + rh - 6, 'LIGHT CURTAIN OSSD2', { s: 9.5 })
          + L(330, y + rh, 380, y + rh) + ab(330, y + rh, 'sf:LC1.0V', 'BU 0V', true); });
      rows.push(null);
    }
    const mir = {};
    if (Lo.glx) {
      const lr = next();
      row('sf:RS1', y => { rightT.push([y, 'In4']); return lineNo(y, lr) + dot(XL, y) + L(XL, y, 360, y) + ab(360, y, 'sf:RS1.13', '13', true) + pbNO(360, y, '#2a6edb') + ab(420, y, 'sf:RS1.14', '14') + T(326, y - 6, 'RS1', { s: 11, w: 1, a: 'end' }) + L(420, y, RT, y) + tR(y, 'In4') + T(NX, y - 6, 'BLUE SAFETY RESET (NO)', { s: 9.5 }); });
      [1, 2].forEach(k => { const lk = mir[k] = next(); row('sf:KS' + k, y => { rightT.push([y, 'In' + (4 + k)]); return lineNo(y, lk) + dot(XL, y) + L(XL, y, 380, y) + ab(380, y, `sf:KS${k}.21`, '21', true) + contact(380, y, true) + ab(420, y, `sf:KS${k}.22`, '22') + T(326, y - 6, `KS${k}`, { s: 11, w: 1, a: 'end' }) + L(420, y, RT, y) + tR(y, 'In' + (4 + k)) + T(NX, y - 6, `KS${k} MIRROR (NC): FEEDBACK ${k} TO CROUT`, { s: 9.5 }); }); });
    } else if (c.mirror === 'no') {
      // your circuit without the mirror contacts: the reset button alone
      const lr = next(); mir[1] = mir[2] = null;
      row('sf:RS1', y => { rightT.push([y, c.rst]); return lineNo(y, lr) + dot(XL, y) + L(XL, y, 360, y) + ab(360, y, 'sf:RS1.13', '13', true) + pbNO(360, y, '#2a6edb') + ab(420, y, 'sf:RS1.14', '14') + T(350, y - 6, 'RS1', { s: 11, w: 1, a: 'end' })
        + L(420, y, RT, y) + tR(y, c.rst) + T(NX, y - 6, 'RESET ONLY: KS1, KS2 MIRROR CONTACTS NOT WIRED', { s: 9.5 }); });
    } else {
      const lr = mir[1] = mir[2] = next();
      row('sf:RS1', y => { rightT.push([y, c.rst]); return lineNo(y, lr) + dot(XL, y) + L(XL, y, 140, y) + ab(140, y, 'sf:KS1.21', '21', true) + contact(140, y, true) + ab(180, y, 'sf:KS1.22', '22') + T(160, y - 18, 'KS1', { s: 11, w: 1, a: 'middle' })
        + L(180, y, 240, y) + ab(240, y, 'sf:KS2.21', '21', true) + contact(240, y, true) + ab(280, y, 'sf:KS2.22', '22') + T(260, y - 18, 'KS2', { s: 11, w: 1, a: 'middle' })
        + L(280, y, 360, y) + ab(360, y, 'sf:RS1.13', '13', true) + pbNO(360, y, '#2a6edb') + ab(420, y, 'sf:RS1.14', '14') + T(350, y - 6, 'RS1', { s: 11, w: 1, a: 'end' })
        + L(420, y, RT, y) + tR(y, c.rst) + T(NX, y - 6, c.kst === '100C' ? 'KS1, KS2 AUX NC CONTACTS (100-F) IN SERIES WITH RESET' : 'KS1, KS2 MIRRORS IN SERIES WITH RESET', { s: 9.5 }); });
    }
    // outputs to the safety contactors (and the dump valve)
    const outRow = (k, line) => row('sf:KS' + k, y => {
      const a = Lo.glx ? 'Out' + (k - 1) : (k === 1 ? '13' : '23'), b = Lo.glx ? null : (k === 1 ? '14' : '24');
      let o = lineNo(y, line);
      if (Lo.glx) { leftT.push([y, a]); o += L(LX, y, 880, y) + tL(y, a) + T(NX, y - 6, `SAFETY OUTPUT ${a.toUpperCase()} (CROUT)`, { s: 9.5 }); }
      else if (c.ks === 'Y32') { leftT.push([y, 'Y32']); o += L(LX, y, 880, y) + C(LX, y, 4, { f: '#fff', w: 1.4 }) + T(LX - 9, y + 4, 'Y32', { s: 9.5, a: 'end' }) + T(NX, y - 6, 'FROM Y32: AUXILIARY OUTPUT, 50 mA, NOT A SAFETY OUTPUT', { s: 9.5 }); }
      else o += dot(XL, y) + L(XL, y, 340, y) + ab(340, y, 'sf:' + a, a, true) + contact(340, y, false) + ab(380, y, 'sf:' + b, b) + T(326, y - 6, ctl, { s: 11, w: 1, a: 'end' }) + L(380, y, 880, y) + T(NX, y - 6, `SAFETY OUTPUT ${k}`, { s: 9.5 });
      const fb = mir[k] ? (!Lo.glx && c.kst === '100C' ? `AUX NC ${mir[k]}` : `MIRROR ${mir[k]}`) : 'MIRROR NOT WIRED';
      return o + ab(866, y, `sf:KS${k}.A1`, 'A1', true) + coil(894, y, 'KS' + k) + L(908, y, XR, y) + dot(XR, y) + T(894, y - 20, `POLES SH 1 · ${fb}`, { s: 8.5, a: 'middle' });
    });
    outRow(1, next()); outRow(2, next());
    const ly = Lo.air ? next() : 0;
    if (Lo.air) row('sf:YS1', y => { const a = Lo.glx ? 'Out1' : '24'; return lineNo(y, ly) + L(Lo.glx ? 240 : 400, y - rh, Lo.glx ? 240 : 400, y) + dot(Lo.glx ? 240 : 400, y - rh) + L(Lo.glx ? 240 : 400, y, 860, y) + tpA(860, y, 'sf:YS1.1', { mx: -8, ma: 'end', my: -8 })
      + L(860, y, 874, y) + Rc(874, y - 11, 32, 22) + `<path d="M${878} ${y} l4 -6 l4 12 l4 -12 l4 12 l4 -12 l4 6" fill="none" stroke="${INK}" stroke-width="1.3"/>` + L(906, y, XR, y) + dot(XR, y) + T(890, y - 18, 'YS1', { s: 11, w: 1, a: 'middle' }) + T(500, y - 6, `SAFETY DUMP VALVE  ·  OFF WITH ${a}: DUMPS THE AIR`, { s: 9.5 }); });
    // lay the rows out
    let y = y0, out = '';
    rows.forEach(r => { if (!r) { y += rh; return; } const [key, fn] = r, on = sel === key; out += `<g data-p="${key}" class="hot${on ? ' hl' : ''}"><rect x="50" y="${y - rh / 2 + 2}" width="${XR - 40}" height="${rh - 4}" fill="${on ? '#ffd54a55' : 'transparent'}"/>` + fn(y) + '</g>'; y += rh; });
    // rails
    s += T(XL - 6, y0 - 46, '+24V DC  WIRE 200', { s: 11, w: 1 }) + T(XL - 6, y0 - 32, 'AFTER F2 (SH 2)', { s: 9.5 }) + L(XL, y0 - 26, XL, y - rh) + TP(m, XL, y0 - 20, '200', { mx: 8 });
    s += T(XR + 4, y0 - 46, '0V', { s: 11, w: 1, a: 'end' }) + L(XR, y0 - 26, XR, y - rh) + TP(m, XR, y0 - 20, '0V', { mx: -8, ma: 'end' });
    s += out;
    // the detached parts of the controller
    // one dashed box per run of neighbouring rows
    const part = (x, list, lab) => {
      const ys = list.map(v => v[0]).sort((a, b) => a - b), groups = [];
      ys.forEach(v => { const g = groups[groups.length - 1]; if (g && v - g[g.length - 1] <= rh * 1.5) g.push(v); else groups.push([v]); });
      return groups.map(g => { const t = g[0] - 20, b = g[g.length - 1] + 20; return Rc(x, t, 50, b - t, { d: '5 3', w: 1.3 }) + T(x + 25, t - 5, lab, { s: 9, a: 'middle', w: 1 }); }).join('');
    };
    s += part(LX - 38, leftT, Lo.glx ? 'GLX1' : ctl) + part(RT - 12, rightT, Lo.glx ? 'GLX1' : ctl);
    // notes
    let ny = Math.max(y + 10, 600);
    const note = t => { s += T(60, ny, t, { s: 10.5 }); ny += 16; };
    if (Lo.glx) {
      note(`GLX1: Compact GuardLogix 5380 safety task. DCS_ESTOP on In0/In1 (T0/T1), equivalent, ${G.disc} ms discrepancy, manual restart.`);
      if (Lo.curtain) note(`DCS_LC on In2/In3 (OSSDs, no test outputs), equivalent, auto cold start. CROUT drives Out0/Out1, negative feedback In5/In6, ${G.fbTime} ms.`);
      else note(`CROUT drives Out0/Out1 with negative feedback on In5/In6 (${G.fbTime} ms). RESET on In4 (trailing edge).`);
      note('SAFETY_OK and SAFETY_FLT reach the standard PLC over the network, not wires (Pt15 and Pt14 on sheet 2).');
    } else {
      const lg = Lo.di ? (c.logic === 'OR' ? 'IN1 OR IN2' : 'IN1 AND IN2') : 'IN1 only', rs = c.reset === 'AM' ? 'automatic / manual reset (AM) on S34' : 'monitored manual reset (MM) on S34: press and release within 3 s';
      note(`${ctl} settings: ${lg}, ${rs}.${c.mirror === 'no' ? '' : c.kst === '100C' ? ' KS1/KS2 auxiliary NC contacts in series with RESET.' : ' KS1/KS2 mirror contacts in series with RESET.'}`);
      note(c.aux === 'S12' ? `PLC input Local:1:I.Pt15 SAFETY_OK (sheet 2) is wired from ${ctl} S12, the E-stop's channel 1 input.` : `${ctl} Y32 (auxiliary, not a safety output) to PLC input Local:1:I.Pt15 SAFETY_OK (sheet 2). The PLC only reads it.`);
      if (own) note(`Your safety circuit: SR1 ${Lo.di ? '440R-D22R2' : '440R-S12R2'}, ES1 800FM-MT44 with ${single ? 'one NC block' : 'two NC blocks'}${Lo.guard ? ', ' + GS_CAT[Lo.gst] : ''}, KS1/KS2 ${c.kst === '100C' ? '100-C09 with 100-F auxiliary blocks' : '100S-C09 safety contactors'}.`);
    }
    note('Test the E-stop (and the guard or curtain) after any work on this sheet. Never bridge a safety contact.');
    return s;
  }
  // What a part of the safety sheet is
  function sfInfo(key) {
    const S = SF(), Lo = S.layout(m), st = S.status(m), btn = '<button data-panel="sf:">Find it in the panel (Safety tab)</button>', ownC = !Lo.glx && m.sfMine ? S.cfgOf(m) : null;
    const T2 = {
      'sf:SR1': [`${Lo.ctl}: ${Lo.model}`, `Watches the E-stop${Lo.di ? (Lo.guard ? ' and the guard switch' : ' and the light curtain') : ''} on two channels each. Each channel starts at a pulse test output (S11, S21) so a short between channels is caught. When every input is made and you press and release RESET, it closes 13-14 and 23-24 and pulls in KS1 and KS2. Right now: ${st.text}.`],
      'sf:GLX1': [`GLX1: ${Lo.model}`, `The safety task checks the E-stop with a DCS instruction${Lo.curtain ? ', the light curtain with another DCS' : ''}, and drives KS1 and KS2 through CROUT, which watches their mirror contacts. Right now: ${st.text}.`],
      'sf:ES1': ['ES1 emergency stop', ownC && ownC.es === 'single' ? 'Red mushroom head with one NC contact block (11-12), positive opening, and S12 jumpered to S22 at SR1: both inputs follow the one contact, so a short or a welded contact on it goes unseen. It latches in; twist it to pull it out.' : 'Red mushroom head, two NC contact blocks (11-12 and 21-22), positive opening: pressing the head forces the contacts apart even if they are welded. It latches in; twist it to pull it out. An E-stop is not a lockout.'],
      'sf:GS1': Lo.gst === '440N' ? ['GS1 SensaGuard non-contact interlock (440N)', 'An RFID-coded actuator on the door. With the door shut the sensor reads it and switches its two OSSD outputs (black and white) to 24 V; they test themselves with short off pulses. Brown is +24 V, blue is 0 V. Only its own actuator works: a magnet or a spare part number will not.']
        : Lo.gst === '802T' ? ['GS1 802T limit switch', 'A general purpose limit switch with a roller lever: the closed door holds the lever down. It is not coded and has no positive opening, so a zip tie, tape or a bent lever cheats it. It is not a safety switch.']
        : ['GS1 guard interlock switch', 'A tongue on the door slides into the switch head and closes both NC contacts. Open the door and both open. A spare tongue zip-tied into the head would cheat it: that is a firing offence on a real job.'],
      'sf:LC1': ['LC1 light curtain receiver', 'Its two OSSD outputs (black and white) give 24 V while every beam is clear, and test themselves with short off pulses. Brown is +24 V, blue is 0 V.'],
      'sf:RS1': ['RS1 blue safety reset', Lo.glx ? 'NO pushbutton into In4. The safety task resets on the release of the button.' : 'NO pushbutton. Its 24 V comes through both KS mirror contacts, so a welded contactor stops the reset. The relay acts when you let go, and only for a press of 0.25 to 3 s.'],
      'sf:KS1': ownC && ownC.kst === '100C' ? ['KS1 contactor (100-C09)', 'A standard contactor with a clip-on 100-F auxiliary block. Its main poles sit in each phase between Q1 and the branch fuses (sheet 1). The NC auxiliary follows the coil, not the poles: if the poles weld, it can still close.']
        : ['KS1 safety contactor', 'Its main poles sit in each phase between Q1 and the branch fuses (sheet 1). Its NC mirror contact (21-22) is mechanically linked to the main poles: if they weld, the mirror stays open.'],
      'sf:KS2': ['KS2 safety contactor', 'In series with KS1, so one welded contactor still leaves the other to cut the power.'],
      'sf:YS1': ['YS1 safety dump valve', 'Fed with KS2. When the safety circuit drops, it dumps the machine\'s air so nothing pneumatic can move.']
    }[key];
    if (!T2) return showSide('');
    showSide(`<h4>${esc(T2[0])}</h4><p>${esc(T2[1])}</p><p class="small">Black lead on 0V, then tap the rings along the line: 24 V going into a contact and 0 V coming out means it is open there.</p>${btn}`);
  }
  const sfKeyAt = (id) => { const k = (String(id).match(/^sf:(ES1|GS1|LC1|RS1|KS1|KS2|YS1)\./) || [])[1]; return k ? 'sf:' + k : String(id).startsWith('sf:') ? (SF().layout(m).glx ? 'sf:GLX1' : 'sf:SR1') : null; };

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
    if (sheet === 4 && !hasSF(m)) sheet = 1;
    if (sheet === 5 && !hasNet(m)) sheet = 1;
    if (sheet === 6 && !hasLink(m)) sheet = 1;
    const body = sheet === 1 ? (m.kind === 'utility' ? utilPowerSheet(m, D) : powerSheet(m, D)) : sheet === 2 ? inputSheet(m, D, hl, mk) : sheet === 4 ? safetySheet(m, sel) : sheet === 5 ? netSheet(m) : sheet === 6 ? linkSheet(m) : outputSheet(m, D, hl, mk);
    sheetEl.innerHTML = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" style="width:${zoom * 100}%">${body}</svg>`;
    box.querySelector('.pr-t').textContent = m.short + ' prints';
    box.querySelector('.pr-tabs').innerHTML = SHEETS(m).map(([k, n], i) => `<button data-sh="${k}" aria-pressed="${sheet === k}">${i + 1}. ${n}</button>`).join('');
  }
  const meterOn = () => !!(P.meter && m && (P.meter.S(m).red || P.meter.S(m).next));
  function showSide(html) { if (html !== undefined) { infoHtml = html || ''; infoEl.innerHTML = infoHtml; } refreshMeter(); side.hidden = !infoHtml && !meterOn(); }
  function refreshMeter() { const h = meterOn() ? P.meter.html(m) : ''; if (h !== meterHtml) { meterEl.innerHTML = h; meterHtml = h; } }
  function info(addr) {
    const D = devices(m), d = D.I.concat(D.O).find(x => x.addr === addr);
    if (String(addr).startsWith('sf:')) return sfInfo(addr);
    if (/^ana(:\d+)?$/.test(addr)) {
      const ch = addr === 'ana' ? 0 : +addr.split(':')[1], i = Object.keys(m.io).filter(a => /^I:1\.\d+$/.test(a)).indexOf('I:1.' + ch), rg = anaRange(m, ch), dev = anaDev(rg, Math.max(0, i)), tag = (m.io['I:1.' + ch] || {}).tag || '';
      return showSide(`<h4>${dev} ${ANA_NAME[dev.slice(0, 2)] || 'transmitter'}</h4><p>Loop powered, 4-20 mA into the analog input card, ${pt('IR:' + ch)} (tag ${esc(tag)}_RAW). Range ${rg[0]} to ${rg[1]} ${esc(rg[2])}: 4 mA is ${rg[0]} ${esc(rg[2])}, 20 mA is ${rg[1]} ${esc(rg[2])}. A broken wire reads 0 mA.</p>
        <p class="small">The PLC gets only the mA. The program scales it into ${esc(tag)} with a CPT: (${esc(tag)}_RAW - 4.0) * (${rg[1]}.0 - ${rg[0]}.0) / (20.0 - 4.0) + ${rg[0]}.0</p>${m.kind === 'utility' ? `<button data-panel="ana:${ch}">Measure it in the panel</button>` : !ch && (m.id === 'c4' || m.kind === 'wrapper') ? '<button data-panel="ana">Measure it in the panel</button>' : ''}`);
    }
    if (/^aout:\d$/.test(addr)) {
      const ch = +addr.split(':')[1], x = m.io['O:1.' + ch] || {}, tag = x.tag || '';
      return showSide(`<h4>${esc(x.dev || tag)} valve positioner</h4><p>4-20 mA from the analog output card, ${pt('O:1.' + ch)} (tag ${esc(tag)}). The program writes 0 to 100 % to ${esc(tag)}, and the card drives 4 mA at 0 % (shut) up to 20 mA at 100 % (wide open). The positioner sets the valve to match, with its air.</p>
        <p class="small">The loop goes out of AO${ch} (+), through the positioner from + to −, and back on AR${ch}. With no current (a wire off, the card dead) the positioner's spring shuts the valve.</p><button data-panel="aout:${ch}">Measure it in the panel</button>`);
    }
    if (addr === 'psu') return showSide(`<h4>PS1 24 V DC power supply</h4><p>Feeds every input (through F2) and every output (through F3). If it is low or dead, everything goes strange at once.</p><button data-panel="psu">Measure it in the panel</button>`);
    if (!d) return showSide('');
    const np = d.net ? netPt(m, d) : null;
    if (np) return showSide(`<h4>${esc(d.tag)}  ·  on ${esc(np.dev)}</h4>
      <table class="meter"><tr><td>Tag</td><td><b>${esc(d.tag)}</b></td></tr><tr><td>Alias for</td><td><b>${esc(np.alias)}</b></td></tr><tr><td>${np.dev === 'VB1' ? 'Valve station' : 'M12 socket'}</td><td><b>${np.dev === 'VB1' ? np.st : np.sock}</b></td></tr><tr><td>On this card</td><td><b>${esc(pt(d.addr))}, spare</b></td></tr></table>
      <p>${esc(d.desc)}.</p>
      <p class="small">${np.dev === 'VB1' ? `The program still writes ${esc(d.tag)}: the tag is an alias, so the bit goes over EtherNet/IP to VB1, which opens its own solenoid. There is no wire from the card to measure.` : `The eye plugs into RIO1 on an M12 cordset, and RIO1 sends its inputs to the controller over EtherNet/IP. There is no wire to this card to measure.`} If it stops working, look at ${esc(np.dev)}'s NS light, the I/O tree on the panel's Network tab, and the cable (sheet ${NS(m)}).</p>
      <button data-panel="net:">The panel's Network tab</button>`);
    const isIn = d.addr.startsWith('I');
    showSide(`<h4>${esc(d.dev)}  ·  ${esc(d.tag)}</h4>
      <table class="meter"><tr><td>PLC address</td><td><b>${esc(P.logixAddr(d.addr))}</b></td></tr><tr><td>Line / wire number</td><td><b>${d.line}</b></td></tr>
      <tr><td>Terminal</td><td><b>X1-${d.term}</b></td></tr><tr><td>Contact</td><td><b>${isIn ? (d.nc ? 'Normally closed (NC)' : 'Normally open (NO)') : d.kind === 'lt' ? 'Pilot light' : d.kind === 'sol' ? 'Solenoid' : 'Coil'}</b></td></tr></table>
      <p>${esc(d.desc)}.</p>
      <p class="small">${d.kind === 'hmi' ? 'This bit is set from the HMI screen over the network. There is nothing to measure.' : isIn ? `With the device made, 24 V flows from +24V through F2, ${esc(d.dev)}, wire ${d.wire} and terminal X1-${d.term} into ${esc(pt(d.addr))}. Black lead on 0V, then tap the rings along line ${d.line}: where the 24 V stops, the fault is just before.` : `When ${esc(d.tag)} (${esc(pt(d.addr))}) turns on, the card sends 24 V out on wire ${d.wire} through X1-${d.term} to ${esc(d.dev)}, and back to 0V. Tap the rings along line ${d.line} to follow it.`}</p>
      <button data-panel="${esc(d.addr)}">Find it in the panel</button>`);
  }

  function open(machine, at) {
    m = machine; sel = null; meterHtml = ''; showSide('');
    const pwr = !!(at && at.startsWith('pw')), sfa = !!(at && at.startsWith('sf') && hasSF(m));
    if (sfa) { sheet = 4; sel = at === 'sf:' ? null : sfKeyAt(at); }
    else if (at && at.startsWith('net') && hasNet(m)) sheet = 5;
    else if (at && at.startsWith('link') && hasLink(m)) sheet = 6;
    else if (at && !at.startsWith('net') && !at.startsWith('link')) { sel = pwr ? null : at; sheet = at.startsWith('O') || at.startsWith('aout:') ? 3 : at === 'psu' || pwr ? 1 : 2; } else sheet = 2;
    if (document.pointerLockElement) document.exitPointerLock();
    G.clearKeys(); box.hidden = false; draw(); if (pwr) powerInfo(at); else if (sfa) { if (sel) sfInfo(sel); } else if (sheet === 5 || sheet === 6) showSide(''); else if (at) info(at);
  }
  // A 480 V point: what that branch is, and how to measure down it
  function powerInfo(at) {
    const PW = P.power; if (!PW || !PW.net(m).B.length || !at || at === 'pw:') return showSide('');
    if (/^pw:[SH]\d$/.test(at)) return showSide(`<h4>KS1 and KS2 safety contactors</h4><p>Their main poles sit in each phase between Q1 and the branch fuses. ${esc(SF() ? SF().layout(m).ctl : 'The safety relay')} drops both when the safety circuit opens, so the motors and heaters lose power even if the PLC is wrong. The control transformer is fed ahead of them, so the 24 V stays up.</p><p class="small">Meter on V AC, phase to phase: between KS1 and KS2 (S rings) and after KS2 (H rings). With the safety circuit open both should read 0 V. 480 V after KS2 with the circuit open means both have welded.</p><button data-panel="${esc(at)}">Find it in the panel</button>`);
    const b = /^pw:\d+$/.test(at) ? PW.net(m).B.find(x => x.n === +at.slice(3)) : PW.branchAt(m, at);
    if (!b) return showSide(`<h4>Control power</h4><p>FU1 and FU2 (3 A) feed T1's 480 V primary from L1 and L2. T1 steps it down to 120 V AC on X1 (X2 is bonded to ground), which feeds PS1. If FU1 or FU2 blows, PS1 goes dead and every 24 V signal with it.</p><button data-panel="pw:ctl">Find it in the panel</button>`);
    showSide(`<h4>${esc(b.load)}  ·  ${esc(b.what || '')}</h4>
      <table class="meter"><tr><td>${b.cb ? 'Breaker' : 'Fuses'}</td><td><b>${b.cb ? esc(b.cb) + (b.prot === 'mpcb' && b.range ? ` (${b.range[0]}-${b.range[1]} A)` : ` (${b.fuseA} A)`) : `${esc(b.fuses.join(', '))} (${b.fuseA} A)`}</b></td></tr>${b.k ? `<tr><td>Contactor</td><td><b>${esc(b.k)}, coil on wire ${esc(b.coilLine)}</b></td></tr>` : ''}${b.ol ? `<tr><td>Overload</td><td><b>${esc(b.ol)}, dial ${b.range[0]} to ${b.range[1]} A${b.dial ? `, set at ${b.dial} A` : ''}</b></td></tr>` : ''}${b.drive ? `<tr><td>Drive</td><td><b>PowerFlex 525 25B-${esc(b.drive)}</b></td></tr>` : ''}</table>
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
      const red = P.meter.S(m).red, sfr = red && String(red).startsWith('sf:') && sheet === 4, lp = red && !sfr && !String(red).startsWith('pw:') ? WR.loopAt(m, red) : null;
      if (lp) sel = lp.d.addr; if (sfr) sel = sfKeyAt(red);
      draw(); if (lp) info(lp.d.addr); else if (sfr && sel) sfInfo(sel); else if (red && String(red).startsWith('pw:') && sheet === 1) powerInfo(red); else showSide();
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
    <li><b>Ground symbol</b> (three short lines) = PE, the ground bar. Motor frames and T1's X2 bond to it.</li>
    <li><b>Sheet 4, safety</b>: a red mushroom on an NC contact = E-stop. A small circle with an arrow = positive-opening guard switch. A blue cap on an NO button = safety RESET. A dashed box = part of a device shown in pieces (the safety relay's outputs on one side, its inputs on the other).</li></ul></div>`;

  P.prints = {
    open, close, isOpen: () => !!m, devices,
    // the safety sheet on its own (the "Make it safe" planner draws your circuit with it)
    safetySVG: (mach, sel) => `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">${safetySheet(mach, sel)}</svg>`,
    // one line link on its own (the "Link it" planner draws the link you are setting up with it)
    linkSVG: L => `<svg viewBox="40 0 1020 292" xmlns="http://www.w3.org/2000/svg"><rect x="40" y="0" width="1020" height="292" fill="#fbfaf5"/>${linkAny(L, 8)}</svg>`,
    mark(mach, addr, text) { (marks[mach.id] = marks[mach.id] || {})[addr] = text; if (m === mach) draw(); },
    clearMarks() { for (const k in marks) delete marks[k]; }
  };
})(window);
