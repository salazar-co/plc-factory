/* PLC Factory - step 6, Part 4d: your safety circuits. DOM-free (the game and the Node tests both load it).
 * Each machine of your line has a safety circuit (safety.js runs it): the E-stop ES1 on two channels, the blue reset
 * RS1, a Guardmaster safety relay SR1, two safety contactors KS1 and KS2 on the motor bus, and on the capper, the case
 * packer and the palletizer a guard door with its interlock switch GS1. Until yours is in service a machine has its
 * maker's. You choose the parts and land the wiring; the test validates it on the bench the way a start-up engineer
 * does (every stop device, the reset, a crushed cable, a short between the channels, a welded contactor).
 * Saved per machine type: save.factory.safety[type] = { draft, installed, at, test }.
 * Exposes PLCF.SAFE: the catalog, GUARDED, HAZ, ROWS, normSys, empty, keyOf, makers, cfgOf, rowsFor, checks, pl,
 * complete, commission, bom, the save helpers, row, attach.
 */
(function (root) {
  'use strict';
  const P = root.PLCF || (root.PLCF = {});
  const BT = () => P.BOTTLE, SF = () => P.safety;
  const money = v => '$' + Math.round(v).toLocaleString('en-US');
  const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
  const clone = o => JSON.parse(JSON.stringify(o));

  // ---------- The machines ----------
  // In your factory these have a guard door (opened to clear a jam), the others bolted covers (the filler-capper monoblock,
  // step 6 Part 6d, has one over its capping chuck, like the capper)
  const GUARDED = ['capper', 'casepacker', 'palletizer', 'fillcap'];
  const isGuarded = t => GUARDED.includes(t);
  // The machine makers' risk assessments (ISO 12100, PLr by the ISO 13849-1 risk graph): given, not yours to do
  const DOOR = {
    capper: 'The capping chucks spin at hand height. The guard door opens to clear a jammed cap.',
    casepacker: 'The robot head comes down into the case. The guard door opens to clear a fallen bottle.',
    palletizer: 'The layer pusher and the pallet hoist can reach a whole body. The gate by the pallet stand opens to square a case.',
    fillcap: 'The capping chuck spins at hand height, next to the fill valve. The guard door over both heads opens to clear a jammed cap or a fallen bottle.'
  };
  const COVER = {
    unscrambler: 'The sorting disc is under bolted covers: nobody reaches in while it runs.',
    rinser: 'The gripper drum is under bolted covers.',
    filler: 'The fill valves are behind bolted covers; product changes are done locked out.',
    blabeler: 'The label drum is behind a bolted cover.'
  };
  function hazards(t) {
    const out = [{ id: 'estop', dev: 'ES1', what: 'Anyone at the machine can stop it at once: the E-stop (ISO 13850), a back-up to the guards, not a replacement.', plr: 'd' }];
    if (isGuarded(t)) out.push({ id: 'guard', dev: 'GS1', what: DOOR[t], plr: 'd' });
    else out.push({ id: 'cover', dev: null, what: COVER[t] || 'Bolted covers: no access while it runs.', plr: null });
    return out;
  }

  // ---------- Parts ----------
  const RELAYS = {
    si: { name: 'Guardmaster GSR SI safety relay', cat: '440R-S12R2', inputs: 1, price: 210,
      text: 'One dual-channel input (S12, S22) fed from its pulse test outputs S11 and S21, a monitored reset on S34, two safety outputs (13-14, 23-24) and the auxiliary output Y32.' },
    di: { name: 'Guardmaster GSR DI safety relay', cat: '440R-D22R2', inputs: 2, price: 290,
      text: 'Two dual-channel inputs (S12/S22 and S32/S42) and a logic switch: IN1 AND IN2, or IN1 OR IN2. The rest as the GSR SI.' }
  };
  const ESTOPS = {
    dual: { name: 'E-stop 800FM-MT44 with two NC contact blocks', short: 'Two NC contact blocks', price: 95,
      text: 'Two positive-opening NC blocks (11-12 and 21-22): two channels, each from its own pulse test output.' },
    single: { name: 'E-stop 800FM-MT44 with one NC contact block', short: 'One NC contact block (S12 jumpered to S22)', price: 80,
      text: 'One NC block on channel 1, and S12 jumpered to S22 at the relay. Cheaper and quicker to wire.' }
  };
  const GSWS = {
    '440K': { name: '440K-T11 tongue interlock switch', short: '440K tongue switch', price: 140, ok: true, ossd: false,
      text: 'Two NC contacts, positive opening. A coded tongue on the door slides into the head; any other shape will not close it.' },
    '440N': { name: '440N-Z SensaGuard non-contact switch', short: '440N SensaGuard', price: 260, ok: true, ossd: true,
      text: 'An RFID-coded actuator on the door, two OSSD outputs that test themselves. Nothing to wear or knock out of line.' },
    '802T': { name: '802T limit switch with a roller lever', short: '802T limit switch', price: 75, ok: false, ossd: false,
      text: 'A general purpose limit switch: one NO and one NC contact, a roller lever that any door, a zip tie or a strip of tape can hold down.' }
  };
  const KSTS = {
    '100S': { name: '100S-C09 safety contactor with mirror contacts', short: '100S-C09 safety contactors', price: 150, ok: true,
      text: 'Its NC auxiliary 21-22 is a mirror contact (IEC 60947-4-1 Annex F): it never closes while a main pole is welded.' },
    '100C': { name: '100-C09 contactor with a 100-F auxiliary NC block', short: '100-C09 contactors', price: 95, ok: false,
      text: 'A standard contactor with a clip-on auxiliary block. The NC auxiliary follows the coil, not the main poles.' }
  };
  const RS1_PRICE = 70, WIRING_PRICE = 60, GS_CABLE = 25;
  // The wiring, row by row: [key, label, options [value, text], shown(sys, type)]
  const ROWS = [
    ['es2', 'ES1 channel 2 (contact 21-22) is fed from', [['S21', 'S21, its own pulse test output'], ['S11', 'S11, the same as channel 1']], s => s.es === 'dual'],
    ['in2a', 'GS1 channel 1 goes to', [['S32', 'S32 (input 2, channel 1)'], ['S12', 'S12 (input 1, with the E-stop)'], ['S11', 'S11']], (s, t) => isGuarded(t)],
    ['in2b', 'GS1 channel 2 goes to', [['S42', 'S42 (input 2, channel 2)'], ['S22', 'S22 (input 1, with the E-stop)'], ['S21', 'S21']], (s, t) => isGuarded(t)],
    ['mirror', 'KS1 and KS2 mirror contacts (21-22)', [['yes', 'In series with RESET into S34'], ['no', 'Not wired']], () => true],
    ['ks', 'KS1 and KS2 coils are fed from', [['14/24', 'Safety outputs 14 and 24'], ['Y32', 'Y32']], () => true],
    ['aux', 'PLC input I:0/15 SAFETY_OK is wired from', [['Y32', 'Y32 (auxiliary output)'], ['S12', 'S12']], () => true],
    ['logic', 'Logic switch: inputs', [['AND', 'IN1 AND IN2'], ['OR', 'IN1 OR IN2']], s => s.relay === 'di'],
    ['reset', 'Reset switch', [['MM', 'Monitored manual (MM)'], ['AM', 'Automatic / manual (AM)']], () => true]
  ];
  const ROW_TODO = { es2: 'choose what feeds ES1\'s channel 2', in2a: 'land GS1\'s channel 1', in2b: 'land GS1\'s channel 2', mirror: 'decide on the KS1 and KS2 mirror contacts',
    ks: 'choose what feeds the KS1 and KS2 coils', aux: 'choose where SAFETY_OK (I:0/15) comes from', logic: 'set the logic switch', reset: 'set the reset switch' };
  // the OSSD switch's channels are its two outputs
  const rowLabel = (r, s) => s && s.gst === '440N' && r[0] === 'in2a' ? 'GS1 OSSD1 (black) goes to' : s && s.gst === '440N' && r[0] === 'in2b' ? 'GS1 OSSD2 (white) goes to' : r[1];
  const rowsFor = (s, t) => ROWS.filter(r => r[3](s || {}, t));

  // ---------- The saved circuit ----------
  //   { v: 1, relay: 'si' | 'di', es: 'dual' | 'single', es2, gst, kst, in2a, in2b, mirror, ks, aux, logic, reset } (null: not chosen)
  const pick = (v, ok) => (ok.includes(v) ? v : null);
  function normSys(s, t) {
    s = s && typeof s === 'object' ? s : {};
    const o = { v: 1, relay: pick(s.relay, Object.keys(RELAYS)), es: pick(s.es, Object.keys(ESTOPS)), kst: pick(s.kst, Object.keys(KSTS)) };
    if (isGuarded(t)) o.gst = pick(s.gst, Object.keys(GSWS));
    for (const r of ROWS) if (r[3](o, t)) o[r[0]] = pick(s[r[0]], r[2].map(x => x[0]));
    return o;
  }
  const keyOf = s => JSON.stringify(s);
  const empty = t => normSys({}, t);
  // The machine maker's drawing (what the machine came with)
  function makers(t) {
    const g = isGuarded(t);
    return normSys({ relay: g ? 'di' : 'si', es: 'dual', es2: 'S21', gst: g ? '440K' : null, kst: '100S', in2a: 'S32', in2b: 'S42', mirror: 'yes', ks: '14/24', aux: 'Y32', logic: 'AND', reset: 'MM' }, t);
  }
  // Every part chosen and every wire landed
  const missing = (s, t) => ['relay', 'es', 'kst'].concat(isGuarded(t) ? ['gst'] : []).concat(rowsFor(s, t).map(r => r[0])).filter(k => s[k] == null);
  const complete = (s, t) => !missing(s, t).length;
  // For safety.js (m.sfCfg)
  function cfgOf(s, t) {
    const D = SF() ? SF().GOOD.gsr : {};
    const c = Object.assign({}, D, { relay: s.relay, es: s.es, es2: s.es2 || 'S21', kst: s.kst, mirror: s.mirror, ks: s.ks, aux: s.aux, logic: s.logic || 'AND', reset: s.reset });
    if (isGuarded(t)) Object.assign(c, { gst: s.gst, in2a: s.in2a, in2b: s.in2b });
    return c;
  }

  // ---------- Checks: what the safety engineer looks at on the drawing ----------
  const WHAT = { relay: 'the safety relay SR1', es: 'the E-stop\'s contact blocks', kst: 'KS1 and KS2', gst: 'the guard switch GS1' };
  function checks(t, sys) {
    const s = normSys(sys, t), g = isGuarded(t), out = [], add = (ok, text, part) => out.push({ ok: !!ok, text, part: part || null });
    if (!s.relay) add(false, 'SR1: choose the safety relay', 'relay');
    else if (g && s.relay === 'si') add(false, 'SR1: a GSR SI has one input, and this machine has an E-stop and a guard switch: each needs a dual-channel input of its own. A GSR DI', 'relay');
    else if (!g && s.relay === 'di') add(false, 'SR1: a GSR DI\'s input 2 would have nothing on it, and an open input never makes. A GSR SI is the relay for a machine with only an E-stop', 'relay');
    else add(true, `SR1: ${RELAYS[s.relay].name} (${RELAYS[s.relay].cat}), an input for each device`, 'relay');
    if (!s.es) add(false, 'ES1: choose its contact blocks', 'es');
    else if (s.es === 'single') add(false, 'ES1: one contact block is Category 1 at best (PL c): one welded contact or crushed cable, and the E-stop is gone. The risk assessment asks for PL d: two blocks, two channels', 'es');
    else add(true, 'ES1: two positive-opening NC contact blocks, two channels', 'es');
    if (g) {
      if (!s.gst) add(false, 'GS1: choose the guard switch', 'gs');
      else if (!GSWS[s.gst].ok) add(false, 'GS1: an 802T is a general purpose limit switch, not an interlock: not coded, and a zip tie or a strip of tape holds it made. ISO 14119 asks for a coded interlock switch: a 440K or a 440N', 'gs');
      else add(true, `GS1: ${GSWS[s.gst].name}, coded so it is hard to cheat (ISO 14119)`, 'gs');
    }
    if (!s.kst) add(false, 'KS1, KS2: choose the contactors', 'ks');
    else if (!KSTS[s.kst].ok) add(false, 'KS1, KS2: a 100-C\'s auxiliary NC block is not a mirror contact: it can close with the main poles welded, so SR1 would never see a welded contactor. 100S safety contactors', 'ks');
    else add(true, 'KS1, KS2: 100S-C09 safety contactors, 9 A (AC-3) against the machine\'s 2.3 A at most, with mirror contacts', 'ks');
    for (const r of rowsFor(s, t)) if (s[r[0]] == null) add(false, `Wiring: ${ROW_TODO[r[0]]}`, 'wire:' + r[0]);
    const p = pl(t, s);
    if (p) add(p.ok, p.text, 'pl');
    return out;
  }
  // The performance level the design reaches (ISO 13849-1, simplified): Category 4 / PL e when every channel is
  // cross-monitored and both contactors are checked; otherwise PL c (the reasons). null while parts are missing.
  function pl(t, sys) {
    const s = normSys(sys, t), g = isGuarded(t);
    if (!s.relay || !s.es || !s.kst || (g && !s.gst)) return null;
    const down = [];
    if (s.es === 'single') down.push('a single-channel E-stop');
    if (s.es === 'dual' && s.es2 === 'S11') down.push('both E-stop channels on one pulse test output (a short between them goes unseen)');
    if (s.kst === '100C' || s.mirror === 'no') down.push('contactors that are not checked by mirror contacts (a welded one goes unseen)');
    if (g && s.gst === '802T') down.push('a guard switch that is easy to cheat');
    if (!down.length) return { ok: true, level: 'e', text: `Performance level: PL e (Category 4): two channels on their own pulse test outputs${g ? ', the guard switch on its own input' : ''}, both contactors checked by their mirror contacts. The risk assessment asks for PL d` };
    return { ok: false, level: 'c', text: `Performance level: PL c at best, with ${list(down)}. The risk assessment asks for PL d` };
  }

  // ---------- The test ----------
  function commission(f, t, sys) {
    sys = normSys(sys, t);
    const C = checks(t, sys), bad = C.filter(c => !c.ok);
    const res = { pass: false, lines: [], checks: C, bench: [], key: testKey(f, t, sys), at: Date.now() };
    res.lines.push({ pass: !bad.length, text: bad.length ? `Checks: ${bad.length} to fix (${list(bad.map(c => c.text.split(':')[0]).filter((x, i, a) => a.indexOf(x) === i).slice(0, 3))})` : 'Checks: safety parts throughout, PL e against the PL d asked for' });
    const miss = missing(sys, t);
    if (miss.length) { res.lines.push({ pass: false, text: `The bench test needs every part chosen and every wire landed (${list(miss.map(k => WHAT[k] || 'the wiring').filter((x, i, a) => a.indexOf(x) === i))}).` }); return res; }
    const v = SF().validatePlan(t, cfgOf(sys, t), isGuarded(t));
    res.bench = v.lines;
    res.lines.push({ pass: v.pass, text: v.pass ? `Validated on the bench: ${v.lines.length} steps, every stop device and every fault it has to find` : `Validation on the bench: stopped at "${(v.lines.find(l => !l.pass) || {}).text || '?'}"` });
    res.pass = !bad.length && v.pass;
    return res;
  }

  // ---------- Parts list ----------
  function bom(t, sys) {
    const s = normSys(sys, t), rows = [];
    if (s.relay) rows.push({ tag: 'SR1', name: `${RELAYS[s.relay].name} ${RELAYS[s.relay].cat}`, price: RELAYS[s.relay].price });
    if (s.es) rows.push({ tag: 'ES1', name: ESTOPS[s.es].name, price: ESTOPS[s.es].price });
    rows.push({ tag: 'RS1', name: 'Blue reset pushbutton 800FP-F6, NO contact', price: RS1_PRICE });
    if (s.gst) rows.push({ tag: 'GS1', name: `${GSWS[s.gst].name}, with its cable`, price: GSWS[s.gst].price + GS_CABLE });
    if (s.kst) rows.push({ tag: 'KS1, KS2', name: `2 × ${KSTS[s.kst].name}`, price: 2 * KSTS[s.kst].price });
    if (complete(s, t)) rows.push({ tag: '', name: 'Wire, ferrules and labels for the safety circuit', price: WIRING_PRICE });
    return { rows, total: rows.reduce((a, r) => a + r.price, 0) };
  }

  // ---------- The save (save.factory.safety[type] = { draft, installed, at, test }) ----------
  // `at` = what the circuit was tested on: the machine type and its guard door (fixed in this part).
  const atKey = t => 'v1:' + t + (isGuarded(t) ? ':door' : '');
  function normSave(out) {
    const src = out && out.safety;
    if (!src || typeof src !== 'object') { if (out) delete out.safety; return out; }
    const o = {}, ok = v => v && typeof v === 'object' && !Array.isArray(v);
    for (const t of (BT() ? BT().KINDS : [])) {
      const s = src[t]; if (!ok(s)) continue;
      const x = {};
      if (ok(s.draft)) x.draft = normSys(s.draft, t);
      if (ok(s.installed)) { x.installed = normSys(s.installed, t); x.at = String(s.at || ''); }
      if (s.test && typeof s.test.key === 'string') x.test = { pass: !!s.test.pass, at: +s.test.at || 0, key: s.test.key };
      if (Object.keys(x).length) o[t] = x;
    }
    if (Object.keys(o).length) out.safety = o; else delete out.safety;
    return out;
  }
  const slot = (f, t) => { f.safety = f.safety || {}; f.safety[t] = f.safety[t] || {}; return f.safety[t]; };
  const has = (f, t) => !!(f && f.safety && f.safety[t]);
  const draft = (f, t) => (has(f, t) && f.safety[t].draft ? normSys(f.safety[t].draft, t) : empty(t));
  const hasDraft = (f, t) => has(f, t) && !!f.safety[t].draft;
  function setDraft(f, t, sys) { slot(f, t).draft = normSys(sys, t); }
  function clearDraft(f, t) { if (has(f, t)) { delete f.safety[t].draft; delete f.safety[t].test; if (!f.safety[t].installed) delete f.safety[t]; } }
  const installed = (f, t) => has(f, t) && !!f.safety[t].installed;
  const testKey = (f, t, sys) => keyOf(normSys(sys, t)) + '|' + atKey(t);
  function testOf(f, t) { const x = has(f, t) && f.safety[t].test; return x && x.key === testKey(f, t, draft(f, t)) ? x : null; }
  function saveTest(f, t, r) { slot(f, t).test = { pass: !!r.pass, at: r.at || Date.now(), key: r.key }; }
  const inService = (f, t) => installed(f, t) && f.safety[t].at === atKey(t);
  const sameAsDraft = (f, t) => installed(f, t) && keyOf(normSys(f.safety[t].installed, t)) === keyOf(draft(f, t));
  function install(f, t) {
    const x = testOf(f, t); if (!x || !x.pass) return 'Test it first: only a safety circuit that passed its validation can go in service.';
    const s = slot(f, t); s.installed = clone(draft(f, t)); s.at = atKey(t); return null;
  }
  function uninstall(f, t) { if (has(f, t)) { delete f.safety[t].installed; delete f.safety[t].at; } }
  // The HUD row
  function row(f) {
    if (!f || !f.layout || !BT()) return null;
    const F = P.FACTORY, T = F ? F.lineTypes(f) : BT().TYPES, mine = T.filter(t => inService(f, t)).length, plans = T.filter(t => hasDraft(f, t) && !installed(f, t)).length;
    if (mine === T.length) return ['Safety circuits', `All ${F ? F.nWord(T.length) : T.length} yours, validated`];
    if (mine) return ['Safety circuits', `${mine} of ${T.length} yours, the rest the machine makers'`];
    return ['Safety circuits', plans ? `The machine makers' (${plans} of yours planned)` : 'The machine makers\'', 'warm'];
  }
  // A machine with a guard door: the door opens and closes in the hall (E / Use), closed to start with
  function doorOn(m) {
    const s = m.sim; if (!s || s.toggleGuard) return;
    s.guard = true;
    s.toggleGuard = () => {
      s.guard = !s.guard;
      if (s.events) s.events.push(s.guard ? 'Guard door closed. Press the blue RESET, then START.' : 'Guard door opened.');
    };
  }
  // On the line's machines (factory.js machines(), after the panels): the guard doors, and your circuits in service
  function attach(M, f) {
    for (const m of M) {
      const t = m.st;
      if (!BT() || !BT().KINDS.includes(t)) continue;
      if (isGuarded(t)) { m.sfGuard = true; doorOn(m); }
      const sys = inService(f, t) ? normSys(f.safety[t].installed, t) : null;
      m.sfCfg = sys ? cfgOf(sys, t) : null; m.sfMine = !!sys;
      m._sfl = null; m._sfnet = null;
    }
    return M;
  }

  const SAFE = { GUARDED, isGuarded, DOOR, COVER, hazards, RELAYS, ESTOPS, GSWS, KSTS, ROWS, rowLabel, rowsFor, money,
    normSys, keyOf, empty, makers, missing, complete, cfgOf, checks, pl, commission, bom,
    normSave, atKey, draft, hasDraft, setDraft, clearDraft, installed, testKey, testOf, saveTest, inService, sameAsDraft, install, uninstall, row, attach };
  P.SAFE = SAFE;
  if (typeof module !== 'undefined' && module.exports) module.exports = { SAFE };
})(typeof window !== 'undefined' ? window : globalThis);
