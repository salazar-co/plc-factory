'use strict';
// PLC Factory tests: a factory with everything yours and in service, built through each module's own API in the order
// the job board asks for it (builds, piping, air, sump, panels, power, safety, network, links, programs). The 6c checks
// use it for the acceptance run and production. opts.net: every handshake over EtherNet/IP instead of on cables.
// opts.piping / opts.air / opts.sump: a function that changes that system's suggestion before it is tested.
// opts.power(sw, ctx, PWR): the same for the 480 V side (e.g. a drive run over EtherNet/IP).
// Returns the problems it met (an empty list when everything went in).
module.exports = function yours(P, f, opts) {
  const F = P.FACTORY, MK = P.MK, PN = P.PANEL, W = P.PWR, S = P.SAFE, N = P.NET, LK = P.LINK, R = P.PROGS, o = opts || {}, out = [];
  const types = F.catalog(f).map(x => x.type);
  for (const t of types) { MK.setDraft(f, t, MK.makerBuild(t)); MK.saveTest(f, t, MK.commission(MK.draft(f, t), f, {})); const e = MK.install(f, t); if (e) out.push(`build ${t}: ${e}`); }
  for (const [k, M] of [['piping', P.PIPE], ['air', P.AIR], ['sump', P.SUMP]]) {
    if (!M) continue;
    const c = M.ctxOf(f), s = M.suggest(c); if (o[k]) o[k](s, c); const r = M.commission(s, c); M.setDraft(f, s); M.saveTest(f, r); const e = M.install(f, c); if (e !== true && e) out.push(`${k}: ${e}`);
  }
  for (const t of types.concat(P.UTIL ? [P.UTIL.TYPE] : [])) {
    const s = PN.suggest(f, t), r = PN.commission(f, t, s); PN.setDraft(f, t, s); PN.saveTest(f, t, r); const e = PN.install(f, t); if (e) out.push(`panel ${t}: ${e}`);
  }
  { const cw = W.ctxOf(f), sw = W.suggest(f); if (o.power) o.power(sw, cw, W); for (const m of cw.motors) { const b = sw.br[m.id]; if (b && W.bump(m, b).dir < 0) b.leads = '132'; }
    W.setDraft(f, sw); W.saveTest(f, W.commission(f, sw)); const e = W.install(f); if (e) out.push(`power: ${e}`); }
  for (const t of S.GUARDED.filter(t => types.includes(t))) { const s = S.makers(t); S.setDraft(f, t, s); S.saveTest(f, t, S.commission(f, t, s)); const e = S.install(f, t); if (e) out.push(`safety ${t}: ${e}`); }
  { const s = N.suggest(f); N.setDraft(f, s); N.saveTest(f, N.commission(f, N.draft(f))); const e = N.install(f); if (e) out.push(`network: ${e}`); }
  { const s = LK.suggest(f);
    if (o.net) { const ns = N.installed(f), c = LK.ctxOf(f); for (const l of c.links || []) s.links[l.t] = { via: 'net', type: 'hs', tree: ns.m[l.d.t].a1 }; }
    LK.setDraft(f, s); LK.saveTest(f, LK.commission(f, LK.draft(f))); const e = LK.install(f); if (e) out.push(`links: ${e}`); }
  for (const m of F.machines(f)) {
    const w = m.wos && m.wos[0]; if (!w || !w.answer) continue;
    const r = m.kind === 'utility' ? P.UTIL.ownCommission(w.answer, f, {}) : R.commission(w.answer, m.build, f, {}); if (!r.pass) { out.push(`program ${m.st}: ${(r.lines || []).filter(l => !l.pass).map(l => l.text).join(' / ').slice(0, 200)}`); continue; }
    if (!R.install(f, m.st, w.answer)) out.push(`program ${m.st}: not installed`);
  }
  return out;
};
