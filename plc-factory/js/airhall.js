/* PLC Factory - step 6, Part 3b: your compressed air in 3D. In the compressor room: compressors on their pads (a
 * cabinet with a fan, or a shop piston compressor on its tank) each with a panel, an Auto/Off switch and a run light;
 * the receiver with its relief valve, gauge and drain; the dryer and its filters; the room's piping into the stub. In the
 * hall: the header and drops in blue aluminium pipe on hanger rods, tees, ball valves whose levers show open or shut,
 * filter-regulators and filters with their bowls, gauges whose needles read the live pressure, and instruments.
 * Presses: cb.press('factory', 'av:HV-201' | 'cm:C-1'), passed on by factoryui.js to P.airHall.press(). The planner's
 * "See it in 3D" shows a draft as see-through ghosts. Adds buildAir(), showAirDraft(), clearAirDraft() and airUpdate()
 * to Scene3D.
 */
(function (root) {
  'use strict';
  const P = root.PLCF, K = P.sceneKit, S3 = P.Scene3D, A = P.AIR, PH = P.pipeHall;
  if (!K || !S3 || !A || !P.FACTORY || !PH || !PH.kit) return;
  const THREE = K.THREE, at = K.at, mat = K.mat, box = K.box, cyl = K.cyl, tube = PH.kit.tube, alongPipe = PH.kit.alongPipe;
  const F = P.FACTORY, H = P.SITE ? P.SITE.hall() : F.HALL, RM = H.comp, ID = 'factory';
  const G = () => P.game;
  const OD = s => +s / 1000; // aluminium air pipe is sized by its outside diameter

  let M = null;
  function mats() {
    if (M) return M;
    M = { pipe: mat(0x2a6edb, { metalness: 0.35, roughness: 0.45 }), alu: mat(0xc9d1d8, { metalness: 0.7, roughness: 0.3 }), dull: mat(0x9aa4ad, { metalness: 0.6, roughness: 0.42 }),
      dark: mat(0x23292e, { roughness: 0.6 }), black: mat(0x1b1f23, { roughness: 0.6 }), red: mat(0xc0392b, { roughness: 0.5 }), yellow: mat(0xe8b800, { roughness: 0.5 }),
      brass: mat(0xb8913a, { metalness: 0.7, roughness: 0.35 }), white: mat(0xeef1f3, { roughness: 0.55 }), grey: mat(0x6f7a83, { roughness: 0.6 }),
      screw: mat(0x3b6e9e, { roughness: 0.5 }), vsd: mat(0x2c5378, { roughness: 0.5 }), scroll: mat(0x3d8b67, { roughness: 0.5 }), piston: mat(0xb5651d, { roughness: 0.5 }),
      tank: mat(0xd6dade, { metalness: 0.4, roughness: 0.45 }), glass: new THREE.MeshStandardMaterial({ color: 0xd6f0ff, transparent: true, opacity: 0.45, roughness: 0.1 }),
      oil: new THREE.MeshStandardMaterial({ color: 0xe0a030, transparent: true, opacity: 0.8, roughness: 0.3 }) };
    return M;
  }
  const ghostMat = (c, o) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false });
  let GH = null;
  const ghosts = () => GH || (GH = { ok: ghostMat(0x4da3ff, 0.5), bad: ghostMat(0xff4d4d, 0.6) });
  const sphere = (r, m) => new THREE.Mesh(new THREE.SphereGeometry(r, 12, 8), m);
  // a gauge: a dial whose needle the live update turns (0 to 10 bar), facing +z of its group
  function gauge(m, r) {
    const g = new THREE.Group(), cs = cyl(r * 1.1, r * 1.1, 0.025, m.dull, 20); cs.rotation.x = Math.PI / 2; g.add(cs);
    const f = new THREE.Mesh(new THREE.CircleGeometry(r, 20), new THREE.MeshBasicMaterial({ map: PH.kit.face() })); g.add(at(f, 0, 0, 0.0131));
    const n = new THREE.Group(); at(n, 0, 0, 0.0145); n.add(at(box(0.003, r * 0.8, 0.002, m.red), 0, r * 0.32, 0)); g.add(n);
    return { g, needle: n };
  }

  // ---------- The room ----------
  // a compressor on its pad; local frame: front (its panel) toward +z, the door side
  function compMesh(c, m) {
    const d = A.COMPS[c.model], g = new THREE.Group(), live = {};
    const k = d.kind, body = m[k === 'vsd' ? 'vsd' : k] || m.screw;
    let top = 1.25;
    if (k === 'piston') {
      const t = cyl(0.22, 0.22, 1.05, m.piston, 24); t.rotation.z = Math.PI / 2; g.add(at(t, 0, 0.34, 0));
      [-0.42, 0.42].forEach(x => [-0.14, 0.14].forEach(z => g.add(at(box(0.05, 0.14, 0.05, m.dark), x, 0.07, z))));
      g.add(at(box(0.26, 0.24, 0.22, m.grey), -0.18, 0.68, 0)); g.add(at(box(0.18, 0.12, 0.16, m.dull), -0.18, 0.86, 0)); // the pump block and its head
      const mo = cyl(0.11, 0.11, 0.3, m.dark, 18); mo.rotation.z = Math.PI / 2; g.add(at(mo, 0.25, 0.68, 0.02));
      const guard = cyl(0.17, 0.17, 0.05, m.red, 24); guard.rotation.x = Math.PI / 2; g.add(at(guard, 0.02, 0.7, -0.16)); // the belt guard
      const wheel = new THREE.Group(); at(wheel, 0.02, 0.7, -0.195); wheel.add(at(box(0.3, 0.02, 0.01, m.dull), 0, 0, 0)); g.add(wheel); live.spin = wheel; live.axis = 'z';
      top = 0.95;
    } else {
      const w = k === 'scroll' ? 1.0 : 1.2, dz = k === 'scroll' ? 0.7 : 0.76, h = k === 'scroll' ? 1.0 : k === 'vsd' ? 1.3 : 1.25;
      g.add(at(box(w, 0.08, dz, m.dark), 0, 0.04, 0));
      g.add(at(box(w, h - 0.08, dz, body), 0, 0.04 + (h - 0.08) / 2, 0));
      for (let i = 0; i < 5; i++) g.add(at(box(0.012, 0.05, dz * 0.8, m.dark), -w / 2 - 0.004, 0.3 + i * 0.12, 0)); // the cooling air louvres
      const grill = cyl(0.24, 0.24, 0.02, m.dark, 24); g.add(at(grill, w * 0.22, h + 0.005, 0));
      const fan = new THREE.Group(); at(fan, w * 0.22, h + 0.02, 0); fan.add(at(box(0.42, 0.01, 0.05, m.dull), 0, 0, 0)); fan.add(at(box(0.05, 0.01, 0.42, m.dull), 0, 0, 0)); g.add(fan); live.spin = fan; live.axis = 'y';
      if (k === 'vsd') g.add(at(box(0.3, 0.1, 0.004, m.white), -w * 0.18, h * 0.82, dz / 2 + 0.003));
      top = h;
    }
    // the panel on the front: a display, the Auto/Off switch and the run light
    const fz = k === 'piston' ? 0.3 : (k === 'scroll' ? 0.35 : 0.38), py = k === 'piston' ? 0.92 : top * 0.78, px = k === 'piston' ? 0.4 : 0.3;
    const pn = new THREE.Group(); at(pn, px, py, fz); g.add(pn);
    if (k === 'piston') pn.add(at(box(0.04, py, 0.04, m.dark), 0, -py / 2, -0.03));
    pn.add(at(box(0.2, 0.2, 0.03, m.dark), 0, 0, 0));
    pn.add(at(box(0.11, 0.05, 0.004, mat(0x2a9d8f, { emissive: 0x0c3a35 })), 0, 0.05, 0.017));
    const knob = new THREE.Group(); at(knob, -0.04, -0.04, 0.02); knob.add(at(cyl(0.022, 0.022, 0.014, m.black, 14), 0, 0, 0)); knob.children[0].rotation.x = Math.PI / 2; knob.add(at(box(0.012, 0.04, 0.012, m.white), 0, 0, 0.01)); pn.add(knob);
    const light = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 8), new THREE.MeshBasicMaterial({ color: 0x1f3a26 })); pn.add(at(light, 0.05, -0.04, 0.02));
    live.knob = knob; live.light = light;
    return { g, live, top, panel: [px, py, fz + 0.05] };
  }
  // the receiver: a vertical tank on legs with its relief valve, gauge and drain; local frame at the pad centre
  function recvMesh(rv, drain, m) {
    const R = A.RECVS[rv], r = R.d / 2, y0 = 0.18, y1 = y0 + R.h - R.d * 0.5, g = new THREE.Group(), live = {};
    for (let i = 0; i < 3; i++) { const a = i * Math.PI * 2 / 3 + 0.3; g.add(at(cyl(0.03, 0.03, y0 + 0.1, m.dark, 8), Math.cos(a) * r * 0.75, (y0 + 0.1) / 2, Math.sin(a) * r * 0.75)); }
    g.add(at(cyl(r, r, y1 - y0, m.tank, 32), 0, (y0 + y1) / 2, 0));
    [y0, y1].forEach((y, i) => { const s = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 12, 0, Math.PI * 2, i ? 0 : Math.PI / 2, Math.PI / 2), m.tank); s.scale.y = 0.5; g.add(at(s, 0, y, 0)); });
    const topY = y1 + r * 0.5;
    g.add(at(cyl(0.02, 0.02, 0.12, m.brass, 10), 0, topY + 0.06, 0)); g.add(at(cyl(0.035, 0.035, 0.08, m.brass, 12), 0, topY + 0.15, 0)); // the code relief valve
    const gz = gauge(m, 0.05); at(gz.g, 0, y0 + (y1 - y0) * 0.6, r + 0.06); g.add(gz.g); g.add(tube([0, y0 + (y1 - y0) * 0.6, r - 0.01], [0, y0 + (y1 - y0) * 0.6, r + 0.05], 0.008, m.dull)); live.needle = gz.needle;
    // the drain at the bottom
    g.add(tube([0, y0 - r * 0.45, 0], [0, 0.08, 0], 0.012, m.dull));
    if (drain === 'timer') g.add(at(box(0.08, 0.06, 0.06, m.black), 0.06, 0.1, 0));
    else if (drain === 'zero') g.add(at(box(0.12, 0.14, 0.1, m.grey), 0.09, 0.12, 0));
    else g.add(at(box(0.08, 0.016, 0.02, m.red), 0.05, 0.1, 0));
    // a nameplate
    g.add(at(box(0.16, 0.1, 0.004, m.white), -r * 0.6, y0 + (y1 - y0) * 0.35, r * 0.8).rotateY(-0.65));
    return { g, live, h: topY, r, inY: y0 + (y1 - y0) * 0.25, outY: y0 + (y1 - y0) * 0.8 };
  }
  function dryerMesh(model, m) {
    const g = new THREE.Group(), d = A.DRYERS[model], h = d.kind === 'des' ? 1.4 : 0.95;
    if (d.kind === 'des') { [-0.17, 0.17].forEach(x => g.add(at(cyl(0.13, 0.13, h, m.alu, 20), x, h / 2 + 0.05, 0))); g.add(at(box(0.5, 0.18, 0.2, m.grey), 0, h + 0.1, 0)); g.add(at(box(0.5, 0.12, 0.2, m.grey), 0, 0.1, 0)); }
    else { g.add(at(box(0.72, h, 0.56, m.white), 0, h / 2, 0)); for (let i = 0; i < 4; i++) g.add(at(box(0.6, 0.012, 0.004, m.dark), 0, 0.2 + i * 0.07, 0.282)); g.add(at(box(0.12, 0.06, 0.004, mat(0x2a9d8f, { emissive: 0x0c3a35 })), 0.2, h * 0.8, 0.282)); }
    return { g, h };
  }
  // a bowl-type unit on a pipe (filter-regulator, filter, lubricator): hangs down whichever way the pipe runs
  function bowlUnit(kind, od, m, vert) {
    const g = new THREE.Group(), live = {}, off = vert ? 0.075 : 0, bw = kind === 'fr' ? 0.075 : 0.07;
    if (vert) { g.add(tube([0, 0.05, 0], [off, 0.05, 0], od * 0.5, m.dull)); g.add(tube([0, -0.05, 0], [off, -0.05, 0], od * 0.5, m.dull)); }
    g.add(at(box(bw, 0.075, bw, kind === 'sterile' ? m.alu : m.dull), off, 0.05, 0));
    const bowlM = kind === 'lube' ? m.oil : m.glass, bl = kind === 'sterile' ? 0.2 : 0.13;
    g.add(at(cyl(0.028, 0.024, bl, kind === 'sterile' ? m.alu : bowlM, 14), off, 0.012 - bl / 2, 0));
    g.add(at(cyl(0.008, 0.008, 0.02, m.dark, 8), off, 0.002 - bl, 0));
    if (kind === 'fr') { g.add(at(cyl(0.022, 0.022, 0.05, m.black, 14), off, 0.112, 0)); const gz = gauge(m, 0.028); at(gz.g, off, 0.05, bw / 2 + 0.014); g.add(gz.g); live.needle = gz.needle; }
    return { g, live };
  }
  // an air part at its spot on the pipe
  function partMesh(p, od, m) {
    const d = p.def, live = {}, vert = Math.abs(p.vec[1]) > 0.9, R = od / 2;
    if (d.cat === 'inline' && !d.meter) { const u = bowlUnit(p.kind, od, m, vert); at(u.g, ...p.pos); if (!vert) u.g.rotation.y = -Math.atan2(p.vec[2], p.vec[0]); return { g: u.g, live: u.live }; }
    const g = new THREE.Group();
    if (p.kind === 'drain') { // a drip leg: a short pipe down from the header with an automatic drain at its foot
      g.add(tube([0, 0, 0], [0, -0.32, 0], R * 0.9, m.pipe)); g.add(at(box(0.07, 0.08, 0.07, m.grey), 0, -0.37, 0));
      at(g, ...p.pos); return { g, live };
    }
    const body = (r, L, mm) => { const c = cyl(r, r, L, mm || m.dull, 16); c.rotation.z = Math.PI / 2; g.add(c); return c; };
    if (p.kind === 'ball') {
      g.add(sphere(R * 1.5, m.dull)); body(R * 1.15, 0.12, m.dull);
      const hd = new THREE.Group(); at(hd, 0, R * 1.5 + 0.02, 0); hd.add(at(box(0.14, 0.012, 0.025, m.red), 0.06, 0, 0)); g.add(hd);
      g.add(at(cyl(0.006, 0.006, 0.03, m.dull, 8), 0, R * 1.5 + 0.005, 0));
      live.handle = hd;
    } else if (p.kind === 'ft') {
      body(R * 1.3, 0.24, m.alu); g.add(at(box(0.09, 0.07, 0.06, m.grey), 0, R * 1.3 + 0.05, 0)); g.add(at(box(0.05, 0.03, 0.002, mat(0x2a9d8f, { emissive: 0x0c3a35 })), 0, R * 1.3 + 0.055, 0.031));
    } else {
      g.add(at(cyl(0.008, 0.008, 0.06, m.dull, 8), 0, R + 0.03, 0));
      if (p.kind === 'pi') { const gz = gauge(m, 0.04); at(gz.g, 0, R + 0.1, 0); g.add(gz.g); live.needle = gz.needle; }
      else if (p.kind === 'pt') { g.add(at(cyl(0.022, 0.022, 0.1, m.alu, 14), 0, R + 0.11, 0)); g.add(at(box(0.04, 0.03, 0.005, m.black), 0, R + 0.13, 0.023)); }
      else if (p.kind === 'psl') { g.add(at(box(0.06, 0.07, 0.05, m.grey), 0, R + 0.09, 0)); }
    }
    at(g, ...p.pos); alongPipe(g, p.vec);
    return { g, live };
  }

  // The whole system: sys and its geometry g (air.js), and for a ghost what is bad
  function build(scene, sys, g, ghost, bad, rt) {
    const root = new THREE.Group(); root.name = ghost ? 'air-draft' : 'air';
    const base = mats(), gm = ghost ? ghosts() : null, live = { comps: [], gauges: [], valves: [], hits: [], blocks: [], discs: [] };
    const mfor = isBad => !ghost ? base : new Proxy(base, { get: () => isBad ? gm.bad : gm.ok });
    const isBad = (k, id) => !!(bad && bad[k] && bad[k][id]);
    const PADS = A.padsAt(), sb = A.stub(), pads = sys.pads;
    // the room
    const roomPipe = (pts, m, r) => { for (let i = 1; i < pts.length; i++) { const t = tube(pts[i - 1], pts[i], r || 0.022, m.pipe, 10); if (t) root.add(t); } for (let i = 1; i < pts.length - 1; i++) root.add(at(sphere((r || 0.022) * 1.2, m.pipe), ...pts[i])); };
    const back = RM.z0 + 0.25, yR = 2.2;
    const cs = ['C-1', 'C-2'].filter(id => pads[id]);
    let commonEnd = null;
    for (const id of cs) {
      const pd = PADS[id], m = mfor(isBad('pad', id)), cm = compMesh(pads[id], m), grp = new THREE.Group(); at(grp, pd.x, 0.1, pd.z); grp.add(cm.g); root.add(grp);
      const d = A.COMPS[pads[id].model], top = 0.1 + cm.top;
      roomPipe([[pd.x - 0.35, top - 0.15, pd.z - 0.3], [pd.x - 0.35, yR, pd.z - 0.3], [pd.x - 0.35, yR, back]], m);
      live.blocks.push([pd.x - 0.65, pd.x + 0.65, pd.z - 0.45, pd.z + 0.45]);
      if (!ghost) {
        const px = pd.x + cm.panel[0], py = 0.1 + cm.panel[1], pz = pd.z + cm.panel[2];
        live.comps.push({ id, spin: cm.live.spin, axis: cm.live.axis, knob: cm.live.knob, light: cm.live.light, hit: scene.hit(root, ID, 'cm:' + id, 0.36, px, py, pz, id + ' Auto/Off switch') });
        // (Step 6 Part 7b) its disconnect on the package's panel, under the switch (a lockout point), and the compressor to look at
        const dy = py - 0.3, red = new THREE.MeshStandardMaterial({ color: 0xd42020, roughness: 0.5 });
        root.add(at(box(0.16, 0.16, 0.05, m.dark || mats().dark || red), px, dy, pz - 0.01));
        const handle = new THREE.Group(); at(handle, px, dy, pz + 0.03); handle.add(box(0.03, 0.12, 0.03, red)); root.add(handle);
        const lock = new THREE.Group(); at(lock, px + 0.05, dy - 0.07, pz + 0.05); lock.add(box(0.05, 0.06, 0.025, red)); lock.add(at(box(0.06, 0.08, 0.004, new THREE.MeshBasicMaterial({ color: 0xffffff })), 0, -0.08, 0.015)); lock.visible = false; root.add(lock);
        live.discs.push({ id, handle, lock, hit: scene.hit(root, ID, 'cd:' + id, 0.2, px, dy, pz + 0.04, id + ' disconnect') });
        scene.hit(root, ID, 'ci:' + id, 0.5, pd.x, 0.1 + cm.top * 0.5, pd.z, 'Look at ' + id);
        scene.titleLabel(root, id + ' ' + d.name.toLowerCase(), d.spec + ': aim at its panel for Auto/Off', pd.x, top + 0.55, pd.z);
      }
    }
    if (cs.length) { const xs = cs.map(id => PADS[id].x - 0.35); roomPipe([[Math.min(...xs), yR, back], [Math.max(...xs), yR, back]], mfor(false)); commonEnd = [Math.max(...xs), yR, back]; }
    let feed = commonEnd; // where the air has got to on its way out of the room
    if (pads['R-1']) {
      const pd = PADS['R-1'], m = mfor(isBad('pad', 'R-1')), rm = recvMesh(pads['R-1'].model, pads['R-1'].drain, m), grp = new THREE.Group(); at(grp, pd.x, 0.1, pd.z); grp.add(rm.g); root.add(grp);
      const inX = pd.x - rm.r, iy = 0.1 + rm.inY;
      if (feed) roomPipe([feed, [inX - 0.2, yR, back], [inX - 0.2, yR, pd.z], [inX - 0.2, iy, pd.z], [inX, iy, pd.z]], m);
      feed = [pd.x, 0.1 + rm.outY, pd.z + rm.r];
      live.blocks.push([pd.x - rm.r - 0.05, pd.x + rm.r + 0.05, pd.z - rm.r - 0.05, pd.z + rm.r + 0.05]);
      if (!ghost) { live.gauges.push({ id: 'R-1', needle: rm.live.needle }); scene.titleLabel(root, 'R-1 air receiver', A.RECVS[pads['R-1'].model].name.replace('Air receiver, ', '') + ', ' + A.DRAINS[pads['R-1'].drain].name.toLowerCase(), pd.x, 0.1 + rm.h + 0.5, pd.z); }
    }
    const dp = pads['D-1'], dpd = PADS['D-1'];
    if (dp) {
      const m = mfor(isBad('pad', 'D-1'));
      let outP = null;
      if (dp.model) {
        const dm = dryerMesh(dp.model, m), grp = new THREE.Group(); at(grp, dpd.x, 0.1, dpd.z); grp.add(dm.g); root.add(grp);
        const inP = [dpd.x, 0.75, dpd.z - 0.29];
        if (feed) roomPipe([feed, [feed[0], feed[1], dpd.z - 0.7], [feed[0], 0.75, dpd.z - 0.7], [dpd.x, 0.75, dpd.z - 0.7], inP], m);
        outP = [dpd.x, 0.85, dpd.z + 0.29];
        live.blocks.push([dpd.x - 0.4, dpd.x + 0.4, dpd.z - 0.32, dpd.z + 0.32]);
        if (!ghost) scene.label(root, 'D-1 ' + A.DRYERS[dp.model].name.toLowerCase(), 'pressure dew point ' + A.DRYERS[dp.model].pdp, dpd.x, 0.1 + dm.h + 0.45, dpd.z);
      } else outP = feed;
      if (outP) {
        const zA = dpd.z + 0.55, path = [outP, [outP[0], outP[1], zA], [sb.x1, outP[1], zA], [sb.x1, outP[1], sb.z], [sb.x1, sb.flange - 0.02, sb.z]];
        roomPipe(path, m);
        // the filters after the dryer, on the stretch toward the stub
        const fz = [zA + 0.45, zA + 0.85];
        [['gp', fz[0]], ['coal', fz[1]]].forEach(([k, z]) => { if (dp[k]) { const u = bowlUnit('coal', 0.04, m, false); at(u.g, sb.x1, outP[1], z); u.g.rotation.y = Math.PI / 2; root.add(u.g); } });
      }
    } else if (feed) roomPipe([feed, [feed[0], feed[1], dpd.z + 0.55], [sb.x1, feed[1], dpd.z + 0.55], [sb.x1, feed[1], sb.z], [sb.x1, sb.flange - 0.02, sb.z]], mfor(isBad('pad', 'D-1')));
    // your header and drops
    for (const id of Object.keys(g.runs)) {
      const gr = g.runs[id]; if (!gr.pts || gr.pts.length < 2) continue;
      const r = gr.r, od = OD(r.size), m = mfor(isBad('run', id)), pr = ghost ? Math.max(od / 2, 0.05) : od / 2; // a ghost is drawn thicker, to see it from afar
      for (let i = 1; i < gr.pts.length; i++) { const t = tube(gr.pts[i - 1], gr.pts[i], pr, m.pipe, 12); if (t) root.add(t); }
      for (let i = 1; i < gr.pts.length - 1; i++) root.add(at(sphere(pr * 1.25, m.pipe), ...gr.pts[i]));
      for (const k of ['a', 'b']) { const e = r[k], p = k === 'a' ? gr.pts[0] : gr.pts[gr.pts.length - 1]; if (e && e.run) root.add(at(sphere(od / 2 * 1.5, m.pipe), ...p)); else if (e && e.to && e.to !== 'room') { const c = cyl(od * 0.75, od * 0.75, 0.05, m.alu, 12); root.add(at(c, p[0], p[1] + 0.03, p[2])); } else if (!e) root.add(at(sphere(od / 2 * 1.4, m.red), ...p)); }
      // hanger rods every 3 m on the overhead stretches
      for (let i = 1; i < gr.pts.length; i++) {
        const a = gr.pts[i - 1], b = gr.pts[i]; if (Math.abs(a[1] - b[1]) > 1e-6) continue;
        const L = Math.hypot(b[0] - a[0], b[2] - a[2]), n = Math.max(1, Math.round(L / 3));
        for (let k = 0; k < n; k++) { const t = (k + 0.5) / n, x = a[0] + (b[0] - a[0]) * t, z = a[2] + (b[2] - a[2]) * t; root.add(at(cyl(0.006, 0.006, H.h - 0.5 - a[1], m.dull, 6), x, (H.h - 0.5 + a[1]) / 2, z)); }
      }
      if (!ghost) {
        let best = null, bl = -1; for (let i = 1; i < gr.pts.length; i++) { const a = gr.pts[i - 1], b = gr.pts[i], l = Math.hypot(b[0] - a[0], b[2] - a[2]); if (l > bl) { bl = l; best = [a, b]; } }
        if (best && bl > 1) scene.label(root, id + ' compressed air', A.SIZES[r.size].name + ' aluminium pipe', (best[0][0] + best[1][0]) / 2, best[0][1] + 0.3, (best[0][2] + best[1][2]) / 2);
      }
      // the valve, regulator and filters at a drop sit a hand's width apart: they share one label above the top one
      const set = gr.parts.filter(p => p.def.hand || (p.def.cat === 'inline' && !p.def.meter)).sort((a, b) => a.s - b.s), groups = [];
      for (const p of set) { const g0 = groups[groups.length - 1]; if (g0 && p.s - g0[g0.length - 1].s <= 1.0) g0.push(p); else groups.push([p]); }
      if (!ghost) for (const gp of groups) {
        const hv = gp.filter(p => p.def.hand), fr = gp.filter(p => p.def.reg), fl = gp.filter(p => !p.def.hand && !p.def.reg);
        const top = gp.reduce((a, p) => (p.pos[1] > a.pos[1] ? p : a), gp[0]);
        const head = hv.map(p => p.id + ' ball valve').concat(fr.map(p => p.id + ' ' + (p.set || A.SET_FR).toFixed(1) + ' bar')).join(' · ');
        const fnames = fl.map(p => p.id).join(', ') + ' ' + (fl.length > 1 ? 'filters' : fl.length ? (fl[0].def.lube ? 'lubricator' : 'filter') : '');
        const what = fl.map(p => p.def.name.replace(/, .*$/, '').replace(/ filter$/, '').toLowerCase()).join(', ');
        const t = head || fnames.trim(), sub = head ? [fl.length ? fnames.trim() : (fr.length ? 'filter-regulator' : ''), hv.length ? 'aim at the valve, press E' : ''].filter(Boolean).join(' · ') : what + (fl.length > 1 ? ' filters' : '');
        scene.label(root, t, sub, top.pos[0] + 0.3, top.pos[1] + 0.42, top.pos[2]);
      }
      for (const p of gr.parts) {
        const pm = mfor(isBad('part', p.id) || isBad('run', id)), mesh = partMesh(p, od, pm);
        root.add(mesh.g);
        if (ghost) continue;
        const name = p.id + ' ' + p.def.name.replace(/, .*$/, '').toLowerCase();
        if (!set.includes(p)) scene.label(root, name, '', p.pos[0], p.pos[1] + 0.32, p.pos[2]);
        if (mesh.live.needle) live.gauges.push({ id: p.id, needle: mesh.live.needle });
        if (p.def.hand) live.valves.push({ id: p.id, handle: mesh.live.handle, name, hit: scene.hit(root, ID, 'av:' + p.id, 0.3, p.pos[0], p.pos[1] + 0.04, p.pos[2], name) });
        if (p.kind === 'pt') scene.hit(root, ID, 'ap:' + p.id, 0.3, p.pos[0], Math.min(p.pos[1] + 0.06, 4), p.pos[2], 'Look at ' + p.id); // (within reach under the car parts plant's high header)
        // (Part 7c) a machine's filter-regulator: a look at the machine's air (its gauge, and on a shift its valve manifold)
        if (p.def.reg && rt && rt.net) { const uid = Object.keys(rt.net.drops).find(u => rt.net.drops[u].fr === p.id), us = uid && rt.users.find(x => x.u.id === uid);
          if (us) scene.hit(root, ID, 'ai:' + uid, 0.22, p.pos[0], p.pos[1] - 0.06, p.pos[2], `Look at the ${us.u.name}'s air (${p.id})`); }
      }
    }
    if (ghost) root.traverse(o => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; o.renderOrder = 2; } });
    scene.scene.add(root);
    return { root, live };
  }

  // ---------- The scene's side ----------
  S3.prototype.buildAir = function () {
    const m = (this.machines || []).find(x => x.line && x.line.air), rt = m && m.line.air;
    if (!rt) return;
    const b = build(this, rt.sys, rt.g, false, null, rt);
    this.airG = b.root; this.airLive = Object.assign(b.live, { rt });
    for (const r of b.live.blocks) this.obstacles.push(r.slice());
  };
  S3.prototype.showAirDraft = function (sys, ctx, bad) {
    this.clearAirDraft();
    const n = A.normSys(sys); if (!n) return;
    const g = A.geom(n, ctx), b = build(this, n, g, true, bad || null);
    this.airDraft = b.root;
    const xs = [RM.x0, RM.x1], zs = [RM.z0, RM.z1];
    for (const id in g.runs) for (const q of g.runs[id].pts) { xs.push(q[0]); zs.push(q[2]); }
    this.airDraftFocus = { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs), ix: null, iz: null };
    if (this.airG) this.airG.visible = false;
  };
  S3.prototype.clearAirDraft = function () {
    if (this.airG) this.airG.visible = true;
    this.airDraftFocus = null;
    if (!this.airDraft) return;
    this.scene.remove(this.airDraft);
    this.airDraft.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    this.airDraft = null;
  };
  // live: compressor lights, switches and fans, gauge needles, valve levers
  S3.prototype.airUpdate = function (dt) {
    const L = this.airLive; if (!L || !L.rt) return;
    const rt = L.rt;
    for (const c of L.comps) {
      const r = rt.read(c.id); if (!r) continue;
      const on = r.state === 'load' || r.state === 'run', idle = r.state === 'unload';
      c.knob.rotation.z = r.mode === 'auto' ? -0.7 : 0;
      c.light.material.color.setHex(r.trip ? 0xff3b30 : on ? 0x33ff77 : idle ? 0xffa000 : 0x1f3a26);
      if ((on || idle) && c.spin) { if (c.axis === 'y') c.spin.rotation.y += dt * 30; else c.spin.rotation.z += dt * 30; }
      c.hit.userData.name = `${c.id}: ${r.mode === 'off' ? 'switched OFF' : r.trip ? 'TRIPPED (it resets when it cools)' : on ? 'AUTO, making air' : idle ? 'AUTO, running unloaded' : 'AUTO, stopped: it starts on low pressure'}. Turn it to ${r.mode === 'auto' ? 'OFF' : 'AUTO'}`;
    }
    for (const gz of L.gauges) { const r = rt.read(gz.id), p = r ? Math.max(0, Math.min(10.5, r.p)) : 0; gz.needle.rotation.z = -(-135 + 27 * p) * Math.PI / 180; }
    // (Part 7b) the compressors' disconnects (UCP-1 keeps the lockout points)
    const UM = P.game ? (P.game.MACHINES || []).find(x => x.kind === 'utility') : null;
    for (const d of L.discs || []) {
      const LP = UM && UM.lotoPts && UM.lotoPts[d.id], off = !!(LP && LP.power === false);
      d.handle.rotation.z = off ? -Math.PI / 2 : 0; d.lock.visible = !!(LP && LP.lock);
      d.hit.userData.name = `${d.id} disconnect: ${LP && LP.lock ? 'OFF, locked by ' + (LP.who || 'you') : off ? 'OFF' : 'ON'}`;
    }
    for (const v of L.valves) {
      const o = rt.valveOpen(v.id);
      v.handle.rotation.y = -(1 - o) * Math.PI / 2; // along the pipe is open, across it is shut
      v.hit.userData.name = `${v.name}: ${o ? 'open' : 'shut'}. ${o ? 'Shut it' : 'Open it'}`;
    }
  };

  // ---------- Presses in the hall ----------
  function press(action) {
    const g = G(), rt = g && g.LINE && g.LINE.air; if (!rt) return;
    const i = action.indexOf(':'), k = action.slice(0, i), id = action.slice(i + 1);
    if (k === 'av') {
      // which machines the valve feeds: the ones that lose (or get back) their air when it moves
      const before = rt.cutOff().map(u => u.id), o = rt.toggleValve(id); if (o === null) return;
      const after = rt.cutOff(), name = u => (u.kind === 'mach' ? 'the ' + u.name : u.id), list = a => (a.length <= 1 ? a[0] || '' : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
      const lost = after.filter(u => !before.includes(u.id)), back = rt.users.map(s => s.u).filter(u => before.includes(u.id) && !after.some(x => x.id === u.id));
      g.toast(o ? `${id} open: air to ${back.length ? list(back.map(name)) : 'the line'} again.`
        : lost.length ? `${id} shut: ${list(lost.map(name))} ${lost.length > 1 ? 'have' : 'has'} no air now. Lock it shut before you work on the pipe past it${lost.some(u => u.kind === 'mach') ? `; ${lost.filter(u => u.kind === 'mach').length > 1 ? 'each machine\'s' : 'the machine\'s'} dump valve vents what is left` : ''}.` : `${id} shut: nothing past it uses air.`, o ? 'ok' : 'warn');
      if (g.scene && g.scene.sfx) g.scene.sfx('valve');
      return;
    }
    // (Part 7b) its disconnect (a lockout point) and a look at it (on a shift: where you repair it)
    const UM = (g.MACHINES || []).find(x => x.kind === 'utility'), SU = P.shiftUI;
    if (k === 'cd') { if (UM && SU) { SU.loto(UM, id); return; } g.toast(`${id}'s disconnect: a lockout point. Lock it out here before you open it up.`); return; }
    if (k === 'ci') {
      const PT = P.faults && P.faults.PARTS && UM && P.faults.PARTS[UM.id];
      if (SU && PT && PT['comp:' + id]) { SU.inspect(UM, 'comp:' + id); return; }
      g.toast(`${id}: ${rt.summary()}.`); return;
    }
    if (k === 'ap') { // the header's transmitter
      const PT = P.faults && P.faults.PARTS && UM && P.faults.PARTS[UM.id];
      if (SU && PT && PT['pt:' + id]) { SU.inspect(UM, 'pt:' + id); return; }
      const x = rt.read(id); g.toast(`${id}: ${x ? x.p.toFixed(1) : '--'} bar.`); return;
    }
    // (Part 7c) a machine's air: on a shift its valve manifold is a part to look at and work on; else what its gauge reads
    if (k === 'ai') {
      const mm = (g.MACHINES || []).find(x => x.st === id && x.kind !== 'utility'), PT = mm && P.faults && P.faults.PARTS && P.faults.PARTS[mm.id];
      if (SU && P.shift && P.shift.active && PT && PT['air:manifold']) { SU.inspect(mm, 'air:manifold'); return; }
      const us = rt.users.find(x => x.u.id === id); if (us) g.toast(`The ${us.u.name}: ${(us.p >= 10 ? us.p.toFixed(1) : us.p.toFixed(2))} bar on its regulator gauge, ${(us.pin >= 10 ? us.pin.toFixed(1) : us.pin.toFixed(2))} bar before it.`);
      return;
    }
    if (k === 'cm') {
      if (UM && SU && SU.tryOut && SU.tryOut(UM, id)) return; // its disconnect is off: the try-out
      const md = rt.compMode(id); if (!md) return;
      g.toast(md === 'off' ? `${id} switched OFF. ${rt.pl.cs.length > 1 ? 'The other compressor has to carry the line now.' : 'Nothing makes air now: watch the receiver pressure fall.'}` : `${id} in AUTO: it starts and stops on its own pressure settings.`, md === 'off' ? 'warn' : 'ok');
    }
  }
  P.airHall = { press };
})(window);
