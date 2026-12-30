// IndexedDB wrapper. Stores: rec (metadata), img (original PNG blobs),
// th (thumbnail blobs), packs, kv (favourites, recents, settings).
'use strict';
const DB = (() => {
  let db;
  const req = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  function open() {
    return new Promise((ok, no) => {
      const r = indexedDB.open('sticker-browser', 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        d.createObjectStore('rec', { keyPath: 'id' }).createIndex('pack', 'pack');
        d.createObjectStore('img', { keyPath: 'id' });
        d.createObjectStore('th', { keyPath: 'id' });
        d.createObjectStore('packs', { keyPath: 'id' });
        d.createObjectStore('kv', { keyPath: 'k' });
      };
      r.onsuccess = () => { db = r.result; ok(); };
      r.onerror = () => no(r.error);
      r.onblocked = () => no(new Error('Close other Sticker Browser windows and reload.'));
    });
  }
  const st = (name, mode = 'readonly') => db.transaction(name, mode).objectStore(name);
  const all = name => req(st(name).getAll());
  // Images are stored as plain bytes ({buf, type}): Safari sometimes fails to store Blobs read from a
  // Files/iCloud ZIP ("Stopped: null" mid-import). Older entries hold {blob}; both read back as {blob}.
  // A row of kind 'jpa' holds colours (JPEG) + exact transparency mask (PNG); it is rebuilt into a PNG on reading.
  const asBlob = async x => !x ? x : x.fmt === 'jpa' ? { id: x.id, blob: await Shrink.compose(x.buf, x.abuf) }
    : x.buf ? { id: x.id, blob: new Blob([x.buf], { type: x.type || 'image/png' }) } : x;
  const get = (name, key) => req(st(name).get(key)).then(x => (name === 'img' || name === 'th') ? asBlob(x) : x);
  // v: a Blob, or what Shrink.pack returns. s = 1: already checked/made smaller.
  async function rowOf(id, v, s) {
    if (v && v.kind === 'jpa') return { id, buf: await v.jpg.arrayBuffer(), abuf: await v.alpha.arrayBuffer(), type: 'image/jpeg', fmt: 'jpa', s: 1, q: 2 };
    const b = v && v.kind ? v.blob : v;
    return s ? { id, buf: await b.arrayBuffer(), type: b.type || 'image/png', s: 1, q: 2 } : { id, buf: await b.arrayBuffer(), type: b.type || 'image/png', s: 0 };
  }
  async function kvGet(k, dflt) { const r = await get('kv', k); return r ? r.v : dflt; }
  function kvSet(k, v) { return req(st('kv', 'readwrite').put({ k, v })); }
  // Write one batch of fully-read records atomically (images as bytes, see asBlob).
  async function putBatch(items) {
    const rows = [];
    for (const it of items) {
      rows.push({ rec: it.rec,
        img: await rowOf(it.rec.id, it.img, it.s), th: await rowOf(it.rec.id, it.th, it.s) });
    }
    return new Promise((ok, no) => {
      const t = db.transaction(['rec', 'img', 'th'], 'readwrite');
      let first = null;
      const note = ev => { if (!first && ev.target && ev.target.error) first = ev.target.error; };
      for (const r of rows) {
        t.objectStore('rec').put(r.rec).onerror = note;
        t.objectStore('img').put(r.img).onerror = note;
        t.objectStore('th').put(r.th).onerror = note;
      }
      const fail = () => { const e = first || t.error; no(e || Object.assign(new Error('the iPad refused to save (storage full?)'), { name: 'QuotaExceededError' })); };
      t.oncomplete = ok; t.onerror = fail; t.onabort = fail;
    });
  }
  // Metadata only (labels, folders), for stickers whose images are already stored.
  function putRecs(recs) {
    return new Promise((ok, no) => {
      const t = db.transaction('rec', 'readwrite');
      for (const r of recs) t.objectStore('rec').put(r);
      t.oncomplete = ok; t.onerror = () => no(t.error); t.onabort = () => no(t.error || new Error('Storage write aborted'));
    });
  }
  // Which of these ids have both an image and a thumbnail stored (counts keys, never loads the images).
  function haveImages(ids) {
    return new Promise((ok, no) => {
      const t = db.transaction(['img', 'th'], 'readonly'); const out = new Set(); let left = ids.length * 2;
      const cnt = new Map();
      if (!left) return ok(out);
      for (const id of ids) for (const s of ['img', 'th']) {
        const r = t.objectStore(s).count(id);
        r.onsuccess = () => { if (r.result) { cnt.set(id, (cnt.get(id) || 0) + 1); if (cnt.get(id) === 2) out.add(id); } };
      }
      t.oncomplete = () => ok(out); t.onerror = () => no(t.error);
    });
  }
  function deleteIds(ids) {
    return new Promise((ok, no) => {
      const t = db.transaction(['rec', 'img', 'th'], 'readwrite');
      for (const id of ids) for (const s of ['rec', 'img', 'th']) t.objectStore(s).delete(id);
      t.oncomplete = ok; t.onerror = () => no(t.error);
    });
  }
  // Raw row (no Blob conversion), to see whether a picture is already made smaller (s: 1).
  const raw = (name, key) => req(st(name).get(key));
  // Replace one stored picture with its smaller copy, in its own small transaction.
  async function putSmall(name, id, v) {
    const row = await rowOf(id, v, 1);
    return new Promise((ok, no) => {
      const t = db.transaction(name, 'readwrite'); let first = null;
      t.objectStore(name).put(row).onerror = ev => { first = ev.target.error; };
      const fail = () => no(first || t.error || Object.assign(new Error('storage full'), { name: 'QuotaExceededError' }));
      t.oncomplete = ok; t.onerror = fail; t.onabort = fail;
    });
  }
  const keys = name => req(st(name).getAllKeys());
  // Pictures whose sticker record is gone (left behind by removed packs or stopped imports).
  async function dropOrphans() {
    const live = new Set(await keys('rec')); let n = 0;
    for (const name of ['img', 'th']) {
      const dead = (await keys(name)).filter(k => !live.has(k)); n += dead.length;
      for (let i = 0; i < dead.length; i += 50) await new Promise((ok, no) => {
        const t = db.transaction(name, 'readwrite'); for (const k of dead.slice(i, i + 50)) t.objectStore(name).delete(k);
        t.oncomplete = ok; t.onerror = () => no(t.error); t.onabort = () => no(t.error);
      });
    }
    return n;
  }
  const putPack = p => req(st('packs', 'readwrite').put(p));
  const delPack = id => req(st('packs', 'readwrite').delete(id));
  return { open, all, get, raw, putSmall, dropOrphans, kvGet, kvSet, putBatch, putRecs, haveImages, deleteIds, putPack, delPack };
})();
