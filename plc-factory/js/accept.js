/* PLC Factory - step 6, Part 6c: the acceptance run. DOM-free (the game and the Node tests both load it).
 * Before a new line goes into production it runs a shift at its target rate while the customer watches. Here that is
 * one game shift (15 minutes of play), started from the central HMI, measured at the filler: a bottling line is designed
 * around its filler, the key machine (the machines before it a little faster to keep it fed, the ones after it faster
 * to take its bottles away), so the line makes what its filler fills. Scored on OEE = Availability x Performance x
 * Quality over the planned time:
 *  - Availability = run time / planned time. Every stop of the filler of STOP_S or more is stop time, whatever stopped
 *    it; the report follows the line from the filler to the machine that held it up.
 *  - Performance = takt x bottles filled / run time (takt = the shift / your target), at most 100%: the short waits,
 *    and a line slower than your target.
 *  - Quality = good / filled. Not good: filled outside 3% of its size, filled with the drink outside QA's band (TT-101,
 *    with your product piping), or later rejected by the camera, dropped or crushed.
 * Pass at OEE PASS or more. A passed run with nothing temporary left on the job board puts the factory in production
 * (save.factory.prod); a change to the line after that takes it out of production until the next passed run.
 * Exposes PLCF.ACCEPT: start, tick, now (the numbers so far), result, stateOf, stock, blockers, prodKey, pass, boot,
 * row, normSave.
 */
