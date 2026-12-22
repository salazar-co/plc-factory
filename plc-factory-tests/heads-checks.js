// Checks on the faster heads (step 6 Part 4b: bottling.js inline heads, machinekit.js models, factory.js, piping.js, panel.js),
// without the 3D game:
//  - the head models: fillers with 1, 2 or 4 fill valves and cappers with 1 or 2 chucks, rising in price; the extra I/O
//    goes on spare points of the same three cards (no point used twice); the maker's inline programs read every tag
//  - a saved inline build is cleaned up (model kept, head clamped to its range, a one-valve job on a 2-valve head goes
//    spare), and the one-valve builds are unchanged (no model in the save)
//  - the bench: the maker's drawing of each model passes for both sizes, the fast ones well above the stand-in; the
//    one-valve filler and capper bench exactly as before; a gate in the wrong place or no exit eye fails for the right reason
//  - the line: a fast filler and a twin capper make about 65 bottles a minute with no bad cases (the case packer's zone
//    timer only runs while its belt runs, so a pause can't pack 5 and 7); the layout note and the OEE pace follow the heads
//  - piping: the water test opens every fill valve; the one-valve piping can't feed 4 valves; the suggestion sizes the pump,
//    pipe and exchanger for the filler and passes for 1, 2 and 4 valves; changing the filler's valves needs a new water test
//  - your panels: the maker's drawing for each fast head wires every new point and benches as the maker's panel
'use strict';

