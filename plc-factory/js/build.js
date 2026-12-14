/* PLC Factory - build planner: job card, layout, wiring, program, commissioning, share.
 * Full-screen screen for Cell 7. Uses buildcore.js for the parts, wiring and tests.
 */
(function (root) {
  'use strict';
  const P = root.PLCF, BC = P.buildCore, PARTS = P.BUILD_PARTS, B7 = P.BUILD;
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  // A terminal on a 5069 card: Pt03 on the card buttons, Local:1:I.Pt03 in texts
  const PTL = a => P.logixAddr(a).replace(/\.Data$/, ''), PT = a => PTL(a).replace(/^Local:\d:[IO]\./, '');
  const G = () => P.game;
  const el = document.createElement('div'); el.id = 'build'; el.hidden = true; document.body.appendChild(el);
  let m = null, tab = 'job', tool = 'pe', sel = null, msg = '', timer = null, dry = null, scored = null;
  const okIO = {};
  const TABS = [['job', '1 Job card'], ['layout', '2 Layout'], ['wiring', '3 Wiring'], ['program', '4 Program'], ['commission', '5 Commission'], ['share', 'Share']];

  function job() { return G().jobOf(m); }
  function toast(t, k) { G().toast(t, k); }
  function save() { G().persist(); }

  function open(mm, t) {
    m = mm || G().byId('c7'); if (!m) return;
    if (t) tab = t;
    if (document.pointerLockElement) document.exitPointerLock();
    G().clearKeys();
    el.hidden = false; document.body.classList.add('building');
    render();
    clearInterval(timer); timer = setInterval(tick, 150);
  }
  function close() {
    el.hidden = true; document.body.classList.remove('building');
    clearInterval(timer); timer = null; sel = null;
    if (m) m.sim.manual = {};
  }
  const isOpen = () => !el.hidden;

  // ---------- Progress through the steps ----------
  function status() {
    const j = job(), L = m.layout, pts = BC.points(L);
    const missing = j.shelf.filter(s => /Pushbutton/.test(s) && !BC.find(L, 'pbs').length || /Stop gate/.test(s) && !BC.find(L, 'gate').length || /^Photo-eye/.test(s) && !BC.find(L, 'pe').length || /Pusher/.test(s) && !BC.find(L, 'pusher').length || /Parts dropper/.test(s) && !BC.find(L, 'dropper').length || /^Stack light$/.test(s) && !BC.find(L, 'stack').length);
    const unwired = pts.filter(p => p.need && !L.wires[p.key]);
    const inputs = pts.filter(p => L.wires[p.key]);
    return { layout: !missing.length, missing, wiring: !unwired.length && pts.some(p => L.wires[p.key]), unwired, program: G().online(m) && m.save.plcProg.rungs.length > 0, io: inputs.length && inputs.every(p => okIO[ioKey(p)]), done: !!m.save.done[j.id] };
  }
  const ioKey = p => job().id + ':' + p.key + '@' + m.layout.wires[p.key];

  function render() {
    const j = job(), st = status();
    const mark = { layout: st.layout && st.wiring !== undefined ? st.layout : false, wiring: st.wiring, program: st.program, commission: st.done };
    el.innerHTML = `<div class="bd-bar"><b>Build bay</b><span class="bd-job">${esc(j.num)}: ${esc(j.title)}</span><span class="sp"></span>
      <button id="bd-prints">Prints</button><button id="bd-close" class="primary">Back to the floor</button></div>
      <div class="bd-tabs" role="tablist">${TABS.map(([k, n]) => `<button role="tab" data-tab="${k}" aria-selected="${tab === k}">${mark[k] ? '✓ ' : ''}${n}</button>`).join('')}</div>
      <div class="bd-body">${body(j, st)}</div>`;
    bind();
  }

  function body(j, st) {
    if (tab === 'job') return `<p class="bd-lead">Pick a job card. Each job keeps its own layout, wiring and program, so you can switch between them.</p>
      <div class="bd-cards">${P.BUILD_JOBS.map(w => `<div class="bd-card ${w.id === j.id ? 'cur' : ''}">
        <div class="bd-ch"><span class="won">${w.num}</span><span>From: ${esc(w.from)}</span>${m.save.done[w.id] ? '<span class="bd-ok">Commissioned</span>' : ''}</div>
        <h3>${esc(w.title)}</h3><p>${esc(w.brief)}</p>
        <h4>From the parts shelf</h4><ul>${w.shelf.map(s => `<li>${esc(s)}</li>`).join('')}</ul>
        <h4>Done when</h4><ul>${w.req.map(s => `<li>${esc(s)}</li>`).join('')}</ul>
        ${w.id === j.id ? '<button class="primary" data-next="layout">This is the job: go to Layout</button>' : `<button data-job="${w.id}">Pick this job</button>`}</div>`).join('')}</div>`;

    if (tab === 'layout') {
      const L = m.layout, slotParts = ['pe', 'pusher', 'gate', 'dropper'];
      return `<div class="bd-split"><div class="bd-main">
        <p class="bd-lead">Pick a part from the shelf, then tap a slot on the belt. Product runs left to right at 0.4 m/s; slots are 0.5 m apart.</p>
        ${layoutSVG(L)}
        <p class="bd-msg ${msg ? 'on' : ''}">${esc(msg)}</p>
        <h4>In the bay</h4><ul class="bd-placed">${L.parts.map(p => `<li><b>${esc(partName(p))}</b>${p.slot !== undefined ? ' · slot ' + (p.slot + 1) : ''}${PARTS[p.type].always ? ' <i>(always there)</i>' : ` <button class="ghost" data-rm="${p.uid}">Remove</button>`}</li>`).join('')}</ul>
      </div><div class="bd-side">
        <h4>Parts shelf: on the belt</h4>
        ${slotParts.map(k => `<button class="bd-tool ${tool === k ? 'on' : ''}" data-tool="${k}"><b>${esc(PARTS[k].name)}</b><small>${esc(PARTS[k].blurb)}</small></button>`).join('')}
        <h4>Parts shelf: around the machine</h4>
        ${['pbs', 'stack'].map(k => { const has = BC.find(L, k).length; return `<button class="bd-tool ${has ? 'have' : ''}" data-fixed="${k}"><b>${has ? '✓ ' : '+ '}${esc(PARTS[k].name)}</b><small>${esc(PARTS[k].blurb)} ${has ? 'Tap to remove.' : 'Tap to add.'}</small></button>`; }).join('')}
        ${st.missing.length ? `<p class="bd-warn">This job still needs: ${st.missing.map(esc).join(', ')}.</p>` : '<p class="bd-good">You have every part this job needs.</p><button class="primary" data-next="wiring">Next: wiring</button>'}
      </div></div>`;
    }

    if (tab === 'wiring') {
      const L = m.layout, pts = BC.points(L), W = L.wires;
      const termRow = (list, kind) => `<div class="bd-terms ${kind}">${list.map(a => { const pk = Object.keys(W).find(k => W[k] === a), pt = pts.find(p => p.key === pk); return `<button class="bd-term ${pt ? 'used' : ''}" data-term="${a}"><span>${PT(a)}</span><small>${pt ? esc(pt.tag) : 'spare'}</small></button>`; }).join('')}</div>`;
      return `<div class="bd-split"><div class="bd-main">
        <p class="bd-lead">Tap a wire in the Field wires list, then the terminal to land it on. Sensors and buttons go to the input card in slot 1, loads go to the output card in slot 2. The prints draw themselves as you go.</p>
        <h4>Slot 1: 5069-IB16 inputs (24 V DC sinking), Local:1:I</h4>${termRow(BC.IN_ADDRS, 'in')}
        <h4>Slot 2: 5069-OB16 outputs (24 V DC sourcing), Local:2:O</h4>${termRow(BC.OUT_ADDRS, 'out')}
        <p class="bd-msg ${msg ? 'on' : ''}">${esc(msg)}</p>
        <div class="woacts"><button id="bd-auto" class="ghost">Wire the rest in order</button><button id="bd-unwire" class="ghost">Unwire everything</button><button id="bd-prints2">Open the prints</button></div>
      </div><div class="bd-side">
        <h4>Field wires</h4>
        ${pts.map(p => `<button class="bd-wire ${sel === p.key ? 'on' : ''} ${W[p.key] ? 'done' : ''} ${p.io}" data-pt="${p.key}"><b>${esc(p.tag)}</b> <span class="bd-at">${W[p.key] ? esc(PTL(W[p.key])) : p.need ? 'needed' : 'optional'}</span><small>${esc(p.desc)}</small></button>`).join('')}
        ${st.unwired.length ? `<p class="bd-warn">Still to wire: ${st.unwired.map(p => esc(p.tag)).join(', ')}.</p>` : '<p class="bd-good">All needed wires landed.</p><button class="primary" data-next="program">Next: program it</button>'}
      </div></div>`;
    }

    if (tab === 'program') {
      const io = m.io, list = Object.keys(io).filter(a => /^[IO]:/.test(a)).sort();
      return `<div class="bd-split"><div class="bd-main">
        <p class="bd-lead">Write the ladder logic on the build bay PLC. Your tags come from the wiring, so the editor already knows ${list.length ? esc(io[list[0]].tag) : 'your devices'} and the rest.</p>
        <h4>Done when</h4><ul>${j.req.map(r => `<li>${esc(r)}</li>`).join('')}</ul>
        <h4>Tech notes</h4>${j.learn.map(l => `<p class="note">${esc(l)}</p>`).join('')}
        <div class="woacts"><button class="primary" id="bd-term">Open the programming terminal</button></div>
        <p class="bd-small">The Work orders tab in the terminal has hints for this job and can test the program in the editor.</p>
      </div><div class="bd-side"><h4>Your I/O list</h4>
        <table class="bd-io">${list.map(a => `<tr><td><b>${esc(io[a].tag)}</b></td><td class="alias">${esc(P.logixAddr(a))}</td></tr>`).join('') || '<tr><td>Nothing wired yet.</td></tr>'}</table>
        <p class="${st.program ? 'bd-good' : 'bd-warn'}">${st.program ? 'Program downloaded and online.' : m.save.plcProg.rungs.length ? 'The editor has changes that are not in the PLC yet.' : 'No program in the PLC yet.'}</p>
        ${st.program ? '<button class="primary" data-next="commission">Next: commission it</button>' : ''}
      </div></div>`;
    }

    if (tab === 'commission') {
      const L = m.layout, pts = BC.points(L).filter(p => L.wires[p.key]);
      const act = p => p.io === 'O' ? `<button data-pulse="${p.key}">Force on 1 s</button>`
        : p.part.type === 'pe' ? `<button data-hold="${p.key}">Block the beam (hold)</button>`
          : p.part.type === 'pusher' ? `<button data-hold="${p.key}">Push it out by hand (hold)</button>`
            : p.k === 'ol' ? `<button data-hold="${p.key}">Press OL1 test (hold)</button>` : `<button data-hold="${p.key}">Press it (hold)</button>`;
      return `<div class="bd-split"><div class="bd-main">
        <h4>Step 1: I/O check</h4><p class="bd-small">Work each device and watch its light on the PLC. A tick means the PLC saw it. Outputs are forced on for 1 s: watch the machine move (the disconnect must be on and the air back on).</p>
        <table class="bd-io wide">${pts.map(p => { const a = L.wires[p.key]; return `<tr><td><i class="led" data-led="${a}"></i></td><td><b>${a}</b></td><td>${esc(p.tag)}</td><td>${act(p)}</td><td class="bd-tick" data-tick="${p.key}">${okIO[ioKey(p)] ? '✓' : ''}</td></tr>`; }).join('') || '<tr><td>Wire something first.</td></tr>'}</table>
        <h4>Step 2: dry run</h4><p class="bd-small">No product. The planner presses START, watches the belt for 4 s, then presses STOP.</p>
        <div class="woacts"><button id="bd-dry" ${dry && dry.running ? 'disabled' : ''}>${dry && dry.running ? 'Dry run running…' : 'Start the dry run'}</button></div>
        <div id="bd-dryres">${dryHTML()}</div>
        <h4>Step 3: scored run</h4><p class="bd-small">The program in the PLC runs the job card against product: the same test as the work order.</p>
        <div class="woacts"><button class="primary" id="bd-score">Run the scored test</button><button id="bd-watch">Watch it run on the floor</button></div>
        <div id="bd-scoreres">${scoreHTML()}</div>
      </div><div class="bd-side">
        <h4>Checklist</h4><ul class="bd-steps">
        <li class="${st.layout ? 'y' : 'n'}">Layout has every part</li><li class="${st.wiring ? 'y' : 'n'}">Needed wires landed</li>
        <li class="${st.program ? 'y' : 'n'}">Program downloaded</li><li class="${st.io ? 'y' : 'n'}">I/O check done</li>
        <li class="${dry && dry.pass ? 'y' : 'n'}">Dry run</li><li class="${st.done ? 'y' : 'n'}">Scored run passed</li></ul>
        <p class="bd-small">PLC: <b>${m.plc.mode}</b>. Disconnect: <b>${m.loto.power ? 'ON' : 'OFF'}</b>. Air: <b>${m.loto.dumped ? 'dumped' : 'on'}</b>.</p>
      </div></div>`;
    }

    // share
    return `<p class="bd-lead">Your machines are saved in your player profile. Export one to a file so a friend can import it and try it, or to keep a copy.</p>
      <div class="woacts"><button class="primary" id="bd-export">Export this machine</button><label class="fbtn">Import a machine<input type="file" id="bd-import" accept=".json,application/json,text/plain" hidden></label></div>
      <p class="bd-msg ${msg ? 'on' : ''}">${esc(msg)}</p>
      <h4>Your jobs</h4><ul>${P.BUILD_JOBS.map(w => { const s = (m.save.jobs || {})[w.id]; const n = s ? s.layout.parts.length - 1 : 0; return `<li><b>${w.num}</b> ${esc(w.title)}: ${n} parts placed${m.save.done[w.id] ? ', commissioned ✓' : ''}</li>`; }).join('')}</ul>
      <p class="bd-small">Importing replaces the layout, wiring and program of that job card on this player. The file says which job card it is for.</p>`;
  }

  function partName(p) { const d = PARTS[p.type]; return d.pre ? d.pre + p.n + ' ' + d.name.toLowerCase() : d.name; }

  // Top view of the belt. Back side (chute) at the top, operator side at the bottom.
  function layoutSVG(L) {
    const X0 = 40, X1 = 960, W = (X1 - X0) / B7.SLOTS, sx = i => X0 + W * (i + 0.5);
    let s = `<svg class="bd-svg" viewBox="0 0 1000 270" role="img" aria-label="Belt layout, 12 slots">
      <text x="${X0}" y="22" class="t">BACK: sample chute side</text><text x="${X0}" y="262" class="t">FRONT: operator side</text>
      <rect x="${X0}" y="90" width="${X1 - X0}" height="90" rx="6" class="belt"/>
      <path d="M${X0 - 30} 135h22m-8-8 8 8-8 8" class="flow"/><text x="${X1 - 60}" y="80" class="t">OUT →</text><text x="${X0}" y="80" class="t">INFEED</text>`;
    for (let i = 0; i < B7.SLOTS; i++) s += `<rect x="${X0 + W * i + 2}" y="92" width="${W - 4}" height="86" class="slot" data-slot="${i}"/><text x="${sx(i)}" y="200" class="n">${i + 1}</text>`;
    for (const p of L.parts) {
      if (p.slot === undefined) continue;
      const x = sx(p.slot), wired = Object.keys(L.wires).some(k => k.startsWith(p.uid + '.'));
      const cls = 'pt ' + (wired ? 'wired' : '');
      if (p.type === 'pe') s += `<g class="${cls}" data-slot="${p.slot}"><rect x="${x - 10}" y="210" width="20" height="16"/><line x1="${x}" y1="210" x2="${x}" y2="92" class="beam"/><rect x="${x - 8}" y="76" width="16" height="10" class="refl"/><text x="${x}" y="244">PE${p.n}</text></g>`;
      if (p.type === 'pusher') s += `<g class="${cls}" data-slot="${p.slot}"><rect x="${x - 14}" y="182" width="28" height="24"/><path d="M${x} 180v-30m-9 9 9-11 9 11" class="arr"/><rect x="${x - 30}" y="28" width="60" height="44" class="chute"/><text x="${x}" y="54">chute</text><text x="${x + 32}" y="200" text-anchor="start">PUSH${p.n}</text></g>`;
      if (p.type === 'gate') { const gx = x + W * B7.GATE_OFF / B7.PITCH; s += `<g class="${cls}" data-slot="${p.slot}"><rect x="${gx - 4}" y="88" width="8" height="94" class="gate"/><text x="${gx + 6}" y="104" text-anchor="start">GATE${p.n}</text></g>`; }
      if (p.type === 'dropper') s += `<g class="${cls}" data-slot="${p.slot}"><circle cx="${x}" cy="135" r="22" class="drop"/><text x="${x}" y="140">DROP${p.n}</text></g>`;
    }
    return s + '</svg>';
  }

  function dryHTML() {
    if (!dry) return '';
    if (dry.running) return '<p class="bd-small">Watching the belt…</p>';
    return `<div class="result ${dry.pass ? 'pass' : 'fail'}"><b>${dry.pass ? 'Dry run OK' : 'Dry run failed'}</b><ul>${dry.lines.map(l => `<li class="${l[0] ? 'y' : 'n'}">${esc(l[1])}</li>`).join('')}</ul></div>`;
  }
  function scoreHTML() {
    if (!scored || scored.job !== job().id) return '';
    const r = scored.r;
    return `<div class="result ${r.pass ? 'pass' : 'fail'}"><b>${r.pass ? 'Machine commissioned! Job card signed off.' : 'Scored run failed'}</b><ul>${r.lines.map(l => `<li class="${l.pass ? 'y' : 'n'}">${esc(l.text)}</li>`).join('')}</ul>${scored.note ? `<p class="bd-small">${esc(scored.note)}</p>` : ''}</div>`;
  }

  // ---------- Events ----------
  function bind() {
    el.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; msg = ''; sel = null; render(); });
    el.querySelectorAll('[data-next]').forEach(b => b.onclick = () => { tab = b.dataset.next; msg = ''; render(); });
    $('#bd-close').onclick = close;
    $('#bd-prints').onclick = () => P.prints && P.prints.open(m);
    const pr2 = $('#bd-prints2'); if (pr2) pr2.onclick = () => P.prints && P.prints.open(m);
    el.querySelectorAll('[data-job]').forEach(b => b.onclick = () => { G().bayJob(m, b.dataset.job); dry = null; render(); toast('Job card ' + job().num + ' picked.', 'ok'); });
    el.querySelectorAll('[data-tool]').forEach(b => b.onclick = () => { tool = b.dataset.tool; msg = ''; render(); });
    el.querySelectorAll('[data-fixed]').forEach(b => b.onclick = () => {
      const k = b.dataset.fixed;
      if (BC.find(m.layout, k).length) BC.removePart(m.layout, k); else BC.addPart(m.layout, k);
      changed(); render();
    });
    el.querySelectorAll('svg [data-slot]').forEach(r => r.onclick = () => {
      const slot = +r.dataset.slot, err = BC.addPart(m.layout, tool, slot);
      msg = err || PARTS[tool].name + ' placed in slot ' + (slot + 1) + '.';
      if (!err) { P.sound && P.sound.play('clunk', m); changed(); }
      render();
    });
    el.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { BC.removePart(m.layout, b.dataset.rm); msg = 'Removed.'; changed(); render(); });
    el.querySelectorAll('[data-pt]').forEach(b => b.onclick = () => { sel = sel === b.dataset.pt ? null : b.dataset.pt; msg = sel ? 'Now tap a terminal for ' + BC.points(m.layout).find(p => p.key === sel).tag + '.' : ''; render(); });
    el.querySelectorAll('[data-term]').forEach(b => b.onclick = () => {
      const a = b.dataset.term, W = m.layout.wires;
      if (!sel) { const k = Object.keys(W).find(x => W[x] === a); if (k) { sel = k; msg = 'Picked the wire on ' + PTL(a) + '. Tap another terminal to move it, or Unwire.'; render(); } return; }
      const pt = BC.points(m.layout).find(p => p.key === sel), err = BC.wire(m.layout, sel, a);
      if (err) { msg = err; P.sound && P.sound.play('bad'); }
      else { msg = `${pt.tag} landed on ${PTL(a)}.`; sel = null; P.sound && P.sound.play('click', m); changed(); }
      render();
    });
    const un = $('#bd-unwire'); if (un) un.onclick = () => { if (sel) { BC.wire(m.layout, sel, null); msg = 'Wire taken off.'; sel = null; } else { m.layout.wires = {}; msg = 'All wires taken off.'; } changed(); render(); };
    const au = $('#bd-auto'); if (au) au.onclick = () => {
      const W = m.layout.wires, used = new Set(Object.values(W));
      for (const p of BC.points(m.layout)) { if (W[p.key]) continue; const a = (p.io === 'I' ? BC.IN_ADDRS : BC.OUT_ADDRS).find(x => !used.has(x)); if (a) { W[p.key] = a; used.add(a); } }
      msg = 'Every wire landed on the next spare terminal.'; changed(); render();
    };
    const tm = $('#bd-term'); if (tm) tm.onclick = () => { close(); G().openTerm(m); };
    // Commissioning
    el.querySelectorAll('[data-hold]').forEach(b => {
      const k = b.dataset.hold;
      b.onpointerdown = e => { e.preventDefault(); m.sim.manual[k] = true; };
      ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => b.addEventListener(ev, () => { delete m.sim.manual[k]; }));
    });
    el.querySelectorAll('[data-pulse]').forEach(b => b.onclick = () => {
      const k = b.dataset.pulse, a = m.layout.wires[k];
      m.plc.force(a, true); G().renderForces && G().active() === m && G().renderForces();
      setTimeout(() => { m.plc.force(a, null); if (G().active() === m) G().renderForces(); if (m.sim.seenOn[k]) { okIO[ioKey(BC.points(m.layout).find(p => p.key === k))] = true; } if (isOpen()) render(); }, 1000);
    });
    const dr = $('#bd-dry'); if (dr) dr.onclick = dryRun;
    const sc = $('#bd-score'); if (sc) sc.onclick = scoreRun;
    const wa = $('#bd-watch'); if (wa) wa.onclick = () => {
      const s = m.sim; s.feed = true; s.items = []; s.reset && null;
      close(); G().setMode('walk');
      const sc3 = G().scene; if (sc3) Object.assign(sc3.player, { x: m.origin[0] + 0.3, z: 3.4, yaw: 0, pitch: -0.15 });
      press('start', 300);
      toast('Build bay: START pressed. Watch your machine run. Press STOP on the station when you are done.', 'ok');
    };
    const ex = $('#bd-export'); if (ex) ex.onclick = exportMachine;
    const im = $('#bd-import'); if (im) im.onchange = e => importMachine(e.target.files[0]);
  }
  function changed() { G().bayApply(m); }
  function press(which, ms) {
    const k = which === 'start' ? 'startHeld' : 'stopHeld';
    m.sim[k] = true; setTimeout(() => { m.sim[k] = false; }, ms);
  }

  // Live I/O lights and ticks while the commissioning tab is open
  function tick() {
    if (!isOpen() || tab !== 'commission') return;
    const plc = m.plc, L = m.layout;
    el.querySelectorAll('[data-led]').forEach(l => { const a = l.dataset.led, n = +a.split('/')[1]; l.classList.toggle('on', !!(a[0] === 'O' ? plc.out()[n] : plc.I[n])); });
    for (const p of BC.points(L)) {
      const a = L.wires[p.key]; if (!a || p.io !== 'I' || !m.sim.manual[p.key]) continue;
      const want = !(p.k === 'stop' || p.k === 'ol');
      if (plc.I[+a.split('/')[1]] === want && !okIO[ioKey(p)]) { okIO[ioKey(p)] = true; const t = el.querySelector(`[data-tick="${p.key}"]`); if (t) t.textContent = '✓'; P.sound && P.sound.play('click', m); }
    }
  }

  function dryRun() {
    if (!m.loto.power) { toast('The main disconnect is off. Turn it on first.', 'warn'); return; }
    if (m.plc.mode !== 'RUN') { toast('The PLC is in PROG. Download your program first.', 'warn'); return; }
    const s = m.sim; s.feed = false; s.items = [];
    dry = { running: true }; render();
    let ran = false, after = null;
    press('start', 300);
    const watch = setInterval(() => { if (m.sim.running()) ran = true; }, 50);
    setTimeout(() => { press('stop', 300); }, 4000);
    setTimeout(() => {
      clearInterval(watch); after = m.sim.running(); m.sim.feed = true;
      const wired = BC.addrOf(m.layout, 'pbs', 'start') && BC.addrOf(m.layout, 'motor', 'k1');
      dry = { running: false, lines: [[wired, wired ? 'START and the motor are wired' : 'START or the motor contactor is not wired'], [ran, ran ? 'The belt ran after START' : 'The belt did not run after START'], [ran && !after, !ran ? 'STOP not checked' : after ? 'The belt kept running after STOP' : 'The belt stopped on STOP']] };
      dry.pass = dry.lines.every(l => l[0]);
      if (isOpen() && tab === 'commission') render();
    }, 5600);
  }

  function scoreRun() {
    const j = job(), s = m.save;
    if (!s.plcProg.rungs.length) { toast('There is no program in the PLC yet. Download one first.', 'warn'); return; }
    const r = BC.runJob(s.plcProg, j, m.layout);
    scored = { job: j.id, r, note: JSON.stringify(s.draft) !== JSON.stringify(s.plcProg) ? 'This tested the program in the PLC. The editor has changes that are not downloaded yet.' : '' };
    if (r.pass) {
      const first = !s.done[j.id]; s.done[j.id] = true; save();
      P.sound && P.sound.play('ok'); toast(j.num + ' commissioned' + (first ? '. Your machine is signed off.' : ' again.'), 'ok');
    } else P.sound && P.sound.play('bad');
    render();
  }

  // ---------- Share ----------
  function exportMachine() {
    const j = job(), s = m.save, who = P.profiles && P.profiles.current() ? P.profiles.current().name : 'Player';
    const data = { type: 'plcfactory-machine', v: 1, job: j.id, title: j.title, by: who, date: new Date().toISOString().slice(0, 10), layout: m.layout, program: s.draft };
    const name = 'PLC-Machine-' + j.num + '-' + who.replace(/[^A-Za-z0-9]+/g, '_') + '.json', text = JSON.stringify(data, null, 1);
    if (root.AndroidSave && root.AndroidSave.save) { msg = root.AndroidSave.save(name, text) ? 'Saved ' + name + ' to your Downloads folder.' : 'Could not save the file.'; render(); return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    msg = 'Saved ' + name + '.'; render();
  }
  function importMachine(file) {
    if (!file) return;
    const rd = new FileReader();
    rd.onload = () => {
      let d; try { d = JSON.parse(rd.result); } catch (e) { msg = 'That file is not a machine file.'; render(); return; }
      const j = d && d.type === 'plcfactory-machine' && P.BUILD_JOBS.find(w => w.id === d.job);
      if (!j || !d.layout || !Array.isArray(d.layout.parts) || !d.program || !Array.isArray(d.program.rungs)) { msg = 'That file is not a PLC Factory machine.'; render(); return; }
      const L = BC.emptyLayout();
      for (const p of d.layout.parts) if (p.type !== 'motor' && PARTS[p.type]) BC.addPart(L, p.type, p.slot);
      // keep the original numbering so the wires match
      L.parts = d.layout.parts.filter(p => PARTS[p.type]).map(p => ({ uid: String(p.uid), type: p.type, slot: p.slot, n: p.n }));
      if (!L.parts.some(p => p.type === 'motor')) L.parts.unshift({ uid: 'motor', type: 'motor' });
      for (const k in d.layout.wires || {}) { const a = d.layout.wires[k]; if (/^[IO]:0\/[0-7]$/.test(a)) BC.wire(L, k, a); }
      G().bayJob(m, j.id);
      m.save.jobs[j.id].layout = L; m.save.draft = d.program;
      G().bayApply(m);
      msg = `Loaded ${j.num} by ${d.by || 'someone'}. Download the program on the terminal to run it.`; tab = 'share'; render();
    };
    rd.readAsText(file);
  }

  P.build = { open, close, isOpen, render };
})(typeof window !== 'undefined' ? window : globalThis);
