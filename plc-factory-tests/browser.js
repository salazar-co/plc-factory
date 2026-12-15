#!/usr/bin/env node
// Opens the real game in a headless browser, visits every plant and checks that nothing throws an error.
// For each plant: free play, start the line from the central HMI, run it for 2 game minutes, then open a
// machine HMI, the cabinet (its 24 V, Safety and 480 V views), the prints (with the safety sheet), the test timeline and live trend
// (a failing starter program), and the programming terminal; press the
// E-stop, pull it out and RESET; in the bakery and car parts plants, fill in and validate the safety setup jobs. Then your own factory
// (step 6): the job panel, the switchboard and compressor room, aiming at each, phone size, a reload. Then the player's technician
// (walk, stand, turn, the laptop pose at the terminal, a wave). Ends with a shift in the packaging plant.
// Screenshots go to $PLCF_SHOTS (default: plcf-shots in the temp folder). Exit code 0 = no page errors, 1 = errors, 2 = playwright is not installed.
//
// Needs playwright with chromium:  npm i playwright && npx playwright install chromium
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', 'plc-factory');
const THREE = path.join(__dirname, '..', 'plc-factory-android', 'three.min.js'); // the same r128 build the game loads from cdnjs
let chromium = null;
for (const p of ['playwright', '/opt/node-tools/node_modules/playwright']) { try { ({ chromium } = require(p)); break; } catch (e) { /* try the next place */ } }
if (!chromium) { console.log('browser: playwright is not installed (npm i playwright && npx playwright install chromium)'); process.exit(2); }
const OUT = process.env.PLCF_SHOTS || path.join(require('os').tmpdir(), 'plcf-shots');
// PLCF_ONLY=factory,shift runs only those parts (plant ids, factory, tech, shift); all of them when it is not set
const ONLY = (process.env.PLCF_ONLY || '').split(',').filter(Boolean), part = k => !ONLY.length || ONLY.includes(k);
fs.mkdirSync(OUT, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.md': 'text/plain' };

(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const c = await b.newContext({ viewport: { width: 1280, height: 800 } });
  const p = await c.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await c.route('**/*', r => {
    const u = new URL(r.request().url());
    if (u.host === 'app.local') { const f = path.join(ROOT, u.pathname === '/' ? 'index.html' : u.pathname); return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f), contentType: TYPES[path.extname(f)] || 'application/octet-stream' }) : r.fulfill({ status: 404, body: '' }); }
    if (u.href.includes('three.min.js')) return r.fulfill({ body: fs.readFileSync(THREE), contentType: 'text/javascript' });
    return r.abort();
  });
  const profile = async () => { if (await p.$('[data-go=new]')) { await p.click('[data-go=new]'); await p.fill('#m-name', 'Tester'); await p.click('#m-create'); await p.waitForTimeout(1500); } };
  const goPlant = async plant => { await p.evaluate(pl => PLCF.plant.set(pl), plant); await p.reload(); await p.waitForTimeout(1500); await profile(); };
  const step = async (label, fn) => { try { await fn(); } catch (e) { errs.push(label + ': ' + e.message); } };

  await p.goto('http://app.local/'); await p.evaluate(() => localStorage.clear()); await p.reload(); await p.waitForTimeout(1200);
  await profile();
  let fails = 0;
  for (const plant of ['training', 'packaging', 'bottling', 'bakery', 'water', 'carparts'].filter(part)) {
    const e0 = errs.length;
    await goPlant(plant);
    await p.click('[data-act=free]'); await p.waitForTimeout(1500);
    const info = await p.evaluate(() => ({ plant: PLCF.game.PLANT, ids: PLCF.game.MACHINES.map(m => m.id) }));
    let made = '';
    if (plant !== 'training') {
      await step('central HMI', async () => {
        await p.evaluate(() => PLCF.hmi.open(null)); await p.waitForTimeout(500);
        await p.evaluate(() => document.querySelector('#hm-lstart').click()); await p.waitForTimeout(800);
        await p.evaluate(() => PLCF.hmi.close());
      });
      // run the line for 2 game minutes (the page runs too slowly headless to wait for it in real time)
      made = await p.evaluate(() => {
        const M = PLCF.game.MACHINES;
        // through the wiring, the 480 V side and the safety circuit, as the game's own loop does
        const F = PLCF.faults;
        for (let i = 0; i < 12000; i++) for (const m of M) { m.plc.setInputs(F.elecIn(m, m.sim.inputs(), 0.01)); m.plc.setAnalog(PLCF.lx.ai(m.sim)); m.plc.scan(10); m.sim.applyOutputs(F.elecOut(m, m.plc.out(), 0.01)); m.sim.setAO(m.plc.AO); m.sim.step(0.01); }
        for (const m of M) m.sim.events.length = 0;
        const s = PLCF.game.LINE.stats; return 'made ' + s.made + ', good ' + s.good;
      });
      await p.waitForTimeout(800);
      await p.evaluate(() => PLCF.hmi.open(null)); await p.waitForTimeout(600);
      await p.screenshot({ path: path.join(OUT, plant + '-hmi.png') });
      await p.evaluate(() => PLCF.hmi.close());
    }
    const id = info.ids[0];
    await step('machine HMI', async () => { await p.evaluate(id => PLCF.hmi.open(PLCF.game.byId(id)), id); await p.waitForTimeout(500); await p.evaluate(() => PLCF.hmi.close()); });
    await step('cabinet', async () => { await p.evaluate(id => PLCF.cabinet.open(PLCF.game.byId(id)), id); await p.waitForTimeout(500); await p.screenshot({ path: path.join(OUT, plant + '-cabinet.png') }); await p.evaluate(() => PLCF.cabinet.close && PLCF.cabinet.close()); });
    await step('prints', async () => { await p.evaluate(id => PLCF.prints.open(PLCF.game.byId(id)), id); await p.waitForTimeout(500); await p.evaluate(() => PLCF.prints.close && PLCF.prints.close()); });
    // the 480 V side: the power view with a lead on the bus, an overload reset, and the power sheet at a branch
    await step('480 V', async () => {
      await p.evaluate(id => PLCF.cabinet.open(PLCF.game.byId(id), 'pw:1'), id); await p.waitForTimeout(400);
      await p.evaluate(() => { const t = document.querySelector('#cabview [data-tp="pw:F1.1"]'); if (t) t.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); const r = document.querySelector('#cabview [data-a^="olreset"]'); if (r) r.click(); });
      await p.waitForTimeout(400); await p.screenshot({ path: path.join(OUT, plant + '-power.png') });
      await p.evaluate(() => { const b = document.querySelector('#cabview [data-a="prints"]'); if (b) b.click(); }); await p.waitForTimeout(500);
      await p.evaluate(() => PLCF.prints.close && PLCF.prints.close());
    });
    // the safety side: the Safety tab with a lead on the E-stop, the prints' safety sheet, then E-stop, pull out, RESET
    await step('safety', async () => {
      await p.evaluate(id => PLCF.cabinet.open(PLCF.game.byId(id), 'sf:'), id); await p.waitForTimeout(400);
      const tab = await p.evaluate(() => { const t = document.querySelector('#cabview [data-tp="sf:ES1.12"]'); if (t) t.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); return !!t; });
      if (!tab) throw new Error('the Safety tab has no E-stop test points');
      await p.waitForTimeout(400); await p.screenshot({ path: path.join(OUT, plant + '-safety.png') });
      await p.evaluate(() => { const b = document.querySelector('#cabview [data-a="prints"]'); if (b) b.click(); }); await p.waitForTimeout(500);
      const sh4 = await p.evaluate(() => !!document.querySelector('#prints [data-sh="4"][aria-pressed="true"]') && !!document.querySelector('#prints [data-tp="sf:KS1.A1"]'));
      await p.evaluate(() => PLCF.prints.close());
      if (!sh4) throw new Error('the prints did not open at the safety sheet');
      const wait = ms => p.waitForTimeout(ms), st = () => p.evaluate(id => { const m = PLCF.game.byId(id), S = PLCF.safety.st(m); return [PLCF.safety.status(m).short, PLCF.hmi.state(m).t, 'last press ' + (S.lastPulse || 0).toFixed(2) + ' s', 'paused ' + !!PLCF.paused]; }, id);
      await p.evaluate(id => PLCF.game.press(id, 'estop', true), id); await wait(800);
      const down = await st();
      await p.evaluate(id => PLCF.game.press(id, 'estop', true), id); await wait(500);
      // hold RESET 1.5 s: the relay wants a press of 0.25 to 3 s of game time, and the game runs slowly headless
      await p.evaluate(id => PLCF.game.press(id, 'reset', true), id); await wait(1500); await p.evaluate(id => PLCF.game.press(id, 'reset', false), id);
      let up = null; for (let i = 0; i < 10; i++) { await wait(400); up = await st(); if (up[0] === 'OK') break; }
      if (down[0] !== 'E-STOP' || !/^(E-stop|PLC in PROG)$/.test(down[1]) || up[0] !== 'OK') throw new Error(`E-stop gave ${down.join('/')}, then pull out and RESET gave ${up.join('/')}`);
    });
    // the setup jobs: the sheet as found fails its validation, the answer passes and closes the work order
    for (const [mid, wo] of { bakery: [['d5', 'd5s'], ['d3', 'd3s']], carparts: [['a2', 'a2s']] }[plant] || []) await step('setup ' + wo, async () => {
      await p.evaluate(mid => PLCF.game.openTerm(PLCF.game.byId(mid)), mid); await p.waitForTimeout(800);
      await p.click(`[data-wo="${wo}"]`); await p.waitForTimeout(300);
      await p.click('#wo-test'); await p.waitForTimeout(300);
      const fail = await p.evaluate(() => !!document.querySelector('#wo-result .result.fail'));
      await p.click('#wo-ans'); await p.waitForTimeout(200); await p.click('#wo-ans'); await p.waitForTimeout(200);
      await p.click('#wo-test'); await p.waitForTimeout(300);
      await p.screenshot({ path: path.join(OUT, plant + '-' + wo + '.png') });
      const pass = await p.evaluate(() => !!document.querySelector('#wo-result .result.pass'));
      await p.evaluate(() => PLCF.game.closeTerm());
      if (!fail || !pass) throw new Error(`as found ${fail ? 'failed' : 'did not fail'}, the answer ${pass ? 'passed' : 'did not pass'}`);
    });
    // the test timeline: a failing starter program, its timeline at the failure, stepping, a tap, the ladder as it was;
    // then the live trend with three pens while the machine runs
    await step('timeline', async () => {
      const pick = await p.evaluate(() => { for (const m of PLCF.game.MACHINES) { if (m.kind === 'custom') continue; const w = m.wos.find(x => x.starter && !x.setup); if (w) return [m.id, w.id]; } return null; });
      if (!pick) throw new Error('no work order with a starting program');
      await p.evaluate(mid => PLCF.game.openTerm(PLCF.game.byId(mid)), pick[0]); await p.waitForTimeout(600);
      await p.click('.tab[data-tab=wo]'); await p.click(`[data-wo="${pick[1]}"]`); await p.waitForTimeout(200);
      await p.click('#wo-starter'); await p.waitForTimeout(200);
      await p.click('#wo-test'); await p.waitForTimeout(500);
      if (!(await p.$('#wo-result .result.fail #wo-timeline'))) throw new Error(`the starter of ${pick[1]} did not fail with a timeline button`);
      await p.click('#wo-timeline'); await p.waitForTimeout(600);
      const s0 = await p.evaluate(() => { const S = PLCF.trendUI.state(), r = S.T.trace.runs[S.T.run]; return { shown: !document.getElementById('pane-trends').hidden, cursor: S.T.cursor, fail: r.fail && r.fail.i, h: document.querySelector('#tr-tchart canvas').height }; });
      if (!s0.shown || s0.cursor !== s0.fail || !(s0.h > 100)) throw new Error('timeline did not open at the failure: ' + JSON.stringify(s0));
      await p.screenshot({ path: path.join(OUT, plant + '-timeline.png') });
      await p.click('[data-a="-10"]'); await p.click('[data-a="1"]'); await p.click('[data-a="in"]'); await p.waitForTimeout(200);
      const s1 = await p.evaluate(() => PLCF.trendUI.state().T.cursor);
      if (s1 !== Math.max(0, s0.cursor - 9)) throw new Error(`stepping went to scan ${s1}, not ${s0.cursor - 9}`);
      const bb = await (await p.$('#tr-tchart canvas')).boundingBox();
      await p.mouse.click(bb.x + bb.width * 0.55, bb.y + 40); await p.waitForTimeout(300);
      const s2 = await p.evaluate(() => ({ cursor: PLCF.trendUI.state().T.cursor, rungs: document.querySelectorAll('#tr-lad .rung').length, lit: document.querySelectorAll('#tr-lad .p').length, head: document.getElementById('tr-ladh').textContent }));
      if (s2.cursor === s1 || !s2.rungs || !/^Ladder at /.test(s2.head)) throw new Error('tap or ladder view: ' + JSON.stringify(s2));
      await p.click('[data-a="lad"]'); await p.waitForTimeout(600);
      await p.screenshot({ path: path.join(OUT, plant + '-timeline-ladder.png') });
      // live trend: three pens, the machine running for 5 s of scans (sampled the way the game loop does)
      await p.click('[data-tv="live"]'); await p.waitForTimeout(200);
      const ids = await p.evaluate(() => [...document.querySelectorAll('#tr-pick [data-pen]')].map(b => b.dataset.pen).filter(x => /^(O:0|I:0|T4|I:1)/.test(x)).slice(0, 3));
      for (const x of ids) await p.click(`#tr-pick [data-pen="${x}"]`);
      const live = await p.evaluate(mid => {
        const m = PLCF.game.byId(mid), F = PLCF.faults;
        for (let i = 0; i < 500; i++) { m.plc.setInputs(F.elecIn(m, m.sim.inputs(), 0.01)); if (m.sim.analog) m.plc.setAnalog(PLCF.lx.ai(m.sim)); m.plc.scan(10); PLCF.trendUI.sample(m); m.sim.applyOutputs(F.elecOut(m, m.plc.out(), 0.01)); if (m.sim.setAO) m.sim.setAO(m.plc.AO); m.sim.step(0.01); }
        PLCF.trendUI.tick(); const L = PLCF.trendUI.state().L; return { pens: L.pens.length, tot: L.tot, h: document.querySelector('#tr-lchart canvas').height };
      }, pick[0]);
      await p.waitForTimeout(300);
      await p.screenshot({ path: path.join(OUT, plant + '-live-trend.png') });
      for (const x of ids) await p.click(`#tr-pens [data-pen="${x}"]`);
      await p.evaluate(() => { document.querySelector('.tab[data-tab=wo]').click(); PLCF.game.closeTerm(); });
      if (live.pens !== ids.length || live.tot < 500 || !(live.h > 40)) throw new Error('live trend: ' + JSON.stringify(live));
    });
    await step('terminal', async () => { await p.evaluate(id => PLCF.game.openTerm(PLCF.game.byId(id)), id); await p.waitForTimeout(800); await p.screenshot({ path: path.join(OUT, plant + '-terminal.png') }); await p.evaluate(() => PLCF.game.closeTerm()); });
    await p.evaluate(() => PLCF.game.setMode('orbit')); await p.waitForTimeout(800);
    await p.screenshot({ path: path.join(OUT, plant + '-3d.png') });
    const ok = info.plant === plant && errs.length === e0;
    if (!ok) fails++;
    console.log(`${ok ? 'ok  ' : 'FAIL'}  browser  ${plant.padEnd(10)} ${info.ids.length} machines${made ? ', ' + made : ''}${errs.length > e0 ? '  ERRORS: ' + errs.slice(e0).join(' | ') : ''}`);
  }
  // your own factory (step 6): the empty hall, the job, the switchboard and the compressor room
  if (part('factory')) {
    const e0 = errs.length, notes = [];
    await goPlant('factory');
    const shiftOff = await p.evaluate(() => !!document.querySelector('[data-act=shift]') && document.querySelector('[data-act=shift]').disabled);
    await p.click('[data-act=free]'); await p.waitForTimeout(1600);
    const first = await p.evaluate(() => ({ plant: PLCF.game.PLANT, n: PLCF.game.MACHINES.length, view: PLCF.factoryUI.view() }));
    await p.screenshot({ path: path.join(OUT, 'factory-job.png') });
    await step('factory job', async () => {
      await p.fill('#fc-name', 'Test Bottlers');
      await p.click('label.fc-card:has(input[name=fc-size][value="1000"])'); await p.click('label.fc-card:has(input[name=fc-rate][value="720"])');
      await p.click('#fc-save'); await p.waitForTimeout(500);
    });
    const job = await p.evaluate(() => PLCF.game.save.factory || null);
    const hud = await p.evaluate(() => document.querySelector('#ro-name').textContent + ' | ' + document.querySelector('#ro').textContent);
    // what the crosshair lands on, standing in front of each thing you can use
    const aim = async (x, z, yaw, pitch) => { await p.evaluate(([x, z, yaw, pitch]) => { PLCF.game.setMode('walk'); Object.assign(PLCF.game.scene.player, { x, z, yaw, pitch }); }, [x, z, yaw, pitch]); await p.waitForTimeout(900);
      return p.evaluate(() => { const f = PLCF.game.scene.focus; return f ? f.userData.action : null; }); };
    const H = await p.evaluate(() => PLCF.FACTORY.HALL);
    const aims = { jobboard: await aim(H.board.x, H.board.z + 1.6, 0, -0.1), msb: await aim((H.msb.x0 + H.msb.x1) / 2 - 0.9, H.z0 + 2.2, 0, -0.1),
      compressor: await aim((H.comp.door[0] + H.comp.door[1]) / 2, H.comp.z1 + 1.8, 0, -0.1) };
    await aim(H.spawn.x, H.spawn.z, H.spawn.yaw, -0.1); await p.screenshot({ path: path.join(OUT, 'factory-walk.png') });
    await step('factory panels', async () => {
      await p.evaluate(() => PLCF.game.press('factory', 'msb', true)); await p.waitForTimeout(800);
      const m = await p.evaluate(() => (document.querySelector('#fc-meter') || {}).textContent || '');
      if (!/V A-B\s*4[78]\d\.\d/.test(m)) notes.push('meter: ' + m.slice(0, 60));
      await p.screenshot({ path: path.join(OUT, 'factory-msb.png') });
      await p.keyboard.press('Escape'); await p.waitForTimeout(200);
      if (await p.evaluate(() => PLCF.factoryUI.isOpen())) notes.push('Escape did not close the switchboard');
      await p.evaluate(() => PLCF.game.press('factory', 'compressor', true)); await p.waitForTimeout(400);
      await p.screenshot({ path: path.join(OUT, 'factory-air.png') });
      await p.evaluate(() => PLCF.factoryUI.close());
      await p.evaluate(() => { PLCF.game.setMode('orbit'); PLCF.game.scene.stepCell(1); }); await p.waitForTimeout(1500);
      await p.screenshot({ path: path.join(OUT, 'factory-3d.png') });
      await p.evaluate(() => PLCF.game.openTerm(null)); await p.waitForTimeout(200);
      if (await p.evaluate(() => document.body.classList.contains('term'))) notes.push('a terminal opened with no machines');
      await p.evaluate(() => PLCF.game.setMode('walk'));
    });
    // phone size
    await step('factory phone', async () => {
      await p.setViewportSize({ width: 915, height: 412 }); await p.waitForTimeout(600);
      await p.screenshot({ path: path.join(OUT, 'factory-phone.png') });
      await p.evaluate(() => PLCF.factoryUI.open('job')); await p.waitForTimeout(400);
      await p.screenshot({ path: path.join(OUT, 'factory-phone-job.png') });
      await p.evaluate(() => PLCF.factoryUI.close());
      await p.setViewportSize({ width: 1280, height: 800 }); await p.waitForTimeout(300);
    });
    // a reload keeps the job; the job panel only opens by itself on the first visit; clearing the job works
    await p.reload(); await p.waitForTimeout(1500); await p.click('[data-act=free]'); await p.waitForTimeout(1200);
    const again = await p.evaluate(() => ({ name: (PLCF.game.save.factory || {}).name, view: PLCF.factoryUI.view() }));
    await step('factory clear', async () => {
      await p.evaluate(() => PLCF.factoryUI.open('job')); await p.waitForTimeout(300);
      await p.click('#fc-clear'); await p.click('#fc-clear'); await p.waitForTimeout(300);
    });
    const cleared = await p.evaluate(() => !PLCF.game.save.factory && !PLCF.factoryUI.isOpen());
    if (!shiftOff) notes.push('Start a shift is not disabled');
    if (first.view !== 'job') notes.push('the job panel did not open on the first visit');
    if (!job || job.name !== 'Test Bottlers' || job.size !== '1000' || job.rate !== 720) notes.push('job not saved: ' + JSON.stringify(job));
    if (!/Test Bottlers/.test(hud) || !/1\.25 s per bottle/.test(hud)) notes.push('HUD: ' + hud);
    for (const [k, v] of Object.entries(aims)) if (v !== k) notes.push(`aiming at the ${k} gives ${v}`);
    if (again.name !== 'Test Bottlers' || again.view) notes.push('after a reload: ' + JSON.stringify(again));
    if (!cleared) notes.push('the job did not clear');
    const ok = first.plant === 'factory' && first.n === 0 && !notes.length && errs.length === e0;
    if (!ok) fails++;
    console.log(`${ok ? 'ok  ' : 'FAIL'}  browser  factory    empty hall, job ${job ? job.rate + ' a shift' : 'not saved'}, aims ${Object.values(aims).join('/')}${notes.length ? '  ' + notes.join('; ') : ''}${errs.length > e0 ? '  ERRORS: ' + errs.slice(e0).join(' | ') : ''}`);
  }
  // the player's technician (technician.js): walks the way he moves, stands, looks at his laptop at the terminal, waves at a closed WO
  if (part('tech')) {
    const e0 = errs.length, notes = [];
    const state = () => p.evaluate(() => {
      const S = PLCF.game.scene, T = S.tech, TH = window.THREE, q = new TH.Quaternion();
      const fwd = new TH.Vector3(0, 0, 1).applyQuaternion(T.man.root.getWorldQuaternion(q)); // he is modelled facing +z
      const head = T.man.root.getObjectByName('Head').getWorldPosition(new TH.Vector3());
      return { mode: T.mode, cycle: T.cycle, visible: T.g.visible, fx: fwd.x, fz: fwd.z, headY: head.y, x: S.player.x, z: S.player.z };
    });
    // the empty factory hall has room to walk about
    await goPlant('factory');
    await p.click('[data-act=free]'); await p.waitForTimeout(1500);
    await p.evaluate(() => { if (PLCF.factoryUI.isOpen()) PLCF.factoryUI.close(); const S = PLCF.game.scene; PLCF.game.setMode('walk'); S.setThird(true); Object.assign(S.player, { x: 4, z: 18, yaw: 0, pitch: -0.12 }); });
    await p.evaluate(() => { PLCF.game.scene.keys.f = 1; }); await p.waitForTimeout(1200);
    const walking = await state();
    await p.screenshot({ path: path.join(OUT, 'tech-walk.png') });
    await p.evaluate(() => { PLCF.game.scene.keys.f = 0; }); await p.waitForTimeout(900);
    const standing = await state();
    // a side-step to the right: he turns to face the way he goes
    await p.evaluate(() => { PLCF.game.scene.keys.r = 1; }); await p.waitForTimeout(900);
    const right = await state(); await p.evaluate(() => { PLCF.game.scene.keys.r = 0; }); await p.waitForTimeout(300);
    // at the terminal (side by side, so the 3D view still shows) he looks at his laptop; a closed WO gets a wave
    let busy = null, waving = null;
    await goPlant('training'); await p.click('[data-act=free]'); await p.waitForTimeout(1500);
    await p.evaluate(() => { PLCF.game.setMode('walk'); PLCF.game.scene.setThird(true); });
    await step('tech at the terminal', async () => {
      await p.evaluate(() => document.querySelector('#open-term').click()); await p.waitForTimeout(300);
      await p.evaluate(() => { if (!document.body.classList.contains('dock')) document.querySelector('#term-dock').click(); }); await p.waitForTimeout(900);
      busy = await state();
      await p.screenshot({ path: path.join(OUT, 'tech-terminal.png') });
      await p.evaluate(() => PLCF.game.scene.cheer()); await p.waitForTimeout(600);
      waving = await state();
      await p.evaluate(() => { if (document.body.classList.contains('dock')) document.querySelector('#term-dock').click(); document.querySelector('#term-close').click(); }); await p.waitForTimeout(300);
    });
    // first person: he is not drawn
    await p.evaluate(() => PLCF.game.scene.setThird(false)); await p.waitForTimeout(400);
    const first = await state();
    await p.evaluate(() => PLCF.game.scene.setThird(true));
    const facing = (s, x, z) => s.fx * x + s.fz * z > 0.9;
    if (walking.mode !== 'walk' || !(walking.cycle > 0.2)) notes.push('walking: ' + walking.mode + ', cycle ' + walking.cycle.toFixed(2));
    if (!facing(walking, 0, -1)) notes.push(`walking toward -z he faces ${walking.fx.toFixed(2)}, ${walking.fz.toFixed(2)}`);
    if (!(walking.z < 17.5)) notes.push('he did not move: z ' + walking.z.toFixed(2));
    if (standing.mode !== 'idle') notes.push('standing: ' + standing.mode);
    if (!facing(right, 1, 0)) notes.push(`stepping right (+x) he faces ${right.fx.toFixed(2)}, ${right.fz.toFixed(2)}`);
    if (!(standing.headY > 1.55 && standing.headY < 1.8)) notes.push('head height ' + standing.headY.toFixed(2));
    if (!busy || busy.mode !== 'troubleshoot') notes.push('at the terminal: ' + (busy && busy.mode));
    if (!waving || waving.mode !== 'wave') notes.push('after a closed WO: ' + (waving && waving.mode));
    if (first.visible) notes.push('he still shows in first person');
    const ok = !notes.length && errs.length === e0;
    if (!ok) fails++;
    console.log(`${ok ? 'ok  ' : 'FAIL'}  browser  tech       walks (${walking.mode}), stands (${standing.mode}), terminal (${busy && busy.mode}), WO closed (${waving && waving.mode})${notes.length ? '  ' + notes.join('; ') : ''}${errs.length > e0 ? '  ERRORS: ' + errs.slice(e0).join(' | ') : ''}`);
  }
  // a maintenance shift
  if (part('shift')) {
    const e0 = errs.length;
    await goPlant('packaging');
    await step('shift', async () => {
      await p.click('[data-act=shift]'); await p.waitForTimeout(3000);
      if (!(await p.evaluate(() => PLCF.shift.started))) await p.evaluate(() => PLCF.shiftUI.start());
      await p.waitForTimeout(1000);
    });
    const calls = await p.evaluate(() => PLCF.shift && PLCF.shift.calls ? PLCF.shift.calls.length : 0);
    const ok = calls > 0 && errs.length === e0;
    if (!ok) fails++;
    console.log(`${ok ? 'ok  ' : 'FAIL'}  browser  shift      ${calls} breakdown calls planned${errs.length > e0 ? '  ERRORS: ' + errs.slice(e0).join(' | ') : ''}`);
  }
  await b.close();
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('browser: ' + e.message); process.exit(1); });
