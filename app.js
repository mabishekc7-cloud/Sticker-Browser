'use strict';
// Sticker Browser: offline sticker library for use beside Goodnotes.
const $ = s => document.querySelector(s);
const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null) e.append(c);
  return e;
};

const S = {
  recs: [], byId: new Map(), tree: null, packs: [],
  favs: [], recents: [], settings: { quick: false, size: 'M', labels: true },
  ui: { tab: 'browse', path: [], q: '' }, sel: null, selBlob: null, selUrl: null,
};
const MAX_RECENT = 80;
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

// ---------- search normalisation ----------
const SPELL = [['tumour', 'tumor'], ['haem', 'hem'], ['anaem', 'anem'], ['oedem', 'edem'], ['oesoph', 'esoph'],
  ['paed', 'ped'], ['foet', 'fet'], ['ischaem', 'ischem'], ['leukaem', 'leukem'], ['colour', 'color'],
  ['aetiol', 'etiol'], ['diarrhoea', 'diarrhea'], ['oestr', 'estr'], ['gynaec', 'gynec'], ['orthopaed', 'orthoped']];
function norm(s) {
  s = (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  s = s.replace(/[^a-z0-9]+/g, ' ').trim();
  for (const [a, b] of SPELL) s = s.split(a).join(b);
  return s;
}
function prepRec(r) {
  r._label = norm(r.label);
  r._id = norm(r.id);
  r._alias = norm((r.aliases || []).join(' '));
  r._path = norm(r.path.join(' '));
  r._all = ' ' + [r._label, r._id, r._alias, r._path].join(' ') + ' ';
}
function search(q) {
  const nq = norm(q); if (!nq) return [];
  const toks = nq.split(' ');
  const out = [];
  for (const r of S.recs) {
    let ok = true;
    for (const t of toks) if (!r._all.includes(t)) { ok = false; break; }
    if (!ok) continue;
    let sc = 0;
    if (r._label === nq) sc += 100;
    if (r._id === nq) sc += 95;
    if (r._label.startsWith(nq)) sc += 60;
    if (r._alias && (' ' + r._alias + ' ').includes(' ' + nq + ' ')) sc += 50;
    for (const t of toks) {
      if ((' ' + r._label).includes(' ' + t)) sc += 20;
      else if (r._label.includes(t)) sc += 10;
      else if (r._alias.includes(t)) sc += 8;
      else sc += 2;
    }
    out.push([sc, r]);
  }
  out.sort((a, b) => b[0] - a[0] || collator.compare(a[1].label, b[1].label));
  return out.slice(0, 400).map(x => x[1]);
}

// ---------- tree ----------
function buildTree() {
  const root = { name: '', kids: new Map(), items: [], count: 0 };
  for (const r of S.recs) {
    let n = root; n.count++;
    for (const part of r.path) {
      if (!n.kids.has(part)) n.kids.set(part, { name: part, kids: new Map(), items: [], count: 0 });
      n = n.kids.get(part); n.count++;
    }
    n.items.push(r);
  }
  const sortN = n => { n.items.sort((a, b) => collator.compare(a.id, b.id)); n.kids.forEach(sortN); };
  sortN(root);
  S.tree = root;
}
function nodeAt(path) {
  let n = S.tree;
  for (const p of path) { n = n.kids.get(p); if (!n) return null; }
  return n;
}

// ---------- thumbnails (lazy) ----------
const thumbCache = new Map();
const io = new IntersectionObserver(ents => {
  for (const e of ents) if (e.isIntersecting) { io.unobserve(e.target); loadThumb(e.target); }
}, { root: $('#main'), rootMargin: '300px' });
async function loadThumb(img) {
  const id = img.dataset.id;
  let url = thumbCache.get(id);
  if (!url) {
    const t = await DB.get('th', id);
    if (!t) { img.alt = 'missing'; return; }
    url = URL.createObjectURL(t.blob);
    thumbCache.set(id, url);
    if (thumbCache.size > 800) {
      const [k, u] = thumbCache.entries().next().value; thumbCache.delete(k); URL.revokeObjectURL(u);
    }
  }
  img.src = url;
}

// ---------- rendering ----------
const main = $('#main');
const scrollMem = new Map();
function viewKey() { return S.ui.q ? 'q:' + S.ui.q : S.ui.tab + ':' + S.ui.path.join('/'); }
function saveUi() { try { localStorage.setItem('sb.ui', JSON.stringify(S.ui)); } catch (e) {} }

function cellFor(r) {
  const img = el('img', { 'data-id': r.id, alt: '', draggable: 'false' });
  io.observe(img);
  const c = el('button', { class: 'cell' + (S.sel === r.id ? ' sel' : ''), 'data-id': r.id, 'aria-label': r.label },
    el('div', { class: 'tw' }, img),
    el('div', { class: 'lb' + (S.settings.labels ? '' : ' hide') }, (S.favs.includes(r.id) ? '★ ' : '') + r.label));
  c.addEventListener('click', () => onCell(r.id));
  return c;
}
function grid(list) { return el('div', { class: 'grid' }, list.map(cellFor)); }

function renderCrumbs() {
  const c = $('#crumbs'); c.textContent = '';
  if (S.ui.tab !== 'browse' || S.ui.q) return;
  if (!S.ui.path.length) return;
  c.append(el('button', { onclick: () => go([]) }, 'All'));
  S.ui.path.forEach((p, i) => {
    c.append(el('span', { class: 'sep' }, '›'));
    c.append(el('button', { onclick: () => go(S.ui.path.slice(0, i + 1)) }, p));
  });
}
function render() {
  scrollMem.set(main.dataset.key, main.scrollTop);
  main.textContent = '';
  document.querySelectorAll('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === S.ui.tab && !S.ui.q));
  $('#qclear').hidden = !S.ui.q;
  renderCrumbs();
  document.documentElement.style.setProperty('--th', { S: '72px', M: '96px', L: '140px' }[S.settings.size] || '96px');

  if (!S.recs.length && S.ui.tab !== 'lib' && S.ui.tab !== 'sets') {
    if (localStorage.getItem('sb.hadData')) {
      main.append(el('div', { class: 'banner' }, 'Your library is empty, but stickers were imported here before. ' +
        'iPadOS may have cleared this app\u2019s storage. Re-import your packs from Files (⚙ tab), then restore your favourites backup.'));
    } else {
      main.append(el('div', { class: 'empty' }, 'No stickers yet. Open ⚙ and import a sticker pack (.zip) from Files.'));
    }
  } else if (S.ui.q) {
    const res = search(S.ui.q);
    const nq = norm(S.ui.q);
    const folders = [];
    (function walk(n, path) {
      n.kids.forEach((k, name) => { const p = path.concat(name); if (norm(name).includes(nq)) folders.push([p, k]); walk(k, p); });
    })(S.tree, []);
    folders.slice(0, 6).forEach(([p, k]) => main.append(folderRow(p, k, true)));
    if (!res.length && !folders.length) main.append(el('div', { class: 'empty' }, 'Nothing matches \u201c' + S.ui.q + '\u201d.'));
    else if (res.length) { main.append(el('div', { class: 'sub' }, res.length + (res.length === 400 ? '+' : '') + ' stickers')); main.append(grid(res)); }
  } else if (S.ui.tab === 'browse') {
    const n = nodeAt(S.ui.path);
    if (!n) { S.ui.path = []; return render(); }
    [...n.kids.values()].sort((a, b) => collator.compare(a.name, b.name))
      .forEach(k => main.append(folderRow(S.ui.path.concat(k.name), k)));
    if (n.items.length) main.append(grid(n.items));
  } else if (S.ui.tab === 'fav') {
    const list = S.favs.map(id => S.byId.get(id)).filter(Boolean);
    main.append(list.length ? grid(list) : el('div', { class: 'empty' }, 'No favourites yet. Select a sticker and tap ☆.'));
  } else if (S.ui.tab === 'recent') {
    const list = S.recents.map(id => S.byId.get(id)).filter(Boolean);
    main.append(list.length ? grid(list) : el('div', { class: 'empty' }, 'Stickers you copy appear here.'));
  } else if (S.ui.tab === 'sets') {
    renderSets();
  } else if (S.ui.tab === 'lib') {
    renderLib();
  }
  main.dataset.key = viewKey();
  main.scrollTop = scrollMem.get(main.dataset.key) || 0;
  saveUi();
}
function folderRow(path, n, showPath) {
  return el('button', { class: 'frow', onclick: () => { S.ui.q = ''; $('#q').value = ''; S.ui.tab = 'browse'; go(path); } },
    el('span', { class: 'fi', 'aria-hidden': 'true' }, '📁'),
    el('span', { class: 'fn' }, showPath ? path.join(' › ') : n.name),
    el('span', { class: 'fc' }, String(n.count)));
}
function go(path) { S.ui.path = path; render(); }

// ---------- selection, copy, share ----------
async function onCell(id) {
  const prev = S.sel;
  if (S.settings.quick) { select(id); copySel(); return; }
  if (prev === id) { copySel(); return; }        // second tap on the same sticker copies it
  select(id);
}
async function select(id) {
  S.sel = id;
  document.querySelectorAll('.cell.sel').forEach(c => c.classList.remove('sel'));
  document.querySelectorAll(`.cell[data-id="${CSS.escape(id)}"]`).forEach(c => c.classList.add('sel'));
  const r = S.byId.get(id);
  $('#detail').hidden = false;
  $('#dname').textContent = r.label;
  $('#dpath').textContent = r.path.join(' › ') + '  ·  ' + r.id;
  $('#fav').textContent = S.favs.includes(id) ? '★' : '☆';
  $('#send').hidden = !Live.on();
  S.selBlob = null;
  const p = DB.get('img', id).then(x => x && x.blob);
  S.selBlobP = p;
  const b = await p;
  if (S.sel !== id) return;
  if (!b) { toast('Image file missing: re-import its pack.', true); return; }
  S.selBlob = b;
  if (S.selUrl) URL.revokeObjectURL(S.selUrl);
  S.selUrl = URL.createObjectURL(b);
  $('#dimg').src = S.selUrl;
  $('#dimg').alt = r.label;
}
function pngBlob() {
  if (S.selBlob) return S.selBlob.type === 'image/png' ? S.selBlob : new Blob([S.selBlob], { type: 'image/png' });
  return S.selBlobP.then(b => new Blob([b], { type: 'image/png' }));
}
async function copySel() {
  const id = S.sel; if (!id) return;
  if (!window.isSecureContext || !navigator.clipboard || !navigator.clipboard.write || typeof ClipboardItem === 'undefined') {
    toast('Image copy is not available in this browser. Use ⇪ Share instead.', true); return;
  }
  try {
    const data = pngBlob();
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': data })]);
    addRecent(id);
    const b = await data;
    toast(`Copied ✓ (${Math.round(b.size / 1024)} KB, v${VERSION})  Now tap the Goodnotes page and choose Paste.`);
  } catch (e) {
    toast(`Copy failed (${errText(e)}, v${VERSION}). Try again, or press and hold the big picture and choose Copy.`, true);
  }
}
async function shareSel() {
  const r = S.byId.get(S.sel); if (!r) return;
  const b = S.selBlob;
  if (!b) { toast('Still loading, tap again.', true); return; }
  const file = new File([b], r.label.replace(/[^\w\- ]+/g, '').trim() + '.png', { type: 'image/png' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); addRecent(r.id); }
    catch (e) { if (e.name !== 'AbortError') toast('Share failed: ' + e.name, true); }
  } else {
    const a = el('a', { href: S.selUrl, download: file.name }); document.body.append(a); a.click(); a.remove();
  }
}
function addRecent(id) {
  S.recents = [id, ...S.recents.filter(x => x !== id)].slice(0, MAX_RECENT);
  DB.kvSet('recents', S.recents);
}
function toggleFav() {
  const id = S.sel; if (!id) return;
  S.favs = S.favs.includes(id) ? S.favs.filter(x => x !== id) : [...S.favs, id];
  DB.kvSet('favs', S.favs);
  $('#fav').textContent = S.favs.includes(id) ? '★' : '☆';
  document.querySelectorAll(`.cell[data-id="${CSS.escape(id)}"] .lb`).forEach(l => l.textContent = (S.favs.includes(id) ? '★ ' : '') + S.byId.get(id).label);
  if (S.ui.tab === 'fav') render();
}
let toastT;
function toast(msg, bad) {
  const t = $('#toast'); t.textContent = msg;
  const d = $('#detail'); t.style.bottom = (d.hidden ? 16 : d.offsetHeight + 10) + 'px'; t.classList.toggle('bad', !!bad); t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), bad ? 4500 : 2600);
}

