/* PLC Factory - the player's character: a low-poly PLC technician (hard hat, safety glasses, hi-vis vest,
 * laptop on his arm with an Ethernet lead, tool pouch and a multimeter on his belt).
 * Built from the "PLC technician" model (technician.js, made for three.js r160+) and ported to the game's r128:
 *  - CapsuleGeometry (three.js r139+) is made here with LatheGeometry, the same way three.js builds it.
 *  - r128 takes material colours as linear, so the model's colours are converted from sRGB to look as designed.
 *  - update() takes an optional stride (1 = walk, more for a run) and play() blends from one move to the next.
 * Usage: const tech = PLCF.buildTechnician(THREE, opts); scene.add(tech.root);
 *        each frame: tech.play('walk', seconds, stride, dt);   // 'idle' | 'walk' | 'troubleshoot' | 'wave'
 * Units are metres; he stands about 1.85 m tall in the hard hat and faces +Z. DOM-free apart from ladderScreen().
 */
(function (root) {
  'use strict';
  const CLIPS = { idle: 4, walk: 1, troubleshoot: 2, wave: 1.2 }; // loop length in seconds

  // three.js CapsuleGeometry is a lathe of two quarter circles joined by a straight side
  function capsule(THREE, r, l, capSeg, radSeg) {
    if (THREE.CapsuleGeometry) return new THREE.CapsuleGeometry(r, l, capSeg, radSeg);
    const path = new THREE.Path();
    path.absarc(0, -l / 2, r, Math.PI * 1.5, 0);
    path.absarc(0, l / 2, r, 0, Math.PI * 0.5);
    return new THREE.LatheGeometry(path.getPoints(capSeg), radSeg);
  }
  const linear = THREE => !THREE.ColorManagement; // r128: no colour management, colours are used as they are

  function buildTechnician(THREE, opts) {
    opts = opts || {};
    const C = Object.assign({
      hat: 0xf3f1ea, vest: 0xc9f227, shirt: 0x24344d, pants: 0x4a5260,
      skin: 0xc58a66, boots: 0x2a241f, belt: 0x6e4626
    }, opts.colors || {});
    const lin = opts.linear === undefined ? linear(THREE) : !!opts.linear;
    const col = c => { const k = new THREE.Color(c); return lin && k.convertSRGBToLinear ? k.convertSRGBToLinear() : k; };
    const std = (color, o) => {
      const p = Object.assign({ roughness: 0.78, metalness: 0, flatShading: true }, o || {});
      p.color = col(color); if (p.emissive !== undefined) p.emissive = col(p.emissive);
      return new THREE.MeshStandardMaterial(p);
    };
    const m = {
      hat: std(C.hat, { roughness: 0.35, side: THREE.DoubleSide }),
      vest: std(C.vest, { roughness: 0.65 }),
      reflect: std(0xdfe3e8, { roughness: 0.2, metalness: 0.7, side: THREE.DoubleSide }),
      shirt: std(C.shirt), pants: std(C.pants), skin: std(C.skin),
      boots: std(C.boots, { roughness: 0.5 }), belt: std(C.belt), hair: std(0x2a211b),
      lens: std(0x1d2a33, { roughness: 0.08, metalness: 0.4 }), dark: std(0x17191c, { roughness: 0.5 }),
      meter: std(0xf0b400), metal: std(0xaab2ba, { metalness: 0.85, roughness: 0.3 }),
      red: std(0xc23b2b), blue: std(0x2b6fd6), white: std(0xf4f4f4), lcd: std(0x9fb08c, { roughness: 0.3 }),
      laptop: std(0x6b7178, { roughness: 0.4, metalness: 0.5 }), keys: std(0x15171a),
      screen: opts.screenMap
        ? new THREE.MeshBasicMaterial({ map: opts.screenMap })
        : std(0x0b2416, { emissive: 0x0f4a26, emissiveIntensity: 1 })
    };
    m.hat.name = 'HardHat'; m.vest.name = 'HiVis';
    const setColor = (which, c) => { if (m[which]) m[which].color.copy(col(c)); };

    const add = (parent, geo, mt, x, y, z) => {
      const k = new THREE.Mesh(geo, mt);
      k.position.set(x || 0, y || 0, z || 0); k.castShadow = true; k.receiveShadow = true;
      parent.add(k); return k;
    };
    const grp = (parent, name, x, y, z) => {
      const g = new THREE.Group(); g.name = name; g.position.set(x || 0, y || 0, z || 0); parent.add(g); return g;
    };
    const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
    const Cap = (r, l) => capsule(THREE, r, l, 3, 8);
    const Cyl = (rt, rb, h, s, open) => new THREE.CylinderGeometry(rt, rb, h, s || 10, 1, !!open);
    const Ico = (r, d) => new THREE.IcosahedronGeometry(r, d === undefined ? 1 : d);

    const rootG = new THREE.Group(); rootG.name = 'PLC_Technician';
    const hips = grp(rootG, 'Hips', 0, 0.95, 0);
    add(hips, B(0.34, 0.16, 0.21), m.pants, 0, 0.02, 0);

    // Legs: the character's left is +X
    const leg = {};
    for (const s of [1, -1]) {
      const side = s > 0 ? 'L' : 'R';
      const thigh = grp(hips, 'Thigh_' + side, s * 0.095, -0.03, 0);
      add(thigh, Cap(0.08, 0.31), m.pants, 0, -0.22, 0);
      const shin = grp(thigh, 'Shin_' + side, 0, -0.42, 0);
      add(shin, Cap(0.066, 0.3), m.pants, 0, -0.18, 0);
      add(shin, Cyl(0.072, 0.074, 0.07), m.pants, 0, -0.33, 0);
      const foot = grp(shin, 'Foot_' + side, 0, -0.39, 0);
      add(foot, B(0.13, 0.1, 0.27), m.boots, 0, -0.045, 0.045);
      add(foot, B(0.125, 0.07, 0.07), m.boots, 0, -0.06, 0.17);
      add(foot, B(0.14, 0.03, 0.3), m.dark, 0, -0.095, 0.05);
      add(foot, B(0.1, 0.012, 0.11), m.belt, 0, 0.007, 0.07); // laces
      leg[side] = { thigh, shin, foot };
    }

    // Torso, vest
    const spine = grp(hips, 'Spine', 0, 0.08, 0);
    add(spine, Cyl(0.215, 0.175, 0.5, 8), m.shirt, 0, 0.25, 0).scale.z = 0.62;
    add(spine, Cyl(0.222, 0.183, 0.44, 8), m.vest, 0, 0.23, 0).scale.z = 0.66;
    add(spine, Cyl(0.198, 0.196, 0.035, 8, true), m.reflect, 0, 0.12, 0).scale.z = 0.67;
    add(spine, Cyl(0.214, 0.212, 0.035, 8, true), m.reflect, 0, 0.3, 0).scale.z = 0.67;
    for (const s of [1, -1]) {
      add(spine, B(0.035, 0.2, 0.008), m.reflect, s * 0.105, 0.36, 0.142);
      add(spine, B(0.035, 0.2, 0.008), m.reflect, s * 0.105, 0.36, -0.142);
    }
    add(spine, B(0.05, 0.07, 0.01), m.white, 0.05, 0.37, 0.146);           // ID badge
    add(spine, B(0.05, 0.015, 0.011), m.blue, 0.05, 0.39, 0.147);
    add(spine, B(0.018, 0.11, 0.03), m.dark, -0.05, 0.39, 0.142);           // radio on vest
    add(spine, B(0.006, 0.06, 0.006), m.dark, -0.045, 0.47, 0.142);
    add(spine, Cyl(0.075, 0.09, 0.05), m.shirt, 0, 0.5, 0);                 // collar
    add(spine, Cyl(0.055, 0.06, 0.09), m.skin, 0, 0.54, 0);                 // neck

    // Head
    const head = grp(spine, 'Head', 0, 0.6, 0);
    add(head, Ico(0.112, 2), m.skin, 0, 0.1, 0).scale.set(0.92, 1.08, 1);
    add(head, Ico(0.108, 1), m.hair, 0, 0.13, -0.045).scale.set(0.92, 0.85, 0.85);
    add(head, B(0.026, 0.042, 0.03), m.skin, 0, 0.085, 0.108);              // nose
    for (const s of [1, -1]) add(head, Ico(0.026, 0), m.skin, s * 0.103, 0.1, 0);
    add(head, B(0.04, 0.008, 0.01), m.dark, 0, 0.035, 0.1);                 // mouth
    add(head, B(0.17, 0.045, 0.016), m.lens, 0, 0.118, 0.098);              // safety glasses
    add(head, B(0.18, 0.012, 0.02), m.dark, 0, 0.142, 0.098);
    for (const s of [1, -1]) add(head, B(0.006, 0.012, 0.1), m.dark, s * 0.09, 0.128, 0.05);
    const shell = add(head, new THREE.SphereGeometry(0.128, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2), m.hat, 0, 0.15, 0);
    shell.scale.set(1, 0.82, 1.08);
    add(head, Cyl(0.14, 0.142, 0.012, 16), m.hat, 0, 0.152, 0.022).scale.z = 1.15;
    add(head, B(0.035, 0.03, 0.24), m.hat, 0, 0.245, 0);
    add(head, B(0.05, 0.035, 0.004), m.blue, 0.118, 0.2, 0.02).rotation.y = Math.PI / 2; // hat sticker

    // Arms
    const arm = {};
    for (const s of [1, -1]) {
      const side = s > 0 ? 'L' : 'R';
      const upper = grp(spine, 'UpperArm_' + side, s * 0.25, 0.45, 0);
      add(upper, Ico(0.07, 1), m.vest, 0, 0, 0);
      add(upper, Cap(0.056, 0.19), m.shirt, 0, -0.15, 0);
      const fore = grp(upper, 'Forearm_' + side, 0, -0.29, 0);
      add(fore, Cyl(0.06, 0.057, 0.06), m.shirt, 0, -0.01, 0);            // rolled sleeve
      add(fore, Cap(0.045, 0.17), m.skin, 0, -0.13, 0);
      add(fore, Cyl(0.05, 0.05, 0.03), m.dark, 0, -0.2, 0);                // watch
      const hand = grp(fore, 'Hand_' + side, 0, -0.26, 0);
      add(hand, Ico(0.05, 1), m.skin, 0, -0.02, 0).scale.set(0.8, 1.15, 0.6);
      arm[side] = { upper, fore, hand };
    }

    // Laptop carried on the left forearm, with an Ethernet lead to the PLC
    const lap = grp(arm.L.hand, 'Laptop', -0.08, 0.08, 0.055);
    add(lap, B(0.34, 0.24, 0.022), m.laptop, 0, 0, 0);
    add(lap, B(0.3, 0.12, 0.004), m.keys, 0, -0.03, 0.012);
    add(lap, B(0.1, 0.06, 0.003), m.keys, 0, 0.07, 0.012);
    const lid = grp(lap, 'LaptopLid', 0, -0.12, 0.011);
    lid.rotation.x = 0.3;
    add(lid, B(0.34, 0.012, 0.23), m.laptop, 0, 0, 0.115);
    add(lid, Cyl(0.03, 0.03, 0.003, 16), m.meter, 0, -0.0065, 0.13);       // sticker on lid
    const scr = add(lid, new THREE.PlaneGeometry(0.31, 0.2), m.screen, 0, 0.0065, 0.118);
    scr.rotation.set(-Math.PI / 2, 0, Math.PI);
    scr.castShadow = false;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.17, 0.02, 0), new THREE.Vector3(0.23, 0.04, -0.08),
      new THREE.Vector3(0.24, 0.07, -0.3), new THREE.Vector3(0.17, 0.1, -0.42)
    ]);
    add(lap, new THREE.TubeGeometry(curve, 24, 0.005, 5), m.blue);
    add(lap, B(0.02, 0.016, 0.03), m.white, 0.17, 0.1, -0.44);

    // Tool belt: pouch with drivers on the right, multimeter on the left
    add(hips, Cyl(0.205, 0.2, 0.07, 10), m.belt, 0, 0.06, 0).scale.z = 0.68;
    add(hips, B(0.06, 0.045, 0.02), m.metal, 0, 0.06, 0.142);
    const pouch = grp(hips, 'Pouch', -0.19, -0.02, 0.03);
    pouch.rotation.y = -0.5;
    add(pouch, B(0.11, 0.14, 0.07), m.belt, 0, 0, 0);
    add(pouch, B(0.112, 0.04, 0.072), m.dark, 0, 0.05, 0);
    add(pouch, Cyl(0.012, 0.013, 0.08), m.red, -0.03, 0.1, 0.01);
    add(pouch, Cyl(0.012, 0.013, 0.07), m.meter, 0.0, 0.095, -0.01);
    add(pouch, Cyl(0.01, 0.012, 0.09), m.blue, 0.03, 0.105, 0.01);
    const meter = grp(hips, 'Multimeter', 0.2, -0.03, 0.04);
    meter.rotation.y = 0.55;
    add(meter, B(0.08, 0.14, 0.04), m.meter, 0, 0, 0);
    add(meter, B(0.055, 0.03, 0.004), m.lcd, 0, 0.035, 0.021);
    add(meter, Cyl(0.018, 0.018, 0.006, 12), m.dark, 0, -0.015, 0.022).rotation.x = Math.PI / 2;
    add(meter, Cyl(0.004, 0.004, 0.09), m.red, 0.02, -0.11, 0.0);
    add(meter, Cyl(0.004, 0.004, 0.08), m.dark, -0.02, -0.1, 0.0);

    // Animation
    const pivots = [hips, spine, head, lap, lid, pouch, meter];
    for (const k of ['L', 'R']) pivots.push(leg[k].thigh, leg[k].shin, leg[k].foot, arm[k].upper, arm[k].fore, arm[k].hand);

    function rest() {
      for (const g of pivots) g.rotation.set(0, 0, 0);
      hips.position.y = 0.95;
      lid.rotation.x = 0.3; pouch.rotation.y = -0.5; meter.rotation.y = 0.55;
      arm.L.upper.rotation.set(-0.25, 0, 0.12);
      arm.L.fore.rotation.set(-1.35, 0, 0);
      arm.L.hand.rotation.set(0, 0, 0);
      arm.R.upper.rotation.set(0.04, 0, -0.1);
      arm.R.fore.rotation.set(-0.15, 0, 0);
    }

    // stride: 1 is his walk; more makes longer, faster strides (a run); less shortens them
    function update(mode, time, stride) {
      rest();
      const a = stride === undefined ? 1 : stride;
      const len = CLIPS[mode] || 1;
      const p = ((time % len) / len) * Math.PI * 2;
      const s = Math.sin(p), c = Math.cos(p);
      if (mode === 'walk') {
        leg.L.thigh.rotation.x = -0.5 * a * s;
        leg.R.thigh.rotation.x = 0.5 * a * s;
        leg.L.shin.rotation.x = 0.1 + 0.85 * a * Math.max(0, c);
        leg.R.shin.rotation.x = 0.1 + 0.85 * a * Math.max(0, -c);
        for (const k of ['L', 'R']) leg[k].foot.rotation.x = -(leg[k].thigh.rotation.x + leg[k].shin.rotation.x) * 0.7;
        hips.position.y = 0.94 + 0.02 * a * Math.cos(2 * p);
        spine.rotation.y = 0.07 * a * s;
        spine.rotation.x = 0.05 + 0.1 * Math.max(0, a - 1); // leans in a little more when running
        head.rotation.y = -0.07 * a * s;
        arm.R.upper.rotation.x = -0.45 * a * s + 0.05;
        arm.R.fore.rotation.x = -0.25 - 0.15 * a * Math.max(0, s);
        arm.L.upper.rotation.x += 0.04 * a * s;
      } else if (mode === 'troubleshoot') {
        spine.rotation.x = 0.07;
        head.rotation.set(0.42 + 0.03 * Math.sin(2 * p), 0.22, 0);
        arm.L.upper.rotation.set(-0.35, 0, 0.05);
        arm.L.fore.rotation.set(-1.25, 0, 0);
        arm.R.upper.rotation.set(-0.6, 0, 0.32);
        arm.R.fore.rotation.set(-1.05 + 0.07 * Math.sin(4 * p), 0, 0.15);
        arm.R.hand.rotation.x = -0.3;
        hips.position.y = 0.95 + 0.003 * s;
      } else if (mode === 'wave') {
        arm.R.upper.rotation.set(0, 0, -2.55);
        arm.R.fore.rotation.set(0, 0, -0.25 + 0.45 * s);
        head.rotation.set(-0.05, -0.12, 0.06 * s);
        spine.rotation.z = -0.04;
      } else { // idle
        spine.rotation.x = 0.02 * s;
        hips.position.y = 0.95 + 0.004 * s;
        head.rotation.y = 0.3 * Math.sin(p) * Math.max(0, Math.sin(p));
        head.rotation.x = 0.04 + 0.04 * Math.sin(2 * p);
        arm.R.upper.rotation.x += 0.03 * s;
        arm.R.upper.rotation.z += 0.02 * c;
        leg.L.thigh.rotation.z = 0.04; leg.R.thigh.rotation.z = -0.04;
      }
    }

    // The game's player: like update(), but a change of move blends over a moment instead of snapping
    const from = pivots.map(() => new THREE.Quaternion()), tq = new THREE.Quaternion();
    const blend = { mode: null, t: 1, dur: 1, y: 0.95 };
    function play(mode, time, stride, dt, fade) {
      if (mode !== blend.mode) {
        if (blend.mode !== null) { pivots.forEach((g, i) => from[i].copy(g.quaternion)); blend.y = hips.position.y; blend.t = 0; blend.dur = fade || 0.25; }
        blend.mode = mode;
      }
      update(mode, time, stride);
      if (blend.t < blend.dur) {
        blend.t += dt || 0;
        const u = Math.min(1, blend.t / blend.dur), w = u * u * (3 - 2 * u);
        pivots.forEach((g, i) => { tq.copy(g.quaternion); g.quaternion.slerpQuaternions(from[i], tq, w); });
        hips.position.y = blend.y + (hips.position.y - blend.y) * w;
      }
    }

    // Bake the procedural moves into standard AnimationClips (for GLB export / AnimationMixer, e.g. a move to another engine)
    function bakeClips(fps) {
      fps = fps || 30;
      const clips = [];
      for (const mode of Object.keys(CLIPS)) {
        const len = CLIPS[mode], n = Math.round(len * fps);
        const times = [], q = new Map(), hy = [];
        for (const g of pivots) q.set(g, []);
        for (let i = 0; i <= n; i++) {
          const t = (i / n) * len;
          update(mode, t === len ? 0 : t);
          times.push(t);
          for (const g of pivots) q.get(g).push(...g.quaternion.toArray());
          hy.push(hips.position.x, hips.position.y, hips.position.z);
        }
        const tracks = [new THREE.VectorKeyframeTrack('Hips.position', times, hy)];
        for (const g of pivots) tracks.push(new THREE.QuaternionKeyframeTrack(g.name + '.quaternion', times, q.get(g)));
        clips.push(new THREE.AnimationClip(mode[0].toUpperCase() + mode.slice(1), len, tracks));
      }
      update('idle', 0);
      return clips;
    }

    update('idle', 0);
    return { root: rootG, update, play, bakeClips, setColor, materials: m, clips: CLIPS };
  }

  // The laptop screen: Studio 5000 style ladder in green on black (a canvas texture, so this one needs a page)
  function ladderScreen(THREE) {
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 330;
    const g = cv.getContext('2d');
    g.fillStyle = '#0d1a14'; g.fillRect(0, 0, 512, 330);
    g.fillStyle = '#1e3a2c'; g.fillRect(0, 0, 512, 26);
    g.fillStyle = '#bfe8cf'; g.font = '600 15px monospace'; g.fillText('MainRoutine  -  RUN', 12, 18);
    g.strokeStyle = '#4fbf7a'; g.lineWidth = 4;
    g.beginPath(); g.moveTo(22, 40); g.lineTo(22, 318); g.moveTo(490, 40); g.lineTo(490, 318); g.stroke();
    const rungs = [['Start_PB', 'Stop_PB', 'Motor_Run'], ['Motor_Run', 'OL_Trip', 'Pump_Out'], ['Level_Hi', 'Auto', 'Valve_Open']];
    rungs.forEach((r, i) => {
      const y = 80 + i * 92, live = i !== 2;
      g.strokeStyle = live ? '#5fe08f' : '#3c5a48'; g.lineWidth = 3;
      g.beginPath(); g.moveTo(22, y); g.lineTo(100, y); g.moveTo(130, y); g.lineTo(220, y); g.moveTo(250, y); g.lineTo(380, y); g.moveTo(420, y); g.lineTo(490, y); g.stroke();
      g.beginPath(); for (const x of [100, 130, 220, 250]) { g.moveTo(x, y - 16); g.lineTo(x, y + 16); } g.stroke();
      g.beginPath(); g.arc(400, y, 18, 2.2, 4.1); g.moveTo(400 + 18 * Math.cos(-1), y + 18 * Math.sin(-1)); g.arc(400, y, 18, -1, 1); g.stroke();
      if (i === 0 || i === 1) { g.beginPath(); g.moveTo(222, y - 14); g.lineTo(248, y + 14); g.stroke(); }
      g.fillStyle = '#9fd4b4'; g.font = '13px monospace';
      g.fillText(r[0], 76, y - 24); g.fillText(r[1], 196, y - 24); g.fillText(r[2], 360, y - 26);
    });
    const tex = new THREE.CanvasTexture(cv);
    if (THREE.sRGBEncoding !== undefined && 'encoding' in tex) tex.encoding = THREE.sRGBEncoding; else if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  const api = { buildTechnician, ladderScreen, TECH_CLIPS: CLIPS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.PLCF = Object.assign(root.PLCF || {}, api);
})(typeof window !== 'undefined' ? window : globalThis);
