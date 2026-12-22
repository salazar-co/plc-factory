/* PLC Factory - step 6, Part 6a: "Link it", your line links. One link at a time, from the infeed: the next machine's
 * READY relay, the contact on it your cable lands on (by the numbers on the relay's label) and the cable on the tray.
 * The drawing is the prints' Line links sheet of that link and redraws as you choose. Test it loop-checks every link the
 * way a start-up tech does (link.js commission): READY forced on and off, the next machine in PROG, locked out, the
 * cable unplugged. Put it in service and the line runs on your links: each panel's 24 V view lets you pull a link
 * cable out, and the prints get a Line links sheet. Saved in save.factory.link (FORMAT.md, "Your line links (Part 6a)").
 * (Part 6b) "How it goes" per link: by cable, or over EtherNet/IP once your network is in service (the data type of
 * <Next>_HS and the producer's address in the consumer's I/O tree). Its drawing is the two controllers on the line
 * network, and its loop check sheet reads Ready, RunMode and ConnectionFaulted.
 */
(function (root) {
  'use strict';
  const P = root.PLCF, LK = P.LINK, BT = P.BOTTLE, G = () => P.game;
  if (!LK || !BT) return;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const lc = s => s.charAt(0).toLowerCase() + s.slice(1), cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const el = document.createElement('div'); el.id = 'lkln'; el.hidden = true;
  el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Link the line: your handshake cables');
  document.body.appendChild(el);
  const $ = s => el.querySelector(s);
  let S = null, ctx = null, sel = null, armed = {}, last = null, walkBack = false;
  const job = () => G().save.factory;
  const diff = () => (P.profiles && P.profiles.current() ? P.profiles.current().diff : 'technician');
  const the = t => 'the ' + lc(LK.nameOf(t));
  const linkOf = t => (ctx ? ctx.links.find(l => l.t === t) : null) || null;

  // ---------- Open, close ----------
  function open(t) {
    const g = G(), f = job();
    if (!f) { if (P.factoryUI) P.factoryUI.open('job'); g.toast('First pick what your factory makes, on the job board.'); return; }
    if (!f.layout) { if (P.factoryUI) P.factoryUI.open('job'); g.toast('Plan your line first: the links join its machines.', 'warn'); return; }
    ctx = LK.ctxOf(f);
    if (document.pointerLockElement) document.exitPointerLock();
    if (g.clearKeys) g.clearKeys();
    for (const o of [P.factoryUI, P.factoryPlan, P.machineBuilder, P.pipePlan, P.airPlan, P.sumpPlan, P.panelPlan, P.pwrPlan, P.safePlan, P.netPlan]) if (o && o.isOpen && o.isOpen()) o.close();
    if (document.body.classList.contains('term') && g.closeTerm) g.closeTerm();
    walkBack = !!(g.scene && g.scene.mode === 'walk');
    S = LK.hasDraft(f) ? LK.draft(f) : LK.installed(f) || LK.empty();
    let pick = t; if (!pick) { try { pick = sessionStorage.getItem('plcfactory.linkSel'); } catch (e) { /* ignore */ } }
    sel = linkOf(pick) ? pick : ctx && ctx.links.length ? (ctx.links.find(l => !done(l.t)) || ctx.links[0]).t : null;
    armed = {}; last = null;
    el.hidden = false; document.body.classList.add('lkopen');
    el.innerHTML = shell(); bindShell(); update();
    const b = $('#lk-close'); if (b) b.focus();
  }
  function setSel(t) {
    if (!linkOf(t)) return;
    sel = t; armed = {};
    try { sessionStorage.setItem('plcfactory.linkSel', t); } catch (e) { /* ignore */ }
    const pk = $('#lk-pick'); if (pk) pk.value = t;
    update();
  }
  function close() {
    if (el.hidden) return;
    el.hidden = true; document.body.classList.remove('lkopen');
    const g = G(), S3 = g.scene;
    if (walkBack && S3 && S3.mode === 'orbit') g.setMode('walk');
  }
  const isOpen = () => !el.hidden;
  const covers = () => !el.hidden;

  // ---------- The drawing: the line on top (tap a link), the link you are setting up under it ----------
  const isNet = t => LK.isNet(S.links[t]);
  const done = t => { const x = S.links[t]; return !!x && (LK.isNet(x) ? !!(x.type && x.tree) : !!(x.c && x.cable)); };
  const idOf = l => (isNet(l.t) ? LK.HS_NAME[l.d.t] : l.id);
  // (Part 6b) the addresses on your network in service: each controller's A1
  const a1Of = t => { const N = P.NET, f = job(), s0 = N && N.inService(f) ? N.installed(f) : null; return s0 && s0.m && s0.m[t] ? s0.m[t].a1 || '' : ''; };
  const testedOk = t => !!(last && last.links.find(x => x.t === t && x.pass));
  const testedBad = t => !!(last && last.links.find(x => x.t === t && !x.pass));
  function stripSVG() {
    const n = ctx.mach.length, Wd = 1000, gap = 34, bw = Math.min(118, (Wd - 20 - (n - 1) * gap) / n), x0 = (Wd - n * bw - (n - 1) * gap) / 2, y = 26, bh = 54;
    const txt = (x, yy, t, o = {}) => `<text x="${x}" y="${yy}" class="${o.c || 'lk-t'}"${o.a ? ` text-anchor="${o.a}"` : ''}>${esc(t)}</text>`;
    let s = `<svg viewBox="0 0 ${Wd} 118" preserveAspectRatio="xMidYMin meet" role="img" aria-label="Your line: each machine and the handshake cable from the next one">`;
    ctx.mach.forEach((cm, i) => {
      const x = x0 + i * (bw + gap);
      s += `<g class="lk-m"><rect x="${x}" y="${y}" width="${bw}" height="${bh}" rx="7"/>` + txt(x + bw / 2, y + 22, `${i + 1}`, { a: 'middle', c: 'lk-h' }) + txt(x + bw / 2, y + 40, cap(LK.nameOf(cm.t).replace(/^Bottle /, '')), { a: 'middle' }) + '</g>';
    });
    for (const l of ctx.links) {
      const i = ctx.mach.indexOf(l.u), xa = x0 + i * (bw + gap) + bw, xb = xa + gap, on = l.t === sel, st = testedBad(l.t) ? 'bad' : testedOk(l.t) ? 'ok' : done(l.t) ? 'set' : 'miss', nt = isNet(l.t);
      s += `<g class="lk-l ${st}${on ? ' sel' : ''}${nt ? ' net' : ''}" data-link="${l.t}"><rect x="${xa - 4}" y="${y - 22}" width="${gap + 8}" height="${bh + 44}" class="lk-hit"/>`
        + `<path d="M${xb} ${y + bh / 2} L${xa + 7} ${y + bh / 2}" class="lk-arrow"${nt ? ' stroke-dasharray="4 3"' : ''}/><path d="M${xa + 9} ${y + bh / 2 - 5} L${xa + 2} ${y + bh / 2} L${xa + 9} ${y + bh / 2 + 5}" class="lk-head"/>`
        + txt(xa + gap / 2, y - 8, nt ? 'IP' : l.id.replace('W-', ''), { a: 'middle', c: 'lk-id' })
        + txt(xa + gap / 2, y + bh + 16, st === 'ok' ? '✓' : st === 'bad' ? '✗' : st === 'set' ? '•' : '?', { a: 'middle', c: 'lk-mk' }) + '</g>';
    }
    s += txt(Wd / 2, 114, 'Each arrow is a handshake: READY goes back from a machine to the one before it, by cable or over EtherNet/IP (dashed). Tap one.', { a: 'middle', c: 'lk-lbl' });
    return s + '</svg>';
  }
  function drawHTML() {
    const l = linkOf(sel); if (!l || !P.prints || !P.prints.linkSVG) return '';
    const x = S.links[sel] || {};
    if (LK.isNet(x)) return P.prints.linkSVG({ via: 'net', name: LK.HS_NAME[l.d.t], type: x.type, tree: x.tree, rpi: LK.RPI, uName: LK.nameOf(l.t), dName: LK.nameOf(l.d.t), uIp: a1Of(l.t), dIp: a1Of(l.d.t) }) + netSheetHTML(l, x);
    return P.prints.linkSVG({ id: l.id, c: x.c, cable: x.cable, len: l.len, inD: l.inD, outD: l.outD, uName: LK.nameOf(l.t), dName: LK.nameOf(l.d.t) }) + sheetHTML(l);
  }
  // (Part 6b) the loop check sheet over the network: what the machine before reads at each step, and whether it may feed
  function netSheetHTML(l, x) {
    const r = last && last.links.find(y => y.t === l.t), got = r && r.steps.length && r.steps[0].id !== 'miss' && r.steps[0].id !== 'conn' ? r.steps : null, hs = x.type !== 'dint';
    const b = v => (v === undefined ? '—' : v ? '1' : '0');
    const rows = LK.netStepsOf(l, x.type).map((st, i) => {
      const g = got && got[i], rd = g && g.read;
      return `<tr><td>${esc(st.text)}</td><td>${st.want ? 'Feed' : 'Wait'}</td><td>${rd ? b(rd.ready) : '—'}</td><td>${rd && hs ? b(rd.run) : '—'}</td><td>${rd && hs ? b(rd.faulted) : '—'}</td><td class="${g ? (g.ok ? 'y' : 'n') : ''}">${g ? `${g.got ? 'Feed' : 'Wait'} ${g.ok ? '✓' : '✗'}` : '—'}</td></tr>`;
    }).join('');
    const note = got ? (r.pass ? 'Passed: the machine before feeds only while the next one is ready, in RUN and connected. Sign it off.' : 'Failed: the steps marked ✗ let the machine before feed when it should wait. The side panel says why.')
      : r && r.steps[0] && r.steps[0].id === 'conn' ? 'No connection: the machine before never heard the next one. The side panel says what answered.'
        : r ? 'Not checked: the side panel says what it needs first.' : `Test it to fill in the columns. On the real line: one person forces ${LK.HS_NAME[l.d.t]}${hs ? '.Ready' : '.0'} at ${the(l.d.t)}'s laptop, one watches the tag online at ${the(l.t)}.`;
    return `<div class="lk-sheet"><h4>Loop check sheet: ${esc(LK.HS_NAME[l.d.t])} over EtherNet/IP</h4><table><thead><tr><th>Step</th><th>Should</th><th>Ready</th><th>RunMode</th><th>Conn. faulted</th><th>It did</th></tr></thead><tbody>${rows}</tbody></table><p>${esc(note)}</p></div>`;
  }
  // the loop check sheet for this link, the way a commissioning engineer fills one in: each step, what DS_READY should
  // read, what it read (after a test)
  function sheetHTML(l) {
    const r = last && last.links.find(y => y.t === l.t), got = r && r.steps.length && r.steps[0].id !== 'miss' ? r.steps : null;
    const rows = LK.stepsOf(l).map((st, i) => { const g = got && got[i]; return `<tr><td>${esc(st.text)}</td><td>${st.want ? 'ON' : 'OFF'}</td><td class="${g ? (g.ok ? 'y' : 'n') : ''}">${g ? `${g.got ? 'ON' : 'OFF'} ${g.ok ? '✓' : '✗'}` : '—'}</td></tr>`; }).join('');
    const note = got ? (r.pass ? 'Passed: every step read what it should. Sign it off.' : 'Failed: the steps marked ✗ read the wrong way. The side panel says why.')
      : r ? 'Not checked: pick its contact and its cable first.' : `Test it to fill in the last column. On the real line it is two people: one at ${the(l.d.t)}'s laptop, one watching DS_READY at ${the(l.t)}.`;
    return `<div class="lk-sheet"><h4>Loop check sheet: ${esc(l.id)}</h4><table><thead><tr><th>Step</th><th>DS_READY should read</th><th>It read</th></tr></thead><tbody>${rows}</tbody></table><p>${esc(note)}</p></div>`;
  }

  // ---------- The side panel ----------
  const chips = (key, opts, v) => `<div class="fp-row mb-chips">${opts.map(([k, t, sub]) => `<button data-ch="${esc(key)}:${esc(k)}" aria-pressed="${v === k}">${esc(t)}${sub ? ` <small>${esc(sub)}</small>` : ''}</button>`).join('')}</div>`;
  const checkList = list => `<ul class="fp-checks">${list.map(c => `<li class="${c.ok ? 'y' : 'n'}">${esc(c.text)}</li>`).join('')}</ul>`;
  // the relay's label, as printed on its side: the coil, and the two changeover contacts with the blade at rest
  function relayLabel(dev) {
    const pole = (x, p) => `<path d="M${x} 74 V30 h8 M${x + 60} 74 V30 h-8 M${x + 30} 74 V52 L${x + 9} 32" class="lk-rl"/>`
      + [[x, p * 10 + 2], [x + 30, p * 10 + 1], [x + 60, p * 10 + 4]].map(([cx, k]) => `<circle cx="${cx}" cy="78" r="4" class="lk-rt"/><text x="${cx}" y="94" text-anchor="middle">${k}</text>`).join('');
    return `<svg class="lk-relay" viewBox="0 0 300 100" role="img" aria-label="${esc(dev)}'s label: coil A1-A2, contacts 11 12 14 and 21 22 24">`
      + `<rect x="2" y="2" width="296" height="96" rx="6" class="lk-rb"/><text x="12" y="18" class="lk-h">${esc(dev)}</text>`
      + pole(40, 1) + pole(130, 2)
      + `<circle cx="252" cy="52" r="13" class="lk-rl"/><path d="M252 39 V30 M252 65 V74" class="lk-rl"/><circle cx="252" cy="26" r="4" class="lk-rt"/><circle cx="252" cy="78" r="4" class="lk-rt"/><text x="266" y="30">A1</text><text x="266" y="82">A2</text></svg>`;
  }
  function introHTML() {
    return `<h3>Your line links</h3><p class="mb-small">A link goes by cable (this page), or over EtherNet/IP once your network is in service: the next machine's controller produces a tag and the machine before's consumes it. Over the network both machines' programs change (Your own program, in their terminals).</p><p class="mb-small">Each machine tells the one before it when it can take bottles. Its READY output (O:0/4) pulls in a relay in its own panel, and a contact of that relay, on a cable back to the machine before, switches that machine's own 24 V into its DS_READY input (I:0/7). The contact is dry: neither panel's supply is joined to the other's. Until you link the line, the integrator's temporary cables do this.</p>`;
  }
  function listHTML(C) {
    return `<table class="nw-tab lk-list">${ctx.links.map(l => {
      const x = S.links[l.t] || {}, bad = C.link[l.t] && C.link[l.t].some(r => !r.ok), r = last && last.links.find(y => y.t === l.t);
      return `<tr class="${l.t === sel ? 'sel' : ''}"><td><button class="link" data-pick="${l.t}">${esc(idOf(l))}</button></td><td>${esc(cap(the(l.d.t)))} → ${esc(the(l.t))}</td><td class="${r ? (r.pass ? 'y' : 'n') : bad ? 'n' : 'y'}">${r ? (r.pass ? '✓ passed' : '✗ failed') : bad ? 'to pick' : LK.isNet(x) ? esc(`${LK.HS_TYPES[x.type].name} from ${x.tree}`) : esc(x.c + ', ' + LK.CABLES[x.cable].short)}</td></tr>`;
    }).join('')}</table>`;
  }
  function linkHTML(C) {
    const l = linkOf(sel); if (!l) return '';
    const x = S.links[sel] || {}, D = the(l.d.t), U = the(l.t), cr = l.outD.dev;
    const how = `<p class="mb-lab">How it goes</p>${chips('via', [['cable', `By cable, ${l.id}`], ['net', 'Over EtherNet/IP', LK.HS_NAME[l.d.t]]], LK.isNet(x) ? 'net' : 'cable')}`;
    if (LK.isNet(x)) return netHTML(l, x, C, how);
    let s = `<h3>${esc(l.id)}: ${esc(cap(D))} tells ${esc(U)} it is ready</h3>` + how;
    s += `<p class="mb-small">${esc(cap(D))}'s READY output pulls in ${esc(cr)} in its own panel (coil on X1-${l.outD.term}, line ${l.outD.line}). Your cable takes one of ${esc(cr)}'s contacts back to ${esc(U)}'s panel, where ${esc(U)}'s own +24 V (wire 200) goes out on the black core and comes back on the white one to DS_READY on X1-${l.inD.term}.</p>`;
    s += `<p class="mb-lab">The contact on ${esc(cr)}, by the numbers on its label</p>${relayLabel(cr)}
      <p class="mb-small">The label shows the relay at rest, with its coil off: each blade sits on one side and moves to the other when the coil pulls in. The first number is the pole, 1 or 2.</p>${chips('c', LK.PAIRS.map(p => [p, p]), x.c)}`;
    s += `<p class="mb-lab">The cable: ${l.len} m on the tray, from panel to panel</p>${chips('cable', LK.CABLE_IDS.map(k => [k, LK.CABLES[k].short, LK.money(l.len * LK.CABLES[k].perM)]), x.cable)}
      <p class="mb-small">${x.cable === 'c4' ? 'The spare pair is landed and tagged at both ends: if a core breaks, the fix is moving two wires, not pulling a new cable.' : x.cable === 'c2' ? 'Two cores and nothing spare: a broken core means pulling a new cable.' : `18 AWG TC-ER control cable, on the tray with the network cables. A spare pair costs a little more now.`}</p>`;
    return s + checkList(C.link[sel] || []);
  }
  // (Part 6b) a link over EtherNet/IP: the data type, the producer in the consumer's I/O tree
  function netHTML(l, x, C, how) {
    const D = the(l.d.t), U = the(l.t), nm = LK.HS_NAME[l.d.t], a1 = a1Of(l.d.t);
    let s = `<h3>${esc(nm)}: ${esc(cap(D))} tells ${esc(U)} it is ready over EtherNet/IP</h3>` + how;
    s += `<p class="mb-small">No cable of its own: ${esc(D)}'s controller produces ${esc(nm)} and ${esc(U)}'s consumes it, both through their A1 ports and NC-1's line switch. The same name and data type both ends, at controller scope. ${esc(cap(D))}'s program writes it with READY; ${esc(U)}'s reads it where it had DS_READY, whose terminal then has nothing on it.</p>`;
    s += `<p class="mb-lab">The data type (the same both ends)</p>${chips('type', Object.keys(LK.HS_TYPES).map(k => [k, LK.HS_TYPES[k].short]), x.type)}`;
    if (x.type) s += `<p class="mb-small">${x.type === 'hs' ? `HANDSHAKE is a UDT: ConnectionStatus (CONNECTION_STATUS) first, then Ready (BOOL). Consumed data keeps its last value in PROG and once the connection is lost; RunMode and ConnectionFaulted say when.` : `A plain DINT: bit 0 is Ready, and nothing else. Nothing in it says whether ${esc(D)} is running or still connected.`}</p>`;
    s += `<p class="mb-lab">In ${esc(U)}'s I/O tree: ${esc(D)}'s controller (5069-L320ER) at</p><div class="fp-row"><input class="nw-ip" data-tree="1" value="${esc(x.tree || '')}" placeholder="${esc(a1 || '10.10.20.x')}" inputmode="decimal" autocomplete="off" spellcheck="false" aria-label="${esc(cap(D))}'s address in ${esc(U)}'s I/O tree"></div>
      <p class="mb-small">Its A1 address on the line network (Network it, or the prints' network sheet). RPI ${LK.RPI} ms: how often ${esc(U)} gets it.</p>`;
    return s + checkList(C.link[sel] || []);
  }
  function testHTML() {
    const t = LK.testOf(job());
    if (!last) return t ? `<h3>The loop check</h3><p class="mb-meas ${t.pass ? 'y' : 'n'}">${t.pass ? 'These links passed their loop check.' : 'These links failed their loop check.'} Test them again to see each step.</p>` : '';
    const r = last;
    let s = `<h3 id="lk-results">The loop check: ${r.pass ? 'passed' : 'failed'}</h3><ul class="fp-checks">${r.lines.map(l => `<li class="${l.pass ? 'y' : 'n'}">${esc(l.text)}</li>`).join('')}</ul>`;
    for (const x of r.links) s += `<details class="nw-step"${x.pass ? '' : ' open'}><summary class="${x.pass ? 'y' : 'n'}">${esc(x.title)}</summary><ul class="fp-checks">${x.steps.map(st => `<li class="${st.ok ? 'y' : 'n'}">${esc(st.text)}</li>`).join('')}</ul></details>`;
    return s;
  }
  function sideHTML(C) {
    const f = job();
    let s = introHTML() + listHTML(C) + linkHTML(C) + testHTML();
    const b = LK.bom(f, S);
    if (b.rows.length) s += `<h3>Parts list</h3><table class="mb-price">${b.rows.map(r => `<tr><td>${r.tag ? `<b>${esc(r.tag)}</b> ` : ''}${esc(r.name)}</td><td>${LK.money(r.price)}</td></tr>`).join('')}<tr class="tot"><td>Total</td><td>${LK.money(b.total)}</td></tr></table>`;
    const inst = LK.installed(f), any = Object.keys(S.links).length > 0;
    s += `<div class="fp-acts">${diff() === 'apprentice' ? `<button id="lk-suggest" class="primary">${armed.suggest ? 'Tap again: this replaces your links' : 'Set it up for me'}</button>` : ''}
      ${any ? `<button id="lk-clear" class="danger">${armed.clear ? 'Tap again to clear every link' : 'Clear it'}</button>` : ''}
      ${inst ? `<button id="lk-uninst" class="danger">${armed.uninst ? 'Tap again: the temporary cables go back in' : 'Take them out of service'}</button>` : ''}</div>
      <p class="help">${diff() === 'apprentice' ? '"Set it up for me" lands every cable on 11-14 with a spare pair. ' : ''}You can loop-check a link by hand too: force READY on in the next machine's terminal and watch DS_READY at the machine before.</p>`;
    return s;
  }

  // ---------- Changes ----------
  function update() {
    if (!ctx || !ctx.links.length) { const sd = $('#lk-side'); if (sd) sd.innerHTML = '<p class="mb-meas n">Lay out your line first: the links join its machines. Open the job board and plan the line.</p>'; return; }
    const C = LK.checks(job(), S, ctx);
    const st = $('#lk-strip'); if (st) st.innerHTML = stripSVG();
    // (6b) a link's name follows how it goes: W-303 by cable, Capper_HS over EtherNet/IP
    const pk = $('#lk-pick'); if (pk) [...pk.options].forEach(o => { const l = linkOf(o.value); if (l) o.textContent = `${idOf(l)}: ${LK.nameOf(l.d.t)} to ${lc(LK.nameOf(l.t))}`; });
    const dr = $('#lk-draw'); if (dr) dr.innerHTML = drawHTML();
    const sd = $('#lk-side'); if (sd) { const y = sd.scrollTop; sd.innerHTML = sideHTML(C); sd.scrollTop = y; bindSide(); }
    status(C);
  }
  function status(C) {
    const f = job(), t = LK.testOf(f), nb = C ? C.all.filter(c => !c.ok).length : 0, st = $('#lk-status');
    const same = !!LK.inService(f) && LK.keyOf(LK.installed(f)) === LK.keyOf(S);
    if (st) {
      const ok = same || (t && t.pass) || (!nb && !t);
      st.className = 'fp-status ' + (ok ? 'y' : 'n');
      st.textContent = same ? '✓ In service' : t && t.pass ? '✓ Passed its loop check' : nb ? `✗ ${nb} to pick` : t ? '✗ Failed its loop check' : '✓ Ready to test';
    }
    const tb = $('#lk-test'); if (tb) { tb.disabled = !ctx; tb.title = 'Loop-check every link: READY forced on and off, the next machine in PROG, locked out, the cable unplugged'; }
    const ib = $('#lk-install'); if (ib) { ib.disabled = same || !(t && t.pass); ib.textContent = same ? 'In service' : 'Put them in service'; ib.title = same ? 'Your line runs on these links' : t && t.pass ? 'Run your line on these links' : 'They have to pass the loop check first'; }
  }
  function save() { const g = G(), f = job(); LK.setDraft(f, S); f.changed = Date.now(); g.persist(); }
  function edit(fn) { fn(); S = LK.normSys(S); last = null; save(); update(); }
  function arm(k) { armed[k] = true; update(); setTimeout(() => { if (armed[k]) { armed[k] = false; if (!el.hidden) update(); } }, 3000); }
  function setChip(key, v) {
    let x = S.links[sel] = S.links[sel] || {};
    // (Part 6b) how it goes: the other way's picks go (normSys keeps only the ones that way uses)
    if (key === 'via') { if (v === 'net' && !LK.isNet(x)) x = S.links[sel] = { via: 'net' }; else if (v === 'cable' && LK.isNet(x)) x = S.links[sel] = {}; return; }
    if (key === 'type' && LK.HS_TYPES[v]) x.type = v;
    if (key === 'c' && LK.PAIRS.includes(v)) x.c = v;
    if (key === 'cable' && LK.CABLES[v]) x.cable = v;
  }

  // ---------- Test, put in service ----------
  function test() {
    if (!ctx) return;
    save();
    const g = G(), f = job(); let r = null;
    try { r = LK.commission(f, S); } catch (e) { console.error(e); }
    if (!r) { g.toast('The loop check could not run.', 'bad'); update(); return; }
    last = r; LK.saveTest(f, r); g.persist();
    g.toast(r.pass ? 'Every link passed its loop check. Put them in service to run the line on them.' : 'The loop check failed. The results say what each link did.', r.pass ? 'ok' : 'bad');
    update();
    const h = $('#lk-results'); if (h) h.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  const onLine = () => { const g = G(); return !!(g.MACHINES && g.MACHINES.some(m => BT.TYPES.includes(m.st))); };
  function install() {
    const g = G(), f = job(), e = LK.install(f);
    if (e) { g.toast(e, 'bad'); return; }
    f.changed = Date.now(); g.persist();
    if (!onLine()) { g.toast('Your links are in service: they go in with the line when you build it.', 'ok'); update(); return; }
    try { sessionStorage.setItem('plcfactory.boot', 'play'); sessionStorage.setItem('plcfactory.faclink', '1'); } catch (err) { /* ignore */ }
    g.toast('Putting your links in service…', 'ok'); setTimeout(() => location.reload(), 300);
  }
  function uninstall() {
    const g = G(), f = job(); LK.uninstall(f); f.changed = Date.now(); g.persist();
    if (!onLine()) { g.toast('Taken out of service: the integrator\'s temporary cables go back in.', 'ok'); update(); return; }
    try { sessionStorage.setItem('plcfactory.boot', 'play'); } catch (e) { /* ignore */ }
    g.toast('Taking your links out of service: the integrator\'s temporary cables go back in…', 'ok'); setTimeout(() => location.reload(), 300);
  }

  // ---------- Input ----------
  function shell() {
    const f = job();
    return `<div class="fp-bar"><b>LINKS</b><span class="fp-title">${esc(f.name)}: link the line</span>${ctx && ctx.links.length ? `<select id="lk-pick" aria-label="Which link">${ctx.links.map(l => `<option value="${l.t}"${l.t === sel ? ' selected' : ''}>${esc(idOf(l))}: ${esc(LK.nameOf(l.d.t))} to ${esc(lc(LK.nameOf(l.t)))}</option>`).join('')}</select>` : ''}
      <span class="sp"></span><button id="lk-status" class="fp-status"></button><button id="lk-test" class="primary">Test it</button><button id="lk-install">Put them in service</button><button id="lk-close">Close</button></div>
      <div class="fp-main"><div class="fp-map lk-wrap"><div class="lk-strip" id="lk-strip"></div><div class="lk-draw" id="lk-draw"></div></div><div class="fp-side" id="lk-side"></div></div>`;
  }
  function bindShell() {
    $('#lk-close').onclick = close; $('#lk-test').onclick = test; $('#lk-install').onclick = install;
    $('#lk-status').onclick = () => { const c = $('#lk-results') || $('#lk-side .fp-checks li.n') || $('#lk-side .fp-checks'); if (c) c.scrollIntoView({ block: 'center', behavior: 'smooth' }); };
    const pk = $('#lk-pick'); if (pk) pk.onchange = e => setSel(e.target.value);
    $('#lk-strip').onclick = e => { const g = e.target.closest('[data-link]'); if (g) setSel(g.dataset.link); };
  }
  function bindSide() {
    const s = $('#lk-side'), on = (id, fn) => { const b = s.querySelector('#' + id); if (b) b.onclick = fn; };
    s.querySelectorAll('[data-ch]').forEach(b => b.onclick = () => { const i = b.dataset.ch.indexOf(':'); edit(() => setChip(b.dataset.ch.slice(0, i), b.dataset.ch.slice(i + 1))); });
    s.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => setSel(b.dataset.pick));
    s.querySelectorAll('[data-tree]').forEach(x => {
      x.onchange = () => edit(() => { const y = S.links[sel]; if (y && LK.isNet(y)) y.tree = P.NET ? P.NET.normIp(x.value) : x.value.trim(); });
      x.onkeydown = e => { if (e.key === 'Enter') x.blur(); };
    });
    on('lk-suggest', () => { if (!armed.suggest && Object.keys(S.links).length) return arm('suggest'); armed.suggest = false; edit(() => { S = LK.suggest(job()); }); });
    on('lk-clear', () => { if (!armed.clear) return arm('clear'); armed.clear = false; edit(() => { S = LK.empty(); }); });
    on('lk-uninst', () => { if (!armed.uninst) return arm('uninst'); armed.uninst = false; uninstall(); });
  }
  // Keys: T tests, [ and ] the link before and after, Escape closes
  function key(e) {
    if (/INPUT|SELECT|TEXTAREA/.test((document.activeElement || {}).tagName || '') && e.key !== 'Escape') return;
    if (e.key === 'Escape') { if (/INPUT|SELECT/.test((document.activeElement || {}).tagName || '')) document.activeElement.blur(); else close(); return; }
    if (e.ctrlKey || e.metaKey || !ctx || !ctx.links.length) return;
    if (e.key === 't' || e.key === 'T') { test(); return; }
    if (e.key === '[' || e.key === ']') { const T = ctx.links.map(l => l.t), i = T.indexOf(sel); setSel(T[(i + (e.key === ']' ? 1 : T.length - 1)) % T.length]); }
  }

  P.linkPlan = { open, close, isOpen, covers, key, state: () => ({ sys: S, sel, last, ctx }) };
})(window);
