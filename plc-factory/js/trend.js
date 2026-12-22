/* PLC Factory - the terminal's Trends tab (step 5, part 5).
 *  - Test timeline: every signal of the last work order test, scan by scan (recorded by trace.js), with the failed check
 *    marked. Tap a moment to move the cursor: the values at that moment show by the names, and the ladder below shows
 *    the tested program exactly as the PLC solved it on that scan (a replay, trace.plcAt).
 *  - Live trend: up to 8 pens (tags) of the connected machine's PLC, sampled every scan while it runs, last 60 s.
 * main.js calls init() once, connect(m) when the terminal connects to a machine, setTest() after a test, sample(m)
 * after every scan of the connected machine, and tick() ten times a second while the terminal is open.
 */
(function (root) {
  'use strict';
  const P = root.PLCF;
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const MAX_PENS = 8, KEEP = 6000, CAP = 12000; // live trend: 60 s of scans kept (the buffer is twice that, shifted now and then)
  const AX = 20, HH = 17, MIN_SPAN = 12;          // axis height, group header height, narrowest window (scans)
  const GROUPS = { in: 'Inputs (Local:1)', out: 'Outputs (Local:2)', ana: 'Analog: raw mA (Local:3), scaled REAL tags, analog out (Local:4)', drv: 'Drives on EtherNet/IP (their module-defined tags)', hs: 'Handshakes over EtherNet/IP (produced and consumed tags)', tag: 'Program tags' };
  const rowH = s => s.kind === 'bool' ? 22 : s.kind === 'num' ? 36 : 28;
  const colorOf = s => s.kind === 'bool' ? '#36d070' : s.kind === 'timer' ? '#4d8fe8' : s.kind === 'counter' ? '#ffab2e'
    : /^IR:/.test(s.id) ? '#c792ea' : /^O:1\./.test(s.id) ? '#ff8a65' : /^I:1\./.test(s.id) ? '#ffd23f' : '#7fd8ff';
  const secs = a => (a / 100).toFixed(2) + ' s';

  // ---------- Chart: one row per signal over time, on one canvas ----------
  // rows: [{ id, name, kind, unit, v, d, pre, min, max, range, first, group }]. Sample a (absolute) is v[a - base].
  class Chart {
    constructor(wrap, o) {
      this.wrap = wrap; this.o = o || {};
      this.cv = document.createElement('canvas'); this.cv.className = 'tr-cv'; wrap.appendChild(this.cv);
      this.ctx = this.cv.getContext('2d');
      this.rows = []; this.items = []; this.n = 0; this.base = 0; this.w0 = 0; this.w1 = 100; this.cursor = -1;
      this.fail = null; this.marks = []; this.sel = null; this.pinned = new Set(); this.LW = 160; this.PX = 164; this.PW = 100;
      this.ptr = new Map(); this.pinch = null; this.raf = 0;
      const cv = this.cv, pos = e => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
      cv.addEventListener('pointerdown', e => {
        const { x, y } = pos(e);
        if (x < this.LW) {
          if (this.o.pins === false) return;
          const it = this.itemAt(y);
          if (it && it.s) { if (x < 24 && this.o.onPin) this.o.onPin(it.s); else if (this.o.onSelect) this.o.onSelect(it.s); }
          return;
        }
        if (y < AX && this.o.onAxis) { this.o.onAxis(this.aOf(x)); }
        try { cv.setPointerCapture(e.pointerId); } catch (er) { /* fine */ }
        this.ptr.set(e.pointerId, { x, x0: x, w0: this.w0, w1: this.w1, moved: false });
        if (this.ptr.size === 2) { const [a, b] = [...this.ptr.values()]; this.pinch = { d0: Math.max(20, Math.abs(a.x - b.x)), mid: this.aOf((a.x + b.x) / 2), w0: this.w0, w1: this.w1 }; }
      });
      cv.addEventListener('pointermove', e => {
        const p = this.ptr.get(e.pointerId); if (!p) return;
        p.x = pos(e).x;
        if (this.pinch && this.ptr.size === 2) {
          const [a, b] = [...this.ptr.values()], k = Math.max(20, Math.abs(a.x - b.x)) / this.pinch.d0, pc = this.pinch;
          const span = (pc.w1 - pc.w0) / k, f = (pc.mid - pc.w0) / (pc.w1 - pc.w0);
          this.setWin(pc.mid - f * span, pc.mid + (1 - f) * span); a.moved = b.moved = true; return;
        }
        const dx = p.x - p.x0;
        if (!p.moved && Math.abs(dx) > 6) p.moved = true;
        if (p.moved) { const spp = (p.w1 - p.w0) / this.PW; this.setWin(p.w0 - dx * spp, p.w1 - dx * spp); if (this.o.onPan) this.o.onPan(); }
      });
      const up = e => {
        const p = this.ptr.get(e.pointerId); if (!p) return;
        this.ptr.delete(e.pointerId);
        if (e.type === 'pointerup' && !p.moved && !this.pinch && this.o.onCursor) this.o.onCursor(this.aOf(p.x));
        if (!this.ptr.size) this.pinch = null;
      };
      cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
      cv.addEventListener('wheel', e => {
        const x = pos(e).x; if (x < this.LW) return;
        if (e.ctrlKey || e.metaKey) { e.preventDefault(); this.zoom(e.deltaY > 0 ? 1.25 : 0.8, this.aOf(x)); }
        else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) { e.preventDefault(); const spp = (this.w1 - this.w0) / this.PW, d = (e.deltaX || e.deltaY) * spp; this.setWin(this.w0 + d, this.w1 + d); if (this.o.onPan) this.o.onPan(); }
      }, { passive: false });
      if (root.ResizeObserver) new ResizeObserver(() => this.redraw()).observe(wrap);
    }
    set(rows, n, base, keepWin) {
      this.rows = rows; this.n = n; this.base = base || 0;
      this.items = []; let g = null;
      for (const s of rows) { if (s.group !== g && this.o.headers !== false) { g = s.group; this.items.push({ hdr: GROUPS[g] || g }); } this.items.push({ s }); }
      if (!keepWin) this.fit();
    }
    lo() { return this.base; } hi() { return this.base + this.n; }
    fit() { this.w0 = this.lo(); this.w1 = Math.max(this.lo() + MIN_SPAN, this.hi()); this.redraw(); }
    setWin(a, b) {
      let span = Math.max(MIN_SPAN, b - a); const full = Math.max(MIN_SPAN, this.hi() - this.lo());
      if (span > full) span = full;
      a = Math.max(this.lo(), Math.min(a, this.hi() - span));
      this.w0 = a; this.w1 = a + span; this.redraw();
      if (this.o.onWindow) this.o.onWindow();
    }
    zoom(f, at) { if (at === undefined) at = this.cursor >= 0 ? this.cursor + 0.5 : (this.w0 + this.w1) / 2; const fr = (at - this.w0) / (this.w1 - this.w0), span = (this.w1 - this.w0) * f; this.setWin(at - fr * span, at - fr * span + span); }
    // keep sample a in view (stepping, scrubbing on the time bar)
    show(a) { const span = this.w1 - this.w0; if (a < this.w0 || a + 1 > this.w1) this.setWin(a - span / 2, a + span / 2); }
    xOf(a) { return this.PX + (a - this.w0) / (this.w1 - this.w0) * this.PW; }
    aOf(x) { return Math.max(this.lo(), Math.min(this.hi() - 1, Math.floor(this.w0 + (x - this.PX) / this.PW * (this.w1 - this.w0)))); }
    itemAt(y) { return this.items.find(it => y >= it.y && y < it.y + it.h); }
    redraw() { if (this.raf) return; this.raf = requestAnimationFrame(() => { this.raf = 0; this.draw(); }); }
    draw() {
      const W = this.wrap.clientWidth; if (!W) return;
      let H = AX; for (const it of this.items) { it.y = H; it.h = it.hdr ? HH : rowH(it.s); H += it.h; } H += 6;
      const cv = this.cv, ctx = this.ctx;
      let dpr = Math.min(2, root.devicePixelRatio || 1); while (dpr > 1 && W * H * dpr * dpr > 6e6) dpr = Math.max(1, dpr - 0.5);
      const cw = Math.round(W * dpr), ch = Math.round(H * dpr);
      if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; cv.style.width = W + 'px'; cv.style.height = H + 'px'; }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const LW = this.LW = Math.round(Math.min(240, Math.max(150, W * 0.3))), PX = this.PX = LW + 6, PW = this.PW = Math.max(40, W - PX - 8);
      ctx.fillStyle = '#0f1418'; ctx.fillRect(0, 0, W, H);
      this.drawAxis(W, H);
      ctx.textBaseline = 'middle';
      for (const it of this.items) {
        if (it.hdr) {
          ctx.fillStyle = '#151c22'; ctx.fillRect(0, it.y, W, it.h);
          ctx.fillStyle = '#9fb0bd'; ctx.font = '600 11px Barlow, sans-serif'; ctx.textAlign = 'left';
          ctx.fillText(it.hdr.toUpperCase(), 8, it.y + it.h / 2 + 1);
          continue;
        }
        const s = it.s, y = it.y, h = it.h, selRow = this.sel === s.id;
        if (selRow) { ctx.fillStyle = '#ffd23f18'; ctx.fillRect(0, y, W, h); }
        ctx.strokeStyle = '#222c34'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, y + h - 0.5); ctx.lineTo(W, y + h - 0.5); ctx.stroke();
        // label: pin, name, value at the cursor (or the newest value)
        const pin = this.pinned.has(s.id), nx = this.o.pins === false ? 8 : 24;
        if (this.o.pins !== false) { ctx.fillStyle = pin ? '#ffd23f' : '#6b7b87'; ctx.font = '15px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(pin ? '\u25C9' : '\u25CB', 12, y + h / 2 + 1); }
        ctx.textAlign = 'left'; ctx.font = '700 12.5px Barlow, sans-serif'; ctx.fillStyle = selRow ? '#ffd23f' : '#e9eef2';
        const at = this.cursor >= 0 ? this.cursor : this.hi() - 1, val = at >= this.lo() && at >= (s.first || 0) ? valueText(s, at - this.base) : '';
        ctx.font = '12px ui-monospace, monospace'; const vw = Math.min(LW * 0.45, ctx.measureText(val).width);
        ctx.font = '700 12.5px Barlow, sans-serif'; ctx.fillText(clip(ctx, s.name, LW - nx - 6 - vw - 8), nx, y + h / 2 + 1);
        ctx.font = '12px ui-monospace, monospace'; ctx.textAlign = 'right';
        ctx.fillStyle = s.kind === 'bool' ? (val === '1' ? '#36d070' : '#7d8b96') : colorOf(s);
        ctx.fillText(clip(ctx, val, LW * 0.45), LW - 2, y + h / 2 + 1);
        ctx.save(); ctx.beginPath(); ctx.rect(PX, y, PW, h); ctx.clip();
        this.plotRow(s, y, h);
        ctx.restore();
      }
      // separator between the names and the chart
      ctx.strokeStyle = '#33404b'; ctx.beginPath(); ctx.moveTo(LW + 2.5, AX); ctx.lineTo(LW + 2.5, H); ctx.stroke();
      // the failed check, step marks and the cursor, on top
      ctx.save(); ctx.beginPath(); ctx.rect(PX, 0, PW, H); ctx.clip();
      for (const k of this.marks) { const x = this.xOf(k.i + 0.5); ctx.strokeStyle = k.pass ? '#36d07088' : '#ef4a3f'; ctx.lineWidth = 1; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(x, AX); ctx.lineTo(x, H); ctx.stroke(); ctx.setLineDash([]); }
      if (this.fail) { const x = this.xOf(this.fail.i + 0.5); ctx.strokeStyle = '#ef4a3f'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, AX - 4); ctx.lineTo(x, H); ctx.stroke(); }
      if (this.cursor >= 0) { const x = this.xOf(this.cursor + 0.5); ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x, AX - 4); ctx.lineTo(x, H); ctx.stroke(); }
      ctx.restore();
      if (this.o.after) this.o.after();
    }
    drawAxis(W) {
      const ctx = this.ctx, span = (this.w1 - this.w0) / 100, want = Math.max(2, this.PW / 90);
      const step = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300].find(x => span / x <= want) || 600;
      ctx.fillStyle = '#151c22'; ctx.fillRect(0, 0, W, AX);
      ctx.font = '11px ui-monospace, monospace'; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
      const lab = this.o.tlabel || (a => (a / 100).toFixed(step < 0.1 ? 2 : step < 1 ? 1 : 0));
      const off = this.o.toff ? this.o.toff() : 0; // live trend: labels count back from now
      const t0 = Math.ceil((this.w0 - off) / 100 / step - 1e-9) * step;
      for (let t = t0; (t * 100 + off) <= this.w1 + 1e-6; t += step) {
        const a = Math.round(t * 100) + off, x = this.xOf(a);
        if (x < this.PX - 1 || x > this.PX + this.PW + 1) continue;
        ctx.strokeStyle = '#2a353e'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(Math.round(x) + 0.5, AX - 5); ctx.lineTo(Math.round(x) + 0.5, AX); ctx.stroke();
        ctx.fillStyle = '#8fa0ad'; ctx.fillText(lab(a, step), Math.max(this.PX + 14, Math.min(this.PX + this.PW - 14, x)), 8);
      }
      // a fine grid of scans when zoomed in far enough to see single scans
      if ((this.w1 - this.w0) <= this.PW / 6) {
        ctx.strokeStyle = '#ffffff0c';
        for (let a = Math.ceil(this.w0); a <= this.w1; a++) { const x = Math.round(this.xOf(a)) + 0.5; ctx.beginPath(); ctx.moveTo(x, AX); ctx.lineTo(x, 4000); ctx.stroke(); }
      }
      if (this.fail) { const x = this.xOf(this.fail.i + 0.5); if (x >= this.PX && x <= this.PX + this.PW) { ctx.fillStyle = '#ef4a3f'; ctx.beginPath(); ctx.moveTo(x - 6, 0); ctx.lineTo(x + 6, 0); ctx.lineTo(x, 9); ctx.fill(); } }
    }
    plotRow(s, y, h) {
      const ctx = this.ctx, PW = this.PW, PX = this.PX, base = this.base, end = this.hi(), first = Math.max(s.first || 0, base);
      const spp = (this.w1 - this.w0) / PW, top = y + 3, bot = y + h - 3, hh = bot - top, col = colorOf(s);
      let lo = 0, hi = 1;
      if (s.kind === 'timer') { hi = Math.max(1, s.pre || 0, s.max || 0); }
      else if (s.kind === 'counter') { lo = Math.min(0, s.min || 0); hi = Math.max(lo + 1, s.pre || 0, s.max || 0); }
      else if (s.kind === 'num') {
        let mn = s.min, mx = s.max;
        if (s.auto) { mn = Infinity; mx = -Infinity; const a = Math.max(first, Math.floor(this.w0)), b = Math.min(end, Math.ceil(this.w1)); for (let k = a; k < b; k++) { const v = s.v[k - base]; if (v < mn) mn = v; if (v > mx) mx = v; } if (mn === Infinity) { mn = 0; mx = 1; } }
        lo = mn; hi = mx;
        if (s.range) { lo = Math.min(lo, s.range[0]); hi = Math.max(hi, s.range[1]); }
        if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
      }
      const Y = v => bot - (Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo) * hh;
      if (s.kind !== 'bool') { ctx.strokeStyle = '#ffffff10'; ctx.beginPath(); ctx.moveTo(PX, Math.round(Y(lo)) + 0.5); ctx.lineTo(PX + PW, Math.round(Y(lo)) + 0.5); ctx.stroke(); }
      let run = -1, prev = null;
      const flushRun = px => { if (run >= 0) { ctx.fillStyle = col + 'c0'; ctx.fillRect(PX + run, top + 1, px - run, hh - 1); ctx.fillStyle = col; ctx.fillRect(PX + run, top, px - run, 1.5); run = -1; } };
      for (let px = 0; px <= PW; px++) {
        let a = Math.floor(this.w0 + px * spp), b = Math.floor(this.w0 + (px + 1) * spp); if (b <= a) b = a + 1;
        a = Math.max(a, first); b = Math.min(b, end);
        if (px === PW || a >= b) { if (s.kind === 'bool') flushRun(px); prev = null; continue; }
        let mn = Infinity, mx = -Infinity, on = 0, dn = 0, fst = s.v[a - base], lst = fst;
        for (let k = a; k < b; k++) { const v = s.v[k - base]; if (v < mn) mn = v; if (v > mx) mx = v; if (v) on = 1; if (s.d && s.d[k - base]) dn = 1; lst = v; }
        if (s.kind === 'bool') {
          if (on && run < 0) run = px; if (!on) flushRun(px);
          if (!on || mn === 0) { ctx.fillStyle = '#5b6b77'; ctx.fillRect(PX + px, bot - 1, 1, 1.5); }
        } else if (s.kind === 'timer' || s.kind === 'counter') {
          const yt = Y(mx);
          ctx.fillStyle = dn ? col + 'e6' : col + '55'; ctx.fillRect(PX + px, yt, 1, Math.max(0, bot - yt));
          ctx.fillStyle = col; ctx.fillRect(PX + px, yt - 0.5, 1, 1.5);
        } else {
          let y1 = Y(mx), y2 = Y(mn);
          if (prev !== null) { const yp = Y(prev); y1 = Math.min(y1, yp); y2 = Math.max(y2, yp); }
          ctx.fillStyle = col; ctx.fillRect(PX + px, y1 - 0.75, 1, Math.max(1.5, y2 - y1 + 0.75));
        }
        prev = lst; void fst;
      }
    }
  }
  function clip(ctx, t, w) { t = String(t); if (ctx.measureText(t).width <= w) return t; while (t.length > 1 && ctx.measureText(t + '…').width > w) t = t.slice(0, -1); return t + '…'; }
  function valueText(s, i) {
    if (i < 0 || i >= s.v.length) return '';
    if (P.trace) return P.trace.valueText(s, i);
    return String(s.v[i]);
  }

  // ---------- Time bar: the whole test, the part the chart shows, the failure and the cursor. Drag to scrub. ----------
  class Bar {
    constructor(host, o) {
      this.o = o; this.cv = document.createElement('canvas'); this.cv.className = 'tr-bar'; host.appendChild(this.cv); this.ctx = this.cv.getContext('2d');
      this.n = 0; this.w0 = 0; this.w1 = 0; this.cursor = -1; this.fail = null; this.marks = []; this.drag = false;
      const at = e => { const r = this.cv.getBoundingClientRect(); return Math.max(0, Math.min(this.n - 1, Math.floor((e.clientX - r.left - 6) / Math.max(1, r.width - 12) * this.n))); };
      this.cv.addEventListener('pointerdown', e => { this.drag = true; try { this.cv.setPointerCapture(e.pointerId); } catch (er) { /* fine */ } this.o.onScrub(at(e)); });
      this.cv.addEventListener('pointermove', e => { if (this.drag) this.o.onScrub(at(e)); });
      ['pointerup', 'pointercancel'].forEach(ev => this.cv.addEventListener(ev, () => { this.drag = false; }));
    }
    draw() {
      const W = this.cv.clientWidth, H = 22; if (!W || !this.n) return;
      const dpr = Math.min(2, root.devicePixelRatio || 1), ctx = this.ctx;
      if (this.cv.width !== Math.round(W * dpr)) { this.cv.width = Math.round(W * dpr); this.cv.height = Math.round(H * dpr); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const X = a => 6 + a / this.n * (W - 12);
      ctx.fillStyle = '#0f1418'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#232d35'; ctx.fillRect(6, 8, W - 12, 6);
      ctx.fillStyle = '#4d8fe855'; ctx.strokeStyle = '#4d8fe8'; ctx.lineWidth = 1;
      const a = X(this.w0), b = Math.max(a + 3, X(this.w1)); ctx.fillRect(a, 3, b - a, 16); ctx.strokeRect(a + 0.5, 3.5, b - a - 1, 15);
      for (const k of this.marks) { ctx.fillStyle = k.pass ? '#36d070' : '#ef4a3f'; ctx.fillRect(X(k.i + 0.5) - 1, 5, 2, 12); }
      if (this.fail) { const x = X(this.fail.i + 0.5); ctx.fillStyle = '#ef4a3f'; ctx.fillRect(x - 1.5, 1, 3, 20); }
      if (this.cursor >= 0) { const x = X(this.cursor + 0.5); ctx.fillStyle = '#ffd23f'; ctx.beginPath(); ctx.moveTo(x - 6, 0); ctx.lineTo(x + 6, 0); ctx.lineTo(x, 8); ctx.fill(); ctx.fillRect(x - 1, 0, 2, 22); }
    }
  }

  // ---------- The tab ----------
  let ctx = null, pane = null, view = 'test';
  const T = { trace: null, info: null, run: 0, cursor: -1, hideFlat: false, sel: null, chart: null, bar: null, lad: null, ladRaf: 0 };
  const L = { m: null, pens: [], w: 0, tot: 0, span: 3000, held: null, chart: null, cursor: -1 };

  function init(c) {
    ctx = c; pane = document.getElementById('pane-trends'); if (!pane) return;
    pane.innerHTML = `
      <div class="tr-seg" role="tablist" aria-label="Trends"><button data-tv="test" aria-selected="true">Test timeline</button><button data-tv="live" aria-selected="false">Live trend</button></div>
      <div id="tr-test"></div>
      <div id="tr-live" hidden>
        <div class="tr-head"><div class="tr-ctl"><b id="tr-lname"></b><span class="tr-grp" role="group" aria-label="Time span"><button data-span="1000">10 s</button><button data-span="3000">30 s</button><button data-span="6000">60 s</button></span>
          <button id="tr-hold">Hold</button><button id="tr-lclear" class="ghost">Clear</button><span class="tr-t" id="tr-lt"></span></div></div>
        <div id="tr-pens" class="tr-pens"></div>
        <div class="tr-chart" id="tr-lchart"></div>
        <p class="help" id="tr-lhelp"></p>
        <h3>Add pens</h3><p class="help">A pen is one tag on the trend, like in a Studio 5000 trend. Up to ${MAX_PENS}. The ◉ on a test timeline row pins it here too.</p>
        <div id="tr-pick" class="tr-pick"></div>
      </div>`;
    pane.querySelectorAll('[data-tv]').forEach(b => b.onclick = () => setView(b.dataset.tv));
    // keyboard on a PC: left and right arrows step one scan (with Shift 0.1 s) through the test timeline
    document.addEventListener('keydown', e => {
      if (!isShown() || view !== 'test' || !T.chart || /^(INPUT|SELECT|TEXTAREA)$/.test((e.target && e.target.tagName) || '')) return;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); setCursor(T.cursor + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 1), true); }
    });
    // live trend controls
    pane.querySelectorAll('[data-span]').forEach(b => b.onclick = () => { L.span = +b.dataset.span; if (L.held) L.chart.setWin(L.chart.hi() - L.span, L.chart.hi()); drawLive(true); });
    pane.querySelector('#tr-hold').onclick = () => hold(!L.held);
    pane.querySelector('#tr-lclear').onclick = () => { resetLive(); drawLive(true); };
    L.chart = new Chart(pane.querySelector('#tr-lchart'), {
      headers: false, pins: false, toff: () => L.held ? L.held.tot : L.tot,
      tlabel: (a) => { const t = (a - (L.held ? L.held.tot : L.tot)) / 100; return Math.abs(t) < 1e-6 ? 'now' : (Math.round(t * 100) / 100) + ' s'; },
      onCursor: a => { if (!L.held) hold(true); L.cursor = a; L.chart.cursor = a; L.chart.redraw(); liveTime(); },
      onPan: () => { if (!L.held) hold(true); }
    });
    buildTest();
  }
  function setView(v) {
    view = v;
    pane.querySelectorAll('[data-tv]').forEach(b => b.setAttribute('aria-selected', b.dataset.tv === v));
    pane.querySelector('#tr-test').hidden = v !== 'test'; pane.querySelector('#tr-live').hidden = v !== 'live';
    if (v === 'live') { renderPens(); drawLive(true); } else if (T.chart) { T.chart.redraw(); T.bar.draw(); }
  }
  // the Trends tab became visible (canvases need a size to draw)
  function shown() { if (view === 'live') { renderPens(); drawLive(true); } else if (T.chart) { T.chart.redraw(); T.bar.draw(); } }
  const isShown = () => pane && !pane.hidden && document.body.classList.contains('term');

  // ----- test timeline -----
  function setTest(trace, info) {
    T.trace = trace || null; T.info = info || null; T.sel = null;
    if (!T.trace || !T.trace.runs.length) { buildTest(); return; }
    // open on the run that failed (the last one recorded), at the failure
    T.run = T.trace.runs.length - 1;
    const run = T.trace.runs[T.run];
    T.cursor = run.fail ? run.fail.i : Math.max(0, run.n - 1);
    buildTest();
  }
  function openTest(trace, info) { if (trace && trace !== T.trace) setTest(trace, info); if (ctx && ctx.showTab) ctx.showTab('trends'); setView('test'); }
  function buildTest() {
    const box = pane && pane.querySelector('#tr-test'); if (!box) return;
    const tr = T.trace, m = ctx && ctx.active ? ctx.active() : null;
    if (!tr || !tr.runs.length) {
      box.innerHTML = `<p class="help pad">Run a work order test (Work orders tab, <b>Download and test</b>) and its timeline shows here: every input, output, tag, timer and analog value, scan by scan, with the failed check marked in red. Tap any moment to see the ladder as it was then.</p>`;
      T.chart = T.bar = T.lad = null; return;
    }
    const run = tr.runs[T.run], info = T.info || {};
    const f = run.fail, multi = tr.runs.length > 1;
    const how = f ? (f.how === 'broke' ? `Went wrong at ${secs(f.i)}` : f.how === 'step' ? `Failed at ${secs(f.i)}` : `Checked at the end of the run (${secs(run.n)})`) : '';
    box.innerHTML = `
      <div class="tr-title"><b>${esc(info.num || '')}</b> ${esc(info.title || '')} <span class="${info.pass ? 'y' : 'n'}">${info.pass ? 'passed' : 'failed'}</span></div>
      ${multi ? `<div class="tr-runs" role="group" aria-label="Test runs">${tr.runs.map((r, i) => `<button data-run="${i}" class="${i === T.run ? 'on' : ''} ${r.fail ? 'bad' : 'good'}">${r.fail ? '✗' : '✓'} Run ${i + 1}${r.name ? ': ' + esc(r.name) : ''}</button>`).join('')}</div>` : ''}
      ${f ? `<div class="tr-fail"><span class="x">✗</span> <b>${esc(how)}:</b> ${esc(X(f.text))} <button class="link" data-a="fail">Go there</button></div>`
        : `<div class="tr-ok"><span class="y">✓</span> Every check in this run passed.</div>`}
      <div class="tr-head">
        <div class="tr-barbox"></div>
        <div class="tr-ctl">
          <span class="tr-t"><b id="tr-time"></b> <small id="tr-scan"></small></span>
          <span class="tr-grp" role="group" aria-label="Step through time"><button data-a="-10" title="Back 0.1 s (10 scans)" aria-label="Back 0.1 s">◀◀<span class="lg"> 0.1 s</span></button><button data-a="-1" title="Back one scan" aria-label="Back one scan">◀<span class="lg"> scan</span></button><button data-a="1" title="Forward one scan" aria-label="Forward one scan"><span class="lg">scan </span>▶</button><button data-a="10" title="Forward 0.1 s (10 scans)" aria-label="Forward 0.1 s"><span class="lg">0.1 s </span>▶▶</button></span>
          <span class="tr-grp" role="group" aria-label="Zoom"><button data-a="out" aria-label="Zoom out">−</button><button data-a="in" aria-label="Zoom in">+</button><button data-a="fit">Fit</button></span>
          <button data-a="flat" class="${T.hideFlat ? 'on' : ''}" title="Hide the signals that stayed the same for the whole run">${T.hideFlat ? 'Show all rows' : 'Hide unchanged rows'}</button>
          <span class="tr-grp"><button data-a="up" title="Back to the chart">Chart ↑</button><button data-a="lad" title="The ladder at this moment">Ladder ↓</button></span>
        </div>
      </div>
      <div class="tr-chart" id="tr-tchart"></div>
      <div class="tr-info" id="tr-info"></div>
      <h3 id="tr-ladh"></h3>
      <p class="help">The program as it was tested, solved on that scan: green is power flow and TRUE instructions, the numbers are the values the PLC had then. It is a replay, so it is exact. Step through the scans with the buttons above.</p>
      <div class="tr-lad" id="tr-lad"></div>`;
    T.bar = new Bar(box.querySelector('.tr-barbox'), { onScrub: a => setCursor(a, true) });
    T.chart = new Chart(box.querySelector('#tr-tchart'), {
      onCursor: a => setCursor(a), onWindow: () => T.bar && (syncBar(), T.bar.draw()),
      onPin: s => { togglePen(s.id); }, onSelect: s => select(s.id), onAxis: a => setCursor(a)
    });
    T.lad = P.LadderView ? new P.LadderView(box.querySelector('#tr-lad')) : null;
    if (T.lad) {
      T.lad.show(run.program);
      if (f && f.addr) run.program.rungs.forEach((r, i) => { if (r.out && r.out.addr === f.addr) { const el = T.lad.rungEl(i); if (el) el.classList.add('failrung'); } });
    }
    box.querySelectorAll('[data-run]').forEach(b => b.onclick = () => { T.run = +b.dataset.run; const r = tr.runs[T.run]; T.cursor = r.fail ? r.fail.i : r.n - 1; buildTest(); });
    box.querySelectorAll('[data-a]').forEach(b => b.onclick = () => act(b.dataset.a));
    fillChart(false);
    setCursor(T.cursor, true);
    if (T.sel) select(T.sel, true);
  }
  function fillChart(keep) {
    const run = T.trace.runs[T.run], ch = T.chart;
    const rows = run.sigs.filter(s => !T.hideFlat || s.changed || s.id === T.sel || (run.fail && s.id === run.fail.addr));
    ch.pinned = new Set(L.pens.map(p => p.id));
    ch.sel = T.sel; ch.fail = run.fail; ch.marks = run.marks || [];
    ch.set(rows, run.n, 0, keep);
    T.bar.n = run.n; T.bar.fail = run.fail; T.bar.marks = run.marks || [];
    syncBar(); T.bar.draw();
  }
  function syncBar() { if (!T.bar || !T.chart) return; T.bar.w0 = T.chart.w0; T.bar.w1 = T.chart.w1; T.bar.cursor = T.cursor; }
  function act(a) {
    const run = T.trace.runs[T.run], ch = T.chart;
    if (a === 'fail' && run.fail) { setCursor(run.fail.i, true); const span = Math.min(run.n, Math.max(200, (ch.w1 - ch.w0) / 4)); ch.setWin(run.fail.i - span * 0.7, run.fail.i + span * 0.3); setCursor(run.fail.i, true); }
    else if (/^-?\d+$/.test(a)) setCursor(T.cursor + (+a), true);
    else if (a === 'in') ch.zoom(0.5);
    else if (a === 'out') ch.zoom(2);
    else if (a === 'fit') ch.fit();
    else if (a === 'flat') { T.hideFlat = !T.hideFlat; const b = pane.querySelector('[data-a="flat"]'); b.textContent = T.hideFlat ? 'Show all rows' : 'Hide unchanged rows'; b.classList.toggle('on', T.hideFlat); fillChart(true); }
    else if (a === 'lad') { const h = pane.querySelector('#tr-ladh'); if (h) h.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
    else if (a === 'up') { const c = pane.querySelector('#tr-tchart'); if (c) c.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
    syncBar(); if (T.bar) T.bar.draw();
  }
  function setCursor(a, keepInView) {
    const run = T.trace && T.trace.runs[T.run]; if (!run || !run.n) return;
    T.cursor = Math.max(0, Math.min(run.n - 1, Math.round(a)));
    T.chart.cursor = T.cursor; if (keepInView) T.chart.show(T.cursor);
    T.chart.redraw(); syncBar(); T.bar.draw();
    const tEl = pane.querySelector('#tr-time'), sEl = pane.querySelector('#tr-scan');
    if (tEl) tEl.textContent = secs(T.cursor);
    if (sEl) sEl.textContent = `scan ${(T.cursor + 1).toLocaleString()} of ${run.n.toLocaleString()}`;
    const h = pane.querySelector('#tr-ladh'); if (h) h.textContent = `Ladder at ${secs(T.cursor)} (scan ${(T.cursor + 1).toLocaleString()})`;
    if (T.lad && !T.ladRaf) T.ladRaf = requestAnimationFrame(() => { T.ladRaf = 0; const r = T.trace && T.trace.runs[T.run]; if (!r || !T.lad) return; const plc = P.trace.plcAt(r, T.cursor); if (plc) T.lad.live(plc, true); });
  }
  function select(id, quiet) {
    const run = T.trace.runs[T.run], s = run.sigs.find(x => x.id === id);
    T.sel = T.sel === id && !quiet ? null : id;
    if (T.chart) { T.chart.sel = T.sel; T.chart.redraw(); }
    const where = T.lad ? T.lad.markTag(T.sel) : [];
    const info = pane.querySelector('#tr-info'); if (!info) return;
    if (!T.sel || !s) { info.innerHTML = ''; return; }
    const al = P.logixAddr(s.id), pinned = L.pens.some(p => p.id === s.id);
    info.innerHTML = `<b>${esc(s.name)}</b>${al ? ` <small>${esc(al)}</small>` : ''}${s.desc ? ' ' + esc(X(s.desc)) : ''}
      ${where.length ? ` Used on ${where.map(i => `<button class="link" data-rung="${i}">rung ${i}</button>`).join(', ')} (outlined in the ladder below).` : ' No rung of this program uses it.'}
      <button data-pin="${esc(s.id)}">${pinned ? 'Remove from the live trend' : 'Add to the live trend'}</button>`;
    info.querySelectorAll('[data-rung]').forEach(b => b.onclick = () => { const el = T.lad && T.lad.rungEl(+b.dataset.rung); if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); } });
    const pb = info.querySelector('[data-pin]'); if (pb) pb.onclick = () => { togglePen(s.id); select(s.id, true); };
  }
  const X = t => P.lx && ctx && ctx.active ? P.lx.text(String(t || ''), ctx.active().io) : String(t || '');

  // ----- live trend -----
  function connect(m) {
    L.m = m; L.held = null; L.cursor = -1; resetLive();
    const ids = (ctx && ctx.pens ? ctx.pens(m) : []) || [];
    L.pens = []; for (const id of ids) addPen(id, true);
    if (pane) { renderPens(); setTest(null); }
  }
  function resetLive() { L.w = 0; L.tot = 0; for (const p of L.pens) { p.v.fill(0); p.d.fill(0); p.since = 0; } }
  function sigList(m) {
    m = m || L.m; if (!m || !P.trace) return [];
    const s = m.save || {}, rungs = ((s.draft && s.draft.rungs) || []).concat((s.plcProg && s.plcProg.rungs) || []);
    return P.trace.signals({ rungs }, P.lx ? P.lx.keyOfM(m) : '');
  }
  function addPen(id, quiet) {
    if (L.pens.some(p => p.id === id)) return true;
    if (L.pens.length >= MAX_PENS) { if (!quiet && ctx && ctx.toast) ctx.toast(`A trend holds up to ${MAX_PENS} pens. Remove one first.`, 'warn'); return false; }
    const s = sigList().find(x => x.id === id); if (!s) return false;
    const rd = /^O:0\/(\d+)$/.test(id) ? (n => p => p.out()[n])(+id.split('/')[1]) : P.trace.reader(id);
    L.pens.push(Object.assign({}, s, { rd, v: new Float32Array(CAP), d: new Uint8Array(CAP), since: L.tot, first: 0, auto: true }));
    return true;
  }
  function togglePen(id) {
    const i = L.pens.findIndex(p => p.id === id);
    if (i >= 0) L.pens.splice(i, 1); else if (!addPen(id)) return;
    if (ctx && ctx.setPens && L.m) ctx.setPens(L.m, L.pens.map(p => p.id));
    if (T.chart) { T.chart.pinned = new Set(L.pens.map(p => p.id)); T.chart.redraw(); }
    renderPens(); drawLive(true);
    if (ctx && ctx.toast) { const s = sigList().find(x => x.id === id); if (s) ctx.toast(i >= 0 ? `${s.name} removed from the live trend.` : `${s.name} added to the live trend (Trends tab, Live trend).`); }
  }
  // every scan of the connected machine's PLC
  function sample(m) {
    if (m !== L.m || !L.pens.length) return;
    if (L.w >= CAP) { for (const p of L.pens) { p.v.copyWithin(0, CAP - KEEP, CAP); p.d.copyWithin(0, CAP - KEEP, CAP); } L.w = KEEP; }
    const plc = m.plc, w = L.w;
    for (const p of L.pens) {
      const x = p.rd(plc);
      if (p.kind === 'bool') p.v[w] = x ? 1 : 0;
      else if (p.kind === 'timer' || p.kind === 'counter') { p.v[w] = x ? x.acc : 0; p.d[w] = x && x.dn ? 1 : 0; p.pre = x ? x.pre : 0; }
      else p.v[w] = +x || 0;
    }
    L.w++; L.tot++;
  }
  function hold(on) {
    if (on && !L.held) {
      const n = Math.min(L.w, L.tot), base = L.tot - n;
      L.held = { tot: L.tot, base, n, rows: L.pens.map(p => Object.assign({}, p, { v: p.v.slice(L.w - n, L.w), d: p.d.slice(L.w - n, L.w), first: Math.max(p.since, base) })) };
      L.chart.set(L.held.rows, n, base, true); L.chart.setWin(L.tot - L.span, L.tot);
    } else if (!on) { L.held = null; L.cursor = -1; L.chart.cursor = -1; }
    const b = pane.querySelector('#tr-hold'); b.textContent = L.held ? 'Run' : 'Hold'; b.classList.toggle('on', !!L.held);
    drawLive(true);
  }
  function liveTime() { const e = pane.querySelector('#tr-lt'); if (e) e.textContent = L.held && L.cursor >= 0 ? `${((L.cursor - L.held.tot) / 100).toFixed(2)} s` : ''; }
  function drawLive(force) {
    if (!pane || (!force && (view !== 'live' || !isShown()))) return;
    const nm = pane.querySelector('#tr-lname'); if (nm) nm.textContent = L.m ? `Live: ${L.m.short || L.m.name} PLC` : 'Live';
    pane.querySelectorAll('[data-span]').forEach(b => b.classList.toggle('on', +b.dataset.span === L.span));
    const help = pane.querySelector('#tr-lhelp'), wrap = pane.querySelector('#tr-lchart');
    if (!L.pens.length) { wrap.hidden = true; help.textContent = 'No pens yet. Add some below, then run the machine: the trend draws them as it runs.'; return; }
    wrap.hidden = false;
    help.textContent = L.held ? 'Held: tap the trend to read the values at a moment, drag to move. Run goes back to live.' : 'Tap the trend to hold it and read the values at that moment. Newest on the right.';
    if (!L.held) {
      const n = Math.min(L.w, L.tot), base = L.tot - n;
      for (const p of L.pens) p.first = Math.max(p.since, base);
      L.chart.set(L.pens, n, base, true);
      L.chart.w0 = L.tot - L.span; L.chart.w1 = L.tot; L.chart.cursor = -1;
      L.chart.draw();
    } else L.chart.redraw();
    liveTime();
  }
  function renderPens() {
    if (!pane) return;
    const box = pane.querySelector('#tr-pens'), pick = pane.querySelector('#tr-pick'), list = sigList(), on = new Set(L.pens.map(p => p.id));
    box.innerHTML = L.pens.length ? L.pens.map(p => `<button class="pen on" data-pen="${esc(p.id)}" title="Remove from the trend"><i style="background:${colorOf(p)}"></i>${esc(p.name)} ✕</button>`).join('') : '';
    let g = null;
    pick.innerHTML = list.map(s => { const h = s.group !== g ? `<div class="tr-pg">${esc(GROUPS[s.group] || s.group)}</div>` : ''; g = s.group; return h + `<button class="pen ${on.has(s.id) ? 'on' : ''}" data-pen="${esc(s.id)}">${esc(s.name)}</button>`; }).join('');
    pane.querySelectorAll('#tr-pens [data-pen], #tr-pick [data-pen]').forEach(b => b.onclick = () => togglePen(b.dataset.pen));
  }
  function tick() { if (view === 'live' && isShown() && !L.held) drawLive(); }

  root.PLCF = Object.assign(root.PLCF || {}, { trendUI: { init, connect, setTest, openTest, sample, tick, shown, setView, state: () => ({ T, L, view }), Chart } });
})(window);