// ---------- library / settings ----------
function fmtMB(b) { return b >= 1e9 ? (b / 1e9).toFixed(2) + ' GB' : (b / 1e6).toFixed(1) + ' MB'; }
async function renderLib() {
  const w = el('div', { class: 'lib' }); main.append(w);
  const imp = el('section', {}, el('h2', {}, 'Import a sticker pack or sets file'),
    el('p', {}, 'Pick any sticker .zip from Files: a Goodnotes sticker ZIP (folders of PNGs, or a bundle of ZIPs) or a prepared pack. Importing a newer copy of the same ZIP updates it and keeps your favourites.'),
    el('p', {}, S.sets ? `Sets file: ${S.sets.sets.length} entities, built ${S.sets.built || '?'}. Pick a newer “Sticker sets.json” to replace it.` :
      'Sets: pick “Sticker sets.json” here to get the Sets tab (stickers for the entity you are studying).'));
  const fileIn = el('input', { type: 'file', accept: '.zip,.json,application/zip,application/json', hidden: true });
  fileIn.addEventListener('change', () => { if (fileIn.files[0]) previewImport(fileIn.files[0], imp); fileIn.value = ''; });
  imp.append(fileIn, el('div', { class: 'row' }, el('button', { class: 'primary', onclick: () => fileIn.click() }, 'Choose pack…')));
  w.append(imp);

  const pk = el('section', {}, el('h2', {}, `Library: ${S.recs.length} stickers in ${S.packs.length} pack${S.packs.length === 1 ? '' : 's'}`));
  for (const p of S.packs.sort((a, b) => collator.compare(a.name, b.name))) {
    let armed = false;
    const del = el('button', {}, 'Remove');
    del.addEventListener('click', async () => {
      if (!armed) { armed = true; del.textContent = 'Tap again to remove'; setTimeout(() => { armed = false; del.textContent = 'Remove'; }, 4000); return; }
      const ids = S.recs.filter(r => r.pack === p.id).map(r => r.id);
      await DB.deleteIds(ids); await DB.delPack(p.id); await loadAll(); toast('Removed ' + p.name); render();
    });
    const ex = el('button', {}, 'Export');
    ex.addEventListener('click', () => exportPack(p, ex));
    pk.append(el('div', { class: 'pack' }, el('div', {}, el('b', {}, p.name), el('br'),
      `${p.count} stickers · ${fmtMB(p.bytes)} · imported ${new Date(p.imported).toLocaleDateString()}` + (p.partial ? ' · INCOMPLETE, re-import' : '')), ex, del));
  }
  if (S.packs.length) pk.append(el('p', {}, 'Export makes a pack file of what is on this device (with your folder names), to AirDrop or save to iCloud and import on another iPad or iPhone. Favourites move with Save backup / Restore backup below.'));
  w.append(pk);

  const sto = el('section', {}, el('h2', {}, 'Storage'));
  w.append(sto);
  const use = el('p'); sto.append(use);
  const showUse = () => navigator.storage && navigator.storage.estimate && navigator.storage.estimate().then(e => {
    use.textContent = `Used by this app: ${fmtMB(e.usage || 0)}` + (e.quota ? ` of the ${fmtMB(e.quota)} Safari allows it (this is Safari's limit for the app, not the iPad's free space).` : '.');
  }).catch(() => {});
  showUse();
  sto.append(shrinkBox(showUse));
  if (navigator.storage && navigator.storage.persisted) {
    navigator.storage.persisted().then(p => sto.append(el('p', { class: p ? '' : 'warn' }, p ? 'Storage is marked persistent.' :
      'Storage is not marked persistent: keep your pack files in iCloud/OneDrive so you can re-import.')));
  }
  sto.append(el('p', {}, 'Open this app from its Home Screen icon. Safari tabs that go unused for a week can have their data cleared.'));

  const set = el('section', {}, el('h2', {}, 'Settings'));
  const chk = (key, text) => {
    const c = el('input', { type: 'checkbox' }); c.checked = !!S.settings[key];
    c.addEventListener('change', () => { S.settings[key] = c.checked; DB.kvSet('settings', S.settings); });
    return el('label', {}, c, text);
  };
  set.append(chk('quick', 'Quick copy: one tap copies (otherwise tap selects, second tap copies)'));
  set.append(chk('labels', 'Show names under thumbnails'));
  set.append(chk('fullSize', 'Import pictures at full size (no smaller copies)'));
  const sz = el('div', { class: 'row' }, 'Thumbnail size:');
  for (const s of ['S', 'M', 'L']) sz.append(el('button', { class: S.settings.size === s ? 'primary' : '', onclick: () => { S.settings.size = s; DB.kvSet('settings', S.settings); render(); } }, s));
  set.append(sz);
  w.append(set);
  w.append(Live.panel());

  const bk = el('section', {}, el('h2', {}, 'Backup of favourites and settings'),
    el('p', {}, 'Stickers themselves are backed up by keeping the pack files. This saves only your favourites, recents and settings.'));
  const rin = el('input', { type: 'file', accept: '.json,application/json', hidden: true });
  rin.addEventListener('change', async () => {
    const f = rin.files[0]; rin.value = ''; if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      if (j.format !== 'sticker-browser-backup') throw new Error('not a Sticker Browser backup');
      S.favs = [...new Set([...S.favs, ...(j.favs || [])])]; S.recents = [...new Set([...(j.recents || []), ...S.recents])].slice(0, MAX_RECENT); S.settings = Object.assign(S.settings, j.settings || {});
      await DB.kvSet('favs', S.favs); await DB.kvSet('recents', S.recents); await DB.kvSet('settings', S.settings);
      toast('Restored ' + S.favs.length + ' favourites.'); render();
    } catch (e) { toast('Restore failed: ' + e.message, true); }
  });
  bk.append(rin, el('div', { class: 'row' },
    el('button', { onclick: exportBackup }, 'Save backup'),
    el('button', { onclick: () => rin.click() }, 'Restore backup…')));
  w.append(bk);
  const upd = el('section', {}, el('h2', {}, 'App version ' + VERSION),
    el('p', {}, 'Updates never touch your stickers or favourites.'),
    el('div', { class: 'row' }, el('button', { onclick: forceUpdate }, 'Check for update')));
  w.append(upd);
  w.append(el('p', { class: 'sub' }, 'Sticker Browser v' + VERSION + ' · works offline · ' + (Live.on() ? 'only sticker codes leave this device, when you tap 📲' : 'nothing leaves this device')));
}

