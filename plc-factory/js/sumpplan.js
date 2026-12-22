/* PLC Factory - step 6, Part 3c: "Drain the floor", the floor sump planner. A top-down plan of the hall: put the pit
 * in the floor near the filler (tap the floor, then drag it); a trench drain runs from under the filler's fill head to
 * the pit, and the discharge runs up out of the hatch and overhead (3.1 m) to SC-1, the building drain in the back wall.
 * The Section view cuts through the pit: drag the four floats (OFF, LEAD, LAG, ALARM) up and down and see where the
 * trench comes in and how much water each pump's motor needs over it. Cards choose the pit, the two drain pumps, the
 * valves on each riser (and where they sit), the guide rails and the discharge size. The checks say what is wrong as you
 * go; Test it runs the hour (sump.js: drips, a 20-minute washdown, a dumped batch) and Put it in service takes the
 * water off the floor with your sump instead of a contractor's pump. Saved in save.factory.pipes.sump.draft
 * (FORMAT.md, "Your floor sump (Part 3c)").
 */
(function (root) {
  'use strict';
  const P = root.PLCF, SU = P.SUMP, F = P.FACTORY, PI = P.PIPE, G = () => P.game;
  if (!SU || !F || !PI) return;
  const H = F.HALL;
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const n3 = v => (Math.round(v * 1000) / 1000).toString();
  const clone = o => JSON.parse(JSON.stringify(o));
  const el = document.createElement('div'); el.id = 'spln'; el.hidden = true;
  el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Drain the floor: your sump');
  document.body.appendChild(el);
  const bar = document.createElement('div'); bar.id = 'sp-peek'; bar.hidden = true; document.body.appendChild(bar);
  let S = null, ctx = null, C = null, drag = null, armed = {}, last = null, view = 'plan', peek = false, queued = 0, testing = false, walkBack = false, vb = null, fsel = null;
  const job = () => G().save.factory;
  const FULL = [H.x0 - 0.8, H.z0 - 0.8, H.x1 - H.x0 + 1.6, H.z1 - H.z0 + 1.6];
  const T = SU.TAGS, fcm = SU.fcm, money = SU.money;
  const short = n => n.split(' ').pop();

  // ---------- Open, close, look in 3D ----------
  function open() {
    const g = G(), f = job();
    if (!f) { if (P.factoryUI) P.factoryUI.open('job'); g.toast('First pick what your factory makes, on the job board.'); return; }
    const c = SU.ctxOf(f);
    if (!c) { g.toast('Build your line first (Plan the line): the trench starts under the filler.'); return; }
    ctx = c;
    S = clone(SU.draft(f) || SU.installed(f) || SU.empty());
    drag = null; armed = {}; peek = false; view = 'plan'; last = null; fsel = null;
    if (document.pointerLockElement) document.exitPointerLock();
    if (g.clearKeys) g.clearKeys();
    for (const o of [P.factoryUI, P.factoryPlan, P.machineBuilder, P.pipePlan, P.airPlan]) if (o && o.isOpen && o.isOpen()) o.close();
    if (document.body.classList.contains('term') && g.closeTerm) g.closeTerm();
    walkBack = !!(g.scene && g.scene.mode === 'walk');
    C = SU.checks(S, ctx); vb = fitBox();
    el.hidden = false; document.body.classList.add('spopen');
    el.innerHTML = shell(); bindShell(); vb = fitBox(); setVB(); update();
    const b = $('#sp-close'); if (b) b.focus();
  }
  function close() {
    if (el.hidden && bar.hidden) return;
    el.hidden = true; bar.hidden = true; peek = false; drag = null;
    document.body.classList.remove('spopen', 'sppeek');
    const g = G(), S3 = g.scene; if (S3 && S3.clearSumpDraft) S3.clearSumpDraft();
    if (walkBack && S3 && S3.mode === 'orbit') g.setMode('walk');
  }
  const isOpen = () => !el.hidden || !bar.hidden;
  const covers = () => !el.hidden;
  function look3D() {
    const g = G(), S3 = g.scene; if (!S3) return;
    if (!S.pit) { g.toast('Put the pit in the floor first.'); return; }
    peek = true; el.hidden = true; bar.hidden = false; document.body.classList.add('sppeek');
    const bad = C.checks.filter(c => !c.ok).length;
    bar.innerHTML = `<span>${C.ok ? 'Your sump passes every check.' : bad + ' check' + (bad > 1 ? 's' : '') + ' to fix. Red is in the way, out of reach or wrong.'} The discharge runs 3.1 m up.</span><button id="sp-back" class="primary">Back to the plan</button>`;
    $('#sp-back').onclick = back;
    if (S3.mode !== 'orbit') g.setMode('orbit');
    if (S3.showSumpDraft) S3.showSumpDraft(S, ctx, C.bad);
    if (S3.pipeGoal) S3.goal = S3.pipeGoal(fitBox(), S3.sumpDraftFocus); else if (S3.hallGoal) S3.goal = S3.hallGoal();
  }
  function back() { peek = false; bar.hidden = true; el.hidden = false; document.body.classList.remove('sppeek'); const S3 = G().scene; if (S3 && S3.clearSumpDraft) S3.clearSumpDraft(); update(); }

  // ---------- The view box ----------
  function fitBox() {
    const xs = [ctx.start[0], SU.SC1.x], zs = [ctx.start[1], H.z0];
    if (S && S.pit) { xs.push(S.pit.x); zs.push(S.pit.z); }
    if (C && C.g.disch) for (const p of C.g.disch.pts) { xs.push(p[0]); zs.push(p[2]); }
    const x0 = Math.min(...xs) - 3, x1 = Math.max(...xs) + 3, z0 = Math.min(...zs) - 1.5, z1 = Math.max(...zs) + 3;
    const svg = $('#sp-svg'), r = svg && svg.getBoundingClientRect(), pw = r && r.width > 50 ? r.width / 36 : 20, ph = r && r.height > 50 ? r.height / 36 : 13;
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
  function setVB() { const s = $('#sp-svg'); if (s) s.setAttribute('viewBox', vb.map(n3).join(' ')); }

  // ---------- The plan (world metres: x to the right, z down, the door at the bottom) ----------
  const R = (r, cls, extra) => `<rect x="${n3(r[0])}" y="${n3(r[2])}" width="${n3(r[1] - r[0])}" height="${n3(r[3] - r[2])}" class="${cls}"${extra || ''}/>`;
  const TX = (x, z, t, cls, extra) => `<text x="${n3(x)}" y="${n3(z)}" class="${cls}"${extra || ''}>${esc(t)}</text>`;
  function staticSVG() {
    const o = [], m = H.msb, B = H.build, RM = H.comp;
    o.push(R([H.x0, H.x1, H.z0, H.z1], 'fp-floor'));
    for (let x = Math.ceil(H.x0); x <= H.x1; x++) o.push(`<line x1="${x}" y1="${H.z0}" x2="${x}" y2="${H.z1}" class="${x % 5 ? 'fp-g1' : 'fp-g5'}"/>`);
    for (let z = Math.ceil(H.z0); z <= H.z1; z++) o.push(`<line x1="${H.x0}" y1="${z}" x2="${H.x1}" y2="${z}" class="${z % 5 ? 'fp-g1' : 'fp-g5'}"/>`);
    o.push(R([B.x0, B.x1, B.z0, B.z1], 'pp-area'));
    const d = H.door, rv = H.recv, sp = H.ship;
    o.push(`<path d="M${H.x0} ${H.z1} V${rv.z + rv.w / 2} M${H.x0} ${rv.z - rv.w / 2} V${H.z0} H${H.x1} V${sp.z - sp.w / 2} M${H.x1} ${sp.z + sp.w / 2} V${H.z1} H${d.x + d.w / 2} M${d.x - d.w / 2} ${H.z1} H${H.x0}" class="fp-wall"/>`);
    o.push(TX(d.x, H.z1 + 0.65, 'Door', 'fp-lbl', ' text-anchor="middle"'));
    for (const ob of F.obstacles()) o.push(R(ob, 'fp-thing'));
    o.push(R([m.x0, m.x1, H.z0 + m.d, H.z0 + m.d + F.MSB.space], 'fp-keep'), TX((m.x0 + m.x1) / 2, H.z0 + m.d + F.MSB.space + 0.9, 'MSB-1 (keep clear)', 'fp-lbl', ' text-anchor="middle"'));
    o.push(R([RM.x0, RM.x1, RM.z0, RM.z1], 'fp-room'), TX((RM.x0 + RM.x1) / 2 - 0.4, RM.z1 - 1.45, 'Compressor room', 'fp-lbl', ' text-anchor="middle"'));
    o.push(R(F.DESK_BLOCK, 'fp-thing fp-desk'));
    // SC-1: the building drain's connection through the back wall
    o.push(`<circle cx="${SU.SC1.x}" cy="${n3(H.z0 + 0.12)}" r="0.22" class="sp-sc1"/>`, TX(SU.SC1.x, H.z0 + 0.85, 'SC-1 building drain', 'fp-lbl', ' text-anchor="middle"'));
    // your line, greyed; the filler, where the trench starts, picked out
    const v = ctx.v, L = ctx.L;
    v.links.forEach(k => { if (k) o.push(`<path d="M${k.pts.map(p => n3(p[0]) + ' ' + n3(p[1])).join(' L')}" class="pp-belt"/>`); });
    L.m.forEach((q, i) => {
      if (!q) return;
      const fill = i === ctx.filler.i;
      o.push(`<g class="pp-mach${fill ? ' sp-filler' : ' ap-noair'}">${R(F.zoneW(q), 'pp-zone')}${R(F.rectW(q, [0, 5, -0.62, 0.62]), 'pp-body')}${R(F.rectW(q, [3.8, 5, 0.9, 2.15]), 'pp-panel')}${R(F.rectW(q, [2.13, 2.67, 2.15, 2.55]), 'pp-panel')}</g>`);
      const [cx, cz] = F.toW(q, 2.5, 0);
      o.push(TX(cx, cz + (fill ? 0.95 : 0.2), (i + 1) + ': ' + v.cat[i].name.replace(/^Bottle /, ''), 'pp-mname', ' text-anchor="middle"'));
    });
    // the product system's equipment (it is planned in Product)
    const ps = PI.draft(job()) || PI.installed(job());
    if (ps) for (const e of ps.eq) { const r = PI.footprint(e); o.push(R(r, 'sp-other'), TX((r[0] + r[1]) / 2, (r[2] + r[3]) / 2 + 0.12, e.id, 'sp-otherlbl', ' text-anchor="middle"')); }
    return o.join('');
  }
  function dynSVG() {
    const o = [], g = C.g, bad = C.bad || {};
    o.push(`<circle cx="${n3(ctx.start[0])}" cy="${n3(ctx.start[1])}" r="0.16" class="sp-start"/>`);
    if (!S.pit) { o.push(TX(ctx.start[0], ctx.start[1] - 0.4, 'The trench starts here, under the fill head', 'sp-hint', ' text-anchor="middle"')); return o.join(''); }
    const tr = g.trench, ds = g.disch, pit = g.pit;
    if (tr && tr.pts.length > 1) {
      const d = 'M' + tr.pts.map(p => n3(p[0]) + ' ' + n3(p[1])).join(' L');
      o.push(`<g data-sel="trench"><path d="${d}" class="sp-trench${bad.trench ? ' bad' : ''}"/><path d="${d}" class="sp-grate"/></g>`);
      // named beside its longest stretch, on the side away from the pit (a short one goes unnamed: its card says it)
      const [a, b] = longestSeg(tr.pts);
      if (a && tr.len > 3) {
        const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, L = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L;
        const sg = (pit.x - mx) * nx + (pit.z - mz) * nz > 0 ? -1 : 1, along = Math.abs(nx) > 0.7;
        o.push(TX(mx + nx * sg * 0.35, mz + nz * sg * 0.35 + 0.1, `${T.trench} trench drain ${tr.len.toFixed(1)} m`, 'sp-lbl', along ? ` text-anchor="${nx * sg > 0 ? 'start' : 'end'}"` : ' text-anchor="middle"'));
      }
    }
    if (ds && ds.pts.length > 1) {
      const d = 'M' + ds.pts.map(p => n3(p[0]) + ' ' + n3(p[2])).join(' L');
      o.push(`<path d="${d}" class="sp-disch${bad.route ? ' bad' : ''}"/>`);
      const xz = ds.pts.map(p => [p[0], p[2]]), [a, b] = longestSeg(xz);
      if (a) o.push(TX((a[0] + b[0]) / 2 + 0.25, (a[1] + b[1]) / 2 + 0.45, `${T.line} overhead ${SU.Y} m`, 'sp-lbl sp-dlbl', ''));
    }
    const pn = g.panel;
    if (pn) o.push(R(pn.r, 'sp-panel' + (bad.panel ? ' bad' : '')), TX(pn.x + pn.face[0] * 0.3, pn.z + (pn.face[1] > 0 ? 0.55 : pn.face[1] < 0 ? -0.3 : 0.1), T.panel, 'sp-lbl', ` text-anchor="${pn.face[0] > 0 ? 'start' : pn.face[0] < 0 ? 'end' : 'middle'}"`));
    const hs = pit.r * 0.72;
    o.push(`<g data-drag="pit" class="sp-pitg${bad.pit ? ' bad' : ''}"><circle cx="${n3(pit.x)}" cy="${n3(pit.z)}" r="${n3(pit.r + 0.15)}" class="sp-pithit"/><circle cx="${n3(pit.x)}" cy="${n3(pit.z)}" r="${n3(pit.r)}" class="sp-pit"/>${R([pit.x - hs, pit.x + hs, pit.z - hs, pit.z + hs], 'sp-hatch')}</g>`);
    // the pit's tag where it is clearest of the trench, the discharge and the panel
    const avoid = [];
    if (tr) for (let i = 1; i < tr.pts.length; i++) for (let k = 0; k <= 4; k++) avoid.push([tr.pts[i - 1][0] + (tr.pts[i][0] - tr.pts[i - 1][0]) * k / 4, tr.pts[i - 1][1] + (tr.pts[i][1] - tr.pts[i - 1][1]) * k / 4]);
    if (ds && ds.pts.length > 2) { const a = ds.pts[1], b = ds.pts[2]; for (let k = 0; k <= 4; k++) avoid.push([a[0] + (b[0] - a[0]) * k / 4, a[2] + (b[2] - a[2]) * k / 4]); }
    if (pn) avoid.push([pn.x, pn.z], [pn.x + pn.face[0] * 0.8, pn.z + pn.face[1] * 0.8]);
    const cands = [[pit.x, pit.z - pit.r - 0.3, 'middle', [0, -1]], [pit.x, pit.z + pit.r + 0.55, 'middle', [0, 1]], [pit.x + pit.r + 0.3, pit.z + 0.1, 'start', [1.2, 0]], [pit.x - pit.r - 0.3, pit.z + 0.1, 'end', [-1.2, 0]]];
    let best = cands[0], bd = -1;
    for (const c of cands) { const px = c[0] + c[3][0] * 0.6, pz = c[1] + c[3][1] * 0.2, d = Math.min(9, ...avoid.map(q => Math.hypot(q[0] - px, q[1] - pz))); if (d > bd + 1e-6) { bd = d; best = c; } }
    o.push(TX(best[0], best[1], `${T.pit} · ${short(SU.PITS[S.pit.model].name)}`, 'sp-tag', ` text-anchor="${best[2]}"`));
    return o.join('');
  }
  function longestSeg(pts) { let best = [null, null], bl = 0.8; for (let i = 1; i < pts.length; i++) { const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); if (l > bl) { bl = l; best = [pts[i - 1], pts[i]]; } } return best; }

  // ---------- The section through the pit (metres: x across the pit, y down from the floor) ----------
  function secSVG() {
    if (!S.pit) return { svg: `<text x="0" y="0.2" class="sp-hint" text-anchor="middle">Put the pit in the floor first (Plan view)</text>`, vb: [-2.2, -1.2, 4.4, 2.8] };
    const pd = SU.PITS[S.pit.model], pu = SU.PUMPS[S.pump], fl = S.floats, D = pd.depth, Rr = pd.d / 2, tr = C.g.trench, inlet = tr ? tr.inlet : D - 0.1;
    const o = [], y = h => n3(D - h), wx = -Rr - 1.6, bad = C.bad || {};
    // floor, the pit's walls and its hatch
    o.push(`<rect x="${n3(wx)}" y="0" width="${n3(-wx + Rr + 1.8)}" height="${n3(D + 0.25)}" class="sp-earth"/>`);
    o.push(`<rect x="${n3(-Rr)}" y="0" width="${n3(pd.d)}" height="${n3(D)}" class="sp-well"/>`);
    // what the last test reached: the washdown's peak and the dump's
    if (last && last.maxD) o.push(`<rect x="${n3(-Rr)}" y="${y(last.maxD)}" width="${n3(pd.d)}" height="${n3(last.maxD)}" class="sp-water"/>`);
    else o.push(`<rect x="${n3(-Rr)}" y="${y(fl.off)}" width="${n3(pd.d)}" height="${n3(fl.off)}" class="sp-water"/>`);
    o.push(`<path d="M${n3(wx)} 0 H${n3(-Rr)} V${n3(D)} H${n3(Rr)} V0 H${n3(Rr + 1.8)}" class="sp-wall"/>`);
    o.push(`<rect x="${n3(-Rr * 0.72)}" y="-0.04" width="${n3(Rr * 1.44)}" height="0.04" class="sp-lid"/>`);
    // the trench coming in through the side
    const ti = D - inlet;
    o.push(`<path d="M${n3(wx)} 0 V${n3(TRENCH_D0())} L${n3(-Rr)} ${n3(ti)} V0 Z" class="sp-tin${bad.trench ? ' bad' : ''}"/><line x1="${n3(wx)}" y1="0" x2="${n3(-Rr)}" y2="0" class="sp-grateline"/>`);
    o.push(`<text x="${n3(wx + 0.05)}" y="-0.12" class="sp-slbl">trench from the filler, in ${fcm(tr ? tr.invert : 0.1)} below the floor</text>`);
    o.push(`<line x1="${n3(-Rr)}" y1="${n3(ti)}" x2="${n3(Rr + 0.3)}" y2="${n3(ti)}" class="sp-inlet"/><text x="${n3(Rr + 0.35)}" y="${n3(ti + 0.04)}" class="sp-slbl">trench comes in ${fcm(inlet)}</text>`);
    // the motor-cover line
    o.push(`<line x1="${n3(-Rr)}" y1="${y(pu.cover)}" x2="${n3(Rr)}" y2="${y(pu.cover)}" class="sp-cover"/><text x="${n3(-Rr - 0.06)}" y="${n3(D - pu.cover + 0.04)}" class="sp-slbl" text-anchor="end">motor covered ${fcm(pu.cover)}</text>`);
    // the two pumps on their rails, the risers up through the hatch, the valves
    const xs = [-Rr * 0.42, Rr * 0.42], vy = S.valves === 'top' ? -SU.HATCH : 0.35;
    xs.forEach((x, i) => {
      if (S.rails) o.push(`<line x1="${n3(x - 0.09)}" y1="0" x2="${n3(x - 0.09)}" y2="${n3(D - 0.05)}" class="sp-rail"/>`);
      o.push(`<rect x="${n3(x - 0.1)}" y="${n3(D - 0.42)}" width="0.2" height="0.36" rx="0.04" class="sp-pump${bad.pump ? ' bad' : ''}"/><rect x="${n3(x - 0.13)}" y="${n3(D - 0.08)}" width="0.26" height="0.06" class="sp-pump"/>`);
      o.push(`<path d="M${n3(x + 0.05)} ${n3(D - 0.42)} V${n3(-0.75)}" class="sp-riser"/>`);
      o.push(`<circle cx="${n3(x + 0.05)}" cy="${n3(vy)}" r="0.055" class="sp-valve${bad.access ? ' bad' : ''}"/><rect x="${n3(x + 0.0)}" y="${n3(vy - 0.2)}" width="0.1" height="0.09" class="sp-valve${bad.access ? ' bad' : ''}"/>`);
      o.push(`<text x="${n3(x + 0.05)}" y="${n3(D - 0.2)}" class="sp-pumplbl" text-anchor="middle">${T.pumps[i].slice(2)}</text>`);
    });
    o.push(`<path d="M${n3(xs[0] + 0.05)} -0.75 H${n3(xs[1] + 0.05)} M${n3(xs[1] + 0.05)} -0.75 H${n3(Rr + 1.6)}" class="sp-riser"/><text x="${n3(Rr + 1.6)}" y="-0.82" class="sp-slbl" text-anchor="end">${T.line}: up to ${SU.Y} m, on to SC-1</text>`);
    // the floats on their cable: drag them
    const fx = Rr - 0.12;
    o.push(`<line x1="${n3(fx)}" y1="-0.05" x2="${n3(fx)}" y2="${n3(D - 0.1)}" class="sp-cable"/>`);
    for (const k of SU.FLOATS) {
      const fy = D - fl[k], on = fsel === k;
      o.push(`<g data-float="${k}" class="sp-float${on ? ' sel' : ''}${bad.floats ? ' bad' : ''}"><rect x="${n3(fx - 0.45)}" y="${n3(fy - 0.09)}" width="${n3(Rr + 2.2)}" height="0.18" class="sp-fhit"/><ellipse cx="${n3(fx + 0.07)}" cy="${n3(fy)}" rx="0.08" ry="0.045" class="sp-fball"/><line x1="${n3(fx + 0.15)}" y1="${n3(fy)}" x2="${n3(Rr + 0.3)}" y2="${n3(fy)}" class="sp-flead"/><text x="${n3(Rr + 0.35)}" y="${n3(fy + 0.04)}" class="sp-flbl">${k.toUpperCase()} ${fcm(fl[k])}</text></g>`);
    }
    o.push(`<text x="0" y="${n3(D + 0.2)}" class="sp-slbl" text-anchor="middle">${esc(SU.PITS[S.pit.model].name)}: ${pd.d} m across, ${pd.depth} m deep</text>`);
    return { svg: o.join(''), vb: [wx - 0.1, -1.05, -wx + Rr + 2.0, D + 1.35] };
  }
  const TRENCH_D0 = () => SU.TRENCH.d0;

  // ---------- Charts ----------
  function levelSVG(r) {
    const tr = r.trace; if (!tr || tr.length < 2) return '';
    const fl = r.floats, W = 360, Hh = 190, L = 36, Bt = 46, top = 14, T0 = SU.TEST.T;
    const hi = Math.ceil((Math.max(fl.alarm + 0.15, r.inlet + 0.05, r.maxD + 0.05)) * 5) / 5, X = t => L + t / T0 * (W - L - 44), Yh = h => top + (1 - Math.max(0, Math.min(hi, h)) / hi) * (Hh - top - Bt);
    const o = [];
    // the washdown and the dump, shaded
    for (const [a, b, t] of [[SU.TEST.wash[0], SU.TEST.wash[1], 'washdown'], [SU.TEST.dump[0], SU.TEST.dump[1], 'dump']]) o.push(`<rect x="${n3(X(a))}" y="${top}" width="${n3(X(b) - X(a))}" height="${Hh - top - Bt}" class="ch-stop"/><text x="${n3((X(a) + X(b)) / 2)}" y="${top - 3}" class="ch-lbl" text-anchor="middle">${t}</text>`);
    for (let v = 0; v <= hi + 1e-9; v += 0.4) o.push(`<line x1="${L}" y1="${n3(Yh(v))}" x2="${W - 44}" y2="${n3(Yh(v))}" class="ch-grid"/><text x="${L - 4}" y="${n3(Yh(v) + 4)}" class="ch-ax" text-anchor="end">${Math.round(v * 100)}</text>`);
    for (let m = 0; m <= 60; m += 10) o.push(`<text x="${n3(X(m * 60))}" y="${Hh - Bt + 13}" class="ch-ax" text-anchor="middle">${m}</text>`);
    // the floats and where the trench comes in: dashed, named at the right (kept apart)
    const refs = SU.FLOATS.map(k => [fl[k], k.toUpperCase(), 'ch-ref']).concat([[r.inlet, 'trench', 'ch-limit']]);
    let prev = Infinity;
    refs.sort((a, b) => a[0] - b[0]).forEach(([h, t, cls]) => {
      const yy = Yh(h); o.push(`<line x1="${L}" y1="${n3(yy)}" x2="${W - 44}" y2="${n3(yy)}" class="${cls}"/>`);
      const ly = Math.min(yy + 3.5, prev - 10); prev = ly; o.push(`<text x="${W - 41}" y="${n3(ly)}" class="ch-lbl">${t}</text>`);
    });
    o.push(`<polyline points="${tr.map(p => n3(X(p.t)) + ',' + n3(Yh(p.h))).join(' ')}" class="ch-line"/>`);
    // which pump ran: a strip for each under the chart
    T.pumps.forEach((id, i) => {
      const yy = Hh - Bt + 19 + i * 11, bit = 1 << i;
      o.push(`<text x="${L - 4}" y="${yy + 7}" class="ch-ax" text-anchor="end">${id.slice(2)}</text>`);
      let s0 = null; tr.forEach((p, j) => { const on = !!(p.r & bit); if (on && s0 === null) s0 = p.t; if ((!on || j === tr.length - 1) && s0 !== null) { o.push(`<rect x="${n3(X(s0))}" y="${yy}" width="${n3(Math.max(0.8, X(p.t) - X(s0)))}" height="8" rx="2" class="ch-run"/>`); s0 = null; } });
    });
    // hover: the level every minute
    for (let i = 0; i < tr.length; i += 6) { const p = tr[i], x0 = X(p.t), x1 = X(Math.min(T0, p.t + 60)); o.push(`<rect x="${n3(x0)}" y="${top}" width="${n3(Math.max(1, x1 - x0))}" height="${Hh - top - Bt}" class="ch-hov"><title>${Math.round(p.t / 60)} min: ${Math.round(p.h * 100)} cm in the pit, ${p.qin.toFixed(2)} L/s coming in, ${p.qd.toFixed(2)} L/s pumped out${p.r ? ' (' + T.pumps.filter((x, k) => p.r & (1 << k)).join(' and ') + ' running)' : ''}</title></rect>`); }
    return `<p class="mb-lab">Water in the pit over the hour (cm; the strips show when each pump ran)</p><svg class="pp-chart" viewBox="0 0 ${W} ${Hh}" role="img" aria-label="Water level in the sump pit over the one-hour test, with the float levels and when each pump ran">${o.join('')}</svg>`;
  }
  function startsSVG(r) {
    const pu = SU.PUMPS[S.pump] || SU.PUMPS.sd15, rows = [[T.pumps[0] + ' in the hour', r.starts[0]], [T.pumps[1] + ' in the hour', r.starts[1]], ['each, at worst', r.worst]];
    const W = 360, rowH = 22, L = 112, top = 6, Hh = top + rows.length * rowH + 26, mx = Math.max(pu.starts + 4, ...rows.map(x => x[1])), X = v => L + v / mx * (W - L - 52);
    const o = [];
    for (let v = 0; v <= mx; v += 5) o.push(`<line x1="${n3(X(v))}" y1="${top}" x2="${n3(X(v))}" y2="${top + rows.length * rowH}" class="ch-grid"/><text x="${n3(X(v))}" y="${Hh - 8}" class="ch-ax" text-anchor="middle">${v}</text>`);
    rows.forEach(([t, v], i) => {
      const yy = top + i * rowH + 4, h = rowH - 8, x1 = X(v), over = v > pu.starts, w = Math.max(0, x1 - L);
      const d = w > 4 ? `M${L} ${yy} H${n3(x1 - 4)} Q${n3(x1)} ${yy} ${n3(x1)} ${yy + 4} V${yy + h - 4} Q${n3(x1)} ${yy + h} ${n3(x1 - 4)} ${yy + h} H${L} Z` : `M${L} ${yy} H${n3(L + w)} V${yy + h} H${L} Z`;
      o.push(`<text x="${L - 6}" y="${yy + h - 3}" class="ch-lbl" text-anchor="end">${esc(t)}</text><path d="${d}" class="ch-bar${over ? ' low' : ''}"><title>${esc(t)}: ${v} starts</title></path><text x="${n3(x1 + 5)}" y="${yy + h - 3}" class="ch-lbl">${v}${over ? ' too many' : ''}</text>`);
    });
    o.push(`<line x1="${n3(X(pu.starts))}" y1="${top - 2}" x2="${n3(X(pu.starts))}" y2="${top + rows.length * rowH + 2}" class="ch-ref"/>`);
    return `<p class="mb-lab">Starts an hour (${esc(short(pu.name))} may start ${pu.starts}, the dashed line)</p><svg class="pp-chart" viewBox="0 0 ${W} ${Hh}" role="img" aria-label="Pump starts in the test hour and at worst, against the motor's limit">${o.join('')}</svg>`;
  }

  // ---------- The side panel ----------
  const chips = (key, obj, cur, sub) => `<div class="pp-pumps">${Object.keys(obj).map(k => `<button data-${key}="${k}" aria-pressed="${cur === k}"><b>${esc(sub ? sub(k) : short(obj[k].name))}</b><small>${esc(obj[k].spec || '')}${obj[k].price ? (obj[k].spec ? ' · ' : '') + money(obj[k].price) : ''}</small></button>`).join('')}</div>`;
  function sideHTML() {
    let s = '';
    if (!S.pit) {
      s += `<p class="help">Spilled drink, foam from the filler and washdown water run along the floor to a trench drain under the filler. The trench falls to a pit in the floor, and two drain pumps on floats lift the water up and overhead to the building drain (SC-1, in the back wall). Tap the floor near the filler where the pit goes, or start from a suggested sump.</p>
        <button class="fp-start" id="sp-start">Start from a suggested sump</button>`;
    } else {
      const pd = SU.PITS[S.pit.model], pu = SU.PUMPS[S.pump], tr = C.g.trench, ds = C.g.disch;
      s += `<div class="fp-sel"><p><b>${T.pit}: the pit</b></p>${chips('pit', SU.PITS, S.pit.model)}<p class="mb-small">${esc(pd.teaches)}</p>
        <p class="mb-small">At ${S.pit.x}, ${S.pit.z}. ${esc(SU.PIT_TEXT)} The trench runs ${tr.len.toFixed(1)} m from under the filler and comes in ${fcm(tr.invert)} below the floor (it falls 1%): the further the pit, the deeper it comes in.</p>
        <div class="fp-row"><button data-mv="-0.5,0" aria-label="Move the pit west half a metre">◀</button><button data-mv="0,-0.5" aria-label="Move the pit north half a metre">▲</button><button data-mv="0,0.5" aria-label="Move the pit south half a metre">▼</button><button data-mv="0.5,0" aria-label="Move the pit east half a metre">▶</button>${tr.of > 1 ? '<button id="sp-troute">Another trench route</button>' : ''}</div></div>`;
      s += `<div class="fp-sel"><p><b>${T.pumps.join(' and ')}: the pumps</b></p>${chips('pump', SU.PUMPS, S.pump)}<p class="mb-small">${esc(pu.teaches)} Lets ${pu.solids} mm through; its motor needs ${fcm(pu.cover)} of water over it; up to ${pu.starts} starts an hour.</p></div>`;
      s += `<div class="fp-sel"><p><b>On each riser</b></p><p class="mb-lab">Check valve</p><div class="fp-row mb-chips">${Object.keys(SU.CHECKS).map(k => `<button data-check="${k}" aria-pressed="${S.check === k}">${esc(SU.CHECKS[k].name.replace(/ check valve$/i, '').replace(/^No check valve$/, 'None'))}</button>`).join('')}</div><p class="mb-small">${esc(SU.CHECKS[S.check].teaches)}</p>
        <p class="mb-lab">Isolation valve</p><div class="fp-row mb-chips">${Object.keys(SU.ISOS).map(k => `<button data-iso="${k}" aria-pressed="${S.iso === k}">${esc(SU.ISOS[k].name.replace(/^No isolation valve$/, 'None').replace(/^Full-port ball valve$/, 'Ball valve'))}</button>`).join('')}</div><p class="mb-small">${esc(SU.ISOS[S.iso].teaches)}</p>
        <p class="mb-lab">Where the valves sit</p><div class="fp-row mb-chips"><button data-valves="top" aria-pressed="${S.valves === 'top'}">Above the hatch</button><button data-valves="pit" aria-pressed="${S.valves === 'pit'}">Down in the pit</button></div>
        <p class="mb-lab">Pulling a pump</p><div class="fp-row mb-chips"><button data-rails="1" aria-pressed="${!!S.rails}">Guide rails and a chain</button><button data-rails="0" aria-pressed="${!S.rails}">No rails</button></div></div>`;
      s += `<div class="fp-sel"><p><b>The floats</b> <small>(drag them in Section)</small></p>${SU.FLOATS.map(k => `<div class="sp-frow${fsel === k ? ' sel' : ''}"><span><b>${k.toUpperCase()}</b> ${fcm(S.floats[k])}<small>${esc(SU.FLOAT_TEXT[k].replace(/^[A-Z]+: /, ''))}</small></span><button data-fl="${k},-0.05" aria-label="${k} float down 5 cm">−</button><button data-fl="${k},0.05" aria-label="${k} float up 5 cm">+</button></div>`).join('')}
        <p class="mb-small">Between OFF and LEAD the pit holds ${Math.round(Math.PI * pd.d * pd.d / 4 * Math.max(0, S.floats.lead - S.floats.off) * 1000)} L: the more water each start pumps out, the fewer starts. The trench comes in at ${fcm(tr.inlet)}.</p></div>`;
      s += `<div class="fp-sel"><p><b>${T.line}: the discharge</b></p><div class="fp-row mb-chips">${SU.SIZE_IDS.map(k => `<button data-size="${k}" aria-pressed="${S.size === k}">${esc(SU.SIZES[k].name)}</button>`).join('')}</div>
        <p class="mb-small">PVC, up out of the hatch to ${SU.Y} m and along to SC-1: ${ds.len.toFixed(1)} m with ${ds.bends} bends. Drain water wants ${SU.VMIN} to ${SU.VMAX} m/s with one pump running: slower and grit settles, faster and the pipe wears and the check valves slam.</p>${ds.of > 1 ? '<div class="fp-row"><button id="sp-droute">Another route</button></div>' : ''}</div>`;
    }
    s += `<h3>Checks</h3><ul class="fp-checks">${C.checks.map(c => `<li class="${c.ok ? 'y' : 'n'}">${esc(c.text)}</li>`).join('')}</ul>`;
    s += testHTML();
    const b = SU.bom(S, C.g);
    if (b.rows.length) s += `<h3>Parts list</h3><table class="mb-price">${b.rows.map(r => `<tr><td>${esc((r.tag ? r.tag + ' ' : '') + r.name)}</td><td>${money(r.price)}</td></tr>`).join('')}<tr class="tot"><td>Total</td><td>${money(b.total)}</td></tr></table>`;
    const inst = SU.installed(job());
    s += `<div class="fp-acts"><button id="sp-suggest">${armed.suggest ? 'Tap again: this replaces your sump plan' : 'Start from a suggested sump'}</button>
      ${S.pit ? `<button id="sp-clear" class="danger">${armed.clear ? 'Tap again to take it all out' : 'Take it all out of the plan'}</button>` : ''}
      ${inst ? `<button id="sp-uninst" class="danger">${armed.uninst ? 'Tap again: a contractor\'s pump keeps the pit down again' : 'Take it out of service'}</button>` : ''}</div>
      <p class="help">The duplex panel CP-301 by the pit runs the pumps on its floats. Once UCP-1, the utilities panel by MSB-1, is wired and in service (Wire the machines), it reads CP-301's alarm and run contacts for its HMI. In the hall each pump has a Hand-Off-Auto switch on the panel, the alarm has a silence button, and the washdown hose by the filler turns on and off.</p>`;
    return s;
  }
  function testHTML() {
    const t = SU.testOf(job(), ctx);
    if (!last) return t ? `<h3>Sump test</h3><p class="mb-meas ${t.pass ? 'y' : 'n'}">${t.pass ? 'This sump passed its test.' : 'This sump failed its test.'} Test it again to see the charts.</p>` : '';
    let s = `<h3 id="sp-results">Sump test: ${last.pass ? 'passed' : 'failed'}</h3><ul class="fp-checks">${last.lines.map(l => `<li class="${l.pass ? 'y' : 'n'}">${esc(l.text)}</li>`).join('')}</ul>`;
    if (last.notes.length) s += `<p class="mb-lab">Notes</p><ul class="fp-notes">${last.notes.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
    if (last.trace) s += levelSVG(last) + startsSVG(last);
    return s;
  }

  // ---------- Changes ----------
  function soon() { if (queued) return; queued = requestAnimationFrame(() => { queued = 0; if (!el.hidden) update(true); }); }
  function update(light) {
    if (queued) { cancelAnimationFrame(queued); queued = 0; }
    C = SU.checks(S, ctx);
    if (view === 'plan') { const d = $('#sp-dyn'); if (d) d.innerHTML = dynSVG(); }
    else { const p = $('#sp-sec'); if (p) { const r = secSVG(); p.innerHTML = r.svg; p.setAttribute('viewBox', r.vb.map(n3).join(' ')); } }
    if (!light) { const sd = $('#sp-side'); if (sd) { const y = sd.scrollTop; sd.innerHTML = sideHTML(); sd.scrollTop = y; bindSide(); } }
    status();
  }
  function status() {
    const f = job(), t = SU.testOf(f, ctx), inst = SU.installed(f), same = !!(inst && C.ok && SU.keyOf(inst) === SU.keyOf(S) && SU.sameSpot(f, ctx));
    const bad = C.checks.filter(c => !c.ok).length, st = $('#sp-status');
    if (st) {
      const ok = same || (t && t.pass) || (!bad && !t);
      st.className = 'fp-status ' + (testing ? '' : ok ? 'y' : 'n');
      st.textContent = testing ? 'Testing…' : same ? '✓ In service' : t && t.pass ? '✓ Passed its test' : bad ? `✗ ${bad} check${bad > 1 ? 's' : ''} to fix` : t ? '✗ Failed its test' : '✓ Ready to test';
    }
    const tb = $('#sp-test'); if (tb) { tb.disabled = testing || !C.ready; tb.title = C.ready ? 'Run the sump test: an hour of drips, a washdown and a dumped batch' : 'Put the pit in the floor first'; }
    const ib = $('#sp-install'); if (ib) { ib.disabled = same || !(t && t.pass); ib.textContent = same ? 'In service' : 'Put it in service'; ib.title = same ? 'Your sump takes the water off the floor' : t && t.pass ? 'Take the water off the floor with this sump' : 'It has to pass its sump test first'; }
    el.querySelectorAll('[data-view]').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === view));
  }
  function save() { const g = G(), f = job(); SU.setDraft(f, S); S = clone(SU.draft(f)); f.changed = Date.now(); g.persist(); }
  function edit(fn) { fn(); last = null; save(); update(); }
  function arm(k) { armed[k] = true; update(); setTimeout(() => { if (armed[k]) { armed[k] = false; if (!el.hidden) update(); } }, 3000); }
  const snap = v => Math.round(v * 2) / 2;
  function placePit(x, z) { edit(() => { if (!S.pit) { const fresh = SU.normSys(Object.assign({}, SU.suggest(null), { pit: { model: 'sp12', x: snap(x), z: snap(z) } })); Object.assign(S, fresh); } else { S.pit.x = snap(x); S.pit.z = snap(z); } }); }
  function moveFloat(k, dh) {
    const v = Math.round(Math.max(0.05, Math.min((SU.PITS[S.pit.model] || SU.PITS.sp12).depth, S.floats[k] + dh)) * 20) / 20;
    if (Math.abs(v - S.floats[k]) < 1e-9) return false;
    S.floats[k] = v; return true;
  }

  // ---------- Test, put in service ----------
  function test() {
    if (testing || !C || !C.ready) return;
    testing = true; status();
    setTimeout(() => {
      const g = G(), f = job(); let r = null;
      try { r = SU.commission(S, ctx); } catch (e) { console.error(e); }
      testing = false;
      if (!r) { g.toast('The sump test could not run.', 'bad'); update(); return; }
      last = r; SU.saveTest(f, r); g.persist();
      g.toast(r.pass ? 'It passed its sump test. Put it in service to take the water off the floor with it.' : 'It failed its sump test. The results say what went wrong.', r.pass ? 'ok' : 'bad');
      update();
      const h = $('#sp-results'); if (h) h.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }, 30);
  }
  function install() {
    const g = G(), f = job();
    if (!SU.install(f, ctx)) { g.toast('Only a sump that passes its test goes in service. Test it first.', 'bad'); return; }
    f.changed = Date.now(); g.persist();
    try { sessionStorage.setItem('plcfactory.boot', 'play'); sessionStorage.setItem('plcfactory.facsump', '1'); } catch (e) { /* ignore */ }
    g.toast('Putting your floor sump in service…', 'ok'); setTimeout(() => location.reload(), 300);
  }
  function uninstall() {
    const g = G(), f = job(); SU.uninstall(f); f.changed = Date.now(); g.persist();
    try { sessionStorage.setItem('plcfactory.boot', 'play'); } catch (e) { /* ignore */ }
    g.toast('Taking your sump out of service: a contractor\'s pump keeps the pit down again…', 'ok'); setTimeout(() => location.reload(), 300);
  }

  // ---------- Input ----------
  function shell() {
    return `<div class="fp-bar"><b>SUMP</b><span class="fp-title">${esc(job().name)}: drain the floor</span><span class="pp-views"><button data-sys="product" aria-pressed="false">Product</button>${P.airPlan ? '<button data-sys="air" aria-pressed="false">Air</button>' : ''}<button data-sys="sump" aria-pressed="true">Sump</button></span><span class="pp-views"><button data-view="plan">Plan</button><button data-view="sec">Section</button></span><span class="sp"></span>
      <button id="sp-status" class="fp-status"></button><button id="sp-test" class="primary">Test it</button><button id="sp-install">Put it in service</button><button id="sp-3d">See it in 3D</button><button id="sp-close">Close</button></div>
      <div class="fp-main"><div class="fp-map pp-map">${view === 'plan' ? `<svg id="sp-svg" viewBox="${vb.map(n3).join(' ')}" preserveAspectRatio="xMidYMid meet" role="application" aria-label="Floor plan of the hall seen from above, with the door at the bottom. Tap the floor to put the pit there, drag the pit to move it; drag the floor to look round." tabindex="0">
        <g>${staticSVG()}</g><g id="sp-dyn"></g></svg>
        <div class="pp-zoom"><button data-zoom="0.8" aria-label="Zoom in">+</button><button data-zoom="1.25" aria-label="Zoom out">−</button><button data-zoom="fit">Fit</button><button data-zoom="hall">Hall</button></div>`
        : `<svg id="sp-sec" viewBox="-3 -1 6 3" preserveAspectRatio="xMidYMid meet" role="application" aria-label="A cut through the sump pit: the trench coming in, the two pumps on their rails, the risers and valves, and the four floats on their cable. Drag a float up or down."></svg>`}</div><div class="fp-side" id="sp-side"></div></div>`;
  }
  function toWorld(svg, e) { const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY; const r = pt.matrixTransform(svg.getScreenCTM().inverse()); return [r.x, r.y]; }
  function setView(v) { if (v === view) return; view = v; drag = null; el.innerHTML = shell(); bindShell(); update(); }
  function bindShell() {
    $('#sp-close').onclick = close; $('#sp-test').onclick = test; $('#sp-install').onclick = install; $('#sp-3d').onclick = look3D;
    $('#sp-status').onclick = () => { const c = $('#sp-results') || $('#sp-side .fp-checks'); if (c) c.scrollIntoView({ block: 'start', behavior: 'smooth' }); };
    el.querySelectorAll('[data-view]').forEach(b => b.onclick = () => setView(b.dataset.view));
    el.querySelectorAll('[data-sys]').forEach(b => b.onclick = () => { const k = b.dataset.sys; if (k === 'product' && P.pipePlan) { close(); P.pipePlan.open(); } else if (k === 'air' && P.airPlan) { close(); P.airPlan.open(); } });
    el.querySelectorAll('[data-zoom]').forEach(b => b.onclick = () => { const z = b.dataset.zoom; if (z === 'fit') { vb = fitBox(); setVB(); } else if (z === 'hall') { vb = FULL.slice(); setVB(); } else zoom(+z); });
    const sec = $('#sp-sec');
    if (sec) {
      sec.addEventListener('pointerdown', e => {
        const fg = e.target.closest('[data-float]'); if (!fg || !S.pit) return;
        fsel = fg.dataset.float; drag = { k: 'float', id: fsel, pid: e.pointerId, moved: false };
        try { sec.setPointerCapture(e.pointerId); } catch (err) { /* gone */ }
        e.preventDefault(); update();
      });
      sec.addEventListener('pointermove', e => {
        if (!drag || drag.k !== 'float' || e.pointerId !== drag.pid) return;
        const D = SU.PITS[S.pit.model].depth, w = toWorld(sec, e), h = D - w[1];
        if (moveFloat(drag.id, h - S.floats[drag.id])) { drag.moved = true; soon(); }
      });
      const endF = e => { if (!drag || e.pointerId !== drag.pid) return; const d = drag; drag = null; if (d.moved) { last = null; save(); update(); } };
      sec.addEventListener('pointerup', endF); sec.addEventListener('pointercancel', endF);
      return;
    }
    const svg = $('#sp-svg'); if (!svg) return;
    svg.addEventListener('wheel', e => { e.preventDefault(); zoom(e.deltaY > 0 ? 1.15 : 0.87, toWorld(svg, e)); }, { passive: false });
    const cap = id => { try { svg.setPointerCapture(id); } catch (err) { /* a pointer that is already gone */ } };
    const fingers = new Map();
    const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]) || 1; };
    svg.addEventListener('pointerdown', e => {
      if (e.pointerType === 'touch') fingers.set(e.pointerId, [e.clientX, e.clientY]);
      if (fingers.size === 2) {
        if (drag && drag.k === 'pit' && drag.moved) { last = null; save(); update(); }
        const [a, b] = [...fingers.values()];
        drag = { k: 'pinch', d0: spread(), vb0: vb.slice(), c: toWorld(svg, { clientX: (a[0] + b[0]) / 2, clientY: (a[1] + b[1]) / 2 }) };
        e.preventDefault(); return;
      }
      if (drag && drag.k === 'pinch') return;
      const w = toWorld(svg, e), pit = e.target.closest('[data-drag="pit"]');
      if (pit && S.pit) { drag = { k: 'pit', dx: S.pit.x - w[0], dz: S.pit.z - w[1], moved: false, pid: e.pointerId }; cap(e.pointerId); e.preventDefault(); return; }
      const m = svg.getScreenCTM();
      drag = { k: 'pan', sx: e.clientX, sy: e.clientY, vb0: vb.slice(), scale: m ? m.a : 1, moved: false, pid: e.pointerId, at: w };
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
      if (drag.k === 'pit') {
        const w = toWorld(svg, e), x = snap(w[0] + drag.dx), z = snap(w[1] + drag.dz);
        if (x === S.pit.x && z === S.pit.z) return;
        S.pit.x = x; S.pit.z = z; drag.moved = true; soon();
      }
    });
    const end = e => {
      fingers.delete(e.pointerId);
      if (drag && drag.k === 'pinch') { if (!fingers.size) drag = null; return; }
      if (!drag || e.pointerId !== drag.pid) return;
      const d = drag; drag = null;
      if (d.k === 'pan') { if (!d.moved && !S.pit) placePit(d.at[0], d.at[1]); return; }
      if (d.moved) { last = null; save(); update(); }
    };
    svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
  }
  function bindSide() {
    const s = $('#sp-side'), on = (id, fn) => { const b = s.querySelector('#' + id); if (b) b.onclick = fn; };
    s.querySelectorAll('[data-pit]').forEach(b => b.onclick = () => edit(() => { S.pit.model = b.dataset.pit; }));
    s.querySelectorAll('[data-pump]').forEach(b => b.onclick = () => edit(() => { S.pump = b.dataset.pump; }));
    s.querySelectorAll('[data-check]').forEach(b => b.onclick = () => edit(() => { S.check = b.dataset.check; }));
    s.querySelectorAll('[data-iso]').forEach(b => b.onclick = () => edit(() => { S.iso = b.dataset.iso; }));
    s.querySelectorAll('[data-valves]').forEach(b => b.onclick = () => edit(() => { S.valves = b.dataset.valves; }));
    s.querySelectorAll('[data-rails]').forEach(b => b.onclick = () => edit(() => { S.rails = +b.dataset.rails; }));
    s.querySelectorAll('[data-size]').forEach(b => b.onclick = () => edit(() => { S.size = b.dataset.size; }));
    s.querySelectorAll('[data-fl]').forEach(b => b.onclick = () => { const [k, d] = b.dataset.fl.split(','); fsel = k; edit(() => { moveFloat(k, +d); }); });
    s.querySelectorAll('[data-mv]').forEach(b => b.onclick = () => { const [dx, dz] = b.dataset.mv.split(',').map(Number); edit(() => { S.pit.x = snap(S.pit.x + dx); S.pit.z = snap(S.pit.z + dz); }); });
    on('sp-troute', () => { const t = C.g.trench; edit(() => { S.tpick = (t.pick + 1) % t.of; }); });
    on('sp-droute', () => { const d = C.g.disch; edit(() => { S.pick = (d.pick + 1) % d.of; }); });
    on('sp-start', () => { edit(() => { S = SU.suggest(ctx); }); vb = fitBox(); setVB(); });
    on('sp-suggest', () => { if (S.pit && !armed.suggest) return arm('suggest'); armed.suggest = false; edit(() => { S = SU.suggest(ctx); }); vb = fitBox(); setVB(); });
    on('sp-clear', () => { if (!armed.clear) return arm('clear'); armed.clear = false; edit(() => { S = SU.empty(); }); });
    on('sp-uninst', () => { if (!armed.uninst) return arm('uninst'); armed.uninst = false; uninstall(); });
  }
  // Keys: arrows move the pit half a metre (Shift: 2 m); in Section, up and down move the picked float 5 cm. T tests,
  // P switches Plan and Section, Escape closes
  function key(e) {
    if (peek) { if (e.key === 'Escape') back(); return; }
    if (/INPUT|SELECT|TEXTAREA/.test((document.activeElement || {}).tagName || '')) return;
    if (e.key === 'Escape') { if (fsel) { fsel = null; update(); } else close(); return; }
    const mv = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (mv && S.pit) {
      e.preventDefault();
      if (view === 'sec') { const k = fsel || 'lead'; fsel = k; if (mv[1]) edit(() => { moveFloat(k, -mv[1] * 0.05); }); else { const i = SU.FLOATS.indexOf(k); fsel = SU.FLOATS[(i + (mv[0] > 0 ? 1 : 3)) % 4]; update(); } return; }
      const st = e.shiftKey ? 2 : 0.5; edit(() => { S.pit.x = snap(S.pit.x + mv[0] * st); S.pit.z = snap(S.pit.z + mv[1] * st); });
      return;
    }
    if ((e.key === 't' || e.key === 'T') && !e.ctrlKey && !e.metaKey) { test(); return; }
    if ((e.key === 'p' || e.key === 'P') && !e.ctrlKey && !e.metaKey) setView(view === 'plan' ? 'sec' : 'plan');
  }

  P.sumpPlan = { open, close, isOpen, covers, key, peeking: () => peek, state: () => ({ sys: S, ctx, C, last, view, testing, vb, fsel }) };
})(window);
