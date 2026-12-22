/* PLC Factory - step 6, Part 3: "Pipe it", the product piping planner. A top-down plan of the hall round your line:
 * put the product tank and the pump (and a floor drain if you want one) on the floor, run sanitary pipe between their
 * ports and the filler's product inlet (low along the floor, or high overhead), and add valves and instruments along
 * each pipe. The checks say what is wrong as you go. Test it runs the commissioning water test (piping.js) and shows
 * the pressure at the fill valve and each pump on its curve; Put it in service feeds your filler from it. The P&ID view
 * draws the same system the way a plant drawing does. The draft is saved in save.factory.pipes.product.draft
 * (see FORMAT.md, "Your piping (Part 3)").
 */
(function (root) {
  'use strict';
  const P = root.PLCF, PI = P.PIPE, F = P.FACTORY, G = () => P.game;
  if (!PI || !F) return;
  const H = F.HALL;
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const n3 = v => (Math.round(v * 1000) / 1000).toString();
  const clone = o => JSON.parse(JSON.stringify(o));
  const ov = (a, b) => a[0] < b[1] && b[0] < a[1] && a[2] < b[3] && b[2] < a[3];
  const el = document.createElement('div'); el.id = 'ppln'; el.hidden = true;
  el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Pipe the product');
  document.body.appendChild(el);
  const bar = document.createElement('div'); bar.id = 'pp-peek'; bar.hidden = true; document.body.appendChild(bar);
  let S = null, ctx = null, C = null, sel = null, drag = null, armed = {}, last = null, view = 'plan', conn = null, peek = false, queued = 0, testing = false, walkBack = false, vb = null, sideKey = '';
  const job = () => G().save.factory;
  const FULL = [H.x0 - 0.8, H.z0 - 0.8, H.x1 - H.x0 + 1.6, H.z1 - H.z0 + 1.6];
  const short = n => String(n).replace(/ \((sanitary|24 V, brass|double seat)\)$/, '').replace(/\s*\(.*\)$/, '');
  const pumpShort = m => { const d = PI.PUMPS[m]; return PI.PUMP_KINDS[d.kind] + ' ' + d.name.split(' ').pop(); };
  const sizeName = s => PI.SIZES[s].name;
  const PORT_NAME = { out: 'outlet', in: 'top inlet', suction: 'suction', discharge: 'discharge' };
  const HX_PORT = { in: 'drink inlet', out: 'drink outlet' };
  const portName = (kind, k) => kind === 'hx' ? HX_PORT[k] : kind === 'drain' ? 'drain' : PORT_NAME[k];

  // ---------- Open, close, look in 3D ----------
  function open() {
    const g = G(), f = job();
    if (!f) { if (P.factoryUI) P.factoryUI.open('job'); g.toast('First pick what your factory makes, on the job board.'); return; }
    const c = PI.ctxOf(f);
    if (!c) { g.toast(f.layout ? 'Your line has no filler to pipe the product to.' : 'Build your line first (Plan the line): the product piping runs to its filler.'); return; }
    ctx = c;
    S = clone(PI.draft(f) || PI.installed(f) || { v: 1, eq: [], runs: [] });
    sel = null; drag = null; armed = {}; conn = null; peek = false; view = 'plan'; last = null; sideKey = '';
    if (document.pointerLockElement) document.exitPointerLock();
    if (g.clearKeys) g.clearKeys();
    if (P.factoryUI && P.factoryUI.isOpen()) P.factoryUI.close();
    if (P.factoryPlan && P.factoryPlan.isOpen()) P.factoryPlan.close();
    if (P.machineBuilder && P.machineBuilder.isOpen()) P.machineBuilder.close();
    if (P.airPlan && P.airPlan.isOpen()) P.airPlan.close();
    if (P.sumpPlan && P.sumpPlan.isOpen()) P.sumpPlan.close();
    if (document.body.classList.contains('term') && g.closeTerm) g.closeTerm();
    walkBack = !!(g.scene && g.scene.mode === 'walk');
    C = PI.checks(S, ctx); vb = fitBox();
    el.hidden = false; document.body.classList.add('ppopen');
    el.innerHTML = shell(); bindShell(); vb = fitBox(); setVB(); update(); // fitted again now the plan has its size on screen
    const b = $('#pp-close'); if (b) b.focus();
  }
  function close() {
    if (el.hidden && bar.hidden) return;
    el.hidden = true; bar.hidden = true; peek = false; drag = null; conn = null;
    document.body.classList.remove('ppopen', 'pppeek');
    const g = G(), S3 = g.scene; if (S3 && S3.clearPipeDraft) S3.clearPipeDraft();
    if (walkBack && S3 && S3.mode === 'orbit') g.setMode('walk');
  }
  const isOpen = () => !el.hidden || !bar.hidden;
  const covers = () => !el.hidden; // the planner covers the whole screen, so the 3D view needs no drawing
  function look3D() {
    const g = G(), S3 = g.scene; if (!S3) return;
    peek = true; el.hidden = true; bar.hidden = false; document.body.classList.add('pppeek');
    const bad = C.checks.filter(c => !c.ok).length;
    bar.innerHTML = `<span>${C.ok ? 'Your piping passes every check.' : bad + ' check' + (bad > 1 ? 's' : '') + ' to fix. Red is in the way of something or out of reach.'} Low pipes run 45 cm up, high ones 2.7 m.</span><button id="pp-back" class="primary">Back to the plan</button>`;
    $('#pp-back').onclick = back;
    if (S3.mode !== 'orbit') g.setMode('orbit');
    if (S3.showPipeDraft) S3.showPipeDraft(S, ctx, C.bad);
    if (S3.pipeGoal) S3.goal = S3.pipeGoal(fitBox(), S3.pipeDraftFocus); else if (S3.hallGoal) S3.goal = S3.hallGoal();
  }
  function back() { peek = false; bar.hidden = true; el.hidden = false; document.body.classList.remove('pppeek'); const S3 = G().scene; if (S3 && S3.clearPipeDraft) S3.clearPipeDraft(); update(); }

  // ---------- The view box: round your system, with zoom and pan ----------
  function fitBox() {
    const xs = [], zs = [], z = F.zoneW(ctx.filler.q);
    xs.push(z[0], z[1], ctx.filler.x); zs.push(z[2], z[3], ctx.filler.z);
    for (const e of S.eq) { const r = PI.footprint(e); xs.push(r[0], r[1]); zs.push(r[2], r[3]); }
    const x0 = Math.min(...xs) - 3, x1 = Math.max(...xs) + 3, z0 = Math.min(...zs) - 3, z1 = Math.max(...zs) + 3;
    // no smaller than about 36 pixels a metre would show (20 x 13 m before the plan is on screen), so tags stay readable on a phone
    const svg = $('#pp-svg'), r = svg && svg.getBoundingClientRect(), pw = r && r.width > 50 ? r.width / 36 : 20, ph = r && r.height > 50 ? r.height / 36 : 13;
    const w = Math.max(Math.min(20, pw), x1 - x0), h = Math.max(Math.min(13, ph), z1 - z0);
    return clampVB([(x0 + x1) / 2 - w / 2, (z0 + z1) / 2 - h / 2, w, h]);
  }
  function clampVB(v) {
    const w = Math.min(FULL[2], Math.max(5, v[2])), h = Math.min(FULL[3], Math.max(3.5, v[3]));
    const x = Math.max(FULL[0], Math.min(FULL[0] + FULL[2] - w, v[0] + (v[2] - w) / 2)), y = Math.max(FULL[1], Math.min(FULL[1] + FULL[3] - h, v[1] + (v[3] - h) / 2));
    return [x, y, w, h];
  }
  function zoom(k, at) {
    const c = at || [vb[0] + vb[2] / 2, vb[1] + vb[3] / 2], fx = (c[0] - vb[0]) / vb[2], fz = (c[1] - vb[1]) / vb[3];
    const w = vb[2] * k, h = vb[3] * k;
    vb = clampVB([c[0] - fx * w, c[1] - fz * h, w, h]); setVB();
  }
  function setVB() { const s = $('#pp-svg'); if (s) s.setAttribute('viewBox', vb.map(n3).join(' ')); }

  // ---------- The plan (an SVG in world metres: x to the right, z down, the door at the bottom) ----------
  const R = (r, cls, extra) => `<rect x="${n3(r[0])}" y="${n3(r[2])}" width="${n3(r[1] - r[0])}" height="${n3(r[3] - r[2])}" class="${cls}"${extra || ''}/>`;
  const T = (x, z, t, cls, extra) => `<text x="${n3(x)}" y="${n3(z)}" class="${cls}"${extra || ''}>${esc(t)}</text>`;
  function staticSVG() {
    const o = [], c = H.comp, m = H.msb, B = H.build;
    o.push(R([H.x0, H.x1, H.z0, H.z1], 'fp-floor'));
    for (let x = Math.ceil(H.x0); x <= H.x1; x++) o.push(`<line x1="${x}" y1="${H.z0}" x2="${x}" y2="${H.z1}" class="${x % 5 ? 'fp-g1' : 'fp-g5'}"/>`);
    for (let z = Math.ceil(H.z0); z <= H.z1; z++) o.push(`<line x1="${H.x0}" y1="${z}" x2="${H.x1}" y2="${z}" class="${z % 5 ? 'fp-g1' : 'fp-g5'}"/>`);
    o.push(R([B.x0, B.x1, B.z0, B.z1], 'pp-area'));
    const d = H.door, rv = H.recv, sp = H.ship;
    o.push(`<path d="M${H.x0} ${H.z1} V${rv.z + rv.w / 2} M${H.x0} ${rv.z - rv.w / 2} V${H.z0} H${H.x1} V${sp.z - sp.w / 2} M${H.x1} ${sp.z + sp.w / 2} V${H.z1} H${d.x + d.w / 2} M${d.x - d.w / 2} ${H.z1} H${H.x0}" class="fp-wall"/>`);
    o.push(T(d.x, H.z1 + 0.65, 'Door', 'fp-lbl', ' text-anchor="middle"'));
    for (const ob of F.obstacles()) o.push(R(ob, 'fp-thing'));
    o.push(R([m.x0, m.x1, H.z0 + m.d, H.z0 + m.d + F.MSB.space], 'fp-keep'), T((m.x0 + m.x1) / 2, H.z0 + m.d + F.MSB.space + 0.9, 'MSB-1 (keep clear)', 'fp-lbl', ' text-anchor="middle"'));
    o.push(R([c.x0, c.x1, c.z0, c.z1], 'fp-room'), T((c.x0 + c.x1) / 2, (c.z0 + c.z1) / 2, 'Compressor room', 'fp-lbl', ' text-anchor="middle"'));
    o.push(R(F.DESK_BLOCK, 'fp-thing fp-desk'));
    // your line: machines and conveyors, greyed (they don't move here)
    const v = ctx.v, L = ctx.L;
    v.links.forEach(k => { if (k) o.push(`<path d="M${k.pts.map(p => n3(p[0]) + ' ' + n3(p[1])).join(' L')}" class="pp-belt"/>`); });
    L.m.forEach((q, i) => {
      if (!q) return;
      o.push(`<g class="pp-mach${i === ctx.filler.i ? ' fil' : ''}">${R(F.zoneW(q), 'pp-zone')}${R(F.rectW(q, [0, 5, -0.62, 0.62]), 'pp-body')}${R(F.rectW(q, [3.8, 5, 0.9, 2.15]), 'pp-panel')}${R(F.rectW(q, [2.13, 2.67, 2.15, 2.55]), 'pp-panel')}</g>`);
      const [cx, cz] = F.toW(q, 2.5, 0);
      o.push(T(cx, cz + 0.2, (i + 1) + ': ' + v.cat[i].name.replace(/^Bottle /, ''), 'pp-mname', ' text-anchor="middle"'));
    });
    return o.join('');
  }
  const used = () => { const u = {}; for (const r of S.runs) for (const k of ['a', 'b']) { const e = r[k]; if (e && e.eq) u[e.eq + '.' + e.port] = r.id; } return u; };
  function portsSVG() {
    const o = [], u = used(), can = k => conn && !u[k] && !(conn.from.eq && conn.from.eq + '.' + conn.from.port === k);
    for (const e of S.eq) for (const [k, l] of Object.entries(PI.portsLocal(e))) {
      const p = PI.local(e, l), key = e.id + '.' + k;
      if (!can(key) && !isSel('eq', e.id)) continue; // a port shows when its tank or pump is picked, or while you run a pipe
      o.push(`<g class="pp-port${u[key] ? ' used' : ''}${can(key) ? ' can' : ''}" data-port="${key}"><circle cx="${n3(p[0])}" cy="${n3(p[2])}" r="0.36" class="pp-phit"/><circle cx="${n3(p[0])}" cy="${n3(p[2])}" r="0.13"/></g>`);
    }
    const fk = 'filler.in';
    o.push(`<g class="pp-port fill${u[fk] ? ' used' : ''}${can(fk) ? ' can' : ''}" data-port="${fk}"><circle cx="${n3(ctx.filler.x)}" cy="${n3(ctx.filler.z)}" r="0.4" class="pp-phit"/><circle cx="${n3(ctx.filler.x)}" cy="${n3(ctx.filler.z)}" r="0.18"/></g>`);
    return o.join('');
  }
  const isSel = (k, id) => sel && sel.k === k && sel.id === id;
  let taken = [];
  function tag(x, z, text, cls, size, tries) {
    const w = text.length * size * 0.56, h = size * 1.15;
    const boxOf = (tx, tz, a) => a === 'start' ? [tx, tx + w, tz - h * 0.85, tz + h * 0.15] : a === 'end' ? [tx - w, tx, tz - h * 0.85, tz + h * 0.15] : [tx - w / 2, tx + w / 2, tz - h * 0.85, tz + h * 0.15];
    let pick = null;
    for (const [dx, dz, a] of tries) { const b = boxOf(x + dx, z + dz, a); if (!taken.some(t => ov(b, t))) { pick = [x + dx, z + dz, a, b]; break; } }
    if (!pick) { const [dx, dz, a] = tries[0]; let tz = z + dz, b = boxOf(x + dx, tz, a); for (let k = 0; k < 8 && taken.some(t => ov(b, t)); k++) { tz += h; b = boxOf(x + dx, tz, a); } pick = [x + dx, tz, a, b]; }
    taken.push(pick[3]);
    return T(pick[0], pick[1], text, cls, ` text-anchor="${pick[2]}"`);
  }
  // spots round a point: beside a pipe that runs up and down the plan, above and below one that runs across it
  const around = (vx, vz, r) => Math.abs(vz) > Math.abs(vx) ? [[r, 0.1, 'start'], [-r, 0.1, 'end'], [0, r + 0.25, 'middle'], [0, -r, 'middle']] : [[0, r + 0.25, 'middle'], [0, -r, 'middle'], [r, 0.1, 'start'], [-r, 0.1, 'end']];
  function eqSVG(e) {
    const bad = C.bad.eq[e.id], cls = `pp-eq k-${e.kind}${isSel('eq', e.id) ? ' sel' : ''}${bad ? ' bad' : ''}`;
    let s = '';
    if (e.kind === 'tank') {
      const T0 = PI.TANKS[e.model], r = T0.d / 2;
      s = `<circle cx="${n3(e.x)}" cy="${n3(e.z)}" r="${n3(r)}" class="pp-tank"/><circle cx="${n3(e.x)}" cy="${n3(e.z)}" r="${n3(r * 0.32)}" class="pp-manway"/>`;
      const o = PI.local(e, PI.portsLocal(e).out); s += `<line x1="${n3(e.x)}" y1="${n3(e.z)}" x2="${n3(o[0])}" y2="${n3(o[2])}" class="pp-nozzle"/>`;
      const away = PI.local(e, [-1, 0, 0]);
      s += tag(e.x, e.z, e.id + ' · ' + (T0.name.match(/[\d,]+ L/) || [''])[0], 'pp-etag', 0.36, [[(away[0] - e.x) * (r + 0.2), (away[2] - e.z) * (r + 0.45) + 0.12, Math.abs(away[0] - e.x) > 0.5 ? (away[0] > e.x ? 'start' : 'end') : 'middle'], [0, r + 0.5, 'middle'], [0, -r - 0.25, 'middle'], [r + 0.2, 0.12, 'start'], [-r - 0.2, 0.12, 'end']]);
    } else if (e.kind === 'pump') {
      const fp = PI.footprint(e), cs = PI.local(e, [-0.42, 0, 0]), hoa = PI.local(e, PI.HOA_AT), su = PI.local(e, PI.portsLocal(e).suction), di = PI.local(e, PI.portsLocal(e).discharge);
      s = R(fp, 'pp-pbase') + `<circle cx="${n3(cs[0])}" cy="${n3(cs[2])}" r="0.2" class="pp-casing"/><line x1="${n3(su[0])}" y1="${n3(su[2])}" x2="${n3(cs[0])}" y2="${n3(cs[2])}" class="pp-nozzle"/><line x1="${n3(cs[0])}" y1="${n3(cs[2])}" x2="${n3(di[0])}" y2="${n3(di[2])}" class="pp-nozzle"/>`;
      s += `<rect x="${n3(hoa[0] - 0.1)}" y="${n3(hoa[2] - 0.1)}" width="0.2" height="0.2" class="pp-hoa"/>`;
      const c = PI.local(e, [0.1, 0, 0]), side = PI.local(e, [0.1, 0, -0.7]), sx = side[0] - c[0], sz = side[2] - c[2];
      s += tag(c[0], c[2], e.id + ' · ' + PI.PUMPS[e.model].name.split(' ').pop(), 'pp-etag', 0.36, [[sx, sz + 0.12, Math.abs(sx) > 0.3 ? (sx > 0 ? 'start' : 'end') : 'middle'], [-sx, -sz + 0.12, Math.abs(sx) > 0.3 ? (sx > 0 ? 'end' : 'start') : 'middle'], [0, 0.95, 'middle'], [0, -0.75, 'middle']]);
    } else if (e.kind === 'hx') {
      // seen from above: the frame with its fixed and pressure plates, the plate pack between them, the drink's connections
      // (your pipes) and the ice water's (its own drop from the header, with the control valve TV-1xx) on the fixed plate
      const d = PI.HX[e.model], L = d.L, W0 = PI.HX_WATER, at = (x, z) => { const w = PI.local(e, [x, 0, z]); return n3(w[0]) + ' ' + n3(w[2]); };
      const box = (x0, x1, z0, z1) => `M${at(x0, z0)} L${at(x1, z0)} L${at(x1, z1)} L${at(x0, z1)} Z`;
      s = `<path d="${box(-L / 2 - 0.16, L / 2 + 0.12, -0.26, 0.26)}" class="pp-hxf"/><path d="${box(-L / 2, L / 2, -0.21, 0.21)}" class="pp-hxp"/>`;
      let pl = ''; const n = Math.max(5, Math.round(L / 0.05));
      for (let i = 1; i < n; i++) { const x = -L / 2 + L * i / n; pl += `M${at(x, -0.21)} L${at(x, 0.21)}`; }
      s += `<path d="${pl}" class="pp-hxl"/><path d="M${at(-L / 2 - 0.16, -W0.z)} L${at(-L / 2 - W0.x0, -W0.z)}" class="pp-nozzle"/><path d="M${at(-L / 2 - 0.16, W0.z)} L${at(-L / 2 - W0.x0, W0.z)}" class="pp-hxw"/>`;
      const tv = PI.local(e, PI.tvAt(d)); s += `<circle cx="${n3(tv[0])}" cy="${n3(tv[2])}" r="0.1" class="pp-tv"/>`;
      const c = PI.local(e, [0, 0, 0]), side = PI.local(e, [0, 0, 0.75]), sx = side[0] - c[0], sz = side[2] - c[2];
      s += tag(c[0], c[2], e.id + ' · ' + d.name.split(' ').pop(), 'pp-etag', 0.36, [[sx, sz + 0.12, Math.abs(sx) > 0.3 ? (sx > 0 ? 'start' : 'end') : 'middle'], [-sx, -sz + 0.12, Math.abs(sx) > 0.3 ? (sx > 0 ? 'end' : 'start') : 'middle'], [0, 0.85, 'middle'], [0, -0.65, 'middle']]);
    } else {
      s = `<rect x="${n3(e.x - 0.3)}" y="${n3(e.z - 0.3)}" width="0.6" height="0.6" class="pp-drain"/><path d="M${n3(e.x - 0.3)} ${n3(e.z - 0.3)} L${n3(e.x + 0.3)} ${n3(e.z + 0.3)} M${n3(e.x + 0.3)} ${n3(e.z - 0.3)} L${n3(e.x - 0.3)} ${n3(e.z + 0.3)}" class="pp-grate"/>`;
      s += tag(e.x, e.z, e.id + ' · floor drain', 'pp-etag', 0.36, [[0, 0.75, 'middle'], [0, -0.45, 'middle'], [0.45, 0.12, 'start'], [-0.45, 0.12, 'end']]);
    }
    return `<g class="${cls}" data-sel="eq:${e.id}">${s}</g>`;
  }
  // the longest stretch of a run as seen from above, for its label and flow arrow
  function longest(pts) {
    let best = null, bl = -1;
    for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], l = Math.hypot(b[0] - a[0], b[2] - a[2]); if (l > bl) { bl = l; best = [a, b]; } }
    return bl > 0.05 ? best : null;
  }
  function runSVG(id) {
    const gr = C.g.runs[id]; if (!gr || gr.pts.length < 2) return '';
    const r = gr.r, d = 'M' + gr.pts.map(p => n3(p[0]) + ' ' + n3(p[2])).join(' L'), w = 0.09 + 0.04 * parseFloat(r.size);
    const cls = `pp-run ${r.h}${isSel('run', id) ? ' sel' : ''}${C.bad.run[id] ? ' bad' : ''}`;
    let lab = '';
    const L = longest(gr.pts);
    if (L) {
      const [a, b] = L, len = Math.hypot(b[0] - a[0], b[2] - a[2]), mx = (a[0] + b[0]) / 2, mz = (a[2] + b[2]) / 2, ang = Math.atan2(b[2] - a[2], b[0] - a[0]) * 180 / Math.PI;
      lab = `<path d="M-0.16 -0.13 L0.16 0 L-0.16 0.13 Z" class="pp-flow" transform="translate(${n3(a[0] + (b[0] - a[0]) * 0.72)} ${n3(a[2] + (b[2] - a[2]) * 0.72)}) rotate(${n3(ang)})"/>`;
      if (len > 1.6 || isSel('run', id)) lab += tag(mx, mz, id + ' · ' + sizeName(r.size) + (r.h === 'high' ? ', high' : '') + (r.ins ? ', insulated' : ''), 'pp-rtag', 0.3, around(b[0] - a[0], b[2] - a[2], 0.32));
    }
    const ins = r.ins ? `<path d="${d}" class="pp-insul" style="stroke-width:${n3(w + 0.14)}"/>` : '';
    return `<g class="${cls}" data-sel="run:${id}"><path d="${d}" class="pp-hit"/>${ins}<path d="${d}" class="pp-pipe" style="stroke-width:${n3(w)}"/>${lab}</g>`;
  }
  function partSVG(p) {
    const d = p.def, x = p.pos[0], z = p.pos[2], flat = Math.hypot(p.vec[0], p.vec[2]) > 0.2, ang = flat ? Math.atan2(p.vec[2], p.vec[0]) * 180 / Math.PI : 0;
    const cls = `pp-part c-${d.cat}${isSel('part', p.id) ? ' sel' : ''}${C.bad.part[p.id] ? ' bad' : ''}`;
    let sym;
    if (d.cat === 'instr') sym = `<line x1="0" y1="0" x2="0" y2="-0.34" class="pp-stem"/><circle cy="-0.5" r="0.19" class="pp-bub"/>`;
    else if (d.cat === 'inline') sym = `<rect x="-0.2" y="-0.14" width="0.4" height="0.28" rx="0.04" class="pp-vb"/>`;
    else {
      sym = `<path d="M-0.2 -0.15 L0.2 0.15 L0.2 -0.15 L-0.2 0.15 Z" class="pp-vb"/>`;
      if (d.check || d.relief) sym += `<path d="M-0.05 0.27 L0.17 0.27 M0.09 0.2 L0.17 0.27 L0.09 0.34" class="pp-dir" transform="scale(${p.dir === -1 ? -1 : 1} 1)"/>`;
      if (d.auto) sym += `<line x1="0" y1="0" x2="0" y2="-0.26" class="pp-stem"/><rect x="-0.1" y="-0.38" width="0.2" height="0.12" class="pp-act"/>`;
      if (d.hand && (p.open === undefined ? 1 : p.open) <= 0.001) sym += `<line x1="-0.24" y1="-0.24" x2="0.24" y2="0.24" class="pp-shut"/>`;
    }
    return `<g class="${cls}" data-sel="part:${p.id}"><g transform="translate(${n3(x)} ${n3(z)}) rotate(${n3(ang)})"><circle r="0.34" class="pp-phit"/>${sym}</g>${tag(x, z, p.id, 'pp-ptag', 0.26, around(flat ? p.vec[0] : 0, flat ? p.vec[2] : 1, 0.42))}</g>`;
  }
  function dynSVG() {
    const o = [];
    // what the tags must not cover: the equipment, and the inlet's own tag
    taken = S.eq.map(e => PI.footprint(e));
    const fq = ctx.filler.q;
    o.push(tag(ctx.filler.x, ctx.filler.z, 'Product inlet, 1.55 m up', 'pp-plbl', 0.32, [[0.45, 0.1, 'start'], [-0.45, 0.1, 'end'], [0, -0.45 * fq.dir, 'middle']]));
    for (const e of S.eq) o.push(eqSVG(e));
    for (const id of Object.keys(C.g.runs)) o.push(runSVG(id));
    for (const id of Object.keys(C.g.runs)) for (const p of C.g.runs[id].parts) o.push(partSVG(p));
    o.push(portsSVG());
    if (conn && conn.from.run) { const p = endPos(conn.from); if (p) o.push(`<circle cx="${n3(p[0])}" cy="${n3(p[2])}" r="0.22" class="pp-tee"/>`); }
    return o.join('');
  }
  const endPos = end => { const gr = end && end.run && C.g.runs[end.run]; return gr && gr.pts.length ? PI.pointAt(gr.pts, Math.min(end.s, gr.len)).p : null; };

  // ---------- The P&ID (piping and instrument diagram) ----------
  // The main line from the tank through the pump to the filler runs left to right; every other pipe (a relief line, a
  // drain, a tee) gets its own lane above or below it. ISA symbols and tags; line numbers as size-PR-number.
  function spineOf(sys) {
    const at = (eq, port) => sys.runs.filter(r => ['a', 'b'].some(k => r[k] && r[k].eq === eq && r[k].port === port));
    const eqs = {}; sys.eq.forEach(e => { eqs[e.id] = e; });
    let best = { path: [], score: -1 };
    for (const t of sys.eq.filter(e => e.kind === 'tank')) for (const r0 of at(t.id, 'out')) {
      const path = []; let r = r0, from = r0.a && r0.a.eq === t.id && r0.a.port === 'out' ? 'a' : 'b', done = false;
      for (let guard = 0; r && guard < 12; guard++) {
        const to = from === 'a' ? r.b : r.a; path.push({ r, rev: from === 'b', to });
        if (!to || to.run) break;
        if (to.eq === 'filler') { done = true; break; }
        const e = eqs[to.eq]; if (!e || (e.kind !== 'pump' && e.kind !== 'hx')) break;
        const op = { suction: 'discharge', discharge: 'suction', in: 'out', out: 'in' }[to.port];
        const nx = at(e.id, op).find(x => x !== r && !path.some(q => q.r === x)); if (!nx) break;
        from = nx.a && nx.a.eq === e.id && nx.a.port === op ? 'a' : 'b'; r = nx;
      }
      const score = (done ? 100 : 0) + path.length;
      if (score > best.score) best = { path, score, tank: t.id, done };
    }
    return best;
  }
  function pidSVG() {
    const sys = PI.normSys(S), g = C.g, o = [], eqs = {}, placed = {}, drawn = {};
    sys.eq.forEach(e => { eqs[e.id] = e; });
    const Y0 = 250, sp = spineOf(sys);
    let x = 70, minY = Y0 - 200, maxY = Y0 + 110, maxX = 500;
    const tagSplit = id => { const m = /^([A-Z]+)-(\d+)$/.exec(id); return m ? [m[1], m[2]] : [id, '']; };
    const bubble = (cx, cy, id, cls) => { const [a, b] = tagSplit(id); return `<g class="${cls || ''}"><circle cx="${cx}" cy="${cy}" r="15" class="pd-bub"/><line x1="${cx - 15}" y1="${cy}" x2="${cx + 15}" y2="${cy}" class="pd-bl"/><text x="${cx}" y="${cy - 3}" class="pd-bt" text-anchor="middle">${esc(a)}</text><text x="${cx}" y="${cy + 11}" class="pd-bt" text-anchor="middle">${esc(b)}</text></g>`; };
    const selCls = (k, id) => `${isSel(k, id) ? ' sel' : ''}${C.bad[k === 'eq' ? 'eq' : k][id] ? ' bad' : ''}`;
    // equipment symbols; ports where the lines join, keyed by port name
    function tankSym(e, x0, y) {
      const T0 = PI.TANKS[e.model], top = y - 140, ports = { out: [x0 + 76, y], in: [x0 + 36, top - 14] };
      let s = `<rect x="${x0 + 6}" y="${top}" width="60" height="132" rx="16" class="pd-eq"/><line x1="${x0 + 66}" y1="${y}" x2="${x0 + 76}" y2="${y}" class="pd-ln"/><line x1="${x0 + 36}" y1="${top}" x2="${x0 + 36}" y2="${top - 14}" class="pd-ln"/>`;
      s += `<line x1="${x0 + 14}" y1="${y - 8}" x2="${x0 + 14}" y2="${y + 22}" class="pd-ln"/><line x1="${x0 + 58}" y1="${y - 8}" x2="${x0 + 58}" y2="${y + 22}" class="pd-ln"/>`;
      s += `<text x="${x0 + 36}" y="${y + 40}" class="pd-tag" text-anchor="middle">${esc(e.id)}</text><text x="${x0 + 36}" y="${y + 54}" class="pd-sm" text-anchor="middle">${esc((T0.name.match(/[\d,]+ L/) || [''])[0])}</text>`;
      const op = e.opts || {}, num = e.id.slice(2);
      if (op.lt) s += `<line x1="${x0 + 20}" y1="${top}" x2="${x0 + 4}" y2="${top - 22}" class="pd-sig"/>` + bubble(x0 - 6, top - 34, 'LT-' + num);
      if (op.lsh) s += `<line x1="${x0 + 6}" y1="${top + 26}" x2="${x0 - 12}" y2="${top + 26}" class="pd-sig"/>` + bubble(x0 - 28, top + 26, 'LSH-' + num);
      if (op.lsl) s += `<line x1="${x0 + 6}" y1="${y - 28}" x2="${x0 - 12}" y2="${y - 28}" class="pd-sig"/>` + bubble(x0 - 28, y - 28, 'LSL-' + num);
      return { s: `<g class="pd-g${selCls('eq', e.id)}" data-sel="eq:${e.id}">${s}</g>`, ports, w: 76 };
    }
    function pumpSym(e, x0, y, inPort) {
      const d = PI.PUMPS[e.model], cx = x0 + 26, outPort = inPort === 'suction' ? 'discharge' : 'suction', ports = { [inPort]: [x0, y], [outPort]: [x0 + 52, y] };
      const letter = { centrifugal: '', multistage: 'MS', submersible: 'SUB', gear: 'G', lobe: 'L', pc: 'PC', aodd: 'AD', metering: 'M' }[d.kind];
      let s = `<line x1="${x0}" y1="${y}" x2="${x0 + 6}" y2="${y}" class="pd-ln"/><line x1="${x0 + 46}" y1="${y}" x2="${x0 + 52}" y2="${y}" class="pd-ln"/><circle cx="${cx}" cy="${y}" r="20" class="pd-eq"/><path d="M${cx - 16} ${y + 26} L${cx + 16} ${y + 26} L${cx + 10} ${y + 14} M${cx - 16} ${y + 26} L${cx - 10} ${y + 14}" class="pd-ln"/>`;
      s += letter ? `<text x="${cx}" y="${y + 4}" class="pd-sm b" text-anchor="middle">${letter}</text>` : `<path d="M${cx - 8} ${y - 10} L${cx + 12} ${y} L${cx - 8} ${y + 10}" class="pd-ln"/>`;
      if (inPort === 'discharge') s += `<text x="${cx}" y="${y - 26}" class="pd-warn" text-anchor="middle">backwards</text>`;
      s += `<text x="${cx}" y="${y + 44}" class="pd-tag" text-anchor="middle">${esc(e.id)}</text><text x="${cx}" y="${y + 58}" class="pd-sm" text-anchor="middle">${esc(d.spec)}</text>`;
      if (d.fam === 'aodd') s += `<text x="${cx}" y="${y + 72}" class="pd-sm" text-anchor="middle">air ${esc(String((e.set && e.set.air) || d.air))} bar</text>`;
      return { s: `<g class="pd-g${selCls('eq', e.id)}" data-sel="eq:${e.id}">${s}</g>`, ports, w: 52 };
    }
    // a plate heat exchanger (ISA: a box with the plates as a zigzag); the ice water goes in on the drink's outlet side
    // (counterflow) and back up to the header, with its control valve TV-1xx on the supply
    function hxSym(e, x0, y, inPort) {
      const d = PI.HX[e.model], outPort = inPort === 'in' ? 'out' : 'in', ports = { [inPort]: [x0, y], [outPort]: [x0 + 64, y] }, num = e.id.slice(2), tv = PI.tvOf(e);
      let s = `<line x1="${x0}" y1="${y}" x2="${x0 + 14}" y2="${y}" class="pd-ln"/><line x1="${x0 + 50}" y1="${y}" x2="${x0 + 64}" y2="${y}" class="pd-ln"/>`;
      s += `<rect x="${x0 + 14}" y="${y - 34}" width="36" height="68" class="pd-eq"/><path d="M${x0 + 14} ${y - 24} L${x0 + 50} ${y - 12} L${x0 + 14} ${y} L${x0 + 50} ${y + 12} L${x0 + 14} ${y + 24}" class="pd-ln"/>`;
      const sx = x0 + 42, rx = x0 + 22, top = y - 128, vy = y - 82;
      s += `<path d="M${sx} ${y - 34} L${sx} ${top}" class="pd-iw"/><path d="M${rx} ${y - 34} L${rx} ${top}" class="pd-iw"/>`;
      s += `<path d="M${sx - 4} ${top + 16} L${sx} ${top + 24} L${sx + 4} ${top + 16}" class="pd-ln"/><path d="M${rx - 4} ${top + 24} L${rx} ${top + 16} L${rx + 4} ${top + 24}" class="pd-ln"/>`;
      s += `<g transform="translate(${sx} ${vy}) rotate(90)"><path d="M-11 -7 L11 7 L11 -7 L-11 7 Z" class="pd-v"/><line x1="0" y1="0" x2="0" y2="-16" class="pd-ln"/><path d="M-10 -16 A10 10 0 0 1 10 -16 Z" class="pd-v"/></g>`;
      s += `<text x="${sx + 30}" y="${vy - 2}" class="pd-ptag">TV-${esc(num)}</text><text x="${sx + 30}" y="${vy + 11}" class="pd-sm">${tv <= 0.001 ? 'shut' : 'hand ' + Math.round(tv * 100) + '%'}</text>`;
      s += `<text x="${sx + 4}" y="${top - 6}" class="pd-sm">ice water ${esc(PI.fC(PI.HEAT.ice).replace('.0 ', ' '))}</text><text x="${rx - 4}" y="${top - 6}" class="pd-sm" text-anchor="end">return</text>`;
      s += `<text x="${x0 + 32}" y="${y + 52}" class="pd-tag" text-anchor="middle">${esc(e.id)}</text><text x="${x0 + 32}" y="${y + 66}" class="pd-sm" text-anchor="middle">${esc(d.spec)}</text>`;
      return { s: `<g class="pd-g${selCls('eq', e.id)}" data-sel="eq:${e.id}">${s}</g>`, ports, w: 64 };
    }
    function drainSym(e, x0, y) {
      const s = `<path d="M${x0 - 14} ${y} L${x0 + 14} ${y} L${x0 + 4} ${y + 16} L${x0 + 4} ${y + 30} M${x0 - 14} ${y} L${x0 - 4} ${y + 16} L${x0 - 4} ${y + 30}" class="pd-eq"/><text x="${x0}" y="${y + 46}" class="pd-tag" text-anchor="middle">${esc(e.id)}</text><text x="${x0}" y="${y + 60}" class="pd-sm" text-anchor="middle">floor drain</text>`;
      return { s: `<g class="pd-g${selCls('eq', e.id)}" data-sel="eq:${e.id}">${s}</g>`, ports: { in: [x0, y] }, w: 30 };
    }
    function fillerSym(x0, y) {
      const s = `<rect x="${x0}" y="${y - 44}" width="124" height="88" rx="6" class="pd-eq fil"/><text x="${x0 + 62}" y="${y - 12}" class="pd-tag" text-anchor="middle">FILLER</text><text x="${x0 + 62}" y="${y + 6}" class="pd-sm" text-anchor="middle">${esc(ctx.filler.name)}</text><text x="${x0 + 62}" y="${y + 22}" class="pd-sm" text-anchor="middle">wants ${PI.FILL.lo.toFixed(1)} to ${PI.FILL.hi.toFixed(1)} bar</text>`;
      return { s, ports: { in: [x0, y] }, w: 124 };
    }
    const place = (e, sym) => { placed[e ? e.id : 'filler'] = sym; o.push(sym.s); return sym; };
    // put a symbol so that the named port lands on (px, py); how far it reaches to the right of that point
    const symAt = (e, port, px, py) => !e ? [place(null, fillerSym(px, py)), 124]
      : e.kind === 'tank' ? (port === 'in' ? [place(e, tankSym(e, px - 36, py + 154)), 40] : [place(e, tankSym(e, px - 76, py)), 0])
        : e.kind === 'pump' ? [place(e, pumpSym(e, px, py, port)), 52] : e.kind === 'hx' ? [place(e, hxSym(e, px, py, port)), 64] : [place(e, drainSym(e, px, py)), 30];
    const portXY = end => { if (!end || end.run) return null; const pe = placed[end.eq === 'filler' ? 'filler' : end.eq]; return pe ? pe.ports[end.port] || null : null; };
    const wOf = r => Math.max(150, 70 + 78 * r.parts.length);
    // a run drawn as a polyline: its parts spread along it, tees found by their metres along the real pipe
    function drawRun(r, pts, rev) {
      const gr = g.runs[r.id], len = gr ? gr.len : 1, segs = [];
      let D = 0; for (let i = 1; i < pts.length; i++) { const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); segs.push([pts[i - 1], pts[i], D, l]); D += l; }
      const at = d => { for (const [a, b, d0, l] of segs) if (d <= d0 + l + 1e-6 || segs[segs.length - 1][0] === a) { const t = l ? Math.max(0, Math.min(1, (d - d0) / l)) : 0; return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, v: Math.abs(b[0] - a[0]) < 1e-6 }; } return { x: pts[0][0], y: pts[0][1], v: false }; };
      const parts = (gr ? gr.parts : r.parts).slice().sort((p, q) => p.s - q.s); if (rev) parts.reverse();
      const n = parts.length, m0 = Math.min(28, D * 0.15), anchors = [[rev ? len : 0, 0]];
      const pos = parts.map((p, i) => { const d = m0 + (D - 2 * m0) * (i + 1) / (n + 1); anchors.push([p.s, d]); return { p, d, at: at(d) }; });
      anchors.push([rev ? 0 : len, D]); anchors.sort((a, b) => a[0] - b[0]);
      drawn[r.id] = { sToXY: s => { let d = D / 2; for (let i = 1; i < anchors.length; i++) { const [s0, d0] = anchors[i - 1], [s1, d1] = anchors[i]; if (s <= s1 + 1e-9) { d = s1 > s0 ? d0 + (d1 - d0) * (s - s0) / (s1 - s0) : d0; break; } } const q = at(d); return [q.x, q.y]; } };
      const lab = sizeName(r.size).replace(' in', '"'), num = r.id.slice(2);
      let s = `<polyline points="${pts.map(p => p.join(',')).join(' ')}" class="pd-hit"/><polyline points="${pts.map(p => p.join(',')).join(' ')}" class="pd-pipe${r.h === 'high' ? ' high' : ''}"/>`;
      // the line number on its longest flat stretch, and the flow arrow
      let bestSeg = segs[0]; for (const sg of segs) if (Math.abs(sg[1][1] - sg[0][1]) < 1e-6 && sg[3] > (Math.abs(bestSeg[1][1] - bestSeg[0][1]) < 1e-6 ? bestSeg[3] : -1)) bestSeg = sg;
      if (bestSeg) {
        const [a, b] = bestSeg, flat = Math.abs(b[1] - a[1]) < 1e-6, mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
        s += flat ? `<text x="${mx}" y="${my - 56}" class="pd-line" text-anchor="middle">${esc(lab + '-PR-' + num)}${r.h === 'high' ? ' (overhead)' : ''}</text>` : `<text x="${mx + 10}" y="${my}" class="pd-line">${esc(lab + '-PR-' + num)}</text>`;
        const f = at(Math.min(D - 8, D * 0.9)), ang = (() => { const q = at(Math.max(0, D * 0.9 - 4)); return Math.atan2(f.y - q.y, f.x - q.x) * 180 / Math.PI; })();
        s += `<path d="M-6 -5 L6 0 L-6 5 Z" class="pd-arrow" transform="translate(${n3(f.x)} ${n3(f.y)}) rotate(${n3(ang)})"/>`;
      }
      o.push(`<g class="pd-g${selCls('run', r.id)}" data-sel="run:${r.id}">${s}</g>`);
      for (const q of pos) o.push(partSym(q.p, q.at.x, q.at.y, q.at.v, rev));
    }
    function partSym(p, cx, cy, vert, rev) {
      const d = p.def || PI.PARTS[p.kind], rot = vert ? 90 : 0, flowSign = (p.dir === -1 ? -1 : 1) * (rev ? -1 : 1);
      let s = '', tag = '';
      const bow = `<path d="M-11 -7 L11 7 L11 -7 L-11 7 Z" class="pd-v"/>`;
      if (d.cat === 'instr') {
        const bx = vert ? cx + 34 : cx, by = vert ? cy : cy - 34;
        s = `<line x1="${cx}" y1="${cy}" x2="${vert ? bx - 15 : bx}" y2="${vert ? by : by + 15}" class="pd-ln"/>` + bubble(bx, by, p.id);
        return `<g class="pd-g${selCls('part', p.id)}" data-sel="part:${p.id}"><circle cx="${cx}" cy="${cy}" r="14" class="pd-hit2"/>${s}</g>`;
      }
      if (d.cat === 'inline') {
        const letter = p.kind === 'mag' ? 'M' : p.kind === 'coriolis' ? 'C' : '';
        s = p.kind === 'strainer' ? `<path d="M-12 -8 L12 -8 L12 8 L-12 8 Z M-12 -8 L4 12" class="pd-v"/>` : p.kind === 'filter' ? `<rect x="-12" y="-9" width="24" height="18" class="pd-v"/><path d="M-12 9 L12 -9" class="pd-dash"/>` : `<rect x="-12" y="-9" width="24" height="18" rx="3" class="pd-v"/><text y="4" class="pd-sm b" text-anchor="middle" transform="rotate(${-rot})">${letter}</text>`;
        if (d.meter) tag = (vert ? `<line x1="${cx + 12}" y1="${cy}" x2="${cx + 19}" y2="${cy}" class="pd-sig"/>` + bubble(cx + 34, cy, p.id) : `<line x1="${cx}" y1="${cy - 9}" x2="${cx}" y2="${cy - 19}" class="pd-sig"/>` + bubble(cx, cy - 34, p.id));
      } else {
        s = bow;
        if (p.kind === 'bfly') s += `<line x1="0" y1="-9" x2="0" y2="9" class="pd-ln"/><circle r="2.5" class="pd-dot"/>`;
        if (p.kind === 'ball') s += `<circle r="4.5" class="pd-dot"/>`;
        if (p.kind === 'globe') s += `<circle r="3" class="pd-dot"/>`;
        if (p.kind === 'mixproof') s += `<path d="M-11 -10 L11 -10 M-11 10 L11 10" class="pd-ln"/>`;
        if (d.check) s = `<path d="M-11 -7 L11 7 L11 -7 L-11 7 Z" class="pd-v"/><path d="M-11 -7 L0 0 L-11 7 Z" class="pd-dot" transform="scale(${flowSign} 1)"/>`;
        if (d.relief) s += `<path d="M0 -7 L0 -12 L-5 -15 L5 -19 L-5 -23 L5 -27 L0 -30" class="pd-ln"/>`;
        if (d.auto) s += `<line x1="0" y1="0" x2="0" y2="-16" class="pd-ln"/>` + (p.kind === 'solenoid' ? `<rect x="-7" y="-28" width="14" height="12" class="pd-v"/><text y="-19" class="pd-xs" text-anchor="middle">S</text>` : `<path d="M-10 -16 A10 10 0 0 1 10 -16 Z" class="pd-v"/>`);
        if (d.check || d.relief) s += `<path d="M-8 14 L8 14 M3 10 L8 14 L3 18" class="pd-ln" transform="scale(${flowSign} 1)"/>`;
        if (d.hand && (p.open === undefined ? 1 : p.open) <= 0.001) s += `<text x="0" y="${vert ? -14 : 24}" class="pd-warn" text-anchor="middle" transform="rotate(${-rot})">shut</text>`;
      }
      const tx = vert ? cx - 18 : cx, ty = vert ? cy + 4 : cy + (d.check || d.relief ? 32 : 24);
      return `<g class="pd-g${selCls('part', p.id)}" data-sel="part:${p.id}"><circle cx="${cx}" cy="${cy}" r="14" class="pd-hit2"/><g transform="translate(${cx} ${cy}) rotate(${rot})">${s}</g>${tag}${d.meter ? '' : `<text x="${tx}" y="${ty}" class="pd-ptag" text-anchor="${vert ? 'end' : 'middle'}">${esc(p.id)}</text>`}</g>`;
    }
    // 1. the main line
    const runsDone = new Set();
    if (sp.path.length) {
      const t = eqs[sp.tank]; place(t, tankSym(t, x, Y0)); x += 76;
      for (const step of sp.path) {
        const r = step.r, w = wOf(r), x0 = x, x1 = x + w;
        let reach = 0;
        if (step.to && step.to.eq && !placed[step.to.eq === 'filler' ? 'filler' : step.to.eq] && (step.to.eq === 'filler' || eqs[step.to.eq])) reach = symAt(step.to.eq === 'filler' ? null : eqs[step.to.eq], step.to.port, x1, Y0)[1];
        drawRun(r, [[x0, Y0], [x1, Y0]], step.rev); runsDone.add(r.id);
        x = x1 + reach;
      }
      maxX = Math.max(maxX, x + 40);
    }
    // 2. the other pipes, each in its own lane: above the main line when it goes to a tank's top inlet, else below
    let above = 0, below = 0, guard = 0, todo = sys.runs.filter(r => !runsDone.has(r.id));
    while (todo.length && guard++ < 40) {
      const r = todo.find(q => [q.a, q.b].every(e => !e || !e.run || drawn[e.run])) || todo[0];
      todo = todo.filter(q => q !== r);
      const endXY = e => !e ? null : e.run ? (drawn[e.run] ? drawn[e.run].sToXY(e.s) : null) : portXY(e);
      let A = endXY(r.a), B = endXY(r.b);
      const up = [r.a, r.b].some(e => e && e.eq && eqs[e.eq] && eqs[e.eq].kind === 'tank' && e.port === 'in');
      const lane = up ? Y0 - 200 - 70 * above++ : Y0 + 120 + 90 * below++;
      const w = wOf(r);
      const putAt = (e, px) => { if (!e || e.run) return null; if (e.eq !== 'filler' && !eqs[e.eq]) return null; const [sym] = symAt(e.eq === 'filler' ? null : eqs[e.eq], e.port, px, lane); return sym.ports[e.port]; };
      if (!A && !B) { A = putAt(r.a, 60) || [60, lane]; B = putAt(r.b, Math.max(A[0], 60) + w) || [A[0] + w, lane]; }
      else if (!A) A = putAt(r.a, B[0] - w) || [B[0] - w, lane];
      else if (!B) B = putAt(r.b, A[0] + w) || [A[0] + w, lane];
      const pts = [A]; if (Math.abs(A[1] - lane) > 1e-6) pts.push([A[0], lane]); if (Math.abs(B[0] - A[0]) > 1e-6) pts.push([B[0], lane]); if (Math.abs(B[1] - lane) > 1e-6) pts.push(B);
      if (pts.length === 1) pts.push(B);
      drawRun(r, pts, false); runsDone.add(r.id);
      if (!r.a) o.push(`<text x="${A[0] - 6}" y="${A[1] - 8}" class="pd-warn" text-anchor="end">open end</text>`);
      if (!r.b) o.push(`<text x="${B[0] + 6}" y="${B[1] - 8}" class="pd-warn">open end</text>`);
      for (const p of pts) { minY = Math.min(minY, p[1] - 80); maxY = Math.max(maxY, p[1] + 90); maxX = Math.max(maxX, p[0] + 160); }
    }
    // 3. equipment with no pipes yet
    let ux = 60; const uy = maxY + 60;
    for (const e of sys.eq) if (!placed[e.id]) { const sym = e.kind === 'tank' ? tankSym(e, ux, uy) : e.kind === 'pump' ? pumpSym(e, ux, uy, 'suction') : e.kind === 'hx' ? hxSym(e, ux, uy, 'in') : drainSym(e, ux + 15, uy); place(e, sym); ux += 150; maxY = Math.max(maxY, uy + 80); maxX = Math.max(maxX, ux + 60); }
    if (!placed.filler) { place(null, fillerSym(Math.max(ux, 60), uy)); maxY = Math.max(maxY, uy + 70); maxX = Math.max(maxX, ux + 200); }
    // title block
    const tw = 300, tx = maxX - tw, ty = maxY + 16;
    o.push(`<g class="pd-title"><rect x="${tx}" y="${ty}" width="${tw}" height="58"/><text x="${tx + 10}" y="${ty + 20}" class="pd-tag">P&amp;ID: product to the filler</text><text x="${tx + 10}" y="${ty + 38}" class="pd-sm">${esc(job().name)}</text><text x="${tx + 10}" y="${ty + 52}" class="pd-sm">Drawn from your piping plan. PR = product line.</text></g>`);
    if (!sys.eq.length && !sys.runs.length) o.push(`<text x="60" y="${Y0 - 100}" class="pd-sm">Nothing piped yet: put a tank and a pump on the plan.</text>`);
    const W = maxX + 20, top = Math.min(minY, Y0 - 230), Hh = ty + 70 - top;
    return { svg: o.join(''), vb: [0, top, W, Hh] };
  }

  // ---------- Charts for the water test ----------
  function traceSVG(r) {
    const tr = r.trace; if (!tr || tr.length < 2) return '';
    const W = 360, Hh = 160, L = 34, Bt = 24, T0 = tr[tr.length - 1].t || 1, pmax = Math.max(4, Math.min(16, Math.max(...tr.map(p => p.p)) * 1.12));
    const X = t => L + t / T0 * (W - L - 8), Yp = p => 8 + (1 - Math.max(0, Math.min(pmax, p)) / pmax) * (Hh - 8 - Bt);
    const o = [`<rect x="${L}" y="${n3(Yp(PI.FILL.hi))}" width="${W - L - 8}" height="${n3(Yp(PI.FILL.lo) - Yp(PI.FILL.hi))}" class="ch-band"/>`];
    let s0 = null; tr.forEach((p, i) => { if (p.open && s0 === null) s0 = p.t; if ((!p.open || i === tr.length - 1) && s0 !== null) { o.push(`<rect x="${n3(X(s0))}" y="8" width="${n3(Math.max(0.5, X(p.t) - X(s0)))}" height="${Hh - 8 - Bt}" class="ch-open"/>`); s0 = null; } });
    const ticks = pmax <= 5 ? [0, 1, 2, 3, 4, 5].filter(v => v <= pmax) : [0, 2.5, 5, 7.5, 10, 12.5, 15].filter(v => v <= pmax);
    for (const v of ticks) o.push(`<line x1="${L}" y1="${n3(Yp(v))}" x2="${W - 8}" y2="${n3(Yp(v))}" class="ch-grid"/><text x="${L - 4}" y="${n3(Yp(v) + 4)}" class="ch-ax" text-anchor="end">${v}</text>`);
    for (let t = 0; t <= T0; t += 2) o.push(`<text x="${n3(X(t))}" y="${Hh - 8}" class="ch-ax" text-anchor="middle">${t}</text>`);
    o.push(`<polyline points="${tr.map(p => n3(X(p.t)) + ',' + n3(Yp(p.p))).join(' ')}" class="ch-line"/>`);
    o.push(`<text x="${W - 12}" y="${n3(Yp(PI.FILL.lo) - 4)}" class="ch-lbl" text-anchor="end">the filler wants ${PI.FILL.lo.toFixed(1)}–${PI.FILL.hi.toFixed(1)} bar</text>`);
    return `<p class="mb-lab">Pressure at the fill valve during the test (bar; blue: fill valve open)</p><svg class="pp-chart" viewBox="0 0 ${W} ${Hh}" role="img" aria-label="Pressure at the fill valve over the test">${o.join('')}<text x="${W - 8}" y="${Hh - 8}" class="ch-ax" text-anchor="end">s</text></svg>`;
  }
  // (Part 3c) the drink's temperature through the test: 5 minutes of fills, a 10 minute stop, 2 minutes again
  function heatSVG(r) {
    const h = r.heat, tr = h && h.trace; if (!tr || tr.length < 2) return '';
    const W = 360, Hh = 170, L = 30, Rr = 46, Bt = 24, T0 = tr[tr.length - 1].t || 1, hi = Math.max(...tr.map(p => Math.max(p.f, p.x)));
    const tmax = Math.max(10, Math.min(24, Math.ceil((hi + 1) / 2) * 2)), id = h.id || 'the exchanger';
    const X = t => L + t / T0 * (W - L - Rr), Yt = v => 8 + (1 - Math.max(0, Math.min(tmax, v)) / tmax) * (Hh - 8 - Bt);
    const o = [`<rect x="${L}" y="${n3(Yt(h.cold))}" width="${W - L - Rr}" height="${n3(Yt(0) - Yt(h.cold))}" class="ch-band"/>`];
    o.push(`<rect x="${n3(X(h.stop[0]))}" y="8" width="${n3(X(h.stop[1]) - X(h.stop[0]))}" height="${Hh - 8 - Bt}" class="ch-stop"/><text x="${n3((X(h.stop[0]) + X(h.stop[1])) / 2)}" y="21" class="ch-ax" text-anchor="middle">line stopped</text>`);
    for (let v = 0; v <= tmax; v += tmax > 12 ? 4 : 2) o.push(`<line x1="${L}" y1="${n3(Yt(v))}" x2="${W - Rr}" y2="${n3(Yt(v))}" class="ch-grid"/><text x="${L - 4}" y="${n3(Yt(v) + 4)}" class="ch-ax" text-anchor="end">${v}</text>`);
    for (let t = 0; t <= T0; t += 120) o.push(`<text x="${n3(X(t))}" y="${Hh - 8}" class="ch-ax" text-anchor="middle">${t / 60}</text>`);
    o.push(`<text x="${L + 4}" y="${n3(Yt(h.cold) - 4)}" class="ch-lbl">${h.cold} °C or colder keeps the fizz</text>`);
    o.push(`<polyline points="${tr.map(p => n3(X(p.t)) + ',' + n3(Yt(p.x))).join(' ')}" class="ch-tx"/><polyline points="${tr.map(p => n3(X(p.t)) + ',' + n3(Yt(p.f))).join(' ')}" class="ch-tf"/>`);
    // each line named at its end, kept apart
    const end = tr[tr.length - 1]; let yf = Yt(end.f), yx = Yt(end.x);
    if (Math.abs(yf - yx) < 12) { const m = (yf + yx) / 2, sg = end.f >= end.x ? -1 : 1; yf = m + sg * 6; yx = m - sg * 6; }
    const xe = W - Rr + 4;
    o.push(`<line x1="${xe}" y1="${n3(yf)}" x2="${xe + 8}" y2="${n3(yf)}" class="ch-tf"/><text x="${xe + 11}" y="${n3(yf + 4)}" class="ch-lbl">filler</text>`);
    o.push(`<line x1="${xe}" y1="${n3(yx)}" x2="${xe + 8}" y2="${n3(yx)}" class="ch-tx"/><text x="${xe + 11}" y="${n3(yx + 4)}" class="ch-lbl">${esc(id)}</text>`);
    for (let i = 0; i < tr.length - 1; i += 5) {
      const p = tr[i], q = tr[Math.min(tr.length - 1, i + 5)], x0 = X(p.t), m = Math.floor(p.t / 60), sc = String(Math.round(p.t % 60)).padStart(2, '0');
      o.push(`<rect x="${n3(x0)}" y="8" width="${n3(Math.max(1, X(q.t) - x0))}" height="${Hh - 8 - Bt}" class="ch-hov"><title>${m}:${sc}: ${p.f.toFixed(1)} °C at the filler, ${p.x.toFixed(1)} °C out of ${esc(id)}${p.open ? '' : ' (the line stopped)'}</title></rect>`);
    }
    return `<p class="mb-lab">The drink's temperature during the test (°C against minutes): at the filler, and out of ${esc(id)}</p><svg class="pp-chart" viewBox="0 0 ${W} ${Hh}" role="img" aria-label="Drink temperature at the filler and out of the heat exchanger over the test">${o.join('')}</svg>`;
  }
  function curveSVG(pt) {
    const e = S.eq.find(q => q.id === pt.id); if (!e) return '';
    const d = PI.PUMPS[e.model], W = 360, Hh = 170, L = 34, Bt = 26, BAR = PI.BAR;
    const pts = [pt.open, pt.shut].map(q => ({ q: Math.abs(q.q), p: q.h / BAR }));
    let curve = [], qmax, pmax;
    if (d.fam === 'cf') { qmax = d.qmax * 1.05; pmax = d.H0 / BAR * 1.15; for (let i = 0; i <= 40; i++) { const q = qmax * i / 40, h = d.H0 - d.b * q * q; if (h < 0) break; curve.push([q, h / BAR]); } }
    else if (d.fam === 'aodd') { const air = (e.set && e.set.air) || d.air, q0 = d.q7 * air / 6.9; qmax = Math.max(q0, d.q7) * 1.1; pmax = 7.5; curve = [[q0, 0], [0, air]]; }
    else { qmax = Math.max(d.q * 1.4, 0.5); pmax = Math.max(d.rated * 1.25, ...pts.map(q => q.p * 1.1)); for (let i = 0; i <= 10; i++) { const p = pmax * i / 10; curve.push([d.q * (1 - d.slip * p / 10), p]); } }
    pmax = Math.min(Math.max(pmax, ...pts.map(q => q.p * 1.1)), 600); qmax = Math.max(qmax, ...pts.map(q => q.q * 1.1));
    const X = q => L + q / qmax * (W - L - 10), Yp = p => 8 + (1 - Math.max(0, Math.min(pmax, p)) / pmax) * (Hh - 8 - Bt);
    const o = [];
    const yt = pmax <= 5 ? 1 : pmax <= 12 ? 2 : pmax <= 30 ? 5 : Math.pow(10, Math.floor(Math.log10(pmax)));
    for (let v = 0; v <= pmax + 1e-9; v += yt) o.push(`<line x1="${L}" y1="${n3(Yp(v))}" x2="${W - 10}" y2="${n3(Yp(v))}" class="ch-grid"/><text x="${L - 4}" y="${n3(Yp(v) + 4)}" class="ch-ax" text-anchor="end">${v}</text>`);
    const xt = qmax <= 6 ? 1 : qmax <= 15 ? 2 : 5;
    for (let v = 0; v <= qmax + 1e-9; v += xt) o.push(`<text x="${n3(X(v))}" y="${Hh - 10}" class="ch-ax" text-anchor="middle">${v}</text>`);
    o.push(`<polyline points="${curve.map(([q, p]) => n3(X(q)) + ',' + n3(Yp(p))).join(' ')}" class="ch-curve"/>`);
    const lbl = ['filling', 'fill valve shut'];
    // the filling point's label goes under the curve, the shut one's over it, so the two never sit on each other
    pts.forEach((q, i) => o.push(`<circle cx="${n3(X(q.q))}" cy="${n3(Yp(q.p))}" r="4.5" class="ch-pt ${i ? 'shut' : 'open'}"/><text x="${n3(Math.min(W - 100, X(q.q) + 7))}" y="${n3(i ? Math.max(14, Yp(q.p) - 7) : Math.min(Hh - Bt - 4, Yp(q.p) + 16))}" class="ch-lbl">${lbl[i]}: ${q.p.toFixed(1)} bar</text>`));
    return `<p class="mb-lab">${esc(pt.id)} on its curve (pressure it adds, bar, against flow, m³/h)</p><svg class="pp-chart" viewBox="0 0 ${W} ${Hh}" role="img" aria-label="${esc(pt.id)} pump curve with its operating points">${o.join('')}<text x="${W - 10}" y="${Hh - 10}" class="ch-ax" text-anchor="end">m³/h</text></svg>`;
  }

  // ---------- The side panel ----------
  function sideHTML() {
    const f = job();
    let s = '';
    if (conn) s += connHTML();
    else if (sel && sel.k === 'eq' && eqOf(sel.id)) s += eqCard(eqOf(sel.id));
    else if (sel && sel.k === 'run' && runOf(sel.id)) s += runCard(runOf(sel.id));
    else if (sel && sel.k === 'part' && findPart(sel.id)) s += partCard(findPart(sel.id));
    else s += `<p class="help">${S.eq.length ? 'Tap a tank, pump or heat exchanger to move it, turn it or pipe it. Tap a pipe to size it, raise it, insulate it or add valves and instruments; tap a port (a small circle) to run a pipe from it.' : 'The drink comes from a tank and a pump to the filler\'s product inlet, through a heat exchanger that cools it on the way. Put them on the floor, then pipe them up. Or start from a suggested system and change it.'}</p>
      ${S.eq.length ? '' : '<button class="fp-start" id="pp-start">Start from a suggested system</button>'}`;
    if (!conn) s += `<h3>Add equipment</h3><div class="mb-cat"><button data-add-eq="tank"><b>Product tank</b><small>from ${PI.money(PI.TANKS.t1000.price)}</small></button><button data-add-eq="pump"><b>Pump</b><small>from ${PI.money(Math.min(...Object.values(PI.PUMPS).map(p => p.price)))}</small></button><button data-add-eq="hx"><b>Heat exchanger</b><small>from ${PI.money(Math.min(...Object.values(PI.HX).map(h => h.price)))}</small></button><button data-add-eq="drain"><b>Floor drain</b><small>${PI.money(PI.DRAIN.price)}</small></button></div>`;
    s += `<h3>Checks</h3><ul class="fp-checks">${C.checks.map(c => `<li class="${c.ok ? 'y' : 'n'}">${esc(c.text)}</li>`).join('')}</ul>`;
    s += testHTML();
    const b = PI.bom(PI.normSys(S), C.g);
    if (b.rows.length) s += `<h3>Parts list</h3><table class="mb-price">${b.rows.map(r => `<tr><td>${esc((r.tag ? r.tag + ' ' : '') + r.name)}</td><td>${PI.money(r.price)}</td></tr>`).join('')}<tr class="tot"><td>Total</td><td>${PI.money(b.total)}</td></tr></table>`;
    const inst = PI.installed(f);
    s += `<div class="fp-acts"><button id="pp-suggest">${armed.suggest ? 'Tap again: this replaces your piping plan' : 'Start from a suggested system'}</button>
      <button id="pp-clear" class="danger">${armed.clear ? 'Tap again to take it all out' : 'Take it all out of the plan'}</button>
      ${inst ? `<button id="pp-uninst" class="danger">${armed.uninst ? 'Tap again: the filler goes back on its temporary tote' : 'Take it out of service'}</button>` : ''}</div>
      <p class="help">${P.PANEL && P.PANEL.inService && P.PANEL.inService(f, 'utilities')
        ? 'UCP-1, the utilities panel by MSB-1, runs the pump and the automated valves: they open while the filler runs, and the pump starts once every valve reports open. Its HMI shows the trips and alarms.'
        : 'Until UCP-1, the utilities panel by MSB-1, is wired and in service (Wire the machines), the pump starts and stops with the filler and the automated valves are held open on their manual overrides.'} Hand valves and the pump's Hand-Off-Auto switch work in the hall.</p>`;
    return s;
  }
  function connHTML() {
    const from = conn.from, u = used(), opts = [];
    for (const e of S.eq) for (const k of PI.PORTS[e.kind]) { const key = e.id + '.' + k; if (!u[key] && !(from.eq && from.eq + '.' + from.port === key)) opts.push([key, `${e.id} ${portName(e.kind, k)}`]); }
    if (!u['filler.in'] && from.eq !== 'filler') opts.push(['filler.in', 'The filler\'s product inlet']);
    return `<div class="fp-sel"><p><b>Run a pipe from ${esc(endName(from))}</b></p><p class="mb-small">Tap where it goes on the plan: a free port (yellow), the filler's product inlet, or another pipe to tee into it.</p>
      <div class="pp-dest">${opts.map(([k, t]) => `<button data-to="${k}">${esc(t)}</button>`).join('') || '<p class="mb-small">No free ports. Tee into a pipe on the plan instead.</p>'}</div>
      <div class="fp-row"><button id="pp-cancel">Cancel</button></div></div>`;
  }
  function endName(e) {
    if (!e) return 'nothing (an open end)';
    if (e.run) return `a tee on ${e.run}, ${PI.fm(e.s)} along it`;
    if (e.eq === 'filler') return 'the filler\'s product inlet';
    const q = eqOf(e.eq); return q ? `${q.id}'s ${portName(q.kind, e.port)}` : e.eq;
  }
  function eqCard(e) {
    const runsOn = S.runs.filter(r => [r.a, r.b].some(x => x && x.eq === e.id)).length;
    let s = '';
    if (e.kind === 'tank') {
      const T0 = PI.TANKS[e.model];
      s += `<p><b>${esc(e.id)}</b> · ${esc(T0.name)} · ${PI.money(T0.price)}</p><p class="mb-small">${esc(PI.TANK_TEXT)} ${T0.d} m across; full, the drink stands ${T0.h} m deep over the outlet.</p>`;
      s += `<p class="mb-lab">Size</p><div class="fp-row mb-chips">${Object.keys(PI.TANKS).map(k => `<button data-model="${k}" aria-pressed="${e.model === k}">${esc((PI.TANKS[k].name.match(/[\d,]+ L/) || [k])[0])}</button>`).join('')}</div>`;
      s += `<p class="mb-lab">Level instruments</p>${Object.entries(PI.TANK_OPTS).map(([k, o]) => `<label class="pp-opt"><input type="checkbox" data-opt="${k}" ${e.opts && e.opts[k] ? 'checked' : ''}><span><b>${esc(o.tag + '-' + e.id.slice(2))} ${esc(o.name)}</b> · ${PI.money(o.price)}<small>${esc(o.teaches)}</small></span></label>`).join('')}`;
    } else if (e.kind === 'pump') {
      const d = PI.PUMPS[e.model];
      s += `<p><b>${esc(e.id)}</b> · ${esc(d.name)} (${esc(d.spec)}) · ${PI.money(d.price)}</p><p class="mb-small"><b>Fits:</b> ${esc(d.fits)}. ${esc(d.teaches)}</p>`;
      s += `<p class="mb-lab">Pump</p><div class="pp-pumps">${Object.keys(PI.PUMPS).map(k => `<button data-model="${k}" aria-pressed="${e.model === k}"><b>${esc(pumpShort(k))}</b><small>${esc(PI.PUMPS[k].spec)} · ${PI.money(PI.PUMPS[k].price)}</small></button>`).join('')}</div>`;
      if (d.fam === 'aodd') s += `<p class="mb-lab">Air regulator</p><p>${esc(String((e.set && e.set.air) || d.air))} bar of plant air into the pump (it can't push harder than this)</p><div class="fp-row"><button data-air="-0.5" aria-label="Air down half a bar">−</button><button data-air="0.5" aria-label="Air up half a bar">+</button></div>`;
      s += `<p class="mb-small">Its Hand-Off-Auto switch is on a post by the motor. In Auto it runs while the filler runs; Hand runs it always; Off stops it.</p>`;
    } else if (e.kind === 'hx') {
      const d = PI.HX[e.model], tv = PI.tvOf(e), tvTag = 'TV-' + e.id.slice(2), qw = PI.iceFlow(d, tv) / 3.6;
      // what it would do at the job's pace: the drink it passes on average (the biggest bottle size, at the shift's rate)
      const qMean = Math.max(...ctx.sizes) / 1000 * (ctx.rate || 480) / 900, est = PI.hxSteady(d, qMean, tv);
      s += `<p><b>${esc(e.id)}</b> · ${esc(d.name)} (${esc(d.spec)}) · ${PI.money(d.price)}</p><p class="mb-small">${esc(d.teaches)} ${esc(PI.HX_TEXT)}</p>`;
      s += `<p class="mb-lab">Exchanger</p><div class="pp-pumps">${Object.keys(PI.HX).map(k => `<button data-model="${k}" aria-pressed="${e.model === k}"><b>${esc(PI.HX[k].name.split(' ').pop())}</b><small>${esc(PI.HX[k].spec)} · ${PI.money(PI.HX[k].price)}</small></button>`).join('')}</div>`;
      s += `<p class="mb-lab">${esc(tvTag)}, its ice-water valve (set by hand here; once UCP-1 is in service its loop TIC-${esc(tvTag.slice(3))} drives it to hold the drink at 4.0 °C)</p>
        <p>${tv <= 0.001 ? 'Shut: no ice water goes through' : `${Math.round(tv * 100)}% open: ${qw.toFixed(2)} L/s of ${esc(PI.fC(PI.HEAT.ice).replace('.0 ', ' '))} ice water`}</p>
        <div class="fp-row mb-chips"><button data-tv="-0.05" aria-label="Close it 5%">−5%</button>${[0, 0.5, 0.7, 1].map(v => `<button data-tvset="${v}" aria-pressed="${Math.abs(tv - v) < 0.01}">${v === 0 ? 'Shut' : v === 1 ? 'Open' : Math.round(v * 100) + '%'}</button>`).join('')}<button data-tv="0.05" aria-label="Open it 5%">+5%</button></div>
        <p class="mb-small">At the job's pace (about ${qMean.toFixed(2)} L/s of drink on average) it would send the drink out at about ${esc(PI.fC(est.out))}: ${est.out <= PI.HEAT.cold ? `cold enough (${PI.HEAT.cold} °C or colder keeps the fizz)` : `too warm, it foams above ${PI.HEAT.cold} °C`}. The water test works it out properly, with the pipe after it.</p>`;
    } else s += `<p><b>${esc(e.id)}</b> · ${esc(PI.DRAIN.name)} · ${PI.money(PI.DRAIN.price)}</p><p class="mb-small">${esc(PI.DRAIN.teaches)}</p>`;
    const facing = e.kind === 'hx' ? 'connections facing ' + ['west', 'north', 'east', 'south'][e.rot || 0] : ['outlet facing east', 'outlet facing south', 'outlet facing west', 'outlet facing north'][e.rot || 0].replace('outlet', e.kind === 'pump' ? 'suction' : 'outlet');
    s += `<p class="mb-lab">Where</p><p>At ${n3(e.x)}, ${n3(e.z)} on the plan${e.kind !== 'drain' ? `, ${facing}` : ''}.</p>
      <div class="fp-row"><button data-mv="-0.5,0" aria-label="Move west half a metre">◀</button><button data-mv="0,-0.5" aria-label="Move north half a metre">▲</button><button data-mv="0,0.5" aria-label="Move south half a metre">▼</button><button data-mv="0.5,0" aria-label="Move east half a metre">▶</button>${e.kind !== 'drain' ? '<button id="pp-turn">Turn it</button>' : ''}</div>`;
    s += `<p class="mb-lab">Pipes</p>${PI.PORTS[e.kind].map(k => { const u = used()[e.id + '.' + k]; return `<p class="pp-portline"><span>${esc(portName(e.kind, k).replace(/^./, c => c.toUpperCase()))}:</span> ${u ? `<button data-pick="run:${u}">${esc(u)}</button>` : `<button data-from="${e.id}.${k}">Run a pipe from here</button>`}</p>`; }).join('')}`;
    s += `<div class="fp-row"><button id="pp-del" class="danger">${armed.del ? `Tap again: ${runsOn} pipe${runsOn > 1 ? 's' : ''} come${runsOn > 1 ? '' : 's'} out too` : 'Take it off'}</button></div>`;
    return `<div class="fp-sel">${s}</div>`;
  }
  const KIND_GROUPS = [['Hand valves', ['bfly', 'ball', 'gate', 'globe']], ['Other valves', ['check', 'relief', 'solenoid', 'airop', 'control', 'mixproof']], ['In the line', ['strainer', 'filter', 'mag', 'coriolis']], ['Instruments', ['pi_dia', 'pi_plain', 'pt', 'ps', 'dpt', 'fs_therm', 'fs_paddle', 'tt']]];
  function runCard(r) {
    const gr = C.g.runs[r.id], len = gr ? gr.len : 0;
    let s = `<p><b>${esc(r.id)}</b> · ${esc(sizeName(r.size))} sanitary tube, ${r.h === 'high' ? 'overhead' : 'low along the floor'}${len ? ', ' + PI.fm(len) : ''}</p><p class="mb-small">From ${esc(endName(r.a))} to ${esc(endName(r.b))}.</p>`;
    s += `<p class="mb-lab">Size</p><div class="fp-row mb-chips">${PI.SIZE_IDS.map(k => `<button data-size="${k}" aria-pressed="${r.size === k}">${esc(sizeName(k))}</button>`).join('')}</div><p class="mb-small">${esc(sizeName(r.size))}: ${(PI.SIZES[r.size].id * 1000).toFixed(1)} mm inside, ${PI.money(PI.SIZES[r.size].m)} a metre. A bigger pipe loses less pressure and costs more.</p>`;
    s += `<p class="mb-lab">Height</p><div class="fp-row mb-chips"><button data-h="low" aria-pressed="${r.h === 'low'}">Low, 45 cm up</button><button data-h="high" aria-pressed="${r.h === 'high'}">High, 2.7 m up</button></div><p class="mb-small">${r.h === 'low' ? 'Low pipes are easy to reach, but you can\'t walk across them.' : 'High pipes keep the aisles clear; hand valves on them are out of reach, so put those on the drops.'}</p>`;
    s += `<p class="mb-lab">Insulation</p><div class="fp-row mb-chips"><button data-ins="0" aria-pressed="${!r.ins}">Bare</button><button data-ins="1" aria-pressed="${!!r.ins}">Insulated, from ${PI.money(PI.INSUL)} a metre</button></div><p class="mb-small">${r.ins ? 'Closed-cell insulation with a jacket: cold drink stays cold while the line stands, and the tube doesn\'t sweat.' : 'Cold drink in bare tube warms while the line stands, and the tube sweats and drips on the floor. Insulate the pipe after a heat exchanger.'}</p>`;
    if (gr && gr.of > 1) s += `<div class="fp-row"><button data-route="${r.id}">Other route (${gr.pick + 1} of ${gr.of})</button></div>`;
    if (gr && gr.parts.length) s += `<p class="mb-lab">On it</p><div class="pp-dest">${gr.parts.map(p => `<button data-pick="part:${p.id}">${esc(p.id)} ${esc(short(p.def.name).toLowerCase())}, ${PI.fm(p.s)}</button>`).join('')}</div>`;
    s += `<p class="mb-lab">Add to this pipe</p>${KIND_GROUPS.map(([h, ks]) => `<p class="pp-grp">${esc(h)}</p><div class="mb-cat">${ks.map(k => `<button data-add-part="${k}"><b>${esc(short(PI.PARTS[k].name))}</b><small>${PI.money(PI.PARTS[k].price)}</small></button>`).join('')}</div>`).join('')}`;
    s += `<div class="fp-row"><button data-tee="${r.id}">Tee a pipe off it</button><button id="pp-del" class="danger">${armed.del ? 'Tap again to take it out' : 'Take the pipe out'}</button></div>`;
    return `<div class="fp-sel">${s}</div>`;
  }
  function partCard(fp) {
    const { r, p } = fp, d = PI.PARTS[p.kind], gr = C.g.runs[r.id], gp = gr && gr.parts.find(q => q.id === p.id), y = gp ? gp.pos[1] : 0;
    let s = `<p><b>${esc(p.id)}</b> · ${esc(d.name)} · ${PI.money(d.price)}</p><p class="mb-small">${esc(d.teaches)}</p>`;
    s += `<p class="mb-lab">Where</p><p>${PI.fm(gp ? gp.s : p.s)} along ${esc(r.id)}${gr ? ' (of ' + PI.fm(gr.len) + ')' : ''}, ${PI.fm(y)} up${d.hand && y > PI.HAND_MAX ? ' <b class="pp-bad">: out of reach</b>' : ''}</p>
      <div class="fp-row"><button data-ps="-0.25" aria-label="Back 25 cm">◀◀</button><button data-ps="-0.05" aria-label="Back 5 cm">◀</button><button data-ps="0.05" aria-label="On 5 cm">▶</button><button data-ps="0.25" aria-label="On 25 cm">▶▶</button></div>`;
    if (d.hand || p.kind === 'control') { const o = p.open === undefined ? 1 : p.open; s += `<p class="mb-lab">${d.hand ? 'Handle' : 'Positioner (set by hand: no loop drives this one)'}</p><div class="fp-row mb-chips">${[0, 0.25, 0.5, 0.75, 1].map(v => `<button data-open="${v}" aria-pressed="${Math.abs(o - v) < 0.01}">${v === 0 ? 'Shut' : v === 1 ? 'Open' : Math.round(v * 100) + '%'}</button>`).join('')}</div>`; }
    if (d.relief || p.kind === 'ps') s += `<p class="mb-lab">Set pressure</p><p>${(p.set || 0).toFixed(1)} bar${d.relief ? ': it opens above this' : ': it changes over here'}</p><div class="fp-row"><button data-set="-0.5">−0.5</button><button data-set="-0.1">−0.1</button><button data-set="0.1">+0.1</button><button data-set="0.5">+0.5</button></div>`;
    if (d.check || d.relief) s += `<p class="mb-lab">Which way</p><p class="mb-small">Its arrow points ${p.dir === -1 ? 'back toward the start of the pipe (' + esc(endName(r.a)) + ')' : 'along the pipe, toward ' + esc(endName(r.b))}.</p><div class="fp-row"><button id="pp-flip">Turn it round</button></div>`;
    s += `<div class="fp-row"><button data-pick="run:${r.id}">The pipe it is on</button><button id="pp-del" class="danger">Take it off</button></div>`;
    return `<div class="fp-sel">${s}</div>`;
  }
  function testHTML() {
    const f = job(), t = PI.testOf(f, ctx);
    if (!last) return t ? `<h3>Water test</h3><p class="mb-meas ${t.pass ? 'y' : 'n'}">${t.pass ? 'This system passed its water test.' : 'This system failed its water test.'} Test it again to see the charts.</p>` : '';
    let s = `<h3 id="pp-results">Water test: ${last.pass ? 'passed' : 'failed'}</h3><ul class="fp-checks">${last.lines.map(l => `<li class="${l.pass ? 'y' : 'n'}">${esc(l.text)}</li>`).join('')}</ul>`;
    if (last.notes.length) s += `<p class="mb-lab">Notes</p><ul class="fp-notes">${last.notes.map(t => `<li>${esc(t)}</li>`).join('')}</ul>`;
    s += traceSVG(last) + heatSVG(last);
    for (const pt of last.points || []) s += curveSVG(pt);
    return s;
  }

  // ---------- Changes ----------
  const eqOf = id => S.eq.find(e => e.id === id);
  const runOf = id => S.runs.find(r => r.id === id);
  const findPart = id => { for (const r of S.runs) { const p = r.parts.find(q => q.id === id); if (p) return { r, p }; } return null; };
  function soon() { if (queued) return; queued = requestAnimationFrame(() => { queued = 0; if (!el.hidden) update(true); }); }
  function update(light) {
    if (queued) { cancelAnimationFrame(queued); queued = 0; }
    C = PI.checks(S, ctx);
    if (view === 'plan') { const d = $('#pp-dyn'); if (d) d.innerHTML = dynSVG(); }
    else { const p = $('#pp-pid'); if (p) { const r = pidSVG(); p.innerHTML = r.svg; p.setAttribute('viewBox', r.vb.join(' ')); } }
    if (!light) {
      const sd = $('#pp-side'), key = conn ? 'conn' : sel ? sel.k + sel.id : '';
      if (sd) { const y = key !== sideKey ? 0 : sd.scrollTop; sideKey = key; sd.innerHTML = sideHTML(); sd.scrollTop = y; bindSide(); }
    }
    status();
  }
  function status() {
    const f = job(), t = PI.testOf(f, ctx), inst = PI.installed(f), same = !!(inst && C.ok && PI.keyOf(inst) === PI.keyOf(S) && PI.sameSpot(f, ctx));
    const bad = C.checks.filter(c => !c.ok).length;
    const st = $('#pp-status');
    if (st) {
      const ok = same || (t && t.pass) || (!bad && !t);
      st.className = 'fp-status ' + (testing ? '' : ok ? 'y' : 'n');
      st.textContent = testing ? 'Testing…' : same ? '✓ In service' : t && t.pass ? '✓ Passed its test' : bad ? `✗ ${bad} check${bad > 1 ? 's' : ''} to fix` : t ? '✗ Failed its test' : '✓ Ready to test';
    }
    const tb = $('#pp-test'); if (tb) { tb.disabled = testing || !C.ready; tb.title = C.ready ? 'Run the commissioning water test' : 'Pipe a tank, a pump and the filler together first'; }
    const ib = $('#pp-install'); if (ib) { ib.disabled = same || !(t && t.pass); ib.textContent = same ? 'In service' : 'Put it in service'; ib.title = same ? 'Your filler draws its drink from this system' : t && t.pass ? 'Feed your filler from this system' : 'It has to pass its water test first'; }
    el.querySelectorAll('[data-view]').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === view));
  }
  function save() { const g = G(), f = job(); PI.setDraft(f, S); S = clone(PI.draft(f)); f.changed = Date.now(); g.persist(); }
  function edit(fn) { fn(); last = null; save(); if (sel && !(sel.k === 'eq' ? eqOf(sel.id) : sel.k === 'run' ? runOf(sel.id) : findPart(sel.id))) sel = null; update(); }
  function arm(k) { armed[k] = true; update(); setTimeout(() => { if (armed[k]) { armed[k] = false; if (!el.hidden) update(); } }, 3000); }
  function freeSpot(e) {
    const g = C.g, things = g.things.map(t => t.r).concat(S.eq.map(o => PI.footprint(o))).concat(g.blocks);
    const [bx, bz] = F.toW(ctx.filler.q, ctx.filler.hx, -3.2), cands = [];
    for (let dx = -9; dx <= 9; dx += 0.5) for (let dz = -9; dz <= 9; dz += 0.5) cands.push([Math.round((bx + dx) * 2) / 2, Math.round((bz + dz) * 2) / 2]);
    cands.sort((a, b) => Math.hypot(a[0] - bx, a[1] - bz) - Math.hypot(b[0] - bx, b[1] - bz));
    for (const [x, z] of cands) {
      const r = PI.footprint(Object.assign({}, e, { x, z })), pad = [r[0] - 0.7, r[1] + 0.7, r[2] - 0.7, r[3] + 0.7];
      if (r[0] < H.x0 + 0.4 || r[1] > H.x1 - 0.4 || r[2] < H.z0 + 0.4 || r[3] > H.z1 - 0.4) continue;
      if (!things.some(t => ov(pad, t))) return [x, z];
    }
    return [Math.round(bx * 2) / 2, Math.round(bz * 2) / 2];
  }
  function addEq(kind) {
    if (S.eq.length >= PI.MAX.eq) { G().toast('That is all the equipment this system can hold.'); return; }
    const id = PI.nextTag(S, PI.PREFIX[kind]), e = { id, kind, x: 0, z: 0, rot: ctx.filler.q.dir > 0 ? 1 : 3 };
    if (kind === 'tank') { e.model = 't2000'; e.opts = { lsl: 0, lsh: 0, lt: 0 }; }
    if (kind === 'pump') { e.model = 'sc15'; e.set = {}; }
    if (kind === 'hx') { e.model = 'phe25'; e.set = { tv: PI.TV_DEF }; }
    [e.x, e.z] = freeSpot(e);
    edit(() => { S.eq.push(e); sel = { k: 'eq', id }; });
  }
  // pipes on what comes out go too (and the pipes teed onto those)
  function cutRuns(gone) {
    let grew = true;
    while (grew) { grew = false; for (const r of S.runs) if (!gone.has(r.id) && [r.a, r.b].some(x => x && x.run && gone.has(x.run))) { gone.add(r.id); grew = true; } }
    S.runs = S.runs.filter(r => !gone.has(r.id));
  }
  function removeSel() {
    if (!sel) return;
    if (sel.k === 'eq') edit(() => { const id = sel.id; S.eq = S.eq.filter(e => e.id !== id); cutRuns(new Set(S.runs.filter(r => [r.a, r.b].some(x => x && x.eq === id)).map(r => r.id))); sel = null; });
    else if (sel.k === 'run') edit(() => { cutRuns(new Set([sel.id])); sel = null; });
    else if (sel.k === 'part') { const fp = findPart(sel.id); if (fp) edit(() => { fp.r.parts = fp.r.parts.filter(p => p !== fp.p); sel = { k: 'run', id: fp.r.id }; }); }
  }
  const unpick = id => { for (const r of S.runs) if ([r.a, r.b].some(x => x && x.eq === id)) r.pick = -1; };
  function moveEq(dx, dz) {
    const e = sel && sel.k === 'eq' && eqOf(sel.id); if (!e) return;
    edit(() => { e.x = Math.max(H.x0, Math.min(H.x1, e.x + dx)); e.z = Math.max(H.z0, Math.min(H.z1, e.z + dz)); unpick(e.id); });
  }
  function turnEq() { const e = sel && sel.k === 'eq' && eqOf(sel.id); if (!e || e.kind === 'drain') return; edit(() => { e.rot = ((e.rot || 0) + 1) % 4; unpick(e.id); }); }
  function startConn(from) {
    if (from.eq && used()[from.eq + '.' + from.port]) { G().toast(`${endName(from).replace(/^./, c => c.toUpperCase())} already has ${used()[from.eq + '.' + from.port]} on it. Tap that pipe and tee off it instead.`); return; }
    if (S.runs.length >= PI.MAX.runs) { G().toast('That is all the pipes this system can hold.'); return; }
    conn = { from }; sel = null; update();
  }
  function finishConn(to) {
    const from = conn.from; conn = null;
    const same = (a, b) => a && b && (a.run ? b.run === a.run && Math.abs(a.s - b.s) < 0.3 : a.eq === b.eq && a.port === b.port);
    if (same(from, to) || (from.run && to.run && from.run === to.run)) { update(); return; }
    const tk = e => e && e.eq && eqOf(e.eq), suct = e => e && ((tk(e) && tk(e).kind === 'tank' && e.port === 'out') || e.port === 'suction');
    const high = [from, to].some(e => e && (e.eq === 'filler' || (tk(e) && tk(e).kind === 'tank' && e.port === 'in')));
    const id = PI.nextTag(S, 'L');
    edit(() => { S.runs.push({ id, a: from, b: to, size: [from, to].some(suct) ? '2' : '1.5', h: high && ![from, to].some(suct) ? 'high' : 'low', pick: -1, parts: [] }); sel = { k: 'run', id }; });
  }
  function teesOn(rid) { const o = []; for (const r of S.runs) for (const k of ['a', 'b']) if (r[k] && r[k].run === rid) o.push(r[k].s); return o; }
  function addPart(kind) {
    const r = sel && sel.k === 'run' && runOf(sel.id), d = PI.PARTS[kind]; if (!r || !d) return;
    if (r.parts.length >= PI.MAX.parts) { G().toast('That is all the parts one pipe can hold.'); return; }
    const gr = C.g.runs[r.id], len = gr ? gr.len : 1, taken = r.parts.map(p => p.s).concat(teesOn(r.id)), free = s => taken.every(t => Math.abs(t - s) >= 0.2);
    let s = null;
    // a hand valve goes where you can reach it: the first free spot from the start of the pipe between 0.8 and 1.6 m up
    if (d.hand && gr && gr.pts.length) for (let q = 0.1; q <= len - 0.1 && s === null; q += 0.05) { const y = PI.pointAt(gr.pts, q).p[1]; if (y >= 0.8 && y <= 1.6 && free(q)) s = q; }
    if (s === null) {
      const cuts = [0.1].concat(taken, [Math.max(0.2, len - 0.1)]).sort((a, b) => a - b); let bw = -1;
      for (let i = 1; i < cuts.length; i++) if (cuts[i] - cuts[i - 1] > bw) { bw = cuts[i] - cuts[i - 1]; s = (cuts[i] + cuts[i - 1]) / 2; }
    }
    const id = PI.nextTag(S, d.tag), p = { id, kind, s: Math.round(s * 100) / 100 };
    if (d.hand || kind === 'control') p.open = 1; if (d.relief) p.set = 3; if (kind === 'ps') p.set = 0.5; if (d.check || d.relief) p.dir = 1;
    edit(() => { r.parts.push(p); sel = { k: 'part', id }; });
  }
  function nudgePart(ds) {
    const fp = sel && sel.k === 'part' && findPart(sel.id); if (!fp) return;
    const gr = C.g.runs[fp.r.id], len = gr ? gr.len : 0;
    edit(() => { fp.p.s = Math.round(Math.max(0, Math.min(len, fp.p.s + ds)) * 100) / 100; });
  }
  // a point on the plan to metres along a run (a riser, seen end on from above, gives its middle)
  function sOnRun(gr, x, z) {
    let best = { d: Infinity, s: 0 }, acc = 0;
    for (let i = 1; i < gr.pts.length; i++) {
      const a = gr.pts[i - 1], b = gr.pts[i], L3 = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), dx = b[0] - a[0], dz = b[2] - a[2], L2 = dx * dx + dz * dz;
      if (L2 > 1e-9) { const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[2]) * dz) / L2)), d = Math.hypot(x - a[0] - dx * t, z - a[2] - dz * t); if (d < best.d) best = { d, s: acc + t * L3 }; }
      else { const d = Math.hypot(x - a[0], z - a[2]); if (d < best.d) best = { d, s: acc + L3 / 2 }; }
      acc += L3;
    }
    return best;
  }

  // ---------- Test, put in service ----------
  function test() {
    if (testing || !C || !C.ready) return;
    testing = true; status();
    setTimeout(() => {
      const g = G(), f = job(); let r = null;
      try { r = PI.commission(S, ctx); } catch (e) { console.error(e); }
      testing = false;
      if (!r) { g.toast('The water test could not run.', 'bad'); update(); return; }
      last = r; PI.saveTest(f, r); g.persist();
      g.toast(r.pass ? 'It passed its water test. Put it in service to feed your filler from it.' : 'It failed its water test. The results say what went wrong.', r.pass ? 'ok' : 'bad');
      sideKey = 'results'; update();
      const h = $('#pp-results'); if (h) h.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }, 30);
  }
  function install() {
    const g = G(), f = job();
    if (!PI.install(f, ctx)) { g.toast('Only a system that passes its water test goes in service. Test it first.', 'bad'); return; }
    f.changed = Date.now(); g.persist();
    try { sessionStorage.setItem('plcfactory.boot', 'play'); sessionStorage.setItem('plcfactory.facpipe', '1'); } catch (e) { /* ignore */ }
    g.toast('Putting your piping in service…', 'ok'); setTimeout(() => location.reload(), 300);
  }
  function uninstall() {
    const g = G(), f = job(); PI.uninstall(f); f.changed = Date.now(); g.persist();
    try { sessionStorage.setItem('plcfactory.boot', 'play'); } catch (e) { /* ignore */ }
    g.toast('Taking your piping out of service: the filler goes back on its temporary tote…', 'ok'); setTimeout(() => location.reload(), 300);
  }

  // ---------- Input ----------
  function shell() {
    return `<div class="fp-bar"><b>PIPE</b><span class="fp-title">${esc(job().name)}: pipe the product to the filler</span>${P.airPlan || P.sumpPlan ? `<span class="pp-views"><button data-sys="product" aria-pressed="true">Product</button>${P.airPlan ? '<button data-sys="air" aria-pressed="false">Air</button>' : ''}${P.sumpPlan ? '<button data-sys="sump" aria-pressed="false">Sump</button>' : ''}</span>` : ''}<span class="pp-views"><button data-view="plan">Plan</button><button data-view="pid">P&amp;ID</button></span><span class="sp"></span>
      <button id="pp-status" class="fp-status"></button><button id="pp-test" class="primary">Test it</button><button id="pp-install">Put it in service</button><button id="pp-3d">See it in 3D</button><button id="pp-close">Close</button></div>
      <div class="fp-main"><div class="fp-map pp-map">${view === 'plan' ? `<svg id="pp-svg" viewBox="${vb.map(n3).join(' ')}" preserveAspectRatio="xMidYMid meet" role="application" aria-label="Floor plan round your line, seen from above, with the door at the bottom. Drag a tank, pump or heat exchanger to move it, a valve along its pipe, or the floor to look round." tabindex="0">
        <defs><marker id="pp-ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="#56626c"/></marker></defs>
        <g>${staticSVG()}</g><g id="pp-dyn"></g></svg>
        <div class="pp-zoom"><button data-zoom="0.8" aria-label="Zoom in">+</button><button data-zoom="1.25" aria-label="Zoom out">−</button><button data-zoom="fit">Fit</button><button data-zoom="hall">Hall</button></div>`
        : `<svg id="pp-pid" class="pp-pid" viewBox="0 0 800 500" preserveAspectRatio="xMidYMid meet" role="img" aria-label="P&ID of your product piping"></svg>`}</div><div class="fp-side" id="pp-side"></div></div>`;
  }
  function toWorld(svg, e) { const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY; const r = pt.matrixTransform(svg.getScreenCTM().inverse()); return [r.x, r.y]; }
  function setView(v) { if (v === view) return; view = v; drag = null; el.innerHTML = shell(); bindShell(); update(); }
  function bindShell() {
    $('#pp-close').onclick = close; $('#pp-test').onclick = test; $('#pp-install').onclick = install; $('#pp-3d').onclick = look3D;
    $('#pp-status').onclick = () => { const c = $('#pp-results') || $('#pp-side .fp-checks'); if (c) c.scrollIntoView({ block: 'start', behavior: 'smooth' }); };
    el.querySelectorAll('[data-view]').forEach(b => b.onclick = () => setView(b.dataset.view));
    el.querySelectorAll('[data-sys]').forEach(b => b.onclick = () => { if (b.dataset.sys === 'air' && P.airPlan) { close(); P.airPlan.open(); } else if (b.dataset.sys === 'sump' && P.sumpPlan) { close(); P.sumpPlan.open(); } });
    el.querySelectorAll('[data-zoom]').forEach(b => b.onclick = () => { const z = b.dataset.zoom; if (z === 'fit') { vb = fitBox(); setVB(); } else if (z === 'hall') { vb = FULL.slice(); setVB(); } else zoom(+z); });
    const pid = $('#pp-pid');
    if (pid) pid.addEventListener('click', e => { const g = e.target.closest('[data-sel]'); if (!g) return; const [k, id] = g.dataset.sel.split(':'); sel = { k, id }; conn = null; update(); });
    const svg = $('#pp-svg'); if (!svg) return;
    svg.addEventListener('wheel', e => { e.preventDefault(); zoom(e.deltaY > 0 ? 1.15 : 0.87, toWorld(svg, e)); }, { passive: false });
    const cap = id => { try { svg.setPointerCapture(id); } catch (err) { /* a pointer that is already gone */ } };
    const fingers = new Map(); // touches on the plan: two make a pinch
    const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]) || 1; };
    svg.addEventListener('pointerdown', e => {
      if (e.pointerType === 'touch') fingers.set(e.pointerId, [e.clientX, e.clientY]);
      if (fingers.size === 2) { // a second finger: pinch to zoom round the middle (what the first finger was dragging stays where it is now)
        if (drag && drag.moved && (drag.k === 'eq' || drag.k === 'part')) { last = null; save(); update(); }
        const [a, b] = [...fingers.values()];
        drag = { k: 'pinch', d0: spread(), vb0: vb.slice(), c: toWorld(svg, { clientX: (a[0] + b[0]) / 2, clientY: (a[1] + b[1]) / 2 }) };
        e.preventDefault(); return;
      }
      if (drag && drag.k === 'pinch') return;
      const w = toWorld(svg, e), port = e.target.closest('[data-port]'), g = e.target.closest('[data-sel]');
      if (port) {
        const [eq, k] = port.dataset.port.split('.'), end = { eq, port: k };
        if (conn) { if (!used()[port.dataset.port]) finishConn(end); else G().toast('That port already has a pipe on it.'); e.preventDefault(); return; }
        const q = eqOf(eq);
        drag = { k: 'port', end, id: eq, dx: q ? w[0] - q.x : 0, dz: q ? w[1] - q.z : 0, sx: e.clientX, sy: e.clientY, moved: false, pid: e.pointerId };
        cap(e.pointerId); e.preventDefault(); return;
      }
      if (g) {
        const [k, id] = g.dataset.sel.split(':');
        if (conn) { if (k === 'run') { const gr = C.g.runs[id]; if (gr) finishConn({ run: id, s: Math.round(sOnRun(gr, w[0], w[1]).s * 100) / 100 }); } e.preventDefault(); return; }
        sel = { k, id };
        if (k === 'eq') { const q = eqOf(id); drag = { k, id, dx: w[0] - q.x, dz: w[1] - q.z, moved: false, pid: e.pointerId }; }
        else if (k === 'part') drag = { k, id, moved: false, pid: e.pointerId };
        else drag = null;
        if (drag) cap(e.pointerId);
        e.preventDefault(); update(); return;
      }
      // the floor: pan (a tap lets go of what was picked)
      const m = svg.getScreenCTM();
      drag = { k: 'pan', sx: e.clientX, sy: e.clientY, vb0: vb.slice(), scale: m ? m.a : 1, moved: false, pid: e.pointerId };
      cap(e.pointerId);
    });
    svg.addEventListener('pointermove', e => {
      if (fingers.has(e.pointerId)) fingers.set(e.pointerId, [e.clientX, e.clientY]);
      if (drag && drag.k === 'pinch') {
        if (fingers.size < 2) return;
        const k = drag.d0 / spread(), v0 = drag.vb0, c = drag.c, w = v0[2] * k, h = v0[3] * k;
        vb = clampVB([c[0] - (c[0] - v0[0]) / v0[2] * w, c[1] - (c[1] - v0[1]) / v0[3] * h, w, h]); setVB(); return;
      }
      if (!drag || e.pointerId !== drag.pid) return;
      if (drag.k === 'pan') {
        const dx = (e.clientX - drag.sx) / drag.scale, dz = (e.clientY - drag.sy) / drag.scale;
        if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 4) return;
        drag.moved = true; vb = clampVB([drag.vb0[0] - dx, drag.vb0[1] - dz, drag.vb0[2], drag.vb0[3]]); setVB(); return;
      }
      const w = toWorld(svg, e);
      if (drag.k === 'port') { if (Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 6 || !eqOf(drag.id)) return; drag.k = 'eq'; sel = { k: 'eq', id: drag.id }; }
      if (drag.k === 'eq') {
        const q = eqOf(drag.id); if (!q) return;
        const nx = Math.round((w[0] - drag.dx) * 2) / 2, nz = Math.round((w[1] - drag.dz) * 2) / 2;
        if (nx === q.x && nz === q.z) return;
        q.x = Math.max(H.x0, Math.min(H.x1, nx)); q.z = Math.max(H.z0, Math.min(H.z1, nz)); unpick(q.id); drag.moved = true; soon();
      } else if (drag.k === 'part') {
        const fp = findPart(drag.id), gr = fp && C.g.runs[fp.r.id]; if (!gr) return;
        const s = Math.round(Math.max(0, Math.min(gr.len, sOnRun(gr, w[0], w[1]).s)) * 20) / 20;
        if (Math.abs(s - fp.p.s) < 1e-6) return;
        fp.p.s = s; drag.moved = true; soon();
      }
    });
    const end = e => {
      fingers.delete(e.pointerId);
      if (drag && drag.k === 'pinch') { if (!fingers.size) drag = null; return; }
      if (!drag || e.pointerId !== drag.pid) return;
      const d = drag; drag = null;
      if (d.k === 'pan') { if (!d.moved && (sel || conn)) { sel = null; update(); } return; }
      if (d.k === 'port') { startConn(d.end); return; }
      if (d.moved) { last = null; save(); update(); }
    };
    svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
  }
  function bindSide() {
    const s = $('#pp-side'), on = (id, fn) => { const b = s.querySelector('#' + id); if (b) b.onclick = fn; };
    s.querySelectorAll('[data-add-eq]').forEach(b => b.onclick = () => addEq(b.dataset.addEq));
    s.querySelectorAll('[data-add-part]').forEach(b => b.onclick = () => addPart(b.dataset.addPart));
    s.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => { const [k, id] = b.dataset.pick.split(':'); sel = { k, id }; update(); });
    s.querySelectorAll('[data-from]').forEach(b => b.onclick = () => { const [eq, port] = b.dataset.from.split('.'); startConn({ eq, port }); });
    s.querySelectorAll('[data-to]').forEach(b => b.onclick = () => { const [eq, port] = b.dataset.to.split('.'); finishConn({ eq, port }); });
    s.querySelectorAll('[data-tee]').forEach(b => b.onclick = () => { const gr = C.g.runs[b.dataset.tee]; if (gr) startConn({ run: b.dataset.tee, s: Math.round(gr.len / 2 * 100) / 100 }); });
    s.querySelectorAll('[data-mv]').forEach(b => b.onclick = () => { const [dx, dz] = b.dataset.mv.split(',').map(Number); moveEq(dx, dz); });
    s.querySelectorAll('[data-model]').forEach(b => b.onclick = () => { const e = sel && eqOf(sel.id); if (!e) return; edit(() => { e.model = b.dataset.model; if (e.kind === 'pump') e.set = PI.PUMPS[e.model].fam === 'aodd' ? { air: PI.PUMPS[e.model].air } : {}; unpick(e.id); }); });
    s.querySelectorAll('[data-opt]').forEach(b => b.onchange = () => { const e = sel && eqOf(sel.id); if (!e) return; edit(() => { e.opts = Object.assign({}, e.opts, { [b.dataset.opt]: b.checked ? 1 : 0 }); }); });
    s.querySelectorAll('[data-air]').forEach(b => b.onclick = () => { const e = sel && eqOf(sel.id); if (!e) return; edit(() => { const a = (e.set && e.set.air) || PI.PUMPS[e.model].air; e.set = { air: Math.max(1, Math.min(7, a + +b.dataset.air)) }; }); });
    s.querySelectorAll('[data-tv]').forEach(b => b.onclick = () => { const e = sel && eqOf(sel.id); if (!e || e.kind !== 'hx') return; edit(() => { e.set = { tv: Math.round(Math.max(0, Math.min(1, PI.tvOf(e) + +b.dataset.tv)) * 20) / 20 }; }); });
    s.querySelectorAll('[data-tvset]').forEach(b => b.onclick = () => { const e = sel && eqOf(sel.id); if (!e || e.kind !== 'hx') return; edit(() => { e.set = { tv: +b.dataset.tvset }; }); });
    s.querySelectorAll('[data-ins]').forEach(b => b.onclick = () => { const r = sel && runOf(sel.id); if (r) edit(() => { if (+b.dataset.ins) r.ins = 1; else delete r.ins; }); });
    s.querySelectorAll('[data-size]').forEach(b => b.onclick = () => { const r = sel && runOf(sel.id); if (r) edit(() => { r.size = b.dataset.size; }); });
    s.querySelectorAll('[data-h]').forEach(b => b.onclick = () => { const r = sel && runOf(sel.id); if (r) edit(() => { r.h = b.dataset.h; r.pick = -1; }); });
    s.querySelectorAll('[data-route]').forEach(b => b.onclick = () => { const r = runOf(b.dataset.route), gr = C.g.runs[b.dataset.route]; if (r && gr) edit(() => { r.pick = (gr.pick + 1) % gr.of; }); });
    s.querySelectorAll('[data-ps]').forEach(b => b.onclick = () => nudgePart(+b.dataset.ps));
    s.querySelectorAll('[data-open]').forEach(b => b.onclick = () => { const fp = sel && findPart(sel.id); if (fp) edit(() => { fp.p.open = +b.dataset.open; }); });
    s.querySelectorAll('[data-set]').forEach(b => b.onclick = () => { const fp = sel && findPart(sel.id); if (fp) edit(() => { const lo = fp.p.kind === 'ps' ? 0.1 : 0.3; fp.p.set = Math.round(Math.max(lo, Math.min(10, (fp.p.set || 0) + +b.dataset.set)) * 10) / 10; }); });
    on('pp-flip', () => { const fp = sel && findPart(sel.id); if (fp) edit(() => { fp.p.dir = fp.p.dir === -1 ? 1 : -1; }); });
    on('pp-turn', turnEq);
    on('pp-cancel', () => { conn = null; update(); });
    on('pp-del', () => {
      const needs = sel && ((sel.k === 'eq' && S.runs.some(r => [r.a, r.b].some(x => x && x.eq === sel.id))) || (sel.k === 'run' && (runOf(sel.id) || {}).parts && runOf(sel.id).parts.length));
      if (needs && !armed.del) return arm('del'); armed.del = false; removeSel();
    });
    on('pp-start', () => { edit(() => { S = PI.suggest(ctx); sel = null; }); vb = fitBox(); setVB(); });
    on('pp-suggest', () => { if ((S.eq.length || S.runs.length) && !armed.suggest) return arm('suggest'); armed.suggest = false; edit(() => { S = PI.suggest(ctx); sel = null; }); vb = fitBox(); setVB(); });
    on('pp-clear', () => { if (!armed.clear) return arm('clear'); armed.clear = false; edit(() => { S = { v: 1, eq: [], runs: [] }; sel = null; }); });
    on('pp-uninst', () => { if (!armed.uninst) return arm('uninst'); armed.uninst = false; uninstall(); });
  }
  // Keys while the planner is open: arrows move what you picked (a tank or pump half a metre, a part 5 cm along its
  // pipe; Shift for more), R turns it, Delete takes it off, T tests, P switches plan and P&ID, Escape lets go and closes
  function key(e) {
    if (peek) { if (e.key === 'Escape') back(); return; }
    if (/INPUT|SELECT|TEXTAREA/.test((document.activeElement || {}).tagName || '') && document.activeElement.type !== 'checkbox') return;
    if (e.key === 'Escape') { if (conn) { conn = null; update(); } else if (sel) { sel = null; update(); } else close(); return; }
    const big = e.shiftKey, mv = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (mv && sel) { e.preventDefault(); if (sel.k === 'eq') moveEq(mv[0] * (big ? 1 : 0.5), mv[1] * (big ? 1 : 0.5)); else if (sel.k === 'part') nudgePart((mv[0] || -mv[1]) * (big ? 0.25 : 0.05)); return; }
    if ((e.key === 'r' || e.key === 'R') && sel && sel.k === 'eq') { turnEq(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { e.preventDefault(); removeSel(); return; }
    if ((e.key === 't' || e.key === 'T') && !e.ctrlKey && !e.metaKey) { test(); return; }
    if ((e.key === 'p' || e.key === 'P') && !e.ctrlKey && !e.metaKey) setView(view === 'plan' ? 'pid' : 'plan');
  }

  P.pipePlan = { open, close, isOpen, covers, key, peeking: () => peek, state: () => ({ sys: S, ctx, C, sel, conn, last, view, testing, vb }) };
})(window);
