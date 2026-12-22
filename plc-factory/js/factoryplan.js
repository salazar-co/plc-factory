/* PLC Factory - step 6, Part 1: the layout planner. A top-down plan of your factory hall: put the machines of your line
 * on the floor grid, move them (drag them, or the arrow keys and buttons), turn them round, and pick how each link
 * conveyor runs. The checks say what is in the way; "Build it" puts the line in the hall. The 3D hall shows the plan as
 * see-through ghosts. The plan is saved in save.factory.plan as you work, and in save.factory.layout once it is built
 * (see FORMAT.md, "Your factory").
 */
(function (root) {
  'use strict';
  const P = root.PLCF, F = P.FACTORY, G = () => P.game;
  if (!F) return;
  const H = F.HALL, B = H.build;
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const el = document.createElement('div'); el.id = 'fplan'; el.hidden = true;
  el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Plan the line');
  document.body.appendChild(el);
  const bar = document.createElement('div'); bar.id = 'fp-peek'; bar.hidden = true; document.body.appendChild(bar); // shown while you look at the plan in 3D
  let L = null, v = null, sel = -1, drag = null, peek = false, armed = {}, walkBack = false, docked = false, queued = 0;
  const job = () => G().save.factory;
  const wide = () => innerWidth >= 1600; // room for the plan and the 3D hall side by side
  const clone = o => JSON.parse(JSON.stringify(o));
  const short = c => c.name.replace(/^Bottle /, '').replace(/^./, ch => ch.toUpperCase());
  const KIND = { straight: 'straight', jog: 'with a jog', uturn: 'a U-turn', loop: 'a loop round' };

  // ---------- Open, close, look in 3D ----------
  function open() {
    const g = G(), f = job();
    if (!f) { if (P.factoryUI) P.factoryUI.open('job'); g.toast('First pick what your factory makes, on the job board.'); return; }
    const L0 = f.plan || f.layout || null, n = F.catalog(f, L0).length;
    if (!n) { g.toast('The planner has no machines for this product yet.'); return; }
    L = F.normLayout(L0, n) || F.emptyLayout(n, L0);
    sel = -1; drag = null; peek = false; armed = {};
    if (document.pointerLockElement) document.exitPointerLock();
    if (g.clearKeys) g.clearKeys();
    if (P.factoryUI && P.factoryUI.isOpen()) P.factoryUI.close();
    if (document.body.classList.contains('term') && g.closeTerm) g.closeTerm();
    walkBack = !!(g.scene && g.scene.mode === 'walk');
    el.hidden = false; document.body.classList.add('fpopen');
    layout();
    const c = $('#fp-close'); if (c) c.focus();
  }
  // the planner alone, or (on a wide screen) the planner with the 3D hall beside it
  function layout() {
    docked = wide(); document.body.classList.toggle('fpdock', docked);
    el.innerHTML = shell(); bindShell(); update();
    if (docked) overview();
  }
  function close() {
    if (el.hidden && bar.hidden) return;
    el.hidden = true; bar.hidden = true; peek = false; drag = null; docked = false;
    document.body.classList.remove('fpopen', 'fpdock', 'fppeek');
    ghosts();
    const g = G(); if (walkBack && g.scene && g.scene.mode === 'orbit') g.setMode('walk');
  }
  const isOpen = () => !el.hidden || !bar.hidden;
  const covers = () => !el.hidden && !docked; // the plan covers the whole screen, so the 3D view needs no drawing
  // the overview of the whole hall (not one machine), so the plan shows at once
  function overview() { const g = G(), S = g.scene; if (!S) return; if (S.mode !== 'orbit') g.setMode('orbit'); if (S.hallGoal) S.goal = S.hallGoal(); }
  function look3D() {
    peek = true; el.hidden = true; bar.hidden = false; document.body.classList.add('fppeek');
    const bad = v.checks.filter(c => !c.ok).length;
    bar.innerHTML = `<span>${v.ok ? 'Your plan passes every check.' : bad + ' check' + (bad > 1 ? 's' : '') + ' to fix. Red is in the way; a red post is something you can\'t walk up to.'}</span><button id="fp-back" class="primary">Back to the plan</button>`;
    $('#fp-back').onclick = back;
    overview(); ghosts(true);
  }
  function back() { peek = false; bar.hidden = true; el.hidden = false; document.body.classList.remove('fppeek'); update(); }
  // the plan as see-through ghosts in the 3D hall: while planning on a wide screen or looking in 3D, and whenever the plan
  // is not the line that is built (so you can walk round it)
  function ghosts(force) {
    const g = G(), S = g.scene, f = job(); if (!S || !S.showPlan) return;
    const planning = !el.hidden || !bar.hidden;
    const differs = f && f.plan && (!f.layout || JSON.stringify(f.plan) !== JSON.stringify(f.layout)) && f.plan.m.some(Boolean);
    if (force || (planning && docked) || (!planning && differs)) S.showPlan(planning ? v : F.validate(f, f.plan)); else S.clearPlan();
  }

  // ---------- The plan (an SVG in world metres: x to the right, z down, so the door is at the bottom) ----------
  const VB = [H.x0 - 0.8, H.z0 - 0.8, H.x1 - H.x0 + 1.6, H.z1 - H.z0 + 1.6];
  const R = (r, cls, extra) => `<rect x="${r[0]}" y="${r[2]}" width="${(r[1] - r[0]).toFixed(3)}" height="${(r[3] - r[2]).toFixed(3)}" class="${cls}"${extra || ''}/>`;
  const T = (x, z, t, cls, extra) => `<text x="${x}" y="${z}" class="${cls}"${extra || ''}>${esc(t)}</text>`;
  function staticSVG() {
    const o = [], c = H.comp, m = H.msb;
    o.push(R([H.x0, H.x1, H.z0, H.z1], 'fp-floor'));
    o.push(R([B.x0, B.x1, B.z0, B.z1], 'fp-area'));
    for (let x = B.x0; x <= B.x1; x++) o.push(`<line x1="${x}" y1="${B.z0}" x2="${x}" y2="${B.z1}" class="${x % 5 ? 'fp-g1' : 'fp-g5'}"/>`);
    for (let z = B.z0; z <= B.z1; z++) o.push(`<line x1="${B.x0}" y1="${z}" x2="${B.x1}" y2="${z}" class="${z % 5 ? 'fp-g1' : 'fp-g5'}"/>`);
    o.push(T(B.x0 + 0.3, B.z0 - 0.35, 'LINE AREA (1 m grid)', 'fp-lbl'));
    // walls with the door and the dock doors
    const d = H.door, rv = H.recv, sp = H.ship;
    o.push(`<path d="M${H.x0} ${H.z1} V${rv.z + rv.w / 2} M${H.x0} ${rv.z - rv.w / 2} V${H.z0} H${H.x1} V${sp.z - sp.w / 2} M${H.x1} ${sp.z + sp.w / 2} V${H.z1} H${d.x + d.w / 2} M${d.x - d.w / 2} ${H.z1} H${H.x0}" class="fp-wall"/>`);
    o.push(T(d.x, H.z1 + 0.65, 'Door (you come in here)', 'fp-lbl', ' text-anchor="middle"'));
    const up = (x, z, t, a) => `<text transform="translate(${x} ${z}) rotate(${a || -90})" class="fp-lbl" text-anchor="middle">${esc(t)}</text>`; // along a wall
    o.push(up(H.x0 + 0.75, rv.z, 'Receiving dock'), up(H.x1 - 0.75, sp.z, 'Shipping dock', 90));
    for (const ob of F.obstacles()) o.push(R(ob, 'fp-thing'));
    o.push(R([m.x0, m.x1, H.z0 + m.d, H.z0 + m.d + F.MSB.space], 'fp-keep'), T((m.x0 + m.x1) / 2, H.z0 + m.d + F.MSB.space + 0.9, 'MSB-1 (keep clear)', 'fp-lbl', ' text-anchor="middle"'));
    o.push(R([c.x0, c.x1, c.z0, c.z1], 'fp-room'), T((c.x0 + c.x1) / 2, (c.z0 + c.z1) / 2, 'Compressor room', 'fp-lbl', ' text-anchor="middle"'));
    o.push(T(H.board.x, H.board.z + 1.1, 'Job board', 'fp-lbl', ' text-anchor="middle"'));
    o.push(R(F.DESK_BLOCK, 'fp-thing fp-desk'), up(F.DESK_BLOCK[1] + 0.75, H.desk.z, 'Control desk'));
    o.push(T((H.x0 + H.x1) / 2, H.z0 + 1.1, 'North ↑', 'fp-lbl', ' text-anchor="middle"'));
    return o.join('');
  }
  function machSVG(i) {
    const q = L.m[i]; if (!q) return '';
    const c = v.cat[i], bad = v.bad.m[i], z = F.zoneW(q);
    const [x1, z1] = F.toW(q, 3.5, 0), [x2, z2] = F.toW(q, 2.4, -0.42), [x3, z3] = F.toW(q, 2.4, 0.42);
    // the number and name on the back of the machine (away from its panel), read left to right whichever way it faces
    const nz = q.z - 1.45 * q.dir, nx = z[0] + 0.8, name = short(c), w = name.length * 0.33;
    return `<g class="fp-m${sel === i ? ' sel' : ''}${bad ? ' bad' : ''}" data-i="${i}">${R(z, 'fp-zone')}${R(F.rectW(q, [0, 5, -0.62, 0.62]), 'fp-body')}
      ${R(F.rectW(q, [3.8, 5, 0.9, 2.15]), 'fp-panel')}${R(F.rectW(q, [2.13, 2.67, 2.15, 2.55]), 'fp-lap')}${R(F.rectW(q, [0.35, 0.85, 1.15, 1.45]), 'fp-btn')}
      <path d="M${x1} ${z1} L${x2} ${z2} L${x3} ${z3} Z" class="fp-arrow"/>
      <circle cx="${nx}" cy="${nz}" r="0.62" class="fp-num"/>${T(nx, nz + 0.3, String(i + 1), 'fp-numt', ' text-anchor="middle"')}
      ${T(nx + 0.85, nz + 0.24, name, 'fp-name', w > 3.4 ? ' textLength="3.4" lengthAdjust="spacingAndGlyphs"' : '')}</g>`;
  }
  function linkSVG(k, i) {
    if (!k) return '';
    const d = 'M' + k.pts.map(p => p.join(' ')).join(' L');
    const S = F.segs(k.pts); let best = 0; S.forEach(([a, b], s) => { if (Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]) > Math.abs(S[best][1][0] - S[best][0][0]) + Math.abs(S[best][1][1] - S[best][0][1])) best = s; });
    // its length beside its longest run, on the side away from the machine names
    const [a, b] = S[best], mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, vert = a[0] === b[0], dir = L.m[i].dir, right = vert ? mx >= F.outfeed(L.m[i])[0] : true;
    const lx = vert ? mx + (right ? 0.7 : -0.7) : mx, lz = vert ? mz + 0.25 : mz + (dir > 0 ? 1.15 : -0.75);
    return `<g class="fp-k${v.bad.link[i] ? ' bad' : ''}"><path d="${d}" class="fp-belt"/><path d="${d}" class="fp-beltc" marker-end="url(#fp-ar)"/>${T(lx, lz, F.fmtM(k.len), 'fp-len', ` text-anchor="${vert ? (right ? 'start' : 'end') : 'middle'}"`)}</g>`;
  }
  function dynSVG() {
    const o = [];
    v.links.forEach((k, i) => o.push(linkSVG(k, i)));
    L.m.forEach((q, i) => o.push(machSVG(i)));
    Object.values(v.bad.use).forEach(list => list.forEach(([, x, z]) => o.push(`<circle cx="${x}" cy="${z}" r="0.3" class="fp-far"/>`)));
    return o.join('');
  }

  // ---------- The side panel ----------
  function sideHTML() {
    const f = job();
    const items = v.cat.map((c, i) => {
      const q = L.m[i];
      return `<li class="${sel === i ? 'sel' : ''}${q ? '' : ' off'}${v.bad.m[i] ? ' bad' : ''}"><button data-pick="${i}"><b>${i + 1}</b><span>${esc(c.name)}<small>${esc(c.step.name)}${q ? ` · faces ${q.dir > 0 ? 'east' : 'west'}` : ' · not on the floor yet: tap to place it'}</small></span></button></li>`;
    }).join('');
    const checks = v.checks.map(c => `<li class="${c.ok ? 'y' : 'n'}">${esc(c.text)}</li>`).join('');
    // (Part 6d) fill and cap on two machines, or on one filler-capper monoblock
    const T = F.TOPS.mono, mono = `<h3>Fill and cap</h3><div class="chips fp-mono">${[[0, 'On two machines', 'a filler and a capper'], [1, 'On one monoblock', 'a filler-capper']].map(([k, b, sm]) =>
      `<button class="chip${!!L.mono === !!k ? ' on' : ''}" data-mono="${k}" aria-pressed="${!!L.mono === !!k}"><b>${b}</b><small>${sm}</small></button>`).join('')}</div>
      <p class="help">${L.mono ? `A monoblock fills and caps on one frame and one belt: one machine less to place, wire, network and program, and no conveyor between filling and capping. One valve and one chuck share the belt, so every stop stops both: it makes about ${T[1]} a shift on 500 mL and ${T[0]} on 1 L.`
        : 'A filler and a capper, each on its own frame, with a conveyor between them as a buffer. Both can get faster heads in the machine builder. Or fill and cap on one monoblock: one machine less.'}</p>`;
    // (Part 6e) a machine between two of the line's machines: the accumulation table, after the machine you pick
    const BT = P.BOTTLE, base = F.typesOf(Object.assign({}, L, { extra: null })), x = F.extraOf(L) || {};
    const afters = BT && BT.AFTER ? BT.AFTER.accum.filter(t => base.includes(t)) : [];
    const nmT = t => esc(short({ name: BT.NAMES[t] }).toLowerCase());
    // (Part 6f) and the checkweigher, after the capper (or the monoblock) or the labeler
    const aftersC = BT && BT.AFTER && BT.AFTER.checkw ? BT.AFTER.checkw.filter(t => base.includes(t)) : [];
    const extraC = aftersC.length ? `<label class="fp-extra">Checkweigher <select id="fp-checkw"><option value="">None</option>${aftersC.map(t =>
      `<option value="${t}"${x.checkw === t ? ' selected' : ''}>After the ${nmT(t)}</option>`).join('')}</select></label>
      <p class="help">${x.checkw ? `The checkweigher weighs every bottle after the ${nmT(x.checkw)} and pushes the ones filled outside the limits into a locked bin.${x.accum === x.checkw ? ' It comes before the accumulation table.' : ''} Its program must track each bad bottle to the pusher and prove every push.`
        : 'A checkweigher weighs every bottle and takes out the ones filled outside the limits before they reach a case. Most lines put it after the capper or the labeler.'}</p>` : '';
    const extra = (afters.length ? `<h3>Between machines</h3><label class="fp-extra">Accumulation table <select id="fp-accum"><option value="">None</option>${afters.map(t =>
      `<option value="${t}"${x.accum === t ? ' selected' : ''}>After the ${esc(short({ name: BT.NAMES[t] }).toLowerCase())}</option>`).join('')}</select></label>
      <p class="help">${x.accum ? `The table takes bottles while the ${esc(short({ name: BT.NAMES[base[base.indexOf(x.accum) + 1]] }).toLowerCase())} is stopped, so the machines before it keep running, and gives them back once it runs again. Its program must tell the ${esc(short({ name: BT.NAMES[x.accum] }).toLowerCase())} to stop only once the table is full.`
        : 'An accumulation table keeps the machines before it running while the one after it is stopped for a short while. Put it in front of the machine that stops most: on most lines that is the labeler.'}</p>` : (extraC ? '<h3>Between machines</h3>' : '')) + extraC;
    return `${sel >= 0 && L.m[sel] ? selHTML(sel) : `<p class="help">${v.placed ? 'Tap a machine to pick it: drag it on the plan (or use the arrows), turn it round, or take it off the floor.' : 'Tap a machine in the list to put it on the floor, then drag it where you want it. Or start from a suggested layout and change it.'}</p>${v.placed ? '' : '<button class="fp-start" data-start="1">Start from a suggested layout</button>'}`}
      ${mono}${extra}<h3>Your line, in order</h3><ol class="fp-list">${items}</ol>
      <h3>Checks</h3><ul class="fp-checks">${checks}</ul>
      <h3>Notes</h3><ul class="fp-notes">${v.notes.map(t => `<li>${esc(t)}</li>`).join('')}</ul>
      <div class="fp-acts"><button id="fp-suggest">${armed.suggest ? 'Tap again: this replaces your plan' : 'Start from a suggested layout'}</button>
        <button id="fp-clear" class="danger">${armed.clear ? 'Tap again to clear the floor' : 'Clear the floor'}</button></div>
      <p class="help">The product goes through the machines in this order. Each machine's conveyor runs to the next one; its length is a buffer that keeps the line running through short stops. The operator side, with the buttons, laptop and panel, needs an aisle you can walk to.</p>`;
  }
  function selHTML(i) {
    const q = L.m[i], c = v.cat[i];
    const row = (k, j, label) => !k ? '' : `<p class="fp-link"><b>${label}</b> ${KIND[k.kind]}, ${esc(F.fmtM(k.len))}, holds about ${k.holds} bottles${k.of > 1 ? ` <button data-route="${j}">Other route (${k.pick + 1} of ${k.of})</button>` : ''}</p>`;
    return `<div class="fp-sel"><p><b>${i + 1}: ${esc(c.name)}</b>, faces ${q.dir > 0 ? 'east' : 'west'}. Product comes in at ${q.x}, ${q.z}.</p>
      <div class="fp-row"><button data-mv="-1,0" aria-label="Move west 1 m">◀</button><button data-mv="0,-1" aria-label="Move north 1 m">▲</button><button data-mv="0,1" aria-label="Move south 1 m">▼</button><button data-mv="1,0" aria-label="Move east 1 m">▶</button>
        <button id="fp-turn">Turn it round</button><button id="fp-del">Take it off</button></div>
      ${row(i > 0 ? v.links[i - 1] : null, i - 1, 'Conveyor in:')}${row(v.links[i] || null, i, 'Conveyor out:')}</div>`;
  }

  // ---------- Changes ----------
  // drags ask for at most one check a frame (the walk check floods the whole hall)
  function soon() { if (queued) return; queued = requestAnimationFrame(() => { queued = 0; if (!el.hidden) update(); }); }
  function update() {
    if (queued) { cancelAnimationFrame(queued); queued = 0; }
    v = F.validate(job(), L);
    const d = $('#fp-dyn'); if (d) d.innerHTML = dynSVG();
    const s = $('#fp-side'); if (s) { const y = s.scrollTop; s.innerHTML = sideHTML(); s.scrollTop = y; bindSide(); }
    const f = job(), built = !!(f.layout && JSON.stringify(f.layout) === JSON.stringify(L)), bad = v.checks.filter(c => !c.ok).length;
    const b = $('#fp-build'); if (b) { b.disabled = !v.ok || built; b.textContent = built ? 'Built' : 'Build it'; b.title = built ? 'This is the line standing in the hall' : v.ok ? 'Put this line in the hall' : 'Fix the checks first'; }
    const st = $('#fp-status'); if (st) { st.className = 'fp-status ' + (v.ok ? 'y' : 'n'); st.textContent = v.ok ? (built ? '✓ In the hall' : '✓ Ready to build') : `✗ ${bad} check${bad > 1 ? 's' : ''} to fix`; }
    ghosts();
  }
  function save() { const g = G(), f = job(); f.plan = clone(L); f.changed = Date.now(); g.persist(); }
  function relink(i) { if (i > 0) L.r[i - 1] = -1; if (i < L.r.length) L.r[i] = -1; }
  const ov = (a, b) => a[0] < b[1] && b[0] < a[1] && a[2] < b[3] && b[2] < a[3];
  // where a machine goes when you put it on the floor: after the one before it (3 m on, or turned round in the next row)
  function spotFor(i) {
    const S = F.suggest(job(), L).m[i], prev = i > 0 ? L.m[i - 1] : null, c = [];
    const free = q => { const z = F.zoneW(q); return z[0] >= B.x0 && z[1] <= B.x1 && z[2] >= B.z0 && z[3] <= B.z1 && L.m.every((o, j) => !o || j === i || !ov(F.zoneW(o), z)); };
    if (prev) { const [ox, oz] = F.outfeed(prev); c.push({ x: ox + 3 * prev.dir, z: oz, dir: prev.dir }); for (const dz of [7, -7, 6, -6]) c.push({ x: ox, z: oz + dz, dir: -prev.dir }); }
    if (S) c.push(Object.assign({}, S));
    for (let z = B.z0 + 3; z <= B.z1 - 3; z++) for (let x = B.x0; x <= B.x1 - 5; x++) c.push({ x, z, dir: 1 });
    return c.find(free) || Object.assign({}, S || { x: B.x0, z: B.z0 + 3, dir: 1 });
  }
  const clampQ = q => { q.x = Math.max(H.x0, Math.min(H.x1, q.x)); q.z = Math.max(H.z0 + 1, Math.min(H.z1 - 1, q.z)); return q; };
  function pick(i) {
    if (!L.m[i]) { L.m[i] = spotFor(i); relink(i); save(); }
    sel = i; update();
  }
  function move(dx, dz) { if (sel < 0 || !L.m[sel]) return; const q = L.m[sel]; q.x += dx; q.z += dz; clampQ(q); relink(sel); save(); update(); }
  function turn() { if (sel < 0 || !L.m[sel]) return; const q = L.m[sel]; L.m[sel] = clampQ({ x: q.x + 5 * q.dir, z: q.z, dir: -q.dir }); relink(sel); save(); update(); }
  function remove() { if (sel < 0) return; L.m[sel] = null; relink(sel); sel = -1; save(); update(); }
  function arm(k) { armed[k] = true; update(); setTimeout(() => { if (armed[k]) { armed[k] = false; if (!el.hidden) update(); } }, 3000); }
  function build() {
    if (!v || !v.ok) return;
    const g = G(), f = job();
    f.layout = clone(L); f.plan = clone(L); f.changed = Date.now(); f.builtAt = Date.now();
    g.persist();
    try { sessionStorage.setItem('plcfactory.boot', 'play'); sessionStorage.setItem('plcfactory.facbuilt', '1'); } catch (e) { /* ignore */ }
    g.toast('Building your line…', 'ok');
    setTimeout(() => location.reload(), 300);
  }

  // ---------- Input ----------
  function shell() {
    return `<div class="fp-bar"><b>PLAN</b><span class="fp-title">${esc(job().name)}: lay out the line</span><span class="sp"></span><button id="fp-status" class="fp-status"></button><button id="fp-build" class="primary" disabled>Build it</button>${docked ? '' : '<button id="fp-3d">See it in 3D</button>'}<button id="fp-close">Close</button></div>
      <div class="fp-main"><div class="fp-map"><svg id="fp-svg" viewBox="${VB.join(' ')}" preserveAspectRatio="xMidYMid meet" role="application" aria-label="Floor plan of the hall seen from above, with the door at the bottom. Drag a machine to move it." tabindex="0">
        <defs><marker id="fp-ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="#56626c"/></marker></defs>
        <g>${staticSVG()}</g><g id="fp-dyn"></g></svg></div><div class="fp-side" id="fp-side"></div></div>`;
  }
  function toWorld(e) {
    const svg = $('#fp-svg'), pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
    const r = pt.matrixTransform(svg.getScreenCTM().inverse()); return [r.x, r.y];
  }
  function bindShell() {
    $('#fp-close').onclick = close;
    $('#fp-build').onclick = build;
    $('#fp-status').onclick = () => { const c = $('#fp-side .fp-checks'); if (c) c.scrollIntoView({ block: 'start', behavior: 'smooth' }); };
    const b3 = $('#fp-3d'); if (b3) b3.onclick = look3D;
    const svg = $('#fp-svg');
    svg.addEventListener('pointerdown', e => {
      const g = e.target.closest('[data-i]');
      if (!g) { if (sel >= 0) { sel = -1; update(); } return; }
      const i = +g.dataset.i, q = L.m[i], w = toWorld(e);
      sel = i; drag = { i, dx: w[0] - q.x, dz: w[1] - q.z, moved: false, id: e.pointerId };
      svg.setPointerCapture(e.pointerId); e.preventDefault(); update();
    });
    svg.addEventListener('pointermove', e => {
      if (!drag || e.pointerId !== drag.id) return;
      const w = toWorld(e), q = L.m[drag.i], nx = Math.round(w[0] - drag.dx), nz = Math.round(w[1] - drag.dz);
      if (nx === q.x && nz === q.z) return;
      q.x = nx; q.z = nz; clampQ(q); drag.moved = true; relink(drag.i); soon();
    });
    const end = e => { if (!drag || e.pointerId !== drag.id) return; const moved = drag.moved; drag = null; if (moved) { save(); update(); } };
    svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
  }
  function bindSide() {
    const s = $('#fp-side');
    s.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => pick(+b.dataset.pick));
    s.querySelectorAll('[data-mv]').forEach(b => b.onclick = () => { const [dx, dz] = b.dataset.mv.split(',').map(Number); move(dx, dz); });
    s.querySelectorAll('[data-route]').forEach(b => b.onclick = () => { const j = +b.dataset.route, k = v.links[j]; if (!k) return; L.r[j] = (k.pick + 1) % k.of; save(); update(); });
    const on = (id, fn) => { const b = s.querySelector('#' + id); if (b) b.onclick = fn; };
    on('fp-turn', turn); on('fp-del', remove);
    s.querySelectorAll('[data-start]').forEach(b => b.onclick = () => { L = F.suggest(job(), L); sel = -1; save(); update(); });
    on('fp-suggest', () => { if (L.m.some(Boolean) && !armed.suggest) return arm('suggest'); armed.suggest = false; L = F.suggest(job(), L); sel = -1; save(); update(); });
    on('fp-clear', () => { if (!armed.clear) return arm('clear'); armed.clear = false; L = F.emptyLayout(v.n, L); sel = -1; save(); update(); });
    // (Part 6d) the monoblock on or off: it takes the filler's spot; off, the capper needs placing again
    s.querySelectorAll('[data-mono]').forEach(b => b.onclick = () => {
      const on = b.dataset.mono === '1'; if (!!L.mono === on) return;
      L = F.setMono(L, on); sel = -1; save(); update();
      G().toast(on ? 'The filler-capper monoblock takes the filler\'s spot, and the capper is off your line. Build it to put it in the hall.' : 'Fill and cap on two machines: place the capper (it is in the list, not on the floor yet).', 'ok');
    });
    // (Part 6e) the accumulation table in or out: in, it waits to be placed; out, the machines either side are joined again
    const ac = s.querySelector('#fp-accum');
    if (ac) ac.onchange = () => {
      const t = ac.value || null, was = (F.extraOf(L) || {}).accum || null; if (t === was) return;
      L = F.setExtra(L, 'accum', t); sel = -1; save(); update();
      const nm = k => P.BOTTLE.NAMES[k].replace(/^Bottle /, '').toLowerCase();
      G().toast(t ? `The accumulation table goes after the ${nm(t)}: place it (it is in the list, not on the floor yet), then build it in the machine builder.` : 'No accumulation table: the conveyor runs straight from one machine to the next again.', 'ok');
    };
    // (Part 6f) the checkweigher in or out, the same way
    const cw = s.querySelector('#fp-checkw');
    if (cw) cw.onchange = () => {
      const t = cw.value || null, was = (F.extraOf(L) || {}).checkw || null; if (t === was) return;
      L = F.setExtra(L, 'checkw', t); sel = -1; save(); update();
      const nm = k => P.BOTTLE.NAMES[k].replace(/^Bottle /, '').toLowerCase();
      G().toast(t ? `The checkweigher goes after the ${nm(t)}: place it (it is in the list, not on the floor yet), then build it in the machine builder.` : 'No checkweigher: the conveyor runs straight from one machine to the next again.', 'ok');
    };
  }
  // Keys while the plan is open: arrows move the picked machine 1 m, R turns it, Delete takes it off, Escape closes
  function key(e) {
    if (peek) { if (e.key === 'Escape') back(); return; }
    if (/INPUT|SELECT|TEXTAREA/.test((document.activeElement || {}).tagName || '')) return;
    const mv = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (mv && sel >= 0) { e.preventDefault(); move(...mv); return; }
    if ((e.key === 'r' || e.key === 'R') && sel >= 0) { turn(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel >= 0) { e.preventDefault(); remove(); return; }
    if (e.key === 'Escape') { if (sel >= 0) { sel = -1; update(); } else close(); }
  }
  addEventListener('resize', () => { if (!el.hidden && wide() !== docked) layout(); });

  P.factoryPlan = { open, close, isOpen, covers, key, ghosts, peeking: () => peek, state: () => ({ layout: L, v, sel }) };
  // a plan you have not built yet stands in the hall as ghosts, so you can walk round it
  if (G() && G().FAC) ghosts();
})(window);
