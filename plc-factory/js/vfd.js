/* PLC Factory - a PowerFlex 525 run over EtherNet/IP (step 6 Part 5d). DOM-free: the browser (window.PLCF.VFD) or Node.
 * With P046 [Start Source 1] 5 (EtherNet/IP) the drive takes its start and stop from the controller's output assembly
 * (the Logic Command bits Start, Stop, ClearFaults); with P047 [Speed Reference1] 15 (EtherNet/IP) its speed from
 * FreqCommand, in hundredths of a hertz (6000 = 60.00 Hz). Otherwise it starts on terminal 02 (2-wire, the PLC's output)
 * and runs at the keypad's frequency. It answers with its input assembly: Ready, Active, Faulted, AtReference and
 * OutputFreq.
 * When its connection times out (C143 [EN Comm Flt Actn]) or the controller stops running, in Program mode or faulted
 * (C144 [EN Idle Flt Actn]): 0 Fault (F073 EN Net Loss, the drive stops), 1 Stop, 2 Zero Data (the reference goes to 0;
 * the logic command is not touched, so the drive stays running at 0 Hz), 3 Hold Last (it carries on with the last
 * command). When the connection runs again it takes the controller's commands again.
 * Start is a momentary start, as on the PowerFlex 4-class drives: a 0 to 1 with Stop at 0 and no fault starts it, and
 * going back to 0 does not stop it. Stop at 1 stops it and keeps it from starting. ClearFaults 0 to 1 clears a fault.
 * The speed follows at once (the belts have no ramp in the game; the 480 V bench checks the accel and decel times).
 */
