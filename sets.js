'use strict';
// Sticker sets (an entity's stickers in card order) and the live link between devices.
// Loaded after app.js; uses its globals (S, el, $, main, render, select, toast, DB, norm).

// ---------- sticker codes ----------
// A code is the short id a sticker file starts with, e.g. LOC-022 or SKIN-011.
const CODE_RE = /^[A-Z]+(?:-[A-Z0-9]+)*?-[A-Z]?\d+[A-Z]?$/;
function codesOf(r) {
  const out = new Set();
  const add = c => { c = (c || '').trim().toUpperCase(); if (CODE_RE.test(c)) out.add(c); };
  const last = r.id.split('/').pop();
  if (!/:/.test(last)) add(last);          // "combo:T01-01" style ids are sent whole instead
  const m = ID_RE.exec(last); if (m) add(m[1]);
  (r.aliases || []).forEach(add);
  return [...out];
}
function buildCodes() {
  S.byCode = new Map();
  for (const r of S.recs) {
    r._codes = codesOf(r);
    for (const c of r._codes) {
      const cur = S.byCode.get(c);
      // two copies of one code (an old and a replaced pack): keep the newest import
      if (!cur || (packTime(r.pack) > packTime(cur.pack))) S.byCode.set(c, r);
    }
  }
}
function packTime(id) { const p = S.packs.find(x => x.id === id); return p ? p.imported || 0 : 0; }

// ---------- sets data ----------
S.sets = null; S.setHash = new Map();
function fnv(s) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36); }
async function loadSets() {
  S.sets = await DB.kvGet('sets', null);
  S.setHash = new Map();
  if (S.sets) for (const s of S.sets.sets) { s._n = ' ' + norm(s.e + ' ' + (s.s || '')) + ' '; s._sys = norm(s.sys || ''); S.setHash.set(fnv(s.e), s); }
}
async function importSets(j) {
  if (j.format !== 'sticker-sets' || !Array.isArray(j.sets)) throw new Error('not a sticker sets file');
  await DB.kvSet('sets', j); await loadSets();
  toast(`Sets loaded: ${j.sets.length} entities (built ${j.built || '?'}).`);
}
function setByName(e) { return S.sets && S.sets.sets.find(s => s.e === e); }
function findSets(q) {
  const nq = norm(q); if (!nq || !S.sets) return [];
  const toks = nq.split(' ');
  const out = [];
  for (const s of S.sets.sets) {
    if (!toks.every(t => s._n.includes(t) || s._sys.includes(t))) continue;
    let sc = 0;
    if (s._n.trim() === nq) sc += 100;
    if (s._n.startsWith(' ' + nq)) sc += 50;
    for (const t of toks) if (s._n.includes(' ' + t)) sc += 10;
    sc -= s.e.length / 100;
    out.push([sc, s]);
  }
  return out.sort((a, b) => b[0] - a[0]).slice(0, 60).map(x => x[1]);
}

