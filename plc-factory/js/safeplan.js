/* PLC Factory - step 6, Part 4d: "Make it safe", your safety circuits. One machine at a time: read the machine maker's
 * risk assessment (each hazard and the performance level its safety function needs), choose the safety relay SR1, the
 * E-stop's contact blocks, the guard switch GS1 (capper, case packer and palletizer) and the contactors KS1 and KS2, and
 * land the wiring row by row. The drawing is the prints' sheet 4 of your circuit and redraws as you choose. Test it checks
 * the parts against the risk assessment and validates the circuit on the bench, the way a start-up engineer does (safe.js,
 * safety.js validatePlan). Put it in service and the machine on your line runs on your safety circuit: its meter, its
 * prints, its breakdowns and the panel's Safety tab follow it. Saved in save.factory.safety (FORMAT.md, "Your safety
 * circuits (Part 4d)").
 */
(function (root) {
  'use strict';
  const P = root.PLCF, SA = P.SAFE, BT = P.BOTTLE, G = () => P.game;
  if (!SA || !BT || !P.safety || !P.prints) return;
  // look only inside this planner: the sump planner's overlay uses the same element ids (step 6 Part 4e fix)
  const $ = s => el.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
  const el = document.createElement('div'); el.id = 'spln'; el.hidden = true;
  el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Make it safe: your safety circuits');
  document.body.appendChild(el);
  let S = null, type = null, sel = null, armed = {}, last = null, testing = false, walkBack = false, zoom = 1;
  const job = () => G().save.factory;
  const T = () => (P.FACTORY ? P.FACTORY.lineTypes(job()) : BT.TYPES); // (Part 6d) your line's machines
  const nameOf = t => BT.NAMES[t] || t;

  // ---------- The parts, as chips ----------
  const PARTS = [
    ['relay', 'SR1, the safety relay', () => SA.RELAYS, (k, p) => `${k === 'di' ? 'GSR DI' : 'GSR SI'} ${p.cat}`, p => p.price],
    ['es', 'ES1, the E-stop', () => SA.ESTOPS, (k) => k === 'dual' ? 'Two NC contact blocks' : 'One NC contact block', p => p.price],
    ['gst', 'GS1, the guard switch', () => SA.GSWS, (k, p) => p.short, p => p.price, true],
    ['kst', 'KS1 and KS2, the contactors', () => SA.KSTS, (k, p) => p.short, p => 2 * p.price]
  ];
  // what a drawing row stands for: its part's chips (and wiring rows) in the side panel
  const CARD = { 'sf:SR1': 'relay', 'sf:ES1': 'es', 'sf:GS1': 'gst', 'sf:RS1': 'mirror', 'sf:KS1': 'kst', 'sf:KS2': 'kst' };
  const TAG = { relay: 'SR1', es: 'ES1', gst: 'GS1', kst: 'KS1 and KS2' };
  const missLabel = k => TAG[k] || ((SA.ROWS.find(r => r[0] === k) || [])[1] || k).replace(/ (goes to|is fed from|are fed from|is wired from)$/, '').replace(/ \(contact 21-22\)/, '');

  // ---------- Open, close ----------
  function open(t) {
    const g = G(), f = job();
    if (!f) { if (P.factoryUI) P.factoryUI.open('job'); g.toast('First pick what your factory makes, on the job board.'); return; }
    let pick = t && T().includes(t) ? t : null;
    if (!pick) { try { pick = sessionStorage.getItem('plcfactory.safeType'); } catch (e) { /* ignore */ } }
    if (!T().includes(pick)) pick = T().find(x => !SA.inService(f, x)) || T()[0];
    if (document.pointerLockElement) document.exitPointerLock();
    if (g.clearKeys) g.clearKeys();
    for (const o of [P.factoryUI, P.factoryPlan, P.machineBuilder, P.pipePlan, P.airPlan, P.sumpPlan, P.panelPlan, P.pwrPlan]) if (o && o.isOpen && o.isOpen()) o.close();
    if (document.body.classList.contains('term') && g.closeTerm) g.closeTerm();
    walkBack = !!(g.scene && g.scene.mode === 'walk');
    el.hidden = false; document.body.classList.add('spopen');
    setType(pick);
    const b = $('#sp-close'); if (b) b.focus();
  }
  function setType(t) {
    const f = job();
    type = t; sel = null; armed = {}; last = null;
    try { sessionStorage.setItem('plcfactory.safeType', t); } catch (e) { /* ignore */ }
    S = SA.hasDraft(f, t) ? SA.draft(f, t) : SA.installed(f, t) ? SA.normSys(f.safety[t].installed, t) : SA.empty(t);
    el.innerHTML = shell(); bindShell(); update();
  }
  function close() {
    if (el.hidden) return;
    el.hidden = true; document.body.classList.remove('spopen');
    const g = G(), S3 = g.scene;
    if (walkBack && S3 && S3.mode === 'orbit') g.setMode('walk');
  }
  const isOpen = () => !el.hidden;
  const covers = () => !el.hidden;

  // ---------- The drawing ----------
  // Your circuit, with the machine maker's choice where you have not chosen yet (named above the drawing)
  function filled() {
    const mk = SA.makers(type), o = Object.assign({}, mk);
    for (const k of Object.keys(S)) if (S[k] != null) o[k] = S[k];
    return SA.normSys(o, type);
  }
  // a stand-in for the machine, to draw sheet 4 with your circuit (the prints follow m.sfCfg when m.sfDraft is set)
  function stub() {
    const i = T().indexOf(type), M = (G().MACHINES || []).find(m => m.st === type && m.kind === 'station');
    return { id: M ? M.id : P.FACTORY.idOf(type), st: type, name: M ? M.name : `${i + 1}: ${nameOf(type)}`, short: nameOf(type), mod: 'bottling', kind: 'station',
      air: type !== 'palletizer', io: M ? M.io : {}, sfGuard: SA.isGuarded(type), sfCfg: SA.cfgOf(filled(), type), sfDraft: true };
  }
  function mapHTML() {
    const miss = SA.missing(S, type).map(missLabel).filter((x, i, a) => a.indexOf(x) === i);
    return `<p class="sp-note${miss.length ? ' n' : ''}">${miss.length ? `Drawn with the machine maker's choice where you have not chosen yet: ${esc(list(miss))}.` : 'Your circuit, the way you have drawn it. Tap a device to find its choices.'}</p>
      <div class="sp-sheet" style="width:${Math.round(zoom * 100)}%">${P.prints.safetySVG(stub(), sel)}</div>`;
  }

  // ---------- The side panel ----------
  function chips(key, label, cat, short, price, guardOnly) {
    if (guardOnly && !SA.isGuarded(type)) return '';
    const C = cat(), v = S[key];
    return `<div class="sp-part${CARD[sel] === key ? ' cp-selcard' : ''}" data-card="${key}"><p class="mb-lab">${esc(label)}</p><div class="fp-row mb-chips">${Object.keys(C).map(k => `<button data-pt="${key}:${k}" aria-pressed="${v === k}">${esc(short(k, C[k]))} <small>${SA.money(price(C[k]))}</small></button>`).join('')}</div>`
      + (v && C[v] ? `<p class="mb-small"><b>${esc(C[v].name)}.</b> ${esc(C[v].text)}</p>` : '<p class="mb-small">Not chosen yet.</p>') + '</div>';
  }
  function wiringHTML() {
    const rows = SA.rowsFor(S, type);
    return rows.map(r => {
      const k = r[0], v = S[k], card = k === 'es2' ? 'es' : k === 'in2a' || k === 'in2b' ? 'gst' : k === 'ks' ? 'kst' : k;
      return `<div class="sp-wire${CARD[sel] === card ? ' cp-selcard' : ''}" data-card="${k}"><label class="mb-lab" for="sp-w-${k}">${esc(SA.rowLabel(r, S))}</label>
        <select id="sp-w-${k}" data-ws="${k}">${v == null ? '<option value="" selected>Choose…</option>' : ''}${r[2].map(([o, t]) => `<option value="${esc(o)}"${v === o ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></div>`;
    }).join('');
  }
  function sideHTML() {
    const f = job(), H = SA.hazards(type);
    let s = `<h3>The machine maker's risk assessment</h3><ul class="fp-checks sp-haz">${H.map(h => `<li class="na"><b>${h.plr ? `${esc(h.dev)}: PLr ${esc(h.plr)}` : 'Covers'}</b> ${esc(h.what)}</li>`).join('')}</ul>
      <p class="mb-small">PLr is the performance level a safety function has to reach (ISO 13849-1). Your circuit has to reach it on each one.</p>`;
    s += '<h3>The parts</h3>' + PARTS.map(p => chips(...p)).join('');
    s += `<h3>The wiring</h3>${wiringHTML()}<p class="mb-small">S11 and S21 are SR1's pulse test outputs: each channel starts at its own, so SR1 sees a short between them. The inputs are S12/S22 (input 1) and S32/S42 (input 2, GSR DI only).</p>`;
    const C = SA.checks(type, S);
    s += `<h3>Checks</h3><ul class="fp-checks">${C.map(c => `<li class="${c.ok ? 'y' : 'n'}">${esc(c.text)}</li>`).join('')}</ul>`;
    s += testHTML();
    const b = SA.bom(type, S);
    s += `<h3>Parts list</h3><table class="mb-price">${b.rows.map(r => `<tr><td>${r.tag ? `<b>${esc(r.tag)}</b> ` : ''}${esc(r.name)}</td><td>${SA.money(r.price)}</td></tr>`).join('')}<tr class="tot"><td>Total</td><td>${SA.money(b.total)}</td></tr></table>`;
    const inst = SA.installed(f, type), any = Object.keys(S).some(k => k !== 'v' && S[k] != null);
    s += `<div class="fp-acts"><button id="sp-makers">${armed.makers ? 'Tap again: this replaces your circuit' : 'Start from the machine maker\'s drawing'}</button>
      ${any ? `<button id="sp-clear" class="danger">${armed.clear ? 'Tap again to clear every choice' : 'Clear it'}</button>` : ''}
      ${inst ? `<button id="sp-uninst" class="danger">${armed.uninst ? 'Tap again: the machine maker\'s circuit goes back in' : 'Take it out of service'}</button>` : ''}</div>
      <p class="help">${any ? '' : 'Nothing is chosen yet. '}Until you put yours in service, this machine runs on the machine maker's safety circuit. On the line its meter, its prints (sheet 4) and its breakdowns follow the circuit it has.</p>`;
    return s;
  }
  function testHTML() {
    const t = SA.testOf(job(), type);
    if (!last) return t ? `<h3>The test</h3><p class="mb-meas ${t.pass ? 'y' : 'n'}">${t.pass ? 'This circuit passed its validation.' : 'This circuit failed its test.'} Test it again to see each step.</p>` : '';
    const r = last;
    let s = `<h3 id="sp-results">The test: ${r.pass ? 'passed' : 'failed'}</h3><ul class="fp-checks">${r.lines.map(l => `<li class="${l.pass ? 'y' : 'n'}">${esc(l.text)}</li>`).join('')}</ul>`;
    if (r.bench.length) s += `<p class="mb-lab">On the bench, step by step</p><ol class="fp-checks sp-steps">${r.bench.map(l => `<li class="${l.pass ? 'y' : 'n'}">${esc(l.text)}</li>`).join('')}</ol>`;
    return s;
  }

  // ---------- Changes ----------
  function update(light) {
    const m = $('#sp-map'); if (m) { const y = m.scrollTop, x = m.scrollLeft; m.innerHTML = mapHTML(); m.scrollTop = y; m.scrollLeft = x; }
    if (!light) { const sd = $('#sp-side'); if (sd) { const y = sd.scrollTop; sd.innerHTML = sideHTML(); sd.scrollTop = y; bindSide(); } }
    status();
  }
  function status() {
    const f = job(), t = SA.testOf(f, type), bad = SA.checks(type, S).filter(c => !c.ok).length, st = $('#sp-status');
    const same = SA.inService(f, type) && SA.sameAsDraft(f, type) && SA.keyOf(SA.normSys(f.safety[type].installed, type)) === SA.keyOf(SA.normSys(S, type));
    if (st) {
      const ok = same || (t && t.pass) || (!bad && !t);
      st.className = 'fp-status ' + (testing ? '' : ok ? 'y' : 'n');
      st.textContent = testing ? 'Testing…' : same ? '✓ In service' : t && t.pass ? '✓ Passed its test' : bad ? `✗ ${bad} check${bad > 1 ? 's' : ''} to fix` : t ? '✗ Failed its test' : '✓ Ready to test';
    }
    const tb = $('#sp-test'); if (tb) { tb.disabled = testing; tb.title = 'Check the parts against the risk assessment and validate the circuit on the bench'; }
    const ib = $('#sp-install'); if (ib) { ib.disabled = same || !(t && t.pass); ib.textContent = same ? 'In service' : 'Put it in service'; ib.title = same ? 'This machine runs on your safety circuit' : t && t.pass ? 'Run this machine on your safety circuit' : 'It has to pass its test first'; }
    const pk = $('#sp-mach'); if (pk) [...pk.options].forEach(o => { const ok = SA.inService(f, o.value); o.textContent = `${T().indexOf(o.value) + 1}. ${nameOf(o.value)}${ok ? ' ✓' : ''}`; });
  }
  function save() { const g = G(), f = job(); SA.setDraft(f, type, S); S = SA.draft(f, type); f.changed = Date.now(); g.persist(); }
  function edit(fn) { fn(); last = null; save(); update(); }
  function arm(k) { armed[k] = true; update(); setTimeout(() => { if (armed[k]) { armed[k] = false; if (!el.hidden) update(); } }, 3000); }

  // ---------- Test, put in service ----------
  function test() {
    if (testing) return;
    testing = true; save(); status();
    setTimeout(() => {
      const g = G(), f = job(); let r = null;
      try { r = SA.commission(f, type, S); } catch (e) { console.error(e); }
      testing = false;
      if (!r) { g.toast('The safety test could not run.', 'bad'); update(); return; }
      last = r; SA.saveTest(f, type, r); g.persist();
      g.toast(r.pass ? `The ${nameOf(type).toLowerCase()}'s safety circuit passed its validation. Put it in service to run the machine on it.` : 'The safety circuit failed its test. The results say what it found.', r.pass ? 'ok' : 'bad');
      update();
      const h = $('#sp-results'); if (h) h.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }, 30);
  }
  const onLine = () => { const g = G(); return !!(g.MACHINES && g.MACHINES.some(m => m.st === type)); };
  function install() {
    const g = G(), f = job(), e = SA.install(f, type);
    if (e) { g.toast(e, 'bad'); return; }
    f.changed = Date.now(); g.persist();
    if (!onLine()) { g.toast(`Your ${nameOf(type).toLowerCase()}'s safety circuit is in service: it goes in with the machine when you build your line.`, 'ok'); update(); return; }
    try { sessionStorage.setItem('plcfactory.boot', 'play'); sessionStorage.setItem('plcfactory.facsafe', type); } catch (err) { /* ignore */ }
    g.toast('Putting your safety circuit in service…', 'ok'); setTimeout(() => location.reload(), 300);
  }
  function uninstall() {
    const g = G(), f = job(); SA.uninstall(f, type); f.changed = Date.now(); g.persist();
    if (!onLine()) { g.toast('Taken out of service: the machine maker\'s safety circuit goes back in.', 'ok'); update(); return; }
    try { sessionStorage.setItem('plcfactory.boot', 'play'); } catch (e) { /* ignore */ }
    g.toast('Taking your safety circuit out of service: the machine maker\'s goes back in…', 'ok'); setTimeout(() => location.reload(), 300);
  }

  // ---------- Input ----------
  function shell() {
    const f = job();
    return `<div class="fp-bar"><b>SAFETY</b><span class="fp-title">${esc(f.name)}: make it safe</span><select id="sp-mach" aria-label="Which machine's safety circuit">${T().map((t, i) => `<option value="${t}"${t === type ? ' selected' : ''}>${i + 1}. ${esc(nameOf(t))}</option>`).join('')}</select>
      <span class="sp"></span><button id="sp-status" class="fp-status"></button><button id="sp-test" class="primary">Test it</button><button id="sp-install">Put it in service</button><button id="sp-close">Close</button></div>
      <div class="fp-main"><div class="fp-map sp-wrap"><div class="sp-map" id="sp-map"></div><div class="pp-zoom"><button data-zoom="1.25" aria-label="Zoom in">+</button><button data-zoom="0.8" aria-label="Zoom out">−</button><button data-zoom="fit">Fit</button></div></div><div class="fp-side" id="sp-side"></div></div>`;
  }
  function pick(key) {
    sel = sel === key ? null : key; update();
    const c = sel && CARD[sel] && $(`#sp-side [data-card="${CARD[sel]}"]`); if (c) c.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  function bindShell() {
    $('#sp-close').onclick = close; $('#sp-test').onclick = test; $('#sp-install').onclick = install;
    $('#sp-status').onclick = () => { const c = $('#sp-results') || $('#sp-side .fp-checks:not(.sp-haz)'); if (c) c.scrollIntoView({ block: 'start', behavior: 'smooth' }); };
    $('#sp-mach').onchange = e => setType(e.target.value);
    el.querySelectorAll('[data-zoom]').forEach(b => b.onclick = () => { const z = b.dataset.zoom; zoom = z === 'fit' ? 1 : Math.max(1, Math.min(3, zoom * +z)); update(true); });
    $('#sp-map').onclick = e => { const r = e.target.closest('[data-p]'); if (r) pick(r.dataset.p); };
  }
  function bindSide() {
    const s = $('#sp-side'), on = (id, fn) => { const b = s.querySelector('#' + id); if (b) b.onclick = fn; };
    s.querySelectorAll('[data-pt]').forEach(b => b.onclick = () => { const [k, v] = b.dataset.pt.split(':'); edit(() => { S[k] = v; S = SA.normSys(S, type); }); });
    s.querySelectorAll('[data-ws]').forEach(x => x.onchange = () => edit(() => { S[x.dataset.ws] = x.value || null; S = SA.normSys(S, type); }));
    on('sp-makers', () => { const any = Object.keys(S).some(k => k !== 'v' && S[k] != null); if (any && !armed.makers) return arm('makers'); armed.makers = false; edit(() => { S = SA.makers(type); }); });
    on('sp-clear', () => { if (!armed.clear) return arm('clear'); armed.clear = false; sel = null; edit(() => { S = SA.empty(type); }); });
    on('sp-uninst', () => { if (!armed.uninst) return arm('uninst'); armed.uninst = false; uninstall(); });
  }
  // Keys: T tests, [ and ] the machine before and after, Escape lets go of a selected device or closes
  function key(e) {
    if (/INPUT|SELECT|TEXTAREA/.test((document.activeElement || {}).tagName || '') && e.key !== 'Escape') return;
    if (e.key === 'Escape') { if (sel) { sel = null; update(); } else close(); return; }
    if (e.ctrlKey || e.metaKey) return;
    if (e.key === 't' || e.key === 'T') { test(); return; }
    if (e.key === '[' || e.key === ']') { const i = T().indexOf(type); setType(T()[(i + (e.key === ']' ? 1 : T().length - 1)) % T().length]); }
  }

  P.safePlan = { open, close, isOpen, covers, key, state: () => ({ sys: S, type, sel, last, testing, zoom }) };
})(window);
