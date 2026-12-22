/* PLC Factory - step 6, Part 6a: your line links. DOM-free (the game and the Node tests both load it).
 * Each machine tells the one before it that it is ready for product: its READY output (O:0/4) pulls in a relay in its
 * own panel, and a contact of that relay, wired back over a cable on the tray, switches the machine before's own 24 V
 * into its DS_READY input (I:0/7). The contact is dry (potential-free), so neither panel's supply is joined to the
 * other's. Until you link the line the integrator's temporary cables do this; "Link it" is yours: for each link the
 * contact on the relay (by the numbers on its label: 11 common, 12 normally closed, 14 normally open; 21, 22 and 24 the
 * second pole) and the cable (2 cores, or 4 with a spare pair). The test is a loop check, the way a start-up tech
 * proves an interlock: READY forced on and off, the next machine in PROG, locked out, the cable unplugged.
 * In service the machine before reads your link: the relay's coil, your contact, your cable (pulled out in play).
 * Exposes PLCF.LINK: the catalog (PAIRS, CABLES, PRICE), closes, kindOf, ctxOf, the plan helpers (empty, normSys,
 * suggest, keyOf), checks, loop, commission, bom, the save helpers (save.factory.link), row, attach, and the runtime
 * (cablesOf, cableName, pulled, pull, state, readout).
 */