module.exports = function headsChecks(P, check) {
  const G = 'heads', F = P.FACTORY, MK = P.MK, BT = P.BOTTLE, PI = P.PIPE, PN = P.PANEL, FL = P.faults;
  if (!MK || !MK.MODELS) { check(G, 'machinekit models', false, 'MK.MODELS is missing'); return; }
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b), clone = o => JSON.parse(JSON.stringify(o));
  const sug = F.suggest({ product: 'bottles' });
  const job = (size, rate, models) => { const f = F.norm({ v: 1, name: 'T', product: 'bottles', size, rate, layout: sug }); f.installed = {}; for (const t in models || {}) f.installed[t] = MK.makerBuild(t, models[t]); return F.norm(f); };

  // ---------- The models and their I/O ----------
  const bad = [];
  const fm = MK.MODELS.filler.map(h => h.id + ':' + h.n), cm = MK.MODELS.capper.map(h => h.id + ':' + h.n);
  if (fm.join() !== 'v1:1,v2:2,v4:4' || cm.join() !== 'c1:1,c2:2') bad.push('models ' + fm + ' / ' + cm);
  for (const t of ['filler', 'capper']) MK.MODELS[t].forEach((h, i, a) => { if (i && !(h.price > a[i - 1].price)) bad.push(t + ' prices'); if (i && (!h.inline || h.min > h.x || h.max < h.x)) bad.push(t + ' ' + h.id + ' range'); });
  if (MK.TYPES.some(t => !['filler', 'capper', 'accum', 'checkw'].includes(t) && MK.MODELS[t].length !== 1) || MK.MODELS.accum.length !== 2 || MK.MODELS.checkw.length !== 2) bad.push('other machines have models');
  const io = {};
  for (const [t, n] of [['filler', 2], ['filler', 4], ['capper', 2]]) {
    const map = BT.ioFor(t, n), addrs = Object.keys(map), tags = Object.values(map).map(x => x.tag);
    io[t + n] = map;
    if (new Set(tags).size !== tags.length) bad.push(`${t}${n}: a tag twice`);
    if (addrs.some(a => !/^(I:0\/([0-9]|1[0-5])|O:0\/([0-9]|1[0-5])|I:1\.[0-7]|B3:0\/([0-9]|1[0-5]))$/.test(a))) bad.push(`${t}${n}: a point off the three cards ${addrs.join()}`);
    for (let k = 1; k <= n; k++) {
      const out = t === 'filler' ? 'FILL' + k : 'CHUCK' + k, inp = t === 'filler' ? 'WEIGHT' + k : 'TORQUE_OK' + k;
      if (!tags.includes(out) || !tags.includes(inp)) bad.push(`${t}${n}: no ${out} or ${inp}`);
    }
    ['IN_GATE', 'OUT_GATE', 'PE_COUNT', 'ZONE_FULL', 'PE_OUT'].forEach(g => { if (!tags.includes(g)) bad.push(`${t}${n}: no ${g}`); });
    // the maker's program reads and writes only these tags' addresses (and its own bits)
    const prog = BT.program(t, { n }), used = JSON.stringify(prog).match(/"[IO]:[01][./]\d+"/g) || [];
    const off = [...new Set(used.map(x => x.slice(1, -1)))].filter(a => !map[a] && !/^O:1\./.test(a));
    if (off.length) bad.push(`${t}${n} program uses ${off.join()}`);
  }
  const stand = BT.ioFor('filler');
  check(G, 'models and their I/O', !bad.length && eq(BT.ioFor('filler', 1), stand),
    bad.length ? bad.join('; ') : `fillers 1/2/4 valves ($${MK.MODELS.filler.map(h => h.price / 1000).join('k/$')}k), cappers 1/2 chucks; FILL2 ${Object.keys(io.filler2).find(a => io.filler2[a].tag === 'FILL2')}, FILL4 ${Object.keys(io.filler4).find(a => io.filler4[a].tag === 'FILL4')}, WEIGHT4 ${Object.keys(io.filler4).find(a => io.filler4[a].tag === 'WEIGHT4')}, TORQUE_OK2 ${Object.keys(io.capper2).find(a => io.capper2[a].tag === 'TORQUE_OK2')}: spare points on the same three cards`);

  // ---------- The save ----------
  const v2 = MK.makerBuild('filler', 'v2'), c2 = MK.makerBuild('capper', 'c2'), v1 = MK.makerBuild('filler');
  const odd = clone(v2); odd.head.x = 0.2; odd.dev.push({ id: 9, kind: 'pe_clear', job: 'PE_FILL', x: 2.0, h: 0.12 });
  const n1 = MK.normBuild(odd, 'filler'), junkM = MK.normBuild({ type: 'capper', head: { x: 2.5, m: 'c9' }, dev: [] }, 'capper');
  const toV2 = clone(v1); toV2.head.m = 'v2'; const n2 = MK.normBuild(toV2, 'filler');
  const sOK = eq(MK.normBuild(clone(v2)), v2) && eq(MK.normBuild(clone(c2)), c2) && v2.head.m === 'v2' && c2.head.m === 'c2' && !('m' in v1.head)
    && n1.head.m === 'v2' && n1.head.x === MK.MODELS.filler[1].min && n1.dev.find(d => d.id === 9).job === null && !('m' in junkM.head)
    && n2.dev.every(d => d.job === null) && MK.headOf(n2).n === 2;
  check(G, 'saved fast heads clean-up', sOK, sOK ? 'the model kept, the head clamped to its range, a one-valve job on a 2-valve head goes spare, an unknown model is the stand-in\'s head' : JSON.stringify({ n1, junkM, n2: n2 && n2.dev }));

  // ---------- The bench ----------
  const fb = job('both', 960), runs = {}, bb = [];
  for (const [t, m] of [['filler', null], ['filler', 'v2'], ['filler', 'v4'], ['capper', null], ['capper', 'c2']]) {
    const b = MK.makerBuild(t, m), meas = MK.measure(b, fb), r = MK.commission(b, fb, {});
    runs[t + (m || '')] = r.runs.map(x => +x.perMin.toFixed(1));
    if (!meas.ready || !r.pass) bb.push(`${t} ${m || 'std'}: ${r.runs.map(x => x.lines.filter(l => l.pass === false).map(l => l.text).join(' ')).join(' | ')}`);
  }
  const want = { filler: [47.2, 77.7], capper: [68.8, 68.8] };
  if (!eq(runs.filler, want.filler) || !eq(runs.capper, want.capper)) bb.push(`one-valve bench changed: filler ${runs.filler}, capper ${runs.capper}`);
  if (!(runs.fillerv2[0] > 60 && runs.fillerv2[1] > 85)) bb.push('2-valve bench ' + runs.fillerv2);
  if (!(runs.fillerv4[0] > 95 && runs.fillerv4[1] > 120)) bb.push('4-valve bench ' + runs.fillerv4);
  if (!(runs.capperc2[0] > 80)) bb.push('twin capper bench ' + runs.capperc2);
  // beginner builds: the entry gate under the last valve's bottle (it pins a bottle that should be filling), no exit eye
  const dv = (b, j) => b.dev.find(d => d.job === j);
  const g1 = clone(v2); dv(g1, 'IN_GATE').x = MK.valveAt(g1.head.x, 2); const rg = MK.commission(g1, fb, {});
  const g2 = clone(c2); g2.dev = g2.dev.filter(d => d.job !== 'PE_OUT'); const ro = MK.commission(g2, fb, {}), mo = MK.measure(g2, fb);
  const g3 = clone(c2); dv(g3, 'PE_OUT').x = MK.pinAt(g3.head.x) + 0.03; const rp = MK.commission(g3, fb, {});
  if (rg.pass || !rg.runs[0].why.some(w => /entry gate's pin came up under a bottle/.test(w))) bb.push('a gate under the last valve: ' + JSON.stringify(rg.runs[0].why));
  if (rp.pass || !rp.runs[0].lines.some(l => l.pass === false && /knocked over by a pin/.test(l.text))) bb.push('an out eye 3 cm past the pin: ' + JSON.stringify(rp.runs[0].lines));
  if (ro.pass || mo.ready) bb.push('a twin capper with no PE_OUT passed');
  check(G, 'the bench', !bb.length, bb.length ? bb.join('; ') : `1 L/500 mL a minute: filler 1 valve ${runs.filler.join('/')} (as before), 2 valves ${runs.fillerv2.join('/')}, 4 valves ${runs.fillerv4.join('/')}; capper 1 chuck ${runs.capper[0]} (as before), 2 chucks ${runs.capperc2[0]}; a gate on a valve and an out eye too close knock bottles over, a missing out eye fails`);

  // ---------- The line ----------
  const runLine = (f, secs) => {
    P.seed(11);
    const M = F.machines(f); let made0 = 0;
    for (const m of M) { m.plc = new P.PLC(); m.plc.load(m.good); m.loto = { power: true }; }
    for (let i = 0; i < secs * 100; i++) {
      const t = i / 100;
      for (const x of M) { x.sim.startHeld = t > 0.5 && t < 0.8; x.sim.resetHeld = false; }
      for (const x of M) { x.plc.setInputs(FL.elecIn(x, x.sim.inputs(), 0.01)); x.plc.setAnalog(P.lx.ai(x.sim)); x.plc.scan(10); x.sim.applyOutputs(FL.elecOut(x, x.plc.out())); x.sim.setAO(x.plc.AO); x.sim.step(0.01); }
      for (const x of M) x.sim.events.length = 0;
      if (i % 100 === 0) for (const x of M) { const d = BT.DEFS[x.st]; if (d && d.refill) x.sim[d.refill[0]] = d.refill[1]; }
      if (i === 12000) made0 = M[0].line.stats.made;
    }
    const st = M[0].line.stats;
    return { M, st, perMin: (st.made - made0) / ((secs - 120) / 60), inc: M.reduce((a, x) => a + (x.sim.incidents || 0), 0) };
  };
  const fast = job('500', 960, { filler: 'v2', capper: 'c2' }), a = runLine(fast, 360);
  const n = M => M.filter(m => m.sim.build && m.sim.build.inline).map(m => m.st + ' ' + m.sim.build.n).join(', ');
  check(G, 'the line with fast heads', a.perMin > 60 && !a.st.bad && !a.inc && a.st.good >= 40,
    `${n(a.M)}: ${a.perMin.toFixed(1)} bottles a minute after warm-up (${Math.round(a.perMin * 15)} a shift), ${a.st.good} good cases, ${a.st.bad} bad, ${a.inc} incidents`);
  // the case packer's zone timer runs only while its belt runs
  const cp = JSON.stringify(BT.program('casepacker')), zt = /Pick zone full and settled[^\]]*\]\][^\]]*/.exec(cp);
  const notes = (f) => F.validate(f, f.layout).notes.find(x => /a shift at most/.test(x)) || '';
  const nb = notes(job('1000', 480)), nf = notes(job('1000', 720, { filler: 'v2' })), nt = notes(job('both', 960, { filler: 'v4', capper: 'c2' }));
  const ideals = [job('500', 480), job('500', 720), fast].map(f => F.machines(f)[0].line.opts.ideal);
  const lOK = /"O:0\/0"/.test(zt ? zt[0] : '') && /about 380 .* less than your target of 480\. Build and install a filler with 2 or 4 fill valves in the machine builder \(about 590/.test(nb)
    && /about 590 .* Build and install a twin-chuck capper/.test(nf) && /fast filler and a twin capper, this line makes about 970 .* enough/.test(nt) && eq(ideals, [11, 7.5, 5.6]);
  check(G, 'layout note and pace', lOK, lOK ? `zone timer needs the belt running; notes follow the heads (1 L stock 380, 2-valve 590, both 970 a shift); OEE pace ${ideals.join('/')} s a case for 480/720/960` : JSON.stringify({ zt: zt && zt[0].slice(0, 200), nb, nf, nt, ideals }));

  // ---------- Piping ----------
  const pp = [], pres = {};
  for (const [m, k] of [[null, 1], ['v2', 2], ['v4', 4]]) {
    const f = job('both', 960, m ? { filler: m } : {}), ctx = PI.ctxOf(f), sys = PI.suggest(ctx), r = PI.commission(sys, ctx);
    pres[k] = r; if (ctx.valves !== k) pp.push(`${m}: ctx ${ctx.valves} valves`);
    if (!r.pass) pp.push(`${k} valves: suggestion fails ${r.lines.filter(l => !l.pass).map(l => l.text).join(' | ')}`);
    if (k === 4) {
      const one = PI.suggest(PI.ctxOf(job('both', 960))), r1 = PI.commission(one, ctx);
      if (r1.pass || !r1.lines.some(l => !l.pass && /^Only .* at the 4 fill valves/.test(l.text))) pp.push('the one-valve piping on 4 valves: ' + r1.lines.filter(l => !l.pass).map(l => l.text).join(' | '));
      const kb = PI.ctxOf(job('both', 960)).key, k4 = ctx.key;
      if (kb === k4 || !/,v4$/.test(k4)) pp.push('keys ' + kb + ' / ' + k4);
    }
  }
  const hxN = Object.keys(PI.HX).length, sugP = k => pres[k] && pres[k].pAvg;
  check(G, 'piping for more valves', !pp.length && hxN === 5,
    pp.length ? pp.join('; ') : `the water test opens every valve; the suggestion passes with 1, 2 and 4 valves (${[1, 2, 4].map(k => `${(pres[k].qAvg * 1000).toFixed(1)} L/s at ${sugP(k).toFixed(2)} bar`).join(', ')}); the one-valve piping can't feed 4; a new filler needs a new water test`);

  // ---------- Your panels ----------
  const pb = [];
  for (const [t, m] of [['filler', 'v2'], ['filler', 'v4'], ['capper', 'c2']]) {
    const f = job('both', 960, { [t]: m }), sys = PN.suggest(f, t), ck = PN.checks(f, t, sys), r = PN.commission(f, t, sys), base = MK.commission(f.installed[t], f);
    const same = r.runs.length === base.runs.length && r.runs.every((x, i) => x.pass === base.runs[i].pass && Math.abs(x.perMin - base.runs[i].perMin) < 1e-9);
    if (!ck.every(c => c.pass) || !r.pass || !same || !r.checkout.rows.every(x => x.ok)) pb.push(`${t} ${m}: ${ck.filter(c => !c.pass).map(c => c.text).join(' ')} ${r.checkout.rows.filter(x => !x.ok).map(x => x.text).join(' ')}`);
    if (!eq(PN.normSys(clone(sys), t), sys)) pb.push(`${t} ${m}: the save drops wires`);
  }
  check(G, 'your panels on fast heads', !pb.length, pb.length ? pb.join(' | ') : 'the maker\'s drawing wires every new point (FILL2-4, WEIGHT2-4 on Ch01-03, CHUCK2, TORQUE_OK2, both gates, three eyes), passes the checkout and benches as the maker\'s panel');
};
