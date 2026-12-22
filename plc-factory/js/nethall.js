/* PLC Factory - step 6, Part 4e: your network in the hall. NC-1, the network cabinet on the west wall by the control
 * desk: a wall-mount enclosure with a window in its door, the line switch and the patch panel behind it, the trunk of
 * Cat 6 cables going up to the tray (one to each controller's A1), and the central HMI's patch cord running down the
 * wall and under a floor cover to the desk. The switch's port lights flicker with traffic; a port goes dark when its
 * cable is out. Press: cb.press('factory', 'nc:chmi') pulls or plugs the central HMI's cable (passed on by
 * factoryui.js). Adds buildNet() and netUpdate() to Scene3D.
 */
(function (root) {
  'use strict';
  const P = root.PLCF, K = P.sceneKit, S3 = P.Scene3D;
  if (!K || !S3 || !P.FACTORY) return;
  const THREE = K.THREE, at = K.at, mat = K.mat, box = K.box, cyl = K.cyl;
  const F = P.FACTORY, H = F.HALL, ID = 'factory';
  const G = () => P.game;
  // where NC-1 hangs: on the west wall, 2.6 m past the desk
  const NC = () => ({ x: H.x0 + 0.15, z: H.desk.z + 2.6 });
  const lineOf = M => { const m = (M || []).find(x => x.net && x.line && x.line.net); return m ? { m, L: m.line.net } : null; };

  S3.prototype.buildNet = function () {
    const N = P.NET, on = lineOf(this.machines); if (!N || !on) return;
    const c = NC(), g = new THREE.Group(); at(g, c.x, 0, c.z); this.scene.add(g);
    const grey = mat(0xc9ced2, { roughness: 0.5, metalness: 0.2 }), dark = mat(0x23292e, { roughness: 0.6 }), blue = mat(0x1f4f7a, { roughness: 0.5 });
    // the enclosure (0.3 deep, 0.8 high, 0.6 wide), its door frame round a window, the switch and the patch panel inside
    g.add(at(box(0.3, 0.8, 0.6, grey), 0, 1.5, 0));
    g.add(at(box(0.31, 0.62, 0.44, dark), 0.0, 1.5, 0));
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.6), new THREE.MeshStandardMaterial({ color: 0xcfe9f5, transparent: true, opacity: 0.22, roughness: 0.1, depthWrite: false }));
    glass.rotation.y = Math.PI / 2; g.add(at(glass, 0.158, 1.5, 0));
    const sw = N.SWITCHES[on.L.sw] || N.SWITCHES.bms10, nports = Math.min(16, sw.ports || 10);
    g.add(at(box(0.04, 0.09, 0.4, blue), 0.15, 1.62, 0));
    g.add(at(box(0.04, 0.07, 0.4, mat(0x2b2d33)), 0.15, 1.42, 0)); // the patch panel
    const leds = [], pw = 0.36 / nports;
    for (let k = 0; k < nports; k++) {
      const l = new THREE.Mesh(new THREE.SphereGeometry(0.007, 6, 5), new THREE.MeshBasicMaterial({ color: 0x1d2a22 }));
      g.add(at(l, 0.172, 1.65, -0.18 + pw / 2 + k * pw)); leds.push(l);
    }
    // the trunk up the wall to the tray, and the central HMI's cord down the wall and across the floor to the desk
    g.add(at(box(0.1, H.h - 1.9 - 0.5, 0.14, mat(0x7d868c, { metalness: 0.4 })), 0, 1.9 + (H.h - 2.4) / 2, 0.18));
    const cordM = mat(0x2a6edb, { roughness: 0.6 });
    const drop = cyl(0.008, 0.008, 1.0, cordM); g.add(at(drop, 0.12, 0.6, -0.26));
    // the cord's plug at the switch: pulled, it hangs out of the door
    const plug = new THREE.Group(); g.add(plug); plug.add(box(0.03, 0.018, 0.016, mat(0xd9dde0)));
    const hang = cyl(0.006, 0.006, 0.3, cordM); plug.add(at(hang, 0, -0.16, 0));
    const ddx = H.desk.x - c.x, ddz = H.desk.z + 0.95 - c.z, len = Math.hypot(ddx, ddz);
    const cover = box(0.12, 0.02, len, mat(0x2f3439, { roughness: 0.8 })); cover.rotation.y = Math.atan2(ddx, ddz); g.add(at(cover, ddx / 2 + 0.05, 0.01, ddz / 2 - 0.1));
    this.titleLabel(g, 'NC-1 network cabinet', `${sw.name.replace(/^Stratix \d+ /, '')} line switch, ${(this.machines || []).filter(m => m.net).length} controllers`, 0.1, 2.45, 0);
    const hit = this.hit(g, ID, 'nc:chmi', 0.55, 0.2, 1.5, 0, 'NC-1: pull the central HMI\'s cable');
    this.obstacles.push([H.x0, c.x + 0.2, c.z - 0.35, c.z + 0.35]);
    this.netLive = { leds, plug, hit, t: 0 };
  };
  // Every frame: the port lights flicker, the central HMI's port goes dark with its cable out
  S3.prototype.netUpdate = function (dt) {
    const L = this.netLive; if (!L) return;
    const on = lineOf(this.machines); if (!on) return;
    L.t += dt || 0;
    const out = !!on.L.cut.chmi, used = 1 + (this.machines || []).filter(m => m.net).length;
    L.leds.forEach((l, k) => { const link = k < used && !(k === 0 && out), fl = Math.sin(L.t * (9 + k * 1.7) + k) > -0.6; l.material.color.setHex(link && fl ? 0x22dd55 : 0x1d2a22); });
    // port 1 is the central HMI's
    if (out) { L.plug.position.set(0.24, 1.48, -0.16); L.plug.rotation.z = 0.5; } else { L.plug.position.set(0.18, 1.63, -0.17); L.plug.rotation.z = 0; }
    L.plug.children[1].visible = out;
    L.hit.userData.name = out ? 'NC-1: plug the central HMI\'s cable back in' : 'NC-1: pull the central HMI\'s cable';
  };

  // ---------- Presses in the hall ----------
  function press(action) {
    const g = G(), on = g && lineOf(g.MACHINES); if (!on || action !== 'nc:chmi') return;
    const out = !!on.L.cut.chmi;
    if (!out && P.shift && P.shift.active) return g.toast('Not on a shift: pulling cables is for Free play.', 'warn');
    P.NET.pull(on.m, 'chmi', !out);
    if (P.sound) P.sound.play('click');
    g.toast(out ? 'The central HMI\'s cable is back in the line switch. Its tiles come back a few seconds later.' : 'You pulled the central HMI\'s cable out of the line switch in NC-1. Walk to the desk and look at the central HMI.', out ? 'ok' : 'warn');
  }
  P.netHall = { press };
})(window);
