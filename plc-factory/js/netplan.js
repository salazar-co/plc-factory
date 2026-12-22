/* PLC Factory - step 6, Part 4e: "Network it", your Ethernet network. The line network first: the line switch in NC-1 by
 * the control desk, the central HMI's address, each controller's A1 address and the central HMI's shortcut to it. Then
 * one machine at a time: the controller's port mode (Dual-IP or Linear), its A2 address, the machine switch, and for
 * each device on it (the HMI, your drives, VB1 on the filler, RIO1 on the palletizer) how it gets its address, where the
 * I/O tree looks for it, and what a module does when its connection is lost. Test it powers everything up with your
 * laptop on the network, checks every connection, pulls each cable with the line running (the filler and the
 * palletizer run on the bench to show what they do) and powers it all off and on again. Put it in service and the line
 * runs on your network: the panels' Network tab, NC-1 in the hall and the HMIs follow it. Saved in save.factory.net
 * (FORMAT.md, "Your Ethernet network (Part 4e)").
 */
(function (root) {
  'use strict';
  const P = root.PLCF, N = P.NET, BT = P.BOTTLE, G = () => P.game;
  if (!N || !BT) return;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const el = document.createElement('div'); el.id = 'nwln'; el.hidden = true;
  el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Network it: your Ethernet network');
  document.body.appendChild(el);
  const $ = s => el.querySelector(s);
  let S = null, ctx = null, type = null, armed = {}, last = null, testing = false, walkBack = false;
  const cache = {}; // the bench runs of the cable pulls, kept while the page is open (the same setup pulls the same way)
  const job = () => G().save.factory;
  const diff = () => (P.profiles && P.profiles.current() ? P.profiles.current().diff : 'technician');
  const nameOf = t => BT.NAMES[t] || (P.UTIL && t === P.UTIL.TYPE ? P.UTIL.SHORT : t); // (Part 6c) UCP-1 on your network
  const cmOf = t => (ctx ? ctx.mach.find(c => c.t === t) : null);

  // ---------- Open, close ----------
  function open(t) {
    const g = G(), f = job();
    if (!f) { if (P.factoryUI) P.factoryUI.open('job'); g.toast('First pick what your factory makes, on the job board.'); return; }
    if (!f.layout) { if (P.factoryUI) P.factoryUI.open('job'); g.toast('Plan your line first: the network joins its machines.', 'warn'); return; }
    ctx = N.ctxOf(f);
    if (document.pointerLockElement) document.exitPointerLock();
    if (g.clearKeys) g.clearKeys();
    for (const o of [P.factoryUI, P.factoryPlan, P.machineBuilder, P.pipePlan, P.airPlan, P.sumpPlan, P.panelPlan, P.pwrPlan, P.safePlan]) if (o && o.isOpen && o.isOpen()) o.close();
    if (document.body.classList.contains('term') && g.closeTerm) g.closeTerm();
    walkBack = !!(g.scene && g.scene.mode === 'walk');
    S = N.full(N.hasDraft(f) ? N.draft(f) : N.installed(f) || N.empty(), ctx);
    let pick = t; if (!pick) { try { pick = sessionStorage.getItem('plcfactory.netType'); } catch (e) { /* ignore */ } }
    type = cmOf(pick) ? pick : ctx && ctx.mach.length ? ctx.mach[0].t : null;
    armed = {}; last = null;
    el.hidden = false; document.body.classList.add('nwopen');
    el.innerHTML = shell(); bindShell(); update();
    const b = $('#nw-close'); if (b) b.focus();
  }
  function setType(t) {
    if (!cmOf(t)) return;
    type = t; armed = {};
    try { sessionStorage.setItem('plcfactory.netType', t); } catch (e) { /* ignore */ }
    const pk = $('#nw-mach'); if (pk) pk.value = t;
    update();
  }
  function close() {
    if (el.hidden) return;
    el.hidden = true; document.body.classList.remove('nwopen');
    const g = G(), S3 = g.scene;
    if (walkBack && S3 && S3.mode === 'orbit') g.setMode('walk');
  }
  const isOpen = () => !el.hidden;
  const covers = () => !el.hidden;

  // ---------- The drawing: the line network on top, each machine's network under it ----------
  const bad = (C, t, parts) => (t ? C.mach[t] || [] : C.line).filter(c => !c.ok && (!parts || parts.some(p => (p instanceof RegExp ? p.test(c.part || '') : c.part === p))));
  function mapSVG(C) {
    const L = S.line, n = ctx.mach.length, Wd = 1000, bw = Math.min(150, (Wd - 30) / n - 10), x0 = (Wd - n * (bw + 10) + 10) / 2;
    const sw = N.SWITCHES[L.sw], txt = (x, y, t, o = {}) => `<text x="${x}" y="${y}" class="${o.c || 'nw-t'}"${o.a ? ` text-anchor="${o.a}"` : ''}>${esc(t)}</text>`;
    const nd = Math.max(1, ...ctx.mach.map(cm => N.devsOf(cm).length)), bh = 146 + nd * 18 + 26, Hh = 196 + bh + 34;
    let s = `<svg viewBox="0 0 ${Wd} ${Hh}" preserveAspectRatio="xMidYMin meet" role="img" aria-label="Your network: the line switch, the central HMI and each machine's controller and devices">`;
    // NC-1 and its switch
    const lb = bad(C, null, ['lsw']).length;
    s += `<g class="nw-box${lb ? ' bad' : ''}" data-sec="line"><rect x="30" y="20" width="330" height="96" rx="8"/>` + txt(46, 44, 'NC-1, by the control desk', { c: 'nw-h' }) + txt(46, 66, sw ? `Line switch: ${sw.name}` : 'Line switch: not chosen yet');
    const np = sw ? Math.min(16, sw.ports) : 0, used = n + 1;
    for (let k = 0; k < np; k++) s += `<rect x="${46 + k * 18}" y="80" width="14" height="14" rx="2" class="${k < used ? (k < np ? 'nw-pu' : '') : 'nw-pf'}"/>`;
    if (sw && used >= np) s += txt(50 + np * 18, 92, used > np ? `needs ${used + 1}` : 'no port for your laptop', { c: 'nw-bad' });
    s += '</g>';
    // the central HMI
    const hb = bad(C, null, ['chmi', /^to:/]).length;
    s += `<g class="nw-box${hb ? ' bad' : ''}" data-sec="line"><rect x="390" y="20" width="300" height="96" rx="8"/>` + txt(406, 44, 'Central HMI at the desk', { c: 'nw-h' }) + txt(406, 66, L.hmi.ip ? `${L.hmi.ip}${L.hmi.how ? ' (' + (L.hmi.how === 'static' ? 'static' : 'DHCP') + ')' : ''}` : 'no address yet') + txt(406, 88, `${Object.keys(L.hmi.to || {}).length} of ${n} machine shortcuts set`) + '</g>';
    s += `<line x1="195" y1="116" x2="195" y2="150" class="nw-cab"/><line x1="540" y1="116" x2="540" y2="150" class="nw-cab"/>`;
    // the line network
    const ref = N.ipOk(L.hmi.ip) ? N.net24(L.hmi.ip) + '.x' : '';
    s += `<line x1="20" y1="150" x2="${Wd - 20}" y2="150" class="nw-bus"/>` + txt(Wd - 24, 142, `Line network${ref ? ' ' + ref : ''}`, { a: 'end', c: 'nw-lbl' });
    // each machine: its controller, its port mode, A2, the switch, each device
    ctx.mach.forEach((cm, i) => {
      const x = x0 + i * (bw + 10), y = 196, X = S.m[cm.t] || {}, B = bad(C, cm.t), sel = cm.t === type, lin = X.mode === 'linear';
      const row = (yy, t, parts) => txt(x + 8, yy, t, { c: bad(C, cm.t, parts).length ? 'nw-bad' : 'nw-t' });
      s += `<line x1="${x + bw / 2}" y1="150" x2="${x + bw / 2}" y2="${y}" class="nw-cab"/>`;
      s += `<g class="nw-m${sel ? ' sel' : ''}${B.length ? ' bad' : ''}" data-mach="${cm.t}"><rect x="${x}" y="${y}" width="${bw}" height="${bh}" rx="8"/>`;
      s += txt(x + 8, y + 20, `${i + 1}. ${nameOf(cm.t).replace(/^Bottle /, '')}`, { c: 'nw-h' });
      s += row(y + 42, `A1 ${X.a1 || '?'}`, ['a1']) + row(y + 60, X.mode ? (lin ? 'Linear' : 'Dual-IP') : 'mode?', ['mode']) + (lin ? '' : row(y + 78, `A2 ${X.a2 || '?'}`, ['a2']));
      s += row(y + 102, !X.sw ? 'switch?' : X.sw === 'none' ? 'no switch' : N.SWITCHES[X.sw].short.split(',')[0], ['sw']);
      let yy = y + 128;
      for (const id of N.devsOf(cm)) {
        const d = id === 'hmi' ? X.hmi : (X.dev || {})[id] || {}, ip = N.plannedIp(d);
        s += row(yy, `${id === 'hmi' ? 'HMI' : id} ${d.how === 'sw' ? 'sw ' + (d.sw || '?') : ip ? ip.replace(/^(\d+\.\d+\.\d+)\./, '.') : '?'}`, [id, id + ':tree', id === 'hmi' ? 'hmi:to' : '#']);
        yy += 18;
      }
      s += txt(x + 8, y + bh - 12, B.length ? `✗ ${B.length} to fix` : '✓ checks pass', { c: B.length ? 'nw-bad' : 'nw-ok' }) + '</g>';
    });
    s += txt(Wd / 2, Hh - 10, 'Tap a machine to set up its network', { a: 'middle', c: 'nw-lbl' });
    return s + '</svg>';
  }

  // ---------- The side panel ----------
  const ipIn = (key, v, ph, lab) => `<input class="nw-ip" data-ip="${esc(key)}" value="${esc(v || '')}" placeholder="${esc(ph || '0.0.0.0')}" inputmode="decimal" autocomplete="off" spellcheck="false" aria-label="${esc(lab || key)}">`;
  const chips = (key, opts, v) => `<div class="fp-row mb-chips">${opts.map(([k, t, sub]) => `<button data-ch="${esc(key)}:${esc(k)}" aria-pressed="${v === k}">${esc(t)}${sub ? ` <small>${esc(sub)}</small>` : ''}</button>`).join('')}</div>`;
  const checkList = list => `<ul class="fp-checks">${list.map(c => `<li class="${c.ok ? 'y' : 'n'}">${esc(c.text)}</li>`).join('')}</ul>`;
  function lineHTML(C) {
    const L = S.line, swOpts = N.SW_IDS.map(k => [k, N.SWITCHES[k].short, k === 'none' ? '' : N.money(N.SWITCHES[k].price)]);
    let s = `<h3>The line network</h3><p class="mb-small">Each controller's A1 port and the central HMI plug into the line switch in NC-1, by the desk. They need addresses on one network (the same first three numbers), each its own, and a free port for your laptop.</p>`;
    s += `<p class="mb-lab">NC-1's line switch</p>${chips('lsw', swOpts, L.sw)}${L.sw ? `<p class="mb-small">${esc(N.SWITCHES[L.sw].what)}.</p>` : ''}`;
    s += `<p class="mb-lab">The central HMI's address</p>${chips('chow', [['static', 'Static'], ['dhcp', 'DHCP']], L.hmi.how)}${ipIn('chmi', L.hmi.ip, '10.10.20.10', 'Central HMI address')}`;
    s += `<p class="mb-lab">Each controller's A1, and the central HMI's shortcut to it</p><table class="nw-tab"><tr><th>Machine</th><th>A1</th><th>Shortcut</th></tr>${ctx.mach.map((cm, i) => `<tr><td>${i + 1}. ${esc(nameOf(cm.t))}</td><td>${ipIn('a1:' + cm.t, (S.m[cm.t] || {}).a1, '10.10.20.' + (11 + i), nameOf(cm.t) + ' A1')}</td><td>${ipIn('to:' + cm.t, (L.hmi.to || {})[cm.t], '', 'Central HMI shortcut to ' + nameOf(cm.t))}</td></tr>`).join('')}</table>
      <p class="mb-small">A shortcut is the address the HMI's runtime opens a connection to: point each tile at its controller's A1.</p>`;
    return s + checkList(C.line);
  }
  function devHTML(cm, X, id) {
    const k = id === 'hmi' ? 'hmi' : N.kindOf(id), d = id === 'hmi' ? X.hmi : X.dev[id] || {}, K = N.KINDS[k], lin = X.mode === 'linear';
    const hows = Object.keys(N.HOWS[k]).map(h => [h, { static: 'Static', dhcp: 'DHCP', param: 'Parameters', bootp: 'BOOTP', sw: 'Switches', dhcpOff: 'DHCP, then disable' }[h] || h]);
    const pre = id === 'hmi' ? 'h' : 'd:' + id;
    let s = `<div class="nw-dev"><p class="mb-lab">${esc(N.label(cm, id))}: ${esc(K.model)}</p>${chips(id === 'hmi' ? 'hhow' : 'dhow:' + id, hows, d.how)}${d.how ? `<p class="mb-small">${esc(N.HOWS[k][d.how])}.</p>` : ''}`;
    if (d.how === 'sw') s += `<label class="nw-row">Rotary switches <input class="nw-sw" data-sw="${esc(id)}" value="${esc(d.sw || '')}" placeholder="${esc(K.shipped || '000')}" inputmode="numeric" maxlength="3" aria-label="${esc(id)} rotary switches"></label>`;
    else if (d.how) s += `<label class="nw-row">${d.how === 'param' ? 'C129-C132' : d.how === 'static' ? 'Address' : 'Your tool gives it'} ${ipIn(pre + ':ip', d.ip, lin ? '10.10.20.x' : '192.168.1.x', id + ' address')}</label>`;
    if (id === 'hmi') s += `<label class="nw-row">Shortcut to the controller ${ipIn('h:to', d.to, lin ? X.a1 || '' : X.a2 || '', 'HMI shortcut')}</label>`;
    else {
      s += `<label class="nw-row">I/O tree address ${ipIn(pre + ':tree', d.tree, '', id + ' I/O tree address')}</label>`;
      if (k !== 'VFD') s += `<label class="nw-chk"><input type="checkbox" data-mf="${esc(id)}"${d.mf ? ' checked' : ''}> Major fault on controller if connection fails while in Run mode</label>`
        + `<p class="mb-small">${d.mf ? 'Checked: a lost connection faults the whole controller, and someone clears it at the key switch.' : 'Unchecked: the controller runs on without it, so only a program that reads it with a GSV stops the machine (Your own program, in its terminal).'}</p>`;
      if (k === 'VB1') s += `<p class="mb-small">If its connection is lost, VB1's outputs go to their communication fault state:</p>${chips('fs', [['clear', 'CLEAR: valves off'], ['hold', 'HOLD: as they were']], d.fs || 'clear')}`;
      if (k === 'VFD') s += '<p class="mb-small">Status only for now: the drive still starts on terminal 02 from the starter wiring. Starting it and setting its speed over the network comes in Part 5d.</p>';
    }
    return s + '</div>';
  }
  function machHTML(C) {
    const cm = cmOf(type); if (!cm) return '';
    const X = S.m[type], lin = X.mode === 'linear', swOpts = N.SW_IDS.map(k => [k, k === 'none' ? 'No switch' : N.SWITCHES[k].short, k === 'none' ? '' : N.money(N.SWITCHES[k].price)]);
    let s = `<h3>${esc(cm.name)}: its own network</h3>`;
    s += `<p class="mb-lab">The controller's port mode</p>${chips('mode', [['dual', 'Dual-IP'], ['linear', 'Linear']], X.mode)}
      <p class="mb-small">${lin ? 'Linear: one address for both ports, and the controller passes traffic between them. The machine\'s devices join the line network, so each needs a line address.' : 'Dual-IP: A1 and A2 are two networks with an address each. The controller does not route between them, so the machine\'s devices stay on their own network (every machine can keep its maker\'s 192.168.1.x).'}</p>`;
    if (!lin) s += `<label class="nw-row">A2 address ${ipIn('a2', X.a2, '192.168.1.1', 'A2 address')}</label>`;
    s += `<p class="mb-lab">The machine switch, on the panel's DIN rail</p>${chips('msw', swOpts, X.sw)}<p class="mb-small">A2 and each device take a port. A device that asks for its address by BOOTP or DHCP needs a free one for your laptop.</p>`;
    for (const id of N.devsOf(cm)) s += devHTML(cm, X, id);
    return s + checkList(C.mach[type] || []);
  }
  function testHTML() {
    const t = N.testOf(job());
    if (!last) return t ? `<h3>The test</h3><p class="mb-meas ${t.pass ? 'y' : 'n'}">${t.pass ? 'This network passed its test.' : 'This network failed its test.'} Test it again to see each step.</p>` : '';
    const r = last;
    let s = `<h3 id="nw-results">The test: ${r.pass ? 'passed' : 'failed'}</h3><ul class="fp-checks">${r.lines.map(l => `<li class="${l.pass ? 'y' : 'n'}">${esc(l.text)}</li>`).join('')}</ul>`;
    for (const st of r.steps) s += `<details class="nw-step"${st.pass ? '' : ' open'}><summary class="${st.pass ? 'y' : 'n'}">${esc(st.title)}</summary><ul class="fp-checks">${st.rows.map(l => `<li class="${l.ok ? 'y' : 'n'}">${esc(l.text)}</li>`).join('')}</ul></details>`;
    if (r.notes.length) s += `<p class="mb-small">${esc(r.notes.join(' '))}</p>`;
    return s;
  }
  function sideHTML(C) {
    const f = job();
    let s = lineHTML(C) + machHTML(C) + testHTML();
    const b = N.bom(f, S);
    s += `<h3>Parts list</h3><table class="mb-price">${b.rows.map(r => `<tr><td>${r.tag ? `<b>${esc(r.tag)}</b> ` : ''}${esc(r.name)}</td><td>${N.money(r.price)}</td></tr>`).join('')}<tr class="tot"><td>Total</td><td>${N.money(b.total)}</td></tr></table>`;
    const inst = N.installed(f), any = N.keyOf(S) !== N.keyOf(N.empty());
    s += `<div class="fp-acts">${diff() === 'apprentice' ? `<button id="nw-suggest" class="primary">${armed.suggest ? 'Tap again: this replaces your network' : 'Set it up for me'}</button>` : ''}<button id="nw-makers">${armed.makers ? 'Tap again: the makers\' machine networks replace yours' : 'Start from the machine makers\' setup'}</button>
      ${any ? `<button id="nw-clear" class="danger">${armed.clear ? 'Tap again to clear every setting' : 'Clear it'}</button>` : ''}
      ${inst ? `<button id="nw-uninst" class="danger">${armed.uninst ? 'Tap again: the makers\' networks go back in' : 'Take it out of service'}</button>` : ''}</div>
      <p class="help">${diff() === 'apprentice' ? '"Set it up for me" gives a line network on 10.10.20.x through a managed switch, and each machine its maker\'s own network on A2. ' : ''}The machine makers' setup gives each machine its own network as it ships: Dual-IP, 192.168.1.x on A2 through an 8-port switch, the drives on their parameters, VB1 and RIO1 on their switches. Your line network is yours to set. Until yours is in service the line runs on the makers' networks, with no line network at all.</p>`;
    return s;
  }

  // ---------- Changes ----------
  function update() {
    if (!ctx) { const sd = $('#nw-side'); if (sd) sd.innerHTML = '<p class="mb-meas n">Lay out your line first: the network joins its machines. Open the job board and plan the line.</p>'; return; }
    const C = N.checks(job(), S, ctx);
    const m = $('#nw-map'); if (m) m.innerHTML = mapSVG(C);
    const sd = $('#nw-side'); if (sd) { const y = sd.scrollTop, fo = document.activeElement && sd.contains(document.activeElement) ? document.activeElement.dataset : null; sd.innerHTML = sideHTML(C); sd.scrollTop = y; bindSide(); refocus(fo); }
    status(C);
  }
  // keep the cursor where it was after the side panel redraws (Tab from one address to the next)
  function refocus(fo) {
    if (!fo) return;
    const k = Object.keys(fo)[0]; if (!k) return;
    const x = el.querySelector(`[data-${k.replace(/[A-Z]/g, c => '-' + c.toLowerCase())}="${CSS.escape(fo[k])}"]`); if (x && x.focus) x.focus();
  }
  function status(C) {
    const f = job(), t = N.testOf(f), nb = C ? C.all.filter(c => !c.ok).length : 0, st = $('#nw-status');
    const same = !!N.inService(f) && N.keyOf(N.installed(f)) === N.keyOf(S);
    if (st) {
      const ok = same || (t && t.pass) || (!nb && !t);
      st.className = 'fp-status ' + (testing ? '' : ok ? 'y' : 'n');
      st.textContent = testing ? 'Testing…' : same ? '✓ In service' : t && t.pass ? '✓ Passed its test' : nb ? `✗ ${nb} check${nb > 1 ? 's' : ''} to fix` : t ? '✗ Failed its test' : '✓ Ready to test';
    }
    const tb = $('#nw-test'); if (tb) { tb.disabled = testing || !ctx; tb.title = 'Power it up, check every connection, pull each cable with the line running, then power it off and on'; }
    const ib = $('#nw-install'); if (ib) { ib.disabled = same || !(t && t.pass); ib.textContent = same ? 'In service' : 'Put it in service'; ib.title = same ? 'Your line runs on this network' : t && t.pass ? 'Run your line on this network' : 'It has to pass its test first'; }
  }
  function save() { const g = G(), f = job(); N.setDraft(f, S); f.changed = Date.now(); g.persist(); }
  function edit(fn) { fn(); S = N.full(N.normSys(S), ctx); last = null; save(); update(); }
  function arm(k) { armed[k] = true; update(); setTimeout(() => { if (armed[k]) { armed[k] = false; if (!el.hidden) update(); } }, 3000); }
  // an address box: which setting it is
  function setIp(key, v) {
    const X = S.m[type], L = S.line;
    if (key === 'chmi') L.hmi.ip = v;
    else if (key.startsWith('a1:')) S.m[key.slice(3)].a1 = v;
    else if (key.startsWith('to:')) { L.hmi.to = L.hmi.to || {}; L.hmi.to[key.slice(3)] = v; }
    else if (key === 'a2') X.a2 = v;
    else if (key === 'h:ip') X.hmi.ip = v;
    else if (key === 'h:to') X.hmi.to = v;
    else { const [, id, fld] = key.split(':'); if (X.dev[id]) X.dev[id][fld] = v; }
  }
  function setChip(key, v) {
    const X = S.m[type], L = S.line, [k, id] = key.split(':');
    if (k === 'lsw') L.sw = v;
    else if (k === 'chow') L.hmi.how = v;
    else if (k === 'mode') X.mode = v;
    else if (k === 'msw') X.sw = v;
    else if (k === 'hhow') X.hmi.how = v;
    else if (k === 'dhow') X.dev[id].how = v;
    else if (k === 'fs' && X.dev.VB1) X.dev.VB1.fs = v;
  }

  // ---------- Test, put in service ----------
  function test() {
    if (testing || !ctx) return;
    testing = true; save(); status(N.checks(job(), S, ctx));
    setTimeout(() => {
      const g = G(), f = job(); let r = null;
      try { r = N.commission(f, S, { cache }); } catch (e) { console.error(e); }
      testing = false;
      if (!r) { g.toast('The network test could not run.', 'bad'); update(); return; }
      last = r; N.saveTest(f, r); g.persist();
      g.toast(r.pass ? 'Your network passed its test. Put it in service to run the line on it.' : 'Your network failed its test. The results say what it found.', r.pass ? 'ok' : 'bad');
      update();
      const h = $('#nw-results'); if (h) h.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }, 30);
  }
  const onLine = () => { const g = G(); return !!(g.MACHINES && g.MACHINES.some(m => BT.KINDS.includes(m.st))); };
  function install() {
    const g = G(), f = job(), e = N.install(f);
    if (e) { g.toast(e, 'bad'); return; }
    f.changed = Date.now(); g.persist();
    if (!onLine()) { g.toast('Your network is in service: it goes in with the line when you build it.', 'ok'); update(); return; }
    try { sessionStorage.setItem('plcfactory.boot', 'play'); sessionStorage.setItem('plcfactory.facnet', '1'); } catch (err) { /* ignore */ }
    g.toast('Putting your network in service…', 'ok'); setTimeout(() => location.reload(), 300);
  }
  function uninstall() {
    const g = G(), f = job(); N.uninstall(f); f.changed = Date.now(); g.persist();
    if (!onLine()) { g.toast('Taken out of service: the machine makers\' networks go back in.', 'ok'); update(); return; }
    try { sessionStorage.setItem('plcfactory.boot', 'play'); } catch (e) { /* ignore */ }
    g.toast('Taking your network out of service: the machine makers\' networks go back in…', 'ok'); setTimeout(() => location.reload(), 300);
  }

  // ---------- Input ----------
  function shell() {
    const f = job();
    return `<div class="fp-bar"><b>NETWORK</b><span class="fp-title">${esc(f.name)}: network it</span>${ctx ? `<select id="nw-mach" aria-label="Which machine's network">${ctx.mach.map((cm, i) => `<option value="${cm.t}"${cm.t === type ? ' selected' : ''}>${i + 1}. ${esc(nameOf(cm.t))}</option>`).join('')}</select>` : ''}
      <span class="sp"></span><button id="nw-status" class="fp-status"></button><button id="nw-test" class="primary">Test it</button><button id="nw-install">Put it in service</button><button id="nw-close">Close</button></div>
      <div class="fp-main"><div class="fp-map nw-wrap"><div class="nw-map" id="nw-map"></div></div><div class="fp-side" id="nw-side"></div></div>`;
  }
  function bindShell() {
    $('#nw-close').onclick = close; $('#nw-test').onclick = test; $('#nw-install').onclick = install;
    $('#nw-status').onclick = () => { const c = $('#nw-results') || $('#nw-side .fp-checks li.n') || $('#nw-side .fp-checks'); if (c) c.scrollIntoView({ block: 'center', behavior: 'smooth' }); };
    const pk = $('#nw-mach'); if (pk) pk.onchange = e => setType(e.target.value);
    $('#nw-map').onclick = e => {
      const g = e.target.closest('[data-mach]'); if (g) { setType(g.dataset.mach); const h = $('#nw-side h3:nth-of-type(2)'); if (h) h.scrollIntoView({ block: 'start', behavior: 'smooth' }); return; }
      if (e.target.closest('[data-sec="line"]')) { const sd = $('#nw-side'); if (sd) sd.scrollTo({ top: 0, behavior: 'smooth' }); }
    };
  }
  function bindSide() {
    const s = $('#nw-side'), on = (id, fn) => { const b = s.querySelector('#' + id); if (b) b.onclick = fn; };
    s.querySelectorAll('[data-ch]').forEach(b => b.onclick = () => { const i = b.dataset.ch.lastIndexOf(':'); edit(() => setChip(b.dataset.ch.slice(0, i), b.dataset.ch.slice(i + 1))); });
    s.querySelectorAll('[data-ip]').forEach(x => {
      x.onchange = () => edit(() => setIp(x.dataset.ip, N.normIp(x.value)));
      x.onkeydown = e => { if (e.key === 'Enter') x.blur(); };
    });
    s.querySelectorAll('[data-sw]').forEach(x => { x.onchange = () => edit(() => { const d = S.m[type].dev[x.dataset.sw]; if (d) d.sw = N.normSw(x.value); }); x.onkeydown = e => { if (e.key === 'Enter') x.blur(); }; });
    s.querySelectorAll('[data-mf]').forEach(x => x.onchange = () => edit(() => { const d = S.m[type].dev[x.dataset.mf]; if (d) d.mf = x.checked; }));
    on('nw-suggest', () => { if (!armed.suggest && N.keyOf(S) !== N.keyOf(N.empty())) return arm('suggest'); armed.suggest = false; edit(() => { S = N.suggest(job()); }); });
    on('nw-makers', () => { if (!armed.makers && Object.keys(N.normSys(S).m).length) return arm('makers'); armed.makers = false; edit(() => { S = N.makers(job(), S); }); });
    on('nw-clear', () => { if (!armed.clear) return arm('clear'); armed.clear = false; edit(() => { S = N.empty(); }); });
    on('nw-uninst', () => { if (!armed.uninst) return arm('uninst'); armed.uninst = false; uninstall(); });
  }
  // Keys: T tests, [ and ] the machine before and after, Escape closes
  function key(e) {
    if (/INPUT|SELECT|TEXTAREA/.test((document.activeElement || {}).tagName || '') && e.key !== 'Escape') return;
    if (e.key === 'Escape') { if (/INPUT|SELECT/.test((document.activeElement || {}).tagName || '')) document.activeElement.blur(); else close(); return; }
    if (e.ctrlKey || e.metaKey || !ctx) return;
    if (e.key === 't' || e.key === 'T') { test(); return; }
    if (e.key === '[' || e.key === ']') { const T = ctx.mach.map(c => c.t), i = T.indexOf(type); setType(T[(i + (e.key === ']' ? 1 : T.length - 1)) % T.length]); }
  }

  P.netPlan = { open, close, isOpen, covers, key, state: () => ({ sys: S, type, last, testing, ctx }) };
})(window);
