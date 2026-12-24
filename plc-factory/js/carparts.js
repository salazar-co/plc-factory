/* PLC Factory - Level 5: the car parts plant. Steel brackets: coil feeder and blanker, stamping press,
 * robot weld cell, paint booth, vision inspection with part tracking, and a parts rack loader.
 * New skills: safety circuits (dual-channel light curtain with discrepancy checking and a manual reset),
 * robot handshakes (clamp, ready, start, done), and tracking parts on an encoder with a shift register.
 * Uses the line engine from packaging.js. DOM-free.
 */
(function (root) {
  'use strict';
  const P = root.PLCF && root.PLCF.PACK ? root.PLCF : Object.assign({}, require('./plc.js'), require('./packaging.js'));
  const PK = P.PACK;
  const { c, rung, ote, otu, ton, runRung, ready, lights } = PK;
  const otl = (cm, rows, addr, links) => rung(cm, rows, { op: 'OTL', addr, pre: 0 }, links);
  const A = { L: 0.4, GAP: 0.3, IDEAL_S: 4.5, V: 0.6, WELD_S: 2, ENC: 0.2, RACK: 8 };
  const TYPES = ['coil', 'press', 'weld', 'paint', 'inspect', 'palletizer'];
  const NAMES = { coil: 'Coil feeder and blanker', press: 'Stamping press', weld: 'Robot weld cell', paint: 'Paint booth', inspect: 'Vision inspection', palletizer: 'Rack loader' };

  const IO = {
    coil: { 'I:0/2': { tag: 'LOOP_LOW', desc: 'Loop pit sensor: ON when the strip loop is too short' }, 'I:0/3': { tag: 'LOOP_HIGH', desc: 'Loop pit sensor: ON when the strip loop is deep enough' }, 'O:0/1': { tag: 'UNCOIL', desc: 'Uncoiler motor contactor K2' }, 'O:0/2': { tag: 'BLANK', desc: 'Blanking die valve: cuts one blank from the strip' }, 'B3:0/1': { tag: 'UNCOILING', desc: 'Uncoiler is filling the loop' } },
    press: { 'I:0/2': { tag: 'PE_DIE', desc: 'Photo-eye: part in the die' }, 'I:0/3': { tag: 'LC_A', desc: 'Light curtain OSSD1 as the safety input card reads it (In2), ON when clear' }, 'I:0/4': { tag: 'LC_B', desc: 'Light curtain OSSD2 as the safety input card reads it (In3), ON when clear' }, 'I:0/5': { tag: 'RESET_PB', desc: 'Blue safety reset pushbutton (its other contact goes to In4 on the safety input card)' }, 'I:0/6': { tag: 'TOP', desc: 'Ram at top dead centre' },
      'O:0/1': { tag: 'STROKE', desc: 'Press clutch/brake valve: the ram moves while ON (its power also goes through the safety contactors)' }, 'B3:0/3': { tag: 'PRESSED', desc: 'This part has been stamped' }, 'B3:0/4': { tag: 'CYCLE', desc: 'Press cycle in progress' }, 'B3:0/5': { tag: 'LEFT_TOP', desc: 'Ram has left the top in this cycle' } },
    weld: { 'I:0/2': { tag: 'PE_FIX', desc: 'Photo-eye: part in the weld fixture' }, 'I:0/3': { tag: 'CLAMPED', desc: 'Fixture clamps closed (prox)' }, 'I:0/4': { tag: 'R_READY', desc: 'Robot: ready for a cycle' }, 'I:0/5': { tag: 'R_DONE', desc: 'Robot: weld cycle done (pulse)' },
      'O:0/1': { tag: 'CLAMP', desc: 'Fixture clamp valve' }, 'O:0/2': { tag: 'R_START', desc: 'Robot: start the weld program' }, 'B3:0/1': { tag: 'WELDED', desc: 'This part is welded' } },
    paint: { 'I:0/2': { tag: 'PE_GUN', desc: 'Photo-eye under the spray gun' }, 'I:0/3': { tag: 'EXHAUST_OK', desc: 'Booth airflow switch, ON when the exhaust is pulling air' }, 'O:0/1': { tag: 'GUN', desc: 'Spray gun trigger valve' }, 'O:0/2': { tag: 'EXHAUST', desc: 'Booth exhaust fan contactor K2' } },
    inspect: { 'I:0/2': { tag: 'PE_CAM', desc: 'Camera trigger: part under the camera' }, 'I:0/3': { tag: 'BAD', desc: 'Camera result: ON when the part under the camera is bad' }, 'I:0/4': { tag: 'ENCODER', desc: 'Belt encoder: one pulse per 0.2 m of belt travel' }, 'O:0/1': { tag: 'REJECT', desc: 'Reject diverter flap (at 2.0 m past the camera)' }, 'B3:1/0': { tag: 'SR0', desc: 'Shift register bit 0: the 0.2 m slice under the camera' } },
    palletizer: Object.assign({}, PK.IO.palletizer, { 'I:0/2': { tag: 'PE_PICK', desc: 'Photo-eye at the pick point, ON when a part blocks it' }, 'I:0/3': { tag: 'PLACED', desc: 'Robot signal, ON for a moment when a part is placed' }, 'I:0/4': { tag: 'RACK_PRESENT', desc: 'Photo-eye, ON when an empty or part-full rack is in place' }, 'O:0/2': { tag: 'RACK_CONV', desc: 'Rack conveyor motor contactor K2' } })
  };
  function ioFor(t) {
    const io = Object.assign({}, PK.base, IO[t]);
    if (t !== 'palletizer') delete io['I:0/5'];
    if (t === 'press') io['I:0/5'] = IO.press['I:0/5'];
    if (t === 'coil') delete io['O:0/4'];
    if (t === 'palletizer') delete io['I:0/7'];
    // The car parts line runs on Compact GuardLogix controllers: the standard program reads the safety task's status
    io['I:0/14'] = { tag: 'SAFETY_FLT', desc: 'Safety fault present in the safety task (a DCS or the CROUT has a fault code)' };
    io['I:0/15'] = { tag: 'SAFETY_OK', desc: 'Safety OK from the safety task: the CROUT has KS1 and KS2 on' };
    return io;
  }

  // ---------- Machines ----------
  const at = (s, x, tol) => s.line.items.find(b => b.kind === 'part' && b.state === 'belt' && Math.abs(b.x - s.lx(x)) <= tol);
  const inSec = (s, a, b) => s.line.items.filter(x => x.kind === 'part' && x.state === 'belt' && x.x - s.x0 >= a && x.x - s.x0 < b);
  const partBad = b => !b.pressed ? 'not stamped' : b.split ? 'split in the die' : !b.welded ? 'not welded' : b.badWeld ? 'bad weld' : (b.paint || 0) < 0.9 ? 'not painted' : b.flaw ? 'surface flaw' : null;
  const goodPart = b => b.kind === 'part' && !partBad(b) && !b.rejected;
  const inc = (s, key, msg) => { if (!s._ev[key]) { s._ev[key] = true; s.incidents = (s.incidents || 0) + 1; s.events.push(msg); } };
  const DEFS = {
    coil: { first: true,
      init(s) { s.loop = 0.5; s.n = 0; s.cutT = 0; s.incidents = 0; s.gap = A.GAP; s.blankPrev = false; s.coil = 1; },
      inputs(s, I) { I[2] = s.loop < 0.3; I[3] = s.loop > 0.8 && !s.flt.loopSw; },
      step(s, dt, O, air, L) {
        if (O[1]) s.loop += 0.18 * dt;
        if (s.loop > 1.15) { inc(s, 'floor', 'The strip loop has overfilled: steel strip is piling onto the floor.'); s.loop = 1.15; } else if (s.loop < 1) s._ev.floor = false;
        const bl = !!O[2]; s.cutT = Math.max(0, s.cutT - dt); if (!s.weakAir()) s._ev.die = false;
        if (bl && !s.blankPrev) {
          s.cutT = 0.5; // the die's cylinder fills (air.js USE)
          if (s.loop < 0.1) s.once('tight', true, 'The strip is pulled tight: the loop is empty. Blank not cut.');
          else if (s.weakAir()) s.once('die', true, `Only ${s.airBar().toFixed(1)} bar at the machine: the blanking die didn't go through the strip. Blank not cut.`);
          else if (s.v > 0 && !s.line.items.some(b => b.state === 'belt' && Math.abs(b.x - s.lx(0.8)) < A.L + A.GAP)) { s.loop -= 0.12; s.n++; s.coil = Math.max(0, s.coil - 0.0015); L.newItem(s.lx(0.8), { kind: 'part', L: A.L, pressed: false, split: false, welded: false, badWeld: false, paint: 0, flaw: s.n % 9 === 0, rejected: false }); }
        }
        s.blankPrev = bl;
      },
      sound: s => ({ motor: s.v > 0 ? 0.15 : 0, freq: 90, rattle: 0.03, whine: s.out[1] ? 0.1 : 0, wfreq: 160 }) },
    press: {
      init(s) { s.ram = 0; s.person = false; s.incidents = 0; s.gap = A.GAP; s.strokes = 0; s.toggleCurtain = () => { s.person = !s.person; s.events.push(s.person ? 'You reach into the light curtain.' : 'You step back out of the light curtain.'); }; },
      inputs(s, I) { const clear = !s.person && !s.flt.lcAlign; I[2] = s.pe(2.6); I[3] = (clear || !!s.flt.chAon) && !s.flt.chA; I[4] = clear; I[5] = !!s.resetHeld; I[6] = s.ram < 0.03 || s.ram > 0.97; },
      step(s, dt, O, air, L) {
        const go = O[1] && !s.weakAir(); // the clutch needs air
        if (O[1] && !go) s.once('clutch', true, `Only ${s.airBar().toFixed(1)} bar at the machine: the clutch can't hold, so the ram stays where it is.`); else if (go) s._ev.clutch = false;
        if (go) { const was = s.ram; s.ram += dt / 1.0; if (was < 0.5 && s.ram >= 0.5) { const b = at(s, 2.4, 0.15); if (b && !b.pressed) b.pressed = true; else if (!b) s.events.push('The press stroked with no part in the die.'); s.strokes++; } if (s.ram >= 1) s.ram = 0; }
        if (go && s.person) inc(s, 'hurt', 'DANGER: the press ram moved with someone inside the light curtain.'); else if (!s.person) s._ev.hurt = false;
        if (go && s.v > 0) { const b = at(s, 2.4, 0.3); if (b && !b.split) { b.split = true; s.events.push('The press stroked while the part was still moving: it split in the die.'); } }
      },
      hold: (s, b) => false,
      sound: s => ({ motor: s.v > 0 ? 0.15 : 0, freq: 90, rattle: 0.03, whine: s.out[1] ? 0.2 : 0, wfreq: 70 }) },
    weld: {
      init(s) { s.clamp = 0; s.robot = 'ready'; s.rT = 0; s.done = 0; s.incidents = 0; s.gap = A.GAP; s.startPrev = false; s.arm = 0; },
      inputs(s, I) { I[2] = s.pe(2.6); I[3] = s.clamp > 0.95 && !s.flt.clampSw; I[4] = s.robot === 'ready'; I[5] = s.done > 0; },
      step(s, dt, O, air, L) {
        const b = at(s, 2.4, 0.15);
        s.clamp = Math.max(0, Math.min(1, s.clamp + (O[1] && air && b ? s.airK() : -1) * dt / 0.4));
        const st = !!O[2]; s.done = Math.max(0, s.done - dt);
        if (st && !s.startPrev && s.robot === 'ready') { s.robot = 'busy'; s.rT = 0; s.part = b || null; if (!b) s.events.push('The robot was started with no part in the fixture. It welded thin air.'); }
        s.startPrev = st;
        if (s.robot === 'busy') {
          s.rT += dt; s.arm = Math.min(1, s.rT / 0.5);
          if (s.clamp < 0.9 && s.part) { inc(s, 'crash', 'CRASH: the robot torch hit a part that was not clamped. The robot has stopped.'); s.part.badWeld = true; s.part.welded = true; s.robot = 'fault'; s.rT = 0; }
          else if (s.rT >= A.WELD_S) { if (s.part) { s.part.welded = true; if (s.flt.tip) s.part.badWeld = true; if (s.weakAir()) { s.part.badWeld = true; s.events.push(`Only ${s.airBar().toFixed(1)} bar at the machine: the clamps let the part move, so the weld is bad.`); } } s.robot = 'ready'; s.done = 0.3; s.part = null; s._ev.crash = false; }
        } else s.arm = Math.max(0, s.arm - dt * 2);
        if (s.robot === 'fault') { s.rT += dt; if (s.rT > 6) { s.robot = 'ready'; s.events.push('The robot has been reset by the robot technician after the crash.'); } }
        if (s.clamp > 0.95 && s.v > 0 && b) s.once('drag', true, 'The belt ran with the clamps closed: the part was dragged out of the fixture.'); else s._ev.drag = false;
      },
      sound: s => ({ motor: s.v > 0 ? 0.15 : 0, freq: 90, rattle: 0.03, whine: s.robot === 'busy' ? 0.15 : 0, wfreq: 300, hiss: s.robot === 'busy' && s.rT > 0.5 ? 0.15 : 0 }) },
    paint: {
      init(s) { s.ex = 0; s.gunT = 0; s.runT = 0; s.incidents = 0; s.gap = A.GAP; },
      inputs(s, I) { I[2] = s.pe(2.5); I[3] = s.ex > 0.9 && !s.flt.filter; },
      step(s, dt, O, air, L) {
        s.ex = O[2] ? Math.min(1, s.ex + dt / 2) : Math.max(0, s.ex - dt / 3);
        if (O[0]) s.runT += dt; if (O[1]) s.gunT += dt;
        if (O[1] && (s.ex < 0.9 || s.flt.filter)) inc(s, 'solvent', 'DANGER: spraying paint with no booth exhaust. Solvent vapour is building up.'); else if (!O[1]) s._ev.solvent = false;
        if (O[1] && air) for (const b of inSec(s, 2.2, 2.8)) b.paint = Math.min(1.2, (b.paint || 0) + dt / 0.5 * (s.flt.nozzle || s.weakAir() ? 0.4 : 1));
        for (const b of inSec(s, 3.0, 99)) if (!b.pchk) { b.pchk = true; if ((b.paint || 0) < 0.9) s.events.push('A part left the booth with thin paint.'); }
      },
      sound: s => ({ motor: s.v > 0 ? 0.15 : 0, freq: 90, rattle: 0.03, whine: s.ex * 0.15, wfreq: 200, hiss: s.out[1] ? 0.2 : 0 }) },
    inspect: {
      init(s) { s.flap = 0; s.rejBad = 0; s.rejGood = 0; s.gap = A.GAP; s.encN = 0; },
      inputs(s, I) { const b = at(s, 1.0, 0.2); I[2] = !!b; I[3] = !!b && !!partBad(b); const ph = Math.floor(s.beltPos / (A.ENC / 2)); I[4] = ph % 2 === 0 && !(s.flt.enc && Math.floor(ph / 2) % 3 === 0); },
      step(s, dt, O, air, L) {
        s.flap = Math.max(0, Math.min(1, s.flap + (O[1] && air ? s.airK() : -1) * dt / 0.1));
        if (s.flap > 0.8) { const b = at(s, 3.0, 0.12); if (b) { b.state = 'rej'; b.t = 0; b.rejected = true; L.stats.rejected++; if (partBad(b)) s.rejBad++; else { s.rejGood++; L.stats.falseRej++; } } }
      },
      sound: s => ({ motor: s.v > 0 ? 0.15 : 0, freq: 90, rattle: 0.03, hiss: s.out[1] ? 0.1 : 0 }) }
  };
  Object.assign(PK.DEFS, DEFS);

  // ---------- Known-good programs ----------
  function program(type, o) {
    o = o || {}; const R = [];
    if (type === 'coil') {
      R.push(runRung(false));
      R.push(ote('Belt runs while the press is ready', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/7')]], 'O:0/0'));
      R.push(ton('Cut a blank every 1.5 s', [[c('XIC', 'O:0/0'), c('XIO', 'T4:0/DN')]], 'T4:0', 1500));
      R.push(ote('Blanking die', [[c('XIC', 'T4:0/DN')]], 'O:0/2'));
      if (o.always) R.push(ote('Uncoiler runs while running', [[c('XIC', 'B3:0/0')]], 'O:0/1'));
      else {
        R.push(otl('Loop too short: start the uncoiler', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/2')]], 'B3:0/1'));
        R.push(otu('Loop deep enough (or stopped): stop it', [[c('XIC', 'I:0/3')], [c('XIO', 'B3:0/0')]], 'B3:0/1', [[0, 0], [0, 1]]));
        R.push(ote('Uncoiler motor', [[c('XIC', 'B3:0/1')]], 'O:0/1'));
      }
      R.push(...lights(false));
    }
    if (type === 'press') {
      // The safety task in GLX1 watches the light curtain and the E-stop and cuts the clutch/brake valve and KS1/KS2 itself.
      // This program only reads SAFETY_OK: it drops RUN, holds its place in the cycle and needs RESET and START.
      R.push(runRung(false));
      R.push(ote('Belt runs unless a part waits in the die', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/7'), c('XIO', 'I:0/2')], [null, null, c('XIC', 'B3:0/3')]], 'O:0/0', [[0, 2], [0, 3]]));
      R.push(ready());
      R.push(otl('Part in the die, ram at the top, belt stopped: start a stroke', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/2'), c('XIO', 'B3:0/3'), c('XIO', 'B3:0/4'), c('XIC', 'I:0/6'), c('XIO', 'O:0/0')]], 'B3:0/4'));
      R.push(otl('Ram has left the top', [[c('XIC', 'B3:0/4'), c('XIO', 'I:0/6')]], 'B3:0/5'));
      R.push(otl('Back at the top: part stamped', [[c('XIC', 'B3:0/5'), c('XIC', 'I:0/6')]], 'B3:0/3'));
      R.push(otu('Cycle over', [[c('XIC', 'B3:0/3')]], 'B3:0/4'));
      R.push(otu('Cycle over', [[c('XIC', 'B3:0/3')]], 'B3:0/5'));
      R.push(ote('Stroke while running (a safety stop drops RUN and holds the ram)', [[c('XIC', 'B3:0/4'), c('XIC', 'B3:0/0')]], 'O:0/1'));
      R.push(otu('Part gone', [[c('XIO', 'I:0/2')]], 'B3:0/3'));
      R.push(ote('Green: running', [[c('XIC', 'B3:0/0')]], 'O:0/5'));
      R.push(ote('Amber: waiting', [[c('XIC', 'B3:0/0'), c('XIO', 'I:0/7')]], 'O:0/6'));
      R.push(ote('Red: safety fault, or the safety circuit is open', [[c('XIC', 'I:0/14')], [c('XIO', 'I:0/15')]], 'O:0/7', [[0, 0], [0, 1]]));
    }
    if (type === 'weld') {
      R.push(runRung(false));
      if (o.timed) {
        R.push(ote('Belt runs unless a part waits in the fixture', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/7'), c('XIO', 'I:0/2')], [null, null, c('XIC', 'B3:0/1')]], 'O:0/0', [[0, 2], [0, 3]]));
        R.push(ote('Clamp the part', [[c('XIC', 'I:0/2'), c('XIO', 'B3:0/1')]], 'O:0/1'));
        R.push(ton('Start the robot after 0.2 s', [[c('XIC', 'O:0/1')]], 'T4:0', 200));
        R.push(ote('Robot start', [[c('XIC', 'T4:0/DN')]], 'O:0/2'));
        R.push(ton('Weld time 1.6 s', [[c('XIC', 'O:0/1')]], 'T4:1', 1600));
        R.push(otl('Welded', [[c('XIC', 'T4:1/DN')]], 'B3:0/1'));
      } else {
        R.push(ote('Belt runs unless a part waits; after welding, wait for the clamps to open', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/7'), c('XIO', 'I:0/2')], [null, null, c('XIC', 'B3:0/1'), c('XIO', 'I:0/3')]], 'O:0/0', [[0, 2], [0, 4]]));
        R.push(otl('Robot says done: welded (before the clamp rung, so the robot is not started again)', [[c('XIC', 'I:0/5'), c('XIC', 'I:0/2')]], 'B3:0/1'));
        R.push(ote('Clamp the part until it is welded', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/2'), c('XIO', 'B3:0/1')]], 'O:0/1'));
        R.push(ote('Robot start: clamped and robot ready', [[c('XIC', 'O:0/1'), c('XIC', 'I:0/3'), c('XIC', 'I:0/4')]], 'O:0/2'));
      }
      R.push(ready());
      R.push(otu('Part gone', [[c('XIO', 'I:0/2')]], 'B3:0/1'));
      R.push(...lights(false, [c('XIC', 'B3:0/0'), c('XIO', 'I:0/4')]));
    }
    if (type === 'paint') {
      R.push(runRung(false));
      R.push(ote('Belt runs while inspection is ready', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/7')]], 'O:0/0'));
      R.push(ready());
      if (o.always) R.push(ote('Spray while running', [[c('XIC', 'B3:0/0')]], 'O:0/1'));
      else {
        R.push(ote('Exhaust fan runs while running', [[c('XIC', 'B3:0/0')]], 'O:0/2'));
        R.push(ote('Spray only when a part is under the gun and the exhaust is pulling', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/3'), c('XIC', 'I:0/2')]], 'O:0/1'));
      }
      R.push(...lights(false, [c('XIC', 'B3:0/0'), c('XIO', 'I:0/3')]));
    }
    if (type === 'inspect') {
      R.push(runRung(false));
      R.push(ote('Belt runs while the rack loader is ready', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/7')]], 'O:0/0'));
      R.push(ready());
      if (o.direct) R.push(ote('Reject when the camera says bad', [[c('XIC', 'I:0/3')]], 'O:0/1'));
      else {
        R.push(rung('Every encoder pulse: shift the camera result in', [[c('XIC', 'I:0/4')]], { op: 'BSL', addr: 'B3:1', src: 'I:0/3', pre: 16 }));
        R.push(ote('Bad slice has reached the diverter (10 pulses = 2.0 m)', [[c('XIC', 'B3:1/10')]], 'O:0/1'));
      }
      R.push(...lights(false));
    }
    if (type === 'palletizer') return PK.program('palletizer', o);
    return { version: 1, rungs: R };
  }

  // ---------- Benches ----------
  const LINE = { v: A.V, gap: A.GAP, ideal: A.IDEAL_S, goodCase: goodPart, labels: { items: 'brackets', item: 'bracket', units: 'racks' } };
  const part = x => Object.assign({ kind: 'part', L: A.L, pressed: true, split: false, welded: true, badWeld: false, paint: 1, flaw: false, rejected: false }, x || {});
  Object.assign(PK.FEED_ITEM, { press: () => part({ pressed: false, welded: false, paint: 0 }), weld: () => part({ welded: false, paint: 0 }), paint: () => part({ paint: 0 }), inspect: n => part({ flaw: n % 4 === 0 }) });
  const bench = (t, gap) => PK.bench(t, { line: LINE, gap: gap || 1.2 });
  const startOnly = [{ t: 0.5, set: { 0: true } }, { t: 0.8, set: { 0: false } }];
  const outP = s => (s.outItems || []).filter(b => b.kind === 'part');
  const WO = {
    coil: [{ id: 'a1a', num: 'WO-11101', title: 'Loop control on the uncoiler', from: 'Press shop lead',
      brief: 'The uncoiler runs all the time the line runs, so the strip loop in the pit keeps growing until steel strip piles onto the floor. Control it with the two loop sensors: start the uncoiler when LOOP_LOW comes on, stop it when LOOP_HIGH comes on.',
      req: ['OTL UNCOILING (B3:0/1) on LOOP_LOW; OTU on LOOP_HIGH or not running.', 'UNCOIL = UNCOILING.', 'No strip on the floor, no tight strip.'],
      learn: ['A strip loop decouples a heavy, slow uncoiler from a fast, stop-start feeder. Two sensors with a gap between them stop the uncoiler starting and stopping every second.'],
      hints: ['Rung: RUN, LOOP_LOW to OTL UNCOILING. Rung: LOOP_HIGH (branch XIO RUN) to OTU UNCOILING. Rung: UNCOILING to UNCOIL.'],
      starter: program('coil', { always: true }), answer: program('coil'),
      test: { kind: 'run', seconds: 90, script: startOnly,
        checks: s => [[outP(s).length >= 20, `${outP(s).length} blanks cut`, `Only ${outP(s).length} blanks were cut.`], [s.incidents === 0, 'No strip on the floor', 'The strip loop overfilled onto the floor.'], [!s._ev.tight, 'Strip never pulled tight', 'The loop ran empty.']] } }],
    press: [{ id: 'a2s', num: 'WO-11201', setup: 'glx', title: 'Set up the press safety task', from: 'Safety engineer',
      brief: 'The press has a Compact GuardLogix safety controller, GLX1. The light curtain\'s two OSSD outputs go to the safety input card. In the safety task, one DCS instruction (Dual Channel Input Stop) checks the curtain, another checks the E-stop, and a CROUT instruction drives the safety contactors KS1 and KS2 and checks their mirror contacts. The integrator left the configuration half done. Check the wiring and the instruction settings, then run the validation tests.',
      req: ['OSSD1 and OSSD2 on their own points, with no test source.', 'DCS_LC: Equivalent, a short discrepancy time, Manual restart.', 'CROUT: Negative feedback from the NC mirror contacts, a reaction time the contactors can meet, actuated by the E-stop AND the curtain.', 'Every validation test passes.'],
      learn: ['A light curtain\'s OSSDs (output signal switching devices) are two PNP outputs that both switch off when a beam is broken. They pulse themselves off for a fraction of a millisecond to check for shorts, so the input points must not add test pulses of their own.',
        'Discrepancy time: the two channels never switch at exactly the same moment, so a short window is allowed. A longer window than needed only delays catching a broken wire.',
        'CROUT checks that each contactor did what it was told. With Negative feedback the mirror contact must be ON while the contactor is off. A welded KS1 shows up as fault 16#5007, and the press cannot be reset until KS1 is replaced.',
        'Cold start: after power-up the safety task wants the E-stop tested (pressed and pulled out) before the first RESET. You will see this after every lockout on this line.'],
      hints: ['Run the validation and read the first failure.', 'OSSDs to In2 and In3, Test Source None. DCS_LC Equivalent, 50 ms, Manual restart.', 'CROUT: Negative feedback, 250 ms, actuate DCS_ESTOP.O1 AND DCS_LC.O1.'],
      test: { kind: 'setup' } }],
    weld: [{ id: 'a3a', num: 'WO-11301', title: 'Robot handshake', from: 'Robot technician',
      brief: 'The weld cell starts the robot on a timer and opens the clamps on another timer. If the clamps are slow the robot starts on a loose part, and the clamps open while it is still welding: the torch crashes. Do it with the robot\'s handshake signals: start the robot only when CLAMPED and R_READY; the part is WELDED when the robot sends R_DONE; and the belt only moves the part on after the clamps have opened.',
      req: ['CLAMP while a part is in and not WELDED.', 'R_START = CLAMP, CLAMPED, R_READY.', 'OTL WELDED on R_DONE; belt waits for XIO CLAMPED.', 'No crashes, every part welded.'],
      learn: ['A robot is its own computer. The PLC never tells it how to move, only when to go, and listens for ready, busy, done and fault. That handshake is the same with any robot brand.'],
      hints: ['Delete the timers. R_START rung: CLAMP, CLAMPED, R_READY.', 'Rung: R_DONE, PE_FIX to OTL WELDED. Put it above the CLAMP rung: rungs run top to bottom, so CLAMP drops in the same scan and the robot is not started twice. Belt branch: WELDED, XIO CLAMPED.'],
      starter: program('weld', { timed: true }), answer: program('weld'),
      test: { kind: 'run', seconds: 80, script: startOnly,
        checks: s => { const out = outP(s), bad = out.filter(b => !b.welded || b.badWeld).length; return [[out.length >= 8, `${out.length} parts welded`, `Only ${out.length} parts came out.`], [(s.incidents || 0) === 0, 'No robot crashes', 'The robot crashed into a loose part.'], [bad === 0, 'Every weld good', `${bad} parts had no weld or a bad weld.`]]; } } }],
    paint: [{ id: 'a4a', num: 'WO-11401', title: 'Spray only parts, only with the exhaust on', from: 'Paint shop / EHS',
      brief: 'The paint gun sprays all the time the line runs, even between parts, and nobody switches the booth exhaust fan on. Paint costs money and solvent vapour in a closed booth can catch fire. Run the exhaust fan, spray only when EXHAUST_OK proves air is moving and PE_GUN sees a part.',
      req: ['EXHAUST while running.', 'GUN = RUN, EXHAUST_OK, PE_GUN.', 'Every part painted; gun on less than half the run time; never without exhaust.'],
      learn: ['Proving a condition with a sensor (airflow switch), not just switching on the fan, is a basic safety principle: the fan contactor can be on with a broken belt.'],
      hints: ['Rung: RUN to EXHAUST. Change the GUN rung to RUN, EXHAUST_OK, PE_GUN.'],
      starter: program('paint', { always: true }), answer: program('paint'),
      test: { kind: 'run', seconds: 60, script: startOnly,
        checks: s => { const out = outP(s), thin = out.filter(b => (b.paint || 0) < 0.9).length, f = s.runT ? s.gunT / s.runT : 1; return [[out.length >= 6, `${out.length} parts through`, 'Too few parts.'], [(s.incidents || 0) === 0, 'Never sprayed without exhaust', 'The gun sprayed with no exhaust.'], [thin === 0, 'Every part painted', `${thin} parts had thin paint.`], [f < 0.5, `Gun on ${Math.round(f * 100)}% of the time`, `The gun was on ${Math.round(f * 100)}% of the time.`]]; } } }],
    inspect: [{ id: 'a5a', num: 'WO-11501', title: 'Track parts on the encoder', from: 'Quality',
      brief: 'The camera is 2.0 m before the reject diverter. The parts are not evenly spaced, so there is no timing screw to count on: the belt has an encoder that pulses every 0.2 m. Shift the camera result into B3:1 on every encoder pulse; a bad part reaches the diverter 10 pulses later.',
      req: ['BSL B3:1, Bit in BAD, Length 16, on ENCODER.', 'REJECT = B3:1/10.', 'No bad parts get through, no good parts rejected.'],
      learn: ['Tracking on an encoder works whatever the spacing: each bit is a 0.2 m slice of belt, not a part. A part 0.4 m long fills two slices, so the diverter stays open for both.', 'If the encoder slips, every tracked part ends up in the wrong place. Encoder couplings are a classic breakdown.'],
      hints: ['Rung: ENCODER to BSL B3:1, Bit in BAD, Length 16.', 'REJECT rung: XIC B3:1/10.'],
      starter: program('inspect', { direct: true }), answer: program('inspect'),
      test: { kind: 'run', seconds: 60, script: startOnly,
        checks: s => { const out = outP(s), bad = out.filter(b => partBad(b)).length; return [[out.length + s.rejBad + s.rejGood >= 12, `${out.length + s.rejBad + s.rejGood} parts inspected`, 'Too few parts.'], [bad === 0, 'No bad parts got through', `${bad} bad parts got past the diverter.`], [s.rejGood === 0, 'No good parts rejected', `${s.rejGood} good parts were rejected.`]]; } } }],
    palletizer: PK.WO.palletizer.map(w => { const o = PK.reword(w, [[/\bcases\b/g, 'brackets'], [/\bCases\b/g, 'Brackets'], [/\bcase\b/g, 'bracket'], [/\bCase\b/g, 'Bracket'], [/\bpallets\b/g, 'racks'], [/\bpallet\b/g, 'rack'], [/\bPallet\b/g, 'Rack'], [/\bPAL_/g, 'RACK_'], [/\bpalletizer\b/g, 'rack loader'], [/\bwrapper\b/g, 'vision station']]);
      return Object.assign(o, { id: 'a6a', num: 'WO-11601', from: 'Shipping', brief: 'Finished brackets arrive from inspection and the robot loads them into shipping racks. ' + o.brief }); })
  };
  WO.coil[0].test.Sim = bench('coil');
  WO.press[0].test.Sim = bench('press', 1.4);
  WO.weld[0].test.Sim = bench('weld', 1.4);
  WO.paint[0].test.Sim = bench('paint', 1.6);
  WO.inspect[0].test.Sim = (() => { const S = PK.bench('inspect', { line: LINE, gap: 0.9 }); return class { constructor() { const s = new S(); const L = s.line, f = L.opts.feed; let k = 0; f.gapFn = true; const base = L.feed.bind(L); L.feed = dt => { f.gap = [0.75, 1.1, 0.8, 1.4, 0.95][k % 5]; const n = f.fed || 0; base(dt); if ((f.fed || 0) !== n) k++; }; return s; } }; })();

  // ---------- Breakdowns ----------
  const V = on => on ? '24 V DC' : '0 V DC';
  const fl = (id, cell, level, title, call, hint, part, action, key, print, extra) => Object.assign({ id, print, cell, level, title, call, hint, fix: { part, action }, inject(m) { m.sim.flt[key] = true; }, repair(m) { m.sim.flt[key] = false; } }, key === 'dsWire' ? { fixed(m) { return !m.sim.flt.dsWire; } } : {}, extra || {});
  const FAULTS = [
    fl('a2-align', 'a2', 1, 'Light curtain knocked out of line', 'The press has stopped with its red light on. Nobody is near it, and RESET does nothing.',
      'LC_A and LC_B (the safety card\'s In2 and In3) are both off with nobody in the curtain, so DCS_LC is off. A forklift clipped the receiver column. Lock out, dump the air, realign the curtain until all beams are green. Then, after the power is back: press and pull out the E-stop (the safety task wants it tested after power-up), press RESET, then START.', 'curtain', 'realign', 'lcAlign', 'I:0/3'),
    fl('a3-clampsw', 'a3', 1, 'Clamp prox out of adjustment', 'The weld cell is stuck: the clamps are shut on a part but the robot never starts.',
      'CLAMP (O:0/1) is on and the clamps are visibly closed, but CLAMPED (I:0/3) is off, so R_START never comes on. The prox has backed out of its bracket. Lock out, dump the air, set it 2 mm from the clamp arm.', 'clampsw', 'adjust', 'clampSw', 'I:0/3'),
    fl('a4-filter', 'a4', 1, 'Booth exhaust filter clogged', 'The paint booth has stopped spraying. Unpainted parts are coming out.',
      'EXHAUST (O:0/2) is on and the fan is running, but EXHAUST_OK (I:0/3) is off: the exhaust filters are clogged with overspray, so the airflow switch never makes. Lock out, change the filters.', 'filters', 'replace', 'filter', 'I:0/3'),
    fl('a6-paleye', 'a6', 1, 'Rack eye knocked out of line', 'The rack loader stopped picking. Parts are backing up into inspection.',
      'There is an empty rack in place, but RACK_PRESENT (I:0/4) is off. A forklift bumped the photo-eye bracket. Realign it.', 'paleye', 'realign', 'palEye', 'I:0/4'),
    fl('a1-loopsw', 'a1', 2, 'Loop high sensor dirty', 'Steel strip is piling up out of the loop pit at the coil feeder.',
      'LOOP_HIGH (I:0/3) never comes on, so the uncoiler never stops. The sensor lens is covered in mill oil and dust. Lock out, dump the air, clean it.', 'loopsw', 'clean', 'loopSw', 'I:0/3'),
    fl('a2-chA', 'a2', 2, 'Light curtain channel A failed', 'The press has stopped with a red light. Pressing RESET does nothing.',
      'LC_A (the safety card\'s In2) stays off with the curtain clear, while LC_B (In3) is on. DCS_LC shows fault 16#4001 (channel B active, channel A safe) and will not reset while the channels disagree. The receiver\'s OSSD1 output has failed. Lock out, dump the air, replace the receiver. With the power back: press and pull out the E-stop, press RESET, then START.', 'curtain', 'replace', 'chA', 'I:0/3'),
    fl('a4-nozzle', 'a4', 2, 'Spray gun nozzle partly blocked', 'Inspection is rejecting a lot of parts for thin paint.',
      'GUN (O:0/1) fires on every part, but the spray pattern is narrow and spitting. Dried paint in the nozzle. Lock out, dump the air, clean the nozzle.', 'gun', 'clean', 'nozzle', 'O:0/1'),
    fl('a3-tip', 'a3', 3, 'Worn weld tip', 'Inspection is rejecting welded parts. The weld cell looks like it is working normally.',
      'The robot runs its program and sends R_DONE, but the welds are porous: the contact tip is worn oval and spatter-blocked. Lock out the cell, replace the contact tip.', 'torch', 'replace', 'tip', 'I:0/5'),
    fl('a5-enc', 'a5', 3, 'Encoder coupling slipping', 'Inspection is letting bad parts through and throwing good ones in the reject bin.',
      'ENCODER (I:0/4) misses pulses (count them against a tape measure on the belt): the coupling set screw is loose, so the shift register falls behind the parts. Lock out, tighten the coupling.', 'encoder', 'tighten', 'enc', 'I:0/4'),
    fl('a1-dswire', 'a1', 3, 'Broken handshake wire', 'The coil feeder will not run. The press is running and ready.',
      'The press turns its READY output (Local:2:O.Pt04.Data) on, but at the coil feeder DS_READY (I:0/7) is 0 V. The handshake wire has come out of its terminal. Measure both ends, lock out, dump the air, reconnect it.', 'panel', 'rewire', 'dsWire', 'I:0/7')
  ];
  const panelPart = names => ({ name: 'Control panel wiring', actions: [['rewire', 'Reconnect a loose wire']],
    look: s => s.flt.dsWire ? 'The DS_READY wire from the next machine (terminal I:0/7) has pulled out of its terminal.' : 'All the terminal screws are tight.',
    meter: (s, m) => { const i = s.inputs(); return names.map(([n, k]) => ['PLC terminal I:0/' + k + ' ' + n, P.wiring && m ? P.wiring.volts(m, 'I:0/' + k) : V(i[k])]).concat(s.next() ? [['Handshake wire at the next machine\'s READY terminal', V(s.next().readyOut)]] : []); } });
  const part2 = (name, act, bad, good, meter) => ({ name, actions: act, look: s => bad(s) || good(s), meter });
  const PB = {
    coil: { loopsw: part2('Loop pit sensors', [['clean', 'Clean the sensor'], ['replace', 'Replace the sensor']], s => s.flt.loopSw && 'The LOOP_HIGH sensor lens is coated in oil and dust.', () => 'Both loop sensors are clean; their LEDs follow the strip.', s => [['LOOP_LOW', V(s.inputs()[2])], ['LOOP_HIGH', V(s.inputs()[3])], ['Loop depth', Math.round(s.loop * 100) + ' %']]),
      panel: panelPart([['START', 0], ['STOP', 1], ['LOOP_LOW', 2], ['LOOP_HIGH', 3], ['DS_READY', 7]]) },
    press: { curtain: part2('Light curtain', [['realign', 'Realign the curtain'], ['replace', 'Replace the receiver']], s => (s.flt.lcAlign && 'The receiver column is twisted on its base; all the beam LEDs are red.') || (s.flt.chA && 'All beams are clear, but the channel A output LED on the receiver is off while channel B is on. OSSD A has failed.'), () => 'All beams green; both channels follow your hand.', s => [['LC_A', V(s.inputs()[3])], ['LC_B', V(s.inputs()[4])]]),
      panel: panelPart([['START', 0], ['STOP', 1], ['PE_DIE', 2], ['LC_A', 3], ['LC_B', 4], ['RESET', 5], ['TOP', 6], ['DS_READY', 7]]) },
    weld: { clampsw: part2('Clamp prox', [['adjust', 'Adjust the prox'], ['replace', 'Replace the prox']], s => s.flt.clampSw && 'The clamp is shut, but the prox sits 8 mm away from the clamp arm. Its LED is off.', () => 'The prox LED lights when the clamp closes.', s => [['CLAMPED', V(s.inputs()[3])]]),
      torch: part2('Weld torch', [['replace', 'Replace the contact tip'], ['clean', 'Clean the nozzle']], s => s.flt.tip && 'The contact tip bore is worn oval and the nozzle is full of spatter.', () => 'The contact tip is round and clean.', s => [['Robot', s.robot]]),
      panel: panelPart([['START', 0], ['STOP', 1], ['PE_FIX', 2], ['CLAMPED', 3], ['R_READY', 4], ['R_DONE', 5], ['DS_READY', 7]]) },
    paint: { filters: part2('Booth exhaust filters', [['replace', 'Change the filters']], s => s.flt.filter && 'The filter pads are caked solid with overspray. Hardly any air goes through.', () => 'The filters are clean.', s => [['EXHAUST_OK', V(s.inputs()[3])], ['Fan', s.out[2] ? 'Running' : 'Off']]),
      gun: part2('Spray gun', [['clean', 'Clean the nozzle'], ['replace', 'Replace the gun']], s => s.flt.nozzle && 'Dried paint is crusted in the nozzle; the fan pattern is narrow and spits.', () => 'The spray pattern is even.', s => [['GUN valve', V(s.out[1])]]),
      panel: panelPart([['START', 0], ['STOP', 1], ['PE_GUN', 2], ['EXHAUST_OK', 3], ['DS_READY', 7]]) },
    inspect: { encoder: part2('Belt encoder', [['tighten', 'Tighten the coupling'], ['replace', 'Replace the encoder']], s => s.flt.enc && 'The coupling set screw is loose: the encoder shaft slips behind the belt pulley.', () => 'The coupling is tight.', s => [['ENCODER', V(s.inputs()[4])]]),
      panel: panelPart([['START', 0], ['STOP', 1], ['PE_CAM', 2], ['BAD', 3], ['ENCODER', 4], ['DS_READY', 7]]) },
    palletizer: Object.assign({}, PK.PARTS.k7, { pallet: Object.assign({}, PK.PARTS.k7.pallet, { name: 'Rack and its load' }) })
  };
  const PARTS = {}; TYPES.forEach((t, i) => { PARTS['a' + (i + 1)] = PB[t]; });
  if (root.PLCF && root.PLCF.faults) Object.assign(root.PLCF.faults.PARTS, PARTS);

  // ---------- The plant ----------
  const LOADS = t => [{ k: 'K1', ol: 'OL1', load: 'M1', what: NAMES[t].toUpperCase() + ' CONVEYOR', rating: '0.55 kW  FLA 1.4 A', out: 'O:0/0' }]
    .concat(t === 'coil' ? [{ k: 'K2', ol: 'OL2', load: 'M2', what: 'UNCOILER', rating: '7.5 kW', out: 'O:0/1' }] : [])
    .concat(t === 'paint' ? [{ k: 'K2', ol: 'OL2', load: 'M2', what: 'BOOTH EXHAUST FAN', rating: '5.5 kW', out: 'O:0/2' }] : [])
    .concat(t === 'palletizer' ? [{ k: 'K2', ol: 'OL2', load: 'M2', what: 'RACK CONVEYOR', rating: '0.55 kW', out: 'O:0/2' }] : []);
  const PLAN = PK.PLAN;
  function machines() {
    const line = new PK.Line(TYPES, Object.assign({ ext: PLAN.ext }, LINE));
    return TYPES.map((t, i) => ({ id: 'a' + (i + 1), kind: 'station', st: t, mod: 'carparts', name: `${i + 1}: ${NAMES[t]}`, short: NAMES[t], origin: [PLAN.place[i][0], PLAN.place[i][1]], rot: PLAN.place[i][2], turn: PLAN.turns[i] || null, link: PLAN.turns[i] ? 0 : (PLAN.ext[i] || 0),
      io: ioFor(t), wos: WO[t], init: [], good: program(t), loads: LOADS(t), sim: line.stations[i], Sim: WO[t][0].test.Sim, line, air: t !== 'palletizer' }));
  }
  const counters = m => { const c = PK.counters(m); const inc = m.line.stations.reduce((a, s) => a + (s.incidents || 0), 0); return { a: c.a, bad: c.bad + inc }; };
  const runningOK = (m, b) => { const c = counters(m); return c.bad <= b.bad && c.a >= b.a + 2; };
  function readout(m) {
    const s = m.sim, rows = [], B = m.plc ? m.plc.B : [];
    if (m.st === 'coil') rows.push(['Strip loop', Math.round(s.loop * 100) + ' %', s.loop > 1 || s.loop < 0.1 ? 'bad' : ''], ['Uncoiler', s.out[1] ? 'Running' : 'Off'], ['Blanks cut', s.n]);
    if (m.st === 'press') rows.push(['Light curtain', s.person ? 'BROKEN' : 'Clear', s.person ? 'warm' : ''], ['Strokes', s.strokes]);
    if (m.st === 'weld') rows.push(['Robot', s.robot === 'fault' ? 'CRASHED' : s.robot === 'busy' ? 'Welding' : 'Ready', s.robot === 'fault' ? 'bad' : ''], ['Clamps', s.clamp > 0.95 ? 'Closed' : s.clamp < 0.05 ? 'Open' : 'Moving']);
    if (m.st === 'paint') rows.push(['Exhaust', s.inputs()[3] ? 'Proven' : 'NO AIRFLOW', s.inputs()[3] ? '' : 'warm'], ['Gun', s.out[1] ? 'Spraying' : 'Off'], ['Paint use', s.runT ? Math.round(s.gunT / s.runT * 100) + '% of run time' : '-']);
    if (m.st === 'inspect') rows.push(['Rejected (bad / good)', s.rejBad + ' / ' + s.rejGood, s.rejGood ? 'bad' : ''], ['Register', m.plc && m.plc.R ? m.plc.R.slice(0, 12).map(b => b ? '1' : '0').join('') : '-']);
    return rows;
  }

  const api = { CARPARTS: { A, TYPES, NAMES, IO, ioFor, DEFS, program, WO, FAULTS, PARTS, machines, counters, runningOK, readout, goodPart, partBad, PLAN, lineToWorld: PK.lineToWorld } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PLCF = Object.assign(root.PLCF || {}, api);
  if (root.PLCF && root.PLCF.PLANTS) { const p = root.PLCF.PLANTS.find(x => x.id === 'carparts'); if (p) p.built = true; }
})(typeof window !== 'undefined' ? window : globalThis);
