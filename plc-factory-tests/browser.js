#!/usr/bin/env node
// Opens the real game in a headless browser, visits every plant and checks that nothing throws an error.
// For each plant: free play, start the line from the central HMI, run it for 2 game minutes, then open a
// machine HMI, the cabinet (its 24 V, Safety and 480 V views), the prints (with the safety sheet), the test timeline and live trend
// (a failing starter program), and the programming terminal; press the
// E-stop, pull it out and RESET; in the bakery and car parts plants, fill in and validate the safety setup jobs. Ends with a shift in the packaging plant.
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
  for (const plant of ['training', 'packaging', 'bottling', 'bakery', 'water', 'carparts']) {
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
  // a maintenance shift
  {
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
