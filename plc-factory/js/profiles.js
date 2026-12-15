/* PLC Factory - player profiles. Each player has their own save, so a friend can play without touching yours.
 * localStorage: 'plcfactory.profiles' = { list:[{id,name,diff,created,last}], current }
 *               'plcfactory.p.<id>'   = that player's game save (same shape main.js always used)
 *               'plcfactory.ui.<id>'  = that player's ladder view settings */
(function (root) {
  'use strict';
  const PK = 'plcfactory.profiles', OLD = 'plcfactory.v1', MAX = 4;
  const ls = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } }
  };
  const DIFFS = {
    apprentice: { name: 'Apprentice', blurb: 'Learn the trade. Clear faults, hints that point the way, safety reminders.' },
    technician: { name: 'Technician', blurb: 'The normal game. More kinds of faults, and hints cost points.' },
    engineer: { name: 'Controls engineer', blurb: 'A real plant. No hints, PLC names only, intermittent faults and bad program edits.' }
  };
  // the player's character in the 3D view (technician.js builds both)
  const LOOKS = {
    tech: { name: 'PLC tech', blurb: 'Hard hat, safety glasses and a hi-vis vest.' },
    joe: { name: 'Joe', blurb: 'Work shirt and jeans, full beard, curly hair and black glasses.' }
  };
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  function load() {
    let d = null; try { d = JSON.parse(ls.get(PK)); } catch (e) { d = null; }
    d = d && Array.isArray(d.list) ? d : { list: [], current: null };
    // First run after the update: the old single save becomes "Player 1" (the old key stays as a backup).
    if (!d.list.length && ls.get(OLD)) {
      const id = newId();
      d.list.push({ id, name: 'Player 1', diff: 'technician', created: Date.now(), last: Date.now() });
      ls.set('plcfactory.p.' + id, ls.get(OLD));
      const ui = ls.get('plcfactory.ui'); if (ui) ls.set('plcfactory.ui.' + id, ui);
      d.current = id; ls.set(PK, JSON.stringify(d));
    }
    if (d.current && !d.list.some(p => p.id === d.current)) d.current = null;
    return d;
  }
  let data = load();
  const write = () => ls.set(PK, JSON.stringify(data));
  const cleanName = n => String(n || '').replace(/[<>]/g, '').trim().slice(0, 18);

  let mode = 'free'; try { mode = sessionStorage.getItem('plcfactory.mode') || 'free'; } catch (e) { mode = 'free'; }
  const api = {
    DIFFS, LOOKS, MAX, mode,
    setMode(m) { try { if (m === 'shift') sessionStorage.setItem('plcfactory.mode', 'shift'); else sessionStorage.removeItem('plcfactory.mode'); } catch (e) { /* ignore */ } },
    list() { return data.list.slice(); },
    get(id) { return data.list.find(p => p.id === id) || null; },
    current() { return api.get(data.current); },
    saveKey() { return data.current ? 'plcfactory.p.' + data.current : 'plcfactory.guest'; },
    uiKey() { return data.current ? 'plcfactory.ui.' + data.current : 'plcfactory.ui'; },
    create(name, diff) {
      if (data.list.length >= MAX) throw new Error('There is room for ' + MAX + ' players. Delete one first.');
      name = cleanName(name);
      if (!name) throw new Error('Type a name first.');
      if (data.list.some(p => p.name.toLowerCase() === name.toLowerCase())) throw new Error('There is already a player called ' + name + '.');
      const p = { id: newId(), name, diff: DIFFS[diff] ? diff : 'technician', created: Date.now(), last: Date.now() };
      data.list.push(p); data.current = p.id; write(); return p;
    },
    select(id) { if (api.get(id)) { data.current = id; api.get(id).last = Date.now(); write(); } },
    update(id, fields) { const p = api.get(id); if (!p) return; if (fields.diff && DIFFS[fields.diff]) p.diff = fields.diff; if (fields.name) p.name = cleanName(fields.name) || p.name; if (fields.look && LOOKS[fields.look]) p.look = fields.look; write(); },
    touch() { const p = api.current(); if (p) { p.last = Date.now(); write(); } },
    remove(id) {
      data.list = data.list.filter(p => p.id !== id);
      ls.del('plcfactory.p.' + id); ls.del('plcfactory.ui.' + id);
      if (data.current === id) data.current = null;
      write();
    },
    resetProgress(id) { ls.del('plcfactory.p.' + id); },
    // A save file: the profile plus its game save and view settings, as JSON text.
    exportText(id) {
      const p = api.get(id); if (!p) return null;
      let game = null, ui = null;
      try { game = JSON.parse(ls.get('plcfactory.p.' + id)); } catch (e) { game = null; }
      try { ui = JSON.parse(ls.get('plcfactory.ui.' + id)); } catch (e) { ui = null; }
      return JSON.stringify({ format: 'plcfactory-save', version: 1, exported: new Date().toISOString(), profile: { name: p.name, diff: p.diff, look: p.look, created: p.created }, game, ui }, null, 1);
    },
    // Load a save file as a player. Same name = replace that player's progress (asked first by the menu).
    importText(text, replaceId) {
      let d; try { d = JSON.parse(text); } catch (e) { throw new Error('That file is not a PLC Factory save.'); }
      if (!d || d.format !== 'plcfactory-save' || !d.profile) throw new Error('That file is not a PLC Factory save.');
      let p = replaceId ? api.get(replaceId) : null;
      if (!p) {
        if (data.list.length >= MAX) throw new Error('There is room for ' + MAX + ' players. Delete one first.');
        let name = cleanName(d.profile.name) || 'Player', n = 2;
        while (data.list.some(q => q.name.toLowerCase() === name.toLowerCase())) name = cleanName(d.profile.name).slice(0, 15) + ' ' + n++;
        p = { id: newId(), name, diff: DIFFS[d.profile.diff] ? d.profile.diff : 'technician', created: d.profile.created || Date.now(), last: Date.now() };
        data.list.push(p);
      } else if (DIFFS[d.profile.diff]) p.diff = d.profile.diff;
      if (LOOKS[d.profile.look]) p.look = d.profile.look;
      if (d.game) ls.set('plcfactory.p.' + p.id, JSON.stringify(d.game)); else ls.del('plcfactory.p.' + p.id);
      if (d.ui) ls.set('plcfactory.ui.' + p.id, JSON.stringify(d.ui));
      write(); return p;
    },
    findByName(name) { name = cleanName(name).toLowerCase(); return data.list.find(p => p.name.toLowerCase() === name) || null; },
    peekName(text) { try { const d = JSON.parse(text); return d && d.format === 'plcfactory-save' && d.profile ? cleanName(d.profile.name) : null; } catch (e) { return null; } }
  };

  root.PLCF = Object.assign(root.PLCF || {}, { profiles: api });
})(window);
