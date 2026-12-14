/* PLC Factory - sound. Everything is synthesized with Web Audio (no audio files).
 * Machine sounds follow what each cell is really doing, so you can troubleshoot by ear:
 * a jammed motor groans, a torn vacuum cup hisses, a valve clicks when it fires.
 * Volume settings are kept per device in localStorage 'plcfactory.sound'. */
(function (root) {
  'use strict';
  const P = root.PLCF;
  const KEY = 'plcfactory.sound';
  const DEF = { master: 0.8, machines: 0.8, radio: 0.8, mute: false };
  let set = Object.assign({}, DEF);
  try { Object.assign(set, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* defaults */ }

  let ctx = null, master = null, mBus = null, rBus = null, noiseBuf = null;
  const voices = new Map();

  function start() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = root.AudioContext || root.webkitAudioContext; if (!AC) return;
    ctx = new AC();
    master = ctx.createGain(); master.connect(ctx.destination);
    mBus = ctx.createGain(); mBus.connect(master);
    rBus = ctx.createGain(); rBus.connect(master);
    const n = ctx.sampleRate * 2; noiseBuf = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    apply();
  }
  ['pointerdown', 'keydown', 'touchstart'].forEach(ev => root.addEventListener(ev, start, { passive: true }));

  function apply() {
    if (!ctx) return;
    const t = ctx.currentTime;
    master.gain.setTargetAtTime(set.mute ? 0 : set.master, t, 0.05);
    rBus.gain.setTargetAtTime(set.radio, t, 0.05);
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(set)); } catch (e) { /* ignore */ } apply(); }

  const noise = () => { const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true; s.start(); return s; };
  const gainNode = (v = 0) => { const g = ctx.createGain(); g.gain.value = v; return g; };
  const filt = (type, f, q = 1) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
  const osc = (type, f) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.start(); return o; };

  // One continuous voice set per machine
  function voiceFor(m) {
    let v = voices.get(m.id); if (v) return v;
    const out = gainNode(0), pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (pan) { out.connect(pan); pan.connect(mBus); } else out.connect(mBus);
    const motor = osc('sawtooth', 100), motorF = filt('lowpass', 500), motorG = gainNode(); motor.connect(motorF); motorF.connect(motorG); motorG.connect(out);
    const groan = osc('square', 45), groanF = filt('lowpass', 220), groanG = gainNode(), trem = osc('sine', 7), tremG = gainNode(0.5);
    groan.connect(groanF); groanF.connect(groanG); groanG.connect(out); trem.connect(tremG); tremG.connect(groanG.gain);
    const rattle = noise(), rattleF = filt('bandpass', 1400, 1.2), rattleG = gainNode(); rattle.connect(rattleF); rattleF.connect(rattleG); rattleG.connect(out);
    const hiss = noise(), hissF = filt('highpass', 3500), hissG = gainNode(); hiss.connect(hissF); hissF.connect(hissG); hissG.connect(out);
    const whine = osc('triangle', 700), whineG = gainNode(); whine.connect(whineG); whineG.connect(out);
    const water = noise(), waterF = filt('lowpass', 700), waterG = gainNode(); water.connect(waterF); waterF.connect(waterG); waterG.connect(out);
    v = { out, pan, motor, motorF, motorG, groanG, rattleG, hissG, whine, whineG, waterG, prev: {} };
    voices.set(m.id, v); return v;
  }

  // What each cell sounds like right now (0..1 levels)
  function levels(m) {
    const s = m.sim, L = { motor: 0, freq: 100, groan: 0, rattle: 0, hiss: 0, whine: 0, wfreq: 700, water: 0 };
    if (m.kind === 'conveyor') {
      L.motor = 0.35 * s.speed; L.freq = 70 + 50 * s.speed - Math.max(0, s.current - 3) * 6;
      L.groan = s.speed > 0.05 ? Math.min(1, Math.max(0, s.current - 4.2) / 3) : 0;
      L.rattle = 0.12 * s.speed;
    } else if (m.kind === 'sorter') {
      L.motor = 0.3 * s.speed; L.freq = 80 + 45 * s.speed; L.rattle = 0.1 * s.speed;
    } else if (m.kind === 'palletizer') {
      const o = s.out; L.motor = o[0] || o[5] ? 0.22 : 0; L.freq = 95; L.rattle = o[0] ? 0.06 : 0;
      L.whine = o[1] || o[2] ? 0.07 : o[3] ? 0.04 : 0; L.wfreq = o[3] ? 420 : 760;
      if (o[4] && !s.dumped) { L.hiss = s.flt && s.flt.cupTorn && s.head.box ? 0.35 : s.flt && s.flt.cupTorn ? 0.28 : 0.04; }
    } else if (m.kind === 'mixer') {
      const o = s.out; L.motor = 0.3 * Math.min(1, s.agitSpeed || (o[2] ? 1 : 0)); L.freq = 55;
      if (s.flt && s.flt.coupling && o[2]) { L.motor = 0.45; L.freq = 72; }
      L.water = (o[0] ? 0.25 : 0) + (o[1] && s.level > 1 ? 0.2 : 0);
    } else if (m.kind === 'labeler') {
      const hz = s.vfd.hz; L.motor = 0.3 * Math.min(1, hz / 40); L.freq = 30 + hz * 1.6; L.rattle = 0.1 * hz / 60;
      L.whine = hz > 0.5 ? 0.012 : 0; L.wfreq = 1800 + hz * 25; // drive carrier whine
      L.groan = s.jammed() && hz > 0.5 ? 0.8 : 0;
    } else if (m.kind === 'wrapper') {
      const o = s.out, safe = s.guardOK(); L.motor = (o[0] && safe ? 0.15 : 0) + (o[2] && safe ? 0.15 : 0); L.freq = 85; L.rattle = L.motor * 0.4;
      L.water = s.temp > 60 ? 0.08 : 0; // tunnel circulation fan
      L.whine = o[3] && !s.flt.heaterBurnt ? 0.01 : 0; L.wfreq = 120; // heater contactor hum
    } else if (s.sound) Object.assign(L, s.sound()); // later machines describe their own sound
    // the 480 V side: a motor left on two phases hums at 120 Hz instead of turning
    const PW = root.PLCF && root.PLCF.power;
    if (PW && m.pwr && (!m.loto || m.loto.power !== false) && Object.values(m.pwr.br).some(b => b.hum)) { L.whine = Math.max(L.whine, 0.08); L.wfreq = 120; }
    return L;
  }

  // ----- One-shot sounds -----
  const ONE = {
    click(t, g) { const o = osc('square', 1800); env(o, g, t, 0.3, 0.03); },
    clunk(t, g) { const o = osc('sine', 90); o.frequency.exponentialRampToValueAtTime(40, t + 0.2); env(o, g, t, 0.8, 0.25); noiseHit(g, t, 0.4, 0.08, 900); },
    lock(t, g) { [0, 0.09].forEach(d => { const o = osc('square', 2600); env(o, g, t + d, 0.25, 0.025); }); },
    valve(t, g) { noiseHit(g, t, 0.35, 0.05, 2500); const o = osc('square', 300); env(o, g, t, 0.15, 0.04); },
    exhaust(t, g) { noiseHit(g, t, 0.35, 0.35, 3000); },
    dump(t, g) { noiseHit(g, t, 0.5, 1.6, 2800); },
    horn(t, g) { [0, 0.6].forEach(d => { const o = osc('sawtooth', 440); const o2 = osc('sawtooth', 554); env(o, g, t + d, 0.18, 0.45); env(o2, g, t + d, 0.14, 0.45); }); },
    radio(t, g) { noiseHit(g, t, 0.25, 0.12, 1800); [0.14, 0.26].forEach((d, i) => { const o = osc('sine', i ? 1320 : 990); env(o, g, t + d, 0.25, 0.1); }); noiseHit(g, t + 0.4, 0.15, 0.08, 1800); },
    ok(t, g) { [0, 0.12, 0.24].forEach((d, i) => { const o = osc('sine', [660, 880, 1100][i]); env(o, g, t + d, 0.25, 0.18); }); },
    bad(t, g) { const o = osc('square', 180); env(o, g, t, 0.25, 0.35); }
  };
  function env(src, g, t, peak, dur, stopper) {
    const e = gainNode(0); src.connect(e); e.connect(g);
    e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(peak, t + 0.01); e.gain.exponentialRampToValueAtTime(0.001, t + dur);
    (stopper || src).stop(t + dur + 0.05);
  }
  function noiseHit(g, t, peak, dur, f) {
    const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.start(t, Math.random()); const b = filt('bandpass', f, 0.8); s.connect(b); env(b, g, t, peak, dur, s);
  }
  // Plant sounds (radio, horn, chime) go on the radio bus; machine one-shots are placed at the machine.
  const PLANT = { horn: 1, radio: 1, ok: 1, bad: 1 };
  function play(name, m) {
    if (!ctx || !ONE[name]) return;
    const g = PLANT[name] ? rBus : m ? voiceFor(m).out : mBus;
    try { ONE[name](ctx.currentTime + 0.01, g); } catch (e) { /* ignore */ }
  }

  // ----- Per frame -----
  let hornT = -99;
  function frame() {
    if (!ctx || !P.game) return;
    const G = P.game, sc = G.scene, t = ctx.currentTime;
    const quiet = P.paused || P.menuOpen;
    mBus.gain.setTargetAtTime(quiet ? 0 : set.machines, t, 0.08);
    let lx = 0, lz = 0, yaw = 0;
    if (sc) {
      if (sc.mode === 'walk') { lx = sc.player.x; lz = sc.player.z; yaw = sc.player.yaw; }
      else { lx = sc.orbit.target.x; lz = sc.orbit.target.z + 4; yaw = 0; }
    }
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    for (const m of G.MACHINES) {
      const v = voiceFor(m), L = levels(m), s = m.sim;
      const sx = m.origin[0] + (Math.abs(m.rot || 0) > 3 ? -1.5 : 1.5), sz = m.origin[1], dx = sx - lx, dz = sz - lz, d = Math.hypot(dx, dz);
      const near = document.body.classList.contains('term') && G.active() === m;
      const dist = near ? 0.5 : Math.min(1, 2.5 / Math.max(2.5, d)) ** 1.3;
      v.out.gain.setTargetAtTime(dist, t, 0.1);
      if (v.pan) v.pan.pan.setTargetAtTime(near ? 0 : Math.max(-0.85, Math.min(0.85, (dx * rx + dz * rz) / Math.max(1, d))), t, 0.1);
      v.motorG.gain.setTargetAtTime(L.motor, t, 0.15); v.motor.frequency.setTargetAtTime(Math.max(30, L.freq), t, 0.2); v.motorF.frequency.setTargetAtTime(300 + 600 * L.motor, t, 0.2);
      v.groanG.gain.setTargetAtTime(L.groan * 0.4, t, 0.2);
      v.rattleG.gain.setTargetAtTime(L.rattle, t, 0.15);
      v.hissG.gain.setTargetAtTime(L.hiss, t, 0.08);
      v.whineG.gain.setTargetAtTime(L.whine, t, 0.08); v.whine.frequency.setTargetAtTime(L.wfreq, t, 0.1);
      v.waterG.gain.setTargetAtTime(L.water, t, 0.2);
      // Edge-triggered one-shots
      const p = v.prev, red = s.lights ? !!s.lights[s.lights.length - 1] : false;
      if (m.kind === 'sorter') {
        const fire = s.sol && !(s.flt && s.flt.solBurnt);
        if (p.sol !== undefined && fire !== p.sol && s.hasAir && s.hasAir()) play(fire ? 'valve' : 'exhaust', m);
        p.sol = fire;
      }
      if (m.kind === 'wrapper') { const sb = !!s.out[1] && s.guardOK(); if (p.sb !== undefined && sb !== p.sb && s.hasAir()) play(sb ? 'valve' : 'exhaust', m); p.sb = sb; }
      if (m.kind === 'labeler') { const ap = !!s.out[2]; if (p.ap !== undefined && ap !== p.ap && s.hasAir()) play(ap ? 'valve' : 'exhaust', m); p.ap = ap; }
      if (m.kind === 'palletizer') { const vac = !!s.out[4]; if (p.vac !== undefined && vac !== p.vac && !s.dumped) play('valve', m); p.vac = vac; }
      if (m.kind === 'conveyor') { if (p.trip === false && s.ol.tripped && t - hornT > 4) { play('horn'); hornT = t; } p.trip = s.ol.tripped; }
      if (p.red === false && red && t - hornT > 4 && !quiet) { play('horn'); hornT = t; }
      p.red = red;
    }
  }
  (function loop() { try { frame(); } catch (e) { /* never break the game for sound */ } requestAnimationFrame(loop); })();

  P.sound = {
    play, settings: () => Object.assign({}, set),
    debug: () => ({ state: ctx && ctx.state, voices: [...voices.keys()], c1: P.game && levels(P.game.MACHINES[0]) }),
    set(k, v) { set[k] = v; save(); },
    start
  };
})(window);
