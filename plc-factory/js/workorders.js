/* PLC Factory - work orders and their commissioning tests.
 * Tests drive a fresh headless PLC with scripted inputs and check outputs, like a tech's I/O checkout.
 */
(function (root) {
  'use strict';
  const P = root.PLCF || require('./plc.js');

  // Helpers to build programs compactly. c('XIC','I:0/0') -> contact cell.
  const c = (op, addr) => ({ op, addr });
  function rung(comment, rows, out, links) {
    const r = { comment, rows: rows.map(row => { const a = new Array(P.COLS).fill(null); row.forEach((x, i) => a[i] = x); return a; }), links: [], out };
    P.normalizeRung(r);
    (links || []).forEach(([k, b]) => r.links[k][b] = true);
    return r;
  }
  const sealIn = (bit, extra) => rung('Start/stop with seal-in', [
    [c('XIC', 'I:0/0'), c('XIC', 'I:0/1'), c('XIC', 'I:0/3'), c('XIC', 'I:0/15')].concat(extra || []),
    [c('XIC', bit)]
  ], { op: 'OTE', addr: bit, pre: 0 }, [[0, 0], [0, 1]]);

  const WO = [
    {
      id: 'wo1', num: 'WO-1041', title: 'Motor won\'t stay running',
      from: 'Line lead',
      brief: 'Operators say the conveyor only runs while they hold START. Let go and it stops. Make START latch the motor on, STOP turn it off, and the overload drop it.',
      req: ['Press and release START: motor O:0/0 stays on.', 'Press STOP: motor goes off and stays off.', 'If STOP and START are both pressed, STOP wins.', 'If the overload trips (I:0/3 goes off), the motor drops out and does not restart by itself.', 'If the E-stop is pressed (SAFETY_OK, I:0/15, goes off), the motor drops out and needs a fresh START after the safety reset.'],
      learn: [
        'A pushbutton is momentary. To keep something on after the button is released, you add a seal-in (also called a holding contact): a branch around START using the output\'s own bit, O:0/0.',
        'STOP is wired normally closed (NC). That means I:0/1 is ON while nobody is pressing it, so in the program you use a normally open contact (XIC) on it. If the wire breaks, the input drops and the machine stops. That is called fail-safe wiring.',
        'Same for the overload contact I:0/3: ON means healthy.',
        'The E-stop is not wired to the PLC. It goes to the safety relay SR1, which drops the safety contactors KS1 and KS2 and takes the power off the motor by itself. The PLC only gets a status from SR1: SAFETY_OK (I:0/15) is ON while the safety circuit is made. Put it in series in the seal-in too, so that after an E-stop and the blue RESET the motor waits for START instead of jumping back to life.'
      ],
      hints: [
        'Put three contacts in series on rung 0: START (I:0/0), STOP (I:0/1), overload (I:0/3), then the motor output O:0/0.',
        'Use the Branch tool: click the START cell, then click it again. A branch row appears under START. Place an NO contact on O:0/0 in that branch.',
        'STOP, the overload and SAFETY_OK (I:0/15) are all XIC (normally open instruction) because their inputs are ON when healthy.'
      ],
      starter: { version: 1, rungs: [rung('Motor runs only while START is held. Fix me.', [[c('XIC', 'I:0/0')]], { op: 'OTE', addr: 'O:0/0', pre: 0 })] },
      answer: { version: 1, rungs: [sealIn('O:0/0')] },
      test: [
        { wait: 300, expect: { 0: false }, ok: 'Motor off at power-up', fail: 'The motor is on at power-up, before anyone pressed START.' },
        { set: { 0: true }, wait: 200, expect: { 0: true }, ok: 'START runs the motor', fail: 'Pressing START did not turn on O:0/0.' },
        { set: { 0: false }, wait: 1000, expect: { 0: true }, ok: 'Motor stays on after START is released', fail: 'The motor stopped when START was released. It needs a seal-in branch around START.' },
        { set: { 1: false }, wait: 200, expect: { 0: false }, ok: 'STOP stops the motor', fail: 'STOP did not stop the motor. Remember I:0/1 is ON until STOP is pressed, so use XIC on it, in series after the seal-in branch.' },
        { set: { 1: true }, wait: 500, expect: { 0: false }, ok: 'Motor stays off after STOP is released', fail: 'The motor restarted on its own when STOP was released. The seal-in branch should wrap only START, with STOP after it.' },
        { set: { 1: false, 0: true }, wait: 300, expect: { 0: false }, ok: 'STOP wins over START', fail: 'With both buttons pressed the motor ran. STOP must always win.' },
        { set: { 1: true, 0: false }, wait: 100 },
        { set: { 0: true }, wait: 200 }, { set: { 0: false }, wait: 200 },
        { set: { 3: false }, wait: 200, expect: { 0: false }, ok: 'Overload trip drops the motor', fail: 'When the overload tripped (I:0/3 off) the motor output stayed on. Put an XIC on I:0/3 in series.' },
        { set: { 3: true }, wait: 400, expect: { 0: false }, ok: 'No restart after overload reset', fail: 'The motor restarted on its own after the overload was reset. That is dangerous: an operator must press START.' },
        { set: { 0: true }, wait: 200 }, { set: { 0: false }, wait: 200 },
        { set: { 15: false }, wait: 200, expect: { 0: false }, ok: 'E-stop (SAFETY_OK off) drops the motor', fail: 'With SAFETY_OK (I:0/15) off the motor output stayed on. Put an XIC on I:0/15 in series in the seal-in.' },
        { set: { 15: true }, wait: 400, expect: { 0: false }, ok: 'No restart after the safety reset', fail: 'The motor restarted by itself when SAFETY_OK came back. After an E-stop and RESET, the operator must press START.' }
      ]
    },
    {
      id: 'wo2', num: 'WO-1042', title: 'Boxes pile up at the end',
      from: 'Packing',
      brief: 'The conveyor keeps running when a box reaches the end, so boxes jam and the overload trips. Stop the belt while a box is at photo-eye PE1, and restart it automatically once the packer takes the box. Add the stack lights too.',
      req: ['START/STOP latch a run mode (use bit B3:0/0 RUN). Overload drops run mode.', 'Motor O:0/0 runs when in run mode and PE1 (I:0/2) is clear.', 'Green O:0/1 on whenever in run mode.', 'Amber O:0/2 on when in run mode and a box is waiting at PE1.'],
      learn: [
        'Now the motor can be off while the line is still "running", so the seal-in goes on an internal bit (B3:0/0) instead of the motor output. Splitting "mode" from "actuator" is how almost every real machine program is laid out.',
        'An XIO (normally closed instruction) is true when its bit is OFF. XIO on PE1 means "photo-eye clear".',
        'Boxes keep sliding a little after the motor drops out. That coasting is why sensors sit a bit before the end stop.'
      ],
      hints: [
        'Change rung 0 so the seal-in and the output use B3:0/0 instead of O:0/0.',
        'New rung: XIC B3:0/0, XIO I:0/2, output O:0/0.',
        'Two more rungs: XIC B3:0/0 to O:0/1, and XIC B3:0/0 + XIC I:0/2 to O:0/2.'
      ],
      answer: { version: 1, rungs: [
        sealIn('B3:0/0'),
        rung('Run conveyor while the end is clear', [[c('XIC', 'B3:0/0'), c('XIO', 'I:0/2')]], { op: 'OTE', addr: 'O:0/0', pre: 0 }),
        rung('Green: line in run mode', [[c('XIC', 'B3:0/0')]], { op: 'OTE', addr: 'O:0/1', pre: 0 }),
        rung('Amber: box waiting for packer', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/2')]], { op: 'OTE', addr: 'O:0/2', pre: 0 })
      ] },
      test: [
        { wait: 300, expect: { 0: false, 1: false }, ok: 'All off at power-up', fail: 'Something is on at power-up.' },
        { set: { 0: true }, wait: 200 }, { set: { 0: false }, wait: 500, expect: { 0: true, 1: true, 2: false }, ok: 'START: motor and green on', fail: 'After START, the motor (O:0/0) and green light (O:0/1) should be on and amber (O:0/2) off.' },
        { set: { 2: true }, wait: 300, expect: { 0: false }, ok: 'Box at PE1 stops the motor', fail: 'The motor kept running with a box at the photo-eye.' },
        { expect: { 1: true }, ok: 'Green stays on while waiting', fail: 'Green went off when the box arrived. The line is still in run mode, just waiting, so keep the seal-in on B3:0/0, not the motor.' },
        { expect: { 2: true }, ok: 'Amber on while a box waits', fail: 'Amber (O:0/2) should be on while a box waits at PE1.' },
        { set: { 2: false }, wait: 300, expect: { 0: true, 2: false }, ok: 'Conveyor restarts when the box is taken', fail: 'When PE1 cleared, the motor should restart by itself and amber go off.' },
        { set: { 1: false }, wait: 200 }, { set: { 1: true }, wait: 300, expect: { 0: false, 1: false, 2: false }, ok: 'STOP turns everything off', fail: 'After STOP, motor and lights should all be off.' },
        { set: { 2: true }, wait: 300, expect: { 2: false }, ok: 'No amber when stopped', fail: 'Amber came on with the line stopped. Only show it in run mode.' },
        { set: { 2: false, 0: true }, wait: 200 }, { set: { 0: false, 3: false }, wait: 300, expect: { 0: false, 1: false }, ok: 'Overload ends run mode', fail: 'An overload trip should drop run mode (green off, motor off).' }
      ]
    },
    {
      id: 'wo3', num: 'WO-1043', title: 'Packer gripper gets clipped',
      from: 'Maintenance planner',
      brief: 'When the packer lifts a box, the belt restarts instantly and the next box hits the gripper on its way up. Add a 2 second delay after PE1 clears before the belt restarts. Also, light the red lamp when the overload has tripped.',
      req: ['After PE1 clears, wait 2.0 s before O:0/0 restarts (use a TON timer, T4:0, preset 2000 ms).', 'If PE1 blocks again during the delay, the delay starts over.', 'Red O:0/3 on whenever I:0/3 is off (overload tripped).', 'Everything from WO-1042 still works.'],
      learn: [
        'A TON (timer on-delay) counts up while its rung is true. When the accumulated time reaches the preset, its DN (done) bit turns on. When the rung goes false, it resets to zero.',
        'Use the timer bits as contacts: T4:0/DN is done, T4:0/TT is timing, T4:0/EN is enabled.',
        'Side effect: the belt now also waits 2 s after START. Real lines do this on purpose, often with a warning horn, so nobody is surprised by a moving belt.'
      ],
      hints: [
        'Rung: XIC B3:0/0, XIO I:0/2, then a TON on T4:0 with preset 2000.',
        'Change the motor rung to: XIC B3:0/0, XIC T4:0/DN, output O:0/0.',
        'Red lamp rung: XIO I:0/3, output O:0/3.'
      ],
      answer: { version: 1, rungs: [
        sealIn('B3:0/0'),
        rung('Delay after the end clears', [[c('XIC', 'B3:0/0'), c('XIO', 'I:0/2')]], { op: 'TON', addr: 'T4:0', pre: 2000 }),
        rung('Run conveyor after the delay', [[c('XIC', 'B3:0/0'), c('XIC', 'T4:0/DN')]], { op: 'OTE', addr: 'O:0/0', pre: 0 }),
        rung('Green: line in run mode', [[c('XIC', 'B3:0/0')]], { op: 'OTE', addr: 'O:0/1', pre: 0 }),
        rung('Amber: box waiting for packer', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/2')]], { op: 'OTE', addr: 'O:0/2', pre: 0 }),
        rung('Red: overload tripped', [[c('XIO', 'I:0/3')]], { op: 'OTE', addr: 'O:0/3', pre: 0 })
      ] },
      test: [
        { set: { 0: true }, wait: 200 }, { set: { 0: false }, wait: 2300, expect: { 0: true, 1: true }, ok: 'Line runs after START', fail: 'After START (and up to 2 s), the motor and green light should be on.' },
        { set: { 2: true }, wait: 300, expect: { 0: false, 2: true }, ok: 'Box at PE1 stops the motor', fail: 'The motor should stop and amber come on while a box is at PE1.' },
        { set: { 2: false }, wait: 1500, expect: { 0: false }, ok: 'Belt waits after PE1 clears', fail: 'The belt restarted less than 1.5 s after PE1 cleared. It should wait 2 s.' },
        { wait: 800, expect: { 0: true }, ok: 'Belt restarts after about 2 s', fail: 'The belt did not restart 2.3 s after PE1 cleared.' },
        { set: { 2: true }, wait: 300 }, { set: { 2: false }, wait: 1200 }, { set: { 2: true }, wait: 200 }, { set: { 2: false }, wait: 1500, expect: { 0: false }, ok: 'Delay restarts if PE1 blocks again', fail: 'The belt restarted early. If PE1 blocks during the delay, the 2 s must start over.' },
        { wait: 800, expect: { 0: true }, ok: 'Then restarts normally', fail: 'The belt never restarted after the second box cleared.' },
        { set: { 3: false }, wait: 300, expect: { 3: true, 0: false }, ok: 'Red on when overload trips', fail: 'With the overload tripped, red (O:0/3) should be on and the motor off.' },
        { set: { 3: true }, wait: 300, expect: { 3: false }, ok: 'Red off after reset', fail: 'Red should go off once the overload is reset.' }
      ]
    },
    {
      id: 'wo4', num: 'WO-1044', title: 'Count a batch of five',
      from: 'Shipping',
      brief: 'Shipping packs pallets of 5 boxes. Count each box that reaches PE1. After the 5th box, end the batch: the line drops out of run mode (green off, belt stays stopped). Pressing START begins a new batch from zero.',
      req: ['Count boxes at PE1 with CTU on C5:0, preset 5.', 'After the 5th box, run mode ends and the belt stays stopped.', 'START resets the count (RES C5:0) and starts the next batch.', 'Boxes 1 to 4 must not end the batch.'],
      learn: [
        'A CTU (count up) adds 1 each time its rung goes from false to true. Holding the rung true does not count again. When the count reaches the preset, its DN bit turns on.',
        'Counters keep their value until something resets them with RES. Timers reset themselves, counters do not.',
        'Rung order matters. The PLC solves rungs top to bottom each scan, so a bit written in rung 3 is not seen by rung 1 until the next scan.'
      ],
      hints: [
        'Rung: XIC I:0/2, CTU C5:0 with preset 5.',
        'Rung: XIC I:0/0, RES C5:0. (START resets the counter.)',
        'Add XIO C5:0/DN in series in the run-mode rung, after the seal-in branch.'
      ],
      answer: { version: 1, rungs: [
        rung('Count boxes at the end', [[c('XIC', 'I:0/2')]], { op: 'CTU', addr: 'C5:0', pre: 5 }),
        rung('START begins a new batch', [[c('XIC', 'I:0/0')]], { op: 'RES', addr: 'C5:0', pre: 0 }),
        sealIn('B3:0/0', [c('XIO', 'C5:0/DN')]),
        rung('Delay after the end clears', [[c('XIC', 'B3:0/0'), c('XIO', 'I:0/2')]], { op: 'TON', addr: 'T4:0', pre: 2000 }),
        rung('Run conveyor after the delay', [[c('XIC', 'B3:0/0'), c('XIC', 'T4:0/DN')]], { op: 'OTE', addr: 'O:0/0', pre: 0 }),
        rung('Green: line in run mode', [[c('XIC', 'B3:0/0')]], { op: 'OTE', addr: 'O:0/1', pre: 0 }),
        rung('Amber: box waiting for packer', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/2')]], { op: 'OTE', addr: 'O:0/2', pre: 0 }),
        rung('Red: overload tripped', [[c('XIO', 'I:0/3')]], { op: 'OTE', addr: 'O:0/3', pre: 0 })
      ] },
      test: (() => {
        const s = [{ set: { 0: true }, wait: 200 }, { set: { 0: false }, wait: 2500, expect: { 0: true, 1: true }, ok: 'Batch starts on START', fail: 'After START, the line should be running.' }];
        for (let i = 1; i <= 4; i++) s.push({ set: { 2: true }, wait: 400 }, { set: { 2: false }, wait: 2500, expect: { 0: true, 1: true }, ok: i === 4 ? 'Boxes 1 to 4 keep the line running' : null, fail: `The line stopped after box ${i}. It should run until the 5th box.` });
        s.push({ set: { 2: true }, wait: 400 }, { set: { 2: false }, wait: 3000, expect: { 0: false, 1: false }, ok: '5th box ends the batch', fail: 'After the 5th box the belt and green light should stay off.' });
        s.push({ set: { 0: true }, wait: 200 }, { set: { 0: false }, wait: 2500, expect: { 0: true, 1: true }, ok: 'START begins a new batch', fail: 'START did not begin a new batch. Reset the counter with RES C5:0 on START.' });
        s.push({ set: { 2: true }, wait: 400 }, { set: { 2: false }, wait: 2500, expect: { 0: true }, ok: 'New batch counts from zero', fail: 'The new batch ended after one box, so the count was not reset to zero.' });
        return s;
      })()
    }
  ];


  // ---------- Cell 2: pneumatic sorter ----------
  const SORTER_IO = {
    'I:0/0': { tag: 'START_PB', desc: 'Start pushbutton, NO' },
    'I:0/1': { tag: 'STOP_PB', desc: 'Stop pushbutton, NC (ON when not pressed)' },
    'I:0/2': { tag: 'PE_TALL', desc: 'High photo-eye, ON when a tall box passes' },
    'I:0/3': { tag: 'PE_PUSH', desc: 'Low photo-eye at the pusher, ON when any box is there' },
    'I:0/4': { tag: 'CYL_RET', desc: 'Reed switch, cylinder retracted' },
    'I:0/5': { tag: 'CYL_EXT', desc: 'Reed switch, cylinder extended' },
    'I:0/6': { tag: 'AIR_OK', desc: 'Pressure switch, ON above 4 bar' },
    'I:0/15': { tag: 'SAFETY_OK', desc: 'Safety relay SR1 auxiliary output Y32, ON when the safety circuit is made (E-stop out, reset done)' },
    'O:0/0': { tag: 'CONV_RUN', desc: 'Conveyor motor contactor K2' },
    'O:0/1': { tag: 'SOL_EXT', desc: 'Valve solenoid Y1, extend (spring return)' },
    'O:0/2': { tag: 'LT_GREEN', desc: 'Stack light green' },
    'O:0/3': { tag: 'LT_RED', desc: 'Stack light red' },
    'B3:0/0': { tag: 'RUN', desc: 'Line in run mode' },
    'B3:0/1': { tag: 'REJ_PEND', desc: 'A tall box is on its way to the pusher' },
    'B3:0/2': { tag: 'FAULT', desc: 'Latched machine fault' }
  };
  const SORTER_INIT = [false, true, false, false, true, false, true];
  const runRung = (extra) => rung('Run mode with seal-in', [
    [c('XIC', 'I:0/0'), c('XIC', 'I:0/1'), c('XIC', 'I:0/15')].concat(extra || []),
    [c('XIC', 'B3:0/0')]
  ], { op: 'OTE', addr: 'B3:0/0', pre: 0 }, [[0, 0], [0, 1]]);
  const sorterStarter = { version: 1, rungs: [
    runRung(),
    rung('Conveyor runs in run mode', [[c('XIC', 'B3:0/0')]], { op: 'OTE', addr: 'O:0/0', pre: 0 }),
    rung('Green: run mode', [[c('XIC', 'B3:0/0')]], { op: 'OTE', addr: 'O:0/2', pre: 0 })
  ] };
  const rejectCore = (runExtra) => [
    rung('Tall box seen: remember it', [[c('XIC', 'I:0/2')]], { op: 'OTL', addr: 'B3:0/1', pre: 0 }),
    rung('Push the tall box, sealed in until full stroke', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/3'), c('XIC', 'B3:0/1'), c('XIO', 'I:0/5')], [null, c('XIC', 'O:0/1'), { op: 'WIRE' }]], { op: 'OTE', addr: 'O:0/1', pre: 0 }, [[0, 1], [0, 3]]),
    rung('Fully out: job done, forget it', [[c('XIC', 'I:0/5')]], { op: 'OTU', addr: 'B3:0/1', pre: 0 }),
    rung('Belt waits while pushing and until the rod is back', [[c('XIC', 'B3:0/0'), c('XIO', 'O:0/1'), c('XIC', 'I:0/4')]], { op: 'OTE', addr: 'O:0/0', pre: 0 }),
    rung('Green: run mode', [[c('XIC', 'B3:0/0')]], { op: 'OTE', addr: 'O:0/2', pre: 0 })
  ];
  const sorterStart = [{ set: { 0: true }, wait: 200 }, { set: { 0: false }, wait: 300 }];
  const SORTER_WO = [
    {
      id: 'wo21', num: 'WO-2101', title: 'Tall boxes reaching shipping',
      from: 'Quality',
      brief: 'The new sorter runs, but nothing is programmed for the pusher, so tall boxes go straight to shipping. Use the high photo-eye to spot tall boxes and push them into the reject bin with the air cylinder.',
      req: ['When PE_TALL (I:0/2) sees a box, latch REJ_PEND (B3:0/1).', 'When that box reaches PE_PUSH (I:0/3), stop the belt and extend the cylinder (O:0/1) until CYL_EXT (I:0/5) is made, even after the box slides out of the eye.', 'Then let the cylinder retract and clear REJ_PEND.', 'The belt restarts only once CYL_RET (I:0/4) shows the rod is back.', 'Short boxes pass the pusher without stopping.'],
      learn: [
        'Two sensors, one decision: the high eye only sees tall boxes, but it is in the wrong place to push. So you remember the decision in a bit (OTL) and act on it later at the pusher.',
        'The box slides out of PE_PUSH before the cylinder reaches full stroke, so the solenoid needs a seal-in, just like the motor in cell 1.',
        'The valve is single solenoid with a spring return. Energize Y1 and the cylinder extends; drop it and the spring pulls it back. So you only need to hold O:0/1 on until the extended reed switch is made.',
        'Reed switches are magnetic sensors strapped to the cylinder body. They tell the PLC where the piston really is, instead of guessing with a timer.',
        'This works because only one box fits between the two eyes. Lines with many boxes between sensors track them with shift registers instead.'
      ],
      hints: [
        'New rung: XIC PE_TALL, OTL B3:0/1.',
        'Pusher rung: XIC RUN, XIC PE_PUSH, XIC REJ_PEND, XIO CYL_EXT, OTE O:0/1. Branch around PE_PUSH and REJ_PEND with XIC O:0/1 so it seals in. Then: XIC CYL_EXT, OTU B3:0/1.',
        'Change the conveyor rung to XIC RUN, XIO O:0/1, XIC CYL_RET.'
      ],
      starter: sorterStarter,
      answer: { version: 1, rungs: [runRung()].concat(rejectCore()) },
      test: sorterStart.concat([
        { expect: { 0: true, 1: false }, ok: 'Belt runs, pusher home', fail: 'After START the conveyor (O:0/0) should run and the solenoid (O:0/1) be off.' },
        { set: { 3: true }, wait: 300, expect: { 0: true, 1: false }, ok: 'Short box passes the pusher', fail: 'A short box at the pusher stopped the belt or fired the cylinder.' },
        { set: { 3: false }, wait: 200 },
        { set: { 2: true }, wait: 300 }, { set: { 2: false }, wait: 300, expect: { 0: true, 1: false }, ok: 'Tall box noted, belt keeps going', fail: 'The belt should keep running until the tall box reaches the pusher.' },
        { set: { 3: true }, wait: 100, expect: { 1: true, 0: false }, ok: 'At the pusher: belt stops, cylinder extends', fail: 'When the tall box reached PE_PUSH, the belt should stop and O:0/1 turn on.' },
        { set: { 4: false }, wait: 200 }, { set: { 3: false }, wait: 200, expect: { 1: true }, ok: 'Push keeps going after the box leaves the eye', fail: 'The cylinder dropped out as soon as the box slid out of PE_PUSH, before full stroke. Seal in O:0/1 with a branch around PE_PUSH and REJ_PEND.' },
        { set: { 5: true }, wait: 100, expect: { 1: false }, ok: 'Solenoid drops at full stroke', fail: 'O:0/1 should turn off once CYL_EXT is made.' },
        { set: { 5: false }, wait: 300, expect: { 0: false, 1: false }, ok: 'Belt waits for the rod to come home', fail: 'The belt restarted before CYL_RET was made, or the cylinder fired again.' },
        { set: { 4: true }, wait: 200, expect: { 0: true }, ok: 'Belt restarts when retracted', fail: 'The belt should restart once CYL_RET is made.' },
        { set: { 3: true }, wait: 300, expect: { 1: false, 0: true }, ok: 'Reject memory was cleared', fail: 'The next short box got pushed. Clear REJ_PEND (OTU) when the push is done.' }
      ])
    },
    {
      id: 'wo22', num: 'WO-2102', title: 'Line hangs when the air drops',
      from: 'Night shift',
      brief: 'Last night the air compressor tripped. The pusher never came out, the belt sat stopped forever and nobody knew why. Make the machine detect it: no air, or a cylinder that does not reach full stroke in 2 seconds, is a fault.',
      req: ['Line cannot be in run mode while AIR_OK (I:0/6) is off.', 'If O:0/1 is on for 2 s without CYL_EXT, latch FAULT (B3:0/2) using TON T4:0.', 'FAULT drops run mode, which turns off the belt and the solenoid.', 'Red O:0/3 on while FAULT is latched or AIR_OK is off.', 'Pressing STOP clears FAULT.', 'Everything from WO-2101 still works.'],
      learn: [
        'This is a "failed to reach position" fault, the most common fault check on pneumatics. You give the motion a reasonable time and alarm if the sensor never makes.',
        'Latch faults (OTL) instead of using OTE, so the red light stays on after the condition clears. The operator must acknowledge it, and the tech gets to see what happened.',
        'Try it in the game: close the air valve on the blue air unit next to the sorter, send a tall box through and watch your fault logic catch it.'
      ],
      hints: [
        'Add XIC AIR_OK and XIO FAULT in series in the run-mode rung, after the seal-in branch.',
        'Rung: XIC O:0/1, TON T4:0 preset 2000. Rung: XIC T4:0/DN, OTL B3:0/2. Rung: XIO STOP_PB, OTU B3:0/2.',
        'Red rung: XIO AIR_OK with a branch XIC FAULT around it, OTE O:0/3.'
      ],
      answer: { version: 1, rungs: [runRung([c('XIC', 'I:0/6'), c('XIO', 'B3:0/2')])].concat(rejectCore(), [
        rung('Cylinder too slow to extend', [[c('XIC', 'O:0/1')]], { op: 'TON', addr: 'T4:0', pre: 2000 }),
        rung('Latch the fault', [[c('XIC', 'T4:0/DN')]], { op: 'OTL', addr: 'B3:0/2', pre: 0 }),
        rung('STOP acknowledges the fault', [[c('XIO', 'I:0/1')]], { op: 'OTU', addr: 'B3:0/2', pre: 0 }),
        rung('Red: no air or fault', [[c('XIO', 'I:0/6')], [c('XIC', 'B3:0/2')]], { op: 'OTE', addr: 'O:0/3', pre: 0 }, [[0, 0], [0, 1]])
      ]) },
      test: sorterStart.concat([
        { expect: { 0: true, 3: false }, ok: 'Runs normally with air', fail: 'After START the belt should run with the red light off.' },
        { set: { 6: false }, wait: 300, expect: { 0: false, 3: true }, ok: 'Loss of air stops the line, red on', fail: 'With AIR_OK off, the belt should stop and red (O:0/3) come on.' },
        { set: { 6: true }, wait: 300, expect: { 0: false, 3: false }, ok: 'Air back: red off, line waits for START', fail: 'When air returns, red should go off and the line should stay stopped until START.' },
        ...sorterStart,
        { set: { 2: true }, wait: 300 }, { set: { 2: false, 3: true }, wait: 300, expect: { 1: true }, ok: 'Tall box: cylinder commanded', fail: 'The reject sequence from WO-2101 stopped working.' },
        { set: { 4: false }, wait: 1500, expect: { 1: true, 3: false }, ok: 'No fault before 2 s', fail: 'The fault came on too early. Give the cylinder 2 s.' },
        { wait: 700, expect: { 1: false, 0: false, 3: true }, ok: 'Stuck cylinder faults after 2 s', fail: 'After 2 s without CYL_EXT, FAULT should latch: solenoid off, belt off, red on.' },
        { set: { 4: true }, wait: 300, expect: { 3: true }, ok: 'Fault stays latched', fail: 'The red light went off by itself. Latch the fault with OTL.' },
        { set: { 1: false }, wait: 200 }, { set: { 1: true }, wait: 200, expect: { 3: false }, ok: 'STOP clears the fault', fail: 'Pressing STOP should clear FAULT.' }
      ])
    }
  ];

  // ---------- Cell 3: palletizer ----------
  const PAL_IO = {
    'I:0/0': { tag: 'START_PB', desc: 'Start pushbutton, NO' },
    'I:0/1': { tag: 'STOP_PB', desc: 'Stop pushbutton, NC (ON when not pressed)' },
    'I:0/2': { tag: 'BOX_AT_PICK', desc: 'Photo-eye, a box is waiting at the pick point' },
    'I:0/3': { tag: 'AT_PICK', desc: 'Limit switch, gantry over the pick point' },
    'I:0/4': { tag: 'AT_PLACE', desc: 'Limit switch, gantry over the pallet slot' },
    'I:0/5': { tag: 'HEAD_UP', desc: 'Prox switch, head fully up' },
    'I:0/6': { tag: 'HEAD_DOWN', desc: 'Compliance switch, head touching the box or stack' },
    'I:0/7': { tag: 'VAC_OK', desc: 'Vacuum switch, a box is held on the cup' },
    'I:0/8': { tag: 'PAL_IN_POS', desc: 'Prox switch, pallet in build position' },
    'I:0/9': { tag: 'CURTAIN_OK', desc: 'Light curtain status output (non-safety, its OSSDs go to SR1), ON when clear' },
    'I:0/10': { tag: 'RESET_PB', desc: 'Blue reset pushbutton, NO' },
    'I:0/15': { tag: 'SAFETY_OK', desc: 'Safety relay SR1 auxiliary output Y32, ON when the safety circuit is made (E-stop out, reset done)' },
    'O:0/0': { tag: 'INFEED', desc: 'Infeed conveyor motor' },
    'O:0/1': { tag: 'TRAV_FWD', desc: 'Gantry traverse toward the pallet' },
    'O:0/2': { tag: 'TRAV_REV', desc: 'Gantry traverse toward the pick point' },
    'O:0/3': { tag: 'HEAD_LOWER', desc: 'Lower the head (rises on its own when off)' },
    'O:0/4': { tag: 'VACUUM', desc: 'Vacuum generator valve' },
    'O:0/5': { tag: 'PAL_CONV', desc: 'Pallet conveyor motor' },
    'O:0/6': { tag: 'LT_GREEN', desc: 'Stack light green' },
    'O:0/7': { tag: 'LT_AMBER', desc: 'Stack light amber' },
    'O:0/8': { tag: 'LT_RED', desc: 'Stack light red' },
    'B3:0/0': { tag: 'RUN', desc: 'Machine in run mode' },
    'B3:0/6': { tag: 'SAFE_FLT', desc: 'Light curtain was broken, needs RESET' }
  };
  const PAL_INIT = [false, true, false, true, false, true, false, false, true, true, false];
  const W = op => ({ op: 'WIRE' });
  const palRun = (extra) => rung('Run mode with seal-in', [
    [c('XIC', 'I:0/0'), c('XIC', 'I:0/1')].concat(extra || []),
    [c('XIC', 'B3:0/0')]
  ], { op: 'OTE', addr: 'B3:0/0', pre: 0 }, [[0, 0], [0, 1]]);
  const palStarter = { version: 1, rungs: [
    palRun(),
    rung('Infeed belt runs in run mode, boxes queue at the end stop', [[c('XIC', 'B3:0/0')]], { op: 'OTE', addr: 'O:0/0', pre: 0 }),
    rung('Green: run mode', [[c('XIC', 'B3:0/0')]], { op: 'OTE', addr: 'O:0/6', pre: 0 })
  ] };
  const pickPlace = (pickExtra) => [
    rung('Lower: to pick a box, or to set the held box on the pallet', [
      [c('XIC', 'B3:0/0'), c('XIC', 'I:0/3'), c('XIC', 'I:0/2'), c('XIC', 'I:0/8'), c('XIO', 'I:0/7')].concat(pickExtra || []),
      [null, c('XIC', 'I:0/4'), c('XIC', 'I:0/7'), W(), W()].concat(pickExtra ? [W()] : [])
    ], { op: 'OTE', addr: 'O:0/3', pre: 0 }, [[0, 1], [0, pickExtra ? 6 : 5]]),
    rung('Vacuum on when the head touches the box at the pick point', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/3'), c('XIC', 'I:0/6')]], { op: 'OTL', addr: 'O:0/4', pre: 0 }),
    rung('Vacuum off when the box touches down on the pallet', [[c('XIC', 'I:0/4'), c('XIC', 'I:0/6')]], { op: 'OTU', addr: 'O:0/4', pre: 0 }),
    rung('Travel to the pallet with a box, head up', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/7'), c('XIC', 'I:0/5'), c('XIO', 'I:0/4')]], { op: 'OTE', addr: 'O:0/1', pre: 0 }),
    rung('Travel back empty, head up', [[c('XIC', 'B3:0/0'), c('XIO', 'O:0/4'), c('XIC', 'I:0/5'), c('XIO', 'I:0/3')]], { op: 'OTE', addr: 'O:0/2', pre: 0 })
  ];
  const palletChange = [
    rung('Count boxes in this layer', [[c('XIC', 'I:0/4'), c('XIC', 'I:0/6')]], { op: 'CTU', addr: 'C5:0', pre: 4 }),
    rung('Layer full: count a layer', [[c('XIC', 'C5:0/DN')]], { op: 'CTU', addr: 'C5:1', pre: 3 }),
    rung('Layer full: start the next layer', [[c('XIC', 'C5:0/DN')]], { op: 'RES', addr: 'C5:0', pre: 0 }),
    rung('Pallet full, or no pallet yet: run the pallet conveyor', [[c('XIC', 'B3:0/0'), c('XIC', 'C5:1/DN')], [null, c('XIO', 'I:0/8')]], { op: 'OTE', addr: 'O:0/5', pre: 0 }, [[0, 1], [0, 2]]),
    rung('Full pallet has left: new pallet starts from zero', [[c('XIO', 'I:0/8')]], { op: 'RES', addr: 'C5:1', pre: 0 }),
    rung('Amber: changing pallets', [[c('XIC', 'O:0/5')]], { op: 'OTE', addr: 'O:0/7', pre: 0 })
  ];
  const pressAt = (t, key, dur) => [{ t, set: { [key]: true } }, { t: t + (dur || 0.3), set: { [key]: false } }];
  const PAL_WO = [
    {
      id: 'wo31', num: 'WO-3101', title: 'Gantry does nothing',
      from: 'Commissioning engineer',
      brief: 'The palletizer is wired and the infeed runs, but nobody wrote the gantry logic. Make it pick each box off the infeed with the vacuum cup and set it on the pallet. The gantry places each box in the next slot by itself; you only drive the axes and the vacuum.',
      req: ['Lower the head over a waiting box until VAC_OK, then let it rise.', 'Vacuum on (OTL O:0/4) when the head touches the box at the pick point.', 'Travel to the pallet only with a box held and the head up.', 'Lower onto the pallet, release the vacuum (OTU) on HEAD_DOWN, rise, travel back.', 'Never move sideways with the head down, never drive forward and reverse together, never drop a box.'],
      learn: [
        'This program is "event driven": each move starts when the sensors show the last move finished. That is why every axis has a sensor at both ends. Never trust a timer to tell you where something is.',
        'The vacuum is latched (OTL/OTU) because it must stay on through several moves: down, up, across and down again.',
        'Interlock the traverse with HEAD_UP. Moving sideways with the head down is how gantries get crashed in real plants.',
        'Waiting for VAC_OK before rising is what stops the gantry lifting off without the box.'
      ],
      hints: [
        'Lower rung, main line: RUN, AT_PICK, BOX_AT_PICK, PAL_IN_POS, XIO VAC_OK. Branch around columns 1 to 4 with AT_PLACE, VAC_OK.',
        'Vacuum: RUN, AT_PICK, HEAD_DOWN to OTL O:0/4. And AT_PLACE, HEAD_DOWN to OTU O:0/4.',
        'Forward: RUN, VAC_OK, HEAD_UP, XIO AT_PLACE. Reverse: RUN, XIO VACUUM (O:0/4), HEAD_UP, XIO AT_PICK.'
      ],
      starter: palStarter,
      answer: { version: 1, rungs: palStarter.rungs.concat(pickPlace()) },
      test: { kind: 'run', seconds: 75, script: pressAt(0.5, 0),
        checks: s => [
          [s.placed >= 5, `Gantry stacked ${s.placed} boxes in 75 s`, `Only ${s.placed} boxes reached the pallet in 75 s. A working cycle stacks at least 5.`],
          [s.dropped === 0, 'No boxes dropped', `${s.dropped} box(es) were dropped.`],
          [s.crashes === 0, 'Never moved with the head down', 'The gantry moved sideways with the head down. Add HEAD_UP to both travel rungs.'],
          [s.conflicts === 0, 'Never drove both directions', 'Forward and reverse were on together.']
        ] }
    },
    {
      id: 'wo32', num: 'WO-3102', title: 'Pallets get overloaded',
      from: 'Shipping',
      brief: 'The gantry keeps stacking past 3 layers and boxes fall off. Count 4 boxes per layer and 3 layers per pallet. When the pallet is full, stop picking and run the pallet conveyor until a new empty pallet is in position.',
      req: ['C5:0 counts boxes in the layer (preset 4). When done, count a layer on C5:1 and reset C5:0.', 'C5:1 (preset 3) done means the pallet is full: no more picking.', 'Run the pallet conveyor O:0/5 while the pallet is full or no pallet is in position.', 'Reset C5:1 once the full pallet has left.', 'Amber O:0/7 on while changing pallets. Every pallet ships with exactly 12 boxes.'],
      learn: [
        'Cascading counters: one counter counts boxes, and every time it is done it bumps a second counter and resets itself. Real palletizers count boxes, layers and pallets this way.',
        'The pallet conveyor rung has a branch: run while full, keep running while the sensor shows no pallet. It stops by itself when the new pallet trips PAL_IN_POS.',
        'Counting on AT_PLACE and HEAD_DOWN works because CTU only counts the moment the rung goes true, not the whole time the head is down.'
      ],
      hints: [
        'Rungs: AT_PLACE + HEAD_DOWN to CTU C5:0 preset 4. C5:0/DN to CTU C5:1 preset 3. C5:0/DN to RES C5:0.',
        'Pallet conveyor: RUN, C5:1/DN, with a branch XIO PAL_IN_POS around C5:1/DN. Then XIO PAL_IN_POS to RES C5:1.',
        'Add XIO C5:1/DN at the end of the main line of the lower rung, so it stops picking when full.'
      ],
      answer: { version: 1, rungs: palStarter.rungs.concat(pickPlace([c('XIO', 'C5:1/DN')]), palletChange) },
      test: { kind: 'run', seconds: 240, script: pressAt(0.5, 0),
        checks: s => [
          [s.shipped >= 1, `${s.shipped} full pallet(s) shipped`, 'No pallet was sent out in 4 minutes.'],
          [s.shippedCounts.every(n => n === 12), 'Every pallet left with exactly 12 boxes', `A pallet left with ${s.shippedCounts.find(n => n !== 12)} boxes instead of 12.`],
          [s.dropped === 0, 'No boxes dropped', `${s.dropped} box(es) dropped. Did the gantry keep stacking on a full pallet?`],
          [!!s.palletAt() && s.placed > s.shipped * 12, 'New pallet in position and being stacked', 'After the change the new pallet was not stopped in position, or stacking did not resume.']
        ] }
    },
    {
      id: 'wo33', num: 'WO-3103', title: 'Light curtain not wired in',
      from: 'Safety officer',
      brief: 'There is a light curtain around the pallet area but the program ignores it. If anyone breaks it, all motion must stop, but the vacuum must keep holding any box. The machine may only run again after the area is clear, RESET is pressed and then START.',
      req: ['Breaking the curtain (CURTAIN_OK off) latches SAFE_FLT (B3:0/6) and drops run mode.', 'Vacuum stays on so a held box is not dropped.', 'RESET (I:0/10) clears SAFE_FLT only when the curtain is clear.', 'START alone must not restart the machine after a curtain break.', 'Red O:0/8 on while SAFE_FLT is latched.'],
      learn: [
        'On a real machine the light curtain goes to a safety relay or safety PLC that cuts power to the motors directly. The PLC logic you write here is the "standard" side that stops the sequence cleanly and tells the operator what happened.',
        'Separate RESET and START is required by machine safety standards: RESET says "the area is clear", START is a separate decision to make the machine move.',
        'Keeping the vacuum on is deliberate. Stopping safely includes not dropping the load on someone.',
        'Try it in the game: walk into the pallet area through the light curtain posts.'
      ],
      hints: [
        'Rung: XIO CURTAIN_OK to OTL B3:0/6. Rung: RESET_PB, CURTAIN_OK to OTU B3:0/6.',
        'In the run-mode rung add XIC CURTAIN_OK and XIO SAFE_FLT after the seal-in branch.',
        'Red: XIC SAFE_FLT to OTE O:0/8. The vacuum already uses OTL/OTU, so it holds by itself.'
      ],
      answer: { version: 1, rungs: [palRun([c('XIC', 'I:0/9'), c('XIO', 'B3:0/6')])].concat(palStarter.rungs.slice(1), pickPlace([c('XIO', 'C5:1/DN')]), palletChange, [
        rung('Curtain broken: latch the safety fault', [[c('XIO', 'I:0/9')]], { op: 'OTL', addr: 'B3:0/6', pre: 0 }),
        rung('RESET clears it, only with the area clear', [[c('XIC', 'I:0/10'), c('XIC', 'I:0/9')]], { op: 'OTU', addr: 'B3:0/6', pre: 0 }),
        rung('Red: safety fault', [[c('XIC', 'B3:0/6')]], { op: 'OTE', addr: 'O:0/8', pre: 0 })
      ]) },
      test: { kind: 'run', seconds: 70,
        script: [...pressAt(0.5, 0), { t: 12, person: true }, { t: 16, person: false }, ...pressAt(18, 0), ...pressAt(21, 10), ...pressAt(22, 0)],
        watch: (s, t, O, log) => {
          if (t > 12.05 && t < 16 && !O[8]) log.noRed = true;
          if (t > 16.1 && t < 21 && (O[0] || O[1] || O[2] || O[3] || O[5])) log.restarted = true;
          if (t > 16.1 && t < 21 && !O[8]) log.redOff = true;
          if (t === 22) log.placedAt22 = s.placed;
        },
        checks: (s, log) => [
          [s.unsafe < 0.05, 'All motion stopped while the curtain was broken', 'Something kept moving while a person was inside the light curtain.'],
          [s.dropped === 0, 'Vacuum held the box', 'A box was dropped. The vacuum must stay on when the curtain trips.'],
          [!log.noRed && !log.redOff, 'Red light on until RESET', 'Red O:0/8 should be on from the curtain break until RESET.'],
          [!log.restarted, 'START alone did not restart it', 'The machine moved again before RESET was pressed.'],
          [s.placed > (log.placedAt22 || 0), 'Runs again after RESET and START', 'After RESET then START the gantry did not carry on.']
        ] }
    }
  ];

  // ---------- Cell 4: batch mixer ----------
  const MIX_IO = {
    'I:0/0': { tag: 'START_PB', desc: 'Start pushbutton, NO' },
    'I:0/1': { tag: 'STOP_PB', desc: 'Stop pushbutton, NC (ON when not pressed)' },
    'I:0/2': { tag: 'LVL_LOW', desc: 'Level switch, ON when liquid is above the low mark (100 L)' },
    'I:0/3': { tag: 'LVL_HIGH', desc: 'Level switch, ON at the high mark (800 L)' },
    'I:0/4': { tag: 'OVERFLOW_OK', desc: 'Overflow switch, ON while below 950 L (fail-safe)' },
    'I:1.0': { tag: 'TEMP', desc: 'Temperature transmitter, °C (analog input)' },
    'I:0/15': { tag: 'SAFETY_OK', desc: 'Safety relay SR1 auxiliary output Y32, ON when the safety circuit is made (E-stop out, reset done)' },
    'O:0/0': { tag: 'FILL_VLV', desc: 'Fill valve' },
    'O:0/1': { tag: 'DRAIN_VLV', desc: 'Drain valve' },
    'O:0/2': { tag: 'AGITATOR', desc: 'Agitator motor' },
    'O:0/3': { tag: 'HEATER', desc: 'Immersion heater contactor' },
    'O:0/4': { tag: 'LT_GREEN', desc: 'Stack light green, batch running' },
    'O:0/5': { tag: 'LT_RED', desc: 'Stack light red, fault' },
    'B3:0/1': { tag: 'FILLING', desc: 'Step 1: filling' },
    'B3:0/2': { tag: 'MIXING', desc: 'Step 2: mixing' },
    'B3:0/3': { tag: 'DRAINING', desc: 'Step 3: draining' },
    'B3:0/5': { tag: 'ABORT', desc: 'Stop the batch' },
    'B3:0/6': { tag: 'FAULT', desc: 'Latched overflow fault' }
  };
  const MIX_INIT = [false, true, false, false, true];
  const cmp = (op, addr, k) => ({ op, addr, k });
  function mixerProg(o) {
    const R = [];
    R.push(rung('START begins a batch when idle', [[c('XIC', 'I:0/0'), c('XIC', 'I:0/1'), c('XIO', 'B3:0/1'), c('XIO', 'B3:0/2'), c('XIO', 'B3:0/3')].concat(o.fault ? [c('XIO', 'B3:0/6')] : [])], { op: 'OTL', addr: 'B3:0/1', pre: 0 }));
    R.push(rung('Step 1: fill', [[c('XIC', 'B3:0/1')]], { op: 'OTE', addr: 'O:0/0', pre: 0 }));
    R.push(rung('Full: go to step 2', [[c('XIC', 'B3:0/1'), c('XIC', 'I:0/3')]], { op: 'OTL', addr: 'B3:0/2', pre: 0 }));
    R.push(rung('Leave step 1', [[c('XIC', 'B3:0/2')]], { op: 'OTU', addr: 'B3:0/1', pre: 0 }));
    R.push(rung(o.heat ? 'Step 2: mix 10 s at temperature' : 'Step 2: mix for 10 s', [[c('XIC', 'B3:0/2')].concat(o.heat ? [cmp('GEQ', 'I:1.0', 60)] : [])], { op: 'TON', addr: 'T4:0', pre: 10000 }));
    R.push(rung('Agitator runs while mixing', [[c('XIC', 'B3:0/2')].concat(o.lock ? [c('XIC', 'I:0/2')] : [])], { op: 'OTE', addr: 'O:0/2', pre: 0 }));
    if (o.heat) {
      R.push(rung('Heater on below 60 °C', [[c('XIC', 'B3:0/2')].concat(o.lock ? [c('XIC', 'I:0/2')] : [], [cmp('LES', 'I:1.0', 60)])], { op: 'OTL', addr: 'O:0/3', pre: 0 }));
      R.push(rung('Heater off above 65 °C', [[cmp('GRT', 'I:1.0', 65)]], { op: 'OTU', addr: 'O:0/3', pre: 0 }));
      R.push(o.lock ? rung('Heater off when not mixing or tank low', [[c('XIO', 'B3:0/2')], [c('XIO', 'I:0/2')]], { op: 'OTU', addr: 'O:0/3', pre: 0 }, [[0, 0], [0, 1]])
        : rung('Heater off when not mixing', [[c('XIO', 'B3:0/2')]], { op: 'OTU', addr: 'O:0/3', pre: 0 }));
    }
    R.push(rung('Mixed: go to step 3', [[c('XIC', 'T4:0/DN')]], { op: 'OTL', addr: 'B3:0/3', pre: 0 }));
    R.push(rung('Leave step 2', [[c('XIC', 'B3:0/3')]], { op: 'OTU', addr: 'B3:0/2', pre: 0 }));
    R.push(rung('Step 3: drain', [[c('XIC', 'B3:0/3')]], { op: 'OTE', addr: 'O:0/1', pre: 0 }));
    R.push(rung('Empty: batch done', [[c('XIC', 'B3:0/3'), c('XIO', 'I:0/2')]], { op: 'OTU', addr: 'B3:0/3', pre: 0 }));
    if (o.fault) {
      R.push(rung('Overflow switch: latch the fault', [[c('XIO', 'I:0/4')]], { op: 'OTL', addr: 'B3:0/6', pre: 0 }));
      R.push(rung('STOP clears the fault once the level is safe', [[c('XIO', 'I:0/1'), c('XIC', 'I:0/4')]], { op: 'OTU', addr: 'B3:0/6', pre: 0 }));
      R.push(rung('Abort on STOP or fault', [[c('XIO', 'I:0/1')], [c('XIC', 'B3:0/6')]], { op: 'OTE', addr: 'B3:0/5', pre: 0 }, [[0, 0], [0, 1]]));
    } else R.push(rung('Abort on STOP', [[c('XIO', 'I:0/1')]], { op: 'OTE', addr: 'B3:0/5', pre: 0 }));
    ['B3:0/1', 'B3:0/2', 'B3:0/3'].forEach(b => R.push(rung('Abort clears the step', [[c('XIC', 'B3:0/5')]], { op: 'OTU', addr: b, pre: 0 })));
    R.push(rung('Green: batch running', [[c('XIC', 'B3:0/1')], [c('XIC', 'B3:0/2')], [c('XIC', 'B3:0/3')]], { op: 'OTE', addr: 'O:0/4', pre: 0 }, [[0, 0], [0, 1], [1, 0], [1, 1]]));
    if (o.fault) R.push(rung('Red: fault', [[c('XIC', 'B3:0/6')]], { op: 'OTE', addr: 'O:0/5', pre: 0 }));
    return P.lx.withScaling({ version: 1, rungs: R }, 'c4', MIX_IO); // starts with the CPT that scales TEMP_RAW into TEMP
  }
  const mixStarter = P.lx.withScaling({ version: 1, rungs: [
    rung('START opens the fill valve. Nothing ever closes it!', [[c('XIC', 'I:0/0'), c('XIC', 'I:0/1')]], { op: 'OTL', addr: 'B3:0/1', pre: 0 }),
    rung('Step 1: fill', [[c('XIC', 'B3:0/1')]], { op: 'OTE', addr: 'O:0/0', pre: 0 })
  ] }, 'c4', MIX_IO);
  const MIX_WO = [
    {
      id: 'wo41', num: 'WO-4101', title: 'Mixer overflows every batch',
      from: 'Production supervisor',
      brief: 'Operators press START and the tank fills until it spills over. Turn it into an automatic batch: fill to the high level, mix for 10 seconds, drain until empty, then wait for the next START.',
      req: ['Use step bits: FILLING (B3:0/1), MIXING (B3:0/2), DRAINING (B3:0/3).', 'START only begins a batch when no step is active.', 'Fill until LVL_HIGH, then mix with the agitator for 10 s (TON T4:0).', 'Then drain until LVL_LOW goes off. Fill and drain are never open together.', 'STOP aborts the batch (clears all steps). Green O:0/4 on while any step is active.'],
      learn: [
        'This is a sequence: the machine is always in exactly one step, and each step has a "done" condition that moves it to the next. Each step bit is set (OTL) by the previous step’s done condition and cleared (OTU) when the next step starts.',
        'Real batch plants are built this way, often with a standard called ISA-88. A step-by-step layout makes it obvious where a stuck machine is waiting: just look at which step bit is on.',
        'The outputs only look at step bits (FILL_VLV = FILLING), so valves can never fight each other.'
      ],
      hints: [
        'START rung: START, STOP, XIO FILLING, XIO MIXING, XIO DRAINING to OTL FILLING. FILLING to OTE FILL_VLV.',
        'FILLING + LVL_HIGH to OTL MIXING, and MIXING to OTU FILLING. MIXING to TON T4:0 preset 10000 and to OTE AGITATOR.',
        'T4:0/DN to OTL DRAINING, DRAINING to OTU MIXING, DRAINING to OTE DRAIN_VLV, DRAINING + XIO LVL_LOW to OTU DRAINING. For STOP: XIO STOP to OTE ABORT, then ABORT to OTU each step.'
      ],
      starter: mixStarter,
      answer: mixerProg({}),
      test: { kind: 'run', seconds: 60, script: [{ t: 0.5, set: { 0: true } }, { t: 0.8, set: { 0: false } }],
        checks: (s, log) => [
          [s.spilled === 0, 'No overflow', 'The tank overflowed.'],
          [s.batches >= 1, 'Completed a batch: filled, mixed, drained', s.badBatches ? 'The tank drained before it was mixed for 10 s at the high level.' : 'No batch finished in 60 s.'],
          [s.batchLog[0] && s.batchLog[0].mix < 13, 'Mixed for about 10 s', 'Mixing ran much longer than 10 s.'],
          [s.fight === 0, 'Fill and drain never open together', 'Fill and drain valves were open at the same time.'],
          [s.dryAgit === 0, 'Agitator only ran with liquid', 'The agitator ran in an empty tank.'],
          [!log.refill, 'Waited for START after the batch', 'A second batch started without anyone pressing START.']
        ],
        watch: (s, t, O, log) => { if (s.batches >= 1 && O[0]) log.refill = true; } }
    },
    {
      id: 'wo42', num: 'WO-4102', title: 'Product comes out cold',
      from: 'Quality lab',
      brief: 'The recipe says the product must be mixed for 10 s at 60 to 65 °C. Right now nobody heats it. Use the temperature transmitter (an analog input) to switch the heater on below 60 °C and off above 65 °C while mixing, and only start the mix timer once it is at temperature.',
      req: ['Heater on (OTL O:0/3) while mixing and TEMP < 60.', 'Heater off (OTU) when TEMP > 65, and whenever not mixing.', 'Mix timer T4:0 only runs while mixing and TEMP ≥ 60.', 'Product leaves at 60 to 66 °C and never goes over 68 °C.'],
      learn: [
        'TEMP is an analog input: a number in °C, not just on or off. Compare instructions (GRT, LES, GEQ, ...) turn a number into a true/false contact you can put in a rung.',
        'Switching on at 60 and off at 65 is called on/off control with hysteresis (a deadband). Without the gap the heater contactor would chatter on and off every scan and wear out.',
        'Use the Compare tool in the editor. Pick LES, TEMP, and type 60.',
        'Bigger plants use PID control to hold a temperature smoothly. On/off is what most simple heaters, freezers and boilers really use.'
      ],
      hints: [
        'Rung: MIXING, LES TEMP 60 to OTL HEATER. Rung: GRT TEMP 65 to OTU HEATER. Rung: XIO MIXING to OTU HEATER.',
        'Add GEQ TEMP 60 after MIXING in the TON T4:0 rung.',
        'Watch the TEMP value live under your compare boxes when the editor is online.'
      ],
      answer: mixerProg({ heat: true }),
      test: { kind: 'run', seconds: 100, script: [{ t: 0.5, set: { 0: true } }, { t: 0.8, set: { 0: false } }],
        checks: s => [
          [s.batches >= 1, 'Completed a batch', 'No batch finished in 100 s.'],
          [s.batchLog[0] && s.batchLog[0].mixHot >= 9.5, 'Mixed 10 s at 60 °C or more', 'The product was not held at 60 °C or more for the full 10 s of mixing.'],
          [s.batchLog[0] && s.batchLog[0].temp >= 60 && s.batchLog[0].temp <= 66, `Drained at ${s.batchLog[0] && s.batchLog[0].temp !== null ? s.batchLog[0].temp.toFixed(1) : '?'} °C`, `Product left at ${s.batchLog[0] && s.batchLog[0].temp !== null ? s.batchLog[0].temp.toFixed(1) : '?'} °C, outside 60 to 66.`],
          [s.maxTemp <= 68, 'Never overheated', `Temperature reached ${s.maxTemp.toFixed(1)} °C. Turn the heater off above 65.`],
          [s.dryHeat === 0, 'Heater never ran dry', 'The heater was on without liquid over it.']
        ] }
    },
    {
      id: 'wo43', num: 'WO-4103', title: 'High level switch failed',
      from: 'Maintenance manager',
      brief: 'Last week the high level switch stuck and the tank overflowed. The overflow switch (OVERFLOW_OK) was wired but never used. Also the drain valve has been leaking through. Add protection so neither failure can hurt anything.',
      req: ['When OVERFLOW_OK goes off: latch FAULT (B3:0/6), abort the batch, red O:0/5 on.', 'START cannot begin a batch while FAULT is latched. STOP clears it once the level is safe.', 'Agitator only runs with LVL_LOW on (liquid above the low mark).', 'Heater only runs with LVL_LOW on; turn it off if the level drops.', 'Everything from WO-4102 still works.'],
      learn: [
        'A second, independent sensor for the dangerous condition is standard practice. If the normal sensor fails, the backup stops the process. The overflow switch is wired fail-safe (ON when OK), so a cut wire also trips it.',
        'Interlocks protect equipment from bad sequences or failed parts: an agitator spinning in air ruins its seal, a heater out of the liquid burns out. Put the interlock right in the output rung so it cannot be bypassed by a sequence bug.',
        'The test fakes both failures: a stuck high switch, and a leaking drain valve during mixing.'
      ],
      hints: [
        'Rung: XIO OVERFLOW_OK to OTL FAULT. Rung: XIO STOP, XIC OVERFLOW_OK to OTU FAULT. Make ABORT = XIO STOP with a branch XIC FAULT.',
        'Add XIO FAULT to the START rung. Red: XIC FAULT to OTE O:0/5.',
        'Add XIC LVL_LOW to the agitator rung and the heater-on rung. Add a branch XIO LVL_LOW to the heater-off rung.'
      ],
      answer: mixerProg({ heat: true, lock: true, fault: true }),
      test: { kind: 'run', runs: [
        { name: 'Stuck high switch', seconds: 40, faults: { highStuck: true }, script: [{ t: 0.5, set: { 0: true } }, { t: 0.8, set: { 0: false } }, { t: 25, set: { 0: true } }, { t: 25.3, set: { 0: false } }],
          watch: (s, t, O, log) => { if (t > 25.4 && O[0]) log.restarted = true; if (t > 39.9) { log.red = O[5]; log.fill = O[0]; } },
          checks: (s, log) => [
            [s.spilled === 0, 'Stuck switch: overflow switch saved the tank', 'With the high switch stuck, the tank overflowed.'],
            [log.red && !log.fill, 'Fault latched: fill closed, red on', 'After the overflow trip the fill valve should be closed and red on.'],
            [!log.restarted, 'START blocked while faulted', 'START restarted the fill while the fault was latched.']
          ] },
        { name: 'Leaking drain valve', seconds: 70, faults: {}, script: [{ t: 0.5, set: { 0: true } }, { t: 0.8, set: { 0: false } }, { t: 16, fault: 'leak' }],
          checks: s => [
            [s.dryAgit < 0.1, 'Leak: agitator stopped when the level dropped', 'The tank leaked below the low mark and the agitator kept running.'],
            [s.dryHeat < 0.1, 'Leak: heater stopped when the level dropped', 'The tank leaked below the low mark and the heater stayed on.']
          ] }
      ] }
    }
  ];


  // ---------- Cell 5: labeler with a VFD ----------
  const LAB_IO = {
    'I:0/0': { tag: 'START_PB', desc: 'Start pushbutton, NO' },
    'I:0/1': { tag: 'STOP_PB', desc: 'Stop pushbutton, NC (ON when not pressed)' },
    'I:0/2': { tag: 'PE_BOX', desc: 'Photo-eye, ON while a box is in front of it' },
    'I:0/3': { tag: 'VFD_OK', desc: 'Drive ready relay from VFD1, ON when the drive is healthy (fail-safe)' },
    'I:0/4': { tag: 'AT_SPEED', desc: 'Drive at-speed relay from VFD1, ON when running at the set speed' },
    'I:0/5': { tag: 'TAMP_HOME', desc: 'Reed switch, tamp cylinder retracted' },
    'I:0/6': { tag: 'LABEL_LOW', desc: 'Prox sensor on the roll arm, ON when the label roll is nearly empty' },
    'I:0/7': { tag: 'RESET_PB', desc: 'Blue fault reset pushbutton, NO' },
    'I:0/15': { tag: 'SAFETY_OK', desc: 'Safety relay SR1 auxiliary output Y32, ON when the safety circuit is made (E-stop out, reset done)' },
    'O:0/0': { tag: 'VFD_RUN', desc: 'Drive run forward (to VFD1 terminal DI1)' },
    'O:0/1': { tag: 'SPD_HI', desc: 'Drive speed select (to VFD1 terminal DI2): off = preset 1 slow, on = preset 2 fast' },
    'O:0/2': { tag: 'APPLY', desc: 'Tamp valve solenoid, pushes the label onto the box' },
    'O:0/3': { tag: 'VFD_RESET', desc: 'Drive fault reset (to VFD1 terminal DI3)' },
    'O:0/4': { tag: 'LT_GREEN', desc: 'Stack light green, running at speed' },
    'O:0/5': { tag: 'LT_AMBER', desc: 'Stack light amber, label roll low' },
    'O:0/6': { tag: 'LT_RED', desc: 'Stack light red, drive fault' },
    'B3:0/0': { tag: 'RUN', desc: 'Line in run mode' },
    'B3:0/1': { tag: 'LBL_PEND', desc: 'A box has passed the eye and is waiting for its label' },
    'B3:0/2': { tag: 'TAMP_DUE', desc: 'Travel time is up at either speed: fire the tamp' },
    'B3:0/6': { tag: 'FAULT', desc: 'Latched drive fault' }
  };
  const LAB_INIT = [false, true, false, true, false, true, false, false];
  function labelerProg(o) {
    const R = [];
    R.push(rung('Start/stop with seal-in. The drive must be healthy.', [
      [c('XIC', 'I:0/0'), c('XIC', 'I:0/1'), c('XIC', 'I:0/3')].concat(o.fault ? [c('XIO', 'B3:0/6')] : []),
      [c('XIC', 'B3:0/0')]], { op: 'OTE', addr: 'B3:0/0', pre: 0 }, [[0, 0], [0, 1]]));
    R.push(rung('Run the drive', [[c('XIC', 'B3:0/0')]], { op: 'OTE', addr: 'O:0/0', pre: 0 }));
    R.push(rung(o.slow ? 'Fast speed unless the roll is low' : 'Fast speed', [[c('XIC', 'B3:0/0')].concat(o.slow ? [c('XIO', 'I:0/6')] : [])], { op: 'OTE', addr: 'O:0/1', pre: 0 }));
    if (o.label) {
      R.push(rung('A box passed the eye: label pending', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/2')]], { op: 'OTL', addr: 'B3:0/1', pre: 0 }));
      R.push(rung('Travel time to the tamp at fast speed', [[c('XIC', 'B3:0/1')].concat(o.slow ? [c('XIC', 'O:0/1')] : [])], { op: 'TON', addr: 'T4:0', pre: 1480 }));
      if (o.slow) R.push(rung('Travel time at slow speed', [[c('XIC', 'B3:0/1'), c('XIO', 'O:0/1')]], { op: 'TON', addr: 'T4:2', pre: 3080 }));
      const due = o.slow ? [[c('XIC', 'T4:0/DN')], [c('XIC', 'T4:2/DN')]] : [[c('XIC', 'T4:0/DN')]];
      const dl = o.slow ? [[0, 0], [0, 1]] : [];
      R.push(rung('Tamp dwell 300 ms', due, { op: 'TON', addr: 'T4:1', pre: 300 }, dl));
      R.push(rung('Fire the tamp', o.slow ? [[c('XIC', 'T4:0/DN'), c('XIO', 'T4:1/DN')], [c('XIC', 'T4:2/DN')]] : [[c('XIC', 'T4:0/DN'), c('XIO', 'T4:1/DN')]], { op: 'OTE', addr: 'O:0/2', pre: 0 }, o.slow ? [[0, 0], [0, 1]] : []));
      if (o.slow) R[R.length - 1] = rung('Fire the tamp until the dwell is done', [[c('XIC', 'T4:0/DN')], [c('XIC', 'T4:2/DN')]], { op: 'OTE', addr: 'B3:0/2', pre: 0 }, [[0, 0], [0, 1]]);
      if (o.slow) R.push(rung('Fire the tamp', [[c('XIC', 'B3:0/2'), c('XIO', 'T4:1/DN')]], { op: 'OTE', addr: 'O:0/2', pre: 0 }));
      R.push(rung('Label done', [[c('XIC', 'T4:1/DN')]], { op: 'OTU', addr: 'B3:0/1', pre: 0 }));
    }
    R.push(rung('Green: running at speed', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/4')]], { op: 'OTE', addr: 'O:0/4', pre: 0 }));
    if (o.slow) R.push(rung('Amber: label roll low', [[c('XIC', 'I:0/6')]], { op: 'OTE', addr: 'O:0/5', pre: 0 }));
    if (o.fault) {
      R.push(rung('Drive tripped: latch the fault', [[c('XIO', 'I:0/3')]], { op: 'OTL', addr: 'B3:0/6', pre: 0 }));
      R.push(rung('RESET resets the drive', [[c('XIC', 'I:0/7')]], { op: 'OTE', addr: 'O:0/3', pre: 0 }));
      R.push(rung('Clear the fault once the drive is healthy', [[c('XIC', 'I:0/7'), c('XIC', 'I:0/3')]], { op: 'OTU', addr: 'B3:0/6', pre: 0 }));
      R.push(rung('Red: drive fault', [[c('XIC', 'B3:0/6')]], { op: 'OTE', addr: 'O:0/6', pre: 0 }));
    }
    return { version: 1, rungs: R };
  }
  const labStarter = { version: 1, rungs: [
    rung('Hold START to run. Let go and it stops.', [[c('XIC', 'I:0/0'), c('XIC', 'I:0/1')]], { op: 'OTE', addr: 'O:0/0', pre: 0 })
  ] };
  const press = (t, k) => [{ t, set: { [k || 0]: true } }, { t: t + 0.3, set: { [k || 0]: false } }];
  const LAB_WO = [
    {
      id: 'wo51', num: 'WO-5101', title: 'Commission the new labeler',
      from: 'Project engineer',
      brief: 'The new labeler conveyor runs off a VFD (variable frequency drive) instead of a contactor. Make START/STOP run the drive at the fast preset, only when the drive says it is healthy, and show green once the belt is up to speed.',
      req: ['START latches RUN (B3:0/0); STOP drops it.', 'RUN drives VFD_RUN (O:0/0) and SPD_HI (O:0/1, fast preset).', 'RUN also needs VFD_OK (I:0/3) in the start rung, so a tripped drive drops the line.', 'Green O:0/4 only when running AND the drive reports AT_SPEED (I:0/4).'],
      learn: [
        'A VFD changes the motor speed by changing the frequency it feeds the motor: 60 Hz is full speed, 30 Hz is half. The PLC does not switch the motor power. It just tells the drive "run" and "which speed".',
        'Here the speed is chosen with preset speeds: SPD_HI off means preset 1 (30 Hz), on means preset 2 (60 Hz). The presets, accel and decel times are parameters stored in the drive itself, set from its keypad in the control panel.',
        'Drives speed up along a ramp (the accel time), so the belt is not at speed the instant you start. That is what the AT_SPEED relay is for.'
      ],
      hints: ['Copy the Cell 1 seal-in: START, STOP, VFD_OK in series, with a branch of RUN around START, to OTE RUN.', 'RUN to OTE VFD_RUN. RUN to OTE SPD_HI.', 'RUN and AT_SPEED to OTE LT_GREEN.'],
      starter: labStarter,
      answer: labelerProg({}),
      test: { kind: 'run', runs: [
        { name: 'Start and stop', seconds: 12, script: [...press(0.5), ...press(8, 1)],
          watch: (s, t, O, log) => { if (t === 5) { log.hz = s.vfd.hz; log.green = O[4]; } if (t === 1.5) log.early = O[4]; if (t > 11.9) log.stopHz = s.vfd.hz; },
          checks: (s, log) => [
            [log.hz > 59, 'START runs the belt at the fast preset (60 Hz)', `Five seconds after START the drive was at ${(log.hz || 0).toFixed(0)} Hz. Run VFD_RUN and SPD_HI from RUN.`],
            [log.green && !log.early, 'Green only once the drive is at speed', log.green ? 'Green came on before the belt was at speed. Use AT_SPEED.' : 'Green never came on while running at speed.'],
            [log.stopHz < 1, 'STOP stops the drive', 'After STOP the drive kept running.']
          ] },
        { name: 'Drive trips', seconds: 10, script: [...press(0.5), { t: 5, fault: 'jam' }],
          watch: (s, t, O, log) => { if (t > 9.9) log.run = O[0]; },
          checks: (s, log) => [[!log.run, 'A tripped drive drops RUN', 'The drive tripped but the PLC kept asking it to run. Put VFD_OK in the start rung.']] }
      ] }
    },
    {
      id: 'wo52', num: 'WO-5102', title: 'Put a label on every box',
      from: 'Shipping lead',
      brief: 'Boxes need a shipping label in the middle of the side. The tamp is 0.6 m after the photo-eye. When a box reaches the eye, wait for it to travel to the tamp, then fire the tamp for 300 ms. Labels more than 6 cm off are rejected by the customer.',
      req: ['When PE_BOX sees a box while running: latch LBL_PEND (B3:0/1).', 'LBL_PEND times the travel with TON T4:0. Find the right preset: at 60 Hz the belt moves 0.5 m/s.', 'When T4:0 is done, fire APPLY (O:0/2) for 300 ms (TON T4:1), then unlatch LBL_PEND.', 'Every box labeled, labels within 6 cm, no labels wasted.'],
      learn: [
        'This is a very common pattern: a sensor sees the product, and a timer waits for it to travel to the station that works on it. The delay is distance divided by speed.',
        'Here the box front hits the eye when its middle is still 0.2 m before it, so the middle must travel 0.8 m to the tamp: 1.6 s at 0.5 m/s. The tamp takes about 0.12 s to come down, so fire it a little early: about 1480 ms.',
        'Tune it with the test: the result tells you whether labels land early or late, and by how much.'
      ],
      hints: ['Rung: RUN, PE_BOX to OTL LBL_PEND. Rung: LBL_PEND to TON T4:0.', 'Rung: T4:0/DN to TON T4:1 preset 300. Rung: T4:0/DN, XIO T4:1/DN to OTE APPLY. Rung: T4:1/DN to OTU LBL_PEND.', 'Start with T4:0 preset 1480 ms.'],
      answer: labelerProg({ label: true }),
      test: { kind: 'run', seconds: 45, script: press(0.5),
        checks: s => [
          [s.labeled >= 5, `${s.labeled} boxes labeled`, `Only ${s.labeled} labels went on in 45 s.`],
          [s.missed === 0, 'No box went out without a label', `${s.missed} boxes went out with no label.`],
          [s.crooked <= 1, 'Labels land in the right place', `${s.crooked} labels landed more than 6 cm off. Adjust the T4:0 preset (the messages say early or late).`],
          [s.wasted === 0, 'No labels wasted', `${s.wasted} labels were fired with no box under the tamp.`]
        ] }
    },
    {
      id: 'wo53', num: 'WO-5103', title: 'Label roll running low',
      from: 'Line lead',
      brief: 'When the label roll gets low, the operators need time to get a new roll before it runs out. When LABEL_LOW comes on, run the belt at the slow preset and turn on the amber light. The labels still have to land in the right place at the slow speed.',
      req: ['SPD_HI only when LABEL_LOW is off. Amber O:0/5 on with LABEL_LOW.', 'At slow speed (30 Hz, 0.25 m/s) the travel time is longer: use a second timer, T4:2, for slow speed.', 'Fire APPLY when either travel timer is done. Labels still within 6 cm.'],
      learn: [
        'When the speed changes, every time-based delay has to change with it. Using the speed output itself (SPD_HI) to pick which timer runs keeps the two always in step.',
        'Real machines often use an encoder on the belt instead of a timer, so the delay is measured in distance and works at any speed.'
      ],
      hints: ['Add XIO LABEL_LOW to the SPD_HI rung. Amber: LABEL_LOW to OTE LT_AMBER.', 'Add XIC SPD_HI to the T4:0 rung. New rung: LBL_PEND, XIO SPD_HI to TON T4:2.', 'Slow travel: 0.8 m at 0.25 m/s = 3.2 s, minus the tamp time: about 3080 ms. Put T4:0/DN and T4:2/DN in parallel for the dwell timer and for APPLY.'],
      answer: labelerProg({ label: true, slow: true }),
      test: { kind: 'run', runs: [
        { name: 'Low roll', seconds: 50, faults: { lowRoll: true }, script: press(0.5),
          watch: (s, t, O, log) => { if (t > 6) { if (O[1]) log.fast = true; if (!O[5]) log.noAmber = true; } },
          checks: (s, log) => [
            [!log.fast, 'Slow preset while the roll is low', 'SPD_HI was on while LABEL_LOW was on.'],
            [!log.noAmber, 'Amber on while the roll is low', 'Amber was off while the roll was low.'],
            [s.labeled >= 3 && s.missed === 0, 'Boxes still labeled at slow speed', `${s.labeled} labeled, ${s.missed} missed.`],
            [s.crooked <= 1, 'Labels in the right place at slow speed', `${s.crooked} labels landed more than 6 cm off at slow speed. Check the T4:2 preset.`]
          ] },
        { name: 'Normal roll', seconds: 30, script: press(0.5),
          checks: s => [[s.labeled >= 4 && s.crooked <= 1 && s.missed === 0, 'Still right at fast speed', 'At fast speed the labels are now wrong or missing.']] }
      ] }
    },
    {
      id: 'wo54', num: 'WO-5104', title: 'Drive trips need a proper reset',
      from: 'Maintenance manager',
      brief: 'When the drive trips, the line just stops with no indication, and the only way to reset the drive is the keypad inside the panel. Latch a fault, show red, and let the operator reset the drive with the blue RESET button on the pushbutton station.',
      req: ['VFD_OK going off latches FAULT (B3:0/6). Red O:0/6 on while FAULT.', 'START cannot restart while FAULT is latched.', 'RESET_PB (I:0/7) drives VFD_RESET (O:0/3) to reset the drive.', 'RESET also clears FAULT once VFD_OK is back on.', 'Everything from WO-5103 still works.'],
      learn: [
        'Drives trip to protect themselves and the motor. The fault code on the keypad (like F12 HW OverCurrent) tells you why. Always find and fix the cause before resetting, or it will just trip again.',
        'Many drives are reset by a digital input wired from the PLC, so the operator can reset from the line instead of opening the panel.'
      ],
      hints: ['Rung: XIO VFD_OK to OTL FAULT. Add XIO FAULT to the START rung.', 'Rung: RESET_PB to OTE VFD_RESET. Rung: RESET_PB, VFD_OK to OTU FAULT.', 'Rung: FAULT to OTE LT_RED.'],
      answer: labelerProg({ label: true, slow: true, fault: true }),
      test: { kind: 'run', runs: [
        { name: 'Trip and reset', seconds: 20, script: [...press(0.5), { t: 4, fault: 'jam' }, { t: 6, clear: 'jam' }, ...press(7), ...press(9, 10), ...press(11)],
          watch: (s, t, O, log) => { if (t > 5.5 && t < 6.9) log.red = log.red || O[6]; if (t > 7.5 && t < 8.9 && O[0]) log.restarted = true; if (t > 19.9) { log.run = O[0]; log.redEnd = O[6]; } },
          checks: (s, log) => [
            [log.red, 'Red on when the drive tripped', 'Red did not come on when the drive tripped.'],
            [!log.restarted, 'START blocked while faulted', 'START restarted the line while the drive fault was latched.'],
            [log.run && !log.redEnd, 'RESET cleared the drive and START ran again', 'After RESET and START the line did not run again (or red stayed on).']
          ] }
      ] }
    }
  ];


  // ---------- Cell 6: shrink-wrapper ----------
  const WRAP_IO = {
    'I:0/0': { tag: 'START_PB', desc: 'Start pushbutton, NO' },
    'I:0/1': { tag: 'STOP_PB', desc: 'Stop pushbutton, NC (ON when not pressed)' },
    'I:0/2': { tag: 'PE_SEAL', desc: 'Photo-eye, ON when a box is under the seal bar' },
    'I:0/3': { tag: 'BAR_UP', desc: 'Prox switch, seal bar fully up' },
    'I:0/4': { tag: 'GUARD_OK', desc: 'Guard door switch GS1 auxiliary contact (its safety contacts go to SR1), ON when the door is closed' },
    'I:0/5': { tag: 'RESET_PB', desc: 'Blue reset pushbutton, NO' },
    'I:1.0': { tag: 'TUNNEL_TEMP', desc: 'Tunnel temperature transmitter, °C (analog input)' },
    'I:0/15': { tag: 'SAFETY_OK', desc: 'Safety relay SR1 auxiliary output Y32, ON when the safety circuit is made (E-stop out, reset done)' },
    'O:0/0': { tag: 'INFEED', desc: 'Infeed conveyor motor contactor K1' },
    'O:0/1': { tag: 'SEAL_BAR', desc: 'Seal bar valve solenoid, lowers the hot bar' },
    'O:0/2': { tag: 'TUNNEL_CONV', desc: 'Tunnel conveyor motor contactor K2' },
    'O:0/3': { tag: 'HEATER', desc: 'Tunnel heater contactor K3' },
    'O:0/4': { tag: 'LT_GREEN', desc: 'Stack light green, running' },
    'O:0/5': { tag: 'LT_RED', desc: 'Stack light red, guard fault' },
    'B3:0/0': { tag: 'RUN', desc: 'Line in run mode' },
    'B3:0/1': { tag: 'SEALING', desc: 'Sealing a box' },
    'B3:0/2': { tag: 'SEALED', desc: 'This box is done, wait for it to leave the eye' },
    'B3:0/6': { tag: 'FAULT', desc: 'Latched guard fault' }
  };
  const WRAP_INIT = [false, true, false, true, true, false];
  function wrapperProg(o) {
    const R = [];
    R.push(rung('Start/stop with seal-in', [
      [c('XIC', 'I:0/0'), c('XIC', 'I:0/1')].concat(o.guard ? [c('XIC', 'I:0/4'), c('XIO', 'B3:0/6')] : []),
      [c('XIC', 'B3:0/0')]], { op: 'OTE', addr: 'B3:0/0', pre: 0 }, [[0, 0], [0, 1]]));
    R.push(rung('Box under the bar: start sealing', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/2'), c('XIO', 'B3:0/2')]], { op: 'OTL', addr: 'B3:0/1', pre: 0 }));
    R.push(rung('Seal bar down while sealing', [[c('XIC', 'B3:0/1')]], { op: 'OTE', addr: 'O:0/1', pre: 0 }));
    R.push(rung('Seal time', [[c('XIC', 'B3:0/1')]], { op: 'TON', addr: 'T4:0', pre: 1500 }));
    R.push(rung('Seal done: this box is finished', [[c('XIC', 'T4:0/DN')]], { op: 'OTL', addr: 'B3:0/2', pre: 0 }));
    R.push(rung('Seal done: stop sealing', [[c('XIC', 'T4:0/DN')]], { op: 'OTU', addr: 'B3:0/1', pre: 0 }));
    R.push(rung('Box has left the eye: ready for the next', [[c('XIO', 'I:0/2')]], { op: 'OTU', addr: 'B3:0/2', pre: 0 }));
    R.push(rung(o.heat ? 'Infeed runs when not sealing, bar up, tunnel hot' : 'Infeed runs when not sealing and the bar is up', [[c('XIC', 'B3:0/0'), c('XIO', 'B3:0/1'), c('XIC', 'I:0/3')].concat(o.heat ? [cmp('GEQ', 'I:1.0', 150)] : [])], { op: 'OTE', addr: 'O:0/0', pre: 0 }));
    R.push(rung('Tunnel conveyor runs with the line', [[c('XIC', 'B3:0/0')]], { op: 'OTE', addr: 'O:0/2', pre: 0 }));
    if (o.heat) {
      R.push(rung('Heater on below 155 °C', [[c('XIC', 'B3:0/0'), cmp('LES', 'I:1.0', 155)]], { op: 'OTL', addr: 'O:0/3', pre: 0 }));
      R.push(rung('Heater off above 165 °C or when stopped', [[cmp('GRT', 'I:1.0', 165)], [c('XIO', 'B3:0/0')]], { op: 'OTU', addr: 'O:0/3', pre: 0 }, [[0, 0], [0, 1]]));
    }
    R.push(rung('Green: running', [[c('XIC', 'B3:0/0')]], { op: 'OTE', addr: 'O:0/4', pre: 0 }));
    if (o.guard) {
      R.push(rung('Guard opened: latch the fault', [[c('XIO', 'I:0/4')]], { op: 'OTL', addr: 'B3:0/6', pre: 0 }));
      R.push(rung('Guard opened: abandon the seal', [[c('XIO', 'I:0/4')]], { op: 'OTU', addr: 'B3:0/1', pre: 0 }));
      R.push(rung('RESET clears the fault once the guard is closed', [[c('XIC', 'I:0/5'), c('XIC', 'I:0/4')]], { op: 'OTU', addr: 'B3:0/6', pre: 0 }));
      R.push(rung('Red: guard fault', [[c('XIC', 'B3:0/6')]], { op: 'OTE', addr: 'O:0/5', pre: 0 }));
    }
    return P.lx.withScaling({ version: 1, rungs: R }, 'c6', WRAP_IO);
  }
  const wrapStarter = P.lx.withScaling({ version: 1, rungs: [
    rung('Hold START to run the infeed', [[c('XIC', 'I:0/0'), c('XIC', 'I:0/1')]], { op: 'OTE', addr: 'O:0/0', pre: 0 })
  ] }, 'c6', WRAP_IO);
  const WRAP_WO = [
    {
      id: 'wo61', num: 'WO-6101', title: 'Seal and cut every box',
      from: 'Packaging engineer',
      brief: 'Boxes arrive in an open film sleeve. Stop each box under the hot seal bar, bring the bar down to seal and cut the film, then send the box on into the tunnel. The film needs between 0.8 and 1.6 s of bar contact. The bar takes 0.3 s to come down.',
      req: ['START/STOP latch RUN (B3:0/0). TUNNEL_CONV runs with RUN.', 'INFEED runs with RUN, but never while SEALING and only with BAR_UP.', 'PE_SEAL while running (and the box not already done) latches SEALING (B3:0/1): bar down, TON T4:0.', 'T4:0 done: latch SEALED (B3:0/2) and unlatch SEALING. SEALED clears when PE_SEAL goes off.', 'Never bring the bar down on a moving box.'],
      learn: [
        'The SEALED bit stops the machine from sealing the same box twice: PE_SEAL is still on after the seal, so without it SEALING would latch again right away. Clearing it when the eye goes off makes it ready for the next box. This is a common "one cycle per part" trick.',
        'Bar contact time is the timer preset minus the time the bar takes to come down. 0.3 s down plus about 1.2 s of contact: try a preset of 1500 ms.',
        'BAR_UP in the infeed rung is an interlock: the belt can only move once the bar is clear of the box.'
      ],
      hints: ['Rung: RUN, PE_SEAL, XIO SEALED to OTL SEALING. Rung: SEALING to OTE SEAL_BAR. Rung: SEALING to TON T4:0 preset 1500.', 'Rung: T4:0/DN to OTL SEALED. Rung: T4:0/DN to OTU SEALING. Rung: XIO PE_SEAL to OTU SEALED.', 'Rung: RUN, XIO SEALING, BAR_UP to OTE INFEED. Rung: RUN to OTE TUNNEL_CONV.'],
      starter: wrapStarter,
      answer: wrapperProg({}),
      test: { kind: 'run', seconds: 40, init: { temp: 160 }, hold: { temp: 160 }, script: [{ t: 0.5, set: { 0: true } }, { t: 0.8, set: { 0: false } }],
        checks: s => [
          [s.sealed >= 4, `${s.sealed} boxes sealed`, `Only ${s.sealed} boxes were sealed in 40 s.`],
          [s.crushed === 0, 'The bar never came down on a moving box', `${s.crushed} boxes were crushed: the bar came down while the belt was moving.`],
          [s.torn === 0 && s.burnt === 0, 'Seal times right', s.torn ? 'Seals too short: the film tore. Make the seal time longer.' : 'Seals too long: the film burnt through. Make the seal time shorter.'],
          [s.loose === 0, 'Every box sealed', `${s.loose} boxes went into the tunnel without being sealed.`]
        ] }
    },
    {
      id: 'wo62', num: 'WO-6102', title: 'Hold the tunnel at 160 °C',
      from: 'Quality lab',
      brief: 'The shrink tunnel heater is just switched by hand. Below 150 °C the film stays loose; above 175 °C it melts full of holes. Control the heater from TUNNEL_TEMP: on below 155, off above 165. Do not feed boxes into a cold tunnel: the infeed waits until it is at least 150 °C.',
      req: ['Heater OTL while RUN and TUNNEL_TEMP < 155.', 'Heater OTU when TUNNEL_TEMP > 165, and when the line is stopped.', 'INFEED also needs TUNNEL_TEMP ≥ 150.', 'All boxes wrapped tight, tunnel never over 175 °C.'],
      learn: [
        'Same on/off control with a deadband as the mixer, at a higher temperature. The tunnel cools slowly, so the temperature swings a little past each limit.',
        'Holding the infeed until the tunnel is hot is a "permissive": a condition that must be true before a step is allowed to start.'
      ],
      hints: ['Rung: RUN, LES TUNNEL_TEMP 155 to OTL HEATER.', 'Rung: GRT TUNNEL_TEMP 165, with a branch XIO RUN, to OTU HEATER.', 'Add GEQ TUNNEL_TEMP 150 to the INFEED rung.'],
      answer: wrapperProg({ heat: true }),
      test: { kind: 'run', seconds: 80, script: [{ t: 0.5, set: { 0: true } }, { t: 0.8, set: { 0: false } }],
        checks: s => [
          [s.good >= 4, `${s.good} boxes wrapped tight`, `Only ${s.good} good wraps in 80 s.`],
          [s.loose === 0, 'No loose film (tunnel was hot)', `${s.loose} boxes came out loose. Do not run the infeed until the tunnel is hot.`],
          [s.maxTemp <= 175, 'Tunnel never overheated', `The tunnel reached ${s.maxTemp.toFixed(0)} °C. Turn the heater off above 165.`],
          [s.burnt === 0 && s.torn === 0 && s.crushed === 0, 'No burnt, torn or crushed wraps', 'Some wraps were burnt, torn or crushed.']
        ] }
    },
    {
      id: 'wo63', num: 'WO-6103', title: 'Stop safely when the guard opens',
      from: 'Safety officer',
      brief: 'The seal bar is at 200 °C and comes down hard. The guard door has a safety switch and a safety relay that cut power to the bar and the motors when it opens. The PLC must also know: when the guard opens, stop the line, latch a fault and show red. After the guard is closed, RESET clears the fault, and the line needs a fresh START. It must never restart by itself.',
      req: ['GUARD_OK in the start rung, and XIO FAULT.', 'GUARD_OK off latches FAULT (B3:0/6) and cancels SEALING. Red O:0/5 while FAULT.', 'RESET_PB clears FAULT only with GUARD_OK on.', 'No restart without START. Everything from WO-6102 still works.'],
      learn: [
        'The safety relay is what actually keeps people safe: it is a hard-wired, self-checking device, and it does not depend on the PLC program at all. Never rely on a normal PLC program alone for guarding.',
        'The PLC still needs to know about it, so the machine stops in an orderly way, the operator sees why, and it cannot jump back to life when the door shuts. Restart always needs a deliberate RESET and START.'
      ],
      hints: ['Add XIC GUARD_OK and XIO FAULT to the START rung.', 'Rung: XIO GUARD_OK to OTL FAULT. Rung: XIO GUARD_OK to OTU SEALING.', 'Rung: RESET_PB, GUARD_OK to OTU FAULT. Rung: FAULT to OTE LT_RED.'],
      answer: wrapperProg({ heat: true, guard: true }),
      test: { kind: 'run', runs: [
        { name: 'Guard opened mid-run', seconds: 60, script: [{ t: 0.5, set: { 0: true } }, { t: 0.8, set: { 0: false } }, { t: 30, prop: { guardOpen: true } }, { t: 34, prop: { guardOpen: false } }, { t: 36, set: { 10: true } }, { t: 36.3, set: { 10: false } }, { t: 40, set: { 0: true } }, { t: 40.3, set: { 0: false } }],
          watch: (s, t, O, log) => { if (t > 31 && t < 33.9) { log.red = log.red || O[5]; if (O[0] || O[2] || O[1]) log.ranOpen = true; } if (t > 34.5 && t < 39.9 && (O[0] || O[2])) log.selfStart = true; if (t > 59.9) log.run = O[2]; },
          checks: (s, log) => [
            [!log.ranOpen, 'Line stopped when the guard opened', 'The PLC kept the outputs on with the guard open.'],
            [log.red, 'Red on with the guard fault', 'Red did not come on when the guard opened.'],
            [!log.selfStart, 'No restart without START', 'The line restarted by itself when the guard closed.'],
            [log.run, 'RESET and START ran it again', 'After RESET and START the line did not run again.']
          ] }
      ] }
    }
  ];

  // Functional test: run the program against the real machine model, like running product through it.
  // opts.trace: also record the run scan by scan for the test timeline (trace.js); the result gets r.trace.
  function runSimTest(program, test, Sim, opts) {
    const runs = test.runs || [test], lines = [], T = opts && opts.trace && P.trace ? { runs: [] } : null;
    const done = pass => T ? { pass, lines, trace: T } : { pass, lines };
    for (const run of runs) {
      const plc = new P.PLC(); plc.load(program);
      const sim = new Sim(); const log = {};
      if (run.faults) Object.assign(sim.faults, run.faults);
      if (run.init) Object.assign(sim, run.init);
      const script = (run.script || []).slice().sort((a, b) => a.t - b.t); let si = 0;
      const keys = { 0: 'startHeld', 1: 'stopHeld', 10: 'resetHeld' };
      const n = Math.round(run.seconds * 100);
      const rec = T ? P.trace.recorder(plc, { name: run.name, seconds: run.seconds, key: P.lx.keyOf(sim) }) : null;
      for (let i = 0; i < n; i++) {
        const t = i / 100;
        while (si < script.length && script[si].t <= t + 1e-9) {
          const st = script[si++];
          if (st.set) for (const k in st.set) sim[keys[k]] = st.set[k];
          if (st.person !== undefined) sim.person = st.person;
          if (st.fault) sim.faults[st.fault] = true;
          if (st.clear) sim.faults[st.clear] = false;
          if (st.prop) Object.assign(sim, st.prop);
        }
        plc.setInputs(sfPad(sim.inputs(), sim)); if (sim.analog) plc.setAnalog(P.lx.ai(sim));
        if (rec) rec.before(plc);
        plc.scan(10);
        if (rec) rec.after(plc);
        sim.applyOutputs(plc.O); if (sim.setAO) sim.setAO(plc.AO); sim.step(0.01); if (run.hold) Object.assign(sim, run.hold);
        if (run.watch) run.watch(sim, Math.round(t * 100) / 100, plc.O, log);
        if (rec) rec.check(() => run.checks(sim, log));
      }
      const res = run.checks(sim, log); let failed = -1;
      for (let k = 0; k < res.length; k++) { const [ok, yes, no] = res[k]; lines.push({ pass: !!ok, text: ok ? yes : no }); if (!ok) { failed = k; break; } }
      if (rec) T.runs.push(rec.end(failed, failed >= 0 ? res[failed][2] : ''));
      if (failed >= 0) return done(false);
    }
    return done(true);
  }

  // The safety relay's status on I:0/15 (SAFETY_OK): ON on a bench unless the test or the model turns it off
  function sfPad(I, sim) { const out = I.slice(); while (out.length < 16) out.push(false); if (I[15] === undefined) out[15] = !sim || sim.safetyOK !== false; return out; }
  function runTest(program, steps, init, opts) {
    const plc = new P.PLC(); plc.load(program);
    const inp = sfPad((init || [false, true, false, true]).slice());
    const out = [];
    const rec = opts && opts.trace && P.trace ? P.trace.recorder(plc, { seconds: steps.reduce((a, st) => a + (st.wait || 0), 0) / 1000 }) : null;
    const done = pass => rec ? { pass, lines: out, trace: { runs: [rec.end(-1, '')] } } : { pass, lines: out };
    for (const st of steps) {
      if (st.set) for (const k in st.set) inp[k] = st.set[k];
      const n = Math.round((st.wait || 0) / 10);
      for (let i = 0; i < n; i++) { plc.setInputs(inp); if (rec) rec.before(plc); plc.scan(10); if (rec) rec.after(plc); }
      if (st.expect) {
        for (const k in st.expect) if (plc.O[k] !== st.expect[k]) { out.push({ pass: false, text: st.fail, addr: 'O:0/' + k, want: st.expect[k] }); if (rec) rec.mark(false, st.fail, 'O:0/' + k); return done(false); }
        if (st.ok) { out.push({ pass: true, text: st.ok }); if (rec) rec.mark(true, st.ok); }
      }
    }
    return done(true);
  }

  const api = { sfPad, WORK_ORDERS: WO, SORTER_WO, SORTER_IO, SORTER_INIT, PAL_WO, PAL_IO, PAL_INIT, MIX_WO, MIX_IO, MIX_INIT, LAB_WO, LAB_IO, LAB_INIT, WRAP_WO, WRAP_IO, WRAP_INIT, runSimTest, runTest, rung, contact: c };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PLCF = Object.assign(root.PLCF || {}, api);
})(typeof window !== 'undefined' ? window : globalThis);
