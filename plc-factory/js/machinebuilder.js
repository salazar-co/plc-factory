/* PLC Factory - step 6, Part 2: the machine builder. Build each machine of your line from parts: move its head along
 * the 5 m frame, add sensors, a stop gate, a reject pusher or a camera, mount each one where you want it (along the belt
 * and, for a sensor, how high above it) and give it its job, the tag the machine maker's program reads. Test it runs
 * bottles through it on a bench and says what happened and why; you can watch the run again. Install it puts your
 * machine on your line in place of the stand-in. Drafts are saved in save.factory.builds as you work (machinekit.js).
 * The drawing is a side view (elevation) seen from the operator side, in metres: x along the belt, up = height above
 * the belt top. The upper view shows the whole machine, the lower one a close-up round what you picked.
 */
(function (root) {
  'use strict';
  const P = root.PLCF, MK = P.MK, F = P.FACTORY, G = () => P.game;
  if (!MK || !F) return;
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const n4 = v => (Math.round(v * 10000) / 10000).toString();
  const clone = o => JSON.parse(JSON.stringify(o));
  const el = document.createElement('div'); el.id = 'mbld'; el.hidden = true;
  el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Build your machines');
  document.body.appendChild(el);
  let T = null, B = null, sel = null, drag = null, armed = {}, last = null, play = null, queued = 0, testing = false, sideKey = '';
  const job = () => G().save.factory;
  const cat = () => F.catalog(job());
  const CU = { w: 0.9, y0: -0.44, y1: 0.1 };        // the close-up: 0.9 m wide, from 44 cm above the belt to 10 cm below
  const OV = [-0.3, -1.08, 5.6, 1.45];              // the whole machine: the frame and the lower part of the head
  const apprentice = () => { const p = P.profiles && P.profiles.current(); return !p || p.diff === 'apprentice'; };
  // (Part 6d) the monoblock has two heads: 1 the fill valve (head.x), 2 the chuck (head.x2, at least gap2 past the valve)
  const hxOf = h => (h === 2 ? B.head.x2 : B.head.x);
  const hRange = h => { const H = MK.headOf(B); return h === 2 ? [Math.max(H.min2, B.head.x + H.gap2), H.max2] : [H.min, H.x2 !== undefined ? Math.min(H.max, B.head.x2 - H.gap2) : H.max]; };
  function setHx(h, v) { const [lo, hi] = hRange(h), x = Math.round(Math.max(lo, Math.min(hi, v)) * 1000) / 1000; if (h === 2) B.head.x2 = x; else B.head.x = x; }
  const selH = () => (sel && sel.k === 'head' ? sel.h || 1 : 0);

  // ---------- Open and close ----------
  function open(type) {
    const g = G(), f = job();
    if (!f) { if (P.factoryUI) P.factoryUI.open('job'); g.toast('First pick what your factory makes, on the job board.'); return; }
    const c = cat(); if (!c.length) { g.toast('There are no machines to build for this product yet.'); return; }
    if (document.pointerLockElement) document.exitPointerLock();
    if (g.clearKeys) g.clearKeys();
    if (P.factoryUI && P.factoryUI.isOpen()) P.factoryUI.close();
    if (P.factoryPlan && P.factoryPlan.isOpen()) P.factoryPlan.close();
    if (document.body.classList.contains('term') && g.closeTerm) g.closeTerm();
    el.hidden = false; document.body.classList.add('mbopen');
    const first = c.find(x => !MK.installed(f, x.type)) || c[0];
    pickType(type && c.some(x => x.type === type) ? type : first.type);
    const b = $('#mb-close'); if (b) b.focus();
  }
  function close() { if (el.hidden) return; stopPlay(); el.hidden = true; drag = null; document.body.classList.remove('mbopen'); }
  const isOpen = () => !el.hidden;
  function pickType(t) {
    T = t; B = MK.draft(job(), t); sel = null; drag = null; armed = {}; last = null; stopPlay();
    el.innerHTML = shell(); bindShell(); update();
  }

  // ---------- The drawing ----------
  const R = (x, y, w, h, cls, extra) => `<rect x="${n4(x)}" y="${n4(y)}" width="${n4(Math.max(0, w))}" height="${n4(Math.max(0, h))}" class="${cls}"${extra || ''}/>`;
  const Tx = (x, y, t, cls, extra) => `<text x="${n4(x)}" y="${n4(y)}" class="mb-t ${cls || ''}"${extra || ''}>${esc(t)}</text>`;
  const Ln = (x1, y1, x2, y2, cls) => `<line x1="${n4(x1)}" y1="${n4(y1)}" x2="${n4(x2)}" y2="${n4(y2)}" class="${cls}"/>`;
  function frameSVG() {
    let s = R(-0.3, 0.915, 5.6, 0.04, 'mb-floor');
    [0.3, 2.5, 4.7].forEach(x => { s += R(x - 0.035, 0.03, 0.07, 0.885, 'mb-leg'); });
    s += R(0, 0.004, 5, 0.13, 'mb-rail') + Ln(0.05, 0, 4.95, 0, 'mb-belt');
    [0.05, 4.95].forEach(x => { s += `<circle cx="${x}" cy="0.06" r="0.055" class="mb-roll"/>`; });
    for (let x = 0; x <= 5.001; x += 0.5) s += Ln(x, 0.14, x, 0.17, 'mb-tick') + Tx(x, 0.24, x.toFixed(1) + ' m', 'mb-ax', ' text-anchor="middle"');
    s += Tx(-0.25, 0.06, 'IN', 'mb-io') + Tx(5.08, 0.06, 'OUT', 'mb-io');
    return s;
  }
  // the head, drawn at its working point hx; o: the machine's outputs (and moving parts) during a replay
  function headSVG(hx, o) {
    const on = k => !!(o && o.o & (1 << k)), H = MK.headOf(B), BT = root.PLCF.BOTTLE;
    let s = `<g class="mb-head${selH() === 1 ? ' sel' : ''}"${H.fixed ? '' : ' data-head="1"'}>`;
    if (T === 'fillcap') {
      // (Part 6d) the monoblock: the fill valve over its scale at hx (output 1), the chuck and cap chute at hx2 (output 2)
      const cx = B.head.x2;
      s += R(hx - 0.05, -1.585, 0.1, 1.57, 'mb-hdp') + R(hx - 0.36, -2.24, 0.72, 0.6, 'mb-hd') + R(hx - 0.06, -1.6, 0.12, 0.05, 'mb-hdp');
      s += `<path d="M${n4(hx - 0.05)} -0.59 L${n4(hx + 0.05)} -0.59 L${n4(hx + 0.03)} -0.34 L${n4(hx - 0.03)} -0.34 z" class="mb-hd"/>`;
      if (on(1)) s += R(hx - 0.008, -0.34, 0.016, 0.2, 'mb-stream');
      s += R(hx - 0.15, 0.0, 0.3, 0.02, 'mb-scale') + Ln(hx, -0.7, hx, 0.01, 'mb-hx') + Tx(hx, -0.72, H.point, 'mb-hl', ' text-anchor="middle"') + R(hx - 0.03, -0.006, 0.06, 0.012, 'mb-win') + R(hx - 0.12, -0.95, 0.24, 0.6, 'mb-hit');
      s += `</g><g class="mb-head${selH() === 2 ? ' sel' : ''}" data-head="2">`;
      s += R(cx - 0.05, -1.5, 0.1, 1.485, 'mb-hdp') + R(cx - 0.06, -1.53, 0.5, 0.05, 'mb-hdp');
      const dn = on(2) ? 0.09 : 0; s += R(cx - 0.07, -0.635 + dn, 0.14, 0.2, 'mb-hdc');
      s += `<path d="M${n4(cx - 1.05)} -1.35 L${n4(cx - 0.55)} -1.35 L${n4(cx - 0.65)} -1.0 L${n4(cx - 0.95)} -1.0 z" class="mb-hd"/>` + Ln(cx - 0.7, -1.0, cx - 0.1, -0.66, 'mb-chute');
      s += Ln(cx, -0.7, cx, 0.01, 'mb-hx') + Tx(cx, -0.72, H.point2, 'mb-hl', ' text-anchor="middle"') + R(cx - 0.03, -0.006, 0.06, 0.012, 'mb-win') + R(cx - 0.12, -0.95, 0.24, 0.6, 'mb-hit');
      return s + '</g>';
    }
    if (T === 'unscrambler') {
      s += R(hx - 0.25, -1.285, 1.3, 0.9, 'mb-hd') + Tx(hx + 0.4, -0.85, 'Bottle hopper', 'mb-hl', ' text-anchor="middle"');
      s += R(hx - 0.45, -0.2, 0.9, 0.1, 'mb-hd2') + `<path d="M${n4(hx)} -0.08 l-0.03 -0.05 h0.06 z" class="mb-mark"/>`;
      s += R(hx - 0.04, -0.385, 0.08, 0.185, 'mb-hd2');
    }
    if (T === 'rinser') {
      s += R(hx - 0.04, -1.085, 0.08, 1.07, 'mb-hdp') + R(hx - 0.5, -1.13, 1, 0.06, 'mb-hdp');
      s += R(hx - 0.04, -0.435, 0.08, 0.3, 'mb-hd');
      if (on(1)) s += `<path d="M${n4(hx - 0.03)} -0.135 L${n4(hx - 0.08)} -0.02 L${n4(hx + 0.08)} -0.02 L${n4(hx + 0.03)} -0.135 z" class="mb-air"/>`;
    }
    if (H.inline) {
      // an inline head (Part 4b): n valves (chucks) 21 cm apart on one frame, valve 1 at hx, and the exit pin past it
      const n = H.n, xs = []; for (let k = 1; k <= n; k++) xs.push(MK.valveAt(hx, k));
      const lo = xs[n - 1] - 0.2, hi = hx + 0.2;
      s += R(lo, -1.6, hi - lo, 0.06, 'mb-hdp') + R(lo + 0.05, -1.585, 0.06, 1.57, 'mb-hdp') + R(hi - 0.11, -1.585, 0.06, 1.57, 'mb-hdp');
      if (T === 'filler') s += R(lo, -2.0, hi - lo, 0.34, 'mb-hd') + Tx((lo + hi) / 2, -1.78, 'Product manifold', 'mb-hl', ' text-anchor="middle"');
      else s += `<path d="M${n4(lo - 0.9)} -1.35 L${n4(lo - 0.4)} -1.35 L${n4(lo - 0.5)} -1.0 L${n4(lo - 0.8)} -1.0 z" class="mb-hd"/>` + Ln(lo - 0.55, -1.0, xs[n - 1] - 0.1, -0.66, 'mb-chute');
      xs.forEach((x, i) => {
        const out = BT ? BT.headOut(i + 1) : 1;
        if (T === 'filler') {
          s += R(x - 0.02, -1.54, 0.04, 0.95, 'mb-hdp') + `<path d="M${n4(x - 0.05)} -0.59 L${n4(x + 0.05)} -0.59 L${n4(x + 0.03)} -0.34 L${n4(x - 0.03)} -0.34 z" class="mb-hd"/>`;
          if (on(out)) s += R(x - 0.008, -0.34, 0.016, 0.2, 'mb-stream');
          s += R(x - 0.09, 0.0, 0.18, 0.02, 'mb-scale');
        } else {
          s += R(x - 0.02, -1.54, 0.04, 0.9, 'mb-hdp');
          const dn = on(out) ? 0.09 : 0; s += R(x - 0.07, -0.635 + dn, 0.14, 0.2, 'mb-hdc');
        }
        s += Tx(x, -0.62 - (T === 'filler' ? 0 : 0.03), String(i + 1), 'mb-hl', ' text-anchor="middle"');
      });
      const pin = MK.pinAt(hx), up = o ? on(3) : true; // OUT_GATE: on holds the bottles under the head
      s += R(pin - 0.012, up ? -0.13 : -0.03, 0.024, up ? 0.13 : 0.03, 'mb-stop') + Tx(pin + 0.02, -0.16, 'exit pin', 'mb-hl');
    }
    if (T === 'filler' && !H.inline) {
      s += R(hx - 0.05, -1.585, 0.1, 1.57, 'mb-hdp') + R(hx - 0.36, -2.24, 0.72, 0.6, 'mb-hd') + R(hx - 0.06, -1.6, 0.12, 0.05, 'mb-hdp');
      s += `<path d="M${n4(hx - 0.05)} -0.59 L${n4(hx + 0.05)} -0.59 L${n4(hx + 0.03)} -0.34 L${n4(hx - 0.03)} -0.34 z" class="mb-hd"/>`;
      if (on(1)) s += R(hx - 0.008, -0.34, 0.016, 0.2, 'mb-stream');
      s += R(hx - 0.15, 0.0, 0.3, 0.02, 'mb-scale');
    }
    if (T === 'capper' && !H.inline) {
      s += R(hx - 0.05, -1.5, 0.1, 1.485, 'mb-hdp') + R(hx - 0.06, -1.53, 0.5, 0.05, 'mb-hdp');
      const dn = on(1) ? 0.09 : 0; s += R(hx - 0.07, -0.635 + dn, 0.14, 0.2, 'mb-hdc');
      s += `<path d="M${n4(hx - 1.05)} -1.35 L${n4(hx - 0.55)} -1.35 L${n4(hx - 0.65)} -1.0 L${n4(hx - 0.95)} -1.0 z" class="mb-hd"/>` + Ln(hx - 0.7, -1.0, hx - 0.1, -0.66, 'mb-chute');
    }
    if (T === 'blabeler') {
      s += R(hx - 0.25, -0.785, 0.5, 0.6, 'mb-hd') + `<circle cx="${n4(hx)}" cy="-0.935" r="0.17" class="mb-roll2"/>` + Ln(hx, -0.185, hx, -0.05, 'mb-mark2');
      s += Tx(hx, -1.15, 'Label head', 'mb-hl', ' text-anchor="middle"');
    }
    if (T === 'casepacker') {
      [-1.2, 0.2].forEach(dx => { s += R(hx + dx - 0.04, -1.685, 0.08, 1.67, 'mb-hdp'); });
      s += R(hx - 1.24, -1.73, 1.48, 0.06, 'mb-hdp');
      const r = o ? o.r || 0 : 0, ph = r < 0.5 ? r * 2 : 1, lift = r < 0.5 ? 0 : (r - 0.5) * 2, gx = hx - 0.5 + ph * 1.35 * lift, gy = -(0.535 - 0.2 * Math.sin(Math.min(1, ph) * Math.PI) + 0.3 * lift);
      s += R(gx - 0.45, gy - 0.03, 0.9, 0.06, 'mb-hdc');
      for (let k = 0; k < 6; k++) s += R(gx - 0.385 + k * 0.148, gy + 0.03, 0.03, 0.03, 'mb-cup');
      s += R(hx, -0.12, 0.03, 0.12, 'mb-stop') + R(hx + 0.5, 0.165, 0.7, 0.5, 'mb-case');
      s += Tx(hx + 0.85, 0.45, 'Cases', 'mb-hl', ' text-anchor="middle"');
    }
    if (T === 'palletizer') {
      s += R(2.7, -0.3, 0.6, 1.2, 'mb-hdp') + `<path d="M3.0 -0.3 L3.9 -0.75 L4.6 -0.55" class="mb-arm"/>` + R(4.5, -0.55, 0.2, 0.08, 'mb-hdc');
      s += R(2.4, 0.71, 1.2, 0.14, 'mb-pallet') + R(4.92, -0.12, 0.03, 0.12, 'mb-stop');
      if (o && o.pal) for (let k = 0; k < Math.min(8, o.pal); k++) s += R(2.42 + (k % 4) * 0.29, 0.71 - 0.17 * (1 + Math.floor(k / 4)), 0.27, 0.16, 'mb-case');
    }
    if (T === 'accum') {
      // (Part 6e) the table from 1.20 m to 3.80 m, with the count the crowd reaches each mark at (the job's first bottle
      // size), and in a replay the crowd itself, filling from the discharge back
      const TB = BT.TBL, sz = MK.sizesOf(job())[0] || 1000, C = TB.CAP[H.id === 'large' ? 'large' : 'small'][sz === 500 ? 500 : 1000], L0 = TB.OUT - TB.IN;
      s += R(TB.IN, -0.035, L0, 0.035, 'mb-table') + Tx((TB.IN + TB.OUT) / 2, -0.33, `table: ${C} bottles of ${sz === 500 ? '500 mL' : '1 L'}`, 'mb-hl', ' text-anchor="middle"');
      if (o && o.tq) s += R(TB.OUT - L0 * Math.min(1, o.tq / C), -0.22, L0 * Math.min(1, o.tq / C), 0.185, 'mb-crowd');
      const step = C > 80 ? 25 : 10;
      for (let n = step; n <= C; n += step) { const x = TB.OUT - L0 * n / C; s += Ln(x, -0.035, x, -0.08, 'mb-tick') + Tx(x, -0.1, String(n), 'mb-ax', ' text-anchor="middle"'); }
    }
    if (T === 'checkw') {
      // (Part 6f) the weigh belt on its load cell, the infeed that spaces the bottles, and the encoder on the belt
      const CW = BT.CW;
      s += R(CW.W0, -0.03, CW.W1 - CW.W0, 0.03, 'mb-weigh') + R((CW.W0 + CW.W1) / 2 - 0.05, 0.02, 0.1, 0.12, 'mb-cell');
      s += Tx((CW.W0 + CW.W1) / 2, -0.36, 'weigh belt', 'mb-hl', ' text-anchor="middle"') + Tx((CW.W0 + CW.W1) / 2, 0.36, 'load cell', 'mb-ax', ' text-anchor="middle"');
      s += Tx(0.8, -0.36, 'spaced 30 cm apart', 'mb-ax', ' text-anchor="middle"');
      s += `<circle cx="3.6" cy="0.07" r="0.05" class="mb-prox"/>` + Tx(3.6, 0.36, 'encoder, 5 cm a pulse', 'mb-ax', ' text-anchor="middle"');
    }
    if (!H.fixed) s += Ln(hx, -0.7, hx, 0.01, 'mb-hx') + Tx(hx, -0.72, H.point, 'mb-hl', ' text-anchor="middle"');
    // where the head works on a bottle
    if (T === 'filler' || T === 'capper') for (let k = 1; k <= (H.n || 1); k++) { const x = MK.valveAt(hx, k); s += R(x - 0.03, -0.006, 0.06, 0.012, 'mb-win'); }
    if (T === 'rinser') s += R(hx - 0.06, -0.006, 0.12, 0.012, 'mb-win');
    if (T === 'casepacker') s += R(hx - 1.1, -0.006, 1.1, 0.012, 'mb-win') + Tx(hx - 0.55, 0.11, 'pick zone', 'mb-hl', ' text-anchor="middle"');
    // a wide invisible handle to grab the head by
    if (!H.fixed) s += R(hx - 0.12, -0.95, 0.24, 0.6, 'mb-hit');
    return s + '</g>';
  }
  // what is fixed on the frame: the labeler's timing screw and its pocket lines
  function fixedSVG() {
    let s = '';
    if (T === 'blabeler') {
      s += R(0.02, -0.125, 0.58, 0.08, 'mb-screw');
      for (let x = 0.06; x < 0.6; x += 0.06) s += Ln(x, -0.125, x + 0.04, -0.045, 'mb-screwl');
      s += `<circle cx="0.5" cy="-0.16" r="0.018" class="mb-prox"/>` + Tx(0.31, -0.2, 'timing screw', 'mb-hl', ' text-anchor="middle"');
      for (let k = 1; k <= 20; k++) { const x = k * MK.PITCH; s += Ln(x, -0.33, x, 0, 'mb-pocket') + Tx(x, -0.345, String(k), 'mb-pk', ' text-anchor="middle"'); }
    }
    return s;
  }
  // one bottle or case, side on. size 1000 / 500, fill 0..1, flags as in the replay frames
  function bottleSVG(x, size, fill, fl, cls) {
    const S = MK.SHAPE[size === 500 ? 500 : 1000], k = size === 500 ? 0.82 : 1, w = 0.076 * k, nw = 0.032 * k;
    let s = `<g class="mb-bot ${cls || ''}">`;
    s += R(x - w / 2, -S.body, w, S.body, 'mb-glass', ' rx="0.008"');
    s += `<path d="M${n4(x - w / 2)} ${n4(-S.body)} L${n4(x - nw / 2)} ${n4(-S.body - 0.035 * k)} V${n4(-S.H + 0.018 * k)} H${n4(x + nw / 2)} V${n4(-S.body - 0.035 * k)} L${n4(x + w / 2)} ${n4(-S.body)} z" class="mb-glass"/>`;
    if (fill > 0.01) { const d = S.drink * Math.min(1.15, fill); s += R(x - w / 2 + 0.004, -d, w - 0.008, d, 'mb-drink'); }
    if (fl & 2) s += R(x - w / 2, -S.lbl[1], w, S.lbl[1] - S.lbl[0], 'mb-lbl');
    if (fl & 4) s += R(x - w / 2, -S.lbl[1] - 0.01, w, S.lbl[1] - S.lbl[0], 'mb-lblbad', ` transform="rotate(-12 ${n4(x)} ${n4(-S.lbl[1])})"`);
    if (fl & 1) s += R(x - nw / 2 - 0.003, -S.H - (fl & 32 ? 0 : 0.008), nw + 0.006, 0.02, 'mb-cap');
    return s + '</g>';
  }
  function caseSVG(x, n, cls) { return `<g class="${cls || ''}">${R(x - 0.25, -0.34, 0.5, 0.34, 'mb-casebox')}${Tx(x, -0.15, n ? n + ' bottles' : 'case', 'mb-hl', ' text-anchor="middle"')}</g>`; }
  const KCLS = { pe_diffuse: 'k-dif', pe_retro: 'k-ret', pe_clear: 'k-clr', ultra: 'k-ult', prox_ind: 'k-ind', prox_cap: 'k-cap' };
  // Part tags that would sit on top of each other step up a line. Each view has its own text size, so its own lanes;
  // the tag is drawn once per view and the other view hides it (an inline head's eyes are only 5 cm apart).
  const TAG_FS = { ov: 0.045, cu: 0.014 };
  const tagAnchor = d => (MK.DEVS[d.kind].sense ? [d.x, -d.h - 0.034] : d.kind === 'gate' ? [d.x, -0.13] : d.kind === 'pusher' ? [d.x, -0.21] : [d.x, -0.71]);
  const tagText = d => (d.kind === 'camera' ? (d.job ? 'CAMERA' : 'spare') : (d.job || 'spare'));
  function tagLanes(devs) {
    const out = {}; devs.forEach(d => { out[d.id] = { ov: 0, cu: 0 }; });
    for (const v of ['ov', 'cu']) {
      const fs = TAG_FS[v], placed = [];
      devs.slice().sort((a, b) => a.x - b.x).forEach(d => {
        const [x, y] = tagAnchor(d), w = (0.62 * tagText(d).length + 0.4) * fs;
        let k = 0;
        while (k < 3 && placed.some(p => Math.abs(p.x - x) < (p.w + w) / 2 && Math.abs((p.y - p.k * 1.1 * fs) - (y - k * 1.1 * fs)) < fs)) k++;
        placed.push({ x, y, w, k }); out[d.id][v] = k;
      });
    }
    return out;
  }
  const tagSVG = (d, L) => { const [x, y] = tagAnchor(d), t = tagText(d); return ['ov', 'cu'].map(v => Tx(x, y, t, 'mb-tag only-' + v, ` text-anchor="middle"${L && L[v] ? ` dy="-${(L[v] * 1.1).toFixed(1)}em"` : ''}`)).join(''); };
  // a device; on: its output now (in a replay), meas: its note; L: its tag's lanes
  function devSVG(d, on, meas, L) {
    const K = MK.DEVS[d.kind], sl = sel && sel.k === 'dev' && sel.id === d.id;
    const bad = meas && (meas.ok === false || (meas.sees && !meas.sees.ok && apprentice()));
    let s = `<g class="mb-dev ${KCLS[d.kind] || 'k-' + d.kind}${sl ? ' sel' : ''}${on ? ' on' : ''}${bad ? ' bad' : ''}${d.job ? '' : ' spare'}" data-dev="${d.id}">`;
    if (K.sense) {
      const y = -d.h;
      s += Ln(d.x, 0.004, d.x, y + 0.02, 'mb-bracket');
      if (d.kind === 'ultra' || d.kind === 'prox_ind' || d.kind === 'prox_cap') s += R(d.x - 0.022, y - 0.022, 0.044, 0.044, 'mb-body', ' rx="0.022"');
      else s += R(d.x - 0.026, y - 0.019, 0.052, 0.038, 'mb-body', ' rx="0.004"');
      s += `<circle cx="${n4(d.x)}" cy="${n4(y)}" r="0.009" class="mb-spot"/>`;
      s += tagSVG(d, L);
      s += R(d.x - 0.05, y - 0.06, 0.1, 0.1, 'mb-hit');
    } else if (d.kind === 'gate') {
      s += R(d.x - 0.012, on ? -0.1 : -0.02, 0.024, on ? 0.13 : 0.05, 'mb-pin') + R(d.x - 0.03, 0.03, 0.06, 0.09, 'mb-body');
      s += tagSVG(d, L) + R(d.x - 0.06, -0.2, 0.12, 0.34, 'mb-hit');
    } else if (d.kind === 'pusher') {
      const p = on ? 1 : 0;
      const bw = T === 'checkw' ? 0.26 : 0.6; // (Part 6f) the sorter's two bins sit 30 cm apart
      s += R(d.x - 0.08, -0.19, 0.16, 0.16, 'mb-pface', p ? ' opacity="0.95"' : '') + R(d.x - bw / 2, 0.42, bw, 0.4, 'mb-bin');
      s += Tx(d.x, 0.66, d.job === 'REJECT2' ? 'rework bin' : 'reject bin', 'mb-hl', ' text-anchor="middle"') + tagSVG(d, L);
      s += R(d.x - 0.09, -0.25, 0.18, 0.3, 'mb-hit');
    } else if (d.kind === 'camera') {
      s += `<path d="M${n4(d.x - 0.025)} -0.6 L${n4(d.x - 0.05)} -0.03 L${n4(d.x + 0.05)} -0.03 L${n4(d.x + 0.025)} -0.6 z" class="mb-cone"/>`;
      s += Ln(d.x + 0.07, -0.66, d.x + 0.07, 0.004, 'mb-bracket') + R(d.x - 0.09, -0.69, 0.18, 0.12, 'mb-body', ' rx="0.01"');
      s += `<circle cx="${n4(d.x)}" cy="-0.6" r="0.016" class="mb-spot"/>` + tagSVG(d, L);
      s += R(d.x - 0.1, -0.72, 0.2, 0.2, 'mb-hit');
    }
    return s + '</g>';
  }
  // ghosts round the picked sensor: where a bottle stops on it (filler, capper), or bottles of each size right at it
  function ghostSVG(m) {
    const f = job(), sizes = MK.sizesOf(f);
    let s = '';
    if (T === 'casepacker') {
      const q = MK.queue(B.head.x);
      q.slice(0, 6).forEach((c, k) => { s += bottleSVG(c, sizes[sizes.length - 1], 1, 3, 'ghost q' + (k === 5 ? ' six' : '')); });
      s += Tx(q[5], 0.11, '6th', 'mb-hl', ' text-anchor="middle"');
    }
    const d = sel && sel.k === 'dev' ? B.dev.find(x => x.id === sel.id) : null;
    if (!d || !MK.DEVS[d.kind].sense) return s;
    if ((T === 'filler' || T === 'capper' || T === 'fillcap') && (d.job === 'PE_FILL' || d.job === 'PE_CAP')) {
      const hx = d.job === 'PE_CAP' && T === 'fillcap' ? B.head.x2 : B.head.x, full = T === 'capper' || d.job === 'PE_CAP';
      sizes.forEach((sz, i) => {
        const c = MK.stopAt(d, sz), off = c - hx, ok = Math.abs(off) <= 0.025;
        s += bottleSVG(c, sz, full ? 1 : 0, 0, 'ghost stop' + (ok ? ' ok' : ' no'));
        const y = 0.045 + i * 0.03;
        s += Ln(hx, y, c, y, 'mb-dim' + (ok ? ' ok' : ' no')) + Tx((hx + c) / 2, y - 0.006, `${MK.SZ[sz]} stops ${MK.cm(off)} ${off < 0 ? 'before' : 'past'}`, 'mb-dimt' + (ok ? ' ok' : ' no'), ' text-anchor="middle"');
      });
    } else if (T !== 'casepacker') {
      sizes.forEach((sz, i) => { s += bottleSVG(d.x + (i ? 0.1 : -0.1), sz, T === 'capper' || T === 'blabeler' ? 1 : 0, T === 'blabeler' ? 3 : 0, 'ghost'); });
    }
    return s;
  }
  // everything that moves or changes: the head, the devices, the products (from a replay frame, if one is playing)
  function dynSVG() {
    const fr = play ? curFrame() : null, m = fr ? null : MK.measure(B, job());
    let s = fixedSVG() + headSVG(B.head.x, fr);
    if (!fr) s += ghostSVG(m);
    if (fr) for (const it of fr.it) s += it[1] === 1 ? caseSVG(it[0], it[2], it[4] & 16 ? 'gone' : '') : bottleSVG(it[0], it[2], it[3], it[4], it[4] & 16 ? 'gone' : '');
    const lanes = tagLanes(B.dev);
    B.dev.forEach((d, k) => { s += devSVG(d, fr ? !!(fr.d & (1 << k)) : false, m ? m.dev[d.id] : null, lanes[d.id]); });
    return s;
  }
  function rulerSVG(x0) {
    let s = R(x0, CU.y0, 0.05, CU.y1 - CU.y0, 'mb-rulerbg');
    for (let h = 0; h <= 0.42; h += 0.01) { const y = -h, big = Math.round(h * 100) % 5 === 0; s += Ln(x0, y, x0 + (big ? 0.022 : 0.012), y, 'mb-tick'); if (big) s += Tx(x0 + 0.025, y + 0.004, Math.round(h * 100) + ' cm', 'mb-ruler'); }
    return s;
  }
  function cuCentre() {
    const d = sel && sel.k === 'dev' ? B.dev.find(x => x.id === sel.id) : null;
    if (drag && drag.cx !== undefined) return drag.cx;  // keep the close-up still while you drag in it
    return d ? d.x : selH() === 2 ? B.head.x2 : B.head.x;
  }

  // ---------- The side panel ----------
  const money = MK.money;
  function sideHTML() {
    const f = job(), c = cat().find(x => x.type === T), H = MK.headOf(B), m = MK.measure(B, f), need = f.rate ? f.rate / 15 : 0;
    const d = sel && sel.k === 'dev' ? B.dev.find(x => x.id === sel.id) : null;
    let s = `<p class="mb-what"><b>${c.i + 1}: ${esc(c.name)}</b> · ${esc(c.step.does)}.${need ? ` Your line needs ${Math.round(need * 10) / 10} bottles a minute.` : ''}</p>`;
    if (play) s += `<p class="help">Watching the test. Editing is off until you stop watching.</p>`;
    s += d ? devCard(d, m.dev[d.id]) : sel && sel.k === 'head' ? headCard(true) : `<p class="help">${B.dev.length ? 'Tap a part on the drawing to pick it, then drag it (or use the arrows). Up and down set a sensor\'s height.' : 'This frame has the head and nothing else. Add the sensors and devices it needs from the parts below, then drag each one where it goes.'}</p>`;
    if (!(sel && sel.k === 'head')) s += headCard(false);
    s += `<h3>Add a part</h3><div class="mb-cat">${kinds().map(k => `<button data-add="${k}"><b>${esc(MK.DEVS[k].short)}</b><small>${money(MK.DEVS[k].price)}</small></button>`).join('')}</div>`;
    s += `<h3>Jobs for the maker's program</h3><ul class="mb-jobs">${m.jobs.map(j => `<li class="${j.dev ? 'y' : j.need ? 'n' : 'o'}"><b>${esc(j.tag)}</b> ${esc((MK.jobsOf(B).find(q => q.tag === j.tag) || {}).on || '')}<small>${esc(j.text)}</small></li>`).join('')}</ul>`;
    const notes = [];
    B.dev.forEach(x => { const q = m.dev[x.id]; if (!q || !x.job) return; if (q.text && q.ok !== null) notes.push([q.ok, `${x.job}: ${q.text}`]); if (q.sees && !q.sees.ok && apprentice()) notes.push([false, `${x.job}: ${q.sees.why}`]); });
    m.clash.forEach(([a, b]) => notes.push([false, `Two parts are mounted in the same spot (${tagOf(a)} and ${tagOf(b)}).`]));
    if (notes.length) s += `<h3>On the drawing</h3><ul class="fp-checks">${notes.map(([ok, t]) => `<li class="${ok ? 'y' : 'n'}">${esc(t)}</li>`).join('')}</ul>`;
    s += testHTML();
    const pr = MK.price(B);
    s += `<h3>Parts list</h3><table class="mb-price">${pr.lines.map(([n, v]) => `<tr><td>${esc(n)}</td><td>${money(v)}</td></tr>`).join('')}<tr class="tot"><td>Total</td><td>${money(pr.total)}</td></tr></table>`;
    const inst = MK.installed(f, T);
    s += `<div class="fp-acts"><button id="mb-maker">${armed.maker ? 'Tap again: this replaces your build' : MK.MODELS[T].length > 1 ? `Start from the machine maker's drawing (${esc(H.short || H.name)})` : 'Start from the machine maker\'s drawing'}</button>
      <button id="mb-clear" class="danger">${armed.clear ? 'Tap again to take every part off' : 'Take every part off'}</button>
      ${inst ? `<button id="mb-uninst" class="danger">${armed.uninst ? 'Tap again: the stand-in goes back on your line' : 'Take it off the line (put the stand-in back)'}</button>` : ''}</div>
      <p class="help">The machine maker's program is already loaded: it reads each job's tag. Your build decides what those tags really see. Later parts of this level let you wire the panel and write the program yourself.</p>`;
    return s;
  }
  const tagOf = id => { const d = B.dev.find(x => x.id === id); return d ? d.job || MK.DEVS[d.kind].short.toLowerCase() : '?'; };
  function kinds() { const k = MK.SENSORS.slice(); MK.jobsOf(B).forEach(j => { if (j.dev !== 'sense' && !k.includes(j.dev)) k.push(j.dev); }); return k; }
  // the head models a machine comes in (Part 4b: fillers with 1, 2 or 4 fill valves, cappers with 1 or 2 chucks)
  const modelName = h => h.short || (T === 'filler' ? '1 valve' : T === 'capper' ? '1 chuck' : h.name);
  function headCard(open) {
    const H = MK.headOf(B), ML = MK.MODELS[T];
    if (!open && H.x2 !== undefined) return `<div class="mb-headline"><span><b>Heads:</b> ${esc(H.point)} at ${MK.fmtM(B.head.x)}, ${esc(H.point2)} at ${MK.fmtM(B.head.x2)}</span><button data-sel-head="1">Move them</button></div>`;
    if (!open && H.fixed && ML.length > 1) return `<div class="mb-headline"><span><b>Head:</b> ${esc(H.name)}</span><button data-sel-head="1">Change it</button></div>`; // (Part 6e) the table: small or large
    if (!open) return `<div class="mb-headline"><span><b>Head:</b> ${esc(H.name)}, ${esc(H.point)} at ${MK.fmtM(B.head.x)}</span>${H.fixed ? '' : `<button data-sel-head="1">${ML.length > 1 ? 'Move or change it' : 'Move it'}</button>`}</div>`;
    if (H.x2 !== undefined) {
      // (Part 6d) the monoblock: each head on its own
      const one = (h, pnt) => { const [lo, hi] = hRange(h); return `<p>${esc(pnt.replace(/^./, c => c.toUpperCase()))} at <b>${MK.fmtM(hxOf(h))}</b> (it can go from ${MK.fmtM(lo)} to ${MK.fmtM(hi)}).</p>
        <div class="fp-row"><button data-hmv="-0.05" data-h="${h}" aria-label="Move the ${pnt} back 5 cm">◀ 5 cm</button><button data-hmv="-0.01" data-h="${h}" aria-label="Move the ${pnt} back 1 cm">◀ 1 cm</button><button data-hmv="0.01" data-h="${h}" aria-label="Move the ${pnt} on 1 cm">1 cm ▶</button><button data-hmv="0.05" data-h="${h}" aria-label="Move the ${pnt} on 5 cm">5 cm ▶</button></div>`; };
      return `<div class="fp-sel"><p><b>${esc(H.name)}</b> · ${money(H.price)}</p><p class="mb-small">${esc(H.does)}</p><p class="mb-small">Comes with: ${H.comes.map(esc).join('; ')}.</p>
        ${one(1, H.point)}${one(2, H.point2)}<p class="mb-small">The chuck stays at least ${Math.round(H.gap2 * 100)} cm past the fill valve, so a bottle is never under both. Moving a head does not move your parts with it.</p></div>`;
    }
    const models = ML.length < 2 ? '' : `<p class="mb-lab">Model</p><div class="fp-row mb-chips">${ML.map(h => `<button data-model="${h.id}" aria-pressed="${h === H}">${esc(modelName(h))} · ${money(h.price)}</button>`).join('')}</div>
      <p class="mb-small">A new model keeps your parts where they are; jobs it doesn't have go spare. "Start from the machine maker's drawing" lays the parts out for it.</p>`;
    if (H.fixed) return `<div class="fp-sel"><p><b>${esc(H.name)}</b> · ${money(H.price)}</p>${models}<p class="mb-small">${esc(H.does)}</p><p class="mb-small">Comes with: ${H.comes.map(esc).join('; ')}.</p></div>`;
    return `<div class="fp-sel"><p><b>${esc(H.name)}</b> · ${money(H.price)}</p>${models}<p class="mb-small">${esc(H.does)}</p><p class="mb-small">Comes with: ${H.comes.map(esc).join('; ')}.</p>
      <p>${esc(H.point.replace(/^./, c => c.toUpperCase()))} at <b>${MK.fmtM(B.head.x)}</b> (it can go from ${MK.fmtM(H.min)} to ${MK.fmtM(H.max)}).</p>
      <div class="fp-row"><button data-hmv="-0.05" aria-label="Move the head back 5 cm">◀ 5 cm</button><button data-hmv="-0.01" aria-label="Move the head back 1 cm">◀ 1 cm</button><button data-hmv="0.01" aria-label="Move the head on 1 cm">1 cm ▶</button><button data-hmv="0.05" aria-label="Move the head on 5 cm">5 cm ▶</button></div>
      <p class="mb-small">Moving the head does not move your parts with it.</p></div>`;
  }
  function devCard(d, q) {
    const K = MK.DEVS[d.kind], jobs = MK.jobsOf(B).filter(j => (j.dev === 'sense' ? K.sense : j.dev === d.kind));
    const taken = tag => B.dev.some(x => x !== d && x.job === tag);
    let s = `<div class="fp-sel"><p><b>${esc(K.name)}</b> · ${money(K.price)}</p><p class="mb-small">${esc(K.blurb)} ${esc(K.sees)}</p>`;
    s += `<p class="mb-lab">Its job</p><div class="fp-row mb-chips">${jobs.map(j => `<button data-job="${j.tag}" aria-pressed="${d.job === j.tag}"${taken(j.tag) ? ' title="Another part has this job: it moves to this one"' : ''}>${esc(j.tag)}</button>`).join('')}<button data-job="" aria-pressed="${!d.job}">Spare</button></div>`;
    if (d.job) { const j = MK.jobsOf(B).find(x => x.tag === d.job); if (j) s += `<p class="mb-small">${esc(d.job)}: ${esc(j.on)}. Goes ${esc(j.where)}.</p>`; }
    s += `<p class="mb-lab">Where</p><p>Along the belt <b>${MK.fmtM(d.x)}</b>${K.sense ? `, <b>${Math.round(d.h * 1000) / 10} cm</b> above it` : ''}</p>
      <div class="fp-row"><button data-mv="-0.05" aria-label="Back 5 cm">◀◀</button><button data-mv="-0.005" aria-label="Back 5 mm">◀</button><button data-mv="0.005" aria-label="On 5 mm">▶</button><button data-mv="0.05" aria-label="On 5 cm">▶▶</button>
      ${K.sense ? '<button data-up="0.01" aria-label="Up 1 cm">▲</button><button data-up="-0.01" aria-label="Down 1 cm">▼</button>' : ''}</div>`;
    if (q && q.text) s += `<p class="mb-meas ${q.ok === true ? 'y' : q.ok === false ? 'n' : ''}">${esc(q.text)}</p>`;
    if (q && q.sees && !q.sees.ok && apprentice()) s += `<p class="mb-meas n">${esc(q.sees.why)}</p>`;
    if (K.sense) s += `<p class="mb-lab">Swap it for</p><div class="fp-row mb-chips">${MK.SENSORS.filter(k => k !== d.kind).map(k => `<button data-swap="${k}">${esc(MK.DEVS[k].short)}</button>`).join('')}</div>`;
    s += `<div class="fp-row"><button id="mb-del" class="danger">Take it off</button></div></div>`;
    return s;
  }
  function testHTML() {
    const f = job(), t = MK.testOf(f, T);
    if (!last && !t) return '';
    if (!last) return `<h3>Commissioning test</h3><p class="mb-meas ${t.pass ? 'y' : 'n'}">${t.pass ? 'This build passed its test' : 'This build failed its test'}${t.perMin ? `, ${t.perMin} bottles a minute` : ''}. Test it again to watch it run.</p>`;
    let s = `<h3 id="mb-results">Commissioning test: ${last.pass ? 'passed' : 'failed'}</h3>`;
    last.runs.forEach((r, i) => {
      s += `<p class="mb-lab">${esc(r.name)}${last.runs.length > 1 || r.frames ? ` <button data-watch="${i}" class="mb-watch">${play && play.ri === i ? 'Watching' : 'Watch it'}</button>` : ''}</p><ul class="fp-checks">${r.lines.map(l => `<li class="${l.pass === null ? 'na' : l.pass ? 'y' : 'n'}">${esc(l.text)}</li>`).join('')}</ul>`;
      if (r.why.length) s += `<p class="mb-lab">Why</p><ul class="fp-notes mb-why">${r.why.map(w => `<li>${esc(w)}</li>`).join('')}</ul>`;
      if (r.note) s += `<p class="mb-small">${esc(r.note)}</p>`;
    });
    if (last.pass) { const need = last.need, ok = !need || last.perMin >= need - 0.05;
      s += `<p class="mb-meas ${ok ? 'y' : ''}">It makes about ${Math.round(last.perMin)} bottles a minute${need ? `; your line needs ${Math.round(need * 10) / 10}` : ''}.${ok ? '' : ' It passes its test, but it will hold the line back: faster heads come later.'}</p>`; }
    if (last.runs.length < MK.sizesOf(f).length && !last.pass && T !== 'palletizer') s += '<p class="mb-small">The test stops at the first bottle size that fails.</p>';
    return s;
  }

  // ---------- Changes ----------
  function soon() { if (queued) return; queued = requestAnimationFrame(() => { queued = 0; if (!el.hidden) update(); }); }
  function update() {
    if (queued) { cancelAnimationFrame(queued); queued = 0; }
    const f = job(), c = cat(), cur = c.find(x => x.type === T);
    const ti = $('#mb-title'); if (ti) ti.textContent = `${cur.i + 1}: ${cur.name}`;
    el.querySelectorAll('[data-type]').forEach(b => { const t = b.dataset.type; b.classList.toggle('cur', t === T); b.classList.toggle('done', MK.installed(f, t)); b.setAttribute('aria-pressed', t === T); });
    draw();
    // the side panel keeps its place, except that picking something else shows its card at the top
    const sd = $('#mb-side'), key = sel ? sel.k + (sel.id || '') : '';
    if (sd) { const y = key !== sideKey ? 0 : sd.scrollTop; sideKey = key; sd.innerHTML = sideHTML(); sd.scrollTop = y; bindSide(); }
    status();
  }
  function draw() {
    const dyn = dynSVG();
    el.querySelectorAll('.mb-dyn').forEach(g => { g.innerHTML = dyn; });
    const cu = $('#mb-cu');
    if (cu) {
      const cx = Math.max(-0.3 + CU.w / 2, Math.min(5.3 - CU.w / 2, cuCentre())), x0 = cx - CU.w / 2;
      cu.setAttribute('viewBox', `${n4(x0)} ${CU.y0} ${CU.w} ${CU.y1 - CU.y0}`);
      const r = $('#mb-ruler'); if (r) r.innerHTML = rulerSVG(x0);
    }
    if (play) playBar();
  }
  function status() {
    const f = job(), t = MK.testOf(f, T), inst = MK.installed(f, T), same = inst && MK.keyOf(f.installed[T]) === MK.keyOf(B);
    const st = $('#mb-status'); if (st) { st.className = 'fp-status ' + (same || (t && t.pass) ? 'y' : t ? 'n' : ''); st.textContent = same ? '✓ On your line' : t ? (t.pass ? '✓ Passed its test' : '✗ Failed its test') : (inst ? 'Changed: test it again' : 'Not tested yet'); }
    const ib = $('#mb-install'); if (ib) { ib.disabled = same || !(t && t.pass); ib.textContent = same ? 'Installed' : 'Install it'; ib.title = same ? 'This build is the machine on your line' : t && t.pass ? 'Put this machine on your line in place of the ' + (inst ? 'one there now' : 'stand-in') : 'Test it first: only a build that passes goes on the line'; }
    const tb = $('#mb-test'); if (tb) { tb.disabled = testing; tb.textContent = testing ? 'Testing…' : 'Test it'; }
  }
  function save() { const g = G(), f = job(); MK.setDraft(f, T, B); B = MK.draft(f, T); f.changed = Date.now(); g.persist(); }
  function edit(fn) { if (play) stopPlay(); fn(); save(); update(); }
  const dev = () => (sel && sel.k === 'dev' ? B.dev.find(x => x.id === sel.id) : null);
  function addDev(kind) {
    edit(() => {
      const K = MK.DEVS[kind], id = B.dev.reduce((m, d) => Math.max(m, d.id), 0) + 1;
      const free = MK.jobsOf(B).find(j => (j.dev === 'sense' ? K.sense : j.dev === kind) && !B.dev.some(d => d.job === j.tag)), H = MK.headOf(B);
      const cw = T === 'checkw' ? root.PLCF.BOTTLE.CW : null; // (Part 6f) the checkweigher's weigh eye and pushers start where the maker's are
      let x = cw && kind === 'pusher' ? (B.dev.some(d => d.kind === 'pusher') ? cw.PU2 : cw.PU) : cw && K.sense ? cw.EYE : kind === 'camera' ? B.head.x + 0.75 : kind === 'pusher' ? B.head.x + 1.75 : kind === 'gate' ? (H.inline ? MK.valveAt(B.head.x, H.n) - 0.105 : B.head.x - 2) : B.head.x + 0.3;
      x = Math.max(MK.X0, Math.min(MK.X1, x));
      while (B.dev.some(d => Math.abs(d.x - x) < 0.04) && x < MK.X1 - 0.1) x += 0.1;
      B.dev.push({ id, kind, job: free ? free.tag : null, x: Math.round(x * 200) / 200, h: K.sense ? MK.H0 : 0 });
      sel = { k: 'dev', id };
    });
  }
  function nudge(dx, dh) {
    if (sel && sel.k === 'head') { const H = MK.headOf(B); if (H.fixed) return; const h = selH(); edit(() => { setHx(h, hxOf(h) + dx); }); return; }
    const d = dev(); if (!d) return;
    edit(() => { d.x = Math.round(Math.max(MK.X0, Math.min(MK.X1, d.x + dx)) * 1000) / 1000; if (MK.DEVS[d.kind].sense && dh) d.h = Math.round(Math.max(MK.HMIN, Math.min(MK.HMAX, d.h + dh)) * 1000) / 1000; });
  }
  function removeDev() { const d = dev(); if (!d) return; edit(() => { B.dev = B.dev.filter(x => x !== d); sel = null; }); }
  function setJob(tag) { const d = dev(); if (!d) return; edit(() => { if (tag) B.dev.forEach(x => { if (x !== d && x.job === tag) x.job = null; }); d.job = tag || null; }); }
  function arm(k) { armed[k] = true; update(); setTimeout(() => { if (armed[k]) { armed[k] = false; if (!el.hidden) update(); } }, 3000); }

  // ---------- Test, watch, install ----------
  function test() {
    if (testing) return;
    stopPlay(); testing = true; status();
    setTimeout(() => {
      const f = job(), g = G();
      let r = null; try { r = MK.commission(B, f, { record: true }); } catch (e) { console.error(e); }
      testing = false;
      if (!r) { g.toast('The test bench could not run this build.', 'bad'); update(); return; }
      last = r; MK.saveTest(f, T, r); g.persist();
      g.toast(r.pass ? 'It passed its commissioning test. Install it to put it on your line.' : 'It failed its test. The results say what went wrong; watch it run to see it.', r.pass ? 'ok' : 'bad');
      const ri = Math.max(0, r.runs.findIndex(x => !x.pass));
      update(); startPlay(ri);
      const h = $('#mb-results'); if (h) h.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }, 30);
  }
  function curFrame() { const fr = play.run.frames; return fr[Math.max(0, Math.min(fr.length - 1, Math.floor(play.t / 0.05)))]; }
  function startPlay(ri) {
    if (!last || !last.runs[ri] || !last.runs[ri].frames) return;
    stopPlay();
    play = { ri, run: last.runs[ri], t: 0, speed: 2, on: true, prev: performance.now() };
    sel = null; el.classList.add('playing'); tick(); update();
  }
  function stopPlay() { if (!play) return; cancelAnimationFrame(play.raf); play = null; el.classList.remove('playing'); const b = $('#mb-play'); if (b) b.hidden = true; }
  function tick() {
    if (!play) return;
    const now = performance.now(), dt = Math.min(0.1, (now - play.prev) / 1000); play.prev = now;
    if (play.on) { play.t += dt * play.speed; if (play.t >= play.run.seconds) { play.t = play.run.seconds; play.on = false; } }
    draw(); play.raf = requestAnimationFrame(tick);
  }
  function playBar() {
    const b = $('#mb-play'); if (!b) return;
    b.hidden = false;
    if (!b.dataset.ri || +b.dataset.ri !== play.ri || !b.firstChild) {
      b.dataset.ri = play.ri;
      b.innerHTML = `<button id="mb-pp" aria-label="Play or pause">⏸</button><span id="mb-time"></span><input id="mb-scrub" type="range" min="0" max="${play.run.seconds}" step="0.05" aria-label="Time in the test"><button id="mb-spd">2×</button><span class="mb-pname">${esc(play.run.name)}</span><button id="mb-stopw">Stop watching</button>`;
      $('#mb-pp').onclick = () => { if (play.t >= play.run.seconds) play.t = 0; play.on = !play.on; play.prev = performance.now(); };
      $('#mb-spd').onclick = () => { play.speed = play.speed === 2 ? 5 : play.speed === 5 ? 1 : 2; $('#mb-spd').textContent = play.speed + '×'; };
      $('#mb-scrub').oninput = e => { play.t = +e.target.value; play.on = false; };
      $('#mb-stopw').onclick = () => { stopPlay(); update(); };
    }
    const pp = $('#mb-pp'); if (pp) pp.textContent = play.on ? '⏸' : '⏵';
    const tm = $('#mb-time'); if (tm) tm.textContent = play.t.toFixed(1) + ' s';
    const sc = $('#mb-scrub'); if (sc && document.activeElement !== sc) sc.value = play.t;
  }
  function install() {
    const g = G(), f = job(), err = MK.install(f, T);
    if (err) { g.toast(err, 'bad'); return; }
    // Part 5a: the same build again keeps your own program in service (and in its PLC); a changed one runs the maker's
    setProgram(P.PROGS && P.PROGS.inService(f, T) ? f.progs[T].prog : MK.vendorProgram(f.installed[T]));
    f.changed = Date.now(); g.persist();
    const name = cat().find(x => x.type === T).name;
    if (f.layout && g.MACHINES.length) {
      try { sessionStorage.setItem('plcfactory.boot', 'play'); sessionStorage.setItem('plcfactory.facinst', T); } catch (e) { /* ignore */ }
      g.toast(`Putting your ${name.toLowerCase()} on the line…`, 'ok'); setTimeout(() => location.reload(), 300);
    } else { g.toast(`Your ${name.toLowerCase()} is ready. It will stand on your line when you build the line (Plan the line).`, 'ok'); update(); }
  }
  function uninstall() {
    const g = G(), f = job(); MK.uninstall(f, T); setProgram(P.BOTTLE.program(T)); f.changed = Date.now(); g.persist();
    if (f.layout && g.MACHINES.length) { try { sessionStorage.setItem('plcfactory.boot', 'play'); } catch (e) { /* ignore */ } g.toast('Putting the stand-in back…', 'ok'); setTimeout(() => location.reload(), 300); } else update();
  }
  // the machine maker's program goes into the machine's PLC (what was there is kept in save.m[id].prev)
  function setProgram(prog) {
    const g = G(), c = cat().find(x => x.type === T), id = F.idOf(T), sm = g.save.m = g.save.m || {}, s = sm[id] || (sm[id] = {});
    if (s.plcProg) s.prev = { draft: s.draft, plcProg: s.plcProg };
    s.draft = clone(prog); s.plcProg = clone(prog); s.sfMig = 1; s.lxMig = 1;
  }

  // ---------- Input ----------
  function shell() {
    const c = cat(), svg = (id, cls, vb, label) => `<svg id="${id}" class="mb-svg ${cls}" viewBox="${vb}" preserveAspectRatio="xMidYMid meet" role="application" aria-label="${label}" tabindex="0"><g>${frameSVG()}</g>${id === 'mb-cu' ? '<g id="mb-ruler"></g>' : ''}<g class="mb-dyn"></g></svg>`;
    return `<div class="fp-bar"><b>BUILD</b><span class="fp-title" id="mb-title"></span><span class="mb-tabs">${c.map(x => `<button data-type="${x.type}" title="${esc(x.name)}" aria-label="${esc(x.name)}">${x.i + 1}</button>`).join('')}</span><span class="sp"></span>
      <button id="mb-status" class="fp-status"></button><button id="mb-test" class="primary">Test it</button><button id="mb-install">Install it</button><button id="mb-close">Close</button></div>
      <div class="fp-main"><div class="mb-views">
        <div class="mb-view mb-ovw">${svg('mb-ov', 'ov', OV.join(' '), 'The whole machine from the operator side. Drag a part along the belt, or up and down.')}</div>
        <div class="mb-view mb-cuw">${svg('mb-cu', 'cu', `0 ${CU.y0} ${CU.w} ${CU.y1 - CU.y0}`, 'Close-up of the picked part, with a height ruler.')}</div>
        <div class="mb-play" id="mb-play" hidden></div>
      </div><div class="fp-side" id="mb-side"></div></div>`;
  }
  function toLocal(svg, e) { const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY; const r = pt.matrixTransform(svg.getScreenCTM().inverse()); return [r.x, r.y]; }
  function bindShell() {
    $('#mb-close').onclick = close; $('#mb-test').onclick = test; $('#mb-install').onclick = install;
    $('#mb-status').onclick = () => { const r = $('#mb-results') || $('#mb-side .mb-jobs'); if (r) r.scrollIntoView({ block: 'start', behavior: 'smooth' }); };
    el.querySelectorAll('[data-type]').forEach(b => b.onclick = () => { if (b.dataset.type !== T) pickType(b.dataset.type); });
    el.querySelectorAll('.mb-svg').forEach(svg => {
      svg.addEventListener('pointerdown', e => {
        const g = e.target.closest('[data-dev],[data-head]');
        if (!g) { if (svg.id === 'mb-ov' && sel && !play) { sel = null; update(); } return; }
        if (play) { stopPlay(); }
        const w = toLocal(svg, e);
        if (g.dataset.head) { const h = +g.dataset.head || 1; sel = { k: 'head', h }; drag = { head: h, dx: w[0] - hxOf(h), id: e.pointerId, moved: false }; }
        else { const d = B.dev.find(x => x.id === +g.dataset.dev); if (!d) return; sel = { k: 'dev', id: d.id }; drag = { dev: d.id, dx: w[0] - d.x, dh: -w[1] - d.h, id: e.pointerId, moved: false }; }
        if (svg.id === 'mb-cu') drag.cx = cuCentre();
        svg.setPointerCapture(e.pointerId); e.preventDefault(); update();
      });
      svg.addEventListener('pointermove', e => {
        if (!drag || e.pointerId !== drag.id) return;
        const w = toLocal(svg, e), snap = v => Math.round(v * 200) / 200;
        if (drag.head) { const was = hxOf(drag.head); setHx(drag.head, snap(w[0] - drag.dx)); if (hxOf(drag.head) === was) return; }
        else {
          const d = B.dev.find(x => x.id === drag.dev); if (!d) return;
          const nx = Math.max(MK.X0, Math.min(MK.X1, snap(w[0] - drag.dx))), nh = MK.DEVS[d.kind].sense ? Math.max(MK.HMIN, Math.min(MK.HMAX, snap(-w[1] - drag.dh))) : d.h;
          if (nx === d.x && nh === d.h) return; d.x = nx; d.h = nh;
        }
        drag.moved = true; soon();
      });
      const end = e => { if (!drag || e.pointerId !== drag.id) return; const moved = drag.moved; drag = null; if (moved) save(); update(); };
      svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
    });
  }
  function bindSide() {
    const s = $('#mb-side'), on = (id, fn) => { const b = s.querySelector('#' + id); if (b) b.onclick = fn; };
    s.querySelectorAll('[data-add]').forEach(b => b.onclick = () => addDev(b.dataset.add));
    s.querySelectorAll('[data-job]').forEach(b => b.onclick = () => setJob(b.dataset.job));
    s.querySelectorAll('[data-mv]').forEach(b => b.onclick = () => nudge(+b.dataset.mv, 0));
    s.querySelectorAll('[data-up]').forEach(b => b.onclick = () => nudge(0, +b.dataset.up));
    s.querySelectorAll('[data-hmv]').forEach(b => b.onclick = () => { if (b.dataset.h) sel = { k: 'head', h: +b.dataset.h }; nudge(+b.dataset.hmv, 0); });
    s.querySelectorAll('[data-sel-head]').forEach(b => b.onclick = () => { if (play) stopPlay(); sel = { k: 'head' }; update(); });
    s.querySelectorAll('[data-swap]').forEach(b => b.onclick = () => { const d = dev(); if (d) edit(() => { d.kind = b.dataset.swap; }); });
    s.querySelectorAll('[data-watch]').forEach(b => b.onclick = () => startPlay(+b.dataset.watch));
    on('mb-del', removeDev);
    on('mb-maker', () => { if (B.dev.length && !armed.maker) return arm('maker'); armed.maker = false; const m = B.head.m; edit(() => { B = MK.makerBuild(T, m); sel = null; }); });
    s.querySelectorAll('[data-model]').forEach(b => b.onclick = () => { const id = b.dataset.model; if (MK.headOf(B).id === id) return; edit(() => { if (id === MK.MODELS[T][0].id) delete B.head.m; else B.head.m = id; }); });
    on('mb-clear', () => { if (!armed.clear) return arm('clear'); armed.clear = false; edit(() => { B.dev = []; sel = null; }); });
    on('mb-uninst', () => { if (!armed.uninst) return arm('uninst'); armed.uninst = false; uninstall(); });
  }
  // Keys while the builder is open: arrows move the picked part (Shift: 5 cm steps; up and down set a sensor's height),
  // Delete takes it off, Escape lets go of it and then closes, T tests, space pauses a replay
  function key(e) {
    if (/INPUT|SELECT|TEXTAREA/.test((document.activeElement || {}).tagName || '')) { if (e.key === 'Escape') document.activeElement.blur(); return; }
    const big = e.shiftKey;
    const mv = { ArrowLeft: [-(big ? 0.05 : 0.005), 0], ArrowRight: [big ? 0.05 : 0.005, 0], ArrowUp: [0, big ? 0.05 : 0.01], ArrowDown: [0, -(big ? 0.05 : 0.01)] }[e.key];
    if (mv && sel) { e.preventDefault(); nudge(...mv); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && dev()) { e.preventDefault(); removeDev(); return; }
    if (e.key === ' ' && play) { e.preventDefault(); if (play.t >= play.run.seconds) play.t = 0; play.on = !play.on; play.prev = performance.now(); return; }
    if ((e.key === 't' || e.key === 'T') && !e.ctrlKey && !e.metaKey) { test(); return; }
    if (e.key === 'Escape') { if (play) { stopPlay(); update(); } else if (sel) { sel = null; update(); } else close(); }
  }

  P.machineBuilder = { open, close, isOpen, key, state: () => ({ type: T, build: B, sel, last, testing, play: play ? { on: play.on, t: play.t, run: play.run.name } : null }) };
})(window);
