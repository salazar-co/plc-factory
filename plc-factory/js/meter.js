/* PLC Factory - the two-lead meter, used in the control panel close-up and on the prints.
 * Put the red and black leads on any two test points; the reading is worked out from the machine's
 * 24 V circuit (wiring.js) and its 480 V side (power.js), so it always matches what the PLC and the machine are doing.
 * V DC for the 24 V side, V AC for the 480 V side, ohms only with the power off, and a clamp for motor current.
 * Live 480 V checks need arc-flash PPE. "Where next?" says where to measure next.
 * Repairs are made at a point: tighten a screw, replace a wire, a sensor, a coil, a fuse, a card, a contactor or a motor. */
(function (root) {
  'use strict';
  const P = root.PLCF, G = P.game, W = P.wiring;
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const toast = (t, k) => G && G.toast && G.toast(t, k);
  // Point names and hints use the internal ids; the meter shows them as 5069 card points (Local:1:I.Pt03)
  const XH = (t, m) => (P.lx ? P.lx.text(t, m && m.io, { hw: true }) : t);
  const ST = {}; // machine id -> meter state
  function S(m) { return ST[m.id] || (ST[m.id] = { red: null, black: '0V', mode: 'V', next: null, hint: null, marks: {} }); }
  const level = () => (P.shiftUI ? P.shiftUI.level : 1);
  const onShift = () => !!(P.shift && P.shift.active);
  const powered = m => !m.loto || m.loto.power !== false;
  const PW = () => P.power;
  const isP = (m, id) => !!(PW() && id && PW().isP(m, id));
  const MODES = { V: 'V DC', VAC: 'V AC', R: 'Ω continuity', A: 'A clamp' };

  // What the tech can operate by hand while measuring (normally open devices only)
  const HOLD = { pb: 'Press and hold {d}', ls: 'Hold {d}\'s lever down', prx: 'Hold a steel tool to {d}', pe: 'Block {d}\'s beam with your hand' };
  function holdFor(m) {
    const s = S(m);
    if (isP(m, s.red)) {
      const b = PW().branchAt(m, s.red);
      if (!b || !b.k || powered(m) || !/^pw:[FK]/.test(s.red)) return null;
      return { k: 'K:' + b.n, label: `Push ${b.k} in by hand`, on: !!(m.hold && m.hold['K:' + b.n]) };
    }
    const lp = W.loopAt(m, s.red) || (s.red && W.loopOf(m, s.red));
    if (!lp || !lp.isIn || lp.d.nc || lp.d.ext || !HOLD[lp.d.kind] || /^(ENC|CAM)/.test(lp.d.dev)) return null;
    return { k: lp.k, label: HOLD[lp.d.kind].replace('{d}', lp.d.dev), on: !!(m.hold && m.hold[lp.k]) };
  }
  // Let go of whatever is held by hand; leaving the panel (all) also takes the PPE off
  function release(m, all) { if (m && m.hold) { m.hold = null; } if (all && m && ST[m.id]) ST[m.id].ppe = false; }
  // Live 480 V work: arc-flash PPE first (face shield, arc-rated gloves and clothing). Returns true to go ahead.
  function ppeCheck(m) {
    const lv = level();
    if (!onShift()) { if (!S(m).ppeTold) { S(m).ppeTold = true; toast('Live 480 V: on the job you put on arc-flash PPE (face shield, arc-rated gloves) before you test. Press "Put on PPE" in the meter.', 'warn'); } return true; }
    if (lv === 1) { toast('Live 480 V! Put on your arc-flash PPE first: press "Put on PPE" in the meter.', 'warn'); return false; }
    if (P.shiftUI && P.shiftUI.charge) P.shiftUI.charge(lv === 2 ? 50 : 150, `${m.short}: tested live 480 V without arc-flash PPE`);
    toast('You tested live 480 V without arc-flash PPE.', 'warn'); return true;
  }

  // Put the lead that is waiting on a point
  function place(m, node) {
    const s = S(m);
    if (isP(m, node) && PW().liveAt(m, node) && !s.ppe && !ppeCheck(m)) return;
    if (s.next === 'black') s.black = node; else s.red = node;
    s.next = null; s.hint = null;
    const h = holdFor(m); if (m.hold && (!h || !m.hold[h.k])) release(m);
    const r = reading(m);
    if (s.mode === 'V' && s.black === '0V' && r.value != null) s.marks[s.red] = (Math.abs(r.value) < 0.05 ? '0' : r.value.toFixed(1)) + 'V';
    if (s.mode === 'R' && r.value != null && s.red && s.black) s.marks[s.red] = r.text.replace(' Ω', 'Ω');
    if (s.mode === 'VAC' && r.ac && r.value != null) s.marks[s.red] = r.text.replace(' V AC', 'V~');
    if (s.mode === 'A' && r.clamp) s.marks[s.red] = r.text.replace(' A', 'A');
    if (P.sound) P.sound.play('click', m);
  }
  function reading(m) {
    const s = S(m);
    if (!s.red || !s.black) return { text: '- - -', note: s.red ? 'Put the black lead on a point.' : 'Tap a test point for the red lead.' };
    const r = W.measure(m, s.red, s.black, s.mode);
    if (r.value != null) W.note(m, s.red, s.black, s.mode, r.value);
    return r;
  }
  // The I/O point to give hints about: the open call, the practice fault, or the loop the red lead is on
  function hintAddr(m) {
    const c = onShift() ? P.shift.calls.find(x => x.state === 'open' && x.f.cell === m.id && x.f.print) : null;
    if (c) return c.f.print;
    if (m.practice && !m.practice.done) return m.practice.f.print;
    if (isP(m, S(m).red)) return PW().keyAt(m, S(m).red);
    const lp = W.loopAt(m, S(m).red); return lp ? lp.d.addr : null;
  }
  function hint(m) {
    const s = S(m), lv = level();
    if (onShift() && lv === 3) { toast('No hints at the Controls engineer level. Follow the circuit on the prints.'); return; }
    const a = hintAddr(m);
    if (!a) { s.hint = 'Put the red lead on a point of the circuit you are chasing first (or open the prints and pick the I/O point).'; return; }
    const h = W.nextHint(m, a);
    if (!h) { s.hint = 'That point is not wired (it comes from the HMI over the network).'; return; }
    if (onShift() && lv === 2 && P.shiftUI.charge) P.shiftUI.charge(25, `${m.short}: meter hint`);
    s.hint = h.text; s.hintAt = h.at || null;
    if (h.mode && h.mode !== s.mode && h.at) s.hint += ` (Meter on ${MODES[h.mode]}.)`;
  }
  // Move the red lead one point along the circuit it is on
  function step(m, dir) {
    const s = S(m), lp = W.loopAt(m, s.red) || (s.red === '200' || s.red === 'VDC' ? null : null);
    if (!lp) return;
    const i = lp.path.indexOf(s.red), j = i < 0 ? 0 : Math.max(0, Math.min(lp.path.length - 1, i + dir));
    if (lp.path[j] && lp.path[j] !== s.red) { const nx = s.next; s.next = 'red'; place(m, lp.path[j]); s.next = nx === 'black' ? 'black' : null; }
  }
  // Repair at the red lead's point
  function fix(m, id) {
    const list = S(m).red ? W.repairs(m, S(m).red) : [], r0 = list.find(x => x.id === id);
    const label = r0 ? r0.label : id;
    if (onShift() && P.shiftUI && P.shiftUI.circuitFix) { P.shiftUI.circuitFix(m, id, label); return; }
    const pr = m.practice;
    if (powered(m)) { toast('Lock out first: turn the main disconnect OFF before you touch any wiring.', 'warn'); return; }
    const res = W.repair(m, id);
    if (res.none) { toast(pr && !pr.done ? `Nothing changed: that was fine. Measure before you replace parts.` : 'Nothing is broken there. In Free play, use "Practice fault" in the panel to break something on purpose.'); if (pr && !pr.done) pr.wrong = (pr.wrong || 0) + 1; return; }
    toast(XH(`${m.short}: fixed ${res.fixed.join(', ')}.`, m), 'ok');
    if (pr && !pr.done && pr.f.fixed(m)) {
      pr.done = true;
      const t = Math.round((Date.now() - pr.t0) / 1000);
      toast(`Practice fault found and fixed in ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}${pr.wrong ? `, with ${pr.wrong} wasted repair${pr.wrong > 1 ? 's' : ''}` : ''}. It was ${XH(pr.f.title, m)}. Turn the power back on and restart.`, 'ok');
    }
  }
  // Free play: break something on this machine on purpose (a circuit fault at the player's level)
  function practice(m) {
    if (m.practice && !m.practice.done) { // give up: say what it was and mend it
      const f = m.practice.f; f.repair(m); m.practice.done = true;
      const e = W.elec(m); if (f.cause === 'short') e.f2 = false; if (f.cause === 'shorted') e.f3 = false;
      if (f.power) PW().net(m).B.forEach(b => { const st = PW().brs(m, b.n); st.trip = false; st.heat = 0; });
      toast(`It was ${XH(f.title, m)}. Mended.`, 'ok'); return;
    }
    const lv = (P.profiles && P.profiles.current() && { apprentice: 1, technician: 2, engineer: 3 }[P.profiles.current().diff]) || 2;
    const list = W.circuitFaults(m, { item: m.item }).concat(PW() ? PW().faults(m, { item: m.item }) : []).filter(f => f.level <= lv);
    if (!list.length) { toast('Nothing on this machine can be broken that way.'); return; }
    const f = list[Math.floor(Math.random() * list.length)];
    f.inject(m); m.practice = { f, t0: Date.now(), wrong: 0, done: false };
    const sm = S(m); sm.marks = {}; sm.hint = null; W.elec(m).taken = {}; if (PW()) PW().st(m).taken = {};
    toast(`Practice call: ${XH(f.call, m)}`, 'warn');
  }

  function html(m) {
    const s = S(m), r = reading(m), lv = level(), sh = onShift();
    const name = id => id ? esc(XH(W.pointName(m, id), m)) : '<i>not placed</i>';
    const waiting = l => s.next === l || (l === 'red' && !s.red && s.next !== 'black') ? ' wait' : '';
    const h = holdFor(m), lp = W.loopAt(m, s.red);
    const reps = s.red ? W.repairs(m, s.red) : [];
    const pr = m.practice && !m.practice.done ? m.practice : null;
    return `<div class="dmm2">
      <div class="dmm-lcd${r.warn ? ' warn' : ''}">${esc(r.text)}${r.beep ? ' <span class="beep">beep</span>' : ''}</div>
      <div class="dmm-modes">${Object.keys(MODES).filter(k => PW() || (k !== 'VAC' && k !== 'A')).map(k => `<button data-mt="mode:${k}" aria-pressed="${s.mode === k}">${MODES[k]}</button>`).join('')}</div>
      ${PW() && PW().net(m).B.length ? `<div class="acts2"><button data-mt="ppe" aria-pressed="${!!s.ppe}">${s.ppe ? 'PPE on: take it off' : 'Put on PPE (arc flash)'}</button></div>` : ''}
      ${r.note ? `<p class="small cv-note">${esc(XH(r.note, m))}</p>` : ''}
      <div class="dmm-lead red${waiting('red')}"><i></i><b>Red</b><span>${name(s.red)}</span><button data-mt="move:red">${waiting('red') ? 'Tap a point' : 'Move'}</button></div>
      <div class="dmm-lead blk${waiting('black')}"><i></i><b>Black</b><span>${name(s.black)}</span><button data-mt="move:black">${waiting('black') ? 'Tap a point' : 'Move'}</button>${s.black !== '0V' ? '<button data-mt="zero">0V</button>' : ''}</div>
      <div class="acts2">
        ${lp ? `<button data-mt="step:-1" aria-label="Move the red lead back along the circuit">◀ ${lp.isIn ? 'toward +24V' : 'toward the card'}</button><button data-mt="step:1" aria-label="Move the red lead on along the circuit">${lp.isIn ? 'toward the PLC' : 'toward the load'} ▶</button>` : ''}
        <button data-mt="swap">Swap leads</button>
        ${!(sh && lv === 3) ? `<button data-mt="hint">Where next?${sh && lv === 2 ? ' (−25)' : ''}</button>` : ''}
        ${h ? `<button data-mt="hold" aria-pressed="${h.on}">${esc(h.on ? 'Let go' : h.label)}</button>` : ''}
      </div>
      ${s.hint ? `<p class="small hint">${esc(XH(s.hint, m))}</p>` : ''}
      ${reps.length ? `<h4>Work at this point</h4><div class="acts2 fixes">${reps.map(x => `<button data-mt="fix:${esc(x.id)}">${esc(XH(x.label, m))}</button>`).join('')}</div>` : ''}
      ${pr ? `<p class="small cv-note">Practice call: ${esc(XH(pr.f.call, m))}</p>` : ''}
    </div>`;
  }
  // A click on one of the meter's buttons. Returns true when it was the meter's.
  function handle(m, b) {
    const a = b && b.dataset && b.dataset.mt; if (!a || !m) return false;
    const s = S(m);
    if (a.startsWith('mode:')) { s.mode = a.slice(5); if (s.mode === 'R' && powered(m)) toast('Ohms only with the power off: lock out first, or the reading means nothing.', 'warn'); }
    else if (a === 'ppe') { s.ppe = !s.ppe; toast(s.ppe ? 'Face shield down, arc-rated gloves on. Ready for live 480 V tests.' : 'PPE off.'); }
    else if (a === 'move:red' || a === 'move:black') s.next = a.slice(5);
    else if (a === 'zero') s.black = '0V';
    else if (a === 'swap') { const t = s.red; s.red = s.black; s.black = t; }
    else if (a === 'hint') hint(m);
    else if (a === 'hold') { const h = holdFor(m); if (h) { if (h.on) release(m); else m.hold = { [h.k]: true }; } }
    else if (a.startsWith('step:')) step(m, +a.slice(5));
    else if (a.startsWith('fix:')) fix(m, a.slice(4));
    return true;
  }
  // Ring a test point that a lead is on (for drawing)
  function lead(m, node) { const s = S(m); return s.red === node ? 'red' : s.black === node ? 'black' : null; }

  P.meter = { S, place, reading, html, handle, lead, release, practice, marks: m => S(m).marks, clearMarks: m => { S(m).marks = {}; } };
})(window);