async function forceUpdate() {
  if (!navigator.onLine) { toast('You are offline. Connect to the internet and try again.', true); return; }
  toast('Checking for update…');
  try {
    const regs = navigator.serviceWorker ? await navigator.serviceWorker.getRegistrations() : [];
    for (const r of regs) { try { await r.update(); } catch (e) {} await r.unregister(); }
    if (window.caches) for (const k of await caches.keys()) if (k.startsWith('sb-shell-')) await caches.delete(k);
  } catch (e) {}
  location.replace(location.pathname + '?u=' + Date.now());
}

// Export one pack from this device as a standard pack ZIP (for another device).
let exportFile = null;
async function exportPack(p, btn) {
  if (exportFile && exportFile.packId === p.id) { await shareFile(exportFile.file); return; }
  btn.disabled = true;
  try {
    const recs = S.recs.filter(r => r.pack === p.id);
    const zw = Zip.writer(); const out = [];
    let i = 0;
    for (const r of recs) {
      const im = await DB.get('img', r.id), th = await DB.get('th', r.id);
      if (!im || !th) continue;
      const k = String(i++).padStart(5, '0');
      const thExt = (th.blob.type || '').includes('webp') ? 'webp' : 'png';
      await zw.add('img/' + k + '.png', im.blob);
      const sha = await sha256hex(await im.blob.arrayBuffer());
      await zw.add('th/' + k + '.' + thExt, th.blob);
      out.push({ id: r.id, label: r.label, path: r.path, aliases: r.aliases || [], tags: r.tags || [],
        img: 'img/' + k + '.png', th: 'th/' + k + '.' + thExt, sha256: sha || r.sha256, w: r.w, h: r.h, bytes: im.blob.size });
      if (i % 10 === 0) btn.textContent = 'Packing ' + i + '/' + recs.length;
    }
    const m = { format: 'sticker-pack', version: 1, packId: p.id, name: p.name, created: new Date().toISOString(),
      count: out.length, bytes: out.reduce((a, r) => a + r.bytes, 0), records: out, exportedFrom: 'sticker-browser ' + VERSION };
    await zw.add('pack.json', new TextEncoder().encode(JSON.stringify(m)));
    const file = new File([zw.finish()], 'Sticker pack - ' + p.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() + ' (export).zip', { type: 'application/zip' });
    exportFile = { packId: p.id, file };
    btn.textContent = 'Tap to send';
    toast('Pack ready (' + fmtMB(file.size) + '). Tap the button again to send it.');
  } catch (e) { btn.textContent = 'Export'; toast('Export failed: ' + e.message, true); }
  btn.disabled = false;
}
async function shareFile(f) {
  if (navigator.canShare && navigator.canShare({ files: [f] })) {
    try { await navigator.share({ files: [f] }); } catch (e) { if (e.name !== 'AbortError') toast('Share failed: ' + e.name, true); }
  } else { const u = URL.createObjectURL(f); const a = el('a', { href: u, download: f.name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); }
}
async function exportBackup() {
  const j = { format: 'sticker-browser-backup', version: 1, saved: new Date().toISOString(), favs: S.favs, recents: S.recents, settings: S.settings };
  const f = new File([JSON.stringify(j, null, 1)], 'Sticker Browser backup ' + new Date().toISOString().slice(0, 10) + '.json', { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f] }); } catch (e) {} }
  else { const u = URL.createObjectURL(f); const a = el('a', { href: u, download: f.name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 5000); }
}

