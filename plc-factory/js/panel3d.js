/* PLC Factory - the control panel in 3D: the parts on the back plate, every wire run through the ducts
 * from screw to screw, and a two-lead multimeter you move by hand.
 * Two sides: the 24 V side (build) and the 480 V side (buildPower: disconnect to motor terminal boxes, with a clamp).
 * The wires are drawn from the machine's own circuit (wiring.js net, or panel.js for a panel you wired), so what you trace
 * is what the meter reads. cabinet.js owns the window and calls show / sync / hide; meter.js keeps the leads and readings.
 * Units are centimetres on the plate: x right, y up, z toward you. Draws only when something changed. */
(function (root) {
  'use strict';
  const P = root.PLCF, THREE = root.THREE;
  if (!P || !THREE) return;
  const PLATE = { x0: -57, x1: 57, y0: -38, y1: 40 };
  const DUCT = { T: 36.6, A: 4, B: -16.5, C: -34.4 }, VD = [-53.5, 38];
  const STRIP = { top: -21.5, bot: -30.5 }, GLAND = -38;
  const MODE = ['V', 'VAC', 'R', 'A'], MODE_TXT = { V: 'V⎓', VAC: 'V~', R: 'Ω', A: 'A' };
  const COL = { in: 0x2a6edb, out: 0xd42020, p24: 0x8c1d3f, v0: 0xdfe6ee, brown: 0x7a4a22, blue: 0x2f62c8, black: 0x24282c, grey: 0x8d959b };
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z), lin = c => new THREE.Color(c).convertSRGBToLinear();
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  let R = null, host = null, cv = null, scene = null, cam = null, B = null, C = null, raf = 0, dirty = false, dead = false;
  const view = { yaw: 0, pitch: 0, dist: 150, tx: 0, ty: 1, fit: 150 };
  let size = { w: 1, h: 1 }, ui = null;

  // ---------- Small geometry helpers ----------
  // Everything that never moves goes into one mesh with a colour per corner, so a phone draws the panel in a few calls
  function Merger() {
    const pos = [], nor = [], col = [], c = new THREE.Color(), m4 = new THREE.Matrix4();
    const add = (g, color, x, y, z, rx, rz) => {
      const n = g.index ? g.toNonIndexed() : g; m4.makeRotationFromEuler(new THREE.Euler(rx || 0, 0, rz || 0)); m4.setPosition(x, y, z); n.applyMatrix4(m4);
      c.copy(lin(color)); const p = n.attributes.position.array, q = n.attributes.normal.array;
      for (let i = 0; i < p.length; i++) { pos.push(p[i]); nor.push(q[i]); }
      for (let i = 0; i < p.length / 3; i++) col.push(c.r, c.g, c.b);
      n.dispose(); g.dispose();
    };
    return {
      box: (w, h, d, color, x, y, z) => add(new THREE.BoxGeometry(w, h, d), color, x, y, z + d / 2),
      cyl: (r, d, color, x, y, z, seg) => add(new THREE.CylinderGeometry(r, r, d, seg || 14), color, x, y, z + d / 2, Math.PI / 2),
      post: (r, h, color, x, y, z) => add(new THREE.CylinderGeometry(r, r, h, 10), color, x, y, z),
      mesh() {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        const o = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.08 })); o.castShadow = o.receiveShadow = true; return o;
      }
    };
  }
  // Round the corners of a run of points
  function rounded(pts, r) {
    const p = pts.filter((q, i) => !i || q.distanceTo(pts[i - 1]) > 0.05), out = [p[0]];
    for (let i = 1; i < p.length - 1; i++) {
      const a = p[i].clone().sub(p[i - 1]), b = p[i + 1].clone().sub(p[i]), k = Math.min(r, a.length() * 0.45, b.length() * 0.45);
      const s = p[i].clone().addScaledVector(a.normalize(), -k), e = p[i].clone().addScaledVector(b.normalize(), k);
      for (const t of [0, 0.33, 0.67, 1]) out.push(V3(0, 0, 0).addScaledVector(s, (1 - t) * (1 - t)).addScaledVector(p[i], 2 * t * (1 - t)).addScaledVector(e, t * t));
    }
    if (p.length > 1) out.push(p[p.length - 1]);
    return out;
  }
  // A round wire along a run of points
  function tube(pts, r, seg) {
    const n = pts.length, k = seg || 6, pos = new Float32Array(n * k * 3), nor = new Float32Array(n * k * 3), idx = [];
    const t = V3(0, 0, 0), u = V3(0, 0, 0), v = V3(0, 0, 0), t0 = V3(0, 0, 0);
    for (let i = 0; i < n; i++) {
      t.copy(pts[Math.min(n - 1, i + 1)]).sub(pts[Math.max(0, i - 1)]).normalize();
      if (!i) { u.set(Math.abs(t.z) > 0.9 ? 1 : 0, 0, Math.abs(t.z) > 0.9 ? 0 : 1); }
      u.addScaledVector(t, -u.dot(t)); if (u.lengthSq() < 1e-6) { u.copy(t0); u.addScaledVector(t, -u.dot(t)); } u.normalize(); v.crossVectors(t, u); t0.copy(t);
      for (let j = 0; j < k; j++) {
        const a = j / k * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), o = (i * k + j) * 3;
        for (let q = 0; q < 3; q++) { const w = u.getComponent(q) * c + v.getComponent(q) * s; nor[o + q] = w; pos[o + q] = pts[i].getComponent(q) + w * r; }
        if (i < n - 1) { const a0 = i * k + j, a1 = i * k + (j + 1) % k; idx.push(a0, a1, a0 + k, a1, a1 + k, a0 + k); }
      }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setIndex(idx); return g;
  }
  function canvasTex(w, h, draw) {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); draw(g, w, h);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = 4; t.redraw = () => { draw(g, w, h); t.needsUpdate = true; }; return t;
  }
  const plane = (w, h, tex, x, y, z, opt) => { const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial(Object.assign({ map: tex }, opt || {}))); o.position.set(x, y, z); return o; };
  // Small printed labels (wire numbers, part names): one picture, one mesh
  function Labels() {
    const cells = {}, list = [], CW = 128, CH = 48, NX = 8;
    return {
      add(text, w, h, x, y, z, o) { o = o || {}; const k = text + '|' + (o.bg || '#fff') + '|' + (o.c || '#111'); if (!cells[k]) cells[k] = { i: Object.keys(cells).length, text, bg: o.bg || '#fff', c: o.c || '#111' }; list.push([cells[k].i, w, h, x, y, z, !!o.turn]); },
      mesh() {
        const all = Object.values(cells), ny = Math.max(1, Math.ceil(all.length / NX)), H = Math.pow(2, Math.ceil(Math.log2(ny * CH)));
        const tex = canvasTex(CW * NX, H, g => { all.forEach(q => {
          const x = q.i % NX * CW, y = Math.floor(q.i / NX) * CH; g.fillStyle = q.bg; g.fillRect(x, y, CW, CH); g.fillStyle = q.c; g.textAlign = 'center'; g.textBaseline = 'middle';
          let f = 38; do { g.font = `700 ${f}px Arial, sans-serif`; f -= 2; } while (g.measureText(q.text).width > CW - 8 && f > 10); g.fillText(q.text, x + CW / 2, y + CH / 2 + 2); }); });
        const pos = [], uv = [], idx = [];
        list.forEach(([i, w, h, x, y, z, turn], n) => {
          const u0 = (i % NX) / NX, u1 = u0 + 1 / NX, v1 = 1 - Math.floor(i / NX) * CH / H, v0 = v1 - CH / H, q = turn ? [[-h, -w], [-h, w], [h, w], [h, -w]] : [[-w, h], [w, h], [w, -h], [-w, -h]];
          const c = turn ? [[u0, v1], [u1, v1], [u1, v0], [u0, v0]] : [[u0, v1], [u1, v1], [u1, v0], [u0, v0]];
          q.forEach((a, k) => { pos.push(x + a[0] / 2, y + a[1] / 2, z); uv.push(c[k][0], c[k][1]); }); const o = n * 4; idx.push(o, o + 2, o + 1, o, o + 3, o + 2);
        });
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
        return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
      }
    };
  }

  // ---------- Building one panel ----------
  const sortA = (a, b) => +a.split('/')[1] - +b.split('/')[1];
  // What both sides are built with. nodes: the circuit's points (a point that isn't in it can't be measured).
  function bench(m, nodes, plate) {
    const M = Merger(), L = Labels(), G = new THREE.Group(), hits = new THREE.Group(), pts = [], wires = [], leds = [], live = {}, field = {}, idx = {};
    const mesh = (g, color, x, y, z) => { const o = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: lin(color), roughness: 0.5 })); o.position.set(x, y, z); o.castShadow = true; G.add(o); return o; };
    const cx = (plate.x0 + plate.x1) / 2, cy = (plate.y0 + plate.y1) / 2, w = plate.x1 - plate.x0, h = plate.y1 - plate.y0;
    M.box(w + 4, h + 4, 1, 0x8b9399, cx, cy, -1.6); M.box(w, h, 0.6, 0xe9e4d4, cx, cy, -0.6);
    [[plate.x0 - 1.5, cy, 1.4, h + 4], [plate.x1 + 1.5, cy, 1.4, h + 4], [cx, plate.y1 + 1.5, w + 4, 1.4], [cx, plate.y0 - 1.5, w + 4, 1.4]].forEach(([x, y, a, b]) => M.box(a, b, 13, 0x9aa2a8, x, y, -1));
    return { M, L, G, hits, pts, wires, leds, live, field, idx, mesh,
      pt(node, x, y, z, ex, o) { const q = Object.assign({ node, x, y, z, ex }, o || {}); if (nodes[node]) pts.push(q); (idx[node] = idx[node] || []).push(q); return q; },
      screw(x, y, z, r) { M.cyl(r, 0.35, 0xb9bfc4, x, y, z); M.box(r * 1.5, r * 0.32, 0.06, 0x4a5055, x, y, z + 0.35); },
      hot(id, a, b, d, x, y, z) { const o = new THREE.Mesh(new THREE.BoxGeometry(a, b, d)); o.position.set(x, y, z + d / 2); o.userData.hot = id; hits.add(o); },
      led(x, y, z, r, fn) { leds.push({ x, y, z, r, fn }); },
      // a wire duct (cover off): a channel with slotted fingers
      duct(x, y, a, b) {
        M.box(a, b, 0.4, 0xaab1b6, x, y, 0); const n = Math.floor(Math.max(a, b) / 2.6);
        for (let i = 0; i < n; i++) { const t = (i + 0.5) / n - 0.5; if (a > b) { M.box(1.5, 0.3, 4.6, 0xb4bbc0, x + t * a, y + b / 2, 0); M.box(1.5, 0.3, 4.6, 0xb4bbc0, x + t * a, y - b / 2, 0); } else { M.box(0.3, 1.5, 4.6, 0xb4bbc0, x - a / 2, y + t * b, 0); M.box(0.3, 1.5, 4.6, 0xb4bbc0, x + a / 2, y + t * b, 0); } }
      },
      rail(y, x0, x1) { M.box(x1 - x0, 3.5, 0.8, 0xc9ced2, (x0 + x1) / 2, y, 0); M.box(x1 - x0, 0.4, 1.2, 0xdde1e4, (x0 + x1) / 2, y + 1.5, 0); M.box(x1 - x0, 0.4, 1.2, 0xdde1e4, (x0 + x1) / 2, y - 1.5, 0); },
      wire(path, w0) { const w1 = Object.assign({ r: 0.27, path }, w0), o = mesh(tube(path, w1.r), w1.color, 0, 0, 0); w1.mesh = o; w1.mat = o.material; wires.push(w1); return w1; },
      done(net) {
        G.add(M.mesh()); G.add(L.mesh());
        const li = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshBasicMaterial(), Math.max(1, leds.length)), mt = new THREE.Matrix4();
        leds.forEach((q, i) => { mt.makeScale(q.r, q.r, q.r * 0.7); mt.setPosition(q.x, q.y, q.z); li.setMatrixAt(i, mt); li.setColorAt(i, lin(0x222222)); }); G.add(li);
        hits.updateMatrixWorld(true);
        return { G, hits, pts, wires, leds, li, live, field, idx, m, net, ledv: [], sel: null };
      } };
  }

  function build(m) {
    const W = P.wiring, N = W.net(m), D = N.D || W.devices(m), lv1 = C.level() === 1, md = W.modes(m);
    const K = bench(m, N.nodes, PLATE), { M, L, G, wires, live, field, idx, pt, screw, hot, led, mesh, duct, rail } = K;
    const io = m.io, ins = Object.keys(io).filter(a => a.startsWith('I:0')).sort(sortA), outs = Object.keys(io).filter(a => a.startsWith('O:0')).sort(sortA);
    const pw = () => C.powered();

    duct(-7.5, DUCT.A, 87, 5); duct(-7.5, DUCT.B, 87, 4.6); duct(-7.5, DUCT.C, 87, 3.6); duct(VD[0], 1, 4.4, 73); duct(VD[1], -15, 4.4, 42);
    rail(21, -50, 55); rail(-3, -50, 35); rail(-26, -50, 35);

    // Row 1: main breaker, 24 V supply, fuses, the controller and its cards
    let x = -47;
    M.box(6, 20, 7, 0x2f3439, x, 21, 1); L.add('Q1', 4, 1.7, x, 28.6, 8.05, { bg: '#2f3439', c: '#fff' }); hot('q1', 6, 20, 8, x, 21, 0);
    M.box(3, 9, 0.6, 0x15181b, x, 21, 8);
    live.q1 = mesh(new THREE.BoxGeometry(2, 3, 2.6), 0xd42020, x, 23, 9.5); x += 9;
    M.box(9, 25, 8, 0xd9dde0, x, 21, 1); L.add('PS1', 4, 1.7, x, 26, 9.05, { bg: '#d9dde0' }); L.add('24 V DC', 6, 1.7, x, 23.6, 9.05, { bg: '#d9dde0' }); L.add('DC OK', 4, 1.2, x + 1.2, 19, 9.05, { bg: '#d9dde0' });
    led(x - 2.4, 19, 9.2, 0.5, () => (pw() && W.psuV(m) > 21 ? 0x3dff6e : 0x3a3326)); M.box(7.6, 3, 0.8, 0x3a7d44, x, 32, 9);
    L.add('+', 1.4, 1.4, x - 2.2, 29.6, 9.05, { bg: '#d9dde0' }); L.add('−', 1.4, 1.4, x + 2.2, 29.6, 9.05, { bg: '#d9dde0' });
    screw(x - 2.2, 32, 9.8, 0.8); screw(x + 2.2, 32, 9.8, 0.8); pt('PS+', x - 2.2, 32, 10.2, 'U'); const psn = pt('0V', x + 2.2, 32, 10.2, 'U'); x += 7;
    [1, 2, 3, 4].forEach(i => {
      const f = i === 2 ? 'F2' : i === 3 ? 'F3' : null, fx = x + (i - 1) * 3.1, load = i === 2 ? '200' : '300';
      M.box(2.8, 17, 6.5, 0x2f3439, fx, 21, 1); M.box(1.7, 6, 0.7, 0xe7e1c9, fx, 21, 7.5); L.add('F' + i, 2, 1.2, fx, 25.4, 7.56, { bg: '#2f3439', c: '#fff' });
      if (!f) return;
      screw(fx, 28.2, 7.5, 0.75); screw(fx, 14, 7.5, 0.75); pt(f + ':L', fx, 28.2, 7.9, 'U'); pt(load, fx, 14, 7.9, 'D');
      led(fx, 16.6, 7.6, 0.38, () => (C.blown(f) && pw() ? 0xff3030 : 0x4a2222));
    });
    x += 16;
    M.box(9.5, 27, 7, 0x2a2f35, x, 21, 1); const cpu = plane(9.3, 26.8, canvasTex(280, 806, g => drawCpu(g, m)), x, 21, 8.03); G.add(cpu); live.cpu = cpu.material.map;
    led(x - 3, 25.6, 8.2, 0.45, () => (pw() && m.plc.mode === 'RUN' ? 0x3dff6e : 0x26302a)); led(x - 3, 23.4, 8.2, 0.45, () => (pw() && m.plc.hasForces && m.plc.hasForces() ? 0xffb000 : 0x3a3326)); led(x - 3, 21.2, 8.2, 0.45, () => (pw() && m.plc.mode !== 'RUN' ? 0xff3a3a : 0x3a2626));
    x += 4.75;
    // a card: terminals down its left edge, their wires in the gap beside it
    const card = (title, list, isIn, foot) => {
      const gap = 5.8, w = 12.5, x0 = x + gap, xT = x0 + 1.1, xm = x0 + w / 2, n = list.length + 1, dy = Math.min(1.75, 22 / Math.max(1, n)), y0 = 31;
      M.box(w, 27, 7, 0x3a414a, xm, 21, 1);
      const rows = list.map((a, i) => ({ a, y: y0 - i * dy })), yf = Math.min(9.2, y0 - list.length * dy);
      G.add(plane(w - 0.1, 26.9, canvasTex(500, 1080, (g, tw, th) => {
        const s = th / 27, Y = y => (34.5 - y) * s; g.fillStyle = '#3a414a'; g.fillRect(0, 0, tw, th); g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = '700 38px Arial'; g.fillText(title, tw / 2, 58);
        g.textAlign = 'left'; g.textBaseline = 'middle'; const fs = Math.min(44, dy * s * 0.72); g.fillStyle = '#e8eef3';
        rows.forEach(r => { let f = fs; const t = `${String(+r.a.split('/')[1]).padStart(2, '0')} ${(io[r.a] || {}).tag || ''}`; do { g.font = `600 ${f}px Arial`; f -= 1; } while (g.measureText(t).width > tw - 128 && f > 12); g.fillText(t, 122, Y(r.y)); });
        g.font = `600 ${fs}px Arial`; g.fillText(isIn ? 'DC COM' : 'VDC (+24V in)', 122, Y(yf));
      }), xm, 21, 8.03));
      rows.forEach((r, i) => {
        const k = +r.a.split('/')[1], rr = Math.min(0.6, dy * 0.36), lane = x0 - 3.1 - i * Math.min(0.2, 2.3 / n);
        screw(xT, r.y, 8, rr); led(x0 + 2.2, r.y, 8.15, Math.min(0.36, dy * 0.25), () => ((isIn ? C.inOn(k) : C.outOn(k)) ? 0xffd23a : 0x3a3326));
        if (!N.nodes[r.a]) return;
        pt(r.a, xT, r.y, 8.4, 'L', { lane, r: rr });
        const loose = lv1 && md['scr:' + r.a], lp = N.loops.find(l => l.d && l.d.addr === r.a && !l.hmi), num = lp ? String(lp.d.line) : '';
        pt(r.a + ':w', loose ? x0 - 1.5 : x0 - 0.35, loose ? r.y - 1.1 : r.y, loose ? 11.5 : 8.2, 'L', { lane, r: rr, end: true, loose: !!loose });
        if (num) L.add(num, 1.75, Math.min(1.05, dy * 0.72), x0 - 1.75, loose ? r.y - 1.1 : r.y, loose ? 11.9 : 8.75);
      });
      screw(xT, yf, 8, 0.6); pt(isIn ? 'COM' : 'VDC', xT, yf, 8.4, 'L', { lane: x0 - 5.5 }); x = x0 + w;
    };
    card('Slot 1  5069-IB16 in', ins, true); card('Slot 2  5069-OB16 out', outs, false);
    // analog cards: one row per channel; tap a row to read its loop
    const ai = Object.keys(io).filter(a => /^I:1\.\d+$/.test(a)), ao = Object.keys(io).filter(a => /^O:1\.\d+$/.test(a)), ana = [];
    const acard = (title, list, pre) => {
      if (!list.length) return; const w = 9, x0 = x + 1.4, xm = x0 + w / 2; if (x0 + w > PLATE.x1) return;
      M.box(w, 27, 7, 0x3a414a, xm, 21, 1);
      const tex = canvasTex(360, 1080, (g, tw, th) => {
        g.fillStyle = '#3a414a'; g.fillRect(0, 0, tw, th); g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = '700 34px Arial'; g.fillText(title, tw / 2, 50);
        list.forEach((a, i) => { const y = 90 + i * 118; g.fillStyle = '#2a2f35'; g.fillRect(12, y, tw - 24, 108); g.textAlign = 'left'; g.fillStyle = '#e8eef3'; let f = 32; const t = io[a].tag; do { g.font = `600 ${f}px Arial`; f--; } while (g.measureText(t).width > tw - 48 && f > 10); g.fillText(t, 24, y + 42); g.font = '700 38px Arial'; g.fillStyle = '#7cff9a'; g.fillText(C.mA(pre, +a.split('.')[1]), 24, y + 90); });
      });
      G.add(plane(w - 0.1, 26.9, tex, xm, 21, 8.03)); (live.ana = live.ana || []).push(tex);
      list.forEach((a, i) => { const y = 34.5 - (90 + i * 118 + 54) / 40, ch = +a.split('.')[1]; hot((pre === 'I' ? 'ana:' : 'aout:') + ch, w, 2.8, 2, xm, y, 7); ana.push({ a, x: x0, y }); }); x = x0 + w;
    };
    acard('5069-IF8', ai, 'I'); acard('5069-OF4', ao, 'O');

    // Row 2: contactors with their overloads, relays, drives, and the safety relay
    let dx = -49.5; const dev = {}, names = [];
    D.O.forEach(d => { if (!d.net && /^(k|cr|drv)$/.test(d.kind)) { if (!dev[d.dev]) { dev[d.dev] = { kind: d.kind, O: [], I: [] }; names.push(d.dev); } dev[d.dev].O.push(d); } });
    const olOf = {}; (D.loads || []).forEach(l => { if (l.ol && dev[l.k]) olOf[l.ol] = l.k; });
    D.I.forEach(d => { if (d.kind === 'ol' && olOf[d.dev]) dev[olOf[d.dev]].I.push(d); });
    const need = names.reduce((s, n) => s + ({ k: 8.6, cr: 4.4, drv: 12 }[dev[n].kind]), C.hasSafety() ? 10 : 0), tight = Math.min(1, 84 / need);
    const term = (node, tx, ty, tz, ex, lab, ly) => { screw(tx, ty, tz, 0.6); pt(node, tx, ty, tz + 0.4, ex); if (lab) L.add(lab, 1.7, 0.95, tx, ty + ly, tz + 0.06, { bg: '#d9dde0' }); };
    for (const n of names) {
      const q = dev[n], k = (D.loads || []).find(l => l.k === n);
      if (q.kind === 'k') {
        const X = dx + 3.6; M.box(7.2, 7.4, 8, 0x4a5157, X, -3.2, 1); M.box(7.2, 2.1, 0.5, 0xd9dde0, X, -0.75, 9); L.add(n, 3.4, 1.5, X - 1.5, -5.6, 9.05, { bg: '#4a5157', c: '#fff' });
        q.O.forEach(d => { term(d.line + ':a', X - 2.2, -0.5, 9.5, 'U', 'A1', -0.95); term(d.line + ':b', X + 2.2, -0.5, 9.5, 'U', 'A2', -0.95); });
        const arm = mesh(new THREE.BoxGeometry(2.4, 1.4, 1.2), 0x1f2428, X + 1.7, -5.4, 9.6); (live.k = live.k || []).push({ n, arm, z: 9.6, d: q.O[0] });
        if (k && k.ol) {
          M.box(7.2, 5.6, 7.4, 0x343a40, X, -9.9, 1); L.add(k.ol, 3, 1.3, X - 1.7, -8.1, 8.45, { bg: '#343a40', c: '#fff' }); M.cyl(1.05, 0.9, 0x2a6edb, X + 1.9, -8.6, 8.4, 20); L.add('R', 1, 1, X + 1.9, -8.6, 9.36, { bg: '#2a6edb', c: '#fff' });
          hot('olreset:' + k.ol, 3, 3, 2, X + 1.9, -8.6, 8); led(X - 1.8, -10, 8.5, 0.5, () => { const v = C.branch(n); return v && v.trip ? 0xff7a1a : 0x2f9a4c; });
          const a = q.I.find(d => d.dev === k.ol); if (a) { M.box(7, 1.5, 0.3, 0xd9dde0, X, -12, 8.4); screw(X - 1.6, -12, 8.7, 0.55); screw(X + 1.6, -12, 8.7, 0.55); pt(a.line + ':p', X - 1.6, -12, 9.1, 'D'); pt(a.line + ':o', X + 1.6, -12, 9.1, 'D'); }
        }
        dx += 8.6 * tight;
      } else if (q.kind === 'cr') {
        const X = dx + 1.7; M.box(3.2, 11.6, 5, 0xd9dde0, X, -5.3, 1); M.box(2.5, 5, 2.4, 0x9fc4d8, X, -5.4, 6); L.add(n, 2.4, 1.1, X, -4.2, 8.46, { bg: '#9fc4d8' });
        led(X, -6.6, 8.5, 0.4, () => (C.outOn(q.O[0].k) ? 0x3dff6e : 0x2a3a30)); term(q.O[0].line + ':a', X, -0.6, 6, 'U', 'A1', -1.15); term(q.O[0].line + ':b', X, -10, 6, 'D', 'A2', 1.15); dx += 4.4 * tight;
      } else {
        const X = dx + 5.2; M.box(10.4, 12.4, 8, 0x2a2f35, X, -6, 1); L.add(n, 4, 1.6, X - 2, -1.2, 9.05, { bg: '#2a2f35', c: '#fff' }); hot('vfd', 10.4, 8, 9, X, -4, 0);
        if (m.sim.vfd) { const t = canvasTex(256, 96, g => { const s = C.vfd(); g.fillStyle = s ? '#0b1a24' : '#1a1f24'; g.fillRect(0, 0, 256, 96); g.fillStyle = '#7dd3ff'; g.font = '700 40px monospace'; g.textAlign = 'center'; g.fillText(s, 128, 62); }); G.add(plane(8.4, 3.2, t, X, -4.2, 9.06)); live.vfd = t; }
        M.box(9.8, 3.4, 0.4, 0x3a7d44, X, -10.3, 9); const nT = q.O.length * 2, s = Math.min(1.7, 9.4 / nT);
        q.O.forEach((d, i) => [':a', ':b'].forEach((e, j) => { const tx = X + (i * 2 + j - (nT - 1) / 2) * s; screw(tx, -11, 9.4, 0.5); pt(d.line + e, tx, -11, 9.8, 'D'); }));
        dx += 12 * tight;
      }
    }
    if (C.hasSafety()) { const X = dx + 4.4; M.box(8.6, 12, 7, 0xe9d23c, X, -5.6, 1); L.add(C.safetyName(), 5, 1.6, X, -2.4, 8.05, { bg: '#e9d23c' }); L.add('Tap: Safety', 6.6, 1.3, X, -5.6, 8.05, { bg: '#e9d23c' }); hot('view:sf', 8.6, 12, 8, X, -5.6, 0); }

    // Row 3: the terminal strip X1, with +24 V (wire 200) and 0 V terminals at its right end
    const cabs = N.els.filter(e => e.kind === 'cable' && !e.id.startsWith('x')), inPanel = id => !!idx[id];
    const all = ins.concat(outs), nX = all.length, uses = id => cabs.filter(e => e.a === id || e.b === id).length, n24 = Math.max(2, Math.ceil(uses('200') / 2)), n0 = Math.max(2, Math.ceil(uses('0V') / 2));
    const pitch = Math.min(2.7, 84 / (nX + n24 + n0 + 1.5)), sx = 35 - (n24 + n0) * pitch, r0 = Math.min(0.75, pitch * 0.33), yT = -23, yB = -29;
    const block = (bx, color) => { M.box(pitch * 0.93, 9, 5, color, bx, -26, 1); screw(bx, yT, 6, r0); screw(bx, yB, 6, r0); };
    M.box(1, 10, 6, 0x4d5357, -49.6, -26, 0.5); M.box(1, 10, 6, 0x4d5357, sx - pitch * 0.5 - 0.9, -26, 0.5);
    all.forEach((a, i) => {
      const n = i + 1, bx = -48.4 + (i + 0.5) * pitch, isIn = a.startsWith('I'), loose = lv1 && md['scr:X' + n], lp = N.loops.concat(N.pass || []).find(l => l.d && l.d.term === n && !l.hmi);
      block(bx, isIn ? 0x4b8be0 : 0xc6ccd1); L.add(String(n), pitch * 0.8, Math.min(1.3, pitch * 0.62), bx, -26, 6.05, { bg: isIn ? '#4b8be0' : '#c6ccd1', c: isIn ? '#fff' : '#111' });
      field['g' + n] = { x: bx, y: GLAND, z: 3 };
      if (!N.nodes['X' + n]) return;
      pt('X' + n, bx, yT, 6.4, 'U', { r: r0 }); pt('X' + n + ':f', loose ? bx + 0.9 : bx, loose ? -31.6 : yB, loose ? 9.5 : 6.4, 'D', { r: r0, end: true, loose: !!loose });
      const num = lp ? String(lp.d.line) : ''; if (num) { const turn = pitch < 2.1; L.add(num, 1.8, turn ? pitch * 0.62 : 1, bx, -20.2, 6.6, { turn }); L.add(num, 1.8, turn ? pitch * 0.62 : 1, loose ? bx + 0.9 : bx, loose ? -32.6 : -31.6, loose ? 9.6 : 6.6, { turn }); }
      if (lp) lp.path && lp.path.forEach(id => { if (!idx[id] && !field[id]) field[id] = field['g' + n]; });
    });
    const b24 = [], b0 = [];
    for (let i = 0; i < n24 + n0; i++) { const is24 = i < n24, bx = sx + (i + 0.5) * pitch, node = is24 ? '200' : '0V'; block(bx, is24 ? 0xb5475f : 0x33414f); L.add(is24 ? '+24' : '0V', pitch * 0.86, Math.min(1.2, pitch * 0.5), bx, -26, 6.05, { bg: is24 ? '#b5475f' : '#33414f', c: '#fff' });
      (is24 ? b24 : b0).push([pt(node, bx, yT, 6.4, 'U', { r: r0 }), pt(node, bx, yB, 6.4, 'D', { r: r0 })]); }

    // The wires. Each end leaves its screw toward a duct; the run follows the ducts, one lane per wire.
    let nW = 0; const lane = () => { const i = nW++; return { o: ((i * 4) % 9 - 4) * 0.4, z: 0.9 + (i % 11) * 0.32 }; };
    const leave = (p, l) => {
      const s = V3(p.x, p.y, p.z);
      if (p.ex === 'L') { const xg = p.lane; return { d: 'A', x: xg, p: [s, V3(xg, p.y, Math.min(p.z, 7.6)), V3(xg, 8, 5.4), V3(xg, DUCT.A + l.o, l.z)] }; }
      if (p.ex === 'G') return { d: 'C', x: p.x, p: [V3(p.x, GLAND - 1, 3), V3(p.x, DUCT.C + l.o * 0.7, l.z)] };
      const up = p.ex === 'U', d = p.y > 24 ? 'T' : p.y > 10 ? 'A' : p.y > -16 ? (up ? 'A' : 'B') : up ? 'B' : 'C', sg = up ? 1 : -1;
      return { d, x: p.x, p: [s, V3(p.x, p.y + sg * 0.9, p.z + (p.loose ? -0.5 : 0.35)), V3(p.x, p.y + sg * 2.2, Math.min(p.z, 6)), V3(p.x, DUCT[d] + l.o * (d === 'C' || d === 'T' ? 0.7 : 1), l.z)] };
    };
    const run = (id, a, b, color, o) => {
      const l = lane(), A = leave(a, l), Z = leave(b, l), oy = d => DUCT[d] + l.o * (d === 'C' || d === 'T' ? 0.7 : 1), mid = [];
      if (A.d !== Z.d) {
        const xs = A.d === 'T' || Z.d === 'T' ? [VD[0]] : VD, xv = xs.slice().sort((u, v) => Math.abs(A.x - u) + Math.abs(Z.x - u) - Math.abs(A.x - v) - Math.abs(Z.x - v))[0] + l.o;
        mid.push(V3(xv, oy(A.d), l.z), V3(xv, oy(Z.d), l.z));
      }
      const w = K.wire(rounded(A.p.concat(mid, Z.p.reverse()), 1.1), Object.assign({ id, color }, o || {}));
      [a, b].forEach(p => { if (p.ex !== 'G') M.cyl(0.2, 0.3, 0xd8dce0, p.x, p.y, p.z - 0.2, 8); });
      return w;
    };
    const near = (list, to) => list.slice().sort((u, v) => Math.abs(u.x - to.x) + Math.abs(u.y - to.y) - Math.abs(v.x - to.x) - Math.abs(v.y - to.y))[0];
    let i24 = 0, i0 = 0; const bot = (node, up) => { const l = node === '200' ? b24 : b0, q = l[(node === '200' ? i24++ : i0++) % l.length]; return q[up ? 0 : 1]; };
    run('x:200', near(idx['200'].filter(p => p.y > 0), { x: 0, y: 14 }), b24[0][0], COL.p24, { name: 'wire 200: from fuse F2 to the +24 V terminals on X1', nodes: ['200'] });
    run('x:0V', psn, b0[b0.length - 1][0], COL.v0, { name: '0 V wire: from PS1 − to the 0 V terminals on X1', nodes: ['0V'] });
    for (const e of N.els) {
      if (e.kind === 'wire') { // panel wires
        let a = (idx[e.a] || [])[0], b = (idx[e.b] || [])[0]; if (e.b === '0V') b = b0[0][0]; if (e.a === '300') a = near(idx['300'], { x: 0, y: 14 }); if (!a || !b) continue;
        run(e.id, a, b, e.loop ? (e.loop.isIn ? COL.in : COL.out) : e.b === '0V' ? COL.v0 : COL.p24, { name: e.name, loop: e.loop });
      } else if (e.kind === 'cable') { // field wires, and the ones to coils and contacts in this panel
        const lp = e.loop, g = field['g' + lp.d.term], three = lp.three, end = e.id.split(':').pop(), out = [e.a, e.b].map(id => (idx[id] ? { id } : null));
        const color = three ? { p: COL.brown, n: COL.blue, o: COL.black }[end] : end === 'b' ? COL.v0 : end === 'p' ? COL.p24 : lp.isIn ? COL.in : COL.out;
        const both = out[0] && out[1], at = q => (q.id === '200' || q.id === '0V' ? bot(q.id, false) : idx[q.id][0]);
        const gl = { x: (g ? g.x : 0) + ({ p: -0.35, n: 0.35 }[end] || 0), y: GLAND, z: 3, ex: 'G' };
        const o = { name: e.name, loop: lp, field: true };
        if (both) run(e.id, at(out[0]), at(out[1]), color, o);
        else if (out[0] || out[1]) run(e.id, at(out[0] || out[1]), gl, color, o);
        else if (g) { const w = run(e.id, { x: gl.x + 0.9, y: -32.5, z: 9, ex: 'D', loose: true }, gl, color, Object.assign(o, { cut: true })); w.path[0].z += 0.4; } // landed nowhere: the end hangs loose
      }
    }
    ana.forEach((q, i) => { const gx = VD[1] + 4.5 + i * 1.5; const a = { x: q.x + 0.6, y: q.y, z: 8.2, ex: 'L', lane: q.x - 0.45 - (i % 4) * 0.24, v: VD[1] - 1.5 + (i % 6) * 0.6 }; 
      const path = rounded([V3(a.x, a.y, 8.2), V3(a.x, a.y, 8.7), V3(a.lane, a.y, 8.4), V3(a.lane, 8, 5.4), V3(a.lane, DUCT.A + 1.2 - (i % 6) * 0.4, 3.9), V3(a.v, DUCT.A + 1.2 - (i % 6) * 0.4, 3.9), V3(a.v, -34 + i * 0.3, 2.6 + i * 0.3), V3(gx, -34 + i * 0.3, 2.6 + i * 0.3), V3(gx, GLAND - 1, 3)], 1.2); K.wire(path, { id: 'ana' + i, color: COL.grey, r: 0.34, name: `shielded 4-20 mA cable, ${io[q.a].tag}` }); M.post(0.75, 4, 0x24282c, gx, GLAND - 3, 3); });
    all.forEach((a, i) => { const g = field['g' + (i + 1)]; if (wires.some(w => w.field && w.loop.d.term === i + 1)) M.post(Math.min(0.85, pitch * 0.4), 4, 0x24282c, g.x, GLAND - 3, 3); });

    return K.done(N);
  }

  // ---------- The 480 V side ----------
  // Along the top: DS1, Q1, the safety contactors KS1 and KS2, then the control transformer and PS1. Below: a column for
  // each branch (fuses or breaker, contactor, overload, or a drive). Under the panel: each load's terminal box, out at the machine.
  const PPLATE = { x0: -57, x1: 57, y0: -23.5, y1: 40 }, PC = [0x8a5a2b, 0xf08a1d, 0xf2d21a], GRN = 0x2f9a3f;
  function buildPower(m) {
    const PW = P.power, N = PW.net(m), nodes = Object.assign({}, P.wiring.net(m).nodes, N.nodes), B0 = N.B, on = () => C.powered();
    const K = bench(m, nodes, PPLATE), { M, L, live, idx, pt, screw, hot, led, mesh, duct, rail } = K, dark = { bg: '#2f3439', c: '#fff' }, grey = { bg: '#d9dde0' };
    const TOP = 38.5, A = 12.5, BOT = -20.4, Y1 = 26; live.txt = []; live.k = [];
    duct(-7.5, A, 96, 4.6); duct(-7.5, BOT, 96, 3.6); rail(Y1, -53, 34); rail(3.5, -53, 34); rail(-7, -53, 34);
    const label = (draw, w, h, x, y, z) => { const t = canvasTex(256, Math.round(256 * h / w), draw); t.sig = null; K.G.add(plane(w, h, t, x, y, z)); live.txt.push(t); };
    const three = f => [0, 1, 2].map(f);
    // wires: leave a screw up or down into the lane there; a wire that changes lane goes through the gap at x = via
    const laneY = d => ({ T: TOP, A, C: BOT })[d], off = p => (p - 1) * 0.95;
    const laneOf = q => (q.ex === 'U' ? (q.y > 15 ? 'T' : 'A') : q.y > 15 ? 'A' : 'C');
    const run = (id, a, b, p, o) => {
      const da = laneOf(a), db = laneOf(b), z = (o.z || 1.6) + p * 0.35, y = d => laneY(d) + off(p) * (d === 'T' ? 0.8 : 1), stub = q => { const g = q.ex === 'U' ? 1 : -1; return [V3(q.x, q.y, q.z), V3(q.x, q.y + g * 1.1, q.z + 0.35), V3(q.x, q.y + g * 2.4, Math.min(q.z, 6.5)), V3(q.x, y(laneOf(q)), z)]; };
      const mid = da === db ? [] : [V3(o.via + off(p) * 0.75, y(da), z), V3(o.via + off(p) * 0.75, y(db), z)];
      return K.wire(rounded(stub(a).concat(mid, stub(b).reverse()), 1.1), Object.assign({ id, r: 0.38, color: PC[p] }, o));
    };
    const straight = (id, pts, o) => K.wire(rounded(pts, 1), Object.assign({ id, r: 0.38 }, o));
    const poles = (x, y, z, dx, node, ex, lab, ly) => three(p => { const px = x + (p - 1) * dx; screw(px, y, z, 0.8); if (lab) L.add(lab[p], 1.9, 0.95, px, y + ly, z + 0.06, grey); return node ? pt(node(p), px, y, z + 0.4, ex, { r: 0.8 }) : { x: px, y, z: z + 0.4, ex }; });
    const strip = (x, y, w, z) => M.box(w, 3.6, 0.3, 0xd9dde0, x, y, z);

    // DS1 and Q1
    M.box(13, 20, 8, 0x4a5157, -45.5, Y1, 1); strip(-45.5, 34.1, 12.4, 9); strip(-45.5, 17.9, 12.4, 9); L.add('DS1', 4.4, 1.8, -48.6, 30.4, 9.05, { bg: '#4a5157', c: '#fff' }); L.add('LINE LIVE', 5.4, 1.4, -42.4, 30.5, 9.05, { bg: '#b3261e', c: '#fff' });
    M.cyl(3, 0.8, 0x15181b, -45.5, 25.4, 9, 26); live.ds = mesh(new THREE.BoxGeometry(1.5, 5.4, 1.8), 0xd42020, -45.5, 25.4, 10.6);
    const dsT = poles(-45.5, 34.8, 9.3, 3.7, p => 'pw:L' + (p + 1), 'U', ['L1', 'L2', 'L3'], -1.35), dsB = poles(-45.5, 17.4, 9.3, 3.7, p => 'pw:D' + (p + 1), 'D', ['T1', 'T2', 'T3'], 1.35);
    M.box(10, 20, 7, 0x2f3439, -32, Y1, 1); strip(-32, 34.1, 9.6, 8); strip(-32, 17.9, 9.6, 8); L.add(`Q1  ${PW.mainA(m)} A`, 6, 1.6, -32, 30.5, 8.05, dark); M.box(2.6, 7, 0.6, 0x15181b, -32, 25.4, 8); live.q1 = mesh(new THREE.BoxGeometry(1.9, 2.8, 2.4), 0xd42020, -32, 27, 9.4);
    const qT = poles(-32, 34.8, 8.3, 3, p => 'pw:D' + (p + 1), 'U', ['1', '3', '5'], -1.35), qB = poles(-32, 17.4, 8.3, 3, p => 'pw:B' + (p + 1), 'D', ['2', '4', '6'], 1.35);
    // a contactor: line side on top, load side at the bottom, the armature you see pull in
    const contactor = (x, y, h, name, dx, topN, botN, kin, color) => {
      const w = dx * 3 + 0.6; M.box(w, h, 8, color || 0x4a5157, x, y, 1); [1, -1].forEach(q => M.box(w - 0.3, 2.9, 0.3, 0xd9dde0, x, y + q * (h / 2 - 1.5), 9)); const low = h < 12, nx = low ? x - w * 0.24 : x, ny = low ? y : y + 0.95; L.add(name, Math.min(4, w * 0.42), 1.5, nx, ny, 9.05, { bg: color ? '#e9d23c' : '#4a5157', c: color ? '#111' : '#fff' });
      const arm = mesh(new THREE.BoxGeometry(2.6, 1.3, 1.2), 0x1f2428, low ? x + w * 0.22 : x, low ? y : y - 0.95, 9.6); live.k.push({ arm, z: 9.6, kin });
      return [poles(x, y + h / 2 - 1.1, 9.3, dx, topN, 'U', ['1', '3', '5'], -1.3), poles(x, y - h / 2 + 1.1, 9.3, dx, botN, 'D', ['2', '4', '6'], 1.3)];
    };
    let bus = qB; const ks = N.safety;
    if (ks) {
      const k1 = contactor(-20, Y1, 20, 'KS1', 3, p => 'pw:B' + (p + 1), p => 'pw:S' + (p + 1), () => C.ks(0), 0xe9d23c), k2 = contactor(-8.5, Y1, 20, 'KS2', 3, p => 'pw:S' + (p + 1), p => 'pw:H' + (p + 1), () => C.ks(1), 0xe9d23c);
      three(p => { run('b:' + (p + 1), qB[p], k1[0][p], p, { via: -26, name: `power wire L${p + 1}, from Q1 to KS1`, node: 'pw:B' + (p + 1), grp: 'L' + (p + 1) }); run('s:' + (p + 1), k1[1][p], k2[0][p], p, { via: -14.2, name: `power wire L${p + 1}, from KS1 to KS2`, node: 'pw:S' + (p + 1), grp: 'L' + (p + 1) }); });
      bus = k2[1]; live.b = k1[0];
    }
    three(p => {
      straight('in:' + (p + 1), [V3(dsT[p].x, 34.8, 9.7), V3(dsT[p].x, 36.4, 9.4), V3(dsT[p].x, 38, 6), V3(dsT[p].x, 43.5, 4)], { color: PC[p], r: 0.45, name: `incoming 480 V, L${p + 1}: live even with DS1 off`, node: 'pw:L' + (p + 1), grp: 'L' + (p + 1) });
      run('d:' + (p + 1), dsB[p], qT[p], p, { via: -38, name: `power wire L${p + 1}, from DS1 to Q1`, node: 'pw:D' + (p + 1), grp: 'L' + (p + 1) });
    });
    // control power: FU1 and FU2, the transformer T1, and PS1
    const feed = live.b || qB, xf = [0.1, 3.2], cT = xf.map((x, i) => { M.box(2.9, 18, 6.5, 0x2f3439, x, Y1, 1); M.box(1.8, 6.4, 0.7, 0xe7e1c9, x, 26.4, 7.5); L.add('FU' + (i + 1), 2.5, 1.2, x, 31, 7.56, dark); screw(x, 33.2, 7.5, 0.7); screw(x, 18.8, 7.5, 0.7); led(x, 21.6, 7.6, 0.4, () => (C.fuse('FU' + (i + 1)) && on() ? 0xff3030 : 0x4a2222));
      return [pt('pw:B' + (i + 1), x, 33.2, 7.9, 'U'), pt('pw:C' + (i + 1), x, 18.8, 7.9, 'D')]; });
    M.box(12, 19, 1, 0x5d666d, 13, Y1, 0.6); M.box(10.5, 12, 7, 0x3f474d, 13, Y1, 1.6); M.box(7.4, 13, 5, 0x8a5a2b, 13, Y1, 2.4); M.box(10.5, 3.4, 2, 0xd9dde0, 13, 33.6, 6.6); M.box(10.5, 3.4, 2, 0xd9dde0, 13, 18.4, 6.6); L.add('T1', 3, 1.7, 13, 28.2, 8.65, { bg: '#3f474d', c: '#fff' }); L.add('480/120 V', 7, 1.5, 13, 26, 8.65, { bg: '#3f474d', c: '#fff' }); L.add('250 VA', 5, 1.3, 13, 24, 8.65, { bg: '#3f474d', c: '#fff' });
    const tt = (node, x, y, ex, lab, ly) => { screw(x, y, 8.6, 0.8); L.add(lab, 1.9, 1, x, y + ly, 8.66, grey); return pt(node, x, y, 9, ex); };
    const h1 = tt('pw:C1', 9.6, 34.2, 'U', 'H1', -1.4), h2 = tt('pw:C2', 16.4, 34.2, 'U', 'H2', -1.4), x1 = tt('pw:X1', 9.6, 17.8, 'D', 'X1', 1.4), x2 = tt('pw:X2', 16.4, 17.8, 'D', 'X2', 1.4);
    M.box(9, 20, 8, 0xd9dde0, 27.5, Y1, 1); L.add('PS1', 4, 1.7, 27.5, 28.6, 9.05, grey); L.add('24 V DC', 6, 1.6, 27.5, 26.4, 9.05, grey); led(27.5, 23.6, 9.1, 0.5, () => (on() && P.wiring.psuV(m) > 21 ? 0x3dff6e : 0x3a3326)); M.box(8, 3, 0.8, 0x3a7d44, 27.5, 34, 9); M.box(8, 3, 0.8, 0x3a7d44, 27.5, 18, 9);
    const ps = (node, x, y, ex, lab, ly) => { screw(x, y, 9.8, 0.8); L.add(lab, 1.7, 1.2, x, y + ly, 9.06, grey); return pt(node, x, y, 10.2, ex); };
    ps('PS+', 25.3, 34, 'U', '+', -2.3); ps('0V', 29.7, 34, 'U', '−', -2.3); const pL = ps('pw:X1', 25.3, 18, 'D', 'L', 2.3), pN = ps('pw:X2', 29.7, 18, 'D', 'N', 2.3);
    [0, 1].forEach(i => {
      run('c:B' + (i + 1), feed[i], cT[i][0], i, { via: -26, z: 3, r: 0.27, name: `control power wire L${i + 1}, to FU${i + 1}${ks ? ', taken ahead of the safety contactors' : ''}`, node: 'pw:B' + (i + 1), grp: 'L' + (i + 1) });
      run('c:' + (i + 1), cT[i][1], i ? h2 : h1, i, { via: 5.9, z: 3, r: 0.27, name: `control power wire, FU${i + 1} to T1 H${i + 1}`, node: 'pw:C' + (i + 1) });
    });
    run('x:1', x1, pL, 0, { z: 3.4, r: 0.27, color: COL.out, name: '120 V AC, from T1 X1 to PS1 L', node: 'pw:X1' }); run('x:2', x2, pN, 1, { z: 3.4, r: 0.27, color: COL.v0, name: 'neutral, from T1 X2 to PS1 N', node: 'pw:X2' });
    // the ground bar
    M.box(24, 3.4, 1.6, 0xb87333, 22, -14, 1.2); L.add('PE', 3, 1.5, 11.8, -10.9, 0.1, { bg: '#e9e4d4', c: '#1e6b2b' });
    const pe = []; for (let i = 0; i < 7; i++) { const x = 12.4 + i * 3.2; screw(x, -14, 2.8, 0.9); pe.push(pt('pw:PE', x, -14, 3.2, 'D', { r: 0.9 })); }
    straight('x:pe', [V3(16.4, 17.8, 9.2), V3(16.9, 15.6, 8), V3(17.3, 9.4, 5.6), V3(pe[2].x, 4, 3), V3(pe[2].x, -11, 3), V3(pe[2].x, -14, 3.4)], { color: GRN, r: 0.3, name: 'the bond from T1 X2 to the ground bar', node: 'pw:X2' });

    // One column for each branch
    const n = B0.length, colW = Math.min(17, (n > 3 ? 62 : 58) / Math.max(1, n)), dx = Math.min(3.2, colW / 3.7);
    let prev = bus;
    B0.forEach((b, j) => {
      const x = -52 + colW * (j + 0.5), w = dx * 3, wn = p => ({ grp: `${b.n}.${p}` });
      // fuses, or the branch breaker / motor protector
      if (b.cb) { M.box(w + 0.2, 11, 7, 0x2f3439, x, 4.3, 1); L.add(`${b.cb} ${b.prot === 'mpcb' && b.range ? b.range[0] + '-' + b.range[1] : b.fuseA} A`, w * 0.9, 1.4, x, 5.3, 8.05, dark); M.box(2, 4, 0.6, 0x15181b, x, 2.4, 8); led(x + w * 0.36, 2.4, 8.2, 0.4, () => (b.fuses.some(f => C.fuse(f)) && on() ? 0xff3030 : 0x4a2222)); }
      else three(p => { const fx = x + (p - 1) * dx; M.box(dx * 0.92, 11, 6.5, 0x2f3439, fx, 4.3, 1); M.box(dx * 0.55, 3.2, 0.7, 0xe7e1c9, fx, 4.2, 7.5); L.add(b.fuses[p], dx * 0.86, 1.1, fx, 6.7, 7.56, dark); led(fx, 1.7, 7.6, 0.38, () => (C.fuse(b.fuses[p]) && on() ? 0xff3030 : 0x4a2222)); });
      if (!b.cb) L.add(b.fuseA + ' A', dx * 0.8, 0.9, x, 4.6, 8.26, { bg: '#e7e1c9' });
      const node = ks ? 'pw:H' : 'pw:B', fz = b.cb ? 8 : 7.5, fT = three(p => { const fx = x + (p - 1) * dx; screw(fx, 8.3, fz, 0.68); return pt(node + (p + 1), fx, 8.3, fz + 0.4, 'U'); }), fB = three(p => { const fx = x + (p - 1) * dx; screw(fx, 0.1, fz, 0.68); return pt(`pw:F${b.n}.${p + 1}`, fx, 0.1, fz + 0.4, 'D'); });
      three(p => run(`h:${b.n}.${p + 1}`, prev[p], fT[p], p, { via: -26, name: `power wire L${p + 1}, to ${b.cb || b.fuses[p]}`, node: node + (p + 1), grp: 'L' + (p + 1) })); prev = fT;
      const down = (id, a, c, p, o) => straight(id, [V3(a.x, a.y, a.z), V3(a.x, a.y - 0.8, a.z + 0.3), V3(c.x, c.y + 0.8, c.z + 0.3), V3(c.x, c.y, c.z)], Object.assign({ color: PC[p] }, wn(p), o));
      if (b.kind === 'drive') {
        M.box(w + 1, 12.6, 8, 0x2a2f35, x, -10.6, 1); const vn = b.ld && /^VFD/.test(b.ld.k || '') ? b.ld.k : b.load; L.add(vn, 4, 1.6, x, -8, 9.05, { bg: '#2a2f35', c: '#fff' }); strip(x, -5.3, w + 0.6, 9); L.add(vn === b.load ? 'drive' : 'runs ' + b.load, 5, 1.6, x, -11, 9.05, { bg: '#2a2f35', c: '#fff' });
        const r = poles(x, -5, 9.3, dx, p => `pw:M${b.n}.${p + 1}`, 'U', ['R', 'S', 'T'], -1.25);
        three(p => down(`cab:${b.n}.${p + 1}`, fB[p], r[p], p, { name: `drive input wire L${p + 1}, ${b.cb || b.fuses[p]} to ${b.load}`, node: `pw:F${b.n}.${p + 1}` }));
        return;
      }
      // contactor and overload
      let last = fB;
      if (b.k) {
        const kh = b.ol ? 9.4 : 14.4, k = contactor(x, b.ol ? -7 : -9.6, kh, b.k, dx, p => `pw:F${b.n}.${p + 1}`, p => `pw:K${b.n}.${p + 1}`, () => { const v = C.branch(b.k); return !!(v && v.kin && on()); });
        three(p => down(`f:${b.n}.${p + 1}`, fB[p], k[0][p], p, { name: `power wire L${p + 1}, ${b.cb || b.fuses[p]} to ${b.k} terminal ${2 * p + 1}`, node: `pw:F${b.n}.${p + 1}` })); last = k[1];
      }
      if (b.ol) {
        const oy = -14.8; M.box(w + 0.6, 5.8, 7.4, 0x343a40, x, oy, 1); if (b.k) three(p => M.post(0.45, 1.6, 0xb87333, last[p].x, -12, 7)); // hangs on the contactor's load terminals
        label((g, tw, th) => { const v = C.viewOf(b.n), t = v && v.trip; g.fillStyle = '#343a40'; g.fillRect(0, 0, tw, th); g.fillStyle = '#fff'; g.font = '700 44px Arial'; g.textBaseline = 'middle'; g.fillText(b.ol, 8, th * 0.3); g.fillStyle = t ? '#ff7a1a' : '#2f9a4c'; g.fillRect(112, 6, 80, th * 0.44); g.fillStyle = '#fff'; g.font = '700 30px Arial'; g.fillText(t ? 'TRIP' : 'OK', t ? 116 : 130, th * 0.3); g.font = '600 32px Arial'; g.fillText(v ? `dial ${v.dial < 1 ? v.dial.toFixed(2) : v.dial.toFixed(1)} A` : '', 8, th * 0.76); }, w, 3, x, -14, 8.45);
        const rx = x + w * 0.39; M.cyl(0.95, 0.9, 0x2a6edb, rx, -14, 8.4, 20); L.add('R', 0.9, 0.9, rx, -14, 9.36, { bg: '#2a6edb', c: '#fff' }); hot('olreset:' + b.ol, 2.6, 2.8, 2, rx, -14, 8);
        last = three(p => { const px = x + (p - 1) * dx; screw(px, -16.6, 8.4, 0.7); return pt(`pw:O${b.n}.${p + 1}`, px, -16.6, 8.8, 'D'); });
      }
      // the load's terminal box, out at the machine: lid off, the three leads and the ground screw
      const bw = Math.min(colW - 1.2, w + 4), by = -33.6; M.box(bw, 11, 0.6, 0x59636b, x, by, 1); [[x - bw / 2, by, 0.5, 11], [x + bw / 2, by, 0.5, 11], [x, by + 5.5, bw + 0.5, 0.5], [x, by - 5.5, bw + 0.5, 0.5]].forEach(([a, c, d, e]) => M.box(d, e, 5, 0x6d7880, a, c, 1));
      M.post(1.5, 4, 0x24282c, x, -26.6, 3.4);
      label((g, tw, th) => { const v = C.viewOf(b.n), s = !on() || !v ? '' : v.hum ? 'HUMMING' : v.run ? (b.kind === 'heater' ? 'heating' : 'turning') : 'stopped'; g.fillStyle = '#f4f1e6'; g.fillRect(0, 0, tw, th); g.fillStyle = '#1d2328'; g.textBaseline = 'middle'; g.textAlign = 'center'; let f = 34; const t = `${b.load} ${b.what || ''}`; do { g.font = `700 ${f}px Arial`; f--; } while (g.measureText(t).width > tw - 10 && f > 11); g.fillText(t, tw / 2, th * 0.28); g.font = '700 30px Arial'; g.fillStyle = v && v.hum ? '#c0392b' : '#0a7a2a'; g.fillText(s, tw / 2, th * 0.72); }, bw - 1, (bw - 1) * 0.24, x, by - 3.9 + 0.2, 1.7);
      const tl = b.kind === 'heater' ? ['T1', 'T2', 'T3'] : ['T1', 'T2', 'T3'], mT = three(p => { const px = x + (p - 1) * dx; M.cyl(0.75, 1.4, 0xc9a45a, px, -31.4, 1.6); L.add(tl[p], 1.7, 0.9, px, -32.9, 1.75, grey); return pt(`pw:M${b.n}.${p + 1}`, px, -31.4, 3.1, 'U', { r: 0.75 }); });
      const gx = x + bw / 2 - 1.3, gy = -29.4; M.cyl(0.7, 0.8, GRN, gx, gy, 1.6); const gs = pt(`pw:M${b.n}.G`, gx, gy, 2.5, 'U', { r: 0.7 });
      three(p => straight(`cab:${b.n}.${p + 1}`, [V3(last[p].x, last[p].y, last[p].z), V3(last[p].x, last[p].y - 1.1, last[p].z), V3(last[p].x, -19.4, 5), V3(x + (p - 1) * 0.9, -22, 3.4), V3(x + (p - 1) * 0.9, -28, 3.4), V3(mT[p].x, -29.8, 3.4), V3(mT[p].x, -31.4, 3.2)], Object.assign({ color: PC[p], name: `${b.load} cable, ${tl[p]}`, node: last[p].node }, wn(p))));
      const g0 = pe[Math.min(6, 3 + j)], gl = -20.4 - 0.4 * (j % 3); straight(`gnd:${b.n}`, [V3(g0.x, g0.y, 3.4), V3(g0.x, -16.5, 3.4), V3(g0.x, gl, 1.2), V3(x + 1.9, gl, 1.2), V3(x + 1.9, -27, 3), V3(gx, gy + 0.8, 2.8), V3(gx, gy, 2.6)], { color: GRN, r: 0.3, name: `${b.load}'s ground wire, from the frame to the ground bar`, node: `pw:M${b.n}.G` });
    });
    return K.done(N);
  }
  function drawCpu(g, m) {
    const on = C.powered(); g.fillStyle = '#2a2f35'; g.fillRect(0, 0, 280, 806); g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = '700 32px Arial'; g.fillText('CompactLogix', 140, 60); g.fillStyle = '#9fb3c4'; g.font = '26px Arial'; g.fillText('5069-L320ER', 140, 98);
    g.textAlign = 'left'; g.fillStyle = '#ddd'; g.font = '30px Arial'; ['RUN', 'FORCE', 'PROG'].forEach((t, i) => g.fillText(t, 78, 278 + i * 66)); g.textAlign = 'center'; g.fillStyle = on ? '#0b1a24' : '#1a1f24'; g.fillRect(24, 470, 232, 70); g.fillStyle = '#7dd3ff'; g.font = '700 32px monospace'; g.fillText(on ? m.plc.mode : '', 140, 516);
    g.fillStyle = '#15191d'; [600, 690].forEach(y => { g.fillRect(90, y, 100, 66); }); g.fillStyle = '#9fb3c4'; g.font = '22px Arial'; g.fillText('A1', 56, 640); g.fillText('A2', 56, 730);
  }

  // ---------- The multimeter ----------
  const T = { meter: null, probe: {}, lead: {}, ring: {}, at: {}, pos: null, lcd: '- - -', warn: false, mode: 'V' };
  const DIR = { red: V3(0.34, -0.62, 0.7).normalize(), black: V3(-0.42, -0.55, 0.72).normalize() }, LEN = { red: 9.5, black: 6 };
  const MSZ = { w: 14, h: 22, z: 12.5 };
  function buildMeter() {
    const g = new THREE.Group(), M = Merger(); T.meter = g;
    M.box(MSZ.w, MSZ.h, 3.2, 0x2b2f33, 0, 0, 0); M.box(MSZ.w - 1.4, MSZ.h - 1.4, 0.6, 0xf2c200, 0, 0, 3.2);
    [[-2.6, 0x111111], [2.6, 0xe3262d]].forEach(([x, c]) => { M.cyl(1.15, 0.5, c, x, -8.4, 3.8); M.cyl(0.55, 0.52, 0x050505, x, -8.4, 3.8); });
    M.cyl(3.4, 0.3, 0x14181b, 0, -2, 3.8, 28); g.add(M.mesh());
    const face = canvasTex(504, 760, d => {
      d.fillStyle = '#f2c200'; d.fillRect(0, 0, 504, 760); d.fillStyle = '#14200f'; d.fillRect(20, 24, 464, 236); d.fillStyle = T.warn ? '#e6b9a4' : '#b9c7a4'; d.fillRect(32, 36, 440, 212);
      d.fillStyle = '#14200f'; d.textAlign = 'right'; let f = 120; do { d.font = `700 ${f}px ui-monospace, Consolas, monospace`; f -= 4; } while (d.measureText(T.lcd).width > 410 && f > 24); d.textBaseline = 'middle'; d.fillText(T.lcd, 458, 150);
      d.textAlign = 'center'; MODE.forEach((k, i) => { const on = T.mode === k; if (on) { d.fillStyle = '#14200f'; d.fillRect(26 + i * 114, 276, 108, 66); } d.fillStyle = on ? '#e7ff9c' : '#222'; d.font = '700 46px Arial'; d.fillText(MODE_TXT[k], 80 + i * 114, 310); });
      d.fillStyle = '#222'; d.font = '700 24px Arial'; d.fillText('COM', 158, 748); d.fillText('VΩA', 345, 748);
    });
    g.add(plane(MSZ.w - 1.6, MSZ.h - 1.6 + 0.0, face, 0, 0, 3.82)); T.face = face;
    const k = new THREE.Group(); const kb = new THREE.Mesh(new THREE.CylinderGeometry(2.7, 3, 1, 26), new THREE.MeshStandardMaterial({ color: lin(0x33393f), roughness: 0.5 })); kb.rotation.x = Math.PI / 2; k.add(kb);
    const nb = new THREE.Mesh(new THREE.BoxGeometry(0.7, 4.6, 0.8), new THREE.MeshStandardMaterial({ color: lin(0xe8eef3) })); nb.position.set(0, 0.4, 0.8); k.add(nb); k.position.set(0, -2, 4.6); g.add(k); T.knob = k;
    T.box = new THREE.Mesh(new THREE.BoxGeometry(MSZ.w, MSZ.h, 5)); T.box.position.set(0, 0, 2.5); T.box.visible = false; g.add(T.box);
    g.traverse(o => { if (o.isMesh) o.castShadow = true; }); scene.add(g);
    for (const c of ['red', 'black']) {
      const col = c === 'red' ? 0xe3262d : 0x15181b, pg = new THREE.Group(), len = LEN[c], Q = (r1, r2, h, cc, y, met) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, 14), new THREE.MeshStandardMaterial({ color: lin(cc), roughness: met ? 0.3 : 0.55, metalness: met ? 0.6 : 0 })); o.position.y = y; o.castShadow = true; pg.add(o); };
      if (c === 'red') { Q(0.24, 0.05, 1.8, 0xe9edf0, 0.9, true); Q(0.95, 0.95, 0.3, col, 1.95); Q(0.55, 0.62, len - 3, col, 2 + (len - 3) / 2); Q(0.32, 0.55, 1, col, len - 0.5); }
      else { // an alligator clip, so it can stay on 0 V by itself
        [-1, 1].forEach(s => { const j = new THREE.Mesh(new THREE.BoxGeometry(0.34, 2.3, 0.8), new THREE.MeshStandardMaterial({ color: lin(0xc9ced2), roughness: 0.35, metalness: 0.5 })); j.position.set(s * 0.32, 1.1, 0); j.rotation.z = -s * 0.16; j.castShadow = true; pg.add(j); }); Q(0.75, 0.95, 2.6, col, 3.3); Q(0.34, 0.75, 1.4, col, 5.3);
      }
      pg.quaternion.setFromUnitVectors(V3(0, 1, 0), DIR[c]); scene.add(pg); T.probe[c] = pg;
      T.lead[c] = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ color: lin(col), roughness: 0.6 })); T.lead[c].castShadow = true; T.lead[c].frustumCulled = false; scene.add(T.lead[c]);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.16, 8, 26), new THREE.MeshBasicMaterial({ color: c === 'red' ? 0xff4a4a : 0x222222 })); ring.visible = false; scene.add(ring); T.ring[c] = ring;
    }
    const cg = new THREE.Group(), cm = (g, c, y, z) => { const o = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: lin(c), roughness: 0.55 })); o.position.set(0, y, z || 0); o.castShadow = true; cg.add(o); return o; };
    cm(new THREE.TorusGeometry(1.7, 0.42, 10, 28), 0xe3262d, 0); cm(new THREE.BoxGeometry(2.4, 5.4, 1.5), 0x2b2f33, 4.6); cm(new THREE.BoxGeometry(1.7, 3.6, 1.56), 0xf2c200, 4.9); cm(new THREE.CylinderGeometry(0.34, 0.6, 1.2, 10), 0x15181b, 7.8);
    cg.visible = false; scene.add(cg); T.clamp = cg;
    T.hint = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.22, 8, 28), new THREE.MeshBasicMaterial({ color: lin(0xffb000) })); T.hint.visible = false; scene.add(T.hint);
    let p = null; try { p = JSON.parse(localStorage.getItem('plcfactory.meterpos')); } catch (e) { /* default place */ }
    T.pos = p && isFinite(p.x) && isFinite(p.y) ? { x: clamp(p.x, -50, 50), y: clamp(p.y, -29, 31) } : { x: 49.6, y: -12 };
  }
  // On the 480 V side with the dial on A, the red lead is the clamp: it goes around a wire, not on a screw
  const clamping = () => !!C && C.side === 'pw' && P.meter.S(C.m).mode === 'A';
  // Where a lead's tip is: on a point, or where you left it
  function tipOf(c) {
    const q = T.at[c]; if (q && q.p) return V3(q.p.x, q.p.y, q.p.z);
    return q && q.free ? q.free.clone() : V3(T.pos.x + (T.pos.x > 0 ? -12 : 10) + (c === 'red' ? 0 : -3), T.pos.y + (c === 'red' ? 2 : -3), MSZ.z);
  }
  function placeLeads() {
    T.meter.position.set(T.pos.x, T.pos.y, MSZ.z);
    for (const c of ['red', 'black']) {
      const t = tipOf(c), h = t.clone().addScaledVector(DIR[c], LEN[c]), j = V3(T.pos.x + (c === 'red' ? 2.6 : -2.6), T.pos.y - 8.4, MSZ.z + 4.3), d = h.distanceTo(j), sag = 3 + d * 0.16;
      T.probe[c].position.copy(t); if (c === 'red') { const cl = clamping(); T.probe.red.visible = !cl; T.clamp.visible = cl; if (cl) { // the jaws close around the wire: their axis runs along it
        const ax = (T.at.red && T.at.red.dir) || V3(0, 1, 0), y = DIR.red.clone().addScaledVector(ax, -DIR.red.dot(ax)).normalize(); T.clamp.position.copy(t); T.clamp.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(V3(0, 0, 0).crossVectors(y, ax), y, ax)); h.copy(t).addScaledVector(y, 8.4); } }
      const cu = new THREE.CubicBezierCurve3(j, V3(j.x, j.y - sag * 0.7, j.z + 3 + sag * 0.35), h.clone().addScaledVector(DIR[c], 3 + sag * 0.5).add(V3(0, -sag * 0.55, 0)), h);
      T.lead[c].geometry.dispose(); T.lead[c].geometry = tube(cu.getPoints(26), 0.3, 7);
      const q = T.at[c], r = T.ring[c]; r.visible = !!(q && q.p) && !(c === 'red' && clamping()); if (q && q.p) r.position.set(q.p.x, q.p.y, q.p.z + 0.1);
    }
    dirty = true;
  }
  // Follow meter.js: the leads can also be moved by the buttons beside the drawing
  // The clamp around a wire: at the part of it nearest to where you hold it (or on its longest open run)
  function around(w, x, y) {
    let best = null, bd = 1e9; for (let i = 1; i < w.path.length; i++) { const a = w.path[i - 1], b = w.path[i], l = a.distanceTo(b); if (l < 0.05) continue;
      if (x === undefined) { const s = -l - (a.z + b.z) * 0.2; if (s < bd) { bd = s; best = [a, b, 0.5]; } continue; }
      const p = scr(a), q = scr(b), dx = q.x - p.x, dy = q.y - p.y, k = clamp(((x - p.x) * dx + (y - p.y) * dy) / (dx * dx + dy * dy || 1), 0, 1), d = Math.hypot(x - p.x - dx * k, y - p.y - dy * k); if (d < bd) { bd = d; best = [a, b, k]; } }
    const p = best[0].clone().lerp(best[1], best[2]); return { node: w.node, wire: w, p, dir: best[1].clone().sub(best[0]).normalize() };
  }
  function follow() {
    const s = P.meter.S(C.m);
    for (const c of ['red', 'black']) {
      if (drag && drag.kind === 'probe' && drag.c === c) continue;
      const node = s[c], q = T.at[c];
      if (!node) { if (q && q.p) T.at[c] = { free: V3(q.p.x, q.p.y - 3, q.p.z + 5) }; continue; }
      if (c === 'red' && clamping()) { if (q && q.wire && q.node === node) continue; const w = B.wires.find(x => x.node === node); if (w) { T.at.red = around(w); continue; } }
      if (q && q.p && q.node === node && B.idx[node] && B.idx[node].includes(q.p)) continue;
      if (q && q.p && q.node === node && !B.idx[node] && q.p === B.field[node]) continue;
      const l = B.idx[node], p = l ? l.slice().sort((a, b) => Math.hypot(a.x - T.pos.x, a.y - T.pos.y) - Math.hypot(b.x - T.pos.x, b.y - T.pos.y))[0] : B.field[node];
      T.at[c] = p ? { node, p } : {};
    }
  }

  // ---------- Screen and camera ----------
  function init() {
    if (R || dead) return !dead;
    try { R = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' }); } catch (e) { dead = true; return false; }
    R.setPixelRatio(Math.min(2, root.devicePixelRatio || 1)); R.outputEncoding = THREE.sRGBEncoding; R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap; R.autoClear = false;
    cv = R.domElement; cv.addEventListener('webglcontextlost', e => { e.preventDefault(); dead = true; if (C) C.failed(); });
    scene = new THREE.Scene(); scene.background = new THREE.Color(0x10161b); cam = new THREE.PerspectiveCamera(32, 1, 4, 500);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x9a958a, 0.75)); const s = new THREE.DirectionalLight(0xffffff, 0.75); s.position.set(-45, 65, 110); s.castShadow = true; s.shadow.mapSize.set(2048, 2048); Object.assign(s.shadow.camera, { left: -72, right: 72, top: 58, bottom: -58, near: 20, far: 260 }); s.shadow.bias = -0.0012; s.shadow.normalBias = 0.12; scene.add(s);
    host = document.createElement('div'); host.className = 'p3'; host.appendChild(cv);
    ui = document.createElement('div'); ui.className = 'p3-ui';
    ui.innerHTML = '<div class="p3-bar"><button data-p3="fit">Whole panel</button><button data-p3="wide" aria-pressed="false">Wide view</button><button data-p3="ppe" hidden>Put on PPE</button><button data-p3="flat">Flat drawing</button></div><div class="p3-cap" hidden><span></span><button data-p3="clear" aria-label="Close">✕</button></div><div class="p3-mag" hidden><i></i><b></b></div>';
    host.appendChild(ui); buildMeter(); bind(); return true;
  }
  const maxDist = () => view.fit * 1.12;
  function resize() {
    const w = Math.max(1, host.clientWidth), h = Math.max(1, host.clientHeight); if (w === size.w && h === size.h) return;
    const was = Math.abs(view.dist - view.fit) < 0.5; size = { w, h }; R.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix();
    const t = Math.tan(cam.fov * Math.PI / 360); const top = h < 520 ? 38 : 50, free = (h - top) / h; view.fit = Math.max(41.5 / t / free, 60 / t / cam.aspect) + 8; const room = view.fit * t * (1 - 0) - 41.5; view.home = 1 + clamp(room < 0 ? 0 : (top / h) * view.fit * t - Math.max(0, room - (top / h) * view.fit * t), 0, 6); if (was || view.dist > maxDist()) { view.dist = view.fit; view.tx = 0; view.ty = view.home; } dirty = true;
  }
  function aim() {
    view.yaw = clamp(view.yaw, -1.05, 1.05); view.pitch = clamp(view.pitch, -0.9, 0.9); view.dist = clamp(view.dist, 22, maxDist()); view.tx = clamp(view.tx, -56, 56); view.ty = clamp(view.ty, -38, 40);
    const cp = Math.cos(view.pitch); cam.position.set(view.tx + view.dist * Math.sin(view.yaw) * cp, view.ty + view.dist * Math.sin(view.pitch), 5 + view.dist * Math.cos(view.yaw) * cp); cam.lookAt(view.tx, view.ty, 5); cam.updateMatrixWorld(true);
  }
  const fit = () => { Object.assign(view, { yaw: 0, pitch: 0, dist: view.fit, tx: 0, ty: view.home || 1 }); dirty = true; };
  const scr = v => { const q = V3(v.x, v.y, v.z).project(cam); return { x: (q.x + 1) / 2 * size.w, y: (1 - q.y) / 2 * size.h }; };
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  const aimRay = (x, y) => { ndc.set(x / size.w * 2 - 1, 1 - y / size.h * 2); ray.setFromCamera(ndc, cam); };
  const onPlane = (x, y, z) => { aimRay(x, y); const o = ray.ray.origin, d = ray.ray.direction, k = (z - o.z) / (Math.abs(d.z) < 1e-3 ? -1e-3 : d.z); return V3(o.x + d.x * k, o.y + d.y * k, z); };
  function render() {
    aim(); R.setScissorTest(false); R.setViewport(0, 0, size.w, size.h); R.clear(); R.render(scene, cam);
    const mg = ui.querySelector('.p3-mag'), d = drag && drag.kind === 'probe' && drag.touch && drag.moved ? drag : null;
    mg.hidden = !d; if (!d) return;
    // the magnified view: what is under the probe tip, so the finger doesn't hide it
    const S = 132, left = d.tx > size.w / 2, x = left ? 10 : size.w - S - 10, y = 56, z = Math.max(2.2, 24 * 1.6 / (S / 2) * 3), sw = S / z;
    mg.style.left = x + 'px'; mg.style.top = y + 'px'; mg.style.width = mg.style.height = S + 'px'; mg.querySelector('b').textContent = d.snap ? C.name(d.snap.node) : 'not on metal';
    cam.setViewOffset(size.w, size.h, d.tx - sw / 2, d.ty - sw / 2, sw, sw); R.setScissorTest(true); R.setScissor(x, size.h - y - S, S, S); R.setViewport(x, size.h - y - S, S, S); R.shadowMap.autoUpdate = false; R.clear(); R.render(scene, cam); R.shadowMap.autoUpdate = true; R.setScissorTest(false); cam.clearViewOffset();
  }
  function loop() { raf = 0; if (!C) return; resize(); if (dirty) { dirty = false; render(); } raf = requestAnimationFrame(loop); }

  // ---------- Hands ----------
  const ptr = new Map(); let drag = null, pinch = null, lastTap = null;
  const xy = e => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const segD = (p, a, b) => { const dx = b.x - a.x, dy = b.y - a.y, k = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1); return Math.hypot(p.x - a.x - dx * k, p.y - a.y - dy * k); };
  function nearPoint(x, y, r) { let best = null, bd = r; for (const p of B.pts) { const s = scr(p), d = Math.hypot(s.x - x, s.y - y); if (d < bd) { bd = d; best = p; } } return best; }
  function nearWire(x, y, r, clampOnly) {
    let best = null, bd = r;
    for (const w of B.wires) { if (clampOnly && !w.node) continue; let a = scr(w.path[0]); for (let i = 1; i < w.path.length; i++) { const b = scr(w.path[i]), d = segD({ x, y }, a, b) - (w.path[i].z > 6 ? 1 : 0); if (d < bd) { bd = d; best = w; } a = b; } }
    return best;
  }
  function bind() {
    cv.style.touchAction = 'none'; cv.addEventListener('contextmenu', e => e.preventDefault());
    cv.addEventListener('pointerdown', e => {
      if (!C) return; e.preventDefault(); const q = xy(e), touch = e.pointerType !== 'mouse'; try { cv.setPointerCapture(e.pointerId); } catch (er) { /* fine */ } ptr.set(e.pointerId, q);
      if (ptr.size === 2) { endDrag(); const [a, b] = [...ptr.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; return; }
      if (ptr.size > 2) return;
      aim(); drag = { kind: 'cam', id: e.pointerId, x0: q.x, y0: q.y, x: q.x, y: q.y, touch, moved: false, pan: e.button === 2 || e.button === 1 };
      if (drag.pan) return;
      let bd = touch ? 24 : 11; for (const c of ['red', 'black']) { const t = tipOf(c), a = scr(t), b = scr(t.clone().addScaledVector(DIR[c], LEN[c])), d = segD(q, a, b); if (d < bd) { bd = d; Object.assign(drag, { kind: 'probe', c, ox: a.x - q.x, oy: a.y - q.y }); } }
      if (drag.kind === 'cam') { aimRay(q.x, q.y); T.meter.updateMatrixWorld(true); const h = ray.intersectObject(T.box)[0]; if (h) { const w = onPlane(q.x, q.y, MSZ.z + 5); Object.assign(drag, { kind: 'meter', dx: T.pos.x - w.x, dy: T.pos.y - w.y }); } }
    });
    cv.addEventListener('pointermove', e => {
      if (!C || !ptr.has(e.pointerId)) return; const q = xy(e); ptr.set(e.pointerId, q);
      if (pinch && ptr.size >= 2) {
        const [a, b] = [...ptr.values()], d = Math.hypot(a.x - b.x, a.y - b.y), x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
        zoomAt(pinch.d / Math.max(10, d), x, y); pan(x - pinch.x, y - pinch.y); pinch = { d, x, y }; dirty = true; return;
      }
      if (!drag || drag.id !== e.pointerId) return;
      if (!drag.moved) { if (Math.hypot(q.x - drag.x0, q.y - drag.y0) < (drag.touch ? 8 : 4)) return; drag.moved = true; }
      const dx = q.x - drag.x, dy = q.y - drag.y; drag.x = q.x; drag.y = q.y;
      if (drag.kind === 'cam') { if (drag.pan) pan(dx, dy); else { view.yaw -= dx * 0.0055; view.pitch += dy * 0.0055; } }
      else if (drag.kind === 'meter') { const w = onPlane(q.x, q.y, MSZ.z + 5); T.pos = { x: clamp(w.x + drag.dx, -52, 52), y: clamp(w.y + drag.dy, -29, 32) }; placeLeads(); }
      else moveProbe(q);
      dirty = true;
    });
    const up = e => {
      if (!ptr.has(e.pointerId)) return; ptr.delete(e.pointerId); if (pinch) { if (ptr.size < 2) pinch = null; drag = null; dirty = true; return; }
      if (!drag || drag.id !== e.pointerId || !C) return; const d = drag;
      if (!d.moved && e.type === 'pointerup') { drag = null; if (!d.pan) tap(d); } else endDrag();
      dirty = true;
    };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('wheel', e => { if (!C) return; e.preventDefault(); const q = xy(e); aim(); zoomAt(Math.exp(clamp(e.deltaY, -240, 240) * 0.0012), q.x, q.y); dirty = true; }, { passive: false });
    ui.addEventListener('click', e => { const b = e.target.closest('[data-p3]'); if (!b || !C) return; const k = b.dataset.p3; if (k === 'fit') fit(); else if (k === 'flat') C.flat(); else if (k === 'ppe') C.ppe(); else if (k === 'clear') pick(null); else if (k === 'wide') { const on = C.wide(); b.setAttribute('aria-pressed', on); b.textContent = on ? 'Show meter buttons' : 'Wide view'; } });
  }
  function zoomAt(f, x, y) { const d0 = view.dist, a = onPlane(x, y, 5); view.dist = clamp(d0 * f, 22, maxDist()); const k = 1 - view.dist / d0; view.tx += (a.x - view.tx) * k; view.ty += (a.y - view.ty) * k; if (view.dist >= maxDist() * 0.99) { view.tx *= 0.7; view.ty = view.home + (view.ty - view.home) * 0.7; } aim(); }
  function pan(dx, dy) { const s = view.dist * 2 * Math.tan(cam.fov * Math.PI / 360) / size.h; view.tx -= dx * s; view.ty += dy * s; aim(); }
  // Drag a probe: the tip keeps its distance from your finger (on a touch screen at least 46 px above it), and snaps to a screw
  function moveProbe(q) {
    const d = drag; if (d.touch && d.oy > -46) d.oy = Math.max(-46, d.oy - 6); if (d.touch) { const l = Math.hypot(d.ox, d.oy); if (l > 120) { d.ox *= 0.93; d.oy *= 0.93; } }
    const x = q.x + d.ox, y = q.y + d.oy, cl = d.c === 'red' && clamping(), w = cl ? nearWire(x, y, d.touch ? 16 : 11, true) : null, on = w ? around(w, x, y) : null, p = cl ? on && on.p : nearPoint(x, y, d.touch ? 20 : 13); d.tx = x; d.ty = y;
    if (p) { const s = scr(p); d.tx = s.x; d.ty = s.y; }
    const was = d.key, now = cl ? w : p; d.key = now; d.snap = cl ? on : p;
    if (now !== was || !d.off) {
      clearTimeout(d.tm); const s = P.meter.S(C.m); if (s[d.c]) { s[d.c] = null; C.changed(); } d.off = true;
      if (now && !(C.unsafe && C.unsafe(now.node))) d.tm = setTimeout(() => { if (drag === d && d.key === now) touch(d.c, d.snap); }, 110);
    }
    T.at[d.c] = cl && on ? on : p ? { node: p.node, p } : { free: onPlane(x, y, 10) }; placeLeads();
  }
  function touch(c, p) { const s = P.meter.S(C.m); if (s[c] === p.node) return; const hold = p.wire ? p : { node: p.node, p }; const nx = s.next; s.next = c; P.meter.place(C.m, p.node); if (nx && nx !== c) s.next = nx; if (s[c] === p.node) T.at[c] = hold; else { const f = hold.p; T.at[c] = { free: V3(f.x + 2, f.y - 3, f.z + 6) }; } C.changed(); placeLeads(); }
  function endDrag() {
    const d = drag; drag = null; if (!d) return;
    if (d.kind === 'probe' && d.moved) { clearTimeout(d.tm); if (d.snap) touch(d.c, d.snap); placeLeads(); }
    if (d.kind === 'meter' && d.moved) { try { localStorage.setItem('plcfactory.meterpos', JSON.stringify(T.pos)); } catch (e) { /* fine */ } }
  }
  function tap(d) {
    const x = d.x0, y = d.y0, now = Date.now(), s = P.meter.S(C.m);
    if (lastTap && now - lastTap.t < 330 && Math.hypot(lastTap.x - x, lastTap.y - y) < 26) { // double tap: go close, or back to the whole panel
      if (lastTap.s) { s.red = lastTap.s.red; s.black = lastTap.s.black; s.next = lastTap.s.next; } if (lastTap.w !== undefined) pick(lastTap.w); lastTap = null;
      if (view.dist > view.fit * 0.6) zoomAt(view.fit * 0.32 / view.dist, x, y); else fit(); C.changed(); return;
    }
    lastTap = { t: now, x, y };
    if (d.kind === 'meter') { lastTap = null; const w = scr(T.meter.localToWorld(V3(-6.2, 0, 4))), e = scr(T.meter.localToWorld(V3(6.2, 0, 4))), px = e.x - w.x, l = T.meter.worldToLocal(onPlane(x, y, MSZ.z + 4)); const big = px > 130 && l.y > 0 && l.y < 3; C.mode(big ? MODE[clamp(Math.floor((l.x + 6.2) / 3.1), 0, 3)] : MODE[(MODE.indexOf(s.mode) + 1) % 4]); return; }
    const cw = clamping() ? nearWire(x, y, d.touch ? 16 : 9, true) : null; if (cw) { lastTap = null; touch('red', around(cw, x, y)); return; }
    const p = nearPoint(x, y, d.touch ? 20 : 11);
    if (p) { lastTap.s = { red: s.red, black: s.black, next: s.next }; const c = s.next === 'black' ? 'black' : 'red'; s.next = c; P.meter.place(C.m, p.node); if (s[c] === p.node) T.at[c] = { node: p.node, p }; C.changed(); return; }
    aimRay(x, y); const h = ray.intersectObjects(B.hits.children)[0], w = nearWire(x, y, d.touch ? 13 : 7);
    if (h && !(w && /^(q1|view:)/.test(h.object.userData.hot) && false)) { lastTap = null; C.hot(h.object.userData.hot); return; }
    lastTap.w = B.sel; pick(w);
  }
  // Tap a wire: its whole run lights up and the rest go faint (not at the Controls engineer level)
  function pick(w) {
    const cap = ui.querySelector('.p3-cap'); B.sel = w || null; const eng = C.level() === 3;
    const same = q => w && !eng && (q === w || (w.grp && q.grp === w.grp) || (w.loop && !/^cab:.*:[pnb]$/.test(w.id) && q.loop === w.loop && !/^cab:.*:[pnb]$/.test(q.id)));
    for (const q of B.wires) { const on = same(q); q.mat.emissive.set(on ? q.color : 0); if (on) { q.mat.emissive.convertSRGBToLinear(); q.mat.emissiveIntensity = 0.9; } q.mat.transparent = !!(w && !eng && !on); q.mat.opacity = q.mat.transparent ? 0.13 : 1; q.mat.depthWrite = !q.mat.transparent; q.mesh.castShadow = !q.mat.transparent; q.mat.needsUpdate = true; }
    cap.hidden = !w; if (w) cap.querySelector('span').textContent = eng ? 'At the Controls engineer level you trace wires by their numbers.' : caption(w); dirty = true;
  }
  function caption(w) {
    let t = w.name || 'wire'; const d = w.loop && w.loop.d; if (d && !/^cab:.*:[pnb]$/.test(w.id)) t = `Wire ${d.line}, ${d.tag}: ${d.isIn === false || !w.loop.isIn ? `${d.addr} to X1-${d.term}, then out to ${d.dev}` : `${d.dev} to X1-${d.term}, then to ${d.addr}`}`;
    if (w.grp && w.grp[0] === 'L') t += ` (${['brown', 'orange', 'yellow'][+w.grp[1] - 1]} is L${w.grp[1]})`; if (w.cut) t += ' (its end is not landed on anything)'; t = C.text(t); return t[0].toUpperCase() + t.slice(1);
  }

  // ---------- For cabinet.js ----------
  function wipe() { if (!B) return; scene.remove(B.G); B.G.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } }); B.hits.children.forEach(o => o.geometry.dispose()); B = null; }
  const key = m => { if (C.side === 'pw') return m.id + '|pw|' + JSON.stringify(P.power.net(m).B.map(b => [b.cb, b.fuseA])); const md = P.wiring.modes(m); return m.id + '|' + C.level() + '|' + (C.level() === 1 ? Object.keys(md).filter(k => k.startsWith('scr:')).sort().join() : ''); };
  // ctx: what the panel shows and what a tap does (see cabinet.js). Returns the element to put on screen, or null.
  function show(ctx) {
    if (!init()) return null; const fresh = !C || C.m !== ctx.m || C.side !== ctx.side; C = ctx;
    if (fresh) { T.at = {}; wipe(); fit(); ui.querySelector('.p3-cap').hidden = true; }
    size = { w: 0, h: 0 }; const wb = ui.querySelector('[data-p3=wide]'); wb.textContent = 'Wide view'; wb.setAttribute('aria-pressed', false); if (!raf) raf = requestAnimationFrame(loop); sync(); return host;
  }
  function sync() {
    if (!C) return; const m = C.m, k = key(m), N = C.side === 'pw' ? P.power.net(m) : P.wiring.net(m);
    if (!B || B.net !== N || B.key !== k) { wipe(); B = C.side === 'pw' ? buildPower(m) : build(m); B.key = k; { const s = P.meter.S(m), gone = q => q && !B.idx[q] && !B.field[q]; if (gone(s.red)) s.red = null; if (gone(s.black)) s.black = '0V'; T.clampOn = clamping(); } scene.add(B.G); ui.querySelector('.p3-cap').hidden = true; for (const c of ['red', 'black']) if (T.at[c] && T.at[c].p) T.at[c] = {}; if (drag) { clearTimeout(drag.tm); drag = null; } dirty = true; }
    let ch = false; B.leds.forEach((q, i) => { const v = q.fn(); if (B.ledv[i] !== v) { B.ledv[i] = v; B.li.setColorAt(i, lin(v)); ch = true; } }); if (ch) { B.li.instanceColor.needsUpdate = true; dirty = true; }
    const st = `${C.powered()}|${m.plc.mode}`; if (B.st !== st) { B.st = st; if (B.live.cpu) B.live.cpu.redraw(); if (B.live.ds) { B.live.ds.rotation.z = C.powered() ? 0 : Math.PI / 2; B.live.q1.position.y = C.powered() ? 27 : 23.8; } else B.live.q1.position.y = C.powered() ? 23 : 19; B.live.q1.material.color.copy(lin(C.powered() ? 0xd42020 : 0x6c1d1d)); dirty = true; }
    (B.live.k || []).forEach(q => { const z = (q.kin ? q.kin() : C.kin(q.n, q.d.k)) ? q.z - 0.75 : q.z; if (q.arm.position.z !== z) { q.arm.position.z = z; q.arm.material.color.copy(lin(z === q.z ? 0x1f2428 : 0x3dbb5e)); dirty = true; } });
    if (B.live.txt) { const k2 = C.powKey(); if (B.powKey !== k2) { B.powKey = k2; B.live.txt.forEach(t => t.redraw()); dirty = true; } }
    const a = C.anaKey(); if (B.live.ana && B.anaKey !== a) { B.anaKey = a; B.live.ana.forEach(t => t.redraw()); dirty = true; }
    const v = C.vfd(); if (B.live.vfd && B.vfd !== v) { B.vfd = v; B.live.vfd.redraw(); dirty = true; }
    const s = P.meter.S(m), cl = clamping(); if (T.clampOn !== cl) { T.clampOn = cl; s.red = null; T.at.red = {}; B.leadKey = null; } const pb = ui.querySelector('[data-p3=ppe]'); pb.hidden = C.side !== 'pw'; pb.setAttribute('aria-pressed', !!s.ppe); pb.textContent = s.ppe ? 'PPE on' : 'Put on PPE';
    const r = P.meter.reading(m); if (T.lcd !== r.text || T.mode !== s.mode || T.warn !== !!r.warn) { T.lcd = r.text; T.mode = s.mode; T.warn = !!r.warn; T.face.redraw(); T.knob.rotation.z = [0.9, 0.3, -0.3, -0.9][MODE.indexOf(s.mode)]; dirty = true; }
    follow(); const kk = JSON.stringify([s.red, s.black, T.pos]) + !!drag; if (B.leadKey !== kk) { B.leadKey = kk; placeLeads(); }
    const hp = s.hint && s.hintAt && B.idx[s.hintAt] ? B.idx[s.hintAt][0] : null; if (T.hint.visible !== !!hp || (hp && T.hint.position.x !== hp.x)) { T.hint.visible = !!hp; if (hp) T.hint.position.set(hp.x, hp.y, hp.z + 0.1); dirty = true; }
  }
  function hide() { if (drag) clearTimeout(drag.tm); drag = pinch = null; ptr.clear(); C = null; wipe(); if (raf) cancelAnimationFrame(raf); raf = 0; }
  // For the tests: where things are on the screen, and what was built
  const probe = () => ({ size, view: Object.assign({}, view), points: B.pts.map(p => Object.assign({ node: p.node, cx: p.x, cy: p.y, end: !!p.end, loose: !!p.loose }, scr(p))), wires: B.wires.map(w => ({ id: w.id, node: w.node, n: w.path.length, mid: scr(w.path[Math.floor(w.path.length / 2)]), a: w.path[0], b: w.path[w.path.length - 1], bad: w.path.some(q => !isFinite(q.x + q.y + q.z)) })), hot: B.hits.children.map(o => Object.assign({ id: o.userData.hot }, scr(o.position))),
    tip: { red: scr(tipOf('red')), black: scr(tipOf('black')) }, handle: { red: scr(tipOf('red').addScaledVector(DIR.red, 6)), black: scr(tipOf('black').addScaledVector(DIR.black, 4)) }, meter: scr(V3(T.pos.x, T.pos.y + 6, MSZ.z + 5)), lcd: T.lcd, side: C.side, clamp: T.clamp.visible, sel: B.sel && B.sel.id, calls: R.info.render.calls, tris: R.info.render.triangles });
  P.panel3d = { show, sync, hide, ok: () => !dead, probe, draw: () => { aim(); render(); } };
})(window);
