/* PLC Factory - Level 3: the bakery. A bread line: dough mixer, proofer, gas tunnel oven, cooling conveyor,
 * slicer, bagger and tray stacker, each with its own PLC, linked with the same handshakes as the other plants.
 * New skills here: a batch sequence with step bits, a burner management sequence (purge, trial for ignition,
 * flame proving, lockout) and an analog output (MOV) for the burner firing rate.
 * Uses the line engine from packaging.js. DOM-free.
 */
(function (root) {
  'use strict';
  const P = root.PLCF && root.PLCF.PACK ? root.PLCF : Object.assign({}, require('./plc.js'), require('./packaging.js'));
  const PK = P.PACK;
  const { c, cmp, rung, ote, otu, ton, runRung, ready, lights } = PK;
  const otl = (cm, rows, addr, links) => rung(cm, rows, { op: 'OTL', addr, pre: 0 }, links);
  const mov = (cm, rows, addr, val) => rung(cm, rows, { op: 'MOV', addr, pre: val });
  const D = { L: 0.4, GAP: 0.25, FLOUR: 20, WATER: 12.4, PIECE: 1, MIX_S: 6, AMB: 20, IDEAL_S: 3, BAGS: 400, PROOF_LO: 32, PROOF_HI: 40, BAKE_MIN: 190, BURN: 255, COOL: 35 };
  const TYPES = ['mixer', 'proofer', 'oven', 'cooler', 'slicer', 'bagger', 'palletizer'];
  const NAMES = { mixer: 'Dough mixer', proofer: 'Proofer', oven: 'Gas tunnel oven', cooler: 'Cooling conveyor', slicer: 'Bread slicer', bagger: 'Bagger', palletizer: 'Tray stacker' };

  // ---------- I/O maps ----------
  const IO = {
    mixer: { 'I:0/2': { tag: 'PE_OUT', desc: 'Photo-eye at the outfeed, ON while a dough piece blocks it' }, 'I:1.0': { tag: 'WEIGHT', desc: 'Load cells under the mixing bowl, kg' },
      'O:0/1': { tag: 'FLOUR', desc: 'Flour feed valve from the silo' }, 'O:0/2': { tag: 'WATER', desc: 'Water valve' }, 'O:0/3': { tag: 'MIX', desc: 'Mixer motor contactor K2' }, 'O:0/4': { tag: 'DIVIDE', desc: 'Divider: cuts 1 kg dough pieces onto the belt' },
      'B3:0/1': { tag: 'ST_FLOUR', desc: 'Step 1: adding flour' }, 'B3:0/2': { tag: 'ST_WATER', desc: 'Step 2: adding water' }, 'B3:0/3': { tag: 'ST_MIX', desc: 'Step 3: mixing' }, 'B3:0/4': { tag: 'ST_DIVIDE', desc: 'Step 4: dividing the dough onto the belt' } },
    proofer: { 'I:0/2': { tag: 'PE_IN', desc: 'Photo-eye at the proofer entry' }, 'I:1.0': { tag: 'TEMP', desc: 'Proofer air temperature, °C' }, 'O:0/1': { tag: 'HEATER', desc: 'Proofer heater contactor K2' } },
    // The burner is run by the flame safeguard FSG1 (purge, ignition, flame proving, lockout). The PLC only calls for heat.
    oven: { 'I:0/2': { tag: 'BURNER_ON', desc: 'Flame safeguard FSG1 status relay, ON while the main flame is proven' }, 'I:0/3': { tag: 'FSG_ALARM', desc: 'Flame safeguard FSG1 alarm contact, ON when it has locked out' },
      'I:1.0': { tag: 'TEMP', desc: 'Oven temperature, °C' }, 'O:0/1': { tag: 'FAN', desc: 'Combustion air fan contactor K2' }, 'O:0/2': { tag: 'CALL_HEAT', desc: 'Call for heat to the flame safeguard FSG1 (its operating control input)' },
      'O:1.0': { tag: 'FIRE_RATE', desc: 'Burner firing rate to the gas modulating valve, % (FSG1 holds low fire while it lights)' } },
    cooler: { 'I:0/2': { tag: 'PE_EXIT', desc: 'Photo-eye at the cooler exit' }, 'I:1.0': { tag: 'LOAF_TEMP', desc: 'Infrared thermometer at the exit: loaf surface temperature, °C (20 with no loaf)' }, 'O:0/1': { tag: 'FANS', desc: 'Cooling fans contactor K2' } },
    slicer: { 'I:0/2': { tag: 'PE_IN', desc: 'Photo-eye before the blades' }, 'I:0/3': { tag: 'GUARD_OK', desc: 'Guard switch GS1 auxiliary contact (its safety contacts go to SR1), ON when the blade guard is closed' }, 'I:0/4': { tag: 'BLADE_SPEED', desc: 'Speed switch, ON when the blades are at full speed' }, 'O:0/1': { tag: 'BLADE', desc: 'Blade motor contactor K2' } },
    bagger: { 'I:0/2': { tag: 'PE_LOAF', desc: 'Photo-eye at the bagging station, ON when a loaf is in place' }, 'I:0/3': { tag: 'BAG_OPEN', desc: 'Sensor, ON when the bag has blown open' }, 'I:0/4': { tag: 'BAGS_OK', desc: 'Bag magazine sensor, ON while there are bags' },
      'O:0/1': { tag: 'OPEN_BAG', desc: 'Air jet: takes a new bag and blows it open' }, 'O:0/2': { tag: 'PUSH', desc: 'Pusher cylinder: pushes the loaf into the bag' }, 'B3:0/1': { tag: 'BAGGED', desc: 'This loaf is done' } },
    palletizer: Object.assign({}, PK.IO.palletizer, { 'I:0/2': { tag: 'PE_PICK', desc: 'Photo-eye at the pick point, ON when a loaf blocks it' }, 'I:0/3': { tag: 'PLACED', desc: 'Robot signal, ON for a moment when a loaf is placed' }, 'I:0/4': { tag: 'TRAY_PRESENT', desc: 'Photo-eye, ON when an empty or part tray stack is in place' }, 'O:0/2': { tag: 'TRAY_CONV', desc: 'Tray conveyor motor contactor K2' } })
  };
  function ioFor(t) {
    const io = Object.assign({}, PK.base, IO[t]);
    delete io['I:0/5'];
    if (t === 'mixer') io['O:0/4'] = IO.mixer['O:0/4'];
    if (t === 'palletizer') { delete io['I:0/7']; io['I:0/5'] = PK.base['I:0/5']; }
    return io;
  }

  // ---------- Machine behaviour ----------
  const inSec = (s, a, b) => s.line.items.filter(x => x.kind === 'loaf' && x.state === 'belt' && x.x - s.x0 >= a && x.x - s.x0 < b);
  const atX = (s, x, tol) => s.line.items.find(b => b.kind === 'loaf' && b.state === 'belt' && Math.abs(b.x - s.lx(x)) <= tol);
  const loafBad = b => b.dough !== 'good' ? 'dough' : b.proof < 0.9 ? 'under-proofed' : b.over ? 'over-proofed' : b.bake < 1 ? 'under-baked' : b.burnt ? 'burnt' : b.hot ? 'sliced hot' : !b.sliced ? 'not sliced' : b.torn ? 'torn' : !b.bagged ? 'not bagged' : b.squashed ? 'squashed' : null;
  const goodLoaf = b => b.kind === 'loaf' && !loafBad(b);
  const DEFS = {
    mixer: { first: true, air: false,
      init(s) { s.flour = 0; s.water = 0; s.mixT = 0; s.divT = 0; s.overflow = 0; s.batches = 0; s.badBatch = 0; s.gap = D.GAP; s.mixOn = 0; },
      inputs(s, I) { I[2] = s.pe(4.5); },
      analog(s) { return [Math.round((s.flour + s.water + (s.flt.cell ? 3 : 0)) * 10) / 10]; },
      step(s, dt, O, air, L) {
        // the plant's own air (site.js) works the valves and the divider: at 3 to 4 bar they open part way, under 3 not at all
        const bar = s.airBar(), va = !L.air || bar >= 4 ? 1 : bar >= 3 ? 0.4 : 0;
        if (O[1] && !s.flt.bridge) s.flour += 10 * va * dt;
        if (O[2]) s.water += 5 * va * dt;
        if (va < 1 && (O[1] || O[2])) s.once('valve', true, `Only ${bar.toFixed(1)} bar at the machine: the flour and water valves don't open all the way.`); else if (va === 1) s._ev.valve = false;
        if (va < 1 && O[4]) s.once('divide', true, `Only ${bar.toFixed(1)} bar at the machine: the divider can't cut the dough.`); else if (va === 1) s._ev.divide = false;
        const kg = s.flour + s.water;
        s.once('over', kg > 40, 'The mixing bowl overflowed. Dough on the floor.'); if (kg > 40) { s.overflow++; s.flour *= 40 / kg; s.water *= 40 / kg; }
        if (O[3] && kg > 1) s.mixT += dt;
        s.mixOn = O[3] ? Math.min(1, s.mixOn + dt * 2) : Math.max(0, s.mixOn - dt);
        s.divT += dt;
        if (O[4] && va === 1 && kg >= D.PIECE * 0.5 && s.v > 0 && s.divT >= 0.5) {
          const clear = !L.items.some(b => b.state === 'belt' && Math.abs(b.x - s.lx(0.6)) < D.L + D.GAP);
          if (clear) {
            s.divT = 0;
            const r = s.water / Math.max(0.1, s.flour), ok = r >= 0.58 && r <= 0.66 && s.mixT >= D.MIX_S - 0.2;
            if (!s.pieceOk && !ok && s.flour + s.water > 0) { if (!s.warned) { s.warned = true; s.events.push(r < 0.58 ? 'The dough is too dry: not enough water for the flour.' : r > 0.66 ? 'The dough is too wet: too much water for the flour.' : 'The dough was not mixed long enough.'); } }
            const take = kg < 1.5 * D.PIECE ? kg : D.PIECE, f = take / kg; s.flour -= s.flour * f; s.water -= s.water * f;
            L.newItem(s.lx(0.6), { kind: 'loaf', L: D.L, dough: ok ? 'good' : 'bad', proof: 0, over: false, bake: 0, burnt: false, temp: 28, hot: false, sliced: false, torn: false, bagged: false, squashed: false });
            if (s.flour + s.water < 0.3) { s.flour = s.water = 0; s.mixT = 0; s.batches++; s.warned = false; }
          }
        }
        if (!O[4] && kg < 0.3) { s.mixT = O[3] ? s.mixT : s.mixT; }
      },
      sound: s => ({ motor: s.v > 0 ? 0.18 : 0, freq: 92, rattle: s.v > 0 ? 0.04 : 0, whine: s.mixOn * 0.12, wfreq: 140, hiss: s.out[1] ? 0.08 : 0 }) },
    proofer: { air: false,
      init(s) { s.temp = 24; s.maxTemp = 24; s.gap = D.GAP; },
      inputs(s, I) { I[2] = s.pe(0.4); },
      analog(s) { return [Math.round(s.temp * 10) / 10]; },
      step(s, dt, O, air, L) {
        const heat = O[1] && !s.flt.heater ? 1.6 * (s.heatFrac == null ? 1 : s.heatFrac) : 0;
        s.temp += (heat - 0.05 * (s.temp - D.AMB)) * dt; s.maxTemp = Math.max(s.maxTemp, s.temp);
        for (const b of inSec(s, 0.5, 4.6)) {
          if (s.temp >= D.PROOF_LO && s.temp <= D.PROOF_HI) b.proof += dt / 9;
          if (s.temp > D.PROOF_HI + 1) { b.hotT = (b.hotT || 0) + dt; if (b.hotT > 2 && !b.over) { b.over = true; s.events.push('Dough over-proofed in a hot proofer: it rose too fast and collapsed.'); } }
        }
        for (const b of inSec(s, 4.6, 99)) if (!b.pchk) { b.pchk = true; if (b.proof < 0.9 && !b.over) s.events.push('A dough piece left the proofer under-proofed.'); }
        s.once('hot', s.temp > 45, 'The proofer is far too hot: ' + Math.round(s.temp) + ' °C.');
      },
      sound: s => ({ motor: s.v > 0 ? 0.15 : 0, freq: 88, rattle: 0.02, hiss: s.out[1] ? 0.05 : 0 }) },
    oven: { air: false,
      init(s) { s.temp = D.AMB; s.maxTemp = D.AMB; s.air = 0; s.flame = false; s.noFlameT = 0; s.incidents = 0; s.lockouts = 0; s.gap = D.GAP; s.fire = 0; s.blowT = 0; s.fsg = null; s.gasCock = true; },
      inputs(s, I) { const f = s.fsg; I[2] = !!(f && f.run); I[3] = !!(f && f.alarm); },
      analog(s) { return [Math.round((s.temp - (s.flt.tc ? 40 : 0)) * 10) / 10]; },
      step(s, dt, O, air, L) {
        s.air = O[1] ? Math.min(1, s.air + dt) : Math.max(0, s.air - dt * 1.5);
        // The flame safeguard runs the burner. Its limit string goes through the safety relay, so an E-stop shuts the gas.
        const SF = (root.PLCF || {}).safety;
        const f = SF ? SF.fsgStep(s, dt, { call: !!O[2], limits: s.sfOn !== false, air: s.air > 0.8 && !s.flt.airSw, flame: s.flame, weak: !!s.flt.scanner, reset: !!s.resetHeld })
          : { gas: !!O[2] && s.air > 0.8, ign: !!O[2] && !s.flame, run: s.flame, lowFire: false };
        s.lockouts = f.lockouts || 0;
        s.fire = f.lowFire ? 20 : Math.max(0, Math.min(100, (s.ao && s.ao[0]) || 0));
        const gas = !!f.gas && s.gasCock !== false;
        s.gasOn = gas; s.ignOn = !!f.ign;
        if (s.blowT > 0) { s.blowT -= dt; s.flame = false; }
        else if (!gas || s.air < 0.5) s.flame = false;
        else if (!s.flame && f.ign) s.flame = true;          // the spark lights the gas
        if (gas && !s.flame) { s.noFlameT += dt; if (s.noFlameT > 4 && !s._ev.unburnt) { s._ev.unburnt = true; s.incidents++; s.events.push('DANGER: the gas valves stayed open with no flame. Unburnt gas is filling the oven: this is how ovens explode.'); } }
        else { s.noFlameT = 0; s._ev.unburnt = false; }
        if (gas && s.air < 0.5) s.once('noair', true, 'DANGER: gas on with no combustion air.'); else s._ev.noair = false;
        const heat = s.flame ? 12 * Math.max(10, s.fire) / 100 : 0;
        s.temp += (heat - 0.04 * (s.temp - D.AMB)) * dt; s.maxTemp = Math.max(s.maxTemp, s.temp);
        for (const b of inSec(s, 0.4, 4.6)) {
          if (s.temp >= D.BAKE_MIN) { b.bake += dt / 9; b.temp = 95; }
          if (s.temp > D.BURN) { b.burnT = (b.burnT || 0) + dt; if (b.burnT > 2 && !b.burnt) { b.burnt = true; s.events.push(`A loaf burnt: the oven is at ${Math.round(s.temp)} °C.`); } }
        }
        for (const b of inSec(s, 4.6, 99)) if (!b.bchk) { b.bchk = true; if (b.bake < 1) s.events.push('A loaf left the oven under-baked.'); }
      },
      sound: s => ({ motor: s.v > 0 ? 0.15 : 0, freq: 86, rattle: 0.02, whine: s.air * 0.1, wfreq: 180, hiss: s.flame ? 0.18 : 0 }) },
    cooler: { air: false,
      init(s) { s.gap = D.GAP; s.hotOut = 0; },
      inputs(s, I) { I[2] = s.pe(4.4); },
      analog(s) { const b = atX(s, 4.4 - D.L / 2, 0.06); return [b ? Math.round(b.temp * 10) / 10 : D.AMB]; },
      hold(s, b) { return false; },
      step(s, dt, O, air, L) {
        const k = O[1] && !s.flt.fan ? 0.2 : 0.035;
        for (const b of inSec(s, 0, 99)) b.temp = D.AMB + 5 + (b.temp - D.AMB - 5) * Math.exp(-k * dt);
      },
      sound: s => ({ motor: s.v > 0 ? 0.15 : 0, freq: 88, rattle: 0.02, whine: s.out[1] && !s.flt.fan ? 0.12 : 0, wfreq: 240 }) },
    slicer: { air: false,
      init(s) { s.blade = 0; s.guard = true; s.incidents = 0; s.gap = D.GAP; s.toggleGuard = () => { s.guard = !s.guard; }; },
      inputs(s, I) { I[2] = s.pe(1.6); I[3] = s.guard; I[4] = s.blade > 0.95 && !s.flt.speedSw; },
      step(s, dt, O, air, L) {
        s.blade = O[1] ? Math.min(1, s.blade + dt / 1.2) : Math.max(0, s.blade - dt / 2.5);
        // power to the blade motor with the guard open is the hazard (after power is cut they coast down for 2 s)
        s.guardT = !s.guard && O[1] ? (s.guardT || 0) + dt : 0;
        if (s.guardT > 0.1 && !s._gi) { s._gi = true; s.incidents++; s.events.push('DANGER: the slicer blades are powered with the guard open.'); } if (s.guard) s._gi = false;
        for (const b of inSec(s, 2.4, 99)) if (!b.sliced && !b.slChk) {
          b.slChk = true;
          if (b.temp > D.COOL) { b.hot = true; s.events.push(`A loaf reached the slicer at ${Math.round(b.temp)} °C. Hot bread tears and sweats in the bag.`); }
          if (s.blade > 0.95) { b.sliced = true; if (b.hot) b.torn = true; }
          else if (s.blade > 0.05) { b.sliced = true; b.torn = true; s.events.push('A loaf was torn: the blades were not up to speed.'); }
          else s.events.push('A loaf went through the slicer with the blades stopped.');
        }
      },
      sound: s => ({ motor: s.v > 0 ? 0.15 : 0, freq: 88, rattle: 0.02, whine: s.blade * 0.2, wfreq: 420 }) },
    bagger: { air: true, refill: ['bags', D.BAGS, 'New bag magazine loaded.'],
      init(s) { s.bags = D.BAGS; s.bagOpenT = 0; s.dud = false; s.pusher = 0; s.n = 0; s.gap = D.GAP; s.openPrev = false; },
      inputs(s, I) { I[2] = s.pe(2.55); I[3] = s.bagOpenT > 0.4 && !s.dud; I[4] = s.bags > 0 && !s.flt.mag; },
      step(s, dt, O, air, L) {
        const open = O[1] && air;
        if (open && !s.openPrev) { if (s.bags > 0 && !s.flt.mag) { s.bags--; s.n++; s.dud = s.n % 9 === 0 || !!s.flt.jet || s.weakAir(); if (s.weakAir()) s.once('jet', true, `Only ${s.airBar().toFixed(1)} bar at the machine: the air jet can't blow the bag open.`); else s._ev.jet = false; } else s.dud = true; s.bagOpenT = 0; }
        s.openPrev = open;
        if (open) s.bagOpenT += dt; else if (s.pusher < 0.05) s.bagOpenT = 0;
        const was = s.pusher; s.pusher = Math.max(0, Math.min(1, s.pusher + (O[2] && air ? s.airK() : -1) * dt / 0.5));
        if (was < 0.95 && s.pusher >= 0.95) {
          const b = atX(s, 2.4, 0.12);
          if (b && !b.bagged) { if (s.bagOpenT > 0.4 && !s.dud) b.bagged = true; else { b.squashed = true; b.bagged = true; s.events.push('The pusher rammed a loaf into a bag that was not open. Squashed loaf.'); } }
        }
        s.once('bags', s.bags === 0, 'The bag magazine is empty. Load more bags.');
      },
      sound: s => ({ motor: s.v > 0 ? 0.15 : 0, freq: 88, rattle: 0.03, hiss: s.out[1] ? 0.12 : 0 }) }
  };
  Object.assign(PK.DEFS, DEFS);
  // The bagger holds a loaf on its belt while it is bagged
  DEFS.bagger.hold = (s, b) => false;

  // ---------- Known-good programs ----------
  function program(type, o) {
    o = o || {}; const R = [];
    if (type === 'mixer') {
      R.push(runRung(false));
      R.push(ote('Belt runs while the proofer is ready', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/7')]], 'O:0/0'));
      if (o.timed) {
        R.push(otl('Start a batch when the bowl is empty', [[c('XIC', 'B3:0/0'), c('XIO', 'B3:0/1'), c('XIO', 'B3:0/3'), c('XIO', 'B3:0/4'), cmp('LES', 'I:1.0', 0.5)]], 'B3:0/1'));
        R.push(ton('Flour and water for 2 s', [[c('XIC', 'B3:0/1')]], 'T4:1', 2000));
        R.push(ote('Flour', [[c('XIC', 'B3:0/1'), c('XIO', 'T4:1/DN')]], 'O:0/1'));
        R.push(ote('Water', [[c('XIC', 'B3:0/1'), c('XIO', 'T4:1/DN')]], 'O:0/2'));
        R.push(otl('Filled: mix', [[c('XIC', 'T4:1/DN')]], 'B3:0/3'));
        R.push(otu('Filled', [[c('XIC', 'T4:1/DN')]], 'B3:0/1'));
      } else {
        R.push(otl('Step 1: start a batch when the bowl is empty', [[c('XIC', 'B3:0/0'), c('XIO', 'B3:0/1'), c('XIO', 'B3:0/2'), c('XIO', 'B3:0/3'), c('XIO', 'B3:0/4'), cmp('LES', 'I:1.0', 0.5)]], 'B3:0/1'));
        R.push(ote('Flour valve open in step 1', [[c('XIC', 'B3:0/1')]], 'O:0/1'));
        R.push(otl('20 kg of flour: go to step 2', [[c('XIC', 'B3:0/1'), cmp('GEQ', 'I:1.0', 20)]], 'B3:0/2'));
        R.push(otu('Leave step 1', [[c('XIC', 'B3:0/2')]], 'B3:0/1'));
        R.push(ote('Water valve open in step 2', [[c('XIC', 'B3:0/2')]], 'O:0/2'));
        R.push(otl('32.4 kg in the bowl (62% water): go to step 3', [[c('XIC', 'B3:0/2'), cmp('GEQ', 'I:1.0', 32.4)]], 'B3:0/3'));
        R.push(otu('Leave step 2', [[c('XIC', 'B3:0/3')]], 'B3:0/2'));
      }
      R.push(ote('Mixer runs in step 3', [[c('XIC', 'B3:0/3')]], 'O:0/3'));
      R.push(ton('Mix for 6 s', [[c('XIC', 'B3:0/3')]], 'T4:0', 6000));
      R.push(otl('Mixed: go to step 4', [[c('XIC', 'T4:0/DN')]], 'B3:0/4'));
      R.push(otu('Leave step 3', [[c('XIC', 'B3:0/4')]], 'B3:0/3'));
      R.push(ote('Divide onto the belt in step 4', [[c('XIC', 'B3:0/4'), c('XIC', 'O:0/0')]], 'O:0/4'));
      R.push(otu('Bowl empty: batch done', [[c('XIC', 'B3:0/4'), cmp('LES', 'I:1.0', 0.5)]], 'B3:0/4'));
      R.push(...lights(false));
    }
    if (type === 'proofer') {
      R.push(runRung(false));
      R.push(ote(o.noWait ? 'Belt runs while the oven is ready' : 'Belt runs while the oven is ready and the proofer is warm', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/7')].concat(o.noWait ? [] : [cmp('GEQ', 'I:1.0', 33)])], 'O:0/0'));
      R.push(ready());
      if (o.always) R.push(ote('Heater on while running', [[c('XIC', 'B3:0/0')]], 'O:0/1'));
      else {
        R.push(otl('Heater on below 35 °C', [[c('XIC', 'B3:0/0'), cmp('LES', 'I:1.0', 35)]], 'O:0/1'));
        R.push(otu('Heater off above 38 °C or when stopped', [[cmp('GRT', 'I:1.0', 38)], [c('XIO', 'B3:0/0')]], 'O:0/1', [[0, 0], [0, 1]]));
      }
      R.push(...lights(false, [c('XIC', 'B3:0/0'), cmp('LES', 'I:1.0', 33)]));
    }
    if (type === 'oven') {
      // FSG1 does the burner safety (purge, trial for ignition, flame proving, lockout). The program starts the fan,
      // calls for heat and sets the firing rate.
      R.push(runRung(false, [c('XIO', 'I:0/3')]));   // a burner lockout stops the oven: RESET on FSG1, then START
      R.push(ote('Combustion fan runs while running', [[c('XIC', 'B3:0/0')]], 'O:0/1'));
      R.push(ote('Call for heat: FSG1 purges, lights and proves the flame', [[c('XIC', 'B3:0/0'), c('XIC', 'O:0/1')]], 'O:0/2'));
      R.push(mov('High fire below 210 °C', [[c('XIC', 'I:0/2'), cmp('LES', 'I:1.0', 210)]], 'O:1.0', 100));
      R.push(mov('Low fire above 225 °C', [[cmp('GRT', 'I:1.0', 225)]], 'O:1.0', 30));
      R.push(ote('Belt runs while the cooler is ready, the burner is on and the oven is hot', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/7'), c('XIC', 'I:0/2'), cmp('GEQ', 'I:1.0', 200)]], 'O:0/0'));
      R.push(ready());
      R.push(ote('Green: running', [[c('XIC', 'B3:0/0')]], 'O:0/5'));
      R.push(ote('Amber: heating or waiting', [[c('XIC', 'B3:0/0'), c('XIO', 'O:0/0')]], 'O:0/6'));
      R.push(ote('Red: FSG1 locked out, or the safety circuit is open', [[c('XIC', 'I:0/3')], [c('XIO', 'I:0/15')]], 'O:0/7', [[0, 0], [0, 1]]));
    }
    if (type === 'cooler') {
      R.push(runRung(false));
      if (o.noHold) R.push(ote('Belt runs while the slicer is ready', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/7')]], 'O:0/0'));
      else R.push(ote('Belt runs unless a loaf at the exit is still above 35 °C', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/7'), c('XIO', 'I:0/2')], [null, null, cmp('LEQ', 'I:1.0', 35)]], 'O:0/0', [[0, 2], [0, 3]]));
      R.push(ready());
      if (!o.noFans) R.push(ote('Cooling fans on while running', [[c('XIC', 'B3:0/0')]], 'O:0/1'));
      R.push(...lights(false, [c('XIC', 'B3:0/0'), c('XIO', 'O:0/0')]));
    }
    if (type === 'slicer') {
      // SR1 takes the power off the blade motor when the guard opens; the program sees SAFETY_OK go off, drops RUN and
      // waits for START after the guard is closed and RESET pressed
      R.push(runRung(false));
      R.push(ote('Blades run while running', [[c('XIC', 'B3:0/0')]], 'O:0/1'));
      R.push(ote('Belt runs only when the blades are at speed', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/7'), c('XIC', 'I:0/4')]], 'O:0/0'));
      R.push(ready());
      R.push(...lights(false, [c('XIC', 'B3:0/0'), c('XIO', 'O:0/0')]));
    }
    if (type === 'bagger') {
      R.push(runRung(false));
      R.push(ote('Belt runs unless a loaf is waiting for its bag', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/7'), c('XIO', 'I:0/2')], [null, null, c('XIC', 'B3:0/1')]], 'O:0/0', [[0, 2], [0, 3]]));
      R.push(ready());
      if (o.blind) {
        R.push(ote('Open a bag', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/2'), c('XIO', 'B3:0/1'), c('XIC', 'I:0/4')]], 'O:0/1'));
        R.push(ton('Bag open time', [[c('XIC', 'O:0/1')]], 'T4:1', 600));
        R.push(ote('Push the loaf in', [[c('XIC', 'T4:1/DN'), c('XIO', 'B3:0/1')]], 'O:0/2'));
      } else {
        R.push(ote('Open a bag (and try a new one if it has not opened after 1.5 s)', [[c('XIC', 'B3:0/0'), c('XIC', 'I:0/2'), c('XIO', 'B3:0/1'), c('XIC', 'I:0/4'), c('XIO', 'T4:1/DN')]], 'O:0/1'));
        R.push(ton('Bag did not open in 1.5 s', [[c('XIC', 'O:0/1'), c('XIO', 'I:0/3')]], 'T4:1', 1500));
        R.push(ote('Push the loaf in only when the bag is open', [[c('XIC', 'O:0/1'), c('XIC', 'I:0/3'), c('XIO', 'B3:0/1')]], 'O:0/2'));
      }
      R.push(ton('Push time', [[c('XIC', 'O:0/2')]], 'T4:0', 600));
      R.push(otl('Bagged', [[c('XIC', 'T4:0/DN')]], 'B3:0/1'));
      R.push(otu('Loaf gone: ready for the next', [[c('XIO', 'I:0/2')]], 'B3:0/1'));
      R.push(...lights(false, [c('XIC', 'B3:0/0'), c('XIO', 'I:0/4')]));
    }
    if (type === 'palletizer') return PK.program('palletizer', o);
    return P.lx.withScaling({ version: 1, rungs: R }, type, ioFor(type)); // analog machines start with their CPT scaling rungs
  }

  // ---------- Test benches ----------
  const LINE = { gap: D.GAP, ideal: D.IDEAL_S, goodCase: goodLoaf, labels: { items: 'loaves', item: 'loaf', units: 'tray stacks' } };
  const loaf = extra => Object.assign({ kind: 'loaf', L: D.L, dough: 'good', proof: 1, over: false, bake: 1, burnt: false, temp: 28, hot: false, sliced: true, torn: false, bagged: false, squashed: false }, extra || {});
  Object.assign(PK.FEED_ITEM, {
    proofer: () => loaf({ proof: 0, bake: 0, sliced: false }),
    oven: () => loaf({ bake: 0, sliced: false }),
    cooler: () => loaf({ temp: 95, sliced: false }),
    slicer: () => loaf({ sliced: false }),
    bagger: () => loaf()
  });
  const bench = (t, gap) => PK.bench(t, { line: LINE, gap: gap || 0.8 });
  const startOnly = [{ t: 0.5, set: { 0: true } }, { t: 0.8, set: { 0: false } }];
  const outL = s => (s.outItems || []).filter(b => b.kind === 'loaf');

  // ---------- Work orders ----------
  const WO = {
    mixer: [{ id: 'd1a', num: 'WO-9101', title: 'Weigh the batch, one step at a time', from: 'Head baker',
      brief: 'The mixer opens the flour and water valves together for 2 seconds. The water comes in slower than the flour, so the dough is too dry and the bread comes out like a brick. Write it as a sequence, one step bit per step: flour until the bowl weighs 20 kg, then water until it weighs 32.4 kg (62% water to flour), then mix 6 s, then divide.',
      req: ['Step bits: ST_FLOUR (B3:0/1), ST_WATER (B3:0/2), ST_MIX (B3:0/3), ST_DIVIDE (B3:0/4); only one on at a time.', 'Flour until WEIGHT ≥ 20, water until WEIGHT ≥ 32.4.', 'Mix 6 s (T4:0), divide until the bowl is empty, then start the next batch.', 'Every dough piece good.'],
      learn: ['A batch sequence is a list of steps. Each step has one bit; a step turns on its outputs, and when its "done" condition is true it latches the next step and unlatches itself. This is the simplest form of a sequential function chart (SFC).', 'Weighing one ingredient at a time on one scale is how real bakeries batch: the scale only ever has to measure "how much more since the last step".'],
      hints: ['Delete the timer rungs. Rung: ST_FLOUR to FLOUR. Rung: ST_FLOUR, GEQ WEIGHT 20 to OTL ST_WATER. Rung: ST_WATER to OTU ST_FLOUR.', 'Same for water: ST_WATER to WATER; ST_WATER, GEQ WEIGHT 32.4 to OTL ST_MIX; ST_MIX to OTU ST_WATER.'],
      starter: program('mixer', { timed: true }), answer: program('mixer'),
      test: { kind: 'run', seconds: 90, script: startOnly,
        checks: s => { const out = outL(s), bad = out.filter(b => b.dough !== 'good').length; return [[out.length >= 30, `${out.length} dough pieces made`, `Only ${out.length} dough pieces were made in 90 s.`], [bad === 0, 'Every dough piece good', `${bad} dough pieces were bad (wrong mix).`], [s.overflow === 0, 'The bowl never overflowed', 'The bowl overflowed.']]; } } }],
    proofer: [{ id: 'd2a', num: 'WO-9201', title: 'Keep the proofer between 35 and 38 °C', from: 'Head baker',
      brief: 'The proofer heater is on all the time the line runs, so the cabinet climbs past 40 °C and the dough rises too fast and collapses. Keep the air between 35 and 38 °C: heater on below 35, off above 38. Hold the belt until the cabinet is warm (33 °C) so the first loaves are not under-proofed.',
      req: ['OTL HEATER when TEMP < 35; OTU HEATER when TEMP > 38 or not running.', 'Belt waits for TEMP ≥ 33.', 'No over- or under-proofed dough.'],
      learn: ['On/off control with a gap between the on and off points is called hysteresis (or a dead band). Without the gap the heater contactor would chatter on and off every scan.'],
      hints: ['Change the heater rung to OTL with LES TEMP 35. Add a rung: GRT TEMP 38 (branch XIO RUN) to OTU HEATER.', 'Add GEQ TEMP 33 to the belt rung.'],
      starter: program('proofer', { always: true, noWait: true }), answer: program('proofer'),
      test: { kind: 'run', seconds: 120, script: startOnly,
        checks: s => { const out = outL(s), un = out.filter(b => b.proof < 0.9).length, ov = out.filter(b => b.over).length; return [[out.length >= 10, `${out.length} loaves proofed`, 'Too few loaves came through.'], [ov === 0, 'No over-proofed dough', `${ov} pieces over-proofed (proofer too hot: ${Math.round(s.maxTemp)} °C).`], [un === 0, 'No under-proofed dough', `${un} pieces were under-proofed.`]]; } } }],
    oven: [{ id: 'd3s', num: 'WO-9301', setup: 'fsg', title: 'Commission the burner flame safeguard', from: 'Plant engineer (safety)',
      brief: 'The oven burner now has a flame safeguard, FSG1. It runs the pre-purge, the trial for ignition and flame proving, and it locks out on a failure. The PLC only starts the combustion fan, calls for heat (CALL_HEAT) and sets the firing rate. The contractor wired FSG1 and set it up, but nobody has checked the setup sheet. Check every wire and setting, then run the validation tests on the burner.',
      req: ['Pre-purge long enough for 4 air changes of the oven (2.4 m³, fan 0.96 m³/s).', 'Trial for ignition 10 s or less; flame failure response 4 s or less (NFPA 86).', 'Airflow switch, flame scanner and gas valves wired where FSG1 expects them.', 'A flame or airflow failure locks out until a person presses RESET.', 'Every validation test passes.'],
      learn: ['A flame safeguard (burner management relay) is a certified safety device, like a safety relay. The gas safety logic lives in it, not in the PLC program: the PLC only asks for heat and reads BURNER_ON and FSG_ALARM.',
        'Pre-purge blows any gas out of the oven before a spark is made: 4 volume changes is the usual rule. The trial for ignition limits how much gas goes in while nobody knows whether it lit, and the flame failure response time limits how long gas flows after the flame goes out.',
        'FSG1 checks its own inputs: the airflow switch must be open before the fan starts (so a stuck or jumpered switch is caught), and a flame signal during the purge (a false flame) locks it out.',
        'The flame signal is a DC voltage you can read on FSG1: about 4 V from a clean scanner; it needs at least 1.25 V. A sooty lens gives a weak signal that drops out now and then.'],
      hints: ['Run the validation first and read the first failure: it names the line of the sheet to look at.', 'Airflow input wired to the air switch (never jumpered), main valves on MV, scanner blue to F.', 'Pre-purge 2.4 m³ × 4 ÷ 0.96 m³/s = 10 s. Trial for ignition 10 s or less, flame failure response 2 s, lock out on a flame failure.'],
      test: { kind: 'setup' } }],
    cooler: [{ id: 'd4a', num: 'WO-9401', title: 'No hot bread to the slicer', from: 'Quality',
      brief: 'The cooling fans are never switched on, so loaves reach the slicer at 60 °C or more. Hot bread tears in the slicer and sweats in the bag, and the bags go mouldy. Run the fans, and hold the belt while the loaf at the exit is still above 35 °C (the infrared thermometer reads it).',
      req: ['FANS while running.', 'Belt holds while PE_EXIT and LOAF_TEMP > 35 °C.', 'No loaf leaves above 35 °C, even when the fans trip.'],
      learn: ['Using a measurement to hold product until it is right is called a quality interlock. The fans make the line fast; the interlock makes sure it is never wrong, even when the fans fail.'],
      hints: ['Add a rung: RUN to FANS.', 'Belt rung: add XIO PE_EXIT with a branch LEQ LOAF_TEMP 35 around it.'],
      starter: program('cooler', { noHold: true, noFans: true }), answer: program('cooler'),
      test: { kind: 'run', seconds: 90, script: startOnly.concat([{ t: 50, prop: { flt: { fan: true } } }]),
        checks: s => { const out = outL(s), hot = out.filter(b => b.temp > D.COOL + 0.5); return [[out.length >= 5, `${out.length} loaves cooled`, 'Too few loaves came through.'], [hot.length === 0, 'Every loaf left at 35 °C or below', `${hot.length} loaves left hot, up to ${Math.round(Math.max(...hot.map(b => b.temp)))} °C.`]]; } } }],
    slicer: [{ id: 'd5s', num: 'WO-9501', setup: 'gsr', title: 'Commission the slicer guard safety relay', from: 'Safety committee',
      brief: 'The slicer guard now has a proper safety circuit. The guard switch GS1 and the E-stop go to a Guardmaster GSR DI safety relay, SR1, which drives two safety contactors, KS1 and KS2. They take the power off the blade motor and the belt the moment the guard opens. The PLC only reads SAFETY_OK (I:0/15), drops RUN and waits for START. The electrician left the setup sheet half done: check every wire and setting, then run the validation tests.',
      req: ['E-stop on input 1 (S12, S22), GS1 on input 2 (S32, S42), both needed (AND).', 'Monitored manual reset: a short press of RESET, acting as the button is let go.', 'KS1 and KS2 coils on the safety outputs, their mirror contacts in the reset loop.', 'SAFETY_OK (I:0/15) from Y32.', 'Every validation test passes.'],
      learn: ['A safety relay checks itself: two channels per input, test pulses from S11 and S21 to catch a short between the channels, and two contactors so one welded contact cannot keep the blades powered.',
        'Monitored manual reset checks the reset button too: it has to go on and off again within 3 seconds. A reset button that is stuck or taped down never resets the relay, so the blades cannot start as soon as the guard closes.',
        'Mirror contacts are NC contacts tied mechanically to the main contacts: if the main contacts weld shut, the mirror contact stays open. In series with RESET, a welded KS1 stops the relay from being reset.',
        'The blades coast for a couple of seconds after the power goes off. Real slicers add a brake or a guard lock that keeps the guard shut until they have stopped.'],
      hints: ['Run the validation and read the first failure.', 'Logic switch: IN1 AND IN2, monitored manual reset (MM). Mirror contacts in series with RESET into S34.', 'GS1 channel 1 to S32 and channel 2 to S42. Coils from 14 and 24. I:0/15 from Y32.'],
      test: { kind: 'setup' } }],
    bagger: [{ id: 'd6a', num: 'WO-9601', title: 'Only push into an open bag', from: 'Line lead',
      brief: 'The bagger blows a bag open, waits a fixed time and pushes the loaf in. About one bag in nine does not open (two bags stuck together), and the loaf gets rammed into a closed bag. Push only when BAG_OPEN says the bag is open. If it has not opened after 1.5 s, drop the air jet for a moment so the machine takes a new bag and tries again.',
      req: ['PUSH needs BAG_OPEN.', 'TON T4:1 1500 ms on OPEN_BAG and not BAG_OPEN; XIO T4:1/DN in the OPEN_BAG rung so a failed bag is retried.', 'No squashed loaves.'],
      learn: ['Retrying a step that can fail, with a time limit, is a pattern you will use everywhere: grippers, vacuum cups, barcode reads. A timer that switches off its own rung makes a one-scan pause that restarts the step.'],
      hints: ['Push rung: OPEN_BAG, BAG_OPEN, XIO BAGGED.', 'Rung: OPEN_BAG, XIO BAG_OPEN to TON T4:1 1500. Add XIO T4:1/DN to the OPEN_BAG rung.'],
      starter: program('bagger', { blind: true }), answer: program('bagger'),
      test: { kind: 'run', seconds: 70, script: startOnly,
        checks: s => { const out = outL(s), sq = out.filter(b => b.squashed).length, nb = out.filter(b => !b.bagged).length; return [[out.length >= 15, `${out.length} loaves bagged`, `Only ${out.length} loaves came through.`], [sq === 0, 'No squashed loaves', `${sq} loaves were squashed into closed bags.`], [nb === 0, 'Every loaf bagged', `${nb} loaves left without a bag.`]]; } } }],
    palletizer: PK.WO.palletizer.map(w => { const o = PK.reword(w, [[/\bcases\b/g, 'loaves'], [/\bCases\b/g, 'Loaves'], [/\bcase\b/g, 'loaf'], [/\bCase\b/g, 'Loaf'], [/\bpallet conveyor\b/g, 'tray conveyor'], [/\bpallets\b/g, 'tray stacks'], [/\bpallet\b/g, 'tray stack'], [/\bPallet\b/g, 'Tray stack'], [/\bPAL_/g, 'TRAY_'], [/\bpalletizer\b/g, 'tray stacker'], [/\bwrapper\b/g, 'bagger']]);
      return Object.assign(o, { id: 'd7a', num: 'WO-9701', from: 'Dispatch', brief: 'Bagged loaves arrive from the bagger and the robot stacks them into bread trays. ' + o.brief }); })
  };
  WO.mixer[0].test.Sim = bench('mixer');
  WO.proofer[0].test.Sim = bench('proofer');
  WO.oven[0].test.Sim = bench('oven');   // the setup jobs keep a bench for the program tools
  WO.cooler[0].test.Sim = bench('cooler', 1.2);
  WO.slicer[0].test.Sim = bench('slicer');
  WO.bagger[0].test.Sim = bench('bagger', 0.6);

  // ---------- Breakdowns ----------
  const V = on => on ? '24 V DC' : '0 V DC';
  const fl = (id, cell, level, title, call, hint, part, action, key, extra) => Object.assign({ id, print: extra && extra.print || 'I:0/2', cell, level, title, call, hint, fix: { part, action }, inject(m) { m.sim.flt[key] = true; }, repair(m) { m.sim.flt[key] = false; } }, key === 'dsWire' ? { fixed(m) { return !m.sim.flt.dsWire; } } : {}, extra || {});
  const FAULTS = [
    fl('d1-bridge', 'd1', 1, 'Flour bridged in the silo', 'The mixer has stopped making dough. The flour valve is open but the bowl is not filling.',
      'FLOUR (O:0/1) is on, WEIGHT is not rising. Damp flour has bridged over the silo outlet. Lock out, dump the air, then use the silo air pad / rap the cone to break the bridge.', 'silo', 'clear', 'bridge', { print: 'O:0/1' }),
    fl('d6-mag', 'd6', 1, 'Bag magazine misfeed', 'The bagger stopped with its amber light on. Bread is backing up into the slicer.',
      'BAGS_OK (I:0/4) is off, but the magazine has bags. The bag stack has slipped sideways off its guide pins. Lock out, dump the air, reseat the stack.', 'bagmag', 'clear', 'mag', { print: 'I:0/4' }),
    fl('d7-paleye', 'd7', 1, 'Tray eye knocked out of line', 'The tray stacker stopped picking. Bagged loaves are backing up.',
      'There is an empty tray in place, but TRAY_PRESENT (I:0/4) is off. A trolley bumped the photo-eye bracket. Realign it.', 'paleye', 'realign', 'palEye', { print: 'I:0/4' }),
    fl('d4-fan', 'd4', 1, 'Cooling fan tripped', 'The cooler keeps stopping and starting. The line has slowed right down.',
      'FANS (O:0/1) is on but the fans are not turning: the fan motor overload has tripped, so loaves cool slowly and the program holds each one at the exit. Lock out, reset the overload, check the fan guard for flour dust.', 'fan', 'reset', 'fan', { print: 'O:0/1' }),
    fl('d3-scanner', 'd3', 2, 'Dirty flame scanner', 'The oven keeps locking out. The operator resets it and it lights, then it locks out again a while later.',
      'FSG_ALARM (I:0/3) comes on and FSG1 shows a flame failure, although the flame looks fine. FSG1\'s flame signal reads about 1 V DC and wanders; a clean scanner gives about 4 V and FSG1 needs 1.25 V. The scanner lens is coated in soot and flour dust. Lock out the oven, clean the lens, then press the blue RESET and START.', 'scanner', 'clean', 'scanner', { print: 'I:0/3' }),
    fl('d3-airsw', 'd3', 2, 'Air switch tube blocked', 'The oven will not light. The fan starts, then everything stops with the red light on.',
      'FSG1 locks out with "airflow not proven": the fan runs, but the combustion air switch never makes, so the pre-purge never starts. Its sensing tube is blocked with flour dust. Lock out, blow out the tube, then press the blue RESET and START.', 'airsw', 'clean', 'airSw', { print: 'I:0/3' }),
    fl('d2-heater', 'd2', 2, 'Proofer heater element open', 'The proofer is cold and the line has stopped feeding the oven.',
      'HEATER (O:0/1) is on, but TEMP keeps falling. One heater element has burnt open: it measures open circuit. Lock out, replace the element.', 'heater', 'replace', 'heater', { print: 'O:0/1' }),
    fl('d5-speed', 'd5', 2, 'Blade speed switch out of adjustment', 'The slicer blades are running, but the slicer belt will not move.',
      'BLADE_SPEED (I:0/4) never comes on, so the belt waits. The speed switch target has moved away from its sensor. Lock out, adjust the gap to 2 mm.', 'speedsw', 'adjust', 'speedSw', { print: 'I:0/4' }),
    fl('d1-cell', 'd1', 3, 'Mixer load cell out of calibration', 'The bread is coming out heavy and wet. The baker says the dough is sloppy.',
      'With an empty bowl, WEIGHT (I:1.0) reads 3 kg. The flour step stops 3 kg early, so there is too much water for the flour. Zero (calibrate) the load cells.', 'loadcell', 'calibrate', 'cell', { print: 'I:1.0', noLockout: true }),
    fl('d3-tc', 'd3', 3, 'Oven thermocouple reading low', 'Loaves are coming out burnt, but the oven temperature on the HMI looks normal.',
      'TEMP (I:1.0) reads 40 °C below the real oven temperature, so the burner keeps firing. The thermocouple has slipped out of its pocket. Lock out, refit the thermocouple.', 'tc', 'replace', 'tc', { print: 'I:1.0' }),
    P.lx.scaleFault({ id: 'd3-scale', cell: 'd3', level: 3, title: 'Oven scaling rung edited wrong',
      call: 'Loaves are coming out of the oven burnt, but the HMI says the oven is at its normal temperature. A contractor was in the oven program yesterday.',
      hint: 'A hand-held probe in the oven reads about 270 °C, but TEMP (I:1.0) shows about 215 °C. TEMP_RAW is right for the real heat (14.8 mA is 270 °C on the 0 to 400 °C transmitter), so the scaling rung is wrong: the CPT divides by 20.0 where it should divide by (20.0 - 4.0), the 16 mA span. Fix the CPT and download.',
      wrong: (ch, lo, hi) => `(IR:${ch} - 4.0) * (${P.lx.f1(hi)} - ${P.lx.f1(lo)}) / 20.0 + ${P.lx.f1(lo)}` }),
    fl('d1-dswire', 'd1', 3, 'Broken handshake wire', 'The mixer will not divide. The proofer is running and ready, but the mixer sits there with its amber light on.',
      'The proofer turns its READY output (Local:2:O.Pt04.Data) on, but at the mixer DS_READY (I:0/7) is 0 V. The handshake wire has come out of its terminal. Measure both ends, lock out, dump the air, reconnect it.', 'panel', 'rewire', 'dsWire', { print: 'I:0/7' })
  ];
  const panelPart = names => ({ name: 'Control panel wiring', actions: [['rewire', 'Reconnect a loose wire']],
    look: s => s.flt.dsWire ? 'The DS_READY wire from the next machine (terminal I:0/7) has pulled out of its terminal.' : 'All the terminal screws are tight.',
    meter: (s, m) => { const i = s.inputs(); return names.map(([n, k]) => ['PLC terminal I:0/' + k + ' ' + n, P.wiring && m ? P.wiring.volts(m, 'I:0/' + k) : V(i[k])]).concat([['Handshake wire at the next machine\'s READY terminal', V(s.next() ? s.next().readyOut : !s.dsHold)]]); } });
  const PB = {
    mixer: { silo: { name: 'Flour silo outlet', actions: [['clear', 'Break the bridge (air pad)']],
        look: s => s.flt.bridge ? 'The flour has packed into an arch over the outlet. Nothing falls when the valve opens.' : 'Flour flows freely when the valve opens.', meter: s => [['FLOUR valve coil', V(s.out[1])]] },
      loadcell: { name: 'Bowl load cells', actions: [['calibrate', 'Zero and calibrate'], ['rerange', 'Set its 4-20 mA range'], ['replace', 'Replace a load cell']],
        look: s => (s.flt.cell ? 'With the bowl empty, the scale reads 3.0 kg.' : 'With the bowl empty, the scale reads 0.0 kg.') + ' ' + P.lx.rangeLook(s, 0), meter: (s, m) => P.lx.txRows(s, m, 0, 'Scale display') },
      panel: panelPart([['START', 0], ['STOP', 1], ['PE_OUT', 2], ['DS_READY', 7]]) },
    proofer: { heater: { name: 'Proofer heater elements', actions: [['replace', 'Replace the element']],
        look: s => s.flt.heater ? 'One element is cold to the touch while the contactor is pulled in.' : 'All elements warm up when the heater is on.', meter: s => [['Contactor K2', s.out[1] ? 'Pulled in' : 'Open'], ['Element resistance', s.flt.heater ? 'Open circuit' : '26 Ω']] },
      panel: panelPart([['START', 0], ['STOP', 1], ['PE_IN', 2], ['DS_READY', 7]]) },
    oven: { scanner: { name: 'Flame scanner', actions: [['clean', 'Clean the lens'], ['replace', 'Replace the scanner']],
        look: s => s.flt.scanner ? 'The scanner lens is grey with soot and flour dust.' : 'The lens is clean.', meter: s => [['Flame signal at FSG1 (needs 1.25 V)', (s.fsg ? s.fsg.flameV : 0).toFixed(2) + ' V DC'], ['Burner', s.flame ? 'Lit' : 'Out']] },
      airsw: { name: 'Combustion air pressure switch', actions: [['clean', 'Blow out the sensing tube'], ['replace', 'Replace the switch']],
        look: s => s.flt.airSw ? 'The sensing tube is packed with flour dust where it enters the fan housing.' : 'The tube is clear; the switch clicks when the fan starts.', meter: s => [['Air switch contact (to FSG1)', s.air > 0.8 && !s.flt.airSw ? 'Made' : 'Open'], ['Fan', s.out[1] ? 'Running' : 'Off']] },
      fsg: { name: 'Flame safeguard FSG1', actions: [],
        look: s => `FSG1 shows: ${s.fsg ? s.fsg.text : 'Standby'}.${s.lockouts ? ` It has locked out ${s.lockouts} time${s.lockouts === 1 ? '' : 's'}.` : ''} The blue RESET on the pushbutton station resets it after a lockout.`,
        meter: s => [['Flame signal (needs 1.25 V)', (s.fsg ? s.fsg.flameV : 0).toFixed(2) + ' V DC'], ['Call for heat (from O:0/2)', V(s.out[2])], ['Gas valves', s.gasOn ? 'Open' : 'Closed'], ['Igniter', s.ignOn ? 'Sparking' : 'Off']] },
      tc: { name: 'Oven thermocouple and transmitter', actions: [['replace', 'Refit the thermocouple'], ['rerange', 'Set its 4-20 mA range']],
        look: s => (s.flt.tc ? 'The thermocouple has slid half out of its pocket and is reading the cooler air near the wall.' : 'The thermocouple is fully seated in its pocket.') + ' ' + P.lx.rangeLook(s, 0),
        meter: (s, m) => P.lx.txRows(s, m, 0).concat([['Hand-held probe in the oven', Math.round(s.temp) + ' °C']]) },
      panel: panelPart([['START', 0], ['STOP', 1], ['BURNER_ON', 2], ['FSG_ALARM', 3], ['DS_READY', 7]]) },
    cooler: { fan: { name: 'Cooling fans', actions: [['reset', 'Reset the overload'], ['replace', 'Replace the fan motor']],
        look: s => s.flt.fan ? 'The fans are still. The overload in the panel has tripped; the fan guards are thick with flour dust.' : 'The fans are turning.', meter: s => [['Fan contactor', s.out[1] ? 'Pulled in' : 'Open'], ['Overload', s.flt.fan ? 'TRIPPED' : 'OK']] },
      panel: panelPart([['START', 0], ['STOP', 1], ['PE_EXIT', 2], ['DS_READY', 7]]) },
    slicer: { speedsw: { name: 'Blade speed switch', actions: [['adjust', 'Adjust the gap'], ['replace', 'Replace the switch']],
        look: s => s.flt.speedSw ? 'The target disc has slipped on the shaft; it is 9 mm from the sensor.' : 'The sensor is 2 mm from the target and its LED flickers when the blades run.', meter: s => [['BLADE_SPEED', V(s.inputs()[4])]] },
      panel: panelPart([['START', 0], ['STOP', 1], ['PE_IN', 2], ['GUARD_OK', 3], ['BLADE_SPEED', 4], ['DS_READY', 7]]) },
    bagger: { bagmag: { name: 'Bag magazine', actions: [['clear', 'Reseat the bag stack']],
        look: s => s.flt.mag ? 'The bag stack has slipped off its guide pins; the sensor sees nothing.' : `The stack is on its pins. About ${s.bags} bags left.`, meter: s => [['BAGS_OK', V(s.inputs()[4])]] },
      panel: panelPart([['START', 0], ['STOP', 1], ['PE_LOAF', 2], ['BAG_OPEN', 3], ['BAGS_OK', 4], ['DS_READY', 7]]) },
    palletizer: Object.assign({}, PK.PARTS.k7, { pallet: Object.assign({}, PK.PARTS.k7.pallet, { name: 'Tray stack' }) })
  };
  const PARTS = {}; TYPES.forEach((t, i) => { PARTS['d' + (i + 1)] = PB[t]; });
  if (root.PLCF && root.PLCF.faults) Object.assign(root.PLCF.faults.PARTS, PARTS);

  // ---------- The plant ----------
  const LOADS = t => [{ k: 'K1', ol: 'OL1', load: 'M1', what: NAMES[t].toUpperCase() + ' CONVEYOR', rating: '0.37 kW  FLA 1.0 A', out: 'O:0/0' }]
    .concat(t === 'mixer' ? [{ k: 'K2', ol: 'OL2', load: 'M2', what: 'MIXER MOTOR', rating: '7.5 kW', out: 'O:0/3' }] : [])
    .concat(t === 'proofer' ? [{ k: 'K2', load: 'HTR1', what: 'PROOFER HEATERS', rating: '6 kW', heater: true, out: 'O:0/1' }] : [])
    .concat(t === 'oven' ? [{ k: 'K2', ol: 'OL2', load: 'M2', what: 'COMBUSTION AIR FAN', rating: '2.2 kW', out: 'O:0/1' }] : [])
    .concat(t === 'cooler' ? [{ k: 'K2', ol: 'OL2', load: 'M2', what: 'COOLING FANS', rating: '1.1 kW', out: 'O:0/1' }] : [])
    .concat(t === 'slicer' ? [{ k: 'K2', ol: 'OL2', load: 'M2', what: 'BLADE MOTOR', rating: '1.5 kW', out: 'O:0/1' }] : [])
    .concat(t === 'palletizer' ? [{ k: 'K2', ol: 'OL2', load: 'M2', what: 'TRAY CONVEYOR', rating: '0.55 kW', out: 'O:0/2' }] : []);
  const PLAN = PK.PLAN;
  function machines() {
    const line = new PK.Line(TYPES, Object.assign({ ext: PLAN.ext }, LINE));
    return TYPES.map((t, i) => ({ id: 'd' + (i + 1), kind: 'station', st: t, mod: 'bakery', name: `${i + 1}: ${NAMES[t]}`, short: NAMES[t], origin: [PLAN.place[i][0], PLAN.place[i][1]], rot: PLAN.place[i][2], turn: PLAN.turns[i] || null, link: PLAN.turns[i] ? 0 : (PLAN.ext[i] || 0),
      io: ioFor(t), wos: WO[t], init: [], good: program(t), loads: LOADS(t), sim: line.stations[i], Sim: WO[t][0].test.Sim, line, air: t === 'bagger' || t === 'mixer' }));
  }
  const counters = m => { const c = PK.counters(m); const inc = m.line.stations.reduce((a, s) => a + (s.incidents || 0), 0); return { a: c.a, bad: c.bad + inc }; };
  const runningOK = (m, b) => { const c = counters(m); return c.bad <= b.bad && c.a >= b.a + 2; };
  function readout(m) {
    const s = m.sim, rows = [];
    if (m.st === 'mixer') { const B = m.plc ? m.plc.B : []; rows.push(['Step', B[1] ? '1 Flour' : B[2] ? '2 Water' : B[3] ? '3 Mixing' : B[4] ? '4 Dividing' : 'Idle'], ['Bowl', (s.flour + s.water).toFixed(1) + ' kg'], ['Water / flour', s.flour > 0.5 ? Math.round(s.water / s.flour * 100) + '%' : '-'], ['Batches', s.batches]); }
    if (m.st === 'proofer') rows.push(['Cabinet', s.temp.toFixed(1) + ' °C', s.temp > 40 ? 'bad' : s.temp < 33 ? 'warm' : ''], ['Heater', s.out[1] ? 'On' : 'Off']);
    if (m.st === 'oven') { const f = s.fsg; rows.push(['Burner (FSG1)', f ? f.text + (f.alarm ? ': press RESET' : '') : 'Standby', f && f.alarm ? 'bad' : ''], ['Flame signal', f ? f.flameV.toFixed(1) + ' V' : '0.0 V', f && f.run && f.flameV < 2 ? 'warm' : ''], ['Oven', s.temp.toFixed(0) + ' °C', s.temp > D.BURN ? 'bad' : s.temp < 200 ? 'warm' : ''], ['Firing rate', Math.round(s.fire) + '%']); }
    if (m.st === 'cooler') rows.push(['Loaf at exit', s.analog()[0] + ' °C'], ['Fans', s.out[1] && !s.flt.fan ? 'Running' : 'Off']);
    if (m.st === 'slicer') rows.push(['Guard', s.guard ? 'Closed' : 'OPEN', s.guard ? '' : 'bad'], ['Blades', Math.round(s.blade * 100) + '% speed']);
    if (m.st === 'bagger') rows.push(['Bags left', s.bags, s.bags < 40 ? 'warm' : '']);
    return rows;
  }

  const api = { BAKERY: { D, TYPES, NAMES, IO, ioFor, DEFS, program, WO, FAULTS, PARTS, machines, counters, runningOK, readout, goodLoaf, loafBad, PLAN, lineToWorld: PK.lineToWorld } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PLCF = Object.assign(root.PLCF || {}, api);
  if (root.PLCF && root.PLCF.PLANTS) { const p = root.PLCF.PLANTS.find(x => x.id === 'bakery'); if (p) p.built = true; }
})(typeof window !== 'undefined' ? window : globalThis);