async function sha256hex(buf) {
  if (!crypto.subtle) return null;
  const h = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
}
const PNG_SIG = [137, 80, 78, 71, 13, 10, 26, 10];
async function previewImport(file, box) {
  box.querySelectorAll('.imp').forEach(x => x.remove());
  const out = el('div', { class: 'imp' }); box.append(out);
  out.append(el('p', {}, 'Reading ' + file.name + '…'));
  if (/\.json$/i.test(file.name) || file.type === 'application/json') {
    try { await importSets(JSON.parse(await file.text())); out.textContent = ''; out.append(el('p', {}, 'Sets loaded. Open the Sets tab.')); }
    catch (e) { out.textContent = ''; out.append(el('p', { class: 'warn' }, 'Cannot use this file: ' + e.message)); }
    return;
  }
  let z, m;
  try {
    z = await Zip.open(file);
    if (!z.entries.has('pack.json')) {
      m = await plainManifest(z, file.name, out);
    } else {
    m = JSON.parse(await z.text('pack.json'));
    if (m.format !== 'sticker-pack' || !Array.isArray(m.records)) throw new Error('pack.json is not a sticker pack');
    for (const r of m.records) {
      if (!r.id || !r.label || !Array.isArray(r.path) || !z.entries.has(r.img) || !z.entries.has(r.th)) throw new Error('bad record ' + (r.id || '?'));
      r._z = z;
    }
    }
    if (!m.records.length) throw new Error('no PNG stickers found inside');
  } catch (e) { out.textContent = ''; out.append(el('p', { class: 'warn' }, 'Cannot use this file: ' + e.message)); return; }
  const old = new Map(S.recs.filter(r => r.pack === m.packId).map(r => [r.id, r]));
  const clash = m.records.filter(r => S.byId.has(r.id) && S.byId.get(r.id).pack !== m.packId);
  const fresh = m.records.filter(r => !old.has(r.id) && !clash.includes(r));
  const fp = r => m.plain ? 'b' + r.bytes : r.sha256, ofp = o => m.plain ? 'b' + o.bytes : o.sha256;
  const changed = m.records.filter(r => old.has(r.id) && ofp(old.get(r.id)) !== fp(r));
  const same = m.records.filter(r => old.has(r.id) && ofp(old.get(r.id)) === fp(r));
  const gone = [...old.keys()].filter(id => !m.records.some(r => r.id === id));
  const need = [...fresh, ...changed].reduce((a, r) => a + r.bytes, 0);
  out.textContent = '';
  out.append(el('p', {}, el('b', {}, m.name), ` · ${m.count} stickers · ${fmtMB(m.bytes)}` + (m.plain ? ' · plain sticker ZIP' : '')));
  let rootIn = null;
  if (m.plain) {
    rootIn = el('input', { type: 'text', value: m.root, style: 'width:100%;min-height:40px;font-size:15px;padding:0 8px;border-radius:8px;border:1px solid var(--line);background:var(--card);color:var(--ink)' });
    out.append(el('p', {}, 'Put it in this folder (use / for sub-folders, e.g. Histopathology/IHC/Cell type):'), rootIn);
  }
  out.append(el('p', {}, `New ${fresh.length} · updated ${changed.length} · unchanged ${same.length}` +
    (gone.length ? ` · ${gone.length} no longer in this pack (will be removed)` : '') + ` · needs about ${fmtMB(need * 1.15)}`));
  if (clash.length) out.append(el('p', { class: 'warn' }, `${clash.length} sticker ids already belong to another pack and will be skipped (e.g. ${clash.slice(0, 3).map(r => r.id).join(', ')}).`));
  const bar = el('div', { class: 'bar' }, el('i')); const stat = el('p');
  let cancel = false;
  const fullC = el('input', { type: 'checkbox' }); fullC.checked = !!S.settings.fullSize;
  out.append(el('label', {}, fullC, ' Full size: keep the original pictures (uses about 3 to 4 times more room; also puts back full-size pictures for stickers of this ZIP that were made smaller)'));
  const go = el('button', { class: 'primary' }, 'Import');
  const stop = el('button', { onclick: () => { cancel = true; } }, 'Cancel');
  out.append(el('div', { class: 'row' }, go, stop), bar, stat);
  if (navigator.storage && navigator.storage.estimate) {
    navigator.storage.estimate().then(e => {
      if (e.quota && e.quota - (e.usage || 0) < need * 1.3)
        stat.before(el('p', { class: 'warn' }, `This device may not have room: about ${fmtMB(Math.max(0, e.quota - (e.usage || 0)))} free for this app, this pack needs about ${fmtMB(need * 1.15)}. Use ⚙ › Storage › Make library smaller first.`));
    }).catch(() => {});
  }
  go.addEventListener('click', async () => {
    go.disabled = true; cancel = false;
    stat.textContent = 'Starting…';
    try { await runImport(); }
    catch (e) {
      try { await loadAll(); buildTree(); } catch (e2) {}
      const kept = S.recs.filter(r => r.pack === m.packId).length;
      stat.textContent = (isFull(e) ? 'Stopped: storage refused (Safari says: ' + errText(e) + '). Go to ⚙ › Storage › Make library smaller, then import again.' : 'Stopped: ' + errText(e) + '.') +
        ` ${kept} of ${m.count} stickers of this pack are saved; import the same ZIP again to add the rest. Library now ${S.recs.length} stickers.`;
      stat.classList.add('warn');
    }
    go.disabled = false;
  });
  async function runImport() {
    if (rootIn) { const root = rootIn.value.split('/').map(s => s.trim()).filter(Boolean); for (const r of m.records) r.path = root.concat(r.sub); }
    if (navigator.storage && navigator.storage.persist) { try { await navigator.storage.persist(); } catch (e) {} }
    const todo = [...fresh, ...changed];
    let done = 0, bad = [], redo = 0;
    await DB.putPack({ id: m.packId, name: m.name, count: m.count, bytes: m.bytes, created: m.created, imported: Date.now(), partial: true });
    // unchanged images: refresh only their labels and folders (images stay as stored)
    stat.textContent = `Checking ${same.length} stickers already here…`;
    for (let i = 0; i < same.length; i += 200) {
      const part = same.slice(i, i + 200);
      const have = await DB.haveImages(part.map(r => r.id));
      const recs = [];
      for (const r of part) {
        let ok = have.has(r.id);
        if (ok) {
          const row = await DB.raw('img', r.id);
          if (fullC.checked) ok = !(row && row.s);          // made smaller: put the original back
          else if (row && row.s && !row.q) ok = false;       // made smaller by v0.4.4 without the check: redo
        }
        if (ok) recs.push(recOf(r, m.packId)); else { todo.push(r); redo++; }
      }
      if (recs.length) await DB.putRecs(recs);
    }
    for (let i = 0; i < todo.length && !cancel; i += 8) {
      const items = [];
      for (const r of todo.slice(i, i + 8)) {
        try {
          const ib = await r._z.blob(r.img, 'image/png');
          const buf = await ib.arrayBuffer();
          const sig = new Uint8Array(buf, 0, 8);
          if (!PNG_SIG.every((v, k) => sig[k] === v)) throw new Error('not a PNG');
          const h = await sha256hex(buf);
          if (h && r.sha256 && !m.plain && h !== r.sha256) throw new Error('checksum mismatch');
          if (m.plain && h) r.sha256 = h;
          let tb = m.plain ? await makeThumb(ib) : await r._z.blob(r.th, /\.png$/i.test(r.th) ? 'image/png' : 'image/webp');
          // store a smaller copy (same pixels size, up to 256 colours, transparency kept)
          const full = fullC.checked;
          const small = full ? ib : await Shrink.pack(ib);
          if (tb.type === 'image/png') tb = await Shrink.png(tb);
          items.push({ rec: recOf(r, m.packId), img: small, th: tb, s: !full && Shrink.supported() });
        } catch (e) { bad.push(r.id + ': ' + e.message); }
      }
      try { await DB.putBatch(items); }
      catch (e) {
        if (isFull(e)) throw e;
        // one bad picture should not stop the rest: save this batch one by one
        const keep = [];
        for (const it of items) {
          try { await DB.putBatch([it]); keep.push(it); }
          catch (e2) { if (isFull(e2)) throw e2; bad.push(it.rec.id + ': ' + errText(e2)); }
        }
        items.length = 0; items.push(...keep);
      }
      done += items.length;
      bar.firstChild.style.width = Math.round(100 * (i + 8) / todo.length) + '%';
      stat.textContent = `${Math.min(i + 8, todo.length)} / ${todo.length}`;
    }
    if (!cancel) {
      if (gone.length) await DB.deleteIds(gone);
      await DB.putPack({ id: m.packId, name: m.name, count: m.count, bytes: m.bytes, created: m.created, imported: Date.now(), partial: bad.length > 0 });
      localStorage.setItem('sb.hadData', '1');
    }
    await loadAll();
    stat.textContent = cancel ? `Cancelled after ${done} stickers. Import the pack again to finish.` :
      `Done: ${done} imported, ${same.length - redo} unchanged` + (bad.length ? `, ${bad.length} failed` : '') + '.';
    if (bad.length) out.append(el('p', { class: 'warn' }, 'Failed: ' + bad.slice(0, 10).join('; ') + (bad.length > 10 ? ' …' : '')));
    buildTree();
    toast(cancel ? 'Import cancelled' : 'Import finished');
  }
}

