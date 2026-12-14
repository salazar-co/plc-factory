/* PLC Factory - control panel close-up.
 * Opening a cell's cabinet shows the inside full size: breaker, 24 V supply, PLC with its input and output cards,
 * the motor starter (contactor K1 + overload OL1 on Cell 1) and the terminal strip where the field wires land.
 * Tap the test points (small rings on the supply, fuses, cards and terminal strip) to put the meter's leads on them.
 * Works in Free play and on a shift (repairs go through the shift rules). */
(function (root) {
  'use strict';
  const P = root.PLCF, G = P.game, F = P.faults, WR = P.wiring, MT = () => P.meter;
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const toast = G.toast;
  const W = 640, H = 440;

  const box = document.createElement('div'); box.id = 'cabview'; box.hidden = true; box.setAttribute('role', 'dialog');
  box.innerHTML = '<div class="cv-art"></div><div class="cv-side"><div class="cv-info"></div><div class="cv-acts"></div></div>';
  document.body.appendChild(box);
  const art = box.querySelector('.cv-art'), info = box.querySelector('.cv-info'), acts = box.querySelector('.cv-acts');
  let m = null, probe = null, lastArt = '', lastInfo = '', lastActs = '';

  function open(machine, at) {
    if (P.shiftUI && P.shiftUI.isOpen()) P.shiftUI.close();
    m = machine; probe = at || null; lastArt = lastInfo = lastActs = '';
    if (document.pointerLockElement) document.exitPointerLock();
    G.clearKeys(); box.hidden = false; document.body.classList.add('cabopen'); render();
  }
  function close() { if (m && MT()) MT().release(m); m = null; box.hidden = true; document.body.classList.remove('cabopen'); }

  // ----- Signals -----
  const addrs = (pre) => Object.keys(m.io).filter(a => a.startsWith(pre)).sort((a, b) => +a.split('/')[1] - +b.split('/')[1]);
  const powered = () => !m.loto || m.loto.power !== false;
  // A field wire that has come loose on X1 (shown hanging at the Apprentice level)
  const looseAt = n => WR && !!WR.modes(m)['scr:X' + n] && (!P.shiftUI || P.shiftUI.level === 1);
  function inputs() { const s = m.sim, i = s.inputs ? s.inputs() : []; return i; }
  // What the wire coming from the field device carries, and what actually reaches the PLC terminal.
  const E = () => (F && F.elec ? F.elec(m) : {});
  function inputSides(k) {
    if (!powered()) return { field: false, plc: false };
    const raw = !!inputs()[k];
    const plc = m.plc.field ? !!m.plc.field[k] : raw;
    return { field: raw, plc };
  }
  const outs = () => { const o = m.plc.out() || []; return F && F.elecOut ? F.elecOut(m, o, 0) : o; };
  const outOn = k => powered() && !!outs()[k];
  const supply = () => powered() ? (F && F.psuV ? F.psuV(m) : 24.1) : 0;
  const volts = on => on ? supply().toFixed(1) + ' V DC' : '0.0 V DC';

  function probeReading() {
    if (!probe) return null;
    if (probe.startsWith('I:0/')) {
      const k = +probe.split('/')[1], sd = inputSides(k), tag = (m.io[probe] || {}).tag || '';
      return { title: `${probe} ${tag}`, main: volts(sd.plc), rows: [['PLC terminal (top screw)', volts(sd.plc)], ['Field wire end (from the device)', volts(sd.field)]],
        note: sd.field !== sd.plc ? 'The wire end has 24 V but the PLC terminal does not. The signal is lost right here at the terminal.' : '' };
    }
    if (probe.startsWith('O:0/')) {
      const k = +probe.split('/')[1], tag = (m.io[probe] || {}).tag || '';
      return { title: `${probe} ${tag}`, main: volts(outOn(k)), rows: [['PLC output terminal', volts(outOn(k))]], note: '' };
    }
    if (probe === 'psu') { const v = supply(); return { title: 'PS1 24 V power supply output', main: v.toFixed(1) + ' V DC', rows: [], note: !powered() ? 'The main disconnect is off, so the whole panel is dead.' : v < 22 ? 'Too low. 24 V DC cards need at least about 20 V, so inputs and outputs will drop out.' : '' }; }
    if (probe === 'f2' || probe === 'f3') {
      const blown = E()[probe], v = supply(), nm = probe.toUpperCase();
      return { title: `Fuse ${nm} (${probe === 'f2' ? 'all inputs' : 'all outputs'})`, main: powered() && !blown ? v.toFixed(1) + ' V DC' : '0.0 V DC',
        rows: [['Line side (from PS1)', v.toFixed(1) + ' V DC'], ['Load side (to the ' + (probe === 'f2' ? 'sensors' : 'output card') + ')', powered() && !blown ? v.toFixed(1) + ' V DC' : '0.0 V DC']],
        note: blown && powered() ? `Voltage in but not out: ${nm} is blown. Its indicator is lit. Find out why before you replace it.` : '' };
    }
    if (probe === 'q1') return { title: 'Incoming supply at breaker Q1', main: powered() ? '480 V AC' : '0 V AC', rows: [['Phase to phase', powered() ? '480 V AC' : '0 V AC']], note: powered() ? 'Mains voltage. Measure only with the right meter and gloves. Never touch.' : 'Zero energy: the disconnect is off.' };
    if (probe === 'ana' && m.kind === 'wrapper') return { title: 'I:1.0 TUNNEL_TEMP analog input', main: powered() ? (4 + 16 * Math.max(0, Math.min(250, m.sim.temp)) / 250).toFixed(1) + ' mA' : '0.0 mA', rows: [], note: '4 mA = 0 °C, 20 mA = 250 °C.' };
    if (probe === 'ana' && F && F.PARTS.c4 && F.PARTS.c4.temp) { const r = F.PARTS.c4.temp.meter(m.sim); return { title: 'I:1.0 TEMP analog input', main: powered() ? r[0][1] : '0.0 mA', rows: [], note: '4 mA = 0 °C, 20 mA = 150 °C.' }; }
    if (probe === 'vfd' && m.sim.vfd) { const d = m.sim.vfd; return { title: 'VFD1 output to the motor', main: powered() ? d.hz.toFixed(1) + ' Hz' : '0.0 Hz', rows: [['Motor current', d.amps.toFixed(1) + ' A'], ['Status', d.fault ? m.sim.faultText() : d.run ? 'Running' : 'Ready']], note: d.fault === 12 ? 'F12 HW OverCurrent: the motor drew far more current than it should. Something is holding the load, or the accel time is too short.' : d.fault === 5 ? 'F5 OverVoltage: the motor pushed energy back into the drive while stopping. The decel time is too short.' : '' }; }
    if (probe === 'k1') { const on = powered() && m.sim.contactor; return { title: 'K1 contactor, motor side', main: on ? '480 V AC' : '0 V AC', rows: [['Coil (A1 to A2)', volts(outOn(0))]], note: !on && outOn(0) ? 'The coil has 24 V but the contacts are open. Check the overload.' : '' }; }
    return null;
  }

  // ----- Drawing -----
  const T = (x, y, txt, o = {}) => `<text x="${x}" y="${y}" font-size="${o.s || 12}" fill="${o.c || '#1d2328'}" text-anchor="${o.a || 'start'}"${o.w ? ' font-weight="700"' : ''}${o.r ? ` transform="rotate(${o.r} ${x} ${y})"` : ''}>${esc(txt)}</text>`;
  const R = (x, y, w, h, fill, o = {}) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${o.rx || 3}" fill="${fill}"${o.st ? ` stroke="${o.st}" stroke-width="${o.sw || 1.5}"` : ''}${o.d ? ` data-p="${o.d}" class="hot${o.d === probe ? ' sel' : ''}"` : ''}/>`;
  // A test point: a small ring you can put a meter lead on (big invisible target for fingers)
  const TP = (x, y, node, r) => {
    const l = MT() ? MT().lead(m, node) : null, col = l === 'red' ? '#e3262d' : l === 'black' ? '#111' : null;
    return `<g data-tp="${node}" class="tp"><circle cx="${x}" cy="${y}" r="${(r || 4) + 7}" fill="transparent"/><circle cx="${x}" cy="${y}" r="${r || 4}" fill="#c9cdd1" stroke="${col || '#555'}" stroke-width="${col ? 3 : 1}"/>${col ? `<path d="M${x + 3} ${y - 3} l9 -12" stroke="${col}" stroke-width="3" stroke-linecap="round"/>` : ''}</g>`;
  };
  const LED = (x, y, on, col) => `<circle cx="${x}" cy="${y}" r="5" fill="${on ? col : '#3a3326'}" stroke="#111" stroke-width="1"/>`;

  function draw() {
    const pw = powered(), s = m.sim, plc = m.plc, ins = addrs('I:0'), outs = addrs('O:0');
    const run = pw && plc.mode === 'RUN', sel = probe;
    const ring = id => sel === id ? ' stroke="#ffb000" stroke-width="3"' : '';
    let o = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Inside the control panel">`;
    o += R(0, 0, W, H, '#9aa2a8', { rx: 8 }) + R(10, 10, W - 20, H - 20, '#ece6d4', { rx: 4 });
    // Row 1: breaker, supply, PLC
    o += `<g${ring('q1')}>${R(22, 22, 52, 140, '#2f3439', { d: 'q1' })}</g>` + R(40, pw ? 50 : 80, 16, 30, pw ? '#d42020' : '#6c1d1d');
    o += T(48, 120, 'Q1', { c: '#fff', a: 'middle', w: 1 }) + T(48, 136, pw ? 'ON' : 'OFF', { c: pw ? '#7cff9a' : '#ff8a8a', a: 'middle', s: 11 });
    o += R(82, 22, 70, 140, '#d9dde0', { st: '#6b737a' }) + T(117, 44, '24 V DC', { a: 'middle', w: 1 }) + T(117, 60, 'PS1', { a: 'middle', s: 11 }) + LED(117, 80, pw && WR.psuV(m) > 21, '#3dff6e') + T(117, 98, 'DC OK', { a: 'middle', s: 10 });
    o += T(100, 128, '+', { a: 'middle', w: 1, s: 13 }) + T(134, 128, '−', { a: 'middle', w: 1, s: 13 }) + TP(100, 144, 'PS+') + TP(134, 144, '0V');
    o += R(160, 22, 80, 140, '#2a2f35') + T(200, 42, 'PLC CPU', { c: '#fff', a: 'middle', w: 1 });
    o += LED(176, 62, run, '#3dff6e') + T(186, 66, 'RUN', { c: '#ddd', s: 11 }) + LED(176, 82, pw && plc.hasForces && plc.hasForces(), '#ffb000') + T(186, 86, 'FORCE', { c: '#ddd', s: 11 });
    o += LED(176, 102, pw && plc.mode !== 'RUN', '#ff3a3a') + T(186, 106, 'PROG', { c: '#ddd', s: 11 }) + T(200, 150, pw ? plc.mode : 'no power', { c: '#9fb3c4', a: 'middle', s: 11 });
    const card = (x, w, title, list, isIn) => {
      let c = R(x, 22, w, 140, '#3a414a') + T(x + w / 2, 38, title, { c: '#fff', a: 'middle', w: 1, s: 12 });
      const rowH = Math.min(15, 104 / Math.max(1, list.length)), r = Math.max(2.5, Math.min(4, rowH / 2 - 2));
      list.forEach((a, i) => {
        const k = +a.split('/')[1], on = isIn ? inputSides(k).plc : outOn(k), y = 54 + i * rowH;
        c += TP(x + 9, y - 4, a, r) + LED(x + 22, y - 4, on, '#ffd23a') + T(x + 31, y, `${a.slice(2)} ${(m.io[a] || {}).tag || ''}`, { c: '#e8eef3', s: Math.min(11, rowH - 2) });
      });
      c += isIn ? T(x + 18, 156, 'DC COM', { c: '#e8eef3', s: 10 }) + TP(x + 9, 152, 'COM') : T(x + 18, 156, 'VDC (+24V in)', { c: '#e8eef3', s: 10 }) + TP(x + 9, 152, 'VDC');
      return c;
    };
    o += card(248, 190, 'Input card I:0', ins, true) + card(446, 172, 'Output card O:0', outs, false);
    // Wire duct
    o += R(22, 172, W - 44, 18, '#8d959b') + [...Array(30)].map((_, i) => R(28 + i * 20, 174, 10, 14, '#7a8288', { rx: 1 })).join('');
    // Row 2: motor starter / analog / fuses
    if (m.id === 'c1') {
      const k1 = pw && s.contactor, tr = s.ol && s.ol.tripped;
      o += `<g${ring('k1')}>${R(40, 200, 90, 88, '#d9dde0', { st: '#6b737a', d: 'k1' })}</g>` + T(85, 220, 'K1 contactor', { a: 'middle', w: 1, s: 12 });
      o += R(62, 230, 46, 22, k1 ? '#3dbb5e' : '#6b737a') + T(85, 246, k1 ? 'PULLED IN' : 'open', { c: '#fff', a: 'middle', s: 10, w: 1 }) + T(85, 276, 'coil = O:0/0', { a: 'middle', s: 10 });
      o += R(140, 200, 120, 88, '#d9dde0', { st: tr ? '#d42020' : '#6b737a', sw: tr ? 3 : 1.5 }) + T(200, 220, 'OL1 overload', { a: 'middle', w: 1, s: 12 });
      o += R(152, 230, 40, 22, tr ? '#ff7a1a' : '#3dbb5e') + T(172, 246, tr ? 'TRIP' : 'OK', { c: '#fff', a: 'middle', s: 10, w: 1 });
      o += `<circle cx="228" cy="246" r="20" fill="#2a6edb" stroke="#123" stroke-width="2" data-p="olreset" class="hot"/>` + T(228, 250, 'RESET', { c: '#fff', a: 'middle', s: 9, w: 1 });
      const heat = Math.min(1, (s.ol ? s.ol.heat : 0) / 5);
      o += R(152, 262, 70, 8, '#bfc5ca', { rx: 2 }) + R(152, 262, 70 * heat, 8, heat > 0.6 ? '#ff5a1a' : '#f2a900', { rx: 2 }) + T(152, 282, 'heat', { s: 10 });
      o += T(280, 230, 'Motor M1 leaves through', { s: 11 }) + T(280, 246, 'K1 then OL1. If OL1 trips,', { s: 11 }) + T(280, 262, 'its aux contact opens and', { s: 11 }) + T(280, 278, 'I:0/3 OL_OK goes to 0 V.', { s: 11 });
    } else if (m.kind === 'labeler') {
      const d = s.vfd, lcd = !pw ? '' : d.fault ? s.faultText() : `${d.hz.toFixed(1)} Hz  ${d.amps.toFixed(1)} A`;
      o += `<g${ring('vfd')}>${R(40, 200, 200, 92, '#2a2f35', { d: 'vfd' })}</g>` + T(140, 218, 'VFD1 drive', { c: '#fff', a: 'middle', w: 1 });
      o += R(56, 226, 168, 34, pw ? '#0b1a24' : '#1a1f24') + T(140, 249, lcd, { c: d.fault ? '#ff6b5a' : '#7dd3ff', a: 'middle', s: 14, w: 1 });
      o += T(56, 280, pw ? (d.fault ? 'FAULTED' : d.run ? (s.atSpeed() ? 'RUN  AT SPEED' : 'RUN  RAMPING') : 'READY') : '', { c: d.fault ? '#ff8a8a' : '#9fe6a0', s: 11, w: 1 });
      o += T(258, 222, 'The PLC tells the drive RUN (DI1)', { s: 11 }) + T(258, 238, 'and which preset (DI2). The drive', { s: 11 }) + T(258, 254, 'ramps the motor and reports back', { s: 11 }) + T(258, 270, 'on VFD_OK and AT_SPEED relays.', { s: 11 }) + T(258, 286, 'Keypad settings are on the right.', { s: 11, w: 1 });
    } else if (m.kind === 'wrapper') {
      const ok = s.guardOK();
      o += `<g${ring('ana')}>${R(40, 200, 130, 88, '#3a414a', { d: 'ana' })}</g>` + T(105, 220, 'Analog card I:1', { c: '#fff', a: 'middle', w: 1 }) + T(105, 246, 'TUNNEL_TEMP', { c: '#e8eef3', a: 'middle', s: 11 }) + T(105, 270, pw ? s.temp.toFixed(1) + ' °C' : '---', { c: '#ffb27d', a: 'middle', s: 14, w: 1 });
      o += R(186, 200, 120, 88, '#e9d23c', { st: '#6b5d12' }) + T(246, 220, 'SR1 safety relay', { a: 'middle', w: 1, s: 11 }) + LED(206, 244, pw && ok, '#3dff6e') + T(216, 248, 'K1/K2 closed', { s: 10 }) + LED(206, 266, pw && !ok, '#ff3a3a') + T(216, 270, 'guard open', { s: 10 });
      o += T(320, 222, 'The safety relay cuts power to the', { s: 11 }) + T(320, 238, 'seal bar valve and the motors when', { s: 11 }) + T(320, 254, 'the guard opens, whatever the PLC', { s: 11 }) + T(320, 270, 'program does. GUARD_OK tells the PLC.', { s: 11 });
    } else if (m.id === 'c4') {
      o += `<g${ring('ana')}>${R(40, 200, 150, 88, '#3a414a', { d: 'ana' })}</g>` + T(115, 220, 'Analog card I:1', { c: '#fff', a: 'middle', w: 1 });
      o += T(115, 246, 'TEMP 4-20 mA', { c: '#e8eef3', a: 'middle', s: 11 }) + T(115, 268, pw ? (m.sim.analog ? (+m.sim.analog()[0]).toFixed(1) + ' °C' : '') : '---', { c: '#7cff9a', a: 'middle', s: 14, w: 1 });
      o += T(210, 230, 'The tank temperature sensor sends', { s: 11 }) + T(210, 246, '4 to 20 mA. Tap the card to measure.', { s: 11 });
    } else {
      o += T(40, 230, m.id === 'c2' || m.id === 'c3' ? 'Valve solenoids are wired straight to the output card.' : 'Outputs go straight to the field devices.', { s: 12 });
      o += T(40, 250, 'Tap any terminal on the strip below to measure it.', { s: 12 });
    }
    [0, 1, 2, 3].forEach(i => {
      const id = i === 1 ? 'f2' : i === 2 ? 'f3' : null, blown = id && E()[id], cx = W - 130 + i * 28;
      o += R(W - 140 + i * 28, 206, 20, 70, '#2f3439') + R(W - 136 + i * 28, 224, 12, 30, '#e7e1c9', { rx: 2 }) + T(cx, 290, 'F' + (i + 1), { a: 'middle', s: 10 });
      if (id) o += `<circle cx="${cx}" cy="262" r="3.5" fill="${blown && pw ? '#ff3030' : '#4a2222'}"/>` + TP(cx, 214, id === 'f2' ? 'F2:L' : 'F3:L', 3.5) + TP(cx, 270, id === 'f2' ? '200' : '300', 3.5);
    });
    o += T(W - 102, 201, 'F2 inputs · F3 outputs', { a: 'middle', s: 9 });
    o += R(22, 300, W - 44, 18, '#8d959b');
    // Row 3: terminal strip
    const terms = ins.concat(outs), n = terms.length, tw = Math.min(56, (W - 60) / n), x0 = (W - tw * n) / 2;
    o += T(22, 336, 'X1', { w: 1, s: 12 }) + T(W - 22, 336, 'top: panel wire · bottom: field wire', { a: 'end', s: 9 });
    terms.forEach((a, i) => {
      const x = x0 + i * tw, isIn = a.startsWith('I'), k = +a.split('/')[1];
      const loose = looseAt(i + 1);
      const hilite = loose && P.shiftUI && P.shiftUI.level === 1;
      o += `<line x1="${x + tw / 2}" y1="318" x2="${x + tw / 2}" y2="344" stroke="${isIn ? '#2a6edb' : '#d42020'}" stroke-width="3"/>`;
      o += R(x + 2, 344, tw - 4, 56, isIn ? '#4b8be0' : '#e0e3e6', { st: '#36404a', sw: 1, rx: 2 });
      o += TP(x + tw / 2, 352, 'X' + (i + 1));
      o += hilite ? `<circle cx="${x + tw / 2}" cy="386" r="6" fill="none" stroke="#ffb000" stroke-width="3"/>` + TP(x + tw / 2, 386, 'X' + (i + 1) + ':f') : TP(x + tw / 2, loose ? 386 : 392, 'X' + (i + 1) + ':f');
      o += T(x + tw / 2 + 3, 372, String(i + 1), { a: 'middle', s: 9, c: isIn ? '#fff' : '#222', r: -90 });
      if (loose) o += `<path d="M${x + tw / 2} 400 C ${x + tw / 2 + 4} 414, ${x + tw / 2 + 22} 412, ${x + tw / 2 + 26} 428" fill="none" stroke="${hilite ? '#ffb000' : '#2a6edb'}" stroke-width="3"/><circle cx="${x + tw / 2 + 26}" cy="428" r="2.5" fill="#c08a2a"/>`;
      else o += `<line x1="${x + tw / 2}" y1="400" x2="${x + tw / 2}" y2="430" stroke="${isIn ? '#2a6edb' : '#d42020'}" stroke-width="3"/>` + R(x + tw / 2 - 9, 410, 18, 11, '#f4f1e6', { rx: 2 }) + T(x + tw / 2, 419, String((isIn ? 201 + ins.indexOf(a) : 301 + outs.indexOf(a))), { a: 'middle', s: 8 });
    });
    if (!pw) o += R(W - 210, H - 36, 186, 22, '#1d2328dd') + T(W - 117, H - 20, 'PANEL DEAD: power off', { c: '#7cff9a', a: 'middle', s: 12, w: 1 });
    return o + '</svg>';
  }

  function sideInfo() {
    const L = m.loto, sh = P.shift && P.shift.active;
    const part = F && F.PARTS[m.id] && F.PARTS[m.id].panel;
    const r = probe && !/^[IO]:0\/|^(psu|f2|f3)$/.test(probe) ? probeReading() : null;
    return `<div class="ih2"><b>${esc(m.short)} control panel</b><button class="x" data-x aria-label="Close">✕</button></div>
      <p class="small">${sh && P.shiftUI ? P.shiftUI.lotoLine(m) : (L && L.power === false ? 'Power is off.' : 'Door open, power on. Measuring is fine; hands off the wiring.')}</p>
      ${MT() ? MT().html(m) : ''}
      ${r ? `<div class="dmm"><div class="dmm-lcd">${esc(r.main)}</div><div class="dmm-t">${esc(r.title)}</div></div>
      ${r.rows.length ? `<table class="meter">${r.rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td><b>${esc(v)}</b></td></tr>`).join('')}</table>` : ''}
      ${r.note ? `<p class="small cv-note">${esc(r.note)}</p>` : ''}` : ''}
      <h4>You look closely</h4><p>${esc(lookText(part))}</p>`;
  }
  // What you see at the terminals: a loose wire shows at the Apprentice level, is a vague doubt at Technician
  function lookText(part) {
    const md = WR ? WR.modes(m) : {}, lv = P.shiftUI ? P.shiftUI.level : 1, N = WR && WR.net(m);
    const loose = N && N.loops.find(l => l.d && !l.hmi && (md['scr:X' + l.d.term] || md['scr:' + l.d.addr] || md['w:' + l.d.line]) === 'open');
    if (loose && lv === 1) { const d = loose.d, where = md['scr:X' + d.term] ? `the X1-${d.term} screw` : md['scr:' + d.addr] ? `the ${d.addr} screw on the card` : `its terminals (the panel wire itself feels broken inside the insulation)`; return `Wire ${d.line} (${d.tag}) is loose under ${where}: it pulls out with a gentle tug.`; }
    if (loose && lv === 2 && !md['w:' + loose.d.line]) return 'Most screws look tight, but one wire on the strip or the cards does not look fully seated. You cannot tell which from here: measure.';
    return part && !loose ? part.look(m.sim, m) : 'All the terminal screws look tight.';
  }
  function sideActs() {
    const sh = P.shift && P.shift.active, b = [];
    const lpr = WR && MT() ? WR.loopAt(m, MT().S(m).red) : null;
    if (P.prints) b.push(`<button data-a="prints">Open the prints${lpr ? ' at ' + esc(lpr.d.addr) : ''}</button>`);
    if (m.id === 'c1') b.push('<button data-a="olreset">Reset overload OL1</button>');
    if (m.sim.vfd) {
      const p = m.sim.vfd.p, row = (k, name, v) => `<tr><td>${name}</td><td><button data-par="${k}" data-dir="-1" aria-label="Lower">−</button> <b>${v}</b> <button data-par="${k}" data-dir="1" aria-label="Raise">+</button></td></tr>`;
      b.unshift(`<div class="kp"><h4>VFD1 keypad</h4><table class="meter">${row('acc', 'P041 Accel time', p.acc.toFixed(1) + ' s')}${row('dec', 'P042 Decel time', p.dec.toFixed(1) + ' s')}${row('lo', 'A410 Preset 1 (slow)', p.lo + ' Hz')}${row('hi', 'A411 Preset 2 (fast)', p.hi + ' Hz')}</table>
        <button data-a="vfdreset">Keypad: reset fault</button><p class="help">Factory settings: accel 2.0 s, decel 2.0 s, presets 30 and 60 Hz.</p></div>`);
    }
    if (!sh && MT() && m.kind !== 'custom') b.push(`<button data-a="practice">${m.practice && !m.practice.done ? 'Give up: show me the fault' : 'Practice fault: break something'}</button>`);
    return `<div class="acts2">${b.join('')}</div>
      <p class="help">Black lead on 0V, red lead on the point: 24 V means the signal got that far, 0 V means it did not. Follow it from the supply toward the PLC (or from the card toward the load) until it stops. Blue terminals are inputs, grey are outputs. ${sh ? 'Lock out before you touch any wire.' : 'In Free play nothing is broken unless you ask for a practice fault.'}</p>`;
  }

  function render() {
    if (!m) return;
    const a = draw(), i = sideInfo(), c = sideActs();
    if (a !== lastArt) { art.innerHTML = a; lastArt = a; }
    if (i !== lastInfo) { info.innerHTML = i; lastInfo = i; }
    if (c !== lastActs) { acts.innerHTML = c; lastActs = c; }
  }

  function olReset() {
    const s = m.sim;
    if (!s.ol) return;
    P.sound && P.sound.play('click', m);
    if (!s.ol.tripped) toast('OL1 is not tripped.');
    else if (s.resetOverload()) toast('OL1 reset. Press START to run again.', 'ok');
    else toast('OL1 is still too hot to reset. Give it a minute to cool.', 'warn');
  }
  art.addEventListener('pointerdown', e => {
    const tp = e.target.closest('[data-tp]');
    if (tp && m && MT()) { e.preventDefault(); MT().place(m, tp.getAttribute('data-tp')); probe = null; render(); return; }
    const t = e.target.closest('[data-p]'); if (!t || !m) return;
    e.preventDefault();
    const p = t.getAttribute('data-p');
    if (p === 'olreset') olReset(); else probe = p;
    render();
  });
  box.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || !m) return;
    if (b.dataset.x !== undefined) return close();
    if (MT() && MT().handle(m, b)) return render();
    if (b.dataset.a === 'practice' && MT()) MT().practice(m);
    if (b.dataset.a === 'olreset') olReset();
    if (b.dataset.a === 'vfdreset' && m.sim.vfd) { if (!m.sim.vfd.fault) toast('VFD1 has no fault to reset.'); else { m.sim.resetDrive(); P.sound && P.sound.play('click', m); } }
    if (b.dataset.par && m.sim.vfd) {
      const p = m.sim.vfd.p, k = b.dataset.par, dir = +b.dataset.dir;
      if (k === 'acc' || k === 'dec') { const L = [0.2, 0.5, 1, 1.5, 2, 3, 5, 8]; let i = L.findIndex(x => x >= p[k] - 1e-9); if (i < 0) i = L.length - 1; p[k] = L[Math.max(0, Math.min(L.length - 1, i + dir))]; }
      else p[k] = Math.max(10, Math.min(60, p[k] + dir * 5));
    }
    if (b.dataset.a === 'prints' && P.prints) { const mm = m, lp = WR && MT() ? WR.loopAt(mm, MT().S(mm).red) : null, at = lp ? lp.d.addr : probe && /^ana$/.test(probe) ? probe : null; close(); return P.prints.open(mm, at); }
    render();
  });

  let last = 0;
  (function loop(now) { if (m && now - last > 250) { last = now; render(); } requestAnimationFrame(loop); })(0);

  P.cabinet = { open, close, isOpen: () => !!m, which: () => (m ? m.id : null) };
})(window);
