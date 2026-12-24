/* PLC Factory - step 6: the hall of your own factory, in 3D. Adds buildFactory(), hallGoal(), refreshBoard() and
 * facUpdate() to Scene3D. Where things stand (walls, switchboard, compressor room, docks, job board) comes from
 * FACTORY.HALL in factory.js, so the tests, the walk limits and the 3D world agree on it.
 * Interactions go through cb.press('factory', action, down): 'jobboard', 'msb', 'compressor' (and the piping's
 * 'pv:', 'hoa:' and 'tank:' presses, from pipehall.js).
 */
(function (root) {
  'use strict';
  const P = root.PLCF, K = P.sceneKit, S3 = P.Scene3D;
  if (!K || !S3 || !P.FACTORY) return;
  const THREE = K.THREE, at = K.at, mat = K.mat, box = K.box, cyl = K.cyl, signTexture = K.signTexture;
  const F = P.FACTORY, H = P.SITE ? P.SITE.hall() : F.HALL, M = F.MSB;
  const ID = 'factory';

  // ---------- Textures drawn on a canvas ----------
  function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function tex(c) { const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; t.anisotropy = 4; return t; }
  // Words that fit a width: shrink the font until they do
  function fit(g, text, x, y, maxW, px, weight) {
    let s = px; g.font = `${weight || 600} ${s}px Barlow, sans-serif`;
    while (s > 12 && g.measureText(text).width > maxW) { s -= 2; g.font = `${weight || 600} ${s}px Barlow, sans-serif`; }
    g.fillText(text, x, y);
  }
  function plainSign(text, bg, fg, w, h) {
    const c = canvas(w || 512, h || 128), g = c.getContext('2d');
    g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height); g.fillStyle = fg; g.textAlign = 'center';
    fit(g, text, c.width / 2, c.height * 0.68, c.width - 30, Math.round(c.height * 0.56), 800);
    return tex(c);
  }
  function rollDoorTexture() {
    const c = canvas(256, 256), g = c.getContext('2d');
    g.fillStyle = '#a7b0b7'; g.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 14) { g.fillStyle = '#8b949b'; g.fillRect(0, y, 256, 3); g.fillStyle = '#bcc4ca'; g.fillRect(0, y + 3, 256, 2); }
    g.fillStyle = '#3a4046'; g.fillRect(0, 244, 256, 12);
    return tex(c);
  }
  function hatchTexture(text) {
    const c = canvas(512, 160), g = c.getContext('2d');
    g.fillStyle = '#1d1f21'; g.fillRect(0, 0, 512, 160);
    g.strokeStyle = '#e8b800'; g.lineWidth = 16;
    for (let x = -160; x < 512 + 160; x += 44) { g.beginPath(); g.moveTo(x, 160); g.lineTo(x + 160, 0); g.stroke(); }
    g.fillStyle = '#1d1f21'; g.fillRect(96, 46, 320, 68);
    g.fillStyle = '#ffd23f'; g.textAlign = 'center'; fit(g, text, 256, 96, 300, 44, 800);
    return tex(c);
  }
  function floorText(lines, w, h) {
    const c = canvas(w, h), g = c.getContext('2d');
    g.clearRect(0, 0, w, h); g.fillStyle = 'rgba(255,210,63,0.92)'; g.textAlign = 'left';
    lines.forEach((t, i) => fit(g, t, 8, (i + 1) * h / lines.length - h * 0.12, w - 16, Math.round(h / lines.length * 0.7), i ? 600 : 800));
    return tex(c);
  }
  // PPE and hearing protection signs: a blue band on top, then the list
  function ppeTexture(title, rows) {
    const c = canvas(512, 360), g = c.getContext('2d');
    g.fillStyle = '#f6f7f5'; g.fillRect(0, 0, 512, 360); g.fillStyle = '#1f5f99'; g.fillRect(0, 0, 512, 86);
    g.fillStyle = '#fff'; g.textAlign = 'center'; fit(g, title, 256, 60, 480, 48, 800);
    g.textAlign = 'left'; g.fillStyle = '#1d2a33';
    rows.forEach((t, i) => { g.fillStyle = '#1f5f99'; g.beginPath(); g.arc(40, 128 + i * 58, 13, 0, Math.PI * 2); g.fill(); g.fillStyle = '#1d2a33'; fit(g, t, 66, 140 + i * 58, 430, 36, 600); });
    g.strokeStyle = '#1f5f99'; g.lineWidth = 6; g.strokeRect(3, 3, 506, 354);
    return tex(c);
  }
  // The switchboard front: five sections with their doors, the main breaker, the feeder breakers and the nameplates
  // (a ready-made plant's feeders, from site.js: each breaker's name, its handle where it is, and your lock on it)
  function msbTexture(list, into) {
    const W = 1100, Hh = 540, c = into || canvas(W, Hh), g = c.getContext('2d'), sw = W / 5;
    g.fillStyle = '#8c959b'; g.fillRect(0, 0, W, Hh);
    for (let i = 0; i < 5; i++) {
      const x = i * sw;
      g.strokeStyle = '#5d666c'; g.lineWidth = 4; g.strokeRect(x + 3, 3, sw - 6, Hh - 6);
      g.fillStyle = '#20262b'; g.fillRect(x + 8, 12, sw - 16, 34); // section nameplate
      g.fillStyle = '#e9eef2'; g.textAlign = 'center';
      fit(g, ['INCOMING / UTILITY METERING', 'MAIN 1200 A', 'FEEDERS 1 - 6', 'FEEDERS 7 - 12', 'FEEDERS 13 - 18'][i], x + sw / 2, 38, sw - 30, 22, 700);
      if (i === 0) {
        // the utility's sealed CT compartment and meter
        g.strokeStyle = '#6d767c'; g.lineWidth = 3; g.strokeRect(x + 22, 70, sw - 44, 250);
        g.fillStyle = '#c9ced1'; g.beginPath(); g.arc(x + sw / 2, 170, 46, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#2b3136'; g.fillRect(x + sw / 2 - 30, 152, 60, 24); g.fillStyle = '#74e0a0'; g.font = '700 16px monospace'; g.fillText('kWh', x + sw / 2, 170);
        g.fillStyle = '#20262b'; fit(g, 'UTILITY SEAL - DO NOT OPEN', x + sw / 2, 296, sw - 60, 16, 700);
        g.fillStyle = '#5d666c'; g.fillRect(x + sw - 40, 360, 10, 70);
      } else if (i === 1) {
        // insulated case main breaker, its trip unit, and the power meter PM-1
        g.fillStyle = '#2b3136'; g.fillRect(x + 22, 66, sw - 44, 74);
        g.fillStyle = '#0d2a1c'; g.fillRect(x + 34, 76, sw - 68, 54);
        g.fillStyle = '#74e0a0'; g.font = '700 20px monospace'; g.fillText('480V  0A', x + sw / 2, 100); g.font = '600 14px monospace'; g.fillText('PM-1  60.0Hz', x + sw / 2, 122);
        // (the arc flash label goes between the meter and the breaker, at eye level)
        g.fillStyle = '#2f353a'; g.fillRect(x + 26, 250, sw - 52, 190);
        g.fillStyle = '#1b1f23'; g.fillRect(x + 50, 268, sw - 100, 64);
        g.fillStyle = '#e9eef2'; g.font = '700 18px Barlow, sans-serif'; g.fillText('1200 A', x + sw / 2, 362); g.font = '600 14px Barlow, sans-serif'; g.fillText('LSIG trip unit', x + sw / 2, 384);
        g.fillStyle = '#3d8f4f'; g.fillRect(x + 50, 400, 44, 26); g.fillStyle = '#b5332b'; g.fillRect(x + sw - 94, 400, 44, 26);
        g.fillStyle = '#fff'; g.font = '700 12px sans-serif'; g.fillText('OFF', x + 72, 418); g.fillText('ON', x + sw - 72, 418);
      } else {
        // six molded case feeder breakers per section, spare unless the plant's list has a feeder there
        for (let k = 0; k < 6; k++) {
          const y = 62 + k * 72, n = (i - 2) * 6 + k + 1, f = list && list[n - 1];
          g.fillStyle = '#353b40'; g.fillRect(x + 24, y, sw - 48, 62);
          g.fillStyle = '#1b1f23'; g.fillRect(x + sw / 2 - 14, y + 10, 28, 42);
          g.fillStyle = '#d7dbde'; g.fillRect(x + sw / 2 - 8, y + (f && f.on ? 32 : f && f.trip ? 22 : 13), 16, 17); // its handle: OFF, ON, or halfway when it tripped
          g.fillStyle = '#fff6c9'; g.fillRect(x + 30, y + 5, 54, 20); g.fillStyle = '#20262b'; g.font = '700 14px Barlow, sans-serif'; g.fillText('F' + n, x + 57, y + 20);
          if (f) {
            g.fillStyle = '#fff6c9'; g.fillRect(x + 120, y + 5, 72, 20); g.fillRect(x + 120, y + 37, 72, 20); g.fillStyle = '#20262b';
            fit(g, f.name.replace(/ (panel|compressor|dryer)$|,.*$/, ''), x + 156, y + 20, 68, 14, 700); fit(g, f.amps + ' A', x + 156, y + 52, 68, 14, 700);
            g.fillStyle = f.on ? '#ff5a4d' : '#3d8f4f'; g.fillRect(x + 30, y + 37, 54, 20); g.fillStyle = '#fff'; g.font = '700 14px Barlow, sans-serif'; g.fillText(f.on ? 'ON' : f.trip ? 'TRIP' : 'OFF', x + 57, y + 52);
            if (f.lock) { g.fillStyle = '#d42020'; g.fillRect(x + sw / 2 - 11, y + 32, 22, 20); g.fillStyle = '#fff'; g.fillRect(x + sw / 2 - 7, y + 38, 14, 8); }
          } else { g.fillStyle = '#fff6c9'; g.fillRect(x + sw - 90, y + 37, 60, 20); g.fillStyle = '#20262b'; g.fillText('SPARE', x + sw - 60, y + 52); }
        }
      }
      // door handle
      g.fillStyle = '#3b4248'; g.fillRect(x + sw - 26, 220, 10, 90);
    }
    g.fillStyle = '#20262b'; g.fillRect(0, Hh - 40, W, 40);
    g.fillStyle = '#e9eef2'; g.textAlign = 'center'; g.font = '700 20px Barlow, sans-serif';
    g.fillText('MSB-1   480Y/277 V   3 PH   4 W   60 Hz   1200 A BUS   ' + M.aic + ' kA RATED', W / 2, Hh - 13);
    return into ? null : tex(c);
  }
  // NFPA 70E arc flash label, readable up close
  function arcTexture() {
    const c = canvas(400, 300), g = c.getContext('2d'), A = M.arc;
    g.fillStyle = '#fff'; g.fillRect(0, 0, 400, 300); g.fillStyle = '#f28c00'; g.fillRect(0, 0, 400, 64);
    g.fillStyle = '#111'; g.textAlign = 'center'; g.font = '800 40px sans-serif'; g.fillText('WARNING', 200, 46);
    g.font = '700 22px sans-serif'; g.fillText('Arc Flash and Shock Hazard', 200, 92);
    g.textAlign = 'left'; g.font = '600 17px sans-serif';
    [['Nominal voltage', M.volts + ' VAC'], ['Arc flash boundary', A.boundary], ['Incident energy', A.energy + ' cal/cm²'], ['at working distance', A.dist],
      ['Limited approach', A.limited], ['Restricted approach', A.restricted]].forEach(([k, v], i) => { g.fillText(k, 14, 126 + i * 27); g.fillText(v, 222, 126 + i * 27); });
    g.strokeStyle = '#111'; g.lineWidth = 4; g.strokeRect(2, 2, 396, 296);
    return tex(c);
  }
  // The job board: what the factory makes, its target, and the steps its line needs
  function drawBoard(c, b) {
    const g = c.getContext('2d'), W = c.width, Hh = c.height;
    g.fillStyle = '#f4f6f2'; g.fillRect(0, 0, W, Hh);
    g.fillStyle = '#1f5f99'; g.fillRect(0, 0, W, 96);
    g.fillStyle = '#fff'; g.textAlign = 'left'; fit(g, b.title, 34, 66, W - 68, 54, 800);
    g.fillStyle = '#1d2a33';
    if (!b.steps.length) {
      g.textAlign = 'center'; fit(g, b.lines[0], W / 2, 250, W - 80, 64, 800);
      g.font = '600 38px Barlow, sans-serif'; b.lines.slice(1).forEach((t, i) => fit(g, t, W / 2, 330 + i * 52, W - 80, 38, 600));
      g.fillStyle = '#1f5f99'; fit(g, 'Press E here (or tap Use) to pick the job', W / 2, 520, W - 80, 34, 700);
    } else {
      b.lines.forEach((t, i) => fit(g, t, 34, 156 + i * 52, W - 68, 36, i ? 600 : 700));
      g.fillStyle = '#1f5f99'; fit(g, 'THE LINE NEEDS', 34, 392, 400, 32, 800);
      const n = b.steps.length, rows = Math.ceil(n / 2);
      b.steps.forEach((s, i) => {
        const col = i < rows ? 0 : 1, row = i % rows, x = 34 + col * (W / 2), y = 418 + row * 50;
        g.strokeStyle = '#1d2a33'; g.lineWidth = 3; g.strokeRect(x, y, 30, 30);
        if (s.built) { g.strokeStyle = '#1f9d4c'; g.lineWidth = 6; g.beginPath(); g.moveTo(x + 5, y + 16); g.lineTo(x + 13, y + 25); g.lineTo(x + 27, y + 5); g.stroke(); }
        g.fillStyle = '#1d2a33'; fit(g, (i + 1) + '. ' + s.name, x + 44, y + 26, W / 2 - 90, 30, 600);
      });
    }
    g.strokeStyle = '#9aa3aa'; g.lineWidth = 8; g.strokeRect(4, 4, W - 8, Hh - 8);
  }

  // ---------- The hall ----------
  S3.prototype.buildFactory = function () {
    const S = this.scene, cx = (H.x0 + H.x1) / 2, cz = (H.z0 + H.z1) / 2, W = H.x1 - H.x0, D = H.z1 - H.z0;
    this.bounds = [H.x0 + 0.35, H.x1 - 0.35, H.z0 + 0.35, H.z1 - 0.35];
    Object.assign(this.player, { x: H.spawn.x, z: H.spawn.z, yaw: H.spawn.yaw, pitch: -0.1 });
    S.fog = new THREE.Fog(0x1b232b, 45, 120);
    this.camera.far = 170; this.camera.updateProjectionMatrix();
    for (const o of F.obstacles()) this.obstacles.push(o);

    // Light: sky light, one high light for the shadows, and the high-bay fixtures
    S.add(new THREE.HemisphereLight(0xdfe9f3, 0x30363c, 0.62));
    const sun = new THREE.DirectionalLight(0xfff3e0, 0.55); sun.position.set(cx + 6, 34, cz + 10); sun.target.position.set(cx, 0, cz); sun.castShadow = true;
    const ext = Math.max(W, D) / 2 + 4;
    sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -ext, right: ext, top: ext, bottom: -ext, near: 1, far: 75 });
    S.add(sun); S.add(sun.target);
    [[1, 3], [14, 3], [27, 3], [1, 17], [14, 17], [27, 17]].forEach(([x, z]) => { const l = new THREE.PointLight(0xffe2b0, 0.42, 18); l.position.set(x, 5.2, z); S.add(l); });
    const roomLight = new THREE.PointLight(0xffe2b0, 0.35, 8); roomLight.position.set((H.comp.x0 + H.comp.x1) / 2, H.comp.h - 0.3, (H.comp.z0 + H.comp.z1) / 2); S.add(roomLight);

    // Floor: new concrete inside, the yard outside
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W + 0.4, D + 0.4), mat(0x454c52, { roughness: 0.95 }));
    floor.rotation.x = -Math.PI / 2; floor.position.set(cx, 0, cz); floor.receiveShadow = true; S.add(floor);
    const yard = new THREE.Mesh(new THREE.PlaneGeometry(W + 90, D + 90), mat(0x262c31, { roughness: 1 }));
    yard.rotation.x = -Math.PI / 2; yard.position.set(cx, -0.02, cz); S.add(yard);

    // The line area: a 1 m grid with 5 m lines inside yellow floor tape (the layout planner works on this grid)
    const B = H.build, minor = [], major = [];
    for (let x = B.x0; x <= B.x1 + 1e-6; x += 1) ((x - B.x0) % 5 === 0 ? major : minor).push(x, 0.004, B.z0, x, 0.004, B.z1);
    for (let z = B.z0; z <= B.z1 + 1e-6; z += 1) ((z - B.z0) % 5 === 0 ? major : minor).push(B.x0, 0.004, z, B.x1, 0.004, z);
    const lines = (arr, color) => { const gm = new THREE.BufferGeometry(); gm.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3)); return new THREE.LineSegments(gm, new THREE.LineBasicMaterial({ color })); };
    S.add(lines(minor, 0x5f676e)); S.add(lines(major, 0x83909a));
    const tape = new THREE.Group(); S.add(tape); this.zone(tape, B.x0, B.x1, B.z0, B.z1);
    const stencil = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 1.1), new THREE.MeshStandardMaterial({ map: floorText(['LINE AREA', (B.x1 - B.x0) + ' m x ' + (B.z1 - B.z0) + ' m, 1 m grid'], 640, 160), transparent: true, roughness: 0.9, depthWrite: false }));
    stencil.rotation.x = -Math.PI / 2; at(stencil, B.x0 + 2.4, 0.006, B.z1 - 0.75); S.add(stencil);

    // Walls. Each wall's group has local +z pointing into the hall; in the overview, the walls between you and the hall drop to a low stub
    const wallM = mat(0x2c3a46, { roughness: 0.9 }), stripeM = mat(0x3f5566), stubM = mat(0x34434f, { roughness: 0.9 });
    this.hallWalls = [];
    const wall = (len, x, z, ry, n) => {
      const g = new THREE.Group(); at(g, x, 0, z); g.rotation.y = ry; S.add(g);
      const full = new THREE.Group(), stub = new THREE.Group(); g.add(full); g.add(stub); stub.visible = false;
      full.add(at(box(len, H.h, 0.2, wallM), 0, H.h / 2, -0.1));
      full.add(at(box(len, 0.5, 0.04, stripeM), 0, 1.0, 0.02));
      stub.add(at(box(len, 0.6, 0.2, stubM), 0, 0.3, -0.1));
      this.hallWalls.push({ g, full, stub, n, c: [x, z], cut: false });
      return full;
    };
    wall(W + 0.4, cx, H.z0, 0, [0, -1]);
    const front = wall(W + 0.4, cx, H.z1, Math.PI, [0, 1]);
    const left = wall(D + 0.4, H.x0, cz, Math.PI / 2, [-1, 0]);
    const right = wall(D + 0.4, H.x1, cz, -Math.PI / 2, [1, 0]);

    // Personnel door in the front wall, the exit sign over it, and the PPE sign beside it
    const dx = cx - H.door.x, doorM = mat(0x4d6f8c, { roughness: 0.6 }), frameM = mat(0x22282d), steel = mat(0x9aa4ab, { metalness: 0.6, roughness: 0.35 });
    front.add(at(box(H.door.w + 0.16, 2.3, 0.05, frameM), dx, 1.15, 0.02));
    [-1, 1].forEach(sd => {
      front.add(at(box(H.door.w / 2 - 0.03, 2.2, 0.06, doorM), dx + sd * H.door.w / 4, 1.1, 0.05));
      front.add(at(box(H.door.w / 2 - 0.2, 0.05, 0.05, steel), dx + sd * H.door.w / 4, 1.0, 0.1)); // push bars
      front.add(at(box(0.22, 0.5, 0.01, mat(0x9fc4dd, { roughness: 0.15, metalness: 0.3 })), dx + sd * H.door.w / 4, 1.6, 0.085));
    });
    const exit = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.22), new THREE.MeshBasicMaterial({ map: plainSign('EXIT', '#0c7a3a', '#fff', 256, 92) }));
    front.add(at(exit, dx, 2.55, 0.06));
    const ppe = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.63), new THREE.MeshBasicMaterial({ map: ppeTexture('PPE REQUIRED', ['Hard hat', 'Safety glasses', 'Safety shoes', 'Hi-vis vest']) }));
    front.add(at(ppe, dx - 1.5, 1.6, 0.03));

    // Dock doors: receiving (empty bottles in) on the west wall, shipping (full pallets out) on the east wall
    const roll = rollDoorTexture();
    const dock = (full, lx, title) => {
      const w = H.recv.w, hh = 4.0;
      full.add(at(box(w + 0.3, hh + 0.25, 0.06, frameM), lx, (hh + 0.25) / 2, 0.02));
      const d = new THREE.Mesh(new THREE.PlaneGeometry(w, hh), new THREE.MeshStandardMaterial({ map: roll, roughness: 0.6, metalness: 0.3 }));
      full.add(at(d, lx, hh / 2, 0.06));
      full.add(at(box(w + 0.5, 0.45, 0.45, mat(0x5b646b, { metalness: 0.4 })), lx, hh + 0.4, 0.25)); // the roll box
      [-1, 1].forEach(sd => full.add(at(box(0.12, hh, 0.12, mat(0xe0b400)), lx + sd * (w / 2 + 0.12), hh / 2, 0.08))); // yellow guards
      const s = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.36), new THREE.MeshBasicMaterial({ map: signTexture(title) }));
      full.add(at(s, lx, hh + 0.95, 0.06));
    };
    dock(left, cz - H.recv.z, 'RECEIVING');
    dock(right, H.ship.z - cz, 'SHIPPING');
    const plate = (x, z, rx) => { // dock leveler plate in the floor
      const g = new THREE.Group(); at(g, x, 0, z); g.rotation.y = rx; S.add(g);
      const p = box(2.0, 0.02, 2.2, mat(0x6f7880, { metalness: 0.5, roughness: 0.5 })); p.castShadow = false; g.add(at(p, 0, 0.01, 0));
      [-1, 1].forEach(sd => { const e = box(0.08, 0.022, 2.2, mat(0xf2c200)); e.castShadow = false; g.add(at(e, sd * 1.0, 0.011, 0)); });
    };
    plate(H.x0 + 1.1, H.recv.z, Math.PI / 2); plate(H.x1 - 1.1, H.ship.z, Math.PI / 2);

    // Pallets: empty bottles at receiving, a stack of empty pallets at shipping
    const wood = mat(0xa77b4a, { roughness: 0.9 });
    const pallet = (g, x, y, z) => {
      [-0.5, 0, 0.5].forEach(dz => g.add(at(box(1.2, 0.1, 0.1, wood), x, y + 0.05, z + dz * 0.9)));
      g.add(at(box(1.2, 0.025, 1.0, wood), x, y + 0.13, z));
    };
    const rg = new THREE.Group(); S.add(rg);
    const wrap = (() => {
      const c = canvas(256, 384), g = c.getContext('2d');
      g.fillStyle = '#8fb3c9'; g.fillRect(0, 0, 256, 384);
      for (let r = 0; r < 9; r++) { g.fillStyle = '#d8dccf'; g.fillRect(0, r * 42 + 38, 256, 4); for (let k = 0; k < 12; k++) { g.fillStyle = 'rgba(230,244,255,0.55)'; g.fillRect(4 + k * 21, r * 42 + 4, 15, 32); g.fillStyle = 'rgba(30,90,140,0.6)'; g.fillRect(8 + k * 21, r * 42 + 2, 7, 5); } }
      g.fillStyle = '#fff'; g.fillRect(70, 150, 116, 60); g.fillStyle = '#1d2a33'; g.textAlign = 'center'; g.font = '700 18px sans-serif'; g.fillText('EMPTY', 128, 176); g.fillText('BOTTLES', 128, 200);
      return tex(c);
    })();
    const wrapM = new THREE.MeshStandardMaterial({ map: wrap, roughness: 0.35, metalness: 0.05 });
    [[H.x0 + 1.0, H.recv.z + 2.95], [H.x0 + 1.0, H.recv.z + 4.05]].forEach(([x, z]) => {
      pallet(rg, x, 0, z);
      const load = box(1.15, 1.9, 0.98, wrapM); rg.add(at(load, x, 0.145 + 0.95, z));
    });
    for (const z of [H.ship.z - 4.25, H.ship.z - 3.15]) for (let k = 0; k < 6; k++) pallet(rg, H.x1 - 1.1, k * 0.145, z);
    this.titleLabel(rg, 'Receiving', 'empty bottles come in here', H.x0 + 1.0, 2.6, H.recv.z + 3.5);
    this.titleLabel(rg, 'Shipping', 'full pallets leave here', H.x1 - 1.1, 2.0, H.ship.z - 3.7);
    this.fadeRoots.push(rg);

    // Roof trusses and the high-bay lights hanging under them
    // (the overview hides the roof steel, so you can see the floor)
    const beamM = mat(0x5b6670, { metalness: 0.4, roughness: 0.6 }), trusses = [], roof = this.roof = new THREE.Group(); S.add(roof);
    for (let x = H.x0 + 5.5; x < H.x1 - 1; x += 5.5) { trusses.push(x); const b = box(0.22, 0.45, D + 0.4, beamM); b.castShadow = false; roof.add(at(b, x, H.h - 0.25, cz)); }
    const fx = [];
    for (const x of trusses) for (let z = H.z0 + 4; z < H.z1 - 1; z += 7) fx.push([x, z]);
    const body = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.2, 0.34, 0.26, 16), mat(0x3c444b, { metalness: 0.5 }), fx.length);
    const lens = new THREE.InstancedMesh(new THREE.CircleGeometry(0.3, 16), new THREE.MeshBasicMaterial({ color: 0xfff1d0 }), fx.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2), one = new THREE.Vector3(1, 1, 1);
    fx.forEach(([x, z], i) => {
      body.setMatrixAt(i, m4.makeTranslation(x, H.h - 0.9, z));
      lens.setMatrixAt(i, m4.compose(new THREE.Vector3(x, H.h - 1.035, z), q, one));
    });
    body.instanceMatrix.needsUpdate = true; lens.instanceMatrix.needsUpdate = true;
    roof.add(body); roof.add(lens);

    this.buildMSB();
    if (this.buildLP1) this.buildLP1(); // Part 4f: the lighting panel left of MSB-1 (utilhall.js)
    this.buildCompressorRoom();
    this.buildBoard();
    // Part 3: your product piping and your compressed air, when they are in service (pipehall.js, airhall.js)
    if (this.buildPipes) this.buildPipes();
    if (this.buildAir) this.buildAir();
    if (this.buildSump) this.buildSump();
    // Part 4e: NC-1, your network cabinet by the desk, when your network is in service (nethall.js)
    if (this.buildNet) this.buildNet();
    // the aim boxes, where FACTORY.uses() says (the tests check you can reach each one)
    for (const u of F.uses()) this.hit(S, ID, u.action, u.size, u.at[0], u.at[1], u.at[2], u.name);
  };

  // MSB-1 against the back wall, with the working space marked on the floor in front of it
  S3.prototype.buildMSB = function () {
    const S = this.scene, m = H.msb, mw = m.x1 - m.x0, g = new THREE.Group(); at(g, (m.x0 + m.x1) / 2, 0, H.z0); S.add(g);
    const gray = mat(0x8a9399, { roughness: 0.55, metalness: 0.25 }), dark = mat(0x2a2f34);
    const u = new THREE.Group(); u.userData.fadeUnit = true; g.add(u);
    u.add(at(box(mw, 0.1, m.d, dark), 0, 0.05, m.d / 2));
    u.add(at(box(mw, 2.2, m.d, gray), 0, 1.2, m.d / 2));
    u.add(at(box(mw + 0.04, 0.08, m.d + 0.04, gray), 0, 2.34, m.d / 2));
    const map = this.msbTex = msbTexture(this.site && this.site.list);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(mw, 2.2), new THREE.MeshStandardMaterial({ map, roughness: 0.6, metalness: 0.15 }));
    u.add(at(face, 0, 1.2, m.d + 0.003));
    const sw = mw / 5, sx = i => -mw / 2 + sw / 2 + i * sw;
    // the main breaker's handle and the bus duct that brings the service in over the wall from transformer T-1
    u.add(at(box(0.1, 0.24, 0.07, mat(0x1b1f23)), sx(1), 1.08, m.d + 0.04));
    u.add(at(box(0.5, H.h - 2.38, 0.34, mat(0x7d868c, { metalness: 0.4 })), sx(0), 2.38 + (H.h - 2.38) / 2, 0.22));
    const arc = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.18), new THREE.MeshBasicMaterial({ map: arcTexture() }));
    u.add(at(arc, sx(1), 1.5, m.d + 0.006));
    this.titleLabel(g, 'MSB-1 main switchboard', M.volts + 'Y/' + M.ln + ' V, ' + M.main + ' A main, ' + M.feeders + ' feeders', 0, 2.85, m.d / 2);
    this.label(g, 'Arc flash label', M.arc.energy + ' cal/cm² at 18 in, boundary ' + M.arc.boundary, sx(1), 1.75, m.d + 0.1);
    // keep-clear working space on the floor
    const hatch = new THREE.Mesh(new THREE.PlaneGeometry(mw, M.space), new THREE.MeshStandardMaterial({ map: hatchTexture('KEEP CLEAR'), roughness: 0.9 }));
    hatch.rotation.x = -Math.PI / 2; at(hatch, 0, 0.005, m.d + M.space / 2); hatch.receiveShadow = true; g.add(hatch);
    this.fadeRoots.push(g);
  };

  // A feeder's handle or lock moved (factoryui.js): draw the front again
  S3.prototype.refreshMSB = function () { if (this.msbTex && this.site) { msbTexture(this.site.list, this.msbTex.image); this.msbTex.needsUpdate = true; } };

  // The compressor room in the back right corner: empty pads, and the air header capped where it leaves the room
  S3.prototype.buildCompressorRoom = function () {
    const S = this.scene, C = H.comp, g = new THREE.Group(); S.add(g);
    const blockM = mat(0x69727a, { roughness: 0.95 }), padM = mat(0x9aa1a6, { roughness: 0.95 }), frameM = mat(0x22282d);
    g.add(at(box(0.2, C.h, C.z1 - C.z0, blockM), C.x0 + 0.1, C.h / 2, (C.z0 + C.z1) / 2));
    if (C.east) g.add(at(box(0.2, C.h, C.z1 - C.z0, blockM), C.x1 - 0.1, C.h / 2, (C.z0 + C.z1) / 2)); // its own east wall, where the hall has none
    const wl = C.door[0] - C.x0, wr = C.x1 - C.door[1], dw = C.door[1] - C.door[0];
    g.add(at(box(wl, C.h, 0.2, blockM), C.x0 + wl / 2, C.h / 2, C.z1 - 0.1));
    g.add(at(box(wr, C.h, 0.2, blockM), C.door[1] + wr / 2, C.h / 2, C.z1 - 0.1));
    g.add(at(box(dw, C.h - 2.3, 0.2, blockM), C.door[0] + dw / 2, 2.3 + (C.h - 2.3) / 2, C.z1 - 0.1));
    [C.door[0], C.door[1]].forEach(x => g.add(at(box(0.06, 2.3, 0.24, frameM), x, 1.15, C.z1 - 0.1)));
    g.add(at(box(dw, 0.06, 0.24, frameM), C.door[0] + dw / 2, 2.3, C.z1 - 0.1));
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.32), new THREE.MeshBasicMaterial({ map: plainSign('COMPRESSOR ROOM', '#1f5f99', '#fff', 512, 96) }));
    g.add(at(sign, C.door[0] + dw / 2, 2.62, C.z1 + 0.012));
    const ear = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.42), new THREE.MeshBasicMaterial({ map: ppeTexture('HEARING PROTECTION', ['Required in this room', 'when it runs']) }));
    g.add(at(ear, C.door[1] + 0.6, 1.6, C.z1 + 0.012));
    // pads: two compressors, the receiver tank and the dryer
    const tag = t => { const c = canvas(128, 64), x = c.getContext('2d'); x.fillStyle = '#ffd23f'; x.textAlign = 'center'; x.font = '800 40px Barlow, sans-serif'; x.fillText(t, 64, 46); return tex(c); };
    const pad = (t, x, z, w, d, round) => {
      const p = round ? cyl(w / 2, w / 2, 0.1, padM, 28) : box(w, 0.1, d, padM); p.castShadow = false; g.add(at(p, x, 0.05, z));
      const l = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.28), new THREE.MeshBasicMaterial({ map: tag(t), transparent: true, depthWrite: false }));
      l.rotation.x = -Math.PI / 2; g.add(at(l, x, 0.104, z));
    };
    pad('C-1', C.x0 + 1.4, C.z0 + 1.0, 1.6, 1.1); pad('C-2', C.x0 + 3.4, C.z0 + 1.0, 1.6, 1.1);
    pad('R-1', C.x1 - 1.3, C.z0 + 1.0, 1.3, 0, true); pad('D-1', C.x1 - 1.1, C.z0 + 3.2, 1.0, 0.8);
    // the air header: blue aluminium pipe at high level, a closed isolation valve, and a cap where it comes out into the hall.
    // With your air in service (airhall.js) the cap is off, your header goes on from here and the valve is open.
    const air = (this.machines || []).some(m => m.line && m.line.air);
    const pipeM = mat(0x2a6edb, { metalness: 0.35, roughness: 0.45 }), y = C.h - 0.45, zp = C.z1 - 0.6, x0 = C.x0 - 1.4, x1 = C.x1 - 0.8;
    const run = cyl(0.045, 0.045, x1 - x0, pipeM, 14); run.rotation.z = Math.PI / 2; g.add(at(run, (x0 + x1) / 2, y, zp));
    const drop = cyl(0.045, 0.045, y - 1.3, pipeM, 14); g.add(at(drop, x1, (y + 1.3) / 2, zp));
    g.add(at(cyl(0.09, 0.09, 0.03, mat(0x7c858c, { metalness: 0.6 }), 18), x1, 1.3, zp)); // the flange where the dryer connects (blind until it does)
    const vx = C.x0 + 0.9; g.add(at(box(0.16, 0.13, 0.13, mat(0x9aa4ab, { metalness: 0.6 })), vx, y, zp));
    if (air) g.add(at(box(0.26, 0.03, 0.04, mat(0xc0392b)), vx + 0.08, y + 0.1, zp)); // lever along the pipe: open
    else {
      const cap = cyl(0.075, 0.075, 0.1, mat(0xd7dbde, { metalness: 0.5 }), 18); cap.rotation.z = Math.PI / 2; g.add(at(cap, x0 - 0.04, y, zp));
      g.add(at(box(0.04, 0.03, 0.26, mat(0xc0392b)), vx, y + 0.1, zp + 0.08)); // lever across the pipe: closed
      const capTag = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.16), new THREE.MeshBasicMaterial({ map: plainSign('CAPPED', '#ffd23f', '#111', 256, 128), side: THREE.DoubleSide }));
      g.add(at(capTag, x0 + 0.25, y - 0.2, zp + 0.06));
    }
    this.titleLabel(g, 'Compressor room', air ? 'your compressors, receiver and dryer' : 'empty pads, the air header is capped', C.door[0] + dw / 2, C.h + 0.6, C.z1 - 0.5);
    this.label(g, 'Air header', air ? 'in service, isolation valve open' : 'capped, isolation valve closed', x0 + 0.4, y + 0.45, zp);
    this.fadeRoots.push(g);
  };

  // ---------- A ready-made plant with its own switchboard and compressed air (site.js) ----------
  // scene.js buildWorld() has put up the plant's hall; this adds MSB-1 and LP-1 on its back wall, the compressor room past
  // the end of the line, the compressed air, roof steel to hang the header from, and the beacon UCP-1 lights
  S3.prototype.buildSite = function () {
    const S = this.scene, T = this.site, C = H.comp;
    this.bounds = [H.x0, C.x1 - 0.35, H.z0 + 0.3, H.z1];
    for (const o of T.obstacles()) this.obstacles.push(o);
    this.buildMSB(); this.buildLP1(); this.buildCompressorRoom(); this.buildAir();
    const beamM = mat(0x5b6670, { metalness: 0.4, roughness: 0.6 }), roof = this.roof = new THREE.Group(); S.add(roof);
    for (let x = H.x0 + 5.5; x < H.x1 - 1; x += 5.5) { const b = box(0.22, 0.45, H.z1 - H.z0, beamM); b.castShadow = false; roof.add(at(b, x, H.h - 0.25, (H.z0 + H.z1) / 2)); }
    const g = new THREE.Group(), bx = C.door[1] + 0.35; at(g, bx, 2.75, C.z1 + 0.07); S.add(g);
    g.add(at(box(0.16, 0.05, 0.14, mat(0x22282d)), 0, 0, 0));
    this.beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.15, 16), new THREE.MeshStandardMaterial({ color: 0x7a5200, emissive: 0x000000, roughness: 0.35 })); g.add(at(this.beacon, 0, 0.1, 0));
    this.label(g, 'Beacon BCN-1', 'UCP-1 lights it: low air or a compressor fault', 0, 0.42, 0);
    for (const u of T.uses()) this.hit(S, ID, u.action, u.size, u.at[0], u.at[1], u.at[2], u.name);
  };

  // The job board by the entrance
  S3.prototype.buildBoard = function () {
    const S = this.scene, bd = H.board, g = new THREE.Group(); at(g, bd.x, 0, bd.z); S.add(g);
    const u = new THREE.Group(); u.userData.fadeUnit = true; g.add(u);
    const frameM = mat(0x8f99a1, { metalness: 0.5, roughness: 0.4 });
    [-1, 1].forEach(sd => { u.add(at(box(0.05, 2.05, 0.05, frameM), sd * 0.98, 1.025, 0)); u.add(at(box(0.07, 0.03, 0.5, frameM), sd * 0.98, 0.015, 0)); });
    u.add(at(box(2.04, 1.3, 0.04, mat(0xcfd5d9)), 0, 1.38, 0));
    const c = canvas(1024, 656); this.boardCanvas = c;
    drawBoard(c, F.board(this.fac && this.fac.job ? this.fac.job() : null));
    this.boardTex = tex(c);
    u.add(at(new THREE.Mesh(new THREE.PlaneGeometry(1.94, 1.24), new THREE.MeshBasicMaterial({ map: this.boardTex })), 0, 1.38, 0.022));
    u.add(at(box(1.8, 0.03, 0.08, frameM), 0, 0.72, 0.05)); // marker tray
    this.titleLabel(g, 'Job board', 'what this factory makes', 0, 2.4, 0);
    this.fadeRoots.push(g);
  };
  S3.prototype.refreshBoard = function (job) {
    if (!this.boardCanvas) return;
    drawBoard(this.boardCanvas, F.board(job || null)); this.boardTex.needsUpdate = true;
  };

  // The overview frames the whole hall
  S3.prototype.hallGoal = function () {
    const a = this.camera.aspect || 1;
    return { theta: 0.3, phi: 0.9, radius: Math.min(58, 34 * Math.max(1, 1.5 / a)), target: new THREE.Vector3((H.build.x0 + H.build.x1) / 2, 0, (H.build.z0 + H.build.z1) / 2 - 1) };
  };
  // ---------- Part 1: the line you are planning, as see-through ghosts on the floor ----------
  // v is FACTORY.validate(): machines (body, panel, laptop, zone lines) in blue, or red when they are in the way of
  // something; link conveyors in grey (red when in the way); a red post at anything you can't walk up to.
  const ghostMat = (c, o) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false });
  S3.prototype.showPlan = function (v) {
    this.clearPlan();
    if (!v) return;
    const g = this.planG = new THREE.Group(); g.name = 'plan'; this.scene.add(g);
    const mats = this.planMats || (this.planMats = { body: ghostMat(0x4da3ff, 0.32), bad: ghostMat(0xff4d4d, 0.42), panel: ghostMat(0xd5dde4, 0.38), belt: ghostMat(0xb7c2cc, 0.42),
      beltBad: ghostMat(0xff6b6b, 0.5), zone: ghostMat(0xffd23f, 0.85), post: ghostMat(0xff3030, 0.75) });
    const slab = (r, y0, y1, m) => { const b = new THREE.Mesh(new THREE.BoxGeometry(r[1] - r[0], y1 - y0, r[3] - r[2]), m); b.position.set((r[0] + r[1]) / 2, (y0 + y1) / 2, (r[2] + r[3]) / 2); b.renderOrder = 2; g.add(b); return b; };
    v.layout.m.forEach((q, i) => {
      if (!q) return;
      const bad = !!v.bad.m[i], z = F.zoneW(q);
      slab(F.rectW(q, [0, 5, -0.62, 0.62]), 0, 1.0, bad ? mats.bad : mats.body);
      slab(F.rectW(q, [3.8, 5, 0.9, 2.15]), 0, 1.9, bad ? mats.bad : mats.panel);
      slab(F.rectW(q, [2.13, 2.67, 2.15, 2.55]), 0, 1.0, mats.panel);
      for (const r of [[z[0], z[1], z[2], z[2] + 0.08], [z[0], z[1], z[3] - 0.08, z[3]], [z[0], z[0] + 0.08, z[2], z[3]], [z[1] - 0.08, z[1], z[2], z[3]]]) slab(r, 0.005, 0.02, bad ? mats.bad : mats.zone);
      const lab = K.labelSprite((i + 1) + ': ' + v.cat[i].name, bad ? 'in the way of something' : q.dir > 0 ? 'faces east' : 'faces west');
      const [cx, cz] = F.toW(q, 2.5, 0); lab.position.set(cx, 3.2, cz); lab.scale.multiplyScalar(4.5); g.add(lab);
      for (const [, wx, wz] of v.bad.use[i] || []) slab([wx - 0.12, wx + 0.12, wz - 0.12, wz + 0.12], 0, 2.2, mats.post);
    });
    v.links.forEach((k, i) => {
      if (!k) return;
      for (const [a, b] of F.segs(k.pts)) slab(F.segRect(a, b, 0.42), 0.55, 0.95, v.bad.link[i] ? mats.beltBad : mats.belt);
    });
  };
  S3.prototype.clearPlan = function () {
    if (!this.planG) return;
    this.scene.remove(this.planG);
    this.planG.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.isSprite && o.material.map) { o.material.map.dispose(); o.material.dispose(); } });
    this.planG = null;
  };

  // Every frame: in the overview, walls between the camera and the hall drop to a low stub (a doll's house view)
  S3.prototype.facUpdate = function (dt) {
    if (this.pipeUpdate) this.pipeUpdate(dt || 0);
    if (this.airUpdate) this.airUpdate(dt || 0);
    if (this.sumpUpdate) this.sumpUpdate(dt || 0);
    if (this.netUpdate) this.netUpdate(dt || 0);
    if (this.beacon) { // it blinks while UCP-1's output is on (and the panel has power)
      const u = (this.machines || []).find(m => m.kind === 'utility'), on = !!(u && u.sim.out[0]) && Math.floor(performance.now() / 400) % 2 === 0;
      this.beacon.material.emissive.setHex(on ? 0xffa000 : 0x000000);
    }
    const orbit = this.mode === 'orbit', cam = this.camera.position;
    if (this.roof) this.roof.visible = !orbit;
    for (const w of this.hallWalls || []) {
      const cut = orbit && (cam.x - w.c[0]) * w.n[0] + (cam.z - w.c[1]) * w.n[1] > 0;
      if (w.cut !== cut) { w.cut = cut; w.full.visible = !cut; w.stub.visible = cut; }
    }
  };
})(window);