(function (root) {
  'use strict';
  const P = root.PLCF || {};
  const BT = () => P.BOTTLE, FAC = () => P.FACTORY;

  const STOP_S = 10;              // a stop this long or longer counts against availability; shorter ones show in performance
  const PASS = 0.85;              // OEE: "world class" for discrete manufacturing
  const QA = { lo: 2.0, hi: 6.0 }; // the drink at the filler, degrees C (the same band as UCP-1's TIC-101, Part 5b)
  const shiftS = () => (FAC() ? FAC().SHIFT_S : 900);
  const NAME = { unscrambler: 'unscrambler', rinser: 'rinser', filler: 'filler', capper: 'capper', blabeler: 'bottle labeler', casepacker: 'case packer', palletizer: 'palletizer', fillcap: 'filler-capper', accum: 'accumulation table', checkw: 'checkweigher' };
  // (Part 6d) the key machine is the one that fills: the filler, or the filler-capper monoblock
  const isKey = m => m.st === 'filler' || m.st === 'fillcap';
  const keyName = kt => (kt === 'fillcap' ? 'filler-capper' : 'filler');
  const nameOf = m => NAME[m.st] || (m.short || m.name || 'machine').toLowerCase();
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const SUPPLY = { hopper: 'its bottle hopper is empty', caps: 'its cap chute is empty', labels: 'it is out of labels', cases: 'its case magazine is empty' };
  const BAD = { weight: 'filled outside 3% of its size', temp: `filled with the drink outside ${QA.lo}-${QA.hi} °C`, rej: 'rejected by the camera', drop: 'dropped', crush: 'crushed' };
  const pct = v => Math.round(v * 100) + '%';
  const START_UP = 'Start-up: the first bottles on their way from the unscrambler', SOFT = /: running, but not /;
  const mmss = s => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const lineOf = M => M.filter(m => m.kind !== 'utility' && m.sim && m.sim.line);
  let seq = 0;

  // ---------- What a machine is doing ----------
  // Why it can't run at all, in a few words (null when nothing stops it)
  function downWhy(m) {
    const s = m.sim, plc = m.plc;
    if (m.loto && !m.loto.power) return m.loto.lock ? 'it is locked out' : 'its main disconnect is off';
    if (plc && plc.mode === 'FAULT') return 'its controller is faulted';
    if (plc && plc.mode !== 'RUN') return 'its controller is in PROG';
    const SF = P.safety, sf = SF && SF.has && SF.has(m) ? SF.status(m) : null;
    if (sf && !sf.ok) return sf.short === 'RESET' ? 'its safety circuit waits for RESET' : 'its safety circuit is open';
    if (s.jam) return 'it is jammed';
    const d = BT() && BT().DEFS[m.st]; if (d && d.refill && s[d.refill[0]] === 0) return SUPPLY[d.refill[0]] || 'it ran out';
    if (s.lights && s.lights.length > 2 && s.lights[2]) return 'its red light is on';
    return null;
  }
  const inSection = s => s.line.items.filter(b => b.state === 'belt' && b.x >= s.x0 && b.x < s.x1);
  // { k: 'down' | 'stopped' | 'starved' | 'blocked' | 'run', t } for any machine on the line. The key machine counts
  // as running while it moves bottles or fills one (an index filler stops its belt to fill).
  const RUN = { k: 'run', t: 'running' }, STOPPED = { k: 'stopped', t: 'stopped (STOP pressed, or not started)' };
  const STARVED = { k: 'starved', t: 'starved: no bottles coming in' }, BLOCKED = { k: 'blocked', t: 'blocked: the next machine is not ready' };
  // in run mode: the green light (a machine waiting on its neighbours keeps it on)
  const green = s => !!(s.lights && s.lights[0]);
  function stateOf(m) {
    const w = downWhy(m); if (w) return { k: 'down', t: w };
    const s = m.sim, belt = !!(s.out && s.out[0]), items = inSection(s), busy = items.some(b => b.filling);
    if (busy || (belt && items.length)) return RUN;
    if (belt && s.idx > 0) return STARVED;
    if (!belt && items.length && s.dsReady && !s.dsReady()) return BLOCKED;
    if (!belt && !green(s)) return STOPPED;
    return RUN;
  }
  // The key machine, by what it fills: running while a valve fills or an empty bottle is on its way to one; starved
  // once it has no empty bottle left (the filled ones queued on its outfeed don't count); blocked when it holds its
  // empty bottles because the next machine is not ready
  function keyState(m) {
    const w = downWhy(m); if (w) return { k: 'down', t: w };
    const s = m.sim, belt = !!(s.out && s.out[0]), items = inSection(s);
    if (items.some(b => b.filling)) return RUN;
    if (!belt && !green(s)) return STOPPED;
    if (!items.some(b => !b.checked && !(b.fill > 0))) return STARVED;
    if (!belt && s.dsReady && !s.dsReady()) return BLOCKED;
    return RUN;
  }
  // Who held the key machine up: follow the line from it (upstream when starved, downstream when blocked) to the first
  // machine that is not just waiting on its neighbour
  function causeOf(L, i, st) {
    if (st.k === 'down' || st.k === 'stopped') return `${cap(nameOf(L[i]))}: ${st.t}`;
    const dir = st.k === 'starved' ? -1 : 1;
    for (let j = i + dir; j >= 0 && j < L.length; j += dir) {
      const s2 = stateOf(L[j]);
      if (s2.k === st.k) continue;
      if (s2.k === 'down' || s2.k === 'stopped') return `${cap(nameOf(L[j]))}: ${s2.t}`;
      return `${cap(nameOf(L[j]))}: running, but ${dir < 0 ? 'not feeding' : 'not taking bottles'} fast enough`;
    }
    return `${cap(nameOf(L[i]))}: ${st.t}`;
  }

  // ---------- The run ----------
  // Every machine stocked for the shift: the hopper, the caps, the labels and the case blanks full (as the operators
  // load them before a run)
  function stock(M) {
    const D = BT() ? BT().DEFS : {};
    for (const m of lineOf(M)) { const d = D[m.st]; if (d && d.refill) m.sim[d.refill[0]] = d.refill[1]; }
  }
  function start(f, M, opts) {
    const L = lineOf(M), key = L.find(isKey); if (!f || !key || !f.rate) return null;
    const line = key.sim.line, o = opts || {}, cold = !line.items.some(b => b.kind === 'bottle');
    for (const b of line.items) if (b.kind === 'bottle' && b.checked) b.accRun = 0; // filled before the run: not counted
    if (o.stock !== false) stock(M);
    return { id: ++seq, at: Date.now(), key: prodKey(f), kt: key.st, cold, T: o.T || shiftS(), t: 0, rate: f.rate, takt: shiftS() / f.rate, filled: 0,
      bad: { weight: 0, temp: 0, rej: 0, drop: 0, crush: 0 }, stops: [], cur: null, stopT: 0, shortT: 0, done: false };
  }
  function close(R) {
    const c = R.cur; R.cur = null; if (!c) return;
    const d = R.t - c.t0;
    // what stopped it: a machine down or stopped (or the start-up) over one that was only slow, even if the slow part
    // took longer (the line refilling after a stop belongs to that stop)
    if (d >= STOP_S) {
      R.stopT += d;
      const ks = Object.keys(c.why).sort((a, b) => c.why[b] - c.why[a]), hard = ks.filter(k => !SOFT.test(k) && c.why[k] >= 1);
      R.stops.push({ t0: c.t0, d, k: c.k, why: hard[0] || ks[0] || c.k });
    }
    else R.shortT += d;
  }
  function tick(R, M, dt) {
    if (!R || R.done) return R;
    const L = lineOf(M), i = L.findIndex(isKey); if (i < 0) return R;
    const s = L[i].sim, line = s.line, B = BT();
    R.t = Math.min(R.T, R.t + dt);
    const st = keyState(L[i]);
    if (st.k !== 'run') {
      if (!R.cur) R.cur = { t0: R.t - dt, k: st.k, why: {} };
      const w = st.k === 'starved' && R.cold && !R.filled ? START_UP : causeOf(L, i, st);
      R.cur.why[w] = (R.cur.why[w] || 0) + dt; R.cur.now = w;
    } else if (R.cur) close(R);
    const T = line.product && line.product.drinkT ? line.product.drinkT() : null;
    for (const b of line.items) {
      if (b.kind !== 'bottle') continue;
      if (b.checked && b.accRun === undefined) {
        b.accRun = R.id; R.filled++;
        const w = B && !B.fillOK(b) ? 'weight' : T !== null && (T < QA.lo || T > QA.hi) ? 'temp' : null;
        if (w) { b.accBad = w; R.bad[w]++; }
      } else if (b.accRun === R.id && !b.accBad) {
        const w = b.state === 'rej' ? 'rej' : b.state === 'drop' ? 'drop' : b.crushed ? 'crush' : null;
        if (w) { b.accBad = w; R.bad[w]++; }
      }
    }
    if (R.t >= R.T) { close(R); R.done = true; R.res = result(R); }
    return R;
  }
  // The numbers so far (or at the end): planned time = the time run so far
  function now(R) {
    const plan = Math.max(R.t, 1e-6), open = R.cur && R.t - R.cur.t0 >= STOP_S ? R.t - R.cur.t0 : 0;
    const stopT = R.stopT + open, run = Math.max(0, plan - stopT);
    const nBad = Object.values(R.bad).reduce((a, b) => a + b, 0), good = Math.max(0, R.filled - nBad);
    const a = R.t > 0 ? run / plan : 0, p = run > 0 ? Math.min(1, R.takt * R.filled / run) : 0, q = R.filled ? good / R.filled : 0;
    return { t: R.t, T: R.T, a, p, q, oee: a * p * q, filled: R.filled, good, nBad, pace: R.t / R.takt, stopT, shortT: R.shortT, run };
  }
  function result(R) {
    const n = now(R), by = {};
    for (const x of R.stops) { const k = x.why; by[k] = by[k] || { why: k, d: 0, n: 0 }; by[k].d += x.d; by[k].n++; }
    const causes = Object.values(by).sort((a, b) => b.d - a.d).slice(0, 4).map(c => ({ why: c.why, d: Math.round(c.d), n: c.n }));
    const bad = {}; for (const k in R.bad) if (R.bad[k]) bad[k] = R.bad[k];
    return { pass: n.oee >= PASS, oee: n.oee, a: n.a, p: n.p, q: n.q, filled: n.filled, good: n.good, target: Math.round(R.T / R.takt), rate: R.rate,
      stopT: Math.round(n.stopT), shortT: Math.round(n.shortT), causes, bad, T: R.T, kt: R.kt === 'fillcap' ? 'fillcap' : 'filler' };
  }
  // What the report says, line by line
  function lines(res) {
    const out = [];
    out.push(`${res.pass ? 'Passed' : 'Failed'}: OEE ${pct(res.oee)} (${pct(PASS)} needed) = availability ${pct(res.a)} x performance ${pct(res.p)} x quality ${pct(res.q)}.`);
    const K = keyName(res.kt);
    out.push(`The ${K} filled ${res.filled} bottles in ${mmss(res.T)}; your target is ${res.target} (${res.rate} a shift), and ${res.good} of them were good.`);
    out.push(res.stopT ? `Availability: the ${K} stood ${mmss(res.stopT)} in stops of ${STOP_S} s or more. ${res.causes.map(c => `${c.why} (${mmss(c.d)}${c.n > 1 ? `, ${c.n} times` : ''})`).join('; ')}.`
      : `Availability: no stop of ${STOP_S} s or more.`);
    out.push(res.p >= 0.995 ? 'Performance: it kept up with your target pace while it ran.'
      : `Performance: while it ran it filled at ${pct(res.p)} of your target pace${res.shortT ? `, with ${mmss(res.shortT)} of short waits` : ''}. A line slower than its target shows here: faster heads (Plan it) or a lower target (the job board).`);
    const b = Object.keys(res.bad);
    out.push(b.length ? `Quality: ${b.map(k => `${res.bad[k]} ${BAD[k]}`).join(', ')}.` : 'Quality: every bottle it filled was good.');
    return out;
  }

  // ---------- Production ----------
  // Rows of the job board that still say temporary or not in service (the acceptance run's own row aside)
  function blockers(f) {
    const F = FAC(); if (!F || !f) return [];
    // a layout change that is only planned is not a change on the line: what runs is what was built
    return F.readout(f).filter(r => r && r[2] === 'warm' && r[0] !== ROW && !(r[0] === 'Layout' && /^Built/.test(r[1]))).map(r => `${r[0]}: ${r[1]}`);
  }
  // A fingerprint of the line as it is in service: the layout, your machines, and every system's installed plan and
  // test stamp. Any change to them gives another key, so a factory in production goes out of it until the next run.
  function prodKey(f) {
    if (!f) return '';
    const sl = x => (x && x.installed ? JSON.stringify(x.installed) + '@' + (x.test ? x.test.at : '') : '');
    const per = o => (o ? Object.keys(o).sort().map(k => k + '=' + sl(o[k])).join(',') : '');
    // (Part 7a) your machines by type in a fixed order: the save puts them in its own order when it is read again, and a
    // machine between others (the table, the checkweigher) is installed out of that order
    const inst = f.installed ? Object.keys(f.installed).sort().map(k => [k, f.installed[k]]) : null;
    const parts = [JSON.stringify(f.layout || null), JSON.stringify(inst), f.rate, f.size,
      ['product', 'air', 'sump'].map(k => sl(f.pipes && f.pipes[k])).join(','), per(f.panels), sl(f.power), per(f.safety), sl(f.net), sl(f.link),
      f.progs ? Object.keys(f.progs).sort().map(k => k + '=' + f.progs[k].key + '@' + f.progs[k].at).join(',') : ''];
    let h = 5381; const s = parts.join('|');
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
  }
  // Save a finished run: f.accept, and production when it passed with nothing temporary left
  function pass(f, res) {
    const left = blockers(f);
    f.accept = { at: Date.now(), pass: !!res.pass, oee: res.oee, a: res.a, p: res.p, q: res.q, filled: res.filled, good: res.good, target: res.target,
      rate: res.rate, T: res.T, stopT: res.stopT, shortT: res.shortT, causes: res.causes, bad: res.bad, left: left.slice(0, 12) };
    if (res.pass && !left.length) f.prod = { at: f.accept.at, key: prodKey(f), oee: res.oee };
    return { prod: !!(res.pass && !left.length), left };
  }
  // At boot: a factory whose line changed since its run is out of production (null when nothing changed)
  function boot(f) {
    if (!f || !f.prod) return null;
    const left = blockers(f);
    if (f.prod.key === prodKey(f) && !left.length) return null;
    delete f.prod;
    return left.length ? `Your factory is out of production: ${left[0]}. Fix it, then run the acceptance run again (central HMI).`
      : 'Your factory is out of production: the line changed since its acceptance run. Run it again (central HMI) to go back into production.';
  }
  const ROW = 'Production';
  // (what is still temporary is counted now, not when the run ended: blockers reads the job board, this row included,
  // so the row skips the count while blockers asks for it)
  let inRow = false;
  function row(f) {
    if (!f || !f.layout) return null;
    if (f.prod) return [ROW, `In production: acceptance run passed, OEE ${pct(f.prod.oee || 0)}`];
    const a = f.accept;
    if (!a) return [ROW, 'Not yet: run the acceptance run (central HMI)', 'warm'];
    if (!a.pass) return [ROW, `Acceptance run failed: OEE ${pct(a.oee)} (${pct(PASS)} needed)`, 'warm'];
    if (inRow) return [ROW, 'Acceptance run passed, but not in production', 'warm'];
    let n = 0; inRow = true; try { n = blockers(f).length; } finally { inRow = false; }
    return [ROW, `Acceptance run passed (OEE ${pct(a.oee)}), but not in production: ${n ? n + ' still temporary' : 'run it again'}`, 'warm'];
  }
  // A saved factory: accept and prod cleaned up
  function normSave(out) {
    const n = v => (typeof v === 'number' && isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);
    const a = out.accept;
    const T = (FAC() && FAC().SHIFT_S) || 900;
    if (a && typeof a === 'object' && typeof a.at === 'number') out.accept = { at: a.at, pass: !!a.pass, oee: n(a.oee), a: n(a.a), p: n(a.p), q: n(a.q), filled: a.filled | 0, good: a.good | 0, target: a.target | 0,
      rate: a.rate | 0, T: a.T > 0 ? Math.min(a.T | 0, 3600) : T, stopT: Math.max(0, a.stopT | 0), shortT: Math.max(0, a.shortT | 0),
      causes: Array.isArray(a.causes) ? a.causes.slice(0, 4).filter(c => c && typeof c.why === 'string').map(c => ({ why: c.why, d: c.d | 0, n: c.n | 0 })) : [],
      bad: a.bad && typeof a.bad === 'object' ? Object.fromEntries(Object.keys(BAD).filter(k => a.bad[k] > 0).map(k => [k, a.bad[k] | 0])) : {},
      left: Array.isArray(a.left) ? a.left.filter(x => typeof x === 'string').slice(0, 12) : [], kt: a.kt === 'fillcap' ? 'fillcap' : 'filler' };
    else delete out.accept;
    const p = out.prod;
    if (p && typeof p === 'object' && typeof p.key === 'string' && typeof p.at === 'number') out.prod = { at: p.at, key: p.key, oee: n(p.oee) };
    else delete out.prod;
    return out;
  }

  // (Part 6d) the key machine of a layout: the filler, or the filler-capper of a monoblock line
  const keyOf = f => { const L = f && (f.layout || f.plan); return L && L.mono ? 'filler-capper' : 'filler'; };
  const ACCEPT = { STOP_S, PASS, QA, BAD, ROW, keyName, keyOf, start, tick, now, result, lines, stateOf, keyState, causeOf, downWhy, stock, blockers, prodKey, pass, boot, row, normSave, mmss, pct };
  P.ACCEPT = ACCEPT;
  if (typeof module !== 'undefined' && module.exports) module.exports = { ACCEPT };
})(typeof window !== 'undefined' ? window : globalThis);