// Make every stored picture smaller (same pixel size, up to 256 colours, transparency kept),
// one at a time, and clear pictures left behind with no sticker. Safe to stop and run again.
let shrinking = false;
function shrinkBox(after) {
  const b = el('button', {}, 'Make library smaller');
  const st = el('p');
  const box = el('div', {}, el('p', {}, 'Stores each sticker as a smaller copy that looks the same when pasted (about 3 to 4 times less room). Each smaller copy is checked against the original, patch by patch, before it is kept; a sticker that would change keeps its original. Stickers, folders and favourites stay. You can keep using the app; leave this page open until it says Done. If it stops, tap again and it carries on.'), b, st);
  if (!Shrink.supported()) { b.disabled = true; st.textContent = 'This browser cannot do it (needs Safari 16.4 or newer).'; return box; }
  b.addEventListener('click', async () => {
    if (shrinking) return; shrinking = true; b.disabled = true;
    let done = 0, saved = 0, skip = 0, fail = 0, kept = 0, old44 = 0;
    try {
      st.textContent = 'Clearing leftovers…';
      const orph = await DB.dropOrphans();
      const ids = S.recs.map(r => r.id);
      for (let i = 0; i < ids.length; i++) {
        for (const name of ['img', 'th']) {
          const row = await DB.raw(name, ids[i]);
          if (row && row.s && !row.q && name === 'img') old44++;
          if (!row || row.s) { if (name === 'img') skip++; continue; }
          const blob = row.buf ? new Blob([row.buf], { type: row.type || 'image/png' }) : row.blob;
          if (!blob || !/png/.test(blob.type || 'image/png')) continue;
          const small = name === 'img' ? await Shrink.pack(blob) : await Shrink.png(blob);
          const sz = small.kind === 'jpa' ? small.jpg.size + small.alpha.size : (small.blob || small).size;
          const same = small === blob || small.kind === 'orig';
          try {
            await DB.putSmall(name, ids[i], small);
            if (same) { if (name === 'img') kept++; } else saved += blob.size - sz;
          } catch (e) { if (isFull(e)) throw e; fail++; }
          if (name === 'img') done++;
        }
        if (i % 5 === 0) st.textContent = `${i + 1} / ${ids.length} · ${fmtMB(saved)} freed`;
      }
      st.textContent = `Done: ${done - kept} made smaller, ${kept} kept full size (a smaller copy would change their colours), ${skip} already checked` + (fail ? `, ${fail} could not be changed` : '') + `, ${fmtMB(saved)} freed` + (orph ? `, ${orph} leftover pictures cleared` : '') + '.' +
        (old44 ? ` ${old44} stickers were made smaller by the previous version without the colour check: import their ZIPs again and they are redone.` : '');
    } catch (e) {
      st.textContent = 'Stopped: ' + errText(e) + `. ${fmtMB(saved)} freed so far; tap again to carry on.`; st.classList.add('warn');
    }
    shrinking = false; b.disabled = false; after && after();
  });
  return box;
}

