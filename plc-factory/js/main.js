/* PLC Factory - glue: machines, game loop, HUD, walking, programming terminal, work orders, save. */
{
  const P = window.PLCF;
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  // Texts are written with internal ids (I:0/3, T4:0, B3:0/1); the player sees them in Studio 5000 terms (tags, Logix I/O addresses)
  const X = (s, m) => P.lx.text(s, (m || active).io);
  const KEY = P.profiles ? P.profiles.saveKey() : 'plcfactory.v1';
  const SCAN_MS = 10;

  // ---------- Machines on the floor ----------
  const MACHINES = [
    { id: 'c1', kind: 'conveyor', name: 'Cell 1: Box conveyor', short: 'Cell 1', origin: [0, 0], io: P.CELL1_IO, wos: P.WORK_ORDERS, init: [false, true, false, true], sim: new P.ConveyorCell() },
    { id: 'c2', kind: 'sorter', name: 'Cell 2: Pneumatic sorter', short: 'Cell 2', origin: [7, 0], io: P.SORTER_IO, wos: P.SORTER_WO, init: P.SORTER_INIT, sim: new P.SorterCell() },
    { id: 'c3', kind: 'palletizer', name: 'Cell 3: Palletizer', short: 'Cell 3', origin: [16, 0], io: P.PAL_IO, wos: P.PAL_WO, init: P.PAL_INIT, sim: new P.PalletizerCell(), Sim: P.PalletizerCell },
    { id: 'c4', kind: 'mixer', name: 'Cell 4: Batch mixer', short: 'Cell 4', origin: [27, 0], io: P.MIX_IO, wos: P.MIX_WO, init: P.MIX_INIT, sim: new P.MixerCell(), Sim: P.MixerCell },
    { id: 'c5', kind: 'labeler', name: 'Cell 5: Labeler', short: 'Cell 5', origin: [37, 0], io: P.LAB_IO, wos: P.LAB_WO, init: P.LAB_INIT, sim: new P.LabelerCell(), Sim: P.LabelerCell },
    { id: 'c6', kind: 'wrapper', name: 'Cell 6: Shrink-wrapper', short: 'Cell 6', origin: [47, 0], io: P.WRAP_IO, wos: P.WRAP_WO, init: P.WRAP_INIT, sim: new P.WrapperCell(), Sim: P.WrapperCell }
  ];
  // Plant levels: the Training center is the list above; other plants bring their own machines
  const PLANT = P.plant ? P.plant.current().id : 'training';
  const PLANT_MOD = ({ packaging: P.PACK, bottling: P.BOTTLE, bakery: P.BAKERY, water: P.WATER, carparts: P.CARPARTS })[PLANT] || null; // the plant's own module: machines, faults, readouts
  if (PLANT_MOD) MACHINES.splice(0, MACHINES.length, ...PLANT_MOD.machines());
  // a plant with its own switchboard and compressed air (site.js): the air on its line, its feeders, and UCP-1
  const SITE = PLANT_MOD && P.SITE && P.SITE.cur ? P.SITE : null;
  if (SITE) SITE.attach(MACHINES);
  // Step 6: your own factory. Part 0 is the empty hall and the job; the line you lay out (Part 1) joins MACHINES once the save is read.
  const FAC = PLANT === 'factory' && P.FACTORY ? P.FACTORY : null;
  if (FAC) MACHINES.splice(0, MACHINES.length);
  const byId = id => MACHINES.find(m => m.id === id);
  // (step 6 Part 7a) your factory has shifts too, once its line is in production (checked below, when the save is read)
  let SHIFT = !!(P.profiles && P.profiles.mode === 'shift' && P.faults) && (PLANT === 'training' || !!PLANT_MOD || !!FAC);
  const ZERO = new Array(16).fill(false);
  // Cell 7: the build bay, where you design your own machine (not on shifts)
  if (!SHIFT && P.BuildCell && PLANT === 'training') MACHINES.push({ id: 'c7', kind: 'custom', name: 'Cell 7: Build bay', short: 'Build bay', origin: [57, 0], io: {}, wos: P.BUILD_JOBS, init: [], layoutRev: 0, layout: P.buildCore.emptyLayout(), sim: new P.BuildCell() });

  // ---------- Save (with migration from the single-machine version) ----------
  let save = {};
  try { save = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { save = {}; }
  save.m = save.m || {};
  // (step 6 Part 5d) no job, no line: the saves of your factory's machines (f1 ... f7, UCP-1's u1) left by a job cleared
  // before Clear the job took them along go now, so a new job's machines start from their makers' programs
  if (!save.factory) for (const id of Object.keys(save.m)) if (/^(f\d+|u1)$/.test(id)) delete save.m[id];
  if (save.draft && !save.m.c1) save.m.c1 = { draft: save.draft, plcProg: save.plcProg, done: save.done, wo: save.wo, hints: save.hints };
  ['draft', 'plcProg', 'done', 'wo', 'hints'].forEach(k => delete save[k]);
  if (FAC && save.factory) { save.factory = FAC.norm(save.factory); if (!save.factory) delete save.factory; }
  // Part 5a: your own programs tested on a build that has changed since go out of service (kept to load again)
  const progsOut = FAC && save.factory && P.PROGS ? P.PROGS.prune(save.factory) : [];
  // (Part 5c) why: 'build' (the machine changed), 'net' (your network moved its points), 'plan' (UCP-1's I/O list),
  // (Part 5d) 'vfd' (a drive's start, speed or C143 changed in Power it)
  const outBy = why => progsOut.filter(t => ((progsOut.why && progsOut.why[t]) || 'build') === why);
  function progsOutText() {
    const nm = t => (t === 'utilities' ? 'UCP-1' : 'the ' + P.PROGS.NAME[t]), A = outBy('build'), B = outBy('net'), C = outBy('plan'), D = outBy('vfd'), E = outBy('hs'), out = [];
    if (A.length) out.push(`Your own program for ${A.map(nm).join(' and ')} was tested on a machine that has changed since, so ${A.length > 1 ? 'they run their makers\'' : 'it runs its maker\'s'} program again.`);
    if (B.length) out.push(`Your own program for ${B.map(nm).join(' and ')} was tested before your network changed what is on ${B.length > 1 ? 'them' : 'it'}, so ${B.length > 1 ? 'they run their makers\'' : 'it runs its maker\'s'} program again.`);
    if (C.length) out.push('Your own program for UCP-1 was tested on another I/O list (what you piped changed), so UCP-1 runs the integrator\'s program again.');
    if (D.length) out.push(`Your own program for ${D.map(nm).join(' and ')} was tested before a drive's start, speed or C143 changed in Power it, so ${D.length > 1 ? 'they run their makers\'' : 'it runs its maker\'s'} program again.`);
    // (Part 6b) a line link that went over EtherNet/IP (or back to a cable)
    if (E.length) out.push(`Your own program for ${E.map(nm).join(' and ')} was tested before ${E.length > 1 ? 'their line links' : 'its line link'} changed (over EtherNet/IP, or back to a cable), so ${E.length > 1 ? 'they run their makers\'' : 'it runs its maker\'s'} program again.`);
    return out.join(' ') + ' The terminal loads yours again (Your own program) to fix it and test it again.';
  }
  // (Part 5d) machines whose belt drive starts over EtherNet/IP while the maker's program runs (it only turns on terminal
  // 02, which the drive ignores now), and drives set to EtherNet/IP that no network in service reaches
  function drvNote() {
    const has = (m, fn) => !!m.drv && Object.values(m.drv).some(fn), nm = m => 'the ' + ((P.PROGS && P.PROGS.NAME[m.st]) || m.short || m.name);
    const and = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
    const mk = MACHINES.filter(m => !m.ownProg && has(m, d => d.startNet && !d.none)), lone = MACHINES.filter(m => has(m, d => d.none)), out = [];
    if (mk.length) out.push(`${and(mk.map(nm))} ${mk.length > 1 ? 'have drives' : 'has a drive'} that ${mk.length > 1 ? 'start' : 'starts'} over EtherNet/IP now (P046 5), but the maker's program only turns on terminal 02, which the drive ignores: ${mk.length > 1 ? 'they stand' : 'it stands'} until your own program runs the drive (Your own program, in the machine's terminal).`);
    if (lone.length) out.push(`On ${and(lone.map(nm))} a drive is set to EtherNet/IP, but your network in service doesn't reach it, so it stands. Put your network in service with it (Network it), or set it back to terminal 02 and the keypad in Power it (P046 2, P047 2).`);
    return out.join(' ');
  }
  // (Part 6b) links over EtherNet/IP whose machines still run their makers' programs: the machine before waits for ever
  function hsNote() {
    const nm = m => 'the ' + ((P.PROGS && P.PROGS.NAME[m.st]) || m.short || m.name), cap1 = x => x.charAt(0).toUpperCase() + x.slice(1), out = [];
    for (const u of MACHINES) {
      const L = u.hsIn; if (!L || L.via !== 'net') continue;
      const d = MACHINES.find(m => m.id === L.d); if (!d) continue;
      const why = [!u.ownProg ? `${nm(u)} runs its maker's program, which reads DS_READY, and that terminal has no wire on it now` : '', !d.ownProg ? `${nm(d)} runs its maker's program, which doesn't write ${L.name}` : ''].filter(Boolean);
      if (why.length) out.push(`${cap1(nm(u))} waits for ${L.name}: ${why.join(', and ')}.`);
    }
    return out.length ? out.join(' ') + ' Your own programs (Your own program, in each terminal) read and write the handshake.' : '';
  }
  // Part 5b: UCP-1's I/O list got TV-1xx's positioner on a new OF4, so a UCP-1 panel you wired before is out of service
  const ofNew = !!(FAC && save.factory && P.UTIL && P.UTIL.ofNew && !save.of5b && P.UTIL.ofNew(save.factory));
  if (ofNew) save.of5b = 1;
  // Your factory, Part 1: the line you laid out and built stands in the hall (the bottling plant's machines stand in, ids f1..f7)
  if (FAC && save.factory && save.factory.layout) MACHINES.push(...FAC.machines(save.factory));
  // a shift in your factory needs the line in production (a passed acceptance run, nothing changed since): else Free play
  if (SHIFT && FAC) {
    const fj = save.factory, prod = !!(fj && fj.prod && P.ACCEPT && fj.prod.key === P.ACCEPT.prodKey(fj) && !P.ACCEPT.blockers(fj).length && MACHINES.length);
    if (!prod) { SHIFT = false; if (P.profiles.setMode) P.profiles.setMode('free'); }
  }
  const MOD = PLANT_MOD || (FAC && MACHINES.length ? P.BOTTLE : null);
  const LINE = (MACHINES[0] && MACHINES[0].line) || null;
  let utilNew = false;
  for (const m of MACHINES) {
    const s = save.m[m.id] = save.m[m.id] || {};
    // Part 4f: UCP-1's program goes with its I/O list. When what you piped changed it, the integrator's program for the
    // new list replaces the saved one (and the old Studio 5000 / safety migrations don't apply to it)
    if (P.UTIL && m.kind === 'utility') { if (P.UTIL.sync(m, s)) utilNew = true; s.sfMig = 1; s.lxMig = 1; }
    const starter = m.wos[0].starter, first = m.good || starter;
    // Plant machines come with a working program loaded; the work order starter is one button away
    s.draft = s.draft || P.clone(first); s.plcProg = s.plcProg || P.clone(first);
    s.done = s.done || {}; s.wo = s.wo || m.wos[0].id; s.hints = s.hints || {};
    // Step 5 part 3: a plant program saved before SAFETY_OK existed, but otherwise the known-good program, becomes the new
    // good program (the oven and press ones changed completely: the flame safeguard and the safety task took over)
    if (m.good && !s.sfMig) { for (const k of ['draft', 'plcProg']) if (oldGood(m, s[k])) s[k] = P.clone(m.good); s.sfMig = 1; }
    // Step 5 part 4 (Studio 5000): the analog cards now send raw mA, so a program saved before that gets the CPT rungs
    // that scale each raw signal into its tag (TEMP_RAW into TEMP...), once. Everything else in a saved program carries over.
    if (!s.lxMig) { for (const k of ['draft', 'plcProg']) P.lx.convertSave(s[k], P.lx.keyOfM(m), m.io); s.lxMig = 1; }
    m.save = s;
    // A safety setup job that passed puts its settings into service on the machine
    if (P.safety && !SHIFT) for (const w of m.wos) if (w.setup && s.done[w.id] && s.setup && s.setup[w.id]) applySetup(m, w, s.setup[w.id]);
    // Shift: every cell runs its known-good program. Your Free play programs are not touched.
    if (SHIFT) { const good = m.good ? P.clone(m.good) : P.faults.goodProgram(m.id, P); m.save = { draft: P.clone(good), plcProg: P.clone(good), done: {}, wo: m.wos[0].id, hints: {} }; }
    m.plc = new P.PLC(); m.plc.load(m.save.plcProg);
    // (step 6 Part 5c) a GSV in the program reads this machine's modules: their connections on your network
    m.plc.modules = id => (P.NET && P.NET.modStatus ? P.NET.modStatus(m, id) : null);
    m.loto = { power: true, lock: false, dumped: false, tried: false, who: '' };
  }
  if (SITE) SITE.wire(MACHINES); // a machine is dead, or locked out, at its own disconnect or at its feeder on MSB-1
  // Was this program the machine's known-good program before SAFETY_OK (I:0/15) went into the seal-in? Or an old oven
  // program (it drove the gas valves itself on O:0/3) or an old press program (its own SAFE / SAFETY_FLT bits)?
  function oldGood(m, prog) {
    if (!prog || !prog.rungs) return false;
    const js = JSON.stringify(prog);
    if (m.st === 'oven' && /"O:0\/3"/.test(js)) return true;
    if (m.st === 'press' && /"B3:0\/2"/.test(js)) return true;
    if (/"I:0\/15"/.test(js)) return false;
    // the slicer's old guard interlock (WO-9501 is now a setup job): GUARD_OK in the seal-in
    if (m.st === 'slicer') { const run = prog.rungs.find(r => r.out && r.out.addr === 'B3:0/0'); if (run && JSON.stringify(run).includes('"I:0/3"')) return true; }
    // (branch links are left out: some "or when stopped" branches were not linked before, a bug fixed at the same time)
    const strip = p => JSON.stringify(p.rungs.map(r => Object.assign({}, r, { links: null, rows: r.rows.map(row => row.filter(x => !(x && x.addr === 'I:0/15'))) })));
    const g = P.lx.withoutScaling(P.clone(m.good)); prog = P.lx.withoutScaling(prog);
    // the red light rung changed too (it now also shows the safety circuit), so compare without the O:0/7 rung
    const noRed = p => ({ rungs: p.rungs.filter(r => !(r.out && r.out.addr === 'O:0/7')) });
    return strip(noRed(prog)) === strip(noRed(g));
  }
  function applySetup(m, w, cfg) {
    const SF = P.safety, c = SF.norm(w.setup, cfg);
    if (w.setup === 'fsg') m.sim.fsgCfg = c; else { m.sfCfg = c; m._sfnet = null; }
  }
  // The safety parts (E-stop, safety relay / GuardLogix and contactors, guard switch, light curtain cable) can be inspected on every machine
  if (P.safety && P.faults) for (const m of MACHINES) if (m.kind !== 'custom' && P.safety.has(m)) P.faults.PARTS[m.id] = Object.assign({}, P.faults.PARTS[m.id] || {}, P.safety.parts(m));
  // Build bay: each job card keeps its own layout, wiring and programs
  const BC = P.buildCore;
  const jobOf = m => m.wos.find(w => w.id === m.save.wo) || m.wos[0];
  function bayLoad(m) {
    const s = m.save, j = jobOf(m);
    s.jobs = s.jobs || {};
    const st = s.jobs[j.id] = s.jobs[j.id] || { layout: BC.emptyLayout() };
    m.layout = st.layout; m.io = BC.ioFrom(m.layout);
    m.loads = [{ k: 'K1', ol: 'OL1', load: 'M1', what: 'BELT MOTOR', rating: '0.37 kW  FLA 1.0 A', out: m.layout.wires['motor.k1'] || 'O:0/0' }];
    const feed = m.sim ? m.sim.feed : true;
    m.sim = new P.BuildCell(m.layout, j); m.sim.feed = feed;
    m.layoutRev = (m.layoutRev || 0) + 1;
  }
  if (byId('c7')) bayLoad(byId('c7'));
  // (step 6 Part 7d) every save also notes the tests you have passed into your skills record (kept when a job is cleared)
  const persist = () => { if (P.SKILLS) P.SKILLS.scan(save); try { localStorage.setItem(KEY, JSON.stringify(save)); } catch (e) { /* storage blocked: play on without saving */ } };

  // Output terminals to the machine. With the main disconnect off, nothing gets power.
  function drive(m) {
    if (m.sim.dumped !== undefined) m.sim.dumped = m.loto.dumped;
    // the 480 V side keeps running its clock with the power off too (motors coast down, overloads cool)
    const o = P.faults ? P.faults.elecOut(m, m.loto.power ? m.plc.out() : ZERO, SCAN_MS / 1000) : m.plc.out();
    m.sim.applyOutputs(m.loto.power ? o : ZERO);
    // (Part 5b) an analog output goes through your panel's wiring when it is in service (UCP-1's TV-1xx positioner)
    if (m.sim.setAO) m.sim.setAO(m.loto.power && m.plc.AO ? (m.panel && P.PANEL && P.PANEL.ao ? P.PANEL.ao(m, m.plc.AO) : m.plc.AO) : ZERO.map(() => 0));
  }

  // ---------- Toasts ----------
  const toastEl = $('#toasts');
  function toast(msg, kind) {
    const d = document.createElement('div'); d.className = 'toast ' + (kind || ''); d.textContent = msg;
    toastEl.appendChild(d);
    setTimeout(() => d.classList.add('out'), 4200); setTimeout(() => d.remove(), 4800);
    while (toastEl.children.length > 3) toastEl.firstChild.remove();
  }

  // ---------- Programming terminal ----------
  let active = MACHINES[0] || null; // null in a factory with no machines yet
  if (active) P.configure(active.io, active.save.draft.tags); else P.configure({}, null);
  const editor = new P.LadderEditor($('#ladder'), {
    program: active ? active.save.draft : { version: 1, rungs: [] },
    onChange: p => { active.save.draft = p; P.configure(active.io, p.tags); persist(); status(); buildIO(); },
    download: p => download(active, p),
    step: what => stepAction(what),
    toast
  });
  $('#conn').innerHTML = MACHINES.map(m => `<option value="${m.id}">${esc(m.name)} PLC</option>`).join('');
  // Trends tab: the last test's timeline and the live trend; pens are saved per machine with the player's save
  if (P.trendUI) P.trendUI.init({ active: () => active, toast, showTab,
    pens: m => (save.m[m.id] && save.m[m.id].pens) || [],
    setPens: (m, ids) => { (save.m[m.id] = save.m[m.id] || {}).pens = ids; persist(); } });

  function connect(m) {
    endStep();
    if (active && active !== m) leaveForces(active);
    active = m;
    $('#conn').value = m.id;
    P.configure(m.io, m.save.draft.tags);
    editor.load(m.save.draft);
    lastResult = null;
    if (P.trendUI) P.trendUI.connect(m);
    renderWO(); buildIO(); status();
  }
  $('#conn').onchange = e => connect(byId(e.target.value));
  // Build bay: layout or wiring changed
  function bayApply(m) { bayLoad(m); persist(); if (active === m) connect(m); }
  // Build bay: switch job card (park this job's programs, bring the other one's back)
  function bayJob(m, id) {
    const s = m.save, old = jobOf(m);
    if (old.id === id) return;
    Object.assign(s.jobs[old.id], { draft: s.draft, plcProg: s.plcProg });
    s.wo = id;
    const st = s.jobs[id] = s.jobs[id] || { layout: BC.emptyLayout() };
    s.draft = P.clone(st.draft || { version: 1, rungs: [] }); s.plcProg = P.clone(st.plcProg || { version: 1, rungs: [] });
    m.plc.load(s.plcProg); m.plc.clearMemory && m.plc.clearMemory();
    lastResult = null;
    bayApply(m);
  }

  function openTerm(m) {
    if (!m && !active) { toast(FAC ? 'There are no machines in your factory yet, so there is no PLC to connect to.' : 'No machine here.'); return; }
    if (m && m !== active) connect(m);
    if (document.pointerLockElement) document.exitPointerLock();
    document.body.classList.add('term');
    clearKeys();
    $('#term-close').focus();
  }
  function closeTerm() { endStep(); if (active) leaveForces(active); document.body.classList.remove('term'); }

  // ---------- Slow-motion scan (step one rung at a time) ----------
  let stepping = null;
  function endStep() {
    if (!stepping) return;
    const p = stepping.plc;
    while (p.stepIdx && p.mode === 'RUN') p.stepRung(SCAN_MS);
    p.stepIdx = 0; stepping = null;
    if (editor) editor.stepView(null);
  }
  function stepAction(what) {
    const m = active;
    if (what === 'resume') { endStep(); return { active: false, toast: m.short + ' PLC is scanning normally again.' }; }
    if (m.plc.mode !== 'RUN' || !online(m)) return { active: false, toast: 'Download your program first. Slow motion steps through the program that is in the PLC.' };
    const R = m.plc.program.rungs;
    if (!R.length) return { active: false, toast: 'There are no rungs to step through.' };
    stepping = m;
    let res;
    do {
      m.plc.setInputs(P.faults ? P.faults.elecIn(m, m.sim.inputs(), SCAN_MS / 1000) : m.sim.inputs()); if (m.sim.analog) m.plc.setAnalog(P.faults && P.faults.elecAI ? P.faults.elecAI(m, P.lx.ai(m.sim)) : P.lx.ai(m.sim));
      res = m.plc.stepRung(SCAN_MS);
      if (res.done) { drive(m); m.sim.step(SCAN_MS / 1000); if (P.trendUI) P.trendUI.sample(m); }
    } while (what === 'scan' && !res.done);
    editor.live(m.plc, true); updateIO();
    const o = R[res.solved].out, st = m.plc.state[res.solved], tag = P.tagOf(o.addr) || o.addr;
    const did = `Rung ${res.solved} is <b class="${st.out ? 'on' : 'off'}">${st.out ? 'TRUE' : 'FALSE'}</b>, so ${o.op} ${esc(tag)} ${st.out ? 'gets power' : 'gets no power'}.`;
    const msg = `<b>Slow motion:</b> the PLC and the machine are paused between steps. ` + (res.done
      ? `${what === 'scan' ? 'Whole scan solved. ' : did + ' '}That was the last rung, so the outputs were written to the machine. The next step starts a new scan by reading the inputs. Timers move only 10 ms per scan.`
      : `${res.solved === 0 ? 'Inputs were read. ' : ''}${did} Next: rung ${m.plc.stepIdx}.`);
    return { active: true, solved: res.solved, next: m.plc.stepIdx, msg };
  }
  $('#term-close').onclick = closeTerm;
  $('#term-dock').onclick = () => {
    const d = document.body.classList.toggle('dock');
    $('#term-dock').textContent = d ? 'Full screen' : 'Side by side';
  };
  $('#open-term').onclick = () => openTerm(scene ? scene.nearest() : active);

  function download(m, p) {
    if (stepping === m) endStep();
    const warn = P.verify(p);
    m.plc.mode = 'PROG'; m.plc.fault = null;
    m.plc.load(p);
    m.save.plcProg = P.clone(p); persist();
    setTimeout(() => { if (m.plc.mode === 'PROG') toRun(m); status(); }, 600);
    toast(m.short + ': downloaded ' + p.rungs.length + ' rungs. PLC went to PROG and back to RUN.', 'ok');
    warn.forEach(w => toast('Verify: ' + w, 'warn'));
    status();
  }

  function online(m) { return m.plc.mode === 'RUN' && JSON.stringify(m.save.draft) === JSON.stringify(m.save.plcProg); }

  let shownMode = null;
  function status() {
    if (!active) return;
    const m = active, on = online(m); shownMode = m.plc.mode;
    $('#mode').textContent = m.plc.mode;
    $('#mode').className = 'mode ' + m.plc.mode.toLowerCase();
    const st = $('#progstate');
    if (m.plc.mode === 'FAULT') st.textContent = `Major fault T03:C${m.plc.fault ? m.plc.fault.code : '?'}${m.plc.fault && m.plc.fault.mod ? ' (' + m.plc.fault.mod + ')' : ''}, outputs off. Click FAULT for PROG, then RUN`;
    else if (m.plc.mode !== 'RUN') st.textContent = 'PLC in program mode, outputs off';
    else st.textContent = on ? 'Online: editor matches PLC' : 'Edits not downloaded yet';
    st.className = on ? 'ok' : 'warn';
  }
  // To RUN: (step 6 Part 4e) a module set to fault the controller on a lost connection must be connected (else Type 03 Code 23)
  function toRun(m) {
    const f = P.NET ? P.NET.toRun(m) : null;
    if (f) { m.plc.mode = 'FAULT'; m.plc.fault = f; toast(`${m.short}: major fault going to RUN, Type 03 Code 23: ${f.mod} is not connected. Fix its connection, then PROG and RUN.`, 'warn'); return false; }
    m.plc.mode = 'RUN'; return true;
  }
  $('#mode').onclick = () => {
    if (!active) return; endStep(); const p = active.plc;
    if (p.mode === 'FAULT') { p.mode = 'PROG'; p.fault = null; toast(active.short + ': major fault cleared, PLC in PROG. All outputs off.'); }
    else if (p.mode === 'RUN') { p.mode = 'PROG'; toast(active.short + ' PLC switched to PROG. All outputs off.'); }
    else if (toRun(active)) toast(active.short + ' PLC switched to RUN.');
    status();
  };

  // ---------- Field interactions ----------
  const NAMES = {};
  function press(machineId, action, down) {
    if (P.factoryPlan && P.factoryPlan.isOpen()) return; // nothing in the hall works while you plan the line
    if (P.machineBuilder && P.machineBuilder.isOpen()) return; // or while you build a machine
    if (P.pipePlan && P.pipePlan.isOpen()) return; // or while you pipe the product
    if (P.airPlan && P.airPlan.isOpen()) return; // or the air
    if (P.sumpPlan && P.sumpPlan.isOpen()) return; // or the sump
    if (P.panelPlan && P.panelPlan.isOpen()) return; // or a machine's control panel
    if (P.pwrPlan && P.pwrPlan.isOpen()) return; // or the 480 V side
    if (P.safePlan && P.safePlan.isOpen()) return; // or the safety circuits
    if (P.netPlan && P.netPlan.isOpen()) return; // or the network
    if (P.linkPlan && P.linkPlan.isOpen()) return; // or the line links
    if (machineId === 'factory') { if (P.factoryUI) P.factoryUI.press(action, down); return; }
    const m = byId(machineId); if (!m) return;
    const s = m.sim;
    if (action === 'start' && down && !m.loto.power) {
      if (m.loto.lock && !m.loto.tried) { m.loto.tried = true; toast(m.short + ' try-out: you pressed START and nothing moved. Zero energy proven. Safe to work.', 'ok'); }
      else if (!m.loto.lock) toast(m.short + ': the main disconnect is off, so nothing can start.');
    }
    if (action === 'disc' && down && P.shiftUI) { P.shiftUI.loto(m); return; }
    if (action === 'dump' && down) {
      m.loto.dumped = !m.loto.dumped; P.sound && P.sound.play(m.loto.dumped ? 'dump' : 'valve', m);
      toast(m.short + (m.loto.dumped ? ': air dump valve open. The air is vented, pressure 0 bar.' : ': air dump valve closed. Air pressure is back.'), m.loto.dumped ? 'ok' : '');
      return;
    }
    if (action === 'cabinet' && down && P.cabinet) { P.cabinet.open(m); return; }
    if (action === 'build' && down && P.build) { P.build.open(m); return; }
    if (action === 'hmi' && down && P.hmi) { P.hmi.open(m); return; }
    if (action === 'hmicentral' && down && P.hmi) { P.hmi.open(null); return; }
    if (action.startsWith('inspect:') && down && P.shiftUI) { P.shiftUI.inspect(m, action.slice(8)); return; }
    if (down && (action === 'start' || action === 'stop' || action === 'reset' || action === 'olreset')) P.sound && P.sound.play('click', m);
    if (action === 'start') s.startHeld = down;
    if (action === 'stop') s.stopHeld = down;
    if (action === 'reset') resetButton(m, down);
    if (action === 'estop' && down) {
      s.estop = !s.estop; P.sound && P.sound.play(s.estop ? 'clunk' : 'click', m);
      const SF = P.safety, ctl = SF && SF.has(m) ? SF.layout(m).ctl : 'the safety relay';
      toast(s.estop ? `${m.short}: E-STOP pressed. ${ctl} dropped KS1 and KS2, so the motors have no power. An E-stop is not a lockout: lock out before you reach in.`
        : `${m.short}: E-stop pulled out. Press the blue RESET, then START.`, s.estop ? 'warn' : '');
      return;
    }
    if (action === 'olreset' && down) {
      if (P.power && P.power.net(m).B.length) { const r = P.power.resetOL(m, 1); toast(r.ok ? `${r.text} Press START to run again.` : r.text, r.ok ? 'ok' : /hot/.test(r.text) ? 'warn' : undefined); } // also clears a jam trip
      else if (!s.ol || !s.ol.tripped) toast('OL1 is not tripped.');
      else if (s.resetOverload()) toast('OL1 reset. Press START to run again.', 'ok');
    }
    if (action === 'air' && down) s.toggleAir();
    if (action === 'clearjam' && down && s.clearJam) { if (s.jam && SHIFT && P.shiftUI && !P.shiftUI.work(m)) return; if (s.clearJam()) { toast(m.short + ': jam cleared. Press START to run again.'); P.sound && P.sound.play('clunk', m); } else toast(m.short + ': nothing jammed here.'); return; }
    if (action === 'refill' && down && m.kind === 'station') {
      const d = P.PACK.DEFS[m.st], k = (d && d.refill) || { erector: ['blanks', 120, 'Magazine refilled with 120 case blanks.'], sealer: ['tape', 100, 'New tape roll fitted.'], labeler: ['labels', 300, 'New label roll loaded.'] }[m.st];
      if (k) { s[k[0]] = k[1]; toast(m.short + ': ' + k[2]); P.sound && P.sound.play('clunk', m); }
      return;
    }
    if (action === 'guard' && down && s.toggleGuard) { s.toggleGuard(); P.sound && P.sound.play('clunk', m); }
    if (action === 'curtain' && down && s.toggleCurtain) { s.toggleCurtain(); }
    if (action === 'roll' && down && s.newRoll) { s.newRoll(); P.sound && P.sound.play('clunk', m); }
    if (action === 'computer' && down) openTerm(m);
  }
  // The blue RESET: the safety relay's monitored reset needs a press of 0.25 to 3 s, acting as it is let go. A quick tap is
  // stretched to 0.35 s. If the circuit still does not make, say why.
  function resetButton(m, down) {
    const s = m.sim, now = performance.now();
    if (down) { s.resetHeld = true; m.rsDown = now; m.rsUp = false; return; }
    if (m.rsUp !== false) return;
    m.rsUp = true;
    const held = now - (m.rsDown || now), wait = Math.max(0, 350 - held);
    setTimeout(() => {
      if (m.rsUp) s.resetHeld = false;
      const SF = P.safety; if (!SF || !SF.has(m)) return;
      setTimeout(() => {
        if (!m.loto.power) return;
        const st = SF.status(m);
        if (st.ok) toast(`${m.short}: safety circuit made, KS1 and KS2 pulled in. Press START to run.`, 'ok');
        else toast(`${m.short}: ${held > 3000 && !SF.layout(m).glx ? 'RESET was held for more than 3 s, and a monitored reset only works on a short press. ' : ''}${st.text}.`, 'warn');
      }, 120);
    }, wait);
  }
  let scene = null;
  // busy: the tech looks at his laptop while the terminal is open and works with the meter in an open panel
  const busy = () => document.body.classList.contains('term') || document.body.classList.contains('cabopen');
  try { scene = new P.Scene3D($('#stage3d'), MACHINES, FAC ? { press, busy, factory: { job: () => save.factory || null } } : { press, busy }); }
  catch (e) { $('#stage3d').innerHTML = '<p class="nogl">3D view could not start on this device (WebGL unavailable). Use Open terminal to program the PLCs.</p>'; console.error(e); }

  // Mode buttons
  function setMode(mode) {
    if (!scene) return;
    scene.setMode(mode);
    document.body.classList.toggle('orbit', mode === 'orbit');
    $('#m-walk').setAttribute('aria-pressed', mode === 'walk'); $('#m-orbit').setAttribute('aria-pressed', mode === 'orbit');
  }
  $('#m-walk').onclick = () => setMode('walk');
  // First / third person
  function viewBtn() { const b = $('#m-view'); if (b && scene) { b.textContent = scene.third ? '3rd person' : '1st person'; b.setAttribute('aria-pressed', scene.third); } }
  function toggleView() { if (!scene) return; scene.setThird(!scene.third); viewBtn(); toast(scene.third ? 'Third person: the camera follows your tech.' : 'First person: you see through your tech\'s eyes.'); }
  if ($('#m-view')) { $('#m-view').onclick = toggleView; viewBtn(); }
  $('#m-orbit').onclick = () => setMode('orbit');
  $('#c-prev').onclick = () => scene && scene.stepCell(-1);
  $('#c-next').onclick = () => scene && scene.stepCell(1);
  // Labels: near (names + what you aim at) -> all -> off, remembered on this device
  const LABEL_TXT = { near: 'Labels: near', all: 'Labels: all', off: 'Labels: off' };
  function labelBtn() { const b = $('#labels'), md = scene ? scene.labelMode : 'near'; b.textContent = LABEL_TXT[md]; b.setAttribute('aria-pressed', md !== 'off'); b.dataset.mode = md; }
  $('#labels').onclick = () => {
    if (!scene) return;
    const next = { near: 'all', all: 'off', off: 'near' }[scene.labelMode] || 'near';
    scene.setLabels(next); labelBtn();
    toast({ near: 'Labels: machine names, plus the tags for what you aim at.', all: 'Labels: every tag on every machine.', off: 'Labels off.' }[next]);
  };
  labelBtn();

  // Machine helpers on the HUD act on the nearest machine
  const near = () => (scene ? scene.nearest() : active) || null;
  $('#feed').onclick = () => { if (!near()) return; const s = near().sim; if (s.feed === undefined) return; s.feed = !s.feed; toast(near().short + ' infeed ' + (s.feed ? 'on' : 'off') + '.'); };
  $('#addbox').onclick = () => { if (!near()) return; if (!near().sim.addBox()) toast('Infeed is blocked by a box.'); };
  $('#clear').onclick = () => { if (!near()) return; const s = near().sim; s.boxes = s.boxes.filter(b => b.state !== 'belt'); if (s.packer) s.packer = { box: null, t: 0, phase: 'idle' }; };

  // ---------- Keyboard: walk, use, close ----------
  const typing = () => /INPUT|SELECT|TEXTAREA/.test((document.activeElement || {}).tagName || '');
  const KEYMAP = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r', ShiftLeft: 'run', ShiftRight: 'run' };
  let using = null;
  function clearKeys() { if (scene) for (const k in scene.keys) scene.keys[k] = 0; releaseUse(); }
  function releaseUse() { if (using) { press(using.machine, using.action, false); using = null; } }
  function use() {
    if (!scene || !scene.focus || using) return;
    using = scene.focus.userData; press(using.machine, using.action, true);
  }
  const termFull = () => document.body.classList.contains('term') && !document.body.classList.contains('dock');
  addEventListener('keydown', e => {
    if (P.menuOpen) return;
    if (P.factoryPlan && P.factoryPlan.isOpen()) { P.factoryPlan.key(e); return; } // the planner has its own keys
    if (P.machineBuilder && P.machineBuilder.isOpen()) { P.machineBuilder.key(e); return; } // and so does the machine builder
    if (P.pipePlan && P.pipePlan.isOpen()) { P.pipePlan.key(e); return; } // and the piping planner
    if (P.airPlan && P.airPlan.isOpen()) { P.airPlan.key(e); return; } // and the air planner
    if (P.sumpPlan && P.sumpPlan.isOpen()) { P.sumpPlan.key(e); return; } // and the sump planner
    if (P.panelPlan && P.panelPlan.isOpen()) { P.panelPlan.key(e); return; } // and the control panels
    if (P.pwrPlan && P.pwrPlan.isOpen()) { P.pwrPlan.key(e); return; } // and the 480 V side
    if (P.safePlan && P.safePlan.isOpen()) { P.safePlan.key(e); return; } // and the safety circuits
    if (P.netPlan && P.netPlan.isOpen()) { P.netPlan.key(e); return; } // and the network
    if (P.linkPlan && P.linkPlan.isOpen()) { P.linkPlan.key(e); return; } // and the line links
    if (e.key === 'Escape' && P.prints && P.prints.isOpen()) { P.prints.close(); return; }
    if (e.key === 'Escape' && P.build && P.build.isOpen()) { P.build.close(); return; }
    if (e.key === 'Escape' && P.hmi && P.hmi.isOpen()) { P.hmi.close(); return; }
    if (e.key === 'Escape' && P.factoryUI && P.factoryUI.isOpen()) { P.factoryUI.close(); return; }
    if (e.key === 'Escape' && P.cabinet && P.cabinet.isOpen()) { P.cabinet.close(); return; }
    if (e.key === 'Escape' && P.shiftUI && P.shiftUI.isOpen()) { P.shiftUI.close(); return; }
    if (e.key === 'Escape' && document.body.classList.contains('term')) { closeTerm(); return; }
    if (e.key === 'Escape' && P.menu && !typing()) { clearKeys(); P.menu.pause(); return; }
    if (typing() || termFull() || !scene) return;
    if (KEYMAP[e.code] && scene.mode === 'walk') { scene.keys[KEYMAP[e.code]] = 1; if (e.code.startsWith('Arrow')) e.preventDefault(); }
    if (e.code === 'KeyE' && !e.repeat) use();
    if (e.code === 'KeyV' && !e.repeat) toggleView();
  });
  addEventListener('keyup', e => {
    if (scene && KEYMAP[e.code]) scene.keys[KEYMAP[e.code]] = 0;
    if (e.code === 'KeyE') releaseUse();
  });
  addEventListener('blur', clearKeys);

  // Touch: joystick and Use button
  const stick = $('#stick'), knob = $('#knob');
  stick.addEventListener('pointerdown', e => { stick.setPointerCapture(e.pointerId); stick.dataset.on = 1; moveStick(e); });
  stick.addEventListener('pointermove', e => { if (stick.dataset.on) moveStick(e); });
  ['pointerup', 'pointercancel'].forEach(ev => stick.addEventListener(ev, () => { delete stick.dataset.on; knob.style.transform = ''; if (scene) scene.joy = { x: 0, y: 0 }; }));
  function moveStick(e) {
    const r = stick.getBoundingClientRect(), R = r.width / 2;
    let x = (e.clientX - r.left - R) / R, y = (e.clientY - r.top - R) / R; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; }
    knob.style.transform = `translate(${x * R * 0.6}px, ${y * R * 0.6}px)`;
    if (scene) scene.joy = { x, y };
  }
  const useBtn = $('#use');
  useBtn.addEventListener('pointerdown', e => { e.preventDefault(); use(); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => useBtn.addEventListener(ev, releaseUse));

  // ---------- Tabs ----------
  function showTab(id) {
    document.querySelectorAll('.tab').forEach(t => t.setAttribute('aria-selected', t.dataset.tab === id));
    document.querySelectorAll('.pane').forEach(p => p.hidden = p.id !== 'pane-' + id);
    if (id === 'trends' && P.trendUI) P.trendUI.shown();
  }
  document.querySelectorAll('.tab').forEach(t => t.onclick = () => showTab(t.dataset.tab));

  // ---------- Work orders ----------
  let lastResult = null;
  // (Part 5c) an answer with tags of its own (VB1_FAULT, NET_OK) is described with them, then the editor's tags come back
  function withTags(m, prog, fn) {
    if (!prog || !prog.tags) return fn();
    P.configure(m.io, prog.tags);
    try { return fn(); } finally { P.configure(m.io, m.save.draft.tags); }
  }
  const OWN_NAME = m => (P.PROGS && P.PROGS.NAME[m.st]) || m.short || m.name;
  // (Part 5c) UCP-1 is a panel, not a machine: "UCP-1", and the integrator's program rather than a maker's
  const OWN_THE = m => (m.kind === 'utility' ? m.short : 'the ' + OWN_NAME(m)), MAKER = m => (m.kind === 'utility' ? 'the integrator\'s' : 'its maker\'s');
  const UP = t => t[0].toUpperCase() + t.slice(1);
  function renderWO() {
    if (SHIFT) { $('#wo-list').innerHTML = ''; $('#wo-body').innerHTML = '<h2>On shift</h2><p class="brief">Work orders are in Free play. On a shift, every cell already runs a working program. Your job is to keep them running: answer the breakdown calls at the top of the screen.</p><p class="note">You can still go online, watch the ladder, force I/O and fix the program if someone broke it. Changes here do not touch your Free play programs.</p>'; return; }
    const m = active, s = m.save, W = m.wos;
    const w = W.find(x => x.id === s.wo) || W[0];
    if (w.setup && P.safety) { renderSetup(m, s, w, W); return; }
    const shown = s.hints[w.id] || 0;
    const ans = m.kind === 'custom' ? w.answerFor(m.layout) : w.answer, ansWhy = typeof ans === 'string' ? ans : '';
    $('#wo-list').innerHTML = W.map(x => `<button class="woc ${x.id === w.id ? 'cur' : ''} ${s.done[x.id] ? 'done' : ''}" data-wo="${x.id}">
      <span class="won">${x.num}</span><span class="wot">${esc(X(x.title))}</span><span class="wos">${s.done[x.id] ? 'Closed' : 'Open'}</span></button>`).join('');
    $('#wo-body').innerHTML = `
      <div class="wohead"><span class="won">${w.num}</span><span>${esc(m.name)}</span><span>From: ${esc(w.from)}</span></div>
      <h2>${esc(X(w.title))}</h2>
      <p class="brief">${esc(X(w.brief))}</p>
      <h3>Done when</h3><ul class="req">${w.req.map(r => `<li>${esc(X(r))}</li>`).join('')}</ul>
      ${w.own ? `<p class="note own-st">${m.ownProg ? `In service: ${esc(OWN_THE(m))} runs your program as its own. Change it and test it again here: a program that passes takes its place.` : `${esc(UP(OWN_THE(m)))} runs ${MAKER(m)} program until yours passes this test.`}</p>` : ''}
      <div class="woacts"><button class="primary" id="wo-test">Download and test</button>
        ${w.own ? `<button id="wo-blank">Start a blank project</button><button id="wo-basics">Add starter rungs</button>${P.PROGS.oldProg(save.factory, m.st) ? '<button id="wo-old">Load your last program</button>' : ''}${m.ownProg ? `<button id="wo-maker" class="ghost">Back to ${m.kind === 'utility' ? 'the integrator' : 'the maker'}'s program</button>` : ''}` : ''}
        ${w.starter && m.kind !== 'custom' ? '<button id="wo-starter">Load starting program</button>' : ''}${m.kind === 'custom' ? '<button id="wo-planner">Open the build planner</button>' : ''}</div>
      <div id="wo-result">${lastResult && lastResult.id === w.id ? resultHTML(lastResult.r) : ''}</div>
      <h3>Tech notes</h3>${w.learn.map(l => `<p class="note">${esc(X(l))}</p>`).join('')}
      <h3>Hints</h3>
      ${w.hints.slice(0, shown).map((h, i) => `<p class="hint"><b>${i + 1}.</b> ${esc(X(h))}</p>`).join('')}
      <div class="woacts">${shown < w.hints.length ? `<button id="wo-hint">Show hint ${shown + 1} of ${w.hints.length}</button>` : ''}
        <button id="wo-ans" class="ghost">${s.hints[w.id + ':ans'] ? 'Load answer into editor' : 'Show answer'}</button></div>
      ${s.hints[w.id + ':ans'] ? (ansWhy ? `<p class="note">${esc(X(ansWhy))}</p>` : `<div class="answer">${withTags(m, ans, () => ans.rungs.map((r, i) => `<p><b>Rung ${i}:</b> ${esc(describe(r))}</p>`).join(''))}</div>`) : ''}`;
    document.querySelectorAll('[data-wo]').forEach(b => b.onclick = () => { if (m.kind === 'custom') { bayJob(m, b.dataset.wo); return; } s.wo = b.dataset.wo; lastResult = null; persist(); renderWO(); });
    $('#wo-test').onclick = () => {
      download(m, s.draft);
      const TO = { trace: !!P.trace };
      const own = w.own && P.PROGS && FAC && save.factory;
      const r = m.kind === 'custom' ? BC.runJob(s.draft, w, m.layout, TO)
        : own && m.kind === 'utility' ? P.UTIL.ownCommission(s.draft, save.factory, { panel: m.panel || null, trace: TO.trace }) // Part 5c: UCP-1's own program
        : own ? P.PROGS.commission(s.draft, m.build, save.factory, { panel: m.panel || null, trace: TO.trace })
        : w.test.kind === 'loop' ? loopTest(m, s, TO) // Part 5b: UCP-1's TIC on your real piping
        : w.test.kind === 'run' ? P.runSimTest(s.draft, w.test, m.Sim, TO) : P.runTest(s.draft, w.test, m.init, TO);
      lastResult = { id: w.id, r };
      if (P.trendUI) P.trendUI.setTest(r.trace, { num: w.num, title: X(w.title), pass: r.pass });
      // Part 5a: your program that passed is the machine's own program from now on (a shift and the acceptance run use it)
      if (r.pass && own && P.PROGS.install(save.factory, m.st, s.draft)) { m.good = P.clone(s.draft); m.ownProg = true; }
      if (r.pass) { s.done[w.id] = true; persist(); toast(own ? `${w.num} closed: your program is ${m.kind === 'utility' ? 'UCP-1' : 'the ' + OWN_NAME(m)}'s own program now. A shift and the line's acceptance run use it.` : w.num + ' closed. Nice work.', 'ok'); if (scene && scene.cheer) scene.cheer(); }
      renderWO();
    };
    document.querySelectorAll('[data-goto]').forEach(b => b.onclick = () => { showTab('ladder'); editor.flash(+b.dataset.goto); });
    const tl = $('#wo-timeline'); if (tl) tl.onclick = () => { if (P.trendUI && lastResult) P.trendUI.openTest(lastResult.r.trace, { num: w.num, title: X(w.title), pass: lastResult.r.pass }); };
    const pl = $('#wo-planner'); if (pl && P.build) pl.onclick = () => { closeTerm(); P.build.open(m); };
    const st = $('#wo-starter'); if (st) st.onclick = () => { editor.setProgram(w.starter); toast('Starting program loaded in the editor. Download it to run it.'); };
    // Part 5a: your own program: a blank project, the starter rungs, and back to the maker's program
    const bl = $('#wo-blank'); if (bl) bl.onclick = () => { editor.setProgram({ version: 1, rungs: [] }); showTab('ladder'); toast('A blank project: no rungs yet. The PLC keeps running what is on it until you download. Your tags are in the I/O and data tab.'); };
    const bs = $('#wo-basics'); if (bs) bs.onclick = () => { editor.setProgram(P.PROGS.withStarter(s.draft, m)); showTab('ladder'); toast(m.kind === 'utility' ? 'Starter rungs added at the top: a CPT for each transmitter, its raw milliamps scaled into its tag. The valves, the pumps and the trips are yours to write.' : (m.drv && Object.values(m.drv).some(d => d.load === 'M1' && d.startNet && !d.none) ? `Starter rungs added at the top: the seal-in and the lights${Object.keys(m.io).some(a => /^I:1\./.test(a)) ? ', and the analog scaling' : ''}. ${Object.values(m.drv).find(d => d.load === 'M1').id} starts the belt over EtherNet/IP, so the belt's rungs (and READY with them) are yours, with the machine's own job.`
        : 'Starter rungs added at the top: the seal-in, the belt, READY and the lights' + (Object.keys(m.io).some(a => /^I:1\./.test(a)) ? ', and the analog scaling' : '') + '. The machine\'s own job is yours to write.')); };
    const ol = $('#wo-old'); if (ol) ol.onclick = () => { editor.setProgram(P.PROGS.oldProg(save.factory, m.st)); showTab('ladder'); toast('Your last program is in the editor: the one that was in service before. Fix what changed and test it again.'); };
    const mk = $('#wo-maker'); if (mk) mk.onclick = () => {
      P.PROGS.uninstall(save.factory, m.st); m.good = P.clone(m.maker); m.ownProg = false; s.done[w.id] = false;
      editor.setProgram(m.maker); download(m, m.maker); persist(); lastResult = null; renderWO();
      // (Part 5c) a module you set not to fault the controller, now with a program that doesn't read it
      const loose = m.net && m.net.dev ? Object.keys(m.net.dev).filter(id => (id === 'VB1' || id === 'RIO1') && !m.net.dev[id].mf) : [];
      toast(`${UP(OWN_THE(m))} runs ${MAKER(m)} program again, and it is in the editor. Yours is out of service: test it again to put it back.`
        + (loose.length ? ` Careful: ${loose.join(' and ')} is not set to fault the controller, and the maker's program doesn't read it: with its cable out the ${OWN_NAME(m)} runs on. Check "Major fault on controller" in Network it, or put yours back.` : ''), 'warn');
    };
    const h = $('#wo-hint'); if (h) h.onclick = () => { s.hints[w.id] = shown + 1; persist(); renderWO(); };
    $('#wo-ans').onclick = () => {
      if (!s.hints[w.id + ':ans']) { s.hints[w.id + ':ans'] = true; persist(); renderWO(); return; }
      if (ansWhy) { toast(X(ansWhy), 'warn'); return; }
      editor.setProgram(ans); showTab('ladder'); toast('Answer loaded in the editor. Press Download to PLC to run it.');
    };
  }
  // ---------- Setup jobs: a safety device's setup sheet and its validation tests (no ladder) ----------
  const woList = (W, w, s) => W.map(x => `<button class="woc ${x.id === w.id ? 'cur' : ''} ${s.done[x.id] ? 'done' : ''}" data-wo="${x.id}">
      <span class="won">${x.num}</span><span class="wot">${esc(X(x.title))}</span><span class="wos">${s.done[x.id] ? 'Closed' : 'Open'}</span></button>`).join('');
  function renderSetup(m, s, w, W) {
    const SF = P.safety, sheet = SF.SHEETS[w.setup], good = SF.GOOD[w.setup];
    s.setup = s.setup || {};
    const cfg = s.setup[w.id] = s.setup[w.id] || P.clone(SF.AS_FOUND[w.setup]);
    const shown = s.hints[w.id] || 0, ansOn = !!s.hints[w.id + ':ans'];
    const txt = (opts, v) => (opts.find(o => String(o[0]) === String(v)) || [null, String(v)])[1];
    const HW = t => P.lx.text(t, m.io, { hw: true });
    $('#wo-list').innerHTML = woList(W, w, s);
    $('#wo-body').innerHTML = `
      <div class="wohead"><span class="won">${w.num}</span><span>${esc(m.name)}</span><span>From: ${esc(w.from)}</span></div>
      <h2>${esc(X(w.title))}</h2>
      <p class="brief">${esc(X(w.brief))}</p>
      <h3>Done when</h3><ul class="req">${w.req.map(r => `<li>${esc(X(r))}</li>`).join('')}</ul>
      <h3>Setup sheet</h3>
      <p class="help">Wiring and settings of the safety device, as the job found them. Change any line, then run the validation tests. The machine keeps its current settings until the sheet passes.</p>
      <table class="setup">${sheet.map(([k, label, opts]) => `<tr class="${String(cfg[k]) !== String(SF.AS_FOUND[w.setup][k]) ? 'chg' : ''}"><td>${esc(HW(label))}</td><td><select data-sk="${k}" aria-label="${esc(HW(label))}">${opts.map(([v, t]) => `<option value="${esc(String(v))}" ${String(cfg[k]) === String(v) ? 'selected' : ''}>${esc(HW(t))}</option>`).join('')}</select></td></tr>`).join('')}</table>
      <div class="woacts"><button class="primary" id="wo-test">Run the validation tests</button><button id="wo-asfound" class="ghost">Back to the sheet as found</button></div>
      <div id="wo-result">${lastResult && lastResult.id === w.id ? `<div class="result ${lastResult.r.pass ? 'pass' : 'fail'}"><b>${lastResult.r.pass ? 'Validation passed: the device is set up and in service on the machine' : 'Validation failed: fix the sheet and run the tests again'}</b>
        <ul>${lastResult.r.lines.map(l => `<li class="${l.pass ? 'y' : 'n'}">${esc(HW(l.text))}</li>`).join('')}</ul></div>` : ''}</div>
      <h3>Tech notes</h3>${w.learn.map(l => `<p class="note">${esc(X(l))}</p>`).join('')}
      <h3>Hints</h3>
      ${w.hints.slice(0, shown).map((h, i) => `<p class="hint"><b>${i + 1}.</b> ${esc(X(h))}</p>`).join('')}
      <div class="woacts">${shown < w.hints.length ? `<button id="wo-hint">Show hint ${shown + 1} of ${w.hints.length}</button>` : ''}
        <button id="wo-ans" class="ghost">${ansOn ? 'Load the answer into the sheet' : 'Show answer'}</button></div>
      ${ansOn ? `<div class="answer">${sheet.map(([k, label, opts]) => `<p><b>${esc(HW(label))}:</b> ${esc(HW(txt(opts, good[k])))}</p>`).join('')}</div>` : ''}`;
    document.querySelectorAll('[data-wo]').forEach(b => b.onclick = () => { s.wo = b.dataset.wo; lastResult = null; persist(); renderWO(); });
    document.querySelectorAll('[data-sk]').forEach(sel => sel.onchange = () => {
      const row = sheet.find(r => r[0] === sel.dataset.sk), o = row[2].find(x => String(x[0]) === sel.value);
      cfg[row[0]] = o ? o[0] : sel.value; lastResult = null; persist(); renderWO();
    });
    $('#wo-test').onclick = () => {
      const r = SF.validate(w.setup, cfg);
      lastResult = { id: w.id, r };
      if (r.pass) { s.done[w.id] = true; applySetup(m, w, cfg); persist(); toast(w.num + ' closed. The safety device is set up and validated.', 'ok'); if (scene && scene.cheer) scene.cheer(); }
      renderWO();
    };
    $('#wo-asfound').onclick = () => { s.setup[w.id] = P.clone(SF.AS_FOUND[w.setup]); lastResult = null; persist(); renderWO(); };
    const h = $('#wo-hint'); if (h) h.onclick = () => { s.hints[w.id] = shown + 1; persist(); renderWO(); };
    $('#wo-ans').onclick = () => {
      if (!ansOn) { s.hints[w.id + ':ans'] = true; persist(); renderWO(); return; }
      s.setup[w.id] = P.clone(good); lastResult = null; persist(); renderWO(); toast('The right settings are on the sheet. Run the validation tests.');
    };
  }
  function resultHTML(r) {
    return `<div class="result ${r.pass ? 'pass' : 'fail'}"><b>${r.pass ? 'Commissioning test passed' : 'Commissioning test failed'}</b>
      <ul>${r.lines.map(l => `<li class="${l.pass ? 'y' : 'n'}">${esc(X(l.text))}</li>`).join('')}</ul>${r.pass ? '' : lookAt(r.lines[r.lines.length - 1])}
      ${r.trace && P.trendUI ? `<p class="look"><button id="wo-timeline" class="${r.pass ? '' : 'primary'}">${r.pass ? 'Open the test timeline' : 'See what happened: open the timeline'}</button> ${r.pass ? 'Every signal of the test, scan by scan.' : 'Every signal of the test, scan by scan, with the failed check marked. Tap any moment to see the ladder as it was.'}</p>` : ''}</div>`;
  }
  // (Part 5b) the loop test: five minutes of your line with UCP-1's TIC on your product piping
  function loopTest(m, s, TO) {
    const r = P.UTIL && save.factory ? P.UTIL.loopRun(save.factory, s.draft, { trace: TO.trace, panel: m.panel || null }) : null;
    return r || { pass: false, lines: [{ pass: false, text: 'The loop test needs your product piping in service, with the heat exchanger and the temperature transmitter after it.' }] };
  }
  // Friendly failure: point at the rung(s) that drive the output the test was watching.
  function lookAt(l) {
    if (l && l.loop) {
      const tag = esc(P.tagOf(l.loop) || l.loop), al = P.logixAddr(l.loop), rs = active.save.draft.rungs;
      const w = rs.map((r, i) => r.out.op === 'PID' && r.out.addr === l.loop ? i : -1).filter(i => i >= 0);
      if (!w.length) return `<p class="look">No PID writes ${tag}${al ? ` (${esc(al)})` : ''} yet. Add a rung that ends in a PID on ${tag}.</p>`;
      return `<p class="look">The loop is ${w.map(i => `<button class="link" data-goto="${i}">rung ${i}</button>`).join(' and ')}, the PID that writes ${tag}. The timeline has the drink and the valve for every second of the test; with the line running, the live trend shows them now.</p>`;
    }
    if (!l || !l.addr) return `<p class="look">Tip: put the terminal side by side, open the Ladder tab and watch power flow while the machine runs. Step 1 rung shows the scan one rung at a time.</p>`;
    const tag = esc(P.tagOf(l.addr) || l.addr), al = P.logixAddr(l.addr), at = al ? ` (${esc(al)})` : '', rs = active.save.draft.rungs;
    const w = rs.map((r, i) => r.out.addr === l.addr ? i : -1).filter(i => i >= 0);
    if (!w.length) return `<p class="look">The test was watching ${tag}${at}, but no rung drives it yet. Add a rung that ends in “Turn on” ${tag}.</p>`;
    return `<p class="look">The test expected ${tag}${at} to be <b>${l.want ? 'ON' : 'OFF'}</b>. Look at ${w.map(i => `<button class="link" data-goto="${i}">rung ${i}</button>`).join(' and ')}, which ${w.length > 1 ? 'drive' : 'drives'} it.</p>`;
  }
  function describe(r) {
    const T = a => P.tagOf(a) || a, V = x => P.isLit(x) ? String(x) : T(x);
    const cellTxt = x => x && x.op !== 'WIRE' ? (P.CMP_OPS[x.op] ? `${x.op} ${T(x.addr)} ${P.CMP_OPS[x.op]} ${V(x.k)}` : `${x.op} ${T(x.addr)}`) : null;
    const main = r.rows[0].map(cellTxt).filter(Boolean).join(', ');
    const br = r.rows.slice(1).map(row => row.map(cellTxt).filter(Boolean).join(', ')).filter(Boolean);
    const o = r.out, d = P.OUT_OPS[o.op] || {};
    const out = d.math ? `${o.op} ${V(o.src)} ${d.math} ${V(o.srcB)} → ${T(o.addr)}` : o.op === 'CPT' ? `CPT ${T(o.addr)} = ${P.exprText(o.expr)}`
      : o.op === 'MOV' ? `MOV ${o.src !== undefined && o.src !== '' ? V(o.src) : o.pre} → ${T(o.addr)}` : o.op === 'PID' ? `PID ${T(o.addr)}, PV ${T(o.src)}, SP ${o.pre}, Kp ${o.kp || 0}, Ki ${o.ki || 0}, E = ${o.ca ? 'PV − SP' : 'SP − PV'}`
        : o.op === 'BSL' ? `BSL ${T(o.addr)}, source ${T(o.src)}, length ${o.pre}` : o.op === 'GSV' ? `GSV Module ${o.inst || '?'} ${o.attr || '?'} → ${T(o.addr)}` : `${o.op} ${T(o.addr)}${o.pre && d.unit ? ' preset ' + o.pre + (d.unit === 'ms' ? ' ms' : '') : ''}`;
    return `${main || 'always'}${br.length ? '; branch with ' + br.join('; ') : ''} → ${out}`;
  }

  // ---------- I/O monitor ----------
  // The controller's tags, as Studio 5000 shows them in Monitor Tags: I/O alias tags first, then the program's own tags
  let ioTC = [];
  function buildIO() {
    const io = active.io, T = P.TAGS, used = P.usedIds(active.save.draft);
    if (active.save.plcProg) P.usedIds(active.save.plcProg).forEach(a => used.add(a));
    const shown = id => T[id] && (!T[id].spare || used.has(id));
    $('#io-title').textContent = active.name + ': I/O (alias tags)';
    // by card and point, the way the I/O tree lists them: slot 1 inputs, slot 2 outputs, then the analog channels
    const pt = a => (a[0] === 'O' ? 100 : 0) + +a.split('/')[1];
    const dig = Object.keys(io).filter(a => /^[IO]:0\//.test(a)).sort((a, b) => pt(a) - pt(b)), ana = [];
    Object.keys(io).forEach(a => { const m = /^I:1\.(\d+)$/.exec(a); if (m) ana.push('IR:' + m[1], a); else if (/^O:1\./.test(a)) ana.push(a); });
    $('#io-table tbody').innerHTML = dig.map(a => `<tr data-frow="${a}"><td><b>${esc(T[a] ? T[a].tag : a)}</b> <span class="fbadge" hidden>F</span></td><td class="alias">${esc(P.logixAddr(a))}</td><td>${esc(X(io[a].desc))}</td><td><i class="led" data-io="${a}"></i></td>
      <td class="fcell"><button class="fbtn-on" data-force="${a}" data-v="1">Force on</button><button data-force="${a}" data-v="0">Force off</button><button data-force="${a}" data-v="">Clear</button></td></tr>`).join('') +
      ana.map(a => `<tr><td><b>${esc(P.tagOf(a))}</b></td><td class="alias">${esc(P.logixAddr(a) || 'REAL, from the CPT')}</td><td>${esc(X(T[a] ? T[a].desc : ''))}</td><td class="num" data-w="${a}"></td><td></td></tr>`).join('') +
      // (Part 5d) a drive's module-defined tags, as the I/O tree has them under the drive
      Object.keys(io).filter(a => /^VFD\d:/.test(a)).map(a => `<tr><td><b>${esc(a)}</b></td><td class="alias">${esc(P.typeOf(a))}, ${esc(io[a].drv)} on EtherNet/IP</td><td>${esc(X(io[a].desc))}</td>${P.typeOf(a) === 'INT' ? `<td class="num" data-w="${a}"></td>` : `<td><i class="led" data-bool="${a}"></i></td>`}<td></td></tr>`).join('') +
      // (Part 6b) its handshakes over EtherNet/IP: the tag it produces, the one it consumes with its connection status
      Object.keys(io).filter(a => P.isHsBit && P.isHsBit(a)).map(a => `<tr><td><b>${esc(a)}</b></td><td class="alias">BOOL, ${io[a].hs === 'prod' ? 'produced' : 'consumed'} (controller scope)</td><td>${esc(X(io[a].desc))}</td><td><i class="led" data-bool="${a}"></i></td><td></td></tr>`).join('');
    renderForces();
    const bools = Object.keys(T).filter(id => /^B3:0\//.test(id) && shown(id));
    $('#bits').innerHTML = bools.length ? bools.map(id => `<span title="${esc(T[id].desc || '')}"><i class="led" data-bool="${id}"></i>${esc(T[id].tag)}</span>`).join('') : '<span class="help">No BOOL tags in this program.</span>';
    ioTC = Object.keys(T).filter(id => /^(T4|C5):\d+$/.test(id) && shown(id));
    const words = Object.keys(T).filter(id => /^(N7|F8):\d+$|^B3:[12]$/.test(id) && shown(id));
    $('#words').innerHTML = words.length ? words.map(id => `<span title="${esc(T[id].desc || '')}"><b>${esc(T[id].tag)}</b> <small>${esc(T[id].type)}</small> <em data-w="${id}"></em></span>`).join('') : '<span class="help">No DINT or REAL tags in this program.</span>';
  }
  // ---------- I/O forcing ----------
  const diffNow = () => (P.profiles && P.profiles.current() ? P.profiles.current().diff : 'technician');
  $('#io-table').addEventListener('click', e => {
    const b = e.target.closest('[data-force]'); if (!b) return;
    const m = active, a = b.dataset.force, isOut = a.startsWith('O:'), v = b.dataset.v === '' ? null : b.dataset.v === '1';
    const tag = P.tagOf(a) || a;
    if (v !== null && isOut && m.sim.person) { toast('Refused: someone is inside the light curtain. The safety relay blocks outputs, forced or not.', 'warn'); return; }
    const d = diffNow(), ask = v !== null && (d === 'apprentice' || (d === 'technician' && isOut));
    if (ask && !b.dataset.armed) {
      const label = b.textContent; b.dataset.armed = 1; b.classList.add('armed');
      b.textContent = isOut ? 'Sure? The machine will move' : 'Tap again to force';
      setTimeout(() => { delete b.dataset.armed; b.classList.remove('armed'); b.textContent = label; }, 3500);
      return;
    }
    m.plc.force(a, v);
    document.querySelectorAll('#io-table [data-armed]').forEach(x => { delete x.dataset.armed; x.classList.remove('armed'); x.textContent = x.dataset.v === '1' ? 'Force on' : 'Force off'; });
    const al = P.logixAddr(a);
    toast(v === null ? `${m.short}: force on ${tag} (${al}) cleared.` : `${m.short}: ${tag} (${al}) forced ${v ? 'ON' : 'OFF'}. ${isOut ? 'The output terminal ignores the program now.' : 'The PLC ignores the real sensor now.'}`, v === null ? '' : 'warn');
    renderForces();
  });
  $('#force-clear').onclick = () => { if (active && active.plc.hasForces()) { active.plc.clearForces(); toast(active.short + ': all forces cleared.'); renderForces(); } };
  function renderForces() {
    if (!active) return;
    const f = active.plc.forces;
    document.querySelectorAll('[data-frow]').forEach(r => {
      const a = r.dataset.frow, has = a in f;
      r.classList.toggle('forced', has);
      r.querySelector('.fbadge').hidden = !has;
      r.querySelector('.fbadge').textContent = has ? 'F ' + (f[a] ? 'ON' : 'OFF') : 'F';
    });
    const any = active.plc.hasForces();
    $('#forcelamp').hidden = !any;
    $('#force-clear').hidden = !any;
    editor.setForces(Object.assign({}, f));
  }
  // Apprentice: forces clear on their own when you leave the terminal.
  function leaveForces(m) {
    if (diffNow() === 'apprentice' && m.plc.hasForces()) { m.plc.clearForces(); toast(m.short + ': forces cleared when you left the terminal (Apprentice rule). On a real machine you must clear them yourself.'); }
  }

  $('#reset-save').onclick = e => {
    const b = e.target;
    if (!b.dataset.armed) { b.dataset.armed = 1; b.textContent = 'Click again to wipe all progress'; setTimeout(() => { delete b.dataset.armed; b.textContent = 'Reset progress'; }, 3000); return; }
    try { localStorage.removeItem(KEY); } catch (er) { /* ignore */ }
    location.reload();
  };
  function updateIO() {
    const plc = active.plc;
    document.querySelectorAll('[data-io]').forEach(l => { const m = /^O:0\/(\d+)$/.exec(l.dataset.io); l.classList.toggle('on', !!(m ? plc.out()[+m[1]] : plc.read(l.dataset.io))); });
    document.querySelectorAll('[data-bool]').forEach(l => l.classList.toggle('on', !!plc.read(l.dataset.bool)));
    const key = P.lx.keyOfM(active), unit = a => { const r = P.lx.rangeOf(key, +a.slice(4)); return r ? ' ' + r[2] : ''; };
    document.querySelectorAll('[data-w]').forEach(el => { const a = el.dataset.w, v = P.lx.fmt(plc.word(a), a); el.textContent = /^IR:/.test(a) ? v + ' mA' : /^O:1\./.test(a) ? v + ' %' : /^I:1\./.test(a) ? v + unit(a) : v; });
    const led = on => `<i class="led ${on ? 'on' : ''}"></i>`;
    $('#timers').innerHTML = ioTC.length ? ioTC.map(id => { const t = plc.timer(id), c = plc.counter(id), x = t || c;
      return `<tr><td><b>${esc(P.tagOf(id))}</b> <small>${t ? 'TIMER' : 'COUNTER'}</small></td><td>${t ? Math.round(t.acc) + ' ms' : c.acc}</td><td>${t ? t.pre + ' ms' : c.pre}</td><td>${led(t ? t.en : c.cu)}</td><td>${led(t ? t.tt : c.cd)}</td><td>${led(x.dn)}</td></tr>`; }).join('')
      : '<tr><td colspan="6" class="help">No TIMER or COUNTER tags in this program.</td></tr>';
    $('#scans').textContent = plc.scans.toLocaleString();
  }

  // ---------- HUD readout for the nearest machine ----------
  function readout(m) {
    const s = m.sim;
    if (m.kind === 'utility' && P.UTIL) {
      const rows = P.UTIL.readout(m);
      if (m.plc && m.plc.mode !== 'RUN') rows.push(['PLC', m.plc.mode === 'FAULT' && m.plc.fault ? `Major fault T03:C${m.plc.fault.code}` : m.util && m.util.site ? `${m.plc.mode}: nobody watches the air` : `${m.plc.mode}: the pump runs only in Hand`, 'bad']);
      return rows;
    }
    if (m.kind === 'conveyor') {
      const amps = s.current;
      return [['Motor current', amps.toFixed(1) + ' A', amps > 4 ? 'bad' : ''], ['Belt speed', s.v.toFixed(2) + ' m/s'], ['Contactor K1', s.contactor ? 'Pulled in' : 'Open'],
        ...(() => { const PW = P.power, b = PW && PW.net(m).B[0], tr = s.ol.tripped || !!(b && PW.tripped(m, b)), h = Math.max(s.ol.heat / 5, b ? PW.brs(m, b.n).heat / PW.V.OL_TRIP : 0);
          return [['Overload OL1', tr ? 'Tripped' : h > 0.1 ? 'Warm ' + Math.round(h * 100) + '%' : 'OK', tr ? 'bad' : h > 0.1 ? 'warm' : '']]; })(), ['Boxes shipped', s.shipped]];
    }
    if (m.kind === 'mixer') {
      const B = m.plc.B, step = B[1] ? 'Filling' : B[2] ? 'Mixing' : B[3] ? 'Draining' : 'Idle';
      return [['Level', Math.round(s.level) + ' L'], ['Temperature', s.temp.toFixed(1) + ' °C', s.temp > 68 ? 'bad' : ''], ['Step (step tags)', step],
        ['Agitator / heater', (s.out[2] ? 'On' : 'Off') + ' / ' + (s.out[3] ? 'On' : 'Off')], ['Good batches', s.batches], ['Spilled', Math.round(s.spilled) + ' L', s.spilled ? 'bad' : '']];
    }
    if (m.kind === 'station') {
      const st = s.lineState(), L = m.line, o = L.oee();
      const heating = m.st === 'wrapper' && m.plc.B && s.out[2] && !s.v && s.temp < 150;
      const rows = [['Machine', s.jam ? 'JAMMED' : heating ? 'Heating up: belt waits for 150 °C' : st === 'blocked' ? 'Blocked (next machine not ready)' : st === 'starved' ? 'Starved (nothing coming)' : s.v > 0 ? 'Running' : 'Stopped', s.jam ? 'bad' : st ? 'warm' : ''],
        ['Downstream ready', m.st === 'palletizer' ? 'n/a' : s.dsReady() ? 'Yes' : 'No']];
      if (m.st === 'erector') rows.push(['Case blanks', s.blanks, s.blanks < 15 ? 'warm' : '']);
      if (m.st === 'loader') rows.push(['Product supply', s.supply ? 'OK' : 'EMPTY', s.supply ? '' : 'bad']);
      if (m.st === 'weigher') { const w = s.analog()[0]; rows.push(['Scale', w ? (w / 1000).toFixed(2) + ' kg' : 'empty'], ['Rejected', L.stats.rejected]); }
      if (m.st === 'sealer') rows.push(['Tape left', s.tape + ' cases', s.tape < 10 ? 'warm' : '']);
      if (m.st === 'labeler') rows.push(['Labels left', s.labels, s.labels < 30 ? 'warm' : '']);
      if (m.st === 'wrapper') rows.push(['Tunnel temperature', s.temp.toFixed(1) + ' °C', s.temp > 175 ? 'bad' : s.temp < 150 ? 'warm' : ''], ['Heater', s.out[2] ? 'On' : 'Off']);
      if (m.st === 'palletizer') rows.push(['On pallet', s.pallet.cases + ' / 8'], ['Full pallets', L.stats.pallets]);
      if (MOD && MOD.readout) rows.push(...MOD.readout(m));
      if (FAC && P.PANEL && m.st) rows.push(['Control panel', m.panel ? 'Wired by you' : 'The machine maker\'s']);
      if (m.sfGuard) rows.push(['Guard door', s.guard === false ? 'OPEN' : 'Closed', s.guard === false ? 'bad' : '']);
      if (FAC && P.SAFE && m.st) rows.push(['Safety circuit', m.sfMine ? 'Yours, validated' : 'The machine maker\'s']);
      if ((m.net || m.drv) && P.NET) rows.push(P.NET.readout(m));
      if ((m.hsIn || m.hsOut) && P.LINK) rows.push(...P.LINK.readout(m, MACHINES)); // (Part 6a) your handshake cables
      if (m.plc && m.plc.mode === 'FAULT' && m.plc.fault) rows.push(['PLC', `Major fault T03:C${m.plc.fault.code} (${m.plc.fault.mod})`, 'bad']);
      rows.push(['Line OEE', Math.round(o.oee * 100) + '%']);
      return rows;
    }
    if (m.kind === 'custom') {
      const j = jobOf(m), rows = [['Job card', j.num + ': ' + j.title], ['Belt M1', s.running() ? 'Running' : 'Stopped'], ['Parts placed', m.layout.parts.length - 1]];
      if (j.product === 'tote') rows.push(['Full totes', s.totes.filter(k => k === 10).length + ' of ' + s.totes.length], ['Parts spilled', s.spilled, s.spilled ? 'bad' : '']);
      else rows.push(['To the end', s.passed], ['Diverted', s.diverted], ['Knocked sideways', s.jams, s.jams ? 'bad' : '']);
      return rows;
    }
    if (m.kind === 'wrapper') {
      return [['Tunnel temperature', s.temp.toFixed(1) + ' °C', s.temp > 175 ? 'bad' : s.temp < 150 ? 'warm' : ''], ['Heater', s.out[3] ? 'On' : 'Off'], ['Seal bar', s.bar < 0.03 ? 'Up' : s.bar > 0.97 ? 'Down (sealing)' : 'Moving'],
        ['Guard door', s.guardOpen ? 'OPEN' : s.guardOK() ? 'Closed' : 'Closed, switch not made', s.guardOK() ? '' : 'bad'], ['Wrapped OK', s.good], ['Bad wraps', s.loose + s.torn + s.burnt + s.crushed, s.loose + s.torn + s.burnt + s.crushed ? 'bad' : '']];
    }
    if (m.kind === 'labeler') {
      const d = s.vfd;
      return [['Drive VFD1', d.fault ? s.faultText() : d.run ? (s.atSpeed() ? 'At speed' : 'Ramping') : 'Ready', d.fault ? 'bad' : ''], ['Output', d.hz.toFixed(1) + ' Hz  ' + d.amps.toFixed(1) + ' A', d.amps > 10 ? 'bad' : ''],
        ['Belt speed', s.v.toFixed(2) + ' m/s'], ['Labels left', s.roll, s.roll < 60 ? 'warm' : ''], ['Labeled OK', s.good], ['Crooked / missed', s.crooked + ' / ' + s.missed, s.crooked + s.missed ? 'bad' : '']];
    }
    if (m.kind === 'palletizer') {
      const pal = s.palletAt(), h = s.head;
      return [['On pallet', (pal ? pal.boxes.length : 0) + ' / 12'], ['Pallets shipped', s.shipped], ['Head', h.z >= 1.895 ? 'Up' : 'Down / moving'],
        ['Vacuum', h.box ? 'Holding box' : s.out[4] ? 'On, empty' : 'Off'], ['Light curtain', s.person ? 'Broken' : 'Clear', s.person ? 'bad' : ''], ['Boxes dropped', s.dropped, s.dropped ? 'bad' : '']];
    }
    return [['Belt speed', s.v.toFixed(2) + ' m/s'], ['Air pressure', s.air ? '6.0 bar' : '0.0 bar', s.air ? '' : 'bad'],
      ['Cylinder', s.cyl < 0.04 ? 'Home' : s.cyl > 0.96 ? 'Out' : 'Moving'], ['Rejected', s.rejected], ['To shipping', s.good], ['Tall boxes missed', s.escaped, s.escaped ? 'bad' : '']];
  }

  // ---------- Main loop ----------
  // One scan of every controller and its machine (SCAN_MS of line). The frame loop runs as many as real time asks
  // for; the browser tests run more to get through a long run quickly (P.game.scanFor)
  function scanOnce() {
    // (step 6 Part 6b) your links over EtherNet/IP: each consumed handshake gets what its producer sends this scan
    if (P.LINK && P.LINK.tick && MACHINES.some(m => m.hsIn && m.hsIn.via === 'net')) P.LINK.tick(MACHINES, SCAN_MS / 1000);
    for (const m of MACHINES) {
      if (m === stepping) continue;
      m.plc.setInputs(P.faults ? P.faults.elecIn(m, m.sim.inputs(), SCAN_MS / 1000) : m.sim.inputs()); if (m.sim.analog) m.plc.setAnalog(P.faults && P.faults.elecAI ? P.faults.elecAI(m, P.lx.ai(m.sim)) : P.lx.ai(m.sim));
      m.plc.scan(SCAN_MS);
      if (m === active && P.trendUI) P.trendUI.sample(m);
      drive(m);
      m.sim.step(SCAN_MS / 1000);
    }
    // (step 6 Part 6c) the acceptance run counts at the filler every scan
    if (ACC) P.ACCEPT.tick(ACC, MACHINES, SCAN_MS / 1000);
  }
  function scanFor(secs) { for (let i = 0, n = Math.round(secs * 1000 / SCAN_MS); i < n; i++) scanOnce(); if (ACC && ACC.done) accDone(); }

  // ---------- (step 6 Part 6c) The acceptance run ----------
  // One shift at your target rate, from Start line on the central HMI, measured at the filler (accept.js). A reload
  // ends it with no result.
  let ACC = null, accLast = null;
  function accStart() {
    if (!FAC || SHIFT || !save.factory || !LINE || ACC || !P.ACCEPT) return false;
    ACC = P.ACCEPT.start(save.factory, MACHINES); if (!ACC) return false;
    accLast = null;
    toast(`Acceptance run: ${P.ACCEPT.mmss(ACC.T)} at your target of ${save.factory.rate} a shift, counted at the ${P.ACCEPT.keyName(ACC.kt)}. The line is stocked; keep it running, and refill it if it runs short. OEE ${P.ACCEPT.pct(P.ACCEPT.PASS)} or more passes.`, 'ok');
    return true;
  }
  // out of production: on the central HMI's alarm list too (a toast is gone in 4 s)
  function prodNote(text) { alarms.push({ t: Date.now(), m: 'production', short: 'Production', text, ack: false }); if (alarms.length > 200) alarms.shift(); }
  function accAbort() { if (!ACC) return false; ACC = null; toast('Acceptance run stopped: no result. Start it again from the central HMI.', 'warn'); return true; }
  function accDone() {
    const A = P.ACCEPT, res = ACC.res, out = A.pass(save.factory, res); ACC = null; accLast = { res, prod: out.prod, left: out.left }; persist();
    toast(res.pass ? (out.prod ? `Acceptance run passed: OEE ${A.pct(res.oee)}. Your factory is in production.`
      : `Acceptance run passed: OEE ${A.pct(res.oee)}. It is not in production yet: ${out.left.length === 1 ? 'one thing is' : out.left.length + ' things are'} still temporary (the central HMI lists them).`)
      : `Acceptance run failed: OEE ${A.pct(res.oee)} (${A.pct(A.PASS)} needed). The central HMI has the report.`, res.pass ? 'ok' : 'warn');
  }
  const alarms = [];
  let last = performance.now(), acc = 0, uiT = 0, scanPhase = 0, prodT = 0;
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    acc += dt * 1000;
    if (P.paused) acc = 0;
    // Is the player inside a guarded area (light curtain)?
    for (const m of MACHINES) if (m.kind === 'palletizer') {
      const Z = P.PALLETIZER.ZONE, pl = scene && scene.mode === 'walk' ? scene.player : null;
      const was = m.sim.person;
      m.sim.person = !!pl && pl.x - m.origin[0] > Z[0] && pl.x - m.origin[0] < Z[1] && pl.z - m.origin[1] > Z[2] && pl.z - m.origin[1] < Z[3];
      if (m.sim.person && !was) toast(m.short + ': light curtain broken.', 'warn');
    }
    while (acc >= SCAN_MS) { scanOnce(); acc -= SCAN_MS; }
    if (ACC && ACC.done) accDone();
    // (Part 6c) a change on the line takes a factory out of production, and ends an acceptance run that is going
    // (every 2 s: the key hashes the plans in service)
    if (FAC && save.factory && P.ACCEPT && (save.factory.prod || ACC) && (prodT += dt) > 2) {
      prodT = 0;
      if (ACC && P.ACCEPT.prodKey(save.factory) !== ACC.key) { ACC = null; toast('Acceptance run stopped: the line changed while it ran. Start it again from the central HMI.', 'warn'); }
      const out = P.ACCEPT.boot(save.factory); if (out) { persist(); toast(out, 'warn'); prodNote(out); }
    }
    if (MOD && MOD.trendTick) MOD.trendTick(MACHINES);
    for (const m of MACHINES) while (m.sim.events.length) {
      const text = X(m.sim.events.shift(), m); toast(m.short + ': ' + text, 'warn');
      alarms.push({ t: Date.now(), m: m.id, short: m.short, text, ack: false }); if (alarms.length > 200) alarms.shift();
    }
    // the key switch shows a major fault (step 6 Part 4e) as soon as the controller takes it
    if (active && active.plc.mode !== shownMode) { shownMode = active.plc.mode; status(); }
    if (P.NET && MACHINES[0] && MACHINES[0].net) for (const text of P.NET.lineEvents(MACHINES)) { toast(text, 'warn'); alarms.push({ t: Date.now(), m: MACHINES[0].id, short: 'Network', text, ack: false }); }
    const full = termFull() || !!(P.factoryPlan && P.factoryPlan.covers()) || !!(P.machineBuilder && P.machineBuilder.isOpen()) || !!(P.pipePlan && P.pipePlan.covers()) || !!(P.airPlan && P.airPlan.covers()) || !!(P.sumpPlan && P.sumpPlan.covers()) || !!(P.panelPlan && P.panelPlan.covers()) || !!(P.pwrPlan && P.pwrPlan.covers()) || !!(P.safePlan && P.safePlan.covers()) || !!(P.netPlan && P.netPlan.covers()) || !!(P.linkPlan && P.linkPlan.covers()) || !!(P.cabinet && P.cabinet.in3d && P.cabinet.in3d()); // the 3D panel covers the hall: draw one of them, not both
    if (scene && !full) scene.update(dt, now / 1000, !!P.paused);
    uiT += dt;
    if (uiT > 0.1) {
      uiT = 0;
      if (active && document.body.classList.contains('term')) { editor.live(active.plc, online(active)); updateIO(); if (P.trendUI) P.trendUI.tick(); }
      const m = near();
      if (m) {
        $('#ro-name').textContent = m.name;
        $('#ro').innerHTML = readout(m).map(([k, v, c]) => `<dt>${k}</dt><dd class="${c || ''}">${v}</dd>`).join('');
        $('#feed').textContent = m.sim.feed ? 'Infeed on' : 'Infeed off'; $('#feed').classList.toggle('on', !!m.sim.feed);
      } else if (FAC) {
        // the empty factory: what it is set up to make
        $('#ro-name').textContent = save.factory ? save.factory.name : 'Your factory';
        $('#ro').innerHTML = FAC.readout(save.factory || null).map(([k, v, c]) => `<dt>${esc(k)}</dt><dd class="${c || ''}">${esc(v)}</dd>`).join('');
      }
      document.querySelector('.misc').hidden = !m || m.sim.feed === undefined;
      $('#cells').hidden = !scene || scene.mode !== 'orbit' || !MACHINES.length;
      // Crosshair prompt
      const f = scene && scene.mode === 'walk' ? scene.focus : null;
      $('#prompt').hidden = !f;
      if (f) $('#prompt').innerHTML = `<kbd>E</kbd> ${esc(f.userData.name)}`;
      $('#cross').classList.toggle('on', !!f);
      useBtn.disabled = !f;
      $('#lookhint').hidden = !scene || scene.mode !== 'walk' || scene.pointerLocked() || coarse;
      scanPhase = (scanPhase + 1) % 3;
      document.querySelectorAll('.scan li').forEach((li, i) => li.classList.toggle('on', !!active && active.plc.mode === 'RUN' && i === scanPhase));
    }
    requestAnimationFrame(frame);
  }
  const coarse = matchMedia('(pointer: coarse)').matches;
  document.body.classList.toggle('touch', coarse);
  document.body.classList.toggle('nomach', !MACHINES.length); // an empty factory has no PLC to open a terminal on
  document.body.classList.toggle('facplant', !!FAC);
  if ($('#plan-line')) $('#plan-line').onclick = () => { if (P.factoryPlan) P.factoryPlan.open(); };
  if ($('#build-mach')) $('#build-mach').onclick = () => { if (P.machineBuilder) P.machineBuilder.open(); };
  if ($('#pipe-it')) $('#pipe-it').onclick = () => { if (P.pipePlan) P.pipePlan.open(); };
  if (active) connect(active);
  P.game = { scene, MACHINES, openTerm, closeTerm, editor, setMode, clearKeys, intro, persist, save, SHIFT, toast, byId, connect, active: () => active, near, renderForces, press, bayApply, bayJob, jobOf, online, download, readout, alarms, PLANT, LINE, MOD, FAC, status,
    scanFor, accept: { start: accStart, abort: accAbort, run: () => ACC, last: () => accLast } };
  requestAnimationFrame(frame);
  // What UCP-1 does now that it is in service (Part 4f)
  function utilToast(m) {
    const pl = m.util, and = a => a.join(' and '), xv = pl.xvs.map(v => v.id), parts = [];
    const motors = pl.pumps.filter(p => !p.aodd).map(p => p.id), aodd = pl.pumps.filter(p => p.aodd).map(p => p.id);
    if (xv.length) parts.push(`${and(xv)} open${xv.length > 1 ? '' : 's'} with the filler`);
    if (motors.length) parts.push(`${and(motors)} start${motors.length > 1 ? '' : 's'} in Auto ${xv.length ? 'once every valve reports open' : 'with the filler'}`);
    if (aodd.length) parts.push(`${and(aodd)} get${aodd.length > 1 ? '' : 's'} air with the filler`);
    const fixed = pl.tic && m.save && m.save.done && m.save.done[P.UTIL.TIC_WO];
    const tic = !pl.tic ? '' : fixed ? ` ${pl.tic.name} holds the drink at ${pl.tic.sp.toFixed(1)} °C: it drives ${pl.tic.tv} from ${pl.tic.tt} through the OF4.`
      : ` ${pl.tic.name} drives ${pl.tic.tv} from ${pl.tic.tt} through the OF4, with the loop as the integrator's start-up engineer left it: WO-7811 in UCP-1's terminal.`;
    return `UCP-1 runs the utilities now: ${parts.join(', and ') || 'it watches the air and the sump'}. Its HMI on the panel by MSB-1 shows the trips and alarms; RESET there clears a trip.${tic}`;
  }
  function intro() {
    // Your factory: the first visit opens the job; after that, a pointer to the job board until there is a job
    if (FAC) {
      if (progsOut.length || ofNew) persist();
      // (Part 6c) a factory in production whose line changed since its acceptance run goes out of production
      const outProd = P.ACCEPT && save.factory ? P.ACCEPT.boot(save.factory) : null;
      if (outProd) { persist(); prodNote(outProd); setTimeout(() => toast(outProd, 'warn'), 5200); }
      let built = false; try { built = sessionStorage.getItem('plcfactory.facbuilt') === '1'; sessionStorage.removeItem('plcfactory.facbuilt'); } catch (e) { /* ignore */ }
      let inst = null; try { inst = sessionStorage.getItem('plcfactory.facinst'); sessionStorage.removeItem('plcfactory.facinst'); } catch (e) { /* ignore */ }
      const mine = inst && MACHINES.find(m => m.st === inst && m.yours);
      let piped = false; try { piped = sessionStorage.getItem('plcfactory.facpipe') === '1'; sessionStorage.removeItem('plcfactory.facpipe'); } catch (e) { /* ignore */ }
      let aired = false; try { aired = sessionStorage.getItem('plcfactory.facair') === '1'; sessionStorage.removeItem('plcfactory.facair'); } catch (e) { /* ignore */ }
      let sumped = false; try { sumped = sessionStorage.getItem('plcfactory.facsump') === '1'; sessionStorage.removeItem('plcfactory.facsump'); } catch (e) { /* ignore */ }
      let paneled = null; try { paneled = sessionStorage.getItem('plcfactory.facpanel'); sessionStorage.removeItem('plcfactory.facpanel'); } catch (e) { /* ignore */ }
      let powered = false; try { powered = sessionStorage.getItem('plcfactory.facpwr') === '1'; sessionStorage.removeItem('plcfactory.facpwr'); } catch (e) { /* ignore */ }
      let safed = null; try { safed = sessionStorage.getItem('plcfactory.facsafe'); sessionStorage.removeItem('plcfactory.facsafe'); } catch (e) { /* ignore */ }
      let netted = false; try { netted = sessionStorage.getItem('plcfactory.facnet') === '1'; sessionStorage.removeItem('plcfactory.facnet'); } catch (e) { /* ignore */ }
      let linked = false; try { linked = sessionStorage.getItem('plcfactory.faclink') === '1'; sessionStorage.removeItem('plcfactory.faclink'); } catch (e) { /* ignore */ }
      const sm = safed && MACHINES.find(m => m.st === safed);
      const pm = paneled && MACHINES.find(m => m.st === paneled);
      const um = MACHINES.find(m => m.kind === 'utility');
      const rt = LINE && LINE.product, art = LINE && LINE.air, srt = LINE && LINE.sump;
      if (built && MACHINES.length) setTimeout(() => toast(`Your line is built: ${MACHINES.length} machines with the conveyors you laid out. Start it from the central HMI on the control desk by the west wall, or with each machine's START button.`, 'ok'), 700);
      else if (mine) setTimeout(() => toast(`Your ${mine.short.toLowerCase()} is on the line as ${mine.name}, with ${mine.ownProg ? 'your own program' : 'the machine maker\'s program'} in its PLC.${progsOut.includes(mine.st) ? ' Your own program was tested on the machine before this build, so it is out of service: its terminal can load it again (Your own program).' : ''} Start the line from the central HMI on the control desk.`, progsOut.includes(mine.st) ? 'warn' : 'ok'), 700);
      else if (piped && rt) setTimeout(() => toast(`Your product piping is in service: ${rt.sys.eq.filter(e => e.kind === 'pump').map(e => e.id).join(' and ')} starts with the filler, in Auto. Its hand valves and its Hand-Off-Auto switch work in the hall.`, 'ok'), 700);
      else if (piped) setTimeout(() => toast('Your piping is saved, but it no longer fits the line as it stands, so the filler stays on its temporary tote. Open Pipe it to fix it.', 'warn'), 700);
      else if (aired && art) setTimeout(() => toast(`Your compressed air is in service: ${art.pl.cs.map(c => c.id).join(' and ')} in the compressor room ${art.pl.cs.length > 1 ? 'feed' : 'feeds'} the line through your header. Each compressor has an Auto/Off switch on its panel, and the ball valves on the drops work in the hall.`, 'ok'), 700);
      else if (aired) setTimeout(() => toast('Your air system is saved, but it no longer fits the line as it stands, so the rented compressor feeds the line. Open Pipe it, then Air, to fix it.', 'warn'), 700);
      else if (sumped && srt) setTimeout(() => toast(`Your floor sump is in service: the trench under the filler runs to ${srt.sys.pit ? 'SP-301' : 'the pit'}, and ${P.SUMP.TAGS.pumps.join(' and ')} take turns on the floats. Their Hand-Off-Auto switches are on the panel CP-301 by the pit, and the washdown hose by the filler turns on and off.`, 'ok'), 700);
      else if (sumped) setTimeout(() => toast('Your sump is saved, but it no longer fits the line as it stands, so a contractor\'s pump keeps the pit down. Open Pipe it, then Sump, to fix it.', 'warn'), 700);
      else if (powered && P.PWR && P.PWR.inService(save.factory)) setTimeout(() => { const dn = drvNote(), po = outBy('vfd').length ? ' ' + progsOutText() : ''; toast(`Your 480 V side is in service: ${P.PWR.feedersOf(save.factory).filter(Boolean).length} feeders from MSB-1, and every motor on your branch circuits. MSB-1's power meter shows what the factory draws.${dn ? ' ' + dn : ''}${po}`, dn || po ? 'warn' : 'ok'); }, 700);
      else if (powered) setTimeout(() => toast('Your 480 V side is saved, but what it feeds has changed, so the temporary feeds stay. Open Power it to test it again.', 'warn'), 700);
      else if (netted && P.NET && P.NET.inService(save.factory)) setTimeout(() => toast('Your network is in service: the filler\'s valves are on VB1 and the palletizer\'s eyes on RIO1. Each panel\'s Network tab shows the I/O tree and lets you pull a cable. NC-1 by the control desk has the line switch.' + (drvNote() ? ' ' + drvNote() : '') + (outBy('net').length || outBy('vfd').length ? ' ' + progsOutText() : ''), outBy('net').length || outBy('vfd').length || drvNote() ? 'warn' : 'ok'), 700);
      else if (netted) setTimeout(() => toast('Your network is saved, but what is on it has changed, so the machine makers\' networks stay. Open Network it to test it again.' + (outBy('net').length ? ' ' + progsOutText() : ''), 'warn'), 700);
      else if (linked && P.LINK && P.LINK.inService(save.factory)) setTimeout(() => {
        const live = P.LINK.inService(save.factory), L = live.ctx.links, net = L.filter(l => P.LINK.isNet(live.sys.links[l.t])), cab = L.filter(l => !P.LINK.isNet(live.sys.links[l.t]));
        const and = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]), hn = hsNote(), po = outBy('hs').length ? ' ' + progsOutText() : '';
        // (Part 6b) some of them over EtherNet/IP
        if (!net.length) toast(`Your line links are in service: ${L[0].id} to ${L[L.length - 1].id} carry each machine's READY back to the machine before it. Each panel's 24 V view lets you pull a link cable out, and the prints have a Line links sheet.${po}`, po ? 'warn' : 'ok');
        else toast(`Your line links are in service: ${[cab.length ? `${and(cab.map(l => l.id))} by cable` : '', `${and(net.map(l => P.LINK.HS_NAME[l.d.t]))} over EtherNet/IP`].filter(Boolean).join(', and ')}. Each machine that consumes a handshake has its producer in its I/O tree (its panel's Network tab), and Controller Tags show the tag live.${hn ? ' ' + hn : ''}${po}`, hn || po ? 'warn' : 'ok');
      }, 700);
      else if (linked) setTimeout(() => toast('Your line links are saved, but the line has changed, so the integrator\'s temporary cables stay. Open Link the line to test them again.', 'warn'), 700);
      else if (sm && sm.sfMine && P.safety) setTimeout(() => toast(`${sm.short} runs on your safety circuit now: ${P.safety.layout(sm).short} with ES1${sm.sfGuard ? ' and the guard switch GS1' : ''}. Try it: press its E-stop${sm.sfGuard ? ' or open its guard door' : ''}, then RESET and START.`, 'ok'), 700);
      else if (pm && pm.kind === 'utility' && P.UTIL) setTimeout(() => toast(utilToast(pm), 'ok'), 700);
      else if (paneled === 'utilities') setTimeout(() => toast('UCP-1 is wired and tested, but it can only go in service with your product piping in service. Open Pipe it to fix the piping.', 'warn'), 700);
      else if (ofNew) setTimeout(() => toast('UCP-1 has a new card: TV-101\'s positioner goes on a 5069-OF4 analog output in slot 4, so UCP-1 holds the drink at 4 °C by itself (TIC-101). Your UCP-1 panel is out of service until you wire the positioner and test it again: Wire the machines, then UCP-1.', 'warn'), 700);
      else if (utilNew && um) setTimeout(() => toast('What you piped changed, so UCP-1\'s I/O list did too: it runs the integrator\'s program for the new list' + (outBy('plan').length ? ', and your own program for it is out of service (its terminal loads it again: Your own program)' : '') + '. Wire the machines shows what moved.', 'warn'), 700);
      else if (pm && pm.panel) setTimeout(() => toast(`${pm.short} runs on your control panel now: PS1 ${P.PANEL.fmtA(P.PANEL.PSU[pm.panel.psu].A)}, F2 ${P.PANEL.fmtA(pm.panel.f2)}, F3 ${P.PANEL.fmtA(pm.panel.f3)} and every field wire where you landed it. Its meter and prints follow your wiring.`, 'ok'), 700);
      else if (progsOut.length) setTimeout(() => toast(progsOutText() + (hsNote() ? ' ' + hsNote() : ''), 'warn'), 700);
      else if (hsNote()) setTimeout(() => toast(hsNote(), 'warn'), 700);
      else if (!save.facSeen) { save.facSeen = true; persist(); if (P.factoryUI && !save.factory) setTimeout(() => { if (!P.menuOpen) P.factoryUI.open('job'); }, 600); }
      else if (!save.factory) setTimeout(() => toast('Walk to the job board by the door and ' + (coarse ? 'tap Use' : 'press E') + ' to pick what this factory makes.'), 800);
      else if (!MACHINES.length) setTimeout(() => toast('Next, lay out your line: tap Plan the line, or use the job board by the door.'), 800);
      return;
    }
    if (!save.seen2) { save.seen2 = true; persist(); setTimeout(() => toast((PLANT === 'training' ? 'Several cells need work. Walk to a programming PC (desk with a monitor) and ' : 'Several machines need work. Walk to a programming laptop (on a stand by each control panel) and ') + (coarse ? 'tap Use' : 'press E') + ' to read the work orders.'), 800); } }
  if (!P.profiles) intro();
}
