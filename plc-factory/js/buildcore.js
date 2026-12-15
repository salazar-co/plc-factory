/* PLC Factory - build-a-machine core: parts, job cards, wiring -> I/O map, and the simulator.
 * DOM-free, runs in Node for tests. Coordinates are local to the build bay, belt along x.
 */
(function (root) {
  'use strict';
  const P = root.PLCF || Object.assign({}, require('./plc.js'));

  const B7 = { X0: -3.1, X1: 3.1, SLOTS: 12, SLOT0: -2.75, PITCH: 0.5, V: 0.4, FEED_X: -2.9, GATE_OFF: 0.2, PUSH_TOL: 0.15, PUSH_S: 0.25, GATE_S: 0.15, DROP_FALL: 0.3, DROP_RELOAD: 0.5, TOTE_TOL: 0.25, PE_W: 0.02 };
  const slotX = i => B7.SLOT0 + B7.PITCH * i;

  // ---------- Parts shelf ----------
  // Each part has wiring points. io: I = sensor or button (input card), O = load (output card).
  const PARTS = {
    motor: { name: 'Belt motor and starter', fixed: true, always: true, blurb: 'Contactor K1 runs the belt motor M1. OL1 protects it.',
      points: [{ k: 'k1', io: 'O', tag: 'M1_RUN', desc: 'Belt motor contactor K1 coil', need: true },
        { k: 'ol', io: 'I', tag: 'OL_OK', desc: 'Motor overload aux contact, NC (ON when healthy)' }] },
    pbs: { name: 'Pushbutton station', fixed: true, blurb: 'START (green, NO), STOP (red, NC) and RESET (blue, NO).',
      points: [{ k: 'start', io: 'I', tag: 'START_PB', desc: 'Start pushbutton, green, wired NO', need: true },
        { k: 'stop', io: 'I', tag: 'STOP_PB', desc: 'Stop pushbutton, red, wired NC (ON when not pressed)', need: true },
        { k: 'reset', io: 'I', tag: 'RESET_PB', desc: 'Reset pushbutton, blue, wired NO' }] },
    stack: { name: 'Stack light', fixed: true, blurb: 'Green, amber and red lamps on a pole.',
      points: [{ k: 'g', io: 'O', tag: 'LT_GREEN', desc: 'Stack light green' }, { k: 'a', io: 'O', tag: 'LT_AMBER', desc: 'Stack light amber' }, { k: 'r', io: 'O', tag: 'LT_RED', desc: 'Stack light red' }] },
    pe: { name: 'Photo-eye', slot: true, blurb: 'Sees a box or tote in its slot.', pre: 'PE',
      points: [{ k: 'sig', io: 'I', tag: '#', desc: 'Photo-eye at slot @, ON when the beam is blocked', need: true }] },
    pusher: { name: 'Pusher cylinder', slot: true, blurb: 'Air cylinder that pushes a box off the belt into the chute. Takes 0.25 s to reach the box.', pre: 'PUSH',
      points: [{ k: 'sol', io: 'O', tag: '#', desc: 'Pusher valve solenoid at slot @, extends the cylinder', need: true },
        { k: 'out', io: 'I', tag: '#_OUT', desc: 'Reed switch, pusher at slot @ fully out' }] },
    gate: { name: 'Stop gate', slot: true, blurb: 'Spring-up gate that holds boxes. Energize to lower it and let a box go.', pre: 'GATE',
      points: [{ k: 'sol', io: 'O', tag: '#', desc: 'Stop gate valve solenoid at slot @, ON lowers the gate', need: true }] },
    dropper: { name: 'Parts dropper', slot: true, blurb: 'Drops one part per stroke of its valve. Needs 0.5 s to reload.', pre: 'DROP',
      points: [{ k: 'sol', io: 'O', tag: '#', desc: 'Parts dropper valve solenoid at slot @, one part per stroke', need: true }] }
  };
  const SLOT_KINDS = ['pe', 'pusher', 'gate', 'dropper'];
  const MECH = ['pusher', 'gate', 'dropper']; // one mechanism per slot; a photo-eye can share

  function emptyLayout() { return { v: 1, parts: [{ uid: 'motor', type: 'motor' }], wires: {} }; }

  // All wiring points of a layout, with tags and descriptions filled in
  function points(layout) {
    const out = [];
    for (const p of layout.parts) {
      const def = PARTS[p.type]; if (!def) continue;
      const tagBase = def.pre ? def.pre + p.n : '';
      for (const pt of def.points) {
        out.push({ key: p.uid + '.' + pt.k, part: p, def, k: pt.k, io: pt.io, need: !!pt.need,
          tag: pt.tag.replace('#', tagBase), desc: pt.desc.replace('@', p.slot !== undefined ? p.slot + 1 : '') });
      }
    }
    return out;
  }
  // Wiring -> PLC I/O map (the same shape as the built-in cells, so the editor and prints just work)
  function ioFrom(layout) {
    const io = {};
    for (const pt of points(layout)) { const a = layout.wires[pt.key]; if (a) io[a] = { tag: pt.tag, desc: pt.desc }; }
    io['B3:0/0'] = { tag: 'RUN', desc: 'Machine in run mode' };
    return io;
  }
  const IN_ADDRS = Array.from({ length: 8 }, (_, i) => 'I:0/' + i), OUT_ADDRS = Array.from({ length: 8 }, (_, i) => 'O:0/' + i);

  function addPart(layout, type, slot) {
    const def = PARTS[type]; if (!def) return 'Unknown part.';
    if (def.fixed) { if (layout.parts.some(p => p.type === type)) return def.name + ' is already in the bay.'; layout.parts.push({ uid: type, type }); return null; }
    if (slot < 0 || slot >= B7.SLOTS) return 'That is off the belt.';
    const here = layout.parts.filter(p => p.slot === slot);
    if (here.some(p => p.type === type)) return 'There is already a ' + def.name.toLowerCase() + ' in slot ' + (slot + 1) + '.';
    if (MECH.includes(type) && here.some(p => MECH.includes(p.type))) return 'Slot ' + (slot + 1) + ' already has a ' + PARTS[here.find(p => MECH.includes(p.type)).type].name.toLowerCase() + '. One mechanism per slot; a photo-eye can share.';
    if (type === 'dropper' && slot < 1) return 'The dropper needs a slot further along the belt.';
    let n = 1; while (layout.parts.some(p => p.type === type && p.n === n)) n++;
    layout.parts.push({ uid: type + n, type, slot, n });
    return null;
  }
  function removePart(layout, uid) {
    const p = layout.parts.find(x => x.uid === uid); if (!p || PARTS[p.type].always) return false;
    layout.parts = layout.parts.filter(x => x !== p);
    for (const k of Object.keys(layout.wires)) if (k.startsWith(uid + '.')) delete layout.wires[k];
    return true;
  }
  function wire(layout, key, addr) {
    const pt = points(layout).find(x => x.key === key); if (!pt) return 'Unknown wire.';
    if (addr && addr[0] !== pt.io) return pt.io === 'I' ? `${pt.tag} is a sensor or button: land its wire on the input card (slot 1).` : `${pt.tag} is a load: land its wire on the output card (slot 2).`;
    if (addr) { for (const k of Object.keys(layout.wires)) if (layout.wires[k] === addr) delete layout.wires[k]; layout.wires[key] = addr; }
    else delete layout.wires[key];
    return null;
  }
  function find(layout, type) { return layout.parts.filter(p => p.type === type).sort((a, b) => a.slot - b.slot); }
  function addrOf(layout, uid, k) { return layout.wires[uid + '.' + k] || null; }

  // ---------- The simulator ----------
  class BuildCell {
    constructor(layout, job, opts) {
      this.layout = layout || emptyLayout(); this.job = job || JOBS[0]; this.opts = opts || {};
      this.pts = points(this.layout);
      this.reset();
    }
    reset() {
      this.items = []; this.parts = []; this.nextId = 1; this.beltPos = 0; this.fedAt = -99; this.fed = 0; this.v = 0;
      this.out = new Array(8).fill(false); this.lights = [false, false, false]; this.dev = {};
      this.startHeld = false; this.stopHeld = false; this.resetHeld = false; this.manual = {}; this.seenOn = {};
      this.feed = true; this.dumped = false; this.t = 0;
      this.passed = 0; this.diverted = 0; this.jams = 0; this.spilled = 0; this.totes = []; this.inspected = 0; this.uninspected = 0; this.divertedIds = []; this.passedIds = [];
      this.mech = {};
      for (const p of this.layout.parts) if (MECH.includes(p.type)) this.mech[p.uid] = { p, x: slotX(p.slot), pos: p.type === 'gate' ? 1 : 0, prev: false, lastDrop: -9 };
      this.faults = {}; this.flt = {}; this.events = []; this._ev = {};
    }
    once(key, cond, msg) { if (cond && !this._ev[key]) { this._ev[key] = true; this.events.push(msg); } if (!cond) this._ev[key] = false; }
    hasAir() { return !this.dumped; }
    get product() { return this.job.product; }
    itemLen() { return this.job.product === 'tote' ? 0.6 : 0.4; }
    peOn(x) { return this.items.some(b => b.state === 'belt' && b.x - b.L / 2 <= x + B7.PE_W && b.x + b.L / 2 >= x - B7.PE_W); }
    pointValue(pt) {
      if (this.manual[pt.key]) return !(pt.k === 'stop' || pt.k === 'ol'); // NC contacts open when operated
      const p = pt.part;
      if (p.type === 'pbs') return pt.k === 'start' ? this.startHeld : pt.k === 'stop' ? !this.stopHeld : this.resetHeld;
      if (p.type === 'motor') return true; // overload healthy
      if (p.type === 'pe') return this.peOn(slotX(p.slot));
      if (p.type === 'pusher') return this.mech[p.uid].pos > 0.95;
      return false;
    }
    inputs() {
      const I = new Array(8).fill(false);
      for (const pt of this.pts) { if (pt.io !== 'I') continue; const a = this.layout.wires[pt.key]; if (a) I[+a.split('/')[1]] = this.pointValue(pt); }
      return I;
    }
    applyOutputs(O) {
      for (let i = 0; i < 8; i++) this.out[i] = !!O[i];
      this.dev = {};
      for (const pt of this.pts) { if (pt.io !== 'O') continue; const a = this.layout.wires[pt.key]; const on = !!(a && O[+a.split('/')[1]]); this.dev[pt.key] = on; if (on) this.seenOn[pt.key] = true; }
      this.lights = [!!this.dev['stack.g'], !!this.dev['stack.a'], !!this.dev['stack.r']];
    }
    running() { return !!this.dev['motor.k1']; }
    sound() { const r = this.running(); return { motor: r ? 0.25 : 0, freq: 88, rattle: r ? 0.09 : 0 }; }
    addItem() {
      const L = this.itemLen();
      if (this.items.some(b => b.state === 'belt' && b.x - b.L / 2 < B7.FEED_X + L / 2 + 0.05)) return false;
      this.items.push({ id: this.nextId++, kind: this.job.product, x: B7.FEED_X, z: 0, y: 0.4, L, state: 'belt', t: 0, shade: Math.random(), hold: 0, held: false, parts: 0 });
      this.fed++;
      return true;
    }
    // Back-compat with the HUD buttons
    get boxes() { return this.items; }
    set boxes(v) { this.items = v; }
    addBox() { return this.addItem(); }
    step(dt) {
      this.t += dt;
      const run = this.running(), air = this.hasAir();
      this.v = run ? B7.V : 0; this.beltPos += this.v * dt;
      // Mechanisms
      for (const uid in this.mech) {
        const m = this.mech[uid], sol = !!this.dev[uid + '.sol'] && air;
        if (m.p.type === 'pusher') {
          const was = m.pos; m.pos = Math.max(0, Math.min(1, m.pos + (sol ? 1 : -1) * dt / B7.PUSH_S));
          if (was < 0.5 && m.pos >= 0.5) {
            const b = this.items.find(b => b.state === 'belt' && Math.abs(b.x - m.x) < b.L / 2 + 0.15);
            if (b && Math.abs(b.x - m.x) <= B7.PUSH_TOL) { b.state = 'div'; b.t = 0; this.diverted++; this.divertedIds.push(b.id); }
            else if (b) { b.state = 'jam'; b.t = 0; this.jams++; this.events.push(`${m.p.type === 'pusher' ? 'PUSH' + m.p.n : ''} hit the edge of a box and knocked it sideways. Time the push so the box is centred on the pusher.`); }
          }
        } else if (m.p.type === 'gate') {
          const want = sol ? 0 : 1, line = m.x + B7.GATE_OFF;
          const over = this.items.some(b => b.state === 'belt' && b.x - b.L / 2 < line - 0.01 && b.x + b.L / 2 > line + 0.01);
          if (want < m.pos || !over) m.pos = Math.max(0, Math.min(1, m.pos + (want > m.pos ? 1 : -1) * dt / B7.GATE_S));
        } else if (m.p.type === 'dropper') {
          if (sol && !m.prev && this.t - m.lastDrop >= B7.DROP_RELOAD) { m.lastDrop = this.t; this.parts.push({ x: m.x, t: 0 }); }
          m.prev = sol;
        }
      }
      // Falling parts
      for (const q of this.parts) {
        q.t += dt;
        if (q.t >= B7.DROP_FALL && !q.done) {
          q.done = true;
          const tote = this.items.find(b => b.state === 'belt' && b.kind === 'tote' && Math.abs(b.x - q.x) <= B7.TOTE_TOL);
          if (tote) tote.parts++; else { this.spilled++; this.once('spill' + Math.floor(this.t), true, 'A part missed the tote and bounced onto the belt.'); }
        }
      }
      this.parts = this.parts.filter(q => q.t < B7.DROP_FALL + 0.4);
      // Items on the belt, front first
      const belt = this.items.filter(b => b.state === 'belt').sort((a, b) => b.x - a.x);
      let ahead = null;
      for (const b of belt) {
        if (b.y > 0) b.y = Math.max(0, b.y - dt * 3);
        let nx = b.x + this.v * dt, blocked = false;
        if (ahead) nx = Math.min(nx, ahead.x - ahead.L / 2 - 0.02 - b.L / 2);
        for (const uid in this.mech) {
          const m = this.mech[uid];
          let line = null;
          if (m.p.type === 'gate' && m.pos > 0.5) line = m.x + B7.GATE_OFF;
          if (m.p.type === 'pusher' && m.pos > 0.5) line = m.x - 0.17; // the pusher plate is across the belt
          if (line !== null && b.x + b.L / 2 <= line + 1e-6 && nx + b.L / 2 > line) { nx = line - b.L / 2; if (m.p.type === 'gate') blocked = true; }
        }
        if (nx < b.x) nx = b.x;
        if (blocked && run) { b.hold += dt; if (b.hold >= 2 && !b.held) b.held = true; }
        b.x = nx; ahead = b;
        if (b.x - b.L / 2 > B7.X1) {
          b.state = 'out'; b.t = 0;
          if (b.kind === 'tote') this.totes.push(b.parts);
          else { this.passed++; this.passedIds.push(b.id); if (find(this.layout, 'gate').length) { if (b.held) this.inspected++; else { this.uninspected++; this.events.push('A box went past the station without its 2 s inspection stop.'); } } }
        }
      }
      for (const b of this.items) {
        if (b.state === 'out') { b.t += dt; b.x += dt * 0.4; b.y = -Math.min(0.6, b.t * b.t * 4); }
        if (b.state === 'div') { b.t += dt; b.z = -Math.min(1.0, b.t * 2.4); b.y = -Math.min(0.5, Math.max(0, b.t - 0.3) ** 2 * 5); }
        if (b.state === 'jam') { b.t += dt; b.z = -0.25; b.rot = 0.5; }
      }
      this.items = this.items.filter(b => b.state === 'belt' || (b.state === 'jam' ? b.t < 2.5 : b.t < 1.2));
      // Infeed
      const limit = this.opts.count !== undefined ? this.opts.count : (this.feedLimit || Infinity);
      if (this.feed && run && this.fed < limit && this.beltPos - this.fedAt >= this.job.gap && this.addItem()) this.fedAt = this.beltPos;
    }
  }

  // ---------- Program helpers (for the answers) ----------
  const c = (op, addr) => ({ op, addr });
  function rung(comment, rows, out, links) {
    const r = { comment, rows: rows.map(row => { const a = new Array(P.COLS).fill(null); row.forEach((x, i) => a[i] = x); return a; }), links: [], out };
    P.normalizeRung(r);
    (links || []).forEach(([k, b]) => r.links[k][b] = true);
    return r;
  }
  function sealIn(L) {
    const st = addrOf(L, 'pbs', 'start'), sp = addrOf(L, 'pbs', 'stop'), ol = addrOf(L, 'motor', 'ol');
    return rung('Start/stop with seal-in', [[c('XIC', st), c('XIC', sp)].concat(ol ? [c('XIC', ol)] : []), [c('XIC', 'B3:0/0')]], { op: 'OTE', addr: 'B3:0/0', pre: 0 }, [[0, 0], [0, 1]]);
  }
  const ote = (comment, rows, addr, links) => rung(comment, rows, { op: 'OTE', addr, pre: 0 }, links);
  function basics(L) {
    if (!addrOf(L, 'pbs', 'start') || !addrOf(L, 'pbs', 'stop')) return 'Wire START and STOP of the pushbutton station first.';
    if (!addrOf(L, 'motor', 'k1')) return 'Wire the motor contactor K1 first.';
    return null;
  }

  // ---------- Job cards ----------
  const startStop = secs => [{ t: 0.5, set: { 0: true } }, { t: 0.8, set: { 0: false } }, { t: secs - 3, set: { 1: true } }, { t: secs - 2.7, set: { 1: false } }];
  const stopWatch = secs => (s, t, O, log) => { if (s.running()) log.ran = true; if (t > secs - 1) log.end = s.running(); };
  function needs(L, list) {
    for (const [type, msg] of list) if (!find(L, type).length) return msg;
    for (const pt of points(L)) if (pt.need && !L.wires[pt.key] && list.some(([t]) => t === pt.part.type)) return `${pt.tag} is not wired. Land its wire on a terminal in the Wiring tab.`;
    return null;
  }

  const JOBS = [
    {
      id: 'b1', num: 'JOB-1', title: 'Stop and inspect every box', product: 'box', gap: 1.5,
      from: 'Quality lab',
      brief: 'A camera above the belt checks each box, but it needs the box standing still for at least 2 seconds. Build a station that stops each box under the camera, holds it for 2 s, then lets it go. One box at a time. Green while the machine runs; amber while a box is being inspected.',
      shelf: ['Belt motor (already in the bay)', 'Pushbutton station', 'Stop gate', 'Photo-eye', 'Stack light'],
      req: ['START/STOP with a seal-in runs the belt (M1_RUN).', 'Every box stops at the gate for at least 2 s, then goes on.', 'Amber on while a box waits at the gate; green while running.', 'STOP stops the belt.'],
      learn: ['A stop gate is spring-up: with no air or no signal it holds the boxes. You energize it to let one go. That is fail-safe: a broken wire stops product instead of letting it run.',
        'The photo-eye sees a box a moment before the box reaches the gate plate, which sits 0.2 m past the slot centre. The box only stands still once it touches the gate, so give the timer a bit extra.',
        'The gate cannot spring back up while a box is sitting on it. It pops up as soon as the gap between two boxes reaches it.'],
      hints: ['Put the stop gate in a slot and a photo-eye in the same slot, so the eye sees the box that is waiting at the gate.', 'Rung: RUN and the photo-eye to TON T4:0 preset 2500. Rung: T4:0/DN to OTE the gate.', 'Amber: RUN, photo-eye, XIO T4:0/DN. Green: RUN.'],
      starter: { version: 1, rungs: [] },
      answerFor(L) {
        const b = basics(L); if (b) return b;
        const g = find(L, 'gate')[0]; if (!g) return 'Place a stop gate first.';
        const pe = find(L, 'pe').find(p => p.slot === g.slot); if (!pe) return 'The answer needs a photo-eye in the same slot as the gate.';
        const peA = addrOf(L, pe.uid, 'sig'), gA = addrOf(L, g.uid, 'sol'); if (!peA || !gA) return 'Wire the photo-eye and the gate first.';
        const R = [sealIn(L), ote('Belt runs with RUN', [[c('XIC', 'B3:0/0')]], addrOf(L, 'motor', 'k1')),
          rung('Inspection time, starts when the eye sees the box', [[c('XIC', 'B3:0/0'), c('XIC', peA)]], { op: 'TON', addr: 'T4:0', pre: 2500 }),
          ote('Time is up: lower the gate', [[c('XIC', 'T4:0/DN')]], gA)];
        const gr = addrOf(L, 'stack', 'g'), am = addrOf(L, 'stack', 'a');
        if (gr) R.push(ote('Green: running', [[c('XIC', 'B3:0/0')]], gr));
        if (am) R.push(ote('Amber: box under inspection', [[c('XIC', 'B3:0/0'), c('XIC', peA), c('XIO', 'T4:0/DN')]], am));
        return { version: 1, rungs: R };
      },
      test: { kind: 'run', seconds: 70, opts: { count: 10 }, script: startStop(70),
        watch: (s, t, O, log) => {
          stopWatch(70)(s, t, O, log);
          const waiting = s.items.some(b => b.state === 'belt' && b.hold > 0.3 && !b.held && s.running());
          if (t > 2 && t < 66) { if (waiting) { log.hw = (log.hw || 0) + 1; if (s.lights[1]) log.ha = (log.ha || 0) + 1; } else { log.nw = (log.nw || 0) + 1; if (s.lights[1]) log.na = (log.na || 0) + 1; } if (s.running()) { log.rs = (log.rs || 0) + 1; if (s.lights[0]) log.rg = (log.rg || 0) + 1; } }
          if (t > 69) log.gEnd = s.lights[0];
        },
        checks: (s, log) => {
          const L = s.layout, n = needs(L, [['pbs', 'Place a pushbutton station.'], ['gate', 'Place a stop gate.'], ['pe', 'Place a photo-eye.'], ['stack', 'Place a stack light: the card asks for green and amber.']]);
          if (n) return [[false, '', n]];
          return [
            [log.ran, 'The belt runs after START', 'The belt never ran. Check the seal-in rung and M1_RUN.'],
            [s.passed >= 8, `${s.passed} boxes went through`, `Only ${s.passed} boxes got through in 70 s. Is the gate letting boxes go?`],
            [s.uninspected === 0, 'Every box stood still at the gate for 2 s', `${s.uninspected} boxes went through without a full 2 s stop.`],
            [log.hw && log.ha / log.hw > 0.8 && (!log.nw || (log.na || 0) / log.nw < 0.2), 'Amber shows the inspection', 'Amber should be on while a box waits at the gate, and off otherwise.'],
            [log.rs && log.rg / log.rs > 0.95 && !log.gEnd, 'Green while running', 'Green should be on while the machine runs and off after STOP.'],
            [!log.end, 'STOP stopped the belt', 'The belt kept running after STOP.']
          ];
        } }
    },
    {
      id: 'b2', num: 'JOB-2', title: 'Divert every third box', product: 'box', gap: 1.2,
      from: 'Shipping',
      brief: 'Shipping wants a sample: every third box goes off the belt into the sample chute; the other two go on to the end. Boxes come every 3 seconds. The pusher must hit the box square in the middle, or it knocks it sideways.',
      shelf: ['Belt motor (already in the bay)', 'Pushbutton station', 'Photo-eye', 'Pusher cylinder'],
      req: ['START/STOP with a seal-in runs the belt.', 'Boxes 3, 6, 9 and 12 go into the chute, the rest to the end.', 'No box knocked sideways.', 'STOP stops the belt.'],
      learn: ['Counting parts with a CTU and resetting the counter when it is done is one of the most common patterns in packaging.',
        'The photo-eye turns on when the front edge of the box reaches it, so the middle of the box is still 0.2 m before the eye. The belt moves 0.4 m/s and the pusher needs 0.25 s to reach the box: a short delay timer lines it up.',
        'Mounting the eye a little upstream of the pusher and timing the push is how real diverters work.'],
      hints: ['Put the photo-eye in the same slot as the pusher. Rung: photo-eye to CTU C5:0 preset 3.', 'Rung: C5:0/DN and the photo-eye to TON T4:0 preset 400. Rung: T4:0/DN to OTE the pusher.', 'Reset the counter only once the third box has left the eye: C5:0/DN and XIO the eye to RES C5:0. If you reset it as soon as you push, the pusher pulls back before it reaches the box.'],
      starter: { version: 1, rungs: [] },
      answerFor(L) {
        const b = basics(L); if (b) return b;
        const pu = find(L, 'pusher')[0]; if (!pu) return 'Place a pusher first.';
        const pe = find(L, 'pe').find(p => p.slot === pu.slot); if (!pe) return 'The answer needs a photo-eye in the same slot as the pusher.';
        const peA = addrOf(L, pe.uid, 'sig'), sol = addrOf(L, pu.uid, 'sol'); if (!peA || !sol) return 'Wire the photo-eye and the pusher first.';
        return { version: 1, rungs: [sealIn(L), ote('Belt runs with RUN', [[c('XIC', 'B3:0/0')]], addrOf(L, 'motor', 'k1')),
          rung('Count boxes at the eye', [[c('XIC', 'B3:0/0'), c('XIC', peA)]], { op: 'CTU', addr: 'C5:0', pre: 3 }),
          rung('Third box: wait until it is centred', [[c('XIC', 'C5:0/DN'), c('XIC', peA)]], { op: 'TON', addr: 'T4:0', pre: 400 }),
          ote('Push it off', [[c('XIC', 'T4:0/DN')]], sol),
          rung('Third box has gone: start counting again', [[c('XIC', 'C5:0/DN'), c('XIO', peA)]], { op: 'RES', addr: 'C5:0', pre: 0 })] };
      },
      test: { kind: 'run', seconds: 60, opts: { count: 12 }, script: startStop(60), watch: stopWatch(60),
        checks: (s, log) => {
          const L = s.layout, n = needs(L, [['pbs', 'Place a pushbutton station.'], ['pusher', 'Place a pusher cylinder.'], ['pe', 'Place a photo-eye.']]);
          if (n) return [[false, '', n]];
          const want = [3, 6, 9, 12], got = s.divertedIds.slice().sort((a, b) => a - b);
          const wrong = got.filter(id => id % 3 !== 0), missed = want.filter(id => !got.includes(id) && s.fed >= id);
          return [
            [log.ran, 'The belt runs after START', 'The belt never ran. Check the seal-in rung and M1_RUN.'],
            [s.jams === 0, 'Every push hit the box square', `${s.jams} boxes were knocked sideways: the pusher hit the edge. Change the delay before the push.`],
            [!wrong.length, 'Only every third box was diverted', `Box${wrong.length > 1 ? 'es' : ''} ${wrong.join(', ')} went into the chute, but only boxes 3, 6, 9 and 12 should.`],
            [!missed.length && s.fed >= 12, 'Boxes 3, 6, 9 and 12 went into the chute', `Box${missed.length > 1 ? 'es' : ''} ${missed.join(', ')} should have gone into the chute.`],
            [!log.end, 'STOP stopped the belt', 'The belt kept running after STOP.']
          ];
        } }
    },
    {
      id: 'b3', num: 'JOB-3', title: 'Fill a tote with 10 parts, then index', product: 'tote', gap: 1.6,
      from: 'Assembly',
      brief: 'Empty totes ride down the belt. Stop each tote under the parts dropper, drop exactly 10 parts into it, then index: run the belt until the next tote arrives. No parts on the floor.',
      shelf: ['Belt motor (already in the bay)', 'Pushbutton station', 'Parts dropper', 'Photo-eye', 'Stack light (optional)'],
      req: ['START/STOP with a seal-in.', 'Each tote stops under the dropper and gets exactly 10 parts.', 'No part misses a tote.', 'At least 3 full totes leave the belt; STOP stops the belt.'],
      learn: ['The belt stops the moment the photo-eye sees the front of the tote. If the eye is in the dropper\'s slot, the tote stops with its front edge under the dropper and the parts miss. Move the eye one slot further on.',
        'A dropper needs one stroke per part: on, then off, then on again. Two timers that restart each other make a pulse generator, often called a flasher.',
        'A part takes 0.3 s to fall. If the belt starts the moment the 10th stroke is counted, the last part lands on the belt. Wait half a second first.',
        'Reset the counter when the full tote has left the eye, ready for the next one.'],
      hints: ['Put the photo-eye one slot after the dropper. Rung: C5:0/DN to TON T4:2 preset 500. Belt rung: RUN and (XIO eye, or T4:2/DN) to M1_RUN.', 'Flasher: RUN, eye, XIO C5:0/DN, XIO T4:1/DN to TON T4:0 400. T4:0/DN to TON T4:1 400. T4:0/DN to OTE the dropper.', 'T4:0/DN to CTU C5:0 preset 10. XIO eye to RES C5:0.'],
      starter: { version: 1, rungs: [] },
      answerFor(L) {
        const b = basics(L); if (b) return b;
        const d = find(L, 'dropper')[0]; if (!d) return 'Place a parts dropper first.';
        const pe = find(L, 'pe').find(p => p.slot === d.slot + 1); if (!pe) return 'The answer needs a photo-eye one slot after the dropper.';
        const peA = addrOf(L, pe.uid, 'sig'), sol = addrOf(L, d.uid, 'sol'); if (!peA || !sol) return 'Wire the photo-eye and the dropper first.';
        const R = [sealIn(L), ote('Belt runs unless a tote is waiting to be filled', [[c('XIC', 'B3:0/0'), c('XIO', peA)], [null, c('XIC', 'T4:2/DN')]], addrOf(L, 'motor', 'k1'), [[0, 1], [0, 2]]),
          rung('Tote full: let the last part land', [[c('XIC', 'C5:0/DN')]], { op: 'TON', addr: 'T4:2', pre: 500 }),
          rung('Flasher on-time', [[c('XIC', 'B3:0/0'), c('XIC', peA), c('XIO', 'C5:0/DN'), c('XIO', 'T4:1/DN')]], { op: 'TON', addr: 'T4:0', pre: 400 }),
          rung('Flasher off-time', [[c('XIC', 'T4:0/DN')]], { op: 'TON', addr: 'T4:1', pre: 400 }),
          ote('One stroke of the dropper', [[c('XIC', 'T4:0/DN')]], sol),
          rung('Count the parts', [[c('XIC', 'T4:0/DN')]], { op: 'CTU', addr: 'C5:0', pre: 10 }),
          rung('Full tote has left: reset the count', [[c('XIO', peA)]], { op: 'RES', addr: 'C5:0', pre: 0 })];
        const gr = addrOf(L, 'stack', 'g'); if (gr) R.push(ote('Green: running', [[c('XIC', 'B3:0/0')]], gr));
        return { version: 1, rungs: R };
      },
      test: { kind: 'run', seconds: 80, opts: { count: 5 }, script: startStop(80), watch: stopWatch(80),
        checks: (s, log) => {
          const L = s.layout, n = needs(L, [['pbs', 'Place a pushbutton station.'], ['dropper', 'Place a parts dropper.'], ['pe', 'Place a photo-eye.']]);
          if (n) return [[false, '', n]];
          const bad = s.totes.filter(k => k !== 10);
          return [
            [log.ran, 'The belt runs after START', 'The belt never ran. Check the seal-in rung and M1_RUN.'],
            [s.spilled === 0, 'No parts on the floor', `${s.spilled} parts missed the totes. Does the tote stop right under the dropper?`],
            [!bad.length, 'Every tote had exactly 10 parts', `Totes left with ${bad.join(', ')} parts instead of 10.`],
            [s.totes.length >= 3, `${s.totes.length} full totes left the belt`, `Only ${s.totes.length} totes left the belt in 80 s.`],
            [!log.end, 'STOP stopped the belt', 'The belt kept running after STOP.']
          ];
        } }
    }
  ];
  // Work-order view of a job (the terminal's Work orders tab shows these for the build bay)
  for (const j of JOBS) j.test.Sim = null;

  // Run a job card's test against a program and a layout (opts.trace: record it for the test timeline, see trace.js)
  function runJob(program, job, layout, opts) {
    const runs = [job.test], lines = [], T = opts && opts.trace && P.trace ? { runs: [] } : null;
    for (const run of runs) {
      const plc = new P.PLC(); plc.load(program);
      const sim = new BuildCell(layout, job, run.opts); const log = {};
      const script = (run.script || []).slice().sort((a, b) => a.t - b.t); let si = 0;
      const keys = { 0: 'startHeld', 1: 'stopHeld', 10: 'resetHeld' };
      const n = Math.round(run.seconds * 100);
      const rec = T ? P.trace.recorder(plc, { name: run.name, seconds: run.seconds }) : null;
      for (let i = 0; i < n; i++) {
        const t = i / 100;
        while (si < script.length && script[si].t <= t + 1e-9) { const st = script[si++]; if (st.set) for (const k in st.set) sim[keys[k]] = st.set[k]; }
        plc.setInputs(sim.inputs()); if (rec) rec.before(plc); plc.scan(10); if (rec) rec.after(plc);
        sim.applyOutputs(plc.O); sim.step(0.01);
        if (run.watch) run.watch(sim, Math.round(t * 100) / 100, plc.O, log);
        if (rec) rec.check(() => run.checks(sim, log));
      }
      const res = run.checks(sim, log); let failed = -1;
      for (let k = 0; k < res.length; k++) { const [ok, yes, no] = res[k]; lines.push({ pass: !!ok, text: ok ? yes : no }); if (!ok) { failed = k; break; } }
      if (rec) T.runs.push(rec.end(failed, failed >= 0 ? res[failed][2] : ''));
      const r = { pass: failed < 0, lines, sim }; if (T) r.trace = T;
      return r;
    }
    return { pass: true, lines };
  }

  const api = { BUILD: B7, BUILD_PARTS: PARTS, BUILD_JOBS: JOBS, SLOT_KINDS, BuildCell, buildCore: { slotX, emptyLayout, points, ioFrom, addPart, removePart, wire, find, addrOf, runJob, IN_ADDRS, OUT_ADDRS } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PLCF = Object.assign(root.PLCF || {}, api);
})(typeof window !== 'undefined' ? window : globalThis);
