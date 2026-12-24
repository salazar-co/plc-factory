/* PLC Factory - HMI screens. One central HMI in the control room (plant overview and alarms),
 * and one HMI on each machine (status, counters, I/O lamps, alarms, soft buttons).
 */
(function (root) {
  'use strict';
  const P = root.PLCF;
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const G = () => P.game;
  const el = document.createElement('div'); el.id = 'hmi'; el.hidden = true; document.body.appendChild(el);
  let view = null, fromCentral = false, timer = null;

  // Classify a machine for the HMI
  const MOTOR = /motor|conveyor|contactor|vfd|drive|agitator|pump|tunnel/i;
  // The safety status in a few words for the HMI
  const SF_WORDS = { 'NO 24 V': 'No 24 V', 'E-STOP': 'E-stop', 'GUARD OPEN': 'Guard open', CURTAIN: 'Curtain broken', 'SAFETY FAULT': 'Safety fault', 'TEST E-STOP': 'Test the E-stop',
    'TEST CURTAIN': 'Test the curtain', 'E-STOP CIRCUIT': 'E-stop circuit open', 'CURTAIN CIRCUIT': 'Curtain circuit open', 'SR1 IN1': 'Safety circuit open', 'SR1 IN2': 'Safety circuit open', RESET: 'Needs RESET' };
  const sfOf = m => (P.safety && P.safety.has(m) ? P.safety.status(m) : null);
  // (step 6 Part 4f) UCP-1, the utilities panel, is not on the line: Start line / Stop line don't press anything on it.
  // (Part 6c) Once it is on your network the central HMI shows it in its own tile after the line, over the line network
  const onLine = m => m.kind !== 'utility';
  const utilOn = m => m.kind === 'utility' && !!(m.net || (m.util && m.util.site)); // UCP-1 on your network (or in a ready-made plant): the central HMI reaches it
  function state(m) {
    const s = m.sim, plc = m.plc;
    if (!m.loto.power) return { k: 'off', t: m.loto.lock ? 'Locked out' : 'Power off' };
    if (plc.mode === 'FAULT') return { k: 'fault', t: 'PLC faulted' };
    if (plc.mode !== 'RUN') return { k: 'prog', t: 'PLC in PROG' };
    if (!onLine(m)) { const n = (s.active || []).length; return n ? { k: 'fault', t: n > 1 ? n + ' alarms' : 'Alarm' } : m.util && m.util.site ? { k: 'run', t: 'Watching' } : plc.out().some(Boolean) ? { k: 'run', t: 'Running' } : { k: 'idle', t: 'Standing by' }; }
    const call = P.shift && P.shift.calls && P.shift.calls.find(c => c.state === 'open' && c.f.cell === m.id);
    const red = s.lights && s.lights.length > 1 && s.lights[s.lights.length - 1];
    if (call) return { k: 'fault', t: 'Breakdown' };
    const sf = sfOf(m);
    if (sf && !sf.ok) return { k: sf.short === 'RESET' ? 'wait' : 'fault', t: SF_WORDS[sf.short] || 'Safety circuit open' };
    if (red) return { k: 'fault', t: 'Faulted' };
    if (s.jam) return { k: 'fault', t: 'Jammed' };
    if (m.st === 'wrapper' && s.out[2] && !s.v && s.temp < 150 && plc.B[0]) return { k: 'wait', t: 'Heating up' };
    const out = plc.out(), io = m.io;
    const ls = s.lineState ? s.lineState() : null;
    if (ls && (out[0] || m.st === 'erector')) return { k: 'wait', t: ls === 'blocked' ? 'Blocked' : 'Starved' };
    const run = Object.keys(io).some(a => /^O:0\//.test(a) && MOTOR.test(io[a].desc + ' ' + io[a].tag) && out[+a.split('/')[1]]);
    return run ? { k: 'run', t: 'Running' } : { k: 'idle', t: 'Stopped' };
  }
  const alarms = () => (G().alarms || []);
  // (step 6 Part 4e) your network: does this screen reach the machine's controller? The machine's own HMI over its
  // machine network, the central HMI over the line network
  const NT = () => P.NET;
  const linkOk = (m, central) => !m || !m.net || !NT() || (central ? NT().tileOk(m) : NT().hmiOk(m));
  function noComms(m, central) {
    const n = m.net, to = central ? (n.line && n.line.net && n.line.net.hmi && n.line.net.hmi.to[m.st]) || n.a1 : n.hmi.to;
    return `<div class="hm-comm"><b>${central ? 'No comms' : 'Communication error'}</b><p>${central ? 'The central HMI' : 'This HMI'} can't reach ${esc(m.short)}'s controller at ${esc(to || '?')}. What it showed last is gone: nothing here is live until the link is back.</p>
      <p class="hm-note">Check the cables between ${central ? 'the central HMI, the line switch in NC-1 and the controller\'s A1 port' : 'this HMI, the machine switch and the controller\'s A2 port'}: the panel's Network tab shows each link.</p></div>`;
  }
  const time = t => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  function open(m) {
    fromCentral = !m; view = m || null;
    if (document.pointerLockElement) document.exitPointerLock();
    G().clearKeys();
    el.hidden = false; document.body.classList.add('hmiopen');
    frame(); live();
    clearInterval(timer); timer = setInterval(live, 400);
  }
  function close() { el.hidden = true; document.body.classList.remove('hmiopen'); clearInterval(timer); timer = null; }
  const isOpen = () => !el.hidden;

  function frame() {
    const plant = P.plant ? P.plant.current() : { name: 'Plant' };
    if (!view) {
      el.innerHTML = `<div class="hm-bar"><b>HMI</b><span>${esc(G().FAC && G().save.factory ? G().save.factory.name : plant.name)}: plant overview</span><span class="sp"></span>${G().LINE ? '<button id="hm-lstart">Start line</button><button id="hm-lstop">Stop line</button>' : ''}${accOk() ? (G().accept.run() ? '<button id="hm-accx">Stop the acceptance run</button>' : '<button id="hm-acc">Acceptance run</button>') : ''}<button id="hm-ack">Acknowledge all</button><button id="hm-close" class="primary">Close</button></div>
        <div class="hm-body"><div id="hm-live"></div></div>`;
    } else if (!onLine(view)) {
      // UCP-1's screen: no START or STOP (the filler's run signal starts the utilities), RESET clears a latched trip
      const m = view;
      el.innerHTML = `<div class="hm-bar"><b>HMI</b><span>${esc(m.name)}</span><span class="sp"></span>${fromCentral ? '<button id="hm-back">← Plant overview</button>' : ''}<button id="hm-close" class="primary">Close</button></div>
        <div class="hm-body"><div id="hm-live"></div>
        <div class="hm-soft"><button class="hm-reset" data-soft="reset">RESET</button>
          <span class="sp"></span><button id="hm-ackm">Acknowledge</button><button id="hm-term">Terminal</button><button id="hm-panel">Control panel</button><button id="hm-prints">Prints</button></div>
        <p class="hm-note">${m.util && m.util.site ? "UCP-1 has no START or STOP: it is always watching, and the compressors run themselves on their own pressure settings. RESET clears the low-air alarm once the air is back." : `UCP-1 has no START or STOP: the filler's run signal (CR-F1) starts the utilities. RESET clears a latched trip (failed to start, dry run, valve fault) once its cause is gone. A pump's Hand-Off-Auto switch is at its starter.`}</p></div>`;
    } else {
      const m = view;
      el.innerHTML = `<div class="hm-bar"><b>HMI</b><span>${esc(m.name)}</span><span class="sp"></span>${fromCentral ? '<button id="hm-back">← Plant overview</button>' : ''}<button id="hm-close" class="primary">Close</button></div>
        <div class="hm-body"><div id="hm-live"></div>
        <div class="hm-soft"><button class="hm-start" data-soft="start">START</button><button class="hm-stop" data-soft="stop">STOP</button><button class="hm-reset" data-soft="reset">RESET</button>
          <span class="sp"></span><button id="hm-ackm">Acknowledge</button><button id="hm-term">Terminal</button><button id="hm-panel">Control panel</button><button id="hm-prints">Prints</button>${fromCentral ? '<button id="hm-walk">Walk there</button>' : ''}</div>
        <p class="hm-note">START and STOP here press the same inputs as the pushbuttons at the machine.${P.safety && P.safety.has(m) ? ' The safety circuit can only be reset with the blue RESET at the machine, where you can see nobody is inside.' : ' So does RESET.'}</p></div>`;
    }
    bind();
  }

  function live() {
    if (!isOpen()) return;
    const box = $('#hm-live'); if (!box) return;
    let html;
    if (!view) {
      // (Part 6c) the bar's acceptance run button follows the run (it ends by itself after a shift)
      const ab = !!$('#hm-accx'), ar = !!(accOk() && G().accept.run());
      if (ab !== ar && ($('#hm-acc') || ab)) { frame(); return live(); }
      const M = G().MACHINES.filter(onLine), U = G().MACHINES.filter(utilOn);
      const off = new Set(G().MACHINES.filter(m => !onLine(m) && !(utilOn(m) && linkOk(m, true))).map(m => m.id)), A = alarms().filter(a => !off.has(a.m));
      html = `<div class="hm-line">${M.map((m, i) => { const ok = linkOk(m, true), st = ok ? state(m) : { k: 'comms', t: 'No comms' }, rows = ok ? G().readout(m).slice(0, 3) : [['Link', 'No comms']], n = A.filter(a => a.m === m.id && !a.ack).length;
        return `${i ? '<span class="hm-arrow">→</span>' : ''}<button class="hm-tile ${st.k}" data-mach="${m.id}"><span class="hm-st">${st.t}</span><b>${esc(m.short)}</b><small>${esc(m.name.replace(/^[^:]*:\s*/, ''))}</small>
          <dl>${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>${n ? `<span class="hm-badge">${n} alarm${n > 1 ? 's' : ''}</span>` : ''}</button>`; }).join('')}</div>
        ${U.map(m => utilTile(m, A)).join('')}${noUtil()}${accPanel()}${oeePanel()}<h3>Alarms</h3>${alarmTable(A)}`;
    } else if (!linkOk(view, fromCentral)) {
      html = noComms(view, fromCentral);
    } else if (!onLine(view) && P.UTIL) {
      const m = view, st = state(m), io = m.io, plc = m.plc, out = plc.out(), act = m.loto.power && plc.mode === 'RUN' ? (m.sim.active || []) : [];
      const lamp = a => { const n = +a.split('/')[1]; return a[0] === 'O' ? !!out[n] : !!plc.I[n]; };
      const ins = Object.keys(io).filter(a => /^I:0\//.test(a)).sort((a, b) => +a.split('/')[1] - +b.split('/')[1]), outs = Object.keys(io).filter(a => /^O:0\//.test(a)).sort((a, b) => +a.split('/')[1] - +b.split('/')[1]);
      const grp = ([t, rows]) => `<div><h3>${esc(t)}</h3><dl class="hm-ro">${rows.map(([k, v, c]) => `<dt>${esc(k)}</dt><dd class="${c || ''}">${esc(v)}</dd>`).join('')}</dl></div>`;
      html = `<div class="hm-mach"><div class="hm-stbig ${st.k}">${st.t}</div>${act.map(a => `<p class="hm-sf bad">${esc(a.text)}</p>`).join('')}
        <div class="hm-cols">${(plc.mode === 'RUN' ? P.UTIL.hmiRows(m) : [['Controller', [['Mode', plc.mode === 'FAULT' ? 'Faulted' : 'PROG: nothing runs in Auto', 'bad']]]]).map(grp).join('')}
        <div><h3>Inputs</h3>${ins.map(a => `<p class="hm-lamp ${lamp(a) ? 'on' : ''}"><i></i>${esc(io[a].tag)} <small>${a}</small></p>`).join('')}</div>
        <div><h3>Outputs</h3>${outs.map(a => `<p class="hm-lamp ${lamp(a) ? 'on' : ''}"><i></i>${esc(io[a].tag)} <small>${a}</small></p>`).join('')}</div></div>
        ${ticFace(m)}<h3>Alarm history</h3>${alarmTable(alarms().filter(a => a.m === m.id))}</div>`;
    } else {
      const m = view, st = state(m), io = m.io, plc = m.plc, out = plc.out();
      const lamp = a => { const n = +a.split('/')[1]; return a[0] === 'O' ? !!out[n] : !!plc.I[n]; };
      const ins = Object.keys(io).filter(a => /^I:0\//.test(a)).sort(), outs = Object.keys(io).filter(a => /^O:0\//.test(a)).sort();
      const sf = sfOf(m);
      html = `<div class="hm-mach"><div class="hm-stbig ${st.k}">${st.t}</div>${sf && m.loto.power ? `<p class="hm-sf ${sf.ok ? 'ok' : 'bad'}"><b>Safety (${esc(P.safety.layout(m).ctl)}):</b> ${esc(sf.text)}.</p>` : ''}
        <div class="hm-cols"><div><h3>Status</h3><dl class="hm-ro">${G().readout(m).concat(drives(m)).map(([k, v, c]) => `<dt>${esc(k)}</dt><dd class="${c || ''}">${esc(v)}</dd>`).join('')}</dl></div>
        <div><h3>Inputs</h3>${ins.map(a => `<p class="hm-lamp ${lamp(a) ? 'on' : ''}"><i></i>${esc(io[a].tag)} <small>${a}</small></p>`).join('')}</div>
        <div><h3>Outputs</h3>${outs.map(a => `<p class="hm-lamp ${lamp(a) ? 'on' : ''}"><i></i>${esc(io[a].tag)} <small>${a}</small></p>`).join('')}</div></div>
        ${trend(m)}<h3>Alarms</h3>${alarmTable(alarms().filter(a => a.m === m.id))}</div>`;
    }
    if (html !== box._last) { box.innerHTML = html; box._last = html; }
  }
  // (step 6 Part 5b) TIC-1xx's faceplate on UCP-1's HMI: the loop's numbers, then its last 4 minutes: the drink against
  // its setpoint and QA's band, and what the PID writes against where the valve is
  const TIC_C = { pv: '#338ced', cv: '#e76624', pos: '#00a888' };
  function ticFace(m) {
    const t = m.util && m.util.tic, U = P.UTIL; if (!t || !U) return '';
    const plc = m.plc, s = m.sim, on = m.loto.power && plc.mode === 'RUN', run = on && !!plc.I[+m.util.filler.split('/')[1]];
    const pid = ((plc.program && plc.program.rungs) || []).map(r => r.out).find(o => o && o.op === 'PID' && o.addr === t.cv) || null;
    const pv = on ? +plc.word(t.pv) : NaN, cv = on && plc.AO ? +plc.AO[+t.cv.split('.')[1]] || 0 : 0, pos = s.tvPos === undefined ? NaN : s.tvPos * 100;
    const sp = pid ? +pid.pre || 0 : U.TIC.sp, f1 = v => (Number.isFinite(v) ? v.toFixed(1) : '---'), tv = t.tv.replace('-', ''), tt = t.tt.replace('-', '');
    const rows = [[`PV: ${t.tt}`, f1(pv) + ' °C', !on ? '' : pv > U.TIC.hi || pv < U.TIC.lo ? 'bad' : Math.abs(pv - sp) > 0.5 ? 'warm' : 'ok'], ['SP', pid ? f1(sp) + ' °C' : 'No PID'],
      [`Output: ${tv}`, `${f1(cv)} % (${on ? (4 + 0.16 * cv).toFixed(1) : '0.0'} mA)`], [`${t.tv} valve`, Number.isFinite(pos) ? Math.round(pos) + ' % open' : '---'],
      ['Mode', !on ? 'Off: PLC not running' : !pid ? `No PID writes ${tv}` : run ? 'Auto' : 'Off: the filler is stopped', !on || !pid ? 'bad' : run ? 'ok' : ''],
      ['Tuning', pid ? `Kp ${+pid.kp || 0}, Ki ${+pid.ki || 0} /s, E = ${pid.ca ? 'PV − SP' : 'SP − PV'}` : '---']];
    return `<h3>${esc(t.name)}: the drink's temperature loop</h3><div class="hm-tic"><dl class="hm-ro">${rows.map(([k, v, c]) => `<dt>${esc(k)}</dt><dd class="${c || ''}">${esc(v)}</dd>`).join('')}</dl>
      <div>${ticCharts(s.ticHist || [], sp, U.TIC, t)}</div></div>
      <p class="hm-note">Tune ${esc(t.name)} in UCP-1's terminal (the PID rung), with ${esc(tt)} and ${esc(tv)} on the live trend. QA's spec is ${U.TIC.lo} to ${U.TIC.hi} °C at the filler.</p>`;
  }
  function ticCharts(h, sp, Q, t) {
    const W = 600, H = 92, L = 34, R = 8, T = 8, n = 240, x = i => (L + (W - L - R) * (n - 1 - (h.length - 1 - i)) / (n - 1)).toFixed(1);
    const line = (vals, y, col) => { const pts = vals.map((v, i) => (Number.isFinite(v) ? `${x(i)},${y(v)}` : null)).filter(Boolean); return pts.length > 1 ? `<polyline points="${pts.join(' ')}" fill="none" stroke="${col}" stroke-width="2" stroke-linejoin="round"/>` : ''; };
    const pvs = h.map(r => r[0]).filter(Number.isFinite), hi = Math.max(8, Math.ceil(Math.max(sp + 2, ...pvs, 0) / 2) * 2), y1 = v => (T + (H - T) * (1 - Math.max(0, Math.min(hi, v)) / hi)).toFixed(1);
    const ticks = []; for (let v = 0; v <= hi; v += hi > 12 ? 4 : 2) ticks.push(v);
    const grid = (vs, y, unit) => vs.map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#26323c" stroke-width="1"/><text x="${L - 5}" y="${+y(v) + 4}" text-anchor="end" fill="#9fb8cc" font-size="11">${v}${unit}</text>`).join('');
    const xl = `<text x="${L}" y="${H + 14}" fill="#9fb8cc" font-size="11">4 min ago</text><text x="${W - R}" y="${H + 14}" text-anchor="end" fill="#9fb8cc" font-size="11">now</text>`;
    const c1 = `<svg class="hm-tic-tr" viewBox="0 0 ${W} ${H + 18}" role="img" aria-label="${esc(t.tt)} over the last 4 minutes against the setpoint">
      <rect x="${L}" y="${y1(Q.hi)}" width="${W - L - R}" height="${(+y1(Q.lo) - +y1(Q.hi)).toFixed(1)}" fill="#6fe39a" fill-opacity="0.08"/>${grid(ticks, y1, '°')}
      <line x1="${L}" x2="${W - R}" y1="${y1(sp)}" y2="${y1(sp)}" stroke="#c9d6e0" stroke-width="1.5" stroke-dasharray="6 4"/><text x="${W - R - 4}" y="${+y1(sp) - 5}" text-anchor="end" fill="#c9d6e0" font-size="11">SP ${sp.toFixed(1)} °C</text>
      ${line(h.map(r => r[0]), y1, TIC_C.pv)}${xl}</svg>`;
    const y2 = v => (T + (H - T) * (1 - Math.max(0, Math.min(100, v)) / 100)).toFixed(1);
    const c2 = `<svg class="hm-tic-tr" viewBox="0 0 ${W} ${H + 18}" role="img" aria-label="What ${esc(t.name)} writes to ${esc(t.tv)} and where the valve is, over the last 4 minutes">${grid([0, 50, 100], y2, '%')}
      ${line(h.map(r => r[1]), y2, TIC_C.cv)}${line(h.map(r => r[2]), y2, TIC_C.pos)}${xl}</svg>`;
    const key = (c, txt) => `<span class="hm-key"><i style="background:${c}"></i>${esc(txt)}</span>`;
    return `<p class="hm-keys">${key(TIC_C.pv, t.tt + ' drink, °C')}<span class="hm-key"><i class="sp"></i>Setpoint</span><span class="hm-key"><i class="band"></i>QA's ${Q.lo}-${Q.hi} °C</span></p>${c1}
      <p class="hm-keys">${key(TIC_C.cv, 'Output, what ' + t.name + ' writes')}${key(TIC_C.pos, t.tv + ' valve position')}</p>${c2}`;
  }
  el.addEventListener('click', e => { const b = e.target.closest('[data-mach]'); if (b) { view = G().byId(b.dataset.mach); frame(); live(); } });
  // Recipe / changeover (bottling: one bottle size at a time)
  function recipePanel(L) {
    const MOD = G().MOD; if (!MOD || !MOD.changeover) return '';
    const sz = L.size || 1000;
    return `<h3>Recipe</h3><div class="hm-recipe">Bottle size: <button data-size="1000" class="${sz === 1000 ? 'primary' : ''}">1 litre</button><button data-size="500" class="${sz === 500 ? 'primary' : ''}">500 ml</button>
      <small>Changeover: stop the unscrambler and let the line run empty first. The filler's SIZE_1L input follows this choice.</small></div>`;
  }
  el.addEventListener('click', e => { const b = e.target.closest('[data-size]'); const L = G().LINE; if (b && L && G().MOD && G().MOD.changeover) { G().MOD.changeover(L, +b.dataset.size); G().toast('Recipe changed to ' + (+b.dataset.size === 1000 ? '1 litre' : '500 ml') + ' bottles.', 'ok'); const bx = $('#hm-live'); if (bx) bx._last = null; live(); } });
  // Trend of the unit's key value over the last 4 minutes (water plant)
  function trend(m) {
    const MOD = G().MOD, d = m.sim.trend; if (!MOD || !MOD.TREND_LABEL || !d || d.length < 2) return '';
    const [name, unit, lo, hi] = MOD.TREND_LABEL[m.st], W = 600, H = 120, n = 240;
    const pts = d.map((v, i) => `${(W - (d.length - 1 - i) * W / n).toFixed(1)},${(H - (Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo) * H).toFixed(1)}`).join(' ');
    const grid = [0.25, 0.5, 0.75].map(f => `<line x1="0" x2="${W}" y1="${H * f}" y2="${H * f}" stroke="#33414d"/>`).join('');
    return `<h3>Trend: ${esc(name)} (${esc(unit)}), last 4 minutes</h3><svg class="hm-trend" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${grid}<polyline points="${pts}" fill="none" stroke="#ffd23f" stroke-width="2"/></svg>
      <p class="hm-note">Top of the chart ${hi} ${esc(unit)}, bottom ${lo}. Now ${(+d[d.length - 1]).toFixed(2)} ${esc(unit)}.</p>`;
  }
  // (step 6 Part 6c) UCP-1's tile, after the line: what its own screen leads with, over the line network
  function utilTile(m, A) {
    const ok = linkOk(m, true), st = ok ? state(m) : { k: 'comms', t: 'No comms' }, n = ok ? A.filter(a => a.m === m.id && !a.ack).length : 0;
    const rows = ok && P.UTIL && m.plc.mode === 'RUN' ? P.UTIL.hmiRows(m).reduce((a, g) => a.concat(g[1]), []).slice(0, 3) : [['Link', ok ? 'PLC not in RUN' : 'No comms']];
    return `<div class="hm-line hm-util"><button class="hm-tile ${st.k}" data-mach="${m.id}"><span class="hm-st">${st.t}</span><b>${esc(m.short)}</b><small>Utilities</small>
      <dl>${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>${n ? `<span class="hm-badge">${n} alarm${n > 1 ? 's' : ''}</span>` : ''}</button></div>`;
  }
  function noUtil() {
    const u = G().MACHINES.find(m => m.kind === 'utility' && !m.net);
    return u && G().FAC ? `<p class="hm-note">${esc(u.short)} is not on your network, so this HMI can't show it: its alarms show only on its own door. Network it puts its A1 on the line switch.</p>` : '';
  }
  // (step 6 Part 6c) The acceptance run: the clock and the numbers so far while it runs, then its report
  const accOk = () => !!(G().FAC && G().LINE && G().accept && P.ACCEPT && G().save.factory && !G().SHIFT);
  function accPanel() {
    if (!accOk()) return '';
    const A = P.ACCEPT, R = G().accept.run(), f = G().save.factory, pc = A.pct;
    if (R) {
      const n = A.now(R), stop = R.cur ? R.cur.now : '';
      return `<h3>Acceptance run</h3><div class="hm-oee hm-acc"><div><small>Time</small><b>${A.mmss(n.t)} / ${A.mmss(n.T)}</b></div><div><small>Filled</small><b>${n.filled}</b></div><div><small>Target pace</small><b>${Math.floor(n.pace)}</b></div>
        <div><small>Availability</small><b>${pc(n.a)}</b></div><div><small>Performance</small><b>${pc(n.p)}</b></div><div><small>Quality</small><b>${pc(n.q)}</b></div><div><small>OEE so far</small><b class="${n.oee >= A.PASS ? 'ok' : 'bad'}">${pc(n.oee)}</b></div></div>
        <p class="hm-note">${stop ? `<b>The ${A.keyName(R.kt)} is standing:</b> ${esc(stop)}. ` : ''}Counted at the ${A.keyName(R.kt)}, the key machine. A stop of ${A.STOP_S} s or more is lost time (availability); shorter waits and a slow line show in performance; bad bottles in quality. OEE ${pc(A.PASS)} passes.</p>`;
    }
    const L = G().accept.last(), a = L ? L.res : f.accept;
    if (!a) return `<h3>Acceptance run</h3><p class="hm-note">Before your factory goes into production it runs one shift (${A.mmss(P.FACTORY ? P.FACTORY.SHIFT_S : 900)}) at your target of ${f.rate} a shift, counted at the ${A.keyOf(f)} and scored on OEE: availability x performance x quality. ${pc(A.PASS)} passes. Start it with Acceptance run above.</p>`;
    // what is still temporary now (the job board), not when the run ended
    const left = f.prod ? [] : A.blockers(f);
    return `<h3>Acceptance run: ${a.pass ? 'passed' : 'failed'}</h3><ul class="hm-rep">${A.lines(a).map(t => `<li>${esc(t)}</li>`).join('')}</ul>
      <p class="hm-note ${f.prod ? 'ok' : ''}">${f.prod ? 'Your factory is in production.' : a.pass ? (left.length ? `Not in production yet: still temporary: ${left.map(esc).join('; ')}.` : 'Not in production: the line changed since this run. Run it again.') : 'Fix what held it up, then run it again.'}</p>
      <p class="hm-note">The acceptance run counts bottles at the ${A.keyName(a.kt)}. Line performance below counts good cases at the palletizer, so it trails by the time a bottle takes to get down the line.</p>`;
  }
  // Line performance (plants with a linked line)
  function oeePanel() {
    const L = G().LINE; if (!L) return '';
    const LB = L.opts.labels || {}, o = L.oee(), st = L.stats, mins = Math.floor(o.run / 60), secs = Math.floor(o.run % 60);
    return `<h3>Line performance</h3><div class="hm-oee"><div><small>OEE</small><b>${Math.round(o.oee * 100)}%</b></div><div><small>Run time</small><b>${mins}:${String(secs).padStart(2, '0')}</b></div>
      ${LB.good ? `<div><small>${esc(LB.good)}</small><b>${o.good}</b></div><div><small>${esc(LB.ideal)}</small><b>${Math.floor(o.ideal)}</b></div></div><p class="hm-note">${esc(LB.note)}</p>` : `
      <div><small>Good ${esc(LB.items || 'cases')}</small><b>${st.good}</b></div><div><small>Target pace</small><b>${Math.floor(o.ideal)}</b></div><div><small>Full ${esc(LB.units || 'pallets')}</small><b>${st.pallets}</b></div>
      <div><small>Rejected / bad</small><b>${st.rejected} / ${st.bad}</b></div><div><small>Crushed / dropped</small><b>${st.crushed || 0} / ${st.dropped}</b></div></div>
      ${recipePanel(L)}<p class="hm-note">OEE here is good ${esc(LB.items || 'cases')} against the ideal pace of one ${esc(LB.item || 'case')} every ${L.opts.ideal || (P.PACK ? P.PACK.K.IDEAL_S : 7)} s since the line first started. Starved and blocked machines, jams and rejects all pull it down.</p>`}`;
  }
  // Start the line from the end back to the start, so each machine sees the next one ready
  function lineCmd(a) {
    const all = G().MACHINES.filter(onLine).reverse(), M = all.filter(m => linkOk(m, true)), lost = all.filter(m => !linkOk(m, true));
    M.forEach((m, i) => setTimeout(() => { G().press(m.id, a, true); setTimeout(() => G().press(m.id, a, false), 250); }, i * 120));
    if (lost.length) G().toast(`${a === 'start' ? 'Start' : 'Stop'} line: no comms with ${lost.map(m => m.short).reverse().join(', ')}, so ${lost.length > 1 ? 'they' : 'it'} didn't get the command.`, 'warn');
  }
  // Your drives' status over the network (step 6 Part 4e): Hz and amps, or stale with no connection
  function drives(m) {
    if (!m.net || !NT()) return [];
    return Object.keys(m.net.dev).filter(id => m.net.dev[id].drive).map(id => { const d = NT().driveInfo(m, id); return d ? [id + ' (' + m.net.dev[id].drive.load + ')', d.text.replace(/^\w+: /, ''), d.ok ? '' : 'bad'] : null; }).filter(Boolean);
  }
  function alarmTable(A) {
    if (!A.length) return '<p class="hm-none">No alarms.</p>';
    return `<table class="hm-al"><tr><th>Time</th><th>Machine</th><th>Alarm</th></tr>${A.slice(-14).reverse().map(a => `<tr class="${a.ack ? 'ack' : 'new'}"><td>${time(a.t)}</td><td>${esc(a.short)}</td><td>${esc(a.text)}</td></tr>`).join('')}</table>`;
  }

  function bind() {
    $('#hm-close').onclick = close;
    const back = $('#hm-back'); if (back) back.onclick = () => { view = null; frame(); live(); };
    const ls = $('#hm-lstart'); if (ls) ls.onclick = () => lineCmd('start');
    const lp = $('#hm-lstop'); if (lp) lp.onclick = () => lineCmd('stop');
    const ack = $('#hm-ack'); if (ack) ack.onclick = () => { alarms().forEach(a => a.ack = true); live(); };
    // (Part 6c) the acceptance run starts the line itself (from the end back, as Start line does)
    const ac = $('#hm-acc'); if (ac) ac.onclick = () => { if (G().accept.start()) lineCmd('start'); frame(); live(); };
    const ax = $('#hm-accx'); if (ax) ax.onclick = () => { G().accept.abort(); frame(); live(); };
    if (!view) return;
    const m = view;
    el.querySelectorAll('[data-soft]').forEach(b => b.onclick = () => {
      const a = b.dataset.soft;
      // A safety reset is hardwired at the machine (SR1 S34, or GLX1 In4): the HMI cannot do it, by design
      if (!linkOk(m, fromCentral)) return G().toast(`${m.short}: ${fromCentral ? 'no comms' : 'communication error'}, so the button does nothing. The HMI can't reach the controller.`, 'warn');
      if (a === 'reset' && P.safety && P.safety.has(m)) return G().toast(`${m.short}: the HMI cannot reset the safety circuit. Walk to the machine and press the blue RESET there, where you can see that nobody is inside.`, 'warn');
      G().press(m.id, a, true); setTimeout(() => G().press(m.id, a, false), 300);
    });
    $('#hm-ackm').onclick = () => { alarms().filter(a => a.m === m.id).forEach(a => a.ack = true); live(); };
    $('#hm-term').onclick = () => { close(); G().openTerm(m); };
    $('#hm-panel').onclick = () => { close(); P.cabinet && P.cabinet.open(m); };
    $('#hm-prints').onclick = () => P.prints && P.prints.open(m);
    const w = $('#hm-walk'); if (w) w.onclick = () => {
      close(); G().setMode('walk');
      const sc = G().scene, back = Math.abs(m.rot || 0) > 3; if (sc) Object.assign(sc.player, back ? { x: m.origin[0] - 0.5, z: m.origin[1] - 3.6, yaw: Math.PI, pitch: -0.12 } : { x: m.origin[0] + 0.5, z: m.origin[1] + 3.6, yaw: 0, pitch: -0.12 });
    };
  }

  P.hmi = { open, close, isOpen, state };
})(typeof window !== 'undefined' ? window : globalThis);
