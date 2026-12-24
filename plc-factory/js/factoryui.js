/* PLC Factory - step 6: the panels of your own factory. The job board (what the factory makes, how many a shift,
 * and the steps its line needs), the main switchboard MSB-1 (live power meter, single-line drawing, feeders, arc
 * flash label) and the compressor room. The job is saved in save.factory (see FORMAT.md, "Your factory").
 */
(function (root) {
  'use strict';
  const P = root.PLCF, F = P.FACTORY, G = () => P.game;
  if (!F) return;
  const M = F.MSB;
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const el = document.createElement('div'); el.id = 'fac'; el.hidden = true;
  el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Your factory');
  document.body.appendChild(el);
  let view = null, draft = null, timer = null;
  const t0 = performance.now();

  function open(v) {
    view = v;
    if (document.pointerLockElement) document.exitPointerLock();
    if (G() && G().clearKeys) G().clearKeys();
    if (v === 'job') draft = Object.assign(F.defaults(), (G() && G().save.factory) || {}); // edit a copy until Save
    el.hidden = false; document.body.classList.add('facopen');
    render();
    clearInterval(timer); timer = v === 'msb' || v === 'air' ? setInterval(live, 500) : null;
    const f = el.querySelector('#fc-close'); if (f) f.focus();
  }
  function close() { el.hidden = true; document.body.classList.remove('facopen'); clearInterval(timer); timer = null; view = null; draft = null; }
  const isOpen = () => !el.hidden;
  // A press on something in the hall
  function press(action, down) {
    if (!down) return;
    if (action === 'jobboard') open('job');
    else if (action === 'msb') open('msb');
    else if (action === 'compressor') open('air');
    else if (action === 'plan' && P.factoryPlan) P.factoryPlan.open();
    else if (action === 'build' && P.machineBuilder) P.machineBuilder.open();
    else if (action === 'pipe' && P.pipePlan) P.pipePlan.open();
    else if (action === 'air' && P.airPlan) P.airPlan.open();
    else if (/^(pv|hoa|tank|tv|pd|pi|ti|vi):/.test(action) && P.pipeHall) P.pipeHall.press(action);
    else if (/^(av|cm|cd|ci|ai|ap):/.test(action) && P.airHall) { P.airHall.press(action); if (view === 'air') render(); }
    else if (/^sh:/.test(action) && P.sumpHall) P.sumpHall.press(action);
    else if (/^nc:/.test(action) && P.netHall) P.netHall.press(action);
    else if (action === 'sump' && P.sumpPlan) P.sumpPlan.open();
    else if (action === 'wire' && P.panelPlan) P.panelPlan.open();
  }
  const bar = (tag, title) => `<div class="fc-bar"><b>${tag}</b><span>${esc(title)}</span><span class="sp"></span><button id="fc-close" class="primary">Close</button></div>`;

  // ---------- The job ----------
  function jobHTML() {
    const job = G().save.factory, d = draft, p = F.product(d.product);
    const card = (name, id, on, body, dis) => `<label class="fc-card${dis ? ' locked' : ''}"><input type="radio" name="${name}" value="${id}" ${on ? 'checked' : ''} ${dis ? 'disabled' : ''}>${body}</label>`;
    const prods = F.PRODUCTS.map(q => card('fc-prod', q.id, q.id === d.product, `<b>${esc(q.name)}</b><small>${esc(q.blurb)}</small>${q.open ? '' : '<span class="fc-lock">Opens after the bottling line</span>'}`, !q.open)).join('');
    const sizes = p.sizes ? p.sizes.map(s => card('fc-size', s.id, s.id === d.size, `<b>${esc(s.name)}</b>${s.note ? `<small>${esc(s.note)}</small>` : ''}`)).join('') : '';
    const rates = p.rates.map(r => { const t = F.rateText(p, r); return card('fc-rate', r, r === +d.rate, `<b>${esc(t.head)}</b><small>${esc(t.sub)}</small>${t.note ? `<small class="fc-note">${esc(t.note)}</small>` : ''}`); }).join('');
    const steps = F.steps(d).map((s, i) => `<li><b>${i + 1}. ${esc(s.name)}</b> <span>${esc(s.does || '')}</span>${s.built ? ' <em>built</em>' : ''}</li>`).join('');
    return bar('JOB', job ? job.name : 'Your factory') + `<div class="fc-body"><div class="fc-in">
      <p class="fc-lead">${job ? 'This is the job your factory is built for. ' + (job.layout ? 'Your line is on the floor: the bottle size and the target can still change.' : 'Next, plan the line: where each machine stands and how the conveyors join them.') : 'An empty hall with power and a compressor room. First decide what it makes and how many a shift: the whole line is built for that.'}</p>
      <h3>Name</h3><input id="fc-name" maxlength="40" value="${esc(d.name)}" autocomplete="off" aria-label="Factory name">
      <h3>What it makes</h3><div class="fc-grid">${prods}</div>
      ${sizes ? `<h3>Bottle size</h3><div class="fc-grid">${sizes}</div>` : ''}
      <h3>Target per 15-minute shift</h3><div class="fc-grid">${rates}</div>
      <p class="fc-takt">Takt time: <b>${esc(F.fmtS(F.takt(d)))} s</b> per ${esc(p.unit)}<small>Takt time is the shift time divided by the target. Every machine on the line has to finish a ${esc(p.unit)} within it, or the line falls behind.</small></p>
      <h3>The line it needs</h3><ol class="fc-steps">${steps}</ol>
      <p class="help">The machines come next: you place them on the floor grid, build each one from parts, then pipe, wire and program it.</p>
      <div class="fc-acts"><button class="primary" id="fc-save">${job ? 'Save changes' : 'Start this job'}</button>${job && P.factoryPlan ? `<button id="fc-plan">${job.layout ? 'Change the layout' : 'Plan the line'}</button>` : ''}${job && P.machineBuilder ? '<button id="fc-build">Build the machines</button>' : ''}${job && job.layout && P.pipePlan ? '<button id="fc-pipe">Pipe the product</button>' : ''}${job && job.layout && P.airPlan ? '<button id="fc-air">Pipe the air</button>' : ''}${job && job.layout && P.sumpPlan ? '<button id="fc-sump">Drain the floor</button>' : ''}${job && P.panelPlan ? '<button id="fc-wire">Wire the machines</button>' : ''}${job && job.layout && P.pwrPlan ? '<button id="fc-power">Power it</button>' : ''}${job && P.safePlan ? '<button id="fc-safe">Make it safe</button>' : ''}${job && job.layout && P.netPlan ? '<button id="fc-net">Network it</button>' : ''}${job && job.layout && P.linkPlan ? '<button id="fc-link">Link the line</button>' : ''}${job && job.layout && P.ACCEPT && P.hmi && P.game && P.game.LINE ? '<button id="fc-acc">Acceptance run</button>' : ''}<button id="fc-cancel">Cancel</button>${job ? '<span class="sp"></span><button id="fc-clear" class="danger">Clear the job</button>' : ''}</div>
    </div></div>`;
  }
  function bindJob() {
    el.querySelectorAll('input[type=radio]').forEach(r => r.onchange = () => {
      const k = { 'fc-prod': 'product', 'fc-size': 'size', 'fc-rate': 'rate' }[r.name];
      draft[k] = k === 'rate' ? +r.value : r.value;
      if (k === 'product') draft = Object.assign(draft, F.norm(draft)); // a new product brings its own sizes and rates
      const y = el.querySelector('.fc-body').scrollTop; render(); el.querySelector('.fc-body').scrollTop = y;
      const back = el.querySelector(`input[name="${r.name}"][value="${r.value}"]`); if (back) back.focus({ preventScroll: true });
    });
    $('#fc-name').oninput = e => { draft.name = e.target.value; };
    $('#fc-save').onclick = save;
    $('#fc-cancel').onclick = close;
    const pl = $('#fc-plan'); if (pl) pl.onclick = () => { close(); P.factoryPlan.open(); };
    const bm = $('#fc-build'); if (bm) bm.onclick = () => { close(); P.machineBuilder.open(); };
    const pp = $('#fc-pipe'); if (pp) pp.onclick = () => { close(); P.pipePlan.open(); };
    const pa = $('#fc-air'); if (pa) pa.onclick = () => { close(); P.airPlan.open(); };
    const ps = $('#fc-sump'); if (ps) ps.onclick = () => { close(); P.sumpPlan.open(); };
    const pw = $('#fc-wire'); if (pw) pw.onclick = () => { close(); P.panelPlan.open(); };
    const po = $('#fc-power'); if (po) po.onclick = () => { close(); P.pwrPlan.open(); };
    const sf = $('#fc-safe'); if (sf) sf.onclick = () => { close(); P.safePlan.open(); };
    const nw = $('#fc-net'); if (nw) nw.onclick = () => { close(); P.netPlan.open(); };
    const lk = $('#fc-link'); if (lk) lk.onclick = () => { close(); P.linkPlan.open(); };
    // (Part 6c) the acceptance run is on the central HMI by the desk: this opens it
    const ac = $('#fc-acc'); if (ac) ac.onclick = () => { close(); P.hmi.open(null); };
    const c = $('#fc-clear');
    if (c) c.onclick = () => {
      const g = G(), onFloor = g.MACHINES.length > 0;
      if (!c.dataset.armed) { c.dataset.armed = 1; c.textContent = onFloor ? 'Tap again: your line comes off the floor too' : 'Tap again to clear the job'; setTimeout(() => { if (c.isConnected) { delete c.dataset.armed; c.textContent = 'Clear the job'; } }, 3000); return; }
      // the line's machines go with the job: their PLC programs, terminal drafts and work orders (save.m.f1 ... f7, and
      // UCP-1's u1). A machine you installed put its maker's program there, and a new job's stand-in must not run it.
      delete g.save.factory;
      for (const id of Object.keys(g.save.m || {})) if (/^(f\d+|u1)$/.test(id)) delete g.save.m[id];
      g.persist(); changed(); close();
      if (P.factoryPlan) P.factoryPlan.ghosts();
      if (onFloor) { try { sessionStorage.setItem('plcfactory.boot', 'play'); } catch (e) { /* ignore */ } g.toast('Job cleared. Taking your line off the floor…'); setTimeout(() => location.reload(), 300); return; }
      g.toast('Job cleared. The job board is blank again.');
    };
  }
  function save() {
    const g = G(), old = g.save.factory, now = Date.now();
    const job = F.norm(Object.assign({}, old || {}, draft, { created: (old && old.created) || now, changed: now }));
    g.save.factory = job; g.persist(); changed(); close();
    const p = F.product(job.product);
    // a line on the floor changes over to the new bottle size (the central HMI's recipe does the same)
    const swap = g.LINE && g.MOD && g.MOD.changeover && old && old.size !== job.size && job.size !== 'both';
    if (swap) g.MOD.changeover(g.LINE, +job.size);
    g.toast(`${job.name}: ${job.rate.toLocaleString('en-US')} ${p.units} a shift, takt time ${F.fmtS(F.takt(job))} s. ${old ? 'Job updated.' + (swap ? ` The line's recipe is now ${F.sizeLabel(job)}.` : '') : 'The job is on the board. Next, plan the line.'}`, 'ok');
  }
  // The job board in the hall shows the job
  function changed() { const g = G(); if (g.scene && g.scene.refreshBoard) g.scene.refreshBoard(g.save.factory || null); }

  // ---------- MSB-1 ----------
  // In a ready-made plant (site.js) the switchboard, the feeders and the air are the plant's own, not your job's
  const site = () => (P.SITE && P.SITE.cur ? P.SITE : null);
  const feedJob = () => (site() ? { feeders: site().list } : G().save.factory);
  function feedActs(f) {
    if (f.spare) return '<td></td>';
    if (f.fixed) return `<td><small>Stays on: ${esc(f.fixed)}</small></td>`;
    const b = (act, t) => `<button data-fd="${f.n}:${act}">${t}</button>`;
    return `<td class="fc-fd">${f.lock ? `<b>OFF, locked by ${esc(f.who)}</b> ${b('unlock', 'Remove my lock')}` : f.trip ? `<b class="trip">TRIPPED</b> ${b('off', 'Reset it to OFF')}` : f.on ? `ON ${b('off', 'Turn OFF')}` : `<b>OFF</b> ${b('lock', 'Put my lock on')} ${b('on', 'Turn ON')}`}${f.m && P.shift && P.shift.active ? ` <button data-fl="${f.n}">Look at it</button>` : ''}</td>`;
  }
  function meterHTML() {
    const g = G(), load = site() ? site().liveLoad(g.MACHINES, g.LINE) : P.PWR && g && g.save.factory ? P.PWR.liveLoad(g.MACHINES, g.save.factory, g.LINE) : null;
    const r = F.meter((performance.now() - t0) / 1000, null, load), v = x => x.toFixed(1), a = x => x < 10 ? x.toFixed(1) : x.toFixed(0);
    return `<div class="fc-meter">
      <span><small>V A-B</small> ${v(r.vab)}</span><span><small>V B-C</small> ${v(r.vbc)}</span><span><small>V C-A</small> ${v(r.vca)}</span>
      <span><small>V A-N</small> ${v(r.van)}</span><span><small>V B-N</small> ${v(r.vbn)}</span><span><small>V C-N</small> ${v(r.vcn)}</span>
      <span><small>I A</small> ${a(r.amps[0])} A</span><span><small>I B</small> ${a(r.amps[1])} A</span><span><small>I C</small> ${a(r.amps[2])} A</span>
      <span><small>kW</small> ${r.kw.toFixed(1)}</span><span><small>PF</small> ${r.pf === null ? '---' : r.pf.toFixed(2)}</span><span><small>Hz</small> ${r.hz.toFixed(2)}</span>
    </div><p class="help">Voltage unbalance ${r.unbalance.toFixed(2)} %. Motors want it under 1 %.</p>`;
  }
  function live() {
    if (!isOpen()) return;
    if (view === 'msb') { const b = $('#fc-meter'); if (b) b.innerHTML = meterHTML(); }
    if (view === 'air') { const b = $('#fc-airlive'), rt = G().LINE && G().LINE.air; if (b && rt) b.innerHTML = airLive(rt); }
  }
  function arcHTML() {
    const A = M.arc;
    return `<div class="fc-arc" role="img" aria-label="Arc flash label"><div class="hd">WARNING</div><div class="t">Arc Flash and Shock Hazard<br><small>Appropriate PPE required</small></div>
      <dl><dt>Nominal voltage</dt><dd>${M.volts} VAC</dd><dt>Arc flash boundary</dt><dd>${esc(A.boundary)}</dd><dt>Incident energy</dt><dd>${A.energy} cal/cm²</dd>
      <dt>Working distance</dt><dd>${esc(A.dist)}</dd><dt>Limited approach</dt><dd>${esc(A.limited)}</dd><dt>Restricted approach</dt><dd>${esc(A.restricted)}</dd>
      <dt>Equipment</dt><dd>${esc(M.id)}</dd><dt>Study date</dt><dd>${esc(A.date)}</dd></dl></div>`;
  }
  // Single-line drawing: utility, transformer T-1, the main, the meter, the bus and the twelve feeders
  function sld(job) {
    const W = 780, Hs = site() ? 420 : 372, cx = 110, bx0 = 50, bx1 = 760, by = 228, X = (x, y, t, c, a) => `<text x="${x}" y="${y}"${c ? ` class="${c}"` : ''}${a ? ` text-anchor="${a}"` : ''}>${esc(t)}</text>`;
    const L = (x1, y1, x2, y2, col, w) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${col || '#e9eef2'}" stroke-width="${w || 2.5}"/>`;
    const o = [`<svg viewBox="0 0 ${W} ${Hs}" role="img" aria-label="Single-line drawing of ${esc(M.id)}">`];
    o.push(L(cx, 8, cx, 52), X(cx + 16, 24, 'Utility, ' + M.xfmr.pri + ', 3 phase'), X(cx + 16, 42, 'overhead line from the street', 'm'));
    o.push(`<circle cx="${cx}" cy="70" r="18" fill="none" stroke="#e9eef2" stroke-width="2.5"/><circle cx="${cx}" cy="96" r="18" fill="none" stroke="#e9eef2" stroke-width="2.5"/>`);
    o.push(X(cx + 30, 70, M.xfmr.id + '  ' + M.xfmr.kva + ' kVA, Z ' + M.xfmr.z + ' %'), X(cx + 30, 88, M.xfmr.pri + ' delta to ' + M.xfmr.sec + ' wye', 'm'), X(cx + 30, 104, 'neutral solidly grounded', 'm'));
    o.push(L(cx - 18, 100, cx - 40, 100), L(cx - 40, 100, cx - 40, 114), L(cx - 50, 114, cx - 30, 114), L(cx - 46, 119, cx - 34, 119), L(cx - 42, 124, cx - 38, 124));
    o.push(L(cx, 114, cx, 142), `<rect x="${cx - 13}" y="142" width="26" height="26" fill="#1b232a" stroke="#ffd23f" stroke-width="2.5"/>`, X(cx, 160, 'M', 's', 'middle'));
    o.push(X(cx + 26, 152, 'Main breaker ' + M.main + ' A, LSIG trip unit'), X(cx + 26, 168, 'insulated case, ' + M.aic + ' kA interrupting', 'm'));
    o.push(L(cx, 168, cx, by), `<circle cx="${cx}" cy="196" r="7" fill="none" stroke="#9fb0bd" stroke-width="2"/>`, L(cx + 7, 196, cx + 34, 196, '#9fb0bd', 2),
      `<circle cx="${cx + 48}" cy="196" r="14" fill="none" stroke="#9fb0bd" stroke-width="2"/>`, X(cx + 48, 200, 'PM', 's', 'middle'), X(cx + 70, 200, 'Power meter PM-1 (CTs on the bus)', 'm'));
    o.push(L(bx0, by, bx1, by, '#ffd23f', 5), X(bx1, by - 26, M.id + ' bus ' + M.bus + ' A, ' + M.volts + 'Y/' + M.ln + ' V, 3 phase 4 wire', null, 'end'),
      X(bx1, by - 10, 'Available fault current about ' + M.fault + ' kA', 'm', 'end'));
    F.feeders(job).forEach((f, i) => {
      const x = bx0 + 30 + i * ((bx1 - bx0 - 60) / (M.feeders - 1));
      o.push(L(x, by, x, by + 30), `<rect x="${x - 9}" y="${by + 30}" width="18" height="18" fill="#1b232a" stroke="${f.spare ? '#6d7b86' : '#ffd23f'}" stroke-width="2"/>`, L(x, by + 48, x, by + 84, f.spare ? '#6d7b86' : '#e9eef2'));
      o.push(`<path d="M${x - 5} ${by + 78} L${x} ${by + 88} L${x + 5} ${by + 78}" fill="none" stroke="${f.spare ? '#6d7b86' : '#e9eef2'}" stroke-width="2"/>`);
      o.push(X(x, by + 106, 'F' + f.n, 's', 'middle'), site() ? `<text x="${x - 4}" y="${by + 120}" class="m" transform="rotate(38 ${x - 4} ${by + 120})">${esc(f.spare ? 'SPARE' : f.name.replace(/ (panel|compressor|dryer)$|, by .*$/, ''))}</text>`
        : X(x, by + 122 + (i % 2) * 14, f.spare ? 'SPARE' : f.name, 'm', 'middle')); // slanted, or every other name a line lower: 18 feeders are close together
    });
    o.push('</svg>');
    return o.join('');
  }
  function msbHTML() {
    const job = feedJob(), S = site();
    return bar(M.id, 'Main switchboard') + `<div class="fc-body"><div class="fc-in">
      <p class="fc-lead">Everything in this ${S ? 'plant' : 'factory'} gets its power from here. ${(() => { const n = F.feeders(job).filter(f => !f.spare).length; return n ? `${n} of its ${M.feeders} feeder spaces ${S ? 'are used. Each breaker below is a lockout point: the machine it feeds is dead up to the top of its own disconnect.' : 'feed your factory.'}` : `${M.feeders} feeder spaces, all spare: until your own 480 V side is in service ("Power it" on the job panel), the machines run on the contractor's temporary feeds.`; })()}</p>
      <div class="fc-cols"><div><h3>Power meter PM-1</h3><div id="fc-meter">${meterHTML()}</div></div><div><h3>Arc flash label</h3>${arcHTML()}</div></div>
      <h3>Single-line drawing</h3><div class="fc-sld">${sld(job)}</div>
      <h3>Feeders</h3><table class="fc-feed"><thead><tr><th>Feeder</th><th>Breaker</th><th>Cable</th><th>Feeds</th>${S ? '<th>Breaker is</th>' : ''}</tr></thead><tbody>${F.feeders(job).map(f => `<tr><td>F${f.n}</td><td>${f.spare ? 'Space, no breaker yet' : f.amps + ' A'}</td><td>${f.spare || !f.awg ? '' : `${f.len} m, ${f.awg} AWG`}</td><td>${esc(f.name)}</td>${S ? feedActs(f) : ''}</tr>`).join('')}</tbody></table>
      <h3>On the real job</h3><ul class="fc-notes">
        <li>480 V, 3 phase runs the motors and drives. 277 V (one phase to neutral) runs the hall lights. The 120 V and 24 V for controls come from a transformer and a power supply in each machine's panel.</li>
        <li>Keep the floor in front clear: ${M.space} m of working space, so you can work on it and get away from it (NEC 110.26).</li>
        <li>An open door here means 480 V within reach. Inside the arc flash boundary (${esc(M.arc.boundary)}) you wear arc-rated PPE of at least ${Math.ceil(M.arc.energy)} cal/cm². Better: switch the feeder off, lock it out, and test before you touch.</li>
        <li>${S ? 'Lock out at the feeder when the work is on the machine\'s disconnect or its cable: turning DS1 off leaves its top terminals live. Turn the breaker OFF, put your lock on, then try to start the machine and measure at DS1.' : 'Each feeder is a lockout point. When you wire a machine, you pick a spare feeder and size its breaker and cable for that machine\'s motors.'}</li>
      </ul>
    </div></div>`;
  }

  // ---------- The compressor room ----------
  // Empty until your air is in service (Part 3b): then what the compressors are doing, the receiver, and the air at each machine
  function airLive(rt) {
    const A = P.AIR, R = rt.read('R-1'), st = c => c.mode === 'off' ? 'OFF' : c.trip ? 'TRIPPED' : c.state === 'load' || c.state === 'run' ? `making air, ${c.kw.toFixed(1)} kW` : c.state === 'unload' ? `unloaded, ${c.kw.toFixed(1)} kW` : 'stopped (Auto)';
    return `<div class="fc-meter"><span><small>R-1 receiver</small> ${R.p.toFixed(2)} bar</span><span><small>The line draws</small> ${A.fls(rt.demand())}</span>${rt.pl.cs.map(c => `<span><small>${c.id}</small> ${esc(st(c))}</span>`).join('')}</div>
      <table class="fc-feed"><thead><tr><th>Machine</th><th>At the machine</th><th>Into its regulator</th></tr></thead><tbody>${rt.users.map(s => `<tr><td>${esc(s.u.kind === 'mach' ? s.u.name : s.u.id)}</td><td>${s.p.toFixed(2)} bar</td><td>${s.pin.toFixed(2)} bar</td></tr>`).join('')}</tbody></table>`;
  }
  function airHTML() {
    const g = G(), f = g.save.factory, A = P.AIR, rt = g.LINE && g.LINE.air, row = A && f && f.layout ? A.row(f) : null, plan = !site() && f && f.layout && P.airPlan;
    if (rt) return bar('AIR', 'Compressor room') + `<div class="fc-body"><div class="fc-in">
      <p class="fc-lead">${site() ? 'The plant\'s compressed air' : 'Your compressed air is in service'}: ${esc(rt.pl.cs.map(c => c.id + ', ' + c.d.name.toLowerCase() + ', ' + c.d.spec).join('; '))}.</p>
      <div id="fc-airlive">${airLive(rt)}</div>
      <div class="fc-acts">${rt.pl.cs.map(c => `<button data-cm="${c.id}">${c.id}: switch to ${c.mode === 'auto' ? 'OFF' : 'AUTO'}</button>`).join('')}${plan ? '<span class="sp"></span><button id="fc-airplan">Change the air plan</button>' : ''}</div>
      <h3>In the hall</h3><p>Each compressor's Auto/Off switch is on its panel. The ball valve at the top of each drop shuts that machine's air: lock it shut before you work on the drop, and the machine's dump valve vents what is left in it.${site() ? ' UCP-1, by the switchboard, watches the compressors and the header: the amber beacon over this room\'s door means low air or a compressor fault.' : ''}</p>
    </div></div>`;
    return bar('AIR', 'Compressor room') + `<div class="fc-body"><div class="fc-in">
      <p class="fc-lead">${row && row[1] !== 'Not piped yet: a rented compressor outside feeds the line' ? 'Your air plan: ' + esc(row[1]).replace(/^./, c => c.toLowerCase()) + '. Until it is in service, a rented compressor outside feeds the line.' : 'Empty, for now. The pads are poured and the air header is capped. A rented compressor outside feeds the line until you put your own air in service.'}</p>
      <table class="fc-feed"><thead><tr><th>Pad</th><th>For</th></tr></thead><tbody>
        <tr><td>C-1, C-2</td><td>Two air compressors: one runs and one stands by, or both run at the peak</td></tr>
        <tr><td>R-1</td><td>The air receiver tank: it stores air, so the compressors don't start and stop all the time</td></tr>
        <tr><td>D-1</td><td>The air dryer: it takes the water out of the air before it gets to valves and cylinders</td></tr></tbody></table>
      <h3>The air header</h3><p>The blue pipe up high is the header that will carry air to the line. It is capped where it comes out of the room, and its isolation valve is closed: the lever is across the pipe.</p>
      <h3>When you pipe the factory</h3><p>You add up the air your machines use, pick the compressors and size the receiver, then run the header and a drop to each machine. Leaks, a wet dryer and low pressure then turn into breakdowns on your shifts.</p>
      ${plan ? `<div class="fc-acts"><button class="primary" id="fc-airplan">${A.draft(f) ? 'Open your air plan' : 'Plan the compressed air'}</button></div>` : '<p class="help">Plan and build your line first: the air header runs to its machines.</p>'}
    </div></div>`;
  }

  function render() {
    if (!view) return;
    el.innerHTML = view === 'job' ? jobHTML() : view === 'msb' ? msbHTML() : airHTML();
    $('#fc-close').onclick = close;
    if (view === 'job') bindJob();
    if (view === 'msb') el.querySelectorAll('[data-fd]').forEach(x => x.onclick = () => {
      const g = G(), [n, act] = x.dataset.fd.split(':'), pr = P.profiles && P.profiles.current(), fd = site().list[n - 1], msg = site().feederDo(+n, act, (pr && pr.name) || 'you'); if (!msg) return;
      if (P.sound) P.sound.play(/lock/.test(act) ? 'lock' : 'clunk', g.MACHINES[0]);
      g.toast(msg, act === 'lock' ? 'ok' : fd.trip ? 'warn' : '');
      if (fd.trip && P.shiftUI) P.shiftUI.charge(100, `MSB-1 F${n}: you closed the breaker onto a shorted cable.`); if (g.scene.refreshMSB) g.scene.refreshMSB();
      const b = el.querySelector('.fc-body'), y = b.scrollTop; render(); el.querySelector('.fc-body').scrollTop = y;
    });
    // on a shift: the breaker and its cable, to test and repair
    if (view === 'msb') el.querySelectorAll('[data-fl]').forEach(x => x.onclick = () => { const f = site().list[x.dataset.fl - 1], m = G().MACHINES.find(q => q.id === f.m); close(); if (m && P.shiftUI) P.shiftUI.inspect(m, 'feed:F' + f.n); });
    if (view === 'air') {
      const b = $('#fc-airplan'); if (b) b.onclick = () => { close(); P.airPlan.open(); };
      el.querySelectorAll('[data-cm]').forEach(x => x.onclick = () => { if (P.airHall) P.airHall.press('cm:' + x.dataset.cm); render(); });
    }
  }

  P.factoryUI = { open, close, isOpen, press, view: () => view, refresh: changed };
})(window);
