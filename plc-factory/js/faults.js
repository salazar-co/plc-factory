/* PLC Factory - breakdown faults for shifts, and what you see when you inspect a part.
 * DOM-free: runs in the browser (window.PLCF) or Node (module.exports) for tests.
 * A machine object here is { id, sim, plc, prog } (prog = the shift's known-good program). */
(function (root) {
  'use strict';
  const P = root.PLCF || {};
  const V = on => on ? '24 V' : '0 V';

  // The working program each cell runs at the start of a shift (the last finished work order).
  function goodProgram(cell, W) {
    const pick = { c1: [W.WORK_ORDERS, 2], c2: [W.SORTER_WO, 1], c3: [W.PAL_WO, 2], c4: [W.MIX_WO, 2], c5: [W.LAB_WO, 3], c6: [W.WRAP_WO, 2] }[cell];
    return JSON.parse(JSON.stringify(pick[0][pick[1]].answer));
  }

  // Production counters, to judge "running correctly again" after a fix.
  function counters(m) {
    const s = m.sim;
    if (m.id === 'c1') return { a: s.shipped, bad: s.trips };
    if (m.id === 'c2') return { a: s.rejected - s.wrong, b: s.good, bad: s.escaped + s.wrong };
    if (m.id === 'c3') return { a: s.placed, bad: s.dropped + s.crashes };
    if (m.id === 'c5') return { a: s.good, bad: s.missed + s.crooked + s.vfd.trips };
    if (m.id === 'c6') return { a: s.good, bad: s.loose + s.torn + s.burnt + s.crushed };
    // a batch that drained below 50 °C never got its heat (the good program holds it at 60 °C or more while it mixes)
    const cold = (s.batchLog || []).filter(b => b.temp !== null && b.temp < 50).length;
    return { a: s.batches, bad: s.badBatches + (s.spilled > 0 ? 1 : 0) + cold };
  }
  // Has the machine produced good work since `base`, with nothing going wrong?
  function runningOK(m, base) {
    const c = counters(m);
    if (c.bad > base.bad) return false;
    if (m.id === 'c1') return c.a >= base.a + 2;
    if (m.id === 'c2') return c.a >= base.a + 1 && c.b >= base.b + 1;
    if (m.id === 'c3' || m.id === 'c5' || m.id === 'c6') return c.a >= base.a + 2;
    return c.a >= base.a + 1;
  }
  function brokeAgain(m, base) { return counters(m).bad > base.bad; }

  // level: 1 Apprentice and up, 2 Technician and up, 3 Controls engineer only.
  // fix: { part, action } done at the machine (needs lockout), or { program: true }.
  const FAULTS = [
    { id: 'c1-jam', print: 'I:0/3', cell: 'c1', level: 1, title: 'Box jam',
      call: 'Cell 1 has stopped and the red light is on. Boxes are not reaching the packer.',
      hint: 'A box is wedged halfway down the belt and the motor overloaded pushing against it. Lock out, clear the jam at the belt, reset OL1 in the control panel, then restart.',
      fix: { part: 'belt', action: 'clearjam' },
      inject(m) { m.sim.flt.jam = true; }, repair(m) { m.sim.flt.jam = false; } },
    { id: 'c1-pe', print: 'I:0/2', cell: 'c1', level: 1, title: 'Photo-eye out of line',
      call: 'Cell 1: boxes are slamming into the end stop and the belt never stops for the packer.',
      hint: 'PE1 never comes on, even with a box in front of it. Look at the photo-eye. It has been knocked out of line.',
      fix: { part: 'pe1', action: 'realign' },
      inject(m) { m.sim.flt.peMis = true; }, repair(m) { m.sim.flt.peMis = false; } },
    { id: 'c1-stopwire', print: 'I:0/1', cell: 'c1', level: 2, title: 'Broken STOP circuit wire',
      call: 'Cell 1 will not start. The operator says START does nothing.',
      hint: 'STOP_PB (I:0/1) is off even though nobody is pressing STOP. Measure at the pushbuttons and at the PLC terminal to find where the 24 V gets lost.',
      fix: { part: 'panel', action: 'rewire' },
      inject(m) { m.sim.flt.stopWire = true; }, repair(m) { m.sim.flt.stopWire = false; }, fixed(m) { return !m.sim.flt.stopWire; } },
    { id: 'c2-air', print: 'I:0/6', cell: 'c2', level: 1, title: 'Air supply shut off',
      call: 'Cell 2: the red light is on and tall boxes are going to shipping.',
      hint: 'AIR_OK (I:0/6) is off. Someone closed the hand valve on the air supply. Open it, then press STOP and START to clear the fault.',
      fix: { part: 'air', action: 'open' }, noLockout: true,
      inject(m) { m.sim.air = false; }, repair() { }, fixed(m) { return m.sim.air; } },
    { id: 'c2-dirty', print: 'I:0/2', cell: 'c2', level: 1, title: 'Dirty tall-box sensor',
      call: 'Cell 2: some tall boxes are getting through to shipping. No fault light.',
      hint: 'PE_TALL only sees some of the tall boxes. Its lens is dirty. Lock out and clean it.',
      fix: { part: 'petall', action: 'clean' },
      inject(m) { m.sim.flt.tallDirty = true; }, repair(m) { m.sim.flt.tallDirty = false; } },
    { id: 'c2-sol', print: 'O:0/1', cell: 'c2', level: 2, title: 'Burnt-out solenoid coil',
      call: 'Cell 2: the red light is on and tall boxes are going to shipping, but the air is on.',
      hint: 'The PLC turns on O:0/1 but the cylinder never moves, and AIR_OK is on. Force O:0/1 and watch the cylinder, then measure at the solenoid. The coil has burnt out.',
      fix: { part: 'sol', action: 'replace' },
      inject(m) { m.sim.flt.solBurnt = true; }, repair(m) { m.sim.flt.solBurnt = false; }, fixed(m) { return !m.sim.flt.solBurnt; } },
    { id: 'c3-cup', print: 'I:0/7', cell: 'c3', level: 2, title: 'Torn vacuum cup',
      call: 'Cell 3: boxes keep dropping off the gantry on the way to the pallet.',
      hint: 'VAC_OK (I:0/7) comes on, then drops out while the box is moving. Look at the vacuum cup. It is torn.',
      fix: { part: 'cup', action: 'replace' },
      inject(m) { m.sim.flt.cupTorn = true; },
      // The gantry is left stranded mid-travel after a drop. With the cell locked out you push it back by hand.
      repair(m) { const h = m.sim.head; m.sim.flt.cupTorn = false; if (h.box) { m.sim.drop(h.box, 'Box removed from the cup.'); h.box = null; } h.u = 0; h.slot = null; },
      repairNote: 'With the air dumped you slide the gantry back over the pick point by hand.' },
    { id: 'c3-headsw', print: 'I:0/5', cell: 'c3', level: 2, title: 'Failed head-up switch',
      call: 'Cell 3: the gantry is just sitting at the pick point.',
      hint: 'HEAD_UP (I:0/5) stays off even though the head is plainly all the way up, so the program never lets it move. Replace the switch.',
      fix: { part: 'headsw', action: 'replace' },
      inject(m) { m.sim.flt.headSw = true; }, repair(m) { m.sim.flt.headSw = false; } },
    { id: 'c4-temp', print: 'I:1.0', cell: 'c4', level: 2, title: 'Temperature sensor failed',
      call: 'Cell 4: the batch has been heating for ages and never drains. The tank feels very hot.',
      hint: 'TEMP reads -37.5 °C, which is impossible: TEMP_RAW is 0.0 mA, so nothing is driving the 4-20 mA loop. The sensor or its cable has failed, so the heater never turns off. Replace the sensor.',
      fix: { part: 'temp', action: 'replace' },
      inject(m) { m.sim.flt.tempDead = true; }, repair(m) { m.sim.flt.tempDead = false; } },
    { id: 'c4-prog', cell: 'c4', level: 3, title: 'Bad program edit',
      call: 'Cell 4: quality says the last batches came out unmixed. The night shift was "tuning" the PLC.',
      hint: 'Compare the mix timer with the work order: the batch must mix for 10 s. Someone set the preset to 1000 ms. Fix it and download.',
      fix: { program: true }, noLockout: true,
      inject(m) {
        const r = m.plc.program.rungs.find(x => x.out.op === 'TON' && x.out.pre === 10000);
        if (r) { r.out.pre = 1000; m.prog = JSON.parse(JSON.stringify(m.plc.program)); }
      },
      repair() { },
      fixed(m) { return m.plc.program.rungs.some(x => x.out.op === 'TON' && x.out.pre >= 10000) && m.plc.mode === 'RUN'; } },
    // ----- Step 3: electrical faults found with the prints and the meter -----
    { id: 'c2-fuse', print: 'psu', cell: 'c2', level: 2, title: 'Blown input fuse F2',
      call: 'Cell 2 stopped dead. The operator says the red light is on and none of the sensors seem to work.',
      hint: 'Every input on the card is off at once, even STOP (which is wired NC). Something they all share has failed. Check the prints: all inputs are fed from +24V through F2.',
      fix: { part: 'panel', action: 'fuse' },
      inject(m) { elec(m).f2 = true; }, repair(m) { elec(m).f2 = false; }, fixed(m) { return !elec(m).f2; } },
    { id: 'c1-flicker', print: 'I:0/2', cell: 'c1', level: 2, title: 'Loose photo-eye connector',
      call: 'Cell 1: every now and then a box runs into the packer late, or the belt stutters. It comes and goes.',
      hint: 'Watch PE1 (I:0/2) in the I/O table while a box sits in front of it: the light flickers off and on. A flickering input usually means a loose connection. Reseat the connector at the sensor.',
      fix: { part: 'pe1', action: 'reseat' },
      inject(m) { elec(m).flicker = 2; }, repair(m) { elec(m).flicker = null; }, fixed(m) { return elec(m).flicker == null; } },
    { id: 'c4-coupling', cell: 'c4', level: 2, title: 'Worn agitator coupling',
      call: 'Cell 4: quality says the last batch was not mixed, but the agitator motor is running.',
      hint: 'The PLC turns on AGITATOR and the motor hums, but the blades in the tank are not turning. Listen at the top of the tank and look at the coupling between the motor and the shaft.',
      fix: { part: 'agit', action: 'coupling' },
      inject(m) { m.sim.flt.coupling = true; }, repair(m) { m.sim.flt.coupling = false; } },
    { id: 'c2-card', print: 'O:0/1', cell: 'c2', level: 3, title: 'Failed output card point',
      call: 'Cell 2: tall boxes are going to shipping again. The night shift already changed the solenoid and it did not help.',
      hint: 'The O:0/1 light on the output card comes on, but there is 0 V at its terminal. The card itself has failed on that point. Replace the output card.',
      fix: { part: 'panel', action: 'card' },
      inject(m) { elec(m).deadOut = 1; }, repair(m) { elec(m).deadOut = null; }, fixed(m) { return elec(m).deadOut == null; } },
    { id: 'c3-short', print: 'I:0/2', cell: 'c3', level: 3, title: 'Crushed sensor cable',
      call: 'Cell 3 is down. The electrician changed fuse F2 twice already and it keeps blowing.',
      hint: 'F2 blows again as soon as power comes back, so something is shorting +24V to 0V. Look along the sensor cables: the BOX_AT_PICK photo-eye cable is crushed under the infeed guard. Replace the cable, then the fuse.',
      fix: { part: 'pickeye', action: 'cable' },
      inject(m) { elec(m).short = true; elec(m).f2 = true; },
      // Losing every input mid-cycle leaves the pallet and the PLC count out of step, so the cell is cleared and starts fresh.
      repair(m) { elec(m).short = false; m.sim.reset(); m.plc.clearMemory(); },
      repairNote: 'You also cleared the half-built pallet and loose boxes, so the cell starts a fresh pallet.',
      fixed(m) { return !elec(m).short && !elec(m).f2; } },
    { id: 'c5-jam', print: 'I:0/3', cell: 'c5', level: 2, title: 'Drive trip: box jammed',
      call: 'Cell 5 stopped. The red light is on, and the operator reset it twice but it trips again right away.',
      hint: 'VFD_OK (I:0/3) is off: the drive tripped. Open the panel and read the keypad: F12 HW OverCurrent means the motor drew far too much current. Look along the belt for what is holding it. Lock out, clear the jam, then reset the drive with RESET.',
      fix: { part: 'belt', action: 'clearjam' },
      inject(m) { m.sim.flt.jam = true; }, repair(m) { m.sim.flt.jam = false; } },
    { id: 'c5-accel', print: 'I:0/3', cell: 'c5', level: 3, title: 'Drive accel time set too short',
      call: 'Cell 5 trips every time it starts. The night shift checked the belt and found nothing. Someone was "speeding up the line" last night.',
      hint: 'F12 HW OverCurrent again, but the belt is clear and it only trips while speeding up. Check the drive parameters: the accel time has been set to 0.2 s. Set it back to 2.0 s, reset and start.',
      fix: { part: 'vfd', action: 'param' }, noLockout: true,
      inject(m) { m.sim.vfd.p.acc = 0.2; m.sim.trip(12, 'It tripped while speeding up after a short stop.'); }, repair() { }, fixed(m) { return m.sim.vfd.p.acc >= 1.0 && !m.sim.vfd.fault; } },
    { id: 'c6-heater', print: 'I:1.0', cell: 'c6', level: 2, title: 'Burnt-out tunnel heater',
      call: 'Cell 6: boxes are coming out with loose, baggy film, and now the infeed has stopped.',
      hint: 'TUNNEL_TEMP (I:1.0) is falling even though HEATER (O:0/3) is on and K3 is pulled in. Measure the heater element current: one element has burnt out. Lock out and replace it.',
      fix: { part: 'heater', action: 'replace' },
      inject(m) { m.sim.flt.heaterBurnt = true; }, repair(m) { m.sim.flt.heaterBurnt = false; } },
    { id: 'c6-guard', print: 'I:0/4', cell: 'c6', level: 2, title: 'Guard switch out of adjustment',
      call: 'Cell 6 has a red light and will not reset. The operator swears the guard door is shut.',
      hint: 'GUARD_OK (I:0/4) is off with the door closed. The safety switch actuator on the door has worked loose, so the switch does not see the door. Lock out and adjust the guard switch, then RESET and START.',
      fix: { part: 'guardsw', action: 'adjust' },
      inject(m) { m.sim.flt.guardSw = true; }, repair(m) { m.sim.flt.guardSw = false; } },
    { id: 'c6-dwell', cell: 'c6', level: 3, title: 'Seal time edited too short',
      call: 'Cell 6: the film is tearing open in the tunnel on every box. Night shift says they "sped up the sealer".',
      hint: 'The seal bar only touches the film for a moment. Someone cut the seal timer T4:0 preset. The film needs 0.8 to 1.6 s of contact plus 0.3 s for the bar to come down: set it back to 1500 ms and download.',
      fix: { program: true }, noLockout: true,
      inject(m) {
        const r = m.plc.program.rungs.find(x => x.out.op === 'TON' && x.out.addr === 'T4:0');
        if (r) { r.out.pre = 600; m.prog = JSON.parse(JSON.stringify(m.plc.program)); }
      },
      repair() { },
      fixed(m) { const r = m.plc.program.rungs.find(x => x.out.op === 'TON' && x.out.addr === 'T4:0'); return !!r && r.out.pre >= 1100 && r.out.pre <= 1900 && m.plc.mode === 'RUN'; } },
    { id: 'c4-psu', print: 'psu', cell: 'c4', level: 3, title: 'Failing 24 V power supply',
      call: 'Cell 4 is acting haunted: valves drop out for a moment, sensors blink, and it lost a batch.',
      hint: 'Random inputs and outputs drop out at once. Measure PS1 under load: it sags to about 19 V, too low for the cards. Replace the power supply.',
      fix: { part: 'panel', action: 'psu' },
      inject(m) { elec(m).psuLow = true; }, repair(m) { elec(m).psuLow = false; }, fixed(m) { return !elec(m).psuLow; } },
    // ----- Step 5: Studio 5000 analog. A transmitter set to the wrong range, a scaling rung edited wrong -----
    P.lx.rangeFault({ id: 'c6-range', cell: 'c6', level: 2, title: 'Tunnel transmitter set to the wrong range', part: 'temp', range: [0, 400, '°C'],
      call: 'Cell 6: the film is coming out brown and full of holes. The tunnel temperature transmitter was changed on the night shift.',
      hint: 'TUNNEL_TEMP (I:1.0) says about 160 °C, but the transmitter\'s own display and a hand-held probe say about 255 °C. The drawing and the CPT say 4-20 mA is 0 to 250 °C, but the new transmitter sends 20 mA at 400 °C, so the PLC sees too little heat. Set its 4-20 mA range to 0 to 250 °C, like the drawing.' }),
    P.lx.scaleFault({ id: 'c4-scale', cell: 'c4', level: 3, title: 'Scaling rung edited wrong',
      call: 'Cell 4: quality says the last batches came out lukewarm. The night shift was "tidying up" the PLC program.',
      hint: 'TEMP (I:1.0) reads 37.5 °C more than the transmitter\'s own display. TEMP_RAW is right for the display (for example 6.1 mA is 20 °C on a 0 to 150 °C transmitter), so the transmitter is fine and the scaling rung is wrong: someone took the "- 4.0" out of the CPT, so 4 mA no longer gives 0 °C. Put it back and download.',
      wrong: (ch, lo, hi) => `IR:${ch} * (${P.lx.f1(hi)} - ${P.lx.f1(lo)}) / (20.0 - 4.0) + ${P.lx.f1(lo)}` })
  ];

  // ---------- Electrical layer: the 24 V control wiring between the field and the PLC (wiring.js) ----------
  // m.elec keeps the fuses, supply and older fault flags; wiring.js works out what every point carries.
  const W = () => P.wiring || (root.PLCF && root.PLCF.wiring);
  function elec(m) { return W().elec(m); }
  // Supply voltage right now (with the main disconnect on)
  function psuV(m) { return W().psuV(m); }
  // Inputs as the PLC card sees them (dt: seconds since the last scan)
  // (an overload trip on the 480 V side opens its auxiliary contact first, where that is wired to an input)
  // (step 6 Part 4e) your network last: RIO1's eyes freeze when its connection is lost, VB1's valves go to CLEAR or HOLD
  const NT = () => P.NET || (root.PLCF && root.PLCF.NET);
  function elecIn(m, raw, dt) { const PW = P.power || root.PLCF.power, SF = P.safety || root.PLCF.safety, r0 = SF ? SF.inputs(m, raw, dt) : raw, r1 = W().inputs(m, PW ? PW.inputs(m, r0) : r0, dt); return m.net && NT() ? NT().inputs(m, r1) : r1; }
  // Outputs as they reach the field devices (dt 0 = just looking, nothing heats up). A contactor output then goes
  // through the 480 V side: its motor turns only with all three phases and the overload in (power.js).
  // The analog inputs through your own panel's wiring (step 6 Part 4): the IF8 reads a transmitter only where it is landed
  function elecAI(m, ma) { const PN = P.PANEL || (root.PLCF && root.PLCF.PANEL); return m.panel && PN ? PN.ai(m, ma) : ma; }
  function elecOut(m, out, dt) { const PW = P.power || root.PLCF.power, SF = P.safety || root.PLCF.safety, o0 = W().outputs(m, out, dt), o = (m.net || m.drv) && NT() ? NT().outputs(m, o0, out, dt) : o0, o2 = PW ? PW.outputs(m, o, dt) : o; return SF ? SF.outputs(m, o2) : o2; }
  // Voltage at a point of the circuit, for the part descriptions
  const at = (m, node, on) => (m && W() && node ? W().volts(m, node) : V(on));

  // What each inspectable part looks like up close, what the meter reads, and what you can do to it.
  const PARTS = {
    c1: {
      pe1: { name: 'PE1 photo-eye', actions: [['realign', 'Realign'], ['clean', 'Clean the lens'], ['reseat', 'Reseat the connector'], ['replace', 'Replace the sensor']],
        look: (s, m) => s.flt.peMis ? 'The sensor is twisted on its bracket. Its red beam lands beside the reflector, not on it.' : m && m.elec && m.elec.flicker === 2 ? 'Beam and lens look fine, but the cable connector at the back is only half screwed on. Wiggling it makes the sensor LED blink.' : 'The beam is lined up on the reflector and the lens is clean.',
        meter: s => [['Sensor output (black wire)', V(s.peBlocked() && !s.flt.peMis)], ['Supply (brown to blue)', '24 V']] },
      belt: { name: 'Conveyor belt', actions: [['clearjam', 'Clear the jam']],
        look: s => s.flt.jam ? 'A box is wedged under the side guide halfway down the belt. The belt has been slipping under it.' : 'The belt is tracking straight and nothing is stuck.',
        meter: s => [['Motor current', s.current.toFixed(1) + ' A']] },
      panel: { name: 'Control panel wiring', actions: [['rewire', 'Reconnect a loose wire']],
        look: s => s.flt.stopWire ? 'A wire is hanging loose under terminal I:0/1. Its screw has backed out.' : 'All the terminal screws are tight.',
        meter: (s, m) => { const i = s.inputs(); return [['PLC terminal I:0/0 START', at(m, 'I:0/0', i[0])], ['PLC terminal I:0/1 STOP', at(m, 'I:0/1', i[1])], ['PLC terminal I:0/2 PE1', at(m, 'I:0/2', i[2])], ['PLC terminal I:0/3 OL_OK', at(m, 'I:0/3', i[3])], ['STOP button contact (at the pushbutton box)', at(m, m && W().nodeAt(m, 'I:0/1', 'dev'), !s.stopHeld)]]; } }
    },
    c2: {
      petall: { name: 'PE_TALL high photo-eye', actions: [['realign', 'Realign'], ['clean', 'Clean the lens'], ['replace', 'Replace the sensor']],
        look: s => s.flt.tallDirty ? 'The lens is caked with cardboard dust. You can barely see the red light through it.' : 'The lens is clean and the beam is on the reflector.',
        meter: s => [['Sensor output', V(s.peTall())]] },
      sol: { name: 'Valve Y1 solenoid', actions: [['replace', 'Replace the solenoid coil']],
        look: s => s.flt.solBurnt ? 'The coil is cold even while the PLC has it on, and it smells burnt.' : (s.sol ? 'The coil is warm and the valve clicked over.' : 'The coil looks fine.'),
        meter: s => [['Coil terminals', V(s.sol)], ['Coil resistance (power off)', s.flt.solBurnt ? 'open circuit' : '480 Ω']] },
      panel: { name: 'Control panel wiring', actions: [['rewire', 'Reconnect a loose wire']],
        look: () => 'All the terminal screws are tight.',
        meter: (s, m) => { const i = s.inputs(); return ['START', 'STOP', 'PE_TALL', 'PE_PUSH', 'CYL_HOME', 'CYL_EXT', 'AIR_OK'].map((n, k) => ['PLC terminal I:0/' + k + ' ' + n, at(m, 'I:0/' + k, i[k])]); } }
    },
    c3: {
      cup: { name: 'Vacuum cup', actions: [['replace', 'Replace the vacuum cup']],
        look: s => s.flt.cupTorn ? 'The rubber cup has a split down one side. Air hisses through it.' : 'The rubber cup is soft and in one piece.',
        meter: s => [['Vacuum switch VAC_OK', V(!!s.head.box)]] },
      pickeye: { name: 'BOX_AT_PICK photo-eye and cable', actions: [['cable', 'Replace the cable'], ['replace', 'Replace the sensor']],
        look: (s, m) => m && m.elec && m.elec.short ? 'The sensor cable is pinched flat under the infeed guard. The jacket is split and you can see bare copper.' : 'The sensor and its cable look good.',
        meter: (s, m) => [['Cable, brown to blue (power off)', m && m.elec && m.elec.short ? '0.2 Ω (dead short)' : 'open (OK)']] },
      headsw: { name: 'HEAD_UP limit switch', actions: [['replace', 'Replace the switch'], ['adjust', 'Adjust the switch']],
        look: s => s.flt.headSw ? 'The switch lever is snapped off. Nothing touches the switch when the head comes up.' : 'The lever is in one piece and touches the cam when the head is up.',
        meter: s => [['Switch output', V(s.head.z >= 1.895 && !s.flt.headSw)]] },
      panel: { name: 'Control panel wiring', actions: [['rewire', 'Reconnect a loose wire']],
        look: () => 'All the terminal screws are tight.',
        meter: (s, m) => { const i = s.inputs(); return ['START', 'STOP', 'BOX_AT_PICK', 'AT_PICK', 'AT_PLACE', 'HEAD_UP', 'HEAD_DOWN', 'VAC_OK', 'PAL_IN_POS', 'CURTAIN_OK'].map((n, k) => ['PLC terminal I:0/' + k + ' ' + n, at(m, 'I:0/' + k, i[k])]); } }
    },
    c5: {
      belt: { name: 'Labeler belt', actions: [['clearjam', 'Clear the jam']],
        look: s => s.flt.jam ? 'A crushed box is wedged under the side guard right before the tamp. The belt cannot move.' : 'The belt is clear and tracking straight.',
        meter: s => [['Motor current (from the drive)', s.vfd.amps.toFixed(1) + ' A']] },
      app: { name: 'Label applicator', actions: [['replace', 'Replace the tamp valve']],
        look: s => `The tamp pad is clean. About ${s.roll} labels are left on the roll.`,
        meter: s => [['Tamp valve coil', s.out[2] ? '24 V' : '0 V'], ['TAMP_HOME reed switch', s.tamp < 0.05 ? '24 V' : '0 V']] },
      panel: { name: 'Control panel wiring', actions: [['rewire', 'Reconnect a loose wire']],
        look: () => 'All the terminal screws are tight.',
        meter: (s, m) => { const i = s.inputs(); return ['START', 'STOP', 'PE_BOX', 'VFD_OK', 'AT_SPEED', 'TAMP_HOME', 'LABEL_LOW', 'RESET'].map((n, k) => ['PLC terminal I:0/' + k + ' ' + n, at(m, 'I:0/' + k, i[k])]); } }
    },
    c6: {
      heater: { name: 'Tunnel heater elements', actions: [['replace', 'Replace the burnt element']],
        look: s => s.flt.heaterBurnt ? 'Through the tunnel window, one of the two heater elements is dark even though K3 is pulled in.' : (s.out[3] ? 'Both heater elements glow orange.' : 'The heater elements are off.'),
        meter: s => [['Heater current (clamp meter)', s.out[3] ? (s.flt.heaterBurnt ? '0.4 A (should be about 11 A)' : '11.2 A') : '0 A'], ['Element resistance (power off)', s.flt.heaterBurnt ? 'open circuit' : '42 Ω']] },
      temp: { name: 'Tunnel temperature transmitter', actions: [['rerange', 'Set its 4-20 mA range'], ['recal', 'Recalibrate'], ['replace', 'Replace the transmitter']],
        look: s => `Its display reads ${Math.round(s.temp)} °C. ${P.lx.rangeLook(s, 0)}`,
        meter: (s, m) => P.lx.txRows(s, m, 0).concat([['Hand-held probe in the tunnel', s.temp.toFixed(0) + ' °C']]) },
      guardsw: { name: 'Guard door safety switch', actions: [['adjust', 'Adjust the switch actuator'], ['replace', 'Replace the safety switch']],
        look: s => s.flt.guardSw ? 'The actuator tongue on the door has slipped in its slot, so it stops short of the switch when the door closes.' : 'The door closes fully and the actuator goes straight into the switch.',
        meter: s => [['Safety relay output (GUARD_OK)', V(s.guardOK())], ['Door', s.guardOpen ? 'Open' : 'Closed']] },
      panel: { name: 'Control panel wiring', actions: [['rewire', 'Reconnect a loose wire']],
        look: () => 'All the terminal screws are tight.',
        meter: (s, m) => { const i = s.inputs(); return ['START', 'STOP', 'PE_SEAL', 'BAR_UP', 'GUARD_OK', 'RESET'].map((n, k) => ['PLC terminal I:0/' + k + ' ' + n, at(m, 'I:0/' + k, i[k])]); } }
    },
    c4: {
      agit: { name: 'Agitator motor and coupling', actions: [['coupling', 'Replace the coupling'], ['replace', 'Replace the motor']],
        look: (s, m) => s.flt.coupling ? (s.out[2] ? 'The motor fan is spinning, but the shaft below the coupling is standing still. The rubber spider in the coupling is chewed to bits.' : 'The rubber spider in the coupling is chewed to bits. There is black rubber dust on the tank lid.') : 'The coupling is tight and the rubber spider is in good shape.',
        meter: s => [['Motor current', s.out[2] ? (s.flt.coupling ? '1.1 A (no load)' : '3.0 A') : '0 A']] },
      drain: { name: 'Drain valve and manual bypass', actions: [],
        ops: [['bypass', 'Open the manual drain bypass (closes itself below 700 L)', m => { m.sim.bypass = true; }]],
        look: s => `The tank holds ${Math.round(s.level)} L.${s.bypass ? ' The bypass hand valve is open and product is running to the drain.' : s.level >= 950 ? ' That is above the overflow switch: the PLC will not reset the fault until the level is below 950 L. Open the bypass to drain it down.' : ''}`,
        meter: s => [['Level', Math.round(s.level) + ' L'], ['Drain valve coil (O:0/1)', V(s.out[1])]] },
      temp: { name: 'Temperature transmitter', actions: [['replace', 'Replace the sensor'], ['recal', 'Recalibrate'], ['rerange', 'Set its 4-20 mA range']],
        look: s => s.flt.tempDead ? 'The sensor cable is crushed flat where it enters the tank. The transmitter display is blank.' : `Cable and fitting look good. ${P.lx.rangeLook(s, 0)}`,
        meter: (s, m) => P.lx.txRows(s, m, 0, 'Transmitter display', s.flt.tempDead ? 'blank' : undefined).concat([['Hand-held probe in the tank', s.temp.toFixed(1) + ' °C']]) },
      panel: { name: 'Control panel wiring', actions: [['rewire', 'Reconnect a loose wire']],
        look: () => 'All the terminal screws are tight.',
        meter: (s, m) => { const i = s.inputs(); return ['START', 'STOP', 'LVL_LOW', 'LVL_HIGH', 'OVERFLOW_OK'].map((n, k) => ['PLC terminal I:0/' + k + ' ' + n, at(m, 'I:0/' + k, i[k])]); } }
    }
  };

  const api = { FAULTS, PARTS, goodProgram, counters, runningOK, brokeAgain, elec, elecIn, elecOut, elecAI, psuV };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PLCF = Object.assign(root.PLCF || {}, { faults: api });
})(typeof window !== 'undefined' ? window : globalThis);
