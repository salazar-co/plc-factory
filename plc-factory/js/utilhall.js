/* PLC Factory - step 6, Part 4f: UCP-1 in the hall. The utilities control panel stands against the back wall right of
 * MSB-1: a floor-standing enclosure like the machine panels (the controller, its I/O cards, PS1 and the interposing
 * relays CR-1xx), its HMI on the side, and the programming laptop on a stand beside it. A conduit runs along the wall
 * from the lighting panel LP-1 (left of MSB-1) and brings its 120 V. The I/O lights follow the controller. Adds
 * buildUtility(m) to Scene3D; scene.js builds it for the machine of kind 'utility' (util.js).
 */
(function (root) {
  'use strict';
  const P = root.PLCF, K = P.sceneKit, S3 = P.Scene3D;
  if (!K || !S3 || !P.FACTORY) return;
  const THREE = K.THREE, at = K.at, mat = K.mat, box = K.box, cyl = K.cyl;
  const H = P.SITE ? P.SITE.hall() : P.FACTORY.HALL;
  // where the cabinet stands: its back 2 cm off the wall, its door facing the hall (+z)
  const CAB_Z = H.z0 + 0.42;

  S3.prototype.buildUtility = function (m) {
    const U = P.UTIL, SP = U.SPOT, plc = m.plc, pl = m.util;
    const g = new THREE.Group(); at(g, SP.cx, 0, CAB_Z); this.scene.add(g); g.updateMatrixWorld(true);
    const nO = Math.max(1, pl.outs.length);
    const cab = this.cabinet(g, m, 0, 0, 0, false, { tag: 'UCP-1', sub: 'utilities PLC and relays CR-1xx', nI: 16, nO, block: [-0.62, 0.62, -0.42, 0.25] });
    // the programming laptop on its stand, beside the panel's HMI side
    this.laptop(g, m, SP.lx - SP.cx, -0.12, 'UCP-1 PLC  online');
    // the 120 V feed: a conduit from LP-1 up the wall, along it above MSB-1 and down into the top of the panel
    const cM = mat(0x9aa3aa, { metalness: 0.6, roughness: 0.4 }), cz = H.z0 + 0.025 - CAB_Z, y = 2.55;
    const lpx = LP1.x - SP.cx, ux = 0.35;
    const run = (x0, x1) => { const c = cyl(0.016, 0.016, Math.abs(x1 - x0), cM, 8); c.rotation.z = Math.PI / 2; g.add(at(c, (x0 + x1) / 2, y, cz)); };
    const drop = (x, y0, y1) => g.add(at(cyl(0.016, 0.016, Math.abs(y1 - y0), cM, 8), x, (y0 + y1) / 2, cz));
    drop(lpx, LP1.y + LP1.h / 2, y); run(lpx, ux); drop(ux, 1.9, y);
    this.titleLabel(g, 'UCP-1 utilities control panel', `${pl.ins.length} inputs, ${pl.outs.length} output${pl.outs.length === 1 ? '' : 's'}, ${pl.ai.length} analog`, 0, 2.5, 0);
    const starts = pl.pumps.filter(p => !p.aodd).map(p => +String(p.start).split('/')[1]);
    // (Step 6 Part 7b) UCP-1's main disconnect, a lockout point for its 24 V side and the valves, right of the panel
    if (!m.loto) m.loto = { power: true };
    const lg = this.lotoGear(g, m, 0.88, 0.5, false);
    return {
      m, g, at: new THREE.Vector3(SP.cx + 0.6, 0, CAB_Z + 0.9),
      update: (dt, t) => { const o = plc.out(); this.panelLeds(cab, plc, t, starts.some(k => o[k])); if (lg && lg.update) lg.update(); }
    };
  };

  // LP-1, the hall's lighting panel: on the back wall left of MSB-1 (always there; UCP-1 takes its 120 V from it)
  const LP1 = { x: H.msb.x0 - 0.75, y: 1.55, w: 0.5, h: 0.8, d: 0.14 };
  S3.prototype.buildLP1 = function () {
    const g = new THREE.Group(); at(g, LP1.x, 0, H.z0); this.scene.add(g);
    const grey = mat(0xb9bec4, { roughness: 0.5, metalness: 0.2 }), dark = mat(0x2a2f34);
    g.add(at(box(LP1.w, LP1.h, LP1.d, grey), 0, LP1.y, LP1.d / 2));
    g.add(at(box(LP1.w - 0.08, LP1.h - 0.1, 0.01, mat(0xa9aeb4, { roughness: 0.45 })), 0, LP1.y, LP1.d + 0.006));
    g.add(at(box(0.03, 0.1, 0.03, dark), LP1.w / 2 - 0.07, LP1.y, LP1.d + 0.02));
    g.add(at(box(0.16, 0.05, 0.005, mat(0xffffff)), 0, LP1.y + LP1.h / 2 - 0.08, LP1.d + 0.012));
    this.label(g, 'LP-1 lighting panel', '208Y/120 V: the hall\'s lights and outlets', 0, LP1.y + LP1.h / 2 + 0.25, LP1.d);
  };
})(window);
