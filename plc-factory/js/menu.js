/* PLC Factory - main menu, player picker, pause menu, settings, save export/import. */
(function (root) {
  'use strict';
  const P = root.PLCF, PR = P.profiles, G = P.game;
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const BOOT = 'plcfactory.boot';
  const el = document.createElement('div');
  el.id = 'menu'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
  document.body.appendChild(el);
  const touch = matchMedia('(pointer: coarse)').matches;
  let screen = 'who', paused = false, msg = '';

  const ago = t => {
    const m = Math.round((Date.now() - t) / 60000);
    if (m < 2) return 'just now'; if (m < 60) return m + ' min ago';
    const h = Math.round(m / 60); if (h < 24) return h + ' h ago';
    return new Date(t).toLocaleDateString();
  };
  const skillsLine = () => { try { const v = P.SKILLS.view(G.save || {}); return `${v.proven} of ${v.total} proven: tests passed and breakdowns fixed.`; } catch (e) { return 'What you have proven.'; } };
  const frame = (title, body, back) => `<div class="mbox">
      <div class="mtop">${back ? `<button class="mback" data-go="${back}" aria-label="Back">← Back</button>` : ''}<h1 class="logo">PLC <span>Factory</span></h1></div>
      ${title ? `<h2>${title}</h2>` : ''}${msg ? `<p class="mmsg">${esc(msg)}</p>` : ''}${body}</div>`;

  const SCREENS = {
    who() {
      const list = PR.list().sort((a, b) => b.last - a.last);
      return frame("Who's playing?", `<div class="plist">
        ${list.map(p => `<div class="pcard"><button class="pmain" data-pick="${p.id}"><b>${esc(p.name)}</b><small>${PR.DIFFS[p.diff].name} · ${ago(p.last)}</small></button>
          <button class="pmore" data-export="${p.id}" title="Save a backup file">Export</button><button class="pmore" data-del="${p.id}" title="Delete this player">Delete</button></div>`).join('')}
        ${list.length < PR.MAX ? `<button class="pnew" data-go="new">+ New player</button>` : `<p class="help">There is room for ${PR.MAX} players. Delete one to add another.</p>`}
        </div>
        <div class="mrow"><label class="fbtn">Import save file<input type="file" id="m-import" accept=".json,application/json,text/plain" hidden></label></div>
        <p class="help">Each player has their own progress, so a friend can try the game without touching yours. Export saves a backup file you can import on another PC or phone.</p>`);
    },
    new() {
      return frame('New player', `<label class="mfield">Name<input id="m-name" maxlength="18" autocomplete="off" placeholder="Your name"></label>
        <p class="mlab">Difficulty</p><div class="diffs">${Object.keys(PR.DIFFS).map((k, i) => `<label class="diff"><input type="radio" name="m-diff" value="${k}" ${i === 1 ? 'checked' : ''}><b>${PR.DIFFS[k].name}</b><small>${PR.DIFFS[k].blurb}</small></label>`).join('')}</div>
        <div class="mrow"><button class="primary big" id="m-create">Create player</button></div>`, 'who');
    },
    home() {
      const p = PR.current();
      const pl = P.plant ? P.plant.current() : null, fac = !!pl && pl.id === 'factory', built = fac && !!(G.save && G.save.factory && G.save.factory.layout);
      // (Part 7a) your factory's shifts open once its line is in production (a passed acceptance run, nothing changed since)
      const fj = fac && G.save ? G.save.factory : null, prod = !!(fj && fj.prod && P.ACCEPT && fj.prod.key === P.ACCEPT.prodKey(fj) && !P.ACCEPT.blockers(fj).length);
      return frame('', `<p class="hello">Hi <b>${esc(p.name)}</b> · ${PR.DIFFS[p.diff].name}</p>
        ${pl ? `<div class="mplant"><span>Plant: <b>${esc(pl.name)}</b></span><button data-go="plants">Choose a plant</button></div>` : ''}
        <div class="mbig">
          <button class="primary big" data-act="free"><b>Free play</b><small>${fac ? (built ? 'Your own factory: walk your line, build its machines from parts, change the layout.' : 'Your own factory: an empty hall with power and a compressor room. Pick what it makes, then build its line.') : pl && pl.id !== 'training' ? 'Walk the whole line, run it from the control room, and take its work orders.' : 'All the cells and their work orders.'} No breakdowns, no clock.</small></button>
          <button class="big" data-act="build"><b>Build a machine</b><small>Cell 7, the build bay${pl && pl.id !== 'training' ? ' in the Training center' : ''}: pick a job card, place parts, wire, program and commission your own machine.</small></button>
          ${fac && prod ? `<button class="big" data-act="shift"><b>Start a shift</b><small>15 minutes running your own line: breakdown calls on the machines you built, against the downtime clock.</small></button>` : fac ? `<button class="big" data-act="shift" disabled><b>Start a shift</b><small>${built ? 'Shifts start once your line is in production: pass its acceptance run on the central HMI.' : 'Shifts start once your line runs. Your factory has no machines yet.'}</small></button>` : `<button class="big" data-act="shift"><b>Start a shift</b><small>15 minutes of breakdown calls against the downtime clock${pl && pl.id !== 'training' ? ', scored on the line\'s OEE too' : ''}. ${(() => { const c = (G.save && G.save.career) || null; return c ? 'Rank: ' + esc(c.rank) + ', best score ' + c.best + '.' : 'Your first shift.'; })()}</small></button>`}
          <button class="big" data-go="howto"><b>How to play</b><small>Controls for PC and phone, and the terminal.</small></button>
          <button class="big" data-go="settings"><b>Settings</b><small>Names, ladder view, difficulty, progress.</small></button>
          ${P.SKILLS ? `<button class="big" data-go="skills"><b>Your skills</b><small>${skillsLine()}</small></button>` : ''}
        </div>
        <div class="mrow"><button data-act="switch">Switch player</button><button data-export="${p.id}">Export my save</button></div>`, null);
    },
    // (step 6 Part 7d) your skills: what you have proven, a test passed or a breakdown fixed on a shift
    skills() {
      const S = P.SKILLS, save = G.save || {};
      S.scan(save);
      const v = S.view(save), dt = t => (t ? new Date(t).toLocaleDateString() : '');
      const row = k => `<div class="sk ${k.proven ? 'yes' : 'no'}" data-skill="${k.id}">
          <div class="sk-h"><b>${esc(k.name)}</b><span class="sk-st">${k.proven ? '✓ Proven' : 'Not yet'}</span></div>
          <p class="sk-w">${esc(k.what)}</p>
          ${k.tests.length ? `<p class="sk-p"><span>Tests passed</span> ${k.tests.slice(0, 3).map(esc).join('; ')}${k.tests.length > 3 ? `; and ${k.tests.length - 3} more` : ''}.</p>` : ''}
          ${k.fixes ? `<p class="sk-p"><span>Fixed on a shift</span> ${k.fixes} breakdown${k.fixes === 1 ? '' : 's'}. Last: ${esc(S.lastText(k.last))}, ${dt(k.last && k.last.at)}.</p>` : ''}
          ${k.proven ? '' : `<p class="sk-how"><span>How to prove it</span> ${esc(k.how)}</p>`}</div>`;
      return frame('Your skills', `<p class="help">Like the skills matrix a plant keeps for its maintenance techs. A skill is proven by a test you passed or a breakdown you fixed on a shift. <b>${v.proven} of ${v.total}</b> proven.</p>
        <div class="skbar" role="img" aria-label="${v.proven} of ${v.total} skills proven"><i style="width:${Math.round(v.proven / v.total * 100)}%"></i></div>
        ${v.areas.map(a => `<h3>${esc(a.name)}</h3><div class="sks">${a.skills.map(row).join('')}</div>`).join('')}`, paused ? 'pause' : 'home');
    },
    plants() {
      const cur = P.plant.current();
      return frame('Choose a plant', `<div class="plants">${P.plant.list().map(p => `<button class="pl ${p.id === cur.id ? 'cur' : ''}" ${p.built ? `data-plant="${p.id}"` : 'disabled'}>
          <span class="pl-lv">${p.level ? 'Level ' + p.level : 'Training'}</span><b>${esc(p.name)}</b><small>${esc(p.blurb)}</small>
          <span class="pl-sk">Learn: ${esc(p.skills)}</span><span class="pl-st">${p.id === cur.id ? 'You are here' : p.built ? 'Open' : 'Under construction'}</span></button>`).join('')}</div>
        <p class="help">Every plant is open: pick where you want to work. Plants marked under construction arrive in the next updates.</p>`, 'home');
    },
    howto() {
      return frame('How to play', `<div class="howto">
        <h3>Moving around</h3>
        <p><b>PC:</b> W A S D or the arrow keys to walk, Shift to run, click the view and move the mouse to look. E uses what the circle points at. V (or the 3rd person button) switches between third and first person. Esc opens this menu.</p>
        <p><b>Phone:</b> the stick at the bottom left walks, drag anywhere else to look, and the yellow Use button uses what the circle points at. The Menu button is at the top right.</p>
        <h3>The job</h3>
        <p>Each training cell has a programming PC on a desk; in the plants, each machine has a programming laptop on a stand by its control panel. Use it to open the terminal. Read a work order, build the ladder logic, press <b>Download to PLC</b>, then <b>Download and test</b>.</p>
        <h3>Building ladder logic</h3>
        <p>Drag a piece like “Is it on?” onto a green spot, then pick its tag by name. Branch makes an OR path. Step 1 rung runs the PLC in slow motion so you can watch the power flow. Glossary explains every word.</p>
        <h3>Studio 5000 tags</h3>
        <p>Every machine has a CompactLogix 5380 with 5069 I/O cards, programmed the Studio 5000 way: with named tags, not addresses. An input like START_PB is an alias tag for its point on the card, Local:1:I.Pt00.Data. Timers count in milliseconds (TMR0.ACC, TMR0.DN). Make your own BOOL, TIMER, COUNTER, DINT and REAL tags with <b>Tags</b> in the ladder editor, or with <b>+ New tag</b> in any tag picker. Analog cards send the raw loop current, 4 to 20 mA. Each program scales it into °C, kg or bar with a CPT, using the transmitter range on the prints.</p>
        <h3>At the machine</h3>
        <p>Press the real START and STOP buttons, open air valves, and watch the stack light and the readout at the top left. Overview shows the whole floor.</p>
        <h3>Finding a fault with the meter</h3>
        <p>Open the control panel or the prints. The meter has a red and a black lead: tap a ring (a test point) to put the waiting lead there. Leave black on 0V and move red along the circuit, from the fuse out to the device and back to the PLC card. Where the 24 V stops is where the fault is. <b>Ω continuity</b> (ohms) only works with the machine locked out. <b>Where next?</b> tells you where to measure, not what is broken. When you find it, lock out and pick the repair under <b>Work at this point</b>. In free play, <b>Practice fault</b> breaks something for you to find.</p>
        <h3>Motors and the 480 V side</h3>
        <p>In the panel, tap <b>480 V power</b> to see the disconnect, the branch fuses, each contactor (K), its overload (OL) and the motor's terminal box. Put the meter on <b>V AC</b> and measure phase to phase (L1-L2, L2-L3, L3-L1) down a branch: all three pairs should read about 480 V, and where one pair drops, the open is just above. Put on arc-flash PPE before you measure anything live, and remember the top of DS1 stays live even with it off. With the power locked out, <b>Ω</b> checks fuses, contacts (push the contactor in by hand) and windings. <b>A clamp</b> reads the current in one wire: much more than the nameplate FLA means the motor is working too hard. A tripped overload needs its blue <b>R</b> button pressed once it has cooled, then START.</p>
        <h3>The switchboard, UCP-1 and the compressors</h3>
        <p>Every ready-made plant has its own main switchboard <b>MSB-1</b> on the back wall, the utilities panel <b>UCP-1</b> beside it, and a compressor room past the end of the line. Use MSB-1 to read the power meter and to turn a machine's feeder off and lock it: then even the top of its disconnect is dead. The blue pipe overhead carries the air to a ball valve and a regulator at each machine. Shut a valve or switch a compressor off, and watch the pressure fall. UCP-1's own HMI shows the compressors and the alarms.</p>
        <p>On a shift these break down too. A machine that is dead from its disconnect up has lost its feeder: go to MSB-1, and never turn a tripped breaker back on before you have found out why it tripped. When UCP-1 says something the machines don't agree with, compare its reading with a second gauge.</p>
        <h3>Safety circuits</h3>
        <p>Every machine has a red <b>E-STOP</b> and a blue <b>RESET</b> on its pushbutton station. The E-stop opens a safety relay (SR1, a Guardmaster GSR) or, on the car parts line, a GuardLogix safety controller (GLX1). It drops the safety contactors KS1 and KS2, which cut the 480 V to the motors no matter what the PLC does. Guards and light curtains are wired into the same circuit. The PLC only reads <b>SAFETY_OK</b> (Local:1:I.Pt15.Data): it stops its sequence and waits. To restart: twist the E-stop out (or close the guard), press the blue <b>RESET</b> briefly at the machine, then <b>START</b>. A GuardLogix wants its E-stop tested (pressed and pulled out) after every power-up. An E-stop is not a lockout: lock out before you reach in. The panel's <b>Safety</b> tab and the prints' sheet 4 show the safety circuit with test points. The bakery oven's burner has a flame safeguard (FSG1): the PLC only calls for heat, and FSG1 runs the purge, the ignition and the flame proving itself. After a flame failure it locks out until you press RESET at the oven.</p>
        <h3>Your skills</h3>
        <p>Menu, then <b>Your skills</b>: a skills matrix like the one a plant keeps for its maintenance techs. A skill is proven by a test you passed (a work order, your factory's commissioning tests) or a breakdown you fixed on a shift. A repair done locked out, with the air dumped and a try-out, also proves lockout/tagout. Each skill you haven't proven says how to prove it.</p></div>`, paused ? 'pause' : 'home');
    },
    settings() {
      const SO = P.sound ? P.sound.settings() : null;
      const sl = (k, label) => `<div class="set"><span><b>${label}</b></span><input type="range" min="0" max="100" value="${Math.round(SO[k] * 100)}" data-vol="${k}" aria-label="${label}"></div>`;
      const sound = () => !SO ? '' : onoff('mute', !SO.mute, 'Sound', 'Machines, alarms and radio calls. You can hear faults: a jam groans, a torn cup hisses.')
        + (SO.mute ? '' : sl('master', 'Volume') + sl('machines', 'Machines') + sl('radio', 'Radio and alarms'));
      const p = PR.current(), ed = G.editor;
      const onoff = (id, on, label, hint) => `<div class="set"><span><b>${label}</b><small>${hint}</small></span><button class="tog${on ? ' on' : ''}" data-set="${id}" aria-pressed="${on}">${on ? 'On' : 'Off'}</button></div>`;
      return frame('Settings', `
        ${p.diff === 'engineer' ? '' : onoff('names', !ed.plcNames, 'Friendly names', 'Show “Is it on?” instead of XIC first.')}
        ${onoff('paper', ed.paper, 'Paper ladder', 'White background like a printout. Off is the dark view.')}
        <div class="set"><span><b>Labels on machines</b><small>Near: machine names, plus the tags for what you aim at. All: every tag. Off: none.</small></span><button class="tog${(document.querySelector('#labels').dataset.mode || 'near') !== 'off' ? ' on' : ''}" data-set="labels">${{ near: 'Near', all: 'All', off: 'Off' }[document.querySelector('#labels').dataset.mode || 'near']}</button></div>
        ${sound()}
        <div class="set"><span><b>Player name</b><small>Shown on the menu and on your lockout tag.</small></span><span class="rn"><input id="m-rename" maxlength="18" value="${esc(p.name)}"><button id="m-renamego">Save</button></span></div>
        <div class="set"><span><b>Difficulty</b><small>Can be lowered during a career, not raised.</small></span>
          <select id="m-diff">${Object.keys(PR.DIFFS).map((k, i, a) => `<option value="${k}" ${k === p.diff ? 'selected' : ''} ${i > a.indexOf(p.diff) ? 'disabled' : ''}>${PR.DIFFS[k].name}</option>`).join('')}</select></div>
        <div class="set"><span><b>Reset ${esc(p.name)}'s progress</b><small>Wipes programs and closed work orders for this player only.</small></span><button class="danger" id="m-reset">Reset</button></div>`, paused ? 'pause' : 'home');
    },
    pause() {
      const p = PR.current();
      return frame('Paused', `<p class="hello">${esc(p.name)} · ${PR.DIFFS[p.diff].name}</p><div class="mbig">
        <button class="primary big" data-act="resume"><b>Resume</b></button>
        <button class="big" data-go="howto"><b>How to play</b></button>
        <button class="big" data-go="settings"><b>Settings</b></button>
        ${P.SKILLS ? `<button class="big" data-go="skills"><b>Your skills</b><small>${skillsLine()}</small></button>` : ''}
        ${P.shift && P.shift.active && !P.shift.over ? '<button class="big" data-act="endshift"><b>End shift now</b><small>Go straight to your shift report.</small></button>' : ''}
        <button class="big" data-act="quit"><b>${P.shift && P.shift.active ? 'Quit shift to menu' : 'Save and quit to menu'}</b><small>${P.shift && P.shift.active ? 'This shift will not count.' : 'Your progress is saved after every change.'}</small></button></div>`, null);
    },
    del() {
      const p = PR.get(api.delId);
      return frame('Delete ' + esc(p.name) + '?', `<p>This deletes all of ${esc(p.name)}'s progress on this device. Export a save first if you might want it back.</p>
        <label class="mfield">Type <b>${esc(p.name)}</b> to confirm<input id="m-delname" autocomplete="off"></label>
        <div class="mrow"><button class="danger big" id="m-delgo">Delete player</button></div>`, 'who');
    },
    replace() {
      const n = esc(api.importName);
      return frame('Import ' + n + '?', `<p>There is already a player called ${n} on this device.</p>
        <div class="mbig"><button class="big danger" data-imp="replace"><b>Replace ${n}'s progress</b><small>The save file wins.</small></button>
        <button class="big" data-imp="new"><b>Add as a new player</b><small>Keeps both.</small></button></div>`, 'who');
    }
  };

  function render() {
    el.innerHTML = SCREENS[screen]();
    msg = '';
    const f = el.querySelector('input:not([type=radio]):not([type=file])'); if (f && !touch) f.focus();
  }
  function go(s, m) { screen = s; msg = m || ''; render(); }

  function open(s) {
    P.menuOpen = true; P.paused = paused;
    document.body.classList.add('menu');
    if (document.pointerLockElement) document.exitPointerLock();
    if (G.clearKeys) G.clearKeys();
    go(s);
  }
  function close() {
    P.menuOpen = false; P.paused = false; paused = false;
    document.body.classList.remove('menu');
    el.innerHTML = '';
  }
  // Walk to the build bay and open the planner
  function toBay() {
    const bay = G.byId && G.byId('c7'); if (!bay) return;
    if (G.scene) Object.assign(G.scene.player, { x: bay.origin[0] + 1.2, z: 3.6, yaw: 0, pitch: -0.1 });
    if (P.build) P.build.open(bay, 'job');
  }
  function play() {
    PR.touch(); close();
    // Controls engineer: PLC instruction names only
    if (PR.current() && PR.current().diff === 'engineer' && !G.editor.plcNames) document.querySelector('#lad-names').click();
    if (G.scene) G.setMode('walk');
    if (P.shift && P.shift.active) P.shiftUI.start(); else G.intro();
  }

  // Profile switch or quit: the game reloads with the chosen player's save.
  function restart(toMenu) {
    try { sessionStorage.setItem(BOOT, toMenu ? 'menu' : 'play'); } catch (e) { /* ignore */ }
    location.reload();
  }

  function download(name, text) {
    if (root.AndroidSave && root.AndroidSave.save) { const ok = root.AndroidSave.save(name, text); go(screen, ok ? 'Saved ' + name + ' to your Downloads folder.' : 'Could not save the file.'); return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    go(screen, 'Saved ' + name + '. Keep it somewhere safe.');
  }

  el.addEventListener('click', e => {
    const t = e.target.closest('button'); if (!t || t.disabled) return;
    const d = t.dataset;
    if (d.go) return go(d.go);
    if (d.pick) {
      const was = PR.current();
      PR.select(d.pick);
      if (was && was.id === d.pick) return go('home');
      return restart(true);            // load that player's save
    }
    if (d.export) {
      const p = PR.get(d.export);
      return download('PLC-Factory-' + p.name.replace(/[^A-Za-z0-9]+/g, '_') + '-' + new Date().toISOString().slice(0, 10) + '.json', PR.exportText(p.id));
    }
    if (d.del) { api.delId = d.del; return go('del'); }
    if (d.plant) { if (d.plant === P.plant.current().id) return go('home'); if (G.persist) G.persist(); P.plant.set(d.plant); return restart(true); }
    if (d.act === 'free') { if (PR.mode === 'shift') { PR.setMode('free'); return restart(false); } return play(); }
    const toTraining = () => { if (P.plant && P.plant.current().id !== 'training') { if (G.persist) G.persist(); P.plant.set('training'); return true; } return false; };
    if (d.act === 'build' && toTraining()) { PR.setMode('free'); try { sessionStorage.setItem('plcfactory.build', '1'); } catch (e) { /* ignore */ } return restart(false); }
    if (d.act === 'build') { if (PR.mode === 'shift') { PR.setMode('free'); try { sessionStorage.setItem('plcfactory.build', '1'); } catch (e) { /* ignore */ } return restart(false); } play(); return toBay(); }
    if (d.act === 'shift') { PR.setMode('shift'); return restart(false); }
    if (d.act === 'endshift') { close(); return P.shiftUI.endNow(); }
    if (d.act === 'resume') return close();
    if (d.act === 'switch') return go('who');
    if (d.act === 'quit') { if (G.persist) G.persist(); PR.setMode('free'); return restart(true); }
    if (d.imp) {
      try {
        const p = PR.importText(api.importText, d.imp === 'replace' ? PR.findByName(api.importName).id : null);
        PR.select(p.id); return restart(true);
      } catch (er) { return go('who', er.message); }
    }
    if (d.set === 'mute' && P.sound) { P.sound.set('mute', !P.sound.settings().mute); return render(); }
    if (d.set === 'names') { document.querySelector('#lad-names').click(); return render(); }
    if (d.set === 'paper') { document.querySelector('#lad-theme').click(); return render(); }
    if (d.set === 'labels') { document.querySelector('#labels').click(); return render(); }
    if (t.id === 'm-create') {
      const diff = (el.querySelector('input[name=m-diff]:checked') || {}).value;
      try { PR.create(el.querySelector('#m-name').value, diff); } catch (er) { return go('new', er.message); }
      return restart(true);
    }
    if (t.id === 'm-delgo') {
      const p = PR.get(api.delId);
      if (el.querySelector('#m-delname').value.trim().toLowerCase() !== p.name.toLowerCase()) return go('del', 'The name does not match.');
      const wasCurrent = PR.current() && PR.current().id === p.id;
      PR.remove(p.id);
      return wasCurrent ? restart(true) : go('who', p.name + ' was deleted.');
    }
    if (t.id === 'm-renamego') {
      const n = el.querySelector('#m-rename').value.trim(), other = PR.findByName(n);
      if (!n) return go('settings', 'Type a name first.');
      if (other && other.id !== PR.current().id) return go('settings', 'There is already a player called ' + n + '.');
      PR.update(PR.current().id, { name: n }); return go('settings', 'Name saved.');
    }
    if (t.id === 'm-reset') {
      if (!t.dataset.armed) { t.dataset.armed = 1; t.textContent = 'Tap again to reset'; return; }
      PR.resetProgress(PR.current().id); return restart(true);
    }
  });
  el.addEventListener('input', e => { const k = e.target.dataset && e.target.dataset.vol; if (k && P.sound) P.sound.set(k, e.target.value / 100); });
  el.addEventListener('change', e => {
    if (e.target.id === 'm-diff') { PR.update(PR.current().id, { diff: e.target.value }); render(); }
    if (e.target.id === 'm-import') {
      const f = e.target.files[0]; if (!f) return;
      f.text().then(text => {
        const name = PR.peekName(text);
        if (!name) return go('who', 'That file is not a PLC Factory save.');
        api.importText = text; api.importName = name;
        if (PR.findByName(name)) return go('replace');
        try { const p = PR.importText(text); PR.select(p.id); restart(true); } catch (er) { go('who', er.message); }
      });
    }
  });
  el.addEventListener('keydown', e => {
    if (e.key === 'Escape' && screen === 'pause') { e.stopPropagation(); close(); }
    if (e.key === 'Enter' && e.target.id === 'm-name') el.querySelector('#m-create').click();
  });

  // HUD menu button (phones, and anyone who prefers it)
  const views = document.querySelector('.hud.views');
  if (views) { const b = document.createElement('button'); b.id = 'm-menu'; b.textContent = 'Menu'; b.onclick = () => api.pause(); views.appendChild(b); }

  const api = {
    pause() { if (P.menuOpen) return; paused = true; open('pause'); },
    open, close
  };
  P.menu = api;

  if (PR.current()) document.body.classList.add('diff-' + PR.current().diff);
  // Boot: straight back into play after "switch player → play", otherwise the menu.
  let boot = null; try { boot = sessionStorage.getItem(BOOT); sessionStorage.removeItem(BOOT); } catch (e) { boot = null; }
  let bayBoot = null; try { bayBoot = sessionStorage.getItem('plcfactory.build'); sessionStorage.removeItem('plcfactory.build'); } catch (e) { bayBoot = null; }
  if (boot === 'play' && PR.current()) { play(); if (bayBoot) toBay(); }
  else open(PR.current() ? 'home' : 'who');
})(window);
