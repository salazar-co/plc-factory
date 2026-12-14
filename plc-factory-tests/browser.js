#!/usr/bin/env node
// Opens the real game in a headless browser, visits every plant and checks that nothing throws an error.
// For each plant: free play, start the line from the central HMI, run it for 2 game minutes, then open a
// machine HMI, the cabinet (both its 24 V and 480 V views), the prints and the programming terminal. Ends with a shift in the packaging plant.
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
        for (let i = 0; i < 12000; i++) for (const m of M) { m.plc.setInputs(m.sim.inputs()); m.plc.setAnalog(m.sim.analog()); m.plc.scan(10); m.sim.applyOutputs(m.plc.O); m.sim.setAO(m.plc.AO); m.sim.step(0.01); }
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