// ---------- Sets tab ----------
S.ui.set = S.ui.set || ''; S.ui.sq = S.ui.sq || '';
function renderSets() {
  if (!S.sets) {
    main.append(el('div', { class: 'empty' }, 'No sets file yet. In ⚙, tap Choose pack… and pick “Sticker sets.json”. ' +
      'It lists, for each entity you study, the stickers its card mentions, in card order.'));
    return;
  }
  const cur = S.ui.set && setByName(S.ui.set);
  if (cur) return renderOneSet(cur);
  const box = el('input', { id: 'sq', type: 'search', placeholder: 'Entity you are studying, e.g. Kaposi sarcoma', value: S.ui.sq,
    autocomplete: 'off', autocorrect: 'off', autocapitalize: 'off', spellcheck: 'false', 'aria-label': 'Find an entity' });
  const list = el('div');
  const fill = () => {
    list.textContent = '';
    const res = findSets(box.value);
    if (!box.value.trim()) {
      const rec = (S.ui.setRecent || []).map(setByName).filter(Boolean);
      if (rec.length) list.append(el('div', { class: 'sub' }, 'Recently opened'));
      rec.forEach(s => list.append(setRow(s)));
      if (!rec.length) list.append(el('div', { class: 'empty' }, `${S.sets.sets.length} entities. Type a name to find one.`));
      return;
    }
    const st = findStickers(box.value);
    if (!res.length && !st.length) list.append(el('div', { class: 'empty' }, 'No entity or sticker matches.'));
    res.forEach(s => list.append(setRow(s)));
    if (st.length) list.append(el('div', { class: 'sub' }, 'Stickers'));
    st.forEach(([c, label]) => list.append(codeRow(c, label, '')));
  };
  let t;
  box.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { S.ui.sq = box.value; saveUi(); fill(); }, 100); });
  main.append(box, list); fill();
  if (!S.ui.sq) setTimeout(() => box.focus({ preventScroll: true }), 0);
}
function findStickers(q) {
  const nq = norm(q); if (nq.length < 3 || !S.sets.stickers) return [];
  const toks = nq.split(' ');
  return Object.entries(S.sets.stickers).filter(([c, l]) => { const n = ' ' + norm(l + ' ' + c) + ' '; return toks.every(t => n.includes(' ' + t)); }).slice(0, 20);
}
// A sticker by code: its picture if this device has it, otherwise a text row that can still be sent.
function codeRow(code, label, why) {
  const r = S.byCode.get(code);
  if (r) return setItem(r, why);
  return el('button', { class: 'srow cell nohave', onclick: () => Live.on() ? Live.send({ k: 's', c: [code] }, 'Sent ' + label) :
      toast('Not on this device. Import its pack, or link this device in ⚙ to send it.', true) },
    el('div', { class: 'tw' }, '📲'),
    el('div', { class: 'st' }, el('b', {}, label + ' · ' + code), el('span', {}, (why ? why + ' · ' : '') + 'picture not on this device' + (Live.on() ? ', tap to send' : ''))));
}
function have(s) { return s.items.filter(([c]) => S.byCode.has(c)).length; }
function setRow(s) {
  return el('button', { class: 'frow', onclick: () => openSet(s.e) },
    el('span', { class: 'fn' }, el('b', {}, s.e), el('br'), el('small', { class: 'mute' }, s.sys || '')),
    el('span', { class: 'fc' }, have(s) + ' / ' + s.items.length));
}
function openSet(e, fromLive) {
  S.ui.set = e; S.ui.tab = 'sets'; S.ui.q = ''; $('#q').value = '';
  S.ui.setRecent = [e, ...(S.ui.setRecent || []).filter(x => x !== e)].slice(0, 12);
  render();
  if (fromLive) toast('Opened from your other device: ' + e);
}
function renderOneSet(s) {
  const head = el('div', { class: 'sethead' },
    el('button', { onclick: () => { S.ui.set = ''; render(); } }, '‹ Sets'),
    el('div', { class: 'setname' }, el('b', {}, s.e), el('br'), el('small', { class: 'mute' }, s.sys || '')));
  if (Live.on()) head.append(el('button', { 'aria-label': 'Open this set on the other device', onclick: () => Live.send({ k: 'set', h: fnv(s.e) }, 'Set sent') }, '📲'));
  main.append(head);
  const G = S.sets.groups, L = S.sets.stickers || {};
  // With a live link, stickers this device lacks are listed too (they can be sent); otherwise only named at the end.
  const showAll = Live.on();
  let lastG = -1; const missing = [];
  for (const [code, g, why] of s.items) {
    const r = S.byCode.get(code);
    if (!r && !showAll) { missing.push(L[code] ? L[code] + ' (' + code + ')' : code); continue; }
    if (g !== lastG) { main.append(el('div', { class: 'sub gh' }, G[g] || '')); lastG = g; }
    main.append(codeRow(code, L[code] || code, why));
  }
  if (!s.items.length) main.append(el('div', { class: 'empty' }, 'No stickers for this entity yet.'));
  else if (missing.length === s.items.length) main.append(el('div', { class: 'empty' }, 'None of these stickers are in this library yet. Import their packs in ⚙.'));
  if (missing.length) main.append(el('p', { class: 'sub' }, `Not in this library yet (${missing.length}): ` + missing.join(', ')));
}
function setItem(r, why) {
  const img = el('img', { 'data-id': r.id, alt: '', draggable: 'false' });
  io.observe(img);
  const b = el('button', { class: 'srow cell' + (S.sel === r.id ? ' sel' : ''), 'data-id': r.id, 'aria-label': r.label },
    el('div', { class: 'tw' }, img),
    el('div', { class: 'st' }, el('b', {}, (S.favs.includes(r.id) ? '★ ' : '') + r.label), el('span', {}, why || '')));
  b.addEventListener('click', () => onCell(r.id));
  return b;
}

