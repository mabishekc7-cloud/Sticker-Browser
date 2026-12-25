// ==UserScript==
// @name         Save to Image finder
// @namespace    image-finder
// @version      0.3.0
// @description  On X, KiKo, Facebook and Instagram, a post's own Copy link also saves that post's pictures and words in your Image finder. Only posts whose link you copy are saved.
// @match        https://x.com/*
// @match        https://twitter.com/*
// @match        https://*.facebook.com/*
// @match        https://*.instagram.com/*
// @match        https://kikoxp.com/*
// @match        https://*.kikoxp.com/*
// @match        https://*.claudeusercontent.com/*
// @run-at       document-idle
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        GM.xmlHttpRequest
// @grant        unsafeWindow
// @grant        GM.openInTab
// @connect      twimg.com
// @connect      fbcdn.net
// @connect      cdninstagram.com
// @connect      kikoxp.com
// @connect      cloudfront.net
// @connect      amazonaws.com
// @connect      *
// ==/UserScript==
(() => {
'use strict';
const KEY = 'tray', HOLD = 5000; // time to press Undo before the item is filed
const load = async () => { try { return JSON.parse(await GM.getValue(KEY, '[]')) } catch { return [] } };
const put = l => GM.setValue(KEY, JSON.stringify(l));
const wait = ms => new Promise(r => setTimeout(r, ms));
// Changes to the tray are made one after another in this tab.
let chain = Promise.resolve();
const change = f => chain = chain.then(async () => { const l = await load(); await put(f(l) || l) }).catch(() => {});

/* ---------- inside Image finder: hand the tray over, one item at a time ---------- */
if (/(^|\.)claudeusercontent\.com$/.test(location.hostname)) {
  const deliver = async box => {
    box.dataset.addon = '0.3.0'; box.dispatchEvent(new Event('imgf-hi'));
    let topic = '', beat = 0;
    // A pasted link: open that one post here, let the add-on read it there, then close it again.
    let tab = null, job = null;
    const run = async () => {
      let w; try { w = JSON.parse(box.dataset.want || '') } catch { return }
      if (job || !w || !/^https:\/\/([\w-]+\.)*(x|twitter|facebook|fb|instagram|kikoxp)\.com\//.test(w.url)) return;
      delete box.dataset.want; job = { ...w, at: Date.now() };
      await GM.setValue('job', JSON.stringify(job)); tab = await GM.openInTab(w.url, { active: true, setParent: true, insert: true });
    };
    box.addEventListener('imgf-want', run); run();
    const over = async (msg, close) => {
      const id = job.id, t = tab; job = tab = null; if (close && t && t.close) try { t.close() } catch {}
      try { await GM.setValue('job', '') } catch {}
      box.dataset.said = JSON.stringify({ id, msg }); box.dispatchEvent(new Event('imgf-said'));
    };
    setInterval(async () => {
      if (!job) return; let j = null; try { j = JSON.parse(await GM.getValue('job', '')) } catch {}
      if (!job) return;
      if (j && j.id === job.id && j.done) over(j.msg || '', !j.msg);
      else if (Date.now() - job.at > 45000) over('That post did not open far enough to read. It may need you to sign in there, or allow the add-on on that site.', false);
    }, 700);
    for (;;) {
      await wait(1500);
      if (Date.now() - beat > 15000) { beat = Date.now(); await GM.setValue('alive', beat) }
      const t = document.getElementById('term');
      if (t && t.value.trim() !== topic) { topic = t.value.trim(); if (topic) await GM.setValue('topic', topic) }
      const it = (await load()).find(i => Date.now() - i.at > HOLD);
      if (!it) continue;
      await new Promise(res => {
        const end = () => { box.removeEventListener('imgf-done', end); clearTimeout(k); res() };
        const k = setTimeout(end, 60000);
        box.addEventListener('imgf-done', end);
        box.value = JSON.stringify(it);
        box.dispatchEvent(new Event('imgf-in'));
      });
      if (box.dataset.ack === it.id) await change(l => l.filter(i => i.id !== it.id));
      else await wait(15000);
    }
  };
  (async () => {
    // Other Claude pages have no such box, so nothing happens there.
    for (let i = 0; ; i++) { const b = document.getElementById('imgf-inbox'); if (b && b.dataset.ready) return deliver(b); if (!b && i > 60) return; await wait(i < 60 ? 1000 : 4000) }
  })();
  return;
}
if (window.top !== window) return;

/* ---------- on the social sites ---------- */
/* ---------- reading one post ---------- */
const SRC = (h => /(^|\.)(x|twitter)\.com$/.test(h) ? 'x' : /(^|\.)facebook\.com$/.test(h) ? 'fb' : /(^|\.)instagram\.com$/.test(h) ? 'ig' : 'kiko')(location.hostname);
const abs = h => { try { const u = new URL(h, location.href); return u.protocol === 'https:' ? u : null } catch { return null } };
const txt = n => ((n && (n.innerText || n.textContent)) || '').replace(/\u00a0/g, ' ').trim();
const og = k => { const m = document.querySelector('meta[property="og:' + k + '"]'); return m ? m.content.trim() : '' };
// The number or code that names a post in its address.
const codeOf = u => { const s = String(u); const m = { x: /\/status\/(\d+)/, ig: /\/(?:p|reel|tv)\/([\w-]+)/, kiko: /\/posts?\/(\d+)/, fb: /(?:story_fbid=|fbid=|\/(?:posts|permalink|videos|reel)\/(?:[^/?#]*\/)?)([\w-]+)/ }[SRC].exec(s); return m ? m[1] : '' };
const isPic = i => { const r = i.getBoundingClientRect(); return r.width >= 110 && r.height >= 90 };
const MSG = '[data-ad-comet-preview="message"],[data-ad-preview="message"],[data-ad-rendering-role="story_message"]';
const outer = n => { let a = n.closest('[role=article]'); for (let p = a; p && p.parentElement && (p = p.parentElement.closest('[role=article]'));) a = p; return a };
// The post that holds an element, or the post the open page is about.
const postOf = n => {
  const here = codeOf(location.href);
  if (SRC === 'x') return n && n.closest('article') || (here ? [...document.querySelectorAll('article')].find(a => a.querySelector('a[href*="/status/' + here + '"]')) : null) || null;
  if (SRC === 'fb') {
    if (n) return outer(n) || n.closest('[role=dialog]');
    const d = [...document.querySelectorAll('[role=dialog]')].find(d => d.querySelector(MSG)); if (d) return d;
    const m = document.querySelector(MSG); return (m && outer(m)) || document.querySelector('[role=article]');
  }
  if (SRC === 'ig') return n && n.closest('article,[role=dialog]') || (here ? document.querySelector('[role=dialog] article,main article') || document.querySelector('main,article') : null);
  return n && n.closest('article') || document.querySelector('main article,article') || document.querySelector('main');
};
const linkOf = box => {
  const cut = u => { const k = new URLSearchParams(); if (SRC === 'fb') for (const n of ['story_fbid', 'id', 'fbid']) if (u.searchParams.get(n)) k.set(n, u.searchParams.get(n)); let p = u.pathname; if (SRC === 'x') p = p.replace(/(\/status\/\d+).*/, '$1'); return u.origin + p + (k.size ? '?' + k : '') };
  const here = codeOf(location.href), l = box ? [...box.querySelectorAll('a[href]')].filter(a => codeOf(a.getAttribute('href'))) : [];
  if (here && (!l.length || SRC !== 'x' || l.some(a => codeOf(a.getAttribute('href')) === here))) return cut(new URL(location.href));
  const a = l.find(a => a.querySelector('time')) || l.find(a => !/\/photo/.test(a.getAttribute('href'))) || l[0], u = a && abs(a.getAttribute('href'));
  return u ? cut(u) : '';
};
const whoOf = box => {
  if (!box) return '';
  if (SRC === 'x') { const l = [...box.querySelectorAll('a[href^="/"]')].filter(a => /^\/\w+$/.test(a.getAttribute('href')) && txt(a)); return [...new Set(l.slice(0, 2).map(a => txt(a).split('\n')[0]))].join(' ') }
  if (SRC === 'ig' && codeOf(location.href)) { const m = /- ([\w.]+) on /.exec(og('description')); if (m) return m[1] }
  const n = box.querySelector('a.tracking-headline,h2 a,h3 a,h4 a,header a[href]:not(:has(img)),strong a'); return txt(n).slice(0, 120) || (SRC === 'fb' && codeOf(location.href) ? og('title').slice(0, 120) : '');
};
const textOf = box => {
  const here = codeOf(location.href);
  if (SRC === 'ig' && here) { const m = /on Instagram: ["“]([\s\S]*)["”]\s*$/.exec(og('title')); if (m && og('url').includes(here)) return m[1].trim() }
  if (!box) return '';
  const sel = { x: '[data-testid="tweetText"],div[dir=auto][lang]', fb: MSG, ig: 'h1', kiko: '.post-content' }[SRC];
  let t = [...box.querySelectorAll(sel)]; t = t.filter(n => !t.some(m => m !== n && m.contains(n))); if (SRC === 'fb') t = t.slice(0, 1);
  const s = [...new Set(t.map(txt).filter(Boolean))].join('\n\n'); if (s) return s;
  if (SRC === 'kiko') return [...box.querySelectorAll('p')].map(txt).filter(Boolean).join('\n\n');
  return [...box.querySelectorAll('div[dir=auto],span[dir=auto]')].map(txt).sort((a, b) => b.length - a.length)[0] || '';
};
const bigUrl = i => {
  const a = SRC === 'kiko' && i.closest('a[href]'); if (a && /\.(jpe?g|png|webp)(\?|$)/i.test(a.href) && abs(a.href)) return a.href;
  const set = (i.srcset || '').split(',').map(s => s.trim().split(/\s+/)).filter(a => a[0]).sort((a, b) => parseFloat(b[1] || 0) - parseFloat(a[1] || 0));
  const u = abs((set[0] && set[0][0]) || i.currentSrc || i.src); if (!u) return i.currentSrc || i.src || '';
  if (u.hostname === 'pbs.twimg.com' && u.pathname.startsWith('/media/')) u.searchParams.set('name', '4096x4096');
  return u.href;
};
const picsOf = box => {
  const here = codeOf(location.href);
  return [...new Set([...box.querySelectorAll('img')].filter(i => {
    if (!isPic(i) || /\/profile_images\/|\/avatars\//.test(i.src)) return false;
    if (SRC === 'fb') { const a = i.closest('[role=article]'); if (a && a !== box && box.getAttribute('role') === 'article') return false; if (/\/emoji|static\.xx/.test(i.src)) return false }
    // Instagram lists other posts under the open one; leave those out.
    if (SRC === 'ig') { const a = i.closest('a[href]'), c = a && codeOf(a.getAttribute('href')); if (c && here && c !== here) return false }
    return true;
  }).map(bigUrl))].slice(0, 12);
};
const readPost = n => { const box = postOf(n); return { box, url: linkOf(box), who: whoOf(box), text: textOf(box), pics: box ? picsOf(box) : [] } };
const el = (t, css, x) => { const e = document.createElement(t); Object.assign(e.style, css); if (x != null) e.textContent = x; return e };
const F = { font: '700 15px/1.3 system-ui, sans-serif' };
const BTN = { ...F, all: 'initial', cursor: 'pointer', background: '#43307a', color: '#fff', border: '1px solid #fff', borderRadius: '20px', padding: '8px 13px', boxShadow: '0 1px 6px rgba(0,0,0,.45)', whiteSpace: 'nowrap', userSelect: 'none' };
const button = (t, f, css) => {
  const b = el('button', {}, t); Object.assign(b.style, { all: 'initial' }); Object.assign(b.style, { ...BTN, all: '' }, F, css);
  // Act on press, before the site can open the post or drop the selection.
  for (const n of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'touchstart', 'touchend']) b.addEventListener(n, e => { e.stopPropagation(); if (n === 'mousedown') e.preventDefault() });
  b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); f(b) });
  return b;
};
const root = el('div', { position: 'fixed', zIndex: '2147483647', left: '0', top: '0', width: '0', height: '0' }); root.id = 'imgf-root'; root.setAttribute('data-imgf', '');
const mount = () => { if (!root.isConnected) document.body.append(root) }; mount(); setInterval(mount, 2000);

const topicFromUrl = () => {
  const u = new URL(location.href); let q = u.searchParams.get('q') || '';
  const m = u.pathname.match(/\/explore\/tags\/([^/]+)/); if (!q && m) q = decodeURIComponent(m[1]);
  return q.replace(/\([^)]*\)/g, ' ').replace(/(^|\s)-?\w+:\S+/g, ' ').replace(/#\w+/g, ' ').replace(/["“”]/g, '').replace(/\s+pathology\s*$/i, '').replace(/\s+/g, ' ').trim().slice(0, 160);
};
let seen = '', fresh = false; // fresh: the topic was searched or typed in this tab
const watch = async () => { if (location.href !== seen) { seen = location.href; const t = topicFromUrl(); if (t) { fresh = true; await GM.setValue('topic', t) } } };
watch(); setInterval(watch, 1000);

/* ---------- a link pasted in Image finder opened this tab: read the post and hand it over ---------- */
const doJob = async () => {
  let j = null; try { j = JSON.parse(await GM.getValue('job', '')) } catch {}
  if (!j || j.done || Date.now() - j.at > 45000) return;
  const want = codeOf(j.url), mine = codeOf(location.href);
  if (!abs(j.url) || (want ? want !== mine && !/pfbid/.test(want + mine) : !mine)) return;
  const end = msg => GM.setValue('job', JSON.stringify({ ...j, done: true, msg }));
  say('Reading this post for Image finder…', [], 45000);
  let p = null, last = '', same = 0;
  for (let i = 0; i < 40 && same < 3; i++) {
    await wait(500); const b = postOf(null);
    if (SRC === 'fb' && b) { const m = b.querySelector(MSG), more = m && [...m.querySelectorAll('[role=button]')].find(x => /^see more$/i.test(txt(x))); if (more) more.click() }
    p = readPost(null); const k = p.pics.length + '|' + p.text.length; same = (p.text || p.pics.length) && k === last ? same + 1 : 0; last = k;
  }
  if (!p || (!p.text && !p.pics.length)) { say('This post can’t be read here. If it asks you to sign in, do that and paste the link again.', [], 20000); return end('The post opened but could not be read. If it asks you to sign in, do that, then press Get picture and words.') }
  const imgs = []; let miss = 0; for (const s of p.pics) try { imgs.push(await picture(s)) } catch { miss++ }
  const it = { id: 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), at: 0, for: j.id, src: SRC, topic: '', text: p.text, url: p.url || j.url, who: p.who, imgs };
  await change(l => { l.push(it) });
  await end(miss ? 'The words came in, but ' + miss + ' of ' + p.pics.length + ' pictures could not be fetched. Snip it from the open post.' : '');
};

const own = n => n && n.closest && n.closest('[data-imgf]');
async function bytes(src) {
  if (/^(data|blob):/.test(src)) return (await fetch(src)).blob();
  try {
    const r = await new Promise((ok, no) => GM.xmlHttpRequest({ method: 'GET', url: src, responseType: 'blob', timeout: 30000, onload: x => x.status < 400 && x.response ? ok(x.response) : no(new Error(x.status)), onerror: no, ontimeout: no }));
    return r;
  } catch { return (await fetch(src)).blob() }
}
const asData = b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(b) });
async function picture(src) {
  const b = await bytes(src), okType = /^image\/(png|jpeg|webp|gif)$/.test(b.type); let m;
  try { m = await createImageBitmap(b) } catch (e) { if (okType && b.size < 8e6) return asData(b); throw e }
  const k = Math.min(1, 3000 / Math.max(m.width, m.height));
  if (k === 1 && okType && b.size < 5e6) return asData(b);
  const c = document.createElement('canvas'); c.width = Math.round(m.width * k); c.height = Math.round(m.height * k); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(m, 0, 0, c.width, c.height);
  return asData(await new Promise(r => c.toBlob(r, 'image/jpeg', .92)));
}

/* ---------- the small note ---------- */
const note = el('div', { ...F, position: 'fixed', right: '14px', bottom: '70px', maxWidth: '340px', background: '#2c1f52', color: '#fff', padding: '12px 14px', borderRadius: '10px', boxShadow: '0 2px 10px rgba(0,0,0,.5)', display: 'none' });
let hideAt = 0; root.append(note); setTimeout(doJob, 300);
setInterval(() => { if (hideAt && Date.now() > hideAt) { note.style.display = 'none'; hideAt = 0 } }, 1000);
function say(t, btns = [], ms = 6000) {
  const r = el('div', { display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: btns.length ? '8px' : '0' }); r.append(...btns.map(([n, f]) => button(n, f)));
  note.replaceChildren(el('div', {}, t), r); note.style.display = 'block'; hideAt = Date.now() + ms;
}
async function add(o, extra = '') {
  const topic = String(await GM.getValue('topic', '')), it = { id: 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7), at: Date.now(), src: SRC, topic, text: '', url: '', who: '', imgs: [], guess: !fresh, ...o };
  let ok = true; await (chain = chain.then(async () => { const l = await load(); l.push(it); await put(l) }).catch(() => { ok = false }));
  if (!ok) return say('Not saved: the waiting list is full. Open Image finder to empty it.', [], 9000);
  const open = Date.now() - Number(await GM.getValue('alive', 0)) < 90000;
  const what = [it.imgs.length ? it.imgs.length + (it.imgs.length > 1 ? ' pictures' : ' picture') : '', it.text ? 'the words' : ''].filter(Boolean).join(' and ') || 'the link';
  say((open ? 'Saved ' : 'Kept ') + what + '.' + (open ? '' : ' Open Image finder in this browser to file it.') + extra, [['Undo', async () => { let had = false; await change(l => { had = l.some(i => i.id === it.id); return l.filter(i => i.id !== it.id) }); say(had ? 'Removed.' : 'Already filed. Delete it in Image finder.', [], 3000) }]], HOLD);
}

/* ---------- a post's own Copy link saves that post, and nothing else does ---------- */
const HOST = { x: /(^|\.)(x|twitter)\.com$/, fb: /(^|\.)(facebook\.com|fb\.watch)$/, ig: /(^|\.)instagram\.com$/, kiko: /(^|\.)kikoxp\.com$/ }[SRC];
const postLink = t => {
  const u = abs(String(t || '').trim().split(/\s+/).filter(w => /^https:\/\//.test(w)).pop()); if (!u || !HOST.test(u.hostname)) return '';
  if (!codeOf(u.href) && !(SRC === 'fb' && /^\/(share|watch|photo|permalink|story)/.test(u.pathname))) return '';
  if (SRC !== 'fb') return u.origin + u.pathname.replace(/(\/status\/\d+).*/, '$1');
  for (const k of [...u.searchParams.keys()]) if (!['story_fbid', 'id', 'fbid', 'v'].includes(k)) u.searchParams.delete(k);
  u.hash = ''; return u.href;
};
// The share menu opens outside the post, so remember the post that was pressed last.
let near = null, nearAt = 0;
const boxAt = n => {
  if (!n || !n.closest) return null;
  if (SRC === 'fb') { const a = outer(n), d = n.closest('[role=dialog]'); return a || (d && d.querySelector(MSG) ? d : null) }
  const a = n.closest('article'); if (a) return a;
  const d = SRC === 'ig' && n.closest('[role=dialog]'); return d ? d.querySelector('article') : null;
};
document.addEventListener('pointerdown', e => { if (own(e.target)) return; const b = boxAt(e.target); if (b) { near = b; nearAt = Date.now() } }, true);
const boxFor = link => {
  const c = codeOf(link), has = near && near.isConnected && Date.now() - nearAt < 180000 ? near : null;
  if (SRC === 'fb') return has || (codeOf(location.href) ? postOf(null) : null);
  if (c === codeOf(location.href)) return postOf(null);
  const l = [...document.querySelectorAll('article')];
  return l.find(a => codeOf(linkOf(a)) === c) || l.find(a => [...a.querySelectorAll('a[href]')].some(h => codeOf(h.getAttribute('href')) === c)) || null;
};
let lastLink = '', lastAt = 0;
async function copied(t) {
  const link = postLink(t); if (!link || (link === lastLink && Date.now() - lastAt < 2500)) return; lastLink = link; lastAt = Date.now();
  const box = boxFor(link); say('Saving this post…', [], 40000);
  // Shortened posts: open the rest here if the site allows it.
  let short = false;
  if (box) {
    const more = [...box.querySelectorAll('button,[role=button],[data-testid="tweet-text-show-more-link"]')].find(b => /^(…|\.\.\.)?\s*(see more|show more|more)$/i.test(txt(b)) && !b.getAttribute('aria-haspopup'));
    if (more && more.closest('a[href]')) short = true; else if (more) { more.click(); await wait(700) }
  }
  const p = box && box.isConnected && !short ? readPost(box) : null, url = SRC === 'fb' ? (p && p.url) || link : link;
  // Not readable here: hand over the link, and Image finder opens that one post and reads it.
  if (!p || (!p.text && !p.pics.length)) return add({ url: link });
  const imgs = []; let miss = 0; for (const s of p.pics) try { imgs.push(await picture(s)) } catch { miss++ }
  const next = SRC === 'ig' && box.querySelector('button[aria-label="Next"]');
  await add({ imgs, text: p.text, url, who: p.who }, miss ? ' ' + miss + ' of ' + p.pics.length + ' pictures would not come. Snip and paste those.' : next ? ' For its other pictures, press the arrow and copy the link again.' : '');
}
// 1. The site puts the link on the clipboard by script.
try {
  const w = typeof unsafeWindow === 'undefined' ? window : unsafeWindow, c = w.navigator.clipboard, out = f => typeof exportFunction === 'function' ? exportFunction(f, w) : f;
  if (c && c.writeText) { const was = c.writeText.bind(c); c.writeText = out(t => { setTimeout(() => copied(t), 0); return was(t) }) }
  if (c && c.write) { const was = c.write.bind(c); c.write = out(l => { try { for (const i of l) if ([...i.types].includes('text/plain')) i.getType('text/plain').then(b => b.text()).then(copied).catch(() => {}) } catch {} return was(l) }) }
} catch {}
// 2. The site uses an ordinary copy.
window.addEventListener('copy', e => {
  let t = ''; try { t = e.clipboardData.getData('text/plain') } catch {}
  const a = document.activeElement; copied(t || (a && a.value ? a.value.slice(a.selectionStart || 0, a.selectionEnd || undefined) : '') || String(getSelection() || ''));
});
// 3. Neither was seen, but a "Copy link" entry was pressed.
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('button,a,[role=button],[role=menuitem],[role=link]') || e.target; if (own(b) || !/^copy (post )?link( to post)?$/i.test(txt(b))) return;
  const at = Date.now(); setTimeout(() => { if (lastAt >= at) return; const n = near && near.isConnected ? near : postOf(null), u = n && linkOf(n); if (u) copied(u) }, 900);
}, true);
})();