(function (root) {
  'use strict';
  const ACT = { 0: 'Fault', 1: 'Stop', 2: 'Zero Data', 3: 'Hold Last' };
  const FAULTS = { 7: 'Motor Overload', 73: 'EN Net Loss' };
  const fcode = c => 'F' + String(c).padStart(3, '0') + (FAULTS[c] ? ' ' + FAULTS[c] : '');
  const act = v => (v === 1 || v === 2 || v === 3 ? v : 0);
  const MAX = 6000; // 60.00 Hz: P044 [Maximum Freq] as the drive ships

  // Is a drive with these parameters run over EtherNet/IP at all? (P046 5 or P047 15)
  const netRun = p => !!p && (p[46] === 5 || p[47] === 15);
  // cfg: { id: 'VFD1', load: 'M1', p: the drive's parameters { 46, 47, 143, 144, kf }, none: no connection was ever made
  // (the drive is set to EtherNet/IP, but no network reaches it: link 'none', so it takes no commands and has no speed) }
  function create(cfg) {
    const p = (cfg && cfg.p) || {};
    return { id: cfg.id, load: cfg.load, startNet: p[46] === 5, refNet: p[47] === 15, c143: act(p[143]), c144: act(p[144]), kf: +p.kf || 60,
      run: false, fault: 0, ref: 0, hz: 0, zero: false, lastStart: false, lastClear: false, lastTerm: false, link: cfg.none ? 'none' : 'run', none: !!cfg.none };
  }
  // The fault action a drive takes: link 'lost' (C143) or 'idle' (C144). Returns what it did, for a message.
  function onLoss(d, link) {
    const a = link === 'lost' ? d.c143 : d.c144, par = link === 'lost' ? 'C143' : 'C144';
    const why = link === 'lost' ? 'its connection timed out' : 'the controller stopped running';
    const was = d.run && !d.fault, hz = (d.ref / 100).toFixed(1);
    if (a === 0) { d.fault = 73; d.run = false; return `${d.id}: ${fcode(73)}, ${why} (${par} 0 Fault)${was ? ': it stopped' : ''}.`; }
    if (a === 1) { d.run = false; return was ? `${d.id} stopped: ${why} (${par} 1 Stop).` : ''; }
    if (a === 2) { d.zero = true; return was ? `${d.id} went to 0 Hz and stays running: ${why}, and ${par} 2 Zero Data only zeroes its speed reference.` : ''; }
    return was ? `${d.id} carries on at ${hz} Hz: ${why}, and ${par} 3 Hold Last keeps its last command.` : '';
  }
  // One step. cmd: the output assembly as the controller sends it ({ Start, Stop, ClearFaults, FreqCommand }); term:
  // terminal 02 (the PLC's output, for P046 2); link: 'run' (the connection runs and the controller is in RUN), 'lost'
  // (timed out) or 'idle' (the controller in Program mode or faulted). Returns a message when the drive did something
  // worth telling, else ''.
  function step(d, cmd, term, link) {
    let ev = '';
    if (d.none) link = 'none';
    if (link !== d.link) {
      if (link !== 'run') ev = onLoss(d, link);
      else d.zero = false;
      d.link = link;
    }
    if (link === 'run') {
      const c = cmd || {};
      if (c.ClearFaults && !d.lastClear && d.fault) { ev = `${d.id}: ${fcode(d.fault)} cleared (ClearFaults).`; d.fault = 0; }
      d.lastClear = !!c.ClearFaults;
      if (d.startNet) {
        if (c.Stop) d.run = false;
        else if (c.Start && !d.lastStart && !d.fault) d.run = true;
        d.lastStart = !!c.Start;
      }
      if (d.refNet) d.ref = Math.max(0, Math.min(MAX, Math.round(+c.FreqCommand || 0)));
    }
    if (!d.refNet) d.ref = Math.round(d.kf * 100);
    // terminal 02 (P046 2): a 2-wire start that needs a fresh 0 to 1 after a stop or a fault, whatever the network does
    if (!d.startNet) { const t = !!term; if (t && !d.lastTerm && !d.fault) d.run = true; if (!t) d.run = false; d.lastTerm = t; }
    d.hz = d.run && !d.fault && !d.zero ? d.ref / 100 : 0;
    return ev;
  }
  // A fault the drive finds itself (F007 Motor Overload on a jam)
  function trip(d, code) { d.fault = code; d.run = false; d.hz = 0; return `${d.id}: ${fcode(code)}.`; }
  // The input assembly: what the controller gets back
  function status(d) {
    const ok = !d.fault;
    return { Ready: ok, Active: d.run && ok, Faulted: !ok, AtReference: d.run && ok && !d.zero, OutputFreq: Math.round(d.hz * 100) };
  }
  // Running (it has a run command, even at 0 Hz), and moving (its motor turns)
  const running = d => !!d && d.run && !d.fault;
  const moving = d => !!d && d.hz > 0.05;
  function text(d) {
    if (!d) return '';
    if (d.fault) return `Faulted ${fcode(d.fault)}`;
    if (d.run) return `Running ${d.hz.toFixed(2)} Hz${d.zero ? ' (Zero Data)' : ''}`;
    return 'Stopped';
  }

  // The drive's module-defined tags for a machine's I/O list (drv and net: its id, so a GSV can read the drive too).
  // need: what goes wrong when nothing writes the tag (the PLC's verify says it). d: { id, load, out, p }, what: 'Filler belt, M1'
  function io(d, what) {
    const id = d.id, p = d.p || {}, st = p[46] === 5, sp = p[47] === 15, o = {};
    const e = (k, desc, extra) => { o[`${id}:${k}`] = Object.assign({ tag: `${id}:${k}`, desc, drv: id, net: id }, extra || {}); };
    e('O.Start', `${id} (${what}), Logic Command bit 1, Start: a 0 to 1 starts the drive (with Stop at 0). Going back to 0 does not stop it.${st ? '' : ' P046 is not 5, so the drive ignores it.'}`,
      st ? { need: `${id} starts over EtherNet/IP (P046 5), so it never starts.` } : null);
    e('O.Stop', `${id}, Logic Command bit 0, Stop: 1 stops the drive and keeps it from starting.${st ? '' : ' P046 is not 5, so the drive ignores it.'}`);
    e('O.ClearFaults', `${id}, Logic Command bit 3, Clear Faults: a 0 to 1 clears the drive's fault once its cause is gone.`);
    e('O.FreqCommand', `${id}, speed reference: an INT in hundredths of a hertz, 6000 is 60.00 Hz.${sp ? '' : ' P047 is not 15, so the drive runs at its Keypad Freq.'}`,
      sp ? { need: `${id} takes its speed over EtherNet/IP (P047 15), so it runs at 0.00 Hz. 6000 is 60.00 Hz.` } : null);
    e('I.Ready', `${id}, Logic Status bit 0, Ready: the drive has power and no fault.`);
    e('I.Active', `${id}, Logic Status bit 1, Active: the drive is running.`);
    e('I.Faulted', `${id}, Logic Status bit 7, Faulted: the drive has a fault (its display shows the code; F073 EN Net Loss after a lost connection).`);
    e('I.AtReference', `${id}, Logic Status bit 8, At Reference: the drive runs at its speed reference.`);
    e('I.OutputFreq', `${id}, output frequency: an INT in hundredths of a hertz (6000 is 60.00 Hz).`);
    return o;
  }

  const VFD = { ACT, FAULTS, fcode, netRun, create, step, trip, status, running, moving, text, io, MAX };
  if (typeof module !== 'undefined' && module.exports) module.exports = { VFD };
  else root.PLCF = Object.assign(root.PLCF || {}, { VFD });
})(typeof window !== 'undefined' ? window : globalThis);
