/* PLC Factory - step 6, Part 4c: "Power it", the 480 V side of your factory. The drawing is a single-line diagram:
 * MSB-1's bus, a feeder breaker and cable for each panel and packaged machine, and under each panel its motors' branch
 * circuits (fuses or a breaker, the starter, the overload, the motor). Tap a feeder or a motor to size it on the right:
 * from the motor's nameplate, the NEC table, the package's MCA and MOP. Bump a motor to see which way it turns. Test it
 * checks everything to the code, then bumps, starts and runs every motor (pwr.js). Put it in service and the machines'
 * power circuits are yours, and MSB-1 lists your feeders. Saved in save.factory.power (FORMAT.md, "Your 480 V side
 * (Part 4c)").
 */
(function (root) {
  'use strict';
  const P = root.PLCF, W = P.PWR, F = P.FACTORY, G = () => P.game;
  if (!W || !F) return;
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const el = document.createElement('div'); el.id = 'wpln'; el.hidden = true;
  el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Power it: the 480 V side of your factory');
  document.body.appendChild(el);
  let S = null, ctx = null, sel = null, armed = {}, last = null, testing = false, walkBack = false, bumps = {};
  const job = () => G().save.factory;
  const fA = W.fA, money = W.money;
  const diff = () => (P.profiles && P.profiles.current() ? P.profiles.current().diff : 'technician');

  // ---------- Open, close ----------
  function open(what) {
    const g = G(), f = job();
    if (!f) { if (P.factoryUI) P.factoryUI.open('job'); g.toast('First pick what your factory makes, on the job board.'); return; }
    ctx = W.ctxOf(f);
    if (!ctx) { if (P.factoryUI) P.factoryUI.open('job'); g.toast('Build your line first: there is nothing to power yet.'); return; }
    if (document.pointerLockElement) document.exitPointerLock();
    if (g.clearKeys) g.clearKeys();
    for (const o of [P.factoryUI, P.factoryPlan, P.machineBuilder, P.pipePlan, P.airPlan, P.sumpPlan, P.panelPlan, P.safePlan]) if (o && o.isOpen && o.isOpen()) o.close();
    if (document.body.classList.contains('term') && g.closeTerm) g.closeTerm();
    walkBack = !!(g.scene && g.scene.mode === 'walk');
    S = W.hasDraft(f) ? W.draft(f) : W.installed(f) || W.empty();
    sel = what || null; armed = {}; last = null; bumps = {};
    el.hidden = false; document.body.classList.add('wpopen');
    el.innerHTML = shell(); bindShell(); update();
    const b = $('#wp-close'); if (b) b.focus();
  }
  function close() {
    if (el.hidden) return;
    el.hidden = true; document.body.classList.remove('wpopen');
    const g = G(), S3 = g.scene;
    if (walkBack && S3 && S3.mode === 'orbit') g.setMode('walk');
  }
  const isOpen = () => !el.hidden;
  const covers = () => !el.hidden;

  // ---------- The single-line drawing ----------
  const MW = 78, UG = 18, BY = 46;
  function order() {
    const sp = u => (S.fd[u.id] && S.fd[u.id].sp) || 99;
    return ctx.users.slice().sort((a, b) => sp(a) - sp(b) || ctx.users.indexOf(a) - ctx.users.indexOf(b));
  }
  function bad(C) {
    const out = {};
    for (const id in C.motors) out['m:' + id] = C.motors[id].some(c => !c.ok);
    for (const id in C.feeders) out['u:' + id] = C.feeders[id].some(c => !c.ok);
    if (last) for (const id in last.motors) if (last.motors[id].lines.some(l => !l.pass)) out['m:' + id] = true;
    return out;
  }
  function svg() {
    const U = order(), C = W.checks(job(), S, ctx), B = bad(C), o = [];
    let x = 24; const cols = [];
    for (const u of U) { const n = Math.max(1, u.motors.length), w = n * MW; cols.push({ u, x, w }); x += w + UG; }
    const Wd = Math.max(560, x + 8), Hd = 420;
    const T = (x, y, t, c, a) => `<text x="${x}" y="${y}" class="${c || 'wp-t'}"${a ? ` text-anchor="${a}"` : ''}>${esc(t)}</text>`;
    o.push(`<svg id="wp-svg" width="${Wd}" height="${Hd}" viewBox="0 0 ${Wd} ${Hd}" role="img" aria-label="Single-line drawing: MSB-1, your feeders and every motor's branch circuit. Tap a feeder or a motor to size it.">`);
    o.push(`<line x1="16" y1="${BY}" x2="${Wd - 8}" y2="${BY}" class="wp-bus"/>`, T(16, BY - 12, 'MSB-1 bus, 480Y/277 V, 3 phase, about 20 kA available', 'wp-hd'));
    for (const c of cols) {
      const u = c.u, cx = c.x + c.w / 2, x0 = S.fd[u.id] || {}, sl = sel === 'u:' + u.id, red = B['u:' + u.id];
      o.push(`<g data-sel="u:${esc(u.id)}" class="wp-hot${sl ? ' sel' : ''}${red ? ' bad' : ''}">`);
      o.push(`<rect x="${c.x}" y="${BY + 6}" width="${c.w}" height="${126}" class="wp-hit"/>`);
      o.push(`<line x1="${cx}" y1="${BY}" x2="${cx}" y2="${BY + 18}" class="wp-ln"/><rect x="${cx - 12}" y="${BY + 18}" width="24" height="22" rx="3" class="wp-brk${x0.a ? '' : ' wp-missing'}"/>`);
      o.push(T(cx, BY + 33, x0.sp ? 'F' + x0.sp : 'F?', 'wp-s', 'middle'), T(cx + 16, BY + 27, x0.a ? x0.a + ' A' : 'no breaker', 'wp-s'));
      o.push(`<line x1="${cx}" y1="${BY + 40}" x2="${cx}" y2="${BY + 92}" class="wp-ln${x0.awg ? '' : ' wp-dash'}"/>`);
      o.push(T(cx + 5, BY + 60, x0.awg ? x0.awg + ' AWG' : 'no cable', 'wp-s'), T(cx + 5, BY + 74, u.len + ' m', 'wp-m'));
      o.push(`<rect x="${c.x + 2}" y="${BY + 92}" width="${c.w - 4}" height="34" rx="4" class="wp-user wp-${u.kind}"/>`);
      const nm = u.short.replace(/^Bottle (.)/, (a, ch) => ch.toUpperCase());
      o.push(T(cx, BY + 107, nm, nm.length * 7 > c.w - 6 ? 'wp-n wp-sm' : 'wp-n', 'middle'), T(cx, BY + 120, u.kind === 'pkg' ? 'MCA ' + u.plate.mca + ' / MOP ' + u.plate.mop : u.kind === 'pump' ? 'starter panel' : 'machine panel', 'wp-m', 'middle'));
      o.push('</g>');
      u.motors.forEach((id, i) => {
        const m = W.motorOf(ctx, id), b = S.br[id] || {}, mx = c.x + i * MW + MW / 2, y0 = BY + 126, ms = sel === 'm:' + id, mr = B['m:' + id];
        const D = W.PROT[b.prot], vf = W.vfdOf(b);
        o.push(`<g data-sel="m:${esc(id)}" class="wp-hot${ms ? ' sel' : ''}${mr ? ' bad' : ''}"><rect x="${mx - MW / 2 + 3}" y="${y0 + 4}" width="${MW - 6}" height="${236}" class="wp-hit"/>`);
        o.push(`<line x1="${mx}" y1="${y0}" x2="${mx}" y2="${y0 + 22}" class="wp-ln"/>`);
        // protection
        if (!D) o.push(`<rect x="${mx - 9}" y="${y0 + 22}" width="18" height="26" class="wp-missing"/>`);
        else if (D.fuse) o.push(`<rect x="${mx - 6}" y="${y0 + 22}" width="12" height="26" rx="2" class="wp-fuse"/><line x1="${mx}" y1="${y0 + 22}" x2="${mx}" y2="${y0 + 48}" class="wp-ln thin"/>`);
        else o.push(`<path d="M${mx} ${y0 + 22} v6 l9 -4 M${mx} ${y0 + 48} v-8" class="wp-ln"/><path d="M${mx - 6} ${y0 + 36} h12" class="wp-ln thin"/>`);
        o.push(T(mx + 12, y0 + 34, D ? (b.prot === 'mpcb' ? (b.r || '?') : b.a ? fA(b.a) : '?') : 'none', 'wp-m'), T(mx + 12, y0 + 46, D ? (D.fuse ? (b.prot === 'tdf' ? 'TD fuses' : 'fast fuses') : b.prot === 'mpcb' ? '140MT' : b.prot === 'mcbC' ? 'C curve' : 'D curve') : '', 'wp-m'));
        o.push(`<line x1="${mx}" y1="${y0 + 48}" x2="${mx}" y2="${y0 + 66}" class="wp-ln"/>`);
        if (b.st === 'vfd') {
          o.push(`<rect x="${mx - 20}" y="${y0 + 66}" width="40" height="52" rx="4" class="wp-vfd${vf ? '' : ' wp-missing'}"/>`, T(mx, y0 + 88, 'VFD', 'wp-n', 'middle'), T(mx, y0 + 102, vf ? b.vfd : '?', 'wp-m', 'middle'));
        } else {
          // contactor: two parallel lines; overload: a box with the heater zigzag
          o.push(`<path d="M${mx - 8} ${y0 + 74} h16 M${mx - 8} ${y0 + 82} h16" class="wp-ln${b.k ? '' : ' wp-red'}"/>`, T(mx + 12, y0 + 82, b.k ? b.k : 'K?', 'wp-m'));
          o.push(`<line x1="${mx}" y1="${y0 + 82}" x2="${mx}" y2="${y0 + 94}" class="wp-ln"/>`);
          if (b.prot !== 'mpcb') o.push(`<rect x="${mx - 9}" y="${y0 + 94}" width="18" height="20" class="wp-ol${b.ol ? '' : ' wp-missing'}"/><path d="M${mx} ${y0 + 96} l-4 4 l8 4 l-8 4 l4 4" class="wp-ln thin"/>`, T(mx + 12, y0 + 108, b.dial ? fA(b.dial) : 'OL?', 'wp-m'));
          else o.push(`<line x1="${mx}" y1="${y0 + 94}" x2="${mx}" y2="${y0 + 114}" class="wp-ln"/>`, T(mx + 12, y0 + 108, b.dial ? fA(b.dial) : 'dial?', 'wp-m'));
          o.push(`<line x1="${mx}" y1="${y0 + 114}" x2="${mx}" y2="${y0 + 118}" class="wp-ln"/>`);
        }
        o.push(`<line x1="${mx}" y1="${y0 + 118}" x2="${mx}" y2="${y0 + 148}" class="wp-ln"/>`, T(mx + 4, y0 + 136, (b.leads || '123').split('').map(n => 'T' + n).join(' '), 'wp-m'));
        o.push(`<circle cx="${mx}" cy="${y0 + 168}" r="20" class="wp-mot"/>`, T(mx, y0 + 172, m.pump ? 'M' : m.tag, 'wp-n', 'middle'));
        const bu = bumps[id];
        if (bu && bu.dir) o.push(`<path d="M${mx - 14} ${y0 + 196} h28 ${bu.dir > 0 ? 'l-6 -5 m6 5 l-6 5' : ''}" class="wp-arrow ${bu.dir > 0 ? 'y' : 'n'}"/>${bu.dir < 0 ? `<path d="M${mx - 14} ${y0 + 196} l6 -5 m-6 5 l6 5" class="wp-arrow n"/>` : ''}`);
        o.push(T(mx, y0 + 216, (m.pump ? m.tag + ' ' : '') + m.kw + ' kW', 'wp-m', 'middle'), T(mx, y0 + 229, 'FLA ' + fA(m.fla), 'wp-m', 'middle'));
        o.push('</g>');
      });
    }
    o.push('</svg>');
    return o.join('');
  }

  // ---------- The side panel ----------
  const chips = (attr, list, cur, cls) => `<div class="fp-row mb-chips${cls ? ' ' + cls : ''}">${list.map(([v, t, ttl, dis]) => `<button data-${attr}="${esc(v)}" aria-pressed="${String(cur) === String(v)}"${ttl ? ` title="${esc(ttl)}"` : ''}${dis ? ' class="wp-taken"' : ''}>${esc(t)}</button>`).join('')}</div>`;
  const ckList = cs => `<ul class="fp-checks">${cs.map(c => `<li class="${c.ok ? 'y' : 'n'}">${esc(c.text)}</li>`).join('')}</ul>`;
  function motorCard(m) {
    const b = S.br[m.id] || {}, C = W.branchCheck(m, b), D = W.PROT[b.prot];
    let s = `<div class="fp-sel wp-card"><p><b>${esc(m.label)}</b> <small>${esc(m.what)}</small></p>
      <p class="mb-small wp-plate">Nameplate: ${m.kw} kW (${esc(m.hp)} hp), 460 V, 3 PH, 60 Hz, <b>FLA ${fA(m.fla)}</b>, ${m.rpm} rpm, SF ${m.sf}. NEC table current (FLC): ${m.flc === m.fla && m.conv && m.tag === 'M1' ? 'no row under ½ hp, so the nameplate\'s' : ''} <b>${fA(m.flc)}</b>.</p>
      <p class="mb-small">Size the fuses or breaker from the table's FLC; set the overload from the nameplate's FLA. ${b.st === 'vfd' && b.p && b.p[46] === 5 ? 'Its drive starts over EtherNet/IP (P046 5): your own program sends it Start and Stop.' : m.coil === 'dc24' ? 'Its starter is switched by the PLC\'s 24 V DC output.' : 'Its starter is switched by the Hand-Off-Auto switch on its own 120 V control transformer.'}</p></div>`;
    s += `<div class="fp-sel"><p><b>Short-circuit protection</b></p>${chips('prot', W.PROT_IDS.map(k => [k, W.PROT[k].short.replace(/^./, c => c.toUpperCase())]), b.prot)}`;
    if (D) {
      s += `<p class="mb-small">${esc(D.teaches)}</p>`;
      if (b.prot === 'mpcb') {
        s += `<p class="mb-lab">140MT range</p>${chips('mr', Object.keys(W.MPCB).map(k => [k, `${W.MPCB[k][0]}-${W.MPCB[k][1]} A`]), b.r)}`;
        s += `<p class="mb-lab">Its dial (the overload setting)</p><div class="fp-row"><input type="number" id="wp-dial" min="0.05" max="20" step="0.01" value="${b.dial == null ? '' : b.dial}" aria-label="140MT dial, amps"> A</div>`;
      } else {
        const lo = m.flc * 0.5, hi = Math.max(m.flc * 4, b.a || 0), sizes = D.sizes.filter(a => (a >= lo && a <= hi) || a === b.a);
        s += `<p class="mb-lab">Size <small>(NEC 430.52: up to ${fA(W.protMax(b.prot, m.flc))} for this motor)</small></p>${chips('pa', sizes.map(a => [a, fA(a)]), b.a)}`;
      }
    }
    s += `</div><div class="fp-sel"><p><b>Starter</b></p>${chips('st', [['dol', 'Contactor and overload'], ['vfd', 'PowerFlex 525 drive']], b.st)}`;
    if (b.st === 'dol') {
      s += `<p class="mb-lab">Contactor (AC-3 rating)</p>${chips('k', Object.keys(W.KS).map(k => [k, `100-${k} ${W.KS[k].a} A`]), b.k)}`;
      s += `<p class="mb-lab">Its coil</p>${chips('coil', Object.keys(W.COILS).map(k => [k, W.COILS[k]]), b.coil)}`;
      if (b.prot !== 'mpcb') {
        s += `<p class="mb-lab">Overload relay 193-E1 (electronic, class 10)</p>${chips('ol', Object.keys(W.OLS).map(k => [k, `${k}: ${W.OLS[k][0]}-${W.OLS[k][1]} A`]), b.ol)}`;
        s += `<p class="mb-lab">Its dial</p><div class="fp-row"><input type="number" id="wp-dial" min="0.05" max="20" step="0.01" value="${b.dial == null ? '' : b.dial}" aria-label="Overload dial, amps"> A <small class="mb-small">&nbsp;NEC 430.32: up to ${fA(W.olMax(m))}</small></div>`;
      } else s += `<p class="mb-small">No overload relay: the 140MT's dial does that job.</p>`;
    } else if (b.st === 'vfd') {
      s += `<p class="mb-lab">Drive (output amps)</p>${chips('vfd', W.VFD_IDS.map(k => [k, `${k} ${fA(W.VFDS[k].out)}`]), b.vfd)}`;
      if (W.vfdOf(b)) {
        const p = b.p, num = (k, step) => `<input type="number" data-pp="${k}" step="${step}" value="${p[k]}" aria-label="P0${k}">`;
        s += `<p class="mb-small">A new drive comes set for its own size and for its keypad. Its own overload protects the motor (P033), so no overload relay or contactor. Fuses on its input, sized from its manual.</p><table class="mb-price wp-par">`;
        for (const [k, name, unit] of W.PARAMS) {
          const id = k === 'kf' ? 'Keypad Freq' : k > 100 ? 'C' + k : 'P0' + k;
          const sel = (opts, v) => `<select data-pp="${k}" aria-label="${esc(id)}">${Object.entries(opts).map(([x, t]) => `<option value="${x}"${+x === v ? ' selected' : ''}>${x} ${t}</option>`).join('')}</select>`;
          const inp = k === 46 ? sel(W.START_SRC, p[46]) : k === 47 ? sel(W.SPEED_REF, p[47])
            : k === 143 || k === 144 ? sel(W.EN_ACT, p[k] || 0) // (Part 5d) its fault actions on EtherNet/IP
              : num(k, k === 33 || k === 34 ? 0.01 : k === 41 || k === 42 ? 0.1 : 1);
          s += `<tr><td>${esc(id)}<br><small>${esc(name)}</small></td><td>${inp}</td><td>${esc(unit)}</td></tr>`;
        }
        s += '</table>';
        // (Part 5d) running it over EtherNet/IP
        s += `<p class="mb-small">P046 5 and P047 15: your own program starts it and sends its speed over EtherNet/IP (FreqCommand, in hundredths of a hertz), once your network is in service. C143 says what it does when that connection times out, C144 when the controller stops running (Program mode or a fault): 0 Fault (F073, it stops), 1 Stop, 2 Zero Data (0 Hz, but still running), 3 Hold Last (carries on).</p>`;
      }
    }
    s += `</div><div class="fp-sel"><p><b>The motor leads</b> <small>on the ${b.st === 'vfd' ? 'drive\'s U, V, W' : 'overload\'s 2/T1, 4/T2, 6/T3'}</small></p>${chips('ld', W.LEADS.map(l => [l, l.split('').map(n => 'T' + n).join(' ')]), b.leads || '123')}
      <p class="mb-small">Which way a motor turns with its leads in order is down to how the motor maker wound it and how the utility's phases arrive: you find out by bumping it. Swapping any two leads reverses it; moving all three round doesn't.</p>
      <div class="fp-row"><button id="wp-bump">Bump it</button></div>${bumps[m.id] ? `<p class="mb-meas ${bumps[m.id].ok ? 'y' : 'n'}">${esc(bumps[m.id].text)}</p>` : ''}</div>`;
    s += `<h3>Checks</h3>${ckList(C)}`;
    if (last && last.motors[m.id]) s += `<h3>In the last test</h3><ul class="fp-checks">${last.motors[m.id].lines.map(l => `<li class="${l.pass ? 'y' : 'n'}">${esc(l.text)}</li>`).join('')}</ul>`;
    return s;
  }
  function feederCard(u) {
    const x = S.fd[u.id] || {}, n = W.feederNeeds(ctx, S, u), C = W.checks(job(), S, ctx).feeders[u.id] || [];
    const taken = {}; for (const v of ctx.users) if (v !== u && S.fd[v.id] && S.fd[v.id].sp) taken[S.fd[v.id].sp] = v.short;
    let s = `<div class="fp-sel wp-card"><p><b>Feeder to ${esc(u.name)}</b></p><p class="mb-small">${u.len} m of cable from MSB-1: up to the tray, along it and down at the far end.</p>`;
    if (n.how === 'plate') s += `<p class="mb-small wp-plate">${esc(u.what)}. Its nameplate: full load ${fA(u.plate.fla)}, <b>MCA ${fA(u.plate.mca)}</b> (minimum circuit ampacity: the cable carries at least this), <b>MOP ${u.plate.mop} A</b> (maximum overcurrent protection: the breaker is no bigger), SCCR ${u.plate.sccr} kA.</p>`;
    else s += `<p class="mb-small wp-plate">It feeds ${esc(u.motors.map(id => { const m = W.motorOf(ctx, id); return `${m.label} (FLC ${fA(m.flc)})`; }).join(', '))} and its control transformer (${fA(u.t1)}). The cable carries at least <b>${fA(n.amp)}</b> (NEC 430.24: 125% of the largest motor plus the rest); the breaker is at most <b>${n.max} A</b> (430.62: the largest branch device plus the others${n.max === 15 ? '; 15 A is the smallest made' : ''}). Its SCCR: ${n.sccr} kA.</p>`;
    s += `</div><div class="fp-sel"><p><b>Feeder space in MSB-1</b></p>${chips('sp', Array.from({ length: W.SPACES }, (_, i) => [i + 1, 'F' + (i + 1), taken[i + 1] ? 'Feeds ' + taken[i + 1] : 'Spare', !!taken[i + 1]]), x.sp, 'wp-spaces')}`;
    s += `<p class="mb-lab">Breaker</p>${chips('br', W.BRK.filter(a => a <= Math.max(60, x.a || 0)).map(a => [a, a + ' A']), x.a)}`;
    s += `<p class="mb-lab">Cable: copper THHN in conduit, 75 °C</p>${chips('awg', W.AWG_IDS.map(w => [w, `${w} AWG (${W.AWG[w].amp} A)`]), x.awg)}`;
    if (x.awg) s += `<p class="mb-small">At full load (${fA(n.load)}): ${Math.round(W.vdrop(u.len, n.load, x.awg) * 1000) / 10}% voltage drop. Fault current at its end: ${Math.round(W.iscAt(u.len, x.awg) / 100) / 10} kA. Ground wire with it: ${W.egcOf(x.a || 15)} AWG (NEC 250.122).</p>`;
    s += `</div><h3>Checks</h3>${ckList(C)}`;
    if (last && last.feeders[u.id]) s += `<h3>In the last test</h3><ul class="fp-checks">${last.feeders[u.id].map(l => `<li class="${l.pass ? 'y' : 'n'}">${esc(l.text)}</li>`).join('')}</ul>`;
    return s;
  }
  function overview() {
    const f = job(), C = W.checks(f, S, ctx), bad = [].concat(...Object.values(C.motors), ...Object.values(C.feeders)).filter(c => !c.ok);
    const any = Object.keys(S.br).length || Object.keys(S.fd).length;
    let s = `<p class="help">Everything in your factory runs on 480 V from MSB-1. Each panel and each packaged machine needs a feeder: a breaker in MSB-1 and a cable along the tray. Each motor needs a branch circuit in its panel: fuses or a breaker against a short, a starter (a contactor and an overload, or a drive), and its three leads. Tap a feeder or a motor in the drawing to size it.</p>`;
    s += `<div class="fp-acts">${diff() === 'apprentice' ? `<button id="wp-size" class="primary">${armed.size ? 'Tap again: this replaces your sizes' : 'Size it for me'}</button>` : ''}<button id="wp-makers">${armed.makers ? 'Tap again: the makers\' branch circuits replace yours' : 'Start from the machine makers\' drawings'}</button></div>
      <p class="mb-small">${diff() === 'apprentice' ? '"Size it for me" sizes everything to the code (the leads you still bump). ' : ''}The machine makers' drawings give their machines' branch circuits (fast fuses at 225%, contactors with 24 V DC coils, overloads at the FLA); the feeders and the pump starter are yours.</p>`;
    s += `<h3>Checks</h3>${bad.length ? `<p class="mb-meas n">${bad.length} to fix.</p>${ckList(bad.slice(0, 12))}${bad.length > 12 ? `<p class="mb-small">and ${bad.length - 12} more: tap the red parts of the drawing.</p>` : ''}` : `<p class="mb-meas y">Every feeder and branch circuit is sized to the code.</p>`}`;
    s += testHTML();
    const B = W.bom(f, S);
    if (B.rows.length) s += `<details class="cp-io"><summary>Parts list: ${money(B.total)}</summary><table class="mb-price">${B.rows.map(r => `<tr><td>${esc(r.tag)}</td><td>${esc(r.name)}</td><td>${money(r.price)}</td></tr>`).join('')}<tr class="tot"><td></td><td>Total</td><td>${money(B.total)}</td></tr></table></details>`;
    const inst = W.installed(f);
    s += `<div class="fp-acts">${any ? `<button id="wp-clear" class="danger">${armed.clear ? 'Tap again to clear every size' : 'Clear it all'}</button>` : ''}${inst ? `<button id="wp-uninst" class="danger">${armed.uninst ? 'Tap again: the temporary feeds go back' : 'Take it out of service'}</button>` : ''}</div>
      <p class="help">Until yours is in service, the machines run on their makers' branch circuits and the contractor's temporary feeds.</p>`;
    return s;
  }
  function testHTML() {
    const t = W.testOf(job());
    if (!last) return t ? `<h3>Power test</h3><p class="mb-meas ${t.pass ? 'y' : 'n'}">${t.pass ? 'This passed its test.' : 'This failed its test.'} Test it again to see what each motor did.</p>` : '';
    const r = last;
    let s = `<h3 id="wp-results">Power test: ${r.pass ? 'passed' : 'failed'}</h3><ul class="fp-checks">${r.lines.map(l => `<li class="${l.pass ? 'y' : 'n'}">${esc(l.text)}</li>`).join('')}</ul>`;
    const badM = ctx.motors.filter(m => r.motors[m.id] && r.motors[m.id].lines.some(l => !l.pass));
    if (badM.length) s += `<p class="mb-lab">What went wrong</p><ul class="fp-checks">${[].concat(...badM.map(m => r.motors[m.id].lines.filter(l => !l.pass))).slice(0, 10).map(l => `<li class="n">${esc(l.text)}</li>`).join('')}</ul>`;
    if (r.notes.length) s += `<ul class="fp-notes">${r.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>`;
    return s;
  }
  function sideHTML() {
    if (sel && sel.startsWith('m:')) { const m = W.motorOf(ctx, sel.slice(2)); if (m) return `<div class="fp-row"><button id="wp-back">‹ All of it</button></div>` + motorCard(m); }
    if (sel && sel.startsWith('u:')) { const u = W.userOf(ctx, sel.slice(2)); if (u) return `<div class="fp-row"><button id="wp-back">‹ All of it</button></div>` + feederCard(u); }
    return overview();
  }

  // ---------- Changes ----------
  function update() {
    const m = $('#wp-map'); if (m) { const y = m.scrollTop, x = m.scrollLeft; m.innerHTML = svg(); m.scrollTop = y; m.scrollLeft = x; bindMap(); }
    const sd = $('#wp-side'); if (sd) { const y = sd.scrollTop; sd.innerHTML = sideHTML(); sd.scrollTop = y; bindSide(); }
    status();
  }
  function status() {
    const f = job(), t = W.testOf(f), C = W.checks(f, S, ctx), bad = [].concat(...Object.values(C.motors), ...Object.values(C.feeders)).filter(c => !c.ok).length, st = $('#wp-status');
    const live = W.inService(f), same = live && W.keyOf(live.sys) === W.keyOf(S);
    if (st) {
      const ok = same || (t && t.pass) || (!bad && !t);
      st.className = 'fp-status ' + (testing ? '' : ok ? 'y' : 'n');
      st.textContent = testing ? 'Testing…' : same ? '✓ In service' : t && t.pass ? '✓ Passed its test' : bad ? `✗ ${bad} check${bad > 1 ? 's' : ''} to fix` : t ? '✗ Failed its test' : '✓ Ready to test';
    }
    const tb = $('#wp-test'); if (tb) tb.disabled = testing;
    const ib = $('#wp-install'); if (ib) { ib.disabled = !!same || !(t && t.pass); ib.textContent = same ? 'In service' : 'Put it in service'; }
  }
  function save() { const g = G(), f = job(); W.setDraft(f, S); S = W.draft(f); f.changed = Date.now(); g.persist(); }
  function edit(fn) { fn(); last = null; save(); update(); }
  function arm(k) { armed[k] = true; update(); setTimeout(() => { if (armed[k]) { armed[k] = false; if (!el.hidden) update(); } }, 3000); }
  const brOf = () => { const id = sel.slice(2); return S.br[id] || (S.br[id] = { leads: '123' }); };
  const fdOf = () => { const id = sel.slice(2); return S.fd[id] || (S.fd[id] = {}); };

  // ---------- Test, put in service ----------
  function test() {
    if (testing) return;
    testing = true; status();
    setTimeout(() => {
      const g = G(), f = job(); let r = null;
      try { r = W.commission(f, S); } catch (e) { console.error(e); }
      testing = false;
      if (!r) { g.toast('The power test could not run.', 'bad'); update(); return; }
      last = r; W.saveTest(f, r); g.persist();
      for (const m of ctx.motors) if (r.motors[m.id]) bumps[m.id] = r.motors[m.id].bump;
      g.toast(r.pass ? 'Your 480 V side passed its test. Put it in service to run the factory on it.' : 'The power test failed. The results say what each motor and feeder did.', r.pass ? 'ok' : 'bad');
      sel = null; update();
      const h = $('#wp-results'); if (h) h.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }, 30);
  }
  function install() {
    const g = G(), f = job(), e = W.install(f);
    if (e) { g.toast(e, 'bad'); return; }
    f.changed = Date.now(); g.persist();
    try { sessionStorage.setItem('plcfactory.boot', 'play'); sessionStorage.setItem('plcfactory.facpwr', '1'); } catch (err) { /* ignore */ }
    g.toast('Switching your factory over to your feeders…', 'ok'); setTimeout(() => location.reload(), 300);
  }
  function uninstall() {
    const g = G(), f = job(); W.uninstall(f); f.changed = Date.now(); g.persist();
    try { sessionStorage.setItem('plcfactory.boot', 'play'); } catch (e) { /* ignore */ }
    g.toast('Taking your 480 V side out of service: the temporary feeds go back…', 'ok'); setTimeout(() => location.reload(), 300);
  }

  // ---------- Input ----------
  function shell() {
    const f = job();
    return `<div class="fp-bar"><b>POWER</b><span class="fp-title">${esc(f.name)}: the 480 V side</span><span class="sp"></span>
      <button id="wp-status" class="fp-status"></button><button id="wp-test" class="primary">Test it</button><button id="wp-install">Put it in service</button><button id="wp-close">Close</button></div>
      <div class="fp-main"><div class="fp-map wp-map" id="wp-map"></div><div class="fp-side" id="wp-side"></div></div>`;
  }
  function bindShell() {
    $('#wp-close').onclick = close; $('#wp-test').onclick = test; $('#wp-install').onclick = install;
    $('#wp-status').onclick = () => { sel = null; update(); const c = $('#wp-results') || $('#wp-side .fp-checks'); if (c) c.scrollIntoView({ block: 'start', behavior: 'smooth' }); };
  }
  function bindMap() {
    el.querySelectorAll('#wp-svg [data-sel]').forEach(g => g.onclick = () => { const k = g.dataset.sel; sel = sel === k ? null : k; update(); const sd = $('#wp-side'); if (sd) sd.scrollTop = 0; });
  }
  function bindSide() {
    const s = $('#wp-side'), on = (id, fn) => { const b = s.querySelector('#' + id); if (b) b.onclick = fn; };
    const each = (attr, fn) => s.querySelectorAll(`[data-${attr}]`).forEach(b => b.onclick = () => fn(b.dataset[attr]));
    on('wp-back', () => { sel = null; update(); });
    // a motor
    each('prot', v => edit(() => { const b = brOf(); b.prot = v; if (v === 'mpcb') { delete b.a; delete b.ol; } else delete b.r; }));
    each('pa', v => edit(() => { brOf().a = +v; }));
    each('mr', v => edit(() => { brOf().r = v; }));
    each('st', v => edit(() => { const b = brOf(); b.st = v; }));
    each('k', v => edit(() => { brOf().k = v; }));
    each('coil', v => edit(() => { brOf().coil = v; }));
    each('ol', v => edit(() => { brOf().ol = v; }));
    each('vfd', v => edit(() => { const b = brOf(); b.vfd = v; b.p = W.vfdDefault(v); }));
    each('ld', v => edit(() => { brOf().leads = v; delete bumps[sel.slice(2)]; }));
    const d = s.querySelector('#wp-dial'); if (d) d.onchange = () => edit(() => { const v = parseFloat(d.value); brOf().dial = isFinite(v) ? Math.round(v * 100) / 100 : null; });
    s.querySelectorAll('[data-pp]').forEach(i => i.onchange = () => edit(() => { const b = brOf(), v = parseFloat(i.value); if (b.p && isFinite(v)) b.p[i.dataset.pp] = v; }));
    on('wp-bump', () => { const id = sel.slice(2), m = W.motorOf(ctx, id); bumps[id] = W.bump(m, S.br[id]); update(); });
    // a feeder
    each('sp', v => edit(() => { fdOf().sp = +v; }));
    each('br', v => edit(() => { fdOf().a = +v; }));
    each('awg', v => edit(() => { fdOf().awg = v; }));
    // the whole of it
    on('wp-size', () => { if ((Object.keys(S.br).length || Object.keys(S.fd).length) && !armed.size) return arm('size'); armed.size = false; bumps = {}; edit(() => { S = W.suggest(job()); }); });
    on('wp-makers', () => { if (Object.keys(S.br).length && !armed.makers) return arm('makers'); armed.makers = false; bumps = {}; edit(() => { S = W.makers(job(), S); }); });
    on('wp-clear', () => { if (!armed.clear) return arm('clear'); armed.clear = false; bumps = {}; edit(() => { S = W.empty(); }); });
    on('wp-uninst', () => { if (!armed.uninst) return arm('uninst'); armed.uninst = false; uninstall(); });
  }
  // Keys: T tests, Escape goes back to the whole of it or closes
  function key(e) {
    if (/INPUT|SELECT|TEXTAREA/.test((document.activeElement || {}).tagName || '') && e.key !== 'Escape') return;
    if (e.key === 'Escape') { if (sel) { sel = null; update(); } else close(); return; }
    if (e.ctrlKey || e.metaKey) return;
    if (e.key === 't' || e.key === 'T') test();
  }

  P.pwrPlan = { open, close, isOpen, covers, key, state: () => ({ sys: S, ctx, sel, last, testing, bumps }) };
})(window);
