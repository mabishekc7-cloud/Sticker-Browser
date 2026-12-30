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
  const get = (name, key) => req(st(name).get(key));
  async function kvGet(k, dflt) { const r = await get('kv', k); return r ? r.v : dflt; }
  function kvSet(k, v) { return req(st('kv', 'readwrite').put({ k, v })); }
  // Write one batch of fully-read records atomically.
  function putBatch(items) {
    return new Promise((ok, no) => {
      const t = db.transaction(['rec', 'img', 'th'], 'readwrite');
      for (const it of items) {
        t.objectStore('rec').put(it.rec);
        t.objectStore('img').put({ id: it.rec.id, blob: it.img });
        t.objectStore('th').put({ id: it.rec.id, blob: it.th });
      }
      t.oncomplete = ok; t.onerror = () => no(t.error); t.onabort = () => no(t.error || new Error('Storage write aborted (iPad storage full?)'));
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
  const putPack = p => req(st('packs', 'readwrite').put(p));
  const delPack = id => req(st('packs', 'readwrite').delete(id));
  return { open, all, get, kvGet, kvSet, putBatch, putRecs, haveImages, deleteIds, putPack, delPack };
})();
