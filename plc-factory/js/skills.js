/* PLC Factory - your skills (step 6 Part 7d). Like the skills matrix a plant keeps for its maintenance techs: each skill
 * shows what you have proven, a test you passed or a breakdown you fixed on a shift, and how to prove the ones you
 * haven't yet. One record per player in the save (save.skills), so clearing a job or a new factory keeps it.
 *   save.skills = { v: 1, test: { <skill>: { <key>: { at, what } } }, fix: { <skill>: { n, last: { at, where, what, plant, level, hint } } } }
 * DOM-free: the menu draws it (menu.js, screen 'skills'); shift.js records fixes, main.js scans the tests when it saves. */
(function (root) {
  'use strict';
  const P = root.PLCF = root.PLCF || {};

  // ---------- The skills ----------
  const AREAS = [
    { id: 'safety', name: 'Safety', skills: [
      { id: 'loto', name: 'Lockout/tagout', what: 'Zero energy before your hands go in: OFF, air dumped, your own lock, a try-out.',
        how: 'On a shift, lock out before every repair the call needs (OFF, air dump valve, your lock and tag), press START once to prove nothing moves, then repair.' },
      { id: 'safety', name: 'Safety circuits', what: 'E-stops, guard switches, light curtains, safety relays and their contactors.',
        how: 'In your factory: "Make it safe" and pass a guarded machine\'s safety circuit on the bench. Or fix a safety breakdown on a shift (a welded contactor, a guard switch).' }] },
    { id: 'elec', name: 'Electrical', skills: [
      { id: 'wiring', name: '24 V control wiring', what: 'Field wiring, terminals, fuses, power supplies and I/O cards, found with the meter and the prints.',
        how: 'Wire a control panel in your factory and pass its test. Or fix a 24 V fault on a shift: a loose wire, a blown fuse, a dead card point.' },
      { id: 'sensors', name: 'Sensors and switches', what: 'Photo-eyes, proximity and limit switches: aimed, adjusted and clean.',
        how: 'Fix a sensor breakdown on a shift: an eye knocked out of line, a dirty sensor, a prox out of adjustment.' },
      { id: 'power', name: '480 V power', what: 'Motor circuits: disconnects, fuses and breakers, contactors, overloads, motors and heaters.',
        how: 'Size and wire your 480 V side in your factory and pass its test. Or fix a 480 V fault on a shift: a blown fuse, a burnt contact, an overload set too low.' },
      { id: 'drives', name: 'Variable frequency drives', what: 'PowerFlex drives: their parameters, fault codes, and what makes them trip.',
        how: 'Put a drive in your 480 V side and pass its test. Or fix a drive breakdown on a shift: an accel time too short, a seizing bearing behind F007.' }] },
    { id: 'ctl', name: 'Controls', skills: [
      { id: 'ladder', name: 'Ladder logic', what: 'Reading, fixing and writing rungs: seal-ins, timers, counters, interlocks.',
        how: 'Close a work order on any machine. Or find a bad program edit on a shift.' },
      { id: 'scratch', name: 'Programs from a blank project', what: 'A machine\'s whole program, written by you and commissioned.',
        how: 'In your factory, write a machine\'s own program from a blank project and pass its work order.' },
      { id: 'analog', name: 'Analog signals, instruments and PID', what: '4-20 mA transmitters, scaling, calibration and control loops.',
        how: 'Pass TIC-101\'s job (keep the drink cold) on UCP-1. Or fix an instrument on a shift: a transmitter out of calibration or reading low, a positioner with no air.' },
      { id: 'network', name: 'EtherNet/IP networks', what: 'Switches, addresses, connections and what a lost one does to a machine.',
        how: 'Network your factory and pass its test. Or fix a network breakdown on a shift: a crushed patch cable.' }] },
    { id: 'mech', name: 'Mechanical and process', skills: [
      { id: 'mech', name: 'Machines and mechanisms', what: 'Belts, chutes, grippers, clutches, couplings, nozzles: the moving parts.',
        how: 'Build one of your factory\'s machines from parts and pass its commissioning test. Or fix a mechanical breakdown on a shift.' },
      { id: 'piping', name: 'Pumps, piping and valves', what: 'Pump curves, pipe sizes, valves and their sensors, the sump.',
        how: 'Pipe your factory\'s product and pass its test. Or fix a pump or valve on a shift.' },
      { id: 'air', name: 'Compressed air and pneumatics', what: 'Compressors, receivers, drops and regulators, valve coils and leaks.',
        how: 'Pipe your factory\'s compressed air and pass its test. Or fix an air breakdown on a shift: a burnt valve coil, a leak, a hot compressor.' }] },
    { id: 'line', name: 'The line', skills: [
      { id: 'links', name: 'Line links and handshakes', what: 'READY and DS_READY between machines, on cables or over EtherNet/IP.',
        how: 'Link your factory\'s line and pass its loop check. Or fix a handshake breakdown on a shift: a broken wire, a burnt READY relay.' },
      { id: 'commission', name: 'Commissioning a line', what: 'An acceptance run against its target: availability, performance, quality.',
        how: 'Pass your factory line\'s acceptance run (85% OEE) from the central HMI.' },
      { id: 'shifts', name: 'Running a shift', what: 'Fifteen minutes of calls against the downtime clock, safely.',
        how: 'Finish a maintenance shift with an A or a B.' }] }
  ];
  const ALL = AREAS.flatMap(a => a.skills.map(s => Object.assign({ area: a.id }, s)));
  const byId = id => ALL.find(s => s.id === id) || null;

  // ---------- Which skill a breakdown proves ----------
  // By the end of its id (the cell id first: c1, b3, k5, d1, w1, a1, f10, u1) and how it is fixed. The circuit faults
  // (wiring.js: <cell>-<address>-<cause>), the 480 V ones (power.js: <cell>-pw<n>-<cause>) and the safety ones
  // (safety.js: <cell>-sf-<cause>) by their pattern.
  const SUF = {
    guard: 'safety', align: 'safety', chA: 'safety',
    stopwire: 'wiring', fuse: 'wiring', card: 'wiring', psu: 'wiring', short: 'wiring', flicker: 'wiring', f3: 'wiring',
    pe: 'sensors', dirty: 'sensors', headsw: 'sensors', pein: 'sensors', paleye: 'sensors', barsw: 'sensors', hopper: 'sensors', pulse: 'sensors',
    scanner: 'sensors', airsw: 'sensors', speed: 'sensors', clampsw: 'sensors', loopsw: 'sensors', fulleye: 'sensors', confeye: 'sensors',
    heater: 'power', p1trip: 'power', feeder: 'power', fan: 'power',
    accel: 'drives', vfd: 'drives', bearing: 'drives',
    temp: 'analog', range: 'analog', drift: 'analog', tc: 'analog', cell: 'analog', level: 'analog', turb: 'analog', blanket: 'analog',
    reagent: 'analog', ps: 'analog', ttwet: 'analog', tvair: 'analog', ptdrift: 'analog', tare: 'analog',
    jam: 'mech', cup: 'mech', coupling: 'mech', cups: 'mech', chute: 'mech', splice: 'mech', clutch: 'mech', bridge: 'mech', mag: 'mech',
    filter: 'mech', tip: 'mech', enc: 'mech',
    drip: 'piping', sludge: 'piping', airlock: 'piping', valve: 'piping', impeller: 'piping', zso: 'piping',
    air: 'air', sol: 'air', coil: 'air', vac: 'air', stuck: 'air', nozzle: 'air', airleak: 'air', cooler: 'air',
    netcable: 'network', dswire: 'links', hsbreak: 'links', readyburnt: 'links'
  };
  function kindOf(f) {
    if (!f || !f.id) return null;
    if (f.fix && f.fix.program) return 'ladder';
    const id = String(f.id);
    if (/-sf-/.test(id)) return 'safety';
    if (/-pw\d*-/.test(id)) return 'power';
    if (/-[IO]:\d/.test(id)) return 'wiring';
    const head = id.replace(/^[a-z]+\d+-/, '').split('-')[0];
    if (head === 'coupling' && /^u\d+-/.test(id)) return 'piping'; // a PD pump's coupling on UCP-1
    return SUF[head] || 'mech';
  }

  // ---------- The record ----------
  function rec(save) {
    const s = save.skills = save.skills && typeof save.skills === 'object' ? save.skills : {};
    s.v = 1; s.test = s.test && typeof s.test === 'object' ? s.test : {}; s.fix = s.fix && typeof s.fix === 'object' ? s.fix : {};
    return s;
  }
  const has = (s, id) => !!((s.test[id] && Object.keys(s.test[id]).length) || (s.fix[id] && s.fix[id].n > 0));
  const provenIds = save => { const s = rec(save || {}); return ALL.filter(k => has(s, k.id)).map(k => k.id); };
  // A test passed: kept with when it was first seen
  function addTest(s, id, key, what, at) {
    const t = s.test[id] = s.test[id] || {};
    if (!t[key]) { t[key] = { at: at || Date.now(), what }; return true; }
    if (t[key].what !== what) t[key].what = what;
    return false;
  }
  const NAME = t => (P.BOTTLE && P.BOTTLE.NAMES && P.BOTTLE.NAMES[t]) || t;
  const lc = s => (/^[A-Z][A-Z0-9-]/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1)); // TT-101, VB1 and W-304 keep theirs
  const pass = x => !!(x && x.test && x.test.pass);
  // Everything the save shows you passed, into the record (cheap: main.js calls it each time it saves). Returns the
  // skills proven for the first time.
  function scan(save) {
    if (!save || typeof save !== 'object') return [];
    const before = provenIds(save), s = rec(save), f = save.factory, at = Date.now();
    // work orders closed, on any machine in any plant
    let wo = 0; for (const id in save.m || {}) { const d = (save.m[id] && save.m[id].done) || {}; for (const k in d) if (d[k]) wo++; }
    if (wo) { const t = s.test.ladder = s.test.ladder || {}; const n = Math.max(wo, (t.wo && t.wo.n) || 0); t.wo = { at: (t.wo && t.wo.at) || at, n, what: `${n} work order${n === 1 ? '' : 's'} closed` }; }
    const u1 = save.m && save.m.u1 && save.m.u1.done;
    if (u1 && u1['WO-U2']) addTest(s, 'analog', 'tic', 'TIC-101 keeps the drink cold (UCP-1\'s PID loop, WO-7811)', at);
    if (u1 && u1['own-utilities']) addTest(s, 'scratch', 'prog:u1', 'UCP-1\'s own program', at);
    if (f && typeof f === 'object') {
      for (const t in f.tests || {}) if (f.tests[t] && f.tests[t].pass) addTest(s, 'mech', 'build:' + t, `Built the ${lc(NAME(t))} from parts and passed its commissioning test`, f.tests[t].at);
      const pp = f.pipes || {};
      if (pass(pp.product)) addTest(s, 'piping', 'pipe', 'Your product piping passed its test', pp.product.test.at);
      if (pass(pp.sump)) addTest(s, 'piping', 'sump', 'Your floor sump passed its test', pp.sump.test.at);
      if (pass(pp.air)) addTest(s, 'air', 'air', 'Your compressed air passed its test', pp.air.test.at);
      for (const t in f.panels || {}) if (pass(f.panels[t])) addTest(s, 'wiring', 'panel:' + t, `The ${t === 'utility' ? 'UCP-1 utilities panel' : lc(NAME(t)) + '\'s control panel'}: wired and passed its test`, f.panels[t].test.at);
      if (pass(f.power)) {
        addTest(s, 'power', 'power', 'Your 480 V side passed its test', f.power.test.at);
        const br = (f.power.installed && f.power.installed.br) || {}, nv = Object.keys(br).filter(k => br[k] && br[k].st === 'vfd').length;
        if (nv) addTest(s, 'drives', 'vfd', `${nv} drive${nv > 1 ? 's' : ''} set up in your 480 V side and run in its test`, f.power.test.at);
      }
      for (const t in f.safety || {}) if (pass(f.safety[t])) addTest(s, 'safety', 'safe:' + t, `The ${lc(NAME(t))}'s safety circuit validated on the bench`, f.safety[t].test.at);
      if (pass(f.net)) addTest(s, 'network', 'net', 'Your network passed its four-step test', f.net.test.at);
      if (pass(f.link)) addTest(s, 'links', 'link', 'Your line links passed their loop check', f.link.test.at);
      for (const t in f.progs || {}) if (f.progs[t] && f.progs[t].prog) addTest(s, 'scratch', 'prog:' + t, `The ${lc(NAME(t))}'s own program, from a blank project`, f.progs[t].at);
      if (f.accept && f.accept.pass) addTest(s, 'commission', 'accept', `Your line passed its acceptance run (OEE ${Math.round((f.accept.oee || 0) * 100)}%)`, f.accept.at);
    }
    const car = save.career;
    if (car && car.good > 0) { const t = s.test.shifts = s.test.shifts || {}; t.career = { at: (t.career && t.career.at) || at, what: `${car.good} good shift${car.good === 1 ? '' : 's'} (A or B) of ${car.shifts}, best score ${car.best}` }; }
    return provenIds(save).filter(id => !before.includes(id));
  }
  // A shift call closed: its breakdown's skill, and lockout/tagout when it was done locked out with a try-out and no
  // live work. info: { where, what, plant, level, hint, clean }. Returns the skills proven for the first time.
  function fixed(save, f, info) {
    if (!save || !f) return [];
    const before = provenIds(save), s = rec(save), k = kindOf(f), o = info || {}, at = Date.now();
    const add = id => { const x = s.fix[id] = s.fix[id] || { n: 0 }; x.n++; x.last = { at, where: o.where || '', what: o.what || f.title || '', plant: o.plant || '', level: o.level || 0, hint: !!o.hint }; };
    if (k) add(k);
    if (o.clean) add('loto');
    return provenIds(save).filter(id => !before.includes(id));
  }

  // ---------- What the page shows ----------
  const LEVELS = ['', 'Apprentice', 'Technician', 'Controls engineer'];
  function view(save) {
    const s = rec(save || {});
    const areas = AREAS.map(a => ({ id: a.id, name: a.name, skills: a.skills.map(k => {
      const tests = Object.values(s.test[k.id] || {}).sort((x, y) => (x.at || 0) - (y.at || 0)).map(t => t.what);
      const fx = s.fix[k.id] && s.fix[k.id].n > 0 ? s.fix[k.id] : null;
      return { id: k.id, name: k.name, what: k.what, how: k.how, proven: tests.length > 0 || !!fx, tests, fixes: fx ? fx.n : 0, last: fx ? fx.last : null };
    }) }));
    const n = areas.reduce((c, a) => c + a.skills.filter(k => k.proven).length, 0);
    return { areas, proven: n, total: ALL.length };
  }
  const lastText = l => {
    if (!l) return '';
    const how = [l.level && LEVELS[l.level] ? `${LEVELS[l.level]} level` : '', l.hint ? 'with a hint' : ''].filter(Boolean).join(', ');
    return `${l.where ? l.where + ': ' : ''}${lc(l.what || '')}${how ? ` (${how})` : ''}`;
  };

  const SKILLS = { AREAS, ALL, SUF, byId, kindOf, scan, fixed, view, provenIds, lastText, LEVELS };
  P.SKILLS = SKILLS;
  if (typeof module !== 'undefined' && module.exports) module.exports = { SKILLS };
})(typeof window !== 'undefined' ? window : globalThis);
