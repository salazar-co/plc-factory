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
 * (Part 6b) A link can go over EtherNet/IP instead: the next machine's controller produces <Next>_HS, the machine
 * before's consumes it (the same name and data type both ends; HANDSHAKE = CONNECTION_STATUS first, then Ready). It
 * needs your network in service and your own programs on both machines (the makers' programs read I:0/7, which has
 * nothing on it then). Its loop check runs over your network: the connection, then what the consumer reads with the
 * next machine stopped, in PROG, locked out and its A1 cable out. In play (tick, once a scan) the consumer's
 * controller gets the producer's Ready while the connection runs; the data holds its last value once it is lost.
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
  // (Part 6b) How a link goes: a cable (6a) or over EtherNet/IP. The tag by the line standard <Next>_HS, named after the
  // machine that produces it; its data type: the UDT HANDSHAKE (ConnectionStatus : CONNECTION_STATUS first, then
  // Ready : BOOL) or a plain DINT (bit 0 is Ready, and nothing says whether the data is fresh)
  const VIAS = ['cable', 'net'];
  const HS_NAME = { rinser: 'Rinser_HS', filler: 'Filler_HS', capper: 'Capper_HS', blabeler: 'Labeler_HS', casepacker: 'CasePacker_HS', palletizer: 'Palletizer_HS', fillcap: 'FillerCapper_HS', accum: 'AccumTable_HS', checkw: 'Checkweigher_HS' };
  const HS_TYPES = {
    hs: { name: 'HANDSHAKE', short: 'HANDSHAKE (UDT)', what: 'a UDT: ConnectionStatus (CONNECTION_STATUS) first, then Ready (BOOL)' },
    dint: { name: 'DINT', short: 'DINT', what: 'a plain DINT: bit 0 is Ready, and nothing else' }
  };
  const RPI = 20; // ms: how often the consumed tag updates (its RPI, set in the consumer)
  const isNet = x => !!x && x.via === 'net';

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
    const D = W.devices({ id: FAC() ? FAC().idOf(t) : 'f' + (i + 1), io: ioOf(f, t), loads: BT() && BT().LOADS ? BT().LOADS(t) : [] });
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
      if (x.via === 'net') {
        // (Part 6b) over EtherNet/IP: the data type and the producer's address in the consumer's I/O tree
        e.via = 'net';
        if (HS_TYPES[x.type]) e.type = x.type;
        const ip = P.NET ? P.NET.normIp(x.tree) : String(x.tree == null ? '' : x.tree).trim();
        if (ip) e.tree = ip;
      } else {
        if (PAIRS.includes(x.c)) e.c = x.c;
        if (CABLES[x.cable]) e.cable = x.cable;
      }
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
      const x = S.links[l.t] || {};
      if (isNet(x)) { const rows = netChecks(f, l, x); link[l.t] = rows; for (const r of rows) all.push(Object.assign({ t: l.t, id2: hsName(l) }, r)); continue; }
      const rows = [];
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
  // ---------- (Part 6b) A link over EtherNet/IP ----------
  const hsName = l => HS_NAME[l.d.t] || (cap(l.d.t) + '_HS');
  const builtBy = (f, t) => !!(f && f.installed && f.installed[t]);
  // what it needs: your network in service, both machines yours (their own programs write and read the tag), the data
  // type, and the producer's address in the consumer's I/O tree
  function netChecks(f, l, x) {
    const N = P.NET, rows = [], U = the(l.u.t), D = the(l.d.t), nm = hsName(l);
    const live = !!(N && N.inService(f));
    rows.push({ id: 'net', ok: live, text: live ? 'Over your network in service: both controllers\' A1 ports are on the line switch' : 'Put your network in service first (Network it): the link goes over the line network' });
    const miss = [l.u.t, l.d.t].filter(t => !builtBy(f, t));
    rows.push({ id: 'own', ok: !miss.length, text: !miss.length ? `Both machines are yours, so their own programs can write and read ${nm}`
      : `Over EtherNet/IP ${D}'s program has to write ${nm} and ${U}'s has to read it, and only machines you built get your own programs: build and install ${list(miss.map(the))} in the machine builder first` });
    rows.push({ id: 'type', ok: !!x.type, text: x.type ? `${nm} is a ${HS_TYPES[x.type].name}, produced in ${D} and consumed in ${U} (RPI ${RPI} ms)` : `Pick the data type of ${nm} (the same both ends)` });
    const why = N ? N.ipWhy(x.tree || '') : 'no address yet';
    rows.push({ id: 'tree', ok: !why, text: !why ? `${cap(D)}'s controller is in ${U}'s I/O tree at ${x.tree}` : x.tree ? `${cap(D)}'s address in ${U}'s I/O tree: ${why}` : `Type ${D}'s controller address (its A1 on the line network) in ${U}'s I/O tree` });
    return rows;
  }
  // the five steps over the network: what you do at the next machine, and whether the machine before may feed after it
  function netStepsOf(l, type) {
    const D = the(l.d.t), nm = hsName(l) + (type === 'dint' ? '.0' : '.Ready');
    return [
      { id: 'on', text: `1. ${nm} forced on at ${D}'s laptop, ${D} in RUN`, ready: true, mode: 'run', want: true },
      { id: 'off', text: `2. ${nm} forced off`, ready: false, mode: 'run', want: false },
      { id: 'prog', text: `3. Forced on again, then ${D}'s key switch to PROG`, ready: true, mode: 'prog', want: false },
      { id: 'loto', text: `4. Forced on again, then ${D} locked out`, ready: true, mode: 'dead', want: false },
      { id: 'plug', text: `5. Forced on again, then ${D}'s A1 cable unplugged at NC-1`, ready: true, mode: 'cut', want: false }
    ];
  }
  const GOOD_NET = {
    on: () => 'It may feed.',
    off: () => 'It waits.',
    prog: l => `Ready still reads 1 (in PROG ${the(l.d.t)} keeps sending its last value), but RunMode went 0, so it waits.`,
    loto: l => `The connection timed out after ${Math.round((P.NET ? P.NET.TIMEOUT : 0.1) * 1000)} ms: ConnectionFaulted is 1, and Ready and RunMode hold what ${the(l.d.t)} last sent. ConnectionFaulted says that is stale, so it waits.`,
    plug: () => 'The same as locked out: ConnectionFaulted 1, the rest held, so it waits.'
  };
  // A DINT has no connection status: in PROG, locked out or unplugged the consumer still reads the last value
  function dintWhy(l, id) {
    const U = the(l.u.t), D = the(l.d.t), nm = hsName(l);
    if (id === 'prog') return `In PROG ${D} keeps sending its last value, so ${nm}.0 still reads 1, and a plain DINT has nothing that says ${D} is not running: ${U} would feed a machine that is stopped. The HANDSHAKE type's ConnectionStatus.RunMode goes 0 in PROG.`;
    return `${id === 'loto' ? 'The connection timed out' : 'With the cable out nothing comes'}, and a consumed tag keeps its last value: ${nm}.0 still reads 1. A plain DINT has no ConnectionFaulted bit to say the data is stale. Pick HANDSHAKE: its CONNECTION_STATUS comes first.`;
  }
  // The loop check over your network in service: the connection opens from the consumer's A1 to the address in its I/O
  // tree, then each step reads what the consumer gets: Ready, RunMode and ConnectionFaulted (a DINT: bit 0 only)
  function netLoopOf(f, l, x) {
    const N = P.NET, nm = hsName(l), U = the(l.u.t), D = the(l.d.t), hs = x.type === 'hs', steps = [];
    const c0 = N ? N.consumeOpen(f, l.u.t, l.d.t, x.tree, { tag: nm }) : { ok: false, text: 'no network' };
    if (!c0.ok) return [{ id: 'conn', want: true, got: false, ok: false, read: null, text: `1. ${cap(U)} asks ${x.tree} for ${nm}: ${c0.text}. ${cap(U)} never hears ${D}, so nothing else was checked.` }];
    for (const st of netStepsOf(l, x.type)) {
      const c = st.mode === 'dead' ? N.consumeOpen(f, l.u.t, l.d.t, x.tree, { dead: true }) : st.mode === 'cut' ? N.consumeOpen(f, l.u.t, l.d.t, x.tree, { cut: { [l.d.t + ':a1']: true } }) : c0;
      // once the connection is lost the data (Ready) and RunMode hold what came last: only ConnectionFaulted says so
      const lost = !c.ok, rd = { ready: st.ready, run: lost ? true : st.mode === 'run', faulted: lost };
      const got = hs ? rd.ready && rd.run && !rd.faulted : rd.ready, ok = got === st.want;
      const said = hs ? `Ready ${+rd.ready}, RunMode ${+rd.run}, ConnectionFaulted ${+rd.faulted}` : `${nm}.0 = ${+rd.ready}`;
      steps.push({ id: st.id, want: st.want, got, ok, read: hs ? rd : { ready: rd.ready }, text: `${st.text}: ${U} reads ${said}${ok ? '' : ` (it should ${st.want ? 'be free to feed' : 'wait'})`}. ${ok ? (hs ? GOOD_NET[st.id](l) : st.want ? 'It may feed.' : 'It waits.') : dintWhy(l, st.id)}` });
    }
    return steps;
  }
  function commission(f, sys, opts) {
    const c = ctxOf(f), S = normSys(sys), at = (opts && opts.at) || Date.now();
    const out = { pass: false, at, key: testKey(f, S), lines: [], links: [] };
    if (!c) { out.lines.push({ pass: false, text: 'Lay out your line first: the links join its machines.' }); return out; }
    if (!c.links.length) { out.lines.push({ pass: false, text: 'Your line has no handshakes to link.' }); return out; }
    const C = checks(f, S, c), miss = c.links.filter(l => C.link[l.t].some(r => !r.ok));
    for (const l of c.links) {
      const x = S.links[l.t] || {}, net = isNet(x), id = net ? hsName(l) : l.id;
      const title = net ? `${id}: ${the(l.d.t)} tells ${the(l.u.t)} it is ready over EtherNet/IP` : `${l.id}: ${the(l.d.t)} tells ${the(l.u.t)} it is ready`;
      if (miss.includes(l)) { out.links.push({ t: l.t, id, net, title, pass: false, steps: [{ id: 'miss', ok: false, text: 'Not checked: ' + C.link[l.t].filter(r => !r.ok).map(r => lc(r.text)).join(', and ') + '.' }] }); continue; }
      const steps = net ? netLoopOf(f, l, x) : loopOf(l, x);
      out.links.push({ t: l.t, id, net, type: net ? x.type : null, title, pass: steps.every(s => s.ok), steps });
    }
    const bad = out.links.filter(x => !x.pass), nets = out.links.filter(x => x.net).length;
    out.pass = !bad.length;
    out.lines.push(out.pass ? { pass: true, text: nets ? `All ${c.links.length} links passed the loop check: each machine before may feed only while the next one says it is ready, and waits with that machine in PROG, locked out or its cable unplugged. Over EtherNet/IP that is the connection status: RunMode and ConnectionFaulted.`
      : `All ${c.links.length} links passed the loop check: each machine before reads ready only while the next one's READY relay is pulled in, and not ready with that machine in PROG, locked out or its cable unplugged.` }
      : { pass: false, text: `${bad.length} of the ${c.links.length} links failed: ${list(bad.map(x => x.id))}. Each one says what it did.` });
    return out;
  }

  // ---------- Bill of materials ----------
  function bom(f, sys) {
    const c = ctxOf(f), S = normSys(sys), rows = [];
    if (c) for (const l of c.links) {
      const x = S.links[l.t]; if (!x || isNet(x) || !x.cable) continue; // (Part 6b) over EtherNet/IP: your network's cables carry it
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
  // (Part 6b) a link over EtherNet/IP is tested on your network in service too (its plan and what is on it)
  const hasNet = sys => Object.values(normSys(sys).links).some(isNet);
  const netKey = f => { const N = P.NET, live = N && N.inService(f); return live ? N.keyOf(N.installed(f)) + '@' + live.ctx.key : 'none'; };
  const testKey = (f, sys) => { const c = ctxOf(f); return keyOf(sys) + '|' + (c ? c.key : '') + (hasNet(sys) ? '|' + netKey(f) : ''); };
  const atKey = (f, sys, c) => (c ? c.key : '') + (hasNet(sys) ? '|' + netKey(f) : '');
  const complete = x => !!x && (isNet(x) ? !!(x.type && x.tree) : !!(x.c && x.cable));
  function testOf(f) { const x = f && f.link && f.link.test; return x && x.key === testKey(f, draft(f)) ? x : null; }
  function saveTest(f, r) { slot(f).test = { pass: !!r.pass, at: r.at || Date.now(), key: r.key }; }
  // In service while the line is the one it was tested on (a moved machine changes a cable's length: test again), and for
  // a link over EtherNet/IP your network in service is the one it was tested on
  const inService = f => { const s = installed(f), c = s && ctxOf(f); return s && c && f.link.at === atKey(f, s, c) && c.links.every(l => complete(s.links[l.t])) ? { sys: s, ctx: c } : null; };
  function install(f) {
    const x = testOf(f); if (!x || !x.pass) return 'Test them first: only links that passed the loop check go in service.';
    const c = ctxOf(f), d = draft(f); slot(f).installed = clone(d); f.link.at = atKey(f, d, c); return null;
  }
  function uninstall(f) { if (f && f.link) { delete f.link.installed; delete f.link.at; } }
  let rowMemo = { k: null, v: null };
  function row(f) {
    if (!f || !f.layout) return null;
    const k = JSON.stringify([f.link, f.layout, f.installed, f.net]);
    if (rowMemo.k === k) return rowMemo.v;
    let v; const live = inService(f), s = installed(f);
    if (live) {
      const net = live.ctx.links.filter(l => isNet(live.sys.links[l.t])), cab = live.ctx.links.filter(l => !isNet(live.sys.links[l.t]));
      v = ['Line links', 'Yours: ' + [cab.length ? `${cab.length} handshake cable${cab.length === 1 ? '' : 's'}, ${list(cab.map(l => l.id))}` : '', net.length ? `${net.length} over EtherNet/IP, ${list(net.map(hsName))}` : ''].filter(Boolean).join('; ')];
    }
    else if (s && hasNet(s) && !(P.NET && P.NET.inService(f))) v = ['Line links', 'Yours are out of service: their links over EtherNet/IP need your network in service', 'warm'];
    else if (s) v = ['Line links', hasNet(s) ? 'Yours are out of service: the line or your network changed, so test them again' : 'Yours are out of service: the line changed, so test them again', 'warm'];
    else v = ['Line links', hasDraft(f) ? 'The integrator\'s temporary handshake cables (yours are planned)' : 'The integrator\'s temporary handshake cables', 'warm'];
    rowMemo = { k, v }; return v;
  }

  // ---------- In service ----------
  // Put it on the machines (factory.js machines(), after the network): the machine before reads its DS_READY through
  // your link (packaging.js dsReady asks sim.dsLink first); both ends know their cable (m.hsIn in, m.hsOut out)
  function attach(M, f) {
    const live = inService(f), line = M[0] && M[0].line;
    for (const m of M) { m.hsIn = null; m.hsOut = null; if (m.sim) { m.sim.dsLink = null; m.sim.dsNet = false; } }
    // (Step 6 Part 7c) dmg: a cable with a conductor broken inside its ferrule; burnt: a READY relay whose contact won't close
    if (line) line.links = live ? { cut: {}, dmg: {}, burnt: {} } : null;
    if (!live || !line) return M;
    for (const l of live.ctx.links) {
      const u = M.find(m => m.st === l.t), d = M.find(m => m.st === l.d.t); if (!u || !d || !u.sim || !d.sim) continue;
      const x = live.sys.links[l.t], base = { k: l.k, t: l.t, u: u.id, d: d.id, uName: u.short || nameOf(l.t), dName: d.short || nameOf(l.d.t) };
      if (isNet(x)) {
        // (Part 6b) over EtherNet/IP: the tag in both controllers' I/O lists, nothing on the machine before's I:0/7, and
        // the consumed connection's clock (tick). dsLink is what the consumer's tag says (for the HMI's blocked/starved).
        const name = hsName(l), L = Object.assign(base, { id: name, via: 'net', name, type: x.type, tree: x.tree, rpi: RPI, uIp: u.net ? u.net.a1 : '', dIp: d.net ? d.net.a1 : '', rt: { st: 'run', down: 0, t: 0, code: null, ready: false, run: true } });
        u.hsIn = L; d.hsOut = L;
        u.sim.dsNet = true; u.sim.dsLink = () => L.rt.st === 'run' && L.rt.run && L.rt.ready;
        u.io = Object.assign({}, u.io, hsIo(name, 'cons', lc(nameOf(l.d.t))));
        if (u.io[IN]) u.io[IN] = Object.assign({}, u.io[IN], { unwired: `the ${lc(nameOf(l.d.t))} says it is ready over EtherNet/IP now (${name}), so this terminal has no wire on it. Read ${name}.Ready with its connection status instead.` });
        d.io = Object.assign({}, d.io, hsIo(name, 'prod', lc(nameOf(l.t))));
        continue;
      }
      const L = Object.assign(base, { id: l.id, c: x.c, cable: x.cable, len: l.len, inD: l.inD, outD: l.outD });
      u.hsIn = L; d.hsOut = L;
      u.sim.dsLink = () => !line.links.cut[l.id] && !line.links.dmg[l.id] && closes(x.c, !!d.sim.readyOut) && !(line.links.burnt[l.id] && kindOf(x.c) === 'no');
    }
    return M;
  }
  // (Part 6b) A handshake's tags in a controller's I/O list (the internal id is the tag, as for 5d's drive tags):
  // the producer has Ready to write; the consumer reads Ready and the connection status
  function hsIo(name, dir, other) {
    const o = {}, e = (k, desc) => { o[name + '.' + k] = { tag: name + '.' + k, desc, hs: dir, hsType: 'HANDSHAKE', hsName: name, hsFrom: other }; };
    if (dir === 'prod') e('Ready', `Produced for the ${other} (it consumes ${name}): ON while this machine can take product. Your READY over EtherNet/IP.`);
    else {
      e('Ready', `Consumed from the ${other}: its Ready. It keeps its last value with the ${other} in PROG or the connection lost.`);
      e('ConnectionStatus.RunMode', `Consumed from the ${other}: 1 while its controller is in RUN.`);
      e('ConnectionStatus.ConnectionFaulted', `Consumed from the ${other}: 1 while the connection is lost (the data is stale).`);
    }
    return o;
  }
  // (Part 6b) The handshakes over EtherNet/IP in service on a machine of the line:
  // { cons: { name, type, from, tree } | null, prod: { name, type, to } | null } (from/to: the other machine's type)
  function hsOf(f, t) {
    const out = { cons: null, prod: null }, live = f && f.link ? inService(f) : null; if (!live) return out;
    for (const l of live.ctx.links) {
      const x = live.sys.links[l.t]; if (!isNet(x)) continue;
      if (l.t === t) out.cons = { name: hsName(l), type: x.type, from: l.d.t, tree: x.tree };
      if (l.d.t === t) out.prod = { name: hsName(l), type: x.type, to: l.t };
    }
    return out;
  }
  // (Part 6b) The consumed connections' clocks, once a scan before the controllers scan: while it runs the consumer gets
  // the producer's Ready and RunMode (its key switch); it times out (16#0203) with the producer locked out or either A1
  // cable out, and the data keeps its last value; plugged back, it runs again after the retry.
  function tick(M, dt) {
    const N = P.NET, OUT = N ? N.TIMEOUT : 0.1, RETRY = N ? N.RETRY : 3;
    for (const u of M || []) {
      const L = u.hsIn; if (!L || L.via !== 'net' || !u.plc) continue;
      const d = M.find(m => m.id === L.d), c = L.rt;
      const up = !!(d && d.plc && (!d.loto || d.loto.power) && !(u.net && u.net.cut.a1) && !(d.net && d.net.cut.a1) && u.net && d.net);
      c.t += dt;
      if (!up) {
        c.down += dt;
        if (c.st !== 'lost' && c.down >= OUT) { c.st = 'lost'; c.t = 0; c.code = 0x0203; say(u, `${L.name}: the connection to the ${lc(L.dName)} timed out (16#0203). ${L.name}.ConnectionStatus.ConnectionFaulted is 1; Ready and RunMode keep their last values.`); }
        else if (c.st === 'lost' && c.code === 0x0203 && c.t >= 1) c.code = 0x0204;
      } else {
        c.down = 0;
        if (c.st === 'lost') { c.st = 'wait'; c.t = 0; }
        else if (c.st === 'wait' && c.t >= RETRY) { c.st = 'run'; c.t = 0; c.code = null; say(u, `${L.name} is connected again: the ${lc(L.dName)} is sending.`); }
      }
      // nothing new comes from the moment the producer dies or a cable comes out: the consumer keeps what came last
      if (c.st === 'run' && up) { c.ready = d.plc.produced(L.name); c.run = d.plc.mode === 'RUN'; }
      u.plc.consume(L.name, { ready: c.ready, run: c.run, faulted: c.st !== 'run' });
    }
  }
  const lineOf = m => (m && m.sim && m.sim.line && m.sim.line.links) || null;
  // the link cables at a machine's panel: the one coming in (its DS_READY), the one going out (its READY relay)
  // (Part 6b) only the links that go by cable: one over EtherNet/IP has no cable of its own (its A1 is your network's)
  const cablesOf = m => [m && m.hsIn && m.hsIn.via !== 'net' ? m.hsIn.id : null, m && m.hsOut && m.hsOut.via !== 'net' ? m.hsOut.id : null].filter(Boolean);
  const linkAt = (m, id) => (m && m.hsIn && m.hsIn.via !== 'net' && m.hsIn.id === id ? m.hsIn : m && m.hsOut && m.hsOut.via !== 'net' && m.hsOut.id === id ? m.hsOut : null);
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
    if (L.via === 'net') {
      // (Part 6b) what the producer writes, and what the consumer gets
      const c = L.rt, prod = !!(d && d.plc && d.plc.produced(L.name));
      return { net: true, prod, st: c.st, code: c.code, ready: c.ready, run: c.run, faulted: c.st !== 'run', ok: c.st === 'run' && c.run && c.ready };
    }
    const coil = !!(d && d.sim && d.sim.readyOut), cut = !!(n && n.cut[L.id]), dmg = !!(n && n.dmg && n.dmg[L.id]), burnt = !!(n && n.burnt && n.burnt[L.id]);
    const contact = closes(L.c, coil) && !(burnt && kindOf(L.c) === 'no');
    return { coil, cut, dmg, burnt, contact, closed: !cut && !dmg && contact, kind: kindOf(L.c) };
  }
  function readout(m, M) {
    const rows = [], hx = c => '16#' + c.toString(16).padStart(4, '0');
    // (Part 6b) over EtherNet/IP: what the consumer gets, what the producer sends
    if (m && m.hsIn && m.hsIn.via === 'net') { const s = state(M, m.hsIn); rows.push(['Handshake in', `${m.hsIn.name} from the ${lc(m.hsIn.dName)} over EtherNet/IP: ${s.faulted ? `connection ${s.st === 'wait' ? 'coming back' : 'lost (' + hx(s.code || 0x0203) + ')'}, Ready held at ${+s.ready}` : !s.run ? `Ready ${+s.ready}, RunMode 0 (not in RUN)` : s.ready ? 'ready' : 'not ready'}`, s.faulted ? 'bad' : '']); }
    if (m && m.hsOut && m.hsOut.via === 'net') { const s = state(M, m.hsOut); rows.push(['Handshake out', `${m.hsOut.name}.Ready to the ${lc(m.hsOut.uName)} over EtherNet/IP: ${+s.prod}`, '']); }
    if (m && m.hsIn && m.hsIn.via !== 'net') { const s = state(M, m.hsIn); rows.push(['Handshake in', `${m.hsIn.id} from the ${lc(m.hsIn.dName)}: ${s.cut ? 'unplugged' : s.closed ? 'ready' : 'not ready'}`, s.cut ? 'bad' : '']); }
    if (m && m.hsOut && m.hsOut.via !== 'net') { const s = state(M, m.hsOut); rows.push(['Handshake out', `${m.hsOut.id} to the ${lc(m.hsOut.uName)}: ${m.hsOut.outD.dev} ${s.coil ? 'pulled in' : 'dropped out'}${s.cut ? ', unplugged' : ''}`, s.cut ? 'bad' : '']); }
    return rows;
  }

  // ---------- (Step 6 Part 7c) Breakdowns in your handshake cables, on a shift ----------
  // On cables only (over EtherNet/IP see net.js). Not the unscrambler's: its own handshake wire breakdown covers it.
  const V24 = b => (b ? '24 V (on)' : '0 V (off)');
  function faults(M) {
    const out = [];
    for (const u of M || []) {
      const L = u.hsIn; if (!L || L.via === 'net' || u.st === 'unscrambler') continue;
      const d = M.find(m => m.id === L.d); if (!d) continue;
      const lu = lc(L.uName), ld = lc(L.dName), cr = L.outD ? L.outD.dev : 'the READY relay';
      out.push({ id: `${u.id}-hsbreak`, print: IN, cell: u.id, level: 2, title: `${L.id}: a conductor broken at the ${lu}'s terminals`,
        call: `The ${lu} keeps stopping to wait, but the ${ld} is running and has room.`,
        hint: `DS_READY (${IN}) on the ${lu} is off. Measure both ends of ${L.id}: at the ${ld}, ${cr} is pulled in and its contact is closed; at the ${lu}'s terminals no 24 V arrives. Between them is the cable. Lock out the ${lu} and look at its end.`,
        fix: { part: 'hs:' + L.id, action: 'reterm', alt: ['cable'] }, repairNote: `The broken conductor is cut back, stripped, a new ferrule crimped on and the terminal tightened.`,
        inject(m) { const n = lineOf(m); if (n) n.dmg[L.id] = true; }, repair(m) { const n = lineOf(m); if (n) delete n.dmg[L.id]; } });
      out.push({ id: `${d.id}-readyburnt`, print: OUT, cell: d.id, level: 3, title: `${cr} on the ${ld}: its contact burnt`,
        call: `The ${lu} keeps stopping to wait, but the ${ld} is running and has room.`,
        hint: `The ${ld}'s READY (${OUT}) is on and ${cr}'s coil is pulled in, but its contact stays open: no 24 V comes out on ${L.id}. A burnt or pitted contact. Lock out the ${ld} and change the relay.`,
        fix: { part: 'ready:' + L.id, action: 'relay' }, repairNote: `A new ${cr} in its socket.`,
        inject(m) { const n = lineOf(m); if (n) n.burnt[L.id] = true; }, repair(m) { const n = lineOf(m); if (n) delete n.burnt[L.id]; } });
    }
    return out;
  }
  // The parts to look at (faults.js PARTS): the cable at the machine before, the relay at the next machine
  function parts(m, M) {
    const out = {};
    const Li = m.hsIn && m.hsIn.via !== 'net' ? m.hsIn : null, Lo = m.hsOut && m.hsOut.via !== 'net' ? m.hsOut : null;
    if (Li) out['hs:' + Li.id] = { name: `${Li.id}, the handshake cable from the ${lc(Li.dName)}`, actions: [['reterm', 'Re-terminate it at these terminals'], ['cable', 'Pull in a new cable'], ['relay', `Replace ${Li.outD ? Li.outD.dev : 'the READY relay'} at the ${lc(Li.dName)}`]],
      look: () => { const s = state(M, Li), locked = m.loto && m.loto.lock && m.loto.power === false; return `${Li.id} lands on this panel's DS_READY terminal (${IN}).` + (s.dmg ? (locked ? ' Locked out, you tug each conductor: one comes out of its ferrule, broken off clean where it was crimped.' : ' It looks plugged in and tight from outside. Lock out to open the panel and check the terminations.') : ' Its conductors are tight in their ferrules.'); },
      meter: () => { const s = state(M, Li); return [[`At the ${lc(Li.dName)}: ${Li.outD ? Li.outD.dev : 'READY relay'} coil`, s.coil ? 'pulled in' : 'dropped out'], [`At the ${lc(Li.dName)}: across its contact`, s.contact ? '0 V (closed)' : '24 V (open)'], [`Here: DS_READY (${IN})`, V24(s.closed)]]; } };
    if (Lo) out['ready:' + Lo.id] = { name: `${Lo.outD ? Lo.outD.dev : 'The READY relay'}: this machine's READY to the ${lc(Lo.uName)}`, actions: [['relay', 'Replace the relay'], ['reterm', `Re-terminate ${Lo.id} here`]],
      look: () => { const s = state(M, Lo), locked = m.loto && m.loto.lock && m.loto.power === false; return `Its LED is ${s.coil ? 'on: the coil is pulled in' : 'off'}.` + (s.burnt ? (locked ? ' Locked out, you pull it from its socket: the contact tips are black and pitted.' : s.coil ? ' Through its clear cover the contact tips look dark.' : '') : ''); },
      meter: () => { const s = state(M, Lo); return [[`READY (${OUT}) to its coil`, V24(s.coil)], ['Across its contact', s.contact ? '0 V (closed)' : '24 V (open)']]; } };
    return out;
  }

  const LINK = { PAIRS, CABLES, CABLE_IDS, CORES, SLACK, PRICE, IN, OUT, money, kindOf, closes, nameOf, ctxOf, linkOf, empty, normSys, keyOf, suggest,
    checks, loopOf, stepsOf, commission, bom, normSave, draft, hasDraft, setDraft, installed, testKey, testOf, saveTest, inService, install, uninstall, row,
    attach, cablesOf, cableName, pulled, pull, state, readout, faults, parts,
    VIAS, HS_NAME, HS_TYPES, RPI, isNet, hsName, netChecks, netStepsOf, netLoopOf, hasNet, hsIo, hsOf, tick };
  P.LINK = LINK;
  if (typeof module !== 'undefined' && module.exports) module.exports = { LINK };
})(typeof window !== 'undefined' ? window : globalThis);
