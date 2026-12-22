/* PLC Factory - step 6, Part 4a: "Wire the machines", your own control panels. One machine at a time: pick its 24 V
 * supply PS1 and the fuses F2 (sensors and inputs) and F3 (outputs), each sensor's output type and each pushbutton's
 * contact block, set up the analog channel, and land every field wire on the terminal strip X1, the +24 V and 0 V rows
 * or the analog inputs. Two views of the same panel: the Panel drawing (tap a wire end at a device, then the terminal
 * it goes on) and the Wiring table (a list to pick from, quick on a phone). The panel shop has already wired each X1
 * terminal to its card point, as on the machine maker's I/O list. Test it switches the panel on, checks every input and
 * output on its own (the I/O checkout) and runs the machine on the bench with the maker's program through your wiring
 * (panel.js). Put it in service and the machine on your line runs on your panel: its meter, its prints and its
 * breakdowns are your wiring. Saved in save.factory.panels (FORMAT.md, "Your control panels (Part 4a)").
 */
(function (root) {
  'use strict';
  const P = root.PLCF, PN = P.PANEL, F = P.FACTORY, BT = P.BOTTLE, G = () => P.game;
  if (!PN || !F || !BT) return;
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const clone = o => JSON.parse(JSON.stringify(o));
  const n1 = v => (Math.round(v * 10) / 10).toString();
  const el = document.createElement('div'); el.id = 'cpln'; el.hidden = true;
  el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Wire the machines: your control panels');
  document.body.appendChild(el);
  let S = null, type = null, D = [], view = 'panel', sel = null, tsel = null, armed = {}, last = null, testing = false, walkBack = false, vb = null, Lay = null, drag = null;
  const job = () => G().save.factory;
  // (Part 4f) UCP-1, the utilities panel, comes after the machines once your product piping is in service: its I/O list
  // follows what you piped, and the integrator (not a machine maker) drew it and wrote its program
  const UT = () => P.UTIL;
  const utilOK = () => !!(UT() && job() && UT().plan(job()));
  const T = () => (P.FACTORY ? P.FACTORY.lineTypes(job()) : BT.TYPES).concat(utilOK() ? [UT().TYPE] : []); // (Part 6d) your line's machines
  const isU = t => !!(UT() && t === UT().TYPE);
  const nameOf = t => (isU(t) ? 'Utilities panel UCP-1' : BT.NAMES[t] || t);
  const maker = () => (isU(type) ? 'the integrator\'s' : 'the machine maker\'s');
  const wn = w => w.name.split(' (')[0].split(',')[0];
  const wireOf = key => { const i = key.lastIndexOf(':'), tag = key.slice(0, i), k = key.slice(i + 1), d = D.find(x => x.tag === tag); return d ? { d, w: d.wl.find(x => x.k === k) } : null; };

  // ---------- Open, close ----------
  function open(t) {
    const g = G(), f = job();
    if (!f) { if (P.factoryUI) P.factoryUI.open('job'); g.toast('First pick what your factory makes, on the job board.'); return; }
    let pick = t && T().includes(t) ? t : null;
    if (!pick) { try { pick = sessionStorage.getItem('plcfactory.panelType'); } catch (e) { /* ignore */ } }
    if (!T().includes(pick)) pick = T().find(x => !PN.inService(f, x)) || T()[0];
    if (document.pointerLockElement) document.exitPointerLock();
    if (g.clearKeys) g.clearKeys();
    for (const o of [P.factoryUI, P.factoryPlan, P.machineBuilder, P.pipePlan, P.airPlan, P.sumpPlan, P.pwrPlan, P.safePlan]) if (o && o.isOpen && o.isOpen()) o.close();
    if (document.body.classList.contains('term') && g.closeTerm) g.closeTerm();
    walkBack = !!(g.scene && g.scene.mode === 'walk');
    el.hidden = false; document.body.classList.add('cpopen');
    setType(pick);
    const b = $('#cp-close'); if (b) b.focus();
  }
  function setType(t) {
    const f = job();
    type = t; sel = null; tsel = null; armed = {}; last = null; drag = null;
    try { sessionStorage.setItem('plcfactory.panelType', t); } catch (e) { /* ignore */ }
    D = PN.devsFor(f, t);
    S = PN.hasDraft(f, t) ? PN.draft(f, t) : PN.installed(f, t) ? PN.normSys(f.panels[t].installed, t) : PN.empty(t);
    Lay = layout(); vb = [0, 0, Lay.W, Lay.H];
    el.innerHTML = shell(); bindShell(); update();
  }
  function close() {
    if (el.hidden) return;
    el.hidden = true; drag = null; document.body.classList.remove('cpopen');
    const g = G(), S3 = g.scene;
    if (walkBack && S3 && S3.mode === 'orbit') g.setMode('walk');
  }
  const isOpen = () => !el.hidden;
  const covers = () => !el.hidden;

  // ---------- The panel drawing (drawing units: about a pixel at full size) ----------
  const TP = 20, SY = 160, TH = 56, DY = 330, DH = 52, DW = 52, DG = 8;
  function layout() {
    const terms = PN.terminals(D), cnt = v => D.reduce((s, d) => s + d.wl.filter(w => w.ok === v).length, 0);
    const n24 = Math.max(4, cnt('24') + 1), n0 = Math.max(4, cnt('0') + 1);
    const xs = terms.filter(t => /^X/.test(t.id)), ais = terms.filter(t => /^AI/.test(t.id)), aos = terms.filter(t => /^A[OR]/.test(t.id)), pos = { 24: [], 0: [] }, grp = {};
    let x = 24;
    grp['24'] = x; for (let i = 0; i < n24; i++) { pos['24'].push(x + TP / 2); x += TP; } grp['24e'] = x; x += 12;
    grp['0'] = x; for (let i = 0; i < n0; i++) { pos['0'].push(x + TP / 2); x += TP; } grp['0e'] = x; x += 12;
    grp.X = x; for (const t of xs) { pos[t.id] = [x + TP / 2]; x += TP; } grp.Xe = x;
    if (ais.length) { x += 12; grp.AI = x; for (const t of ais) { pos[t.id] = [x + TP / 2]; x += TP; } grp.AIe = x; }
    // (Part 5b) the OF4's channels: + and return side by side
    if (aos.length) { x += 12; grp.AO = x; for (const t of aos) { pos[t.id] = [x + TP / 2]; x += TP; } grp.AOe = x; }
    const dpos = {}; let dx = 24;
    for (const d of D) { dpos[d.tag] = dx; dx += DW + DG; }
    const W = Math.max(x + 24, dx + 16, 470), H = DY + DH + 28;
    return { terms, xs, ais, aos, pos, grp, dpos, W, H, analog: ais.length > 0, aout: aos.length > 0 };
  }
  // where each wire ends: its terminal (24 and 0 take the next free terminal in their row)
  function ends() {
    const used = { 24: 0, 0: 0 }, out = {};
    for (const d of D) for (const w of d.wl) {
      const key = d.tag + ':' + w.k, t = S.w[key]; if (!t) continue;
      const p = Lay.pos[t]; if (!p) continue;
      if (t === '24' || t === '0') { out[key] = [p[Math.min(used[t], p.length - 1)], t]; used[t]++; } else out[key] = [p[0], t];
    }
    return out;
  }
  function stubs(d) { const x0 = Lay.dpos[d.tag], n = d.wl.length; return d.wl.map((w, i) => x0 + DW * (i + 1) / (n + 1)); }
  function panelSVG() {
    const o = [], L = Lay, g = L.grp, W = L.W, E = ends();
    const PS = PN.PSU[S.psu], rate = v => (v ? PN.fmtA(v) : 'empty');
    o.push(`<rect x="8" y="8" width="${W - 16}" height="244" rx="6" class="cp-plate"/>`);
    o.push(`<rect x="16" y="118" width="${W - 32}" height="18" class="cp-duct"/><text x="${W - 22}" y="131" class="cp-tiny" text-anchor="end">wire duct</text>`);
    // PS1, the fuses, the controller and its cards
    o.push(`<g data-part="psu" class="cp-hot"><rect x="24" y="24" width="90" height="80" rx="4" class="cp-box${S.psu ? '' : ' cp-missing'}"/><text x="69" y="52" class="cp-name" text-anchor="middle">PS1</text>
      <text x="69" y="70" class="cp-small" text-anchor="middle">${PS ? '24 V DC ' + esc(PN.fmtA(PS.A)) : 'not fitted'}</text><text x="69" y="86" class="cp-tiny" text-anchor="middle">${PS ? Math.round(PS.A * 24) + ' W' : 'pick one'}</text></g>`);
    for (const [F2, x, r] of [['F2', 130, S.f2], ['F3', 162, S.f3]]) o.push(`<g data-part="${F2.toLowerCase()}" class="cp-hot"><rect x="${x}" y="30" width="24" height="66" rx="3" class="cp-fuse${r ? '' : ' cp-missing'}"/>${r ? `<rect x="${x + 7}" y="42" width="10" height="42" rx="2" class="cp-cart"/>` : ''}<text x="${x + 12}" y="110" class="cp-small" text-anchor="middle">${F2}</text><text x="${x + 12}" y="22" class="cp-tiny" text-anchor="middle">${esc(rate(r))}</text></g>`);
    o.push(`<rect x="204" y="24" width="66" height="80" rx="4" class="cp-cpu"/><text x="237" y="52" class="cp-small" text-anchor="middle">L320ER</text><text x="237" y="68" class="cp-tiny" text-anchor="middle">CompactLogix</text>`);
    const cards = [['IB16', 'in'], ['OB16', 'out']].concat(L.analog || L.aout ? [['IF8', 'ana']] : [], L.aout ? [['OF4', 'aout']] : []);
    cards.forEach(([c], i) => { const x = 278 + i * 44; o.push(`<rect x="${x}" y="24" width="40" height="80" rx="3" class="cp-card"/><text x="${x + 20}" y="40" class="cp-tiny" text-anchor="middle">Slot ${i + 1}</text><text x="${x + 20}" y="60" class="cp-small" text-anchor="middle">${c}</text>`); });
    // the panel shop's wiring: PS1 + to the fuses, wire 200 to the +24 V row, wire 300 to the output card, 0 V
    const c24 = (g['24'] + g['24e']) / 2, c0 = (g['0'] + g['0e']) / 2;
    o.push(`<path d="M44 24 V14 H142 V30 M142 14 H174 V30" class="cp-int"/><text x="40" y="34" class="cp-tiny">+</text><text x="88" y="34" class="cp-tiny">−</text>`);
    o.push(`<path d="M142 96 V124 H${c24} V${SY}" class="cp-int"/><text x="146" y="118" class="cp-tiny">200</text>`);
    o.push(`<path d="M174 96 V128 H342 V104" class="cp-int"/><text x="346" y="116" class="cp-tiny">300</text>`);
    o.push(`<path d="M94 104 V132 H${c0} V${SY}" class="cp-int cp-0v"/><path d="M298 104 V130" class="cp-int cp-0v"/>`);
    for (const t of L.xs) if (!t.spare) o.push(`<line x1="${L.pos[t.id][0]}" y1="${SY}" x2="${L.pos[t.id][0]}" y2="136" class="cp-pre"/>`);
    for (const t of L.ais.concat(L.aos)) o.push(`<line x1="${L.pos[t.id][0]}" y1="${SY}" x2="${L.pos[t.id][0]}" y2="136" class="cp-pre"/>`);
    // the terminal strip
    const busy = {}; for (const k in E) busy[E[k][1]] = (busy[E[k][1]] || 0) + 1;
    const term = (x, id, cls, label, title) => `<g data-t="${id}" class="cp-term ${cls}${tsel === id ? ' sel' : ''}"><rect x="${x - TP / 2 + 1}" y="${SY}" width="${TP - 2}" height="${TH}" rx="2"/><circle cx="${x}" cy="${SY + 14}" r="4" class="cp-screw"/><circle cx="${x}" cy="${SY + TH - 12}" r="4" class="cp-screw"/>${label ? `<text x="${x}" y="${SY + TH / 2 + 3}" class="cp-tnum" text-anchor="middle">${esc(label)}</text>` : ''}<title>${esc(title)}</title></g>`;
    L.pos['24'].forEach(x => o.push(term(x, '24', 'cp-p24', '', '+24 V (wire 200, after F2)')));
    L.pos['0'].forEach(x => o.push(term(x, '0', 'cp-p0', '', '0 V (DC common)')));
    for (const t of L.xs) o.push(term(L.pos[t.id][0], t.id, t.spare ? 'cp-spare' : t.isIn ? 'cp-in' : 'cp-out', String(t.n), `${t.name}: ${t.spare ? 'spare' : t.note + (t.isIn ? ' (input card)' : ' (output card)')}${t.none ? ', nothing on your build' : ''}${busy[t.id] > 1 ? ', ' + busy[t.id] + ' wires on it' : ''}`));
    for (const t of L.ais) o.push(term(L.pos[t.id][0], t.id, 'cp-ai', String(t.ai), `${t.name}: ${t.note}, set up for ${PN.aiCfg(S, t.ai) === 'V' ? '0-10 V' : '4-20 mA'}`));
    for (const t of L.aos) o.push(term(L.pos[t.id][0], t.id, 'cp-ai', t.ao !== undefined ? t.ao + '+' : t.ar + '−', `${t.name}: ${t.note}, 4-20 mA`));
    o.push(`<path d="M${g['24']} ${SY} H${g['24e']}" class="cp-jump cp-j24"/><path d="M${g['0']} ${SY} H${g['0e']}" class="cp-jump cp-j0"/>`);
    const glbl = (a, b, t) => `<text x="${(a + b) / 2}" y="${SY - 6}" class="cp-glbl" text-anchor="middle">${t}</text>`;
    o.push(glbl(g['24'], g['24e'], '+24 V'), glbl(g['0'], g['0e'], '0 V'), glbl(g.X, g.Xe, 'X1'));
    if (L.analog) o.push(glbl(g.AI, g.AIe, 'AI (IF8)'));
    if (L.aout) o.push(glbl(g.AO, g.AOe, 'AO (OF4)'));
    for (const id in busy) if (busy[id] > 1 && id !== '24' && id !== '0') { const x = L.pos[id][0]; o.push(`<circle cx="${x}" cy="${SY - 18}" r="7" class="cp-warn"/><text x="${x}" y="${SY - 14}" class="cp-warnt" text-anchor="middle">${busy[id]}</text>`); }
    o.push(`<line x1="8" y1="252" x2="${W - 8}" y2="252" class="cp-gland"/>`);
    // the field devices and their wires
    for (const d of D) {
      const x0 = L.dpos[d.tag], xs = stubs(d), kind = d.analog || d.aout ? 'ana' : d.hmi || d.none ? 'nowire' : d.isIn ? 'in' : 'out';
      o.push(`<g class="cp-dev cp-${kind}"><rect x="${x0}" y="${DY}" width="${DW}" height="${DH}" rx="5"/><text x="${x0 + DW / 2}" y="${DY + 22}" class="cp-name" text-anchor="middle">${esc(d.hmi ? 'HMI' : d.dev)}</text><text x="${x0 + DW / 2}" y="${DY + 37}" class="cp-tiny" text-anchor="middle">${esc(d.tag.length > 9 ? d.tag.slice(0, 8) + '…' : d.tag)}</text>${d.pb || d.three ? `<text x="${x0 + DW / 2}" y="${DY + 48}" class="cp-tiny cp-opt" text-anchor="middle">${esc(PN.choiceOf(S, d).toUpperCase())}</text>` : ''}<title>${esc(d.dev + ' ' + d.tag + ': ' + d.what)}</title></g>`);
      d.wl.forEach((w, i) => {
        const key = d.tag + ':' + w.k, sx = xs[i], e = E[key], on = sel === key;
        let path;
        if (e) { const tx = e[0], ty = SY + TH - 12; path = `M${n1(sx)} ${DY} V${DY - 8} C${n1(sx)} ${DY - 60} ${n1(tx)} ${ty + 70} ${n1(tx)} ${ty}`; }
        else path = `M${n1(sx)} ${DY} V${DY - 8} c0 -12 8 -14 9 -24`;
        o.push(`<g data-w="${esc(key)}" class="cp-wire${on ? ' sel' : ''}${e ? '' : ' loose'}"><path d="${path}" class="cp-hit"/>${on ? `<path d="${path}" class="cp-halo"/>` : ''}<path d="${path}" class="cp-edge"/><path d="${path}" class="cp-cond" style="stroke:${w.c}"/>${e ? `<circle cx="${n1(e[0])}" cy="${SY + TH - 12}" r="3" class="cp-ferrule" style="fill:${w.c}"/>` : `<circle cx="${n1(sx + 9)}" cy="${DY - 32}" r="3.2" class="cp-end" style="stroke:${w.c}"/>`}<rect x="${n1(sx - 7)}" y="${DY - 14}" width="14" height="18" class="cp-stubhit"/><title>${esc(d.dev + ' ' + w.name + (e ? ': on ' + PN.termName(S.w[key], D) : ': not landed'))}</title></g>`);
      });
    }
    return o.join('');
  }

  // ---------- The wiring table ----------
  function opts(cur) {
    const o = [`<option value=""${!cur ? ' selected' : ''}>Not landed</option>`, `<option value="24"${cur === '24' ? ' selected' : ''}>+24 V (wire 200)</option>`, `<option value="0"${cur === '0' ? ' selected' : ''}>0 V</option>`];
    for (const t of Lay.xs) o.push(`<option value="${t.id}"${cur === t.id ? ' selected' : ''}>${esc(t.name + ' · ' + (t.spare ? 'spare' : t.note + (t.isIn ? ' in' : ' out')))}</option>`);
    for (const t of Lay.ais) o.push(`<option value="${t.id}"${cur === t.id ? ' selected' : ''}>${esc(t.name + ' · ' + t.note)}</option>`);
    return o.join('');
  }
  function tableHTML() {
    let s = '<div class="cp-tab"><table><thead><tr><th>Device</th><th>Wire</th><th>Lands on</th></tr></thead><tbody>';
    for (const d of D) {
      const head = `<b>${esc(d.hmi ? 'HMI' : d.dev)}</b> <span class="cp-tag">${esc(d.tag)}</span><small>${esc(d.what)}${d.pb || d.three ? ' · ' + PN.choiceOf(S, d).toUpperCase() : ''}</small>`;
      if (!d.wl.length) { s += `<tr class="cp-nw"><td>${head}</td><td colspan="2"><small>No wire.</small></td></tr>`; continue; }
      d.wl.forEach((w, i) => {
        const key = d.tag + ':' + w.k;
        s += `<tr${i === d.wl.length - 1 ? ' class="cp-last"' : ''}>${i === 0 ? `<td rowspan="${d.wl.length}">${head}</td>` : ''}<td><i class="cp-sw" style="background:${w.c}"></i>${esc(w.name)}</td><td><select data-ws="${esc(key)}" aria-label="${esc(d.dev + ' ' + w.name + ' lands on')}">${opts(S.w[key])}</select></td></tr>`;
      });
    }
    return s + '</tbody></table></div>';
  }

  // ---------- The side panel ----------
  const chipRow = (attr, list, cur, label) => `<div class="fp-row mb-chips">${list.map(([v, t]) => `<button data-${attr}="${v}" aria-pressed="${String(cur) === String(v)}"${label ? ` aria-label="${esc(label + ' ' + t)}"` : ''}>${esc(t)}</button>`).join('')}</div>`;
  function sideHTML() {
    const f = job(), Lds = PN.loadsOf(D);
    let s = '';
    if (sel) {
      const x = wireOf(sel);
      if (x) s += `<div class="fp-sel cp-selcard"><p><b>${esc(x.d.dev)} ${esc(x.w.name)}</b> <small>${esc(x.d.tag)}</small></p><p class="mb-small">${S.w[sel] ? 'On ' + esc(PN.termName(S.w[sel], D)) + '.' : 'Not landed.'} Tap the terminal it goes on.</p><div class="fp-row">${S.w[sel] ? '<button id="cp-off">Take it off</button>' : ''}<button id="cp-unsel">Done</button></div></div>`;
    } else if (tsel) {
      const t = Lay.terms.find(x => x.id === tsel), on = [];
      for (const d of D) for (const w of d.wl) if (S.w[d.tag + ':' + w.k] === tsel) on.push(`${d.dev} ${wn(w)}`);
      if (t) s += `<div class="fp-sel cp-selcard"><p><b>${esc(t.name)}</b></p><p class="mb-small">${t.id === '24' ? 'The +24 V row, fed by wire 200 from F2. Every device that needs +24 V lands here.' : t.id === '0' ? 'The 0 V row (DC common, PS1 −). Returns from coils and 3-wire sensors land here.' : t.spare ? 'A spare terminal: nothing on the card behind it.' : /^AI/.test(t.id) ? `Prewired to ${esc(t.note.replace(' in', ''))} on the analog card, set up for ${PN.aiCfg(S, t.ai) === 'V' ? '0-10 V' : '4-20 mA'}.` : `Prewired to ${esc(t.note.split(' ')[0])} on the ${t.isIn ? 'input' : 'output'} card: ${esc(t.tag)}${t.none ? ' (nothing on your build does this job)' : ''}.`} ${on.length ? 'On it: ' + esc(on.join(', ')) + '.' : 'Nothing on it.'}</p><p class="mb-small">To land a wire, tap its end at the device first.</p></div>`;
    }
    s += isU(type)
      ? `<p class="help">UCP-1 runs the utilities: the integrator drew it from what you piped (the pump's starter, the valves' switch tops and solenoids, the tank's level switches, the transmitters, and the compressors' and CP-301's contacts), and its 120 V comes from LP-1. It has the same controller, cards, PS1 and fuses as a machine panel, and the panel shop has wired each X1 terminal to its card point, as on the integrator's I/O list. You pick the parts and land the field wires.${view === 'panel' ? ' Tap a wire end at a device, then the terminal it goes on.' : ''}</p>`
      : `<p class="help">Every machine has a control panel: the CompactLogix controller and its I/O cards, PS1 and the fuses. The panel shop has wired each X1 terminal to its card point, as on the machine maker's I/O list. You pick the parts and land the field wires from each device.${view === 'panel' ? ' Tap a wire end at a device, then the terminal it goes on.' : ''}</p>`;
    if (!Object.keys(S.w).length && !S.psu) s += `<button class="fp-start" id="cp-start">Start from ${maker()} drawing</button>`;
    // parts
    s += `<div class="fp-sel"><p><b>PS1: the 24 V supply</b></p><div class="pp-pumps">${PN.PSU_IDS.map(k => { const x = PN.PSU[k]; return `<button data-psu="${k}" aria-pressed="${S.psu === k}"><b>${esc(PN.fmtA(x.A))}</b><small>${Math.round(x.A * 24)} W · ${PN.money(x.price)}</small></button>`; }).join('')}</div>
      <p class="mb-small">PS1 feeds the controller, its cards and the HMI (${esc(PN.fmtA(PN.BASE_A))}), every input through F2 and every output through F3. With everything on at once this panel draws ${esc(PN.fmtA(Lds.total))}. Past its rating a supply limits its current, and its 24 V sags.</p></div>`;
    const fz = PN.FUSES.map(a => [a, PN.fmtA(a)]);
    s += `<div class="fp-sel"><p><b>F2 and F3: the fuses</b></p><p class="mb-lab">F2: sensors and inputs (${esc(PN.fmtA(Lds.f2))} with everything on)</p>${chipRow('f2', fz, S.f2, 'F2')}<p class="mb-lab">F3: the outputs (${esc(PN.fmtA(Lds.f3))} with everything on)</p>${chipRow('f3', fz, S.f3, 'F3')}
      <p class="mb-small">A fuse protects the wire after it: F2 the 22 AWG sensor cordsets (${esc(PN.fmtA(PN.WIRE_A.F2))} at most), F3 the 18 AWG output wiring (${esc(PN.fmtA(PN.WIRE_A.F3))}). Big enough for its load plus 25%, no bigger than its wire.</p></div>`;
    // devices with a choice
    const ch = D.filter(d => d.three || d.pb || d.analog);
    if (ch.length) {
      s += `<div class="fp-sel"><p><b>The devices</b></p>`;
      for (const d of ch) {
        if (d.analog) { const q = S.w[d.tag + ':-'], k = q && /^AI/.test(q) ? +q.slice(2) : d.ch; s += `<p class="mb-lab">${esc(d.dev)} ${esc(d.tag)}: IF8 Ch${String(k).padStart(2, '0')} set up for</p>${chipRow('ai', [[k + ':mA', '4-20 mA'], [k + ':V', '0-10 V']], k + ':' + PN.aiCfg(S, k))}`; continue; }
        const list = d.pb ? [['no', 'NO block'], ['nc', 'NC block']] : [['pnp', 'PNP'], ['npn', 'NPN']];
        s += `<p class="mb-lab">${esc(d.dev)} ${esc(d.tag)} <small>${esc(d.what)}</small></p><div class="fp-row mb-chips">${list.map(([v, t]) => `<button data-dv="${esc(d.tag)}:${v}" aria-pressed="${PN.choiceOf(S, d) === v}">${t}</button>`).join('')}</div>`;
      }
      s += `<p class="mb-small">The 5069-IB16 is a sinking input card: current has to flow into it, so its 3-wire sensors switch +24 V onto their black wire (PNP). A stop button opens its contact when pressed (NC), so a broken wire stops the machine too; a start button closes it (NO).</p></div>`;
    }
    // (Part 5b) the analog output card: what it drives, and how its loop is wired
    const aos = D.filter(d => d.aout);
    if (aos.length) s += `<div class="fp-sel"><p><b>Slot 4: the 5069-OF4 output card</b></p>${aos.map(d => `<p class="mb-lab">${esc(d.dev)} ${esc(d.tag)} <small>${esc(d.what)}</small></p>`).join('')}
      <p class="mb-small">Each OF4 channel is set up for 4-20 mA and drives its loop: the current goes out of its + terminal (AO), through the positioner from + to −, and back on that channel's return (AR). 4 mA is shut and 20 mA wide open; with no current the positioner's spring shuts the valve (air to open).</p></div>`;
    const C = PN.checks(f, type, S);
    s += `<h3>Checks</h3><ul class="fp-checks">${C.map(c => `<li class="${c.warn ? 'na' : c.pass ? 'y' : 'n'}">${esc(c.text)}</li>`).join('')}</ul>`;
    s += testHTML();
    s += `<details class="cp-io"><summary>${isU(type) ? 'The integrator\'s' : 'The machine maker\'s'} I/O list</summary><table class="mb-price">${D.map(d => `<tr><td>${esc(d.analog ? 'Ch' + String(d.ch).padStart(2, '0') : d.aout ? 'OF4 Ch' + String(d.ch).padStart(2, '0') : PN.ptOf(d.addr))}</td><td><b>${esc(d.tag)}</b><br><small>${esc(d.dev ? d.dev + ': ' : '')}${esc(d.desc || '')}</small></td><td>${d.analog ? 'IF8' : d.isIn ? 'IB16' : 'OB16'}</td></tr>`).join('')}</table></details>`;
    const b = PN.bom(f, type, S);
    s += `<h3>Parts list</h3><table class="mb-price">${b.lines.map(l => `<tr><td>${esc(l[0])}</td><td>${PN.money(l[1])}</td></tr>`).join('')}<tr class="tot"><td>Total</td><td>${PN.money(b.total)}</td></tr></table>`;
    const inst = PN.installed(f, type), any = !!(S.psu || S.f2 || S.f3 || Object.keys(S.w).length);
    s += `<div class="fp-acts"><button id="cp-suggest">${armed.suggest ? 'Tap again: this replaces your panel' : `Start from ${maker()} drawing`}</button>
      ${Object.keys(S.w).length ? `<button id="cp-clear" class="danger">${armed.clear ? 'Tap again to take every field wire off' : 'Take every field wire off'}</button>` : ''}
      ${inst ? `<button id="cp-uninst" class="danger">${armed.uninst ? (isU(type) ? 'Tap again: the pump goes back on the filler\'s green light' : 'Tap again: the machine maker\'s panel goes back in') : 'Take it out of service'}</button>` : ''}</div>
      <p class="help">${any ? '' : 'Nothing is fitted yet. '}${isU(type) ? 'Until UCP-1 is in service, the pump runs with the filler\'s green light and the automated valves sit on their manual overrides. In service, UCP-1 runs them, and its meter, prints and alarms follow your wiring.' : 'Until you put your panel in service, this machine runs on the machine maker\'s panel. On the line its meter, its prints and its breakdowns follow the panel it has.'}</p>`;
    return s;
  }
  function testHTML() {
    const t = PN.testOf(job(), type);
    if (!last) return t ? `<h3>Panel test</h3><p class="mb-meas ${t.pass ? 'y' : 'n'}">${t.pass ? 'This panel passed its test.' : 'This panel failed its test.'} Test it again to see the I/O checkout.</p>` : '';
    const r = last, co = r.checkout, why = list => list && list.length ? `<ul class="fp-notes">${list.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
    let s = `<h3 id="cp-results">Panel test: ${r.pass ? 'passed' : 'failed'}</h3>`;
    s += `<p class="mb-lab">Switch on</p><ul class="fp-checks"><li class="${co.power.ok ? 'y' : 'n'}">${esc(co.power.text)}${why(co.power.why)}</li></ul>`;
    s += `<p class="mb-lab">I/O checkout: each device on its own</p><ul class="fp-checks">${co.rows.map(x => `<li class="${x.ok === null ? 'na' : x.ok ? 'y' : 'n'}"><b>${esc(x.dev)} ${esc(x.tag)}</b> ${esc(x.text)}${why(x.why)}</li>`).join('')}</ul>`;
    if (r.runs.length && isU(type)) s += `<p class="mb-lab">Bench run with the integrator's program, through your wiring: the bench rig plays the filler, the pump's starter, the valves and the tank</p><ul class="fp-checks">${r.runs.map(x => x.lines.map(l => `<li class="${l.pass ? 'y' : 'n'}">${esc(l.text)}</li>`).join('') + (x.pass ? '' : (x.panel || []).slice(0, 4).map(w => `<li class="n">${esc(w)}</li>`).join(''))).join('')}</ul>`;
    else if (r.runs.length) s += `<p class="mb-lab">Bench run with the machine maker's program, through your wiring</p><ul class="fp-checks">${r.runs.map(x => `<li class="${x.pass ? 'y' : 'n'}">${esc(x.name)}: ${x.pass ? 'did its job' : 'failed'}, ${x.perMin.toFixed(1)} a minute${why((x.panel || []).concat(x.pass ? [] : x.why.filter(w => !(x.panel || []).includes(w))).slice(0, 5))}</li>`).join('')}</ul>`;
    else if (!co.pass) s += `<p class="mb-small">The bench run waits until every input and output checks out.</p>`;
    return s;
  }

  // ---------- Changes ----------
  function update(light) {
    const m = $('#cp-map');
    if (m) {
      if (view === 'panel') { const g = $('#cp-dyn'); if (g) g.innerHTML = panelSVG(); else { m.innerHTML = mapHTML(); bindMap(); } }
      else { const y = m.querySelector('.cp-tab') ? m.querySelector('.cp-tab').scrollTop : 0; m.innerHTML = tableHTML(); const t = m.querySelector('.cp-tab'); if (t) t.scrollTop = y; bindTable(); }
    }
    if (!light) { const sd = $('#cp-side'); if (sd) { const y = sd.scrollTop; sd.innerHTML = sideHTML(); sd.scrollTop = y; bindSide(); } }
    status();
  }
  function status() {
    const f = job(), t = PN.testOf(f, type), C = PN.checks(f, type, S), bad = C.filter(c => !c.pass).length, st = $('#cp-status');
    const same = PN.inService(f, type) && PN.sameAsDraft(f, type) && PN.keyOf(f.panels[type].installed) === PN.keyOf(S);
    if (st) {
      const ok = same || (t && t.pass) || (!bad && !t);
      st.className = 'fp-status ' + (testing ? '' : ok ? 'y' : 'n');
      st.textContent = testing ? 'Testing…' : same ? '✓ In service' : t && t.pass ? '✓ Passed its test' : bad ? `✗ ${bad} check${bad > 1 ? 's' : ''} to fix` : t ? '✗ Failed its test' : '✓ Ready to test';
    }
    const tb = $('#cp-test'); if (tb) { tb.disabled = testing; tb.title = 'Switch it on, check every input and output, and run the machine on the bench through your wiring'; }
    const ib = $('#cp-install'); if (ib) { ib.disabled = same || !(t && t.pass); ib.textContent = same ? 'In service' : 'Put it in service'; ib.title = same ? 'This machine runs on your panel' : t && t.pass ? 'Run this machine on your panel' : 'It has to pass its test first'; }
    el.querySelectorAll('[data-view]').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === view));
    const pk = $('#cp-mach'); if (pk) [...pk.options].forEach(o => { if (!o.value) return; const ok = PN.inService(f, o.value); o.textContent = `${T().indexOf(o.value) + 1}. ${nameOf(o.value)}${ok ? ' ✓' : ''}`; });
  }
  function save() { const g = G(), f = job(); PN.setDraft(f, type, S); S = PN.draft(f, type); f.changed = Date.now(); g.persist(); }
  function edit(fn) { fn(); last = null; save(); update(); }
  function arm(k) { armed[k] = true; update(); setTimeout(() => { if (armed[k]) { armed[k] = false; if (!el.hidden) update(); } }, 3000); }
  function land(key, t) { edit(() => { if (t) S.w[key] = t; else delete S.w[key]; }); }

  // ---------- Test, put in service ----------
  function test() {
    if (testing) return;
    testing = true; status();
    setTimeout(() => {
      const g = G(), f = job(); let r = null;
      try { r = PN.commission(f, type, S); } catch (e) { console.error(e); }
      testing = false;
      if (!r) { g.toast('The panel test could not run.', 'bad'); update(); return; }
      last = r; PN.saveTest(f, type, r); g.persist();
      g.toast(r.pass ? (isU(type) ? 'UCP-1 passed its test. Put it in service to run the utilities on it.' : `The ${nameOf(type).toLowerCase()}'s panel passed its test. Put it in service to run the machine on it.`) : 'The panel failed its test. The results say what each device did.', r.pass ? 'ok' : 'bad');
      update();
      const h = $('#cp-results'); if (h) h.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }, 30);
  }
  // UCP-1 goes in with the line: it needs the filler on it (its pump and valves follow the filler)
  const onLine = () => { const g = G(); return !!(g.MACHINES && g.MACHINES.some(m => m.st === type || (isU(type) && m.sim && m.sim.line && m.sim.line.product))); };
  function install() {
    const g = G(), f = job(), e = PN.install(f, type);
    if (e) { g.toast(e, 'bad'); return; }
    f.changed = Date.now(); g.persist();
    if (!onLine()) { g.toast(isU(type) ? 'UCP-1 is in service: it goes in with your line when you build it.' : `Your ${nameOf(type).toLowerCase()}'s panel is in service: it goes in with the machine when you build your line.`, 'ok'); update(); return; }
    try { sessionStorage.setItem('plcfactory.boot', 'play'); sessionStorage.setItem('plcfactory.facpanel', type); } catch (err) { /* ignore */ }
    g.toast(isU(type) ? 'Putting UCP-1 in service…' : 'Putting your panel in service…', 'ok'); setTimeout(() => location.reload(), 300);
  }
  function uninstall() {
    const g = G(), f = job(); PN.uninstall(f, type); f.changed = Date.now(); g.persist();
    const was = isU(type) ? 'the pump goes back on the filler\'s green light' : 'the machine maker\'s panel goes back in';
    if (!onLine()) { g.toast(`Taken out of service: ${was}.`, 'ok'); update(); return; }
    try { sessionStorage.setItem('plcfactory.boot', 'play'); } catch (e) { /* ignore */ }
    g.toast(`Taking your panel out of service: ${was}…`, 'ok'); setTimeout(() => location.reload(), 300);
  }

  // ---------- Input ----------
  function mapHTML() {
    return `<svg id="cp-svg" viewBox="${vb.join(' ')}" preserveAspectRatio="xMidYMid meet" role="application" aria-label="The control panel's backplate: PS1, the fuses F2 and F3, the controller and its cards, and the terminal strip, with the field devices below and their wires. Tap a wire end at a device, then the terminal it goes on." tabindex="0"><g id="cp-dyn">${panelSVG()}</g></svg>
      <div class="pp-zoom"><button data-zoom="0.75" aria-label="Zoom in">+</button><button data-zoom="1.33" aria-label="Zoom out">−</button><button data-zoom="fit">Fit</button></div>`;
  }
  function shell() {
    const f = job();
    return `<div class="fp-bar"><b>PANELS</b><span class="fp-title">${esc(f.name)}: wire the machines</span><select id="cp-mach" aria-label="Which machine's panel">${T().map((t, i) => `<option value="${t}"${t === type ? ' selected' : ''}>${i + 1}. ${esc(nameOf(t))}</option>`).join('')}${UT() && !utilOK() ? `<option value="" disabled>${T().length + 1}. Utilities panel UCP-1 (once your product piping is in service)</option>` : ''}</select>
      <span class="pp-views"><button data-view="panel">Panel</button><button data-view="table">Wiring</button></span><span class="sp"></span>
      <button id="cp-status" class="fp-status"></button><button id="cp-test" class="primary">Test it</button><button id="cp-install">Put it in service</button><button id="cp-close">Close</button></div>
      <div class="fp-main"><div class="fp-map cp-map" id="cp-map">${view === 'panel' ? mapHTML() : ''}</div><div class="fp-side" id="cp-side"></div></div>`;
  }
  function setView(v) { if (v === view) return; view = v; sel = null; tsel = null; drag = null; el.innerHTML = shell(); bindShell(); update(); }
  function bindShell() {
    $('#cp-close').onclick = close; $('#cp-test').onclick = test; $('#cp-install').onclick = install;
    $('#cp-status').onclick = () => { const c = $('#cp-results') || $('#cp-side .fp-checks'); if (c) c.scrollIntoView({ block: 'start', behavior: 'smooth' }); };
    $('#cp-mach').onchange = e => setType(e.target.value);
    el.querySelectorAll('[data-view]').forEach(b => b.onclick = () => setView(b.dataset.view));
    if (view === 'panel') bindMap();
  }
  function setVB() { const s = $('#cp-svg'); if (s) s.setAttribute('viewBox', vb.map(n1).join(' ')); }
  function clampVB(v) {
    const w = Math.min(Lay.W * 1.1, Math.max(120, v[2])), h = Math.min(Lay.H * 1.1, Math.max(80, v[3]));
    return [Math.max(-Lay.W * 0.05, Math.min(Lay.W * 1.05 - w, v[0])), Math.max(-Lay.H * 0.05, Math.min(Lay.H * 1.05 - h, v[1])), w, h];
  }
  function zoom(k, at) {
    const c = at || [vb[0] + vb[2] / 2, vb[1] + vb[3] / 2], fx = (c[0] - vb[0]) / vb[2], fy = (c[1] - vb[1]) / vb[3];
    const w = vb[2] * k, h = vb[3] * k; vb = clampVB([c[0] - fx * w, c[1] - fy * h, w, h]); setVB();
  }
  function toSVG(svg, e) { const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY; const r = pt.matrixTransform(svg.getScreenCTM().inverse()); return [r.x, r.y]; }
  function tap(target) {
    const w = target.closest('[data-w]'), t = target.closest('[data-t]'), part = target.closest('[data-part]');
    if (w) { const k = w.dataset.w; sel = sel === k ? null : k; tsel = null; update(); return; }
    if (t) { const id = t.dataset.t; if (sel) { const k = sel; sel = null; land(k, id); } else { tsel = tsel === id ? null : id; update(); } return; }
    if (part) { sel = null; tsel = null; update(); const c = $('#cp-side [data-' + (part.dataset.part === 'psu' ? 'psu' : part.dataset.part) + ']'); if (c) c.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
    if (sel || tsel) { sel = null; tsel = null; update(); }
  }
  function bindMap() {
    el.querySelectorAll('[data-zoom]').forEach(b => b.onclick = () => { const z = b.dataset.zoom; if (z === 'fit') { vb = [0, 0, Lay.W, Lay.H]; setVB(); } else zoom(+z); });
    const svg = $('#cp-svg'); if (!svg) return;
    svg.addEventListener('wheel', e => { e.preventDefault(); zoom(e.deltaY > 0 ? 1.15 : 0.87, toSVG(svg, e)); }, { passive: false });
    const fingers = new Map(), spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]) || 1; };
    svg.addEventListener('pointerdown', e => {
      if (e.pointerType === 'touch') fingers.set(e.pointerId, [e.clientX, e.clientY]);
      if (fingers.size === 2) { const [a, b] = [...fingers.values()]; drag = { k: 'pinch', d0: spread(), vb0: vb.slice(), c: toSVG(svg, { clientX: (a[0] + b[0]) / 2, clientY: (a[1] + b[1]) / 2 }) }; e.preventDefault(); return; }
      if (drag && drag.k === 'pinch') return;
      const m = svg.getScreenCTM();
      drag = { k: 'pan', sx: e.clientX, sy: e.clientY, vb0: vb.slice(), scale: m ? m.a : 1, moved: false, pid: e.pointerId, target: e.target };
      try { svg.setPointerCapture(e.pointerId); } catch (err) { /* gone */ }
    });
    svg.addEventListener('pointermove', e => {
      if (fingers.has(e.pointerId)) fingers.set(e.pointerId, [e.clientX, e.clientY]);
      if (drag && drag.k === 'pinch') { if (fingers.size < 2) return; const k = drag.d0 / spread(), v0 = drag.vb0, c = drag.c, w = v0[2] * k, h = v0[3] * k; vb = clampVB([c[0] - (c[0] - v0[0]) / v0[2] * w, c[1] - (c[1] - v0[1]) / v0[3] * h, w, h]); setVB(); return; }
      if (!drag || e.pointerId !== drag.pid) return;
      if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 6) return;
      drag.moved = true; vb = clampVB([drag.vb0[0] - (e.clientX - drag.sx) / drag.scale, drag.vb0[1] - (e.clientY - drag.sy) / drag.scale, drag.vb0[2], drag.vb0[3]]); setVB();
    });
    const end = e => {
      fingers.delete(e.pointerId);
      if (drag && drag.k === 'pinch') { if (!fingers.size) drag = null; return; }
      if (!drag || e.pointerId !== drag.pid) return;
      const d = drag; drag = null;
      if (!d.moved && e.type === 'pointerup') tap(d.target);
    };
    svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
  }
  function bindTable() { el.querySelectorAll('[data-ws]').forEach(s => s.onchange = () => land(s.dataset.ws, s.value)); }
  function bindSide() {
    const s = $('#cp-side'), on = (id, fn) => { const b = s.querySelector('#' + id); if (b) b.onclick = fn; };
    s.querySelectorAll('[data-psu]').forEach(b => b.onclick = () => edit(() => { S.psu = b.dataset.psu; }));
    s.querySelectorAll('[data-f2]').forEach(b => b.onclick = () => edit(() => { S.f2 = +b.dataset.f2; }));
    s.querySelectorAll('[data-f3]').forEach(b => b.onclick = () => edit(() => { S.f3 = +b.dataset.f3; }));
    s.querySelectorAll('[data-dv]').forEach(b => b.onclick = () => { const v = b.dataset.dv, i = v.lastIndexOf(':'); edit(() => { S.dev[v.slice(0, i)] = v.slice(i + 1); }); });
    s.querySelectorAll('[data-ai]').forEach(b => b.onclick = () => { const [k, v] = b.dataset.ai.split(':'); edit(() => { S.ai[k] = v; }); });
    on('cp-off', () => { const k = sel; sel = null; land(k, ''); });
    on('cp-unsel', () => { sel = null; update(); });
    on('cp-start', () => edit(() => { S = PN.suggest(job(), type); }));
    on('cp-suggest', () => { const any = S.psu || S.f2 || S.f3 || Object.keys(S.w).length; if (any && !armed.suggest) return arm('suggest'); armed.suggest = false; sel = null; edit(() => { S = PN.suggest(job(), type); }); });
    on('cp-clear', () => { if (!armed.clear) return arm('clear'); armed.clear = false; sel = null; edit(() => { S.w = {}; }); });
    on('cp-uninst', () => { if (!armed.uninst) return arm('uninst'); armed.uninst = false; uninstall(); });
  }
  // Keys: T tests, V switches Panel and Wiring, [ and ] the machine before and after, Escape lets go of a wire or closes
  function key(e) {
    if (/INPUT|SELECT|TEXTAREA/.test((document.activeElement || {}).tagName || '') && e.key !== 'Escape') return;
    if (e.key === 'Escape') { if (sel || tsel) { sel = null; tsel = null; update(); } else close(); return; }
    if (e.ctrlKey || e.metaKey) return;
    if (e.key === 't' || e.key === 'T') { test(); return; }
    if (e.key === 'v' || e.key === 'V') { setView(view === 'panel' ? 'table' : 'panel'); return; }
    if (e.key === '[' || e.key === ']') { const i = T().indexOf(type); setType(T()[(i + (e.key === ']' ? 1 : T().length - 1)) % T().length]); }
  }

  P.panelPlan = { open, close, isOpen, covers, key, state: () => ({ sys: S, type, view, sel, tsel, last, testing, vb, D }) };
})(window);
