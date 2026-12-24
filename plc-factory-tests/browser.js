#!/usr/bin/env node
// Opens the real game in a headless browser, visits every plant and checks that nothing throws an error.
// For each plant: free play, start the line from the central HMI, run it for 2 game minutes, then open a
// machine HMI, the cabinet (its 24 V, Safety and 480 V views), the prints (with the safety sheet), the test timeline and live trend
// (a failing starter program), and the programming terminal; press the
// E-stop, pull it out and RESET; in the bakery and car parts plants, fill in and validate the safety setup jobs. The ready-made plants'
// own switchboards, compressor rooms and UCP-1 (part 'site'; PLCF_SITE=bottling,packaging for some of them). Then your own factory
// (step 6): the job panel, the switchboard and compressor room, aiming at each, phone size, a reload; the layout planner (plan,
// drag, keys, a route, the 3D look, Build it, the line in the hall from the central HMI, a changed plan, clearing); the machine builder
// (build the filler from parts, a failed test and its replay, a passed one, Install it, the line runs with it, take it off); the product
// piping (the suggested system, the P&ID, the 3D look, phone size and a pinch, the water test, Put it in service, the line runs on it,
// a hand valve shut in the hall starves the filler, the Hand-Off-Auto switch, out of service again); the compressed air (the suggested
// system, a filter moved on its drop, the P&ID, the 3D look, phone size and a pinch, the air test and its charts, Put it in service, the
// line runs on it, a ball valve shut in the hall starves a machine, the compressor switched off, the air panel, out of service); the safety
// circuits (the guard doors in the hall, "Make it safe": a failed and a passed bench test, in service with a SensaGuard, its prints and
// Safety tab, out of service); your Ethernet network ("Network it", the test, in service, a cable pulled at a panel and at NC-1,
// the HMIs, the prints, out of service); UCP-1, your utilities panel (Wire the machines offers it once the piping is in service,
// the integrator's drawing and its test, in service, by MSB-1 in the hall with its HUD rows, its HMI with a trip and RESET, its
// panel, prints and terminal, the central HMI without it, out of service); your own program (a capper built and installed: "Your
// own program" first in its terminal, a blank project, the starter rungs and their timeline, the answer in service, the HUD row,
// a reload, back to the maker's program and your last program loaded again); TIC-101, UCP-1's drink temperature loop (the
// OF4 in the planner, the start-up engineer's loop lets the drink go warm, the faceplate, QA's work order failing then
// passing with its timeline, the PID's Action row, the live trend, the OF4 in the panel and on the prints). Then the player's technician
// (walk, stand, turn, the laptop pose at the terminal, a wave). Ends with a shift in each ready-made plant.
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
// PLCF_ONLY=factory,shift runs only those parts (plant ids, site, panel3d (PLCF_3D=training for some plants), factory, plan, build, heads, pipe, air, sump, panel, power, safe, net, util, own, tic, net5c, vfd5d, link, link6b, accept, mono, accum, checkw, shift7a (with shift7b, shift7c), skills, tech, shift); all of them when it is not set
const ONLY = (process.env.PLCF_ONLY || '').split(',').filter(Boolean), part = k => !ONLY.length || ONLY.includes(k);
fs.mkdirSync(OUT, { recursive: true });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.md': 'text/plain' };

(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const c = await b.newContext({ viewport: { width: 1280, height: 800 } });
  const p = await c.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message + (e.stack && e.stack.split('\n')[1] ? ' (' + e.stack.split('\n')[1].trim().replace(/^at /, '').replace(/https?:\/\/[^/]+\//, '') + ')' : '')));
  await c.route('**/*', r => {
    const u = new URL(r.request().url());
    if (u.host === 'app.local') { const f = path.join(ROOT, u.pathname === '/' ? 'index.html' : u.pathname); return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f), contentType: TYPES[path.extname(f)] || 'application/octet-stream' }) : r.fulfill({ status: 404, body: '' }); }
    if (u.href.includes('three.min.js')) return r.fulfill({ body: fs.readFileSync(THREE), contentType: 'text/javascript' });
    return r.abort();
  });
  const profile = async () => { if (await p.$('[data-go=new]')) { await p.click('[data-go=new]'); await p.fill('#m-name', 'Tester'); await p.click('#m-create'); await p.waitForTimeout(1500); } };
  const goPlant = async plant => { await p.evaluate(pl => PLCF.plant.set(pl), plant); await p.reload(); await p.waitForTimeout(1500); await profile(); };
  const step = async (label, fn) => { try { await fn(); } catch (e) { errs.push(label + ': ' + e.message); } };
  // The central HMI's Start line presses each machine's START in turn on timers (hmi.js lineCmd), and the page runs timers
  // between frames. Headless, a frame takes about 0.4 s, so the presses come late, and a part that then runs the machines
  // by hand holds the page: a press still waiting comes after it. So click Start line and wait for every machine's press.
  const lineStart = async () => {
    await p.evaluate(() => {
      const g = PLCF.game, op = g.press; window.__lsN = 0; window.__lsOp = op;
      g.press = function (id, a, down) { if (a === 'start' && down) window.__lsN++; return op.apply(this, arguments); };
      document.querySelector('#hm-lstart').click();
    });
    for (let k = 0; k < 40; k++) { await p.waitForTimeout(150); if (await p.evaluate(() => window.__lsN >= PLCF.game.MACHINES.filter(m => m.kind !== 'utility').length)) break; }
    await p.evaluate(() => { PLCF.game.press = window.__lsOp; });
    await p.waitForTimeout(300);
  };

  // Every machine's panel in 3D (panel3d.js): each test point of its circuit is on the plate and far enough from the next one
  // to touch, and every wire of the circuit is drawn. Throws with what is wrong.
  let n3d = [0, 0];
  const check3d = async where => {
    const r = await p.evaluate(async () => {
      const bad = []; let nw = 0, np = 0; const wait = ms => new Promise(f => setTimeout(f, ms));
      for (const m of PLCF.game.MACHINES) {
        PLCF.cabinet.open(m); await wait(30); if (!PLCF.cabinet.in3d()) { bad.push(m.id + ': not in 3D'); PLCF.cabinet.close(); continue; }
        const q = PLCF.panel3d.probe(), N = PLCF.wiring.net(m), has = new Set(q.points.map(x => x.node)), ids = new Set(q.wires.map(w => w.id)); np += has.size; nw += q.wires.length;
        for (const k in N.nodes) if (N.nodes[k].where === 'panel' && !has.has(k)) bad.push(m.id + ': no point ' + k);
        for (const e of N.els) if (/^(wire|cable)$/.test(e.kind) && !ids.has(e.id)) bad.push(m.id + ': no wire ' + e.id);
        if (q.wires.some(w => w.bad)) bad.push(m.id + ': a broken wire path');
        for (const a of q.points) { if (a.cx < -57 || a.cx > 57 || a.cy < -38 || a.cy > 40) bad.push(m.id + ': off the plate ' + a.node); for (const b of q.points) if (a.node < b.node && !a.end && !b.end && Math.hypot(a.cx - b.cx, a.cy - b.cy) < 0.9) bad.push(m.id + ': too close ' + a.node + ' ' + b.node); }
        const ch = Object.keys(m.io).filter(a => /^[IO]:1\.\d+$/.test(a)).length, hot = q.hot.filter(o => /^(ana|aout):/.test(o.id)).length; if (ch !== hot) bad.push(m.id + ': ' + hot + ' of ' + ch + ' analog channels');
        PLCF.cabinet.close();
        // the 480 V side: every point of its circuit, the wires you can clamp in every branch, each phase
        const PN = PLCF.power.net(m); if (!PN.B.length) continue;
        PLCF.cabinet.open(m, 'pw:1'); await wait(30); const w = PLCF.panel3d.probe(); if (!PLCF.cabinet.in3d() || w.side !== 'pw') { bad.push(m.id + ': 480 V not in 3D'); PLCF.cabinet.close(); continue; }
        const ph = new Set(w.points.map(x => x.node)); nw += w.wires.length; if (w.wires.some(x => x.bad)) bad.push(m.id + ': a broken 480 V wire path');
        for (const k in PN.nodes) if (!PN.nodes[k].hidden && !ph.has(k)) bad.push(m.id + ': no 480 V point ' + k);
        for (const b of PN.B) for (const q of [1, 2, 3]) if (!w.wires.some(x => x.id === `cab:${b.n}.${q}`)) bad.push(`${m.id}: no wire cab:${b.n}.${q}`);
        for (const x of w.wires) if (/^(cab|f):/.test(x.id) && PLCF.power.measure(m, x.node, '0V', 'A').clamp !== true) bad.push(m.id + ': cannot clamp ' + x.id);
        for (const a of w.points) for (const b of w.points) if (a.node < b.node && Math.hypot(a.cx - b.cx, a.cy - b.cy) < 1.2) bad.push(m.id + ': too close ' + a.node + ' ' + b.node);
        PLCF.cabinet.close();
      }
      return { bad, nw, np, n: PLCF.game.MACHINES.length };
    });
    n3d[0] += r.n; n3d[1] += r.nw; if (r.bad.length) throw new Error(where + ' panels in 3D: ' + r.bad.slice(0, 6).join('; ') + (r.bad.length > 6 ? ` and ${r.bad.length - 6} more` : ''));
  };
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
        await lineStart();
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
      await p.evaluate(() => PLCF.cabinet.set3d(false)); // the flat drawing (the 3D one is checked in part 'panel3d')
      await p.evaluate(id => PLCF.cabinet.open(PLCF.game.byId(id), 'pw:1'), id); await p.waitForTimeout(400);
      await p.evaluate(() => { const t = document.querySelector('#cabview [data-tp="pw:F1.1"]'); if (t) t.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); const r = document.querySelector('#cabview [data-a^="olreset"]'); if (r) r.click(); });
      await p.waitForTimeout(400); await p.screenshot({ path: path.join(OUT, plant + '-power.png') }); await p.evaluate(() => PLCF.cabinet.set3d(true));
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
  // A ready-made plant's own switchboard and compressed air (site.js): walking up to everything, MSB-1's feeder lockout, the
  // prints, the compressor's disconnect, a valve, UCP-1's screens, terminal and test
  if (part('site')) for (const plant of ['bottling', 'packaging', 'carparts', 'bakery', 'water']) {
    if (process.env.PLCF_SITE && !process.env.PLCF_SITE.split(',').includes(plant)) continue;
    const e0 = errs.length, notes = [], pre = 'site-' + plant + '-';
    await goPlant(plant);
    await p.click('[data-act=free]'); await p.waitForTimeout(1500);
    await step('reach', async () => {
      const r = await p.evaluate(() => {
        const s = PLCF.game.scene, S = 0.25, key = (i, k) => i + ',' + k, seen = new Set(), q = [];
        const free = (x, z) => !s.collides(x, z);
        const st = [Math.round(s.player.x / S), Math.round(s.player.z / S)]; q.push(st); seen.add(key(...st));
        while (q.length) { const [i, k] = q.pop(); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = [i + a, k + b], id = key(...n); if (seen.has(id) || Math.abs(n[0]) > 200 || Math.abs(n[1]) > 200 || !free(n[0] * S, n[1] * S)) continue; seen.add(id); q.push(n); } }
        const pts = [...seen].map(t => t.split(',').map(v => v * S)), far = [];
        s.scene.updateMatrixWorld(true);
        s.scene.traverse(o => { const u = o.userData; if (!u || !u.action || !(u.machine === 'factory' || u.machine === PLCF.SITE.cur.ucp)) return; const v = o.getWorldPosition(o.position.clone()); let d = 99; for (const [x, z] of pts) d = Math.min(d, Math.hypot(x - v.x, z - v.z, 1.62 - v.y)); if (d > 2.5) far.push(u.action + ' ' + d.toFixed(1)); });
        return { n: seen.size, far };
      });
      notes.push(r.n + ' spots to stand'); if (r.n < 2000 || r.far.length) throw new Error('out of reach: ' + JSON.stringify(r));
    });
    await step('pipes', async () => { // the header and drops pass clear of the machines
      const r = await p.evaluate(() => {
        const g = PLCF.game, runs = g.LINE.air.g.runs, bad = new Set(); g.scene.scene.updateMatrixWorld(true);
        for (const v of g.scene.views) {
          if (!v || !v.g || !v.m || v.m.kind !== 'station') continue;
          v.g.traverse(o => { if (!o.isMesh || !o.visible || !o.geometry || o.material.opacity === 0) return; const b = new THREE.Box3().setFromObject(o);
            for (const id in runs) { const q = runs[id].pts; for (let i = 1; i < q.length; i++) { const s = new THREE.Box3(new THREE.Vector3(Math.min(q[i - 1][0], q[i][0]) - 0.03, Math.min(q[i - 1][1], q[i][1]) - 0.03 + (i === q.length - 1 ? 0.25 : 0), Math.min(q[i - 1][2], q[i][2]) - 0.03), new THREE.Vector3(Math.max(q[i - 1][0], q[i][0]) + 0.03, Math.max(q[i - 1][1], q[i][1]) + 0.03, Math.max(q[i - 1][2], q[i][2]) + 0.03)); if (s.intersectsBox(b)) bad.add(`${id} ${v.m.st} y ${b.min.y.toFixed(2)}-${b.max.y.toFixed(2)}`); } } });
          bad.n = (bad.n || 0) + 1;
        }
        return { n: bad.n || 0, bad: [...bad] };
      });
      if (r.n < 6 || r.bad.length) throw new Error('air pipes through a machine: ' + JSON.stringify(r));
    });
    await step('MSB-1', async () => {
      await p.evaluate(() => PLCF.game.press('factory', 'msb', true)); await p.waitForTimeout(700);
      await p.screenshot({ path: path.join(OUT, pre + 'msb.png') });
      await p.click('[data-fd="1:off"]'); await p.waitForTimeout(150); await p.click('[data-fd="1:lock"]'); await p.waitForTimeout(150);
      await p.evaluate(() => document.querySelector('.fc-feed').scrollIntoView()); await p.waitForTimeout(150); await p.screenshot({ path: path.join(OUT, pre + 'feeders.png') });
      const r = await p.evaluate(() => { const g = PLCF.game, m = g.MACHINES[0], t = document.querySelector('#fac').textContent; PLCF.factoryUI.close(); PLCF.shiftUI.loto(m); const lt = document.querySelector('#inspect').textContent; PLCF.shiftUI.close(); return { st: PLCF.hmi.state(m).t, who: /locked by Tester/.test(t), rows: document.querySelectorAll('.fc-feed tbody tr').length, lt: /MSB-1 F1/.test(lt) && /Turn OFF/.test(lt), v: PLCF.power.measure(m, 'pw:L1', 'pw:L2', 'VAC').value }; });
      if (r.st !== 'Locked out' || !r.who || !r.lt || r.v > 1) throw new Error('lockout at the feeder: ' + JSON.stringify(r));
      await p.evaluate(() => PLCF.game.press('factory', 'msb', true)); await p.click('[data-fd="1:unlock"]'); await p.click('[data-fd="1:on"]'); await p.evaluate(() => PLCF.factoryUI.close());
      const pr = await p.evaluate(() => { PLCF.prints.open(PLCF.game.MACHINES[0]); const b = document.querySelector('#prints [data-sh="1"]'); if (b) b.click(); const t = document.querySelector('#prints').textContent; PLCF.prints.close(); return /FROM MSB-1 F1 \(\d+ A\)/.test(t); });
      if (!pr) throw new Error('the prints don\'t name the feeder');
    });
    await step('compressors', async () => {
      const r = await p.evaluate(() => {
        const g = PLCF.game, q = a => document.querySelector(a); g.press('factory', 'cd:C-1', true); const open = !q('#inspect').hidden && /C-1 disconnect/.test(q('#inspect').textContent);
        q('[data-loto=off]').click(); q('[data-loto=lock]').click(); g.press('factory', 'cm:C-1', true); const tried = PLCF.UTIL.lotoPt(g.byId(PLCF.SITE.cur.ucp), 'C-1').tried;
        q('[data-loto=unlock]').click(); q('[data-loto=on]').click(); PLCF.shiftUI.close(); g.press('factory', 'ci:C-2', true); const look = /Discharge temperature/.test(q('#inspect').textContent); PLCF.shiftUI.close();
        const A = g.LINE.air, us = A.users[A.users.length - 1].u.id, hv = 'av:' + A.sys.runs.find(x => x.id === A.net.drops[us].run).parts.find(x => x.kind === 'ball').id;
        g.press('factory', hv, true); const cut = A.cutOff().map(u => u.id).join() === us; g.press('factory', hv, true); g.press('factory', 'ai:' + us, true); g.press('factory', 'compressor', true);
        const live = /R-1 receiver/.test(q('#fac').textContent) && !q('#fc-airplan'); return { open, tried, look, cut, live };
      });
      await p.waitForTimeout(300); await p.screenshot({ path: path.join(OUT, pre + 'air.png') }); await p.evaluate(() => PLCF.factoryUI.close());
      if (!r.open || !r.tried || !r.look || !r.cut || !r.live) throw new Error('the compressor room: ' + JSON.stringify(r));
    });
    await step('UCP-1', async () => {
      await p.evaluate(() => { const g = PLCF.game, u = g.byId(PLCF.SITE.cur.ucp), F = PLCF.faults, A = g.LINE.air; A.compMode('C-1', 'off'); A.compMode('C-2', 'off'); A.pl.p = 5; for (let i = 0; i < 800; i++) { A.step(0.01, g.LINE); u.plc.setInputs(F.elecIn(u, u.sim.inputs(), 0.01)); u.plc.setAnalog(PLCF.lx.ai(u.sim)); u.plc.scan(10); u.sim.applyOutputs(F.elecOut(u, u.plc.out(), 0.01)); u.sim.step(0.01); } PLCF.hmi.open(u); });
      await p.waitForTimeout(500); await p.screenshot({ path: path.join(OUT, pre + 'ucp-hmi.png') });
      const h = await p.evaluate(() => { const t = document.querySelector('#hmi').textContent; PLCF.hmi.open(null); return { low: /Low air/.test(t), beacon: PLCF.game.byId(PLCF.SITE.cur.ucp).sim.out[0] }; });
      await p.waitForTimeout(500); await p.screenshot({ path: path.join(OUT, pre + 'central.png') });
      const tile = await p.evaluate(() => { const t = !!document.querySelector('[data-mach=' + PLCF.SITE.cur.ucp + ']'); PLCF.hmi.close(); const A = PLCF.game.LINE.air; A.compMode('C-1', 'auto'); A.compMode('C-2', 'auto'); return t; });
      if (!h.low || !h.beacon || !tile) throw new Error('its alarm: ' + JSON.stringify([h, tile]));
      await p.evaluate(() => PLCF.cabinet.open(PLCF.game.byId(PLCF.SITE.cur.ucp))); await p.waitForTimeout(500); await p.screenshot({ path: path.join(OUT, pre + 'ucp-cabinet.png') }); await p.evaluate(() => PLCF.cabinet.close());
      await p.evaluate(() => PLCF.prints.open(PLCF.game.byId(PLCF.SITE.cur.ucp))); await p.waitForTimeout(400); await p.screenshot({ path: path.join(OUT, pre + 'ucp-prints.png') }); await p.evaluate(() => PLCF.prints.close());
      await p.evaluate(() => PLCF.game.openTerm(PLCF.game.byId(PLCF.SITE.cur.ucp))); await p.waitForTimeout(500); await p.click('.tab[data-tab=wo]'); await p.click('#wo-test'); await p.waitForTimeout(500);
      const ok = await p.evaluate(() => !!document.querySelector('#wo-result .result.pass')); await p.screenshot({ path: path.join(OUT, pre + 'ucp-wo.png') }); await p.click('.tab[data-tab=ladder]'); await p.waitForTimeout(300); await p.screenshot({ path: path.join(OUT, pre + 'ucp-ladder.png') }); await p.evaluate(() => PLCF.game.closeTerm());
      if (!ok) throw new Error('its work order did not pass');
    });
    await step('phone', async () => {
      await p.setViewportSize({ width: 390, height: 800 }); await p.evaluate(() => PLCF.game.press('factory', 'msb', true)); await p.waitForTimeout(400);
      const w = await p.evaluate(() => { const b = document.querySelector('.fc-body'); document.querySelector('.fc-feed').scrollIntoView(); return b.scrollWidth - b.clientWidth; });
      await p.screenshot({ path: path.join(OUT, pre + 'phone.png') }); await p.evaluate(() => PLCF.factoryUI.close()); await p.setViewportSize({ width: 1280, height: 800 });
      if (w > 2) throw new Error('MSB-1 is ' + w + ' px too wide on a phone');
    });
    const ok = errs.length === e0; if (!ok) fails++;
    console.log(`${ok ? 'ok  ' : 'FAIL'}  browser  ${'site'.padEnd(10)} ${plant}: MSB-1, UCP-1, the compressor room and the air, ${notes.join(', ')}${ok ? '' : '  ERRORS: ' + errs.slice(e0).join(' | ')}`);
  }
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
  // your factory, Part 1 (factoryplan.js): plan a line, drag, keys, a route, the 3D look, Build it; the line stands in the hall,
  // has the right walls to walk into, starts from the central HMI and runs; a changed plan shows as ghosts; clearing the job
  if (part('plan')) {
    const e0 = errs.length, notes = [];
    await goPlant('factory');
    await p.click('[data-act=free]'); await p.waitForTimeout(1500);
    await p.evaluate(() => { if (!PLCF.factoryUI.isOpen() && !PLCF.game.save.factory) PLCF.factoryUI.open('job'); });
    if (await p.evaluate(() => PLCF.factoryUI.isOpen())) { await p.click('#fc-save'); await p.waitForTimeout(400); }
    await p.click('#plan-line'); await p.waitForTimeout(500);
    const S = () => p.evaluate(() => { const s = PLCF.factoryPlan.state(); return { L: JSON.parse(JSON.stringify(s.layout)), ok: s.v.ok, sel: s.sel, open: PLCF.factoryPlan.isOpen(), fail: s.v.checks.filter(c => !c.ok).map(c => c.id) }; });
    const s0 = await S();
    if (!s0.open || s0.L.m.some(Boolean)) notes.push('the planner did not open on an empty floor: ' + JSON.stringify(s0));
    await p.screenshot({ path: path.join(OUT, 'plan-empty.png') });
    let s1 = null, s2 = null, s3 = null, s4 = null;
    await step('plan a line', async () => {
      await p.click('[data-pick="0"]'); await p.waitForTimeout(150);
      const one = await S(); if (!one.L.m[0] || one.sel !== 0) notes.push('tapping a machine in the list did not place it');
      await p.click('#fp-suggest'); await p.click('#fp-suggest'); await p.waitForTimeout(300); // two taps: it replaces the plan
      s1 = await S();
      // drag the palletizer 2 m east on the plan
      const at = (x, z) => p.evaluate(([x, z]) => { const svg = document.querySelector('#fp-svg'), q = svg.createSVGPoint(); q.x = x; q.y = z; const r = q.matrixTransform(svg.getScreenCTM()); return [r.x, r.y]; }, [x, z]);
      const q7 = s1.L.m[6], [ax, ay] = await at(q7.x + 2.5, q7.z), [bx, by] = await at(q7.x + 4.5, q7.z);
      await p.mouse.move(ax, ay); await p.mouse.down(); for (let k = 1; k <= 8; k++) { await p.mouse.move(ax + (bx - ax) * k / 8, ay + (by - ay) * k / 8); await p.waitForTimeout(30); } await p.mouse.up(); await p.waitForTimeout(200);
      s2 = await S();
      // keys: back 2 m with the arrows, turn round twice (R), then another route for the U-turn into the capper
      await p.keyboard.press('ArrowLeft'); await p.keyboard.press('ArrowLeft'); await p.keyboard.press('r'); await p.waitForTimeout(100);
      const turned = await S(); await p.keyboard.press('r'); await p.waitForTimeout(100);
      s3 = await S();
      if (turned.L.m[6].dir !== -1 || turned.L.m[6].x !== q7.x + 5) notes.push('R did not turn the palletizer round: ' + JSON.stringify(turned.L.m[6]));
      await p.click('[data-pick="3"]'); await p.waitForTimeout(150);
      await p.click('[data-route="2"]'); await p.waitForTimeout(200);
      s4 = await S();
      await p.screenshot({ path: path.join(OUT, 'plan-pc.png') });
    });
    if (!s1 || !s1.ok || s1.L.m.filter(Boolean).length !== 7) notes.push('the suggested layout: ' + JSON.stringify(s1 && s1.fail));
    if (!s2 || s2.L.m[6].x !== s1.L.m[6].x + 2 || s2.L.m[6].z !== s1.L.m[6].z || s2.sel !== 6) notes.push('drag: ' + JSON.stringify(s2 && s2.L.m[6]));
    if (!s3 || JSON.stringify(s3.L.m) !== JSON.stringify(s1.L.m)) notes.push('arrows and R did not bring it back: ' + JSON.stringify(s3 && s3.L.m[6]));
    if (!s4 || s4.L.r[2] !== 1 || !s4.ok) notes.push('other route: ' + JSON.stringify(s4 && { r: s4.L.r, fail: s4.fail }));
    const saved = await p.evaluate(() => JSON.stringify(PLCF.game.save.factory.plan));
    if (!s4 || saved !== JSON.stringify(s4.L)) notes.push('the plan is not saved as you go');
    await step('plan in 3D', async () => {
      await p.click('#fp-3d'); await p.waitForTimeout(1800);
      const g = await p.evaluate(() => ({ peek: PLCF.factoryPlan.peeking(), ghosts: PLCF.game.scene.planG ? PLCF.game.scene.planG.children.length : 0, mode: PLCF.game.scene.mode }));
      await p.screenshot({ path: path.join(OUT, 'plan-3d.png') });
      if (!g.peek || g.ghosts < 7 * 7 || g.mode !== 'orbit') notes.push('3D look: ' + JSON.stringify(g));
      await p.keyboard.press('Escape'); await p.waitForTimeout(200);
      if (await p.evaluate(() => PLCF.factoryPlan.peeking() || !PLCF.factoryPlan.isOpen())) notes.push('Escape did not go back to the plan');
    });
    // phone size
    await step('plan phone', async () => {
      await p.setViewportSize({ width: 915, height: 412 }); await p.waitForTimeout(500);
      await p.screenshot({ path: path.join(OUT, 'plan-phone.png') });
      await p.setViewportSize({ width: 1280, height: 800 }); await p.waitForTimeout(300);
    });
    // Build it: the game reloads with the line in the hall
    if (await p.evaluate(() => document.querySelector('#fp-build').disabled)) { console.log(`FAIL  browser  plan       Build it is off: ${notes.join('; ')} ${JSON.stringify((await S()).fail)} ${errs.slice(e0).join(' | ')}`); await b.close(); process.exit(1); }
    await p.click('#fp-build');
    // the toast comes once the game has reloaded: watch for it
    const seen = new Set();
    for (let k = 0; k < 40; k++) { await p.waitForTimeout(200); try { for (const t of await p.evaluate(() => [...document.querySelectorAll('#toasts .toast')].map(t => t.textContent))) seen.add(t); } catch (e) { /* reloading */ } if ([...seen].some(t => /Your line is built/.test(t))) break; }
    await p.waitForTimeout(800);
    const built = await p.evaluate(() => {
      const G = PLCF.game, F = PLCF.FACTORY, f = G.save.factory, v = F.validate(f, f.layout), want = F.blocksFor(v.layout.m, v.links, v.cat, true), have = G.scene.obstacles;
      const near = (a, b) => a.every((x, i) => Math.abs(x - b[i]) < 0.06);
      return { ids: G.MACHINES.map(m => m.id).join(' '), r: f.layout.r.join(), line: !!G.LINE, menu: !!PLCF.menuOpen,
        desk: G.scene.clickables.filter(o => o.userData.action === 'hmicentral').length, missing: want.filter(w => !have.some(h => near(w, h))).length, extra: have.filter(h => !want.some(w => near(w, h))).length,
        row: F.readout(f).find(r => r[0] === 'Layout')[1], ghosts: !!G.scene.planG };
    });
    if (built.ids !== 'f1 f2 f3 f4 f5 f6 f7' || !built.line || built.menu || built.r !== '-1,-1,1,-1,-1,-1') notes.push('after Build it: ' + JSON.stringify(built));
    if (![...seen].some(t => /Your line is built/.test(t))) notes.push('no toast after building: ' + [...seen].join(' | '));
    if (built.desk !== 1) notes.push('central HMI desks: ' + built.desk);
    if (built.missing || built.extra) notes.push(`walk blocks: ${built.missing} the planner has and the 3D hall does not, ${built.extra} the other way`);
    if (built.row !== 'Built' || built.ghosts) notes.push('layout row ' + built.row + (built.ghosts ? ', ghosts still showing' : ''));
    // the central HMI starts the line; 2 game minutes
    let made = null;
    await step('run your line', async () => {
      await p.evaluate(() => { PLCF.game.setMode('walk'); PLCF.game.scene.setThird(false); const H = PLCF.FACTORY.HALL; Object.assign(PLCF.game.scene.player, { x: H.desk.x + 1.4, z: H.desk.z, yaw: Math.PI / 2, pitch: -0.2 }); }); await p.waitForTimeout(900);
      const aim = await p.evaluate(() => { const f = PLCF.game.scene.focus; return f ? f.userData.action : null; });
      if (aim !== 'hmicentral') notes.push('at the control desk the crosshair is on ' + aim);
      await p.screenshot({ path: path.join(OUT, 'plan-desk.png') });
      await p.evaluate(() => PLCF.game.scene.setThird(true));
      await p.evaluate(() => PLCF.hmi.open(null)); await p.waitForTimeout(500);
      await lineStart();
      await p.screenshot({ path: path.join(OUT, 'plan-hmi.png') });
      await p.evaluate(() => PLCF.hmi.close());
      made = await p.evaluate(() => {
        const M = PLCF.game.MACHINES, F = PLCF.faults;
        for (let i = 0; i < 12000; i++) for (const m of M) { m.plc.setInputs(F.elecIn(m, m.sim.inputs(), 0.01)); m.plc.setAnalog(PLCF.lx.ai(m.sim)); m.plc.scan(10); m.sim.applyOutputs(F.elecOut(m, m.plc.out(), 0.01)); m.sim.setAO(m.plc.AO); m.sim.step(0.01); }
        for (const m of M) m.sim.events.length = 0;
        const s = PLCF.game.LINE.stats; return { made: s.made, bad: s.bad, onLine: PLCF.game.LINE.items.length, recipe: M[2].sim.sizeSel };
      });
      if (!(made.made > 40) || made.bad || !(made.onLine > 20)) notes.push('the line run: ' + JSON.stringify(made));
      await p.evaluate(() => { const g = PLCF.game; g.setMode('orbit'); g.scene.goal = g.scene.hallGoal(); }); await p.waitForTimeout(2500);
      await p.screenshot({ path: path.join(OUT, 'plan-built-3d.png') });
      await p.evaluate(() => PLCF.hmi.open(PLCF.game.byId('f3'))); await p.waitForTimeout(400); await p.evaluate(() => PLCF.hmi.close());
      await p.evaluate(() => PLCF.cabinet.open(PLCF.game.byId('f3'))); await p.waitForTimeout(400); await p.evaluate(() => PLCF.cabinet.close());
      await p.evaluate(() => PLCF.game.openTerm(PLCF.game.byId('f3'))); await p.waitForTimeout(600); await p.evaluate(() => PLCF.game.closeTerm());
    });
    // change the plan after building: the HUD says so, and the plan shows in the hall as ghosts
    const changed = await step('change the plan', async () => {
      await p.click('#plan-line'); await p.waitForTimeout(400);
      await p.click('[data-pick="6"]'); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(150);
      await p.click('#fp-close'); await p.waitForTimeout(300);
      const c = await p.evaluate(() => ({ row: PLCF.FACTORY.readout(PLCF.game.save.factory).find(r => r[0] === 'Layout')[1], ghosts: !!PLCF.game.scene.planG, n: PLCF.game.MACHINES.length }));
      if (c.row !== 'Built, changes planned' || !c.ghosts || c.n !== 7) notes.push('after changing the plan: ' + JSON.stringify(c));
    });
    // clearing the job takes the line off the floor
    await step('clear the job', async () => {
      await p.evaluate(() => PLCF.factoryUI.open('job')); await p.waitForTimeout(300);
      // both taps at once: with the line drawn, the headless page can be slow enough that the 3 s between taps runs out
      await p.evaluate(() => { document.querySelector('#fc-clear').click(); document.querySelector('#fc-clear').click(); });
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && !PLCF.game.save.factory && !PLCF.game.MACHINES.length))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(800);
      const c = await p.evaluate(() => ({ n: PLCF.game.MACHINES.length, job: !!PLCF.game.save.factory, ghosts: !!PLCF.game.scene.planG }));
      if (c.n || c.job || c.ghosts) notes.push('after clearing the job: ' + JSON.stringify(c));
    });
    const ok = !notes.length && errs.length === e0;
    if (!ok) fails++;
    console.log(`${ok ? 'ok  ' : 'FAIL'}  browser  plan       planned, dragged, built ${built.ids}, ${made ? `made ${made.made}, ${made.onLine} on the line, ${made.recipe} mL` : 'not run'}${notes.length ? '  ' + notes.join('; ') : ''}${errs.length > e0 ? '  ERRORS: ' + errs.slice(e0).join(' | ') : ''}`);
  }
  // Part 2, the machine builder (machinebuilder.js): build the filler from parts, test it with the eye in the wrong place, watch
  // the replay, move the eye, pass, install it; the line reloads with your filler (its eye in 3D where you put it) and runs; then
  // take it off again. Phone size too.
  if (part('build')) {
    const e0 = errs.length, notes = [];
    await goPlant('factory');
    await p.click('[data-act=free]'); await p.waitForTimeout(1500);
    await p.evaluate(() => { if (!PLCF.factoryUI.isOpen() && !PLCF.game.save.factory) PLCF.factoryUI.open('job'); });
    if (await p.evaluate(() => PLCF.factoryUI.isOpen())) { await p.evaluate(() => { const r = document.querySelector('input[name=fc-size][value=both]'); if (r) r.click(); }); await p.click('#fc-save'); await p.waitForTimeout(400); }
    // a line to put it on
    if (!(await p.evaluate(() => !!(PLCF.game.save.factory && PLCF.game.save.factory.layout)))) {
      await p.click('#plan-line'); await p.waitForTimeout(400);
      await p.click('#fp-suggest'); await p.click('#fp-suggest'); await p.waitForTimeout(300);
      await p.click('#fp-build');
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && PLCF.game.LINE))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(1000);
    }
    const B = () => p.evaluate(() => { const s = PLCF.machineBuilder.state(); return { open: PLCF.machineBuilder.isOpen(), T: s.type, dev: JSON.parse(JSON.stringify(s.build.dev)), head: s.build.head.x, sel: s.sel, last: s.last ? { pass: s.last.pass, why: s.last.runs.map(r => r.why.join(' ')).join(' ') } : null, play: !!(s.play && s.play.on), testing: !!s.testing }; });
    const waitTest = async () => { for (let k = 0; k < 60; k++) { await p.waitForTimeout(250); const b = await B(); if (!b.testing && b.last) return b; } return B(); };
    let failed = null, passed = null, tabs = 0;
    await step('builder', async () => {
      await p.click('#build-mach'); await p.waitForTimeout(500);
      tabs = await p.evaluate(() => document.querySelectorAll('#mbld [data-type]').length);
      await p.click('[data-type=filler]'); await p.waitForTimeout(200);
      const b0 = await B();
      if (!b0.open || b0.T !== 'filler' || b0.dev.length) notes.push('the filler did not start as an empty frame: ' + JSON.stringify(b0));
      await p.click('[data-add=pe_clear]'); await p.waitForTimeout(200);
      // to the fill valve itself (a beginner's guess): 30 cm back
      for (let k = 0; k < 6; k++) await p.keyboard.press('Shift+ArrowLeft');
      await p.waitForTimeout(150);
      const b1 = await B();
      if (b1.dev.length !== 1 || b1.dev[0].job !== 'PE_FILL' || Math.abs(b1.dev[0].x - 2.5) > 1e-9) notes.push('the new eye: ' + JSON.stringify(b1.dev));
      await p.screenshot({ path: path.join(OUT, 'build-filler.png') });
      await p.click('#mb-test'); failed = await waitTest(); await p.waitForTimeout(1200);
      const replay = await p.evaluate(() => { const s = PLCF.machineBuilder.state(); return { on: !!(s.play && s.play.on), t: s.play ? s.play.t : 0, bar: !document.querySelector('#mb-play').hidden }; });
      await p.screenshot({ path: path.join(OUT, 'build-test-failed.png') });
      if (!replay.on || !(replay.t > 0) || !replay.bar) notes.push('the replay of the failed run: ' + JSON.stringify(replay));
      await p.click('#mb-stopw'); await p.waitForTimeout(150);
      // 4.5 cm past the valve, 5 mm a press
      await p.click('.mb-dev[data-dev="1"] .mb-hit', { force: true }); await p.waitForTimeout(100);
      for (let k = 0; k < 9; k++) await p.keyboard.press('ArrowRight');
      await p.click('#mb-test'); passed = await waitTest(); await p.waitForTimeout(300);
      await p.screenshot({ path: path.join(OUT, 'build-test-passed.png') });
      if (await p.evaluate(() => !!PLCF.machineBuilder.state().play && PLCF.machineBuilder.state().play.on)) await p.click('#mb-stopw');
    });
    if (tabs !== 7) notes.push(tabs + ' machine tabs');
    if (!failed || !failed.last || failed.last.pass || !/before it/.test(failed.last.why)) notes.push('the test with the eye at the valve: ' + JSON.stringify(failed && failed.last));
    if (!passed || !passed.last || !passed.last.pass || Math.abs(passed.dev[0].x - 2.545) > 1e-9) notes.push('the test at 2.545 m: ' + JSON.stringify(passed && { last: passed.last, dev: passed.dev }));
    // phone size, while it is open
    await step('builder phone', async () => {
      await p.setViewportSize({ width: 915, height: 412 }); await p.waitForTimeout(500);
      await p.screenshot({ path: path.join(OUT, 'build-phone.png') });
      await p.setViewportSize({ width: 1280, height: 800 }); await p.waitForTimeout(300);
    });
    // Install it: the game reloads with your filler on the line
    await p.click('#mb-install');
    const seen = new Set();
    for (let k = 0; k < 40; k++) { await p.waitForTimeout(200); try { for (const t of await p.evaluate(() => [...document.querySelectorAll('#toasts .toast')].map(t => t.textContent))) seen.add(t); } catch (e) { /* reloading */ } if ([...seen].some(t => /Your filler is on the line/.test(t))) break; }
    await p.waitForTimeout(800);
    const inst = await p.evaluate(() => {
      const G = PLCF.game, m = G.byId('f3'), v = G.scene.views.find(x => x.m === m), io = Object.values(m.io).find(x => x.tag === 'PE_FILL');
      return { yours: G.MACHINES.filter(x => x.yours).map(x => x.id).join(), x: m.sim.build && m.sim.build.dev[0].x, kit: v && v.kit ? v.kit.length : -1, io: io && io.desc, menu: !!PLCF.menuOpen,
        prog: JSON.stringify(G.save.m.f3.plcProg) === JSON.stringify(PLCF.MK.vendorProgram(m.build)) };
    });
    if (inst.yours !== 'f3' || inst.x !== 2.545 || inst.kit !== 1 || !/Clear-object photo-eye at 2\.545 m/.test(inst.io || '') || inst.menu || !inst.prog) notes.push('after Install it: ' + JSON.stringify(inst));
    if (![...seen].some(t => /Your filler is on the line/.test(t))) notes.push('no toast after installing: ' + [...seen].join(' | '));
    // the line runs with your filler: 2 game minutes from the central HMI
    let made = null;
    await step('run with your filler', async () => {
      await p.evaluate(() => PLCF.hmi.open(null)); await p.waitForTimeout(400);
      await p.evaluate(() => document.querySelector('#hm-lstart').click());
      for (let k = 0; k < 20 && !(await p.evaluate(() => PLCF.game.MACHINES.every(m => m.plc.out()[0]))); k++) await p.waitForTimeout(150);
      await p.evaluate(() => PLCF.hmi.close());
      made = await p.evaluate(() => {
        const M = PLCF.game.MACHINES, F = PLCF.faults;
        for (let i = 0; i < 12000; i++) for (const m of M) { m.plc.setInputs(F.elecIn(m, m.sim.inputs(), 0.01)); m.plc.setAnalog(PLCF.lx.ai(m.sim)); m.plc.scan(10); m.sim.applyOutputs(F.elecOut(m, m.plc.out(), 0.01)); m.sim.setAO(m.plc.AO); m.sim.step(0.01); }
        for (const m of M) m.sim.events.length = 0;
        const s = PLCF.game.LINE.stats, f3 = PLCF.game.byId('f3').sim; return { made: s.made, bad: s.bad, onLine: PLCF.game.LINE.items.length, filled: f3.events ? f3.events.length : 0, spill: (f3.spills || 0) };
      });
      if (!(made.made > 40) || made.bad || !(made.onLine > 20)) notes.push('the line run: ' + JSON.stringify(made));
      await p.evaluate(() => { const G = PLCF.game, S = G.scene, v = S.views.find(x => x.m.id === 'f3'); G.setMode('orbit'); S.goal = null; const c = v.g.localToWorld(new THREE.Vector3(2.5, 0, 0)); Object.assign(S.orbit, { theta: 0.3 + v.g.rotation.y, phi: 1.2, radius: 3.6 }); S.orbit.target.set(c.x, 1.0, c.z); });
      await p.waitForTimeout(1500);
      await p.screenshot({ path: path.join(OUT, 'build-3d.png') });
    });
    // take it off the line: the stand-in comes back
    await step('take it off', async () => {
      await p.click('#build-mach'); await p.waitForTimeout(400);
      await p.click('[data-type=filler]'); await p.waitForTimeout(150);
      await p.click('#mb-uninst'); await p.click('#mb-uninst');
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && PLCF.game.LINE && !PLCF.game.byId('f3').yours))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(600);
      const c = await p.evaluate(() => ({ yours: PLCF.game.MACHINES.filter(x => x.yours).length, inst: PLCF.MK.installed(PLCF.game.save.factory, 'filler'), draft: PLCF.MK.draft(PLCF.game.save.factory, 'filler').dev.length }));
      if (c.yours || c.inst || c.draft !== 1) notes.push('after taking it off: ' + JSON.stringify(c));
    });
    // leave an empty hall for the next part: clearing the job takes the line and your builds with it (both taps at once:
    // with the whole line drawn the headless page is slow enough that the 3 s between the taps can run out)
    await step('clear the job', async () => {
      await p.evaluate(() => PLCF.factoryUI.open('job')); await p.waitForTimeout(300);
      await p.evaluate(() => { document.querySelector('#fc-clear').click(); document.querySelector('#fc-clear').click(); });
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && !PLCF.game.save.factory && !PLCF.game.MACHINES.length))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(800);
      const c = await p.evaluate(() => ({ n: PLCF.game.MACHINES.length, job: !!PLCF.game.save.factory, open: PLCF.machineBuilder.isOpen() }));
      if (c.n || c.job || c.open) notes.push('after clearing the job: ' + JSON.stringify(c));
    });
    const ok = !notes.length && errs.length === e0;
    if (!ok) fails++;
    console.log(`${ok ? 'ok  ' : 'FAIL'}  browser  build      filler: eye at the valve ${failed && failed.last && !failed.last.pass ? 'failed' : '?'}, at 2.545 m ${passed && passed.last && passed.last.pass ? 'passed' : '?'}, installed (${inst.kit} device in 3D), ${made ? `made ${made.made}, ${made.onLine} on the line` : 'not run'}, taken off${notes.length ? '  ' + notes.join('; ') : ''}${errs.length > e0 ? '  ERRORS: ' + errs.slice(e0).join(' | ') : ''}`);
  }
  // Part 4b, the faster heads: a 960-a-shift job; the filler changed to 2 valves and the capper to 2 chucks in the builder,
  // laid out from the maker's drawing, tested and installed; the 3D has their valves and chucks; the line runs with them;
  // the layout note says what they make
  if (part('heads')) {
    const e0 = errs.length, notes = [];
    await goPlant('factory');
    await p.click('[data-act=free]'); await p.waitForTimeout(1500);
    await p.evaluate(() => { if (!PLCF.factoryUI.isOpen() && !PLCF.game.save.factory) PLCF.factoryUI.open('job'); });
    if (await p.evaluate(() => PLCF.factoryUI.isOpen())) {
      await p.evaluate(() => { const r = document.querySelector('input[name=fc-size][value=both]'); if (r) r.click(); const q = document.querySelector('input[name=fc-rate][value="960"]'); if (q) q.click(); });
      await p.click('#fc-save'); await p.waitForTimeout(400);
    }
    if (!(await p.evaluate(() => !!(PLCF.game.save.factory && PLCF.game.save.factory.layout)))) {
      await p.click('#plan-line'); await p.waitForTimeout(400);
      await p.click('#fp-suggest'); await p.click('#fp-suggest'); await p.waitForTimeout(300);
      await p.click('#fp-build');
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && PLCF.game.LINE))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(1000);
    }
    const rate = await p.evaluate(() => PLCF.game.save.factory.rate);
    if (rate !== 960) notes.push('job rate ' + rate);
    const S = () => p.evaluate(() => { const s = PLCF.machineBuilder.state(); return { T: s.type, m: s.build.head.m || null, x: s.build.head.x, dev: s.build.dev.map(d => d.job + '@' + d.x).join(' '), last: s.last ? { pass: s.last.pass, per: s.last.runs.map(r => r.perMin.toFixed(1)).join('/') } : null, testing: !!s.testing, play: !!(s.play && s.play.on) }; });
    const waitTest = async () => { for (let k = 0; k < 80; k++) { await p.waitForTimeout(250); const b = await S(); if (!b.testing && b.last) return b; } return S(); };
    const res = {};
    const buildOne = async (type, model) => {
      await p.click('#build-mach'); await p.waitForTimeout(500);
      await p.click(`[data-type=${type}]`); await p.waitForTimeout(200);
      await p.click('[data-sel-head]'); await p.waitForTimeout(150);
      const chips = await p.evaluate(() => [...document.querySelectorAll('#mb-side [data-model]')].map(b => b.dataset.model).join());
      await p.click(`[data-model=${model}]`); await p.waitForTimeout(200);
      const a = await S();
      if (a.m !== model) notes.push(`${type}: the model chip gave ${a.m}`);
      await p.click('#mb-maker'); await p.waitForTimeout(100);
      if ((await S()).dev === a.dev && a.dev) await p.click('#mb-maker');
      await p.waitForTimeout(200);
      await p.click('#mb-test'); const b = await waitTest(); await p.waitForTimeout(1200);
      await p.screenshot({ path: path.join(OUT, `heads-${type}.png`) });
      if (b.play) await p.click('#mb-stopw');
      res[type] = { chips, m: b.m, dev: b.dev, last: b.last };
      if (!b.last || !b.last.pass) notes.push(`${type} ${model}: the test ${JSON.stringify(b.last)} with ${b.dev}`);
      // Install it: the game reloads with it on the line
      await p.click('#mb-install');
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(t => !!(PLCF.game && PLCF.game.LINE && PLCF.game.MACHINES.some(m => m.st === t && m.yours)), type)) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(800);
    };
    await step('fast filler', () => buildOne('filler', 'v2'));
    await step('twin capper', () => buildOne('capper', 'c2'));
    if (res.filler && res.filler.chips !== 'v1,v2,v4') notes.push('filler models: ' + res.filler.chips);
    if (res.capper && res.capper.chips !== 'c1,c2') notes.push('capper models: ' + res.capper.chips);
    const inst = await p.evaluate(() => {
      const G = PLCF.game, F = PLCF.FACTORY, out = {};
      for (const t of ['filler', 'capper']) { const m = G.MACHINES.find(x => x.st === t), v = G.scene.views.find(x => x.m === m); out[t] = { yours: !!m.yours, n: m.sim.build && m.sim.build.n, heads: v ? v.heads : -1, io2: Object.values(m.io).some(x => x.tag === (t === 'filler' ? 'FILL2' : 'CHUCK2')) }; }
      const f = G.save.factory, val = F.validate(f, f.layout); out.note = val.notes.find(n => /a shift at most/.test(n)) || '';
      out.ideal = G.LINE.opts.ideal;
      return out;
    });
    if (!inst.filler.yours || inst.filler.n !== 2 || !inst.filler.io2 || !inst.capper.yours || inst.capper.n !== 2 || !inst.capper.io2) notes.push('installed: ' + JSON.stringify(inst));
    if (!/fast filler and a twin capper, this line makes about 970/.test(inst.note)) notes.push('layout note: ' + inst.note);
    if (inst.ideal !== 5.6) notes.push('OEE pace ' + inst.ideal);
    let made = null;
    await step('run with the fast heads', async () => {
      await p.evaluate(() => PLCF.hmi.open(null)); await p.waitForTimeout(400);
      await p.evaluate(() => document.querySelector('#hm-lstart').click());
      for (let k = 0; k < 20 && !(await p.evaluate(() => PLCF.game.MACHINES.every(m => m.plc.out()[0]))); k++) await p.waitForTimeout(150);
      await p.evaluate(() => PLCF.hmi.close());
      made = await p.evaluate(() => {
        const M = PLCF.game.MACHINES, F = PLCF.faults;
        for (let i = 0; i < 18000; i++) for (const m of M) { m.plc.setInputs(F.elecIn(m, m.sim.inputs(), 0.01)); m.plc.setAnalog(PLCF.lx.ai(m.sim)); m.plc.scan(10); m.sim.applyOutputs(F.elecOut(m, m.plc.out(), 0.01)); m.sim.setAO(m.plc.AO); m.sim.step(0.01); }
        for (const m of M) m.sim.events.length = 0;
        const s = PLCF.game.LINE.stats; return { made: s.made, bad: s.bad, good: s.good };
      });
      if (!(made.made > 120) || made.bad) notes.push('the line run: ' + JSON.stringify(made));
      await p.evaluate(() => { const G = PLCF.game, S = G.scene, v = S.views.find(x => x.m.st === 'filler'); G.setMode('orbit'); S.goal = null; const c = v.g.localToWorld(new THREE.Vector3(2.3, 0, 0)); Object.assign(S.orbit, { theta: 0.3 + v.g.rotation.y, phi: 1.2, radius: 3.6 }); S.orbit.target.set(c.x, 1.2, c.z); });
      await p.waitForTimeout(1500);
      await p.screenshot({ path: path.join(OUT, 'heads-3d.png') });
    });
    await step('clear the job', async () => {
      await p.evaluate(() => PLCF.factoryUI.open('job')); await p.waitForTimeout(300);
      await p.evaluate(() => { document.querySelector('#fc-clear').click(); document.querySelector('#fc-clear').click(); });
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && !PLCF.game.save.factory && !PLCF.game.MACHINES.length))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(800);
      // (Part 5d) the machines' saves went with the job: the next job's stand-in filler must not load the 2-valve filler's
      // program its maker put in f3's PLC
      const left = await p.evaluate(() => Object.keys(PLCF.game.save.m || {}).filter(id => /^(f\d+|u1)$/.test(id)));
      if (left.length) notes.push('the cleared job left the machines\' saves: ' + left.join(' '));
    });
    const ok = !notes.length && errs.length === e0;
    if (!ok) fails++;
    console.log(`${ok ? 'ok  ' : 'FAIL'}  browser  heads      2-valve filler ${res.filler && res.filler.last ? res.filler.last.per : '?'} and twin capper ${res.capper && res.capper.last ? res.capper.last.per : '?'} a minute on the bench, installed (3D ${inst.filler.heads} valves, ${inst.capper.heads} chucks), ${made ? `made ${made.made} in 3 min, ${made.bad} bad` : 'not run'}${notes.length ? '  ' + notes.join('; ') : ''}${errs.length > e0 ? '  ERRORS: ' + errs.slice(e0).join(' | ') : ''}`);
  }
  // Part 3, the product piping (pipeplan.js, pipehall.js): the suggested system, a pump moved with the keys, the P&ID, the 3D
  // look at the draft, phone size with a pinch, the water test, Put it in service; the hall has the tank, pump, pipes and gauges;
  // the line runs on your piping; a hand valve shut in the hall starves the filler; the Hand-Off-Auto switch; take it out of service
  if (part('pipe')) {
    const e0 = errs.length, notes = [];
    await goPlant('factory');
    await p.click('[data-act=free]'); await p.waitForTimeout(1500);
    await p.evaluate(() => { if (!PLCF.factoryUI.isOpen() && !PLCF.game.save.factory) PLCF.factoryUI.open('job'); });
    if (await p.evaluate(() => PLCF.factoryUI.isOpen())) { await p.click('#fc-save'); await p.waitForTimeout(400); }
    if (!(await p.evaluate(() => !!(PLCF.game.save.factory && PLCF.game.save.factory.layout)))) {
      await p.click('#plan-line'); await p.waitForTimeout(400);
      await p.click('#fp-suggest'); await p.click('#fp-suggest'); await p.waitForTimeout(300);
      await p.click('#fp-build');
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && PLCF.game.LINE))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(1000);
    }
    const S = () => p.evaluate(() => { const s = PLCF.pipePlan.state(); return { open: PLCF.pipePlan.isOpen(), sys: JSON.parse(JSON.stringify(s.sys)), ok: s.C.ok, fail: s.C.checks.filter(c => !c.ok).map(c => c.text), sel: s.sel, view: s.view, testing: s.testing, last: s.last ? { pass: s.last.pass, p: s.last.pAvg, q: s.last.qAvg } : null, vb: s.vb ? s.vb.slice() : null }; });
    const tap = sel => p.evaluate(sel => { const g = document.querySelector(sel); g.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 0, clientY: 0, pointerId: 1 })); g.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1 })); }, sel);
    let sug = null, moved = null, back = null, pid = null, peek = null, pinch = null, tested = null, hxc = null, chart = null;
    await step('pipe it', async () => {
      await p.click('#pipe-it'); await p.waitForTimeout(500);
      const s0 = await S();
      if (!s0.open || s0.sys.eq.length || !(await p.$('#pp-start'))) notes.push('Pipe it did not open on an empty floor: ' + JSON.stringify({ open: s0.open, eq: s0.sys.eq.length }));
      await p.screenshot({ path: path.join(OUT, 'pipe-empty.png') });
      await p.click('#pp-start'); await p.waitForTimeout(400);
      sug = await S();
      await p.screenshot({ path: path.join(OUT, 'pipe-plan.png') });
      // the pump: a metre east with the arrows, then back
      await tap('[data-sel="eq:P-101"]'); await p.waitForTimeout(150);
      await p.keyboard.press('ArrowRight'); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(150);
      moved = await S();
      await p.keyboard.press('ArrowLeft'); await p.keyboard.press('ArrowLeft'); await p.waitForTimeout(150);
      back = await S();
      await p.screenshot({ path: path.join(OUT, 'pipe-pump.png') });
      // the P&ID drawn from it
      await p.click('[data-view=pid]'); await p.waitForTimeout(400);
      pid = await p.evaluate(() => { const t = [...document.querySelectorAll('#pp-pid text')].map(x => x.textContent).join(' '); return { tags: ['T-101', 'P-101', 'E-101', 'TV-101', 'HV-101', 'HV-102', 'CHK-101', 'FILLER'].filter(k => t.includes(k)).length, line: /PR-10[123]/.test(t) }; });
      await p.screenshot({ path: path.join(OUT, 'pipe-pid.png') });
      await p.click('[data-view=plan]'); await p.waitForTimeout(300);
      // (Part 3c) the heat exchanger's card: its ice-water valve 5% further open and back; the insulated pipe after it
      await tap('[data-sel="eq:E-101"]'); await p.waitForTimeout(200);
      const card = await p.evaluate(() => ({ models: document.querySelectorAll('#pp-side [data-model]').length, tv: !!document.querySelector('#pp-side [data-tv="0.05"]') }));
      await p.click('#pp-side [data-tv="0.05"]'); await p.waitForTimeout(200);
      const tvUp = (await S()).sys.eq.find(e => e.id === 'E-101').set.tv;
      await p.screenshot({ path: path.join(OUT, 'pipe-hx-card.png') });
      await p.click('#pp-side [data-tvset="0.7"]'); await p.waitForTimeout(200);
      const tvBack = (await S()).sys.eq.find(e => e.id === 'E-101').set.tv;
      await tap('[data-sel="run:L-103"]'); await p.waitForTimeout(200);
      const ins = await p.evaluate(() => { const b = document.querySelector('#pp-side [data-ins="1"]'); return b ? b.getAttribute('aria-pressed') : null; });
      hxc = { card, tvUp, tvBack, ins };
      await p.keyboard.press('Escape'); await p.waitForTimeout(150);
      // the draft in 3D
      await p.click('#pp-3d'); await p.waitForTimeout(1800);
      peek = await p.evaluate(() => { const S3 = PLCF.game.scene; return { on: PLCF.pipePlan.peeking(), draft: S3.pipeDraft ? S3.pipeDraft.children.length : 0, mode: S3.mode, bar: !document.querySelector('#pp-peek').hidden }; });
      await p.screenshot({ path: path.join(OUT, 'pipe-3d-draft.png') });
      await p.click('#pp-back'); await p.waitForTimeout(300);
      // phone size, and a two-finger pinch on the plan
      await p.setViewportSize({ width: 915, height: 412 }); await p.waitForTimeout(500);
      await p.click('[data-zoom=fit]'); await p.waitForTimeout(200);
      await p.screenshot({ path: path.join(OUT, 'pipe-phone.png') });
      pinch = await p.evaluate(() => {
        const svg = document.querySelector('#pp-svg'), r = svg.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, w0 = PLCF.pipePlan.state().vb[2];
        const ev = (t, id, x, y) => svg.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerId: id, pointerType: 'touch', clientX: x, clientY: y, isPrimary: id === 11 }));
        ev('pointerdown', 11, cx - 30, cy); ev('pointerdown', 12, cx + 30, cy);
        for (let i = 1; i <= 5; i++) { ev('pointermove', 11, cx - 30 - i * 12, cy); ev('pointermove', 12, cx + 30 + i * 12, cy); }
        ev('pointerup', 11, cx - 90, cy); ev('pointerup', 12, cx + 90, cy);
        return { w0, w1: PLCF.pipePlan.state().vb[2] };
      });
      await p.click('[data-zoom=fit]');
      await p.setViewportSize({ width: 1280, height: 800 }); await p.waitForTimeout(300);
      // the water test
      await p.click('#pp-test');
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(200); const t = await S(); if (!t.testing && t.last) { tested = t; break; } }
      await p.waitForTimeout(300);
      await p.screenshot({ path: path.join(OUT, 'pipe-tested.png') });
      chart = await p.evaluate(() => { const c = document.querySelector('#pp-side svg[aria-label^="Drink temperature"]'); if (!c) return null; c.scrollIntoView(); return { f: c.querySelectorAll('.ch-tf').length, x: c.querySelectorAll('.ch-tx').length, hov: c.querySelectorAll('.ch-hov title').length, text: c.textContent }; });
      await p.waitForTimeout(200);
      await p.screenshot({ path: path.join(OUT, 'pipe-temp-chart.png') });
    });
    if (!sug || !sug.ok || sug.sys.eq.length !== 3 || sug.sys.runs.length !== 3) notes.push('the suggested system: ' + JSON.stringify(sug && { fail: sug.fail, eq: sug.sys.eq.length }));
    if (!hxc || hxc.card.models !== 5 || !hxc.card.tv || hxc.tvUp !== 0.75 || hxc.tvBack !== 0.7 || hxc.ins !== 'true') notes.push('the heat exchanger card: ' + JSON.stringify(hxc));
    if (!chart || chart.f < 2 || chart.x < 2 || chart.hov < 50 || !/line stopped/.test(chart.text) || !/E-101/.test(chart.text)) notes.push('the temperature chart: ' + JSON.stringify(chart && { f: chart.f, x: chart.x, hov: chart.hov }));
    const p0 = sug && sug.sys.eq.find(e => e.id === 'P-101'), p1 = moved && moved.sys.eq.find(e => e.id === 'P-101'), p2 = back && back.sys.eq.find(e => e.id === 'P-101');
    if (!p1 || p1.x !== p0.x + 1 || !p2 || p2.x !== p0.x || !back.ok) notes.push('moving the pump with the arrows: ' + JSON.stringify({ p0, p1, p2 }));
    const draftSaved = await p.evaluate(() => JSON.stringify(PLCF.PIPE.draft(PLCF.game.save.factory)));
    if (!back || draftSaved !== JSON.stringify(back.sys)) notes.push('the draft is not saved as you go');
    if (!pid || pid.tags !== 8 || !pid.line) notes.push('the P&ID: ' + JSON.stringify(pid));
    if (!peek || !peek.on || peek.draft < 10 || peek.mode !== 'orbit' || !peek.bar) notes.push('the 3D look: ' + JSON.stringify(peek));
    if (!pinch || !(pinch.w1 < pinch.w0 * 0.6)) notes.push('pinch to zoom: ' + JSON.stringify(pinch));
    if (!tested || !tested.last.pass || !(tested.last.p > 1 && tested.last.p < 2.5)) notes.push('the water test: ' + JSON.stringify(tested && tested.last));
    // Put it in service: the game reloads with the filler drawing from your piping
    const seen = new Set();
    await step('put it in service', async () => {
      await p.click('#pp-install');
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(200); try { for (const t of await p.evaluate(() => [...document.querySelectorAll('#toasts .toast')].map(t => t.textContent))) seen.add(t); } catch (e) { /* reloading */ } if ([...seen].some(t => /product piping is in service/.test(t))) break; }
      await p.waitForTimeout(800);
    });
    const live = await p.evaluate(() => { const G = PLCF.game, rt = G.LINE && G.LINE.product, L = G.scene.pipeLive; return { rt: !!rt, sum: rt ? rt.summary() : '', g: !!G.scene.pipeG, gauges: L ? L.gauges.length : 0, valves: L ? L.valves.length : 0, hoas: L ? L.hoas.length : 0, tvs: L ? L.tvs.length : 0, temps: L ? L.temps.length : 0, row: (PLCF.FACTORY.readout(G.save.factory).find(r => r[0] === 'Product piping') || [])[1], open: PLCF.pipePlan.isOpen() }; });
    if (![...seen].some(t => /product piping is in service/.test(t))) notes.push('no toast after Put it in service: ' + [...seen].join(' | '));
    if (!live.rt || !live.g || live.gauges < 1 || live.valves !== 2 || live.hoas !== 1 || live.tvs !== 1 || live.temps !== 1 || live.row !== 'In service' || live.open) notes.push('after Put it in service: ' + JSON.stringify(live));
    // the line runs on it, 2 game minutes from the central HMI; then HV-101 shut from the hall starves the filler; then the HOA switch
    let made = null, shut = null, hoa = null, tvp = null;
    const run = n => p.evaluate(n => {
      const M = PLCF.game.MACHINES, F = PLCF.faults, ev = [];
      for (let i = 0; i < n; i++) for (const m of M) { m.plc.setInputs(F.elecIn(m, m.sim.inputs(), 0.01)); m.plc.setAnalog(PLCF.lx.ai(m.sim)); m.plc.scan(10); m.sim.applyOutputs(F.elecOut(m, m.plc.out(), 0.01)); m.sim.setAO(m.plc.AO); m.sim.step(0.01); for (const e of m.sim.events) ev.push(e); m.sim.events.length = 0; }
      const s = PLCF.game.LINE.stats, rt = PLCF.game.LINE.product; return { made: s.made, bad: s.bad, ev, sum: rt.summary(), pf: rt.fillPressure() };
    }, n);
    await step('run on your piping', async () => {
      await p.evaluate(() => PLCF.hmi.open(null)); await p.waitForTimeout(400);
      await p.evaluate(() => document.querySelector('#hm-lstart').click());
      for (let k = 0; k < 20 && !(await p.evaluate(() => PLCF.game.MACHINES.every(m => m.plc.out()[0]))); k++) await p.waitForTimeout(150);
      await p.evaluate(() => PLCF.hmi.close());
      made = await run(12000);
      await p.evaluate(() => { const G = PLCF.game, S3 = G.scene, ctx = PLCF.PIPE.ctxOf(G.save.factory); G.setMode('orbit'); S3.goal = null; Object.assign(S3.orbit, { theta: -2.5, phi: 1.0, radius: 8 }); S3.orbit.target.set(ctx.filler.x, 1.2, ctx.filler.z - 2.2); });
      await p.waitForTimeout(1500);
      await p.screenshot({ path: path.join(OUT, 'pipe-hall.png') });
      // (Part 3c) the heat exchanger up close; its ice-water valve pressed in the hall; the temperature transmitter's display
      await p.evaluate(() => { const S3 = PLCF.game.scene, e = PLCF.game.LINE.product.sys.eq.find(o => o.kind === 'hx'); S3.goal = null; Object.assign(S3.orbit, { theta: -0.9, phi: 1.15, radius: 4.2 }); S3.orbit.target.set(e.x, 1.2, e.z); });
      await p.waitForTimeout(1200);
      await p.screenshot({ path: path.join(OUT, 'pipe-hx-hall.png') });
      await p.evaluate(() => PLCF.game.press('factory', 'tv:E-101', true)); await p.waitForTimeout(400);
      tvp = await p.evaluate(() => { const rt = PLCF.game.LINE.product, L = PLCF.game.scene.pipeLive; return { tv: rt.tv('E-101'), said: [...document.querySelectorAll('#toasts .toast')].map(t => t.textContent).join(' | '), disp: L.temps[0] && L.temps[0].last, name: L.tvs[0] && L.tvs[0].hit.userData.name }; });
      await p.evaluate(() => { PLCF.game.LINE.product.st.tv['E-101'] = 0.7; });
      // the game's own loop stays still from the press to the run, so the starved pump is said inside run() (a slow
      // machine gave the loop the half second first, and the message went to a toast instead)
      const t0 = await p.evaluate(() => { PLCF.paused = true; return document.querySelectorAll('#toasts .toast').length; });
      await p.evaluate(() => PLCF.game.press('factory', 'pv:HV-101', true)); await p.waitForTimeout(300);
      const said = await p.evaluate(() => [...document.querySelectorAll('#toasts .toast')].map(t => t.textContent).join(' | '));
      // the bowl's pressure only falls while the filler draws from it: if the line was backed up when HV-101 shut (how
      // far it got depends on the game's own loop before the pause), run on until it fills again, up to 30 s more
      const r = await run(1500), ev = r.ev.slice();
      for (let k = 0; k < 30 && !(r.pf < 0.3); k++) { const r2 = await run(100); ev.push(...r2.ev); r.pf = r2.pf; }
      r.ev = ev;
      shut = { valve: await p.evaluate(() => PLCF.game.LINE.product.valveOpen('HV-101')), said: /HV-101 shut/.test(said), starved: r.ev.filter(e => /no drink getting in/.test(e)).length, pf: r.pf, toasts: t0 };
      await p.evaluate(() => PLCF.game.press('factory', 'pv:HV-101', true)); await p.waitForTimeout(200);
      shut.reopened = await p.evaluate(() => { PLCF.paused = false; return PLCF.game.LINE.product.valveOpen('HV-101'); });
      await p.evaluate(() => PLCF.game.press('factory', 'hoa:P-101', true)); await run(50);
      const off = await p.evaluate(() => { const r = PLCF.game.LINE.product.read('P-101'); return { hoa: r.hoa, run: r.run }; });
      await p.evaluate(() => { PLCF.game.press('factory', 'hoa:P-101', true); PLCF.game.press('factory', 'hoa:P-101', true); }); await run(50);
      const auto = await p.evaluate(() => { const r = PLCF.game.LINE.product.read('P-101'); return { hoa: r.hoa, run: r.run }; });
      hoa = { off, auto };
    });
    if (!made || !(made.made > 40) || made.bad || !/P-101 running \(auto\)/.test(made.sum)) notes.push('the line run on your piping: ' + JSON.stringify(made && { made: made.made, bad: made.bad, sum: made.sum }));
    if (!shut || shut.valve !== 0 || !shut.said || shut.starved !== 1 || !(shut.pf < 0.3) || shut.reopened !== 1) notes.push('HV-101 shut in the hall: ' + JSON.stringify(shut));
    if (!hoa || hoa.off.hoa !== 'off' || hoa.off.run || hoa.auto.hoa !== 'auto' || !hoa.auto.run) notes.push('the Hand-Off-Auto switch: ' + JSON.stringify(hoa));
    if (!tvp || tvp.tv !== 0.8 || !/TV-101 at 80%/.test(tvp.said) || !/^\d+\.\d°C$/.test(tvp.disp || '') || !/TV-101 ice-water valve: 80% open/.test(tvp.name || '')) notes.push('the ice-water valve in the hall: ' + JSON.stringify(tvp));
    // take it out of service: the filler goes back on its temporary tote, the draft and its test stay
    let after = null;
    await step('take it out of service', async () => {
      await p.click('#pipe-it'); await p.waitForTimeout(500);
      const st = await p.evaluate(() => document.querySelector('#pp-status').textContent);
      if (!/In service/.test(st)) notes.push('Pipe it status: ' + st);
      await p.evaluate(() => { document.querySelector('#pp-uninst').click(); document.querySelector('#pp-uninst').click(); });
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && PLCF.game.LINE && !PLCF.game.LINE.product))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(600);
      after = await p.evaluate(() => ({ rt: !!PLCF.game.LINE.product, g: !!PLCF.game.scene.pipeG, row: (PLCF.FACTORY.readout(PLCF.game.save.factory).find(r => r[0] === 'Product piping') || [])[1] }));
    });
    if (!after || after.rt || after.g || after.row !== 'Passed its water test, not in service yet') notes.push('after taking it out of service: ' + JSON.stringify(after));
    await step('clear the job', async () => {
      await p.evaluate(() => PLCF.factoryUI.open('job')); await p.waitForTimeout(300);
      await p.evaluate(() => { document.querySelector('#fc-clear').click(); document.querySelector('#fc-clear').click(); });
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && !PLCF.game.save.factory && !PLCF.game.MACHINES.length))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(800);
      const c = await p.evaluate(() => ({ n: PLCF.game.MACHINES.length, job: !!PLCF.game.save.factory, open: PLCF.pipePlan.isOpen(), pipes: !!PLCF.game.scene.pipeG }));
      if (c.n || c.job || c.open || c.pipes) notes.push('after clearing the job: ' + JSON.stringify(c));
    });
    const ok = !notes.length && errs.length === e0;
    if (!ok) fails++;
    console.log(`${ok ? 'ok  ' : 'FAIL'}  browser  pipe       suggested, pump moved and back, P&ID ${pid ? pid.tags : 0} tags, exchanger card and temperature chart, TV-101 pressed in the hall (TT-101 ${tvp ? tvp.disp : '?'}), 3D look, pinch ${pinch ? (pinch.w0 / pinch.w1).toFixed(1) + 'x' : '?'}, test ${tested && tested.last.pass ? 'passed ' + tested.last.p.toFixed(2) + ' bar' : '?'}, in service, ${made ? `made ${made.made}` : 'not run'}, HV-101 shut ${shut ? 'starved the filler' : '?'}, out of service${notes.length ? '  ' + notes.join('; ') : ''}${errs.length > e0 ? '  ERRORS: ' + errs.slice(e0).join(' | ') : ''}`);
  }
  // Part 3b, the compressed air (airplan.js, airhall.js): the planner opened from the product planner's Air switch, the
  // suggested system, a filter lowered and raised in a drop's list, the P&ID, the 3D look at the draft, phone size with a
  // pinch, the air test and its charts, Put it in service; the compressor room, header and drops in the hall; the line runs
  // on your air; a ball valve shut in the hall starves the unscrambler (said once); the compressor switched off and back
  // to Auto; the air panel; take it out of service; clear the job
  if (part('air')) {
    const e0 = errs.length, notes = [];
    await goPlant('factory');
    await p.click('[data-act=free]'); await p.waitForTimeout(1500);
    await p.evaluate(() => { if (!PLCF.factoryUI.isOpen() && !PLCF.game.save.factory) PLCF.factoryUI.open('job'); });
    if (await p.evaluate(() => PLCF.factoryUI.isOpen())) { await p.click('#fc-save'); await p.waitForTimeout(400); }
    if (!(await p.evaluate(() => !!(PLCF.game.save.factory && PLCF.game.save.factory.layout)))) {
      await p.click('#plan-line'); await p.waitForTimeout(400);
      await p.click('#fp-suggest'); await p.click('#fp-suggest'); await p.waitForTimeout(300);
      await p.click('#fp-build');
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && PLCF.game.LINE))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(1000);
    }
    const S = () => p.evaluate(() => { const s = PLCF.airPlan.state(); return { open: PLCF.airPlan.isOpen(), sys: JSON.parse(JSON.stringify(s.sys)), ok: s.C.ok, fail: s.C.checks.filter(c => !c.ok).map(c => c.text), sel: s.sel, view: s.view, testing: s.testing, last: s.last ? { pass: s.last.pass, lines: s.last.lines.filter(l => !l.pass).map(l => l.text), low: Math.min(...s.last.users.map(u => u.min)) } : null }; });
    const tap = sel => p.evaluate(sel => { const g = document.querySelector(sel); g.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 0, clientY: 0, pointerId: 1 })); g.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1 })); }, sel);
    const partOf = (sys, id) => sys.runs.flatMap(r => r.parts).find(q => q.id === id);
    let s0 = null, sug = null, lowered = null, raised = null, pid = null, peek = null, pinch = null, tested = null;
    await step('pipe the air', async () => {
      await p.click('#pipe-it'); await p.waitForTimeout(500);
      await p.click('#ppln [data-sys=air]'); await p.waitForTimeout(500);
      s0 = await S();
      await p.screenshot({ path: path.join(OUT, 'air-empty.png') });
      await p.click('#ap-start'); await p.waitForTimeout(500);
      sug = await S();
      await p.screenshot({ path: path.join(OUT, 'air-plan.png') });
      await p.click('#apln [data-zoom=room]'); await p.waitForTimeout(200);
      await p.screenshot({ path: path.join(OUT, 'air-room.png') });
      await p.click('#apln [data-zoom=fit]'); await p.waitForTimeout(200);
      // the rinser's sterile filter in its drop's list: 5 cm down, then back up
      await tap('[data-sel="part:F-203"]'); await p.waitForTimeout(200);
      await p.click('#ap-side [data-ph="-0.05"]'); await p.waitForTimeout(200);
      lowered = await S();
      await p.click('#ap-side [data-ph="0.05"]'); await p.waitForTimeout(200);
      raised = await S();
      await p.screenshot({ path: path.join(OUT, 'air-part.png') });
      // the P&ID drawn from it
      await p.click('#apln [data-view=pid]'); await p.waitForTimeout(400);
      pid = await p.evaluate(() => { const tx = [...document.querySelectorAll('#ap-pid text')].map(x => x.textContent), t = tx.join(' '); return { tags: ['C-1', 'R-1', 'D-1', 'HV-201', 'HV-206', 'FR-204', 'F-203', 'RINSER', 'CASE PACKER'].filter(k => t.includes(k)).length, bubble: tx.includes('PT') && tx.includes('201'), line: /40-CA-201/.test(t) }; }); // an instrument's tag sits in its bubble on two lines
      await p.screenshot({ path: path.join(OUT, 'air-pid.png') });
      await p.click('#apln [data-view=plan]'); await p.waitForTimeout(300);
      // the draft in 3D
      await p.click('#ap-3d'); await p.waitForTimeout(1800);
      peek = await p.evaluate(() => { const S3 = PLCF.game.scene; return { on: PLCF.airPlan.peeking(), draft: S3.airDraft ? S3.airDraft.children.length : 0, mode: S3.mode, bar: !document.querySelector('#ap-peek').hidden }; });
      await p.screenshot({ path: path.join(OUT, 'air-3d-draft.png') });
      await p.click('#ap-back'); await p.waitForTimeout(300);
      // phone size, and a two-finger pinch on the plan
      await p.setViewportSize({ width: 915, height: 412 }); await p.waitForTimeout(500);
      await p.click('#apln [data-zoom=fit]'); await p.waitForTimeout(200);
      await p.screenshot({ path: path.join(OUT, 'air-phone.png') });
      pinch = await p.evaluate(() => {
        const svg = document.querySelector('#ap-svg'), r = svg.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, w0 = PLCF.airPlan.state().vb[2];
        const ev = (t, id, x, y) => svg.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerId: id, pointerType: 'touch', clientX: x, clientY: y, isPrimary: id === 11 }));
        ev('pointerdown', 11, cx - 30, cy); ev('pointerdown', 12, cx + 30, cy);
        for (let i = 1; i <= 5; i++) { ev('pointermove', 11, cx - 30 - i * 12, cy); ev('pointermove', 12, cx + 30 + i * 12, cy); }
        ev('pointerup', 11, cx - 90, cy); ev('pointerup', 12, cx + 90, cy);
        return { w0, w1: PLCF.airPlan.state().vb[2] };
      });
      await p.click('#apln [data-zoom=fit]');
      await p.setViewportSize({ width: 1280, height: 800 }); await p.waitForTimeout(300);
      // the air test, and its two charts
      await p.click('#ap-test');
      for (let k = 0; k < 50; k++) { await p.waitForTimeout(200); const t = await S(); if (!t.testing && t.last) { tested = t; break; } }
      await p.waitForTimeout(300);
      if (tested) tested.charts = await p.evaluate(() => document.querySelectorAll('#ap-side .pp-chart').length);
      await p.evaluate(() => { const c = document.querySelector('#ap-side .pp-chart'); if (c) c.scrollIntoView(); });
      await p.waitForTimeout(200);
      await p.screenshot({ path: path.join(OUT, 'air-tested.png') });
    });
    if (!s0 || !s0.open || s0.sys.runs.length || !s0.fail.some(t => /Put a compressor on C-1/.test(t))) notes.push('the air planner did not open on an empty system: ' + JSON.stringify(s0 && { open: s0.open, runs: s0.sys.runs.length, fail: s0.fail }));
    if (!sug || !sug.ok || sug.sys.runs.length !== 6 || !sug.sys.pads['C-1']) notes.push('the suggested system: ' + JSON.stringify(sug && { fail: sug.fail, runs: sug.sys.runs.length }));
    const f0 = sug && partOf(sug.sys, 'F-203'), f1 = lowered && partOf(lowered.sys, 'F-203'), f2 = raised && partOf(raised.sys, 'F-203');
    if (!f0 || !f1 || !f2 || !(Math.abs(f1.d - (f0.d - 0.05)) < 1e-6) || f2.d !== f0.d || !lowered.sel || lowered.sel.id !== 'F-203') notes.push('the sterile filter down and up in its drop: ' + JSON.stringify({ f0, f1, f2, sel: lowered && lowered.sel }));
    const draftSaved = await p.evaluate(() => JSON.stringify(PLCF.AIR.draft(PLCF.game.save.factory)));
    if (!raised || draftSaved !== JSON.stringify(raised.sys)) notes.push('the draft is not saved as you go');
    if (!pid || pid.tags !== 9 || !pid.bubble || !pid.line) notes.push('the P&ID: ' + JSON.stringify(pid));
    if (!peek || !peek.on || peek.draft < 50 || peek.mode !== 'orbit' || !peek.bar) notes.push('the 3D look: ' + JSON.stringify(peek));
    if (!pinch || !(pinch.w1 < pinch.w0 * 0.6)) notes.push('pinch to zoom: ' + JSON.stringify(pinch));
    if (!tested || !tested.last.pass || !(tested.last.low >= 5) || tested.charts !== 2) notes.push('the air test: ' + JSON.stringify(tested && { last: tested.last, charts: tested.charts }));
    // Put it in service: the game reloads with the line on your air
    const seen = new Set();
    await step('put the air in service', async () => {
      await p.click('#ap-install');
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(200); try { for (const t of await p.evaluate(() => [...document.querySelectorAll('#toasts .toast')].map(t => t.textContent))) seen.add(t); } catch (e) { /* reloading */ } if ([...seen].some(t => /compressed air is in service/.test(t))) break; }
      await p.waitForTimeout(800);
    });
    const live = await p.evaluate(() => { const G = PLCF.game, rt = G.LINE && G.LINE.air, L = G.scene.airLive, hits = G.scene.clickables.map(m => m.userData && m.userData.action).filter(a => /^(av|cm):/.test(a || '')); return { rt: !!rt, sum: rt ? rt.summary() : '', g: !!G.scene.airG, comps: L ? L.comps.length : 0, gauges: L ? L.gauges.length : 0, valves: L ? L.valves.length : 0, hits: hits.sort().join(), row: (PLCF.FACTORY.readout(G.save.factory).find(r => r[0] === 'Compressed air') || [])[1], open: PLCF.airPlan.isOpen() }; });
    if (![...seen].some(t => /compressed air is in service/.test(t))) notes.push('no toast after Put it in service: ' + [...seen].join(' | '));
    if (!live.rt || !live.g || live.comps !== 1 || live.gauges < 7 || live.valves !== 6 || live.hits !== 'av:HV-201,av:HV-202,av:HV-203,av:HV-204,av:HV-205,av:HV-206,cm:C-1' || live.row !== 'In service' || live.open) notes.push('after Put it in service: ' + JSON.stringify(live));
    // the line runs on it for 2 game minutes; HV-202 shut in the hall; C-1 switched off and back to Auto
    let made = null, shut = null, comp = null, panel = null;
    const run = n => p.evaluate(n => {
      const M = PLCF.game.MACHINES, F = PLCF.faults, ev = [];
      for (let i = 0; i < n; i++) for (const m of M) { m.plc.setInputs(F.elecIn(m, m.sim.inputs(), 0.01)); m.plc.setAnalog(PLCF.lx.ai(m.sim)); m.plc.scan(10); m.sim.applyOutputs(F.elecOut(m, m.plc.out(), 0.01)); m.sim.setAO(m.plc.AO); m.sim.step(0.01); for (const e of m.sim.events) ev.push(e); m.sim.events.length = 0; }
      const s = PLCF.game.LINE.stats, rt = PLCF.game.LINE.air; return { made: s.made, bad: s.bad, ev, sum: rt.summary(), p: rt.read('R-1').p };
    }, n);
    const toasts = () => p.evaluate(() => [...document.querySelectorAll('#toasts .toast')].map(t => t.textContent).join(' | '));
    await step('run on your air', async () => {
      await p.evaluate(() => PLCF.hmi.open(null)); await p.waitForTimeout(400);
      await p.evaluate(() => document.querySelector('#hm-lstart').click());
      for (let k = 0; k < 20 && !(await p.evaluate(() => PLCF.game.MACHINES.every(m => m.plc.out()[0]))); k++) await p.waitForTimeout(150);
      await p.evaluate(() => PLCF.hmi.close());
      made = await run(12000);
      // the compressor room, and the rinser's drop
      await p.evaluate(() => { const G = PLCF.game, S3 = G.scene, H = PLCF.FACTORY.HALL.comp; G.setMode('orbit'); S3.goal = null; Object.assign(S3.orbit, { theta: 2.7, phi: 1.05, radius: 9 }); S3.orbit.target.set((H.x0 + H.x1) / 2, 1, (H.z0 + H.z1) / 2); });
      await p.waitForTimeout(1500); await p.screenshot({ path: path.join(OUT, 'air-room-3d.png') });
      await p.evaluate(() => { const S3 = PLCF.game.scene, u = PLCF.AIR.ctxOf(PLCF.game.save.factory).users.find(x => x.id === 'rinser'); Object.assign(S3.orbit, { theta: 0.4, phi: 1.2, radius: 5 }); S3.orbit.target.set(u.x, 1.8, u.z); });
      await p.waitForTimeout(1500); await p.screenshot({ path: path.join(OUT, 'air-drop-3d.png') });
      await p.evaluate(() => PLCF.game.press('factory', 'av:HV-202', true)); await p.waitForTimeout(300);
      const said = await toasts();
      const r = await run(1500);
      shut = { valve: await p.evaluate(() => PLCF.game.LINE.air.valveOpen('HV-202')), said: /HV-202 shut: the Bottle unscrambler has no air now/.test(said), noAir: r.ev.filter(e => /No air at the Bottle unscrambler: a valve on its drop is shut/.test(e)).length, bar: await p.evaluate(() => PLCF.game.LINE.air.read('unscrambler').p) };
      await p.evaluate(() => PLCF.game.press('factory', 'av:HV-202', true)); await p.waitForTimeout(200);
      shut.reopened = await p.evaluate(() => PLCF.game.LINE.air.valveOpen('HV-202'));
      await p.evaluate(() => PLCF.game.press('factory', 'cm:C-1', true)); await p.waitForTimeout(200);
      const offSaid = /C-1 switched OFF/.test(await toasts()), p0 = (await run(10)).p, r2 = await run(3000);
      comp = { offSaid, mode: await p.evaluate(() => PLCF.game.LINE.air.read('C-1').mode), fell: p0 - r2.p, sum: r2.sum };
      // the air panel in the compressor room
      await p.evaluate(() => PLCF.factoryUI.open('air')); await p.waitForTimeout(700);
      panel = await p.evaluate(() => { const l = document.querySelector('#fc-airlive'); return { live: !!l, text: l ? l.textContent : '', rows: document.querySelectorAll('#fc-airlive tr').length, sw: !!document.querySelector('[data-cm="C-1"]') }; });
      await p.screenshot({ path: path.join(OUT, 'air-panel.png') });
      await p.evaluate(() => PLCF.factoryUI.close());
      await p.evaluate(() => PLCF.game.press('factory', 'cm:C-1', true)); await run(10);
      comp.back = await p.evaluate(() => PLCF.game.LINE.air.read('C-1').mode);
    });
    if (!made || !(made.made > 40) || made.bad || made.ev.some(e => /air/i.test(e)) || !/at the receiver, C-1 (loaded|unloaded)/.test(made.sum)) notes.push('the line run on your air: ' + JSON.stringify(made && { made: made.made, bad: made.bad, sum: made.sum, ev: made.ev.slice(0, 3) }));
    if (!shut || shut.valve !== 0 || !shut.said || shut.noAir !== 1 || shut.bar !== 0 || shut.reopened !== 1) notes.push('HV-202 shut in the hall: ' + JSON.stringify(shut));
    if (!comp || !comp.offSaid || comp.mode !== 'off' || !(comp.fell > 0.3) || !/C-1 off/.test(comp.sum) || comp.back !== 'auto') notes.push('C-1 switched off: ' + JSON.stringify(comp));
    if (!panel || !panel.live || !/R-1/.test(panel.text) || panel.rows < 7 || !panel.sw) notes.push('the air panel: ' + JSON.stringify(panel));
    // take it out of service: the rented compressor feeds the line again, the draft and its test stay
    let after = null;
    await step('take the air out of service', async () => {
      await p.click('#pipe-it'); await p.waitForTimeout(500);
      await p.click('#ppln [data-sys=air]'); await p.waitForTimeout(500);
      const st = await p.evaluate(() => document.querySelector('#ap-status').textContent);
      if (!/In service/.test(st)) notes.push('air planner status: ' + st);
      await p.evaluate(() => { document.querySelector('#ap-uninst').click(); document.querySelector('#ap-uninst').click(); });
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && PLCF.game.LINE && !PLCF.game.LINE.air))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(600);
      after = await p.evaluate(() => ({ rt: !!PLCF.game.LINE.air, g: !!PLCF.game.scene.airG, row: (PLCF.FACTORY.readout(PLCF.game.save.factory).find(r => r[0] === 'Compressed air') || [])[1] }));
    });
    if (!after || after.rt || after.g || after.row !== 'Passed its air test, not in service yet') notes.push('after taking it out of service: ' + JSON.stringify(after));
    await step('clear the job', async () => {
      await p.evaluate(() => PLCF.factoryUI.open('job')); await p.waitForTimeout(300);
      await p.evaluate(() => { document.querySelector('#fc-clear').click(); document.querySelector('#fc-clear').click(); });
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && !PLCF.game.save.factory && !PLCF.game.MACHINES.length))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(800);
      const c = await p.evaluate(() => ({ n: PLCF.game.MACHINES.length, job: !!PLCF.game.save.factory, open: PLCF.airPlan.isOpen(), air: !!PLCF.game.scene.airG }));
      if (c.n || c.job || c.open || c.air) notes.push('after clearing the job: ' + JSON.stringify(c));
    });
    const ok = !notes.length && errs.length === e0;
    if (!ok) fails++;
    console.log(`${ok ? 'ok  ' : 'FAIL'}  browser  air        suggested, a filter down and up, P&ID ${pid ? pid.tags : 0} tags, 3D look, pinch ${pinch ? (pinch.w0 / pinch.w1).toFixed(1) + 'x' : '?'}, test ${tested && tested.last.pass ? 'passed (' + tested.last.low.toFixed(2) + ' bar at the lowest machine)' : '?'}, in service, ${made ? `made ${made.made}` : 'not run'}, HV-202 shut ${shut && shut.noAir === 1 ? 'starves the unscrambler' : '?'}, C-1 off ${comp ? '-' + comp.fell.toFixed(2) + ' bar' : '?'}, out of service${notes.length ? ': ' + notes.join('; ') : ''}${errs.length > e0 ? ' ERRORS: ' + errs.slice(e0).join(' | ') : ''}`);
  }
  // your floor sump (Part 3c): the planner's plan and section, a test, Put it in service, the panel and hose in the hall
  if (part('sump')) {
    const e0 = errs.length, notes = [];
    await goPlant('factory');
    await p.click('[data-act=free]'); await p.waitForTimeout(1500);
    await p.evaluate(() => { if (!PLCF.factoryUI.isOpen() && !PLCF.game.save.factory) PLCF.factoryUI.open('job'); });
    if (await p.evaluate(() => PLCF.factoryUI.isOpen())) { await p.click('#fc-save'); await p.waitForTimeout(400); }
    if (!(await p.evaluate(() => !!(PLCF.game.save.factory && PLCF.game.save.factory.layout)))) {
      await p.click('#plan-line'); await p.waitForTimeout(400);
      await p.click('#fp-suggest'); await p.click('#fp-suggest'); await p.waitForTimeout(300);
      await p.click('#fp-build');
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && PLCF.game.LINE))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(1000);
    }
    const S = () => p.evaluate(() => { const s = PLCF.sumpPlan.state(); return { open: PLCF.sumpPlan.isOpen(), sys: JSON.parse(JSON.stringify(s.sys)), ok: s.C.ok, fail: s.C.checks.filter(c => !c.ok).map(c => c.text), view: s.view, testing: s.testing, fsel: s.fsel, last: s.last ? { pass: s.last.pass, lines: s.last.lines.filter(l => !l.pass).map(l => l.text) } : null }; });
    // a pointer event on an SVG at a point given in its own units (world metres in the plan, the section's metres)
    const ptr = (sel, type, x, y, id) => p.evaluate(([sel, type, x, y, id]) => {
      const svg = document.querySelector(sel.split(' ')[0]), el = document.querySelector(sel) || svg, pt = svg.createSVGPoint(); pt.x = x; pt.y = y;
      const c = pt.matrixTransform(svg.getScreenCTM());
      el.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: c.x, clientY: c.y, pointerId: id || 1, pointerType: 'mouse' }));
    }, [sel, type, x, y, id]);
    let s0 = null, placed = null, sug = null, dragged = null, moved = null, sec = null, fl = null, flBack = null, peek = null, tested = null;
    await step('drain the floor', async () => {
      await p.click('#pipe-it'); await p.waitForTimeout(500);
      await p.click('#ppln [data-sys=sump]'); await p.waitForTimeout(500);
      s0 = await S();
      await p.screenshot({ path: path.join(OUT, 'sump-empty.png') });
      // a tap on the floor north of the filler puts the pit there
      const st = await p.evaluate(() => PLCF.sumpPlan.state().ctx.start);
      await ptr('#sp-svg', 'pointerdown', st[0] + 0.2, st[1] - 2.6); await ptr('#sp-svg', 'pointerup', st[0] + 0.2, st[1] - 2.6);
      await p.waitForTimeout(300);
      placed = await S(); placed.want = [Math.round((st[0] + 0.2) * 2) / 2, Math.round((st[1] - 2.6) * 2) / 2];
      // the suggested sump (two taps: it replaces the pit just put in)
      await p.evaluate(() => { document.querySelector('#sp-suggest').click(); document.querySelector('#sp-suggest').click(); }); await p.waitForTimeout(400);
      sug = await S();
      await p.screenshot({ path: path.join(OUT, 'sump-plan.png') });
      // drag the pit a metre east, then back with the arrows on its card
      const pit = sug.sys.pit;
      await ptr('#sp-svg [data-drag=pit]', 'pointerdown', pit.x, pit.z, 3); await ptr('#sp-svg', 'pointermove', pit.x + 0.5, pit.z, 3); await ptr('#sp-svg', 'pointermove', pit.x + 1.0, pit.z, 3); await ptr('#sp-svg', 'pointerup', pit.x + 1.0, pit.z, 3);
      await p.waitForTimeout(300); dragged = await S();
      await p.click('#sp-side [data-mv="-0.5,0"]'); await p.waitForTimeout(150); await p.click('#sp-side [data-mv="-0.5,0"]'); await p.waitForTimeout(250);
      moved = await S();
      // the section: drag the LEAD float up 10 cm, then two taps on its minus button
      await p.click('#spln [data-view=sec]'); await p.waitForTimeout(400);
      sec = await p.evaluate(() => { const t = [...document.querySelectorAll('#sp-sec text')].map(x => x.textContent).join(' | '); return { floats: document.querySelectorAll('#sp-sec [data-float]').length, text: t }; });
      await p.screenshot({ path: path.join(OUT, 'sump-section.png') });
      const D = await p.evaluate(() => PLCF.SUMP.PITS[PLCF.sumpPlan.state().sys.pit.model].depth), lead = moved.sys.floats.lead;
      await ptr('#sp-sec [data-float=lead] .sp-fball', 'pointerdown', 0.5, D - lead, 4); await ptr('#sp-sec', 'pointermove', 0.5, D - lead - 0.06, 4); await ptr('#sp-sec', 'pointermove', 0.5, D - lead - 0.1, 4); await ptr('#sp-sec', 'pointerup', 0.5, D - lead - 0.1, 4);
      await p.waitForTimeout(300); fl = await S();
      await p.click('#sp-side [data-fl="lead,-0.05"]'); await p.waitForTimeout(150); await p.click('#sp-side [data-fl="lead,-0.05"]'); await p.waitForTimeout(250);
      flBack = await S();
      await p.click('#spln [data-view=plan]'); await p.waitForTimeout(300);
      // the draft in 3D
      await p.click('#sp-3d'); await p.waitForTimeout(1800);
      peek = await p.evaluate(() => { const S3 = PLCF.game.scene; return { on: PLCF.sumpPlan.peeking(), draft: S3.sumpDraft ? S3.sumpDraft.children.length : 0, mode: S3.mode, bar: !document.querySelector('#sp-peek').hidden }; });
      await p.screenshot({ path: path.join(OUT, 'sump-3d-draft.png') });
      await p.click('#sp-back'); await p.waitForTimeout(300);
      await p.setViewportSize({ width: 915, height: 412 }); await p.waitForTimeout(500);
      await p.click('#spln [data-zoom=fit]'); await p.waitForTimeout(200);
      await p.screenshot({ path: path.join(OUT, 'sump-phone.png') });
      await p.setViewportSize({ width: 1280, height: 800 }); await p.waitForTimeout(300);
      await p.click('#spln [data-zoom=fit]');
      // the hour's test and its two charts
      await p.click('#sp-test');
      for (let k = 0; k < 50; k++) { await p.waitForTimeout(200); const t = await S(); if (!t.testing && t.last) { tested = t; break; } }
      await p.waitForTimeout(300);
      if (tested) tested.charts = await p.evaluate(() => document.querySelectorAll('#sp-side .pp-chart').length);
      await p.evaluate(() => { const c = document.querySelector('#sp-side .pp-chart'); if (c) c.scrollIntoView({ block: 'center' }); });
      await p.waitForTimeout(200);
      await p.screenshot({ path: path.join(OUT, 'sump-tested.png') });
    });
    if (!s0 || !s0.open || s0.sys.pit || !s0.fail.some(t => /Put the sump pit in the floor/.test(t))) notes.push('the sump planner did not open empty: ' + JSON.stringify(s0 && { open: s0.open, pit: s0.sys.pit, fail: s0.fail }));
    if (!placed || !placed.sys.pit || placed.sys.pit.x !== placed.want[0] || placed.sys.pit.z !== placed.want[1]) notes.push('a tap on the floor: ' + JSON.stringify(placed && { pit: placed.sys.pit, want: placed.want }));
    if (!sug || !sug.ok || !sug.sys.pit || sug.sys.pump !== 'sd15') notes.push('the suggested sump: ' + JSON.stringify(sug && { fail: sug.fail, sys: sug.sys }));
    if (!dragged || !sug || dragged.sys.pit.x !== sug.sys.pit.x + 1 || !moved || moved.sys.pit.x !== sug.sys.pit.x) notes.push('dragging the pit: ' + JSON.stringify({ was: sug && sug.sys.pit, dragged: dragged && dragged.sys.pit, back: moved && moved.sys.pit }));
    if (!sec || sec.floats !== 4 || !/LEAD 80 cm/.test(sec.text) || !/trench comes in/.test(sec.text) || !/motor covered/.test(sec.text)) notes.push('the section: ' + JSON.stringify(sec));
    if (!fl || !moved || Math.abs(fl.sys.floats.lead - (moved.sys.floats.lead + 0.1)) > 1e-6 || fl.fsel !== 'lead' || !flBack || flBack.sys.floats.lead !== moved.sys.floats.lead) notes.push('the LEAD float up and down: ' + JSON.stringify({ was: moved && moved.sys.floats, up: fl && fl.sys.floats, back: flBack && flBack.sys.floats }));
    const draftSaved = await p.evaluate(() => JSON.stringify(PLCF.SUMP.draft(PLCF.game.save.factory)));
    if (!flBack || draftSaved !== JSON.stringify(flBack.sys)) notes.push('the draft is not saved as you go');
    if (!peek || !peek.on || peek.draft < 20 || peek.mode !== 'orbit' || !peek.bar) notes.push('the 3D look: ' + JSON.stringify(peek));
    if (!tested || !tested.last.pass || tested.charts !== 2) notes.push('the sump test: ' + JSON.stringify(tested && { last: tested.last, charts: tested.charts }));
    // Put it in service: the game reloads with your sump taking the water
    const seen = new Set();
    await step('put the sump in service', async () => {
      await p.click('#sp-install');
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(200); try { for (const t of await p.evaluate(() => [...document.querySelectorAll('#toasts .toast')].map(t => t.textContent))) seen.add(t); } catch (e) { /* reloading */ } if ([...seen].some(t => /floor sump is in service/.test(t))) break; }
      await p.waitForTimeout(800);
    });
    const live = await p.evaluate(() => { const G = PLCF.game, rt = G.LINE && G.LINE.sump, L = G.scene.sumpLive, hits = G.scene.clickables.map(m => m.userData && m.userData.action).filter(a => /^sh:/.test(a || '')).sort(); return { rt: !!rt, sum: rt ? rt.summary() : '', g: !!G.scene.sumpG, hoa: L ? L.hoa.length : 0, hits: hits.join(), row: (PLCF.FACTORY.readout(G.save.factory).find(r => r[0] === 'Floor sump') || [])[1], open: PLCF.sumpPlan.isOpen() }; });
    if (![...seen].some(t => /floor sump is in service/.test(t))) notes.push('no toast after Put it in service: ' + [...seen].join(' | '));
    if (!live.rt || !live.g || live.hoa !== 2 || live.hits !== 'sh:P-301,sh:P-302,sh:hose,sh:silence' || live.row !== 'In service' || live.open) notes.push('after Put it in service: ' + JSON.stringify(live));
    // in the hall: the hose on, P-301 off and back to Auto; the pit fills and a pump empties it
    let hall = null;
    const toasts = () => p.evaluate(() => [...document.querySelectorAll('#toasts .toast')].map(t => t.textContent).join(' | '));
    const run = n => p.evaluate(n => { const M = PLCF.game.MACHINES, F = PLCF.faults; for (let i = 0; i < n; i++) for (const m of M) { m.plc.setInputs(F.elecIn(m, m.sim.inputs(), 0.01)); m.plc.setAnalog(PLCF.lx.ai(m.sim)); m.plc.scan(10); m.sim.applyOutputs(F.elecOut(m, m.plc.out(), 0.01)); m.sim.setAO(m.plc.AO); m.sim.step(0.01); m.sim.events.length = 0; } const rt = PLCF.game.LINE.sump; return { h: rt.st.h, sum: rt.summary() }; }, n);
    await step('the sump in the hall', async () => {
      await p.evaluate(() => PLCF.game.press('factory', 'sh:hose', true)); await p.waitForTimeout(200);
      const hoseSaid = /Washdown hose on/.test(await toasts());
      const h0 = (await run(10)).h, r1 = await run(3000);
      await p.evaluate(() => PLCF.game.press('factory', 'sh:P-301', true)); await p.waitForTimeout(200);
      const offSaid = /P-301 switched OFF/.test(await toasts()), mode = await p.evaluate(() => PLCF.game.LINE.sump.read('P-301').hoa);
      await p.evaluate(() => { PLCF.game.press('factory', 'sh:P-301', true); PLCF.game.press('factory', 'sh:P-301', true); }); await p.waitForTimeout(200);
      const back = await p.evaluate(() => PLCF.game.LINE.sump.read('P-301').hoa);
      // let it fill to LEAD: the lead pump starts and pumps it back down (fast forward the sump alone)
      const cyc = await p.evaluate(() => { const rt = PLCF.game.LINE.sump, L = PLCF.game.LINE; let ran = false; for (let i = 0; i < 12000; i++) { rt.step(0.1, L); if (rt.st.run[0] || rt.st.run[1]) ran = true; } return { ran, h: rt.st.h, starts: rt.st.starts[0].length + rt.st.starts[1].length }; });
      await p.evaluate(() => PLCF.game.press('factory', 'sh:hose', true));
      {
        await p.evaluate(() => { const G = PLCF.game, S3 = G.scene, rt = G.LINE.sump, pn = rt.g.panel; G.setMode('orbit'); S3.goal = null; Object.assign(S3.orbit, { theta: Math.atan2(pn.face[0], pn.face[1]) + 0.5, phi: 1.15, radius: 4.2 }); S3.orbit.target.set(pn.x, 1.1, pn.z); });
        await p.waitForTimeout(1500); await p.screenshot({ path: path.join(OUT, 'sump-panel-3d.png') });
        await p.evaluate(() => { const S3 = PLCF.game.scene, rt = PLCF.game.LINE.sump; Object.assign(S3.orbit, { theta: 0.6, phi: 0.95, radius: 9 }); S3.orbit.target.set((rt.g.pit.x + rt.ctx.start[0]) / 2, 0.8, (rt.g.pit.z + rt.ctx.start[1]) / 2); });
        await p.waitForTimeout(1500); await p.screenshot({ path: path.join(OUT, 'sump-pit-3d.png') });
      }
      hall = { hoseSaid, rose: r1.h - h0, offSaid, mode, back, cyc };
    });
    if (!hall || !hall.hoseSaid || !(hall.rose > 0.01) || !hall.offSaid || hall.mode !== 'off' || hall.back !== 'auto' || !hall.cyc.ran || !(hall.cyc.starts >= 1)) notes.push('the sump in the hall: ' + JSON.stringify(hall));
    // take it out of service: a contractor's pump again, the draft and its test stay
    let after = null;
    await step('take the sump out of service', async () => {
      await p.click('#pipe-it'); await p.waitForTimeout(500);
      await p.click('#ppln [data-sys=sump]'); await p.waitForTimeout(500);
      const st = await p.evaluate(() => document.querySelector('#sp-status').textContent);
      if (!/In service/.test(st)) notes.push('sump planner status: ' + st);
      await p.evaluate(() => { document.querySelector('#sp-uninst').click(); document.querySelector('#sp-uninst').click(); });
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && PLCF.game.LINE && !PLCF.game.LINE.sump))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(600);
      after = await p.evaluate(() => ({ rt: !!PLCF.game.LINE.sump, g: !!PLCF.game.scene.sumpG, row: (PLCF.FACTORY.readout(PLCF.game.save.factory).find(r => r[0] === 'Floor sump') || [])[1] }));
    });
    if (!after || after.rt || after.g || after.row !== 'Passed its sump test, not in service yet') notes.push('after taking it out of service: ' + JSON.stringify(after));
    await step('clear the job', async () => {
      await p.evaluate(() => PLCF.factoryUI.open('job')); await p.waitForTimeout(300);
      await p.evaluate(() => { document.querySelector('#fc-clear').click(); document.querySelector('#fc-clear').click(); });
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && !PLCF.game.save.factory && !PLCF.game.MACHINES.length))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(800);
      const c = await p.evaluate(() => ({ n: PLCF.game.MACHINES.length, job: !!PLCF.game.save.factory, open: PLCF.sumpPlan.isOpen(), sump: !!PLCF.game.scene.sumpG }));
      if (c.n || c.job || c.open || c.sump) notes.push('after clearing the job: ' + JSON.stringify(c));
    });
    const ok = !notes.length && errs.length === e0;
    if (!ok) fails++;
    console.log(`${ok ? 'ok  ' : 'FAIL'}  browser  sump       tap to place, suggested, drag the pit, LEAD float up and down in the section, 3D look, test ${tested && tested.last.pass ? 'passed' : '?'}, in service, hose and HOA in the hall${hall && hall.cyc ? ` (${hall.cyc.starts} pump starts)` : ''}, out of service${ok ? '' : ': ' + notes.concat(errs.slice(e0)).join(' | ')}`);
  }
  // your control panels (Part 4a): the filler's panel from the maker's drawing, a wire on the wrong terminal by tapping, the failed
  // I/O checkout, the wiring table, a passed test, Put it in service, the line runs on it, the prints, out of service
  if (part('panel')) {
    const e0 = errs.length, notes = [];
    await goPlant('factory');
    await p.click('[data-act=free]'); await p.waitForTimeout(1500);
    await p.evaluate(() => { if (!PLCF.factoryUI.isOpen() && !PLCF.game.save.factory) PLCF.factoryUI.open('job'); });
    if (await p.evaluate(() => PLCF.factoryUI.isOpen())) { await p.click('#fc-save'); await p.waitForTimeout(400); }
    if (!(await p.evaluate(() => !!(PLCF.game.save.factory && PLCF.game.save.factory.layout)))) {
      await p.click('#plan-line'); await p.waitForTimeout(400);
      await p.click('#fp-suggest'); await p.click('#fp-suggest'); await p.waitForTimeout(300);
      await p.click('#fp-build');
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && PLCF.game.LINE))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(1000);
    }
    const S = () => p.evaluate(() => { const s = PLCF.panelPlan.state(); return { open: PLCF.panelPlan.isOpen(), type: s.type, view: s.view, sel: s.sel, w: Object.assign({}, s.sys.w), f2: s.sys.f2, status: document.querySelector('#cp-status').textContent, last: s.last ? { pass: s.last.pass, rows: s.last.checkout.rows.filter(r => !r.ok).map(r => r.text), runs: s.last.runs.map(r => r.pass) } : null }; });
    // a tap on a part of the drawing, where it is on screen
    const tapAt = sel => p.evaluate(sel => { const g = document.querySelector(sel), r = g.getBoundingClientRect(); for (const t of ['pointerdown', 'pointerup']) g.dispatchEvent(new PointerEvent(t, { bubbles: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, pointerId: 1, pointerType: 'mouse' })); }, sel);
    const waitTest = async () => { for (let k = 0; k < 60; k++) { await p.waitForTimeout(250); if (await p.evaluate(() => !PLCF.panelPlan.state().testing)) break; } await p.waitForTimeout(200); };
    let s0 = null, maker = null, wrong = null, failed = null, table = null, passed = null;
    await step('wire the machines', async () => {
      await p.evaluate(() => PLCF.factoryUI.open('job')); await p.waitForTimeout(300);
      await p.click('#fc-wire'); await p.waitForTimeout(500);
      s0 = await S();
      await p.selectOption('#cp-mach', 'filler'); await p.waitForTimeout(300);
      await p.click('#cp-start'); await p.waitForTimeout(400);
      maker = await S();
      await p.screenshot({ path: path.join(OUT, 'panel-maker.png') });
      // tap PE1's black wire, then X1-5: the eye's signal on the next machine's handshake terminal
      await tapAt('[data-w="PE_FILL:o"] .cp-stubhit'); await p.waitForTimeout(200);
      const picked = (await S()).sel;
      await tapAt('[data-t="X5"] rect'); await p.waitForTimeout(300);
      wrong = await S(); wrong.picked = picked; wrong.badge = await p.evaluate(() => document.querySelectorAll('#cp-svg .cp-warn').length);
      await p.screenshot({ path: path.join(OUT, 'panel-wrong.png') });
      await p.click('#cp-test'); await waitTest();
      failed = await S();
      await p.screenshot({ path: path.join(OUT, 'panel-failed.png') });
      // the wiring table: back on X1-3, and F2 down to 1 A
      await p.click('[data-view=table]'); await p.waitForTimeout(300);
      await p.selectOption('[data-ws="PE_FILL:o"]', 'X3'); await p.waitForTimeout(300);
      await p.click('#cp-side [data-f2="1"]'); await p.waitForTimeout(300);
      table = await S();
      await p.screenshot({ path: path.join(OUT, 'panel-table.png') });
      await p.click('#cp-test'); await waitTest();
      passed = await S();
      await p.evaluate(() => { const h = document.querySelector('#cp-results'); if (h) h.scrollIntoView(); }); await p.waitForTimeout(200);
      await p.screenshot({ path: path.join(OUT, 'panel-passed.png') });
      await p.setViewportSize({ width: 412, height: 870 }); await p.waitForTimeout(400);
      await p.screenshot({ path: path.join(OUT, 'panel-phone-table.png') });
      await p.click('[data-view=panel]'); await p.waitForTimeout(300);
      await p.screenshot({ path: path.join(OUT, 'panel-phone.png') });
      await p.setViewportSize({ width: 1280, height: 800 }); await p.waitForTimeout(300);
    });
    if (!s0 || !s0.open || s0.type !== 'unscrambler' || Object.keys(s0.w).length || !/check/.test(s0.status)) notes.push('the planner did not open empty on the first machine: ' + JSON.stringify(s0));
    if (!maker || maker.type !== 'filler' || Object.keys(maker.w).length !== 25 || !/Ready to test/.test(maker.status)) notes.push('the maker\'s drawing: ' + JSON.stringify(maker && { n: Object.keys(maker.w).length, status: maker.status }));
    if (!wrong || wrong.picked !== 'PE_FILL:o' || wrong.w['PE_FILL:o'] !== 'X5' || wrong.sel || wrong.badge !== 1) notes.push('tap a wire, tap a terminal: ' + JSON.stringify(wrong && { picked: wrong.picked, to: wrong.w['PE_FILL:o'], badge: wrong.badge }));
    if (!failed || !failed.last || failed.last.pass || !failed.last.rows.some(t => /DS_READY \(Pt07\) change instead/.test(t)) || failed.last.runs.length) notes.push('the failed test: ' + JSON.stringify(failed && failed.last));
    if (!table || table.w['PE_FILL:o'] !== 'X3' || table.f2 !== 1) notes.push('the wiring table: ' + JSON.stringify(table && { to: table.w['PE_FILL:o'], f2: table.f2 }));
    if (!passed || !passed.last || !passed.last.pass || !passed.last.runs.length || !passed.last.runs.every(Boolean) || !/Passed its test/.test(passed.status)) notes.push('the passed test: ' + JSON.stringify(passed && { last: passed.last, status: passed.status }));
    // Put it in service: the game reloads with the filler on your panel
    const seen = new Set();
    await step('put the panel in service', async () => {
      await p.click('#cp-install');
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(200); try { for (const t of await p.evaluate(() => [...document.querySelectorAll('#toasts .toast')].map(t => t.textContent))) seen.add(t); } catch (e) { /* reloading */ } if ([...seen].some(t => /runs on your control panel now/.test(t))) break; }
      await p.waitForTimeout(800);
    });
    if (![...seen].some(t => /runs on your control panel now: PS1 5 A, F2 1 A, F3 4 A/.test(t))) notes.push('no toast after Put it in service: ' + [...seen].join(' | '));
    let live = null;
    await step('the line on your panel', async () => {
      await p.evaluate(() => PLCF.hmi.open(null)); await p.waitForTimeout(500);
      await p.evaluate(() => document.querySelector('#hm-lstart').click()); await p.waitForTimeout(800);
      await p.evaluate(() => PLCF.hmi.close());
      // the line starts in the game's own loop: wait for it before fast-forwarding
      for (let k = 0; k < 25; k++) { if (await p.evaluate(() => PLCF.game.LINE.stats.start != null)) break; await p.waitForTimeout(200); }
      live = await p.evaluate(() => {
        const G = PLCF.game, M = G.MACHINES, F = PLCF.faults, m = M.find(x => x.st === 'filler');
        for (let i = 0; i < 9000; i++) for (const x of M) { x.plc.setInputs(F.elecIn(x, x.sim.inputs(), 0.01)); x.plc.setAnalog(F.elecAI(x, PLCF.lx.ai(x.sim))); x.plc.scan(10); x.sim.applyOutputs(F.elecOut(x, x.plc.out(), 0.01)); x.sim.setAO(x.plc.AO); x.sim.step(0.01); }
        for (const x of M) x.sim.events.length = 0;
        return { panel: !!m.panel, f2: m.panel && m.panel.f2, others: M.filter(x => x.panel).length, made: G.LINE.stats.made, ro: (G.readout(m).find(r => r[0] === 'Control panel') || [])[1], row: (PLCF.FACTORY.readout(G.save.factory).find(r => r[0] === 'Machine panels') || [])[1], v: PLCF.wiring.measure(m, '200', '0V', 'V').text };
      });
      await p.evaluate(() => PLCF.prints.open(PLCF.game.MACHINES.find(x => x.st === 'filler'))); await p.waitForTimeout(500);
      live.print = await p.evaluate(() => /F2\s+1 A/.test(document.querySelector('#prints').textContent));
      await p.evaluate(() => PLCF.prints.close());
    });
    if (!live || !live.panel || live.f2 !== 1 || live.others !== 1 || !(live.made > 10) || live.ro !== 'Wired by you' || live.row !== '1 of 7 wired by you, the rest by the machine maker' || live.v !== '24.1 V DC' || !live.print) notes.push('the line on your panel: ' + JSON.stringify(live));
    let after = null;
    await step('take the panel out of service', async () => {
      await p.evaluate(() => PLCF.panelPlan.open('filler')); await p.waitForTimeout(400);
      const st = await p.evaluate(() => document.querySelector('#cp-status').textContent);
      if (!/In service/.test(st)) notes.push('panel planner status: ' + st);
      await p.evaluate(() => { document.querySelector('#cp-uninst').click(); document.querySelector('#cp-uninst').click(); });
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && PLCF.game.LINE && !PLCF.game.MACHINES.find(x => x.st === 'filler').panel))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(600);
      after = await p.evaluate(() => ({ panel: !!PLCF.game.MACHINES.find(x => x.st === 'filler').panel, row: (PLCF.FACTORY.readout(PLCF.game.save.factory).find(r => r[0] === 'Machine panels') || [])[1] }));
    });
    if (!after || after.panel || after.row !== 'The machine maker\'s (1 of yours planned)') notes.push('after taking it out of service: ' + JSON.stringify(after));
    await step('clear the job', async () => {
      await p.evaluate(() => PLCF.factoryUI.open('job')); await p.waitForTimeout(300);
      await p.evaluate(() => { document.querySelector('#fc-clear').click(); document.querySelector('#fc-clear').click(); });
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && !PLCF.game.save.factory && !PLCF.game.MACHINES.length))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(800);
      const c = await p.evaluate(() => ({ n: PLCF.game.MACHINES.length, job: !!PLCF.game.save.factory, open: PLCF.panelPlan.isOpen() }));
      if (c.n || c.job || c.open) notes.push('after clearing the job: ' + JSON.stringify(c));
    });
    const ok = !notes.length && errs.length === e0;
    if (!ok) fails++;
    console.log(`${ok ? 'ok  ' : 'FAIL'}  browser  panel      the filler's panel from the maker's drawing, a wire tapped onto X1-5 and the failed checkout, the wiring table, test ${passed && passed.last && passed.last.pass ? 'passed' : '?'}, in service${live ? ` (the line made ${live.made} bottles on it)` : ''}, its prints, out of service${ok ? '' : ': ' + notes.concat(errs.slice(e0)).join(' | ')}`);
  }
  // your 480 V side (Part 4c): "Power it" on the job panel, with the product piping, the air and the sump in service; the makers'
  // drawings, a motor card (a 24 V DC coil on the pump's 120 V burns out on the bump), a feeder card, "Size it for me" for an
  // Apprentice, a test that finds the motors running backwards, two leads swapped on each, a passed test, Put it in service, MSB-1
  // with your feeders and its meter, the line on your feeders, the prints, out of service
  if (part('power')) {
    const e0 = errs.length, notes = [];
    await goPlant('factory');
    await p.click('[data-act=free]'); await p.waitForTimeout(1500);
    await p.evaluate(() => { if (!PLCF.factoryUI.isOpen() && !PLCF.game.save.factory) PLCF.factoryUI.open('job'); });
    if (await p.evaluate(() => PLCF.factoryUI.isOpen())) { await p.click('#fc-save'); await p.waitForTimeout(400); }
    const waitLine = async () => { for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && PLCF.game.LINE))) break; } catch (e) { /* reloading */ } } await p.waitForTimeout(1000); };
    if (!(await p.evaluate(() => !!(PLCF.game.save.factory && PLCF.game.save.factory.layout)))) {
      await p.click('#plan-line'); await p.waitForTimeout(400);
      await p.click('#fp-suggest'); await p.click('#fp-suggest'); await p.waitForTimeout(300);
      await p.click('#fp-build'); await waitLine();
    }
    // the product piping, the air and the sump in service, the way their own tests put them in (then the game reloads)
    await step('utilities in service', async () => {
      await p.evaluate(() => {
        const f = PLCF.game.save.factory, PI = PLCF.PIPE, A = PLCF.AIR, S = PLCF.SUMP;
        let c = PI.ctxOf(f), s = PI.suggest(c); PI.setDraft(f, s); PI.saveTest(f, PI.commission(s, c)); PI.install(f, c);
        c = A.ctxOf(f); s = A.suggest(c); A.setDraft(f, s); A.saveTest(f, A.commission(s, c)); A.install(f, c);
        c = S.ctxOf(f); s = S.suggest(c); S.setDraft(f, s); S.saveTest(f, S.commission(s, c)); S.install(f, c);
        PLCF.game.persist(); sessionStorage.setItem('plcfactory.boot', 'play'); location.reload();
      }).catch(() => { /* the page reloads */ });
      await waitLine();
    });
    const S = () => p.evaluate(() => { const s = PLCF.pwrPlan.state(); return { open: PLCF.pwrPlan.isOpen(), sel: s.sel, br: Object.keys(s.sys.br).length, fd: Object.keys(s.sys.fd).length, status: document.querySelector('#wp-status').textContent,
      users: document.querySelectorAll('#wp-svg [data-sel^="u:"]').length, motors: document.querySelectorAll('#wp-svg [data-sel^="m:"]').length, bump: (document.querySelector('#wp-side .mb-meas') || {}).textContent || '',
      last: s.last ? { pass: s.last.pass, lines: s.last.lines.map(l => (l.pass ? '' : 'x ') + l.text) } : null }; });
    const waitTest = async () => { for (let k = 0; k < 80; k++) { await p.waitForTimeout(250); if (await p.evaluate(() => !PLCF.pwrPlan.state().testing)) break; } await p.waitForTimeout(200); };
    let s0 = null, mk = null, pump = null, feed = null, sized = null, failed = null, passed = null, back = [];
    await step('power it', async () => {
      await p.evaluate(() => PLCF.factoryUI.open('job')); await p.waitForTimeout(300);
      await p.click('#fc-power'); await p.waitForTimeout(500);
      s0 = await S(); s0.size = await p.evaluate(() => !!document.querySelector('#wp-size'));
      await p.screenshot({ path: path.join(OUT, 'power-empty.png') });
      await p.click('#wp-makers'); await p.waitForTimeout(300);
      mk = await S();
      // P-101's starter by hand: time-delay fuses, a contactor with a 24 V DC coil, its overload at the nameplate FLA; bump it
      await p.click('#wp-svg [data-sel="m:pump:P-101"]'); await p.waitForTimeout(300);
      for (const sel of ['[data-prot="tdf"]', '[data-pa="6"]', '[data-st="dol"]', '[data-k="C09"]', '[data-coil="dc24"]', '[data-ol="E1C"]']) { await p.click('#wp-side ' + sel); await p.waitForTimeout(150); }
      await p.fill('#wp-dial', '3.06'); await p.press('#wp-dial', 'Enter'); await p.evaluate(() => document.querySelector('#wp-dial').dispatchEvent(new Event('change'))); await p.waitForTimeout(200);
      await p.click('#wp-bump'); await p.waitForTimeout(200);
      pump = await S(); pump.dial = await p.evaluate(() => PLCF.pwrPlan.state().sys.br['pump:P-101'].dial);
      await p.screenshot({ path: path.join(OUT, 'power-motor.png') });
      await p.click('#wp-side [data-coil="ac120"]'); await p.waitForTimeout(150); await p.click('#wp-bump'); await p.waitForTimeout(200);
      pump.after = (await S()).bump;
      // the filler's feeder by hand
      await p.click('#wp-svg [data-sel="u:mach:filler"]'); await p.waitForTimeout(300);
      for (const sel of ['[data-sp="3"]', '[data-br="15"]', '[data-awg="14"]']) { await p.click('#wp-side ' + sel); await p.waitForTimeout(150); }
      feed = await p.evaluate(() => ({ fd: PLCF.pwrPlan.state().sys.fd['mach:filler'], checks: [...document.querySelectorAll('#wp-side .fp-checks li')].map(li => li.className + ' ' + li.textContent) }));
      await p.screenshot({ path: path.join(OUT, 'power-feeder.png') });
      // an Apprentice gets "Size it for me" (twice: it replaces what is there)
      await p.evaluate(() => { const pr = PLCF.profiles.current(); PLCF.profiles.update(pr.id, { diff: 'apprentice' }); PLCF.pwrPlan.close(); PLCF.pwrPlan.open(); }); await p.waitForTimeout(300);
      await p.click('#wp-size'); await p.waitForTimeout(150); await p.click('#wp-size'); await p.waitForTimeout(300);
      sized = await S();
      await p.click('#wp-test'); await waitTest();
      failed = await S();
      await p.screenshot({ path: path.join(OUT, 'power-failed.png') });
      // swap two leads on every motor that ran backwards
      back = await p.evaluate(() => { const s = PLCF.pwrPlan.state(); return Object.keys(s.last.motors).filter(id => s.last.motors[id].bump.dir < 0); });
      for (const id of back) { await p.click(`#wp-svg [data-sel="m:${id}"]`); await p.waitForTimeout(200); await p.click('#wp-side [data-ld="213"]'); await p.waitForTimeout(150); await p.click('#wp-bump'); await p.waitForTimeout(150); }
      await p.click('#wp-back'); await p.waitForTimeout(200);
      await p.click('#wp-test'); await waitTest();
      passed = await S();
      await p.screenshot({ path: path.join(OUT, 'power-passed.png') });
      await p.setViewportSize({ width: 412, height: 870 }); await p.waitForTimeout(400);
      await p.screenshot({ path: path.join(OUT, 'power-phone.png') });
      await p.setViewportSize({ width: 1280, height: 800 }); await p.waitForTimeout(300);
    });
    if (!s0 || !s0.open || s0.br || s0.fd || s0.users !== 11 || s0.motors !== 9 || s0.size || !/checks? to fix/.test(s0.status)) notes.push('the planner did not open empty with 11 feeders and 9 motors (no Size it for me at Technician): ' + JSON.stringify(s0));
    if (!mk || mk.br !== 8 || mk.fd) notes.push('the makers\' drawings: ' + JSON.stringify(mk && { br: mk.br, fd: mk.fd }));
    if (!pump || pump.sel !== 'm:pump:P-101' || !/coil burnt out/.test(pump.bump) || pump.dial !== 3.06 || !/P-101 bumped/.test(pump.after)) notes.push('P-101 by hand: ' + JSON.stringify(pump));
    if (!feed || feed.fd.sp !== 3 || feed.fd.a !== 15 || feed.fd.awg !== '14' || !feed.checks.length || feed.checks.some(c => !/^y /.test(c))) notes.push('the filler\'s feeder: ' + JSON.stringify(feed));
    if (!sized || sized.br !== 9 || sized.fd !== 11 || !/Ready to test/.test(sized.status)) notes.push('size it for me: ' + JSON.stringify(sized && { br: sized.br, fd: sized.fd, status: sized.status }));
    if (!failed || !failed.last || failed.last.pass || !failed.last.lines.some(l => /^x Bumped every motor: .*run backwards/.test(l)) || back.length < 2) notes.push('the failed test: ' + JSON.stringify(failed && failed.last) + ' backwards ' + back.join());
    if (!passed || !passed.last || !passed.last.pass || !/Passed its test/.test(passed.status)) notes.push('the passed test: ' + JSON.stringify(passed && { last: passed.last, status: passed.status }));
    // Put it in service: the game reloads on your feeders
    const seen = new Set();
    await step('put the 480 V side in service', async () => {
      await p.click('#wp-install');
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(200); try { for (const t of await p.evaluate(() => [...document.querySelectorAll('#toasts .toast')].map(t => t.textContent))) seen.add(t); } catch (e) { /* reloading */ } if ([...seen].some(t => /480 V side is in service/.test(t))) break; }
      await p.waitForTimeout(800);
    });
    if (![...seen].some(t => /Your 480 V side is in service: 11 feeders from MSB-1/.test(t))) notes.push('no toast after Put it in service: ' + [...seen].join(' | '));
    let live = null;
    await step('the line on your feeders', async () => {
      await p.evaluate(() => PLCF.hmi.open(null)); await p.waitForTimeout(500);
      await p.evaluate(() => document.querySelector('#hm-lstart').click()); await p.waitForTimeout(800);
      await p.evaluate(() => PLCF.hmi.close());
      for (let k = 0; k < 25; k++) { if (await p.evaluate(() => PLCF.game.LINE.stats.start != null)) break; await p.waitForTimeout(200); }
      live = await p.evaluate(() => {
        const G = PLCF.game, M = G.MACHINES, F = PLCF.faults;
        for (let i = 0; i < 9000; i++) for (const x of M) { x.plc.setInputs(F.elecIn(x, x.sim.inputs(), 0.01)); x.plc.setAnalog(F.elecAI(x, PLCF.lx.ai(x.sim))); x.plc.scan(10); x.sim.applyOutputs(F.elecOut(x, x.plc.out(), 0.01)); x.sim.setAO(x.plc.AO); x.sim.step(0.01); }
        for (const x of M) x.sim.events.length = 0;
        const load = PLCF.PWR.liveLoad(M, G.save.factory, G.LINE);
        return { mcc: M.filter(x => x.mcc).length, made: G.LINE.stats.made, amps: load ? load.amps[0] : 0, row: (PLCF.FACTORY.readout(G.save.factory).find(r => r[0] === '480 V power') || [])[1],
          trips: M.filter(x => x.pwr && Object.values(x.pwr.br || {}).some(b => b.trip)).map(x => x.id) };
      });
      await p.evaluate(() => PLCF.factoryUI.open('msb')); await p.waitForTimeout(600);
      live.msb = await p.evaluate(() => ({ lead: (document.querySelector('#fac .fc-lead') || {}).textContent || '', rows: [...document.querySelectorAll('#fac .fc-feed tbody tr')].filter(tr => !/Space, no breaker/.test(tr.textContent)).length, meter: (document.querySelector('#fc-meter') || {}).textContent || '' }));
      await p.screenshot({ path: path.join(OUT, 'power-msb.png') });
      await p.evaluate(() => PLCF.factoryUI.close());
      await check3d('your 480 V side');
      await p.evaluate(() => PLCF.cabinet.open(PLCF.game.MACHINES.find(x => x.st === 'palletizer'), 'pw:1')); await p.waitForTimeout(600); await p.screenshot({ path: path.join(OUT, 'power-panel3d.png') }); await p.evaluate(() => PLCF.cabinet.close());
      await p.evaluate(() => { PLCF.prints.open(PLCF.game.MACHINES.find(x => x.st === 'palletizer')); document.querySelector('#prints [data-sh="1"]').click(); }); await p.waitForTimeout(500);
      live.print = await p.evaluate(() => document.querySelector('#prints').textContent.replace(/\s+/g, ' '));
      await p.screenshot({ path: path.join(OUT, 'power-prints.png') });
      await p.evaluate(() => PLCF.prints.close());
    });
    if (!live || live.mcc !== 7 || !(live.made > 10) || !(live.amps > 1) || !/^Yours: 11 feeders/.test(live.row || '') || live.trips.length || !/11 of its 18 feeder spaces/.test(live.msb.lead) || live.msb.rows !== 11 || !/set 1\.5 A/.test(live.print) || !/FROM MSB-1 F\d+ \(15 A\), \d+ M OF 14 AWG/.test(live.print) || !/0\.55 kW FLA 1\.5 A/.test(live.print)) notes.push('the line on your feeders: ' + JSON.stringify(live && Object.assign({}, live, { print: (live.print || '').slice(0, 200) })));
    let after = null;
    await step('take it out of service', async () => {
      await p.evaluate(() => PLCF.pwrPlan.open()); await p.waitForTimeout(400);
      const st = await p.evaluate(() => document.querySelector('#wp-status').textContent);
      if (!/In service/.test(st)) notes.push('power planner status: ' + st);
      await p.evaluate(() => { document.querySelector('#wp-uninst').click(); document.querySelector('#wp-uninst').click(); });
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && PLCF.game.LINE && !PLCF.game.MACHINES.some(x => x.mcc)))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(600);
      after = await p.evaluate(() => ({ mcc: PLCF.game.MACHINES.filter(x => x.mcc).length, row: (PLCF.FACTORY.readout(PLCF.game.save.factory).find(r => r[0] === '480 V power') || [])[1] }));
    });
    if (!after || after.mcc || after.row !== 'Temporary feeds (yours is planned)') notes.push('after taking it out of service: ' + JSON.stringify(after));
    await step('clear the job', async () => {
      await p.evaluate(() => { const pr = PLCF.profiles.current(); PLCF.profiles.update(pr.id, { diff: 'technician' }); });
      await p.evaluate(() => PLCF.factoryUI.open('job')); await p.waitForTimeout(300);
      await p.evaluate(() => { document.querySelector('#fc-clear').click(); document.querySelector('#fc-clear').click(); });
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && !PLCF.game.save.factory && !PLCF.game.MACHINES.length))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(800);
      const c = await p.evaluate(() => ({ n: PLCF.game.MACHINES.length, job: !!PLCF.game.save.factory, open: PLCF.pwrPlan.isOpen() }));
      if (c.n || c.job || c.open) notes.push('after clearing the job: ' + JSON.stringify(c));
    });
    const ok = !notes.length && errs.length === e0;
    if (!ok) fails++;
    console.log(`${ok ? 'ok  ' : 'FAIL'}  browser  power      11 feeders and 9 motors, the makers' drawings, P-101's coil burnt on the bump, a feeder by hand, sized for an Apprentice, ${back.length} motors backwards then swapped, test ${passed && passed.last && passed.last.pass ? 'passed' : '?'}, in service${live ? ` (the line made ${live.made} bottles, MSB-1 reads ${live.amps.toFixed(1)} A)` : ''}, the prints, out of service${ok ? '' : ': ' + notes.concat(errs.slice(e0)).join(' | ')}`);
  }
  // your safety circuits (Part 4d): the guard doors in the hall (the capper's stops it, RESET and START run it again);
  // "Make it safe" on the job panel: the capper's circuit empty, the makers' drawing, GS1 landed on the E-stop's input and
  // the failed bench test, a SensaGuard and the passed test, phone size, Put it in service (the boot toast), the door with
  // the SensaGuard on the line, its prints and the cabinet's Safety tab, out of service
  if (part('safe')) {
    const e0 = errs.length, notes = [];
    await goPlant('factory');
    await p.click('[data-act=free]'); await p.waitForTimeout(1500);
    await p.evaluate(() => { if (!PLCF.factoryUI.isOpen() && !PLCF.game.save.factory) PLCF.factoryUI.open('job'); });
    if (await p.evaluate(() => PLCF.factoryUI.isOpen())) { await p.click('#fc-save'); await p.waitForTimeout(400); }
    const waitLine = async () => { for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && PLCF.game.LINE))) break; } catch (e) { /* reloading */ } } await p.waitForTimeout(1000); };
    if (!(await p.evaluate(() => !!(PLCF.game.save.factory && PLCF.game.save.factory.layout)))) {
      await p.click('#plan-line'); await p.waitForTimeout(400);
      await p.click('#fp-suggest'); await p.click('#fp-suggest'); await p.waitForTimeout(300);
      await p.click('#fp-build'); await waitLine();
    }
    // the line from the central HMI, then n seconds of game time at once; press = a button or the door on the capper
    const startLine = async () => {
      await p.evaluate(() => PLCF.hmi.open(null)); await p.waitForTimeout(500);
      await p.evaluate(() => document.querySelector('#hm-lstart').click()); await p.waitForTimeout(800);
      await p.evaluate(() => PLCF.hmi.close());
      for (let k = 0; k < 25; k++) { if (await p.evaluate(() => PLCF.game.LINE.stats.start != null)) break; await p.waitForTimeout(200); }
    };
    const run = secs => p.evaluate(n => {
      const M = PLCF.game.MACHINES, F = PLCF.faults;
      for (let i = 0; i < n; i++) for (const x of M) { x.plc.setInputs(F.elecIn(x, x.sim.inputs(), 0.01)); x.plc.setAnalog(F.elecAI(x, PLCF.lx.ai(x.sim))); x.plc.scan(10); x.sim.applyOutputs(F.elecOut(x, x.plc.out(), 0.01)); x.sim.setAO(x.plc.AO); x.sim.step(0.01); }
    }, Math.round(secs * 100));
    const cap = () => p.evaluate(() => { const m = PLCF.game.MACHINES.find(x => x.st === 'capper'), SF = PLCF.safety; return { id: m.id, on: SF.st(m).on, belt: !!m.sim.out[0], guard: m.sim.guard, status: SF.status(m).text, mine: !!m.sfMine, gst: SF.layout(m).gst,
      door: (m.sim.events || []).filter(e => /^Guard door/.test(e)).join(' / ') }; });
    const press = (act, down) => p.evaluate(([a, d]) => PLCF.game.press(PLCF.game.MACHINES.find(x => x.st === 'capper').id, a, d), [act, down]);
    const reStart = async () => { await press('reset', true); await run(0.5); await press('reset', false); await run(0.3); await press('start', true); await run(0.3); await press('start', false); await run(2); };
    const aim = async (x, z, yaw, pitch) => { await p.evaluate(([x, z, yaw, pitch]) => { PLCF.game.setMode('walk'); Object.assign(PLCF.game.scene.player, { x, z, yaw, pitch }); }, [x, z, yaw, pitch]); await p.waitForTimeout(900);
      return p.evaluate(() => { const f = PLCF.game.scene.focus; return f ? f.userData.action : null; }); };
    let doors = null, hall = {};
    await step('the guard doors', async () => {
      doors = await p.evaluate(() => { const G = PLCF.game; return { guarded: G.MACHINES.filter(m => m.sfGuard).map(m => m.st).join(), views: G.scene.views.filter(v => v.door).map(v => v.m.st).join(),
        row: (PLCF.FACTORY.readout(G.save.factory).find(r => r[0] === 'Safety circuits') || [])[1] }; });
      // stand in front of each door and look at its handle (the third-person camera sits 0.55 m right of the tech's eyes)
      hall.aim = [];
      for (const [st, lx, lz, back, pitch] of [['capper', 2.25, 2.1, false, -0.35], ['casepacker', 2.87, 2.2, false, -0.19], ['palletizer', 4.23, -3.6, true, -0.65]]) {
        const at = await p.evaluate(([st, lx, lz]) => { const v = PLCF.game.scene.views.find(x => x.m.st === st), c = v.g.localToWorld(new THREE.Vector3(lx, 0, lz)); return { x: c.x, z: c.z, yaw: v.g.rotation.y }; }, [st, lx, lz]);
        hall.aim.push(await aim(at.x, at.z, at.yaw + (back ? Math.PI : 0), pitch));
      }
      await startLine(); await run(20);
      hall.running = await cap();
      await press('guard', true); await run(1);
      hall.open = await cap();
      await p.evaluate(id => { const S = PLCF.game.scene, v = S.views.find(x => x.m.st === 'capper'); PLCF.game.setMode('orbit'); S.goal = null; const c = v.g.localToWorld(new THREE.Vector3(2.5, 0, 0)); Object.assign(S.orbit, { theta: 0.35 + v.g.rotation.y, phi: 1.25, radius: 3.4 }); S.orbit.target.set(c.x, 1.2, c.z); });
      await p.waitForTimeout(1200); await p.screenshot({ path: path.join(OUT, 'safe-door.png') });
      await press('guard', true); await run(1);
      hall.shut = await cap();
      await reStart();
      hall.again = await cap();
    });
    if (!doors || doors.guarded !== 'capper,casepacker,palletizer' || doors.views !== doors.guarded || doors.row !== 'The machine makers\'') notes.push('the guard doors: ' + JSON.stringify(doors));
    if (!hall.aim || hall.aim.join() !== 'guard,guard,guard') notes.push('aiming at the door handles gave ' + (hall.aim || []).join());
    if (!hall.running || !hall.running.on || !hall.running.belt) notes.push('the capper did not run: ' + JSON.stringify(hall.running));
    if (!hall.open || hall.open.on || hall.open.belt || hall.open.guard !== false || !/Guard open/.test(hall.open.status)) notes.push('opening the door: ' + JSON.stringify(hall.open));
    if (!hall.shut || hall.shut.on || hall.shut.guard !== true) notes.push('closing the door: ' + JSON.stringify(hall.shut));
    if (!hall.again || !hall.again.on || !hall.again.belt) notes.push('RESET and START after the door: ' + JSON.stringify(hall.again));
    // "Make it safe"
    const S = () => p.evaluate(() => { const s = PLCF.safePlan.state(); return { open: PLCF.safePlan.isOpen(), type: s.type, sel: s.sel, sys: s.sys, status: document.querySelector('#sp-status').textContent, note: document.querySelector('.sp-note').className + ' ' + document.querySelector('.sp-note').textContent,
      rows: document.querySelectorAll('#sp-map [data-p]').length, s12: document.querySelectorAll('#sp-map [data-tp="sf:S12"]').length, sensa: /SENSAGUARD/.test(document.querySelector('#sp-map').textContent), selCard: (document.querySelector('#sp-side .cp-selcard') || {}).dataset ? (document.querySelector('#sp-side .cp-selcard') || { dataset: {} }).dataset.card : null,
      chips: document.querySelectorAll('#sp-side [data-pt]').length, selects: document.querySelectorAll('#sp-side [data-ws]').length,
      last: s.last ? { pass: s.last.pass, lines: s.last.lines.map(l => (l.pass ? '' : 'x ') + l.text), bench: s.last.bench.length } : null }; });
    const waitTest = async () => { for (let k = 0; k < 60; k++) { await p.waitForTimeout(250); if (await p.evaluate(() => !PLCF.safePlan.state().testing)) break; } await p.waitForTimeout(200); };
    let s0 = null, mk = null, failed = null, sg = null, passed = null;
    await step('make it safe', async () => {
      await p.evaluate(() => PLCF.factoryUI.open('job')); await p.waitForTimeout(300);
      await p.click('#fc-safe'); await p.waitForTimeout(500);
      await p.selectOption('#sp-mach', 'capper'); await p.waitForTimeout(400);
      s0 = await S(); await p.screenshot({ path: path.join(OUT, 'safe-empty.png') });
      await p.click('#sp-makers'); await p.waitForTimeout(300);
      mk = await S();
      // GS1 landed on the E-stop's input (S12 and S22): input 2 never makes
      await p.selectOption('#sp-w-in2a', 'S12'); await p.waitForTimeout(150); await p.selectOption('#sp-w-in2b', 'S22'); await p.waitForTimeout(150);
      await p.click('#sp-test'); await waitTest();
      failed = await S(); await p.screenshot({ path: path.join(OUT, 'safe-failed.png') });
      // back on S32 and S42, with a SensaGuard; tap GS1 on the drawing
      await p.selectOption('#sp-w-in2a', 'S32'); await p.waitForTimeout(150); await p.selectOption('#sp-w-in2b', 'S42'); await p.waitForTimeout(150);
      await p.click('#sp-side [data-pt="gst:440N"]'); await p.waitForTimeout(300);
      await p.click('#sp-map [data-p="sf:GS1"]'); await p.waitForTimeout(400);
      sg = await S();
      await p.click('#sp-test'); await waitTest();
      passed = await S(); await p.screenshot({ path: path.join(OUT, 'safe-passed.png') });
      await p.setViewportSize({ width: 412, height: 870 }); await p.waitForTimeout(400);
      await p.screenshot({ path: path.join(OUT, 'safe-phone.png') });
      await p.setViewportSize({ width: 1280, height: 800 }); await p.waitForTimeout(300);
    });
    if (!s0 || !s0.open || s0.type !== 'capper' || !/10 checks to fix/.test(s0.status) || !/^sp-note n Drawn with the machine maker's choice where you have not chosen yet: SR1, ES1/.test(s0.note) || s0.rows !== 9 || s0.chips !== 9 || s0.selects !== 6) notes.push('the planner did not open empty: ' + JSON.stringify(s0));
    if (!mk || !/Ready to test/.test(mk.status) || !/^sp-note Your circuit/.test(mk.note) || mk.sys.relay !== 'di' || mk.sys.gst !== '440K') notes.push('the makers\' drawing: ' + JSON.stringify(mk && { status: mk.status, note: mk.note, sys: mk.sys }));
    if (!failed || !failed.last || failed.last.pass || !failed.last.lines.some(l => /^x Validation on the bench: stopped at .*input 2 never made: GS1 is not on S32 and S42/.test(l)) || failed.s12 !== 2 || !/Failed its test/.test(failed.status)) notes.push('GS1 on the E-stop\'s input: ' + JSON.stringify(failed && { last: failed.last, s12: failed.s12, status: failed.status }));
    if (!sg || !sg.sensa || sg.sel !== 'sf:GS1' || sg.selCard !== 'gst' || sg.rows !== 8) notes.push('the SensaGuard on the drawing: ' + JSON.stringify(sg && { sensa: sg.sensa, sel: sg.sel, card: sg.selCard, rows: sg.rows }));
    if (!passed || !passed.last || !passed.last.pass || passed.last.bench !== 19 || !/Passed its test/.test(passed.status)) notes.push('the passed test: ' + JSON.stringify(passed && { last: passed.last, status: passed.status }));
    // Put it in service: the game reloads with the capper on your circuit
    const seen = new Set();
    await step('put the safety circuit in service', async () => {
      await p.click('#sp-install');
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(200); try { for (const t of await p.evaluate(() => [...document.querySelectorAll('#toasts .toast')].map(t => t.textContent))) seen.add(t); } catch (e) { /* reloading */ } if ([...seen].some(t => /runs on your safety circuit now/.test(t))) break; }
      await p.waitForTimeout(800);
    });
    if (![...seen].some(t => /Capper runs on your safety circuit now: GSR DI with ES1 and the guard switch GS1\. Try it/.test(t))) notes.push('no toast after Put it in service: ' + [...seen].join(' | '));
    let live = null;
    await step('the line on your circuit', async () => {
      await startLine(); await run(20);
      live = { running: await cap(), row: await p.evaluate(() => (PLCF.FACTORY.readout(PLCF.game.save.factory).find(r => r[0] === 'Safety circuits') || [])[1]),
        line: await p.evaluate(() => JSON.stringify({ start: PLCF.game.LINE.stats.start, made: PLCF.game.LINE.stats.made, run: PLCF.game.MACHINES.map(x => (x.sim.out[0] ? 1 : 0) + (PLCF.safety.st(x).on ? 'S' : 's')).join('') })) };
      live.shut = await p.evaluate(() => PLCF.safety.measure(PLCF.game.MACHINES.find(x => x.st === 'capper'), 'sf:GS1.OS1', '0V', 'V').text);
      await press('guard', true); await run(1);
      live.open = await cap();
      live.ossd = await p.evaluate(() => PLCF.safety.measure(PLCF.game.MACHINES.find(x => x.st === 'capper'), 'sf:GS1.OS1', '0V', 'V').text);
      await p.evaluate(() => { PLCF.prints.open(PLCF.game.MACHINES.find(x => x.st === 'capper')); document.querySelector('#prints [data-sh="4"]').click(); }); await p.waitForTimeout(500);
      live.print = await p.evaluate(() => document.querySelector('#prints').textContent.replace(/\s+/g, ' '));
      await p.screenshot({ path: path.join(OUT, 'safe-prints.png') });
      await p.evaluate(() => PLCF.prints.close());
      await p.evaluate(() => PLCF.cabinet.open(PLCF.game.MACHINES.find(x => x.st === 'capper'), 'sf:')); await p.waitForTimeout(500);
      live.cab = await p.evaluate(() => ({ text: document.querySelector('#cabview').textContent.replace(/\s+/g, ' '), os1: !!document.querySelector('#cabview [data-tp="sf:GS1.OS1"]') }));
      await p.screenshot({ path: path.join(OUT, 'safe-cabinet.png') });
      await p.evaluate(() => PLCF.cabinet.close && PLCF.cabinet.close());
      await press('guard', true); await run(0.5); await reStart();
      live.again = await cap();
    });
    if (!live) notes.push('the line on your circuit did not run');
    else {
      if (!live.running.mine || live.running.gst !== '440N' || !live.running.on || !live.running.belt || live.row !== '1 of 7 yours, the rest the machine makers\'') notes.push('the capper on your circuit: ' + JSON.stringify(live.running) + ' ' + live.row + ' ' + live.line);
      if (!/^2[34]\.\d V/.test(live.shut) || live.open.on || live.open.belt || !/^0\.0 V/.test(live.ossd)) notes.push(`the door with the SensaGuard: OSSD1 ${live.shut} shut, ${live.ossd} open, ${JSON.stringify(live.open)}`);
      if (!/SENSAGUARD/.test(live.print) || !/Your safety circuit: SR1 440R-D22R2, ES1 800FM-MT44 with two NC blocks, GS1 440N-Z SensaGuard, KS1\/KS2 100S-C09 safety contactors/.test(live.print)) notes.push('the prints: ' + live.print.slice(-700));
      if (!live.cab.os1 || !/GS1 SENSAGUARD/.test(live.cab.text)) notes.push('the Safety tab: ' + live.cab.text.slice(0, 300));
      if (!live.again.on || !live.again.belt) notes.push('RESET and START after the door: ' + JSON.stringify(live.again));
    }
    let after = null;
    await step('take it out of service', async () => {
      await p.evaluate(() => PLCF.safePlan.open('capper')); await p.waitForTimeout(400);
      const st = await p.evaluate(() => document.querySelector('#sp-status').textContent);
      if (!/In service/.test(st)) notes.push('safety planner status: ' + st);
      await p.evaluate(() => { document.querySelector('#sp-uninst').click(); document.querySelector('#sp-uninst').click(); });
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && PLCF.game.LINE && !PLCF.game.MACHINES.some(x => x.sfMine)))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(600);
      after = await p.evaluate(() => ({ mine: PLCF.game.MACHINES.filter(x => x.sfMine).length, gst: PLCF.safety.layout(PLCF.game.MACHINES.find(x => x.st === 'capper')).gst, row: (PLCF.FACTORY.readout(PLCF.game.save.factory).find(r => r[0] === 'Safety circuits') || [])[1] }));
    });
    if (!after || after.mine || after.gst !== '440K' || after.row !== 'The machine makers\' (1 of yours planned)') notes.push('after taking it out of service: ' + JSON.stringify(after));
    await step('clear the job', async () => {
      await p.evaluate(() => PLCF.factoryUI.open('job')); await p.waitForTimeout(300);
      await p.evaluate(() => { document.querySelector('#fc-clear').click(); document.querySelector('#fc-clear').click(); });
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && !PLCF.game.save.factory && !PLCF.game.MACHINES.length))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(800);
      const c = await p.evaluate(() => ({ n: PLCF.game.MACHINES.length, job: !!PLCF.game.save.factory, open: PLCF.safePlan.isOpen() }));
      if (c.n || c.job || c.open) notes.push('after clearing the job: ' + JSON.stringify(c));
    });
    const ok = !notes.length && errs.length === e0;
    if (!ok) fails++;
    console.log(`${ok ? 'ok  ' : 'FAIL'}  browser  safe       guard doors on 3 machines (the capper's stopped it, RESET and START ran it again), the capper's circuit empty, the makers' drawing, GS1 on the E-stop's input failed on the bench, a SensaGuard passed ${passed && passed.last ? passed.last.bench : '?'} steps, in service (OSSD1 ${live ? live.shut + ' shut, ' + live.ossd + ' open' : '?'}), its prints and Safety tab, out of service${ok ? '' : ': ' + notes.concat(errs.slice(e0)).join(' | ')}`);
  }
  // your Ethernet network (Part 4e): "Network it" on the job panel: an empty plan, the makers' setup (only the line network
  // left to do), a machine picked on the map, an Apprentice's "Set it up for me", the test (all four steps), phone size, Put
  // it in service (the boot toast); on the line: the filler's panel Network tab, VB1's cable out (the major fault on the
  // key switch, the readout and the HMI), back in and the key switch to PROG; the palletizer's HMI cable (Communication
  // error); the central HMI's cable at NC-1 (every tile No comms); NC-1 in the hall; the network sheet and the moved points
  // in the prints; out of service. And the safety planner still works after the sump planner has been open (a 4d fix).
  if (part('net')) {
    const e0 = errs.length, notes = [];
    await goPlant('factory');
    await p.click('[data-act=free]'); await p.waitForTimeout(1500);
    await p.evaluate(() => { if (!PLCF.factoryUI.isOpen() && !PLCF.game.save.factory) PLCF.factoryUI.open('job'); });
    if (await p.evaluate(() => PLCF.factoryUI.isOpen())) { await p.click('#fc-save'); await p.waitForTimeout(400); }
    const waitLine = async () => { for (let k = 0; k < 60; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && PLCF.game.LINE))) break; } catch (e) { /* reloading */ } } await p.waitForTimeout(1000); };
    if (!(await p.evaluate(() => !!(PLCF.game.save.factory && PLCF.game.save.factory.layout)))) {
      await p.click('#plan-line'); await p.waitForTimeout(400);
      await p.click('#fp-suggest'); await p.click('#fp-suggest'); await p.waitForTimeout(300);
      await p.click('#fp-build'); await waitLine();
    }
    // your 480 V side with drives on the filler and the palletizer, the way the Node checks put it in (the game reloads)
    await step('drives in service', async () => {
      await p.evaluate(() => {
        const f = PLCF.game.save.factory, W = PLCF.PWR, cw = W.ctxOf(f), sw = W.suggest(f);
        for (const id of ['filler:M1', 'palletizer:M1', 'palletizer:M2']) { const lead = sw.br[id].leads; sw.br[id] = W.sizeBranch(W.motorOf(cw, id), { vfd: true }); sw.br[id].leads = lead; }
        for (const m of cw.motors) { const b = sw.br[m.id]; if (b && W.bump(m, b).dir < 0) b.leads = '132'; }
        W.setDraft(f, sw); W.saveTest(f, W.commission(f, sw)); W.install(f);
        PLCF.game.persist(); sessionStorage.setItem('plcfactory.boot', 'play'); location.reload();
      }).catch(() => { /* the page reloads */ });
      await waitLine();
    });
    // the 4d fix: the sump planner open first, then the safety planner's own buttons work
    let sf = null;
    await step('the safety planner after the sump planner', async () => {
      await p.evaluate(() => { PLCF.sumpPlan.open(); PLCF.sumpPlan.close(); PLCF.safePlan.open('capper'); }); await p.waitForTimeout(400);
      sf = await p.evaluate(() => { const el = [...document.querySelectorAll('#spln')].find(e => !e.hidden); const side = el && el.querySelector('#sp-side'); const n = side ? side.innerHTML.length : 0; el.querySelector('#sp-close').click(); return { side: n, open: PLCF.safePlan.isOpen() }; });
    });
    if (!sf || sf.side < 500 || sf.open) notes.push('the safety planner after the sump planner: ' + JSON.stringify(sf));
    const S = () => p.evaluate(() => { const s = PLCF.netPlan.state(); return { open: PLCF.netPlan.isOpen(), type: s.type, status: document.querySelector('#nw-status').textContent, mach: document.querySelectorAll('#nw-map [data-mach]').length,
      bad: document.querySelectorAll('#nw-map .nw-m.bad').length, suggest: !!document.querySelector('#nw-suggest'), last: s.last ? { pass: s.last.pass, lines: s.last.lines.map(l => (l.pass ? '' : 'x ') + l.text) } : null }; });
    let s0 = null, mk = null, pick = null, typed = null, sug = null, passed = null;
    await step('network it', async () => {
      await p.evaluate(() => PLCF.factoryUI.open('job')); await p.waitForTimeout(300);
      await p.click('#fc-net'); await p.waitForTimeout(500);
      s0 = await S(); await p.screenshot({ path: path.join(OUT, 'net-empty.png') });
      await p.click('#nw-makers'); await p.waitForTimeout(300); mk = await S();
      await p.click('#nw-map [data-mach="filler"]'); await p.waitForTimeout(300); pick = await S();
      await p.screenshot({ path: path.join(OUT, 'net-filler.png') });
      // an address typed in: the filler's A1
      await p.fill('#nw-side [data-ip="a1:filler"]', '10.10.20.13'); await p.press('#nw-side [data-ip="a1:filler"]', 'Enter'); await p.waitForTimeout(300);
      typed = await p.evaluate(() => ({ a1: PLCF.netPlan.state().sys.m.filler.a1, draft: PLCF.NET.draft(PLCF.game.save.factory).m.filler.a1 }));
      await p.evaluate(() => { const pr = PLCF.profiles.current(); PLCF.profiles.update(pr.id, { diff: 'apprentice' }); PLCF.netPlan.close(); PLCF.netPlan.open(); }); await p.waitForTimeout(300);
      await p.click('#nw-suggest'); await p.waitForTimeout(150); await p.click('#nw-suggest'); await p.waitForTimeout(300);
      sug = await S();
      await p.click('#nw-test');
      for (let k = 0; k < 120; k++) { await p.waitForTimeout(250); if (await p.evaluate(() => !PLCF.netPlan.state().testing)) break; }
      await p.waitForTimeout(400); passed = await S();
      await p.screenshot({ path: path.join(OUT, 'net-passed.png') });
      await p.setViewportSize({ width: 412, height: 870 }); await p.waitForTimeout(400);
      await p.screenshot({ path: path.join(OUT, 'net-phone.png') });
      await p.setViewportSize({ width: 1280, height: 800 }); await p.waitForTimeout(300);
    });
    if (!s0 || !s0.open || s0.mach !== 7 || s0.bad !== 7 || s0.suggest || !/49 checks to fix/.test(s0.status)) notes.push('the planner did not open empty with 7 machines (no Set it up for me at Technician): ' + JSON.stringify(s0));
    if (!mk || !/16 checks to fix/.test(mk.status)) notes.push('the makers\' setup: ' + JSON.stringify(mk));
    if (!pick || pick.type !== 'filler') notes.push('picking the filler on the map: ' + JSON.stringify(pick && pick.type));
    if (!typed || typed.a1 !== '10.10.20.13' || typed.draft !== '10.10.20.13') notes.push('typing the filler\'s A1: ' + JSON.stringify(typed));
    if (!sug || !sug.suggest || !/Ready to test/.test(sug.status) || sug.bad) notes.push('set it up for me: ' + JSON.stringify(sug));
    if (!passed || !passed.last || !passed.last.pass || passed.last.lines.length !== 5 || !/Passed its test/.test(passed.status)) notes.push('the test: ' + JSON.stringify(passed && passed.last));
    const seen = new Set();
    await step('put the network in service', async () => {
      await p.click('#nw-install');
      for (let k = 0; k < 50; k++) { await p.waitForTimeout(200); try { for (const t of await p.evaluate(() => [...document.querySelectorAll('#toasts .toast')].map(t => t.textContent))) seen.add(t); } catch (e) { /* reloading */ } if ([...seen].some(t => /network is in service/.test(t))) break; }
      await p.waitForTimeout(800);
    });
    if (![...seen].some(t => /Your network is in service: the filler's valves are on VB1/.test(t))) notes.push('no toast after Put it in service: ' + [...seen].join(' | '));
    let live = null;
    await step('the line on your network', async () => {
      live = await p.evaluate(() => ({ on: PLCF.game.MACHINES.filter(m => m.net).length, row: (PLCF.FACTORY.readout(PLCF.game.save.factory).find(r => r[0] === 'Network') || [])[1], nc1: !!PLCF.game.scene.netLive }));
      await p.evaluate(() => PLCF.hmi.open(null)); await p.waitForTimeout(400);
      await p.evaluate(() => document.querySelector('#hm-lstart').click()); await p.waitForTimeout(800);
      await p.evaluate(() => PLCF.hmi.close());
      // the filler on the HUD (its key switch is the mode button), then its panel's Network tab
      await p.evaluate(() => { PLCF.game.connect(PLCF.game.MACHINES.find(m => m.st === 'filler')); }); await p.waitForTimeout(300);
      await p.evaluate(() => PLCF.cabinet.open(PLCF.game.MACHINES.find(m => m.st === 'filler'), 'net:')); await p.waitForTimeout(500);
      live.tab = await p.evaluate(() => ({ pressed: (document.querySelector('#cabview [data-a="view:net"]') || {}).getAttribute && document.querySelector('#cabview [data-a="view:net"]').getAttribute('aria-pressed'), svg: document.querySelector('#cabview .cv-art').textContent.replace(/\s+/g, ' ') }));
      await p.screenshot({ path: path.join(OUT, 'net-cab.png') });
      await p.click('#cabview .cv-acts [data-a="net:VB1"]');
      for (let k = 0; k < 30; k++) { await p.waitForTimeout(200); if (await p.evaluate(() => PLCF.game.MACHINES.find(m => m.st === 'filler').plc.mode === 'FAULT')) break; }
      await p.waitForTimeout(400);
      live.pulled = await p.evaluate(() => { const m = PLCF.game.MACHINES.find(m => m.st === 'filler'); return { mode: m.plc.mode, key: document.querySelector('#mode').textContent, keyCls: document.querySelector('#mode').className, tree: document.querySelector('#cabview .cv-art').textContent.replace(/\s+/g, ' '), look: document.querySelector('#cabview .cv-info').textContent, acts: document.querySelector('#cabview .cv-acts').textContent }; });
      await p.screenshot({ path: path.join(OUT, 'net-cab-vb1-out.png') });
      await p.evaluate(() => PLCF.cabinet.close());
      await p.evaluate(() => PLCF.hmi.open(PLCF.game.MACHINES.find(m => m.st === 'filler'))); await p.waitForTimeout(500);
      live.hmi = await p.evaluate(() => document.querySelector('#hmi .hm-stbig').textContent);
      await p.evaluate(() => PLCF.hmi.close());
      // the key switch won't go to RUN while VB1 is out (Code 23)
      await p.evaluate(() => document.querySelector('#mode').click()); await p.waitForTimeout(200);
      await p.evaluate(() => document.querySelector('#mode').click()); await p.waitForTimeout(300);
      live.code23 = await p.evaluate(() => { const m = PLCF.game.MACHINES.find(m => m.st === 'filler'); return { mode: m.plc.mode, code: m.plc.fault && m.plc.fault.code }; });
      // VB1 back in: a few seconds later it is Running, and PROG then RUN starts it again
      await p.evaluate(() => PLCF.cabinet.open(PLCF.game.MACHINES.find(m => m.st === 'filler'), 'net:')); await p.waitForTimeout(300);
      await p.click('#cabview .cv-acts [data-a="net:VB1"]');
      for (let k = 0; k < 60; k++) { await p.waitForTimeout(250); if (await p.evaluate(() => PLCF.game.MACHINES.find(m => m.st === 'filler').net.conn.VB1.st === 'run')) break; }
      await p.evaluate(() => PLCF.cabinet.close());
      await p.evaluate(() => document.querySelector('#mode').click()); await p.waitForTimeout(200);
      await p.evaluate(() => document.querySelector('#mode').click()); await p.waitForTimeout(300);
      live.back = await p.evaluate(() => { const m = PLCF.game.MACHINES.find(m => m.st === 'filler'); return { mode: m.plc.mode, conn: m.net.conn.VB1.st }; });
      // the palletizer's HMI cable
      await p.evaluate(() => PLCF.cabinet.open(PLCF.game.MACHINES.find(m => m.st === 'palletizer'), 'net:')); await p.waitForTimeout(300);
      await p.click('#cabview .cv-acts [data-a="net:hmi"]'); await p.waitForTimeout(1200);
      await p.evaluate(() => PLCF.cabinet.close());
      await p.evaluate(() => PLCF.hmi.open(PLCF.game.MACHINES.find(m => m.st === 'palletizer'))); await p.waitForTimeout(500);
      live.commerr = await p.evaluate(() => (document.querySelector('#hmi .hm-comm') || {}).textContent || '');
      await p.screenshot({ path: path.join(OUT, 'net-hmi-commerr.png') });
      await p.evaluate(() => PLCF.hmi.close());
      // the central HMI's cable at NC-1
      await p.evaluate(() => PLCF.netHall.press('nc:chmi')); await p.waitForTimeout(1200);
      await p.evaluate(() => PLCF.hmi.open(null)); await p.waitForTimeout(500);
      live.tiles = await p.evaluate(() => document.querySelectorAll('#hmi .hm-tile.comms').length);
      await p.screenshot({ path: path.join(OUT, 'net-central-nocomms.png') });
      await p.evaluate(() => PLCF.hmi.close());
      await p.evaluate(() => PLCF.netHall.press('nc:chmi')); await p.waitForTimeout(300);
      await p.evaluate(() => { const g = PLCF.game; g.setMode('walk'); Object.assign(g.scene.player, { x: -6.2, z: 17.6, yaw: Math.PI / 2, pitch: -0.15 }); }); await p.waitForTimeout(1200);
      await p.screenshot({ path: path.join(OUT, 'net-nc1.png') });
      // the prints: the network sheet, the moved points
      await p.evaluate(() => PLCF.prints.open(PLCF.game.MACHINES.find(m => m.st === 'palletizer'), 'net:')); await p.waitForTimeout(500);
      live.sheet = await p.evaluate(() => document.querySelector('#prints .pr-sheet').textContent.replace(/\s+/g, ' '));
      await p.screenshot({ path: path.join(OUT, 'net-prints.png') });
      await p.evaluate(() => document.querySelector('#prints [data-sh="2"]').click()); await p.waitForTimeout(300);
      live.ins = await p.evaluate(() => document.querySelector('#prints .pr-sheet').textContent.replace(/\s+/g, ' '));
      await p.evaluate(() => PLCF.prints.close());
    });
    if (!live || live.on !== 7 || !/^Yours: 7 controllers and 13 devices/.test(live.row || '') || !live.nc1) notes.push('in service: ' + JSON.stringify(live && { on: live.on, row: live.row, nc1: live.nc1 }));
    if (live && (!live.tab || live.tab.pressed !== 'true' || !/I\/O Configuration/.test(live.tab.svg) || !/VB1 192\.168\.1\.31/.test(live.tab.svg))) notes.push('the Network tab: ' + JSON.stringify(live.tab && live.tab.svg.slice(0, 200)));
    if (live && (!live.pulled || live.pulled.mode !== 'FAULT' || live.pulled.key !== 'FAULT' || !/fault/.test(live.pulled.keyCls) || !/I\/O Not Responding/.test(live.pulled.tree) || !/Major Fault T03:C16/.test(live.pulled.look) || !/Plug back in: VB1/.test(live.pulled.acts))) notes.push('VB1 pulled: ' + JSON.stringify(live.pulled && { mode: live.pulled.mode, key: live.pulled.key, look: live.pulled.look.slice(0, 160) }));
    if (live && live.hmi !== 'PLC faulted') notes.push('the filler HMI: ' + live.hmi);
    if (live && (!live.code23 || live.code23.mode !== 'FAULT' || live.code23.code !== 23)) notes.push('to RUN with VB1 out: ' + JSON.stringify(live.code23));
    if (live && (!live.back || live.back.mode !== 'RUN' || live.back.conn !== 'run')) notes.push('VB1 back in, PROG and RUN: ' + JSON.stringify(live.back));
    if (live && !/Communication error/.test(live.commerr || '')) notes.push('the palletizer HMI with its cable out: ' + live.commerr);
    if (live && live.tiles !== 7) notes.push('the central HMI with its cable out: ' + live.tiles + ' tiles No comms');
    if (live && (!/ETHERNET\/IP NETWORK/.test(live.sheet || '') || !/RIO1:I\.Data\.0/.test(live.sheet || '') || !/PHOTO-EYE ON RIO1 SOCKET 0/.test(live.ins || ''))) notes.push('the prints: ' + (live.sheet || '').slice(0, 160));
    let after = null;
    await step('take it out of service', async () => {
      await p.evaluate(() => PLCF.netPlan.open()); await p.waitForTimeout(400);
      const st = await p.evaluate(() => document.querySelector('#nw-status').textContent);
      if (!/In service/.test(st)) notes.push('network planner status: ' + st);
      await p.evaluate(() => { document.querySelector('#nw-uninst').click(); document.querySelector('#nw-uninst').click(); });
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && PLCF.game.LINE && !PLCF.game.MACHINES.some(x => x.net)))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(600);
      after = await p.evaluate(() => ({ on: PLCF.game.MACHINES.filter(x => x.net).length, nc1: !!PLCF.game.scene.netLive, row: (PLCF.FACTORY.readout(PLCF.game.save.factory).find(r => r[0] === 'Network') || [])[1] }));
    });
    if (!after || after.on || after.nc1 || after.row !== 'The machine makers\' own networks (yours is planned)') notes.push('after taking it out of service: ' + JSON.stringify(after));
    await step('clear the job', async () => {
      await p.evaluate(() => { const pr = PLCF.profiles.current(); PLCF.profiles.update(pr.id, { diff: 'technician' }); });
      await p.evaluate(() => PLCF.factoryUI.open('job')); await p.waitForTimeout(300);
      await p.evaluate(() => { document.querySelector('#fc-clear').click(); document.querySelector('#fc-clear').click(); });
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && !PLCF.game.save.factory && !PLCF.game.MACHINES.length))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(800);
    });
    const ok = !notes.length && errs.length === e0;
    if (!ok) fails++;
    console.log(`${ok ? 'ok  ' : 'FAIL'}  browser  net        "Network it": empty, the makers' setup, an address typed, set up for an Apprentice, the test ${passed && passed.last && passed.last.pass ? 'passed' : '?'}, in service; VB1 out faulted the filler (the key switch, the HMI, Code 23 going to RUN), back in and RUN; the HMI and central HMI cables; NC-1; the prints; out of service; the safety planner after the sump planner${ok ? '' : ': ' + notes.concat(errs.slice(e0)).join(' | ')}`);
  }
  // UCP-1, your utilities panel (step 6 Part 4f): with the product piping, the air and the sump in service, Wire the machines
  // offers it after the seven machines; the integrator's drawing, its test (the I/O checkout and the bench run), in service;
  // by MSB-1 in the hall (the HUD), its HMI (no START or STOP, a trip, RESET), its panel, prints and terminal; the central HMI
  // leaves it out; out of service again
  if (part('util')) {
    const e0 = errs.length, notes = [];
    await goPlant('factory');
    await p.click('[data-act=free]'); await p.waitForTimeout(1500);
    await p.evaluate(() => { if (!PLCF.factoryUI.isOpen() && !PLCF.game.save.factory) PLCF.factoryUI.open('job'); });
    if (await p.evaluate(() => PLCF.factoryUI.isOpen())) { await p.click('#fc-save'); await p.waitForTimeout(400); }
    const waitLine = async () => { for (let k = 0; k < 60; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && PLCF.game.LINE))) break; } catch (e) { /* reloading */ } } await p.waitForTimeout(1000); };
    if (!(await p.evaluate(() => !!(PLCF.game.save.factory && PLCF.game.save.factory.layout)))) {
      await p.click('#plan-line'); await p.waitForTimeout(400);
      await p.click('#fp-suggest'); await p.click('#fp-suggest'); await p.waitForTimeout(300);
      await p.click('#fp-build'); await waitLine();
    }
    // the product piping, the air and the sump in service, the way the Node checks put them in (the game reloads)
    await step('utilities in service', async () => {
      await p.evaluate(() => {
        const f = PLCF.game.save.factory;
        for (const M of [PLCF.PIPE, PLCF.AIR, PLCF.SUMP]) { const c = M.ctxOf(f), s = M.suggest(c); M.setDraft(f, s); M.saveTest(f, M.commission(s, c)); M.install(f, c); }
        PLCF.game.persist(); sessionStorage.setItem('plcfactory.boot', 'play'); location.reload();
      }).catch(() => { /* the page reloads */ });
      await waitLine();
    });
    const S = () => p.evaluate(() => { const s = PLCF.panelPlan.state(); return { open: PLCF.panelPlan.isOpen(), type: s.type, status: document.querySelector('#cp-status').textContent, opts: [...document.querySelectorAll('#cp-mach option')].map(o => o.textContent),
      side: document.querySelector('#cp-side').textContent.replace(/\s+/g, ' '), last: s.last ? { pass: s.last.pass, bad: s.last.runs.map(r => r.lines.filter(l => !l.pass).map(l => l.text)).concat(s.last.checkout.rows.filter(x => x.ok === false).map(x => x.text)) } : null }; });
    let s0 = null, sug = null, passed = null;
    await step('wire UCP-1', async () => {
      await p.evaluate(() => PLCF.factoryUI.open('job')); await p.waitForTimeout(300);
      await p.click('#fc-wire'); await p.waitForTimeout(500);
      await p.selectOption('#cp-mach', 'utilities'); await p.waitForTimeout(500);
      s0 = await S(); await p.screenshot({ path: path.join(OUT, 'util-empty.png') });
      await p.click('#cp-start'); await p.waitForTimeout(400); sug = await S();
      await p.click('#cp-test');
      for (let k = 0; k < 120; k++) { await p.waitForTimeout(250); if (await p.evaluate(() => !PLCF.panelPlan.state().testing)) break; }
      await p.waitForTimeout(400); passed = await S();
      await p.screenshot({ path: path.join(OUT, 'util-passed.png') });
      await p.click('[data-view="table"]'); await p.setViewportSize({ width: 412, height: 870 }); await p.waitForTimeout(400);
      await p.screenshot({ path: path.join(OUT, 'util-phone.png') });
      await p.setViewportSize({ width: 1280, height: 800 }); await p.click('[data-view="panel"]'); await p.waitForTimeout(300);
    });
    if (!s0 || !s0.open || s0.type !== 'utilities' || s0.opts[7] !== '8. Utilities panel UCP-1' || !/the integrator drew it/.test(s0.side) || !/Start from the integrator's drawing/.test(s0.side) || !/checks? to fix/.test(s0.status)) notes.push('the planner on UCP-1: ' + JSON.stringify(s0 && { type: s0.type, opts: s0.opts.slice(6), status: s0.status }));
    if (!sug || !/Ready to test/.test(sug.status)) notes.push('the integrator\'s drawing: ' + (sug && sug.status));
    if (!passed || !passed.last || !passed.last.pass || !/Passed its test/.test(passed.status) || !/Bench run with the integrator's program/.test(passed.side) || !/P-101 started/.test(passed.side)) notes.push('the test: ' + JSON.stringify(passed && passed.last));
    const seen = new Set();
    await step('put UCP-1 in service', async () => {
      await p.click('#cp-install');
      for (let k = 0; k < 50; k++) { await p.waitForTimeout(200); try { for (const t of await p.evaluate(() => [...document.querySelectorAll('#toasts .toast')].map(t => t.textContent))) seen.add(t); } catch (e) { /* reloading */ } if ([...seen].some(t => /UCP-1 runs the utilities now/.test(t))) break; }
      await p.waitForTimeout(800);
    });
    if (![...seen].some(t => /UCP-1 runs the utilities now: P-101 starts in Auto with the filler/.test(t))) notes.push('no toast after Put it in service: ' + [...seen].join(' | '));
    let live = null;
    await step('UCP-1 on the line', async () => {
      live = await p.evaluate(() => { const g = PLCF.game, u = g.MACHINES.find(m => m.kind === 'utility'); return { ids: g.MACHINES.map(m => m.id).join(), panel: !!(u && u.panel), view: !!(u && g.scene.views.find(v => v.m === u)), row: (PLCF.FACTORY.readout(g.save.factory).find(r => r[0] === 'Utilities panel UCP-1') || [])[1] }; });
      // walk up to it by MSB-1: the HUD shows UCP-1
      await p.evaluate(() => { const g = PLCF.game; g.setMode('walk'); Object.assign(g.scene.player, { x: -0.2, z: -3.4, yaw: 0.3, pitch: -0.12 }); }); await p.waitForTimeout(1500);
      live.hud = await p.evaluate(() => ({ name: document.querySelector('#ro-name').textContent, ro: document.querySelector('#ro').textContent }));
      await p.screenshot({ path: path.join(OUT, 'util-hall.png') });
      // (Part 5b) UCP-1 starts with TIC-101 as the start-up engineer left it: download the integrator's program, the
      // loop fixed, so this part sees a plain run (the 'tic' part does the work order)
      await p.evaluate(() => { const g = PLCF.game, u = g.MACHINES.find(m => m.kind === 'utility'); g.download(u, u.good); });
      // the line from the central HMI (UCP-1 is not one of its tiles); the pump runs on UCP-1
      await p.evaluate(() => PLCF.hmi.open(null)); await p.waitForTimeout(400);
      live.tiles = await p.evaluate(() => document.querySelectorAll('#hmi .hm-tile').length);
      await lineStart();
      await p.evaluate(() => PLCF.hmi.close());
      live.run = await p.evaluate(() => {
        const g = PLCF.game, u = g.MACHINES.find(m => m.kind === 'utility'), F = PLCF.faults, M = g.MACHINES;
        for (let i = 0; i < 1500; i++) for (const m of M) { m.plc.setInputs(F.elecIn(m, m.sim.inputs(), 0.01)); if (m.sim.analog) m.plc.setAnalog(F.elecAI(m, PLCF.lx.ai(m.sim))); m.plc.scan(10); m.sim.applyOutputs(F.elecOut(m, m.plc.out(), 0.01)); if (m.sim.setAO) m.sim.setAO(m.plc.AO); m.sim.step(0.01); }
        return { pump: !!u.line.product.st.run['P-101'], start: !!u.plc.out()[0] };
      });
      // its HMI: Running, RESET but no START or STOP
      await p.evaluate(() => PLCF.hmi.open(PLCF.game.MACHINES.find(m => m.kind === 'utility'))); await p.waitForTimeout(600);
      live.hmi = await p.evaluate(() => ({ st: document.querySelector('#hmi .hm-stbig').textContent, start: !!document.querySelector('#hmi [data-soft="start"]'), reset: !!document.querySelector('#hmi [data-soft="reset"]'), text: document.querySelector('#hmi .hm-body').textContent.replace(/\s+/g, ' ') }));
      await p.screenshot({ path: path.join(OUT, 'util-hmi.png') });
      // P-101's starter doesn't answer: the alarm on the HMI; fixed, RESET on the HMI runs it again
      await p.evaluate(() => { PLCF.game.MACHINES.find(m => m.kind === 'utility').line.product.tripped['P-101'] = true; });
      for (let k = 0; k < 60; k++) { await p.waitForTimeout(250); if (await p.evaluate(() => PLCF.game.MACHINES.find(m => m.kind === 'utility').sim.active.length > 0)) break; }
      await p.waitForTimeout(600);
      live.trip = await p.evaluate(() => ({ st: document.querySelector('#hmi .hm-stbig').textContent, al: [...document.querySelectorAll('#hmi .hm-sf.bad')].map(e => e.textContent).join(' | ') }));
      await p.screenshot({ path: path.join(OUT, 'util-hmi-trip.png') });
      await p.evaluate(() => { PLCF.game.MACHINES.find(m => m.kind === 'utility').line.product.tripped['P-101'] = false; document.querySelector('#hmi [data-soft="reset"]').click(); });
      for (let k = 0; k < 60; k++) { await p.waitForTimeout(250); if (await p.evaluate(() => !!PLCF.game.MACHINES.find(m => m.kind === 'utility').line.product.st.run['P-101'])) break; }
      live.reset = await p.evaluate(() => { const u = PLCF.game.MACHINES.find(m => m.kind === 'utility'); return { run: !!u.line.product.st.run['P-101'], fts: !!u.plc.read(u.util.pumps[0].fts.bit) }; });
      await p.evaluate(() => PLCF.hmi.close());
      // its panel, its prints, its terminal
      await step('the panels in 3D', () => check3d('your factory'));
      await p.evaluate(() => PLCF.cabinet.set3d(false)); // these checks read the flat drawing
      await p.evaluate(() => PLCF.cabinet.open(PLCF.game.MACHINES.find(m => m.kind === 'utility'))); await p.waitForTimeout(500);
      live.cab = await p.evaluate(() => ({ tabs: [...document.querySelectorAll('#cabview [data-a^="view:"]')].map(b => b.dataset.a).join(), art: !!document.querySelector('#cabview .cv-art svg'), if8: /Slot 3 5069-IF8/.test(document.querySelector('#cabview .cv-art').textContent.replace(/\s+/g, ' ')) }));
      // tap the third transmitter's row on the analog card: the meter side shows its loop current
      await p.evaluate(() => { const r = document.querySelector('#cabview [data-p="ana:2"]'); if (r) r.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); }); await p.waitForTimeout(300);
      live.cabAna = await p.evaluate(() => document.querySelector('#cabview').textContent.replace(/\s+/g, ' '));
      await p.screenshot({ path: path.join(OUT, 'util-cabinet.png') });
      await p.evaluate(() => PLCF.cabinet.set3d(true));
      await p.evaluate(() => PLCF.cabinet.close());
      await p.evaluate(() => PLCF.prints.open(PLCF.game.MACHINES.find(m => m.kind === 'utility'), 'psu')); await p.waitForTimeout(500);
      live.sheet1 = await p.evaluate(() => document.querySelector('#prints .pr-sheet').textContent.replace(/\s+/g, ' '));
      await p.screenshot({ path: path.join(OUT, 'util-prints.png') });
      await p.evaluate(() => document.querySelector('#prints [data-sh="3"]').click()); await p.waitForTimeout(300);
      live.sheet3 = await p.evaluate(() => document.querySelector('#prints .pr-sheet').textContent.replace(/\s+/g, ' '));
      await p.evaluate(() => PLCF.prints.close());
      await p.evaluate(() => PLCF.game.openTerm(PLCF.game.MACHINES.find(m => m.kind === 'utility'))); await p.waitForTimeout(800);
      live.term = await p.evaluate(() => !!document.querySelector('[data-wo="WO-U1"]'));
      await p.screenshot({ path: path.join(OUT, 'util-terminal.png') });
      await p.evaluate(() => PLCF.game.closeTerm());
      // the pipe planner's note names UCP-1
      await p.evaluate(() => PLCF.pipePlan.open()); await p.waitForTimeout(500);
      live.pipeHelp = await p.evaluate(() => [...document.querySelectorAll('#ppln .help')].map(e => e.textContent).find(t => /UCP-1/.test(t)) || '');
      await p.evaluate(() => PLCF.pipePlan.close());
    });
    if (!live || !/,u1$/.test(live.ids) || !live.panel || !live.view || live.row !== 'In service: UCP-1 runs the pump and valves') notes.push('in service: ' + JSON.stringify(live && { ids: live.ids, panel: live.panel, view: live.view, row: live.row }));
    if (live && (!live.hud || live.hud.name !== 'UCP-1 utilities control panel' || !/P-101/.test(live.hud.ro))) notes.push('the HUD by UCP-1: ' + JSON.stringify(live.hud));
    if (live && live.tiles !== 7) notes.push('the central HMI has ' + live.tiles + ' tiles');
    if (live && (!live.run || !live.run.pump || !live.run.start)) notes.push('the pump on UCP-1: ' + JSON.stringify(live.run));
    if (live && (!live.hmi || live.hmi.st !== 'Running' || live.hmi.start || !live.hmi.reset || !/Product system/.test(live.hmi.text) || !/LT-101/.test(live.hmi.text))) notes.push('UCP-1\'s HMI: ' + JSON.stringify(live.hmi && { st: live.hmi.st, start: live.hmi.start, reset: live.hmi.reset }));
    if (live && (!live.trip || !/Alarm/.test(live.trip.st) || !/P-101 failed to start/.test(live.trip.al))) notes.push('the trip on the HMI: ' + JSON.stringify(live.trip));
    if (live && (!live.reset || !live.reset.run || live.reset.fts)) notes.push('RESET on the HMI: ' + JSON.stringify(live.reset));
    if (live && (!live.cab || live.cab.tabs || !live.cab.art || !live.cab.if8)) notes.push('UCP-1\'s panel: ' + JSON.stringify(live.cab));
    if (live && !(/\d+\.\d\d mA ?Local:3:I\.Ch02 \w+_RAW, analog input/.test(live.cabAna || '') && /Value the program should get/.test(live.cabAna || ''))) notes.push('UCP-1\'s analog card: ' + (live.cabAna || '').slice(0, 300));
    if (live && (!/FROM LP-1 CIRCUIT 7/.test(live.sheet1 || '') || !/CR-101 11-14/.test(live.sheet1 || '') || !/CR-101/.test(live.sheet3 || ''))) notes.push('the prints: ' + (live.sheet1 || '').slice(0, 200));
    if (live && !live.term) notes.push('no WO-U1 in UCP-1\'s terminal');
    if (live && !/UCP-1, the utilities panel by MSB-1, runs the pump/.test(live.pipeHelp || '')) notes.push('the pipe planner\'s note: ' + live.pipeHelp);
    let after = null;
    await step('take UCP-1 out of service', async () => {
      await p.evaluate(() => PLCF.panelPlan.open('utilities')); await p.waitForTimeout(400);
      await p.evaluate(() => { document.querySelector('#cp-uninst').click(); document.querySelector('#cp-uninst').click(); });
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && PLCF.game.LINE && !PLCF.game.MACHINES.some(x => x.kind === 'utility')))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(600);
      after = await p.evaluate(() => ({ u: PLCF.game.MACHINES.some(x => x.kind === 'utility'), row: (PLCF.FACTORY.readout(PLCF.game.save.factory).find(r => r[0] === 'Utilities panel UCP-1') || [])[1] }));
    });
    if (!after || after.u || !/^Planned, not in service yet/.test(after.row || '')) notes.push('after taking it out of service: ' + JSON.stringify(after));
    await step('clear the job', async () => {
      await p.evaluate(() => PLCF.factoryUI.open('job')); await p.waitForTimeout(300);
      await p.evaluate(() => { document.querySelector('#fc-clear').click(); document.querySelector('#fc-clear').click(); });
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && !PLCF.game.save.factory && !PLCF.game.MACHINES.length))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(800);
    });
    const ok = !notes.length && errs.length === e0;
    if (!ok) fails++;
    console.log(`${ok ? 'ok  ' : 'FAIL'}  browser  util       UCP-1: offered once the piping is in service, the integrator's drawing, the test ${passed && passed.last && passed.last.pass ? 'passed' : '?'}, in service; by MSB-1 with the HUD; not on the central HMI; the pump runs on it; its HMI (no START), a trip and RESET; its panel, prints and terminal; the pipe planner's note; out of service${ok ? '' : ': ' + notes.concat(errs.slice(e0)).join(' | ')}`);
  }
  // Part 5b, TIC-101 (util.js, panel.js, hmi.js): UCP-1 wired with the OF4 for TV-101's positioner; the start-up engineer's
  // loop lets the drink go warm (the HMI's faceplate and alarm); QA's work order fails with the wrong way, the timeline;
  // the answer passes and holds the drink near 4 °C; the PID's Action row, the live trend, the OF4 in the panel and on the prints
  if (part('tic')) {
    const e0 = errs.length, notes = [];
    await goPlant('factory');
    await p.click('[data-act=free]'); await p.waitForTimeout(1500);
    await p.evaluate(() => { if (!PLCF.factoryUI.isOpen() && !PLCF.game.save.factory) PLCF.factoryUI.open('job'); });
    if (await p.evaluate(() => PLCF.factoryUI.isOpen())) { await p.click('#fc-save'); await p.waitForTimeout(400); }
    const waitLine = async () => { for (let k = 0; k < 60; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && PLCF.game.LINE))) break; } catch (e) { /* reloading */ } } await p.waitForTimeout(1000); };
    if (!(await p.evaluate(() => !!(PLCF.game.save.factory && PLCF.game.save.factory.layout)))) {
      await p.click('#plan-line'); await p.waitForTimeout(400);
      await p.click('#fp-suggest'); await p.click('#fp-suggest'); await p.waitForTimeout(300);
      await p.click('#fp-build'); await waitLine();
    }
    await step('tic: utilities in service', async () => {
      await p.evaluate(() => {
        const f = PLCF.game.save.factory;
        // UCP-1 as new: the 'util' part before this one leaves UCP-1's save (its PLC keeps the integrator's program it
        // downloaded, and the same piping gives the same I/O list), and this part starts from the start-up engineer's loop
        delete PLCF.game.save.m.u1;
        for (const M of [PLCF.PIPE, PLCF.AIR, PLCF.SUMP]) { const c = M.ctxOf(f), s = M.suggest(c); M.setDraft(f, s); M.saveTest(f, M.commission(s, c)); M.install(f, c); }
        PLCF.game.persist(); sessionStorage.setItem('plcfactory.boot', 'play'); location.reload();
      }).catch(() => { /* the page reloads */ });
      await waitLine();
    });
    // UCP-1 in the panel planner: the integrator's drawing puts TV-101's positioner on the OF4
    let plan = null;
    await step('tic: wire UCP-1 with the OF4', async () => {
      await p.evaluate(() => PLCF.factoryUI.open('job')); await p.waitForTimeout(300);
      await p.click('#fc-wire'); await p.waitForTimeout(500);
      await p.selectOption('#cp-mach', 'utilities'); await p.waitForTimeout(500);
      await p.click('#cp-start'); await p.waitForTimeout(400);
      await p.click('#cp-test');
      for (let k = 0; k < 120; k++) { await p.waitForTimeout(250); if (await p.evaluate(() => !PLCF.panelPlan.state().testing)) break; }
      await p.waitForTimeout(400);
      plan = await p.evaluate(() => ({ svg: document.querySelector('#cpln svg') ? document.querySelector('#cpln svg').textContent.replace(/\s+/g, ' ') : '', side: document.querySelector('#cp-side').textContent.replace(/\s+/g, ' '), pass: !!(PLCF.panelPlan.state().last && PLCF.panelPlan.state().last.pass) }));
      await p.screenshot({ path: path.join(OUT, 'tic-planner.png') });
      const seen = new Set();
      await p.click('#cp-install');
      for (let k = 0; k < 50; k++) { await p.waitForTimeout(200); try { for (const t of await p.evaluate(() => [...document.querySelectorAll('#toasts .toast')].map(t => t.textContent))) seen.add(t); } catch (e) { /* reloading */ } if ([...seen].some(t => /UCP-1 runs the utilities now/.test(t))) break; }
      plan.toast = [...seen].find(t => /UCP-1 runs the utilities now/.test(t)) || [...seen].join(' | ');
      await p.waitForTimeout(800);
    });
    if (!plan || !plan.pass || !/AO \(OF4\)/.test(plan.svg) || !/OF4/.test(plan.svg) || !/Slot 4: the 5069-OF4 output card/.test(plan.side) || !/TV-101 TV101/.test(plan.side) || !/I\/O checkout.*Ch00 forced to 50 %: 12\.00 mA through TV-101's positioner/.test(plan.side)) notes.push('the planner: ' + JSON.stringify(plan && { pass: plan.pass, svg: plan.svg.slice(0, 160), side: (plan.side.match(/Slot 4.{0,120}/) || [''])[0], co: (plan.side.match(/Ch00 forced.{0,60}/) || [''])[0] }));
    if (plan && !/TIC-101 drives TV-101 from TT-101 through the OF4, with the loop as the integrator's start-up engineer left it: WO-7811 in UCP-1's terminal/.test(plan.toast || '')) notes.push('the in-service toast: ' + plan.toast);
    // the line runs on the start-up engineer's loop: TV-101 stays shut and the drink goes warm, on UCP-1's HMI
    const runFor = secs => p.evaluate(n => {
      const g = PLCF.game, F = PLCF.faults, M = g.MACHINES, PN = PLCF.PANEL;
      for (let i = 0; i < n; i++) for (const m of M) { m.plc.setInputs(F.elecIn(m, m.sim.inputs(), 0.01)); if (m.sim.analog) m.plc.setAnalog(F.elecAI(m, PLCF.lx.ai(m.sim))); m.plc.scan(10); m.sim.applyOutputs(F.elecOut(m, m.plc.out(), 0.01)); if (m.sim.setAO) m.sim.setAO(m.panel && PN.ao ? PN.ao(m, m.plc.AO) : m.plc.AO); m.sim.step(0.01); }
    }, Math.round(secs * 100));
    let warm = null;
    await step('tic: the start-up engineer\'s loop', async () => {
      await p.evaluate(() => PLCF.hmi.open(null)); await p.waitForTimeout(400);
      await lineStart();
      await p.evaluate(() => PLCF.hmi.close());
      await runFor(60);
      await p.evaluate(() => PLCF.hmi.open(PLCF.game.MACHINES.find(m => m.kind === 'utility'))); await p.waitForTimeout(900);
      warm = await p.evaluate(() => { const u = PLCF.game.MACHINES.find(m => m.kind === 'utility'), h = document.querySelector('#hmi'); return { text: h.textContent.replace(/\s+/g, ' '), charts: h.querySelectorAll('.hm-tic-tr').length, lines: h.querySelectorAll('.hm-tic-tr polyline').length, drink: u.line.product.drinkT(), pos: u.sim.tvPos }; });
      await p.screenshot({ path: path.join(OUT, 'tic-hmi-warm.png') });
      await p.evaluate(() => PLCF.hmi.close());
    });
    if (!warm || !/TIC-101: the drink's temperature loop/.test(warm.text) || !/E = SP − PV/.test(warm.text) || !/Drink warm: TT-101 reads/.test(warm.text) || warm.charts !== 2 || warm.lines < 3 || warm.drink < 10 || warm.pos > 0.01) notes.push('the warm drink on the HMI: ' + JSON.stringify(warm && { drink: warm.drink, pos: warm.pos, charts: warm.charts, lines: warm.lines, text: (warm.text.match(/TIC-101: the drink.{0,200}/) || [''])[0] }));
    // QA's work order: the starter fails the wrong way round; the timeline; the answer passes
    let wo = null;
    await step('tic: QA\'s work order', async () => {
      await p.evaluate(() => { PLCF.game.save.m.u1.pens = ['I:1.1', 'O:1.0']; PLCF.game.openTerm(PLCF.game.MACHINES.find(m => m.kind === 'utility')); }); await p.waitForTimeout(800);
      await p.click('[data-wo="WO-U2"]'); await p.waitForTimeout(400);
      wo = { brief: await p.evaluate(() => document.querySelector('#wo-body').textContent.replace(/\s+/g, ' ')) };
      await p.click('#wo-starter'); await p.waitForTimeout(300);
      await p.evaluate(() => document.querySelector('#wo-test').click());
      for (let k = 0; k < 120; k++) { await p.waitForTimeout(250); if (await p.evaluate(() => !!document.querySelector('#wo-result .result'))) break; }
      await p.waitForTimeout(300);
      wo.fail = await p.evaluate(() => document.querySelector('#wo-result').textContent.replace(/\s+/g, ' '));
      await p.evaluate(() => document.querySelector('#wo-result').scrollIntoView()); await p.waitForTimeout(200);
      await p.screenshot({ path: path.join(OUT, 'tic-wo-fail.png') });
      await p.click('#wo-timeline'); await p.waitForTimeout(900);
      wo.tl = await p.evaluate(() => [...document.querySelectorAll('#term .tr-title, #term .tr-fail')].map(e => e.textContent).join(' ').replace(/\s+/g, ' ') + ' | ' + [...document.querySelectorAll('#term .tr-row, #term [data-sig]')].slice(0, 40).map(e => e.textContent).join(' ').replace(/\s+/g, ' '));
      await p.screenshot({ path: path.join(OUT, 'tic-timeline.png') });
      // the PID's Action row in the editor
      await p.evaluate(() => { const g = PLCF.game, e = g.editor, i = e.prog.rungs.findIndex(r => r.out && r.out.op === 'PID'); document.querySelector('[data-tab="ladder"]').click(); e.sel = { r: i, coil: true }; e.render(); });
      await p.waitForTimeout(500);
      wo.form = await p.evaluate(() => { const b = [...document.querySelectorAll('button[data-ca]')]; return b.map(x => (x.querySelector('b') || x).textContent + (x.classList.contains('on') ? '*' : '')).join(' | '); });
      await p.screenshot({ path: path.join(OUT, 'tic-pid-form.png') });
      // the answer
      await p.evaluate(() => document.querySelector('[data-tab="wo"]').click()); await p.waitForTimeout(300);
      await p.click('#wo-ans'); await p.waitForTimeout(200); await p.click('#wo-ans'); await p.waitForTimeout(300);
      await p.evaluate(() => document.querySelector('[data-tab="wo"]').click()); await p.waitForTimeout(300);
      await p.evaluate(() => document.querySelector('#wo-test').click());
      for (let k = 0; k < 120; k++) { await p.waitForTimeout(250); if (await p.evaluate(() => /passed/.test((document.querySelector('#wo-result .result') || { textContent: '' }).textContent))) break; }
      wo.pass = await p.evaluate(() => ({ res: document.querySelector('#wo-result').textContent.replace(/\s+/g, ' '), done: !!PLCF.game.save.m.u1.done['WO-U2'] }));
      await p.screenshot({ path: path.join(OUT, 'tic-wo-pass.png') });
      // the live trend with TT101 and TV101 while the line runs
      await runFor(30);
      await p.evaluate(() => document.querySelector('[data-tab="trends"]').click()); await p.waitForTimeout(300);
      await p.evaluate(() => { const b = document.querySelector('[data-tv="live"]'); if (b) b.click(); }); await p.waitForTimeout(1500);
      wo.live = await p.evaluate(() => (document.querySelector('#tr-pens') || { textContent: '' }).textContent.replace(/\s+/g, ' '));
      await p.screenshot({ path: path.join(OUT, 'tic-live-trend.png') });
      await p.evaluate(() => PLCF.game.closeTerm());
    });
    if (!wo || !/WO-7811/.test(wo.brief) || !/TIC-101: keep the drink cold/.test(wo.brief) || !/Load starting program/.test(wo.brief)) notes.push('the work order: ' + (wo && wo.brief.slice(0, 200)));
    if (wo && !/Commissioning test failed/.test(wo.fail || '') || wo && !/TV-101 stayed shut with the drink warmer than the setpoint: the loop pushes the wrong way/.test(wo.fail || '') || wo && !/The loop is rung \d+, the PID that writes TV101/.test(wo.fail || '')) notes.push('the failing test: ' + (wo && (wo.fail || '').slice(0, 400)));
    if (wo && !(/WO-7811 TIC-101: keep the drink cold failed/.test(wo.tl || '') && /Went wrong at 60\.\d+ s/.test(wo.tl || ''))) notes.push('the timeline: ' + (wo.tl || '').slice(0, 300));
    if (wo && !/E = SP − PV\*/.test(wo.form || '')) notes.push('the PID form: ' + wo.form);
    if (wo && (!wo.pass || !/Commissioning test passed/.test(wo.pass.res) || !/Settled: TT-101 within 0\.5 °C of 4\.0 °C/.test(wo.pass.res) || !wo.pass.done)) notes.push('the answer: ' + JSON.stringify(wo.pass));
    if (wo && !(/TT101/.test(wo.live || '') && /TV101/.test(wo.live || ''))) notes.push('the live trend pens: ' + wo.live);
    // after the answer: the drink comes back to 4 °C; the faceplate; the OF4 in the panel and on the prints
    let fixed = null;
    await step('tic: the loop holds the drink', async () => {
      await runFor(150);
      await p.evaluate(() => PLCF.hmi.open(PLCF.game.MACHINES.find(m => m.kind === 'utility'))); await p.waitForTimeout(900);
      fixed = await p.evaluate(() => { const u = PLCF.game.MACHINES.find(m => m.kind === 'utility'), h = document.querySelector('#hmi'); return { text: h.textContent.replace(/\s+/g, ' '), pv: u.plc.word('I:1.1'), pos: u.sim.tvPos, n: (u.sim.ticHist || []).length }; });
      await p.screenshot({ path: path.join(OUT, 'tic-hmi.png') });
      await p.evaluate(() => PLCF.hmi.close());
      await step('UCP-1 in 3D with the OF4', async () => { await check3d('TIC-101'); await p.evaluate(() => PLCF.cabinet.open(PLCF.game.MACHINES.find(m => m.kind === 'utility'))); await p.waitForTimeout(600); await p.screenshot({ path: path.join(OUT, 'tic-panel3d.png') }); await p.evaluate(() => PLCF.cabinet.close()); });
      await p.evaluate(() => PLCF.cabinet.set3d(false));
      await p.evaluate(() => PLCF.cabinet.open(PLCF.game.MACHINES.find(m => m.kind === 'utility'))); await p.waitForTimeout(500);
      await p.evaluate(() => { const r = document.querySelector('#cabview [data-p="aout:0"]'); if (r) r.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); }); await p.waitForTimeout(400);
      fixed.cab = await p.evaluate(() => document.querySelector('#cabview').textContent.replace(/\s+/g, ' '));
      await p.screenshot({ path: path.join(OUT, 'tic-cabinet.png') });
      await p.evaluate(() => PLCF.cabinet.set3d(true));
      await p.evaluate(() => PLCF.cabinet.close());
      await p.evaluate(() => PLCF.prints.open(PLCF.game.MACHINES.find(m => m.kind === 'utility'), 'aout:0')); await p.waitForTimeout(600);
      fixed.prints = await p.evaluate(() => document.querySelector('#prints').textContent.replace(/\s+/g, ' '));
      await p.screenshot({ path: path.join(OUT, 'tic-prints.png') });
      await p.evaluate(() => PLCF.prints.close());
    });
    if (!fixed || !(fixed.pv > 3.3 && fixed.pv < 4.7) || !(fixed.pos > 0.1 && fixed.pos < 0.8) || !/E = PV − SP/.test(fixed.text) || !/Mode ?Auto/.test(fixed.text) || /Drink warm/.test(fixed.text.split('Alarm history')[0])) notes.push('the fixed loop: ' + JSON.stringify(fixed && { pv: fixed.pv, pos: fixed.pos, n: fixed.n, text: (fixed.text.match(/TIC-101: the drink.{0,240}/) || [''])[0] }));
    if (fixed && (!/Slot 4 5069-OF4/.test(fixed.cab || '') || !/Local:4:O\.Ch00 TV101, analog output/.test(fixed.cab || '') || !/\d+\.\d\d mA/.test(fixed.cab || ''))) notes.push('the OF4 in the panel: ' + (fixed.cab || '').slice(0, 300));
    if (fixed && (!/5069-OF4 SLOT 4/.test(fixed.prints || '') || !/POSITIONER, AIR TO OPEN/.test(fixed.prints || '') || !/TV-101 valve positioner/.test(fixed.prints || ''))) notes.push('the prints: ' + (fixed.prints || '').slice(0, 300));
    await step('tic: clear the job', async () => {
      await p.evaluate(() => PLCF.factoryUI.open('job')); await p.waitForTimeout(300);
      await p.evaluate(() => { document.querySelector('#fc-clear').click(); document.querySelector('#fc-clear').click(); });
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && !PLCF.game.save.factory && !PLCF.game.MACHINES.length))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(800);
    });
    const ok = !notes.length && errs.length === e0;
    if (!ok) fails++;
    console.log(`${ok ? 'ok  ' : 'FAIL'}  browser  tic        TIC-101: UCP-1 wired with the OF4; the start-up engineer's loop lets the drink go to ${warm ? warm.drink.toFixed(0) : '?'} °C (the faceplate, "Drink warm"); WO-7811 fails the wrong way with its timeline, the answer passes and holds ${fixed ? fixed.pv.toFixed(2) : '?'} °C; the PID's Action row, the live trend, the OF4 in the panel and the prints${notes.length ? ' -- ' + notes.join(' / ') : ''}${errs.length > e0 ? ' -- errors: ' + errs.slice(e0).join(' | ') : ''}`);
  }
  // Part 5a, your own program (progs.js): a capper you built has "Your own program" first in its terminal; a blank project
  // fails as empty; the starter rungs pass the basics but not the job (with a timeline); the answer passes and goes in service
  // (the note, the HUD row, the machine runs it, kept over a reload); back to the maker's program, and your last program loads again
  if (part('own')) {
    const e0 = errs.length, notes = [];
    await goPlant('factory');
    await p.click('[data-act=free]'); await p.waitForTimeout(1500);
    await p.evaluate(() => { if (!PLCF.factoryUI.isOpen() && !PLCF.game.save.factory) PLCF.factoryUI.open('job'); });
    if (await p.evaluate(() => PLCF.factoryUI.isOpen())) { await p.click('#fc-save'); await p.waitForTimeout(400); }
    const waitLine = async () => { for (let k = 0; k < 60; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && PLCF.game.LINE))) break; } catch (e) { /* reloading */ } } await p.waitForTimeout(1000); };
    if (!(await p.evaluate(() => !!(PLCF.game.save.factory && PLCF.game.save.factory.layout)))) {
      await p.click('#plan-line'); await p.waitForTimeout(400);
      await p.click('#fp-suggest'); await p.click('#fp-suggest'); await p.waitForTimeout(300);
      await p.click('#fp-build'); await waitLine();
    }
    // the capper built to its maker's design, tested and installed in the builder (the game reloads)
    let built = null;
    await step('build a capper', async () => {
      const B = () => p.evaluate(() => { const s = PLCF.machineBuilder.state(); return { T: s.type, dev: s.build.dev.map(d => d.job + '@' + d.x).join(' '), testing: s.testing, last: s.last ? { pass: s.last.pass } : null, play: !!s.play }; });
      await p.click('#build-mach'); await p.waitForTimeout(500);
      await p.click('[data-type=capper]'); await p.waitForTimeout(200);
      const a = await B();
      await p.click('#mb-maker'); await p.waitForTimeout(100);
      if ((await B()).dev === a.dev && a.dev) await p.click('#mb-maker');
      await p.waitForTimeout(200);
      await p.click('#mb-test');
      let b = null; for (let k = 0; k < 80; k++) { await p.waitForTimeout(250); b = await B(); if (!b.testing && b.last) break; }
      await p.waitForTimeout(800); b = await B();
      if (b.play) await p.click('#mb-stopw');
      if (!b.last || !b.last.pass) throw new Error('the capper\'s builder test: ' + JSON.stringify(b));
      await p.click('#mb-install');
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && PLCF.game.LINE && PLCF.game.MACHINES.some(m => m.st === 'capper' && m.yours)))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(800);
      built = await p.evaluate(() => { const m = PLCF.game.MACHINES.find(x => x.st === 'capper'); return { yours: !!m.yours, wo0: m.wos[0].num, own: !!m.ownProg, plc: JSON.stringify(m.save.plcProg) === JSON.stringify(m.maker), row: (PLCF.FACTORY.readout(PLCF.game.save.factory).find(r => r[0] === 'Programs') || [])[1] }; });
      if (!built.yours || built.wo0 !== 'WO-9141' || built.own || !built.plc || !/^The makers' programs/.test(built.row || '')) throw new Error('installed: ' + JSON.stringify(built));
    });
    const T = () => p.evaluate(() => {
      const G = PLCF.game, m = G.MACHINES.find(x => x.st === 'capper'), f = G.save.factory, q = sel => document.querySelector(sel);
      return { first: (q('[data-wo]') || { dataset: {} }).dataset.wo, own: !!m.ownProg, rungs: G.editor.prog.rungs.length, res: ((q('#wo-result') || {}).textContent || '').replace(/\s+/g, ' ').trim(),
        pass: !!q('#wo-result .result.pass'), fail: !!q('#wo-result .result.fail'), firstY: !!q('#wo-result li:first-child.y'), tl: !!q('#wo-timeline'), note: (q('.own-st') || {}).textContent || '',
        btns: [...document.querySelectorAll('.woacts button')].map(b => b.id).join(' '), prog: !!(f.progs && f.progs.capper), old: !!(f.progsOld && f.progsOld.capper),
        good: !!(f.progs && f.progs.capper) && JSON.stringify(m.good) === JSON.stringify(f.progs.capper.prog) };
    });
    const woTab = async () => { await p.click('.tab[data-tab=wo]'); await p.click('[data-wo="own-capper"]'); await p.waitForTimeout(200); };
    let t0 = null, t1 = null, t2 = null, t3 = null, t4 = null, t5 = null, runs = 0;
    await step('your own program', async () => {
      await p.evaluate(() => PLCF.game.openTerm(PLCF.game.MACHINES.find(m => m.st === 'capper'))); await p.waitForTimeout(800);
      await woTab(); t0 = await T();
      await p.screenshot({ path: path.join(OUT, 'own-wo.png') });
      // a blank project
      await p.click('#wo-blank'); await p.waitForTimeout(200); await woTab();
      await p.click('#wo-test'); await p.waitForTimeout(400); t1 = await T();
      // the starter rungs: the basics pass, the job does not
      await p.click('#wo-basics'); await p.waitForTimeout(200); await woTab();
      await p.click('#wo-test'); for (let k = 0; k < 20; k++) { await p.waitForTimeout(300); if (await p.$('#wo-result .result')) break; } t2 = await T();
      await p.evaluate(() => { const r = document.querySelector('#wo-result'); if (r) r.scrollIntoView({ block: 'end' }); }); await p.waitForTimeout(200);
      await p.screenshot({ path: path.join(OUT, 'own-starter.png') });
      if (t2.tl) { await p.click('#wo-timeline'); await p.waitForTimeout(600); runs = await p.evaluate(() => PLCF.trendUI.state().T.trace.runs.length); await p.screenshot({ path: path.join(OUT, 'own-timeline.png') }); }
      // the answer (the maker's program): passes and goes in service
      await woTab();
      await p.click('#wo-ans'); await p.waitForTimeout(200); await p.click('#wo-ans'); await p.waitForTimeout(200); await woTab();
      await p.click('#wo-test'); for (let k = 0; k < 20; k++) { await p.waitForTimeout(300); if (await p.$('#wo-result .result')) break; } t3 = await T();
      await p.evaluate(() => { const r = document.querySelector('#wo-result'); if (r) r.scrollIntoView({ block: 'end' }); }); await p.waitForTimeout(200);
      await p.screenshot({ path: path.join(OUT, 'own-pass.png') });
      await p.evaluate(() => PLCF.game.closeTerm());
    });
    if (!t0 || t0.first !== 'own-capper' || t0.own || !/runs its maker's program until yours passes/.test(t0.note) || !/wo-blank wo-basics/.test(t0.btns) || /wo-maker|wo-old/.test(t0.btns)) notes.push('the work order: ' + JSON.stringify(t0));
    if (!t1 || t1.rungs !== 0 || !t1.fail || !/The program is empty/.test(t1.res)) notes.push('the blank project: ' + JSON.stringify(t1));
    if (!t2 || !(t2.rungs >= 5) || !t2.fail || !t2.firstY || !t2.tl || !/Commissioning test failed Start, stop and the safety circuit/.test(t2.res) || runs !== 2) notes.push('the starter rungs: ' + JSON.stringify(Object.assign({ runs }, t2)));
    if (!t3 || !t3.pass || !t3.own || !t3.prog || !t3.good || !/^In service: the capper runs your program/.test(t3.note) || !/wo-maker/.test(t3.btns)) notes.push('the answer: ' + JSON.stringify(t3));
    let row = null;
    await step('in service over a reload', async () => {
      row = await p.evaluate(() => (PLCF.FACTORY.readout(PLCF.game.save.factory).find(r => r[0] === 'Programs') || [])[1]);
      await p.evaluate(() => { sessionStorage.setItem('plcfactory.boot', 'play'); location.reload(); }).catch(() => { /* the page reloads */ });
      await waitLine();
      t4 = await p.evaluate(() => { const m = PLCF.game.MACHINES.find(x => x.st === 'capper'), f = PLCF.game.save.factory; return { own: !!m.ownProg, wo0: m.wos[0].num, good: JSON.stringify(m.good) === JSON.stringify(f.progs.capper.prog) }; });
    });
    if (row !== 'Yours on 1 of the 1 machine you built') notes.push('the HUD row: ' + row);
    if (!t4 || !t4.own || t4.wo0 !== 'WO-9141' || !t4.good) notes.push('after a reload: ' + JSON.stringify(t4));
    await step('back to the maker\'s program', async () => {
      await p.evaluate(() => PLCF.game.openTerm(PLCF.game.MACHINES.find(m => m.st === 'capper'))); await p.waitForTimeout(800);
      await woTab();
      await p.click('#wo-maker'); await p.waitForTimeout(300); t5 = await T();
      await p.click('#wo-old'); await p.waitForTimeout(200);
      t5.oldRungs = await p.evaluate(() => PLCF.game.editor.prog.rungs.length === PLCF.game.save.factory.progsOld.capper.prog.rungs.length);
      await woTab(); await p.screenshot({ path: path.join(OUT, 'own-maker.png') });
      await p.evaluate(() => PLCF.game.closeTerm());
    });
    if (!t5 || t5.own || t5.prog || !t5.old || !/wo-old/.test(t5.btns) || /wo-maker/.test(t5.btns) || !t5.oldRungs) notes.push('back to the maker\'s: ' + JSON.stringify(t5));
    await step('clear the job', async () => {
      await p.evaluate(() => PLCF.factoryUI.open('job')); await p.waitForTimeout(300);
      await p.evaluate(() => { document.querySelector('#fc-clear').click(); document.querySelector('#fc-clear').click(); });
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && !PLCF.game.save.factory && !PLCF.game.MACHINES.length))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(800);
    });
    const ok = !notes.length && errs.length === e0;
    if (!ok) fails++;
    console.log(`${ok ? 'ok  ' : 'FAIL'}  browser  own        your own program on a capper you built: WO-9141 first, a blank project fails as empty, the starter rungs pass the basics (timeline ${runs} runs), the answer goes in service and stays over a reload, back to the maker's${ok ? '' : '\n      ' + notes.join('\n      ')}`);
  }
  // Part 5c: lost connections in your programs (GSV) and UCP-1's own program. The filler, the palletizer, your network and
  // UCP-1 in service the way the Node checks put them in; the filler's "Your own program" names VB1, the maker's program
  // fails at the pulled cable (the timeline marks it), the answer's GSV in the editor (the Module status piece only on a
  // machine with network modules), the answer passes; Network it with "Major fault" unchecked passes on your program;
  // UCP-1's WO-9101 first, the starter CPTs pass the loop check but not the bench
  if (part('net5c')) {
    const e0 = errs.length, notes = [];
    await goPlant('factory');
    await p.click('[data-act=free]'); await p.waitForTimeout(1500);
    await p.evaluate(() => { if (!PLCF.factoryUI.isOpen() && !PLCF.game.save.factory) PLCF.factoryUI.open('job'); });
    if (await p.evaluate(() => PLCF.factoryUI.isOpen())) { await p.click('#fc-save'); await p.waitForTimeout(400); }
    const waitLine = async () => { for (let k = 0; k < 60; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && PLCF.game.LINE))) break; } catch (e) { /* reloading */ } } await p.waitForTimeout(1000); };
    if (!(await p.evaluate(() => !!(PLCF.game.save.factory && PLCF.game.save.factory.layout)))) {
      await p.click('#plan-line'); await p.waitForTimeout(400);
      await p.click('#fp-suggest'); await p.click('#fp-suggest'); await p.waitForTimeout(300);
      await p.click('#fp-build'); await waitLine();
    }
    await step('net5c: your machines, network and UCP-1 in service', async () => {
      await p.evaluate(() => {
        const f = PLCF.game.save.factory, MK = PLCF.MK, N = PLCF.NET, PN = PLCF.PANEL;
        f.installed = f.installed || {}; for (const t of PLCF.PROGS.ORDER) f.installed[t] = MK.makerBuild(t);
        for (const M of [PLCF.PIPE, PLCF.AIR, PLCF.SUMP]) { const c = M.ctxOf(f), s = M.suggest(c); M.setDraft(f, s); M.saveTest(f, M.commission(s, c)); M.install(f, c); }
        const ps = PN.suggest(f, 'utilities'), pr = PN.commission(f, 'utilities', ps); PN.setDraft(f, 'utilities', ps); PN.saveTest(f, 'utilities', pr); PN.install(f, 'utilities');
        const ns = N.suggest(f); N.setDraft(f, ns); N.saveTest(f, N.commission(f, N.draft(f))); N.install(f);
        PLCF.game.persist(); sessionStorage.setItem('plcfactory.boot', 'play'); location.reload();
      }).catch(() => { /* the page reloads */ });
      await waitLine();
    });
    const W = () => p.evaluate(() => { const q = sel => document.querySelector(sel), tx = sel => ((q(sel) || {}).textContent || '').replace(/\s+/g, ' ').trim();
      return { body: tx('#wo-body'), res: tx('#wo-result'), pass: !!q('#wo-result .result.pass'), fail: !!q('#wo-result .result.fail'), tl: !!q('#wo-timeline'), note: tx('.own-st'),
        btns: [...document.querySelectorAll('.woacts button')].map(b => b.id).join(' '), first: (q('[data-wo]') || { dataset: {} }).dataset.wo, rungs: PLCF.game.editor.prog.rungs.length }; });
    const testIt = async () => {
      await p.evaluate(() => document.querySelector('[data-tab="wo"]').click()); await p.waitForTimeout(200);
      await p.evaluate(() => document.querySelector('#wo-test').click());
      for (let k = 0; k < 160; k++) { await p.waitForTimeout(250); if (await p.evaluate(() => !!document.querySelector('#wo-result .result'))) break; }
      await p.waitForTimeout(300);
      return W();
    };
    let f0 = null, f1 = null, f2 = null, f3 = null, cap = null;
    await step('net5c: the filler\'s own program and VB1', async () => {
      await p.evaluate(() => PLCF.game.openTerm(PLCF.game.MACHINES.find(m => m.st === 'filler'))); await p.waitForTimeout(800);
      await p.click('.tab[data-tab=wo]'); await p.click('[data-wo="own-filler"]'); await p.waitForTimeout(300);
      f0 = await W();
      // the maker's program, as the PLC has it: it runs on when VB1's cable comes out
      f1 = await testIt();
      await p.evaluate(() => document.querySelector('#wo-result').scrollIntoView()); await p.waitForTimeout(200);
      await p.screenshot({ path: path.join(OUT, 'net5c-maker.png') });
      if (f1.tl) {
        await p.click('#wo-timeline'); await p.waitForTimeout(900);
        f1.tlText = await p.evaluate(() => [...document.querySelectorAll('#term .tr-title, #term .tr-fail')].map(e => e.textContent).join(' ').replace(/\s+/g, ' '));
        await p.screenshot({ path: path.join(OUT, 'net5c-timeline.png') });
      }
      // the answer, and its GSV in the editor
      await p.evaluate(() => document.querySelector('[data-tab="wo"]').click()); await p.waitForTimeout(300);
      await p.click('#wo-ans'); await p.waitForTimeout(200); await p.click('#wo-ans'); await p.waitForTimeout(300);
      f2 = await p.evaluate(() => {
        const e = PLCF.game.editor, i = e.prog.rungs.findIndex(r => r.out && r.out.op === 'GSV');
        document.querySelector('[data-tab="ladder"]').click(); e.sel = { r: i, coil: true }; e.render();
        return { i, pieces: [...document.querySelectorAll('[data-piece]')].map(b => b.dataset.piece).join(' ') };
      });
      await p.waitForTimeout(500);
      f2.form = await p.evaluate(() => [...document.querySelectorAll('button[data-ginst], button[data-gattr]')].map(b => b.textContent.replace(/\s+/g, ' ').trim() + (b.classList.contains('on') ? '*' : '')).join(' | '));
      f2.desc = await p.evaluate(() => (document.querySelector('#wo-body .answer') || { textContent: '' }).textContent.replace(/\s+/g, ' '));
      await p.screenshot({ path: path.join(OUT, 'net5c-gsv.png') });
      f2.box = await p.evaluate(i => { const r = document.querySelectorAll('.rung')[i]; if (!r) return ''; r.scrollIntoView({ block: 'center' }); return r.textContent.replace(/\s+/g, ' '); }, f2.i);
      await p.waitForTimeout(300);
      await p.screenshot({ path: path.join(OUT, 'net5c-gsv-rung.png') });
      f3 = await testIt();
      await p.evaluate(() => document.querySelector('#wo-result').scrollIntoView()); await p.waitForTimeout(200);
      await p.screenshot({ path: path.join(OUT, 'net5c-pass.png') });
      await p.evaluate(() => PLCF.game.closeTerm());
      // the capper has no network modules: no Module status piece
      await p.evaluate(() => PLCF.game.openTerm(PLCF.game.MACHINES.find(m => m.st === 'capper'))); await p.waitForTimeout(800);
      cap = await p.evaluate(() => { document.querySelector('[data-tab="ladder"]').click(); return [...document.querySelectorAll('[data-piece]')].map(b => b.dataset.piece).join(' '); });
      await p.evaluate(() => PLCF.game.closeTerm());
    });
    if (!f0 || f0.first !== 'own-filler' || !/Your network has VB1, the valve bank, in its I\/O tree: the test pulls its cable with it running\./.test(f0.body) || !/VB1's cable pulled with the filler running: it stops with the red light/.test(f0.body)) notes.push('the filler\'s work order: ' + JSON.stringify(f0 && f0.body.slice(0, 400)));
    if (!f1 || !f1.fail || !/VB1's cable comes out: the filler stops, red light\): VB1 \(the valve bank with its fill valves\) is not talking: its connection timed out \(16#0203\)/.test(f1.res) || !/Read VB1's connection with a GSV/.test(f1.res)
      || !/Failed at 1\d\.\d+ s/.test(f1.tlText || '')) notes.push('the maker\'s program: ' + JSON.stringify(f1 && { res: f1.res.slice(0, 400), tl: f1.tlText }));
    if (!f2 || !(f2.i >= 0) || !/\bGSV\b/.test(f2.pieces) || !/VB1[^|]*\*/.test(f2.form || '') || !/FaultCode[^|]*\*/.test(f2.form || '') || !/GSV Module VB1 FaultCode → VB1_FAULT/.test(f2.desc || '') || !/Class Name ?Module ?Instance Name ?VB1 ?Attribute Name ?FaultCode ?Dest ?VB1_FAULT/.test(f2.box || '')) notes.push('the GSV in the editor: ' + JSON.stringify(f2));
    if (!f3 || !f3.pass || !/an E-stop and VB1's cable pulled all behave/.test(f3.res) || !/^In service: the filler runs your program/.test(f3.note)) notes.push('the answer: ' + JSON.stringify(f3 && { res: f3.res.slice(0, 300), note: f3.note }));
    if (cap === null || /\bGSV\b/.test(cap)) notes.push('the capper\'s palette: ' + cap);
    // Network it: "Major fault on controller" unchecked on VB1; the cable pulls pass on your program
    let n1 = null;
    await step('net5c: Network it with the major fault unchecked', async () => {
      await p.evaluate(() => PLCF.factoryUI.open('job')); await p.waitForTimeout(300);
      await p.click('#fc-net'); await p.waitForTimeout(500);
      await p.click('#nw-map [data-mach="filler"]'); await p.waitForTimeout(300);
      n1 = { on: await p.evaluate(() => document.querySelector('#nw-side').textContent.replace(/\s+/g, ' ')) };
      await p.click('#nw-side [data-mf="VB1"]'); await p.waitForTimeout(300);
      n1.off = await p.evaluate(() => document.querySelector('#nw-side').textContent.replace(/\s+/g, ' '));
      await p.click('#nw-test');
      for (let k = 0; k < 160; k++) { await p.waitForTimeout(250); if (await p.evaluate(() => !PLCF.netPlan.state().testing)) break; }
      await p.waitForTimeout(400);
      n1.last = await p.evaluate(() => { const s = PLCF.netPlan.state().last; return s ? { pass: s.pass, text: JSON.stringify(s).match(/VB1 to its switch[^"]*/g) } : null; });
      await p.screenshot({ path: path.join(OUT, 'net5c-network.png') });
      await p.evaluate(() => PLCF.netPlan.close()); await p.waitForTimeout(300);
    });
    if (!n1 || !/Checked: a lost connection faults the whole controller/.test(n1.on) || !/Unchecked: the controller runs on without it, so only a program that reads it with a GSV stops the machine/.test(n1.off)
      || !n1.last || !n1.last.pass || !/your program stopped the filler with the red light \(it reads VB1 with a GSV\)/.test((n1.last.text || []).join(' '))) notes.push('Network it: ' + JSON.stringify(n1).slice(0, 600));
    // UCP-1's own program
    let u = null;
    await step('net5c: UCP-1\'s own program', async () => {
      await p.evaluate(() => PLCF.game.openTerm(PLCF.game.MACHINES.find(m => m.kind === 'utility'))); await p.waitForTimeout(800);
      await p.click('.tab[data-tab=wo]'); await p.waitForTimeout(200);
      const first = await p.evaluate(() => [...document.querySelectorAll('[data-wo]')].map(b => b.dataset.wo).join(' '));
      await p.click('[data-wo="own-utilities"]'); await p.waitForTimeout(300);
      u = Object.assign(await W(), { list: first });
      await p.click('#wo-blank'); await p.waitForTimeout(200); await p.click('.tab[data-tab=wo]'); await p.waitForTimeout(200);
      const t0 = await p.evaluate(() => document.querySelectorAll('#toasts .toast').length);
      await p.click('#wo-basics'); await p.waitForTimeout(300);
      u.toast = await p.evaluate(n => [...document.querySelectorAll('#toasts .toast')].slice(n).map(t => t.textContent).join(' | '), t0);
      u.after = await testIt();
      await p.evaluate(() => document.querySelector('#wo-result').scrollIntoView()); await p.waitForTimeout(200);
      await p.screenshot({ path: path.join(OUT, 'net5c-ucp1.png') });
      await p.evaluate(() => PLCF.game.closeTerm());
    });
    if (!u || !/^own-utilities WO-U1 WO-U2$/.test(u.list) || !/WO-9101/.test(u.body) || !/UCP-1 came with the integrator's program\. Write your own/.test(u.body) || !/UCP-1 runs the integrator's program until yours passes this test/.test(u.note)
      || !/Starter rungs added at the top: a CPT for each transmitter/.test(u.toast || '') || !u.after || u.after.rungs !== 4 || !u.after.fail || !/Loop check: all 4 transmitters read right at 4, 12 and 20 mA/.test(u.after.res) || !/The filler started, but P-101 didn't run/.test(u.after.res)) notes.push('UCP-1: ' + JSON.stringify(u && { list: u.list, note: u.note, toast: u.toast, res: u.after && u.after.res.slice(0, 300), rungs: u.after && u.after.rungs }));
    await step('net5c: clear the job', async () => {
      await p.evaluate(() => PLCF.factoryUI.open('job')); await p.waitForTimeout(300);
      await p.evaluate(() => { document.querySelector('#fc-clear').click(); document.querySelector('#fc-clear').click(); });
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && !PLCF.game.save.factory && !PLCF.game.MACHINES.length))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(800);
    });
    const ok = !notes.length && errs.length === e0;
    if (!ok) fails++;
    console.log(`${ok ? 'ok  ' : 'FAIL'}  browser  net5c      lost connections: the filler's own program names VB1, the maker's fails at the pulled cable (timeline ${f1 && f1.tlText ? (f1.tlText.match(/Failed at [\d.]+ s/) || [''])[0] : '?'}), the answer's GSV in the editor and it passes; Network it passes with Major fault unchecked on your program; UCP-1's WO-9101 first, the starter CPTs pass the loop check  ${notes.join(' | ')}${errs.length > e0 ? ' errors: ' + errs.slice(e0).join(' | ') : ''}`);
  }
  // (Part 5d) the drives run over EtherNet/IP: Power it, your own program for the unscrambler running VFD1, the hall
  if (part('vfd5d')) {
    const e0 = errs.length, notes = [];
    await goPlant('factory');
    await p.click('[data-act=free]'); await p.waitForTimeout(1500);
    await p.evaluate(() => { if (!PLCF.factoryUI.isOpen() && !PLCF.game.save.factory) PLCF.factoryUI.open('job'); });
    if (await p.evaluate(() => PLCF.factoryUI.isOpen())) { await p.click('#fc-save'); await p.waitForTimeout(400); }
    const waitLine = async () => { for (let k = 0; k < 60; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && PLCF.game.LINE))) break; } catch (e) { /* reloading */ } } await p.waitForTimeout(1000); };
    if (!(await p.evaluate(() => !!(PLCF.game.save.factory && PLCF.game.save.factory.layout)))) {
      await p.click('#plan-line'); await p.waitForTimeout(400);
      await p.click('#fp-suggest'); await p.click('#fp-suggest'); await p.waitForTimeout(300);
      await p.click('#fp-build'); await waitLine();
    }
    let boot = null;
    await step('vfd5d: VFD1 on EtherNet/IP, your network in service', async () => {
      await p.evaluate(() => {
        const f = PLCF.game.save.factory, MK = PLCF.MK, N = PLCF.NET, W = PLCF.PWR;
        f.installed = f.installed || {}; for (const t of PLCF.PROGS.ORDER) f.installed[t] = MK.makerBuild(t);
        const cw = W.ctxOf(f), sw = W.suggest(f), id = 'unscrambler:M1', lead = sw.br[id].leads;
        sw.br[id] = W.sizeBranch(W.motorOf(cw, id), { vfd: true }); sw.br[id].leads = lead; Object.assign(sw.br[id].p, { 46: 5, 47: 15 });
        for (const m of cw.motors) { const b = sw.br[m.id]; if (b && W.bump(m, b).dir < 0) b.leads = '132'; }
        W.setDraft(f, sw); W.saveTest(f, W.commission(f, sw)); W.install(f);
        const ns = N.suggest(f); N.setDraft(f, ns); N.saveTest(f, N.commission(f, N.draft(f))); N.install(f);
        PLCF.game.persist(); sessionStorage.setItem('plcfactory.facpwr', '1'); sessionStorage.setItem('plcfactory.boot', 'play'); location.reload();
      }).catch(() => { /* the page reloads */ });
      await waitLine();
      // the boot toast (it shows 0.7 s after the boot, for about 4 s)
      let bt = '';
      for (let k = 0; k < 30 && !/480 V side/.test(bt); k++) { bt = await p.evaluate(() => [...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | ')); if (!/480 V side/.test(bt)) await p.waitForTimeout(200); }
      boot = await p.evaluate(() => { const m = PLCF.game.MACHINES.find(x => x.st === 'unscrambler'), d = m && m.drv && m.drv.VFD1;
        return { pwr: !!PLCF.PWR.inService(PLCF.game.save.factory), net: !!PLCF.NET.inService(PLCF.game.save.factory), drv: d ? { startNet: d.startNet, refNet: d.refNet, none: !!d.none } : null,
          conv: Object.keys(m.io).some(a => m.io[a].tag === 'CONV'), tags: Object.keys(m.io).filter(a => /^VFD1:/.test(a)).length }; });
      boot.toast = bt;
    });
    if (!boot || !boot.pwr || !boot.net || !boot.drv || !boot.drv.startNet || !boot.drv.refNet || boot.drv.none || boot.conv || boot.tags !== 9
      || !/the unscrambler has a drive that starts over EtherNet\/IP now \(P046 5\), but the maker's program only turns on terminal 02, which the drive ignores: it stands until your own program runs the drive/.test(boot.toast)) notes.push('the set-up: ' + JSON.stringify(boot));
    // Power it: the drive's network settings
    let pw = null;
    await step('vfd5d: Power it shows P046 5, P047 15, C143 and C144', async () => {
      await p.evaluate(() => PLCF.factoryUI.open('job')); await p.waitForTimeout(300);
      await p.click('#fc-power'); await p.waitForTimeout(500);
      await p.click('#wp-svg [data-sel="m:unscrambler:M1"]'); await p.waitForTimeout(300);
      pw = await p.evaluate(() => { const v = k => { const e = document.querySelector(`#wp-side select[data-pp="${k}"]`); return e ? e.options[e.selectedIndex].text : null; };
        return { p46: v(46), p47: v(47), c143: v(143), c144: v(144), opts: [...(document.querySelector('#wp-side select[data-pp="143"]') || { options: [] }).options].map(o => o.text).join(','),
          help: (document.querySelector('#wp-side') || { textContent: '' }).textContent.replace(/\s+/g, ' ') }; });
      await p.screenshot({ path: path.join(OUT, 'vfd5d-power.png') });
      await p.evaluate(() => PLCF.pwrPlan.close()); await p.waitForTimeout(300);
    });
    if (!pw || pw.p46 !== '5 EtherNet/IP' || pw.p47 !== '15 EtherNet/IP' || pw.c143 !== '0 Fault' || pw.c144 !== '0 Fault' || pw.opts !== '0 Fault,1 Stop,2 Zero Data,3 Hold Last'
      || !/P046 5 and P047 15: your own program starts it and sends its speed over EtherNet\/IP/.test(pw.help)) notes.push('Power it: ' + JSON.stringify(pw).slice(0, 500));
    const W = () => p.evaluate(() => { const q = sel => document.querySelector(sel), tx = sel => ((q(sel) || {}).textContent || '').replace(/\s+/g, ' ').trim();
      return { body: tx('#wo-body'), res: tx('#wo-result'), pass: !!q('#wo-result .result.pass'), fail: !!q('#wo-result .result.fail'), tl: !!q('#wo-timeline'), note: tx('.own-st'), rungs: PLCF.game.editor.prog.rungs.length }; });
    const testIt = async () => {
      await p.evaluate(() => document.querySelector('[data-tab="wo"]').click()); await p.waitForTimeout(200);
      await p.evaluate(() => document.querySelector('#wo-test').click());
      for (let k = 0; k < 160; k++) { await p.waitForTimeout(250); if (await p.evaluate(() => !!document.querySelector('#wo-result .result'))) break; }
      await p.waitForTimeout(300);
      return W();
    };
    let o0 = null, o1 = null, o2 = null, o3 = null;
    await step('vfd5d: the unscrambler\'s own program runs VFD1', async () => {
      await p.evaluate(() => PLCF.game.openTerm(PLCF.game.MACHINES.find(m => m.st === 'unscrambler'))); await p.waitForTimeout(800);
      await p.click('.tab[data-tab=wo]'); await p.click('[data-wo="own-unscrambler"]'); await p.waitForTimeout(300);
      o0 = await W();
      // the maker's program, as the PLC has it: VFD1 never starts
      o1 = await testIt();
      await p.evaluate(() => document.querySelector('#wo-result').scrollIntoView()); await p.waitForTimeout(200);
      await p.screenshot({ path: path.join(OUT, 'vfd5d-maker.png') });
      if (o1.tl) {
        await p.click('#wo-timeline'); await p.waitForTimeout(900);
        o1.tlText = await p.evaluate(() => [...document.querySelectorAll('#term .tr-title, #term .tr-fail')].map(e => e.textContent).join(' ').replace(/\s+/g, ' '));
        o1.rows = await p.evaluate(() => (document.querySelector('#term') || { textContent: '' }).textContent.includes('Drives on EtherNet/IP'));
        await p.screenshot({ path: path.join(OUT, 'vfd5d-timeline.png') });
      }
      // the starter rungs, on a blank project, leave the belt's rungs to you
      await p.evaluate(() => document.querySelector('[data-tab="wo"]').click()); await p.waitForTimeout(300);
      await p.click('#wo-blank'); await p.waitForTimeout(300);
      await p.evaluate(() => document.querySelector('[data-tab="wo"]').click()); await p.waitForTimeout(300);
      await p.click('#wo-basics'); await p.waitForTimeout(300);
      o2 = { toast: await p.evaluate(() => [...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | ')), outs: await p.evaluate(() => PLCF.game.editor.prog.rungs.map(r => r.out && r.out.addr).join(',')) };
      // the answer: its drive rungs, the tag list and the I/O tab
      await p.evaluate(() => document.querySelector('[data-tab="wo"]').click()); await p.waitForTimeout(300);
      await p.click('#wo-ans'); await p.waitForTimeout(200); await p.click('#wo-ans'); await p.waitForTimeout(300);
      o2.ans = await p.evaluate(() => PLCF.game.editor.prog.rungs.map(r => r.out && r.out.addr).filter(a => /^VFD1:/.test(a)).join(','));
      await p.evaluate(() => { document.querySelector('[data-tab="ladder"]').click(); }); await p.waitForTimeout(400);
      o2.rung = await p.evaluate(() => { const r = [...document.querySelectorAll('.rung')].find(x => /VFD1:O\.Start/.test(x.textContent)); if (!r) return ''; r.scrollIntoView({ block: 'center' }); return r.textContent.replace(/\s+/g, ' '); });
      await p.waitForTimeout(300);
      await p.screenshot({ path: path.join(OUT, 'vfd5d-rungs.png') });
      await p.click('#lad-tags'); await p.waitForTimeout(300);
      o2.tags = await p.evaluate(() => { const b = document.querySelector('#lad-tagbox'); return b ? b.textContent.replace(/\s+/g, ' ') : ''; });
      await p.screenshot({ path: path.join(OUT, 'vfd5d-tags.png') });
      await p.click('#lad-tags'); await p.waitForTimeout(200);
      await p.evaluate(() => document.querySelector('[data-tab="io"]').click()); await p.waitForTimeout(400);
      o2.io = await p.evaluate(() => (document.querySelector('#io-table') || { textContent: '' }).textContent.replace(/\s+/g, ' '));
      o3 = await testIt();
      await p.evaluate(() => document.querySelector('#wo-result').scrollIntoView()); await p.waitForTimeout(200);
      await p.screenshot({ path: path.join(OUT, 'vfd5d-pass.png') });
      await p.evaluate(() => PLCF.game.closeTerm());
    });
    if (!o0 || !/VFD1, the belt's drive, takes its start and its speed over EtherNet\/IP \(P046 5, P047 15 in Power it\)/.test(o0.body) || !/VFD1 runs the belt at 60\.00 Hz, and STOP stops it/.test(o0.body)) notes.push('the work order: ' + (o0 && o0.body.slice(0, 500)));
    if (!o1 || !o1.fail || !/VFD1 did not start: nothing sets VFD1:O\.Start/.test(o1.res) || !/Failed at 1\.\d+ s/.test(o1.tlText || '') || !o1.rows) notes.push('the maker\'s program: ' + JSON.stringify(o1 && { res: o1.res.slice(0, 300), tl: o1.tlText, rows: o1.rows }));
    if (!o2 || !/VFD1 starts the belt over EtherNet\/IP, so the belt's rungs \(and READY with them\) are yours/.test(o2.toast) || /O:0\/0/.test(o2.outs)) notes.push('the starter rungs: ' + JSON.stringify(o2 && { toast: o2.toast, outs: o2.outs }));
    if (!o2 || o2.ans !== 'VFD1:O.Start,VFD1:O.Stop,VFD1:O.FreqCommand,VFD1:O.ClearFaults' || !/VFD1:O\.Start/.test(o2.rung)) notes.push('the answer\'s drive rungs: ' + JSON.stringify(o2 && { ans: o2.ans, rung: o2.rung }));
    if (!o2 || !/Drives on EtherNet\/IP \(module-defined tags\)/.test(o2.tags) || !/VFD1:I\.Faulted/.test(o2.tags)) notes.push('the tag list: ' + (o2 && o2.tags.slice(0, 300)));
    if (!o2 || !/VFD1:O\.FreqCommand ?INT, VFD1 on EtherNet\/IP/.test(o2.io)) notes.push('the I/O tab: ' + (o2 && o2.io.slice(-400)));
    if (!o3 || !o3.pass || !/STOP, VFD1 tripping, an E-stop and VFD1's cable pulled all behave/.test(o3.res) || !/^In service: the unscrambler runs your program/.test(o3.note)) notes.push('the answer: ' + JSON.stringify(o3 && { res: o3.res.slice(0, 300), note: o3.note }));
    // in the hall: VFD1 runs the belt from your program; its cable out
    let h = null;
    await step('vfd5d: VFD1 in the hall', async () => {
      // a download puts the controller in PROG: with C144 0 Fault the drive faults (F073); STOP clears it in your program
      await p.evaluate(() => { const m = PLCF.game.MACHINES.find(x => x.st === 'unscrambler'); PLCF.game.download(m, m.good); });
      for (let k = 0; k < 30; k++) { await p.waitForTimeout(200); if (await p.evaluate(() => PLCF.game.MACHINES.find(x => x.st === 'unscrambler').plc.mode === 'RUN')) break; }
      await p.waitForTimeout(300);
      h = { dl: await p.evaluate(() => { const m = PLCF.game.MACHINES.find(x => x.st === 'unscrambler'); return { fault: m.drv.VFD1.fault, mode: m.plc.mode }; }) };
      await p.evaluate(() => { const m = PLCF.game.MACHINES.find(x => x.st === 'unscrambler'); PLCF.game.press(m.id, 'stop', true); }); await p.waitForTimeout(300);
      await p.evaluate(() => { const m = PLCF.game.MACHINES.find(x => x.st === 'unscrambler'); PLCF.game.press(m.id, 'stop', false); }); await p.waitForTimeout(300);
      await p.evaluate(() => { for (const m of PLCF.game.MACHINES) if (m.kind !== 'utility') PLCF.game.press(m.id, 'start', true); }); await p.waitForTimeout(400);
      await p.evaluate(() => { for (const m of PLCF.game.MACHINES) if (m.kind !== 'utility') PLCF.game.press(m.id, 'start', false); }); await p.waitForTimeout(4000);
      const st = () => p.evaluate(() => { const m = PLCF.game.MACHINES.find(x => x.st === 'unscrambler'), d = m.drv.VFD1;
        return { hz: d.hz, fault: d.fault, v: +m.sim.v.toFixed(2), ro: PLCF.game.readout(m).filter(r => r[0] === 'Network').map(r => r[1]).join(), toast: [...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | ') }; });
      h.run = await st();
      // VFD1's cable out at the panel's Network tab
      await p.evaluate(() => PLCF.cabinet.open(PLCF.game.MACHINES.find(m => m.st === 'unscrambler'), 'net:')); await p.waitForTimeout(500);
      await p.click('#cabview .cv-acts [data-a="net:VFD1"]');
      for (let k = 0; k < 30; k++) { await p.waitForTimeout(200); if (await p.evaluate(() => PLCF.game.MACHINES.find(m => m.st === 'unscrambler').drv.VFD1.fault === 73)) break; }
      await p.waitForTimeout(400);
      h.out = await st();
      await p.screenshot({ path: path.join(OUT, 'vfd5d-cab-vfd1-out.png') });
      // back in: once it is Running again, STOP clears F073 and START runs it
      await p.click('#cabview .cv-acts [data-a="net:VFD1"]');
      for (let k = 0; k < 60; k++) { await p.waitForTimeout(250); if (await p.evaluate(() => PLCF.game.MACHINES.find(m => m.st === 'unscrambler').net.conn.VFD1.st === 'run')) break; }
      await p.evaluate(() => PLCF.cabinet.close()); await p.waitForTimeout(300);
      const m = await p.evaluate(() => PLCF.game.MACHINES.find(x => x.st === 'unscrambler').id);
      h.plugged = await st();
      await p.evaluate(id => PLCF.game.press(id, 'stop', true), m); await p.waitForTimeout(300); await p.evaluate(id => PLCF.game.press(id, 'stop', false), m); await p.waitForTimeout(300);
      await p.evaluate(id => PLCF.game.press(id, 'start', true), m); await p.waitForTimeout(300); await p.evaluate(id => PLCF.game.press(id, 'start', false), m);
      for (let k = 0; k < 30; k++) { await p.waitForTimeout(200); if (await p.evaluate(() => PLCF.game.MACHINES.find(m => m.st === 'unscrambler').drv.VFD1.hz === 60)) break; }
      h.back = await st();
      await p.screenshot({ path: path.join(OUT, 'vfd5d-hall.png') });
    });
    if (!h || !h.dl || h.dl.fault !== 73 || h.dl.mode !== 'RUN' || h.run.hz !== 60 || !(h.run.v > 0) || h.out.fault !== 73 || h.out.hz || h.out.v || !/VFD1 F073 EN Net Loss/.test(h.out.ro) || !/VFD1: F073 EN Net Loss, its connection timed out \(C143 0 Fault\): it stopped\./.test(h.out.toast)
      || h.plugged.fault !== 73 || h.back.hz !== 60 || h.back.fault) notes.push('the hall: ' + JSON.stringify(h).slice(0, 700));
    await step('vfd5d: clear the job', async () => {
      await p.evaluate(() => PLCF.factoryUI.open('job')); await p.waitForTimeout(300);
      await p.evaluate(() => { document.querySelector('#fc-clear').click(); document.querySelector('#fc-clear').click(); });
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && !PLCF.game.save.factory && !PLCF.game.MACHINES.length))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(800);
    });
    const ok = !notes.length && errs.length === e0;
    if (!ok) fails++;
    console.log(`${ok ? 'ok  ' : 'FAIL'}  browser  vfd5d      drives on EtherNet/IP: Power it shows P046 5 / P047 15 / C143 / C144, the maker's program fails (VFD1 never starts), the starter rungs leave the belt to you, the answer's drive rungs, tags and I/O, it passes, and VFD1 runs the belt in the hall, F073 with its cable out, STOP and START run it again${notes.length ? ' | ' + notes.join(' | ') : ''}${errs.length > e0 ? ' | page errors: ' + errs.slice(e0).join(' / ') : ''}`);
  }
  // your line links (step 6 Part 6a): "Link the line" with nothing picked, a normally closed contact that fails the loop
  // check, fixed, set up for an Apprentice, passed, in service; a handshake cable unplugged at the filler's panel and
  // plugged back, the readout and the prints' Line links sheet; out of service again
  if (part('link')) {
    const e0 = errs.length, notes = [];
    await goPlant('factory');
    await p.click('[data-act=free]'); await p.waitForTimeout(1500);
    await p.evaluate(() => { if (!PLCF.factoryUI.isOpen() && !PLCF.game.save.factory) PLCF.factoryUI.open('job'); });
    if (await p.evaluate(() => PLCF.factoryUI.isOpen())) { await p.click('#fc-save'); await p.waitForTimeout(400); }
    const waitLine = async () => { for (let k = 0; k < 60; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && PLCF.game.LINE))) break; } catch (e) { /* reloading */ } } await p.waitForTimeout(1000); };
    if (!(await p.evaluate(() => !!(PLCF.game.save.factory && PLCF.game.save.factory.layout)))) {
      await p.click('#plan-line'); await p.waitForTimeout(400);
      await p.click('#fp-suggest'); await p.click('#fp-suggest'); await p.waitForTimeout(300);
      await p.click('#fp-build'); await waitLine();
    }
    const S = () => p.evaluate(() => { const s = PLCF.linkPlan.state(), el = document.querySelector('#lkln'); return { open: PLCF.linkPlan.isOpen(), sel: s.sel, status: el.querySelector('#lk-status').textContent,
      links: el.querySelectorAll('#lk-strip [data-link]').length, miss: el.querySelectorAll('#lk-strip .lk-l.miss').length, suggest: !!el.querySelector('#lk-suggest'), draw: (el.querySelector('#lk-draw') || {}).textContent || '',
      side: el.querySelector('#lk-side').textContent.replace(/\s+/g, ' '), sheet: (el.querySelector('#lk-draw .lk-sheet') || {}).textContent || '', last: s.last ? { pass: s.last.pass, lines: s.last.lines.map(l => l.text), bad: s.last.links.filter(x => !x.pass).map(x => x.id + ': ' + x.steps.filter(t => !t.ok).map(t => t.text).join(' / ')) } : null }; });
    let s0 = null, pick = null, nc = null, fixed = null;
    await step('link: link the line', async () => {
      await p.evaluate(() => PLCF.factoryUI.open('job')); await p.waitForTimeout(300);
      await p.click('#fc-link'); await p.waitForTimeout(500);
      s0 = await S(); await p.screenshot({ path: path.join(OUT, 'link-empty.png') });
      await p.click('#lk-strip [data-link="filler"]'); await p.waitForTimeout(300);
      await p.click('#lk-side [data-ch="c:11-12"]'); await p.waitForTimeout(200);
      await p.click('#lk-side [data-ch="cable:c2"]'); await p.waitForTimeout(300);
      pick = await S(); await p.screenshot({ path: path.join(OUT, 'link-filler.png') });
      // an Apprentice gets "Set it up for me"; then the filler's link back on the normally closed contact
      await p.evaluate(() => { const pr = PLCF.profiles.current(); PLCF.profiles.update(pr.id, { diff: 'apprentice' }); PLCF.linkPlan.close(); PLCF.linkPlan.open('filler'); }); await p.waitForTimeout(300);
      await p.click('#lk-suggest'); await p.waitForTimeout(150); await p.click('#lk-suggest'); await p.waitForTimeout(300);
      await p.click('#lk-side [data-ch="c:11-12"]'); await p.waitForTimeout(200);
      await p.click('#lk-test'); await p.waitForTimeout(500);
      nc = await S(); await p.screenshot({ path: path.join(OUT, 'link-failed.png') });
      await p.click('#lk-side [data-ch="c:11-14"]'); await p.waitForTimeout(200);
      await p.click('#lk-test'); await p.waitForTimeout(500);
      fixed = await S(); await p.screenshot({ path: path.join(OUT, 'link-passed.png') });
      await p.setViewportSize({ width: 412, height: 870 }); await p.waitForTimeout(400);
      await p.screenshot({ path: path.join(OUT, 'link-phone.png') });
      await p.setViewportSize({ width: 1280, height: 800 }); await p.waitForTimeout(300);
    });
    if (!s0 || !s0.open || s0.links !== 6 || s0.miss !== 6 || s0.suggest || !/12 to pick/.test(s0.status)) notes.push('the planner did not open empty with 6 links (no Set it up for me at Technician): ' + JSON.stringify(s0 && { open: s0.open, links: s0.links, miss: s0.miss, suggest: s0.suggest, status: s0.status }));
    if (!pick || pick.sel !== 'filler' || !/W-303  ·  CAPPER TELLS FILLER IT IS READY/.test(pick.draw) || !/2-CORE 18 AWG TC-ER/.test(pick.draw) || !/10 to pick/.test(pick.status)) notes.push('picking the filler\'s link: ' + JSON.stringify(pick && { sel: pick.sel, status: pick.status, draw: pick.draw.slice(0, 200) }));
    if (!nc || !nc.last || nc.last.pass || nc.last.bad.length !== 1 || !/^W-303: 1\. READY forced on at the capper's laptop: DS_READY OFF \(it should be ON\)\. 11-12 is CR3's normally closed contact/.test(nc.last.bad[0]) || !/Failed its loop check/.test(nc.status) || !/READY forced on at the capper's laptopONOFF ✗/.test(nc.sheet)) notes.push('the normally closed contact: ' + JSON.stringify(nc && { last: nc.last, sheet: nc.sheet }));
    if (!fixed || !fixed.last || !fixed.last.pass || !/Passed its loop check/.test(fixed.status) || !/Passed: every step read what it should/.test(fixed.sheet) || /✗/.test(fixed.sheet)) notes.push('fixed: ' + JSON.stringify(fixed && { last: fixed.last, sheet: fixed.sheet }));
    const seen = new Set();
    await step('link: put them in service', async () => {
      await p.click('#lk-install');
      for (let k = 0; k < 50; k++) { await p.waitForTimeout(200); try { for (const t of await p.evaluate(() => [...document.querySelectorAll('#toasts .toast')].map(t => t.textContent))) seen.add(t); } catch (e) { /* reloading */ } if ([...seen].some(t => /line links are in service/.test(t))) break; }
      await p.waitForTimeout(800);
    });
    if (![...seen].some(t => /Your line links are in service: W-301 to W-306 carry each machine's READY back/.test(t))) notes.push('no toast after Put them in service: ' + [...seen].join(' | '));
    let live = null;
    await step('link: the line on your links', async () => {
      live = await p.evaluate(() => ({ on: PLCF.game.MACHINES.filter(m => m.sim && m.sim.dsLink).length, row: (PLCF.FACTORY.readout(PLCF.game.save.factory).find(r => r[0] === 'Line links') || [])[1] }));
      await p.evaluate(() => PLCF.hmi.open(null)); await p.waitForTimeout(400);
      await lineStart();
      await p.evaluate(() => PLCF.hmi.close());
      await p.waitForTimeout(3000);
      await p.evaluate(() => PLCF.cabinet.open(PLCF.game.MACHINES.find(m => m.st === 'filler'))); await p.waitForTimeout(500);
      live.acts = await p.evaluate(() => [...document.querySelectorAll('#cabview .cv-acts [data-a^="link:"]')].map(b => b.textContent));
      await p.click('#cabview .cv-acts [data-a="link:W-303"]'); await p.waitForTimeout(800);
      live.pulled = await p.evaluate(() => { const m = PLCF.game.MACHINES.find(x => x.st === 'filler'); return { ds: m.sim.dsReady(), ro: PLCF.LINK.readout(m, PLCF.game.MACHINES).map(r => r[0] + ': ' + r[1]), look: document.querySelector('#cabview').textContent.replace(/\s+/g, ' '), toasts: [...document.querySelectorAll('#toasts .toast')].map(t => t.textContent).join(' | ') }; });
      await p.screenshot({ path: path.join(OUT, 'link-cab.png') });
      await p.evaluate(() => PLCF.cabinet.close());
      // walk up to the filler: the HUD shows its two handshakes
      await p.evaluate(() => { const g = PLCF.game, m = g.MACHINES.find(x => x.st === 'filler'), c = g.scene.centre(g.scene.views.find(v => v.m === m)); g.setMode('walk'); Object.assign(g.scene.player, { x: c.x, z: c.z, yaw: 0, pitch: -0.12 }); }); await p.waitForTimeout(1500);
      live.hud = await p.evaluate(() => ({ name: document.querySelector('#ro-name').textContent, ro: document.querySelector('#ro').textContent }));
      await p.evaluate(() => PLCF.cabinet.open(PLCF.game.MACHINES.find(m => m.st === 'filler'))); await p.waitForTimeout(500);
      await p.click('#cabview .cv-acts [data-a="link:W-303"]'); await p.waitForTimeout(800);
      live.back = await p.evaluate(() => { const m = PLCF.game.MACHINES.find(x => x.st === 'filler'), c = PLCF.game.MACHINES.find(x => x.st === 'capper'); return { ds: m.sim.dsReady(), ready: !!c.sim.readyOut, pulled: PLCF.LINK.pulled(m, 'W-303') }; });
      await p.evaluate(() => PLCF.cabinet.close());
      await p.evaluate(() => PLCF.prints.open(PLCF.game.MACHINES.find(m => m.st === 'filler'), 'link')); await p.waitForTimeout(500);
      live.sheet = await p.evaluate(() => document.querySelector('#prints .pr-sheet').textContent.replace(/\s+/g, ' '));
      live.tabs = await p.evaluate(() => [...document.querySelectorAll('#prints .pr-tabs button')].map(b => b.textContent).join(', '));
      await p.screenshot({ path: path.join(OUT, 'link-prints.png') });
      await p.evaluate(() => PLCF.prints.close());
    });
    if (!live || live.on !== 6 || !/^Yours: 6 handshake cables/.test(live.row || '')) notes.push('in service: ' + JSON.stringify(live && { on: live.on, row: live.row }));
    if (live && (!live.acts || live.acts.join(' | ') !== 'Unplug: W-303, the handshake from the capper | Unplug: W-302, the handshake to the rinser')) notes.push('the panel\'s link cables: ' + JSON.stringify(live.acts));
    if (live && (!live.pulled || live.pulled.ds || !/Handshake in: W-303 from the capper: unplugged/.test(live.pulled.ro.join(' | ')) || !/W-303 hangs out of its terminals/.test(live.pulled.look) || !/You unplugged W-303\. The filler's DS_READY goes off/.test(live.pulled.toasts))) notes.push('W-303 unplugged: ' + String(JSON.stringify(live.pulled)).slice(0, 600));
    if (live && (!live.back || live.back.pulled || live.back.ds !== live.back.ready)) notes.push('W-303 plugged back: ' + JSON.stringify(live.back));
    if (live && (!live.hud || !/Handshake inW-303 from the capper: unplugged/.test(live.hud.ro) || !/Handshake outW-302 to the rinser: CR2 (pulled in|dropped out)/.test(live.hud.ro))) notes.push('the HUD by the filler: ' + JSON.stringify(live.hud));
    if (live && (!/W-303 · CAPPER TELLS FILLER IT IS READY/.test(live.sheet || '') || !/W-302 · FILLER TELLS RINSER IT IS READY/.test(live.sheet || '') || !/LINE LINKS: HANDSHAKES/.test(live.sheet || '') || !/Line links/.test(live.tabs || ''))) notes.push('the prints: ' + (live.tabs || '') + ' / ' + (live.sheet || '').slice(0, 200));
    let after = null;
    await step('link: take them out of service', async () => {
      await p.evaluate(() => PLCF.linkPlan.open()); await p.waitForTimeout(400);
      const st = await p.evaluate(() => document.querySelector('#lk-status').textContent);
      if (!/In service/.test(st)) notes.push('link planner status: ' + st);
      await p.evaluate(() => { document.querySelector('#lk-uninst').click(); document.querySelector('#lk-uninst').click(); });
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && PLCF.game.LINE && !PLCF.game.MACHINES.some(x => x.sim && x.sim.dsLink)))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(600);
      after = await p.evaluate(() => ({ on: PLCF.game.MACHINES.filter(x => x.sim && x.sim.dsLink).length, row: (PLCF.FACTORY.readout(PLCF.game.save.factory).find(r => r[0] === 'Line links') || [])[1] }));
    });
    if (!after || after.on || after.row !== 'The integrator\'s temporary handshake cables (yours are planned)') notes.push('after taking them out of service: ' + JSON.stringify(after));
    await step('link: clear the job', async () => {
      await p.evaluate(() => { const pr = PLCF.profiles.current(); PLCF.profiles.update(pr.id, { diff: 'technician' }); });
      await p.evaluate(() => PLCF.factoryUI.open('job')); await p.waitForTimeout(300);
      await p.evaluate(() => { document.querySelector('#fc-clear').click(); document.querySelector('#fc-clear').click(); });
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && !PLCF.game.save.factory && !PLCF.game.MACHINES.length))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(800);
    });
    const ok = !notes.length && errs.length === e0;
    if (!ok) fails++;
    console.log(`${ok ? 'ok  ' : 'FAIL'}  browser  link       "Link the line": empty (6 links, 12 to pick), the filler's link picked by hand, set up for an Apprentice, the NC contact failed the loop check ("reads backwards"), fixed and passed, in service; W-303 unplugged at the filler's panel stopped its DS_READY and came back, the Line links sheet${notes.length ? '\n        ' + notes.join('\n        ') : ''}${errs.length > e0 ? '\n        page errors: ' + errs.slice(e0).join(' | ') : ''}`);
  }
  // (step 6 Part 6b) the filler's link over EtherNet/IP: it consumes Capper_HS from the capper. In the planner: "How it
  // goes", the data type (a DINT fails PROG, locked out and unplugged), the capper's address in the filler's I/O tree, the
  // drawing and the loop check sheet; in service with the makers' programs the toast says why the filler waits; the I/O
  // tree, Controller Tags, the HUD, the prints; your own programs on both: the line runs, the capper's A1 cable out stops
  // the filler (Ready held at 1), plugged back in it runs again on its own
  if (part('link6b')) {
    const e0 = errs.length, notes = [];
    await goPlant('factory');
    await p.click('[data-act=free]'); await p.waitForTimeout(1500);
    await p.evaluate(() => { if (!PLCF.factoryUI.isOpen() && !PLCF.game.save.factory) PLCF.factoryUI.open('job'); });
    if (await p.evaluate(() => PLCF.factoryUI.isOpen())) { await p.click('#fc-save'); await p.waitForTimeout(400); }
    const waitLine = async () => { for (let k = 0; k < 60; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && PLCF.game.LINE))) break; } catch (e) { /* reloading */ } } await p.waitForTimeout(1000); };
    if (!(await p.evaluate(() => !!(PLCF.game.save.factory && PLCF.game.save.factory.layout)))) {
      await p.click('#plan-line'); await p.waitForTimeout(400);
      await p.click('#fp-suggest'); await p.click('#fp-suggest'); await p.waitForTimeout(300);
      await p.click('#fp-build'); await waitLine();
    }
    const toasts = () => p.evaluate(() => [...document.querySelectorAll('#toasts .toast')].map(t => t.textContent));
    const filler = () => p.evaluate(() => { const M = PLCF.game.MACHINES, fi = M.find(m => m.st === 'filler'), L = fi.hsIn;
      return { v: fi.sim.v, st: L && L.rt ? L.rt.st : null, ready: L && L.rt ? L.rt.ready : null, ro: PLCF.LINK.readout(fi, M).map(r => r[0] + ': ' + r[1]).join(' | ') }; });
    const moves = async secs => { let n = 0, k = 0; for (; k < secs * 4; k++) { await p.waitForTimeout(250); if ((await filler()).v > 0) n++; } return n; };
    let boot = null;
    await step('link6b: your builds, your network, cable links planned', async () => {
      await p.evaluate(() => {
        const f = PLCF.game.save.factory, MK = PLCF.MK, N = PLCF.NET, LK = PLCF.LINK;
        f.installed = f.installed || {}; for (const t of PLCF.PROGS.ORDER) f.installed[t] = MK.makerBuild(t);
        const ns = N.suggest(f); N.setDraft(f, ns); N.saveTest(f, N.commission(f, N.draft(f))); N.install(f);
        delete f.progs; delete f.progsOld; delete f.link;
        LK.setDraft(f, LK.suggest(f));
        PLCF.game.persist(); sessionStorage.setItem('plcfactory.boot', 'play'); location.reload();
      }).catch(() => { /* the page reloads */ });
      await waitLine();
      boot = await p.evaluate(() => { const f = PLCF.game.save.factory; return { net: !!PLCF.NET.inService(f), yours: PLCF.game.MACHINES.filter(m => m.yours).length, a1: PLCF.NET.installed(f).m.capper.a1, links: !!PLCF.LINK.inService(f) }; });
    });
    if (!boot || !boot.net || boot.yours !== 7 || !boot.a1 || boot.links) notes.push('the set-up: ' + JSON.stringify(boot));
    const S = () => p.evaluate(() => { const st = PLCF.linkPlan.state(), el = document.querySelector('#lkln'), tx = q => ((el.querySelector(q) || {}).textContent || '').replace(/\s+/g, ' ');
      return { open: PLCF.linkPlan.isOpen(), sel: st.sel, status: tx('#lk-status'), net: [...el.querySelectorAll('#lk-strip .lk-l.net')].map(g => g.dataset.link).join(), draw: tx('#lk-draw'), side: tx('#lk-side'), sheet: tx('#lk-draw .lk-sheet'),
        via: [...el.querySelectorAll('#lk-side [data-ch^="via:"]')].map(b => b.dataset.ch + '=' + b.getAttribute('aria-pressed')).join(), pick: (el.querySelector('#lk-pick option[value="filler"]') || {}).textContent || '',
        last: st.last ? { pass: st.last.pass, lines: st.last.lines.map(l => l.text), bad: st.last.links.filter(x => !x.pass).map(x => x.id + ': ' + x.steps.filter(t => !t.ok).map(t => t.text).join(' / ')) } : null }; });
    let s0 = null, s1 = null, s2 = null;
    await step('link6b: the filler\'s link over EtherNet/IP in the planner', async () => {
      await p.evaluate(() => PLCF.factoryUI.open('job')); await p.waitForTimeout(300);
      await p.click('#fc-link'); await p.waitForTimeout(500);
      await p.click('#lk-strip [data-link="filler"]'); await p.waitForTimeout(300);
      await p.click('#lk-side [data-ch="via:net"]'); await p.waitForTimeout(300);
      s0 = await S(); await p.screenshot({ path: path.join(OUT, 'link6b-net.png') });
      await p.click('#lk-side [data-ch="type:dint"]'); await p.waitForTimeout(200);
      await p.evaluate(a => { const i = document.querySelector('#lk-side [data-tree]'); i.value = a; i.dispatchEvent(new Event('change', { bubbles: true })); }, boot && boot.a1 || '');
      await p.waitForTimeout(300);
      await p.click('#lk-test'); await p.waitForTimeout(600);
      s1 = await S(); await p.screenshot({ path: path.join(OUT, 'link6b-dint.png') });
      await p.click('#lk-side [data-ch="type:hs"]'); await p.waitForTimeout(200);
      await p.click('#lk-test'); await p.waitForTimeout(600);
      s2 = await S();
      await p.evaluate(() => { const d = document.querySelector('#lk-draw .lk-sheet'); if (d) d.scrollIntoView({ block: 'center' }); }); await p.waitForTimeout(200);
      await p.screenshot({ path: path.join(OUT, 'link6b-passed.png') });
      await p.setViewportSize({ width: 412, height: 870 }); await p.waitForTimeout(400);
      await p.screenshot({ path: path.join(OUT, 'link6b-phone.png') });
      await p.setViewportSize({ width: 1280, height: 800 }); await p.waitForTimeout(300);
    });
    const a1 = (boot && boot.a1 || '').replace(/\./g, '\\.');
    if (!s0 || !s0.open || s0.sel !== 'filler' || s0.net !== 'filler' || s0.pick !== 'Capper_HS: Capper to filler' || s0.via !== 'via:cable=false,via:net=true' || !/Capper_HS: The capper tells the filler it is ready over EtherNet\/IP/.test(s0.side)
      || !/Capper_HS · CAPPER TELLS FILLER IT IS READY · OVER ETHERNET\/IP/.test(s0.draw) || !/Loop check sheet: Capper_HS over EtherNet\/IP/.test(s0.sheet) || !/Pick the data type of Capper_HS \(the same both ends\)/.test(s0.side) || !/Type the capper's controller address \(its A1 on the line network\) in the filler's I\/O tree/.test(s0.side)) notes.push('over EtherNet/IP picked: ' + JSON.stringify(s0 && { sel: s0.sel, net: s0.net, via: s0.via, pick: s0.pick, side: s0.side.slice(0, 900), draw: s0.draw.slice(0, 200) }));
    if (!s1 || !s1.last || s1.last.pass || s1.last.bad.length !== 1 || !/^Capper_HS: 3\. Forced on again, then the capper's key switch to PROG: the filler reads Capper_HS\.0 = 1 \(it should wait\)\. In PROG the capper keeps sending its last value, so Capper_HS\.0 still reads 1, and a plain DINT has nothing that says the capper is not running/.test(s1.last.bad[0])
      || (s1.sheet.match(/(Feed|Wait) ✗/g) || []).length !== 3 || (s1.sheet.match(/(Feed|Wait) ✓/g) || []).length !== 2 || !/^1 of the 6 links failed: Capper_HS\./.test(s1.last.lines[0])) notes.push('a DINT: ' + JSON.stringify(s1 && { last: s1.last, sheet: s1.sheet }));
    if (!s2 || !s2.last || !s2.last.pass || /(Feed|Wait) ✗/.test(s2.sheet) || (s2.sheet.match(/(Feed|Wait) ✓/g) || []).length !== 5 || !/Passed: the machine before feeds only while the next one is ready, in RUN and connected/.test(s2.sheet)
      || !new RegExp(`I/O TREE, ETHERNET:\\s*5069-L320ER CAPPER AT ${a1} · RPI 20 MS`).test(s2.draw) || !/Over EtherNet\/IP that is the connection status: RunMode and ConnectionFaulted\./.test(s2.last.lines[0])) notes.push('HANDSHAKE: ' + JSON.stringify(s2 && { last: s2.last, sheet: s2.sheet, draw: s2.draw.slice(0, 600) }));
    const seen = new Set();
    await step('link6b: put them in service', async () => {
      await p.click('#lk-install');
      for (let k = 0; k < 50; k++) { await p.waitForTimeout(200); try { for (const t of await toasts()) seen.add(t); } catch (e) { /* reloading */ } if ([...seen].some(t => /line links are in service/.test(t))) break; }
      await p.waitForTimeout(800);
    });
    const tIn = [...seen].find(t => /line links are in service/.test(t)) || '';
    if (!/^Your line links are in service: W-301, W-302, W-304, W-305 and W-306 by cable, and Capper_HS over EtherNet\/IP\. Each machine that consumes a handshake has its producer in its I\/O tree \(its panel's Network tab\), and Controller Tags show the tag live\./.test(tIn)
      || !/The filler waits for Capper_HS: the filler runs its maker's program, which reads DS_READY, and that terminal has no wire on it now, and the capper runs its maker's program, which doesn't write Capper_HS\. Your own programs/.test(tIn)) notes.push('the toast: ' + ([...seen].join(' | ') || 'none'));
    let live = null;
    await step('link6b: the makers\' programs: the filler waits; its I/O tree, Controller Tags, the HUD, the prints', async () => {
      live = await p.evaluate(() => { const M = PLCF.game.MACHINES, fi = M.find(m => m.st === 'filler'), ca = M.find(m => m.st === 'capper');
        return { dsNet: !!fi.sim.dsNet, cons: Object.keys(fi.io).filter(a => PLCF.isHsBit(a)).join(), prod: Object.keys(ca.io).filter(a => PLCF.isHsBit(a)).join(), unwired: !!fi.io['I:0/7'].unwired,
          row: (PLCF.FACTORY.readout(PLCF.game.save.factory).find(r => r[0] === 'Line links') || [])[1] }; });
      await p.evaluate(() => PLCF.hmi.open(null)); await p.waitForTimeout(400);
      await lineStart();
      await p.evaluate(() => PLCF.hmi.close());
      live.moved = await moves(3); live.f = await filler();
      await p.evaluate(() => PLCF.cabinet.open(PLCF.game.MACHINES.find(m => m.st === 'filler'), 'net:')); await p.waitForTimeout(500);
      live.tree = await p.evaluate(() => document.querySelector('#cabview .cv-art').textContent.replace(/\s+/g, ' '));
      await p.screenshot({ path: path.join(OUT, 'link6b-tree.png') });
      await p.evaluate(() => PLCF.cabinet.close());
      await p.evaluate(() => PLCF.game.openTerm(PLCF.game.MACHINES.find(m => m.st === 'filler'))); await p.waitForTimeout(800);
      await p.evaluate(() => document.querySelector('[data-tab="io"]').click()); await p.waitForTimeout(400);
      live.io = await p.evaluate(() => [...document.querySelectorAll('#io-table tr')].map(r => r.textContent.replace(/\s+/g, ' ').trim()).filter(t => /_HS\./.test(t)));
      await p.evaluate(() => { const r = [...document.querySelectorAll('#io-table tr')].find(x => /_HS\./.test(x.textContent)); if (r) r.scrollIntoView({ block: 'center' }); }); await p.waitForTimeout(200);
      await p.screenshot({ path: path.join(OUT, 'link6b-tags.png') });
      await p.evaluate(() => PLCF.game.closeTerm());
      await p.evaluate(() => { const g = PLCF.game, m = g.MACHINES.find(x => x.st === 'filler'), c = g.scene.centre(g.scene.views.find(v => v.m === m)); g.setMode('walk'); Object.assign(g.scene.player, { x: c.x, z: c.z, yaw: 0, pitch: -0.12 }); }); await p.waitForTimeout(1500);
      live.hud = await p.evaluate(() => document.querySelector('#ro').textContent);
      await p.evaluate(() => PLCF.prints.open(PLCF.game.MACHINES.find(m => m.st === 'filler'), 'link')); await p.waitForTimeout(500);
      live.sheet = await p.evaluate(() => document.querySelector('#prints .pr-sheet').textContent.replace(/\s+/g, ' '));
      await p.screenshot({ path: path.join(OUT, 'link6b-prints.png') });
      await p.evaluate(() => PLCF.prints.close()); await p.waitForTimeout(200);
      await p.evaluate(() => PLCF.prints.open(PLCF.game.MACHINES.find(m => m.st === 'filler'), 'net')); await p.waitForTimeout(500);
      live.netSheet = await p.evaluate(() => document.querySelector('#prints .pr-sheet').textContent.replace(/\s+/g, ' '));
      await p.evaluate(() => PLCF.prints.close());
    });
    if (!live || !live.dsNet || live.cons !== 'Capper_HS.Ready,Capper_HS.ConnectionStatus.RunMode,Capper_HS.ConnectionStatus.ConnectionFaulted' || live.prod !== 'Capper_HS.Ready' || !live.unwired
      || live.row !== 'Yours: 5 handshake cables, W-301, W-302, W-304, W-305 and W-306; 1 over EtherNet/IP, Capper_HS') notes.push('in service: ' + JSON.stringify(live && { dsNet: live.dsNet, cons: live.cons, prod: live.prod, row: live.row }));
    if (live && (live.moved || !live.f || live.f.st !== 'run' || !/Handshake in: Capper_HS from the capper over EtherNet\/IP: not ready/.test(live.f.ro))) notes.push('the makers\' programs: the filler moved in ' + live.moved + ' of 12 looks; ' + JSON.stringify(live.f));
    if (live && !new RegExp(`Capper\\s*${a1}\\s*Running: consuming Capper_HS\\s*5069-L320ER controller · consumed Capper_HS, RPI 20 ms`).test(live.tree || '')) notes.push('the filler\'s I/O tree: ' + (live.tree || '').slice(0, 600));
    if (live && (!live.io || live.io.length !== 3 || !/^Capper_HS\.Ready\s*BOOL, consumed \(controller scope\)\s*Consumed from the capper: its Ready/.test(live.io[0]))) notes.push('Controller Tags: ' + JSON.stringify(live.io));
    if (live && !/Handshake inCapper_HS from the capper over EtherNet\/IP: not ready/.test(live.hud || '')) notes.push('the HUD by the filler: ' + (live.hud || '').slice(0, 400));
    if (live && (!/Capper_HS · CAPPER TELLS FILLER IT IS READY · OVER ETHERNET\/IP/.test(live.sheet || '') || !new RegExp(`5069-L320ER CAPPER AT ${a1} · RPI 20 MS`).test(live.sheet || '') || !/DS_READY \(LOCAL:1:I\.PT07\) HAS NO WIRE ON IT/.test(live.sheet || '')
      || !new RegExp(`CAPPER CTRL\\s*${a1}\\s*100 ms\\s*NO\\s*Capper_HS HOLDS, CONNECTIONFAULTED 1`).test(live.netSheet || ''))) notes.push('the prints: ' + (live.sheet || '').slice(0, 500) + ' / ' + (live.netSheet || '').slice(0, 900));
    let own = null;
    await step('link6b: your own programs on both: the line runs; the capper\'s A1 out and back', async () => {
      const t = await p.evaluate(() => { const f = PLCF.game.save.factory, M = PLCF.game.MACHINES, R = PLCF.PROGS;
        return ['filler', 'capper'].map(t => { const m = M.find(x => x.st === t), r = R.commission(m.wos[0].answer, m.build, f, {}); return r.pass ? '' : t + ': ' + r.lines.filter(l => !l.pass).map(l => l.text).join(' / '); }).filter(Boolean).join('; '); });
      if (t) throw new Error('the answers failed: ' + t);
      await p.evaluate(() => { const f = PLCF.game.save.factory, M = PLCF.game.MACHINES, R = PLCF.PROGS;
        // (as the terminal does: the test passes, it goes in service, and you download it to the PLC)
        for (const t of ['filler', 'capper']) { const m = M.find(x => x.st === t), a = m.wos[0].answer; R.install(f, t, a); Object.assign(PLCF.game.save.m[m.id], { draft: PLCF.clone(a), plcProg: PLCF.clone(a) }); }
        PLCF.game.persist(); sessionStorage.setItem('plcfactory.boot', 'play'); location.reload(); }).catch(() => { /* the page reloads */ });
      await waitLine();
      own = { on: await p.evaluate(() => PLCF.game.MACHINES.filter(m => m.ownProg).map(m => m.st).join()) };
      await p.evaluate(() => PLCF.hmi.open(null)); await p.waitForTimeout(400);
      await lineStart();
      await p.evaluate(() => PLCF.hmi.close());
      own.moved = await moves(6);
      await p.evaluate(() => PLCF.cabinet.open(PLCF.game.MACHINES.find(m => m.st === 'capper'), 'net:')); await p.waitForTimeout(500);
      await p.click('#cabview .cv-acts [data-a="net:a1"]'); await p.waitForTimeout(700);
      own.lost = await filler(); own.lostToasts = (await toasts()).join(' | ');
      await p.evaluate(() => PLCF.cabinet.close()); await p.waitForTimeout(500);
      own.still = await moves(3);
      await p.evaluate(() => PLCF.cabinet.open(PLCF.game.MACHINES.find(m => m.st === 'filler'), 'net:')); await p.waitForTimeout(500);
      own.tree = await p.evaluate(() => document.querySelector('#cabview .cv-art').textContent.replace(/\s+/g, ' '));
      await p.screenshot({ path: path.join(OUT, 'link6b-lost.png') });
      await p.evaluate(() => PLCF.cabinet.close());
      await p.evaluate(() => PLCF.cabinet.open(PLCF.game.MACHINES.find(m => m.st === 'capper'), 'net:')); await p.waitForTimeout(500);
      await p.click('#cabview .cv-acts [data-a="net:a1"]'); await p.waitForTimeout(300);
      await p.evaluate(() => PLCF.cabinet.close());
      own.wait = await filler();
      for (let k = 0; k < 30; k++) { await p.waitForTimeout(250); if ((await filler()).st === 'run') break; }
      own.back = await filler(); own.backToasts = (await toasts()).join(' | ');
      own.again = await moves(6);
    });
    if (!own || own.on !== 'filler,capper' || own.moved < 4) notes.push('your own programs on the line: ' + JSON.stringify(own && { on: own.on, moved: own.moved }));
    if (own && (!own.lost || own.lost.st !== 'lost' || !/Handshake in: Capper_HS from the capper over EtherNet\/IP: connection lost \(16#020[34]\), Ready held at 1/.test(own.lost.ro) || own.still
      || !/Capper_HS: the connection to the capper timed out \(16#0203\)\. Capper_HS\.ConnectionStatus\.ConnectionFaulted is 1; Ready and RunMode keep their last values\./.test(own.lostToasts))) notes.push('the capper\'s A1 out: ' + JSON.stringify({ lost: own.lost, still: own.still, toasts: own.lostToasts }));
    if (own && !/Capper\s*[\d.]+\s*Faulted \(16#020[34]\) Connection (request )?timed out: Capper_HS holds its last value/.test(own.tree || '')) notes.push('the filler\'s I/O tree with the capper\'s A1 out: ' + (own.tree || '').slice(0, 600));
    if (own && (!own.wait || own.wait.st !== 'wait' || !own.back || own.back.st !== 'run' || own.again < 2 || !/Capper_HS is connected again: the capper is sending\./.test(own.backToasts))) notes.push('plugged back in: ' + JSON.stringify({ wait: own.wait, back: own.back, again: own.again, toasts: own.backToasts }));
    await step('link6b: clear the job', async () => {
      await p.evaluate(() => PLCF.factoryUI.open('job')); await p.waitForTimeout(300);
      await p.evaluate(() => { document.querySelector('#fc-clear').click(); document.querySelector('#fc-clear').click(); });
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && !PLCF.game.save.factory && !PLCF.game.MACHINES.length))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(800);
    });
    const ok = !notes.length && errs.length === e0;
    if (!ok) fails++;
    console.log(`${ok ? 'ok  ' : 'FAIL'}  browser  link6b     the filler's link over EtherNet/IP: "How it goes", a DINT failed PROG, locked out and unplugged, HANDSHAKE at the capper's address passed, in service (the toast says why the makers' programs wait); the I/O tree, Controller Tags, the HUD, the prints; your own programs run the line, the capper's A1 out stopped the filler (Ready held at 1) and it ran again once plugged back${notes.length ? '\n        ' + notes.join('\n        ') : ''}${errs.length > e0 ? '\n        page errors: ' + errs.slice(e0).join(' | ') : ''}`);
  }
  // (Part 6c) the acceptance run and production: the run from the central HMI (the job panel opens it), a shift run
  // through quickly (P.game.scanFor), the report and the job board's row, a run stopped; then UCP-1 on your network:
  // its tile on the central HMI, its screen and back, its A1 out (No comms) and back; out of production at the boot
  if (part('accept')) {
    const e0 = errs.length, notes = [];
    await goPlant('factory');
    await p.click('[data-act=free]'); await p.waitForTimeout(1500);
    await p.evaluate(() => { if (!PLCF.factoryUI.isOpen() && !PLCF.game.save.factory) PLCF.factoryUI.open('job'); });
    if (await p.evaluate(() => PLCF.factoryUI.isOpen())) { await p.click('#fc-save'); await p.waitForTimeout(400); }
    const waitLine = async () => { for (let k = 0; k < 60; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && PLCF.game.LINE))) break; } catch (e) { /* reloading */ } } await p.waitForTimeout(1000); };
    if (!(await p.evaluate(() => !!(PLCF.game.save.factory && PLCF.game.save.factory.layout)))) {
      await p.click('#plan-line'); await p.waitForTimeout(400);
      await p.click('#fp-suggest'); await p.click('#fp-suggest'); await p.waitForTimeout(300);
      await p.click('#fp-build'); await waitLine();
    }
    const toasts = () => p.evaluate(() => [...document.querySelectorAll('#toasts .toast')].map(t => t.textContent).join(' | '));
    const H = () => p.evaluate(() => { const el = document.querySelector('#hmi'), tx = q => ((el.querySelector(q) || {}).textContent || '').replace(/\s+/g, ' ').trim();
      return { open: !el.hidden, bar: [...el.querySelectorAll('.hm-bar button')].map(b => b.id).join(), live: tx('#hm-live'), util: tx('.hm-util'), utilK: (el.querySelector('.hm-util .hm-tile') || {}).className || '' }; });
    // the run's button presses START on each machine on timers (as Start line does): wait for every press
    const accStart = async () => {
      // (the toasts right after the click: a toast lasts 4 s and only 3 show at once)
      const t = await p.evaluate(() => { const g = PLCF.game, op = g.press; window.__lsN = 0; g.press = function (id, a, down) { if (a === 'start' && down) window.__lsN++; return op.apply(this, arguments); }; document.querySelector('#hm-acc').click();
        return [...document.querySelectorAll('#toasts .toast')].map(x => x.textContent).join(' | '); });
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(150); if (await p.evaluate(() => window.__lsN >= PLCF.game.MACHINES.filter(m => m.kind !== 'utility').length)) break; }
      await p.waitForTimeout(500);
      return t;
    };
    let h0 = null, h1 = null, h2 = null, h3 = null, rep = null;
    await step('accept: the central HMI from the job panel', async () => {
      await p.evaluate(() => PLCF.factoryUI.open('job')); await p.waitForTimeout(300);
      await p.click('#fc-acc'); await p.waitForTimeout(600);
      h0 = await H(); await p.screenshot({ path: path.join(OUT, 'accept-hmi.png') });
    });
    if (!h0 || !h0.open || !/hm-acc(,|$)/.test(h0.bar) || !/Before your factory goes into production it runs one shift \(15:00\) at your target of 480 a shift, counted at the filler and scored on OEE: availability x performance x quality\. 85% passes\./.test(h0.live)) notes.push('before the run: ' + JSON.stringify(h0));
    await step('accept: the run started', async () => {
      const t = await accStart();
      h1 = await H(); h1.toasts = t; h1.run = await p.evaluate(() => !!PLCF.game.accept.run());
      await p.screenshot({ path: path.join(OUT, 'accept-live.png') });
    });
    if (!h1 || !h1.run || !/hm-accx/.test(h1.bar) || !/Acceptance run: 15:00 at your target of 480 a shift, counted at the filler\. The line is stocked/.test(h1.toasts) || !/Time\s*0:0\d \/ 15:00/.test(h1.live) || !/OEE so far/.test(h1.live)) notes.push('the run: ' + JSON.stringify(h1));
    await step('accept: through the shift', async () => {
      // the line's messages from the whole shift come out as toasts in the next frame: read the result's toast first
      rep = await p.evaluate(() => { const t0 = Date.now(); PLCF.game.scanFor(905); return { ms: Date.now() - t0, toast: [...document.querySelectorAll('#toasts .toast')].map(x => x.textContent).join(' | ') }; });
      await p.waitForTimeout(1200);
      h2 = await H(); h2.toasts = rep.toast;
      Object.assign(rep, await p.evaluate(() => { const f = PLCF.game.save.factory; return { acc: f.accept, prod: !!f.prod, row: PLCF.FACTORY.readout(f).find(r => r[0] === 'Production'), run: !!PLCF.game.accept.run() }; }));
      await p.screenshot({ path: path.join(OUT, 'accept-report.png') });
    });
    if (!rep || !rep.acc || !rep.acc.pass || rep.prod || rep.run || !rep.row || !/^Acceptance run passed \(OEE \d+%\), but not in production: \d+ still temporary$/.test(rep.row[1]) || rep.row[2] !== 'warm') notes.push('the result: ' + JSON.stringify(rep));
    if (!h2 || !/hm-acc(,|$)/.test(h2.bar) || /hm-accx/.test(h2.bar) || !/Acceptance run: passed/.test(h2.live) || !/Passed: OEE \d+% \(85% needed\) = availability/.test(h2.live) || !/The filler filled \d+ bottles in 15:00; your target is 480/.test(h2.live)
      || !/Not in production yet: still temporary: /.test(h2.live) || !/Acceptance run passed: OEE \d+%\. It is not in production yet: \d+ things are still temporary \(the central HMI lists them\)\./.test(h2.toasts)) notes.push('the report: ' + JSON.stringify(h2));
    await step('accept: a run stopped', async () => {
      await accStart();
      const t = await p.evaluate(() => { document.querySelector('#hm-accx').click(); return [...document.querySelectorAll('#toasts .toast')].map(x => x.textContent).join(' | '); });
      await p.waitForTimeout(500);
      h3 = await H(); h3.toasts = t; h3.run = await p.evaluate(() => !!PLCF.game.accept.run());
      await p.evaluate(() => PLCF.hmi.close());
    });
    if (!h3 || h3.run || !/hm-acc(,|$)/.test(h3.bar) || !/Acceptance run stopped: no result\. Start it again from the central HMI\./.test(h3.toasts)) notes.push('a run stopped: ' + JSON.stringify(h3));
    // UCP-1 on your network (its panel, the piping it runs, the network), and a stale production key
    let u0 = null, u1 = null, u2 = null;
    await step('accept: UCP-1 on your network', async () => {
      await p.evaluate(() => {
        const f = PLCF.game.save.factory, MK = PLCF.MK, N = PLCF.NET, PN = PLCF.PANEL, T = PLCF.UTIL.TYPE;
        f.installed = f.installed || {}; for (const t of PLCF.PROGS.ORDER) f.installed[t] = MK.makerBuild(t);
        for (const M of [PLCF.PIPE, PLCF.AIR, PLCF.SUMP]) { const c = M.ctxOf(f), s = M.suggest(c); M.setDraft(f, s); M.saveTest(f, M.commission(s, c)); M.install(f, c); }
        { const s = PN.suggest(f, T), r = PN.commission(f, T, s); PN.setDraft(f, T, s); PN.saveTest(f, T, r); PN.install(f, T); }
        const ns = N.suggest(f); N.setDraft(f, ns); N.saveTest(f, N.commission(f, N.draft(f))); N.install(f);
        PLCF.game.persist();
        // a factory in production whose key no longer matches: written into the saved game only (set on the page, its
        // own check every 2 s could take it out before the reload)
        const K = PLCF.profiles ? PLCF.profiles.saveKey() : 'plcfactory.v1', sv = JSON.parse(localStorage.getItem(K));
        sv.factory.prod = { at: Date.now() - 60000, key: 'stale', oee: 0.9 }; localStorage.setItem(K, JSON.stringify(sv));
        sessionStorage.setItem('plcfactory.boot', 'play'); location.reload();
      }).catch(() => { /* the page reloads */ });
      await waitLine();
      // the boot's note: on the central HMI's alarm list (its toast comes 5 s after the boot, among the others)
      let bt = '';
      for (let k = 0; k < 30 && !bt; k++) { bt = await p.evaluate(() => PLCF.game.alarms.filter(a => a.short === 'Production').map(a => a.text).join(' | ')); if (!bt) await p.waitForTimeout(200); }
      await p.evaluate(() => PLCF.hmi.open(null)); await p.waitForTimeout(600);
      u0 = await H(); u0.boot = bt; u0.prod = await p.evaluate(() => !!PLCF.game.save.factory.prod); u0.net = await p.evaluate(() => { const u = PLCF.game.MACHINES.find(m => m.kind === 'utility'); return u && u.net ? u.net.a1 : null; });
      await p.screenshot({ path: path.join(OUT, 'accept-ucp1.png') });
      await p.click('.hm-util [data-mach]'); await p.waitForTimeout(500);
      u0.screen = await H();
      await p.click('#hm-back'); await p.waitForTimeout(500);
      u0.back = await H();
      await p.evaluate(() => PLCF.hmi.close());
      // UCP-1 in the prints' network sheet and in the network planner
      await p.evaluate(() => PLCF.prints.open(PLCF.game.MACHINES.find(m => m.kind === 'utility'), 'net:')); await p.waitForTimeout(500);
      u0.sheet = await p.evaluate(() => document.querySelector('#prints .pr-sheet').textContent.replace(/\s+/g, ' '));
      await p.screenshot({ path: path.join(OUT, 'accept-ucp1-prints.png') });
      await p.evaluate(() => PLCF.prints.close());
      await p.evaluate(() => PLCF.netPlan.open()); await p.waitForTimeout(500);
      u0.plan = await p.evaluate(() => { const el = document.querySelector('#nwln'); return { status: document.querySelector('#nw-status').textContent, opts: [...el.querySelectorAll('#nw-mach option')].map(o => o.textContent).join('|'), draw: el.textContent.replace(/\s+/g, ' ').slice(0, 3000) }; });
      await p.screenshot({ path: path.join(OUT, 'accept-netplan.png') });
      await p.evaluate(() => PLCF.netPlan.close());
    });
    if (u0 && (!/UCP-1/.test(u0.sheet || '') || !/10\.10\.20\.30/.test(u0.sheet || ''))) notes.push('UCP-1 in the network sheet: ' + (u0.sheet || '').slice(0, 500));
    if (u0 && (!u0.plan || !/In service/.test(u0.plan.status) || !/UCP-1/.test(u0.plan.opts))) notes.push('UCP-1 in the network planner: ' + JSON.stringify(u0.plan && { status: u0.plan.status, opts: u0.plan.opts }));
    if (!u0 || u0.net !== '10.10.20.30' || u0.prod || !/Your factory is out of production: [^.]+\. Fix it, then run the acceptance run again \(central HMI\)\./.test(u0.boot)) notes.push('the set-up and the boot: ' + JSON.stringify(u0 && { net: u0.net, prod: u0.prod, boot: u0.boot }));
    if (u0 && (!/^(Running|Standing by)\s*UCP-1\s*Utilities/.test(u0.util) || /comms/.test(u0.utilK) || /is not on your network/.test(u0.live) || !/Acceptance run: passed/.test(u0.live))) notes.push('UCP-1\'s tile: ' + JSON.stringify({ util: u0.util, k: u0.utilK, live: u0.live.slice(0, 400) }));
    if (u0 && (!u0.screen || !/hm-back/.test(u0.screen.bar) || !u0.back || !/hm-acc/.test(u0.back.bar))) notes.push('UCP-1\'s screen and back: ' + JSON.stringify({ screen: u0.screen && u0.screen.bar, back: u0.back && u0.back.bar }));
    await step('accept: UCP-1\'s A1 out and back', async () => {
      const cab = async () => { await p.evaluate(() => PLCF.cabinet.open(PLCF.game.MACHINES.find(m => m.kind === 'utility'), 'net:')); await p.waitForTimeout(500); await p.click('#cabview .cv-acts [data-a="net:a1"]'); await p.waitForTimeout(300); await p.evaluate(() => PLCF.cabinet.close()); };
      await cab(); await p.waitForTimeout(2500);
      await p.evaluate(() => PLCF.hmi.open(null)); await p.waitForTimeout(600);
      u1 = await H(); u1.toasts = await toasts();
      await p.screenshot({ path: path.join(OUT, 'accept-ucp1-out.png') });
      await p.evaluate(() => PLCF.hmi.close());
      // plugged back: the connection runs again about 3 s of line time later (headless frames are slow: run the scans)
      await cab(); await p.evaluate(() => PLCF.game.scanFor(4));
      await p.evaluate(() => PLCF.hmi.open(null)); await p.waitForTimeout(600);
      u2 = await H();
      await p.evaluate(() => PLCF.hmi.close());
    });
    if (!u1 || !/comms/.test(u1.utilK) || !/No comms/.test(u1.util) || !/UCP-1: No comms with the central HMI: A1 is out\./.test(u1.toasts)) notes.push('UCP-1\'s A1 out: ' + JSON.stringify(u1 && { util: u1.util, k: u1.utilK, toasts: u1.toasts }));
    if (!u2 || /comms/.test(u2.utilK)) notes.push('UCP-1\'s A1 back: ' + JSON.stringify(u2 && { util: u2.util, k: u2.utilK }));
    await step('accept: clear the job', async () => {
      await p.evaluate(() => PLCF.factoryUI.open('job')); await p.waitForTimeout(300);
      await p.evaluate(() => { document.querySelector('#fc-clear').click(); document.querySelector('#fc-clear').click(); });
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && !PLCF.game.save.factory && !PLCF.game.MACHINES.length))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(800);
    });
    const ok = !notes.length && errs.length === e0;
    if (!ok) fails++;
    console.log(`${ok ? 'ok  ' : 'FAIL'}  browser  accept     the acceptance run from the central HMI: the shift in ${rep ? Math.round(rep.ms / 100) / 10 : '?'} s, ${rep && rep.acc ? 'OEE ' + Math.round(rep.acc.oee * 100) + '%' : '?'}, passed but not in production (temporary rows listed); a run stopped; UCP-1's tile on the central HMI, its screen and back, its A1 out (No comms) and back; out of production at the boot${ok ? '' : ': ' + notes.join('; ') + (errs.length > e0 ? ' | page errors: ' + errs.slice(e0).join(' | ') : '')}`);
  }
  // Part 6d, the filler-capper monoblock: "Fill and cap" on one machine in the planner, the six-machine line built with the
  // maker's monoblock (f8) in 3D, the line runs and caps, the machine builder's two heads (the chuck moved on its own,
  // the bench test passes), its HMI, two machines again in the planner, then the job cleared
  if (part('mono')) {
    const e0 = errs.length, notes = [];
    await goPlant('factory');
    await p.click('[data-act=free]'); await p.waitForTimeout(1500);
    const waitLine = async () => { for (let k = 0; k < 60; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && PLCF.game.LINE))) break; } catch (e) { /* reloading */ } } await p.waitForTimeout(1000); };
    const toasts = () => p.evaluate(() => [...document.querySelectorAll('#toasts .toast')].map(t => t.textContent).join(' | '));
    if (await p.evaluate(() => !!PLCF.game.save.factory)) await step('mono: clear the old job', async () => {
      await p.evaluate(() => PLCF.factoryUI.open('job')); await p.waitForTimeout(300);
      await p.evaluate(() => { document.querySelector('#fc-clear').click(); document.querySelector('#fc-clear').click(); });
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && !PLCF.game.save.factory))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(800);
    });
    await p.evaluate(() => { if (!PLCF.factoryUI.isOpen()) PLCF.factoryUI.open('job'); });
    if (await p.evaluate(() => PLCF.factoryUI.isOpen())) { await p.click('#fc-save'); await p.waitForTimeout(400); }
    let pl = null;
    await step('mono: Fill and cap in the planner', async () => {
      await p.click('#plan-line'); await p.waitForTimeout(400);
      await p.click('[data-mono="1"]'); await p.waitForTimeout(300);
      const t = await toasts();
      await p.click('#fp-suggest'); await p.click('#fp-suggest'); await p.waitForTimeout(300);
      pl = await p.evaluate(() => { const f = PLCF.game.save.factory, L = f.plan, v = PLCF.FACTORY.validate(f, L), side = (document.querySelector('#fp-side') || document.body).textContent.replace(/\s+/g, ' ');
        return { mono: !!(L && L.mono), n: L ? L.m.length : 0, ok: v.ok, on: (document.querySelector('[data-mono="1"]') || {}).className || '', fc: /Fill and cap/.test(side), note: v.notes.find(n => /a shift at most/.test(n)) || '' }; });
      pl.toast = t;
      await p.screenshot({ path: path.join(OUT, 'mono-plan.png') });
      await p.click('#fp-build'); await waitLine();
    });
    if (!pl || !pl.mono || pl.n !== 6 || !pl.ok || !/on/.test(pl.on) || !pl.fc || !/monoblock takes the filler's spot/.test(pl.toast)) notes.push('planner: ' + JSON.stringify(pl));
    const line = await p.evaluate(() => { const G = PLCF.game, M = G.MACHINES.filter(m => m.kind !== 'utility'), m = G.byId('f8'), v = m && G.scene.views.find(x => x.m === m);
      return { ids: M.map(x => x.id + ':' + x.st).join(' '), mono: v ? v.mono : null, door: !!(v && v.door), name: m ? m.name : '' }; });
    if (!/f8:fillcap/.test(line.ids) || /f3:|f4:/.test(line.ids) || line.ids.split(' ').length !== 6 || !line.mono || Math.abs(line.mono.f - 1.6) > 0.01 || Math.abs(line.mono.c - 3.3) > 0.01) notes.push('the line: ' + JSON.stringify(line));
    let made = null;
    await step('mono: run the line', async () => {
      await p.evaluate(() => PLCF.hmi.open(null)); await p.waitForTimeout(400);
      await p.evaluate(() => document.querySelector('#hm-lstart').click());
      for (let k = 0; k < 20 && !(await p.evaluate(() => PLCF.game.MACHINES.filter(m => m.kind !== 'utility').every(m => m.plc.out()[0]))); k++) await p.waitForTimeout(150);
      await p.evaluate(() => PLCF.hmi.close());
      made = await p.evaluate(() => {
        const M = PLCF.game.MACHINES, F = PLCF.faults;
        for (let i = 0; i < 18000; i++) for (const m of M) { m.plc.setInputs(F.elecIn(m, m.sim.inputs(), 0.01)); if (m.sim.analog) m.plc.setAnalog(PLCF.lx.ai(m.sim)); m.plc.scan(10); m.sim.applyOutputs(F.elecOut(m, m.plc.out(), 0.01)); if (m.sim.setAO) m.sim.setAO(m.plc.AO); m.sim.step(0.01); }
        for (const m of M) m.sim.events.length = 0;
        const s = PLCF.game.LINE.stats, it = PLCF.game.LINE.items; return { made: s.made, bad: s.bad, good: s.good, capped: it.filter(b => b.cap === 2 || b.capped).length };
      });
      if (!(made.made > 70) || made.bad) notes.push('the line run: ' + JSON.stringify(made));
      await p.evaluate(() => { const G = PLCF.game, S = G.scene, v = S.views.find(x => x.m.id === 'f8'); G.setMode('orbit'); S.goal = null; const c = v.g.localToWorld(new THREE.Vector3(2.45, 0, 0)); Object.assign(S.orbit, { theta: 0.35 + v.g.rotation.y, phi: 1.2, radius: 5.2 }); S.orbit.target.set(c.x, 1.3, c.z); });
      await p.waitForTimeout(1500);
      await p.screenshot({ path: path.join(OUT, 'mono-3d.png') });
    });
    const S = () => p.evaluate(() => { const s = PLCF.machineBuilder.state(); return { T: s.type, x: s.build.head.x, x2: s.build.head.x2, h2: !!document.querySelector('#mb-ov [data-head="2"], .mb-svg [data-head="2"]'), testing: s.testing, play: !!s.play, dev: s.build.dev.map(d => d.job + '@' + d.x).join(' '),
      last: s.last ? { pass: s.last.pass, runs: s.last.runs.map(r => r.name + ' ' + (r.pass ? 'pass' : 'fail: ' + r.lines.filter(l => !l.pass).map(l => l.text).join('; '))).join(' / ') } : null, side: (document.querySelector('#mb-side') || {}).textContent || '' }; });
    let b0 = null, b1 = null, b2 = null;
    await step('mono: the builder\'s two heads', async () => {
      await p.click('#build-mach'); await p.waitForTimeout(500);
      await p.click('[data-type=fillcap]'); await p.waitForTimeout(300);
      b0 = await S();
      await p.click('[data-sel-head]'); await p.waitForTimeout(150);
      await p.click('[data-hmv="0.05"][data-h="2"]'); await p.waitForTimeout(150);
      b1 = await S();
      await p.screenshot({ path: path.join(OUT, 'mono-builder.png') });
      await p.click('[data-hmv="-0.05"][data-h="2"]'); await p.waitForTimeout(150);
      const d0 = (await S()).dev;
      await p.click('#mb-maker'); await p.waitForTimeout(100);
      if ((await S()).dev === d0 && d0) await p.click('#mb-maker');
      await p.waitForTimeout(200);
      await p.click('#mb-test');
      for (let k = 0; k < 80; k++) { await p.waitForTimeout(250); b2 = await S(); if (!b2.testing && b2.last) break; }
      if (b2.play) await p.click('#mb-stopw');
      await p.click('#mb-close'); await p.waitForTimeout(300);
    });
    if (!b0 || b0.T !== 'fillcap' || !b0.h2 || Math.abs(b0.x - 1.6) > 0.001 || Math.abs(b0.x2 - 3.3) > 0.001 || !/Heads:/.test(b0.side)) notes.push('builder: ' + JSON.stringify(b0 && { T: b0.T, x: b0.x, x2: b0.x2, h2: b0.h2 }));
    if (!b1 || Math.abs(b1.x2 - 3.35) > 0.001 || Math.abs(b1.x - 1.6) > 0.001 || !/Capping chuck at|Chuck at/i.test(b1.side)) notes.push('the chuck moved: ' + JSON.stringify(b1 && { x: b1.x, x2: b1.x2 }));
    if (!b2 || !b2.last || !b2.last.pass) notes.push('bench test: ' + JSON.stringify(b2 && b2.last));
    let hm = '';
    await step('mono: its HMI', async () => {
      await p.evaluate(() => PLCF.hmi.open(PLCF.game.byId('f8'))); await p.waitForTimeout(500);
      hm = await p.evaluate(() => document.querySelector('#hmi').textContent.replace(/\s+/g, ' '));
      await p.evaluate(() => PLCF.hmi.close());
    });
    if (!/Filler-capper/.test(hm)) notes.push('HMI: ' + hm.slice(0, 160));
    let cp = null;
    await step('mono: its cabinet and prints', async () => {
      await check3d('the combo machine');
      await p.evaluate(() => PLCF.cabinet.open(PLCF.game.byId('f8'), 'pw:1')); await p.waitForTimeout(600); await p.screenshot({ path: path.join(OUT, 'mono-panel3d.png') }); await p.evaluate(() => PLCF.cabinet.set3d(false)); await p.evaluate(() => PLCF.cabinet.close());
      await p.evaluate(() => PLCF.cabinet.open(PLCF.game.byId('f8'))); await p.waitForTimeout(500);
      const cab = await p.evaluate(() => document.querySelector('#cabview').textContent.replace(/\s+/g, ' '));
      await p.screenshot({ path: path.join(OUT, 'mono-cabinet.png') });
      await p.evaluate(() => PLCF.cabinet.close());
      await p.evaluate(() => PLCF.prints.open(PLCF.game.byId('f8'))); await p.waitForTimeout(500);
      const pr = await p.evaluate(() => { const el = document.querySelector('#prints') || document.querySelector('[id*=print]'); return el ? el.textContent.replace(/\s+/g, ' ') : ''; });
      await p.screenshot({ path: path.join(OUT, 'mono-prints.png') });
      await p.evaluate(() => PLCF.prints.close && PLCF.prints.close());
      cp = { cab: ['PE_FILL', 'PE_CAP', 'CAP_OK', 'TORQUE_OK', 'FILL', 'CHUCK'].filter(t => !cab.includes(t)), pr: ['PE_CAP', 'TORQUE_OK', 'WEIGHT'].filter(t => !pr.includes(t)) };
    });
    if (!cp || cp.cab.length || cp.pr.length) notes.push('cabinet and prints miss: ' + JSON.stringify(cp));
    let two = null;
    await step('mono: two machines again in the planner', async () => {
      await p.evaluate(() => PLCF.factoryPlan.open()); await p.waitForTimeout(400);
      await p.click('[data-mono="0"]'); await p.waitForTimeout(300);
      two = await p.evaluate(() => { const L = PLCF.game.save.factory.plan; return { mono: !!L.mono, n: L.m.length, empty: L.m[3] === null, built: !!PLCF.game.save.factory.layout.mono }; });
      two.toast = await toasts();
      await p.evaluate(() => { const b = document.querySelector('#fp-close'); if (b) b.click(); });
      await p.waitForTimeout(300);
    });
    if (!two || two.mono || two.n !== 7 || !two.empty || !two.built || !/place the capper/.test(two.toast)) notes.push('two machines again: ' + JSON.stringify(two));
    await step('mono: clear the job', async () => {
      await p.evaluate(() => { if (!PLCF.factoryUI.isOpen()) PLCF.factoryUI.open('job'); }); await p.waitForTimeout(300);
      await p.evaluate(() => { document.querySelector('#fc-clear').click(); document.querySelector('#fc-clear').click(); });
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && !PLCF.game.save.factory && !PLCF.game.MACHINES.length))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(800);
    });
    const ok = !notes.length && errs.length === e0;
    if (!ok) fails++;
    console.log(`${ok ? 'ok  ' : 'FAIL'}  browser  mono       the monoblock line (${line.ids}): ${made ? made.made : '?'} bottles in 180 s, the builder's chuck moved alone, bench ${b2 && b2.last && b2.last.pass ? 'passes' : 'FAILS'}${ok ? '' : ': ' + notes.join(' / ') + (errs.length > e0 ? ' / errors: ' + errs.slice(e0).join(' | ') : '')}`);
  }
  // (step 6 Part 6e) the accumulation table: picked in the planner after the capper, an eight-machine line, the table in
  // 3D filling while the labeler is stopped, its build and bench test, its HMI rows, and taken out again
  if (part('accum')) {
    const e0 = errs.length, notes = [];
    await goPlant('factory');
    await p.click('[data-act=free]'); await p.waitForTimeout(1500);
    const waitLine = async () => { for (let k = 0; k < 60; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && PLCF.game.LINE))) break; } catch (e) { /* reloading */ } } await p.waitForTimeout(1000); };
    const toasts = () => p.evaluate(() => [...document.querySelectorAll('#toasts .toast')].map(t => t.textContent).join(' | '));
    const clearJob = async () => {
      await p.evaluate(() => { if (!PLCF.factoryUI.isOpen()) PLCF.factoryUI.open('job'); }); await p.waitForTimeout(300);
      await p.evaluate(() => { document.querySelector('#fc-clear').click(); document.querySelector('#fc-clear').click(); });
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && !PLCF.game.save.factory))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(800);
    };
    if (await p.evaluate(() => !!PLCF.game.save.factory)) await step('accum: clear the old job', clearJob);
    await p.evaluate(() => { if (!PLCF.factoryUI.isOpen()) PLCF.factoryUI.open('job'); });
    if (await p.evaluate(() => PLCF.factoryUI.isOpen())) { await p.click('#fc-save'); await p.waitForTimeout(400); }
    let pl = null;
    await step('accum: a table after the capper in the planner', async () => {
      await p.evaluate(() => PLCF.factoryPlan.open()); await p.waitForTimeout(400);
      await p.selectOption('#fp-accum', 'capper'); await p.waitForTimeout(300);
      const t = await toasts();
      await p.click('#fp-suggest'); await p.click('#fp-suggest'); await p.waitForTimeout(300);
      pl = await p.evaluate(() => { const f = PLCF.game.save.factory, L = f.plan, v = PLCF.FACTORY.validate(f, L), side = (document.querySelector('#fp-side') || document.body).textContent.replace(/\s+/g, ' ');
        return { extra: L && L.extra, n: L ? L.m.length : 0, ok: v.ok, sel: (document.querySelector('#fp-accum') || {}).value, between: /Between machines/.test(side), help: /keep running/.test(side), list: v.cat.map(c => c.type).join(',') }; });
      pl.toast = t;
      await p.screenshot({ path: path.join(OUT, 'accum-plan.png') });
      await p.click('#fp-build'); await waitLine();
    });
    if (!pl || !pl.extra || pl.extra.accum !== 'capper' || pl.n !== 8 || !pl.ok || pl.sel !== 'capper' || !pl.between || !pl.help || !/goes after the capper/.test(pl.toast) || pl.list.split(',')[4] !== 'accum') notes.push('planner: ' + JSON.stringify(pl));
    const line = await p.evaluate(() => { const G = PLCF.game, M = G.MACHINES.filter(m => m.kind !== 'utility'), m = G.byId('f9'), v = m && G.scene.views.find(x => x.m === m);
      return { ids: M.map(x => x.id + ':' + x.st).join(' '), tbl: !!(v && v.tbl), name: m ? m.name : '' }; });
    if (!/f4:capper f9:accum f5:blabeler/.test(line.ids) || line.ids.split(' ').length !== 8 || !line.tbl) notes.push('the line: ' + JSON.stringify(line));
    let run = null;
    await step('accum: the labeler stops, the table fills', async () => {
      await p.evaluate(() => PLCF.hmi.open(null)); await p.waitForTimeout(400);
      await p.evaluate(() => document.querySelector('#hm-lstart').click());
      for (let k = 0; k < 20 && !(await p.evaluate(() => PLCF.game.MACHINES.filter(m => m.kind !== 'utility').every(m => m.plc.out()[0]))); k++) await p.waitForTimeout(150);
      await p.evaluate(() => PLCF.hmi.close());
      run = await p.evaluate(() => {
        const M = PLCF.game.MACHINES, F = PLCF.faults, lab = PLCF.game.byId('f5'), acc = PLCF.game.byId('f9');
        let maxN = 0;
        for (let i = 0; i < 30000; i++) {
          lab.sim.stopHeld = i >= 3000 && i < 3030;
          for (const m of M) { m.plc.setInputs(F.elecIn(m, m.sim.inputs(), 0.01)); if (m.sim.analog) m.plc.setAnalog(PLCF.lx.ai(m.sim)); m.plc.scan(10); m.sim.applyOutputs(F.elecOut(m, m.plc.out(), 0.01)); if (m.sim.setAO) m.sim.setAO(m.plc.AO); m.sim.step(0.01); }
          maxN = Math.max(maxN, acc.sim.tq.length);
        }
        for (const m of M) m.sim.events.length = 0;
        const rows = PLCF.BOTTLE.readout(acc).map(r => r[0] + ': ' + r[1]).join('; ');
        return { made: PLCF.game.LINE.stats.made, dropped: PLCF.game.LINE.stats.dropped, tq: acc.sim.tq.length, maxN, tipped: acc.sim.tipped, rows, labRun: !!lab.plc.out()[0] };
      });
      await p.evaluate(() => { const G = PLCF.game, S = G.scene, v = S.views.find(x => x.m.id === 'f9'); G.setMode('orbit'); S.goal = null; const c = v.g.localToWorld(new THREE.Vector3(2.5, 0.9, 0)); Object.assign(S.orbit, { theta: 0.5 + v.g.rotation.y, phi: 0.95, r: 4.2 }); S.orbit.target.copy(c); });
      await p.waitForTimeout(1500);
      await p.screenshot({ path: path.join(OUT, 'accum-3d.png') });
    });
    if (!run || run.labRun || !(run.tq >= 10) || run.tipped || run.dropped || !/On the table: \d+ of (40|60) bottles/.test(run.rows)) notes.push('the table filling: ' + JSON.stringify(run));
    const S = () => p.evaluate(() => { const s = PLCF.machineBuilder.state(); return { T: s.type, m: s.build.head.m || 'std', testing: s.testing, play: !!s.play, dev: JSON.stringify(s.build.dev),
      last: s.last ? { pass: s.last.pass, runs: s.last.runs.map(r => r.name + ' ' + (r.pass ? 'pass' : 'fail: ' + r.lines.filter(l => !l.pass).map(l => l.text).join('; '))).join(' / ') } : null,
      side: (document.querySelector('#mb-side') || {}).textContent || '', svg: !!document.querySelector('.mb-table'), crowd: !!document.querySelector('.mb-crowd') }; });
    let b0 = null, b1 = null, b2 = null;
    await step('accum: the table in the machine builder', async () => {
      await p.click('#build-mach'); await p.waitForTimeout(500);
      await p.click('[data-type=accum]'); await p.waitForTimeout(300);
      b0 = await S();
      await p.click('[data-sel-head]').catch(() => {}); await p.waitForTimeout(150);
      const lg = await p.$('[data-model="large"]'); if (lg) { await lg.click(); await p.waitForTimeout(150); }
      b1 = await S();
      const sm = await p.$('[data-model="std"]'); if (sm) { await sm.click(); await p.waitForTimeout(150); }
      const d0 = (await S()).dev;
      await p.click('#mb-maker'); await p.waitForTimeout(100);
      if ((await S()).dev === d0 && d0) await p.click('#mb-maker');
      await p.waitForTimeout(200);
      await p.click('#mb-test');
      for (let k = 0; k < 120; k++) { await p.waitForTimeout(250); b2 = await S(); if (!b2.testing && b2.last) break; }
      await p.screenshot({ path: path.join(OUT, 'accum-builder.png') });
      if (b2.play) await p.click('#mb-stopw');
      await p.click('#mb-close'); await p.waitForTimeout(300);
    });
    if (!b0 || b0.T !== 'accum' || !b0.svg || !/accumulation table/i.test(b0.side)) notes.push('builder: ' + JSON.stringify(b0 && { T: b0.T, svg: b0.svg, side: b0.side.slice(0, 120) }));
    if (!b1 || b1.m !== 'large' || !/150 of 500 mL|100 bottles/.test(b1.side)) notes.push('the large table: ' + JSON.stringify(b1 && { m: b1.m, side: b1.side.slice(0, 200) }));
    if (!b2 || !b2.last || !b2.last.pass) notes.push('bench test: ' + JSON.stringify(b2 && b2.last));
    let hm = '';
    await step('accum: its HMI', async () => {
      await p.evaluate(() => PLCF.hmi.open(PLCF.game.byId('f9'))); await p.waitForTimeout(500);
      hm = await p.evaluate(() => document.querySelector('#hmi').textContent.replace(/\s+/g, ' '));
      await p.evaluate(() => PLCF.hmi.close());
    });
    if (!/Accumulation table/.test(hm)) notes.push('HMI: ' + hm.slice(0, 160));
    let out = null;
    await step('accum: no table again in the planner', async () => {
      await p.evaluate(() => PLCF.factoryPlan.open()); await p.waitForTimeout(400);
      await p.selectOption('#fp-accum', ''); await p.waitForTimeout(300);
      out = await p.evaluate(() => { const L = PLCF.game.save.factory.plan; return { extra: L.extra || null, n: L.m.length, placed: L.m.filter(Boolean).length, built: !!(PLCF.game.save.factory.layout.extra) }; });
      out.toast = await toasts();
      await p.evaluate(() => { const b = document.querySelector('#fp-close'); if (b) b.click(); });
      await p.waitForTimeout(300);
    });
    if (!out || out.extra || out.n !== 7 || out.placed !== 7 || !out.built || !/No accumulation table/.test(out.toast)) notes.push('no table again: ' + JSON.stringify(out));
    await step('accum: clear the job', async () => {
      await clearJob();
      for (let k = 0; k < 20; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !PLCF.game.MACHINES.length)) break; } catch (e) { /* reloading */ } }
    });
    const ok = !notes.length && errs.length === e0;
    if (!ok) fails++;
    console.log(`${ok ? 'ok  ' : 'FAIL'}  browser  accum      the table line (${line.ids}): ${run ? `${run.maxN} bottles on the table at most while the labeler was stopped, ${run.tipped} fell over` : '?'}, bench ${b2 && b2.last && b2.last.pass ? 'passes' : 'FAILS'}${ok ? '' : ': ' + notes.join(' | ')}${errs.length > e0 ? ' errors: ' + errs.slice(e0).join(' | ') : ''}`);
  }
  // (step 6 Part 6f) the checkweigher: picked in the planner after the capper, an eight-machine line, bad bottles pushed
  // into its locked bin in 3D, the sorter model and the bench test in the machine builder, its HMI rows, and taken out again
  if (part('checkw')) {
    const e0 = errs.length, notes = [];
    await goPlant('factory');
    await p.click('[data-act=free]'); await p.waitForTimeout(1500);
    const waitLine = async () => { for (let k = 0; k < 60; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && PLCF.game.LINE))) break; } catch (e) { /* reloading */ } } await p.waitForTimeout(1000); };
    const toasts = () => p.evaluate(() => [...document.querySelectorAll('#toasts .toast')].map(t => t.textContent).join(' | '));
    const clearJob = async () => {
      await p.evaluate(() => { if (!PLCF.factoryUI.isOpen()) PLCF.factoryUI.open('job'); }); await p.waitForTimeout(300);
      await p.evaluate(() => { document.querySelector('#fc-clear').click(); document.querySelector('#fc-clear').click(); });
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && !PLCF.game.save.factory))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(800);
    };
    if (await p.evaluate(() => !!PLCF.game.save.factory)) await step('checkw: clear the old job', clearJob);
    await p.evaluate(() => { if (!PLCF.factoryUI.isOpen()) PLCF.factoryUI.open('job'); });
    if (await p.evaluate(() => PLCF.factoryUI.isOpen())) { await p.click('#fc-save'); await p.waitForTimeout(400); }
    let pl = null;
    await step('checkw: a checkweigher after the capper in the planner', async () => {
      await p.evaluate(() => PLCF.factoryPlan.open()); await p.waitForTimeout(400);
      await p.selectOption('#fp-checkw', 'capper'); await p.waitForTimeout(300);
      const t = await toasts();
      await p.click('#fp-suggest'); await p.click('#fp-suggest'); await p.waitForTimeout(300);
      pl = await p.evaluate(() => { const f = PLCF.game.save.factory, L = f.plan, v = PLCF.FACTORY.validate(f, L), side = (document.querySelector('#fp-side') || document.body).textContent.replace(/\s+/g, ' ');
        return { extra: L && L.extra, n: L ? L.m.length : 0, ok: v.ok, sel: (document.querySelector('#fp-checkw') || {}).value, between: /Between machines/.test(side), help: /locked bin/.test(side), list: v.cat.map(c => c.type).join(',') }; });
      pl.toast = t;
      await p.screenshot({ path: path.join(OUT, 'checkw-plan.png') });
      await p.click('#fp-build'); await waitLine();
    });
    if (!pl || !pl.extra || pl.extra.checkw !== 'capper' || pl.n !== 8 || !pl.ok || pl.sel !== 'capper' || !pl.between || !pl.help || !/checkweigher goes after the capper/.test(pl.toast) || pl.list.split(',')[4] !== 'checkw') notes.push('planner: ' + JSON.stringify(pl));
    const line = await p.evaluate(() => { const G = PLCF.game, M = G.MACHINES.filter(m => m.kind !== 'utility'), m = G.byId('f10'), v = m && G.scene.views.find(x => x.m === m);
      return { ids: M.map(x => x.id + ':' + x.st).join(' '), bins: v && v.cw ? v.cw.bins.length : 0, name: m ? m.name : '' }; });
    if (!/f4:capper f10:checkw f5:blabeler/.test(line.ids) || line.ids.split(' ').length !== 8 || line.bins !== 1) notes.push('the line: ' + JSON.stringify(line));
    let run = null;
    await step('checkw: bad bottles go into the bin', async () => {
      await p.evaluate(() => PLCF.hmi.open(null)); await p.waitForTimeout(400);
      await p.evaluate(() => document.querySelector('#hm-lstart').click());
      for (let k = 0; k < 20 && !(await p.evaluate(() => PLCF.game.MACHINES.filter(m => m.kind !== 'utility').every(m => m.plc.out()[0]))); k++) await p.waitForTimeout(150);
      await p.evaluate(() => PLCF.hmi.close());
      run = await p.evaluate(() => {
        const M = PLCF.game.MACHINES, F = PLCF.faults, cw = PLCF.game.byId('f10');
        let marked = 0, want = 0;
        for (let i = 0; i < 12000; i++) {
          if (i >= 2000 && i < 10000 && i % 2000 === 0) want++;
          if (want > marked) { const a = cw.sim.lx(0), b = cw.sim.line.items.filter(q => (!q.state || q.state === 'belt') && q.x < a && q.capped && !q.mk).sort((x, y) => y.x - x.x)[0]; if (b) { b.fill = marked % 2 ? 1060 : 930; b.mk = true; marked++; } }
          for (const m of M) { m.plc.setInputs(F.elecIn(m, m.sim.inputs(), 0.01)); if (m.sim.analog) m.plc.setAnalog(PLCF.lx.ai(m.sim)); m.plc.scan(10); m.sim.applyOutputs(F.elecOut(m, m.plc.out(), 0.01)); if (m.sim.setAO) m.sim.setAO(m.plc.AO); m.sim.step(0.01); }
        }
        for (const m of M) m.sim.events.length = 0;
        const s = cw.sim, rows = PLCF.BOTTLE.readout(cw).map(r => r[0] + ': ' + r[1]).join('; ');
        return { marked, rejBad: s.rejBad, rejGood: s.rejGood, badOut: s.badOut, weighed: s.weighed, binN: s.binN, rows, dropped: PLCF.game.LINE.stats.dropped };
      });
      await p.evaluate(() => { const G = PLCF.game, S = G.scene, v = S.views.find(x => x.m.id === 'f10'); G.setMode('orbit'); S.goal = null; const c = v.g.localToWorld(new THREE.Vector3(2.0, 0.8, -0.3)); Object.assign(S.orbit, { theta: 0.6 + v.g.rotation.y, phi: 1.0, r: 3.6 }); S.orbit.target.copy(c); });
      await p.waitForTimeout(1500);
      await p.screenshot({ path: path.join(OUT, 'checkw-3d.png') });
    });
    if (!run || !(run.marked >= 3) || run.rejBad < run.marked - 1 || run.rejGood || run.badOut || run.dropped || !/Reject bin: \d+ of 30/.test(run.rows)) notes.push('bad bottles: ' + JSON.stringify(run));
    const S = () => p.evaluate(() => { const s = PLCF.machineBuilder.state(); return { T: s.type, m: s.build.head.m || 'std', testing: s.testing, play: !!s.play, dev: JSON.stringify(s.build.dev),
      last: s.last ? { pass: s.last.pass, runs: s.last.runs.map(r => r.name + ' ' + (r.pass ? 'pass' : 'fail: ' + r.lines.filter(l => !l.pass).map(l => l.text).join('; '))).join(' / ') } : null,
      side: (document.querySelector('#mb-side') || {}).textContent || '', svg: !!document.querySelector('.mb-weigh'), cell: !!document.querySelector('.mb-cell') }; });
    let b0 = null, b1 = null, b2 = null;
    await step('checkw: the sorter in the machine builder', async () => {
      await p.click('#build-mach'); await p.waitForTimeout(500);
      await p.click('[data-type=checkw]'); await p.waitForTimeout(300);
      b0 = await S();
      await p.click('[data-sel-head]').catch(() => {}); await p.waitForTimeout(150);
      const so = await p.$('[data-model="sort"]'); if (so) { await so.click(); await p.waitForTimeout(150); }
      b1 = await S();
      const d0 = b1.dev;
      await p.click('#mb-maker'); await p.waitForTimeout(100);
      if ((await S()).dev === d0 && d0) await p.click('#mb-maker');
      await p.waitForTimeout(200);
      await p.click('#mb-test');
      for (let k = 0; k < 160; k++) { await p.waitForTimeout(250); b2 = await S(); if (!b2.testing && b2.last) break; }
      await p.screenshot({ path: path.join(OUT, 'checkw-builder.png') });
      if (b2.play) await p.click('#mb-stopw');
      await p.click('#mb-close'); await p.waitForTimeout(300);
    });
    if (!b0 || b0.T !== 'checkw' || !b0.svg || !b0.cell || !/checkweigher/i.test(b0.side)) notes.push('builder: ' + JSON.stringify(b0 && { T: b0.T, svg: b0.svg, cell: b0.cell, side: b0.side.slice(0, 120) }));
    if (!b1 || b1.m !== 'sort' || !/rework bin/.test(b1.side)) notes.push('the sorter: ' + JSON.stringify(b1 && { m: b1.m, side: b1.side.slice(0, 200) }));
    if (!b2 || !b2.last || !b2.last.pass || (JSON.parse(b2.dev || '[]').filter(d => d.kind === 'pusher' && d.job).length !== 2)) notes.push('bench test: ' + JSON.stringify(b2 && { last: b2.last, dev: b2.dev }));
    let hm = '';
    await step('checkw: its HMI', async () => {
      await p.evaluate(() => PLCF.hmi.open(PLCF.game.byId('f10'))); await p.waitForTimeout(500);
      hm = await p.evaluate(() => document.querySelector('#hmi').textContent.replace(/\s+/g, ' '));
      await p.evaluate(() => PLCF.hmi.close());
    });
    if (!/Checkweigher/.test(hm) || !/Reject bin/.test(hm)) notes.push('HMI: ' + hm.slice(0, 200));
    let out = null;
    await step('checkw: no checkweigher again in the planner', async () => {
      await p.evaluate(() => PLCF.factoryPlan.open()); await p.waitForTimeout(400);
      await p.selectOption('#fp-checkw', ''); await p.waitForTimeout(300);
      out = await p.evaluate(() => { const L = PLCF.game.save.factory.plan; return { extra: L.extra || null, n: L.m.length, placed: L.m.filter(Boolean).length, built: !!(PLCF.game.save.factory.layout.extra) }; });
      out.toast = await toasts();
      await p.evaluate(() => { const b = document.querySelector('#fp-close'); if (b) b.click(); });
      await p.waitForTimeout(300);
    });
    if (!out || out.extra || out.n !== 7 || out.placed !== 7 || !out.built || !/No checkweigher/.test(out.toast)) notes.push('no checkweigher again: ' + JSON.stringify(out));
    await step('checkw: clear the job', async () => {
      await clearJob();
      for (let k = 0; k < 20; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !PLCF.game.MACHINES.length)) break; } catch (e) { /* reloading */ } }
    });
    const ok = !notes.length && errs.length === e0;
    if (!ok) fails++;
    console.log(`${ok ? 'ok  ' : 'FAIL'}  browser  checkw     the checkweigher line (${line.ids}): ${run ? `${run.rejBad} of ${run.marked} bad bottles in the bin, ${run.rejGood} good rejected` : '?'}, sorter bench ${b2 && b2.last && b2.last.pass ? 'passes' : 'FAILS'}${ok ? '' : ': ' + notes.join(' | ')}${errs.length > e0 ? ' errors: ' + errs.slice(e0).join(' | ') : ''}`);
  }
  // (step 6 Part 7a) shifts in your factory: greyed out until the line is in production; then a shift runs your own
  // programs and calls breakdowns on the machines you built (f-ids), the checkweigher's among them
  if (part('shift7a')) {
    const e0 = errs.length, notes = [];
    await goPlant('factory');
    await p.click('[data-act=free]'); await p.waitForTimeout(1500);
    const waitLine = async () => { for (let k = 0; k < 60; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && PLCF.game.LINE))) break; } catch (e) { /* reloading */ } } await p.waitForTimeout(1000); };
    const clearJob = async () => {
      await p.evaluate(() => { if (!PLCF.factoryUI.isOpen()) PLCF.factoryUI.open('job'); }); await p.waitForTimeout(300);
      await p.evaluate(() => { document.querySelector('#fc-clear').click(); document.querySelector('#fc-clear').click(); });
      for (let k = 0; k < 40; k++) { await p.waitForTimeout(250); try { if (await p.evaluate(() => !!(PLCF.game && !PLCF.game.save.factory))) break; } catch (e) { /* reloading */ } }
      await p.waitForTimeout(800);
    };
    if (await p.evaluate(() => !!PLCF.game.save.factory)) await step('shift7a: clear the old job', clearJob);
    await p.evaluate(() => { if (!PLCF.factoryUI.isOpen()) PLCF.factoryUI.open('job'); });
    if (await p.evaluate(() => PLCF.factoryUI.isOpen())) { await p.click('#fc-save'); await p.waitForTimeout(400); }
    await step('shift7a: a line with a checkweigher', async () => {
      await p.evaluate(() => PLCF.factoryPlan.open()); await p.waitForTimeout(400);
      await p.selectOption('#fp-checkw', 'capper'); await p.waitForTimeout(300);
      await p.click('#fp-suggest'); await p.click('#fp-suggest'); await p.waitForTimeout(300);
      await p.click('#fp-build'); await waitLine();
    });
    const menuBtn = () => p.evaluate(() => { const b = document.querySelector('[data-act=shift]'); return b ? { dis: b.disabled, txt: b.textContent.replace(/\s+/g, ' ').trim() } : null; });
    let m0 = null, m1 = null, sh = null, probs = null;
    await step('shift7a: greyed out before production', async () => {
      await p.evaluate(() => { try { sessionStorage.setItem('plcfactory.boot', 'menu'); } catch (e) { /* ignore */ } location.reload(); }).catch(() => {});
      for (let k = 0; k < 40 && !m0; k++) { await p.waitForTimeout(500); m0 = await menuBtn().catch(() => null); }
    });
    if (!m0 || !m0.dis || !/in production: pass its acceptance run/.test(m0.txt)) notes.push('before production: ' + JSON.stringify(m0));
    await step('shift7a: everything yours, in production', async () => {
      probs = await p.evaluate(src => {
        const module = {}; new Function('module', 'require', src)(module, () => null);
        const f = PLCF.game.save.factory, out = module.exports(PLCF, f);
        f.prod = { at: Date.now(), key: PLCF.ACCEPT.prodKey(f), oee: 0.9 };
        PLCF.game.persist();
        return out.concat(PLCF.ACCEPT.blockers(f));
      }, fs.readFileSync(path.join(__dirname, 'yours.js'), 'utf8'));
      await p.evaluate(() => { try { sessionStorage.setItem('plcfactory.boot', 'menu'); } catch (e) { /* ignore */ } location.reload(); }).catch(() => {});
      for (let k = 0; k < 40 && !m1; k++) { await p.waitForTimeout(500); m1 = await menuBtn().catch(() => null); }
    });
    if (!probs || probs.length) notes.push('install: ' + JSON.stringify(probs));
    if (!m1 || m1.dis || !/breakdown calls on the machines you built/.test(m1.txt)) notes.push('in production: ' + JSON.stringify(m1));
    await step('shift7a: a shift on your line', async () => {
      await p.click('[data-act=shift]').catch(() => {}); await p.waitForTimeout(4000);
      await waitLine();
      if (!(await p.evaluate(() => PLCF.shift && PLCF.shift.started))) await p.evaluate(() => PLCF.shiftUI && PLCF.shiftUI.start());
      await p.waitForTimeout(800);
      sh = await p.evaluate(() => { const S = PLCF.shift, G = PLCF.game; return { active: !!S.active, started: !!S.started, pool: S.pool, calls: S.calls.map(c => c.f.id + '@' + Math.round(c.at)), cells: S.calls.map(c => c.f.cell), ids: G.MACHINES.filter(m => m.kind === 'station' || m.kind === 'utility').map(m => m.id).join(' '),
        own: G.MACHINES.filter(m => m.kind === 'station').every(m => m.ownProg), mode: PLCF.profiles.mode }; });
      await p.screenshot({ path: path.join(OUT, 'shift7a.png') });
    });
    if (!sh || !sh.active || !sh.started || sh.mode !== 'shift' || !sh.pool || sh.pool.length < 14 || sh.pool.some(id => !/^(f\d+|u1)-/.test(id)) || !sh.pool.includes('f10-stuck') || !sh.calls.length
      || sh.cells.some(c => !sh.ids.split(' ').includes(c)) || !sh.own) notes.push('the shift: ' + JSON.stringify(sh));
    // (Part 7b) a breakdown in your utilities on the same shift, worked the way its call says: P-101 locked out at its
    // starter's disconnect (try-out at its switch), the pump opened up and fixed, back on, RESET on UCP-1, the line started
    const n7 = [], e7 = errs.length; let b7 = {};
    await step('shift7b: the lockout points and spots in the halls', async () => {
      b7.hits = await p.evaluate(() => PLCF.game.scene.clickables.map(c => c.userData.machine + ':' + c.userData.action).filter(a => /:(pd|pi|cd|ci|ti|vi):|^u1:disc$/.test(a)).sort());
    });
    for (const h of ['factory:pd:P-101', 'factory:pi:P-101', 'factory:cd:C-1', 'factory:ci:C-1', 'factory:ti:TT-101', 'factory:vi:E-101', 'u1:disc']) if (!(b7.hits || []).includes(h)) n7.push('no ' + h);
    await step('shift7b: P-101 breaks, the call comes', async () => {
      b7.pool = await p.evaluate(() => {
        const S = PLCF.shift, u = PLCF.game.byId('u1'), f = PLCF.UTIL.faults(u).find(x => /-(impeller|coupling)-/.test(x.id));
        S.calls.forEach(c => { if (c.state === 'pending') c.at = 1e9; });
        S.calls.push({ n: 9, f, at: S.t + 1, state: 'pending', down: 0, wrong: 0, hint: false });
        return S.pool.filter(id => /^u1-/.test(id));
      });
      for (let k = 0; k < 80; k++) { await p.waitForTimeout(500); if (await p.evaluate(() => PLCF.shift.calls.some(c => c.n === 9 && c.state === 'open'))) break; }
      b7.open = await p.evaluate(() => { const c = PLCF.shift.calls.find(x => x.n === 9); return c ? c.state : null; });
    });
    await step('shift7b: lock out P-101 at its starter, try it', async () => {
      await p.evaluate(() => PLCF.game.press('factory', 'pd:P-101', true)); await p.waitForTimeout(300);
      b7.lotoT = await p.evaluate(() => (document.querySelector('#inspect .ih2') || {}).textContent || '');
      await p.click('#inspect [data-loto=off]'); await p.waitForTimeout(250);
      await p.click('#inspect [data-loto=lock]'); await p.waitForTimeout(250);
      await p.evaluate(() => PLCF.shiftUI.close());
      await p.evaluate(() => PLCF.pipeHall.press('hoa:P-101')); await p.waitForTimeout(400);
      b7.L = await p.evaluate(() => JSON.stringify(PLCF.game.byId('u1').lotoPts['P-101']));
      await p.evaluate(() => PLCF.game.press('factory', 'pd:P-101', true)); await p.waitForTimeout(300);
      await p.screenshot({ path: path.join(OUT, 'shift7b-loto.png') });
      await p.evaluate(() => PLCF.shiftUI.close());
    });
    await step('shift7b: open the pump up and fix it', async () => {
      await p.evaluate(() => PLCF.game.press('factory', 'pi:P-101', true)); await p.waitForTimeout(400);
      b7.look = await p.evaluate(() => (document.querySelector('#inspect .ip-info') || {}).textContent || '');
      await p.screenshot({ path: path.join(OUT, 'shift7b-pump.png') });
      await p.click('#inspect [data-fix=impeller]'); await p.waitForTimeout(300);
      await p.evaluate(() => PLCF.shiftUI.close());
      b7.rep = await p.evaluate(() => { const c = PLCF.shift.calls.find(x => x.n === 9); return c ? c.state : null; });
    });
    await step('shift7b: back on, RESET on UCP-1, start the line', async () => {
      await p.evaluate(() => PLCF.game.press('factory', 'pd:P-101', true)); await p.waitForTimeout(300);
      await p.click('#inspect [data-loto=unlock]'); await p.waitForTimeout(250);
      await p.click('#inspect [data-loto=on]'); await p.waitForTimeout(250);
      await p.evaluate(() => PLCF.shiftUI.close());
      await p.evaluate(() => { PLCF.game.byId('u1').sim.resetHeld = true; }); await p.waitForTimeout(600);
      await p.evaluate(() => { PLCF.game.byId('u1').sim.resetHeld = false; });
      await p.evaluate(() => PLCF.hmi.open(null)); await p.waitForTimeout(500);
      await lineStart();
      await p.evaluate(() => PLCF.hmi.close && PLCF.hmi.close());
      for (let k = 0; k < 60; k++) { await p.waitForTimeout(500); if (await p.evaluate(() => { const rt = PLCF.game.LINE.product; return !!rt.st.run['P-101']; })) break; }
      b7.after = await p.evaluate(() => { const rt = PLCF.game.LINE.product, u = PLCF.game.byId('u1'); return { run: !!rt.st.run['P-101'], slip: !!rt.flt.slip['P-101'], lock: !!u.lotoPts['P-101'].lock, power: u.lotoPts['P-101'].power, alarms: (u.sim.active || []).map(a => a.id) }; });
      b7.cd = await p.evaluate(() => { PLCF.game.press('factory', 'cd:C-1', true); const t = (document.querySelector('#inspect .ih2') || {}).textContent || ''; PLCF.shiftUI.close(); return t; });
    });
    if (!b7.pool || !['u1-impeller-P-101', 'u1-cooler-C-1', 'u1-ttwet', 'u1-tvair'].every(id => b7.pool.includes(id))) n7.push('pool ' + JSON.stringify(b7.pool));
    if (b7.open !== 'open') n7.push('the call: ' + b7.open);
    if (!/P-101 starter disconnect/.test(b7.lotoT || '')) n7.push('loto panel: ' + b7.lotoT);
    if (!b7.L || !/"lock":true/.test(b7.L) || !/"tried":true/.test(b7.L) || !/"power":false/.test(b7.L)) n7.push('lockout ' + b7.L);
    if (!/impeller turns by hand/.test(b7.look || '')) n7.push('look: ' + (b7.look || '').slice(0, 160));
    if (b7.rep !== 'repaired') n7.push('after the fix: ' + b7.rep);
    if (!b7.after || !b7.after.run || b7.after.slip || b7.after.lock || !b7.after.power) n7.push('after: ' + JSON.stringify(b7.after));
    if (!/C-1 disconnect/.test(b7.cd || '')) n7.push('C-1 panel: ' + b7.cd);
    const ok7 = !n7.length && errs.length === e7;
    if (!ok7) fails++;
    console.log(`${ok7 ? 'ok  ' : 'FAIL'}  browser  shift7b    your utilities on a shift: ${(b7.pool || []).length} breakdowns on UCP-1; P-101 called, locked out at its starter with a try-out, fixed, ${b7.after && b7.after.run ? 'pumping again' : 'NOT pumping'}${ok7 ? '' : ': ' + n7.join(' | ')}${errs.length > e7 ? ' errors: ' + errs.slice(e7).join(' | ') : ''}`);
    // (Part 7c) breakdowns in the systems you built, on the same shift: the checkweigher's READY relay burnt (the capper
    // waits), looked at from the checkweigher's cabinet, locked out with the air dumped and a try-out, a new relay; and the
    // capper's air leak, looked at from its regulator in the air hall
    const n8 = [], e8 = errs.length; let b8 = {};
    await step('shift7c: the pool and the air hall spot', async () => {
      b8.pool = await p.evaluate(() => PLCF.shift.pool.filter(id => /-(hsbreak|readyburnt|netcable|bearing|airleak)/.test(id)));
      b8.hits = await p.evaluate(() => PLCF.game.scene.clickables.map(c => c.userData.machine + ':' + c.userData.action).filter(a => /:ai:/.test(a)).sort());
    });
    for (const id of ['f4-hsbreak', 'f10-readyburnt', 'f3-netcable-VB1', 'f7-netcable-RIO1', 'f4-airleak', 'f10-airleak', 'f6-airleak']) if (!(b8.pool || []).includes(id)) n8.push('not in the pool: ' + id);
    if ((b8.pool || []).some(id => /^f1-hsbreak|^f2-airleak|bearing/.test(id))) n8.push('pool ' + JSON.stringify(b8.pool));
    for (const h of ['factory:ai:capper', 'factory:ai:casepacker']) if (!(b8.hits || []).includes(h)) n8.push('no ' + h + ' in ' + JSON.stringify(b8.hits));
    await step('shift7c: the checkweigher\'s READY relay burns, the call comes', async () => {
      await p.evaluate(() => {
        const S = PLCF.shift, f = PLCF.LINK.faults(PLCF.game.MACHINES).find(x => x.id === 'f10-readyburnt');
        S.calls.forEach(c => { if (c.state === 'pending') c.at = 1e9; });
        S.calls.push({ n: 10, f, at: S.t + 1, state: 'pending', down: 0, wrong: 0, hint: false });
      });
      for (let k = 0; k < 80; k++) { await p.waitForTimeout(500); if (await p.evaluate(() => PLCF.shift.calls.some(c => c.n === 10 && c.state === 'open'))) break; }
      b8.open = await p.evaluate(() => { const c = PLCF.shift.calls.find(x => x.n === 10); return c ? c.state : null; });
    });
    const lookBtn = async (id, k) => {
      await p.evaluate(id => PLCF.cabinet.open(PLCF.game.byId(id)), id); await p.waitForTimeout(500);
      const btns = await p.evaluate(() => [...document.querySelectorAll('#cabview .cv-acts [data-a^="look:"]')].map(b => b.dataset.a + '=' + b.textContent));
      const b = btns.find(x => x.startsWith('look:' + k));
      if (b) await p.click(`#cabview .cv-acts [data-a="${b.split('=')[0]}"]`); else await p.evaluate(() => PLCF.cabinet.close());
      await p.waitForTimeout(400);
      return { btns, title: await p.evaluate(() => (document.querySelector('#inspect .ih2') || {}).textContent || ''), look: await p.evaluate(() => (document.querySelector('#inspect .ip-info') || {}).textContent || '') };
    };
    await step('shift7c: look at it from the checkweigher\'s cabinet', async () => {
      b8.live = await lookBtn('f10', 'ready:');
      b8.cabOpen = await p.evaluate(() => PLCF.cabinet.isOpen());
      await p.screenshot({ path: path.join(OUT, 'shift7c-relay.png') });
      await p.evaluate(() => PLCF.shiftUI.close());
    });
    await step('shift7c: lock out the checkweigher, air dumped, try it, a new relay', async () => {
      await p.evaluate(() => PLCF.shiftUI.loto(PLCF.game.byId('f10'))); await p.waitForTimeout(300);
      await p.click('#inspect [data-loto=off]'); await p.waitForTimeout(250);
      await p.evaluate(() => PLCF.game.press('f10', 'dump', true)); await p.waitForTimeout(200);
      await p.click('#inspect [data-loto=lock]'); await p.waitForTimeout(250);
      await p.evaluate(() => PLCF.shiftUI.close());
      await p.evaluate(() => PLCF.game.press('f10', 'start', true)); await p.waitForTimeout(200); await p.evaluate(() => PLCF.game.press('f10', 'start', false));
      b8.locked = await lookBtn('f10', 'ready:');
      await p.click('#inspect [data-fix=relay]').catch(() => {}); await p.waitForTimeout(300);
      await p.evaluate(() => PLCF.shiftUI.close());
      b8.rep = await p.evaluate(() => { const c = PLCF.shift.calls.find(x => x.n === 10), L = PLCF.game.LINE.links; return { st: c ? c.state : null, burnt: Object.keys((L && L.burnt) || {}) }; });
      await p.evaluate(() => PLCF.shiftUI.loto(PLCF.game.byId('f10'))); await p.waitForTimeout(250);
      await p.click('#inspect [data-loto=unlock]'); await p.waitForTimeout(250);
      await p.evaluate(() => PLCF.game.press('f10', 'dump', true)); await p.waitForTimeout(200);
      await p.click('#inspect [data-loto=on]'); await p.waitForTimeout(250);
      await p.evaluate(() => PLCF.shiftUI.close());
      b8.after = await p.evaluate(() => JSON.stringify(PLCF.game.byId('f10').loto));
    });
    // (Part 7d) the line started, the call closes: your skills note the handshake fix and a clean lockout
    await step('shift7c: start the line, the call closes, your skills', async () => {
      await p.evaluate(() => { PLCF.shift.calls.forEach(c => { if (c.n !== 10 && (c.state === 'injected' || c.state === 'open')) { try { c.f.repair(PLCF.game.byId(c.f.cell)); } catch (e) { /* ignore */ } c.state = 'closed'; } }); });
      const go = async () => { await p.evaluate(() => PLCF.hmi.open(null)); await p.waitForTimeout(400); await lineStart(); await p.evaluate(() => PLCF.hmi.close && PLCF.hmi.close()); };
      await go();
      // headless Chrome draws the 3D factory at a few frames a second and the game clock moves at most 0.1 s a frame,
      // so the line would take many minutes to make its two good cases here; the Node checks (sys7c) run that part.
      // Here: START is pressed on the line, then it is given its two good cases, and the call has to close the way a shift
      // closes it (machine back on and unlocked, two good cases since the repair, nothing bad).
      await p.waitForTimeout(1000);
      b8.started = await p.evaluate(() => ['f1', 'f10'].map(id => { const m = PLCF.game.byId(id); return id + ':' + (m && m.sim.running() ? 'running' : 'not yet'); }).join(' '));
      await p.evaluate(() => { const c = PLCF.shift.calls.find(x => x.n === 10), L = PLCF.game.byId('f10').sim.line.stats; if (c && c.base) L.good = Math.max(L.good, c.base.a + 2); });
      const t0 = Date.now();
      for (let k = 0; k < 120; k++) {
        await p.waitForTimeout(250);
        if (await p.evaluate(() => { const c = PLCF.shift.calls.find(x => x.n === 10); return c && c.state === 'closed'; })) break;
      }
      b8.waited = Math.round((Date.now() - t0) / 1000);
      b8.closed = await p.evaluate(() => { const c = PLCF.shift.calls.find(x => x.n === 10), s = PLCF.game.save.skills || {}, G = PLCF.game;
        return { st: c && c.state, locked: !!(c && c.locked), unsafe: !!(c && c.unsafe), noTry: !!(c && c.noTry), fix: JSON.stringify(s.fix || {}), news: PLCF.shift.newSkills,
          t: Math.round(PLCF.shift.t || 0), base: c && JSON.stringify(c.base), dbg: (() => { try { const m10 = G.byId('f10'), L = m10.sim.line.stats; return JSON.stringify({ good: L.good, bad: L.bad, dropped: L.dropped, jams: m10.sim.jams, calls: PLCF.shift.calls.filter(x => x.state !== 'planned').map(x => x.n + ':' + x.f.id + ':' + x.state).join(' '), m: G.MACHINES.filter(m => m.kind === 'station').map(m => `${m.id}:${m.plc && m.plc.mode}:${m.loto ? +m.loto.power + '' + +!!m.loto.lock + +!!m.loto.dumped : ''}:${m.sim && m.sim.running ? 'R' : '-'}`).join(' ') }); } catch (e) { return 'dbg ' + e.message; } })() }; });
    });
    await step('shift7c: the capper\'s air leak, from its regulator in the air hall', async () => {
      b8.air = await p.evaluate(() => {
        const m = PLCF.game.byId('f4'), f = PLCF.AIR.faults(PLCF.game.MACHINES).find(x => x.id === 'f4-airleak'); f.inject(m);
        PLCF.game.press('factory', 'ai:capper', true);
        const r = { title: (document.querySelector('#inspect .ih2') || {}).textContent || '', look: (document.querySelector('#inspect .ip-info') || {}).textContent || '', fix: !!document.querySelector('#inspect [data-fix=fitting]') };
        return r;
      });
      await p.waitForTimeout(1500);
      b8.air.look2 = await p.evaluate(() => { PLCF.shiftUI.close(); PLCF.game.press('factory', 'ai:capper', true); return (document.querySelector('#inspect .ip-info') || {}).textContent || ''; });
      await p.screenshot({ path: path.join(OUT, 'shift7c-air.png') });
      await p.evaluate(() => { PLCF.shiftUI.close(); const m = PLCF.game.byId('f4'); PLCF.AIR.faults(PLCF.game.MACHINES).find(x => x.id === 'f4-airleak').repair(m); });
    });
    if (b8.open !== 'open') n8.push('the call: ' + b8.open);
    if (!b8.closed || b8.closed.st !== 'closed' || !b8.closed.locked || b8.closed.unsafe || b8.closed.noTry || !/"links":\{"n":1/.test(b8.closed.fix) || !/"loto":\{"n":\d/.test(b8.closed.fix) || !b8.closed.news.includes('loto')) n8.push('closed, your skills (' + b8.waited + ' s, line started ' + b8.started + '): ' + JSON.stringify(b8.closed));
    await step('shift7c: end the shift, the report', async () => {
      b8.report = await p.evaluate(() => { PLCF.shiftUI.endNow(); const e = document.querySelector('#shiftend .skn'); return e ? e.textContent.replace(/\s+/g, ' ') : null; });
      await p.screenshot({ path: path.join(OUT, 'shift7d-report.png') });
    });
    if (!b8.report || !/Skills proven for the first time on this shift: .*Lockout\/tagout/.test(b8.report)) n8.push('the report: ' + b8.report);
    if (!b8.live || !b8.live.btns.some(b => /^look:hs:W-30\d=Look at: W-30\d, the handshake cable/.test(b)) || !/READY/.test(b8.live.title) || !/Its LED is (on|off)/.test(b8.live.look) || !/Across its contact/.test(b8.live.look) || b8.cabOpen) n8.push('from the cabinet: ' + JSON.stringify(b8.live) + ' cabinet open ' + b8.cabOpen);
    if (!b8.locked || !/black and pitted/.test(b8.locked.look)) n8.push('locked out: ' + JSON.stringify(b8.locked && b8.locked.look));
    if (!b8.rep || b8.rep.st !== 'repaired' || b8.rep.burnt.length) n8.push('after the fix: ' + JSON.stringify(b8.rep));
    if (!b8.after || !/"power":true/.test(b8.after) || !/"lock":false/.test(b8.after) || !/"dumped":false/.test(b8.after)) n8.push('back on: ' + b8.after);
    if (!b8.air || !/Its air: the regulator/.test(b8.air.title) || !b8.air.fix || !/loud hiss/.test(b8.air.look2 || '')) n8.push('the air: ' + JSON.stringify(b8.air));
    const ok8 = !n8.length && errs.length === e8;
    if (!ok8) fails++;
    console.log(`${ok8 ? 'ok  ' : 'FAIL'}  browser  shift7c    your systems on a shift: ${(b8.pool || []).length} breakdowns in your cables, network and air; the checkweigher's READY relay called, looked at from its cabinet, locked out with the air dumped and a try-out, a new relay${b8.rep && b8.rep.st === 'repaired' ? '' : ' NOT'}; the capper's air leak heard at its regulator${ok8 ? '' : ': ' + n8.join(' | ')}${errs.length > e8 ? ' errors: ' + errs.slice(e8).join(' | ').slice(0, 400) : ''}`);
    await step('shift7a: back to Free play, clear the job', async () => {
      await p.evaluate(() => { PLCF.profiles.setMode('free'); });
      await goPlant('factory');
      await p.click('[data-act=free]'); await p.waitForTimeout(1500);
      await clearJob();
    });
    const ok = !notes.length && errs.length === e0;
    if (!ok) fails++;
    console.log(`${ok ? 'ok  ' : 'FAIL'}  browser  shift7a    your factory's shift: ${sh ? `${sh.pool ? sh.pool.length : 0} breakdowns to call, ${sh.calls.length} planned (${sh.calls.join(', ')})` : '?'}${ok ? '' : ': ' + notes.join(' | ')}${errs.length > e0 ? ' errors: ' + errs.slice(e0).join(' | ') : ''}`);
  }
  // the 3D panel and its meter (panel3d.js): every ready-made plant's panels, then a phone's fingers on one of them: drag the red
  // probe to a screw, off it, tap a screw, move the meter, turn its dial, trace a wire, double tap, orbit, pinch, the flat drawing
  if (part('panel3d')) {
    const e0 = errs.length, notes = []; n3d = [0, 0];
    for (const plant of (process.env.PLCF_3D || 'packaging,bottling,bakery,water,carparts,training').split(',')) { await goPlant(plant); await p.click('[data-act=free]'); await p.waitForTimeout(800); await step(plant, () => check3d(plant)); }
    await p.setViewportSize({ width: 915, height: 412 });
    if (/training/.test(process.env.PLCF_3D || 'training')) await step('hands', async () => {
      const need = (ok, what) => { if (!ok) notes.push(what); };
      await p.evaluate(() => { localStorage.removeItem('plcfactory.meterpos'); PLCF.cabinet.open(PLCF.game.byId('c3')); }); await p.waitForTimeout(700);
      const Q = () => p.evaluate(() => { const s = PLCF.meter.S(PLCF.game.byId('c3')); return Object.assign(PLCF.panel3d.probe(), { red: s.red, black: s.black, mode: s.mode, cap: !document.querySelector('.p3-cap').hidden, mag: !document.querySelector('.p3-mag').hidden }); });
      const ev = (type, id, q) => p.evaluate(([type, id, q]) => { const c = document.querySelector('.p3 canvas'), r = c.getBoundingClientRect(); c.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: id, pointerType: 'touch', clientX: q.x + r.left, clientY: q.y + r.top })); }, [type, id, q]);
      const go = async (a, b, hold) => { await ev('pointerdown', 5, a); for (let i = 1; i <= 8; i++) await ev('pointermove', 5, { x: a.x + (b.x - a.x) * i / 8, y: a.y + (b.y - a.y) * i / 8 }); await p.waitForTimeout(hold || 250); const q = await Q(); await ev('pointerup', 5, b); await p.waitForTimeout(150); return q; };
      const tap = async a => { await p.waitForTimeout(350); await ev('pointerdown', 6, a); await ev('pointerup', 6, a); await p.waitForTimeout(250); };
      const at = (q, n) => q.points.find(x => x.node === n);
      let q = await Q(); need(q.red == null && q.black === '0V' && q.lcd === '- - -', 'starts with the red lead free and the clip on 0V'); need(q.calls < 220, `${q.calls} draw calls`);
      const t = at(q, 'PS+'); let d = await go(q.handle.red, { x: t.x + (q.handle.red.x - q.tip.red.x), y: t.y + 46 }, 400);
      need(d.red === 'PS+' && d.mag && /^24\.\d V DC$/.test(d.lcd), `drag to PS1 + reads ${d.red} ${d.lcd}`); await p.screenshot({ path: path.join(OUT, 'panel3d-phone.png') });
      q = await Q(); d = await go(q.handle.red, { x: 500 + q.handle.red.x - q.tip.red.x, y: 90 + q.handle.red.y - q.tip.red.y }); need(d.red == null && d.lcd === '- - -', `a probe off the metal reads nothing (${d.red} ${d.lcd})`);
      q = await Q(); await tap(at(q, 'X12')); q = await Q(); need(q.red === 'X12', `tap a screw: ${q.red}`);
      need(await p.evaluate(() => { const m = PLCF.game.byId('c3'); return PLCF.panel3d.probe().lcd === PLCF.wiring.measure(m, 'X12', '0V', 'V').text; }), 'the meter shows the circuit\'s own reading');
      const m0 = q.meter; await go(q.meter, { x: q.meter.x - 160, y: q.meter.y - 15 }); q = await Q(); need(Math.abs(q.meter.x - m0.x + 160) < 6, 'the meter moves with the finger');
      await tap(q.meter); q = await Q(); need(q.mode === 'VAC', 'tap the meter to turn its dial');
      await p.evaluate(() => PLCF.cabinet.close()); await p.evaluate(() => PLCF.cabinet.open(PLCF.game.byId('c3'))); await p.waitForTimeout(500); d = await Q(); need(Math.abs(d.meter.x - q.meter.x) < 2, 'the meter stays where you left it');
      await tap(d.wires.find(w => w.id === 'w:301').mid); q = await Q(); need(/^(w|cab):30/.test(q.sel || '') && q.cap, `trace a wire: ${q.sel}`); await p.screenshot({ path: path.join(OUT, 'panel3d-trace.png') }); await p.click('[data-p3=clear]');
      const v0 = (await Q()).view, blank = { x: 500, y: 90 }; await tap(blank); await ev('pointerdown', 6, blank); await ev('pointerup', 6, blank); await p.waitForTimeout(400); q = await Q(); need(q.view.dist < v0.dist * 0.5, 'double tap goes close');
      await go({ x: 60, y: 200 }, { x: 160, y: 230 }); d = await Q(); need(Math.abs(d.view.yaw - q.view.yaw) > 0.2 || d.red !== q.red, 'drag to look around');
      await ev('pointerdown', 7, { x: 200, y: 200 }); await ev('pointerdown', 8, { x: 380, y: 200 }); for (let i = 1; i < 7; i++) { await ev('pointermove', 7, { x: 200 + i * 10, y: 200 }); await ev('pointermove', 8, { x: 380 - i * 10, y: 200 }); } await ev('pointerup', 7, { x: 260, y: 200 }); await ev('pointerup', 8, { x: 320, y: 200 }); q = await Q(); need(q.view.dist > d.view.dist * 1.3, 'pinch zooms');
      await p.click('[data-p3=wide]'); await p.waitForTimeout(300); need(!(await p.isVisible('#cabview .cv-side')), 'wide view hides the side'); await p.click('[data-p3=wide]');
      await p.click('[data-p3=flat]'); need(await p.isVisible('#cabview .cv-svg svg'), 'the flat drawing'); await p.click('[data-a=view3d]'); await p.waitForTimeout(300); need(await p.evaluate(() => PLCF.cabinet.in3d()), 'back to 3D');
      await p.click('[data-a="view:sf"]'); await p.waitForTimeout(300); need(!(await p.evaluate(() => PLCF.cabinet.in3d())) && await p.isVisible('#cabview .cv-svg svg'), 'the Safety side is the drawing');
      // the 480 V side: volts across two phases, the clamp around a motor wire while it runs, the disconnect off, PPE on a shift
      await p.click('[data-a="view:pw"]'); await p.waitForTimeout(500); q = await Q(); need(q.side === 'pw', 'the 480 V side in 3D');
      const S3 = f => p.evaluate(f); await S3(() => { PLCF.meter.handle(PLCF.game.byId('c3'), { dataset: { mt: 'mode:VAC' } }); PLCF.cabinet.set3d(true); });
      q = await Q(); await tap(at(q, 'pw:L1')); q = await Q(); need(q.red === 'pw:L1' && /^27\d V AC$/.test(q.lcd), `L1 to ground reads ${q.lcd}`);
      const c0 = at(q, 'pw:L2'); await go(q.handle.black, { x: c0.x + q.handle.black.x - q.tip.black.x, y: c0.y + 46 }, 400); q = await Q(); need(q.black === 'pw:L2' && /^4(79|80) V AC$/.test(q.lcd), `L1 to L2 reads ${q.black} ${q.lcd}`);
      await S3(() => { const m = PLCF.game.byId('c3'); PLCF.meter.handle(m, { dataset: { mt: 'mode:A' } }); const b = PLCF.power.brs(m, 1); b.I = [2, 2.1, 2.2]; b.run = true; PLCF.__outs = PLCF.power.outputs; PLCF.power.outputs = (mm, o, dt) => mm === m ? o.slice() : PLCF.__outs(mm, o, dt); PLCF.cabinet.set3d(true); }); await p.waitForTimeout(300);
      q = await Q(); need(q.clamp && q.red == null, 'on A the red lead is the clamp');
      const cw = q.wires.find(w => w.id === 'cab:1.2'), sc = await p.evaluate(() => PLCF.panel3d.probe().points.find(x => x.node === 'pw:O1.2'));
      d = await go(q.handle.red, { x: sc.x + q.handle.red.x - q.tip.red.x, y: sc.y + 6 + 46 }, 450); q = await Q(); need(/^pw:O1\./.test(q.red || '') && /^[\d.]+ A$/.test(q.lcd) && parseFloat(q.lcd) > 1.8, `the clamp around ${cw.id}: ${q.red} ${q.lcd}`); await p.screenshot({ path: path.join(OUT, 'panel3d-clamp.png') });
      await S3(() => { PLCF.power.outputs = PLCF.__outs; PLCF.meter.handle(PLCF.game.byId('c3'), { dataset: { mt: 'mode:VAC' } }); PLCF.cabinet.set3d(true); }); q = await Q(); need(!q.clamp && q.red == null, 'back to probes');
      const loto = await S3(async () => { const m = PLCF.game.byId('c3'), was = m.loto.power; m.loto.power = false; PLCF.power.st(m).memo = null; const v = n => PLCF.wiring.measure(m, n, 'pw:PE', 'VAC').value; const r = [v('pw:L1'), v('pw:D1')]; m.loto.power = was; PLCF.power.st(m).memo = null; return r; }); need(loto[0] > 270 && loto[1] < 1, 'DS1 off: only its line side is live');
      const ppe = await S3(async () => { const m = PLCF.game.byId('c3'), S = PLCF.meter.S(m), sh = PLCF.shift, was = sh.active, lv = Object.getOwnPropertyDescriptor(PLCF.shiftUI, 'level'); S.red = null; S.ppe = false; sh.active = true; Object.defineProperty(PLCF.shiftUI, 'level', { value: 1, writable: true, configurable: true }); PLCF.meter.place(m, 'pw:B1'); const no = S.red; document.querySelector('[data-p3=ppe]').click(); PLCF.meter.place(m, 'pw:B1'); const yes = S.red; sh.active = was; if (lv) Object.defineProperty(PLCF.shiftUI, 'level', lv); S.ppe = false; return [no, yes]; }); need(ppe[0] == null && ppe[1] === 'pw:B1', 'PPE first: ' + JSON.stringify(ppe));
      await p.click('[data-a="view:ctl"]'); await p.waitForTimeout(300); q = await Q(); need(q.side === 'ctl' && q.red == null && q.black === '0V', 'the 24 V side again, the leads lifted');
      await S3(() => PLCF.meter.handle(PLCF.game.byId('c3'), { dataset: { mt: 'mode:V' } }));
      // a loose wire shows at Apprentice, and its two sides read differently
      const l = await p.evaluate(async () => { const m = PLCF.game.byId('c3'), W = PLCF.wiring, cur = PLCF.profiles.current; const c = cur(); PLCF.profiles.current = () => Object.assign({}, c, { diff: 'apprentice' }); PLCF.cabinet.set3d(true); const seat = PLCF.panel3d.probe().points.find(x => x.node === 'X2:f'); W.setFault(m, 'scr:X2', 'open'); PLCF.cabinet.set3d(true); const hang = PLCF.panel3d.probe().points.find(x => x.node === 'X2:f'); const a = W.measure(m, 'X2:f', '0V', 'V').value, b = W.measure(m, 'X2', '0V', 'V').value; W.setFault(m, 'scr:X2', null); PLCF.profiles.current = cur; PLCF.cabinet.close(); return { seat: seat.loose, hang: hang.loose, a, b }; });
      need(!l.seat && l.hang && l.a > 20 && l.b < 1, 'a loose wire: ' + JSON.stringify(l));
    });
    await p.setViewportSize({ width: 1280, height: 800 });
    const ok = !notes.length && errs.length === e0; if (!ok) fails++;
    console.log(`${ok ? 'ok  ' : 'FAIL'}  browser  panel3d    ${n3d[0]} panels in 3D, ${n3d[1]} wires, a phone's fingers on the meter${ok ? '' : ': ' + notes.concat(errs.slice(e0)).join(' | ')}`);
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
    // the menu can come up late after a reload in a long run: wait for it, and load the plant once more if it doesn't
    if (!(await p.waitForSelector('[data-act=free]', { timeout: 20000 }).catch(() => null))) { await profile(); await goPlant('factory'); await p.waitForSelector('[data-act=free]', { timeout: 20000 }).catch(() => null); }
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
  if (part('shift')) for (const plant of (process.env.PLCF_SITE || 'packaging,bottling,carparts,bakery,water').split(',')) {
    const e0 = errs.length, notes = [];
    await goPlant(plant);
    await step('shift ' + plant, async () => {
      await p.click('[data-act=shift]'); await p.waitForTimeout(3000);
      if (!(await p.evaluate(() => PLCF.shift.started))) await p.evaluate(() => PLCF.shiftUI.start());
      await p.waitForTimeout(1000);
    });
    const calls = await p.evaluate(() => PLCF.shift && PLCF.shift.calls ? PLCF.shift.calls.length : 0);
    if (!calls) notes.push('no calls');
    // the plant's own switchboard, UCP-1 and air: their breakdowns are in the pool, a feeder locks a machine out, and three
    // calls worked through the way a player does (a tripped feeder, the header's transmitter, a machine's air)
    const r = await p.evaluate(() => { const S = PLCF.SITE, m = PLCF.game.MACHINES[0], n = S.feederOf(m).n, on = m.loto.power;
      S.feederDo(n, 'off', 'Test'); S.feederDo(n, 'lock', 'Test'); const off = m.loto.power, lock = m.loto.lock;
      S.feederDo(n, 'unlock', 'Test'); S.feederDo(n, 'on', 'Test');
      const pool = PLCF.shift.pool, has = x => pool.some(id => x.test(id));
      return { on, off, lock: !!lock, back: m.loto.power, pool: has(/u1-cooler-C-1$/) && has(/u1-ptdrift-/) && has(/-airleak$/) && has(/-feeder$/) }; });
    if (!r.on || r.off || !r.lock || !r.back || !r.pool) notes.push(JSON.stringify(r));
    const shot = f => p.screenshot({ path: path.join(OUT, `shift-${plant}-${f}.png`) });
    const until = async fn => { for (let i = 0; i < 100; i++) { if (await p.evaluate(fn)) return true; await p.waitForTimeout(200); } return false; };
    // one call, broken now and called on the radio at once
    const call = async rx => { await p.evaluate(rx => { const SH = PLCF.shift, g = PLCF.game, f = PLCF.SITE.faults(g.MACHINES).find(x => new RegExp(rx).test(x.id)); SH.calls.length = 0; SH.calls.push({ n: 1, f, at: SH.t, state: 'pending', down: 0, wrong: 0, hint: false }); }, rx);
      if (!(await until(() => PLCF.shift.calls[0].state !== 'pending'))) throw new Error(rx + ' never broke');
      await p.evaluate(() => { const c = PLCF.shift.calls[0], u = PLCF.game.MACHINES.find(m => m.kind === 'utility'), F = u.sim.flt; if (F.tTo) F.tOff = Object.assign({}, F.tTo); c.injT -= 20; });
      if (!(await until(() => PLCF.shift.calls[0].state === 'open'))) throw new Error(rx + ' was never called'); };
    const close = async rx => { if (!(await until(() => { const c = PLCF.shift.calls[0], L = PLCF.game.LINE; if (c.state === 'repaired') L.stats.good = c.base.a + 3; return c.state === 'closed'; }))) throw new Error(`${rx}: the call stays ${await p.evaluate(() => PLCF.shift.calls[0].state)}`); };
    const fdClick = async a => { await p.evaluate(a => document.querySelector(`[data-fd="${PLCF.shift.calls[0].f.loto.slice(1)}:${a}"]`).click(), a); await p.waitForTimeout(150); };
    await step(`shift ${plant}: a tripped feeder`, async () => {
      await call('-feeder$');
      await p.evaluate(() => PLCF.game.press('factory', 'msb', true)); await p.waitForTimeout(200);
      const t = await p.evaluate(() => { const c = PLCF.shift.calls[0], n = c.f.loto.slice(1), b = document.querySelector(`[data-fd="${n}:off"]`); if (b) b.scrollIntoView({ block: 'end' }); return { trip: !!b && /TRIPPED/.test(b.parentElement.textContent), dead: !PLCF.game.byId(c.f.cell).loto.power }; });
      await p.waitForTimeout(200); await shot('msb');
      await fdClick('off'); await fdClick('lock');
      await p.evaluate(() => { const n = PLCF.shift.calls[0].f.loto.slice(1); PLCF.game.byId(PLCF.shift.calls[0].f.cell).loto.tried = true; document.querySelector(`[data-fl="${n}"]`).click(); }); await p.waitForTimeout(400); await shot('feeder');
      const w = await p.evaluate(() => { const i = document.querySelector('#inspect'), x = i.textContent, b = i.querySelector('[data-fix=cable]'); if (b) b.click(); PLCF.shiftUI.close(); return { x: /worn through/.test(x) && /0\.0 MΩ/.test(x) && /Locked out by/.test(x), st: PLCF.shift.calls[0].state }; });
      await p.evaluate(() => PLCF.game.press('factory', 'msb', true)); await fdClick('unlock'); await fdClick('on'); await p.evaluate(() => PLCF.factoryUI.close());
      if (!t.trip || !t.dead || !w.x || w.st !== 'repaired') throw new Error('a tripped feeder: ' + JSON.stringify([t, w]));
      await close('feeder');
    });
    await step(`shift ${plant}: a bad pressure signal`, async () => {
      await call('-ptdrift-');
      const seen = await until(() => { const u = PLCF.game.MACHINES.find(m => m.kind === 'utility').sim; return u.active.length > 0 && u.out[0]; });
      const w = await p.evaluate(() => { PLCF.game.press('factory', 'ap:PT-201', true); const i = document.querySelector('#inspect'); return i.hidden ? '' : i.textContent; });
      await p.waitForTimeout(300); await shot('pt');
      const st = await p.evaluate(() => { document.querySelector('#inspect [data-fix=cal]').click(); PLCF.shiftUI.close(); return PLCF.shift.calls[0].state; });
      await p.waitForTimeout(1500);
      const held = await p.evaluate(() => { const c = PLCF.shift.calls[0], u = PLCF.game.MACHINES.find(m => m.kind === 'utility'); const h = c.state === 'repaired' && !c.f.healthy(u); PLCF.hmi.open(u); return h; });
      await p.waitForTimeout(400); await shot('ucp');
      await p.evaluate(() => { PLCF.hmi.close(); PLCF.game.MACHINES.find(m => m.kind === 'utility').sim.resetHeld = true; });
      if (!seen || !/one of the two is wrong/.test(w) || st !== 'repaired' || !held) throw new Error('the transmitter: ' + JSON.stringify([seen, w.slice(0, 300), st, held]));
      await close('ptdrift'); await p.evaluate(() => { PLCF.game.MACHINES.find(m => m.kind === 'utility').sim.resetHeld = false; });
    });
    await step(`shift ${plant}: an air leak`, async () => {
      await call('-airleak$');
      const w = await p.evaluate(() => { const m = PLCF.game.byId(PLCF.shift.calls[0].f.cell); m.loto.power = false; m.loto.lock = true; m.loto.dumped = true; m.loto.tried = true; PLCF.game.press('factory', 'ai:' + m.st, true); const i = document.querySelector('#inspect'), x = i.hidden ? '' : i.textContent, b = i.querySelector('[data-fix=fitting]'); if (b) b.click(); PLCF.shiftUI.close(); m.loto.lock = false; m.loto.dumped = false; m.loto.power = true; return { x: /split along its body/.test(x), st: PLCF.shift.calls[0].state }; });
      if (!w.x || w.st !== 'repaired') throw new Error('the leak: ' + JSON.stringify(w));
      await close('airleak');
    });
    const sk = await p.evaluate(() => { const x = PLCF.SKILLS.view(PLCF.game.save), v = JSON.stringify(PLCF.game.save.skills && PLCF.game.save.skills.fix || {}); return ['power', 'analog', 'air'].filter(k => !v.includes(`"${k}"`)); });
    if (sk.length) notes.push('not in your skills: ' + sk.join());
    const ok = !notes.length && errs.length === e0;
    if (!ok) fails++;
    console.log(`${ok ? 'ok  ' : 'FAIL'}  browser  shift      ${plant}: ${calls} breakdown calls planned; a tripped feeder, a bad pressure signal and an air leak found, fixed and closed${notes.length ? '  NOTES: ' + notes.join(' | ') : ''}${errs.length > e0 ? '  ERRORS: ' + errs.slice(e0).join(' | ') : ''}`);
  }
  // (step 6 Part 7d) your skills: the menu's screen, what it shows before and after a fix, and the pause menu's button
  if (part('skills')) {
    const e0 = errs.length, notes = [];
    let h = null, s0 = null, s1 = null, pz = null;
    await goPlant('packaging');
    await step('skills: the main menu', async () => {
      await p.evaluate(() => PLCF.menu.open('home')); await p.waitForTimeout(400);
      h = await p.evaluate(() => { const b = document.querySelector('#menu [data-go=skills]'); return b ? b.textContent.replace(/\s+/g, ' ').trim() : null; });
      await p.click('#menu [data-go=skills]').catch(() => {}); await p.waitForTimeout(400);
      s0 = await p.evaluate(() => ({ rows: document.querySelectorAll('#menu .sk').length, yes: [...document.querySelectorAll('#menu .sk.yes')].map(e => e.dataset.skill), areas: [...document.querySelectorAll('#menu .mbox h3')].map(e => e.textContent).join('|'),
        help: (document.querySelector('#menu .mbox .help') || {}).textContent || '', how: ((document.querySelector('#menu .sk[data-skill=loto] .sk-how') || {}).textContent || '') }));
      await p.screenshot({ path: path.join(OUT, 'skills.png'), fullPage: true });
    });
    await step('skills: after a fix on a shift', async () => {
      await p.evaluate(() => {
        const S = PLCF.SKILLS, g = PLCF.game, f = PLCF.PACK.FAULTS.find(x => x.id === 'k4-pe');
        S.fixed(g.save, f, { where: 'Sealer', what: f.title, plant: 'packaging', level: 2, hint: false, clean: true }); g.persist();
      });
      await p.click('#menu .mback').catch(() => {}); await p.waitForTimeout(300);
      await p.click('#menu [data-go=skills]').catch(() => {}); await p.waitForTimeout(400);
      s1 = await p.evaluate(() => ({ yes: [...document.querySelectorAll('#menu .sk.yes')].map(e => e.dataset.skill), sensors: ((document.querySelector('#menu .sk[data-skill=sensors]') || {}).textContent || '').replace(/\s+/g, ' '),
        stored: JSON.stringify(JSON.parse(localStorage.getItem(PLCF.profiles.saveKey())).skills.fix) }));
      await p.evaluate(() => PLCF.menu.close());
    });
    await step('skills: the pause menu', async () => {
      await p.evaluate(() => PLCF.menu.pause()); await p.waitForTimeout(400);
      pz = await p.evaluate(() => { const b = document.querySelector('#menu [data-go=skills]'); return b ? b.textContent.replace(/\s+/g, ' ').trim() : null; });
      await p.click('#menu [data-go=skills]').catch(() => {}); await p.waitForTimeout(300);
      pz = { btn: pz, back: await p.evaluate(() => (document.querySelector('#menu .mback') || {}).dataset ? document.querySelector('#menu .mback').dataset.go : null) };
      await p.evaluate(() => PLCF.menu.close());
    });
    if (!h || !/Your skills ?\d+ of 16 proven/.test(h)) notes.push('home: ' + h);
    if (!s0 || s0.rows !== 16 || s0.areas !== 'Safety|Electrical|Controls|Mechanical and process|The line' || !/of 16 proven/.test(s0.help) || (!s0.yes.includes('loto') && !/How to prove it/.test(s0.how))) notes.push('screen: ' + JSON.stringify(s0));
    if (!s1 || !s1.yes.includes('sensors') || !s1.yes.includes('loto') || !/Fixed on a shift 1 breakdown\. Last: Sealer: dirty sealer infeed eye \(Technician level\)/.test(s1.sensors) || !/"sensors":\{"n":1/.test(s1.stored)) notes.push('after a fix: ' + JSON.stringify(s1));
    if (!pz || !/Your skills/.test(pz.btn || '') || pz.back !== 'pause') notes.push('pause: ' + JSON.stringify(pz));
    const ok = !notes.length && errs.length === e0;
    if (!ok) fails++;
    console.log(`${ok ? 'ok  ' : 'FAIL'}  browser  skills     your skills: 16 in 5 areas on the menu (${s0 ? s0.yes.length : '?'} proven), a fix on a shift proves sensors and lockout/tagout, saved; on the pause menu too${notes.length ? ': ' + notes.join(' | ') : ''}${errs.length > e0 ? '  ERRORS: ' + errs.slice(e0).join(' | ') : ''}`);
  }
  await b.close();
  process.exit(fails ? 1 : 0);
})().catch(e => { console.log('browser: ' + e.message); process.exit(1); });
