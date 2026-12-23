/* PLC Factory - step 6, Part 3: your product piping in 3D. Tanks on legs with a sight glass, pumps by kind (base,
 * casing, motor and a Hand-Off-Auto switch on a post), plate heat exchangers (Part 3c: frame, plate pack, tie bars, the
 * ice water up to its mains with the control valve TV-1xx), sanitary tube (low runs on stands, high runs on hangers,
 * insulated runs in a white jacket), valves whose handles show open or shut, gauges whose needles read the live
 * pressure, temperature transmitters with a live display, and ISA tags on labels. Hand valves, the pump switches, the
 * tanks and the ice-water valves work through cb.press('factory', 'pv:HV-101' | 'hoa:P-101' | 'tank:T-101' |
 * 'tv:E-101'), which factoryui.js passes to P.pipeHall.press(). The planner's "See it in 3D" shows a draft as ghosts.
 * Adds buildPipes(), showPipeDraft(), clearPipeDraft(), pipeGoal() and pipeUpdate() to Scene3D.
 */
(function (root) {
  'use strict';
  const P = root.PLCF, K = P.sceneKit, S3 = P.Scene3D, PI = P.PIPE;
  if (!K || !S3 || !PI || !P.FACTORY) return;
  const THREE = K.THREE, at = K.at, mat = K.mat, box = K.box, cyl = K.cyl;
  const F = P.FACTORY, H = F.HALL, ID = 'factory', UP = new THREE.Vector3(0, 1, 0);
  const G = () => P.game;
  const ODOF = s => PI.SIZES[s].id + 0.0033; // sanitary tube: outside diameter = inside + two 1.65 mm walls

  // ---------- Materials (one set; ghosts get see-through blue, or red where the planner's checks say so) ----------
  let M = null;
  function mats() {
    if (M) return M;
    M = { steel: mat(0xc9d1d8, { metalness: 0.75, roughness: 0.28 }), dull: mat(0x9aa4ad, { metalness: 0.6, roughness: 0.42 }), motor: mat(0x4f6f8f, { metalness: 0.3, roughness: 0.5 }),
      iron: mat(0x2b5f9e, { metalness: 0.35, roughness: 0.5 }), base: mat(0x3a4148, { roughness: 0.8 }), yellow: mat(0xe8b800, { roughness: 0.5 }), red: mat(0xc0392b, { roughness: 0.5 }),
      brass: mat(0xb8913a, { metalness: 0.7, roughness: 0.35 }), black: mat(0x1b1f23, { roughness: 0.6 }), rubber: mat(0x2a2522, { roughness: 0.9 }), orange: mat(0xe67e22, { roughness: 0.5 }),
      white: mat(0xf2f4f5, { roughness: 0.6 }), green: mat(0x2e8b57, { roughness: 0.5 }), glass: new THREE.MeshStandardMaterial({ color: 0xd6f0ff, transparent: true, opacity: 0.35, roughness: 0.1 }),
      drink: new THREE.MeshStandardMaterial({ color: 0xf4a259, roughness: 0.4, emissive: 0x3a1c00 }) };
    return M;
  }
  const ghostMat = (c, o) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false });
  let GH = null;
  const ghosts = () => GH || (GH = { ok: ghostMat(0x4da3ff, 0.5), bad: ghostMat(0xff4d4d, 0.6), port: ghostMat(0xffd23f, 0.9) });

  // a straight tube from a to b (world or local points [x, y, z])
  function tube(a, b, r, m, seg) {
    const v = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), L = v.length(); if (L < 1e-4) return null;
    const c = cyl(r, r, L, m, seg || 14); c.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    c.quaternion.setFromUnitVectors(UP, v.normalize()); return c;
  }
  // a frame along a pipe: local +x along the flow, +y up (or sideways on a riser), +z across
  function alongPipe(o, vec) {
    const x = new THREE.Vector3(vec[0], vec[1], vec[2]).normalize();
    let up = Math.abs(x.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : UP.clone();
    const z = new THREE.Vector3().crossVectors(x, up).normalize(); up = new THREE.Vector3().crossVectors(z, x).normalize();
    o.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, up, z)); return o;
  }
  function gaugeFace() {
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
    g.fillStyle = '#f6f7f5'; g.beginPath(); g.arc(64, 64, 62, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#1d2a33'; g.fillStyle = '#1d2a33'; g.textAlign = 'center'; g.font = '700 15px Barlow, sans-serif';
    for (let i = 0; i <= 10; i++) {
      const a = (-135 + 27 * i) * Math.PI / 180, s = Math.sin(a), co = -Math.cos(a);
      g.lineWidth = i % 5 ? 2 : 4; g.beginPath(); g.moveTo(64 + s * 50, 64 + co * 50); g.lineTo(64 + s * 58, 64 + co * 58); g.stroke();
      if (i % 2 === 0) g.fillText(String(i), 64 + s * 38, 69 + co * 38);
    }
    g.fillStyle = '#2e8b57'; g.globalAlpha = 0.5; g.beginPath(); g.arc(64, 64, 56, (-135 + 27 * 1 - 90) * Math.PI / 180, (-135 + 27 * 2.5 - 90) * Math.PI / 180); g.lineTo(64, 64); g.fill(); g.globalAlpha = 1;
    g.font = '700 12px Barlow, sans-serif'; g.fillText('bar', 64, 104);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
  }
  let FACE = null;
  function hoaFace() {
    const c = document.createElement('canvas'); c.width = 128; c.height = 160; const g = c.getContext('2d');
    g.fillStyle = '#c9ced1'; g.fillRect(0, 0, 128, 160); g.fillStyle = '#1d2a33'; g.textAlign = 'center'; g.font = '800 17px Barlow, sans-serif';
    g.fillText('HAND', 26, 40); g.fillText('OFF', 64, 26); g.fillText('AUTO', 102, 40); g.font = '700 14px Barlow, sans-serif'; g.fillText('RUN', 64, 150);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
  }
  let HFACE = null;
  // a temperature transmitter's display (each has its own, redrawn when the reading changes)
  function tempFace() {
    const c = document.createElement('canvas'); c.width = 128; c.height = 64; const g = c.getContext('2d');
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding;
    const draw = txt => { g.fillStyle = '#0e1a12'; g.fillRect(0, 0, 128, 64); g.fillStyle = '#7dff9c'; g.textAlign = 'center'; g.font = '800 38px Barlow, sans-serif'; g.fillText(txt, 64, 46); t.needsUpdate = true; };
    draw('--'); return { tex: t, draw };
  }

  // ---------- Builders ----------
  function tankMesh(e, m, live) {
    const T = PI.TANKS[e.model], r = T.d / 2, g = new THREE.Group(), y0 = 0.4, y1 = 0.45 + T.h;
    for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + i * Math.PI / 2; g.add(at(cyl(0.035, 0.035, y0 + 0.02, m.dull, 10), Math.cos(a) * r * 0.78, (y0 + 0.02) / 2, Math.sin(a) * r * 0.78)); }
    g.add(at(cyl(r, r, y1 - y0, m.steel, 36), 0, (y0 + y1) / 2, 0));
    const top = new THREE.Mesh(new THREE.SphereGeometry(r, 36, 12, 0, Math.PI * 2, 0, Math.PI / 2), m.steel); top.scale.y = 0.22; top.castShadow = true; g.add(at(top, 0, y1, 0));
    g.add(at(cyl(r, 0.09, 0.16, m.steel, 36), 0, y0 - 0.08, 0));
    // the outlet on the side at the bottom, the top inlet, a manway and a vent
    const out = PI.portsLocal(e).out, inn = PI.portsLocal(e).in;
    const o1 = tube([r - 0.02, out[1], 0], [out[0], out[1], 0], 0.026, m.steel); if (o1) g.add(o1);
    const i1 = tube([0, y1 + r * 0.2, 0], [0, inn[1], 0], 0.026, m.steel); if (i1) g.add(i1);
    g.add(at(cyl(0.2, 0.2, 0.07, m.steel, 24), r * 0.42, y1 + r * 0.17, r * 0.15));
    g.add(at(cyl(0.02, 0.02, 0.22, m.steel, 10), -r * 0.45, y1 + r * 0.2, -r * 0.2)); g.add(at(cyl(0.06, 0.06, 0.03, m.steel, 14), -r * 0.45, y1 + r * 0.2 + 0.12, -r * 0.2));
    // level switches and the radar level transmitter
    const op = e.opts || {};
    if (op.lsl) g.add(at(box(0.1, 0.05, 0.05, m.dull), -r - 0.04, 0.45 + T.h * 0.1, 0));
    if (op.lsh) g.add(at(box(0.1, 0.05, 0.05, m.dull), -r - 0.04, 0.45 + T.h * 0.92, 0));
    if (op.lt) { g.add(at(cyl(0.05, 0.05, 0.12, m.white, 14), 0, y1 + r * 0.22 + 0.06, -r * 0.45)); g.add(at(cyl(0.07, 0.03, 0.08, m.dull, 14), 0, y1 + r * 0.22 + 0.16, -r * 0.45)); }
    // a sight glass on the operator side, with the drink in it
    const sg = new THREE.Group(); at(sg, 0, 0, r + 0.05); g.add(sg);
    sg.add(at(cyl(0.018, 0.018, T.h - 0.05, m.glass, 10), 0, 0.45 + (T.h - 0.05) / 2 + 0.03, 0));
    [0.47, y1 - 0.02].forEach(y => sg.add(tube([0, y, -0.05], [0, y, 0], 0.012, m.steel)));
    let col = null;
    if (live) { col = cyl(0.013, 0.013, 1, m.drink, 10); sg.add(col); }
    return { g, col, h: T.h };
  }
  // pump bodies by kind; local frame: suction at -x, motor toward +x, operator side +z
  function pumpMesh(e, m) {
    const d = PI.PUMPS[e.model], g = new THREE.Group(), b = PI.PUMP_BOX, k = d.kind, Y = 0.32, su = PI.portsLocal(e).suction, di = PI.portsLocal(e).discharge;
    g.add(at(box(b[1] - b[0], 0.06, b[3] - b[2], m.base), (b[0] + b[1]) / 2, 0.03, 0));
    const along = (r, x0, x1, mm, y, seg) => { const c = cyl(r, r, x1 - x0, mm, seg || 22); c.rotation.z = Math.PI / 2; return at(c, (x0 + x1) / 2, y === undefined ? Y : y, 0); };
    const spin = new THREE.Group(); // turns when the pump runs (the coupling or the fan)
    let cas = [-0.42, Y, 0];
    const motor = (x0, x1, r, mm) => { g.add(along(r, x0, x1, mm || m.motor)); g.add(along(r * 0.92, x1, x1 + 0.06, m.black)); for (const x of [x0 + 0.08, x1 - 0.08]) g.add(at(box(0.06, Y - r + 0.02, r * 1.4, m.base), x, (Y - r + 0.06) / 2 + 0.03, 0)); at(spin, x1 + 0.065, Y, 0); spin.add(at(box(0.012, r * 1.6, 0.03, m.dull), 0, 0, 0)); g.add(spin); };
    if (k === 'centrifugal') {
      const big = e.model === 'sc40' ? 1.15 : e.model === 'sc07' ? 0.85 : 1;
      g.add(along(0.17 * big, -0.48, -0.36, m.steel, Y, 30)); motor(-0.34, 0.46, 0.14 * big, m.steel);
    } else if (k === 'multistage') {
      g.add(along(0.1, -0.55, -0.08, m.iron)); for (let x = -0.5; x < -0.1; x += 0.08) g.add(along(0.115, x, x + 0.02, m.iron));
      motor(-0.06, 0.48, 0.14, m.iron); cas = [-0.5, Y, 0];
    } else if (k === 'submersible') {
      g.add(along(0.05, -0.58, 0.5, m.steel, 0.2)); [-0.4, 0.3].forEach(x => g.add(at(box(0.06, 0.12, 0.14, m.base), x, 0.09, 0)));
      g.add(tube([0.5, 0.2, 0], [0.66, 0.5, 0.3], 0.008, m.black)); cas = [-0.55, 0.2, 0];
    } else if (k === 'gear' || k === 'lobe' || k === 'metering') {
      const hd = k === 'lobe' ? m.steel : k === 'metering' ? m.white : m.iron, s = k === 'metering' ? 0.6 : 1;
      g.add(at(box(0.2 * s, 0.24 * s, 0.22 * s, hd), -0.45, Y, 0)); if (k === 'lobe') g.add(along(0.11, -0.56, -0.34, m.steel, Y, 24));
      g.add(at(box(0.18, 0.2, 0.2, k === 'lobe' ? m.dull : m.orange), -0.24, Y, 0)); motor(-0.14, k === 'metering' ? 0.2 : 0.44, k === 'metering' ? 0.08 : 0.13);
      cas = [-0.45, Y, 0];
    } else if (k === 'pc') {
      g.add(at(box(0.2, 0.22, 0.2, m.steel), -0.5, Y, 0)); g.add(along(0.07, -0.4, -0.1, m.rubber)); g.add(at(box(0.18, 0.22, 0.22, m.dull), 0, Y, 0)); motor(0.09, 0.5, 0.12); cas = [-0.5, Y, 0];
    } else if (k === 'aodd') {
      [-0.52, -0.22].forEach(x => { const c = cyl(0.14, 0.14, 0.07, m.steel, 28); c.rotation.z = Math.PI / 2; g.add(at(c, x, 0.36, 0)); });
      g.add(at(box(0.24, 0.16, 0.12, m.dull), -0.37, 0.36, 0)); g.add(along(0.03, -0.6, -0.14, m.steel, 0.16)); g.add(along(0.03, -0.6, -0.14, m.steel, 0.56));
      g.add(tube([-0.6, 0.16, 0], [-0.6, Y, 0], 0.03, m.steel)); g.add(tube([-0.3, 0.56, 0], [-0.3, 0.62, 0], 0.03, m.steel));
      // the air filter-regulator and its hose
      g.add(at(box(0.04, 0.7, 0.04, m.base), 0.25, 0.38, -0.12)); g.add(at(cyl(0.035, 0.035, 0.12, m.dull, 12), 0.25, 0.78, -0.08)); g.add(at(cyl(0.03, 0.03, 0.02, m.white, 14), 0.25, 0.86, -0.04));
      g.add(tube([0.25, 0.72, -0.08], [-0.37, 0.46, 0], 0.01, m.black)); cas = null;
    }
    // the casing to its ports (suction in the end, discharge up and over)
    if (cas) {
      const s1 = tube([su[0], su[1], 0], [cas[0] - 0.06, su[1], 0], 0.026, m.steel); if (s1) g.add(s1);
      const d1 = tube([cas[0], cas[1] + 0.12, 0], [cas[0], di[1], 0], 0.024, m.steel), d2 = tube([cas[0], di[1], 0], [di[0], di[1], 0], 0.024, m.steel);
      if (d1) g.add(d1); if (d2) g.add(d2); g.add(at(new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 8), m.steel), cas[0], di[1], 0));
    }
    // the Hand-Off-Auto station on its post
    const hp = PI.HOA_AT, st = new THREE.Group(); at(st, hp[0], 0, hp[2]); g.add(st);
    st.add(at(box(0.05, hp[1] - 0.09, 0.05, m.dull), 0, (hp[1] - 0.09) / 2, -0.02));
    st.add(at(box(0.14, 0.18, 0.08, m.dull), 0, hp[1], 0));
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.13, 0.17), new THREE.MeshBasicMaterial({ map: HFACE || (HFACE = hoaFace()) })); st.add(at(face, 0, hp[1], 0.041));
    const knob = new THREE.Group(); at(knob, 0, hp[1] + 0.015, 0.045); knob.add(at(box(0.016, 0.05, 0.02, m.black), 0, 0, 0.01)); knob.add(at(cyl(0.022, 0.022, 0.012, m.black, 14), 0, 0, 0.004)); knob.children[1].rotation.x = Math.PI / 2; st.add(knob);
    const light = new THREE.Mesh(new THREE.SphereGeometry(0.012, 10, 8), new THREE.MeshBasicMaterial({ color: 0x1f3a26 })); st.add(at(light, 0, hp[1] - 0.06, 0.045));
    // (Step 6 Part 7b) its starter's lockable disconnect on the same post, under the switch (not on an air-operated pump)
    let disc = null;
    if (d.fam !== 'aodd' && !m.__ghost) {
      const dy = hp[1] - 0.3; st.add(at(box(0.15, 0.2, 0.1, m.dull), 0, dy, 0.01));
      const handle = new THREE.Group(); at(handle, 0, dy, 0.065); handle.add(at(box(0.03, 0.13, 0.03, new THREE.MeshStandardMaterial({ color: 0xd42020, roughness: 0.5 })), 0, 0, 0)); st.add(handle);
      const lock = new THREE.Group(); at(lock, 0.05, dy - 0.07, 0.08); lock.add(box(0.05, 0.06, 0.025, new THREE.MeshStandardMaterial({ color: 0xd42020 }))); lock.add(at(box(0.06, 0.08, 0.004, new THREE.MeshBasicMaterial({ color: 0xffffff })), 0, -0.08, 0.015)); lock.visible = false; st.add(lock);
      disc = { handle, lock };
    }
    return { g, knob, light, spin, disc };
  }
  // a plate heat exchanger; local frame: the fixed plate with all four connections at -x, the plate pack, the pressure
  // plate and the support column toward +x; the drink's connections at -z, the ice water's at +z (it goes in at the
  // bottom on a spool and up past the control valve, and comes out at the top: counterflow to the drink)
  function hxMesh(e, m) {
    const d = PI.HX[e.model], L = d.L, W0 = PI.HX_WATER, g = new THREE.Group(), fr = m.iron;
    const along = (r, x0, x1, mm, y, z, seg) => { const c = cyl(r, r, Math.abs(x1 - x0), mm, seg || 14); c.rotation.z = Math.PI / 2; return at(c, (x0 + x1) / 2, y, z); };
    g.add(at(box(0.07, 1.12, 0.52, fr), -L / 2 - 0.065, 0.66, 0));                       // the fixed plate
    g.add(at(box(0.3, 0.04, 0.6, fr), -L / 2 - 0.065, 0.02, 0));                         // its foot
    g.add(at(box(0.06, 1.06, 0.5, fr), L / 2 - 0.03, 0.65, 0));                          // the pressure plate
    g.add(at(box(0.06, 1.3, 0.08, fr), L / 2 + 0.09, 0.65, 0)); g.add(at(box(0.2, 0.04, 0.24, fr), L / 2 + 0.09, 0.02, 0)); // support column
    g.add(at(box(L + 0.22, 0.06, 0.05, m.dull), 0.02, 1.25, 0)); g.add(at(box(L + 0.22, 0.03, 0.04, m.dull), 0.02, 0.12, 0)); // carrying and guide bars
    // the plate pack: corrugated stainless plates with their gaskets between
    const x0 = -L / 2, x1 = L / 2 - 0.06;
    g.add(at(box(x1 - x0, 0.9, 0.38, m.black), (x0 + x1) / 2, 0.64, 0));
    const n = Math.max(6, Math.round((x1 - x0) / 0.024));
    for (let i = 0; i < n; i++) g.add(at(box(0.012, 0.94, 0.4, m.steel), x0 + (i + 0.5) * (x1 - x0) / n, 0.64, 0));
    // the tie bars that clamp the pack, with their nuts
    for (const [y, z] of [[0.22, 0.235], [0.22, -0.235], [1.06, 0.235], [1.06, -0.235]]) {
      g.add(along(0.012, -L / 2 - 0.13, L / 2 + 0.05, m.dull, y, z, 8));
      for (const x of [-L / 2 - 0.115, L / 2 + 0.015]) g.add(at(box(0.03, 0.04, 0.04, m.dull), x, y, z));
    }
    // the connections on the fixed plate: drink in at the top, out at the bottom on its spool; ice water in at the bottom
    // on its spool, out at the top; both ice-water lines rise to the mains, insulated, the supply through TV-1xx
    const face = -L / 2 - 0.1, r = 0.024, ri = 0.045, xT = -L / 2 - W0.x1, xB = -L / 2 - W0.x0, top = W0.top;
    const stub = (xa, y, z) => { g.add(along(r, face, xa, m.steel, y, z)); g.add(along(r * 1.6, face - 0.01, face - 0.05, m.steel, y, z)); };
    stub(xT, W0.y1, -W0.z); stub(xB, W0.y0, -W0.z);
    stub(xT, W0.y1, W0.z); stub(xB, W0.y0, W0.z);
    const tvp = PI.tvAt(d);
    const riser = (x, y0) => {
      g.add(at(new THREE.Mesh(new THREE.SphereGeometry(ri, 12, 8), m.white), x, y0, W0.z));
      const a = tube([x, y0, W0.z], [x, top, W0.z], ri, m.white); if (a) g.add(a);
    };
    riser(xT, W0.y1); riser(xB, W0.y0);
    // TV-1xx on the supply riser: the valve body, a yoke and a diaphragm actuator out toward the aisle, its positioner,
    // and a pointer on a scale that shows how far it is open
    const tv = new THREE.Group(); at(tv, tvp[0], tvp[1], tvp[2]); g.add(tv);
    tv.add(at(cyl(0.055, 0.055, 0.16, m.steel, 16), 0, 0, 0));
    tv.add(along(0.012, -0.03, -0.17, m.dull, 0, 0, 8)); tv.add(at(box(0.04, 0.1, 0.1, m.dull), -0.12, 0, 0));
    const dia = cyl(0.11, 0.11, 0.06, m.steel, 24); dia.rotation.z = Math.PI / 2; tv.add(at(dia, -0.21, 0, 0));
    tv.add(at(box(0.05, 0.07, 0.05, m.black), -0.12, 0.09, -0.04));
    tv.add(at(box(0.005, 0.14, 0.03, m.white), -0.145, 0, 0.065));
    const ptr = at(box(0.012, 0.01, 0.01, m.red), -0.152, -0.06, 0.065); tv.add(ptr);
    return { g, ptr, mains: [[xT, top, W0.z], [xB, top, W0.z]] };
  }
  // a valve, inline part or instrument at its spot on the pipe
  function partMesh(p, od, m) {
    const d = p.def, g = new THREE.Group(), R = od / 2, live = {};
    const body = (r, L, mm) => { const c = cyl(r, r, L, mm || m.steel, 18); c.rotation.z = Math.PI / 2; g.add(c); return c; };
    const up = (h, r, mm, y0) => g.add(at(cyl(r, r, h, mm || m.steel, 12), 0, (y0 || 0) + h / 2, 0));
    if (d.cat === 'instr') {
      up(0.07, 0.012, m.steel, R);
      if (d.reads === 'p' && p.kind !== 'ps') {
        if (p.kind === 'pt') { up(0.11, 0.032, m.steel, R + 0.07); g.add(at(box(0.04, 0.03, 0.005, m.black), 0, R + 0.16, 0.033)); }
        else {
          up(0.012, 0.03, m.steel, R + 0.07); // the diaphragm seal (or the socket of a plain gauge)
          const gz = new THREE.Group(); at(gz, 0, R + 0.15, 0); g.add(gz);
          const cs = cyl(0.055, 0.055, 0.035, m.dull, 24); cs.rotation.x = Math.PI / 2; gz.add(cs);
          const faceM = new THREE.MeshBasicMaterial({ map: FACE || (FACE = gaugeFace()) });
          [1, -1].forEach(sd => {
            const f = new THREE.Mesh(new THREE.CircleGeometry(0.05, 24), faceM); if (sd < 0) f.rotation.y = Math.PI; gz.add(at(f, 0, 0, sd * 0.0181));
            const n = new THREE.Group(); at(n, 0, 0, sd * 0.0195); n.add(at(box(0.004, 0.04, 0.002, m.red), 0, 0.016, 0)); if (sd < 0) n.rotation.y = Math.PI; gz.add(n);
            (live.needles = live.needles || []).push({ n, sd });
          });
        }
      } else if (d.reads === 'dp') { g.add(at(box(0.12, 0.09, 0.07, m.dull), 0, R + 0.12, 0)); g.add(tube([0.04, R + 0.07, 0], [0.12, R, 0], 0.006, m.steel)); }
      else if (d.reads === 't') {
        up(0.03, 0.035, m.dull, R + 0.07); g.add(at(box(0.08, 0.07, 0.06, m.dull), 0, R + 0.135, 0));
        if (!m.__ghost) {
          const face = tempFace(), fm = new THREE.MeshBasicMaterial({ map: face.tex });
          [1, -1].forEach(sd => { const f = new THREE.Mesh(new THREE.PlaneGeometry(0.066, 0.033), fm); if (sd < 0) f.rotation.y = Math.PI; g.add(at(f, 0, R + 0.14, sd * 0.0305)); });
          live.disp = face;
        }
      }
      else { g.add(at(box(0.06, 0.06, 0.06, d.san ? m.steel : m.dull), 0, R + 0.1, 0)); }
      return { g, live };
    }
    if (d.cat === 'inline') {
      if (p.kind === 'filter') { body(R * 1.2, 0.16); g.add(at(cyl(0.07, 0.07, 0.42, m.steel, 22), 0, -0.24, 0)); }
      else if (p.kind === 'strainer') { body(R * 1.7, 0.22); g.add(at(cyl(R * 1.5, R * 1.5, 0.12, m.steel, 18), 0.03, -R - 0.06, 0)); }
      else if (p.kind === 'mag') { body(R * 1.3, 0.2, m.steel); [-0.1, 0.1].forEach(x => { const c = cyl(R * 1.9, R * 1.9, 0.02, m.steel, 22); c.rotation.z = Math.PI / 2; g.add(at(c, x, 0, 0)); }); g.add(at(box(0.1, 0.07, 0.09, m.iron), 0, R * 1.3 + 0.08, 0)); }
      else { g.add(at(box(0.44, 0.08, 0.1, m.dull), 0, -R - 0.1, 0)); g.add(at(box(0.12, 0.1, 0.1, m.iron), 0, R + 0.08, 0)); body(R * 1.2, 0.5); }
      return { g, live };
    }
    // valves
    if (p.kind === 'solenoid') { g.add(at(box(0.09, R * 2.2, R * 2.2, m.brass), 0, 0, 0)); g.add(at(box(0.05, 0.07, 0.05, m.black), 0, R * 1.1 + 0.04, 0)); return { g, live }; }
    if (d.auto) {
      body(R * 1.25, 0.1); up(0.04, 0.012, m.steel, R * 1.25);
      if (p.kind === 'control') { g.add(at(cyl(0.11, 0.11, 0.05, m.steel, 24), 0, R * 1.25 + 0.14, 0)); g.add(at(box(0.06, 0.08, 0.05, m.black), 0.08, R * 1.25 + 0.06, 0)); }
      else { up(0.2, 0.045, m.steel, R * 1.25 + 0.04); g.add(at(new THREE.Mesh(new THREE.SphereGeometry(0.045, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), m.green), 0, R * 1.25 + 0.24, 0)); }
      if (p.kind === 'mixproof') { const c = tube([0, -R, 0], [0, -R - 0.12, 0], 0.012, m.steel); if (c) g.add(c); }
      return { g, live };
    }
    if (d.check || d.relief) {
      body(R * 1.35, d.relief ? 0.1 : 0.14);
      const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.05, 10), m.yellow); arrow.rotation.z = -Math.PI / 2 * (p.dir === -1 ? -1 : 1); g.add(at(arrow, 0, 0, R * 1.35 + 0.004));
      if (d.relief) { up(0.16, 0.035, m.steel, R * 1.35); g.add(at(cyl(0.04, 0.04, 0.03, m.yellow, 14), 0, R * 1.35 + 0.17, 0)); }
      return { g, live };
    }
    // hand valves: the handle shows open (along the pipe) or shut (across it)
    if (p.kind === 'bfly') { const c = cyl(R * 1.6, R * 1.6, 0.05, m.steel, 22); c.rotation.z = Math.PI / 2; g.add(c); }
    else if (p.kind === 'ball') { g.add(new THREE.Mesh(new THREE.SphereGeometry(R * 1.5, 16, 12), m.steel)); body(R * 1.15, 0.16, m.dull); }
    else { body(R * 1.4, 0.13, m.dull); up(0.12, R * 0.9, m.dull, R * 0.8); }
    const turns = p.kind === 'gate' || p.kind === 'globe';
    up(0.05, 0.008, m.dull, R * 1.4);
    const hd = new THREE.Group(); at(hd, 0, turns ? R * 0.8 + 0.16 : R * 1.6 + 0.05, 0); g.add(hd);
    if (turns) { const w = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.008, 8, 20), m.red); w.rotation.x = Math.PI / 2; hd.add(w); hd.add(at(box(0.12, 0.008, 0.008, m.red), 0, 0, 0)); }
    else hd.add(at(box(0.2, 0.016, 0.03, p.kind === 'ball' ? m.red : m.yellow), 0.08, 0, 0));
    live.handle = hd; live.turns = turns;
    return { g, live };
  }

  // The whole system: sys and its geometry g (piping.js), the live runtime (or null), and for a ghost what is bad
  function build(scene, sys, g, rt, ghost, bad) {
    const root = new THREE.Group(); root.name = ghost ? 'pipe-draft' : 'pipes';
    const base = mats(), gm = ghost ? ghosts() : null, live = { gauges: [], valves: [], hoas: [], tanks: [], pumps: [], hits: [], tvs: [], temps: [], discs: [] };
    const mfor = isBad => !ghost ? base : new Proxy(base, { get: (o, k) => k === '__ghost' ? true : isBad ? gm.bad : gm.ok });
    const isBad = (k, id) => !!(bad && bad[k] && bad[k][id]);
    for (const e of sys.eq) {
      const m = mfor(isBad('eq', e.id)), grp = new THREE.Group(); at(grp, e.x, 0, e.z); grp.rotation.y = -(e.rot || 0) * Math.PI / 2; root.add(grp);
      if (e.kind === 'tank') {
        const t = tankMesh(e, m, !ghost); grp.add(t.g);
        if (!ghost) {
          live.tanks.push({ id: e.id, col: t.col, h: t.h });
          scene.titleLabel(root, e.id + ' ' + PI.TANKS[e.model].name.toLowerCase(), 'aim at it and press E for its level', e.x, 0.45 + t.h + 0.75, e.z);
          live.hits.push(scene.hit(root, ID, 'tank:' + e.id, PI.TANKS[e.model].d * 0.85, e.x, 1.0, e.z, e.id + ' product tank'));
        }
      } else if (e.kind === 'pump') {
        const pm = pumpMesh(e, m); grp.add(pm.g);
        if (!ghost) {
          const hp = PI.local(e, PI.HOA_AT), lb = PI.local(e, [0, 1.25, 0]);
          live.hoas.push({ id: e.id, knob: pm.knob, light: pm.light, hit: scene.hit(root, ID, 'hoa:' + e.id, 0.26, hp[0], hp[1], hp[2], e.id + ' Hand-Off-Auto switch') });
          // (Part 7b) its starter's disconnect (a lockout point), and the pump itself to look at on a shift
          if (pm.disc) {
            const dp = PI.local(e, [PI.HOA_AT[0], PI.HOA_AT[1] - 0.3, PI.HOA_AT[2] + 0.06]), cp = PI.local(e, [-0.25, 0.4, 0]);
            live.discs.push({ id: e.id, handle: pm.disc.handle, lock: pm.disc.lock, hit: scene.hit(root, ID, 'pd:' + e.id, 0.2, dp[0], dp[1], dp[2], e.id + ' starter disconnect') });
            scene.hit(root, ID, 'pi:' + e.id, 0.45, cp[0], cp[1], cp[2], 'Look at ' + e.id);
          }
          live.pumps.push({ id: e.id, spin: pm.spin });
          scene.titleLabel(root, e.id + ' ' + PI.PUMP_KINDS[PI.PUMPS[e.model].kind].toLowerCase() + ' pump', PI.PUMPS[e.model].name.split(' ').pop() + ', ' + PI.PUMPS[e.model].spec, lb[0], lb[1], lb[2]);
        }
      } else if (e.kind === 'hx') {
        const hm = hxMesh(e, m), num = e.id.slice(2), d = PI.HX[e.model]; grp.add(hm.g);
        if (!ghost) {
          const tvp = PI.local(e, PI.tvAt(d)), lb = PI.local(e, [0, 1.7, 0]);
          live.tvs.push({ id: e.id, tag: 'TV-' + num, ptr: hm.ptr, hit: scene.hit(root, ID, 'tv:' + e.id, 0.3, tvp[0], tvp[1], tvp[2], 'TV-' + num + ' ice-water valve') });
          // (Part 7b) its positioner, to look at on a shift
          scene.hit(root, ID, 'vi:' + e.id, 0.18, tvp[0], tvp[1] + 0.2, tvp[2], 'Look at TV-' + num + "'s positioner");
          scene.titleLabel(root, e.id + ' plate heat exchanger', d.name.split(' ').pop() + ', ' + d.spec + ': ice water cools the drink', lb[0], lb[1], lb[2]);
          scene.label(root, 'TV-' + num + ' ice-water valve', 'aim at it and press E to open it 10% more', tvp[0], tvp[1] + 0.34, tvp[2]);
          // the ice-water mains, overhead from the top of the two risers to the nearest wall (from the chiller plant)
          const [dx, dz] = PI.turn(e.rot || 0, 0, 1);
          hm.mains.forEach((l, i) => {
            const a = PI.local(e, l), b = dx ? [dx > 0 ? H.x1 - 0.12 : H.x0 + 0.12, a[1], a[2]] : [a[0], a[1], dz > 0 ? H.z1 - 0.12 : H.z0 + 0.12];
            root.add(at(new THREE.Mesh(new THREE.SphereGeometry(0.046, 12, 8), base.white), ...a));
            const t = tube(a, b, 0.045, base.white); if (t) root.add(t);
            if (!i) scene.label(root, 'Ice-water mains', `from the chiller plant: ${PI.fC(PI.HEAT.ice).replace('.0 ', ' ')} in, back warmer`, (a[0] + b[0]) / 2, a[1] + 0.3, (a[2] + b[2]) / 2);
          });
        }
      } else {
        grp.add(at(box(0.6, 0.012, 0.6, m.black), 0, 0.006, 0));
        const f = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.05, 0.25, 16, 1, true), m.steel); grp.add(at(f, 0, 0.23, 0));
        if (!ghost) scene.label(root, e.id + ' floor drain', 'whatever goes down it is thrown away', e.x, 0.9, e.z);
      }
    }
    for (const id of Object.keys(g.runs)) {
      const gr = g.runs[id]; if (!gr.pts || gr.pts.length < 2) continue;
      const r = gr.r, od = ODOF(r.size), m = mfor(isBad('run', id)), rad = r.ins ? od / 2 + 0.025 : od / 2, skin = r.ins ? m.white : m.steel; // insulated: a white jacket
      for (let i = 1; i < gr.pts.length; i++) { const t = tube(gr.pts[i - 1], gr.pts[i], rad, skin); if (t) root.add(t); }
      for (let i = 1; i < gr.pts.length - 1; i++) root.add(at(new THREE.Mesh(new THREE.SphereGeometry(rad * 1.15, 12, 8), skin), ...gr.pts[i]));
      // supports: stands under low runs, hanger rods over high ones
      for (let i = 1; i < gr.pts.length; i++) {
        const a = gr.pts[i - 1], b = gr.pts[i]; if (Math.abs(a[1] - b[1]) > 1e-6) continue;
        const L = Math.hypot(b[0] - a[0], b[2] - a[2]), n = Math.max(1, Math.round(L / (r.h === 'high' ? 3 : 2)));
        for (let k = 0; k <= n; k++) {
          if ((k === 0 || k === n) && L > 0.6 && n > 1 && (k === 0 ? i === 1 : i === gr.pts.length - 1)) continue;
          const t = n ? (k + 0.5) / (n + 1) : 0.5, x = a[0] + (b[0] - a[0]) * t, z = a[2] + (b[2] - a[2]) * t;
          if (r.h === 'high') root.add(at(cyl(0.008, 0.008, H.h - 0.5 - a[1], m.dull, 6), x, (H.h - 0.5 + a[1]) / 2, z));
          else { root.add(at(box(0.04, a[1] - od / 2, 0.04, m.dull), x, (a[1] - od / 2) / 2, z)); root.add(at(box(0.12, 0.01, 0.12, m.dull), x, 0.005, z)); }
        }
      }
      if (!ghost) {
        let best = null, bl = -1; for (let i = 1; i < gr.pts.length; i++) { const a = gr.pts[i - 1], b = gr.pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); if (l > bl) { bl = l; best = [a, b]; } }
        if (best) scene.label(root, id + ' product line', PI.SIZES[r.size].name + ' sanitary tube' + (r.h === 'high' ? ', overhead' : '') + (r.ins ? ', insulated' : ''), (best[0][0] + best[1][0]) / 2, (best[0][1] + best[1][1]) / 2 + 0.22, (best[0][2] + best[1][2]) / 2);
      }
      for (const p of gr.parts) {
        const pm = mfor(isBad('part', p.id) || isBad('run', id)), mesh = partMesh(p, od, pm);
        at(mesh.g, ...p.pos); alongPipe(mesh.g, p.vec); root.add(mesh.g);
        if (ghost) continue;
        const name = p.id + ' ' + p.def.name.replace(/ \(.*\)$/, '').toLowerCase();
        scene.label(root, name, p.def.reads === 'p' ? 'reads the pressure here' : p.def.reads === 't' ? 'reads the drink\'s temperature here' : p.def.hand ? 'a hand valve: aim at it and press E' : '', p.pos[0], p.pos[1] + 0.3, p.pos[2]);
        if (mesh.live.needles) live.gauges.push({ id: p.id, needles: mesh.live.needles });
        if (mesh.live.disp) { live.temps.push({ id: p.id, disp: mesh.live.disp, last: '' }); scene.hit(root, ID, 'ti:' + p.id, 0.22, p.pos[0], p.pos[1] + 0.12, p.pos[2], 'Look at ' + p.id); } // (Part 7b) on a shift
        if (p.def.hand) live.valves.push({ id: p.id, handle: mesh.live.handle, turns: mesh.live.turns, name, hit: scene.hit(root, ID, 'pv:' + p.id, 0.3, p.pos[0], p.pos[1] + 0.05, p.pos[2], name) });
      }
    }
    // the filler's product inlet: a short stub with a clamp, where your pipe joins the machine
    if (g.ports && g.ports['filler.in'] && !ghost) {
      const fi = g.ports['filler.in'];
      root.add(at(new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 8), base.steel), ...fi));
    }
    if (ghost) root.traverse(o => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; o.renderOrder = 2; } });
    scene.scene.add(root);
    return { root, live };
  }

  // ---------- The scene's side ----------
  // The system in service, built with the hall (factoryhall.js calls this from buildFactory once the line is in)
  S3.prototype.buildPipes = function () {
    const m = (this.machines || []).find(x => x.line && x.line.product), rt = m && m.line.product;
    if (!rt) return;
    const b = build(this, rt.sys, rt.g, rt, false, null);
    this.pipeG = b.root; this.pipeLive = Object.assign(b.live, { rt });
    for (const r of rt.g.blocks) this.obstacles.push(r.slice());
  };
  S3.prototype.showPipeDraft = function (sys, ctx, bad) {
    this.clearPipeDraft();
    const n = PI.normSys(sys); if (!n) return;
    const g = PI.geom(n, ctx), b = build(this, n, g, null, true, bad || null);
    this.pipeDraft = b.root;
    // what the peek frames: every tank, pump and pipe, and the filler's inlet
    const xs = [], zs = [];
    for (const e of n.eq) { const r = PI.footprint(e); xs.push(r[0], r[1]); zs.push(r[2], r[3]); }
    for (const id in g.runs) for (const q of g.runs[id].pts) { xs.push(q[0]); zs.push(q[2]); }
    const fin = ctx && ctx.filler;
    if (fin) { xs.push(fin.x); zs.push(fin.z); }
    this.pipeDraftFocus = n.eq.length && xs.length ? { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs), ix: fin ? fin.x : null, iz: fin ? fin.z : null } : null;
    if (this.pipeG) this.pipeG.visible = false;
    // where the drink goes in: a yellow marker on the filler's inlet
    const fi = PI.portAt(n, ctx, { eq: 'filler', port: 'in' });
    if (fi) this.pipeDraft.add(at(new THREE.Mesh(new THREE.SphereGeometry(0.09, 14, 10), ghosts().port), ...fi));
  };
  S3.prototype.clearPipeDraft = function () {
    if (this.pipeG) this.pipeG.visible = true;
    this.pipeDraftFocus = null;
    if (!this.pipeDraft) return;
    this.scene.remove(this.pipeDraft);
    this.pipeDraft.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    this.pipeDraft = null;
  };
  // the overview framed on your piping (from its side of the filler, three-quarter on), else on a box of the plan [x, z, w, h]
  S3.prototype.pipeGoal = function (v, f) {
    const a = this.camera.aspect || 1;
    if (f) {
      const cx = (f.x0 + f.x1) / 2, cz = (f.z0 + f.z1) / 2, size = Math.max(4, f.x1 - f.x0 + 2, f.z1 - f.z0 + 2);
      const dx = f.ix === null ? 0 : cx - f.ix, dz = f.iz === null ? 0 : cz - f.iz;
      const theta = Math.hypot(dx, dz) > 0.8 ? Math.atan2(dx, dz) + 0.6 : 0.35;
      return { theta, phi: 0.95, radius: Math.min(40, Math.max(8, size * 1.3 / Math.min(1, a))), target: new THREE.Vector3(cx, 1.2, cz) };
    }
    const w = v[2], h = v[3];
    return { theta: 0.35, phi: 0.82, radius: Math.min(50, Math.max(9, Math.max(w / Math.max(1, a), h) * 1.05)), target: new THREE.Vector3(v[0] + w / 2, 0.8, v[1] + h / 2) };
  };
  // live: gauge needles, valve handles, the pump switches and run lights, the level in each sight glass
  S3.prototype.pipeUpdate = function (dt) {
    const L = this.pipeLive; if (!L || !L.rt) return;
    const rt = L.rt;
    for (const gz of L.gauges) { const r = rt.read(gz.id), p = r ? Math.max(0, Math.min(10.5, r.p)) : 0, a = -(-135 + 27 * p) * Math.PI / 180; for (const nd of gz.needles) nd.n.rotation.z = nd.sd > 0 ? a : -a; }
    for (const v of L.valves) {
      const o = rt.valveOpen(v.id);
      if (v.turns) v.handle.rotation.y = o * Math.PI * 3; // a handwheel: turns as it opens
      else v.handle.rotation.y = -(1 - o) * Math.PI / 2;  // a lever: along the pipe is open, across it is shut
      v.hit.userData.name = `${v.name}: ${o > 0.999 ? 'open' : o <= 0.001 ? 'shut' : Math.round(o * 100) + '% open'}. ${o > 0.001 ? 'Shut it' : 'Open it'}`;
    }
    // (Part 7b) the starters' disconnects: their handle and your lock (UCP-1 keeps the lockout points)
    const UM = P.game && P.game.byId ? P.game.byId(P.UTIL ? P.UTIL.ID : 'u1') : null;
    for (const d of L.discs || []) {
      const LP = UM && UM.lotoPts && UM.lotoPts[d.id], off = !!(LP && LP.power === false);
      d.handle.rotation.z = off ? -Math.PI / 2 : 0; d.lock.visible = !!(LP && LP.lock);
      d.hit.userData.name = `${d.id} starter disconnect: ${LP && LP.lock ? 'OFF, locked by ' + (LP.who || 'you') : off ? 'OFF' : 'ON'}`;
    }
    for (const h of L.hoas) {
      const md = rt.hoa[h.id], trip = rt.tripped[h.id], run = !!(rt.motor && rt.motor[h.id] !== undefined ? rt.motor[h.id] : rt.st.run[h.id]);
      h.knob.rotation.z = md === 'hand' ? 0.7 : md === 'auto' ? -0.7 : 0;
      h.light.material.color.setHex(trip ? 0xffa000 : run ? 0x33ff77 : 0x1f3a26);
      h.hit.userData.name = `${h.id} Hand-Off-Auto: ${md.toUpperCase()}${trip ? ', TRIPPED' : run ? ', running' : ', stopped'}. Turn it to ${md === 'auto' ? 'OFF' : md === 'off' ? 'HAND' : 'AUTO'}${trip ? ' (resets the trip)' : ''}`;
    }
    for (const p of L.pumps) if (rt.motor && rt.motor[p.id] !== undefined ? rt.motor[p.id] : rt.st.run[p.id]) p.spin.rotation.x += dt * 40;
    // (Part 3c) the temperature displays, and each ice-water valve's pointer and what it says when you aim at it
    for (const t of L.temps || []) { const r = rt.read(t.id), txt = r && Number.isFinite(r.t) ? r.t.toFixed(1) + '°C' : '--'; if (txt !== t.last) { t.last = txt; t.disp.draw(txt); } }
    for (const v of L.tvs || []) {
      const o = rt.tv(v.id) || 0, r = rt.read(v.id); v.ptr.position.y = -0.06 + 0.12 * o;
      v.hit.userData.name = `${v.tag} ice-water valve: ${o <= 0.001 ? 'shut' : Math.round(o * 100) + '% open'}${r && r.qw > 0.001 ? `, ${r.qw.toFixed(2)} L/s of ice water` : ''}. ${o >= 0.999 ? 'Shut it' : 'Open it 10% more'}`;
    }
    for (const t of L.tanks) { const r = rt.read(t.id); if (!r || !t.col) continue; const hh = Math.max(0.001, r.level * t.h); t.col.scale.y = hh; t.col.position.y = 0.45 + hh / 2; }
  };

  // ---------- Presses in the hall ----------
  function press(action) {
    const g = G(), rt = g && g.LINE && g.LINE.product; if (!rt) return;
    const [k, id] = action.split(':');
    if (k === 'pv') {
      const o = rt.toggleValve(id); if (o === null) return;
      const l = rt.net.links.find(x => x.id === id), fil = rt.filler && rt.filler.sim && rt.filler.sim.lights[0];
      g.toast(`${id} ${o > 0.001 ? 'open' : 'shut'}${o <= 0.001 && fil ? ': the drink can\'t get through it now. Watch the filler.' : '.'}`, o > 0.001 ? 'ok' : 'warn');
      if (g.scene && g.scene.sfx) g.scene.sfx('valve');
      return l;
    }
    // (Part 7b) the lockout point, and a look at a pump, a transmitter or a positioner (on a shift: where you repair it)
    const UM = g.byId ? g.byId(P.UTIL ? P.UTIL.ID : 'u1') : null, SU = P.shiftUI;
    if (k === 'pd') {
      if (UM && SU) { SU.loto(UM, id); return; }
      g.toast(`${id}'s starter disconnect: a lockout point. Lock it out here before you work on ${id}: its 480 V comes from MSB-1 through this starter.`); return;
    }
    if (k === 'pi' || k === 'ti' || k === 'vi') {
      const part = { pi: 'pump:', ti: 'tt:', vi: 'tv:' }[k] + id, PT = P.faults && P.faults.PARTS && UM && P.faults.PARTS[UM.id];
      if (SU && PT && PT[part]) { SU.inspect(UM, part); return; }
      g.toast(k === 'pi' ? `${id}: ${rt.summary()}.` : k === 'ti' ? `${id}: ${(rt.read(id) || {}).text || '--'}.` : `TV-${id.slice(2)}: ${Math.round((rt.tv(id) || 0) * 100)}% open.`); return;
    }
    if (k === 'hoa') {
      if (UM && SU && SU.tryOut && SU.tryOut(UM, id)) return; // its disconnect is off: the try-out
      const was = rt.tripped[id], md = rt.cycleHOA(id); if (!md) return;
      g.toast(`${id} switched to ${md.toUpperCase()}${was ? ' (trip reset)' : ''}: ${md === 'auto' ? 'it runs while the filler runs' : md === 'hand' ? 'it runs now, filler or not' : 'it is stopped'}.`, md === 'off' ? 'warn' : 'ok');
      return;
    }
    if (k === 'tv') {
      // (Part 5b) with UCP-1's TIC loop on it, the valve follows the loop's output through its positioner
      if (rt.tvAuto && rt.tvAuto(id)) { g.toast(`TV-${id.slice(2)} follows TIC-${id.slice(2)} on UCP-1 now: its positioner is at ${Math.round(rt.tv(id) * 100)}%. The loop's faceplate is on UCP-1's HMI.`); return; }
      const v = rt.tvStep(id); if (v === null) return;
      const e = rt.sys.eq.find(o => o.id === id), qw = PI.iceFlow(PI.HX[e.model], v) / 3.6, tag = 'TV-' + id.slice(2), T = rt.drinkT();
      g.toast(v <= 0.001 ? `${tag} shut: no ice water goes through ${id} now, and the drink will warm up (${T.toFixed(1)} °C at the filler now).`
        : `${tag} at ${Math.round(v * 100)}%: ${qw.toFixed(2)} L/s of ice water. The drink at the filler is ${T.toFixed(1)} °C; it takes a minute or two to settle.`, v <= 0.001 ? 'warn' : 'ok');
      if (g.scene && g.scene.sfx) g.scene.sfx('valve');
      return;
    }
    if (k === 'tank') {
      const r = rt.read(id); if (!r) return;
      if (r.level < 0.3) { rt.newBatch(id); g.toast(`${id} was at ${Math.round(r.level * 100)}%: the syrup room sent a new batch. It is at 85% again.`, 'ok'); }
      else g.toast(`${id}: ${Math.round(r.level * 100)}% full, about ${r.litres.toLocaleString('en-US')} L. A new batch comes from the syrup room when it gets low.`);
    }
  }
  // the helpers airhall.js builds with too
  P.pipeHall = { press, kit: { tube, alongPipe, face: () => FACE || (FACE = gaugeFace()) } };
})(window);
