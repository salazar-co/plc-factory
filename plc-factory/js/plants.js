/* PLC Factory - the plants you can work at. Every plant is open from the start (the player picks).
 * The plant you picked is kept for this browser session; the game reloads into it.
 */
(function (root) {
  'use strict';
  const P = root.PLCF = root.PLCF || {};
  const KEY = 'plcfactory.plant';
  const PLANTS = [
    { id: 'training', level: 0, name: 'Training center', product: 'Practice machines', built: true,
      blurb: 'Six training cells and the build bay. Each cell is its own small machine: the place to learn the basics, try work orders and design your own machine.',
      skills: 'Seal-ins, timers, counters, analog, VFDs, prints, faults' },
    { id: 'packaging', level: 1, name: 'Packaging plant', product: 'Cases of boxed goods', built: false, part: 2,
      blurb: 'One linked line: case erector, product loader, checkweigher, case sealer, labeler, shrink-wrapper and palletizer.',
      skills: 'Machine handshakes, starved and blocked, line speed, OEE' },
    { id: 'bottling', level: 2, name: 'Bottling plant', product: 'Bottled drinks', built: false, part: 3,
      blurb: 'Bottle unscrambler, rinser, filler, capper, labeler, case packer and palletizer at high speed.',
      skills: 'Shift registers, recipes, fill weights' },
    { id: 'bakery', level: 3, name: 'Bakery', product: 'Bread', built: false, part: 4,
      blurb: 'Flour silo, dough mixer, proofer, gas tunnel oven, cooling spiral, slicer and bagger.',
      skills: 'Batch sequences, burner safety, analog outputs' },
    { id: 'water', level: 4, name: 'Water treatment plant', product: 'Clean water', built: false, part: 5,
      blurb: 'Intake pumps, chemical dosing, settling tank, sand filters with backwash, clear well and high-lift pumps.',
      skills: 'PID level and flow control, lead/lag pumps, trends' },
    { id: 'carparts', level: 5, name: 'Car parts plant', product: 'Stamped and welded brackets', built: false, part: 6,
      blurb: 'Coil feeder, stamping press, robot weld cell, paint booth, vision inspection and rack loader.',
      skills: 'Safety PLC, robot handshakes, part tracking' },
    // Step 6: an empty hall you turn into your own factory (factory.js marks it built)
    { id: 'factory', level: 6, name: 'Your factory', product: 'You choose', built: false, own: true,
      blurb: 'An empty hall with power and a compressor room. You pick what it makes, then lay out, build, wire and program every machine yourself.',
      skills: 'Everything, from the layout to commissioning' }
  ];
  const get = id => PLANTS.find(p => p.id === id) || null;
  function current() {
    let id = 'training'; try { id = sessionStorage.getItem(KEY) || 'training'; } catch (e) { id = 'training'; }
    const p = get(id); return p && p.built ? p : PLANTS[0];
  }
  function set(id) { try { sessionStorage.setItem(KEY, id); } catch (e) { /* ignore */ } }
  P.PLANTS = PLANTS;
  P.plant = { list: () => PLANTS.slice(), get, current, set };
})(typeof window !== 'undefined' ? window : globalThis);
