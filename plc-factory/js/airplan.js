/* PLC Factory - step 6, Part 3b: "Pipe the air", the compressed air planner. A top-down plan of the hall: put
 * compressors, the receiver and the dryer on the pads in the compressor room, run the air header from the header outlet
 * (where the capped stub comes out of the room) overhead at 3.4 m, and drop a pipe to each machine that uses air, with
 * a ball valve and a filter-regulator on each drop (and oil-free, sterile filters on the rinser's). Parts on a drop are
 * listed beside it with their heights, so you can see what you can reach. The checks say what is wrong as you go; Test
 * it runs the air test (air.js: a leak-down, 5 minutes of the machines' air at your job's rate, 25 more minutes in the room) and Put it in
 * service feeds the line from it instead of the rented compressor outside. The P&ID view draws the same system the way
 * a plant drawing does. Saved in save.factory.pipes.air.draft (FORMAT.md, "Your compressed air (Part 3b)").
 */
(function (root) {
  'use strict';
  const P = root.PLCF, A = P.AIR, F = P.FACTORY, PI = P.PIPE, G = () => P.game;
  if (!A || !F || !PI) return;
  const H = F.HALL, RM = H.comp;
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const n3 = v => (Math.round(v * 1000) / 1000).toString();
  const clone = o => JSON.parse(JSON.stringify(o));
  const ov = (a, b) => a[0] < b[1] && b[0] < a[1] && a[2] < b[3] && b[2] < a[3];
  const el = document.createElement('div'); el.id = 'apln'; el.hidden = true;
  el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Pipe the compressed air');
  document.body.appendChild(el);
  const bar = document.createElement('div'); bar.id = 'ap-peek'; bar.hidden = true; document.body.appendChild(bar);
  let S = null, ctx = null, C = null, sel = null, drag = null, armed = {}, last = null, view = 'plan', conn = null, peek = false, queued = 0, testing = false, walkBack = false, vb = null, sideKey = '';
  const job = () => G().save.factory;
  const FULL = [H.x0 - 0.8, H.z0 - 0.8, H.x1 - H.x0 + 1.6, H.z1 - H.z0 + 1.6];
  const PADS = A.padsAt(), STUB = A.stub();
  const SHORT = { ball: 'Ball valve', fr: 'Filter-regulator', coal: 'Coalescing filter', carbon: 'Carbon filter', sterile: 'Sterile filter', lube: 'Lubricator', drain: 'Drip leg', pi: 'Gauge', pt: 'Pressure transmitter', psl: 'Low-pressure switch', ft: 'Flow meter' };
  const KIND_GROUPS = [['Valves and regulators', ['ball', 'fr']], ['Filters', ['coal', 'carbon', 'sterile', 'lube']], ['Instruments', ['pi', 'pt', 'psl', 'ft', 'drain']]];
  const sizeName = s => A.SIZES[s].name;
  const userOf = id => ctx.users.find(u => u.id === id) || null;
  const uName = u => u.kind === 'mach' ? u.name : u.id + ' air-operated pump';
  const compShort = m => { const d = A.COMPS[m]; return A.COMP_KINDS[d.kind] + ', ' + d.spec.split(',')[0]; };

  // ---------- Open, close, look in 3D ----------
  function open() {
    const g = G(), f = job();
    if (!f) { if (P.factoryUI) P.factoryUI.open('job'); g.toast('First pick what your factory makes, on the job board.'); return; }
    const c = A.ctxOf(f);
    if (!c) { g.toast('Build your line first (Plan the line): the air header runs to its machines.'); return; }
    ctx = c;
    S = clone(A.draft(f) || A.installed(f) || A.empty());
    sel = null; drag = null; armed = {}; conn = null; peek = false; view = 'plan'; last = null; sideKey = '';
    if (document.pointerLockElement) document.exitPointerLock();
    if (g.clearKeys) g.clearKeys();
    if (P.factoryUI && P.factoryUI.isOpen()) P.factoryUI.close();
    if (P.factoryPlan && P.factoryPlan.isOpen()) P.factoryPlan.close();
    if (P.machineBuilder && P.machineBuilder.isOpen()) P.machineBuilder.close();
    if (P.pipePlan && P.pipePlan.isOpen()) P.pipePlan.close();
    if (P.sumpPlan && P.sumpPlan.isOpen()) P.sumpPlan.close();
    if (document.body.classList.contains('term') && g.closeTerm) g.closeTerm();
    walkBack = !!(g.scene && g.scene.mode === 'walk');
    C = A.checks(S, ctx); vb = fitBox();
    el.hidden = false; document.body.classList.add('apopen');
    el.innerHTML = shell(); bindShell(); vb = fitBox(); setVB(); update(); // fitted again now the plan has its size on screen
    const b = $('#ap-close'); if (b) b.focus();
  }
  function close() {
    if (el.hidden && bar.hidden) return;
    el.hidden = true; bar.hidden = true; peek = false; drag = null; conn = null;
    document.body.classList.remove('apopen', 'appeek');
    const g = G(), S3 = g.scene; if (S3 && S3.clearAirDraft) S3.clearAirDraft();
    if (walkBack && S3 && S3.mode === 'orbit') g.setMode('walk');
  }
  const isOpen = () => !el.hidden || !bar.hidden;
  const covers = () => !el.hidden;
  function look3D() {
    const g = G(), S3 = g.scene; if (!S3) return;
    peek = true; el.hidden = true; bar.hidden = false; document.body.classList.add('appeek');
    const bad = C.checks.filter(c => !c.ok).length;
    bar.innerHTML = `<span>${C.ok ? 'Your air system passes every check.' : bad + ' check' + (bad > 1 ? 's' : '') + ' to fix. Red is in the way, out of reach or missing.'} The header runs 3.4 m up.</span><button id="ap-back" class="primary">Back to the plan</button>`;
    $('#ap-back').onclick = back;
    if (S3.mode !== 'orbit') g.setMode('orbit');
    if (S3.showAirDraft) S3.showAirDraft(S, ctx, C.bad);
    if (S3.pipeGoal) S3.goal = S3.pipeGoal(fitBox(), S3.airDraftFocus); else if (S3.hallGoal) S3.goal = S3.hallGoal();
  }
  function back() { peek = false; bar.hidden = true; el.hidden = false; document.body.classList.remove('appeek'); const S3 = G().scene; if (S3 && S3.clearAirDraft) S3.clearAirDraft(); update(); }

  // ---------- The view box ----------
  function fitBox() {
    const xs = [RM.x0 - 2, RM.x1], zs = [RM.z0, RM.z1 + 1];
    for (const u of ctx.users) { xs.push(u.x); zs.push(u.z); }
    if (C) for (const id in C.g.runs) for (const p of C.g.runs[id].pts) { xs.push(p[0]); zs.push(p[2]); }
    const x0 = Math.min(...xs) - 2, x1 = Math.max(...xs) + 2, z0 = Math.min(...zs) - 2, z1 = Math.max(...zs) + 2;
    const svg = $('#ap-svg'), r = svg && svg.getBoundingClientRect(), pw = r && r.width > 50 ? r.width / 36 : 20, ph = r && r.height > 50 ? r.height / 36 : 13;
    const w = Math.max(Math.min(20, pw), x1 - x0), h = Math.max(Math.min(13, ph), z1 - z0);
    return clampVB([(x0 + x1) / 2 - w / 2, (z0 + z1) / 2 - h / 2, w, h]);
  }
  const roomBox = () => clampVB([RM.x0 - 3.5, RM.z0 - 0.8, RM.x1 - RM.x0 + 4.3, RM.z1 - RM.z0 + 2.4]);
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
  function setVB() { const s = $('#ap-svg'); if (s) s.setAttribute('viewBox', vb.map(n3).join(' ')); }

  // ---------- The plan (world metres: x to the right, z down, the door at the bottom) ----------
  const R = (r, cls, extra) => `<rect x="${n3(r[0])}" y="${n3(r[2])}" width="${n3(r[1] - r[0])}" height="${n3(r[3] - r[2])}" class="${cls}"${extra || ''}/>`;
  const T = (x, z, t, cls, extra) => `<text x="${n3(x)}" y="${n3(z)}" class="${cls}"${extra || ''}>${esc(t)}</text>`;
  function staticSVG() {
    const o = [], m = H.msb, B = H.build;
    o.push(R([H.x0, H.x1, H.z0, H.z1], 'fp-floor'));
    for (let x = Math.ceil(H.x0); x <= H.x1; x++) o.push(`<line x1="${x}" y1="${H.z0}" x2="${x}" y2="${H.z1}" class="${x % 5 ? 'fp-g1' : 'fp-g5'}"/>`);
    for (let z = Math.ceil(H.z0); z <= H.z1; z++) o.push(`<line x1="${H.x0}" y1="${z}" x2="${H.x1}" y2="${z}" class="${z % 5 ? 'fp-g1' : 'fp-g5'}"/>`);
    o.push(R([B.x0, B.x1, B.z0, B.z1], 'pp-area'));
    const d = H.door, rv = H.recv, sp = H.ship;
    o.push(`<path d="M${H.x0} ${H.z1} V${rv.z + rv.w / 2} M${H.x0} ${rv.z - rv.w / 2} V${H.z0} H${H.x1} V${sp.z - sp.w / 2} M${H.x1} ${sp.z + sp.w / 2} V${H.z1} H${d.x + d.w / 2} M${d.x - d.w / 2} ${H.z1} H${H.x0}" class="fp-wall"/>`);
    o.push(T(d.x, H.z1 + 0.65, 'Door', 'fp-lbl', ' text-anchor="middle"'));
    for (const ob of F.obstacles()) o.push(R(ob, 'fp-thing'));
    o.push(R([m.x0, m.x1, H.z0 + m.d, H.z0 + m.d + F.MSB.space], 'fp-keep'), T((m.x0 + m.x1) / 2, H.z0 + m.d + F.MSB.space + 0.9, 'MSB-1 (keep clear)', 'fp-lbl', ' text-anchor="middle"'));
    o.push(R([RM.x0, RM.x1, RM.z0, RM.z1], 'fp-room'), T((RM.x0 + RM.x1) / 2 - 0.4, RM.z1 - 1.45, 'Compressor room', 'fp-lbl', ' text-anchor="middle"'));
    o.push(R(F.DESK_BLOCK, 'fp-thing fp-desk'));
    // the stub: the room's own pipe from the dryer's flange out through the wall to the header outlet, with its isolation valve
    o.push(`<path d="M${n3(STUB.x1)} ${n3(STUB.z)} H${n3(STUB.x0)}" class="ap-stub"/><circle cx="${n3(STUB.x1)}" cy="${n3(STUB.z)}" r="0.12" class="ap-dropm"/>`);
    o.push(`<path d="M${n3(STUB.vx - 0.18)} ${n3(STUB.z - 0.13)} L${n3(STUB.vx + 0.18)} ${n3(STUB.z + 0.13)} L${n3(STUB.vx + 0.18)} ${n3(STUB.z - 0.13)} L${n3(STUB.vx - 0.18)} ${n3(STUB.z + 0.13)} Z" class="ap-stubv"/>`);
    // your line: machines and conveyors, greyed (they don't move here); the ones that use air are picked by a tap
    const v = ctx.v, L = ctx.L, airI = {};
    for (const u of ctx.users) if (u.kind === 'mach') airI[u.i] = u.id;
    v.links.forEach(k => { if (k) o.push(`<path d="M${k.pts.map(p => n3(p[0]) + ' ' + n3(p[1])).join(' L')}" class="pp-belt"/>`); });
    L.m.forEach((q, i) => {
      if (!q) return;
      const air = airI[i];
      o.push(`<g class="pp-mach${air ? ' ap-uses' : ' ap-noair'}"${air ? ` data-user="${air}"` : ''}>${R(F.zoneW(q), 'pp-zone')}${R(F.rectW(q, [0, 5, -0.62, 0.62]), 'pp-body')}${R(F.rectW(q, [3.8, 5, 0.9, 2.15]), 'pp-panel')}${R(F.rectW(q, [2.13, 2.67, 2.15, 2.55]), 'pp-panel')}</g>`);
      const [cx, cz] = F.toW(q, 2.5, 0);
      o.push(T(cx, cz + 0.2, (i + 1) + ': ' + v.cat[i].name.replace(/^Bottle /, ''), 'pp-mname', ' text-anchor="middle"'));
    });
    return o.join('');
  }
  const used = () => { const u = {}; for (const r of S.runs) for (const k of ['a', 'b']) { const e = r[k]; if (e && e.to) u[e.to] = r.id; } return u; };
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
  const around = (vx, vz, r) => Math.abs(vz) > Math.abs(vx) ? [[r, 0.1, 'start'], [-r, 0.1, 'end'], [0, r + 0.25, 'middle'], [0, -r, 'middle']] : [[0, r + 0.25, 'middle'], [0, -r, 'middle'], [r, 0.1, 'start'], [-r, 0.1, 'end']];
  const padRect = id => { const p = PADS[id]; return [p.x - p.w / 2, p.x + p.w / 2, p.z - p.d / 2, p.z + p.d / 2]; };

  // The room: the pads (dashed while empty) with what stands on them, and the room's own piping from the compressors
  // through the receiver and the dryer to the stub
  function roomSVG() {
    const o = [], pads = S.pads;
    for (const id of A.PADS) {
      const pd = PADS[id], on = pads[id], cls = `ap-pad${on ? ' full' : ''}${isSel('pad', id) ? ' sel' : ''}${C.bad.pad[id] ? ' bad' : ''}`;
      let s = pd.round ? `<circle cx="${n3(pd.x)}" cy="${n3(pd.z)}" r="${n3(pd.w / 2)}" class="ap-padbase"/>` : R(padRect(id), 'ap-padbase');
      let text = id + ' · empty';
      if (on && id[0] === 'C') {
        const d = A.COMPS[on.model];
        s += `<rect x="${n3(pd.x - 0.6)}" y="${n3(pd.z - 0.38)}" width="1.2" height="0.76" rx="0.08" class="ap-comp k-${d.kind}"/><circle cx="${n3(pd.x + 0.28)}" cy="${n3(pd.z)}" r="0.22" class="ap-fan"/><circle cx="${n3(pd.x + 0.28)}" cy="${n3(pd.z)}" r="0.1" class="ap-fan"/>`;
        text = `${id} · ${{ screw: 'screw', vsd: 'VSD screw', scroll: 'scroll', piston: 'piston' }[d.kind]} ${d.kw} kW`;
      } else if (on && id === 'R-1') {
        const rv = A.RECVS[on.model];
        s += `<circle cx="${n3(pd.x)}" cy="${n3(pd.z)}" r="${n3(rv.d / 2)}" class="ap-recv"/>`;
        text = `R-1 · ${rv.L.toLocaleString('en-US')} L`;
      } else if (on && id === 'D-1') {
        if (on.model) s += `<rect x="${n3(pd.x - 0.36)}" y="${n3(pd.z - 0.28)}" width="0.72" height="0.56" rx="0.05" class="ap-dry"/>`;
        if (on.gp) s += `<circle cx="${n3(pd.x - 0.43)}" cy="${n3(pd.z + 0.22)}" r="0.08" class="ap-filt"/>`;
        if (on.coal) s += `<circle cx="${n3(pd.x - 0.43)}" cy="${n3(pd.z - 0.02)}" r="0.08" class="ap-filt"/>`;
        text = 'D-1 · ' + (on.model ? (A.DRYERS[on.model].kind === 'des' ? 'desiccant' : 'refrigerated') : 'filters only');
      }
      s += tag(pd.x, pd.z, text, 'pp-etag', 0.28, [[0, pd.d / 2 + 0.4, 'middle'], [0, -pd.d / 2 - 0.15, 'middle'], [-pd.w / 2 - 0.15, 0.1, 'end']]);
      o.push(`<g class="${cls}" data-sel="pad:${id}">${s}</g>`);
    }
    // the room piping: a common pipe behind the compressors to the receiver, on to the dryer, up into the stub
    const cs = ['C-1', 'C-2'].filter(id => pads[id]), rv = pads['R-1'] ? PADS['R-1'] : null, dr = pads['D-1'] ? PADS['D-1'] : null, back = RM.z0 + 0.25;
    if (cs.length) {
      const pts = [];
      const endX = rv ? rv.x : dr ? dr.x : STUB.x1;
      for (const id of cs) o.push(`<path d="M${n3(PADS[id].x - 0.3)} ${n3(PADS[id].z - 0.38)} V${n3(back)}" class="ap-rpipe"/>`);
      pts.push([PADS[cs[0]].x - 0.3, back], [endX, back]);
      if (rv) pts.push([rv.x, rv.z]);
      if (dr) pts.push([rv ? rv.x : dr.x, rv ? dr.z : back], [dr.x, dr.z]);
      pts.push([STUB.x1, pts[pts.length - 1][1]], [STUB.x1, STUB.z]);
      o.push(`<path d="M${pts.map(p => n3(p[0]) + ' ' + n3(p[1])).join(' L')}" class="ap-rpipe"/>`);
    }
    return o.join('');
  }
  // a run's path seen from above (a drop or a rise is a point)
  function flat(pts) { const o = []; for (const p of pts) { const l = o[o.length - 1]; if (!l || Math.hypot(p[0] - l[0], p[2] - l[2]) > 1e-6) o.push(p); } return o; }
  function longest(pts) {
    let best = null, bl = -1;
    for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], l = Math.hypot(b[0] - a[0], b[2] - a[2]); if (l > bl) { bl = l; best = [a, b]; } }
    return bl > 0.05 ? best : null;
  }
  function runSVG(id) {
    const gr = C.g.runs[id]; if (!gr || gr.pts.length < 2) return '';
    const r = gr.r, fp = flat(gr.pts), w = 0.05 + 0.0022 * parseFloat(r.size);
    const cls = `pp-run ap-run${isSel('run', id) ? ' sel' : ''}${C.bad.run[id] ? ' bad' : ''}`;
    let s = '';
    if (fp.length > 1) { const d = 'M' + fp.map(p => n3(p[0]) + ' ' + n3(p[2])).join(' L'); s += `<path d="${d}" class="pp-hit"/><path d="${d}" class="pp-pipe" style="stroke-width:${n3(w)}"/>`; }
    else s += `<circle cx="${n3(fp[0][0])}" cy="${n3(fp[0][2])}" r="0.35" class="pp-phit"/>`;
    // where it goes down to a machine (or up from the outlet): a ring, the pipe seen end on
    for (let i = 1; i < gr.pts.length; i++) { const a = gr.pts[i - 1], b = gr.pts[i]; if (Math.hypot(b[0] - a[0], b[2] - a[2]) < 1e-6 && Math.abs(b[1] - a[1]) > 0.05) s += `<circle cx="${n3(a[0])}" cy="${n3(a[2])}" r="${n3(w * 0.9 + 0.06)}" class="ap-dropm"/><circle cx="${n3(a[0])}" cy="${n3(a[2])}" r="0.045" class="ap-dropd"/>`; }
    const L = longest(fp);
    if (L) {
      const [a, b] = L, len = Math.hypot(b[0] - a[0], b[2] - a[2]), mx = (a[0] + b[0]) / 2, mz = (a[2] + b[2]) / 2, ang = Math.atan2(b[2] - a[2], b[0] - a[0]) * 180 / Math.PI;
      s += `<path d="M-0.16 -0.13 L0.16 0 L-0.16 0.13 Z" class="pp-flow" transform="translate(${n3(a[0] + (b[0] - a[0]) * 0.72)} ${n3(a[2] + (b[2] - a[2]) * 0.72)}) rotate(${n3(ang)})"/>`;
      if (len > 1.6 || isSel('run', id)) s += tag(mx, mz, id + ' · ' + sizeName(r.size), 'pp-rtag', 0.3, around(b[0] - a[0], b[2] - a[2], 0.32));
    }
    return `<g class="${cls}" data-sel="run:${id}">${s}</g>`;
  }
  // a part's symbol, drawn round 0,0 (k scales it; a stack row uses it small)
  function sym(p, k, compact) {
    const d = A.PARTS[p.kind], q = v => n3(v * k);
    if (d.cat === 'instr' && compact) return `<circle r="${q(0.17)}" class="pp-bub"/><text y="${q(0.06)}" class="ap-ltr" text-anchor="middle" style="font-size:${q(0.13)}px">${esc(d.tag)}</text>`;
    if (d.cat === 'instr') return `<line x1="0" y1="0" x2="0" y2="${q(-0.3)}" class="pp-stem"/><circle cy="${q(-0.45)}" r="${q(0.17)}" class="pp-bub"/>`;
    if (p.kind === 'ball') return `<path d="M${q(-0.2)} ${q(-0.15)} L${q(0.2)} ${q(0.15)} L${q(0.2)} ${q(-0.15)} L${q(-0.2)} ${q(0.15)} Z" class="pp-vb"/><circle r="${q(0.05)}" class="ap-ltr"/>` + ((p.open === 0) ? `<line x1="${q(-0.24)}" y1="${q(-0.24)}" x2="${q(0.24)}" y2="${q(0.24)}" class="pp-shut"/>` : '');
    if (p.kind === 'fr') return `<rect x="${q(-0.17)}" y="${q(-0.17)}" width="${q(0.34)}" height="${q(0.34)}" rx="${q(0.04)}" class="ap-fr"/><circle r="${q(0.09)}" class="ap-frd"/>`;
    if (p.kind === 'ft') return `<rect x="${q(-0.2)}" y="${q(-0.13)}" width="${q(0.4)}" height="${q(0.26)}" rx="${q(0.04)}" class="ap-ft"/>`;
    const letter = { coal: 'C', carbon: 'A', sterile: 'S', lube: 'L' }[p.kind] || '';
    return `<path d="M0 ${q(-0.19)} L${q(0.19)} 0 L0 ${q(0.19)} L${q(-0.19)} 0 Z" class="ap-flt${p.kind === 'lube' ? ' lube' : ''}"/><text y="${q(0.07)}" class="ap-ltr" text-anchor="middle" style="font-size:${q(0.2)}px">${letter}</text>`;
  }
  const vertical = p => Math.abs(p.vec[1]) > 0.9;
  function partSVG(p) {
    const x = p.pos[0], z = p.pos[2], ang = Math.atan2(p.vec[2], p.vec[0]) * 180 / Math.PI;
    const cls = `pp-part ap-part${isSel('part', p.id) ? ' sel' : ''}${C.bad.part[p.id] ? ' bad' : ''}`;
    taken.push(A.PARTS[p.kind].cat === 'instr' ? [x - 0.25, x + 0.25, z - 0.7, z + 0.05] : [x - 0.25, x + 0.25, z - 0.2, z + 0.2]);
    return `<g class="${cls}" data-sel="part:${p.id}"><g transform="translate(${n3(x)} ${n3(z)}) rotate(${n3(ang)})"><circle r="0.34" class="pp-phit"/>${sym(p, 1)}</g>${tag(x, z, p.id, 'pp-ptag', 0.26, around(p.vec[0], p.vec[2], 0.42))}</g>`;
  }
  // The parts on each drop (or rise), listed beside it from the top down with their heights: a red line marks 2 m, the
  // highest you can reach a valve or a regulator from the floor
  function stacks() {
    const out = [];
    for (const id of Object.keys(C.g.runs)) {
      const gr = C.g.runs[id]; if (!gr.pts.length) continue;
      let acc = 0;
      for (let i = 1; i < gr.pts.length; i++) {
        const a = gr.pts[i - 1], b = gr.pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
        if (Math.hypot(b[0] - a[0], b[2] - a[2]) < 1e-6 && l > 1e-6) {
          const ps = gr.parts.filter(p => vertical(p) && p.s >= acc - 1e-6 && p.s <= acc + l + 1e-6 && !out.some(st => st.parts.includes(p)));
          if (ps.length) out.push({ run: id, x: a[0], z: a[2], down: b[1] < a[1], parts: ps.sort((p, q) => q.pos[1] - p.pos[1]) });
        }
        acc += l;
      }
    }
    return out;
  }
  const ROW = 0.46, PADS_IN = 0.12, FS = 0.28;
  function stackSVG(st) {
    const rows = st.parts, texts = rows.map(p => `${p.id} · ${p.pos[1].toFixed(2)} m`);
    const tw = Math.max(...texts.map(t => t.length)) * FS * 0.56, w = 0.5 + tw + PADS_IN * 2, h = rows.length * ROW + PADS_IN * 2;
    const tries = [[0.4, -h / 2], [-0.4 - w, -h / 2], [-w / 2, 0.4], [-w / 2, -0.4 - h], [0.4, 0.3], [0.4, -h - 0.3], [-0.4 - w, 0.3], [-0.4 - w, -h - 0.3]];
    let b = null;
    for (const [dx, dz] of tries) { const c = [st.x + dx, st.x + dx + w, st.z + dz, st.z + dz + h]; if (!taken.some(t => ov(c, t))) { b = c; break; } }
    if (!b) b = [st.x + 0.4, st.x + 0.4 + w, st.z - h / 2, st.z + h / 2];
    taken.push(b);
    const lx = Math.max(b[0], Math.min(b[1], st.x)), lz = Math.max(b[2], Math.min(b[3], st.z));
    let s = `<line x1="${n3(st.x)}" y1="${n3(st.z)}" x2="${n3(lx)}" y2="${n3(lz)}" class="ap-lead"/>` + R(b, 'ap-stack');
    rows.forEach((p, k) => {
      const y = b[2] + PADS_IN + ROW * (k + 0.5), cls = `pp-part ap-srow${isSel('part', p.id) ? ' sel' : ''}${C.bad.part[p.id] ? ' bad' : ''}`;
      s += `<g class="${cls}" data-sel="part:${p.id}" data-stack="1">${R([b[0], b[1], y - ROW / 2, y + ROW / 2], 'ap-rowhit')}<g transform="translate(${n3(b[0] + PADS_IN + 0.22)} ${n3(y)})">${sym(p, 0.85, true)}</g>${T(b[0] + PADS_IN + 0.5, y + 0.1, texts[k], 'ap-stxt')}</g>`;
      const nx = rows[k + 1];
      if (nx && p.pos[1] > A.HAND_MAX + 1e-6 && nx.pos[1] <= A.HAND_MAX + 1e-6) s += `<line x1="${n3(b[0] + 0.05)}" y1="${n3(y + ROW / 2)}" x2="${n3(b[1] - 0.05)}" y2="${n3(y + ROW / 2)}" class="ap-reach"/>${T(b[1] - 0.06, y + ROW / 2 - 0.05, '2 m', 'ap-rtxt', ' text-anchor="end"')}`;
    });
    return s;
  }
  function portsSVG() {
    const o = [], u = used(), can = k => conn && !u[k] && !(conn.from.to === k);
    const op = ctx.outlet;
    o.push(`<g class="pp-port ap-out${u.room ? ' used' : ''}${can('room') ? ' can' : ''}" data-port="room"><circle cx="${n3(op.x)}" cy="${n3(op.z)}" r="0.42" class="pp-phit"/><circle cx="${n3(op.x)}" cy="${n3(op.z)}" r="0.17"/></g>`);
    for (const us of ctx.users) {
      const k = us.id;
      o.push(`<g class="pp-port ap-in${u[k] ? ' used' : ''}${can(k) ? ' can' : ''}${C.bad.user[k] ? ' bad' : ''}" data-port="${k}"><circle cx="${n3(us.x)}" cy="${n3(us.z)}" r="0.38" class="pp-phit"/><circle cx="${n3(us.x)}" cy="${n3(us.z)}" r="0.14"/></g>`);
    }
    return o.join('');
  }
  function dynSVG() {
    const o = [];
    // what the tags and the lists must not cover: the machines, the pads and the room's walls
    taken = ctx.L.m.filter(Boolean).map(q => { const r = F.rectW(q, [0, 5, -0.62, 0.62]); return r; }).concat(ctx.L.m.filter(Boolean).map(q => F.rectW(q, [3.8, 5, 0.9, 2.15]))).concat(A.PADS.map(padRect));
    if (sel && sel.k === 'user') { const u = userOf(sel.id); if (u && u.kind === 'mach') o.push(R(F.rectW(u.q, [0, 5, -0.62, 0.62]), 'ap-usel')); }
    o.push(roomSVG());
    for (const id of Object.keys(C.g.runs)) o.push(runSVG(id));
    for (const id of Object.keys(C.g.runs)) for (const p of C.g.runs[id].parts) if (!vertical(p)) o.push(partSVG(p));
    o.push(tag(ctx.outlet.x, ctx.outlet.z, 'Header outlet, 2.75 m up', 'pp-plbl', 0.3, [[0, 0.7, 'middle'], [-0.45, 0.1, 'end'], [0.45, 0.65, 'start'], [0, -0.45, 'middle']]));
    for (const st of stacks()) o.push(stackSVG(st));
    o.push(portsSVG());
    if (conn && conn.from.run) { const p = endPos(conn.from); if (p) o.push(`<circle cx="${n3(p[0])}" cy="${n3(p[2])}" r="0.22" class="pp-tee"/>`); }
    return o.join('');
  }
  const endPos = end => { const gr = end && end.run && C.g.runs[end.run]; return gr && gr.pts.length ? PI.pointAt(gr.pts, Math.max(gr.lo, Math.min(gr.hi, end.s))).p : null; };

  // ---------- The P&ID ----------
  // The room on the left (compressors, receiver, dryer, filters) feeds the header, drawn across the sheet; each drop
  // comes down from its tee to its machine along the bottom. Line numbers: size-CA-number (CA = compressed air).
  function pidSVG() {
    const sys = A.normSys(S) || A.empty(), g = C.g, o = [], drawn = {}, boxes = [], pads = sys.pads;
    const Y0 = 200, ROWY = Y0 + 330, BOXW = 136;
    let minY = 40, maxY = ROWY + 100, maxX = 640;
    const tagSplit = id => { const m = /^([A-Z]+)-(\d+)$/.exec(id); return m ? [m[1], m[2]] : [id, '']; };
    const bubble = (cx, cy, id) => { const [a, b] = tagSplit(id); return `<circle cx="${cx}" cy="${cy}" r="15" class="pd-bub"/><line x1="${cx - 15}" y1="${cy}" x2="${cx + 15}" y2="${cy}" class="pd-bl"/><text x="${cx}" y="${cy - 3}" class="pd-bt" text-anchor="middle">${esc(a)}</text><text x="${cx}" y="${cy + 11}" class="pd-bt" text-anchor="middle">${esc(b)}</text>`; };
    const selCls = (k, id) => `${isSel(k, id) ? ' sel' : ''}${C.bad[k] && C.bad[k][id] ? ' bad' : ''}`;
    const txt = (x, y, t, cls, anchor) => `<text x="${x}" y="${y}" class="${cls}" text-anchor="${anchor || 'middle'}">${esc(t)}</text>`;
    // 1. the room package
    const line = (pts, cls) => `<polyline points="${pts.map(p => p.join(',')).join(' ')}" class="${cls || 'pd-pipe'}"/>`;
    const compSym = (id, cx, cy) => {
      const on = pads[id], d = on && A.COMPS[on.model];
      let s = `<circle cx="${cx}" cy="${cy}" r="22" class="pd-eq${on ? '' : ' pd-empty'}"/>`;
      if (on) s += `<path d="M${cx - 15} ${cy - 15} L${cx + 19} ${cy - 6} M${cx - 15} ${cy + 15} L${cx + 19} ${cy + 6}" class="pd-ln"/>` + txt(cx, cy + 40, id, 'pd-tag') + txt(cx, cy + 54, d.kind === 'vsd' ? 'screw, VSD' : A.COMP_KINDS[d.kind].toLowerCase(), 'pd-sm') + txt(cx, cy + 67, `${d.kw} kW, ${d.fad} L/s`, 'pd-sm') + txt(cx, cy + 80, `unloads ${on.set.toFixed(1)} bar`, 'pd-sm');
      else s += txt(cx, cy + 4, 'empty', 'pd-sm') + txt(cx, cy + 40, id, 'pd-tag');
      return `<g class="pd-g${selCls('pad', id)}" data-sel="pad:${id}">${s}</g>`;
    };
    o.push(compSym('C-1', 70, Y0));
    const two = !!pads['C-2'];
    o.push(compSym('C-2', 70, Y0 + 120));
    o.push(line([[92, Y0], [150, Y0]]));
    if (two) o.push(line([[92, Y0 + 120], [122, Y0 + 120], [122, Y0]]), `<circle cx="122" cy="${Y0}" r="3" class="pd-dot"/>`);
    // receiver
    const rv = pads['R-1'];
    if (rv) { const R0 = A.RECVS[rv.model]; o.push(`<g class="pd-g${selCls('pad', 'R-1')}" data-sel="pad:R-1"><rect x="150" y="${Y0 - 80}" width="46" height="126" rx="23" class="pd-eq"/>${txt(173, Y0 + 66, 'R-1', 'pd-tag')}${txt(173, Y0 + 80, R0.L.toLocaleString('en-US') + ' L', 'pd-sm')}${txt(173, Y0 + 93, A.DRAINS[rv.drain].name.replace(/ \(.*\)$/, '').toLowerCase(), 'pd-sm')}<path d="M173 ${Y0 - 80} V${Y0 - 92} M166 ${Y0 - 92} H180 L173 ${Y0 - 104} Z" class="pd-ln"/></g>`); }
    else o.push(`<g class="pd-g${selCls('pad', 'R-1')}" data-sel="pad:R-1"><rect x="150" y="${Y0 - 40}" width="46" height="80" rx="10" class="pd-eq pd-empty"/>${txt(173, Y0 + 4, 'empty', 'pd-sm')}${txt(173, Y0 + 60, 'R-1', 'pd-tag')}</g>`);
    o.push(line([[196, Y0], [232, Y0]]));
    // dryer and its filters
    const dp = pads['D-1'], Dr = dp && dp.model ? A.DRYERS[dp.model] : null;
    o.push(`<g class="pd-g${selCls('pad', 'D-1')}" data-sel="pad:D-1">${Dr ? `<rect x="232" y="${Y0 - 26}" width="62" height="52" class="pd-eq"/><path d="M240 ${Y0 + 12} l7 -10 l7 10 l7 -10 l7 10 l7 -10 l7 10" class="pd-ln"/>${txt(263, Y0 - 4, 'D-1', 'pd-tag')}${txt(263, Y0 + 44, Dr.kind === 'des' ? 'desiccant' : 'refrigerated', 'pd-sm')}${txt(263, Y0 + 57, 'rated ' + Dr.rated + ' L/s', 'pd-sm')}`
      : `<rect x="232" y="${Y0 - 26}" width="62" height="52" class="pd-eq pd-empty"/>${txt(263, Y0 + 4, 'no dryer', 'pd-sm')}${txt(263, Y0 + 44, 'D-1', 'pd-tag')}`}`);
    const filt = (cx, label, on) => on ? `<path d="M${cx - 14} ${Y0} L${cx} ${Y0 - 14} L${cx + 14} ${Y0} L${cx} ${Y0 + 14} Z" class="pd-v"/><line x1="${cx - 7}" y1="${Y0 - 7}" x2="${cx + 7}" y2="${Y0 + 7}" class="pd-dash"/>${txt(cx, Y0 + 30, label, 'pd-sm')}` : '';
    o.push(filt(330, '1 µm', dp && dp.gp) + filt(372, '0.01 µm', dp && dp.coal) + '</g>');
    o.push(line([[294, Y0], [316, Y0]]), line([[344, Y0], [358, Y0]]), line([[386, Y0], [420, Y0]]));
    if (!(dp && dp.gp)) o.push(line([[316, Y0], [344, Y0]])); if (!(dp && dp.coal)) o.push(line([[358, Y0], [386, Y0]]));
    o.push(`<line x1="420" y1="${Y0 - 14}" x2="420" y2="${Y0 + 14}" class="pd-ln"/>${txt(420, Y0 - 52, 'HEADER', 'pd-sm b')}${txt(420, Y0 - 39, 'OUTLET', 'pd-sm b')}${txt(420, Y0 - 24, '2.75 m up', 'pd-sm')}`);
    o.push(`<rect x="30" y="${Y0 - 150}" width="408" height="${two ? 380 : 380}" rx="10" class="pd-room"/>${txt(40, Y0 - 132, 'COMPRESSOR ROOM', 'pd-sm b', 'start')}`);
    // 2. the runs. A run's stops (parts, and the tees of the runs off it) in the order the air passes them
    const user = e => e && e.to && e.to !== 'room';
    const teeOn = {}; for (const r of sys.runs) for (const k of ['a', 'b']) if (r[k] && r[k].run) (teeOn[r[k].run] = teeOn[r[k].run] || []).push({ r, k });
    function partSym(p, cx, cy, vert) {
      const d = A.PARTS[p.kind], rot = vert ? 90 : 0;
      let s = '';
      if (d.cat === 'instr') {
        const bx = vert ? cx + 34 : cx, by = vert ? cy : cy - 34;
        s = `<line x1="${cx}" y1="${cy}" x2="${vert ? bx - 15 : bx}" y2="${vert ? by : by + 15}" class="pd-ln"/>` + bubble(bx, by, p.id);
        return `<g class="pd-g${selCls('part', p.id)}" data-sel="part:${p.id}"><circle cx="${cx}" cy="${cy}" r="14" class="pd-hit2"/>${s}</g>`;
      }
      if (p.kind === 'ball') s = `<path d="M-11 -7 L11 7 L11 -7 L-11 7 Z" class="pd-v"/><circle r="4.5" class="pd-dot"/>` + (p.open === 0 ? `<text x="0" y="${vert ? -14 : 24}" class="pd-warn" text-anchor="middle" transform="rotate(${-rot})">shut</text>` : '');
      else if (p.kind === 'fr') s = `<path d="M-11 -7 L11 7 L11 -7 L-11 7 Z" class="pd-v"/><path d="M-9 -12 A9 9 0 0 1 9 -12 Z" class="pd-v"/><line x1="0" y1="-7" x2="0" y2="-12" class="pd-ln"/><path d="M-12 14 L12 14 L0 26 Z" class="pd-v" transform="translate(0 -2)"/>`;
      else if (p.kind === 'ft') s = `<rect x="-12" y="-9" width="24" height="18" rx="3" class="pd-v"/><text y="4" class="pd-xs" text-anchor="middle" transform="rotate(${-rot})">FT</text>`;
      else s = `<path d="M-13 0 L0 -13 L13 0 L0 13 Z" class="pd-v"/>${p.kind === 'lube' ? '<path d="M-6 4 Q0 -8 6 4" class="pd-ln"/>' : '<line x1="-6" y1="-6" x2="6" y2="6" class="pd-dash"/>'}<text y="${p.kind === 'lube' ? 11 : 4}" x="0" class="pd-xs" text-anchor="middle" transform="rotate(${-rot})">${{ coal: 'C', carbon: 'A', sterile: 'S', lube: 'L' }[p.kind] || ''}</text>`;
      const tx = vert ? cx - 18 : cx, ty = vert ? cy + 4 : cy + 30;
      const extra = p.kind === 'fr' ? txt(vert ? cx - 18 : cx, vert ? cy + 17 : cy + 43, (p.set || A.SET_FR).toFixed(1) + ' bar', 'pd-sm', vert ? 'end' : 'middle') : '';
      return `<g class="pd-g${selCls('part', p.id)}" data-sel="part:${p.id}"><circle cx="${cx}" cy="${cy}" r="14" class="pd-hit2"/><g transform="translate(${cx} ${cy}) rotate(${rot})">${s}</g>${txt(tx, ty, p.id, 'pd-ptag', vert ? 'end' : 'middle')}${extra}</g>`;
    }
    function userBox(u, cx) {
      let x = cx - BOXW / 2;
      while (boxes.some(b => x < b + BOXW + 10 && b < x + BOXW + 10)) x += BOXW + 16;
      boxes.push(x);
      const U = u.kind === 'mach' ? A.USE[u.id] : null, bad = C.bad.user[u.id];
      o.push(`<g class="pd-g${selCls('user', u.id)}" data-sel="user:${u.id}"><rect x="${x}" y="${ROWY}" width="${BOXW}" height="66" rx="6" class="pd-eq fil"/>${txt(x + BOXW / 2, ROWY + 20, u.kind === 'mach' ? u.name.replace(/^Bottle /, '').toUpperCase() : u.id, 'pd-tag')}${txt(x + BOXW / 2, ROWY + 36, U ? U.what.split(' and ')[0].replace(/^the /, '') : 'air-operated pump', 'pd-sm')}${txt(x + BOXW / 2, ROWY + 52, bad ? 'no air' : 'wants 5.0 bar or more', bad ? 'pd-warn' : 'pd-sm')}</g>`);
      maxX = Math.max(maxX, x + BOXW + 30);
      return x + BOXW / 2;
    }
    // a run drawn along a polyline, its stops spread along it; sToXY maps metres along the real pipe to the drawing
    function drawRun(r, pts, stops, rev) {
      const gr = g.runs[r.id], len = gr ? gr.len : 1, segs = [];
      let D = 0; for (let i = 1; i < pts.length; i++) { const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); segs.push([pts[i - 1], pts[i], D, l]); D += l; }
      const at = d => { for (const [a, b, d0, l] of segs) if (d <= d0 + l + 1e-6) { const t = l ? Math.max(0, Math.min(1, (d - d0) / l)) : 0; return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, v: Math.abs(b[0] - a[0]) < 1e-6 }; } const z = segs[segs.length - 1]; return { x: z[1][0], y: z[1][1], v: Math.abs(z[1][0] - z[0][0]) < 1e-6 }; };
      const fs = s => rev ? len - s : s;
      const anchors = [[0, 0]].concat(stops.map(st => [fs(st.s), st.d])).concat([[len, D]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      drawn[r.id] = { sToXY: s => { const f = fs(s); let d = D / 2; for (let i = 1; i < anchors.length; i++) { const [s0, d0] = anchors[i - 1], [s1, d1] = anchors[i]; if (f <= s1 + 1e-9) { d = s1 > s0 ? d0 + (d1 - d0) * (f - s0) / (s1 - s0) : d1; break; } } const q = at(d); return [q.x, q.y]; } };
      let s = `<polyline points="${pts.map(p => p.join(',')).join(' ')}" class="pd-hit"/><polyline points="${pts.map(p => p.join(',')).join(' ')}" class="pd-pipe"/>`;
      // the line number on its longest flat stretch, else beside its longest stretch
      let best = segs[0]; for (const sg of segs) if (sg[3] > best[3] + 1e-6) best = sg;
      const [a, b] = best, flatS = Math.abs(b[1] - a[1]) < 1e-6, mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, lab = r.size + '-' + r.id;
      s += flatS ? txt(mx, my - 44, lab, 'pd-line') : `<text x="${mx + 10}" y="${my - 10}" class="pd-line" transform="rotate(-90 ${mx + 10} ${my - 10})" text-anchor="middle">${esc(lab)}</text>`;
      const f = at(Math.max(0, D - 10)), q = at(Math.max(0, D - 14)), ang = Math.atan2(f.y - q.y, f.x - q.x) * 180 / Math.PI;
      s += `<path d="M-6 -5 L6 0 L-6 5 Z" class="pd-arrow" transform="translate(${n3(f.x)} ${n3(f.y)}) rotate(${n3(ang)})"/>`;
      o.push(`<g class="pd-g${selCls('run', r.id)}" data-sel="run:${r.id}">${s}</g>`);
      for (const st of stops) if (st.p) { const q2 = at(st.d); o.push(partSym(st.p, q2.x, q2.y, q2.v)); }
      for (const p of pts) { minY = Math.min(minY, p[1] - 70); maxY = Math.max(maxY, p[1] + 90); maxX = Math.max(maxX, p[0] + 120); }
    }
    // the header: from the outlet across the sheet, its tees spread out so each drop has room for its machine
    const main = sys.runs.find(r => (r.a && r.a.to === 'room') || (r.b && r.b.to === 'room'));
    if (main) {
      const gr = g.runs[main.id], rev = !!(main.b && main.b.to === 'room'), len = gr ? gr.len : 1, f = s => rev ? len - s : s;
      const hiF = gr ? (rev ? len - gr.lo : gr.hi) : len, far = rev ? main.a : main.b;
      const items = (gr ? gr.parts : []).map(p => ({ s: p.s, f: f(p.s), p })).concat((teeOn[main.id] || []).map(t => ({ s: gr ? Math.max(gr.lo, Math.min(gr.hi, t.r[t.k].s)) : 0, f: 0, tee: t }))).map(x => (x.tee ? Object.assign(x, { f: f(x.s) }) : x));
      const across = items.filter(x => x.tee || x.f <= hiF + 1e-6 || !user(far)).sort((a, b) => a.f - b.f), down = items.filter(x => !across.includes(x)).sort((a, b) => a.f - b.f);
      let x = 420 + 30;
      for (const it of across) { const w = it.tee ? BOXW + 26 : 72; it.d = x + w / 2 - 420; x += w; }
      const xEnd = Math.max(x + (user(far) ? BOXW / 2 + 24 : 20), 640), pts = [[420, Y0], [xEnd, Y0]];
      if (user(far)) { pts.push([xEnd, ROWY]); const H0 = xEnd - 420, n = down.length; down.forEach((it, i) => { it.d = H0 + (ROWY - Y0) * (i + 1) / (n + 1); }); }
      drawRun(main, pts, across.concat(down), rev);
      if (user(far) && userOf(far.to)) userBox(userOf(far.to), xEnd);
      else if (!far) o.push(txt(xEnd + 6, Y0 - 8, 'open end', 'pd-warn', 'start'));
    }
    // the drops and every other run, hung off what is drawn already
    let lanes = 0, guard = 0, todo = sys.runs.filter(r => !drawn[r.id]);
    while (todo.length && guard++ < 60) {
      const r = todo.find(q => [q.a, q.b].some(e => e && e.run && drawn[e.run])) || todo.find(q => ![q.a, q.b].some(e => e && e.run && !drawn[e.run])) || todo[0];
      todo = todo.filter(q => q !== r);
      const gr = g.runs[r.id], len = gr ? gr.len : 1;
      const hostK = r.a && r.a.run && drawn[r.a.run] ? 'a' : r.b && r.b.run && drawn[r.b.run] ? 'b' : null;
      const farK = hostK === 'a' ? 'b' : 'a', far = r[farK], rev = hostK === 'b';
      const parts = (gr ? gr.parts : []).map(p => ({ s: p.s, p })).sort((a, b) => (rev ? b.s - a.s : a.s - b.s));
      if (hostK && user(far)) {
        // a drop: straight down from its tee to its machine
        const [tx, ty] = drawn[r[hostK].run].sToXY(r[hostK].s), u = userOf(far.to);
        const bx = u ? userBox(u, tx) : tx, yj = ROWY - 34;
        const pts = Math.abs(bx - tx) < 1 ? [[tx, ty], [tx, ROWY]] : [[tx, ty], [tx, yj], [bx, yj], [bx, ROWY]];
        const n = parts.length;
        parts.forEach((it, i) => { it.d = (Math.abs(bx - tx) < 1 ? (ROWY - ty) : (yj - ty)) * (i + 1) / (n + 1); });
        drawRun(r, pts, parts, rev);
      } else {
        // anything else (a ring main, a branch, a loose pipe) in a lane above the header
        const y = Y0 - 120 - 70 * lanes++, endXY = e => !e ? null : e.run ? (drawn[e.run] ? drawn[e.run].sToXY(e.s) : null) : e.to === 'room' ? [420, Y0] : null;
        let Ap = endXY(r.a), Bp = endXY(r.b);
        const w = Math.max(160, 80 * parts.length + 80);
        if (!Ap && !Bp) { Ap = [460, y]; Bp = [460 + w, y]; } else if (!Ap) Ap = [Bp[0] - w, y]; else if (!Bp) Bp = [Ap[0] + w, y];
        const pts = [Ap]; if (Math.abs(Ap[1] - y) > 1e-6) pts.push([Ap[0], y]); if (Math.abs(Bp[0] - Ap[0]) > 1e-6) pts.push([Bp[0], y]); if (Math.abs(Bp[1] - y) > 1e-6) pts.push(Bp);
        if (pts.length === 1) pts.push(Bp);
        let D = 0; for (let i = 1; i < pts.length; i++) D += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
        parts.forEach((it, i) => { it.d = D * (i + 1) / (parts.length + 1); });
        drawRun(r, pts, parts, false);
        if (user(r.b) && userOf(r.b.to)) { const bx = userBox(userOf(r.b.to), Bp[0]); o.push(line([Bp, [Bp[0], ROWY - 34], [bx, ROWY - 34], [bx, ROWY]], 'pd-pipe')); }
        if (!r.a) o.push(txt(Ap[0] - 6, Ap[1] - 8, 'open end', 'pd-warn', 'end'));
        if (!r.b) o.push(txt(Bp[0] + 6, Bp[1] - 8, 'open end', 'pd-warn', 'start'));
      }
    }
    // machines with no air yet
    const fed = new Set(); for (const r of sys.runs) for (const k of ['a', 'b']) if (user(r[k])) fed.add(r[k].to);
    let ux = Math.max(460, ...boxes.map(b => b + BOXW + 40));
    for (const u of ctx.users) if (!fed.has(u.id)) { userBox(u, ux + BOXW / 2); ux += BOXW + 20; }
    // title block
    const tw = 320, tx = maxX - tw, ty = maxY + 6;
    o.push(`<g class="pd-title"><rect x="${tx}" y="${ty}" width="${tw}" height="58"/><text x="${tx + 10}" y="${ty + 20}" class="pd-tag">P&amp;ID: compressed air to the line</text><text x="${tx + 10}" y="${ty + 38}" class="pd-sm">${esc(job().name)}</text><text x="${tx + 10}" y="${ty + 52}" class="pd-sm">Drawn from your air plan. CA = compressed air line.</text></g>`);
    if (!sys.runs.length) o.push(txt(460, Y0 + 60, 'No air pipes yet: run the header from the header outlet.', 'pd-sm', 'start'));
    const W = maxX + 20, top = Math.min(minY, Y0 - 170), Hh = ty + 70 - top;
    return { svg: o.join(''), vb: [0, top, W, Hh] };
  }

  // ---------- Charts for the air test ----------
  function traceSVG(r) {
    const tr = r.trace; if (!tr || tr.length < 2) return '';
    const cs = A.comps(A.normSys(S) || A.empty()); if (!cs.length) return '';
    const set = Math.max(...cs.map(c => c.set)), cut = Math.min(...cs.map(c => (c.d.ctl === 'vsd' ? c.set - 0.5 : c.set - 1)));
    const W = 360, Hh = 170, L = 34, Bt = 24, T0 = tr[tr.length - 1].t || 1;
    const lo = Math.max(0, Math.floor(Math.min(cut - 0.5, ...tr.map(p => p.p)))), hi = Math.ceil(Math.max(set + 0.4, ...tr.map(p => p.p)));
    const X = t => L + t / T0 * (W - L - 8), Yp = p => 8 + (1 - (Math.max(lo, Math.min(hi, p)) - lo) / (hi - lo)) * (Hh - 8 - Bt);
    const o = [];
    // shaded while a compressor makes air (loaded, or a start/stop or VSD machine running)
    let s0 = null; tr.forEach((p, i) => { const on = /[lr]/.test(p.st); if (on && s0 === null) s0 = p.t; if ((!on || i === tr.length - 1) && s0 !== null) { o.push(`<rect x="${n3(X(s0))}" y="8" width="${n3(Math.max(0.8, X(p.t) - X(s0)))}" height="${Hh - 8 - Bt}" class="ch-open"/>`); s0 = null; } });
    for (let v = lo; v <= hi + 1e-9; v++) o.push(`<line x1="${L}" y1="${n3(Yp(v))}" x2="${W - 8}" y2="${n3(Yp(v))}" class="ch-grid"/><text x="${L - 4}" y="${n3(Yp(v) + 4)}" class="ch-ax" text-anchor="end">${v}</text>`);
    for (let t = 0; t <= T0; t += 60) o.push(`<text x="${n3(X(t))}" y="${Hh - 8}" class="ch-ax" text-anchor="middle">${t}</text>`);
    o.push(`<line x1="${L}" y1="${n3(Yp(set))}" x2="${W - 8}" y2="${n3(Yp(set))}" class="ch-ref"/><text x="${W - 10}" y="${n3(Yp(set) - 4)}" class="ch-lbl" text-anchor="end">unloads at ${set.toFixed(1)}</text>`);
    o.push(`<line x1="${L}" y1="${n3(Yp(cut))}" x2="${W - 8}" y2="${n3(Yp(cut))}" class="ch-ref"/><text x="${W - 10}" y="${n3(Yp(cut) + 13)}" class="ch-lbl" text-anchor="end">loads again at ${cut.toFixed(1)}</text>`);
    o.push(`<polyline points="${tr.map(p => n3(X(p.t)) + ',' + n3(Yp(p.p))).join(' ')}" class="ch-line"/>`);
    // hover: what the receiver read every 10 s
    for (let i = 0; i < tr.length; i += 10) { const p = tr[i], x0 = X(p.t), x1 = X(Math.min(T0, p.t + 10)); o.push(`<rect x="${n3(x0)}" y="8" width="${n3(Math.max(1, x1 - x0))}" height="${Hh - 8 - Bt}" class="ch-hov"><title>${p.t} s: ${p.p.toFixed(2)} bar in R-1, the line drawing ${p.q} L/s</title></rect>`); }
    return `<p class="mb-lab">Receiver pressure through the test (bar; blue while a compressor makes air)</p><svg class="pp-chart" viewBox="0 0 ${W} ${Hh}" role="img" aria-label="Receiver pressure over the 5-minute air test">${o.join('')}<text x="${W - 8}" y="${Hh - 8}" class="ch-ax" text-anchor="end">s</text></svg>`;
  }
  function usersSVG(r) {
    const us = r.users || []; if (!us.length) return '';
    const W = 360, rowH = 22, L = 112, top = 6, Hh = top + us.length * rowH + 26, pmax = Math.max(7, ...us.map(u => u.min)) , X = p => L + Math.max(0, p) / pmax * (W - L - 52);
    const o = [];
    for (let v = 0; v <= pmax; v++) o.push(`<line x1="${n3(X(v))}" y1="${top}" x2="${n3(X(v))}" y2="${top + us.length * rowH}" class="ch-grid"/><text x="${n3(X(v))}" y="${Hh - 8}" class="ch-ax" text-anchor="middle">${v}</text>`);
    us.forEach((u, i) => {
      const y = top + i * rowH + 4, h = rowH - 8, x1 = X(u.min), low = u.min < A.MIN_OK - 1e-6, w = Math.max(0, x1 - L);
      const d = w > 4 ? `M${L} ${y} H${n3(x1 - 4)} Q${n3(x1)} ${y} ${n3(x1)} ${y + 4} V${y + h - 4} Q${n3(x1)} ${y + h} ${n3(x1 - 4)} ${y + h} H${L} Z` : `M${L} ${y} H${n3(L + w)} V${y + h} H${L} Z`;
      o.push(`<text x="${L - 6}" y="${y + h - 3}" class="ch-lbl" text-anchor="end">${esc(u.name.replace(/^Bottle (.)/, (m0, c) => c.toUpperCase()))}</text><path d="${d}" class="ch-bar${low ? ' low' : ''}"><title>${esc(u.name)}: at least ${u.min.toFixed(2)} bar at the machine (${u.minIn.toFixed(2)} reached its regulator)</title></path><text x="${n3(x1 + 5)}" y="${y + h - 3}" class="ch-lbl">${u.min.toFixed(2)}${low ? ' low' : ''}</text>`);
    });
    o.push(`<line x1="${n3(X(A.MIN_OK))}" y1="${top - 2}" x2="${n3(X(A.MIN_OK))}" y2="${top + us.length * rowH + 2}" class="ch-ref"/>`);
    return `<p class="mb-lab">Lowest pressure at each machine (bar; the makers want ${A.MIN_OK.toFixed(1)}, the dashed line)</p><svg class="pp-chart" viewBox="0 0 ${W} ${Hh}" role="img" aria-label="Lowest air pressure at each machine during the test">${o.join('')}</svg>`;
  }

  // ---------- The side panel ----------
  function useRows() {
    const size = ctx.sizes.includes(1000) ? 1000 : 500;
    return A.designUsers(ctx, size).map(d => ({ u: d.u, avg: d.bleed + d.pulses.reduce((a, p) => a + p.q * Math.min(1, p.on / p.period), 0), peak: d.bleed + d.pulses.reduce((a, p) => a + p.q, 0) }));
  }
  function useHTML() {
    const rows = useRows(), tot = rows.reduce((a, x) => a + x.avg, 0);
    return `<h3>What the line uses</h3><table class="mb-price ap-use"><tr><td><b>Machine</b></td><td><b>Average</b></td></tr>${rows.map(x => `<tr><td>${esc(x.u.kind === 'mach' ? x.u.name : x.u.id)}<small>${esc(x.u.kind === 'mach' ? A.USE[x.u.id].what + ', ' + A.fls(x.peak) + ' while on' : 'about ' + A.fls(x.peak) + ' while it pumps')}</small></td><td>${A.fls(x.avg)}</td></tr>`).join('')}<tr class="tot"><td>All of it, at ${ctx.rate} a shift</td><td>${A.fls(tot)}</td></tr></table>
      <p class="mb-small">Add the leaks (a little at every joint) and 25% to spare: the compressors should make about ${A.fls((tot + 1.2) * 1.25)} or more. The receiver covers the moments when several valves open together.</p>`;
  }
  function sideHTML() {
    let s = '';
    if (conn) s += connHTML();
    else if (sel && sel.k === 'pad') s += padCard(sel.id);
    else if (sel && sel.k === 'run' && runOf(sel.id)) s += runCard(runOf(sel.id));
    else if (sel && sel.k === 'part' && findPart(sel.id)) s += partCard(findPart(sel.id));
    else if (sel && sel.k === 'user' && userOf(sel.id)) s += userCard(userOf(sel.id));
    else {
      const empty = !S.runs.length && !A.PADS.some(id => S.pads[id]);
      s += `<p class="help">${empty ? 'The air comes from the compressor room (top right): compressors on C-1 and C-2, the receiver on R-1, the dryer on D-1. The header leaves the room at the header outlet and runs overhead; each machine that uses air gets a drop with a ball valve and a filter-regulator. Or start from a suggested system and change it.' : 'Tap a pad in the compressor room to choose what stands on it. Tap the header outlet or a machine\'s air inlet (a small circle) to run a pipe; tap a pipe to size it or add valves, filters and instruments.'}</p>
        ${empty ? '<button class="fp-start" id="ap-start">Start from a suggested system</button>' : ''}
        <div class="pp-dest">${A.PADS.map(id => `<button data-pick="pad:${id}">${esc(id)}: ${esc(padText(id))}</button>`).join('')}</div>`;
      s += useHTML();
    }
    s += `<h3>Checks</h3><ul class="fp-checks">${C.checks.map(c => `<li class="${c.ok ? 'y' : 'n'}">${esc(c.text)}</li>`).join('')}</ul>`;
    s += testHTML();
    const b = A.bom(A.normSys(S) || A.empty(), C.g);
    if (b.rows.length) s += `<h3>Parts list</h3><table class="mb-price">${b.rows.map(r => `<tr><td>${esc((r.tag ? r.tag + ' ' : '') + r.name)}</td><td>${A.money(r.price)}</td></tr>`).join('')}<tr class="tot"><td>Total</td><td>${A.money(b.total)}</td></tr></table>`;
    const inst = A.installed(job());
    s += `<div class="fp-acts"><button id="ap-suggest">${armed.suggest ? 'Tap again: this replaces your air plan' : 'Start from a suggested system'}</button>
      <button id="ap-clear" class="danger">${armed.clear ? 'Tap again to take it all out' : 'Take it all out of the plan'}</button>
      ${inst ? `<button id="ap-uninst" class="danger">${armed.uninst ? 'Tap again: the rented compressor feeds the line again' : 'Take it out of service'}</button>` : ''}</div>
      <p class="help">The compressors run on their own pressure switches. Once UCP-1, the utilities panel by MSB-1, is wired and in service (Wire the machines), it reads their run and fault contacts and the header's pressure transmitter, for alarms on its HMI. In the hall each one has an Auto/Off switch on its panel, and the ball valves on the drops open and shut.</p>`;
    return s;
  }
  function padText(id) {
    const on = S.pads[id]; if (!on) return 'empty';
    if (id[0] === 'C') return compShort(on.model);
    if (id === 'R-1') return A.RECVS[on.model].L.toLocaleString('en-US') + ' L receiver';
    return on.model ? A.DRYERS[on.model].name.replace(/, \d+ L\/s$/, '').toLowerCase() : 'filters only';
  }
  function connHTML() {
    const from = conn.from, u = used(), opts = [];
    if (!u.room && from.to !== 'room') opts.push(['room', 'The header outlet']);
    for (const us of ctx.users) if (!u[us.id] && from.to !== us.id) opts.push([us.id, uName(us)]);
    return `<div class="fp-sel"><p><b>Run a pipe from ${esc(endName(from))}</b></p><p class="mb-small">Tap where it goes on the plan: a free air inlet (yellow), the header outlet, or another pipe to tee into it. The pipe runs up to 3.4 m, along, and down at its far end.</p>
      <div class="pp-dest">${opts.map(([k, t]) => `<button data-to="${esc(k)}">${esc(t)}</button>`).join('') || '<p class="mb-small">No free inlets. Tee into a pipe on the plan instead.</p>'}</div>
      <div class="fp-row"><button id="ap-cancel">Cancel</button></div></div>`;
  }
  function endName(e) {
    if (!e) return 'nothing (an open end)';
    if (e.run) return `a tee on ${e.run}, ${A.fm(e.s)} along it`;
    if (e.to === 'room') return 'the header outlet';
    const u = userOf(e.to); return u ? (u.kind === 'mach' ? `the ${u.name}'s air inlet` : `${u.id}'s air inlet`) : e.to + ' (not on the line now)';
  }
  function padCard(id) {
    const on = S.pads[id];
    let s = `<p><b>${esc(id)}</b> · ${esc(on ? padText(id) : 'empty pad')}</p>`;
    if (id[0] === 'C') {
      if (on) { const d = A.COMPS[on.model]; s += `<p class="mb-small"><b>${esc(d.name)}</b>, ${esc(d.spec)} · ${A.money(d.price)}. <b>Fits:</b> ${esc(d.fits)}. ${esc(d.teaches)}</p>`; }
      else s += `<p class="mb-small">${id === 'C-1' ? 'The lead compressor: it runs whenever the line needs air.' : 'A second compressor: a standby for when C-1 breaks down, or a lag that cuts in at the peaks. Set it a little lower than C-1 so it only starts when C-1 can\'t keep up.'}</p>`;
      s += `<p class="mb-lab">Compressor</p><div class="pp-pumps">${Object.keys(A.COMPS).map(k => `<button data-comp="${k}" aria-pressed="${!!on && on.model === k}"><b>${esc(compShort(k))}</b><small>${esc(A.COMPS[k].spec.split(', ').slice(1).join(', ') || A.COMPS[k].spec)} · ${A.money(A.COMPS[k].price)}</small></button>`).join('')}</div>`;
      if (on) s += `<p class="mb-lab">Pressure setting</p><p>${A.COMPS[on.model].ctl === 'vsd' ? `It holds ${(on.set - 0.3).toFixed(1)} bar; with little demand it runs up to ${on.set.toFixed(1)} and unloads` : `It ${A.COMPS[on.model].ctl === 'lu' ? 'unloads' : 'stops'} at ${on.set.toFixed(1)} bar and ${A.COMPS[on.model].ctl === 'lu' ? 'loads' : 'starts'} again at ${(on.set - 1).toFixed(1)}`}. Every bar more costs about 7% more power.</p><div class="fp-row"><button data-set="-0.5">−0.5</button><button data-set="-0.1">−0.1</button><button data-set="0.1">+0.1</button><button data-set="0.5">+0.5</button></div>`;
    } else if (id === 'R-1') {
      s += `<p class="mb-small">${esc(A.RECV_TEXT)}</p><p class="mb-lab">Size</p><div class="fp-row mb-chips">${Object.keys(A.RECVS).map(k => `<button data-recv="${k}" aria-pressed="${!!on && on.model === k}">${A.RECVS[k].L.toLocaleString('en-US')} L</button>`).join('')}</div>`;
      if (on) s += `<p class="mb-small">${esc(A.RECVS[on.model].name)} · ${A.money(A.RECVS[on.model].price)}. A bigger receiver means fewer loads and starts.</p><p class="mb-lab">Drain</p>${Object.keys(A.DRAINS).map(k => `<label class="pp-opt"><input type="radio" name="ap-drain" data-drain="${k}" ${on.drain === k ? 'checked' : ''}><span><b>${esc(A.DRAINS[k].name)}</b> · ${A.money(A.DRAINS[k].price)}<small>${esc(A.DRAINS[k].teaches)}</small></span></label>`).join('')}`;
    } else {
      const m = on && on.model;
      s += `<p class="mb-lab">Dryer</p><div class="pp-pumps">${Object.keys(A.DRYERS).map(k => `<button data-dry="${k}" aria-pressed="${m === k}"><b>${esc(A.DRYERS[k].name.replace(/, (\d+ L\/s)$/, ''))}</b><small>${A.DRYERS[k].rated} L/s · ${A.DRYERS[k].pdp} · ${A.money(A.DRYERS[k].price)}</small></button>`).join('')}<button data-dry="" aria-pressed="${!!on && !m}"><b>No dryer</b><small>wet air</small></button></div>`;
      if (m) s += `<p class="mb-small">${esc(A.DRYERS[m].teaches)}</p>`;
      s += `<p class="mb-lab">Filters after the dryer</p>${Object.keys(A.RFILT).map(k => `<label class="pp-opt"><input type="checkbox" data-rf="${k}" ${on && on[k] ? 'checked' : ''}><span><b>${esc(A.RFILT[k].name)}</b> · ${A.money(A.RFILT[k].price)}<small>${esc(A.RFILT[k].teaches)}</small></span></label>`).join('')}`;
    }
    if (on) s += `<div class="fp-row"><button id="ap-del" class="danger">Take it off the pad</button></div>`;
    return `<div class="fp-sel">${s}</div>`;
  }
  function runCard(r) {
    const gr = C.g.runs[r.id], len = gr ? gr.len : 0;
    let s = `<p><b>${esc(r.id)}</b> · ${esc(sizeName(r.size))} aluminium air pipe${len ? ', ' + A.fm(len) : ''}</p><p class="mb-small">From ${esc(endName(r.a))} to ${esc(endName(r.b))}.</p>`;
    s += `<p class="mb-lab">Size</p><div class="fp-row mb-chips">${A.SIZE_IDS.map(k => `<button data-size="${k}" aria-pressed="${r.size === k}">${esc(sizeName(k))}</button>`).join('')}</div><p class="mb-small">${esc(sizeName(r.size))}: ${A.SIZES[r.size].id} mm inside, ${A.money(A.SIZES[r.size].m)} a metre. Halve the pipe and it loses about 30 times as much pressure: a header wants 40 mm or more, a drop 20 or 25 mm.</p>`;
    if (gr && gr.of > 1) s += `<div class="fp-row"><button data-route="${r.id}">Other route (${gr.pick + 1} of ${gr.of})</button></div>`;
    if (gr && gr.parts.length) s += `<p class="mb-lab">On it</p><div class="pp-dest">${gr.parts.map(p => `<button data-pick="part:${p.id}">${esc(p.id)} ${esc(SHORT[p.kind].toLowerCase())}, ${A.fm(p.pos[1])} up</button>`).join('')}</div>`;
    s += `<p class="mb-lab">Add to this pipe</p>${KIND_GROUPS.map(([h, ks]) => `<p class="pp-grp">${esc(h)}</p><div class="mb-cat">${ks.map(k => `<button data-add-part="${k}"><b>${esc(SHORT[k])}</b><small>${A.money(A.PARTS[k].price)}</small></button>`).join('')}</div>`).join('')}`;
    s += `<div class="fp-row"><button data-tee="${r.id}">Tee a pipe off it</button><button id="ap-del" class="danger">${armed.del ? 'Tap again to take it out' : 'Take the pipe out'}</button></div>`;
    return `<div class="fp-sel">${s}</div>`;
  }
  function partCard(fp) {
    const { r, p } = fp, d = A.PARTS[p.kind], gr = C.g.runs[r.id], gp = gr && gr.parts.find(q => q.id === p.id), y = gp ? gp.pos[1] : 0, vert = gp && vertical(gp);
    let s = `<p><b>${esc(p.id)}</b> · ${esc(d.name)} · ${A.money(d.price)}</p><p class="mb-small">${esc(d.teaches)}</p>`;
    s += `<p class="mb-lab">Where</p><p>${A.fm(gp ? gp.s : p.s)} along ${esc(r.id)}${gr ? ' (of ' + A.fm(gr.len) + ')' : ''}, ${A.fm(y)} up${vert ? ', on the drop' : ', overhead'}${(d.hand || d.reg) && y > A.HAND_MAX ? ' <b class="pp-bad">: out of reach</b>' : ''}</p>`;
    s += vert ? `<div class="fp-row"><button data-ph="0.25" aria-label="Up 25 cm">▲▲</button><button data-ph="0.05" aria-label="Up 5 cm">▲</button><button data-ph="-0.05" aria-label="Down 5 cm">▼</button><button data-ph="-0.25" aria-label="Down 25 cm">▼▼</button></div>`
      : `<div class="fp-row"><button data-ps="-0.25" aria-label="Back 25 cm">◀◀</button><button data-ps="-0.05" aria-label="Back 5 cm">◀</button><button data-ps="0.05" aria-label="On 5 cm">▶</button><button data-ps="0.25" aria-label="On 25 cm">▶▶</button></div>`;
    if (d.hand) s += `<p class="mb-lab">Handle</p><div class="fp-row mb-chips"><button data-open="1" aria-pressed="${p.open !== 0}">Open</button><button data-open="0" aria-pressed="${p.open === 0}">Shut</button></div>`;
    if (d.reg || p.kind === 'psl') s += `<p class="mb-lab">${d.reg ? 'Set pressure' : 'Trips below'}</p><p>${(p.set || 0).toFixed(1)} bar${d.reg ? ': the machine gets this, if at least half a bar more comes in' : ': its contact opens below this'}</p><div class="fp-row"><button data-pset="-0.5">−0.5</button><button data-pset="-0.1">−0.1</button><button data-pset="0.1">+0.1</button><button data-pset="0.5">+0.5</button></div>`;
    s += `<div class="fp-row"><button data-pick="run:${r.id}">The pipe it is on</button><button id="ap-del" class="danger">Take it off</button></div>`;
    return `<div class="fp-sel">${s}</div>`;
  }
  function userCard(u) {
    const run = used()[u.id], row = useRows().find(x => x.u.id === u.id);
    let s = `<p><b>${esc(uName(u))}</b></p>`;
    if (u.kind === 'mach') { const U = A.USE[u.id]; s += `<p class="mb-small">Air for ${esc(U.what)}: ${Object.entries(U.out).map(([o, q]) => `${A.fls(q)} while O:0/${o} is on`).join(', ')}, and ${A.fls(U.bleed)} while it runs. At ${ctx.rate} a shift that averages ${A.fls(row ? row.avg : 0)}.</p><p class="mb-small">Its air comes in at the top of its dump valve, ${A.fm(u.y)} up: the valve dumps the machine's air when you lock it out or an E-stop trips. The maker wants ${A.MIN_OK.toFixed(1)} bar or more there.</p>`; }
    else s += `<p class="mb-small">An air-operated diaphragm pump: it pumps the drink with plant air through its own filter-regulator on the post, about ${A.fls(row ? row.peak : 0)} while it runs. Less air pressure, less pressure in the product line.</p>`;
    s += `<p class="mb-lab">Its air</p><p class="pp-portline"><span>Drop:</span> ${run ? `<button data-pick="run:${run}">${esc(run)}</button>` : `<button data-from="${esc(u.id)}">Run a pipe to it</button>`}</p>`;
    return `<div class="fp-sel">${s}</div>`;
  }
  function testHTML() {
    const t = A.testOf(job(), ctx);
    if (!last) return t ? `<h3>Air test</h3><p class="mb-meas ${t.pass ? 'y' : 'n'}">${t.pass ? 'This system passed its air test.' : 'This system failed its air test.'} Test it again to see the charts.</p>` : '';
    let s = `<h3 id="ap-results">Air test: ${last.pass ? 'passed' : 'failed'}</h3><ul class="fp-checks">${last.lines.map(l => `<li class="${l.pass ? 'y' : 'n'}">${esc(l.text)}</li>`).join('')}</ul>`;
    if (last.notes.length) s += `<p class="mb-lab">Notes</p><ul class="fp-notes">${last.notes.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
    s += traceSVG(last) + usersSVG(last);
    return s;
  }

  // ---------- Changes ----------
  const runOf = id => S.runs.find(r => r.id === id);
  // where a part is along its run (s, from the run's a end), from the last solved geometry; and moving it there (saving
  // puts the parts on a drop back as d, their distance from the machine: air.js anchor())
  const sOf = (r, p) => { const gr = C && C.g.runs[r.id], q = gr && gr.parts.find(x => x.id === p.id); return q ? q.s : p.s !== undefined ? p.s : 0; };
  const setS = (p, s) => { p.s = s; delete p.d; };
  const findPart = id => { for (const r of S.runs) { const p = r.parts.find(q => q.id === id); if (p) return { r, p }; } return null; };
  function soon() { if (queued) return; queued = requestAnimationFrame(() => { queued = 0; if (!el.hidden) update(true); }); }
  function update(light) {
    if (queued) { cancelAnimationFrame(queued); queued = 0; }
    C = A.checks(S, ctx);
    if (view === 'plan') { const d = $('#ap-dyn'); if (d) d.innerHTML = dynSVG(); }
    else { const p = $('#ap-pid'); if (p) { const r = pidSVG(); p.innerHTML = r.svg; p.setAttribute('viewBox', r.vb.join(' ')); } }
    if (!light) {
      const sd = $('#ap-side'), key = conn ? 'conn' : sel ? sel.k + sel.id : '';
      if (sd) { const y = key !== sideKey ? 0 : sd.scrollTop; sideKey = key; sd.innerHTML = sideHTML(); sd.scrollTop = y; bindSide(); }
    }
    status();
  }
  function status() {
    const f = job(), t = A.testOf(f, ctx), inst = A.installed(f), same = !!(inst && C.ok && A.keyOf(inst) === A.keyOf(S) && A.sameSpot(f, ctx));
    const bad = C.checks.filter(c => !c.ok).length, st = $('#ap-status');
    if (st) {
      const ok = same || (t && t.pass) || (!bad && !t);
      st.className = 'fp-status ' + (testing ? '' : ok ? 'y' : 'n');
      st.textContent = testing ? 'Testing…' : same ? '✓ In service' : t && t.pass ? '✓ Passed its test' : bad ? `✗ ${bad} check${bad > 1 ? 's' : ''} to fix` : t ? '✗ Failed its test' : '✓ Ready to test';
    }
    const tb = $('#ap-test'); if (tb) { tb.disabled = testing || !C.ready; tb.title = C.ready ? 'Run the air test: a leak-down, then 30 minutes of the line\'s air (the first 5 through every pipe)' : 'Put a compressor on C-1 and pipe at least one machine first'; }
    const ib = $('#ap-install'); if (ib) { ib.disabled = same || !(t && t.pass); ib.textContent = same ? 'In service' : 'Put it in service'; ib.title = same ? 'The line runs on this air' : t && t.pass ? 'Feed the line from this system' : 'It has to pass its air test first'; }
    el.querySelectorAll('[data-view]').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === view));
  }
  function save() { const g = G(), f = job(); A.setDraft(f, S); S = clone(A.draft(f)); f.changed = Date.now(); g.persist(); }
  function edit(fn) { fn(); last = null; save(); if (sel && !(sel.k === 'run' ? runOf(sel.id) : sel.k === 'part' ? findPart(sel.id) : true)) sel = null; update(); }
  function arm(k) { armed[k] = true; update(); setTimeout(() => { if (armed[k]) { armed[k] = false; if (!el.hidden) update(); } }, 3000); }
  function cutRuns(gone) {
    let grew = true;
    while (grew) { grew = false; for (const r of S.runs) if (!gone.has(r.id) && [r.a, r.b].some(x => x && x.run && gone.has(x.run))) { gone.add(r.id); grew = true; } }
    S.runs = S.runs.filter(r => !gone.has(r.id));
  }
  function removeSel() {
    if (!sel) return;
    if (sel.k === 'pad') { const id = sel.id; edit(() => { S.pads[id] = null; }); }
    else if (sel.k === 'run') edit(() => { cutRuns(new Set([sel.id])); sel = null; });
    else if (sel.k === 'part') { const fp = findPart(sel.id); if (fp) edit(() => { fp.r.parts = fp.r.parts.filter(p => p !== fp.p); sel = { k: 'run', id: fp.r.id }; }); }
  }
  function startConn(from) {
    const u = used();
    if (from.to && u[from.to]) { sel = { k: 'run', id: u[from.to] }; update(); return; } // a used inlet: its pipe
    if (S.runs.length >= A.MAX.runs) { G().toast('That is all the pipes this system can hold.'); return; }
    conn = { from }; sel = null; update();
  }
  function finishConn(to) {
    const from = conn.from; conn = null;
    const same = (a, b) => a && b && (a.run ? b.run === a.run && Math.abs(a.s - b.s) < 0.3 : a.to === b.to);
    if (same(from, to) || (from.run && to.run && from.run === to.run)) { update(); return; }
    const rank = e => (e.to === 'room' ? 0 : e.run ? 1 : 2); // the air flows from the outlet, through a tee, to a machine
    let a = from, b = to; if (rank(b) < rank(a)) { const t = a; a = b; b = t; }
    const id = A.nextTag(S, 'CA');
    edit(() => { S.runs.push({ id, a, b, size: a.to === 'room' ? '40' : '25', pick: -1, parts: [] }); sel = { k: 'run', id }; });
  }
  function teesOn(rid) { const o = []; for (const r of S.runs) for (const k of ['a', 'b']) if (r[k] && r[k].run === rid) o.push(r[k].s); return o; }
  // Where a new part goes: valves, regulators and filters on the drop, between 1.1 and 1.95 m up (the ball valve first,
  // the rest after what is there); instruments overhead (a gauge at the far end shows what the header loses)
  function addPart(kind) {
    const r = sel && sel.k === 'run' && runOf(sel.id), d = A.PARTS[kind]; if (!r || !d) return;
    if (r.parts.length >= A.MAX.parts) { G().toast('That is all the parts one pipe can hold.'); return; }
    const gr = C.g.runs[r.id];
    if (!gr || !gr.pts.length) { G().toast('Join both ends of the pipe first.'); return; }
    const len = gr.len, tk = r.parts.map(p => sOf(r, p)).concat(teesOn(r.id)), free = s => tk.every(t => Math.abs(t - s) >= 0.15 - 1e-6);
    const yAt = s => PI.pointAt(gr.pts, s).p[1];
    const toUser = r.b && r.b.to && r.b.to !== 'room' ? 'b' : r.a && r.a.to && r.a.to !== 'room' ? 'a' : null;
    const fS = s => (toUser === 'a' ? len - s : s);
    const dropSpots = () => { const c = []; for (let q = 0.05; q <= len - 0.05 + 1e-9; q += 0.05) { const qq = Math.round(q * 100) / 100, y = yAt(qq); if (y >= 1.1 - 1e-9 && y <= 1.95 + 1e-9 && free(qq)) c.push(qq); } return c.sort((x, y) => fS(x) - fS(y)); };
    let s = null;
    const onDrop = d.hand || d.reg || (d.cat === 'inline' && !d.meter);
    if (toUser && (onDrop || gr.hi - gr.lo < 0.4)) {
      const c = dropSpots();
      if (kind === 'ball') s = c.length ? c[0] : null;
      else {
        const lastF = Math.max(-1, ...r.parts.filter(p => { const q = A.PARTS[p.kind]; return q.hand || q.reg || q.cat === 'inline'; }).map(p => fS(sOf(r, p))));
        const after = c.filter(q => fS(q) > lastF);
        s = after.length ? after[0] : c.length ? c[c.length - 1] : null;
      }
    }
    if (s === null) {
      const lo = gr.lo, hi = gr.hi, want = { pt: lo + 0.8, ft: lo + 0.4, pi: hi - 0.4, drain: hi - 0.3, psl: (lo + hi) / 2 }[kind];
      if (want !== undefined && want >= lo && want <= hi && free(want)) s = Math.round(want * 100) / 100;
      else {
        const cuts = [lo].concat(tk.filter(t => t > lo && t < hi), [hi]).sort((a, b) => a - b); let bw = -1;
        for (let i = 1; i < cuts.length; i++) if (cuts[i] - cuts[i - 1] > bw) { bw = cuts[i] - cuts[i - 1]; s = (cuts[i] + cuts[i - 1]) / 2; }
        if (s === null) s = len / 2;
      }
    }
    const id = A.nextTag(S, d.tag), p = { id, kind, s: Math.round(s * 100) / 100 };
    if (d.hand) p.open = 1; if (d.reg) p.set = A.SET_FR; if (kind === 'psl') p.set = 4.5;
    edit(() => { r.parts.push(p); sel = { k: 'part', id }; });
  }
  function nudgePart(ds) {
    const fp = sel && sel.k === 'part' && findPart(sel.id); if (!fp) return;
    const gr = C.g.runs[fp.r.id], len = gr ? gr.len : 0;
    edit(() => { setS(fp.p, Math.round(Math.max(0, Math.min(len, sOf(fp.r, fp.p) + ds)) * 100) / 100); });
  }
  // up or down on a drop: which way that is along the pipe depends on which way the pipe runs
  function raisePart(dh) {
    const fp = sel && sel.k === 'part' && findPart(sel.id), gr = fp && C.g.runs[fp.r.id], gp = gr && gr.parts.find(q => q.id === fp.p.id); if (!gp) return;
    nudgePart(gp.vec[1] < 0 ? -dh : dh);
  }
  function sOnRun(gr, x, z) {
    let best = { d: Infinity, s: 0 }, acc = 0;
    for (let i = 1; i < gr.pts.length; i++) {
      const a = gr.pts[i - 1], b = gr.pts[i], L3 = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), dx = b[0] - a[0], dz = b[2] - a[2], L2 = dx * dx + dz * dz;
      if (L2 > 1e-9) { const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[2]) * dz) / L2)), d = Math.hypot(x - a[0] - dx * t, z - a[2] - dz * t); if (d < best.d) best = { d, s: acc + t * L3 }; }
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
      try { r = A.commission(S, ctx); } catch (e) { console.error(e); }
      testing = false;
      if (!r) { g.toast('The air test could not run.', 'bad'); update(); return; }
      last = r; A.saveTest(f, r); g.persist();
      g.toast(r.pass ? 'It passed its air test. Put it in service to run the line on it.' : 'It failed its air test. The results say what went wrong.', r.pass ? 'ok' : 'bad');
      sideKey = 'results'; sel = null; conn = null; update();
      const h = $('#ap-results'); if (h) h.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }, 30);
  }
  function install() {
    const g = G(), f = job();
    if (!A.install(f, ctx)) { g.toast('Only a system that passes its air test goes in service. Test it first.', 'bad'); return; }
    f.changed = Date.now(); g.persist();
    try { sessionStorage.setItem('plcfactory.boot', 'play'); sessionStorage.setItem('plcfactory.facair', '1'); } catch (e) { /* ignore */ }
    g.toast('Putting your compressed air in service…', 'ok'); setTimeout(() => location.reload(), 300);
  }
  function uninstall() {
    const g = G(), f = job(); A.uninstall(f); f.changed = Date.now(); g.persist();
    try { sessionStorage.setItem('plcfactory.boot', 'play'); } catch (e) { /* ignore */ }
    g.toast('Taking your compressed air out of service: the rented compressor feeds the line again…', 'ok'); setTimeout(() => location.reload(), 300);
  }

  // ---------- Input ----------
  function shell() {
    return `<div class="fp-bar"><b>AIR</b><span class="fp-title">${esc(job().name)}: pipe the compressed air</span><span class="pp-views"><button data-sys="product" aria-pressed="false">Product</button><button data-sys="air" aria-pressed="true">Air</button>${P.sumpPlan ? '<button data-sys="sump" aria-pressed="false">Sump</button>' : ''}</span><span class="pp-views"><button data-view="plan">Plan</button><button data-view="pid">P&amp;ID</button></span><span class="sp"></span>
      <button id="ap-status" class="fp-status"></button><button id="ap-test" class="primary">Test it</button><button id="ap-install">Put it in service</button><button id="ap-3d">See it in 3D</button><button id="ap-close">Close</button></div>
      <div class="fp-main"><div class="fp-map pp-map">${view === 'plan' ? `<svg id="ap-svg" viewBox="${vb.map(n3).join(' ')}" preserveAspectRatio="xMidYMid meet" role="application" aria-label="Floor plan of the hall seen from above, with the door at the bottom and the compressor room at the top right. Tap a pad, a pipe or an air inlet; drag the floor to look round." tabindex="0">
        <g>${staticSVG()}</g><g id="ap-dyn"></g></svg>
        <div class="pp-zoom"><button data-zoom="0.8" aria-label="Zoom in">+</button><button data-zoom="1.25" aria-label="Zoom out">−</button><button data-zoom="fit">Fit</button><button data-zoom="room">Room</button><button data-zoom="hall">Hall</button></div>`
        : `<svg id="ap-pid" class="pp-pid" viewBox="0 0 800 500" preserveAspectRatio="xMidYMid meet" role="img" aria-label="P&ID of your compressed air"></svg>`}</div><div class="fp-side" id="ap-side"></div></div>`;
  }
  function toWorld(svg, e) { const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY; const r = pt.matrixTransform(svg.getScreenCTM().inverse()); return [r.x, r.y]; }
  function setView(v) { if (v === view) return; view = v; drag = null; el.innerHTML = shell(); bindShell(); update(); }
  function toProduct() { close(); if (P.pipePlan) P.pipePlan.open(); }
  function bindShell() {
    $('#ap-close').onclick = close; $('#ap-test').onclick = test; $('#ap-install').onclick = install; $('#ap-3d').onclick = look3D;
    $('#ap-status').onclick = () => { const c = $('#ap-results') || $('#ap-side .fp-checks'); if (c) c.scrollIntoView({ block: 'start', behavior: 'smooth' }); };
    el.querySelectorAll('[data-view]').forEach(b => b.onclick = () => setView(b.dataset.view));
    el.querySelectorAll('[data-sys]').forEach(b => b.onclick = () => { if (b.dataset.sys === 'product') toProduct(); else if (b.dataset.sys === 'sump' && P.sumpPlan) { close(); P.sumpPlan.open(); } });
    el.querySelectorAll('[data-zoom]').forEach(b => b.onclick = () => { const z = b.dataset.zoom; if (z === 'fit') { vb = fitBox(); setVB(); } else if (z === 'hall') { vb = FULL.slice(); setVB(); } else if (z === 'room') { vb = roomBox(); setVB(); } else zoom(+z); });
    const pid = $('#ap-pid');
    if (pid) pid.addEventListener('click', e => { const g = e.target.closest('[data-sel]'); if (!g) return; const i = g.dataset.sel.indexOf(':'); sel = { k: g.dataset.sel.slice(0, i), id: g.dataset.sel.slice(i + 1) }; conn = null; update(); });
    const svg = $('#ap-svg'); if (!svg) return;
    svg.addEventListener('wheel', e => { e.preventDefault(); zoom(e.deltaY > 0 ? 1.15 : 0.87, toWorld(svg, e)); }, { passive: false });
    const cap = id => { try { svg.setPointerCapture(id); } catch (err) { /* a pointer that is already gone */ } };
    const fingers = new Map();
    const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]) || 1; };
    svg.addEventListener('pointerdown', e => {
      if (e.pointerType === 'touch') fingers.set(e.pointerId, [e.clientX, e.clientY]);
      if (fingers.size === 2) {
        if (drag && drag.moved && (drag.k === 'part' || drag.k === 'spart')) { last = null; save(); update(); }
        const [a, b] = [...fingers.values()];
        drag = { k: 'pinch', d0: spread(), vb0: vb.slice(), c: toWorld(svg, { clientX: (a[0] + b[0]) / 2, clientY: (a[1] + b[1]) / 2 }) };
        e.preventDefault(); return;
      }
      if (drag && drag.k === 'pinch') return;
      const w = toWorld(svg, e), port = e.target.closest('[data-port]'), g = e.target.closest('[data-sel]'), mach = e.target.closest('[data-user]');
      if (port) {
        const k = port.dataset.port, end = { to: k };
        if (conn) { if (!used()[k]) finishConn(end); else G().toast('That inlet already has a pipe on it.'); e.preventDefault(); return; }
        drag = { k: 'port', end, sx: e.clientX, sy: e.clientY, pid: e.pointerId }; cap(e.pointerId); e.preventDefault(); return;
      }
      if (g) {
        const i = g.dataset.sel.indexOf(':'), k = g.dataset.sel.slice(0, i), id = g.dataset.sel.slice(i + 1);
        if (conn) { if (k === 'run') { const gr = C.g.runs[id]; if (gr && gr.pts.length) finishConn({ run: id, s: Math.round(Math.max(gr.lo, Math.min(gr.hi, sOnRun(gr, w[0], w[1]).s)) * 100) / 100 }); } e.preventDefault(); return; }
        sel = { k, id };
        if (k === 'part') {
          const fp = findPart(id);
          drag = g.dataset.stack ? { k: 'spart', id, z0: w[1], s0: fp ? sOf(fp.r, fp.p) : 0, moved: false, pid: e.pointerId } : { k: 'part', id, moved: false, pid: e.pointerId };
          cap(e.pointerId);
        } else drag = null;
        e.preventDefault(); update(); return;
      }
      // the floor (or a machine: a tap on one that uses air picks it): pan
      const m = svg.getScreenCTM();
      drag = { k: 'pan', sx: e.clientX, sy: e.clientY, vb0: vb.slice(), scale: m ? m.a : 1, moved: false, pid: e.pointerId, user: mach ? mach.dataset.user : null };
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
      if (drag.k === 'part') {
        const fp = findPart(drag.id), gr = fp && C.g.runs[fp.r.id]; if (!gr || !gr.pts.length) return;
        const s = Math.round(Math.max(0, Math.min(gr.len, sOnRun(gr, w[0], w[1]).s)) * 20) / 20;
        if (Math.abs(s - sOf(fp.r, fp.p)) < 1e-6) return;
        setS(fp.p, s); drag.moved = true; soon();
      } else if (drag.k === 'spart') {
        // drag a part in a drop's list: down the list lowers it (half a metre for each metre of drag)
        const fp = findPart(drag.id), gr = fp && C.g.runs[fp.r.id], gp = gr && gr.parts.find(q => q.id === drag.id); if (!gp) return;
        const dh = -(w[1] - drag.z0) * 0.5, s = Math.round(Math.max(0, Math.min(gr.len, drag.s0 + (gp.vec[1] < 0 ? -dh : dh))) * 20) / 20;
        if (Math.abs(s - sOf(fp.r, fp.p)) < 1e-6) return;
        setS(fp.p, s); drag.moved = true; soon();
      }
    });
    const end = e => {
      fingers.delete(e.pointerId);
      if (drag && drag.k === 'pinch') { if (!fingers.size) drag = null; return; }
      if (!drag || e.pointerId !== drag.pid) return;
      const d = drag; drag = null;
      if (d.k === 'pan') { if (!d.moved) { if (d.user) { sel = { k: 'user', id: d.user }; conn = null; update(); } else if (sel || conn) { sel = null; conn = null; update(); } } return; }
      if (d.k === 'port') { startConn(d.end); return; }
      if (d.moved) { last = null; save(); update(); }
    };
    svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
  }
  function bindSide() {
    const s = $('#ap-side'), on = (id, fn) => { const b = s.querySelector('#' + id); if (b) b.onclick = fn; };
    const pad = () => sel && sel.k === 'pad' ? sel.id : null;
    s.querySelectorAll('[data-add-part]').forEach(b => b.onclick = () => addPart(b.dataset.addPart));
    s.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => { const i = b.dataset.pick.indexOf(':'); sel = { k: b.dataset.pick.slice(0, i), id: b.dataset.pick.slice(i + 1) }; conn = null; update(); });
    s.querySelectorAll('[data-from]').forEach(b => b.onclick = () => startConn({ to: b.dataset.from }));
    s.querySelectorAll('[data-to]').forEach(b => b.onclick = () => finishConn({ to: b.dataset.to }));
    s.querySelectorAll('[data-tee]').forEach(b => b.onclick = () => { const gr = C.g.runs[b.dataset.tee]; if (gr && gr.pts.length) startConn({ run: b.dataset.tee, s: Math.round((gr.lo + gr.hi) / 2 * 100) / 100 }); });
    s.querySelectorAll('[data-comp]').forEach(b => b.onclick = () => { const id = pad(); if (!id) return; edit(() => { const o = S.pads[id]; S.pads[id] = { model: b.dataset.comp, set: o && o.set ? o.set : id === 'C-2' ? 7.2 : 7.5 }; }); });
    s.querySelectorAll('[data-set]').forEach(b => b.onclick = () => { const id = pad(), o = id && S.pads[id]; if (!o) return; edit(() => { o.set = Math.round(Math.max(5.5, Math.min(9.5, o.set + +b.dataset.set)) * 10) / 10; }); });
    s.querySelectorAll('[data-recv]').forEach(b => b.onclick = () => edit(() => { const o = S.pads['R-1']; S.pads['R-1'] = { model: b.dataset.recv, drain: o ? o.drain : 'zero' }; }));
    s.querySelectorAll('[data-drain]').forEach(b => b.onchange = () => { const o = S.pads['R-1']; if (o) edit(() => { o.drain = b.dataset.drain; }); });
    s.querySelectorAll('[data-dry]').forEach(b => b.onclick = () => edit(() => { const o = S.pads['D-1'] || { gp: 1, coal: 1 }; S.pads['D-1'] = { model: b.dataset.dry || null, gp: o.gp ? 1 : 0, coal: o.coal ? 1 : 0 }; if (!b.dataset.dry && !o.gp && !o.coal) S.pads['D-1'] = null; }));
    s.querySelectorAll('[data-rf]').forEach(b => b.onchange = () => edit(() => { const o = S.pads['D-1'] || { model: null, gp: 0, coal: 0 }; o[b.dataset.rf] = b.checked ? 1 : 0; S.pads['D-1'] = o.model || o.gp || o.coal ? o : null; }));
    s.querySelectorAll('[data-size]').forEach(b => b.onclick = () => { const r = sel && runOf(sel.id); if (r) edit(() => { r.size = b.dataset.size; }); });
    s.querySelectorAll('[data-route]').forEach(b => b.onclick = () => { const r = runOf(b.dataset.route), gr = C.g.runs[b.dataset.route]; if (r && gr) edit(() => { r.pick = (gr.pick + 1) % gr.of; }); });
    s.querySelectorAll('[data-ps]').forEach(b => b.onclick = () => nudgePart(+b.dataset.ps));
    s.querySelectorAll('[data-ph]').forEach(b => b.onclick = () => raisePart(+b.dataset.ph));
    s.querySelectorAll('[data-open]').forEach(b => b.onclick = () => { const fp = sel && findPart(sel.id); if (fp) edit(() => { fp.p.open = +b.dataset.open; }); });
    s.querySelectorAll('[data-pset]').forEach(b => b.onclick = () => { const fp = sel && findPart(sel.id); if (fp) edit(() => { fp.p.set = Math.round(Math.max(1, Math.min(8, (fp.p.set || 0) + +b.dataset.pset)) * 10) / 10; }); });
    on('ap-cancel', () => { conn = null; update(); });
    on('ap-del', () => {
      const needs = sel && sel.k === 'run' && (runOf(sel.id) || {}).parts && runOf(sel.id).parts.length;
      if (needs && !armed.del) return arm('del'); armed.del = false; removeSel();
    });
    on('ap-start', () => { edit(() => { S = A.suggest(ctx); sel = null; }); vb = fitBox(); setVB(); });
    on('ap-suggest', () => { if ((S.runs.length || A.PADS.some(id => S.pads[id])) && !armed.suggest) return arm('suggest'); armed.suggest = false; edit(() => { S = A.suggest(ctx); sel = null; }); vb = fitBox(); setVB(); });
    on('ap-clear', () => { if (!armed.clear) return arm('clear'); armed.clear = false; edit(() => { S = A.empty(); sel = null; }); });
    on('ap-uninst', () => { if (!armed.uninst) return arm('uninst'); armed.uninst = false; uninstall(); });
  }
  // Keys: arrows move a part (up and down on a drop; along the pipe overhead; Shift for more), Delete takes it off,
  // T tests, P switches plan and P&ID, Escape lets go and closes
  function key(e) {
    if (peek) { if (e.key === 'Escape') back(); return; }
    if (/INPUT|SELECT|TEXTAREA/.test((document.activeElement || {}).tagName || '') && !/checkbox|radio/.test(document.activeElement.type)) return;
    if (e.key === 'Escape') { if (conn) { conn = null; update(); } else if (sel) { sel = null; update(); } else close(); return; }
    const big = e.shiftKey, mv = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (mv && sel && sel.k === 'part') {
      e.preventDefault();
      const fp = findPart(sel.id), gr = fp && C.g.runs[fp.r.id], gp = gr && gr.parts.find(q => q.id === sel.id);
      if (gp && vertical(gp) && mv[1]) raisePart(-mv[1] * (big ? 0.25 : 0.05)); else nudgePart((mv[0] || -mv[1]) * (big ? 0.25 : 0.05));
      return;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { e.preventDefault(); removeSel(); return; }
    if ((e.key === 't' || e.key === 'T') && !e.ctrlKey && !e.metaKey) { test(); return; }
    if ((e.key === 'p' || e.key === 'P') && !e.ctrlKey && !e.metaKey) setView(view === 'plan' ? 'pid' : 'plan');
  }

  P.airPlan = { open, close, isOpen, covers, key, peeking: () => peek, state: () => ({ sys: S, ctx, C, sel, conn, last, view, testing, vb }) };
})(window);
