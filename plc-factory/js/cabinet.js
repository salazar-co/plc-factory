/* PLC Factory - control panel close-up.
 * Opening a cell's cabinet shows the inside full size. Two views: the 24 V control side (breaker, 24 V supply,
 * PLC with its input and output cards, the terminal strip where the field wires land) and the 480 V power side
 * (disconnect DS1, breaker Q1, branch fuses, contactors, overloads, control transformer, and each motor's terminal box).
 * The 24 V and 480 V sides open in 3D (panel3d.js), with the flat drawing one button away.
 * Tap the test points (small rings on the supply, fuses, cards and terminal strip) to put the meter's leads on them.
 * Works in Free play and on a shift (repairs go through the shift rules). */
(function (root) {
  'use strict';
  const P = root.PLCF, G = P.game, F = P.faults, WR = P.wiring, MT = () => P.meter, PW = () => P.power;
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const toast = G.toast;
  const W = 640, H = 440;

  const box = document.createElement('div'); box.id = 'cabview'; box.hidden = true; box.setAttribute('role', 'dialog');
  box.innerHTML = '<div class="cv-art"><div class="cv-svg"></div><div class="cv-3d" hidden></div><button class="cv-to3d" data-a="view3d" hidden>3D view</button></div><div class="cv-side"><div class="cv-info"></div><div class="cv-acts"></div></div>';
  document.body.appendChild(box);
  const art = box.querySelector('.cv-svg'), art3 = box.querySelector('.cv-3d'), to3 = box.querySelector('.cv-to3d'), info = box.querySelector('.cv-info'), acts = box.querySelector('.cv-acts');
  let m = null, probe = null, lastArt = '', lastInfo = '', lastActs = '', pview = false, sview = false, nview = false;
  const SFm = () => P.safety;
  const hasSafety = mm => !!(SFm() && mm && mm.kind !== 'custom' && SFm().has(mm));
  // (step 6 Part 4e) your Ethernet network: the controller's ports, the machine switch, the I/O tree
  const NT = () => P.NET;
  const hasNet = mm => !!(NT() && mm && mm.net);
  // (step 6 Part 6a) your line links: the handshake cables at this panel, in its 24 V view
  const LK = () => P.LINK;
  const hasLink = mm => !!(LK() && mm && (mm.hsIn || mm.hsOut));
  const lc = t => String(t || '').charAt(0).toLowerCase() + String(t || '').slice(1);

  function open(machine, at) {
    if (P.shiftUI && P.shiftUI.isOpen()) P.shiftUI.close();
    pview = !!(at && String(at).startsWith('pw')) && hasPower(machine);
    sview = !!(at && String(at).startsWith('sf')) && hasSafety(machine);
    nview = !!(at && String(at).startsWith('net')) && hasNet(machine);
    m = machine; probe = pview || sview || nview ? null : at || null; lastArt = lastInfo = lastActs = '';
    if (document.pointerLockElement) document.exitPointerLock();
    G.clearKeys(); box.hidden = false; document.body.classList.add('cabopen'); render();
  }
  // The 24 V and 480 V sides in 3D (panel3d.js): on unless the player picked the flat drawing, or this device can't draw it
  const T3 = () => P.panel3d;
  let want3 = (() => { try { return localStorage.getItem('plcfactory.panel3d') !== 'off'; } catch (e) { return true; } })(), shown3 = false, for3 = null;
  // which side is in 3D: the 24 V side ('ctl') or the 480 V side ('pw'); the Safety and Network sides are drawings
  const side3 = () => (nview && hasNet(m)) || (sview && hasSafety(m)) ? null : pview && hasPower(m) ? 'pw' : 'ctl';
  const ctlView = () => !!side3();
  const can3 = () => !!(T3() && T3().ok() && MT() && WR);
  function set3(on) { want3 = on; try { localStorage.setItem('plcfactory.panel3d', on ? 'on' : 'off'); } catch (e) { /* fine */ } lastArt = ''; if (!on) box.classList.remove('cv-wide'); if (m) render(); }
  const branchOf = k => { const V = hasPower(m) ? PW().view(m) : [], v = V.find(x => x.b && x.b.k === k); return v || null; };
  const anaMA = (pre, ch) => {
    if (!powered()) return '---';
    if (pre === 'I') { const raw = P.lx.ai(m.sim); return (+((F && F.elecAI ? F.elecAI(m, raw) : raw)[ch]) || 0).toFixed(2) + ' mA'; }
    const keep = probe; probe = 'aout:' + ch; const r = probeReading(); probe = keep; return r ? r.main : '---';
  };
  const ctx3 = mm => ({
    m: mm, side: side3(), powered, ks: i => powered() && !!SFm().ks(mm)[i], fuse: f => !!PW().st(mm).cx['fu:' + f], viewOf: n => PW().view(mm).find(v => v.b.n === n),
    powKey: () => PW().view(mm).map(v => [powered(), v.trip, v.dial, v.run, v.hum].join()).join('|'), ppe: () => { MT().handle(mm, { dataset: { mt: 'ppe' } }); render(); },
    // on a shift, a live 480 V point without PPE costs points: a probe passing over it isn't a test, only letting go on it is
    unsafe: node => !!(P.shift && P.shift.active) && PW().isP(mm, node) && !MT().S(mm).ppe && PW().liveAt(mm, node), level: () => { const c = P.profiles && P.profiles.current && P.profiles.current(); return P.shift && P.shift.active && P.shiftUI ? P.shiftUI.level : (c && { apprentice: 1, technician: 2, engineer: 3 }[c.diff]) || 1; },
    blown: f => !!E()[f.toLowerCase()], inOn: k => inputSides(k).plc, outOn, branch: branchOf,
    kin: (n, k) => { const v = branchOf(n); return powered() && (v ? !!v.kin : n === 'K1' && m.sim.contactor !== undefined ? !!m.sim.contactor : outOn(k)); },
    mA: anaMA, anaKey: () => Object.keys(m.io).filter(a => /^[IO]:1\.\d+$/.test(a)).map(a => anaMA(a[0], +a.split('.')[1])).join(),
    vfd: () => { const d = m.sim.vfd; return !d || !powered() ? '' : d.fault ? m.sim.faultText().slice(0, 12) : d.hz.toFixed(1) + ' Hz'; },
    hasSafety: () => hasSafety(m), safetyName: () => (SFm().layout(m).glx ? 'GLX1' : 'SR1'),
    name: id => XH(WR.pointName(m, id)), text: XH, changed: () => { probe = null; render(); }, mode: k => { MT().handle(m, { dataset: { mt: 'mode:' + k } }); render(); },
    hot: id => { if (id.startsWith('olreset:')) { const b = hasPower(m) ? PW().net(m).B.find(x => x.ol === id.slice(8)) : null; olReset(b ? b.n : 1); } else if (id === 'view:sf') { sview = true; probe = null; } else probe = id; render(); },
    flat: () => set3(false), failed: () => { toast('The 3D view stopped on this device, so the flat drawing is back.', 'warn'); lastArt = ''; if (m) render(); },
    wide: () => box.classList.toggle('cv-wide')
  });
  function close() { if (T3() && shown3) { T3().hide(); shown3 = false; } box.classList.remove('cv-wide'); if (m && MT()) MT().release(m, true); m = null; box.hidden = true; document.body.classList.remove('cabopen'); }

  const hasPower = mm => !!(PW() && mm && PW().net(mm).B.length);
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
      return { title: `${pt(probe)} ${tag}`, main: volts(sd.plc), rows: [['PLC terminal (top screw)', volts(sd.plc)], ['Field wire end (from the device)', volts(sd.field)]],
        note: sd.field !== sd.plc ? 'The wire end has 24 V but the PLC terminal does not. The signal is lost right here at the terminal.' : '' };
    }
    if (probe.startsWith('O:0/')) {
      const k = +probe.split('/')[1], tag = (m.io[probe] || {}).tag || '';
      return { title: `${pt(probe)} ${tag}`, main: volts(outOn(k)), rows: [['PLC output terminal', volts(outOn(k))]], note: '' };
    }
    if (probe === 'psu') { const v = supply(); return { title: 'PS1 24 V power supply output', main: v.toFixed(1) + ' V DC', rows: [], note: !powered() ? 'The main disconnect is off, so the whole panel is dead.' : v < 22 ? 'Too low. 24 V DC cards need at least about 20 V, so inputs and outputs will drop out.' : '' }; }
    if (probe === 'f2' || probe === 'f3') {
      const blown = E()[probe], v = supply(), nm = probe.toUpperCase();
      return { title: `Fuse ${nm} (${probe === 'f2' ? 'all inputs' : 'all outputs'})`, main: powered() && !blown ? v.toFixed(1) + ' V DC' : '0.0 V DC',
        rows: [['Line side (from PS1)', v.toFixed(1) + ' V DC'], ['Load side (to the ' + (probe === 'f2' ? 'sensors' : 'output card') + ')', powered() && !blown ? v.toFixed(1) + ' V DC' : '0.0 V DC']],
        note: blown && powered() ? `Voltage in but not out: ${nm} is blown. Its indicator is lit. Find out why before you replace it.` : '' };
    }
    if (probe === 'q1') return { title: 'Main breaker Q1', main: powered() ? 'ON' : 'OFF', rows: [], note: hasPower(m) ? 'Its 480 V terminals are on the power side: tap "480 V power" to see them and put the meter on them.' : powered() ? 'Mains voltage. Measure only with the right meter and gloves. Never touch.' : 'Zero energy: the disconnect is off.' };
    const ach = /^ana(:\d+)?$/.test(probe) ? (probe === 'ana' ? 0 : +probe.slice(4)) : -1;
    if (ach >= 0 && m.io['I:1.' + ach]) {
      // what the 5069-IF8 reads on that channel: the loop current, set by the transmitter (and its range, which a
      // breakdown can change), through your field wiring when the panel is yours
      const LX = P.lx, raw = LX.ai(m.sim), ma = powered() ? (+((F && F.elecAI ? F.elecAI(m, raw) : raw)[ach]) || 0) : 0, rg = LX.rangeOf(LX.keyOf(m.sim), ach) || [0, 100, ''];
      return { title: `Local:3:I.Ch${String(ach).padStart(2, '0')} ${m.io['I:1.' + ach].tag}_RAW, analog input`, main: ma.toFixed(2) + ' mA', rows: [['Value the program should get', (powered() ? LX.fromMA(ma, rg[0], rg[1]).toFixed(1) : '---') + ' ' + rg[2]]],
        note: `On the drawings the transmitter is ${rg[0]} to ${rg[1]} ${rg[2]}: 4 mA = ${rg[0]} ${rg[2]}, 20 mA = ${rg[1]} ${rg[2]}.${ma < 3.6 ? ' Under 3.6 mA nothing is driving the loop: an open wire or a dead transmitter.' : ''}` };
    }
    // (Part 5b) UCP-1's 5069-OF4: the loop current on that channel (the meter in series with the positioner)
    const och = /^aout:\d$/.test(probe) ? +probe.slice(5) : -1;
    if (och >= 0 && m.io['O:1.' + och]) {
      const PN = P.PANEL, x = m.io['O:1.' + och], pct = powered() && m.plc.AO ? +m.plc.AO[och] || 0 : 0, dev = x.dev || x.tag;
      const ds = PN ? PN.devicesOf(m).filter(d => d.aout) : [], on = ds.filter(d => PN.aoOn(m, d) === och), closed = on.length > 0 && !(m.sim.flt && m.sim.flt.tvWire);
      const ma = closed && powered() ? (PN ? PN.maOf(pct) : 4 + 0.16 * pct) : 0, pos = m.sim.tvPos;
      return { title: `Local:4:O.Ch${String(och).padStart(2, '0')} ${x.tag}, analog output`, main: ma.toFixed(2) + ' mA',
        rows: [['The program writes', powered() ? pct.toFixed(1) + ' %' : '---'], [`${dev}'s valve`, pos === undefined ? '---' : Math.round(pos * 100) + ' % open']],
        note: !powered() ? 'The main disconnect is off: the card is dead, and the positioner\'s spring holds the valve shut.'
          : closed ? `The card drives 4 mA at 0 % and 20 mA at 100 %, so ${pct.toFixed(1)} % is ${ma.toFixed(2)} mA. The positioner opens the valve to match, at the speed its air lets it.`
            : `No current: nothing closes the loop on this channel (a wire off, or on the wrong terminal). The OF4 flags an open wire, and with no signal the positioner's spring shuts the valve. ${dev}'s + wire goes on AO${och} and its − wire on AR${och}.` };
    }
    if (probe === 'vfd' && m.sim.vfd) { const d = m.sim.vfd; return { title: 'VFD1 output to the motor', main: powered() ? d.hz.toFixed(1) + ' Hz' : '0.0 Hz', rows: [['Motor current', d.amps.toFixed(1) + ' A'], ['Status', d.fault ? m.sim.faultText() : d.run ? 'Running' : 'Ready']], note: d.fault === 12 ? 'F12 HW OverCurrent: the motor drew far more current than it should. Something is holding the load, or the accel time is too short.' : d.fault === 5 ? 'F5 OverVoltage: the motor pushed energy back into the drive while stopping. The decel time is too short.' : '' }; }
    if (probe === 'k1') { const on = powered() && m.sim.contactor; return { title: 'K1 contactor, motor side', main: on ? '480 V AC' : '0 V AC', rows: [['Coil (A1 to A2)', volts(outOn(0))]], note: !on && outOn(0) ? 'The coil has 24 V but the contacts are open. Check the overload.' : '' }; }
    return null;
  }

  // ----- Drawing -----
  const pt = id => P.logixAddr(id).replace(/\.Data$/, '');
  const XH = t => (P.lx ? P.lx.text(t, m && m.io, { hw: true }) : t);
  const T = (x, y, txt, o = {}) => `<text x="${x}" y="${y}" font-size="${o.s || 12}" fill="${o.c || '#1d2328'}" text-anchor="${o.a || 'start'}"${o.w ? ' font-weight="700"' : ''}${o.r ? ` transform="rotate(${o.r} ${x} ${y})"` : ''}>${esc(txt)}</text>`;
  const R = (x, y, w, h, fill, o = {}) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${o.rx || 3}" fill="${fill}"${o.st ? ` stroke="${o.st}" stroke-width="${o.sw || 1.5}"` : ''}${o.d ? ` data-p="${o.d}" class="hot${o.d === probe ? ' sel' : ''}"` : ''}/>`;
  // A test point: a small ring you can put a meter lead on (big invisible target for fingers)
  const TP = (x, y, node, r) => {
    const l = MT() ? MT().lead(m, node) : null, col = l === 'red' ? '#e3262d' : l === 'black' ? '#111' : null;
    return `<g data-tp="${node}" class="tp"><circle cx="${x}" cy="${y}" r="${(r || 4) + 7}" fill="transparent"/><circle cx="${x}" cy="${y}" r="${r || 4}" fill="#c9cdd1" stroke="${col || '#555'}" stroke-width="${col ? 3 : 1}"/>${col ? `<path d="M${x + 3} ${y - 3} l9 -12" stroke="${col}" stroke-width="3" stroke-linecap="round"/>` : ''}</g>`;
  };
  const LED = (x, y, on, col) => `<circle cx="${x}" cy="${y}" r="5" fill="${on ? col : '#3a3326'}" stroke="#111" stroke-width="1"/>`;

  // The 480 V side: DS1, Q1, the bus, each branch (fuses, contactor, overload, the load's terminal box), T1 and PE
  function drawPower() {
    const pw = powered(), N = PW().net(m), V = PW().view(m), c = PW().st(m).cx;
    let o = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="The 480 V power side of the panel">`;
    o += R(0, 0, W, H, '#9aa2a8', { rx: 8 }) + R(10, 10, W - 20, H - 20, '#ece6d4', { rx: 4 });
    const ph = [36, 64, 92], wire = (x1, y1, x2, y2, col) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${col || '#5a5f63'}" stroke-width="2"/>`;
    // DS1: line side on top (always live), load side below; then Q1
    o += R(22, 18, 90, 70, '#4a5157') + T(30, 32, 'DS1', { c: '#fff', w: 1, s: 11 }) + T(104, 32, 'LINE LIVE', { c: '#ffb3a8', a: 'end', s: 8.5, w: 1 });
    ph.forEach((x, i) => { o += T(x, 46, 'L' + (i + 1), { a: 'middle', s: 8, c: '#ddd' }) + TP(x, 56, 'pw:L' + (i + 1), 3.5) + TP(x, 78, 'pw:D' + (i + 1), 3.5); });
    o += R(116, 30, 12, 46, '#2f3439') + R(113, pw ? 32 : 56, 18, 18, pw ? '#d42020' : '#6c1d1d') + T(122, 88, pw ? 'ON' : 'OFF', { a: 'middle', s: 9, w: 1, c: pw ? '#0a7a2a' : '#a11' });
    o += R(22, 96, 90, 40, '#2f3439') + T(30, 110, `Q1  ${PW().mainA(m)} A`, { c: '#fff', w: 1, s: 11 });
    const SFT = !!N.safety;
    if (SFT) {
      // Q1's cables run behind the bus down into KS1; KS2's load side feeds the bus. FU1 and FU2 take L1 and L2 from Q1,
      // ahead of the safety contactors, so the 24 V stays up when the safety circuit drops.
      ph.forEach((x, i) => { o += TP(x, 126, 'pw:B' + (i + 1), 3.5) + wire(x, 130, x, 176); });
      [0, 1].forEach(i => { const y = 137 + i * 3, xx = W - 98 + i * 40; o += wire(ph[i], y, xx, y) + `<circle cx="${ph[i]}" cy="${y}" r="2.2" fill="#5a5f63"/>` + wire(xx, y, xx, 194); });
      [104, 114, 124].forEach((x, i) => { o += wire(x, 176, x, 145 + i * 11); });
    } else ph.forEach((x, i) => { o += TP(x, 126, 'pw:B' + (i + 1), 3.5) + wire(x, 130, x, 145 + i * 11); });
    // the bus
    ['L1', 'L2', 'L3'].forEach((t, i) => { o += R(22, 142 + i * 11, W - 66, 6, '#b87333', { rx: 1 }) + T(W - 40, 148 + i * 11, t, { s: 8 }); });
    const tap = (x, p) => `<circle cx="${x}" cy="${145 + p * 11}" r="2.6" fill="#5a5f63"/>`;
    o += T(150, 34, '480 V POWER SIDE', { w: 1, s: 13 }) + T(150, 50, 'Rings are test points. L1-L3 above DS1 stay live', { s: 9.5 }) + T(150, 62, 'even with DS1 off. Live 480 V checks need arc-flash PPE.', { s: 9.5 });
    const x0 = 140, cw = Math.min(124, (W - x0 - 150) / Math.max(1, N.B.length));
    N.B.forEach((b, j) => {
      const v = V[j], x = x0 + j * cw, xs = [x + 18, x + 46, x + 74];
      xs.forEach((xx, p) => {
        const bl = v.blown.includes(b.fuses[p]);
        o += wire(xx, 145 + p * 11, xx, 194) + tap(xx, p) + R(xx - 7, 194, 14, 26, '#e7e1c9', { st: '#6b737a', sw: 1, rx: 2 }) + `<circle cx="${xx}" cy="214" r="2.5" fill="${bl && pw ? '#ff3030' : '#8a7f62'}"/>` + TP(xx, 228, `pw:F${b.n}.${p + 1}`, 3);
      });
      o += R(x + 12, 179, 70, 12, '#ece6d4', { rx: 2 }) + T(x + 46, 188, b.cb ? `${b.cb}  ${b.prot === 'mpcb' && b.range ? b.range[0] + '-' + b.range[1] : b.fuseA} A` : `${b.fuses[0]}-${b.fuses[2].slice(2)}  ${b.fuseA} A`, { a: 'middle', s: 9, w: 1 });
      let y = 238;
      if (b.k) {
        o += R(x + 6, y, 82, 30, '#d9dde0', { st: '#6b737a' }) + T(x + 12, y + 13, b.k, { w: 1, s: 11 }) + R(x + 44, y + 4, 40, 13, v.kin && pw ? '#3dbb5e' : '#8d959b', { rx: 2 }) + T(x + 64, y + 14, v.kin ? 'IN' : 'out', { a: 'middle', c: '#fff', s: 9, w: 1 });
        o += T(x + 12, y + 26, `coil wire ${b.coilLine || ''}`, { s: 8 });
        xs.forEach((xx, p) => { o += TP(xx, y + 37, `pw:K${b.n}.${p + 1}`, 3); });
        y += 46;
      }
      if (b.ol) {
        o += R(x + 6, y, 82, 38, '#d9dde0', { st: v.trip ? '#d42020' : '#6b737a', sw: v.trip ? 3 : 1.5 }) + T(x + 12, y + 13, b.ol, { w: 1, s: 11 });
        o += R(x + 38, y + 4, 28, 13, v.trip ? '#ff7a1a' : '#3dbb5e', { rx: 2 }) + T(x + 52, y + 14, v.trip ? 'TRIP' : 'OK', { a: 'middle', c: '#fff', s: 8, w: 1 });
        o += `<circle cx="${x + 78}" cy="${y + 11}" r="8" fill="#2a6edb" stroke="#123" stroke-width="1.5" data-p="olreset:${b.n}" class="hot"/>` + T(x + 78, y + 14, 'R', { a: 'middle', c: '#fff', s: 8, w: 1 });
        o += T(x + 12, y + 27, `dial ${v.dial < 1 ? v.dial.toFixed(2) : v.dial.toFixed(1)} A`, { s: 8.5 }) + R(x + 12, y + 30, 70, 4, '#bfc5ca', { rx: 1 }) + R(x + 12, y + 30, 70 * v.heat, 4, v.heat > 0.6 ? '#ff5a1a' : '#f2a900', { rx: 1 });
        xs.forEach((xx, p) => { o += TP(xx, y + 45, `pw:O${b.n}.${p + 1}`, 3); });
        y += 54;
      }
      // the load: a drive in the panel, or the motor / heater terminal box out at the machine (the cable runs out there)
      const drive = b.kind === 'drive';
      if (!drive) o += `<line x1="${x + 47}" y1="${y - 4}" x2="${x + 47}" y2="${y + 6}" stroke="#333" stroke-width="5" stroke-dasharray="2 2"/>`;
      o += R(x + 6, y + 6, 82, drive ? 40 : 52, drive ? '#2a2f35' : '#f4f1e6', { st: '#6b737a', sw: 1, rx: 4 });
      o += T(x + 47, y + 17, drive ? `${b.load} input` : `${b.load} terminal box`, { a: 'middle', s: 8.5, c: drive ? '#fff' : '#1d2328', w: 1 });
      xs.forEach((xx, p) => { o += TP(xx, y + 28, `pw:M${b.n}.${p + 1}`, 3) + T(xx, y + 41, drive ? ['R', 'S', 'T'][p] : 'T' + (p + 1), { a: 'middle', s: 7.5, c: drive ? '#ccc' : '#333' }); });
      if (!drive) o += TP(x + 34, y + 51, `pw:M${b.n}.G`, 3) + T(x + 41, y + 54, 'frame', { s: 7.5 });
      const stt = !pw ? '' : v.hum ? 'HUMMING' : v.run ? (b.kind === 'heater' ? 'heating' : 'turning') : '';
      if (stt) o += T(x + 47, y + (drive ? 58 : 70), stt, { a: 'middle', s: 9, w: 1, c: v.hum ? '#c0392b' : '#0a7a2a' });
      o += T(x + 47, H - 18, `${b.load} ${b.what || ''}`.slice(0, 20), { a: 'middle', s: 8.5 });
    });
    // control power: FU1, FU2, T1 (480/120 V), PS1's input, and the ground bar
    const cx = W - 128;
    [0, 1].forEach(i => {
      const xx = cx + 30 + i * 40, bl = c['fu:FU' + (i + 1)];
      o += (SFT ? '' : wire(xx, 145 + i * 11, xx, 194) + tap(xx, i)) + R(xx - 7, 194, 14, 26, '#e7e1c9', { st: '#6b737a', sw: 1, rx: 2 }) + `<circle cx="${xx}" cy="214" r="2.5" fill="${bl && pw ? '#ff3030' : '#8a7f62'}"/>` + TP(xx, 228, 'pw:C' + (i + 1), 3);
    });
    o += R(cx + 16, 179, 68, 12, '#ece6d4', { rx: 2 }) + T(cx + 50, 188, 'FU1, FU2  3 A', { a: 'middle', s: 9, w: 1 });
    o += R(cx + 10, 240, 100, 56, '#7d8a93', { st: '#4a5157' }) + T(cx + 60, 256, 'T1  480/120 V', { a: 'middle', c: '#fff', s: 9.5, w: 1 }) + T(cx + 60, 268, '250 VA', { a: 'middle', c: '#e8eef3', s: 8.5 });
    o += TP(cx + 34, 284, 'pw:X1', 3) + T(cx + 46, 287, 'X1', { s: 7.5, c: '#fff' }) + TP(cx + 86, 284, 'pw:X2', 3) + T(cx + 74, 287, 'X2', { a: 'end', s: 7.5, c: '#fff' });
    o += wire(cx + 34, 296, cx + 34, 312) + wire(cx + 86, 296, cx + 86, 312) + R(cx + 10, 312, 100, 22, '#d9dde0', { st: '#6b737a' }) + T(cx + 60, 327, 'PS1 (24 V DC)', { a: 'middle', s: 9, w: 1 });
    o += wire(cx + 86, 300, cx + 104, 300, '#3a8a3a') + wire(cx + 104, 300, cx + 104, 352, '#3a8a3a');
    o += R(cx + 10, 352, 100, 14, '#3a8a3a', { rx: 2 }) + T(cx + 50, 362, 'PE ground bar', { a: 'middle', s: 8, c: '#fff', w: 1 }) + TP(cx + 100, 359, 'pw:PE', 3);
    o += T(cx + 10, 384, 'X2 is bonded to PE.', { s: 8.5 }) + T(cx + 10, 396, 'Motor frames bond', { s: 8.5 }) + T(cx + 10, 408, 'back to PE too.', { s: 8.5 });
    if (SFT) o += T(cx + 10, 426, 'FU1, FU2 are fed from Q1,', { s: 8.5 }) + T(cx + 10, 438, 'ahead of KS1 and KS2.', { s: 8.5 });
    if (N.safety) {
      // the safety contactors: Q1 feeds the motor branches through KS1 then KS2 (the control transformer is fed before them)
      const ks = SFm().ks(m);
      o += R(16, 176, 118, 150, '#d9dde0', { st: '#b8860b', sw: 2 }) + T(75, 190, 'KS1 + KS2', { a: 'middle', w: 1, s: 11 }) + T(75, 202, 'safety contactors', { a: 'middle', s: 8.5 });
      [0, 1].forEach(i => { o += R(28 + i * 52, 208, 42, 13, ks[i] && pw ? '#3dbb5e' : '#8d959b', { rx: 2 }) + T(49 + i * 52, 218, `KS${i + 1} ${ks[i] ? 'IN' : 'out'}`, { a: 'middle', c: '#fff', s: 8.5, w: 1 }); });
      o += T(22, 236, 'between KS1 and KS2', { s: 8 });
      ph.forEach((x, i) => { o += TP(x - 8, 248, 'pw:S' + (i + 1), 3) + T(x - 8, 262, 'L' + (i + 1), { a: 'middle', s: 7.5 }); });
      o += T(22, 280, 'after KS2: feeds the bus', { s: 8 });
      ph.forEach((x, i) => { o += TP(x - 8, 292, 'pw:H' + (i + 1), 3) + T(x - 8, 306, 'L' + (i + 1), { a: 'middle', s: 7.5 }); });
      o += T(22, 320, 'Their coils: Safety tab', { s: 8, c: '#6b5d12' });
      [104, 114, 124].forEach((x, i) => { o += tap(x, i); });
    }
    if (!pw) o += R(150, 78, 300, 24, '#1d2328dd') + T(300, 95, 'DS1 OFF: only its line side is live', { c: '#ffb3a8', a: 'middle', s: 12, w: 1 });
    return o + '</svg>';
  }
  // The safety side: the safety relay SR1 (or the GuardLogix safety I/O), the E-stop, the guard switch or the light
  // curtain, the reset loop through the contactors' mirror contacts, and KS1 / KS2. Every ring is a meter test point.
  function drawSafety() {
    const SF = SFm(), L = SF.layout(m), S = SF.st(m), F = SF.field(m), N = SF.net(m), pw = powered() && S.pw, c = SF.cfgOf(m);
    const pos = {};
    const tp = (id, x, y, lab, below) => { pos[id] = [x, y]; return TP(x, y, id, 3.5) + (lab ? T(x, below ? y + 15 : y - 8, lab, { a: 'middle', s: 8.5 }) : ''); };
    let o = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="The safety circuit">`;
    o += R(0, 0, W, H, '#9aa2a8', { rx: 8 }) + R(10, 10, W - 20, H - 20, '#ece6d4', { rx: 4 });
    let body = '';
    // E-stop ES1
    body += R(24, 30, 150, 96, '#fff4c2', { st: '#b8860b' }) + T(32, 44, 'ES1 E-STOP', { w: 1, s: 11 }) + T(166, 44, F.estop ? 'PRESSED' : 'out', { a: 'end', s: 9, w: 1, c: F.estop ? '#c0392b' : '#0a7a2a' });
    body += T(32, 58, 'two NC contacts', { s: 8.5 });
    body += tp('sf:ES1.11', 54, 76, '11') + tp('sf:ES1.12', 54, 108, '12', true) + tp('sf:ES1.21', 134, 76, '21') + tp('sf:ES1.22', 134, 108, '22', true);
    // guard switch or light curtain
    if (L.guard && L.gst === '440N') {
      // your SensaGuard (step 6 Part 4d): a cable with +24 V, 0 V and two OSSDs, like a light curtain's
      body += R(24, 142, 150, 96, '#fff4c2', { st: '#b8860b' }) + T(32, 156, 'GS1 SENSAGUARD', { w: 1, s: 11 }) + T(166, 170, F.guard ? 'closed' : 'OPEN', { a: 'end', s: 9, w: 1, c: F.guard ? '#0a7a2a' : '#c0392b' });
      body += T(32, 170, 'switch cable', { s: 8.5 });
      body += tp('sf:GS1.24', 40, 204, 'brown') + tp('sf:GS1.0V', 76, 204, 'blue') + tp('sf:GS1.OS1', 112, 204, 'OSSD1') + tp('sf:GS1.OS2', 152, 204, 'OSSD2');
      body += T(40, 228, '+24 V   0 V   black   white', { s: 7.5 });
    } else if (L.guard) {
      body += R(24, 142, 150, 96, '#fff4c2', { st: '#b8860b' }) + T(32, 156, 'GS1 GUARD SWITCH', { w: 1, s: 11 }) + T(166, 170, F.guard ? 'closed' : 'OPEN', { a: 'end', s: 9, w: 1, c: F.guard ? '#0a7a2a' : '#c0392b' });
      body += tp('sf:GS1.11', 54, 188, '11') + tp('sf:GS1.12', 54, 220, '12', true) + tp('sf:GS1.21', 134, 188, '21') + tp('sf:GS1.22', 134, 220, '22', true);
    }
    if (L.curtain) {
      const clear = F.clearA && F.clearB;
      body += R(24, 142, 150, 96, '#fff4c2', { st: '#b8860b' }) + T(32, 156, 'LC1 LIGHT CURTAIN', { w: 1, s: 11 }) + T(166, 170, clear ? 'clear' : 'BLOCKED', { a: 'end', s: 9, w: 1, c: clear ? '#0a7a2a' : '#c0392b' });
      body += T(32, 170, 'receiver cable', { s: 8.5 });
      body += tp('sf:LC1.24', 40, 204, 'brown') + tp('sf:LC1.0V', 76, 204, 'blue') + tp('sf:LC1.OS1', 112, 204, 'OSSD1') + tp('sf:LC1.OS2', 152, 204, 'OSSD2');
      body += T(40, 228, '+24 V   0 V   black   white', { s: 7.5 });
    }
    // reset button RS1
    body += R(24, 254, 150, 64, '#dbe7fb', { st: '#2a6edb' }) + T(32, 268, 'RS1 blue RESET', { w: 1, s: 11 }) + T(166, 268, F.reset ? 'PRESSED' : 'released', { a: 'end', s: 9, w: 1, c: F.reset ? '#2a6edb' : '#555' });
    body += tp('sf:RS1.13', 64, 298, '13', true) + tp('sf:RS1.14', 134, 298, '14', true);
    // supply
    body += tp('200', 40, 360, '') + T(52, 364, '+24 V (wire 200, after F2)', { s: 9 }) + tp('0V', 40, 390, '') + T(52, 394, '0 V bus', { s: 9 });
    // the controller
    if (!L.glx) {
      const lt = SF.lights(m), ttop = ['A1', 'S11', 'S21', 'S12', 'S22'].concat(L.di ? ['S32', 'S42'] : []), tbot = ['A2', 'S34', '13', '14', '23', '24'];
      body += R(214, 30, 210, 210, '#e9d23c', { st: '#6b5d12', sw: 2 }) + T(319, 48, `SR1  ${L.short}`, { a: 'middle', w: 1, s: 12 }) + T(319, 62, L.di ? '440R-D22R2' : '440R-S12R2', { a: 'middle', s: 9 });
      const step = 190 / ttop.length;
      ttop.forEach((t, i) => { body += tp('sf:' + t, 226 + step * (i + 0.5), 88, t); });
      tbot.forEach((t, i) => { body += tp('sf:' + t, 226 + 31.6 * (i + 0.5), 214, t, true); });
      const led = (x, y, on, col, lab) => LED(x, y, on, col) + T(x + 9, y + 4, lab, { s: 9.5 });
      body += (lt.flt ? led(236, 116, pw, '#ff3b30', 'FAULT') : led(236, 116, pw && lt.pwr === 'green', '#3dff6e', 'PWR')) + led(236, 136, pw && lt.in1, '#3dff6e', 'IN1  E-stop') + (L.di ? led(236, 156, pw && lt.in2, '#3dff6e', 'IN2  ' + (L.guard ? 'guard' : 'curtain')) : '') + led(236, 176, pw && lt.out, '#3dff6e', 'OUT  14, 24');
      body += T(330, 120, `Logic: ${c.logic === 'OR' ? 'IN1 OR IN2' : L.di ? 'IN1 AND IN2' : 'IN1'}`, { s: 9 }) + T(330, 134, `Reset: ${c.reset === 'AM' ? 'auto (AM)' : 'monitored (MM)'}`, { s: 9 });
      body += T(330, 160, 'Y32 to PLC slot 1 Pt15', { s: 9 }) + T(330, 174, `SAFETY_OK ${pw && S.status15 ? 'ON' : 'off'}`, { s: 9, w: 1, c: pw && S.status15 ? '#0a7a2a' : '#c0392b' });
    } else {
      const lt = SF.lights(m), dE = S.dE, dL = S.dL, cr = S.cr;
      body += R(196, 30, 64, 210, '#2a2f35') + T(228, 48, 'GLX1', { a: 'middle', c: '#fff', w: 1, s: 11 }) + T(228, 62, '5380 Safety', { a: 'middle', c: '#bbb', s: 8 });
      body += LED(212, 84, pw, '#3dff6e') + T(221, 88, 'RUN', { c: '#ddd', s: 9 }) + LED(212, 104, pw && lt.ok === 'green', '#3dff6e') + T(221, 108, 'SAFE', { c: '#ddd', s: 9 }) + LED(212, 124, pw && lt.ok === 'flash', '#ff3a3a') + T(221, 128, 'FLT', { c: '#ddd', s: 9 });
      body += R(266, 30, 104, 210, '#3a414a') + T(318, 46, '5069-IB8S', { a: 'middle', c: '#fff', w: 1, s: 10 });
      body += tp('sf:SA', 282, 62, '') + T(292, 65, 'SA +24 V', { c: '#e8eef3', s: 8.5 }) + tp('sf:T0', 282, 80, '') + T(292, 83, 'T0 test', { c: '#e8eef3', s: 8.5 }) + tp('sf:T1', 330, 80, '') + T(340, 83, 'T1', { c: '#e8eef3', s: 8.5 });
      const IN_TXT = ['E-stop A', 'E-stop B', L.curtain ? 'OSSD1' : 'spare', L.curtain ? 'OSSD2' : 'spare', 'RESET', 'KS1 fb', 'KS2 fb', 'spare'];
      for (let i = 0; i < 8; i++) { const y = 100 + i * 17, st = lt.pts['In' + i]; body += tp('sf:In' + i, 282, y, '') + LED(296, y, pw && st !== 'off', st === 'red' ? '#ff3a3a' : '#3dff6e') + T(306, y + 4, `In${i} ${IN_TXT[i]}`, { c: '#e8eef3', s: 8.5 }); }
      body += R(376, 30, 64, 210, '#3a414a') + T(408, 46, 'OBV8S', { a: 'middle', c: '#fff', w: 1, s: 10 });
      body += tp('sf:Out0', 392, 80, '') + LED(406, 80, pw && lt.out0, '#ffd23a') + T(414, 84, 'Out0', { c: '#e8eef3', s: 8.5 }) + tp('sf:Out1', 392, 104, '') + LED(406, 104, pw && lt.out1, '#ffd23a') + T(414, 108, 'Out1', { c: '#e8eef3', s: 8.5 });
      const ins = (n, d, y) => T(200, y, `${n}: O1 ${d.o1 ? 'ON' : 'off'}${d.fp ? ', FAULT ' + SF.hex(d.code) : d.diag ? ', diag ' + SF.hex(d.diag) : ''}`, { s: 9.5, w: d.fp ? 1 : 0, c: d.fp ? '#c0392b' : '#1d2328' });
      body += T(200, 262, 'Safety task (Logix Designer)', { w: 1, s: 10 }) + ins('DCS_ESTOP', dE, 278) + (L.curtain ? ins('DCS_LC', dL, 294) : '') + ins('CROUT', cr, L.curtain ? 310 : 294);
      body += T(200, 332, `To the standard task: SAFETY_OK ${pw && S.status15 ? 'ON' : 'off'}, SAFETY_FLT ${pw && S.status14 ? 'ON' : 'off'}`, { s: 9 });
    }
    // the safety contactors (and the dump valve)
    const ks = SF.ks(m);
    [0, 1].forEach(i => {
      const y = 30 + i * 112, w = SF.welded(m, i);
      body += R(456, y, 160, 100, '#d9dde0', { st: '#6b737a' }) + T(464, y + 15, `KS${i + 1} safety contactor`, { w: 1, s: 10.5 });
      body += R(464, y + 22, 66, 14, ks[i] && pw ? '#3dbb5e' : '#8d959b', { rx: 2 }) + T(497, y + 33, ks[i] ? 'PULLED IN' : 'dropped', { a: 'middle', c: '#fff', s: 8.5, w: 1 });
      body += tp(`sf:KS${i + 1}.A1`, 482, y + 62, 'A1') + tp(`sf:KS${i + 1}.21`, 540, y + 62, '21') + tp(`sf:KS${i + 1}.22`, 590, y + 62, '22');
      body += T(565, y + 86, 'mirror (NC)', { a: 'middle', s: 8 }) + T(482, y + 86, 'coil', { a: 'middle', s: 8 });
      if (w && pw && !S.coil[i]) body += T(600, y + 33, 'no coil V, still in', { a: 'end', s: 8, c: '#c0392b', w: 1 });
    });
    if (L.air) body += R(456, 256, 160, 56, '#d9dde0', { st: '#6b737a' }) + T(464, 272, 'YS1 safety dump valve', { w: 1, s: 10 }) + tp('sf:YS1.1', 482, 294, '') + T(494, 298, 'coil +', { s: 8.5 }) + T(608, 298, ks[1] ? 'air on' : 'dumped', { a: 'end', s: 8.5 });
    // wires between the points that are drawn (24 V DC control wiring: blue)
    let wires = '';
    for (const e of N.els) {
      if (!/^(wire|cable)$/.test(e.kind) || !pos[e.a] || !pos[e.b]) continue;
      const [x1, y1] = pos[e.a], [x2, y2] = pos[e.b], mx = (x1 + x2) / 2;
      wires += `<path d="M${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}" fill="none" stroke="${e.flt && S.cx[e.flt] ? '#c0392b' : '#2a6edb'}" stroke-width="1.6" stroke-opacity=".45"${e.flt && S.cx[e.flt] ? ' stroke-dasharray="4 4"' : ''}/>`;
    }
    o += wires + body;
    o += T(456, 336, `${L.ctl} cuts KS1 and KS2 itself.`, { s: 9.5, w: 1 }) + T(456, 350, 'The PLC only reads SAFETY_OK', { s: 9.5 }) + T(456, 364, '(slot 1 Pt15), stops its sequence,', { s: 9.5 }) + T(456, 378, 'waits for START after RESET.', { s: 9.5 });
    if (!powered()) o += R(W - 210, H - 36, 186, 22, '#1d2328dd') + T(W - 117, H - 20, 'PANEL DEAD: power off', { c: '#7cff9a', a: 'middle', s: 12, w: 1 });
    return o + '</svg>';
  }
  // The network side (step 6 Part 4e): the controller with its display and its two ports, the machine switch and what
  // is plugged into it, and the I/O tree as Studio 5000 shows it online. Tap a cable's plug to pull it out or push it back.
  function drawNet() {
    const N = NT(), st = N.status(m), n = m.net, pw = powered(), t = Date.now() / 1000, blink = Math.floor(t * 2) % 2 === 0;
    let o = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="The machine's Ethernet network">`;
    o += R(0, 0, W, H, '#9aa2a8', { rx: 8 }) + R(10, 10, W - 20, H - 20, '#ece6d4', { rx: 4 });
    // the controller: RUN, FORCE, SD, OK and the scrolling status display
    const run = pw && st.mode === 'RUN', flt = pw && !!st.fault, nm = n.name.replace(/^\d+:\s*/, '');
    o += R(24, 22, 196, 156, '#2a2f35') + T(122, 38, 'CompactLogix 5069-L320ER', { c: '#fff', a: 'middle', w: 1, s: 10.5 }) + T(122, 51, `${nm}, ${st.modeName}`, { c: '#9fb3c4', a: 'middle', s: 9 });
    const msg = pw ? st.display.join('   ·   ') : '', win = 30, pad = ' '.repeat(6), scr = msg.length > win ? (pad + msg + pad).substr(Math.floor(t * 5) % (msg.length + 6), win) : msg;
    o += R(34, 58, 176, 20, pw ? '#0b1a24' : '#1a1f24') + `<text x="122" y="72" font-size="9.5" fill="${flt ? '#ff6b5a' : '#7dd3ff'}" text-anchor="middle" font-family="monospace" font-weight="700" xml:space="preserve">${esc(scr)}</text>`;
    [['RUN', run, '#3dff6e'], ['FORCE', false, '#ffb000'], ['SD', false, '#3dff6e'], ['OK', pw && (!flt || blink), flt ? '#ff3a3a' : '#3dff6e']].forEach(([l, on, c], i) => { o += LED(42 + i * 46, 92, on, c) + T(50 + i * 46, 96, l, { c: '#ddd', s: 9 }); });
    // a jack with its link light; the plug in it, or the plug hanging loose below it once you pull it (tap to toggle)
    const flick = () => blink || t % 1 < 0.7;
    const jack = (x, y, up) => R(x - 14, y - 14, 28, 26, '#15191d', { st: '#555', sw: 1 }) + LED(x - 8, y - 18, pw && up && flick(), '#3dff6e');
    const plug = (id, x, y) => {
      const out = N.pulled(m, id);
      return `<g data-p="net:${id}" class="hot"><rect x="${x - 16}" y="${y - 16}" width="32" height="${out ? 70 : 34}" fill="transparent"/>` + (out
        ? `<path d="M${x + 2} ${y + 26} q 8 16 -2 34" fill="none" stroke="#c0392b" stroke-width="3"/>` + R(x - 5, y + 14, 14, 12, '#d9dde0', { st: '#c0392b', sw: 1.5 })
        : R(x - 7, y - 6, 14, 12, '#d9dde0', { st: '#555', sw: 1 })) + '</g>';
    };
    const cable = (d, id) => (N.pulled(m, id) ? '' : `<path d="${d}" fill="none" stroke="#2a6edb" stroke-width="3" stroke-linejoin="round"/>`);
    // the controller's two ports, A1 up to the line network (NC-1) and A2 to the machine's own network
    const P1 = [70, 136], P2 = [170, 136];
    st.ports.forEach((q, i) => { const [x, y] = i ? P2 : P1; o += T(x, y - 22, q.name, { c: '#fff', a: 'middle', w: 1, s: 10 }) + jack(x, y, q.link) + T(x, y + 30, q.ip || '', { c: '#cfe3f3', a: 'middle', s: 9 }); });
    o += cable(`M${P1[0]} ${P1[1] + 6} L${P1[0]} 196 Q${P1[0]} 206 ${P1[0] - 10} 206 L14 206`, 'a1') + T(30, 222, 'A1 to NC-1, the line switch by the desk', { s: 9, w: 1 });
    // the machine switch and what is plugged into it, or the HMI straight on A2
    const sx = 262, sy = 30;
    if (st.sw) {
      const ports = st.sw.ports, np = Math.max(ports.length, (N.SWITCHES[n.sw] || { ports: 8 }).ports), pw2 = Math.min(40, 330 / np), x0 = sx + 24;
      o += R(sx, sy, 34 + (np - 1) * pw2 + 14, 74, '#1f4f7a', { st: '#0f2b44' }) + T(sx + 10, sy + 14, `${st.sw.name}${st.sw.managed ? ' (managed)' : ''}`, { c: '#fff', s: 9.5, w: 1 });
      for (let k = 0; k < np; k++) {
        const q = ports[k], x = x0 + k * pw2, y = sy + 44;
        o += jack(x, y, !!(q && q.link)) + T(x + 5, sy + 70, String(k + 1), { s: 8, c: '#cfe3f3' });
        if (!q) continue;
        if (q.id === 'a2') { o += cable(`M${P2[0]} ${P2[1] + 6} L${P2[0]} 196 Q${P2[0]} 206 ${P2[0] + 10} 206 L${x - 10} 206 Q${x} 206 ${x} 196 L${x} ${y + 6}`, 'a2') + (N.pulled(m, 'a2') ? '' : R(x - 7, y - 6, 14, 12, '#d9dde0', { st: '#555', sw: 1 })); continue; }
        o += cable(`M${x} ${y + 6} L${x} ${sy + 150 + (k % 2 ? 14 : 0)}`, q.id) + plug(q.id, x, y) + T(x, sy + 164 + (k % 2 ? 14 : 0), devName(q.id), { a: 'middle', s: 8.5, w: 1 });
      }
    } else {
      o += R(sx + 30, sy + 10, 120, 54, '#2a2f35') + T(sx + 90, sy + 32, 'HMI (no switch)', { c: '#fff', a: 'middle', w: 1, s: 11 }) + T(sx + 90, sy + 50, n.hmi && n.hmi.ip ? n.hmi.ip : '', { c: '#9fb3c4', a: 'middle', s: 9 });
      o += cable(`M${P2[0]} ${P2[1] + 6} L${P2[0]} 196 Q${P2[0]} 206 ${P2[0] + 10} 206 L${sx + 80} 206 Q${sx + 90} 206 ${sx + 90} 196 L${sx + 90} ${sy + 64}`, 'a2');
    }
    o += plug('a1', P1[0], P1[1]) + plug('a2', P2[0], P2[1]);
    // the I/O tree, online
    const ty = 236, ioOk = st.io === 'green' || st.io === 'off';
    o += R(24, ty, W - 48, H - ty - 24, '#fbfaf5', { st: '#6b737a', sw: 1 }) + T(34, ty + 16, 'I/O Configuration (Studio 5000, online)', { w: 1, s: 11 });
    o += R(W - 180, ty + 5, 146, 16, ioOk ? '#1f9d4c' : blink ? '#c77700' : '#8a5a00', { rx: 3 }) + T(W - 107, ty + 17, ioOk ? 'I/O OK' : 'I/O Not Responding', { c: '#fff', a: 'middle', s: 10, w: 1 });
    let y = ty + 36;
    const line = (ind, txt, sub, bad, note) => { o += (bad ? `<path d="M${34 + ind} ${y} l6 -11 l6 11 z" fill="#f2c200" stroke="#6b5d12"/>` + T(40 + ind, y - 1, '!', { a: 'middle', s: 8, w: 1 }) : '') + T(50 + ind, y, txt, { s: 10.5, w: 1, c: bad ? '#a11' : '#1d2328' }) + (sub ? T(250, y, sub, { s: 9.5, c: bad ? '#a11' : '#55606a' }) : '') + (note ? T(250, y + 11, note, { s: 8.5, c: '#6b737a' }) : ''); y += note ? 26 : 17; };
    line(0, `5069-L320ER ${nm}`, st.fault ? `Major fault T03:C${st.fault.code}` : st.mode === 'RUN' ? 'Running' : st.mode, !!st.fault);
    line(12, n.mode === 'linear' ? `A1/A2 Ethernet (Linear), ${n.a1}` : `A1 Ethernet, ${n.a1}`, 'the line network');
    if (n.mode !== 'linear') line(12, `A2 Ethernet, ${n.a2}`, 'the machine network');
    for (const r of st.tree) line(28, `${r.id}  ${r.ip || ''}`, r.text, r.st !== 'run', [r.note || '', r.mf ? 'major fault on the controller if it is lost' : '', r.fs ? `outputs ${r.fs.toUpperCase()} if it is lost` : ''].filter(Boolean).join(' · '));
    if (!st.tree.length) line(28, 'No I/O modules on this machine\'s network', '', false);
    line(0, `HMI ${n.hmi && n.hmi.ip ? n.hmi.ip : ''} (not in the I/O tree)`, st.hmi ? 'talking to the controller' : 'Communication error', !st.hmi);
    if (!pw) o += R(W - 210, H - 36, 186, 22, '#1d2328dd') + T(W - 117, H - 20, 'PANEL DEAD: power off', { c: '#7cff9a', a: 'middle', s: 12, w: 1 });
    return o + '</svg>';
  }
  const devName = id => (id === 'hmi' ? 'HMI' : m.net.dev[id] && m.net.dev[id].drive ? `${id} (${m.net.dev[id].drive.load})` : id);
  function draw() {
    if (nview && hasNet(m)) return drawNet();
    if (sview && hasSafety(m)) return drawSafety();
    if (pview && hasPower(m)) return drawPower();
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
    o += R(160, 22, 80, 140, '#2a2f35') + T(200, 38, 'CompactLogix', { c: '#fff', a: 'middle', w: 1, s: 10 }) + T(200, 52, '5069-L320ER', { c: '#9fb3c4', a: 'middle', s: 9.5 });
    o += LED(176, 62, run, '#3dff6e') + T(186, 66, 'RUN', { c: '#ddd', s: 11 }) + LED(176, 82, pw && plc.hasForces && plc.hasForces(), '#ffb000') + T(186, 86, 'FORCE', { c: '#ddd', s: 11 });
    o += LED(176, 102, pw && plc.mode !== 'RUN', '#ff3a3a') + T(186, 106, 'PROG', { c: '#ddd', s: 11 }) + T(200, 150, pw ? plc.mode : 'no power', { c: '#9fb3c4', a: 'middle', s: 11 });
    const card = (x, w, title, list, isIn) => {
      let c = R(x, 22, w, 140, '#3a414a') + T(x + w / 2, 38, title, { c: '#fff', a: 'middle', w: 1, s: 12 });
      const rowH = Math.min(15, 104 / Math.max(1, list.length)), r = Math.max(2.5, Math.min(4, rowH / 2 - 2));
      list.forEach((a, i) => {
        const k = +a.split('/')[1], on = isIn ? inputSides(k).plc : outOn(k), y = 54 + i * rowH;
        c += TP(x + 9, y - 4, a, r) + LED(x + 22, y - 4, on, '#ffd23a') + T(x + 31, y, `Pt${String(k).padStart(2, '0')} ${(m.io[a] || {}).tag || ''}`, { c: '#e8eef3', s: Math.min(11, rowH - 2) });
      });
      c += isIn ? T(x + 18, 156, 'DC COM', { c: '#e8eef3', s: 10 }) + TP(x + 9, 152, 'COM') : T(x + 18, 156, 'VDC (+24V in)', { c: '#e8eef3', s: 10 }) + TP(x + 9, 152, 'VDC');
      return c;
    };
    o += card(248, 190, 'Slot 1  5069-IB16 in', ins, true) + card(446, 172, 'Slot 2  5069-OB16 out', outs, false);
    // Wire duct
    o += R(22, 172, W - 44, 18, '#8d959b') + [...Array(30)].map((_, i) => R(28 + i * 20, 174, 10, 14, '#7a8288', { rx: 1 })).join('');
    // Row 2: motor starter / analog / fuses
    if (m.id === 'c1') {
      const v1 = hasPower(m) ? PW().view(m)[0] : null, k1 = pw && (v1 ? v1.kin : s.contactor), tr = v1 ? v1.trip : s.ol && s.ol.tripped;
      o += `<g${ring('k1')}>${R(40, 200, 90, 88, '#d9dde0', { st: '#6b737a', d: 'k1' })}</g>` + T(85, 220, 'K1 contactor', { a: 'middle', w: 1, s: 12 });
      o += R(62, 230, 46, 22, k1 ? '#3dbb5e' : '#6b737a') + T(85, 246, k1 ? 'PULLED IN' : 'open', { c: '#fff', a: 'middle', s: 10, w: 1 }) + T(85, 276, 'coil: slot 2 Pt00', { a: 'middle', s: 10 });
      o += R(140, 200, 120, 88, '#d9dde0', { st: tr ? '#d42020' : '#6b737a', sw: tr ? 3 : 1.5 }) + T(200, 220, 'OL1 overload', { a: 'middle', w: 1, s: 12 });
      o += R(152, 230, 40, 22, tr ? '#ff7a1a' : '#3dbb5e') + T(172, 246, tr ? 'TRIP' : 'OK', { c: '#fff', a: 'middle', s: 10, w: 1 });
      o += `<circle cx="228" cy="246" r="20" fill="#2a6edb" stroke="#123" stroke-width="2" data-p="olreset" class="hot"/>` + T(228, 250, 'RESET', { c: '#fff', a: 'middle', s: 9, w: 1 });
      const heat = Math.min(1, Math.max(v1 ? v1.heat : 0, (s.ol ? s.ol.heat : 0) / 5));
      o += R(152, 262, 70, 8, '#bfc5ca', { rx: 2 }) + R(152, 262, 70 * heat, 8, heat > 0.6 ? '#ff5a1a' : '#f2a900', { rx: 2 }) + T(152, 282, 'heat', { s: 10 });
      o += T(280, 230, 'Motor M1 leaves through', { s: 11 }) + T(280, 246, 'K1 then OL1. If OL1 trips,', { s: 11 }) + T(280, 262, 'its aux contact opens and', { s: 11 }) + T(280, 278, 'OL_OK (slot 1 Pt03) goes to 0 V.', { s: 11 });
    } else if (m.kind === 'labeler') {
      const d = s.vfd, lcd = !pw ? '' : d.fault ? s.faultText() : `${d.hz.toFixed(1)} Hz  ${d.amps.toFixed(1)} A`;
      o += `<g${ring('vfd')}>${R(40, 200, 200, 92, '#2a2f35', { d: 'vfd' })}</g>` + T(140, 218, 'VFD1 drive', { c: '#fff', a: 'middle', w: 1 });
      o += R(56, 226, 168, 34, pw ? '#0b1a24' : '#1a1f24') + T(140, 249, lcd, { c: d.fault ? '#ff6b5a' : '#7dd3ff', a: 'middle', s: 14, w: 1 });
      o += T(56, 280, pw ? (d.fault ? 'FAULTED' : d.run ? (s.atSpeed() ? 'RUN  AT SPEED' : 'RUN  RAMPING') : 'READY') : '', { c: d.fault ? '#ff8a8a' : '#9fe6a0', s: 11, w: 1 });
      o += T(258, 222, 'The PLC tells the drive RUN (DI1)', { s: 11 }) + T(258, 238, 'and which preset (DI2). The drive', { s: 11 }) + T(258, 254, 'ramps the motor and reports back', { s: 11 }) + T(258, 270, 'on VFD_OK and AT_SPEED relays.', { s: 11 }) + T(258, 286, 'Keypad settings are on the right.', { s: 11, w: 1 });
    } else if (m.kind === 'wrapper') {
      const ok = s.guardOK();
      o += `<g${ring('ana')}>${R(40, 200, 130, 88, '#3a414a', { d: 'ana' })}</g>` + T(105, 220, 'Slot 3  5069-IF8', { c: '#fff', a: 'middle', w: 1, s: 12 }) + T(105, 246, 'Ch00 TUNNEL_TEMP_RAW', { c: '#e8eef3', a: 'middle', s: 10 }) + T(105, 270, pw ? (P.lx.ai(s)[0] || 0).toFixed(2) + ' mA' : '---', { c: '#ffb27d', a: 'middle', s: 14, w: 1 });
      o += R(186, 200, 120, 88, '#e9d23c', { st: '#6b5d12' }) + T(246, 220, 'SR1 safety relay', { a: 'middle', w: 1, s: 11 }) + LED(206, 244, pw && ok, '#3dff6e') + T(216, 248, 'K1/K2 closed', { s: 10 }) + LED(206, 266, pw && !ok, '#ff3a3a') + T(216, 270, 'guard open', { s: 10 });
      o += ['The safety relay cuts power to', 'the seal bar valve and the motors', 'when the guard opens, whatever', 'the PLC program does. GUARD_OK', 'tells the PLC.'].map((t, i) => T(316, 216 + i * 14, t, { s: 10.5 })).join('');
    } else if (m.id === 'c4') {
      o += `<g${ring('ana')}>${R(40, 200, 150, 88, '#3a414a', { d: 'ana' })}</g>` + T(115, 220, 'Slot 3  5069-IF8', { c: '#fff', a: 'middle', w: 1, s: 12 });
      o += T(115, 246, 'Ch00 TEMP_RAW, 4-20 mA', { c: '#e8eef3', a: 'middle', s: 10.5 }) + T(115, 268, pw ? (P.lx.ai(m.sim)[0] || 0).toFixed(2) + ' mA' : '---', { c: '#7cff9a', a: 'middle', s: 14, w: 1 });
      o += T(210, 230, 'The tank temperature sensor sends', { s: 11 }) + T(210, 246, '4 to 20 mA. Tap the card to measure.', { s: 11 });
    } else if (m.kind === 'utility') {
      // UCP-1: its IF8, one row per transmitter (tap a row to measure that loop), and the relays slot 2 drives
      const ach = Object.keys(m.io).filter(a => /^I:1\.\d+$/.test(a)), raw = pw ? P.lx.ai(s) : [], ma = pw && F && F.elecAI ? F.elecAI(m, raw) : raw;
      // (Part 5b) slot 4, the 5069-OF4, when TV-1xx's positioner is on it: its rows go under the IF8's
      const och = ach.length ? Object.keys(m.io).filter(a => /^O:1\.\d+$/.test(a)) : [], nr = ach.length + (och.length ? och.length + 1 : 0);
      if (ach.length) {
        const rh = Math.min(16, 64 / nr);
        o += R(40, 200, 200, 30 + rh * nr, '#3a414a') + T(140, 216, 'Slot 3  5069-IF8', { c: '#fff', a: 'middle', w: 1, s: 12 });
        if (och.length) {
          const PN = P.PANEL, ds = PN ? PN.devicesOf(m).filter(d => d.aout) : [], fs = Math.min(10, rh - 4);
          let y = 224 + ach.length * rh;
          o += T(140, y + rh - 4, 'Slot 4  5069-OF4', { c: '#fff', a: 'middle', w: 1, s: Math.min(12, rh - 3) }); y += rh;
          for (const a of och) {
            const ch = +a.split('.')[1], closed = ds.some(d => PN.aoOn(m, d) === ch) && !(s.flt && s.flt.tvWire), pct = pw && m.plc.AO ? +m.plc.AO[ch] || 0 : 0;
            o += R(46, y, 188, rh - 2, '#2a2f35', { d: 'aout:' + ch, rx: 2 }) + T(52, y + rh - 5, `Ch${String(ch).padStart(2, '0')} ${m.io[a].tag} out`, { c: '#e8eef3', s: fs });
            o += T(228, y + rh - 5, pw ? (closed ? PN.maOf(pct) : 0).toFixed(2) + ' mA' : '---', { c: closed || !pw ? '#7cff9a' : '#ff8a80', a: 'end', s: fs, w: 1 });
            y += rh;
          }
        }
        ach.forEach((a, i) => {
          const ch = +a.split('.')[1], y = 224 + i * rh, fs = Math.min(10, rh - 4);
          o += R(46, y, 188, rh - 2, '#2a2f35', { d: 'ana:' + ch, rx: 2 }) + T(52, y + rh - 5, `Ch${String(ch).padStart(2, '0')} ${m.io[a].tag}_RAW`, { c: '#e8eef3', s: fs });
          o += T(228, y + rh - 5, pw ? (+ma[ch] || 0).toFixed(2) + ' mA' : '---', { c: '#7cff9a', a: 'end', s: fs, w: 1 });
        });
      }
      const crs = ((m.util && m.util.pumps) || []).filter(p => p.start), x0 = ach.length ? 254 : 40;
      const say = (crs.length ? [`${crs.map(p => 'CR-' + p.n).join(', ')} on the rail here: slot 2 drives ${crs.length > 1 ? 'their' : 'its'} 24 V DC coil${crs.length > 1 ? 's' : ''}, and ${crs.length > 1 ? 'each' : 'its'} contact ${crs.some(p => p.vfd) ? 'switches the pump\'s Auto circuit or drive run input' : 'switches the pump starter\'s own 120 V Auto circuit'}.`] : ['Valve solenoids are wired straight to the output card.'])
        .concat(ach.length ? ['Tap a channel to measure its loop.'] : []).join(' ');
      const words = say.split(' '), lines = [''];
      for (const w of words) { if ((lines[lines.length - 1] + ' ' + w).trim().length > (ach.length ? 36 : 64)) lines.push(w); else lines[lines.length - 1] = (lines[lines.length - 1] + ' ' + w).trim(); }
      o += lines.slice(0, 6).map((t, i) => T(x0, 214 + i * 14, t, { s: 10.5 })).join('');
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
      ${hasPower(m) || hasSafety(m) || hasNet(m) ? `<div class="cv-tabs" role="group" aria-label="Which side of the panel"><button data-a="view:ctl" aria-pressed="${!pview && !sview && !nview}">24 V control</button>${hasSafety(m) ? `<button data-a="view:sf" aria-pressed="${sview}">Safety</button>` : ''}${hasPower(m) ? `<button data-a="view:pw" aria-pressed="${pview}">480 V power</button>` : ''}${hasNet(m) ? `<button data-a="view:net" aria-pressed="${nview}">Network</button>` : ''}</div>` : ''}
      <p class="small">${sh && P.shiftUI ? P.shiftUI.lotoLine(m) : (L && L.power === false ? 'Power is off.' : 'Door open, power on. Measuring is fine; hands off the wiring.')}</p>
      ${MT() ? MT().html(m) : ''}
      ${r ? `<div class="dmm"><div class="dmm-lcd">${esc(r.main)}</div><div class="dmm-t">${esc(r.title)}</div></div>
      ${r.rows.length ? `<table class="meter">${r.rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td><b>${esc(v)}</b></td></tr>`).join('')}</table>` : ''}
      ${r.note ? `<p class="small cv-note">${esc(XH(r.note))}</p>` : ''}` : ''}
      <h4>You look closely</h4><p>${esc(XH(nview && hasNet(m) ? netLook() : sview && hasSafety(m) ? safetyLook() : pview && hasPower(m) ? powerLook() : lookText(part)))}</p>`;
  }
  // The safety side at a glance: the controller's own status, the contactors, anything odd you can see
  function safetyLook() {
    const SF = SFm(), L = SF.layout(m), S = SF.st(m), st = SF.status(m), t = [`${L.ctl}: ${st.text}.`];
    t.push(L.glx ? 'The safety task checks the E-stop with DCS_ESTOP' + (L.curtain ? ', the light curtain with DCS_LC' : '') + ', and KS1 and KS2 with CROUT through their mirror contacts on In5 and In6.'
      : `SR1 is a ${L.model}. Its two inputs are checked channel against channel, and the KS1 and KS2 mirror contacts sit in series with RESET.`);
    if (S.cx['es:2']) t.push('Behind ES1, the 21-22 contact block hangs loose off its latch.');
    if (SF.welded(m, 0) && !S.coil[0]) t.push('KS1 stays pulled in with no voltage on its coil.');
    if (S.cx['lc:2']) t.push('The curtain cable is squashed flat where it runs under the guard fence.');
    return t.join(' ');
  }
  // The network at a glance: what the display scrolls, which links are dark, which modules are faulted
  function netLook() {
    const N = NT(), st = N.status(m), t = [];
    if (!powered()) return 'The panel is dead: no display, no link lights.';
    t.push(`The controller's display scrolls: ${st.display.join(' / ')}.`);
    const dark = st.ports.filter(q => !q.link).map(q => q.name).concat(st.sw ? st.sw.ports.filter(q => !q.link && q.id !== 'a2').map(q => devName(q.id) + '\'s port on the switch') : []);
    t.push(dark.length ? `No link light on ${dark.join(', ')}: nothing is plugged in there.` : 'Every link light flickers green.');
    const bad = st.tree.filter(r => r.st !== 'run');
    if (bad.length) t.push(`In the I/O tree, ${bad.map(r => `${r.id}: ${r.text}`).join('; ')}.`);
    if (!st.hmi) t.push('The HMI on the door says Communication error.');
    if (st.fault) t.push('The controller is in major fault: its outputs are off until you turn the key to PROG and back to RUN.');
    return t.join(' ');
  }
  // The 480 V side at a glance: nameplates against the overload dials, blown fuse flags, what is turning
  function powerLook() {
    const V = PW().view(m), pw = powered(), t = [];
    V.forEach(v => {
      const b = v.b;
      t.push(PW().nameplate(b));
      if (b.ol) t.push(`${b.ol} dial: ${v.dial < 1 ? v.dial.toFixed(2) : v.dial.toFixed(1)} A${v.trip ? ', tripped' : ''}.`);
      if (pw && v.blown.length) t.push(`The flag on ${v.blown.join(', ')} has popped out.`);
    });
    if (pw && PW().st(m).cx['fu:FU1']) t.push('The flag on FU1 has popped out.');
    if (pw && PW().st(m).cx['fu:FU2']) t.push('The flag on FU2 has popped out.');
    return t.join(' ');
  }
  // What you see at the terminals: a loose wire shows at the Apprentice level, is a vague doubt at Technician
  function lookText(part) {
    const md = WR ? WR.modes(m) : {}, lv = P.shiftUI ? P.shiftUI.level : 1, N = WR && WR.net(m);
    const loose = N && N.loops.find(l => l.d && !l.hmi && (md['scr:X' + l.d.term] || md['scr:' + l.d.addr] || md['w:' + l.d.line]) === 'open');
    if (loose && lv === 1) { const d = loose.d, where = md['scr:X' + d.term] ? `the X1-${d.term} screw` : md['scr:' + d.addr] ? `the ${d.addr} screw on the card` : `its terminals (the panel wire itself feels broken inside the insulation)`; return `Wire ${d.line} (${d.tag}) is loose under ${where}: it pulls out with a gentle tug.`; }
    if (loose && lv === 2 && !md['w:' + loose.d.line]) return 'Most screws look tight, but one wire on the strip or the cards does not look fully seated. You cannot tell which from here: measure.';
    const lk = hasLink(m) ? LK().cablesOf(m).filter(id => LK().pulled(m, id)) : [];
    if (lk.length) return `${lk.join(' and ')} ${lk.length > 1 ? 'hang' : 'hangs'} out of ${lk.length > 1 ? 'their' : 'its'} terminals: the handshake ${lk.length > 1 ? 'cables are' : 'cable is'} unplugged.`;
    return part && !loose ? part.look(m.sim, m) : 'All the terminal screws look tight.';
  }
  function sideActs() {
    const sh = P.shift && P.shift.active, b = [];
    const red = MT() ? MT().S(m).red : null, lpr = WR && red && !/^(pw|sf):/.test(String(red)) ? WR.loopAt(m, red) : null;
    if (P.prints) b.push(`<button data-a="prints">Open the prints${lpr ? ' at ' + esc(pt(lpr.d.addr)) : pview ? ' (power sheet)' : sview ? ' (safety sheet)' : nview && hasNet(m) ? ' (network sheet)' : ''}</button>`);
    if (nview && hasNet(m)) NT().cablesOf(m).forEach(id => { const out = NT().pulled(m, id); if (out || !sh) b.push(`<button data-a="net:${id}">${out ? 'Plug back in: ' : 'Pull out: '}${esc(NT().cableName(m, id))}</button>`); });
    if (!pview && !sview && !nview && hasLink(m)) LK().cablesOf(m).forEach(id => { const out = LK().pulled(m, id); if (out || !sh) b.push(`<button data-a="link:${id}">${out ? 'Plug back in: ' : 'Unplug: '}${esc(LK().cableName(m, id))}</button>`); });
    if (nview && hasNet(m) && m.plc.mode === 'FAULT') b.push('<button data-a="netclear">Key switch to PROG (clears the major fault)</button>');
    // (Part 7c) on a shift: the parts of your systems at this panel, to look at and work on (the handshake cable and the
    // READY relay; in the network view, the patch cables and the drives)
    const PT = sh && P.shiftUI && F && F.PARTS[m.id];
    if (PT) Object.keys(PT).filter(k => (nview ? /^(net|drv):/.test(k) : !pview && !sview && /^(hs|ready|pt):/.test(k))).forEach(k => b.push(`<button data-a="look:${esc(k)}">Look at: ${esc(PT[k].name)}</button>`));
    if (pview && hasPower(m)) PW().net(m).B.filter(x => x.ol).forEach(x => b.push(`<button data-a="olreset:${x.n}">Reset overload ${esc(x.ol)}</button>`));
    else if (m.id === 'c1') b.push('<button data-a="olreset:1">Reset overload OL1</button>');
    if (m.sim.vfd) {
      const p = m.sim.vfd.p, row = (k, name, v) => `<tr><td>${name}</td><td><button data-par="${k}" data-dir="-1" aria-label="Lower">−</button> <b>${v}</b> <button data-par="${k}" data-dir="1" aria-label="Raise">+</button></td></tr>`;
      b.unshift(`<div class="kp"><h4>VFD1 keypad</h4><table class="meter">${row('acc', 'P041 Accel time', p.acc.toFixed(1) + ' s')}${row('dec', 'P042 Decel time', p.dec.toFixed(1) + ' s')}${row('lo', 'A410 Preset 1 (slow)', p.lo + ' Hz')}${row('hi', 'A411 Preset 2 (fast)', p.hi + ' Hz')}</table>
        <button data-a="vfdreset">Keypad: reset fault</button><p class="help">Factory settings: accel 2.0 s, decel 2.0 s, presets 30 and 60 Hz.</p></div>`);
    }
    if (!sh && MT() && m.kind !== 'custom') b.push(`<button data-a="practice">${m.practice && !m.practice.done ? 'Give up: show me the fault' : 'Practice fault: break something'}</button>`);
    return `<div class="acts2">${b.join('')}</div>
      <p class="help">${nview && hasNet(m) ? 'Pull a cable and watch: after 100 ms with no answer the controller calls the connection lost (16#0203 Connection timed out). The display scrolls it, the I/O tree marks the module, and the HMI says Communication error if its own link went. Plug it back in and the controller asks again: the module is Running a few seconds later. A module set to fault the controller stops the whole machine until you turn the key to PROG and back to RUN. ' : sview && hasSafety(m) ? (SFm().layout(m).glx ? 'Black lead on 0V. The E-stop channels start at the test outputs T0 and T1 and come back on In0 and In1: 24 V going into a contact and 0 V coming out means it is open there. The OSSDs come from the curtain on their own (no test output).' : 'Black lead on 0V. Each E-stop or guard channel starts at a test pulse output (S11, S21) and comes back on an input (S12, S22, S32, S42): 24 V going into a contact and 0 V coming out means it is open there. RESET reaches S34 only through both mirror contacts.') + ' ' : pview && hasPower(m) ? 'Meter on V AC: measure phase to phase (L1-L2, L2-L3, L3-L1) down the branch, fuse by fuse, until one pair drops. Power off and locked out: Ω across fuses, contacts and windings. A clamp around one wire reads the current.' : 'Black lead on 0V, red lead on the point: 24 V means the signal got that far, 0 V means it did not. Follow it from the supply toward the PLC (or from the card toward the load) until it stops. Blue terminals are inputs, grey are outputs.'} ${sh ? 'Lock out before you touch any wire.' : 'In Free play nothing is broken unless you ask for a practice fault.'}</p>`;
  }

  function render() {
    if (!m) return;
    const on3 = want3 && can3() && ctlView();
    if (on3 && (!shown3 || for3 !== m.id + side3())) { const el = T3().show(ctx3(m)); if (el) { art3.appendChild(el); shown3 = true; for3 = m.id + side3(); } } else if (!on3 && shown3) { T3().hide(); shown3 = false; }
    art.hidden = shown3; art3.hidden = !shown3; to3.hidden = shown3 || !ctlView() || !can3();
    if (shown3) T3().sync(); else box.classList.remove('cv-wide');
    const a = shown3 ? lastArt : draw(), i = sideInfo(), c = sideActs();
    if (a !== lastArt) { art.innerHTML = a; lastArt = a; }
    if (i !== lastInfo) { info.innerHTML = i; lastInfo = i; }
    if (c !== lastActs) { acts.innerHTML = c; lastActs = c; }
  }

  // Pull a network cable out, or push it back in (in a shift you can only put back what is out)
  function netCable(id) {
    const N = NT(); if (!N || !hasNet(m)) return;
    const out = N.pulled(m, id);
    if (!out && P.shift && P.shift.active) return toast('Not on a shift: pulling cables is for Free play.', 'warn');
    N.pull(m, id, !out); P.sound && P.sound.play('click', m);
    toast(out ? `${m.short}: ${N.cableName(m, id)} is plugged back in. The link light comes on; give the connection a few seconds.` : `${m.short}: you pulled ${N.cableName(m, id)}. Watch the display, the I/O tree and the HMI.`, out ? 'ok' : 'warn');
  }
  // (step 6 Part 6a) unplug a handshake cable at this panel, or plug it back (in a shift you can only put back what is out)
  function linkCable(id) {
    const K = LK(); if (!K || !hasLink(m)) return;
    const out = K.pulled(m, id), inc = m.hsIn && m.hsIn.id === id, L = inc ? m.hsIn : m.hsOut;
    if (!out && P.shift && P.shift.active) return toast('Not on a shift: unplugging cables is for Free play.', 'warn');
    K.pull(m, id, !out); P.sound && P.sound.play('click', m);
    const U = 'The ' + lc(inc ? m.short : L.uName);
    toast(out ? `${id} is plugged back in. ${U}'s DS_READY follows the ${lc(L.dName)}'s READY again, and it feeds with no new START: a handshake is not a stop.`
      : `You unplugged ${id}. ${U}'s DS_READY goes off, so it stops feeding the ${lc(L.dName)}: a broken handshake fails safe.`, out ? 'ok' : 'warn');
  }
  function olReset(n) {
    const s = m.sim;
    if (hasPower(m)) {
      P.sound && P.sound.play('click', m);
      const r = PW().resetOL(m, n || 1);
      return toast(r.ok ? `${r.text} Press START to run again.` : r.text, r.ok ? 'ok' : /hot/.test(r.text) ? 'warn' : undefined);
    }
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
    if (p.startsWith('net:')) { netCable(p.slice(4)); render(); return; }
    if (p.startsWith('olreset')) olReset(+p.split(':')[1] || 1); else probe = p;
    render();
  });
  box.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || !m) return;
    if (b.dataset.x !== undefined) return close();
    if (b.dataset.a === 'view3d') return set3(true);
    if (MT() && MT().handle(m, b)) return render();
    if (b.dataset.a === 'practice' && MT()) MT().practice(m);
    if (b.dataset.a && b.dataset.a.startsWith('olreset')) olReset(+b.dataset.a.split(':')[1] || 1);
    if (b.dataset.a === 'view:ctl' || b.dataset.a === 'view:pw' || b.dataset.a === 'view:sf' || b.dataset.a === 'view:net') { pview = b.dataset.a === 'view:pw'; sview = b.dataset.a === 'view:sf'; nview = b.dataset.a === 'view:net'; probe = null; }
    if (b.dataset.a && b.dataset.a.startsWith('net:')) netCable(b.dataset.a.slice(4));
    if (b.dataset.a && b.dataset.a.startsWith('link:')) linkCable(b.dataset.a.slice(5));
    if (b.dataset.a && b.dataset.a.startsWith('look:') && P.shiftUI) { const who = m, k = b.dataset.a.slice(5); close(); P.shiftUI.inspect(who, k); return; }
    if (b.dataset.a === 'netclear' && NT() && NT().clearFault(m)) { toast(`${m.short}: key switch to PROG, the major fault is cleared. Outputs stay off: switch to RUN when the connections are back.`, 'ok'); if (G.status) G.status(); }
    if (b.dataset.a === 'vfdreset' && m.sim.vfd) { if (!m.sim.vfd.fault) toast('VFD1 has no fault to reset.'); else { m.sim.resetDrive(); P.sound && P.sound.play('click', m); } }
    if (b.dataset.par && m.sim.vfd) {
      const p = m.sim.vfd.p, k = b.dataset.par, dir = +b.dataset.dir;
      if (k === 'acc' || k === 'dec') { const L = [0.2, 0.5, 1, 1.5, 2, 3, 5, 8]; let i = L.findIndex(x => x >= p[k] - 1e-9); if (i < 0) i = L.length - 1; p[k] = L[Math.max(0, Math.min(L.length - 1, i + dir))]; }
      else p[k] = Math.max(10, Math.min(60, p[k] + dir * 5));
    }
    if (b.dataset.a === 'prints' && P.prints) {
      const mm = m, red = MT() ? MT().S(mm).red : null, lp = WR && red && !/^(pw|sf):/.test(String(red)) ? WR.loopAt(mm, red) : null;
      const at = red && /^(pw|sf):/.test(String(red)) ? red : lp ? lp.d.addr : pview ? 'pw:' : sview ? 'sf:' : nview && hasNet(mm) ? 'net:' : probe && /^(ana|aout:\d)$/.test(probe) ? probe : null;
      close(); return P.prints.open(mm, at);
    }
    render();
  });

  let last = 0;
  (function loop(now) { if (m && now - last > 250) { last = now; render(); } requestAnimationFrame(loop); })(0);

  P.cabinet = { open, close, in3d: () => shown3, set3d: set3, isOpen: () => !!m, which: () => (m ? m.id : null) };
})(window);