function errText(e) { return e ? [e.name, e.message].filter(Boolean).join(': ') || String(e) : 'unknown error'; }
function isFull(e) { return !!e && (e.name === 'QuotaExceededError' || /quota|no space|disk|full/i.test(e.message || '')); }
function cleanName(n) {
  return n.replace(/\.zip$/i, '').replace(/\s*\(\d{4}-\d{2}-\d{2}\)(\(\d+\))?/g, '').replace(/\s*\(\d+\)$/, '')
    .replace(/,\s*\d+\s+(stickers?|structures?)\b.*$/i, '').replace(/^IHC Sets? - /, '').trim();
}
const ID_RE = /^([A-Za-z]+(?:-[A-Za-z0-9]+)*?-[A-Za-z]?\d+[A-Za-z]?)_(.+)$/;
// A plain ZIP of PNG stickers (optionally containing more ZIPs, e.g. a bundle).
async function plainManifest(z, fileName, out) {
  const packId = 'zip-' + norm(cleanName(fileName)).replace(/ /g, '-');
  const recs = [];
  async function walk(zz, sub) {
    for (const [name, e] of zz.entries) {
      if (name.endsWith('/') || name.split('/').some(p => p.startsWith('.') || p.startsWith('__MACOSX'))) continue;
      if (/\.zip$/i.test(name)) {
        out.lastChild.textContent = 'Opening ' + name + '…';
        const inner = await Zip.open(await zz.blob(name, 'application/zip'));
        await walk(inner, sub.concat(cleanName(name.split('/').pop())));
        continue;
      }
      if (!/\.png$/i.test(name)) continue;
      const parts = name.split('/'); const stem = parts.pop().replace(/\.png$/i, '');
      const mm = ID_RE.exec(stem);
      const label = (mm ? mm[2] : stem).replace(/_/g, ' ').trim();
      const subPath = sub.concat(parts);
      recs.push({ id: packId + '/' + subPath.concat(stem).join('/'), label, sub: subPath, path: [],
        aliases: mm ? [mm[1]] : [], img: name, th: null, sha256: 'size:' + e.usize, bytes: e.usize, _z: zz });
    }
  }
  await walk(z, []);
  const cn = cleanName(fileName); const root = cn.charAt(0).toUpperCase() + cn.slice(1);
  for (const r of recs) r.path = [root].concat(r.sub);
  return { format: 'sticker-pack', plain: true, packId, name: root, root, created: null,
    count: recs.length, bytes: recs.reduce((a, r) => a + r.bytes, 0), records: recs };
}
async function makeThumb(blob) {
  const bmp = await createImageBitmap(blob);
  const k = Math.min(1, 256 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
  const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close && bmp.close();
  return await new Promise(ok => c.toBlob(ok, 'image/png'));
}
function recOf(r, pack) {
  return { id: r.id, label: r.label, path: r.path, aliases: r.aliases || [], tags: r.tags || [], pack,
    sha256: r.sha256, w: r.w, h: r.h, bytes: r.bytes };
}

// ---------- boot ----------
const VERSION = '0.4.7';
async function loadAll() {
  S.recs = await DB.all('rec');
  S.recs.forEach(prepRec);
  S.byId = new Map(S.recs.map(r => [r.id, r]));
  S.packs = await DB.all('packs');
  buildTree();
  buildCodes();
}
async function boot() {
  try { await DB.open(); }
  catch (e) { main.append(el('div', { class: 'banner' }, 'Storage unavailable: ' + e.message)); return; }
  try { Object.assign(S.ui, JSON.parse(localStorage.getItem('sb.ui') || '{}')); } catch (e) {}
  S.favs = await DB.kvGet('favs', []);
  S.recents = await DB.kvGet('recents', []);
  S.settings = Object.assign(S.settings, await DB.kvGet('settings', {}));
  await loadAll();
  await loadSets();
  Live.load();
  $('#q').value = S.ui.q || '';
  render();
}

let qT;
$('#q').addEventListener('input', e => { clearTimeout(qT); qT = setTimeout(() => { S.ui.q = e.target.value.trim(); render(); }, 120); });
$('#q').addEventListener('keydown', e => { if (e.key === 'Enter') e.target.blur(); });
$('#qclear').addEventListener('click', () => { $('#q').value = ''; S.ui.q = ''; render(); });
document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => {
  if (S.ui.tab === b.dataset.tab && !S.ui.q && b.dataset.tab === 'browse' && S.ui.path.length) S.ui.path = S.ui.path.slice(0, -1);
  S.ui.tab = b.dataset.tab; S.ui.q = ''; $('#q').value = ''; render();
}));
$('#copy').addEventListener('click', copySel);
$('#share').addEventListener('click', shareSel);
$('#send').addEventListener('click', () => Live.sendSel());
$('#fav').addEventListener('click', toggleFav);
$('#dclose').addEventListener('click', () => { $('#detail').hidden = true; S.sel = null; document.querySelectorAll('.cell.sel').forEach(c => c.classList.remove('sel')); });
document.addEventListener('keydown', e => {
  if (e.key === '/' && document.activeElement !== $('#q')) { e.preventDefault(); $('#q').focus(); }
  if (e.key === 'Escape') $('#dclose').click();
  if ((e.key === 'c' || e.key === 'C') && (e.metaKey || e.ctrlKey) && S.sel && document.activeElement !== $('#q')) { e.preventDefault(); copySel(); }
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').then(reg => {
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      nw && nw.addEventListener('statechange', () => {
        if (nw.state === 'installed' && navigator.serviceWorker.controller) toast('App updated. Close and reopen to use the new version.');
      });
    });
  }).catch(() => {});
}
boot();
