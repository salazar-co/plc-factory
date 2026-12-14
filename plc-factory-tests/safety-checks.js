// Checks on the safety circuits (safety.js) of every machine, without the 3D game:
//  - every machine starts with its safety circuit made, and its program reads SAFETY_OK (I:0/15)
//  - the E-stop drops KS1 and KS2 (no motor runs), START alone does nothing, the blue RESET then START runs it again,
//    and the program had dropped RUN (no "started moving the moment the safety circuit was reset")
//  - guards (c6, d5) and light curtains (c3, a2) stop the machine the same way
//  - a lockout: the relay needs RESET after the power comes back, GuardLogix also wants the E-stop tested first
//  - every safety breakdown shows, and after the repair (plus what the hint says to do) the machine runs again
//  - the safety meter points read what the prints say
'use strict';

module.exports = function safetyChecks(P, check, wantPlant) {
  const F = P.faults, SF = P.safety, PW = P.power;
  // a group of machines that run together (a whole plant line, or one training cell)
  const groups = [];
  if (wantPlant('training')) for (const c of P.TRAINING_CELLS) {
    const plc = new P.PLC(); plc.load(F.goodProgram(c.id, P)); plc.mode = 'RUN';
    groups.push({ name: c.id, M: [{ id: c.id, short: c.id, io: c.io, sim: new c.Sim(), plc, loto: { power: true }, training: true }] });
  }
  for (const k in P.PLANT_MODS) if (wantPlant(k)) {
    const M = P.PLANT_MODS[k].machines();
    for (const m of M) { m.plc = new P.PLC(); m.plc.load(m.good); m.loto = { power: true }; }
    groups.push({ name: k, M });
  }
  const step = (M, sec, ops) => {
    for (let i = 0; i < Math.round(sec * 100); i++) {
      for (const x of M) {
        if (ops) ops(x, i / 100);
        x.plc.setInputs(F.elecIn(x, x.sim.inputs(), 0.01)); if (x.sim.analog) x.plc.setAnalog(x.sim.analog()); x.plc.scan(10);
        const o = F.elecOut(x, x.loto.power ? x.plc.out() : Array(16).fill(false), 0.01);
        x.sim.applyOutputs(x.loto.power ? o : Array(16).fill(false)); if (x.sim.setAO) x.sim.setAO(x.plc.AO); x.sim.step(0.01);
      }
    }
  };
  const hold = (M, m, key, sec) => { m.sim[key] = true; step(M, sec || 0.4); m.sim[key] = false; step(M, 0.2); };
  const ksOpen = m => SF.ks(m).every(k => !k);
  const ksMade = m => SF.ks(m).every(k => k);
  // loads fed through KS1/KS2 that still have power
  const live = m => PW.net(m).B.filter(b => b.k && PW.brs(m, b.n).run).map(b => b.load);
  const restartEvent = m => m.sim.events.some(e => /moment the safety circuit was reset/.test(e));
  const startAll = M => { for (const x of M) x.sim.startHeld = true; step(M, 0.3); for (const x of M) x.sim.startHeld = false; step(M, 0.2); };

  for (const g of groups) {
    const { M } = g, fails = {};
    const bad = (m, msg) => { (fails[m.id] = fails[m.id] || []).push(msg); };
    // warm start: made at load, and the line starts with START alone
    for (const m of M) { if (!SF.has(m)) bad(m, 'no safety circuit'); else if (!SF.status(m).ok) bad(m, 'not made at load: ' + SF.status(m).text); }
    if (g.name === 'c4') { M[0].sim.startHeld = true; step(M, 0.3); M[0].sim.startHeld = false; } else startAll(M);
    step(M, g.M.length > 1 ? 40 : 8);
    for (const m of M) {
      if (!m.plc.I[15]) bad(m, 'SAFETY_OK (I:0/15) is off in a normal run');
      if (!m.training && !m.plc.B[0]) bad(m, 'RUN is off after START');
    }
    for (const m of M) {
      const L = SF.layout(m);
      m.sim.events.length = 0;
      // ---- E-stop ----
      m.sim.estop = true; step(M, 0.6);
      if (!ksOpen(m)) bad(m, 'the E-stop did not drop KS1 and KS2');
      if (m.plc.I[15]) bad(m, 'SAFETY_OK stayed on with the E-stop pressed');
      if (live(m).length) bad(m, 'still powered with the E-stop pressed: ' + live(m).join(', '));
      if (!m.training && m.plc.B[0]) bad(m, 'the program kept RUN on after the safety stop');
      m.sim.estop = false; step(M, 0.3);
      m.sim.startHeld = true; step(M, 0.3); m.sim.startHeld = false; step(M, 0.3);
      if (!ksOpen(m)) bad(m, 'START alone closed the safety circuit again');
      hold(M, m, 'resetHeld');
      if (!ksMade(m) || !SF.status(m).ok) bad(m, 'RESET after the E-stop did not make the circuit: ' + SF.status(m).text);
      if (restartEvent(m) && !m.training) bad(m, 'the program restarted the machine as soon as RESET was pressed');
      if (g.name !== 'c4') { m.sim.startHeld = true; step(M, 0.3); m.sim.startHeld = false; }
      step(M, 2);
      if (!m.training && !m.plc.B[0]) bad(m, 'RESET then START did not run it again');
      // a RESET held in for 5 s does not reset a monitored manual relay
      if (!L.glx) {
        m.sim.estop = true; step(M, 0.3); m.sim.estop = false; step(M, 0.2);
        m.sim.resetHeld = true; step(M, 5); m.sim.resetHeld = false; step(M, 0.3);
        if (SF.status(m).ok) bad(m, 'a RESET held in for 5 s reset the relay');
        hold(M, m, 'resetHeld'); if (!SF.status(m).ok) bad(m, 'a short RESET after a long one did not reset it');
      }
      // ---- guard / light curtain ----
      if (L.guard) {
        const open = v => { if (L.t === 'c6') m.sim.guardOpen = v; else m.sim.guard = !v; };
        open(true); step(M, 0.3);
        if (!ksOpen(m)) bad(m, 'opening the guard did not drop KS1 and KS2');
        open(false); step(M, 0.5);
        if (!ksOpen(m)) bad(m, 'closing the guard restarted it without RESET');
        hold(M, m, 'resetHeld'); if (!SF.status(m).ok) bad(m, 'RESET after closing the guard did not work: ' + SF.status(m).text);
      }
      if (L.curtain) {
        m.sim.person = true; step(M, 0.3);
        if (!ksOpen(m)) bad(m, 'breaking the light curtain did not drop KS1 and KS2');
        m.sim.person = false; step(M, 0.5);
        if (!ksOpen(m)) bad(m, 'clearing the curtain restarted it without RESET');
        hold(M, m, 'resetHeld'); if (!SF.status(m).ok) bad(m, 'RESET after the curtain cleared did not work: ' + SF.status(m).text);
      }
      // ---- lockout: power off, then on ----
      m.loto.power = false; step(M, 1); m.loto.power = true; step(M, 0.5);
      if (SF.status(m).ok) bad(m, 'the safety circuit made by itself after the power came back');
      hold(M, m, 'resetHeld');
      if (L.glx) {
        if (SF.status(m).ok) bad(m, 'GuardLogix reset after power-up without the E-stop test');
        hold(M, m, 'estop', 0.2); hold(M, m, 'resetHeld');
      }
      if (!SF.status(m).ok) bad(m, 'after the lockout it would not reset: ' + SF.status(m).text);
      // ---- meter ----
      const v = id => { const r = SF.measure(m, id, '0V', 'V'); return r && r.value != null ? r.value : NaN; };
      if (!(v('sf:ES1.12') > 20 && v('sf:ES1.22') > 20)) bad(m, `ES1 12 / 22 read ${v('sf:ES1.12').toFixed(1)} / ${v('sf:ES1.22').toFixed(1)} V, not 24 V`);
      if (!(v('sf:KS1.A1') > 20)) bad(m, 'the KS1 coil reads ' + v('sf:KS1.A1').toFixed(1) + ' V with the circuit made');
      // ---- every safety breakdown ----
      for (const f of SF.faults(m)) {
        if (!SF.status(m).ok) hold(M, m, 'resetHeld');
        f.inject(m); step(M, 2);
        let sym;
        if (f.cause === 'bypass') { m.sim[L.t === 'c6' ? 'guardOpen' : 'guard'] = L.t === 'c6'; step(M, 0.3); sym = ksMade(m); m.sim[L.t === 'c6' ? 'guardOpen' : 'guard'] = L.t !== 'c6'; step(M, 0.2); }
        else { hold(M, m, 'resetHeld'); sym = !SF.status(m).ok && !m.plc.I[15]; }
        if (!sym) bad(m, `${f.cause}: no symptom`);
        if (f.cause === 'estop') { const r = v('sf:ES1.22'); if (!(r < 1)) bad(m, `estop: ES1 22 reads ${r.toFixed(1)} V with the contact block off`); }
        if (f.cause === 'ksweld' && !SF.ks(m)[0]) bad(m, 'ksweld: KS1 is not closed');
        // the repair is done locked out, like on a shift; then what the hint says: E-stop test (GuardLogix), break the curtain once, RESET
        m.loto.power = false; step(M, 0.5); f.repair(m); m.loto.power = true; step(M, 0.5);
        if (f.cause === 'ossd') { m.sim.person = true; step(M, 0.3); m.sim.person = false; step(M, 0.3); }
        if (L.glx) hold(M, m, 'estop', 0.2);
        hold(M, m, 'resetHeld');
        if (!f.fixed(m)) bad(m, `${f.cause}: still broken after the repair`);
        if (!SF.status(m).ok) bad(m, `${f.cause}: will not reset after the repair: ${SF.status(m).text}`);
      }
      if (g.name !== 'c4') { m.sim.startHeld = true; step(M, 0.3); m.sim.startHeld = false; }
      step(M, 1);
    }
    for (const m of M) {
      const n = SF.faults(m).length;
      check('safety', `${g.name} ${m.id}`, !fails[m.id], fails[m.id] ? fails[m.id].slice(0, 3).join('; ') : `${SF.layout(m).short}${SF.layout(m).dev2 ? ' + ' + SF.layout(m).dev2 : ''}: E-stop, reset, lockout, ${n} breakdowns`);
    }
  }
  // the setup jobs' benches, once more as a group of their own
  for (const k of ['gsr', 'glx', 'fsg']) {
    const r = SF.validate(k, SF.GOOD[k]);
    check('safety', 'bench ' + k, r.pass, r.pass ? `${r.lines.length} validation tests pass with the right settings` : (r.lines.find(l => !l.pass) || {}).text);
  }
};