(function (root) {
  'use strict';
  const P = root.PLCF || (root.PLCF = {});
  const FAC = () => P.FACTORY, BT = () => P.BOTTLE, MK = () => P.MK, WR = () => P.wiring;
  const money = v => '$' + Math.round(v).toLocaleString('en-US');
  const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
  const clone = o => JSON.parse(JSON.stringify(o));
  const lc = s => s.charAt(0).toLowerCase() + s.slice(1);

  // ---------- The catalog ----------
  // The READY relay: a plug-in relay with two changeover contacts (DPDT) and a 24 V DC coil. Its label numbers the
  // contacts the EN 50005 way: the first digit is the pole, the second 1 for the common, 2 for normally closed (NC),
  // 4 for normally open (NO). A pair from two poles is left out: nothing joins them.
  const PAIRS = ['11-14', '11-12', '12-14', '21-24', '21-22', '22-24'];
  // 18 AWG multi-core control cable, type TC-ER, on the cable tray (rough US prices per metre, for interest only)
  const CABLES = {
    c2: { name: '2-core 18 AWG TC-ER control cable', short: '2 cores', cores: 2, perM: 1.6 },
    c4: { name: '4-core 18 AWG TC-ER control cable', short: '4 cores (2 spare)', cores: 4, perM: 2.4 }
  };
  const CABLE_IDS = Object.keys(CABLES);
  const CORES = ['black', 'white', 'red', 'green'];
  const SLACK = 6;   // metres a cable adds to the floor distance: up to the tray, along it, down, a loop at each end
  const PRICE = { term: 2.1, gland: 9, ferrule: 0.4, marker: 1.5 };
  const IN = 'I:0/7', OUT = 'O:0/4';

  // Is the contact between the two terminals of a pair closed? Common (x1) to NO (x4) while the coil is pulled in,
  // common to NC (x2) while it is not; NC to NO never (they meet only through the common).
  function kindOf(pair) {
    const m = /^([12])([124])-([12])([124])$/.exec(pair || '');
    if (!m || m[1] !== m[3] || m[2] === m[4]) return null;
    const s = [m[2], m[4]].sort().join('');
    return s === '14' ? 'no' : s === '12' ? 'nc' : 'never';
  }
  function closes(pair, coil) { const k = kindOf(pair); return k === 'no' ? !!coil : k === 'nc' ? !coil : false; }

  // ---------- The line: who tells whom ----------
  const nameOf = t => (BT() && BT().NAMES[t]) || t;
  const the = t => 'the ' + lc(nameOf(t));
  // the I/O list a machine of the line has: your build's, else the stand-in's
  function ioOf(f, t) {
    const b = f && f.installed && f.installed[t];
    if (b && MK() && MK().ioFor) { try { return MK().ioFor(b); } catch (e) { /* fall back to the stand-in */ } }
    return BT() ? BT().ioFor(t) : {};
  }
  // a device of a machine's panel by its point: wiring.js names it the way the prints and the meter do
  function devOf(f, t, i, addr) {
    const W = WR(); if (!W || !W.devices) return null;
    const D = W.devices({ id: 'f' + (i + 1), io: ioOf(f, t), loads: BT() && BT().LOADS ? BT().LOADS(t) : [] });
    const d = D.I.concat(D.O).find(x => x.addr === addr);
    return d ? { dev: d.dev, term: d.term, line: d.line, tag: d.tag } : null;
  }
  // Every link of the line, from the infeed: link k runs from machine k+1's READY relay back to machine k's DS_READY
  function ctxOf(f) {
    const F = FAC(), B = BT(); if (!F || !B || !f || !f.layout) return null;
    const v = F.validate(f, f.layout); if (!v.ok || !v.plan) return null;
    const mach = [];
    v.cat.forEach((c, i) => {
      const q = f.layout.m[i]; if (!q) return;
      const [x, z] = F.toW(q, 4.35, 1.5);
      mach.push({ t: c.type, i, name: c.name, x, z });
    });
    const links = [];
    for (let i = 0; i + 1 < mach.length; i++) {
      const u = mach[i], d = mach[i + 1];
      const inD = devOf(f, u.t, u.i, IN), outD = devOf(f, d.t, d.i, OUT);
      if (!inD || !outD) continue; // a machine with no handshake there
      links.push({ k: i + 1, id: 'W-30' + (i + 1), t: u.t, u, d, len: Math.ceil(Math.abs(u.x - d.x) + Math.abs(u.z - d.z) + SLACK), inD, outD });
    }
    const key = links.map(l => `${l.t}<${l.d.t}@${l.len}`).join(';');
    return { f, v, mach, links, key };
  }
  const linkOf = (ctx, t) => (ctx ? ctx.links.find(l => l.t === t) : null) || null;

  // ---------- The saved plan: { v: 1, links: { [type]: { c, cable } } }, keyed by the machine the link tells ----------
  const empty = () => ({ v: 1, links: {} });
  function normSys(s) {
    const o = empty(), L = s && s.links && typeof s.links === 'object' && !Array.isArray(s.links) ? s.links : {};
    for (const t of Object.keys(L).sort()) {
      if (!/^[a-z][a-z0-9]*$/.test(t)) continue;
      const x = L[t] || {}, e = {};
      if (PAIRS.includes(x.c)) e.c = x.c;
      if (CABLES[x.cable]) e.cable = x.cable;
      if (Object.keys(e).length) o.links[t] = e;
    }
    return o;
  }
  const keyOf = s => JSON.stringify(normSys(s));
  // "Set it up for me" (Apprentice): the normally open contact 11-14 and a cable with a spare pair on every link
  function suggest(f) { const c = ctxOf(f), o = empty(); if (c) for (const l of c.links) o.links[l.t] = { c: '11-14', cable: 'c4' }; return o; }

  // ---------- Checks: every link needs its contact and its cable ----------
  function checks(f, sys, ctx) {
    const c = ctx || ctxOf(f), S = normSys(sys), all = [], link = {};
    if (!c) return { all, link };
    for (const l of c.links) {
      const x = S.links[l.t] || {}, rows = [];
      rows.push({ id: 'c', ok: !!x.c, text: x.c ? `It lands on ${l.outD.dev} ${x.c} in ${the(l.d.t)}'s panel` : `Pick the contact on ${the(l.d.t)}'s READY relay ${l.outD.dev}` });
      rows.push({ id: 'cable', ok: !!x.cable, text: x.cable ? `${l.len} m of ${CABLES[x.cable].name} on the tray` : `Pick the cable for ${l.id} (${l.len} m on the tray)` });
      link[l.t] = rows;
      for (const r of rows) all.push(Object.assign({ t: l.t, id2: l.id }, r));
    }
    return { all, link };
  }

  // ---------- The test: a loop check of every link ----------
  // With the line stopped and both machines powered, each step sets the next machine one way and reads the machine
  // before's DS_READY: what its input LED and its tag show.
  function loopOf(l, x) {
    const U = the(l.u.t), D = the(l.d.t), cr = l.outD.dev, k = kindOf(x.c), steps = [];
    const why = {
      on: () => k === 'nc' ? `${x.c} is ${cr}'s normally closed contact: it opens when the coil pulls in, so the signal reads backwards. The normally open one is ${x.c[0]}1-${x.c[0]}4.`
        : `${x.c} never closes: ${x.c[0]}2 and ${x.c[0]}4 only meet through ${x.c[0]}1, the common. Land the cores on ${x.c[0]}1-${x.c[0]}4.`,
      off: () => `With READY off, ${U} reads ready: it would push bottles into a stopped ${lc(nameOf(l.d.t))}.`,
      prog: () => `In PROG ${D}'s outputs are off, and ${U} still reads ready: it would feed a machine that is not running.`,
      loto: () => `${cap(D)} is dead, and ${U} reads it as ready: on the normally closed contact a machine with no power says yes.`,
      plug: () => `With ${l.id} unplugged ${U} still reads ready.`
    };
    const st = (id, text, coil, plugged, want) => {
      const got = !!plugged && closes(x.c, coil), ok = got === want;
      steps.push({ id, want, got, ok, text: `${text}: DS_READY ${got ? 'ON' : 'OFF'}${ok ? '' : ` (it should be ${want ? 'ON' : 'OFF'})`}. ${ok ? GOOD[id](l) : why[id]()}` });
    };
    for (const x2 of stepsOf(l)) st(x2.id, x2.text, x2.coil, x2.plugged, x2.want);
    return steps;
  }
  // the five steps of one link's loop check: what you do (the next machine's READY coil, the cable), what DS_READY should read
  function stepsOf(l) {
    const U = the(l.u.t), D = the(l.d.t);
    return [
      { id: 'on', text: `1. READY forced on at ${D}'s laptop`, coil: true, plugged: true, want: true },
      { id: 'off', text: '2. READY forced off', coil: false, plugged: true, want: false },
      { id: 'prog', text: `3. ${cap(D)}'s key switch to PROG (its outputs go off)`, coil: false, plugged: true, want: false },
      { id: 'loto', text: `4. ${cap(D)} locked out`, coil: false, plugged: true, want: false },
      { id: 'plug', text: `5. ${l.id} unplugged at ${U}'s terminals`, coil: true, plugged: false, want: false }
    ];
  }
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const GOOD = {
    on: l => `The contact closed, and ${the(l.u.t)}'s own 24 V came back on the white core.`,
    off: () => 'The contact opened.',
    prog: () => 'Outputs off in PROG, so the relay dropped out.',
    loto: () => 'A machine with no power never says it is ready.',
    plug: l => `A broken wire reads not ready, so ${the(l.u.t)} stops feeding instead of feeding blind.`
  };
  function commission(f, sys, opts) {
    const c = ctxOf(f), S = normSys(sys), at = (opts && opts.at) || Date.now();
    const out = { pass: false, at, key: testKey(f, S), lines: [], links: [] };
    if (!c) { out.lines.push({ pass: false, text: 'Lay out your line first: the links join its machines.' }); return out; }
    if (!c.links.length) { out.lines.push({ pass: false, text: 'Your line has no handshakes to link.' }); return out; }
    const C = checks(f, S, c), miss = c.links.filter(l => C.link[l.t].some(r => !r.ok));
    for (const l of c.links) {
      const x = S.links[l.t] || {}, title = `${l.id}: ${the(l.d.t)} tells ${the(l.u.t)} it is ready`;
      if (miss.includes(l)) { out.links.push({ t: l.t, id: l.id, title, pass: false, steps: [{ id: 'miss', ok: false, text: 'Not checked: ' + C.link[l.t].filter(r => !r.ok).map(r => lc(r.text)).join(', and ') + '.' }] }); continue; }
      const steps = loopOf(l, x);
      out.links.push({ t: l.t, id: l.id, title, pass: steps.every(s => s.ok), steps });
    }
    const bad = out.links.filter(x => !x.pass);
    out.pass = !bad.length;
    out.lines.push(out.pass ? { pass: true, text: `All ${c.links.length} links passed the loop check: each machine before reads ready only while the next one's READY relay is pulled in, and not ready with that machine in PROG, locked out or its cable unplugged.` }
      : { pass: false, text: `${bad.length} of the ${c.links.length} links failed: ${list(bad.map(x => x.id))}. Each one says what it did.` });
    return out;
  }

  // ---------- Bill of materials ----------
  function bom(f, sys) {
    const c = ctxOf(f), S = normSys(sys), rows = [];
    if (c) for (const l of c.links) {
      const x = S.links[l.t]; if (!x || !x.cable) continue;
      const cb = CABLES[x.cable], ends = 2 * cb.cores;
      rows.push({ tag: l.id, name: `${l.len} m of ${cb.name}`, price: l.len * cb.perM });
      rows.push({ tag: '', name: `${ends} terminals, ${ends} ferrules, 2 cable glands and markers for ${l.id}`, price: ends * (PRICE.term + PRICE.ferrule) + 2 * PRICE.gland + 2 * PRICE.marker });
    }
    return { rows, total: rows.reduce((a, r) => a + r.price, 0) };
  }

  // ---------- The save (save.factory.link = { draft, installed, at, test }) ----------
  function normSave(out) {
    const s = out && out.link;
    if (!s || typeof s !== 'object') { if (out) delete out.link; return out; }
    const o = {}, ok = v => v && typeof v === 'object' && !Array.isArray(v);
    if (ok(s.draft)) o.draft = normSys(s.draft);
    if (ok(s.installed)) { o.installed = normSys(s.installed); o.at = String(s.at || ''); }
    if (s.test && typeof s.test.key === 'string') o.test = { pass: !!s.test.pass, at: +s.test.at || 0, key: s.test.key };
    if (Object.keys(o).length) out.link = o; else delete out.link;
    return out;
  }
  const slot = f => (f.link = f.link || {});
  const draft = f => (f && f.link && f.link.draft ? normSys(f.link.draft) : empty());
  const hasDraft = f => !!(f && f.link && f.link.draft);
  function setDraft(f, sys) { slot(f).draft = normSys(sys); }
  const installed = f => (f && f.link && f.link.installed ? normSys(f.link.installed) : null);
  const testKey = (f, sys) => { const c = ctxOf(f); return keyOf(sys) + '|' + (c ? c.key : ''); };
  function testOf(f) { const x = f && f.link && f.link.test; return x && x.key === testKey(f, draft(f)) ? x : null; }
  function saveTest(f, r) { slot(f).test = { pass: !!r.pass, at: r.at || Date.now(), key: r.key }; }
  // In service while the line is the one it was tested on (a moved machine changes a cable's length: test again)
  const inService = f => { const s = installed(f), c = s && ctxOf(f); return s && c && f.link.at === c.key && c.links.every(l => s.links[l.t] && s.links[l.t].c && s.links[l.t].cable) ? { sys: s, ctx: c } : null; };
  function install(f) {
    const x = testOf(f); if (!x || !x.pass) return 'Test them first: only links that passed the loop check go in service.';
    const c = ctxOf(f); slot(f).installed = clone(draft(f)); f.link.at = c ? c.key : ''; return null;
  }
  function uninstall(f) { if (f && f.link) { delete f.link.installed; delete f.link.at; } }
  let rowMemo = { k: null, v: null };
  function row(f) {
    if (!f || !f.layout) return null;
    const k = JSON.stringify([f.link, f.layout, f.installed]);
    if (rowMemo.k === k) return rowMemo.v;
    let v; const live = inService(f);
    if (live) v = ['Line links', `Yours: ${live.ctx.links.length} handshake cables, ${list(live.ctx.links.map(l => l.id))}`];
    else if (installed(f)) v = ['Line links', 'Yours are out of service: the line changed, so test them again', 'warm'];
    else v = ['Line links', hasDraft(f) ? 'The integrator\'s temporary handshake cables (yours are planned)' : 'The integrator\'s temporary handshake cables', 'warm'];
    rowMemo = { k, v }; return v;
  }

  // ---------- In service ----------
  // Put it on the machines (factory.js machines(), after the network): the machine before reads its DS_READY through
  // your link (packaging.js dsReady asks sim.dsLink first); both ends know their cable (m.hsIn in, m.hsOut out)
  function attach(M, f) {
    const live = inService(f), line = M[0] && M[0].line;
    for (const m of M) { m.hsIn = null; m.hsOut = null; if (m.sim) m.sim.dsLink = null; }
    if (line) line.links = live ? { cut: {} } : null;
    if (!live || !line) return M;
    for (const l of live.ctx.links) {
      const u = M.find(m => m.st === l.t), d = M.find(m => m.st === l.d.t); if (!u || !d || !u.sim || !d.sim) continue;
      const x = live.sys.links[l.t];
      const L = { k: l.k, id: l.id, t: l.t, u: u.id, d: d.id, uName: u.short || nameOf(l.t), dName: d.short || nameOf(l.d.t), c: x.c, cable: x.cable, len: l.len, inD: l.inD, outD: l.outD };
      u.hsIn = L; d.hsOut = L;
      u.sim.dsLink = () => !line.links.cut[l.id] && closes(x.c, !!d.sim.readyOut);
    }
    return M;
  }
  const lineOf = m => (m && m.sim && m.sim.line && m.sim.line.links) || null;
  // the link cables at a machine's panel: the one coming in (its DS_READY), the one going out (its READY relay)
  const cablesOf = m => [m && m.hsIn ? m.hsIn.id : null, m && m.hsOut ? m.hsOut.id : null].filter(Boolean);
  const linkAt = (m, id) => (m && m.hsIn && m.hsIn.id === id ? m.hsIn : m && m.hsOut && m.hsOut.id === id ? m.hsOut : null);
  function cableName(m, id) {
    const L = linkAt(m, id); if (!L) return id;
    return m.hsIn === L ? `${id}, the handshake from the ${lc(L.dName)}` : `${id}, the handshake to the ${lc(L.uName)}`;
  }
  const pulled = (m, id) => { const n = lineOf(m); return !!(n && n.cut[id]); };
  function say(m, text) { if (m && m.sim && m.sim.events) m.sim.events.push(text); }
  // unplug a link cable at this panel's end (or plug it back); either end opens the circuit
  function pull(m, id, out) {
    const n = lineOf(m), L = linkAt(m, id); if (!n || !L) return false;
    if (out) n.cut[id] = true; else delete n.cut[id];
    return true;
  }
  // what the link does right now: the relay's coil, the contact, the cable, what the machine before reads
  function state(M, L) {
    const d = (M || []).find(m => m.id === L.d), u = (M || []).find(m => m.id === L.u), n = lineOf(u || d);
    const coil = !!(d && d.sim && d.sim.readyOut), cut = !!(n && n.cut[L.id]);
    return { coil, cut, closed: !cut && closes(L.c, coil), kind: kindOf(L.c) };
  }
  function readout(m, M) {
    const rows = [];
    if (m && m.hsIn) { const s = state(M, m.hsIn); rows.push(['Handshake in', `${m.hsIn.id} from the ${lc(m.hsIn.dName)}: ${s.cut ? 'unplugged' : s.closed ? 'ready' : 'not ready'}`, s.cut ? 'bad' : '']); }
    if (m && m.hsOut) { const s = state(M, m.hsOut); rows.push(['Handshake out', `${m.hsOut.id} to the ${lc(m.hsOut.uName)}: ${m.hsOut.outD.dev} ${s.coil ? 'pulled in' : 'dropped out'}${s.cut ? ', unplugged' : ''}`, s.cut ? 'bad' : '']); }
    return rows;
  }

  const LINK = { PAIRS, CABLES, CABLE_IDS, CORES, SLACK, PRICE, IN, OUT, money, kindOf, closes, nameOf, ctxOf, linkOf, empty, normSys, keyOf, suggest,
    checks, loopOf, stepsOf, commission, bom, normSave, draft, hasDraft, setDraft, installed, testKey, testOf, saveTest, inService, install, uninstall, row,
    attach, cablesOf, cableName, pulled, pull, state, readout };
  P.LINK = LINK;
  if (typeof module !== 'undefined' && module.exports) module.exports = { LINK };
})(typeof window !== 'undefined' ? window : globalThis);
