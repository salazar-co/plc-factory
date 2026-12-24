/* PLC Factory - 3D factory floor (Three.js r128).
 * Reads machine state; never changes logic itself. Interactions are reported through cb.press(machineId, action, down).
 * Two camera modes: 'walk' (first person, collisions) and 'orbit' (overview).
 */
(function (root) {
  'use strict';
  const THREE = root.THREE;
  const EYE = 1.62, REACH = 2.6, RADIUS = 0.3;
  // Plant panels stand at the end of the machine, door facing back along it, hinged on the aisle side
  const PLANT_CAB = { hinge: 'R', block: [3.8, 5.0, 0.9, 2.15] }; // the block keeps you outside the panel's aim box

  function mat(color, opts) { return new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.7, metalness: 0.1 }, opts || {})); }
  function box(w, h, d, m) { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.castShadow = o.receiveShadow = true; return o; }
  function cyl(r1, r2, h, m, seg) { const o = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg || 24), m); o.castShadow = o.receiveShadow = true; return o; }
  function led(r, color) { return new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), new THREE.MeshBasicMaterial({ color })); }
  const at = (o, x, y, z) => { o.position.set(x, y, z); return o; };

  function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  // Device labels: addresses in them are written with the internal ids and shown as 5069 card points (Local:1:I.Pt02)
  const hwText = t => (root.PLCF && root.PLCF.lx ? root.PLCF.lx.text(t, null, { hw: true }) : t);
  function labelSprite(text, sub) {
    text = hwText(text); sub = hwText(sub);
    const H = sub ? 84 : 52, c = document.createElement('canvas'); const s = 2;
    const g0 = c.getContext('2d'); g0.font = '600 24px Barlow, sans-serif'; let need = g0.measureText(text).width;
    if (sub) { g0.font = '20px Barlow, sans-serif'; need = Math.max(need, g0.measureText(sub).width); }
    const W = Math.max(320, Math.min(640, Math.ceil(need + 34)));
    c.width = W * s; c.height = H * s;
    const g = c.getContext('2d'); g.scale(s, s);
    g.fillStyle = 'rgba(16,20,24,0.82)'; roundRect(g, 0, 0, W, H, 10); g.fill();
    g.fillStyle = '#ffd23f'; g.fillRect(0, 0, 6, H);
    g.fillStyle = '#fff'; g.font = '600 24px Barlow, sans-serif'; g.fillText(text, 18, 34);
    if (sub) { g.fillStyle = '#b9c3cc'; g.font = '20px Barlow, sans-serif'; g.fillText(sub, 18, 66); }
    const tex = new THREE.CanvasTexture(c); tex.anisotropy = 4;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    const h = sub ? 0.28 : 0.18; sp.scale.set(h * W / H, h, 1); sp.renderOrder = 10; sp.userData.base = sp.scale.clone();
    return sp;
  }
  function beltTexture(rep) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 64; const g = c.getContext('2d');
    g.fillStyle = '#1d2024'; g.fillRect(0, 0, 256, 64);
    g.strokeStyle = '#2c3137'; g.lineWidth = 6;
    for (let x = 0; x < 256; x += 32) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 10, 64); g.stroke(); }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, 1); return t;
  }
  function boxTexture(tall) {
    const c = document.createElement('canvas'); c.width = 128; c.height = 128; const g = c.getContext('2d');
    g.fillStyle = '#c49a5a'; g.fillRect(0, 0, 128, 128);
    g.fillStyle = tall ? '#b8432f' : '#d8b27a'; g.fillRect(0, 56, 128, 16);
    g.strokeStyle = '#8c6a3a'; g.lineWidth = 3; g.strokeRect(1, 1, 126, 126);
    g.fillStyle = '#5a4022'; g.font = 'bold 16px sans-serif'; g.fillText('THIS SIDE UP', 10, 110);
    return new THREE.CanvasTexture(c);
  }
  function hmiTexture(name) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 192; const g = c.getContext('2d');
    g.fillStyle = '#0f2233'; g.fillRect(0, 0, 256, 192); g.fillStyle = '#1f5f99'; g.fillRect(0, 0, 256, 30);
    g.fillStyle = '#fff'; g.font = 'bold 18px sans-serif'; g.fillText('HMI  ' + name, 10, 21);
    [['#22cc55', 'RUN'], ['#d9a400', 'IDLE'], ['#d42020', 'FAULT']].forEach(([col, t], i) => { g.fillStyle = col; g.fillRect(14, 46 + i * 34, 60, 24); g.fillStyle = '#fff'; g.font = 'bold 14px sans-serif'; g.fillText(t, 20, 63 + i * 34); });
    g.strokeStyle = '#4a90d9'; g.lineWidth = 2; g.strokeRect(92, 46, 150, 92); g.beginPath(); g.moveTo(96, 120); for (let x = 0; x < 140; x += 10) g.lineTo(96 + x, 100 - Math.sin(x / 18) * 25); g.stroke();
    g.fillStyle = '#2a6edb'; g.fillRect(14, 152, 228, 28); g.fillStyle = '#fff'; g.fillText('ALARMS  OVERVIEW  SETUP', 28, 171);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
  }
  function warnTexture() {
    const c = document.createElement('canvas'); c.width = 240; c.height = 170; const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, 240, 170); g.fillStyle = '#f2c200'; g.fillRect(0, 0, 240, 46);
    g.fillStyle = '#111'; g.font = 'bold 30px sans-serif'; g.textAlign = 'center'; g.fillText('WARNING', 120, 35);
    g.font = 'bold 21px sans-serif'; g.fillText('480 V / 24 V DC', 120, 80); g.font = '17px sans-serif';
    g.fillText('Lock out before work.', 120, 112); g.fillText('Arc flash PPE when open.', 120, 140);
    g.strokeStyle = '#111'; g.lineWidth = 4; g.strokeRect(2, 2, 236, 166);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding; return t;
  }
  function tagTexture(t) {
    const c = document.createElement('canvas'); c.width = 300; c.height = 80; const g = c.getContext('2d');
    g.fillStyle = '#20242a'; g.fillRect(0, 0, 300, 80); g.fillStyle = '#fff'; g.font = 'bold 34px sans-serif'; g.textAlign = 'center'; g.fillText(t, 150, 52);
    const x = new THREE.CanvasTexture(c); x.encoding = THREE.sRGBEncoding; return x;
  }
  function signTexture(t) {
    const c = document.createElement('canvas'); c.width = 512; c.height = 96; const g = c.getContext('2d');
    g.fillStyle = '#1f5f99'; g.fillRect(0, 0, 512, 96); g.fillStyle = '#fff'; g.font = 'bold 54px sans-serif'; g.textAlign = 'center'; g.fillText(t, 256, 68);
    const x = new THREE.CanvasTexture(c); x.encoding = THREE.sRGBEncoding; return x;
  }
  function screenTexture(title) {
    const c = document.createElement('canvas'); c.width = 512; c.height = 320; const g = c.getContext('2d');
    g.fillStyle = '#0d1418'; g.fillRect(0, 0, 512, 320);
    g.fillStyle = '#1f2a33'; g.fillRect(0, 0, 512, 34);
    g.fillStyle = '#ffd23f'; g.font = '600 20px Barlow, sans-serif'; g.fillText(title, 12, 24);
    g.strokeStyle = '#8fa0ad'; g.lineWidth = 4; g.beginPath(); g.moveTo(20, 50); g.lineTo(20, 310); g.moveTo(492, 50); g.lineTo(492, 310); g.stroke();
    for (let i = 0; i < 4; i++) {
      const y = 80 + i * 60; g.strokeStyle = i % 2 ? '#6d7b86' : '#36d070'; g.lineWidth = 3;
      g.beginPath(); g.moveTo(20, y); g.lineTo(492, y); g.stroke();
      g.fillStyle = '#0d1418'; [110, 200, 290].forEach(x => { g.fillRect(x - 12, y - 14, 24, 28); g.strokeRect(x - 12, y - 14, 0.1, 28); g.strokeRect(x + 12, y - 14, 0.1, 28); });
      g.beginPath(); g.arc(440, y, 14, 0, Math.PI * 2); g.stroke();
    }
    return new THREE.CanvasTexture(c);
  }

  class Scene3D {
    constructor(host, machines, cb) {
      this.host = host; this.machines = machines; this.cb = cb;
      const r = this.renderer = new THREE.WebGLRenderer({ antialias: true });
      r.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
      r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
      r.outputEncoding = THREE.sRGBEncoding;
      host.appendChild(r.domElement);
      this.scene = new THREE.Scene();
      this.scene.background = new THREE.Color(0x1b232b);
      this.scene.fog = new THREE.Fog(0x1b232b, 16, 38);
      this.camera = new THREE.PerspectiveCamera(60, 1, 0.05, 100);
      this.camera.rotation.order = 'YXZ';
      this.mode = 'walk';
      this.player = { x: 2.2, z: 4.6, yaw: 0.25, pitch: -0.12 };
      this.keys = { f: 0, b: 0, l: 0, r: 0, run: 0 };
      this.joy = { x: 0, y: 0 };
      this.orbit = { theta: 0.2, phi: 0.95, radius: 14, target: new THREE.Vector3(3, 0.6, 0) };
      this.goal = null;
      this.clickables = []; this.obstacles = []; this.labels = []; this.views = []; this.pbs = [];
      // Part 1 (cleaner view): label mode near / all / off, cabinet doors that open as you walk up, and fading of anything between the camera and the tech
      this.labelMode = (() => { try { return localStorage.getItem('plcfactory.labels') || 'near'; } catch (e) { return 'near'; } })();
      this.doors = []; this.fadeRoots = []; this.faded = new Map(); this.fadeMats = new WeakMap(); this.frameNo = 0;
      this.plant = !!(machines[0] && machines[0].line); // a plant level with a linked line (rows in an S)
      if (this.plant) this.scene.fog = new THREE.Fog(0x1b232b, 28, 70);
      // Step 6: your own factory (an empty hall with a switchboard and a compressor room; factoryhall.js builds it)
      this.fac = (cb && cb.factory) || null;
      this.site = root.PLCF.SITE && root.PLCF.SITE.cur ? root.PLCF.SITE : null; // a ready-made plant with its own switchboard and compressed air (factoryhall.js buildSite)
      this.bounds = null; // walk limits [x0, x1, z0, z1]; null = the training hall or the plant hall
      this.focus = null;
      if (this.fac && this.buildFactory) this.buildFactory(); else this.buildWorld();
      if (this.site && this.buildSite) this.buildSite();
      this.third = (() => { try { return localStorage.getItem('plcfactory.view') !== 'first'; } catch (e) { return true; } })();
      this.tech = this.buildTech(); this.camDist = 3.0;
      // the control room with the central HMI (your own factory puts its control desk in the west aisle, once its line is built)
      if (machines[0]) this.controlRoom(machines[0], this.fac && root.PLCF.FACTORY ? root.PLCF.FACTORY.HALL.desk : null);
      for (const m of machines) this.views.push(m.kind === 'utility' && this.buildUtility ? this.buildUtility(m) : m.kind === 'sorter' ? this.buildSorter(m) : m.kind === 'palletizer' ? this.buildPalletizer(m) : m.kind === 'mixer' ? this.buildMixer(m) : m.kind === 'labeler' ? this.buildLabeler(m) : m.kind === 'wrapper' ? this.buildWrapper(m) : m.kind === 'custom' ? this.buildCustom(m) : m.kind === 'station' ? this.buildStation(m) : this.buildConveyor(m));
      this.bindInput();
      const ro = new ResizeObserver(() => this.resize()); ro.observe(host); this.resize();
    }

    resize() {
      const w = this.host.clientWidth, h = this.host.clientHeight;
      if (!w || !h) return;
      this.renderer.setSize(w, h); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    }

    // ---------- Shared helpers ----------
    label(parent, t, s, x, y, z) { const l = at(labelSprite(t, s), x, y, z); parent.add(l); this.labels.push(l); return l; }
    // Machine and cell names: shown from far away in 'near' mode
    titleLabel(parent, t, s, x, y, z) { const l = this.label(parent, t, s, x, y, z); l.userData.title = true; return l; }
    // 'near' = names of machines plus the tags for what you aim at; 'all' = every tag; 'off' = none (true/false still work)
    setLabels(mode) {
      if (mode === true) mode = 'all'; if (mode === false) mode = 'off';
      this.labelMode = ['near', 'all', 'off'].includes(mode) ? mode : 'near';
      try { localStorage.setItem('plcfactory.labels', this.labelMode); } catch (e) { /* private mode */ }
    }
    // Axis-aligned obstacle in a group's local frame (groups are only translated)
    // (plant rows facing the other way are turned half a turn)
    block(g, x0, x1, z0, z1) {
      if (Math.abs(g.rotation.y) > 3) this.obstacles.push([g.position.x - x1, g.position.x - x0, g.position.z - z1, g.position.z - z0]);
      else this.obstacles.push([g.position.x + x0, g.position.x + x1, g.position.z + z0, g.position.z + z1]);
    }
    // Centre of a machine in world space (for the overview camera and 'nearest machine')
    centre(v) { return v.at ? v.at.clone() : v.g.localToWorld(new THREE.Vector3(2.5, 0, 0)); }
    // Invisible, generous hit volume so small buttons are easy to aim at
    hit(parent, machine, action, size, x, y, z, name) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(size, size, size), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
      at(m, x, y, z); m.userData = { machine, action, name }; parent.add(m); this.clickables.push(m); return m;
    }

    buildWorld() {
      const S = this.scene;
      S.add(new THREE.HemisphereLight(0xdfe9f3, 0x30363c, 0.75));
      const sun = new THREE.DirectionalLight(0xfff3e0, 0.85); sun.position.set(20, 12, 7); sun.target.position.set(18, 0, 0); sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -32, right: 46, top: 10, bottom: -10, far: 40 });
      if (this.plant) { Object.assign(sun.shadow.camera, { left: -34, right: 34, top: 30, bottom: -30 }); sun.target.position.set(10, 0, 10); sun.position.set(16, 18, 22); }
      S.add(sun); S.add(sun.target);
      if (this.plant) [[2, 4, 10], [12, 4, 10], [22, 4, 10], [2, 4, 20], [12, 4, 20], [22, 4, 20], [22, 4, 0]].forEach(p => { const l = new THREE.PointLight(0xffe2b0, 0.4, 14); l.position.set(...p); S.add(l); });
      // (a plant with a compressor room: a light in the room, and none past it)
      (this.site ? [[-3, 4, 1], [10, 4, 1], [20, 4, 1], [30.5, 2.8, -1.6], [27, 4, 5]] : [[-3, 4, 1], [10, 4, 1], [20, 4, 1], [31, 4, 1], [42, 4, 1], [51, 4, 1], [58, 4, 1]]).forEach(p => { const l = new THREE.PointLight(0xffe2b0, 0.45, 14); l.position.set(...p); S.add(l); });
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(110, 80), mat(0x4a5157, { roughness: 0.95 }));
      floor.rotation.x = -Math.PI / 2; floor.position.x = 20; floor.receiveShadow = true; S.add(floor);
      const grid = new THREE.GridHelper(110, 55, 0x5b636a, 0x535a61); grid.position.set(20, 0.002, 0); S.add(grid);
      const wall = box(90, 6, 0.2, mat(0x2c3a46, { roughness: 0.9 })); at(wall, 25, 3, -5); S.add(wall);
      const stripe = box(90, 0.5, 0.05, mat(0x3f5566)); at(stripe, 25, 1.0, -4.88); S.add(stripe);
      // Walkway markings between the cells
      const walk = box(74, 0.004, 1.6, mat(0x55606a, { roughness: 1 })); at(walk, 26, 0.003, 4.4); walk.castShadow = false; S.add(walk);
    }

    // Control room desk with the central HMI (plant overview)
    controlRoom(m0, pos) {
      const g = new THREE.Group(); at(g, pos ? pos.x : -7.0, 0, pos ? pos.z : 2.6); this.scene.add(g);
      const desk = mat(0x4a4f55, { roughness: 0.7 }), dark = mat(0x23282d);
      g.add(at(box(0.8, 0.06, 1.8, desk), 0, 0.78, 0)); g.add(at(box(0.7, 0.75, 1.7, dark), -0.05, 0.38, 0));
      [-0.45, 0.45].forEach(dz => {
        const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.44), new THREE.MeshBasicMaterial({ map: hmiTexture('OVERVIEW') }));
        scr.rotation.y = Math.PI / 2 - (dz < 0 ? -0.2 : 0.2); g.add(at(box(0.05, 0.5, 0.78, dark), -0.2, 1.12, dz)); g.add(at(scr, -0.17, 1.12, dz));
      });
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.3), new THREE.MeshBasicMaterial({ map: signTexture('CONTROL ROOM') })); sign.rotation.y = Math.PI / 2; g.add(at(sign, -0.35, 2.1, 0));
      g.add(at(box(0.06, 2.3, 0.06, dark), -0.38, 1.15, 0.85)); g.add(at(box(0.06, 2.3, 0.06, dark), -0.38, 1.15, -0.85));
      this.hit(g, m0.id, 'hmicentral', 1.0, 0, 1.1, 0, 'Use the central HMI (plant overview)');
      this.titleLabel(g, 'Central HMI', 'plant overview and alarms', 0, 2.5, 0);
      this.block(g, -0.45, 0.45, -0.95, 0.95);
      this.fadeRoots.push(g);
    }

    zone(g, x0, x1, z0, z1) {
      const yellow = mat(0xf2c200, { roughness: 0.6 }), w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      [[cx, z0, w, 0.08], [cx, z1, w, 0.08], [x0, cz, 0.08, d], [x1, cz, 0.08, d]].forEach(([x, z, ww, dd]) => {
        const s = box(ww, 0.005, dd, yellow); at(s, x, 0.004, z); s.castShadow = false; g.add(s);
      });
    }

    pc(g, m, x, z, title) {
      const desk = mat(0x6b5b4b, { roughness: 0.8 }), dark = mat(0x23282d), g0 = g;
      g = new THREE.Group(); g.userData.fadeUnit = true; g0.add(g); // the desk fades as one piece when it is in the way
      const top = box(1.3, 0.05, 0.7, desk); at(top, x, 0.76, z); g.add(top);
      [[-0.6, -0.3], [0.6, -0.3], [-0.6, 0.3], [0.6, 0.3]].forEach(([dx, dz]) => g.add(at(box(0.05, 0.74, 0.05, dark), x + dx, 0.37, z + dz)));
      const stand = box(0.06, 0.25, 0.06, dark); at(stand, x, 0.9, z - 0.18); g.add(stand);
      const mon = box(0.72, 0.44, 0.04, dark); at(mon, x, 1.2, z - 0.2); g.add(mon);
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.38), new THREE.MeshBasicMaterial({ map: screenTexture(title) }));
      at(scr, x, 1.2, z - 0.177); g.add(scr);
      const kb = box(0.45, 0.02, 0.15, mat(0x30353a)); at(kb, x, 0.795, z + 0.05); g.add(kb);
      const tower = box(0.2, 0.42, 0.42, dark); at(tower, x + 0.5, 0.99, z - 0.1); g.add(tower);
      const pwr = led(0.012, 0x33aaff); at(pwr, x + 0.5, 1.14, z + 0.112); g.add(pwr);
      this.hit(g0, m.id, 'computer', 0.8, x, 1.1, z, 'Use programming PC');
      this.label(g0, 'Programming PC', 'walk up and press E', x, 1.75, z - 0.2);
      this.block(g0, x - 0.7, x + 0.7, z - 0.4, z + 0.4);
      return scr;
    }

    // Plant machines: a programming laptop on a small stand by the panel (much less in the way than a desk)
    laptop(g, m, x, z, title) {
      const u = new THREE.Group(); at(u, x, 0, z); u.userData.fadeUnit = true; g.add(u);
      const dark = mat(0x23282d), steel = mat(0x7f8f9d, { metalness: 0.5, roughness: 0.45 }), shell = mat(0x2b3036, { roughness: 0.5 });
      u.add(at(box(0.46, 0.04, 0.36, steel), 0, 0.02, 0));
      u.add(at(box(0.05, 0.9, 0.05, steel), 0, 0.47, -0.08));
      u.add(at(box(0.52, 0.03, 0.38, dark), 0, 0.935, 0));
      u.add(at(box(0.36, 0.02, 0.25, shell), 0, 0.96, 0.03));
      u.add(at(box(0.3, 0.004, 0.1, mat(0x3a4047)), 0, 0.972, 0.05));
      const lid = new THREE.Group(); at(lid, 0, 0.97, -0.095); lid.rotation.x = -0.28; u.add(lid);
      lid.add(at(box(0.36, 0.24, 0.012, shell), 0, 0.12, 0));
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.33, 0.205), new THREE.MeshBasicMaterial({ map: screenTexture(title) }));
      lid.add(at(scr, 0, 0.122, 0.0065));
      const cable = box(0.012, 0.012, 0.5, mat(0x1d6fd1)); u.add(at(cable, 0.16, 0.95, -0.35));
      this.hit(g, m.id, 'computer', 0.6, x, 1.05, z, 'Use the programming laptop');
      this.label(g, 'Programming laptop', 'walk up and press E', x, 1.5, z);
      this.block(g, x - 0.27, x + 0.27, z - 0.2, z + 0.2);
      return scr;
    }

    cabinet(g, m, x, z, ry, olReset, opt) {
      const dark = mat(0x30353a, { metalness: 0.3 });
      const cab = new THREE.Group(); at(cab, x, 0, z); cab.rotation.y = ry; g.add(cab);
      const grey = mat(0xc9cdd1, { roughness: 0.6 });
      cab.userData.fadeUnit = true;
      cab.add(at(box(1.2, 1.6, 0.4, grey), 0, 1.1, -0.2));
      cab.add(at(box(1.2, 0.3, 0.62, dark), 0, 0.15, -0.09));
      const back = box(1.08, 1.45, 0.02, mat(0xe9e5d8)); back.castShadow = false; cab.add(at(back, 0, 1.1, 0));
      // Sides and top/bottom out to the door, so a closed panel looks like a real enclosure
      [-0.585, 0.585].forEach(sx => cab.add(at(box(0.03, 1.6, 0.2, grey), sx, 1.1, 0.1)));
      [0.315, 1.885].forEach(sy => cab.add(at(box(1.2, 0.03, 0.2, grey), 0, sy, 0.1)));
      // Door: closed until you walk up to it (or open the panel), hinged on the left unless opt.hinge is 'R'
      const hR = !!(opt && opt.hinge === 'R'), door = new THREE.Group(); at(door, hR ? 0.6 : -0.6, 1.1, 0.215); cab.add(door);
      door.add(at(box(1.2, 1.6, 0.03, grey), hR ? -0.6 : 0.6, 0, 0));
      door.add(at(box(0.035, 0.24, 0.045, dark), hR ? -1.1 : 1.1, -0.05, 0.035));
      const warn = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.17), new THREE.MeshBasicMaterial({ map: warnTexture() })); door.add(at(warn, hR ? -0.6 : 0.6, 0.5, 0.0165));
      const tagp = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.08), new THREE.MeshBasicMaterial({ map: tagTexture((opt && opt.tag) || m.short + ' CP1') })); door.add(at(tagp, hR ? -0.6 : 0.6, 0.72, 0.0165));
      this.doors.push({ door, cab, id: m.id, k: 0, sign: hR ? 1 : -1 });
      [1.55, 1.05, 0.6].forEach(y => cab.add(at(box(1.0, 0.035, 0.01, mat(0xb0b6bb, { metalness: 0.7 })), 0, y, 0.02)));
      [[-0.5, 0x2a2f35], [-0.38, 0x2a2f35], [-0.25, 0x3a414a], [-0.14, 0x3a414a]].forEach(([px, c], i) => cab.add(at(box(i === 1 ? 0.14 : 0.1, 0.26, 0.1, mat(c)), px, 1.55, 0.07)));
      const runLed = at(led(0.012, 0x22ff55), -0.38, 1.64, 0.125); cab.add(runLed);
      const io = { I: [], O: [] };
      const nI = opt && opt.nI ? opt.nI : m.kind === 'custom' ? 8 : Object.keys(m.io).filter(a => a.startsWith('I:0')).length, nO = opt && opt.nO ? opt.nO : m.kind === 'custom' ? 8 : Object.keys(m.io).filter(a => a.startsWith('O:')).length;
      [['I', nI, -0.265], ['O', nO, -0.155]].forEach(([k, n, x0]) => {
        for (let i = 0; i < n; i++) { const l = at(led(0.009, 0x332a00), x0 + Math.floor(i / 6) * 0.025, 1.65 - (i % 6) * 0.03, 0.125); cab.add(l); io[k].push(l); }
      });
      cab.add(at(box(0.12, 0.16, 0.12, mat(0x3d4650)), 0.2, 1.08, 0.08));
      const kflag = at(box(0.04, 0.03, 0.02, mat(0xffffff)), 0.2, 1.12, 0.15); cab.add(kflag);
      let olFlag = null;
      if (olReset) {
        cab.add(at(box(0.12, 0.1, 0.11, mat(0x3d4650)), 0.2, 0.94, 0.08));
        olFlag = at(box(0.03, 0.03, 0.03, mat(0x30c060)), 0.22, 0.95, 0.15); cab.add(olFlag);
        const btn = cyl(0.025, 0.025, 0.03, mat(0x2a6edb)); btn.rotation.x = Math.PI / 2; cab.add(at(btn, 0.17, 0.94, 0.155));
      }
      for (let i = 0; i < 10; i++) cab.add(at(box(0.03, 0.07, 0.06, mat(i < 4 ? 0x2266cc : 0x999999)), -0.4 + i * 0.04, 0.6, 0.05));
      this.hit(cab, m.id, 'cabinet', 1.15, 0, 1.1, 0.25, 'Open the control panel');
      // Machine HMI on the side of the panel
      const hmiScr = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.27), new THREE.MeshBasicMaterial({ map: hmiTexture(m.short) }));
      hmiScr.rotation.y = Math.PI / 2; cab.add(at(box(0.03, 0.33, 0.42, mat(0x23282d)), 0.615, 1.35, -0.2)); cab.add(at(hmiScr, 0.632, 1.35, -0.2));
      this.hit(cab, m.id, 'hmi', 0.42, 0.68, 1.35, -0.2, 'Use the machine HMI');
      // Safety relay / safety I/O and the two safety contactors live in a small yellow-labelled box on the other side
      const SF = root.PLCF.safety;
      if (SF && m.kind !== 'custom' && SF.has(m)) {
        cab.add(at(box(0.05, 0.34, 0.3, mat(0xc9cdd1, { roughness: 0.6 })), -0.625, 1.25, -0.2));
        cab.add(at(box(0.012, 0.06, 0.26, mat(0xf2c200)), -0.652, 1.39, -0.2));
        this.hit(cab, m.id, 'inspect:safety', 0.3, -0.68, 1.25, -0.2, `Inspect ${SF.layout(m).ctl} and the safety contactors KS1, KS2`);
      }
      cab.add(at(box(1.0, 0.06, 0.06, mat(0x9aa0a6)), 0, 1.33, 0.05));
      cab.updateMatrixWorld(true);
      this.label(cab, 'Control panel', (opt && opt.sub) || m.short + ' PLC and starter', 0, 2.2, 0);
      if (opt && opt.block) this.block(g, ...opt.block); else this.block(g, x - 0.75, x + 0.75, z - 0.75, z + 0.6);
      return { runLed, io, kflag, olFlag };
    }

    // Lockout points: a lockable main disconnect, and (pneumatic cells) an air dump valve.
    lotoGear(g, m, x, z, withAir) {
      const steel = mat(0x7f8f9d, { metalness: 0.5, roughness: 0.45 });
      g.add(at(box(0.08, 1.05, 0.08, steel), x, 0.52, z));
      g.add(at(box(0.36, 0.44, 0.2, mat(0xb9bec4, { roughness: 0.5 })), x, 1.25, z));
      const plateY = mat(0xf2c200); g.add(at(box(0.2, 0.2, 0.01, plateY), x, 1.25, z + 0.105));
      const handle = box(0.05, 0.2, 0.05, mat(0xd42020)); g.add(at(handle, x, 1.25, z + 0.14));
      const lock = new THREE.Group(); at(lock, x + 0.12, 1.12, z + 0.15); g.add(lock);
      lock.add(box(0.07, 0.08, 0.035, mat(0xd42020)));
      const shackle = new THREE.Mesh(new THREE.TorusGeometry(0.025, 0.007, 6, 12, Math.PI), mat(0xcccccc, { metalness: 0.8 })); shackle.position.y = 0.04; lock.add(shackle);
      lock.add(at(box(0.08, 0.12, 0.005, mat(0xffffff)), 0, -0.11, 0.02));
      lock.add(at(box(0.08, 0.025, 0.006, mat(0xd42020)), 0, -0.07, 0.024));
      const disc = this.hit(g, m.id, 'disc', 0.4, x, 1.25, z + 0.12, 'Main disconnect');
      this.label(g, 'Main disconnect', 'lockout point', x, 1.72, z);
      this.block(g, x - 0.2, x + 0.2, z - 0.12, z + 0.12);
      let lever = null, dump = null;
      if (withAir) {
        const ax = x + 0.55;
        g.add(at(box(0.06, 1.0, 0.06, steel), ax, 0.5, z));
        g.add(at(box(0.2, 0.12, 0.12, mat(0x2a6edb)), ax, 1.05, z + 0.02));
        lever = box(0.14, 0.025, 0.025, mat(0xf2c200)); lever.geometry.translate(0.06, 0, 0); g.add(at(lever, ax + 0.06, 1.05, z + 0.1));
        dump = this.hit(g, m.id, 'dump', 0.3, ax, 1.05, z + 0.08, 'Air dump valve');
        this.label(g, 'Air dump valve', 'lockout point', ax, 1.45, z + 0.1);
        this.block(g, ax - 0.12, ax + 0.12, z - 0.1, z + 0.1);
      }
      return {
        update: () => {
          const L = (m.loto && m.loto.own) || m.loto || {}; // (own: the handle here, whatever its feeder at MSB-1 is)
          handle.rotation.z = L.power === false ? -Math.PI / 2 : 0;
          lock.visible = !!L.lock;
          disc.userData.name = 'Main disconnect: ' + (L.lock ? 'OFF, locked by ' + (L.who || 'you') : L.power === false ? 'OFF' : 'ON');
          if (lever) { lever.rotation.y = L.dumped ? -Math.PI / 2 : 0; dump.userData.name = L.dumped ? 'Close the air dump valve (air back on)' : 'Open the air dump valve (dump the air)'; }
        }
      };
    }

    pushbuttons(g, m, x, z, sub, withReset) {
      // Every machine with a safety circuit has an E-stop (ES1) and a blue safety RESET (RS1) on its pushbutton station
      const SF = root.PLCF.safety, safe = !!(SF && m.kind !== 'custom' && SF.has(m));
      if (safe) withReset = true;
      const steel = mat(0x7f8f9d, { metalness: 0.5, roughness: 0.45 }), dark = mat(0x30353a);
      g.add(at(box(0.08, 1.05, 0.08, steel), x, 0.52, z));
      g.add(at(box(0.42, safe ? 0.44 : 0.26, 0.14, mat(0xf2c200)), x, safe ? 1.24 : 1.15, z));
      const btn = {};
      const keys = [['start', 0x1fa84a, -0.1, 'Press START (hold)'], ['stop', 0xd42020, 0.1, 'Press STOP (hold)']];
      if (withReset) { keys[0][2] = -0.13; keys[1][2] = 0; keys.push(['reset', 0x2a6edb, 0.13, safe ? 'Press the blue safety RESET' : 'Press RESET (hold)']); }
      keys.forEach(([k, col, dx, name]) => {
        const ring = cyl(0.05, 0.05, 0.02, dark); ring.rotation.x = Math.PI / 2; g.add(at(ring, x + dx, 1.15, z + 0.08));
        const b = cyl(0.04, 0.04, 0.05, mat(col, { roughness: 0.35 })); b.rotation.x = Math.PI / 2; g.add(at(b, x + dx, 1.15, z + 0.1));
        btn[k] = b; this.hit(g, m.id, k, 0.16, x + dx, 1.15, z + 0.12, name);
      });
      if (safe) {
        // red mushroom head on a yellow legend plate, above the buttons
        const plate = cyl(0.075, 0.075, 0.008, mat(0xffd21a)); plate.rotation.x = Math.PI / 2; g.add(at(plate, x, 1.36, z + 0.074));
        const es = new THREE.Group(); at(es, x, 1.36, z + 0.075); g.add(es);
        const stem = cyl(0.028, 0.028, 0.04, dark); stem.rotation.x = Math.PI / 2; es.add(at(stem, 0, 0, 0.02));
        const head = cyl(0.06, 0.06, 0.035, mat(0xc81414, { roughness: 0.4 })); head.rotation.x = Math.PI / 2; es.add(at(head, 0, 0, 0.055));
        btn.estop = es;
        this.hit(g, m.id, 'estop', 0.15, x, 1.36, z + 0.15, 'E-STOP (press it; use it again to pull it out)');
        this.hit(g, m.id, 'inspect:estop', 0.13, x + 0.28, 1.24, z, 'Inspect the E-stop and its contact blocks');
        sub = sub + `, E-STOP ES1 and blue RESET RS1 to ${SF.layout(m).ctl}`;
        this.pbs.push({ m, btn, z });
      }
      this.label(g, 'Pushbuttons', sub, x, safe ? 1.72 : 1.62, z + 0.05);
      this.block(g, x - 0.25, x + 0.25, z - 0.15, z + 0.15);
      return btn;
    }

    stackLight(g, x, z, colors, sub, y0) {
      const steel = mat(0x7f8f9d, { metalness: 0.5, roughness: 0.45 }), b = y0 ? y0 - 1.42 : 0; // y0: on top of a panel (a short stub, not a floor pole)
      if (y0) g.add(at(cyl(0.025, 0.025, 0.16, steel), x, y0 + 0.08, z)); else g.add(at(cyl(0.025, 0.025, 1.5, steel), x, 0.75, z));
      const lamps = colors.map((col, i) => {
        const m = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.05, transparent: true, opacity: 0.85, roughness: 0.3 });
        g.add(at(cyl(0.07, 0.07, 0.13, m), x, 1.58 + b + i * 0.14, z)); return { m, col };
      });
      g.add(at(cyl(0.07, 0.07, 0.03, mat(0x30353a)), x, 1.6 + b + colors.length * 0.14 - 0.05, z));
      const glow = new THREE.PointLight(0xffffff, 0, 3); at(glow, x, 1.8 + b, z + 0.3); g.add(glow);
      this.label(g, 'Stack light', sub, x, 1.95 + b + colors.length * 0.14, z);
      if (!y0) this.block(g, x - 0.12, x + 0.12, z - 0.12, z + 0.12);
      return { lamps, glow, update(on) { let gi = 0, gc = 0xffffff; lamps.forEach((l, i) => { l.m.emissiveIntensity = on[i] ? 1.4 : 0.04; l.m.opacity = on[i] ? 1 : 0.6; if (on[i]) { gi = 1.2; gc = l.col; } }); glow.intensity = gi; glow.color.setHex(gc); } };
    }

    frame(g, x0, x1, legs) {
      const steel = mat(0x7f8f9d, { metalness: 0.5, roughness: 0.45 }), L = x1 - x0, cx = (x0 + x1) / 2;
      [-0.42, 0.42].forEach(z => g.add(at(box(L, 0.16, 0.05, steel), cx, 0.86, z)));
      legs.forEach(x => [-0.4, 0.4].forEach(z => g.add(at(box(0.07, 0.8, 0.07, steel), x, 0.4, z))));
      const tex = beltTexture(Math.round(L * 2));
      g.add(at(box(L - 0.2, 0.03, 0.74, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 })), cx, 0.9, 0));
      const rollers = [x0 + 0.05, x1 - 0.05].map(x => { const rl = cyl(0.07, 0.07, 0.76, mat(0x9aa4ad, { metalness: 0.7, roughness: 0.3 }), 16); rl.rotation.x = Math.PI / 2; g.add(at(rl, x, 0.86, 0)); return rl; });
      return { tex, rollers, len: L - 0.2 };
    }

    motor(g, x, z) {
      const blue = mat(0x2f5d8c, { metalness: 0.35, roughness: 0.5 });
      g.add(at(box(0.28, 0.3, 0.24, blue), x, 0.8, z + 0.38));
      const mo = cyl(0.16, 0.16, 0.5, blue); mo.rotation.x = Math.PI / 2; g.add(at(mo, x, 0.78, z));
      for (let i = 0; i < 8; i++) { const fin = box(0.02, 0.36, 0.44, blue); at(fin, x, 0.78, z); fin.rotation.z = i * Math.PI / 8; g.add(fin); }
      const cowl = cyl(0.17, 0.17, 0.12, mat(0x24384d)); cowl.rotation.x = Math.PI / 2; g.add(at(cowl, x, 0.78, z - 0.31));
      const fan = new THREE.Group(); at(fan, x, 0.78, z - 0.38);
      for (let i = 0; i < 4; i++) { const b = box(0.28, 0.04, 0.01, mat(0xe8e8e8)); b.rotation.z = i * Math.PI / 4; fan.add(b); }
      g.add(fan);
      g.add(at(box(0.14, 0.1, 0.14, blue), x, 0.98, z + 0.03));
      return fan;
    }

    photoEye(g, x, y, sub, name) {
      const steel = mat(0x7f8f9d, { metalness: 0.5, roughness: 0.45 });
      const h = y - 0.85;
      g.add(at(box(0.04, h + 0.15, 0.04, steel), x, 0.85 + (h + 0.15) / 2 - 0.08, 0.5));
      g.add(at(box(0.07, 0.1, 0.06, mat(0x222831)), x, y, 0.47));
      const out = at(led(0.014, 0x553300), x - 0.018, y + 0.06, 0.5); g.add(out);
      g.add(at(led(0.014, 0x33ff66), x + 0.018, y + 0.06, 0.5));
      g.add(at(box(0.04, h + 0.15, 0.04, steel), x, 0.85 + (h + 0.15) / 2 - 0.08, -0.5));
      const refl = cyl(0.04, 0.04, 0.01, mat(0xcc2222, { emissive: 0x330000 })); refl.rotation.x = Math.PI / 2; g.add(at(refl, x, y, -0.47));
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 1, 6), new THREE.MeshBasicMaterial({ color: 0xff3030, transparent: true, opacity: 0.75 }));
      beam.rotation.x = Math.PI / 2; g.add(beam);
      this.label(g, name, sub, x, y + 0.5, 0.6);
      return { update(blockZ) { const z0 = 0.44, z1 = blockZ === null ? -0.46 : blockZ; beam.scale.y = z0 - z1; beam.position.set(x, y, (z0 + z1) / 2); out.material.color.setHex(blockZ !== null ? 0xffb000 : 0x3a2a00); } };
    }

    // ---------- Step 6 Part 2: the devices on a machine you built (machinekit.js), each where you put it ----------
    // Sensors stand on a post on the near side at their height; their beam stops at the product only when the sensor
    // really switches, so a diffuse eye's light going straight through a clear bottle shows. The gate pin comes up
    // through the belt, the pusher has its own reject bin, the camera looks down from 63 cm.
    kitDevices(g, m) {
      const MK = root.PLCF.MK, rt = m.sim.build, cell = m.sim, io = m.io || {}, out = [];
      const steel = mat(0x7f8f9d, { metalness: 0.5, roughness: 0.45 }), BT = 0.915;
      const addr = tag => Object.keys(io).find(k => io[k].tag === tag) || '';
      const COL = { pe_diffuse: 0x6c7a89, pe_retro: 0x2b2f36, pe_clear: 0x2f7fd8, ultra: 0xb9c2c9, prox_ind: 0xd0d6dc, prox_cap: 0xf2f5f7 };
      // the near face of the product in front of x (bottles 4.5 cm from the belt's centre, cases 21 cm), or null
      const face = x => {
        const a = cell.lx(x); let z = null;
        for (const b of cell.line.items) {
          if (b.state && b.state !== 'belt') continue;
          const bottle = b.kind === 'bottle', half = bottle ? 0.045 : 0.25;
          if (Math.abs(b.x - a) <= half + 0.005) z = Math.max(z === null ? -1 : z, bottle ? 0.045 : 0.21);
        }
        return z;
      };
      // labels of parts close together step up, so each can be read (an inline head's eyes are 5 cm apart)
      const lift = {}; { const lab = []; rt.dev.slice().sort((a, b) => a.x - b.x).forEach(d => { let k = 0; while (k < 3 && lab.some(q => q.k === k && Math.abs(q.x - d.x) < 0.3)) k++; lab.push({ x: d.x, k }); lift[d.id] = k * 0.17; }); }
      for (const d of rt.dev) {
        const K = MK.DEVS[d.kind], x = d.x, J = d.job ? MK.jobsOf(rt.build).find(j => j.tag === d.job) : null;
        const tags = J ? (J.tags || [J.tag]) : [], where = tags.map(t => (tags.length > 1 ? t + ' ' : '') + addr(t)).join(', ');
        if (K.sense) {
          const y = BT + d.h, beamM = new THREE.MeshBasicMaterial({ color: 0xff3030, transparent: true, opacity: 0.75 });
          g.add(at(box(0.04, y + 0.07 - 0.77, 0.04, steel), x, (y + 0.07 + 0.77) / 2, 0.5));
          const prox = d.kind === 'prox_ind' || d.kind === 'prox_cap', zf = prox ? 0.075 : 0.44;
          let ledZ = 0.5;
          if (prox) {
            g.add(at(box(0.02, 0.02, 0.36, steel), x, y, 0.32));
            const bar = cyl(0.016, 0.016, 0.1, mat(COL[d.kind], { metalness: 0.6 })); bar.rotation.x = Math.PI / 2; g.add(at(bar, x, y, 0.125));
            const fc = cyl(0.017, 0.017, 0.01, mat(d.kind === 'prox_cap' ? 0x2a6edb : 0xe0a800)); fc.rotation.x = Math.PI / 2; g.add(at(fc, x, y, zf));
            ledZ = 0.175;
          } else if (d.kind === 'ultra') {
            const bar = cyl(0.024, 0.024, 0.1, mat(COL.ultra, { metalness: 0.6 })); bar.rotation.x = Math.PI / 2; g.add(at(bar, x, y, 0.48));
            const fc = cyl(0.02, 0.02, 0.01, mat(0x30353a)); fc.rotation.x = Math.PI / 2; g.add(at(fc, x, y, 0.43));
          } else {
            g.add(at(box(0.07, 0.1, 0.06, mat(COL[d.kind])), x, y, 0.47));
            if (d.kind !== 'pe_diffuse') {
              g.add(at(box(0.04, y + 0.07 - 0.77, 0.04, steel), x, (y + 0.07 + 0.77) / 2, -0.5));
              const refl = cyl(0.04, 0.04, 0.01, mat(0xcc2222, { emissive: 0x330000 })); refl.rotation.x = Math.PI / 2; g.add(at(refl, x, y, -0.47));
            }
          }
          const ol = at(led(0.012, 0x553300), x - 0.016, y + (prox ? 0.025 : 0.06), ledZ); g.add(ol);
          g.add(at(led(0.012, 0x33ff66), x + 0.016, y + (prox ? 0.025 : 0.06), ledZ));
          let beam = null;
          if (!prox) {
            beam = new THREE.Mesh(d.kind === 'ultra' ? new THREE.CylinderGeometry(0.03, 0.012, 1, 10, 1, true) : new THREE.CylinderGeometry(0.006, 0.006, 1, 6), beamM);
            if (d.kind === 'ultra') { beamM.color.setHex(0xbfe8ff); beamM.opacity = 0.18; beamM.side = THREE.DoubleSide; beamM.depthWrite = false; }
            beam.rotation.x = Math.PI / 2; g.add(beam);
          }
          this.label(g, d.job || 'Spare ' + K.short.toLowerCase(), d.job ? K.short + ', ' + where : 'not wired to a job', x, y + 0.45 + lift[d.id], 0.6);
          // full length when it does not switch: to the reflector, or fading out for a diffuse eye and an ultrasonic
          const far = d.kind === 'pe_diffuse' || d.kind === 'ultra' ? -0.25 : -0.46;
          out.push({ update: () => {
            const on = rt.state(cell, d);
            ol.material.color.setHex(on ? 0xffb000 : 0x3a2a00);
            if (!beam) return;
            const fz = face(x), z1 = on ? (fz === null ? 0.045 : fz) : far;
            beam.scale.y = Math.max(0.01, zf - z1); beam.position.set(x, y, (zf + z1) / 2);
            if (d.kind === 'pe_diffuse') beamM.opacity = on ? 0.75 : 0.3;
            if (d.kind === 'ultra') beamM.opacity = on ? 0.32 : 0.14;
          } });
        } else if (d.kind === 'gate') {
          const red = mat(0xe74c3c);
          g.add(at(box(0.07, 0.1, 0.07, mat(0x55626d, { metalness: 0.4 })), x, BT - 0.09, 0));
          const pin = cyl(0.012, 0.012, 0.14, red); g.add(pin);
          this.label(g, d.job === 'IN_GATE' ? 'Entry gate' : 'Stop gate', d.job ? d.job + ' ' + where : 'spare, not wired to a job', x, BT + 0.45 + lift[d.id], 0.45);
          out.push({ update: () => { const on = rt.state(cell, d); pin.position.set(x, BT + (on ? 0.1 : 0.015) - 0.07, 0); } });
        } else if (d.kind === 'pusher') {
          const body = cyl(0.05, 0.05, 0.4, mat(0xb9c2c9, { metalness: 0.6 })); body.rotation.x = Math.PI / 2; g.add(at(body, x, BT + 0.105, 0.75));
          const rod = new THREE.Group(); g.add(rod); rod.add(at(box(0.16, 0.16, 0.03, mat(0xe0a800, { metalness: 0.3 })), 0, 0, 0));
          const shaft = cyl(0.012, 0.012, 0.6, steel); shaft.rotation.x = Math.PI / 2; rod.add(at(shaft, 0, 0, 0.3));
          g.add(at(box(0.6, 0.4, 0.5, mat(0xc0392b)), x, 0.4, -1.15));
          const two = d.job === 'REJECT2'; // (Part 6f) the sorter's second pusher has its own valve and the rework bin
          this.label(g, two ? 'Rework pusher' : 'Reject pusher', d.job ? d.job + ' ' + where + (two ? ', rework bin behind the belt' : ', bin behind the belt') : 'spare, not wired to a job', x, 1.55, 0.75);
          out.push({ update: () => rod.position.set(x, BT + 0.105, 0.5 - ((two ? cell.pusher2 : cell.pusher) || 0) * 0.6) });
        } else if (d.kind === 'camera') {
          const cy = BT + 0.63;
          g.add(at(box(0.04, cy + 0.06 - 0.77, 0.04, steel), x, (cy + 0.06 + 0.77) / 2, 0.55)); g.add(at(box(0.04, 0.04, 0.55, steel), x, cy + 0.06, 0.29));
          g.add(at(box(0.16, 0.1, 0.16, mat(0x1d3557)), x, cy, 0.02));
          const ledC = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), new THREE.MeshBasicMaterial({ color: 0x333333 })); g.add(at(ledC, x, cy - 0.06, 0.02));
          const coneM = new THREE.MeshBasicMaterial({ color: 0xbfe8ff, transparent: true, opacity: 0.08, depthWrite: false, side: THREE.DoubleSide });
          const cone = new THREE.Mesh(new THREE.ConeGeometry(0.07, cy - 0.06 - BT, 14, 1, true), coneM); g.add(at(cone, x, (cy - 0.06 + BT) / 2, 0.02));
          this.label(g, 'Inspection camera', d.job ? where : 'spare, not wired to a job', x, cy + 0.42, 0.3);
          out.push({ update: () => {
            const on = rt.state(cell, d), bad = on && d.job && cell.inputs()[3];
            ledC.material.color.setHex(bad ? 0xff2a2a : on ? 0x22dd55 : 0x333333); coneM.opacity = on ? 0.2 : 0.08;
          } });
        }
      }
      return out;
    }

    boxes(g, list, meshes, mats, geoFor, yOf) {
      const seen = new Set();
      for (const b of list) {
        let m = meshes.get(b.id);
        if (!m) { m = new THREE.Mesh(geoFor(b), mats(b)); m.castShadow = m.receiveShadow = true; g.add(m); meshes.set(b.id, m); m.rotation.y = (b.shade - 0.5) * 0.08; }
        m.position.set(b.x, yOf(b), b.z || 0);
        seen.add(b.id);
      }
      for (const [id, m] of meshes) if (!seen.has(id)) { g.remove(m); meshes.delete(id); }
    }

    // ---------- Cell 1: conveyor ----------
    buildConveyor(m) {
      const g = new THREE.Group(); at(g, m.origin[0], 0, m.origin[1]); this.scene.add(g);
      const CELL = root.PLCF.CELL, cell = m.sim, plc = m.plc;
      const steel = mat(0x7f8f9d, { metalness: 0.5, roughness: 0.45 }), dark = mat(0x30353a, { metalness: 0.3 });
      this.zone(g, -5.6, 4.0, -2.4, 1.8);
      const fr = this.frame(g, -3.25, 3.15, [-2.9, -1, 1, 2.8]);
      [-2.9, 2.8].forEach(x => g.add(at(box(0.05, 0.05, 0.8, steel), x, 0.25, 0)));
      g.add(at(box(0.06, 0.3, 0.8, mat(0xf2c200)), CELL.END_STOP + 0.03, 1.05, 0));
      const fan = this.motor(g, -3.2, -0.98);
      this.label(g, 'M1 conveyor motor', '0.75 kW, FLA 4.0 A', -3.2, 1.55, -1.0);
      const pe = this.photoEye(g, CELL.PE_X, 1.04, 'I:0/2', 'PE1 photo-eye');
      // Packer gantry
      const gy = mat(0xe0a800, { metalness: 0.3 });
      [-0.6, 0.6].forEach(z => g.add(at(box(0.08, 1.9, 0.08, gy), 2.78, 0.95, z)));
      g.add(at(box(0.1, 0.1, 1.3, gy), 2.78, 1.9, 0));
      const grip = new THREE.Group(); grip.add(at(box(0.04, 0.6, 0.04, steel), 0, 0.3, 0)); grip.add(box(0.36, 0.04, 0.3, dark));
      at(grip, 2.78, 1.6, 0); g.add(grip);
      this.label(g, 'Packer', 'takes boxes at the end', 2.8, 2.25, 0);
      const stack = this.stackLight(g, 3.45, -0.7, [0x22dd55, 0xffaa00, 0xff2a2a], 'O:0/1 to O:0/3');
      const btn = this.pushbuttons(g, m, -1.4, 1.25, 'START I:0/0, STOP I:0/1');
      const lo = this.lotoGear(g, m, -2.15, 1.25, false);
      this.hit(g, m.id, 'inspect:pe1', 0.3, CELL.PE_X, 1.04, 0.47, 'Inspect PE1 photo-eye');
      this.hit(g, m.id, 'inspect:belt', 0.5, 0.6, 1.0, 0.1, 'Inspect the conveyor belt');
      const cab = this.cabinet(g, m, -4.7, -1.4, 0.9, true);
      this.pc(g, m, -4.0, 1.2, 'Cell 1 PLC  online');
      this.label(g, 'Infeed', 'boxes arrive here', -2.75, 1.6, 0);
      this.titleLabel(g, 'CELL 1', 'Box conveyor', 0, 2.9, -1.2);
      this.block(g, -3.45, 3.25, -0.62, 0.62); this.block(g, -3.45, -2.95, -1.45, -0.5);
      const bmats = [0, 1, 2].map(i => new THREE.MeshStandardMaterial({ map: boxTexture(false), color: new THREE.Color().setHSL(0.09, 0.35, 0.62 + i * 0.06), roughness: 0.85 }));
      const bgeo = new THREE.BoxGeometry(CELL.BOX - 0.01, 0.32, 0.4);
      const meshes = new Map();
      return {
        m, g,
        update: (dt, t) => {
          fr.tex.offset.x = -cell.beltPos / (fr.len / Math.round(6.4 * 2));
          fr.rollers.forEach(r => r.rotation.y = -cell.beltPos / 0.07);
          fan.rotation.z = -cell.beltPos * 40;
          this.boxes(g, cell.boxes, meshes, b => bmats[b.id % 3], () => bgeo, b => 0.915 + 0.16 + b.y);
          const blocker = cell.boxes.find(b => b.state !== 'lift' && Math.abs(b.x - CELL.PE_X) < CELL.BOX / 2);
          pe.update(blocker ? 0.2 : null);
          const p = cell.packer; let gyy = 1.6, gx = 2.78;
          if (p.phase === 'pack') { gyy = 1.6 - Math.min(1, p.t / 0.6) * 0.33; gx = p.box.x; }
          if (p.phase === 'lift') { gyy = 1.27 + p.box.y; gx = p.box.x; }
          grip.position.y += (gyy - grip.position.y) * Math.min(1, dt * 10); grip.position.x = gx;
          stack.update(cell.lights); lo.update();
          btn.start.position.z = 1.25 + (cell.startHeld ? 0.075 : 0.1);
          btn.stop.position.z = 1.25 + (cell.stopHeld ? 0.075 : 0.1);
          this.panelLeds(cab, plc, t, cell.contactor);
          const PW = root.PLCF.power, olTrip = cell.ol.tripped || !!(PW && PW.net(m).B[0] && PW.tripped(m, PW.net(m).B[0])); // a jam or the 480 V side
          cab.olFlag.material.color.setHex(olTrip ? 0xff6a00 : 0x30c060);
          cab.olFlag.position.z = olTrip ? 0.17 : 0.15;
        }
      };
    }

    panelLeds(cab, plc, t, contactor) {
      cab.runLed.material.color.setHex(plc.mode === 'RUN' ? 0x22ff55 : (Math.sin(t * 6) > 0 ? 0xffaa00 : 0x332200));
      cab.io.I.forEach((l, i) => l.material.color.setHex(plc.I[i] ? 0xffd000 : 0x2e2600));
      cab.io.O.forEach((l, i) => l.material.color.setHex(plc.out()[i] ? 0xffd000 : 0x2e2600));
      cab.kflag.position.z = contactor ? 0.13 : 0.15;
      cab.kflag.material.color.setHex(contactor ? 0x30c060 : 0xffffff);
    }

    // ---------- Cell 2: pneumatic sorter ----------
    buildSorter(m) {
      const g = new THREE.Group(); at(g, m.origin[0], 0, m.origin[1]); this.scene.add(g);
      const S2 = root.PLCF.SORTER, cell = m.sim, plc = m.plc;
      const steel = mat(0x7f8f9d, { metalness: 0.5, roughness: 0.45 }), dark = mat(0x30353a, { metalness: 0.3 });
      this.zone(g, -2.2, 6.4, -2.4, 1.9);
      const fr = this.frame(g, 0, 5.1, [0.3, 2.5, 4.8]);
      const fan = this.motor(g, 0.1, -0.98);
      this.label(g, 'M2 conveyor motor', 'O:0/0', 0.1, 1.55, -1.0);
      const peT = this.photoEye(g, S2.PE_TALL, 1.32, 'I:0/2, sees tall boxes only', 'PE_TALL high eye');
      const peP = this.photoEye(g, S2.PE_PUSH, 1.0, 'I:0/3', 'PE_PUSH');
      // Pneumatic cylinder on the +z side, pushing toward -z
      const cx = S2.PE_PUSH;
      g.add(at(box(0.5, 0.06, 0.8, steel), cx, 0.98, 0.9));
      g.add(at(box(0.06, 0.95, 0.06, steel), cx - 0.2, 0.48, 1.25)); g.add(at(box(0.06, 0.95, 0.06, steel), cx + 0.2, 0.48, 1.25));
      const body = cyl(0.07, 0.07, 0.7, mat(0xb8c2ca, { metalness: 0.7, roughness: 0.3 })); body.rotation.x = Math.PI / 2; g.add(at(body, cx, 1.1, 1.0));
      [0.66, 1.34].forEach(z => g.add(at(box(0.16, 0.16, 0.04, mat(0x2a2f35)), cx, 1.1, z)));
      const rod = cyl(0.022, 0.022, 1, mat(0xe6e9ec, { metalness: 0.9, roughness: 0.15 })); rod.rotation.x = Math.PI / 2; g.add(rod);
      const plate = box(0.5, 0.26, 0.03, mat(0xe07a00)); g.add(plate);
      const reeds = [1.28, 0.72].map(z => { g.add(at(box(0.03, 0.03, 0.08, mat(0x222222)), cx + 0.075, 1.15, z)); const l = at(led(0.012, 0x330000), cx + 0.09, 1.17, z); g.add(l); return l; });
      this.label(g, 'Pusher cylinder', 'reed switches I:0/4 home, I:0/5 out', cx, 1.75, 1.1);
      // Valve with solenoid Y1
      g.add(at(box(0.12, 0.08, 0.2, mat(0x2a6edb)), cx + 0.55, 1.0, 1.2));
      const sol = at(box(0.07, 0.07, 0.07, mat(0x222222)), cx + 0.55, 1.07, 1.33); g.add(sol);
      const solLed = at(led(0.012, 0x331a00), cx + 0.55, 1.11, 1.37); g.add(solLed);
      this.label(g, 'Valve Y1', 'solenoid O:0/1, spring return', cx + 0.75, 1.45, 1.35);
      // Air prep unit (FRL) with hand valve
      const fx = 4.3, fz = 1.5;
      g.add(at(box(0.08, 1.3, 0.08, steel), fx, 0.65, fz));
      g.add(at(box(0.36, 0.08, 0.1, mat(0x3b5f99)), fx, 1.25, fz + 0.06));
      const bowl = cyl(0.05, 0.04, 0.16, mat(0xaad4ff, { transparent: true, opacity: 0.6 })); g.add(at(bowl, fx - 0.1, 1.13, fz + 0.06));
      const gauge = cyl(0.045, 0.045, 0.02, mat(0xffffff)); gauge.rotation.x = Math.PI / 2; g.add(at(gauge, fx + 0.04, 1.33, fz + 0.12));
      const needle = box(0.004, 0.035, 0.004, mat(0xcc0000)); needle.geometry.translate(0, 0.016, 0); g.add(at(needle, fx + 0.04, 1.33, fz + 0.135));
      const lever = box(0.16, 0.025, 0.025, mat(0xd42020)); lever.geometry.translate(0.07, 0, 0); g.add(at(lever, fx + 0.12, 1.25, fz + 0.12));
      const hose = at(cyl(0.008, 0.008, 1.4, mat(0x2266cc), 6), fx - 0.35, 1.2, fz - 0.2); hose.rotation.z = 1.2; g.add(hose);
      this.hit(g, m.id, 'air', 0.3, fx + 0.1, 1.25, fz + 0.12, 'Open / close air supply valve');
      this.label(g, 'Air supply', 'hand valve, 6 bar', fx, 1.75, fz);
      this.block(g, fx - 0.2, fx + 0.25, fz - 0.15, fz + 0.2);
      // Bins
      const rej = mat(0xb8302a), good = mat(0x3a7d44);
      const bin = (x, z, w, d, mm) => { g.add(at(box(w, 0.04, d, mm), x, 0.02, z)); [[0, d / 2, w, 0.04], [0, -d / 2, w, 0.04], [w / 2, 0, 0.04, d], [-w / 2, 0, 0.04, d]].forEach(([dx, dz, ww, dd]) => g.add(at(box(ww, 0.4, dd, mm), x + dx, 0.2, z + dz))); };
      bin(cx, -1.05, 0.9, 0.7, rej); bin(5.55, 0, 0.7, 0.9, good);
      this.label(g, 'Reject bin', '', cx, 0.9, -1.3);
      this.label(g, 'To shipping', '', 5.6, 0.9, 0.3);
      const stack = this.stackLight(g, 5.3, -1.0, [0x22dd55, 0xff2a2a], 'O:0/2 green, O:0/3 red');
      const btn = this.pushbuttons(g, m, 1.0, 1.25, 'START I:0/0, STOP I:0/1');
      const lo = this.lotoGear(g, m, 1.75, 1.3, true);
      this.hit(g, m.id, 'inspect:petall', 0.3, S2.PE_TALL, 1.32, 0.47, 'Inspect PE_TALL photo-eye');
      this.hit(g, m.id, 'inspect:sol', 0.3, cx + 0.55, 1.05, 1.27, 'Inspect valve Y1 solenoid');
      const cab = this.cabinet(g, m, -1.3, -1.4, 0.7, false);
      this.pc(g, m, -0.6, 1.4, 'Cell 2 PLC  online');
      this.titleLabel(g, 'CELL 2', 'Pneumatic sorter', 2.5, 2.9, -1.2);
      this.block(g, -0.05, 5.15, -0.62, 0.62); this.block(g, -0.2, 0.4, -1.45, -0.5);
      this.block(g, cx - 0.3, cx + 0.8, 0.6, 1.45); this.block(g, cx - 0.5, cx + 0.5, -1.45, -0.65); this.block(g, 5.15, 5.95, -0.5, 0.5);
      const mk = tall => [0, 1, 2].map(i => new THREE.MeshStandardMaterial({ map: boxTexture(tall), color: new THREE.Color().setHSL(0.09, 0.35, 0.62 + i * 0.06), roughness: 0.85 }));
      const mats = { s: mk(false), t: mk(true) };
      const geo = { s: new THREE.BoxGeometry(S2.BOX - 0.01, 0.32, 0.4), t: new THREE.BoxGeometry(S2.BOX - 0.01, 0.58, 0.4) };
      const meshes = new Map();
      return {
        m, g,
        update: (dt, t) => {
          fr.tex.offset.x = -cell.beltPos / (fr.len / Math.round(5.1 * 2));
          fr.rollers.forEach(r => r.rotation.y = -cell.beltPos / 0.07);
          fan.rotation.z = -cell.beltPos * 40;
          this.boxes(g, cell.boxes, meshes, b => mats[b.tall ? 't' : 's'][b.id % 3], b => geo[b.tall ? 't' : 's'], b => 0.915 + (b.tall ? 0.29 : 0.16) + b.y);
          const inBeam = (x, tallOnly) => cell.boxes.find(b => b.state === 'belt' && (!tallOnly || b.tall) && b.z > -0.55 && Math.abs(b.x - x) < S2.BOX / 2);
          const bt = inBeam(S2.PE_TALL, true); peT.update(bt ? Math.min(0.44, bt.z + 0.2) : null);
          const bp = inBeam(S2.PE_PUSH, false); peP.update(bp ? Math.min(0.44, bp.z + 0.2) : null);
          const pz = cell.plateZ();
          plate.position.set(cx, 1.1, pz + 0.015);
          const rl = 0.66 - pz; rod.scale.y = Math.max(0.01, rl); rod.position.set(cx, 1.1, pz + rl / 2);
          reeds[0].material.color.setHex(cell.cyl < 0.04 ? 0xff3020 : 0x330000);
          reeds[1].material.color.setHex(cell.cyl > 0.96 ? 0xff3020 : 0x330000);
          solLed.material.color.setHex(cell.sol ? 0xffb000 : 0x331a00);
          lever.rotation.y = cell.air ? 0 : -Math.PI / 2; lo.update();
          const target = cell.hasAir() ? 1 : 0; needle.userData.p = (needle.userData.p || 0) + (target - (needle.userData.p || 0)) * Math.min(1, dt * 2);
          needle.rotation.z = 1.2 - needle.userData.p * 2.2;
          stack.update(cell.lights);
          btn.start.position.z = 1.25 + (cell.startHeld ? 0.075 : 0.1);
          btn.stop.position.z = 1.25 + (cell.stopHeld ? 0.075 : 0.1);
          this.panelLeds(cab, plc, t, cell.contactor);
        }
      };
    }


    // ---------- Cell 3: palletizer ----------
    buildPalletizer(m) {
      const g = new THREE.Group(); at(g, m.origin[0], 0, m.origin[1]); this.scene.add(g);
      const S3 = root.PLCF.PALLETIZER, cell = m.sim, plc = m.plc;
      const steel = mat(0x7f8f9d, { metalness: 0.5, roughness: 0.45 }), dark = mat(0x30353a, { metalness: 0.3 });
      const orange = mat(0xe07a00, { metalness: 0.3, roughness: 0.5 }), yellow = mat(0xf2c200);
      this.zone(g, -2.2, 8.2, -2.4, 2.0);
      const fr = this.frame(g, 0, S3.END_STOP + 0.05, [0.3, 1.6, 2.9]);
      g.add(at(box(0.06, 0.3, 0.8, yellow), S3.END_STOP + 0.03, 1.05, 0));
      const fan = this.motor(g, 0.1, -0.98);
      const pe = this.photoEye(g, S3.PICK_X, 1.04, 'I:0/2', 'BOX_AT_PICK eye');
      this.hit(g, m.id, 'inspect:pickeye', 0.3, S3.PICK_X, 1.04, 0.47, 'Inspect the BOX_AT_PICK eye and its cable');
      // Pallet roller conveyor
      const rollers = [];
      [-0.5, 0.5].forEach(z => g.add(at(box(4.2, 0.12, 0.05, steel), 5.4, 0.2, z)));
      for (let x = 3.45; x < 7.4; x += 0.25) { const r = cyl(0.035, 0.035, 1.0, mat(0x9aa4ad, { metalness: 0.7, roughness: 0.3 }), 10); r.rotation.x = Math.PI / 2; g.add(at(r, x, 0.21, 0)); rollers.push(r); }
      [3.5, 5.4, 7.3].forEach(x => [-0.5, 0.5].forEach(z => g.add(at(box(0.05, 0.16, 0.05, steel), x, 0.08, z))));
      this.label(g, 'Pallet conveyor', 'O:0/5, PAL_IN_POS I:0/8', 6.8, 0.95, 0.2);
      // Gantry frame
      [[2.4, -0.9], [2.4, 0.9], [5.5, -0.9], [5.5, 0.9]].forEach(([x, z]) => g.add(at(box(0.12, 2.6, 0.12, orange), x, 1.3, z)));
      [-0.9, 0.9].forEach(z => g.add(at(box(3.25, 0.14, 0.14, orange), 3.95, 2.6, z)));
      const bridge = new THREE.Group(); g.add(bridge);
      bridge.add(at(box(0.16, 0.14, 1.95, orange), 0, 2.72, 0));
      const carriage = at(box(0.24, 0.2, 0.24, dark), 0, 2.72, 0); bridge.add(carriage);
      const mast = box(0.07, 1, 0.07, mat(0xb8c2ca, { metalness: 0.7, roughness: 0.3 })); bridge.add(mast);
      const cup = box(0.3, 0.05, 0.22, dark); bridge.add(cup);
      const vacLed = led(0.015, 0x220000); bridge.add(vacLed);
      this.label(g, 'Gantry', 'traverse O:0/1 fwd, O:0/2 rev', 3.9, 3.2, 0);
      this.label(g, 'Vacuum head', 'lower O:0/3, vacuum O:0/4', 2.9, 2.0, 0.6);
      // Pallets
      const palGeo = new THREE.BoxGeometry(1.1, 0.14, 0.9), wood = mat(0xb08a5a, { roughness: 0.9 });
      const palMeshes = new Map();
      // Guarding: fence on three sides, light curtain on the open side
      const [zx0, zx1, zz0, zz1] = S3.ZONE;
      const mesh = new THREE.MeshStandardMaterial({ color: 0x222831, transparent: true, opacity: 0.35, roughness: 0.8 });
      const fence = (x0, z0, x1, z1) => {
        const len = Math.hypot(x1 - x0, z1 - z0), cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, ry = Math.atan2(z1 - z0, x1 - x0);
        const pnl = box(len, 1.25, 0.02, mesh); at(pnl, cx, 0.75, cz); pnl.rotation.y = -ry; pnl.castShadow = false; g.add(pnl);
        [[x0, z0], [x1, z1]].forEach(([px, pz]) => g.add(at(box(0.06, 1.4, 0.06, yellow), px, 0.7, pz)));
      };
      fence(zx0, zz0, zx1, zz0); fence(zx1, zz0, zx1, -0.6); fence(zx1, 0.6, zx1, zz1); fence(zx0, 0.6, zx0, zz1);
      this.block(g, zx0, zx1, zz0 - 0.05, zz0 + 0.05); this.block(g, zx1 - 0.05, zx1 + 0.05, zz0, zz1); this.block(g, zx0 - 0.05, zx0 + 0.05, 0.6, zz1);
      const lcPosts = [zx0, zx1].map(x => { const p = box(0.08, 1.6, 0.08, mat(0xf2c200)); g.add(at(p, x, 0.8, zz1)); return p; });
      const beams = [];
      for (let i = 0; i < 6; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(zx1 - zx0, 0.006, 0.006), new THREE.MeshBasicMaterial({ color: 0xff2020, transparent: true, opacity: 0.55 })); g.add(at(b, (zx0 + zx1) / 2, 0.3 + i * 0.22, zz1)); beams.push(b); }
      this.label(g, 'Light curtain', 'CURTAIN_OK I:0/9, OSSDs to SR1, walk in to test', (zx0 + zx1) / 2, 1.95, zz1);
      this.hit(g, m.id, 'inspect:curtainsf', 0.25, zx1, 1.3, zz1, 'Inspect the light curtain LC1 and its cable');
      const stack = this.stackLight(g, 7.7, -1.1, [0x22dd55, 0xffaa00, 0xff2a2a], 'O:0/6 to O:0/8');
      const btn = this.pushbuttons(g, m, 1.2, 1.45, 'START, STOP, RESET I:0/10', true);
      const lo = this.lotoGear(g, m, 1.95, 1.5, true);
      const cupHit = this.hit(bridge, m.id, 'inspect:cup', 0.35, 0, 1.9, 0, 'Inspect the vacuum cup');
      const swHit = this.hit(bridge, m.id, 'inspect:headsw', 0.35, 0, 2.5, 0, 'Inspect HEAD_UP limit switch');
      const cab = this.cabinet(g, m, -1.3, -1.4, 0.7, false);
      this.pc(g, m, -0.6, 1.5, 'Cell 3 PLC  online');
      this.titleLabel(g, 'CELL 3', 'Palletizer', 3.5, 3.6, -1.2);
      this.block(g, -0.05, S3.END_STOP + 0.1, -0.62, 0.62); this.block(g, -0.2, 0.4, -1.45, -0.5);
      this.block(g, 3.35, 7.5, -0.6, 0.6);
      [[2.4, -0.9], [2.4, 0.9], [5.5, -0.9], [5.5, 0.9]].forEach(([x, z]) => this.block(g, x - 0.1, x + 0.1, z - 0.1, z + 0.1));
      const bmats = [0, 1, 2].map(i => new THREE.MeshStandardMaterial({ map: boxTexture(false), color: new THREE.Color().setHSL(0.09, 0.35, 0.62 + i * 0.06), roughness: 0.85 }));
      const bgeo = new THREE.BoxGeometry(S3.BW - 0.01, S3.BH, S3.BD);
      const meshes = new Map();
      let rollPos = 0;
      return {
        m, g,
        update: (dt, t) => {
          fr.tex.offset.x = -cell.beltPos / (fr.len / Math.round(3.15 * 2));
          fr.rollers.forEach(r => r.rotation.y = -cell.beltPos / 0.07);
          fan.rotation.z = -cell.beltPos * 40;
          if (cell.out[5]) rollPos += S3.PAL_V * dt;
          rollers.forEach(r => r.rotation.y = -rollPos / 0.035);
          this.boxes(g, cell.boxes, meshes, b => bmats[b.id % 3], () => bgeo, b => {
            if (b.state === 'held') return b.hy + S3.BH / 2;
            if (b.state === 'pallet') return S3.PAL_TOP + b.layer * S3.BH + S3.BH / 2;
            if (b.state === 'fall') { if (b.y0 === undefined) b.y0 = (b.hy !== undefined ? b.hy : S3.BELT_Y) + S3.BH / 2; return Math.max(S3.BH / 2, b.y0 - 4.9 * b.t * b.t); }
            return S3.BELT_Y + 0.015 + S3.BH / 2 + b.y;
          });
          // Pallets
          const seen = new Set();
          for (const p of cell.pallets) {
            let pm = palMeshes.get(p.id);
            if (!pm) { pm = new THREE.Mesh(palGeo, wood); pm.castShadow = pm.receiveShadow = true; g.add(pm); palMeshes.set(p.id, pm); }
            pm.position.set(p.x, S3.PAL_TOP - 0.07, 0); seen.add(p.id);
          }
          for (const [id, pm] of palMeshes) if (!seen.has(id)) { g.remove(pm); palMeshes.delete(id); }
          const ab = cell.boxAtPick(); pe.update(ab ? 0.2 : null);
          // Gantry
          const h = cell.head, xz = cell.headXZ();
          bridge.position.x = xz.x; carriage.position.z = xz.z;
          const top = 2.62, bot = h.z + 0.05;
          mast.scale.y = Math.max(0.05, top - bot); mast.position.set(0, (top + bot) / 2, xz.z);
          cup.position.set(0, h.z + 0.025, xz.z);
          vacLed.position.set(0.17, h.z + 0.08, xz.z); cupHit.position.set(0, h.z + 0.02, xz.z); swHit.position.set(0, 2.5, xz.z); lo.update(); vacLed.material.color.setHex(cell.out[4] ? (h.box ? 0x30ff60 : 0xffb000) : 0x220000);
          // Light curtain
          beams.forEach(b => { b.visible = !cell.person; });
          lcPosts.forEach(p => p.material.color.setHex(cell.person ? 0xff3020 : 0xf2c200));
          stack.update(cell.lights);
          btn.start.position.z = 1.45 + (cell.startHeld ? 0.075 : 0.1);
          btn.stop.position.z = 1.45 + (cell.stopHeld ? 0.075 : 0.1);
          btn.reset.position.z = 1.45 + (cell.resetHeld ? 0.075 : 0.1);
          this.panelLeds(cab, plc, t, cell.out[0]);
        }
      };
    }


    // ---------- Cell 4: batch mixer ----------
    buildMixer(m) {
      const g = new THREE.Group(); at(g, m.origin[0], 0, m.origin[1]); this.scene.add(g);
      const S4 = root.PLCF.MIXER, cell = m.sim, plc = m.plc;
      const steel = mat(0xb8c2ca, { metalness: 0.8, roughness: 0.3 }), dark = mat(0x30353a, { metalness: 0.3 });
      const pipe = mat(0x9aa4ad, { metalness: 0.8, roughness: 0.35 });
      this.zone(g, -2.2, 5.2, -2.4, 2.0);
      const TX = 2.0, TZ = -0.3, R = 0.8, Y0 = 0.62, H = 1.8;
      [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([a, b]) => g.add(at(box(0.08, 0.62, 0.08, steel), TX + a * 0.55, 0.31, TZ + b * 0.55)));
      const shell = new THREE.Mesh(new THREE.CylinderGeometry(R, R, H, 40, 1, true), new THREE.MeshStandardMaterial({ color: 0xcfe3ef, transparent: true, opacity: 0.22, roughness: 0.1, metalness: 0.2, side: THREE.DoubleSide, depthWrite: false }));
      g.add(at(shell, TX, Y0 + H / 2, TZ));
      [Y0, Y0 + H].forEach(y => g.add(at(cyl(R + 0.03, R + 0.03, 0.06, steel, 40), TX, y, TZ)));
      g.add(at(cyl(R - 0.05, R, 0.08, steel, 40), TX, Y0 - 0.04, TZ));
      for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + 0.4; g.add(at(box(0.04, H, 0.04, steel), TX + Math.cos(a) * (R + 0.02), Y0 + H / 2, TZ + Math.sin(a) * (R + 0.02))); }
      const liqMat = new THREE.MeshStandardMaterial({ color: 0x3a8fd8, transparent: true, opacity: 0.8, roughness: 0.2 });
      const liquid = new THREE.Mesh(new THREE.CylinderGeometry(R - 0.03, R - 0.03, 1, 40), liqMat); g.add(liquid);
      // Agitator
      g.add(at(cyl(0.16, 0.16, 0.32, mat(0x2f5d8c, { metalness: 0.35, roughness: 0.5 })), TX, Y0 + H + 0.22, TZ));
      g.add(at(box(0.5, 0.05, 0.5, steel), TX, Y0 + H + 0.04, TZ));
      const agit = new THREE.Group(); at(agit, TX, 0, TZ); g.add(agit);
      agit.add(at(cyl(0.025, 0.025, H, steel, 10), 0, Y0 + H / 2 + 0.1, 0));
      for (let i = 0; i < 3; i++) { const bl = box(0.42, 0.03, 0.1, steel); bl.geometry.translate(0.21, 0, 0); bl.rotation.y = i * 2.094; bl.rotation.x = 0.35; agit.add(at(bl, 0, Y0 + 0.35, 0)); }
      this.label(g, 'Agitator', 'O:0/2', TX, Y0 + H + 0.75, TZ);
      this.hit(g, m.id, 'inspect:agit', 0.55, TX, Y0 + H + 0.22, TZ, 'Inspect the agitator motor and coupling');
      // Heater coil
      const coilMat = new THREE.MeshStandardMaterial({ color: 0x553322, emissive: 0xff3300, emissiveIntensity: 0, metalness: 0.6 });
      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.025, 8, 40), coilMat); coil.rotation.x = Math.PI / 2; g.add(at(coil, TX, Y0 + 0.12, TZ));
      const coil2 = coil.clone(); coil2.scale.set(0.7, 0.7, 0.7); g.add(at(coil2, TX, Y0 + 0.12, TZ));
      this.label(g, 'Heater', 'O:0/3, in the bottom', TX - 1.0, Y0 + 0.25, TZ + 0.6);
      // Fill line and valve
      g.add(at(cyl(0.05, 0.05, 2.95, pipe, 12), 3.3, 1.475, TZ));
      const hp = cyl(0.05, 0.05, 1.0, pipe, 12); hp.rotation.z = Math.PI / 2; g.add(at(hp, 2.8, 2.95, TZ));
      g.add(at(cyl(0.05, 0.05, 0.5, pipe, 12), 2.3, 2.7, TZ));
      const fv = box(0.16, 0.18, 0.16, mat(0xd0d6da, { metalness: 0.6 })); g.add(at(fv, 3.3, 1.6, TZ));
      g.add(at(box(0.14, 0.14, 0.14, mat(0xf2c200)), 3.3, 1.77, TZ));
      const fInd = box(0.16, 0.02, 0.03, mat(0xd42020)); g.add(at(fInd, 3.3, 1.85, TZ));
      this.label(g, 'Fill valve', 'O:0/0', 3.7, 2.1, TZ);
      // Drain line and valve
      g.add(at(cyl(0.05, 0.05, 0.4, pipe, 12), TX, 0.4, TZ));
      const dp = cyl(0.05, 0.05, 1.6, pipe, 12); dp.rotation.z = Math.PI / 2; g.add(at(dp, TX - 0.8, 0.22, TZ));
      const dv = box(0.16, 0.16, 0.16, mat(0xd0d6da, { metalness: 0.6 })); g.add(at(dv, TX - 0.75, 0.22, TZ));
      g.add(at(box(0.14, 0.14, 0.14, mat(0xf2c200)), TX - 0.75, 0.38, TZ));
      const dInd = box(0.16, 0.02, 0.03, mat(0xd42020)); g.add(at(dInd, TX - 0.75, 0.46, TZ));
      g.add(at(box(0.5, 0.01, 0.5, mat(0x222222)), TX - 1.7, 0.006, TZ));
      this.label(g, 'Drain valve', 'O:0/1', TX - 0.75, 0.85, TZ + 0.5);
      g.add(at(cyl(0.035, 0.035, 0.12, mat(0xd42020), 10), TX - 1.15, 0.36, TZ)); // bypass hand valve
      this.hit(g, m.id, 'inspect:drain', 0.35, TX - 0.95, 0.35, TZ + 0.1, 'Inspect the drain valve and its manual bypass');
      // Level switches on the front of the tank
      const lvl = (frac, name) => { const y = Y0 + frac * H; g.add(at(box(0.08, 0.06, 0.12, dark), TX, y, TZ + R + 0.06)); const l = at(led(0.014, 0x221a00), TX + 0.06, y + 0.02, TZ + R + 0.12); g.add(l); this.label(g, name, '', TX + 0.75, y, TZ + R + 0.1); return l; };
      const lLow = lvl(S4.LOW / S4.CAP, 'LVL_LOW I:0/2'), lHigh = lvl(S4.HIGH / S4.CAP, 'LVL_HIGH I:0/3'), lOver = lvl(S4.OVERFLOW / S4.CAP, 'OVERFLOW I:0/4');
      // Temperature transmitter with live display
      const tc = document.createElement('canvas'); tc.width = 256; tc.height = 128; const tg = tc.getContext('2d');
      const ttex = new THREE.CanvasTexture(tc);
      g.add(at(box(0.26, 0.18, 0.08, mat(0x2a6edb)), TX - 0.6, 1.3, TZ + 0.62));
      const disp = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.11), new THREE.MeshBasicMaterial({ map: ttex })); g.add(at(disp, TX - 0.6, 1.3, TZ + 0.665));
      this.label(g, 'Temperature', 'TEMP I:1.0, 4-20 mA', TX - 0.9, 1.65, TZ + 0.8);
      let lastTxt = '';
      const stack = this.stackLight(g, 4.5, -1.1, [0x22dd55, 0xff2a2a], 'O:0/4 green, O:0/5 red');
      const btn = this.pushbuttons(g, m, 0.6, 1.45, 'START I:0/0, STOP I:0/1');
      const lo = this.lotoGear(g, m, 3.75, 1.2, false);
      this.hit(g, m.id, 'inspect:temp', 0.3, TX - 0.6, 1.3, TZ + 0.66, 'Inspect the temperature transmitter');
      const cab = this.cabinet(g, m, -1.3, -1.4, 0.7, false);
      this.pc(g, m, -0.6, 1.5 + 0.0, 'Cell 4 PLC  online');
      this.titleLabel(g, 'CELL 4', 'Batch mixer', 2.0, 3.7, -1.2);
      this.block(g, TX - R - 0.05, TX + R + 0.05, TZ - R - 0.05, TZ + R + 0.15); this.block(g, 3.2, 3.4, TZ - 0.1, TZ + 0.1);
      const blue = new THREE.Color(0x3a8fd8), hot = new THREE.Color(0xe8862a);
      return {
        m, g,
        update: (dt, t) => {
          const lh = Math.max(0.001, cell.level / S4.CAP * (H - 0.04));
          liquid.scale.y = lh; liquid.position.set(TX, Y0 + 0.02 + lh / 2, TZ); liquid.visible = cell.level > 1;
          liqMat.color.copy(blue).lerp(hot, Math.max(0, Math.min(1, (cell.temp - 20) / 45)));
          agit.rotation.y = cell.agitAngle;
          coilMat.emissiveIntensity = cell.out[3] ? 1.2 : 0; coil2.material = coilMat;
          fInd.rotation.y = cell.out[0] ? Math.PI / 2 : 0; fInd.material.color.setHex(cell.out[0] ? 0x30c060 : 0xd42020);
          dInd.rotation.y = cell.out[1] ? Math.PI / 2 : 0; dInd.material.color.setHex(cell.out[1] ? 0x30c060 : 0xd42020);
          const inp = cell.inputs();
          lLow.material.color.setHex(inp[2] ? 0xffd000 : 0x221a00); lHigh.material.color.setHex(inp[3] ? 0xffd000 : 0x221a00); lOver.material.color.setHex(inp[4] ? 0x30c060 : 0xff2a2a);
          lo.update();
          const txt = cell.flt.tempDead ? '' : cell.analog()[0].toFixed(1) + ' °C'; // a dead transmitter's display is blank
          if (txt !== lastTxt) { lastTxt = txt; tg.fillStyle = '#0d1a10'; tg.fillRect(0, 0, 256, 128); tg.fillStyle = '#7dffa8'; tg.font = 'bold 64px monospace'; tg.textAlign = 'center'; tg.fillText(txt, 128, 86); ttex.needsUpdate = true; }
          stack.update(cell.lights);
          btn.start.position.z = 1.45 + (cell.startHeld ? 0.075 : 0.1);
          btn.stop.position.z = 1.45 + (cell.stopHeld ? 0.075 : 0.1);
          this.panelLeds(cab, plc, t, cell.out[2]);
        }
      };
    }


    // ---------- Cell 5: labeler with a VFD ----------
    buildLabeler(m) {
      const g = new THREE.Group(); at(g, m.origin[0], 0, m.origin[1]); this.scene.add(g);
      const S5 = root.PLCF.LABELER, cell = m.sim, plc = m.plc;
      const steel = mat(0x7f8f9d, { metalness: 0.5, roughness: 0.45 }), dark = mat(0x30353a, { metalness: 0.3 });
      this.zone(g, -2.2, 6.0, -2.4, 1.9);
      const fr = this.frame(g, 0, 5.1, [0.3, 2.5, 4.8]);
      const fan = this.motor(g, 0.1, -0.98);
      this.label(g, 'M1 conveyor motor', 'fed by VFD1, 0.75 kW', 0.1, 1.55, -1.0);
      const pe = this.photoEye(g, S5.PE_X, 1.04, 'I:0/2', 'PE_BOX photo-eye');
      // Label applicator: frame on the +z side, roll on top, tamp pad that comes down onto the box
      const ax = S5.APP_X;
      [ax - 0.3, ax + 0.3].forEach(x => g.add(at(box(0.06, 1.0, 0.06, steel), x, 1.35, 0.55)));
      g.add(at(box(0.72, 0.06, 0.06, steel), ax, 1.85, 0.55));
      g.add(at(box(0.08, 0.06, 0.55, steel), ax, 1.85, 0.3));
      const body = cyl(0.045, 0.045, 0.32, mat(0xb8c2ca, { metalness: 0.7, roughness: 0.3 })); g.add(at(body, ax, 1.66, 0.05));
      const rod = cyl(0.015, 0.015, 1, mat(0xe6e9ec, { metalness: 0.9, roughness: 0.15 })); g.add(rod);
      const pad = box(0.24, 0.03, 0.2, mat(0x2a2f35)); g.add(pad);
      const rollMat = mat(0xf4f1e6, { roughness: 0.8 });
      const roll = cyl(1, 1, 0.12, rollMat, 24); roll.rotation.x = Math.PI / 2; g.add(at(roll, ax + 0.15, 2.05, 0.55));
      g.add(at(cyl(0.04, 0.04, 0.14, dark), ax + 0.15, 2.05, 0.55).rotateX(Math.PI / 2));
      const lowLed = at(led(0.014, 0x221a00), ax - 0.25, 1.95, 0.6); g.add(lowLed);
      g.add(at(box(0.12, 0.08, 0.16, mat(0x2a6edb)), ax + 0.38, 1.6, 0.6));
      const solLed = at(led(0.012, 0x331a00), ax + 0.38, 1.66, 0.69); g.add(solLed);
      this.label(g, 'Label applicator', 'tamp O:0/2, roll low I:0/6', ax, 2.45, 0.55);
      this.hit(g, m.id, 'roll', 0.35, ax + 0.15, 2.05, 0.55, 'Load a new label roll');
      this.hit(g, m.id, 'inspect:app', 0.35, ax, 1.55, 0.1, 'Inspect the label applicator');
      this.hit(g, m.id, 'inspect:belt', 0.5, 1.4, 1.0, 0.1, 'Inspect the labeler belt');
      // VFD1 on its own backplate next to the cabinet, with a live keypad display
      const vx = -0.15, vz = -1.9;
      g.add(at(box(0.5, 0.8, 0.06, mat(0xc9cdd1)), vx, 1.3, vz));
      g.add(at(box(0.3, 0.46, 0.18, mat(0x2a2f35)), vx, 1.32, vz + 0.1));
      const vc = document.createElement('canvas'); vc.width = 256; vc.height = 128; const vg = vc.getContext('2d');
      const vtex = new THREE.CanvasTexture(vc);
      const vd = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.11), new THREE.MeshBasicMaterial({ map: vtex })); g.add(at(vd, vx, 1.44, vz + 0.195));
      this.label(g, 'VFD1 drive', 'keypad: Hz, amps, fault codes', vx, 1.95, vz + 0.1);
      this.hit(g, m.id, 'cabinet', 0.55, vx, 1.3, vz + 0.2, 'Open the panel and drive keypad');
      this.block(g, vx - 0.3, vx + 0.3, vz - 0.1, vz + 0.25);
      let lastV = '';
      // Bins and fixtures
      g.add(at(box(0.7, 0.04, 0.9, mat(0x3a7d44)), 5.55, 0.02, 0));
      this.label(g, 'To shipping', '', 5.6, 0.9, 0.3);
      const stack = this.stackLight(g, 5.3, -1.0, [0x22dd55, 0xffaa00, 0xff2a2a], 'O:0/4 to O:0/6');
      const btn = this.pushbuttons(g, m, 1.0, 1.35, 'START, STOP, RESET I:0/7', true);
      const lo = this.lotoGear(g, m, 1.85, 1.4, true);
      const cab = this.cabinet(g, m, -1.4, -1.4, 0.7, false);
      this.pc(g, m, -0.7, 1.5, 'Cell 5 PLC  online');
      this.titleLabel(g, 'CELL 5', 'Labeler with VFD', 2.5, 2.9, -1.2);
      this.block(g, -0.05, 5.15, -0.62, 0.62); this.block(g, -0.2, 0.4, -1.45, -0.5); this.block(g, ax - 0.35, ax + 0.45, 0.45, 0.7);
      const bmats = [0, 1, 2].map(i => new THREE.MeshStandardMaterial({ map: boxTexture(false), color: new THREE.Color().setHSL(0.09, 0.35, 0.62 + i * 0.06), roughness: 0.85 }));
      const bgeo = new THREE.BoxGeometry(S5.BOX - 0.01, 0.32, 0.4);
      const lblMat = mat(0xffffff, { roughness: 0.6 }), lblGeo = new THREE.PlaneGeometry(0.14, 0.1);
      const meshes = new Map();
      return {
        m, g,
        update: (dt, t) => {
          fr.tex.offset.x = -cell.beltPos / (fr.len / Math.round(5.1 * 2));
          fr.rollers.forEach(r => r.rotation.y = -cell.beltPos / 0.07);
          fan.rotation.z = -cell.beltPos * 40;
          this.boxes(g, cell.boxes, meshes, b => bmats[b.id % 3], () => bgeo, b => 0.915 + 0.16 + b.y);
          for (const b of cell.boxes) {
            const mesh = meshes.get(b.id); if (!mesh) continue;
            if (b.label !== null && !mesh.userData.lbl) { const l = new THREE.Mesh(lblGeo, lblMat); l.position.set(-b.label, 0.02, 0.201); l.rotation.z = b.label * 3; mesh.add(l); mesh.userData.lbl = l; }
          }
          const inBeam = cell.boxes.find(b => b.state === 'belt' && Math.abs(b.x - S5.PE_X) < S5.BOX / 2);
          pe.update(inBeam ? 0.2 : null);
          const py = 1.5 - cell.tamp * 0.24;
          pad.position.set(ax, py, 0.05); rod.scale.y = Math.max(0.01, 1.5 - py + 0.01); rod.position.set(ax, (1.5 + py) / 2 + 0.01, 0.05);
          const r = 0.05 + 0.1 * Math.sqrt(Math.max(0, cell.roll) / S5.ROLL); roll.scale.set(r, 1, r);
          lowLed.material.color.setHex(cell.roll < S5.LOW ? 0xffd000 : 0x221a00);
          solLed.material.color.setHex(cell.out[2] ? 0xffb000 : 0x331a00);
          const d = cell.vfd, txt = d.fault ? cell.faultText() : d.hz.toFixed(1) + ' Hz ' + d.amps.toFixed(1) + ' A';
          if (txt !== lastV) { lastV = txt; vg.fillStyle = '#0b1a24'; vg.fillRect(0, 0, 256, 128); vg.fillStyle = d.fault ? '#ff6b5a' : '#7dd3ff'; vg.font = 'bold 34px monospace'; vg.textAlign = 'center'; vg.fillText(d.fault ? txt.split(' ')[0] : d.hz.toFixed(1) + ' Hz', 128, 54); vg.font = '24px monospace'; vg.fillText(d.fault ? txt.split(' ').slice(1).join(' ') : d.amps.toFixed(1) + ' A', 128, 96); vtex.needsUpdate = true; }
          lo.update();
          stack.update(cell.lights);
          btn.start.position.z = 1.35 + (cell.startHeld ? 0.075 : 0.1);
          btn.stop.position.z = 1.35 + (cell.stopHeld ? 0.075 : 0.1);
          btn.reset.position.z = 1.35 + (cell.resetHeld ? 0.075 : 0.1);
          this.panelLeds(cab, plc, t, d.run && !d.fault);
        }
      };
    }


    // ---------- Cell 6: shrink-wrapper ----------
    buildWrapper(m) {
      const g = new THREE.Group(); at(g, m.origin[0], 0, m.origin[1]); this.scene.add(g);
      const S6 = root.PLCF.WRAPPER, cell = m.sim, plc = m.plc;
      const steel = mat(0x7f8f9d, { metalness: 0.5, roughness: 0.45 }), dark = mat(0x30353a, { metalness: 0.3 });
      this.zone(g, -2.2, 6.8, -2.4, 1.9);
      const fr = this.frame(g, 0, S6.SPLIT, [0.3, 2.4]);
      const fr2 = this.frame(g, S6.SPLIT, 6.0, [2.9, 5.7]);
      const fan = this.motor(g, 0.1, -0.98);
      this.label(g, 'M1 infeed motor', 'K1, O:0/0', 0.1, 1.55, -1.0);
      const pe = this.photoEye(g, S6.PE_X, 1.04, 'I:0/2', 'PE_SEAL');
      // Seal bar station
      const bx = S6.BAR_X;
      [-0.5, 0.5].forEach(z => g.add(at(box(0.08, 1.2, 0.08, steel), bx, 1.45, z)));
      g.add(at(box(0.12, 0.1, 1.1, steel), bx, 2.0, 0));
      g.add(at(cyl(0.05, 0.05, 0.35, mat(0xb8c2ca, { metalness: 0.7 })), bx, 1.8, 0));
      const barMat = new THREE.MeshStandardMaterial({ color: 0x5a3a2a, emissive: 0xff4400, emissiveIntensity: 0.5, metalness: 0.6 });
      const bar = box(0.08, 0.06, 0.9, barMat); g.add(bar);
      const barRod = cyl(0.018, 0.018, 1, mat(0xe6e9ec, { metalness: 0.9 })); g.add(barRod);
      const film = cyl(0.07, 0.07, 0.95, mat(0xdfe9f0, { transparent: true, opacity: 0.7 })); film.rotation.x = Math.PI / 2; g.add(at(film, bx - 0.45, 1.75, 0));
      this.label(g, 'Seal bar', 'hot bar O:0/1, BAR_UP I:0/3', bx, 2.4, 0);
      // Guard door (polycarbonate) on the front of the seal station, hinged at its left edge
      const door = new THREE.Group(); at(door, bx - 0.45, 0, 0.62); g.add(door);
      const pane = box(0.9, 0.9, 0.02, new THREE.MeshStandardMaterial({ color: 0xbfe0ff, transparent: true, opacity: 0.28, roughness: 0.1, depthWrite: false }));
      pane.geometry.translate(0.45, 0, 0); door.add(at(pane, 0, 1.4, 0));
      const frameMat = mat(0xf2c200);
      [1.85, 0.95].forEach(y => { const fb = box(0.9, 0.04, 0.03, frameMat); fb.geometry.translate(0.45, 0, 0); door.add(at(fb, 0, y, 0)); });
      g.add(at(box(0.08, 0.1, 0.06, mat(0xd42020)), bx + 0.5, 1.4, 0.66));
      const swLed = at(led(0.012, 0x22ff55), bx + 0.5, 1.47, 0.7); g.add(swLed);
      this.label(g, 'Guard door', 'safety switch, GUARD_OK I:0/4', bx, 2.1, 0.8);
      this.hit(g, m.id, 'guard', 0.5, bx, 1.4, 0.66, 'Open / close the guard door');
      this.hit(g, m.id, 'inspect:guardsw', 0.2, bx + 0.5, 1.4, 0.7, 'Inspect the guard safety switch');
      this.hit(g, m.id, 'inspect:guard', 0.2, bx + 0.32, 1.25, 0.7, 'Inspect the guard door actuator (GS1 to SR1)');
      // Heat tunnel
      const tx0 = S6.T0, tx1 = S6.T1, tw = tx1 - tx0, tcx = (tx0 + tx1) / 2;
      const shellM = mat(0xb9bec4, { metalness: 0.5, roughness: 0.4 });
      g.add(at(box(tw, 0.06, 0.95, shellM), tcx, 1.75, 0));
      [-0.47, 0.47].forEach(z => g.add(at(box(tw, 0.8, 0.04, shellM), tcx, 1.35, z)));
      const glowMat = new THREE.MeshBasicMaterial({ color: 0xff6a1a, transparent: true, opacity: 0.0 });
      g.add(at(box(tw - 0.1, 0.02, 0.85, glowMat), tcx, 1.71, 0));
      const win = box(0.6, 0.3, 0.01, new THREE.MeshStandardMaterial({ color: 0x331a0a, emissive: 0xff5a00, emissiveIntensity: 0, transparent: true, opacity: 0.85 }));
      g.add(at(win, tcx, 1.4, 0.495));
      const glow = new THREE.PointLight(0xff7a2a, 0, 2.5); at(glow, tcx, 1.3, 0); g.add(glow);
      const tc = document.createElement('canvas'); tc.width = 256; tc.height = 128; const tg = tc.getContext('2d'); const ttex = new THREE.CanvasTexture(tc);
      g.add(at(box(0.26, 0.18, 0.06, mat(0x2a6edb)), tx1 - 0.3, 1.9, 0.5));
      g.add(at(new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.11), new THREE.MeshBasicMaterial({ map: ttex })), tx1 - 0.3, 1.9, 0.535));
      let lastT = '';
      this.label(g, 'Heat tunnel', 'heater O:0/3, TUNNEL_TEMP I:1.0', tcx, 2.35, 0.3);
      this.hit(g, m.id, 'inspect:heater', 0.6, tcx, 1.4, 0.5, 'Inspect the tunnel heaters');
      this.hit(g, m.id, 'inspect:temp', 0.22, tx1 - 0.3, 1.9, 0.54, 'Inspect the tunnel temperature transmitter');
      const fan2 = this.motor(g, 5.5, -0.98);
      this.label(g, 'M2 tunnel conveyor', 'K2, O:0/2', 5.5, 1.55, -1.0);
      g.add(at(box(0.7, 0.04, 0.9, mat(0x3a7d44)), 6.4, 0.02, 0));
      this.label(g, 'To shipping', '', 6.4, 0.9, 0.3);
      const stack = this.stackLight(g, 6.3, -1.1, [0x22dd55, 0xff2a2a], 'O:0/4 green, O:0/5 red');
      const btn = this.pushbuttons(g, m, 0.9, 1.35, 'START, STOP, RESET I:0/5', true);
      const lo = this.lotoGear(g, m, 1.65, 1.4, true);
      const cab = this.cabinet(g, m, -1.3, -1.4, 0.7, false);
      this.pc(g, m, -0.6, 1.5, 'Cell 6 PLC  online');
      this.titleLabel(g, 'CELL 6', 'Shrink-wrapper', 3.0, 2.9, -1.2);
      this.block(g, -0.05, 6.05, -0.62, 0.62); this.block(g, -0.2, 0.4, -1.45, -0.5); this.block(g, 5.3, 5.7, -1.45, -0.5); this.block(g, bx - 0.5, bx + 0.6, 0.55, 0.75);
      const bmats = [0, 1, 2].map(i => new THREE.MeshStandardMaterial({ map: boxTexture(false), color: new THREE.Color().setHSL(0.09, 0.35, 0.62 + i * 0.06), roughness: 0.85 }));
      const bgeo = new THREE.BoxGeometry(S6.BOX - 0.01, 0.32, 0.4);
      const filmLoose = new THREE.MeshStandardMaterial({ color: 0xe8f2ff, transparent: true, opacity: 0.35, roughness: 0.2 });
      const fgeo = new THREE.BoxGeometry(S6.BOX + 0.06, 0.38, 0.47), tgeo = new THREE.BoxGeometry(S6.BOX + 0.01, 0.33, 0.415);
      const meshes = new Map();
      return {
        m, g,
        update: (dt, t) => {
          fr.tex.offset.x = -cell.inPos / (fr.len / Math.round(S6.SPLIT * 2)); fr.rollers.forEach(r => r.rotation.y = -cell.inPos / 0.07);
          fr2.tex.offset.x = -cell.tunPos / (fr2.len / Math.round((6.0 - S6.SPLIT) * 2)); fr2.rollers.forEach(r => r.rotation.y = -cell.tunPos / 0.07);
          fan.rotation.z = -cell.inPos * 40; fan2.rotation.z = -cell.tunPos * 40;
          this.boxes(g, cell.boxes, meshes, b => bmats[b.id % 3], () => bgeo, b => 0.915 + 0.16 + b.y);
          for (const b of cell.boxes) {
            const mesh = meshes.get(b.id); if (!mesh) continue;
            let f = mesh.userData.film; if (!f) { f = new THREE.Mesh(fgeo, filmLoose.clone()); mesh.add(f); mesh.userData.film = f; }
            const shrunk = b.hot > 1.5 && b.seal !== null; f.geometry = shrunk ? tgeo : fgeo; f.material.opacity = shrunk ? 0.5 : 0.3;
            if (b.wrap && b.wrap !== 'good') f.material.color.setHex(b.wrap === 'burnt' ? 0x8a6a40 : 0xffd0d0);
          }
          const inBeam = cell.boxes.find(b => b.state === 'belt' && Math.abs(b.x - S6.PE_X) < S6.BOX / 2); pe.update(inBeam ? 0.2 : null);
          const by = 1.75 - cell.bar * 0.47; bar.position.set(bx, by, 0); barRod.scale.y = Math.max(0.01, 1.8 - by); barRod.position.set(bx, (1.8 + by) / 2, 0);
          door.rotation.y = cell.guardOpen ? -1.4 : 0;
          swLed.material.color.setHex(cell.guardOK() ? 0x22ff55 : 0xff2a20);
          const heat = Math.max(0, Math.min(1, (cell.temp - 40) / 140)), on = cell.out[3] && !cell.flt.heaterBurnt;
          glowMat.opacity = heat * 0.7; win.material.emissiveIntensity = heat * (cell.flt.heaterBurnt ? 0.5 : 1.2); glow.intensity = heat * (on ? 1.4 : 0.8);
          const txt = cell.temp.toFixed(0) + ' °C';
          if (txt !== lastT) { lastT = txt; tg.fillStyle = '#0d1a10'; tg.fillRect(0, 0, 256, 128); tg.fillStyle = '#ffb27d'; tg.font = 'bold 64px monospace'; tg.textAlign = 'center'; tg.fillText(txt, 128, 86); ttex.needsUpdate = true; }
          lo.update(); stack.update(cell.lights);
          btn.start.position.z = 1.35 + (cell.startHeld ? 0.075 : 0.1); btn.stop.position.z = 1.35 + (cell.stopHeld ? 0.075 : 0.1); btn.reset.position.z = 1.35 + (cell.resetHeld ? 0.075 : 0.1);
          this.panelLeds(cab, plc, t, cell.out[0]);
        }
      };
    }

    // ---------- Camera modes ----------
    fitRadius() { return 10 * Math.min(1.8, Math.max(1, 1.5 / (this.camera.aspect || 1))); }
    // ---------- Steel brackets (Level 5) ----------
    partMesh() {
      const S = this._part || (this._part = { flat: new THREE.BoxGeometry(0.36, 0.02, 0.26), flange: new THREE.BoxGeometry(0.02, 0.12, 0.26), nut: new THREE.CylinderGeometry(0.025, 0.025, 0.03, 6), weldM: mat(0x3d2b1f), nutM: mat(0xb0b7bf, { metalness: 0.8 }) });
      const o = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color: 0xa9b4be, metalness: 0.7, roughness: 0.4 });
      const base = new THREE.Mesh(S.flat, m); base.position.y = 0.012; base.castShadow = true; o.add(base);
      const fl = [-1, 1].map(sx => { const f = new THREE.Mesh(S.flange, m); f.position.set(sx * 0.17, 0.07, 0); o.add(f); return f; });
      const nuts = [-0.06, 0.06].map(dz => { const n = new THREE.Mesh(S.nut, S.nutM); n.position.set(0, 0.035, dz); o.add(n); return n; });
      o.userData = { m, fl, nuts };
      return o;
    }
    partUpdate(o, b) {
      const u = o.userData; u.fl.forEach(f => f.visible = !!b.pressed); u.nuts.forEach(n => n.visible = !!b.welded); if (b.badWeld) u.nuts.forEach(n => n.material = this._part.weldM);
      const p = Math.min(1, b.paint || 0); u.m.color.setRGB(0.66 - 0.55 * p, 0.71 - 0.55 * p, 0.75 - 0.4 * p); u.m.metalness = 0.7 - 0.5 * p;
      if (b.split && !u.split) { u.split = true; o.children[0].rotation.z = 0.15; }
    }
    // ---------- Loaves (Level 3) ----------
    loafMesh() {
      const S = this._loaf || (this._loaf = { geo: new THREE.BoxGeometry(0.32, 0.14, 0.17), cut: new THREE.BoxGeometry(0.005, 0.145, 0.175), bag: new THREE.BoxGeometry(0.36, 0.2, 0.21),
        bagM: new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.3, depthWrite: false }), cutM: new THREE.MeshBasicMaterial({ color: 0xf6e7c8 }), clip: mat(0x2a9d8f) });
      const o = new THREE.Group(), body = new THREE.Mesh(S.geo, new THREE.MeshStandardMaterial({ color: 0xf1e3c6, roughness: 0.9 })); body.castShadow = true; o.add(body); o.userData.body = body;
      const cuts = new THREE.Group(); for (let k = -3; k <= 3; k++) cuts.add(at(new THREE.Mesh(S.cut, S.cutM), k * 0.04, 0, 0)); cuts.visible = false; o.add(cuts); o.userData.cuts = cuts;
      const bag = new THREE.Group(); bag.add(new THREE.Mesh(S.bag, S.bagM)); bag.add(at(box(0.03, 0.05, 0.05, S.clip), -0.19, 0, 0)); bag.visible = false; o.add(bag); o.userData.bag = bag;
      return o;
    }
    loafUpdate(o, b) {
      const body = o.userData.body, rise = 0.6 + 0.4 * Math.min(1, b.proof) - (b.over ? 0.25 : 0), bk = Math.min(1, b.bake);
      body.scale.y = rise; body.position.y = 0.07 * rise;
      const col = b.burnt ? [0.23, 0.16, 0.12] : [0.95 - 0.33 * bk, 0.89 - 0.51 * bk, 0.78 - 0.61 * bk];
      if (b.squashed) body.scale.y = rise * 0.5;
      body.material.color.setRGB(col[0], col[1], col[2]);
      o.userData.cuts.visible = !!b.sliced; o.userData.cuts.position.y = 0.07 * rise; o.userData.cuts.scale.y = rise;
      o.userData.bag.visible = !!b.bagged; o.userData.bag.position.y = 0.08;
    }
    // ---------- Bottles (Level 2) ----------
    bottleMesh(b) {
      const S = this._bot || (this._bot = {
        body: new THREE.CylinderGeometry(0.038, 0.038, 0.2, 12), neck: new THREE.CylinderGeometry(0.016, 0.034, 0.06, 10), liq: new THREE.CylinderGeometry(0.034, 0.034, 1, 10),
        cap: new THREE.CylinderGeometry(0.018, 0.018, 0.022, 10), lbl: new THREE.CylinderGeometry(0.04, 0.04, 0.07, 12, 1, true),
        glass: new THREE.MeshStandardMaterial({ color: 0xd6f0ff, transparent: true, opacity: 0.32, roughness: 0.08, depthWrite: false }),
        drink: new THREE.MeshStandardMaterial({ color: 0xf4a259, roughness: 0.3 }), capM: mat(0xd62828), lblM: new THREE.MeshStandardMaterial({ color: 0x2a9d8f, roughness: 0.7 }), badM: new THREE.MeshStandardMaterial({ color: 0x8d99ae, roughness: 0.7 })
      });
      const o = new THREE.Group();
      const liq = new THREE.Mesh(S.liq, S.drink); o.add(liq); o.userData.liq = liq;
      o.add(at(new THREE.Mesh(S.body, S.glass), 0, 0.1, 0)); o.add(at(new THREE.Mesh(S.neck, S.glass), 0, 0.23, 0));
      const cap = new THREE.Mesh(S.cap, S.capM); at(cap, 0, 0.27, 0); o.add(cap); o.userData.cap = cap;
      const lbl = new THREE.Mesh(S.lbl, S.lblM); at(lbl, 0, 0.1, 0); o.add(lbl); o.userData.lbl = lbl;
      if (b.size === 500) o.scale.set(0.82, 0.8, 0.82);
      return o;
    }
    bottleUpdate(o, b) {
      const k = Math.min(1.15, (b.fill || 0) / (b.size || 1000)), liq = o.userData.liq;
      liq.visible = k > 0.01; liq.scale.y = 0.19 * k; liq.position.y = 0.095 * k + 0.002;
      o.userData.cap.visible = !!(b.capped || b.capOn); o.userData.cap.position.y = b.capped && !b.capTight ? 0.282 : 0.27;
      const L = o.userData.lbl; L.visible = !!b.label && b.label !== 'none';
      if (b.label === 'bad' && !L.userData.bad) { L.userData.bad = 1; L.material = this._bot.badM; L.rotation.z = 0.35; L.position.y = 0.12; }
    }
    // ---------- Level 1 packaging plant: one machine on the linked line ----------
    // ---------- Level 4 water treatment: process units joined by pipes ----------
    buildUnit(m) {
      const g = new THREE.Group(); at(g, m.origin[0], 0, m.origin[1]); g.rotation.y = m.rot || 0; this.scene.add(g); g.updateMatrixWorld(true);
      const cell = m.sim, T = m.st, plc = m.plc, v = {};
      const steel = mat(0x7f8f9d, { metalness: 0.5, roughness: 0.45 }), conc = mat(0xb8b5ad, { roughness: 0.95 }), pipeM = mat(0x2f6fb0, { metalness: 0.4, roughness: 0.4 });
      const waterM = () => new THREE.MeshStandardMaterial({ color: 0x3a7ca5, transparent: true, opacity: 0.75, roughness: 0.15 });
      this.titleLabel(g, m.name, 'Level 4 water treatment', 2.5, 3.1, -1.2);
      const stack = this.stackLight(g, 4.8, 1.12, [0x22dd55, 0xffaa00, 0xff2a2a], 'O:0/5 to O:0/7', 1.9); // on top of the panel
      const btn = this.pushbuttons(g, m, 0.6, 1.3, 'START I:0/0, STOP I:0/1', false);
      const cab = this.cabinet(g, m, 4.6, 1.5, -Math.PI / 2, false, PLANT_CAB);
      this.laptop(g, m, 2.4, 2.35, m.short + ' PLC  online');
      const lo = this.lotoGear(g, m, 1.35, 1.3, !!m.air);
      this.zone(g, 0.05, 4.95, -2.4, 2.9);
      const pump = (x, z, hitName, text) => { const f = this.motor(g, x, z); if (hitName) this.hit(g, m.id, hitName, 0.45, x, 0.8, z, text); return f; };
      const pipe = (x1, z1, x2, z2, y, r) => { const L = Math.hypot(x2 - x1, z2 - z1), p = cyl(r || 0.1, r || 0.1, L, pipeM); p.rotation.z = Math.PI / 2; const h = new THREE.Group(); h.add(p); at(h, (x1 + x2) / 2, y, (z1 + z2) / 2); h.rotation.y = -Math.atan2(z2 - z1, x2 - x1); g.add(h); };
      const tankWater = (geo, x, y, z) => { const w = new THREE.Mesh(geo, waterM()); g.add(at(w, x, y, z)); return w; };
      // main process pipe along the unit, then on to the next unit (the link / turn path)
      pipe(-0.2, -0.2, 5.0, -0.2, 0.35, 0.12);
      if (m.link) pipe(5.0, -0.2, 5 + m.link, -0.2, 0.35, 0.12);
      if (m.turn) for (let k = 0; k < m.turn.length - 1; k++) {
        const [ax, az] = m.turn[k], [bx, bz] = m.turn[k + 1], L = Math.hypot(bx - ax, bz - az), sg = new THREE.Group(); at(sg, ax, 0, az); sg.rotation.y = Math.atan2(-(bz - az), bx - ax); this.scene.add(sg); this.fadeRoots.push(sg);
        const p = cyl(0.12, 0.12, L + 0.24, pipeM); p.rotation.z = Math.PI / 2; sg.add(at(p, L / 2, 0.35, 0.2));
        for (let x = 0.5; x < L; x += 2) sg.add(at(box(0.08, 0.3, 0.3, steel), x, 0.15, 0.2));
        if (k === 1) this.label(sg, 'Pipe', 'to the next unit', L / 2, 1.0, 0.2);
      }
      this.obstacles.push(...[]);
      if (T === 'intake') {
        g.add(at(box(2.4, 0.5, 2.0, conc), 1.6, 0.25, -1.2)); v.w = tankWater(new THREE.BoxGeometry(2.2, 1, 1.8), 1.6, 0, -1.2);
        g.add(at(box(0.05, 1.4, 0.05, steel), 2.75, 0.7, -0.25)); g.add(at(box(0.12, 0.14, 0.1, mat(0x2a6edb)), 2.75, 1.45, -0.25));
        this.hit(g, m.id, 'inspect:level', 0.3, 2.75, 1.45, -0.25, 'Inspect the wet well level transmitter');
        v.f1 = pump(3.3, -1.0, 'inspect:pump1', 'Inspect raw water pump 1'); v.f2 = pump(4.2, -1.0, null);
        this.label(g, 'Wet well', 'WELL I:1.0', 1.6, 1.3, -1.2); this.label(g, 'Pumps 1 and 2', 'P1 O:0/1, P2 O:0/2', 3.75, 1.6, -1.0);
      }
      if (T === 'coag') {
        g.add(at(cyl(0.6, 0.6, 1.6, mat(0xf1f3f5)), 1.3, 0.8, -1.2)); this.label(g, 'Coagulant tank', 'aluminium sulphate', 1.3, 2.0, -1.2);
        v.f1 = pump(2.7, -1.0, 'inspect:dosepump', 'Inspect the coagulant dosing pump'); pipe(2.7, -0.6, 2.7, -0.2, 0.5, 0.03);
        g.add(at(box(0.4, 0.5, 0.25, mat(0x2a6edb)), 3.8, 1.1, -0.8)); this.label(g, 'Dose analyser', 'DOSE I:1.0, DOSE_SPEED O:1.0', 3.8, 1.7, -0.8);
      }
      if (T === 'settle') {
        const t = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.6, 1.2, 28, 1, true), mat(0xb8b5ad, { side: THREE.DoubleSide, roughness: 0.95 })); g.add(at(t, 2.3, 0.6, -0.8));
        v.w = tankWater(new THREE.CylinderGeometry(1.55, 1.55, 0.02, 28), 2.3, 1.1, -0.8);
        v.sl = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 1.55, 1, 28), mat(0x6b4f2a)); g.add(v.sl);
        v.bridge = new THREE.Group(); at(v.bridge, 2.3, 1.25, -0.8); g.add(v.bridge); v.bridge.add(at(box(3.2, 0.08, 0.3, mat(0xe0a800)), 0, 0, 0));
        v.f1 = pump(4.4, -1.4, 'inspect:sludgepump', 'Inspect the sludge pump');
        g.add(at(box(0.12, 0.12, 0.12, mat(0x2a6edb)), 1.2, 1.35, -0.8)); this.hit(g, m.id, 'inspect:blanket', 0.3, 1.2, 1.35, -0.8, 'Inspect the sludge blanket detector');
        this.label(g, 'Settling tank', 'BLANKET I:1.0, LEVEL I:1.1', 2.3, 1.9, -0.8);
      }
      if (T === 'filter') {
        g.add(at(box(3.0, 1.3, 1.8, conc), 2.3, 0.65, -1.2)); g.add(at(box(2.8, 0.3, 1.6, mat(0xd9c58b)), 2.3, 0.85, -1.2));
        v.w = tankWater(new THREE.BoxGeometry(2.8, 0.02, 1.6), 2.3, 1.2, -1.2);
        v.bub = []; for (let k = 0; k < 14; k++) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 5), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7 })); g.add(b); v.bub.push(b); }
        v.f1 = pump(4.4, 0.3, null); v.f2 = pump(0.5, -0.6, null);
        v.valve = cyl(0.18, 0.18, 0.04, mat(0xe0a800)); v.valve.rotation.x = Math.PI / 2; g.add(at(v.valve, 1.2, 0.8, -0.2));
        this.hit(g, m.id, 'inspect:valve', 0.35, 1.2, 0.8, -0.2, 'Inspect the filter inlet valve');
        g.add(at(box(0.3, 0.35, 0.2, mat(0x2a6edb)), 3.6, 1.6, -0.2)); this.hit(g, m.id, 'inspect:turbmeter', 0.3, 3.6, 1.6, -0.2, 'Inspect the turbidimeter');
        this.label(g, 'Sand filter', 'HEADLOSS I:1.0, TURB I:1.1', 2.3, 2.0, -1.2); this.label(g, 'Backwash pump / air blower', 'BW_PUMP O:0/2, AIR O:0/3', 4.4, 1.5, 0.3);
      }
      if (T === 'clearwell') {
        g.add(at(box(3.0, 1.0, 2.0, conc), 2.0, 0.5, -1.2)); v.w = tankWater(new THREE.BoxGeometry(0.15, 1, 0.15), 3.6, 0, -0.15); g.add(at(box(0.2, 1.0, 0.2, new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.2 })), 3.6, 0.5, -0.15));
        g.add(at(cyl(0.35, 0.35, 1.2, mat(0x3d8b3d)), 0.6, 0.6, 0.3)); this.label(g, 'Chlorine', 'CL_SPEED O:1.0', 0.6, 1.5, 0.3);
        g.add(at(box(0.35, 0.45, 0.2, mat(0x2a6edb)), 2.0, 1.35, -0.15)); this.hit(g, m.id, 'inspect:analyser', 0.3, 2.0, 1.35, -0.15, 'Inspect the chlorine analyser');
        this.label(g, 'Clear well', 'LEVEL I:1.0, CL2 I:1.1', 2.0, 1.9, -1.2);
      }
      if (T === 'highlift') {
        v.f1 = pump(1.5, -1.0, null); v.f2 = pump(2.6, -1.0, null); pipe(1.0, -1.6, 3.8, -1.6, 0.9, 0.15);
        g.add(at(box(0.6, 1.4, 0.4, mat(0x4a4e69)), 3.9, 0.7, -0.6)); this.hit(g, m.id, 'inspect:vfd', 0.4, 3.9, 1.0, -0.4, 'Inspect the high-lift VFD'); this.label(g, 'VFD', 'PUMP_SPEED O:1.0', 3.9, 1.6, -0.6);
        g.add(at(cyl(0.12, 0.12, 0.05, mat(0xffffff)), 3.4, 1.2, -1.6)); this.hit(g, m.id, 'inspect:ps', 0.3, 3.4, 1.2, -1.6, 'Inspect the pressure transmitter');
        this.label(g, 'High-lift pumps', 'to the town', 2.0, 1.7, -1.0);
      }
      this.block(g, 0.2, 4.8, -2.3, 0.2);
      return {
        m, g,
        update: (dt, t) => {
          stack.update(cell.lights); lo.update(); this.panelLeds(cab, plc, t, cell.v > 0);
          btn.start.position.z = 1.3 + (cell.startHeld ? 0.075 : 0.1); btn.stop.position.z = 1.3 + (cell.stopHeld ? 0.075 : 0.1);
          const spin = (f, on, k) => { if (f && on) f.rotation.z -= dt * (k || 40); };
          if (T === 'intake') { const k = Math.max(0.02, cell.well / 100); v.w.scale.y = k * 0.48; v.w.position.y = 0.02 + k * 0.24; spin(v.f1, cell.out[1] && !cell.flt.p1trip); spin(v.f2, cell.out[2] && !cell.flt.p2trip); }
          if (T === 'coag') spin(v.f1, cell.out[1] && !cell.flt.airlock, (cell.ao[0] || 0) * 0.6);
          if (T === 'settle') { v.w.position.y = 0.1 + cell.level / 100 * 1.05; const h = cell.blanket / 3 * 1.0; v.sl.scale.y = h; v.sl.position.set(2.3, h / 2 + 0.02, -0.8); v.bridge.rotation.y += dt * 0.15; spin(v.f1, cell.out[1]); }
          if (T === 'filter') { v.w.position.y = cell.out[2] ? 1.25 : 1.0 + Math.max(0, 0.25 - cell.hl * 0.05); v.valve.rotation.y = cell.accepting ? 0 : Math.PI / 2; spin(v.f1, cell.out[2]); spin(v.f2, cell.out[3]);
            v.bub.forEach((b, i) => { b.visible = !!(cell.out[3] || cell.out[2]); b.position.set(1.0 + (i * 0.37) % 2.6, 1.0 + ((t * 0.8 + i * 0.13) % 0.3), -1.9 + (i * 0.53) % 1.4); }); }
          if (T === 'clearwell') { const k = Math.max(0.02, cell.level / 100); v.w.scale.y = k; v.w.position.y = k / 2; }
          if (T === 'highlift') { spin(v.f1, cell.speed > 1, cell.speed * 0.6); spin(v.f2, cell.speed > 60, cell.speed * 0.6); }
        }
      };
    }
    buildStation(m) {
      if (m.unit) return this.buildUnit(m);
      const g = new THREE.Group(); at(g, m.origin[0], 0, m.origin[1]); g.rotation.y = m.rot || 0; this.scene.add(g); g.updateMatrixWorld(true);
      const K = root.PLCF.PACK.K, cell = m.sim, T = m.st, plc = m.plc;
      const steel = mat(0x7f8f9d, { metalness: 0.5, roughness: 0.45 }), dark = mat(0x30353a, { metalness: 0.3 }), yel = mat(0xe0a800, { metalness: 0.3 });
      const fr = this.frame(g, 0, 5, [0.3, 2.5, 4.7]);
      const fan = this.motor(g, 0.5, -0.98);
      const sub0 = m.lineName || { bottling: 'Level 2 bottling line', bakery: 'Level 3 bread line', carparts: 'Level 5 bracket line' }[m.mod] || 'Level 1 packaging line';
      this.titleLabel(g, m.name, m.yours ? sub0 + ', built by you' : sub0, 2.5, 2.9, -1.2);
      const stack = this.stackLight(g, 4.4, -0.75, [0x22dd55, 0xffaa00, 0xff2a2a], 'O:0/5 to O:0/7');
      const btn = this.pushbuttons(g, m, 0.6, 1.3, T === 'oven' ? 'START I:0/0, STOP I:0/1 (RESET also resets FSG1)' : T === 'press' ? 'START I:0/0, STOP I:0/1, RESET I:0/5' : 'START I:0/0, STOP I:0/1', T === 'oven' || T === 'press');
      const cab = this.cabinet(g, m, 4.6, 1.5, -Math.PI / 2, false, PLANT_CAB);
      this.laptop(g, m, 2.4, 2.35, m.short + ' PLC  online');
      const lo = this.lotoGear(g, m, 1.35, 1.3, m.air !== undefined ? m.air : ['erector', 'loader', 'weigher', 'sealer', 'labeler', 'wrapper'].includes(T));
      this.zone(g, 0.05, 4.95, -2.4, 2.9);
      const pe = (x, addr, tag) => ({ x, v: this.photoEye(g, x, 1.04, addr, tag) });
      const eyes = [];
      const v = {};
      if (T === 'erector') {
        g.add(at(box(0.9, 0.9, 0.7, steel), 0.8, 1.35, -0.95)); v.stack = box(0.6, 0.5, 0.5, mat(0xc49a6c)); g.add(at(v.stack, 0.8, 1.15, -0.95));
        v.arm = box(0.5, 0.06, 0.5, yel); g.add(v.arm); this.label(g, 'Blank magazine', 'refill with E', 0.8, 2.1, -1.0);
        this.hit(g, m.id, 'refill', 0.6, 0.8, 1.55, -1.0, 'Refill the case blank magazine');
        this.hit(g, m.id, 'inspect:cups', 0.4, 0.8, 1.15, -0.35, 'Inspect the forming vacuum cups');
        eyes.push(pe(4.6, 'I:0/2', 'CASE_EXIT'));
      }
      if (T === 'loader') {
        g.add(at(box(0.06, 2.1, 0.06, steel), 2.5, 1.05, -0.62)); g.add(at(box(0.06, 0.06, 0.62, steel), 2.5, 2.05, -0.31));
        const hop = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.08, 0.5, 16, 1, true), mat(0x6c757d, { metalness: 0.4, side: THREE.DoubleSide })); g.add(at(hop, 2.5, 1.85, 0));
        this.label(g, 'Product loader', 'LOAD O:0/1', 2.5, 2.45, 0);
        this.hit(g, m.id, 'inspect:chute', 0.5, 2.5, 1.85, 0, 'Inspect the product chute');
        v.parts = []; eyes.push(pe(2.8, 'I:0/2', 'PE_LOAD'));
      }
      if (T === 'weigher') {
        g.add(at(box(0.62, 0.04, 0.82, mat(0x9aa4ad, { metalness: 0.7 })), 2.05, 0.925, 0));
        const disp = box(0.3, 0.2, 0.06, dark); g.add(at(disp, 2.05, 1.5, -0.6)); g.add(at(box(0.04, 0.6, 0.04, steel), 2.05, 1.15, -0.6));
        this.label(g, 'Scale', 'WEIGHT I:1.0', 2.05, 1.9, -0.6);
        this.hit(g, m.id, 'inspect:scale', 0.4, 2.05, 1.5, -0.6, 'Inspect the scale');
        const body = cyl(0.06, 0.06, 0.5, mat(0xb9c2c9, { metalness: 0.6 })); body.rotation.x = Math.PI / 2; g.add(at(body, 3.0, 1.02, 0.85));
        v.rod = new THREE.Group(); g.add(v.rod); v.rod.add(at(box(0.3, 0.22, 0.03, yel), 0, 0, 0));
        const bin = box(0.7, 0.4, 0.6, mat(0xc0392b)); g.add(at(bin, 3.0, 0.4, -1.2)); this.label(g, 'Reject bin', 'underweight cases', 3.0, 1.0, -1.3);
        eyes.push(pe(2.3, 'I:0/2', 'PE_SCALE'), pe(3.0, 'I:0/3', 'PE_REJ'));
      }
      if (T === 'sealer') {
        g.add(at(box(1.4, 1.1, 0.08, mat(0x2a6edb)), 2.6, 1.45, -0.45)); g.add(at(box(1.4, 0.5, 0.03, new THREE.MeshStandardMaterial({ color: 0xbfe0ff, transparent: true, opacity: 0.25, depthWrite: false })), 2.6, 1.6, 0.45)); g.add(at(box(1.4, 0.08, 0.08, mat(0x2a6edb)), 2.6, 1.3, 0.45));
        g.add(at(box(1.4, 0.08, 0.98, mat(0x2a6edb)), 2.6, 2.0, 0));
        const roll = cyl(0.16, 0.16, 0.08, mat(0xc8a165)); roll.rotation.z = Math.PI / 2; g.add(at(roll, 2.2, 2.15, 0)); v.roll = roll;
        v.flaps = [-0.25, 0.25].map(z => { const f = box(0.35, 0.03, 0.2, yel); g.add(at(f, 1.35, 1.3, z)); return f; });
        this.label(g, 'Case sealer', 'tape roll: refill with E', 2.6, 2.5, 0);
        this.hit(g, m.id, 'refill', 0.6, 2.2, 2.15, 0, 'Change the tape roll');
        eyes.push(pe(0.9, 'I:0/2', 'PE_IN'));
        this.hit(g, m.id, 'inspect:pein', 0.25, 0.9, 1.04, 0.5, 'Inspect the PE_IN photo-eye');
      }
      if (T === 'labeler') {
        g.add(at(box(0.5, 0.6, 0.3, mat(0xd9d9d9)), 2.6, 1.4, -0.75)); const roll = cyl(0.18, 0.18, 0.05, mat(0xffffff)); roll.rotation.x = Math.PI / 2; g.add(at(roll, 2.6, 1.85, -0.75));
        v.pad = box(0.2, 0.2, 0.05, mat(0xf2f2f2)); g.add(v.pad);
        this.label(g, 'Label applicator', 'APPLY O:0/1; labels: refill with E', 2.6, 2.3, -0.75);
        this.hit(g, m.id, 'refill', 0.35, 2.6, 1.85, -0.75, 'Load a new label roll');
        this.hit(g, m.id, 'inspect:pad', 0.3, 2.6, 1.2, -0.5, 'Inspect the label pad valve');
        eyes.push(pe(2.0, 'I:0/2', 'PE_LBL'));
      }
      if (T === 'wrapper') {
        [-0.55, 0.55].forEach(z => g.add(at(box(0.08, 1.3, 0.08, yel), 1.6, 1.5, z))); g.add(at(box(0.1, 0.1, 1.2, yel), 1.6, 2.15, 0));
        v.bar = box(0.12, 0.08, 0.9, mat(0xb03a2e)); g.add(v.bar);
        v.tun = mat(0x7a7f85, { emissive: 0x000000 }); g.add(at(box(1.8, 0.9, 1.0, v.tun), 3.5, 1.35, 0));
        this.label(g, 'Heat tunnel', 'HEATER O:0/2, TEMP I:1.0', 3.5, 2.2, 0);
        g.add(at(box(0.08, 0.06, 0.06, mat(0x222831)), 1.72, 1.95, 0.55)); this.hit(g, m.id, 'inspect:barsw', 0.25, 1.72, 1.95, 0.55, 'Inspect the BAR_UP prox switch');
        g.add(at(box(0.12, 0.2, 0.06, mat(0x2a6edb)), 4.1, 1.35, 0.52)); this.hit(g, m.id, 'inspect:temp', 0.4, 4.1, 1.35, 0.55, 'Inspect the tunnel temperature transmitter');
        eyes.push(pe(1.85, 'I:0/2', 'PE_SEAL'));
      }
      // ----- Level 2 bottling machines -----
      // A machine you built from parts (step 6 Part 2): the head's parts move with the head (hg is offset by how far you
      // moved it from the maker's spot), and your own devices replace the maker's eyes, gate, camera and pusher.
      const BLD = m.build && m.sim && m.sim.build && root.PLCF.MK && root.PLCF.MK.HEADS[T] ? m.build : null;
      const hg = BLD ? at(new THREE.Group(), BLD.head.x - root.PLCF.MK.HEADS[T].x, 0, 0) : g; if (BLD) g.add(hg);
      const glassM = new THREE.MeshStandardMaterial({ color: 0xcfe9f5, transparent: true, opacity: 0.35, roughness: 0.1, metalness: 0.1, depthWrite: false });
      if (T === 'unscrambler') {
        const hop = box(1.3, 0.9, 1.1, mat(0x2a6edb)); hg.add(at(hop, 1.0, 1.75, -1.05)); hg.add(at(box(1.3, 0.04, 1.1, steel), 1.0, 2.22, -1.05));
        v.fillLvl = box(1.2, 0.5, 1.0, glassM); hg.add(v.fillLvl);
        hg.add(at(cyl(0.45, 0.45, 0.12, steel), 0.6, 1.05, -0.55)); v.wheel = cyl(0.42, 0.42, 0.05, mat(0xe0a800)); hg.add(at(v.wheel, 0.6, 1.13, -0.55));
        this.label(hg, 'Bottle hopper', 'FEED O:0/1; refill with E', 1.0, 2.6, -1.05);
        this.hit(hg, m.id, 'refill', 0.6, 1.0, 1.8, -0.5, 'Refill the bottle hopper');
        hg.add(at(box(0.08, 0.1, 0.06, mat(0x222831)), 1.66, 1.9, -0.48)); this.hit(hg, m.id, 'inspect:hoppereye', 0.25, 1.66, 1.9, -0.48, 'Inspect the HOPPER_OK level sensor');
        if (!BLD) eyes.push(pe(4.5, 'I:0/2', 'PE_BACKUP'));
      }
      if (T === 'rinser') {
        [-0.5, 0.5].forEach(z => hg.add(at(box(0.08, 1.1, 0.08, steel), 2.5, 1.45, z))); hg.add(at(box(0.12, 0.12, 1.1, steel), 2.5, 2.0, 0));
        v.knife = box(0.08, 0.3, 0.12, mat(0x3a86ff)); hg.add(at(v.knife, 2.5, 1.2, -0.25));
        v.puff = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false })); hg.add(at(v.puff, 2.5, 1.1, -0.1));
        this.label(hg, 'Air knife', 'RINSE O:0/1', 2.5, 2.35, 0);
        this.hit(hg, m.id, 'inspect:nozzle', 0.35, 2.5, 1.2, -0.25, 'Inspect the air knife');
        if (!BLD) eyes.push(pe(2.5, 'I:0/2', 'PE_RINSE'));
      }
      // An inline head (Part 4b): valves (chucks) 21 cm apart back from valve 1 at 2.5, and the exit pin 5 cm past it
      const HB = BLD ? root.PLCF.MK.headOf(BLD) : null, NV = HB && HB.inline ? HB.n : 0, BTL = root.PLCF.BOTTLE;
      if (NV) {
        const xs = []; for (let k = 1; k <= NV; k++) xs.push(2.5 - (k - 1) * 0.21);
        const lo = xs[NV - 1] - 0.2, hi = 2.7, mid = (lo + hi) / 2, wd = hi - lo;
        [lo + 0.06, hi - 0.06].forEach(x => hg.add(at(box(0.1, 1.6, 0.1, steel), x, 1.7, -0.6)));
        hg.add(at(box(wd, 0.1, 0.62, steel), mid, 2.45, -0.3));
        v.heads = []; v.outs = xs.map((x, i) => (BTL ? BTL.headOut(i + 1) : 1));
        if (T === 'filler') {
          const man = cyl(0.12, 0.12, wd, mat(0xd8dee4, { metalness: 0.7, roughness: 0.25 })); man.rotation.z = Math.PI / 2; hg.add(at(man, mid, 2.2, -0.2));
          xs.forEach((x, i) => {
            hg.add(at(cyl(0.02, 0.02, 0.7, steel), x, 1.85, -0.1));
            hg.add(at(cyl(0.05, 0.03, 0.25, mat(0xb9c2c9, { metalness: 0.6 })), x, 1.38, 0));
            const st = cyl(0.012, 0.012, 0.18, new THREE.MeshBasicMaterial({ color: 0xf4a259, transparent: true, opacity: 0.8 })); hg.add(at(st, x, 1.2, 0)); v.heads.push(st);
            hg.add(at(box(0.18, 0.03, 0.18, mat(0x9aa4ad, { metalness: 0.7 })), x, 0.905, 0));
            this.label(hg, 'Valve ' + (i + 1), `FILL${i + 1} O:0/${v.outs[i]}, WEIGHT${i + 1} I:1.${i}`, x, 1.62 + (i % 2) * 0.16, 0.3);
          });
          const disp = box(0.3, 0.2, 0.06, dark); hg.add(at(disp, 2.5, 1.3, 0.65)); hg.add(at(box(0.04, 0.5, 0.04, steel), 2.5, 1.0, 0.65));
          this.label(hg, `Inline filler, ${NV} valves`, 'exit pin OUT_GATE O:0/3', mid, 3.0, -0.3);
          this.hit(hg, m.id, 'inspect:valve', 0.3, 2.5, 1.45, 0, 'Inspect fill valve 1');
          this.hit(hg, m.id, 'inspect:loadcell', 0.35, 2.5, 1.3, 0.65, 'Inspect the load cells and scale display');
        } else {
          const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.2, 0.35, 18, 1, true), mat(0x6c757d, { metalness: 0.4, side: THREE.DoubleSide })); hg.add(at(bowl, lo - 0.6, 2.1, -0.75));
          const chute = box(0.08, 0.06, 0.9, steel); chute.rotation.x = -0.5; hg.add(at(chute, lo - 0.2, 1.75, -0.4)); chute.rotation.y = 0.5;
          xs.forEach((x, i) => {
            hg.add(at(cyl(0.02, 0.02, 0.8, steel), x, 1.95, -0.1));
            const ch = new THREE.Group(); at(ch, x, 1.45, 0); hg.add(ch); ch.add(cyl(0.07, 0.06, 0.2, mat(0xe0a800, { metalness: 0.4 }))); ch.add(at(box(0.16, 0.03, 0.03, dark), 0, -0.05, 0)); v.heads.push(ch);
            this.label(hg, 'Chuck ' + (i + 1), `CHUCK${i + 1} O:0/${v.outs[i]}, TORQUE_OK${i + 1} I:0/${BTL ? BTL.torqueIn(i + 1) : 4}`, x, 1.7 + (i % 2) * 0.16, 0.3);
          });
          this.label(hg, 'Inline twin capper', 'exit pin OUT_GATE O:0/3; caps: refill with E', mid, 2.75, -0.3);
          this.hit(hg, m.id, 'refill', 0.45, lo - 0.6, 2.1, -0.75, 'Refill the cap hopper');
          this.hit(hg, m.id, 'inspect:capchute', 0.3, lo - 0.2, 1.75, -0.4, 'Inspect the cap chute');
          this.hit(hg, m.id, 'inspect:chuck', 0.3, 2.5, 1.5, 0, 'Inspect capping chuck 1');
        }
        hg.add(at(box(0.07, 0.1, 0.07, mat(0x55626d, { metalness: 0.4 })), 2.55, 0.825, 0));
        v.pin = cyl(0.012, 0.012, 0.14, mat(0xe74c3c)); hg.add(v.pin);
      }
      if (T === 'filler' && !NV) {
        hg.add(at(box(0.12, 1.6, 0.12, steel), 2.5, 1.7, -0.6)); hg.add(at(box(0.12, 0.1, 0.62, steel), 2.5, 2.45, -0.3));
        const tank = cyl(0.35, 0.35, 0.6, mat(0xd8dee4, { metalness: 0.7, roughness: 0.25 })); hg.add(at(tank, 2.5, 2.85, -0.3));
        v.valve = cyl(0.05, 0.03, 0.25, mat(0xb9c2c9, { metalness: 0.6 })); hg.add(at(v.valve, 2.5, 1.38, 0));
        v.stream = cyl(0.012, 0.012, 0.18, new THREE.MeshBasicMaterial({ color: 0xf4a259, transparent: true, opacity: 0.8 })); hg.add(at(v.stream, 2.5, 1.2, 0));
        hg.add(at(box(0.3, 0.03, 0.3, mat(0x9aa4ad, { metalness: 0.7 })), 2.5, 0.905, 0));
        const disp = box(0.3, 0.2, 0.06, dark); hg.add(at(disp, 2.5, 1.3, 0.65)); hg.add(at(box(0.04, 0.5, 0.04, steel), 2.5, 1.0, 0.65));
        this.label(hg, 'Filler', 'FILL O:0/1, WEIGHT I:1.0', 2.5, 3.35, -0.3);
        this.hit(hg, m.id, 'inspect:valve', 0.3, 2.5, 1.45, 0, 'Inspect the fill valve');
        this.hit(hg, m.id, 'inspect:loadcell', 0.35, 2.5, 1.3, 0.65, 'Inspect the load cell and scale display');
        if (!BLD) eyes.push(pe(2.545, 'I:0/2', 'PE_FILL'));
      }
      if (T === 'capper' && !NV) {
        hg.add(at(box(0.12, 1.5, 0.12, steel), 2.5, 1.65, -0.6)); hg.add(at(box(0.12, 0.1, 0.62, steel), 2.5, 2.35, -0.3));
        v.chuck = new THREE.Group(); at(v.chuck, 2.5, 1.45, 0); hg.add(v.chuck); v.chuck.add(cyl(0.07, 0.06, 0.2, mat(0xe0a800, { metalness: 0.4 }))); v.chuck.add(at(box(0.16, 0.03, 0.03, dark), 0, -0.05, 0));
        const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.2, 0.35, 18, 1, true), mat(0x6c757d, { metalness: 0.4, side: THREE.DoubleSide })); hg.add(at(bowl, 1.7, 2.1, -0.75));
        const chute = box(0.08, 0.06, 0.9, steel); chute.rotation.x = -0.5; hg.add(at(chute, 2.1, 1.75, -0.4)); chute.rotation.y = 0.5;
        this.label(hg, 'Capper', 'CHUCK O:0/1; caps: refill with E', 2.5, 2.75, -0.3);
        this.hit(hg, m.id, 'refill', 0.45, 1.7, 2.1, -0.75, 'Refill the cap hopper');
        this.hit(hg, m.id, 'inspect:capchute', 0.3, 2.1, 1.75, -0.4, 'Inspect the cap chute');
        this.hit(hg, m.id, 'inspect:chuck', 0.3, 2.5, 1.5, 0, 'Inspect the capping chuck');
        if (!BLD) eyes.push(pe(2.545, 'I:0/2', 'PE_CAP'));
      }
      if (T === 'fillcap') {
        // (Part 6d) the filler-capper monoblock: the filler's valve over its scale and the capper's chuck, cap bowl and chute
        // on one frame over one belt, run by one PLC. Each head is drawn in its own group moved to where it sits on the belt.
        const FC = BTL.FC, fx = BLD ? BLD.head.x : FC.F, cx = BLD ? BLD.head.x2 : FC.C;
        const hf = at(new THREE.Group(), fx - 2.5, 0, 0), hc = at(new THREE.Group(), cx - 2.5, 0, 0); g.add(hf); g.add(hc);
        hf.add(at(box(0.12, 1.6, 0.12, steel), 2.5, 1.7, -0.6)); hf.add(at(box(0.12, 0.1, 0.62, steel), 2.5, 2.45, -0.3));
        hf.add(at(cyl(0.35, 0.35, 0.6, mat(0xd8dee4, { metalness: 0.7, roughness: 0.25 })), 2.5, 2.85, -0.3));
        hf.add(at(cyl(0.05, 0.03, 0.25, mat(0xb9c2c9, { metalness: 0.6 })), 2.5, 1.38, 0));
        v.stream = cyl(0.012, 0.012, 0.18, new THREE.MeshBasicMaterial({ color: 0xf4a259, transparent: true, opacity: 0.8 })); hf.add(at(v.stream, 2.5, 1.2, 0));
        hf.add(at(box(0.3, 0.03, 0.3, mat(0x9aa4ad, { metalness: 0.7 })), 2.5, 0.905, 0));
        hf.add(at(box(0.3, 0.2, 0.06, dark), 2.5, 1.3, 0.65)); hf.add(at(box(0.04, 0.5, 0.04, steel), 2.5, 1.0, 0.65));
        this.label(hf, 'Fill valve', 'FILL O:0/1, WEIGHT I:1.0', 2.5, 3.35, -0.3);
        this.hit(hf, m.id, 'inspect:valve', 0.3, 2.5, 1.45, 0, 'Inspect the fill valve');
        this.hit(hf, m.id, 'inspect:loadcell', 0.35, 2.5, 1.3, 0.65, 'Inspect the load cell and scale display');
        hc.add(at(box(0.12, 1.6, 0.12, steel), 2.5, 1.7, -0.6)); hc.add(at(box(0.12, 0.1, 0.62, steel), 2.5, 2.35, -0.3));
        v.chuck = new THREE.Group(); at(v.chuck, 2.5, 1.45, 0); hc.add(v.chuck); v.chuck.add(cyl(0.07, 0.06, 0.2, mat(0xe0a800, { metalness: 0.4 }))); v.chuck.add(at(box(0.16, 0.03, 0.03, dark), 0, -0.05, 0));
        hc.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.2, 0.35, 18, 1, true), mat(0x6c757d, { metalness: 0.4, side: THREE.DoubleSide })), 1.7, 2.1, -0.75));
        const chute = box(0.08, 0.06, 0.9, steel); chute.rotation.x = -0.5; hc.add(at(chute, 2.1, 1.75, -0.4)); chute.rotation.y = 0.5;
        this.label(hc, 'Capping chuck', 'CHUCK O:0/2, TORQUE_OK I:0/6; caps: refill with E', 2.5, 2.75, -0.3);
        this.hit(hc, m.id, 'refill', 0.45, 1.7, 2.1, -0.75, 'Refill the cap hopper');
        this.hit(hc, m.id, 'inspect:capchute', 0.3, 2.1, 1.75, -0.4, 'Inspect the cap chute');
        this.hit(hc, m.id, 'inspect:chuck', 0.3, 2.5, 1.5, 0, 'Inspect the capping chuck');
        // the frame that carries both heads: one top beam joins their columns
        g.add(at(box(cx - fx + 0.12, 0.1, 0.12, steel), (fx + cx) / 2, 2.55, -0.6));
        g.add(at(box(cx - fx - 0.1, 0.06, 0.12, steel), (fx + cx) / 2, 2.5, -0.6));
        this.label(g, 'Filler-capper monoblock', 'one PLC, one belt, two heads', (fx + cx) / 2, 3.75, -0.6);
        if (!BLD) eyes.push(pe(FC.F + 0.045, 'I:0/2', 'PE_FILL'), pe(FC.C + 0.045, 'I:0/4', 'PE_CAP'));
        v.hc = hc; v.hf = hf;
      }
      if (T === 'accum') {
        // (Part 6e) the accumulation table: a slat deck from 1.20 m to 3.80 m, side guides that funnel the bottles back into
        // single file at the discharge, the table drive M2 under it. The bottles on it (cell.tq) are drawn as a crowd that
        // fills from the discharge back, as far as the eyes over the table see it.
        const TB = BTL.TBL, big = cell.build && cell.build.model === 'large', w = big ? 0.9 : 0.5, L0 = TB.OUT - TB.IN, xm = (TB.IN + TB.OUT) / 2;
        const slat = mat(0x8a96a0, { metalness: 0.55, roughness: 0.35 }), guide = mat(0xd8dee4, { metalness: 0.7, roughness: 0.25 });
        g.add(at(box(L0, 0.03, w, slat), xm, 0.9, 0));
        for (let x = TB.IN + 0.1; x < TB.OUT; x += 0.2) g.add(at(box(0.012, 0.005, w - 0.02, dark), x, 0.917, 0));
        const fx = TB.OUT - 0.5;
        for (const sd of [-1, 1]) {
          g.add(at(box(fx - TB.IN, 0.04, 0.02, guide), (TB.IN + fx) / 2, 1.0, sd * (w / 2 + 0.01)));
          const dz = w / 2 - 0.05, len = Math.hypot(0.5, dz), fn = box(len, 0.04, 0.02, guide); fn.rotation.y = sd * Math.atan2(dz, 0.5); g.add(at(fn, fx + 0.25, 1.0, sd * (0.05 + dz / 2 + 0.01)));
          for (const x of [TB.IN + 0.2, fx - 0.2]) g.add(at(box(0.03, 0.12, 0.03, steel), x, 0.95, sd * (w / 2 + 0.03)));
        }
        this.motor(g, 3.1, -0.98);
        this.label(g, 'M2 table drive', 'TABLE O:0/1', 3.1, 1.45, -1.0);
        this.label(g, big ? 'Accumulation table, large' : 'Accumulation table', 'PE_FULL I:0/2, PE_LOW I:0/3', xm, 1.85, 0);
        this.hit(g, m.id, 'inspect:fulleye', 0.35, 1.5, 1.05, 0, 'Inspect the table full eye');
        if (!BLD) eyes.push(pe(1.5, 'I:0/2', 'PE_FULL'), pe(3.6, 'I:0/3', 'PE_LOW'));
        v.tbl = { g: new THREE.Group(), list: [], w }; g.add(v.tbl.g);
      }
      if (T === 'checkw') {
        // (Part 6f) the checkweigher: a 30 cm weigh belt on its load cell, the encoder wheel riding the main belt, and for each
        // pusher a locked bin behind the belt with its confirmation eye, bin-full eye and door switch. A bar on the bin's
        // front shows how full it is; the green lamp on the door is BIN_LOCKED. Your own pushers come from kitDevices.
        const CW = BTL.CW, srt = BTL.DEFS.checkw.sorter(cell), wm = (CW.W0 + CW.W1) / 2, wl = CW.W1 - CW.W0;
        hg.add(at(box(wl - 0.02, 0.025, 0.36, mat(0x30363d, { roughness: 0.8 })), wm, 0.93, 0));
        for (const sx of [CW.W0, CW.W1]) { const rl = cyl(0.02, 0.02, 0.38, steel); rl.rotation.x = Math.PI / 2; hg.add(at(rl, sx, 0.92, 0)); }
        hg.add(at(box(0.18, 0.08, 0.18, mat(0x2a6edb, { metalness: 0.3 })), wm, 0.85, 0));
        hg.add(at(box(0.05, 0.12, 0.05, steel), wm, 0.76, 0));
        this.label(hg, 'Weigh belt on its load cell', 'WEIGHT I:1.0 (g), PE_WEIGH I:0/2, bottles spaced 30 cm', wm, 1.75, -0.35);
        this.hit(hg, m.id, 'inspect:loadcell', 0.3, wm, 0.86, 0.15, 'Inspect the load cell');
        const enc = new THREE.Group(); at(enc, 0.7, 0.98, 0.24); g.add(enc); const ew = cyl(0.05, 0.05, 0.03, mat(0x222831)); ew.rotation.x = Math.PI / 2; enc.add(ew);
        enc.add(at(box(0.012, 0.04, 0.034, mat(0xffffff)), 0, 0.025, 0)); g.add(at(box(0.05, 0.05, 0.08, mat(0xe0a800)), 0.7, 0.98, 0.3)); v.enc = enc;
        this.label(g, 'Encoder wheel', 'ENC_PULSE I:0/4, one pulse each 5 cm of belt', 0.7, 1.45, 0.4);
        const rt = BLD ? m.sim.build : null;
        const pus = rt ? rt.dev.filter(d => d.kind === 'pusher' && (d.job === 'REJECT' || d.job === 'REJECT2')).map(d => ({ x: d.x, k: d.job === 'REJECT2' ? 2 : 1 }))
          : [{ x: CW.PU, k: 1 }].concat(srt ? [{ x: CW.PU2, k: 2 }] : []);
        v.cw = { bins: [] };
        for (const p of pus) {
          if (!BLD) {
            const body = cyl(0.05, 0.05, 0.4, mat(0xb9c2c9, { metalness: 0.6 })); body.rotation.x = Math.PI / 2; g.add(at(body, p.x, 1.02, 0.75));
            const rod = new THREE.Group(); g.add(rod); rod.add(at(box(0.16, 0.16, 0.03, yel), 0, 0, 0));
            const sh = cyl(0.012, 0.012, 0.6, steel); sh.rotation.x = Math.PI / 2; rod.add(at(sh, 0, 0, 0.3));
            g.add(at(box(0.6, 0.4, 0.5, mat(0xc0392b)), p.x, 0.4, -1.15));
            this.label(g, p.k === 2 ? 'Rework pusher' : 'Reject pusher', p.k === 2 ? 'REJECT2 O:0/2' : 'REJECT O:0/1', p.x, 1.55, 0.75);
            p.rod = rod;
          }
          // the chute's confirmation eye, the bin-full eye on the rim, the door with its switch and lamp
          g.add(at(box(0.05, 0.05, 0.05, mat(0x2f7fd8)), p.x - 0.32, 0.72, -0.75));
          g.add(at(box(0.05, 0.05, 0.05, mat(0x2b2f36)), p.x + 0.32, 0.66, -1.15));
          g.add(at(box(0.5, 0.3, 0.015, mat(0x9b2c22)), p.x, 0.38, -0.895));
          const lamp = led(0.02, 0x22dd55); g.add(at(lamp, p.x + 0.2, 0.5, -0.88));
          const bar = box(0.04, 1, 0.01, mat(0xffffff)); g.add(bar);
          this.label(g, p.k === 2 ? 'Rework bin (locked)' : 'Reject bin (locked)', 'PE_CONFIRM I:0/5, BIN_FULL I:0/6, BIN_LOCKED I:0/8', p.x, 0.95, -1.35);
          this.hit(g, m.id, 'refill', 0.45, p.x, 0.55, -0.95, p.k === 2 ? 'Unlock and empty the bins' : 'Unlock and empty the reject bin');
          v.cw.bins.push(Object.assign(p, { lamp, bar }));
        }
        this.label(g, srt ? 'Checkweigher with a two-way sorter' : 'Checkweigher', srt ? 'underweight to the reject bin, overweight to rework' : 'weighs every bottle, rejects by encoder tracking', wm, 2.2, 0);
        if (!BLD) eyes.push(pe(CW.EYE, 'I:0/2', 'PE_WEIGH'));
      }
      if (T === 'blabeler') {
        v.screw = new THREE.Group(); at(v.screw, 0.2, 1.0, 0.11); g.add(v.screw);
        const sc = cyl(0.04, 0.04, 0.6, mat(0x2ecc71)); sc.rotation.z = Math.PI / 2; v.screw.add(at(sc, 0.3, 0, 0));
        for (let k = 0; k < 5; k++) { const fl = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.012, 6, 12), mat(0x27ae60)); fl.rotation.y = Math.PI / 2 + 0.3; v.screw.add(at(fl, 0.06 + k * 0.12, 0, 0)); }
        g.add(at(box(0.06, 0.08, 0.06, mat(0x222831)), 0.5, 1.0, 0.25)); this.hit(g, m.id, 'inspect:pulsesw', 0.25, 0.5, 1.0, 0.27, 'Inspect the SCREW_PULSE prox');
        hg.add(at(box(0.5, 0.6, 0.3, mat(0xd9d9d9)), 1.25, 1.4, -0.6)); const roll = cyl(0.18, 0.18, 0.05, mat(0xffffff)); roll.rotation.x = Math.PI / 2; hg.add(at(roll, 1.25, 1.85, -0.6)); v.roll = roll;
        this.label(hg, 'Label head', 'labels: refill with E', 1.25, 2.3, -0.6);
        this.hit(hg, m.id, 'refill', 0.35, 1.25, 1.85, -0.6, 'Load a new label roll');
        this.hit(hg, m.id, 'inspect:labelhead', 0.3, 1.25, 1.3, -0.45, 'Inspect the label web');
        if (!BLD) {
          g.add(at(box(0.04, 0.7, 0.04, steel), 2.0, 1.2, 0.55)); const cam = box(0.18, 0.12, 0.14, mat(0x1d3557)); g.add(at(cam, 2.0, 1.6, 0.55));
          v.camLed = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), new THREE.MeshBasicMaterial({ color: 0x333333 })); g.add(at(v.camLed, 2.0, 1.6, 0.47));
          this.label(g, 'Inspection camera', 'PE_CAM I:0/2, BAD I:0/3', 2.0, 2.0, 0.55);
          const body = cyl(0.05, 0.05, 0.4, mat(0xb9c2c9, { metalness: 0.6 })); body.rotation.x = Math.PI / 2; g.add(at(body, 3.0, 1.02, 0.75));
          v.rod = new THREE.Group(); g.add(v.rod); v.rod.add(at(box(0.16, 0.16, 0.03, yel), 0, 0, 0));
          g.add(at(box(0.6, 0.4, 0.5, mat(0xc0392b)), 3.0, 0.4, -1.15)); this.label(g, 'Reject bin', 'REJECT O:0/1', 3.0, 1.0, -1.3);
          eyes.push(pe(2.0, 'I:0/2', 'PE_CAM'));
        }
      }
      if (T === 'casepacker') {
        if (!BLD) { v.gate = box(0.04, 0.12, 0.3, mat(0xe74c3c)); g.add(v.gate); }
        [-0.6, 0.6].forEach(z => [2.2, 3.6].forEach(x => hg.add(at(box(0.08, 1.7, 0.08, steel), x, 1.75, z)))); [-0.6, 0.6].forEach(z => hg.add(at(box(1.5, 0.1, 0.1, steel), 2.9, 2.6, z)));
        v.head = new THREE.Group(); hg.add(v.head); v.head.add(at(box(0.12, 0.1, 1.2, steel), 0, 0.3, 0)); v.head.add(at(box(0.9, 0.06, 0.16, mat(0xe67e22)), 0, 0, 0));
        for (let k = 0; k < 6; k++) v.head.add(at(cyl(0.03, 0.03, 0.06, dark), -0.37 + k * 0.148, -0.05, 0));
        hg.add(at(box(0.7, 0.5, 0.6, mat(0xc49a6c)), 4.25, 0.5, -1.15)); this.label(hg, 'Case magazine', 'refill with E', 4.25, 1.2, -1.2);
        this.hit(hg, m.id, 'refill', 0.5, 4.25, 0.6, -1.0, 'Refill the case magazine');
        this.hit(hg, m.id, 'inspect:gripper', 0.4, 2.9, 1.6, 0.6, 'Inspect the robot gripper');
        this.label(hg, 'Case packer', 'PACK O:0/1, GATE O:0/2', 2.9, 3.0, 0);
        if (!BLD) eyes.push(pe(1.7, 'I:0/2', 'PE_COUNT'), pe(2.48, 'I:0/5', 'ZONE_FULL'));
      }
      const kit = BLD ? this.kitDevices(g, m) : [];
      // ----- Level 3 bakery machines -----
      if (T === 'mixer') {
        const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.45, 0.7, 20, 1, true), mat(0xc9d1d8, { metalness: 0.7, roughness: 0.3, side: THREE.DoubleSide })); g.add(at(bowl, 1.0, 1.35, -1.15));
        [[-0.4, -0.4], [0.4, -0.4], [-0.4, 0.4], [0.4, 0.4]].forEach(([dx, dz]) => g.add(at(box(0.08, 1.0, 0.08, steel), 1.0 + dx, 0.5, -1.15 + dz)));
        v.dough = cyl(0.47, 0.47, 1, mat(0xf1e3c6, { roughness: 0.9 })); g.add(v.dough);
        v.hook = new THREE.Group(); at(v.hook, 1.0, 1.75, -1.15); g.add(v.hook); v.hook.add(at(box(0.06, 0.6, 0.06, steel), 0.15, -0.25, 0)); v.hook.add(at(cyl(0.12, 0.12, 0.2, dark), 0, 0.35, 0));
        g.add(at(cyl(0.09, 0.09, 1.6, mat(0xdfe6ec, { metalness: 0.6 })), 1.25, 2.6, -1.35)); g.add(at(cyl(0.9, 0.9, 1.0, mat(0xdfe6ec, { metalness: 0.5 })), 1.6, 3.7, -1.9));
        this.label(g, 'Flour silo feed', 'FLOUR O:0/1, WATER O:0/2', 1.25, 3.0, -1.2);
        this.hit(g, m.id, 'inspect:silo', 0.35, 1.25, 2.4, -1.3, 'Inspect the flour silo outlet');
        this.hit(g, m.id, 'inspect:loadcell', 0.3, 1.4, 0.4, -0.75, 'Inspect the bowl load cells');
        g.add(at(box(0.5, 0.5, 0.7, steel), 0.6, 1.35, -0.1)); this.label(g, 'Divider', 'DIVIDE O:0/4', 0.6, 1.8, 0);
        this.label(g, 'Mixing bowl', 'WEIGHT I:1.0, MIX O:0/3', 1.0, 2.0, -1.4);
        eyes.push(pe(4.5, 'I:0/2', 'PE_OUT'));
      }
      if (T === 'proofer') {
        g.add(at(box(4.1, 0.08, 1.2, mat(0xe9ecef)), 2.55, 2.05, 0)); g.add(at(box(4.1, 1.1, 0.06, mat(0xe9ecef)), 2.55, 1.5, -0.6));
        g.add(at(box(4.1, 1.1, 0.03, new THREE.MeshStandardMaterial({ color: 0xbfe0ff, transparent: true, opacity: 0.2, depthWrite: false })), 2.55, 1.5, 0.6));
        v.heat = mat(0x6c757d, { emissive: 0x000000 }); g.add(at(box(0.5, 0.25, 0.25, v.heat), 2.5, 1.9, -0.45));
        this.label(g, 'Proofer', 'HEATER O:0/1, TEMP I:1.0', 2.55, 2.45, 0);
        this.hit(g, m.id, 'inspect:heater', 0.4, 2.5, 1.9, -0.45, 'Inspect the proofer heater');
        eyes.push(pe(0.4, 'I:0/2', 'PE_IN'));
      }
      if (T === 'oven') {
        v.tun = mat(0x5c636a, { emissive: 0x000000, metalness: 0.4 }); g.add(at(box(4.2, 0.9, 1.3, v.tun), 2.5, 1.45, 0));
        g.add(at(box(0.8, 0.6, 0.5, mat(0xc0392b)), 2.5, 0.65, -1.1)); this.label(g, 'Gas burner', 'FSG1 runs the gas valves; CALL_HEAT O:0/2, FIRE_RATE O:1.0', 2.5, 2.4, -1.0);
        v.flame = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.35, 10), new THREE.MeshBasicMaterial({ color: 0x4da3ff, transparent: true, opacity: 0.8 })); g.add(at(v.flame, 2.5, 1.1, -1.1));
        g.add(at(box(0.1, 0.1, 0.12, mat(0x222831)), 2.95, 0.85, -1.38)); this.hit(g, m.id, 'inspect:scanner', 0.25, 2.95, 0.85, -1.4, 'Inspect the flame scanner');
        g.add(at(box(0.15, 0.15, 0.08, mat(0x2a6edb)), 1.95, 0.85, -1.38)); this.hit(g, m.id, 'inspect:airsw', 0.25, 1.95, 0.85, -1.4, 'Inspect the air pressure switch');
        v.fan = this.motor(g, 3.4, -1.15);
        g.add(at(box(0.05, 0.3, 0.05, mat(0x999999)), 3.9, 2.0, 0.4)); this.hit(g, m.id, 'inspect:tc', 0.3, 3.9, 2.0, 0.4, 'Inspect the oven thermocouple');
        this.label(g, 'Tunnel oven', 'TEMP I:1.0', 2.5, 2.6, 0.3);
      }
      if (T === 'cooler') {
        v.fans = [1.3, 3.0].map(x => { g.add(at(box(0.9, 0.12, 0.9, mat(0x8d99ae)), x, 2.0, 0)); [-0.4, 0.4].forEach(z => g.add(at(box(0.06, 1.0, 0.06, steel), x, 1.5, z))); const f = new THREE.Group(); at(f, x, 1.92, 0); g.add(f); f.add(box(0.75, 0.02, 0.12, dark)); f.add(box(0.12, 0.02, 0.75, dark)); return f; });
        this.label(g, 'Cooling fans', 'FANS O:0/1', 2.15, 2.4, 0);
        this.hit(g, m.id, 'inspect:fan', 0.5, 1.3, 2.0, 0, 'Inspect the cooling fans');
        g.add(at(box(0.12, 0.1, 0.12, mat(0xe63946)), 4.2, 1.5, 0.5)); this.label(g, 'IR thermometer', 'LOAF_TEMP I:1.0', 4.2, 1.9, 0.5);
        eyes.push(pe(4.4, 'I:0/2', 'PE_EXIT'));
      }
      if (T === 'slicer') {
        g.add(at(box(1.0, 0.8, 1.1, mat(0x2a6edb)), 2.6, 1.55, -0.05));
        v.blades = new THREE.Group(); at(v.blades, 2.6, 1.15, 0); g.add(v.blades); for (let k = 0; k < 7; k++) v.blades.add(at(box(0.01, 0.3, 0.6, mat(0xdfe6ec, { metalness: 0.9 })), -0.24 + k * 0.08, 0, 0));
        v.guard = new THREE.Group(); at(v.guard, 2.1, 1.15, 0.55); g.add(v.guard); v.guard.add(at(box(1.0, 0.7, 0.03, new THREE.MeshStandardMaterial({ color: 0xffd166, transparent: true, opacity: 0.45, depthWrite: false })), 0.5, 0, 0));
        this.hit(g, m.id, 'guard', 0.45, 2.6, 1.15, 0.6, 'Open / close the blade guard');
        g.add(at(box(0.06, 0.1, 0.05, mat(0xd42020)), 3.14, 1.35, 0.58)); this.hit(g, m.id, 'inspect:guard', 0.2, 3.14, 1.35, 0.62, 'Inspect the guard switch GS1');
        g.add(at(box(0.07, 0.07, 0.07, mat(0x222831)), 3.15, 1.85, -0.4)); this.hit(g, m.id, 'inspect:speedsw', 0.25, 3.15, 1.85, -0.4, 'Inspect the blade speed switch');
        this.label(g, 'Slicer', 'BLADE O:0/1, GUARD_OK I:0/3, GS1 to SR1', 2.6, 2.25, 0);
        eyes.push(pe(1.6, 'I:0/2', 'PE_IN'));
      }
      if (T === 'bagger') {
        const body = cyl(0.05, 0.05, 0.5, mat(0xb9c2c9, { metalness: 0.6 })); body.rotation.x = Math.PI / 2; g.add(at(body, 2.4, 1.02, -0.8));
        v.rod = new THREE.Group(); g.add(v.rod); v.rod.add(at(box(0.3, 0.16, 0.03, yel), 0, 0, 0));
        v.bag = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.22, 0.3), new THREE.MeshStandardMaterial({ color: 0xeaf4ff, transparent: true, opacity: 0.4, depthWrite: false })); g.add(v.bag);
        g.add(at(box(0.6, 0.5, 0.4, steel), 2.4, 0.6, 0.85)); v.mag = box(0.5, 0.3, 0.35, mat(0xf8f9fa)); g.add(v.mag);
        this.label(g, 'Bag station', 'OPEN_BAG O:0/1, PUSH O:0/2; bags: refill with E', 2.4, 1.8, 0.8);
        this.hit(g, m.id, 'refill', 0.4, 2.4, 1.0, 0.85, 'Load a new bag magazine');
        this.hit(g, m.id, 'inspect:bagmag', 0.3, 2.4, 0.8, 1.05, 'Inspect the bag magazine');
        eyes.push(pe(2.55, 'I:0/2', 'PE_LOAF'));
      }
      // ----- Level 5 car parts machines -----
      if (T === 'coil') {
        v.coil = new THREE.Group(); at(v.coil, 0.9, 1.25, -1.45); g.add(v.coil);
        const cm = cyl(0.7, 0.7, 0.45, mat(0x8e9aa6, { metalness: 0.8, roughness: 0.35 })); cm.rotation.x = Math.PI / 2; v.coil.add(cm);
        const hub = cyl(0.2, 0.2, 0.5, dark); hub.rotation.x = Math.PI / 2; v.coil.add(hub); v.coil.add(at(box(0.08, 1.0, 0.08, mat(0xdfe6ec)), 0, 0, 0.26));
        g.add(at(box(0.3, 1.25, 0.6, mat(0x2a6edb)), 0.9, 0.62, -1.75));
        v.loop = box(0.42, 1, 0.02, mat(0x9aa6b2, { metalness: 0.8 })); g.add(v.loop);
        g.add(at(box(0.6, 0.06, 0.06, steel), 1.7, 0.95, -1.05)); g.add(at(box(0.6, 0.06, 0.06, steel), 1.7, 0.35, -1.05));
        this.label(g, 'Uncoiler', 'UNCOIL O:0/1', 0.9, 2.3, -1.45);
        this.label(g, 'Loop pit', 'LOOP_LOW I:0/2, LOOP_HIGH I:0/3', 1.7, 1.45, -1.0);
        this.hit(g, m.id, 'inspect:loopsw', 0.35, 1.7, 0.65, -1.05, 'Inspect the loop pit sensors');
        v.die = box(0.6, 0.2, 0.7, mat(0xe0a800)); g.add(v.die); g.add(at(box(0.7, 0.9, 0.8, steel), 0.6, 0.45, 0)); this.label(g, 'Blanking die', 'BLANK O:0/2', 0.6, 1.9, 0);
      }
      if (T === 'press') {
        [[-0.75, -0.7], [0.75, -0.7], [-0.75, 0.7], [0.75, 0.7]].forEach(([dx, dz]) => g.add(at(box(0.25, 3.2, 0.25, mat(0x34506b)), 2.4 + dx, 1.6, dz)));
        g.add(at(box(1.8, 0.6, 1.7, mat(0x34506b)), 2.4, 3.3, 0)); g.add(at(box(1.6, 0.3, 1.4, mat(0x34506b)), 2.4, 0.75, 0));
        v.ram = box(1.2, 0.5, 1.0, mat(0xe0a800)); g.add(v.ram);
        v.flywheel = new THREE.Group(); at(v.flywheel, 2.4, 3.3, -1.0); g.add(v.flywheel); const fw = cyl(0.5, 0.5, 0.15, dark); fw.rotation.x = Math.PI / 2; v.flywheel.add(fw); v.flywheel.add(at(box(0.9, 0.08, 0.17, steel), 0, 0, 0));
        v.beams = [];
        [-1.0, 1.0].forEach(dz => { [1.25, 3.55].forEach(x => { g.add(at(box(0.08, 1.4, 0.08, mat(0x222831)), x, 1.4, dz * 0.95)); }); });
        for (let k = 0; k < 6; k++) { const b = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.01, 0.01), new THREE.MeshBasicMaterial({ color: 0xff3333, transparent: true, opacity: 0.35 })); g.add(at(b, 2.4, 0.85 + k * 0.22, 0.95)); v.beams.push(b); }
        this.label(g, 'Light curtain', 'OSSDs to GLX1 In2, In3 (LC_A I:0/3, LC_B I:0/4)', 2.4, 2.35, 1.0);
        this.hit(g, m.id, 'inspect:curtainsf', 0.25, 1.25, 1.9, 0.95, 'Inspect the light curtain cable (LC1)');
        this.hit(g, m.id, 'curtain', 0.5, 2.4, 1.25, 1.0, 'Reach into the light curtain / step back');
        this.hit(g, m.id, 'inspect:curtain', 0.25, 3.55, 1.9, 0.95, 'Inspect the light curtain receiver');
        this.label(g, 'Stamping press', 'STROKE O:0/1, TOP I:0/6', 2.4, 3.9, 0);
        eyes.push(pe(2.6, 'I:0/2', 'PE_DIE'));
      }
      if (T === 'weld') {
        g.add(at(box(0.9, 0.3, 0.9, mat(0x5c636a)), 2.4, 0.45, -1.3)); v.rb = new THREE.Group(); at(v.rb, 2.4, 0.6, -1.3); g.add(v.rb);
        v.rb.add(at(cyl(0.22, 0.26, 0.4, mat(0xe67e22)), 0, 0.2, 0)); v.up = new THREE.Group(); at(v.up, 0, 0.45, 0); v.rb.add(v.up);
        v.up.add(at(box(0.16, 0.9, 0.16, mat(0xe67e22)), 0, 0.45, 0)); v.fore = new THREE.Group(); at(v.fore, 0, 0.9, 0); v.up.add(v.fore);
        v.fore.add(at(box(0.12, 0.12, 0.9, mat(0xe67e22)), 0, 0, 0.45)); v.torch = box(0.05, 0.25, 0.05, dark); v.fore.add(at(v.torch, 0, -0.12, 0.9));
        v.spark = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), new THREE.MeshBasicMaterial({ color: 0xbfe8ff })); v.fore.add(at(v.spark, 0, -0.26, 0.9));
        v.clamps = [-0.3, 0.3].map(dz => { const c = box(0.12, 0.12, 0.12, mat(0xd62828)); g.add(c); c.userData.dz = dz; return c; });
        g.add(at(box(0.06, 0.06, 0.06, mat(0x222831)), 2.75, 1.1, 0.45)); this.hit(g, m.id, 'inspect:clampsw', 0.25, 2.75, 1.1, 0.45, 'Inspect the clamp prox');
        this.hit(g, m.id, 'inspect:torch', 0.3, 2.4, 2.0, -0.6, 'Inspect the weld torch');
        [0.9, 3.9].forEach(x => g.add(at(box(0.04, 1.8, 1.8, new THREE.MeshStandardMaterial({ color: 0xff8c00, transparent: true, opacity: 0.3, depthWrite: false })), x, 1.2, -0.6)));
        this.label(g, 'Weld robot', 'R_READY I:0/4, R_DONE I:0/5, R_START O:0/2', 2.4, 2.8, -1.3);
        this.label(g, 'Fixture', 'CLAMP O:0/1, CLAMPED I:0/3', 2.4, 1.6, 0.5);
        eyes.push(pe(2.6, 'I:0/2', 'PE_FIX'));
      }
      if (T === 'paint') {
        g.add(at(box(2.4, 0.06, 1.5, mat(0xdfe6ec)), 2.5, 2.4, 0)); [-0.75, 0.75].forEach(dz => g.add(at(box(2.4, 1.6, 0.04, new THREE.MeshStandardMaterial({ color: 0xcfe8ff, transparent: true, opacity: dz < 0 ? 0.9 : 0.2, depthWrite: false })), 2.5, 1.6, dz)));
        v.gun = box(0.08, 0.2, 0.08, dark); g.add(at(v.gun, 2.5, 1.55, 0));
        v.mist = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.4, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0x1d3557, transparent: true, opacity: 0.35, depthWrite: false })); g.add(at(v.mist, 2.5, 1.3, 0));
        v.exf = new THREE.Group(); at(v.exf, 2.5, 2.75, -0.4); g.add(v.exf); g.add(at(cyl(0.35, 0.35, 0.3, mat(0x8d99ae)), 2.5, 2.6, -0.4)); v.exf.add(box(0.6, 0.02, 0.1, dark)); v.exf.add(box(0.1, 0.02, 0.6, dark));
        v.filt = mat(0xf1f3f5); g.add(at(box(1.6, 1.0, 0.05, v.filt), 2.5, 1.5, -0.72));
        this.label(g, 'Paint booth', 'GUN O:0/1, EXHAUST O:0/2, EXHAUST_OK I:0/3', 2.5, 3.1, 0);
        this.hit(g, m.id, 'inspect:filters', 0.5, 2.5, 1.5, -0.7, 'Inspect the exhaust filters');
        this.hit(g, m.id, 'inspect:gun', 0.3, 2.5, 1.6, 0.1, 'Inspect the spray gun');
        eyes.push(pe(2.5, 'I:0/2', 'PE_GUN'));
      }
      if (T === 'inspect') {
        g.add(at(box(0.06, 1.0, 0.06, steel), 1.0, 1.6, -0.55)); g.add(at(box(0.06, 0.06, 0.6, steel), 1.0, 2.1, -0.27)); g.add(at(box(0.18, 0.15, 0.2, mat(0x222831)), 1.0, 1.95, 0));
        v.camLed = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), new THREE.MeshBasicMaterial({ color: 0x333333 })); g.add(at(v.camLed, 1.0, 1.85, 0.1));
        this.label(g, 'Vision camera', 'PE_CAM I:0/2, BAD I:0/3', 1.0, 2.5, 0);
        v.flap = new THREE.Group(); at(v.flap, 3.0, 1.0, -0.55); g.add(v.flap); v.flap.add(at(box(0.4, 0.15, 0.03, yel), 0, 0, 0));
        g.add(at(box(0.6, 0.5, 0.6, mat(0xd62828)), 3.0, 0.25, 1.0)); this.label(g, 'Reject bin', 'REJECT O:0/1', 3.0, 0.9, 1.0);
        v.enc = new THREE.Group(); at(v.enc, 4.75, 0.85, 0.6); g.add(v.enc); const e = cyl(0.06, 0.06, 0.1, mat(0x2a6edb)); e.rotation.x = Math.PI / 2; v.enc.add(e); v.enc.add(at(box(0.02, 0.1, 0.02, mat(0xffffff)), 0, 0.03, 0.06));
        this.label(g, 'Encoder', 'ENCODER I:0/4, 0.2 m per pulse', 4.75, 1.3, 0.6);
        this.hit(g, m.id, 'inspect:encoder', 0.25, 4.75, 0.85, 0.6, 'Inspect the belt encoder');
      }
      if (T === 'palletizer') {
        g.add(at(cyl(0.18, 0.22, 1.6, mat(0xe67e22)), 4.4, 0.8, -1.25)); v.arm = new THREE.Group(); at(v.arm, 4.4, 1.7, -1.25); g.add(v.arm);
        v.arm.add(at(box(0.12, 0.12, 1.2, mat(0xe67e22)), 0, 0, 0.6)); v.grip = box(0.3, 0.1, 0.3, dark); v.arm.add(at(v.grip, 0, -0.15, 1.2));
        v.pal = new THREE.Group(); g.add(v.pal); v.pal.add(at(box(1.2, 0.14, 1.0, mat(0x9c7a4b)), 0, 0.07, 0));
        g.add(at(box(1.6, 0.1, 1.2, steel), 3.0, 0.05, -1.4)); this.label(g, 'Pallet', 'PAL_CONV O:0/2', 3.0, 1.4, -1.6);
        this.hit(g, m.id, 'clearjam', 0.45, 3.0, 0.25, -0.6, 'Clear a dropped case');
        this.hit(g, m.id, 'inspect:pallet', 0.45, 3.0, 0.75, -1.5, 'Look at the pallet and its stack');
        g.add(at(box(0.04, 0.4, 0.04, steel), 2.1, 0.2, -1.4)); g.add(at(box(0.07, 0.1, 0.06, mat(0x222831)), 2.1, 0.42, -1.4));
        this.label(g, 'PAL_PRESENT', 'I:0/4', 2.1, 0.8, -1.4); this.hit(g, m.id, 'inspect:paleye', 0.3, 2.1, 0.42, -1.4, 'Inspect the PAL_PRESENT photo-eye');
        if (!BLD) eyes.push(pe(4.6, 'I:0/2', 'PE_PICK'));
      }
      // Step 6 Part 4d: in your factory the capper, case packer and palletizer have a guard door with its interlock
      // switch GS1 (the safety relay's input 2). See-through polycarbonate in a yellow frame; it swings out on its hinge.
      // The palletizer's gate is on the pallet side (behind the line), so it swings the other way.
      if (m.sfGuard && root.PLCF.safety && ['capper', 'casepacker', 'palletizer', 'fillcap'].includes(T)) {
        const gst = root.PLCF.safety.layout(m).gst || '440K', n = NV || 1;
        const D = T === 'capper' ? { p: hg, x0: 2.08 - (n - 1) * 0.21, x1: 2.92, y0: 0.95, y1: 1.85, z: 0.56, s: 1 }
          : T === 'fillcap' ? { p: v.hc, x0: 2.08, x1: 2.92, y0: 0.95, y1: 1.85, z: 0.56, s: 1 }
          : T === 'casepacker' ? { p: hg, x0: 2.26, x1: 3.54, y0: 0.95, y1: 2.35, z: 0.68, s: 1 }
          : { p: g, x0: 2.2, x1: 3.8, y0: 0.1, y1: 1.6, z: -2.1, s: -1 };
        const w = D.x1 - D.x0, h = D.y1 - D.y0, ym = (D.y0 + D.y1) / 2, fy = mat(0xf2c200, { metalness: 0.3 });
        const pc = new THREE.MeshStandardMaterial({ color: 0xcfe9f5, transparent: true, opacity: 0.3, roughness: 0.1, depthWrite: false });
        v.door = new THREE.Group(); at(v.door, D.x0, ym, D.z); D.p.add(v.door); v.doorOpen = -1.3 * D.s;
        v.door.add(at(box(w, h, 0.02, pc), w / 2, 0, 0));
        [h / 2, -h / 2].forEach(y => v.door.add(at(box(w, 0.04, 0.04, fy), w / 2, y, 0)));
        [0.02, w - 0.02].forEach(x => v.door.add(at(box(0.04, h, 0.04, fy), x, 0, 0)));
        v.door.add(at(box(0.04, 0.18, 0.05, dark), w - 0.1, 0, 0.045 * D.s));
        [D.x0 - 0.04, D.x1 + 0.04].forEach(x => D.p.add(at(box(0.05, h + 0.12, 0.05, fy), x, ym, D.z)));
        const sz = D.z + 0.05 * D.s, sx = D.x1 + 0.04;
        if (gst === '802T') {
          D.p.add(at(box(0.07, 0.12, 0.06, mat(0x9aa4ad, { metalness: 0.6 })), sx, ym + 0.15, sz));
          v.door.add(at(box(0.02, 0.02, 0.08, dark), w - 0.03, 0.15, 0.04 * D.s));
        } else if (gst === '440N') {
          D.p.add(at(box(0.05, 0.1, 0.03, mat(0x2b2d42)), sx, ym + 0.15, sz));
          v.gsLed = new THREE.Mesh(new THREE.SphereGeometry(0.015, 8, 6), new THREE.MeshBasicMaterial({ color: 0x22dd55 })); D.p.add(at(v.gsLed, sx, ym + 0.19, sz + 0.02 * D.s));
          v.door.add(at(box(0.03, 0.06, 0.02, mat(0xe0a800)), w - 0.03, 0.15, 0.03 * D.s));
        } else {
          D.p.add(at(box(0.06, 0.1, 0.05, mat(0xd42020)), sx, ym + 0.15, sz));
          v.door.add(at(box(0.05, 0.02, 0.06, mat(0x9aa4ad, { metalness: 0.7 })), w - 0.01, 0.15, 0.04 * D.s));
        }
        const kind = gst === '440N' ? 'SensaGuard 440N, OSSDs' : gst === '802T' ? '802T limit switch' : '440K tongue switch';
        this.label(D.p, 'Guard door', `GS1 ${kind} to SR1`, (D.x0 + D.x1) / 2, D.y1 + 0.28, D.z);
        this.hit(D.p, m.id, 'guard', 0.35, D.x1 - 0.12, ym, D.z + 0.1 * D.s, 'Open / close the guard door');
        this.hit(D.p, m.id, 'inspect:guard', 0.2, sx, ym + 0.15, sz + 0.03 * D.s, 'Inspect the guard switch GS1');
      }
      // Step 6 Part 4e: your network. The filler's valves on VB1, a valve bank with its own EtherNet/IP node on the
      // filler's back column; the palletizer's eyes on RIO1, an ArmorBlock on the front of its frame. Their MS and NS
      // lights follow the connection (NET.nsLed): green, flashing green while it connects, flashing red once it timed out.
      const NETD = m.net && root.PLCF.NET ? m.net.dev : null;
      const hg0 = hg;
      const netLed = (p, x, y, z) => { const l = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 6), new THREE.MeshBasicMaterial({ color: 0x1d2a22 })); p.add(at(l, x, y, z)); return l; };
      if (NETD && NETD.VB1 && (T === 'filler' || T === 'fillcap')) {
        const d = NETD.VB1, x = NV ? 2.64 : 2.5, y = 1.8, z = -0.5, n = Math.max(1, d.pts.length), hg = T === 'fillcap' ? v.hf : hg0;
        hg.add(at(box(0.05 * n + 0.06, 0.05, 0.09, mat(0x9aa4ad, { metalness: 0.6 })), x - 0.02, y - 0.06, z));
        for (let k = 0; k < n; k++) hg.add(at(box(0.04, 0.1, 0.07, mat(0x1f5fa8)), x - 0.02 - (n - 1) * 0.025 + k * 0.05, y + 0.02, z + 0.005));
        const nx = x + 0.025 * n + 0.07; hg.add(at(box(0.07, 0.14, 0.09, mat(0x2a2f35)), nx, y - 0.01, z));
        v.ns = [{ id: 'VB1', ms: netLed(hg, nx - 0.017, y + 0.04, z + 0.047), ns: netLed(hg, nx + 0.017, y + 0.04, z + 0.047) }];
        const tubeM = mat(0x2a6edb, { roughness: 0.6 }), tb = cyl(0.006, 0.006, 0.5, tubeM); tb.rotation.x = 0.9; hg.add(at(tb, x - 0.02, 1.62, -0.28));
        this.label(hg, 'VB1 valve bank', `EtherNet/IP ${d.ip || ''}: ${d.pts.map(p => p.tag).join(', ')}`, x, 2.3, z + 0.1);
      }
      if (NETD && NETD.RIO1 && T === 'palletizer') {
        const d = NETD.RIO1, x = 3.9, y = 0.55, z = 0.66;
        g.add(at(box(0.2, 0.07, 0.045, mat(0x2b2d33)), x, y, z));
        for (let k = 0; k < 8; k++) { const sk = cyl(0.009, 0.009, 0.02, mat(0x9aa4ad, { metalness: 0.7 })); sk.rotation.x = Math.PI / 2; g.add(at(sk, x - 0.06 + (k % 4) * 0.04, y + (k < 4 ? 0.017 : -0.017), z + 0.03)); }
        v.ns = [{ id: 'RIO1', ms: netLed(g, x - 0.088, y + 0.02, z + 0.025), ns: netLed(g, x - 0.088, y - 0.005, z + 0.025) }];
        const cs = mat(0xd8b400, { roughness: 0.6 }); [0, 1, 2].forEach(k => { const c = cyl(0.006, 0.006, 0.35, cs); c.rotation.z = 0.5 + k * 0.4; g.add(at(c, x - 0.06 + k * 0.04 + 0.08, y + 0.12, z + 0.04)); });
        this.label(g, 'RIO1 ArmorBlock', `EtherNet/IP ${d.ip || ''}: ${d.pts.map(p => p.tag).join(', ')}`, x, 1.2, z + 0.1);
      }
      if (['erector', 'sealer', 'wrapper'].includes(T)) this.hit(g, m.id, 'clearjam', 0.8, 2.5, 1.1, 0.2, 'Clear a jam');
      this.block(g, 0, 5, -0.62, 0.62);
      // Cases: the first machine draws every case on the line (world coordinates)
      const items = m.line && m.line.stations[0] === cell ? { g: new THREE.Group(), map: new Map() } : null;
      if (items) this.scene.add(items.g);
      // Turn conveyor on the end of this machine (driven by its motor), carrying cases to the next row
      const turnTex = [];
      // Linking conveyor to the next machine in the row
      if (m.link) { const lf = this.frame(g, 5, 5 + m.link, [5 + m.link / 2]); turnTex.push(lf.tex); this.block(g, 5, 5 + m.link, -0.45, 0.45); }
      if (m.turn) for (let k = 0; k < m.turn.length - 1; k++) {
        const [ax, az] = m.turn[k], [bx, bz] = m.turn[k + 1], L = Math.hypot(bx - ax, bz - az);
        const sg = new THREE.Group(); at(sg, ax, 0, az); sg.rotation.y = Math.atan2(-(bz - az), bx - ax); this.scene.add(sg); this.fadeRoots.push(sg);
        const legs = []; for (let x = 0.4; x < L; x += 1.6) legs.push(x);
        turnTex.push(this.frame(sg, k ? -0.45 : 0, L + (k < m.turn.length - 2 ? 0.45 : 0), legs).tex);
        this.obstacles.push([Math.min(ax, bx) - 0.45, Math.max(ax, bx) + 0.45, Math.min(az, bz) - 0.45, Math.max(az, bz) + 0.45]);
        const tl = m.turnLabel; // your own factory's link conveyors say how long they are and how many they hold
        if (tl ? k === tl[2] : k === 1) this.label(sg, tl ? tl[0] : 'Turn conveyor', tl ? tl[1] : 'to the next row', L / 2, 1.6, 0);
      }
      const tex = boxTexture(false), caseMat = [0, 1, 2].map(i => new THREE.MeshStandardMaterial({ map: tex, color: new THREE.Color().setHSL(0.09, 0.35, 0.6 + i * 0.05), roughness: 0.85 }));
      const caseGeo = new THREE.BoxGeometry(K.L - 0.01, 0.34, 0.42), tapeGeo = new THREE.BoxGeometry(K.L, 0.01, 0.06), lblGeo = new THREE.PlaneGeometry(0.16, 0.12), wrapGeo = new THREE.BoxGeometry(K.L + 0.02, 0.36, 0.44);
      const tapeMat = mat(0xc8a165), lblMat = new THREE.MeshBasicMaterial({ color: 0xffffff }), wrapMat = new THREE.MeshStandardMaterial({ color: 0xddeeff, transparent: true, opacity: 0.25, roughness: 0.1 }), crushMat = mat(0x7a5a3a);
      return {
        m, g, kit, // kit: the devices of a machine you built (step 6 Part 2), drawn where you put them
        heads: v.heads ? v.heads.length : 0, // an inline head's valves or chucks (Part 4b)
        door: v.door || null, // the guard door on the capper, case packer and palletizer of your factory (Part 4d)
        mono: v.hf ? { f: v.hf.position.x + 2.5, c: v.hc.position.x + 2.5 } : null, // where the monoblock's two heads sit (Part 6d)
        tbl: v.tbl || null, // the accumulation table's crowd of bottles (Part 6e)
        cw: v.cw || null, // the checkweigher's bins: where each pusher is, its fill bar and door lamp (Part 6f)
        update: (dt, t) => {
          fr.tex.offset.x = -cell.beltPos / (5 / 10); turnTex.forEach(tx => tx.offset.x = -cell.beltPos * 2); fr.rollers.forEach(r => r.rotation.y = -cell.beltPos / 0.07); fan.rotation.z = -cell.beltPos * 40;
          for (const e of eyes) e.v.update(cell.pe(e.x) ? 0.2 : null);
          for (const d of kit) d.update(t);
          stack.update(cell.lights); lo.update();
          btn.start.position.z = 1.3 + (cell.startHeld ? 0.075 : 0.1); btn.stop.position.z = 1.3 + (cell.stopHeld ? 0.075 : 0.1);
          this.panelLeds(cab, plc, t, cell.out[0]);
          if (v.ns) { const on = m.loto.power, fl = Math.floor(t * 2) % 2 === 0; for (const d of v.ns) { const st = root.PLCF.NET.nsLed(m, d.id); d.ms.material.color.setHex(on ? 0x22dd55 : 0x1d2a22); d.ns.material.color.setHex(!on || !st ? 0x1d2a22 : st === 'green' || (st === 'flashing green' && fl) ? 0x22dd55 : st === 'flashing red' && fl ? 0xff2a2a : 0x1d2a22); } }
          if (T === 'erector') { v.arm.position.set(0.8, 1.6 - cell.arm * 0.55, -0.95 + cell.arm * 0.95); v.stack.scale.y = Math.max(0.05, cell.blanks / 120); v.stack.position.y = 0.9 + 0.25 * v.stack.scale.y; }
          if (T === 'loader') { while (v.parts.length < cell.parts.length) { const q = box(0.12, 0.12, 0.12, mat(0x2a9d8f)); g.add(q); v.parts.push(q); } v.parts.forEach((q, i) => { const p = cell.parts[i]; q.visible = !!p && p.t < 0.3; if (p) { const k = Math.min(1, p.t / 0.3); q.position.set(2.5, 1.65 - k * k * 0.55, 0); } }); }
          if (T === 'weigher') v.rod.position.set(3.0, 1.02, 0.6 - cell.pusher * 0.98);
          if (T === 'sealer') { v.flaps.forEach((f, i) => { f.rotation.x = (cell.out[1] ? 0 : 0.8) * (i ? 1 : -1); }); v.roll.scale.set(1, Math.max(0.3, cell.tape / 100), Math.max(0.3, cell.tape / 100)); }
          if (T === 'labeler') v.pad.position.set(2.6, 1.15, -0.55 + cell.pad * 0.3);
          if (T === 'wrapper') { v.bar.position.set(1.6, 2.05 - cell.bar * 0.75, 0); const h = Math.max(0, Math.min(1, (cell.temp - 40) / 140)); v.tun.emissive.setRGB(0.5 * h, 0.15 * h, 0); }
          if (T === 'unscrambler') { const k = Math.max(0.05, cell.hopper / 600); v.fillLvl.scale.y = k; v.fillLvl.position.set(1.0, 1.32 + 0.4 * k, -1.05); v.wheel.rotation.y = -cell.beltPos * 3; }
          if (T === 'rinser') { v.puff.visible = !!cell.out[1] && !cell.flt.nozzle; v.puff.scale.setScalar(0.8 + Math.random() * 0.4); }
          if (v.heads) {
            v.heads.forEach((h, i) => { const o = !!cell.out[v.outs[i]]; if (T === 'filler') h.visible = o; else { h.position.y = o ? 1.36 : 1.45; if (o) h.rotation.y += dt * 25; } });
            v.pin.position.set(2.55, 0.915 + (cell.out[3] ? 0.1 : 0.015) - 0.07, 0);
          } else {
            if (T === 'filler') { v.stream.visible = !!cell.out[1]; }
            if (T === 'capper') { v.chuck.position.y = cell.out[1] ? 1.36 : 1.45; if (cell.out[1]) v.chuck.rotation.y += dt * 25; }
            if (T === 'fillcap') { v.stream.visible = !!cell.out[1]; v.chuck.position.y = cell.out[2] ? 1.36 : 1.45; if (cell.out[2]) v.chuck.rotation.y += dt * 25; }
          }
          if (v.cw) {
            v.enc.rotation.z = -cell.beltPos / 0.05;
            for (const p of v.cw.bins) {
              if (p.rod) p.rod.position.set(p.x, 1.02, 0.5 - ((p.k === 2 ? cell.pusher2 : cell.pusher) || 0) * 0.6);
              const n = (p.k === 2 ? cell.binN2 : cell.binN) || 0, f = Math.min(1, n / BTL.CW.BIN), h = Math.max(0.005, f * 0.28);
              p.bar.scale.y = h; p.bar.position.set(p.x - 0.2, 0.24 + h / 2, -0.885);
              p.bar.material.color.setHex(f >= 1 ? 0xff2a2a : f >= 0.8 ? 0xffb000 : 0x22dd55);
              p.lamp.material.color.setHex(cell.locked ? 0x22dd55 : (Math.floor(t * 3) % 2 ? 0xffb000 : 0x3a2a00));
            }
          }
          if (v.tbl && cell.tq) {
            // the crowd on the table: oldest nearest the discharge, perCol across, spread back as far as the count reaches
            const TB = BTL.TBL, C = BTL.DEFS.accum.cap(cell), q = cell.tq, big = v.tbl.w > 0.7, per = (big ? 8 : 4) + ((m.line.size || 1000) === 500 ? (big ? 2 : 1) : 0);
            const pitch = (TB.OUT - TB.IN) / Math.ceil(C / per), dz = (v.tbl.w - 0.08) / per, L = v.tbl.list;
            while (L.length < q.length) { const o = this.bottleMesh(q[L.length]); v.tbl.g.add(o); L.push(o); }
            L.forEach((o, k) => {
              const b = q[k]; o.visible = !!b; if (!b) return;
              this.bottleUpdate(o, b);
              const col = Math.floor(k / per), row = k % per;
              o.position.set(TB.OUT - pitch * (col + 0.5) + ((b.id * 37) % 7 - 3) * 0.006, 0.915, (row - (per - 1) / 2) * dz + ((b.id * 13) % 5 - 2) * 0.006);
            });
          }
          if (T === 'blabeler') { v.screw.children.forEach((c, i) => { if (i) c.position.x = 0.06 + ((i - 1) * 0.12 + cell.beltPos * 0.48) % 0.6; }); if (v.rod) v.rod.position.set(3.0, 1.02, 0.5 - cell.pusher * 0.6); if (v.camLed) v.camLed.material.color.setHex(cell.inputs()[3] ? 0xff2a2a : cell.inputs()[2] ? 0x22dd55 : 0x333333); v.roll.scale.set(1, Math.max(0.3, cell.labels / 800), Math.max(0.3, cell.labels / 800)); }
          if (T === 'casepacker') { if (v.gate) v.gate.position.set(1.52, cell.out[2] ? 1.0 : 1.25, 0.15); const r = cell.robot || 0, ph = r < 0.5 ? r * 2 : 1, lift = r < 0.5 ? 0 : (r - 0.5) * 2; v.head.position.set(2.9 + ph * (1.35 * lift), 1.45 - 0.2 * Math.sin(Math.min(1, ph) * Math.PI) + 0.3 * lift, 0); }
          if (T === 'mixer') { const kg = cell.flour + cell.water, k = Math.min(1, kg / 40); v.dough.visible = kg > 0.3; v.dough.scale.y = Math.max(0.02, k * 0.65); v.dough.position.set(1.0, 1.0 + k * 0.33, -1.15); if (cell.out[3]) v.hook.rotation.y += dt * 6; }
          if (T === 'proofer') { const h = cell.out[1] ? 0.6 : 0; v.heat.emissive.setRGB(h, h * 0.25, 0); }
          if (T === 'oven') { const h = Math.max(0, Math.min(1, (cell.temp - 60) / 200)); v.tun.emissive.setRGB(0.55 * h, 0.18 * h, 0); v.flame.visible = !!cell.flame; v.flame.scale.set(1, 0.4 + (cell.fire || 0) / 100, 1); v.fan.rotation.z -= cell.air * dt * 40; }
          if (T === 'cooler') v.fans.forEach(f => { if (cell.out[1] && !cell.flt.fan) f.rotation.y += dt * 15; });
          if (T === 'slicer') { v.blades.children.forEach((b, i) => { b.position.y = Math.sin(t * 40 * cell.blade + i) * 0.04 * cell.blade; }); v.guard.rotation.y = cell.guard ? 0 : -1.3; }
          if (T === 'bagger') { v.rod.position.set(2.4, 1.02, -0.55 + cell.pusher * 0.5); const op = cell.bagOpenT > 0.4 && !cell.dud; v.bag.visible = !!cell.out[1]; v.bag.position.set(2.4, 1.05, 0.5); v.bag.scale.set(1, op ? 1 : 0.15, 1); v.mag.scale.y = Math.max(0.1, cell.bags / 400); v.mag.position.set(2.4, 0.85 + 0.15 * v.mag.scale.y, 0.85); }
          if (T === 'coil') { v.coil.rotation.z -= (cell.out[1] ? dt * 1.5 : 0); const k = Math.max(0.05, Math.min(1.15, cell.loop)); v.loop.scale.y = k * 0.8; v.loop.position.set(1.7, 1.15 - k * 0.4, -1.05); const sc = 0.4 + 0.6 * (cell.coil || 0); v.coil.scale.set(sc, sc, 1); v.die.position.set(0.6, cell.out[2] ? 0.95 : 1.1, 0); }
          if (T === 'press') { const r = cell.ram || 0, y = 2.75 - Math.sin(r * Math.PI) * 1.4; v.ram.position.set(2.4, y, 0); if (cell.out[1]) v.flywheel.rotation.z -= dt * 6; const br = cell.person || cell.flt.lcAlign; v.beams.forEach((b, i) => { b.material.opacity = br && i < 3 ? 0.9 : 0.35; b.material.color.setHex(br ? 0xff0000 : 0x33ff66); }); }
          if (T === 'weld') { const a = cell.arm || 0; v.up.rotation.x = 0.2 + a * 0.35; v.fore.rotation.x = 0.6 - a * 0.5 + (cell.robot === 'busy' ? Math.sin(t * 3) * 0.05 : 0); v.rb.rotation.y = cell.robot === 'fault' ? 0.4 : 0; v.spark.visible = cell.robot === 'busy' && cell.rT > 0.5 && Math.random() > 0.3; v.clamps.forEach(c => c.position.set(2.4, 1.05 + (1 - cell.clamp) * 0.12, c.userData.dz * (1.2 - cell.clamp * 0.5))); }
          if (T === 'paint') { v.mist.visible = !!cell.out[1]; v.mist.scale.set(cell.flt.nozzle ? 0.4 : 1, 1, cell.flt.nozzle ? 0.4 : 1); v.exf.rotation.y += cell.ex * dt * 20; v.filt.color.setHex(cell.flt.filter ? 0x6b705c : 0xf1f3f5); }
          if (T === 'inspect') { const I = cell.inputs(); v.camLed.material.color.setHex(I[3] ? 0xff2a2a : I[2] ? 0x22dd55 : 0x333333); v.flap.rotation.y = -cell.flap * 0.9; v.enc.rotation.z = -cell.beltPos / 0.06 * (cell.flt.enc ? 0.7 : 1); }
          if (T === 'palletizer') {
            const p = cell.pallet; v.pal.position.set(3.0 + (p.state === 'out' ? Math.min(3, p.t) : 0), 0.1, -1.4); v.pal.visible = p.state === 'in' || p.t < 3;
            while (v.pal.children.length - 1 < p.cases) { const n = v.pal.children.length - 1, b = new THREE.Mesh(caseGeo, caseMat[n % 3]); b.position.set(-0.27 + (n % 2) * 0.52, 0.31 + Math.floor(n / 4) * 0.35, -0.22 + (Math.floor(n / 2) % 2) * 0.44); v.pal.add(b); }
            while (v.pal.children.length - 1 > p.cases) v.pal.remove(v.pal.children[v.pal.children.length - 1]);
            v.arm.rotation.y = cell.out[1] ? -0.3 + Math.min(1, cell.pickT) * 0.3 : 1.2;
          }
          if (v.door) {
            const want = cell.guard === false ? v.doorOpen : 0; v.door.rotation.y += (want - v.door.rotation.y) * Math.min(1, dt * 6);
            if (v.gsLed) v.gsLed.material.color.setHex(cell.guard === false ? 0xff2a2a : 0x22dd55);
          }
          if (items) {
            const seen = new Set();
            for (const b of m.line.items) {
              let o = items.map.get(b.id);
              if (b.kind === 'part') {
                if (!o) { o = this.partMesh(); items.g.add(o); items.map.set(b.id, o); }
                this.partUpdate(o, b);
                const w = root.PLCF.PACK.lineToWorld(m.line, b.x), bz = b.z || 0;
                o.position.set(w.x + bz * Math.sin(w.yaw), 0.915 + (b.y || 0), w.z + bz * Math.cos(w.yaw)); o.rotation.y = w.yaw; o.rotation.z = b.state === 'rej' ? Math.min(1.4, b.t * 4) : 0;
                seen.add(b.id); continue;
              }
              if (b.kind === 'loaf') {
                if (!o) { o = this.loafMesh(); items.g.add(o); items.map.set(b.id, o); }
                this.loafUpdate(o, b);
                const w = root.PLCF.PACK.lineToWorld(m.line, b.x), bz = b.z || 0;
                o.position.set(w.x + bz * Math.sin(w.yaw), 0.915 + (b.y || 0), w.z + bz * Math.cos(w.yaw)); o.rotation.y = w.yaw;
                seen.add(b.id); continue;
              }
              if (b.kind === 'bottle') {
                if (!o) { o = this.bottleMesh(b); items.g.add(o); items.map.set(b.id, o); }
                this.bottleUpdate(o, b);
                const w = root.PLCF.PACK.lineToWorld(m.line, b.x), bz = b.z || 0;
                o.position.set(w.x + bz * Math.sin(w.yaw), 0.915 + (b.y || 0), w.z + bz * Math.cos(w.yaw)); o.rotation.z = b.state === 'rej' || b.state === 'drop' ? Math.min(1.4, b.t * 4) : 0; o.rotation.y = w.yaw;
                seen.add(b.id); continue;
              }
              if (!o) { o = new THREE.Mesh(caseGeo, caseMat[b.id % 3]); o.castShadow = o.receiveShadow = true; items.g.add(o); items.map.set(b.id, o); if (b.kind === 'case' && b.n) { o.userData.tape = 1; for (let k = 0; k < b.n; k++) o.add(at(new THREE.Mesh(this._capGeo || (this._capGeo = new THREE.CylinderGeometry(0.03, 0.03, 0.03, 10)), mat(0xd62828)), -0.15 + (k % 3) * 0.15, 0.185, -0.1 + Math.floor(k / 3) * 0.2)); } }
              if (b.sealed && !o.userData.tape) { o.userData.tape = 1; o.add(at(new THREE.Mesh(tapeGeo, tapeMat), 0, 0.172, 0)); }
              if (b.labeled && !o.userData.lbl) { o.userData.lbl = 1; o.add(at(new THREE.Mesh(lblGeo, lblMat), 0, 0, 0.212)); }
              if (b.wrap === 'good' && !o.userData.wrap) { o.userData.wrap = 1; o.add(new THREE.Mesh(wrapGeo, wrapMat)); }
              if (b.crushed && !o.userData.cr) { o.userData.cr = 1; o.material = crushMat; o.scale.y = 0.6; }
              const w = root.PLCF.PACK.lineToWorld(m.line, b.x), bz = b.z || 0;
              o.position.set(w.x + bz * Math.sin(w.yaw), 1.085 + (b.y || 0) - (b.crushed ? 0.07 : 0), w.z + bz * Math.cos(w.yaw)); o.rotation.y = w.yaw + (b.crushed ? 0.4 : 0);
              seen.add(b.id);
            }
            for (const [id, o] of items.map) if (!seen.has(id)) { items.g.remove(o); items.map.delete(id); }
          }
        }
      };
    }

    // ---------- Cell 7: build bay (your own machine) ----------
    buildCustom(m) {
      const g = new THREE.Group(); at(g, m.origin[0], 0, m.origin[1]); this.scene.add(g);
      const B7 = root.PLCF.BUILD, slotX = root.PLCF.buildCore.slotX;
      const steel = mat(0x7f8f9d, { metalness: 0.5, roughness: 0.45 }), dark = mat(0x30353a, { metalness: 0.3 });
      this.zone(g, -5.6, 4.3, -2.4, 1.9);
      const fr = this.frame(g, -3.2, 3.2, [-2.9, -1, 1, 2.9]);
      const fan = this.motor(g, -3.25, -0.98);
      this.label(g, 'M1 belt motor', 'K1 starter in the panel', -3.25, 1.55, -1.0);
      // Slot numbers along the front rail
      const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 48; const x2 = cv.getContext('2d');
      x2.fillStyle = '#f2c200'; x2.fillRect(0, 0, 1024, 48); x2.fillStyle = '#1b1b1b'; x2.font = 'bold 30px sans-serif'; x2.textAlign = 'center';
      for (let i = 0; i < B7.SLOTS; i++) { const px = (slotX(i) + 3.1) / 6.2 * 1024; x2.fillText(String(i + 1), px, 36); x2.fillRect(px - 1, 0, 2, 8); }
      const tex = new THREE.CanvasTexture(cv); tex.encoding = THREE.sRGBEncoding;
      g.add(at(new THREE.Mesh(new THREE.PlaneGeometry(6.2, 0.1), new THREE.MeshBasicMaterial({ map: tex })), 0, 0.86, 0.476));
      // Out table and the sample chute side
      g.add(at(box(0.7, 0.05, 0.9, steel), 3.6, 0.45, 0)); [-0.3, 0.3].forEach(z => g.add(at(box(0.05, 0.45, 0.05, steel), 3.6, 0.22, z)));
      this.label(g, 'Out', 'finished product', 3.6, 1.1, 0);
      this.label(g, 'Infeed', 'product arrives here', -2.8, 1.6, 0);
      const cab = this.cabinet(g, m, -4.7, -1.4, 0.9, false);
      this.pc(g, m, -4.0, 1.2, 'Build bay PLC  online');
      const lo = this.lotoGear(g, m, -2.6, 1.3, true);
      // Planner table with a blueprint, and the parts shelf
      const desk = mat(0x6b5b4b, { roughness: 0.8 });
      g.add(at(box(1.4, 0.05, 0.8, desk), 2.4, 0.9, 1.45)); [[-0.62, -0.33], [0.62, -0.33], [-0.62, 0.33], [0.62, 0.33]].forEach(([dx, dz]) => g.add(at(box(0.05, 0.88, 0.05, dark), 2.4 + dx, 0.44, 1.45 + dz)));
      const bp = document.createElement('canvas'); bp.width = 256; bp.height = 160; const b2 = bp.getContext('2d');
      b2.fillStyle = '#1d4f8a'; b2.fillRect(0, 0, 256, 160); b2.strokeStyle = '#cfe3ff'; b2.lineWidth = 2; b2.strokeRect(10, 60, 236, 30);
      for (let i = 0; i < 12; i++) b2.strokeRect(14 + i * 19.5, 64, 15, 22); b2.font = 'bold 18px sans-serif'; b2.fillStyle = '#cfe3ff'; b2.fillText('BUILD PLANNER', 52, 36); b2.fillText('E-700', 100, 130);
      const bpt = new THREE.CanvasTexture(bp); bpt.encoding = THREE.sRGBEncoding;
      const sheet = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.62), new THREE.MeshBasicMaterial({ map: bpt })); sheet.rotation.x = -Math.PI / 2 + 0.25; g.add(at(sheet, 2.4, 0.96, 1.45));
      this.hit(g, m.id, 'build', 0.9, 2.4, 1.05, 1.45, 'Open the build planner');
      this.label(g, 'Build planner', 'job cards, layout, wiring', 2.4, 1.7, 1.45);
      this.block(g, 1.7, 3.1, 1.05, 1.85);
      g.add(at(box(2.2, 1.8, 0.5, steel), 0.6, 0.9, -2.0));
      [0.35, 0.95, 1.55].forEach((y, r) => { g.add(at(box(2.1, 0.04, 0.46, dark), 0.6, y, -1.95)); for (let i = 0; i < 6; i++) g.add(at(box(0.26, 0.2, 0.3, mat([0x2a6edb, 0xd9a400, 0x6c757d, 0x22aa55, 0xc0392b, 0x8e44ad][(i + r) % 6])), -0.2 + i * 0.33, y + 0.12, -1.9)); });
      this.hit(g, m.id, 'build', 1.4, 0.6, 1.0, -1.6, 'Parts shelf: open the build planner');
      this.label(g, 'Parts shelf', 'eyes, cylinders, gates, droppers', 0.6, 2.2, -1.9);
      this.block(g, -0.5, 1.7, -2.3, -1.7);
      this.titleLabel(g, 'CELL 7', 'Build bay', 0, 2.9, -1.2);
      this.block(g, -3.45, 3.3, -0.62, 0.62); this.block(g, -3.45, -2.95, -1.45, -0.5); this.block(g, 3.2, 4.0, -0.5, 0.5);
      // Your parts live in their own group, rebuilt when the layout changes
      let dyn = null, rev = -1, view = {};
      const clear = () => {
        if (!dyn) return;
        g.remove(dyn);
        this.labels = this.labels.filter(l => l.parent !== dyn);
        this.clickables = this.clickables.filter(c => c.parent !== dyn);
        this.obstacles = this.obstacles.filter(o => !view.obs.includes(o));
      };
      const rebuild = () => {
        clear(); dyn = new THREE.Group(); g.add(dyn); const ob0 = this.obstacles.length;
        const L = m.layout, W = L.wires, addr = (uid, k) => W[uid + '.' + k] || 'not wired';
        view = { pe: [], mech: [], obs: [] };
        for (const p of L.parts) {
          if (p.type === 'pe') { const x = slotX(p.slot); view.pe.push({ x, v: this.photoEye(dyn, x, 1.04, addr(p.uid, 'sig'), 'PE' + p.n) }); }
          if (p.type === 'pusher') {
            const x = slotX(p.slot), body = cyl(0.06, 0.06, 0.5, mat(0xb9c2c9, { metalness: 0.6 })); body.rotation.x = Math.PI / 2; dyn.add(at(body, x, 1.02, 0.85));
            dyn.add(at(box(0.08, 0.86, 0.08, steel), x, 0.43, 0.85));
            const rod = new THREE.Group(); dyn.add(rod); const r = cyl(0.015, 0.015, 0.9, mat(0xdddddd, { metalness: 0.8 })); r.rotation.x = Math.PI / 2; rod.add(at(r, 0, 0, 0.45)); rod.add(at(box(0.3, 0.22, 0.03, mat(0xd9a400)), 0, 0, 0));
            const chute = box(0.6, 0.04, 0.7, mat(0x9aa4ad, { metalness: 0.5 })); chute.rotation.x = -0.35; dyn.add(at(chute, x, 0.62, -0.85));
            this.label(dyn, 'PUSH' + p.n + ' pusher', addr(p.uid, 'sol'), x, 1.6, 0.9);
            view.mech.push({ uid: p.uid, upd: pos => rod.position.set(x, 1.02, 0.6 - pos * 0.98) });
          }
          if (p.type === 'gate') {
            const x = slotX(p.slot) + B7.GATE_OFF, plate = box(0.03, 0.22, 0.72, mat(0xd42020)); dyn.add(plate);
            dyn.add(at(box(0.1, 0.5, 0.1, mat(0xb9c2c9, { metalness: 0.6 })), x, 0.5, 0.52));
            this.label(dyn, 'GATE' + p.n + ' stop gate', addr(p.uid, 'sol'), x, 1.5, 0.55);
            view.mech.push({ uid: p.uid, upd: pos => plate.position.set(x, 0.8 + pos * 0.2, 0) });
          }
          if (p.type === 'dropper') {
            const x = slotX(p.slot);
            dyn.add(at(box(0.06, 2.1, 0.06, steel), x, 1.05, -0.62)); dyn.add(at(box(0.06, 0.06, 0.62, steel), x, 2.05, -0.31));
            const hop = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.07, 0.4, 16, 1, true), mat(0x6c757d, { metalness: 0.4, side: THREE.DoubleSide })); dyn.add(at(hop, x, 1.85, 0));
            this.label(dyn, 'DROP' + p.n + ' dropper', addr(p.uid, 'sol'), x, 2.35, 0);
            view.mech.push({ uid: p.uid, upd: () => {} });
          }
          if (p.type === 'pbs') view.btn = this.pushbuttons(dyn, m, -1.4, 1.25, `START ${addr('pbs', 'start')}, STOP ${addr('pbs', 'stop')}`, true);
          if (p.type === 'stack') view.stack = this.stackLight(dyn, 3.45, -0.8, [0x22dd55, 0xffaa00, 0xff2a2a], ['g', 'a', 'r'].map(k => W['stack.' + k]).filter(Boolean).join(', ') || 'not wired');
        }
        view.obs = this.obstacles.slice(ob0);
        view.items = new Map(); view.parts = [];
        rev = m.layoutRev;
      };
      const boxMats = [0, 1, 2].map(i => new THREE.MeshStandardMaterial({ map: boxTexture(false), color: new THREE.Color().setHSL(0.09, 0.35, 0.62 + i * 0.06), roughness: 0.85 }));
      const boxGeo = new THREE.BoxGeometry(0.39, 0.32, 0.4), toteGeo = new THREE.BoxGeometry(0.59, 0.24, 0.46), toteMat = mat(0x2a6edb, { roughness: 0.5 });
      const fillGeo = new THREE.BoxGeometry(0.5, 1, 0.38), fillMat = mat(0x9aa4ad, { metalness: 0.6 }), partGeo = new THREE.BoxGeometry(0.06, 0.06, 0.06);
      return {
        m, g,
        update: (dt, t) => {
          if (rev !== m.layoutRev) rebuild();
          const cell = m.sim, plc = m.plc;
          fr.tex.offset.x = -cell.beltPos / (fr.len / Math.round(6.4 * 2));
          fr.rollers.forEach(r => r.rotation.y = -cell.beltPos / 0.07);
          fan.rotation.z = -cell.beltPos * 40;
          // Items
          const seen = new Set();
          for (const b of cell.items) {
            let o = view.items.get(b.id);
            if (!o) {
              if (b.kind === 'tote') { o = new THREE.Mesh(toteGeo, toteMat); const f = new THREE.Mesh(fillGeo, fillMat); f.name = 'fill'; o.add(f); }
              else o = new THREE.Mesh(boxGeo, boxMats[b.id % 3]);
              o.castShadow = o.receiveShadow = true; dyn.add(o); view.items.set(b.id, o);
            }
            const h = b.kind === 'tote' ? 0.12 : 0.16;
            o.position.set(b.x, 0.915 + h + b.y, b.z || 0); o.rotation.y = b.rot || 0;
            if (b.kind === 'tote') { const f = o.getObjectByName('fill'), k = Math.min(1, b.parts / 10); f.visible = k > 0; f.scale.y = Math.max(0.01, 0.2 * k); f.position.y = -0.1 + 0.1 * k; }
            seen.add(b.id);
          }
          for (const [id, o] of view.items) if (!seen.has(id)) { dyn.remove(o); view.items.delete(id); }
          // Falling parts
          while (view.parts.length < cell.parts.length) { const q = new THREE.Mesh(partGeo, fillMat); dyn.add(q); view.parts.push(q); }
          view.parts.forEach((q, i) => { const p = cell.parts[i]; q.visible = !!p; if (p) { const k = Math.min(1, p.t / B7.DROP_FALL); q.position.set(p.x, 1.65 - k * k * 0.55, 0); } });
          for (const pe of view.pe) pe.v.update(cell.peOn(pe.x) ? 0.2 : null);
          for (const mm of view.mech) { const s = cell.mech[mm.uid]; if (s) mm.upd(s.pos); }
          if (view.stack) view.stack.update(cell.lights);
          if (view.btn) { view.btn.start.position.z = 1.25 + (cell.startHeld ? 0.075 : 0.1); view.btn.stop.position.z = 1.25 + (cell.stopHeld ? 0.075 : 0.1); }
          lo.update();
          this.panelLeds(cab, plc, t, cell.running());
        }
      };
    }

    // ---------- The player: a maintenance tech (third-person view) ----------
    // The PLC technician model (technician.js): hard hat, safety glasses, hi-vis vest, laptop on his arm, meter on his belt
    buildTech() {
      const g = new THREE.Group(); this.scene.add(g);
      const P = root.PLCF || {};
      const man = P.buildTechnician(THREE, { screenMap: P.ladderScreen ? P.ladderScreen(THREE) : null });
      man.root.rotation.y = Math.PI; // he is modelled facing +z; the game's forward (yaw 0) is -z
      g.add(man.root);
      return { g, man, face: 0, cycle: 0, t: 0, stride: 1, still: 1, mode: 'idle', wave: 0 };
    }
    // a short wave (a closed work order); only while standing still
    cheer() { if (this.tech) this.tech.wave = 2 * this.tech.man.clips.wave; }
    poseTech(dt, moved, run) {
      const T = this.tech, man = T.man;
      T.still = moved > 1e-4 ? 0 : T.still + dt; // a frame or two without movement is still walking
      const walking = T.still < 0.12;
      // one walk cycle covers about 1.7 m of floor; a run takes longer, faster strides
      T.cycle += moved / (run ? 2.3 : 1.7);
      T.stride += ((run ? 1.35 : 1) - T.stride) * Math.min(1, dt * 6);
      if (T.wave > 0) T.wave -= dt;
      const busy = this.cb && this.cb.busy ? this.cb.busy() : false; // at the laptop or the meter
      const mode = walking ? 'walk' : T.wave > 0 ? 'wave' : busy ? 'troubleshoot' : 'idle';
      if (mode !== T.mode) { T.mode = mode; T.t = 0; }
      T.t += dt;
      man.play(mode, mode === 'walk' ? T.cycle * man.clips.walk : T.t, mode === 'walk' ? T.stride : 1, dt, walking ? 0.2 : 0.3);
    }
    setThird(on) { this.third = !!on; try { localStorage.setItem('plcfactory.view', on ? 'third' : 'first'); } catch (e) { /* ignore */ } }
    animTech(dt, moved, run) {
      const T = this.tech, p = this.player;
      T.g.position.set(p.x, 0, p.z);
      // face the way he walks; when standing, turn with the camera
      const want = moved > 1e-4 ? this.moveYaw : p.yaw;
      let d = want - T.face; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      T.face += d * Math.min(1, dt * (moved > 1e-4 ? 10 : 4)); T.g.rotation.y = T.face;
      if (this.third) this.poseTech(dt, moved, run); // (in first person he is not drawn)
    }
    setMode(mode) {
      this.mode = mode;
      if (mode === 'orbit') {
        const nm = this.nearest(); this.cellIdx = Math.max(0, this.machines.indexOf(nm));
        this.goal = this.views.length ? this.cellGoal(this.cellIdx) : this.hallGoal ? this.hallGoal() : null;
        this.orbit.target.set(this.player.x, EYE, this.player.z); this.orbit.radius = 3; this.orbit.theta = this.player.yaw; this.orbit.phi = 1.3;
        if (document.pointerLockElement) document.exitPointerLock();
      }
      this.focus = null;
    }
    cellGoal(i) { const v = this.views[i], c = this.centre(v), back = Math.abs(v.g.rotation.y) > 3; return { theta: 0.25 + (back ? Math.PI : 0), phi: 0.95, radius: this.fitRadius(), target: new THREE.Vector3(c.x, 0.6, c.z) }; }
    stepCell(d) { if (this.mode !== 'orbit' || !this.views.length) return; this.cellIdx = (this.cellIdx + d + this.views.length) % this.views.length; this.goal = this.cellGoal(this.cellIdx); }
    // Which machine is the player (or the overview camera) nearest to
    nearest() {
      const p = this.mode === 'walk' ? this.player : { x: this.orbit.target.x, z: this.orbit.target.z };
      let best = null, bd = Infinity;
      for (const v of this.views) { const c = this.centre(v), d = this.plant ? Math.hypot(p.x - c.x, p.z - c.z) : Math.abs(p.x - c.x); if (d < bd) { bd = d; best = v.m; } }
      return best;
    }
    collides(x, z, r) {
      const B = this.bounds || (this.plant ? (root.PLCF.PACK ? root.PLCF.PACK.PLAN.bounds : [-8, 30, -4.6, 26]) : [-8, 63, -4.6, 7.5]), R = r === undefined ? RADIUS : r;
      if (x < B[0] || x > B[1] || z < B[2] || z > B[3]) return true;
      for (const [x0, x1, z0, z1] of this.obstacles) if (x > x0 - R && x < x1 + R && z > z0 - R && z < z1 + R) return true;
      return false;
    }

    bindInput() {
      const el = this.renderer.domElement, ray = new THREE.Raycaster(), ptr = new THREE.Vector2();
      const pointers = new Map(); let pressed = null, drag = null, pinch = 0, moved = 0;
      this.ray = ray;
      const pick = (e) => {
        const r = el.getBoundingClientRect();
        ptr.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
        ray.setFromCamera(ptr, this.camera);
        const hit = ray.intersectObjects(this.clickables, false)[0];
        if (!hit) return null;
        if (this.mode === 'walk' && hit.distance > REACH) return null;
        return hit.object;
      };
      const locked = () => document.pointerLockElement === el;
      el.style.touchAction = 'none';
      el.addEventListener('pointerdown', e => {
        if (this.mode === 'walk' && locked()) {
          if (this.focus) { pressed = this.focus; this.cb.press(pressed.userData.machine, pressed.userData.action, true); }
          return;
        }
        el.setPointerCapture(e.pointerId);
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const obj = pointers.size === 1 ? pick(e) : null;
        if (obj) { pressed = obj; this.cb.press(obj.userData.machine, obj.userData.action, true); return; }
        this.goal = null; moved = 0;
        if (pointers.size === 1) drag = { x: e.clientX, y: e.clientY, type: e.pointerType };
        if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); drag = null; }
      });
      el.addEventListener('pointermove', e => {
        if (this.mode === 'walk' && locked()) { this.look(e.movementX * 0.0022, e.movementY * 0.0022); return; }
        if (!pointers.has(e.pointerId)) { el.style.cursor = pick(e) ? 'pointer' : (this.mode === 'walk' ? 'crosshair' : 'grab'); return; }
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pointers.size === 2 && this.mode === 'orbit') {
          const [a, b] = [...pointers.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y);
          if (pinch) this.zoom(pinch / d); pinch = d; return;
        }
        if (drag) {
          const dx = e.clientX - drag.x, dy = e.clientY - drag.y; moved += Math.abs(dx) + Math.abs(dy);
          if (this.mode === 'walk') this.look(dx * 0.005, dy * 0.005);
          else { const o = this.orbit; o.theta -= dx * 0.006; o.phi = Math.min(1.45, Math.max(0.25, o.phi - dy * 0.005)); }
          drag.x = e.clientX; drag.y = e.clientY;
        }
      });
      const up = e => {
        if (pressed) { this.cb.press(pressed.userData.machine, pressed.userData.action, false); pressed = null; }
        if (!pointers.has(e.pointerId)) return;
        const wasMouseClick = drag && drag.type === 'mouse' && moved < 6;
        pointers.delete(e.pointerId);
        if (pointers.size < 2) pinch = 0;
        if (!pointers.size) drag = null;
        if (wasMouseClick && this.mode === 'walk' && !locked() && el.requestPointerLock) {
          try { const p = el.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (er) { /* pointer lock refused: drag to look still works */ }
        }
      };
      el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
      el.addEventListener('wheel', e => { e.preventDefault(); if (this.mode === 'orbit') { this.goal = null; this.zoom(Math.exp(e.deltaY * 0.0012)); } }, { passive: false });
    }
    look(dx, dy) { const p = this.player; p.yaw -= dx; p.pitch = Math.max(-1.3, Math.min(1.2, p.pitch - dy)); }
    zoom(f) { this.orbit.radius = Math.min(this.fac ? 60 : 30, Math.max(1.4, this.orbit.radius * f)); }
    pointerLocked() { return document.pointerLockElement === this.renderer.domElement; }

    update(dt, t, paused) {
      if (this.mode === 'walk') {
        const p = this.player, k = this.keys;
        if (!paused) {
          let fwd = (k.f - k.b) + (-this.joy.y), side = (k.r - k.l) + this.joy.x;
          const len = Math.hypot(fwd, side);
          if (len > 1) { fwd /= len; side /= len; }
          const sp = (k.run ? 3.4 : 1.9) * dt;
          const sx = Math.sin(p.yaw), cz = Math.cos(p.yaw);
          const dx = (-sx * fwd + cz * side) * sp, dz = (-cz * fwd - sx * side) * sp;
          const ox = p.x, oz = p.z;
          if (!this.collides(p.x + dx, p.z)) p.x += dx;
          if (!this.collides(p.x, p.z + dz)) p.z += dz;
          const mv = Math.hypot(p.x - ox, p.z - oz);
          if (mv > 1e-4) this.moveYaw = Math.atan2(-(p.x - ox), -(p.z - oz));
          this.animTech(dt, mv, k.run);
        }
        this.camera.rotation.set(p.pitch, p.yaw, 0);
        if (this.third) {
          // Follow camera: behind and a little over the right shoulder; pulled in so it never sits inside a machine
          const cp = Math.cos(p.pitch), fx = -Math.sin(p.yaw) * cp, fy = Math.sin(p.pitch), fz = -Math.cos(p.yaw) * cp;
          const rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw);
          let d = this.camDist;
          const pos = dd => [p.x - fx * dd + rx * 0.55, Math.max(0.35, EYE + 0.3 - fy * dd), p.z - fz * dd + rz * 0.55];
          while (d > 0.8) { const [cx, , cz] = pos(d); if (!this.collides(cx, cz, 0.12)) break; d -= 0.15; }
          // pull in at once (never inside a machine), ease back out so the view does not jump
          this.camD = this.camD === undefined || d < this.camD ? d : this.camD + (d - this.camD) * (1 - Math.exp(-dt * 3));
          this.camera.position.set(...pos(this.camD));
          this.tech.g.visible = true;
          if (++this.frameNo % 2 === 0) this.updateFade(this.camD);
        } else { this.camera.position.set(p.x, EYE, p.z); this.tech.g.visible = false; if (this.faded.size) this.clearFade(); }
        // What is the crosshair on? (reach is measured from the tech, not the camera)
        this.camera.updateMatrixWorld();
        this.ray.setFromCamera({ x: 0, y: 0 }, this.camera);
        const hit = this.ray.intersectObjects(this.clickables, false)[0];
        const reach = hit ? (this.third ? Math.hypot(hit.point.x - p.x, hit.point.y - EYE, hit.point.z - p.z) : hit.distance) : Infinity;
        this.focus = hit && reach < (this.third ? REACH + 0.6 : REACH) ? hit.object : null;
        // Third person: small buttons are hard to hit from behind the tech, so snap to the nearest one close to the crosshair
        if (!this.focus && this.third) {
          const v = this.tmpV || (this.tmpV = new THREE.Vector3()); let best = 0.13;
          for (const c of this.clickables) {
            c.getWorldPosition(v);
            if (Math.hypot(v.x - p.x, v.y - EYE, v.z - p.z) > REACH + 0.4) continue;
            v.project(this.camera); if (v.z > 1) continue;
            const d = Math.hypot(v.x * this.camera.aspect, v.y); if (d < best) { best = d; this.focus = c; }
          }
        }
      } else {
        const o = this.orbit;
        if (this.goal) {
          const k = 1 - Math.pow(0.002, dt), g = this.goal;
          let dth = g.theta - o.theta; while (dth > Math.PI) dth -= 2 * Math.PI; while (dth < -Math.PI) dth += 2 * Math.PI;
          o.theta += dth * k; o.phi += (g.phi - o.phi) * k; o.radius += (g.radius - o.radius) * k; o.target.lerp(g.target, k);
          if (Math.abs(dth) < 1e-3 && Math.abs(g.radius - o.radius) < 1e-3) this.goal = null;
        }
        this.camera.position.set(
          o.target.x + o.radius * Math.sin(o.phi) * Math.sin(o.theta),
          o.target.y + o.radius * Math.cos(o.phi),
          o.target.z + o.radius * Math.sin(o.phi) * Math.cos(o.theta));
        this.camera.lookAt(o.target);
        this.tech.g.visible = true; this.tech.g.position.set(this.player.x, 0, this.player.z);
        if (!paused) this.poseTech(dt, 0, false);
        if (this.faded.size) this.clearFade();
      }
      for (const v of this.views) v.update(dt, t);
      for (const p of this.pbs) { const c = p.m.sim || {}; p.btn.reset.position.z = p.z + (c.resetHeld ? 0.075 : 0.1); p.btn.estop.position.z = p.z + (c.estop ? 0.05 : 0.075); }
      this.updateDoors(dt);
      this.updateLabels(dt);
      if ((this.fac || this.site) && this.facUpdate) this.facUpdate(dt, t);
      this.renderer.render(this.scene, this.camera);
    }

    // ---------- Part 1: a cleaner view ----------
    // Panel doors stay shut until you walk up to them (or open that panel, or zoom the overview in on it)
    updateDoors(dt) {
      const C = root.PLCF.cabinet, openId = C && C.isOpen() && C.which ? C.which() : null, p = this.player, o = this.orbit, k = 1 - Math.exp(-dt * 5);
      for (const d of this.doors) {
        if (!d.wp) { d.cab.updateWorldMatrix(true, false); d.wp = d.cab.localToWorld(new THREE.Vector3(0, 0, 0.7)); }
        const near = this.mode === 'walk' ? Math.hypot(d.wp.x - p.x, d.wp.z - p.z) < 1.8 : o.radius < 6 && Math.hypot(d.wp.x - o.target.x, d.wp.z - o.target.z) < 2.5;
        const want = near || openId === d.id ? 1 : 0;
        if (d.k === want) continue;
        d.k += (want - d.k) * k; if (Math.abs(want - d.k) < 0.002) d.k = want;
        d.door.rotation.y = d.sign * 2.2 * d.k;
      }
    }
    // 'near': machine names (within 16 m on foot), plus up to three tags beside your tech closest to the crosshair,
    // and always the tag of what you are aiming at. Overview: names, plus tags around the target when zoomed in.
    updateLabels(dt) {
      const M = this.labelMode, cam = this.camera, walk = this.mode === 'walk', p = this.player, o = this.orbit;
      const sp = this.tmpL || (this.tmpL = new THREE.Vector3()), fp = this.tmpM || (this.tmpM = new THREE.Vector3());
      // labels never move once built, so their world positions are worked out once
      const W = l => l.userData.wp || (l.userData.wp = l.getWorldPosition(new THREE.Vector3()));
      const pick = new Set();
      if (M === 'near') {
        if (walk) {
          const cand = []; let fl = null, fd = 1.3;
          if (this.focus) this.focus.getWorldPosition(fp);
          for (const l of this.labels) {
            if (l.userData.title) continue;
            const w = W(l);
            if (this.focus) { const dd = Math.hypot(w.x - fp.x, w.z - fp.z); if (dd < fd) { fd = dd; fl = l; } }
            if (Math.hypot(w.x - p.x, w.z - p.z) > 3.6) continue;
            sp.copy(w).project(cam); if (sp.z > 1 || Math.abs(sp.x) > 0.95 || Math.abs(sp.y) > 0.95) continue;
            cand.push([Math.hypot(sp.x * cam.aspect, sp.y), l]);
          }
          cand.sort((a, b) => a[0] - b[0]);
          for (let i = 0; i < Math.min(3, cand.length); i++) if (cand[i][0] < 0.75) pick.add(cand[i][1]);
          if (fl) pick.add(fl);
        } else if (o.radius < 7) {
          for (const l of this.labels) { if (l.userData.title) continue; const w = W(l); if (Math.hypot(w.x - o.target.x, w.z - o.target.z) < 3) pick.add(l); }
        }
      }
      const k = Math.min(1, dt * 8);
      for (const l of this.labels) {
        const w = W(l);
        const want = M === 'all' ? 1 : M === 'off' ? 0 : l.userData.title ? (!walk || Math.hypot(w.x - p.x, w.z - p.z) < 16 ? 1 : 0) : pick.has(l) ? 1 : 0;
        const mm = l.material; if (mm.opacity !== want) { mm.opacity += (want - mm.opacity) * k; if (Math.abs(want - mm.opacity) < 0.02) mm.opacity = want; }
        l.visible = mm.opacity > 0;
        if (l.visible) { const dd = cam.position.distanceTo(w), f = Math.min(1, dd / 9); l.scale.copy(l.userData.base).multiplyScalar(Math.max(0.12, f) * (walk ? 1.2 : 1.6) * (this.fac && !walk ? Math.max(1, dd / 18) : 1)); } // (your factory's overview is further out)
      }
    }
    // Third person: anything between the camera and your tech turns see-through (a panel or desk as one piece);
    // the tech too when the camera has to come in very close.
    updateFade(camD) {
      const F = this.faded, now = this.frameNo, p = this.player, cam = this.camera.position;
      const fr = this.fadeRay || (this.fadeRay = new THREE.Raycaster()); fr.camera = this.camera;
      const roots = this.fadeRoots.slice();
      for (const v of this.views) { const c = v.c || (v.c = this.centre(v)); if (Math.hypot(c.x - p.x, c.z - p.z) < 9) roots.push(v.g); }
      const tgt = this.tmpF || (this.tmpF = new THREE.Vector3()), dir = this.tmpG || (this.tmpG = new THREE.Vector3());
      for (const y of [1.72, 1.15]) {
        tgt.set(p.x, y, p.z); dir.subVectors(tgt, cam); const L = dir.length(); if (L < 0.5) continue;
        fr.set(cam, dir.multiplyScalar(1 / L)); fr.far = L - 0.3;
        for (const h of fr.intersectObjects(roots, true)) {
          const ob = h.object; if (!ob.isMesh || ob.userData.action || ob.userData.noFade) continue;
          const u = this.fadeUnit(ob); if (!u) continue;
          if (!F.has(u)) this.setFaded(u, true);
          F.set(u, now);
        }
      }
      if (camD < 1.25) { if (!F.has(this.tech.g)) this.setFaded(this.tech.g, true); F.set(this.tech.g, now); }
      for (const [u, last] of F) if (now - last > 10) { this.setFaded(u, false); F.delete(u); }
    }
    fadeUnit(ob) {
      for (let a = ob.parent; a; a = a.parent) if (a.userData.fadeUnit) return a;
      const gm = ob.geometry; if (!gm.boundingSphere) gm.computeBoundingSphere();
      return gm.boundingSphere.radius * Math.max(ob.scale.x, ob.scale.y, ob.scale.z) > 0.15 ? ob : null; // small parts (buttons, lamps, sensors) never fade
    }
    setFaded(u, on) {
      u.traverse(ob => {
        if (!ob.isMesh || ob.userData.action) return;
        if (on && !ob.userData.fadeOrig) { const m0 = ob.material; ob.userData.fadeOrig = m0; ob.material = Array.isArray(m0) ? m0.map(x => this.fadeMat(x)) : this.fadeMat(m0); }
        if (!on && ob.userData.fadeOrig) { ob.material = ob.userData.fadeOrig; ob.userData.fadeOrig = null; }
      });
    }
    fadeMat(m0) {
      let f = this.fadeMats.get(m0);
      if (!f) { f = m0.clone(); f.transparent = true; f.opacity = (m0.opacity === undefined ? 1 : m0.opacity) * 0.22; f.depthWrite = false; this.fadeMats.set(m0, f); }
      else if (f.color && m0.color) f.color.copy(m0.color); // keep lamp and LED colours current
      return f;
    }
    clearFade() { for (const u of this.faded.keys()) this.setFaded(u, false); this.faded.clear(); }
  }

  // The building blocks, for the parts of the 3D world that live in their own files (factoryhall.js)
  const kit = { THREE, EYE, REACH, RADIUS, at, mat, box, cyl, led, roundRect, labelSprite, signTexture, tagTexture, warnTexture, hmiTexture };
  root.PLCF = Object.assign(root.PLCF || {}, { Scene3D, sceneKit: kit });
})(window);
