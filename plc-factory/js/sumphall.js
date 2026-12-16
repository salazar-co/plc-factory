/* PLC Factory - step 6, Part 3c: your floor sump in 3D. A grated trench drain from under the filler to the pit; the
 * pit's checker-plate hatch with the two risers coming up through it, a check valve and a gate valve on each (above the
 * hatch, or out of sight in the pit), the tee and the grey PVC discharge up to 3.1 m and along on hanger rods to SC-1 in
 * the back wall; the duplex pump panel CP-301 on its post (Hand-Off-Auto and a run light for each pump, a level display,
 * the alarm beacon and its silence button); the washdown hose on its reel by the filler. Water pools round the filler
 * when the trench backs up. Presses: cb.press('factory', 'sh:P-301' | 'sh:P-302' | 'sh:silence' | 'sh:hose'), passed
 * on by factoryui.js to P.sumpHall.press(). The planner's "See it in 3D" shows a draft as see-through ghosts. Adds
 * buildSump(), showSumpDraft(), clearSumpDraft() and sumpUpdate() to Scene3D.
 */
(function (root) {
  'use strict';
  const P = root.PLCF, K = P.sceneKit, S3 = P.Scene3D, SU = P.SUMP, PH = P.pipeHall;
  if (!K || !S3 || !SU || !P.FACTORY || !PH || !PH.kit) return;
  const THREE = K.THREE, at = K.at, mat = K.mat, box = K.box, cyl = K.cyl, tube = PH.kit.tube;
  const F = P.FACTORY, H = F.HALL, ID = 'factory', T = SU.TAGS;
  const G = () => P.game;

  let M = null;
  function mats() {
    if (M) return M;
    M = { pvc: mat(0x8d969c, { roughness: 0.55 }), dull: mat(0x9aa4ad, { metalness: 0.6, roughness: 0.42 }), dark: mat(0x23292e, { roughness: 0.6 }), black: mat(0x1b1f23, { roughness: 0.6 }),
      red: mat(0xc0392b, { roughness: 0.5 }), iron: mat(0x2f4f6f, { roughness: 0.5 }), yellow: mat(0xe8b800, { roughness: 0.5 }), grey: mat(0x6f7a83, { roughness: 0.6 }),
      concrete: mat(0x9c9a92, { roughness: 0.9 }), panel: mat(0xd9dde0, { roughness: 0.5 }), hose: mat(0xd8b400, { roughness: 0.55 }),
      plate: mat(0xb9c1c7, { metalness: 0.6, roughness: 0.35, map: plateTex() }), grate: mat(0x7d868d, { metalness: 0.55, roughness: 0.4, map: grateTex(), transparent: true }),
      slot: mat(0x14181b, { roughness: 0.9 }), water: new THREE.MeshStandardMaterial({ color: 0x5fa8d3, transparent: true, opacity: 0.55, roughness: 0.15 }),
      beacon: new THREE.MeshStandardMaterial({ color: 0x5a1410, emissive: 0x000000, roughness: 0.4 }) };
    return M;
  }
  const ghostMat = (c, o) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false });
  let GH = null;
  const ghosts = () => GH || (GH = { ok: ghostMat(0x4da3ff, 0.5), bad: ghostMat(0xff4d4d, 0.6) });
  // textures: checker plate for the hatch, a bar grating for the trench
  function plateTex() {
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
    g.fillStyle = '#c4ccd2'; g.fillRect(0, 0, 64, 64); g.strokeStyle = '#8d979e'; g.lineWidth = 3;
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const x = i * 16 + 8, y = j * 16 + 8, d = (i + j) % 2 ? 1 : -1; g.beginPath(); g.moveTo(x - 4, y - 4 * d); g.lineTo(x + 4, y + 4 * d); g.stroke(); }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(4, 4); t.encoding = THREE.sRGBEncoding; return t;
  }
  function grateTex() {
    const c = document.createElement('canvas'); c.width = 64; c.height = 16; const g = c.getContext('2d');
    g.clearRect(0, 0, 64, 16); g.fillStyle = '#9aa4ab';
    for (let x = 0; x < 64; x += 8) g.fillRect(x, 0, 3, 16);
    g.fillRect(0, 0, 64, 2); g.fillRect(0, 14, 64, 2);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.encoding = THREE.sRGBEncoding; return t;
  }
  function hoaFace() {
    const c = document.createElement('canvas'); c.width = 128; c.height = 160; const g = c.getContext('2d');
    g.fillStyle = '#c9ced1'; g.fillRect(0, 0, 128, 160); g.fillStyle = '#1d2a33'; g.textAlign = 'center'; g.font = '800 17px Barlow, sans-serif';
    g.fillText('HAND', 26, 40); g.fillText('OFF', 64, 26); g.fillText('AUTO', 102, 40); g.font = '700 14px Barlow, sans-serif'; g.fillText('RUN', 64, 150);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
  }
  let HF = null;
  // the panel's level display (redrawn when the reading changes)
  function levelFace() {
    const c = document.createElement('canvas'); c.width = 128; c.height = 64; const g = c.getContext('2d');
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding;
    const draw = txt => { g.fillStyle = '#0e1a12'; g.fillRect(0, 0, 128, 64); g.fillStyle = '#7dff9c'; g.textAlign = 'center'; g.font = '800 34px Barlow, sans-serif'; g.fillText(txt, 64, 44); t.needsUpdate = true; };
    draw('--'); return { tex: t, draw };
  }
  const flat = (a, b, w, y, m) => { // a strip on the floor from a to b (x, z), w wide, its top at y
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1e-3) return null;
    const s = box(L, 0.012, w, m); s.position.set((a[0] + b[0]) / 2, y - 0.006, (a[1] + b[1]) / 2); s.rotation.y = -Math.atan2(b[1] - a[1], b[0] - a[0]); s.castShadow = false; s.receiveShadow = true; return s;
  };

  // A spot for the washdown hose reel beside the filler, clear of what stands on the floor
  function hoseSpot(ctx, g) {
    const q = ctx.filler.q, rects = (g.things || []).map(t => t.r).concat(g.pit ? [g.pit.rect] : []);
    for (const [lx, lz] of [[1.2, -1.05], [3.6, -1.05], [-0.65, -0.9], [-0.65, 0.9], [1.2, 1.05]]) {
      const [x, z] = F.toW(q, lx, lz), r = [x - 0.2, x + 0.2, z - 0.2, z + 0.2];
      if (!rects.some(o => r[0] < o[1] && o[0] < r[1] && r[2] < o[3] && o[2] < r[3])) return { x, z };
    }
    const [x, z] = F.toW(q, 1.2, -1.05); return { x, z };
  }

  // The whole sump: sys and its geometry g (sump.js), and for a ghost what is bad
  function build(scene, sys, g, ctx, ghost, bad) {
    const root = new THREE.Group(); root.name = ghost ? 'sump-draft' : 'sump';
    const base = mats(), gm = ghost ? ghosts() : null, live = { blocks: [], hoa: [], hits: [] };
    const mfor = isBad => !ghost ? base : new Proxy(base, { get: (o, k) => (k === '__ghost' ? true : isBad ? gm.bad : gm.ok) });
    const isBad = k => !!(bad && bad[k]);
    if (!g.pit) return { root, live };
    const pd = SU.PITS[sys.pit.model], R = pd.d / 2, px = g.pit.x, pz = g.pit.z, od = SU.SIZES[sys.size].id + 0.008;
    // the trench: a dark slot with a bar grating over it, a steel edge either side
    const tm = mfor(isBad('trench')), tr = g.trench;
    for (let i = 1; i < tr.pts.length; i++) {
      const a = tr.pts[i - 1], b = tr.pts[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const s = flat(a, b, SU.TRENCH.w + 0.04, 0.004, ghost ? tm.slot : base.slot); if (s) root.add(s);
      const gr = flat(a, b, SU.TRENCH.w, 0.008, ghost ? tm.grate : base.grate);
      if (gr) { if (!ghost) { gr.material = base.grate.clone(); gr.material.map = base.grate.map.clone(); gr.material.map.needsUpdate = true; gr.material.map.repeat.set(Math.max(1, L / 0.4), 1); } root.add(gr); }
    }
    // the pit: a concrete collar round a checker-plate hatch
    const pm = mfor(isBad('pit'));
    const collar = cyl(R + 0.1, R + 0.1, 0.03, ghost ? pm.concrete : base.concrete, 32); collar.receiveShadow = true; collar.castShadow = false; root.add(at(collar, px, 0.015, pz));
    const hs = R * 1.44, hatch = box(hs, 0.02, hs, ghost ? pm.plate : base.plate); hatch.castShadow = false; root.add(at(hatch, px, 0.04, pz));
    [[0, -hs / 2], [0, hs / 2], [-hs / 2, 0], [hs / 2, 0]].forEach(([dx, dz]) => root.add(at(box(dx ? 0.04 : hs + 0.04, 0.025, dz ? 0.04 : hs + 0.04, ghost ? pm.yellow : base.yellow), px + dx, 0.045, pz + dz)));
    live.blocks.push(g.pit.rect.slice());
    // the risers up through the hatch, a check and a gate valve on each above it (or none showing: they are in the pit)
    const am = mfor(isBad('access')), xs = [px - 0.2, px + 0.2], yv = SU.HATCH, yT = SU.HATCH + 0.25;
    xs.forEach((x, i) => {
      const t1 = tube([x, 0.05, pz], [x, yT, pz], od / 2, am.pvc, 12); if (t1) root.add(t1);
      if (sys.valves === 'top') {
        if (SU.CHECKS[sys.check].none) { /* nothing */ } else { const ck = box(od * 2.2, 0.16, od * 2.2, am.iron); root.add(at(ck, x, yv - 0.12, pz)); root.add(at(box(od * 0.8, 0.05, od * 2.6, am.iron), x, yv - 0.08, pz)); }
        if (!SU.ISOS[sys.iso].none) { root.add(at(box(od * 2, 0.12, od * 2, am.iron), x, yv + 0.06, pz)); root.add(at(cyl(0.008, 0.008, 0.12, am.dull, 6), x, yv + 0.18, pz)); const hw = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.008, 6, 16), am.red); hw.rotation.x = Math.PI / 2; root.add(at(hw, x, yv + 0.24, pz)); }
      }
    });
    root.add(at(box(0.46, od * 1.3, od * 1.3, mfor(false).pvc), px, yT, pz)); // the tee
    // the discharge: up to 3.1 m, along on hanger rods, into the back wall at SC-1
    const dm = mfor(isBad('route')), dp = g.disch.pts;
    const up = tube([px, yT, pz], [dp[1][0], SU.Y, dp[1][2]], od / 2, dm.pvc, 12); if (up) root.add(up);
    for (let i = 2; i < dp.length; i++) { const t = tube(dp[i - 1], dp[i], od / 2, dm.pvc, 12); if (t) root.add(t); }
    for (let i = 1; i < dp.length - 1; i++) root.add(at(new THREE.Mesh(new THREE.SphereGeometry(od * 0.6, 10, 8), dm.pvc), dp[i][0], dp[i][1], dp[i][2]));
    for (let i = 2; i < dp.length; i++) {
      const a = dp[i - 1], b = dp[i], L = Math.hypot(b[0] - a[0], b[2] - a[2]), n = Math.max(1, Math.round(L / 2.5));
      for (let k = 0; k < n; k++) { const t = (k + 0.5) / n; root.add(at(cyl(0.006, 0.006, H.h - 0.5 - SU.Y, dm.dull, 6), a[0] + (b[0] - a[0]) * t, (H.h - 0.5 + SU.Y) / 2, a[2] + (b[2] - a[2]) * t)); }
    }
    const end = dp[dp.length - 1]; root.add(at(box(0.2, 0.2, 0.04, dm.dull), end[0], end[1], end[2] + 0.02));
    // the duplex panel on its post, facing away from the pit
    const pn = g.panel, cm = mfor(isBad('panel')), pg = new THREE.Group(); at(pg, pn.x, 0, pn.z); pg.rotation.y = Math.atan2(pn.face[0], pn.face[1]); root.add(pg);
    pg.add(at(cyl(0.035, 0.035, 1.15, cm.grey, 10), 0, 0.575, -0.12));
    pg.add(at(box(0.5, 0.6, 0.2, cm.panel), 0, 1.4, 0));
    const beacon = cyl(0.045, 0.045, 0.09, ghost ? cm.red : base.beacon.clone(), 14); pg.add(at(beacon, 0.16, 1.75, 0));
    live.blocks.push(pn.r.slice());
    const lv = ghost ? null : levelFace();
    if (lv) pg.add(at(new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.08), new THREE.MeshBasicMaterial({ map: lv.tex })), 0, 1.6, 0.101));
    const toW = (lx, ly) => { const a = pg.rotation.y, c = Math.cos(a), s = Math.sin(a); return [pn.x + lx * c + 0.12 * s, ly, pn.z - lx * s + 0.12 * c]; };
    if (!ghost) {
      const faceM = new THREE.MeshBasicMaterial({ map: HF || (HF = hoaFace()) });
      [-0.12, 0.12].forEach((lx, i) => {
        const id = T.pumps[i], st = new THREE.Group(); at(st, lx, 1.36, 0.101); pg.add(st);
        st.add(new THREE.Mesh(new THREE.PlaneGeometry(0.13, 0.17), faceM));
        const knob = new THREE.Group(); at(knob, 0, 0.01, 0.012); knob.add(at(box(0.018, 0.06, 0.02, base.black), 0, 0.01, 0)); st.add(knob);
        const light = new THREE.Mesh(new THREE.CircleGeometry(0.016, 14), new THREE.MeshBasicMaterial({ color: 0x1f3a26 })); st.add(at(light, 0, -0.065, 0.003));
        const [hx, hy, hz] = toW(lx, 1.36);
        live.hoa.push({ id, knob, light, hit: scene.hit(root, ID, 'sh:' + id, 0.2, hx, hy, hz, id + ' Hand-Off-Auto switch') });
      });
      const btn = cyl(0.022, 0.022, 0.02, base.black, 14); btn.rotation.x = Math.PI / 2; pg.add(at(btn, -0.16, 1.62, 0.11));
      const [sx, sy, sz] = toW(-0.16, 1.62);
      live.silence = scene.hit(root, ID, 'sh:silence', 0.14, sx, sy, sz, 'Alarm silence button');
      live.beacon = beacon; live.lv = lv; live.lvTxt = '';
      scene.titleLabel(root, `${T.pit} floor sump`, `${SU.PITS[sys.pit.model].name.split(' ').pop()}, two ${SU.PUMPS[sys.pump].name.split(' ').pop()} drain pumps`, px, 1.0, pz);
      scene.label(root, `${T.panel} pump panel`, 'Hand-Off-Auto for each pump · alarm silence', pn.x, 2.05, pn.z);
      const [a, b] = longest(dp);
      if (a) scene.label(root, `${T.line} drain to SC-1`, `${SU.SIZES[sys.size].name} PVC, overhead`, (a[0] + b[0]) / 2, SU.Y + 0.35, (a[2] + b[2]) / 2);
      if (tr.pts.length > 1) { const m0 = tr.pts[Math.floor((tr.pts.length - 1) / 2)], m1 = tr.pts[Math.floor((tr.pts.length - 1) / 2) + 1]; scene.label(root, `${T.trench} trench drain`, 'to the sump pit', (m0[0] + m1[0]) / 2, 0.45, (m0[1] + m1[1]) / 2); }
      // the washdown hose on its reel by the filler
      const hp = hoseSpot(ctx, g), hg = new THREE.Group(); at(hg, hp.x, 0, hp.z); root.add(hg);
      hg.add(at(cyl(0.03, 0.03, 1.0, base.grey, 10), 0, 0.5, 0));
      const reel = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.035, 8, 20), base.hose); reel.rotation.y = Math.PI / 2; hg.add(at(reel, 0, 0.95, 0));
      hg.add(at(box(0.05, 0.1, 0.05, base.red), 0.1, 1.08, 0));
      const stream = cyl(0.012, 0.03, 0.85, base.water, 8); stream.visible = false; hg.add(at(stream, 0.18, 0.47, 0.05));
      live.hose = { stream, hit: scene.hit(root, ID, 'sh:hose', 0.35, hp.x, 1.0, hp.z, 'Washdown hose') };
      live.blocks.push([hp.x - 0.12, hp.x + 0.12, hp.z - 0.12, hp.z + 0.12]);
      scene.label(root, 'Washdown hose', 'its water runs to the trench', hp.x, 1.5, hp.z);
      // the puddle round the filler when the trench backs up
      const pud = new THREE.Mesh(new THREE.CircleGeometry(1, 28), base.water); pud.rotation.x = -Math.PI / 2; pud.visible = false; root.add(at(pud, ctx.start[0], 0.012, ctx.start[1]));
      live.puddle = pud; live.wet = 0;
    }
    if (ghost) root.traverse(o => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; o.renderOrder = 2; } });
    scene.scene.add(root);
    return { root, live };
  }
  function longest(pts) { let best = [null, null], bl = 1; for (let i = 2; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], l = Math.hypot(b[0] - a[0], b[2] - a[2]); if (l > bl) { bl = l; best = [a, b]; } } return best; }

  // ---------- The scene's side ----------
  S3.prototype.buildSump = function () {
    const m = (this.machines || []).find(x => x.line && x.line.sump), rt = m && m.line.sump;
    if (!rt) return;
    const b = build(this, rt.sys, rt.g, rt.ctx, false, null);
    this.sumpG = b.root; this.sumpLive = Object.assign(b.live, { rt });
    for (const r of b.live.blocks) this.obstacles.push(r.slice());
  };
  S3.prototype.showSumpDraft = function (sys, ctx, bad) {
    this.clearSumpDraft();
    const n = SU.normSys(sys); if (!n || !n.pit) return;
    const g = SU.geom(n, ctx), b = build(this, n, g, ctx, true, bad || null);
    this.sumpDraft = b.root;
    const xs = [g.pit.x, ctx.start[0]], zs = [g.pit.z, ctx.start[1]];
    for (const q of g.disch.pts) { xs.push(q[0]); zs.push(q[2]); }
    this.sumpDraftFocus = { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs), ix: null, iz: null };
    if (this.sumpG) this.sumpG.visible = false;
  };
  S3.prototype.clearSumpDraft = function () {
    if (this.sumpG) this.sumpG.visible = true;
    this.sumpDraftFocus = null;
    if (!this.sumpDraft) return;
    this.scene.remove(this.sumpDraft);
    this.sumpDraft.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    this.sumpDraft = null;
  };
  // live: the switches and run lights, the level display, the beacon, the hose, the puddle
  let blink = 0;
  S3.prototype.sumpUpdate = function (dt) {
    const L = this.sumpLive; if (!L || !L.rt) return;
    const rt = L.rt, st = rt.st, lvl = rt.read(T.pit);
    blink += dt || 0;
    for (const h of L.hoa) {
      const r = rt.read(h.id); if (!r) continue;
      h.knob.rotation.z = r.hoa === 'auto' ? -0.7 : r.hoa === 'hand' ? 0.7 : 0;
      h.light.material.color.setHex(r.trip ? 0xff3b30 : r.run ? 0x33ff77 : 0x1f3a26);
      h.hit.userData.name = `${h.id} Hand-Off-Auto: ${r.hoa.toUpperCase()}${r.trip ? ', TRIPPED (it resets when it cools)' : r.run ? ', running' : r.hoa === 'auto' ? `, standing by${r.lead ? ' (lead)' : ''}` : ''}. Turn it to ${r.hoa === 'auto' ? 'OFF' : r.hoa === 'off' ? 'HAND' : 'AUTO'}`;
    }
    if (L.lv) { const t = Math.round(lvl.level * 100) + ' cm'; if (t !== L.lvTxt) { L.lvTxt = t; L.lv.draw(t); } }
    if (L.beacon) { const on = st.alarm && (Math.floor(blink * 2.5) % 2 === 0); L.beacon.material.emissive.setHex(on ? 0xff2a1a : 0x000000); L.beacon.material.color.setHex(st.alarm ? 0xd0302a : 0x5a1410); }
    if (L.silence) L.silence.userData.name = st.alarm ? (rt.horn ? 'Alarm silence: press to quiet the horn (the beacon keeps flashing)' : 'Alarm silenced: the beacon flashes until the water drops') : 'Alarm silence button (no alarm)';
    if (L.hose) { L.hose.stream.visible = rt.hose; L.hose.hit.userData.name = `Washdown hose: ${rt.hose ? 'ON, ' + SU.FLOW.hose + ' L/s into the trench. Turn it off' : 'off. Turn it on'}`; }
    if (L.puddle) { L.wet = Math.max(0, Math.min(1, L.wet + (st.backup ? dt / 20 : -dt / 60))); L.puddle.visible = L.wet > 0.02; const s = 0.4 + L.wet * 2.2; L.puddle.scale.set(s, s, 1); }
  };

  // ---------- Presses in the hall ----------
  function press(action) {
    const g = G(), rt = g && g.LINE && g.LINE.sump; if (!rt) return;
    const id = action.slice(action.indexOf(':') + 1);
    if (id === 'hose') {
      const on = rt.hoseToggle();
      g.toast(on ? `Washdown hose on: ${SU.FLOW.hose} L/s runs down the trench to ${T.pit}. Watch the pumps take turns.` : 'Washdown hose off.', on ? 'ok' : '');
      if (g.scene && g.scene.sfx) g.scene.sfx('valve');
      return;
    }
    if (id === 'silence') {
      g.toast(rt.silence() ? 'Horn silenced. The beacon keeps flashing until the water drops below the ALARM float.' : 'No alarm to silence.');
      return;
    }
    const md = rt.cycleHOA(id); if (!md) return;
    const other = T.pumps.find(x => x !== id);
    g.toast(md === 'off' ? `${id} switched OFF. ${other} still runs on the floats, but it only starts at LAG when it isn't the lead.` : md === 'hand' ? `${id} in HAND: it runs whatever the floats say. Don't leave it: it runs the pit dry and its motor overheats.` : `${id} in AUTO: the floats and the alternator run it.`, md === 'auto' ? 'ok' : 'warn');
  }
  P.sumpHall = { press };
})(window);