// ---------- live link (ntfy relay; carries only sticker codes and set numbers) ----------
const Live = (() => {
  const BASE = localStorage.getItem('sb.relay') || 'https://ntfy.sh/';   // override only for testing
  let cfg = { topic: '', name: '' }, es = null, state = 'off', me = localStorage.getItem('sb.dev');
  if (!me) { me = Math.random().toString(36).slice(2, 10); localStorage.setItem('sb.dev', me); }
  const on = () => !!cfg.topic;
  const dot = () => { const d = $('#live'); if (d) { d.hidden = !on(); d.className = 'live ' + state; d.title = 'Live link: ' + state; } };
  function newCode() {
    const a = 'abcdefghjkmnpqrstuvwxyz23456789'; const b = crypto.getRandomValues(new Uint8Array(12));
    const s = [...b].map(x => a[x % a.length]).join(''); return s.slice(0, 4) + '-' + s.slice(4, 8) + '-' + s.slice(8);
  }
  const topicOf = code => 'sb-' + code.toLowerCase().replace(/[^a-z0-9]/g, '');
  async function load() { cfg = Object.assign(cfg, await DB.kvGet('live', {})); connect(); }
  async function set(code, name) {
    cfg.topic = code ? topicOf(code) : ''; cfg.code = code || ''; cfg.name = name || cfg.name || '';
    localStorage.removeItem('sb.liveSince');
    await DB.kvSet('live', cfg); connect(); render();
  }
  function connect() {
    if (es) { es.close(); es = null; }
    if (!on()) { state = 'off'; dot(); return; }
    const since = localStorage.getItem('sb.liveSince');
    es = new EventSource(BASE + cfg.topic + '/sse' + (since ? '?since=' + encodeURIComponent(since) : ''));
    state = 'connecting'; dot();
    es.onopen = () => { state = 'on'; dot(); };
    es.onerror = () => { state = es && es.readyState === 2 ? 'off' : 'connecting'; dot(); if (es && es.readyState === 2) setTimeout(connect, 5000); };
    es.onmessage = ev => {
      let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m.event && m.event !== 'message') return;
      if (m.id) localStorage.setItem('sb.liveSince', m.id);
      let p; try { p = JSON.parse(m.message); } catch (e) { return; }
      if (!p || p.v !== 1 || p.f === me) return;
      const fresh = !m.time || (Date.now() / 1000 - m.time) < 180;
      receive(p, fresh);
    };
  }
  function receive(p, fresh) {
    if (p.k === 's' && Array.isArray(p.c)) {
      const recs = p.c.map(c => S.byId.get(String(c)) || S.byCode.get(String(c).toUpperCase())).filter(Boolean);
      if (!recs.length) { if (fresh) toast('Received ' + p.c.join(', ') + ' but it is not in this library.', true); return; }
      for (const r of recs.slice().reverse()) S.recents = [r.id, ...S.recents.filter(x => x !== r.id)].slice(0, MAX_RECENT);
      DB.kvSet('recents', S.recents);
      if (!fresh) return;
      if (S.ui.tab === 'recent' && !S.ui.q) render();
      select(recs[0].id);
      toast('From your other device: ' + recs[0].label + '. Tap Copy image, then paste.');
    } else if (p.k === 'set' && p.h && fresh) {
      const s = S.setHash.get(p.h);
      if (s) openSet(s.e, true); else toast('A set was sent, but this device has an older sets file.', true);
    }
  }
  async function send(p, okMsg) {
    if (!on()) { toast('Live link is off. Set it up in ⚙.', true); return; }
    p.v = 1; p.f = me;
    try {
      const r = await fetch(BASE + cfg.topic, { method: 'POST', body: JSON.stringify(p) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      toast(okMsg || 'Sent');
    } catch (e) { toast('Send failed (' + e.message + '). Check the internet connection.', true); }
  }
  function sendSel() {
    const r = S.byId.get(S.sel); if (!r) return;
    const c = !r.id.includes('/') ? r.id : (r._codes || [])[0];   // prepared packs: the id is the code
    if (!c) { toast('This sticker has no code in its file name, so it cannot be sent.', true); return; }
    send({ k: 's', c: [c] }, 'Sent ' + r.label);
  }
  function panel() {
    const sec = el('section', {}, el('h2', {}, 'Live link between PC and iPad'));
    if (on()) {
      sec.append(el('p', {}, 'Linked with code ', el('b', { class: 'code' }, cfg.code || '?'), ' · status: ' + state),
        el('p', {}, 'Pick a sticker or set on one device and tap 📲: it opens on the other, ready for Copy image. ' +
          'Only the sticker code (like LOC-022) or the set number travels, through the free relay ntfy.sh.'),
        el('div', { class: 'row' }, el('button', { onclick: () => set('') }, 'Turn off on this device')));
    } else {
      const inp = el('input', { type: 'text', placeholder: 'xxxx-xxxx-xxxx', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', class: 'codein', 'aria-label': 'Link code' });
      sec.append(el('p', {}, 'On the first device tap New code. On the other device type the same code and tap Link. Both must have the same sticker packs.'),
        el('div', { class: 'row' }, el('button', { class: 'primary', onclick: () => set(newCode()) }, 'New code')),
        el('div', { class: 'row' }, inp, el('button', { onclick: () => {
          const v = inp.value.trim().toLowerCase().replace(/\s+/g, '');
          if (!/^[a-z0-9]{4}-?[a-z0-9]{4}-?[a-z0-9]{4}$/.test(v)) { toast('The code has 12 letters and numbers, like abcd-efgh-jkmn.', true); return; }
          set(v.replace(/-/g, '').replace(/^(.{4})(.{4})/, '$1-$2-'));
        } }, 'Link')));
    }
    return sec;
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && on() && (!es || es.readyState === 2)) connect(); });
  return { load, on, send, sendSel, panel };
})();
