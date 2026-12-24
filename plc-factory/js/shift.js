/* PLC Factory - shifts: breakdown calls, downtime clock, lockout/tagout, inspecting parts, score.
 * Also the inspect and lockout panels, which work in Free play too (without faults or scoring). */
(function (root) {
  'use strict';
  const P = root.PLCF, G = P.game, F = P.faults, PR = P.profiles, WR = P.wiring;
  // Fault texts use the internal ids: calls and hints are shown in program terms (tags), what you see and measure as card points
  const XL = (t, m) => (P.lx ? P.lx.text(t, m && m.io) : t), XH = (t, m) => (P.lx ? P.lx.text(t, m && m.io, { hw: true }) : t);
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const $ = s => document.querySelector(s);
  const toast = G.toast;
  const prof = PR.current() || { name: 'You', diff: 'technician' };
  const DIFF = prof.diff, LEVEL = { apprentice: 1, technician: 2, engineer: 3 }[DIFF] || 2;
  const AIR_CELLS = { c2: true, c3: true, c5: true, c6: true };
  const hasAirLoto = m => m.kind === 'station' ? (m.air !== undefined ? m.air : m.st !== 'palletizer') : !!AIR_CELLS[m.id];
  // Plant levels bring their own breakdowns and their own idea of "running again"
  const MOD = G.MOD || null, PACKED = !!MOD;
  // (Step 6 Part 7a) your factory: the breakdowns of the machines you built (BOTTLE.factoryFaults)
  // (Part 7b) and of your utilities, on UCP-1 (its call is about the whole line: it runs again when the line makes good cases)
  const UT = P.UTIL, UF = G.PLANT === 'factory' && UT && UT.faults ? G.MACHINES.filter(m => m.kind === 'utility').flatMap(m => UT.faults(m)) : [];
  // (Part 7c) and the systems you built on the line: handshake cables and READY relays, network patch cables and drives, the machines' air
  // A ready-made plant (site.js): the compressors and the header's transmitter, a machine's air, a feeder at MSB-1
  const ST = P.SITE && P.SITE.cur ? P.SITE : null;
  const SYSF = G.PLANT === 'factory' ? [P.LINK, P.NET, P.AIR].flatMap(X => (X && X.faults ? X.faults(G.MACHINES) : [])) : ST ? ST.faults(G.MACHINES) : [];
  const FL = G.PLANT === 'factory' && MOD && MOD.factoryFaults ? MOD.factoryFaults(G.MACHINES).concat(UF, SYSF) : PACKED ? MOD.FAULTS.concat(SYSF) : F.FAULTS;
  const LINEWIDE = m => m.kind === 'station' || m.kind === 'utility';
  const CNT = m => LINEWIDE(m) ? MOD.counters(m) : F.counters(m);
  const RUNOK = (m, b) => LINEWIDE(m) ? MOD.runningOK(m, b) : F.runningOK(m, b);
  // (Part 7b) a lockout point of its own (a pump's starter disconnect, a compressor's), or the machine's main disconnect
  // or its feeder breaker at MSB-1 (F1 ...)
  const isFeed = pt => !!ST && /^F\d+$/.test(pt || '');
  const lotoOf = (m, pt) => (isFeed(pt) ? ST.breakerPt(pt) : pt && UT && UT.lotoPt ? UT.lotoPt(m, pt) : m.loto);
  const ptOfPart = part => { const x = /^(pump|comp|feed):(.+)$/.exec(part || ''); return x ? x[2] : undefined; };
  const isPump = (m, pt) => !!(m.util && m.util.pumps.some(p => p.id === pt));
  const ptName = (m, pt) => (isFeed(pt) ? `MSB-1 ${pt} breaker` : isPump(m, pt) ? `${pt} starter disconnect` : `${pt} disconnect`);
  const AGAIN = (m, b) => CNT(m).bad > b.bad;
  const fmt = s => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

  // ---------- Panels (inspect a part, lockout at the disconnect) ----------
  const panel = document.createElement('div'); panel.id = 'inspect'; panel.hidden = true; panel.setAttribute('role', 'dialog');
  document.body.appendChild(panel);
  let view = null; // { kind: 'part'|'loto', m, part }
  function openPanel(v) {
    view = v; panel.hidden = false; panel.innerHTML = '';
    if (document.pointerLockElement) document.exitPointerLock();
    G.clearKeys(); render();
  }
  function close() { view = null; panel.hidden = true; panel.innerHTML = ''; }

  function lotoLine(m, pt) {
    const L = lotoOf(m, pt), air = !pt && hasAirLoto(m), F0 = L.fd, D = L.own || L;
    if (F0 && !F0.on && !D.lock) return F0.lock ? `<span class="lk ok">Locked out at MSB-1 F${F0.n} by ${esc(F0.who)}${air ? (L.dumped ? ', air dumped' : ', <b>air NOT dumped</b>') : ''}${L.tried ? ', try-out done' : ''}</span>` : `<span class="lk warn">Its feeder F${F0.n} at MSB-1 is off, but no lock on it</span>`;
    return L.lock ? `<span class="lk ok">Locked out by ${esc(L.who)}${air ? (L.dumped ? ', air dumped' : ', <b>air NOT dumped</b>') : ''}${L.tried ? ', try-out done' : ''}</span>`
      : L.power ? '<span class="lk bad">Live: not locked out</span>' : '<span class="lk warn">Power off, but no lock on it</span>';
  }

  // A ready-made plant: the feeder at MSB-1 that brings this disconnect its 480 V, the other place to lock it out
  const feederLine = L => (L.fd ? `<p class="help">Fed from MSB-1 F${L.fd.n} (${L.fd.amps} A), ${L.fd.on ? 'ON' : L.fd.lock ? `OFF and locked by ${esc(L.fd.who)}` : 'OFF, no lock on it'}. You can lock it out there too: the switchboard is on the back wall.</p>` : '');
  let lastActs = '', lastInfo = '';
  function render() {
    if (!view) return;
    const { info, acts } = build();
    if (!panel.firstChild) { panel.innerHTML = '<div class="ip-info"></div><div class="ip-acts"></div>'; lastActs = lastInfo = ''; }
    if (info !== lastInfo) { panel.querySelector('.ip-info').innerHTML = info; lastInfo = info; }
    if (acts !== lastActs) { panel.querySelector('.ip-acts').innerHTML = acts; lastActs = acts; }
  }
  function build() {
    const m = view.m;
    if (view.kind === 'loto' && view.pt) {
      // (Part 7b) a pump's or a compressor's own disconnect: the try-out is its own switch
      const pt = view.pt, L = lotoOf(m, pt), D = L.own || L, pump = isPump(m, pt), x = pump ? null : m.line && m.line.air && m.line.air.read(pt);
      const rt = pump && m.sim.pipe ? m.sim.pipe() : null, runs = pump ? !!(rt && rt.motor[pt]) : !!(x && ['load', 'unload', 'run'].includes(x.state));
      const step = (done, txt) => `<li class="${done ? 'y' : ''}">${done ? '✓' : '○'} ${txt}</li>`;
      return { info: `<div class="ih2"><b>${esc(ptName(m, pt))}</b><button class="x" data-x aria-label="Close">✕</button></div>
        <p>${lotoLine(m, pt)}</p>
        <ol class="loto">
          ${step(!runs || !L.power, pump ? `Stop it: its Hand-Off-Auto switch to OFF (UCP-1 trips it if the filler asks for it).` : 'Stop it: its switch to OFF.')}
          ${step(!D.power, 'Turn the disconnect OFF.')}
          ${step(L.lock, 'Put your own lock and tag on the handle.')}
          ${step(L.tried, pump ? 'Try-out: turn its switch to HAND and check it doesn\'t start.' : 'Try-out: switch it to AUTO and check it doesn\'t start.')}
        </ol>`, acts: `
        <div class="acts2">
          ${D.lock ? `<button class="primary" data-loto="unlock">Remove my lock and tag</button>`
            : D.power ? `<button class="primary" data-loto="off">Turn OFF</button>`
            : `<button class="primary" data-loto="lock">Put my lock and tag on</button><button data-loto="on">Turn back ON</button>`}
        </div>
        <p class="help">${pump ? `The pump's 480 V comes from MSB-1 through this starter: UCP-1's own disconnect only takes away its control power, so it is no lockout for the pump.` : 'Its 480 V comes from MSB-1 to this disconnect.'} Only the person who put a lock on takes it off.</p>${feederLine(L)}` };
    }
    if (view.kind === 'loto') {
      const L = m.loto, D = L.own || L, air = hasAirLoto(m);
      const step = (done, txt) => `<li class="${done ? 'y' : ''}">${done ? '✓' : '○'} ${txt}</li>`;
      return { info: `<div class="ih2"><b>${esc(m.short)} main disconnect</b><button class="x" data-x aria-label="Close">✕</button></div>
        <p>${lotoLine(m)}</p>
        <ol class="loto">
          ${step(!m.plc.out().slice(0, 9).some(Boolean) || !L.power, 'Stop the machine (STOP button).')}
          ${step(!D.power, 'Turn the main disconnect OFF.')}
          ${air ? step(L.dumped, 'Open the air dump valve next to it, to vent the air.') : ''}
          ${step(L.lock, 'Put your own lock and tag on the handle.')}
          ${step(L.tried, 'Try-out: press START and check nothing moves.')}
        </ol>`, acts: `
        <div class="acts2">
          ${D.lock ? `<button class="primary" data-loto="unlock">Remove my lock and tag</button>`
            : D.power ? `<button class="primary" data-loto="off">Turn OFF</button>`
            : `<button class="primary" data-loto="lock">Put my lock and tag on</button><button data-loto="on">Turn back ON</button>`}
        </div>
        <p class="help">Only the person who put a lock on takes it off. When the work is done: remove your lock, close the air dump valve, turn the power on, then restart with START.</p>${feederLine(L)}` };
    }
    const part = F.PARTS[m.id][view.part], s = m.sim;
    const sh = SH.active;
    return { info: `<div class="ih2"><b>${esc(part.name)}</b> <small>${esc(m.short)}</small><button class="x" data-x aria-label="Close">✕</button></div>
      <h4>You look closely</h4><p>${esc(XH(part.look(s, m), m))}</p>
      <h4>Meter</h4><table class="meter">${part.meter(s, m).map(([k, v]) => `<tr><td>${esc(XH(k, m))}</td><td><b>${esc(XH(v, m))}</b></td></tr>`).join('')}</table>
      ${sh ? `<h4>Work on it</h4><p class="small">${/^(tt|pt):/.test(view.part) ? 'No lockout needed: an instrument on its 24 V loop.' : /^tv:/.test(view.part) ? 'No lockout needed: shut the positioner\'s instrument air valve while you change its tube.' : `${ptOfPart(view.part) ? esc(ptName(m, ptOfPart(view.part))) + ': ' : ''}${lotoLine(m, ptOfPart(view.part))}`}</p>` : ''}`,
      acts: (part.ops ? `<div class="acts2">${part.ops.map(([id, label]) => `<button data-op="${id}">${esc(label)}</button>`).join('')}</div>` : '') + (sh && part.actions.length ? `<div class="acts2">${part.actions.map(([id, label]) => `<button data-fix="${id}">${esc(label)}</button>`).join('')}</div>`
        : sh ? '' : '<p class="help">In Free play nothing is broken. On a shift, this is where you repair parts.</p>') };
  }
  panel.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || !view) return;
    if (b.dataset.x !== undefined) return close();
    const m = view.m, L = view.kind === 'loto' ? lotoOf(m, view.pt) : m.loto;
    if (b.dataset.loto && P.sound) P.sound.play(/lock/.test(b.dataset.loto) ? 'lock' : 'clunk', m);
    if (b.dataset.loto && view.pt) {
      // (Part 7b) a pump's or a compressor's own disconnect
      const pt = view.pt, nm = ptName(m, pt), k = b.dataset.loto;
      if (k === 'off') { L.power = false; toast(`${nm} OFF.`); }
      if (k === 'on') { L.power = true; L.tried = false; toast(`${nm} ON. ${L.fd && !L.fd.on ? `Its feeder F${L.fd.n} at MSB-1 is still OFF. ` : ''}${isPump(m, pt) ? `If UCP-1 tripped ${pt} while it was off, RESET on UCP-1's HMI.` : `If its controller shut it down, its switch goes OFF and back to AUTO.`}`); }
      if (k === 'lock') { L.lock = true; L.who = prof.name; L.tried = false; toast(`${nm}: your lock and a tag saying "${prof.name}, do not operate" are on it.`, 'ok'); }
      if (k === 'unlock') { L.lock = false; L.tried = false; toast(`${nm}: your lock is off. The disconnect is still OFF.`); }
      render(); return;
    }
    if (b.dataset.loto === 'off') { L.power = false; toast(m.short + ': main disconnect OFF.'); }
    if (b.dataset.loto === 'on') { L.power = true; L.tried = false; toast(m.short + ': main disconnect ON. ' + (L.fd && !L.fd.on ? `Its feeder F${L.fd.n} at MSB-1 is still OFF: no power yet.` : m.kind === 'utility' ? 'Its controller starts by itself.' : P.safety && P.safety.has(m) ? (P.safety.layout(m).glx ? 'The safety controller has just started: test the E-stop, press the blue RESET, then START.' : 'Press the blue RESET, then START.') : 'Press START to run.')); if (SH.active && L.dumped) note(m, 'air', 'You turned the power on with the air still dumped.'); }
    if (b.dataset.loto === 'lock') { L.lock = true; L.who = prof.name; L.tried = false; toast(`${m.short}: your lock and a tag saying "${prof.name}, do not operate" are on the disconnect.`, 'ok'); }
    if (b.dataset.loto === 'unlock') { L.lock = false; L.tried = false; toast(m.short + ': your lock is off. The disconnect is still OFF.'); }
    if (b.dataset.fix) doFix(m, view.part, b.dataset.fix);
    if (b.dataset.op && view.kind === 'part') { const op = (F.PARTS[m.id][view.part].ops || []).find(o => o[0] === b.dataset.op); if (op && !(op[3] && op[3].loto && SH.active && !work(m))) { op[2](m); toast(m.short + ': ' + op[1].replace(/ \(.*\)$/, '') + '.', 'ok'); } }
    render();
  });

  // ---------- Shift ----------
  const SH = { active: G.SHIFT, t: 0, len: 15 * 60, calls: [], score: 0, incidents: [], penalties: [], over: false, started: false, pool: FL.map(f => f.id), newSkills: [] };
  SH.skills0 = P.SKILLS && G.save ? P.SKILLS.provenIds(G.save) : null; // (Part 7d) to tell what this shift proved first // pool: the hand-written breakdowns this plant can call
  P.shift = SH;
  const COUNTS = { 1: 2, 2: 3 + (Math.random() < 0.5 ? 1 : 0), 3: 5 };
  // What the line makes, for the operators' words ("cannot see the bottles")
  function itemsOf(m) { const LB = m.line && m.line.opts && m.line.opts.labels; return LB && LB.items ? { items: LB.items } : { items: { packaging: 'cases', bottling: 'bottles' }[G.PLANT] || 'boxes' }; }
  function plan() {
    // (Part 7c) the breakdowns in your systems come one of each kind a shift at most (a handshake cable, a READY relay, a
    // patch cable, a drive's bearing, a machine's air): there are two for every link, and they would crowd out the rest
    const sysKind = f => (SYSF.includes(f) ? f.id.replace(/^[a-z]+\d+-/, '').replace(/-.*$/, '') : null), seen = {};
    const pool = FL.filter(f => f.level <= LEVEL).sort(() => Math.random() - 0.5).filter(f => { const k = sysKind(f); if (!k) return true; if (seen[k]) return false; seen[k] = true; return true; });
    // About half the calls are faults in a machine's wiring: the 24 V side (a loose screw, a dead sensor, a burnt coil...)
    // or the 480 V side (a blown fuse, a burnt contact, a broken motor cable, an overload dial set too low...)
    const cells = new Set(FL.map(f => f.cell)), PW = P.power;
    const circ = WR ? G.MACHINES.filter(m => cells.has(m.id)).flatMap(m => WR.circuitFaults(m, itemsOf(m)).concat(PW ? PW.faults(m, itemsOf(m)) : []).filter(f => f.level <= LEVEL)).sort(() => Math.random() - 0.5) : [];
    // Safety circuit breakdowns (an E-stop contact block, a welded safety contactor, a broken OSSD wire, a cheated guard
    // switch): now and then one of the calls is one of these
    const SF = P.safety, sfl = SF ? G.MACHINES.filter(m => cells.has(m.id) && SF.has(m)).flatMap(m => SF.faults(m)).filter(f => f.level <= LEVEL).sort(() => Math.random() - 0.5) : [];
    if (sfl.length && Math.random() < 0.6) pool.splice(Math.floor(Math.random() * Math.min(3, pool.length + 1)), 0, sfl[0]);
    const n = Math.min(COUNTS[LEVEL], pool.length + circ.length), chosen = [];
    let nc = Math.min(circ.length, Math.max(1, Math.round(n / 2)));
    // Spread cells out: avoid the same cell twice in a row where possible
    while (chosen.length < n && (pool.length || circ.length)) {
      const from = nc > 0 && (Math.random() < 0.5 || !pool.length) ? circ : pool;
      if (from === circ) nc--;
      const i = from.findIndex(f => !chosen.length || f.cell !== chosen[chosen.length - 1].cell);
      chosen.push(from.splice(i < 0 ? 0 : i, 1)[0]);
      if (!pool.length && !nc && chosen.length < n) nc = 1; // ran out of hand-written calls
    }
    const first = 40, last = SH.len - 200, gap = n > 1 ? (last - first) / (n - 1) : 0;
    chosen.forEach((f, i) => {
      let at = first + i * gap + (Math.random() - 0.5) * gap * 0.3;
      if (LEVEL === 3 && i === 2) at = SH.calls[1].at + 15; // two at once
      SH.calls.push({ n: i + 1, f, at: Math.max(25, at), state: 'pending', down: 0, wrong: 0, hint: false });
    });
    // The mixer program edit only makes sense once; keep the list in time order
    SH.calls.sort((a, b) => a.at - b.at).forEach((c, i) => c.n = i + 1);
  }

  function penalty(pts, why, incident) {
    SH.score -= pts;
    if (incident) SH.incidents.push(why); else SH.penalties.push(why);
    P.sound && P.sound.play('bad');
    toast((incident ? 'INCIDENT: ' : '') + why + (pts ? ` (−${pts} points)` : ''), 'warn');
  }
  const noted = {};
  function note(m, key, msg) { if (noted[m.id + key]) return; noted[m.id + key] = 1; toast(msg, 'warn'); }

  // Lockout check before hands go in. Returns false when the work is blocked.
  function work(m, pt) {
    const L = lotoOf(m, pt), air = !pt && hasAirLoto(m), safe = L.lock && (!air || L.dumped);
    // (Part 7d) the open call on this machine remembers live work or a skipped try-out: then it doesn't prove lockout/tagout
    const oc = SH.calls.find(c => c.state === 'open' && c.f.cell === m.id);
    if (!safe) {
      if (oc) oc.unsafe = true;
      const what = !L.lock ? (pt ? `Lock it out at the ${ptName(m, pt)} first` : 'Lock out the main disconnect first') : 'Dump the air first (air dump valve)';
      if (LEVEL === 1) { toast(`${what}. Hands go into a machine only when it is locked out: OFF, air dumped, your lock on, then try START.`, 'warn'); return false; }
      if (LEVEL === 2) { penalty(100, `${m.short}: you tried to work on a live machine. ${what}.`); return false; }
      penalty(300, `${m.short}: hands in a machine that was not locked out.`, true); return false;
    }
    if (!L.tried) {
      if (oc) oc.noTry = true;
      if (LEVEL === 1) toast('Tip: after locking out, press START once to prove nothing moves (the try-out). Real techs never skip it.', 'warn');
      else if (LEVEL === 2) penalty(50, `${m.short}: you skipped the try-out.`);
      else penalty(150, `${m.short}: no try-out before starting work.`, true);
      L.tried = true; // only counted once per lockout
    }
    if (oc) oc.locked = true;
    return true;
  }
  function wasted(m, what) {
    const open = SH.calls.find(c => c.state === 'open' && c.f.cell === m.id);
    if (open) open.wrong++;
    if (LEVEL === 1) toast(`Nothing changed. ${what ? what[0].toUpperCase() + what.slice(1) + ' was' : 'That part was'} fine. Look and measure before you replace things.`);
    else { penalty(75, `${m.short}: ${what || 'that part'} was fine, and the replacement cost money and time.`); if (open && LEVEL === 3) open.extra = (open.extra || 0) + 60; }
  }
  // How to get a machine going after the power was off: the safety circuit needs its RESET (and GuardLogix an E-stop test)
  function restartWords(m) {
    const SF = P.safety;
    if (!SF || !SF.has(m)) return 'and restart the machine';
    return SF.layout(m).glx ? 'then test the E-stop (press it, pull it out), press the blue RESET and START' : 'then press the blue RESET and START';
  }
  function doFix(m, part, action) {
    const call = SH.calls.find(c => c.state === 'open' && c.f.cell === m.id && c.f.fix.part === part && (c.f.fix.action === action || (c.f.fix.alt || []).includes(action)));
    // (Part 7b) a pump's or a compressor's parts lock out at its own disconnect; a transmitter or a positioner needs none
    const pt = call ? call.f.loto : ptOfPart(part), needLoto = call ? !call.f.noLockout : !/^(tt|tv|pt):/.test(part);
    if (needLoto && !work(m, pt)) return;
    if (call) {
      call.f.repair(m);
      repaired(call, m);
      toast(call.f.after ? `${pt || m.short}: done. ${XH(call.f.repairNote || '', m)} Now ${call.f.noLockout ? '' : 'remove your lock, '}${call.f.after}.`
        : `${m.short}: done. ${XH(call.f.repairNote || '', m)} Now remove your lock, restore power and air, ${restartWords(m)}.`, 'ok');
    } else wasted(m);
  }
  // A repair at a point of the circuit (from the meter): lockout first; mending something that was fine costs you.
  function circuitFix(m, id, label) {
    if (!work(m)) return;
    const res = WR.repair(m, id);
    if (P.sound) P.sound.play('click', m);
    if (res.none) { wasted(m, (label || 'that part').replace(/^(Replace|Re-terminate and tighten|Tighten|Reseat) /, '').replace(/^the /, 'the ')); return; }
    toast(`${m.short}: you fixed ${res.fixed.join(', ')}.${/fuse/.test(id) && WR.anyFault(m) ? ' If something is still shorted, it will blow again when the power comes back.' : ''}`, 'ok');
    const call = SH.calls.find(c => c.state === 'open' && c.f.cell === m.id);
    if (call && call.f.fixed && call.f.fixed(m)) { repaired(call, m); toast(`${m.short}: that looks fixed. Remove your lock, restore power and air, ${restartWords(m)}.`, 'ok'); }
  }
  // Meter hints cost points at the Technician level
  function charge(pts, why) { if (SH.active && SH.started && !SH.over) penalty(pts, why); }
  function repaired(call, m) {
    call.state = 'repaired'; call.base = CNT(m);
    if (call.f.fix.program) { m.save.plcProg = P.clone(m.plc.program); }
  }

  function inject(call) {
    const m = G.byId(call.f.cell);
    call.f.inject(m);
    if (call.f.fix.program) {
      m.save.draft = P.clone(m.plc.program); m.save.plcProg = P.clone(m.plc.program);
      if (G.active() === m) { P.configure(m.io, m.save.draft.tags); G.editor.load(m.save.draft); }
    }
    call.state = 'injected'; call.injT = SH.t;
  }
  function announce(call) {
    call.state = 'open'; call.openT = SH.t;
    toast(`Radio, call ${call.n}: ${XL(call.f.call, G.byId(call.f.cell))}`, 'warn'); P.sound && P.sound.play('radio');
    renderHud(true);
  }
  function closeCall(call, m) {
    call.state = 'closed'; call.closeT = SH.t; P.sound && P.sound.play('ok');
    const down = call.down + (call.extra || 0);
    let pts = Math.max(100, 500 - Math.round(down));
    if (!call.wrong) pts += 100;
    if (call.hint) pts -= 50;
    SH.score += pts;
    // (Part 7d) your skills: the breakdown's skill, and lockout/tagout when it was done locked out with a try-out
    if (P.SKILLS && G.save) {
      const nw = P.SKILLS.fixed(G.save, call.f, { where: m.short, what: XL(call.f.title, m), plant: G.PLANT, level: LEVEL, hint: !!call.hint, clean: !call.f.noLockout && call.locked && !call.unsafe && !call.noTry });
      SH.newSkills.push(...nw); G.persist();
    }
    toast(`Call ${call.n} closed: ${m.short} is running again. Downtime ${fmt(down)}. +${pts} points.`, 'ok');
    if (m.plc.hasForces()) {
      if (LEVEL === 2) penalty(50, `${m.short}: you left a force on when you closed the call. Clear forces before you hand a machine back.`);
      if (LEVEL === 3) penalty(200, `${m.short}: machine handed back with I/O still forced.`, true);
    }
    renderHud(true);
  }

  // Operator: starts every cell at the beginning of the shift, and the mixer for each batch.
  function operator(dt) {
    for (const m of G.MACHINES) {
      const s = m.sim, busy = SH.calls.some(c => c.f.cell === m.id && c.state !== 'pending' && c.state !== 'closed');
      if (SH.t < 4) {
        if (m.id === 'c3') s.resetHeld = SH.t > 1 && SH.t < 1.3;
        s.startHeld = SH.t > 2 && SH.t < 2.3;
      } else if (SH.t < 4.1) { s.startHeld = false; if (m.id === 'c3') s.resetHeld = false; }
      // Plant operators keep the consumables topped up (and in your factory empty the checkweigher's reject bins when they
      // are nearly full, unless a breakdown call is open on it: then that is the tech's job)
      if (m.st === 'checkw' && !busy && !s.doorT && P.BOTTLE && Math.max(s.binN || 0, s.binN2 || 0) >= P.BOTTLE.CW.BIN - 2) s.doorT = 4;
      if (m.kind === 'station') { const d = P.PACK.DEFS[m.st], r = d && d.refill; if (r) { if (s[r[0]] < r[1] * 0.05) s[r[0]] = r[1]; } else { if (s.blanks < 10) s.blanks = 120; if (s.tape < 5) s.tape = 100; if (s.labels < 20) s.labels = 300; } }
      if (m.id === 'c4' && SH.t > 6 && !busy && m.loto.power) {
        const idle = !m.plc.out().slice(0, 4).some(Boolean);
        m.opT = (m.opT || 0) + dt;
        if (idle && m.opT > 4) { s.startHeld = true; m.opT = 0; m.opPress = 0.3; }
        if (m.opPress !== undefined) { m.opPress -= dt; if (m.opPress <= 0) { s.startHeld = false; m.opPress = undefined; } }
      }
    }
  }

  function tick(dt) {
    if (!SH.active || !SH.started || SH.over || P.paused) return;
    SH.t += dt;
    operator(dt);
    for (const c of SH.calls) {
      const m = G.byId(c.f.cell);
      if (c.state === 'pending' && SH.t >= c.at) {
        if (SH.calls.some(o => o !== c && o.f.cell === c.f.cell && (o.state === 'open' || o.state === 'injected' || o.state === 'repaired'))) c.at += 30;
        else inject(c);
      }
      // (Part 7b) a breakdown that takes a while to show (the drink warming, a compressor heating up) is called when it does
      if (c.state === 'injected' && SH.t - c.injT > 10 && (!c.f.ready || c.f.ready(m) || SH.t - c.injT > 240)) announce(c);
      if (c.state === 'open' || c.state === 'repaired') c.down += dt;
      if (c.state === 'open' && c.f.fixed && c.f.fixed(m)) { repaired(c, m); toast(`${m.short}: that looks fixed. Restart the machine and check it runs.`, 'ok'); }
      // Product already spoiled before the fix (a half-mixed batch, a box in flight) should not keep the call open forever
      if (c.state === 'repaired' && AGAIN(m, c.base)) c.base = CNT(m);
      const LP = c.f.loto ? lotoOf(m, c.f.loto) : m.loto;
      if (c.state === 'repaired' && m.loto.power && !m.loto.lock && LP.power && !LP.lock && (!c.f.healthy || c.f.healthy(m)) && RUNOK(m, c.base)) closeCall(c, m);
    }
    if (SH.t >= SH.len) endShift();
  }

  // ---------- HUD ----------
  const hud = document.createElement('div'); hud.className = 'hud shifthud'; hud.hidden = !SH.active;
  document.querySelector('.stage').appendChild(hud);
  let hudOpen = !matchMedia('(max-height: 520px)').matches, lastHud = '';
  function renderHud(force) {
    if (!SH.active) return;
    const open = SH.calls.filter(c => c.state === 'open' || c.state === 'repaired');
    const done = SH.calls.filter(c => c.state === 'closed').length;
    const html = `<div class="sh-top" data-tog><b>Shift ${fmt(SH.len - SH.t)}</b><span>Score ${SH.score}</span><span>Calls ${done}/${SH.calls.length}</span>${open.length ? `<span class="sh-alert">${open.length} down</span>` : '<span class="sh-ok">All running</span>'}</div>
      ${hudOpen ? open.map(c => `<div class="sh-call ${c.state}"><b>Call ${c.n} · ${G.byId(c.f.cell).short}</b> <span class="dt">${fmt(c.down + (c.extra || 0))} down</span>
        <p>${esc(XL(c.f.call, G.byId(c.f.cell)))}</p>${c.state === 'repaired' ? '<p class="small ok">Repaired. Restore power and restart; the call closes once it runs well.</p>' : ''}
        ${LEVEL === 1 || c.hint ? `<p class="small hint">${esc(XH(c.f.hint, G.byId(c.f.cell)))}</p>` : LEVEL === 2 ? `<button data-hint="${c.n}">Hint (−50)</button>` : ''}</div>`).join('') : ''}`;
    if (force || html !== lastHud) { hud.innerHTML = html; lastHud = html; }
  }
  hud.addEventListener('click', e => {
    if (e.target.closest('[data-tog]')) { hudOpen = !hudOpen; renderHud(true); return; }
    const b = e.target.closest('[data-hint]'); if (!b) return;
    const c = SH.calls.find(x => x.n === +b.dataset.hint); if (c) { c.hint = true; renderHud(true); }
  });

  // ---------- End of shift ----------
  const RANKS = [[0, 'Apprentice'], [3, 'Technician'], [6, 'Senior technician'], [10, 'Controls tech']];
  function endShift() {
    SH.over = true;
    const closed = SH.calls.filter(c => c.state === 'closed'), missed = SH.calls.filter(c => c.state !== 'closed' && c.state !== 'pending');
    missed.forEach(() => { SH.score -= 200; });
    for (const m of G.MACHINES) if (m.loto.lock) { SH.score -= 100; SH.penalties.push(m.short + ': your lock was still on at the end of the shift.'); }
    for (const m of G.MACHINES) for (const pt in m.lotoPts || {}) if (m.lotoPts[pt].lock) { SH.score -= 100; SH.penalties.push(`${ptName(m, pt)}: your lock was still on at the end of the shift.`); }
    const down = SH.calls.reduce((a, c) => a + c.down + (c.extra || 0), 0);
    // Plant shifts: the line's OEE is worth up to 500 points
    const LN = G.LINE, oee = LN ? LN.oee().oee : null, oeePts = LN ? Math.round(oee * 500) : 0;
    SH.score += oeePts;
    const max = SH.calls.length * 600 + (LN ? 400 : 0), ratio = max ? SH.score / max : 1;
    const grade = SH.incidents.length ? 'D' : ratio >= 0.8 ? 'A' : ratio >= 0.6 ? 'B' : ratio >= 0.35 ? 'C' : 'D';
    const save = G.save, car = save.career = save.career || { shifts: 0, good: 0, best: 0, total: 0 };
    car.shifts++; car.total += Math.max(0, SH.score); car.best = Math.max(car.best, SH.score); if (grade === 'A' || grade === 'B') car.good++;
    car.rank = RANKS.filter(([n]) => car.good >= n).pop()[1];
    G.persist(); // (Part 7d) this also notes a good shift in your skills
    const SKN = P.SKILLS ? [...new Set(SH.newSkills.concat(SH.skills0 ? P.SKILLS.provenIds(save).filter(id => !SH.skills0.includes(id)) : []))].map(id => P.SKILLS.byId(id).name) : [];
    P.paused = true;
    const box = document.createElement('div'); box.id = 'shiftend';
    box.innerHTML = `<div class="mbox"><h1 class="logo">Shift <span>over</span></h1>
      <div class="grade g${grade}">${grade}</div>
      <table class="meter"><tr><td>Calls fixed</td><td><b>${closed.length} of ${SH.calls.length}</b></td></tr>
      <tr><td>Total downtime</td><td><b>${fmt(down)}</b></td></tr>
      ${LN ? `<tr><td>Line OEE</td><td><b>${Math.round(oee * 100)}%</b>, ${LN.stats.good} good cases, ${LN.stats.pallets} pallets (+${oeePts} points)</td></tr>` : ''}
      <tr><td>Safety incidents</td><td><b>${SH.incidents.length}</b></td></tr>
      <tr><td>Score</td><td><b>${SH.score}</b></td></tr>
      <tr><td>Rank (${PR.DIFFS[DIFF].name})</td><td><b>${car.rank}</b>, ${car.good} good shift${car.good === 1 ? '' : 's'}</td></tr></table>
      ${SH.incidents.concat(SH.penalties).length ? `<h3>Notes from your supervisor</h3><ul>${SH.incidents.concat(SH.penalties).map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p>Clean shift. No safety problems.</p>'}
      ${SKN.length ? `<p class="skn">Skills proven for the first time on this shift: <b>${SKN.map(esc).join(', ')}</b>. See them under Your skills on the menu.</p>` : ''}
      ${missed.length ? `<p>Still broken when you left: ${missed.map(c => esc(G.byId(c.f.cell).short + ', ' + XL(c.f.title, G.byId(c.f.cell)).toLowerCase())).join('; ')}.</p>` : ''}
      <div class="mrow"><button class="primary big" id="se-again">Another shift</button><button class="big" id="se-menu">Main menu</button></div></div>`;
    document.body.appendChild(box);
    box.querySelector('#se-again').onclick = () => { try { sessionStorage.setItem('plcfactory.boot', 'play'); } catch (e) { /* ignore */ } location.reload(); };
    box.querySelector('#se-menu').onclick = () => { PR.setMode('free'); try { sessionStorage.setItem('plcfactory.boot', 'menu'); } catch (e) { /* ignore */ } location.reload(); };
  }

  // ---------- Loop ----------
  let last = performance.now(), uiT = 0;
  function loop(now) {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    tick(dt);
    uiT += dt;
    if (uiT > 0.25) { uiT = 0; renderHud(); if (view) render(); }
    requestAnimationFrame(loop);
  }
  if (SH.active) { plan(); document.body.classList.add('onshift'); }
  requestAnimationFrame(loop);

  P.shiftUI = {
    inspect(m, part) { if (F.PARTS[m.id] && F.PARTS[m.id][part]) openPanel({ kind: 'part', m, part }); },
    loto(m, pt) { openPanel({ kind: 'loto', m, pt }); },
    // (Part 7b) the try-out at a pump's or a compressor's own switch, with its disconnect off: true when it was one
    tryOut(m, pt) {
      const L = m && m.lotoPts && m.lotoPts[pt]; if (!L || L.power !== false) return false;
      if (L.lock && !L.tried) { L.tried = true; toast(`${pt} try-out: you turned its switch and nothing started. Zero energy proven. Safe to work.`, 'ok'); }
      else toast(`${ptName(m, pt)} is OFF, so ${pt} can't start${L.lock ? '' : '. Put your lock on it before you work on it'}.`);
      return true;
    },
    isOpen: () => !!view, close,
    doFix: (m, part, action) => doFix(m, part, action), lotoLine, level: LEVEL, work, wasted, circuitFix, charge,
    start() { if (!SH.active || SH.started) return; SH.started = true; toast(PACKED ? `Plant shift started, ${PR.DIFFS[DIFF].name}. The operators are starting the line. Keep it running for 15 minutes: you are scored on the calls and on the line's OEE.` : `Shift started, ${PR.DIFFS[DIFF].name}. The operators are starting every cell. Keep them running for 15 minutes.`, 'ok'); renderHud(true); },
    endNow: endShift
  };
})(window);
